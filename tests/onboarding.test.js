// First-run onboarding page: opened on install, key test, voice check, sample video, contrast.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const R = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function fakeDom(ids) {
    const els = {};
    for (const id of ids) {
        const listeners = {};
        els[id] = {
            id, value: "", textContent: "", className: "", hidden: false, disabled: false, dataset: {},
            classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
            addEventListener(t, fn) { listeners[t] = fn; }, focus() { this.focused = true; }, contains() { return false; }, listeners
        };
    }
    return els;
}

function run({ reply, stored = {}, writeError = false }) {
    const els = fakeDom(["apiKey", "btnTest", "keyStatus", "stepKey", "voiceStatus", "voiceHelp", "voiceCmd", "stepVoice", "btnVoice", "stepper", "dotKey", "dotVoice", "btnEditKey", "keyEditor"]);
    const saved = {};
    let changed;
    const sandbox = {
        document: { getElementById: id => els[id] },
        window: {},
        chrome: {
            runtime: { lastError: null, sendMessage: (msg, cb) => Promise.resolve(reply(msg)).then(cb) },
            storage: { onChanged: { addListener(fn) { changed = fn; } }, sync: { set: async o => {
                if (typeof writeError === "function" ? writeError() : writeError) throw new Error("quota");
                Object.assign(saved, o);
            }, get: (d, cb) => cb({ ...d, ...stored }) } }
        },
        setTimeout
    };
    sandbox.window = sandbox;
    vm.runInNewContext(R("onboarding.js"), sandbox);
    return { els, saved, changed };
}
const tick = () => new Promise(r => setTimeout(r, 10));

test("an older voice check cannot override a successful retry", async () => {
    const pending = [];
    const { els } = run({ reply: () => new Promise(resolve => pending.push(resolve)) });
    els.btnVoice.listeners.click();
    pending[1]({ running: true });
    await tick();
    pending[0]({ running: false });
    await tick();
    assert.equal(els.voiceHelp.hidden, true);
    assert.ok(els.stepVoice.classList.contains("done"));
});

test("onboarding: page is wired to its script, theme, shim and the shared cost policy; no inline script", () => {
    const html = R("onboarding.html");
    for (const s of ["chrome-shim.js", "theme.js", "cost-policy.js", "onboarding.js"]) assert.ok(html.includes(`src="${s}"`), s);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, "extension CSP forbids inline script");
    assert.match(html, /https:\/\/aistudio\.google\.com\/apikey/);
    assert.match(html, /youtube\.com\/watch\?v=[\w-]{11}/, "sample video link");
});

test("onboarding: loads the shared motion and radius tokens before its own stylesheet", () => {
    const html = R("onboarding.html");
    assert.ok(html.indexOf('href="ui-tokens.css"') > 0, "tokens linked");
    assert.ok(html.indexOf('href="ui-tokens.css"') < html.indexOf("<style>"), "tokens load first");
});

test("onboarding: a good key is saved only after the test passes, and the step turns done", async () => {
    const { els, saved } = run({ reply: m => (m.action === "testKey" ? { ok: true, model: "gemini-x" } : { ok: true, running: false }) });
    els.apiKey.value = "  AIzaTest  ";
    els.btnTest.listeners.click();
    await tick();
    assert.equal(saved.geminiApiKey, "AIzaTest");
    assert.ok(els.stepKey.classList.contains("done"));
    assert.match(els.keyStatus.textContent, /hoạt động.*gemini-x/);
});

test("onboarding: a rejected key is not saved and the reason is plain Vietnamese", async () => {
    const { els, saved } = run({ reply: m => (m.action === "testKey" ? { ok: false, errorType: "auth", error: "x" } : { ok: true, running: false }) });
    els.apiKey.value = "bad";
    els.btnTest.listeners.click();
    await tick();
    assert.equal(saved.geminiApiKey, undefined);
    assert.match(els.keyStatus.className, /err/);
    assert.match(els.keyStatus.textContent, /không nhận khóa/);
    assert.equal(els.btnTest.disabled, false);
});

