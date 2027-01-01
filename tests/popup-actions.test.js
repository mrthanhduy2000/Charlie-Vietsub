// popup.js: the Settings link fallbacks, the shortcut hint, "forget audio", and the activation errors.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

function popup({ url = "https://www.youtube.com/watch?v=abc", chromeOver = {}, sync = {}, loadShortcuts = true, tabMessage } = {}) {
    const els = new Map();
    const made = [];
    const mk = id => {
        const handlers = {}, cls = new Set(), kids = [];
        return {
            id, hidden: false, textContent: "", innerHTML: "", checked: false, disabled: false, style: {}, dataset: {}, className: "",
            classList: { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), toggle: (c, on = !cls.has(c)) => (on ? cls.add(c) : cls.delete(c), on), contains: c => cls.has(c) },
            addEventListener: (t, f) => { handlers[t] = f; }, handlers, setAttribute() {}, getAttribute: () => null,
            querySelector: () => el(`${id} >`), querySelectorAll: () => [], appendChild(k) { kids.push(k); }, kids,
            replaceChildren(...a) { kids.length = 0; a.forEach(x => kids.push(x)); },
            append(...a) { a.forEach(x => kids.push(x)); }
        };
    };
    const el = id => { if (!els.has(id)) els.set(id, mk(id)); return els.get(id); };
    const ready = [], opened = [], created = [], injected = [];
    const sandbox = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: (f, ms) => setTimeout(f, (ms || 0) / 100), clearTimeout, setInterval: () => 0, clearInterval() {},
        Promise, Math, JSON, Date, URLSearchParams,
        open: (...a) => opened.push(a),
        document: {
            addEventListener: (t, f) => { if (t === "DOMContentLoaded") ready.push(f); },
            getElementById: el, querySelector: s => el(s), querySelectorAll: () => [],
            createElement: tag => { const e = mk("new:" + tag); made.push(e); return e; }, body: el("body")
        },
        chrome: {
            storage: { sync: { get: async d => ({ ...d, ...sync }), set: async () => {} }, onChanged: { addListener() {} } },
            tabs: {
                query: async () => [{ id: 7, url }],
                sendMessage: tabMessage || (async (id, m) => (m.method === "getStatus" ? null : { ok: true })),
                create: o => created.push(o)
            },
            scripting: { executeScript: async o => { injected.push(o); } },
            runtime: {
                lastError: null, sendMessage: (m, cb) => cb && cb({ ok: false }), getURL: p => "chrome-extension://x/" + p, openOptionsPage: cb => cb && cb(),
                getManifest: () => ({ version: "x", content_scripts: [{ js: ["content.js"] }] })
            },
            ...chromeOver
        }
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    if (loadShortcuts) vm.runInContext(read("shortcuts.js"), sandbox);
    vm.runInContext(read("popup.js"), sandbox);
    return { el, made, opened, created, injected, sandbox, run: () => ready[0]() };
}

test("settings link: openOptionsPage, then tabs.create, then window.open, then the error path", async () => {
    const a = popup();
    await a.run();
    a.el("headerSettingsBtn").handlers.click({ preventDefault() {} });
    assert.equal(a.created.length, 0, "openOptionsPage worked, nothing else was needed");

    const b = popup();
    b.sandbox.chrome.runtime.openOptionsPage = cb => { b.sandbox.chrome.runtime.lastError = { message: "x" }; cb(); };
    await b.run();
    b.el("headerSettingsBtn").handlers.click({ preventDefault() {} });
    assert.equal(b.created[0].url, "chrome-extension://x/options.html", "lastError falls back to a new tab");

    const c = popup();
    delete c.sandbox.chrome.runtime.openOptionsPage;
    await c.run();
    c.el("headerSettingsBtn").handlers.click({ preventDefault() {} });
    assert.equal(c.created.length, 1);

    const d = popup();
    delete d.sandbox.chrome.runtime.openOptionsPage;
    delete d.sandbox.chrome.tabs.create;
    await d.run();
    d.el("headerSettingsBtn").handlers.click({ preventDefault() {} });
    assert.deepEqual([...d.opened[0]], ["options.html", "_blank"]);

    const e = popup();
    e.sandbox.chrome.runtime.openOptionsPage = () => { throw new Error("boom"); };
    e.sandbox.chrome.tabs.create = () => { throw new Error("boom2"); };
    await e.run();
    e.el("headerSettingsBtn").handlers.click({ preventDefault() {} });
    assert.equal(e.opened.length, 1, "every route failed: the last resort opens the page");
});

