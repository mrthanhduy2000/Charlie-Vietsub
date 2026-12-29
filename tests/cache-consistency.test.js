const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const C = require("../cst-cache");
const { bgEnv } = require("./bg-env");
const { pageEnv } = require("./progress-env");

function gate() {
    let open;
    const wait = new Promise(resolve => { open = resolve; });
    return { open, wait };
}
const noNetwork = () => { throw new Error("Unexpected request"); };
const audio = n => ({ wav: Uint8Array.of(n, 0), duration: 1, sampleRate: 24000 });
const progress = (vi, props) => ({ version: 1, scope: "default", source: "source", vi, luc: Date.now(), ...props });
const change = (page, name) => page.changeListeners.forEach(fn => fn({ [name]: { newValue: "reset" } }, "local"));

test("parallel misses share one read until a mutation retires its result", async () => {
    const db = C.memoryBackend(), store = new C.TieredCache(db, "tr");
    const done = gate();
    let calls = 0;
    const read = db.get;
    db.get = async (...args) => {
        calls++;
        const result = read(...args);
        await done.wait;
        return result;
    };
    const pending = Array.from({ length: 8 }, () => store.get("x"));
    assert.equal(calls, 1);
    done.open();
    assert.deepEqual(await Promise.all(pending), Array(8).fill(null));
    assert.equal(store.readers.size, 0);
    await store.get("x");
    assert.equal(calls, 2, "no negative entry blocks a retry");
});

test("a queued delete fences only its keys, and an overlapping clear fences both levels", async () => {
    for (const all of [false, true]) {
        const store = new C.TieredCache(C.memoryBackend(), "audio");
        await store.set("a", "old");
        await store.set("b", "control");
        const done = gate();
        store.mutate(() => done.wait);
        const first = store.remove(["a", "a"]);
        const second = all ? store.clear() : store.remove(["a"]);
        const newest = store.set("a", "new");
        try {
            assert.equal(await store.get("a"), null);
            assert.equal(await store.get("b"), all ? null : "control");
        } finally { done.open(); }
        assert.equal(await first, 1);
        await second;
        assert.equal(await newest, true);
        assert.equal(await store.get("a"), "new");
        assert.equal(store.deleting.size, 0);
        assert.equal(store.clearing, 0);
        await store.flushTouches();
    }
});

test("failed deletes release the fence and leave the last durable row readable", async () => {
    for (const all of [false, true]) {
        const db = C.memoryBackend(), store = new C.TieredCache(db, "tr");
        await store.set("x", "saved");
        db.clear = db.del = async () => { throw new Error("unavailable"); };
        await assert.rejects(all ? store.clear({ strict: true }) : store.remove(["x"], { strict: true }), /unavailable/);
        assert.equal(await store.get("x"), "saved");
        await store.flushTouches();
    }
});

test("eviction respects unflushed reads and a delayed touch cannot backdate a new row", async () => {
    let clock = 0;
    const db = C.memoryBackend(), store = new C.TieredCache(db, "tr", { maxBytes: 100, now: () => ++clock });
    for (const key of ["a", "b", "c"]) await store.set(key, new Uint8Array(30));
    await store.get("a");
    await store.set("d", new Uint8Array(30));
    await store.flushTouches();
    await db.touch("tr", "d", 1);
    assert.deepEqual((await db.listMeta("tr")).map(r => [r.k, r.t]), [["a", 4], ["d", 5]]);
    assert.equal((await store.info()).bytes, 60);
});

test("a delete while one audio row is slow retires only the deleted batch hit", async () => {
    const env = bgEnv(noNetwork);
    const store = vm.runInContext("caches.audio", env.sandbox);
    for (const key of ["a", "b", "bad"]) await store.set(key, key === "bad" ? { ...audio(3), duration: NaN } : audio(1));
    store.mem.delete("b");
    const read = env.backend.get, done = gate(), entered = gate();
    env.backend.get = async (...args) => { entered.open(); await done.wait; return read(...args); };
    const batch = env.send({ action: "audioCacheGet", keys: ["a", "a", "b", "bad"] });
    await entered.wait;
    const deletion = await env.send({ action: "audioCacheDelete", keys: ["a"] });
    done.open();
    assert.equal(deletion.removed, 1);
    assert.deepEqual(Object.keys((await batch).hits), ["b"]);
    assert.equal(vm.runInContext("activeAudioKeys.size", env.sandbox), 0);
    assert.ok(env.local[C.policy.audioResetKey]);
    assert.equal(env.local[C.policy.translationResetKey], undefined);
    await store.flushTouches();
});

test("only a fresh progress record in the same grouping mode can fill gaps", async () => {
    const key = "cstprogress1_test";
    for (const [props, inherited] of [
        [{}, "saved"],
        [{ luc: Date.now() - C.policy.progressAge - 1 }, ""],
        [{ perCueMode: true }, ""],
        [{ source: "different" }, ""]
    ]) {
        const local = { [key]: progress(["saved", ""], props) };
        const env = bgEnv(noNetwork, {}, { local });
        const result = await env.send({ action: "videoProgress", key, record: progress(["", "new"]) });
        assert.equal(result.ok, true);
        assert.deepEqual(local[key].vi, [inherited, "new"]);
    }
});

