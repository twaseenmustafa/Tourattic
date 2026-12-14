// Pure trip helpers shared by server routes, client pages and tests.

export const MAX_UPLOAD_BYTES = 10 * 1024 ** 3; // 10 GiB per file
export const NAIVE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

// Times are wall-clock "as the camera saw it" with no zone. We store them as UTC and render with timeZone "UTC",
// so an 11:30 pm photo in Dhaka stays on its own day everywhere.
export function validNaiveTime(v) {
  const m = typeof v === "string" && v.match(NAIVE_TIME);
  if (!m) return null;
  const y = +m[1];
  if (y < 1990 || y > 2100 || isNaN(Date.parse(`${v}Z`))) return null;
  return v;
}

// EXIF/Drive style "2024:03:05 18:22:01" -> "2024-03-05T18:22:01"
export const exifToNaive = (s) => (typeof s === "string" ? validNaiveTime(s.trim().replace(/^(\d{4}):(\d{2}):(\d{2})[ T]/, "$1-$2-$3T").slice(0, 19)) : null);

// A browser timestamp (ms) as local wall-clock naive time.
export function localNaive(ms) {
  const d = new Date(ms);
  if (isNaN(d)) return null;
  const p = (n) => String(n).padStart(2, "0");
  return validNaiveTime(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`);
}

// DateTimeOriginal (0x9003, else DateTime 0x0132) from the start of a JPEG. Needs only the first ~128 KB.
export function exifDate(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    const marker = b[p + 1];
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      return tiffDate(b.subarray(p + 10, p + 2 + len));
    }
    p += 2 + len;
  }
  return null;
}

function tiffDate(t) {
  if (t.length < 8) return null;
  const le = t[0] === 0x49;
  const u16 = (o) => (o + 2 <= t.length ? (le ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1]) : 0);
  const u32 = (o) => (o + 4 <= t.length ? (le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2)) : 0);
  const ascii = (o) => String.fromCharCode(...t.subarray(o, o + 19));
  const readIfd = (off) => {
    const out = {};
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > t.length) break;
      out[u16(e)] = u32(e + 8);
    }
    return out;
  };
  const ifd0 = readIfd(u32(4));
  const exif = ifd0[0x8769] ? readIfd(ifd0[0x8769]) : {};
  const off = exif[0x9003] || ifd0[0x0132];
  return off ? exifToNaive(ascii(off)) : null;
}

// Finalize trust check: the file must sit in this trip's folder and carry the tags our server put on its session.
export const driveFileBelongs = (file, trip, memberId) =>
  Boolean(file && !file.trashed && file.parents?.includes(trip.drive_folder_id) && file.appProperties?.tvTrip === trip.id && file.appProperties?.tvMember === memberId);

// Safe Drive file name: no path separators or control chars, bounded length, keeps the extension.
export function cleanFileName(name) {
  const s = String(name || "").replace(/[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|[\ud800-\udfff]/gu, "_").trim() || "file";
  if (s.length <= 120) return s;
  const dot = s.lastIndexOf(".");
  const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : "";
  return s.slice(0, 120 - ext.length).replace(/[\ud800-\udfff]/gu, "") + ext; // never keep half an emoji
}

// "2024-03-05" day key of a stored time (rendered in UTC, see validNaiveTime).
export const dayKey = (takenAt) => (takenAt ? new Date(takenAt).toISOString().slice(0, 10) : "unknown");

// Trip days in words: "12–15 December", "30 November – 2 December". month: "short" gives "12–15 Dec".
export function dateRange(a, b, month = "long") {
  if (!a) return "";
  const day = (d, m = true) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", ...(m && { month }), timeZone: "UTC" });
  if (!b || b === a) return day(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${day(a, false)}–${day(b)}` : `${day(a)} – ${day(b)}`;
}
export function tripLength(a, b) {
  if (!a) return "";
  const n = Math.round((Date.parse(b || a) - Date.parse(a)) / 864e5) + 1;
  return n === 1 ? "1 day" : `${n} days`;
}

// Photos (oldest first) by day. With trip dates, "Day 2" is the second day of the trip, also when nobody took a photo on day 1.
export function albumDays(media, startsOn) {
  const days = new Map();
  for (const m of media) {
    const key = dayKey(m.takenAt);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(m);
  }
  const start = startsOn || [...days.keys()].sort()[0];
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => {
    const n = Math.round((Date.parse(key) - Date.parse(start)) / 864e5) + 1;
    // Far from the trip (a wrong camera clock, or taken before it): the date says more than "Day 400".
    return { key, list, title: n > 0 && n < 100 ? `Day ${n}` : dateRange(key, null, "short") };
  });
}

// Split files (in order) into ZIP parts no bigger than maxBytes each. A single larger file gets its own part.
export function splitParts(items, maxBytes) {
  const parts = [];
  let cur = [];
  let size = 0;
  for (const it of items) {
    const n = Number(it.stored_bytes) || 0;
    if (cur.length && size + n > maxBytes) {
      parts.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(it);
    size += n;
  }
  if (cur.length) parts.push(cur);
  return parts;
}

// ZIP paths "<Person>/<name>", made unique per folder ("IMG_1.jpg", "IMG_1 (2).jpg").
export function zipPaths(items, personOf) {
  const seen = new Set();
  return items.map((it) => {
    const folder = cleanFileName(personOf(it) || "Guest");
    const name = cleanFileName(it.name);
    const dot = name.lastIndexOf(".");
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let path = `${folder}/${name}`;
    for (let i = 2; seen.has(path.toLowerCase()); i++) path = `${folder}/${base} (${i})${ext}`;
    seen.add(path.toLowerCase());
    return path;
  });
}
