const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { read } = require("./bg-env.js");
const COST = require("../cost-policy.js");
const ENGINE = require("../dub-engine.js");

function control(value) {
    const events = {};
    return { value, events, addEventListener(name, fn) { events[name] = fn; } };
}

function preview({ running = true, fallback = true, play, send, browser = true } = {}) {
    const calls = [], audio = [], revoked = [], spoken = [], timers = new Map();
    const page = control();
    const sb = {
        ...page, document: control(), Blob, performance,
        URL: { createObjectURL: () => "blob:" + audio.length, revokeObjectURL: url => revoked.push(url) },
        Audio: class {
            constructor(url) { this.url = url; this.events = {}; this.duration = 2; audio.push(this); }
            addEventListener(name, fn) { this.events[name] = fn; }
            pause() { this.paused = true; }
            play() { return play?.(); }
        },
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; }, clearTimeout(fn) { timers.delete(fn); },
        CST_DUB_PLAN: require("../dub-planner.js"),
        CST_DUB_ENGINE: ENGINE, CST_DUB_AUDIO: require("../dub-audio.js")
    };
    if (browser) {
        sb.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
        sb.speechSynthesis = {
            getVoices: () => [{ lang: "vi-VN", name: "Linh", localService: true }],
            cancel() {}, speak(utterance) { spoken.push(utterance); }
        };
    }
    sb.window = sb;
    vm.runInNewContext(read("options.js"), sb);
    const slow = COST.LOCAL_TTS.voices.reduce((a, b) => a.sps < b.sps ? a : b);
    const ui = {
        COST, testBtn: control(), testStatus: control(), localVoiceSel: control(slow.id),
        maxRateSel: control("1.1"), volSlider: control("80"), systemFallbackBox: { ...control(), checked: fallback },
        refreshLocalStatus: async () => running,
        bgSend: async req => {
            calls.push(req);
            if (send) return send(req);
            return { ok: true, audio: "UklGRg==", mimeType: "audio/wav", sampleRate: 48000 };
        }
    };
    sb.bindVoicePreview(ui);
    return { ...ui, page, calls, audio, revoked, spoken, timers, start: () => ui.testBtn.events.click() };
}

test("VieNeu preview respects the chosen rate and releases audio on end even without browser speech", async () => {
    const p = preview({ browser: false });
    await p.start();
    assert.equal(p.calls.length, 1);
    assert.equal(p.calls[0].voice, p.localVoiceSel.value);
    assert.equal(p.calls[0].engine, "vieneu");
    assert.equal(p.calls[0].parts, undefined);
    assert.equal(p.audio[0].volume, 0.8);
    assert.equal(p.audio[0].preservesPitch, true);
    assert.ok(p.audio[0].playbackRate <= 1.1);
    assert.match(p.testStatus.textContent, /✓/);
    p.audio[0].events.ended();
    assert.deepEqual(p.revoked, ["blob:0"]);
});

test("a rejected preview playback shows failure and releases the URL exactly once", async () => {
    const p = preview({ play: async () => { throw new Error("blocked"); } });
    await p.start();
    assert.match(p.testStatus.textContent, /Không phát được/);
    assert.equal(p.testBtn.disabled, false);
    p.audio[0].events.error();
    assert.deepEqual(p.revoked, ["blob:0"]);
});

test("changing voice while a local reply is pending discards its response", async () => {
    let release;
    const p = preview({ send: () => new Promise(resolve => { release = resolve; }) });
    const work = p.start();
    await new Promise(resolve => setImmediate(resolve));
    p.localVoiceSel.events.change();
    release({ ok: true, audio: "UklGRg==", mimeType: "audio/wav" });
    await work;
    assert.equal(p.audio.length, 0);
    assert.equal(p.testBtn.disabled, false);
});

test("browser preview follows fallback preference, rate limit and cancellation", async () => {
    for (const running of [true, false]) {
        const p = preview({ running, send: () => ({ ok: false, errorType: "local_unavailable" }) });
        await p.start();
        assert.match(p.testStatus.textContent, /Linh/);
        assert.ok(p.timers.size > 1);
        const pending = [...p.timers.keys()];
        pending.shift()();
        assert.equal(p.spoken[0].voice.name, "Linh");
        assert.ok(p.spoken[0].rate <= 1.1);
        p.page.events.pagehide();
        assert.equal(p.timers.size, 0);
        for (const fn of pending) fn();
        assert.equal(p.spoken.length, 1);
    }
    const disabled = preview({ running: false, fallback: false });
    await disabled.start();
    assert.equal(disabled.timers.size, 0);
    assert.match(disabled.testStatus.textContent, /tắt giọng dự phòng/);
});
