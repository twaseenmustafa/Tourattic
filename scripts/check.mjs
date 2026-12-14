// npm run check — verifies .env.local, the Supabase tables and the Google OAuth client. Prints ✓/✗ lines to paste back.
import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const ok = (m) => console.log(`✓ ${m}`);
const bad = (m) => (console.log(`✗ ${m}`), (process.exitCode = 1));

if (!existsSync(".env.local")) {
  bad(".env.local is missing. Run: npm run setup");
  process.exit(1);
}
process.loadEnvFile(".env.local");
const env = process.env;

for (const k of ["APP_ORIGIN", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) if (!env[k]) bad(`${k} is empty`);
for (const k of ["TOKEN_ENC_KEY", "SESSION_SECRET"]) Buffer.from(env[k] || "", "base64").length === 32 ? ok(`${k} is a 32-byte key`) : bad(`${k} must be 32 random bytes (base64)`);
if (env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_ID.endsWith(".apps.googleusercontent.com")) bad("GOOGLE_CLIENT_ID should end with .apps.googleusercontent.com");

if (env.SUPABASE_SECRET_KEY?.startsWith("sb_publishable_")) {
  bad("SUPABASE_SECRET_KEY holds the PUBLISHABLE key. Copy the one under 'Secret keys' (starts with sb_secret_)");
} else if (env.SUPABASE_URL && env.SUPABASE_SECRET_KEY) {
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false }, global: { fetch: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(15_000) }) } });
  for (const t of ["owners", "trips", "members", "media", "activity"]) {
    const { error } = await db.from(t).select("id").limit(1);
    error ? bad(`Supabase table ${t}: ${error.message || error.code} (are the SQL files in supabase/migrations applied?)`) : ok(`Supabase table ${t} exists`);
  }
}

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  const redirect = `${(env.APP_ORIGIN || "").replace(/\/$/, "")}/api/auth/google/callback`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code: "check", grant_type: "authorization_code", redirect_uri: redirect }),
  }).then((x) => x.json()).catch((e) => ({ error: e.message }));
  // A fake code with a real client gives invalid_grant; wrong ID/secret gives invalid_client.
  r.error === "invalid_grant" ? ok("Google client ID and secret are valid") : bad(`Google client check: ${r.error} ${r.error_description || ""}`.trim());
  console.log(`  Redirect URI that must be in Google Cloud: ${redirect}`);
}

console.log(`  Guests open invite links at: ${env.SHARE_ORIGIN || env.APP_ORIGIN}`);
if (process.exitCode) console.log("\nFix the ✗ lines, then run: npm run check");
else console.log("\nAll good. Start the app with: npm run dev");