test("onboarding keeps the tested key available to retry after a storage error", async () => {
    const { els, saved } = run({ reply: () => ({ ok: true }), writeError: true });
    els.apiKey.value = "pending-key";
    await els.btnTest.listeners.click();
    assert.equal(saved.geminiApiKey, undefined);
    assert.equal(els.apiKey.value, "pending-key");
    assert.equal(els.btnTest.disabled || els.apiKey.disabled, false);
    assert.equal(els.stepKey.classList.contains("done"), false);
    assert.match(els.keyStatus.textContent, /chưa lưu được/);
});

test("key entry surfaces explain sync and the final translation fallback", () => {
    for (const file of ["options.html", "onboarding.html"]) {
        assert.match(R(file), /đồng bộ sang thiết bị khác/);
        assert.match(R(file), /MyMemory/);
        assert.doesNotMatch(R(file), /Khóa chỉ lưu/);
    }
});

test("onboarding: an empty field asks for a key without calling the service worker", async () => {
    let calls = 0;
    const { els } = run({ reply: m => { if (m.action === "testKey") calls++; return { ok: true, running: false }; } });
    els.btnTest.listeners.click();
    await tick();
    assert.equal(calls, 0);
    assert.match(els.keyStatus.textContent, /Chưa dán/);
});

test("onboarding: voice server running marks the step done; not running shows how to start it", async () => {
    const up = run({ reply: () => ({ ok: true, running: true }) });
    await tick();
    assert.ok(up.els.stepVoice.classList.contains("done"));
    assert.equal(up.els.voiceHelp.hidden, true);
    const down = run({ reply: () => ({ ok: true, running: false }) });
    await tick();
    assert.equal(down.els.voiceHelp.hidden, false);
    assert.doesNotMatch(down.els.voiceStatus.className, /err/, "no voice is not an error");
});

test("onboarding: the stepper dot and the line follow the set-up steps", async () => {
    const { els } = run({ reply: () => ({ ok: true, running: true }), stored: { geminiApiKey: "AIzaSECRET" } });
    await tick();
    assert.ok(els.dotKey.classList.contains("done"));
    assert.ok(els.dotVoice.classList.contains("done"));
    assert.equal(els.stepper.dataset.done, "2");
});

test("onboarding: a rejected key after a saved one clears the done state on card and dot", async () => {
    const { els } = run({ reply: m => (m.action === "testKey" ? { ok: false, errorType: "auth" } : { ok: true, running: false }), stored: { geminiApiKey: "AIzaOLD" } });
    await tick();
    els.apiKey.value = "bad";
    els.btnTest.listeners.click();
    await tick();
    assert.equal(els.stepKey.classList.contains("done"), false);
    assert.equal(els.dotKey.classList.contains("done"), false);
    assert.equal(els.stepper.dataset.done, "0");
});

test("onboarding: an existing saved key shows the step as done without echoing the key", async () => {
    const { els } = run({ reply: () => ({ ok: true, running: false }), stored: { geminiApiKey: "AIzaSECRET" } });
    await tick();
    assert.ok(els.stepKey.classList.contains("done"));
    assert.equal(els.apiKey.value, "");
    assert.doesNotMatch(els.keyStatus.textContent, /SECRET/);
});

