# QSOPlayer

Plays back recorded amateur radio QSOs – as a **WhatsApp-style chat** (voice messages with
waveform and transcript) or as a **call view** that looks like a phone call: the station that
is speaking is shown big (with picture, if there is one), its words light up as the audio plays,
and a timeline shows the whole QSO.

One Go binary, web UI embedded, no database, no external requests.

## Run locally

```sh
go build -o qsoplayer .
./qsoplayer serve -lib /path/to/library -open
```

Opens `http://127.0.0.1:8737/`. The library is a folder with session folders and/or `.qsop`
packages – see [FORMAT.md](FORMAT.md).

| command | |
|---|---|
| `qsoplayer serve [-lib DIR] [-addr HOST:PORT] [-open] [-readonly]` | web player (env `QSOPLAYER_LIB`, `QSOPLAYER_ADDR`, `QSOPLAYER_READONLY=1`) |
| `qsoplayer validate PATH…` | check session folders or packages |
| `qsoplayer pack [-compress opus\|m4a] SESSION [OUT.qsop]` | write a session as one `.qsop` exchange file; `-compress` re-encodes the WAVs with ffmpeg (1 h evening: 120 MB → 13 MB Opus / 17 MB M4A) |
| `qsoplayer qrz [-force] [-images=false] [-names=false] SESSION-FOLDER\|FILE.qsop` | fetch picture and name of every party from QRZ.com; asks for the login if there is no login file |

Sessions are reloaded when their `session.json` (or package) changes – no restart needed.

## Using it

- **Library** – every session with QSO count and audio length; open it in the *Player* (default) or as *Chat*.
- **Boombox** – opening a session pops up a 3D boombox (`web/boombox.js`, three.js in `web/vendor/`):
  the deck door opens, a cassette with the session's title drops into it from the top (upside down,
  open tape edge up – the heads sit under the keys), PLAY goes down, the reels turn, the popup
  closes and the session opens in the call view (a link without a view opens it too). ⏏
  *Auswerfen* (call view, chat header) goes back to the overview, where the boombox pops up again:
  the tape runs for a second, STOP clicks (PLAY pops up), a second of standstill, then ⏏ goes
  down, the cassette is lifted out and the popup closes. The start page itself shows only the
  cassettes. The model `web/boombox.glb` was made with Meshy and prepared by
  `tools/boombox-split.py` (keys as separate nodes, smaller textures). Without WebGL or with
  *reduce motion* there is no popup.
- **Boombox view of the call** – the player always opens as the boombox (the phone button switches
  to the classic call look until the page is reloaded): after the cassette has gone in, the boombox stands upright
  (straight from the front, filling the window) and is the player – the deck window shows the
  station that speaks, the tuning dial QRG, mode, TX/RX, call, name and state with the needle at the
  frequency, the six keys work (their symbols are SVGs, not emoji, so they look the same everywhere; ● chat, ▶ play/pause, ◀◀/▶▶ overs, ■ stop, ⏏ eject: STOP, the
  cassette comes out, back to the overview), the list button at the top (or a click on the dial, or Q) opens the QSO selector – every QSO with picture, time, band and length; picking one winds the tape there and plays it, the popup closes – speed and noise skip sit on the tweeters, the tape
  counter under the deck, the QSO timeline on the bottom strip, the speaker cones move with the
  sound; transcript and stations below (beside it on a phone held sideways). Needs WebGL, else
  the normal call view.
- **Chat** – one chat per QSO plus "📌 Alle QSOs". Play single overs, click the waveform to seek,
  "Alle abspielen" plays a chat in order, the search finds calls and words. Hover a bubble and
  click ▶ to continue from there in the player.
- **Player** – space = play/pause, ←/→ = previous/next over, Esc = hang up (back to the chat at
  the current over). Click the timeline to jump. Speed 1×–2×; the noise button skips
  transmissions that are only noise. The URL always points at the current over.
- **One file per session** – the ⬇ button downloads a session as a `.qsop` file (everything in
  it: transcripts, audio, times, pictures). *Öffnen* or drag & drop adds a `.qsop` to the library.
  `-readonly` turns opening off.
- **Small files** – `pack` writes every clip's duration, waveform and QRG/mode/TX-RX into
  `session.json`, so `pack -compress opus` (smallest) or `-compress m4a` (AAC, safe on iPhones)
  keeps everything the player shows. Packages without stored waveforms are decoded in the browser.
- **QRG and mode** – every voice message shows frequency, mode and TX/RX; the chat list has a
  band badge, a "📻 QSY" notice appears when the frequency changes, and the call view shows the
  current QRG with a red TX / green RX badge. Icom voice recorder WAVs carry this data
  themselves, so it shows up even if `session.json` does not list it.
- **Change pictures** – *Stationen* (on the overview and in the chat header) lists every station:
  choose a picture from the device (cropped square, scaled to 640 px and re-encoded on the device –
  no camera metadata ends up in the package) or remove one. Works in the browser version and the
  local app; save the `.qsop` afterwards to pass it on.
- Party pictures and names: drop `images/<party id>.jpg` (or png/webp/svg) into a session folder, or let
  `qsoplayer qrz` fetch pictures and names from QRZ.com (names heard on air are kept, QRZ adds
  `fullName`; club calls are left out of group first names). That needs a QRZ **XML subscription**; the login is
  read from `~/.config/qsoplayer/qrz.env` (`QRZ_USER=…`, `QRZ_PASSWORD=…`, chmod 600) or the
  environment. Pictures are scaled to 640 px, their source is listed in `images/SOURCES.txt`, and
  both go into the `.qsop` file with `pack`.

## In the browser: https://qsoplayer.dm2lap.com

The same player runs **entirely in the browser** when it is served as plain files (`deploy/`):
`.qsop` files are opened, played and kept only on the device (IndexedDB) – nothing is uploaded,
the server keeps no access logs. *Namen und Bilder von QRZ.com* asks for the QRZ login just in
time; the browser talks to QRZ.com directly and writes the enriched `.qsop` on the device.
QRZ allows web pages to read its data (names) but **not its pictures** – those can only be
fetched by the local app (`qsoplayer qrz FILE.qsop` or the same dialog in `qsoplayer serve`).

Deploy: `deploy/deploy.sh` (nginx container behind Traefik on k-inf1, `/srv/docker/qsoplayer`).

## As a web application

`qsoplayer serve` binds to `127.0.0.1` by default. It has **no login** and serves your library
files; to put *that* on the internet, run it behind a reverse proxy with authentication and keep
`-addr` on localhost. For a public player use the browser-only deployment above.
