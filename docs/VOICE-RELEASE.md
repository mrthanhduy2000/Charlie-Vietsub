# Releasing an integrated voice change

Develop the server in `VieNeu-TTS/apps` and both Python packages in `VieNeu-TTS/src`.
The Mac development service loads this checkout and uses its own environment.
Only the official managed installers on Apple Silicon and Windows x64 enroll in
automatic updates. Development and custom installations retain their own data.

## Code and dependency updates

Update `VieNeu-TTS/pyproject.toml` or `.python-version` as needed. Run
`uv lock --project VieNeu-TTS` and commit the lock with the change. The release
checks the lock. The managed client uses a pinned uv archive, SHA-256 checks,
an isolated environment, approved registry wheels and the frozen lock. Verify
support for both target platforms before introducing a new Python version.
A proposed change to registries or native build requirements needs a review
of `tools/voice-environment.py` and both installer tests.

## Trained weights and voice presets

1. Export an inference-ready model compatible with the current Turbo and MOSS
   ONNX graphs. Place just the replacement files in a separate directory outside
   the checkout, preserving the paths in `tools/share/vieneu-model.json`.
   A single changed `onnx_update/vieneu_prefill.onnx` is sufficient for the
   publisher when the remaining assets match the previous pin. Keep training
   inputs, recordings, secrets, notebooks and intermediate checkpoints private.
2. For changed presets, edit `VieNeu-TTS/src/vieneu/assets/voices_v3_turbo.json`
   and add `--catalog` to the commands below. Supply Nam, Bắc or Trung in the
   region field for each new voice. Include sps only for a measured speaking rate. A catalog-only release can omit
   `--export`. Preserve every ID referenced by the extension. Review rights to
   distribute each new model or preset before publication.
3. Check the export, then publish the selected model assets as part of the same
   release task. The publisher uses the local pinned store for unchanged bytes.
   When the old store is unavailable, supply the previous release's flat asset
   folder via `--base-assets DIR`. Each reused file must match its recorded hash.

```sh
python3 tools/voice-model-release.py --export "$EXPORT_DIR" --dry-run
python3 tools/voice-model-release.py --export "$EXPORT_DIR" --publish
```

The publisher creates a separate versioned GitHub model release. It verifies
the exact inventory, sizes and SHA-256 digests before updating the local pin.
A trained model uses a content revision and GitHub-only downloads. Its original
upstream revision remains in the notice. A mismatched release is never replaced.

4. Commit the updated pin and generated `cost-policy.js` with source, catalog and dependency changes.
   The public profile adds new voice labels to the pickers and isolates cached audio by model revision.
   Follow the regular release procedure in README.md and push to main. No second
   repository, model integration patch or client-side install is needed.

## Delivery and recovery

The main workflow builds a candidate, tests installs and voice upgrades and
promotes only the tested revision. A previous model release remains available
to old clients. To revert bad weights, commit the previous known-good pin,
matching catalog, cost-policy.js, code and lock as a new Charlie version.

The updater checks for newer versions every six hours and attempts pending work
every 30 minutes. It waits until browsers using the unpacked extension close.
Changed files are staged in a separate managed folder under `.dpd-voices`.
The script verifies local reusable weights, fetches missing bytes and synthesizes
an offline sample. The existing server remains available throughout preparation.
The journal switches `.dpd-active.json` last. The server waits for quiet before
the supervisor starts the selected environment. Check `voice_slot` at `/health`
and `update.log`. A null slot is normal on the initial installation. Trained
builds require the server's `voice_revision` and `X-Charlie-Voice-Revision` to
match the browser profile. The server reads its local model receipt and catalog
once at startup. A failed dependency import triggers a rebuild on the next check.

The managed base, active and previous generations stay available. Unselected
owned folders become eligible for cleanup after 24 hours. Never remove a shared
Hugging Face cache. If setup fails, free disk space or restore connectivity and
allow the updater to retry. No user credentials are required for release assets.

The 3.3.9 updater rejects changed locks before installing its own replacement.
For incompatible revisions the generated share places three voice files under
`vieneu/`. Installers map them back to `extension/tools/`. A client that skipped
3.4.2 receives the new updater first. Its stamped payload hash triggers the
second pass at the same version. The first service restart on a pre-3.4.2
installation can still require a normal sign-in.
