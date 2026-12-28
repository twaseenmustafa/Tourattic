// Story highlights: pick the best photos of a day and caption them, all on the viewer's device.

// measure() reads a ~64 px copy of the photo. hash is a 16-char hex dHash (a string, so it survives JSON).
export function measure(rgba, width, height) {
  const n = width * height;
  const Y = new Float32Array(n);
  let sumY = 0, clipped = 0, warm = 0, blue = 0, green = 0, mrg = 0, myb = 0, srg = 0, syb = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[p] = y;
    sumY += y;
    if (y < 10 || y > 245) clipped++;
    const rg = r - g, yb = (r + g) / 2 - b;
    mrg += rg; myb += yb; srg += rg * rg; syb += yb * yb;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max > 50 && d > 0.35 * max) {
      const h = ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
      if (h < 45 || h >= 330) warm++;
      else if (h >= 180 && h < 250) blue++;
      else if (h >= 70 && h < 170) green++;
    }
  }

  let ls = 0, ls2 = 0, ln = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const l = 4 * Y[p] - Y[p - 1] - Y[p + 1] - Y[p - width] - Y[p + width];
      ls += l; ls2 += l * l; ln++;
    }
  const lapVar = ln ? ls2 / ln - (ls / ln) ** 2 : 0;

  mrg /= n; myb /= n;
  const hs = Math.sqrt(srg / n - mrg * mrg + syb / n - myb * myb) + 0.3 * Math.hypot(mrg, myb);

  return {
    sharp: lapVar / (lapVar + 300), // shortcut: 300 picked by eye for 64 px copies, tune on real trip photos
    light: sumY / n / 255,
    clipped: clipped / n,
    colour: Math.min(1, hs / 110), // ~109 is "extremely colourful" in Hasler & Suesstrunk
    warm: warm / n,
    blue: blue / n,
    green: green / n,
    hash: dHash(Y, width, height),
  };
}

function dHash(Y, w, h) {
  const cell = (cx, cy) => {
    const x0 = Math.floor((cx * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * w) / 9));
    const y0 = Math.floor((cy * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * h) / 8));
    let s = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += Y[y * w + x];
    return s / ((x1 - x0) * (y1 - y0));
  };
  let bits = 0n;
  for (let cy = 0; cy < 8; cy++) {
    const row = Array.from({ length: 9 }, (_, cx) => cell(cx, cy));
    for (let cx = 0; cx < 8; cx++) bits = (bits << 1n) | (row[cx] > row[cx + 1] ? 1n : 0n);
  }
  return bits.toString(16).padStart(16, "0");
}

function hashBits(a, b) {
  let x = BigInt("0x" + a) ^ BigInt("0x" + b), n = 0;
  for (; x; x &= x - 1n) n++;
  return n;
}

// Sharpness matters most, then exposure and colour; warm light is a small bonus, clipped pixels cost.
const WEIGHTS = { sharp: 0.4, exposure: 0.25, colour: 0.25, warm: 0.1, clipped: 0.3 };
const MID = 0.5;

export function score(m) {
  if (!m) return MID;
  const s = WEIGHTS.sharp * m.sharp + WEIGHTS.exposure * (1 - Math.abs(m.light - 0.5) * 2) + WEIGHTS.colour * m.colour + WEIGHTS.warm * Math.min(1, m.warm * 2) - WEIGHTS.clipped * m.clipped;
  return Number.isFinite(s) ? s : MID;
}

const BURST_BITS = 10, BURST_MS = 3 * 60e3, MOMENT_MS = 60 * 60e3, NEW_MEMBER = 0.03;

export function pickHighlights(items, max = 8) {
  max = Math.max(1, max);
  const all = items.map((it) => ({ it, t: Date.parse(it.takenAt) || 0, s: score(it.m) }));

  // Best first, so each burst keeps its best photo.
  const kept = [];
  for (const e of [...all].sort((a, b) => b.s - a.s)) {
    const h = e.it.m?.hash;
    if (!h || !kept.some((k) => k.it.m?.hash && Math.abs(k.t - e.t) <= BURST_MS && hashBits(k.it.m.hash, h) <= BURST_BITS)) kept.push(e);
  }
  kept.sort((a, b) => a.t - b.t);
  if (kept.length <= max) return kept.map((e) => e.it);

  let moment = 0;
  kept.forEach((e, i) => (e.moment = i && e.t - kept[i - 1].t > MOMENT_MS ? ++moment : moment));

  // One key does it all: an uncovered moment beats any score, a new friend wins near-ties.
  const picked = new Set(), moments = new Set(), members = new Set();
  const key = (e) => e.s + (moments.has(e.moment) ? 0 : 10) + (members.has(e.it.memberId) ? 0 : NEW_MEMBER);
  while (picked.size < max) {
    let best = null;
    for (const e of kept) if (!picked.has(e) && (!best || key(e) > key(best))) best = e;
    picked.add(best);
    moments.add(best.moment);
    members.add(best.it.memberId);
  }
  return kept.filter((e) => picked.has(e)).map((e) => e.it);
}

