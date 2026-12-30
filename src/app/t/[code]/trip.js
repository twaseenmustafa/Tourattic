"use client";
// One trip link, for everyone: the invitation first, then the album. The maker of the trip also gets Share and Options.
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Calendar, Check, ChevronLeft, ChevronRight, CircleCheck, Download, FolderArchive, Link as LinkIcon, Lock, Plus, RotateCcw, Settings, Share2, Smartphone, X } from "lucide-react";
import { Brand, Empty, GoogleG, Layer, Person, api, ask, countOf, fit, formatBytes, howMany, isVideo, lastAnswer, longDay, useAgain, useKept, useToast, weekday } from "../../ui";
import { DayCards, DayPart, Friends, Story, Viewer, keepPlace, usePhotoLayer, usePhotoSize, useStill } from "../../album";
import { Picture, ShareTrip } from "../../ticket";
import { Crew } from "../../crew/crew";
import { Menu } from "../../menu";
import { TripOptions } from "../../options";
import { FileInput, showSending } from "../../uploads";
import { FromDrive } from "../../fromdrive";
import { forget, moveUploads, useArrived, useUploads, withLook } from "../../hooks/uploads";
import { albumDays, dateRange, driveLink } from "../../utils/tripLogic";
import { startZip } from "../../hooks/zips";
import { planZip, saveBlob, worker } from "../../utils/zipDownload";
import { isApplePhone, isInApp, isMobile, savesByShare } from "../../utils/device";
import { download, getFiles, shareFiles } from "../../utils/saveFile";

const first = (name) => (name || "Your friend").split(" ")[0];
const FRIEND_ERRORS = { access_denied: "Google sign-in was stopped. You can try again, or join with only a name." };

const opened = new Set(); // trips this tab has shown: coming back, what the server sent along may be old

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
    const old = opened.has(code) || new URL(performance.getEntriesByType("navigation")[0]?.name || location.href).pathname !== location.pathname;
    opened.add(code);
    if (!given || old) load(q.has("google"));
  }, [given, code, load]);

  if (error?.status === 404 || (trip?.expired && !trip.member && !trip.isOwner)) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="This link ended" text="Ask your friend to send a new one." /></div>;
  if (error) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="The album did not open" text={error.message}><button className="btn" onClick={() => load()}>Try again</button></Empty></div>;
  if (!trip) return <Opening />;
  if (!trip.member && !trip.isOwner) return <Invitation code={code} trip={trip} error={authError} onJoined={load} />;
  return <Album code={code} trip={trip} reload={load} />;
}

