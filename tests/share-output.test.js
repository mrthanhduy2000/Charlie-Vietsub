const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { build } = require("../tools/publish-share.js");

function sandbox(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "share-safe-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return root;
}

test("a plain local build refuses an unrelated output before touching any of its contents", t => {
    const root = sandbox(t);
    const file = path.join(root, "README.md");
    fs.writeFileSync(file, "sentinel");
    const run = spawnSync(process.execPath, [require.resolve("../tools/publish-share.js"), "--out", root],
        { cwd: root, encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /Refusing an unrecognised share/);
    assert.equal(fs.readFileSync(file, "utf8"), "sentinel");
    assert.deepEqual(fs.readdirSync(root), ["README.md"]);
});

test("empty output and an identical plain rebuild work, but local edits and extras are preserved", t => {
    const root = sandbox(t);
    const dest = path.join(root, "fresh output");
    const version = build(dest);
    assert.equal(build(dest), version);
    const extra = path.join(dest, "extension", "notes.txt");
    fs.writeFileSync(extra, "sentinel");
    assert.throws(() => build(dest), /unknown or linked entry/);
    assert.equal(fs.readFileSync(extra, "utf8"), "sentinel");
    fs.unlinkSync(extra);
    const readme = path.join(dest, "README.md");
    fs.writeFileSync(readme, "personal draft");
    assert.throws(() => build(dest), /overwrite edits/);
    assert.equal(fs.readFileSync(readme, "utf8"), "personal draft");
});

test("output links, parent aliases and nested directory links do not redirect a build", t => {
    const root = sandbox(t);
    const target = path.join(root, "target");
    const link = path.join(root, "linked");
    const kind = process.platform === "win32" ? "junction" : "dir";
    fs.mkdirSync(target);
    fs.symlinkSync(target, link, kind);
    assert.throws(() => build(link), /link or non-directory/);
    assert.throws(() => build(path.join(link, "child")), /link or non-directory/);
    const dest = path.join(root, "bundle");
    build(dest);
    fs.renameSync(path.join(dest, "extension"), path.join(root, "moved"));
    fs.symlinkSync(target, path.join(dest, "extension"), kind);
    assert.throws(() => build(dest), /link inside/);
    assert.deepEqual(fs.readdirSync(target), []);
});

test("preflight protects a linked file even when its name belongs to the share", t => {
    const root = sandbox(t);
    const dest = path.join(root, "bundle");
    build(dest);
    const original = path.join(root, "original");
    fs.writeFileSync(original, "sentinel");
    const output = path.join(dest, "NOTICE");
    fs.unlinkSync(output);
    fs.linkSync(original, output);
    assert.throws(() => build(dest), /linked entry/);
    assert.equal(fs.readFileSync(original, "utf8"), "sentinel");
});
