const test = require('node:test');
const assert = require('node:assert/strict');
const { planParagraph, DurationEstimator } = require('../dub-planner');
const { DubEngine } = require('../dub-engine');
const { Clock, FakeVideo, lectureGroups } = require('./dub-sim');
const item = (start, duration, extra = {}) => ({ start, end: start + 5, earliest: start, duration, minRate: 0.95, maxRate: 1.3, reference: 1, rest: 0.18, minRest: 0.12, ...extra });
const plan = (speaker = 'A', text = 'Đây là câu nói để kiểm tra thời lượng của giọng đọc.') => ({ speaker, text });

test('paragraph planning prepares for a dense next sentence before lag arrives', () => {
    const easy = planParagraph([item(0, 5), item(5, 5), item(10, 5)], { time: 0 });
    const dense = planParagraph([item(0, 5), item(5, 9), item(10, 8)], { time: 0 });
    assert.ok(dense.rate > easy.rate, JSON.stringify({ easy, dense }));
    assert.equal(dense.horizon, 3);
});
test('paragraph planning keeps legal rate and rest constraints on every sentence', () => {
    const items = [0, 5, 10, 15, 20, 25].map(t => item(t, 12, { maxRate: 1.05, rest: 0.15, minRest: 0.15 }));
    const result = planParagraph(items, { time: 5 });
    for (const p of result.path) { assert.ok(p.rate >= 0.95 && p.rate <= 1.05); assert.equal(p.rest, 0.15); }
    assert.ok(result.path.at(-1).end > 30, 'overload remains delayed instead of losing content');
});
test('paragraph search preserves first-entry timing and causal FIFO playback', () => {
    const items = [item(0, 4), item(8, 3), item(15, 4)];
    const r = planParagraph(items, { time: 2 });
    assert.equal(r.start, 2);
    r.path.slice(1).forEach((p, i) => {
        assert.ok(p.start >= r.path[i].end + r.path[i].rest - 1e-9);
        assert.ok(p.start >= items[i + 1].earliest);
    });
});
test('natural-speed paragraphs do not accelerate without a delivery benefit', () => {
    const r = planParagraph([item(0, 4), item(5, 4), item(10, 4)], { time: 0 });
    assert.ok(r.rate <= 1.01); assert.ok(r.rate >= 0.95);
});
test('duration estimation resists one abnormal take and separates voices', () => {
    const e = new DurationEstimator(), p = plan();
    for (let i = 0; i < 8; i++) e.observe(p, 5, 5);
    const before = e.predict(p, 5); e.observe(p, 12, 5);
    assert.equal(e.predict(p, 5).duration, before.duration);
    assert.equal(e.predict(plan('B'), 5).samples, 0);
});
test('duration prediction reports uncertainty and learns sustained changes', () => {
    const e = new DurationEstimator(), p = plan();
    for (let i = 0; i < 8; i++) e.observe(p, i % 2 ? 6 : 4, 5);
    assert.ok(e.predict(p, 5).uncertainty > 0.5);
    for (let i = 0; i < 25; i++) e.observe(p, 6, 5);
    assert.ok(Math.abs(e.predict(p, 5).duration - 6) < 0.05);
});
test('duration classes learn numerical and Latin content without overwriting plain speech', () => {
    const e = new DurationEstimator(), plain = plan(), code = { ...plan(), text: 'Đây là GPT phiên bản 5 với 120GB.', subtitleText: 'GPT 5, 120GB' };
    for (let i = 0; i < 6; i++) { e.observe(plain, 4, 4); e.observe(code, 6, 4); }
    assert.equal(e.predict(plain, 4).duration, 4); assert.equal(e.predict(code, 4).duration, 6);
});
test('invalid duration samples cannot poison predictions', () => {
    const e = new DurationEstimator();
    for (const v of [NaN, Infinity, -1, 0.2, 100]) assert.equal(e.observe(plan(), v, 5), false);
    assert.equal(e.predict(plan(), 5).duration, 5);
});
function engine(settings = {}) {
    const clock = new Clock(), video = new FakeVideo();
    const e = new DubEngine({ video, getGroups: lectureGroups, providers: { primary: { caps: { prerender: true }, voiceModel: { sylPerSec: 4.5, rateExp: 1, calibration: 1 } } }, now: () => clock.now() }, { keepAllSpeech: true, maxRate: 1, ...settings });
    e.refresh(true); return e;
}
test('engine horizon respects user cap even under unavoidable overload', () => {
    const e = engine(), p = e.plans[0];
    const r = { duration: 20 };
    const rate = e.chooseRate(p, r, p.start, 0, 8);
    assert.ok(rate <= 1); assert.equal(e.paragraph.id, p.id); assert.ok(e.paragraph.horizon > 1);
});
test('complete speech budgets the following rest and startup before a dense transition', () => {
    const choose = keepAllSpeech => {
        const e = engine({ keepAllSpeech, maxRate: null });
        const p = { ...e.plans[0], start: 0, end: 4, targetDuration: 4, continuesNext: false };
        e.plans = [p, { ...e.plans[1], start: 4.2 }];
        e.paceLimits = () => ({ ceiling: 1.3, lagCeiling: 1.4, floor: 0 });
        e.paragraphRate = (_p, _r, _t, _offset, reference) => reference;
        return e.chooseRate(p, { duration: 4.5 }, 0, 0, 0);
    };
    const rate = choose(true);
    assert.ok(Math.abs(4.5 / rate + 0.18 + 0.15 - 4.2) < 1e-8);
    assert.ok(rate > choose(false));
});
test('short actual rests limit changes in pace without overriding the user ceiling', () => {
    const choose = (rest, maxRate) => {
        const e = engine({ maxRate });
        const [prev, p] = e.plans;
        const time = p.start + 2;
        e.lastSpokenId = prev.id;
        e.lastRate = 1;
        e.lastRateEnd = -Infinity;
        e.lastSpeechEnd = time - rest;
        return e.chooseRate(p, { duration: 20 }, time, 0, 2);
    };
    assert.ok(choose(0.2, null) <= 1.14);
    assert.ok(choose(1, null) > 1.14);
    assert.ok(choose(0.2, 1.05) <= 1.05);
});
test('a long source silence ends the planning horizon', () => {
    const e = engine(), p = e.plans[0], next = { ...e.plans[1], start: p.end + 20 };
    e.plans = [p, next];
    const r = { duration: 3 };
    assert.equal(e.paragraphRate(p, r, p.start, 0, 1, { floor: 0.95, ceiling: 1.3 }), 1);
    assert.equal(e.paragraph, undefined);
});
test('predicted takes use the same raw duration units as rendered takes', () => {
    const e = engine(), p = e.plans[0];
    e.provider.tempo = { targetSps: 5, maxTempo: 1.3 };
    e.provider.naturalSps = () => 4;
    assert.ok(e.baseTempo(p) > 1);
    const duration = p.phrases.reduce((sum, ph) => sum + ph.syl, 0) / 4;
    assert.equal(e.estimateDuration(p).duration, duration);
});
test('forecast respects tighter rate steps inside a continuing sentence', () => {
    const items = [item(0, 5), item(5, 10, { stepUp: 0.03 }), item(10, 10, { stepUp: 0.03 })];
    const r = planParagraph(items, { time: 0 });
    assert.ok(r.path[1].rate <= r.path[0].rate + 0.030001);
    assert.ok(r.path[2].rate <= r.path[1].rate + 0.030001);
});
test('paragraph planning stops before an earlier translation that has not arrived', () => {
    const e = engine(), p = e.plans[0], next = e.plans[1];
    e.d.getGroups = () => [{ start: p.end, end: next.start, translated: false }];
    const r = { duration: 3 };
    assert.equal(e.paragraphRate(p, r, p.start, 0, 1, { floor: 0.95, ceiling: 1.3 }), 1);
    assert.equal(e.paragraph, undefined);
});
test('one unusually slow take cannot change the engine voice pace after stable samples', () => {
    const e = engine(), p = e.plans[1]; e.provider.tempo = {};
    const syl = p.phrases.reduce((sum, ph) => sum + ph.syl, 0), duration = syl / 4.5;
    for (let i = 0; i < 8; i++) e.measureVoice(p, duration);
    const before = e.voiceSps.get(p.speaker); e.measureVoice(p, duration * 2);
    assert.equal(e.voiceSps.get(p.speaker), before);
});
test('model calibration limits an isolated duration outlier after stable samples', () => {
    const e = engine(), p = e.plans[1], m = e.provider.voiceModel;
    const base = { ...m, calibration: 1 };
    const P = require('../dub-planner');
    const natural = p.phrases.reduce((sum, ph, i) => sum + P.speechSeconds(ph.syl, 1, base) + (i < p.phrases.length - 1 ? P.pauseSeconds(ph.pauseAfter, 1, base) : 0), 0);
    for (let i = 0; i < 8; i++) e.calibrateFromAudio(p, natural);
    e.calibrateFromAudio(p, natural * 2);
    assert.ok(m.calibration <= 1.05);
});
test('paragraph search accounts for per-take startup onset and penalizes rate reversals', () => {
    const withoutOnset = planParagraph([item(0, 4.7, { end: 5, onset: 0 }), item(5, 6.2, { end: 10, onset: 0 })], { time: 0 });
    const withOnset = planParagraph([item(0, 4.7, { end: 5, onset: 0.15 }), item(5, 6.2, { end: 10, onset: 0.15 })], { time: 0 });
    assert.ok(withOnset.path[1].start >= withOnset.path[0].end + withOnset.path[0].rest + 0.15 - 1e-9);
    assert.ok(withOnset.rate >= withoutOnset.rate);
    const items = [
        item(0, 2.6, { end: 4, minRate: 1.05, maxRate: 1.32, reference: 1.16 }),
        item(4, 5.2, { end: 8, minRate: 1.05, maxRate: 1.35, reference: 1.3 })
    ];
    const steady = planParagraph(items, { time: 0, previousRate: 1.28, previousChange: 0.1, stepDown: 0.12 });
    const cold = planParagraph(items, { time: 0, previousRate: 1.28, previousChange: 0, stepDown: 0.12 });
    assert.ok(steady.rate >= cold.rate, JSON.stringify({ steady: steady.rate, cold: cold.rate }));
});
test('a loose sentence before a real pause eases past the rolling pace floor while staying smooth', () => {
    const e = engine({ maxRate: null });
    const prev = { ...e.plans[0], start: 0, end: 3, targetDuration: 3, continuesNext: false };
    const loose = { ...e.plans[1], start: 3.2, end: 7.4, targetDuration: 4.2, continuesNext: false };
    const afterPause = { ...e.plans[2], start: 7.8, end: 11.8, targetDuration: 4.0, continuesNext: false };
    e.plans = [prev, loose, afterPause];
    e.paceLimits = () => ({ ceiling: 1.35, lagCeiling: 1.45, floor: 1.24 });
    e.floorRate = () => 1;
    e.lastSpokenId = prev.id;
    e.lastRate = 1.26;
    e.lastRateEnd = 3.05;
    e.lastSpeechEnd = 3.05;
    e.lastRateChange = 0;
    const eased = e.chooseRate(loose, { duration: 1.8 }, 3.2, 0, 0);
    assert.ok(eased < 1.24 - 0.01, `eased below rolling pace floor before pause: ${eased}`);
    assert.ok(eased >= 1.26 - 0.06 - 1e-9, `bounded by gentle sentence step-down: ${eased}`);
    // When a dense sentence follows immediately, the rolling pace floor holds to avoid a dip-and-climb see-saw
    const e2 = engine({ maxRate: null });
    const denseNext = { ...afterPause, start: 5.2, end: 8.2, targetDuration: 3.0 };
    e2.plans = [prev, { ...loose, end: 5.0, targetDuration: 1.8 }, denseNext];
    e2.rendered.set(denseNext.id, { duration: 4.1 });
    e2.paceLimits = () => ({ ceiling: 1.35, lagCeiling: 1.45, floor: 1.24 });
    e2.floorRate = () => 1;
    e2.lastSpokenId = prev.id;
    e2.lastRate = 1.26;
    e2.lastRateEnd = 3.05;
    e2.lastSpeechEnd = 3.05;
    const held = e2.chooseRate(e2.plans[1], { duration: 1.8 }, 3.2, 0, 0);
    assert.ok(held >= 1.22, `held before dense sentence: ${held}`);
});
test('medium rests under rateMemory limit non-lagging jumps while recent and release after a pause', () => {
    const e = engine({ maxRate: null });
    const [prev, p] = e.plans;
    e.floorRate = () => 1;
    e.paceLimits = () => ({ ceiling: 1.4, lagCeiling: 1.5, floor: 0 });
    e.lastSpokenId = prev.id;
    e.lastRate = 1.0;
    e.lastRateEnd = p.start - 0.6;
    e.lastSpeechEnd = p.start - 0.6;
    const capped = e.chooseRate(p, { duration: (p.end - p.start) * 1.4 }, p.start, 0, 0.2);
    assert.ok(capped <= 1.145 + 1e-9, `medium rest jump capped: ${capped}`);
    // Once rateMemory has expired, a medium actual rest after startup delay does not drag a calm line back up
    e.lastSpokenId = prev.id;
    e.lastRate = 1.36;
    e.lastRateEnd = p.start - 1.05;
    e.lastSpeechEnd = p.start - 0.92;
    const calm = e.chooseRate(p, { duration: (p.end - p.start) * 0.9 }, p.start, 0, 0);
    assert.ok(calm <= 1.05, `post-pause calm line resets cleanly: ${calm}`);
});
