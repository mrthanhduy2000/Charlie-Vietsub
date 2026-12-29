const test = require('node:test');
const assert = require('node:assert/strict');
const { DubEngine, SYNC } = require(process.env.DUB_ENGINE || '../dub-engine');
const PLAN = require('../dub-planner');
const { Clock, FakeVideo, FakeAudio, lectureGroups } = require('./dub-sim');
function env() {
    const clock = new Clock(), video = new FakeVideo(), made = [];
    const provider = { id: 'fixture', caps: { prerender: true }, voiceModel: PLAN.DEFAULT_VOICE_MODEL, render: async () => [] };
    const engine = new DubEngine({ video, getGroups: lectureGroups, providers: { primary: provider },
        now: () => clock.now(), setInterval: (f, ms) => clock.setInterval(f, ms), clearInterval: id => clock.clear(id),
        setTimeout: (f, ms) => clock.setTimeout(f, ms),
        createObjectURL: () => 'blob:caption',
        createAudio: () => { const a = new FakeAudio(clock, { duration: 2 }); made.push(a); return a; } }, {});
    engine.refresh(true);
    return { engine, clock, video, made };
}
test('first and seek landing takes are decoded before their due time without playing early', () => {
    const { engine: e, made } = env();
    const p = e.plans[0], r = { url: 'blob:first', duration: 2 };
    e.rendered.set(p.id, r);
    e.prewarm(p.start - SYNC.prewarmAhead - 1);
    assert.equal(made.length, 0);
    e.prewarm(p.start - 0.5);
    assert.equal(made.length, 1);
    assert.equal(r.el.paused, true);
    assert.equal(r.el.currentTime, 0);
    const next = e.plans[3], nr = { url: 'blob:seek', duration: 2 };
    e.rendered.set(next.id, nr);
    e.prewarm(next.start + 0.3);
    assert.ok(nr.el);
    assert.equal(nr.el.paused, true);
    assert.equal(made.length, 2, 'only the landing take is decoded');
});
test('paused startup warms the landing take without a prepare-hold caller', () => {
    const { engine: e, video, made, clock } = env();
    e.start();
    const p = e.plans[0];
    e.rendered.set(p.id, { url: 'blob:paused', duration: 2 });
    video.currentTime = Math.max(0, p.start - 0.5);
    e.tick();
    assert.equal(made.length, 1);
    assert.equal(made[0].paused, true);
    assert.equal(e.stats.started.length, 0);
    clock.ms += (SYNC.prewarmIdle + 1) * 1000;
    e.tick();
    assert.equal(made.length, 1, 'a long pause does not repeatedly rebuild idle elements');
    e.stop();
});
test('an already-zero take starts without a redundant seek while nonzero entries remain exact', () => {
    const { engine: e } = env();
    let pos = 0, seeks = [];
    const el = { paused: true, playbackRate: 1, play() { this.paused = false; return Promise.resolve(); },
        get currentTime() { return pos; }, set currentTime(v) { seeks.push(v); pos = v; } };
    e.cueSpeech = () => {};
    const s = { offset: 0, mediaStart: 1, rate: 1 };
    e.driveSpeech(s, { el }, 1, 1, true);
    assert.deepEqual(seeks, []);
    el.paused = true; s.offset = 0.75;
    e.driveSpeech(s, { el }, 1, 1, true);
    assert.deepEqual(seeks, [0.75]);
    el.paused = true; s.offset = 0;
    e.driveSpeech(s, { el }, 1, 1, true);
    assert.deepEqual(seeks, [0.75, 0]);
});

test('playback lateness includes browser startup and is counted once across resume', () => {
    const { engine: e, clock } = env();
    const el = { currentTime: 0.02, volume: 1 };
    const record = { t: 1, lag: 0 };
    const state = { moving: false, cuePos: 0, cueWall: 0, offset: 0, mediaStart: 1, end: 3, rate: 1, startRecord: record };
    clock.ms = 700;
    e.settleSpeech(state, el, 1.7);
    assert.ok(record.playbackLag > 0.65);
    assert.equal(record.startupMs, 700);
    e.stats.started.push(record);
    assert.equal(e.debugSnapshot().delivery.playbackLate, 1);
    assert.ok(e.debugSnapshot().started[0].playbackLag > 0.65);
    assert.equal(e.stats.playbackLate, 1);
    const first = record.playbackStart;
    state.moving = false; state.cuePos = 0.1; el.currentTime = 0.13;
    e.settleSpeech(state, el, 2.5);
    assert.equal(record.playbackStart, first);
    assert.equal(e.stats.playbackLate, 1);
});

test('prepareNext renews an idle next element during a long take while enough speech remains to warm it', () => {
    const { engine: e, video, made, clock } = env();
    const [A, B, C] = e.plans;
    const rb = { url: 'blob:next', duration: SYNC.prepTwoUnder - 0.2 };
    const rc = { url: 'blob:third', duration: 2 };
    e.rendered.set(B.id, rb);
    e.rendered.set(C.id, rc);
    e.speech = { id: A.id, mediaStart: 0, end: 18 };
    video.currentTime = 0;
    e.prepareNext(A.id);
    assert.equal(made.length, 2);
    const firstB = rb.el, firstC = rc.el;
    clock.ms += SYNC.prewarmIdle * 1000 + 200;
    video.currentTime = 13;
    e.prepareNext(A.id);
    assert.notEqual(rb.el, firstB, 'stale next element renewed before Chrome suspends it');
    assert.notEqual(rc.el, firstC, 'stale lookahead element behind a short next take renewed too');
    assert.equal(made.length, 4);
    const warmB = rb.el;
    clock.ms += SYNC.prewarmIdle * 1000 + 200;
    video.currentTime = 17.7;
    e.prepareNext(A.id);
    assert.equal(rb.el, warmB, 'element is not torn down right before its own start');
});

