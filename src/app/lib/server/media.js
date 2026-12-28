import "server-only";
import { db, must } from "./db";
import { MAX_UPLOAD_BYTES, driveFileBelongs, exifToNaive, validNaiveTime } from "@/app/utils/tripLogic";

export const FILE_FIELDS = "id,name,mimeType,size,trashed,parents,appProperties,createdTime,imageMediaMetadata(time,width,height,rotation),videoMediaMetadata(width,height)";

// Database row for a Drive file that passed driveFileBelongs. `client` holds the phone's hints; they are checked here.
export function mediaRow(file, trip, client = {}) {
  const stored = Number(file.size || 0);
  const original = Number(client.originalBytes);
  const meta = file.imageMediaMetadata || file.videoMediaMetadata || {};
  const turned = meta.rotation % 2 === 1; // Drive gives the size before turning the photo upright
  // Drive needs a moment to measure a new file, and does not say when a video is turned. The phone has measured it already,
  // and a wrong size only changes the shape of a tile.
  const side = (n) => (Number.isSafeInteger(n) && n > 0 && n < 65_536 ? n : null);
  const [w, h] = file.videoMediaMetadata && side(client.width) && side(client.height) ? [client.width, client.height] : [turned ? meta.height : meta.width, turned ? meta.width : meta.height];
  const taken = validNaiveTime(client.exifTime) || exifToNaive(file.imageMediaMetadata?.time) || validNaiveTime(client.localTime);
  return {
    trip_id: trip.id,
    member_id: file.appProperties.tvMember,
    drive_file_id: file.id,
    name: file.name,
    mime_type: file.mimeType,
    taken_at: taken ? `${taken}Z` : file.createdTime || new Date().toISOString(),
    original_bytes: Number.isSafeInteger(original) && original >= stored && original <= MAX_UPLOAD_BYTES ? original : stored,
    stored_bytes: stored,
    width: w || side(client.width),
    height: h || side(client.height),
  };
}

// A phone can die after its photo reaches Drive but before it tells us. Adds those photos to the gallery.
// Skips files under 10 minutes old: their phone may still be about to send the exact time and original size.
export async function recoverMissing(files, trip) {
  const cutoff = Date.now() - 10 * 60_000;
  const rows = files.filter((f) => Date.parse(f.createdTime) < cutoff && driveFileBelongs(f, trip, f.appProperties?.tvMember)).map((f) => mediaRow(f, trip));
  if (rows.length) await must(db().from("media").upsert(rows, { onConflict: "drive_file_id", ignoreDuplicates: true }));
}
