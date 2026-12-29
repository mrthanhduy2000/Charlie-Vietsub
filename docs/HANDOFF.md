# Handoff for 3.3.5 (lanes A/B/C/D)

## Implementation
- In full-speech mode only, measuredCeiling anticipates accumulated lag over contiguous
  rendered takes. Missing audio, pending translations or a break stop the forecast.
  A short recording can constrain extra speed, never authorize it. Preserve every word,
  the user's rate limit, joined-sentence pacing and the auto model default.
- Recreating one audio key retires the matching in-flight request. Old completions must
  neither populate the cache nor remove the replacement flight. Test single-key deletion.
- Preview waits for actual playback, observes the speed cap and handles missing voices
  or a failing speech API. Vietnamese fallback is opt-in.
- Reset subtitle callbacks across session boundaries including zero-valued handles.
  Ignore advertising seeks. Avoid repairing valid loanwords and proper names.
- Share packaging validates old contents before writing. Keep unknown and linked entries
  intact. Do not include settings exports, environment files or private test data.
- The local speech audit records full provider requests and tests real offline synthesis,
  processing, WAV signal and byte-identical replay in an isolated cache. See TESTING.md.
- Bound the warm timeout using the median of recent synthesis speeds. Only a timed-out
  request gets a longer second attempt. Preserve the cold allowance and cancellation.

## Open validation
- Finish the local full speech run. The smoke pass is only sample coverage. Resume with
  node tools/vieneu-audit.js --full when no other writer is active. Check --status first.
  A local ASGI render measures neither Chrome speaker onset nor word-level correctness.
- Check real playback, billing, dense speech and perceived onset. Catching up earlier
  may increase silence when following audio is unavailable. Inspect pauses separately.
- Blind listening, pitch, accents, speaker attribution outside edited news and false comma
  insertions still need review. Separate perceived pauses from written punctuation.
- Check new ASR against original audio, especially source-language discrepancies, incomplete
  documentary captions, semantic omissions, causality, conditions, names and pronouns.
- Improve human labels for domain, word sense and language coverage beyond English.
- Continue checking native fullscreen, overlay fade, sparse subtitles, TED embed and hold,
  macOS update installation, old UI notes and sidebar wording.

## Release
- Use node tools/regress.js --both --progress --save --review to inspect both comparisons
  before approving local baselines. Keep all personal data and measurements out of Git.
- Verify the current main commit and manifest before integration. Never force-push.
  Reload the existing unpacked extension in place. Do not uninstall or duplicate it.
