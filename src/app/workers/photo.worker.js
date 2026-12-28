import { convertPhoto } from "../utils/photoConvert";

self.onmessage = async ({ data: { id, file, heic } }) => {
  const r = await convertPhoto(file, heic).catch((err) => ({ reason: String(err?.message || err) }));
  self.postMessage({ id, ...r }, r.bytes ? [r.bytes.buffer] : []);
};
