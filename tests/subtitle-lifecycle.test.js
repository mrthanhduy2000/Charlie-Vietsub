const test = require("node:test");
const assert = require("node:assert/strict");
const { pageEnv } = require("./progress-env");
const { bgEnv } = require("./bg-env");
const tick = () => new Promise(resolve => setImmediate(resolve));
const files = ["lang-detect.js", "context-engine.js", "vi-quality.js", "cost-policy.js"];
const copy = value => JSON.parse(JSON.stringify(value));
const reply = t => ({ ok: true, status: 200, json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ t }) }] } }]
}) });
const bad = "Nó là quan trọng để chuẩn hóa các đầu vào.";
const good = "Điều quan trọng là phải chuẩn hóa dữ liệu đầu vào.";

async function replay(units, answers) {
    const sent = [];
    let calls = 0;
    const worker = bgEnv(async () => reply(answers[calls++]), { geminiApiKey: "test-key", costMigration113: true, costMode: "balanced" });
    const E = pageEnv({ files, sendMessage(m, cb) { sent.push(m); worker.send(m).then(cb); } });
    await tick();
    E.sandbox.input = units;
    const translate = () => E.run(`(async () => {
        const session = new CST_CONTEXT.ContextSession({});
        session.setUnits(input);
        return translateWindow(session, input.map((_, i) => i), { realtime: false });
    })()`);
    const first = await translate();
    await tick();
    const second = await translate();
    return { first, second, sent, calls };
}

test("a rejected correction never replaces an accepted answer on a cache hit", async () => {
    const r = await replay(["It is important to normalize the inputs."], [[bad], ["Hello."]]);
    assert.equal(r.first.translations[0], bad);
    assert.equal(r.second.fromCache, true);
    assert.equal(r.second.translations[0], bad);
    assert.equal(r.calls, 2);
});

test("a refined mixed window caches just speech and keeps the original timing positions on replay", async () => {
    const r = await replay(["[Music]", "It is important to normalize the inputs."], [[bad], ["[Âm nhạc]", good]]);
    assert.deepEqual(copy(r.first.translations), ["[Âm nhạc]", good]);
    assert.equal(r.second.fromCache, true);
    assert.deepEqual(copy(r.second.translations), copy(r.first.translations));
    assert.equal(r.calls, 2);
    const store = r.sent.find(m => m.action === "translateUnitStore");
    assert.deepEqual(copy(store.translations), [good]);
    assert.equal(store.expectedCount, 1);
    assert.ok(store.revision);
    assert.deepEqual(copy(r.sent.find(m => m.action === "translateUnit").context.segmentDomains.map(d => d.item)), [1]);
});

async function youtube() {
    const E = pageEnv({ youtube: true, timers: true, files });
    await tick();
    E.run(`yt.videoEl = { currentTime: 0, addEventListener() {}, removeEventListener() {} };
        yt.session = {}; yt.active = true;
        yt.groups = [0,1].map(i => ({ start: i * 80, end: i * 80 + 3, translated: false,
            text: "Sentence " + i + ".", srcCues: [{start:i * 80, end:i * 80 + 3, text: "Sentence " + i + "."}], cueIndexes: [i] }));`);
    return E;
}

test("a pending YouTube worker cannot re-enable an empty player after stop", async () => {
    const E = await youtube();
    E.run(`yt.groups[0].translated = true; yt.groups[0].viText = "Câu đầu.";
        translateWindow = () => new Promise(resolve => { globalThis.release = resolve; });
        ytDatTrangThaiNut = value => { globalThis.button = value; };`);
    const pending = E.run("ytChayTienTrinhPrefetch(yt.groups)");
    await tick();
    assert.equal(E.run("yt.inFlightGroups.size"), 1);
    E.run("ytTatDich()");
    E.sandbox.release({ translations: ["Câu sau."], engine: "gemini" });
    await pending;
    assert.equal(E.run("yt.active"), false);
    assert.equal(E.sandbox.button, "idle");
    assert.equal(E.run("yt.groups.length"), 0);
});

