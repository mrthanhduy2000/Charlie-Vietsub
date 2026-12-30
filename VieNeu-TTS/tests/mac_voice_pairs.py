"""Offline paired evaluation. Run from the repository root with the server venv."""

import json
import os
from pathlib import Path
import random
import sys

import numpy as np
import soundfile as sf

CASES = [
    ("statement", "Chiều nay, mình về nhà ăn cơm với mẹ nhé."),
    ("question", "Sao hôm qua bạn không gọi lại cho mình?"),
    ("surprise", "Ôi, đẹp quá! Mình cứ tưởng trời sẽ mưa."),
    ("tones", "Mẹ bảo bé bẻ bắp, bỏ vào giỏ rồi mang về cho bà."),
    ("consonants", "Trời trở lạnh, chị Lan xếp sáu chiếc lá xanh vào rổ."),
    (
        "lecture",
        "Khi nhiệt độ tăng, nước bốc hơi nhanh hơn, nhưng lượng nước vẫn được bảo toàn.",
    ),
    ("question2", "Sao hôm qua bạn không gọi lại cho mình?"),
    ("tones2", "Mẹ bảo bé bẻ bắp, bỏ vào giỏ rồi mang về cho bà."),
]


def generate(root, precision):
    from apps.openai_speech import Engine, SpeechRequest, render

    os.environ.update(
        HF_HOME=str(Path("models/hf").absolute()),
        HF_HUB_OFFLINE="1",
        VIENEU_DEVICE="cpu",
        VIENEU_BACKEND="onnx",
        VIENEU_PRECISION=precision,
        VIENEU_MAX_STREAMS="1",
    )
    os.environ["VIENEU_ONNX_DIR"] = (
        str((root / "int8").absolute()) if precision == "int8" else ""
    )
    eng = Engine(warmup=False)
    voices = eng.voices()
    assert len(voices) == 25
    manifest = []
    for i, v in enumerate(voices):
        for j, (case, text) in enumerate(CASES):
            seed = 20261227 + 100 * i + j
            key = f"{i:02d}-{j}"
            manifest.append(
                dict(key=key, voice=v["id"], case=case, text=text, seed=seed)
            )
    path = root / "cases.json"
    if path.exists():
        assert json.loads(path.read_text()) == manifest
    else:
        path.write_text(json.dumps(manifest, ensure_ascii=False))
    out = root / ("audio-" + precision)
    out.mkdir(exist_ok=True)
    for item in manifest:
        key = item["key"]
        if (out / (key + ".wav")).exists():
            continue
        random.seed(item["seed"])
        np.random.seed(item["seed"])
        req = SpeechRequest(
            input=item["text"], voice=item["voice"], response_format="pcm"
        )
        data = b"".join(render(eng, req, key))
        samples = np.frombuffer(data, dtype="<i2")
        assert len(samples) > 4800 and np.any(samples)
        sf.write(out / (key + ".tmp"), samples, 48000, format="WAV", subtype="PCM_16")
        (out / (key + ".tmp")).rename(out / (key + ".wav"))
        print(key, item["voice"], len(samples), flush=True)


if __name__ == "__main__":
    generate(Path(sys.argv[1]), sys.argv[2])
