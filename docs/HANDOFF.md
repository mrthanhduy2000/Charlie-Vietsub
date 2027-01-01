# Handoff for 3.4.6

## Coursera readings
- reading.js owns article playback. See SUBTITLE.md for the position model.
- Check a long reading and a short reading after Reload. Scroll past the header
  and ensure the original player leaves all Charlie controls accessible.
- Seek on each bar, pause during speech, switch to the original, then return.
  The original position is approximate. Never clip the voice to that duration.
- Verify rate changes, saved rate, native takeover and navigation in Chrome.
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
