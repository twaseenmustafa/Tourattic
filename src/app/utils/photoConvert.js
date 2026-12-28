// One photo in, one ready-to-send JPEG out: upright, at most MAX_SIDE long, with its date, camera and place kept.
// Also makes the small picture for the sending page. Runs in a worker; iPhones before iOS 16.4 cannot draw there, so on those it runs in the page.
import { cleanTiff, dateOf, findTiff, isJpeg, readJpeg, withExif } from "./photoMeta.js";

export const MAX_SIDE = 2560;
export const THUMB = 480;
const QUALITY = 0.88;
const MIN_SAVING = 0.15; // a JPEG that gets less than this smaller is sent as it is

const canvas = (width, height, p3) => {
  const c = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : new OffscreenCanvas(width, height);
  const ctx = c.getContext("2d", { alpha: false, colorSpace: p3 ? "display-p3" : "srgb" });
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff"; // under a see-through PNG
  ctx.fillRect(0, 0, width, height);
  return [c, ctx];
};

const toJpeg = (c, quality) => (c.convertToBlob ? c.convertToBlob({ type: "image/jpeg", quality }) : new Promise((ok) => c.toBlob(ok, "image/jpeg", quality)));

// HEIC on a browser that cannot open it itself (all but Safari). 2 MB of code, loaded only then.
async function openHeic(bytes) {
  const { default: load } = await import("libheif-js/libheif-wasm/libheif-bundle.mjs");
  const lib = await load();
  const image = new lib.HeifDecoder().decode(bytes)[0];
  const width = image.get_width(), height = image.get_height();
  const pixels = new ImageData(new Uint8ClampedArray(width * height * 4), width, height, { colorSpace: "display-p3" });
  await new Promise((ok, no) => image.display(pixels, (d) => (d ? ok() : no(new Error("HEIC could not be opened")))));
  image.free?.();
  return createImageBitmap(pixels);
}

export async function convertPhoto(file, heic) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpeg = isJpeg(bytes);
  const { width: w0, height: h0, tiff, p3 } = jpeg ? readJpeg(bytes) : { tiff: heic ? findTiff(bytes) : null, p3: heic };
  const exifTime = dateOf(tiff);
  let image;
  try {
    image = await createImageBitmap(file);
  } catch (err) {
    if (!heic) return { exifTime, reason: "unreadable" };
    image = await openHeic(bytes);
  }
  const { width, height } = image;
  // An old browser that ignores the turn of the photo: do not touch it, the original turns itself.
  if (jpeg && !(width * height === w0 * h0)) return { exifTime, reason: "size" };

  // The album shows this one at once, until Google has made its own small picture.
  const small = Math.min(1, THUMB / Math.max(width, height));
  const [t, tx] = canvas(Math.max(1, Math.round(width * small)), Math.max(1, Math.round(height * small)));
  tx.drawImage(image, 0, 0, t.width, t.height);
  const thumb = await toJpeg(t, 0.7);

  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const [c, ctx] = canvas(w, h, p3);
  ctx.drawImage(image, 0, 0, w, h);
  image.close();
  const made = await toJpeg(c, QUALITY);
  c.width = c.height = 0; // Safari holds on to canvas memory until this
  if (made.type !== "image/jpeg" || made.size > file.size * (jpeg ? 1 - MIN_SAVING : heic ? Infinity : 1)) return { exifTime, thumb, width, height, reason: "small-saving" };

  let out = new Uint8Array(await made.arrayBuffer());
  try {
    if (tiff) out = withExif(out, cleanTiff(tiff, w, h));
  } catch {} // a broken EXIF block: the photo goes without it, the album still gets the date
  return { bytes: out, exifTime, thumb, width: w, height: h };
}
