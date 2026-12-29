import { ownerAccessToken } from "@/app/lib/server/google";
import { driveIds, relayPass } from "@/app/lib/server/relay";
import { json, route, tripByCode, viewer } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// The trip owner's browser may load files straight from the owner's own Google Drive: many times faster than through this server.
// The key opens only files made by this app, dies within an hour, and the page holds it in memory only.
// Friends never receive a Google key. They get a pass for the relay, or nothing: then files come through /media/<id>.
export const POST = route(async (_req, { params }) => {
  const trip = await tripByCode(params.code);
  const relay = relayPass(trip);
  if (!(await viewer(trip)).isOwner) return json(relay ? { relay } : {});
  const [token, ids] = await Promise.all([ownerAccessToken(trip.owner_id), driveIds(trip.id)]);
  return json({ token, ids, ...(relay && { relay }) });
});
