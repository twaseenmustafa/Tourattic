import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import relay from "../relay/worker.js";

const env = { SITE: "https://site.test", RELAY_KEY: randomBytes(32).toString("base64") };
const id = "0b27edce-c07c-46b2-9fd8-843290217aa0", other = "1b27edce-c07c-46b2-9fd8-843290217aa0";
const file = Uint8Array.from({ length: 5000 }, (_, i) => i % 251);
// The same as signValue in lib/server/crypto.js.
function pass(more = {}, key = env.RELAY_KEY) {
  const body = Buffer.from(JSON.stringify({ tid: "t1", code: randomBytes(5).toString("hex"), exp: Date.now() / 1000 + 60, ...more })).toString("base64url");
  return `${body}.${createHmac("sha256", Buffer.from(key, "base64")).update(body).digest("base64url")}`;
}
// The website and Google. site: the status of the website, old: how many keys are too old.
function world({ site = 200, old = 0 } = {}) {
  const seen = { site: 0, google: 0 };
  globalThis.fetch = async (url, { headers }) => {
    if (url === `${env.SITE}/api/relay`) {
      assert.equal(headers.Authorization, `Bearer ${env.RELAY_KEY}`);
      return site === 200 ? Response.json({ token: `key${++seen.site}`, ids: { [id]: "drive1" } }) : new Response("", { status: site });
    }
    assert.equal(url, "https://www.googleapis.com/drive/v3/files/drive1?alt=media");
    seen.google++;
    if (Number(headers.Authorization.slice(-1)) <= old) return new Response("", { status: 401 });
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(headers.Range || "") || [];
    return a ? new Response(file.slice(Number(a), b ? Number(b) + 1 : undefined), { status: 206, headers: { "content-range": "x", "set-cookie": "no" } }) : new Response(file, { headers: { "content-type": "image/jpeg" } });
  };
  return seen;
}
const get = (q, init, at = id) => relay.fetch(new Request(`https://relay.test/${at}?${q}`, init), env);
const same = async (r, want) => assert.deepEqual(new Uint8Array(await r.arrayBuffer()), want);

test("a friend with a pass gets the exact bytes, and never the Google key", async () => {
  const seen = world(), p = pass();
  const r = await get(`p=${p}&r=10-99`);
  assert.equal(r.status, 206);
  assert.ok(!JSON.stringify([...r.headers]).match(/key\d|cookie/));
  await same(r, file.slice(10, 100));
  await same(await get(`p=${p}`), file);
  await same(await get(`p=${p}`, { headers: { Range: "bytes=4000-" } }), file.slice(4000));
  assert.equal(seen.site, 1, "the website is asked once, not for every piece");
});

test("a wrong, old, changed or missing pass opens nothing and asks nobody", async () => {
  const seen = world();
  const [body, mac] = pass().split(".");
  const changed = Buffer.from(JSON.stringify({ tid: "t2", code: "x", exp: 9e9 })).toString("base64url");
  for (const p of ["", "x", "a.b", body, `${changed}.${mac}`, pass({ exp: 1 }), pass({}, randomBytes(32).toString("base64"))]) assert.equal((await get(`p=${p}`)).status, 401);
  assert.deepEqual(seen, { site: 0, google: 0 });
});

test("only files of this trip, only reading, only plain ranges", async () => {
  const seen = world(), p = pass();
  assert.equal((await get(`p=${p}`, {}, other)).status, 404);
  for (const at of ["", "../about", "drive1", `${id}/x`]) assert.ok([400, 401].includes((await get(`p=${p}`, {}, at)).status));
  for (const r of ["a", "0-1,5-9", "-5", "0-1%0d%0aX:1"]) assert.equal((await get(`p=${p}&r=${r}`)).status, 400);
  assert.equal((await get(`p=${p}`, { method: "POST" })).status, 405);
  assert.equal(seen.google, 0);
});

test("a changed link ends the pass, an old Google key is changed once", async () => {
  world({ site: 401 });
  assert.equal((await get(`p=${pass()}`)).status, 401);
  world({ site: 500 });
  assert.equal((await get(`p=${pass()}`)).status, 502);
  const seen = world({ old: 1 });
  await same(await get(`p=${pass()}`), file);
  assert.equal(seen.site, 2);
  world({ old: 9 });
  assert.equal((await get(`p=${pass()}`)).status, 502);
});

test("a copy goes only where the website signed it to go, whole or not at all", async () => {
  const to = "https://www.googleapis.com/upload/place1", sent = [];
  let refuse = null;
  globalThis.fetch = async (url, { headers, body }) => {
    if (url === `${env.SITE}/api/relay`) return Response.json({ key: "public1" });
    if (url === to) { sent.push([headers["Content-Range"], body && new Uint8Array(await new Response(body).arrayBuffer())]); return Response.json({ id: "new1" }); }
    assert.equal(url, "https://www.googleapis.com/drive/v3/files/pub1?alt=media&supportsAllDrives=true&key=public1");
    if (refuse) return Response.json({ error: { errors: [{ reason: refuse }] } }, { status: 403 });
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(headers.Range), part = file.slice(Number(a), Number(b) + 1);
    return new Response(part, { status: 206, headers: { "content-length": String(part.length) } });
  };
  const job = pass({ code: undefined, copy: "pub1", to, size: 5000 });
  const copy = (q) => relay.fetch(new Request(`https://relay.test/copy?${q}`, { method: "POST" }), env);
  const r = await copy(`j=${job}&r=0-4999`);
  const text = await r.text();
  assert.deepEqual(JSON.parse(text), { status: 200, range: null, body: { id: "new1" } });
  assert.ok(!text.includes("public1"));
  assert.deepEqual(sent, [["bytes 0-4999/5000", file]]);
  assert.equal((await copy(`j=${job}&r=0-5000`)).status, 400);
  assert.equal((await copy(`j=${pass()}&r=0-9`)).status, 401, "a friend's pass is not a job");
  assert.equal((await get(`p=${job}`)).status, 401, "and a job is not a pass");
  assert.equal((await copy(`j=${pass({ copy: "pub1", to, size: 5000 }, randomBytes(32).toString("base64"))}&r=0-9`)).status, 401);
  refuse = "downloadQuotaExceeded";
  assert.deepEqual(await (await copy(`j=${job}&r=0-9`)).json(), { status: 403, source: refuse });
  refuse = "userRateLimitExceeded";
  assert.equal((await (await copy(`j=${job}&r=0-9`)).json()).status, 503);
  assert.equal(sent.length, 1, "nothing was sent for a file that did not come");
});
