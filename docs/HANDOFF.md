# Handoff for 3.3.7 (lanes B/C/D)

## Implementation
- Prioritize the due take and wake the normal playback gates on readiness. Overlap
  cache reads with one local synthesis. Retire obsolete work on seek and regeneration.
  Use nominal timing for pause variants. Keep spoken order, words, rate caps and auto.
- Manual preparation can hold the playing source for up to five seconds. Play bypasses
  that wait. Test fast toggles, navigation, ads and seek with cold and warm VieNeu.
- Page and worker audio share validation and byte limits in CST_CACHE.policy. Local
  WAVs can play during queued writes. A worker shutdown, failed write or overflow may
  require regeneration. Paid requests still await persistence. See CACHE.md and
  DUBBING.md. Do not clear stores to invalidate in-flight work.
- Run node tests/vieneu-queue.live.js on an idle local server for the isolated
  complete-speech test. Playback is simulated. The older live harness uses a skip
  policy and can fail cold speed or skip a line. Check both separately.

## Open validation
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

## Release
- The owner confirmed public development on the canonical GitHub repository.
  Verify visibility before publishing. Exclude local audit data and Chrome records.
- Review node tools/regress.js --both --progress --save --review --pace before
  accepting baselines. Archive refreshed. Preserve the Chrome baseline on input drift.
- Compare remote main, manifest and file hashes. Local Git metadata may lag when
  .git is read-only. Do not force-push, reset or hand-edit the generated stamp.
- Reload the existing unpacked extension in place. Do not uninstall or duplicate it.
