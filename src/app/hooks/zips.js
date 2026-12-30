"use client";
// Every ZIP people asked for, one after another. It lives outside the pages, so they can go on looking around.
import { useSyncExternalStore } from "react";
import "../../../public/pieces.js"; // the global "pieces"
import { isApplePhone, isMobile } from "../utils/device";
import { canStream, saveBlob, streamZip, zipFiles } from "../utils/zipDownload";
import { stayOpen } from "./uploads";

const jobs = []; // { id, name, files, bytes, status: "waiting" | "zipping" | "ready" | "saved" | "started" | "error", got, count, lost, error, file }
const NONE = [];
let state = NONE;
const listeners = new Set();
const listen = (f) => (listeners.add(f), () => listeners.delete(f));
function change(job, more) {
  Object.assign(job, more);
  state = jobs.map((j) => ({ ...j }));
  listeners.forEach((f) => f());
}
export const useZips = () => useSyncExternalStore(listen, () => state, () => NONE);

const remove = (id) => navigator.storage?.getDirectory?.().then((d) => d.getDirectoryHandle("zips")).then((d) => d.removeEntry(id)).catch(() => {});

async function wayFor(bytes) {
  if (!isApplePhone() && navigator.storage?.getDirectory) {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate().catch(() => ({}));
    if (quota - usage > bytes * 1.05 + 50e6) return "disk";
  }
  return canStream() && bytes > (isMobile() ? 0.3e9 : 1e9) ? "stream" : "memory";
}

async function run(job) {
  change(job, { status: "zipping", got: 0, error: null });
  stayOpen(job, true);
  const stream = () => streamZip(job.name, job.files).then(() => change(job, { status: "started" }));
  try {
    const way = await wayFor(job.bytes);
    if (way === "stream") return await stream();
    const grant = await pieces.grant(job.files[0].code);
    if (job.status === "stopped") return;
    const once = () => new Promise((resolve) => {
      job.worker = new Worker("/zip-worker.js");
      job.end = resolve;
      job.worker.onerror = (e) => { e.preventDefault?.(); resolve({ error: "The ZIP could not be made. Try again.", unborn: !job.got }); };
      job.worker.onmessage = ({ data }) => (data.bytes ? change(job, { got: data.bytes }) : resolve(data));
      job.worker.postMessage({ id: job.id, files: job.files, grant, disk: way === "disk" });
    });
    let r = await once();
    for (let n = 0; r.unborn && job.status === "zipping" && (n < 5 || navigator.onLine === false); n++) { // the internet went while the worker was loading
      await new Promise((go) => setTimeout(go, 2000));
      if (job.status === "zipping") r = await once();
    }
    job.worker.terminate();
    if (job.status === "stopped") return remove(job.id);
    if (r.error) {
      remove(job.id);
      if (r.full && canStream()) return await stream(); // no room to make it first: it is made while it is saved
      return change(job, { status: "error", error: r.error });
    }
    change(job, { file: new File([r.file], job.name, { type: "application/zip" }), lost: r.lost, status: "ready" });
    if (!isApplePhone()) saveZip(job.id); // an iPhone only saves right after a tap
    setTimeout(remove, 30 * 60_000, job.id); // the browser may still be copying it
  } catch (err) {
    change(job, { status: "error", error: err.message });
  } finally {
    stayOpen(job, false);
    const next = jobs.find((j) => j.status === "waiting");
    if (next && !jobs.some((j) => j.status === "zipping")) run(next);
  }
}

export function startZip(code, part) {
  const job = { id: crypto.randomUUID(), name: part.name, files: zipFiles(code, part), bytes: part.bytes, count: part.files.length, status: "waiting", got: 0 };
  jobs.push(job);
  change(job);
  if (!jobs.some((j) => j.status === "zipping")) run(job);
}
export function saveZip(id) {
  const job = jobs.find((j) => j.id === id);
  saveBlob(job.file, job.name);
  change(job, { status: "saved" });
}
export const retryZip = (id) => { const job = jobs.find((j) => j.id === id); pieces.grants.delete(job.files[0].code); run(job); };
// Stops it, or takes a finished one off the screen.
export function closeZip(id) {
  const at = jobs.findIndex((j) => j.id === id);
  if (at < 0) return;
  const [job] = jobs.splice(at, 1), going = job.status === "zipping";
  change(job, { status: "stopped" });
  if (going) job.end?.({});
}
