import test from "node:test";
import assert from "node:assert/strict";
import "../public/pieces.js";

const { pieces } = globalThis;
const file = Uint8Array.from({ length: 3_000_000 }, (_, i) => (i * 7 + (i >> 9)) % 251);
const f = { code: "abc", id: "m1", size: file.length };
const join = async (parts) => { const all = []; for await (const chunks of parts) all.push(...chunks); return Buffer.concat(all); };
const same = (got, want = file) => assert.ok(Buffer.compare(got, Buffer.from(want)) === 0, "the same bytes");

// A server that can break. answer(n, url, from, to) → a Response, or nothing for the right one.
function serve({ owner = false, relay = false, answer = () => {} } = {}) {
  const seen = { now: 0, most: 0, urls: [], n: 0, grants: 0 };
  pieces.grants.clear();
  globalThis.fetch = async (url, { headers = {} } = {}) => {
    if (url.endsWith("/direct")) { seen.grants++; return Response.json(owner ? { token: `key${seen.grants}`, ids: { m1: "drive1" } } : relay ? { relay: { url: "https://relay.test", pass: `pass${seen.grants}` } } : {}); }
    seen.urls.push(url);
    const [, a, b] = /(?:bytes|&r)=(\d+)-(\d+)/.exec(headers.Range || url) || [0, 0, file.length - 1];
    seen.most = Math.max(seen.most, ++seen.now);
    await new Promise((r) => setTimeout(r, 3));
    seen.now--;
    return answer(seen.n++, url, Number(a), Number(b) + 1, headers) || new Response(file.slice(Number(a), Number(b) + 1), { status: headers.Range || url.includes("&r=") ? 206 : 200 });
  };
  return seen;
}
const all = () => join(pieces.load(pieces.cut(f, { step: 100_000 })));

test("pieces come back in order, at most 8 at once from our server", async () => {
  const seen = serve();
  same(await all());
  assert.equal(seen.most, 8);
  assert.ok(seen.urls.every((u) => u === "/api/t/abc/media/m1"), "a friend's browser asks nobody else");
});

test("the owner loads from Google, more at once", async () => {
  const seen = serve({ owner: true });
  same(await all());
  assert.ok(seen.most > 8 && seen.most <= 20);
  assert.ok(seen.urls.every((u) => u.startsWith("https://www.googleapis.com/") && !u.includes("key")), "the key is never in an address");
});

test("goes on where a broken answer stopped", async () => {
  serve({ answer: (n, _u, a, b) => {
    if (n % 5 === 0) return new Response("busy", { status: 503 });
    if (n % 5 === 1) return new Response(file.slice(a, a + ((b - a) >> 1)), { status: 206 });
  } });
  same(await all());
});

test("an old Google key is changed, a blocked Google is left for our server", async () => {
  const old = serve({ owner: true, answer: (_n, u, _a, _b, h) => u.startsWith("https") && h.Authorization === "Bearer key1" ? new Response("", { status: 401 }) : null });
  same(await all());
  assert.equal(old.grants, 2);
  const blocked = serve({ owner: true, answer: (_n, u) => { if (u.startsWith("https")) throw new TypeError("blocked"); } });
  same(await join(pieces.load(pieces.cut(f))));
  assert.ok(blocked.urls.at(-1).startsWith("/api/"));
});

test("a file that is not there, or has another size, is never saved", async () => {
  const gone = serve({ answer: () => new Response("", { status: 404 }) });
  await assert.rejects(join(pieces.load(pieces.cut(f))), /404/);
  assert.equal(gone.n, 1);
  serve({ answer: (_n, _u, a, b) => new Response(new Uint8Array(b - a + 1), { status: 200 }) });
  await assert.rejects(join(pieces.load(pieces.cut(f))), /not the one/);
});

