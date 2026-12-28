"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Empty, api, longDay, weekday } from "../../ui";
import { DayPart, Viewer, usePhotoLayer, usePhotoSize } from "../../album";
import { dayKey } from "../../utils/tripLogic";

// Every photo from every trip, newest first.
export default function Photos() {
  const [media, setMedia] = useState(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [size, pinch, Zoom] = usePhotoSize();
  const { layer, close, openPhoto, seen } = usePhotoLayer();

  const load = useCallback(async (from) => {
    setBusy(true);
    setError(null);
    try {
      const d = await api(`/api/photos?from=${from}`);
      setMedia((old) => [...(from ? old : []), ...d.media]);
      setMore(d.more);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }, []);
  useEffect(() => { load(0); }, [load]);
  const days = useMemo(() => (media || []).reduce((days, m) => { // not Object.groupBy: iPhones before iOS 17.4 do not have it
    const key = dayKey(m.takenAt);
    days.at(-1)?.[0] === key ? days.at(-1)[1].push(m) : days.push([key, [m]]);
    return days;
  }, []), [media]);
  const year = String(new Date().getFullYear());

  return (
    <>
      <header className="page-title"><h1>Photos</h1>{media?.length > 0 && <span className="only-wide">{Zoom}</span>}</header>
      {!media ? (
        error ? <Empty art="looking" title="Your photos did not open" text={error}><button className="btn" onClick={() => load(0)}>Try again</button></Empty>
          : <div className="photos normal photos-bleed" role="status" aria-label="Opening">{[1.5, 0.8, 1, 0.75, 1.4, 1.1, 1.6, 0.7].map((r, i) => <div key={i} className="tile bone" style={{ "--r": r }} />)}</div>
      ) : media.length === 0 ? (
        <Empty art="waiting" title="No photos yet" text="Photos from all your trips come here." />
      ) : (
        <div className="photos-bleed" {...pinch}>
          {days.map(([key, list]) => <DayPart key={key} title={weekday(key)} text={`${longDay(key)}${key.startsWith(year) ? "" : ` ${key.slice(0, 4)}`} · ${[...new Set(list.map((m) => m.trip))].join(", ")}`} list={list} size={size} onTap={openPhoto} />)}
        </div>
      )}
      {media && error && <p className="error" role="alert">{error}</p>}
      {more && <div className="mid" style={{ minHeight: 0 }}><button className="btn s" disabled={busy} onClick={() => load(media.length)}>{busy ? "Opening…" : "Show more"}</button></div>}
      {layer?.kind === "photo" && <Viewer list={media} start={layer.id} seen={seen} onClose={close} about={(m) => ({ trip: m.trip })} />}
    </>
  );
}
