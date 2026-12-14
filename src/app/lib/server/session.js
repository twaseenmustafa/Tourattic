import "server-only";
import { cookies } from "next/headers";
import { signValue, verifyValue } from "./crypto";
import { appOrigin } from "./google";

// Where to go after Google: back to a trip link, or straight to Make a trip. Checked before and after Google, so it can never lead to another site.
export const safeNext = (asked) => (/^\/(t\/[a-z0-9]{10}|trips\?make=1)$/.test(asked || "") ? asked : "/trips");

const OWNER_COOKIE = "tv_owner";
const OWNER_TTL = 60 * 60 * 24 * 30; // 30 days

export const cookieOpts = (maxAge) => ({
  httpOnly: true,
  sameSite: "lax",
  secure: appOrigin().startsWith("https://"),
  path: "/",
  maxAge,
});

export function setOwnerSession(res, ownerId) {
  res.cookies.set(OWNER_COOKIE, signValue({ oid: ownerId }, OWNER_TTL), cookieOpts(OWNER_TTL));
}

export function clearOwnerSession(res) {
  res.cookies.set(OWNER_COOKIE, "", cookieOpts(0));
}

export async function currentOwnerId() {
  return verifyValue((await cookies()).get(OWNER_COOKIE)?.value)?.oid || null;
}
