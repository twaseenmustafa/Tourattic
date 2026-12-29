import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

function key(name, bytes) {
  const raw = process.env[name];
  const buf = raw ? Buffer.from(raw, "base64") : null;
  if (!buf || buf.length !== bytes) throw new Error(`${name} must be ${bytes} random bytes, base64-encoded`);
  return buf;
}

// AES-256-GCM. Output: base64url(iv[12] | tag[16] | ciphertext)
export function encryptSecret(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key("TOKEN_ENC_KEY", 32), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64url");
}

export function decryptSecret(packed) {
  const buf = Buffer.from(packed, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key("TOKEN_ENC_KEY", 32), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

// Signed, expiring cookie values: base64url(json).base64url(hmac)
export function signValue(payload, ttlSeconds, name = "SESSION_SECRET") {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  const mac = createHmac("sha256", key(name, 32)).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyValue(value, name = "SESSION_SECRET") {
  if (typeof value !== "string") return null;
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", key(name, 32)).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  return payload.exp > Date.now() / 1000 ? payload : null;
}

// PINs: scrypt with per-PIN salt. Stored as "salt.hash" (base64url).
export async function hashPin(pin) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pin, salt, 32);
  return `${salt.toString("base64url")}.${hash.toString("base64url")}`;
}

export async function verifyPin(pin, stored) {
  const [salt, hash] = (stored || "").split(".");
  if (!salt || !hash) return false;
  const got = await scryptAsync(pin, Buffer.from(salt, "base64url"), 32);
  return timingSafeEqual(got, Buffer.from(hash, "base64url"));
}

// One-way key for rate limits, so IP addresses are never stored readable.
export const keyedHash = (value) => createHmac("sha256", key("SESSION_SECRET", 32)).update(value).digest("base64url");

// Compares two secrets without telling by the time it takes how much of them is right.
export const sameSecret = (a, b) => timingSafeEqual(Buffer.from(keyedHash(a)), Buffer.from(keyedHash(b)));

export const randomToken = (bytes = 24) => randomBytes(bytes).toString("base64url");
