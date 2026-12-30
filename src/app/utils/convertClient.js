// The page's side of the converters: a few photos at a time and one video at a time, each in its own worker.
// Always resolves. If anything goes wrong, the original file is sent.
import { mediaType } from "./mediaType";
import { isApplePhone, isMobile } from "./device";
import { dateOf, findTiff } from "./photoMeta";
import { videoDate } from "./tripLogic";

const PHOTO = /^image\/(jpeg|png|hei[cf])$/;
const VIDEO = /^video\//;
const BIG = 9e6; // a photo of about 48 megapixels needs 200 MB while it is open: it goes alone on a phone
const TIME = { photo: 45_000, video: 60_000, hash: 30_000 }; // no sign of life for this long: give up and send the original

export const filmLanes = () => (isMobile() ? 1 : 2);
export const photoLanes = () => (isApplePhone() ? 2 : Math.max(2, Math.min(isMobile() ? 3 : 6, (navigator.hardwareConcurrency || 4) - 1)));

// One worker and the job it is on. It is thrown away after a crash (usually too little memory) or when it hangs.
function lane(make, wait) {
  let worker, seq = 0;
  return (data, onProgress) => new Promise((resolve) => {
    const id = ++seq;
    let timer;
    const end = (r, broken) => {
      clearInterval(timer);
      if (broken) { worker?.terminate(); worker = null; }
      resolve(r);
    };
    // Counted in small steps: a phone that slept for ten minutes has not waited ten minutes.
    const alive = () => { let left = wait; clearInterval(timer); timer = setInterval(() => (left -= 5000) <= 0 && end({ reason: "slow" }, true), 5000); };
    try {
      worker ||= make();
      worker.onerror = (e) => { e.preventDefault?.(); end({ reason: "crash" }, true); };
      worker.onmessage = ({ data: r }) => {
        if (r.id !== id) return;
        if (r.progress != null) { alive(); return onProgress?.(r.progress); }
        end(r);
      };
      alive();
      worker.postMessage({ id, ...data });
    } catch {
      end({ reason: "no-worker" }, true);
    }
  });
}

// iPhones before iOS 16.4. The pause lets the page move between two photos.
const inPage = ({ file, heic }) => new Promise((r) => setTimeout(r, 80)).then(() => import("./photoConvert")).then((m) => m.convertPhoto(file, heic)).catch((err) => ({ reason: String(err) }));
const photoWorker = () => new Worker(new URL("../workers/photo.worker.js", import.meta.url), { type: "module" });
const videoWorker = () => new Worker(new URL("../workers/video.worker.js", import.meta.url), { type: "module" });
const hashWorker = () => new Worker(new URL("../workers/hash.worker.js", import.meta.url), { type: "module" });
const lanes = { photo: [], video: [], hash: [] };
const free = { photo: [], video: [], hash: [] };
const waiting = [];
let alone = false; // a very big photo is open

function next() {
  for (let i = 0; i < waiting.length; i++) {
    const job = waiting[i];
    const most = job.kind === "video" ? filmLanes() : job.kind === "hash" ? 1 : photoLanes();
    const busy = lanes[job.kind].length - free[job.kind].length;
    if (busy >= most || (job.kind === "photo" && (alone || (job.big && busy)))) { if (job.kind === "photo" && job.big) return; continue; }
    waiting.splice(i--, 1);
    let run = free[job.kind].pop();
    if (!run) lanes[job.kind].push((run = job.kind === "video" ? lane(videoWorker, TIME.video) : job.kind === "hash" ? lane(hashWorker, TIME.hash) : typeof OffscreenCanvas === "undefined" ? inPage : lane(photoWorker, TIME.photo)));
    alone ||= job.big;
    run(job.data, job.onProgress).then((r) => {
      free[job.kind].push(run);
      if (job.big) alone = false;
      job.done(r);
      next();
    });
  }
}

// The fingerprint of the file as it lies on this phone. null: it could not be read, and then nothing is said about it.
export const hashFile = (file) => new Promise((done) => {
  if (typeof Worker === "undefined") return done(null);
  waiting.push({ kind: "hash", data: { file }, done: (r) => done(r.hash || null) });
  next();
});

// → { blob, thumb, exifTime, width, height, onDisk }. onDisk: the phone keeps the finished video for us until drop() is called.
export async function convertFile(file, onProgress) {
  const type = mediaType(file);
  const kind = PHOTO.test(type) ? "photo" : VIDEO.test(type) ? "video" : null;
  if (!kind || typeof Worker === "undefined") return { blob: file };
  const data = kind === "photo" ? { file, heic: /hei[cf]$/.test(type) } : { file, limit: isMobile() ? 200e6 : 1e9 };
  const { bytes, disk, id, done, reason, ...meta } = await new Promise((resolve) => {
    waiting.push({ kind, data, onProgress, big: kind === "photo" && isMobile() && file.size > BIG, done: resolve });
    next();
  });
  // Whatever happens to the file, the album still gets the day it was taken.
  if (kind === "photo") meta.exifTime ||= dateOf(findTiff(new Uint8Array(await file.slice(0, 1e6).arrayBuffer())));
  else meta.exifTime = await videoDate((at, len) => file.slice(at, at + len).arrayBuffer(), file.size).catch(() => null);
  if (!bytes && !disk) return { ...meta, blob: file };
  if (disk) Object.assign(meta, { onDisk: true, drop: () => navigator.storage.getDirectory().then((d) => d.getDirectoryHandle("films")).then((d) => d.removeEntry(disk.name)).catch(() => {}) });
  const [ext, mime] = kind === "photo" ? ["jpg", "image/jpeg"] : ["mp4", "video/mp4"];
  const name = `${file.name.replace(/\.[^.]*$/, "") || kind}.${ext}`;
  return { ...meta, blob: new File([bytes || disk], name, { type: mime, lastModified: file.lastModified }) };
}
