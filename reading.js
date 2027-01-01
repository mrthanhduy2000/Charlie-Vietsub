// Untimed course material. The source document is never rewritten and narration
// uses an independent paragraph cursor, not an invented media time line.
(function (root) {
    "use strict";
    const block = "h1,h2,h3,h4,h5,h6,p,li,th,td,blockquote,figcaption,caption,dt,dd";
    const skip = "script,style,button,form,textarea,input,select,nav,aside,[hidden],[aria-hidden=true],[contenteditable=true],[role=button],svg";
    const clean = s => String(s || "").replace(/\s+/gu, " ").trim();
    const lessonPath = path => /\/(?:supplement|reading|article|text|lesson)\/[^/]+/i.test(path)
        && !/\/(?:quiz|exam|assignment|discussion|peer-review|lecture|gradedLti|practice)(?:\/|$)/i.test(path);
    function find(doc, path) {
        if (!lessonPath(path)) return null;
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
                        link.textContent = clean(a.textContent) || a.href;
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

    function narrator({ rows, live, notify, send, settings, media, pending = () => true }) {
        let index = 0, part = 0, rev = 0, state = "idle", player, url, config, job, buffer;
        function reset() {
            rev++;
            if (player) {
                player.onended = player.onerror = null;
                player.pause();
                player.removeAttribute("src");
                player.load();
                player = null;
            }
            if (url) URL.revokeObjectURL(url);
            url = null;
            if (job) send({ action: "ttsAbort", jobId: job }).catch(() => {});
            job = buffer = null;
        }
        function stop() {
            reset();
            state = "idle";
            part = 0;
            notify();
        }
        function nextStep(i, k) {
            return k + 1 < rows[i].speech.length ? [i, k + 1] : [i + 1, 0];
        }
        function load(i, k) {
            const row = rows[i];
            if (!row?.value) return null;
            row.speech ||= split(row.value, 210);
            const token = job = "read-" + crypto.randomUUID();
            const text = root.CST_DUB_PLAN.adaptForSpeech(row.speech[k]);
            const speak = root.CST_DUB_SPEECH.vieneuText(text);
            const promise = send({ action: "synthesizeSpeech", engine: root.CST_COST.LOCAL_TTS.id,
                voice: config.dubLocalVoice || root.CST_COST.LOCAL_TTS.defaultVoice, text, speak, jobId: token })
                .catch(() => null).finally(() => { if (job === token) job = null; });
            return { i, k, promise };
        }
        async function play() {
            const id = ++rev;
            const valid = () => id === rev && live();
            if (index >= rows.length) { index = 0; stop(); return; }
            for (const el of media()) el.pause();
            state = "loading";
            notify();
            try {
                config ||= await settings();
                if (!valid()) return;
                if (!rows[index].value) { state = pending() ? "waiting" : "idle"; notify(); return; }
                const current = buffer?.i === index && buffer.k === part ? buffer : load(index, part);
                buffer = null;
                const result = await current.promise;
                if (!valid()) return;
                if (!result?.audio) throw Error("voice");
                const bytes = root.CST_DUB_AUDIO.base64ToBytes(result.audio);
                url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType || "audio/wav" }));
                const audio = player = new Audio(url);
                audio.volume = Math.max(0, Math.min(1, config.dubVolume ?? 1));
                const [i, k] = nextStep(index, part);
                audio.onended = () => {
                    if (!valid()) return;
                    URL.revokeObjectURL(url);
                    player = url = null;
                    index = i;
                    part = k;
                    play();
                };
                audio.onerror = () => { if (valid()) { reset(); state = "error"; notify(); } };
                await audio.play();
                if (!valid()) { audio.pause(); return; }
                state = "playing";
                notify();
                buffer = load(i, k);
            } catch {
                if (valid()) { reset(); state = "error"; notify(); }
            }
        }
        function jump(i) {
            reset();
            index = Math.min(Math.max(0, i), rows.length - 1);
            part = 0;
            play();
        }
        function toggle() {
            if (state === "playing") {
                player.pause();
                state = "paused";
                notify();
            } else if (state === "paused") {
                for (const el of media()) el.pause();
                const id = rev;
                state = "playing";
                notify();
                player.play().catch(() => { if (id === rev) { reset(); state = "error"; notify(); } });
            } else if (state === "loading" || state === "waiting") stop();
            else play();
        }
        return { toggle, jump, stop, get index() { return index; }, get state() { return state; },
            progress() { if (state === "waiting" && rows[index]?.value) play(); } };
    }

    const styles = `
        :host{display:block;min-width:0;max-width:100%;color:inherit;font:inherit;--accent:#1759cb;--bg:#f3f7ff;--ink:#132c50;--line:#c4d4ef}
        [hidden]{display:none!important}
        .tools{position:sticky;top:8px;z-index:4;display:flex;align-items:center;gap:6px;flex-wrap:wrap;
            padding:10px 12px;margin:10px 0 18px;border:1px solid var(--line);border-radius:14px;
            color:var(--ink);background:var(--bg);font:14px/1.45 system-ui,sans-serif}
        strong{font-size:15px;margin-right:auto}button{font:inherit;color:inherit;background:transparent;
            border:1px solid var(--line);padding:6px 10px;border-radius:9px;cursor:pointer;min-height:34px}
        button:hover,button[aria-pressed=true],button.play{background:var(--accent);border-color:var(--accent);color:white}
        button:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
        button:disabled{cursor:default;opacity:.42}.info{flex-basis:100%;font-size:13px;overflow-wrap:anywhere}
        article{font:inherit;line-height:1.68;overflow-wrap:anywhere}p,li{margin:0 0 .8em}ol,ul{padding-left:1.6em}
        h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.3em 0 .65em}h1{font-size:1.55em}h2{font-size:1.32em}
        .line,.original,.translation{display:block}.line{padding:3px;position:relative;border-radius:7px;scroll-margin:150px}
        .line.current{box-shadow:inset 3px 0 var(--accent);background:var(--bg);color:var(--ink);padding-left:11px}
        .line .listen{padding:1px 7px;min-height:24px;margin:0 0 0 8px;font:13px/1.4 system-ui;vertical-align:middle}
        .line .translation:not(:empty){display:inline}.line.ready .original{display:none}
        article.dual .line.ready .original{display:block;opacity:.8;font-size:.92em;margin-bottom:4px}
        a{display:inline-block;text-decoration:underline;color:inherit;font-size:.9em;margin:0 6px}
        .table{overflow:auto;margin:1em 0}table{border-collapse:collapse;width:100%;font-size:.96em}
        td,th{border:1px solid var(--line);padding:8px;text-align:left;vertical-align:top;min-width:74px}
        th{background:var(--bg);color:var(--ink)}pre{overflow:auto}
        @media(prefers-color-scheme:dark){:host{--bg:#14233c;--ink:#eef5ff;--line:#536882;--accent:#285fc1}}
        @media(max-width:600px){.tools{top:0;gap:4px;padding:7px}.tools strong{flex-basis:100%}button{padding:5px 7px}}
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
        tools.append(node("strong", "", "Charlie Vietsub"));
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
        const hasAssets = !!source.querySelector("img,video,audio,iframe,math,canvas,svg,[role=math],.katex");
        const live = () => !disposed && !api.dead() && source.isConnected && host.isConnected && location.pathname === path;
        const voice = narrator({
            rows, live, notify: update, send: api.send, pending: () => busy,
            settings: () => chrome.storage.sync.get({ dubLocalVoice: "", dubVolume: 1 }),
            media: () => doc.querySelectorAll("audio,video")
        });
        const button = (label, fn, cls) => {
            const b = node("button", cls, label);
            b.type = "button";
            b.addEventListener("click", fn);
            tools.append(b);
            return b;
        };
        const choices = {};
        for (const [key, label] of [["vi", "Tiếng Việt"], ["dual", "Song ngữ"], ["original", "Bản gốc"]]) {
            choices[key] = button(label, () => select(key));
        }
        const prev = button("Trước", () => voice.jump(voice.index - 1));
        const play = button("Nghe tiếng Việt", () => voice.toggle(), "play");
        const next = button("Sau", () => voice.jump(voice.index + 1));
        const stop = button("Dừng", () => voice.stop());
        const retry = button("Thử lại", () => translate(false));
        tools.append(info);
        let last = -1;
        rows.forEach((row, i) => {
            const b = node("button", "listen", "▶");
            b.type = "button";
            b.title = "Nghe từ đoạn " + (i + 1);
            b.setAttribute("aria-label", b.title);
            b.addEventListener("click", () => voice.jump(i));
            row.el.append(b);
            row.listen = b;
        });
        function update() {
            const active = mode !== "original";
            const listening = !["idle", "error"].includes(voice.state);
            for (const [key, b] of Object.entries(choices)) b.setAttribute("aria-pressed", String(key === mode));
            article.hidden = !active;
            article.className = mode;
            showSource(!active || hasAssets);
            for (const b of [prev, play, next, stop]) b.hidden = !active;
            stop.hidden = !active || !listening;
            prev.disabled = voice.index <= 0;
            next.disabled = voice.index >= rows.length - 1;
            retry.hidden = !active || busy || !error;
            play.disabled = !busy && !rows[voice.index]?.value && !listening;
            play.textContent = ({ playing: "Tạm dừng", paused: "Tiếp tục", loading: "Hủy tạo giọng",
                waiting: "Hủy chờ", error: "Thử nghe lại" })[voice.state] || "Nghe tiếng Việt";
            if (last !== (listening ? voice.index : -1)) {
                rows[last]?.el.classList.remove("current");
                last = listening ? voice.index : -1;
                if (last >= 0) {
                    const target = rows[last].el;
                    target.classList.add("current");
                    const rect = target.getBoundingClientRect();
                    if (rect.top < 120 || rect.bottom > innerHeight) target.scrollIntoView({ block: "center" });
                }
            }
            const messages = [];
            if (!active) messages.push("Chọn Tiếng Việt hoặc Song ngữ để đọc và nghe bằng Charlie.");
            else {
                if (busy) messages.push("Đang dịch " + completed + "/" + rows.length + " đoạn");
                else if (error) messages.push(error);
                else messages.push("Đã sẵn sàng " + completed + "/" + rows.length + " đoạn");
                if (model) messages.push(model);
                if (voice.state === "error") messages.push("Không phát được giọng Việt. Kiểm tra VieNeu trên máy rồi thử lại.");
                if (listening) messages.push((voice.state === "waiting" ? "Đợi bản dịch" : "Đoạn") + " " + (voice.index + 1));
                if (hasAssets) messages.push("Xem hình và tài liệu trong bản gốc bên dưới.");
            }
            info.textContent = messages.join(" · ");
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
            if (fresh) { voice.stop(); results.length = 0; model = ""; }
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
                epoch++;
                busy = false;
                voice.stop();
            }
            mode = target;
            update();
            if (mode !== "original" && !busy && (fresh || completed < rows.length)) translate(fresh);
        }
        const onMedia = e => {
            if (/^(AUDIO|VIDEO)$/.test(e.target?.tagName) && voice.state !== "idle") voice.stop();
        };
        const onHide = () => voice.stop();
        source.before(host);
        doc.addEventListener("play", onMedia, true);
        root.addEventListener("pagehide", onHide);
        paint();
        if (api.auto()) select(api.dual() ? "dual" : "vi");
        return {
            source, path, host, select, live,
            status: () => ({ site: "coursera", reading: true, title: api.title(), active: mode !== "original",
                busy, xong: completed, tong: rows.length, error, dub: { on: voice.state === "playing", health: "Đang đọc bài tiếng Việt" } }),
            toggleVoice() {
                if (mode === "original") select(api.dual() ? "dual" : "vi");
                voice.toggle();
            },
            dispose() {
                disposed = true;
                epoch++;
                voice.stop();
                doc.removeEventListener("play", onMedia, true);
                root.removeEventListener("pagehide", onHide);
                showSource(true);
                host.remove();
            }
        };
    }

    function watch(api) {
        let current = null, candidate = null, signature = "", changed = false, observer;
        function clear() {
            observer?.disconnect();
            current?.dispose();
            current = candidate = null;
            signature = "";
            changed = false;
        }
        function check(force = false) {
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
            current = mount(source, api);
            if (current) {
                observer = new MutationObserver(() => { changed = true; });
                observer.observe(source, { subtree: true, childList: true, characterData: true });
            }
            return current;
        }
        const timer = setInterval(() => check(), 750);
        check();
        return {
            get: check,
            dispose() { clearInterval(timer); clear(); }
        };
    }
    root.CST_READING = { watch, mount, find, lessonPath, build, split, windows, narrator, passthrough };
})(globalThis);
