# Handoff for 3.5.2

## Gemini billing
- Standard Flash 3.8 prices changed Jan 1. Preserve stored historical USD.
- Check Settings on a mixed-model day. See SUBTITLE.md and billing tests.
- Match actual invoice totals separately. Timeouts can remain estimates.

## Coursera readings
- reading.js owns article playback. See SUBTITLE.md for the position model.
- Check fast reading through a short title, speed changes, seeks and pause.
  Both PCM paths retime the original. Include suspended Web Audio and paused
  native rate changes. Keep the bounded queue in the article reader only.
- Confirmed sticky controls and two-way seeks on short and long readings.
  The original position is approximate. Never clip the voice to that duration.
- Check the separate reading voice, pronunciation of names and clause rhythm.
  Test changes during playback and confirm the next clip uses the same preset.
- Verify cold entry, reload, SPA navigation, background tabs and explicit native
  play. The isolated reading script also runs at document_start on Coursera.
- Check discussion prompts with and without replies. Only the instructor CML
  before the composer is eligible. Never fall back to article or forum content.
- Keep automatic Vietnamese out of English lectures. Check worker recovery.

## Release checks
- Follow VOICE-RELEASE.md for integrated VieNeu distribution and compatibility.
  Keep existing presets, verified assets and fallback support intact.
- Check fresh and same-version recovery on macOS and Windows. Recheck the
  Apple Silicon build and run both platform jobs without skipping tests.
- Run npm test, npm run compare and the isolated voice checks described in TESTING.md.
- Preserve automatic selection, full speech and rate limits. See CACHE.md.
- Review both regression baselines when inputs change. Three older records are
  unavailable. Check the pre-existing 0.32 s gap on matching inputs before changes.

## Outstanding checks
- Leave the incomplete waveform run untouched. Follow TESTING.md before starting
  a new measurement. Separate simulated playback from actual listening.
- Verify seek recovery, rapid switches, ads, navigation and cold and warm playback.
- Check memory, persistence, dense speech, gaps, pitch, pace and usage accounting.
- Review voices, accents, speaker attribution, punctuation and transcription quality.
- Review names, pronouns, conditions, omissions, causality and terminology in context.
- Check native fullscreen, overlay fade, sparse subtitles, TED embeds, hold mode,
  updates, both themes, reduced motion and sidebar wording.
