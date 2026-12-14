import { sendThumb } from "@/app/lib/server/thumbs";
import { HttpError, route, tripByCode } from "@/app/lib/server/trips";

export const dynamic = "force-dynamic";

// The one photo people see before they join: only when the maker picked it as the ticket picture.
export const GET = route(async (req, { params }) => {
  const trip = await tripByCode(params.code);
  if (trip.look !== "photo" || !trip.cover) throw new HttpError(404, "Not found.");
  const res = await sendThumb(trip, trip.cover.drive_file_id, 1600, req.signal);
  if (res.ok) res.headers.set("Cache-Control", "private, max-age=300"); // the maker can change it
  return res;
});
