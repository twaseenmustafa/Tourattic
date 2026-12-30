// Resumable upload queue for Google Drive resumable sessions. Pure logic: the network is an injected transport.
//
// transport = {
//   createSession(item)                         -> Promise<sessionUrl>           (throws {status} on HTTP errors)
//   putChunk(url, blob, start, total, onBytes)  -> Promise<{status, range, body}>  (throws {network: true} on drops)
//   queryStatus(url, total)                     -> Promise<{status, range, body}>
// }
// Three lanes that never wait for each other: getting files ready (prepare limits itself), sending bytes
// (`concurrency` at a time), and the short server calls before and after. A few files are always ready ahead of the network.

import { mediaType } from "./mediaType.js";

export const UPLOAD_CONCURRENCY = 6;

// Google's 308 Range header: "bytes=0-N" means N+1 bytes are persisted. No header = nothing persisted yet.
export const parseRange = (h) => {
  const m = /bytes=0-(\d+)/.exec(h || "");
  return m ? Number(m[1]) + 1 : 0;
};

const retryableStatus = (s) => s === 408 || s === 429 || s >= 500;
const DONE = (s) => s === 200 || s === 201;

export function createUploadQueue({
  transport,
  prepare = async (item) => ({ blob: item.file }),
  onFinalize = async () => {},
  onChange = () => {},
  concurrency = UPLOAD_CONCURRENCY,
  preparing = 1, // how many photos prepare() may work on
  films = 1, // and how many videos, next to the photos
  filmRoom = 300e6, // bytes of finished videos that may wait in memory. The next one starts below that.
  chunkSize = Infinity, // a whole file in one request: Google keeps what arrived, so a dropped one still continues where it stopped
  maxRetries = 6, // for server errors; network drops retry forever (auto-resume)
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  isOnline = () => true,
  waitForOnline = () => Promise.resolve(),
}) {
  const items = [];
  // working: files past "ready". Some send, the others open or close their place in Drive, which is only waiting.
  const near = { most: concurrency, working: 0, sending: 0, waiters: [] };
  // Files that go from one Google Drive to another do not use this phone's internet, so more of them go at once.
  const far = { most: 16, working: 0, sending: 0, waiters: [] };
  const laneOf = (i) => (i.file.far ? far : near);
  const FAR_CHUNK = 32 * 2 ** 20;
  let idleWaiters = [];
  let nextId = 1;

  const finished = () => items.every((i) => i.status === "done" || i.status === "error");
  const emit = () => {
    onChange(items);
    if (finished()) {
      idleWaiters.forEach((r) => r());
      idleWaiters = [];
    }
  };

  function pump() {
    for (const i of items) {
      if (i.status === "ready" && laneOf(i).working < laneOf(i).most * 4) runUpload(i);
    }
    // Only a few finished files wait in memory, so 900 photos never sit there together.
    const now = items.filter((i) => i.status === "compressing");
    const waiting = items.filter((i) => i.status === "queued");
    let room = concurrency - items.filter((i) => i.status === "ready").length;
    const start = (list, free) => { for (const i of list.slice(0, Math.max(0, Math.min(free, room)))) { room--; runPrepare(i); } };
    start(waiting.filter((i) => i.file.far), room);
    // Videos have lanes of their own: a long one never holds up the photos. The shortest goes first, so it never holds up the others either.
    // An original lies on the phone's disk, not in memory: it does not count.
    const held = items.reduce((s, i) => s + (i.video && i.blob && i.blob !== i.file && !i.meta.onDisk ? i.blob.size : 0), 0);
    if (held < filmRoom) start(waiting.filter((i) => i.video && !i.file.far).sort((a, b) => a.size - b.size), films - now.filter((i) => i.video).length);
    start(waiting.filter((i) => !i.video && !i.file.far), preparing - now.filter((i) => !i.video).length);
  }

  async function runPrepare(item) {
    item.status = "compressing";
    emit();
    try {
      const { blob, meta, same } = await prepare(item, (part) => {
        item.prepared = part;
        onChange(items);
      });
      if (same) { // the trip has this very file already
        item.same = same;
        item.status = "done";
        emit();
        return pump();
      }
      item.blob = blob;
      item.meta = meta || {};
    } catch {
      item.blob = item.file; // never block an upload on converting
      item.meta = {};
    }
    item.prepared = 1;
    item.uploadSize = item.blob.size;
    item.status = "ready";
    emit();
    pump();
  }

  async function runUpload(item) {
    laneOf(item).working++;
    item.status = "uploading";
    emit();
    try {
      await upload(item);
    } finally {
      laneOf(item).working--;
      emit();
      pump();
    }
  }

  // One of the few places on the network. Waiting files get theirs in order.
  async function inSendLane(lane, fn) {
    if (lane.sending >= lane.most) await new Promise((r) => lane.waiters.push(r));
    else lane.sending++;
    try {
      return await fn();
    } finally {
      const next = lane.waiters.shift();
      next ? next() : lane.sending--;
    }
  }

  async function upload(item) {
    let serverErrors = 0;
    let netErrors = 0;
    let lostChecks = 0;
    let refused = 0;
    let whole = 0;
    let needsSync = false;
    const size = item.uploadSize;

    for (;;) {
      try {
        if (item.result) {
          await onFinalize(item, item.result);
          item.status = "done";
          item.sent = size;
          item.blob = null; // 900 finished photos must not stay in memory
          return;
        }
        if (!item.url) {
          item.url = await transport.createSession(item);
          item.sent = 0;
          needsSync = false;
        } else if (needsSync) {
          const r = await transport.queryStatus(item.url, size).catch((err) => {
            // Online, and still no answer about this file: some browsers cannot read Google's "308". Start it again.
            if (isOnline() && ++lostChecks > 2) {
              lostChecks = 0;
              item.url = null;
            }
            throw err;
          });
          lostChecks = 0;
          needsSync = false;
          if (DONE(r.status)) {
            item.result = r.body;
            continue;
          }
          if (r.status === 404 || r.status === 410) {
            item.url = null; // session expired (they last a week): start over
            continue;
          }
          if (r.status !== 308) throw Object.assign(new Error(`Status check failed (${r.status})`), { status: r.status });
          item.sent = parseRange(r.range);
        }

        do {
          const start = item.sent;
          const end = Math.min(start + (item.file.far ? FAR_CHUNK : chunkSize), size);
          const r = await inSendLane(laneOf(item), () => transport.putChunk(item.url, item.blob.slice(start, end), start, size, (loaded) => {
            item.progress = start + loaded;
            onChange(items);
          }));
          if (DONE(r.status)) {
            item.result = r.body;
            break;
          }
          if (r.status === 404 || r.status === 410) {
            item.url = null;
            break;
          }
          // Bytes of the dropped request were still arriving when we asked, so we continued at the wrong place. Ask again; the third time start over.
          if (r.status === 400) {
            if (++refused > 2) item.url = null;
            throw Object.assign(new Error("Upload failed (400)"), { status: 503 });
          }
          if (r.status !== 308) throw Object.assign(new Error(`Upload failed (${r.status})`), { status: r.status });
          item.sent = parseRange(r.range);
          item.progress = item.sent;
          if (item.sent < size) serverErrors = netErrors = 0;
          emit();
        } while (item.sent < size);
        // Every byte is there, but Drive does not finish the file. Wait longer each time (a big film takes a while), start over once, then say so.
        if (item.url && !item.result) {
          if (++whole === 5) item.url = null;
          throw Object.assign(new Error("Upload failed (308)"), { status: 503 });
        }
      } catch (err) {
        const network = err.network || err.status === 0;
        if (!network && !retryableStatus(err.status)) {
          item.status = "error";
          item.error = err.message;
          return;
        }
        if (!isOnline()) {
          item.status = "paused";
          emit();
          await waitForOnline();
        } else if (network) {
          await sleep(Math.min(1000 * 2 ** netErrors++, 30_000));
        } else {
          if (++serverErrors > maxRetries) {
            item.status = "error";
            item.error = err.message;
            return;
          }
          await sleep(Math.min(1000 * 2 ** (serverErrors - 1), 30_000));
        }
        item.status = "uploading";
        needsSync = Boolean(item.url) && !item.result; // ask Google how much it really kept
        emit();
      }
    }
  }

  return {
    // more: what the page wants to remember with each file, like the trip it goes to
    add(files, more) {
      for (const file of files) {
        items.push({ ...more, id: nextId++, file, name: file.name, size: file.size, video: mediaType(file).startsWith("video/"), status: "queued", sent: 0, progress: 0, prepared: 0 });
      }
      emit();
      pump();
    },
    retry(id) {
      const item = items.find((i) => i.id === id && i.status === "error");
      if (!item) return;
      item.error = undefined;
      item.status = item.blob ? "ready" : "queued";
      emit();
      pump();
    },
    // Takes finished files off the list, and with `failed` also the ones that could not be sent.
    clear({ failed = false } = {}) {
      for (let i = items.length; i--; ) if (items[i].status === "done" || (failed && items[i].status === "error")) items.splice(i, 1);
      emit();
    },
    get items() {
      return items;
    },
    whenIdle() {
      return finished() ? Promise.resolve() : new Promise((r) => idleWaiters.push(r));
    },
  };
}

// How far one file is, 0 to 1: a third for getting it ready, the rest for sending. It is 1 only when it is safe in Drive.
const PREPARE = 0.3;
function part(i) {
  if (i.status === "done") return 1;
  const sent = i.uploadSize ? Math.min(1, (i.progress || 0) / i.uploadSize) : 0;
  return (i.best = Math.max(i.best || 0, PREPARE * (i.prepared || 0) + (0.98 - PREPARE) * sent)); // a dropped connection never moves the ring back
}

// Everything the sending page shows comes from here, so the ring, the number in it and "still to go" always agree.
export function queueStats(items) {
  let parts = 0, saved = 0, same = 0, done = 0, failed = 0, paused = 0, photosLeft = 0, videosLeft = 0;
  for (const i of items) {
    parts += part(i);
    if (i.uploadSize != null) saved += i.size - i.uploadSize;
    if (i.same) same++;
    if (i.status === "done") done++;
    else i.video ? videosLeft++ : photosLeft++;
    if (i.status === "error") failed++;
    if (i.status === "paused") paused++;
  }
  return { saved, same, done, failed, paused, photosLeft, videosLeft, count: items.length, fraction: items.length ? parts / items.length : 0 };
}
