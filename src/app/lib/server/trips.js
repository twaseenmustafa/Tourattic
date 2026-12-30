import "server-only";
import { cache } from "react";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomInt } from "node:crypto";
import { db, must } from "./db";
import { appOrigin, driveFetch } from "./google";
import { keyedHash, signValue, verifyValue } from "./crypto";
import { cookieOpts, currentOwnerId } from "./session";

export const FOLDER_MIME = "application/vnd.google-apps.folder";
const GUEST_TTL = 60 * 60 * 24 * 60; // 60 days
const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // no 0/o/1/l: codes get read aloud and retyped

export const json = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (status, error) => json({ error }, status);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Wraps a route handler: HttpError -> its status; anything else -> 500 without leaking internals.
export const route = (fn) => async (req, ctx) => {
  try {
    return await fn(req, { ...ctx, params: await ctx?.params });
  } catch (err) {
    if (err instanceof HttpError) return fail(err.status, err.message);
    if (req.signal.aborted) return fail(499, "Cancelled."); // the visitor left; nobody reads this
    if (err.reason === "accessNotConfigured") return fail(503, "The Google Drive API is switched off. Enable it in Google Cloud, wait a minute, then try again.");
    // 403, not 5xx: the phone tries a 5xx again for minutes, and people must hear this at once.
    if (err.reason === "storageQuotaExceeded") return fail(403, "The trip owner's Google Drive is full.");
    // Testing-mode refresh tokens die after 7 days. Guests see this message; their Retry works once the owner signs in again.
    if (err.code === "invalid_grant" || err.code === "no_owner" || err.status === 401) return fail(503, "The trip owner needs to sign in to Tourattic again.");
    if (err.code === "google_timeout" || err.busy) return fail(503, "Google Drive is busy. Please try again in a minute.");
    console.error(err);
    return fail(500, "Something went wrong. Please try again.");
  }
};

export async function requireOwner() {
  const id = await currentOwnerId();
  if (!id) throw new HttpError(401, "Please sign in.");
  return id;
}

// ---- input validation (trust boundary) ----
const MAX_BODY = 16 * 1024; // every JSON request here is tiny; photos never pass through this server

// JSON object from the request. Broken JSON becomes {}, so field checks answer with a clear 400.
export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "That request is too big.");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

// Control characters break Postgres; direction overrides can disguise a name. Both become spaces.
export const clean = (v) => (typeof v === "string" ? v.toWellFormed().normalize("NFC").replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/\s+/g, " ").trim() : "");
export function text(v, { min = 1, max = 80, field = "value" } = {}) {
  const s = clean(v);
  if (s.length < min || s.length > max) throw new HttpError(400, `${field} must be ${min}–${max} characters.`);
  return s;
}
/** The name a Google account has in a trip. */
export const accountName = (owner) => owner.name?.slice(0, 40).toWellFormed().trim() || "Friend";
export const optionalDate = (v, field) => {
  if (v == null || v === "") return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v) : null;
  if (!d || isNaN(d) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, `${field} must be a date.`);
  return v;
};
export const lookValue = (v) => {
  if (!["hills", "sea", "city", "photo"].includes(v)) throw new HttpError(400, "Unknown ticket picture.");
  return v;
};
export const pinValue = (v) => {
  if (v == null || v === "") return null;
  if (!/^\d{4,8}$/.test(String(v))) throw new HttpError(400, "The code needs 4 to 8 digits.");
  return String(v);
};

// Origin used in invite links (set SHARE_ORIGIN to your LAN or public address so phones can open them).
export const shareOrigin = () => (process.env.SHARE_ORIGIN || process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/$/, "");

export const newInviteCode = () => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

// ---- rate limiting (PIN guessing, spam) ----
// Counted in Postgres, so limits survive restarts and hold across server instances.
export async function rateLimit(name, max, windowSeconds, { record = true, message = "Too many tries. Please wait a few minutes." } = {}) {
  const ok = await must(db().rpc("rate_hit", { p_key: keyedHash(name), p_max: max, p_window_seconds: windowSeconds, p_record: record }));
  if (!ok) throw new HttpError(429, message);
}
export const clientIp = (req) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local";

// ---- trips & guests ----
// Everything a request needs to know about a trip, in one question: the trip, its cover, and this Google account's own place in it.
const TRIP = `id, owner_id, name, starts_on, ends_on, drive_folder_id, invite_code, pin_hash, uploads_open, expires_at, max_members, look, cover_media_id,
  owners!trips_owner_id_fkey(name), cover:media!trips_cover_media_id_fkey(drive_file_id), mine:members!members_trip_id_fkey(id, display_name)`;
const NOBODY = "00000000-0000-0000-0000-000000000000";

// cache(): a page and its link preview share one question.
export const tripByCode = cache(async (code) => {
  if (!/^[a-z0-9]{10}$/.test(code || "")) throw new HttpError(404, "This trip link is not valid.");
  const accountId = await currentOwnerId();
  const data = await must(db().from("trips").select(TRIP).eq("invite_code", code).eq("mine.owner_id", accountId || NOBODY).maybeSingle());
  if (!data) throw new HttpError(404, "This trip link is not valid.");
  return data;
});

