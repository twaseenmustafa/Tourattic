// Streams what people save straight to the browser's download manager, so a 2 GB ZIP never sits in phone memory. Also plays films.
// After a change here or in pieces.js, raise the number in utils/zipDownload.js.
importScripts("/vendor/client-zip-2.6.0.js", "/pieces.js"); // downloadZip (client-zip 2.6.0, MIT), pieces

const jobs = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", ({ data }) => {
  if (data?.type === "end") {
    jobs.get(data.id)?.film.end();
    jobs.delete(data.id);
  }
  if (data?.type !== "job") return; // "ping" messages only keep this worker alive
  pieces.grants.set(data.files[0].code, Promise.resolve(data.grant));
  if (data.kind === "film") data.film = pieces.film(data.files[0]); // its first seconds are on their way before anybody presses play
  jobs.set(data.id, data);
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/__zip/")) return;
  const job = jobs.get(url.pathname.split("/")[2]);
  if (!job) return e.respondWith(new Response("This download link expired. Go back and tap Save again.", { status: 404 }));
  if (job.film) return e.respondWith(play(job, e.request.headers.get("range")));
  jobs.delete(job.id);
  e.respondWith(job.kind === "zip" ? zip(job) : one(job));
});

const saveAs = (name) => ["Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name)}`];

function zip(job) {
  const r = downloadZip(pieces.forZip(job.files), { metadata: job.files.map((f) => ({ name: f.path, size: f.size })) });
  const headers = new Headers(r.headers);
  headers.set(...saveAs(job.name));
  return new Response(r.body, { headers });
}

const flow = (next, cancel) => new ReadableStream({
  async pull(c) {
    const chunks = await next();
    if (!chunks) return c.close();
    for (const chunk of chunks) c.enqueue(chunk);
  },
  cancel,
});
// Files come from guests: the browser never runs them as a page of ours.
const SAFE = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" };

// One big file to save.
function one({ name, files: [f] }) {
  const stop = new AbortController();
  const all = pieces.load(pieces.cut(f), { signal: stop.signal });
  return new Response(flow(async () => (await all.next()).value, () => stop.abort()), {
    headers: new Headers([["Content-Type", "application/octet-stream"], ["Content-Length", f.size], saveAs(name), ...Object.entries(SAFE)]),
  });
}

// The part of a film that the player asks for.
function play({ film, files: [f] }, range) {
  const [, a, b] = /^bytes=(\d+)-(\d*)$/.exec(range || "") || [];
  let at = Number(a || 0);
  const to = b ? Math.min(Number(b) + 1, f.size) : f.size;
  if (at >= to) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${f.size}` } });
  const headers = {
    ...SAFE,
    "Content-Type": f.mime.startsWith("video/") ? f.mime : "application/octet-stream",
    "Content-Length": to - at,
    "Accept-Ranges": "bytes",
    ...(a && { "Content-Range": `bytes ${at}-${to - 1}/${f.size}` }),
  };
  const body = flow(async () => {
    if (at >= to) return null;
    const chunks = [];
    for (const c of await film.from(at)) {
      if (at < to) chunks.push(c.subarray(0, to - at));
      at += c.length;
    }
    return chunks;
  });
  return new Response(body, { status: a ? 206 : 200, headers });
}
