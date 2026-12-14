// MozJPEG codec for Node (tests + measuring real savings). The browser uses the same jSquash modules in a worker.
import { readFile } from "node:fs/promises";
import decode, { init as initDecode } from "@jsquash/jpeg/decode.js";
import encode, { init as initEncode } from "@jsquash/jpeg/encode.js";

// jSquash's wasm builds return ImageData, which Node doesn't have.
globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
};

const codecDir = new URL("../node_modules/@jsquash/jpeg/codec/", import.meta.url);
const wasm = async (p) => WebAssembly.compile(await readFile(new URL(p, codecDir)));
await initDecode(await wasm("dec/mozjpeg_dec.wasm"));
await initEncode(await wasm("enc/mozjpeg_enc.wasm"));

export const nodeCodec = { decode, encode };
