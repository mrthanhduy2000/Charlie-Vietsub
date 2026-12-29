const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { bgEnv } = require("./bg-env.js");

for (const matching of [true, false]) {
    test(matching ? "a new render cannot reuse a deleted take still in flight" :
        "forgetting unrelated audio preserves coalescing and the stored take", async () => {
        let notify, release;
        const started = new Promise(resolve => { notify = resolve; });
        const held = new Promise(resolve => { release = resolve; });
        const bodies = [];
        const worker = bgEnv(async (url, options) => {
            if (url.endsWith("/health")) return Response.json({ active: 0 });
            if (!url.endsWith("/v1/audio/speech")) throw new Error("Unexpected URL");
            const take = bodies.push(options.body);
            if (take === 1) { notify(); await held; }
            const audio = Buffer.alloc(48000);
            for (let i = 0; i < audio.length / 2; i++) audio.writeInt16LE(Math.round(5000 * Math.sin(i * take / 25)), i * 2);
            return new Response(audio);
        }, {}, { paidTts: false });
        const request = { action: "synthesizeSpeech", engine: "vieneu", text: "Đây là giọng đọc thử.", parts: [{ key: "one", weight: 1 }] };
        const first = worker.send(request);
        await started;
        const deletion = await worker.send({ action: "audioCacheDelete", keys: [matching ? "one" : "two"] });
        assert.equal(deletion.ok, true);
        const second = worker.send(request);
        const third = worker.send(request);
        // Wait for both hashes and registrations without relying on elapsed wall time.
        while (vm.runInContext("ttsRegistering.size", worker.sandbox)) await new Promise(resolve => setImmediate(resolve));
        release();
        const [old, next, concurrent] = await Promise.all([first, second, third]);
        for (const reply of [old, next, concurrent]) assert.equal(reply.ok, true, reply.error);
        assert.equal(bodies.length, matching ? 2 : 1);
        assert.equal(new Set(bodies).size, 1);
        assert.equal(old.parts[0].wav === next.parts[0].wav, !matching);
        assert.equal(next.parts[0].wav, concurrent.parts[0].wav);
        const stored = await worker.send(request);
        assert.equal(stored.fromCache, true);
        assert.equal(stored.parts[0].wav, next.parts[0].wav);
        assert.equal(vm.runInContext("activeAudioKeys.size", worker.sandbox), 0);
    });
}
