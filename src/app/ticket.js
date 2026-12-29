"use client";
// The ticket, the small ticket, and everything for sharing a trip.
import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { Check, Copy, Image as ImageIcon, Lock, MessageCircle, QrCode, Share2 } from "lucide-react";
import { Layer, api, fit, useToast } from "./ui";
import { useCoverUpload } from "./hooks/uploads";
import { dateRange, tripLength } from "./utils/tripLogic";
import { LOOKS } from "./utils/looks";

const lookOf = (t) => LOOKS[t.look] || LOOKS.hills;
export const lookStyle = (t) => ({ "--page": lookOf(t).page, "--deep": lookOf(t).deep });
// t.photo: a picture that is still on this phone. Otherwise the cover comes from the server.
const pictureOf = (t) => (t.look === "photo" ? t.photo || `/api/t/${t.code}/cover` : `/art/ticket-${t.look || "hills"}.svg`);

// A photo the browser cannot show (some iPhone files) falls back to the hills.
export const Picture = ({ trip }) => <img src={pictureOf(trip)} alt="" onError={(e) => { if (!e.target.src.endsWith("ticket-hills.svg")) e.target.src = "/art/ticket-hills.svg"; }} />;

const Qr = ({ url }) => {
  const svg = useMemo(() => renderSVG(url, { border: 0 }), [url]);
  return <div className="qr" role="img" aria-label="QR code with the trip link" dangerouslySetInnerHTML={{ __html: svg }} />;
};
const Tear = () => <div className="tear" aria-hidden="true"><i className="hole" /><i className="hole" /></div>;
const Fact = ({ a, b }) => <div><dt>{a}</dt><dd>{b}</dd></div>;

// The picture decides the order: a wide picture first, the sea puts the name first, a tall one carries the name.
export function Ticket({ trip }) {
  const order = lookOf(trip).order;
  const name = <h2 className="name" style={fit(trip.name)}>{trip.name}</h2>;
  const picture = <div className="pic"><Picture trip={trip} />{order === "tall" && name}</div>;
  return (
    <div className={`ticket ${order}`} style={lookStyle(trip)}>
      {order === "tall" ? picture : order === "name first" ? <>{name}{picture}</> : <>{picture}{name}</>}
      <Tear />
      <dl className="facts">
        {trip.startsOn && <><Fact a="Days" b={dateRange(trip.startsOn, trip.endsOn)} /><Fact a="How long" b={tripLength(trip.startsOn, trip.endsOn)} /></>}
        <Fact a="From" b={trip.from || "You"} /><Fact a="For" b="All friends" />
      </dl>
      <Tear />
      <div className="code">
        {trip.inviteUrl ? <Qr url={trip.inviteUrl} /> : <div className="qr empty"><QrCode aria-hidden="true" /></div>}
        <div><p className="strong">{trip.inviteUrl ? "Scan to join" : "Your link"}</p><p className="small muted">{trip.inviteUrl ? "Point a phone camera here." : "It comes here next."}</p>{trip.inviteUrl && <p className="serial num">Tourattic · No. {trip.inviteUrl.split("/").pop().slice(0, 6).toUpperCase()}</p>}</div>
      </div>
    </div>
  );
}

export function TinyTicket({ trip }) {
  const days = dateRange(trip.startsOn, trip.endsOn, "short");
  return (
    <div className="tiny">
      <div className="pic">{trip.look ? <Picture trip={trip} /> : <ImageIcon size={28} aria-hidden="true" />}</div>
      <div className="words">
        {trip.name ? <p className="slab" style={fit(trip.name)}>{trip.name}</p> : <u />}
        {days ? <p className="strong">{days}</p> : <u />}
        <p className="muted cut">From {trip.from || "you"}</p>
      </div>
      <div className="end"><i className="hole" /><i className="hole" />{trip.inviteUrl ? <Qr url={trip.inviteUrl} /> : trip.locked ? <Lock aria-hidden="true" /> : <QrCode aria-hidden="true" />}</div>
    </div>
  );
}

// Pick the ticket picture: their own photo or a ready one.
export function Looks({ trip, onPick }) {
  const tile = (look, label) => (
    <button type="button" className="look-tile" aria-pressed={trip.look === look} onClick={() => onPick({ look })}>
      <img src={`/art/ticket-${look}.svg`} alt="" /><span className="count">{label}</span>
    </button>
  );
  return (
    <div className="looks">
      <label className="look-tile" aria-pressed={trip.look === "photo"} style={{ cursor: "pointer" }}>
        <input type="file" accept="image/*" className="sr" onChange={(e) => { const file = e.target.files[0]; if (file) onPick({ look: "photo", file, photo: URL.createObjectURL(file) }); }} />
        {trip.look === "photo" ? <><Picture trip={trip} /><span className="count">My own photo</span></> : <span className="own"><ImageIcon size={28} aria-hidden="true" />My own photo</span>}
      </label>
      {tile("hills", "Hills")}{tile("sea", "Sea")}{tile("city", "City")}
    </div>
  );
}

// Sends the maker's own photo to the trip's Drive folder and puts it on the ticket. Draws nothing.
export function CoverUpload({ code, file, onDone }) {
  const [item, send] = useCoverUpload(code);
  const status = item?.status;
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api(`/api/t/${code}/join`, { method: "POST", body: { google: true } }).then(() => send(file), (err) => onDone(err.message));
  }, []);
  useEffect(() => {
    if (status === "done") onDone(null);
    if (status === "error") onDone(item.error || "The photo could not be sent.");
  }, [status]);
  return null;
}

export function ShareTrip({ trip, onClose, children }) {
  const [toast, say] = useToast();
  const [copied, setCopied] = useState(false);
  const ready = Boolean(trip.inviteUrl); // a new trip shows its ticket first, and its link a moment later
  const text = `Add your photos and videos from "${trip.name}" here: ${trip.inviteUrl}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(trip.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt("Copy this link:", trip.inviteUrl); // plain-http phone testing has no clipboard
    }
  }
  async function other() {
    if (!navigator.share) return copy();
    await navigator.share({ title: trip.name, text: `Add your photos and videos from "${trip.name}" here:`, url: trip.inviteUrl }).catch((err) => err.name !== "AbortError" && say("Could not open the other apps. Use Copy link."));
  }
  return (
    <Layer kind="page-layer wide look" label="Share trip" onClose={onClose} style={lookStyle(trip)}>
      <div>
        <div className="share">
          <div className="top"><button className="btn n low" onClick={onClose}><Check size={22} aria-hidden="true" />Done</button><h2 className="slab">Share trip</h2></div>
          <div className="place"><Ticket trip={trip} /></div>
          <div className="words"><h2>Send this to your friends</h2><p>They open it, join, and add photos and videos.</p></div>
          <div className="low-part">
            <button className="btn w wide" data-focus={ready || undefined} disabled={!ready} onClick={copy}>{copied ? <Check size={22} aria-hidden="true" /> : <Copy size={22} aria-hidden="true" />}<span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span></button>
            <div className="two">
              <a className="btn n" aria-disabled={!ready} href={ready ? `https://wa.me/?text=${encodeURIComponent(text)}` : undefined} target="_blank" rel="noopener noreferrer"><MessageCircle size={22} aria-hidden="true" />WhatsApp</a>
              <button className="btn n" disabled={!ready} onClick={other}><Share2 size={22} aria-hidden="true" />Other apps</button>
            </div>
            <button className="btn n wide only-wide" onClick={onClose}><Check size={22} aria-hidden="true" />Done</button>
          </div>
        </div>
      </div>
      {children}
      {toast}
    </Layer>
  );
}
