// Saving and sharing the file itself. m: a photo or video of an album, with its trip code.
import { isApplePhone } from "./device";
import { canStream, saveBig, saveBlob } from "./zipDownload";

// Photos that lie in the browser's own store already.
export const loaded = new Set();

// The photo itself, to show it. → { src, file }; file only when it came in pieces. The last 40 stay, so going back takes no time.
// far: 0 is the photo on the screen, a higher number waits for it.
const pictures = new Map();
const ranks = new Map();
export const setRank = (m, far) => ranks.set(m.id, far);

// The browser's own store does not keep files that came in pieces. This one does: the last 300 photos, for a week.
const STORE = "photos", WEEK = 7 * 864e5;
async function kept(m, load) {
  const at = `/api/t/${m.code}/media/${m.id}`;
  const store = await globalThis.caches?.open(STORE).catch(() => null);
  const old = await store?.match(at).catch(() => null);
  const blob = old && Date.now() - old.headers.get("x-at") < WEEK && (await old.blob().catch(() => null));
  if (blob?.size === m.bytes) return new File([blob], m.name, { type: m.mime });
  const file = await load();
  store?.put(at, new Response(file, { headers: { "x-at": Date.now() } })).then(async () => {
    const all = await store.keys();
    for (const k of all.slice(0, Math.max(0, all.length - 300))) await store.delete(k);
  }).catch(() => {}); // no room on this phone: fine
  return file;
}

export function picture(m, far = 0) {
  setRank(m, far);
  const p = pictures.get(m.id) || (async () => {
    // A very small photo comes just as fast the plain way, and then stays in the browser's own store.
    if (loaded.has(m.id) || (far === 0 && m.bytes <= 2e5 && !(await pieces.grants.get(m.code)))) return { src: `/api/t/${m.code}/media/${m.id}` };
    const file = await kept(m, async () => (await getFiles([m], () => ranks.get(m.id) ?? 90).next()).value);
    return { src: URL.createObjectURL(file), file };
  })();
  p.catch(() => pictures.delete(m.id));
  pictures.delete(m.id);
  pictures.set(m.id, p);
  if (pictures.size > 40) {
    const [id, old] = pictures.entries().next().value;
    pictures.delete(id);
    ranks.delete(id);
    old.then((x) => x.file && URL.revokeObjectURL(x.src), () => {});
  }
  return p;
}

// The files of a list, one after another, while the next ones are already on their way.
export async function* getFiles(list, rank) {
  // One photo: about 4 pieces, so it comes over 4 connections. Many files, or the relay near by: big pieces.
  const g = list.length && (await pieces.grants.get(list[0].code));
  const near = g && !g.token && pieces.relay(g, "");
  const step = (m) => (list.length > 8 || near ? pieces.PIECE : list.length > 1 ? pieces.SMALL : Math.min(pieces.SMALL, Math.max(2e5, Math.ceil(m.bytes / 4))));
  const cuts = list.map((m) => pieces.cut({ code: m.code, id: m.id, size: m.bytes }, { step: step(m) }));
  const all = pieces.load(cuts.flat(), { rank });
  try {
    for (const [i, m] of list.entries()) {
      const parts = [];
      for (let n = cuts[i].length; n--; ) parts.push(...(await all.next()).value);
      yield new File(parts, m.name, { type: m.mime });
    }
  } finally {
    all.return();
  }
}

export async function getFile(m) {
  const shown = await pictures.get(m.id)?.catch(() => null);
  if (shown?.file) return shown.file;
  if (loaded.has(m.id)) {
    const r = await fetch(`/api/t/${m.code}/media/${m.id}`).catch(() => null);
    const blob = r?.ok && (await r.blob().catch(() => null));
    if (blob?.size === m.bytes) return new File([blob], m.name, { type: m.mime });
  }
  return (await getFiles([m]).next()).value;
}

// A small file is loaded first and then saved in one go. A big one goes into the browser's downloads while it comes.
export async function download(m) {
  try {
    if (isApplePhone()) throw new Error("iPhones save best from a plain address");
    if (m.bytes <= pieces.PIECE) return saveBlob(await getFile(m), m.name);
    if (canStream()) return await saveBig(m);
  } catch {}
  const a = Object.assign(document.createElement("a"), { href: `/api/t/${m.code}/media/${m.id}?dl=1`, download: m.name });
  document.body.append(a);
  a.click();
  a.remove();
}

// Opens the phone's share box. → "sent", "closed", "again" (the phone wants a new tap, as getting the file took too long) or "no".
export async function shareFiles(files) {
  try {
    await navigator.share({ files });
    return "sent";
  } catch (err) {
    return { AbortError: "closed", NotAllowedError: "again" }[err.name] || "no";
  }
}