test("complete speech recovers an old untranslated cue after the video has moved on", async () => {
    const E = await youtube();
    E.run(`yt.videoEl.currentTime = 80; yt.groups[1].translated = true; yt.groups[1].viText = "Câu sau.";
        window.CST_DUB = {dub:{enabled:true, engine:{d:{video:yt.videoEl}, keepsSpeech:()=>true, entryAt:0}}};
        translateWindow = async (s, idxs) => ({translations: idxs.map(i => "Dòng " + i), engine:"gemini"});`);
    const pending = E.run("ytChayTienTrinhPrefetch(yt.groups)");
    await tick();
    E.run("yt.huyDich = true");
    await pending;
    assert.equal(E.run("yt.groups[0].viText"), "Dòng 0");
});

test("a seek past missing speech does not pay to translate skipped windows", async () => {
    const E = await youtube();
    E.run(`yt.videoEl.currentTime = 80; yt.groups[1].translated = true; yt.groups[1].viText = "Câu sau.";
        window.CST_DUB = {dub:{enabled:true, engine:{d:{video:yt.videoEl}, keepsSpeech:()=>true, entryAt:80}}};
        translateWindow = async () => { globalThis.requested = true; return {translations:["Dòng."],engine:"gemini"}; };`);
    const pending = E.run("ytChayTienTrinhPrefetch(yt.groups)");
    await tick();
    E.run("yt.huyDich = true");
    await pending;
    assert.equal(E.sandbox.requested, undefined);
});

test("a stale player response never opens the previous video's cache for a manual start", async () => {
    const E = await youtube();
    E.run(`yt.active = false; ytHoiDanhSachPhuDe = async () => ({videoId:"previous",tracks:[{languageCode:"en",kind:"asr",baseUrl:"old"}]});
        ytDocCache = async () => { globalThis.readPrevious = true; return null; };`);
    assert.equal(await E.run("ytBatDauDich()"), false);
    assert.equal(E.sandbox.readPrevious, undefined);
    assert.equal(E.run("yt.busy"), false);
});

test("a YouTube visit through the home page can automatically translate the same video again", async () => {
    const E = await youtube();
    E.run(`yt.active = false; ytSettings.autoTranslate = true; globalThis.visits = [];
        ytTuDongDichSau = async id => visits.push(id);`);
    const nav = E.intervals.find(fn => fn.name === "kiemTra");
    await E.run("ytTuDongDich()");
    E.sandbox.location.href = "https://www.youtube.com/";
    nav();
    E.sandbox.location.href = "https://www.youtube.com/watch?v=abc";
    nav();
    await E.run("ytTuDongDich()");
    assert.deepEqual(copy(E.sandbox.visits), ["abc", "abc"]);
});

async function lecture(options = {}) {
    const track = {
        mode: "showing",
        cues: [{ startTime: 0, endTime: 3, text: "Welcome to the class.", line: "auto", lineAlign: "center", snapToLines: false }],
        addCue(c) { this.cues.push(c); },
        removeCue(c) { this.cues.splice(this.cues.indexOf(c), 1); }
    };
    const original = copy(track.cues);
    const sent = [], notices = [];
    const E = pageEnv({
        files, timers: true, location: { href: "https://www.coursera.org/learn/free/lecture/1", hostname: "www.coursera.org", pathname: "/learn/free/lecture/1" },
        sync: { dubEnabled: false, costMode: "economy" },
        tracks: () => [{ srclang: "en", label: "English", kind: "subtitles", track }],
        sendMessage: (msg, cb) => {
            if (msg.action !== "translateUnit") return cb?.({ ok: true });
            sent.push(msg);
            if (options.reply) return options.reply(msg, cb);
            cb({ ok: true, engine: "gemini", translations: ["Chào mừng bạn đến lớp."] });
        }
    });
    await tick();
    E.sandbox.notices = notices;
    E.run("cstToast = message => notices.push(message)");
    const message = request => new Promise(resolve => {
        for (const listener of E.msgListeners) listener(request, {}, resolve);
    });
    return { E, track, sent, notices, message, original };
}

