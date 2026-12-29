const test = require("node:test");
const assert = require("node:assert/strict");
const { DubEngine, SYNC, createVieneuProvider } = require("../dub-engine");
const { Clock, FakeVideo, FakeAudio, lectureGroups } = require("./dub-sim");
const { policy } = require("../cst-cache");
const turn = () => new Promise(setImmediate);
function gate() {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    return { promise, resolve };
}
function setup() {
    const clock = new Clock(), video = new FakeVideo(), groups = lectureGroups();
    const reads = [], jobs = [], puts = [], revoked = [];
    const provider = createVieneuProvider({}, {});
    provider.audioKey = p => p.id;
    provider.render = ([p]) => {
        const g = gate();
        jobs.push({ p, finish: () => g.resolve([{ planId: p.id, audioKey: p.id,
            wav: new Uint8Array([1]), duration: 2, sampleRate: 48000 }]) });
        return g.promise;
    };
    const cache = { revision: 0, put: key => puts.push(key), get(keys) {
        const g = gate();
        reads.push({ keys, reply: g.resolve });
        return g.promise;
    } };
    let seq = 0;
    const e = new DubEngine({ video, getGroups: () => groups, providers: { primary: provider },
        now: () => clock.now(), setInterval: (f, ms) => clock.setInterval(f, ms), clearInterval: id => clock.clear(id),
        setTimeout: (f, ms) => clock.setTimeout(f, ms), clearTimeout: id => clock.clear(id),
        createObjectURL: () => "blob:" + (++seq), revokeObjectURL: u => revoked.push(u),
        createAudio: () => new FakeAudio(clock, { duration: 2 }), audioCache: cache },
        { keepAllSpeech: true });
    return { e, reads, jobs, puts, clock, video, groups, cache, revoked };
}
const hit = key => ({ [key]: { wav: new Uint8Array([1]), duration: 2, sampleRate: 48000 } });

test("a head miss starts the serial job immediately and cache reads overlap it in FIFO order", async () => {
    const { e, reads, jobs, clock, video } = setup();
    e.start();
    const [a, b] = e.plans;
    await turn();
    assert.deepEqual(reads[0].keys, [a.id]);
    reads[0].reply({});
    await turn();
    assert.equal(jobs[0].p.id, a.id);
    assert.equal(clock.now(), 0);
    clock.advance(SYNC.tickMs);
    await turn();
    assert.ok(reads[1].keys.includes(b.id));
    reads[1].reply(hit(b.id));
    await turn();
    assert.equal(jobs.length, 1);
    assert.ok(e.rendered.has(b.id));
    video.currentTime = a.start;
    video.play();
    e.tick();
    assert.equal(e.speech, null);
    jobs[0].finish();
    await turn();
    assert.equal(e.speech.id, a.id);
    assert.equal(e.speech.offset, 0);
    assert.ok(e.jobs.size <= 1);
    e.stop();
});

test("a seek bypasses a blocked cache read and ignores obsolete audio", async () => {
    const { e, reads, video } = setup();
    e.start();
    await turn();
    const [old] = reads[0].keys;
    video.seek(e.plans[4].start);
    e.tick();
    await turn();
    assert.equal(reads.length, 2);
    assert.ok(!reads[1].keys.includes(old));
    reads[0].reply(hit(old));
    await turn();
    assert.ok(!e.rendered.has(old) && e.busyLookup);
    e.stop();
});

test("a slow urgent probe yields to worker lookup and one serial request", async () => {
    const { e, reads, clock, jobs } = setup();
    e.start();
    await turn();
    clock.advance(SYNC.cacheHeadWaitMs - 1);
    assert.equal(jobs.length, 0);
    clock.advance(1);
    await turn();
    assert.equal(jobs.length, 1);
    reads[0].reply(hit(jobs[0].p.id));
    await turn();
    assert.ok(e.rendered.has(jobs[0].p.id));
    assert.equal(jobs.length, 1);
    e.stop();
});

