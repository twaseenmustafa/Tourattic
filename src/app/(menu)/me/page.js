"use client";
import { useEffect, useState } from "react";
import { Folder, ImagePlus, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Person, api, formatBytes, useKept } from "../../ui";
import { DriveMeter, driveLeft, useMe } from "../../menu";

// Me: a card that feels like your own (a trip photo on top, what you have made), then Drive space and the rest.
export default function Me() {
  const me = useMe();
  const [error, setError] = useState(null);
  const { data, error: noTrips } = useKept("/api/trips");
  const trips = data?.trips || (noTrips ? [] : null);
  const [pick, setPick] = useState(0);
  useEffect(() => setPick(Number(localStorage.getItem("tvMeCover")) || 0), []);
  const left = driveLeft(me);
  const covers = (trips || []).filter((t) => t.cover);
  const cover = covers.length ? covers[pick % covers.length] : null;
  const next = () => { const n = (pick + 1) % covers.length; setPick(n); localStorage.setItem("tvMeCover", n); };
  const videos = (trips || []).reduce((n, t) => n + t.videos, 0);
  const photos = (trips || []).reduce((n, t) => n + t.files, 0) - videos;
  const friends = new Set((trips || []).flatMap((t) => t.members.filter((m) => !m.isMaker).map((m) => m.name.trim().toLowerCase()))).size;
  const signOut = () => api("/api/auth/logout", { method: "POST" }).then(async () => {
    await globalThis.caches?.delete("photos").catch(() => {}); // opened photos do not stay behind
    location.assign("/");
  }, (err) => setError(err.message));
  return (
    <div className="me">
      <header className="page-title"><h1>Me</h1></header>
      {me?.email && (
        <>
          <section className="me-card" aria-label="You">
            <div className="band">
              {cover && <img src={`/api/t/${cover.code}/media/${cover.cover}?v=mid`} alt="" />}
              {covers.length > 1 && <button className="btn n low" onClick={next}><ImagePlus size={20} aria-hidden="true" />Change photo</button>}
            </div>
            <div className="who">
              <Person name={me.name || me.email} size={88} />
              <h2 className="cut">{me.name || "You"}</h2>
              <p className="muted cut">{me.email}</p>
            </div>
            <dl className="stats num">
              <div><dd>{trips ? trips.length : "–"}</dd><dt>{trips?.length === 1 ? "Trip" : "Trips"}</dt></div>
              <div><dd>{trips ? photos : "–"}</dd><dt>{photos === 1 ? "Photo" : "Photos"}</dt></div>
              <div><dd>{trips ? videos : "–"}</dd><dt>{videos === 1 ? "Video" : "Videos"}</dt></div>
              <div><dd>{trips ? friends : "–"}</dd><dt>{friends === 1 ? "Friend" : "Friends"}</dt></div>
            </dl>
          </section>
          {left !== null && <div className="space-card"><div className="row between"><h2 className="num">{formatBytes(left)} left</h2><span className="small muted">Google Drive</span></div><DriveMeter me={me} /><p className="small muted">Photos and videos go to your own Drive. Only you and your friends see them.</p></div>}
          <div className="list">
            {me.drive && <a className="item" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer"><i><Folder size={22} aria-hidden="true" /></i>Open Google Drive</a>}
            <Link className="item" href="/privacy"><i><ShieldCheck size={22} aria-hidden="true" /></i>Privacy</Link>
          </div>
          <hr className="line" />
          <div className="list"><button className="item d" onClick={signOut}><i><LogOut size={22} aria-hidden="true" /></i>Sign out</button></div>
        </>
      )}
      {(error || (me?.error && !me.signedOut)) && <p className="error" role="alert">{error || me.error}</p>}
    </div>
  );
}
