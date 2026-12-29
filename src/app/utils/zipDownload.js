// Client-side ZIP of trip files. Preferred: a service worker streams the ZIP to disk (needs HTTPS or localhost).
// Fallback: build a Blob in the page (Chrome spills big blobs to disk; parts are kept smaller to be safe).
import { downloadZip } from "client-zip";
import "../../../public/pieces.js"; // the global "pieces"
import { splitParts, zipPaths } from "./tripLogic";
import { isApplePhone, isMobile } from "./device";

const GB = 1024 ** 3;
// iPhones do not reliably save what a service worker streams, so there the file is built in the page.
export const canStream = () => !isApplePhone() && typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator;

// Plan the parts for a list of media ({id, name, bytes, memberId, takenAt}).
export function planZip(media, personName, tripName) {
  const limit = isMobile() ? (canStream() ? 2 * GB : 0.5 * GB) : canStream() ? Infinity : 2 * GB;
  const rows = media.map((m) => ({ ...m, stored_bytes: m.bytes }));
  const paths = zipPaths(rows, (m) => personName(m.memberId));
  rows.forEach((m, i) => (m.path = paths[i]));
  const parts = splitParts(rows, limit);
  const base = tripName.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Trip";
  return parts.map((files, i) => ({
    name: parts.length > 1 ? `${base} - part ${i + 1} of ${parts.length}.zip` : `${base}.zip`,
    bytes: files.reduce((s, f) => s + f.bytes, 0),
    files,
  }));
}

// The worker that saves. Raise the number after a change in zip-sw.js or pieces.js: browsers that know an older one then change at once.
const WORKER = "/zip-sw.js?v=3";
let ready;
export function worker() {
  ready ||= (async () => {
    const reg = await navigator.serviceWorker.register(WORKER, { updateViaCache: "none" });
    for (let i = 0; !reg.active?.scriptURL.endsWith(WORKER); i++) {
      if (i > 100) throw new Error("The save worker did not start");
      await new Promise((r) => setTimeout(r, 100));
    }
    return reg;
  })();
  ready.catch(() => (ready = null));
  return ready;
}

// Keep the worker alive while the browser pulls the stream (browsers stop idle workers after ~30 s).
let pinger;
function keepAlive(reg) {
  clearInterval(pinger);
  pinger = setInterval(() => reg.active?.postMessage({ type: "ping" }), 20_000);
}

const fileOf = (m) => ({ code: m.code, id: m.id, size: m.bytes, mime: m.mime });

// Hands the worker something to load. → the address where it comes out.
async function job(kind, name, files) {
  const [reg, grant] = await Promise.all([worker(), pieces.grant(files[0].code)]);
  const id = crypto.randomUUID();
  reg.active.postMessage({ type: "job", id, kind, name, files, grant });
  keepAlive(reg);
  return { src: `/__zip/${id}/${encodeURIComponent(name)}`, end: () => reg.active?.postMessage({ type: "end", id }) };
}
async function save(kind, name, files) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = (await job(kind, name, files)).src;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 60_000);
}

// One big file, straight into the browser's downloads.
export const saveBig = (m) => save("file", m.name, [fileOf(m)]);

// A film that starts at once and does not stop to load: { src, end }. null: this browser plays it the usual way.
// shortcut: iPhones and iPads play the usual way, until this was tried on a real one.
export async function film(m) {
  if (!canStream()) return null;
  await worker();
  return navigator.serviceWorker.controller?.scriptURL.endsWith(WORKER) ? job("film", m.name, [fileOf(m)]) : null;
}

// The address for a player that loads a film by itself: at the relay, or at our server.
export const plainFilm = async (m) => pieces.relay(await pieces.grant(m.code), m.id) || `/api/t/${m.code}/media/${m.id}`;

export function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export async function startZip(code, part) {
  const files = part.files.map((f) => ({
    ...fileOf({ ...f, code }),
    path: f.path,
    lastModified: f.takenAt ? Date.parse(f.takenAt) : Date.now(),
  }));
  if (canStream()) {
    try {
      return await save("zip", part.name, files);
    } catch (err) {
      console.warn("Streaming ZIP unavailable, building in memory", err);
    }
  }
  saveBlob(await downloadZip(pieces.forZip(files)).blob(), part.name);
}
