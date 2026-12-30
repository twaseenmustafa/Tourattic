"use client";
// Files pulled from a folder on the computer and let go over the site. The same way as "Add photos & videos", without the button.
import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { mediaType } from "./utils/mediaType";

// Dropped on a trip's card: they wait here until its album is open.
let waiting = null;
export const giveFiles = (code, files) => (waiting = { code, files });
export function takeFiles(code) {
  if (waiting?.code !== code) return [];
  const { files } = waiting;
  waiting = null;
  return files;
}

// Folders too, with the folders inside them. The entries must be asked for before the first await: afterwards the browser has let go of them.
async function filesOf(data) {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return [...data.files];
  const out = [];
  const walk = async (e) => {
    if (e.isFile) return out.push(await new Promise((ok, no) => e.file(ok, no)));
    const reader = e.createReader();
    for (let some; (some = await new Promise((ok, no) => reader.readEntries(ok, no))).length; ) for (const x of some) await walk(x); // at most 100 at a time
  };
  for (const e of entries) await walk(e).catch(() => {}); // one folder that cannot be read must not stop the others
  return out;
}

/** onFiles(files, code). cards: they must be let go over a trip's card. toCards: opens the page with the cards. */
export function Drop({ onFiles, cards, toCards, say }) {
  const [on, setOn] = useState(false);
  const box = useRef(null), then = useRef();
  then.current = { onFiles, toCards, say };
  useEffect(() => {
    let own = false, card = null, timer; // own: a picture of this page is being pulled, not a file
    const mark = (next) => { if (card === next) return; card?.classList.remove("dropping"); card = next; card?.classList.add("dropping"); };
    const end = () => { clearTimeout(timer); setOn(false); mark(null); };
    const files = (e) => !own && e.dataTransfer?.types.includes("Files");
    const over = (e) => {
      if (!files(e)) return;
      e.preventDefault(); // or the browser would open the file in place of the site
      setOn(true);
      if (cards) mark(e.target.closest?.(".trip"));
      if (cards && !document.querySelector(".trip")) then.current.toCards();
      e.dataTransfer.dropEffect = cards && !card ? "none" : "copy";
      clearTimeout(timer);
      timer = setTimeout(end, 400); // it comes many times a second while files are above the page
    };
    const drop = async (e) => {
      if (!files(e)) return;
      e.preventDefault();
      const code = card?.dataset.code;
      end();
      if (cards && !code) return;
      const list = (await filesOf(e.dataTransfer)).filter((f) => /^(image|video)\//.test(mediaType(f) || ""));
      list.length ? then.current.onFiles(list, code) : then.current.say?.("Only photos and videos");
    };
    const start = () => (own = true), stop = () => (own = false);
    const all = { dragover: over, dragenter: over, drop, dragstart: start, dragend: stop };
    for (const [name, f] of Object.entries(all)) addEventListener(name, f);
    return () => { end(); for (const [name, f] of Object.entries(all)) removeEventListener(name, f); };
  }, [cards]);
  useEffect(() => { if (on) box.current?.showPopover?.(); }, [on]); // a popover, so it also shows above an open layer
  return on && <div ref={box} popover="manual" className={`drop ${cards ? "small" : ""}`} role="status"><div><ImagePlus size={cards ? 24 : 44} strokeWidth={1.75} aria-hidden="true" /><b className={cards ? "" : "slab"}>{cards ? "Drop on a trip" : "Drop to add"}</b></div></div>;
}
