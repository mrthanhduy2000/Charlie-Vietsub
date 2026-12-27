"""Compare eager auxiliary sessions and on-demand sessions with matched sampling."""

import ctypes as c
import json
import os
from pathlib import Path
import random
import sys
import threading
import time

import numpy as np


def run(mode, output):
    os.environ.update(
        HF_HOME=str(Path("models/hf").absolute()),
        HF_HUB_OFFLINE="1",
        VIENEU_BACKEND="onnx",
        VIENEU_DEVICE="cpu",
        VIENEU_PRECISION="fp32",
        VIENEU_ONNX_DIR="",
    )
    from apps.openai_speech import Engine, SpeechRequest, render

    lib = c.CDLL("/usr/lib/libSystem.B.dylib")
    peak = [0, 0]

    def sample():
        usage = (c.c_uint64 * 32)()
        assert lib.proc_pid_rusage(os.getpid(), 0, c.byref(usage)) == 0
        result = [round(usage[i] / 1048576, 2) for i in (9, 8)]
        for i in (0, 1):
            peak[i] = max(peak[i], result[i])
        return result

    def monitor():
        while True:
            sample()
            time.sleep(0.025)

    threading.Thread(target=monitor, daemon=True).start()
    start = time.perf_counter()
    eng = Engine(warmup=False)
    core = eng.tts.engine
    assert core._sess_codec_dec is None and not core._denoiser_checked
    if mode == "eager":
        assert core.sess_codec_dec and core.denoiser
    print(
        json.dumps(
            dict(
                mode=mode, init_s=round(time.perf_counter() - start, 3), loaded=sample()
            )
        ),
        flush=True,
    )
    for j, n in enumerate([1, 1, 1, 1, 1, 10]):
        np.random.seed(234 + j)
        random.seed(234 + j)
        req = SpeechRequest(
            input=(
                "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
                * n
            ).strip(),
            response_format="pcm",
            voice="Trúc Ly",
        )
        t = time.perf_counter()
        stream = render(eng, req, "probe")
        data = next(stream)
        first = time.perf_counter() - t
        data += b"".join(stream)
        elapsed = time.perf_counter() - t
        print(
            json.dumps(
                dict(
                    case=j,
                    ttfa_ms=round(first * 1000),
                    rtf=round(elapsed * 96000 / len(data), 4),
                    samples=len(data) // 2,
                    mem=sample(),
                    peak=peak.copy(),
                )
            ),
            flush=True,
        )
        path = output / f"eager-{j}.raw"
        if mode == "eager":
            path.write_bytes(data)
        else:
            a = np.frombuffer(path.read_bytes(), dtype="<i2").astype(float)
            b = np.frombuffer(data, dtype="<i2").astype(float)
            assert len(a) == len(b)
            print(
                json.dumps(
                    dict(
                        case=j,
                        max_pcm_delta=int(np.max(np.abs(a - b))),
                        correlation=float(np.corrcoef(a, b)[0, 1]),
                    )
                )
            )
    if mode == "lazy":
        assert core._sess_codec_dec is None and not core._denoiser_checked
        core.sess_codec_step = None
        assert (
            len(
                b"".join(
                    render(eng, SpeechRequest(input="Xin chào các bạn."), "fallback")
                )
            )
            > 10000
        )
        assert core._sess_codec_dec is not None and not core._denoiser_checked
        assert core.denoiser and core._denoiser_checked
        print(json.dumps(dict(fallback=True, denoiser=True)))


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]))