test("shortcut hint: a pointer to Settings when none is set, the keys when some are", async () => {
    const none = popup();
    await none.run();
    const hint = none.el("shortcutHint");
    assert.equal(hint.kids.length, 2, "text and the 'set shortcuts' button");
    const btn = none.made.find(m => m.textContent === "Đặt phím tắt");
    assert.ok(btn, "the link button exists");
    btn.handlers.click();

    const SC = require("../shortcuts.js");
    const some = popup({ sync: { [SC.KEY]: { "bat-tat-phu-de": { code: "KeyS", alt: true }, "bat-tat-long-tieng": { code: "KeyD", alt: true } } } });
    await some.run();
    const kids = some.el("shortcutHint").kids;
    assert.equal(kids[0], "Phím tắt: ");
    assert.ok(kids.includes(" · "), "two shortcuts are separated");
    assert.ok(some.made.filter(m => m.textContent).length >= 2, "one <kbd> per shortcut");
    assert.ok(kids.some(k => typeof k === "string" && k.includes("phụ đề")));
});

test("forget audio: reports the count, the page's error, or that dubbing is off", async () => {
    const run = async reply => {
        const P = popup({ tabMessage: async (id, m) => { if (m.method === "getStatus") return null; if (reply instanceof Error) throw reply; return reply; } });
        await P.run();
        await P.el("forgetAudio").handlers.click();
        return P.el("status").textContent;
    };
    assert.match(await run({ ok: true, removed: 12 }), /Đã xóa 12 đoạn audio/);
    assert.equal(await run({ ok: false, error: "Không có video" }), "Không có video");
    assert.equal(await run(null), "Chưa bật lồng tiếng trên tab này.");
    assert.equal(await run(new Error("no receiver")), "Chưa bật lồng tiếng trên tab này.");
});

test("translate button: a page that blocks scripts, a dead tab, and an unknown error each get a plain message", async () => {
    const attempt = async (url, { sendFails, injectFails }) => {
        const P = popup({
            url,
            tabMessage: async (id, m) => { if (m.method === "getStatus") return null; if (sendFails) throw new Error(sendFails); return { status: "ok" }; },
            chromeOver: { scripting: { executeScript: async () => { if (injectFails) throw new Error(injectFails); } } }
        });
        await P.run();
        await P.el("translateBtn").handlers.click();
        return P;
    };
    let P = await attempt("chrome://extensions", {});
    assert.match(P.el("status").textContent, /Hãy mở một trang có video/);
    P = await attempt("https://www.youtube.com/watch?v=a", { sendFails: "no receiver", injectFails: "Cannot access contents of the page" });
    assert.match(P.el("status").textContent, /không cho tiện ích chạy/);
    P = await attempt("https://www.youtube.com/watch?v=a", { sendFails: "no receiver", injectFails: "Receiving end does not exist" });
    assert.match(P.el("status").textContent, /Tải lại trang \(F5\)/);
    P = await attempt("https://example.com/v", { sendFails: "no receiver", injectFails: "weird failure" });
    assert.equal(P.el("status").textContent, "Không thể kích hoạt: weird failure");
    P = await attempt("https://example.com/v", { sendFails: "no receiver", injectFails: "" });
    assert.equal(P.el("status").textContent, "Không thể kích hoạt: no receiver", "scripts injected, the retry failed too");
});

