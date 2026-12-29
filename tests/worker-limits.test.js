// In-memory service worker checks. No real provider or extension data is used.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { bgEnv } = require("./bg-env.js");
const reply = obj => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const REQ = { action: "translateUnit", sentences: ["Check this translation."] };

test("legacy contradiction or misalignment misses, malformed refinement writes never replace a good answer", async () => {
    const E = bgEnv(async () => reply({ t: ["Giá vé là 25 đô la."] }), { geminiApiKey: "fixture" });
    const req = { ...REQ, sentences: ["It costs $25."] };
    const first = await E.send(req);
    const store = vm.runInContext("caches.tr", E.sandbox);
    for (const translations of [["Giá vé là 35 đô la."], ["[Âm nhạc]", "Giá vé là 25 đô la."]]) {
        await store.set(first.cacheKey, { translations, engine: "gemini" });
        assert.deepEqual((await E.send(req)).translations, first.translations);
    }
    const bad = await E.send({ action: "translateUnitStore", cacheKey: first.cacheKey, translations: ["a", "b"] });
    assert.equal(bad.ok, false);
    assert.deepEqual((await E.send(req)).translations, first.translations);
});

test("a soft limit stops paid refinement at equality, a strict limit also stops the primary call and preserves cache hits", async () => {
    let paid = 0;
    const E = bgEnv(async url => {
        if (url.includes("generativelanguage")) { paid++; return reply({ t: ["Bản Gemini."] }); }
        return { ok: true, json: async () => [[["Bản miễn phí."]], null, "en"] };
    }, { geminiApiKey: "fixture", budgetDailyUsd: 1 });
    await E.send(REQ);
    vm.runInContext("ledger.trUsd = 1", E.sandbox);
    const result = await E.send({ ...REQ, tier: "strong", refine: { draft: ["Bản gốc."] } });
    assert.equal(result.errorType, "budget");
    assert.equal(paid, 1);
    E.syncStore.budgetStrict = true;
    assert.equal((await E.send({ action: "testKey", key: "fixture" })).errorType, "budget");
    assert.equal((await E.send(REQ)).fromCache, true);
    assert.equal((await E.send({ ...REQ, sentences: ["New."] })).engine, "google_fallback");
    assert.equal(paid, 1);
    E.syncStore.budgetStrict = false;
    assert.equal((await E.send({ ...REQ, sentences: ["New."] })).tier, "cheap");
    assert.equal(paid, 2);
});

test("strict reservations are atomic across simultaneous tabs and released on failure", async () => {
    const E = bgEnv(async () => { throw Error("offline"); }, { budgetStrict: true, budgetDailyUsd: 1, budgetVideoUsd: 0.5 });
    const book = () => E.sandbox.reserveText({ videoKey: "same" }, "gemini-2.5-flash-lite", 3000000, 0, true);
    const results = await Promise.allSettled([book(), book()]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    results.find(r => r.status === "fulfilled").value();
    assert.equal((await E.sandbox.budgetState({})).pendingUsd, 0);
    const release = await book();
    release();
});

test("deleting voice cache reaches matching candidates beyond the first 5000", async () => {
    const E = bgEnv(async () => { throw Error("offline"); });
    const store = vm.runInContext("caches.audio", E.sandbox);
    const keys = Array.from({ length: 30000 }, (_, i) => "take-" + i);
    await store.set(keys.at(-1), { wav: new Uint8Array(3) });
    await store.set("other-video", { wav: new Uint8Array(3) });
    const result = await E.send({ action: "audioCacheDelete", keys });
    assert.equal(result.removed, 1);
    assert.ok(!await store.get(keys.at(-1)));
    assert.ok(await store.get("other-video"));
});

test("when strong translation would exhaust a soft limit, the first request uses the cheaper tier", async () => {
    const calls = [];
    const E = bgEnv(async url => { calls.push(url); return reply({ t: ["Đã dịch."] }); },
        { geminiApiKey: "fixture", budgetDailyUsd: 0.00001, budgetVideoUsd: 0 });
    const result = await E.send({ ...REQ, tier: "strong" });
    assert.equal(result.tier, "cheap");
    assert.equal(calls.length, 1);
    assert.match(calls[0], /2\.5-flash-lite/);
});
