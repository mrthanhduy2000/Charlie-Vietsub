# Handoff for 3.3.9

## Integrated voice development
- Work in Charlie-Vietsub on main. VieNeu-TTS/ contains the engine, API, utilities,
  training tools, tests and prior Git history through a459ec0. The old checkout
  is retained for its environment and model data. Keep development data private.
- The package reads apps/openai_speech.py, apps/idle_worker.py, both Python packages,
  CPU dependencies and verified presets here. Experimental shared prepack stays opt-in
  and out of the distributed server. See MAP.md and tools/charlie-bundle.py.
- Run tests/charlie-voice-runtime.py with the voice environment. Use a separate
  loopback port for live tests and preserve the existing Chrome registration.
- Push to main. Check the release workflow. It stages a changed distribution,
  bumps the version when needed, tests the exact commit and publishes both ZIPs
  and share. A failed test can leave main ahead of share. Rerun from current main.
- Before a model pin change, publish its verified files to Charlie's model release.
  Existing managed installs update Python modules at the next service start.
  A dependency change requires rerunning the full installer at the same location.
- Preserve the existing user settings, Gemini auto selection and complete speech.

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