test("a late popup stop cannot start translation on an inactive page", async () => {
    const { E, sent, message } = await lecture();
    const stop = { method: "phimTat", command: "bat-tat-phu-de", onlyOff: true };
    assert.deepEqual(copy(await message(stop)), { ok: true, on: false });
    assert.equal(sent.length, 0);
    await message({ method: "phimTat", command: stop.command });
    assert.equal(E.run("state.active"), true);
    assert.deepEqual(copy(await message(stop)), { ok: true, on: false });
    assert.equal(E.run("state.active"), false);
    const Y = await youtube();
    Y.run("yt.active = false; ytBatDauDich = async () => { globalThis.started = true; };");
    const reply = await new Promise(resolve => Y.msgListeners.forEach(listener => listener(stop, {}, resolve)));
    assert.deepEqual(copy(reply), { ok: true, on: false });
    assert.equal(Y.sandbox.started, undefined);
});

test("when every translation fails the popup sees failure, with original text and one actionable notice", async () => {
    const { E, track, sent, notices, message, original } = await lecture({ reply: (_, cb) => cb({ ok: false, error: "offline" }) });
    const r = await message({ method: "translate" });
    assert.equal(r.status, "failed");
    assert.equal(E.run("state.active"), false);
    assert.equal(E.run("cs.viCues.length"), 0);
    assert.equal(sent.length, 1);
    assert.equal(notices.length, 1);
    assert.match(notices[0], /kết nối/);
    assert.deepEqual(copy(track.cues), original);
});

test("a popup waits for an actual cue and reports busy on a concurrent click", async () => {
    let reply;
    const { message } = await lecture({ reply: (_, cb) => { reply = cb; } });
    let answered = false;
    const first = message({ method: "translate" }).then(r => { answered = true; return r; });
    await tick();
    assert.equal(answered, false);
    assert.equal((await message({ method: "translate" })).status, "busy");
    reply({ ok: true, engine: "gemini", translations: ["Chào mừng bạn đến lớp."] });
    assert.equal((await first).status, "success");
});

test("explicit retranslation bypasses all translation caches and starts from the original source", async () => {
    const { E, sent, message } = await lecture();
    assert.equal(await E.run("enableTranslation()"), true);
    await tick();
    assert.equal((await message({ method: "translate" })).status, "success");
    assert.equal(sent.length, 1);
    assert.equal((await message({ method: "translate", retranslate: true })).status, "success");
    assert.equal(sent.length, 2);
    assert.equal(sent[1].noCache, true);
    assert.equal(sent[1].sourceLang, "en");
    assert.deepEqual(copy(sent[1].source), ["Welcome to the class."]);
});

test("native captions update on dual mode switches, survive anchors and restore cleanly before navigation", async () => {
    const { E, track, original } = await lecture();
    assert.equal(await E.run("enableTranslation()"), true);
    const dual = on => E.changeListeners.forEach(f => f({ dualMode: { newValue: on } }, "sync"));
    dual(true);
    assert.equal(track.cues.length, 2);
    assert.ok(track.cues.some(c => c.text.includes("Welcome to the class.")));
    dual(false);
    assert.equal(track.cues.length, 1);
    assert.match(track.cues[0].text, /Chào mừng/);
    dual(true);
    const nav = E.intervals.find(fn => fn.name === "checkUrl");
    E.sandbox.location.href += "#notes";
    nav();
    assert.equal(E.run("state.active"), true);
    E.sandbox.location.href = "https://www.coursera.org/learn/free/lecture/2";
    nav();
    assert.equal(E.run("state.active"), false);
    assert.deepEqual(copy(track.cues), original);
    assert.equal(track.mode, "showing");
});

test("a personal term change invalidates both kinds of completed video but not a default legacy copy", async () => {
    const { E, sent } = await lecture();
    await E.run("enableTranslation()");
    await tick();
    E.run("disableTranslation(); state.glossaryFp = 'modified'; state.customGlossary = true;");
    await E.run("enableTranslation()");
    assert.equal(sent.length, 2);
    assert.equal(sent[1].customGlossary, true);
    const Y = await youtube();
    Y.run("ytStoredVideos.add('abc'); yt.viCues = [{start:0,end:2,lines:['Xin chào.']}]; yt.groups = [];");
    await Y.run("ytGhiCache('abc')");
    assert.ok(await Y.run("ytDocCache('abc')"));
    Y.run("state.glossaryFp = 'modified'; state.customGlossary = true;");
    assert.equal(await Y.run("ytDocCache('abc')"), null);
    delete Y.store.ytcache4_abc.glossaryFp;
    assert.equal(await Y.run("ytDocCache('abc')"), null);
    Y.run("state.customGlossary = false");
    assert.ok(await Y.run("ytDocCache('abc')"));
});

