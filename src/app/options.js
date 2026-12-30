"use client";
// Options of one trip, only for its maker.
import { useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Lock, Pencil, RefreshCw, Share2, Trash2, Upload, Users } from "lucide-react";
import { Ask, Layer, Person, api, formatBytes, howMany } from "./ui";
import { CoverUpload, Looks, Picture } from "./ticket";

const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function TripOptions({ trip, page, open, onClose, onChange, onDeleted, say }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pin, setPin] = useState("");
  const [ends, setEnds] = useState("");
  const [ticket, setTicket] = useState({ look: trip.look, code: trip.code });
  const [sending, setSending] = useState(false);

  const change = async (body) => onChange((await api(`/api/trips/${trip.id}`, { method: "PATCH", body })).trip);
  async function save(body, text) {
    setBusy(true);
    setError(null);
    try {
      await change(body);
      if (text) { say(text); onClose(); }
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }
  const problem = error && <p className="error" role="alert">{error}</p>;
  const cancel = <button type="button" className="btn q wide" onClick={() => open("options")}>Cancel</button>;
  const friends = trip.members.map((m, i) => ({ ...m, i })).filter((m) => !m.isMaker);
  const row = (Icon, label, value, onClick, rest, tint = "fold") => <button className="item" onClick={onClick} {...rest}><i style={{ background: `var(--${tint})` }}><Icon size={22} aria-hidden="true" /></i><span className="grow">{label}</span>{value !== null && <span className="muted num">{value}</span>}{rest?.role === "switch" ? <span className="switch" /> : <ChevronRight size={22} aria-hidden="true" />}</button>;

  if (page === "delete") return <Ask danger title={`Delete ${trip.name}?`} text="Everything goes to your Google Drive bin. You can get it back for 30 days." yes="Delete trip" no="Keep trip" onClose={onClose} onYes={async () => { await api(`/api/trips/${trip.id}`, { method: "DELETE" }); onDeleted(); }} />;
  if (page === "newLink") return <Ask title="New link?" text="The old link stops. Send your friends the new one." yes="New link" no="Cancel" onClose={onClose} onYes={() => change({ newLink: true })} />;
  if (page === "pin") {
    return (
      <Layer label="Secret code" onClose={onClose}>
        <form onSubmit={(e) => { e.preventDefault(); save({ pin }, "Saved"); }}>
          <div className="sheet-in"><h2>Secret code</h2><p className="muted">Friends type it to join.</p>
            <div className="field"><label htmlFor="op">4 to 8 digits</label><input id="op" data-focus inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></div>
            {problem}<button className="btn wide" disabled={busy || !/^\d{4,8}$/.test(pin)}>Save</button>{cancel}</div>
        </form>
      </Layer>
    );
  }
  if (page === "ends") {
    return (
      <Layer label="Link ends" onClose={onClose}>
        <form onSubmit={(e) => { e.preventDefault(); const [y, m, d] = ends.split("-").map(Number); save({ expiresAt: new Date(y, m - 1, d, 23, 59, 59).toISOString() }, "Saved"); }}>
          <div className="sheet-in"><h2>Link ends</h2><p className="muted">After this day, nobody can join or add.</p>
            <div className="field"><label htmlFor="oe">Last day</label><input id="oe" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
            {problem}<button className="btn wide" disabled={busy || !ends}>Save</button>
            {trip.expiresAt && <button type="button" className="btn s wide" disabled={busy} onClick={() => save({ expiresAt: null }, "Saved")}>Never</button>}{cancel}</div>
        </form>
      </Layer>
    );
  }
  if (page === "cover") {
    const done = (problem) => { setSending(false); problem ? setError(problem) : save({ look: "photo" }, "Saved"); };
    return (
      <Layer label="Cover" onClose={onClose}>
        <div>
          <h2>Cover</h2>
          <Looks trip={ticket} onPick={(p) => setTicket({ ...ticket, ...p })} />
          {ticket.look === "photo" && <p className="small muted">Everyone with the link sees this photo.</p>}
          {problem}
          <button className="btn wide" disabled={busy || sending || (ticket.look === trip.look && !ticket.file)} onClick={() => (ticket.look === "photo" && ticket.file ? (setError(null), setSending(true)) : save({ look: ticket.look }, "Saved"))}>{sending ? "Sending…" : "Save"}</button>
          {cancel}
          {sending && <CoverUpload code={trip.code} file={ticket.file} onDone={done} />}
        </div>
      </Layer>
    );
  }
  if (page === "friends") {
    return (
      <Layer label="Friends" onClose={onClose}>
        <div><h2>{friends.length === 1 ? "1 friend" : `${friends.length} friends`}</h2>
          {friends.length ? <div className="list">{friends.map((m) => <div key={m.id} className="item"><Person name={m.name} i={m.i} /><span className="grow cut">{m.name}<small className="num">{howMany(m.files - m.videos, m.videos)}</small></span></div>)}</div> : <p className="muted">Nobody yet</p>}
          <button className="btn s wide" data-focus onClick={() => open("options")}>Back</button></div>
      </Layer>
    );
  }
  return (
    <Layer kind="sheet whole" label="Options" onClose={onClose}>
      <div className="options">
        <div className="row between"><button className="btn w low" onClick={onClose}><ChevronLeft size={22} aria-hidden="true" />Back</button></div>
        <button className="option-top" onClick={() => open("cover")}>
          <Picture trip={trip} />
          <span className="grow"><b className="slab two-lines">{trip.name}</b><small className="num">{howMany(trip.files - trip.videos, trip.videos)}{trip.files > 0 && ` · ${formatBytes(trip.storedBytes)}`}</small></span>
          <span className="round-mark" aria-hidden="true"><Pencil size={20} /></span><span className="sr">Change cover</span>
        </button>
        <section className="group" aria-label="Friends">
          {row(Share2, "Share", null, () => open("share"), { "data-focus": "" }, "mist")}
          {row(Users, "Friends", friends.length, () => open("friends"), null, "dusk")}
          {row(Upload, "Friends can add", null, () => save({ uploadsOpen: !trip.uploadsOpen }), { role: "switch", "aria-checked": trip.uploadsOpen, disabled: busy }, "moss")}
        </section>
        <section className="group" aria-label="Link">
          {row(Lock, "Secret code", null, () => (trip.hasPin ? save({ pin: null }) : open("pin")), { role: "switch", "aria-checked": trip.hasPin, disabled: busy }, "butter")}
          {row(Clock, "Link ends", trip.expiresAt ? day(trip.expiresAt) : "Never", () => open("ends"), null, "lilac")}
          {row(RefreshCw, "New link", null, () => open("newLink"), null, "mist")}
        </section>
        {problem}
        <section className="group">{row(Trash2, "Delete trip", null, () => open("delete"), { className: "item d" })}</section>
      </div>
    </Layer>
  );
}
