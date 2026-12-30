// The colours of a photo. An album takes them from its own photos, so every trip looks like itself.

const light = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Five colours that differ, from light to dark. data: RGBA bytes. Strong colours count more than grey ones. */
export function pickColours(data, n = 5) {
  const groups = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5);
    const g = groups.get(key) || { sum: [0, 0, 0], n: 0 };
    for (let c = 0; c < 3; c++) g.sum[c] += data[i + c];
    g.n++;
    groups.set(key, g);
  }
  const all = [...groups.values()].map((g) => { const c = g.sum.map((v) => Math.round(v / g.n)); return { c, w: g.n * (1 + (Math.max(...c) - Math.min(...c)) / 64) }; }).sort((a, b) => b.w - a.w);
  const out = [];
  for (const far of [70, 40, 16, 0]) for (const { c } of all) if (out.length < n && !out.includes(c) && out.every((o) => apart(o, c) >= far)) out.push(c);
  return out.sort((a, b) => light(b) - light(a));
}

export function coloursOf(img) {
  try {
    const box = Object.assign(document.createElement("canvas"), { width: 32, height: 32 }), at = box.getContext("2d", { willReadFrequently: true });
    at.drawImage(img, 0, 0, 32, 32);
    return pickColours(at.getImageData(0, 0, 32, 32).data).map((c) => `rgb(${c.join(" ")})`);
  } catch {
    return []; // a picture that may not be read
  }
}

/** The three strongest of them as soft washes. All have the same lightness, so dark words stay easy to read on any photo's colours. */
export function tonesOf(colours) {
  const hue = (s) => {
    const [r, g, b] = s.match(/\d+/g).map(Number), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const h = !d ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: Math.round(h * 60 + 360) % 360, d };
  };
  const [a, b = a, c = b] = colours.map(hue).sort((x, y) => y.d - x.d);
  return Object.fromEntries([a, b, c].map(({ h, d }, i) => [`--tone${i + 1}`, `hsl(${h} ${Math.min(62, Math.round(d * 0.7))}% 86%)`]));
}
