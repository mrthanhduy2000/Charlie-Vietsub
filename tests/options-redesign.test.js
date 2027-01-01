const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const R = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("cost tab draws a daily bar chart from the saved per-day history only", () => {
    const js = R("options.js");
    assert.ok(js.includes("const dailyCostChart = (points, today)"), "chart helper exists");
    assert.ok(/r\.history\[k\]\.trUsd[\s\S]{0,80}r\.history\[k\]\.ttsUsd/.test(js), "bar height reads the stored per-day costs");
    assert.ok(js.includes('role="img"') && js.includes("aria-label="), "chart has an accessible name");
});

test("options chart styles use theme variables, not hard-coded colours", () => {
    const html = R("options.html");
    const block = html.slice(html.indexOf(".cost-chart {"), html.indexOf(".cost-bar-label {") + 60);
    assert.ok(block.includes("var(--primary)") && block.includes("var(--text-sub)"));
    assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(block), "no hex colours in chart styles");
});

test("VieNeu status shows one short line, not the rhythm paragraph", () => {
    const js = R("options.js");
    assert.ok(js.includes("Miễn phí, chạy trên máy này, lời thoại không gửi ra ngoài."));
    assert.ok(!js.includes("Nhịp nói tự đều theo từng giọng"), "long technical paragraph removed");
});

test("Gemini key test: success shows one line, details hide behind a disclosure", () => {
    const js = R("options.js");
    assert.ok(js.includes('<details class="key-details">'), "details element wraps the extra facts");
    assert.ok(js.includes("✓ Gemini đang hoạt động"), "one-line success title");
    assert.ok(!js.includes("• Tốc độ phản hồi"), "bullet list removed from the success state");
});

// Optional offline layout check on Linux builders or any machine with CST_LAYOUT_CHROME.
// Only the product HTML/CSS and a synthetic saved style enter the temporary profile.
test("settings reflow keeps the picker, preview and actions visible at phone and laptop widths", t => {
    const browser = process.env.CST_LAYOUT_CHROME || (process.platform === "linux" ? "/usr/bin/google-chrome" : "");
    if (!browser || !fs.existsSync(browser)) return t.skip("Set CST_LAYOUT_CHROME to a local Chrome binary for layout checks");
    const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "charlie-layout-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const sizes = [320, 376, 620, 800, 1024, 1081, 1160, 1280, 1470];
    const html = R("options.html")
        .replace(/<script\b[\s\S]*?<\/script>/gi, "")
        .replace(/<link href="([\w-]+\.css)"[^>]+>/g, (_, file) => "<style>" + R(file) + "</style>")
        .replace("url('images/preview-lake.webp')", "none")
        .replace('id="subFontFamily" class="form-select" aria-describedby="fontStatus"></select>',
            'id="subFontFamily" class="form-select" aria-describedby="fontStatus"><option>Times New Roman</option></select>');
    const measure = () => {
        const results = [];
        for (const frame of document.querySelectorAll("iframe")) {
            const doc = frame.contentDocument;
            const pick = query => doc.querySelector(query).getBoundingClientRect();
            const width = doc.documentElement.clientWidth;
            const font = doc.getElementById("subFontFamily");
            const context = document.createElement("canvas").getContext("2d");
            const style = frame.contentWindow.getComputedStyle(font);
            context.font = style.fontSize + " " + style.fontFamily;
            const label = context.measureText(font.options[0].text).width;
            const room = font.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const sheet = pick(".sheet"), preview = pick("#previewContainer");
            const overlap = Math.min(sheet.right, preview.right) - Math.max(sheet.left, preview.left) > 1 &&
                Math.min(sheet.bottom, preview.bottom) - Math.max(sheet.top, preview.top) > 1;
            const controls = ["#largerSize", "#smallerSize", "#zoomPreview", "#styleFocus", "#sceneLight", "#resetDefaultBtn"].map(pick);
            const clipped = controls.filter(r => r.width < 24 || r.height < 24 || r.left < -1 || r.right > width + 1).length;
            results.push({ width, spill: doc.documentElement.scrollWidth - width, overlap, clipped, spare: Math.floor(room - label) });
        }
        document.body.textContent = JSON.stringify(results);
    };
    const source = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    const frames = sizes.map(w => '<iframe style="border:0;width:' + w + 'px;height:2400px" srcdoc="' + source + '"></iframe>');
    const file = path.join(root, "check.html");
    fs.writeFileSync(file, '<!doctype html><meta charset="utf-8"><body>' + frames.join("") +
        '<script>window.onload = (' + measure + ');</script>');
    const output = require("node:child_process").execFileSync(browser, [
        "--headless", "--no-first-run", "--disable-background-networking", "--user-data-dir=" + path.join(root, "profile"),
        "--dump-dom", require("node:url").pathToFileURL(file).href
    ], { timeout: 45000, encoding: "utf8", maxBuffer: 3000000 });
    const lines = output.match(/<body>(\[.*?\])<\/body>/);
    assert.ok(lines, "Chrome did not return layout measurements");
    const results = JSON.parse(lines[1]);
    assert.deepEqual(results.map(r => r.width), sizes);
    for (const item of results) {
        assert.ok(item.spill <= 1 && item.spare >= 0 && !item.overlap && !item.clipped, JSON.stringify(item));
    }
    t.diagnostic(results.length + " viewport widths, minimum unused font space " + Math.min(...results.map(r => r.spare)) + " px");
});

