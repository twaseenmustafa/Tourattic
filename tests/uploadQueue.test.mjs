import { test } from "node:test";
import assert from "node:assert/strict";
import { createUploadQueue, parseRange, queueStats } from "../src/app/utils/uploadQueue.js";

const KB = 256 * 1024;

// Deterministic pseudo-random bytes so every file has distinct, checkable content.
function makeFile(name, size, seed) {
  const b = new Uint8Array(size);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < size; i++) b[i] = (s = (s * 1664525 + 1013904223) >>> 0) >>> 24;
  return new File([b], name, { type: "image/jpeg" });
}

// In-memory stand-in for Google's resumable upload endpoint, with failure injection.
function fakeGoogle({ dropRate = 0, partialOnDrop = true, expireRate = 0, errorRate = 0, seed = 7 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const sessions = new Map();
  const stored = new Map(); // name -> Uint8Array
  let live = 0;
  const stats = { maxConcurrent: 0, puts: 0, drops: 0, expired: 0, errors: 0, sessions: 0 };
  const range = (n) => (n > 0 ? `bytes=0-${n - 1}` : null);

  const transport = {
    async createSession(item) {
      const url = `https://upload.example/session/${++stats.sessions}`;
      sessions.set(url, { name: item.name, total: item.uploadSize, data: new Uint8Array(item.uploadSize), got: 0 });
      return url;
    },
    async putChunk(url, blob, start, total, onBytes) {
      stats.puts++;
      live++;
      stats.maxConcurrent = Math.max(stats.maxConcurrent, live);
      try {
        await new Promise((r) => setImmediate(r));
        const sess = sessions.get(url);
        if (!sess) return { status: 404 };
        if (rnd() < expireRate) {
          stats.expired++;
          sessions.delete(url);
          return { status: 404 };
        }
        if (rnd() < errorRate) {
          stats.errors++;
          return { status: 503 };
        }
        assert.equal(start, sess.got, "client must resume exactly where the server stopped");
        assert.equal(total, sess.total);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (rnd() < dropRate) {
          stats.drops++;
          // Connection dies mid-chunk; Google may have persisted some 256 KiB-aligned prefix of it.
          const kept = partialOnDrop ? Math.floor((bytes.length * rnd()) / KB) * KB : 0;
          sess.data.set(bytes.subarray(0, kept), sess.got);
          sess.got += kept;
          onBytes(Math.floor(bytes.length / 2));
          throw Object.assign(new Error("network down"), { network: true });
        }
        sess.data.set(bytes, sess.got);
        sess.got += bytes.length;
        onBytes(bytes.length);
        if (sess.got === sess.total) {
          stored.set(sess.name, sess.data);
          return { status: 200, body: { id: `drive-${sess.name}`, size: String(sess.total) } };
        }
        return { status: 308, range: range(sess.got) };
      } finally {
        live--;
      }
    },
    async queryStatus(url) {
      const sess = sessions.get(url);
      if (!sess) return { status: 404 };
      if (sess.got === sess.total) return { status: 200, body: { id: `drive-${sess.name}`, size: String(sess.total) } };
      return { status: 308, range: range(sess.got) };
    },
  };
  return { transport, stored, stats };
}

const noSleep = async () => {};

async function assertStoredExactly(files, stored) {
  for (const f of files) {
    const want = new Uint8Array(await f.arrayBuffer());
    assert.deepEqual(stored.get(f.name), want, `${f.name} arrived byte-identical`);
  }
}

test("parseRange reads Google's Range header", () => {
  assert.equal(parseRange("bytes=0-8388607"), 8388608);
  assert.equal(parseRange(null), 0);
  assert.equal(parseRange(""), 0);
});

test("sends 6 files at a time and gets 3 ready at a time", async () => {
  const g = fakeGoogle();
  let compressingNow = 0, maxCompressing = 0;
  const q = createUploadQueue({
    transport: g.transport,
    chunkSize: KB,
    preparing: 3,
    sleep: noSleep,
    prepare: async (item) => {
      maxCompressing = Math.max(maxCompressing, ++compressingNow);
      await new Promise((r) => setImmediate(r));
      compressingNow--;
      return { blob: item.file };
    },
  });
  const files = Array.from({ length: 24 }, (_, i) => makeFile(`f${i}.jpg`, KB * 3 + 1000 * i, i + 1));
  q.add(files);
  await q.whenIdle();

  assert.ok(q.items.every((i) => i.status === "done"));
  assert.equal(g.stats.maxConcurrent, 6);
  assert.equal(maxCompressing, 3);
  await assertStoredExactly(files, g.stored);
});

test("resumes after network drops from the byte Google actually kept", async () => {
  const g = fakeGoogle({ dropRate: 0.3 });
  const q = createUploadQueue({ transport: g.transport, chunkSize: KB * 2, sleep: noSleep });
  const files = Array.from({ length: 10 }, (_, i) => makeFile(`d${i}.jpg`, KB * 9 + 77 * i, 100 + i));
  q.add(files);
  await q.whenIdle();

  assert.ok(g.stats.drops > 5, "the test actually dropped connections");
  assert.ok(q.items.every((i) => i.status === "done"));
  await assertStoredExactly(files, g.stored);
});

test("opens a new session when one expires (404) and retries 5xx with backoff", async () => {
  const g = fakeGoogle({ expireRate: 0.1, errorRate: 0.15 });
  const waits = [];
  const q = createUploadQueue({ transport: g.transport, chunkSize: KB, sleep: async (ms) => waits.push(ms), maxRetries: 50 });
  const files = Array.from({ length: 6 }, (_, i) => makeFile(`e${i}.jpg`, KB * 6, 200 + i));
  q.add(files);
  await q.whenIdle();

  assert.ok(g.stats.expired > 0 && g.stats.errors > 0);
  assert.ok(g.stats.sessions > files.length, "expired sessions were replaced");
  assert.ok(waits.length > 0 && waits.every((ms) => ms >= 1000 && ms <= 30_000));
  await assertStoredExactly(files, g.stored);
});

test("pauses while offline and continues when the network returns", async () => {
  const g = fakeGoogle({ dropRate: 1, seed: 3 });
  let online = true;
  let goOnline;
  const q = createUploadQueue({
    transport: g.transport,
    chunkSize: KB,
    sleep: noSleep,
    isOnline: () => online,
    waitForOnline: () => new Promise((r) => (goOnline = r)),
  });
  // First PUT drops and the phone goes offline.
  const realPut = g.transport.putChunk;
  g.transport.putChunk = async (...a) => {
    try {
      return await realPut(...a);
    } finally {
      online = false;
    }
  };
  const f = makeFile("p.jpg", KB * 3, 9);
  q.add([f]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(q.items[0].status, "paused");
  assert.equal(queueStats(q.items).paused, 1);

  g.transport.putChunk = realPut; // network is healthy again
  const healthy = fakeGoogle();
  Object.assign(g.transport, { putChunk: healthy.transport.putChunk, queryStatus: healthy.transport.queryStatus, createSession: healthy.transport.createSession });
  online = true;
  goOnline();
  await q.whenIdle();
  assert.equal(q.items[0].status, "done");
  await assertStoredExactly([f], healthy.stored);
});

test("a non-retryable error (e.g. 403 storage full) marks the file failed, others continue, retry works", async () => {
  const g = fakeGoogle();
  let failNext = true;
  const real = g.transport.createSession;
  g.transport.createSession = async (item) => {
    if (item.name === "bad.jpg" && failNext) throw Object.assign(new Error("Drive is full"), { status: 403 });
    return real(item);
  };
  const q = createUploadQueue({ transport: g.transport, chunkSize: KB, sleep: noSleep });
  const files = [makeFile("ok.jpg", KB * 2, 1), makeFile("bad.jpg", KB * 2, 2)];
  q.add(files);
  await q.whenIdle();
  assert.deepEqual(q.items.map((i) => i.status), ["done", "error"]);
  assert.equal(q.items[1].error, "Drive is full");

  failNext = false;
  q.retry(q.items[1].id);
  await q.whenIdle();
  assert.deepEqual(q.items.map((i) => i.status), ["done", "done"]);
  await assertStoredExactly(files, g.stored);
});

test("finalize runs once per file and is retried if the server hiccups", async () => {
  const g = fakeGoogle();
  const finalized = [];
  let hiccup = true;
  const q = createUploadQueue({
    transport: g.transport,
    chunkSize: KB,
    sleep: noSleep,
    onFinalize: async (item, driveFile) => {
      if (hiccup) {
        hiccup = false;
        throw Object.assign(new Error("db busy"), { status: 503 });
      }
      finalized.push(driveFile.id);
    },
  });
  q.add([makeFile("a.jpg", KB, 1), makeFile("b.jpg", KB + 5, 2)]);
  await q.whenIdle();
  assert.deepEqual(finalized.sort(), ["drive-a.jpg", "drive-b.jpg"]);
});

test("compressed size drives the stats and the 'saved' number", async () => {
  const g = fakeGoogle();
  const q = createUploadQueue({
    transport: g.transport,
    chunkSize: KB,
    sleep: noSleep,
    prepare: async (item) => ({ blob: item.file.slice(0, item.file.size / 2) }),
  });
  q.add([makeFile("c.jpg", KB * 4, 5)]);
  await q.whenIdle();
  const s = queueStats(q.items);
  assert.equal(s.saved, KB * 2);
  assert.equal(s.fraction, 1);
});

test("an empty file still completes", async () => {
  const g = fakeGoogle();
  const q = createUploadQueue({ transport: g.transport, sleep: noSleep });
  q.add([new File([], "empty.jpg")]);
  await q.whenIdle();
  assert.equal(q.items[0].status, "done");
});

test("stress: 300 files over a terrible network all arrive byte-identical, none twice", async () => {
  const files = Array.from({ length: 300 }, (_, i) => makeFile(`IMG_${i}.jpg`, 1 + ((i * 7919 * 101) % (3 * KB)), i + 1));
  const { transport, stored, stats } = fakeGoogle({ dropRate: 0.3, errorRate: 0.05, expireRate: 0.02, seed: 99 });
  const finalized = [];
  const q = createUploadQueue({ transport, chunkSize: KB, sleep: noSleep, onFinalize: async (item) => finalized.push(item.name) });
  q.add(files);
  await q.whenIdle();
  assert.equal(q.items.filter((i) => i.status === "done").length, 300);
  assert.equal(new Set(finalized).size, 300);
  assert.equal(finalized.length, 300);
  assert.ok(stats.drops > 100 && stats.errors > 10 && stats.expired > 2, JSON.stringify(stats));
  assert.ok(stats.maxConcurrent <= 6);
  await assertStoredExactly(files, stored);
});

test("a long video never holds up the photos, and only one is converted at a time", async () => {
  const g = fakeGoogle();
  let films = 0, release;
  const hold = new Promise((r) => (release = r));
  const q = createUploadQueue({
    transport: g.transport,
    preparing: 2,
    sleep: noSleep,
    prepare: async (item) => {
      if (item.video) { assert.equal(++films, 1); await hold; films--; }
      return { blob: item.file };
    },
  });
  const video = (n) => new File([new Uint8Array(50)], `v${n}.mov`, { type: "video/quicktime" });
  q.add([video(1), video(2), video(3), ...Array.from({ length: 20 }, (_, i) => makeFile(`p${i}.jpg`, 500, i + 1))]);
  await new Promise((r) => setTimeout(r, 50));
  const s = queueStats(q.items);
  assert.deepEqual([s.done, s.photosLeft, s.videosLeft], [20, 0, 3]);
  release();
  await q.whenIdle();
  assert.equal(queueStats(q.items).fraction, 1);
});

test("the ring never moves back, and agrees with the number of finished files", async () => {
  const g = fakeGoogle({ dropRate: 0.4, errorRate: 0.1 });
  let last = 0, checks = 0;
  const q = createUploadQueue({
    transport: g.transport,
    chunkSize: KB,
    maxRetries: 50,
    sleep: noSleep,
    onChange: (items) => {
      const s = queueStats(items);
      checks++;
      assert.ok(s.fraction >= last - 1e-9, `${s.fraction} after ${last}`);
      assert.ok(s.fraction >= s.done / s.count - 1e-9 && (s.fraction < 1 || s.done === s.count));
      assert.equal(s.done + s.photosLeft, s.count);
      last = s.fraction;
    },
  });
  q.add(Array.from({ length: 40 }, (_, i) => makeFile(`r${i}.jpg`, KB * 2 + i, i + 1)));
  await q.whenIdle();
  assert.equal(last, 1);
  assert.ok(checks > 200);
});

test("files that wait stay on the phone: few are held ready, and a sent one is let go", async () => {
  const g = fakeGoogle();
  let most = 0;
  const q = createUploadQueue({ transport: g.transport, preparing: 3, sleep: noSleep, onChange: (items) => (most = Math.max(most, items.filter((i) => i.blob).length)) });
  q.add(Array.from({ length: 200 }, (_, i) => makeFile(`m${i}.jpg`, 2000, i + 1)));
  await q.whenIdle();
  assert.ok(most <= 33, `${most} files in memory`);
  assert.ok(q.items.every((i) => i.blob === null));
});

test("a photo refused because old bytes were still arriving is sent after all", async () => {
  const g = fakeGoogle();
  let refused = 0;
  const transport = { ...g.transport, putChunk: async (...a) => (++refused < 6 && a[2] > 0 ? { status: 400 } : g.transport.putChunk(...a)) };
  const q = createUploadQueue({ transport, chunkSize: KB, sleep: noSleep });
  q.add([makeFile("late.jpg", KB * 3, 7)]);
  await q.whenIdle();
  assert.equal(q.items[0].status, "done");
});

test("a file that Drive has whole but never finishes is started again, without asking in a tight circle", async () => {
  const g = fakeGoogle();
  let asked = 0;
  const first = "https://upload.example/session/1";
  const transport = { ...g.transport,
    putChunk: async (url, ...a) => (url === first ? (asked++, { status: 308, range: `bytes=0-${KB - 1}` }) : g.transport.putChunk(url, ...a)),
    queryStatus: async (url, ...a) => (url === first ? (asked++, { status: 308, range: `bytes=0-${KB - 1}` }) : g.transport.queryStatus(url, ...a)) };
  const done = [];
  const q = createUploadQueue({ transport, prepare: async (i) => ({ blob: i.file, meta: {} }), onFinalize: async (i) => { done.push(i.name); }, sleep: () => new Promise((r) => setImmediate(r)) });
  q.add([makeFile("a.jpg", KB, 3)]);
  while (!done.length && asked < 50) await new Promise((r) => setTimeout(r, 2));
  assert.deepEqual(done, ["a.jpg"]);
  assert.ok(asked <= 10, `asked ${asked} times`);
  // Never finished at all: it ends as "not sent", and was not sent whole again and again.
  const f = fakeGoogle(), never = async () => ({ status: 308, range: `bytes=0-${KB - 1}` });
  const p = createUploadQueue({ transport: { ...f.transport, putChunk: never, queryStatus: never }, prepare: async (i) => ({ blob: i.file, meta: {} }), sleep: () => new Promise((r) => setImmediate(r)) });
  p.add([makeFile("b.jpg", KB, 4)]);
  await p.whenIdle();
  assert.equal(p.items[0].status, "error");
  assert.ok(f.stats.sessions <= 2);
});
