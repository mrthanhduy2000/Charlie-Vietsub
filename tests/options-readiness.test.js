const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const R = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the settings page shows Gemini and VieNeu readiness as chips that jump to their tab", () => {
    const html = R("options.html");
    assert.match(html, /id="readyGemini"[^>]*data-goto="navtab-tab-gemini"/);
    assert.match(html, /id="readyVieneu"[^>]*data-goto="navtab-tab-dubbing"/);
    assert.ok(html.includes('id="navtab-tab-gemini"') && html.includes('id="navtab-tab-dubbing"'), "the jump targets exist");
});

test("a Gemini chip turns green only for the key that passed the last check", () => {
    const js = R("options.js");
    assert.match(js, /geminiTest = \{ key, model, ok: !!\(r && r\.ok\) \};/);
    assert.match(js, /geminiTest\.key === key/, "a changed key cannot reuse an old result");
    assert.match(js, /geminiKeyInput\?\.addEventListener\("input", renderReadiness\)/);
});

test("the VieNeu chip follows the server check and starts pending", () => {
    const js = R("options.js");
    assert.match(js, /vieneuRunning = running;\s*renderReadiness\(\);/);
    assert.match(R("options.html"), /data-state="pending"/);
});

test("the readiness state is in the text, and motion respects reduced-motion", () => {
    const html = R("options.html");
    assert.match(html, /\.ready-chip\[data-state="pending"\] \.ready-dot \{ animation: ready-pulse/);
    assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation-duration: \.001ms/);
    assert.match(html, /\.ready-chip\[data-state="err"\] \.ready-dot \{ background: var\(--tc-danger\)/, "the error dot uses the per-theme danger colour");
});

function runOptionsPage(syncInit = {}, { failWrite = false, realGroups = false } = {}) {
    const vm = require("node:vm");
    const syncStore = { ...syncInit };
    const patches = [], downloads = [], storageListeners = [];
    const byId = new Map();
    const allEls = [];
    const mkEl = (tag, id = "") => {
        const cls = new Set(), handlers = {}, attrs = {}, kids = [], dataset = {};
        const el = {
            tagName: tag.toUpperCase(), id, value: "", checked: true, disabled: false, hidden: false, tabIndex: 0,
            textContent: "", innerHTML: "", className: "", style: {}, dataset, children: kids,
            classList: {
                add: (...c) => c.forEach(x => cls.add(x)),
                remove: (...c) => c.forEach(x => cls.delete(x)),
                toggle: (c, on = !cls.has(c)) => (on ? cls.add(c) : cls.delete(c), on),
                contains: c => cls.has(c)
            },
            setAttribute: (k, v) => { attrs[k] = String(v); },
            getAttribute: k => attrs[k] ?? null,
            addEventListener: (t, f) => { (handlers[t] = handlers[t] || []).push(f); },
            dispatchEvent: ev => { (handlers[ev.type] || []).forEach(f => f(ev)); },
            fire: (t, ev = {}) => { (handlers[t] || []).forEach(f => f({ target: el, preventDefault() {}, stopPropagation() {}, ...ev })); },
            focus() { doc.activeElement = el; },
            closest: () => null,
            append: (...xs) => xs.forEach(x => { if (x && typeof x === "object") kids.push(x); }),
            appendChild: x => { kids.push(x); if (x && x.tagName === "#FRAGMENT") { kids.pop(); x.children.forEach(c => kids.push(c)); } return x; },
            replaceChildren: (...xs) => { kids.length = 0; xs.forEach(x => kids.push(x)); },
            querySelector: sel => sel === ".ready-text" ? (el._readyText || (el._readyText = mkEl("span"))) : null,
            querySelectorAll: sel => {
                if (sel === "input:checked") return kids.flatMap(r => r.children || []).filter(c => c.tagName === "INPUT" && c.checked);
                if (sel === "input") return kids.flatMap(r => r.children || []).filter(c => c.tagName === "INPUT");
                return [];
            },
            get options() { return kids.filter(c => c.tagName === "OPTION"); },
            insertBefore: (n) => { kids.push(n); return n; },
            click: () => {}, remove: () => {}
        };
        if (id) byId.set(id, el);
        allEls.push(el);
        return el;
    };
    const tabIds = ["tab-subtitle", "tab-dubbing", "tab-gemini", "tab-data"];
    const navTabs = tabIds.map((pid, i) => {
        const b = mkEl("button", "navtab-" + pid);
        b.dataset.tab = pid;
        if (i === 0) b.classList.add("active");
        return b;
    });
    const panels = tabIds.map((pid, i) => {
        const p = mkEl("div", pid);
        if (i === 0) p.classList.add("active");
        return p;
    });
    const histPanel = mkEl("div", "tab-history");
    panels.push(histPanel);
    const navAbout = mkEl("button", "navtab-tab-history");
    navAbout.dataset.tab = "tab-history";
    const readyGemini = mkEl("button", "readyGemini");
    readyGemini.dataset.goto = "navtab-tab-gemini";
    const readyVieneu = mkEl("button", "readyVieneu");
    readyVieneu.dataset.goto = "navtab-tab-dubbing";
    for (const id of [
        "optUseAi", "autoDub", "autoTranslate", "skipSameLang", "glossaryEnabled", "dubSpeakerAi", "dubPrepareWait", "dubSystemFallback",
        "geminiApiKeyInput", "userKeep", "userNormalize", "groupList", "glossarySummary", "glossaryFilter", "glossaryFilterEmpty",
        "glossarySelectAll", "glossarySelectNone", "glossaryCustomStatus", "glossaryDetails", "localTtsStatus", "saveStatus"
    ]) mkEl("div", id);
    byId.get("userKeep").value = "";
    byId.get("userNormalize").value = "";
    byId.get("geminiApiKeyInput").value = "";

    const readyCallbacks = [];
    const doc = {
        hidden: false, activeElement: null, body: mkEl("body"),
        getElementById: id => byId.get(id) || mkEl("div", id),
        createElement: tag => mkEl(tag),
        createDocumentFragment: () => mkEl("#fragment"),
        createTextNode: text => ({ textContent: text }),
        addEventListener: (t, f) => { if (t === "DOMContentLoaded") readyCallbacks.push(f); },
        querySelector: sel => sel === ".content-area" ? doc.body : null,
        querySelectorAll: sel => {
            if (sel === ".nav-tab") return navTabs;
            if (sel === ".tab-panel") return panels;
            if (sel === ".nav-about") return [navAbout];
            if (sel === ".ready-chip[data-goto]") return [readyGemini, readyVieneu];
            return [];
        }
    };
    const timers = new Set();
    let closed = false;
    const sb = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: f => {
            if (closed) return 0;
            const id = setTimeout(() => { timers.delete(id); if (!closed) f(); }, 5);
            timers.add(id);
            if (id.unref) id.unref();
            return id;
        },
        clearTimeout: id => { timers.delete(id); clearTimeout(id); },
        setInterval: () => 0, clearInterval() {},
        Event: class { constructor(type) { this.type = type; } },
        Promise, Map, Set, Math, JSON, Date, RegExp, Array, Object, String, Number, Blob,
        URL: { createObjectURL: blob => { downloads.push(blob); return "blob:x"; }, revokeObjectURL() {} },
        performance: { now: () => 0 }, navigator: { platform: "MacIntel" }, localStorage: { getItem: () => null, setItem() {} },
        speechSynthesis: { getVoices: () => [], addEventListener() {}, cancel() {} },
        document: doc, addEventListener() {}, confirm: () => true,
        CST_GLOSSARY_GROUPS: {
            ai: { label: "Trí tuệ nhân tạo", terms: ["LLM", "RAG", "agentic workflow"], vi: { llm: "mô hình ngôn ngữ lớn" } },
            med: { label: "Y khoa & sức khỏe", terms: ["retinol", "cortisol"], vi: {} },
            fin: { label: "Tài chính", terms: ["cash flow", "ETF"], vi: { "cash flow": "dòng tiền" } }
        },
        CST_resolveEnabledGroups: s => s.enabledGroups,
        chrome: {
            storage: {
                sync: { get: async d => (typeof d === "object" && !Array.isArray(d) && d ? { ...d, ...syncStore } : { ...syncStore }), set: async o => Object.assign(syncStore, o) },
                onChanged: { addListener(fn) { storageListeners.push(fn); } }
            },
            runtime: {
                lastError: null,
                getManifest: () => ({ version: "3.2.5" }),
                sendMessage: (m, cb) => {
                    if (m.action === "settingsPatch") {
                        patches.push(m.values);
                        if (failWrite) return cb({ ok: false, error: "quota" });
                        Object.assign(syncStore, m.values);
                        return cb && cb({ ok: true });
                    }
                    if (m.action === "localTtsStatus") return cb && cb({ ok: true, running: false });
                    return cb && cb({ ok: false });
                }
            }
        }
    };
    if (realGroups) Object.assign(sb, require("../glossary.js"));
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    for (const f of ["subtitle-style.js", "cost-policy.js", "shortcuts.js", "settings-backup.js", "options.js"]) vm.runInContext(R(f), sb);
    return {
        byId, patches, syncStore, downloads, storageListeners, sandbox: sb, body: doc.body, navTabs, ready: () => readyCallbacks[0](),
        close: () => { closed = true; timers.forEach(id => clearTimeout(id)); timers.clear(); }
    };
}

