import { test } from "node:test";
import assert from "node:assert/strict";
import { exifDate, exifToNaive, validNaiveTime, driveFileBelongs, splitParts, zipPaths, dayKey, cleanFileName, dateRange, tripLength, albumDays } from "../src/app/utils/tripLogic.js";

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

test("exifDate reads DateTimeOriginal in both byte orders", () => {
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

test("album days count from the first day of the trip", () => {
  const at = (id, takenAt) => ({ id, takenAt });
  const media = [at(1, "2026-12-11T23:59:00Z"), at(2, "2026-12-13T08:00:00Z"), at(3, "2026-12-13T09:00:00Z"), at(4, "2028-01-01T00:00:00Z")];
  assert.deepEqual(albumDays(media, "2026-12-12").map((d) => [d.title, d.list.length]), [["11 Dec", 1], ["Day 2", 2], ["1 Jan", 1]]);
  assert.deepEqual(albumDays(media.slice(1, 3), null).map((d) => d.title), ["Day 1"]);
  assert.deepEqual(albumDays([], null), []);
});
