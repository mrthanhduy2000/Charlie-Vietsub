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