const settled = () => new Promise(r => setTimeout(r, 20));

test("the web preview starts Settings, dispatches only saved changes and rejects unsupported actions", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    const sb = page.sandbox;
    let store = null;
    sb.localStorage.getItem = () => store;
    sb.localStorage.setItem = (key, value) => { store = value; };
    sb.CustomEvent = class {};
    sb.dispatchEvent = () => {};
    require("node:vm").runInContext(R("chrome-shim.js"), sb);
    await page.ready();
    await settled();
    const updates = [];
    sb.chrome.storage.onChanged.addListener((changes, area) => updates.push([changes, area]));
    await sb.chrome.storage.sync.set({ originalFirst: true });
    await sb.chrome.storage.sync.set({ originalFirst: true });
    assert.equal(updates.length, 1);
    assert.equal(updates[0][1], "sync");
    assert.equal(updates[0][0].originalFirst.newValue, true);
    sb.localStorage.setItem = () => { throw new Error("quota"); };
    await assert.rejects(sb.chrome.storage.sync.set({ originalFirst: false }), /quota/);
    assert.equal(updates.length, 1);
    let result;
    sb.chrome.runtime.sendMessage({ action: "testKey" }, response => { result = response; });
    await settled();
    assert.equal(result.ok, false);
});

test("a rejected shortcut edit keeps the previous shortcut and reports the failure", async t => {
    const page = runOptionsPage({ shortcuts: { "bat-tat-phu-de": { code: "KeyS", alt: true } } });
    t.after(page.close);
    page.sandbox.chrome.storage.sync.set = async () => { throw new Error("quota"); };
    await page.ready();
    await settled();
    const list = page.byId.get("shortcutList");
    const initial = list.children[0].children[1].textContent;
    assert.notEqual(initial, "Chưa đặt");
    list.children[0].children[3].fire("click");
    assert.match(page.byId.get("shortcutStatus").textContent, /Đang lưu/);
    await settled();
    assert.match(page.byId.get("shortcutStatus").textContent, /Chưa lưu/);
    assert.equal(list.children.at(-3).children[1].textContent, initial);
});

