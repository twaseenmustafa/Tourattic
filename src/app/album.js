"use client";
// Photos by day, the big photo, and the story of a day. Used by the trip page and by Photos.
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { captions, measureImage, pickHighlights } from "./utils/highlights";
import { coloursOf, tonesOf } from "./utils/colours";
import { flushSync } from "react-dom";
import Link from "next/link";
import { ArrowRight, Check, ChevronLeft, ChevronRight, ChevronUp, Clock, Pause, Download, Image as ImageIcon, Link2, Minus, Play, Plus, Share2, Trash2, X } from "lucide-react";
import { timeKnown } from "./utils/tripLogic";
import { useZoom } from "./zoom";
import { isApplePhone, savesByShare } from "./utils/device";
import { download, getFile, loaded, picture, setRank, shareFiles } from "./utils/saveFile";
import { film, plainFilm } from "./utils/zipDownload";
import { Ask, Layer, Person, api, colourOf, firstLetter, fit, formatBytes, glide, isVideo, countOf, longDay, shortDay, useLayer, useToast, weekday } from "./ui";

const shape = (m) => (m.width && m.height ? m.width / m.height : 1);
// Can this browser show the file itself? Only Apple's can open HEIC, and nobody's opens a raw photo.
const opens = (m) => /^image\/(jpeg|png|webp|gif|avif)$/.test(m.mime) || (/^image\/hei[cf]$/.test(m.mime) && isApplePhone());
const url = (m, v) => `/api/t/${m.code}/media/${m.id}${v ? `?v=${v}` : ""}`;
// The picture of a photo that the page shows already, so something sharp stands there at once.
const shownNow = (m) => { const img = document.querySelector(`.tile[data-id="${m.id}"] img`); return (img?.naturalWidth && img.currentSrc) || small(m); };
const small = (m) => m.look || url(m, "thumb"); // m.look: the small picture this phone made when it sent the photo

/* ---------- small photos ---------- */

// The photo in the middle of the page stays there while the photos around it change size.
const middle = () => document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find((e) => e.dataset.id);
export function keepPlace(update, el = middle()) {
  flushSync(update);
  el?.scrollIntoView({ block: "center" });
}

/** Photos that come in above keep what is on the screen in its place. Safari cannot do that by itself. */
export function useStill(list) {
  const seen = useRef(null);
  useEffect(() => {
    if (CSS.supports("overflow-anchor", "auto")) return;
    const mark = () => { const el = scrollY > 0 && middle(); seen.current = el && { el, top: el.getBoundingClientRect().top }; };
    addEventListener("scroll", mark, { passive: true });
    return () => removeEventListener("scroll", mark);
  }, []);
  useLayoutEffect(() => {
    if (seen.current && seen.current.el.isConnected) scrollBy(0, seen.current.el.getBoundingClientRect().top - seen.current.top);
  }, [list]);
}

const SIZES = ["small", "normal", "big"];
// The album remembers the size. − and ＋ on a computer, two fingers on a phone.
export function usePhotoSize() {
  const [size, setSize] = useState("normal");
  useEffect(() => {
    const was = localStorage.getItem("tv-size");
    if (SIZES.includes(was)) setSize(was);
  }, []);
  const step = (n) => {
    const next = SIZES[SIZES.indexOf(size) + n];
    if (!next) return;
    localStorage.setItem("tv-size", next);
    const el = middle();
    glide(() => setSize(next), { from: el?.firstElementChild, to: () => (el?.scrollIntoView({ block: "center" }), el?.firstElementChild) });
  };
  const fingers = useRef(0);
  const apart = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  const pinch = {
    onTouchStart: (e) => (fingers.current = e.touches.length === 2 ? apart(e) : 0),
    onTouchMove: (e) => {
      if (e.touches.length !== 2 || !fingers.current) return;
      const ratio = apart(e) / fingers.current;
      if (ratio < 1.3 && ratio > 0.75) return;
      fingers.current = 0; // one step for each pinch
      step(ratio > 1 ? 1 : -1);
    },
  };
  const Zoom = (
    <div className="zoom" role="group" aria-label="Size">
      <button aria-label="Smaller" disabled={size === "small"} onClick={() => step(-1)}><Minus size={22} aria-hidden="true" /></button>
      <button aria-label="Bigger" disabled={size === "big"} onClick={() => step(1)}><Plus size={22} aria-hidden="true" /></button>
    </div>
  );
  return [size, pinch, Zoom];
}

