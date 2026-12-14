import { photoCount } from "../ui";

const TINTS = ["var(--mist)", "var(--dusk)", "var(--moss)", "var(--butter)"];

// One trip: its photo fills the card, the name sits on glass. The whole card opens the trip.
export const TripCard = ({ trip, i, text, children }) => (
  <article className="trip" style={{ "--tint": TINTS[i % 4] }}>
    <img src={trip.cover ? `/api/t/${trip.code}/media/${trip.cover}?v=mid` : `/art/ticket-${trip.look === "photo" ? "hills" : trip.look}.svg`} alt="" loading="lazy" onError={(e) => { if (!e.target.src.endsWith(".svg")) e.target.src = "/art/ticket-hills.svg"; }} />
    <a className="open" href={`/t/${trip.code}`} aria-label={`Open ${trip.name}`} />
    <span className="glass count num" style={{ "--tint": "#fff" }}>{photoCount(trip.files)}</span>
    <div className="glass bar"><div className="grow"><h2 className="cut">{trip.name}</h2><p className="small cut">{text}</p></div>{children}</div>
  </article>
);
export const TripBones = () => <div className="trips" role="status" aria-label="Opening">{[0, 1, 2].map((i) => <div key={i} className="trip bone" />)}</div>;
