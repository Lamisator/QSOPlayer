#!/usr/bin/env python3
"""icom_meta.py FOLDER OUT.json – frequency, mode and TX/RX of every Icom voice recorder WAV.

Icom radios (IC-9700, IC-705, IC-905, …) write a LIST/INFO/INAM chunk like
"IC-9700 Voice Recorder Data   144.233.00 USB    ----.---.-- ------ -- TX 2026-12-08 18:00:43".
Writes {file: [hz, mode, "tx"|"rx"] or null} and prints an overview.
"""
import collections, glob, json, os, re, struct, sys

INAM = re.compile(rb"IC-\S+ Voice Recorder Data\s+(\d+)\.(\d{3})\.(\d{2})\s+(\S+)\s+\S+\s+\S+\s+\S+\s+(TX|RX)\b")


def icom(path):
    with open(path, "rb") as f:
        b = f.read()
    if b[:4] != b"RIFF" or b[8:12] != b"WAVE":
        return None
    i = 12
    while i + 8 <= len(b):
        cid, sz = b[i:i + 4], struct.unpack("<I", b[i + 4:i + 8])[0]
        if cid == b"LIST":
            m = INAM.search(b[i + 8:i + 8 + sz])
            if m:
                hz = int(m.group(1)) * 1_000_000 + int(m.group(2)) * 1000 + int(m.group(3)) * 10
                return [hz, m.group(4).decode().upper(), m.group(5).decode().lower()]
        i += 8 + sz + (sz & 1)
    return None


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    folder, out = sys.argv[1:]
    files = sorted(glob.glob(os.path.join(folder, "*.wav")) + glob.glob(os.path.join(folder, "*.WAV")))
    rows = {os.path.basename(f): icom(f) for f in files}
    with open(out, "w") as f:
        json.dump(rows, f)
    have = [v for v in rows.values() if v]
    print(f"{len(rows)} WAV files, {len(have)} with Icom data")
    if not have:
        print("no Icom data: speakers will be decided by voice only (threshold 0.77)")
        return
    print("TX/RX:", dict(collections.Counter(v[2] for v in have)))
    print("QRG/mode:", ", ".join(f"{hz / 1e6:.4f} {mode} ×{n}" for (hz, mode), n in collections.Counter((v[0], v[1]) for v in have).most_common()))
    prev = None
    for name, v in rows.items():
        if v and (v[0], v[1]) != prev:
            print(f"  from {name}: {v[0] / 1e6:.4f} MHz {v[1]}")
            prev = (v[0], v[1])


if __name__ == "__main__":
    main()
