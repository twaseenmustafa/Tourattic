import { db, must } from "@/app/lib/server/db";
import { ownerAccessToken } from "@/app/lib/server/google";
import { json, route, tripByCode, viewer } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// The trip owner's browser may load files straight from the owner's own Google Drive: many times faster than through this server.
// The key opens only files made by this app, dies within an hour, and the page holds it in memory only.
// Friends get an empty answer. They never receive a Google key, and load files through /media/<id>.
export const POST = route(async (_req, { params }) => {
  const trip = await tripByCode(params.code);
  if (!(await viewer(trip)).isOwner) return json({});
  const ids = {};
  for (let from = 0; ; from += 1000) {
    const rows = await must(db().from("media").select("id, drive_file_id").eq("trip_id", trip.id).order("id").range(from, from + 999));
    for (const m of rows) ids[m.id] = m.drive_file_id;
    if (rows.length < 1000) break;
  }
  return json({ token: await ownerAccessToken(trip.owner_id), ids });
});