export function Opening() {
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
      <div className="cover"><Picture trip={{ ...trip, code }} />{trip.files > 0 && <span className="glass count">{howMany(trip.files - trip.videos, trip.videos)}</span>}</div>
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
          <p className="small">Join to see all photos and videos, and add yours</p>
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
  const { data, at, error, load } = useKept(`/api/t/${code}/media`);
  const [own, setOwn] = useState(() => lastAnswer("/api/trips").data?.trips.find((t) => t.code === code)); // the maker's own details of this trip, for Share and Options
  const [person, setPerson] = useState(null);
  const [picks, setPicks] = useState(null); // Set of ids while picking photos
  const [gone, setGone] = useState(() => new Set()); // deleted a moment ago
  const [size, pinch, Zoom] = usePhotoSize();
  const { layer, open, close, openPhoto, seen } = usePhotoLayer();
  const [toast, say] = useToast();
  const router = useRouter();
  const files = useRef(null);
  const sending = useUploads((u) => u.items.some((i) => i.code === code && i.status !== "done" && i.status !== "error"));
  const arrived = useArrived(code);

  const loadOwn = useCallback(() => { if (trip.isOwner) ask("/api/trips", true).then(({ data }) => setOwn(data.trips.find((t) => t.code === code)), () => {}); }, [trip.isOwner, code]);
  useEffect(() => { loadOwn(); }, [loadOwn]);
  useAgain(loadOwn);

  // A Drive link pasted anywhere on the page is understood too.
  const links = trip.driveLinks && trip.uploadsOpen;
  useEffect(() => {
    if (!links || layer) return;
    const paste = (e) => { const link = e.clipboardData?.getData("text"); if (driveLink(link)) open({ kind: "drive", link }); };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  }, [links, layer, open]);

  // Made ready while people look around, so saving, stories and films start at once.
  useEffect(() => { pieces.grant(code); worker().catch(() => {}); }, [code]);

  // The server's list, with what this phone has sent or is sending. While a big photo is open nothing moves under it.
  const list = useMemo(() => {
    const known = (data?.media || []).map((m) => withLook({ ...m, code }));
    const have = new Set(known.map((m) => m.id));
    const more = arrived.filter((m) => !have.has(m.id) && !(m.at < at)); // not in a newer list: somebody deleted it
    return more.length ? [...known, ...more].sort((a, b) => (a.takenAt.slice(0, 19) < b.takenAt.slice(0, 19) ? -1 : 1)) : known;
  }, [data, at, arrived, code]);
  const still = useRef(list);
  if (!layer) still.current = list;
  const held = still.current;
  useStill(held);
  const all = useMemo(() => (gone.size ? held.filter((m) => !gone.has(m.id)) : held), [held, gone]);
  const media = useMemo(() => all.filter((m) => !m.coming), [all]);
  const people = useMemo(() => (data?.members || []).filter((m) => media.some((x) => x.memberId === m.id)), [data, media]);
  const days = useMemo(() => albumDays(all, trip.startsOn, trip.endsOn), [all, trip.startsOn, trip.endsOn]);
  const shown = useMemo(() => (person ? media.filter((m) => m.memberId === person) : media), [media, person]);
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
    if (m.coming) return picking.current || showSending();
    if (!picking.current) return openPhoto(m, el);
    setPicks((old) => { const s = new Set(old); s.has(m.id) ? s.delete(m.id) : s.add(m.id); return s; });
  }, [openPhoto]);
  const hold = useCallback((id) => !picking.current && keepPlace(() => setPicks(new Set([id])), document.querySelector(`.tile[data-id="${id}"]`)), []);
  const sentDays = useMemo(() => (all.length === media.length ? days : albumDays(media, trip.startsOn, trip.endsOn)), [days, all, media]);
  const stories = useMemo(() => sentDays.filter((d) => d.key !== "other"), [sentDays]); // a story is a day of the trip
  const cards = useMemo(() => days.filter((d) => d.key !== "other"), [days]);
  const openStory = (n) => { const i = stories.findIndex((d) => d.key === cards[n].key); i < 0 ? showSending() : open({ kind: "story", i }); };
  const dayOf = useMemo(() => Object.fromEntries(sentDays.flatMap((d) => d.list.map((m) => [m.id, d]))), [sentDays]);

  if (error && !data) return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="The album did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty></div>;
  if (!data) return <Opening />;

  const maker = first(trip.isOwner ? null : trip.ownerName);
  const Add = <button className="btn" onClick={() => (trip.uploadsOpen ? files.current.click() : open({ kind: "closed" }))}><Plus size={22} aria-hidden="true" />Add photos & videos</button>;
  const FromLink = links && <button className="btn q low" onClick={() => open({ kind: "drive" })}><LinkIcon size={22} aria-hidden="true" />From a Drive link</button>;
  const picker = person && people.find((p) => p.id === person);
  const said = (when) => [when, countOf(all)].filter(Boolean).join(" · ");
  const save = (list) => open({ kind: "save", list });
  const saveAll = () => open({ kind: "save" });
  const stop = () => keepPlace(() => setPicks(null));

  return (
    <div className={trip.isOwner ? "app own" : ""}>
      <FileInput box={files} trip={{ code, name: trip.name, maker, isOwner: trip.isOwner }} />
      {trip.isOwner && <Menu wideOnly />}
      <div>
        {picks ? (
          <div className="top pick-top"><button className="btn s low" onClick={stop}><X size={22} aria-hidden="true" />Cancel</button><h1 className="slab num" aria-live="polite">{picks.size ? `${picks.size} picked` : "Pick what you want"}</h1></div>
        ) : (
          <header className="hero">
            <div className="top">
              {trip.isOwner ? (
                <>
                  <Link className="btn w low" href="/trips"><ChevronLeft size={22} aria-hidden="true" />Back</Link>
                  <span className="row">
                    <button className="btn w low only-wide" disabled={!own} onClick={() => open({ kind: "share" })}><Share2 size={22} aria-hidden="true" />Share</button>
                    <button className="btn w low" disabled={!own} onClick={() => open({ kind: "options" })}><Settings size={22} aria-hidden="true" />Options</button>
                  </span>
                </>
              ) : <><Brand />{trip.member && <span className="row small strong"><Person name={trip.member.name} i={data.members.findIndex((m) => m.id === trip.member.id)} size={40} /><span className="only-wide">You</span></span>}</>}
            </div>
            <div className="inner">
              <div><h1 style={fit(trip.name)}>{trip.name}</h1><p aria-live="polite">{picker ? `${countOf(shown)} by ${picker.name}` : <><span className="only-phone">{said(dateRange(trip.startsOn, trip.endsOn, "short"))}</span><span className="only-wide">{said(dateRange(trip.startsOn, trip.endsOn))}</span></>}</p></div>
              {all.length > 0 && <div className="do">{Add}<button className="btn w" disabled={!media.length} onClick={saveAll}><Download size={22} aria-hidden="true" />Save all</button></div>}
              {all.length > 0 && <div className="only-wide" style={{ display: "contents" }}><DayCards days={cards} onOpen={openStory} /></div>}
            </div>
          </header>
        )}

        {all.length === 0 ? (
          sending ? <Empty who="sun" title="On their way" text="Your photos and videos come here one by one." /> : <Empty who="cloud" title="The album is empty" text="Be the first to add photos and videos.">{Add}{FromLink}</Empty>
        ) : (
          <main className={`album ${picks ? "picking" : ""}`} {...pinch}>
            {!picks && <DayCards days={cards} onOpen={openStory} />}
            {!picks && links && <div className="only-phone from-link">{FromLink}</div>}
            <div className="friends-row">
              {people.length > 1 && <Friends members={people} picked={person} onPick={showOnly} />}
              <div className="tools">{picks ? <button className="btn" disabled={!picks.size} onClick={() => save(media.filter((m) => picks.has(m.id)))}><Download size={22} aria-hidden="true" />Save {picks.size || ""}</button> : <>{FromLink}<button className="btn q low" onClick={() => keepPlace(() => setPicks(new Set()))}><CircleCheck size={22} aria-hidden="true" />Pick some</button></>}{Zoom}</div>
            </div>
            {parts.map((d) => <DayPart key={d.key} title={d.title} text={d.text} list={d.list} size={size} picks={picks} names={names} quiet={sending} onTap={tap} onHold={hold} />)}
          </main>
        )}
      </div>

      {all.length > 0 && (picks
        ? <div className="foot"><button className="btn" disabled={!picks.size} onClick={() => save(media.filter((m) => picks.has(m.id)))}><Download size={22} aria-hidden="true" />Save {picks.size || ""}</button></div>
        : <div className="foot"><button className="btn s" disabled={!media.length} onClick={saveAll}><Download size={22} aria-hidden="true" />Save</button>{Add}</div>)}

      {layer?.kind === "photo" && (
        <Viewer list={shown} start={layer.id} seen={seen} onClose={close} onGone={(id) => { forget(id); setGone((g) => new Set(g).add(id)); load(); }}
          about={(m) => ({ day: dayOf[m.id]?.title, who: names[m.memberId], i: people.findIndex((p) => p.id === m.memberId), trip: trip.name, can: trip.isOwner || m.memberId === trip.member?.id })} />
      )}
      {layer?.kind === "story" && <Story days={stories} start={layer.i} names={names} onClose={close} />}
      {layer?.kind === "save" && <Save code={code} trip={trip} all={media} list={layer.list} days={sentDays} names={names} say={say} onClose={close} onPick={() => { close(); setPicks(new Set()); }} onSaved={stop} />}
      {layer?.kind === "drive" && <FromDrive trip={{ code, name: trip.name, maker, isOwner: trip.isOwner }} link={layer.link} onClose={close} />}
      {layer?.kind === "closed" && <Layer label="Adding is off" onClose={close}><div><Closed trip={trip} maker={maker} onClose={close} /></div></Layer>}
      {own && layer?.kind === "share" && <ShareTrip trip={own} onClose={close} />}
      {own && ["options", "pin", "ends", "cover", "friends", "newLink", "delete"].includes(layer?.kind) && (
        <TripOptions trip={own} page={layer.kind} open={(kind) => open({ kind })} onClose={close} say={say}
          onChange={(t) => { setOwn(t); if (t.code !== code) { moveUploads(code, t.code); router.replace(`/t/${t.code}`); } else reload(); }} onDeleted={() => router.replace("/trips")} />
      )}
      {toast}
    </div>
  );
}

