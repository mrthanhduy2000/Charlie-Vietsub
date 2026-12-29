# Handoff for 3.3.6 (lanes A/B/C/D)

## Implementation
- CST_CACHE.policy centralizes budgets, lifetimes and invalidation names. See CACHE.md.
  Fence obsolete in-flight reads, writes and page audio. Never change a stored key,
  schema or user data just to invalidate a memory copy. Cross-store resets are not atomic.
- In full-speech mode, wake ready audio at existing cue boundaries, cancel stale timers
  and count measured startup against a bounded part of the intended rest. Keep natural
  rate transitions, the user cap, all words and the default auto model.
- The popup follows post-translation audio and ignores cancelled retries. Settings
  separate store sizes and deletion scopes. Test both themes and reduced motion.
- Extend existing domain terms without evicting translations. Flag high-confidence
  duplicate articles for repair when a user revisits a stale translation.

## Open validation
- A full local waveform run is in progress. Check node tools/vieneu-audit.js --status.
  Confirm node tools/prepare-vieneu-audit.js --with-chrome --check before resuming.
  Only use node tools/vieneu-audit.js --full if the previous writer stopped.
  Keep private inputs and metrics in ignored lab-data. Do not regenerate live inputs.
- When complete, run node tools/vieneu-replay.js --with-chrome --require-complete
  and repeat with --warm. Keep measured audio, simulated playback and actual Chrome
  listening separate. See TESTING.md. Only count valid timing and cache matches.
- Check real playback, billing, dense speech and first audible onset. Catching up
  earlier can lengthen pauses waiting for data. Listen for pace changes and pitch.
- Blind listening, accents, speaker attribution outside edited news and false comma
  insertions still need review. Separate perceived pauses from written punctuation.
- Check ASR against original audio, especially source-language discrepancies, incomplete
  documentary captions, semantic omissions, causality, conditions, names and pronouns.
- Improve human labels for domain, word sense and language coverage beyond English.
- Continue checking native fullscreen, overlay fade, sparse subtitles, TED embed and
  hold, macOS update installation, old UI notes and sidebar wording.

## Release
- Use node tools/regress.js --both --progress --save --review --pace. Inspect both
  comparisons before approving local baselines. Never publish inputs or measurements.
- Verify remote main, manifest and working file hashes. The local Git metadata may lag
  when this checkout is read-only under .git. Never force-push, reset or discard files.
- If the unpacked version differs from HEAD, the generated stamp nests the old commit
  under checkout for diagnostics. Settings display only the unpacked version until
  the manifests match again. Do not hand-edit the stamp.
- Reload the existing unpacked extension in place. Do not uninstall or duplicate it.
