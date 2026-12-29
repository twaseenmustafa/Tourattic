"use client";
// Everything about sending files. One queue for the whole site: it lives outside the pages, so people can go on looking around while it works.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createUploadQueue, queueStats } from "../utils/uploadQueue";
import { putChunk, queryStatus, waitForOnline, isOnline } from "../utils/driveTransport";
import { convertFile, photoLanes } from "../utils/convertClient";
import { mediaType } from "../utils/mediaType";
import { localNaive } from "../utils/tripLogic";

// fetch() that turns dropped connections into {network:true} and HTTP errors into {status}, as the queue expects.
async function api(url, body) {
  let r;
  try {
    r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Network connection lost"), { network: true });
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Request failed (${r.status})`), { status: r.status });
  return data;
}

// item.code: the trip. When the trip got a new link while the server was answering, the same question goes to the new one.
async function tripApi(item, path, body) {
  const { code } = item;
  try {
    return await api(`/api/t/${code}/${path}`, body);
  } catch (err) {
    if (item.code !== code) return tripApi(item, path, body);
    throw err;
  }
}

// Makes files smaller on the phone, uploads them straight to the owner's Drive, records them on the server.
const makeQueue = ({ onChange }) => createUploadQueue({
  preparing: photoLanes(),
  transport: {
    createSession: async (item) => (await tripApi(item, "uploads", { name: item.blob.name || item.file.name, mimeType: mediaType(item.blob) || mediaType(item.file), size: item.blob.size })).url,
    putChunk: async (...chunk) => {
      const r = await putChunk(...chunk);
      const reason = r.status === 403 && r.body?.error?.errors?.[0]?.reason;
      // Drive can also get full in the middle of a photo: say the same words as the server does.
      if (reason === "storageQuotaExceeded") throw Object.assign(new Error("The trip owner's Google Drive is full."), { status: 403 });
      if (/rateLimitExceeded/i.test(reason)) throw Object.assign(new Error("Google Drive is busy. Please try again in a minute."), { status: 429 });
      return r;
    },
    queryStatus,
  },
  prepare: async (item, onProgress) => {
    const { blob, ...meta } = await convertFile(item.file, onProgress);
    return { blob, meta };
  },
  onFinalize: async (item, result) => {
    const { media } = await tripApi(item, "media", { fileId: result?.id, originalBytes: item.file.size, exifTime: item.meta.exifTime, localTime: localNaive(item.file.lastModified), width: item.meta.width, height: item.meta.height, ...(item.cover && { cover: true }) });
    item.row = { ...media, ...tileOf(item), code: item.code, at: Date.now() };
    looks.set(media.id, tileOf(item));
  },
  onChange,
  waitForOnline,
  isOnline,
});

/* ---------- the site's queue ---------- */

let queue;
let state = { items: [], stats: queueStats([]), busy: false };
const EMPTY = state;
const listeners = new Set();
const listen = (f) => (listeners.add(f), () => listeners.delete(f));
const tell = () => listeners.forEach((f) => f());

// Many files send at once and each tells its progress many times a second: the page follows 8 times a second.
let timer, late;
function follow(items) {
  if (timer) return (late = true);
  const stats = queueStats(items); // first: it remembers in each file how far the ring has come
  const busy = items.some((i) => i.status !== "done" && i.status !== "error");
  const over = state.busy && !busy;
  if (busy !== state.busy) stayAwake(busy);
  items.forEach((i) => ready(i) && tileOf(i));
  state = { items: items.map((i) => ({ ...i })), stats, busy };
  gather(items, !busy);
  tell();
  if (over) dispatchEvent(new Event("all-sent"));
  timer = setTimeout(() => { timer = null; if (late) { late = false; follow(items); } }, 120);
}

// Warn before leaving the site and keep the screen on while sending (a sleeping phone drops the connection).
const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
let lock;
const grab = () => document.visibilityState === "visible" && navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
function stayAwake(on) {
  const change = on ? "addEventListener" : "removeEventListener";
  window[change]("beforeunload", warn);
  document[change]("visibilitychange", grab);
  if (on) grab();
  else lock?.release().catch(() => {});
}

// trip: { code, name, maker, isOwner }. cover: the photo also goes on the ticket.
export function sendFiles(files, trip, cover) {
  queue ||= makeQueue({ onChange: follow });
  if (!state.busy) clearSent(); // a new round counts from zero
  queue.add(files, { code: trip.code, trip, cover });
}
export const retryFailed = () => queue.items.filter((i) => i.status === "error").forEach((i) => queue.retry(i.id));
export function clearSent(more) {
  if (!queue) return;
  for (const i of queue.items) if (i.row && !i.gone) before.push(i.row);
  queue.clear(more);
}
// The maker made a new link for the trip: files still on their way must use it.
export function moveUploads(from, to) {
  const refused = queue?.items.filter((i) => i.code === from && i.status === "error") || []; // some already knocked at the old link
  if (queue) for (const x of [...before, ...queue.items.flatMap((i) => [i, i.trip, i.coming, i.row])]) if (x?.code === from) x.code = to;
  refused.forEach((i) => queue.retry(i.id));
  redo();
}
// A page that needs only one fact asks for that one, and is not drawn again with every step of the ring.
export const useUploads = (pick = (s) => s) => useSyncExternalStore(listen, () => pick(state), () => pick(EMPTY));

/* ---------- new photos in the album, before the server's list has them ---------- */

// The small picture this phone made itself, kept until the page is closed. key: the tile stays the same tile when its photo gets a number.
const looks = new Map();
export const withLook = (m) => (looks.has(m.id) ? { ...m, ...looks.get(m.id) } : m);
const tileOf = (i) => {
  i.look ??= i.meta.thumb ? URL.createObjectURL(i.meta.thumb) : null;
  return { key: `up-${i.id}`, look: i.look };
};
const ready = (i) => i.uploadSize != null && i.status !== "error" && !i.gone;
const NONE = [];
let before = []; // sent in an earlier round
let arrived = new Map(); // trip code → photos and videos, sent or on their way
let shape = "", last = 0;
// At most once a second: an album of thousands is put in order again each time.
function gather(items, end) {
  const now = items.filter(ready).length + items.filter((i) => i.row).length * 1e6;
  const next = `${now} ${before.length}`;
  if (next === shape || (!end && Date.now() - last < 1000)) return;
  shape = next;
  last = Date.now();
  const all = new Map();
  const put = (m) => { if (!all.has(m.code)) all.set(m.code, []); all.get(m.code).push(m); };
  before.forEach(put);
  for (const i of items) {
    if (!ready(i)) continue;
    put(i.row || (i.coming ||= { ...tileOf(i), code: i.code, id: `up-${i.id}`, coming: true, name: i.name, mime: mediaType(i.blob) || mediaType(i.file), takenAt: `${i.meta.exifTime || localNaive(i.file.lastModified) || new Date().toISOString().slice(0, 19)}Z`, bytes: i.uploadSize, width: i.meta.width, height: i.meta.height }));
  }
  arrived = all;
}
// A photo that was deleted must not come back from here.
export function forget(id) {
  for (const i of queue?.items || []) if (i.row?.id === id) i.gone = true;
  before = before.filter((m) => m.id !== id);
  redo();
}
const redo = () => { shape = ""; last = 0; if (queue) follow(queue.items); };
export const useArrived = (code) => useSyncExternalStore(listen, () => arrived.get(code) || NONE, () => NONE);

/* ---------- one photo for the ticket, in view ---------- */

export function useCoverUpload(code) {
  const [item, setItem] = useState(null);
  const own = useRef(null);
  useEffect(() => { own.current = makeQueue({ onChange: ([i]) => setItem({ status: i.status, error: i.error }) }); }, []);
  return [item, (file) => own.current.add([file], { code, cover: true })];
}
