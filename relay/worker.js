// The relay: brings a trip's files from Google Drive to friends, from a place near them. It runs on any edge host that knows
// fetch handlers. Settings: SITE (the address of the website) and the secret RELAY_KEY (the same one as on the website).
// It never tells anybody the Google key, and writes no addresses down: they hold the pass.
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const KEEP = 5 * 60_000; // a new link or a deleted photo is known here after 5 minutes at most

const trips = new Map(); // trip and link code → { at, token, ids }. Only answers live here, never a running request.

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// The pass is signed by the website (signValue in lib/server/crypto.js) and names one trip.
async function open(pass, env) {
  try {
    const [body, mac] = pass.split(".");
    const key = await crypto.subtle.importKey("raw", bytes(env.RELAY_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("HMAC", key, bytes(mac), new TextEncoder().encode(body)))) return null;
    const p = JSON.parse(new TextDecoder().decode(bytes(body)));
    return p.exp > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}

async function look(name, pass, env) {
  const r = await fetch(`${env.SITE}/api/relay`, { method: "POST", headers: { Authorization: `Bearer ${env.RELAY_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ pass }) });
  if (!r.ok) {
    trips.delete(name);
    throw Object.assign(new Error("The website said no"), { status: r.status === 401 ? 401 : 502 });
  }
  const trip = { ...(await r.json()), at: Date.now() };
  trips.delete(name);
  trips.set(name, trip);
  if (trips.size > 50) trips.delete(trips.keys().next().value);
  return trip;
}

// No cookies are used here, the pass is everything. So any page may ask.
const OPEN = { "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Referrer-Policy": "no-referrer" };
const no = (status) => new Response(null, { status, headers: { ...OPEN, "Cache-Control": "no-store" } });

// The key for public files. It comes from the website, so it lives in one place only.
let source = { at: 0 };
async function sourceKey(pass, env) {
  if (Date.now() - source.at > KEEP) source = { ...(await look("source", pass, env)), at: Date.now() };
  return source.key;
}

const tell = (d) => Response.json(d, { headers: { ...OPEN, "Cache-Control": "no-store" } });

// POST /copy?j=<job>&r=<from>-<to>: brings this part of a public file into the place that is open for it in the trip maker's Drive.
// Without r it only asks how much has arrived. The answer is what Google said: { status, range, body }.
// The job is signed by the website (copyAddress in lib/server/relay.js): nobody can make the relay fetch or send anything else.
async function copy(url, env) {
  const pass = url.searchParams.get("j") || "", r = url.searchParams.get("r");
  const job = await open(pass, env);
  if (!job?.copy) return no(401);
  const [, a, b] = /^(\d{1,15})-(\d{1,15})$/.exec(r || "") || [];
  const from = Number(a), to = Number(b), length = to - from + 1;
  if (r != null && !(from <= to && to < job.size)) return no(400);
  let body = null;
  if (r != null) {
    const s = await fetch(`${env.DRIVE || DRIVE}/${job.copy}?alt=media&supportsAllDrives=true&key=${await sourceKey(pass, env)}`, {
      headers: { "Accept-Encoding": "identity", Range: `bytes=${from}-${to}`, ...(job.key && { "X-Goog-Drive-Resource-Keys": `${job.copy}/${job.key}` }) },
    });
    const whole = s.status === 200 && length === job.size;
    if ((s.status !== 206 && !whole) || Number(s.headers.get("content-length")) !== length) {
      const reason = s.headers.get("content-type")?.includes("json") ? (await s.json().catch(() => ({}))).error?.errors?.[0]?.reason : void (await s.body?.cancel());
      const busy = s.status === 429 || s.status >= 500 || /rateLimitExceeded/i.test(reason);
      return tell({ status: busy ? 503 : 403, source: reason || String(s.status) });
    }
    if (typeof FixedLengthStream === "undefined") body = s.body;
    else {
      const pipe = new FixedLengthStream(length); // Google wants to know the length before the first byte
      s.body.pipeTo(pipe.writable).catch(() => {}); // a break shows on the other end
      body = pipe.readable;
    }
  }
  const g = await fetch(env.UPLOAD ? job.to.replace("https://www.googleapis.com", env.UPLOAD) : job.to, {
    method: "PUT", redirect: "manual", body, duplex: "half", headers: { "Content-Range": r == null ? `bytes */${job.size}` : `bytes ${from}-${to}/${job.size}` },
  });
  return tell({ status: g.status, range: g.headers.get("range"), body: await g.json().catch(() => null) });
}

// GET /<id>?p=<pass>&r=<from>-<to>. A player sends a Range header in place of r.
async function answer(req, env) {
  const url = new URL(req.url);
  if (req.method === "POST" && url.pathname === "/copy") return copy(url, env);
  if (req.method !== "GET") return no(405);
  const id = url.pathname.slice(1);
  const pass = url.searchParams.get("p") || "";
  const range = url.searchParams.has("r") ? `bytes=${url.searchParams.get("r")}` : req.headers.get("range");
  if (!/^[0-9a-f-]{36}$/.test(id) || (range && !/^bytes=\d{1,15}-\d{0,15}$/.test(range))) return no(400);
  const p = await open(pass, env);
  if (!p?.code) return no(401);

  const name = `${p.tid} ${p.code}`;
  let trip = trips.get(name);
  if (!trip || Date.now() - trip.at > KEEP) trip = await look(name, pass, env);
  if (!trip.ids[id] && Date.now() - trip.at > 5000) trip = await look(name, pass, env); // a photo that was just added
  if (!trip.ids[id]) return no(404);

  const load = () => fetch(`${env.DRIVE || DRIVE}/${trip.ids[id]}?alt=media`, {
    headers: { Authorization: `Bearer ${trip.token}`, "Accept-Encoding": "identity", ...(range && { Range: range }) },
  });
  let r = await load();
  if (r.status === 401) {
    await r.body?.cancel();
    trip = await look(name, pass, env); // the key was old
    r = await load();
  }
  if (r.status !== 200 && r.status !== 206) {
    await r.body?.cancel();
    return no([404, 416].includes(r.status) ? r.status : 502);
  }
  const headers = new Headers({ ...OPEN, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600, no-transform" });
  for (const h of ["content-type", "content-length", "content-range"]) if (r.headers.has(h)) headers.set(h, r.headers.get(h));
  return new Response(r.body, { status: r.status, headers });
}

export default {
  fetch: (req, env) => answer(req, env).catch((err) => no(err.status || 502)),
};