test("VieNeu polling recovers when the worker misses a reply", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    const send = page.sandbox.chrome.runtime.sendMessage;
    let requests = 0;
    page.sandbox.chrome.runtime.sendMessage = (m, cb) => {
        if (m.action !== "localTtsStatus") return send(m, cb);
        cb(++requests === 1 ? null : { ok: true, running: true });
    };
    await page.ready();
    await settled();
    assert.ok(requests >= 2);
    assert.equal(page.byId.get("readyVieneu").dataset.state, "ok");
});

test("cache deletion and counter reset failures never display success", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    await page.ready();
    await settled();
    for (const id of ["clearAllCache", "clearReviewedVideos", "costReset"]) {
        page.byId.get(id).fire("click");
        await settled();
        assert.match(page.byId.get("saveStatus").textContent, /Chưa (xóa|đặt lại)/);
    }
});

test("budget edits preserve caps during invalid input, enable strict limits and require a committed zero", async t => {
    const page = runOptionsPage({ budgetDailyUsd: 1, budgetVideoUsd: 0.5 });
    t.after(page.close);
    await page.ready();
    const strict = page.byId.get("budgetStrict");
    assert.equal(strict.checked, false);
    strict.checked = true;
    page.body.fire("change", { target: strict });
    await settled();
    assert.equal(page.syncStore.budgetStrict, true);
    for (const [key, start] of [["budgetDailyUsd", 1], ["budgetVideoUsd", 0.5]]) {
        const input = page.byId.get(key);
        const edit = async (value, event = "input") => {
            input.value = value;
            input.fire(event);
            page.body.fire(event, { target: input });
            await settled();
        };
        for (const raw of ["", "-1", "0"]) {
            await edit(raw);
            assert.equal(page.syncStore[key], start);
        }
        await edit("0.15");
        assert.equal(page.syncStore[key], 0.15);
        await edit("0", "change");
        assert.equal(page.syncStore[key], 0);
    }
});

test("export waits for the current form and cancels on a failed write", async t => {
    for (const failWrite of [true, false]) {
        const page = runOptionsPage({ userKeep: "old" }, { failWrite });
        t.after(page.close);
        await page.ready();
        page.byId.get("userKeep").value = "new";
        page.byId.get("backupExport").fire("click");
        await settled();
        if (failWrite) {
            assert.equal(page.downloads.length, 0);
            assert.match(page.byId.get("backupStatus").textContent, /Chưa xuất/);
        } else {
            assert.equal(JSON.parse(await page.downloads[0].text()).sync.userKeep, "new");
        }
    }
});

test("disabling all domains persists even for a profile without a catalog snapshot", async t => {
    const groups = require("../glossary.js").CST_GLOSSARY_GROUPS;
    const page = runOptionsPage({}, { realGroups: true });
    t.after(page.close);
    await page.ready();
    page.byId.get("glossarySelectNone").fire("click");
    await settled();
    assert.deepEqual([...page.syncStore.knownGroups], Object.keys(groups));
    assert.deepEqual([...page.syncStore.enabledGroups], []);
    const reopened = runOptionsPage(page.syncStore, { realGroups: true });
    t.after(reopened.close);
    await reopened.ready();
    assert.match(reopened.byId.get("glossarySummary").textContent, /Đang bật 0\//);
});

test("history keeps the previous main tab in the keyboard navigation order", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    await page.ready();
    const previous = page.byId.get("navtab-tab-data");
    previous.fire("click");
    page.byId.get("navtab-tab-history").fire("click");
    assert.deepEqual(page.navTabs.filter(t => t.tabIndex === 0), [previous]);
    assert.equal(previous.getAttribute("aria-selected"), "false");
    previous.fire("click");
    assert.equal(previous.getAttribute("aria-selected"), "true");
});

test("clicking readiness chips activates their target tab panel, and disabled AI/dubbing update chip states", async t => {
    const page = runOptionsPage({ geminiApiKey: "AIza-key" });
    t.after(() => page.close());
    await page.ready();
    await new Promise(r => setTimeout(r, 20));

    assert.equal(page.byId.get("tab-subtitle").classList.contains("active"), true);
    page.byId.get("readyGemini").fire("click");
    assert.equal(page.byId.get("tab-gemini").classList.contains("active"), true, "Gemini chip switches to Dịch & AI tab");
    assert.equal(page.byId.get("tab-subtitle").classList.contains("active"), false);

    page.byId.get("readyVieneu").fire("click");
    assert.equal(page.byId.get("tab-dubbing").classList.contains("active"), true, "VieNeu chip switches to Lồng tiếng tab");

    page.byId.get("optUseAi").checked = false;
    page.byId.get("optUseAi").fire("change");
    assert.equal(page.byId.get("readyGemini").dataset.state, "off");
    assert.match(page.byId.get("readyGemini").querySelector(".ready-text").textContent, /Google Dịch/);

    page.byId.get("autoDub").checked = false;
    page.byId.get("autoDub").fire("change");
    assert.equal(page.byId.get("readyVieneu").dataset.state, "off");
});

