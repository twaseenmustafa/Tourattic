import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { Brand, GoogleG } from "../ui";
import { currentOwnerId } from "../lib/server/session";
import { Crew } from "../crew/crew";
import { InAppNote } from "./note";

export const metadata = { title: "Log in · Tourattic" };

const ERRORS = {
  missing_scope: "Tourattic needs the Google Drive box ticked on the Google screen. Please sign in again and tick it.",
  access_denied: "Sign-in was stopped. Try again when you are ready.",
  not_set_up: "Google sign-in is not set up yet. Add the Google Client ID and secret to .env.local, then restart the app.",
};

export default async function SignIn({ searchParams }) {
  const { auth_error: error } = await searchParams;
  if (!error && (await currentOwnerId())) redirect("/trips");
  return (
    <main className="sign">
      <div className="stack" style={{ alignItems: "center", gap: 20, textAlign: "center" }}><Brand /><h1>Every trip is an album</h1></div>
      <Crew hello />
      <div className="ways">
        {error && <p className="error" role="alert"><AlertCircle size={20} aria-hidden="true" />{Object.hasOwn(ERRORS, error) ? ERRORS[error] : "Google sign-in did not finish. Please try again."}</p>}
        <InAppNote />
        <a className="btn wide" href="/api/auth/google/start"><GoogleG />Continue with Google</a>
        <p>Photos and videos stay in your own Google Drive.</p>
        <Link className="btn q low" href="/privacy" style={{ alignSelf: "center" }}>Privacy</Link>
      </div>
    </main>
  );
}
