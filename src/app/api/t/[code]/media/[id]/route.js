import { db, logActivity, must } from "@/app/lib/server/db";
import { driveFetch } from "@/app/lib/server/google";
import { SAFE, sendThumb } from "@/app/lib/server/thumbs";
import { HttpError, json, mediaByCode, rateLimit, route, viewer } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// Previews made by Google. They also work for photos a browser cannot show, like HEIC.
const SIZES = { thumb: 400, mid: 900, big: 2560 };

const PASS = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];

// Private proxy: ?v=thumb|mid|big for a preview, otherwise the full file (Range supported for video seeking).
export const GET = route(async (req, { params }) => {
  const { trip, ...m } = await mediaByCode(params.code, params.id);
  const who = await viewer(trip);
  const url = new URL(req.url);

  const size = SIZES[url.searchParams.get("v")];
  if (size) {
    const small = await sendThumb(trip, m.drive_file_id, size, req.signal);
    // Google needs a moment to make small pictures of a new photo. Until then the photo itself stands there.
    if (small.status !== 404 || !/^image\/(jpeg|png|webp)$/.test(m.mime_type)) return small;
  }

  const range = req.headers.get("range");
  const r = await driveFetch(trip.owner_id, `https://www.googleapis.com/drive/v3/files/${m.drive_file_id}?alt=media`, {
    headers: { "Accept-Encoding": "identity", ...(range && { Range: range }) }, // identity: Content-Length must match what we pass on
    signal: req.signal, // a guest who leaves also stops the download from Google
  }).catch((err) => {
    if (err.status === 404 || err.status === 416) throw new HttpError(err.status, "Could not load this file from Drive.");
    throw err;
  });
  if (url.searchParams.get("dl") === "1" && !range) {
    await logActivity("downloaded", { trip_id: trip.id, member_id: who.memberId, detail: { media_id: params.id } });
  }
  const headers = new Headers({ ...SAFE, "Cache-Control": size ? "private, max-age=60" : "private, max-age=604800, immutable" });
  for (const h of PASS) if (r.headers.get(h)) headers.set(h, r.headers.get(h));
  if (url.searchParams.get("dl") === "1") headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(m.name)}`);
  return new Response(r.body, { status: r.status, headers });
});

// "Public link": makes this one file readable by anyone with the link. Only the person who added it, or the trip owner.
export const POST = route(async (_req, { params }) => {
  const { trip, ...m } = await mediaByCode(params.code, params.id);
  const who = await viewer(trip);
  if (!who.isOwner && who.memberId !== m.member_id) throw new HttpError(403, "Only the person who added it or the trip owner can make a public link.");
  await rateLimit(`share:${who.memberId || trip.owner_id}`, 100, 3600);
  await driveFetch(trip.owner_id, `https://www.googleapis.com/drive/v3/files/${m.drive_file_id}/permissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "reader", type: "anyone" }),
  });
  await logActivity("shared", { trip_id: trip.id, member_id: who.memberId, detail: { media_id: params.id } });
  return json({ url: `https://drive.google.com/file/d/${m.drive_file_id}/view` });
});

// Moves the file to the trip owner's Drive trash and takes it out of the album. Only the person who added it, or the trip owner.
export const DELETE = route(async (_req, { params }) => {
  const { trip, ...m } = await mediaByCode(params.code, params.id);
  const who = await viewer(trip);
  if (!who.isOwner && who.memberId !== m.member_id) throw new HttpError(403, "Only the person who added it or the trip owner can delete it.");
  await driveFetch(trip.owner_id, `https://www.googleapis.com/drive/v3/files/${m.drive_file_id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  }).catch((err) => {
    if (err.status !== 404) throw err;
  });
  await must(db().from("media").delete().eq("id", params.id));
  await logActivity("photo_deleted", { trip_id: trip.id, member_id: who.memberId, detail: { name: m.name } });
  return json({ ok: true });
});
