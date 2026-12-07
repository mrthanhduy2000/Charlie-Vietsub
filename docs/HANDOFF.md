# Handoff (2026-12-07, dubbing pace smoothness and warm element handoffs, lanes B/D)

## Current state
- Charlie Vietsub 3.2.7 in the canonical checkout and GitHub Charlie-Vietsub/main.
- Chrome Profile 42 loads ID alijbbmpkioojdegjipbbhmlgchpfgof. Reload the existing extension.
- dub-planner.js (planParagraph) and dub-engine.js (planNeed, paragraphRate) budget the 150 ms
  onsetAllowance across complete-speech transitions and penalize consecutive rate reversals
  (previousChange / lastRateChange) to suppress V-shaped and /\ pace see-saws.
- dub-engine.js (chooseRate) caps non-lagging 0.4-1.0 s transitions via medTransitionRatio (1.145)
  only while rateMemory holds, and relaxes paceLimits().floor plus rateStepDownLoose (0.06) when a
  loose sentence ends before a real pause (>= rateMemory) or a slower upcoming stretch.
- dub-engine.js (prepareNext) renews idle next/second-ahead elements older than prewarmIdle (12 s)
  while >= prewarmMinWarm (0.6 s) of current speech remains, preventing Chrome kSuspended starts.
- 145 saved videos (16,234 segments, LATENCY=busy, 0 lost/repeated words): playback onsets >0.5 s
  late 1,881 -> 1,677 (-204), lag 3,054 -> 2,818 s (-236 s), P95 1.08 -> 1.00 s, cold starts >240 ms
  17 -> 14, gaps 27 -> 22, <1 s jumps >15% 23 -> 12 (>12% 269 -> 216), see-saws 358 -> 278 (-22.3%).
- regress.js (45 archived videos + 24 scenarios): video late 1,283 -> 1,157 (-126), scenario late
  134 -> 131, maxEls 68 unchanged, 0 drops/overlaps. Baseline saved for 3.2.7; npm test 0 fail.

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
- Guard 0.4-1.0 s transition ratio floors with recent (rateMemory); startup delay can leave
  actualRest < 1 s after rateMemory expired and drag post-pause lines above natural speed.
- Raising prepTwoUnder above 1.2 s pushes rapidSeek/seekWhileSlow maxEls from 2 to 3; renewing
  stale idle elements in prepareNext eliminates >15 s kSuspended cold starts without extra elements.
- Measure playbackLag for first movement; never identify a YouTube reading by its media element.
- Keep the canonical path stable. Keep recovery data and API keys outside Git.