const Closed = ({ trip, maker, onClose }) => (
  <div className="mid" style={{ padding: 0 }}>
    <Crew who={0} />
    <div className="words"><h2>Adding is off</h2><p className="muted">{trip.isOwner ? "Turn on “Friends can add” in Options." : `${maker} closed this album. You can still look and save.`}</p></div>
    <button className="btn wide" data-focus onClick={onClose}>See the album</button>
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

  function zipPart(i) {
    startZip(code, parts[i]);
    setDone((s) => new Set(s).add(i));
    if (parts.length === 1) { onSaved(); onClose(); }
  }
  async function oneByOne() {
    const fits = (m) => !isApplePhone() && m.bytes <= (phone ? 40e6 : 150e6); // loaded first; a bigger one goes to the browser's downloads while it comes
    const light = target.filter(fits), list = [...light, ...target.filter((m) => !fits(m))];
    let files = getFiles(light);
    for (const [i, m] of list.entries()) {
      if (gone.current) return files.return();
      setEach(i + 1);
      try {
        i < light.length ? saveBlob((await files.next()).value, m.name) : await download(m);
      } catch {
        await download(m); // the plain way, and on with the rest
        files = getFiles(light.slice(i + 1));
      }
      await new Promise((r) => setTimeout(r, i < light.length ? 200 : 500));
    }
    if (!gone.current) finish(phone ? "Sent to your Downloads. Your gallery shows them too." : "Sent to your Downloads.");
  }
  async function prepare(i) {
    setBusy("get");
    try {
      const files = [];
      setGot({ n: 0, of: groups[i].length });
      for await (const f of getFiles(groups[i])) setGot({ n: files.push(f), of: groups[i].length });
      setReady({ i, files });
    } catch {
      say("They did not arrive. Check the internet and try again.");
    }
    setBusy(null);
  }
  async function shareReady() {
    const r = await shareFiles(ready.files);
    if (r === "closed" || r === "again") return;
    if (r === "no") return say("This phone could not save them that way. Use “As one ZIP file”.");
    if (groups[ready.i + 1]) prepare(ready.i + 1);
    else finish("Saved to your gallery.");
  }
  const toGallery = () => (gallery ? prepare(0) : oneByOne());
  const zipAll = () => (parts.length === 1 ? zipPart(0) : setZip(true));
  const way = (icon, title, text, onClick, main) => (
    <button className={`save-way ${main ? "main" : ""}`} data-focus={main || undefined} disabled={busy !== null || each !== null} onClick={onClick}>
      <i>{icon}</i><span className="grow"><b>{title}</b><small>{text}</small></span><ChevronRight size={22} aria-hidden="true" />
    </button>
  );
  const gal = way(<Smartphone size={24} aria-hidden="true" />, "To my gallery", "Photos and videos one by one, with your other photos.", toGallery, true);
  const z = way(<FolderArchive size={24} aria-hidden="true" />, "As one ZIP file", phone ? "One file with everything. Good for a computer." : "One file with everything inside. Easy to keep.", zipAll, !phone);
  const one = way(<Download size={24} aria-hidden="true" />, "One by one", "Every photo and video comes as its own file.", oneByOne, false);
  const first = phone ? [gal, z] : [z, one];

  let body;
  if (busy === "get") {
    body = <><p className="muted num" role="status">Getting {got.n} of {got.of}…</p><div className="meter"><i style={{ width: `${(got.n / got.of) * 100}%` }} /></div></>;
  } else if (ready) {
    const g = groups[ready.i], startAt = groups.slice(0, ready.i).flat().length;
    const saveAs = `Save ${g.length === 1 ? (isVideo(g[0]) ? "Video" : "Image") : `${g.length} ${g.every(isVideo) ? "Videos" : g.some(isVideo) ? "Items" : "Images"}`}`; // the words on an iPhone
    body = <>
      <p className="muted num">{groups.length > 1 ? `${startAt + 1}–${startAt + g.length} of ${target.length} are ready.` : `${countOf(g)} ready.`}</p>
      <button className="btn wide" data-focus onClick={shareReady}><Download size={22} aria-hidden="true" />Save {g.length === 1 ? "it" : `these ${g.length}`}</button>
      <p className="small muted">In the box that opens, tap “{saveAs}”.</p>
    </>;
  } else if (each !== null) {
    body = <><p className="muted num" role="status">Saving {each} of {target.length}…</p><div className="meter"><i style={{ width: `${(each / target.length) * 100}%` }} /></div><p className="small muted">If the browser asks, allow it to save many files.</p></>;
  } else if (zip) {
    body = <>
      <p className="small muted">This is big, so it comes in {parts.length} parts. Tap each one.</p>
      {parts.map((p, i) => (
        <button key={p.name} className={`btn wide ${done.has(i) ? "s" : ""}`} disabled={done.has(i)} onClick={() => zipPart(i)}>
          {done.has(i) ? <Check size={22} aria-hidden="true" /> : <Download size={22} aria-hidden="true" />}<span className="num">Part {i + 1}, {formatBytes(p.bytes)}</span>
        </button>
      ))}
    </>;
  } else if (byDay) {
    body = <div className="list">{days.map((d) => <button key={d.key} className="item" onClick={() => { setList(d.list); setByDay(false); }}><i><Calendar size={22} aria-hidden="true" /></i><span className="grow">{d.title || longDay(d.key)}<small className="num">{countOf(d.list)}, {size(d.list)}</small></span><ChevronRight size={22} aria-hidden="true" /></button>)}</div>;
  } else {
    body = <>
      <div className="save-ways">{first}</div>
      {!given && (
        <div className="list">
          {days.length > 1 && <button className="item" onClick={() => setByDay(true)}><i><Calendar size={22} aria-hidden="true" /></i><span className="grow">{list ? "Another day" : "Only one day"}</span><ChevronRight size={22} aria-hidden="true" /></button>}
          {list && <button className="item" onClick={() => setList(null)}><i><RotateCcw size={22} aria-hidden="true" /></i><span className="grow">Everything</span><ChevronRight size={22} aria-hidden="true" /></button>}
          <button className="item" onClick={onPick}><i><CircleCheck size={22} aria-hidden="true" /></i><span className="grow">Pick some</span><ChevronRight size={22} aria-hidden="true" /></button>
        </div>
      )}
    </>;
  }
  const what = list && !given ? days.find((d) => d.list === list) : null;
  return (
    <Layer label="Save to this device" onClose={onClose}>
      <div>
        <h2>{byDay ? "Which day?" : "Save"}</h2>
        {!byDay && <p className="muted num">{what ? `${what.title || longDay(what.key)}: ` : ""}{countOf(target)}, {size(target)}</p>}
        {body}
        <button className="btn q wide" onClick={onClose}>{each !== null ? "Stop" : done.size ? "Done" : "Cancel"}</button>
      </div>
    </Layer>
  );
}
