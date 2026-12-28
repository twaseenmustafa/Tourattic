"use client";
// Sending in view: a small pill on every page while files are on their way, and the page behind it with every detail.
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Check, ChevronLeft, ChevronRight, Clock, Image as ImageIcon, Play, Plus, RotateCcw } from "lucide-react";
import { Empty, Layer, formatBytes, howMany, useLayer } from "./ui";
import { clearSent, retryFailed, sendFiles, useUploads } from "./hooks/uploads";
import { queueStats } from "./utils/uploadQueue";
import { isApplePhone } from "./utils/device";

// The phone's own window to pick files. Safari turns every photo into HEIC when the list names HEIC, and other browsers hide HEIC when it does not.
export function FileInput({ box, trip }) {
  const heic = isApplePhone() || /^((?!Chrom).)*Safari/.test(navigator.userAgent) ? "" : ",.heic,.heif,.dng";
  const add = (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (files.length) sendFiles(files, trip);
  };
  return <input ref={box} type="file" multiple accept={`image/*,video/*${heic}`} hidden onChange={add} />;
}

export const showSending = () => dispatchEvent(new Event("show-sending"));

const Ring = ({ part, r = 100, line = 10 }) => {
  const around = 2 * Math.PI * r, box = (r + line) * 2;
  return <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true">{[0, part].map((p, i) => <circle key={i} cx={box / 2} cy={box / 2} r={r} {...(i && { strokeDasharray: around, strokeDashoffset: around * (1 - p) })} />)}</svg>;
};
const toGo = (s) => howMany(s.photosLeft, s.videosLeft);

export default function Uploads() {
  const { items, stats, busy } = useUploads();
  const [layer, open, close, leave] = useLayer();
  const path = usePathname();
  const here = items.find((i) => path === `/t/${i.code}`) || items.find((i) => i.status !== "done") || items[0];
  const code = here?.code;
  useEffect(() => {
    const show = () => open({ code });
    addEventListener("show-sending", show);
    return () => removeEventListener("show-sending", show);
  }, [open, code]);
  // All sent: the pill says so for a moment, then it goes.
  const finished = items.length > 0 && !busy && !stats.failed;
  useEffect(() => {
    if (!finished || layer) return;
    const t = setTimeout(clearSent, 5000);
    return () => clearTimeout(t);
  }, [finished, layer]);
  if (!items.length) return null;

  const offline = busy && stats.paused > 0;
  const words = offline ? `No internet. ${toGo(stats)} to go` : busy ? `Sending ${stats.done} of ${stats.count}` : stats.failed ? `${stats.failed} not sent` : "All sent";
  return (
    <>
      <button className="going" onClick={() => open({ code })} aria-label={`${words}. Show more`}>
        <span className="ring">
          {busy ? <Ring part={stats.fraction} r={11} line={3} /> : stats.failed ? <AlertCircle size={26} color="var(--danger)" aria-hidden="true" /> : <Check size={26} aria-hidden="true" />}
        </span>
        <span className="num">{words}</span>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
      {layer && <Sending items={items.filter((i) => i.code === layer.code)} here={path === `/t/${layer.code}`} onClose={close} onLeave={leave} />}
    </>
  );
}

// Small pictures of what is on its way. The converter makes them, so this page never opens a big photo itself.
const Thumb = ({ item }) => {
  const ok = item.status === "done";
  return <div className={ok ? "ok" : ""}>{item.look ? <img src={item.look} alt="" /> : <span className="ph">{item.video ? <Play size={24} aria-hidden="true" /> : <ImageIcon size={24} aria-hidden="true" />}</span>}<i>{ok ? <Check size={18} aria-hidden="true" /> : item.status === "error" ? <AlertCircle size={18} aria-hidden="true" color="var(--danger)" /> : <Clock size={18} aria-hidden="true" />}</i></div>;
};

