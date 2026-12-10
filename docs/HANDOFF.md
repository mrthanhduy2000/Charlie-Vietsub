# Handoff (2026-12-10, natural dubbing continuity, lanes B/D)

## Current state
- Charlie Vietsub 3.2.8. Chrome Profile 42 loads ID alijbbmpkioojdegjipbbhmlgchpfgof from this
  checkout. Reload that extension to apply the release.
- VieNeu shares a take across adjacent caption groups after a short completed sentence from the
  same speaker. The spoken fence, the synthesis limit and the entry cut still apply.
- The synthetic breathing commas are excluded from spare pause time at allocation and shaping.
  Style key 12 refreshes VieNeu audio. Paired PCM on 20 real takes: 20 inserted breath stops
  339-470 ms -> 182-220 ms. Four written-punctuation controls held their durations.
- Buffered complete speech follows the active media element after decoder drift and resumes at its
  held cursor. Muted Chrome A/B with a 340 ms clock offset: one in-flight seek became zero.
- 145 saved tracks: 576 fewer takes, measured onsets >0.5 s late 1,677 -> 1,468, delivery gaps
  22 -> 16, zero words lost/repeated. Continuation rests >0.4 s (proxy) 2,310 -> 2,326.
  Archive regression baseline saved for 3.2.8. npm test: 0 fail. See DUBBING.md.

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
- The same words can be delivered in fewer takes. Compare word loss/duplication before treating a
  lower spoken count as a regression. Inspect higher late/gap counts at the per-video level.
- Long requests near entry and seek can delay the first word. Keep the short-entry guard.
- Guard 0.4-1.0 s transition ratio floors with recent (rateMemory) after startup delays.
- Measure playbackLag for first movement. Never identify a YouTube reading by its media element.
- Keep the canonical path stable. Keep recovery data and API keys outside Git.
