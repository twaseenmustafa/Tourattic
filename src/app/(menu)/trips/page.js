"use client";
import { useCallback, useEffect, useState } from "react";
import { Plus, Share2 } from "lucide-react";
import { Empty, api, useLayer, useToast } from "../../ui";
import { Memory } from "../../album";
import { CoverUpload, ShareTrip } from "../../ticket";
import MakeTrip from "../../make";
import { useMe } from "../../menu";
import { TripCard, TripBones } from "../card";

const friends = (t) => t.members.filter((m) => !m.isMaker).length;
const DRIVE_SIGN_IN = `/api/auth/google/start?next=${encodeURIComponent("/trips?make=1")}`;

// A trip whose days are today, one or more years ago, and which was not brought back this year yet.
function memoryOf(trips) {
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  for (const trip of trips) {
    const years = now.getFullYear() - Number(trip.startsOn?.slice(0, 4));
    const that = `${now.getFullYear() - years}${today.slice(4)}`;
    if (years > 0 && trip.cover && that >= trip.startsOn && that <= (trip.endsOn || trip.startsOn) && localStorage.getItem(`tv-memory-${trip.id}`) !== String(years)) return { trip, years };
  }
}

export default function Trips() {
  const me = useMe();
  const [trips, setTrips] = useState(null);
  const [error, setError] = useState(null);
  const [layer, open, close] = useLayer();
  const [cover, setCover] = useState(null); // the maker's own photo, on its way to Drive
  const [toast, say] = useToast();

  const load = useCallback(() => api("/api/trips").then((d) => (setTrips(d.trips), setError(null), d.trips), (err) => setError(err.message)), []);
  const make = () => (me?.drive && !me.reconnect ? open({ kind: "make" }) : location.assign(DRIVE_SIGN_IN));
  useEffect(() => {
    const busy = location.search; // just back from Google to make a trip
    load().then((list) => {
      const memory = list && memoryOf(list);
      if (!memory || busy || document.querySelector("dialog[open]")) return;
      localStorage.setItem(`tv-memory-${memory.trip.id}`, memory.years);
      open({ kind: "memory", ...memory });
    });
  }, [load]);
  useEffect(() => {
    if (!me?.drive || !new URLSearchParams(location.search).has("make")) return;
    history.replaceState(null, "", "/trips");
    open({ kind: "make" });
  }, [me]);

  const Make = <button className="btn low" onClick={make}><Plus size={22} aria-hidden="true" />Make a trip</button>;
  return (
    <>
      <header className="page-title"><h1>Trips</h1>{trips?.length > 0 && Make}</header>
      {me?.reconnect && <div className="space-card" role="status"><p><span className="strong">Google Drive is not connected.</span> Sign in again, so friends can add photos.</p><a className="btn low" href="/api/auth/google/start" style={{ alignSelf: "flex-start" }}>Sign in again</a></div>}
      {error && !trips ? <Empty art="looking" title="Your trips did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty>
        : !trips ? <TripBones />
        : trips.length === 0 ? <Empty art="together" title="Where did you go?" text="Make a trip, then send the link."><button className="btn" onClick={make}><Plus size={22} aria-hidden="true" />Make a trip</button></Empty>
        : (
          <div className="trips">
            {trips.map((t, i) => (
              <TripCard key={t.id} trip={t} i={i} text={friends(t) === 1 ? "1 friend" : friends(t) ? `${friends(t)} friends` : "No friends yet"}>
                <button className="btn w low" aria-label={`Share ${t.name}`} onClick={() => open({ kind: "share", trip: t })}><Share2 size={22} aria-hidden="true" />Share</button>
              </TripCard>
            ))}
          </div>
        )}

      {layer?.kind === "make" && (
        <MakeTrip from={me?.name?.split(" ")[0]} onClose={close} onMade={(trip, own) => {
          if (own) setCover({ code: trip.code, file: own.file });
          open({ kind: "share", trip: { ...trip, ...own } });
          load();
        }} />
      )}
      {layer?.kind === "share" && <ShareTrip trip={{ ...layer.trip, from: me?.name?.split(" ")[0] }} onClose={close} />}
      {layer?.kind === "memory" && <Memory trip={layer.trip} years={layer.years} onClose={close} />}
      {cover && <CoverUpload code={cover.code} file={cover.file} onDone={(problem) => { setCover(null); problem ? say(`Your ticket photo was not saved. ${problem}`) : load(); }} />}
      {toast}
    </>
  );
}
