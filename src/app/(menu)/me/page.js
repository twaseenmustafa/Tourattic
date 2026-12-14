"use client";
import { useState } from "react";
import { Folder, LogOut, ShieldCheck } from "lucide-react";
import { Person, api, formatBytes } from "../../ui";
import { DriveMeter, driveLeft, useMe } from "../../menu";

export default function Me() {
  const me = useMe();
  const [error, setError] = useState(null);
  const left = driveLeft(me);
  const signOut = () => api("/api/auth/logout", { method: "POST" }).then(() => location.assign("/"), (err) => setError(err.message));
  return (
    <div style={{ maxWidth: 560 }}>
      <header className="page-title"><h1>Me</h1></header>
      {me?.email && (
        <div className="stack" style={{ gap: 16, paddingTop: 8 }}>
          <div className="row"><Person name={me.name || me.email} size={56} /><div className="grow"><p className="strong cut">{me.name}</p><p className="small muted cut">{me.email}</p></div></div>
          {left !== null && <div className="space-card"><h2 className="num">{formatBytes(left)} left</h2><DriveMeter me={me} /><p className="small muted">in your Google Drive</p></div>}
          <div className="list">
            {me.drive && <a className="item" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer"><i><Folder size={22} aria-hidden="true" /></i>Open Google Drive</a>}
            <a className="item" href="/privacy"><i><ShieldCheck size={22} aria-hidden="true" /></i>Privacy</a>
            <button className="item" onClick={signOut}><i><LogOut size={22} aria-hidden="true" /></i>Sign out</button>
          </div>
        </div>
      )}
      {(error || (me?.error && !me.signedOut)) && <p className="error" role="alert">{error || me.error}</p>}
    </div>
  );
}
