# FP32 prepacked weights on Apple Silicon

**Optional on macOS 14 or newer, Apple Silicon, CPython 3.12 and ONNX Runtime 1.24.4.**
Charlie ships the reviewed native bridge and matrix table from version 3.4.3.
The installer ZIP contains `vieneu/Tiet-kiem-RAM.command`. It toggles only
`.charlie-shared-prepack` in a managed install. The preference applies on the
next service start. A developer can still set `VIENEU_SHARED_PREPACK=1` for
one test process. The library is ad-hoc signed and checked by SHA-256.
The original measurements below describe the earlier research build.

**Research build, opt-in only.** The installed LaunchAgent and the ordinary launcher
keep the standard ORT path. No change to precision, prompts, voice definitions,
sampling, codec or the admission gate. All trials used local files, without playback.

## Results on the 16 GiB Mac, 2026-12-28

The same 76 requests ran in separate FP32 processes with matched seeds. The
worker benchmark samples physical footprint and RSS from proc_pid_rusage every
20 ms. Means below are across request end points, peaks are sampled maxima.
Timings are medians across the 76 requests. Units are MiB and ms.

| Path | Loaded footprint | Mean footprint | Peak footprint | Peak RSS | TTFA | RTF |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | 1039.78 | 1268.06 | 1385.28 | 1364.77 | 162.74 | 0.23221 |
| Shared only | 664.60 | 895.62 | 1055.91 | 1399.81 | 170.38 | 0.22859 |
| Shared + aligned mapping | 568.55 | 845.97 | 957.42 | 1388.16 | 154.53 | 0.22811 |

The container alone saved 329.37 MiB at peak, 372.44 MiB on average. The
combination saved 427.86 MiB at peak and 422.10 MiB on average. Differences
between peaks include allocator high-water marks. Do not assign all the gain
to prepacking. Read-only file pages contribute to RSS and may be reclaimed by
macOS. Peak RSS rose 23.39 MiB in the combined worker test.

## Mechanism

