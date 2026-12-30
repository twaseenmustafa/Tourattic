"use client";
// "From a Drive link": paste it, see what is new, add it. The files go from Drive to Drive, not through this phone.
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Plus } from "lucide-react";
import { Layer, api, formatBytes, howMany } from "./ui";
import { newOnes, sendFiles } from "./hooks/uploads";
import { driveLink } from "./utils/tripLogic";

export function FromDrive({ trip, link: given = "", onClose }) {
  const [link, setLink] = useState(given);
  const [found, setFound] = useState(null); // { for, name, files, fresh, more }
  const [error, setError] = useState(null);
  const [all, setAll] = useState(false); // the duplicates too
  const id = driveLink(link)?.id;
  const now = useRef();
  now.current = id;

  // The moment a whole link is there, it is looked up. Nobody has to press anything.
  const look = async () => {
    setError(null);
    setFound(null);
    setAll(false);
    try {
      const r = await api(`/api/t/${trip.code}/drive`, { method: "POST", body: { link } });
      const fresh = await newOnes(r.files, trip.code);
      if (now.current === id) setFound({ ...r, fresh });
    } catch (err) {
      if (now.current === id) setError(err.message);
    }
  };
  useEffect(() => { if (id) look(); else { setFound(null); setError(null); } }, [id]);

  const count = (list) => { const v = list.filter((f) => f.mime.startsWith("video/")).length; return howMany(list.length - v, v); };
  const wrong = !id && link.trim().length > 3;
  const { fresh, files } = found || {};
  const twice = found && files.length - fresh.length; // in the album already, or twice in the folder
  const picked = found ? (all ? files.length : fresh.length) : 0;
  const add = (e) => {
    e.preventDefault();
    if (error) return look();
    if (!picked) return;
    if (fresh.length) sendFiles(fresh, trip);
    if (all) sendFiles(files.filter((f) => !fresh.includes(f)), trip, { keep: true });
    onClose();
  };
  return (
    <Layer label="Add from Google Drive" onClose={onClose}>
      <form onSubmit={add}>
        <div className="sheet-in">
          <h2>From Google Drive</h2>
          <div className="field">
            <label htmlFor="drive-link">Link to a folder or file</label>
            <input id="drive-link" data-focus type="url" inputMode="url" autoComplete="off" spellCheck="false" placeholder="Paste the link here" value={link} aria-invalid={wrong || Boolean(error)} aria-describedby="drive-says" onChange={(e) => setLink(e.target.value)} />
          </div>
          <div id="drive-says" className="drive-says" aria-live="polite">
            {wrong ? <p className="error"><AlertCircle size={20} aria-hidden="true" />This is not a Google Drive link.</p>
              : error ? <p className="error"><AlertCircle size={20} aria-hidden="true" />{error}</p>
              : found ? <>
                <p className="strong cut">{found.name}</p>
                <p className="muted num">{!files.length ? "No photos or videos in here." : !fresh.length ? "Everything is already in the album." : `${count(fresh)}, ${formatBytes(fresh.reduce((s, f) => s + f.size, 0))}`}</p>
                {twice > 0 && <button type="button" className="item twice-too" role="switch" aria-checked={all} onClick={() => setAll(!all)}><span className="grow num">Add {twice} {twice === 1 ? "duplicate" : "duplicates"} too<small>Left out, they take no space</small></span><span className="switch" /></button>}
                {found.more && <p className="muted">This folder is very big, so this is only a part. For the rest, paste the links of the folders inside it.</p>}
              </>
              : id ? <><div className="bone" style={{ width: 160, height: 22, borderRadius: 11 }} /><div className="bone" style={{ width: 230, height: 22, borderRadius: 11 }} /><span className="sr">Looking…</span></>
              : <p className="muted">It must be shared with “Anyone with the link”.</p>}
          </div>
          {error ? <button className="btn wide">Try again</button> : <button className="btn wide" disabled={!picked}><Plus size={22} aria-hidden="true" />{picked ? `Add ${picked === 1 ? "it" : picked}` : "Add"}</button>}
          <button type="button" className="btn q wide" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Layer>
  );
}
