"use client";
import { useEffect, useRef, useState } from "react";
import { createUploadQueue, queueStats } from "../utils/uploadQueue";
import { putChunk, queryStatus, waitForOnline, isOnline } from "../utils/driveTransport";
import { compressFile } from "../utils/compressClient";
import { exifDate, localNaive, videoDate } from "../utils/tripLogic";

const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heif", webp: "image/webp", gif: "image/gif", dng: "image/x-adobe-dng", mp4: "video/mp4", mov: "video/quicktime", "3gp": "video/3gpp", mkv: "video/x-matroska", webm: "video/webm", m4v: "video/x-m4v" };
export const mediaType = (f) => (/^(image|video)\//.test(f.type) ? f.type : TYPES[f.name.split(".").pop().toLowerCase()] || "");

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

// Uploads for one trip: compress on the phone, upload straight to the owner's Drive, record on the server.
// cover: the photo also becomes the ticket picture (only the trip owner can do that).
export function useTripUploader(code, { cover = false } = {}) {
  const [items, setItems] = useState([]);
  const queue = useRef(null);

  if (!queue.current && typeof window !== "undefined") {
    queue.current = createUploadQueue({
      transport: {
        createSession: async (item) => (await api(`/api/t/${code}/uploads`, { name: item.file.name, mimeType: mediaType(item.file), size: item.blob.size })).url,
        // Drive can also get full in the middle of a photo: say the same words as the server does.
        putChunk: async (...chunk) => {
          const r = await putChunk(...chunk);
          if (r.status === 403 && r.body?.error?.errors?.[0]?.reason === "storageQuotaExceeded") throw Object.assign(new Error("The trip owner's Google Drive is full."), { status: 403 });
          return r;
        },
        queryStatus,
      },
      prepare: async (item) => {
        const head = await item.file.slice(0, 256 * 1024).arrayBuffer().catch(() => null);
        const f = item.file;
        const read = (at, len) => f.slice(at, at + len).arrayBuffer();
        const exifTime = (head && exifDate(head)) || (mediaType(f).startsWith("video/") ? await videoDate(read, f.size).catch(() => null) : null);
        const { blob, meta } = await compressFile(item.file);
        return { blob, meta: { ...meta, exifTime } };
      },
      onFinalize: (item, result) =>
        api(`/api/t/${code}/media`, { fileId: result?.id, originalBytes: item.file.size, exifTime: item.meta.exifTime, localTime: localNaive(item.file.lastModified), ...(cover && { cover }) }),
      onChange: (list) => setItems(list.map((i) => ({ ...i }))),
      waitForOnline,
      isOnline,
    });
  }

  const busy = items.some((i) => i.status !== "done" && i.status !== "error");

  // Warn before leaving and keep the screen awake while uploading (a sleeping phone drops the connection).
  useEffect(() => {
    if (!busy) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    let lock;
    const grab = () => navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    const onVisible = () => document.visibilityState === "visible" && grab();
    grab();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, [busy]);

  return {
    items,
    stats: queueStats(items),
    busy,
    add: (files) => queue.current.add(files),
    retry: (id) => queue.current.retry(id),
  };
}