function Sending({ items, here, onClose, onLeave }) {
  const [box, setBox] = useState(null);
  const router = useRouter();
  const empty = !items.length;
  useEffect(() => { if (empty) onClose(); }, [empty]);
  if (empty) return null;

  const trip = items[0].trip, { maker } = trip;
  const stats = queueStats(items);
  const bad = items.filter((i) => i.status === "error");
  const busy = items.some((i) => i.status !== "done" && i.status !== "error");
  const full = bad.find((i) => /Drive is full/.test(i.error));
  const closed = bad.find((i) => /Uploads are closed/.test(i.error));
  const toTrip = () => { if (here) return onClose(); onLeave(); router.replace(`/t/${items[0].code}`); };
  const see = (kind = "") => <button className={`btn wide ${kind}`} onClick={toTrip}><ArrowRight size={22} aria-hidden="true" />{here ? "Back to the album" : "See the album"}</button>;
  const again = <button className="btn wide" onClick={retryFailed}><RotateCcw size={22} aria-hidden="true" />Try again</button>;
  const drop = <button className="btn q wide" onClick={() => { onClose(); clearSent({ failed: true }); }}>Do not send {bad.length === 1 ? "it" : "them"}</button>;
  const more = <button className="btn s wide" onClick={() => box.click()}><Plus size={22} aria-hidden="true" />Add more</button>;
  const near = items.findIndex((i) => i.status !== "done");

  let body, buttons;
  if (busy && stats.paused) {
    body = <Empty who="mountain" title="No internet" text="It starts again by itself."><div style={{ width: "min(342px, 100%)" }}><div className="meter"><i style={{ width: `${stats.fraction * 100}%` }} /></div><p className="num" style={{ marginTop: 12 }}>{stats.done} of {stats.count} are safe</p></div></Empty>;
    buttons = see("s");
  } else if (busy) {
    body = (
      <div className="mid">
        <div className="ring" role="progressbar" aria-valuenow={Math.round(stats.fraction * 100)} aria-label="Sending photos and videos">
          <Ring part={stats.fraction} />
          <div><span className="slab num">{stats.done}</span><span className="muted num">of {stats.count} sent</span></div>
        </div>
        <div className="words"><h2 className="num" style={{ fontSize: 30 }}>{toGo(stats)} to go</h2><p className="muted">You can look around. Only keep Tourattic open.</p></div>
        <div className="sent">{items.slice(Math.max(0, Math.min(near - 3, items.length - 8)), Math.max(8, near + 5)).map((i) => <Thumb key={i.id} item={i} />)}</div>
      </div>
    );
    buttons = <>{see()}{more}</>;
  } else if (full) {
    body = <Empty who="mountain" title={trip.isOwner ? "Your Drive is full" : `${maker}’s Drive is full`} text={trip.isOwner ? "Everything is still on your phone. Make space in Google Drive." : `Everything is still on your phone. Ask ${maker} to make space.`} />;
    buttons = <>{again}{drop}</>;
  } else if (closed) {
    body = <Empty who="cloud" title="Adding is off" text={trip.isOwner ? "Turn on “Friends can add” in Options." : `${maker} closed this album. You can still look and save.`} />;
    buttons = <>{see()}{drop}</>;
  } else if (bad.length) {
    body = <Empty who="mountain" title={`${bad.length} not sent`} text={bad.length === 1 ? "It is still on your phone." : "They are still on your phone."}><ul className="small" style={{ maxWidth: 342 }}>{bad.slice(0, 4).map((i) => <li key={i.id}><span className="strong">{i.name}</span>: {i.error}</li>)}</ul></Empty>;
    buttons = <>{again}{drop}</>;
  } else {
    const videos = items.filter((i) => i.video).length;
    body = <Empty who="sun" title={`${items.length > 1 ? "All " : ""}${howMany(items.length - videos, videos)} sent`} text={stats.saved > 1e6 ? `You saved ${formatBytes(stats.saved)} of mobile data.` : null} />;
    buttons = <>{see()}{more}</>;
  }
  return (
    <Layer kind="page-layer" label="Sending" onClose={onClose}>
      <div>
        <div className="top"><button className="btn s low" data-focus onClick={onClose}><ChevronLeft size={22} aria-hidden="true" />Back</button><span className="slab cut">{trip.name}</span></div>
        {body}
        <div className="low-part">{buttons}</div>
      </div>
      <FileInput box={setBox} trip={trip} />
    </Layer>
  );
}
