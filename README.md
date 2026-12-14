<p align="center">
  <img src="docs/images/cover.webp" alt="Tourattic. Everyone's trip photos, in one album, kept in your own Google Drive." width="100%">
</p>

<p align="center">
  <a href="https://github.com/twaseenmustafa/Tourattic/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/twaseenmustafa/Tourattic/ci.yml?branch=main&label=tests&style=flat-square&color=5f7d5b" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f5673?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Next.js-16-22282e?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/photos_in-your_Google_Drive-2f5673?style=flat-square&logo=googledrive&logoColor=white" alt="Photos stay in your Google Drive">
  <a href="https://github.com/twaseenmustafa/Tourattic/stargazers"><img src="https://img.shields.io/github/stars/twaseenmustafa/Tourattic?style=flat-square&color=c9973a" alt="Stars"></a>
</p>

<p align="center">
  <a href="#how-a-trip-goes">How a trip goes</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#run-it-yourself">Run it yourself</a> ·
  <a href="#put-it-online">Put it online</a> ·
  <a href="#security">Security</a>
</p>

Ten friends go on a trip. Ten phones come home with the photos, and nobody ever sees all of them.

Tourattic is one link for the whole trip. Friends open it, join, and add their photos from the phone browser. There is no app to install, and everything lands in the trip maker's own Google Drive.

## How a trip goes

<table>
  <tr>
    <td width="330" align="center"><img src="docs/images/demo.webp" alt="The app on a phone: open an album, swipe through photos, see the details, play the story of a day" width="300"></td>
    <td>
      <h3>1. Make a trip</h3>
      <p>A name, the days, a picture. It becomes a ticket with a QR code.</p>
      <h3>2. Send the link</h3>
      <p>In the group chat, the link shows as a little picture that says whose photos are missing: yours.</p>
      <h3>3. Friends join and add photos</h3>
      <p>With Google, or with only a name. You can add a secret code.</p>
      <h3>4. Look back</h3>
      <p>Day by day, friend by friend, or as a story. Save one photo, one day, or the whole trip as a ZIP.</p>
      <p><img src="docs/images/link.webp" alt="The picture that a trip link shows in a chat" width="420"></p>
    </td>
  </tr>
</table>

## What it does

| | |
|---|---|
| **Your Drive, your photos** | Files go into a private folder in the trip maker's Google Drive. Leave Tourattic, and the photos are still there. |
| **Smaller, still full size** | The phone makes JPEGs smaller before sending, and keeps every pixel, the date and the colours. If it would not help, the original goes. |
| **Made for bad internet** | Lost the signal on a mountain road? Uploads stop, wait, and go on from the same place. |
| **Albums that sort themselves** | Photos sit under the day they were taken. Tap a friend's circle to see only their photos. |
| **Everything in one ZIP** | Save all, one day, or the photos you picked, in full quality. |
| **The maker decides** | Close adding, set a code, end the link, make a new link, or remove a photo. |
| **Phone, tablet, computer** | Built for the phone first, with its own layout on every screen. |

<p align="center">
  <img src="docs/images/computer.webp" alt="A trip album on a computer" width="100%">
</p>

## How it works

Photos never pass through the server on their way up. The server asks Google for one upload address per photo, and the phone sends the photo straight to Google Drive.

```mermaid
sequenceDiagram
    participant F as Friend's phone
    participant T as Tourattic server
    participant G as Maker's Google Drive
    F->>F: Make the photo smaller
    F->>T: May I add a photo?
    T->>G: Open one upload address
    G-->>T: Address
    T-->>F: Address (never a Google token)
    F->>G: The photo, in pieces
    F->>T: Done
    T->>G: Is it really in this trip's folder?
    T-->>F: It is in the album
```