test("secondary translation providers stay provisional and expose their real name", async () => {
    const E = await youtube();
    assert.equal(E.run('csWeakAnswer({engine:"mymemory_fallback",translations:["Xin chào"]},[0],yt.groups)'), true);
    E.run('ytGanBanDich(yt.groups,[0],["Xin chào"],"mymemory_fallback",[0])');
    assert.equal(E.run("yt.groups[0].fallback"), true);
    assert.equal(E.run('translationProviderLabel({engine:"mymemory_fallback"})'), "MyMemory");
    assert.equal(E.run('translationProviderLabel({providers:["google","mymemory"]})'), "Google Translate và MyMemory");
});

test("a cancelled caption request cannot release the next request on the same URL", async () => {
    const E = await youtube();
    E.run(`yt.active = false; globalThis.pending = [];
        ytHoiDanhSachPhuDe = () => new Promise(resolve => pending.push(resolve));`);
    const oldRun = E.run("ytBatDauDich()");
    E.run("ytTatDich()");
    const nextRun = E.run("ytBatDauDich()");
    assert.equal(E.sandbox.pending.length, 2);
    E.sandbox.pending[0]({ videoId: "abc", tracks: [] });
    assert.equal(await oldRun, false);
    assert.equal(E.run("yt.busy"), true);
    E.sandbox.pending[1]({ videoId: "abc", tracks: [] });
    assert.equal(await nextRun, false);
    assert.equal(E.run("yt.busy"), false);
});

test("transcript study terms require both sides in the same current group and expose no unrelated channel evidence", async () => {
    for (const site of ["youtube", "coursera"]) {
        const E = site === "youtube" ? await youtube() : (await lecture()).E;
        E.run(`const currentGroups = [
            { srcCues:[{text:"A neural network uses weights."}], viText:"Mạng nơ-ron dùng trọng số." },
            { srcCues:[{text:"Don't confuse the network with a phone."}], viText:"Không nhầm với điện thoại." }
        ];
        const meta = {scope:"ai",provenance:"source-translation-pair", evidence:["old conversation"]};
        const currentSession = { exportTerms: () => [
            ["neural network", "mạng nơ-ron", 2, meta],
            ["weights", "trọng số", 1, meta],
            ["phone", "trọng số", 3, meta],
            ["work", "mạng", 3, meta],
            ["unrelated private term", "điện thoại", 2, meta]
        ] };
        state.glossaryEnabled = false;
        ${site === "youtube" ? "yt.groups = currentGroups; yt.session = currentSession;" : "state.active=true; state.dubGroups = currentGroups; state.contextSession = currentSession;"}
        globalThis.adapter = ${site === "youtube" ? "ytTranscriptAdapter()" : "csTranscriptAdapter()"};`);
        assert.ok(E.run("adapter.termsSession()"));
        assert.deepEqual(copy(E.run("adapter.terms()")), [
            {en:"neural network", vi:"mạng nơ-ron", agreed:true},
            {en:"weights", vi:"trọng số", agreed:false}
        ]);
        E.run("disableTranslation()");
        assert.equal(E.run("adapter.termsSession()"), null);
        assert.deepEqual(copy(E.run("adapter.terms()")), []);
    }
});

test("a cached transcript can show a matching local glossary pair without another provider call", async () => {
    const E = await youtube();
    E.run(`yt.session = null;
        yt.dubGroups = [{srcCues:[{ text: "Use a custom term." }], viText: "Dùng thuật ngữ riêng."}];
        state.glossaryEnabled = true; state.glossaryTranslateAs = new Map([["custom term", "thuật ngữ riêng"]]);
        state.reLoose = /custom term/gi;`);
    assert.deepEqual(copy(E.run("ytTranscriptAdapter().terms()")), [{en:"custom term", vi:"thuật ngữ riêng", agreed:false}]);
});