test("translate button: when the first message fails the scripts are injected and the message is sent again", async () => {
    let first = true;
    const P = popup({
        tabMessage: async (id, m) => { if (m.method === "getStatus") return null; if (first) { first = false; throw new Error("no receiver"); } return { status: "ok" }; }
    });
    await P.run();
    await P.el("translateBtn").handlers.click();
    assert.deepEqual(P.injected.map(i => i.world || "iso"), ["MAIN", "iso"], "the YouTube bridge first, then the content scripts");
    assert.deepEqual([...P.injected[1].files], ["content.js"]);
    assert.match(P.el("status").textContent, /Đang xử lý/);
    await tick(40);
});

test("the popup budget meter includes daily usage retained after a reset", async () => {
    const P = popup();
    P.sandbox.chrome.runtime.sendMessage = (m, cb) => cb(m.action === "costStats"
        ? { ok: true, day: { trUsd: 0 }, budget: { spentDay: 3, dailyBudget: 4 } }
        : { ok: false });
    await P.run();
    assert.match(P.el("costToday").innerHTML, /width:75%/);
});

test("a storage read failure leaves the popup usable without exposing unsaved defaults", async () => {
    const P = popup();
    P.sandbox.chrome.storage.sync.get = async () => { throw new Error("storage"); };
    await P.run();
    assert.match(P.el("status").textContent, /Chưa đọc được/);
    for (const id of ["dualMode", "dubbingMode", "originalFirst"]) assert.equal(P.el(id).disabled, true);
    assert.equal(typeof P.el("headerSettingsBtn").handlers.click, "function");
});

test("a rejected setting restores the saved value without bypassing the worker", async () => {
    const P = popup({ sync: { dualMode: false } });
    let directWrites = 0;
    P.sandbox.chrome.storage.sync.set = async () => { directWrites++; };
    await P.run();
    P.el("dualMode").checked = true;
    P.el("dualMode").handlers.change();
    await tick(10);
    assert.equal(P.el("dualMode").checked, false);
    assert.equal(P.el("originalFirst").disabled, true);
    assert.match(P.el("status").textContent, /Chưa lưu/);
    assert.equal(directWrites, 0);
});

test("toggling dubbing refreshes VieNeu readiness immediately and sends settingsPatch", async () => {
    const patches = [];
    const P = popup({
        sync: { geminiApiKey: "AIza-key", useAi: true, dubEnabled: true },
        chromeOver: {
            runtime: {
                lastError: null,
                sendMessage: (m, cb) => {
                    if (m.action === "settingsPatch") { patches.push(m.values); return cb && cb({ ok: true }); }
                    if (m.action === "localTtsStatus") return cb && cb({ ok: true, running: false });
                    return cb && cb({ ok: false });
                },
                getURL: p => "chrome-extension://x/" + p,
                openOptionsPage: cb => cb && cb(),
                getManifest: () => ({ version: "x", content_scripts: [{ js: ["content.js"] }] })
            }
        }
    });
    await P.run();
    await tick(10);
    assert.equal(P.el("readyHint").hidden, false, "warns when VieNeu is stopped and dubbing is on");
    assert.match(P.el("readyText").textContent, /VieNeu chưa chạy/);

    // Turning dubbing off clears the VieNeu warning immediately
    P.el("dubbingMode").checked = false;
    P.el("dubbingMode").handlers.change();
    await tick(10);
    assert.equal(P.el("readyHint").hidden, true, "VieNeu warning clears when dubbing is turned off");
    assert.deepEqual(patches.map(p => p.dubEnabled), [false]);

    // Turning dualMode on sends both dualMode and subStyle.mode through settingsPatch
    P.el("dualMode").checked = true;
    P.el("dualMode").handlers.change();
    assert.deepEqual(JSON.parse(JSON.stringify(patches.at(-1))), { dualMode: true, subStyle: { mode: "dual" } });
});

