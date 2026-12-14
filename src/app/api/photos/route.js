import { db, must } from "@/app/lib/server/db";
import { json, requireOwner, route } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

const PAGE = 200;

// All photos from the trips this account made or joined, newest first. ?from=<n> for the next page.
export const GET = route(async (req) => {
  const accountId = await requireOwner();
  const [own, joined] = await Promise.all([
    must(db().from("trips").select("id").eq("owner_id", accountId)),
    must(db().from("members").select("trip_id").eq("owner_id", accountId)),
  ]);
  const ids = [...new Set([...own.map((t) => t.id), ...joined.map((m) => m.trip_id)])];
  const from = Math.max(0, Math.min(1e6, parseInt(new URL(req.url).searchParams.get("from"), 10) || 0));
  const rows = ids.length
    ? await must(
        db()
          .from("media")
          .select("id, name, mime_type, taken_at, stored_bytes, width, height, trips!media_trip_id_fkey(name, invite_code)")
          .in("trip_id", ids)
          .order("taken_at", { ascending: false })
          .order("id")
          .range(from, from + PAGE - 1)
      )
    : [];
  return json({
    more: rows.length === PAGE,
    media: rows.map((m) => ({ id: m.id, name: m.name, mime: m.mime_type, takenAt: m.taken_at, bytes: Number(m.stored_bytes), width: m.width, height: m.height, trip: m.trips.name, code: m.trips.invite_code })),
  });
});