test("legacy checkpoints retry only material conflicts and preserve genuine sound cues", async () => {
    const { E } = await lecture();
    E.sandbox.units = ["[Music]", "Open the dashboard.", "We earned 20%.", "Save your work."].map((text, i) =>
        ({ start: i, end: i + 1, text }));
    const vi = ["[Âm nhạc]", "[Âm nhạc]", "Chúng ta kiếm được 10%.", "Lưu công việc."];
    E.store.legacy = { version: 1, scope: "", source: E.run("progressSource(units)"), luc: Date.now(), vi };
    const rows = await E.run("readVideoProgress('legacy',units,'')");
    assert.deepEqual(copy(rows), [vi[0], "", "", vi[3]]);
    assert.equal(E.store.legacy.vi[1], "[Âm nhạc]");
    E.store.legacy.aligned = true;
    assert.deepEqual(copy(await E.run("readVideoProgress('legacy',units,'')")), vi);
});

test("a legacy Coursera copy keeps valid groups and requests only speech formerly replaced by a note", async () => {
    const { E, track, sent } = await lecture();
    track.cues.push({ startTime: 6, endTime: 9, text: "Check your homework." });
    E.sandbox.source = track.cues;
    const key = E.run("csSaveKey()");
    const fp = E.run("csFingerprint(groupCuesIntoSentences(source, false))");
    E.store[key] = { fp, vi: ["[Âm nhạc]", "Kiểm tra bài tập."] };
    assert.equal(await E.run("enableTranslation()"), true);
    await tick();
    assert.deepEqual(copy(sent.map(m => m.source)), [["Welcome to the class."]]);
    assert.deepEqual(copy(E.store[key].vi), ["Chào mừng bạn đến lớp.", "Kiểm tra bài tập."]);
    assert.equal(E.store[key].aligned, true);
});

test("repairing a truncated legacy lecture retries only the fragment and then replays the complete copy for free", async () => {
    const full = "Khi mở ứng dụng lần đầu, bạn nên đăng nhập và kiểm tra danh sách khóa học.";
    const { E, track, sent } = await lecture({ reply: (_, cb) => cb({ ok: true, engine: "gemini", translations: [full] }) });
    const source = "When you first open the application, you should sign in and check the list of courses.";
    track.cues[0].text = source;
    track.cues.push({ startTime: 6, endTime: 9, text: "Check your homework." });
    E.sandbox.source = track.cues;
    const key = E.run("csSaveKey()");
    const fp = E.run("csFingerprint(groupCuesIntoSentences(source, false))");
    E.store[key] = { fp, vi: ["Trước khi bạn mở ứng dụng", "Kiểm tra bài tập."] };
    assert.equal(await E.run("enableTranslation()"), true);
    await tick();
    assert.deepEqual(copy(E.store[key].vi), [full, "Kiểm tra bài tập."]);
    assert.equal(E.store[key].aligned, true);
    E.run("disableTranslation()");
    assert.equal(await E.run("enableTranslation()"), true);
    await tick();
    assert.deepEqual(copy(sent.map(m => m.source)), [[source]]);
});

test("recovering a YouTube legacy copy preserves sentence boundaries, voice timing and unaffected translations", async () => {
    const E = await youtube();
    const cues = [[0, 3, "We earned 20%."], [3, 5, ">> Save"], [5, 7, "your work."]];
    const vi = [[0, 3, "Chúng ta kiếm được 10%."], [3, 7, "Lưu công việc."]];
    E.store.ytcache4_abc = { cues, vi, g: [
        [0, 3, vi[0][2], [cues[0]], [vi[0]]],
        [3, 7, vi[1][2], [[...cues[1], [[3.1, "Save"]]], cues[2]], [vi[1]], 1]
    ] };
    E.run(`yt.active = false;
        ytHoiDanhSachPhuDe = async () => ({videoId:"abc",tracks:[{languageCode:"en",kind:"asr",baseUrl:"unused"}]});
        ytTaiBanChepLoi = async () => { throw new Error("Unexpected track download"); };
        ytKichHoatHienThi = () => { yt.active = true; };
        ytChayTienTrinhPrefetch = () => {};
        globalThis.requested = [];
        translateWindow = async (session, idxs) => {
            requested.push(...idxs);
            return {translations:["Chúng ta kiếm được 20%."],engine:"gemini"};
        };`);
    assert.equal(await E.run("ytBatDauDich()"), true);
    await tick();
    assert.deepEqual(copy(E.sandbox.requested), [0]);
    assert.deepEqual(copy(E.run("yt.groups.map(g => g.viText)")), ["Chúng ta kiếm được 20%.", vi[1][2]]);
    assert.deepEqual(copy(E.run("yt.groups[1].cueIndexes")), [1, 2]);
    assert.equal(E.run("yt.groups[1].midLine"), true);
    assert.equal(E.run("yt.groups[1].srcCues[0].words[0].t"), 3.1);
    assert.equal(E.store.ytcache4_abc.aligned, true);
});

