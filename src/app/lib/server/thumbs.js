import "server-only";
import { driveFetch } from "./google";
import { FILE_FIELDS, recoverMissing } from "./media";
import { fail } from "./trips";

// thumbnailLink per Drive file, filled by one folder listing. Links are short-lived, so refresh hourly.
// shortcut: per-instance memory cache; fine for one server.
const thumbs = new Map(); // folderId -> { at, links: Promise<Map(fileId -> link)> }

async function listThumbs(trip) {
  const links = new Map();
  let pageToken = "";
  do {
    const q = encodeURIComponent(`'${trip.drive_folder_id}' in parents and trashed=false`);
    const r = await driveFetch(trip.owner_id, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(thumbnailLink,${FILE_FIELDS})&pageSize=1000${pageToken && `&pageToken=${pageToken}`}`);
    const page = await r.json();
    for (const f of page.files || []) if (f.thumbnailLink) links.set(f.id, f.thumbnailLink);
    await recoverMissing(page.files || [], trip).catch((err) => console.error("photo recovery failed:", err.message));
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  return links;
}

// One listing in flight per folder, shared by every tile. A file with no preview yet triggers a relist at most every 10 seconds: people look at the album right after sending.
async function thumbnailLink(trip, fileId) {
  const entry = thumbs.get(trip.drive_folder_id);
  const age = entry ? Date.now() - entry.at : Infinity;
  if (age > 50 * 60_000 || (age > 10_000 && !(await entry.links.catch(() => new Map())).has(fileId))) {
    for (const [id, old] of thumbs) if (Date.now() - old.at > 50 * 60_000) thumbs.delete(id);
    const links = listThumbs(trip);
    thumbs.set(trip.drive_folder_id, { at: Date.now(), links });
    links.catch(() => thumbs.delete(trip.drive_folder_id));
  }
  return (await thumbs.get(trip.drive_folder_id)?.links)?.get(fileId);
}

// Files come from guests: never let the browser run them as a page on our origin.
export const SAFE = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" };

export async function sendThumb(trip, fileId, size, signal) {
  const link = await thumbnailLink(trip, fileId);
  if (!link) return fail(404, "No preview yet.");
  let r;
  try {
    r = await driveFetch(trip.owner_id, link.replace(/=s\d+$/, `=s${size}`), { signal });
  } catch (err) {
    if (!err.status) throw err;
    const entry = thumbs.get(trip.drive_folder_id);
    if (entry && Date.now() - entry.at > 60_000) entry.at = 0; // link probably expired; next request relists
    return fail(404, "No preview yet.");
  }
  return new Response(r.body, { headers: { ...SAFE, "Content-Type": r.headers.get("content-type") || "image/jpeg", "Cache-Control": "private, max-age=604800, immutable" } });
}
