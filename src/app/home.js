"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import Lenis from "lenis";

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The page glides when it is scrolled with a wheel; parts below the first screen rise once when they come into view. */
export function Glide() {
  useEffect(() => {
    if (calm()) return;
    const lenis = new Lenis({ lerp: 0.085, autoRaf: true }), root = document.documentElement;
    const seen = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); seen.unobserve(e.target); } }), { rootMargin: "0px 0px -12% 0px" });
    root.classList.add("moves"); document.querySelectorAll(".rise").forEach((e) => seen.observe(e));
    return () => { lenis.destroy(); seen.disconnect(); root.classList.remove("moves"); };
  }, []);
  return null;
}

/** Twelve photos lie in four phones. Scrolling lifts them out and lays them down as one album. */
export function Gather({ photos, friends }) {
  const box = useRef(null);
  useEffect(() => {
    if (calm()) return;
    const el = box.current, tiles = [...el.querySelectorAll(".wall img")], slots = [...el.querySelectorAll(".slot")], phones = [...el.querySelectorAll(".phone")], [one, two] = el.querySelectorAll("h2 > span");
    let from = [], frame = 0, p = -1, last = 0;
    const measure = () => {
      for (const x of [...tiles, ...phones]) x.style.transform = "none";
      from = tiles.map((t, i) => { const a = t.getBoundingClientRect(), b = slots[(i % 4) * 3 + Math.floor(i / 4)].getBoundingClientRect(); return [b.left - a.left, b.top - a.top, b.width / a.width]; }); p = -1; wake();
    };
    const paint = () => {
      tiles.forEach((t, i) => { const k = ease(clamp((p - 0.05 - ((i * 5) % 12) * 0.024) / 0.5)), [x, y, s] = from[i], r = 1 - k, up = Math.sin(k * Math.PI); t.style.transform = `translate3d(${x * r}px, ${y * r - up * 64}px, 0) rotate(${up * (((i * 7) % 5) - 2) * 3.4}deg) scale(${(1 + (s - 1) * r) * (1 + up * 0.13)})`; });
      phones.forEach((f, i) => { const k = ease(clamp((p - 0.24 - i * 0.03) / 0.4)); f.style.transform = `translate3d(0, ${k * 90}px, 0) scale(${1 - k * 0.08})`; f.style.opacity = 1 - clamp(k * 1.25); });
      const a = ease(clamp((p - 0.3) / 0.24)), b = ease(clamp((p - 0.35) / 0.24));
      one.style.transform = `translate3d(0, ${-105 * a}%, 0)`; two.style.transform = `translate3d(0, ${105 - 105 * b}%, 0)`;
    };
    const tick = (now) => {
      const r = el.getBoundingClientRect(), goal = clamp(-r.top / (r.height - innerHeight)), dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      p = p < 0 ? goal : p + (goal - p) * (1 - Math.exp(-dt / 0.09)); if (Math.abs(goal - p) < 0.0004) p = goal; paint();
      frame = p === goal ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } };
    el.classList.add("on"); measure();
    const size = new ResizeObserver(measure); size.observe(el);
    addEventListener("scroll", wake, { passive: true });
    return () => { cancelAnimationFrame(frame); size.disconnect(); removeEventListener("scroll", wake); el.classList.remove("on"); };
  }, []);
  return (
    <section className="gather" ref={box}>
      <div className="stay">
        <h2><span>Four phones</span><span>One album</span></h2>
        <div className="table" aria-hidden="true">
          <div className="phones">{friends.map((f) => <div className="phone" key={f} data-of={f}><img className="peek" src={`/crew/${f}-still.webp`} alt="" loading="lazy" /><div className="glass">{[0, 1, 2].map((n) => <i className="slot" key={n} />)}</div></div>)}</div>
          <div className="wall">{photos.map((src) => <img key={src} src={src} alt="" loading="lazy" />)}</div>
        </div>
      </div>
    </section>
  );
}

/** Runs once when its tile is seen: the same ring people see while their photos go. */
export function Count({ from }) {
  const box = useRef(null), [left, setLeft] = useState(from);
  useEffect(() => {
    if (calm()) { setLeft(0); return; }
    let frame, start = 0;
    const run = (now) => { start ||= now; const t = clamp((now - start) / 5200); setLeft(Math.round(from * (1 - (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)))); if (t < 1) frame = requestAnimationFrame(run); };
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); frame = requestAnimationFrame(run); } }, { threshold: 0.6 });
    seen.observe(box.current);
    return () => { seen.disconnect(); cancelAnimationFrame(frame); };
  }, [from]);
  const around = 2 * Math.PI * 100;
  return (
    <div className="ring" ref={box} aria-hidden="true">
      <svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="100" /><circle cx="110" cy="110" r="100" strokeDasharray={around} strokeDashoffset={(around * left) / from} style={{ transition: "none" }} /></svg>
      <div>{left ? <><b className="slab num">{left}</b><span className="muted">left</span></> : <Check size={72} strokeWidth={1.5} />}</div>
    </div>
  );
}

/** A round glass over a photo. It wanders by itself until somebody moves it. */
export function Loupe({ src }) {
  const box = useRef(null);
  useEffect(() => {
    const el = box.current, glass = el.querySelector(".glass-round"), big = glass.firstChild;
    let frame = 0, at = [0.24, 0.42], goal = at, own = 0, on = false;
    const ZOOM = 2.2;
    const draw = (now) => {
      const [w, h, g] = [el.clientWidth, el.clientHeight, glass.offsetWidth];
      if (now > own && !calm()) { const t = now / 1000; goal = [0.5 + 0.34 * Math.sin(t * 0.42 - 1), 0.52 + 0.13 * Math.sin(t * 0.67)]; }
      at = at.map((v, i) => v + (goal[i] - v) * 0.11);
      const [x, y] = [at[0] * w, at[1] * h];
      glass.style.transform = `translate3d(${x - g / 2}px, ${y - g / 2}px, 0)`;
      big.style.width = `${w}px`; big.style.height = `${h}px`; big.style.transform = `translate3d(${g / 2 - x * ZOOM}px, ${g / 2 - y * ZOOM}px, 0) scale(${ZOOM})`;
      frame = on ? requestAnimationFrame(draw) : 0;
    };
    const move = (e) => { const r = el.getBoundingClientRect(); goal = [clamp((e.clientX - r.left) / r.width, 0.04, 0.96), clamp((e.clientY - r.top) / r.height, 0.06, 0.94)]; own = performance.now() + 2600; };
    const seen = new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on && !frame) frame = requestAnimationFrame(draw); });
    seen.observe(el); el.addEventListener("pointermove", move); el.addEventListener("pointerdown", move);
    return () => { on = false; seen.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return <div className="loupe" ref={box} aria-hidden="true"><img src={src} alt="" loading="lazy" /><div className="glass-round"><img src={src} alt="" loading="lazy" /></div></div>;
}
