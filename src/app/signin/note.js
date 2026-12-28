"use client";
import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { isApplePhone, isInApp } from "../utils/device";

// Messenger, Instagram and others open links in a small browser of their own, and Google does not sign anyone in there.
export function InAppNote() {
  const [browser, setBrowser] = useState(null);
  useEffect(() => { if (isInApp()) setBrowser(isApplePhone() ? "Safari" : "Chrome"); }, []);
  return browser && <p className="error" role="alert"><AlertCircle size={20} aria-hidden="true" />{`Google does not work inside this app. Open Tourattic in ${browser} first: tap the menu at the top, then “Open in ${browser}”.`}</p>;
}
