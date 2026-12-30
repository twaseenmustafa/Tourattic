import { driveFetch, allowedOrigin } from "@/app/lib/server/google";
import { DRIVE_ID } from "@/app/lib/server/publicDrive";
import { copyAddress } from "@/app/lib/server/relay";
import { HttpError, canImport, json, rateLimit, readBody, route, tripByCode, tripExpired, viewer } from "@/app/lib/server/trips";
import { HASH, MAX_UPLOAD_BYTES, cleanFileName } from "@/app/utils/tripLogic";

export const dynamic = "force-dynamic";

// SVG is excluded: it can carry script, and the proxy serves files from our own origin.
const MEDIA_TYPE = /^(image\/(?!svg)|video\/)[a-z0-9.+-]{1,60}$/i;

// Opens a Google resumable upload session in the owner's Drive and returns only its URL. The guest never sees a token.
export const POST = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  const { memberId } = await viewer(trip);
  if (!memberId) throw new HttpError(401, "Join the trip first.");
  if (!trip.uploads_open || tripExpired(trip)) throw new HttpError(403, "Uploads are closed for this trip.");

  const origin = allowedOrigin(req.headers.get("origin"));
  if (!origin) throw new HttpError(403, "This address is not allowed to upload. Add it to ALLOWED_ORIGINS in .env.local.");

  const b = await readBody(req);
  const size = Number(b.size);
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_UPLOAD_BYTES) throw new HttpError(400, "File is too big (max 10 GB).");
  if (!MEDIA_TYPE.test(b.mimeType || "")) throw new HttpError(415, "Only photos and videos can be uploaded.");

  // from: a public file in somebody's Drive. The relay brings it, so no browser sends to that place.
  const { from } = b;
  if (from && !(canImport() && DRIVE_ID.test(from.id || "") && (from.key == null || /^[\w-]{1,64}$/.test(from.key)) && size > 0)) throw new HttpError(400, "Bad file.");

  // Side by side, as 900 photos ask 900 times: over the limit, the opened place in Drive is never told to anyone.
  // Google binds the session to this Origin, so the browser's chunk PUTs pass CORS.
  const [res] = await Promise.all([driveFetch(trip.owner_id, "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size", {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": b.mimeType,
      "X-Upload-Content-Length": String(size),
      ...(!from && { Origin: origin }),
    },
    body: JSON.stringify({ name: cleanFileName(b.name), parents: [trip.drive_folder_id], appProperties: { tvTrip: trip.id, tvMember: memberId, ...(HASH.test(b.hash) && { tvHash: b.hash }) } }),
  }), rateLimit(`up:${memberId}`, 3000, 3600)]);
  const url = res.headers.get("location");
  if (!url) throw new Error("Google did not return an upload URL");
  return json({ url: from ? copyAddress({ copy: from.id, key: from.key, to: url, size }) : url });
});
