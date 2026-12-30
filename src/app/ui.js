"use client";
// Small shared UI pieces for the Tourattic pages.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { flushSync } from "react-dom";
import { Mountain } from "lucide-react";
import { Crew, WHO } from "./crew/crew";

export function formatBytes(n) {
  if (!n) return "0 MB";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i < 2 ? Math.round(v) : v.toFixed(1)}\u00a0${units[i]}`;
}

// Photo times are kept as "UTC" wall-clock time, see tripLogic.
const inWords = (iso, options) => new Date(iso).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
export const shortDay = (iso) => inWords(iso, { day: "numeric", month: "short" });
export const weekday = (iso) => inWords(iso, { weekday: "long" });
export const longDay = (iso) => inWords(iso, { day: "numeric", month: "long" });
/** Tells the styles how long the longest word of a trip name is, so that the name can shrink to fit. */
export const fit = (name) => ({ "--word": Math.max(...name.split(/[\s-]+/).map((w) => w.length)) });
const some = (n, word) => n > 0 && `${n} ${word}${n === 1 ? "" : "s"}`;
/** "12 photos and 3 videos" */
export const howMany = (photos, videos = 0) => [some(photos, "photo"), some(videos, "video")].filter(Boolean).join(" and ") || "Nothing here yet";
export const isVideo = (m) => m.mime.startsWith("video/");
export const countOf = (list) => { const videos = list.filter(isVideo).length; return howMany(list.length - videos, videos); };

export async function api(url, { method = "GET", body } = {}) {
  let r;
  try {
    const early = method === "GET" && window.early?.[url];
    if (early) delete window.early[url];
    r = await (early || fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body && JSON.stringify(body) }));
  } catch {
    throw new Error("No internet. Try again when you are online.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Something went wrong (${r.status})`), { status: r.status });
  return data;
}

// What a page asked for last time. It shows that at once when people come back, and the fresh answer takes its place.
// at: when it was asked, so an older answer that comes late never wins.
/** Starts asking while the page itself is still arriving. (Safari asks a second time after a preload.) */
export const Early = ({ url }) => <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `(window.early||={})[${JSON.stringify(url)}]=fetch(${JSON.stringify(url)})` }} />;
const kept = new Map();
const asking = new Map();
export function ask(url, fresh) {
  if (!fresh && asking.has(url)) return asking.get(url);
  const at = Date.now();
  const answer = api(url).then((data) => {
    if (!(kept.get(url)?.at > at)) kept.set(url, { data, at });
    return kept.get(url);
  }).finally(() => asking.get(url) === answer && asking.delete(url));
  asking.set(url, answer);
  return answer;
}
export const lastAnswer = (url) => kept.get(url) || { data: null, at: 0 };
/** Asks again when people come back to the tab and when everything is sent. */
export function useAgain(load) {
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", look);
    addEventListener("all-sent", look);
    return () => { document.removeEventListener("visibilitychange", look); removeEventListener("all-sent", look); };
  }, [load]);
}
export function useKept(url) {
  const [state, setState] = useState(() => ({ ...lastAnswer(url), error: null }));
  const load = useCallback((fresh) => ask(url, fresh).then((answer) => setState({ ...answer, error: null }), (err) => setState((s) => ({ ...s, error: err.message }))), [url]);
  const again = useCallback(() => load(true), [load]);
  useEffect(() => { load(); }, [load]);
  useAgain(again);
  return { ...state, load: again };
}

export function Brand({ href = "/" }) {
  return (
    <Link className="brand" href={href}>
      <Mountain size={28} aria-hidden="true" />
      Tourattic
    </Link>
  );
}

// One colour for each friend, in the order they joined.
const COLOURS = ["#f2bba4", "#b7cbab", "#b9cfdb", "#e3c4d3", "#f0d48a", "#c9c4e0", "#f3c3c0", "#bfdcd4", "#d9cbb2"];
export const colourOf = (i) => COLOURS[Math.max(0, i) % COLOURS.length];
// Segmenter keeps a Bangla letter and its vowel sign together.
export const firstLetter = (name) => [...new Intl.Segmenter().segment((name || "?").trim())][0]?.segment.toUpperCase();
export const Person = ({ name, i = 0, size = 44 }) => (
  <span className="person" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.max(14, size * 0.42), background: colourOf(i) }}>{firstLetter(name)}</span>
);

