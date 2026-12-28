"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preload } from "react-dom";
import { Empty, api, ask, lastAnswer, longDay, useAgain, weekday } from "../../ui";
import { DayPart, Viewer, usePhotoLayer, usePhotoSize } from "../../album";
import { withLook } from "../../hooks/uploads";
import { dayKey } from "../../utils/tripLogic";

let before = null; // what this page showed last time: { media, more }
const FIRST = "/api/photos?from=0";

// Everything from every trip, newest first.
export default function Photos() {
  preload(FIRST, { as: "fetch", crossOrigin: "anonymous" });
  const [{ media, more }, setShown] = useState(() => (before ||= lastAnswer(FIRST).data) || { media: null, more: false });
  const [error, setError] = useState(null);
  const [size, pinch, Zoom] = usePhotoSize();
  const { layer, close, openPhoto, seen } = usePhotoLayer();
  const show = useCallback((next) => { before = next; setShown(next); }, []);
  const asking = useRef(false);

  const load = useCallback(async (from) => {
    if (asking.current) return;
    asking.current = true;
    setError(null);
    try {
      const d = from ? await api(`/api/photos?from=${from}`) : (await ask(FIRST, before)).data;
      const old = before?.media || [];
      const fresh = d.media.map(withLook);
      // Nothing new at the top: everything that was already open stays open.
      const same = !from && old.length > fresh.length && fresh.every((m, i) => m.id === old[i].id);
      if (from) show({ media: [...old, ...fresh], more: d.more });
      else if (!same) show({ media: fresh, more: d.more });
    } catch (err) {
      setError(err.message);
    }
    asking.current = false;
  }, [show]);
  useEffect(() => { load(0); }, [load]);
  useAgain(useCallback(() => layer || load(0), [load, layer])); // nothing moves under an open photo
  // The next ones are asked for well before people reach the end.
  const end = useRef(null);
  const count = media?.length;
  useEffect(() => {
    if (!more || error || layer) return;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && load(count), { rootMargin: "1500px" });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more, error, layer, count, load]);
  const days = useMemo(() => (media || []).reduce((days, m) => { // not Object.groupBy: iPhones before iOS 17.4 do not have it
    const key = dayKey(m.takenAt);
    days.at(-1)?.[0] === key ? days.at(-1)[1].push(m) : days.push([key, [m]]);
    return days;
  }, []), [media]);
  const year = String(new Date().getFullYear());

  return (
    <>
      <header className="page-title"><h1>Photos & videos</h1>{media?.length > 0 && <span className="only-wide">{Zoom}</span>}</header>
      {!media ? (
        error ? <Empty who="mountain" title="This page did not open" text={error}><button className="btn" onClick={() => load(0)}>Try again</button></Empty>
          : <div className="photos normal photos-bleed" role="status" aria-label="Opening">{[1.5, 0.8, 1, 0.75, 1.4, 1.1, 1.6, 0.7].map((r, i) => <div key={i} className="tile bone" style={{ "--r": r }} />)}</div>
      ) : media.length === 0 ? (
        <Empty who="cloud" title="Nothing here yet" text="Photos and videos from all your trips come here." />
      ) : (
        <div className="photos-bleed" {...pinch}>
          {days.map(([key, list]) => <DayPart key={key} title={weekday(key)} text={`${longDay(key)}${key.startsWith(year) ? "" : ` ${key.slice(0, 4)}`} · ${[...new Set(list.map((m) => m.trip))].join(", ")}`} list={list} size={size} onTap={openPhoto} />)}
        </div>
      )}
      {more && <div ref={end} className="mid" style={{ minHeight: 0 }} role="status">{error ? <><p className="error" role="alert">{error}</p><button className="btn s" onClick={() => load(count)}>Try again</button></> : <p className="muted">Opening more…</p>}</div>}
      {layer?.kind === "photo" && <Viewer list={media} start={layer.id} seen={seen} onClose={close} about={(m) => ({ trip: m.trip })} />}
    </>
  );
}
