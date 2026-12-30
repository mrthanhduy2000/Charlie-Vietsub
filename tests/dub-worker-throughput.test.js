const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { bgEnv } = require("./bg-env.js");
const CACHE = require("../cst-cache.js");

function gate() {
    let open;
    const wait = new Promise(resolve => { open = resolve; });
    return { open, wait };
}

const take = (bytes, first = 1) => {
    const wav = new Uint8Array(bytes);
    wav[0] = first;
    return { wav, duration: 1, sampleRate: 48000 };
};

function samplePcm() {
    const pcm = Buffer.alloc(48000);
    for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(5000 * Math.sin(i / 25)), i);
    return pcm;
}

test("playback checks VieNeu readiness without a model round trip and keeps full diagnostics", async () => {
    const urls = [];
    const worker = bgEnv(async url => {
        urls.push(new URL(url).pathname);
        return url.endsWith("/health") ? Response.json({ status: "ok", active: 1, waiting: 2 })
            : Response.json({ data: [{ id: "local" }] });
    });
    worker.sandbox.CST_COST.LOCAL_TTS.trainedRevision = "";
    const fast = await worker.send({ action: "localTtsStatus", playback: true });
    assert.equal(fast.running, true);
    assert.equal(fast.busy, 3);
    assert.deepEqual(urls, ["/health"]);
    const full = await worker.send({ action: "localTtsStatus" });
    assert.equal(full.model, "local");
    assert.deepEqual(urls, ["/health", "/health", "/v1/models"]);
});

test("trained voice rejects a stale server and checks each take before returning or caching audio", async () => {
    const expected = "a".repeat(64), stale = "b".repeat(64);
    let health, speech, calls = 0, bodies = 0;
    const urls = [];
    const worker = bgEnv(async url => {
        urls.push(url);
        if (url.endsWith("/health")) return Response.json({ status: "ok", active: 0, voice_revision: health });
        calls++;
        const headers = speech ? { "X-Charlie-Voice-Revision": speech } : {};
        return { ok: true, headers: new Headers(headers), arrayBuffer: async () => { bodies++; return samplePcm().buffer; } };
    }, {}, { paidTts: false });
    const local = worker.sandbox.CST_COST.LOCAL_TTS;
    local.trainedRevision = expected;
    const store = vm.runInContext("caches.audio", worker.sandbox);
    const status = () => worker.send({ action: "localTtsStatus", playback: true });
    const request = () => worker.send({ action: "synthesizeSpeech", engine: "vieneu",
        text: "Đây là câu thử nghiệm.", parts: [{ key: "trained", weight: 1 }] });
    for (health of [undefined, stale]) {
        assert.equal((await status()).running, false);
        assert.equal((await request()).errorType, "local_error");
    }
    assert.equal(calls, 0);
    health = expected;
    assert.equal((await status()).running, true);
    for (speech of [undefined, stale]) {
        assert.equal((await request()).errorType, "local_error");
        assert.equal((await worker.send({ action: "localWarm" })).warmed, false);
        assert.equal(await store.get("trained"), null);
    }
    assert.equal(calls, 4);
    assert.equal(bodies, 0);
    speech = expected;
    assert.equal((await request()).ok, true);
    assert.equal((await request()).fromCache, true);
    assert.equal(bodies, 1);
    assert.ok(urls.every(url => url === local.url + "/health" || url === local.url + "/v1/audio/speech"));
    await store.mutationChain;
    await store.flushTouches();
});

test("a blocked audio write holds neither the local reply nor the next synthesis", async () => {
    const started = gate(), release = gate();
    let calls = 0;
    const worker = bgEnv(async url => {
        if (url.endsWith("/health")) return Response.json({ active: 0 });
        assert.ok(url.endsWith("/v1/audio/speech"));
        calls++;
        return new Response(samplePcm());
    }, {}, { paidTts: false });
    worker.sandbox.CST_COST.LOCAL_TTS.trainedRevision = "";
    const store = vm.runInContext("caches.audio", worker.sandbox);
    const put = worker.backend.put;
    worker.backend.put = async (...args) => {
        if (args[0] === "audio") { started.open(); await release.wait; }
        return put(...args);
    };
    const request = key => worker.send({ action: "synthesizeSpeech", engine: "vieneu",
        text: "Đây là câu thử nghiệm.", parts: [{ key, weight: 1 }] });
    try {
        const first = request("a");
        await started.wait;
        const second = request("b");
        const [a, b] = await Promise.all([first, second]);
        assert.ok(a.ok && b.ok);
        assert.equal(store.stats.errors, 0, "even a cache timeout must not be on the critical path");
        assert.equal(store.stats.writes, 0);
        const again = await request("b");
        assert.equal(again.fromCache, true);
        assert.equal(again.parts[0].wav, b.parts[0].wav);
        const batch = await worker.send({ action: "audioCacheGet", keys: ["a", "b"] });
        assert.equal(batch.hits.a.wav, a.parts[0].wav);
        assert.equal(batch.hits.b.wav, b.parts[0].wav);
        assert.equal(calls, 2);
    } finally {
        release.open();
        await store.mutationChain;
        await store.flushTouches();
    }
    assert.equal(store.stats.writes, 2);
    assert.equal(store.queuedAudioBytes, 0);
});

