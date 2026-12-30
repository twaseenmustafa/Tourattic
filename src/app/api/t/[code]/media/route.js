import { after } from "next/server";
import { db, logActivity, must } from "@/app/lib/server/db";
import { driveFetch } from "@/app/lib/server/google";
import { HttpError, json, readBody, route, tripByCode, viewer } from "@/app/lib/server/trips";
import { COLUMNS, FILE_FIELDS, addMedia, idsInDrive, mediaRow, videoTime } from "@/app/lib/server/media";
import { HASH, driveFileBelongs, timeKnown, validNaiveTime } from "@/app/utils/tripLogic";

export const dynamic = "force-dynamic";

const shape = (m) => ({ id: m.id, memberId: m.member_id, name: m.name, mime: m.mime_type, takenAt: m.taken_at, bytes: Number(m.stored_bytes), originalBytes: Number(m.original_bytes), width: m.width, height: m.height, hash: m.hash });

// Gallery list for members and the owner. Drive IDs stay on the server; tiles use /media/<id>.
// ?there=1: only those whose file is really in Drive. Somebody may have deleted one there, and then it may be added again.
export const GET = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  await viewer(trip);
  const membersQuery = must(db().from("members").select("id, display_name").eq("trip_id", trip.id).order("created_at"));
  membersQuery.catch(() => {}); // awaited below; a media error must not leave this one unhandled
  const there = new URL(req.url).searchParams.get("there") === "1" && idsInDrive(trip);
  if (there) there.catch(() => {});
  // The database API caps each response (1000 rows by default), so page through.
  const media = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db()
      .from("media")
      .select(`${COLUMNS}, drive_file_id`)
      .eq("trip_id", trip.id)
      .order("taken_at", { ascending: true })
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    media.push(...data);
    if (data.length < 1000) break;
  }
  const members = await membersQuery;
  const ids = there && (await there);
  return json({
    members: members.map((m) => ({ id: m.id, name: m.display_name })),
    media: (ids ? media.filter((m) => ids.has(m.drive_file_id)) : media).map(shape),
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
  // The page asks again when our answer got lost. A second copy lies in the bin by then, and the album has the first one.
  const hash = file.appProperties?.tvHash;
  if (file.trashed && HASH.test(hash) && driveFileBelongs({ ...file, trashed: false }, trip, memberId)) {
    const first = await must(db().from("media").select(COLUMNS).eq("trip_id", trip.id).eq("hash", hash).maybeSingle());
    if (first) return json({ media: shape(first), same: true });
  }
  if (!driveFileBelongs(file, trip, memberId)) throw new HttpError(403, "This file does not belong to this trip.");

  let row = mediaRow(file, trip, b);
  if (Number.isInteger(b.zone) && Math.abs(b.zone) <= 840 && row.mime_type.startsWith("video/") && !timeKnown(row.taken_at)) row = mediaRow(file, trip, { ...b, exifTime: await videoTime(file, trip, b.zone) });
  const { m, same, added } = await addMedia(row, trip, { keep: b.keep === true, sure: Boolean(validNaiveTime(b.exifTime)), mayReplace: (old) => isOwner || old.member_id === memberId });
  if (added) after(() => logActivity("uploaded", { trip_id: trip.id, member_id: memberId, detail: { media_id: m.id, bytes: row.stored_bytes } }));
  // "My own photo" on the ticket: the maker chose it, so everyone with the link may see this one.
  if (b.cover === true && isOwner && row.mime_type.startsWith("image/")) await must(db().from("trips").update({ look: "photo", cover_media_id: m.id }).eq("id", trip.id));
  return json({ media: shape(m), same });
});