/** An empty page with the friend that fits: Mountain is sad when something failed, Cloud sleeps while nothing is here, Sun laughs when it worked. */
export function Empty({ who, title, text, children }) {
  return (
    <div className="mid">
      <Crew who={who === "everyone" ? undefined : WHO.indexOf(who)} hello />
      <div className="words"><h2>{title}</h2>{text && <p className="muted">{text}</p>}</div>
      {children}
    </div>
  );
}

// Google's own G. Only these words are allowed on the button: "Continue with Google".
export const GoogleG = () => (
  <svg width="26" height="26" viewBox="-16 -16 80 80" aria-hidden="true">
    <circle cx="24" cy="24" r="40" fill="#fff" />
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

// Short message at the bottom. A popover, so it also shows above an open layer.
export const Ring = ({ part, r = 100, line = 10 }) => {
  const around = 2 * Math.PI * r, box = (r + line) * 2;
  return <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true">{[0, part].map((p, i) => <circle key={i} cx={box / 2} cy={box / 2} r={r} {...(i && { strokeDasharray: around, strokeDashoffset: around * (1 - p) })} />)}</svg>;
};

export function useToast() {
  const [msg, say] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!msg) return;
    ref.current?.showPopover?.();
    const t = setTimeout(() => say(null), 3500);
    return () => clearTimeout(t);
  }, [msg]);
  return [<div key="toast" aria-live="polite">{msg && <div ref={ref} popover="manual" className="toast" role="status">{msg}</div>}</div>, say];
}

// A modal over the page: "sheet", "page-layer", "viewer" or "story". The browser keeps the focus inside and closes on Esc.
export function Layer({ kind = "sheet", label, onClose, children, ...rest }) {
  const ref = useRef(null);
  // Layout effect: it must be open before the page measures it or a photo glides into it.
  useLayoutEffect(() => {
    const d = ref.current;
    const keys = Boolean(document.querySelector(":focus-visible")); // Safari would draw the focus ring also after a tap
    d.showModal();
    const first = d.querySelector("[data-focus]") || document.activeElement;
    first.blur();
    first.focus({ focusVisible: keys });
    return () => d.close();
  }, []);
  // Esc or a tap outside: the layer slides back down, then closes.
  const shut = () => {
    const d = ref.current;
    if (d.classList.contains("leaving")) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    d.classList.add("leaving");
    setTimeout(onClose, 200);
  };
  return (
    <dialog ref={ref} className={kind} aria-label={label}
      onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); shut(); }}
      onClose={(e) => e.target === ref.current && !ref.current.open && onClose()}
      onClick={(e) => (kind.startsWith("sheet") || kind.includes("look")) && e.target === ref.current && shut()} {...rest}>
      {children}
    </dialog>
  );
}

// One open layer at a time. The phone's own Back button closes it.
export function useLayer() {
  const [layer, setLayer] = useState(null);
  const live = useRef(null);
  useEffect(() => {
    const onPop = () => {
      const was = live.current;
      live.current = null;
      const hide = () => setLayer(null);
      was?.leave ? was.leave(hide) : hide();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const open = useCallback((next) => {
    if (!live.current) history.pushState(null, "");
    live.current = next;
    setLayer(next);
  }, []);
  const close = useCallback(() => live.current && history.back(), []);
  // On the way to another page: that page takes the layer's place, so Back does not open it again.
  const leave = useCallback(() => { live.current = null; setLayer(null); }, []);
  return [layer, open, close, leave];
}

// Glides from the page as it is now to the page after `update`. `from` grows into (or `to()` is where it shrinks to) the big photo.
export function glide(update, { from, to } = {}) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  // Safari crashes when a page may scroll again in the middle of a transition. So the lock of an open layer stays until it is over.
  const page = document.documentElement;
  if (getComputedStyle(page).overflowY === "hidden") page.style.overflowY = "hidden";
  if (from) from.style.viewTransitionName = "photo";
  let target;
  const t = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = "";
    flushSync(update);
    target = to?.();
    if (target) target.style.viewTransitionName = "photo";
  });
  t.finished.finally(() => {
    page.style.overflowY = "";
    if (target) target.style.viewTransitionName = "";
  });
}

// "Are you sure?" The safe choice is the blue button.
export function Ask({ title, text, yes, no, danger, onYes, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      await onYes();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Layer label={title} onClose={onClose}>
      <div>
        <h2>{title}</h2>
        <p className="muted">{text}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {danger && <button className="btn wide" onClick={onClose}>{no}</button>}
        <button className={`btn wide ${danger ? "d" : ""}`} disabled={busy} onClick={go}>{yes}</button>
        {!danger && <button className="btn wide q" onClick={onClose}>{no}</button>}
      </div>
    </Layer>
  );
}