test("onboarding: text and button colours reach 4.5:1 in light and dark", () => {
    const html = R("onboarding.html");
    const lum = hex => {
        const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const tokens = block => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
    const css = R("theme-colors.css");
    assert.ok(html.includes('href="theme-colors.css"'));
    const light = tokens(css.slice(0, css.indexOf("@media")));
    const darkStart = css.indexOf(':root[data-theme="dark"]');
    const dark = tokens(css.slice(darkStart));
    const darkMedia = tokens(css.slice(css.indexOf("@media (prefers-color-scheme: dark)"), darkStart));
    assert.deepEqual(dark, darkMedia, "forced dark and system dark must agree");
    for (const [name, t] of [["light", light], ["dark", dark]]) {
        for (const fg of ["ui-ink", "ui-muted", "ui-accent"]) for (const bg of ["ui-canvas", "ui-surface", "ui-soft"]) {
            assert.ok(ratio(t[fg], t[bg]) >= 4.5, name + " " + fg + " on " + bg);
        }
        for (const bg of ["ui-accent", "ui-hover"]) {
            assert.ok(ratio(t["ui-on-accent"], t[bg]) >= 4.5, name + " primary on " + bg);
        }
        for (const fg of ["tc-success", "tc-danger"]) {
            assert.ok(ratio(t[fg], t[fg + "-bg"]) >= 4.5, name + " " + fg + " status");
        }
        assert.ok(ratio(t["tc-success"], t["ui-canvas"]) >= 3, name + " done icon");
        for (const bg of ["ui-canvas", "ui-surface"]) {
            assert.ok(ratio(t["ui-focus"], t[bg]) >= 3, name + " focus on " + bg);
            assert.ok(ratio(t["ui-control"], t[bg]) >= 3, name + " control edge on " + bg);
        }
    }
});

test("onboarding: sample precedes both optional settings and the key has a visible label", () => {
    const html = R("onboarding.html");
    const sample = html.indexOf('id="sampleLink"');
    assert.ok(sample > 0 && sample < html.indexOf('id="apiKey"') && sample < html.indexOf('id="stepVoice"'));
    assert.match(html, /<label for="apiKey">Khóa API Gemini<\/label>/);
    assert.match(html, /aria-describedby="keyHelp keyPrivacy keyStatus"/);
    assert.match(html, /href="options.html#tab-dubbing"/);
});

test("onboarding: billing and quota are distinct from authentication, errors never echo raw requests", async () => {
    for (const [errorType, expected] of [["payment", /thanh toán/], ["quota", /hôm nay/], ["rate_limit", /Chờ một lát/], ["unknown", /thử lại/]]) {
        const { els, saved } = run({ reply: () => ({ ok: false, errorType, error: "private-key" }) });
        els.apiKey.value = "private-key";
        await els.btnTest.listeners.click();
        assert.match(els.keyStatus.textContent, expected);
        assert.doesNotMatch(els.keyStatus.textContent, /private-key/);
        assert.equal(els.apiKey.ariaInvalid, "false");
        assert.equal(saved.geminiApiKey, undefined);
    }
});

test("onboarding: the key remains focusable, duplicate validation is suppressed and corrections clear errors", async () => {
    let finish, calls = 0;
    const { els } = run({ reply: m => {
        if (m.action !== "testKey") return { running: false };
        calls++;
        return new Promise(resolve => { finish = resolve; });
    } });
    els.apiKey.value = "bad";
    els.apiKey.listeners.keydown({ key: "Enter", isComposing: true });
    assert.equal(calls, 0);
    const pending = els.btnTest.listeners.click();
    els.apiKey.listeners.keydown({ key: "Enter" });
    assert.equal(calls, 1);
    assert.equal(els.apiKey.readOnly, true);
    assert.equal(els.btnTest.ariaBusy, "true");
    finish({ ok: false, errorType: "auth" });
    await pending;
    assert.equal(els.apiKey.readOnly, false);
    assert.equal(els.apiKey.ariaInvalid, "true");
    assert.equal(els.btnTest.ariaBusy, "false");
    els.apiKey.listeners.input();
    assert.equal(els.apiKey.ariaInvalid, "false");
    assert.equal(els.keyStatus.textContent, "");
});

test("onboarding: replacing a saved key requires an explicit edit and Escape discards only the draft", () => {
    const { els, saved } = run({ reply: () => ({ running: false }), stored: { geminiApiKey: "original" } });
    assert.equal(els.keyEditor.hidden, true);
    els.btnEditKey.listeners.click();
    assert.equal(els.apiKey.focused, true);
    assert.equal(els.apiKey.value, "");
    assert.equal(els.keyEditor.hidden, false);
    els.apiKey.value = "draft";
    els.stepKey.listeners.keydown({ key: "Escape", isComposing: true });
    assert.equal(els.apiKey.value, "draft");
    els.stepKey.listeners.keydown({ key: "Escape", preventDefault() {} });
    assert.equal(els.apiKey.value, "");
    assert.equal(els.keyEditor.hidden, true);
    assert.equal(els.btnEditKey.focused, true);
    assert.equal(els.btnEditKey.ariaExpanded, "false");
    assert.equal(saved.geminiApiKey, undefined);
});

test("onboarding: retry Chrome storage without a second paid call only for the same tested draft", async () => {
    for (const edit of [false, true]) {
        let calls = 0, writes = 0;
        const { els, saved } = run({ writeError: () => ++writes === 1, reply: m =>
            m.action === "testKey" ? { ok: true, model: "model-" + (++calls) } : { running: true }
        });
        els.apiKey.value = "first";
        await els.btnTest.listeners.click();
        assert.equal(els.btnTest.textContent, "Thử lưu lại");
        if (edit) {
            els.apiKey.value = "second";
            els.apiKey.listeners.input();
        }
        await els.btnTest.listeners.click();
        assert.equal(calls, edit ? 2 : 1);
        assert.equal(saved.geminiApiKey, edit ? "second" : "first");
        assert.ok(els.keyStatus.textContent.includes("model-" + calls));
        assert.equal(els.keyEditor.hidden, true);
        assert.equal(els.apiKey.value, "");
    }
});

test("onboarding: changing the configured model invalidates a pending local retry", async () => {
    let checks = 0, writes = 0;
    const { els, changed } = run({ writeError: () => ++writes === 1,
        reply: m => m.action === "testKey" ? { ok: true, model: "model-" + (++checks) } : { running: false } });
    els.apiKey.value = "draft";
    await els.btnTest.listeners.click();
    changed({ geminiModel: { newValue: "updated" } }, "sync");
    assert.equal(els.btnTest.textContent, "Kiểm tra và lưu");
    await els.btnTest.listeners.click();
    assert.equal(checks, 2);
});

test("onboarding: sync while testing prevents a stale save without disclosing keys", async () => {
    let complete;
    const { els, saved, changed } = run({ reply: m => m.action === "testKey"
        ? new Promise(resolve => { complete = resolve; }) : { running: true } });
    els.apiKey.value = "draft";
    const check = els.btnTest.listeners.click();
    changed({ geminiApiKey: { newValue: "other-secret" } }, "sync");
    complete({ ok: true });
    await check;
    assert.equal(saved.geminiApiKey, undefined);
    assert.equal(els.apiKey.value, "draft");
    assert.doesNotMatch(els.keyStatus.textContent, /draft|other-secret/);
    assert.match(els.keyStatus.textContent, /nơi khác/);
    assert.equal(els.apiKey.readOnly, false);
    els.btnEditKey.listeners.click();
    changed({ geminiApiKey: { oldValue: "other-secret" } }, "sync");
    assert.equal(els.keyEditor.hidden, false);
    assert.equal(els.btnEditKey.hidden, true);
});

test("onboarding: manual voice checks omit diagnostics and repeated clicks share an in-flight retry", async () => {
    const pending = [];
    const { els } = run({ reply: m => {
        assert.equal(m.playback, true);
        return new Promise(resolve => pending.push(resolve));
    } });
    const retry = els.btnVoice.listeners.click();
    els.btnVoice.listeners.click();
    assert.equal(pending.length, 2);
    assert.equal(els.btnVoice.ariaDisabled, "true");
    pending[1]({ running: true });
    await retry;
    assert.equal(els.btnVoice.ariaDisabled, "false");
    pending[0]({ running: false });
});
