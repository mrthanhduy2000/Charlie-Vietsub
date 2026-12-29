#!/usr/bin/env node
// Feed observed generation times and final WAV lengths into the real scheduler.
// The virtual browser still models decoding, timer jitter and device latency.
const ENG = require("../dub-engine");
const SIM = require("./playback-sim");
const { list, planTrack } = require("./prepare-vieneu-audit");
const { readAudit, passed } = require("./vieneu-ledger");
const { timingStats, aggregateTiming } = require("./pace-metrics");

async function replayTrack(groups, track, data, warm = false, manualPrepare = false) {
    if (!track.length || !track.every(p => passed(data.get(p.key)))) throw Error("Incomplete waveform coverage");
    const plan = await planTrack(groups);
    if (JSON.stringify(plan) !== JSON.stringify(track)) throw Error("Current voice requests differ from recorded inputs");
    const recordings = new Map(track.map(p => [p.key, data.get(p.key)]));
    const store = warm ? track.map(p => [p.key, recordings.get(p.key).seconds]) : [];
    const r = await SIM.run(ENG, { groups, track, recordings, store, manualPrepare, settings: { secondVoice: true },
        wall: groups[groups.length-1].end + 5, trAhead: 1e9, trLat: () => 0, bgAbort: "queued",
        latency: "busy", drain: true, keepStarted: true });
    if (r.wordsLost !== 0 || r.wordsTwice !== 0 || r.dropped || r.cuts || r.skippedS || r.overlapTicks) {
        throw Error("Incomplete or overlapping playback");
    }
    const timing = timingStats(r.started);
    if (warm && r.serverRuns) throw Error("Unexpected synthesis during cached replay");
    if (timing.measuredOnset !== track.length) throw Error("Incomplete onset measurements");
    return { ...timing, ...(manualPrepare ? { prepareMs: r.prepareMs } : {}), scheduledLate: r.late, serverRuns: r.serverRuns };
}

async function main() {
    const { tracks, data } = readAudit();
    const videos = list(process.argv.includes("--with-chrome"));
    if (videos.length !== tracks.length) throw Error("Current source count differs from audit. Check --with-chrome.");
    const rows = [], warm = process.argv.includes("--warm");
    let pending = 0, notes = 0;
    for (const [i,track] of tracks.entries()) {
        if (!track.every(p => passed(data.get(p.key)))) { pending++; continue; }
        const { file, snapshot } = videos[i];
        const groups = SIM.realGroups(file, snapshot);
        if (!track.length) {
            if (!groups.length || (await planTrack(groups)).length) throw Error("Nonverbal source changed");
            notes++;
            continue;
        }
        rows.push(await replayTrack(groups, track, data, warm));
    }
    console.log(JSON.stringify({ model: "measured audio, simulated playback", warm, notes, pending, ...aggregateTiming(rows) }));
    if (pending && process.argv.includes("--require-complete")) process.exitCode = 1;
}

if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { replayTrack };
