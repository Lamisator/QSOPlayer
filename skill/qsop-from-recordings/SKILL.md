---
name: qsop-from-recordings
description: Turn a folder of ham radio voice recordings (Icom IC-9700/IC-705 voice recorder WAVs like 20261208_180043A.wav, e.g. from an activity evening such as WNA/WSA, a contest or a club net) into a QSOPlayer session and one .qsop exchange file – transcription with Whisper, speakers from TX/RX and voice matching, QSOs with corrected callsigns, QRG/mode, QRZ.com pictures and names. Use this whenever the user points at a folder of radio/QSO recordings and wants them transcribed, turned into a chat, made playable in QSOPlayer, or packed as .qsop – even if they only say "do the same as last time for this folder" or "new recordings from yesterday's activity evening".
---

# QSO recordings → QSOPlayer `.qsop`

This reproduces the pipeline that was worked out by hand for the WNA (2026-12-01) and WSA
(2026-12-08) evenings of DK0BO. The scripts do the mechanical work; your job is the part that
needs judgment: reading the transcripts, cutting them into QSOs, fixing callsigns, and telling
the user honestly what is uncertain.

Scripts are in `${CLAUDE_SKILL_DIR}/scripts/`. QSOPlayer (Go, github.com/Lamisator/QSOPlayer, format
spec in its `FORMAT.md`) is built by `setup.sh`, which also decides where the library is on this
machine. `WORK` is a working folder for this run – use the session scratchpad. Shell variables do
not survive between commands, so start every command with `source $WORK/env.sh &&` (after setup).

## 0. Look first, then set up

1. Find the folder (often `/workspace/Voice/<YYYYMMDD>`). Count WAVs and total minutes, check that
   files carry Icom data: `python3 ${CLAUDE_SKILL_DIR}/scripts/icom_meta.py FOLDER $WORK/icom.json` prints
   frequencies, modes and TX/RX counts. TX/RX is the single most valuable signal – it tells for every
   clip whether the home station or the other side was talking.
2. `bash ${CLAUDE_SKILL_DIR}/scripts/setup.sh $WORK` – Python venv with faster-whisper + Resemblyzer
   (CPU), Go toolchain in `~/sdk/go` if there is no Go, and a fresh `qsoplayer` binary: from
   `/workspace/qsoplayer` if that checkout exists, otherwise cloned from GitHub (the machine needs
   access to the private repo – SSH key or `gh auth login`; if cloning fails, tell the user that).
   It writes `$WORK/env.sh` with `QSOPLAYER` (binary), `QSO_LIBRARY` (`/workspace/qso-library` if
   there is a `/workspace`, else `~/qso-library`) and `PY` (venv Python). Everything can vanish after
   an environment reset; rerunning the script reinstalls what is missing.

Tell the user what you found (files, minutes, bands, TX/RX share) and the transcription ETA
(roughly 1 minute of CPU time per minute of audio on 8 cores; mostly short clips go faster).

## 1. Transcribe (background, ~1 h for an evening)

```
source $WORK/env.sh && $PY ${CLAUDE_SKILL_DIR}/scripts/transcribe.py FOLDER $WORK --event "Westfalen Süd Aktivität" --calls "Delta Kilo Null Bravo Oscar, Delta Mike Zwei Lima Alpha Papa" --workers 2
```

It starts the workers detached and returns. Watch with `transcribe.py FOLDER $WORK --status`
(a background `until` loop that exits when all files are done is the right way to wait – do not
poll in a sleep loop). It resumes after interruptions.

Why the prompt is so short: Whisper copies phrases from its initial prompt into silent clips
("Rufzeichen im ICAO-Alphabet", "Rapport 59, DOK Oscar 35" both happened). The script therefore
only passes vocabulary, and `build_session.py` strips any leaked prompt sentence again. Do not
add full sentences to the prompt.

While it runs, nothing else needs the CPU – keep other heavy work (pip installs, builds) out of
the way, it slowed transcription noticeably once.

## 2. Speaker material

```
source $WORK/env.sh && $PY ${CLAUDE_SKILL_DIR}/scripts/transcribe.py FOLDER $WORK --merge   # all.json + all.txt
source $WORK/env.sh && $PY ${CLAUDE_SKILL_DIR}/scripts/embed.py FOLDER $WORK                # emb.json
```

`all.txt` has one line per clip: time, duration, TX/RX, QRG, text. Read all of it (in chunks).

## 3. Your part: write `$WORK/plan.json`

Read `references/plan-format.md` for the exact format and a full example. What goes in it:

