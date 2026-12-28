import { after } from "next/server";
import { db, logActivity, must } from "@/app/lib/server/db";
import { driveFetch } from "@/app/lib/server/google";
import { HttpError, json, readBody, route, tripByCode, viewer } from "@/app/lib/server/trips";
import { FILE_FIELDS, mediaRow } from "@/app/lib/server/media";
import { driveFileBelongs } from "@/app/utils/tripLogic";

export const dynamic = "force-dynamic";

const COLUMNS = "id, member_id, name, mime_type, taken_at, stored_bytes, original_bytes, width, height";
const shape = (m) => ({ id: m.id, memberId: m.member_id, name: m.name, mime: m.mime_type, takenAt: m.taken_at, bytes: Number(m.stored_bytes), originalBytes: Number(m.original_bytes), width: m.width, height: m.height });

// Gallery list for members and the owner. Drive IDs stay on the server; tiles use /media/<id>.
export const GET = route(async (_req, { params }) => {
  const trip = await tripByCode(params.code);
  await viewer(trip);
  const membersQuery = must(db().from("members").select("id, display_name").eq("trip_id", trip.id).order("created_at"));
  membersQuery.catch(() => {}); // awaited below; a media error must not leave this one unhandled
  // The database API caps each response (1000 rows by default), so page through.
  const media = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db()
      .from("media")
      .select(COLUMNS)
      .eq("trip_id", trip.id)
      .order("taken_at", { ascending: true })
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    media.push(...data);
    if (data.length < 1000) break;
  }
  const members = await membersQuery;
  return json({
    members: members.map((m) => ({ id: m.id, name: m.display_name })),
    media: media.map(shape),
  });
});

// Finalize: never trust the client's file ID. Re-read it from Drive and check folder + tags before recording it.
// Allowed even after uploads close: the bytes are already in the owner's Drive.
export const POST = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  const { memberId, isOwner } = await viewer(trip);
  if (!memberId) throw new HttpError(401, "Join the trip first.");
  const b = await readBody(req);
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(b.fileId || "")) throw new HttpError(400, "Bad file id.");

  const file = await driveFetch(
    trip.owner_id,
    `https://www.googleapis.com/drive/v3/files/${b.fileId}?fields=${FILE_FIELDS}`
  )
    .then((r) => r.json())
    .catch((err) => {
      if (err.status === 404) throw new HttpError(404, "File not found in the trip folder.");
      throw err;
    });
  if (!driveFileBelongs(file, trip, memberId)) throw new HttpError(403, "This file does not belong to this trip.");

  const row = mediaRow(file, trip, b);
  // finalize is retried; a repeat is a no-op
  const added = await must(db().from("media").upsert(row, { onConflict: "drive_file_id", ignoreDuplicates: true }).select(COLUMNS));
  const m = added?.[0] || (await must(db().from("media").select(COLUMNS).eq("drive_file_id", file.id).single()));
  if (added?.length) after(() => logActivity("uploaded", { trip_id: trip.id, member_id: memberId, detail: { media_id: m.id, bytes: row.stored_bytes } }));
  // "My own photo" on the ticket: the maker chose it, so everyone with the link may see this one.
  if (b.cover === true && isOwner && row.mime_type.startsWith("image/")) await must(db().from("trips").update({ look: "photo", cover_media_id: m.id }).eq("id", trip.id));
  return json({ media: shape(m) });
});
