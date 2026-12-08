# QSOPlayer session format (`qsoplayer/1`)

A **session** is one recorded evening, contest or QSO party. It is a folder, or the same
folder zipped into a **package** with the extension `.qsop`:

```
2026-12-08-wsa/
├── session.json          manifest (required)
├── audio/                one audio file per transmission (WAV, MP3, OGG, … – WAV gets waveforms)
│   ├── 20261208_180107A.wav
│   └── …
└── images/               optional pictures of the parties
    ├── DM2LAP.jpg        found automatically: images/<party id>.(jpg|jpeg|png|webp|svg)
    └── …
```

A **library** is a folder that contains session folders and/or `.qsop` packages; QSOPlayer
lists every one it finds directly inside it. A package may contain the files at its root or
inside one top-level folder. Audio in packages should be *stored* (not deflated) – `qsoplayer
pack` does that.

## session.json

```json
{
  "format": "qsoplayer/1",
  "title": "Westfalen-Süd-Aktivität 8. Dezember 2026",
  "event": "WSA",
  "date": "2026-12-08",
  "timezone": "Europe/Berlin",
  "description": "DK0BO auf 2 m, Operatoren DM2LAP und DL8AA",
  "home": "DK0BO",
  "parties": [ … ],
  "qsos": [ … ],
  "transmissions": [ … ]
}
```

| field | required | meaning |
|---|---|---|
| `format` | yes | always `"qsoplayer/1"` for this version |
| `title` | yes | shown in the library and the chat list header |
| `event`, `description` | no | free text |
| `date` | no* | `YYYY-MM-DD`; *required when transmissions use bare `HH:MM:SS` start times |
| `timezone` | no | IANA name for times without offset (default: the server's local time) |
| `home` | no | label of the recording station |

### parties

Everybody who can be heard: own operators, remote stations, a recorded CQ call, noise.

```json
{ "id": "DM2LAP", "call": "DM2LAP", "name": "Marius", "side": "home", "kind": "operator", "dok": "O35" }
```

| field | meaning |
|---|---|
| `id` | unique key, referenced by QSOs and transmissions; also the image file name |
| `call`, `name` | shown as `CALL · Name` |
| `side` | `home` (right-hand green bubbles), `remote` (left), `other` (left, grey) – default `remote` |
| `kind` | `operator`, `station`, `recording` (voice keyer), `monitor` (overheard traffic), `noise` – default `station` |
| `dok`, `locator` | optional, shown in the call view |
| `image` | path inside the session (default: `images/<id>.<ext>` if present) |
| `color` | CSS color for name and avatar (default: derived from `id`) |

A remote "party" may stand for a group that shares one microphone, e.g.
`{"id": "DB6NL+DB4LL+DC4QD", "call": "DB6NL / DB4LL / DC4QD"}`.

### qsos

```json
{ "id": "q03", "title": "DL4DAE · Ralf", "subtitle": "DOK O04 · Kater Charlie ist der SWL-Kater", "parties": ["DL4DAE", "DM2LAP", "DL8AA"], "notes": "" }
```

`id` and `title` are required; `parties` is used for the participant strip in the call view.

### transmissions

One over = one audio clip and its transcript.

```json
{ "id": "t0042", "qso": "q03", "party": "DL4DAE", "start": "18:03:16",
  "audio": "audio/20261208_180316A.wav", "duration": 6.44,
  "text": "Aber klar, guten Abend, Delta Lima Vier Delta Alpha Echo, DL4DAE.", "uncertain": false }
```

| field | meaning |
|---|---|
| `id` | unique |
| `qso`, `party` | references |
| `start` | RFC 3339 (`2026-12-08T18:03:16+01:00`), `YYYY-MM-DD HH:MM:SS` or `HH:MM:SS` (needs `date`) |
| `audio` | path inside the session; may be omitted (text-only transmission) |
| `duration` | seconds; read from WAV files automatically when omitted |
| `text` | transcript; empty = nothing intelligible |
| `uncertain` | `true` marks a transcript that should be checked by ear |

Transmissions are played and shown in `start` order. Unknown fields are rejected so typos
are caught – run `qsoplayer validate DIR` after editing.