test("glossary UI filters domains, bulk-toggles only visible rows, dims when disabled, and validates => rules", async t => {
    const page = runOptionsPage();
    t.after(() => page.close());
    await page.ready();
    await new Promise(r => setTimeout(r, 20));

    assert.match(page.byId.get("glossarySummary").textContent, /3\/3 nhóm ngành/);
    // Filter to "y khoa", clear visible only -> only "med" unticks, "ai" and "fin" stay ticked!
    const filter = page.byId.get("glossaryFilter");
    filter.value = "y khoa";
    filter.fire("input");
    page.byId.get("glossarySelectNone").fire("click");
    assert.match(page.byId.get("glossarySummary").textContent, /2\/3 nhóm ngành/);
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual([...page.patches.at(-1).enabledGroups], ["ai", "fin"]);

    // Malformed custom rule warns; valid rule turns ok
    const norm = page.byId.get("userNormalize");
    norm.value = "machine learning -> học máy";
    norm.fire("input");
    assert.match(page.byId.get("glossaryCustomStatus").className, /\bwarn\b/);
    assert.match(page.byId.get("glossaryCustomStatus").textContent, /chưa đúng mẫu/);

    norm.value = "machine learning => học máy";
    norm.fire("input");
    assert.match(page.byId.get("glossaryCustomStatus").className, /\bok\b/);
    assert.match(page.byId.get("glossaryCustomStatus").textContent, /1 quy tắc dịch riêng/);

    // Turning glossary protection off dims the disclosure and updates summary
    page.byId.get("glossaryEnabled").checked = false;
    page.byId.get("glossaryEnabled").fire("change");
    assert.equal(page.byId.get("glossaryDetails").classList.contains("is-off"), true);
    assert.match(page.byId.get("glossarySummary").textContent, /Đang tắt/);
});


test("settings search matches unaccented words, draws only public labels and never writes", async t => {
    const page = runOptionsPage({ geminiApiKey: "private-credential", userKeep: "private-term" });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    const modal = get("settingsFinder"), input = get("finderInput"), list = get("finderList");
    modal.showModal = () => { modal.open = true; };
    modal.close = () => { modal.open = false; };
    get("openFinder").fire("click");
    assert.ok(modal.open);
    assert.equal(page.sandbox.document.activeElement, input);
    assert.ok(list.children.length >= 30);
    const search = text => { input.value = text; input.fire("input"); };
    search("giong doc");
    assert.equal(list.children[0].textContent, "Giọng đọc");
    search("private");
    assert.equal(list.children.length, 0);
    assert.match(get("finderCount").textContent, /Không tìm thấy/);
    search("ngan sach ngay");
    assert.equal(list.children.length, 1);
    list.children[0].fire("click");
    assert.equal(modal.open, false);
    assert.ok(get("tab-data").classList.contains("active"));
    assert.equal(page.sandbox.document.activeElement, get("budgetDailyUsd"));
    await settled();
    assert.equal(page.patches.length, 0);
});

test("shortcut links land in the correct work tab and unexpected fragments are ignored", async t => {
    for (const [hash, expected] of [["#shortcutList", "tab-gemini"], ["#tab-history", "tab-history"],
        ["#constructor", "tab-subtitle"], ["#geminiApiKeyInput", "tab-subtitle"]]) {
        const page = runOptionsPage();
        t.after(page.close);
        page.sandbox.location = { hash };
        await page.ready();
        assert.ok(page.byId.get(expected).classList.contains("active"), hash);
        if (hash === "#shortcutList") {
            assert.equal(page.sandbox.document.activeElement, page.byId.get("shortcutDesc"));
        }
        assert.equal(page.patches.length, 0);
    }
});

test("subtitle reset supports one undo and preserves unrelated user data", async t => {
    const page = runOptionsPage({ subStyle: { fontSize: 140, fontColor: "#ff9800" }, dualMode: true, userKeep: "Charlie" });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    assert.equal(get("subModeDual").getAttribute("aria-pressed"), "true");
    get("resetDefaultBtn").fire("click");
    await settled();
    assert.equal(get("undoStyle").hidden, false);
    assert.equal(get("subFontSize").value, "100");
    get("undoStyle").fire("click");
    await settled();
    assert.equal(get("undoStyle").hidden, true);
    assert.equal(get("subFontSize").value, "140");
    assert.equal(get("subModeDual").getAttribute("aria-pressed"), "true");
    assert.equal(page.syncStore.subStyle.fontSize, 140);
    assert.equal(page.syncStore.userKeep, "Charlie");
    assert.ok(page.patches.every(patch => Object.keys(patch).every(k => ["subStyle", "dualMode"].includes(k))));
    get("resetDefaultBtn").fire("click");
    get("tab-subtitle").fire("input");
    assert.equal(get("undoStyle").hidden, false);
    get("largerSize").fire("click");
    get("undoStyle").fire("click");
    assert.equal(get("subFontSize").value, "100");
    assert.equal(get("undoStyle").hidden, true);
});

test("a save failure remains actionable until a retry succeeds", async t => {
    const page = runOptionsPage({}, { failWrite: true });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    get("saveStatus").parentElement = get("saveFeedback");
    get("saveFeedback").querySelector = () => get("retrySave");
    const input = get("autoDub");
    input.checked = false;
    page.body.fire("change", { target: input });
    await settled();
    assert.equal(get("saveFeedback").dataset.state, "error");
    assert.equal(get("retrySave").hidden, false);
    const runtime = page.sandbox.chrome.runtime;
    let retry;
    const dispatch = runtime.sendMessage;
    runtime.sendMessage = (message, reply) => {
        if (message.action !== "settingsPatch") return dispatch(message, reply);
        retry = message;
        reply({ ok: true });
    };
    get("retrySave").fire("click");
    await settled();
    assert.equal(retry.values.dubEnabled, false);
    assert.equal(get("retrySave").hidden, true);
});

