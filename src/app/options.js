"use client";
// Options of one trip, only for its maker.
import { useState } from "react";
import { ChevronLeft, ChevronRight, Clock, HardDrive, Image as ImageIcon, Link as LinkIcon, Lock, Share2, Trash2, Upload, Users } from "lucide-react";
import { Ask, Layer, Person, api, formatBytes, howMany } from "./ui";
import { CoverUpload, Looks } from "./ticket";

const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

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
  const row = (Icon, label, small, onClick, rest) => <button className="item" onClick={onClick} {...rest}><i><Icon size={22} aria-hidden="true" /></i><span className="grow">{label}{small && <small>{small}</small>}</span>{rest?.role === "switch" ? <span className="switch" /> : <ChevronRight size={22} aria-hidden="true" />}</button>;

  if (page === "delete") return <Ask danger title={`Delete ${trip.name}?`} text="The link stops. All photos and videos go to your Google Drive bin, and you can get them back for 30 days." yes="Delete trip" no="Keep trip" onClose={onClose} onYes={async () => { await api(`/api/trips/${trip.id}`, { method: "DELETE" }); onDeleted(); }} />;
  if (page === "newLink") return <Ask title="Make a new link?" text="The old link stops. Friends who joined can open the album again with the new link." yes="Make a new link" no="Cancel" onClose={onClose} onYes={() => change({ newLink: true })} />;
  if (page === "pin") {
    return (
      <Layer label="Secret code" onClose={onClose}>
        <form onSubmit={(e) => { e.preventDefault(); save({ pin }, "Secret code saved"); }}>
          <div className="sheet-in"><h2>Secret code</h2><p className="muted">Friends must type this code before they can join. Without it, anyone with the link can join.</p>
            <div className="field"><label htmlFor="op">Code, 4 to 8 digits</label><input id="op" data-focus inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} /></div>
            {problem}<button className="btn wide" disabled={busy || !/^\d{4,8}$/.test(pin)}>Save</button>{cancel}</div>
        </form>
      </Layer>
    );
  }
  if (page === "ends") {
    return (
      <Layer label="Link ends" onClose={onClose}>
        <form onSubmit={(e) => { e.preventDefault(); const [y, m, d] = ends.split("-").map(Number); save({ expiresAt: new Date(y, m - 1, d, 23, 59, 59).toISOString() }, "Saved"); }}>
          <div className="sheet-in"><h2>When does the link end?</h2><p className="muted">After that day nobody can join or add anything.</p>
            <div className="field"><label htmlFor="oe">Last day</label><input id="oe" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
            {problem}<button className="btn wide" disabled={busy || !ends}>Save</button>
            {trip.expiresAt && <button type="button" className="btn s wide" disabled={busy} onClick={() => save({ expiresAt: null }, "The link does not end")}>Never</button>}{cancel}</div>
        </form>
      </Layer>
    );
  }
  if (page === "cover") {
    const done = (problem) => { setSending(false); problem ? setError(problem) : save({ look: "photo" }, "Ticket saved"); };
    return (
      <Layer label="Cover and ticket" onClose={onClose}>
        <div>
          <h2>Pick a picture</h2>
          <Looks trip={ticket} onPick={(p) => setTicket({ ...ticket, ...p })} />
          {ticket.look === "photo" && <p className="small muted">Everyone with the link can see this photo. It is also added to the album.</p>}
          {problem}
          <button className="btn wide" disabled={busy || sending || (ticket.look === trip.look && !ticket.file)} onClick={() => (ticket.look === "photo" && ticket.file ? (setError(null), setSending(true)) : save({ look: ticket.look }, "Ticket saved"))}>{sending ? "Sending your photo…" : "Save"}</button>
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
          {friends.length ? <div className="list">{friends.map((m) => <div key={m.id} className="item"><Person name={m.name} i={m.i} /><span className="grow cut">{m.name}<small className="num">{howMany(m.files - m.videos, m.videos)}</small></span></div>)}</div> : <p className="muted">Nobody joined yet. Send the link.</p>}
          <button className="btn s wide" data-focus onClick={() => open("options")}>Back</button></div>
      </Layer>
    );
  }
  return (
    <Layer kind="sheet whole" label="Options" onClose={onClose}>
      <div style={{ gap: 0 }}>
        <div className="row" style={{ marginBottom: 8 }}><button className="btn s low only-phone" onClick={onClose}><ChevronLeft size={22} aria-hidden="true" />Back</button><h2 className="cut">{trip.name}</h2></div>
        {row(Share2, "Share trip", null, () => open("share"), { "data-focus": "" })}
        {row(Upload, "Friends can add", trip.uploadsOpen ? "Photos and videos" : "Off: nobody can add anything now", () => save({ uploadsOpen: !trip.uploadsOpen }), { role: "switch", "aria-checked": trip.uploadsOpen, disabled: busy })}
        {row(Lock, "Secret code", trip.hasPin ? "Friends need the code to join" : "Off: anyone with the link can join", () => (trip.hasPin ? save({ pin: null }) : open("pin")), { role: "switch", "aria-checked": trip.hasPin, disabled: busy })}
        {row(Users, friends.length === 1 ? "1 friend" : `${friends.length} friends`, null, () => open("friends"))}
        <div className="item"><i><HardDrive size={22} aria-hidden="true" /></i><span className="grow">Size<small className="num">{trip.files ? `${formatBytes(trip.storedBytes)} in your Google Drive, ${howMany(trip.files - trip.videos, trip.videos)}` : "Nothing in your Google Drive yet"}</small></span></div>
        {row(ImageIcon, "Cover and ticket", null, () => open("cover"))}
        {row(Clock, "Link ends", trip.expiresAt ? day(trip.expiresAt) : "Never", () => open("ends"))}
        {row(LinkIcon, "New link", "The old link stops", () => open("newLink"))}
        {problem}
        <hr className="line" />
        {row(Trash2, "Delete trip", null, () => open("delete"), { className: "item d" })}
        <button className="btn s wide only-wide" style={{ marginTop: 12 }} onClick={onClose}>Close</button>
      </div>
    </Layer>
  );
}
