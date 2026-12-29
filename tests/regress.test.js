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

test("a combined run reuses archive simulations but keeps same-ID Chrome snapshots independent", async t => {
    const br = require("../tools/batch-review.js");
    const storage = require("../tools/ext-storage.js");
    const paths = require("../tools/platform-paths.js");
    t.mock.method(paths, "extensionStore", () => "fixture");
    t.mock.method(storage, "readStore", () => new Map([["ytcache4_a", { value: Buffer.from('{"g":[[0,1]]}') }]]));
    t.mock.method(br, "listVideos", () => ["old/ytcache4_a.json", "old/ytcache4_b.json"]);
    t.mock.method(br, "review", file => ({ row: { video: file.slice(-6, -5), groups: 1 } }));
    const simulate = t.mock.method(br, "simulate", async (file, { snapshot }) => ({
        spoken: snapshot ? 2 : 1, dropped: 0, late: 0, wordsLost: 0, wordsTwice: 0,
        gapN: 0, gapSum: 0, cuts: 0, hardStarts: 0, elSeeks: 0, skippedS: 0, overlapTicks: 0, duplicateGen: 0
    }));
    const opts = { videosOnly: true, shared: new Map() };
    const full = await REG.measure({ ...opts, withChrome: true });
    const archive = await REG.measure(opts);
    assert.equal(simulate.mock.callCount(), 3);
    assert.equal(full.videos.a.spoken, 2);
    assert.equal(archive.videos.a.spoken, 1);
    assert.deepEqual(archive.videos.b, full.videos.b);
});

test("a legacy shift needs moved numerical evidence and preserves already repaired rows", () => {
    const Q = require("../vi-quality.js");
    const src = ["The red delivery van with 17 parcels leaves the warehouse after lunch.", "Ready?",
        "The green delivery van takes a different road to the main train station.", "Stop!", "Back at the office."];
    const fixed = ["Xe tải màu đỏ chở 17 kiện hàng rời kho sau bữa trưa.", "Sẵn sàng?",
        "Xe tải màu xanh đi đường khác để tới nhà ga chính trong thành phố.", "Dừng!", "Trở về văn phòng."];
    const shifted = ["Xe tải", fixed[0], fixed[1], fixed[2], fixed[4]];
    assert.deepEqual(Q.legacyShiftedRows(src, shifted), [0, 1, 2, 3, 4]);
    assert.deepEqual(Q.legacyShiftedRows(src, fixed), []);
    assert.deepEqual(Q.legacyShiftedRows(src, shifted.map(v => v.replace("17", "19"))), []);
});
