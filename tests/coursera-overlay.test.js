// content.js: the Coursera / generic-page subtitle overlay (style, painting, cue lookup, render loop).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const plain = x => JSON.parse(JSON.stringify(x));

function env(extra = [], readerOnly = false) {
    const noop = () => {};
    const node = tag => ({
        tag, style: {}, className: "", children: [], dataset: {}, parentElement: null, clientWidth: 0, clientHeight: 0, isConnected: true,
        appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
        replaceChildren(...c) { this.children = []; c.forEach(x => this.appendChild(x)); },
        querySelector() { return null; }, querySelectorAll() { return []; }, textContent: ""
    });
    const S = {
        console: { log: noop, warn: noop, error: noop }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: noop, URL,
        Promise, Map, Set, Math, JSON, Date, RegExp, Array, Object, String, Number, TextEncoder, crypto: globalThis.crypto,
        location: { href: "https://www.coursera.org/learn/x/lecture/y", hostname: "www.coursera.org", pathname: "/learn/x/lecture/y" },
        document: { readyState: "loading", title: "t", body: node("body"), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [], createElement: node, head: { appendChild: noop }, documentElement: { appendChild: noop }, addEventListener: noop, fonts: null },
        addEventListener: noop, postMessage: noop, MutationObserver: class { observe() {} disconnect() {} }, alert: noop,
        requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
        getComputedStyle: () => ({ position: "relative" }),
        chrome: {
            storage: { sync: { get: async d => ({ ...(Array.isArray(d) ? {} : d) }), set: async () => {} }, local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, onChanged: { addListener: noop } },
            runtime: { lastError: null, onMessage: { addListener: noop }, getURL: p => p, sendMessage: (m, cb) => cb && cb({ ok: true }) }
        }
    };
    S.window = S; S.globalThis = S;
    vm.createContext(S);
    // The transport fixtures do not need a fresh copy of the entire
    // extension and its global listeners in each VM context.
    const base = readerOnly ? ["cost-policy.js", "lang-detect.js", "vi-segmenter.js"] :
        ["glossary.js", "cst-cache.js", "cost-policy.js", "lang-detect.js", "vi-segmenter.js",
            "subtitle-style.js", "context-engine.js", "vi-quality.js", "content.js"];
    for (const f of [...base, ...extra]) vm.runInContext(read(f), S);
    return { S, node, call: code => vm.runInContext(code, S) };
}

const CUES = [{ start: 0, end: 2, text: "a" }, { start: 2, end: 4, text: "b" }, { start: 6, end: 8, text: "c" }];

test("csFindCue: binary search finds the cue playing, null in a gap, before the first or after the last", () => {
    const E = env();
    E.S.__c = CUES;
    for (const [t, want] of [[0, "a"], [1.99, "a"], [2, "b"], [3.5, "b"], [4, null], [5, null], [6, "c"], [7.9, "c"], [8, null], [-1, null]]) {
        assert.equal(E.call(`(csFindCue(__c, ${t}) || {}).text || null`), want, `t=${t}`);
    }
    assert.equal(E.call("csFindCue([], 1)"), null);
});

test("csApplyOverlayStyle: font, colours, bottom margin above the bar, top position, pinned bottom, side room", () => {
    const E = env();
    const box = E.node("div"); box.clientWidth = 1000; box.clientHeight = 500;
    const ov = E.node("div");
    E.S.__box = box; E.S.__ov = ov;
    E.call("csPlayerBox = () => __box; csControlGroup = () => ({ height: 50 })");
    E.call("state.subStyle = { position: 'bottom', offset: 2, fontColor: '#ffeeaa', bgColor: '#000000', bgOpacity: 50, borderRadius: 8 }; cs.panelOpen = false; cs.menuOpen = false");
    E.call("csApplyOverlayStyle(__ov)");
    assert.equal(ov.style.color, "#ffeeaa");
    assert.equal(ov.style.borderRadius, "8px");
    assert.equal(ov.style.backgroundColor, "rgba(0, 0, 0, 0.50)");
    assert.equal(ov.style.top, "auto");
    assert.equal(ov.style.bottom, "66px", "the control bar (50 + 16) is higher than the 2% margin");
    assert.equal(ov.style.maxWidth, "92%");
    assert.equal(ov.style.transform, "translateX(-50%)");
    assert.match(ov.style.fontSize, /px$/);
    assert.equal(E.call("cs.renderKey"), "");
    assert.equal(E.call("cs.styleKey").startsWith("1000x500|"), true);

    E.call("state.subStyle = { position: 'top', offset: 10 }");
    E.call("csApplyOverlayStyle(__ov)");
    assert.equal(ov.style.top, "56px", "10% of 500 plus 6");
    assert.equal(ov.style.bottom, "auto");

    E.call("state.subStyle = { position: 'bottom', offset: 0, pinBottom: true }; cs.panelOpen = true");
    E.call("csApplyOverlayStyle(__ov)");
    assert.equal(ov.style.bottom, "6px", "pinned: no bar allowance");
    assert.match(ov.style.maxWidth, /calc\(100% - 452px\)/);
    assert.match(ov.style.transform, /-50% - 202px/);

    E.call("csControlGroup = () => null; state.subStyle = { position: 'bottom', offset: 0 }; cs.panelOpen = false");
    E.call("csApplyOverlayStyle(__ov)");
    assert.equal(ov.style.bottom, "64px", "no bar found: the default allowance");
    assert.doesNotThrow(() => E.call("csApplyOverlayStyle(null)"));
});

test("csPaint: Vietnamese alone, dual below, dual with the source first, source alone, nothing", () => {
    const E = env();
    const box = E.node("div"); box.clientWidth = 1000;
    E.S.__box = box;
    E.call("csPlayerBox = () => __box; cs.panelOpen = false; cs.menuOpen = false");
    const paint = (setup, vi, en) => {
        const ov = E.node("div");
        E.S.__ov = ov; E.S.__vi = vi; E.S.__en = en;
        E.call(`${setup}; csPaint(__ov, __vi, __en)`);
        return ov;
    };
    const vi = { text: "Xin chào các bạn", lines: ["Xin chào", "các bạn"] };
    let ov = paint("state.dualMode = false", vi, "Hello everyone");
    assert.equal(ov.children.length, 1);
    assert.equal(ov.children[0].textContent, "Xin chào\ncác bạn");
    assert.equal(ov.style.opacity, "1");
    ov = paint("state.dualMode = true; state.originalFirst = false", vi, "Hello everyone");
    assert.equal(ov.children.length, 2);
    assert.match(ov.children[1].style.cssText, /font-size:0\.80em/);
    const mainStyle = ov.children[0].style.cssText;
    const secondaryStyle = ov.children[1].style.cssText;
    ov = paint("state.dualMode = true; state.originalFirst = true", vi, "Hello everyone");
    assert.equal(ov.children[0].textContent, "Hello everyone", "the source goes first");
    assert.equal(ov.children[0].style.marginTop, "0");
    assert.equal(ov.children[0].style.cssText.replace("margin-top:0.12em;", ""), mainStyle, "English takes the complete primary style");
    assert.equal(ov.children[1].style.cssText, secondaryStyle.replace("margin-top:0.12em;", ""), "Vietnamese takes the complete secondary style");
    // English on top: English is the full-size line, Vietnamese drops to origScale
    assert.match(ov.children[1].style.cssText, /font-size:0\.80em/, "Vietnamese is the small line");
    assert.match(ov.children[0].style.cssText, /font-size:1\.00em/, "English is the full-size line");
    ov = paint("state.dualMode = false; state.originalFirst = true", vi, "Hello everyone");
    assert.equal(ov.children.length, 1);
    assert.match(String(ov.children[0].style.cssText || ""), /font-size:1\.00em/, "single view: Vietnamese keeps the base size");
    ov = paint("state.dualMode = false", null, "Only source");
    assert.equal(ov.children.length, 1);
    assert.match(ov.children[0].style.cssText, /opacity:0\.85/);
    ov = paint("state.dualMode = false", null, "");
    assert.equal(ov.children.length, 0);
    assert.equal(ov.style.opacity, "0");
    ov = paint("state.dualMode = false", { text: "Một dòng" }, "");
    assert.equal(ov.children[0].textContent, "Một dòng", "no line list: the text");
    // a line wider than the box is re-cut by the segmenter
    box.clientWidth = 200;
    ov = paint("state.dualMode = false", { text: "một hai ba bốn năm sáu bảy tám chín mười mười một mười hai", lines: ["một hai ba bốn năm sáu bảy tám chín mười mười một mười hai"] }, "");
    assert.ok(ov.children[0].textContent.includes("\n"), "a too-wide line is broken");
});

