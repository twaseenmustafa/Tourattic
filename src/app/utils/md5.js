// MD5 of a file, read piece by piece so a film of any length fits. Only to find the same file again, never for secrets.
// MD5 because Google Drive tells the same number for its files. Browsers have no MD5 of their own.
const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

function blocks(state, bytes) {
  const M = new Int32Array(bytes.buffer); // every phone and computer reads numbers in this order
  let [A, B, C, D] = state;
  for (let at = 0; at < M.length; at += 16) {
    let a = A, b = B, c = C, d = D;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
      else { f = c ^ (b | ~d); g = (7 * i) & 15; }
      const x = (a + f + K[i] + M[at + g]) | 0, s = S[((i >> 4) << 2) | (i & 3)];
      a = d; d = c; c = b;
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
    }
    A = (A + a) | 0; B = (B + b) | 0; C = (C + c) | 0; D = (D + d) | 0;
  }
  return [A, B, C, D];
}

export async function md5(file, onStep, step = 4 * 2 ** 20) { // step: a multiple of 64
  let state = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let at = 0; ; at += step) {
    let part = new Uint8Array(await file.slice(at, at + step).arrayBuffer());
    const last = at + step > file.size;
    if (last) {
      const end = new Uint8Array(Math.ceil((part.length + 9) / 64) * 64);
      end.set(part);
      end[part.length] = 0x80;
      new DataView(end.buffer).setBigUint64(end.length - 8, BigInt(file.size) * 8n, true);
      part = end;
    }
    state = blocks(state, part);
    if (last) break;
    onStep?.(at / file.size);
  }
  const out = new DataView(new ArrayBuffer(16));
  state.forEach((n, i) => out.setInt32(i * 4, n, true));
  return [...new Uint8Array(out.buffer)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