test("regenerating a video retires a pending render even if the plan ID is reused", async () => {
    const { e, reads, jobs, puts } = setup();
    e.start();
    await turn();
    reads[0].reply({});
    await turn();
    e.forgetRendered();
    jobs[0].finish();
    await turn();
    assert.equal(e.rendered.size, 0);
    assert.equal(puts.length, 0);
    assert.equal(e.voiceSps.size, 0);
    e.stop();
});

test("the playback speed and live calibration cannot select another stored pause variant", async () => {
    const e = setup().e;
    e.provider = createVieneuProvider({}, {});
    e.headAt = 0;
    e.refresh(true);
    const keys = async () => {
        const plans = e.plans;
        e.slackMemo = new Map();
        for (const p of plans) { delete p.tightPauses; delete p.slackPauses; }
        e.selectVariants(plans);
        return Promise.all(plans.map(p => e.provider.audioKey(p)));
    };
    const first = await keys();
    for (const p of e.plans) e.voiceSps.set(p.voiceTag, 2.1);
    e.d.video.playbackRate = 2;
    assert.deepEqual(await keys(), first);
    for (const p of e.plans) e.voiceSps.set(p.voiceTag, 8);
    e.d.video.playbackRate = 1;
    assert.deepEqual(await keys(), first);
});

test("memory pressure drops old URLs before the sounding take or overdue queue", () => {
    const { e, revoked } = setup();
    e.headAt = 0;
    e.refresh(true);
    const [old, current, next] = e.plans;
    e.lastSpokenStart = current.start;
    e.speech = { id: current.id };
    for (const p of [old, current, next]) {
        e.rendered.set(p.id, { url: p.id, bytes: policy.renderAudioBytes / 2, duration: 3 });
        e.cacheChecked.add(p.id);
    }
    e.releaseOld(current.start + 8);
    assert.deepEqual(revoked, [old.id]);
    assert.equal(e.renderedBytes(), policy.renderAudioBytes);
    assert.ok(!e.cacheChecked.has(old.id));
    e.speech = null;
    e.plans.at(-1).start = 900;
    e.rendered.set(e.plans.at(-1).id, { url: "far", duration: 3 });
    e.releaseOld(0);
    assert.ok(revoked.includes("far"));
    assert.ok(e.rendered.has(next.id));
});

test("the near queue remains eligible above the soft limit but distant work waits", async () => {
    const { e, reads, video } = setup();
    e.headAt = 0;
    e.refresh(true);
    for (const p of e.plans.slice(0, SYNC.reserveTakes)) {
        e.rendered.set(p.id, { bytes: policy.renderAudioBytes, duration: 3, stretch: 1 });
    }
    e.schedule(0);
    await turn();
    assert.equal(reads.length, 0);
    e.lastSpokenStart = e.plans[0].start;
    video.play();
    e.schedule(video.currentTime);
    await turn();
    assert.deepEqual(reads[0].keys, [e.plans[SYNC.reserveTakes].id]);
});

test("a long seek frees the previous URL window on its first frame", async () => {
    const { e, reads, video, clock, revoked } = setup();
    e.start();
    await turn();
    const first = reads[0].keys[0];
    reads[0].reply(hit(first));
    await turn();
    clock.advance(100);
    e.lastRelease = clock.now();
    video.seek(95);
    e.tick();
    assert.ok(!e.rendered.has(first));
    assert.ok(revoked.includes("blob:1"));
    e.stop();
});

test("new playback cannot adopt an old cache reply after a revision bump", async () => {
    const { e, reads, cache, jobs } = setup();
    e.start();
    await turn();
    const first = reads[0].keys[0];
    cache.revision++;
    reads[0].reply(hit(first));
    await turn();
    assert.equal(e.rendered.size, 0);
    assert.equal(jobs.length, 0);
    assert.deepEqual(reads[1].keys, [first]);
    e.stop();
});
