# Handoff (2026-12-10, decoder recovery and pacing, lanes B/D)

## Current state
- Charlie Vietsub 3.3.0. Chrome Profile 42 loads ID alijbbmpkioojdegjipbbhmlgchpfgof from this
  checkout. Reload that extension to apply the release.
- Complete speech rebuilds a stuck media decoder once at the held audio cursor. It keeps the active
  take and FIFO cursor. A second failure is counted as undelivered. See `decoderRestarts`.
- A close continuation may ease down by one rate step if surrounding timing allows. Catch-up uses
  spare rate headroom when the next take is ready and credits 40 ms of a warm decoder's short rest.
- 145 saved tracks plus 19 official TED Vietnamese caption tracks. Simulated starts >0.5 s late
  1,732 -> 1,697; >2 s late 256 -> 211. Close continuation rests >0.4 s 2,485 -> 2,376.
  Zero lost/repeated words, drops or overlaps. Worst lateness remains 10.04 s. See DUBBING.md.
- Muted Chrome forced-stall A/B with four TED excerpts: completed takes 10/11 -> 11/11, one decoder
  rebuild, cursor preserved within 0.1 ms, zero in-flight seeks or rate changes.
- npm test 1,214 pass, 0 fail, 2 environment-specific skips. 45-video/24-scenario regression
  late starts 1,000 -> 985 and 126 -> 125, respectively. Scenario gaps held steady. Saved regression baseline for 3.3.0.
- 3.2.9's Vietnamese syntax rules remain in `dub-prosody.js`, with six-register A/B in DUBBING.md.

## Unfinished
- Listening quality and attribution outside the benchmark's edited English news remain unverified.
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
- Scheduled starts are not completed takes. Use actual first movement and cursor/decoder completion.
- A freeze in complete speech must not be treated as an ordinary end. Pause/seek events still own
  discontinuity handling; keep stalled retries bounded and the second failure visible.
- A take running ahead with a missing successor gains no continuity by speaking faster. Keep the
  configured rate ceiling and normal breath budget even during catch-up.
- Preserve marker slashes during text evaluation, and short synthesis requests at entry/seek.
- Keep the canonical path stable. Keep recovery data and API keys outside Git.
