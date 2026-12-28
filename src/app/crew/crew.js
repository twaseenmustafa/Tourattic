"use client";

import { useEffect, useRef } from "react";
import { startCrew, WHO } from "./engine";

export { WHO };

// Where everybody sits, in drawing order: [who, across, floor, size]. Across and floor are parts of the box, size is one unit
// (a friend is about 8 units high) as a part of its width. On a phone they sit close together, like in a group photo.
const ROWS = {
  row: { wide: [[0, 0.135, 0.93, 0.0385], [1, 0.385, 0.93, 0.0385], [2, 0.6, 0.93, 0.0385], [3, 0.835, 0.93, 0.0385]], phone: [[1, 0.345, 0.69, 0.058], [2, 0.655, 0.69, 0.058], [0, 0.215, 0.95, 0.064], [3, 0.785, 0.95, 0.064]] },
  one: (who) => { const at = [[who, 0.5, 0.94, 0.108]]; return { wide: at, phone: at }; },
};
const still = matchMediaSafe("(prefers-reduced-motion: reduce)");
function matchMediaSafe(q) { return () => typeof matchMedia === "function" && matchMedia(q).matches; }

// One drawing surface for the whole page. It moves to the group of friends that is on the screen.
let engine, canvas, stages = new Set(), frame = 0, last = 0, eyes = null, eyesUntil = 0, odd = false;
const boxOf = (s) => (s.el.clientWidth < s.el.clientHeight * 2 ? s.rows.phone : s.rows.wide).map(([who, x, floor, unit]) => ({ who, x: x * s.el.clientWidth, floor: floor * s.el.clientHeight, unit: unit * s.el.clientWidth }));
function tick(now) {
  const s = [...stages].filter((x) => x.seen).sort((a, b) => b.seen - a.seen)[0];
  if (!s || document.hidden || !engine) { frame = 0; return; }
  frame = requestAnimationFrame(tick);
  if (canvas.parentNode !== s.el) { for (const o of stages) o.el.classList.remove("live"); s.el.append(canvas); s.ready = false; engine.need(boxOf(s).map((b) => b.who)).then(() => { s.ready = true; }).catch(() => {}); }
  if (!s.ready || (engine.half && (odd = !odd))) return;
  const t = now / 1000, r = eyes && t < eyesUntil ? s.el.getBoundingClientRect() : null;
  engine.draw(t, t - last || 0.016, boxOf(s), s.scene, r && [eyes[0] - r.left, eyes[1] - r.top]); last = t;
  if (!s.el.classList.contains("live")) { s.el.classList.add("live"); if (s.hello) { s.hello = false; engine.hello(); } }
}
const wake = () => { if (!frame && engine) { last = performance.now() / 1000; frame = requestAnimationFrame(tick); } };
let started;
const start = () => (started ||= (async () => {
  canvas = document.createElement("canvas");
  engine = await startCrew(canvas, Math.min(innerWidth, innerHeight) < 620);
  canvas.addEventListener("webglcontextlost", () => { engine = null; for (const s of stages) s.el.classList.remove("live"); }); // the still pictures stay
  addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { eyes = [e.clientX, e.clientY]; eyesUntil = performance.now() / 1000 + 4; } }, { passive: true });
  addEventListener("touchstart", (e) => { const p = e.touches[0]; eyes = [p.clientX, p.clientY]; eyesUntil = performance.now() / 1000 + 1.6; }, { passive: true });
  document.addEventListener("visibilitychange", wake);
})().catch(() => { engine = null; }));

/** The four friends in a row (or one of them). Still pictures first; they come alive when the page has loaded. */
export function Crew({ who, asleep, dusk, hello, className = "" }) {
  const box = useRef(null), rows = who === undefined ? ROWS.row : ROWS.one(who);
  useEffect(() => {
    if (still() || navigator.connection?.saveData) return;
    const s = { el: box.current, rows, scene: { asleep, dusk }, hello, seen: 0 };
    stages.add(s);
    const watch = new IntersectionObserver(([e]) => { s.seen = e.intersectionRatio; if (s.seen) start().then(wake); }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    let timer; const go = () => { timer = setTimeout(() => (window.requestIdleCallback || setTimeout)(() => stages.has(s) && watch.observe(s.el), { timeout: 1500 }), 250); };
    if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
    return () => { clearTimeout(timer); removeEventListener("load", go); watch.disconnect(); stages.delete(s); if (canvas?.parentNode === s.el) canvas.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = (e) => {
    if (!engine || !box.current.classList.contains("live")) return;
    const r = box.current.getBoundingClientRect(), [x, y] = [e.clientX - r.left, e.clientY - r.top];
    const hit = boxOf({ el: box.current, rows }).reverse().find((b) => Math.abs(x - b.x) < b.unit * 2.7 && y > b.floor - b.unit * 8.4 && y < b.floor + b.unit * 0.4);
    if (hit) { engine.poke(hit.who); navigator.vibrate?.(12); }
  };
  return (
    <div ref={box} className={`crew ${who === undefined ? "" : "one"} ${asleep ? "asleep" : ""} ${className}`} aria-hidden="true" onClick={tap}>
      {rows.phone.map(([n, x2, y2, u2]) => { const [, x, y, u] = rows.wide.find((w) => w[0] === n); return <img key={n} src={`/crew/${WHO[n]}-still${asleep ? "-sleep" : ""}.webp`} alt="" width="720" height="720" decoding="async" style={{ "--x": x, "--y": y, "--u": u, "--x2": x2, "--y2": y2, "--u2": u2 }} />; })}
    </div>
  );
}