// Use the installed Linux test runner's isolated Chrome. No account, ports, network
// calls, customer profile, extension install or external fonts are involved.
test("interactive Chrome audit of settings, search and popup at actual viewport heights", { timeout: 90000 }, async t => {
    const binary = process.platform === "linux" && "/usr/bin/google-chrome";
    if (!binary || !fs.existsSync(binary) || typeof WebSocket === "undefined") return t.skip("Linux Chrome and Node 22 required");
    const { execFileSync, spawn } = require("node:child_process");
    const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "charlie-ui-"));
    const url = require("node:url").pathToFileURL;
    const base = url(path.resolve(__dirname, "..") + path.sep).href;
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const chrome = spawn(binary, ["--headless", "--no-first-run", "--disable-extensions", "--disable-background-networking",
        "--host-resolver-rules=MAP * ~NOTFOUND", "--hide-scrollbars", "--user-data-dir=" + root, "--remote-debugging-pipe", "about:blank"],
        { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
    t.after(async () => {
        chrome.kill();
        await wait(300);
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    });
    let seq = 0, sessionId, buffer = "";
    const pending = new Map();
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => { pending.delete(id); reject(Error(method + " timed out")); }, 12000);
        pending.set(id, value => { clearTimeout(timer); value.error ? reject(Error(value.error.message)) : resolve(value.result); });
        chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
    chrome.stdio[4].setEncoding("utf8").on("data", bytes => {
        buffer += bytes;
        let at;
        while ((at = buffer.indexOf("\0")) !== -1) {
            const message = JSON.parse(buffer.slice(0, at));
            buffer = buffer.slice(at + 1);
            pending.get(message.id)?.(message);
            pending.delete(message.id);
        }
    });
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    sessionId = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
    await send("Page.enable");
    await send("Performance.enable");
    const evaluate = async expression => {
        const reply = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
        return reply.result.value;
    };
    const setSize = (width, height, deviceScaleFactor = 1) =>
        send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
    const sizes = [[320,568],[376,600],[620,700],[621,700],[800,600],[801,600],[1024,768],[1080,720],[1081,720],
        [677,700],[678,700],[672,700],[673,700],[787,700],[788,700],[999,700],[1000,700],[374,600],[375,600],[420,600],[421,600],[880,700],[881,700],[1160,760],[1280,800],[1440,900],[1470,956],[1920,1080]];
    const seed = () => {
        localStorage.setItem("cstUiTheme", "dark");
        localStorage.setItem("cst_extension_storage_v8", JSON.stringify({ uiTheme: "dark", subStyle: { fontFamily: "system" },
            dubEnabled: true, dubLocalVoice: "Kim Thanh", geminiApiKey: "offline-fixture", dualMode: true }));
        window.issues = [];
        for (const name of ["error","unhandledrejection"]) addEventListener(name, e => issues.push(e.message || String(e.reason)));
    };
    const fixture = () => {
        const status = { site: "youtube", title: "Từ ý tưởng đến sản phẩm đầu tiên", active: true,
            busy: false, xong: 64, tong: 100, dub: { on: true, voice: "Kim Thanh" } };
        chrome.tabs.query = async () => [{ id: 1, url: "https://www.youtube.com/watch?v=example", title: status.title }];
        chrome.tabs.sendMessage = async () => status;
        const post = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = (msg, cb) => {
            if (msg.action !== "localTtsStatus") return post(msg, cb);
            const ok = { ok: true, running: true };
            if (cb) cb(ok);
            return Promise.resolve(ok);
        };
        const observer = new MutationObserver(() => {
            if (document.querySelector("#saveStatus.show") || document.getElementById("nowTitle")?.textContent === status.title) {
                window.interactiveAt = performance.now();
                observer.disconnect();
            }
        });
        observer.observe(document.documentElement, { childList: true, attributes: true, subtree: true });
    };
    const stats = async () => {
        const values = Object.fromEntries((await send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
        return { nodes: values.Nodes, listeners: values.JSEventListeners, heap: Math.round(values.JSHeapUsedSize / 1024),
            task: Math.round(values.TaskDuration * 1000), dom: await evaluate("document.getElementsByTagName('*').length") };
    };
    // A release reviewer can request compact fixture images explicitly on a test push.
    // Only these generated test pages are captured, never the developer's browser.
    const proof = process.env.GITHUB_WORKFLOW === "test" && process.env.GITHUB_EVENT_NAME === "push" &&
        execFileSync("git", ["log", "-1", "--format=%B"], { encoding: "utf8" }).includes("[ui-proof]");
    async function capture(name) {
        if (!proof) return;
        await wait(260);
        const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 74 });
        for (let start = 0; start < data.length; start += 3800) {
            t.diagnostic("UI-JPEG " + name + " " + start + " " + data.slice(start, start + 3800));
        }
    }
    for (const page of ["options", "popup"]) {
        const file = path.join(root, page + ".html");
        const shim = '<script src="chrome-shim.js"></script>';
        const html = R(page + ".html").replace("<head>", '<head><base href="' + base + '"><script>(' + seed + ')()</script>')
            .replace(shim, shim + "<script>(" + fixture + ")()</script>");
        fs.writeFileSync(file, html);
        const popup = page === "popup";
        await setSize(...(popup ? [376,600] : [1280,800]));
        const ready = [];
        for (let run = 0; run < 6; run++) {
            const target = url(file).href + "?run=" + run;
            await send("Page.navigate", { url: target });
            let ms;
            for (let retry = 0; retry < 120 && !ms; retry++) {
                await wait(25);
                ms = await evaluate("location.href===" + JSON.stringify(target) + " && window.interactiveAt").catch(() => null);
            }
            if (!ms) t.diagnostic(JSON.stringify(await evaluate("[document.readyState,window.issues]")));
            assert.ok(ms, page + " did not become interactive");
            ready.push(+ms.toFixed(1));
        }
        const initial = await stats();
        await wait(500);
        const idle = await stats();
        await capture(page + "-dark");
        const measurements = [];
        for (const [w,h] of popup ? [[320,568],[360,600],[376,600],[400,600]] : sizes) {
            await setSize(w,h);
            const item = await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{' +
                'const p=document.getElementById("previewContainer")?.getBoundingClientRect();' +
                'r([innerWidth,innerHeight,document.documentElement.scrollWidth-innerWidth,Math.round(p?.width||0),Math.round(p?.height||document.body.scrollHeight)])})))');
            measurements.push(item);
        }
        t.diagnostic("UI-SUMMARY " + JSON.stringify({ page, ready, initial, idle, measurements, errors: await evaluate("issues") }));
        assert.deepEqual(await evaluate("issues"), []);
        await setSize(...(popup ? [376,600] : [1280,800]));
        await evaluate('document.documentElement.dataset.theme="light"');
        if (popup) {
            // A short initial host frame must not lock the intrinsic preferred height.
            await setSize(376,265);
            assert.ok(await evaluate('document.getElementById("appContainer").offsetHeight > 300'));
            await evaluate('document.getElementById("quickAudio").open=true');
            await setSize(320,568);
            await capture("controls");
            assert.ok(measurements.every(([w,h,spill,,height]) => spill <= 1 && height <= h + 1));
            const accessible = await evaluate('(() => {const control=document.getElementById("quickDuck");control.focus();return control.getBoundingClientRect().bottom <= innerHeight})()');
            assert.equal(accessible, true, "last audio control scrolls into view");
            continue;
        }
        await evaluate('document.getElementById("navtab-tab-dubbing").click()');
        for (const w of [1280, 376]) {
            await setSize(w, 800);
            const gap = await evaluate(`(() => {
                const box = id => document.getElementById(id).getBoundingClientRect();
                return box("rateHelp").top - Math.max(box("dubLocalVoice").bottom, box("dubMaxRate").bottom);
            })()`);
            assert.ok(gap >= 10, "voice help needs space below both selectors at " + w);
        }
        await setSize(1280,800);
        await evaluate('document.getElementById("navtab-tab-subtitle").click()');
        await capture("options-light");
        await setSize(376,600);
        await capture("narrow");
        await setSize(1470,956);
        await capture("wide");
        await evaluate('document.getElementById("navtab-tab-data").click()');
        await capture("data");
        await evaluate('document.getElementById("navtab-tab-subtitle").click()');
        await setSize(1280,800);
        const run = async () => {
            const byId = id => document.getElementById(id), sample = [], delay = [], hits = [];
            const dialog = byId("settingsFinder"), input = byId("finderInput");
            for (let i = 0; i < 40; i++) {
                byId("openFinder").click();
                input.value = ["Giãn dòng", "Vàng ấm", "Dễ đọc", "Bo góc", "Độ đậm chữ"][i % 5];
                const start = performance.now();
                input.dispatchEvent(new Event("input", { bubbles: true }));
                byId("finderList").getBoundingClientRect();
                sample.push(performance.now() - start);
                if (i < 5) {
                    byId("finderList").querySelector("button")?.click();
                    await new Promise(resolve => requestAnimationFrame(resolve));
                    hits.push(document.activeElement.id);
                }
                if (dialog.open) dialog.close();
            }
            for (let i = 0; i < 40; i++) {
                const start = performance.now();
                byId(i % 2 ? "smallerSize" : "largerSize").click();
                byId("previewBox").getBoundingClientRect();
                delay.push(performance.now() - start);
            }
            for (let i = 0; i < 20; i++) {
                byId("zoomPreview").click();
                byId("cinema").close();
                await new Promise(resolve => requestAnimationFrame(resolve));
            }
            const p95 = arr => +arr.sort((a,b) => a-b)[Math.ceil(arr.length * .95)-1].toFixed(2);
            return { search: p95(sample), change: p95(delay), hits, focus: document.activeElement.id };
        };
        await send("HeapProfiler.collectGarbage");
        const beforeCycles = await stats();
        const interaction = await evaluate("(" + run + ")()");
        await wait(350);
        await send("HeapProfiler.collectGarbage");
        t.diagnostic("UI-TIMING " + JSON.stringify({ interaction, beforeCycles, final: await stats() }));
        const verify = async () => {
            const get = id => document.getElementById(id), box = get("previewBox"), frame = get("previewContainer");
            const choose = (id, value) => {
                get(id).value = value;
                get(id).dispatchEvent(new Event("change", { bubbles: true }));
            };
            let checked = 0, clipped = 0;
            for (const sample of ["short", "long", "tones"]) {
                choose("studioSample", sample);
                for (const side of ["top", "bottom"]) {
                    choose("subPosition", side);
                    for (const n of [50,100,200,300]) {
                        choose("subFontSize", String(n));
                        for (const id of ["subModeSingle", "subModeDual", "flipLines"]) {
                            get(id).click();
                            const f = frame.getBoundingClientRect(), b = box.getBoundingClientRect();
                            if (b.left < f.left-1 || b.right > f.right+1 || b.top < f.top-1 || b.bottom > f.bottom+1 ||
                                box.scrollWidth > box.clientWidth+1 || box.scrollHeight > box.clientHeight+1) clipped++;
                            checked++;
                        }
                    }
                }
            }
            return { checked, clipped };
        };
        const check = [];
        for (const [w,h] of [[320,568],[1081,720],[1470,956]]) {
            await setSize(w,h);
            check.push(await evaluate("(" + verify + ")()"));
        }
        const reflow = [];
        for (const scale of [1.25, 1.5, 2]) {
            await setSize(Math.floor(1280/scale), Math.floor(800/scale), scale);
            reflow.push(await evaluate("[innerWidth, document.documentElement.scrollWidth - innerWidth]"));
        }
        await setSize(1280,800);
        await evaluate('document.getElementById("sceneLight").click();document.getElementById("studioSample").value="short";document.getElementById("subFontSize").value=100;document.getElementById("subFontSize").dispatchEvent(new Event("change"));document.getElementById("zoomPreview").click()');
        await capture("zoom");
        const zoomFit = await evaluate('document.getElementById("zoomUndo").getBoundingClientRect().bottom <= document.getElementById("cinema").getBoundingClientRect().bottom');
        assert.equal(zoomFit, true, "zoom toolbar visible without scrolling on laptop");
        for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await wait(100);
        const focus = await evaluate("[document.getElementById('cinema').open,document.activeElement.id]");
        await send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }, { name: "prefers-reduced-motion", value: "reduce" }] });
        const forced = await evaluate("[matchMedia('(forced-colors: active)').matches,getComputedStyle(document.querySelector('button')).transitionDuration]");
        await send("Emulation.setEmulatedMedia", { features: [] });
        t.diagnostic("UI-FIT " + JSON.stringify({ check, reflow, forced, focus, issues: await evaluate("issues") }));
        assert.deepEqual(focus, [false,"zoomPreview"]);
        assert.ok(check.every(sample => !sample.clipped), "subtitle overflow");
        assert.ok(reflow.every(row => row[1] <= 1));
        for (const [w,,spill,width,height] of measurements) {
            assert.ok(spill <= 1 && Math.abs(width * 9 / 16 - height) <= 1, "stage ratio at " + w);
            const previous = measurements.find(row => row[0] === w - 1);
            if (previous) assert.ok(Math.abs(previous[3] - width) <= 2, "stage jump at " + w);
        }
        assert.deepEqual(interaction.hits, ["subLineHeight", "styleWarm", "styleFocus", "subBorderRadius", "subFontWeight"]);
        assert.deepEqual(await evaluate("issues"), []);

    }
});
