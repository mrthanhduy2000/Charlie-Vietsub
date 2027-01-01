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
    const bad = await E.send({ action: "translateUnitStore", cacheKey: first.cacheKey, revision: first.revision, translations: ["a", "b"] });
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

test("only one refinement of the latest draft can commit, even across a worker restart", async () => {
    const cfg = { geminiApiKey: "fixture" };
    const E = bgEnv(async () => reply({ t: ["Bản dịch."] }), cfg);
    const old = await E.send(REQ);
    const current = await E.send({ ...REQ, noCache: true });
    assert.ok(current.revision && old.revision !== current.revision);
    await vm.runInContext("caches.tr.mutationChain", E.sandbox);
    const next = bgEnv(async () => { throw Error("offline"); }, cfg, { backend: E.backend });
    const refine = (revision, text) => next.send({ action: "translateUnitStore", cacheKey: current.cacheKey,
        revision, expectedCount: 1, translations: [text] });
    assert.equal((await refine(old.revision, "Đã cũ.")).ok, false);
    assert.equal((await refine(undefined, "Thiếu mã.")).ok, false);
    const writes = await Promise.all([refine(current.revision, "Bản mới."), refine(current.revision, "Trùng.")]);
    assert.deepEqual(writes.map(w => w.ok), [true, false]);
    assert.equal((await next.send(REQ)).translations[0], "Bản mới.");
});

test("a slow primary cannot replace a later forced answer or undo a cache clear", async () => {
    for (const clear of [true, false]) {
        let start, resolveOld;
        const started = new Promise(resolve => { start = resolve; });
        const old = new Promise(resolve => { resolveOld = resolve; });
        let calls = 0;
        const E = bgEnv(async () => {
            if (calls++) return reply({ t: ["Bản mới."] });
            start();
            return old;
        }, { geminiApiKey: "fixture" });
        const pending = E.send(REQ);
        await started;
        if (clear) assert.equal((await E.send({ action: "cacheClear", which: "tr" })).ok, true);
        else await E.send({ ...REQ, noCache: true });
        resolveOld(reply({ t: ["Bản cũ."] }));
        assert.equal((await pending).ok, true);
        const latest = await E.send(REQ);
        assert.equal(latest.translations[0], "Bản mới.");
        assert.equal(!!latest.fromCache, !clear);
        assert.equal(calls, 2);
    }
});

test("a daily limit survives counter reset and worker restart, then rolls over at local midnight", async () => {
    const cfg = { budgetStrict: true, budgetDailyUsd: 1 };
    const E = bgEnv(async () => {}, cfg);
    await E.send({ action: "costStats" });
    E.sandbox.track({}, { trUsd: 0.7, ttsUsd: 0.3 });
    const result = await E.send({ action: "costReset" });
    assert.equal(result.day.trUsd, 0);
    assert.equal(result.budget.spentDay, 1);
    assert.equal(result.budget.allowed, false);
    const next = bgEnv(async () => {}, cfg, { local: { costLedger: result.day,
        costHistory: result.history, costHistoryTz: "local" } });
    assert.equal((await next.send({ action: "costStats" })).budget.allowed, false);
    vm.runInContext('localDay = () => "2099-01-02"', next.sandbox);
    assert.equal((await next.send({ action: "costStats" })).budget.allowed, true);
});

test("cache commands surface IndexedDB and local storage failures", async () => {
    for (const which of ["tr", "audio", "reviewed"]) {
        const E = bgEnv(async () => {}, {}, { local: { ytcache4_test: { luc: 1 } } });
        E.backend.clear = async () => { throw Error("offline"); };
        const { chrome } = E.sandbox;
        chrome.storage.local.remove = (keys, done) => {
            chrome.runtime.lastError = { message: "offline" };
            done();
            chrome.runtime.lastError = null;
        };
        assert.equal((await E.send({ action: "cacheClear", which })).ok, false);
        E.backend.listMeta = async () => { throw Error("offline"); };
        const stats = await E.send({ action: "cacheStats" });
        assert.equal(stats.partial, true);
        assert.equal(stats.tr, null);
        assert.equal(stats.audio, null);
        assert.equal(stats.videos.count, 1);
    }
});

test("a completed translation remains free while a previous cache mutation delays its write", async () => {
    let calls = 0, unblock;
    const E = bgEnv(async () => { calls++; return reply({ t: ["Đọc lại."] }); }, { geminiApiKey: "fixture" });
    const store = vm.runInContext("caches.tr", E.sandbox);
    const gate = new Promise(resolve => { unblock = resolve; });
    store.mutate(() => gate);
    try {
        const first = await E.send(REQ);
        const second = await E.send(REQ);
        assert.equal(second.fromCache, true);
        assert.equal(second.revision, first.revision);
        assert.equal(calls, 1);
    } finally { unblock(); }
    await store.mutationChain;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(vm.runInContext("pendingDrafts.size", E.sandbox), 0);
});

test("a failed conditional disk read retains the paid translation in RAM only", async () => {
    let requests = 0, writes = 0;
    const E = bgEnv(async () => { requests++; return reply({ t: ["Còn trong bộ nhớ."] }); }, { geminiApiKey: "fixture" });
    E.backend.get = async () => { throw Error("offline"); };
    E.backend.put = async () => { writes++; };
    await E.send(REQ);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await E.send(REQ)).fromCache, true);
    assert.equal(requests, 1);
    assert.equal(writes, 0);
});

