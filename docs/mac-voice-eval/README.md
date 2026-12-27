# Paired voice evaluation and FP32 memory tuning

Local Apple Silicon 16 GiB, 2026-12-27. Open index.html for the silent Vietnamese report.
No playback, cloud transcription or uploaded clips. The listener at localhost:8000 stayed
on FP32. The INT8 comparison ran outside the API in an isolated Python process.

## Quality

200 pairs, 25 preset voices, six unique Vietnamese prompts plus a second seed for
the question and the tone-heavy sentence. Default sampling settings including
temperature 0.8, matched seeds within pairs. Rendered 48 kHz mono PCM16 through
the same streaming path. The test covers conversational, surprise, question,
tone-heavy, consonant-heavy and lecture prompts. This small set does not estimate
general production error rates. Default stochastic generation can diverge from
tiny numeric differences even with matched seeds. No voice-specific rules.

- pairs.csv contains text, seed, Whisper output, edits, pitch, pause, similarity
  and predicted naturalness for every trial. voices.csv summarizes by voice.
- metrics.txt reports FP32 followed by INT8. 95% percentile intervals resample
  25 matched voice clusters 10,000 times with replacement. They do not measure
  uncertainty over new prompts or listeners. The last lines report the voice,
  edit counts, speaker similarities and F0 spans in that order.
- UTMOS22 strong was applied to one unpadded mono 16 kHz waveform per call.
  Average predicted score was 3.014 vs 3.053. 18 voices rose and 7 fell in INT8.
  The small positive shift is specific to this predictor and sample. This is not
  human MOS or a Vietnamese-calibrated measure. The biggest drops were Trúc Ly
  and Ngọc Trân. The largest gain was Quỳnh Anh.
- Local Whisper large-v3-turbo Q4 with language vi and greedy decoding received
  no reference text or prompt. Normalize NFC, case, punctuation and numeral 6
  to its spoken equivalent. Use Levenshtein edits over whitespace syllables,
  and over characters without spaces. Tone-only substitutions have equal spelling
  after removing only the five Vietnamese tone marks. They are part of the total.
  Edit alignment can have ties and the recognizer can make errors.
- Syllable edits were 144 vs 163 over 2,275 reference syllables per model.
  124 vs 125 clips had zero edits. Removing repeated prompts gives 106 vs 119
  over 1,725 syllables. INT8 had more edits for 12 voices, fewer for 10 and
  equal counts for 3. Ngọc Trân alone contributed 13 of 19 net extra edits
  and 10 of 16 net extra tone-only substitutions. The two central-region
  presets had 50 vs 60 edits over 182 syllables. Dialect sensitivity of this
  recognizer is a serious confound. Do not infer pronunciation quality from
  these counts alone. See the [Vietnamese evaluation paper](https://www.isca-archive.org/interspeech_2013/nguyen13_interspeech.html).
- Praat F0 at 10 ms, 65–500 Hz. Span is the 90th to 10th percentile ratio in
  semitones. Ending is the last 15 voiced frames' median relative to the whole
  utterance median. Gaps are internal low-energy runs of at least 120 ms.
  The report overlays contours in real time, without phoneme alignment.
  For repeated prompts, median absolute between-model duration difference
  was 80 ms, equal to the median within each model across seeds. Mean absolute
  F0-span difference was 1.35 semitones vs 1.31 and 1.36 across seeds. These
  are no evidence of a general collapse in intonation. They do not rule out
  individual changes. Speaker cosine uses the installed ONNX speaker encoder
  and preset embeddings, so it is not an independent listener judgment.
- Keep FP32. The data do not establish a consistent perceptual advantage or
  equivalent Vietnamese pronunciation across all voices for INT8.

## Reproduction

Use the server venv for synthesis, speaker and UTMOS. For speech recognition
and reporting use a separate analysis environment with mlx-whisper 0.4.3,
praat-parselmouth 0.4.7, rapidfuzz 4.0.1, scipy and soundfile. Start with an
empty output workspace, avoiding stale resume data. Both precision graphs are
from [revision 61b85e3](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo/tree/61b85e3d937fbbacb387714180e8182823512523).
Put the seven verified onnx_int8 assets in a subdirectory named int8.
Use [UTMOS22 strong](https://huggingface.co/OpenVoiceOS-Model-Exports/utmos-onnx)
revision 417c324a2fbdaea0ed5db3c719ff108e18b8f019 in the workspace root,
SHA256 ece7ddb0999d0f12ffe8d7586b3618b8b6fa89269b5152288e4440d686409f69.
The MLX cache used snapshot 660c343bbf4e52ac257f0b7d952e5388e6f93bef.

```sh
export HF_HUB_OFFLINE=1
for mode in fp32 int8; do PYTHONPATH=. .venv/bin/python tests/mac_voice_pairs.py "$work" "$mode"; done
for stage in speaker naturalness; do .venv/bin/python tests/mac_voice_features.py "$work" "$stage"; done
"$analysis" tests/mac_voice_features.py "$work" speech
"$analysis" tests/mac_voice_report.py "$work" "$out" > metrics.txt
"$analysis" tests/mac_voice_view.py "$work" "$out"
for mode in eager lazy; do PYTHONPATH=. .venv/bin/python tests/mac_aux_bench.py "$mode" "$work"; done
```

## Memory and rollout

The full decoder and denoiser now load on first access under the engine RLock.
A missing streaming graph still falls back to full decoding. The comparison in
eager.jsonl and lazy.jsonl forces both auxiliaries or leaves both cold in separate
FP32 processes. Each memory pair is footprint then RSS in MiB, sampled at 25 ms.
The loaded footprint fell from 1134.27 to 1039.94 MiB. Peak fell from 1473.77
to 1388.50 MiB. Peak RSS fell from 1456.80 to 1433.11 MiB. Six seeded pairs
had equal sample counts with a maximum PCM16 difference of one unit. Initialization
timing is sensitive to filesystem cache and trial order. Disabling prepacking
for prefill was rejected after seeded outputs changed, including long-form duration.

The adaptive listener caps the lifetime after a single request at 15 seconds
(VIENEU_SINGLE_IDLE_SECONDS). It still uses the shorter pressure or configured
timeout. After multiple requests the existing 60/30/8 second policy applies.
Active and waiting work keeps the worker alive. Fixed timeout mode is unchanged.
rollout.txt covers a single request. production.txt includes both processes at
port 8000. Compare to ../mac-benchmark/deployed.txt with caution since CPU load
and generated durations vary. The 5 second sample is still warm after a burst.
The listener's steady footprint remained around 40 MiB. Do not expect savings
once both auxiliaries are in use. No model, precision or launchd plist changes.

Local rollback to ed97bcd is .git/eval/rollback.command. It requires an idle
service, original voice list and clean tracked checkout at this release, then
switches to perf/mac-idle-worker and restarts the agent. Script syntax checked,
not executed. Original CST rollback from that branch remains in .git/mac-baseline.
