import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTiff, dateOf, findTiff, readJpeg, withExif } from "../src/app/utils/photoMeta.js";

// A small EXIF block as a camera writes it: turned on its side, with a date, a place and a built-in preview.
function tiff(le) {
  const b = new Uint8Array(400), v = new DataView(b.buffer);
  b.set(le ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42]);
  v.setUint32(4, 8, le);
  const list = (at, tags, next = 0) => {
    v.setUint16(at, tags.length, le);
    tags.forEach(([tag, type, count, value], i) => {
      const e = at + 2 + i * 12;
      v.setUint16(e, tag, le); v.setUint16(e + 2, type, le); v.setUint32(e + 4, count, le);
      type === 3 ? v.setUint16(e + 8, value, le) : v.setUint32(e + 8, value, le);
    });
    v.setUint32(at + 2 + tags.length * 12, next, le);
  };
  list(8, [[0x0112, 3, 1, 6], [0x8769, 4, 1, 60], [0x8825, 4, 1, 120]], 300);
  list(60, [[0x9003, 2, 20, 200], [0xa002, 4, 1, 4032], [0xa003, 3, 1, 3024]]);
  list(120, [[0x0002, 5, 3, 230]]);
  b.set(new TextEncoder().encode("2026:12:12 18:22:01\0"), 200);
  b.set([1, 2, 3, 4], 230);
  list(300, [[0x0201, 4, 1, 330]]);
  return b;
}

for (const le of [true, false]) {
  test(`cleanTiff keeps the date and place, straightens the photo and drops the old preview (${le ? "II" : "MM"})`, () => {
    const out = cleanTiff(tiff(le), 2560, 1920), v = new DataView(out.buffer, out.byteOffset);
    assert.equal(dateOf(out), "2026-12-12T18:22:01");
    assert.equal(v.getUint16(8 + 2 + 8, le), 1, "no turn");
    assert.equal(v.getUint32(8 + 2 + 36, le), 0, "no second list");
    assert.equal(v.getUint32(60 + 2 + 12 + 8, le), 2560);
    assert.equal(v.getUint16(60 + 2 + 24 + 8, le), 1920);
    assert.equal(out.length, 254, "ends after the last value that is used");
    assert.deepEqual([...out.subarray(230, 234)], [1, 2, 3, 4], "place kept");
  });
}

test("the EXIF goes into a new JPEG in place of its JFIF header, and is found again", () => {
  const jfif = [0xff, 0xe0, 0, 4, 9, 9], rest = [0xff, 0xc0, 0, 11, 8, 7, 128, 10, 0, 1, 1, 0x11, 0, 0xff, 0xda, 0, 2, 5, 5, 0xff, 0xd9];
  const out = withExif(new Uint8Array([0xff, 0xd8, ...jfif, ...rest]), cleanTiff(tiff(true), 2560, 1920));
  const r = readJpeg(out);
  assert.deepEqual([r.width, r.height, dateOf(r.tiff)], [2560, 1920, "2026-12-12T18:22:01"]);
  assert.deepEqual([...out.subarray(-rest.length)], rest);
});

test("the EXIF of a HEIC is found inside the file, and there is none in random bytes", () => {
  const heic = new Uint8Array(900);
  heic.set(new TextEncoder().encode("Exif\0\0nothing Exif\0\0"), 100);
  heic.set(tiff(false), 120);
  assert.equal(dateOf(findTiff(heic)), "2026-12-12T18:22:01");
  assert.equal(findTiff(new Uint8Array(5000).fill(0x45)), null);
});

test("Display P3 is read from the colour profile", () => {
  const name = [..."Display P3"].flatMap((c) => [0, c.charCodeAt(0)]);
  const seg = [...new TextEncoder().encode("ICC_PROFILE\0"), 1, 1, ...name];
  assert.equal(readJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe2, 0, seg.length + 2, ...seg, 0xff, 0xda, 0, 0])).p3, true);
});

test("a broken EXIF throws instead of making a broken photo", () => {
  const bad = tiff(true);
  new DataView(bad.buffer).setUint16(8, 999, true);
  assert.throws(() => cleanTiff(bad, 1, 1));
});
