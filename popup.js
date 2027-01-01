document.addEventListener("DOMContentLoaded", async () => {
    // Chrome chưa nạp lại tiện ích sau khi cập nhật file: báo rõ + nút nạp lại
    if (window.CST_VERSION_CHECK) window.CST_VERSION_CHECK.watch(document, chrome, ".brand-badge", "body > *:first-child");

    const translateBtn = document.getElementById("translateBtn");
    const btnLabel = document.getElementById("btnLabel");
    const dualModeBox = document.getElementById("dualMode");
    const origFirstBox = document.getElementById("originalFirst");
    const viFirstBox = document.getElementById("viFirst");
    const dubbingBox = document.getElementById("dubbingMode");
    const subOptionsWrapper = document.getElementById("subOptionsWrapper");
    const statusContainer = document.getElementById("statusContainer");
    const statusIconWrap = document.getElementById("statusIconWrap");
    const statusEl = document.getElementById("status");
    const diagnosticsBtn = document.getElementById("copyDiagnostics");
    const liveStatusText = document.getElementById("liveStatusText");
    // What the idle button says: "Dịch lại" once the page is translated (after a click too), so a
    // success or an error no longer puts back "Bắt đầu" on a page that already shows Vietnamese
    let idleLabel = btnLabel ? btnLabel.textContent : "";
    const setIdleLabel = t => { idleLabel = t; if (btnLabel && !translateBtn.classList.contains("is-translating") && !translateBtn.classList.contains("is-success")) btnLabel.textContent = t; };
    // What the page holds: a lecture on Coursera, a video anywhere else (most of what is watched)
    let noun = "video";
    let pageStatus = null, readySeq = 0;

    // Controls can report failed writes before the active tab has replied.
    const STATUS_ICONS = {
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
        error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`,
        info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`
    };

    let statusTimer = null;
    function showStatus(message, type = "info") {
        if (!statusContainer || !statusEl) return;
        clearTimeout(statusTimer);

        statusContainer.className = `status-container visible is-${type}`;
        statusIconWrap.innerHTML = STATUS_ICONS[type] || STATUS_ICONS.info;
        statusEl.textContent = message;
        if (document.getElementById("supportTools")?.open) statusContainer.scrollIntoView?.({ block: "nearest" });

        // Auto hide after 5 seconds if not an error
        if (type !== "error") {
            statusTimer = setTimeout(() => {
                statusContainer.classList.remove("visible");
            }, 5000);
        }
    }

    const headerSettingsBtn = document.getElementById("headerSettingsBtn");
    if (headerSettingsBtn) {
        headerSettingsBtn.addEventListener("click", (e) => {
            e.preventDefault();
            openOptionsPageSafely();
        });
    }

    // Keep the controls usable for cached content during a network interruption.
    const connectionHint = document.getElementById("connectionHint");
    function updateConnection() {
        if (connectionHint) connectionHint.hidden = window.navigator?.onLine !== false;
    }
    updateConnection();
    window.addEventListener?.("online", updateConnection);
    window.addEventListener?.("offline", updateConnection);

    // 1. Load saved settings from Chrome storage
    const saved = {
        dualMode: false,
        perCueMode: false,
        useAi: true,
        originalFirst: false,
        dubEnabled: true
    };
    let settingsReady = false;
    try {
        Object.assign(saved, await chrome.storage.sync.get(saved));
        settingsReady = true;
    } catch {
        showStatus("Chưa đọc được cài đặt. Hãy đóng rồi mở lại tiện ích.", "error");
    }
    dualModeBox.disabled = dubbingBox.disabled = !settingsReady;

    dualModeBox.checked = Boolean(saved.dualMode);
    origFirstBox.checked = Boolean(saved.originalFirst);
    dubbingBox.checked = saved.dubEnabled !== false;

    // Both radio buttons express one stored preference, including after a rollback.
    function updateSubOptions() {
        const isDual = dualModeBox.checked;
        subOptionsWrapper.setAttribute?.("aria-hidden", String(!isDual));
        if (isDual) {
            subOptionsWrapper.classList.add("expanded");
        } else {
            subOptionsWrapper.classList.remove("expanded");
        }
        viFirstBox.checked = !origFirstBox.checked;
        viFirstBox.disabled = origFirstBox.disabled = !settingsReady || !isDual;
    }
    updateSubOptions();

    // Let the worker serialize writes. A rejected patch must never be retried as a partial write.
    const patchSeq = {};
    const saveError = "Chưa lưu được cài đặt. Hãy thử lại.";
    async function saveSyncPatch(key, values, box) {
        const seq = patchSeq[key] = (patchSeq[key] || 0) + 1;
        try {
            const ok = await new Promise(resolve => {
                chrome.runtime.sendMessage({ action: "settingsPatch", values }, r => {
                    resolve(!chrome.runtime.lastError && r?.ok);
                });
            });
            if (ok) {
                if (patchSeq[key] !== seq) return;
                saved[key] = values[key];
                if (statusEl?.textContent === saveError) showStatus("Đã lưu cài đặt.", "success");
                return;
            }
        } catch { /* The worker may have been reloaded. */ }
        if (patchSeq[key] !== seq) return;
        let actual = saved[key];
        try { actual = (await chrome.storage.sync.get({ [key]: actual }))[key]; } catch { /* Keep the last confirmed value. */ }
        if (patchSeq[key] !== seq) return;
        box.checked = !!actual;
        if (key === "dualMode" || key === "originalFirst") updateSubOptions();
        if (key === "dubEnabled") veSanSang();
        showStatus(saveError, "error");
    }

    dualModeBox.addEventListener("change", () => {
        const dual = dualModeBox.checked;
        saveSyncPatch("dualMode", { dualMode: dual, subStyle: { mode: dual ? "dual" : "single" } }, dualModeBox);
        updateSubOptions();
    });

    for (const option of [viFirstBox, origFirstBox]) {
        option.addEventListener("change", () => {
            if (!option.checked || option.disabled) return;
            origFirstBox.checked = option === origFirstBox;
            updateSubOptions();
            saveSyncPatch("originalFirst", { originalFirst: origFirstBox.checked }, origFirstBox);
        });
    }

    dubbingBox.addEventListener("change", () => {
        saveSyncPatch("dubEnabled", { dubEnabled: dubbingBox.checked }, dubbingBox);
        veSanSang();
    });

    try {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== "sync") return;
            for (const key of ["dualMode", "originalFirst", "dubEnabled"]) {
                if (changes[key]) saved[key] = changes[key].newValue ?? (key === "dubEnabled");
            }
            if (changes.dualMode) dualModeBox.checked = !!changes.dualMode.newValue;
            if (changes.originalFirst) origFirstBox.checked = !!changes.originalFirst.newValue;
            if (changes.dualMode || changes.originalFirst) updateSubOptions();
            if (changes.dubEnabled) dubbingBox.checked = changes.dubEnabled.newValue !== false;
            if (changes.dubEnabled || changes.geminiApiKey || changes.useAi || changes.dubSystemFallback || changes.costMode || changes.dubMaxRate) veSanSang();
        });
    } catch (e) { /* ngoài tiện ích */ }

    // 5. Trạng thái THẬT của trang đang xem (dịch tới đâu, đang đọc giọng nào)
    async function docTrangThaiTrang(tab) {
        if (!tab || !tab.id) return null;
        try {
            const status = await chrome.tabs.sendMessage(tab.id, { method: "getStatus" });
            return status && typeof status === "object" ? status : null;
        } catch (e) {
            return null;   // trang chưa nạp tiện ích (chưa mở bài giảng / video)
        }
    }

    // The active page: the video's title, how far the translation is, what the voice is doing
    function veTheDangXem(st) {
        const card = document.getElementById("nowCard");
        if (!card) return false;
        if (!st || !(st.active || st.busy || (st.dub && st.dub.on))) { card.hidden = true; return false; }
        const $ = id => document.getElementById(id);
        // A refresh must not re-announce the same state or interrupt title selection.
        const setText = (id, value) => {
            const el = $(id);
            if (el && el.textContent !== value) el.textContent = value;
        };
        setText("nowSite", st.site === "youtube" ? "YouTube" : st.site === "coursera" ? "Coursera" : (st.host || "Trang video"));
        $("nowSite").hidden = liveStatusText.textContent.includes($("nowSite").textContent);
        setText("nowTitle", st.title || "");
        $("nowTitle").hidden = !st.title;
        if ($("nowTitle").title !== (st.title || "")) $("nowTitle").title = st.title || "";
        const total = Number.isSafeInteger(st.tong) && st.tong > 0 ? st.tong : 0;
        const done = Number.isSafeInteger(st.xong) ? Math.max(0, Math.min(total, st.xong)) : 0;
        const hasProgress = total > 0 && (st.active || st.busy);
        setText("nowState", st.reading ? (st.busy ? "Đang dịch bài đọc" : st.error ? "Bài đọc dịch chưa xong" : "Bản dịch bài đọc") : hasProgress && done < total ? "Đang dịch"
            : st.busy && !total ? "Đang lấy phụ đề" : st.active ? "Đã bật phụ đề" : "Đang lồng tiếng");
        $("nowProgress").hidden = !hasProgress;
        if (hasProgress) {
            const pct = Math.floor(done / total * 100);
            const meter = $("nowMeter");
            meter?.setAttribute?.("aria-valuenow", String(pct));
            meter?.setAttribute?.("aria-valuetext", `${done} trên ${total} đoạn, ${pct}%`);
            setText("nowPercent", `${pct}%`);
            $("nowProgress").classList.toggle("complete", done === total);
            $("nowBar").style.width = `${pct}%`;
            setText("nowCount", done === total ? "Đã dịch xong" : `Đã dịch ${done}/${total} đoạn`);
        }
        const voice = st.dub && st.dub.on ? (st.dub.health || (st.dub.voice ? `Giọng ${st.dub.voice}` : "Đang lồng tiếng")) : "";
        setText("nowVoice", voice);
        $("nowVoice").hidden = !voice;
        $("nowVoice").classList.toggle("warn", !!(st.dub && st.dub.warn));
        card.hidden = false;
        return true;
    }

    const voiceSettings = document.getElementById("voiceSettings");
    voiceSettings?.addEventListener("click", () => openOptionsPageSafely("tab-dubbing"));
    let isYoutubeWatch = false, supportedTab = true;
    let tabNoun = noun, tabLabel = "";
    function veTrangThai(st) {
        const oldVoice = pageStatus?.dub;
        pageStatus = st;
        const reading = !!st?.reading;
        noun = reading ? "bài đọc" : tabNoun;
        const label = reading ? "Bài đọc Coursera" : tabLabel;
        if (label && liveStatusText.textContent !== label) liveStatusText.textContent = label;
        if (voiceSettings) voiceSettings.hidden = reading;
        const dubLabel = document.getElementById("dubLabel");
        const caption = reading ? "Lồng tiếng video" : "Lồng tiếng Việt";
        if (dubLabel && dubLabel.textContent !== caption) dubLabel.textContent = caption;
        if (diagnosticsBtn) diagnosticsBtn.hidden = !st;
        const retryHint = document.getElementById("retryHint");
        if (retryHint) retryHint.hidden = !st?.active;
        if (st?.active) translateBtn.setAttribute?.("aria-describedby", "retryHint");
        else translateBtn.removeAttribute?.("aria-describedby");
        translateBtn.disabled = !supportedTab || !settingsReady;
        translateBtn.title = st?.active ? "Dịch lại từ đầu có thể phát sinh thêm chi phí Gemini." : "";
        if (readySeq && (oldVoice?.on !== st?.dub?.on || oldVoice?.live !== st?.dub?.live)) veSanSang();
        if (supportedTab && !st?.active && !st?.busy) setIdleLabel(`Bắt đầu dịch ${noun}`);
        const stop = document.getElementById("stopBtn");
        if (stop) {
            stop.hidden = !(st && st.active);
            stop.textContent = st?.reading ? "Về bài đọc gốc" : "Tắt phụ đề tiếng Việt";
        }
        const fb = document.getElementById("forgetAudio");
        if (fb) fb.hidden = !!st?.reading || !(isYoutubeWatch || (st && st.dub && st.dub.on));
        const el = document.getElementById("pageStatus");
        if (!el) return;
        if (!st) { el.hidden = true; veTheDangXem(null); return; }
        if (veTheDangXem(st)) {
            el.hidden = true;
            if (st.active) setIdleLabel(`Dịch lại ${noun}`);
            else if (st.busy) setIdleLabel(`Đang dịch ${noun}…`);
            return;
        }
        const phan = [];
        if (st.busy) phan.push(st.tong ? `Đang dịch ${st.xong}/${st.tong} đoạn` : "Đang dịch…");
        else if (st.active) phan.push(st.tong ? `Đã dịch ${st.xong}/${st.tong} đoạn` : "Phụ đề tiếng Việt đang bật");
        if (st.dub && st.dub.on) phan.push(st.dub.voice ? `đang đọc bằng giọng ${st.dub.voice}` : "đang lồng tiếng");
        if (!phan.length) { el.hidden = true; return; }
        el.textContent = phan.join(" · ");
        el.hidden = false;
        if (st.active) setIdleLabel(`Dịch lại ${noun}`);
    }

    let progressSeq = 0;
    const isTranslating = x => x.busy || (x.active && x.tong > 0 && x.xong < x.tong);
    // Cached subtitles can be ready before the first spoken word. Keep showing
    // fresh voice status while the popup is visible, even after translation ends.
    const isMoving = x => !!x && (isTranslating(x) ||
        (document.visibilityState === "visible" && (x.dub?.on || (x.active && dubbingBox.checked))));
    function pollPageProgress(tab, initial) {
        const seq = ++progressSeq;
        (async (cur) => {
            for (let i = 0; i < 300 && seq === progressSeq && isMoving(cur); i++) {
                await new Promise(r => setTimeout(r, isTranslating(cur) ? 1000 : 2000));
                if (seq !== progressSeq || document.hidden) return;
                cur = await docTrangThaiTrang(tab);
                if (seq !== progressSeq) return;
                veTrangThai(cur);
            }
        })(initial);
    }

    // Name the tab and explain unsupported pages before the first click.
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        supportedTab = !!tab && /^https?:/.test(tab.url || "") &&
            !/^https?:\/\/(?:chromewebstore\.google\.com\/|chrome\.google\.com\/webstore(?:\/|$))/i.test(tab.url);
        const tabHint = document.getElementById("tabHint");
        if (tabHint) tabHint.hidden = supportedTab;
        if (!supportedTab) {
            liveStatusText.textContent = "Trang này không hỗ trợ dịch";
        } else {
            const site = (tab.url.match(/^https?:\/\/([^/:?#]+)/i)?.[1] || "").toLowerCase();
            const coursera = /(?:^|\.)coursera\.org$/.test(site);
            const youtube = /(?:^|\.)youtube\.com$/.test(site);
            if (coursera) noun = "bài giảng";
            setIdleLabel(`Bắt đầu dịch ${noun}`);
            liveStatusText.textContent = coursera ? "Bài giảng Coursera" : youtube ? "Video YouTube" : "Trang hiện tại";
            isYoutubeWatch = youtube && /\/(watch|shorts|embed|live)\b/.test(tab.url);
        }
        tabLabel = liveStatusText.textContent;
        tabNoun = noun;
        const st = await docTrangThaiTrang(tab);
        veTrangThai(st);
        // Read again while the translation is still going: the "Đã dịch x/y đoạn" bar was a snapshot
        // taken when the popup opened and never moved (nor reached "Đã dịch xong"). Not awaited, so
        // the rest of the popup is wired at once; the popup's own lifetime ends the loop.
        pollPageProgress(tab, st);
    } catch (e) {
        // Fallback gracefully
        liveStatusText.textContent = "Chưa xác định được trang";
        translateBtn.disabled = !settingsReady;
    }

    // 6b. Chi phí ước tính hôm nay (từ service worker, chỉ lưu trên máy)
    const costEl = document.getElementById("costToday");
    function renderCostToday(r) {
        if (!costEl || !r || !r.ok || !r.day || !r.budget) return;
        const d = r.day, b = r.budget;
        const usd = (d.trUsd || 0) + (d.ttsUsd || 0);
        const spent = Number.isFinite(b.spentDay) ? b.spentDay : usd;
        const pct = b.dailyBudget > 0 ? Math.max(0, Math.min(100, Math.round(spent / b.dailyBudget * 100))) : 0;
        const details = [];
        if (d.trCalls) details.push(`${d.trCalls} lượt dịch Gemini`);
        if (d.audioSec) details.push(`${(d.audioSec / 60).toFixed(1).replace(".", ",")} phút giọng AI`);
        if (d.localSec) details.push(`${(d.localSec / 60).toFixed(1).replace(".", ",")} phút VieNeu miễn phí`);
        if (d.avoided) details.push(`Tiết kiệm ${d.avoided} lượt gọi`);
        const flag = b.level === "over" ? "Đã chạm giới hạn" : b.level === "warn" ? "Gần giới hạn" : "";
        costEl.innerHTML = `<span class="cost-total">Chi phí hôm nay<strong>~${esc(money(usd))}</strong></span>` +
            (details.length ? `<span class="cost-breakdown">${esc(details.join(" · "))}</span>` : "") +
            (flag ? `<span class="budget-usage">${flag} ngân sách</span>` : "") +
            (b.dailyBudget > 0 ? `<span class="budget-usage">${pct}% ngân sách ngày<span class="cost-bar" title="Đã dùng ${esc(money(spent))}"><i style="width:${pct}%"></i></span></span>` : "");
        costEl.classList.toggle("warn", b.level === "warn");
        costEl.classList.toggle("over", b.level === "over");
        costEl.hidden = false;
    }
    // Đồng with USD in brackets, at the rate set in Settings (cost-policy.js)
    const COST = window.CST_COST;
    const esc = x => String(x).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    let money = x => `${x.toFixed(3).replace(".", ",")} USD`;
    // 7. Open Options Page (Multi-tier resilient fallback)
    function openOptionsPageSafely(section) {
        if (section && chrome.tabs?.create) {
            try {
                const pending = chrome.tabs.create({ url: chrome.runtime.getURL("options.html#" + section) });
                pending?.catch?.(() => openOptionsPageSafely());
                return;
            } catch { /* Fall back to the regular settings page. */ }
        }
        try {
            if (chrome.runtime && chrome.runtime.openOptionsPage) {
                chrome.runtime.openOptionsPage(() => {
                    if (chrome.runtime.lastError) {
                        chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
                    }
                });
            } else if (chrome.tabs && chrome.tabs.create) {
                chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
            } else {
                window.open("options.html", "_blank");
            }
        } catch (e) {
            try {
                chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
            } catch (err) {
                window.open("options.html", "_blank");
            }
        }
    }

    if (costEl) costEl.addEventListener("click", () => openOptionsPageSafely("tab-data"));

    // A stale popup or double click must not turn translation back on.
    const stopBtn = document.getElementById("stopBtn");
    let commandSeq = 0;
    if (stopBtn) stopBtn.addEventListener("click", async () => {
        if (stopBtn.disabled) return;
        stopBtn.disabled = true;
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            const r = tab && tab.id ? await chrome.tabs.sendMessage(tab.id, { method: "phimTat", command: "bat-tat-phu-de", onlyOff: true }) : null;
            if (r && r.ok && r.on === false) {
                const token = ++commandSeq;
                progressSeq++;
                stopBtn.hidden = true;
                translateBtn.classList.remove("is-success", "is-translating");
                setIdleLabel(`Bắt đầu dịch ${noun}`);
                translateBtn.focus?.();
                const st = await docTrangThaiTrang(tab);
                if (token !== commandSeq) return;
                veTrangThai(st || { active: false, busy: false, dub: { on: false } });
                showStatus(st?.reading ? "Đã trở về bài đọc gốc." : "Đã tắt phụ đề tiếng Việt.", "success");
            } else showStatus("Chưa tắt được: dùng menu trên video.", "error");
        } catch (e) { showStatus("Chưa tắt được: dùng menu trên video.", "error"); }
        finally { stopBtn.disabled = false; }
    });

    // What is ready before the first click, as one chip per requirement, plus one line for the first fix
    async function veSanSang() {
        const seq = ++readySeq;
        const box = document.getElementById("readyHint");
        const strip = document.getElementById("readySteps");
        if (!box || !strip) return;
        box.hidden = true;
        const chips = [];
        const paint = () => {
            if (seq !== readySeq) return;
            strip.replaceChildren(...chips.map(c => {
                const el = document.createElement("span");
                el.className = "ready-step " + c.state;
                el.textContent = c.label;
                return el;
            }));
            strip.hidden = chips.length === 0;
        };
        const show = (text, fixLabel, section = "tab-gemini") => {
            if (seq !== readySeq) return;
            document.getElementById("readyText").textContent = text;
            const fix = document.getElementById("readyFix");
            fix.textContent = fixLabel;
            fix.onclick = () => openOptionsPageSafely(section);
            box.hidden = false;
        };
        try {
            const ai = await chrome.storage.sync.get({ geminiApiKey: "", useAi: true, dubSystemFallback: true, costMode: "balanced", dubMaxRate: 0 });
            if (seq !== readySeq) return;
            const modeHint = document.getElementById("dubModeHint");
            const cap = Number(ai.dubMaxRate);
            if (modeHint) modeHint.textContent = ai.costMode === "subtitles"
                ? "Chế độ Chỉ phụ đề đang tắt giọng đọc"
                : !dubbingBox.checked ? "Đọc bản dịch, giảm âm gốc"
                : cap >= 1.1 && cap <= 1.5 ? `Đọc đủ lời · Tối đa ${String(cap).replace(".", ",")}×`
                : "Đọc đủ lời · Tốc độ tự động";
            const hasKey = !!String(ai.geminiApiKey || "").trim();
            if (ai.useAi === false) chips.push({ state: "off", label: "Google Dịch" });
            else if (hasKey) chips.push({ state: "off", label: "Gemini có khóa, chưa kiểm tra" });
            else chips.push({ state: "todo", label: "Thiếu khóa Gemini" });
            paint();
            const needKey = ai.useAi !== false && !hasKey;
            if (needKey) show("Charlie sẽ thử Google Dịch, rồi đến MyMemory.", "Thêm khóa");
            else if (dubbingBox.checked && ai.costMode === "subtitles") {
                show("Để nghe giọng đọc, hãy đổi chế độ Chỉ phụ đề trong mục Dịch & AI.", "Đổi chế độ");
            }
            if (dubbingBox.checked && ai.costMode !== "subtitles") {
                if (pageStatus?.dub?.on && pageStatus.dub.live) {
                    chips.push({ state: "ok", label: "Đang dùng giọng trình duyệt" });
                    paint();
                    return;
                }
                chrome.runtime.sendMessage({ action: "localTtsStatus" }, r => {
                    if (seq !== readySeq || chrome.runtime.lastError || !r) return;
                    if (r.running) {
                        chips.push({ state: "ok", label: "VieNeu đang chạy" });
                        paint();
                        return;
                    }
                    if (r.running !== false) return;
                    chips.push({ state: "todo", label: "VieNeu chưa chạy" });
                    paint();
                    if (!needKey) show(ai.dubSystemFallback !== false
                        ? "VieNeu chưa chạy. Nếu có giọng tiếng Việt, trình duyệt sẽ đọc thay."
                        : "Lồng tiếng sẽ chờ máy chủ VieNeu.", "Cách bật", "tab-dubbing");
                });
            }
        } catch (e) { /* ngoài tiện ích */ }
    }
    veSanSang();

    // Build only from counters, flags and fixed enums. Never copy raw page fields or error text.
    function diagnostics(st) {
        const version = chrome.runtime.getManifest().version;
        const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
        const dub = st.dub || {};
        return JSON.stringify({
            version: typeof version === "string" && /^\d+(?:\.\d+){1,3}$/.test(version) ? version : null,
            site: ["coursera", "youtube"].includes(st.site) ? st.site : "generic",
            active: st.active === true, busy: st.busy === true,
            translated: count(st.xong), total: count(st.tong),
            dub: {
                on: dub.on === true,
                provider: ["vieneu", "system", "gemini"].includes(dub.provider) ? dub.provider : null,
                live: dub.live === true, fallback: dub.fallback === true,
                warning: dub.warn === true, budgetBlocked: dub.budgetBlocked === true
            }
        }, null, 2);
    }
    diagnosticsBtn?.addEventListener("click", async () => {
        if (!pageStatus) return;
        try {
            await navigator.clipboard.writeText(diagnostics(pageStatus));
            showStatus("Đã chép thông tin chẩn đoán.", "success");
        } catch {
            showStatus("Chưa chép được. Hãy kiểm tra quyền sao chép của trình duyệt.", "error");
        }
    });

    const tools = document.getElementById("supportTools");
    tools?.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !tools.open) return;
        event.preventDefault();
        tools.open = false;
        tools.querySelector("summary")?.focus();
    });

    const forgetBtn = document.getElementById("forgetAudio");
    if (forgetBtn) forgetBtn.addEventListener("click", async () => {
        if (forgetBtn.disabled) return;
        forgetBtn.disabled = true;
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            const r = tab && tab.id ? await chrome.tabs.sendMessage(tab.id, { method: "forgetVideoAudio" }) : null;
            if (r && r.ok) showStatus(`Đã xóa ${r.removed} đoạn audio đã lưu của video này, đang tạo lại.`, "success");
            else showStatus((r && r.error) || "Chưa bật lồng tiếng trên tab này.", "error");
        } catch (e) { showStatus("Chưa bật lồng tiếng trên tab này.", "error"); }
        finally { forgetBtn.disabled = false; }
    });

    // Chrome's own wording ("Cannot access contents of the page", "Receiving end does not exist")
    // told the viewer nothing they could act on
    function activationError(error) {
        const m = String(error && error.message || "");
        if (/cannot access|cannot be scripted|extensions gallery|chrome-extension|permission/i.test(m)) {
            return "Trang này không cho tiện ích chạy (trang cửa hàng Chrome, tệp PDF hoặc trang hệ thống). Hãy mở trang video.";
        }
        if (/receiving end|establish connection|message port closed/i.test(m)) {
            return "Trang chưa sẵn sàng. Tải lại trang (F5) rồi bấm lại.";
        }
        return `Không thể kích hoạt: ${m || "lỗi không rõ"}`;
    }

    // 8. Translation Trigger with Multi-Stage Animation
    let sendingTranslation = false;
    translateBtn.addEventListener("click", async () => {
        // Lock before querying the tab. A double click must not start another paid translation.
        if (sendingTranslation || stopBtn?.disabled || translateBtn.classList.contains("is-success")) return;
        const token = ++commandSeq;
        sendingTranslation = true;
        translateBtn.setAttribute?.("aria-busy", "true");
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (token !== commandSeq) return;
            // Any http(s) page: clicking here grants activeTab, which is what lets the scripts be
            // injected into a site the manifest does not list (docs/SUBTITLE.md, generic video pages)
            if (!tab || !/^https?:/.test(tab.url || "")) {
                showStatus("Hãy mở một trang có video (Coursera, YouTube hoặc trang video khác) trước khi dịch.", "error");
                return;
            }

            // Announce the request before reading the per-cue preference.
            translateBtn.classList.add("is-translating");
            btnLabel.textContent = "Đang bắt đầu dịch…";

            const payload = {
                method: "translate",
                retranslate: !!pageStatus?.active,
                dualMode: dualModeBox.checked,
                perCueMode: Boolean((await chrome.storage.sync.get({ perCueMode: false })).perCueMode),   // chỉnh trong Cài đặt
                originalFirst: origFirstBox.checked,
                dubEnabled: dubbingBox.checked
            };

            let reply;
            if (token !== commandSeq) return;
            try {
                reply = await chrome.tabs.sendMessage(tab.id, payload);
            } catch (err) {
                if (token !== commandSeq) return;
                // Script injection fallback
                if (tab.url.includes("youtube.com")) {
                    try {
                        await chrome.scripting.executeScript({
                            target: { tabId: tab.id },
                            world: "MAIN",
                            files: ["yt-bridge.js"]
                        });
                    } catch (be) {}
                }
                // Every file of the manifest's isolated-world group, in its order (a short hand-kept
                // list once left out the subtitle style and the scheduler: CST_STYLE / ytSettings
                // errors, no subtitles and no voice). The manifest always has that group.
                if (token !== commandSeq) return;
                const iso = chrome.runtime.getManifest().content_scripts.find(g => g.world !== "MAIN" && (g.js || []).includes("content.js"));
                await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: iso.js });
                if (token !== commandSeq) return;
                reply = await chrome.tabs.sendMessage(tab.id, payload);
            }

            // The page answered that it did not start: say so instead of "Đã kích hoạt phụ đề!".
            // "failed": the reason is already on the video (no captions, a Vietnamese video, ...);
            // "busy": this video is being translated right now (a second click while it loads)
            if (token !== commandSeq) return;
            const status = reply && reply.status;
            if (status !== "success" && status !== "ok") {
                translateBtn.classList.remove("is-translating");
                btnLabel.textContent = idleLabel;
                if (status === "busy") showStatus(reply.reading ? "Charlie đang dịch bài đọc này." : "Video này đang được dịch.", "info");
                else if (status === "error") showStatus(activationError({ message: reply.message }), "error");
                else if (status === "failed") showStatus(reply.message || "Chưa bắt đầu dịch được: xem thông báo trên video.", "error");
                else showStatus("Trang chưa xác nhận đã bật phụ đề. Hãy thử lại.", "error");
                const latest = await docTrangThaiTrang(tab);
                if (token !== commandSeq) return;
                veTrangThai(latest);
                pollPageProgress(tab, latest);
                return;
            }

            // Success Transition
            translateBtn.classList.remove("is-translating");
            translateBtn.classList.add("is-success");
            idleLabel = `Dịch lại ${noun}`;
            btnLabel.textContent = reply.reading ? "Đã mở bài đọc" : "Đã kích hoạt phụ đề!";
            showStatus(reply.reading ? "Chọn Nghe tiếng Việt trong bài để nghe bản dịch." : "Đang xử lý phụ đề trên video.", "success");
            docTrangThaiTrang(tab).then(s => {
                if (!s || token !== commandSeq) return;
                veTrangThai(s);
                pollPageProgress(tab, s);
            });

            setTimeout(() => {
                if (token !== commandSeq) return;
                translateBtn.classList.remove("is-success");
                btnLabel.textContent = idleLabel;
            }, 2600);

        } catch (error) {
            if (token !== commandSeq) return;
            console.error("Lỗi khi kích hoạt:", error);
            translateBtn.classList.remove("is-translating");
            btnLabel.textContent = idleLabel;
            showStatus(activationError(error), "error");
        } finally {
            sendingTranslation = false;
            translateBtn.setAttribute?.("aria-busy", "false");
        }
    });

    async function loadCosts() {
        try {
            const mcfg = COST ? await chrome.storage.sync.get(COST.MONEY_DEFAULTS) : null;
            if (mcfg) { const o = COST.moneyOpts(mcfg); money = x => COST.money(x, o).text; }
        } catch (e) { /* ngoài tiện ích */ }
        try { chrome.runtime.sendMessage({ action: "costStats" }, r => { if (!chrome.runtime.lastError) renderCostToday(r); }); } catch (e) { /* ngoài tiện ích */ }
    }

    async function loadShortcuts() {
        // The viewer's own shortcuts (shortcuts.js), or a pointer to where they are set: none exists
        // out of the box
        const hintEl = document.getElementById("shortcutHint");
        const SC = window.CST_SHORTCUTS;
        if (hintEl && SC) {
            let map = {};
            try { map = SC.clean((await chrome.storage.sync.get({ [SC.KEY]: {} }))[SC.KEY]); } catch (e) { /* ngoài tiện ích */ }
            const names = { "bat-tat-phu-de": "phụ đề", "bat-tat-long-tieng": "lồng tiếng", "mo-bang-dieu-khien": "bảng điều khiển" };
            const set = SC.ACTIONS.filter(a => map[a.id]);
            const keyboardMark = document.getElementById("keyboardMark");
            hintEl.textContent = "";
            if (set.length) {
                hintEl.classList.add("has-keys");
                hintEl.append("Phím tắt: ");
                set.forEach((a, i) => {
                    if (i) hintEl.append(" · ");
                    const k = document.createElement("kbd");
                    k.textContent = SC.format(map[a.id]);
                    hintEl.append(k, " " + names[a.id]);
                });
            } else {
                keyboardMark.hidden = false;
                hintEl.append(keyboardMark);
            }
            const link = document.createElement("button");
            link.type = "button";
            link.className = "link-btn";
            link.textContent = set.length ? "Sửa phím tắt" : "Đặt phím tắt";
            link.addEventListener("click", () => openOptionsPageSafely("shortcutList"));
            hintEl.append(link);
        }
    }

    await Promise.all([loadCosts(), loadShortcuts()]);
});
