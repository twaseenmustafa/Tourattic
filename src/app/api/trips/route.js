import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { db, logActivity, must } from "@/app/lib/server/db";
import { hashPin } from "@/app/lib/server/crypto";
import { HttpError, accountName, createFolder, json, lookValue, newInviteCode, optionalDate, pinValue, rateLimit, readBody, requireOwner, rootFolder, route, shareOrigin, text } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

export const FIELDS = "id, name, starts_on, ends_on, invite_code, pin_hash, uploads_open, expires_at, max_members, look, cover_media_id, created_at, owner_id, members(id, display_name, owner_id, created_at)";

export const shape = (t, totals = [], covers = {}, films = []) => {
  const perMember = {};
  const videos = {};
  for (const v of films) if (v.trip_id === t.id) videos[v.member_id] = (videos[v.member_id] || 0) + 1;
  let stored = 0;
  let original = 0;
  let files = 0;
  for (const m of totals) {
    if (m.trip_id !== t.id) continue;
    perMember[m.member_id] = Number(m.files);
    files += Number(m.files);
    stored += Number(m.stored_bytes);
    original += Number(m.original_bytes);
  }
  return {
    id: t.id,
    code: t.invite_code,
    name: t.name,
    startsOn: t.starts_on,
    endsOn: t.ends_on,
    inviteUrl: `${shareOrigin()}/t/${t.invite_code}`,
    hasPin: Boolean(t.pin_hash),
    uploadsOpen: t.uploads_open,
    expiresAt: t.expires_at,
    maxMembers: t.max_members,
    look: t.look === "photo" && !t.cover_media_id ? "hills" : t.look,
    cover: t.cover_media_id || covers[t.id] || null,
    files,
    videos: Object.values(videos).reduce((a, b) => a + b, 0),
    storedBytes: stored,
    originalBytes: original,
    members: (t.members || []).map((m) => ({ id: m.id, name: m.display_name, isMaker: m.owner_id === t.owner_id, files: perMember[m.id] || 0, videos: videos[m.id] || 0 })),
  };
};

// The Data API caps each response at 1000 rows, so ask until a page is not full.
async function allRows(tripIds, query) {
  const rows = [];
  for (let from = 0; tripIds.length; from += 1000) {
    const data = await must(query().in("trip_id", tripIds).range(from, from + 999));
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}
// Upload totals per trip and member.
export const mediaTotals = (tripIds) => allRows(tripIds, () => db().from("media_totals").select("*").order("trip_id").order("member_id"));
// One row for each video, to say "12 photos and 3 videos".
export const filmRows = (tripIds) => allRows(tripIds, () => db().from("media").select("trip_id, member_id").like("mime_type", "video/%").order("id"));

// First photo of each trip, for the trip cards.
export async function firstPhotos(tripIds) {
  const rows = tripIds.length ? await must(db().from("trip_first_media").select("trip_id, id").in("trip_id", tripIds)) : [];
  return Object.fromEntries(rows.map((r) => [r.trip_id, r.id]));
}

export const GET = route(async () => {
  const ownerId = await requireOwner();
  const { data, error } = await db().from("trips").select(FIELDS).eq("owner_id", ownerId).order("created_at", { ascending: false });
  if (error) throw error;
  const ids = data.map((t) => t.id);
  const more = await Promise.all([mediaTotals(ids), firstPhotos(ids), filmRows(ids)]);
  return json({ trips: data.map((t) => shape(t, ...more)) });
});

export const POST = route(async (req) => {
  const ownerId = await requireOwner();
  const body = await readBody(req);
  const name = text(body.name, { max: 80, field: "Trip name" });
  const startsOn = optionalDate(body.startsOn, "Start date");
  const endsOn = optionalDate(body.endsOn, "End date");
  if (startsOn && endsOn && endsOn < startsOn) throw new HttpError(400, "End date is before the start date.");
  const pin = pinValue(body.pin);
  const look = lookValue(body.look ?? "hills");

  // Side by side, as somebody is waiting. The folder comes after the limit, so a refused trip leaves nothing in Drive.
  const [root, owner] = await Promise.all([
    rootFolder(ownerId),
    must(db().from("owners").select("name").eq("id", ownerId).single()),
    rateLimit(`trips:${ownerId}`, 100, 3600, { message: "That is a lot of trips. Please wait an hour." }),
  ]);
  const id = randomUUID();
  const folderId = await createFolder(ownerId, name, root, { tvTrip: id });
  const row = { id, owner_id: ownerId, name, starts_on: startsOn, ends_on: endsOn, drive_folder_id: folderId, look, pin_hash: pin && (await hashPin(pin)) };

  for (let i = 0; i < 3; i++) {
    const { data, error } = await db().from("trips").insert({ ...row, invite_code: newInviteCode() }).select(FIELDS).single();
    if (!error) {
      after(() => logActivity("trip_created", { owner_id: ownerId, trip_id: id, detail: { name } }));
      // The maker is in their own trip from the start, so the ticket photo can be sent at once.
      const joined = await db().from("members").insert({ trip_id: id, display_name: accountName(owner), owner_id: ownerId });
      if (joined.error) console.error("maker did not join:", joined.error.message); // the album page joins them later
      return json({ trip: shape(data) }, 201);
    }
    if (error.code !== "23505") throw error; // retry only an invite-code collision
  }
  throw new Error("Could not create a unique invite code");
});
