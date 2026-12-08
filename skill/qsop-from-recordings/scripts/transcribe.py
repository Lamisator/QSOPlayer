#!/usr/bin/env python3
"""transcribe.py – German Whisper transcription of a folder of recordings, resumable.

  transcribe.py FOLDER WORK [--event NAME] [--calls "ICAO calls"] [--workers 2] [--limit N]
      start detached workers (returns immediately)
  transcribe.py FOLDER WORK --status     progress
  transcribe.py FOLDER WORK --merge      WORK/all.json + WORK/all.txt (with TX/RX and QRG if WORK/icom.json exists)

Model: faster-whisper large-v3-turbo, int8 on CPU, language de, VAD, beam 5,
no conditioning on previous text. Output: WORK/tx_<i>.jsonl, one line per file.
"""
import argparse, glob, json, os, subprocess, sys


def files_of(folder, limit=0):
    fs = sorted(glob.glob(os.path.join(folder, "*.wav")) + glob.glob(os.path.join(folder, "*.WAV")))
    return fs[:limit] if limit else fs


def done_files(work):
    done = set()
    for p in glob.glob(os.path.join(work, "tx_*.jsonl")):
        with open(p) as f:
            for line in f:
                try:
                    done.add(json.loads(line)["file"])
                except ValueError:
                    pass  # a line cut off by a kill; the file is redone
    return done


def worker(folder, work, part, parts, limit):
    from faster_whisper import WhisperModel
    prompt = open(os.path.join(work, "prompt.txt")).read().strip()
    threads = max(1, (os.cpu_count() or 8) // parts)
    model = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", cpu_threads=threads)
    done = done_files(work)
    out = os.path.join(work, f"tx_{part}.jsonl")
    with open(out, "a") as fo:
        for f in files_of(folder, limit)[part::parts]:
            name = os.path.basename(f)
            if name in done:
                continue
            try:
                segs, info = model.transcribe(f, language="de", beam_size=5, vad_filter=True,
                                              initial_prompt=prompt, condition_on_previous_text=False)
                segs = list(segs)
                row = {"file": name, "dur": round(info.duration, 2), "text": " ".join(s.text.strip() for s in segs)}
            except Exception as e:  # truncated/empty WAV (happened: files without RIFF header) – skip, do not die
                row = {"file": name, "dur": 0, "text": "", "error": str(e)[:200]}
            fo.write(json.dumps(row, ensure_ascii=False) + "\n")
            fo.flush()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder"); ap.add_argument("work")
    ap.add_argument("--event", default="Aktivitätsabend")
    ap.add_argument("--calls", default="", help="home calls spelled in ICAO, comma separated")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--limit", type=int, default=0, help="only the first N files (testing)")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--merge", action="store_true")
    ap.add_argument("--worker", nargs=2, type=int, help=argparse.SUPPRESS)
    a = ap.parse_args()
    os.makedirs(a.work, exist_ok=True)
    total = len(files_of(a.folder, a.limit))

    if a.worker:
        worker(a.folder, a.work, a.worker[0], a.worker[1], a.limit)
        return

    if a.status or a.merge:
        n = len(done_files(a.work) & {os.path.basename(f) for f in files_of(a.folder, a.limit)})
        alive = subprocess.run(["pgrep", "-f", f"transcribe.py {a.folder} {a.work} --worker"], capture_output=True, text=True).stdout.split()
        print(f"{n}/{total} transcribed, {len(alive)} worker(s) running")
        if a.status:
            return
        rows = {}
        for p in sorted(glob.glob(os.path.join(a.work, "tx_*.jsonl"))):
            for line in open(p):
                try:
                    r = json.loads(line)
                    rows[r["file"]] = r
                except ValueError:
                    pass
        rows = [rows[k] for k in sorted(rows)]
        json.dump(rows, open(os.path.join(a.work, "all.json"), "w"), ensure_ascii=False)
        icom = {}
        ip = os.path.join(a.work, "icom.json")
        if os.path.exists(ip):
            icom = json.load(open(ip))
        with open(os.path.join(a.work, "all.txt"), "w") as f:
            for r in rows:
                s = r["file"].split("_")[1][:6]
                v = icom.get(r["file"])
                rig = f"{v[2].upper()} {v[0] / 1e6:.4f} {v[1]}" if v else "--"
                f.write(f"{s[:2]}:{s[2:4]}:{s[4:]} {r['dur']:6.1f}s {rig} | {r['text']}\n")
        print(f"wrote all.json and all.txt ({len(rows)} clips)")
        return

    prompt = f"Amateurfunk, {a.event}: {a.calls}, QRZ, 73." if a.calls else f"Amateurfunk, {a.event}, QRZ, 73."
    with open(os.path.join(a.work, "prompt.txt"), "w") as f:
        f.write(prompt)
    for i in range(a.workers):
        log = open(os.path.join(a.work, f"log{i}"), "a")
        subprocess.Popen([sys.executable, os.path.abspath(__file__), a.folder, a.work, "--worker", str(i), str(a.workers)]
                         + (["--limit", str(a.limit)] if a.limit else []),
                         stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    print(f"started {a.workers} worker(s) for {total - len(done_files(a.work))} of {total} files; prompt: {prompt}")


if __name__ == "__main__":
    main()