test("a double click on Stop sends a single off-only command", async () => {
    const commands = [];
    const P = popup({ tabMessage: async (id, m) => {
        if (m.method === "getStatus") return { active: !commands.length, busy: false };
        if (m.method === "phimTat") commands.push(m);
        return { ok: true, on: false };
    } });
    await P.run();
    const button = P.el("stopBtn");
    await Promise.all([button.handlers.click(), button.handlers.click()]);
    assert.equal(commands.length, 1);
    assert.equal(commands[0].onlyOff, true);
    assert.equal(button.disabled, false);
    assert.equal(button.hidden, true);
});

test("starting translation from an idle popup begins live progress polling, and stopping hides the now card", async () => {
    let stage = 0;
    const statuses = [
        null,
        { site: "youtube", title: "Demo Talk", active: true, busy: true, dub: { on: false }, xong: 2, tong: 5 },
        { site: "youtube", title: "Demo Talk", active: true, busy: false, dub: { on: false }, xong: 5, tong: 5 },
        { site: "youtube", title: "Demo Talk", active: false, busy: false, dub: { on: false }, xong: 0, tong: 0 }
    ];
    const P = popup({
        tabMessage: async (id, m) => {
            if (m.method === "getStatus") return statuses[Math.min(stage, statuses.length - 1)];
            if (m.method === "translate") { stage = 1; return { status: "ok" }; }
            if (m.method === "phimTat" && m.command === "bat-tat-phu-de") { stage = 3; return { ok: true, on: false }; }
            return { ok: true };
        }
    });
    await P.run();
    assert.equal(P.el("nowCard").hidden || !P.el("nowTitle").textContent, true);
    await P.el("translateBtn").handlers.click();
    await tick(10);
    assert.equal(P.el("nowCard").hidden, false, "nowCard appears after starting translation");
    assert.equal(P.el("nowCount").textContent, "Đã dịch 2/5 đoạn");
    stage = 2;
    await tick(25);
    assert.equal(P.el("nowCount").textContent, "Đã dịch xong", "progress loop ran after clicking translate");
    assert.equal(P.el("stopBtn").hidden, false);

    await P.el("stopBtn").handlers.click();
    assert.equal(P.el("stopBtn").hidden, true);
    assert.equal(P.el("nowCard").hidden, true, "stopping subtitles hides the stale nowCard");
    assert.equal(P.el("btnLabel").textContent, "Bắt đầu dịch video");
});

test("the popup requests a new translation only for an active page and rejects missing responses", async () => {
    for (const active of [false, true]) {
        let request;
        const p = popup({
            url: "https://www.coursera.org/learn/demo/lecture/example",
            tabMessage: async (id, msg) => {
                if (msg.method === "getStatus") return { site: "coursera", active, busy: false };
                request = msg;
                return undefined;
            }
        });
        await p.run();
        await p.el("translateBtn").handlers.click();
        assert.equal(request.retranslate, active);
        assert.match(p.el("status").textContent, /chưa xác nhận/);
        assert.equal(p.el("translateBtn").classList.contains("is-success"), false);
    }
});

test("a double click sends only one retranslation request", async () => {
    let requests = 0;
    const p = popup({ sync: { geminiApiKey: "test-key" }, tabMessage: async (id, msg) => {
        if (msg.method === "getStatus") return { active: true };
        requests++;
        return { status: "success" };
    } });
    await p.run();
    const btn = p.el("translateBtn");
    assert.match(btn.title, /chi phí/);
    await Promise.all([btn.handlers.click(), btn.handlers.click()]);
    await btn.handlers.click();
    assert.equal(requests, 1);
});

