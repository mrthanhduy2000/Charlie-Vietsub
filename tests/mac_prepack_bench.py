"""Offline A/B on macOS, first run reference, then shared against the same directory."""

import ctypes
import json
import os
from pathlib import Path
import random
import sys
import threading
import time

import numpy as np


def run(mode, root):
    if mode not in {"reference", "shared"}:
        raise ValueError(mode)
    root.mkdir(exist_ok=True, parents=True)
    os.environ.update(
        HF_HOME=str(Path("models/hf").absolute()),
        HF_HUB_OFFLINE="1",
        VIENEU_BACKEND="onnx",
        VIENEU_DEVICE="cpu",
        VIENEU_PRECISION="fp32",
        VIENEU_ONNX_DIR="",
        VIENEU_SHARED_PREPACK="1" if mode == "shared" else "0",
    )
    from apps.openai_speech import Engine, SpeechRequest, render

    lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    peak = [0, 0]

    def sample():
        usage = (ctypes.c_uint64 * 32)()
        if lib.proc_pid_rusage(os.getpid(), 0, ctypes.byref(usage)):
            raise OSError("proc_pid_rusage failed")
        mem = [round(usage[i] / 1048576, 2) for i in [9, 8]]
        for i, value in enumerate(mem):
            peak[i] = max(peak[i], value)
        return mem

    def monitor():
        while True:
            sample()
            time.sleep(0.02)

    threading.Thread(target=monitor, daemon=True).start()
    start = time.monotonic()
    eng = Engine(warmup=False)
    core = eng.tts.engine
    assert getattr(core, "using_shared_prepack", False) == (mode == "shared")
    print(
        json.dumps(
            dict(
                mode=mode,
                init=round(time.monotonic() - start, 3),
                loaded=sample(),
                peak=peak,
            )
        ),
        flush=True,
    )
    voices = [v["id"] for v in eng.voices()]
    assert len(voices) == 25
    cases = [
        ("question", "Sao hôm qua bạn không gọi lại cho mình?", 0.0),
        ("tones", "Mẹ bảo bé bẻ bắp, bỏ vào giỏ rồi mang về cho bà.", 0.8),
        (
            "lecture",
            "Khi nhiệt độ tăng, nước bốc hơi nhanh hơn, nhưng lượng nước vẫn được bảo toàn.",
            0.0,
        ),
    ]
    for j, (kind, text, temp) in enumerate(
        cases
        + [
            (
                "long",
                "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
                * 10,
                0.8,
            )
        ]
    ):
        for i, voice in enumerate(voices if kind != "long" else ["Trúc Ly"]):
            seed = 20261228 + j * 100 + i
            np.random.seed(seed)
            random.seed(seed)
            key = f"{kind}-{i}"
            req = SpeechRequest(
                input=text.strip(), voice=voice, temperature=temp, response_format="pcm"
            )
            ts = time.monotonic()
            stream = render(eng, req, key)
            chunks = [next(stream)]
            ttfa = time.monotonic() - ts
            chunks.extend(stream)
            elapsed = time.monotonic() - ts
            pcm = np.frombuffer(b"".join(chunks), dtype="<i2")
            assert len(pcm) > 4800 and np.any(pcm)
            row = dict(
                case=key,
                voice=voice,
                temperature=temp,
                seed=seed,
                ttfa_ms=round(ttfa * 1000, 2),
                rtf=round(elapsed * 48000 / len(pcm), 5),
                samples=len(pcm),
                chunks=len(chunks),
                mem=sample(),
                peak=peak,
            )
            ref = root / (key + ".pcm")
            if mode == "reference":
                ref.write_bytes(pcm.tobytes())
                (root / (key + ".sizes")).write_text(json.dumps(list(map(len, chunks))))
            else:
                a = np.fromfile(ref, dtype="<i2")
                n = min(len(a), len(pcm))
                row.update(
                    same_length=len(a) == len(pcm),
                    same_chunks=json.loads((root / (key + ".sizes")).read_text())
                    == list(map(len, chunks)),
                    max_delta=int(np.abs(a[:n].astype(np.int32) - pcm[:n]).max()),
                    corr=round(float(np.corrcoef(a[:n], pcm[:n])[0, 1]), 12),
                )
            print(json.dumps(row, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]))
