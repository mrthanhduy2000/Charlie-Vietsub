"""Separate real speech from the inter-sentence zero packets in the streaming API."""

import json
import os
from pathlib import Path
import random
import sys

import numpy as np


def split(chunks):
    packets = []
    gaps = []
    for chunk in chunks:
        if not np.any(np.frombuffer(chunk, dtype="<i2")):
            gaps.append(len(chunk) // 2)
        else:
            packets.append(chunk)
    return np.frombuffer(b"".join(packets), dtype="<i2"), gaps


def run(mode, root):
    os.environ.update(
        HF_HOME=str(Path("models/hf").absolute()),
        HF_HUB_OFFLINE="1",
        VIENEU_DEVICE="cpu",
        VIENEU_BACKEND="onnx",
        VIENEU_ONNX_DIR="",
        VIENEU_PRECISION="fp32",
        VIENEU_SHARED_PREPACK="1" if mode == "shared" else "0",
    )
    from apps.openai_speech import Engine, SpeechRequest, render

    eng = Engine(warmup=False)
    assert eng.tts.engine.using_shared_prepack == (mode == "shared")
    req = SpeechRequest(
        input=(
            "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
            * 10
        ).strip(),
        response_format="pcm",
        temperature=0.8,
        voice="Trúc Ly",
    )
    with (root / "long-0.pcm").open("rb") as f:
        ref, gaps = split(
            f.read(n) for n in json.loads((root / "long-0.sizes").read_text())
        )
        assert not f.read()
    for i in range(2):
        np.random.seed(20261528)
        random.seed(20261528)
        chunks = list(render(eng, req, "long"))
        speech, pads = split(chunks)
        n = min(len(ref), len(speech))
        print(
            json.dumps(
                dict(
                    mode=mode,
                    trial=i,
                    reference_samples=len(ref),
                    speech_samples=len(speech),
                    reference_pads=gaps,
                    pads=pads,
                    packets=len(chunks),
                    max_delta=int(np.max(abs(ref[:n].astype(np.int32) - speech[:n]))),
                    corr=float(np.corrcoef(ref[:n], speech[:n])[0, 1]),
                )
            ),
            flush=True,
        )


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]))
