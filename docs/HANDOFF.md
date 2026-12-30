# Handoff for 3.4.3

## Integrated VieNeu delivery
- Source is in Charlie-Vietsub/VieNeu-TTS. The old repository is archived.
  Keep the developer's service, model store, Chrome profile and paths intact.
- See VOICE-RELEASE.md for exported ONNX files, catalog and uv.lock changes.
  Publish only reviewed release exports. Never ship training data, user audio or caches.
- The two supported managed platforms use a private slot for changed models,
  dependencies and code. The original interpreter remains the updater and fallback.
  See tools/dichphude-update.py, tools/voice-environment.py and tools/vieneu-pin.py.
- Stage the 16-file model via vieneu/runtime-v2 so older updaters can upgrade
  first. Test both same-version recovery and fresh installers on Mac and Windows.
- All 16 assets and 25 presets match upstream. The customizations are runtime
  code, pronunciation, pacing and memory optimizations. Apple Silicon shared
  prepack is opt-in. Rebuild and reverify its ABI and hashes before any change.
- Run npm test, npm run compare and tests/charlie-voice-runtime.py in the voice
  environment. Test live voice on separate loopback ports. Keep auto and full speech.
- Push main and verify release CI including Windows and Apple Silicon environment
  replacement. If GitHub cannot allocate a runner, retry the affected job for
  the same candidate. Never bypass failing checks or overwrite existing assets.

## Open validation from 3.3.7
- Check fast toggles, navigation, ads, seek and cold/warm playback in real Chrome.
  Preserve all speech, rate caps, auto selection and cache consistency (CACHE.md).
- Use node tests/vieneu-queue.live.js on an idle local server for complete speech.
  Playback is simulated. The older live harness can skip a line or fail cold timing.
- The prior full waveform run is incomplete and its Chrome inputs changed. Do not
  overwrite or resume it. Keep private ledgers and measurements in ignored lab-data.
  Check node tools/vieneu-audit.js --status and follow TESTING.md. Before any
  authorized resume, verify the writer lock, absence of a writer and a successful
  node tools/prepare-vieneu-audit.js --with-chrome --check on matching inputs.
- Only after completion run node tools/vieneu-replay.js --with-chrome --require-complete
  and repeat with --warm. Separate measured WAVs, simulated onset and actual listening.
- Check real Chrome startup, RAM, IndexedDB persistence, dense speech, gaps, pitch,
  pace changes and billing. Blind listening, accents, speaker attribution outside
  edited news and false comma insertions still need review.
- Check ASR against originals, especially source-language discrepancies, incomplete
  captions, omissions, causality, conditions, names and pronouns. Expand human
  labels for domain, word sense and language coverage beyond English.
- Check native fullscreen, overlay fade, sparse subtitles, TED embed and hold,
  macOS update installation, both themes, reduced motion, UI notes and sidebar wording.

- Review both regression baselines separately when input records change. Do not
  publish local audit data, Chrome records, personal directories or playback ledgers.