// memo: an album can hold thousands of photos, and a tap changes only one of them.
// quiet: photos are being sent, so the small picture this phone has is enough and the internet stays free.
// onTap opens the photo or picks it: the page knows which. So starting to pick does not touch every photo.
const Tile = memo(function Tile({ m, lead, size, who, picked, quiet, onTap, onHold }) {
  // No small picture yet: a new video, or a photo no browser opens. Google makes one within a minute, so look again a few times.
  const [broken, setBroken] = useState(false);
  const looks = useRef(0);
  useEffect(() => {
    if (!broken || ++looks.current > 4) return;
    const t = setTimeout(() => setBroken(false), 12_000);
    return () => clearTimeout(t);
  }, [broken]);
  const timer = useRef(null);
  const held = useRef(false);
  const r = shape(m);
  const wide = (px) => Math.round(Math.min(1, r) * px);
  const sizes = size === "big" ? "(min-width: 700px) 80vw, 100vw" : size === "small" ? `${Math.round(r * 110)}px` : `(min-width: 700px) ${lead ? "45vw" : `${Math.round(r * 240)}px`}, ${Math.round(r * 140)}px`;
  const hold = (e) => {
    held.current = false;
    if (e.pointerType === "mouse" || !onHold || m.coming) return;
    timer.current = setTimeout(() => {
      held.current = true;
      navigator.vibrate?.(20);
      onHold(m.id);
    }, 500);
  };
  const cancel = () => clearTimeout(timer.current);
  return (
    <button className={`tile ${m.coming ? "coming" : ""}`} data-id={m.id} style={{ "--r": r, ...(m.look && { backgroundImage: `url("${m.look}")` }) }} aria-pressed={picked} aria-label={`${isVideo(m) ? "Video" : "Photo"}${m.coming ? " on its way" : ""}${who ? ` by ${who}` : ""}, ${longDay(m.takenAt)}`}
      onPointerDown={hold} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => (held.current ? (held.current = false) : onTap(m, e.currentTarget))}>
      {broken || m.coming || (quiet && m.look) ? !m.look && (
        <span className="ph">{isVideo(m) ? <Play size={28} aria-hidden="true" /> : <ImageIcon size={28} aria-hidden="true" />}</span>
      ) : (
        <img src={url(m, "thumb")} srcSet={`${url(m, "thumb")} ${wide(400)}w, ${url(m, "mid")} ${wide(900)}w`} sizes={sizes} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} />
      )}
      {isVideo(m) && (m.look || (!broken && !m.coming)) && <span className="play"><Play size={16} fill="currentColor" aria-hidden="true" /></span>}
      {m.coming && <span className="wait"><Clock size={16} aria-hidden="true" /></span>}
      {picked && <span className="tick"><Check size={20} aria-hidden="true" /></span>}
    </button>
  );
});

// One day: its name on the left (above on a phone) and the photos. The first three make a big group on a computer.
export const DayPart = memo(function DayPart({ title, text, list, size, picks, names, quiet, onTap, onHold }) {
  const later = useDeferredValue(size); // the photos move at once; a sharper file can follow
  const tile = (m, lead) => <Tile key={m.key || m.id} m={m} lead={lead} size={later} who={names?.[m.memberId]} picked={picks?.has(m.id) || undefined} quiet={quiet} onTap={onTap} onHold={onHold} />;
  const group = list.length > 2 ? 3 : 0;
  return (
    <section className="day-part" aria-label={title || "Photos and videos"}>
      {title && <div className="day-title"><h2>{title}</h2>{text && <p>{text}</p>}<p className="only-wide">{countOf(list)}</p></div>}
      <div className={`photos ${size}`}>
        {group > 0 && <div className="mosaic">{list.slice(0, group).map((m) => tile(m, true))}</div>}
        {list.slice(group).map((m) => tile(m))}
      </div>
    </section>
  );
});

/* ---------- friends ---------- */

