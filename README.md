# Advent Calendar ✦

A magical, installable advent calendar web app for someone you love. Each day is a **pair of front doors
on a tiny snowy townhouse**, with lantern-lit streets and fairy lights, plus a grand
double-doored building for Christmas Day. You fill each door with surprises and send it to them.
They open one door a day: it rattles and zooms up to fill the screen. Tap the doors and both swing
outwards, with the photo, note or gift waiting inside the doorway. Tap a door again to close it.
(Prefer a Christmas tree with ornaments? Switch the design in settings.)

The design is warm and quiet: limewashed walls, heritage door colours (burgundy, forest, walnut,
charcoal, cream), brass house-number plaques and candle-coloured fairy lights.

**Choose how many doors.** Pick anything from 1 to 31 (quick picks: 12, 24, 25, 31) and the
date the first door opens. By default the last door lands on Christmas Day (or New Year's Eve
for 26 to 31 doors). The last door is always the grand double-doored building, and its sign
names the day it falls on. Everything follows the count: dates and locks, the countdown, the
progress ring, the editor and reveal, the share link and the server copy.

Works in **Safari on iPhone** and **Chrome on Android** (and on desktop). Add it to your home
screen and it runs like a native app, offline too.

## What you can put inside each day

| | |
|---|---|
| ✍️ **Note** | a handwritten-style letter on lined paper |
| 🖼 **Photo** | shown as a taped polaroid (auto-compressed) |
| 🎥 **Video note** | record with the front/back camera right in the app, or upload |
| 🎙 **Voice note** | record with a live waveform, or upload |
| 🎵 **Song** | Spotify / YouTube / Apple Music / SoundCloud embeds, or upload audio (spinning vinyl player) |
| 💳 **Gift card** | holographic card with a **scratch-off** code, copy and redeem buttons |
| 🔗 **Link** | a pretty link card with a note |
| 🎟 **Coupon** | a perforated ticket with a **"redeem" stamp** animation |

Several surprises can go into the same day, and you can reorder them.

## Highlights

- Three animated scenes: **candlelight** (warm night, moon + shooting stars), **evergreen** (pine forest with soft champagne lights), **morning** (parchment light)
- Canvas snowfall with depth, twinkling tree lights, swinging ornaments, a glowing star
- Door opening: the doors rattle and the pair zooms up to fill the screen; tap and both leaves swing outwards in 3D with confetti and light, revealing the surprise inside the doorway (scrollable, with working players, scratch cards and coupons); tap a door to close it and it shrinks back into the house, which keeps a check badge
- Locked doors carry a padlock and frost; ready doors glow at the edges; today's door gets a ribbon
- Alternative "ornament tree" design: baubles crack open in half
- Days unlock on their date (optional), with a frosty "not yet!" shake for locked days
- Create mode and **preview as them** mode
- Synthesised music-box soundtrack and effects (no audio files), with haptics on Android
- Calendars live on the device (IndexedDB); media is uploaded only when you send a magic link

## Sending it

- **Magic link** (recommended): one tap to open, and it carries **everything**, photos, video notes and
  voice notes included. The media uploads straight from the phone to Vercel Blob storage, and the
  calendar is saved under a short unguessable link (`/?c=…`). Send it again after making changes and
  **the same link updates**; the recipient's app picks up new days automatically (within about a minute).
- **Gift file**: fully private, nothing is uploaded. One `.json` file to share over AirDrop,
  WhatsApp or email; they open the app and tap *"I received a gift file"*.

If the backend isn't reachable (for example when running locally), the magic link falls back to a
text-only link with the content compressed into the URL.

## Backend

Two small Vercel serverless functions plus Vercel Blob storage:

| Endpoint | Purpose |
|---|---|
| `POST /api/upload` | issues short-lived client-upload tokens (images, video and audio only, 200 MB max) |
| `POST /api/calendar` | saves a calendar and returns `{ id, key }`; resending with the key updates the same link |
| `GET /api/calendar?id=…` | returns a shared calendar (read-only) |

Calendars are whitelisted field by field on the server, media URLs are restricted to the Blob store,
and only the holder of the secret key (kept on the sender's phone) can update a link.

Setup: create a Blob store in the Vercel dashboard (Storage → Blob) and connect it to the project,
which adds `BLOB_READ_WRITE_TOKEN`. `js/vendor/blob-client.js` is a bundled copy of
`@vercel/blob/client` (rebuild with `npm install && npm run vendor`).

## Run locally

The front end is a static site with no build step:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

To run the backend too, use `npx vercel dev` (needs `BLOB_READ_WRITE_TOKEN`).

Recording video and voice notes needs HTTPS (or localhost).

## Deploy

Import the repository into **Vercel** (framework preset: *Other*, no build command), or any static host
(Netlify, GitHub Pages, Cloudflare Pages). `vercel.json` sets the service-worker cache header
and camera/microphone permissions.

## Structure

```
index.html            app shell + sky/landscape SVG
css/styles.css        all styling and animations
js/app.js             UI: tree, editor, reveal, sharing, settings
js/village.js         door design: snowy townhouses, one door per day
js/tree.js            procedural SVG tree + ornament layout
js/scene.js           stars, snowfall, confetti/sparkle particles
js/audio.js           WebAudio music box + sound effects
js/recorder.js        video/voice note recorder (MediaRecorder)
js/share.js           magic links + gift files
js/db.js              IndexedDB storage
js/vendor/            bundled @vercel/blob client
api/upload.js         client-upload token endpoint
api/calendar.js       save / load shared calendars
sw.js                 offline cache
```
