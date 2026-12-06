# Handoff (2026-12-06, glossary loading and Settings/Popup UI states, lanes A/C/D)

## Current state
- Charlie Vietsub 3.2.6 in the canonical checkout and GitHub Charlie-Vietsub/main.
- Chrome Profile 42 loads ID alijbbmpkioojdegjipbbhmlgchpfgof. Reload the existing extension.
- Oversized 3-char glossary buckets (>64 terms) split onto 4/5-char prefixes in content.js;
  risky mid-sentence names also use buildMasterRegex instead of one large alternation.
- Non-video YouTube pages and inactive tabs defer glossary materialization until first demand;
  glossaryEnabled: false skips building matchers. glossary-extra.js scans lines without split arrays.
- bench-startup: glossary-data 40 to 29.3 ms, loadGlossary 50 to 37 ms (<0.1 ms deferred/off),
  protectFirst 52.6 to 7.6 ms, heap 18.7 to 16.6 MB; 45 archived videos / 2,588 windows: 0 diffs.
- options.html + options.js fix readiness chip tab jumps (selectPanel), reflect off AI/dubbing,
  and add glossary domain search, visible-only select all/none, live counts and => rule validation.
- popup.js syncs toggles via settingsPatch with fallback, refreshes VieNeu readiness on toggle,
  starts live progress polling right after Translate, and clears stale nowCard on Stop.
- npm test: 1,201 pass, 0 fail, 2 skips. Regression net verified and baseline saved for 3.2.6.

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
- CSS display: grid on #groupList .group-row overrides UA [hidden]; keep .group-row[hidden] none.
- Settings tab activation uses selectPanel(panelId, focusTab); VM tests must unref/clear pollLocal.
- Lab tags and production prompt version numbers are different. Pair actual line hashes and models.
- Measure playbackLag for first movement; never identify a YouTube reading by its media element.
- Keep the canonical path stable. Keep recovery data and API keys outside Git.
