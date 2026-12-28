import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, Plus } from "lucide-react";
import { Brand } from "./ui";
import { TinyTicket } from "./ticket";
import { Count, Gather, Glide, Loupe } from "./home";
import { Crew } from "./crew/crew";
import { currentOwnerId } from "./lib/server/session";
import { shareOrigin } from "./lib/server/trips";

const photo = (n) => `/photos/${n}.webp`;
const WALL = [70, 16, 35, 0, 5, 41, 2, 33, 45, 34, 68, 32].map(photo);
const Make = () => <Link className="btn" href="/signin"><Plus size={22} aria-hidden="true" />Make a trip</Link>;
const Giant = ({ word }) => <p className="giant" aria-hidden="true">{[...word].map((c, i) => <span key={i} style={{ "--i": i }}>{c}</span>)}</p>;
const Peek = ({ who }) => <img className="peek" src={`/crew/${who}-still.webp`} alt="" loading="lazy" width="720" height="720" />;
const Step = ({ n, who, tint, title, children }) => <li className="step rise" style={{ "--tint": tint }}><Peek who={who} /><div className="plate"><h3><b className="slab">{n}</b>{title}</h3><div className="fake" aria-hidden="true">{children}</div></div></li>;

export default async function Home() {
  if (await currentOwnerId()) redirect("/trips");
  return (
    <div className="site">
      <Glide />
      <div className="first">
        <header className="site-bar"><Brand /><Link className="btn w low" href="/signin">Log in</Link></header>
        <div className="message"><h1>Everyone’s trip photos, in one album</h1><Make /></div>
        <div className="scene"><Giant word="Together" /><Crew hello /></div>
      </div>
      <main>
        <Gather photos={WALL} friends={["cloud", "mountain", "leaf", "sun"]} />
        <section className="part">
          <h2 className="rise">Three small steps</h2>
          <ol className="steps">
            <Step n="1" who="leaf" tint="var(--moss)" title="Make a trip"><p className="strong">Trip name</p><div className="fake-input">Sajek Valley</div></Step>
            <Step n="2" who="sun" tint="var(--butter)" title="Send the link"><TinyTicket trip={{ name: "Sajek Valley", startsOn: "2026-12-12", endsOn: "2026-12-15", from: "Rafi", look: "hills", inviteUrl: shareOrigin() }} /></Step>
            <Step n="3" who="mountain" tint="var(--dusk)" title="Friends add photos & videos"><div className="three">{[16, 41, 70].map((n) => <img key={n} src={photo(n)} alt="" loading="lazy" />)}</div></Step>
          </ol>
        </section>
        <section className="part bento">
          <div className="plate many rise"><Count from={900} /><h3>900 photos? Send them all</h3></div>
          <div className="plate sharp rise"><Loupe src="/photos/crew.webp" /><h3>Sharp, even up close</h3></div>
          <div className="plate saved rise"><div className="three" aria-hidden="true">{[35, 0, 5, 2, 45, 68].map((n, i) => <img key={n} src={photo(n)} alt="" loading="lazy" style={{ "--i": i }} />)}</div><h3><Download size={26} aria-hidden="true" />Back in your gallery</h3></div>
          <div className="plate kept rise"><div><h3>Kept in your own Google Drive</h3><p>Tourattic only sees what is added here.</p></div><Crew who={1} /></div>
        </section>
      </main>
      <footer className="bye">
        <div className="message"><h2>Where to next?</h2><Make /></div>
        <div className="scene"><Giant word="Tourattic" /><Crew asleep dusk={1} /></div>
        <Link className="small" href="/privacy">Privacy</Link>
      </footer>
    </div>
  );
}
