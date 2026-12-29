// Timing at first movement can differ from the scheduler's start. Preserve
// both measures and never offset a late start with an early one.
function timingStats(starts) {
    const c = { takes: starts.length, measuredOnset: 0, late: 0, late2: 0, early: 0, positiveLag: 0,
        maxLag: 0, fast: 0, jumps: 0, nearJumps: 0, lag: [] };
    for (const [i,x] of starts.entries()) {
        const offset = x.playbackLag, prev = starts[i - 1];
        if (Number.isFinite(offset)) {
            c.measuredOnset++;
            c.late += +(offset > 0.5);
            c.late2 += +(offset > 2);
            c.early += +(offset < -0.5);
            c.positiveLag += Math.max(0, offset);
            c.maxLag = Math.max(c.maxLag, offset);
            c.lag.push(Math.max(0,offset));
        }
        c.fast += +(x.rate > 1.5);
        if (prev && x.t - prev.speechEnd < 0.8) {
            const delta = Math.abs(x.rate - prev.rate);
            c.jumps += +(delta > 0.150001);
            c.nearJumps += +(delta > 0.100001);
        }
    }
    return c;
}
function aggregateTiming(rows) {
    const totals = {};
    for (const row of rows) for (const [key,n] of Object.entries(row)) {
        if (key === "lag") continue;
        totals[key] = key === "maxLag" ? Math.max(totals[key] || 0, n) : (totals[key] || 0) + n;
    }
    const lag = rows.flatMap(row => row.lag).sort((a,b)=>a-b);
    const quantile = p => lag[Math.max(0, Math.ceil(lag.length * p)-1)] || 0;
    return { tracks: rows.length, ...totals, positiveLag: +(totals.positiveLag||0).toFixed(2),
        maxLag: +(totals.maxLag||0).toFixed(3), p95: +quantile(0.95).toFixed(3), p99: +quantile(0.99).toFixed(3) };
}

module.exports = { timingStats, aggregateTiming };
