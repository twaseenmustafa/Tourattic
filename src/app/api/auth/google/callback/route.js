import { NextResponse } from "next/server";
import { appOrigin, exchangeCode } from "../../../../lib/server/google";
import { encryptSecret } from "../../../../lib/server/crypto";
import { db, logActivity } from "../../../../lib/server/db";
import { cookieOpts, safeNext, setOwnerSession } from "../../../../lib/server/session";
import { clean } from "../../../../lib/server/trips";

export async function GET(req) {
  const url = new URL(req.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const [expected, asked] = (req.cookies.get("tv_oauth_state")?.value || "").split(" ");
  const next = safeNext(asked);
  const friend = next.startsWith("/t/");
  const back = (error) => NextResponse.redirect(appOrigin() + (error ? `${friend ? next : "/signin"}?auth_error=${encodeURIComponent(error)}` : friend ? `${next}?google=1` : next));
  if (url.searchParams.get("error")) return back(url.searchParams.get("error"));
  if (!code || !state || state !== expected) return back("invalid_state");

  try {
    const tokens = await exchangeCode(code, { friend });
    const { sub, email, name, picture } = tokens.claims;
    const row = { google_sub: sub, email, name: clean(name).slice(0, 80) || null, avatar_url: picture || null, updated_at: new Date().toISOString() };
    if (tokens.drive && tokens.refresh_token) row.refresh_token_enc = encryptSecret(tokens.refresh_token);

    const { data: owner, error } = await db()
      .from("owners")
      .upsert(row, { onConflict: "google_sub" })
      .select("id")
      .single();
    if (error) throw error;

    await logActivity("sign_in", { owner_id: owner.id });

    const res = back();
    res.cookies.set("tv_oauth_state", "", cookieOpts(0));
    setOwnerSession(res, owner.id);
    return res;
  } catch (err) {
    console.error("OAuth callback failed:", err.code || err.message);
    return back(err.code === "missing_scope" ? "missing_scope" : "signin_failed");
  }
}