test("csRender: paints the cue playing once, repaints on change, hides under native fullscreen, restyles on resize", () => {
    const E = env();
    const box = E.node("div"); box.clientWidth = 800; box.clientHeight = 450;
    const ov = E.node("div");
    const video = { currentTime: 1 };
    const track = { mode: "disabled" };
    Object.assign(E.S, { __box: box, __ov: ov, __v: video, __track: track });
    E.call(`csVideo = () => __v; csPlayerBox = () => __box; csControlGroup = () => null;
        document.querySelector = s => (s === CS_OVERLAY ? __ov : null);
        state.activeTrack = { track: __track }; state.dualMode = false; state.subStyle = {};
        cs.viCues = [{ start: 0, end: 2, text: "Một", lines: ["Một"] }, { start: 2, end: 4, text: "Hai", lines: ["Hai"] }];
        cs.origCues = [{ start: 0, end: 2, text: "One" }]; cs.renderKey = ""; cs.styleKey = ""`);
    E.call("csRender()");
    assert.equal(ov.children[0].textContent, "Một");
    assert.equal(track.mode, "hidden", "the browser's own renderer is kept off");
    const first = ov.children[0];
    E.call("csRender()");
    assert.equal(ov.children[0], first, "same cue: no repaint");
    video.currentTime = 3;
    E.call("csRender()");
    assert.equal(ov.children[0].textContent, "Hai");
    video.currentTime = 10;
    E.call("csRender()");
    assert.equal(ov.children.length, 0, "no cue playing: the box empties");
    // native fullscreen: the overlay steps aside and the track shows
    E.S.document.fullscreenElement = video;
    E.call("cs.renderKey = ''");
    E.call("csRender()");
    assert.equal(ov.style.visibility, "hidden");
    assert.equal(track.mode, "showing");
    E.S.document.fullscreenElement = null;
    // the player changed size: the style is applied again
    E.call("cs.styleKey = '640x360|{}'");
    E.call("csRender()");
    assert.ok(E.call("cs.styleKey").startsWith("800x450|"));
    // csRestyle applies at once and resets the key
    E.call("cs.renderKey = 'x'; csRestyle()");
    assert.equal(E.call("cs.renderKey"), "");
    // no video or no overlay: nothing happens
    E.call("csVideo = () => null");
    assert.doesNotThrow(() => E.call("csRender()"));
});

test("Coursera follows the audible cue in dual mode and falls back when the voice stops", () => {
    const E = env();
    const box = E.node("div");
    box.clientWidth = 800;
    const ov = E.node("div");
    const video = { currentTime: 3 };
    const audible = { start: 0, end: 2, text: "Một", lines: ["Một"] };
    let caption = { key: "t0:0", sourceTime: 1, vi: audible };
    E.S.CST_DUB = { caption: v => v === video ? caption : null };
    Object.assign(E.S, { __box: box, __ov: ov, __v: video });
    E.call(`csVideo = () => __v; csPlayerBox = () => __box; csControlGroup = () => null;
        document.querySelector = s => s === CS_OVERLAY ? __ov : null;
        state.dualMode = true; state.subStyle = {};
        cs.viCues = [{ start: 0, end: 2, text: "Một" }, { start: 2, end: 4, text: "Hai" }];
        cs.origCues = [{ start: 0, end: 2, text: "One" }, { start: 2, end: 4, text: "Two" }];`);
    E.call("csRender()");
    assert.deepEqual(ov.children.map(node => node.textContent), ["Một", "One"]);
    const first = ov.children[0];
    E.call("csRender()");
    assert.equal(ov.children[0], first);
    caption = null;
    E.call("csRender()");
    assert.deepEqual(ov.children.map(node => node.textContent), ["Hai", "Two"]);
});

// ---------- shortcuts ----------
function shortcutEnv(extra) {
    const E = env(extra);
    const toasts = [], log = [];
    Object.assign(E.S, { __toasts: toasts, __log: log });
    E.call(`cstToast = (m, o) => __toasts.push(m);
        enableTranslation = async () => { __log.push("enable"); state.active = true; };
        disableTranslation = () => { __log.push("disable"); state.active = false; };
        csOpenMenu = () => __log.push("menu");`);
    return { E, toasts, log };
}

test("shortcut actions on a generic or Coursera page: subtitles, voice, quick menu", async () => {
    const { E, toasts, log } = shortcutEnv();
    assert.equal(plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "youtube")')).ok, false, "YouTube code is not loaded");
    E.call("state.active = false");
    let r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "coursera")'));
    assert.deepEqual([r.ok, log.at(-1), toasts.at(-1)], [true, "enable", "Đang dịch phụ đề sang tiếng Việt…"]);
    r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "coursera")'));
    assert.deepEqual([r.ok, r.on, log.at(-1), toasts.at(-1)], [true, false, "disable", "Đã tắt phụ đề tiếng Việt."]);

    // the quick menu needs the button
    r = plain(await E.call('xuLyPhimTat("mo-bang-dieu-khien", "coursera")'));
    assert.equal(r.ok, false);
    assert.match(toasts.at(-1), /chưa có bảng điều khiển/);
    E.S.document.querySelector = () => ({});
    r = plain(await E.call('xuLyPhimTat("mo-bang-dieu-khien", "coursera")'));
    assert.deepEqual([r.ok, log.at(-1)], [true, "menu"]);

    // the voice: unavailable, on -> off, off -> on
    E.call("window.CST_DUB = undefined");
    r = plain(await E.call('xuLyPhimTat("bat-tat-long-tieng", "coursera")'));
    assert.equal(r.ok, false);
    assert.match(toasts.at(-1), /chưa bật được lồng tiếng/);
    E.call("window.CST_DUB = { dub: { enabled: true }, stop: () => __log.push('stop') }; rememberDub = v => __log.push('remember:' + v)");
    r = plain(await E.call('xuLyPhimTat("bat-tat-long-tieng", "coursera")'));
    assert.deepEqual([r.ok, r.on, log.slice(-2), toasts.at(-1)], [true, false, ["stop", "remember:false"], "Đã tắt lồng tiếng Việt."]);
    E.call("window.CST_DUB = { dub: { enabled: false } }; csVideo = () => null; toggleDubbing = async () => { window.CST_DUB.dub.enabled = true; }");
    r = plain(await E.call('xuLyPhimTat("bat-tat-long-tieng", "coursera")'));
    assert.deepEqual([r.ok, toasts.at(-1)], [true, "Đã bật lồng tiếng Việt."]);
    E.call("toggleDubbing = async () => {}; window.CST_DUB.dub.enabled = false");
    r = plain(await E.call('xuLyPhimTat("bat-tat-long-tieng", "coursera")'));
    assert.deepEqual([r.ok, toasts.at(-1)], [false, "Chưa bật được lồng tiếng trên trang này."]);
    assert.equal(plain(await E.call('xuLyPhimTat("unknown", "coursera")')).ok, false);
});

test("shortcut actions on YouTube: need a video, toggle subtitles and voice, open the menu", async () => {
    const { E, toasts, log } = shortcutEnv(["youtube.js"]);
    E.call("yt.videoEl = null");
    let r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "youtube")'));
    assert.deepEqual([r.ok, toasts.at(-1)], [false, "Hãy mở một video YouTube trước."]);
    E.call(`yt.videoEl = {}; yt.active = true; ytTatDich = () => __log.push("ytOff");
        ytBatDauDich = async () => true; ytDatTrangThaiNut = s => __log.push("btn:" + s); ytChuyenLongTieng = async () => { window.CST_DUB.dub.enabled = true; }`);
    r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "youtube")'));
    assert.deepEqual([r.ok, r.on, log.at(-1)], [true, false, "ytOff"]);
    E.call("yt.active = false");
    r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "youtube")'));
    assert.deepEqual([r.ok, log.at(-1), toasts.at(-1)], [true, "btn:on", "Đã bật phụ đề tiếng Việt."]);
    E.call("ytBatDauDich = async () => false");
    r = plain(await E.call('xuLyPhimTat("bat-tat-phu-de", "youtube")'));
    assert.deepEqual([r.ok, log.at(-1)], [false, "btn:idle"]);
    E.call("window.CST_DUB = { dub: { enabled: false } }");
    r = plain(await E.call('xuLyPhimTat("bat-tat-long-tieng", "youtube")'));
    assert.deepEqual([r.ok, toasts.at(-1)], [true, "Đã bật lồng tiếng Việt."]);
    assert.equal(plain(await E.call('xuLyPhimTat("other", "youtube")')).ok, false);

    // the menu: needs the player and the button, then opens
    E.call("ytMoMenuNhanh = (p, b) => __log.push('ytMenu')");
    r = plain(await E.call('xuLyPhimTat("mo-bang-dieu-khien", "youtube")'));
    assert.deepEqual([r.ok, toasts.at(-1)], [false, "Hãy mở một video YouTube trước."]);
    E.S.document.querySelector = () => ({});
    r = plain(await E.call('xuLyPhimTat("mo-bang-dieu-khien", "youtube")'));
    assert.deepEqual([r.ok, log.at(-1)], [true, "ytMenu"]);
});