// One photo and its trip, in one question. Small photos come in big groups, so every question counts.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function mediaByCode(code, id) {
  if (!/^[a-z0-9]{10}$/.test(code || "") || !UUID.test(id)) throw new HttpError(404, "Not found.");
  const accountId = await currentOwnerId();
  const m = await must(
    db().from("media").select(`id, drive_file_id, member_id, name, mime_type, trip:trips!media_trip_id_fkey!inner(${TRIP})`)
      .eq("id", id).eq("trip.invite_code", code).eq("trip.mine.owner_id", accountId || NOBODY).maybeSingle()
  );
  if (!m) throw new HttpError(404, "Not found.");
  return m;
}

// Adding from a public Drive link needs its own key and the relay, see publicDrive.js.
export const canImport = () => Boolean(process.env.DRIVE_KEY && process.env.RELAY_URL && process.env.RELAY_KEY);
export const tripExpired = (trip) => trip.expires_at && Date.parse(trip.expires_at) < Date.now();

const guestCookie = (tripId) => `tv_g_${tripId.replace(/-/g, "")}`;

export function setGuest(res, tripId, memberId) {
  res.cookies.set(guestCookie(tripId), signValue({ tid: tripId, mid: memberId }, GUEST_TTL), cookieOpts(GUEST_TTL));
}

// A friend who typed the right secret code and is now on the way to Google and back. A new code ends it.
const passCookie = (tripId) => `tv_p_${tripId.replace(/-/g, "")}`;
const passFor = (trip) => keyedHash(`pass:${trip.id}:${trip.pin_hash}`);
export const setPass = (res, trip) => res.cookies.set(passCookie(trip.id), signValue({ pass: passFor(trip) }, 1800), cookieOpts(1800));
export const hasPass = async (trip) => verifyValue((await cookies()).get(passCookie(trip.id))?.value)?.pass === passFor(trip);

// Who is looking at this trip: its owner and/or a joined member (by this phone's cookie, or by Google account). Throws 401 if neither.
export async function viewer(trip, { required = true } = {}) {
  const g = verifyValue((await cookies()).get(guestCookie(trip.id))?.value);
  const memberId = (g && g.tid === trip.id ? g.mid : null) || trip.mine[0]?.id || null;
  const accountId = await currentOwnerId();
  const isOwner = accountId === trip.owner_id;
  if (required && !memberId && !isOwner) throw new HttpError(401, "Join the trip first.");
  return { memberId, isOwner, accountId };
}

// The trip as its page shows it, also before joining. Never holds Drive IDs or the PIN hash.
export async function tripCard(code, host) {
  const trip = await tripByCode(code);
  const { memberId, isOwner, accountId } = await viewer(trip, { required: false });
  const mine = trip.mine[0]?.id === memberId ? trip.mine[0] : null;
  const [member, totals, videos] = await Promise.all([
    mine || !memberId ? mine : must(db().from("members").select("id, display_name").eq("id", memberId).eq("trip_id", trip.id).maybeSingle()),
    must(db().from("media_totals").select("files").eq("trip_id", trip.id)),
    db().from("media").select("id", { count: "exact", head: true }).eq("trip_id", trip.id).like("mime_type", "video/%").then(({ count, error }) => { if (error) throw error; return count; }),
  ]);
  const expired = Boolean(tripExpired(trip));
  return {
    name: trip.name,
    startsOn: trip.starts_on,
    endsOn: trip.ends_on,
    ownerName: trip.owners?.name || null,
    needsPin: Boolean(trip.pin_hash) && !isOwner && !memberId,
    uploadsOpen: trip.uploads_open && !expired,
    expired,
    isOwner,
    look: trip.look === "photo" && !trip.cover_media_id ? "hills" : trip.look,
    files: totals.reduce((s, t) => s + Number(t.files), 0),
    videos,
    inviteUrl: `${shareOrigin()}/t/${trip.invite_code}`,
    signedIn: Boolean(accountId),
    driveLinks: canImport(),
    // Google only sends people back to APP_ORIGIN, so on another address (phone tests over Wi-Fi) the button cannot work.
    google: new URL(appOrigin()).host === host,
    member: member && { id: member.id, name: member.display_name },
  };
}

// ---- Drive folders (drive.file only sees what this app created, so we tag our folders) ----
async function findFolder(ownerId, q) {
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(`${q} and mimeType='${FOLDER_MIME}' and trashed=false`)}&fields=files(id)&pageSize=1`;
  const res = await driveFetch(ownerId, url);
  return (await res.json()).files?.[0]?.id || null;
}

export async function createFolder(ownerId, name, parent, appProperties) {
  const res = await driveFetch(ownerId, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent && { parents: [parent] }), appProperties }),
  });
  return (await res.json()).id;
}

export async function rootFolder(ownerId) {
  return (await findFolder(ownerId, "appProperties has { key='tvRoot' and value='1' }")) || createFolder(ownerId, "Tourattic", null, { tvRoot: "1" });
}
