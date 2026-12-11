# Handoff (2026-12-11, native Vietnamese phrasing, lanes B/D)

## Current state
- Charlie Vietsub 3.3.1. Chrome Profile 42 loads ID alijbbmpkioojdegjipbbhmlgchpfgof from this
  checkout. Reload that extension to apply the release.
- dub-prosody.js places a breath at clear opening frames and a full time-result clause edge.
  It protects spoken zero hundreds, compact topic and paired constructions, and manner questions.
- DUBBING.md records VOV news and radio, independent podcasts, VnExpress creator clips and 14
  VietSuperSpeech clips. Evidence combines video frames, local ASR and waveform timings.
- VieNeu A/B on two voices: five target breaths per voice, 0/10 -> 10/10; unwanted target stops
  of 120 ms or more, 6 -> 0. Source and synthesized clips were measured without human listening.
- 145 saved video tracks and 19 TED control tracks: 18,607 simulated takes,
  zero lost/repeated words, drops or overlaps. Late starts 1,692 -> 1,692. One fewer long rest.
- npm test 1,216 pass, 0 fail, 2 environment-specific skips. 45-video and 24-scenario regression
  had zero changed or worse metrics. Baseline saved for 3.3.1.
- Earlier 3.3.0 pause/seek decoder recovery and gradual rate changes remain in the engine.

## Unfinished
- Blind listening, pitch, accent coverage and attribution outside the benchmark's edited
  English news remain unverified. The blind text set retains four previous wrong added commas.
- Dense speech can accumulate delay, especially with slow synthesis or a low voice rate cap.
- Fresh ASR accuracy, user-specific CPU/latency/cost and full-video semantic truth remain unmeasured.
- Complex clause completeness, causality, conditions, arbitrary names and pronouns remain unverified.
- Natural local domains/senses have no human annotation; keyword evidence remains English-oriented.
  Current corpus measurements do not establish real-provider translation improvement or billed cost.
- Source/audio mismatch needs an independent reference; a structurally clean track may disagree.
  The saved Russian-source discrepancy remains unresolved (one prior ASR excerpt conflict).
- Documentary 9T1Nvtn3QOk: earlier inspection only 39-43 minutes, no complete ytcache4 record.
- Carry forward native fullscreen, real-page overlay fade, sparse notice on iYL-UuNE_9w,
  TED embed/hold issues, Mac auto-update install and old UI redesign-note reconciliation.
- The Codex sidebar label may still show the old project name; rename it manually.

## Traps
- A raw energy dip alone does not establish an audible pause. Match the nearby words and check
  background music, timing drift and the possibility of phrase-final lengthening.
- Keep audible stops and synthetic commas distinct. Words and written punctuation must survive.
- Keep the first takes around entry or seek short. Scheduled starts are not completed takes.
- Keep the canonical path stable. Waveforms, cache snapshots, recovery data and API keys stay
  outside Git.
