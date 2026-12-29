// A local audit is append-only. Keep the last valid attempt per expected key.
const fs = require("node:fs");
const path = require("node:path");
const base = path.join(__dirname, "../tests/harness/lab-data");

function passed(row) {
    return row?.cache === true && !row.error && Number.isFinite(row.seconds) && row.seconds > 0 &&
        Number.isFinite(row.raw) && row.raw > 0 && Number.isFinite(row.ms) && row.ms >= 0;
}

function readLedger(tracks, contents) {
    const keys = new Set(tracks.flat().map(p => p.key));
    const data = new Map();
    const lines = contents.split("\n");
    let attempts = 0, rejected = 0;
    for (const [i, line] of lines.entries()) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line); } catch {
            // A crash can split an append. Such rows never count as a pass.
            if (i < lines.length - 1) rejected++;
            continue;
        }
        if (!keys.has(row?.key)) { rejected++; continue; }
        attempts++;
        if (!passed(data.get(row.key))) data.set(row.key, row);
    }
    return { data, attempts, rejected };
}

function readAudit() {
    const { id, tracks } = JSON.parse(fs.readFileSync(path.join(base, "vieneu-input.json"), "utf8"));
    if (!Array.isArray(tracks) || !tracks.some(t => t.length) || !/^[a-f0-9]{64}$/.test(id)) {
        throw Error("Invalid audit input");
    }
    const file = path.join(base, "vieneu-" + id + ".jsonl");
    const contents = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    return { tracks, file, ...readLedger(tracks, contents) };
}

module.exports = { passed, readLedger, readAudit };
