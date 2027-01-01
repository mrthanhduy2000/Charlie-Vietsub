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
    // Search folds Vietnamese accents without changing displayed, copied or exported text.
    function searchKey(text) {
        return text.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    }

    // Mark just the first hit in each visible line. Keep user-supplied text out
    // of HTML, and don't slice offsets across length-changing Unicode folds.
    function resultText(cls, text, needle) {
        if (!needle) return el("span", cls, text);
        const visible = text.normalize("NFC");
        const key = searchKey(visible), start = key.indexOf(needle);
        if (start < 0 || key.length !== visible.length) return el("span", cls, text);
        const span = el("span", cls);
        span.appendChild(document.createTextNode(visible.slice(0, start)));
        span.appendChild(el("mark", "", visible.slice(start, start + needle.length)));
        span.appendChild(document.createTextNode(visible.slice(start + needle.length)));
        return span;
    }

    // One tab stop per result list. Arrow keys move without seeking or copying.
    function markStop(list, row) {
        if (list.cstStop === row) return;
        list.cstStop?.setAttribute("tabindex", "-1");
        row?.setAttribute("tabindex", "0");
        list.cstStop = row;
    }

    function buildRows(panel, adapter) {
        if (!open || open.panel !== panel) return;
        const lines = adapter.lines() || [];
        const search = panel.querySelector(".cst-tr-search");
        const needle = searchKey(search?.value || "");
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
            if (needle && !searchKey(vi).includes(needle) && !searchKey(en).includes(needle)) continue;
            const row = el("div", "cst-tr-row");
            row.setAttribute("role", "button");
            row.setAttribute("tabindex", "-1");
            row.setAttribute("aria-current", "false");   // a screen reader should hear "not this one" too
            const time = el("span", "cst-tr-time", shortClock(l.start));
            row.appendChild(time);
            const body = el("span", "cst-tr-text");
            body.appendChild(resultText("cst-tr-vi", vi || en, needle));
            if (vi && en) body.appendChild(resultText("cst-tr-en", en, needle));
            row.appendChild(body);
            const seek = () => {
                const v = adapter.videoEl && adapter.videoEl();
                if (!v) return;
                v.currentTime = Math.max(0, l.start);
                if (v.paused && v.play) v.play().catch(() => {});
            };
            row.addEventListener("click", seek);
            row.addEventListener("keydown", e => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault?.(); e.stopPropagation?.(); seek(); }
            });
            row.cstStart = l.start;
            row.cstEnd = l.end;
            list.appendChild(row);
            rows.push(row);
        }
        open.rows = rows;
        open.lastRow = open.currentRow = null;
        open.until = -Infinity;
        const restored = focused === null ? null : rows.find(r => r.cstStart === focused);
        markStop(list, restored || rows[0]);
        if (keepPosition) {
            restored?.focus({ preventScroll: true });
            list.scrollTop = oldTop;
        } else list.scrollTop = 0;
        const meta = panel.querySelector(".cst-tr-meta");
        if (meta) {
            const v = adapter.videoEl && adapter.videoEl();
            const secs = v && isFinite(v.duration) && v.duration > 0 ? v.duration : (lines.length ? lines[lines.length - 1].end : 0);
            const mins = Math.max(1, Math.round(secs / 60));
            const summary = needle ? `${rows.length} kết quả trong ${lines.length} dòng`
                : lines.length ? `${lines.length} dòng · ${mins} phút` : "Chưa có lời thoại";
            if (meta.textContent !== summary) meta.textContent = summary;
        }
        if (!rows.length) {
            list.appendChild(el("div", "cst-tr-empty", needle
                ? "Không tìm thấy câu nào. Thử từ khác hoặc nhấn Esc để xóa tìm kiếm."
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
        // Only a cue boundary can change the set of highlighted rows. Cache the
        // whole interval, including silent gaps and overlaps, in both seek directions.
        if (!(t >= open.since && t < open.until)) {
            let since = -Infinity, until = Infinity;
            open.currentRow = null;
            for (const r of open.rows) {
                const on = t >= r.cstStart && t < r.cstEnd;
                if (on !== (r.dataset.cstNow === "1")) {
                    r.dataset.cstNow = on ? "1" : "0";
                    r.setAttribute("aria-current", on ? "true" : "false");
                }
                if (on) open.currentRow = r;
                if (t < r.cstStart) until = Math.min(until, r.cstStart);
                else if (t >= r.cstEnd) since = Math.max(since, r.cstEnd);
                else if (on) {
                    since = Math.max(since, r.cstStart);
                    until = Math.min(until, r.cstEnd);
                }
            }
            open.since = since;
            open.until = until;
        }
        const now = open.currentRow;
        // Follow the video, but stop following the moment the reader scrolls by hand. Checked on every
        // tick, not only when the line changes: measured on a real page, a smooth scroll interrupted
        // halfway (the tab went to the background) left the list stuck at the top for good.
        // offsetTop is relative to the panel, so the list's own offset is taken off.
        const list = panel.querySelector(".cst-tr-list");
        if (now && open.follow && !open.needle && list && list.scrollTo) {
            if (list.contains(document.activeElement) && document.activeElement.matches?.(":focus-visible")) return;
            markStop(list, now);
            const rowTop = (now.offsetTop || 0) - (list.offsetTop || 0);
            const rowH = now.clientHeight || 0;
            const viewH = list.clientHeight || 0;
            const inView = rowTop >= list.scrollTop && rowTop + rowH <= list.scrollTop + viewH;
            if (now !== open.lastRow || !inView) {
                open.lastRow = now;
                const top = Math.max(0, rowTop - viewH / 2 + rowH / 2);
                const far = Math.abs(top - (list.scrollTop || 0)) > viewH * 3;
                const still = root.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                list.scrollTo({ top, behavior: still || far ? "instant" : "smooth" });
            }
        }
    }

    function close(restoreFocus = true) {
        if (!open) return;
        clearInterval(open.timer);
        const { adapter, panel, opener } = open;
        const restore = restoreFocus && panel.contains(document.activeElement);
        const kit = root.CST_PLAYER_UI;
        if (kit && kit.dismiss) kit.dismiss(open.panel); else open.panel.remove();
        open = null;
        memo = null;
        if (restore && opener?.isConnected !== false) opener?.focus?.({ preventScroll: true });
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
        const needle = searchKey(search.value);
        list.replaceChildren();
        let count = 0;
        markStop(list, null);
        for (const { en, vi, agreed } of terms) {
            if (!en || !vi || (needle && !searchKey(en).includes(needle) && !searchKey(vi).includes(needle))) continue;
            const row = el("button", "cst-tr-row cst-tr-term");
            row.type = "button";
            row.setAttribute("tabindex", "-1");
            if (!count) markStop(list, row);
            row.title = "Sao chép cặp thuật ngữ";
            const body = el("span", "cst-tr-text");
            body.appendChild(resultText("cst-tr-vi", vi, needle));
            body.appendChild(resultText("cst-tr-en", en, needle));
            row.appendChild(body);
            row.appendChild(el("span", "cst-tr-confidence", agreed ? "Nhất quán" : "Tham khảo"));
            row.addEventListener("click", () => copyText(`${en}\t${vi}`, "Đã sao chép cặp thuật ngữ."));
            list.appendChild(row);
            count++;
        }
        if (!count) list.appendChild(el("div", "cst-tr-empty", terms.length
            ? "Không có thuật ngữ nào khớp."
            : "Chưa có cặp thuật ngữ phù hợp. Mở lại sau khi dịch thêm câu."));
        meta.textContent = count ? `${count} cặp · Chọn để sao chép` : "Không có kết quả";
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
        panel.dataset.cstTheme = kit.currentTheme(adapter.theme?.());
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
        meta.setAttribute("role", "status");
        panel.appendChild(meta);

        const search = el("input", "cst-tr-search");
        search.type = "search";
        const hint = "Tìm câu, có thể gõ không dấu";
        search.placeholder = hint;
        search.setAttribute("aria-label", "Tìm trong lời thoại");
        keepKeys(search);
        panel.appendChild(search);

        search.title = "Có thể gõ không dấu. Nhấn ↓ để chọn kết quả.";
        search.setAttribute("aria-description", "Dùng mũi tên lên, xuống để chọn. Nhấn Esc để xóa hoặc quay lại.");
        const actions = el("div", "cst-tr-actions");
        const copy = el("button", "cst-tr-act cst-tr-copy", "Chép câu");
        copy.type = "button";
        copy.title = "Sao chép bản dịch và câu gốc nếu có";
        copy.setAttribute("aria-label", "Chép câu đang phát");
        const follow = el("button", "cst-tr-act cst-tr-follow", "Theo video");
        follow.type = "button";
        const reflectFollow = () => {
            if (open?.panel !== panel) return;
            const filtering = !!open.needle;
            const active = open.follow && !filtering;
            follow.setAttribute("aria-pressed", String(active));
            follow.dataset.resume = String(!active);
            follow.textContent = active ? "Theo video" : "Về hiện tại";
            follow.title = filtering ? "Xóa tìm kiếm và theo câu đang phát"
                : active ? "Tạm dừng tự cuộn" : "Theo câu đang phát";
        };
        actions.appendChild(copy);
        actions.appendChild(follow);
        const glossary = el("button", "cst-tr-act cst-tr-glossary", "Thuật ngữ");
        glossary.type = "button";
        glossary.title = "Xem các cặp thuật ngữ trong video này";
        if (adapter.terms) actions.appendChild(glossary);
        panel.appendChild(actions);

        const list = el("div", "cst-tr-list");
        panel.appendChild(list);
        const help = el("div", "cst-tr-meta cst-tr-help", "“Nhất quán” nghĩa là ít nhất hai đoạn dùng cùng cách dịch. Hãy kiểm tra lại theo ngữ cảnh.");
        const termList = el("div", "cst-tr-list cst-tr-terms");
        help.hidden = termList.hidden = true;
        if (adapter.terms) {
            panel.appendChild(help);
            panel.appendChild(termList);
        }
        box.appendChild(panel);

        open = { panel, adapter, opener: document.activeElement, rows: [], lines: null, needle: "", follow: true, lastRow: null, timer: 0 };
        buildRows(panel, adapter);
        reflectFollow();
        // Both quick menus restore their launcher synchronously after opening this panel.
        Promise.resolve().then(() => {
            if (open?.panel !== panel || panel.contains(document.activeElement)) return;
            open.opener = document.activeElement;
            search.focus({ preventScroll: true });
        });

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
                markStop(termList, null);
                termList.replaceChildren();
            }
            btnSrt.hidden = copy.hidden = follow.hidden = list.hidden = on;
            help.hidden = termList.hidden = !on;
            title.textContent = on ? "Thuật ngữ" : "Bản chép lời";
            panel.setAttribute("aria-label", title.textContent);
            glossary.textContent = on ? "Trở lại bản chép lời" : "Thuật ngữ";
            glossary.title = on ? "Trở lại bản chép lời" : "Xem các cặp thuật ngữ trong video này";
            search.placeholder = on ? "Tìm thuật ngữ…" : hint;
            search.setAttribute("aria-label", on ? "Tìm thuật ngữ" : "Tìm trong lời thoại");
            if (!on) {
                list.scrollTop = glossaryView.top || 0;
                glossaryView = null;
                buildRows(panel, adapter);
            }
        };
        const switchView = () => {
            showGlossary(!glossaryView);
            search.focus();
        };
        glossary.addEventListener("click", switchView);
        const filter = () => {
            if (glossaryView) renderTerms(termList, glossaryView.terms, search, meta);
            else {
                buildRows(panel, adapter);
                reflectFollow();
            }
        };
        search.addEventListener("input", filter);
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
            reflectFollow();
            if (on) {
                open.lastRow = null;
                highlightNow(panel, adapter);
            }
        };
        follow.addEventListener("click", () => {
            if (open?.panel !== panel) return;
            if (!open.needle) { setFollow(!open.follow); return; }
            search.value = "";
            filter();
            if (open.follow) highlightNow(panel, adapter);
            else setFollow(true);
        });
        list.addEventListener("wheel", () => setFollow(false), { passive: true });
        list.addEventListener("touchmove", () => setFollow(false), { passive: true });
        function moveTo(results, row) {
            if (!row) return;
            if (results === list) setFollow(false);
            markStop(results, row);
            row.focus();
        }
        // The search input stops propagation to avoid activating YouTube shortcuts.
        search.addEventListener("keydown", e => {
            if (e.isComposing) return;
            if (e.key === "Escape") {
                e.preventDefault();
                if (!search.value) { if (glossaryView) switchView(); else close(); return; }
                search.value = "";
                filter();
            } else if (e.key === "ArrowDown" || e.key === "Enter") {
                e.preventDefault();
                const results = glossaryView ? termList : list;
                moveTo(results, results.cstStop);
            }
        });
        panel.addEventListener("keydown", e => {
            if (e.isComposing) return;
            if (e.key === "Escape") {
                e.stopPropagation();
                e.preventDefault();
                if (glossaryView) switchView(); else close();
                return;
            }
            const results = glossaryView ? termList : list;
            if (!results.contains(e.target)) return;
            const row = e.target;
            let next;
            switch (e.key) {
                case "ArrowDown": next = row.nextElementSibling; break;
                case "ArrowUp": next = row.previousElementSibling; break;
                case "Home": next = results.firstElementChild; break;
                case "End": next = results.lastElementChild; break;
                case " ": case "Enter": e.stopPropagation(); return;
                default: return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "ArrowUp" && !next) search.focus();
            else moveTo(results, next);
        });
        panel.addEventListener("focusin", e => {
            const results = glossaryView ? termList : list;
            if (e.target.classList.contains("cst-tr-row")) markStop(results, e.target);
        });

        // the subtitle overlay has to step aside, or it runs underneath the panel
        if (adapter.onPanel) { try { adapter.onPanel(true); } catch (e) { /* bỏ qua */ } }

        const current = kit.viewGuard();
        open.timer = setInterval(() => {
            // the player can tear its own DOM down under us (navigation, theatre mode). A host with
            // no isConnected at all (test harness) reports undefined, which is not "removed".
            if (open?.panel !== panel) return;
            if (panel.isConnected === false || !current()) { close(false); return; }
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
