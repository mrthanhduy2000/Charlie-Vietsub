# Handoff for 3.3.4 (lanes A/B/C/D)

## Implementation
- A translation draft has a revision. The page returns it with the final text, which the
  worker accepts once. Compare the version inside the serialized cache mutation.
- Keep completed drafts available while disk writes are queued. When storage is unavailable,
  a volatile entry avoids duplicate paid calls. Deletes retire readers and pending writers.
- Track the start of each manual restart to prevent old tabs replacing a newer complete save.
  Legacy copies with incomplete clauses or confirmed row shifts use targeted repairs.
- User glossary overrides take precedence over built-in inflections. The curated dictionary
  now covers more food and digestion terms.
- Resetting displayed counters does not renew a daily budget. Late billing corrections belong
  to the original accounting period, even across a reset or local midnight.
- Stop is idempotent. Settings and popup report persistence failures, validate restores and
  detect version changes without requiring the optional Git stamp.
- In full-speech mode, nextSpeech can credit decoder startup toward a prepared late transition.
  Let each take finish and keep all words. Do not change the auto model default.
- The default test command limits file concurrency to reduce scheduler noise. Preserve the
  original timing thresholds. Regression reports put worsened metrics first.

## Open validation
- Check real playback, provider performance, billing, dense speech and perceived onset.
  An earlier finish can increase a gap if the next audio is unavailable.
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
- Check the current main commit and manifest before integration. Never force-push.
  Reload the existing unpacked extension in place. Do not uninstall or duplicate it.
