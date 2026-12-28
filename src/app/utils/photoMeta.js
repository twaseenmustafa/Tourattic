// What a photo says about itself (EXIF, colours, size). Pure bytes -> bytes, shared by the browser worker and the tests.
import { tiffDate } from "./tripLogic.js";

export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

// Walks the JPEG header up to the pixels. Returns the frame size as stored, the EXIF block and whether the colours are Display P3.
export function readJpeg(b) {
  const out = { width: 0, height: 0, tiff: null, p3: false };
  for (let i = 2; i + 4 <= b.length && b[i] === 0xff; ) {
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    if (marker === 0xda || marker === 0xd9) break;
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i + 4, i + 2 + len);
    if (marker === 0xe1 && ascii(seg, 0, 6) === "Exif\0\0") out.tiff = seg.subarray(6);
    if (marker === 0xe2 && ascii(seg, 0, 11) === "ICC_PROFILE") out.p3 ||= saysP3(seg);
    // SOF0-15 except DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      out.height = (b[i + 5] << 8) | b[i + 6];
      out.width = (b[i + 7] << 8) | b[i + 8];
    }
    i += 2 + len;
  }
  return out;
}

const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const saysP3 = (b) => /Display P3/.test(new TextDecoder("latin1").decode(b).replaceAll("\0", "")); // profile names are UTF-16

// HEIC keeps its EXIF as one item somewhere in the file: "Exif\0\0" and then a TIFF header.
export function findTiff(b) {
  for (let i = b.indexOf(0x45); i >= 0 && i + 14 < b.length; i = b.indexOf(0x45, i + 1)) {
    if (ascii(b, i, 6) !== "Exif\0\0") continue;
    const head = ascii(b, i + 6, 4);
    if (head === "II*\0" || head === "MM\0*") return b.subarray(i + 6);
  }
  return null;
}

const BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]; // per TIFF value type

// Copies the EXIF for a photo that is now upright and has a new size: date, camera and place stay.
// The turn becomes "none", and the small built-in preview goes, as it would still be lying on its side.
export function cleanTiff(source, width, height) {
  const t = source.slice(0, 65_000); // one JPEG segment holds 64 KB
  const v = new DataView(t.buffer);
  const le = t[0] === 0x49;
  let end = 8;
  const walk = (off, depth) => {
    if (off < 8 || off + 2 > t.length || depth > 2) return;
    const n = v.getUint16(off, le);
    if (off + 6 + n * 12 > t.length) throw new Error("Broken EXIF");
    end = Math.max(end, off + 6 + n * 12);
    for (let e = off + 2; e < off + 2 + n * 12; e += 12) {
      const tag = v.getUint16(e, le), type = v.getUint16(e + 2, le);
      const set = (value) => (type === 3 ? v.setUint16(e + 8, value, le) : v.setUint32(e + 8, value, le));
      const size = (BYTES[type] || 0) * v.getUint32(e + 4, le);
      if (size > 4) end = Math.max(end, v.getUint32(e + 8, le) + size);
      if (tag === 0x0112) set(1);
      if (tag === 0xa002) set(width);
      if (tag === 0xa003) set(height);
      if (tag === 0x8769 || tag === 0x8825 || tag === 0xa005) walk(v.getUint32(e + 8, le), depth + 1);
    }
    if (depth === 0) v.setUint32(off + 2 + n * 12, 0, le); // no second list: that is the preview
  };
  walk(v.getUint32(4, le), 0);
  if (end > t.length) throw new Error("EXIF does not fit");
  return t.subarray(0, end);
}

// Puts the EXIF right after the start of a fresh JPEG, in place of its JFIF header. The encoder's own colour profile stays.
export function withExif(jpeg, tiff) {
  let rest = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) rest = 4 + ((jpeg[4] << 8) | jpeg[5]);
  const len = tiff.length + 8;
  const out = new Uint8Array(12 + tiff.length + jpeg.length - rest);
  out.set([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  out.set(tiff, 12);
  out.set(jpeg.subarray(rest), 12 + tiff.length);
  return out;
}

export const dateOf = (tiff) => (tiff ? tiffDate(tiff) : null);
