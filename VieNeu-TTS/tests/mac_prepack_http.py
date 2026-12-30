"""Counterbalanced private HTTP trials with fixed decoding, no hardware playback."""

import http.client
import json
import os
from pathlib import Path
import subprocess
import sys
import time

PORT = 18084


def post(repeats):
    payload = dict(
        input=(
            "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. "
            * repeats
        ).strip(),
        voice="Trúc Ly",
        response_format="pcm",
        temperature=0.0,
    )
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=90)
    start = time.perf_counter()
    conn.request(
        "POST",
        "/v1/audio/speech",
        json.dumps(payload),
        {"Content-Type": "application/json"},
    )
    res = conn.getresponse()
    assert res.status == 200
    total = 0
    times = []
    while block := res.read1(65536):
        times.append(time.perf_counter() - start)
        total += len(block)
    elapsed = time.perf_counter() - start
    conn.close()
    assert total > 48000 and len(times) > 1
    return dict(
        ttfa_ms=round(times[0] * 1000),
        seconds=total / 96000,
        rtf=round(elapsed * 96000 / total, 5),
        max_read_gap_ms=round(1000 * max(b - a for a, b in zip(times, times[1:]))),
        reads=len(times),
    )


def trial(mode, path):
    env = dict(
        os.environ,
        HF_HOME=str(Path("models/hf").resolve()),
        HF_HUB_OFFLINE="1",
        HOST="127.0.0.1",
        PORT=str(PORT),
        VIENEU_BACKEND="onnx",
        VIENEU_DEVICE="cpu",
        VIENEU_PRECISION="fp32",
        VIENEU_ONNX_DIR="",
        VIENEU_QUEUE="4",
        VIENEU_QUEUE_TIMEOUT="20",
        VIENEU_LAZY="1",
        VIENEU_IDLE_SECONDS="60",
        VIENEU_SHARED_PREPACK=str(mode),
        PYTHONDONTWRITEBYTECODE="1",
    )
    with path.open("w") as log:
        proc = subprocess.Popen(
            [sys.executable, "-m", "apps.openai_speech"],
            env=env,
            stdout=log,
            stderr=log,
        )
        try:
            time.sleep(1)
            listener = subprocess.check_output(
                ["lsof", f"-tiTCP:{PORT}", "-sTCP:LISTEN"], text=True
            ).strip()
            assert listener == str(proc.pid)
            post(1)
            for i in range(2):
                row = post(10)
                assert bool("Using shared FP32" in path.read_text()) == bool(mode)
                print(json.dumps(dict(enabled=mode, trial=i, **row)), flush=True)
        finally:
            proc.terminate()
            proc.wait(timeout=15)


if __name__ == "__main__":
    for i, mode in enumerate((1, 0, 0, 1)):
        trial(mode, Path(sys.argv[1]) / f"test-{i}.log")