// A round letter for each friend. Pointing at one opens it into a name; a tap shows only their photos.
export function Friends({ members, picked, onPick }) {
  const [all, setAll] = useState(false);
  const people = members.map((m, i) => ({ ...m, i }));
  let shown = people;
  if (!all && people.length > 5) {
    shown = people.slice(0, 4);
    const far = people.slice(4).find((m) => m.id === picked);
    if (far) shown[3] = far;
  }
  const cells = shown.map((m) => (
    <button key={m.id} className="friend" aria-pressed={picked === m.id} aria-label={picked === m.id ? `Only ${m.name}. Show everyone` : `Show only ${m.name}`} onClick={() => onPick(picked === m.id ? null : m.id)}>
      <span style={{ "--tint": colourOf(m.i) }}><b>{firstLetter(m.name)}</b><em><span>{m.name}{picked === m.id && <X size={18} aria-hidden="true" />}</span></em></span>
    </button>
  ));
  if (people.length > 5) {
    cells.push(
      <button key="more" className="friend more" aria-expanded={all} aria-label={all ? "Show fewer friends" : `Show ${people.length - 4} more friends`} onClick={() => setAll(!all)}>
        <span>{all ? <ChevronUp size={22} aria-hidden="true" /> : `+${people.length - 4}`}</span>
      </button>
    );
  }
  return <div className="friends" role="group" aria-label="Show only one friend">{cells}</div>;
}

/* ---------- the big photo ---------- */

// Opens a layer, and lets a photo grow out of its small picture and go back into it.
export function usePhotoLayer() {
  const [layer, open, close] = useLayer();
  const seen = useRef(null); // the photo on screen now
  const small = useCallback(() => {
    const el = document.querySelector(`.tile[data-id="${seen.current}"]`);
    if (!el) return null;
    const box = el.getBoundingClientRect();
    if (box.top < 0 || box.bottom > innerHeight) el.scrollIntoView({ block: "center" });
    return el.firstElementChild || el;
  }, []);
  const openPhoto = useCallback((m, el) => glide(() => open({ kind: "photo", id: m.id, leave: (hide) => glide(hide, { to: small }) }), { from: el.firstElementChild || el }), [open, small]);
  return { layer, open, close, openPhoto, seen };
}

// The photo itself, not a smaller copy. Google's picture of it for a file this browser cannot open. most: a bigger file gets Google's picture too.
const sharp = (m, far, most = Infinity) => (opens(m) && m.bytes <= most ? picture(m, far).then((x) => x.src) : Promise.reject()).catch(() => url(m, "big"));

// A photo: what the page shows already stands there at once, the sharp one comes over it when it is ready to paint.
function Sharp({ m, far, wait: pause = 200, most, alt = "", onReady }) {
  const [src, setSrc] = useState(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let here = true;
    setRank(m, far);
    const wait = setTimeout(() => sharp(m, far, most).then((s) => here && setSrc(s)), far ? pause : 0); // the photo on the screen asks first
    return () => { here = false; clearTimeout(wait); setRank(m, 90); }; // skipped: whatever is on the screen goes before it
  }, [m.id, far, pause]);
  const done = () => { setReady(true); onReady?.(m.id); };
  const show = (e) => { if (src === url(m)) loaded.add(m.id); e.currentTarget.decode().catch(() => {}).then(done); };
  return src && <img key={src} className={ready ? "in" : ""} src={src} alt={alt} draggable={false} onLoad={show} onError={() => (src === url(m, "big") ? done() : setSrc(url(m, "big")))} />;
}

