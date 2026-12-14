import { db, must } from "@/app/lib/server/db";
import { driveFetch } from "@/app/lib/server/google";
import { json, requireOwner, route } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// The signed-in account and, for trip makers, their Drive storage. No Google token ever leaves the server.
export const GET = route(async () => {
  const ownerId = await requireOwner();
  const owner = await must(db().from("owners").select("email, name, refresh_token_enc").eq("id", ownerId).maybeSingle());
  if (!owner) return json({ error: "Please sign in." }, 401);
  const me = { email: owner.email, name: owner.name, drive: Boolean(owner.refresh_token_enc) };
  if (!me.drive) return json(me);
  try {
    const q = (await (await driveFetch(ownerId, "https://www.googleapis.com/drive/v3/about?fields=storageQuota(limit,usage)")).json()).storageQuota || {};
    return json({ ...me, quota: { used: Number(q.usage || 0), limit: q.limit ? Number(q.limit) : null } });
  } catch (err) {
    // Google ended the Drive sign-in: the trips still show, with a button to sign in again.
    if (err.code === "invalid_grant" || err.status === 401) return json({ ...me, reconnect: true });
    throw err;
  }
});
