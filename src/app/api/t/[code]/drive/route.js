import { listPublic } from "@/app/lib/server/publicDrive";
import { HttpError, canImport, json, rateLimit, readBody, route, tripByCode, tripExpired, viewer } from "@/app/lib/server/trips";
import { driveLink } from "@/app/utils/tripLogic";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// What photos and videos lie behind a public Google Drive link. Only the ID is taken out of the link: nothing else of it is ever opened.
export const POST = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  const { memberId } = await viewer(trip);
  if (!memberId) throw new HttpError(401, "Join the trip first.");
  if (!trip.uploads_open || tripExpired(trip)) throw new HttpError(403, "Uploads are closed for this trip.");
  if (!canImport()) throw new HttpError(404, "Google Drive links are not set up here.");
  const link = driveLink((await readBody(req)).link);
  if (!link) throw new HttpError(400, "This is not a Google Drive link.");
  await rateLimit(`drive:${memberId}`, 60, 3600);
  return json(await listPublic(link));
});