test("diagnostics copy only allowlisted fields on click without further page or worker calls", async () => {
    const secret = "private.example/AIzaSECRET";
    const status = {
        site: "youtube", active: true, busy: false, xong: 5, tong: 5,
        title: secret, url: secret, host: secret, text: secret, geminiApiKey: secret,
        dub: { on: true, provider: "vieneu", health: secret, voice: secret, reason: secret, error: secret, warn: true }
    };
    const writes = [];
    let calls = 0;
    const p = popup({ tabMessage: async () => { calls++; return status; } });
    p.sandbox.chrome.runtime.getManifest = () => ({ version: "3.3.3" });
    p.sandbox.chrome.runtime.sendMessage = (m, cb) => { calls++; cb({ ok: false }); };
    p.sandbox.navigator = { clipboard: { writeText: async text => writes.push(text) } };
    await p.run();
    await tick();
    const btn = p.el("copyDiagnostics");
    assert.equal(btn.hidden, false);
    assert.equal(writes.length, 0);
    const before = calls;
    await btn.handlers.click();
    assert.equal(calls, before);
    assert.deepEqual(JSON.parse(writes[0]), {
        version: "3.3.3", site: "youtube", active: true, busy: false, translated: 5, total: 5,
        dub: { on: true, provider: "vieneu", live: false, fallback: false, warning: true, budgetBlocked: false }
    });
    status.site = status.xong = status.dub.provider = secret;
    await btn.handlers.click();
    assert.ok(writes.every(text => !text.includes(secret)));
    p.sandbox.navigator.clipboard.writeText = async () => { throw new Error(secret); };
    await btn.handlers.click();
    assert.match(p.el("status").textContent, /Chưa chép được/);
    assert.ok(!p.el("status").textContent.includes(secret));
    const idle = popup();
    await idle.run();
    assert.equal(idle.el("copyDiagnostics").hidden, true);
});

test("popup readiness distinguishes stored keys, system speech, possible fallback and disabled voice", async () => {
    for (const mode of ["live", "fallback", "wait", "subtitles"]) {
        const p = popup({
            sync: { geminiApiKey: "unverified", dubSystemFallback: mode !== "wait", costMode: mode === "subtitles" ? mode : "balanced" },
            tabMessage: async () => ({ active: true, dub: { on: mode === "live", live: mode === "live" } })
        });
        p.sandbox.chrome.runtime.sendMessage = (m, cb) => cb(m.action === "localTtsStatus" ? { running: false } : {});
        await p.run();
        await tick();
        const labels = p.el("readySteps").kids.map(el => el.textContent).join(" ");
        assert.match(labels, /Đã lưu khóa Gemini/);
        assert.doesNotMatch(labels, /Gemini sẵn sàng/);
        if (mode === "live") assert.match(labels, /Đang dùng giọng trình duyệt/);
        if (mode === "fallback") assert.match(p.el("readyText").textContent, /trình duyệt sẽ đọc thay/);
        if (mode === "wait") assert.match(p.el("readyText").textContent, /chờ máy chủ/);
        if (mode === "subtitles") assert.doesNotMatch(labels, /VieNeu/);
    }
});


test("unsupported tabs explain how to start and leave settings accessible", async () => {
    for (const url of ["chrome://settings", "chrome-extension://x/options.html", "https://chromewebstore.google.com/detail/item", "file:///tmp/sample.pdf"]) {
        const view = popup({ url });
        await view.run();
        assert.equal(view.el("translateBtn").disabled, true);
        assert.equal(view.el("tabHint").hidden, false);
        assert.match(view.el("liveStatusText").textContent, /không hỗ trợ/);
        assert.equal(view.el("headerSettingsBtn").disabled, false);
    }
});

