"""Summarize paired measurements. No playback, downloads or human ratings."""

import csv
import json
from pathlib import Path
import re
import sys
import unicodedata as ud
from statistics import mean, median

import numpy as np
from rapidfuzz.distance import Levenshtein as lev

MARKS = "\u0300\u0301\u0303\u0309\u0323"


def words(text):
    return [
        "sáu" if token == "6" else token
        for token in re.findall(r"\w+", ud.normalize("NFC", text.lower()))
    ]


def strip_tone(token):
    return ud.normalize(
        "NFC", "".join(c for c in ud.normalize("NFD", token) if c not in MARKS)
    )


def metrics(item, features, sim):
    ref = words(item["text"])
    hyp = words(features["hyp"])
    edits = lev.editops(ref, hyp)
    tone = 0
    examples = []
    for op, i, j in edits:
        a = ref[i] if op != "insert" else ""
        b = hyp[j] if op != "delete" else ""
        if strip_tone(a) == strip_tone(b):
            tone += 1
        examples.append(a + ">" + b)
    return dict(
        **item,
        **features,
        sim=sim,
        n=len(ref),
        edits=len(edits),
        tone=tone,
        examples=" ".join(examples),
        char_edits=lev.distance("".join(ref), "".join(hyp)),
        chars=sum(map(len, ref)),
    )


def save(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as out:
        w = csv.DictWriter(out, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow(
                {k: round(v, 5) if isinstance(v, float) else v for k, v in r.items()}
            )


def run(root, out):
    out.mkdir(exist_ok=True, parents=True)
    cases = json.loads((root / "cases.json").read_text())

    def read(key):
        return {
            x["id"]: x
            for x in map(json.loads, (root / (key + ".jsonl")).read_text().splitlines())
        }

    speaker = read("speaker")
    features = read("speech")
    for key, value in read("naturalness").items():
        features[key]["utmos"] = value["utmos"]
    assert len(features) == len(speaker) == 2 * len(cases) == 400
    allrows = []
    voices = []
    models = ["fp32", "int8"]
    for i in range(25):
        pair = dict(voice=cases[8 * i]["voice"])
        for p in models:
            rows = []
            for item in cases[8 * i : 8 * i + 8]:
                key = p + "-" + item["key"]
                rows.append(metrics(item, features[key], speaker[key]["sim"]))
            allrows.extend(rows)
            for field in ("n", "edits", "tone", "clip", "char_edits", "chars"):
                pair[p + "_" + field] = sum(r[field] for r in rows)
            for field in (
                "seconds",
                "utmos",
                "sim",
                "span",
                "pitch",
                "pause_ms",
                "end_st",
            ):
                pair[p + "_" + field] = mean(r[field] for r in rows)
        voices.append(pair)
    save(out / "pairs.csv", allrows)
    save(out / "voices.csv", voices)
    rng = np.random.default_rng(20261227)
    indices = rng.integers(0, 25, size=(10000, 25))

    def array(p, f):
        return np.array([r[p + "_" + f] for r in voices])

    for metric in (
        "edits",
        "char_edits",
        "tone",
        "seconds",
        "sim",
        "utmos",
        "span",
        "pitch",
        "pause_ms",
        "end_st",
        "clip",
    ):
        denom = {"edits": "n", "char_edits": "chars", "tone": "n"}.get(metric)

        def value(p, idx):
            a = array(p, metric)[idx]
            if denom:
                return 100 * a.sum(axis=-1) / array(p, denom)[idx].sum(axis=-1)
            return a.mean(axis=-1)

        a, b = [value(p, np.arange(25)) for p in models]
        ci = np.percentile(value("int8", indices) - value("fp32", indices), [2.5, 97.5])
        print(
            metric,
            round(a, 5),
            round(b, 5),
            "delta",
            round(b - a, 5),
            "CI",
            ci.round(5),
        )
    for p in models:
        rows = [r for r in allrows if r["id"].startswith(p)]
        print(
            p,
            "TOTAL",
            {
                k: sum(r[k] for r in rows)
                for k in (
                    "edits",
                    "n",
                    "tone",
                    "char_edits",
                    "chars",
                    "clip",
                    "seconds",
                )
            },
        )
        for c in sorted(set(r["case"] for r in rows)):
            sub = [r for r in rows if r["case"] == c]
            print(
                c,
                sum(r["edits"] for r in sub),
                sum(r["n"] for r in sub),
                round(mean(r["span"] for r in sub), 2),
                round(mean(r["end_st"] for r in sub), 2),
                round(mean(r["pause_ms"] for r in sub)),
            )
    byid = {r["id"]: r for r in allrows}
    for f in ("seconds", "span", "pitch", "end_st", "sim", "pause_ms"):
        for label, p, q in [
            ("between", "fp32", "int8"),
            ("repeat", "fp32", "fp32"),
            ("repeat", "int8", "int8"),
        ]:
            delta = [
                abs(byid[f"{p}-{i:02d}-{j}"][f] - byid[f"{q}-{i:02d}-{k}"][f])
                for i in range(25)
                for j, k in (
                    [(1, 1), (3, 3), (6, 6), (7, 7)] if p != q else [(1, 6), (3, 7)]
                )
            ]
            print(f, label, p, round(mean(delta), 4), round(median(delta), 4))
    for r in voices:
        print(
            r["voice"],
            *[
                round(r[p + "_" + f], 3)
                for f in ("edits", "sim", "span")
                for p in models
            ],
        )


if __name__ == "__main__":
    run(Path(sys.argv[1]), Path(sys.argv[2]))