| Part | Made with |
|---|---|
| Website and server | [Next.js 16](https://nextjs.org) and React 19, plain JavaScript |
| Photos | Google Drive API v3, with the small `drive.file` permission only |
| Names, trips and limits | Postgres on [Supabase](https://supabase.com), reached from the server only |
| Smaller photos | [MozJPEG in WebAssembly](https://github.com/jamsinclair/jSquash), in a Web Worker |
| ZIP files | [client-zip](https://github.com/Touffy/client-zip) in a service worker, so a big trip does not fill the memory |

<details>
<summary><b>Where things are in the code</b></summary>

```text
src/app
├─ page.js              The first page
├─ (menu)/              Trips, Photos, Shared, Me
├─ t/[code]/            A trip: invitation, album, adding photos, link picture
├─ album.js             Photo wall, viewer, story
├─ make.js  ticket.js   Making a trip, and its ticket
├─ api/                 Server addresses
├─ lib/server/          Database, Google, sessions, limits (server only)
├─ hooks/  utils/       Upload queue, compressor, ZIP
└─ workers/             The compressor's worker
public/                 Drawings, example photos, ZIP service worker
supabase/migrations/    Database tables, run in order
scripts/                Setup and check
tests/                  Tests for uploads, compression and trip logic
```

</details>

## Run it yourself

You need [Node.js](https://nodejs.org) 22.1 or newer, a free [Supabase](https://supabase.com) project and a [Google Cloud](https://console.cloud.google.com) project.

```bash
git clone https://github.com/twaseenmustafa/Tourattic.git
cd Tourattic
npm install
```

<details>
<summary><b>1. Supabase: make the tables</b></summary>

Open the SQL Editor in your project. Run the files in [`supabase/migrations`](supabase/migrations) one by one, in the order of their names.

Then copy two values: the **Project URL**, and the **secret key** from Project Settings → API Keys (it starts with `sb_secret_`).

</details>

<details>
<summary><b>2. Google: make the sign-in</b></summary>

1. Turn on the **Google Drive API**.
2. Fill in the OAuth consent screen. Add the scopes `openid`, `email`, `profile` and `drive.file`. While the app is in "Testing", add yourself as a test user.
3. Make an **OAuth client ID** of the type *Web application*, with this redirect address:

   ```text
   http://localhost:3000/api/auth/google/callback
   ```

4. Copy the client ID and the client secret.

</details>

Now let the setup ask for those four values. It makes the other keys by itself, writes `.env.local`, and checks that everything answers:

```bash
npm run setup
npm run dev
```

Open <http://localhost:3000>.

| Command | What it does |
|---|---|
| `npm run setup` | Asks for your values, writes `.env.local`, checks it |
| `npm run check` | Checks the database and the Google client again |
| `npm run dev` | Starts the app while you work on it |
| `npm test` | Runs the tests |
| `npm run build` then `npm start` | Runs it as on a real server |

## Put it online

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Ftwaseenmustafa%2FTourattic&env=APP_ORIGIN,SUPABASE_URL,SUPABASE_SECRET_KEY,GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,TOKEN_ENC_KEY,SESSION_SECRET&envDescription=What%20each%20value%20is&envLink=https%3A%2F%2Fgithub.com%2Ftwaseenmustafa%2FTourattic%23put-it-online)

1. Add these values in Vercel, under Settings → Environment Variables:

   | Name | Value |
   |---|---|
   | `APP_ORIGIN` | Your address, like `https://your-app.vercel.app`, with no `/` at the end |
   | `SUPABASE_URL` | From Supabase |
   | `SUPABASE_SECRET_KEY` | From Supabase, starts with `sb_secret_` |
   | `GOOGLE_CLIENT_ID` | From Google |
   | `GOOGLE_CLIENT_SECRET` | From Google |
   | `TOKEN_ENC_KEY` | 32 random bytes. Never change it later, or makers must sign in again |
   | `SESSION_SECRET` | 32 other random bytes |

   Make each random value with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

2. In Google Cloud, add `https://your-app.vercel.app/api/auth/google/callback` as a second redirect address.
3. Deploy again, so the app reads the new values.

> [!NOTE]
> `vercel.json` runs the server in US East (`iad1`). If your Supabase project is in another part of the world, change `regions` to the closest one. The app talks to the database a lot, so this matters more than anything else for speed.

**How much can it take?** Uploads cost the server almost nothing, because photos go straight to Google. Looking at photos and saving them does go through the server. Vercel's free plan includes [10 GB of that a month](https://vercel.com/docs/plans/hobby), which is fine for a few groups of friends. For more, use a paid plan or your own server.

## Security

- A guest never gets a Google token, only an address for one upload.
- Google access is `drive.file`: the app sees only the files it made, and nothing else in your Drive.
- The maker's refresh token is stored encrypted, on the server.
- Photos are private until someone presses "Public link" on one.
- Secret codes are hashed, and guesses are limited.

Found a problem? Please read [SECURITY.md](SECURITY.md).

## Help out

Ideas, bugs and fixes are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) has the short version of how things are done here.

If Tourattic brings one trip's photos back together for you, a ⭐ helps the next group find it.

## Credits

The example photos are from Wikimedia Commons, made smaller. Each photo's maker and licence is listed on the app's Privacy page ([source](src/app/privacy/page.js)), and those licences stay with the photos. Fonts: Hepta Slab, Figtree (both SIL Open Font License). Icons: [Lucide](https://lucide.dev).

The code is under the [MIT license](LICENSE).