const LINES = {
  first: ["Where it all began", "And so it begins", "Day one energy", "The adventure starts here", "First steps, big smiles", "Here we go", "Bags packed, hearts open", "Off we go", "Chapter one", "The journey begins", "Hello, adventure", "Ready, set, explore"],
  last: ["Until next time", "What a trip", "Same time next year", "Memories made, hearts full", "See you soon", "The end, for now", "Already missing this", "Home with full hearts", "Thank you, adventure", "One last look", "Best trip ever", "To be continued"],
  golden: ["Golden hour, golden friends", "Warm light, warm hearts", "The sky showed off", "Glowing together", "Painted skies", "Soft light, big smiles", "Catching the golden glow", "Sunlight and smiles", "Gold suits this crew", "Made of golden light", "Chasing the light", "The sky in gold"],
  night: ["Night owls united", "Under the stars", "Late night stories", "Evening magic", "The stars came out", "Moonlight memories", "After dark adventures", "Night skies, bright smiles", "Midnight memories", "City lights, happy nights", "Starry night crew", "Good night, good friends"],
  blue: ["Salt, sun, smiles", "Blue skies ahead", "Ocean state of mind", "Big blue happiness", "Waves of joy", "Out of the blue", "Blue is our colour", "Endless blue", "Clear skies, clear minds", "Sky full of dreams", "Breathing in the blue", "Where sky meets sea"],
  green: ["Green and grateful", "Into the wild", "Fresh air, fresh start", "Happy in nature", "Among the trees", "Wild and free", "Green is good", "Nature knows best", "Fresh air friends", "Rooted in joy", "Lost in green", "Walking in green"],
  colour: ["Life in colour", "Every colour of happy", "Colour me happy", "Bright and bold", "A rainbow of memories", "Full of colour", "Bright days, bright friends", "Colours of the trip", "So much colour", "Vivid memories", "Brighter together", "A splash of joy"],
  general: ["A day to remember", "Good times only", "Making memories", "This is the life", "Together is better", "Moments like this", "Happy places", "Pure joy", "Best kind of day", "Friends and adventures", "Little moments, big joy", "Worth every step"],
};

function bucket(m, { first, last, hour } = {}) {
  const h = Number.isFinite(hour) ? hour : -1;
  if (first) return LINES.first;
  if (last) return LINES.last;
  if (m?.warm > 0.15 && ((h >= 5 && h <= 8) || (h >= 16 && h <= 19))) return LINES.golden;
  if (m?.light < 0.25 || h >= 19 || (h >= 0 && h <= 4)) return LINES.night;
  if (m?.blue > 0.25) return LINES.blue;
  if (m?.green > 0.25) return LINES.green;
  if (m?.colour > 0.5) return LINES.colour;
  return LINES.general;
}

// FNV-1a: the same id always lands on the same line.
function fnv(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return h >>> 0;
}

function line(item, ctx, used) {
  const h = fnv(item.id);
  for (const lines of [bucket(item.m, ctx), LINES.general])
    for (let k = 0; k < lines.length; k++) {
      const l = lines[(h + k) % lines.length];
      if (!used.has(l)) return l;
    }
  return LINES.general[h % LINES.general.length]; // more photos than lines: a repeat beats no caption
}

export const caption = (item, ctx) => line(item, ctx, new Set());

// ctx = { firstId, lastId }: ids of the trip's first and last photo. takenAt holds local wall time as UTC.
export function captions(picked, { firstId, lastId } = {}) {
  const used = new Set();
  return picked.map((it) => {
    const l = line(it, { first: it.id === firstId, last: it.id === lastId, hour: new Date(it.takenAt).getUTCHours() }, used);
    used.add(l);
    return l;
  });
}

// Browser only. Returns null when the pixels can't be read (tainted canvas, image not loaded).
export function measureImage(img) {
  try {
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) return null;
    const k = 64 / Math.max(w0, h0);
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    return measure(g.getImageData(0, 0, w, h).data, w, h);
  } catch {
    return null;
  }
}
