"use client";
// Everything about sending files. One queue for the whole site: it lives outside the pages, so people can go on looking around while it works.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createUploadQueue, queueStats } from "../utils/uploadQueue";
import { putChunk, queryStatus, waitForOnline, isOnline } from "../utils/driveTransport";
import { convertFile, filmLanes, hashFile, photoLanes } from "../utils/convertClient";
import { mediaType } from "../utils/mediaType";
import { localNaive, sameFile, whenTaken } from "../utils/tripLogic";
import { isMobile } from "../utils/device";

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

// farFile: a file behind a public link. It never comes to this phone: its parts are only places, and the relay moves the bytes.
const farFile = (f) => ({ ...f, far: true, type: f.mime, lastModified: Date.parse(f.changed) || Date.now(), slice: (from, to) => ({ far: true, from, to, size: to - from }) });
const albums = new Map(); // trip code → its photos and videos
const mine = new Map(); // trip code and fingerprint → the file of this round
const albumOf = (code) => {
  if (!albums.has(code)) albums.set(code, fetch(`/api/t/${code}/media?there=1`).then((r) => (r.ok ? r.json() : { media: [] })).then((d) => d.media, () => (albums.delete(code), []))); // no answer: the server looks again at the end
  return albums.get(code);
};
// Of the files behind a link: those the album does not have, each once.
export async function newOnes(files, code) {
  if (!state.busy) albums.delete(code);
  const album = await albumOf(code), seen = new Set();
  return files.filter((f) => !album.some((m) => sameFile(f, m)) && !(f.hash && (seen.has(f.hash) || !seen.add(f.hash))));
}
// The one that is in the album already, or on its way in this round. What the album has is asked once a round.
async function known(item) {
  const f = { name: item.file.name, size: item.file.size, hash: item.hash };
  const twin = (await albumOf(item.code)).find((m) => sameFile(f, m));
  if (twin || !f.hash) return twin;
  const key = `${item.code} ${f.hash}`, first = mine.get(key);
  if (first && first !== item && first.status !== "error" && !first.gone && queue?.items.includes(first)) return first;
  mine.set(key, item);
}

// Asks the relay for one part, or how much has arrived. No header of our own: then the browser does not have to ask twice.
async function copyFar(url, part) {
  let r;
  try {
    r = await fetch(part ? `${url}&r=${part.from}-${part.to - 1}` : url, { method: "POST", credentials: "omit", signal: AbortSignal.timeout(120_000) });
    if (r.ok) return await r.json();
  } catch {
    throw Object.assign(new Error("Network connection lost"), { network: true });
  }
  return { status: r.status === 401 ? 404 : 503 }; // 401: the address got too old, a new one is asked for
}

// Makes files smaller on the phone, uploads them straight to the owner's Drive, records them on the server.
const makeQueue = ({ onChange }) => createUploadQueue({
  preparing: photoLanes(),
  films: filmLanes(),
  filmRoom: isMobile() ? 120e6 : 600e6,
  transport: {
    createSession: async (item) => (await tripApi(item, "uploads", { name: item.blob.name || item.file.name, mimeType: mediaType(item.blob) || mediaType(item.file), size: item.blob.size, hash: item.keep ? undefined : item.hash, ...(item.file.far && { from: { id: item.file.id, key: item.file.key } }) })).url,
    putChunk: async (...chunk) => {
      const r = await (chunk[1].far ? copyFar(chunk[0], chunk[1]) : putChunk(...chunk));
      if (r.source) throw Object.assign(new Error("Google does not give this file out right now. Try again later."), { status: r.status });
      const reason = r.status === 403 && r.body?.error?.errors?.[0]?.reason;
      // Drive can also get full in the middle of a photo: say the same words as the server does.
      if (reason === "storageQuotaExceeded") throw Object.assign(new Error("The trip owner's Google Drive is full."), { status: 403 });
      if (/rateLimitExceeded/i.test(reason)) throw Object.assign(new Error("Google Drive is busy. Please try again in a minute."), { status: 429 });
      return r;
    },
    queryStatus: (url, total) => (url.includes("/copy?j=") ? copyFar(url) : queryStatus(url, total)),
  },
  prepare: async (item, onProgress) => {
    item.hash = item.file.far ? item.file.hash : await hashFile(item.file);
    const same = !item.cover && !item.keep && (await known(item));
    if (same) return { same };
    if (item.file.far) return { blob: item.file, meta: item.file };
    const { blob, ...meta } = await convertFile(item.file, onProgress);
    return { blob, meta };
  },
  onFinalize: async (item, result) => {
    const { media, same } = await tripApi(item, "media", { fileId: result?.id, originalBytes: item.file.size, exifTime: item.meta.exifTime, localTime: localNaive(item.file.lastModified), width: item.meta.width, height: item.meta.height, ...(item.file.far && { zone: new Date(item.file.lastModified).getTimezoneOffset() }), ...(item.cover && { cover: true }), ...(item.keep && { keep: true }) });
    if (item.meta.onDisk) item.meta.drop();
    item.same = same && media;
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
  if (busy !== state.busy) stayOpen("sending", busy);
  items.forEach((i) => ready(i) && tileOf(i));
  state = { items: items.map((i) => ({ ...i })), stats, busy };
  gather(items, !busy);
  tell();
  if (over) dispatchEvent(new Event("all-sent"));
  timer = setTimeout(() => { timer = null; if (late) { late = false; follow(items); } }, 120);
}

// Warn before leaving the site and keep the screen on while files are sent or zipped (a sleeping phone drops the connection).
const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
let lock;
const grab = () => document.visibilityState === "visible" && navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
const working = new Set(); // sending, and every ZIP that is made
export function stayOpen(who, open) {
  const was = working.size > 0;
  open ? working.add(who) : working.delete(who);
  const on = working.size > 0;
  if (on === was) return;
  const change = on ? "addEventListener" : "removeEventListener";
  window[change]("beforeunload", warn);
  document[change]("visibilitychange", grab);
  if (on) grab();
  else lock?.release().catch(() => {});
}

// trip: { code, name, maker, isOwner }. cover: the photo also goes on the ticket. keep: also what the album has already.
export function sendFiles(files, trip, { cover, keep } = {}) {
  queue ||= makeQueue({ onChange: follow });
  if (!state.busy) { clearSent(); albums.clear(); mine.clear(); } // a new round counts from zero
  queue.add(files.map((f) => (f instanceof File ? f : farFile(f))), { code: trip.code, trip, cover, keep });
}
// The person wants the duplicates too.
export function keepBoth() {
  const again = queue.items.filter((i) => i.same);
  clearSent();
  for (const i of again) queue.add([i.file], { code: i.code, trip: i.trip, keep: true });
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
// From a link: the album shows it when it is there, as this phone has no picture of it.
const ready = (i) => i.uploadSize != null && !(i.file.far && !i.row) && i.status !== "error" && !i.gone;
const NONE = [];
const mimeOf = (i) => mediaType(i.blob) || mediaType(i.file);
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
    put(i.row || (i.coming ||= { ...tileOf(i), code: i.code, id: `up-${i.id}`, coming: true, name: i.name, mime: mimeOf(i), takenAt: whenTaken({ name: i.name, video: mimeOf(i).startsWith("video/"), ownTime: i.meta.exifTime, fileTime: localNaive(i.file.lastModified) }, i.trip?.startsOn, i.trip?.endsOn), bytes: i.uploadSize, width: i.meta.width, height: i.meta.height }));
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
