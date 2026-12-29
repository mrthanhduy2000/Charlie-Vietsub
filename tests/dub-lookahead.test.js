const test = require('node:test');
const assert = require('node:assert/strict');
const { DubEngine, SYNC, createWebSpeechProvider, gapAfter } = require('../dub-engine');
const { DEFAULT_VOICE_MODEL } = require('../dub-planner');
const { FakeVideo } = require('./dub-sim');

function queue(durations, settings = {}) {
    const video = new FakeVideo(), groups = [];
    const primary = { caps: { prerender: true }, voiceModel: DEFAULT_VOICE_MODEL, naturalSps: () => 3.8 };
    const e = new DubEngine({ video, getGroups: () => groups, providers: { primary }, now: () => 0 },
        { keepAllSpeech: true, ...settings });
    e.plans = durations.map((duration, i) => ({
        id: 'take-' + i, speaker: 'S1', start: i * 3, end: i * 3 + 3, targetDuration: 3,
        text: 'Câu số ' + i + '.', phrases: [{ syl: 12 }], continuesNext: false
    }));
    e.plans.forEach((p, i) => {
        e.planById.set(p.id, p);
        if (durations[i]) e.rendered.set(p.id, { duration: durations[i] });
    });
    e.videoPace = () => ({ mid: 1, high: 1 });
    const [first] = e.plans;
    const rate = () => e.chooseRate(first, e.rendered.get(first.id), first.start, 0, 0);
    return { e, first, rate, groups, video };
}

test('recorded durations predict accumulating delays before the first take is late', () => {
    const dense = queue([3.65, 4.7, 3.2]);
    const short = queue([3.65, 1.8, 3.2]);
    const original = JSON.stringify(dense.e.plans);
    const limits = dense.e.paceLimits(dense.first, 0);
    const slow = short.rate(), fast = dense.rate();
    assert.ok(slow > limits.ceiling && fast > slow);
    assert.ok(fast <= SYNC.paceCeilingMax + 0.1);
    assert.equal(JSON.stringify(dense.e.plans), original);
    assert.equal(gapAfter(dense.first, dense.e.plans[1]), SYNC.sentenceGap);
    assert.equal(dense.e.stats.dropped, 0);
});

test('no extra catch-up into missing audio, an untranslated gap or a source pause', () => {
    const missing = queue([4.9, null, 5]);
    const pending = queue([4.9, 5, 5]);
    pending.groups.push({ start: 1, end: 2, translated: false });
    const paused = queue([4.9, 5, 5]);
    paused.first.end = 1;
    const legacy = queue([4.9, 5, 5], { keepAllSpeech: false });
    for (const entry of [missing, pending, paused, legacy]) {
        assert.ok(entry.rate() <= entry.e.paceLimits(entry.first, 0).ceiling);
    }
});

test('a ready queue respects the user maximum, playback speed and spoken pace', () => {
    const capped = queue([6, 5, 5], { maxRate: 1.1 });
    assert.ok(capped.rate() <= 1.1);
    const fastVideo = queue([6, 5, 5]);
    fastVideo.video.playbackRate = 1.5;
    assert.ok(fastVideo.rate() <= SYNC.maxSpeechRate);
    const quickVoice = queue([6, 5, 5]);
    quickVoice.e.voiceSps.set('S1', 4.3);
    quickVoice.first.phrases[0].syl = 26;
    assert.ok(quickVoice.rate() <= SYNC.maxSpokenSps / (26 / 6));
});

test('silence added to a take does not earn faster playback and short samples use the voice average', () => {
    const padded = queue([6, 5, 5]);
    padded.first.phrases[0].syl = 17;
    padded.e.rendered.get(padded.first.id).slack = 2;
    assert.ok(padded.rate() <= SYNC.maxSpokenSps / (17 / 4));
    const short = queue([6, 5, 5]);
    short.first.phrases[0].syl = 5;
    short.e.voiceSps.set('S1', 4.3);
    assert.ok(short.rate() <= SYNC.maxSpokenSps / 4.3);
});

test('a short take faster than the voice average limits extra catch-up', () => {
    const { e, first, rate } = queue([1.6, 1.6, 1.6]);
    e.voiceSps.set('S1', 3.7);
    e.plans.forEach((line, i) => {
        line.start = i;
        line.end = i + 1;
        line.targetDuration = 1;
        line.phrases[0].syl = 7;
    });
    const chosen = rate();
    assert.ok(chosen >= e.paceLimits(first, 0).ceiling);
    assert.ok(chosen * 7 / 1.6 <= SYNC.maxSpokenSps + 1e-9);
});

test('an imminent overrun still preserves the pace of a joined sentence and the original audio', () => {
    const { e, first } = queue([3, 6, 6, 5]);
    first.continuesNext = true;
    const line = e.plans[1], audio = e.rendered.get(line.id);
    const previous = 1.12;
    e.lastRate = previous;
    e.lastSpeechEnd = e.lastRateEnd = line.start - 0.05;
    e.lastSpokenId = first.id;
    e.lastSpokenStart = first.start;
    const rate = e.chooseRate(line, audio, line.start, 0, 0);
    assert.ok(rate <= previous + SYNC.rateStepInSentence + 1e-9);
    assert.equal(audio.duration, 6);
    assert.equal(e.rendered.get(line.id), audio);
    assert.equal(e.lastSpokenId, first.id);
});

function system(api) {
    return createWebSpeechProvider({ SpeechSynthesisUtterance: class {}, speechSynthesis: api });
}

test('an unavailable system voice catalog never rejects provider startup', async () => {
    assert.equal(await system(undefined).init(), false);
    const fail = () => { throw new Error('unavailable'); };
    assert.equal(await system({ speak() {}, getVoices: fail }).init(), false);
    let calls = 0;
    const later = system({ speak() {}, getVoices: () => calls++ ? fail() : [],
        addEventListener(type, callback) { queueMicrotask(callback); } });
    assert.equal(await later.init(), false);
    assert.equal(calls, 2);
});

test('only a saved Vietnamese voice overrides the default Vietnamese selection', async () => {
    const preferred = { name: 'Mai', lang: 'vi-VN' };
    const enhanced = { name: 'Linh Enhanced', lang: 'vi' };
    const stale = { name: 'Lee', lang: 'en-US' };
    const provider = system({ speak() {}, getVoices: () => [stale, preferred, enhanced] });
    assert.equal(await provider.init(stale.name), true);
    assert.equal(provider.voices.S1, enhanced);
    assert.equal(await provider.init(preferred.name), true);
    assert.equal(provider.voices.S1, preferred);
    assert.equal(provider.voices.S2, enhanced);
    assert.equal(await system({ speak() {}, getVoices: () => [stale] }).init(stale.name), false);
});
