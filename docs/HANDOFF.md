# Handoff for 3.4.4

## Coursera caption selection
- pageTracks filters automatic Vietnamese for translation and voice when a source exists.
- The worker checks completed Coursera lectures for missing scripts in the isolated world.
- Verify the updated local checkout, Reload the existing extension and check live playback.

## Integrated VieNeu delivery
- Keep the developer service, model store and Chrome profile intact. See VOICE-RELEASE.md.
  No training data, user audio or caches. Keep the 16 verified assets and 25 presets.
- Stage via vieneu/runtime-v2 for older updaters. Test fresh and same-version recovery
  on Mac and Windows. Preserve private slots and the original fallback interpreter.
  See tools/dichphude-update.py, tools/voice-environment.py and tools/vieneu-pin.py.
- Keep shared prepack opt-in. Reverify Apple Silicon ABI and hashes after changes.
- Run npm test, npm run compare, tests/charlie-voice-runtime.py and isolated
  loopback voice tests. Preserve auto and full speech. Check release CI on both
  platforms and retry runner allocation failures without bypassing checks.
- Three records from the older Chrome baseline are no longer available. Check
  the existing 0.32 s gap against unchanged inputs before any baseline update.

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
