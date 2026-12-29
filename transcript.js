// Transcript panel: the whole talk as text beside the video, in both languages, with the line that
// is playing highlighted. Click a line to jump there, search inside it, export it as .srt.
// Site-independent: each player hands over an adapter (see csTranscriptAdapter in content.js and
// ytTranscriptAdapter in youtube.js). Styling comes from player-ui.js, so the panel follows the
// same light/dark choice as the quick menu.
(function (root) {
    "use strict";

    const GEN = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let open = null;

    function el(tag, cls, txt) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    function shortClock(seconds) {
        const s = Math.max(0, seconds || 0);
        return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    }

    // .srt wants hh:mm:ss,mmm
    function srtClock(seconds) {
        // whole milliseconds first: rounding the fraction alone gave "00:00:01,1000" at 1.9996 s,
        // a stamp players reject (the cue was dropped)
        const secs = Number(seconds);
        const total = Math.round(Math.max(0, Number.isFinite(secs) ? secs : 0) * 1000);
        const h = Math.floor(total / 3600000);
        const m = Math.floor((total % 3600000) / 60000);
        const sec = Math.floor((total % 60000) / 1000);
        const ms = total % 1000;
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
    }

    // lines: [{ start, end, vi, en }]. keepOriginal puts the source line under the Vietnamese one.
    function buildSrt(lines, { keepOriginal = false } = {}) {
        const out = [];
        let n = 0;
        for (const l of lines || []) {
            const vi = (l.vi || "").trim();
            const en = (l.en || "").trim();
            const text = keepOriginal && en && vi ? `${vi}\n${en}` : (vi || en);
            if (!text) continue;
            n++;
            out.push(`${n}\n${srtClock(l.start)} --> ${srtClock(l.end)}\n${text}\n`);
        }
        return out.join("\n");
    }

    // Both players hold two lists: the Vietnamese cues we built and the source cues. A row is one
    // Vietnamese cue plus whatever source text overlaps it, so the two columns line up even though
    // the two languages are cut into different numbers of cues.
    // Keep a value snapshot: a refinement may replace text without changing cue counts or times.
    // Unchanged polls skip sorting, pairing and rebuilding the DOM, even for fresh arrays.
    const cueText = c => c.text || (c.lines || []).join(" ");
    const snapshot = cues => (cues || []).map(c => ({ start: c.start, end: c.end, text: cueText(c) }));
    function unchanged(cues, prior) {
        if ((cues?.length || 0) !== prior.length) return false;
        for (let i = 0; i < prior.length; i++) {
            const c = cues[i], p = prior[i];
            if (c.start !== p.start || c.end !== p.end || cueText(c) !== p.text) return false;
        }
        return true;
    }
    let memo = null;
    function mergeLines(viCues, srcCues) {
        if (memo && unchanged(viCues, memo.vi) && unchanged(srcCues, memo.src)) return memo.out;
        const vi = snapshot(viCues), src = snapshot(srcCues);
        const out = mergeLinesNow(vi, src);
        memo = { vi, src, out };
        return out;
    }

    // Each source line goes to the one row it overlaps most (a tie: the earlier row). The two languages
    // are cut at different times, so a source line crossing a Vietnamese cue boundary was listed in
    // both rows: 33% of the source lines in the user's 15 videos, 45% more English words in the panel
    // and the bilingual .srt than the video has (2.3.5).
    function mergeLinesNow(viCues, srcCues) {
        const vi = viCues || [];
        const src = (srcCues || []).slice().sort((a, b) => a.start - b.start);
        const own = vi.map(() => []);
        let j = 0;
        for (const s of src) {
            const t = (s.text || "").trim();
            if (!t) continue;
            while (j < vi.length && vi[j].end <= s.start) j++;
            let best = -1, most = 0;
            for (let r = j; r < vi.length && vi[r].start < s.end; r++) {
                const ov = Math.min(vi[r].end, s.end) - Math.max(vi[r].start, s.start);
                if (ov > most) { most = ov; best = r; }
            }
            if (best >= 0) own[best].push(t);
        }
        const out = [];
        vi.forEach((c, r) => {
            const text = (c.text || (c.lines || []).join(" ") || "").trim();
            out.push({ start: c.start, end: c.end, vi: text, en: own[r].join(" ") });
        });
        return out;
    }

    function fileName(title) {
        const base = String(title || "")
            .replace(/đ/g, "d").replace(/Đ/g, "D")          // NFD does not split đ: "Đường" became "uong"
            .normalize("NFD").replace(/[̀-ͯ]/g, "")
            .replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60);
        return `${base || "ban-chep-loi"}.srt`;
    }

    function download(name, text) {
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
    }

    // Match the current revision, not just the row count and final timestamp.
    function buildRows(panel, adapter) {
        if (!open || open.panel !== panel) return;
        const lines = adapter.lines() || [];
        const search = panel.querySelector(".cst-tr-search");
        const needle = ((search && search.value) || "").trim().toLowerCase();
        if (lines === open.lines && needle === open.needle) return;
        const list = panel.querySelector(".cst-tr-list");
        const keepPosition = needle === open.needle;
        const oldTop = list.scrollTop || 0;
        const focused = keepPosition && open.rows.includes(document.activeElement) ? document.activeElement.cstStart : null;
        open.lines = lines;
        open.needle = needle;
        const rows = [];
        list.replaceChildren();
        for (const l of lines) {
            const vi = (l.vi || "").trim();
            const en = (l.en || "").trim();
            if (needle && !(vi.toLowerCase().includes(needle) || en.toLowerCase().includes(needle))) continue;
            const row = el("div", "cst-tr-row");
            row.setAttribute("role", "button");
            row.setAttribute("tabindex", "0");
            row.setAttribute("aria-current", "false");   // a screen reader should hear "not this one" too
            const time = el("span", "cst-tr-time", shortClock(l.start));
            row.appendChild(time);
            const body = el("span", "cst-tr-text");
            body.appendChild(el("span", "cst-tr-vi", vi || en));
            if (vi && en) body.appendChild(el("span", "cst-tr-en", en));
            row.appendChild(body);
            const seek = () => {
                const v = adapter.videoEl && adapter.videoEl();
                if (!v) return;
                v.currentTime = Math.max(0, l.start);
                if (v.paused && v.play) v.play().catch(() => {});
            };
            row.addEventListener("click", seek);
            row.addEventListener("keydown", e => {
                if (e.key === "Enter" || e.key === " ") { if (e.preventDefault) e.preventDefault(); seek(); }
            });
            row.cstStart = l.start;
            row.cstEnd = l.end;
            list.appendChild(row);
            rows.push(row);
        }
        open.rows = rows;
        open.lastRow = null;
        if (keepPosition) {
            if (focused !== null) rows.find(r => r.cstStart === focused)?.focus({ preventScroll: true });
            list.scrollTop = oldTop;
        } else list.scrollTop = 0;
        const meta = panel.querySelector(".cst-tr-meta");
        if (meta) {
            const v = adapter.videoEl && adapter.videoEl();
            const secs = v && isFinite(v.duration) && v.duration > 0 ? v.duration : (lines.length ? lines[lines.length - 1].end : 0);
            const mins = Math.max(1, Math.round(secs / 60));
            meta.textContent = lines.length
                ? [`${lines.length} dòng`, `${mins} phút`, needle ? `${rows.length} dòng khớp` : ""].filter(Boolean).join(" · ")
                : "";
        }
        if (!rows.length) {
            list.appendChild(el("div", "cst-tr-empty", needle
                ? "Không có dòng nào khớp."
                : "Chưa có lời thoại. Bật phụ đề tiếng Việt rồi chờ dịch."));
        }
    }

    // Keys typed into our fields must not reach the page: on YouTube "f", "k", "m" and the arrows
    // are player shortcuts.
    function keepKeys(input) {
        const stop = e => { if (e.stopPropagation) e.stopPropagation(); };
        input.addEventListener("keydown", stop);
        input.addEventListener("keyup", stop);
        input.addEventListener("keypress", stop);
    }

    function highlightNow(panel, adapter) {
        const v = adapter.videoEl && adapter.videoEl();
        if (!v || !open.rows) return;
        const t = v.currentTime;
        let now = null;
        for (const r of open.rows) {
            const on = t >= r.cstStart && t < r.cstEnd;
            if (on !== (r.dataset.cstNow === "1")) {
                r.dataset.cstNow = on ? "1" : "0";
                r.setAttribute("aria-current", on ? "true" : "false");
            }
            if (on) now = r;
        }
        // Follow the video, but stop following the moment the reader scrolls by hand. Checked on every
        // tick, not only when the line changes: measured on a real page, a smooth scroll interrupted
        // halfway (the tab went to the background) left the list stuck at the top for good.
        // offsetTop is relative to the panel, so the list's own offset is taken off.
        const list = panel.querySelector(".cst-tr-list");
        if (now && open.follow && list && list.scrollTo) {
            const rowTop = (now.offsetTop || 0) - (list.offsetTop || 0);
            const rowH = now.clientHeight || 0;
            const viewH = list.clientHeight || 0;
            const inView = rowTop >= list.scrollTop && rowTop + rowH <= list.scrollTop + viewH;
            if (now !== open.lastRow || !inView) {
                open.lastRow = now;
                const top = Math.max(0, rowTop - viewH / 2 + rowH / 2);
                const far = Math.abs(top - (list.scrollTop || 0)) > viewH * 3;
                list.scrollTo({ top, behavior: far ? "auto" : "smooth" });
            }
        }
    }

    function close() {
        if (!open) return;
        clearInterval(open.timer);
        const adapter = open.adapter;
        const kit = root.CST_PLAYER_UI;
        if (kit && kit.dismiss) kit.dismiss(open.panel); else open.panel.remove();
        open = null;
        memo = null;
        // the subtitles get the full width back
        if (adapter && adapter.onPanel) { try { adapter.onPanel(false); } catch (e) { /* bỏ qua */ } }
    }

    async function copyText(text, success) {
        try {
            await root.navigator.clipboard.writeText(text);
            root.CST_UI?.toast?.(success);
        } catch {
            root.CST_UI?.toast?.("Trình duyệt chưa cho phép sao chép. Hãy chọn chữ rồi sao chép thủ công.", { warn: true });
        }
    }

    // A snapshot, obtained on demand only. Filter locally without fetching new translations.
    function renderTerms(list, terms, search, meta) {
        const needle = search.value.trim().toLowerCase();
        list.replaceChildren();
        let count = 0;
        for (const { en, vi, agreed } of terms) {
            if (!en || !vi || (needle && !en.toLowerCase().includes(needle) && !vi.toLowerCase().includes(needle))) continue;
            const row = el("button", "cst-tr-row cst-tr-term");
            row.type = "button";
            row.title = "Sao chép cặp thuật ngữ";
            const body = el("span", "cst-tr-text");
            body.appendChild(el("span", "cst-tr-vi", vi));
            body.appendChild(el("span", "cst-tr-en", en));
            row.appendChild(body);
            row.appendChild(el("span", "cst-tr-confidence", agreed ? "Nhất quán" : "Tham khảo"));
            row.addEventListener("click", () => copyText(`${en}\t${vi}`, "Đã sao chép cặp thuật ngữ."));
            list.appendChild(row);
            count++;
        }
        if (!count) list.appendChild(el("div", "cst-tr-empty", terms.length
            ? "Không có thuật ngữ nào khớp."
            : "Chưa có cặp thuật ngữ phù hợp. Mở lại sau khi dịch thêm câu."));
        meta.textContent = `${count} cặp · Bấm một cặp để sao chép`;
        list.scrollTop = 0;
    }

    // adapter: { box(), videoEl(), lines(), title?(), dual?(), theme?(), onPanel?(on), terms?(), termsSession?() }
    function toggle(adapter) {
        const kit = root.CST_PLAYER_UI;
        const box = adapter && adapter.box && adapter.box();
        if (open) { close(); return null; }
        if (!kit || !box) return null;
        kit.napCss(document);

        const panel = el("div", "cst-tr-panel");
        panel.dataset.cstGen = GEN;
        panel.dataset.cstTheme = adapter.theme ? adapter.theme() : "auto";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "Bản chép lời");

        const head = el("div", "cst-tr-head");
        const title = el("span", "cst-tr-title", "Bản chép lời");
        head.appendChild(title);
        const btnSrt = el("button", "cst-tr-act", "Xuất .srt");
        btnSrt.type = "button";
        btnSrt.title = "Tải về tệp phụ đề .srt";
        const btnClose = el("button", "cst-menu-x", "✕");
        btnClose.type = "button";
        btnClose.setAttribute("aria-label", "Đóng bản chép lời");
        head.appendChild(btnSrt);
        head.appendChild(btnClose);
        panel.appendChild(head);

        // One line of front matter under the title: how long the talk is
        const meta = el("div", "cst-tr-meta", "");
        panel.appendChild(meta);

        const search = el("input", "cst-tr-search");
        search.type = "search";
        search.placeholder = "Tìm trong lời thoại…";
        search.setAttribute("aria-label", "Tìm trong lời thoại");
        keepKeys(search);
        panel.appendChild(search);

        const actions = el("div", "cst-tr-actions");
        const copy = el("button", "cst-tr-act cst-tr-copy", "Chép câu");
        copy.type = "button";
        copy.title = "Sao chép bản dịch và câu gốc nếu có";
        copy.setAttribute("aria-label", "Chép câu đang phát");
        const follow = el("button", "cst-tr-act cst-tr-follow", "Theo video");
        follow.type = "button";
        follow.setAttribute("aria-pressed", "true");
        follow.title = "Tự cuộn đến câu đang phát";
        actions.appendChild(copy);
        actions.appendChild(follow);
        const glossary = el("button", "cst-tr-act cst-tr-glossary", "Thuật ngữ");
        glossary.type = "button";
        glossary.title = "Xem các cặp thuật ngữ trong video này";
        if (adapter.terms) actions.appendChild(glossary);
        panel.appendChild(actions);

        const list = el("div", "cst-tr-list");
        panel.appendChild(list);
        const help = el("div", "cst-tr-meta cst-tr-help", "Nhất quán nghĩa là ít nhất hai đoạn khác nhau cùng dùng một cách dịch. Các cặp còn lại chỉ để tham khảo. Hãy kiểm tra nghĩa theo ngữ cảnh.");
        const termList = el("div", "cst-tr-list cst-tr-terms");
        help.hidden = termList.hidden = true;
        if (adapter.terms) {
            panel.appendChild(help);
            panel.appendChild(termList);
        }
        box.appendChild(panel);

        open = { panel, adapter, rows: [], lines: null, needle: "", follow: true, lastRow: null, timer: 0 };
        buildRows(panel, adapter);

        copy.addEventListener("click", async () => {
            const t = adapter.videoEl?.()?.currentTime;
            const line = (adapter.lines() || []).find(l => t >= l.start && t < l.end);
            const text = [line?.vi, line?.en].map(s => (s || "").trim()).filter(Boolean).join("\n");
            if (!text) {
                root.CST_UI?.toast?.("Chưa có lời thoại tại thời điểm này.", { warn: true });
                return;
            }
            await copyText(text, "Đã sao chép câu đang phát.");
        });
        let glossaryView = null;
        const session = () => adapter.termsSession ? adapter.termsSession() : adapter.title?.();
        const showGlossary = on => {
            if (open?.panel !== panel) return;
            if (on) {
                glossaryView = { session: session(), terms: adapter.terms(), search: search.value, meta: meta.textContent, top: list.scrollTop };
                search.value = "";
                renderTerms(termList, glossaryView.terms, search, meta);
            } else {
                search.value = glossaryView.search;
                meta.textContent = glossaryView.meta;
                termList.replaceChildren();
            }
            btnSrt.hidden = copy.hidden = follow.hidden = list.hidden = on;
            help.hidden = termList.hidden = !on;
            title.textContent = on ? "Thuật ngữ" : "Bản chép lời";
            glossary.textContent = on ? "Trở lại bản chép lời" : "Thuật ngữ";
            glossary.title = on ? "Trở lại bản chép lời" : "Xem các cặp thuật ngữ trong video này";
            search.placeholder = on ? "Tìm thuật ngữ…" : "Tìm trong lời thoại…";
            search.setAttribute("aria-label", on ? "Tìm thuật ngữ" : "Tìm trong lời thoại");
            if (!on) {
                list.scrollTop = glossaryView.top || 0;
                glossaryView = null;
                buildRows(panel, adapter);
            }
        };
        glossary.addEventListener("click", () => showGlossary(!glossaryView));
        search.addEventListener("input", () => glossaryView
            ? renderTerms(termList, glossaryView.terms, search, meta)
            : buildRows(panel, adapter));
        btnClose.addEventListener("click", close);
        btnSrt.addEventListener("click", () => {
            const lines = adapter.lines() || [];
            if (!lines.length) {
                if (root.CST_UI && root.CST_UI.toast) root.CST_UI.toast("Chưa có lời thoại để xuất.", { warn: true });
                return;
            }
            download(fileName(adapter.title ? adapter.title() : ""),
                buildSrt(lines, { keepOriginal: !!(adapter.dual && adapter.dual()) }));
        });
        const setFollow = on => {
            if (open?.panel !== panel || open.follow === on) return;
            open.follow = on;
            follow.setAttribute("aria-pressed", String(on));
            if (on) {
                open.lastRow = null;
                highlightNow(panel, adapter);
            }
        };
        follow.addEventListener("click", () => setFollow(!open?.follow));
        list.addEventListener("wheel", () => setFollow(false), { passive: true });
        list.addEventListener("touchmove", () => setFollow(false), { passive: true });
        panel.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); close(); } });

        // the subtitle overlay has to step aside, or it runs underneath the panel
        if (adapter.onPanel) { try { adapter.onPanel(true); } catch (e) { /* bỏ qua */ } }

        open.timer = setInterval(() => {
            // the player can tear its own DOM down under us (navigation, theatre mode). A host with
            // no isConnected at all (test harness) reports undefined, which is not "removed".
            if (panel.isConnected === false) { close(); return; }
            if (glossaryView) {
                if (glossaryView.session !== session()) showGlossary(false);
                return;
            }
            buildRows(panel, adapter);
            highlightNow(panel, adapter);
        }, 150);
        return panel;
    }

    root.CST_TRANSCRIPT = { toggle, close, isOpen: () => !!open, buildSrt, srtClock, fileName, mergeLines };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.CST_TRANSCRIPT;
