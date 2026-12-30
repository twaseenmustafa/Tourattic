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
      <p>In the group chat, the link shows as the trip's ticket: its name, its days, and "Add your photos".</p>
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
| **Small files, sharp photos** | The phone makes every photo a sharp JPEG (2560 pixels wide) and, where the phone can, turns videos into MP4, before sending. The date, the camera and the place stay. |
| **900 photos at once** | Many photos are made ready and sent side by side, and the counter always tells how many are left. |
| **Made for bad internet** | Lost the signal on a mountain road? Uploads stop, wait, and go on from the same place. |
| **Albums that sort themselves** | Photos sit under the day they were taken. Tap a friend's circle to see only their photos. |
| **Back to the gallery** | On a phone, photos and videos are saved to the gallery. On a computer, everything comes in one ZIP. |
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
    F->>G: The photo
    F->>T: Done
    T->>G: Is it really in this trip's folder?
    T-->>F: It is in the album
```

| Part | Made with |
|---|---|
| Website and server | [Next.js 16](https://nextjs.org) and React 19, plain JavaScript |
| Photos | Google Drive API v3, with the small `drive.file` permission only |
| Names, trips and limits | A Postgres database, reached from the server only |
| Photos made ready | The browser itself, in Web Workers. [libheif](https://github.com/catdad-experiments/libheif-js) (LGPL) opens iPhone photos where the browser cannot |
| Videos made ready | [Mediabunny](https://mediabunny.dev) (MPL), with the video chip of the phone |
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
├─ hooks/  utils/       Upload queue, photo converter, ZIP
└─ workers/             The photo and video workers
public/                 Drawings, example photos, ZIP service worker
database/               Database tables, run in order
scripts/                Setup and check
relay/                  Brings files to friends from near by (optional)
tests/                  Tests for uploads, photo details and trip logic
```

</details>

## Run it yourself

You need [Node.js](https://nodejs.org) 22.1 or newer, a Postgres database and a [Google Cloud](https://console.cloud.google.com) project.

```bash
git clone https://github.com/twaseenmustafa/Tourattic.git
cd Tourattic
npm install
```

<details>
<summary><b>1. Database: make the tables</b></summary>

Any Postgres works if it has a [PostgREST](https://postgrest.org) API at `/rest/v1` and the roles `anon`, `authenticated` and `service_role`. Some hosted ones come like this.

Run the files in [`database`](database) one by one, in the order of their names. Then copy two values: the **address** of the API, and its **secret server key**.

Want a different kind of database? The connection is made in one place, [`db.js`](src/app/lib/server/db.js), and the queries are in `src/app/api` and `src/app/lib/server`.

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

Now let the setup ask for those four values. It makes the other keys by itself, saves them in a private file that git ignores, and checks that everything answers:

```bash
npm run setup
npm run dev
```

Open <http://localhost:3000>.

| Command | What it does |
|---|---|
| `npm run setup` | Asks for your values, saves them, checks them |
| `npm run check` | Checks the database and the Google client again |
| `npm run dev` | Starts the app while you work on it |
| `npm test` | Runs the tests |
| `npm run build` then `npm start` | Runs it as on a real server |

## Put it online

Tourattic is a normal Next.js app, so it runs anywhere that runs Node.js.

1. Give your host the same settings that `npm run setup` made, but leave out `SHARE_ORIGIN` and `ALLOWED_ORIGINS`. They are only for phone tests at home.
2. Change `APP_ORIGIN` to your own address, like `https://trips.example.com`, with no `/` at the end.
3. In Google Cloud, add `https://trips.example.com/api/auth/google/callback` as a second redirect address.
4. Run `npm run build`, then `npm start`.

> [!TIP]
> Put the app close to its database. They talk a lot, so this matters more for speed than anything else.

Uploads cost your server almost nothing, because photos go straight to Google. The trip maker also loads from Google directly. What friends look at and save goes through your server, so that is the traffic to plan for, unless you add the relay.

<details>
<summary><b>Faster for friends: the relay (you can leave this out)</b></summary>

[`relay/worker.js`](relay/worker.js) is one small file for any edge host that runs fetch handlers. It brings photos and videos to friends from a place near them, so they do not go through your server. If it stops, the app uses your server by itself.

1. Make a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
2. Put the file on the edge host with two settings: `SITE` (the address of your app, with no `/` at the end) and `RELAY_KEY` (the key, saved as a secret). Leave request logs off, because the addresses hold the friends' passes.
3. Give your app `RELAY_URL` (the address of the relay) and the same `RELAY_KEY`, then build it again.

</details>

<details>
<summary><b>Adding from a public Google Drive link (you can leave this out)</b></summary>

People paste a link to a public folder or file, and its photos and videos go straight from there into the trip's folder, not through their phone. It needs the relay above and one more key. Without the key the button does not show.

1. In Google Cloud, in the same project: APIs & Services, Credentials, Create credentials, API key.
2. Restrict the key to the Google Drive API only.
3. Give your app the key as `DRIVE_KEY`. It stays on the server.

</details>

## Security

- A guest never gets a Google token, only an address for one upload. For the relay, a guest gets a signed pass for one trip that ends after 6 hours.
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
