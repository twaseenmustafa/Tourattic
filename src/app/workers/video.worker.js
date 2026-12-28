// One phone video in, one MP4 out that every phone plays: H.264 with AAC sound, at most 1080p, ready to start at once.
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, Quality, canEncodeVideo } from "mediabunny";
import { THUMB } from "../utils/photoConvert";

const MAX_SIDE = 1920, MAX_SHORT = 1080;
// Encoders guess 30 pictures a second when nobody tells them, and then make a 60 fps video twice as big as asked.
let fps = 30;
const configure = self.VideoEncoder?.prototype.configure;
if (configure) VideoEncoder.prototype.configure = function (c) { return configure.call(this, { ...c, framerate: c.framerate ?? fps }); };

const RATE = 10e6; // bits a second for 1080p at 30 pictures a second

// One picture of the video for the album, until Google has made its own. No picture is fine too.
async function poster(track, width, height) {
  const small = Math.min(1, THUMB / Math.max(width, height));
  const shot = track.canDecode().then((ok) => ok && new CanvasSink(track, { width: Math.round(width * small), height: Math.round(height * small), fit: "fill" }).getCanvas(0.5)).then((r) => r?.canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 }));
  return Promise.race([shot.catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
}

async function convert(file, limit, onProgress, found) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return { reason: "no-video" };
    const [codec, width, height, seconds, hdr] = await Promise.all([video.getCodec(), video.getDisplayWidth(), video.getDisplayHeight(), input.computeDuration(), video.hasHighDynamicRange()]);
    found.thumb = await poster(video, width, height);
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height), MAX_SHORT / Math.min(width, height));
    const even = (n) => Math.round((n * scale) / 2) * 2;
    const size = { width: even(width), height: even(height) };
    // HDR colours turn grey when a browser makes them H.264, so an HDR video keeps its pictures and only gets the MP4 box.
    const copy = hdr || (codec === "avc" && scale === 1);
    let bitrate;
    if (!copy) {
      fps = Math.max((await video.computePacketStats(120)).averagePacketRate, 24);
      bitrate = Math.round(Math.max(2e6, RATE * ((size.width * size.height) / (1920 * 1080)) * Math.sqrt(fps / 30)));
      if (!(await video.canDecode()) || !(await canEncodeVideo("avc", { ...size, quality: new Quality({ bitrate }) }))) return { width, height, reason: "no-codec" };
    } else if (hdr && !["hevc", "avc"].includes(codec)) return { width, height, reason: "codec" };
    // The new file is made in memory.
    if ((copy ? file.size : (bitrate / 8) * seconds) > limit) return { width, height, reason: "too-long" };

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const { creationTime } = await input.getMetadataTags(); // the day it was filmed: a gallery sorts by it
    const conversion = await Conversion.init({ input, output, tags: (t) => ({ ...t, ...(creationTime && { creationTime }) }), video: copy ? {} : { ...size, fit: "contain", codec: "avc", quality: new Quality({ bitrate }) } });
    // Never lose the sound. (Newer iPhones add a second, spatial sound track that only they know: that one may go.)
    const sound = await input.getPrimaryAudioTrack();
    if (!conversion.isValid || conversion.discardedTracks.some((d) => d.track === video || d.track === sound)) return { width, height, reason: "tracks" };
    conversion.onProgress = onProgress;
    await conversion.execute();
    const bytes = output.target.buffer;
    if (!copy && codec === "avc" && bytes.byteLength > file.size * 0.85) return { width, height, reason: "small-saving" };
    return { bytes, width: copy ? width : size.width, height: copy ? height : size.height };
  } finally {
    input.dispose?.();
  }
}

self.onmessage = async ({ data: { id, file, limit } }) => {
  const found = {};
  const r = await convert(file, limit, (progress) => self.postMessage({ id, progress }), found).catch((err) => ({ reason: String(err?.message || err) }));
  self.postMessage({ id, done: true, ...found, ...r }, r.bytes ? [r.bytes] : []);
};
