# Advent Calendar ✦

A magical, installable advent calendar web app for someone you love. You decorate a glowing
Christmas tree with **24 ornaments plus a present for Christmas Day**, fill each one with
surprises, and send it to them. They open one ornament a day, with a burst of confetti,
sparkles and music-box chimes.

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

- Three animated scenes: **midnight** (moon + shooting stars), **aurora** (northern lights), **rosy dawn**
- Canvas snowfall with depth, twinkling tree lights, swinging ornaments, a glowing star
- Opening animation: the ornament flies to the centre, wobbles, cracks in half and bursts into confetti; the present's lid pops off
- Days unlock on their date (optional), with a frosty "not yet!" shake for locked days
- Create mode and **preview as them** mode
- Synthesised music-box soundtrack and effects (no audio files), with haptics on Android
- Everything is stored privately on the device (IndexedDB); nothing is uploaded

## Sending it

- **Gift file**: one `.json` file holding everything, including photos and video and voice notes.
  Share it through WhatsApp, Messages, AirDrop or email. They open the app and tap *"I received a gift file"*.
- **Magic link**: one tap to open, with the text content compressed into the URL. Photos and
  video or voice notes don't fit in a link, so use the gift file for those.

## Run locally

It's a static site with no build step:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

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
js/tree.js            procedural SVG tree + ornament layout
js/scene.js           stars, snowfall, confetti/sparkle particles
js/audio.js           WebAudio music box + sound effects
js/recorder.js        video/voice note recorder (MediaRecorder)
js/share.js           magic links + gift files
js/db.js              IndexedDB storage
sw.js                 offline cache
```
