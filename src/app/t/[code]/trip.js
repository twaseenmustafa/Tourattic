"use client";
// One trip link, for everyone: the invitation first, then the album. The maker of the trip also gets Share and Options.
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Calendar, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Download, FolderArchive, Image as ImageIcon, Lock, Play, Plus, RotateCcw, Settings, Share2, Smartphone, X } from "lucide-react";
import { Brand, Empty, GoogleG, Layer, Person, api, fit, formatBytes, longDay, photoCount, useToast, weekday } from "../../ui";
import { DayCards, DayPart, Friends, Story, Viewer, keepPlace, usePhotoLayer, usePhotoSize } from "../../album";
import { Picture, ShareTrip } from "../../ticket";
import { Crew } from "../../crew/crew";
import { Menu } from "../../menu";
import { TripOptions } from "../../options";
import { useTripUploader } from "../../hooks/useTripUploader";
import { albumDays, dateRange } from "../../utils/tripLogic";
import { planZip, startZip } from "../../utils/zipDownload";
import { isApplePhone, isInApp, isMobile, savesByShare } from "../../utils/device";
import { download, getFile, shareFiles } from "../../utils/saveFile";

const first = (name) => (name || "Your friend").split(" ")[0];
const FRIEND_ERRORS = { access_denied: "Google sign-in was stopped. You can try again, or join with only a name." };

export default function TripPage({ code, given }) {
  const [trip, setTrip] = useState(given);
  const [error, setError] = useState(null);
  const [authError, setAuthError] = useState(null);

  const load = useCallback(async (fromGoogle) => {
    setError(null);
    try {
      let t = await api(`/api/t/${code}`);
      // Back from Google, or the maker of the trip: no more questions.
      if (!t.member && t.signedIn && (t.isOwner || fromGoogle)) {
        await api(`/api/t/${code}/join`, { method: "POST", body: { google: true } }).then(async () => (t = await api(`/api/t/${code}`)), (err) => !t.isOwner && setAuthError(err.message));
      }
      setTrip(t);
    } catch (err) {
      setError(err);
    }
  }, [code]);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.size) history.replaceState(null, "", location.pathname);
    const stopped = q.get("auth_error");
    if (stopped) setAuthError(FRIEND_ERRORS[stopped] || "Google sign-in did not finish. Please try again.");
    if (!given) load(q.has("google"));
  }, [given, load]);

  if (error?.status === 404 || (trip?.expired && !trip.member && !trip.isOwner)) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="This link ended" text="Ask your friend to send a new one." /></div>;
  if (error) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="The album did not open" text={error.message}><button className="btn" onClick={() => load()}>Try again</button></Empty></div>;
  if (!trip) return <Opening />;
  if (!trip.member && !trip.isOwner) return <Invitation code={code} trip={trip} error={authError} onJoined={load} />;
  return <Album code={code} trip={trip} reload={load} />;
}

function Opening() {
  return (
    <div className="full" role="status">
      <div className="hero"><div className="top"><Brand /></div><div className="inner"><div className="bone" style={{ height: 48, width: 220, borderRadius: 16 }} /><p>Opening the album…</p></div></div>
      <div className="album" aria-hidden="true"><div className="photos normal" style={{ paddingTop: 24 }}>{[1.5, 0.8, 1, 0.75, 1.4, 1.1, 1.6, 0.7].map((r, i) => <div key={i} className="tile bone" style={{ "--r": r }} />)}</div></div>
    </div>
  );
}

/* ---------- invitation ---------- */