test("native fullscreen cue roles swap color, size and weight with the order", () => {
    const E = env();
    let css = "";
    E.S.document.head.appendChild = el => { css = el.textContent; };
    E.call('state.subStyle = { fontWeight: 700, fontColor: "#ffe100", origColor: "#9ca3af", origScale: 80 }; state.dualMode = true; state.originalFirst = false; injectCueStyle()');
    const rule = name => css.match(new RegExp('video::cue\\(\\.' + name + '\\) \\{([^}]+)'))[1].trim();
    const main = rule("cst-vi"), secondary = rule("cst-orig");
    E.call('state.originalFirst = true; injectCueStyle()');
    assert.equal(rule("cst-orig"), main);
    assert.equal(rule("cst-vi"), secondary);
    assert.match(main, /font-weight: 700 !important/);
    assert.match(secondary, /font-size: 0\.80em !important/);
});

test("Coursera translates from English when the only Vietnamese option is automatic", async () => {
    const E = env();
    const en = { kind: "captions", srclang: "en", label: "English", track: { mode: "showing", cues: [{ text: "Welcome to this course on financial planning." }] } };
    const vi = { kind: "captions", srclang: "vi", label: "Tiếng Việt (tự động)" };
    E.S.document.getElementsByTagName = () => [vi, en];
    E.call("state.skipSameLang = true; state.autoTranslate = true; state.dubEnabled = true");
    for (const label of ["Tiếng Việt (tự động)", "Vietnamese (Auto)", "Vietnamese (auto-translated)", "Tiếng Việt (TỰ ĐỘNG)".normalize("NFD")]) {
        vi.label = label;
        assert.equal(E.call("pickBestTrack().track"), en);
        assert.equal(E.call("csViVoiceSource()"), null);
    }
    E.call("enableTranslation = async () => { window.started = true; }; waitForCues = async track => track.cues");
    const decision = await E.call("courseraAutoTranslateNow()");
    assert.equal(decision.action, "translate");
    assert.equal(E.S.started, true);
});

test("Coursera preserves manual Vietnamese, the sole language and player boundaries", () => {
    const E = env();
    const vi = { kind: "captions", srclang: "vi-VN", label: "Tiếng Việt (tự động)" };
    const human = { ...vi, label: "Tiếng Việt" };
    const en = { kind: "subtitles", srclang: "en", label: "English" };
    const tracks = [vi, human, en];
    E.S.document.getElementsByTagName = () => tracks;
    E.call("state.skipSameLang = true");
    assert.equal(E.call("pickBestTrack().track"), human);
    assert.equal(E.call("csViVoiceSource().track"), human);
    E.call("state.skipSameLang = false");
    assert.equal(E.call("pickBestTrack().track"), en);
    E.call("state.skipSameLang = true");
    tracks.splice(1, 1);
    tracks.push({ ...en, kind: "chapters" });
    E.S.document.querySelector = () => ({ contains: t => t !== en });
    assert.equal(E.call("pickBestTrack().track"), vi);
    assert.equal(E.call("pickBestTrack().alreadyVietnamese"), true);
});

test("Generic sites retain their existing Vietnamese track policy", () => {
    const E = env();
    const vi = { kind: "captions", srclang: "vi", label: "Tiếng Việt (tự động)" };
    E.S.document.getElementsByTagName = () => [vi, { kind: "captions", srclang: "en" }];
    E.S.location.href = "https://example.com/video";
    E.S.location.hostname = "example.com";
    E.call("csVideo = () => ({ contains: () => true }); state.skipSameLang = true");
    assert.equal(E.call("pickBestTrack().track"), vi);
});

test("Coursera recovers a missing script once per document and ignores live or unrelated pages", async () => {
    const { sandbox } = require("./bg-env.js").bgEnv();
    const url = "https://www.coursera.org/learn/course/lecture/lesson/title";
    const page = { location: { href: url }, document: { readyState: "complete" }, window: {} };
    const scripts = [];
    sandbox.chrome.scripting.executeScript = async o => {
        scripts.push(o);
        if (!o.func) return [];
        const result = vm.runInNewContext("(" + o.func + ")(...args)", { ...page, args: o.args || [] });
        return [{ result, documentId: "current" }];
    };
    const run = (href = url, change = { status: "complete" }, props = {}) =>
        sandbox.ensureCourseraLecture(7, change, { status: "complete", url: href, ...props });
    await run("https://www.coursera.org/learn/course/home");
    await run("https://fakecoursera.org/lecture/id");
    await run(url, { audible: true });
    await run(url, { url }, { status: "loading" });
    await run(url, { url }, { discarded: true });
    assert.equal(scripts.length, 0);
    await run(url + "-stale");
    page.window.CST_UI = {};
    await run();
    assert.equal(scripts.filter(s => s.files).length, 0);
    delete page.window.CST_UI;
    await Promise.all([run(), run(url, { url })]);
    const files = scripts.filter(s => s.files);
    assert.equal(files.length, 1);
    assert.deepEqual(plain(files[0].target), { tabId: 7, documentIds: ["current"] });
    assert.equal(files[0].world, "ISOLATED");
    assert.ok(files[0].files.includes("content.js"));
    assert.equal(page.window.__cstLecturePending, undefined);
});

// No browser, live API, downloaded content or user voice files needed.
function readerEnv(integration = false) {
    const E = env(["reading.js"], !integration);
    return { ...E, R: E.S.CST_READING };
}

test("Reading routes are course-independent and exclude assessments, discussions and videos", () => {
    const { R } = readerEnv();
    for (const type of ["supplement", "reading", "article", "text", "lesson"]) {
        assert.equal(R.lessonPath("/learn/new-subject/" + type + "/any/material"), true);
    }
    for (const type of ["quiz", "exam", "assignment", "lecture", "discussion", "home"]) {
        assert.equal(R.lessonPath("/learn/new-subject/" + type + "/item"), false);
    }
    assert.equal(R.lessonPath("/learn/x/quiz/a/reading/b"), false);
    const doc = { querySelectorAll: () => { throw Error("touched an assessment"); } };
    assert.equal(R.find(doc, "/learn/new-course/quiz/graded"), null);
});

test("Reader preserves long English and Vietnamese passages and only retries missing units", () => {
    const { R } = readerEnv();
    const text = ("A mortgage payment of $1,200.50 is due. Lãi suất thực và sức mua thay đổi theo thời gian. ").repeat(32).trim();
    for (const width of [210, 460]) {
        const parts = R.split(text, width);
        assert.equal(parts.join(" "), text);
        assert.ok(parts.every(t => t.length <= width));
    }
    const lines = R.split(text, 460);
    const pending = R.windows(lines, [null, "done", "done"]);
    assert.deepEqual(plain(pending.flat()), Array.from(lines.keys()).filter(i => ![1, 2].includes(i)));
    assert.ok(pending.every(b => b.length <= 10 && b.map(i => lines[i]).join("").length <= 1150));
    assert.equal(R.passthrough("Kế hoạch tài chính"), true);
    assert.equal(R.passthrough("10.25%"), true);
    assert.equal(R.passthrough("An introduction to financial planning"), false);
});