test('caption slices follow the planned Vietnamese parts and keep a joined phrase together', () => {
    const viCues = [
        { start: 3, end: 4, text: 'Chúng ta cần xem xét các' },
        { start: 4, end: 5, text: 'phương án mới.' },
        { start: 5, end: 7, text: 'Phần còn lại để mai.' }
    ];
    const group = { start: 3, end: 7, viText: viCues.map(c => c.text).join(' '), viCues, srcCues: [] };
    const [plan] = PLAN.planAll(PLAN.buildDubScript([group]));
    assert.deepEqual(plan.captionParts, viCues);
    const slices = PLAN.captionSlices(plan);
    assert.deepEqual(slices.map(({ start, end, text }) => [start, end, text]), [
        [3, 5, 'Chúng ta cần xem xét các phương án mới.'],
        [5, 7, 'Phần còn lại để mai.']
    ]);
    assert.equal(slices.map(s => s.text).join(' '), group.viText);
});

test('captions wait for decoded speech and follow its cursor and measured sentence break', () => {
    const { engine: e, clock, video } = env();
    const rate = 8000;
    const pcm = Float32Array.from({ length: 2 * rate }, (_, n) =>
        n >= .94 * rate && n < 1.17 * rate ? 0 : .4 * Math.sin(n / 8));
    const wav = require('../dub-audio').encodeWav(pcm, rate);
    const plan = {
        id: 'first', start: 3, end: 5, targetDuration: 2, speaker: 'S1', phrases: [],
        captionParts: [{ start: 3, end: 4, text: 'Cô ấy kể xong.' }, { start: 4, end: 5, text: 'Tôi cười rất lâu.' }]
    };
    e.running = true;
    e.plans = [plan];
    e.planById.set(plan.id, plan);
    e.addRendered(plan, wav, 2);
    const r = e.rendered.get(plan.id);
    r.el = { paused: false, currentTime: 0 };
    video.paused = false;
    video.currentTime = 8;
    e.speech = { id: plan.id, moving: false };
    assert.equal(e.captionFrame(), null);
    e.speech.moving = true;
    r.el.currentTime = 1.05;
    assert.equal(e.captionFrame().vi.text, 'Cô ấy kể xong.');
    r.el.currentTime = 1.18;
    const frame = e.captionFrame();
    assert.equal(frame.vi.text, 'Tôi cười rất lâu.');
    assert.ok(frame.sourceTime >= 4 && frame.sourceTime < 4.1);
    e.speech = null;
    clock.ms += 200;
    assert.deepEqual(e.captionFrame(), frame);
    video.seeking = true;
    assert.equal(e.captionFrame(), null);
    video.seeking = false;
    clock.ms += 110;
    assert.equal(e.captionFrame(), null);
    video.paused = true;
    assert.equal(e.captionFrame(), null, 'a later pause must not resurrect an expired line');
    video.paused = false;
    e.waiting = true;
    assert.equal(e.captionFrame(), null);
});

test('refining a live translation cannot replace the caption of an utterance in progress', () => {
    const { engine: e, video } = env();
    const callbacks = [];
    e.provider = { caps: { live: true }, voiceModel: PLAN.DEFAULT_VOICE_MODEL,
        speak(text, opts, cb) { callbacks.push(cb); cb.onstart(); return { cancel() {} }; } };
    e.running = true;
    e.settings.keepAllSpeech = true;
    video.paused = false;
    const p = e.plans[0];
    assert.ok(p.phrases.length >= 2);
    e.entryAt = p.start;
    e.tickLive(p.start + p.phrases[0].offset, 1);
    callbacks.at(-1).onend();
    e.tickLive(p.start + p.phrases[1].offset, 1);
    assert.equal(e.live.k, 1);
    const updated = { ...p, captionParts: [], phrases: p.phrases.slice(0, 1) };
    e.plans[0] = updated;
    e.planById.set(p.id, updated);
    assert.ok(e.captionFrame()?.vi.text, 'an active utterance keeps the submitted plan');
    e.live = { ...e.live, plan: null, caption: null };
    e.captionHeld = null;
    assert.equal(e.captionFrame(), null, 'a stale phrase index without a snapshot is safe');
});

test('system captions wait for the utterance and use the words reached in that phrase', () => {
    const { engine: e, video } = env();
    const plan = {
        id: 'system', phrases: [{ syl: 10 }],
        captionParts: [{ start: 3, end: 4, text: 'Cô ấy kể xong.' },
            { start: 4, end: 5, text: 'Tôi cười rồi gọi thêm bạn.' }]
    };
    e.provider.caps.live = true;
    e.running = true;
    e.planById.set(plan.id, plan);
    e.live = { planId: plan.id, k: 0, speaking: true, wallStart: null, predicted: 2 };
    video.currentTime = 8;
    assert.equal(e.captionFrame(), null);
    e.live.wallStart = 0;
    assert.equal(e.captionFrame().vi.text, 'Cô ấy kể xong.');
    e.live.captionWords = 5;
    assert.equal(e.captionFrame().vi.text, 'Tôi cười rồi gọi thêm bạn.');
    e.inAd = true;
    assert.equal(e.captionFrame(), null);
});