function Invitation({ code, trip, error: authError, onJoined }) {
  const [byName, setByName] = useState(false);
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(authError);
  const [pinError, setPinError] = useState(null);
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(isInApp()), []);
  useEffect(() => setName(localStorage.getItem("tv-name") || ""), []);
  useEffect(() => setError(authError), [authError]);
  const join = (body) => api(`/api/t/${code}/join`, { method: "POST", body });

  async function go(next) {
    setBusy(true);
    setError(null);
    setPinError(null);
    try {
      if (trip.needsPin) await join({ check: true, pin });
    } catch (err) {
      setPinError(err.status === 403 ? `Wrong code. Ask ${first(trip.ownerName)}.` : err.message);
      return setBusy(false);
    }
    if (next === "name") { setByName(true); return setBusy(false); }
    if (!trip.signedIn) return location.assign(`/api/auth/google/start?next=/t/${code}`);
    try {
      await join({ google: true });
      await onJoined();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  async function joinByName(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await join({ name, pin });
      localStorage.setItem("tv-name", name.trim());
      await onJoined();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const problem = error && <p className="error" role="alert"><AlertCircle size={20} aria-hidden="true" />{error}</p>;

  if (byName) {
    return (
      <form className="full" onSubmit={joinByName}>
        <div className="top"><button type="button" className="btn s low" onClick={() => setByName(false)}><ChevronLeft size={22} aria-hidden="true" />Back</button><span className="slab cut">{trip.name}</span></div>
        <div className="name-page">
          <h1>What is your name?</h1>
          <div className="field"><label htmlFor="name">Your name</label><input id="name" autoFocus value={name} maxLength={40} autoComplete="given-name" enterKeyHint="go" onChange={(e) => setName(e.target.value)} /></div>
          {problem}
          <button className="btn wide" disabled={busy || !name.trim()}><ArrowRight size={22} aria-hidden="true" />{busy ? "Joining…" : "Join trip"}</button>
          {trip.google && !inApp && <button type="button" className="btn q wide" onClick={() => setByName(false)}>Use Google instead</button>}
        </div>
      </form>
    );
  }
  const days = dateRange(trip.startsOn, trip.endsOn);
  const google = trip.google && !inApp;
  const ready = !busy && (!trip.needsPin || /^\d{4,8}$/.test(pin));
  return (
    <main className={`invite ${trip.needsPin ? "coded" : ""}`}>
      <div className="cover"><Picture trip={{ ...trip, code }} />{trip.files > 0 && <span className="glass count">{photoCount(trip.files)}</span>}</div>
      <div className="join">
        <div className="who">
          <p className="row strong"><Person name={trip.ownerName || "?"} />{first(trip.ownerName)} invited you</p>
          <h1 style={fit(trip.name)}>{trip.name}</h1>
          {days && <p className="muted">{days}</p>}
        </div>
        <div className="ways">
          {trip.needsPin && (
            <div className="field">
              <label htmlFor="pin">Secret code</label>
              <input id="pin" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} aria-invalid={Boolean(pinError)} aria-describedby="pin-error" onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setPinError(null); }} />
              <div id="pin-error" aria-live="polite">{pinError && <p className="error"><Lock size={20} aria-hidden="true" />{pinError}</p>}</div>
            </div>
          )}
          <p className="small">Join to get the photos and add yours</p>
          {problem}
          {google && <button className="btn wide" disabled={!ready} onClick={() => go("google")}><GoogleG />Continue with Google</button>}
          <button className={`btn wide ${google ? "q" : ""}`} disabled={!ready} onClick={() => go("name")}>Join with only a name</button>
        </div>
      </div>
    </main>
  );
}

/* ---------- album ---------- */