function readerDoc() {
    const doc = { createElement: tag => element(tag), addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [] };
    const text = s => ({ nodeType: 3, textContent: s });
    const element = (name, ...content) => {
        const classes = new Set();
        const e = {
            ownerDocument: doc, tagName: name.toUpperCase(), nodeType: 1, childNodes: [], dataset: {}, isConnected: true,
            classList: { add: x => classes.add(x), remove: x => classes.delete(x), toggle: (x, yes) => yes ? classes.add(x) : classes.delete(x) },
            style: { getPropertyValue: () => "", getPropertyPriority: () => "", setProperty() {}, removeProperty() {} },
            setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; }, hasAttribute(k) { return !!this[k]; },
            matches(sel) { return sel.split(",").includes(name) || (sel === "a[href]" && name === "a"); },
            querySelectorAll(sel) { return this.childNodes.filter(x => x.nodeType === 1).flatMap(x =>
                [...(x.matches(sel) ? [x] : []), ...x.querySelectorAll(sel)]); },
            querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
            append(...nodes) { this.childNodes.push(...nodes); }, before(host) { this.host = host; },
            attachShadow() { return this.shadow = element("shadow"); },
            getBoundingClientRect: () => ({ top: 210, bottom: 225 }), scrollIntoView() {},
            remove() { this.isConnected = false; }, addEventListener(k, fn) { this[k] = fn; },
            get textContent() { return this.childNodes.map(n => n.textContent).join(""); },
            set textContent(s) { this.childNodes = [text(s)]; }
        };
        e.append(...content.map(x => typeof x === "string" ? text(x) : x));
        return e;
    };
    return { doc, element };
}

test("Reader extracts nested lists and table cells once and keeps safe original links", () => {
    const { R } = readerEnv(), { doc, element: el } = readerDoc();
    const link = Object.assign(el("a", "guide"), { href: "https://example.org/guide" });
    const bad = Object.assign(el("a", "example"), { href: "javascript:void(0)" });
    const source = el("div", el("h1", "Planning"), el("p", "Your ", link, " and ", bad),
        el("ul", el("li", "First", el("ul", el("li", "Second")))),
        el("table", el("tr", el("th", "Goal"), el("td", el("p", "Save money")))),
        el("button", "Mark complete"), el("script", "no"));
    const view = el("article");
    const { rows } = R.build(doc, source, view);
    assert.deepEqual(plain(rows.map(x => x.text)), ["Planning", "Your guide and example", "First", "Second", "Goal", "Save money"]);
    assert.equal(view.querySelectorAll("table").length, 1);
    assert.deepEqual(view.querySelectorAll("a").map(x => x.href), [link.href]);
    assert.equal(source.querySelector("button").textContent, "Mark complete");
});

test("A reading starts with no audio element, switches modes without rebilling and retires late replies", async () => {
    const { R, S } = readerEnv(), { element: el } = readerDoc();
    S.removeEventListener = () => {};
    const source = el("div", el("p", "Financial decisions"), el("p", "Kế hoạch cá nhân"));
    const initial = source.textContent;
    let calls = 0, reply;
    const reader = R.mount(source, {
        title: () => "Title", auto: () => true, dual: () => false, dead: () => false,
        session: async s => s, translate: async () => { calls++; return new Promise(resolve => { reply = resolve; }); },
        explain: e => e.message
    });
    await new Promise(setImmediate);
    assert.equal(reader.status().busy, true);
    assert.equal(source.hidden, true);
    reader.select("dual");
    assert.equal(calls, 1);
    reader.select("original");
    reply({ translations: ["late"] });
    await new Promise(setImmediate);
    assert.equal(source.hidden, false);
    assert.doesNotMatch(source.host.shadow.textContent, /late$/);
    assert.equal(reader.status().xong, 1);
    reader.select("vi");
    await new Promise(setImmediate);
    reply({ translations: ["Quyết định ¦ tài chính"], model: "test" });
    await new Promise(setImmediate);
    assert.equal(reader.status().xong, 2);
    assert.match(source.host.shadow.textContent, /Quyết định tài chính/);
    reader.select("original");
    reader.select("dual");
    assert.equal(calls, 2);
    reader.dispose();
    assert.equal(source.textContent, initial);
    assert.equal(source.host.isConnected, false);
});

test("Reading narration cancels a pending take, pauses native playback and ignores stale audio", async () => {
    const { R, S } = readerEnv();
    let paused = 0, made = 0, resolve, cancelled = 0;
    S.CST_DUB_PLAN = { adaptForSpeech: s => s };
    S.CST_DUB_SPEECH = { vieneuText: s => s };
    S.Audio = class { constructor() { made++; } };
    S.CST_DUB_AUDIO = { base64ToBytes: () => [] };
    S.Blob = Blob;
    const voice = R.narrator({ rows: [{ value: "Xin chào" }], live: () => true, notify() {},
        media: () => [{ pause() { paused++; } }], settings: async () => ({}),
        send: async req => {
            if (req.action === "ttsAbort") { cancelled++; return {}; }
            return new Promise(r => { resolve = r; });
        } });
    voice.toggle();
    await new Promise(setImmediate);
    voice.stop();
    resolve({ audio: "AA==" });
    await new Promise(setImmediate);
    assert.deepEqual([paused, made, cancelled, voice.state], [1, 0, 1, "idle"]);
});

test("Reading requests never fall through to a free endpoint when Gemini is unavailable", async () => {
    const { sandbox } = require("./bg-env.js").bgEnv();
    const res = await sandbox.translateUnitMiss({ reading: true }, ["An example"], { useAi: false }, "cheap", {}, { allowed: true });
    assert.equal(res.ok, false);
    assert.match(res.error, /Gemini/);
});

test("Readings use independent prose instructions and do not collide with subtitle cache entries", async () => {
    const { sandbox } = require("./bg-env.js").bgEnv();
    const req = { sentences: ["Balance"], context: {} };
    const reading = { ...req, reading: true };
    assert.match(sandbox.buildUnitPrompt(reading).sys, /ô bảng riêng/);
    assert.doesNotMatch(sandbox.buildUnitPrompt(req).sys, /ô bảng riêng/);
    assert.notEqual(await sandbox.unitCacheKey(req, "same"), await sandbox.unitCacheKey(reading, "same"));
});

test("Reader button routes real course units through the configured translation bridge", async () => {
    const { S, call } = readerEnv(true), { element: el } = readerDoc();
    S.location.pathname = "/learn/another-subject/supplement/unit/reading";
    S.location.href = "https://www.coursera.org" + S.location.pathname;
    const source = el("div", el("p", "This course provides an introduction to personal financial planning."));
    source.closest = () => null;
    S.document.querySelectorAll = sel => sel.includes("cml-viewer") ? [source] : [];
    S.removeEventListener = () => {};
    const calls = [];
    S.chrome.runtime.sendMessage = (m, cb) => {
        if (m.action === "translateUnit") calls.push(m);
        cb?.({ ok: true, fromCache: true, engine: "gemini", translations: ["Khóa học giới thiệu về lập kế hoạch tài chính cá nhân."] });
    };
    call("state.autoTranslate = false; startCourseReader(); signalCourseReady()");
    const result = await call('translateFromPopup({dualMode: true}, "coursera")');
    await new Promise(setImmediate);
    assert.equal(result.status, "success");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].reading, true);
    assert.equal(calls[0].source[0], source.textContent);
    assert.equal(call("courseReader.get().status().xong"), 1);
    call("courseReader.dispose()");
});

test("VieNeu narration preloads just the next chunk, pauses and resumes without repeating requests", async () => {
    const { R, S } = readerEnv();
    const audio = [], requests = [];
    S.CST_DUB_PLAN = { adaptForSpeech: s => s };
    S.CST_DUB_SPEECH = { vieneuText: s => s };
    S.Audio = class {
        constructor() { audio.push(this); }
        pause() { this.paused = true; }
        async play() { this.paused = false; }
        removeAttribute() {}
        load() {}
    };
    S.Blob = Blob;
    S.CST_DUB_AUDIO = { base64ToBytes: () => new Uint8Array(4) };
    const voice = R.narrator({ rows: ["Một", "Hai", "Ba"].map(value => ({ value })), live: () => true, notify() {},
        media: () => [], settings: async () => ({ dubLocalVoice: "test", dubVolume: 0.6 }),
        send: async req => { requests.push(req); return { audio: "AA==" }; } });
    voice.toggle();
    await new Promise(setImmediate);
    assert.equal(voice.state, "playing");
    assert.deepEqual(requests.map(r => r.text), ["Một", "Hai"]);
    assert.equal(requests[0].voice, "test");
    assert.equal(audio[0].volume, 0.6);
    voice.toggle();
    assert.equal(audio[0].paused, true);
    voice.toggle();
    assert.equal(audio[0].paused, false);
    audio[0].onended();
    await new Promise(setImmediate);
    assert.equal(voice.index, 1);
    assert.deepEqual(requests.map(r => r.text), ["Một", "Hai", "Ba"]);
    voice.stop();
    assert.equal(audio[1].paused, true);
});
test("Reading cursor maps both ways within long paragraphs and stays stable as translations arrive", () => {
    const { R } = readerEnv();
    const rows = [{ text: "Short" }, { text: "This is longer" }];
    const line = R.timeline(rows);
    assert.deepEqual(plain(line.locate(.25)), [1, 0, 0]);
    rows[1].value = "Mục tiêu và thời hạn. ".repeat(40);
    for (let k = 0; k <= 1000; k++) {
        const f = k / 1000;
        assert.ok(Math.abs(line.position(...line.locate(f)) - f) < 1e-8);
    }
    assert.ok(line.locate(.9)[1] > 0);
    assert.equal(line.start(1), .25);
    assert.equal(line.times(1).elapsed, line.times(1).total);
});

