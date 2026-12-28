import { db, must } from "@/app/lib/server/db";
import { json, requireOwner, route } from "@/app/lib/server/trips";
import { filmRows, firstPhotos, mediaTotals } from "../trips/route";

export const dynamic = "force-dynamic";

// Trips of other people that this Google account joined.
export const GET = route(async () => {
  const accountId = await requireOwner();
  const rows = await must(
    db()
      .from("members")
      .select("created_at, trips!members_trip_id_fkey(id, owner_id, name, invite_code, look, cover_media_id, owners!trips_owner_id_fkey(name))")
      .eq("owner_id", accountId)
      .order("created_at", { ascending: false })
  );
  const trips = rows.map((r) => r.trips).filter((t) => t.owner_id !== accountId);
  const ids = trips.map((t) => t.id);
  const [totals, covers, films] = await Promise.all([mediaTotals(ids), firstPhotos(ids), filmRows(ids)]);
  return json({
    trips: trips.map((t) => ({
      id: t.id,
      code: t.invite_code,
      name: t.name,
      from: t.owners?.name || null,
      look: t.look === "photo" && !t.cover_media_id ? "hills" : t.look,
      cover: t.cover_media_id || covers[t.id] || null,
      files: totals.filter((x) => x.trip_id === t.id).reduce((s, x) => s + Number(x.files), 0),
      videos: films.filter((x) => x.trip_id === t.id).length,
    })),
  });
});
