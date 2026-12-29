#!/usr/bin/env node
// Developer-only: prepare private, complete local voice inputs for the unpacked extension.
// No video titles, URLs, API keys or unrelated storage are included.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const REG = require("./regress");
const BR = require("./batch-review");
const SIM = require("./playback-sim");
const PLAN = require("../dub-planner");
const ENG = require("../dub-engine");
const target = path.join(__dirname, "../tests/harness/lab-data/vieneu-input.json");

function list(withChrome) {
    const dirs = fs.readdirSync(REG.ARCHIVE, { withFileTypes: true })
        .filter(d => d.isDirectory()).map(d => path.join(REG.ARCHIVE, d.name)).sort();
    const store = withChrome ? require("./ext-storage").readStore(require("./platform-paths").extensionStore()) : null;
    return REG.savedVideos(BR.listVideos(dirs), store);
}

async function planTrack(groups) {
    const takes = [];
    // Only collect the actual provider's request at this stage. No audio measurements
    // are taken until the audit receives and decodes real VieNeu output.
    const provider = ENG.createVieneuProvider({ sendMessage: async msg => {
        const { text, speak, voice, breath, maxPause, slack, parts } = msg;
        if (!text.trim() || !speak.trim() || speak.length > 6000 || text.length > 6000) throw Error("Invalid speech plan");
        takes.push({ text, speak, voice, breath, maxPause, slack, key: parts[0].key });
        return { ok: true, parts: [{ wav: "" }] };
    } }, { localVoice: "Mỹ Duyên", localVoice2: "Thái Sơn" });
    const engine = new ENG.DubEngine({ video: { currentTime: 0, playbackRate: 1 }, providers: { primary: provider } },
        { secondVoice: true, keepAllSpeech: true });
    const speakerTurns = PLAN.speakerTurns(groups);
    provider.setCast(speakerTurns.genders);
    const script = engine.oneVoice(PLAN.buildDubScript(groups, { joinGroups: true, segSoft: 8, segHard: 11, headAt: 0, speakerTurns }));
    const plans = engine.plans = PLAN.planAll(script, { voiceModel: provider.voiceModel });
    for (const p of plans) p.voiceTag = engine.voiceName(p.speaker);
    for (const p of plans) p.tightPauses = engine.denseRatio(p) > ENG.SYNC.denseRatio;
    for (const p of plans) p.slackPauses = p.tightPauses ? 0 : engine.looseSlack(p);
    for (let i = 0; i < plans.length; i += 32) {
        await Promise.all(plans.slice(i, i + 32).map(async p => { p.audioKey = await provider.audioKey(p); }));
    }
    await provider.render(plans);
    if (takes.length !== plans.length) throw Error("Incomplete voice plan");
    return takes.map((take, i) => ({ ...take, start: plans[i].start, end: plans[i].end }));
}

async function main() {
    const tracks = [];
    for (const { file, snapshot } of list(process.argv.includes("--with-chrome"))) {
        const groups = SIM.realGroups(file, snapshot);
        if (!groups.length) throw Error("Empty saved source");
        tracks.push(await planTrack(groups));
        if (tracks.length % 25 === 0) console.log(tracks.length, "tracks prepared");
    }
    if (!tracks.length) throw Error("No inputs");
    const payload = JSON.stringify(tracks);
    if (process.argv.includes("--check")) {
        const existing = JSON.parse(fs.readFileSync(target, "utf8"));
        if (JSON.stringify(existing.tracks) !== payload) throw Error("Voice requests changed since this audit was prepared");
        console.log("All input requests, audio keys and timings match the pending audit.");
        return;
    }
    const hash = createHash("sha256").update(payload);
    for (const name of ["background.js", "cost-policy.js", "dub-audio.js", "tools/vieneu-asgi.py"]) {
        hash.update(fs.readFileSync(path.join(__dirname, "..", name)));
    }
    const id = hash.digest("hex");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = target + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ id, tracks }), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, target);
    console.log(JSON.stringify({ tracks: tracks.length, speech: tracks.filter(t => t.length).length,
        takes: tracks.flat().length, unique: new Set(tracks.flat().map(t => t.key)).size }));
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { planTrack, list };
