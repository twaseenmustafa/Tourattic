import { test } from "node:test";
import assert from "node:assert/strict";
import { exifToNaive, validNaiveTime, driveFileBelongs, splitParts, zipPaths, dayKey, cleanFileName, dateRange, tripLength, albumDays, videoDate, localNaive, sameFile, plainName, betterCopy, driveLink, whenTaken, timeKnown } from "../src/app/utils/tripLogic.js";
import { dateOf, findTiff } from "../src/app/utils/photoMeta.js";

const exifDate = (b) => dateOf(findTiff(b));

// Minimal JPEG start: SOI + APP1 Exif with IFD0 -> ExifIFD -> DateTimeOriginal.
function jpegWithDate(date, le = true) {
  const t = new Uint8Array(80);
  const v = new DataView(t.buffer);
  t.set(le ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42]);
  v.setUint32(4, 8, le); // IFD0 at 8
  v.setUint16(8, 1, le); // 1 entry
  v.setUint16(10, 0x8769, le); // ExifIFD pointer
  v.setUint16(12, 4, le);
  v.setUint32(14, 1, le);
  v.setUint32(18, 26, le); // ExifIFD at 26
  v.setUint16(26, 1, le);
  v.setUint16(28, 0x9003, le);
  v.setUint16(30, 2, le);
  v.setUint32(32, 20, le);
  v.setUint32(36, 44, le); // string at 44
  t.set(new TextEncoder().encode(date + "\0"), 44);
  const app1 = [0xff, 0xe1, 0, t.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0];
  return Uint8Array.from([0xff, 0xd8, ...app1, ...t, 0xff, 0xda]);
}

test("a photo's own date: DateTimeOriginal DateTimeOriginal in both byte orders", () => {
  assert.equal(exifDate(jpegWithDate("2024:03:05 23:30:01")), "2024-03-05T23:30:01");
  assert.equal(exifDate(jpegWithDate("2023:12:31 00:00:00", false)), "2023-12-31T00:00:00");
  assert.equal(exifDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xda])), null);
  assert.equal(exifDate(new Uint8Array([1, 2, 3])), null);
  assert.equal(exifDate(jpegWithDate("0000:00:00 00:00:00")), null);
});

test("naive times stay on their own day", () => {
  assert.equal(exifToNaive("2024:03:05 23:30:01"), "2024-03-05T23:30:01");
  assert.equal(validNaiveTime("2024-13-05T00:00:00"), null);
  assert.equal(validNaiveTime("1970-01-01T00:00:00"), null);
  assert.equal(dayKey("2024-03-05T23:30:01Z"), "2024-03-05");
  assert.equal(dayKey(null), "unknown");
});

test("finalize trusts only files in the trip folder with matching tags", () => {
  const trip = { id: "t1", drive_folder_id: "F" };
  const ok = { parents: ["F"], appProperties: { tvTrip: "t1", tvMember: "m1" } };
  assert.equal(driveFileBelongs(ok, trip, "m1"), true);
  assert.equal(driveFileBelongs(ok, trip, "m2"), false);
  assert.equal(driveFileBelongs({ ...ok, parents: ["X"] }, trip, "m1"), false);
  assert.equal(driveFileBelongs({ ...ok, appProperties: { tvTrip: "t2", tvMember: "m1" } }, trip, "m1"), false);
  assert.equal(driveFileBelongs({ parents: ["F"] }, trip, "m1"), false);
  assert.equal(driveFileBelongs({ ...ok, trashed: true }, trip, "m1"), false); // a deleted photo stays deleted
});

test("splitParts keeps every part under the limit, big files alone", () => {
  const items = [5, 5, 5, 12, 1, 1].map((n, i) => ({ id: i, stored_bytes: n }));
  const parts = splitParts(items, 10);
  assert.deepEqual(parts.map((p) => p.map((x) => x.id)), [[0, 1], [2], [3], [4, 5]]);
  assert.deepEqual(splitParts([], 10), []);
});

test("zipPaths groups by person and dedupes names", () => {
  const items = [{ name: "IMG_1.jpg", p: "Rafi" }, { name: "img_1.JPG", p: "Rafi" }, { name: "IMG_1.jpg", p: "Nila" }, { name: "a/b.jpg", p: "" }];
  assert.deepEqual(zipPaths(items, (x) => x.p), ["Rafi/IMG_1.jpg", "Rafi/img_1 (2).JPG", "Nila/IMG_1.jpg", "Guest/a_b.jpg"]);
  assert.equal(cleanFileName("x".repeat(200) + ".jpeg").length, 120);
  assert.ok(cleanFileName("x".repeat(200) + ".jpeg").endsWith(".jpeg"));
  // A cut through an emoji would make encodeURIComponent throw when the file is downloaded.
  encodeURIComponent(cleanFileName("x".repeat(115) + "😀".repeat(20)));
  assert.equal(cleanFileName("x".repeat(115) + "😀".repeat(20) + ".jpg").length, 119);
  assert.equal(cleanFileName("a\u202egpj.exe"), "a_gpj.exe");
});