test("history renders on demand and bounds the number of search matches in the DOM", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    page.sandbox.CST_HISTORY = { HISTORY: Array.from({ length: 70 }, (_, i) =>
        ({ ten: "Phụ đề", v: "1." + i, y: ["Cỡ chữ"] })) };
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    assert.equal(get("historyList").children.length, 0);
    get("navtab-tab-history").fire("click");
    assert.equal(get("historyList").children.length, 16);
    get("historyFilter").value = "phu de";
    get("historyFilter").fire("input");
    await settled();
    assert.equal(get("historyList").children[0].textContent, "70 bản khớp");
    assert.equal(get("historyList").children.length, 17);
});

test("Gemini readiness only covers the current key and selected model", async t => {
    const page = runOptionsPage({ geminiApiKey: "test-credential", geminiModel: "auto" });
    t.after(page.close);
    await page.ready();
    const get = id => page.byId.get(id);
    const runtime = page.sandbox.chrome.runtime, send = runtime.sendMessage;
    let finish, requests = 0;
    runtime.sendMessage = (message, reply) => {
        if (message.action !== "testKey") return send(message, reply);
        requests++;
        finish = reply;
    };
    get("testAiKeyBtn").fire("click");
    get("testAiKeyBtn").fire("click");
    assert.equal(requests, 1);
    finish({ ok: true, model: "sample", sample: "Bản dịch" });
    await settled();
    assert.equal(get("readyGemini").dataset.state, "ok");
    get("geminiModelSelect").value = "custom";
    get("customModelInput").value = "another-model";
    get("geminiModelSelect").fire("change");
    assert.equal(get("readyGemini").dataset.state, "saved");
    get("testAiKeyBtn").fire("click");
    get("customModelInput").value = "newer-model";
    get("customModelInput").fire("input");
    finish({ ok: true, model: "another-model" });
    await settled();
    assert.equal(get("readyGemini").dataset.state, "saved");
    assert.equal(get("testAiKeyBtn").getAttribute("aria-busy"), "false");
});


test("font labels fit the picker and every size step has a distinct preview", async t => {
    const page = runOptionsPage({ subStyle: { fontFamily: "lexend", fontSize: 60 } });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    const fonts = get("subFontFamily").children.flatMap(group => group.options);
    assert.equal(fonts.find(option => option.value === "lexend").textContent, "Lexend");
    assert.ok(fonts.every(option => option.textContent.length <= 16));
    assert.match(get("subFontFamily").title, /Lexend/);
    const previewSize = () => Number.parseFloat(get("previewBox").style.fontSize);
    const samples = [previewSize()];
    for (let i = 0; i < 6; i++) {
        get("largerSize").fire("click");
        samples.push(previewSize());
    }
    assert.ok(samples.slice(1).every((n, i) => n > samples[i]));
    await settled();
    assert.equal(page.patches.length, 1);
    assert.deepEqual(Object.keys(page.patches[0].subStyle), ["fontSize"]);
    assert.equal(page.patches[0].subStyle.fontSize, 120);
    for (let i = 0; i < 9; i++) get("smallerSize").fire("click");
    assert.equal(get("subFontSize").value, "50");
    assert.equal(get("smallerSize").disabled, true);
    get("subFontSize").value = "300";
    get("subFontSize").fire("change");
    assert.equal(get("largerSize").disabled, true);
});

test("preview scenes and expanding the sample never edit subtitle settings", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    const modal = get("cinema");
    modal.showModal = () => { modal.open = true; };
    modal.close = () => { modal.open = false; modal.fire("close"); };
    get("sceneLight").fire("click");
    assert.equal(get("previewContainer").dataset.scene, "light");
    get("zoomPreview").fire("click");
    assert.ok(modal.open);
    assert.equal(get("cinemaStage").children.at(-1), get("previewSurface"));
    get("sceneDark").fire("click");
    get("closeCinema").fire("click");
    assert.equal(get("studioStage").children.at(-1), get("previewSurface"));
    assert.equal(page.sandbox.document.activeElement, get("zoomPreview"));
    assert.equal(get("sceneLight").getAttribute("aria-pressed"), "false");
    assert.equal(get("sceneDark").getAttribute("aria-pressed"), "true");
    get("previewDubLink").fire("click");
    assert.equal(page.sandbox.document.activeElement, get("dubLocalVoice"));
    await settled();
    assert.equal(page.patches.length, 0);
});

test("a preset and undo preserve language order, voice, original text and custom dimensions", async t => {
    const start = { fontColor: "#ff9800", fontFamily: "lexend", position: "top", offset: 9, fontSize: 137, origScale: 90 };
    const page = runOptionsPage({ subStyle: start, dualMode: true, originalFirst: true, dubLocalVoice: "Kim Thanh" });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    get("styleWarm").setAttribute("aria-label", "Vàng ấm");
    get("styleWarm").fire("click");
    assert.equal(get("styleWarm").getAttribute("aria-pressed"), "true");
    assert.match(get("styleNotice").textContent, /Vàng ấm/);
    await settled();
    get("styleWarm").fire("click");
    await settled();
    assert.equal(page.patches.length, 1);
    assert.equal(page.patches[0].subStyle.fontColor, "#ffe39a");
    get("undoStyle").fire("click");
    await settled();
    assert.equal(page.patches.length, 2);
    assert.equal(page.patches[1].subStyle.fontColor, "#ff9800");
    assert.equal(page.sandbox.document.activeElement, get("styleWarm"));
    assert.equal(get("undoStyle").hidden, true);
    for (const patch of page.patches) {
        assert.deepEqual(Object.keys(patch), ["subStyle"]);
        for (const k of Object.keys(start)) if (k !== "fontColor") assert.ok(!(k in patch.subStyle));
    }
    assert.equal(get("subModeDual").getAttribute("aria-pressed"), "true");
    assert.equal(get("previewOrigLine").style.order, "0");
    assert.equal(get("subFontSize").value, "137");
    assert.equal(get("subFontFamily").value, "lexend");
    get("styleCinema").fire("click");
    assert.equal(get("subBgOpacity").value, 0);
    get("styleFocus").fire("click");
    assert.equal(get("subBgOpacity").value, 90);
});

