# Rót Lời · 3.5.8
- Brand source: icons/rot-loi.svg (083). See BRAND.md before changing marks.
- Source: ~/Downloads/Extensions/Rót Lời. Keep ~/Downloads/Charlie Vietsub for Chrome.
  Verify Link Sync with ../.refresh-links.py --check. Keep repository and updater aliases.
- Keep popup preferred height independent of the first short viewport. Test
  native toolbar auto-sizing, voice gaps, pasted key reload and quota retries.
- gemini-check.js stores a local fingerprint and last explicit outcome only.
  Never test on load. Check the key and model pair before displaying success.
- Keep the stage continuous at 646 and 756 CSS pixels of workspace width.
  A stopped video job can have partial subtitles. Progress alone is not busy.
- The studio uses container queries and one movable 16:9 stage. Player mode
  calls overlayFontPx. The design sample intentionally separates small sizes.
  The fit indicator is visual only. One local appearance excludes playback,
  account fields and placement. Undo stores only genuinely changed fields.
- Finder results route to the actual setting or its prerequisite, never apply it.
  Keep popup audio patches sparse. Reader state is separate from video state.
  Check partial retry, in-flight stops, missing keys and offline save feedback.
- Reading estimates use source seconds plus playback speed. Manual browsing
  suspends follow. Failed preferences are retried without replaying audio.
- See TESTING.md for synthetic Chrome layout and timing. Recheck real media,
  native fullscreen, 200% zoom and VoiceOver on macOS. Do not treat harness
  screenshots or simulated narration as tests of real services.
- Standard Flash 3.8 prices changed Jan 1. Preserve historical USD. Check a
  mixed-model day in Settings against invoices. Timeouts may stay estimates.
- reading.js owns article playback. See SUBTITLE.md for the position model.
  Check short titles, speed changes, seek/pause, suspended Web Audio and paused
  native rate changes. Keep the bounded queue in the reader only and retime
  original PCM. Never clip narration to the approximate native duration.
- Check pronunciation, clause rhythm, independent voice and the next clip after
  changing the preset. Test sticky controls, two-way seeks, cold entry, reload,
  SPA navigation, background tabs, native play and worker recovery.
- Keep document_start on Coursera. Test prompts with and without replies. Only
  instructor CML before the composer is eligible. Never fall back to forum
  content or articles. Keep automatic Vietnamese out of English lectures.
- Follow VOICE-RELEASE.md. Preserve presets, verified assets, fallback support,
  automatic selection, full speech and rate limits. See CACHE.md and TESTING.md.
- Check fresh and same-version recovery on macOS and Windows, Apple Silicon
  builds, both platform jobs, segmenter comparison and isolated voice tests.
- The Chrome-inclusive baseline still lacks three old records and has the prior
  0.32 s gap on one input. Do not replace either baseline to hide those differences.
- Leave the incomplete waveform run untouched. Separate simulation from listening.
  Verify cold and warm playback, memory, persistence, seek recovery, switches,
  ads, sparse and dense speech, pitch, pace, gaps, TED embeds, hold and usage.
- Review voices, accents, speaker attribution, punctuation, transcription,
  pronouns, names, conditions, omissions, causality and terminology in context.