function Album({ code, trip, reload }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [own, setOwn] = useState(null); // the maker's own details of this trip, for Share and Options
  const [person, setPerson] = useState(null);
  const [picks, setPicks] = useState(null); // Set of ids while picking photos
  const [sending, setSending] = useState(false); // the Sending page is open
  const [size, pinch, Zoom] = usePhotoSize();
  const { layer, open, close, openPhoto, seen } = usePhotoLayer();
  const [toast, say] = useToast();
  const up = useTripUploader(code);
  const files = useRef(null);

  const load = useCallback(() => api(`/api/t/${code}/media`).then((d) => { setData({ ...d, media: d.media.map((m) => ({ ...m, code })) }); setError(null); }, (err) => setError(err.message)), [code]);
  useEffect(() => { load(); }, [load]);
  const loadOwn = useCallback(() => { if (trip.isOwner) api("/api/trips").then((d) => setOwn(d.trips.find((t) => t.code === code)), () => {}); }, [trip.isOwner, code]);
  useEffect(() => { loadOwn(); }, [loadOwn]);
  useEffect(() => { if (up.stats.count && !up.busy) { load(); loadOwn(); } }, [up.busy]); // everything is sent: show it

  const media = data?.media || [];
  const people = useMemo(() => (data?.members || []).filter((m) => media.some((x) => x.memberId === m.id)), [data]);
  const days = useMemo(() => albumDays(media, trip.startsOn, trip.endsOn), [data, trip.startsOn, trip.endsOn]);
  const shown = useMemo(() => (person ? media.filter((m) => m.memberId === person) : media), [data, person]);
  const names = useMemo(() => Object.fromEntries((data?.members || []).map((m) => [m.id, m.name])), [data]);
  // A very big album first shows its first photos, then adds the rest while the page already works.
  const [whole, setWhole] = useState(false);
  useEffect(() => { if (data && !whole) startTransition(() => setWhole(true)); }, [data, whole]);
  const showOnly = (id) => { setPerson(id); setWhole(false); };
  const parts = useMemo(() => {
    let room = whole ? Infinity : 60;
    return days.map((d) => {
      const list = (person ? d.list.filter((m) => m.memberId === person) : d.list).slice(0, room);
      room -= list.length;
      return { ...d, list, text: d.key === "other" ? "Taken before or after the trip" : d.title && `${weekday(d.key)},\n${longDay(d.key)}` };
    }).filter((d) => d.list.length);
  }, [days, person, whole]);
  const picking = useRef(false);
  picking.current = Boolean(picks);
  const tap = useCallback((m, el) => {
    if (!picking.current) return openPhoto(m, el);
    setPicks((old) => { const s = new Set(old); s.has(m.id) ? s.delete(m.id) : s.add(m.id); return s; });
  }, [openPhoto]);
  const hold = useCallback((id) => !picking.current && keepPlace(() => setPicks(new Set([id])), document.querySelector(`.tile[data-id="${id}"]`)), []);
  const stories = useMemo(() => days.filter((d) => d.key !== "other"), [days]); // a story is a day of the trip
  const dayOf = useMemo(() => Object.fromEntries(days.flatMap((d) => d.list.map((m) => [m.id, d]))), [days]);

  if (error && !data) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="The album did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty></div>;
  if (!data) return <Opening />;

  const add = (e) => {
    const list = [...e.target.files];
    e.target.value = "";
    if (!list.length) return;
    up.add(list);
    setSending(true);
    scrollTo(0, 0);
  };
  // Safari turns every photo into HEIC when the list names HEIC, and other browsers hide HEIC when it does not.
  const Files = <input ref={files} type="file" multiple accept={`image/*,video/*${isApplePhone() || /^((?!Chrom).)*Safari/.test(navigator.userAgent) ? "" : ",.heic,.heif,.dng"}`} hidden onChange={add} />;
  const addPhotos = () => files.current.click();
  const maker = first(trip.isOwner ? null : trip.ownerName);

  if (sending) return <>{Files}<Sending up={up} trip={trip} maker={maker} onAdd={addPhotos} onBack={() => setSending(false)} /></>;

  const tapAdd = () => (up.busy || up.stats.failed ? setSending(true) : trip.uploadsOpen ? addPhotos() : open({ kind: "closed" }));
  const AddText = up.busy ? `Sending ${up.stats.done} of ${up.stats.count}` : up.stats.failed ? `${up.stats.failed} not sent` : "Add photos";
  const Add = <button className="btn" onClick={tapAdd}>{up.busy ? <Clock size={22} aria-hidden="true" /> : up.stats.failed ? <AlertCircle size={22} aria-hidden="true" /> : <Plus size={22} aria-hidden="true" />}<span className="num">{AddText}</span></button>;
  const picker = person && people.find((p) => p.id === person);
  const said = (when) => [when, photoCount(media.length)].filter(Boolean).join(" · ");
  const save = (list) => open({ kind: "save", list });
  const saveAll = () => open({ kind: "save" });
  const stop = () => keepPlace(() => setPicks(null));

  return (
    <div className={trip.isOwner ? "app own" : ""}>
      {Files}
      {trip.isOwner && <Menu wideOnly />}
      <div>
        {picks ? (
          <div className="top pick-top"><button className="btn s low" onClick={stop}><X size={22} aria-hidden="true" />Cancel</button><h1 className="slab num" aria-live="polite">{picks.size ? `${picks.size} picked` : "Pick photos"}</h1></div>
        ) : (
          <header className="hero">
            <div className="top">
              {trip.isOwner ? (
                <>
                  <a className="btn w low" href="/trips"><ChevronLeft size={22} aria-hidden="true" />Back</a>
                  <span className="row">
                    <button className="btn w low only-wide" disabled={!own} onClick={() => open({ kind: "share" })}><Share2 size={22} aria-hidden="true" />Share</button>
                    <button className="btn w low" disabled={!own} onClick={() => open({ kind: "options" })}><Settings size={22} aria-hidden="true" />Options</button>
                  </span>
                </>
              ) : <><Brand />{trip.member && <span className="row small strong"><Person name={trip.member.name} i={data.members.findIndex((m) => m.id === trip.member.id)} size={40} /><span className="only-wide">You</span></span>}</>}
            </div>
            <div className="inner">
              <div><h1 style={fit(trip.name)}>{trip.name}</h1><p aria-live="polite">{picker ? `${photoCount(shown.length)} by ${picker.name}` : <><span className="only-phone">{said(dateRange(trip.startsOn, trip.endsOn, "short"))}</span><span className="only-wide">{said(dateRange(trip.startsOn, trip.endsOn))}</span></>}</p></div>
              {media.length > 0 && <div className="do">{Add}<button className="btn w" onClick={saveAll}><Download size={22} aria-hidden="true" />Save all</button></div>}
              {media.length > 0 && <div className="only-wide" style={{ display: "contents" }}><DayCards days={stories} onOpen={(i) => open({ kind: "story", i })} /></div>}
            </div>
          </header>
        )}

        {media.length === 0 ? (
          <Empty who="cloud" title="The album is empty" text="Be the first to add photos.">{Add}</Empty>
        ) : (
          <main className={`album ${picks ? "picking" : ""}`} {...pinch}>
            {!picks && <DayCards days={stories} onOpen={(i) => open({ kind: "story", i })} />}
            <div className="friends-row">
              {people.length > 1 && <Friends members={people} picked={person} onPick={showOnly} />}
              <div className="tools">{picks ? <button className="btn" disabled={!picks.size} onClick={() => save(media.filter((m) => picks.has(m.id)))}><Download size={22} aria-hidden="true" />Save {picks.size ? photoCount(picks.size) : "photos"}</button> : <button className="btn q low" onClick={() => keepPlace(() => setPicks(new Set()))}><CircleCheck size={22} aria-hidden="true" />Pick photos</button>}{Zoom}</div>
            </div>
            {parts.map((d) => <DayPart key={d.key} title={d.title} text={d.text} list={d.list} size={size} picks={picks} names={names} onTap={tap} onHold={hold} />)}
          </main>
        )}
      </div>

      {media.length > 0 && (picks
        ? <div className="foot"><button className="btn" disabled={!picks.size} onClick={() => save(media.filter((m) => picks.has(m.id)))}><Download size={22} aria-hidden="true" />Save {picks.size ? photoCount(picks.size) : "photos"}</button></div>
        : <div className="foot"><button className="btn s" onClick={saveAll}><Download size={22} aria-hidden="true" />Save all</button>{Add}</div>)}

      {layer?.kind === "photo" && (
        <Viewer list={shown} start={layer.id} seen={seen} onClose={close} onGone={(id) => setData((d) => ({ ...d, media: d.media.filter((m) => m.id !== id) }))}
          about={(m) => ({ day: dayOf[m.id]?.title, who: names[m.memberId], i: people.findIndex((p) => p.id === m.memberId), trip: trip.name, can: trip.isOwner || m.memberId === trip.member?.id })} />
      )}
      {layer?.kind === "story" && <Story days={stories} start={layer.i} names={names} onClose={close} />}
      {layer?.kind === "save" && <Save code={code} trip={trip} all={media} list={layer.list} days={days} names={names} say={say} onClose={close} onPick={() => { close(); setPicks(new Set()); }} onSaved={stop} />}
      {layer?.kind === "closed" && <Layer label="Adding is off" onClose={close}><div><Closed trip={trip} maker={maker} onClose={close} /></div></Layer>}
      {own && layer?.kind === "share" && <ShareTrip trip={own} onClose={close} />}
      {own && ["options", "pin", "ends", "cover", "friends", "newLink", "delete"].includes(layer?.kind) && (
        <TripOptions trip={own} page={layer.kind} open={(kind) => open({ kind })} onClose={close} say={say}
          onChange={(t) => { setOwn(t); if (t.code !== code) location.replace(`/t/${t.code}`); else reload(); }} onDeleted={() => location.replace("/trips")} />
      )}
      {toast}
    </div>
  );
}

