"use client";
import { useEffect } from "react";
import { Menu, useMe } from "../menu";

// Trips, Photos, Shared and Me: only for people who signed in with Google.
export default function MenuLayout({ children }) {
  const me = useMe();
  useEffect(() => { if (me?.signedOut) location.replace("/signin"); }, [me]);
  return <div className="app"><main>{!me?.signedOut && children}</main><Menu /></div>;
}