test("A native mirror tolerates unavailable metadata, suppresses its own seeks and yields to manual scrubbing", () => {
    const { R } = readerEnv();
    const native = { duration: NaN, currentTime: 0, paused: true };
    const sync = R.companion(() => native);
    sync.write(.2);
    assert.equal(native.currentTime, 0);
    native.duration = 204.696;
    sync.write(.5);
    assert.equal(native.currentTime, 102.348);
    assert.equal(sync.echo(native), true);
    native.currentTime = 10;
    native.seeking = true;
    assert.equal(sync.echo(native), false);
    sync.write(.7);
    assert.equal(native.currentTime, 10);
    native.paused = native.seeking = false;
    sync.write(.9, true);
    assert.equal(native.currentTime, 10);
});

function readingHarness(withAudio = true, { autoplay = false, hidden = false, blocked = false, nativePlaying = false } = {}) {
    const { S, R } = readerEnv(), { doc, element: el } = readerDoc();
    const clips = [], saved = [], events = {}, requests = [];
    const native = { tagName: "AUDIO", duration: 204.696, currentTime: 0, paused: true, pause() { this.paused = true; } };
    S.removeEventListener = () => {};
    S.innerHeight = 800;
    doc.hidden = hidden;
    native.paused = !nativePlaying;
    S.chrome.storage.sync.set = async data => saved.push(data);
    S.CST_DUB_PLAN = { adaptForSpeech: s => s };
    S.CST_DUB_SPEECH = { vieneuText: s => s };
    S.CST_DUB_AUDIO = { base64ToBytes: () => new Uint8Array(4) };
    S.Blob = Blob;
    S.Audio = class {
        constructor() { this.currentTime = 0; this.duration = 10; clips.push(this); }
        pause() { this.paused = true; }
        async play() {
            if (blocked) {
                blocked = false;
                throw Object.assign(Error("Gesture required"), { name: "NotAllowedError" });
            }
            this.paused = false;
        }
        removeAttribute() {}
        load() {}
    };
    doc.querySelectorAll = () => withAudio ? [native] : [];
    doc.addEventListener = (name, fn) => { events[name] = fn; };
    doc.removeEventListener = name => { delete events[name]; };
    const svg = el("svg");
    svg.width = svg.height = "16";
    const a = el("a", "Một đoạn", svg);
    a.href = "https://example.com";
    svg.closest = sel => sel === "a[href]" ? a : null;
    const source = el("div", el("p", a), el("p", "Hai đoạn"));
    const reader = R.mount(source, { autoplay, dead: () => false, auto: () => true, dual: () => false, title: () => "Article",
        send: async request => { requests.push(request); return { audio: "AA==" }; }, session: async () => ({}),
        translate: async (_, ids) => ({ translations: ids.map(() => "Một đoạn") }), explain: String });
    const ui = source.host.shadow;
    for (const x of ui.querySelectorAll("span,div")) {
        x.getBoundingClientRect = () => ({ top: 200, bottom: 225 });
        x.scrollIntoView = () => {};
    }
    const button = name => ui.querySelectorAll("button").find(x => x.className === name);
    const control = name => ui.querySelectorAll("span").find(x => x.className === name);
    const emit = type => events[type]({ type, target: native });
    return { S, doc, native, events, emit, saved, clips, reader, ui, button, control, source, requests };
}

test("A reading player mirrors progress, applies speed immediately and follows native playback silently", async () => {
    const { native, events, emit, saved, clips, reader, ui, button, control, source } = readingHarness();
    await new Promise(setImmediate);
    assert.equal(source.hidden, true, "small external link icons must not duplicate the entire original");
    button("play").click();
    await new Promise(setImmediate);
    assert.equal(clips[0].playbackRate, 1.25);
    const speed = ui.querySelectorAll("select").find(x => x.className === "speed");
    speed.value = "1.75";
    speed.change();
    assert.equal(clips[0].playbackRate, 1.75);
    assert.equal(saved[0].readingRate, 1.75);
    clips[0].currentTime = 5;
    clips[0].ontimeupdate();
    assert.equal(native.currentTime, native.duration / 4);
    assert.match(control("time").textContent, /0:51 \/ 3:24/);
    emit("seeking");
    assert.equal(clips[0].paused, false);
    native.currentTime = .75 * native.duration;
    emit("seeking");
    await new Promise(setImmediate);
    assert.equal(clips[0].paused, true);
    assert.equal(clips[1].currentTime, 5);
    assert.equal(clips[1].playbackRate, 1.75);
    assert.equal(control("position").textContent, "Đoạn 2/2");
    native.paused = false;
    emit("play");
    assert.equal(clips[1].paused, true);
    native.currentTime = native.duration / 8;
    emit("timeupdate");
    assert.equal(control("position").textContent, "Đoạn 1/2");
    button("play").click();
    await new Promise(setImmediate);
    assert.equal(native.paused, true);
    assert.equal(clips[2].currentTime, 2.5);
    reader.dispose();
    assert.deepEqual(Object.keys(events), []);
    assert.equal(clips[2].paused, true);
});

test("Reader seeks while paused without autoplay, supports articles without audio and replays after the end", async () => {
    const { ui, button, control, clips, reader } = readingHarness(false);
    await new Promise(setImmediate);
    const seek = ui.querySelector("input");
    seek.value = 7500;
    seek.input();
    seek.change();
    assert.equal(clips.length, 0);
    assert.equal(control("position").textContent, "Đoạn 2/2");
    assert.doesNotMatch(control("time").textContent, /Gốc|NaN/);
    button("play").click();
    await new Promise(setImmediate);
    assert.equal(clips[0].currentTime, 5);
    clips[0].onended();
    assert.equal(button("play").textContent, "Nghe lại");
    button("play").click();
    await new Promise(setImmediate);
    assert.equal(clips[1].currentTime, 0);
    assert.equal(control("position").textContent, "Đoạn 1/2");
    reader.dispose();
});

test("Reader separates translation status from listening, follows by choice and releases page listeners", async t => {
    const h = readingHarness();
    t.after(() => h.reader.dispose());
    await new Promise(setImmediate);
    assert.equal(h.reader.status().readingState, "ready");
    assert.equal(h.reader.status().readingPlayback, "idle");
    assert.equal(h.reader.status().dub.on, false);
    const rows = h.ui.querySelectorAll("span").filter(x => x.className === "line");
    let reveals = 0;
    rows[1].getBoundingClientRect = () => ({ top: 920, bottom: 980 });
    rows[1].scrollIntoView = () => { reveals++; };
    const back = h.button("follow");
    h.button("play").click();
    await new Promise(setImmediate);
    assert.equal(h.reader.status().readingPlayback, "playing");
    assert.equal(h.reader.status().dub.voice, "Kim Thanh");
    assert.equal(h.reader.status().dub.on, true);
    h.events.wheel({ type: "wheel", deltaY: 40, ctrlKey: true });
    assert.equal(back.hidden, true, "pinch to zoom does not pause following");
    h.events.wheel({ type: "wheel", deltaY: 40 });
    assert.equal(back.hidden, false);
    h.clips[0].onended();
    await new Promise(setImmediate);
    assert.equal(reveals, 0);
    assert.equal(rows[1]["aria-current"], "true");
    assert.equal(h.reader.status().readingPosition, 2);
    h.clips[1].currentTime = 5;
    h.clips[1].ontimeupdate();
    assert.equal(h.reader.status().readingProgress, 75);
    assert.match(h.control("time").textContent, /Gốc ≈ 2:33 \/ 3:24/);
    assert.equal(h.control("elapsed").textContent, "Việt ≈ 0:15 / 0:20");
    assert.equal(h.control("left").textContent, "Còn ≈ 0:04");
    const requests = h.requests.length;
    back.click();
    assert.equal(reveals, 1);
    assert.equal(back.hidden, true);
    assert.equal(h.requests.length, requests);
    h.reader.dispose();
    assert.deepEqual(Object.keys(h.events), []);
});

