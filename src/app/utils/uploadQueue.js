// Resumable upload queue for Google Drive resumable sessions. Pure logic: the network is an injected transport.
//
// transport = {
//   createSession(item)                         -> Promise<sessionUrl>           (throws {status} on HTTP errors)
//   putChunk(url, blob, start, total, onBytes)  -> Promise<{status, range, body}>  (throws {network: true} on drops)
//   queryStatus(url, total)                     -> Promise<{status, range, body}>
// }
// Compression runs one file at a time (CPU/memory bound); uploads run `concurrency` at a time (network bound).

export const CHUNK_SIZE = 8 * 1024 * 1024; // must stay a multiple of 256 KiB (Google's rule for non-final chunks)
export const UPLOAD_CONCURRENCY = 3;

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
  chunkSize = CHUNK_SIZE,
  maxRetries = 6, // for server errors; network drops retry forever (auto-resume)
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  isOnline = () => true,
  waitForOnline = () => Promise.resolve(),
}) {
  const items = [];
  let compressing = false;
  let uploading = 0;
  let idleWaiters = [];
  let nextId = 1;

  const emit = () => {
    onChange(items);
    if (items.every((i) => i.status === "done" || i.status === "error")) {
      idleWaiters.forEach((r) => r());
      idleWaiters = [];
    }
  };

  function pump() {
    const ready = items.filter((i) => i.status === "ready");
    if (!compressing && ready.length < concurrency) {
      const next = items.find((i) => i.status === "queued");
      if (next) runPrepare(next);
    }
    while (uploading < concurrency) {
      const next = items.find((i) => i.status === "ready");
      if (!next) break;
      runUpload(next);
    }
  }

  async function runPrepare(item) {
    compressing = true;
    item.status = "compressing";
    emit();
    try {
      const { blob, meta } = await prepare(item);
      item.blob = blob;
      item.meta = meta || {};
    } catch {
      item.blob = item.file; // never block an upload on compression
      item.meta = {};
    }
    item.uploadSize = item.blob.size;
    item.status = "ready";
    compressing = false;
    emit();
    pump();
  }

  async function runUpload(item) {
    uploading++;
    item.status = "uploading";
    emit();
    try {
      await upload(item);
    } finally {
      uploading--;
      emit();
      pump();
    }
  }

  async function upload(item) {
    let serverErrors = 0;
    let netErrors = 0;
    let needsSync = false;
    const size = item.uploadSize;

    for (;;) {
      try {
        if (item.result) {
          await onFinalize(item, item.result);
          item.status = "done";
          item.sent = size;
          return;
        }
        if (!item.url) {
          item.url = await transport.createSession(item);
          item.sent = 0;
          needsSync = false;
        } else if (needsSync) {
          const r = await transport.queryStatus(item.url, size);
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
          const end = Math.min(start + chunkSize, size);
          const r = await transport.putChunk(item.url, item.blob.slice(start, end), start, size, (loaded) => {
            item.progress = start + loaded;
            onChange(items);
          });
          if (DONE(r.status)) {
            item.result = r.body;
            break;
          }
          if (r.status === 404 || r.status === 410) {
            item.url = null;
            break;
          }
          if (r.status !== 308) throw Object.assign(new Error(`Upload failed (${r.status})`), { status: r.status });
          item.sent = parseRange(r.range);
          item.progress = item.sent;
          serverErrors = 0;
          netErrors = 0;
          emit();
        } while (item.sent < size);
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
    add(files) {
      for (const file of files) {
        items.push({ id: nextId++, file, name: file.name, size: file.size, status: "queued", sent: 0, progress: 0 });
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
    get items() {
      return items;
    },
    whenIdle() {
      return items.every((i) => i.status === "done" || i.status === "error") ? Promise.resolve() : new Promise((r) => idleWaiters.push(r));
    },
  };
}

// Totals for the progress ring and the "saved X of your data" line.
export function queueStats(items) {
  let total = 0, sent = 0, original = 0, saved = 0, done = 0, failed = 0, paused = 0;
  for (const i of items) {
    const size = i.uploadSize ?? i.size;
    total += size;
    sent += i.status === "done" ? size : Math.min(i.progress || 0, size);
    original += i.size;
    if (i.uploadSize != null) saved += i.size - i.uploadSize;
    if (i.status === "done") done++;
    if (i.status === "error") failed++;
    if (i.status === "paused") paused++;
  }
  return { total, sent, original, saved, done, failed, paused, count: items.length, fraction: total ? sent / total : 0 };
}
