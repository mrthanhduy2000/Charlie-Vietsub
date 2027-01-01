# Rót Lời

The public name is Rót Lời. Use NFC in manifests, visible labels and release titles.
The source is icons/rot-loi.svg, the original 083 pitcher, not the later chat bubble.
Render the four manifest sizes with python3 tools/make-icon.py using Node with sharp.
The popup, options page, onboarding and player embed its geometry at 1/8 scale.
Keep the player button as a background because hosts may collapse inline SVGs.
Update the encoded reader image and standalone installation guide when geometry changes.
Run node --test tests/ui.test.js and check all surfaces in light and dark modes.

Use cobalt #0044EC with white for primary actions, #FFDF00 for highlights,
and #280483 for the caption lines. Use pale blue on navy for dark controls.
Keep warning, error and success semantics separate. Do not change subtitle preferences.

Keep the existing local folders, extension ID, GitHub slug, ZIP and installer filenames,
voice headers, ownership markers, storage keys and historical release notes intact.
The installers and updater must accept Rót Lời, Charlie Vietsub and the oldest
Vietnamese Subtitle Translator manifest. Upgrade in place and reload the existing ID.

Pre-rename updaters reject the new manifest at staging. Use the new installer in place for that transition. Source checkouts can fast-forward normally.