test("popup separates offline status, retry cost and shortcuts and returns focus after Escape", async () => {
    const callbacks = {};
    const view = popup({ sync: { geminiApiKey: "test-key" }, url: "https://example.com/course?source=coursera.org",
        tabMessage: async () => ({ active: true, busy: false, tong: 7, xong: 7 }) });
    view.sandbox.navigator = { onLine: false };
    view.sandbox.addEventListener = (name, handler) => { callbacks[name] = handler; };
    await view.run();
    assert.equal(view.el("btnLabel").textContent, "Dịch lại video");
    assert.equal(view.el("translateBtn").disabled, false);
    assert.equal(view.el("connectionHint").hidden, false);
    assert.equal(view.el("retryHint").hidden, true);
    view.sandbox.navigator.onLine = true;
    callbacks.online();
    assert.equal(view.el("connectionHint").hidden, true);
    assert.equal(view.el("retryHint").hidden, false);
    view.el("shortcutHint").kids[1].handlers.click();
    assert.equal(view.created[0].url, "chrome-extension://x/options.html#shortcutList");
    let prevented = false, focused = false;
    const tools = view.el("supportTools");
    tools.querySelector = () => ({ focus() { focused = true; } });
    tools.open = true;
    tools.handlers.keydown({ key: "Escape", preventDefault() { prevented = true; } });
    assert.ok(prevented && focused && !tools.open);
});

test("caption order radios follow synced changes and recover the confirmed order after a rejected write", async () => {
    const view = popup({ sync: { dualMode: true, originalFirst: false } });
    let sync, confirm;
    const sent = [];
    view.sandbox.chrome.storage.onChanged.addListener = callback => { sync = callback; };
    view.sandbox.chrome.runtime.sendMessage = (m, cb) => {
        if (m.action !== "settingsPatch") return cb({ ok: false });
        sent.push(m.values);
        confirm = cb;
    };
    await view.run();
    const vi = view.el("viFirst"), original = view.el("originalFirst");
    assert.ok(vi.checked && !original.checked && !vi.disabled);
    original.checked = true;
    original.handlers.change();
    assert.ok(!vi.checked && original.checked);
    confirm({ ok: false });
    await tick();
    assert.ok(vi.checked && !original.checked);
    assert.match(view.el("status").textContent, /Chưa lưu/);
    sync({ originalFirst: { newValue: true } }, "sync");
    assert.ok(!vi.checked && original.checked);
    vi.checked = true;
    vi.handlers.change();
    confirm({ ok: true });
    await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ originalFirst: true }, { originalFirst: false }]);
    sync({ dualMode: { newValue: false } }, "sync");
    assert.ok(vi.disabled && original.disabled);
    assert.equal(view.el("subOptionsWrapper").classList.contains("expanded"), false);
});

test("voice settings and existing shortcuts have direct destinations; a reading keeps its own voice", async () => {
    const SC = require("../shortcuts.js");
    const view = popup({ sync: { [SC.KEY]: { "bat-tat-phu-de": { code: "KeyS", alt: true } } } });
    await view.run();
    view.el("voiceSettings").handlers.click();
    const edit = view.made.find(item => item.textContent === "Sửa phím tắt");
    edit.handlers.click();
    assert.deepEqual(view.created.map(tab => tab.url), [
        "chrome-extension://x/options.html#tab-dubbing", "chrome-extension://x/options.html#shortcutList"
    ]);
    const reading = popup({ url: "https://www.coursera.org/learn/demo",
        tabMessage: async () => ({ reading: true, active: true, xong: 20, tong: 20 }) });
    await reading.run();
    assert.equal(reading.el("voiceSettings").hidden, true);
    assert.equal(reading.el("dubLabel").textContent, "Lồng tiếng video");
    assert.equal(reading.el("nowPercent").textContent, "100%");
    assert.equal(reading.el("nowProgress").classList.contains("complete"), true);
    assert.equal(reading.el("btnLabel").textContent, "Dịch lại bài đọc");
});