for (const reset of ["remove", "clear"]) {
    test("queued audio respects " + reset + " and the fresh take survives", async () => {
        const store = CACHE.createCaches().audio, release = gate();
        store.mutate(() => release.wait);
        store.queueAudio("old", take(32));
        store.queueAudio("replace", take(32));
        const deletion = reset === "remove" ? store.remove(["old", "replace"]) : store.clear();
        try {
            assert.equal(await store.get("old"), null);
            assert.equal(store.queueAudio("replace", take(32, 2)), true);
            assert.equal(await store.get("replace"), null);
        } finally {
            release.open();
            await deletion;
            await store.mutationChain;
        }
        assert.equal(await store.get("old"), null);
        assert.equal((await store.get("replace")).wav[0], 2);
        assert.equal((await store.b.get("audio", "replace")).value.wav[0], 2);
        await store.flushTouches();
    });
}

test("the hot audio LRU and pending writes stay bounded even when storage stalls", async () => {
    const { workerAudioBytes, audioWriteBytes, audioEntries } = CACHE.policy;
    const store = CACHE.createCaches().audio, release = gate();
    store.mutate(() => release.wait);
    try {
        const chunk = audioWriteBytes / 2;
        assert.ok(store.queueAudio("hot", take(chunk)));
        assert.ok(store.queueAudio("old", take(chunk)));
        assert.equal(store.queuedAudioBytes, audioWriteBytes);
        for (let i = 0; i < workerAudioBytes / chunk - 1; i++) {
            assert.ok(store.l1Get("hot"));
            assert.equal(store.queueAudio(String(i), take(chunk)), false);
        }
        assert.ok(store.l1Get("hot"));
        assert.equal(store.l1Get("old"), undefined);
        assert.ok(store.l1Get("0"));
        const view = take(workerAudioBytes + 1);
        view.wav = view.wav.subarray(0, 2);
        assert.equal(store.queueAudio("tooBig", view), false);
        assert.equal(store.l1Get("tooBig"), undefined);
        assert.ok(store.l1Get("hot"));
        assert.equal(store.queuedAudioBytes, audioWriteBytes);
        assert.equal([...store.mem.values()].reduce((n, rec) => n + rec.wav.byteLength, 0), workerAudioBytes);
    } finally {
        release.open();
        await store.mutationChain;
    }
    assert.equal(store.queuedAudioBytes, 0);
    for (let i = 0; i < audioEntries; i++) assert.ok(store.queueAudio(String(i), take(4)));
    assert.equal(store.queueAudio("last", take(4)), false);
    assert.equal(store.mem.size, audioEntries);
    assert.ok(store.l1Get("last"));
    await store.mutationChain;
    assert.equal(store.queuedAudioCount, 0);
});

test("failed local storage releases the queue budget while memory remains usable", async () => {
    const store = CACHE.createCaches().audio;
    store.b.put = async () => { throw new Error("quota"); };
    store.queueAudio("x", take(4));
    await store.mutationChain;
    assert.equal(store.stats.errors, 1);
    assert.equal(store.queuedAudioBytes, 0);
    assert.ok(store.l1Get("x"));
});

test("worker WAV transport uses native base64 where available and preserves the byte fallback", () => {
    const { bytesToBase64 } = bgEnv().sandbox;
    const wav = Uint8Array.of(0, 1, 2, 255);
    const encoded = Buffer.from(wav).toString("base64");
    wav.toBase64 = undefined;
    assert.equal(bytesToBase64(wav), encoded);
    let used = false;
    wav.toBase64 = () => { used = true; return encoded; };
    assert.equal(bytesToBase64(wav), encoded);
    assert.equal(used, true);
});

test("the automatic memory-only fallback uses a RAM budget instead of the IndexedDB quota", async () => {
    const { audio, backend } = CACHE.createCaches();
    assert.equal(audio.maxBytes, CACHE.policy.workerAudioBytes);
    for (let i = 0; i < 12; i++) {
        assert.ok(audio.queueAudio(String(i), take(1024 * 1024)));
        await audio.mutationChain;
    }
    const records = await backend.listMeta("audio");
    assert.ok(records.reduce((sum, m) => sum + m.size, 0) <= audio.maxBytes);
    assert.ok(records.some(m => m.k === "11"));
    assert.ok(!records.some(m => m.k === "0"));
});