test("An audio-free reader keeps the in-page bookmark across original mode without saving article data", async t => {
    const h = readingHarness(false);
    t.after(() => h.reader.dispose());
    await new Promise(setImmediate);
    const seek = h.ui.querySelector("input");
    seek.value = 7500;
    seek.input();
    assert.equal(h.control("position").textContent, "Đoạn 2/2");
    seek.change();
    h.reader.select("original");
    assert.equal(h.reader.status().readingState, "original");
    h.reader.select("dual");
    assert.equal(h.reader.status().readingProgress, 75);
    assert.equal(h.reader.status().readingPlayback, "cued");
    assert.equal(h.clips.length, 0);
    assert.deepEqual(h.saved, []);
    h.button("play").click();
    await new Promise(setImmediate);
    assert.equal(h.clips[0].currentTime, 5);
});

test("Failed reading preferences are session-only; retry persists both keys without replaying audio", async t => {
    const h = readingHarness();
    t.after(() => h.reader.dispose());
    await new Promise(setImmediate);
    const speed = h.ui.querySelectorAll("select").find(s => s.className === "speed");
    const speaker = h.ui.querySelectorAll("select").find(s => s.className === "speaker");
    h.S.chrome.storage.sync.set = data => {
        if (data.readingRate) return Promise.reject(Error("offline"));
        throw Error("offline");
    };
    speaker.value = "Mỹ Duyên";
    speaker.change();
    speed.value = "1.5";
    speed.change();
    await new Promise(setImmediate);
    assert.equal(h.reader.status().readingSessionOnly, true);
    assert.equal(h.control("notice").role, "status");
    assert.match(h.control("notice").textContent, /Giọng đọc và tốc độ.*trong phiên này/);
    h.button("play").click();
    await new Promise(setImmediate);
    assert.equal(h.clips[0].playbackRate, 1.5);
    assert.equal(h.requests[0].voice, "Mỹ Duyên");
    const before = h.requests.length;
    h.S.chrome.storage.sync.set = async data => h.saved.push(data);
    h.button("save-retry").click();
    assert.equal(h.button("save-retry").getAttribute("aria-busy"), "true");
    h.button("save-retry").click();
    await new Promise(setImmediate);
    assert.deepEqual(Object.assign({}, ...h.saved), { readingVoice: "Mỹ Duyên", readingRate: 1.5 });
    assert.equal(h.reader.status().readingSessionOnly, false);
    assert.equal(h.button("save-retry").hidden, true);
    assert.equal(h.reader.status().readingPlayback, "playing");
    assert.equal(h.clips[0].paused, false);
    assert.equal(h.requests.length, before);
});

test("A stale reading-rate rejection cannot replace the latest preference or its success state", async t => {
    const h = readingHarness();
    t.after(() => h.reader.dispose());
    await new Promise(setImmediate);
    let reject;
    h.S.chrome.storage.sync.set = data => {
        h.saved.push(data.readingRate);
        if (h.saved.length === 1) return new Promise((resolve, fail) => { reject = fail; });
        return Promise.resolve();
    };
    const speed = h.ui.querySelectorAll("select").find(s => s.className === "speed");
    for (const value of ["1.1", "1.4", "1.75"]) { speed.value = value; speed.change(); }
    reject(Error("old write"));
    await new Promise(setImmediate);
    assert.deepEqual(h.saved, [1.1, 1.75]);
    assert.equal(speed.value, "1.75");
    assert.equal(h.reader.status().readingSessionOnly, false);
    assert.equal(h.control("notice").textContent, "");
});

test("Reader reports in-flight, incomplete, failed and recovered translations without claiming narration", async () => {
    for (const partial of [false, true]) {
        const { R, S } = readerEnv(), { element: el } = readerDoc();
        S.removeEventListener = () => {};
        const source = el("div", el("p", "Planning and investing"));
        if (partial) source.append(el("p", "Một đoạn tiếng Việt"));
        let attempts = 0;
        const reader = R.mount(source, {
            title: () => "Article", auto: () => true, dead: () => false, dual: () => false,
            session: async () => ({}), explain: String, translate: async (_, batch) => {
                assert.equal(batch.length, 1);
                if (!attempts++) throw Error("offline");
                return { translations: ["Lập kế hoạch và đầu tư"] };
            }
        });
        assert.equal(reader.status().readingState, "translating");
        assert.equal(reader.status().busy, true);
        await new Promise(setImmediate);
        assert.equal(reader.status().readingState, partial ? "incomplete" : "error");
        assert.equal(reader.status().dub.on, false);
        assert.equal(reader.status().busy, false);
        reader.select("vi");
        await new Promise(setImmediate);
        assert.equal(reader.status().readingState, "ready");
        assert.equal(reader.status().xong, reader.status().tong);
        assert.equal(attempts, 2);
        reader.dispose();
    }
});

test("The article preset is Kim Thanh and changing it retires the old lookahead without touching video voices", async () => {
    const { ui, button, clips, requests, saved, reader } = readingHarness();
    await new Promise(setImmediate);
    const select = ui.querySelectorAll("select").find(s => s.className === "speaker");
    assert.equal(select.value, "Kim Thanh");
    button("play").click();
    await new Promise(setImmediate);
    assert.deepEqual(requests.map(r => r.voice), ["Kim Thanh", "Kim Thanh"]);
    select.value = "Mỹ Duyên";
    select.change();
    await new Promise(setImmediate);
    assert.deepEqual(plain(saved), [{ readingVoice: "Mỹ Duyên" }]);
    assert.equal(clips[0].paused, true);
    assert.deepEqual(requests.slice(-2).map(r => r.voice), ["Mỹ Duyên", "Mỹ Duyên"]);
    clips.at(-1).onended();
    await new Promise(setImmediate);
    assert.equal(requests.length, 4);
    reader.dispose();
});

test("Reading scripts preserve full paragraphs, punctuation and names, with no forced mid-unit stops on the prosody fixtures", () => {
    const { S } = env(["dub-planner.js", "dub-prosody.js", "dub-speech.js", "reading.js"], true);
    const R = S.CST_READING;
    const corpus = Object.values(require("./prosody-corpus.js")).flat().map(x => x[2].replace(/ [|/] /gu, " "));
    const heading = R.readingScript({ text: "A choice", speech: ["Một lựa chọn"] }, 0);
    assert.equal(heading.text, "Một lựa chọn.");
    assert.ok(Array.isArray(heading.breath));
    for (let i = 0; i < corpus.length; i++) {
        const s = corpus.slice(i, i + 5).join(" ");
        const chunks = R.speechChunks(s);
        assert.equal(chunks.join(" "), s);
        assert.ok(chunks.every(c => c.length <= 240));
        const gaps = S.CST_DUB_PROSODY.analyze(s).gaps;
        let offset = 0;
        for (const c of chunks.slice(0, -1)) {
            offset += c.split(" ").length;
            const g = gaps[offset - 1];
            assert.ok(!g.unit && !g.inWord && g.value >= 0, c);
        }
    }
    const sentence = "Mục tiêu của Nguyễn Văn An là dành được 25 triệu đồng, để dành cho chi phí học tập và đầu tư trong tương lai, ";
    const parts = R.speechChunks(sentence.repeat(6).trim());
    assert.equal(parts.join(" "), sentence.repeat(6).trim());
    assert.ok(parts.every(c => !/(Nguyễn|Nguyễn Văn|25|25 triệu)$/u.test(c)));
});