test("a busy reader blocks paid work but still lets the viewer return to the original", async () => {
    const commands = [];
    let state = {
        site: "coursera", reading: true, readingState: "translating", active: true, busy: true,
        readingPlayback: "playing", readingPosition: 2, xong: 3, tong: 20, dub: { on: true, voice: "Kim Thanh" }
    };
    const p = popup({ sync: { geminiApiKey: "test-key" }, tabMessage: async (id, message) => {
        if (message.method === "getStatus") return state;
        commands.push(message);
        state = { ...state, readingState: "original", active: false, busy: false, readingPlayback: "idle", dub: { on: false } };
        return { ok: true, on: false };
    } });
    await p.run();
    assert.equal(p.el("translateBtn").disabled, true);
    assert.equal(p.el("retryHint").hidden, true);
    assert.equal(p.el("nowPercent").textContent, "15%");
    assert.match(p.el("nowState").textContent, /Đang dịch.*Đang nghe/);
    assert.match(p.el("nowVoice").textContent, /Kim Thanh.*2\/20/);
    assert.equal(p.el("quickAudio").hidden, true);
    assert.equal(p.el("stopBtn").hidden, false);
    await p.el("translateBtn").handlers.click();
    assert.equal(commands.length, 0);
    await p.el("stopBtn").handlers.click();
    assert.equal(commands.length, 1);
    assert.equal(commands[0].onlyOff, true);
    assert.equal(p.el("translateBtn").disabled, false);
    assert.equal(p.el("stopBtn").hidden, true);
    assert.match(p.el("nowState").textContent, /bài gốc/);
});

test("a waiting reader rechecks status; an incomplete or failed reader resumes only missing paragraphs", async () => {
    for (const phase of ["error", "incomplete"]) {
        const sent = [];
        let state = { reading: true, active: false, busy: false };
        const p = popup({ sync: { geminiApiKey: "test-key" }, tabMessage: async (id, m) => {
            if (m.method === "getStatus") return state;
            sent.push(m);
            state = { ...state, readingState: "ready", xong: 8 };
            return { status: "success", reading: true };
        } });
        await p.run();
        assert.match(p.el("nowState").textContent, /Đang chờ/);
        assert.equal(p.el("retryHint").hidden, true);
        state = { reading: true, readingState: phase, active: true, busy: false, xong: phase === "error" ? 0 : 3, tong: 8 };
        await p.el("translateBtn").handlers.click();
        assert.equal(sent.length, 0);
        assert.match(p.el("btnLabel").textContent, /Dịch tiếp|Thử dịch lại/);
        assert.equal(p.el("retryHint").hidden, false);
        await p.el("translateBtn").handlers.click();
        assert.equal(sent.length, 1);
        assert.equal(sent[0].retranslate, false);
        assert.equal(p.el("nowPercent").textContent, "100%");
        assert.match(p.el("nowState").textContent, /Đã dịch bài đọc/);
    }
});

test("a stale retranslate click rechecks the reader, and losing contact never triggers translation", async () => {
    let state = { reading: true, readingState: "ready", active: true, tong: 2, xong: 2 };
    const sent = [];
    const p = popup({ sync: { geminiApiKey: "test-key" }, tabMessage: async (id, m) => {
        if (m.method === "getStatus") return state;
        sent.push(m);
    } });
    await p.run();
    assert.equal(p.el("retryHint").hidden, false);
    state = null;
    await p.el("translateBtn").handlers.click();
    assert.equal(sent.length, 0);
    assert.equal(p.el("retryHint").hidden, true);
    assert.match(p.el("nowState").textContent, /Mất kết nối/);
    state = { reading: true, active: true, busy: true, readingState: "translating", xong: 1, tong: 2 };
    await p.el("translateBtn").handlers.click();
    state = { reading: true, readingState: "ready", active: true, tong: 2, xong: 2 };
    assert.equal(sent.length, 0);
    assert.equal(p.el("translateBtn").disabled, true);
});

