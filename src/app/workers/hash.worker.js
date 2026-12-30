import { md5 } from "../utils/md5";
// Tells how it goes with every step, so a long film is not taken for a worker that hangs.

self.onmessage = async ({ data: { id, file } }) => self.postMessage({ id, hash: await md5(file, (progress) => self.postMessage({ id, progress })).catch(() => null) });
