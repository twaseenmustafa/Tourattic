"use client";
// Make a trip: one question at a time, while the ticket fills in. Full page on a phone, a window on a computer.
import { useState } from "react";
import { ChevronLeft, ChevronRight, Mountain, X } from "lucide-react";
import { Layer, api, longDay } from "./ui";
import { Looks, Ticket, TinyTicket, lookStyle } from "./ticket";

const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

// First tap: first day. Second tap: last day. A tap after that starts again.
function Month({ from, to, onPick }) {
  const [at, setAt] = useState(() => { const d = from ? new Date(from) : new Date(); return [d.getFullYear(), d.getMonth()]; });
  const [y, m] = at;
  const turn = (n) => { const d = new Date(Date.UTC(y, m + n, 1)); setAt([d.getUTCFullYear(), d.getUTCMonth()]); };
  const title = new Date(Date.UTC(y, m, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const pick = (d) => onPick(from && !to && d >= from ? { startsOn: from, endsOn: d } : { startsOn: d, endsOn: null });
  const now = new Date();
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const toToday = () => { setAt([now.getFullYear(), now.getMonth()]); pick(today); };
  return (
    <div>
      <div className="month-top">
        <span className="grow" aria-live="polite">{title}</span>
        <button type="button" className="today-btn" onClick={toToday}>Today</button>
        <button type="button" aria-label="Month before" onClick={() => turn(-1)}><ChevronLeft aria-hidden="true" /></button>
        <button type="button" aria-label="Month after" onClick={() => turn(1)}><ChevronRight aria-hidden="true" /></button>
      </div>
      <div className="month">
        {[..."SMTWTFS"].map((d, i) => <span key={i} aria-hidden="true">{d}</span>)}
        {Array.from({ length: new Date(Date.UTC(y, m, 1)).getUTCDay() }, (_, i) => <i key={`e${i}`} />)}
        {Array.from({ length: new Date(Date.UTC(y, m + 1, 0)).getUTCDate() }, (_, i) => {
          const d = iso(y, m, i + 1);
          const end = to || from;
          const on = from && d >= from && d <= end;
          const cls = [on && from !== end && "on", (d === from || (on && d === end)) && "edge", d === from && "from", d === end && "until", d === today && "today"].filter(Boolean).join(" ");
          return <button type="button" key={d} className={cls} aria-label={longDay(d)} aria-pressed={Boolean(on)} onClick={() => pick(d)}>{i + 1}</button>;
        })}
      </div>
      <p className="small muted month-hint">{from && !to ? "Tap the last day too, or go on for one day." : "Tap the first day, then the last day."}</p>
    </div>
  );
}

export default function MakeTrip({ from, onClose, onMade }) {
  const [step, setStep] = useState(1);
  const [back, setBack] = useState(false);
  const [t, setT] = useState({ name: "", startsOn: null, endsOn: null, look: "hills", pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (more) => setT((old) => ({ ...old, ...more }));
  const name = t.name.trim();
  const pinOk = !t.pin || /^\d{4,8}$/.test(t.pin);
  const go = (n) => { setError(null); setBack(n < step); setStep(n); };
  // The small ticket shows an answer only after its question.
  const ticket = { ...t, name, from, locked: step > 4 || (step === 4 && t.pin), look: step > 2 ? t.look : null };

  async function next(e) {
    e.preventDefault();
    if (step < 5) return (step !== 1 || name) && pinOk && go(step + 1);
    setBusy(true);
    setError(null);
    try {
      const { trip } = await api("/api/trips", { method: "POST", body: { name, startsOn: t.startsOn, endsOn: t.endsOn, pin: t.pin, look: t.look === "photo" ? "hills" : t.look } });
      onMade(trip, t.look === "photo" ? { look: "photo", file: t.file, photo: t.photo } : null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const Back = (
    <button type="button" className="btn s low" onClick={() => (step === 1 ? onClose() : go(step - 1))}>
      {step === 1 ? <X size={22} aria-hidden="true" /> : <ChevronLeft size={22} aria-hidden="true" />}{step === 1 ? "Cancel" : "Back"}
    </button>
  );
  const skip = (step === 2 && !t.startsOn) || (step === 4 && !t.pin);
  const Next = (
    <button className={`btn wide ${skip ? "s" : ""}`} disabled={busy || (step === 1 && !name) || (step === 4 && !pinOk)}>
      {busy ? "Making your trip…" : step === 5 ? "Make a trip" : skip ? "Skip" : "Continue"}
    </button>
  );

  return (
    <Layer kind="page-layer wide" label="Make a trip" onClose={onClose}>
      <div>
        <form className={`make ${step === 5 ? "last" : step === 1 || step === 4 ? "typed" : ""}`} style={lookStyle(t)} onSubmit={next} noValidate>
          <div className="top between">
            <span className="only-phone">{Back}</span>
            <div className={`trail ${step === 5 ? "done" : ""}`} role="img" aria-label={`Step ${step} of 5`}>
              <div className="way"><i style={{ transform: `scaleX(${step / 5})` }} /><b><Mountain size={18} aria-hidden="true" /></b></div>{step} of 5
            </div>
          </div>
          <div className="answer">
            {step < 5 && <div className="only-phone"><TinyTicket trip={ticket} /></div>}
            <div key={step} className={`ask ${back ? "back" : ""}`}>
              {step === 1 && (
                <>
                  <h2>Where did you go?</h2>
                  <div className="field"><label htmlFor="tn">Trip name</label><input id="tn" data-focus autoFocus value={t.name} maxLength={80} autoComplete="off" enterKeyHint="next" onChange={(e) => set({ name: e.target.value })} /></div>
                </>
              )}
              {step === 2 && <><h2>Which days?</h2><Month from={t.startsOn} to={t.endsOn} onPick={set} /></>}
              {step === 3 && (
                <>
                  <h2>Pick a picture</h2>
                  <Looks trip={t} onPick={set} />
                  {t.look === "photo" && <p className="small muted">Everyone with the link can see this photo.</p>}
                </>
              )}
              {step === 4 && (
                <>
                  <div className="row"><h2>Secret code</h2><span className="tag">Optional</span></div>
                  <div className="field">
                    <label htmlFor="tp">Friends type it to join</label>
                    <input id="tp" autoFocus inputMode="numeric" maxLength={8} value={t.pin} placeholder="4 to 8 numbers" autoComplete="off" enterKeyHint="next" onChange={(e) => set({ pin: e.target.value.replace(/\D/g, "") })} />
                  </div>
                </>
              )}
              {step === 5 && (
                <>
                  <div className="only-phone" style={{ display: "grid", placeItems: "center", paddingTop: 12 }}><Ticket trip={ticket} /></div>
                  <div className="only-wide stack" style={{ gap: 12 }}><h2 style={{ fontSize: 40 }}>Your ticket is ready</h2><p className="muted">Make the trip, then send it to your friends.</p></div>
                </>
              )}
            </div>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
          <div className="end-row"><span className="only-wide" style={{ display: "contents" }}>{Back}</span>{Next}</div>
          <div className={`side ${step > 2 ? "look" : ""}`}>{step > 2 ? <Ticket trip={ticket} /> : <TinyTicket trip={ticket} />}</div>
        </form>
      </div>
    </Layer>
  );
}