test("settings finder ranks exact names, opens nested groups, focuses controls and leaves all values intact", async t => {
    const page = runOptionsPage({ subStyle: { fontWeight: 700 }, dualMode: false, userKeep: "private-vocabulary" });
    t.after(page.close);
    await page.ready();
    const doc = page.sandbox.document, get = id => doc.getElementById(id);
    const list = get("finderList"), input = get("finderInput"), modal = get("settingsFinder");
    modal.showModal = () => { modal.open = true; };
    modal.close = () => { modal.open = false; };
    const outer = { open: false }, inner = { open: false, parentElement: { closest: () => outer } };
    get("subLineHeight").closest = selector => selector === "details" ? inner : null;
    const original = JSON.stringify(page.syncStore);
    const cases = [
        ["Giãn dòng", "subLineHeight"], ["gian dong", "subLineHeight"], ["    GIÃN    DÒNG ", "subLineHeight"],
        ["khoang cach dong", "subLineHeight"], ["Vàng ấm", "styleWarm"], ["VANG AM", "styleWarm"],
        ["Dễ đọc", "styleFocus"], ["de doc", "styleFocus"], ["Bo góc", "subBorderRadius"],
        ["bo goc", "subBorderRadius"], ["độ đậm chữ", "subFontWeight"], ["do dam chu", "subFontWeight"],
        ["Độ đậm của nền", "subBgOpacity"], ["Màu viền", "subStrokeColor"], ["Tỷ giá", "costUsdVnd"],
        ["Thuế và phí thẻ", "costExtraPct"], ["Kiểm tra khóa", "testAiKeyBtn"], ["Dòng phụ", "subModeDual"], ["đổi thứ tự", "subModeDual"]
    ];
    for (const [needle, id] of cases) {
        get("openFinder").fire("click");
        input.value = needle;
        input.fire("input");
        assert.ok(list.children.length, needle);
        list.children[0].fire("click");
        assert.equal(doc.activeElement.id, id, needle);
        assert.equal(modal.open, false);
    }
    assert.ok(inner.open && outer.open);
    assert.equal(get("subModeDual").getAttribute("aria-pressed"), "false");
    assert.equal(JSON.stringify(page.syncStore), original);
    await settled();
    assert.equal(page.patches.length, 0);
});

test("finder targets the bilingual ordering button only when two lines are already active", async t => {
    const page = runOptionsPage({ dualMode: true, originalFirst: true });
    t.after(page.close);
    await page.ready();
    const doc = page.sandbox.document, get = id => doc.getElementById(id);
    const dialog = get("settingsFinder");
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    for (const term of ["đổi thứ tự", "tieng Anh o tren", "tiếng Việt ở trên"]) {
        get("openFinder").fire("click");
        get("finderInput").value = term;
        get("finderInput").fire("input");
        get("finderList").children[0].fire("click");
        assert.equal(doc.activeElement.id, "flipLines", term);
    }
    await settled();
    assert.equal(page.syncStore.originalFirst, true);
    assert.equal(page.patches.length, 0);
});

test("finder supports keyboard traversal without invoking or changing a setting", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    await page.ready();
    const doc = page.sandbox.document, get = id => doc.getElementById(id);
    const field = get("finderInput"), dialog = get("settingsFinder"), list = get("finderList");
    dialog.showModal = () => { dialog.open = true; };
    get("openFinder").fire("click");
    const key = key => dialog.fire("keydown", { target: doc.activeElement, key });
    key("ArrowUp");
    assert.equal(doc.activeElement, list.children.at(-1));
    key("Home");
    assert.equal(doc.activeElement, list.children[0]);
    key("End");
    assert.equal(doc.activeElement, list.children.at(-1));
    key("ArrowDown");
    assert.equal(doc.activeElement, field);
    assert.equal(list.children.filter(el => el.tabIndex === 0).length, 1);
    assert.equal(page.patches.length, 0);
});

test("a rejected theme write keeps the choice on screen, exposes a local retry and does not save other fields", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    const sb = page.sandbox, doc = sb.document, get = id => doc.getElementById(id);
    let selected, initial, writes = 0;
    const dark = get("testDarkButton");
    dark.dataset.themeSet = "dark";
    const all = doc.querySelectorAll;
    doc.querySelectorAll = s => s === ".theme-btn" ? [dark] : all(s);
    doc.documentElement = { setAttribute(key, value) { selected = value; }, removeAttribute() { selected = null; } };
    const read = sb.chrome.storage.sync.get;
    sb.chrome.storage.sync.get = (defaults, callback) => {
        if (callback && defaults.uiTheme) initial = callback;
        else return read(defaults);
    };
    sb.chrome.storage.sync.set = async values => {
        if (++writes === 1) throw Error("quota");
        Object.assign(page.syncStore, values);
    };
    require("node:vm").runInContext(R("theme.js"), sb);
    await page.ready();
    dark.fire("click");
    initial({ uiTheme: "light" });
    await settled();
    assert.equal(selected, "dark");
    assert.equal(get("themeNotice").hidden, false);
    assert.match(get("themeMessage").textContent, /chưa lưu/);
    assert.equal(page.syncStore.uiTheme, undefined);
    get("retryTheme").fire("click");
    await settled();
    assert.equal(page.syncStore.uiTheme, "dark");
    assert.equal(get("themeNotice").hidden, true);
    assert.equal(writes, 2);
    assert.equal(page.patches.length, 0);
});

