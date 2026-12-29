# Handoff (2026-12-29, reliability and study tools, lanes A/B/C/D)

## Current state
- Release 3.3.3 includes the previous 3.3.2 changes to speaker turns and caption timing.
  Chrome confirmed 3.3.3 enabled after reloading the existing unpacked extension in place.
- The canonical GitHub repository is public. The release uses the GitHub connector because
  local .git is read-only and shell Git is offline. Local HEAD may remain at 7c4cc09.
  Compare working files with upstream before the next commit. Do not force-push.
- Candidate refinements are mapped, validated and committed with a guarded write. Progress
  generations isolate interrupted restarts. Reopening a valid complete copy remains free.
- The player recovers blocked translations, ignores stale callbacks and keeps system speech
  moving on seek. The forecast warns about dense speech without shortening any lines.
- Added 206 expressions, deferred glossary parsing, transcript study tools, opt-in key export,
  diagnostic copying, optional strict estimated budgets and pre-release CI checks.
- npm test passed 1,286, failed 0, skipped 2 (Windows and pre-1.4 YouTube). Two timing checks
  initially failed under heavy load, then passed alone and in the full suite, thresholds unchanged.
- npm run compare had zero violations. The 45-video / 24-scenario regression matched 3.3.2.
- Saved both baselines. All 145 tracks (45 archive, 100 Chrome) had unchanged shared metrics.
  15,098 starts, 1,298 over 500 ms late, no lost or doubled words, drops or cuts. Three tracks
  only contained sound or foreign-language markers. Historical flags suggest 26 groups to review.
- Controlled defects on the saved contexts: zero wrong second reads, zero stalls on 5,272
  seek probes, 134/134 retry requests at +5.1 s and 0/134 after skipping the missing line.
- Loopback binding denied. VieNeu via in-process ASGI failed the speed check under host load.
  Five takes had median RTF 1.74 (goal below 0.8). A repeat hit audio cache in 5 ms, zero TTS USD.
  Retest via the real server under normal load. No changes were made to the external TTS project.

## Unfinished
- Check browser playback, real latency and billing separately. Historic translation flags are
  triage, not confirmed errors. No paid retranslation was performed. Dense speech can run late.
- Blind listening, pitch, accent coverage and attribution outside edited news remain unverified.
  The blind text set retains four previous wrong added commas. Distinguish pauses from commas.
- New ASR, semantic completeness, causality, conditions, names and pronouns need references.
  Local domains and senses lack human labels. English-oriented keywords may miss other languages.
- The saved Russian-source discrepancy needs independent audio. Documentary 9T1Nvtn3QOk
  was inspected only around minutes 39 to 43. No complete ytcache4 record was available.
- Carry forward native fullscreen, real-page overlay fade, sparse notice on iYL-UuNE_9w,
  TED embed/hold, Mac auto-update installation, old UI notes and the stale sidebar label.

## Traps
- Use node tools/regress.js --with-chrome separately from archive-only regression. Never put
  the ignored baselines, video records, service keys or waveforms in Git.
- Preserve short first takes, the auto model and the canonical directory. Scheduled starts do
  not measure completed speech. Check browser audio and phrase context before retuning pauses.
