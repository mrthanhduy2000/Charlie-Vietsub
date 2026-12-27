"""Measure local synthetic WAV files. Run 'speaker' in the server venv and 'speech' in the analysis venv."""

import json
from pathlib import Path
import sys
import time
import numpy as np
import soundfile as sf


def speaker():
    import onnxruntime as ort
    from vieneu._v3_turbo_engine.speaker.onnx_extractor import OnnxSpeakerEncoder

    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 2
    opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
    model = next(Path("models/hf/hub").glob("*Vie*/snapshots/*/speaker_encoder.onnx"))
    encoder = OnnxSpeakerEncoder(str(model), sess_options=opt)
    presets = json.loads(Path("src/vieneu/assets/voices_v3_turbo.json").read_text())[
        "presets"
    ]

    def measure(samples, voice):
        a = encoder.embed(samples, 48000).flatten()
        b = np.asarray(presets[voice]["speaker_emb"]).flatten()
        return dict(sim=float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b))))

    return measure


def speech():
    import parselmouth as pm
    import mlx_whisper
    from scipy.signal import resample_poly

    model = next(
        (
            Path.home()
            / ".cache/huggingface/hub/models--mlx-community--whisper-large-v3-turbo-q4/snapshots"
        ).glob("*/weights.npz")
    ).parent

    def measure(samples, voice):
        x = resample_poly(samples, 1, 3)
        f = (
            pm.Sound(x, sampling_frequency=16000)
            .to_pitch(time_step=0.01, pitch_floor=65, pitch_ceiling=500)
            .selected_array["frequency"]
        )
        hz = f[f > 0]
        q = np.percentile(hz, [10, 50, 90])
        rms = np.sqrt(
            np.mean(samples[: len(samples) // 480 * 480].reshape(-1, 480) ** 2, axis=1)
        )
        active = np.flatnonzero(rms > max(0.001, np.max(rms) * 0.032))
        gaps = np.diff(active) - 1
        t = mlx_whisper.transcribe(
            x.astype(np.float32),
            path_or_hf_repo=str(model),
            language="vi",
            temperature=0.0,
            condition_on_previous_text=False,
            verbose=None,
            without_timestamps=True,
        )["text"]
        return dict(
            hyp=t.strip(),
            seconds=len(samples) / 48000,
            pitch=float(q[1]),
            span=float(12 * np.log2(q[2] / q[0])),
            pause_ms=int(10 * gaps[gaps >= 12].sum()),
            clip=int((abs(samples) >= 32767 / 32768).sum()),
            end_st=float(12 * np.log2(np.median(hz[-15:]) / q[1])),
        )

    return measure


def naturalness(root):
    import onnxruntime as ort
    import soxr

    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    session = ort.InferenceSession(
        str(root / "utmos22_strong.onnx"), options, providers=["CPUExecutionProvider"]
    )

    def measure(samples, voice):
        x = soxr.resample(samples, 48000, 16000)
        score = session.run(["mos"], {"wave": x[None, :]})[0].item()
        assert np.isfinite(score)
        return dict(utmos=score)

    return measure


def run(root, mode):
    measure = {
        "speaker": speaker,
        "speech": speech,
        "naturalness": lambda: naturalness(root),
    }[mode]()
    out = root / (mode + ".jsonl")
    done = (
        {json.loads(line)["id"] for line in out.read_text().splitlines()}
        if out.exists()
        else set()
    )
    cases = json.loads((root / "cases.json").read_text())
    with out.open("a") as log:
        for p in ["fp32", "int8"]:
            for item in cases:
                key = p + "-" + item["key"]
                if key in done:
                    continue
                wav = root / ("audio-" + p) / (item["key"] + ".wav")
                for _ in range(180):
                    if wav.exists():
                        break
                    time.sleep(1)
                x, sr = sf.read(wav, dtype="float32")
                assert sr == 48000
                row = dict(id=key, **measure(x, item["voice"]))
                print(json.dumps(row, ensure_ascii=False), file=log, flush=True)
                print(key, row, flush=True)


if __name__ == "__main__":
    run(Path(sys.argv[1]), sys.argv[2])