test("Coursera guards only untimed article audio at document start and accepts explicit native play", () => {
    const early = JSON.parse(read("manifest.json")).content_scripts.filter(e =>
        e.run_at === "document_start" && e.js.includes("reading.js"));
    assert.equal(early.length, 1);
    assert.deepEqual(early[0].matches, ["*://*.coursera.org/*"]);
    assert.notEqual(early[0].world, "MAIN");
    const { R } = readerEnv();
    let path = "/learn/course/supplement/unit/start", enabled = true;
    const map = {}, doc = {
        addEventListener(k, fn) { map[k] = fn; }, removeEventListener(k) { delete map[k]; }
    };
    const guard = R.protect(doc, () => path, () => enabled);
    const a = { tagName: "AUDIO", matches: () => true, pause() { this.paused = true; } };
    const play = () => { a.paused = false; map.play({ type: "play", target: a }); return !a.paused; };
    assert.equal(play(), false);
    assert.equal(play(), false, "late autoplay must stay silent");
    const button = { closest: k => k === "button" ? button : { querySelector: () => button } };
    map.click({ isTrusted: false, target: button });
    assert.equal(play(), false);
    map.click({ isTrusted: true, target: button });
    assert.equal(play(), true);
    assert.equal(guard.manual(a), true);
    path = "/learn/other/article/item/next";
    assert.equal(play(), false);
    guard.original(true);
    assert.equal(play(), true);
    guard.original(false);
    assert.equal(play(), false);
    enabled = false;
    assert.equal(play(), true);
    enabled = true;
    for (const kind of ["lecture", "quiz", "assignment"]) {
        path = "/learn/test/" + kind + "/id/name";
        assert.equal(play(), true);
    }
    guard.dispose();
    assert.deepEqual(Object.keys(map), []);
});

test("Opening or reloading an article immediately pauses native speech and starts Kim Thanh once", async () => {
    for (const withAudio of [true, true, false]) {
        const h = readingHarness(withAudio, { autoplay: true, nativePlaying: withAudio });
        assert.equal(h.native.paused, true);
        await new Promise(setImmediate);
        assert.equal(h.clips.length, 1);
        assert.equal(h.requests[0].voice, "Kim Thanh");
        assert.equal(h.button("play").textContent, "Tạm dừng");
        h.button("play").click();
        h.emit("visibilitychange");
        assert.equal(h.clips[0].paused, true);
        assert.equal(h.clips.length, 1);
        h.reader.dispose();
        assert.deepEqual(Object.keys(h.events), []);
    }
});

test("A background article waits for visibility and cancels on original mode or disposal", async () => {
    for (const action of ["activate", "original", "dispose"]) {
        const h = readingHarness(true, { autoplay: true, hidden: true, nativePlaying: true });
        await new Promise(setImmediate);
        assert.equal(h.native.paused, true);
        assert.equal(h.requests.length, 0);
        if (action === "original") h.reader.select("original");
        if (action === "dispose") h.reader.dispose();
        h.doc.hidden = false;
        h.events.visibilitychange?.();
        await new Promise(setImmediate);
        assert.equal(h.clips.length, action === "activate" ? 1 : 0);
        if (action !== "dispose") h.reader.dispose();
    }
});

test("Autoplay denial preserves the translated take and retries in the click without playing English", async () => {
    const h = readingHarness(true, { autoplay: true, blocked: true });
    await new Promise(setImmediate);
    assert.equal(h.requests.length, 1);
    assert.equal(h.button("play").textContent, "Nghe tiếng Việt");
    assert.match(h.ui.textContent, /Chrome cần bạn/);
    assert.doesNotMatch(h.ui.textContent, /Kiểm tra VieNeu/);
    h.button("play").click();
    assert.equal(h.clips[0].paused, false);
    await new Promise(setImmediate);
    assert.equal(h.native.paused, true);
    assert.equal(h.clips.length, 1);
    assert.equal(h.requests.length, 2, "only the next passage is synthesized");
    h.reader.dispose();
});

function discussionFixture() {
    const { doc, element: el } = readerDoc();
    const source = el("div", el("h1", "Introduce yourself"), el("p", "Optionally, share a professional goal."));
    const draft = el("div", "A private draft that must never leave the editor.");
    const post = el("div", el("p", "A reply from another learner. ".repeat(20)));
    const box = {
        querySelectorAll: sel => sel.includes(":scope > div > span > .rc-CML") ? [source] : [],
        querySelector: sel => sel.includes("textbox") ? draft : null
    };
    source.closest = post.closest = () => null;
    source.compareDocumentPosition = other => other === draft ? 4 : 2;
    doc.querySelectorAll = sel => sel.includes('data-testid="DiscussionPrompt"') ? [box] :
        sel.includes("cml-viewer") ? [post, source] : [];
    return { doc, source, box, post, draft };
}

test("Discussion prompts only use the instructor CML before the editor, never arbitrary articles or longer replies", () => {
    const { R } = readerEnv(), { doc, source, box, post } = discussionFixture();
    const path = "/learn/any-course/discussionPrompt/any-item/topic";
    assert.equal(R.find(doc, path), source);
    assert.equal(R.find(doc, "/learn/other/discussionprompt/xyz/start"), source);
    assert.equal(R.find(doc, "/learn/other/discussion/topic"), null);
    assert.equal(R.find(doc, "/learn/other/quiz/xyz/discussionPrompt/mixed"), null);
    source.compareDocumentPosition = () => 2;
    assert.equal(R.find(doc, path), null);
    source.compareDocumentPosition = () => 4;
    source.closest = () => post;
    assert.equal(R.find(doc, path), null);
    source.closest = () => null;
    box.querySelectorAll = () => [source, post];
    assert.equal(R.find(doc, path), null);
    box.querySelectorAll = () => [];
    assert.equal(R.find(doc, path), null);
});

test("Discussion instructions and cache entries stay separate and use the requested Gemini model for every tier", async () => {
    const { sandbox: bg } = require("./bg-env.js").bgEnv();
    const request = { reading: true, discussionPrompt: true, sentences: ["Share an example."],
        context: { topic: "Planning", prevSource: "Optional topics", nextSource: "How to respond" } };
    const ordinary = { ...request, discussionPrompt: false };
    const { sys, user } = bg.buildUnitPrompt(request);
    assert.match(sys, /tự chọn/);
    assert.match(sys, /Không trả lời thay/);
    for (const s of Object.values(request.context)) assert.ok(user.includes(s));
    assert.notEqual(await bg.unitCacheKey(request, "same"), await bg.unitCacheKey(ordinary, "same"));
    for (const tier of ["cheap", "strong"]) {
        const [id] = bg.unitModels(request, tier, {}, () => false);
        assert.equal(id, "gemini-3.1-flash-lite");
        assert.equal(bg.unitModels(request, tier, {}, model => model === id).length, 0);
    }
});

test("An audio-free discussion sends only the prompt and course context, leaving the answer untouched", async () => {
    const { S, call } = readerEnv(true);
    const { doc, source, draft } = discussionFixture();
    const before = draft.textContent;
    S.location.pathname = "/learn/business-finance/discussionPrompt/any-id/intro";
    S.location.href = "https://www.coursera.org" + S.location.pathname;
    S.document.title = "Introduce yourself | Coursera";
    S.document.querySelectorAll = doc.querySelectorAll;
    S.removeEventListener = () => {};
    S.innerHeight = 800;
    const messages = [];
    S.chrome.runtime.sendMessage = (m, cb) => {
        if (m.action === "translateUnit") messages.push(m);
        cb?.({ ok: true, engine: "gemini", fromCache: true,
            translations: ["Giới thiệu bản thân", "Bạn có thể chia sẻ một mục tiêu nghề nghiệp nếu muốn."] });
    };
    call("state.autoTranslate = false; startCourseReader(); signalCourseReady()");
    const result = await call('translateFromPopup({dualMode: false}, "coursera")');
    await new Promise(setImmediate);
    assert.equal(result.status, "success");
    assert.equal(messages.length, 1);
    assert.equal(messages[0].discussionPrompt, true);
    assert.equal(messages[0].reading, true);
    assert.deepEqual(plain(messages[0].source), ["Introduce yourself", "Optionally, share a professional goal."]);
    assert.match(messages[0].context.topic, /business finance/);
    assert.doesNotMatch(JSON.stringify(messages), /private draft|another learner/);
    assert.match(source.host.shadow.textContent, /nếu muốn/);
    assert.equal(draft.textContent, before);
    call("courseReader.dispose()");
});

