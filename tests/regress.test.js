const test = require("node:test");
const assert = require("node:assert/strict");
const REG = require("../tools/regress.js");

test("regression compares all expected videos, scenarios and finite measurements", () => {
    const base = { videos: { a: { spoken: 10, late: 3 } }, scenarios: { s: { cuts: 0 } } };
    assert.equal(REG.compare(base, {}).filter(d => d.worse).length, 2);
    for (const bad of [null, undefined, NaN, "0", Infinity]) {
        const partial = { ...base, videos: { a: { ...base.videos.a, late: bad } } };
        assert.deepEqual(REG.compare(base, partial).filter(d => d.worse).map(d => d.metric), ["late"]);
    }
});

test("Chrome regression records replace duplicate archived tracks and never include unrelated storage", () => {
    const { savedVideos } = REG;
    const store = new Map([["ytcache4_a", { value: Buffer.from('{"g":[[0,1]]}') }], ["other", {}]]);
    const records = savedVideos(["old/ytcache4_a.json", "old/ytcache4_b.json"], store);
    assert.equal(records.length, 2);
    assert.deepEqual(records[0].snapshot.g, [[0, 1]]);
    assert.throws(() => savedVideos([], new Map()), /No cached/);
});