- **Home station**: club call, DOK, operators. Operators announce themselves ("hier ist Delta Lima 8
  Alpha Alpha", "der Marius hier am Mikrofon") – pick 5–10 clear TX clips per operator as voice
  references (`refs`), and one clip of the recorded CQ loop if there is one (identical 17–20 s
  "CQ … ruft CQ" clips; voice match ≈ 1.0). Ask the user only if an operator cannot be identified.
- **QSOs**: one entry per contact with the start time of its first clip (include the CQ calls and
  noise before it), a title (`CALL` or `CALL · Name`, groups `A + B + C`), and a German subtitle
  `DOK X · one memorable detail of the conversation` (the cat's name, the antenna, the 40th QSO).
  Repeat contacts later in the evening get their own QSO ("welcome back").
- **Callsigns**: trust the home operators' read-back over the remote's own garbled spelling; ICAO
  words map to letters (Delta=D, Lima=L, Juliet=J, Quebec=Q, …; Whisper writes "Sulu", "Foxport",
  "Yenki", "Julia" for Zulu, Foxtrot, Yankee, Juliet). Mark a call you are unsure of with
  `"uncertain": true` – QRZ later confirms or contradicts it (a QRZ name that matches the name
  heard on air is a strong confirmation; "not found" means the call is probably wrong).
- **Text fixes** (`fix_text`): garbled callsign lines of remote stations, obvious mishearings.
  Keep the speaker's wording; use `[unverständlich]` and `…` for what cannot be heard – those
  transmissions are flagged uncertain automatically. Common Whisper errors are fixed by the script
  already (see the `SUBS` list in `build_session.py`).
- **Speaker overrides** (`speaker`): only for clips the report below shows as doubtful.

## 4. Build, check, repeat

```
source $WORK/env.sh && $PY ${CLAUDE_SKILL_DIR}/scripts/build_session.py $WORK/plan.json --report
```

It writes `$QSO_LIBRARY/<session_id>/` (audio hard-linked, no extra space) and prints a
report: per QSO the clips with side, speaker and text, plus every doubtful decision (TX clips without
a voice embedding, voice and TX/RX disagreeing, remote clips that sound like a home operator). Read
it, fix the plan, run again until it is clean. Then:

```
source $WORK/env.sh && $QSOPLAYER validate $QSO_LIBRARY/<session_id>
```

How speakers are decided (so you can judge the report): TX clips belong to the home side – the
recorded CQ if it matches the CQ reference ≥ 0.97, else the operator whose voice references match
best; RX clips belong to the remote party of the QSO; RX clips over 40 s are other stations'
traffic heard on the frequency ("📻 Mitgehört"); clips with no usable text are noise. Two operators
scoring within 0.03 of each other are reported – decide those by content ("der Marius hier",
who held the microphone in the clips around it) and put the result into `speaker`. Without Icom
data the voice score decides (home if ≥ 0.77 – the threshold that worked on both evenings).

## 5. Pictures, names, package

```
source $WORK/env.sh && $QSOPLAYER qrz $QSO_LIBRARY/<session_id>
source $WORK/env.sh && $QSOPLAYER pack $QSO_LIBRARY/<session_id> $(dirname $QSO_LIBRARY)/<EVENT>-<YYYY-MM-DD>.qsop
source $WORK/env.sh && $QSOPLAYER validate $(dirname $QSO_LIBRARY)/<EVENT>-<YYYY-MM-DD>.qsop
```

`qrz` needs the user's QRZ XML subscription login in `~/.config/qsoplayer/qrz.env`
(`QRZ_USER=`, `QRZ_PASSWORD=`, chmod 600). If it is missing, ask the user to create it with a `!`
command – never ask for the password in chat, never print it, never put it into a session. Names
heard on air are kept; QRZ adds `fullName` and fills in missing names; club calls are left out of
group first names. Compare QRZ names with the names heard on air and report mismatches.

For passing the file on (mail, messenger, 30 MB upload limits) also write a small copy:
`$QSOPLAYER pack -compress m4a … <EVENT>-<YYYY-MM-DD>-klein.qsop` (needs ffmpeg; without one,
`$PY -m pip install imageio-ffmpeg` gives a static binary – pass it with `-ffmpeg`). M4A plays on
every device incl. iPhone; `-compress opus` is a bit smaller. Waveforms, durations and QRG survive.

Keep the `.qsop` outside the library folder (next to it, as above), otherwise the session shows
up twice in the player. To look at it: `$QSOPLAYER serve -lib $QSO_LIBRARY` (http://127.0.0.1:8737). If a QSOPlayer
server is running (`pgrep -x qsoplayer`), restart it so it shows the new session.

## 6. Report to the user

Say what was produced (path of the `.qsop`, size, QSOs, transmissions, minutes, bands/modes, how many
stations got pictures and names), then what is uncertain, specifically: callsigns QRZ did not know,
QRZ names that contradict the air, transcripts flagged uncertain, speaker decisions you overrode.
Mention that the `.qsop` contains other people's photos and full names. Keep it short.

## Things that went wrong before (so they do not again)

- `head`/`pkill -f` on long-running commands: `cmd | head -5` kills the command after 5 lines,
  and `pkill -f qsoplayer serve…` matches your own shell – use `pkill -x qsoplayer`.
- Do not "correct" what you cannot hear: a guessed callsign without a flag ends up on someone
  else's QRZ photo.
- Remote stations sometimes keep the microphone for several operators – that is one party for
  the group (`DB6NL + DB4LL + DC4QD`), not three.