The Python API in the installed ARM64 1.24.4 wheel has no shared prepack
container binding. A small pybind11 module uses that wheel's separate CPU
dylib through the [official ORT interface](https://onnxruntime.ai/docs/get-started/with-c.html).
It maps the original external data privately, constructs one OrtValue per
shared matrix, and uses AddInitializer with the respective name for each graph.
Both sessions use the same OrtPrepackedWeightsContainer. Cache eligibility
and content checks are implemented by [ORT 1.24.4](https://github.com/microsoft/onnxruntime/blob/v1.24.4/onnxruntime/core/framework/session_state.cc#L490-L542).
Native output buffers retain the sessions, container and mapping until the
last NumPy view is released. No process-global model lifetime.

The [pinned FP32 revision](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo/tree/61b85e3d937fbbacb387714180e8182823512523/onnx_update)
contains 133 external tensors per graph. All 84 matrices have different
names but matching offset, length, dimensions and type. The manifest stores
prefill name, decode name, offset in bytes, rows and columns. Only the 84
FP32 MatMul weights (396 MiB) are registered. Session logs confirmed 84 cache
hits per worker, 168 across the two smoke-test worker lifetimes. Keep the
mapping alive even after prepacking. Never reuse the table with a new graph.
Graph and table hashes, version, platform and byte bounds guard this path.

The uncompressed audio embedding in the original NPZ starts at an odd offset.
The runtime extracts one 48 MiB NPY from the verified heads file into a private
temporary directory, checks its digest, opens a read-only NumPy mapping and
unlinks the temporary file. No duplicate weights are shipped. The bridge lives in
`src/vieneu/_v3_turbo_engine/apple_arm64/`. Missing or unsupported components fall back to the original path.

## Signal tests

Each voice read the same three Vietnamese prompts, two at temperature zero
and one at the API default. The 75 paired short requests per comparison
had identical lengths, 11,777,280 samples in total per configuration. Maximum
absolute PCM16 difference was one unit. Dynamic packet boundaries varied.
The default long stream did differ in duration. In the raw first trials it
was 34.81 s for standard, 34.62 s for shared only, and 34.73 s for combined.
The unaligned correlations near 0.32 are recorded in the JSONL files.

The existing codec changes packet sizes according to elapsed time and buffered
lead. The join function measures the final packet of each preceding sentence.
A change in that packet can change silence padding and shift all subsequent
samples. The diagnostic in long.jsonl repeated both paths twice. After
separating entirely zero packets, every run had 1,632,000 remaining samples,
with maximum difference one PCM16 unit. The reference itself changed its
first pause on repetition. In fixed.jsonl, capping packets at four frames in
the test alone made all three full long streams byte-identical, including
silences, on both paths. This does not guarantee identical pauses during
normal time-adaptive streaming. No human listening study was performed.

## Reproduction

Use a local Apple Silicon checkout with its original offline cache, CPython
3.12, ONNX Runtime 1.24.4, clang++ and uv. The build obtains five pinned
headers with SHA-256 verification. Offline builds can supply --headers and
--pybind-python (matching Python ABI and pybind11 3.1.0). No network downloads
or compilation at server startup. The module is only used when the experimental
flag is explicitly set to 1. The tests set flags in their own processes.

```sh
export PYTHONPATH=.:src
work=$(mktemp -d)
.venv/bin/python tools/build_shared_prepack.py --out "$work/_vieneu_shared.so"
# Review the output, dependency paths, architecture, signature and hash.
# Before committing, copy the approved build into apple_arm64/, update _BRIDGE
# in shared_prepack.py and the source identity test, then rerun these checks.
.venv/bin/python tests/mac_prepack_bench.py reference "$work"
VIENEU_MMAP_EMBEDDING=0 .venv/bin/python tests/mac_prepack_bench.py shared "$work"
.venv/bin/python tests/mac_prepack_bench.py shared "$work"
for path in reference shared; do
  .venv/bin/python tests/mac_prepack_long.py "$path" "$work"
  .venv/bin/python tests/mac_prepack_fixed.py "$path" "$work"
done
.venv/bin/python -m unittest discover -s tests -p test_shared_prepack.py
```

The temporary directory contains raw PCM test data. The archived JSONL
results contain timings, seed, per-request memory and signal comparisons.
The optional VIENEU_PREPACK_TRACE diagnostic sends verbose ORT logs to stderr.

## HTTP retest

Loopback only on port 18084, fresh listener and worker for each trial. Test
idle timeout 3 s. Order standard, combined, combined, standard, standard,
combined. Files api-0*.txt are standard, api-1*.txt are combined. The measurements
include parent and child, with memory pairs in MiB (footprint, RSS).
Same protocol as tests/mac_speech_bench.py. Each process had a cold request,
five warm requests, a long utterance, cancellation and recovery. Values below
are medians, with 15 observations for warm timings and three for other rows.

| Measurement | Standard | Combined |
| --- | ---: | ---: |
| Peak physical footprint, MiB | 1414.97 | 962.30 |
| Peak RSS, MiB | 1470.36 | 1473.30 |
| First PCM from cold, ms | 1301 | 1334 |
| Warm TTFA, ms | 164 | 159 |
| Warm RTF | 0.229 | 0.232 |
| Long TTFA, ms | 275 | 284 |
| Long RTF | 0.226 | 0.269 |
| Recovery TTFA after close, ms | 340 | 343 |

The median peak footprint reduction was 452.67 MiB. RSS did not fall.
Default sampling produced different durations. Combined long RTF ranged
from 0.260 to 0.330 vs 0.225 to 0.273 for standard. These trials do not
establish a no-regression guarantee. A separate four-process crossover
in tests/mac_prepack_http.py uses temperature zero, one warmup, two long
requests per process, normal adaptive packet sizing and order B-A-A-B.
The max_read_gap_ms field measures client read timing, not audio dropouts.

With fixed decoding the standard medians were 296.0 ms TTFA,
0.2461 RTF and 464.5 ms maximum read gap. Combined medians were
275.5 ms, 0.2349 and 484.0 ms. These small groups vary.
The experimental path remains off in production. The server at port 8000 was
not used for load testing. No production configuration was replaced.
