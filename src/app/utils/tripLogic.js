// Pure trip helpers shared by server routes, client pages and tests.

export const MAX_UPLOAD_BYTES = 10 * 1024 ** 3; // 10 GiB per file
export const HASH = /^[0-9a-f]{32}$/; // the fingerprint of a file, see md5.js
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

/* ---------- when was it taken? ---------- */

// A camera puts the time into the name: 20261205_091726.jpg, IMG_20261205_203037.jpg, VID_20261207_160910874.mp4. Pixel phones (PXL_) write it in UTC.
const TIME_IN_NAME = /(?<!\d)(20\d\d)([01]\d)([0-3]\d)[_-]([0-2]\d)([0-5]\d)([0-5]\d)/;
// A chat puts the day it was sent: IMG-20261205-WA0254.jpg, "WhatsApp Image 2026-12-06 at 9.57.50 PM.jpeg".
const DAY_IN_NAME = /(?<!\d)(20\d\d)-?([01]\d)-?([0-3]\d)(?!\d)/;
const FROM_CHAT = /[-_]WA\d+/i;

// The camera's own time wins. Without one there is the name, and then only a day: the file's date says when it was saved, not when it was taken.
// Such a photo goes to the end of its day, and to the last day when it was sent after the trip. A small part of a second marks the time as a guess
// (cameras never have one, see timeKnown), and keeps these photos in the order they were sent.
// ownTime: from inside the file. fileTime: the file's own date. → a stored time
export function whenTaken({ name, video, ownTime, fileTime }, startsOn, endsOn) {
  const n = String(name || ""), t = !/^PXL_/i.test(n) && TIME_IN_NAME.exec(n);
  const named = t && validNaiveTime(`${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}`);
  const own = !(video && FROM_CHAT.test(n)) && validNaiveTime(ownTime); // a chat writes a new time into a video
  const sure = video ? named || own : own || named; // a video holds the time in UTC, and the phone that sends it may be in another country
  if (sure) return `${sure}Z`;
  const d = DAY_IN_NAME.exec(n), file = validNaiveTime(fileTime) || new Date().toISOString().slice(0, 19);
  let day = (d && validNaiveTime(`${d[1]}-${d[2]}-${d[3]}T00:00:00`) || file).slice(0, 10);
  const end = endsOn || startsOn;
  if (startsOn && day > end) day = end;
  else if (startsOn && day < startsOn && Date.parse(startsOn) - Date.parse(day) <= 864e5) day = startsOn; // the trip begins at night somewhere
  const order = FROM_CHAT.test(n) ? Number(FROM_CHAT.exec(n)[0].slice(3)) % 10_000 : 10_000 + Math.floor((Date.parse(`${file}Z`) % 864e5) / 2000);
  return new Date(Date.parse(`${day}T23:59:00Z`) + Math.floor(order / 999) * 1000 + (order % 999) + 1).toISOString();
}
export const timeKnown = (takenAt) => Date.parse(takenAt) % 1000 === 0;

// DateTimeOriginal (0x9003, else 0x9004 or DateTime 0x0132) from a photo's EXIF block, which starts with a TIFF header.
export function tiffDate(t) {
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
  for (const off of [exif[0x9003], exif[0x9004], ifd0[0x0132]]) {
    const time = off && exifToNaive(ascii(off));
    if (time) return time;
  }
  return null;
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

// Photos (oldest first) in the groups the album shows. The owner's dates decide: a one-day trip is one album
// without day titles, a longer trip has "Day 1", "Day 2"… Photos taken outside the trip dates go last, in "Other dates".
// Without trip dates: one group per date, counted from the first photo.
export function albumDays(media, startsOn, endsOn) {
  const end = endsOn || startsOn;
  const days = new Map();
  for (const m of media) {
    let key = dayKey(m.takenAt);
    if (startsOn && (key < startsOn || key > end)) key = "other";
    else if (startsOn && end === startsOn) key = startsOn;
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(m);
  }
  const first = startsOn || [...days.keys()].sort()[0];
  const groups = [...days].filter(([k]) => k !== "other").sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list]) => {
    const n = Math.round((Date.parse(key) - Date.parse(first)) / 864e5) + 1;
    // Without trip dates a wrong camera clock could say "Day 400": the date says more.
    return { key, list, title: startsOn && end === startsOn ? null : n > 0 && n < 100 ? `Day ${n}` : dateRange(key, null, "short") };
  });
  if (days.has("other")) {
    if (groups[0] && groups[0].title === null) groups[0].title = dateRange(groups[0].key);
    groups.push({ key: "other", list: days.get("other"), title: "Other dates" });
  }
  return groups;
}