test("scope is explicit and a slow translation clear cannot erase a subsequent checkpoint", async () => {
    const key = "cstprogress1_test";
    const local = { [key]: progress(["before"]), ytcache4_x: {}, ctxterms_x: {}, cscacheIdx: [], preference: true };
    const env = bgEnv(noNetwork, {}, { local });
    for (const which of [undefined, "unknown"]) {
        assert.equal((await env.send({ action: "cacheClear", which })).ok, false);
        assert.deepEqual(local[key].vi, ["before"]);
    }
    const done = gate(), entered = gate(), clear = env.backend.clear;
    env.backend.clear = async s => { entered.open(); await done.wait; return clear(s); };
    const pending = env.send({ action: "cacheClear", which: "tr" });
    await entered.wait;
    const saved = await env.send({ action: "videoProgress", key, record: progress(["after"]) });
    done.open();
    assert.ok(saved.ok);
    assert.ok((await pending).ok);
    assert.deepEqual(local[key].vi, ["after"]);
    assert.ok(local.preference && local[C.policy.translationResetKey]);
    for (const k of ["ytcache4_x", "ctxterms_x", "cscacheIdx", C.policy.audioResetKey]) assert.equal(local[k], undefined);
});

test("cross-tab reset retires delayed reads, saves and queued progress without persisting page generations", async () => {
    const page = pageEnv({ youtube: true, files: ["cst-cache.js", "context-engine.js"] });
    await new Promise(resolve => setImmediate(resolve));
    const session = await page.run('createContextSession({}, "test")');
    page.sandbox.session = session;
    page.run('ytStoredVideos.add("video"); yt.viCues = [{start:0,end:1,lines:["test"]}];');
    const read = page.sandbox.chrome.storage.local.get;
    const done = gate();
    page.sandbox.chrome.storage.local.get = async key => {
        await done.wait;
        return { ...await read(key), ytcache4_video: { cues: [], vi: [] }, cstprogress1_test: progress(["old"]) };
    };
    const work = page.run(`[
        ytDocCache("video"), readProgressRecord("cstprogress1_test", "default"),
        csWriteSaved("cscache1_x", [{text:"source"}], ["translation"]),
        queueVideoProgress({key:"cstprogress1_test", remove:true}), ytGhiCache("video")
    ]`);
    change(page, C.policy.translationResetKey);
    done.open();
    const results = await Promise.all(work);
    assert.deepEqual(results.slice(0, 4), [null, null, false, false]);
    assert.equal(page.run('ytStoredVideos.size'), 0);
    assert.equal(page.run("currentTranslationCache(session)"), false);
    assert.equal(page.store.ytcache4_video, undefined);
    assert.equal(page.store.cscache1_x, undefined);
    assert.ok(await page.run('csWriteSaved("cscache1_x", [{text:"source"}], ["new"])'));
    assert.equal(Object.hasOwn(page.store.cscache1_x, "cacheRevision"), false);
});

test("course index trimming cannot remove unrelated settings, expired terms are ignored on import", async () => {
    const index = [["preference", 0], ...Array.from({ length: C.policy.courseEntries }, (_, i) => ["cscache1_" + i, i])];
    const page = pageEnv({ files: ["cst-cache.js"], local: { preference: true, cscacheIdx: index } });
    assert.ok(await page.run('csWriteSaved("cscache1_x", [{text:"source"}], ["new"])'));
    assert.equal(page.store.preference, true);
    assert.equal(page.store.cscacheIdx.length, C.policy.courseEntries);
    assert.equal(page.run('termsListUsable("ctxterms_course", {luc:Date.now()-CST_CACHE.policy.termsAge-1})'), false);
    assert.equal(page.run('termsListUsable("ctxterms_course", {luc:Date.now()})'), true);
});

test("page audio cache ignores old replies and old synthesis after a cross-tab reset", async () => {
    let reply;
    const page = pageEnv({ files: ["cst-cache.js", "dub-audio.js", "dubbing.js"],
        sendMessage: (m, cb) => m.action === "audioCacheGet" ? (reply = cb) : cb({ ok: true }) });
    const { sandbox } = page;
    sandbox.atob = atob;
    sandbox.CST_DUB_ENGINE = {
        createWebSpeechProvider: () => ({ init: () => false }),
        createVieneuProvider: () => ({ init: () => true, label: "local" }),
        DubEngine: class {
            constructor(deps) { this.d = deps; }
            start() {}
            stop() {}
        }
    };
    assert.ok(await sandbox.CST_DUB.start({ video: { duration: 1 }, getGroups: () => [] }));
    const cache = sandbox.CST_DUB.dub.engine.d.audioCache;
    const revision = cache.revision;
    cache.put("a", audio(1));
    const batch = cache.get(["a", "b"]);
    change(page, C.policy.audioResetKey);
    reply({ ok: true, hits: { b: { ...audio(2), wav: "AgA=" } } });
    assert.deepEqual(Object.keys(await batch), []);
    cache.put("a", audio(3), revision);
    const check = cache.get(["a", "b"]);
    reply({ ok: true, hits: {} });
    assert.deepEqual(Object.keys(await check), []);
    const delayed = cache.get(["b"]);
    cache.put("b", audio(4));
    reply({ ok: true, hits: { b: { ...audio(2), wav: "AgA=" } } });
    assert.equal((await delayed).b.wav[0], 4);
    sandbox.CST_DUB.stop();
});
