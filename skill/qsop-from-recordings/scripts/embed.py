#!/usr/bin/env python3
"""embed.py FOLDER WORK – Resemblyzer voice embedding of every clip with speech (WORK/emb.json).

Clips shorter than ~1 s or without transcribed text get none; long clips use their first 60 s.
"""
import json, os, sys

from resemblyzer import VoiceEncoder, preprocess_wav


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    folder, work = sys.argv[1:]
    rows = json.load(open(os.path.join(work, "all.json")))
    enc = VoiceEncoder("cpu", verbose=False)
    out = {}
    for r in rows:
        if r["dur"] < 1.2 or not r["text"].strip():
            continue
        w = preprocess_wav(os.path.join(folder, r["file"]))
        if len(w) < 16000 * 0.8:
            continue
        out[r["file"]] = [round(float(x), 5) for x in enc.embed_utterance(w[:16000 * 60])]
    json.dump(out, open(os.path.join(work, "emb.json"), "w"))
    print(f"{len(out)} of {len(rows)} clips embedded")


if __name__ == "__main__":
    main()