const Closed = ({ trip, maker, onClose }) => (
  <div className="mid" style={{ padding: 0 }}>
    <Crew who={0} />
    <div className="words"><h2>Adding is off</h2><p className="muted">{trip.isOwner ? "Turn on “Friends can add” in Options." : `${maker} closed this album. You can still look and save.`}</p></div>
    <button className="btn wide" data-focus onClick={onClose}>See the photos</button>
  </div>
);

// Groups for the share box of an iPhone: at most 30 files and 80 MB at once, so the phone does not run out of memory.
function groupsOf(list) {
  const out = [];
  for (const m of list) {
    const g = out.at(-1);
    if (g && g.length < 30 && g.reduce((s, x) => s + x.bytes, 0) + m.bytes <= 80e6) g.push(m);
    else out.push([m]);
  }
  return out;
}

function Save({ code, trip, all, list: given, days, names, say, onClose, onPick, onSaved }) {
  const [list, setList] = useState(given || null); // one day or picked photos; null is everything
  const [byDay, setByDay] = useState(false);
  const [zip, setZip] = useState(false);
  const [done, setDone] = useState(() => new Set());
  const [busy, setBusy] = useState(null);
  const [each, setEach] = useState(null); // how far saving one by one has come
  const [ready, setReady] = useState(null); // iPhone: the next group, fetched and waiting for a tap
  const [got, setGot] = useState(null); // the group on its way: how many files have arrived, of how many
  const gone = useRef(false);
  useEffect(() => () => { gone.current = true; }, []);
  const target = list || all;
  const parts = useMemo(() => planZip(target, (id) => names[id], trip.name), [target]);
  const groups = useMemo(() => groupsOf(target), [target]);
  const [phone, gallery] = useMemo(() => [isMobile(), savesByShare()], []);
  const size = (l) => formatBytes(l.reduce((s, m) => s + m.bytes, 0));
  const finish = (text) => { say(text); onSaved(); onClose(); };

  async function zipPart(i, from = parts) {
    setBusy(i);
    try {
      await startZip(code, from[i]);
      setDone((s) => new Set(s).add(i));
      say("Saving started. Look in your Downloads.");
      if (from.length === 1) { onSaved(); onClose(); }
    } catch (err) {
      say(err.message || "Saving did not start. Try again.");
    }
    setBusy(null);
  }
  async function oneByOne() {
    for (let i = 0; i < target.length; i++) {
      if (gone.current) return;
      setEach(i + 1);
      download(target[i]);
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!gone.current) finish(phone ? "Sent to your Downloads. Your gallery shows them too." : "Sent to your Downloads.");
  }
  async function prepare(i) {
    setBusy("get");
    try {
      const files = [];
      const todo = groups[i].entries();
      setGot({ n: 0, of: groups[i].length });
      await Promise.all(Array.from({ length: 6 }, async () => { for (const [n, m] of todo) { files[n] = await getFile(m); setGot((g) => ({ ...g, n: g.n + 1 })); } }));
      setReady({ i, files });
    } catch {
      say("Could not get the photos. Check the internet and try again.");
    }
    setBusy(null);
  }
  async function shareReady() {
    const r = await shareFiles(ready.files);
    if (r === "closed" || r === "again") return;
    if (r === "no") return say("This phone could not save them that way. Use “As one ZIP file”.");
    if (groups[ready.i + 1]) prepare(ready.i + 1);
    else finish("Saved to your photos.");
  }
  const toGallery = () => (gallery ? prepare(0) : oneByOne());
  const zipAll = () => (parts.length === 1 ? zipPart(0) : setZip(true));
  const way = (icon, title, text, onClick, main) => (
    <button className={`save-way ${main ? "main" : ""}`} data-focus={main || undefined} disabled={busy !== null || each !== null} onClick={onClick}>
      <i>{icon}</i><span className="grow"><b>{title}</b><small>{text}</small></span><ChevronRight size={22} aria-hidden="true" />
    </button>
  );
  const gal = way(<Smartphone size={24} aria-hidden="true" />, "To my gallery", "Each photo on its own, ready in your Photos app.", toGallery, true);
  const z = way(<FolderArchive size={24} aria-hidden="true" />, "As one ZIP file", phone ? "One file with everything. Good for a computer." : "One file with everything inside. Easy to keep.", zipAll, !phone);
  const one = way(<Download size={24} aria-hidden="true" />, "Each photo on its own", "Every photo comes as its own file.", oneByOne, false);
  const first = phone ? [gal, z] : [z, one];

  let body;
  if (busy === "get") {
    body = <><p className="muted num" role="status">Getting {got.n} of {got.of}…</p><div className="meter"><i style={{ width: `${(got.n / got.of) * 100}%` }} /></div></>;
  } else if (ready) {
    const g = groups[ready.i], startAt = groups.slice(0, ready.i).flat().length;
    body = <>
      <p className="muted num">{groups.length > 1 ? `Photos ${startAt + 1}–${startAt + g.length} of ${target.length} are ready.` : `${photoCount(g.length)} ready.`}</p>
      <button className="btn wide" data-focus onClick={shareReady}><Download size={22} aria-hidden="true" />Save {g.length === 1 ? "this photo" : `these ${g.length}`}</button>
      <p className="small muted">In the box that opens, tap “Save {g.length === 1 ? "Image" : `${g.length} Images`}”.</p>
    </>;
  } else if (each !== null) {
    body = <><p className="muted num" role="status">Saving {each} of {target.length}…</p><div className="meter"><i style={{ width: `${(each / target.length) * 100}%` }} /></div><p className="small muted">If the browser asks, allow it to save many files.</p></>;
  } else if (zip) {
    body = <>
      <p className="small muted">This is big, so it comes in {parts.length} parts. Tap each one.</p>
      {parts.map((p, i) => (
        <button key={p.name} className={`btn wide ${done.has(i) ? "s" : ""}`} disabled={busy !== null} onClick={() => zipPart(i)}>
          {done.has(i) ? <Check size={22} aria-hidden="true" /> : <Download size={22} aria-hidden="true" />}<span className="num">Part {i + 1}, {formatBytes(p.bytes)}</span>
        </button>
      ))}
    </>;
  } else if (byDay) {
    body = <div className="list">{days.map((d) => <button key={d.key} className="item" onClick={() => { setList(d.list); setByDay(false); }}><i><Calendar size={22} aria-hidden="true" /></i><span className="grow">{d.title || longDay(d.key)}<small className="num">{photoCount(d.list.length)}, {size(d.list)}</small></span><ChevronRight size={22} aria-hidden="true" /></button>)}</div>;
  } else {
    body = <>
      <div className="save-ways">{first}</div>
      {!given && (
        <div className="list">
          {days.length > 1 && <button className="item" onClick={() => setByDay(true)}><i><Calendar size={22} aria-hidden="true" /></i><span className="grow">{list ? "Another day" : "Only one day"}</span><ChevronRight size={22} aria-hidden="true" /></button>}
          {list && <button className="item" onClick={() => setList(null)}><i><RotateCcw size={22} aria-hidden="true" /></i><span className="grow">All photos</span><ChevronRight size={22} aria-hidden="true" /></button>}
          <button className="item" onClick={onPick}><i><CircleCheck size={22} aria-hidden="true" /></i><span className="grow">Pick photos</span><ChevronRight size={22} aria-hidden="true" /></button>
        </div>
      )}
    </>;
  }
  const what = list && !given ? days.find((d) => d.list === list) : null;
  return (
    <Layer label="Save photos" onClose={onClose}>
      <div>
        <h2>{byDay ? "Which day?" : "Save photos"}</h2>
        {!byDay && <p className="muted num">{what ? `${what.title || longDay(what.key)}: ` : ""}{photoCount(target.length)}, {size(target)}</p>}
        {body}
        <button className="btn q wide" onClick={onClose}>{each !== null ? "Stop" : done.size ? "Done" : "Cancel"}</button>
      </div>
    </Layer>
  );
}

