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
| `qsoplayer pack SESSION [OUT.qsop]` | write a session as one `.qsop` exchange file |
| `qsoplayer qrz [-force] [-images=false] [-names=false] SESSION-FOLDER` | fetch picture and name of every party from QRZ.com |

Sessions are reloaded when their `session.json` (or package) changes – no restart needed.

## Using it

- **Library** – every session with QSO count and audio length; open it as *Chat* or *Anruf*.
- **Chat** – one chat per QSO plus "📌 Alle QSOs". Play single overs, click the waveform to seek,
  "Alle abspielen" plays a chat in order, the search finds calls and words. Hover a bubble and
  click 📞 to continue from there as a call.
- **Anruf** – space = play/pause, ←/→ = previous/next over, Esc = hang up (back to the chat at
  the current over). Click the timeline to jump. Speed 1×–2×; the noise button skips
  transmissions that are only noise. The URL always points at the current over.
- **One file per session** – the ⬇ button downloads a session as a `.qsop` file (everything in
  it: transcripts, audio, times, pictures). *Öffnen* or drag & drop adds a `.qsop` to the library.
  `-readonly` turns opening off.
- **QRG and mode** – every voice message shows frequency, mode and TX/RX; the chat list has a
  band badge, a "📻 QSY" notice appears when the frequency changes, and the call view shows the
  current QRG with a red TX / green RX badge. Icom voice recorder WAVs carry this data
  themselves, so it shows up even if `session.json` does not list it.
- Party pictures and names: drop `images/<party id>.jpg` (or png/webp/svg) into a session folder, or let
  `qsoplayer qrz` fetch pictures and names from QRZ.com (names heard on air are kept, QRZ adds
  `fullName`; club calls are left out of group first names). That needs a QRZ **XML subscription**; the login is
  read from `~/.config/qsoplayer/qrz.env` (`QRZ_USER=…`, `QRZ_PASSWORD=…`, chmod 600) or the
  environment. Pictures are scaled to 640 px, their source is listed in `images/SOURCES.txt`, and
  both go into the `.qsop` file with `pack`.

## As a web application

It binds to `127.0.0.1` by default. QSOPlayer has **no login**; to put it on the internet,
run it behind a reverse proxy with authentication (e.g. the passkey gate used for other
services) and keep `-addr` on localhost.
