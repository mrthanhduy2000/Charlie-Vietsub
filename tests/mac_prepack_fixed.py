"""Hold the codec packet cap constant to isolate time-based join padding. Test only."""

import json
import os
from pathlib import Path
import random
import sys
import numpy as np


def run(mode, root):
    if mode not in {"reference", "shared"}:
        raise ValueError(mode)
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
    core = eng.tts.engine
    assert core.using_shared_prepack == (mode == "shared")
    original = core.infer_stream

    def fixed(*args, **kwargs):
        return original(*args, **dict(kwargs, chunk_frames=4))

    core.infer_stream = fixed
    for i, (voice, line, count, temp) in enumerate(
        [
            (
                "Trúc Ly",
                "Hôm nay trời đẹp, chúng ta cùng đi dạo quanh hồ và nghe tiếng chim hót. ",
                10,
                0.8,
            ),
            (
                "Minh Quân Pro",
                "Khi nhiệt độ tăng, nước bốc hơi nhanh hơn, nhưng lượng nước vẫn được bảo toàn. ",
                6,
                0.0,
            ),
            ("Ngọc Trân", "Mẹ bảo bé bẻ bắp, bỏ vào giỏ rồi mang về cho bà. ", 6, 0.8),
        ]
    ):
        np.random.seed(20261528 + i)
        random.seed(20261528 + i)
        req = SpeechRequest(
            input=(line * count).strip(),
            response_format="pcm",
            temperature=temp,
            voice=voice,
        )
        chunks = list(render(eng, req, "controlled"))
        pcm = np.frombuffer(b"".join(chunks), dtype="<i2")
        sizes = list(map(len, chunks))
        fname = root / f"controlled-{i}.pcm"
        idx = root / f"controlled-{i}.sizes"
        result = dict(
            mode=mode,
            voice=voice,
            samples=len(pcm),
            chunks=len(chunks),
            zero_samples=[len(c) // 2 for c in chunks if not any(c)],
        )
        if mode == "reference":
            fname.write_bytes(pcm.tobytes())
            idx.write_text(json.dumps(sizes))
        else:
            ref = np.fromfile(fname, dtype="<i2")
            n = min(len(ref), len(pcm))
            result.update(
                same_length=len(ref) == len(pcm),
                same_packets=sizes == json.loads(idx.read_text()),
                max_delta=int(np.max(abs(ref[:n].astype(np.int32) - pcm[:n]))),
                correlation=float(np.corrcoef(ref[:n], pcm[:n])[0, 1]),
            )
        print(json.dumps(result, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]))