test("cost view separates tokens and capped spending, retains the last figures on a failed refresh", async t => {
    const page = runOptionsPage();
    t.after(page.close);
    const runtime = page.sandbox.chrome.runtime, dispatch = runtime.sendMessage;
    const get = id => page.sandbox.document.getElementById(id);
    get("costMeter").firstElementChild = { style: {} };
    const data = {
        ok: true, today: "2027-01-02", day: { day: "2027-01-02", trUsd: 0.26, trCalls: 1, inTok: 32, outTok: 15 },
        budget: { spentDay: 1.25, dailyBudget: 1, level: "over" }, session: {}, videos: {}, history: {}
    };
    let reads = 0;
    runtime.sendMessage = (m, reply) => m.action === "costStats" ? reply(++reads === 1 ? data : null) : dispatch(m, reply);
    await page.ready();
    await settled();
    assert.match(get("tokenCounts").textContent, /32 vào.*15 ra.*47/);
    assert.equal(get("costMeter").getAttribute("aria-valuenow"), "100");
    assert.match(get("costMeter").getAttribute("aria-valuetext"), /125%/);
    assert.match(get("costSummary").innerHTML, /125%/);
    const before = get("costKpis").innerHTML;
    get("costRefresh").fire("click");
    await settled();
    assert.equal(get("costKpis").innerHTML, before);
    assert.match(get("costLoadStatus").textContent, /dữ liệu cũ/);
    assert.equal(get("costKpis").getAttribute("aria-busy"), "false");
    assert.equal(page.patches.length, 0);
});

test("partial currency edits do not overwrite a saved rate or fee", async t => {
    const page = runOptionsPage({ costUsdVnd: 28300, costExtraPct: 3 });
    t.after(page.close);
    await page.ready();
    for (const [id, value] of [["costUsdVnd", "28"], ["costExtraPct", ""]]) {
        const control = page.byId.get(id);
        control.value = value;
        control.fire("input");
        page.body.fire("input", { target: control });
        await settled();
        assert.equal(control.getAttribute("aria-invalid"), "true");
        control.fire("blur");
        assert.equal(Number(control.value), page.syncStore[id]);
    }
    assert.equal(page.patches.length, 0);
});

test("unreadable backups and failed key checks do not expose raw errors or mutate settings", async t => {
    const page = runOptionsPage({ geminiApiKey: "not-for-display" });
    t.after(page.close);
    await page.ready();
    const get = id => page.sandbox.document.getElementById(id);
    get("backupFile").files = [{ async text() { throw Error("private-file-details"); } }];
    get("backupFile").fire("change");
    const runtime = page.sandbox.chrome.runtime, dispatch = runtime.sendMessage;
    runtime.sendMessage = (m, reply) => m.action === "testKey"
        ? reply({ ok: false, errorType: "auth", error: "not-for-display" }) : dispatch(m, reply);
    get("testAiKeyBtn").fire("click");
    await settled();
    assert.match(get("backupStatus").textContent, /Chưa đọc được tệp/);
    assert.doesNotMatch(get("backupStatus").textContent, /private-file-details/);
    assert.match(get("aiKeyStatus").innerHTML, /quyền truy cập/);
    assert.doesNotMatch(get("aiKeyStatus").innerHTML, /not-for-display/);
    assert.equal(get("geminiApiKeyInput").getAttribute("aria-invalid"), "true");
    assert.equal(page.patches.length, 0);
});

test("an unchanged subtitle mode preserves preset undo and external fields", async t => {
    const page = runOptionsPage({ subStyle: { fontColor: "#ffffff" }, dualMode: false });
    t.after(page.close);
    await page.ready();
    const get = page.sandbox.document.getElementById;
    get("styleWarm").fire("click");
    get("subModeSingle").fire("click");
    get("tab-subtitle").fire("click", { target: { closest: () => get("subModeSingle") } });
    get("subFontSize").fire("change");
    await settled();
    assert.equal(get("undoStyle").hidden, false);
    for (const listener of page.storageListeners) listener({
        subStyle: { oldValue: { offset: 1, fontWeight: "600" }, newValue: { offset: 12, fontWeight: "800" } },
        originalFirst: { oldValue: false, newValue: true }
    }, "sync");
    assert.equal(get("subOffset").value, 12);
    get("undoStyle").fire("click");
    await settled();
    assert.equal(get("subFontWeight").value, "800");
    assert.equal(get("previewOrigLine").style.order, "0");
    assert.equal(page.patches.at(-1).subStyle.fontColor, "#ffffff");
    assert.ok(!("fontWeight" in page.patches.at(-1).subStyle) && !("offset" in page.patches.at(-1).subStyle));
    assert.ok(!("originalFirst" in page.patches.at(-1)));
});

