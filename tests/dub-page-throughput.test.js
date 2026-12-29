const test = require("node:test");
const assert = require("node:assert/strict");
const { FakeVideo, lectureGroups } = require("./dub-sim");
const { pageEnv } = require("./progress-env");

const turn = () => new Promise(setImmediate);
const rows = (n = 1) => ({ wav: Buffer.from([n, 0]).toString("base64"), duration: 1, sampleRate: 24000 });
function setup({ sync, local = true } = {}) {
    const messages = [], reads = [], voices = [], notify = new Set();
    let now = 0, ad = false;
    const page = pageEnv({ sync, now: () => now,
        files: ["cst-cache.js", "cost-policy.js", "dub-planner.js", "dub-prosody.js", "dub-speech.js", "dub-audio.js",
            "dub-session.js", "dub-engine.js", "dubbing.js"],
        sendMessage: (m, cb) => {
            messages.push(m.action);
            if (m.action === "audioCacheGet") reads.push({ keys: [...m.keys], reply: hits => cb({ ok: true, hits }) });
            else if (m.action === "localTtsStatus") cb({ running: local });
            else cb({ ok: true });
        } });
    const { sandbox: s } = page, api = s.CST_DUB, video = new FakeVideo();
    s.document.removeEventListener = () => {};
    video.closest = () => ({ isConnected: true, classList: { contains: () => ad } });
    Object.assign(s, { atob, TextEncoder, crypto: globalThis.crypto, URL, SpeechSynthesisUtterance: class {},
        speechSynthesis: { getVoices: () => voices, speak() {}, cancel() {},
            addEventListener: (_, f) => notify.add(f), removeEventListener: (_, f) => notify.delete(f) } });
    const start = (groups = [], quiet = false) => api.start({ video, getGroups: () => groups, quiet });
    const catalog = async () => {
        voices.push({ lang: "vi-VN", name: "Local" });
        for (const f of notify) f();
        await turn();
    };
    return { ...page, messages, reads, start, notify, catalog, api, video,
        ad: () => { ad = true; }, step: ms => { now += ms; page.intervals.at(-1)(); } };
}

test("local startup does not wait for a delayed backup catalog and honors a pending outage", async () => {
    const p = setup();
    assert.equal(await Promise.race([p.start(), turn()]), true);
    const e = p.api.dub.engine;
    assert.equal(e.provider.id, "vieneu");
    assert.equal(e.fallback, null);
    assert.ok(p.messages.includes("localWarm"), "translations are still missing");
    e.consecutiveErrors = 3;
    e.switchToFallback("errors");
    await p.catalog();
    assert.equal(e.provider.id, "system");
    assert.equal(e.d.providers.fallback, e.provider);
    p.api.stop();
});

test("discovery respects opt-out, cancellation, and a down primary", async () => {
    const off = setup({ sync: { dubSystemFallback: false } });
    assert.equal(await off.start(), true);
    assert.equal(off.notify.size, 0);
    off.api.stop();
    const stale = setup();
    await stale.start();
    const old = stale.api.dub.engine;
    stale.api.stop();
    await stale.catalog();
    assert.equal(old.fallback, null);
    const down = setup({ local: false });
    const startup = down.start();
    await turn();
    assert.equal(down.api.dub.engine, null);
    await down.catalog();
    assert.equal(await startup, true);
    assert.equal(down.api.dub.engine.provider.id, "system");
    down.api.stop();
});

test("overlapping cache requests share transfer and decoded bytes, even across restarts", async () => {
    const p = setup();
    await p.start();
    const cache = p.api.dub.engine.d.audioCache;
    const a = cache.get(["a", "b", "b"]);
    await p.start();
    const b = p.api.dub.engine.d.audioCache.get(["b", "c"]);
    assert.deepEqual(p.reads.map(x => x.keys), [["a", "b"], ["c"]]);
    p.reads[1].reply({ c: { ...rows(), sampleRate: -1 } });
    p.reads[0].reply({ a: rows(), b: rows(2) });
    const [one, two] = await Promise.all([a, b]);
    assert.equal(one.b.wav[0], 2);
    assert.equal(one.b, two.b);
    assert.deepEqual(Object.keys(two), ["b"]);
    const retry = cache.get(["c"]);
    assert.deepEqual(p.reads[2].keys, ["c"]);
    p.reads[2].reply({ c: rows(3) });
    assert.equal((await retry).c.wav[0], 3);
    p.api.stop();
});