test("a late whole-lecture result cannot overwrite a restarted copy for the same source and settings", async () => {
    const { E } = await lecture();
    E.run('globalThis.units = [{start:0,end:2,text:"Welcome."}]');
    const save = (text, restart, start) => E.run(`csWriteSaved(csSaveKey(),units,["${text}"],${restart},${start})`);
    assert.equal(await save("Mới", 200, 200), true);
    assert.equal(await save("Cũ", 0, 100), false);
    assert.equal(await save("Cũ", 150, 300), false, "a resumed old generation is still old");
    assert.deepEqual(copy(E.store[E.run("csSaveKey()")].vi), ["Mới"]);
    E.run('units[0].text = "A different source."');
    assert.equal(await save("Khác", 100, 100), true);
    E.run('state.perCueMode = !state.perCueMode');
    assert.equal(await save("Mỗi dòng", 50, 50), true);
    assert.equal(E.run("newerRestart({restartedAt:200},{startedAt:100,luc:300})"), true);
    assert.equal(E.run("newerRestart({restartedAt:200},{luc:300})"), false);
});

test("a stale YouTube refinement preserves the new complete copy and a later checkpoint", async () => {
    const E = await youtube();
    E.run(`ytStoredVideos.add("abc"); yt.groups = [];
        yt.cues = [{start:0,end:2,text:"Welcome."}];
        yt.viCues = [{start:0,end:2,lines:["Mới"]}];
        yt.session = {startedAt:200,restartedAt:200};`);
    await E.run("ytGhiCache('abc')");
    await E.run("videoProgressQueue");
    E.store.cstprogress1_yt_abc = { restartedAt: 300 };
    E.run('yt.session = {startedAt:100}; yt.viCues[0].lines = ["Cũ"]');
    await E.run("ytGhiCache('abc')");
    await E.run("videoProgressQueue");
    assert.equal(E.store.ytcache4_abc.vi[0][2], "Mới");
    assert.equal(E.store.cstprogress1_yt_abc.restartedAt, 300);
    E.run('yt.cues[0].text = "Changed."; yt.session.restartedAt = 100');
    await E.run("ytGhiCache('abc')");
    assert.equal(E.store.ytcache4_abc.cues[0][2], "Changed.");
    E.run('state.glossaryFp = "custom"; yt.session.restartedAt = 50');
    await E.run("ytGhiCache('abc')");
    assert.equal(E.store.ytcache4_abc.glossaryFp, "custom");
});

test("a partial Coursera restart supersedes the old copy without reusing its cache for missing groups", async () => {
    const { E, track, sent } = await lecture();
    track.cues.push({ startTime: 6, endTime: 9, text: "Check your homework." });
    E.sandbox.source = track.cues;
    E.run("globalThis.units = groupCuesIntoSentences(source,false)");
    const key = E.run("csSaveKey()");
    E.store[key] = { luc: Date.now() - 2000, fp: E.run("csFingerprint(units)"), vi: ["Cũ một.", "Cũ hai."] };
    const restartedAt = Date.now() - 1000;
    E.store["cstprogress1_" + key] = { version: 1, scope: E.run("state.glossaryFp || ''"),
        source: E.run("progressSource(units)"), restartedAt, luc: Date.now(), vi: ["", "Kiểm tra bài tập."] };
    assert.equal(await E.run("enableTranslation()"), true);
    await tick();
    assert.deepEqual(copy(sent.map(m => m.source)), [["Welcome to the class."]]);
    assert.equal(sent[0].noCache, true);
    assert.deepEqual(copy(E.store[key].vi), ["Chào mừng bạn đến lớp.", "Kiểm tra bài tập."]);
    assert.equal(E.store[key].restartedAt, restartedAt);
});

