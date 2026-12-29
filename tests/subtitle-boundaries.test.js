const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../vi-quality");
const { pageEnv } = require("./progress-env");

test("recognised loanwords and name particles leave neighbouring untranslated clauses detectable", () => {
    assert.deepEqual(Q.englishLeftovers("Xem anime, uống matcha và americano, ăn couscous ở izakaya."), []);
    assert.deepEqual(Q.englishLeftovers("Từ Campo dei Fiori tới Santa Maria del Fiore, gặp Van der Meer."), []);
    assert.deepEqual(Q.englishLeftovers("Họ đến Campo dei Fiori và save the draft"), ["save", "the", "draft"]);
    assert.deepEqual(Q.englishLeftovers("a delivery van arrived"), ["delivery", "van", "arrived"]);
    assert.ok(Q.assess("Save the draft after lunch.", "Hãy save the draft sau bữa trưa.").needsRefine);
    assert.ok(Q.assess("Today I went outside.", "Hôm nay tôi đi một một vòng.").needsRefine);
});

test("literal movement with a purpose does not trigger an English future-tense warning", () => {
    const flagged = (src, vi) => Q.assess(src, vi).issues.some(i => i.type === "calque");
    assert.equal(flagged("We walk to catch the bus.", "Chúng ta đang đi để kịp xe buýt."), false);
    assert.equal(flagged("We are going to solve this.", "Chúng ta đang đi để giải bài này."), true);
    assert.equal(flagged("We're gonna train a model.", "Chúng ta sẽ đi để huấn luyện mô hình."), true);
});

async function overlayPage() {
    const E = pageEnv({ youtube: true });
    await new Promise(resolve => setImmediate(resolve));
    E.run(`globalThis.frames = []; globalThis.slow = []; globalThis.events = {};
        globalThis.cancelled = []; globalThis.draws = 0; globalThis.urgent = 0;
        globalThis.video = {
            currentTime: 1, paused: true,
            requestVideoFrameCallback(cb) { return frames.push(cb) - 1; },
            cancelVideoFrameCallback(id) { cancelled.push(["video", id]); },
            addEventListener(k, cb) { events[k] = cb; }, removeEventListener() {}
        };
        requestAnimationFrame = cb => frames.push(cb) - 1;
        cancelAnimationFrame = id => cancelled.push(["animation", id]);
        setTimeout = cb => slow.push(cb) - 1;
        clearTimeout = id => cancelled.push(["timer", id]);
        yt.active = true; yt.videoEl = video; yt.overlay = {};
        yt.cues = [{start:0,end:3,text:"Source."}];
        yt.viCues = [{start:0,end:3,text:"Bản dịch."}];
        ytVePhuDe = () => draws++;
        ytDichKhanCap = () => urgent++;
        csOverlay = () => {}; csRender = () => draws++;`);
    return E;
}

test("stopped YouTube frames, timers and seek callbacks cannot revive on a reused video", async () => {
    const E = await overlayPage();
    E.run("ytBatDauDongBo(); const oldSeek = events.seeked; ytDungDongBo(); ytBatDauDongBo()");
    assert.equal(E.run("JSON.stringify(cancelled)"), JSON.stringify([["timer", 0], ["video", 0]]));
    E.run("frames[0](); slow[0](); oldSeek()");
    assert.equal(E.run("frames.length + slow.length"), 4);
    assert.equal(E.run("draws + urgent"), 0);
    E.run("frames[1](); slow[1](); events.seeked()");
    assert.equal(E.run("frames.length + slow.length"), 6);
    assert.equal(E.run("draws"), 1);
    assert.equal(E.run("urgent"), 1);
    E.run("yt.videoEl = {}; ytDungDongBo()");
    assert.equal(E.run("JSON.stringify(cancelled.at(-1))"), JSON.stringify(["video", 2]));
});

test("a seek or rate change inside a YouTube ad never requests a lecture translation", async () => {
    const E = await overlayPage();
    E.run("ytAdShowing = () => true; ytBatDauDongBo(); events.seeked(); events.ratechange()");
    assert.equal(E.run("urgent"), 0);
    E.run("ytAdShowing = () => false; events.seeked()");
    assert.equal(E.run("urgent"), 1);
});

for (const site of ["YouTube", "Coursera"]) {
    test(site + " accepts frame zero and ignores stale animation callbacks after a restart", async () => {
        const E = await overlayPage();
        const start = site === "YouTube" ? "ytBatDauDongBo()" : "csStartRender()";
        const stop = site === "YouTube" ? "ytDungDongBo()" : "csStopRender()";
        E.run("delete video.requestVideoFrameCallback; " + start + "; " + stop + "; " + start);
        assert.equal(E.run("JSON.stringify(cancelled)"), JSON.stringify([["animation", 0]]));
        E.run("frames[0]()");
        assert.equal(E.run("frames.length"), 2);
        assert.equal(E.run("draws"), 0);
        E.run("frames[1]()");
        assert.equal(E.run("frames.length"), 3);
        assert.equal(E.run("draws"), 1);
    });
}
