// Popup readiness chips: one per requirement, readable in light and dark, built without innerHTML.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const R = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function lum(hex) {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("popup: the readiness strip sits above the hint and starts hidden", () => {
    const html = R("popup.html");
    assert.match(html, /id="readySteps"[^>]*hidden/);
    assert.ok(html.indexOf('id="readySteps"') < html.indexOf('id="readyHint"'));
});

test("popup: chips are built with textContent, never innerHTML", () => {
    const js = R("popup.js");
    const fn = js.split("async function veSanSang")[1].split("veSanSang();")[0];
    assert.match(fn, /createElement\("span"\)/);
    assert.doesNotMatch(fn, /innerHTML/);
});

test("popup: chip text colours pass WCAG AA on their chip backgrounds in both themes", () => {
    const css = R("theme-colors.css");
    for (const selector of [':root:not([data-theme="dark"])', ':root:not([data-theme="light"])', ':root[data-theme="dark"]']) {
        const rules = css.split(selector)[1]?.split("}")[0];
        assert.ok(rules, selector);
        const tokens = Object.fromEntries(Array.from(rules.matchAll(/--tc-([\w-]+):\s*(#[a-f0-9]{6});/gi), m => [m[1], m[2]]));
        for (const name of ["success", "warning"]) {
            const contrast = ratio(tokens[name], tokens[name + "-bg"]);
            assert.ok(contrast >= 4.5, selector + " " + name + " contrast " + contrast);
        }
    }
});

test("popup: the chip styles reach the design tokens and respect reduced motion via the shared file", () => {
    const css = R("popup.css");
    const html = R("popup.html");
    assert.match(html, /href="theme-colors\.css"/);
    assert.match(html, /href="ui-tokens\.css"/);
    assert.match(css, /\.ready-step\.ok\s*\{\s*color: var\(--tc-success\);\s*background: var\(--tc-success-bg\)/);
    assert.match(css, /\.ready-step\.todo\s*\{\s*color: var\(--tc-warning\);\s*background: var\(--tc-warning-bg\)/);
    assert.match(css, /animation: ready-in var\(--cst-dur-base/);
    assert.match(R("ui-tokens.css"), /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.001ms !important/);
});

test("the media controller keeps quick controls labelled and reachable at Chrome popup sizes", () => {
    const html = R("popup.html"), css = R("popup.css");
    for (const id of ["quickRate", "quickVoice", "quickVolume", "quickDuck"]) {
        assert.ok(html.includes('for="' + id + '"') && html.includes('id="' + id + '"'));
    }
    assert.match(css, /max-height:\s*600px;\s*overflow:\s*auto;/);
    assert.match(css, /max-width:\s*400px/);
    assert.match(css, /forced-colors:\s*active/);
    assert.match(css, /input\[type="range"\]:focus-visible/);
    assert.match(html, /id="quickAudio" hidden/);
    assert.match(html, /id="nowMeter" role="progressbar"/);
    assert.match(html, /id="saveProblem" role="status"/);
});
