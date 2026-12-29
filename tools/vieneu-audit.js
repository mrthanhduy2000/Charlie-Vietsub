#!/usr/bin/env node
// Render full local speech requests, measure actual PCM and WAV, retain only numeric observations.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { bgEnv } = require("../tests/bg-env");
const AUDIO = require("../dub-audio");
const { LOCAL_TTS } = require("../cost-policy");
const base = path.join(__dirname, "../tests/harness/lab-data");

function sweepOrder(tracks) {
    // Start with a dense short sample from each voiced track, then fill the tracks in rounds.
    const rows = tracks.filter(t => t.length).map(t => {
        const rank = p => p.text.split(/\s+/).length / Math.max(0.6, p.end - p.start);
        const candidates = t.filter(p => p.text.length >= 18 && p.text.length <= 58);
        const head = (candidates.length ? candidates : t).reduce((a,b) => rank(a) >= rank(b) ? a : b);
        const i = t.indexOf(head);
        return [head, ...t.slice(0, i), ...t.slice(i + 1)];
    });
    const order = [];
    const depth = Math.max(0, ...rows.map(t => t.length));
    for (let i = 0; i < depth; i++) for (const row of rows) if (row[i]) order.push(row[i]);
    return order;
}

function signalCheck(samples, sr, words) {
    if (sr !== LOCAL_TTS.sampleRate || samples.length <= sr * 0.06) return "format";
    let active = 0, clips = 0, sum = 0;
    for (const x of samples) {
        if (!Number.isFinite(x)) return "invalid";
        if (Math.abs(x) > 0.005) active++;
        if (Math.abs(x) >= 0.999) clips++;
        sum += x * x;
    }
    if (active < sr * 0.02 || sum / samples.length < 0.00001) return "quiet";
    if (clips > samples.length * 0.01) return "clipped";
    if (words >= 5 && samples.length * 12 < words * sr) return "short";
    return null;
}

async function localClient() {
    const home = process.env.VIENEU_HOME || path.join(require("node:os").homedir(), "VieNeu-TTS");
    const python = path.join(home, ".venv", "bin", "python");
    const child = spawn(python, ["-B", "-u", path.join(__dirname, "vieneu-asgi.py")], { stdio: ["pipe", "pipe", "inherit"] });
    let failure;
    child.on("error", e => { failure = e; });
    child.stdin.on("error", e => { failure = e; });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const next = async () => {
        const timeout = setTimeout(() => child.kill(), 180000);
        try {
            const { value, done } = await lines.next();
            if (done) throw failure || Error("VieNeu stopped");
            return JSON.parse(value);
        } finally { clearTimeout(timeout); }
    };
    if (!(await next()).ready) throw Error("VieNeu did not initialize");
    return {
        close: () => child.stdin.end(),
        async fetch(url, opts = {}) {
            if (!String(url).startsWith(LOCAL_TTS.url + "/")) throw Error("Non-local request denied");
            const route = url.slice(LOCAL_TTS.url.length);
            if (failure || child.exitCode !== null || child.killed) throw failure || Error("VieNeu stopped");
            opts.signal?.throwIfAborted();
            child.stdin.write(JSON.stringify({ route, body: opts.body ? JSON.parse(opts.body) : null }) + "\n");
            // Drain even a late response so it can never be paired with the next request.
            const r = await next();
            opts.signal?.throwIfAborted();
            if (r.error) throw Error(r.error);
            return new Response(Buffer.from(r.data, "base64"), { status: r.status });
        }
    };
}