// When a phone video (MP4/MOV) was recorded: the movie header ("mvhd" in "moov") holds it in UTC.
// Walks the top boxes with small reads, as "moov" is often at the end of a big file. read(offset, length) gives bytes.
// local: turns that moment into the time on the clock there.
export async function videoDate(read, size, local = localNaive) {
  for (let at = 0, n = 0; at + 8 <= size && n < 64; n++) {
    const h = new DataView(await read(at, 16));
    if (h.byteLength < 8) return null;
    const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
    let len = h.getUint32(0);
    if (len === 1 && h.byteLength >= 16) len = Number(h.getBigUint64(8));
    else if (len === 0) len = size - at;
    if (len < 8) return null;
    if (type === "moov") {
      const b = new Uint8Array(await read(at, Math.min(len, 4096)));
      for (let p = 8; p + 16 <= b.length; p++) {
        if (b[p] !== 0x6d || b[p + 1] !== 0x76 || b[p + 2] !== 0x68 || b[p + 3] !== 0x64) continue; // "mvhd"
        const v = new DataView(b.buffer, b.byteOffset + p);
        const secs = v.getUint8(4) === 1 ? Number(v.getBigUint64(8)) : v.getUint32(8);
        const ms = (secs - 2082844800) * 1000; // seconds since 1904
        // A camera without a clock writes 0: then the file's own date is used.
        return ms > Date.UTC(2000, 0, 1) && ms < Date.now() + 2 * 864e5 ? local(ms) : null;
      }
      return null;
    }
    at += len;
  }
  return null;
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

/* ---------- links to Google Drive ---------- */

// → { id, key } of a shared folder or file, or null. key: older links need one.
export function driveLink(text) {
  const url = URL.parse(String(text || "").trim().replace(/^(?=(drive|docs)\.google\.com\/)/i, "https://"));
  if (!url || !/^https?:$/.test(url.protocol) || !/^(drive|docs)\.google\.com$/.test(url.hostname)) return null;
  const id = /\/(?:folders|d)\/([A-Za-z0-9_-]{10,128})(?:\/|$)/.exec(url.pathname)?.[1] || (/^\/(open|uc|folderview)$/.test(url.pathname) && /^[A-Za-z0-9_-]{10,128}$/.exec(url.searchParams.get("id"))?.[0]);
  const key = /^[A-Za-z0-9_-]{1,64}$/.exec(url.searchParams.get("resourcekey"))?.[0];
  return id ? { id, ...(key && { key }) } : null;
}

/* ---------- the same file twice ---------- */

// The name without what a phone or computer adds to a copy: "IMG_1 (1).jpg", "IMG_1 - Copy.jpg" and "IMG_1.HEIC" are all "img_1".
// "(0)" stays: Samsung gives it to a second photo taken in the same second, which is not a copy.
export const plainName = (name) => String(name || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/(\s*\([1-9]\d?\)|\s*-\s*copy|[ _]copy)+$/i, "").trim().toLowerCase();

// Is this file (name, size and fingerprint, as it lies on the phone) the one the album has as m?
// Photos from before have no fingerprint: there the size to the last byte and the name must both agree.
export const sameFile = (f, m) => (m.hash && f.hash ? m.hash === f.hash : m.originalBytes === f.size && plainName(m.name) === plainName(f.name));

// One shot in two qualities, like the photo itself and a small copy of it: the same name, second and shape, and clearly not the same size.
// → the better one, or null when they are not surely one shot. Two photos of a burst have the same size, so they are never taken for one.
export function betterCopy(a, b) {
  const long = (m) => Math.max(m.width, m.height), shape = (m) => m.width / m.height;
  if (![a, b].every((m) => m.mime_type.startsWith("image/") && m.width && m.height)) return null;
  if (plainName(a.name) !== plainName(b.name) || Date.parse(a.taken_at) !== Date.parse(b.taken_at)) return null;
  if (Math.abs(shape(a) / shape(b) - 1) > 0.01 || Math.max(long(a) / long(b), long(b) / long(a)) < 1.1) return null;
  return long(a) > long(b) ? a : b;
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
