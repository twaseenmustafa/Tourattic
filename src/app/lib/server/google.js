import "server-only";
import { db, must, timedFetch } from "./db";
import { decryptSecret } from "./crypto";

const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
const BASIC = ["openid", "email", "profile"]; // all a friend is asked for; only trip makers give Drive access

function clientCreds() {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set");
  return { id, secret };
}

// The public origin of this app (registered redirect URI lives under it). LAN guests never do OAuth.
export const appOrigin = () => (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
export const redirectUri = () => `${appOrigin()}/api/auth/google/callback`;

// Origins allowed to receive a resumable session URL (browser PUTs must come from the session's Origin).
export function allowedOrigin(origin) {
  const list = [appOrigin(), ...(process.env.ALLOWED_ORIGINS || "").split(",")].map((o) => o.trim()).filter(Boolean);
  return origin && list.includes(origin) ? origin : null;
}

export function authUrl(state, { friend = false } = {}) {
  const p = new URLSearchParams({
    client_id: clientCreds().id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: (friend ? BASIC : [...BASIC, DRIVE_FILE]).join(" "),
    access_type: friend ? "online" : "offline",
    prompt: friend ? "select_account" : "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

const googleFetch = (url, init) => timedFetch(url, init, 20_000, "google_timeout");

async function tokenRequest(params) {
  const { id, secret } = clientCreds();
  const res = await googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || "Google token request failed");
    err.code = data.error;
    throw err;
  }
  return data;
}

export async function exchangeCode(code, { friend = false } = {}) {
  const data = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
  const drive = (data.scope || "").split(" ").includes(DRIVE_FILE);
  if (!drive && !friend) {
    const err = new Error("Drive access was not granted. Please tick the Google Drive box on the consent screen.");
    err.code = "missing_scope";
    throw err;
  }
  // id_token comes straight from Google's token endpoint over TLS, so its payload is trusted without a JWKS check.
  const claims = JSON.parse(Buffer.from(data.id_token.split(".")[1], "base64url").toString("utf8"));
  return { ...data, claims, drive };
}

// Access tokens per owner, in memory only. Requests that arrive together share one refresh.
// Each server instance keeps its own cache; Google allows many live access tokens per owner.
const cache = new Map(); // ownerId -> { promise, token, exp }

export function ownerAccessToken(ownerId) {
  const hit = cache.get(ownerId);
  if (hit && hit.exp - 60_000 > Date.now()) return hit.promise;
  const entry = { exp: Infinity };
  entry.promise = refresh(ownerId).then(
    (data) => {
      entry.token = data.access_token;
      entry.exp = Date.now() + data.expires_in * 1000;
      return entry.token;
    },
    (err) => {
      if (cache.get(ownerId) === entry) cache.delete(ownerId);
      throw err;
    }
  );
  cache.set(ownerId, entry);
  return entry.promise;
}

async function refresh(ownerId) {
  const owner = await must(db().from("owners").select("refresh_token_enc").eq("id", ownerId).maybeSingle());
  if (!owner?.refresh_token_enc) throw Object.assign(new Error("Owner not found"), { code: "no_owner" });
  return tokenRequest({ grant_type: "refresh_token", scope: DRIVE_FILE, refresh_token: decryptSecret(owner.refresh_token_enc) });
}

const BUSY = ["userRateLimitExceeded", "rateLimitExceeded"];

// Authenticated Google call on behalf of an owner. Throws {status, reason} with Google's message on non-2xx.
// Retries a cancelled token once, "slow down" answers, and (reads only) Google's own 5xx errors.
export async function driveFetch(ownerId, url, init = {}) {
  const isRead = !init.method || init.method === "GET";
  for (let attempt = 0; ; attempt++) {
    const token = await ownerAccessToken(ownerId);
    const res = await googleFetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    if (res.ok) return res;
    const body = await res.json().catch(() => ({}));
    const reason = body.error?.errors?.[0]?.reason;
    if (res.status === 401 && attempt === 0) {
      if (cache.get(ownerId)?.token === token) cache.delete(ownerId);
      continue;
    }
    const busy = res.status === 429 || BUSY.includes(reason);
    if ((busy || (isRead && res.status >= 500)) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 400));
      continue;
    }
    throw Object.assign(new Error(body.error?.message || `Drive error ${res.status}`), { status: res.status, reason, busy });
  }
}
