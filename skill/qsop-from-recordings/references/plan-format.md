# plan.json – what Claude writes after reading the transcripts

`build_session.py` turns this plus the machine output (`all.json`, `icom.json`, `emb.json`) into a
QSOPlayer session folder. Times are `HH:MM:SS` of the clip start (from the file name).

```json
{
  "folder": "/workspace/Voice/20261208",
  "session_id": "2026-12-08-wsa",
  "title": "Westfalen-Süd-Aktivität 8. Dezember 2026",
  "event": "WSA 12/26",
  "date": "2026-12-08",
  "timezone": "Europe/Berlin",
  "description": "DK0BO (DOK O35) auf 2 m und 70 cm, Operatoren DM2LAP (Marius) und DL8AA (Andreas).",
  "home": "DK0BO",
  "prompt_vocab": "Delta Kilo Null Bravo Oscar, Delta Mike Zwei Lima Alpha Papa",

  "home_parties": [
    {"id": "DK0BO-CQ", "call": "DK0BO", "name": "CQ-Ruf", "kind": "recording", "dok": "O35", "refs": ["18:01:07"]},
    {"id": "DM2LAP", "call": "DM2LAP", "name": "Marius", "kind": "operator", "dok": "O35",
     "refs": ["18:03:43", "18:07:05", "18:10:11", "18:11:44", "18:17:41", "18:27:18", "18:29:29", "18:40:10"]},
    {"id": "DL8AA", "call": "DL8AA", "name": "Andreas", "kind": "operator", "dok": "O35",
     "refs": ["18:01:50", "18:02:37", "18:05:28", "18:06:23", "18:08:11", "18:09:27", "18:10:59", "18:12:45"]}
  ],

  "qsos": [
    {"start": "17:58:49", "title": "DD4JC", "subtitle": "DOK R15 · erstes QSO des Abends",
     "party": {"id": "DD4JC", "call": "DD4JC", "dok": "R15"}},
    {"start": "18:03:05", "title": "DL4DAE · Ralf", "subtitle": "DOK O04 · Kater Charlie ist der SWL-Kater",
     "party": {"id": "DL4DAE", "call": "DL4DAE", "name": "Ralf", "dok": "O04"}},
    {"start": "18:24:03", "title": "DB6NL + DB4LL + DC4QD", "subtitle": "DOK O04 · „immer im Dreierpack“",
     "party": {"id": "DB6NL+DB4LL+DC4QD", "call": "DB6NL / DB4LL / DC4QD"}},
    {"start": "18:10:38", "title": "DL2CFH", "subtitle": "DOK O27 · Rufzeichen unsicher",
     "party": {"id": "DL2CFH", "call": "DL2CFH", "uncertain": true}}
  ],

  "fix_text": {
    "18:01:27": "Delta Delta Vier Juliet Charlie.",
    "18:15:18": "[unverständlich]"
  },
  "speaker": {
    "18:03:00": "DM2LAP"
  }
}
```

Field notes:

- `qsos` may be in any order; they are sorted by `start`. Every clip from a QSO's `start` up to the
  next QSO's `start` belongs to it – put the start at the first CQ/noise clip before the contact,
  so nothing between contacts is orphaned. The first QSO should start at the first file.
- The same remote station worked twice → two QSOs with the same `party.id` (the party is created once;
  the first definition wins).
- `party.name` only for names actually heard on air; QRZ fills in the rest later.
- `party.uncertain` is reported back by the script and should be mentioned to the user; it does not
  go into the session.
- `speaker` values: a party id (home or remote), `"noise"`, or `"monitor"` (overheard traffic).
- `fix_text` replaces the transcript of that clip completely (no automatic cleanup applied to it).
  Use `""` to blank a clip that only contains a prompt leak or garbage.
- `prompt_vocab` is what was passed to `transcribe.py --calls` (used to strip prompt leaks).
