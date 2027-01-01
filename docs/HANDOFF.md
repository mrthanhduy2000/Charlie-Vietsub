# Handoff for 3.5.3

## Interface
- Use ui-tokens.css and theme-colors.css on extension pages. Player CSS and the
  reading shadow root own their scopes. Keep the popup mark and tone consistent.
- The settings finder indexes static labels only. The popup shortcut deep link
  uses #shortcutList. History renders on demand in bounded pages. Reset and its
  one-step undo affect subtitle styles only. Keep autosave limited to dirty fields.
- The popup now puts translation before setup. Onboarding starts with a sample.
  Keyboard tests cover focus return, search and cue highlights at boundaries.
- Check Chrome at 320/376 px and laptop sizes, both themes, VoiceOver, zoom,
  native fullscreen, sticky preview, update banners and reduced motion. Verify
  real watch, reading and idle states. Offline tests do not cover a real session.

## Previous checks to carry forward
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
