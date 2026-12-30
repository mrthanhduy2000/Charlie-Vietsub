// End-to-end release orchestration against disposable Git refs. Only the slow
// distribution builder is faked. The actual version scripts and atomic pushes run.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");

const python = ["python3", "python"].find(p =>
    spawnSync(p, ["-c", "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const options = { skip: !python && "requires Python 3.9+", timeout: 60000 };
const engine = "VieNeu-TTS/src/vieneu/speech.py";
const builder = `
const fs = require("node:fs");
const path = require("node:path");
const ext = path.join(process.argv[process.argv.indexOf("--out") + 1], "extension");
fs.mkdirSync(path.join(ext, "tools"), { recursive: true });
fs.copyFileSync("manifest.json", path.join(ext, "manifest.json"));
fs.copyFileSync("${engine}", path.join(ext, "tools/voice.py"));
`;

function sandbox(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "voice-release-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const cwd = path.join(root, "source repo");
    const remote = path.join(root, "local.git");
    const share = path.join(root, "initial share");
    const output = path.join(root, "outputs.txt");
    fs.mkdirSync(cwd);
    // No inherited repository, real GitHub output, credential helper, user
    // configuration or network protocol can affect the local release rehearsal.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        !/^(GIT_|GITHUB_|GH_|NODE_OPTIONS|NODE_TEST_CONTEXT)/i.test(key)));
    Object.assign(env, {
        HOME: root, USERPROFILE: root, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "ci@example.invalid",
        GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "ci@example.invalid",
        GITHUB_OUTPUT: output, PYTHONUTF8: "1", TZ: "Asia/Ho_Chi_Minh",
    });
    const run = (exe, ...args) => execFileSync(exe, args,
        { cwd, env, encoding: "utf8", stdio: "pipe", timeout: 20000 }).trim();
    const git = (...args) => run("git", ...args);
    const write = (name, data) => {
        fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
        fs.writeFileSync(path.join(cwd, name), data);
    };
    function commit(message) {
        git("add", "-A");
        git("commit", "-qm", message);
        git("push", "-q", "origin", "HEAD:refs/heads/main");
        return git("rev-parse", "HEAD");
    }
    const ref = name => git("--git-dir", remote, "rev-parse", name + "^{commit}");
    const cli = (...args) => run(python, "-B", "tools/voice-release.py", ...args);
    function prepare(source) {
        fs.writeFileSync(output, "");
        cli("prepare", source);
        return Object.fromEntries(fs.readFileSync(output, "utf8").trim().split(/\r?\n/).map(s => s.split("=")));
    }
    git("init", "-q", "-b", "main");
    git("init", "--bare", "-q", remote);
    git("remote", "add", "origin", remote);
    for (const f of ["voice-release.py", "release-changes.js", "bump-version.js"]) {
        write("tools/" + f, fs.readFileSync(path.join(__dirname, "../tools", f)));
    }
    write("tools/publish-share.js", builder);
    write("docs/changes/README.md", "Pending release notes\n");
    for (const f of ["manifest.json", "package.json"]) write(f, '{"version": "3.3.8"}\n');
    write("options.html", '<span class="header-badge">3.3.8</span>');
    write("popup.html", '<span class="brand-badge">3.3.8</span>');
    write("version-history.js", "const HISTORY = [\n];\nmodule.exports = { HISTORY };\n");
    write("build-info.js", "// initial\n");
    write(engine, "# original\n");
    commit("Initial extension and voice code");
    run(process.execPath, "tools/publish-share.js", "--out", share);
    git("init", "-q", "-b", "share", share);
    git("-C", share, "add", ".");
    git("-C", share, "commit", "-qm", "First installation");
    git("-C", share, "push", "-q", remote, "HEAD:refs/heads/share", "HEAD:refs/heads/share-staging");
    git("fetch", "-q", "origin");
    return { cli, git, ref, write, commit, prepare, live: ref("share") };
}

test("docs alone leave the installed version untouched and a dirty checkout cannot stage a release", options, t => {
    const { cli, git, ref, write, commit, prepare, live } = sandbox(t);
    write("README.md", "Documentation only\n");
    const source = commit("Docs only");
    const result = prepare(source);
    assert.equal(result.publish, "false");
    assert.equal(result.candidate, live);
    write(engine, "# uncommitted\n");
    assert.throws(() => cli("prepare", source), /clean triggering checkout/);
    assert.equal(ref("main"), source);
    assert.equal(ref("share"), live);
    assert.equal(ref("share-staging"), live);
    assert.equal(git("show", "HEAD:manifest.json"), '{"version": "3.3.8"}');
});

test("a voice-only change bumps once, stages the tested bytes and refuses stale or mismatched candidates", options, t => {
    const { cli, git, ref, write, commit, prepare, live } = sandbox(t);
    write(engine, "# optimized\n");
    const trigger = commit("Improve voice");
    cli("prepare", trigger, "--dry-run");
    assert.equal(ref("main"), trigger);
    assert.equal(ref("share-staging"), live);
    assert.equal(git("status", "--porcelain"), "");
    const release = prepare(trigger);
    const { candidate, source } = release;
    assert.equal(release.publish, "true");
    assert.equal(release.version, "3.3.9");
    assert.equal(ref("main"), source);
    assert.equal(ref("share"), live);
    assert.equal(ref("share-staging"), candidate);
    assert.equal(git("rev-parse", source + "^"), trigger);
    assert.equal(git("rev-parse", candidate + "^"), live);
    assert.equal(git("show", candidate + ":extension/tools/voice.py"), "# optimized");
    assert.equal(git("show", candidate + ":extension/manifest.json"), '{"version": "3.3.9"}');
    for (const file of ["build-info.js", "package.json", "options.html", "popup.html", "version-history.js"]) {
        assert.match(git("show", source + ":" + file), /3\.3\.9/, file);
    }
    assert.equal(git("status", "--porcelain"), "");
    cli("validate", source, candidate);
    assert.deepEqual(prepare(source), release, "retry reuses the tested Git object");
    write(engine, "# different bytes\n");
    assert.throws(() => cli("validate", source, candidate), /differs|clean|dirty/);
    write(engine, "# optimized\n");
    const changed = git("commit-tree", candidate + "^{tree}", "-p", candidate, "-m", "Concurrent stage");
    git("push", "-q", "origin", changed + ":refs/heads/share-staging");
    assert.throws(() => cli("validate", source, candidate), /superseded/);
    assert.equal(ref("share"), live);
});

test("an occupied release tag survives a failed promotion and the next source advances past it", options, t => {
    const { cli, git, ref, write, commit, prepare, live } = sandbox(t);
    write(engine, "# first revision\n");
    const first = prepare(commit("First candidate"));
    git("tag", "-a", "v3.3.9", first.source, "-m", "Test release");
    git("push", "-q", "origin", "refs/tags/v3.3.9");
    assert.deepEqual(prepare(first.source), first, "an annotated tag pointing at this exact source is reusable");
    // A release exists, but promotion to share did not complete.
    write(engine, "# next revision\n");
    const trigger = commit("New candidate after interrupted promotion");
    assert.throws(() => cli("validate", first.source, first.candidate), /superseded/);
    const second = prepare(trigger);
    assert.equal(second.version, "3.4.0");
    assert.equal(ref("refs/tags/v3.3.9"), first.source);
    assert.equal(ref("share"), live);
    assert.equal(git("show", second.candidate + ":extension/tools/voice.py"), "# next revision");
    cli("validate", second.source, second.candidate);
});
