import Link from "next/link";
import { ask, fit, howMany } from "../ui";

// The album's list is asked for as soon as a finger or the mouse is on the card, so it is often there when the album opens.
// One trip: its photo fills the card, and its foot melts into a soft blur under the name. The whole card opens the trip.
export const TripCard = ({ trip, text, children }) => (
  <article className="trip">
    <img src={trip.cover ? `/api/t/${trip.code}/media/${trip.cover}?v=mid` : `/art/ticket-${trip.look === "photo" ? "hills" : trip.look}.svg`} alt="" loading="lazy" onError={(e) => { if (!e.target.src.endsWith(".svg")) e.target.src = "/art/ticket-hills.svg"; }} />
    <img className="soft" aria-hidden="true" src={trip.cover ? `/api/t/${trip.code}/media/${trip.cover}?v=thumb` : `/art/ticket-${trip.look === "photo" ? "hills" : trip.look}.svg`} alt="" loading="lazy"  onError={(e) => { if (!e.target.src.endsWith(".svg")) e.target.src = "/art/ticket-hills.svg"; }} />
    <Link className="open" href={`/t/${trip.code}`} prefetch aria-label={`Open ${trip.name}`} onPointerDown={() => ask(`/api/t/${trip.code}/media`).catch(() => {})} />
    <span className="count num"><i aria-hidden="true" />{howMany(trip.files - trip.videos, trip.videos)}</span>
    <div className="bar"><div className="grow"><h2 className="two-lines" style={fit(trip.name)}>{trip.name}</h2><p className="small cut">{text}</p></div>{children}</div>
  </article>
);
export const TripBones = () => <div className="trips" role="status" aria-label="Opening">{[0, 1, 2].map((i) => <div key={i} className="trip bone" />)}</div>;
