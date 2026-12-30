"""Build a silent, self-contained comparison view with Praat contours."""

import csv
import json
from pathlib import Path
import sys
import parselmouth as pm
from scipy.signal import resample_poly
import soundfile as sf


def build(root, out):
    with (out / "pairs.csv").open(encoding="utf-8-sig") as f:
        data = list(csv.DictReader(f))
    for row in data:
        wav = root / ("audio-" + row["id"].split("-")[0]) / (row["key"] + ".wav")
        x, sr = sf.read(wav, dtype="float32")
        assert sr == 48000
        pitch = pm.Sound(resample_poly(x, 1, 3), sampling_frequency=16000).to_pitch(
            time_step=0.01, pitch_floor=65, pitch_ceiling=500
        )
        row["f0"] = pitch.selected_array["frequency"].round().astype(int).tolist()
        row["x0"] = round(pitch.x1, 5)
    template = Path(__file__).with_suffix(".html").read_text()
    (out / "index.html").write_text(
        template.replace(
            "/*DATA*/[]", json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
        )
    )


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
