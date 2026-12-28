"use client";
import { useEffect, useRef, useState } from "react";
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

// Uploads for one trip: make smaller on the phone, upload straight to the owner's Drive, record on the server.
// cover: the photo also becomes the ticket picture (only the trip owner can do that).
export function useTripUploader(code, { cover = false } = {}) {
  const [items, setItems] = useState([]);
  const queue = useRef(null);

  if (!queue.current && typeof window !== "undefined") {
    let timer, late;
    queue.current = createUploadQueue({
      preparing: photoLanes(),
      transport: {
        createSession: async (item) => (await api(`/api/t/${code}/uploads`, { name: item.blob.name || item.file.name, mimeType: mediaType(item.blob) || mediaType(item.file), size: item.blob.size })).url,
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
      onFinalize: (item, result) =>
        api(`/api/t/${code}/media`, { fileId: result?.id, originalBytes: item.file.size, exifTime: item.meta.exifTime, localTime: localNaive(item.file.lastModified), width: item.meta.width, height: item.meta.height, ...(cover && { cover }) }),
      // Many files send at once and each tells its progress many times a second: the page follows 8 times a second.
      onChange: function show(list) {
        if (timer) return (late = true);
        setItems(list.map((i) => ({ ...i })));
        timer = setTimeout(() => { timer = null; if (late) { late = false; show(list); } }, 120);
      },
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
