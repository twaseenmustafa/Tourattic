"use client";
// Two fingers, a double tap or the mouse wheel bring a photo closer. Pulling it down closes it and pushing it up shows its details, as in a phone gallery.
import { useEffect, useRef } from "react";

const MOVE = "transform 280ms cubic-bezier(0.22, 0.8, 0.24, 1)";
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// box: the element that takes the fingers. find(): the photo in it now (null for a video). id: changes with the photo.
// onLift(dy, end, speed): the finger moves the details. open: they are open now.
export function useZoom(box, find, id, { onZoom, onPullDown, onLift, open }) {
  const calls = useRef({});
  calls.current = { find, onZoom, onPullDown, onLift, open };
  useEffect(() => {
    const area = box.current, page = area.closest("dialog");
    let el = null, base, k = 1, s = 1, x = 0, y = 0; // k: how much smaller the open details have made the photo already
    let drawn = 1; // the size the browser has drawn. The rest is stretched, and drawn again when the fingers stop, so it is always sharp.
    let g = null; // what the fingers do now
    let tap = null; // the last tap, to know a double tap
    let calm;

    function take() {
      if (el) return true;
      el = calls.current.find();
      if (!el) return false;
      base = el.getBoundingClientRect();
      k = base.width / el.offsetWidth || 1;
      Object.assign(el.style, { position: "absolute", left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, transformOrigin: "0 0" });
      return true;
    }
    const most = () => clamp((2 * (el.querySelector("img")?.naturalWidth || 0)) / base.width, 4, 10);
    function draw(smooth) {
      el.style.transition = smooth ? MOVE : "none";
      el.style.transform = `translate(${x / k}px, ${y / k}px) scale(${s / drawn})`;
    }
    // The photo never leaves the screen; when it is smaller than the screen it moves to the middle.
    function keepIn() {
      const fit = (size, from, screen) => {
        const big = size * s, middle = (screen - big) / 2 - from;
        return big <= screen ? [middle, middle] : [screen - big - from, -from];
      };
      const back = clamp((s - 1) / 0.4, 0, 1);
      const [x0, x1] = fit(base.width, base.left, innerWidth), [y0, y1] = fit(base.height, base.top, innerHeight);
      x = clamp(x, x0, x1) * back;
      y = clamp(y, y0, y1) * back;
    }
    function to(next, cx, cy, from = { s, x, y }, fx = cx, fy = cy) {
      const u = (fx - base.left - from.x) / from.s, v = (fy - base.top - from.y) / from.s;
      s = next;
      x = cx - base.left - u * s;
      y = cy - base.top - v * s;
    }
    function rest() {
      clearTimeout(calm);
      if (s < 1.05) { s = 1; x = y = 0; } else keepIn();
      draw(true);
      calls.current.onZoom(s > 1);
      calm = setTimeout(() => {
        if (s === 1) return clean();
        drawn = s;
        Object.assign(el.style, { width: `${(base.width * s) / k}px`, height: `${(base.height * s) / k}px` });
        draw(false);
      }, 300);
    }
    function clean() {
      if (!el) return;
      for (const k of ["position", "left", "top", "width", "height", "transform", "transformOrigin", "transition", "opacity"]) el.style[k] = "";
      el = null;
      s = drawn = 1;
      x = y = 0;
    }
    const toggle = (cx, cy) => {
      if (!take()) return;
      to(s > 1 ? 1 : Math.max(2.5, innerHeight / base.height), cx, cy);
      rest();
    };
    const two = (t) => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), cx: (t[0].clientX + t[1].clientX) / 2, cy: (t[0].clientY + t[1].clientY) / 2 });

    const start = (e) => {
      const t = e.touches;
      if (g?.kind === "lift") calls.current.onLift(g.lift, true, 0); // a second finger ends it
      const side = !area.contains(e.target); // on the small photos or a button: from there only the details can be pushed up
      if (t.length === 2) {
        if (side || !take()) return;
        e.preventDefault();
        clearTimeout(calm);
        g = { kind: "pinch", ...two(t), z: { s, x, y } };
        calls.current.onZoom(true);
      } else if (t.length === 1) {
        g = side && s > 1 ? null : { kind: s > 1 ? "pan" : "look", side, px: t[0].clientX, py: t[0].clientY, x, y, at: e.timeStamp };
      }
    };
    const move = (e) => {
      const t = e.touches;
      if (!g) return;
      if (g.kind === "pinch") {
        if (t.length < 2) return;
        e.preventDefault();
        const n = two(t);
        to(clamp((g.z.s * n.d) / g.d, 0.7, most() * 1.15), n.cx, n.cy, g.z, g.cx, g.cy);
        return draw();
      }
      const dx = t[0].clientX - g.px, dy = t[0].clientY - g.py;
      if (Math.hypot(dx, dy) > 10) g.moved = true;
      if (g.kind === "pan") {
        e.preventDefault();
        x = g.x + dx;
        y = g.y + dy;
        return draw();
      }
      if (g.kind === "look" && g.moved) {
        const upright = Math.abs(dy) > Math.abs(dx) * 1.2 && e.cancelable;
        g.kind = upright && (dy < 0 || calls.current.open) ? "lift" : upright && !g.side && take() ? "pull" : "swipe";
        g.from = dy; // the first 10 pixels only told us the direction: no jump
      }
      if (g.kind === "lift") {
        e.preventDefault();
        const t0 = g.last || { y: g.py, at: g.at };
        g.speed = (t[0].clientY - t0.y) / Math.max(1, e.timeStamp - t0.at); // pixels in a millisecond
        g.last = { y: t[0].clientY, at: e.timeStamp };
        g.lift = dy - g.from;
        return calls.current.onLift(g.lift);
      }
      if (g.kind === "pull") {
        e.preventDefault();
        x = dx * 0.6;
        y = Math.max(0, dy);
        s = Math.max(0.8, 1 - y / 1600);
        el.style.opacity = Math.max(0.5, 1 - y / 700);
        draw();
      }
    };
    const end = (e) => {
      if (!g || e.touches.length > 1) return;
      const was = g;
      g = null;
      if (was.kind === "pinch") {
        s = Math.min(s, most());
        tap = null;
        if (e.touches.length) g = { kind: s > 1 ? "pan" : "swipe", px: e.touches[0].clientX, py: e.touches[0].clientY, x, y, moved: true };
        return rest();
      }
      if (was.kind === "lift") return calls.current.onLift(was.lift, true, e.timeStamp - was.last.at > 80 ? 0 : was.speed);
      if (was.kind === "pull") {
        if (y > 110) return calls.current.onPullDown();
        el.style.opacity = "";
        return rest();
      }
      if (was.kind === "pan" && was.moved) return rest();
      if (was.side || was.moved || e.timeStamp - was.at > 300) return (tap = null);
      if (tap && e.timeStamp - tap.at < 320 && Math.hypot(tap.x - was.px, tap.y - was.py) < 40) {
        e.preventDefault(); // else the browser also sends a mouse double click
        tap = null;
        toggle(was.px, was.py);
      } else tap = { at: e.timeStamp, x: was.px, y: was.py };
    };
    // A computer: the wheel or a double click, and then drag.
    const wheel = (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || !take()) return;
      e.preventDefault();
      clearTimeout(calm);
      to(clamp(s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), 1, most()), e.clientX, e.clientY);
      keepIn();
      draw();
      calls.current.onZoom(s > 1);
      calm = setTimeout(rest, 180);
    };
    const double = (e) => toggle(e.clientX, e.clientY);
    const down = (e) => {
      if (e.pointerType !== "mouse" || s === 1) return;
      e.preventDefault();
      const from = { px: e.clientX, py: e.clientY, x, y };
      clearTimeout(calm);
      const drag = (n) => { x = from.x + n.clientX - from.px; y = from.y + n.clientY - from.py; draw(); };
      addEventListener("pointermove", drag);
      addEventListener("pointerup", () => { removeEventListener("pointermove", drag); if (el) rest(); }, { once: true });
    };
    const stop = (e) => e.preventDefault(); // Safari: never zoom the whole page here
    const on = [[page, { touchstart: start, touchmove: move, touchend: end, touchcancel: end }], [area, { wheel, dblclick: double, pointerdown: down, gesturestart: stop }]];
    const each = (what) => on.forEach(([el, all]) => Object.entries(all).forEach(([k, f]) => el[what](k, f, { passive: false })));
    each("addEventListener");
    return () => {
      each("removeEventListener");
      clearTimeout(calm);
      if (el) calls.current.onZoom(false);
      clean();
    };
  }, [id]);
}