test("a film: any place, and nothing is loaded twice", async () => {
  const seen = serve();
  const film = pieces.film(f);
  const read = async (at, to) => { const got = []; while (at < to) for (const c of await film.from(at)) { got.push(c); at += c.length; } return Buffer.concat(got); };
  same((await read(0, 1_200_000)).subarray(0, 1_200_000), file.slice(0, 1_200_000));
  same(await read(2_400_001, file.length), file.slice(2_400_001));
  same(await read(5, file.length), file.slice(5));
  assert.ok(seen.urls.length <= 7, `${seen.urls.length} requests`); // 6 parts, and the one the jump broke off
  film.end();
});

test("a friend loads from the relay, more at once, without extra headers", async () => {
  const seen = serve({ relay: true, answer: (_n, _u, _a, _b, h) => assert.deepEqual(h, {}) });
  same(await all());
  assert.ok(seen.most > 8 && seen.most <= 20);
  assert.ok(seen.urls.every((u) => u.startsWith("https://relay.test/m1?p=pass1")));
});

test("a relay that is down, full or does not know the file: our server brings it, at most 8 at once", async () => {
  for (const broken of [() => { throw new TypeError("blocked"); }, () => new Response("", { status: 429 }), () => new Response("", { status: 404 })]) {
    let now = 0, most = 0;
    const seen = serve({ relay: true, answer: (_n, u, a, b) => {
      if (u.startsWith("https")) return broken();
      most = Math.max(most, ++now);
      return new Response(new ReadableStream({ async pull(c) { await new Promise((r) => setTimeout(r, 3)); c.enqueue(file.slice(a, b)); c.close(); now--; } }), { status: 206 });
    } });
    same(await all());
    assert.ok(most <= 8);
    assert.ok(seen.urls.filter((u) => u.startsWith("https")).length <= 40, "it is left alone soon");
  }
});

test("an old pass is changed", async () => {
  const seen = serve({ relay: true, answer: (_n, u) => (u.includes("p=pass1") ? new Response("", { status: 401 }) : null) });
  same(await all());
  assert.equal(seen.grants, 2);
});

test("a relay that takes the call and says nothing is left alone after 8 seconds", async () => {
  serve({ relay: true });
  const right = globalThis.fetch;
  globalThis.fetch = (url, init) => (url.startsWith("https") ? new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason))) : right(url, init));
  const t = Date.now();
  same(await all());
  assert.ok(Date.now() - t < 12_000);
});

test("one file the relay does not know comes from our server, the others stay with the relay", async () => {
  const seen = serve({ relay: true, answer: (_n, u) => (u.startsWith("https://relay.test/m2") ? new Response("", { status: 404 }) : null) });
  same(await join(pieces.load(pieces.cut({ ...f, id: "m2" }))));
  assert.ok(seen.urls.includes("/api/t/abc/media/m2"));
  same(await all());
  assert.ok(!seen.urls.includes("/api/t/abc/media/m1"));
});

test("a ZIP goes on without a photo that was deleted, and stops for one that breaks", async () => {
  assert.equal(typeof pieces.forZip, "function");
  const old = { fetch: globalThis.fetch, has: pieces.grants.get("Z") };
  pieces.grants.set("Z", Promise.resolve(null));
  globalThis.fetch = async (u) => (/gone/.test(u) ? new Response(null, { status: 404 }) : new Response(new Uint8Array(10)));
  const f = (id) => ({ code: "Z", id, size: 10, path: id, lastModified: 0 }), names = [], lost = [];
  let told = 0;
  for await (const x of pieces.forZip([f("a"), f("gone"), f("b")], lost, (n) => (told += n))) { names.push(x.name); for await (const _ of x.input); }
  assert.deepEqual([names, lost.map((x) => x.id), told], [["a", "b"], ["gone"], 20]);
  await assert.rejects(async () => { for await (const x of pieces.forZip([f("gone")])) for await (const _ of x.input); }, /404/);
  globalThis.fetch = old.fetch;
});
