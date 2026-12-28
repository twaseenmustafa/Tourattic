"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Images, Mountain, User, Users } from "lucide-react";
import { Brand, api, ask, formatBytes, lastAnswer } from "./ui";

// The signed-in account. Asked once, then shared by the pages.
let asked;
export function useMe() {
  const [me, setMe] = useState(null);
  useEffect(() => {
    asked ||= api("/api/me");
    asked.then(setMe, (err) => {
      asked = null;
      setMe({ error: err.message, signedOut: err.status === 401 });
    });
  }, []);
  return me;
}

export const driveLeft = (me) => (me?.quota?.limit ? Math.max(0, me.quota.limit - me.quota.used) : null);
export const DriveMeter = ({ me }) => <div className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (me.quota.used / me.quota.limit) * 100)}%` }} /></div>;

const PAGES = [["/trips", "Trips", Mountain], ["/photos", "Photos & videos", Images], ["/shared", "Shared", Users], ["/me", "Me", User]];

// At the bottom on a phone, on the left on a computer.
export function Menu({ wideOnly }) {
  const here = usePathname();
  const me = useMe();
  const left = driveLeft(me);
  // The other pages are asked for in a quiet moment, so they open full instead of grey.
  useEffect(() => {
    if (wideOnly || !me?.email) return;
    const t = setTimeout(() => ["/api/trips", "/api/photos?from=0", "/api/shared"].forEach((url) => lastAnswer(url).at || ask(url).catch(() => {})), 600);
    return () => clearTimeout(t);
  }, [wideOnly, me]);
  return (
    <nav className={`menu ${wideOnly ? "only-desk" : ""}`} aria-label="Pages">
      <Brand href="/trips" />
      {PAGES.map(([href, label, Icon]) => <Link key={href} className="to" href={href} aria-current={here === href ? "page" : wideOnly && href === "/trips" ? "true" : undefined}><i><Icon size={24} aria-hidden="true" /></i>{label}</Link>)}
      {left !== null && <div className="space"><p className="num">{formatBytes(left)} left in Drive</p><DriveMeter me={me} /></div>}
    </nav>
  );
}
