import { NextResponse } from "next/server";
import { appOrigin, authUrl } from "../../../../lib/server/google";
import { randomToken } from "../../../../lib/server/crypto";
import { cookieOpts, safeNext } from "../../../../lib/server/session";

export const dynamic = "force-dynamic";

// ?next=/t/<code>: a friend joining that trip. ?next=/trips?make=1: straight to Make a trip.
export async function GET(req) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const state = randomToken(16);
  let url;
  try {
    url = authUrl(state, { friend: next.startsWith("/t/") });
  } catch (err) {
    console.error(err.message);
    return NextResponse.redirect(`${appOrigin()}/signin?auth_error=not_set_up`);
  }
  const res = NextResponse.redirect(url);
  res.cookies.set("tv_oauth_state", `${state} ${next}`, cookieOpts(600));
  return res;
}
