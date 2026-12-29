const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

function elements() {
    const fields = new Map();
    return id => {
        if (!fields.has(id)) {
            const classes = new Set();
            fields.set(id, {
                id, textContent: "", style: {}, dataset: {}, attrs: {}, events: {},
                addEventListener(type, handler) { this.events[type] = handler; },
                setAttribute(name, value) { this.attrs[name] = value; },
                replaceChildren(...children) { this.children = children; },
                classList: {
                    add: (...cs) => cs.forEach(c => classes.add(c)),
                    remove: (...cs) => cs.forEach(c => classes.delete(c)),
                    contains: c => classes.has(c),
                    toggle: (c, on) => on ? classes.add(c) : classes.delete(c)
                }
            });
        }
        return fields.get(id);
    };
}

async function openPopup(status, sync = {}) {
    const get = elements(), timers = [], tabs = [];
    const document = { visibilityState: "visible", getElementById: get,
        addEventListener(type, handler) { this[type] = handler; },
        createElement: name => get(Symbol(name)) };
    const chrome = {
        storage: { sync: { get: async d => ({ ...d, ...sync }) }, onChanged: { addListener() {} } },
        tabs: { query: async () => [{ id: 3, url: "https://example.org/sample" }],
            sendMessage: (_, msg) => status(msg.method), create: t => tabs.push(t.url) },
        runtime: { sendMessage: (msg, cb) => cb?.({ running: true }), getURL: s => s }
    };
    vm.runInNewContext(read("popup.js"), { document, window: {}, chrome,
        setTimeout: (run, ms) => timers.push({ run, ms }), clearTimeout() {} });
    await document.DOMContentLoaded();
    await flush();
    return { get, timers, tabs, document, chrome };
}

test("visible popup follows the voice after subtitles are ready, and stops polling when hidden", async () => {
    let reads = 0;
    const { get, timers, document } = await openPopup(() => ({
        active: true, xong: 8, tong: 8, dub: { on: true, health: ++reads === 1 ? "Đang tạo giọng" : "Đã sẵn sàng" }
    }), { dubMaxRate: 1.3 });
    assert.equal(get("nowCount").textContent, "Đã dịch xong");
    assert.equal(get("nowVoice").textContent, "Đang tạo giọng");
    assert.match(get("dubModeHint").textContent, /1,3×/);
    timers.shift().run();
    await flush();
    assert.equal(get("nowVoice").textContent, "Đã sẵn sàng");
    document.hidden = true;
    timers.shift().run();
    await flush();
    assert.equal(reads, 2);
    assert.equal(timers.length, 0);
});

test("progress stays below 100 until the final segment and cannot overflow on transient counts", async () => {
    let done = 999;
    const { get, timers } = await openPopup(() => ({ active: true, tong: 1000, xong: done }));
    assert.equal(get("nowMeter").attrs["aria-valuenow"], "99");
    assert.equal(get("nowBar").style.width, "99%");
    done = 1001;
    timers.shift().run();
    await flush();
    assert.equal(get("nowMeter").attrs["aria-valuenow"], "100");
    assert.equal(get("nowBar").style.width, "100%");
});

test("subtitle-only settings explain blocked speech and link straight to the responsible panel", async () => {
    const { get, tabs } = await openPopup(() => null, { geminiApiKey: "stored", costMode: "subtitles" });
    assert.match(get("dubModeHint").textContent, /Chỉ phụ đề/);
    assert.match(get("readyText").textContent, /Dịch & AI/);
    get("readyFix").onclick();
    get("costToday").events.click();
    assert.deepEqual(tabs, ["options.html#tab-gemini", "options.html#tab-data"]);
});

test("a delayed activation reply cannot restore a stopped popup", async () => {
    let finish, active = true;
    const { get } = await openPopup(method => {
        if (method === "translate") return new Promise(resolve => { finish = resolve; });
        if (method === "phimTat") { active = false; return { ok: true, on: false }; }
        return { active, busy: false };
    });
    const pending = get("translateBtn").events.click();
    await flush();
    await get("stopBtn").events.click();
    finish({ status: "success" });
    await pending;
    assert.equal(get("nowCard").hidden, true);
    assert.equal(get("btnLabel").textContent, "Bắt đầu dịch video");
    assert.equal(get("translateBtn").attrs["aria-busy"], "false");
    assert.match(get("status").textContent, /Đã tắt/);
});

test("stopping during a slow settings read prevents a paid retranslation from starting", async () => {
    let finish, requests = 0, active = true;
    const { get, chrome } = await openPopup(method => {
        if (method === "translate") requests++;
        if (method === "phimTat") { active = false; return { ok: true, on: false }; }
        return { active, busy: false };
    });
    chrome.storage.sync.get = () => new Promise(resolve => { finish = resolve; });
    const pending = get("translateBtn").events.click();
    await flush();
    await get("stopBtn").events.click();
    finish({ perCueMode: false });
    await pending;
    assert.equal(requests, 0);
    assert.equal(get("btnLabel").textContent, "Bắt đầu dịch video");
});

const stats = {
    ok: true, tr: { count: 3, bytes: 1024, maxBytes: 2048 },
    audio: { count: 2, bytes: 2048, maxBytes: 8192 },
    local: { count: 8, bytes: 1024 ** 2 },
    videos: { count: 7, fresh: 4, max: 100 }
};

async function cachePanel(send, ask = () => true) {
    const get = elements(), ctx = { document: { addEventListener() {} }, confirm: ask };
    vm.runInNewContext(read("options.js"), ctx);
    await ctx.bindCachePanel(get, send, () => {});
    return get;
}

test("video bytes never consume the translation meter and a failed inspection retires stale values", async () => {
    let result = stats;
    const get = await cachePanel(async () => result);
    assert.equal(get("cacheTrMeter").value, 1024);
    assert.equal(get("cacheTrMeter").max, 2048);
    assert.match(get("cacheLocal").textContent, /1 MB/);
    result = { ...stats, tr: null, partial: true };
    await get("cacheRefresh").events.click();
    assert.equal(get("cacheTrMeter").hidden, true);
    assert.equal(get("cacheAudioMeter").hidden, false);
    assert.match(get("cacheMessage").textContent, /Chưa đọc đủ/);
    result = null;
    await get("cacheRefresh").events.click();
    assert.equal(get("cacheReview").textContent, "");
    assert.equal(get("cacheAudioMeter").hidden, true);
    assert.equal(get("cacheGrid").attrs["aria-busy"], "false");
});

test("audio-only clear does not warn about paying for translations and locks duplicate actions", async () => {
    let finish, prompt;
    const requests = [];
    const get = await cachePanel(async req => {
        requests.push(req);
        if (req.action === "cacheStats") return stats;
        return new Promise(resolve => { finish = resolve; });
    }, text => { prompt = text; return true; });
    const pending = get("clearAudioCache").events.click();
    assert.match(prompt, /Bản dịch và tiến độ vẫn còn/);
    assert.doesNotMatch(prompt, /Gemini/);
    await get("clearAllCache").events.click();
    await get("cacheRefresh").events.click();
    assert.equal(requests.length, 2);
    assert.equal(requests[1].which, "audio");
    finish({ ...stats, audio: { ...stats.audio, bytes: 0, count: 0 } });
    await pending;
    assert.equal(get("cacheAudioMeter").value, 0);
    assert.equal(get("clearAllCache").attrs["aria-disabled"], "false");
});
