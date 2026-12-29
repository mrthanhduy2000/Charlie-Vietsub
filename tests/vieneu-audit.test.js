const test = require("node:test");
const assert = require("node:assert/strict");
const { planTrack } = require("../tools/prepare-vieneu-audit");
const { summary, sweepOrder, signalCheck } = require("../tools/vieneu-audit");
const { LOCAL_TTS } = require("../cost-policy");

function group(text, end, source = "This line is spoken.") {
    return { start: 0, end, viText: text, srcCues: [{ start: 0, end, text: source }],
        viCues: [{ start: 0, end, text }] };
}

test("audit uses the provider's complete line and a distinct key for compressed pauses", async () => {
    const line = "Tôi đang học cách trồng rau trong vườn nhà mình để cuối tuần có thể thu hoạch.";
    const dense = await planTrack([group(line, 1.2)]), loose = await planTrack([group(line, 4.9)]);
    assert.equal(dense.length, 1);
    for (const parts of [dense, loose]) {
        assert.equal(parts.map(p => p.text).join(" ").replaceAll(",", ""), line);
        assert.equal(parts.map(p => p.speak).join(" ").replaceAll(",", ""), line);
    }
    assert.equal(dense[0].maxPause, LOCAL_TTS.tightPause);
    assert.equal(loose[0].maxPause, undefined);
    assert.notEqual(dense[0].key, loose[0].key);
    assert.deepEqual(await planTrack([group("[Nhạc]", 2, "[Music]")]), []);
});

test("the audit samples all tracks first and keeps every repeated take in order", () => {
    const a = { text: "Bây giờ chúng ta bắt đầu.", start: 1, end: 8, key: "a" };
    const b = { ...a, end: 2, key: "b" }, c = { ...a, text: "Nào!", key: "c" };
    const tracks = [[a,b,a], [], [c,a]];
    assert.deepEqual(sweepOrder(tracks), [b,a,a,c,a]);
    assert.deepEqual(tracks[0], [a,b,a]);
    assert.deepEqual(sweepOrder([[], []]), []);
});

test("sample coverage, cache failures, unique audio and completed dialogue are different", () => {
    const a = {key: "a"}, b = {key: "b"}, c = {key: "c"};
    const data = new Map([["a", { seconds: 2, raw: 2.1, ms: 1000, cache: true }],
        ["b", { seconds: 1, raw: 1, ms: 1500, cache: true, cold: true }],
        ["c", { seconds: 3, cache: false }]]);
    const tracks = [[a,a], [a,c,b], []];
    const s = summary(tracks, data);
    assert.deepEqual([s.sources, s.speech, s.covered, s.complete], [3,2,2,1]);
    assert.deepEqual([s.measured, s.validated, s.required, s.failed, s.unique], [2,4,5,1,3]);
    assert.equal(s.medianRtf, 1);
    assert.equal(s.warmRawRtf, 0.476);
    assert.equal(summary(tracks, new Map()).medianRtf, null);
    data.set("c", { seconds: 4, raw: 4, ms: 100, cache: true });
    assert.equal(summary(tracks, data).complete, 2);
});

test("WAV screening rejects isolated clicks, silence, clipping and implausible duration", () => {
    const sr = LOCAL_TTS.sampleRate, samples = new Float32Array(sr);
    assert.equal(signalCheck(samples, sr, 4), "quiet");
    samples[10] = 1;
    assert.equal(signalCheck(samples, sr, 4), "quiet");
    assert.equal(signalCheck(samples.fill(1), sr, 4), "clipped");
    for (let i = 0; i < sr; i++) samples[i] = 0.25 * Math.sin(i * 0.1);
    assert.equal(signalCheck(samples, 8000, 4), "format");
    assert.equal(signalCheck(samples, sr, 25), "short");
    assert.equal(signalCheck(samples, sr, 4), null);
});
