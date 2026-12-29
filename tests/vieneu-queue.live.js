// Isolated, manual VieNeu check with real WAVs. Only the decoder and playback
// clock are simulated. No extension storage, ledger writes or paid requests.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const { bgEnv } = require("./bg-env");
const { lectureGroups } = require("./dub-sim");
const { memoryBackend } = require("../cst-cache");
const { base64ToBytes, decodeWav } = require("../dub-audio");
const { planTrack } = require("../tools/prepare-vieneu-audit");
const { replayTrack } = require("../tools/vieneu-replay");
const { signalCheck } = require("../tools/vieneu-audit");
const { aggregateTiming } = require("../tools/pace-metrics");

const digest = wav => createHash("sha256").update(wav, "base64").digest("hex");
const local = (url, opts) => {
    assert.equal(new URL(url).origin, "http://127.0.0.1:8000");
    return fetch(url, { ...opts, redirect: "error" });
};
async function main() {
    const groups = lectureGroups(), track = await planTrack(groups);
    const backend = memoryBackend(), data = new Map(), expected = new Map();
    const worker = bgEnv(local, {}, { backend, paidTts: false });
    const status = await worker.send({ action: "localTtsStatus", playback: true });
    assert.ok(status.running && !status.busy, "Start with an idle local server");
    let seconds = 0, generationMs = 0;
    const request = p => ({ ...p, action: "synthesizeSpeech", engine: "vieneu", parts: [{ key: p.key, weight: 1 }] });
    for (const p of track) {
        if (data.has(p.key)) continue;
        const result = await worker.send(request(p));
        assert.ok(result.ok && !result.fromCache, result.error);
        const part = result.parts[0];
        const audio = decodeWav(base64ToBytes(part.wav));
        const duration = audio.samples.length / audio.sampleRate;
        assert.ok(Math.abs(duration - part.duration) < 0.001);
        assert.equal(signalCheck(audio.samples, audio.sampleRate, p.text.trim().split(/\s+/).length), null);
        expected.set(p.key, digest(part.wav));
        seconds += duration;
        generationMs += result.timing.generationMs;
        data.set(p.key, { seconds: duration, raw: result.timing.rawAudioSeconds, ms: result.timing.generationMs });
    }
    await vm.runInContext("caches.audio.mutationChain", worker.sandbox);
    // A new worker has no L1 and cannot silently fill a missing row over HTTP.
    const fresh = bgEnv(() => { throw Error("Unexpected network request during replay"); }, {}, { backend, paidTts: false });
    const start = performance.now();
    for (const p of track) {
        const again = await fresh.send(request(p));
        assert.ok(again.ok && again.fromCache);
        assert.equal(digest(again.parts[0].wav), expected.get(p.key));
        data.get(p.key).cache = true;
    }
    console.log({ unique: data.size, seconds: +seconds.toFixed(2), generationMs, verifiedCacheMs: Math.round(performance.now() - start) });
    for (const [warm, manualPrepare] of [[false, false], [false, true], [true, true]]) {
        const row = await replayTrack(groups, track, data, warm, manualPrepare);
        console.log({ simulatedPlayback: true, warm, manualPrepare, ...aggregateTiming([row]) });
    }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
