"use client";
import { useEffect, useState } from "react";
import { Plus, Share2 } from "lucide-react";
import { Early, Empty, api, useKept, useLayer } from "../../ui";
import { Memory } from "../../album";
import { ShareTrip } from "../../ticket";
import MakeTrip from "../../make";
import { useMe } from "../../menu";
import { sendFiles } from "../../hooks/uploads";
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
  const { data, error, load } = useKept("/api/trips");
  const trips = data?.trips;
  const [layer, open, close] = useLayer();

  const make = () => (me?.drive && !me.reconnect ? open({ kind: "make" }) : location.assign(DRIVE_SIGN_IN));
  useEffect(() => {
    // With an address like ?make=1 they are just back from Google to make a trip.
    const memory = trips && memoryOf(trips);
    if (!memory || location.search || document.querySelector("dialog[open]")) return;
    localStorage.setItem(`tv-memory-${memory.trip.id}`, memory.years);
    open({ kind: "memory", ...memory });
  }, [trips]);
  useEffect(() => {
    if (!me?.drive || !new URLSearchParams(location.search).has("make")) return;
    history.replaceState(null, "", "/trips");
    open({ kind: "make" });
  }, [me]);

  // The ticket opens at once and gets its link a second later. The photo goes with the site's other files, so nobody waits for it.
  const [made, setMade] = useState({});
  async function create(draft) {
    open({ kind: "share", trip: draft });
    const { name, startsOn, endsOn, look, file } = draft;
    const photo = look === "photo";
    try {
      const { trip } = await api("/api/trips", { method: "POST", body: { name, startsOn, endsOn, look: photo ? "hills" : look } });
      if (photo) sendFiles([file], { code: trip.code, name, maker: "You", isOwner: true }, { cover: true });
      setMade({ draft, trip: { ...trip, look, photo: draft.photo } });
    } catch (err) {
      if (location.pathname === "/trips") open({ kind: "make", draft, error: err.message });
    }
    load();
  }

  const Make = <button className="btn low" onClick={make}><Plus size={22} aria-hidden="true" />Make a trip</button>;
  return (
    <>
      <Early url="/api/trips" />
      <header className="page-title"><h1>Trips</h1>{trips?.length > 0 && Make}</header>
      {me?.reconnect && <div className="space-card" role="status"><p><span className="strong">Google Drive is not connected.</span> Sign in again, so friends can add photos and videos.</p><a className="btn low" href="/api/auth/google/start" style={{ alignSelf: "flex-start" }}>Sign in again</a></div>}
      {error && !trips ? <Empty who="mountain" title="Your trips did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty>
        : !trips ? <TripBones />
        : trips.length === 0 ? <Empty who="everyone" title="Where did you go?" text="Make a trip, then send the link."><button className="btn" onClick={make}><Plus size={22} aria-hidden="true" />Make a trip</button></Empty>
        : (
          <div className="trips">
            {trips.map((t, i) => (
              <TripCard key={t.id} trip={t} text={friends(t) === 1 ? "1 friend" : friends(t) ? `${friends(t)} friends` : "No friends yet"}>
                <button className="btn w low" aria-label={`Share ${t.name}`} onClick={() => open({ kind: "share", trip: t })}><Share2 size={22} aria-hidden="true" />Share</button>
              </TripCard>
            ))}
          </div>
        )}

      {layer?.kind === "make" && (
        <MakeTrip from={me?.name?.split(" ")[0]} draft={layer.draft} error={layer.error} onClose={close} onMake={create} />
      )}
      {layer?.kind === "share" && <ShareTrip trip={{ ...(layer.trip === made.draft ? made.trip : layer.trip), from: me?.name?.split(" ")[0] }} onClose={close} />}
      {layer?.kind === "memory" && <Memory trip={layer.trip} years={layer.years} onClose={close} />}
    </>
  );
}
