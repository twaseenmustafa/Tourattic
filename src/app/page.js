import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { Brand, Person } from "./ui";
import { DayCard } from "./album";
import { TinyTicket } from "./ticket";
import { currentOwnerId } from "./lib/server/session";
import { shareOrigin } from "./lib/server/trips";

const photo = (n) => `/photos/${n}.webp`;
const Print = ({ n, at }) => <div className={`print ${at || ""}`}><img src={photo(n)} alt="" /></div>;
const Make = () => <a className="btn" href="/signin"><Plus size={22} aria-hidden="true" />Make a trip</a>;
const Step = ({ n, tint, title, text, children }) => <li className="step" style={{ "--tint": tint }}><div><b className="slab">{n}</b><h3>{title}</h3><p>{text}</p></div><div className="fake" aria-hidden="true">{children}</div></li>;

export default async function Home() {
  if (await currentOwnerId()) redirect("/trips");
  return (
    <div className="site">
      <div className="welcome">
        <header className="site-bar"><Brand /><a className="btn w low" href="/signin">Log in</a></header>
        <div className="message">
          <h1>Everyone’s trip photos, in one album</h1>
          <p>Send one link. Friends add their photos.</p>
          <Make />
        </div>
        <div aria-hidden="true">
          <div className="hill" />
          <Print n={5} at="a" /><Print n={16} at="b" /><Print n={45} at="c" /><Print n={70} at="e" />
          <img className="friends-art" src="/art/together.svg" width="960" height="420" alt="" />
        </div>
      </div>
      <main>
        <section className="part">
          <h2>Three small steps</h2>
          <ol className="steps" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            <Step n="1" tint="var(--dusk)" title="Make a trip" text="Give it a name."><div><p className="small strong">Trip name</p><div className="fake-input">Sajek Valley</div></div><span className="btn">Continue</span></Step>
            <Step n="2" tint="var(--butter)" title="Send the link" text="Friends open it and join."><TinyTicket trip={{ name: "Sajek Valley", startsOn: "2026-12-12", endsOn: "2026-12-15", from: "Rafi", look: "hills", inviteUrl: shareOrigin() }} /></Step>
            <Step n="3" tint="var(--moss)" title="Fill the album" text="Everyone adds their own photos."><div className="prints">{[[33, "R"], [0, "N"], [41, "T"]].map(([n, who], i) => <div key={n}><Print n={n} /><Person name={who} i={i} /></div>)}</div></Step>
          </ol>
        </section>
        <section className="part beside">
          <div className="stack" style={{ gap: 12 }}><h2>A story for every day</h2><p className="muted">Made from that day’s photos.</p></div>
          <div className="days">{[["Day 1", "12 Dec", [2, 35, 0]], ["Day 2", "13 Dec", [33, 34, 5]], ["Day 3", "14 Dec", [16, 41, 68]]].map(([title, text, list], i) => <DayCard key={title} i={i} title={title} text={text} photos={list.map(photo)} />)}</div>
        </section>
        <section className="part">
          <div className="card">
            <img src="/art/jumping.svg" width="252" height="280" alt="" />
            <div><h2>The photos stay yours</h2><p className="muted">They are kept in your own Google Drive. Tourattic only sees photos added here.</p><Make /></div>
          </div>
        </section>
      </main>
      <footer><Brand /><a className="btn q low" href="/privacy">Privacy</a></footer>
    </div>
  );
}
