import { fit, photoCount } from "../ui";

// One trip: its photo fills the card, and its foot melts into a soft blur under the name. The whole card opens the trip.
export const TripCard = ({ trip, text, children }) => (
  <article className="trip">
    <img src={trip.cover ? `/api/t/${trip.code}/media/${trip.cover}?v=mid` : `/art/ticket-${trip.look === "photo" ? "hills" : trip.look}.svg`} alt="" loading="lazy" onError={(e) => { if (!e.target.src.endsWith(".svg")) e.target.src = "/art/ticket-hills.svg"; }} />
    <img className="soft" aria-hidden="true" src={trip.cover ? `/api/t/${trip.code}/media/${trip.cover}?v=thumb` : `/art/ticket-${trip.look === "photo" ? "hills" : trip.look}.svg`} alt="" loading="lazy"  onError={(e) => { if (!e.target.src.endsWith(".svg")) e.target.src = "/art/ticket-hills.svg"; }} />
    <a className="open" href={`/t/${trip.code}`} aria-label={`Open ${trip.name}`} />
    <span className="count num"><i aria-hidden="true" />{photoCount(trip.files)}</span>
    <div className="bar"><div className="grow"><h2 className="two-lines" style={fit(trip.name)}>{trip.name}</h2><p className="small cut">{text}</p></div>{children}</div>
  </article>
);
export const TripBones = () => <div className="trips" role="status" aria-label="Opening">{[0, 1, 2].map((i) => <div key={i} className="trip bone" />)}</div>;