/* ---------- sending ---------- */

// Small pictures of what is on its way. The converter makes them, so this page never opens a big photo itself.
function Thumb({ item }) {
  const [src, setSrc] = useState(null);
  const thumb = item.meta?.thumb;
  useEffect(() => {
    if (!thumb) return;
    const u = URL.createObjectURL(thumb);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [thumb]);
  const ok = item.status === "done";
  return <div className={ok ? "ok" : ""}>{src ? <img src={src} alt="" /> : <span className="ph">{item.video ? <Play size={24} aria-hidden="true" /> : <ImageIcon size={24} aria-hidden="true" />}</span>}<i>{ok ? <Check size={18} aria-hidden="true" /> : item.status === "error" ? <AlertCircle size={18} aria-hidden="true" color="var(--danger)" /> : <Clock size={18} aria-hidden="true" />}</i></div>;
}
const sentWords = (items) => {
  const videos = items.filter((i) => i.video).length, photos = items.length - videos;
  const all = [count(photos, "photo"), count(videos, "video")].filter(Boolean).join(" and ");
  return items.length === 1 ? `${all} sent` : `All ${all} sent`;
};
const count = (n, word) => n > 0 && `${n} ${word}${n === 1 ? "" : "s"}`;
const toGo = (s) => [count(s.photosLeft, "photo"), count(s.videosLeft, "video")].filter(Boolean).join(" and ");

function Sending({ up, trip, maker, onAdd, onBack }) {
  const { items, stats, busy, retry } = up;
  const bad = items.filter((i) => i.status === "error");
  const offline = busy && stats.paused > 0;
  const full = bad.find((i) => /Drive is full/.test(i.error));
  const closed = bad.find((i) => /Uploads are closed/.test(i.error));
  const again = <button className="btn wide" onClick={() => bad.forEach((i) => retry(i.id))}><RotateCcw size={22} aria-hidden="true" />Try again</button>;
  const see = (kind = "s") => <button className={`btn wide ${kind}`} onClick={onBack}>{!kind && <ArrowRight size={22} aria-hidden="true" />}See the trip</button>;
  const more = <button className="btn s wide" onClick={onAdd}><Plus size={22} aria-hidden="true" />Add more</button>;
  const near = items.findIndex((i) => i.status !== "done");
  const page = (body, buttons) => (
    <div className="full">
      <div className="top"><button className="btn s low" onClick={onBack}><ChevronLeft size={22} aria-hidden="true" />Back</button><span className="slab cut">{trip.name}</span></div>
      {body}
      <div className="low-part">{buttons}</div>
    </div>
  );

  if (offline) {
    return page(
      <Empty who="mountain" title="No internet" text="It starts again by itself."><div style={{ width: "min(342px, 100%)" }}><div className="meter"><i style={{ width: `${stats.fraction * 100}%` }} /></div><p className="num" style={{ marginTop: 12 }}>{stats.done} of {photoCount(stats.count)} are safe</p></div></Empty>, see()
    );
  }
  if (busy) {
    const around = 2 * Math.PI * 100;
    return page(
      <div className="mid">
        <div className="ring" role="progressbar" aria-valuenow={Math.round(stats.fraction * 100)} aria-label="Sending photos">
          <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="100" /><circle cx="110" cy="110" r="100" strokeDasharray={around} strokeDashoffset={around * (1 - stats.fraction)} /></svg>
          <div><span className="slab num">{stats.done}</span><span className="muted num">of {stats.count} sent</span></div>
        </div>
        <div className="words"><h2 className="num" style={{ fontSize: 30 }}>{toGo(stats)} to go</h2><p className="muted">Keep this page open</p></div>
        <div className="sent">{items.slice(Math.max(0, Math.min(near - 3, items.length - 8)), Math.max(8, near + 5)).map((i) => <Thumb key={i.id} item={i} />)}</div>
      </div>, <>{more}{see("q")}</>
    );
  }
  if (full) return page(<Empty who="mountain" title={trip.isOwner ? "Your Drive is full" : `${maker}’s Drive is full`} text={trip.isOwner ? "Your photos are still on your phone. Make space in Google Drive." : `Your photos are still on your phone. Ask ${maker} to make space.`} />, <>{again}{see()}</>);
  if (closed) return page(<Empty who="cloud" title="Adding is off" text={trip.isOwner ? "Turn on “Friends can add” in Options." : `${maker} closed this album. You can still look and save.`} />, see(""));
  if (bad.length) {
    return page(
      <Empty who="mountain" title={`${photoCount(bad.length)} not sent`} text="They are still on your phone."><ul className="small" style={{ maxWidth: 342 }}>{bad.slice(0, 4).map((i) => <li key={i.id}><span className="strong">{i.name}</span>: {i.error}</li>)}</ul></Empty>, <>{again}{see()}</>
    );
  }
  return page(
    <Empty who="sun" title={sentWords(items)} text={stats.saved > 1e6 ? `You saved ${formatBytes(stats.saved)} of mobile data.` : null} />, <>{see("")}{more}</>
  );
}