test("trip days in words", () => {
  assert.equal(dateRange("2026-12-12", "2026-12-15"), "12–15 December");
  assert.equal(dateRange("2026-12-12", "2026-12-15", "short"), "12–15 Dec");
  assert.equal(dateRange("2026-11-30", "2026-12-02"), "30 November – 2 December");
  assert.equal(dateRange("2026-12-12", null), "12 December");
  assert.equal(dateRange(null, null), "");
  assert.equal(tripLength("2026-12-12", "2026-12-15"), "4 days");
  assert.equal(tripLength("2026-12-12", null), "1 day");
});

test("album groups follow the trip dates", () => {
  const at = (id, takenAt) => ({ id, takenAt });
  const media = [at(1, "2026-12-11T23:59:00Z"), at(2, "2026-12-13T08:00:00Z"), at(3, "2026-12-13T09:00:00Z"), at(4, "2028-01-01T00:00:00Z")];
  const groups = (...a) => albumDays(...a).map((d) => [d.title, d.list.map((m) => m.id).join()]);
  // A three-day trip: days inside the dates, the rest last.
  assert.deepEqual(groups(media, "2026-12-12", "2026-12-14"), [["Day 2", "2,3"], ["Other dates", "1,4"]]);
  // A one-day trip: one album without day titles, and "13 December" only when other dates exist too.
  assert.deepEqual(groups(media.slice(1, 3), "2026-12-13", "2026-12-13"), [[null, "2,3"]]);
  assert.deepEqual(groups(media.slice(1, 3), "2026-12-13", null), [[null, "2,3"]]);
  assert.deepEqual(groups(media, "2026-12-13", null), [["13 December", "2,3"], ["Other dates", "1,4"]]);
  assert.deepEqual(groups([media[0]], "2026-12-13", null), [["Other dates", "1"]]);
  // No trip dates: by date, counted from the first photo.
  assert.deepEqual(groups(media, null, null), [["Day 1", "1"], ["Day 3", "2,3"], ["1 Jan", "4"]]);
  assert.deepEqual(albumDays([], null), []);
});

test("videoDate reads when a phone video was recorded", async () => {
  const box = (type, body) => { const b = new Uint8Array(8 + body.length); new DataView(b.buffer).setUint32(0, b.length); b.set([...type].map((c) => c.charCodeAt(0)), 4); b.set(body, 8); return b; };
  const mvhd = (secs) => { const b = new Uint8Array(100); new DataView(b.buffer).setUint32(4, secs); return box("mvhd", b); };
  const file = (...boxes) => { const all = new Uint8Array(boxes.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of boxes) { all.set(b, at); at += b.length; } return all; };
  const read = (bytes) => async (at, len) => bytes.slice(at, at + len).buffer;
  const secs = Date.UTC(2026, 11, 5, 18, 30) / 1000 + 2082844800;
  // "moov" after a big "mdat", as Android writes it.
  const v = file(box("ftyp", new Uint8Array(8)), box("mdat", new Uint8Array(5000)), box("moov", mvhd(secs)));
  assert.equal(await videoDate(read(v), v.length), localNaive(Date.UTC(2026, 11, 5, 18, 30)));
  const noClock = file(box("ftyp", new Uint8Array(8)), box("moov", mvhd(0)));
  assert.equal(await videoDate(read(noClock), noClock.length), null);
  assert.equal(await videoDate(read(new Uint8Array(4)), 4), null);
});

test("a copy is found by its fingerprint, and an old photo by size and name together", () => {
  const f = { name: "IMG_1 (1).jpg", size: 100, hash: "a" };
  assert.ok(sameFile(f, { name: "other.jpg", originalBytes: 5, hash: "a" }));
  assert.ok(!sameFile(f, { name: "IMG_1.jpg", originalBytes: 100, hash: "b" }), "another fingerprint is another photo, whatever the name says");
  assert.ok(sameFile(f, { name: "IMG_1.jpg", originalBytes: 100, hash: null }));
  assert.ok(!sameFile(f, { name: "IMG_1.jpg", originalBytes: 101, hash: null }));
  assert.ok(!sameFile(f, { name: "IMG_2.jpg", originalBytes: 100, hash: null }));
  assert.equal(plainName("a (1) (2).HEIC"), "a");
  assert.equal(plainName("a - Copy (2).jpg"), "a");
  assert.notEqual(plainName("20261205_105331(0).jpg"), plainName("20261205_105331.jpg"));
});

