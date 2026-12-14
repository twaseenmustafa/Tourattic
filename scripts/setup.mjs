// npm run setup — asks for 4 values, generates the two secret keys, writes .env.local, then runs the checks.
// Secrets stay on this computer: nothing is sent anywhere except the Supabase/Google checks.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";

const FILE = ".env.local";
const env = {};
if (existsSync(FILE)) for (const line of readFileSync(FILE, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(key, question) {
  process.stdout.write(`${question}${env[key] ? " [press Enter to keep the current one]" : ""}\n> `);
  const a = ((await lines.next()).value || "").trim();
  if (a) env[key] = a;
}
console.log("Tourattic setup. Paste each value and press Enter.\n");
await ask("SUPABASE_URL", "1/4 Supabase Project URL (Supabase > Project Settings > Data API, looks like https://xxxx.supabase.co)");
await ask("SUPABASE_SECRET_KEY", "2/4 Supabase secret key (Project Settings > API Keys > Secret keys, starts with sb_secret_)");
await ask("GOOGLE_CLIENT_ID", "3/4 Google OAuth Client ID (ends with .apps.googleusercontent.com)");
await ask("GOOGLE_CLIENT_SECRET", "4/4 Google OAuth Client secret (starts with GOCSPX-)");
rl.close();

// Never replace an existing TOKEN_ENC_KEY: stored Google sign-ins would become unreadable.
env.TOKEN_ENC_KEY ||= randomBytes(32).toString("base64");
env.SESSION_SECRET ||= randomBytes(32).toString("base64");
env.APP_ORIGIN ||= "http://localhost:3000";

// Phone testing on the same Wi-Fi: allow uploads from this PC's LAN address and put it in invite links.
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address));
if (lan && !env.ALLOWED_ORIGINS) env.ALLOWED_ORIGINS = `http://${lan.address}:3000`;
if (lan && !env.SHARE_ORIGIN) env.SHARE_ORIGIN = `http://${lan.address}:3000`;

const order = ["APP_ORIGIN", "SHARE_ORIGIN", "ALLOWED_ORIGINS", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENC_KEY", "SESSION_SECRET"];
const keys = [...new Set([...order, ...Object.keys(env)])].filter((k) => env[k] != null);
writeFileSync(FILE, "# Written by npm run setup. Server-only secrets: never commit or share this file.\n" + keys.map((k) => `${k}=${env[k]}`).join("\n") + "\n");
console.log(`\nSaved ${FILE}. Checking…\n`);
await import("./check.mjs");
