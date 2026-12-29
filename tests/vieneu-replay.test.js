const test = require("node:test");
const assert = require("node:assert/strict");
const { readLedger, passed } = require("../tools/vieneu-ledger");
const { pendingRequests, summary, reclaimBatch } = require("../tools/vieneu-audit");
const { timingStats, aggregateTiming } = require("../tools/pace-metrics");
const { replayTrack } = require("../tools/vieneu-replay");
const { planTrack } = require("../tools/prepare-vieneu-audit");
const SIM = require("../tools/playback-sim");
const ENG = require("../dub-engine");

function fixture() {
    return ["Mời các bạn cùng xem.", "Chúng ta sẽ bắt đầu từ đây.", "Bây giờ hãy thử lại."].map((text,i) => {
        const start = 1 + 6*i, end = 4 + 6*i;
        return {start,end,viText:text,srcCues:[{start,end,text:"We can start."}],viCues:[{start,end,text}]};
    });
}

function record(key) { return {key, seconds:2.1, ms:260, raw:2.3, cache:true}; }

test("audit batch cleanup bounds the fake disk and forces a fresh recording after failure", async () => {
    const worker = require("./bg-env").bgEnv(() => { throw Error("Unexpected network request"); });
    await reclaimBatch(worker, 63);
    assert.deepEqual(Object.keys(worker.local), []);
    await reclaimBatch(worker, 64);
    assert.deepEqual(Object.keys(worker.local), ["cstAudioReset"]);
    delete worker.local.cstAudioReset;
    await reclaimBatch(worker, 65, "short");
    assert.deepEqual(Object.keys(worker.local), ["cstAudioReset"]);
    await assert.rejects(reclaimBatch({ send: async () => ({ ok: true, audio: { count: 1 } }) }, 128), /Cannot reset/);
});

test("audit checkpoints count valid unique matches, surviving truncated and duplicate attempts", () => {
    const a={key:"a",text:"foo"}, b={key:"b",text:"bar"}, c={key:"c",text:"baz"};
    const tracks=[[a,b,b],[c]];
    const rows=[record("unknown"),{key:"b",error:"timeout"},record("b"),{key:"b",error:"cache"},
        {key:"c",seconds:0,cache:true}].map(r=>JSON.stringify(r));
    const {data,attempts,rejected} = readLedger(tracks, rows.join("\n") + '\n{"key":');
    assert.equal(attempts,4);
    assert.equal(rejected,1);
    assert.equal(summary(tracks,data).validated,2);
    assert.deepEqual(pendingRequests(tracks,data),[c,a]);
    assert.equal(passed({...record("x"),cache:"no"}),false);
    assert.equal(passed({...record("x"),ms:NaN}),false);
    assert.equal(passed({...record("x"),error:"quiet"}),false);
});

test("first movement, missing observations, large jumps and positive lag are separate metrics", () => {
    const m=aggregateTiming([timingStats([
        {t:1,speechEnd:3,rate:1,playbackLag:-1},
        {t:3.2,speechEnd:4,rate:1.2,playbackLag:2.2},
        {t:5,speechEnd:6,rate:1.6}
    ]),timingStats([])]);
    assert.equal(m.takes,3);
    assert.equal(m.measuredOnset,2);
    assert.equal(m.late,1);
    assert.equal(m.late2,1);
    assert.equal(m.early,1);
    assert.equal(m.positiveLag,2.2);
    assert.equal(m.p95,2.2);
    assert.equal(m.jumps,1);
    assert.equal(m.fast,1);
});

test("replay refuses partial audio, changed inputs and estimated substitutions", async () => {
    const groups=fixture(), track=await planTrack(groups);
    const data=new Map(track.map(t=>[t.key,record(t.key)]));
    assert.equal(track.length,3);
    await assert.rejects(replayTrack(groups,track,new Map()),/Incomplete waveform/);
    await assert.rejects(replayTrack(groups,track.map(t=>({...t,speak:"Changed"})),data),/differ/);
    await assert.rejects(SIM.run(ENG,{ groups, track, recordings:new Map(), trLat:()=>0, wall:20 }),/outside/);
    const r=await replayTrack(groups,track,data);
    assert.equal(r.takes,3);
    assert.equal(r.measuredOnset,3);
    assert.equal(r.late,0);
    data.get(track[0].key).ms=5500;
    const slow=await replayTrack(groups,track,data);
    assert.ok(slow.late>r.late);
    assert.ok(slow.scheduledLate>r.scheduledLate);
    const warm=await replayTrack(groups,track,data,true);
    assert.equal(warm.serverRuns,0);
    assert.equal(warm.measuredOnset,3);
    assert.ok(warm.late<slow.late);
});

test("manual preparation honors readiness and the time bound without changing default replay", async () => {
    const groups = fixture();
    const track = await planTrack(groups);
    const data = new Map(track.map(p => [p.key, record(p.key)]));
    data.get(track[0].key).ms = 3100;
    const regular = await replayTrack(groups, track, data);
    const prepared = await replayTrack(groups, track, data, false, true);
    const cached = await replayTrack(groups, track, data, true, true);
    assert.equal(regular.prepareMs, undefined);
    assert.ok(prepared.prepareMs > 3100 && prepared.prepareMs < 5000);
    assert.ok(prepared.late < regular.late);
    assert.equal(cached.prepareMs, 100);
    assert.equal(cached.serverRuns, 0);
    data.get(track[0].key).ms = 7100;
    const slow = await replayTrack(groups, track, data, false, true);
    assert.equal(slow.prepareMs, 5000);
    assert.ok(slow.late > 0);
});
