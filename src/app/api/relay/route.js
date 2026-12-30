import { db, must } from "@/app/lib/server/db";
import { sameSecret } from "@/app/lib/server/crypto";
import { ownerAccessToken } from "@/app/lib/server/google";
import { driveIds, readRelayPass } from "@/app/lib/server/relay";
import { HttpError, json, readBody, route } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// Only the relay may ask here: it shows the secret RELAY_KEY and a friend's pass. No browser ever gets this answer.
export const POST = route(async (req) => {
  if (!process.env.RELAY_KEY || !sameSecret(req.headers.get("authorization") || "", `Bearer ${process.env.RELAY_KEY}`)) throw new HttpError(404, "Not found.");
  const pass = readRelayPass((await readBody(req)).pass);
  if (!pass) throw new HttpError(401, "This pass is not valid.");
  if (pass.copy) return json({ key: process.env.DRIVE_KEY }); // copying from a public link, see copyAddress
  // Asked again every few minutes, so a new link or a deleted trip ends old passes.
  const trip = await must(db().from("trips").select("id, owner_id").eq("id", pass.tid).eq("invite_code", pass.code).maybeSingle());
  if (!trip) throw new HttpError(401, "This link was changed.");
  const [token, ids] = await Promise.all([ownerAccessToken(trip.owner_id), driveIds(trip.id)]);
  return json({ token, ids });
});