test("a cheaper late reply corrects the original charge across reset and midnight", async () => {
    for (const reset of [false, true]) {
        const E = bgEnv(async () => {});
        const before = await E.send({ action: "costStats" });
        const usage = { in: 500, out: 100, thoughts: 0, cached: 0, estimated: true };
        const model = "gemini-2.5-flash-lite", meta = { videoKey: "lecture" };
        E.sandbox.trackText(meta, model, usage);
        if (reset) await E.send({ action: "costReset" });
        else vm.runInContext('localDay = () => "2099-01-02"', E.sandbox);
        E.sandbox.trackText(meta, model, { ...usage, in: 200, estimated: false }, usage);
        const stats = await E.send({ action: "costStats" });
        const paid = stats.history[before.today].trUsd;
        assert.ok(paid > 0);
        assert.equal(stats.videos.lecture.days[before.today], paid);
        assert.equal(stats.history[before.today].estCalls, 0);
        assert.equal(stats.day.estCalls, 0);
        assert.equal(stats.day.trUsd, 0);
        assert.equal(stats.session.trUsd, reset ? 0 : paid);
        assert.equal(stats.budget.spentDay, reset ? paid : 0);
    }
});

test("Standard pricing and tiny amounts preserve cache discounts and nonzero costs", () => {
    const C = require("../cost-policy.js");
    const model = "gemini-3.8-flash";
    assert.deepEqual(C.priceOf(model).price, { in: 1.50, cache: 0.15, out: 7.50 });
    assert.equal(C.estimateTextCost(model, 1000, 120, 400), 0.00186);
    assert.equal(C.estimateTextCost(model, 1000, 120, -1), 0.0024);
    assert.equal(C.estimateTextCost(model, NaN, -1), 0);
    const tiny = C.money(C.estimateTextCost("gemini-2.5-flash-lite", 1, 0, 1));
    assert.match(tiny.usd, /[1-9]/);
    assert.match(tiny.vnd, /[1-9]/);
    assert.equal(C.money(0).text, "0 đ (0 USD)");
});

const metered = { promptTokenCount: 1000, cachedContentTokenCount: 400, candidatesTokenCount: 100,
    thoughtsTokenCount: 20, totalTokenCount: 1120 };
test("missing Gemini counts are recovered once, including tool prompts and numeric strings", () => {
    const { sandbox: s } = bgEnv();
    for (const key of Object.keys(metered).filter(k => k !== "cachedContentTokenCount")) {
        const usageMetadata = { ...metered };
        delete usageMetadata[key];
        const u = s.usageOf({ usageMetadata }, 600, 30);
        assert.deepEqual([u.in, u.cached, u.out, u.thoughts, u.estimated], [1000, 400, 100, 20, false], key);
        assert.equal(s.usagePatch("gemini-3.1-flash-lite", u).trUsd, 0.00034);
    }
    const usageMetadata = { ...metered, toolUsePromptTokenCount: 60, totalTokenCount: 1180,
        candidatesTokenCount: "100", thoughtsTokenCount: "20" };
    const u = s.usageOf({ usageMetadata }, 100, 20);
    assert.deepEqual([u.in, u.out + u.thoughts, u.estimated], [1060, 120, false]);
    const zero = s.usageOf({ usageMetadata: { promptTokenCount: 0, totalTokenCount: 0 } }, 600, 30);
    assert.deepEqual([zero.in, zero.out, zero.estimated], [0, 0, false]);
});

test("unresolved or inconsistent counts stay estimated without training token ratios", () => {
    const { sandbox: s } = bgEnv();
    const ratios = () => vm.runInContext("JSON.stringify(tokenRatio)", s);
    const before = ratios();
    for (const usageMetadata of [{ promptTokenCount: 150 }, { ...metered, totalTokenCount: 2 },
        { ...metered, cachedContentTokenCount: -3 }, { ...metered, cachedContentTokenCount: 1111 },
        { ...metered, thoughtsTokenCount: Infinity }, { ...metered, candidatesTokenCount: -1 }]) {
        const u = s.usageOf({ usageMetadata }, 900, 200);
        assert.equal(u.estimated, true);
        assert.ok(u.cached >= 0 && u.cached <= u.in);
        assert.ok(Number.isFinite(s.usagePatch("gemini-3.1-flash-lite", u).trUsd));
    }
    assert.equal(ratios(), before);
    assert.equal(s.usageOf({}, 300, 0, 520).in, 620);
    assert.equal(s.usageOf({ usageMetadata: metered }, 300, 0, 520).in, 1000);
    assert.equal(s.usageOf({}, 300, 0, 0, 700).in, 700);
});

test("partial replies expose the same estimate as the ledger and preserve earlier charges", async () => {
    const day = "2026-11-15";
    const local = { costHistoryTz: "local", costHistory: { [day]: { trUsd: 0.00014625 } } };
    const E = bgEnv(async () => reply({ t: ["Kiểm tra bản dịch."] }), { geminiApiKey: "fixture" }, { local });
    const answer = await E.send(REQ);
    const stats = await E.send({ action: "costStats" });
    assert.ok(answer.usage.in > 0);
    assert.equal(stats.day.inTok, answer.usage.in);
    assert.equal(stats.day.estCalls, 1);
    assert.equal(stats.history[day].trUsd, 0.00014625);
});

test("late screen usage replaces its estimate only once, including image input", async () => {
    const E = bgEnv();
    const b = E.sandbox.textBilling({}, "gemini-3.1-flash-lite", 300, 0, 520, 120);
    b.onBilled(null);
    assert.equal((await E.send({ action: "costStats" })).day.inTok, 620);
    b.onLate({ usageMetadata: metered });
    b.onLate({ usageMetadata: metered });
    const { day } = await E.send({ action: "costStats" });
    assert.deepEqual([day.trCalls, day.inTok, day.outTok, day.estCalls, day.lateCalls], [1, 1000, 120, 0, 1]);
    assert.ok(Math.abs(day.trUsd - 0.00034) < 1e-12);
});
