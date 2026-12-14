import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { tripByCode } from "@/app/lib/server/trips";
import { LOOKS } from "@/app/utils/looks";

// The picture a chat shows with the link: friends in a pocket, and the empty place in the middle is yours.
// Never a real photo: anybody in the chat can see it.
export const alt = "Your photos are missing. Tourattic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const svg = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const DASHES = svg('<svg xmlns="http://www.w3.org/2000/svg" width="212" height="268" viewBox="0 0 212 268" fill="none"><rect x="3" y="3" width="206" height="262" rx="24" stroke="#2F5673" stroke-width="5" stroke-linecap="round" stroke-dasharray="4 14"/></svg>');
const POCKET = svg('<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="380" viewBox="0 0 1120 380"><path d="M0 64 Q0 0 64 0 H380 C430 0 440 52 560 52 C680 52 690 0 740 0 H1056 Q1120 0 1120 64 V380 H0 Z" fill="#F4F2EE"/></svg>');
const PLUS = svg('<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112"><circle cx="56" cy="56" r="56" fill="#2F5673"/><path d="M56 34 V78 M34 56 H78" stroke="#fff" stroke-width="7" stroke-linecap="round"/></svg>');
const LOGO = svg('<svg xmlns="http://www.w3.org/2000/svg" width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#22282E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"/></svg>');

// Read once, when the server starts to need them.
let parts;
const load = () => (parts ||= Promise.all(["src/app/fonts/hepta-slab-300.woff", "src/app/fonts/figtree-600.woff", ...["cloud", "leaf", "hill", "sun"].map((f) => `public/art/face-${f}.svg`)].map((f) => readFile(join(process.cwd(), f)))));
// Drawing takes a lot of work, so each picture is kept. shortcut: 200 pictures (about 15 MB) on each server; a shared cache if there are ever many servers.
const drawn = new Map();

export default async function Image({ params }) {
  let trip = null;
  try {
    trip = await tripByCode((await params).code);
  } catch (err) {
    if (err.status === 404) return new Response(null, { status: 404 });
  }
  // The picture maker cannot draw Bangla letters well. The chat still shows the name as text.
  const name = trip && /^[\x20-\xff–’]+$/.test(trip.name) ? trip.name : null;
  const page = (LOOKS[trip?.look] || LOOKS.hills).page;
  const key = `${page} ${name}`;
  if (!drawn.has(key)) {
    if (drawn.size >= 200) drawn.delete(drawn.keys().next().value);
    drawn.set(key, draw(name, page).catch((err) => { drawn.delete(key); throw err; }));
  }
  // A chat may keep it for an hour: the name and the colour can change.
  return new Response(await drawn.get(key), { headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" } });
}

async function draw(name, page) {
  const [slab, sans, cloud, leaf, hill, sun] = await load();
  const face = (src, tint, left, top, turn) => (
    <div style={{ position: "absolute", left, top, width: 236, height: 280, padding: 12, borderRadius: 36, background: "#fff", transform: `rotate(${turn}deg)`, boxShadow: "0 8px 24px rgba(34,41,46,.16)", display: "flex" }}>
      <div style={{ width: 212, height: 256, borderRadius: 26, background: tint, overflow: "hidden", display: "flex" }}><img src={svg(src)} width={222} height={255} style={{ marginLeft: -5, marginTop: 8 }} /></div>
    </div>
  );
  const picture = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: page, fontFamily: "Figtree" }}>
        {face(cloud, "#F2BBA4", 64, 154, -13)}
        {face(leaf, "#F0D48A", 900, 154, 13)}
        {face(hill, "#DDE5D6", 254, 72, -7)}
        {face(sun, "#B9CFDB", 710, 72, 7)}
        <div style={{ position: "absolute", left: 478, top: 28, width: 244, height: 308, borderRadius: 38, background: "#fff", boxShadow: "0 8px 24px rgba(34,41,46,.16)", display: "flex" }}>
          <img src={DASHES} width={212} height={268} style={{ position: "absolute", left: 16, top: 16 }} />
          <img src={PLUS} width={112} height={112} style={{ position: "absolute", left: 66, top: 64 }} />
        </div>
        <img src={POCKET} width={1120} height={380} style={{ position: "absolute", left: 40, top: 278 }} />
        <div style={{ position: "absolute", left: 40, top: name ? 352 : 400, width: 1120, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          {name && <div style={{ display: "flex", justifyContent: "center", maxWidth: 1060, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: "Hepta Slab", fontSize: Math.max(48, Math.min(88, 1650 / name.length)), letterSpacing: "-0.02em", lineHeight: 1.2, color: "#22282E" }}>{name}</div>}
          <div style={{ fontSize: 40, fontWeight: 600, color: "#2F5673" }}>Your photos are missing</div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 12, fontFamily: "Hepta Slab", fontSize: 38, color: "#22282E" }}><img src={LOGO} width={46} height={46} />Tourattic</div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Hepta Slab", data: slab, weight: 300 }, { name: "Figtree", data: sans, weight: 600 }] }
  );
  return picture.arrayBuffer();
}
