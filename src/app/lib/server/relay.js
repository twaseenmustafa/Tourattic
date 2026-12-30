import "server-only";
import { db, must } from "./db";
import { signValue, verifyValue } from "./crypto";

const HOURS = 6;

// What lets a friend's browser load files of this one trip through the relay (relay/worker.js), a small helper near the friend.
// null: no relay is set up, and everything goes through this server. The pass has its own key, so it is never a sign-in.
export function relayPass(trip) {
  const { RELAY_URL, RELAY_KEY } = process.env;
  if (!RELAY_URL || !RELAY_KEY) return null;
  try {
    return { url: new URL(RELAY_URL).origin, pass: signValue({ tid: trip.id, code: trip.invite_code }, HOURS * 3600, "RELAY_KEY") };
  } catch (err) {
    console.error("The relay is not set up right:", err.message); // a wrong setting must not stop the album
    return null;
  }
}
// Lets the relay copy one public file into one place that is open for it in the trip maker's Drive, and nothing else.
export const copyAddress = (job) => `${new URL(process.env.RELAY_URL).origin}/copy?j=${signValue(job, 24 * 3600, "RELAY_KEY")}`;
export const readRelayPass = (pass) => verifyValue(pass, "RELAY_KEY");

// Photo → its file in Google Drive, for a whole trip.
export async function driveIds(tripId) {
  const ids = {};
  for (let from = 0; ; from += 1000) {
    const rows = await must(db().from("media").select("id, drive_file_id").eq("trip_id", tripId).order("id").range(from, from + 999));
    for (const m of rows) ids[m.id] = m.drive_file_id;
    if (rows.length < 1000) return ids;
  }
}
