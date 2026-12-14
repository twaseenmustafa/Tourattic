import decode from "@jsquash/jpeg/decode.js";
import encode from "@jsquash/jpeg/encode.js";
import { compressJpeg } from "../utils/jpegCompress.js";

self.onmessage = async ({ data: { id, file } }) => {
  const input = new Uint8Array(await file.arrayBuffer());
  const r = await compressJpeg(input, { decode, encode });
  if (r.compressed) self.postMessage({ id, compressed: true, bytes: r.bytes, width: r.width, height: r.height }, [r.bytes.buffer]);
  else self.postMessage({ id, compressed: false, reason: r.reason });
};
