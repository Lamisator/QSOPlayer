#!/usr/bin/env python3
"""build_session.py PLAN.json [--report] [--library /workspace/qso-library]

Builds a QSOPlayer session folder (session.json + hard-linked audio/) from
  PLAN.json            written by Claude (see references/plan-format.md)
  WORK/all.json        transcripts      (transcribe.py --merge)
  WORK/icom.json       QRG/mode/TX-RX   (icom_meta.py, optional)
  WORK/emb.json        voice embeddings (embed.py, optional)
  WORK/prompt.txt      Whisper prompt   (to strip prompt leaks)
WORK is the folder of PLAN.json. --report prints every clip and the doubtful decisions.
"""
import argparse, collections, json, math, os, re, shutil, sys

VOICE_HOME = 0.77      # voice score above which a clip sounds like a home operator (both evenings)
CQ_MATCH = 0.97        # the recorded CQ loop matches its reference almost exactly
MONITOR_SECONDS = 40   # RX clips longer than this are other stations' traffic heard on the frequency

# Common Whisper mistakes in German QSOs (collected on the WNA/WSA evenings).
SUBS = [
    (r"Rufzeichen im ICAO(-A[^\s,.]*)?( im)?( Alphabet)?[.,:]?\s*", ""),
    (r"\bgelockt\b", "geloggt"), (r"\bgelosst\b", "geloggt"), (r"\baufgelockt\b", "aufgeloggt"),
    (r"\bim (Lock|Lok)(-On)?\b", "im Log"), (r"\bLocks\b", "Log"), (r"\bLock\b", "Log"),
    (r"Delta,? (Mic|Maik|March|Mark II|Mark)\b", "Delta Mike"),
    (r"\b(Yenki|Jenki|Genki|Junkic)\b", "Yankee"),
    (r"\b(Foxport|Foxford|Fox Ford|Foxhut|Foxot|Foxtor|Foxroth|Fox Trotz)\b", "Foxtrot"),
    (r"\b(Sulu|Solo|Julu)\b", "Zulu"), (r"\bOskar\b", "Oscar"), (r"\bOsko\b", "Oscar"),
    (r"\b(Rotter|Rotscher|Rotscha|Rocha)\b", "Roger"),
    (r"\b(Giuliet|Juliette|Julia|Giulia)\b", "Juliet"), (r"\b(Quebeck|Quirbeck|QVAC)\b", "Quebec"),
    (r"(GOTYX|Gotti X|Guti-Ax|gut, die X|GoodDX)", "Good DX"), (r"\bCoils\b", "Calls"),
    (r"\bOntario (\d)[,.]?(\d)\b", r"Oscar \1\2"), (r"\bOscar(\d\d)\b", r"Oscar \1"), (r"\bNancy ?20\b", "N20"),
    (r"\b(QOZ|QAZ|QZ)\b", "QRZ"), (r"\bQS von\b", "QRZ von"), (r"\bVector\b", "Victor"),
    (r"\bDK ?(0|Null) ?BO\b", "DK0BO"), (r"\bDK 0 BO\b", "DK0BO"),
    (r"\b([A-Z]{2}\d) ([A-Z]{2,3})\b", r"\1\2"),            # "DM2 LAP" -> "DM2LAP"
    (r"\bWestphal(en)?\b", "Westfalen"), (r"\bCQ (Vienna|Verna|VNA|GNA)\b", "CQ WNA"),
    (r"\b(AWD-A|ABDH)\b", "AWDH"), (r"\bWhiskey\b", "Whisky"), (r"\bU38\b", "O38"),
    (r"Kilo Null\. Bravo Oscar", "Kilo Null Bravo Oscar"),
    (r"\s{2,}", " "),
]


def clean(text, prompt_sents):
    t = text.strip()
    for a, b in SUBS:
        t = re.sub(a, b, t)
    # a clip that only repeats a sentence of the Whisper prompt is a prompt leak
    if t.strip(" .,") and all(s.strip(" .,") in prompt_sents for s in re.split(r"(?<=[.!?])\s+", t) if s.strip(" .,")):
        return ""
    t = t.strip(" ,")
    if not t.strip(" ."):
        return ""
    return t if t[-1] in ".?!…" else t + "."


def tstr(name):
    s = name.split("_")[1][:6]
    return f"{s[:2]}:{s[2:4]}:{s[4:]}"


