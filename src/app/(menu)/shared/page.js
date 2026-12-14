"use client";
import { useCallback, useEffect, useState } from "react";
import { Empty, Person, api } from "../../ui";
import { TripBones, TripCard } from "../card";

export default function Shared() {
  const [trips, setTrips] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => api("/api/shared").then((d) => setTrips(d.trips), (err) => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <header className="page-title"><h1>Shared</h1></header>
      {trips ? (
        trips.length ? <div className="trips">{trips.map((t, i) => <TripCard key={t.id} trip={t} i={i} text={`From ${t.from || "a friend"}`}><Person name={t.from} i={i} /></TripCard>)}</div>
          : <Empty art="waiting" title="Nothing here yet" text="Open a friend’s link. The trip will stay here." />
      ) : error ? <Empty art="looking" title="This page did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty> : <TripBones />}
    </>
  );
}