test("player mode shares the safety floor and size preview distinguishes each percentage", async t => {
    const page = runOptionsPage({ subStyle: { fontSize: 137, fontFamily: "system" }, dualMode: true });
    t.after(page.close);
    await page.ready();
    const get = page.sandbox.document.getElementById, box = get("previewBox");
    box.parentElement = { clientWidth: 468, clientHeight: 263 };
    box.offsetHeight = 80;
    const slider = get("subFontSize");
    const size = n => { slider.value = String(n); slider.fire("change"); return parseFloat(box.style.fontSize); };
    assert.equal(slider.value, "137");
    const steps = Array.from({length: 251}, (_,i) => size(i+50));
    assert.ok(steps.every((v,i) => i === 0 || v > steps[i-1]));
    get("studioScale").value = "player";
    get("studioScale").fire("change");
    for (const n of [50,60,90,100,120,137,210,300]) {
        assert.equal(size(n), +page.sandbox.CST_STYLE.overlayFontPx(468,n).toFixed(1));
    }
    assert.equal(size(50), 12);
    get("studioSample").value = "tones";
    get("studioSample").fire("change");
    assert.match(get("previewOrigLine").textContent, /landing/);
    get("flipLines").fire("click");
    assert.equal(get("previewOrigLine").style.order, "0");
    assert.equal(get("previewViLine").style.fontSize, "0.80em");
    assert.equal(get("previewOrigLine").style.fontSize, "1.00em");
    await settled();
    assert.equal(page.patches[0].originalFirst, true);
});

test("expanded range gestures are reversible and sample-only changes never persist", async t => {
    const page = runOptionsPage({ subStyle: { fontSize: 137 } });
    t.after(page.close);
    await page.ready();
    const get = page.sandbox.document.getElementById;
    for (const n of ["long","short","tones"]) {
        get("studioSample").value = n;
        get("studioSample").fire("change");
    }
    get("sceneDetail").fire("click");
    assert.equal(get("previewContainer").dataset.scene, "detail");
    await settled();
    assert.equal(page.patches.length, 0);
    for (const n of [91,92,93,94]) {
        get("zoomSize").value = String(n);
        get("zoomSize").fire("input");
    }
    get("zoomSize").fire("change");
    await settled();
    assert.equal(page.patches.length, 1);
    assert.equal(page.patches[0].subStyle.fontSize, 94);
    get("zoomUndo").fire("click");
    await settled();
    assert.equal(page.patches[1].subStyle.fontSize, 137);
    assert.equal(get("zoomSize").value, "137");
    assert.equal(get("zoomUndo").disabled, true);
});

test("local style contains only appearance fields and cannot import custom configuration", async t => {
    const page = runOptionsPage({ subStyle: { fontSize: 137, extra: "private" }, userKeep: "private" });
    t.after(page.close);
    const get = page.sandbox.document.getElementById, store = new Map();
    page.sandbox.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
    await page.ready();
    get("saveLook").fire("click");
    const value = store.get("cstPersonalAppearance");
    assert.ok(value);
    assert.doesNotMatch(value, /private|key|mode|position|pinBottom|offset|dub/i);
    get("largerSize").fire("click");
    store.set("cstPersonalAppearance", JSON.stringify({ ...JSON.parse(value), mode: "dual", position: "top" }));
    get("useLook").fire("click");
    assert.equal(get("subFontSize").value, "137");
    assert.equal(get("subPosition").value, "bottom");
    assert.equal(get("subModeSingle").getAttribute("aria-pressed"), "true");
    page.sandbox.localStorage.setItem = () => { throw Error("quota"); };
    get("largerSize").fire("click");
    get("saveLook").fire("click");
    assert.match(get("styleNotice").textContent, /Chưa lưu/);
    assert.equal(get("subFontSize").value, "147");
});

test("pasting a key saves immediately and F5 restores the matched check without a second request", async t => {
    const cache = {};
    const key = "test-key-for-reload";
    let calls = 0;
    function open(sync) {
        const p = runOptionsPage(sync);
        t.after(p.close);
        Object.assign(p.sandbox, { crypto: require("node:crypto").webcrypto, TextEncoder });
        p.sandbox.chrome.storage.local = {
            get: async () => ({ ...cache }), set: async v => Object.assign(cache, v)
        };
        require("node:vm").runInContext(R("gemini-check.js"), p.sandbox);
        const runtime = p.sandbox.chrome.runtime, send = runtime.sendMessage;
        runtime.sendMessage = (m, reply) => {
            if (m.action !== "testKey") return send(m, reply);
            calls++;
            reply({ ok: true, model: "stub", sample: "test-only" });
        };
        return p;
    }
    const first = open({ geminiModel: "auto" });
    await first.ready();
    const field = first.byId.get("geminiApiKeyInput");
    field.value = key;
    first.body.fire("input", { target: field, inputType: "insertFromPaste" });
    await settled();
    assert.equal(first.syncStore.geminiApiKey, key);
    assert.equal(first.byId.get("readyGemini").dataset.state, "saved");
    first.byId.get("testAiKeyBtn").fire("click");
    await settled();
    assert.equal(cache.geminiLastCheck.ok, true);
    assert.ok(!JSON.stringify(cache).includes(key));
    const reload = open(first.syncStore);
    await reload.ready();
    await settled();
    assert.equal(reload.byId.get("readyGemini").dataset.state, "ok");
    assert.equal(calls, 1);
    assert.equal(reload.patches.length, 0);
    const check = reload.sandbox.CST_GEMINI_CHECK;
    assert.equal(await check.read(key, "other"), null);
    assert.equal(await check.read("new-key", "auto"), null);
    await check.remember(key, "auto", false);
    assert.equal(await check.read(key, "auto"), false);
    reload.sandbox.chrome.storage.local.get = async () => { throw Error("offline"); };
    assert.equal(await check.read(key, "auto"), null);
});

test("an unsuccessful key save is not presented as saved", async t => {
    const p = runOptionsPage({}, { failWrite: true });
    t.after(p.close);
    await p.ready();
    const input = p.byId.get("geminiApiKeyInput");
    input.value = "fake";
    p.body.fire("input", { target: input, inputType: "insertFromPaste" });
    input.fire("input");
    await settled();
    assert.equal(p.byId.get("readyGemini").dataset.state, "warn");
    assert.ok(!p.syncStore.geminiApiKey);
});