def unit(v):
    n = math.sqrt(sum(x * x for x in v)) or 1
    return [x / n for x in v]


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("plan")
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--library", default=os.environ.get("QSO_LIBRARY", "/workspace/qso-library"))
    a = ap.parse_args()
    work = os.path.dirname(os.path.abspath(a.plan))
    plan = json.load(open(a.plan))
    load = lambda n, d: json.load(open(os.path.join(work, n))) if os.path.exists(os.path.join(work, n)) else d
    rows = load("all.json", None)
    if rows is None:
        sys.exit("WORK/all.json missing – run transcribe.py --merge first")
    icom, emb = load("icom.json", {}), load("emb.json", {})
    prompt = open(os.path.join(work, "prompt.txt")).read() if os.path.exists(os.path.join(work, "prompt.txt")) else ""
    prompt_sents = {s.strip(" .,:") for s in re.split(r"[.:]\s*", prompt) if s.strip()} | {"Rufzeichen im ICAO-Alphabet"}
    emb = {k: unit(v) for k, v in emb.items()}
    by_time = {tstr(r["file"]): r for r in rows}

    # ---- parties
    homes = plan["home_parties"]
    refs = {}
    for p in homes:
        vecs = [emb[by_time[t]["file"]] for t in p.get("refs", []) if t in by_time and by_time[t]["file"] in emb]
        if p.get("refs") and not vecs:
            print(f"warning: no usable voice reference for {p['id']}")
        if vecs:
            refs[p["id"]] = unit([sum(x) for x in zip(*vecs)])
    cq_ids = [p["id"] for p in homes if p.get("kind") == "recording"]
    ops = [p["id"] for p in homes if p.get("kind", "operator") != "recording"]
    parties = {}
    for p in homes:
        q = {k: v for k, v in p.items() if k not in ("refs",)}
        q.setdefault("kind", "operator"); q["side"] = "home"
        parties[p["id"]] = q
    qsos = sorted(plan["qsos"], key=lambda q: q["start"])
    uncertain_calls = []
    for q in qsos:
        p = dict(q["party"])
        if p.pop("uncertain", False):
            uncertain_calls.append(p["id"])
        p.setdefault("side", "remote"); p.setdefault("kind", "station")
        parties.setdefault(p["id"], p)
    noise = {"id": "noise", "name": "Rauschen", "side": "other", "kind": "noise"}
    monitor = {"id": "monitor", "name": "Mitgehört", "side": "other", "kind": "monitor"}

    # ---- clips
    fixes, overrides = plan.get("fix_text", {}), plan.get("speaker", {})
    txs, doubts, used = [], [], set()
    qi, last_op = -1, {}
    for r in rows:
        t = tstr(r["file"])
        while qi + 1 < len(qsos) and t >= qsos[qi + 1]["start"]:
            qi += 1
        if qi < 0:
            doubts.append(f"{t} before the first QSO start ({qsos[0]['start']}) – clip dropped")
            continue
        q = qsos[qi]
        remote = q["party"]["id"]
        text = fixes[t] if t in fixes else clean(r["text"], prompt_sents)
        v = icom.get(r["file"])
        direction = v[2] if v else ""
        e = emb.get(r["file"])
        scores = {pid: dot(e, vec) for pid, vec in refs.items()} if e else {}
        op_scores = {k: s for k, s in scores.items() if k in ops}
        best_op = max(op_scores, key=op_scores.get) if op_scores else None
        why = ""
        if t in overrides:
            pid, why = overrides[t], "override"
        elif not text.strip():
            pid, why = "noise", "no text"
        elif direction == "rx" and r["dur"] > MONITOR_SECONDS:
            pid, why = "monitor", f"RX > {MONITOR_SECONDS} s"
        elif direction == "tx" or (not direction and op_scores and max(op_scores.values()) >= VOICE_HOME) or (not direction and any(scores.get(c, 0) >= CQ_MATCH for c in cq_ids)):
            cq = [c for c in cq_ids if scores.get(c, 0) >= CQ_MATCH]
            if cq:
                pid, why = cq[0], "CQ match"
            elif best_op:
                pid, why = best_op, "voice"
                ranked = sorted(op_scores.values(), reverse=True)
                if len(ranked) > 1 and ranked[0] - ranked[1] < 0.03:
                    others = ", ".join(f"{k} {v:.2f}" for k, v in sorted(op_scores.items(), key=lambda kv: -kv[1]))
                    doubts.append(f"{t} operators sound alike here ({others}) → {best_op}: {text[:60]}")
                if direction == "tx" and max(op_scores.values()) < 0.70:
                    doubts.append(f"{t} TX but voice matches no operator well ({best_op} {max(op_scores.values()):.2f}): {text[:60]}")
            else:
                pid = last_op.get(qi) or (ops[0] if ops else homes[0]["id"])
                why = "no voice"
                doubts.append(f"{t} TX without voice embedding ({r['dur']} s) → {pid}: {text[:60]}")
        else:
            pid, why = remote, "RX" if direction else "voice < home"
            if direction == "rx" and op_scores and max(op_scores.values()) >= 0.85:
                doubts.append(f"{t} RX but sounds like {best_op} ({max(op_scores.values()):.2f}): {text[:60]}")
        if pid in ops:
            last_op[qi] = pid
        if pid == "noise":
            parties["noise"] = noise
        elif pid == "monitor":
            parties["monitor"] = monitor
        elif pid not in parties:
            sys.exit(f"{t}: unknown party {pid!r} in speaker override")
        used.add((qi, pid))
        tx = {"id": f"t{len(txs) + 1:04d}", "qso": f"q{qi + 1:02d}", "party": pid, "start": t,
              "audio": "audio/" + r["file"], "text": text}
        if "[unverständlich]" in text or "…" in text:
            tx["uncertain"] = True
        if v:
            tx["frequency"], tx["mode"], tx["direction"] = v[0], v[1], v[2]
        txs.append(tx)
        tx["_why"], tx["_score"] = why, max(scores.values()) if scores else None

    # ---- QSOs with their participants and main QRG/mode
    qso_out = []
    for i, q in enumerate(qsos):
        mine = [x for x in txs if x["qso"] == f"q{i + 1:02d}"]
        if not mine:
            doubts.append(f"QSO {q['title']} ({q['start']}) has no clips")
        ps = []
        for x in mine:
            if x["party"] not in ps and x["party"] not in ("noise", "monitor"):
                ps.append(x["party"])
        entry = {"id": f"q{i + 1:02d}", "title": q["title"], "subtitle": q.get("subtitle", ""), "parties": ps}
        rig = collections.Counter((x["frequency"], x["mode"]) for x in mine if "frequency" in x)
        if rig:
            (entry["frequency"], entry["mode"]), _ = rig.most_common(1)[0]
        qso_out.append(entry)

    sess = {"format": "qsoplayer/1"}
    for k in ("title", "event", "date", "timezone", "description", "home"):
        if plan.get(k):
            sess[k] = plan[k]
    sess["parties"] = list(parties.values())
    sess["qsos"] = qso_out
    sess["transmissions"] = [{k: v for k, v in x.items() if not k.startswith("_")} for x in txs]

    # ---- write the session folder
    out = os.path.join(a.library, plan["session_id"])
    os.makedirs(os.path.join(out, "audio"), exist_ok=True)
    for x in txs:
        src, dst = os.path.join(plan["folder"], x["audio"][6:]), os.path.join(out, x["audio"])
        if not os.path.exists(dst):
            try:
                os.link(src, dst)
            except OSError:
                shutil.copy2(src, dst)
    tmp = os.path.join(out, "session.json.tmp")
    with open(tmp, "w") as f:
        json.dump(sess, f, ensure_ascii=False, indent=1)
    os.replace(tmp, os.path.join(out, "session.json"))

    # ---- report
    if a.report:
        for i, q in enumerate(qso_out):
            print(f"== {q['id']} {q['title']}  [{q.get('frequency', 0) / 1e6:.4f} {q.get('mode', '')}]")
            for x in txs:
                if x["qso"] == q["id"] and x["party"] not in cq_ids:
                    sc = f"{x['_score']:.2f}" if x["_score"] is not None else "  - "
                    print(f"   {x['start']} {x.get('direction', '--'):2} {x['party'][:18]:18} {x['_why'][:9]:9} {sc} {x['text'][:80]}")
    print(f"\n{len(txs)} transmissions, {len(qso_out)} QSOs, {len(parties)} parties → {out}")
    sides = collections.Counter(parties[x["party"]]["side"] for x in txs)
    print("by side:", dict(sides), "| by reason:", dict(collections.Counter(x["_why"] for x in txs)))
    if uncertain_calls:
        print("callsigns marked uncertain:", ", ".join(uncertain_calls))
    print(f"\n{len(doubts)} doubtful decision(s):" if doubts else "\nno doubtful decisions")
    for d in doubts:
        print("  " + d)


if __name__ == "__main__":
    main()
