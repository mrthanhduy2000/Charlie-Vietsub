# Handoff for 3.3.8 (lane D, release metadata across lanes)

## Distribution
- Keep both the complete Charlie-Vietsub.zip and one-command share installers on the
  same optimized FP32 source. See MAP.md, Bundled VieNeu. No separate repository
  access is needed. Source comes from the deployed idle worker and deferred ONNX
  sessions. Shared prepack is experimental and excluded. Leave private checkouts alone.
- On Apple Silicon the listener loads the model on demand. Windows x64 uses eager
  inference. The same 25 presets and 15 model files are pinned in both installers.
- All six staged installer checks passed. Validate the voice runtime with its venv
  using tests/charlie-voice-runtime.py. Keep update assertions on resolved paths
  because Windows runner temp paths can use either long names or 8.3 aliases.
- Old updaters copy the API first. The new updater reconciles the three optimized
  modules for managed folders on its next run. Allow a server restart before checking.
- A source checkout is not an automatic install. Preserve the active unpacked path,
  settings and manual VieNeu project. Reload the existing extension in place.
- Release CI builds a full installer and a manual browser-only update archive. Publish
  the model mirror on Charlie before staging any new model pin. Run the install test
  on share-staging and promote the same commit to share after it passes.
- Keep voice work on a separate loopback port during local tests. Never replace the
  user's LaunchAgent or use its serving directory as the target of a test install.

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
