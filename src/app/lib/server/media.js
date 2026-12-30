import "server-only";
import { db, must } from "./db";
import { driveFetch } from "./google";
import { HASH, MAX_UPLOAD_BYTES, betterCopy, driveFileBelongs, exifToNaive, plainName, timeKnown, validNaiveTime, videoDate, whenTaken } from "@/app/utils/tripLogic";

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
  return {
    trip_id: trip.id,
    member_id: file.appProperties.tvMember,
    drive_file_id: file.id,
    name: file.name,
    mime_type: file.mimeType,
    taken_at: whenTaken({
      name: file.name, video: file.mimeType.startsWith("video/"),
      ownTime: validNaiveTime(client.exifTime) || exifToNaive(file.imageMediaMetadata?.time),
      fileTime: validNaiveTime(client.localTime) || file.createdTime?.slice(0, 19),
    }, trip.starts_on, trip.ends_on),
    original_bytes: Number.isSafeInteger(original) && original >= stored && original <= MAX_UPLOAD_BYTES ? original : stored,
    stored_bytes: stored,
    width: w || side(client.width),
    height: h || side(client.height),
    hash: HASH.test(file.appProperties.tvHash) ? file.appProperties.tvHash : null,
  };
}

export const COLUMNS = "id, member_id, name, mime_type, taken_at, stored_bytes, original_bytes, width, height, hash";

const fileUrl = (id) => `https://www.googleapis.com/drive/v3/files/${id}`;
const gone = (err) => { if (err.status !== 404) throw err; };
// A video that came from another Drive was never on the phone, so its date is read here: a few bytes of its header.
// zone: how many minutes the clock of the person who adds it is behind UTC.
export async function videoTime(file, trip, zone) {
  const read = async (from, n) => (await driveFetch(trip.owner_id, `${fileUrl(file.id)}?alt=media`, { headers: { Range: `bytes=${from}-${Math.min(from + n, Number(file.size)) - 1}` } })).arrayBuffer();
  return videoDate(read, Number(file.size), (ms) => validNaiveTime(new Date(ms - zone * 60_000).toISOString().slice(0, 19))).catch(() => null);
}

// Into the bin of the trip owner's Drive, where it stays for 30 days.
export const toBin = (trip, id) => driveFetch(trip.owner_id, fileUrl(id), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }).catch(gone);
const isThere = async (trip, m) => { const r = await driveFetch(trip.owner_id, `${fileUrl(m.drive_file_id)}?fields=trashed`).catch(gone); return Boolean(r) && !(await r.json()).trashed; };

export async function idsInDrive(trip) {
  const ids = new Set(), q = encodeURIComponent(`'${trip.drive_folder_id}' in parents and trashed=false`);
  for (let next = ""; next != null; ) {
    const page = await (await driveFetch(trip.owner_id, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id)&pageSize=1000${next && `&pageToken=${next}`}`)).json();
    for (const f of page.files) ids.add(f.id);
    next = page.nextPageToken;
  }
  return ids;
}

// Takes a photo out of the album because `keep` is the same one. First the album, then the bin: if this stops in the middle, no photo is lost.
async function dropFor(keep, m, trip) {
  await must(db().from("trips").update({ cover_media_id: keep.id }).eq("id", trip.id).eq("cover_media_id", m.id));
  await must(db().from("media").delete().eq("id", m.id));
  await toBin(trip, m.drive_file_id);
}

// Puts a photo into the album, once. → { m, same, added }. same: the album had it already, and the new file went to the bin.
// A photo only gives way to one whose file was seen in Drive a moment ago.
// keep: the person was asked and wants both. sure: the camera's own time is known. mayReplace(m): this person may swap that photo for a better copy of it.
export async function addMedia(row, trip, { keep = false, sure = false, mayReplace = () => false } = {}) {
  const all = `${COLUMNS}, drive_file_id`;
  const put = () => db().from("media").upsert(row, { onConflict: "drive_file_id", ignoreDuplicates: true }).select(all);
  let dead, { data, error } = await put();
  if (error?.code === "23505" && row.hash) {
    const old = await must(db().from("media").select(all).eq("trip_id", trip.id).eq("hash", row.hash).maybeSingle());
    if (old && (await isThere(trip, old))) {
      if (old.drive_file_id !== row.drive_file_id) await toBin(trip, row.drive_file_id);
      return { m: old, same: true };
    }
    if (old) await must(db().from("media").update({ hash: null }).eq("id", old.id)); // its file was deleted in Drive: the new one takes its place
    dead = old;
    ({ data, error } = await put());
  }
  if (error) throw error;
  const m = data[0];
  if (!m) return { m: await must(db().from("media").select(all).eq("drive_file_id", row.drive_file_id).single()) }; // asked a second time
  if (dead) await dropFor(m, dead, trip);
  if (keep) return { m, added: true };

  for (const old of await must(db().from("media").select(all).eq("trip_id", trip.id).eq("taken_at", m.taken_at).neq("id", m.id).limit(50))) {
    // Without the camera's time the same second says nothing, so the names must agree too.
    const copy = !old.hash && (timeKnown(m.taken_at) || plainName(old.name) === plainName(m.name)) && Number(old.original_bytes) === Number(m.original_bytes) && old.mime_type.split("/")[0] === m.mime_type.split("/")[0];
    const best = copy ? old : sure && mayReplace(old) ? betterCopy(m, old) : null;
    if (!best || !(await isThere(trip, old))) continue;
    if (best === old) {
      await dropFor(old, m, trip);
      if (copy && m.hash) await must(db().from("media").update({ hash: m.hash }).eq("id", old.id)); // from now on it is known at once
      return { m: old, same: true };
    }
    await dropFor(m, old, trip);
  }
  return { m, added: true };
}

// A phone can die after its photo reaches Drive but before it tells us. Adds those photos to the gallery.
// Skips files under 10 minutes old: their phone may still be about to send the exact time and original size.
export async function recoverMissing(files, trip) {
  const cutoff = Date.now() - 10 * 60_000;
  const rows = files.filter((f) => Date.parse(f.createdTime) < cutoff && driveFileBelongs(f, trip, f.appProperties?.tvMember)).map((f) => mediaRow(f, trip));
  if (!rows.length) return;
  const { data, error } = await db().from("media").upsert(rows, { onConflict: "drive_file_id", ignoreDuplicates: true }).select("id, drive_file_id");
  if (error && error.code !== "23505") throw error;
  if (data?.length) { // somebody may have deleted one while the list was on its way
    const there = await idsInDrive(trip), gone = data.filter((m) => !there.has(m.drive_file_id));
    if (gone.length) await must(db().from("media").delete().in("id", gone.map((m) => m.id)));
  }
  if (!error) return;
  // One of them is a second copy. It must not stop the others.
  const known = new Set(await must(db().from("media").select("drive_file_id").eq("trip_id", trip.id).in("hash", rows.map((r) => r.hash).filter(Boolean).slice(0, 1000))).then((l) => l.map((m) => m.drive_file_id)));
  for (const row of rows) if (!known.has(row.drive_file_id)) await addMedia(row, trip).catch((err) => console.error("photo recovery failed:", err.message));
}
