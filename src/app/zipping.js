"use client";
// The small bar while a ZIP is made: a ring, then "ZIP saved".
import { useEffect } from "react";
import { AlertCircle, Check, X } from "lucide-react";
import { Ring } from "./ui";
import { closeZip, retryZip, saveZip, useZips } from "./hooks/zips";

export default function Zipping() {
  const zips = useZips();
  const job = zips.find((j) => j.status === "zipping") || zips.at(-1);
  const over = job?.status === "saved" || job?.status === "started";
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(() => zips.forEach((j) => ["saved", "started"].includes(j.status) && closeZip(j.id)), job.lost ? 20_000 : 10_000);
    return () => clearTimeout(t);
  }, [over, job?.id]);
  if (!job) return null;

  const { status } = job, part = Math.min(1, job.got / job.bytes), left = zips.filter((j) => j.status === "waiting").length;
  const words = {
    zipping: `Zipping ${Math.floor(part * 100)}%`,
    ready: "Your ZIP is ready",
    saved: "ZIP saved",
    started: "Saving. Look in your Downloads",
    error: "The ZIP stopped",
  }[status];
  const small = status === "zipping" ? (left ? `${left} more after this` : null) : status === "error" ? job.error : job.lost ? `${job.lost} ${job.lost === 1 ? "was" : "were"} deleted from the album meanwhile` : status === "saved" ? "In your Downloads" : null;
  return (
    <div className="going zip" role={status === "error" ? "alert" : undefined}>
      <span className="ring" {...(status === "zipping" && { role: "progressbar", "aria-label": "Zipping", "aria-valuenow": Math.floor(part * 100) })}>
        {status === "zipping" ? <Ring part={part} r={11} line={3} /> : status === "error" ? <AlertCircle size={26} color="var(--danger)" aria-hidden="true" /> : <Check size={26} aria-hidden="true" />}
      </span>
      <span className="num">{words}{small && <small>{small}</small>}</span>
      {(status === "ready" || status === "saved") && <button className="link" onClick={() => saveZip(job.id)}>{status === "ready" ? "Save" : "Save again"}</button>}
      {status === "error" && <button className="link" onClick={() => retryZip(job.id)}>Try again</button>}
      <button className="x" aria-label={status === "zipping" ? "Stop zipping" : "Close"} onClick={() => closeZip(job.id)}><X size={20} aria-hidden="true" /></button>
    </div>
  );
}
