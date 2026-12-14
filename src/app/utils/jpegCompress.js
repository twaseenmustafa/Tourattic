// Full-resolution JPEG recompression (MozJPEG) that keeps EXIF/XMP (APP1) and ICC (APP2).
// Pure bytes -> bytes; the codec is injected so the browser worker and Node scripts share this code.

export const QUALITY = 85;
export const MIN_SAVING = 0.15; // below this we keep the original: re-encoding isn't worth the generation loss
export const MAX_PIXELS = 50e6; // ~200 MB RGBA in wasm; above this phones run out of memory

export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

// Walks the header segments up to SOS. Returns the APP1/APP2 segments (raw, with marker), the frame size
// and `end` = index just past the image's EOI (bytes after it are a trailer, e.g. a motion-photo video).
export function scanJpeg(b) {
  const segments = [];
  let width = 0;
  let height = 0;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error(`Bad JPEG marker at ${i}`);
    while (b[i + 1] === 0xff) i++; // fill bytes
    const marker = b[i + 1];
    if (marker === 0xd9) return { segments, width, height, end: i + 2 };
    if (marker === 0xda) return { segments, width, height, end: findEoi(b, i) };
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) throw new Error("Truncated JPEG segment");
    if (marker === 0xe1 || marker === 0xe2) segments.push(b.subarray(i, i + 2 + len));
    // SOF0-15 except DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      height = (b[i + 5] << 8) | b[i + 6];
      width = (b[i + 7] << 8) | b[i + 8];
    }
    i += 2 + len;
  }
  return { segments, width, height, end: b.length };
}

// In entropy-coded data a 0xFF byte is always followed by 0x00 or RSTn, so the first FF D9 after SOS is the EOI.
// (An EXIF thumbnail's EOI sits inside APP1, which the header walk skipped by length.)
function findEoi(b, from) {
  for (let i = from; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xd9) return i + 2;
  return b.length;
}

// Puts the original metadata segments right after SOI. Drops the encoder's JFIF APP0 when EXIF is present.
export function insertSegments(encoded, segments) {
  if (!segments.length) return encoded;
  let rest = 2;
  if (encoded[2] === 0xff && encoded[3] === 0xe0) rest = 4 + ((encoded[4] << 8) | encoded[5]);
  const total = 2 + segments.reduce((n, s) => n + s.length, 0) + (encoded.length - rest);
  const out = new Uint8Array(total);
  out.set(encoded.subarray(0, 2), 0);
  let o = 2;
  for (const s of segments) {
    out.set(s, o);
    o += s.length;
  }
  out.set(encoded.subarray(rest), o);
  return out;
}

function appendBytes(a, tail) {
  if (!tail.length) return a;
  const out = new Uint8Array(a.length + tail.length);
  out.set(a, 0);
  out.set(tail, a.length);
  return out;
}

/**
 * @param {Uint8Array} input original file bytes
 * @param {{decode: (buf: ArrayBuffer, opts) => Promise<ImageData>, encode: (img: ImageData, opts) => Promise<ArrayBuffer>}} codec
 * @returns {Promise<{bytes: Uint8Array, compressed: boolean, originalBytes: number, outputBytes: number, reason?: string, width?: number, height?: number}>}
 */
export async function compressJpeg(input, codec, { quality = QUALITY, minSaving = MIN_SAVING, maxPixels = MAX_PIXELS } = {}) {
  const keep = (reason, extra) => ({ bytes: input, compressed: false, originalBytes: input.length, outputBytes: input.length, reason, ...extra });
  try {
    if (!isJpeg(input)) return keep("not-jpeg");
    const { segments, width, height, end } = scanJpeg(input);
    if (!width || !height) return keep("no-frame");
    if (width * height > maxPixels) return keep("too-large", { width, height });

    const buf = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    // Raw, unrotated pixels: the copied EXIF orientation tag keeps the photo the right way up.
    const image = await codec.decode(buf, { preserveOrientation: false });
    const encoded = new Uint8Array(await codec.encode(image, { quality }));
    // Keep motion-photo trailers (Samsung/Google); their offsets count from the end of file, so they stay valid.
    const out = appendBytes(insertSegments(encoded, segments), input.subarray(end));

    if (out.length > input.length * (1 - minSaving)) return keep("small-saving", { width, height, triedBytes: out.length });
    return { bytes: out, compressed: true, originalBytes: input.length, outputBytes: out.length, width, height };
  } catch (err) {
    return keep("error", { error: String(err?.message || err) });
  }
}
