import "server-only";
import { timedFetch } from "./db";
import { FOLDER_MIME, HttpError } from "./trips";
import { exifToNaive } from "@/app/utils/tripLogic";

// Reads folders and files that somebody shared with "Anyone with the link". It uses a plain key of this app (DRIVE_KEY), so it sees
// only what is public, and the trip maker's own sign-in is never used for it.
const API = "https://www.googleapis.com/drive/v3/files";
const FIELDS = "id,name,mimeType,size,md5Checksum,modifiedTime,resourceKey,shortcutDetails,imageMediaMetadata(time,width,height,rotation),videoMediaMetadata(width,height),capabilities(canDownload)";
const MOST_FILES = 5000, MOST_FOLDERS = 500, MOST_TIME = 35_000; // the page waits for the answer

export const DRIVE_ID = /^[A-Za-z0-9_-]{10,128}$/;

async function ask(path, query, keys) {
  for (let attempt = 0; ; attempt++) {
    const r = await timedFetch(`${API}${path}?${new URLSearchParams({ ...query, key: process.env.DRIVE_KEY, supportsAllDrives: "true" })}`, { headers: keys ? { "X-Goog-Drive-Resource-Keys": keys } : {} }, 20_000, "google_timeout");
    if (r.ok) return r.json();
    const reason = (await r.json().catch(() => ({}))).error?.errors?.[0]?.reason;
    const busy = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(reason);
    if (busy && attempt < 3) { await new Promise((go) => setTimeout(go, 400 * 2 ** attempt + Math.random() * 400)); continue; }
    if (r.status === 404) throw new HttpError(404, "This link is private. In Google Drive, open Share and choose “Anyone with the link”.");
    console.error("public Drive read failed:", r.status, reason); // never the address: it holds the key
    throw new HttpError(busy ? 503 : 502, "Google Drive did not answer. Please try again in a minute.");
  }
}

const MEDIA = /^(image\/(?!svg)|video\/)/;
function shape(f) {
  const meta = f.imageMediaMetadata || f.videoMediaMetadata || {}, turned = meta.rotation % 2 === 1;
  return {
    id: f.id, key: f.resourceKey, name: f.name, mime: f.mimeType, size: Number(f.size), hash: f.md5Checksum, changed: f.modifiedTime,
    exifTime: exifToNaive(f.imageMediaMetadata?.time), width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height,
  };
}

// → { name, files, more }. Folders inside the folder count too. more: there was more than one import may hold.
export async function listPublic({ id, key }) {
  const top = await ask(`/${id}`, { fields: FIELDS }, key && `${id}/${key}`);
  const files = new Map(), folders = [], seen = new Set();
  const end = Date.now() + MOST_TIME;
  let more = false;
  const take = (f) => {
    if (f.shortcutDetails) f = { ...f, id: f.shortcutDetails.targetId, mimeType: f.shortcutDetails.targetMimeType, resourceKey: f.shortcutDetails.targetResourceKey, link: true };
    if (f.mimeType === FOLDER_MIME) {
      if (seen.has(f.id)) return; // a shortcut may lead back up
      if (seen.size >= MOST_FOLDERS) return (more = true);
      seen.add(f.id);
      return folders.push(f);
    }
    if (!MEDIA.test(f.mimeType) || f.capabilities?.canDownload === false) return;
    if (files.size >= MOST_FILES) return (more = true);
    files.set(f.id, f);
  };
  take({ ...top, resourceKey: top.resourceKey || key });
  // Folders side by side, a few at a time.
  const walk = async () => {
    for (let f; (f = folders.pop()); ) {
      for (let next = ""; next != null && !more; ) {
        if (Date.now() > end) more = true;
        const page = await ask("", { q: `'${f.id}' in parents and trashed=false`, fields: `nextPageToken,files(${FIELDS})`, pageSize: "1000", includeItemsFromAllDrives: "true", ...(next && { pageToken: next }) }, f.resourceKey && `${f.id}/${f.resourceKey}`);
        page.files.forEach(take);
        next = page.nextPageToken;
      }
    }
  };
  while (folders.length) await Promise.all(Array.from({ length: Math.min(8, folders.length) }, walk));
  // A shortcut knows only the name of what it leads to.
  const links = [...files.values()].filter((f) => f.link);
  while (links.length) await Promise.all(links.splice(0, 8).map((f) => ask(`/${f.id}`, { fields: FIELDS }, f.resourceKey && `${f.id}/${f.resourceKey}`).then((x) => files.set(f.id, x), () => files.delete(f.id))));
  return { name: top.name, files: [...files.values()].map(shape).filter((f) => f.size > 0), more };
}
