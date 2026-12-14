// Streams trip ZIPs straight to the browser's download manager, so a 2 GB part never sits in phone memory.
importScripts("/vendor/client-zip-2.6.0.js"); // defines downloadZip (client-zip 2.6.0, MIT)

const jobs = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  if (e.data?.type === "zip") jobs.set(e.data.id, e.data); // "ping" messages only keep this worker alive
});

// whole: also read the file to its end here, so one that breaks in the middle is asked for again.
async function fetchRetry(url, whole) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { credentials: "same-origin" });
      if (r.ok) return whole ? await r.blob() : r;
      if (r.status < 500 || i >= 4) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      if (i >= 4) throw err;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/__zip/")) return;
  const job = jobs.get(url.pathname.split("/")[2]);
  if (!job) {
    e.respondWith(new Response("This download link expired. Go back and tap Download again.", { status: 404 }));
    return;
  }
  jobs.delete(job.id);
  async function* files() {
    // A failed file fails the whole download rather than producing a broken ZIP.
    // The next photos are fetched ahead, at most 4 x 20 MB in memory. Big videos flow through one at a time.
    const ahead = new Map();
    for (const [i, f] of job.files.entries()) {
      for (const n of job.files.slice(i, i + 4)) {
        if (n.size > 20e6 || ahead.has(n)) continue;
        ahead.set(n, fetchRetry(n.url, true));
        ahead.get(n).catch(() => {}); // the error is thrown below, when its turn comes
      }
      const input = await (ahead.get(f) || fetchRetry(f.url));
      ahead.delete(f);
      yield { name: f.path, input, size: f.size, lastModified: new Date(f.lastModified) };
    }
  }
  const zip = downloadZip(files(), { metadata: job.files.map((f) => ({ name: f.path, size: f.size })) });
  const headers = new Headers(zip.headers);
  headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(job.name)}`);
  e.respondWith(new Response(zip.body, { headers }));
});