test("a failed forced translation leaves the last complete copy usable", async () => {
    const { E, sent } = await lecture({ reply: (_, cb) => cb({ ok: false, error: "offline" }) });
    const key = E.run("csSaveKey()");
    E.store[key] = { fp: E.run("csFingerprint([{start:0,text:'Welcome to the class.'}])"), vi: ["Đã lưu."] };
    assert.equal(await E.run("enableTranslation({retranslate:true})"), false);
    assert.equal(await E.run("enableTranslation()"), true);
    assert.equal(sent.length, 1);
    assert.equal(E.run("state.dubGroups[0].viText"), "Đã lưu.");
});

for (const legacy of [false, true]) test(legacy
    ? "resuming YouTube cannot put an invalid legacy checkpoint row back after validation"
    : "a fresh YouTube restart keeps good new rows, drops older progress, and resumes without paying for completed groups", async () => {
    const E = await youtube();
    const cues = [[0, 3, "Welcome to the class."], [6, 9, "Check your homework."]];
    const vi = [[0, 3, "Cũ một."], [6, 9, "Cũ hai."]];
    E.store.ytcache4_abc = { luc: Date.now() - 2000, cues, vi, g: cues.map((c,i) => [c[0], c[1], vi[i][2], [c], [vi[i]]]) };
    E.sandbox.source = cues;
    E.run(`yt.active = false;
        const track = {languageCode:"en",kind:"asr",baseUrl:"unused"};
        yt.srcTrack = ytMaTrack(track);
        yt.currentVideoId = "abc";
        yt.cues = source.map(readCachedSourceCue);
        yt.groups = yt.cues.map((c,i) => makeGroup(yt.cues,[i]));
        ytHoiDanhSachPhuDe = async () => ({videoId:"abc",tracks:[track]});
        ytTaiBanChepLoi = async () => { throw new Error("Unexpected track download"); };
        ytKichHoatHienThi = () => { yt.active = true; };
        ytChayTienTrinhPrefetch = () => {};
        globalThis.requested = [];
        translateWindow = async (session, idxs) => {
            requested.push([session.noCache, ...idxs]);
            return {translations:["Mới một."],engine:"gemini"};
        };`);
    await E.run('saveVideoProgress(ytProgressKey(),yt.groups,["Cũ một.",""],ytProgressScope())');
    E.run('yt.session.restartedAt = Date.now() - 1000;');
    await E.run("ytSaveProgress()");
    assert.deepEqual(copy(E.store.cstprogress1_yt_abc.vi), ["Cũ một.", ""]);
    E.run('yt.groups[1].translated=true; yt.groups[1].viText="Mới hai.";');
    await E.run("ytSaveProgress()");
    assert.deepEqual(copy(E.store.cstprogress1_yt_abc.vi), ["", "Mới hai."]);
    if (legacy) {
        delete E.store.cstprogress1_yt_abc.aligned;
        E.store.cstprogress1_yt_abc.vi[0] = "[Âm nhạc]";
    }
    assert.equal(await E.run("ytBatDauDich()"), true);
    await tick();
    await E.run("videoProgressQueue");
    assert.deepEqual(copy(E.sandbox.requested), [[true, 0]]);
    assert.deepEqual(copy(E.run("yt.groups.map(g => g.viText)")), ["Mới một.", "Mới hai."]);
    assert.equal(E.store.cstprogress1_yt_abc, undefined);
});

test("a stopped request cannot buy a refinement when the original translation arrives late", async () => {
    let finish;
    const { E, sent } = await lecture({ reply: (_, cb) => { finish = cb; } });
    E.run('refinePlan = () => ({tier:"cheap"})');
    const pending = E.run("enableTranslation()");
    await tick();
    E.run("disableTranslation()");
    finish({ ok: true, engine: "gemini", translations: [bad] });
    await tick();
    assert.equal(sent.length, 1);
    assert.equal(await pending, false);
    assert.equal(E.run("state.active"), false);
});