test("Speech tempo preserves pitch, amplitude, tail and requested duration at fractional reading speeds", () => {
    const { speechTempo } = require("../dub-audio.js");
    for (const sr of [16000, 24000, 48000]) {
        const samples = Float32Array.from({ length: sr + 71 }, (_, i) => .5 * Math.sin(2 * Math.PI * 210 * i / sr));
        assert.equal(speechTempo(samples, sr, 1), samples);
        for (const rate of [.75, 1.1, 1.25, 1.4, 1.5, 1.75, 2]) {
            const out = speechTempo(samples, sr, rate);
            assert.equal(out.length, Math.round(samples.length / rate));
            assert.equal(out.at(-1), samples.at(-1));
            let crossings = 0, peak = 0;
            for (let i = 1; i < out.length; i++) {
                if (out[i - 1] <= 0 && out[i] > 0) crossings++;
                peak = Math.max(peak, Math.abs(out[i]));
            }
            assert.ok(peak <= .5 && peak >= .49);
            assert.ok(Math.abs(crossings * sr / out.length - 210) < 4, "pitch at " + rate);
        }
    }
});

function pcmReader({ native = false, hold = 0 } = {}) {
    const { R, S } = readerEnv();
    const A = S.CST_DUB_AUDIO = require("../dub-audio.js");
    const samples = Float32Array.from({ length: 24000 }, (_, i) => .3 * Math.sin(i / 5));
    const result = { audio: Buffer.from(A.encodeWav(samples, 16000)).toString("base64") };
    const nodes = [], requests = [], clips = [];
    const ctx = {
        currentTime: 0, state: native ? "suspended" : "running",
        async close() { this.state = "closed"; },
        createBuffer(_, length) { return { length, copyToChannel(data) { assert.equal(data.length, length); } }; },
        createGain() {
            return { connect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} } };
        },
        createBufferSource() {
            return { connect() {}, start(_, offset) { this.offset = offset; nodes.push(this); }, stop() { this.stopped = true; } };
        }
    };
    S.AudioContext = class { constructor() { return ctx; } };
    S.Blob = Blob;
    S.Audio = class {
        constructor(url) {
            this.url = url;
            this.duration = 1.5 / voice.rate;
            this.currentTime = 0;
            this.paused = true;
            clips.push(this);
        }
        async play() { this.paused = false; }
        pause() { this.paused = true; }
        removeAttribute() {}
        load() {}
    };
    S.CST_DUB_PLAN = { adaptForSpeech: s => s };
    S.CST_DUB_SPEECH = { vieneuText: s => s };
    let release;
    const voice = R.narrator({
        rows: ["Một", "Hai", "Ba", "Bốn", "Năm"].map(value => ({ value })),
        live: () => true, notify() {}, media: () => [], settings: async () => ({}),
        send: async req => {
            if (req.action !== "synthesizeSpeech") return;
            requests.push(req.text);
            if (requests.length === hold) await new Promise(r => { release = r; });
            return result;
        }
    });
    voice.setRate(1.5);
    voice.toggle();
    return { voice, ctx, nodes, clips, requests, release: () => release() };
}

test("PCM reader buffers three future takes, switches rate on the source clock and resumes without repeating synthesis", async () => {
    const { voice, ctx, nodes, requests } = pcmReader();
    await new Promise(setImmediate);
    assert.equal(voice.state, "playing");
    assert.deepEqual(requests, ["Một", "Hai", "Ba", "Bốn"]);
    assert.equal(nodes[0].buffer.length, 16000);
    ctx.currentTime = .25;
    voice.setRate(1.25);
    assert.ok(nodes[0].stopped);
    assert.equal(nodes[1].buffer.length, 19200);
    assert.equal(nodes[1].offset, .3);
    ctx.currentTime = .5;
    voice.toggle();
    assert.equal(voice.state, "paused");
    voice.setRate(1.75);
    voice.toggle();
    await new Promise(setImmediate);
    assert.ok(Math.abs(nodes[2].offset * 1.75 - .6875) < .0001);
    assert.equal(requests.length, 4);
    nodes[2].onended();
    await new Promise(setImmediate);
    assert.equal(voice.index, 1);
    assert.equal(nodes[3].buffer.length, Math.round(24000 / 1.75));
    assert.deepEqual(requests, ["Một", "Hai", "Ba", "Bốn", "Năm"]);
    voice.stop();
    assert.ok(nodes[3].stopped);
    assert.equal(ctx.state, "closed");
});

test("Seeking during a cold title bypasses the stale take and retires its warm-up", async () => {
    const { voice, nodes, release, requests } = pcmReader({ hold: 2 });
    await new Promise(setImmediate);
    assert.equal(voice.state, "loading");
    voice.jump(4);
    await new Promise(setImmediate);
    release();
    await new Promise(setImmediate);
    assert.deepEqual(requests, ["Một", "Hai", "Năm"]);
    assert.equal(nodes.length, 1);
    assert.equal(voice.index, 4);
    nodes[0].onended();
    assert.equal(voice.state, "ended");
    voice.stop();
});

test("Suspended Web Audio plays the processed WAV at unity speed and retains original timing", async () => {
    const { voice, clips, nodes } = pcmReader({ native: true });
    await new Promise(setImmediate);
    assert.equal(nodes.length, 0);
    assert.equal(clips[0].playbackRate, 1);
    const wav = await (await fetch(clips[0].url)).arrayBuffer();
    assert.equal(require("../dub-audio.js").decodeWav(wav).samples.length, 16000);
    // The fifth, unbuffered take still has an estimated length.
    assert.equal(voice.times(.2).elapsed, 1.5);
    assert.equal(voice.times(.8).elapsed, 6);
    voice.stop();
});

test("Native WAV switches use the original, preserve the fraction and do not resume paused speech", async () => {
    const { voice, clips, requests } = pcmReader({ native: true });
    await new Promise(setImmediate);
    const first = clips[0];
    first.currentTime = .25;
    voice.setRate(1.25);
    await new Promise(setImmediate);
    const second = clips.at(-1);
    assert.ok(first.paused && !second.paused);
    assert.equal(second.playbackRate, 1);
    assert.equal(second.currentTime, .3);
    assert.equal(voice.cursor, .05);
    const A = require("../dub-audio.js");
    const rendered = async el => A.decodeWav(await (await fetch(el.url)).arrayBuffer()).samples;
    const out = await rendered(second);
    assert.equal(out.length, 19200);
    voice.toggle();
    voice.setRate(1);
    await new Promise(setImmediate);
    const original = clips.at(-1);
    assert.equal(voice.state, "paused");
    assert.ok(original.paused);
    assert.equal(original.currentTime, .375);
    const pcm = await rendered(original);
    assert.equal(pcm.length, 24000);
    const expected = A.decodeWav(A.encodeWav(A.speechTempo(pcm, 16000, 1.25), 16000)).samples;
    assert.deepEqual(out, expected);
    voice.toggle();
    await new Promise(setImmediate);
    assert.ok(!original.paused);
    assert.deepEqual(requests, ["Một", "Hai", "Ba", "Bốn"]);
    original.onended();
    await new Promise(setImmediate);
    assert.equal(voice.index, 1);
    assert.equal(requests.at(-1), "Năm");
    voice.stop();
});

test("All reader speeds preserve paused content position in PCM and native WAV playback", async () => {
    for (const native of [false, true]) {
        const { voice, ctx, clips, nodes, requests } = pcmReader({ native });
        await new Promise(setImmediate);
        if (native) clips[0].currentTime = .25;
        else ctx.currentTime = .25;
        voice.toggle();
        const cursor = voice.cursor, sent = requests.length, started = nodes.length;
        assert.equal(cursor, .05);
        for (const rate of [1, 1.25, 1.5, 1.75, 2, .75, 1.1, 1.4]) {
            voice.setRate(rate);
            await new Promise(setImmediate);
            assert.equal(voice.state, "paused");
            assert.equal(voice.rate, rate);
            assert.ok(Math.abs(voice.cursor - cursor) < 1e-7);
            assert.equal(requests.length, sent);
            assert.equal(nodes.length, started);
            assert.ok(clips.every(c => c.paused));
        }
        voice.stop();
    }
});

test("Native title warm-up can be stopped while the next phrase is pending", async () => {
    const { voice, clips, release } = pcmReader({ native: true, hold: 2 });
    await new Promise(setImmediate);
    assert.equal(voice.state, "loading");
    assert.ok(clips[0].paused);
    voice.stop();
    release();
    await new Promise(setImmediate);
    assert.equal(voice.state, "idle");
    assert.equal(clips.length, 1);
    assert.ok(clips[0].paused);
});
