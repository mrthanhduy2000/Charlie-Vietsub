const test = require("node:test");
const assert = require("node:assert/strict");
const { DubEngine, SYNC } = require("../dub-engine");
const { DEFAULT_VOICE_MODEL } = require("../dub-planner");
const { FakeVideo } = require("./dub-sim");

function readyPair() {
    const video = new FakeVideo(), groups = [], timers = [];
    const primary = { caps: { prerender: true }, voiceModel: DEFAULT_VOICE_MODEL, naturalSps: () => 3.8 };
    const e = new DubEngine({
        video, getGroups: () => groups, providers: { primary }, now: () => 0,
        setTimeout(fn, ms) { timers.push({ fn, ms }); return 0; }
    }, { keepAllSpeech: true });
    const [a, b] = e.plans = [0, 3].map(start => ({
        id: String(start), start, end: start + 3, targetDuration: 3,
        speaker: "S1", text: "Một câu hoàn chỉnh.", phrases: [{ syl: 12 }]
    }));
    for (const p of e.plans) e.planById.set(p.id, p);
    e.lastSpokenStart = a.start;
    e.lastSpokenId = a.id;
    e.lastSpeechEnd = b.start - 0.8;
    e.lastSpeechGap = SYNC.sentenceGap;
    e.rendered.set(b.id, { duration: 3, el: {} });
    return { e, a, b, video, groups, timers };
}

test("a prepared new sentence wakes precisely at its legal boundary without starting early", () => {
    const { e, b, timers, video } = readyPair();
    const boundary = b.start - SYNC.startTolerance;
    video.playbackRate = 2;
    for (const dt of [0.08, 0.06, 0.01]) assert.equal(e.nextSpeech(boundary - dt), null);
    assert.equal(timers.length, 1);
    assert.ok(Math.abs(timers[0].ms - 40) < 1e-6);
    let starts = 0;
    e.running = true;
    e.tick = () => {
        const next = e.nextSpeech(boundary);
        assert.equal(next.p.id, b.id);
        assert.equal(next.offset, 0);
        starts++;
    };
    timers[0].fn();
    timers[0].fn();
    assert.equal(starts, 1);
});

test("an obsolete callback cannot tick or cancel a replacement with the same timer ID", () => {
    const { e, timers } = readyPair();
    let ticks = 0;
    e.running = true;
    e.tick = () => { ticks++; };
    e.wakeForSpeech(0.1);
    e.cancelSpeechWake();
    e.wakeForSpeech(0.2);
    timers[0].fn();
    assert.equal(ticks, 0);
    assert.equal(e.gapTimer, 0);
    timers[1].fn();
    assert.equal(ticks, 1);
    assert.equal(e.gapTimer, null);
});

test("a distant or unrendered take does not arm a near-cue timer", () => {
    const { e, b, timers } = readyPair();
    assert.equal(e.nextSpeech(b.start - 0.4), null);
    e.rendered.delete(b.id);
    assert.equal(e.nextSpeech(b.start - 0.07), null);
    assert.equal(timers.length, 0);
});

test("on-time decoder credit tracks measured delay and matches the ducking forecast", () => {
    const { e, b } = readyPair();
    e.lastSpeechEnd = b.start;
    assert.equal(e.speechRest(b), SYNC.sentenceGap);
    for (const delay of [0.015, 0.2]) {
        e.lastOnset = delay;
        const rest = SYNC.sentenceGap - Math.min(delay, SYNC.decodeRestCredit);
        assert.equal(e.speechRest(b), rest);
        const due = e.nextVoiceAt(b.start).at;
        assert.equal(due, b.start + rest);
        assert.equal(e.nextSpeech(due - 0.001), null);
        assert.equal(e.nextSpeech(due).offset, 0);
    }
    e.rendered.get(b.id).el = null;
    assert.equal(e.speechRest(b), SYNC.sentenceGap);
});

test("chaining a ready take cannot bypass an unfinished intervening translation", () => {
    const { e, a, b, groups } = readyPair();
    a.continuesNext = true;
    groups.push({ start: 2, end: 2.6, translated: false });
    assert.equal(e.nextSpeech(b.start - 0.1), null);
    assert.equal(e.lastSpokenStart, a.start);
    groups[0].translated = true;
    assert.equal(e.nextSpeech(b.start - 0.1).p.id, b.id);
    assert.equal(e.stats.dropped, 0);
});
