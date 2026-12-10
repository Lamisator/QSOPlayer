# QSOPlayer session format (`qsoplayer/1`)

The full specification (container byte layout, validation, WAV/Icom analysis, privacy, examples) is
[docs/QSOP-Format.pdf](docs/QSOP-Format.pdf) (source: `docs/qsop-format.html`, printed with Chrome).

A **session** is one recorded evening, contest or QSO party: transcripts, audio, time stamps
and pictures of the parties.

## Exchange file: `.qsop` – everything in one file

To pass a session on, use **one `.qsop` file**. It is a ZIP archive with this layout:

```
WSA-2026-12-08.qsop
├── mimetype              first entry, stored (uncompressed), content exactly:
│                         application/vnd.qsoplayer+zip
├── session.json          manifest (see below), second entry
├── audio/                one audio file per transmission (WAV, MP3, OGG/Opus, … – WAV gets waveforms)
│   └── 20261208_180107A.wav …
└── images/               optional pictures of the parties: images/<party id>.(jpg|jpeg|png|webp|svg)
    ├── DM2LAP.jpg …
    └── SOURCES.txt       optional: where pictures and names come from (written by `qsoplayer qrz`)
```

Rules:

- `mimetype` must be the **first** entry and **stored**, so the type can be recognized from the
  first bytes of the file (bytes 30–37 are `mimetype`, 38–66 are `application/vnd.qsoplayer+zip`) –
  the same trick EPUB and OpenDocument use. Readers accept packages without it.
- Audio and images should be stored, `session.json` may be deflated.
- Paths use `/`, are relative, and must not contain `..`. All referenced files must be inside the file.
- Media type: `application/vnd.qsoplayer+zip`, extension `.qsop`.

How to get one:

- `qsoplayer pack SESSION [OUT.qsop]` – from a session folder (or re-pack an older `.qsop`),
- the ⬇ button of a session in the player (packs on the fly),
- any ZIP tool, if the rules above are followed (`zip -X0 f.qsop mimetype && zip -rX f.qsop session.json audio images`).

How to open one: put it in the library folder, or click **Öffnen** / drag it onto the player's
overview – it is checked and added to the library.

## Session folder (for editing)

While you work on a session, keep it as a plain folder with the same content (without
`mimetype`). A **library** is a folder that contains session folders and/or `.qsop` files;
QSOPlayer lists every one it finds directly inside it.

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
| `call`, `name` | shown as `CALL · Name`; `name` is the name used on air |
| `fullName` | first and last name(s), shown in the call view and as tooltip; for groups e.g. `Horst Fiedler (DK2NI), Edgar Neuhaeuser (DO2EN)` |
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
Optional `frequency` (Hz) and `mode` are defaults for transmissions of this QSO that have none.

### transmissions

One over = one audio clip and its transcript.

```json
{ "id": "t0042", "qso": "q03", "party": "DL4DAE", "start": "18:03:16",
  "audio": "audio/20261208_180316A.wav", "duration": 6.44,
  "text": "Aber klar, guten Abend, Delta Lima Vier Delta Alpha Echo, DL4DAE.", "uncertain": false,
  "frequency": 144233000, "mode": "USB", "direction": "rx" }
```

| field | meaning |
|---|---|
| `id` | unique |
| `qso`, `party` | references |
| `start` | RFC 3339 (`2026-12-08T18:03:16+01:00`), `YYYY-MM-DD HH:MM:SS` or `HH:MM:SS` (needs `date`) |
| `audio` | path inside the session; may be omitted (text-only transmission) |
| `duration` | seconds; read from WAV files automatically when omitted (`qsoplayer pack` writes it) |
| `text` | transcript; empty = nothing intelligible |
| `uncertain` | `true` marks a transcript that should be checked by ear |
| `peaks` | waveform: RMS levels 0–100 over the clip (QSOPlayer uses 40). Written by `qsoplayer pack`, so the waveform survives re-encoding the audio (Opus, MP3 …); without it QSOPlayer computes it from WAV, or decodes other formats in the browser |
| `frequency` | QRG in **Hz** (integer), e.g. `144233000` = 144,233 MHz |
| `mode` | `FM`, `USB`, `LSB`, `AM`, `CW`, `DV`, `C4FM`, … (stored upper case) |
| `direction` | `tx` or `rx`, seen from the home station |

**Rig data from the recording:** when `frequency`, `mode` or `direction` are missing and the
audio is an Icom voice recorder WAV (IC-9700, IC-705, IC-905, …), QSOPlayer reads them from the
file's `LIST/INFO/INAM` chunk (`IC-9700 Voice Recorder Data   144.233.00 USB … TX 2026-12-08 18:00:43`).
Values in `session.json` always win.

Transmissions are played and shown in `start` order. Unknown fields are rejected so typos
are caught – run `qsoplayer validate DIR` after editing.