function summary(tracks, data) {
    const rows = tracks.filter(t => t.length), ok = p => data.get(p.key)?.seconds > 0 && data.get(p.key).cache;
    const results = [...data.values()].filter(r => r.seconds > 0 && r.cache);
    const sum = k => results.reduce((n, r) => n + r[k], 0);
    const rtf = results.map(r => r.ms / (r.seconds * 1000)).sort((a,b) => a-b);
    const n = rtf.length;
    const warm = results.filter(r => !r.cold && r.ms < 60000);
    const totalRaw = warm.reduce((s,r) => s + r.raw, 0);
    return { sources: tracks.length, speech: rows.length, covered: rows.filter(t => t.some(ok)).length,
        complete: rows.filter(t => t.every(ok)).length, measured: results.length, failed: data.size - results.length,
        validated: rows.reduce((n,t) => n + t.filter(ok).length,0), required: rows.reduce((n,t) => n+t.length,0),
        unique: new Set(rows.flat().map(p => p.key)).size,
        seconds: +sum("seconds").toFixed(2), generationSeconds: +(sum("ms")/1000).toFixed(1),
        medianRtf: n ? +((rtf[n>>1] + rtf[(n-1)>>1]) / 2).toFixed(3) : null,
        warmRawRtf: totalRaw ? +(warm.reduce((s,r) => s+r.ms,0) / (1000*totalRaw)).toFixed(3) : null,
        realtime: rtf.filter(v => v < 1).length, cache: results.filter(r=>r.cache).length };
}

async function main() {
    const { id, tracks } = JSON.parse(fs.readFileSync(path.join(base, "vieneu-input.json")));
    const order = sweepOrder(tracks);
    if (!order.length || !/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid corpus");
    const file = path.join(base, "vieneu-" + id + ".jsonl");
    const data = new Map();
    if (fs.existsSync(file)) for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (!line) continue;
        try { const item = JSON.parse(line); data.set(item.key, item); } catch { /* interrupted last record */ }
    }
    console.log(summary(tracks, data));
    if (process.argv.includes("--status")) return;
    const client = await localClient();
    const worker = bgEnv(client.fetch, {}, { paidTts: false });
    try {
        const health = await worker.send({ action: "localTtsStatus" });
        if (!health.running) throw Error("No local voice");
        console.log("Ready", health.backend, health.model);
        const limit = process.argv.includes("--full") ? Infinity : tracks.filter(t => t.length).length;
        let count = 0, consecutive = 0;
        const attempted = new Set();
        for (const p of order) {
            const passed = x => data.get(x.key)?.seconds > 0 && data.get(x.key).cache;
            if (attempted.has(p.key) || passed(p)) continue;
            if (limit !== Infinity && tracks.every(t => !t.length || t.some(passed))) break;
            attempted.add(p.key);
            const request = { ...p, action: "synthesizeSpeech", engine: "vieneu", parts: [{ key: p.key, weight: 1 }] };
            const result = await worker.send(request);
            const row = { key: p.key };
            if (result.ok && result.parts?.[0] && !result.fromCache) {
                const { samples, sampleRate } = AUDIO.decodeWav(AUDIO.base64ToBytes(result.parts[0].wav));
                const seconds = samples.length / sampleRate;
                const flag = signalCheck(samples, sampleRate, p.text.trim().split(/\s+/).length);
                if (flag) row.error = flag;
                else if (Math.abs(result.parts[0].duration - seconds) < 0.001) {
                    const again = await worker.send(request);
                    Object.assign(row, { seconds, ms: result.timing.generationMs, raw: result.timing.rawAudioSeconds,
                        cold: !!result.timing.cold, cache: !!again.fromCache && again.parts?.[0]?.wav === result.parts[0].wav });
                    if (!row.cache) row.error = "cache";
                }
            }
            if (!row.seconds && !row.error) row.error = result.errorType || "invalid";
            consecutive = row.error ? consecutive + 1 : 0;
            data.set(p.key, row);
            fs.appendFileSync(file, "\n" + JSON.stringify(row), { mode: 0o600 });
            count++;
            if (count <= 3 || count % 20 === 0 || row.error) console.log(JSON.stringify({ count, last: row.error || "ok", ...summary(tracks,data) }));
            if (consecutive === 4) throw Error("Four failures in sequence");
        }
        const end = summary(tracks, data);
        console.log(end);
        if (end.covered !== end.speech || end.failed || end.measured !== end.cache ||
            (limit === Infinity && end.validated !== end.required)) process.exitCode = 1;
    } finally { client.close(); }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { summary, sweepOrder, signalCheck };