test("of one shot in two qualities the better one stays, and burst photos both stay", () => {
  const m = (o) => ({ mime_type: "image/jpeg", name: "IMG_1.jpg", taken_at: "2026-12-05T10:53:31Z", width: 2560, height: 1920, ...o });
  const small = m({ name: "IMG_1 (1).jpg", width: 1600, height: 1200, taken_at: "2026-12-05T10:53:31+00:00" });
  assert.deepEqual(betterCopy(small, m()), m());
  assert.equal(betterCopy(m(), m()), null, "the same size: maybe a burst");
  assert.equal(betterCopy(m({ taken_at: "2026-12-05T10:53:32Z" }), small), null);
  assert.equal(betterCopy(m({ width: 1920, height: 2560 }), small), null, "another shape: somebody cut it");
  assert.equal(betterCopy(m({ name: "IMG_2.jpg" }), small), null);
});

test("only links to Google Drive are understood, and only their ID is used", () => {
  const id = "1AbCdEfGhIjKlMnOp";
  for (const l of [`https://drive.google.com/drive/folders/${id}?usp=sharing`, `https://drive.google.com/drive/u/1/folders/${id}`, `https://drive.google.com/file/d/${id}/view`, `drive.google.com/drive/folders/${id}`, `  https://drive.google.com/open?id=${id} `, `https://docs.google.com/uc?export=download&id=${id}`]) assert.equal(driveLink(l)?.id, id, l);
  assert.deepEqual(driveLink(`https://drive.google.com/drive/folders/${id}?resourcekey=0-abc_D`), { id, key: "0-abc_D" });
  for (const l of ["", null, "hello", id, `https://drive.google.com.evil.test/drive/folders/${id}`, `https://evil.test/drive/folders/${id}`, `javascript:alert(1)//drive.google.com/folders/${id}`, "https://drive.google.com/drive/my-drive", "https://drive.google.com/drive/folders/a'b", `https://drive.google.com/open?id=../../${id}`]) assert.equal(driveLink(l), null, l);
});

test("the time a photo was taken: the camera, then the name, then only the day", () => {
  const at = (name, ownTime, fileTime = "2026-12-08T07:14:40", video = /mp4|mov/i.test(name)) => whenTaken({ name, video, ownTime, fileTime }, "2026-12-05", "2026-12-05");
  assert.equal(at("IMG_6708.jpg", "2026-12-05T15:20:11"), "2026-12-05T15:20:11Z");
  assert.equal(at("IMG_0407.jpg", "2026-11-26T13:43:49"), "2026-11-26T13:43:49Z"); // the camera is never corrected
  assert.equal(at("IMG_20261205_203037.jpg", null), "2026-12-05T20:30:37Z");
  assert.equal(at("IMG_20261207_160104607.jpg", null), "2026-12-07T16:01:04Z");
  assert.equal(at("VID_20261205_160049.mp4", "2026-12-05T10:01:04"), "2026-12-05T16:00:49Z"); // sent from another country
  assert.equal(at("IMG_0724.MOV", "2026-12-05T16:32:00"), "2026-12-05T16:32:00Z");
  // Only a day: at its end, without a clock time, in the order they were sent, and never outside a trip because of the day they were saved.
  const guesses = [at("IMG-20261205-WA0033.jpg"), at("IMG-20261205-WA0254.jpg"), at("VID-20261205-WA0675.mp4", "2026-12-30T08:21:02"), at("WhatsApp Image 2026-12-06 at 9.57.50 PM.jpeg"), at("image_2026-12-07_214333627.jpg"), at("PXL_20261205_100000123.jpg"), at("F2A70785-D4F3-4301-AD81-5A10D0FDDAA3.jpg")];
  for (const g of guesses) assert.ok(g.startsWith("2026-12-05T23:59:") && !timeKnown(g), g);
  assert.deepEqual(guesses.slice(0, 3), guesses.slice(0, 3).toSorted());
  for (let n = 0; n < 10_000; n += 7) assert.ok(!timeKnown(at(`IMG-20261205-WA${n}.jpg`)));
  assert.ok(timeKnown("2026-12-05T15:20:11+00:00") && !timeKnown("2026-12-05T23:59:00.034+00:00"));
  assert.ok(at("a.jpg", null, "2026-12-04T23:50:00").startsWith("2026-12-05"));
  assert.ok(at("a.jpg", null, "2025-01-01T10:00:00").startsWith("2025-01-01")); // an old picture stays old
  assert.ok(whenTaken({ name: "a.jpg", fileTime: "2026-12-04T23:50:00" }).startsWith("2026-12-04")); // a trip without dates
});
