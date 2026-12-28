import { db, logActivity, must } from "@/app/lib/server/db";
import { hashPin } from "@/app/lib/server/crypto";
import { driveFetch } from "@/app/lib/server/google";
import { HttpError, json, lookValue, newInviteCode, pinValue, readBody, requireOwner, route, text } from "@/app/lib/server/trips";
import { FIELDS, filmRows, firstPhotos, mediaTotals, shape } from "../route";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function ownTrip(ownerId, id) {
  if (!UUID.test(id)) throw new HttpError(404, "Trip not found.");
  const data = await must(db().from("trips").select("id, name, drive_folder_id").eq("id", id).eq("owner_id", ownerId).maybeSingle());
  if (!data) throw new HttpError(404, "Trip not found.");
  return data;
}

// Owner settings: open/close uploads, set or clear the PIN, expiry, member limit, rename, ticket picture, new invite link.
export const PATCH = route(async (req, { params }) => {
  const ownerId = await requireOwner();
  await ownTrip(ownerId, params.id);
  const b = await readBody(req);
  const patch = {};
  if ("uploadsOpen" in b) patch.uploads_open = Boolean(b.uploadsOpen);
  if ("name" in b) patch.name = text(b.name, { max: 80, field: "Trip name" });
  if ("pin" in b) {
    const pin = pinValue(b.pin);
    patch.pin_hash = pin && (await hashPin(pin));
  }
  if ("expiresAt" in b) {
    const d = b.expiresAt == null ? null : new Date(typeof b.expiresAt === "string" ? b.expiresAt : NaN);
    if (d && !(d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100)) throw new HttpError(400, "Expiry must be a date.");
    patch.expires_at = d && d.toISOString();
  }
  if ("maxMembers" in b) {
    const n = b.maxMembers == null || b.maxMembers === "" ? null : Number(b.maxMembers);
    if (n != null && !(Number.isInteger(n) && n > 0 && n <= 1000)) throw new HttpError(400, "Member limit must be 1–1000.");
    patch.max_members = n;
  }
  if ("look" in b) patch.look = lookValue(b.look);
  if (b.newLink === true) patch.invite_code = newInviteCode();
  if (!Object.keys(patch).length) throw new HttpError(400, "Nothing to change.");
  const { data, error } = await db()
    .from("trips")
    .update(patch)
    .eq("id", params.id)
    .select(FIELDS)
    .single();
  if (error) throw error;
  return json({ trip: shape(data, ...(await Promise.all([mediaTotals([data.id]), firstPhotos([data.id]), filmRows([data.id])]))) });
});

// Removes the trip from Tourattic and moves its Drive folder to the owner's Drive trash (restorable for 30 days).
export const DELETE = route(async (_req, { params }) => {
  const ownerId = await requireOwner();
  const trip = await ownTrip(ownerId, params.id);
  await driveFetch(ownerId, `https://www.googleapis.com/drive/v3/files/${trip.drive_folder_id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  }).catch((err) => {
    if (err.status !== 404) throw err;
  });
  const { error } = await db().from("trips").delete().eq("id", trip.id);
  if (error) throw error;
  await logActivity("trip_deleted", { owner_id: ownerId, detail: { name: trip.name } });
  return json({ ok: true });
});
