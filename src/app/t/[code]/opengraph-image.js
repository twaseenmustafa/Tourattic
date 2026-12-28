import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { tripByCode } from "@/app/lib/server/trips";
import { sendThumb } from "@/app/lib/server/thumbs";
import { LOOKS } from "@/app/utils/looks";
import { dateRange, tripLength } from "@/app/utils/tripLogic";

// The picture a chat shows with the link: the same ticket the maker shares. Its photo is the one
// the maker picked for the ticket, which the invitation page already shows to anyone with the link.
export const alt = "A ticket to add your trip photos and videos. Tourattic";
export const size = { width: 1200, height: 630 };
export const contentType = "image/jpeg";

const svg = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const LOGO = svg('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"/></svg>');

// Read once, when the server starts to need them.
let parts;
const load = () => (parts ||= Promise.all(["src/app/fonts/hepta-slab-300.woff", "src/app/fonts/figtree-600.woff", ...["hills", "sea", "city"].map((f) => `public/art/ticket-${f}.svg`)].map((f) => readFile(join(process.cwd(), f)))));
// Drawing takes a lot of work, so each picture is kept. shortcut: 200 pictures (about 30 MB) on each server; a shared cache if there are ever many servers.
const drawn = new Map();

export default async function Image({ params }) {
  let trip = null;
  try {
    trip = await tripByCode((await params).code);
  } catch (err) {
    if (err.status === 404) return new Response(null, { status: 404 });
  }
  // The picture maker cannot draw Bangla letters well. The chat still shows the name as text.
  const latin = (s) => (s && /^[\x20-\xff–’]+$/.test(s) ? s : null);
  const t = {
    name: latin(trip?.name),
    from: latin(trip?.owners?.name?.split(" ")[0]),
    look: trip?.look in LOOKS ? trip.look : "hills",
    // A trip with a secret code keeps its photo out of chats; it shows the art.
    cover: trip?.look === "photo" && !trip.pin_hash ? trip.cover?.drive_file_id : null,
    days: dateRange(trip?.starts_on, trip?.ends_on, "short"),
    long: tripLength(trip?.starts_on, trip?.ends_on),
  };
  const key = JSON.stringify(t);
  if (!drawn.has(key)) {
    if (drawn.size >= 200) drawn.delete(drawn.keys().next().value);
    drawn.set(key, draw(t, trip).catch((err) => { drawn.delete(key); throw err; }));
  }
  const { bytes, type } = await drawn.get(key);
  // A chat may keep it for an hour: the name, dates and picture can change.
  return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600" } });
}

async function picture(t, trip, art) {
  if (t.cover) {
    try {
      const r = await sendThumb(trip, t.cover, 1000);
      // The picture maker reads only JPEG and PNG; Drive can send other kinds.
      if (r.ok) return `data:image/jpeg;base64,${(await toJpeg(Buffer.from(await r.arrayBuffer()), 1000)).toString("base64")}`;
    } catch {}
  }
  return svg(art[t.look] || art.hills);
}

// The longest word must fit the picture's width; long names get two smaller lines.
const nameSize = (name) => Math.max(36, Math.min(name.length > 22 ? 48 : 66, Math.floor(396 / (Math.max(...name.split(" ").map((w) => w.length)) * 0.64))));
const toJpeg = async (buf, width) => {
  const sharp = (await import("sharp")).default;
  return sharp(buf).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
};

async function draw(t, trip) {
  const [slab, sans, hills, sea, city] = await load();
  const page = LOOKS[t.look === "photo" && !t.cover ? "hills" : t.look].page;
  const src = await picture(t, trip, { hills, sea, city });
  const hole = (side) => <div style={{ position: "absolute", top: 372, [side]: -20, width: 40, height: 40, borderRadius: 20, background: page }} />;
  const fact = (label, value, right) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: right ? "flex-end" : "flex-start", gap: 4 }}>
      <div style={{ fontSize: 18, letterSpacing: 2, color: "#586068" }}>{label}</div>
      <div style={{ fontSize: 32, color: "#22282E" }}>{value}</div>
    </div>
  );
  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: page, fontFamily: "Figtree", padding: "0 70px", gap: 64 }}>
        <div style={{ position: "relative", width: 480, height: 540, display: "flex", flexDirection: "column", background: "#fcfaf4", borderRadius: 30, boxShadow: "0 24px 60px rgba(10,12,8,.35)" }}>
          <div style={{ position: "relative", margin: 16, height: 340, borderRadius: 20, overflow: "hidden", display: "flex" }}>
            <img src={src} width={448} height={340} style={{ objectFit: "cover" }} />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 200, background: "linear-gradient(rgba(22,25,28,0), rgba(22,25,28,.85))" }} />
            {t.name && <div style={{ position: "absolute", left: 26, right: 26, bottom: 18, fontFamily: "Hepta Slab", fontSize: nameSize(t.name), lineHeight: 1.05, color: "#fff" }}>{t.name}</div>}
          </div>
          {hole("left")}
          {hole("right")}
          <div style={{ margin: "20px 36px 0", height: 0, borderTop: "3px dashed rgba(34,40,46,.28)" }} />
          <div style={{ display: "flex", justifyContent: "space-between", padding: "26px 36px 0" }}>
            {t.days ? fact("DAYS", t.days) : fact("FROM", t.from || "A friend")}
            {t.days ? fact("HOW LONG", t.long, true) : fact("FOR", "All friends", true)}
          </div>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 22, color: "#fff" }}>
          <div style={{ fontFamily: "Hepta Slab", fontSize: 66, lineHeight: 1.05 }}>Add your photos & videos</div>
          <div style={{ fontSize: 32, lineHeight: 1.35, color: "rgba(255,255,255,.85)" }}>{`${t.from || "A friend"} made one album for the whole trip.`}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 18, fontFamily: "Hepta Slab", fontSize: 38 }}><img src={LOGO} width={44} height={44} />Tourattic</div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Hepta Slab", data: slab, weight: 300 }, { name: "Figtree", data: sans, weight: 600 }] }
  );
  const png = Buffer.from(await image.arrayBuffer());
  // Chats skip big pictures: a JPEG of a photo is a few times smaller than a PNG.
  try {
    return { bytes: await toJpeg(png, 1200), type: "image/jpeg" };
  } catch {
    return { bytes: png, type: "image/png" };
  }
}
