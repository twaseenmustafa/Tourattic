import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeCodec } from "./codec-node.mjs";
import { compressJpeg, insertSegments, scanJpeg } from "../src/app/utils/jpegCompress.js";

const W = 640;
const H = 480;

// Photo-like pixels: smooth gradients plus sensor-style noise (deterministic).
function photoPixels() {
  const d = new Uint8ClampedArray(W * H * 4);
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) - 0.5;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      d[i] = 120 + 80 * Math.sin(x / 40) + rnd() * 18;
      d[i + 1] = 100 + 60 * Math.cos(y / 30) + rnd() * 18;
      d[i + 2] = 90 + (x + y) / 10 + rnd() * 18;
      d[i + 3] = 255;
    }
  return new ImageData(d, W, H);
}

const seg = (marker, payload) => {
  const len = payload.length + 2;
  return Uint8Array.from([0xff, marker, len >> 8, len & 0xff, ...payload]);
};
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

// EXIF APP1: little-endian TIFF, IFD0 with one entry Orientation(0x0112) = 6 (rotate 90° CW on display).
const EXIF = seg(0xe1, [...ascii("Exif"), 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
const ICC = seg(0xe2, [...ascii("ICC_PROFILE"), 0, 1, 1, ...new Array(64).fill(7)]);

async function cameraJpeg(quality) {
  const enc = new Uint8Array(await nodeCodec.encode(photoPixels(), { quality }));
  return insertSegments(enc, [EXIF, ICC]);
}

const indexOf = (hay, needle) => {
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
};

test("recompresses a high-quality camera JPEG at full resolution and keeps EXIF + ICC", async () => {
  const input = await cameraJpeg(98);
  const r = await compressJpeg(input, nodeCodec);

  assert.equal(r.compressed, true, r.reason);
  assert.ok(r.outputBytes <= input.length * 0.85, `saved only ${(1 - r.outputBytes / input.length) * 100}%`);

  const out = scanJpeg(r.bytes);
  assert.deepEqual([out.width, out.height], [W, H], "resolution unchanged, orientation not baked in");
  assert.equal(out.segments.length, 2);
  assert.deepEqual(out.segments[0], EXIF, "EXIF copied byte-for-byte (incl. orientation tag)");
  assert.deepEqual(out.segments[1], ICC, "ICC profile copied byte-for-byte");
  assert.equal(indexOf(r.bytes.subarray(0, 64), ascii("JFIF")), -1, "encoder's JFIF header dropped");

  const decoded = await nodeCodec.decode(r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.length));
  assert.deepEqual([decoded.width, decoded.height], [W, H]);
});

test("keeps a motion-photo trailer after EOI intact", async () => {
  const jpeg = await cameraJpeg(98);
  const trailer = Uint8Array.from([...ascii("ftypmp42"), ...new Array(500).fill(9)]);
  const input = new Uint8Array(jpeg.length + trailer.length);
  input.set(jpeg);
  input.set(trailer, jpeg.length);

  const r = await compressJpeg(input, nodeCodec);
  assert.equal(r.compressed, true, r.reason);
  assert.deepEqual(r.bytes.subarray(r.bytes.length - trailer.length), trailer);
  assert.deepEqual(r.bytes.subarray(r.bytes.length - trailer.length - 2, r.bytes.length - trailer.length), Uint8Array.from([0xff, 0xd9]));
});

test("keeps the original when saving is under 15%", async () => {
  const input = await cameraJpeg(60); // already heavily compressed (WhatsApp-style)
  const r = await compressJpeg(input, nodeCodec);
  assert.equal(r.compressed, false);
  assert.equal(r.reason, "small-saving");
  assert.equal(r.bytes, input, "same bytes object returned untouched");
});

test("passes non-JPEG files through", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const r = await compressJpeg(png, nodeCodec);
  assert.deepEqual([r.compressed, r.reason, r.bytes], [false, "not-jpeg", png]);
});

test("returns the original on a corrupt JPEG instead of throwing", async () => {
  const input = await cameraJpeg(95);
  const broken = input.slice(0, 400); // header intact, scan data cut off
  const r = await compressJpeg(broken, nodeCodec);
  assert.equal(r.compressed, false);
  assert.equal(r.bytes, broken);
});

test("skips images above the pixel cap (phone memory guard)", async () => {
  const input = await cameraJpeg(95);
  const r = await compressJpeg(input, nodeCodec, { maxPixels: W * H - 1 });
  assert.deepEqual([r.compressed, r.reason], [false, "too-large"]);
});
