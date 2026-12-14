import { NextResponse } from "next/server";
import { logActivity } from "../../../lib/server/db";
import { clearOwnerSession, cookieOpts, currentOwnerId } from "../../../lib/server/session";

// Ends the owner's browser session only. The stored refresh token stays so guests can keep uploading.
export async function POST(req) {
  const ownerId = await currentOwnerId();
  if (ownerId) await logActivity("sign_out", { owner_id: ownerId });
  const res = NextResponse.json({ ok: true });
  clearOwnerSession(res);
  // Also forget the joined trips and typed secret codes, so the next person on this phone is not shown as this one.
  for (const { name } of req.cookies.getAll()) if (/^tv_[gp]_/.test(name)) res.cookies.set(name, "", cookieOpts(0));
  return res;
}