function Shot({ m, now, wait, onFull }) {
  const [before] = useState(() => shownNow(m));
  return (
    <div className="shot" style={{ "--r": shape(m), backgroundImage: `url("${before}")` }}>
      {isVideo(m) ? <Film m={m} now={now} wait={wait} onFull={onFull} /> : <Sharp m={m} far={now ? 0 : 50} wait={wait} alt={`Photo from ${longDay(m.takenAt)}`} />}
    </div>
  );
}
// The film beside the open one gets its first seconds ready, so it plays at once when people come to it.
function Film({ m, now, wait: pause, onFull }) {
  const [src, setSrc] = useState(null);
  const [bad, setBad] = useState(false);
  const box = useRef(null);
  const job = useRef(null);
  const left = useRef(null);
  useEffect(() => {
    let gone = false;
    const wait = setTimeout(() => {
      job.current ||= film(m).catch(() => null);
      job.current.then(async (j) => j?.src || plainFilm(m)).then((at) => !gone && setSrc((old) => old || at)); // never changed under a film that plays
    }, now ? 0 : Math.max(1500, pause)); // the one on the screen goes first
    return () => { gone = true; clearTimeout(wait); };
  }, [m.id, now, pause]);
  useEffect(() => () => { job.current?.then((j) => j?.end()); job.current = null; }, [m.id]);
  // The fast way breaks, or nothing new comes for 8 seconds: the plain way, from the same second on.
  const plain = () => { const v = box.current; left.current = v && { at: v.currentTime, on: !v.paused }; setSrc(url(m)); };
  const arrived = ({ currentTarget: v }) => { const n = v.buffered.length; if (n && v.buffered.end(n - 1) > v.duration - 0.5) onFull(m.id); };
  // Play was pressed before anything had come: the browser forgets that when the film gets its address.
  const early = (e) => { if (e.currentTarget.readyState === 0) left.current ||= { at: 0, on: true }; };
  const back = (e) => {
    const l = left.current;
    left.current = null;
    if (!l) return;
    if (l.at) e.currentTarget.currentTime = l.at;
    if (l.on) e.currentTarget.play().catch(() => {});
  };
  useEffect(() => {
    if (!now || !src || src === url(m)) return;
    let last;
    const look = setInterval(() => {
      const v = box.current;
      const is = v && `${v.readyState} ${v.currentTime} ${v.buffered.length && v.buffered.end(v.buffered.length - 1)}`;
      if (v?.networkState === 2 && v.readyState < 3 && is === last) plain();
      last = is;
    }, 8000);
    return () => clearInterval(look);
  }, [now, src, m.id]);
  if (!now) return null;
  if (bad) return <p className="no-film">This phone cannot play this video here. Save it to watch it.</p>;
  return <video ref={box} src={src || undefined} poster={url(m, "big")} controls playsInline preload="auto" onProgress={arrived} onPlay={early} onLoadedMetadata={back} onError={() => (src === url(m) ? setBad(true) : src && plain())} />;
}

