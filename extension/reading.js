// Untimed course readings share one seekable cursor with the optional original audio.
(function (root) {
    "use strict";
    if (root.CST_READING?.protect) return;
    const block = "h1,h2,h3,h4,h5,h6,p,li,th,td,blockquote,figcaption,caption,dt,dd";
    const skip = "script,style,button,form,textarea,input,select,nav,aside,[hidden],[aria-hidden=true],[contenteditable=true],[role=button],svg";
    const clean = s => String(s || "").replace(/\s+/gu, " ").trim();
    const isPrompt = path => /\/discussionPrompt\/[^/]+/i.test(path);
    const lessonPath = path => (isPrompt(path) || /\/(?:supplement|reading|article|text|lesson)\/[^/]+/i.test(path))
        && !/\/(?:quiz|exam|assignment|discussion|peer-review|lecture|gradedLti|practice)(?:\/|$)/i.test(path);
    // Coursera can start its audio before the article, translations or main
    // content script exist. Register once in the isolated world at document_start.
    function protect(doc, path, enabled) {
        let route = "", originalMode = false, allowed, requestedUntil = 0;
        function refresh() {
            const next = path();
            if (next !== route) {
                route = next;
                originalMode = false;
                requestedUntil = 0;
                allowed = null;
            }
            return lessonPath(route) && !isPrompt(route) && enabled();
        }
        function intent(e) {
            if (!e.isTrusted || !refresh()) return;
            const controls = e.target?.closest?.('[data-testid="audio-player-controls"]');
            const button = e.target?.closest?.("button");
            if (e.target?.tagName === "AUDIO" || (controls && button && controls.querySelector("button") === button)) {
                requestedUntil = Date.now() + 1800;
            }
        }
        function intercept(e) {
            const a = e.target;
            if (!refresh() || originalMode || a?.tagName !== "AUDIO") return;
            if (!a.matches?.('[data-testid="audio-element"],[data-testid="audio-player"] audio')
                && !(doc.querySelectorAll("audio").length === 1 && doc.querySelector('[data-testid="cml-viewer"],main article'))) return;
            if (e.type === "pause") {
                if (allowed === a && a.paused) allowed = null;
                return;
            }
            if (a.paused || allowed === a) return;
            if (Date.now() < requestedUntil) {
                requestedUntil = 0;
                allowed = a;
                return;
            }
            a.pause();
        }
        const events = ["play", "playing", "pause"];
        for (const name of events) doc.addEventListener(name, intercept, true);
        doc.addEventListener("click", intent, true);
        return {
            original(value) {
                refresh();
                originalMode = value;
                if (!value) { allowed = null; requestedUntil = 0; }
            },
            manual(a) { return refresh() && !!a && allowed === a; },
            dispose() {
                for (const name of events) doc.removeEventListener(name, intercept, true);
                doc.removeEventListener("click", intent, true);
            }
        };
    }

    let guard, autoEnabled = true, settingsReady = false;
    if (/(^|\.)coursera\.org$/i.test(root.location?.hostname) && root.chrome?.runtime?.id) {
        guard = protect(document, () => location.pathname, () => {
            try { return !!chrome.runtime.id && autoEnabled; } catch { return false; }
        });
        chrome.storage.sync.get({ autoTranslate: true }).then(saved => {
            if (!settingsReady) autoEnabled = saved.autoTranslate !== false;
        }).catch(() => {});
    }

    // Only the dedicated instructor slot is eligible. Replies are also CML,
    // sometimes longer than the prompt, so never rank viewers on this route.
    function promptSource(doc) {
        const selector = '[data-testid="DiscussionPrompt"],.discussion-prompt-content .rc-DiscussionPrompt';
        const excluded = skip + ',[role=dialog],[role=textbox],[role=feed],[role=article],form,[data-testid*=reply i],[data-testid*=comment i],[data-testid*=post i]';
        for (const box of doc.querySelectorAll(selector)) {
            const viewers = box.querySelectorAll(':scope > div > span > .rc-CML > [data-testid="cml-viewer"],:scope > .rc-CML > [data-testid="cml-viewer"],:scope > [data-testid="cml-viewer"]');
            if (viewers.length !== 1) continue;
            const source = viewers[0];
            if (source.closest(excluded) || source.querySelector('form,textarea,input,select,button,[contenteditable=true],[role=textbox],[role=feed],[role=article],video,audio')) continue;
            const editor = box.querySelector('[role=textbox],textarea,[contenteditable=true]');
            if (editor && !(source.compareDocumentPosition(editor) & 4)) continue;
            if (source.querySelector(block) && clean(source.textContent)) return source;
        }
        return null;
    }

    function find(doc, path) {
        if (!lessonPath(path)) return null;
        if (isPrompt(path)) return promptSource(doc);
        const candidates = [...doc.querySelectorAll('[data-testid="cml-viewer"]')];
        if (!candidates.length) candidates.push(...doc.querySelectorAll("main article,article[role=article],[data-testid=reading-content]"));
        return candidates.filter(el => !el.closest(skip + ",[role=dialog],header,footer")
            && !el.querySelector("video,textarea,input,select,[contenteditable=true],[role=radio],[role=checkbox]")
            && el.querySelector(block) && clean(el.textContent).length > 0)
            .sort((a, b) => b.textContent.length - a.textContent.length)[0] || null;
    }

    // Preserve sentence boundaries where possible. Even a single long sentence
    // is bounded for the offline voice. Never shorten or discard a clause.
    function split(text, limit) {
        const out = [];
        let s = clean(text);
        while (s.length > limit) {
            const head = s.slice(0, limit + 1);
            let at = Math.max(...[". ", "! ", "? ", "… ", "; "].map(x => head.lastIndexOf(x) + 1));
            if (at < limit / 3) at = head.lastIndexOf(" ");
            if (at <= 0) {
                at = limit;
                if (/[\uD800-\uDBFF]/.test(s[at - 1])) at--;
            }
            out.push(s.slice(0, at).trim());
            s = s.slice(at).trimStart();
        }
        if (s) out.push(s);
        return out;
    }

    function passthrough(s) {
        if (!/\p{L}/u.test(s) || /^https?:\/\/\S+$/i.test(s)) return true;
        const d = root.CST_LANG?.detectText(s);
        return d?.lang === "vi" && d.confidence >= 0.7
            || /[ăđơưạ-ỹ]/iu.test(s.normalize("NFC")) && s.length < 35;
    }

    // A row is an ordered run of inline nodes. Nested lists, table cells and
    // paragraphs each own their text exactly once. Build only safe HTML.
    function build(doc, source, view) {
        const rows = [], units = [];
        const containers = "ol,ul,table,thead,tbody,tfoot,tr,dl,section,article,div,figure";
        const structural = block + "," + containers + ",pre,hr";
        const make = tag => doc.createElement(tag);
        const textOf = n => n.nodeType === 3 ? n.textContent :
            n.matches(skip) ? "" : n.tagName === "BR" ? " " : [...n.childNodes].map(textOf).join("");
        function walk(origin, dest) {
            let pending = [];
            function flush() {
                const parts = pending;
                pending = [];
                const text = clean(parts.map(textOf).join(""));
                if (!text) return;
                const el = make("span"), en = make("span"), vi = make("span");
                en.className = "original";
                vi.className = "translation";
                el.className = "line";
                en.textContent = text;
                el.append(en, vi);
                const links = new Set();
                for (const part of parts) {
                    if (part.nodeType !== 1) continue;
                    const anchors = part.matches("a[href]") ? [part] : part.querySelectorAll("a[href]");
                    for (const a of anchors) {
                        if (!/^https?:\/\//i.test(a.href) || links.has(a.href)) continue;
                        links.add(a.href);
                        const link = make("a");
                        link.textContent = clean(textOf(a)) || a.href;
                        link.href = a.href;
                        link.target = "_blank";
                        link.rel = "noopener noreferrer";
                        el.append(link);
                    }
                }
                const row = { text, el, en, vi, ids: [], value: "" };
                if (passthrough(text)) row.value = text;
                else for (const chunk of split(text, 460)) {
                    row.ids.push(units.length);
                    units.push(chunk);
                }
                dest.append(el);
                rows.push(row);
            }
            for (const child of origin.childNodes) {
                if (child.nodeType === 3) { pending.push(child); continue; }
                if (child.nodeType !== 1 || child.matches(skip)) continue;
                if (!child.matches(structural) && !child.querySelector(structural)) {
                    pending.push(child);
                    continue;
                }
                flush();
                const tag = child.matches(structural) ? child.tagName.toLowerCase() : "div";
                const box = make(tag);
                for (const key of ["colspan", "rowspan", "start", "scope"]) {
                    if (child.hasAttribute(key)) box.setAttribute(key, child.getAttribute(key));
                }
                if (tag === "pre") box.textContent = child.textContent;
                else walk(child, box);
                if (tag === "table") {
                    const scroll = make("div");
                    scroll.className = "table";
                    scroll.append(box);
                    dest.append(scroll);
                } else dest.append(box);
            }
            flush();
        }
        walk(source, view);
        return { rows, units };
    }

    function windows(units, results) {
        const batches = [];
        let chars = 0, batch = [];
        for (let i = 0; i < units.length; i++) {
            if (results[i]) continue;
            if (batch.length && (batch.length >= 10 || chars + units[i].length > 1150 || i !== batch.at(-1) + 1)) {
                batches.push(batch);
                batch = [];
                chars = 0;
            }
            chars += units[i].length;
            batch.push(i);
        }
        if (batch.length) batches.push(batch);
        return batches;
    }

    // Rank whole utterances together so the last take is not a stranded
    // word. Only split on whitespace, never rewrite the displayed paragraph.
    function speechChunks(value) {
        const s = clean(value);
        if (!s) return [];
        const words = s.split(" ");
        if (s.length <= 210 && words.length <= 42) return [s];
        const prosody = root.CST_DUB_PROSODY;
        if (!prosody || words.some(w => w.length > 240)) return split(s, 210);
        const a = prosody.analyze(s);
        if (a.words.length !== words.length) return split(s, 210);
        const n = words.length;
        const costs = Array(n + 1).fill(Infinity), next = [];
        costs[n] = 0;
        for (let i = n - 1; i >= 0; i--) {
            let chars = 0, count = 0;
            for (let j = i; j < n; j++) {
                chars += words[j].length + (j > i ? 1 : 0);
                count += Math.max(1, a.words[j].syl || 1);
                if (j > i && (chars > 240 || count > 52)) break;
                const g = a.gaps[j];
                const cut = !g ? 0 : g.unit || g.inWord ? 500 : g.punct === "sentence" ? 0 :
                    g.punct ? 6 : g.value < 0 ? 100 : 20 - 6 * Math.min(1, g.value);
                const cost = 8 + cut + Math.pow((count - 30) / 9, 2) + (count < 6 ? 15 : 0) + costs[j + 1];
                if (cost < costs[i]) { costs[i] = cost; next[i] = j + 1; }
            }
        }
        const out = [];
        for (let i = 0; i < n; i = next[i]) out.push(words.slice(i, next[i]).join(" "));
        return out;
    }

    function readingScript(row, k) {
        const speech = root.CST_DUB_SPEECH, prosody = root.CST_DUB_PROSODY;
        const text = root.CST_DUB_PLAN.adaptForSpeech(row.speech[k]);
        if (!prosody || !speech.render) return { text, speak: speech.vieneuText(text, { source: row.text }) };
        const final = k + 1 === row.speech.length;
        const marked = /[.,;:!?…]["”’')\]]*$/u.test(text) ? text : text + (final ? "." : ",");
        const script = prosody.breathText(marked);
        const speak = speech.render(script, { source: row.text || "" }).text.replace(/[\u0000-\u001F\u007F]/gu, " ");
        return { text: script, speak, breath: prosody.breathAdded(marked) };
    }

    const clamp = x => Math.min(1, Math.max(0, Number(x) || 0));
    const speeds = [0.75, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2];
    const clock = t => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
    const weight = s => Math.max(1, clean(s).split(/\s+/u).length);
    function scale(items) {
        const offsets = [0];
        for (const item of items) offsets.push(offsets.at(-1) + weight(item));
        const total = offsets.at(-1);
        return {
            at(i, fraction) { return (offsets[i] + clamp(fraction) * (offsets[i + 1] - offsets[i])) / total; },
            locate(fraction) {
                const n = clamp(fraction) * total;
                const i = offsets.findIndex((end, j) => j > 0 && end > n + 1e-9);
                return i < 0 ? [items.length - 1, 1] :
                    [i - 1, clamp((n - offsets[i - 1]) / (offsets[i] - offsets[i - 1]))];
            }
        };
    }

    // The source cursor is stable while translations arrive. It never sets a
    // deadline on speech. A native seek and a reader seek use the same inverse.
    function timeline(rows) {
        const source = scale(rows.map(r => r.text || r.value));
        function prepare(i) {
            const r = rows[i];
            if (r.value && r.spoken !== r.value) {
                r.spoken = r.value;
                r.speech = speechChunks(r.value);
                r.parts = scale(r.speech);
                r.lengths = r.speech.map(s => Math.max(1, weight(s) / 3.6));
            }
            return r;
        }
        function locate(fraction) {
            const [i, within] = source.locate(fraction);
            const row = prepare(i);
            return [i, ...(row.parts ? row.parts.locate(within) : [0, within])];
        }
        function position(i, k, offset) {
            const r = prepare(i);
            return source.at(i, r.parts ? r.parts.at(k, offset) : offset);
        }
        function times(fraction) {
            const [i, k, offset] = locate(fraction);
            let elapsed = 0, total = 0;
            rows.forEach((_, j) => {
                const row = prepare(j);
                const lengths = row.lengths || [weight(row.text) / 2.4];
                lengths.forEach((length, n) => {
                    total += length;
                    if (j < i || j === i && n < k) elapsed += length;
                    else if (j === i && n === k) elapsed += length * offset;
                });
            });
            return { elapsed, total };
        }
        return { locate, position, times, prepare, start: i => source.at(i, 0) };
    }

    // Keep the original silent and seekable. Ignore only echoes of our own
    // writes. Do not forge media events, play the course or mark an item done.
    function companion(getAudio) {
        let written, owner;
        function audio() {
            const a = getAudio();
            if (a !== owner) { owner = a; written = undefined; }
            return a;
        }
        function duration() {
            const t = audio()?.duration;
            return Number.isFinite(t) && t > 0 ? t : 0;
        }
        function read() {
            return duration() ? clamp(audio().currentTime / duration()) : 0;
        }
        function write(fraction, force) {
            const a = audio(), d = duration();
            if (!d || !a.paused || a.seeking && !echo(a)) return;
            const t = Math.min(d - Math.min(.05, d / 2), clamp(fraction) * d);
            if (Math.abs(a.currentTime - t) < (force ? .02 : .5)) return;
            try { written = t; a.currentTime = t; } catch { written = undefined; }
        }
        function echo(a) {
            return a === owner && a.paused && Math.abs(a.currentTime - written) < .04;
        }
        return { audio, duration, read, write, echo, release() { written = undefined; } };
    }

    // A reading has no video deadline. Keep the original PCM as the sole
    // speed-change source, and report positions in the original clip clock.
    // A short gain ramp prevents a hard edge on pause, seek and rate changes.
    function pcmPlayer(ctx, pcm, rate) {
        const { sampleRate: sr, samples } = pcm;
        const duration = samples.length / sr;
        let offset = 0, started = 0, node, gain, timer;
        function render(value) {
            const data = root.CST_DUB_AUDIO.speechTempo(samples, sr, value);
            const buffer = ctx.createBuffer(1, data.length, sr);
            buffer.copyToChannel(data, 0);
            return { buffer, scale: samples.length / data.length };
        }
        let { buffer, scale } = render(rate);
        function position() {
            return node ? Math.min(duration, offset + Math.max(0, ctx.currentTime - started) * scale) : offset;
        }
        function halt() {
            if (!node) return;
            offset = position();
            const at = ctx.currentTime;
            clearInterval(timer);
            node.onended = null;
            gain.gain.cancelScheduledValues(at);
            gain.gain.setValueAtTime(gain.gain.value, at);
            gain.gain.linearRampToValueAtTime(0, at + .006);
            node.stop(at + .007);
            node = gain = null;
        }
        function start() {
            const source = node = ctx.createBufferSource();
            source.buffer = buffer;
            gain = ctx.createGain();
            source.connect(gain);
            gain.connect(ctx.destination);
            started = ctx.currentTime;
            gain.gain.setValueAtTime(0, started);
            gain.gain.linearRampToValueAtTime(el.volume, started + .006);
            source.onended = () => {
                if (source !== node) return;
                clearInterval(timer);
                node = gain = null;
                offset = duration;
                el.onended?.();
            };
            source.start(started, offset / scale);
            timer = setInterval(() => el.ontimeupdate?.(), 130);
        }
        const el = {
            duration, volume: 1,
            get currentTime() { return position(); },
            set currentTime(value) { offset = Math.max(0, Math.min(duration, value)); },
            get playbackRate() { return rate; },
            set playbackRate(value) {
                if (value === rate) return;
                const running = !!node;
                // Do the expensive part while the previous clip is audible.
                const next = render(value);
                halt();
                ({ buffer, scale } = next);
                rate = value;
                if (running) start();
            },
            pause: halt,
            async play() {
                if (ctx.state === "suspended") await ctx.resume();
                if (!node && !el.disposed) start();
            },
            dispose() { el.disposed = true; halt(); buffer = null; }
        };
        return el;
    }

    // Chrome may allow media autoplay while the Web Audio context is still
    // suspended. Feed the same preprocessed speech to a regular audio element
    // then, with native speed control only for formats we cannot decode.
    function readingClip(result, speed, ctx) {
        const A = root.CST_DUB_AUDIO;
        let bytes = A.base64ToBytes(result.audio), ratio = 1, sourceSeconds = 0;
        if (A.decodeWav && A.speechTempo) {
            try {
                const pcm = A.decodeWav(bytes);
                if (ctx?.state === "running" && pcm.samples.length) {
                    try { return { audio: pcmPlayer(ctx, pcm, speed), ratio }; }
                    catch { /* Fall back if this context cannot create the buffer. */ }
                }
                sourceSeconds = pcm.samples.length / pcm.sampleRate;
                if (speed !== 1) {
                    const data = A.speechTempo(pcm.samples, pcm.sampleRate, speed);
                    if (data !== pcm.samples) {
                        bytes = A.encodeWav(data, pcm.sampleRate);
                        ratio = pcm.samples.length / data.length;
                    }
                }
            } catch (err) {
                if (err.code !== "wav_invalid") throw err;
            }
        }
        const url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType || "audio/wav" }));
        try {
            const audio = new Audio(url);
            audio.preload = "auto";
            audio.preservesPitch = true;
            // Avoid even a tiny resampling request due to sample rounding.
            audio.defaultPlaybackRate = audio.playbackRate = ratio === 1 ? speed : 1;
            return { audio, url, ratio, sourceSeconds, original: sourceSeconds ? result : null };
        } catch (err) { URL.revokeObjectURL(url); throw err; }
    }

    function discardClip(clip) {
        if (!clip) return;
        const audio = clip.audio;
        audio.onloadedmetadata = audio.ontimeupdate = audio.onended = audio.onerror = null;
        if (audio.dispose) audio.dispose();
        else {
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
            URL.revokeObjectURL(clip.url);
        }
    }

    function narrator({ rows, live, notify, send, settings, media, pending = () => true, tick = () => {}, sync = companion(() => null) }) {
        let index = 0, part = 0, rev = 0, state = "idle", player, clip, config, job, ctx;
        const ahead = [];
        const line = timeline(rows);
        let cursor = 0, speed = 1.25, custom = false;
        function setRate(value, chosen = true) {
            if (!speeds.includes(Number(value)) || !chosen && custom) return;
            custom = chosen;
            if (speed === Number(value)) return;
            speed = Number(value);
            if (clip?.original) {
                // Rebuild the fallback WAV from its original once. Applying a
                // second stretch to already processed speech damages consonants.
                const offset = player.onloadedmetadata || !player.duration ? clip.offset :
                    clamp(player.currentTime / player.duration);
                const result = clip.original;
                discardClip(clip);
                player = clip = null;
                play({ result, offset });
            } else if (player) player.playbackRate = speed;
            for (const item of ahead) {
                if (!item.clip || item.rate === speed) continue;
                if (item.clip.audio.dispose) {
                    item.clip.audio.playbackRate = speed;
                    item.rate = speed;
                } else {
                    discardClip(item.clip);
                    item.clip = null;
                }
            }
            if (state === "playing") fill();
            tick();
        }
        function reset() {
            rev++;
            discardClip(clip);
            player = clip = null;
            for (const item of ahead) discardClip(item.clip);
            ahead.length = 0;
            if (job) send({ action: "ttsAbort", jobId: job }).catch(() => {});
            job = null;
        }
        function stop() {
            reset();
            ctx?.close().catch(() => {});
            ctx = null;
            state = "idle";
            index = part = cursor = 0;
            notify();
        }
        function nextStep(i, k) {
            return k + 1 < rows[i].speech.length ? [i, k + 1] : [i + 1, 0];
        }
        function load(i, k) {
            const row = rows[i];
            if (!row?.value) return null;
            line.prepare(i);
            const token = job = "read-" + crypto.randomUUID();
            const script = readingScript(row, k);
            const promise = send({ action: "synthesizeSpeech", engine: root.CST_COST.LOCAL_TTS.id,
                voice: config.dubLocalVoice || root.CST_COST.LOCAL_TTS.readingVoice, ...script, jobId: token })
                .catch(() => null).finally(() => { if (job === token) job = null; });
            return { i, k, promise };
        }
        // One synthesis job at a time. A fast title can run out before a
        // paragraph is ready, so stage up to three takes or about 8 s of speech.
        function fill(warming = false) {
            const prepare = root.CST_DUB_AUDIO?.speechTempo;
            if (job || !live() || (!warming && state !== "playing") ||
                ahead.length >= (prepare ? 3 : 1)) return;
            const seconds = ahead.reduce((n, x) => n + rows[x.i].lengths[x.k], 0);
            if (seconds >= 8 * speed) return;
            const last = ahead.at(-1);
            const entry = load(...(last ? nextStep(last.i, last.k) : nextStep(index, part)));
            if (!entry) return;
            ahead.push(entry);
            if (!prepare) return;
            entry.promise.then(result => {
                if (!ahead.includes(entry) || !live() || !result?.audio) return;
                try {
                    entry.clip = readingClip(result, speed, ctx);
                    entry.rate = speed;
                    const length = entry.clip.sourceSeconds || entry.clip.audio.duration * entry.clip.ratio;
                    if (Number.isFinite(length) && length > 0) rows[entry.i].lengths[entry.k] = length;
                } catch { return; } // Retry decoding at consumption.
                fill();
            });
        }
        async function play(replacement) {
            const id = ++rev;
            const valid = () => id === rev && live();
            let offset;
            if (replacement) {
                offset = replacement.offset;
                cursor = line.position(index, part, offset);
            } else {
                [index, part, offset] = line.locate(cursor);
                for (const el of media()) el.pause();
                if (!ahead[0]?.clip) {
                    state = "loading";
                    notify();
                }
            }
            sync.write(cursor, true);
            if (!ctx && root.AudioContext && root.CST_DUB_AUDIO?.speechTempo) {
                try { ctx = new root.AudioContext(); } catch { /* Native fallback. */ }
            }
            try {
                config ||= await settings();
                if (!valid()) return;
                if (!rows[index].value) { state = pending() ? "waiting" : "idle"; notify(); return; }
                if (!replacement) [index, part, offset] = line.locate(cursor);
                const current = replacement || ahead.shift() || load(index, part);
                const result = replacement ? replacement.result : await current.promise;
                if (!valid()) { discardClip(current.clip); return; }
                if (!result?.audio) throw Error("voice");
                if (current.clip && current.rate !== speed) {
                    discardClip(current.clip);
                    current.clip = null;
                }
                clip = current.clip || readingClip(result, speed, ctx);
                clip.offset = offset;
                const audio = player = clip.audio;
                audio.volume = Math.max(0, Math.min(1, config.dubVolume ?? 1));
                const [i, k] = nextStep(index, part);
                const ready = () => {
                    if (!valid() || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
                    audio.onloadedmetadata = null;
                    rows[index].lengths[part] = audio.duration * clip.ratio;
                    if (offset) audio.currentTime = Math.min(offset * audio.duration, Math.max(0, audio.duration - .02));
                    tick();
                };
                audio.onloadedmetadata = ready;
                ready();
                audio.ontimeupdate = () => {
                    if (!valid() || state !== "playing" || audio.onloadedmetadata || !audio.duration) return;
                    cursor = line.position(index, part, audio.currentTime / audio.duration);
                    sync.write(cursor);
                    tick();
                };
                audio.onended = () => {
                    if (!valid()) return;
                    discardClip(clip);
                    player = clip = null;
                    if (i === rows.length) {
                        reset();
                        cursor = 1;
                        state = "ended";
                        sync.write(cursor, true);
                        notify();
                        return;
                    }
                    cursor = line.position(i, k, 0);
                    play();
                };
                audio.onerror = () => { if (valid()) { reset(); state = "error"; notify(); } };
                if (state === "paused" || state === "blocked") return;
                const sourceSeconds = clip.sourceSeconds || (audio.dispose ? audio.duration : 0);
                if (sourceSeconds && state === "loading" && !ahead.length && speed > 1 &&
                    (1 - offset) * sourceSeconds < 2 * speed) {
                    fill(true);
                    if (ahead.length) {
                        // Bound cold-start latency even if synthesis stalls.
                        let timer;
                        await Promise.race([ahead[0].promise, new Promise(r => { timer = setTimeout(r, 1000); })]);
                        clearTimeout(timer);
                        if (!valid()) return;
                    }
                }
                try {
                    await audio.play();
                } catch (e) {
                    if (!valid()) return;
                    if (e?.name !== "NotAllowedError") throw e;
                    state = "blocked";
                    notify();
                    return;
                }
                if (!valid()) { audio.pause(); return; }
                sync.write(cursor, true);
                state = "playing";
                notify();
                fill();
            } catch {
                if (valid()) { reset(); state = "error"; notify(); }
            }
        }
        function seek(value, run = ["playing", "loading", "waiting"].includes(state), fromNative = false) {
            reset();
            cursor = clamp(value);
            [index, part] = line.locate(cursor);
            if (!fromNative) sync.write(cursor, true);
            if (run && cursor < 1) play();
            else {
                state = cursor === 1 ? "ended" : fromNative ? "original" : "cued";
                notify();
            }
        }
        function changeVoice() {
            config = null;
            if (["original", "idle", "ended"].includes(state)) return;
            // Never reuse a prefetched clip from a different speaker. Re-read
            // the current phrase since a different voice has different timing.
            seek(line.position(index, part, 0));
        }
        function jump(i) {
            seek(line.start(Math.min(Math.max(0, i), rows.length - 1)), true);
        }
        function follow() {
            if (state !== "original") reset();
            cursor = sync.read();
            const old = index;
            [index, part] = line.locate(cursor);
            const changed = state !== "original" || old !== index;
            state = "original";
            if (changed) notify();
            else tick();
        }
        function toggle() {
            if (state === "playing") {
                player.ontimeupdate?.();
                player.pause();
                state = "paused";
                sync.write(cursor, true);
                notify();
            } else if (state === "paused" || state === "blocked") {
                for (const el of media()) el.pause();
                const id = rev;
                state = "playing";
                notify();
                player.play().then(() => {
                    if (id === rev) fill();
                }).catch(e => {
                    if (id !== rev || !live()) return;
                    if (e?.name === "NotAllowedError") state = "blocked";
                    else { reset(); state = "error"; }
                    notify();
                });
            } else if (state === "loading" || state === "waiting") seek(cursor, false);
            else {
                if (state === "idle" || state === "original") cursor = sync.read();
                if (state === "ended" || cursor >= .99999) cursor = 0;
                play();
            }
        }
        return { toggle, jump, seek, stop, follow, setRate, changeVoice, times: f => line.times(f),
            get cursor() { return cursor; }, get rate() { return speed; },
            get index() { return index; }, get state() { return state; },
            progress() {
                if (state === "waiting" && rows[index]?.value) play();
                else fill();
            } };
    }

    // A 0.01% step can leave the same second on screen for many presses. Preview
    // repeated arrow presses locally and use the existing seek path once at release.
    function bindSeekKeys(seek, preview, commit) {
        const increment = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
        let moving = false;
        function finish() {
            if (!moving) return;
            moving = false;
            commit();
        }
        seek.addEventListener("keydown", e => {
            const dir = increment[e.key];
            if (!dir || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            const value = Number(seek.value);
            const next = Math.max(0, Math.min(10000, value + dir * (e.shiftKey ? 10 : 100)));
            if (next === value) return;
            moving = true;
            seek.value = String(next);
            preview();
        });
        seek.addEventListener("keyup", e => {
            if (!moving || !increment[e.key]) return;
            e.stopPropagation();
            finish();
        });
        seek.addEventListener("change", () => { moving = false; commit(); });
        seek.addEventListener("blur", finish);
    }

    const styles = `
        :host{display:block;min-width:0;max-width:100%;color:inherit;font:inherit;container-type:inline-size;
            color-scheme:light dark;--accent:light-dark(#A64428,#F6A78A);--on-accent:light-dark(#FFFFFF,#262420);
            --ink:light-dark(#262420,#ECE8E1);--line:light-dark(#DBD6CD,#514C45);--paper:light-dark(#FFFFFF,#282622);
            --quiet:light-dark(#605B54,#C4BEB6);--bg:light-dark(#F3F0EA,#34312C);--tint:light-dark(#FAEBE4,#3D2A23);
            --error:light-dark(#A32B20,#FFADA7)}
        :host([data-cst-theme="light"]){color-scheme:light}
        :host([data-cst-theme="dark"]){color-scheme:dark}
        *{box-sizing:border-box}
        [hidden],.info:empty{display:none!important}
        .tools{position:sticky;top:var(--dock,6px);z-index:4;padding:12px 16px;margin:8px 0 16px;
            max-height:55vh;overflow:auto;border:1px solid var(--line);border-radius:12px;color:var(--ink);
            background:var(--paper);box-shadow:0 2px 8px rgb(38 36 32 / 7%);font:14px/1.4 system-ui,sans-serif;
            font-variant-numeric:tabular-nums}
        .top,.controls,.modes{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
        .modes{gap:4px;border-radius:8px;padding:4px;background:var(--bg);margin-left:auto}
        strong{font-size:15px;letter-spacing:-.2px}.position{font-weight:600;color:var(--quiet);font-size:13px}
        button,select{font:inherit;font-weight:550;color:inherit;background:transparent;border:0;padding:6px 8px;
            border-radius:8px;cursor:pointer;min-height:32px;transition:background-color .14s ease,color .14s ease}
        button:enabled:hover,select:hover{background:var(--bg)}
        .modes button{font-size:13px;min-height:32px;padding:4px 8px;border-radius:6px}
        .modes button:enabled:hover{color:var(--accent)}
        .modes button[aria-pressed=true],.modes button[aria-pressed=true]:hover{background:var(--paper);
            color:var(--accent);box-shadow:0 1px 3px rgb(0 0 0 / 12%);font-weight:650}
        .controls{margin-top:8px}
        .controls .speed:hover,.speaker:hover{outline:1px solid var(--quiet)}
        .controls .speed:focus-visible,.speaker:focus-visible{outline:2px solid var(--accent)}
        button.play{background:var(--accent);color:var(--on-accent);min-width:136px;min-height:36px;padding:8px 12px}
        button.play:enabled:hover{background:light-dark(#8E391F,#FFC0A7)}
        button:disabled{cursor:default;opacity:.45}
        .step{display:grid;place-items:center;width:32px;padding:0;font-size:18px}
        .speaker,.speed{min-width:0;background:var(--bg);padding:4px 6px;font-size:13px;color:var(--ink)}
        .speaker{max-width:132px}.speaker option,.speed option{background:var(--paper)}
        .time{font-size:13px;white-space:nowrap;color:var(--quiet)}
        .seek{flex:1 1 80px;min-width:64px;cursor:pointer;height:32px;margin:0;accent-color:var(--accent)}
        .info,.left{font-size:12px;color:var(--quiet);overflow-wrap:anywhere}.info{display:block;margin-top:8px}
        .info[data-warning="true"]{color:var(--error)}.retry{background:var(--tint);color:var(--accent)}
        :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
        article{font:inherit;line-height:1.68;overflow-wrap:anywhere}p,li{margin:0 0 .8em}ol,ul{padding-left:1.6em}
        h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.3em 0 .65em}h1{font-size:1.55em}h2{font-size:1.32em}
        .line,.original,.translation{display:block}.line{padding:4px 8px 4px 12px;position:relative;border-radius:6px;scroll-margin:160px}
        .line.current{box-shadow:inset 3px 0 var(--accent);background:var(--tint);color:var(--ink)}
        .line .listen{display:inline-grid;place-items:center;width:28px;min-height:28px;padding:0;margin-left:8px;
            font:13px/1.4 system-ui;vertical-align:middle;background:var(--bg);color:var(--ink)}
        .line .listen:enabled:hover,.line.current .listen{background:var(--accent);color:var(--on-accent)}
        .line .listen:focus-visible{outline:2px solid var(--paper);box-shadow:0 0 0 5px var(--ink)}
        .line .translation:not(:empty){display:inline}.line.ready .original{display:none}
        article.dual .line.ready .original{display:block;font-size:.92em;margin-bottom:4px}
        a{display:inline-block;text-decoration:underline;color:inherit;font-size:.9em;margin:0 6px}
        .table{overflow:auto;margin:1em 0}table{border-collapse:collapse;width:100%;font-size:.96em}
        td,th{border:1px solid var(--line);padding:8px;text-align:left;vertical-align:top;min-width:74px}
        th{background:var(--bg);color:var(--ink)}pre{overflow:auto}
        @media(prefers-reduced-motion:reduce){button,select{transition:none}}
        @media(forced-colors:active){button[aria-pressed=true],.line.current{outline:1px solid Highlight}}
        @container(max-width:780px){.left{display:none}}
        @container(max-width:660px){.tools{padding:8px 12px}.controls,.top{gap:4px}
            .seek{order:2;flex-basis:52%}.time{order:3}.speed{margin-left:auto}
            .modes button{padding:4px 6px}.top strong{font-size:14px}}
        @container(max-width:530px){.top strong{display:none}.modes{flex-basis:100%;margin:4px 0 0}
            .modes button{flex:1;font-size:12px}.position{margin-right:auto}
            .seek{flex-basis:calc(100% - 144px)}button.play{font-size:13px;min-width:120px;padding:6px 8px}}
        @container(max-width:360px){.tools{padding:8px}.modes button{padding:4px 2px}
            .step{width:28px}.speed{padding:4px 2px}.seek{flex-basis:42%}}
    `;

    function mount(source, api) {
        const doc = source.ownerDocument;
        const path = location.pathname;
        const host = doc.createElement("div");
        host.className = "cst-reading";
        host.dataset.cstGen = api.gen;
        host.setAttribute("translate", "no");
        const tree = host.attachShadow({ mode: "open" });
        const node = (tag, cls, text) => {
            const el = doc.createElement(tag);
            if (cls) el.className = cls;
            if (text) el.textContent = text;
            return el;
        };
        const tools = node("div", "tools"), article = node("article"), info = node("span", "info");
        info.setAttribute("role", "status");
        const top = node("div", "top"), modes = node("div", "modes"), controls = node("div", "controls");
        for (const [group, label] of [[tools, "Đọc bài với Charlie"], [modes, "Ngôn ngữ hiển thị"], [controls, "Nghe bài đọc"]]) {
            group.setAttribute("role", "group");
            group.setAttribute("aria-label", label);
        }
        const position = node("span", "position"), left = node("span", "left"), time = node("span", "time");
        top.append(node("strong", "", "Charlie"), position, left);
        tools.append(top, controls, info);
        tree.append(node("style", "", styles), tools, article);
        const { rows, units } = build(doc, source, article);
        if (!rows.length) return null;
        let disposed = false, epoch = 0, busy = false, mode = "original", completed = 0, error = "", model = "";
        const results = [];
        const wasHidden = source.hidden;
        const originalDisplay = source.style.getPropertyValue("display");
        const priority = source.style.getPropertyPriority("display");
        function showSource(show) {
            source.hidden = wasHidden || !show;
            if (!show) source.style.setProperty("display", "none", "important");
            else if (originalDisplay) source.style.setProperty("display", originalDisplay, priority);
            else source.style.removeProperty("display");
        }
        const hasAssets = !!source.querySelector("img,video,audio,iframe,math,canvas,[role=math],.katex")
            || [...source.querySelectorAll("svg")].some(svg => {
                const link = svg.closest?.("a[href]");
                const small = ["width", "height"].every(k => {
                    const size = Number(svg.getAttribute(k));
                    return size > 0 && size <= 24;
                });
                return !small || !link || !clean(link.textContent) || svg.closest("figure") || svg.hasAttribute("aria-label");
            });
        const sync = companion(() => {
            if (isPrompt(path)) return null;
            const players = doc.querySelectorAll('[data-testid="audio-player"] audio');
            if (players.length === 1) return players[0];
            const candidates = doc.querySelectorAll("audio");
            return candidates.length === 1 ? candidates[0] : null;
        });
        const live = () => !disposed && !api.dead() && source.isConnected && host.isConnected && location.pathname === path;
        const local = root.CST_COST.LOCAL_TTS;
        const speaker = node("select", "speaker");
        speaker.setAttribute("aria-label", "Giọng đọc bài");
        speaker.title = "Chọn giọng đọc bài, lưu riêng với video";
        for (const v of local.voices) {
            const option = node("option", "", v.id);
            option.value = v.id;
            option.title = [v.gender, v.region, v.style].join(" · ");
            speaker.append(option);
        }
        speaker.value = local.readingVoice;
        top.append(speaker, modes);
        let choseVoice = false;
        const onTheme = (changes, area) => {
            if (!disposed && area === "sync" && changes.uiTheme) host.dataset.cstTheme = changes.uiTheme.newValue || "auto";
        };
        chrome.storage.onChanged?.addListener?.(onTheme);
        const preferred = chrome.storage.sync.get({ readingVoice: local.readingVoice, dubVolume: 1, uiTheme: "auto" }).then(saved => {
            if (!host.dataset.cstTheme) host.dataset.cstTheme = saved.uiTheme || "auto";
            if (!choseVoice && local.voices.some(v => v.id === saved.readingVoice)) speaker.value = saved.readingVoice;
            return saved.dubVolume;
        }).catch(() => 1);
        const voice = narrator({
            rows, live, sync, tick, notify: update, send: api.send, pending: () => busy,
            settings: async () => ({ dubVolume: await preferred, dubLocalVoice: speaker.value }),
            media: () => sync.audio() ? [sync.audio()] : []
        });
        speaker.addEventListener("change", () => {
            choseVoice = true;
            chrome.storage.sync.set({ readingVoice: speaker.value }).catch(() => {});
            voice.changeVoice();
        });
        const button = (label, fn, cls, parent = controls) => {
            const b = node("button", cls, label);
            b.type = "button";
            b.addEventListener("click", fn);
            parent.append(b);
            return b;
        };
        const choices = {};
        for (const [key, label] of [["vi", "Tiếng Việt"], ["dual", "Song ngữ"], ["original", "Bản gốc"]]) {
            choices[key] = button(label, () => select(key), "", modes);
        }
        // Keep transport icons independent of the site's fonts and emoji substitutions.
        function icon(button, path) {
            if (!doc.createElementNS) return;
            const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
            const shape = doc.createElementNS(svg.namespaceURI, "path");
            svg.setAttribute("viewBox", "0 0 20 20");
            svg.setAttribute("width", "16");
            svg.setAttribute("height", "16");
            svg.setAttribute("aria-hidden", "true");
            shape.setAttribute("fill", "currentColor");
            shape.setAttribute("d", path);
            svg.append(shape);
            button.replaceChildren(svg);
        }
        const prev = button("⏮︎", () => voice.jump(voice.index - 1), "step");
        const play = button("Nghe tiếng Việt", () => voice.toggle(), "play");
        const next = button("⏭︎", () => voice.jump(voice.index + 1), "step");
        const seek = node("input", "seek");
        seek.type = "range";
        seek.min = 0;
        seek.max = 10000;
        seek.step = 1;
        seek.setAttribute("aria-label", "Tua bài đọc");
        seek.title = "Phím mũi tên để tua 1%. Giữ Shift để tua 0,1%.";
        seek.setAttribute("aria-description", seek.title);
        const speed = node("select", "speed");
        speed.setAttribute("aria-label", "Tốc độ đọc tiếng Việt");
        speed.title = "Tốc độ đọc tiếng Việt";
        for (const rate of speeds) {
            const option = node("option", "", String(rate).replace(".", ",") + "×");
            option.value = String(rate);
            speed.append(option);
        }
        controls.append(seek, time, speed);
        const stop = button("■", () => { voice.stop(); sync.write(0, true); }, "step");
        icon(prev, "M4 3h2v14H4zM16 3v14L6 10z");
        icon(next, "M14 3h2v14h-2zM4 3l10 7-10 7z");
        icon(stop, "M4 4h12v12H4z");
        const retry = button("Thử lại", () => translate(false), "retry", top);
        for (const [b, title] of [[prev, "Đoạn trước"], [next, "Đoạn sau"], [stop, "Dừng và về đầu bài"]]) {
            b.title = title;
            b.setAttribute("aria-label", title);
        }
        let dragging = false;
        left.title = "Thời gian nghe tiếng Việt ước tính ở tốc độ đã chọn";
        function tick() {
            if (disposed || mode === "original") return;
            const f = dragging ? clamp(Number(seek.value) / 10000) : voice.cursor;
            const { elapsed, total } = voice.times(f);
            const d = sync.duration();
            const sliderValue = String(Math.round(f * 10000));
            if (!dragging && seek.value !== sliderValue) seek.value = sliderValue;
            const label = d ? (voice.state === "original" ? "Gốc " : "Gốc ≈ ") + clock(d * f) + " / " + clock(d)
                : "≈ " + clock(elapsed) + " / " + clock(total);
            if (time.textContent !== label) time.textContent = label;
            const hint = d ? "Vị trí tương ứng theo độ dài văn bản. Bài không có mốc từng đoạn." : "Thời gian đọc ước tính";
            if (time.title !== hint) time.title = hint;
            if (seek.getAttribute("aria-valuetext") !== label) seek.setAttribute("aria-valuetext", label);
            if (speed.value !== String(voice.rate)) speed.value = String(voice.rate);
            const remaining = voice.state === "original" ? "Bản gốc" :
                (d ? "Việt ≈ " + clock(elapsed) + "  ·  " : "") + "Còn ≈ " + clock(Math.max(0, total - elapsed) / voice.rate);
            if (left.textContent !== remaining) left.textContent = remaining;
        }
        speed.addEventListener("change", () => {
            voice.setRate(speed.value);
            chrome.storage.sync.set({ readingRate: voice.rate }).catch(() => {});
        });
        chrome.storage.sync.get({ readingRate: 1.25 }).then(v => {
            if (live()) voice.setRate(v.readingRate, false);
        }).catch(() => {});
        const previewSeek = () => { dragging = true; tick(); };
        const commitSeek = () => {
            dragging = false;
            if (disposed || mode === "original") return;
            const value = Number(seek.value) / 10000;
            if (voice.state === "original" && sync.audio()?.paused === false && sync.duration()) {
                try { sync.audio().currentTime = value * sync.duration(); } catch {}
            } else voice.seek(value);
        };
        seek.addEventListener("input", previewSeek);
        bindSeekKeys(seek, previewSeek, commitSeek);
        seek.addEventListener("pointercancel", () => { dragging = false; tick(); });
        let last = -1;
        rows.forEach((row, i) => {
            const b = node("button", "listen", "▶");
            b.type = "button";
            icon(b, "M5 3l11 7-11 7z");
            b.title = "Nghe từ đoạn " + (i + 1);
            b.setAttribute("aria-label", b.title);
            b.addEventListener("click", () => voice.jump(i));
            row.el.append(b);
            row.listen = b;
        });
        function update() {
            const active = mode !== "original";
            const listening = !disposed && active && !["idle", "error", "ended"].includes(voice.state);
            for (const [key, b] of Object.entries(choices)) b.setAttribute("aria-pressed", String(key === mode));
            article.hidden = !active;
            article.className = mode;
            showSource(!active || hasAssets);
            controls.hidden = position.hidden = left.hidden = speaker.hidden = !active;
            position.textContent = "Đoạn " + (voice.index + 1) + "/" + rows.length;
            stop.hidden = !listening || voice.state === "original";
            tick();
            prev.disabled = voice.index <= 0;
            next.disabled = voice.index >= rows.length - 1;
            retry.hidden = !active || busy || !error;
            play.disabled = !busy && !rows[voice.index]?.value && !listening;
            const action = ({ playing: "Tạm dừng", paused: "Tiếp tục", loading: "Đang tạo…",
                waiting: "Đang dịch…", error: "Thử nghe lại", ended: "Nghe lại", cued: "Tiếp tục" })[voice.state] || "Nghe tiếng Việt";
            if (play.textContent !== action) play.textContent = action;
            const preparing = voice.state === "loading" || voice.state === "waiting";
            play.title = preparing ? action + " Nhấn để tạm dừng." : "";
            play.setAttribute("aria-label", play.title || action);
            if (last !== (listening ? voice.index : -1)) {
                rows[last]?.el.classList.remove("current");
                rows[last]?.el.setAttribute("aria-current", "false");
                last = listening ? voice.index : -1;
                if (last >= 0) {
                    const target = rows[last].el;
                    target.classList.add("current");
                    target.setAttribute("aria-current", "true");
                    const rect = target.getBoundingClientRect();
                    const parent = tools.getBoundingClientRect();
                    const bottom = Math.min(root.innerHeight - 80, scroller?.getBoundingClientRect().bottom ?? Infinity);
                    if (rect.top < parent.bottom + 8 || rect.bottom > bottom) target.scrollIntoView({ block: "center" });
                }
            }
            const messages = [];
            if (!active) messages.push("Chọn Tiếng Việt hoặc Song ngữ để đọc và nghe bằng Charlie.");
            else {
                if (busy) messages.push("Đang dịch " + completed + "/" + rows.length + " đoạn");
                else if (error) messages.push(error);
                tools.title = model ? "Dịch bằng " + model : "";
                if (voice.state === "blocked") messages.push("Chrome cần bạn bấm Nghe tiếng Việt để bắt đầu.");
                if (voice.state === "error") messages.push("Không phát được giọng Việt. Kiểm tra VieNeu trên máy rồi thử lại.");
                if (hasAssets) messages.push("Xem hình và tài liệu trong bản gốc bên dưới.");
            }
            const message = messages.join(" · ");
            if (info.textContent !== message) info.textContent = message;
            info.dataset.warning = String(active && (!!error || voice.state === "error"));
        }
        function paint() {
            completed = 0;
            for (const row of rows) {
                if (row.ids.length) row.value = row.ids.every(i => results[i]) ? row.ids.map(i => results[i]).join(" ") : "";
                if (row.value) completed++;
                row.listen.disabled = !row.value;
                const translated = row.value && row.value !== row.text;
                row.el.classList.toggle("ready", !!translated);
                row.vi.textContent = translated ? row.value : "";
            }
            voice.progress();
            update();
        }
        async function translate(fresh) {
            if (busy || !live()) return;
            const token = ++epoch;
            const current = () => token === epoch && live();
            busy = true;
            error = "";
            if (fresh) { voice.stop(); results.length = 0; model = "";
                for (const row of rows) row.parts = row.spoken = row.speech = row.lengths = null;
            }
            paint();
            try {
                const batches = windows(units, results);
                if (!batches.length) return;
                const session = await api.session(units, current, fresh);
                for (const batch of batches) {
                    if (!current()) return;
                    const r = await api.translate(session, batch);
                    if (!current()) return;
                    if (r.model) model = String(r.model);
                    const lines = r.translations;
                    if (!Array.isArray(lines) || lines.length !== batch.length || lines.some(x => !clean(x))) {
                        throw Error("Có đoạn dịch chưa đầy đủ. Hãy thử lại.");
                    }
                    batch.forEach((i, n) => { results[i] = clean(lines[n].replace(/¦/g, " ")); });
                    paint();
                }
            } catch (e) {
                if (current()) {
                    error = "Dịch chưa xong. " + api.explain(e);
                    if (voice.state === "waiting") voice.stop();
                }
            } finally {
                if (current()) { busy = false; update(); }
            }
        }
        function select(target, fresh = false) {
            if (target === "original") {
                cancelStart();
                guard?.original(true);
                epoch++;
                busy = false;
                voice.stop();
            }
            if (mode === "original" && target !== "original" && !guard?.manual(sync.audio())) guard?.original(false);
            mode = target;
            update();
            if (mode !== "original" && !busy && (fresh || completed < rows.length)) translate(fresh);
            if (mode !== "original" && voice.state === "idle" && sync.read()) voice.follow();
        }
        // Coursera pins a wrapper with a negative top inside a padded scroller.
        // Match the actual sticky edge, including zoom and layout changes.
        let pinned, resize, scroller;
        function dock() {
            scroller = host.parentElement;
            while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
            let wrapper = sync.audio()?.parentElement;
            while (wrapper && getComputedStyle(wrapper).position !== "sticky") wrapper = wrapper.parentElement;
            if (wrapper !== pinned) {
                resize?.disconnect();
                pinned = wrapper;
                if (pinned && root.ResizeObserver) {
                    resize = new ResizeObserver(dock);
                    resize.observe(pinned);
                }
            }
            const top = pinned ? pinned.getBoundingClientRect().height + (parseFloat(getComputedStyle(pinned).top) || 0) : 0;
            tools.style.setProperty("--dock", Math.max(6, top + 4) + "px");
        }
        const events = ["play", "seeking", "timeupdate", "loadedmetadata", "durationchange", "ended"];
        const onMedia = e => {
            if (!live()) return;
            const original = sync.audio();
            if (e.type === "loadedmetadata" || e.type === "durationchange") { dock(); tick(); }
            if (mode === "original") return;
            if (e.target !== original) {
                if (e.type === "play" && /^(AUDIO|VIDEO)$/.test(e.target?.tagName)) voice.stop();
                return;
            }
            if (e.type === "play" && !original.paused) {
                cancelStart();
                sync.release();
                voice.follow();
            } else if (e.type === "seeking" && !sync.echo(original)) {
                if (original.paused) voice.seek(sync.read(), undefined, true);
                else voice.follow();
            } else if ((e.type === "timeupdate" && !original.paused) || (e.type === "ended" && voice.state === "original")) {
                voice.follow();
            } else if (e.type === "loadedmetadata" && voice.state === "idle" && sync.read()) voice.follow();
        };
        // Start once when visible. An explicit choice made while the article
        // loads wins, and a later DOM refresh must not undo Pause or Stop.
        let pendingStart = !!api.autoplay;
        function startVisible() {
            if (!pendingStart || doc.hidden || !live()) return;
            pendingStart = false;
            if (!api.auto() || mode === "original" || guard?.manual(sync.audio())) return;
            if (voice.state === "idle" || voice.state === "original") voice.toggle();
        }
        function cancelStart() { pendingStart = false; }
        const onHide = () => { cancelStart(); voice.stop(); };
        source.before(host);
        dock();
        for (const event of events) doc.addEventListener(event, onMedia, true);
        doc.addEventListener("visibilitychange", startVisible);
        root.addEventListener("resize", dock);
        root.addEventListener("pagehide", onHide);
        paint();
        if (api.auto()) {
            const original = sync.audio();
            if (pendingStart && original && !original.paused && !guard?.manual(original)) original.pause();
            select(api.dual() ? "dual" : "vi");
            startVisible();
        }
        return {
            source, path, host, select, live,
            status: () => ({ site: "coursera", reading: true, title: api.title(), active: mode !== "original",
                busy, xong: completed, tong: rows.length, error, dub: { on: voice.state === "playing", health: "Đang đọc bài tiếng Việt" } }),
            toggleVoice() {
                cancelStart();
                if (mode === "original") select(api.dual() ? "dual" : "vi");
                voice.toggle();
            },
            dispose() {
                disposed = true;
                epoch++;
                voice.stop();
                for (const event of events) doc.removeEventListener(event, onMedia, true);
                doc.removeEventListener("visibilitychange", startVisible);
                resize?.disconnect();
                try { chrome.storage.onChanged?.removeListener?.(onTheme); } catch { /* Extension reloaded. */ }
                root.removeEventListener("resize", dock);
                root.removeEventListener("pagehide", onHide);
                showSource(true);
                host.remove();
            }
        };
    }

    function watch(api) {
        settingsReady = true;
        autoEnabled = api.auto();
        let startedPath = "";
        let current = null, candidate = null, signature = "", changed = false, observer;
        function clear() {
            observer?.disconnect();
            current?.dispose();
            current = candidate = null;
            signature = "";
            changed = false;
        }
        function check(force = false) {
            autoEnabled = api.auto();
            if (startedPath !== location.pathname) startedPath = "";
            if (current && (!current.live() || changed)) clear();
            if (current || api.dead() || !lessonPath(location.pathname)) return current;
            const source = find(document, location.pathname);
            if (!source) { candidate = null; return null; }
            const text = source.textContent;
            if (!force && (candidate !== source || signature !== text)) {
                candidate = source;
                signature = text;
                return null;
            }
            current = mount(source, { ...api, autoplay: autoEnabled && !startedPath });
            if (current) {
                startedPath = location.pathname;
                observer = new MutationObserver(() => { changed = true; });
                observer.observe(source, { subtree: true, childList: true, characterData: true });
            }
            return current;
        }
        const timer = setInterval(() => check(), 750);
        check();
        return {
            get: check,
            dispose() { clearInterval(timer); clear(); guard?.dispose(); }
        };
    }
    root.CST_READING = { protect, watch, mount, bindSeekKeys, find, lessonPath, isPrompt, build, split, windows, narrator, passthrough, timeline, companion, speechChunks, readingScript };
})(globalThis);
