"use client";
import { preload } from "react-dom";
import { Empty, Person, useKept } from "../../ui";
import { TripBones, TripCard } from "../card";

export default function Shared() {
  preload("/api/shared", { as: "fetch", crossOrigin: "anonymous" });
  const { data, error, load } = useKept("/api/shared");
  const trips = data?.trips;
  return (
    <>
      <header className="page-title"><h1>Shared</h1></header>
      {trips ? (
        trips.length ? <div className="trips">{trips.map((t, i) => <TripCard key={t.id} trip={t} text={`From ${t.from || "a friend"}`}><Person name={t.from} i={i} /></TripCard>)}</div>
          : <Empty who="cloud" title="Nothing here yet" text="Open a friend’s link. The trip will stay here." />
      ) : error ? <Empty who="mountain" title="This page did not open" text={error}><button className="btn" onClick={load}>Try again</button></Empty> : <TripBones />}
    </>
  );
}
