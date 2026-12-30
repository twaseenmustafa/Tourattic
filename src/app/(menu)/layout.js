"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Drop, giveFiles } from "../drop";
import { Menu, useMe } from "../menu";

// Trips, Photos, Shared and Me: only for people who signed in with Google.
export default function MenuLayout({ children }) {
  const me = useMe();
  const router = useRouter();
  const here = usePathname();
  useEffect(() => { if (me?.signedOut) location.replace("/signin"); }, [me]);
  return <div className="app"><main>{!me?.signedOut && children}</main><Menu />{me?.email && <Drop cards toCards={() => here !== "/trips" && router.push("/trips")} onFiles={(files, code) => { giveFiles(code, files); router.push(`/t/${code}`); }} />}</div>;
}