// about(m) → { day, who, i, trip, can }: the words in the details card, and if this person may delete or share it.
export function Viewer({ list, start, seen, about, onClose, onGone }) {
  const [at, setAt] = useState(() => Math.max(0, list.findIndex((m) => m.id === start)));
  const [details, setDetails] = useState(false);
  const [asking, setAsking] = useState(null);
  const [zoomed, setZoomed] = useState(false);
  const [full, setFull] = useState(null); // the film that has arrived to its end
  const [getting, setGetting] = useState(null); // "save" or "share" while the file is on its way
  const held = useRef(null); // a file that came too late for the first tap: { id, file }
  const [byShare, canShare] = useMemo(() => [savesByShare(), Boolean(navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] }))], []);
  const [toast, say] = useToast();
  const track = useRef(null);
  const film = useRef(null);
  const still = useRef(null);
  const pulling = useRef(false); // the person is moving the small photos with a finger
  const i = Math.min(at, list.length - 1);
  const m = list[i];
  const a = about(m);
  const calm = isVideo(m) && full !== m.id ? 60_000 : 200; // until a film is all there, its neighbours leave it the line
  const STEP = 58; // one small photo and its gap
  // Only the photos around this one are on the page, each at its own place, so a very big album swipes as smoothly as a small one.
  const near = (n) => list.slice(Math.max(0, i - n), i + n + 1).map((x, k) => [x, Math.max(0, i - n) + k]);

  // The details come up over the photo while the photo moves out of their way. --p says how far, from 0 to 1:
  // a finger sets it directly, and the styles carry it the rest of the way. Here each photo learns where it goes.
  const frame = useRef(null);
  const place = () => {
    const to = frame.current, top = to.offsetTop, left = to.offsetLeft, high = top === 0 && left === 0 && to.offsetWidth === innerWidth;
    for (const box of track.current.querySelectorAll(".lift")) {
      const shot = box.firstElementChild, w = shot.offsetWidth, h = shot.offsetHeight;
      const k = Math.min(to.offsetWidth / w, to.offsetHeight / h) || 1;
      box.style.setProperty("--k", k);
      box.style.setProperty("--x", `${left + (to.offsetWidth - w * k) / 2 - shot.offsetLeft * k - box.offsetLeft}px`);
      box.style.setProperty("--y", `${top + (high ? 0 : (to.offsetHeight - h * k) / 2) - shot.offsetTop * k - box.offsetTop}px`);
    }
  };
  const lift = (dy, end, speed) => {
    const box = track.current.closest("dialog");
    const p = Math.min(1, Math.max(0, (details ? 1 : 0) - dy / box.querySelector(".details").offsetHeight));
    if (!end) {
      box.classList.add("held");
      return box.style.setProperty("--p", p);
    }
    box.getBoundingClientRect(); // the way starts where the finger let go
    box.classList.remove("held");
    box.style.removeProperty("--p");
    flushSync(() => setDetails(Math.abs(speed) > 0.35 ? speed < 0 : p > (details ? 0.8 : 0.2))); // a fifth of the way says what they want
  };

  const jump = (n, behavior = "instant") => track.current.scrollTo({ left: n * track.current.clientWidth, behavior });
  useLayoutEffect(() => { jump(i); }, []);
  useLayoutEffect(place, [m.id]);
  useEffect(() => { addEventListener("resize", place); return () => removeEventListener("resize", place); }, []);
  useLayoutEffect(() => {
    if (!pulling.current) film.current.scrollTo({ left: i * STEP, behavior: seen.current ? "smooth" : "instant" });
    seen.current = m.id;
  }, [i, m.id]);
  // The two after the neighbours, once people stay here for a moment.
  useEffect(() => {
    if (calm > 200) return;
    const wait = setTimeout(() => { for (const n of [2, -2]) { const x = list[i + n]; if (x && opens(x)) picture(x, 60).catch(() => {}); } }, 400);
    return () => clearTimeout(wait);
  }, [i, calm]);
  useEffect(() => () => { seen.current = null; clearTimeout(still.current); }, []);

  useZoom(track, () => track.current.querySelector(isVideo(m) ? "none" : ".now .shot"), m.id, { onZoom: setZoomed, onPullDown: onClose, onLift: lift, open: details });

  const onSwipe = () => {
    const n = Math.round(track.current.scrollLeft / track.current.clientWidth);
    if (n !== i && list[n]) setAt(n);
  };
  const onPull = () => {
    const n = Math.round(film.current.scrollLeft / STEP);
    if (pulling.current && n !== i && list[n]) { setAt(n); jump(n); }
    // Older iPhones do not say when scrolling ends: no move for a moment is the end too.
    clearTimeout(still.current);
    still.current = setTimeout(letGo, 400);
  };
  const pull = () => (pulling.current = true);
  const letGo = () => {
    if (!pulling.current) return;
    pulling.current = false;
    film.current.scrollTo({ left: i * STEP, behavior: "smooth" });
  };
  const onKey = (e) => {
    const n = i + { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!list[n] || asking || e.target.tagName === "VIDEO") return;
    e.preventDefault();
    jump(n, "smooth");
  };

  async function send(how) {
    try {
      setGetting(how);
      if (how === "save" && !byShare) return await download(m);
      if (held.current?.id !== m.id) held.current = { id: m.id, file: await getFile(m) };
      const r = await shareFiles([held.current.file]);
      if (r === "again") return say(`The ${word} is ready. Tap ${how === "save" ? "Save" : "Share"} once more.`);
      if (r === "no") download(m);
      held.current = null;
    } catch {
      say("It did not arrive. Check the internet and try again.");
    } finally {
      setGetting(null);
    }
  }
  async function publicLink() {
    const { url: link } = await api(url(m), { method: "POST" });
    setAsking(null);
    try {
      await navigator.clipboard.writeText(link);
      say("Public link copied");
    } catch {
      prompt("Copy this public link:", link); // plain-http phone testing has no clipboard
    }
  }
  async function remove() {
    await api(url(m), { method: "DELETE" });
    setAsking(null);
    if (list.length === 1) onClose();
    onGone(m.id);
    say(`${word === "video" ? "Video" : "Photo"} deleted`);
  }

  const taken = new Date(m.takenAt);
  const hour = taken.getUTCHours();
  const when = `${hour % 12 || 12}:${String(taken.getUTCMinutes()).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  const word = isVideo(m) ? "video" : "photo";
  return (
    <Layer kind={`viewer ${details ? "open" : ""} ${zoomed ? "zoomed" : ""}`} label={`${i + 1} of ${list.length}`} onClose={onClose} onKeyDown={onKey}>
      <button className="btn n low back" data-focus onClick={onClose}><ChevronLeft size={22} aria-hidden="true" />Back</button>
      <div className="track" ref={track} onScroll={onSwipe} onPointerDown={letGo}>
        <div style={{ width: `${list.length * 100}%` }}>
          {near(1).map(([x, n]) => <div key={x.id} className={`slide ${n === i ? "now" : ""}`} style={{ left: `${(n * 100) / list.length}%`, width: `${100 / list.length}%` }} inert={n !== i}><div className="lift"><Shot m={x} now={n === i} wait={calm} onFull={setFull} /></div></div>)}
        </div>
      </div>
      <div className="film" ref={film} onScroll={onPull} onScrollEnd={letGo} onPointerDown={pull} onWheel={pull}>
        <div style={{ width: list.length * STEP - 6 }}>
          {near(16).map(([x, n]) => <button key={x.id} style={{ left: n * STEP }} tabIndex={n === i ? 0 : -1} aria-label={`Number ${n + 1}`} aria-current={n === i || undefined} onClick={() => { pulling.current = false; jump(n); }}><img src={small(x)} alt="" onError={(e) => (e.target.style.visibility = "hidden")} /></button>)}
        </div>
      </div>
      <i className="frame" ref={frame} />
      <div className="details" inert={!details}>
        <div><h2>{weekday(m.takenAt)}</h2><p>{longDay(m.takenAt)}{timeKnown(m.takenAt) && `, ${when}`}</p></div>
        <dl className="facts-card">
          {a.who && <div><dt>By</dt><dd><Person name={a.who} i={a.i} size={32} />{a.who}</dd></div>}
          <div><dt>Trip</dt><dd>{a.trip}{a.day && `, ${a.day}`}</dd></div>
          <div><dt>Size</dt><dd className="num">{formatBytes(m.bytes)}{m.width && m.height ? ` · ${m.width} × ${m.height}` : ""}</dd></div>
          <div><dt>File</dt><dd className="file"><span className="cut">{m.name.slice(0, -8)}</span><span>{m.name.slice(-8)}</span></dd></div>
        </dl>
      </div>
      <button className="btn n low info-btn" aria-expanded={details} onClick={() => setDetails(!details)}><ChevronUp size={22} aria-hidden="true" />Details</button>
      <div className="actions">
        <button disabled={getting} onClick={() => send("save")}><Download size={26} aria-hidden="true" />{getting === "save" ? "Getting…" : "Save"}</button>
        {canShare && <button disabled={getting} onClick={() => send("share")}><Share2 size={26} aria-hidden="true" />{getting === "share" ? "Getting…" : "Share"}</button>}
        {a.can && <button aria-label="Public link" onClick={() => setAsking("link")}><Link2 size={26} aria-hidden="true" />Link</button>}
        {a.can && <button onClick={() => setAsking("delete")}><Trash2 size={26} aria-hidden="true" />Delete</button>}
      </div>
      {asking === "link" && <Ask title="Public link?" text={`Anyone with the link can see this ${word}.`} yes="Create link" no="Cancel" onYes={publicLink} onClose={() => setAsking(null)} />}
      {asking === "delete" && <Ask danger title={`Delete this ${word}?`} text="It is deleted for everyone." yes={`Delete ${word}`} no={`Keep ${word}`} onYes={remove} onClose={() => setAsking(null)} />}
      {toast}
    </Layer>
  );
}

/* ---------- a story for every day ---------- */

const pictures = (day) => { const only = day.list.filter((m) => !isVideo(m)), sure = only.filter((m) => timeKnown(m.takenAt)); return sure.length > 2 ? sure : only.length ? only : day.list; };

// One day: its photo, its name, and below them the five colours of that photo.
export function DayCard({ title, text, photo, onColours, ...rest }) {
  const [colours, setColours] = useState([]);
  const [broken, setBroken] = useState(0); // Google makes the small picture of a new photo within a minute: look again a few times, like a Tile
  useEffect(() => {
    if (!broken || broken > 4) return;
    const t = setTimeout(() => setBroken((n) => -n), 12_000);
    return () => clearTimeout(t);
  }, [broken]);
  const Tag = rest.onClick ? "button" : "div";
  const read = (img) => { const c = coloursOf(img); if (c.length) { setColours(c); onColours?.(c); } };
  // A picture that was there before React sends no load event.
  const first = useCallback((img) => img?.complete && img.naturalWidth && read(img), []);
  return (
    <Tag className="day" {...rest}>
      <span className="day-pic">{broken <= 0 && <img key={photo} ref={first} src={photo} alt="" onLoad={(e) => read(e.target)} onError={() => setBroken((n) => 1 - n)} />}</span>
      <span className="day-name"><span className="slab">{title}</span><span>{text}</span></span>
      <span className="strip" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <i key={i} style={{ background: colours[i % colours.length] }} />)}</span>
    </Tag>
  );
}
export function DayCards({ days, onOpen, onTones }) {
  return (
    <div className="days" role="group" aria-label="Stories">
      {days.map((d, i) => {
        const all = pictures(d), n = /^Day /.test(d.title);
        return <DayCard key={d.key} title={n ? d.title : shortDay(d.key)} text={n ? shortDay(d.key) : weekday(d.key)} photo={small(all[all.length >> 1])} onColours={i ? undefined : (c) => onTones(tonesOf(c))} aria-label={`Story of ${d.title || longDay(d.key)}`} onClick={() => onOpen(i)} />;
      })}
    </div>
  );
}

// The day's photos follow each other slowly. A tap on the photo shows the next one at once.
// How good each photo looks, read from the small copies the album has already loaded (no extra downloads).
const looks = new Map();
function measureLoaded(list, until) {
  const ids = new Set(list.map((m) => m.id));
  for (const img of document.querySelectorAll(".tile[data-id] img")) {
    if (performance.now() > until) return; // a story opens at once, also on a day with hundreds of photos
    const id = img.closest("[data-id]").dataset.id;
    if (ids.has(id) && !looks.get(id) && img.complete && img.naturalWidth) looks.set(id, measureImage(img));
  }
}

// The best few photos of a day, each with a short line. A photo not measured yet still counts, with a middle score.
function highlightsOf(day, days) {
  measureLoaded(pictures(day), performance.now() + 60);
  const items = pictures(day).map((m) => ({ id: m.id, takenAt: m.takenAt, memberId: m.memberId, m: looks.get(m.id) || null, photo: m }));
  const picked = pickHighlights(items, 8);
  // The trip's first story opens with a hello, its last one ends with a goodbye.
  const ends = { firstId: day === days[0] ? picked[0]?.id : null, lastId: day === days.at(-1) ? picked.at(-1)?.id : null };
  const lines = captions(picked, ends);
  return picked.map((it, i) => ({ m: it.photo, line: lines[i] }));
}
const clock = (m) => new Date(m.takenAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

const MOST = 4e6; // a story shows files up to this size themselves, bigger ones as Google's picture
function Leaf({ m, now, onReady }) {
  const [before] = useState(() => shownNow(m));
  return <div className={`leaf ${now ? "now" : ""}`} style={{ backgroundImage: `url("${before}")` }}><Sharp m={m} far={now ? 0 : 50} most={MOST} onReady={onReady} /></div>;
}

// Like a phone story: 5 seconds a photo, a bar for each. Tap right for next, left for back, hold to pause, pull down to close.
export function Story({ days, start, names = {}, onClose }) {
  const [[d, p], setAt] = useState([start, 0]);
  const [held, setHeld] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [ready, setReady] = useState(() => new Set());
  const press = useRef(null);
  const kept = useRef({}).current;
  const of = (n) => (kept[n] ||= highlightsOf(days[n], days));
  const day = days[d];
  const all = of(d);
  const now = all[p];
  // The place n steps from here, also over the edge of a day. null: before the first photo or after the last.
  const step = (n) => {
    let [e, q] = [d, p + n];
    while (q < 0) { if (!days[--e]) return null; q += of(e).length; }
    while (q >= of(e).length) { q -= of(e).length; if (!days[++e]) return null; }
    return [e, q];
  };
  const go = (n) => { const to = step(n); if (to) setAt(to); else if (n > 0) onClose(); };
  const photo = (at) => at && of(at[0])[at[1]].m;
  const onReady = useCallback((id) => setReady((old) => (old.has(id) ? old : new Set(old).add(id))), []);
  // The small pictures of this day and the days beside it come first, so also very fast taps never show an empty screen.
  useEffect(() => { for (const n of [d, d + 1, d - 1]) if (days[n]) for (const x of of(n)) new Image().src = shownNow(x.m); }, [d]);
  // This photo and its neighbours are on the page, ready to show. The two after them are already on their way.
  const near = [photo(step(-1)), now.m, photo(step(1))].filter(Boolean);
  useEffect(() => {
    const wait = setTimeout(() => { for (const n of [2, 3]) { const m = photo(step(n)); if (m) sharp(m, 60, MOST).then((src) => { new Image().src = src; }); } }, 400);
    return () => clearTimeout(wait);
  }, [d, p]);
  const down = (e) => { press.current = { x: e.clientX, y: e.clientY, t: setTimeout(() => setHeld(true), 300) }; };
  const up = (e) => {
    const s = press.current;
    if (!s) return;
    clearTimeout(s.t);
    press.current = null;
    if (held) return setHeld(false);
    if (e.clientY - s.y > 90) return onClose();
    go(e.clientX < innerWidth / 3 ? -1 : 1);
  };
  const keys = (e) => {
    if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else if (e.key === " " && e.target === e.currentTarget) { e.preventDefault(); setStopped(!stopped); }
  };
  const running = ready.has(now.m.id) && !held && !stopped;
  const by = names[now.m.memberId];
  return (
    <Layer kind="story" label={`Story of ${day.title || longDay(day.key)}`} onClose={onClose}>
      {near.map((m) => <Leaf key={m.id} m={m} now={m === now.m} onReady={onReady} />)}
      <div className={held ? "held" : ""} tabIndex={-1} onKeyDown={keys} onPointerDown={(e) => e.target === e.currentTarget && down(e)} onPointerUp={up} onPointerCancel={() => { clearTimeout(press.current?.t); press.current = null; setHeld(false); }} onContextMenu={(e) => e.preventDefault()}>
        <div className="story-top">
          <div className="bars" aria-hidden="true">
            {all.map((x, n) => <i key={x.m.id} className={n < p ? "on" : ""}>{n === p && <b key={`${d}-${p}`} style={{ animationPlayState: running ? "running" : "paused" }} onAnimationEnd={() => go(1)} />}</i>)}
          </div>
          <div className="row">
            <div className="grow"><p className="strong cut">{day.title || weekday(day.key)}</p><p className="small cut">{shortDay(now.m.takenAt)}{timeKnown(now.m.takenAt) && ` · ${clock(now.m)}`}{by ? ` · by ${by}` : ""}</p></div>
            <button className="round" aria-label={stopped ? "Play" : "Pause"} onClick={() => setStopped(!stopped)}>{stopped ? <Play size={22} aria-hidden="true" /> : <Pause size={22} aria-hidden="true" />}</button>
            <button className="round" data-focus aria-label="Close" onClick={onClose}><X size={24} aria-hidden="true" /></button>
          </div>
        </div>
        <p key={now.m.id} className="story-line">{now.line}</p>
        <button className="sr" onClick={() => go(-1)}>Before this</button>
        <button className="sr" onClick={() => go(1)}>Next</button>
        <button className="story-side back" aria-label="Before this" onClick={() => go(-1)}><ChevronLeft size={28} aria-hidden="true" /></button>
        <button className="story-side next" aria-label="Next" onClick={() => go(1)}><ChevronRight size={28} aria-hidden="true" /></button>
      </div>
    </Layer>
  );
}

// "Sometimes the app brings back a trip": on the same days, a year or more later. Once for each trip and year.
export function Memory({ trip, years, onClose }) {
  return (
    <Layer kind="story" label={`Memory: ${trip.name}`} onClose={onClose}>
      <img src={`/api/t/${trip.code}/media/${trip.cover}?v=big`} alt="" />
      <div>
        <button className="btn n low" data-focus onClick={onClose}><X size={22} aria-hidden="true" />Close</button>
        <div className="stack" style={{ gap: 20, width: "100%" }}>
          <div className="memory"><h2 style={{ ...fit(trip.name), fontSize: "min(52px, var(--fit, 99px))" }}>{trip.name}</h2><p className="strong">{years === 1 ? "A year ago" : `${years} years ago`}</p></div>
          <Link className="btn n wide" href={`/t/${trip.code}`} replace><ArrowRight size={22} aria-hidden="true" />See the album</Link>
        </div>
      </div>
    </Layer>
  );
}
