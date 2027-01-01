# Handoff for 3.5.4

## Offline UI measurements
- Linux Chrome exercises both real pages with synthetic storage. The dedicated
  test workflow can emit fixture screenshots on a [ui-proof] push.

## UI and interaction
- The subtitle editor shares one preview node between the normal and modal view.
  images/preview-lake.webp is packaged locally. Test backgrounds never save.
  Use the full preview scale for small sizes. Keep the player safety floor.
- Appearance presets share reset's undo, without changing size, placement or mode.
  Native select changes, steppers and style patches must preserve custom values.
- Popup order radios share originalFirst. Menu and transcript follow live themes.
  A search hit renders through text nodes. Reader keyboard seeking commits on release.
- Onboarding retries only a failed write of a tested draft. Never echo a stored key.
- Layout checks use Chrome when available on Linux or via CST_LAYOUT_CHROME.
  Manual checks still needed on macOS with VoiceOver, 200% zoom, native fullscreen,
  real services, different contrast modes, sticky preview and keyboard navigation.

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
