import { Brand } from "../ui";

export const metadata = { title: "Privacy · Tourattic" };

// The example photos on the main page. Their licences ask for the name of the photographer.
const CREDITS = [
  ["20161205 Sajek Valley", "G.B. G.Son", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Views from Sajek", "Shadman Samee", "CC BY-SA 2.0", "by-sa/2.0"],
  ["Sunrise at Sajek Valley", "Rocky Masum", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Saint Martin (6)", "ROCKY", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Cloud and Tea Garden at Namring, Darjeeling (15, 18, 19)", "Sourabh.biswas003", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Tea Garden near Srimangal", "Xahidur Reza", "CC BY 2.0", "by/2.0"],
  ["A cup of black tea from Srimangal", "Sm faysal", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Howrah Bridge 02", "Bernard Gagnon", "CC BY-SA 3.0", "by-sa/3.0"],
  ["Resort above the clouds", "Shaon27", "CC BY-SA 4.0", "by-sa/4.0"],
  ["Dajiling Para, Among Bangladesh\u2019s Highest Villages", "S.H. Tanim", "CC BY 4.0", "by/4.0"],
];

export default function Privacy() {
  return (
    <div className="text-page">
      <header><Brand /></header>
      <h1>Privacy</h1>
      <section>
        <h2>What Tourattic keeps</h2>
        <p>If you make trips: your Google account ID, email, name and picture link, and your Google sign-in key, locked with encryption, so friends can add photos and videos to your Drive.</p>
        <p>If you join with Google: your Google account ID, email, name and picture link. Nothing from your Drive.</p>
        <p>If you join with only a name: that name.</p>
        <p>For each photo or video: its name, size, date and who added it. We also keep a list of sign-ins, joins, and of photos and videos that were added, saved, shared or deleted, without internet addresses.</p>
      </section>
      <section>
        <h2>Where your photos and videos go</h2>
        <p>Straight from the phone into a private folder in the Google Drive of the person who made the trip. Tourattic never keeps the files itself.</p>
        <p>Only people who joined the trip can see the photos and videos. There are two exceptions. The person who added a photo or video, or the trip maker, can make a public link for that one. And if the trip maker puts their own photo on the ticket, everyone with the trip link can see that photo.</p>
      </section>
      <section>
        <h2>Your Google Drive</h2>
        <p>Tourattic can only see files that were added with Tourattic. It cannot open anything else in your Drive. In Google’s words, this permission is called <code>drive.file</code>.</p>
      </section>
      <section>
        <h2>Deleting</h2>
        <p>Delete a photo or video and it goes to the Google Drive bin of the trip maker. Delete a trip and its records are removed here, and its folder goes to your Drive bin. To end Tourattic’s access to your account, go to myaccount.google.com/permissions.</p>
      </section>
      <section>
        <h2>Photos on the main page</h2>
        <p className="muted">Example photos from Wikimedia Commons, made smaller.</p>
        <ul className="small stack" style={{ gap: 8 }}>
          {CREDITS.map(([title, by, name, path]) => <li key={title}>{title}, by {by}, <a href={`https://creativecommons.org/licenses/${path}/`}>{name}</a></li>)}
        </ul>
      </section>
    </div>
  );
}
