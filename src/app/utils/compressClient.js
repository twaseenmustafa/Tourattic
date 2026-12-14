// Main-thread side of the compression worker. Always resolves: on any failure the original file is used.
let worker;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/compress.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  // Crash (usually out of memory on a huge photo): fail every pending job to "keep original" and start fresh.
  worker.onerror = () => {
    for (const done of pending.values()) done({ compressed: false, reason: "worker-crash" });
    pending.clear();
    worker.terminate();
    worker = null;
  };
  return worker;
}

const looksJpeg = (f) => /^image\/jpe?g$/i.test(f.type) || /\.jpe?g$/i.test(f.name);

export async function compressFile(file) {
  if (!looksJpeg(file) || typeof Worker === "undefined") return { blob: file, meta: { reason: "not-jpeg" } };
  const res = await new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    getWorker().postMessage({ id, file });
  });
  if (!res.compressed) return { blob: file, meta: { reason: res.reason } };
  const blob = new File([res.bytes], file.name, { type: "image/jpeg", lastModified: file.lastModified });
  return { blob, meta: { width: res.width, height: res.height } };
}