test("cache reset retires only its own pending request and a tiny view cannot pin a huge buffer", async () => {
    const p = setup();
    await p.start();
    const cache = p.api.dub.engine.d.audioCache;
    const old = cache.get(["x"]);
    for (const listener of p.changeListeners) listener({ cstAudioReset: { newValue: "reset" } }, "local");
    const next = cache.get(["x"]);
    p.reads[0].reply({ x: rows(1) });
    assert.deepEqual(Object.keys(await old), []);
    const again = cache.get(["x"]);
    assert.equal(p.reads.length, 2);
    p.reads[1].reply({ x: rows(2) });
    assert.equal((await next).x.wav[0], 2);
    assert.equal((await again).x.wav[0], 2);
    const huge = new Uint8Array(p.sandbox.CST_CACHE.policy.pageAudioBytes + 1);
    cache.put("big", { ...rows(), wav: huge.subarray(0, 2) });
    const checked = cache.get(["x", "big"]);
    assert.deepEqual(p.reads[2].keys, ["big"]);
    p.reads[2].reply({});
    assert.equal((await checked).x.wav[0], 2);
    p.api.stop();
});

test("an expired cache request cannot block a new lookup or replace its reply", async () => {
    const p = setup();
    await p.start();
    const cache = p.api.dub.engine.d.audioCache;
    let expire;
    p.sandbox.setTimeout = (fn, ms) => {
        assert.equal(ms, p.sandbox.CST_DUB_ENGINE.SYNC.lookupTimeout);
        expire = fn;
    };
    const old = cache.get(["x"]);
    expire();
    const fresh = cache.get(["x"]);
    assert.equal(p.reads.length, 2);
    p.reads[0].reply({ x: rows(1) });
    assert.deepEqual(Object.keys(await old), []);
    p.reads[1].reply({ x: rows(2) });
    assert.equal((await fresh).x.wav[0], 2);
    assert.equal((await cache.get(["x"])).x.wav[0], 2);
    p.api.stop();
});

test("manual activation prepares real queued speech without warm-up, rewinding or pausing after release", async () => {
    for (const cause of ["ready", "timeout", "play", "stop", "disable"]) {
        const p = setup();
        p.video.currentTime = 1.2;
        p.video.play();
        await p.start(lectureGroups());
        assert.ok(!p.messages.includes("localWarm"));
        assert.ok(p.video.paused && p.api.hold.active, cause);
        if (cause === "ready") {
            p.api.dub.engine.isReadyAt = () => true;
            p.step(100);
        } else if (cause === "timeout") p.step(5000);
        else if (cause === "play") p.video.play();
        else if (cause === "disable") {
            for (const listener of p.changeListeners) listener({ dubPrepareWait: { newValue: false } }, "sync");
        } else p.api.stop();
        assert.ok(!p.api.hold.active && !p.video.paused, cause);
        assert.equal(p.video.currentTime, 1.2);
        p.api.stop();
    }
});

test("manual preparation leaves opt-out, autoplay and paused media alone, and never resumes another source", async () => {
    for (const cause of ["off", "quiet", "paused", "ad", "source", "detach", "page"]) {
        const p = setup({ sync: { dubPrepareWait: cause !== "off" } });
        if (cause !== "paused") p.video.play();
        await p.start(lectureGroups(), cause === "quiet");
        if (["off", "quiet", "paused"].includes(cause)) {
            assert.equal(p.api.hold.active, false);
            assert.equal(p.video.paused, cause === "paused");
        } else {
            assert.equal(p.api.hold.active, true);
            if (cause === "ad") p.ad();
            if (cause === "source") p.video.currentSrc = "blob:new";
            if (cause === "detach") p.video.isConnected = false;
            if (cause === "page") p.sandbox.location.href = "https://www.youtube.com/watch?v=new";
            p.step(100);
            assert.ok(!p.api.hold.active && p.video.paused, cause);
        }
        p.api.stop();
    }
});
