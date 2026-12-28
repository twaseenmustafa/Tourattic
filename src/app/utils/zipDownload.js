// Client-side ZIP of trip files. Preferred: a service worker streams the ZIP to disk (needs HTTPS or localhost).
// Fallback: build a Blob in the page (Chrome spills big blobs to disk; parts are kept smaller to be safe).
import { downloadZip } from "client-zip";
import { splitParts, zipPaths } from "./tripLogic";
import { isApplePhone, isMobile } from "./device";

const GB = 1024 ** 3;
// iPhones do not reliably save what a service worker streams, so there the file is built in the page.
const canStream = () => !isApplePhone() && typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator;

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

let swReady;
function serviceWorker() {
  swReady ||= navigator.serviceWorker.register("/zip-sw.js").then(() => navigator.serviceWorker.ready);
  return swReady;
}

// Keep the worker alive while the browser pulls the stream (browsers stop idle workers after ~30 s).
let pinger;
function keepAlive(reg) {
  clearInterval(pinger);
  pinger = setInterval(() => reg.active?.postMessage({ type: "ping" }), 20_000);
}

export async function startZip(code, part) {
  const files = part.files.map((f) => ({
    url: `/api/t/${code}/media/${f.id}`,
    path: f.path,
    size: f.bytes,
    lastModified: f.takenAt ? Date.parse(f.takenAt) : Date.now(),
  }));

  if (canStream()) {
    try {
      const reg = await serviceWorker();
      const id = crypto.randomUUID();
      reg.active.postMessage({ type: "zip", id, name: part.name, files });
      keepAlive(reg);
      const frame = document.createElement("iframe");
      frame.hidden = true;
      frame.src = `/__zip/${id}/${encodeURIComponent(part.name)}`;
      document.body.appendChild(frame);
      setTimeout(() => frame.remove(), 60_000);
      return;
    } catch (err) {
      console.warn("Streaming ZIP unavailable, building in memory", err);
    }
  }

  async function* inputs() {
    for (const f of files) {
      const r = await fetch(f.url);
      if (!r.ok) throw new Error(`Could not load ${f.path}`);
      yield { name: f.path, input: r, size: f.size, lastModified: new Date(f.lastModified) };
    }
  }
  const blob = await downloadZip(inputs()).blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = part.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
