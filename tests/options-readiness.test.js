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
    assert.match(js, /geminiTest = \{ key, ok: !!\(r && r\.ok\) \};/);
    assert.match(js, /geminiTest\.key === key/, "a changed key falls back to 'chưa kiểm tra'");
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
    assert.match(html, /\.ready-chip\[data-state="err"\] \.ready-dot \{ background: #b3281a/, "the error dot is the only fixed colour");
});

function runOptionsPage(syncInit = {}) {
    const vm = require("node:vm");
    const syncStore = { ...syncInit };
    const patches = [];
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
            remove: () => {}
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
        Promise, Map, Set, Math, JSON, Date, RegExp, Array, Object, String, Number, URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
        performance: { now: () => 0 }, navigator: { platform: "MacIntel" }, localStorage: { getItem: () => null, setItem() {} },
        speechSynthesis: { getVoices: () => [], addEventListener() {}, cancel() {} },
        document: doc, addEventListener() {},
        CST_GLOSSARY_GROUPS: {
            ai: { label: "Trí tuệ nhân tạo", terms: ["LLM", "RAG", "agentic workflow"], vi: { llm: "mô hình ngôn ngữ lớn" } },
            med: { label: "Y khoa & sức khỏe", terms: ["retinol", "cortisol"], vi: {} },
            fin: { label: "Tài chính", terms: ["cash flow", "ETF"], vi: { "cash flow": "dòng tiền" } }
        },
        CST_resolveEnabledGroups: s => s.enabledGroups,
        chrome: {
            storage: {
                sync: { get: async d => (typeof d === "object" && !Array.isArray(d) && d ? { ...d, ...syncStore } : { ...syncStore }), set: async o => Object.assign(syncStore, o) },
                onChanged: { addListener() {} }
            },
            runtime: {
                lastError: null,
                getManifest: () => ({ version: "3.2.5" }),
                sendMessage: (m, cb) => {
                    if (m.action === "settingsPatch") { patches.push(m.values); Object.assign(syncStore, m.values); return cb && cb({ ok: true }); }
                    if (m.action === "localTtsStatus") return cb && cb({ ok: true, running: false });
                    return cb && cb({ ok: false });
                }
            }
        }
    };
    sb.window = sb; sb.globalThis = sb;
    vm.createContext(sb);
    for (const f of ["subtitle-style.js", "cost-policy.js", "shortcuts.js", "options.js"]) vm.runInContext(R(f), sb);
    return {
        byId, patches, syncStore, ready: () => readyCallbacks[0](),
        close: () => { closed = true; timers.forEach(id => clearTimeout(id)); timers.clear(); }
    };
}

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