test("quick audio uses the existing catalogue and writes a single field on commit, never on preview", async () => {
    const sent = [];
    let accept = false, sync;
    const p = popup({ sync: { dubVolume: 0.8, dubLocalVoice: "Kim Thanh" } });
    p.sandbox.CST_COST = require("../cost-policy.js");
    p.sandbox.chrome.storage.onChanged.addListener = listener => { sync = listener; };
    p.sandbox.chrome.runtime.sendMessage = (message, callback) => {
        if (message.action === "settingsPatch") sent.push(message.values);
        callback({ ok: accept, running: true });
    };
    await p.run();
    const volume = p.el("quickVolume"), voice = p.el("quickVoice");
    assert.equal(volume.value, "80");
    assert.equal(voice.value, "Kim Thanh");
    assert.equal(sent.length, 0);
    volume.value = "65";
    volume.handlers.input();
    assert.equal(p.el("quickVolumeValue").textContent, "65%");
    assert.equal(sent.length, 0);
    volume.handlers.change();
    await tick();
    assert.equal(volume.value, "80");
    assert.equal(p.el("saveRecovery").hidden, false);
    accept = true;
    await p.el("retrySave").handlers.click();
    assert.equal(volume.value, "65");
    assert.equal(p.el("saveRecovery").hidden, true);
    voice.value = "Mỹ Duyên";
    voice.handlers.change();
    p.el("quickRate").value = "1.4";
    p.el("quickRate").handlers.change();
    p.el("quickDuck").value = "10";
    p.el("quickDuck").handlers.change();
    await tick();
    sync({ dubVolume: { newValue: 0.95 } }, "sync");
    assert.equal(volume.value, "95");
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
        { dubVolume: 0.65 }, { dubVolume: 0.65 }, { dubLocalVoice: "Mỹ Duyên" }, { dubMaxRate: 1.4 }, { dubDuck: 0.1 }
    ]);
});

test("a failed bilingual edit retries the complete worker patch only on request", async () => {
    const sent = [];
    const p = popup();
    p.sandbox.chrome.runtime.sendMessage = (m, cb) => {
        if (m.action === "settingsPatch") sent.push(m.values);
        cb({ ok: sent.length > 1, running: true });
    };
    await p.run();
    p.el("dualMode").checked = true;
    p.el("dualMode").handlers.change();
    await tick();
    assert.equal(p.el("dualMode").checked, false);
    assert.equal(sent.length, 1);
    await p.el("retrySave").handlers.click();
    assert.equal(p.el("dualMode").checked, true);
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), Array(2).fill({ dualMode: true, subStyle: { mode: "dual" } }));
});

test("free modes and disabled actions do not announce a Gemini retranslation charge", async () => {
    for (const config of [{}, { useAi: false, geminiApiKey: "test-key" }]) {
        const p = popup({ sync: config, tabMessage: async () => ({ active: true, xong: 2, tong: 2 }) });
        await p.run();
        assert.equal(p.el("retryHint").hidden, true);
        assert.equal(p.el("translateBtn").title, "");
    }
});

test("a partial video with an idle worker is retryable, a running job is not", async () => {
    for (const busy of [true, false]) {
        const p = popup({ sync: { geminiApiKey: "test-key" },
            tabMessage: async () => ({ site: "youtube", active: true, busy, xong: 64, tong: 100 }) });
        await p.run();
        assert.equal(p.el("translateBtn").disabled, busy);
        assert.equal(p.el("retryHint").hidden, busy);
        assert.equal(p.el("nowState").textContent, busy ? "Đang dịch phụ đề" : "Phụ đề mới dịch một phần");
        assert.equal(p.el("stopBtn").hidden, false);
    }
});

test("the popup reflects a prior successful check only for the saved configuration", async () => {
    const p = popup({ sync: { geminiApiKey: "fake", geminiModel: "auto" } });
    const cache = {};
    Object.assign(p.sandbox, { crypto: require("node:crypto").webcrypto, TextEncoder });
    p.sandbox.chrome.storage.local = { get: async () => cache, set: async v => Object.assign(cache, v) };
    vm.runInContext(read("gemini-check.js"), p.sandbox);
    await p.sandbox.CST_GEMINI_CHECK.remember("fake", "auto", true);
    await p.run();
    await tick(25);
    assert.ok(p.el("readySteps").kids.some(c => c.className.includes("ok") && c.textContent === "Gemini đã kiểm tra"));
});
