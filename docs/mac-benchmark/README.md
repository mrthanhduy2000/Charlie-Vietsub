# VieNeu on this Mac

Measured locally on 2026-12-27, Apple Silicon arm64, 8 cores, 16 GiB, Python 3.12,
ONNX Runtime 1.24.4, offline v3 Turbo at 61b85e3d937fbbacb387714180e8182823512523.
All synthesis was captured in memory, without playback.

## Deployment

The LaunchAgent com.damduy.vieneu still runs one Uvicorn listener with KeepAlive
on 127.0.0.1:8000. Its plist now adds VIENEU_LAZY=1, VIENEU_IDLE_SECONDS=60
and VIENEU_ADAPTIVE=1. Values in the plist are strings. Keep VIENEU_BACKEND=onnx,
VIENEU_DEVICE=cpu, VIENEU_PRECISION=fp32, VIENEU_QUEUE=4 and VIENEU_QUEUE_TIMEOUT=20.
The optional manual launcher is unchanged and uses eager mode. Avoid running it alongside launchd.

The listener imports neither numpy nor the model package until running in eager mode.
The lazy worker is a fresh Python interpreter connected by a private inherited socketpair.
No public worker port, no pool, no fork of a loaded model. One request owns the channel
from admission through stream teardown. The response waits for the current inference
step and closes its generator before returning the slot. No 4 s watchdog. A hung
native call now keeps the slot instead of admitting unsafe concurrent inference.
Voice enrollment uses the same admission gate. Model files are read offline.
Custom voices remain in listener memory as embeddings and codes, never raw clips.
They survive worker restarts and still expire on listener restart, as in the original API.
The cold catalog uses this checkout's built-in JSON plus enrolled voices.
Other installations with fine-tuned repo voice overlays need their own catalog validation.

Every second while a worker is idle the listener checks elapsed monotonic time.
The pressure signal is the macOS sysctl kern.memorystatus_vm_pressure_level.
Levels 2 and 4 cap the timeout at 30 and 8 seconds. Normal, unavailable or
unknown values use the configured timeout. Set VIENEU_ADAPTIVE=0 for fixed timing.
The sysctl is OS-dependent. Levels 1 and 2 were observed, level 4 was tested by mock.
No synthetic system memory exhaustion. Never stop an active or queued worker.
The worker does not run a disposable warmup sentence. Cold TTFA includes Python
startup, graph initialization and real first inference. Health means the listener is
up, it does not validate offline assets. Actual synthesis verifies model readiness.

## Method and raw results

Run .venv/bin/python tests/mac_speech_bench.py LISTENER_PID PORT.
Use a dedicated listener with VIENEU_IDLE_SECONDS=3 for tests/mac_worker_smoke.py
LISTENER_PID PORT. It adds a synthetic voice and refuses port 8000.
In each txt log, mem and peak are [physical footprint MiB, RSS MiB] from
proc_pid_rusage v0, sampled about every 25 ms. Peaks are sample maxima.
The lazy run sums listener and child, so RSS can count shared pages twice.
CPU uses user + system time converted from Mach ticks, 100% = one core.
TTFA is HTTP request to first two PCM bytes. RTF is elapsed time divided by
delivered audio duration. The abort row closes after two bytes. Recovery starts
immediately. Warm medians use five successive requests, not a statistical guarantee.
The long request repeats the same sentence ten times. Default sampling varies length.
Test processes used loopback and the same offline cache. CPU load and memory
pressure varied. Discarded overlapping trials are excluded.

| Run | Warm ms | Warm RTF | CPU % | Peak footprint MiB | Recovery ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| live, original launchd | 156 | .228 | 278 | 1457 | 4963 |
| fresh, old code | 160 | .237 | 268 | 1456 | 4944 |
| noarena, CPU arena off | 167 | .244 | 265 | 1717 | 4963 |
| two, intra-op threads 2 | 232 | .269 | 174 | 1470 | 4859 |
| isolated8, INT8 one slot | 90 | .159 | 224 | 887 | 5000 |
| finaltest, lazy FP32 isolated | 159 | .231 | 276 | 1507 | 260 |
| deployed, lazy FP32 launchd | 165 | .247 | 258 | 1504 | 277 |

Original model initialization including warmup took 2.8 s in fresh and 4.5 s
in the historical launchd log. Deployed model initialization took 1.1 s.
The deployed 5 s idle line is still warm. See idle.txt for post-exit samples.
The primary tradeoffs are higher active peak and first-request cost after eviction.
quality.txt compares each voice against its old endpoint PCM at temperature 0.
Columns are voice, port, reference samples, test samples, max absolute PCM16
difference, correlation. Port 8000 was old, 18083 new. No listening test.

The process-local benchmark variants changed CPU arena or intra-op thread count
at session construction only. Production keeps CPUExecutionProvider, four
intra-op threads, one inter-op, intra-op spinning disabled, graph optimizations
enabled and existing arena defaults. The engine loads prefill, decode, acoustic,
full and streaming codec sessions, with extra cloning sessions loaded on demand.
CoreML is available but unbenchmarked. INT8 used the same revision's onnx_int8
files with one stream. No perceptual validation, so keep FP32.
The original offline cache lacked speaker_encoder.onnx. Added the same revision's
file after checking SHA256 a6ac6a63997761ae2997373e2ee1c47040854b4b759ea41ec48e4e42df0f4d73.

## Local rollback

The private backup .git/mac-baseline holds the original plist, CST source, manual
launcher and a guarded rollback.command. Run it only when idle and with no newly
enrolled voices. It checks the release, clean tracked files, plist and API snapshots,
unloads launchd, switches to detached 96ddc68, restores the original plist, reloads
launchd and checks the API. It leaves the added offline speaker encoder in place.
The optimized branch remains perf/mac-idle-worker. Allow shutdown to finish before
bootstrap, as immediate re-registration can fail with launchctl error 5.

## References

- [ONNX Runtime threading](https://onnxruntime.ai/docs/performance/tune-performance/threading.html)
- [CoreML provider options](https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html)
- [Apple memory pressure events](https://developer.apple.com/documentation/dispatch/dispatchsourcememorypressure)
- [Pinned model assets](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo/tree/61b85e3d937fbbacb387714180e8182823512523)
