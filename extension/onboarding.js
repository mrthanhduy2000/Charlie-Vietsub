// First-run page (opened by background.js on install). Own file so popup and options stay untouched.
(function () {
    const $ = id => document.getElementById(id);
    const send = msg => new Promise(resolve => {
        try {
            chrome.runtime.sendMessage(msg, r => resolve(chrome.runtime.lastError ? null : r));
        } catch (e) { resolve(null); }
    });
    const setStatus = (el, kind, text) => { el.className = "status" + (kind ? " " + kind : ""); el.textContent = text; };

    // The two features are independent. Neither is a prerequisite for the sample.
    const STEPS = { key: { card: "stepKey", dot: "dotKey" }, voice: { card: "stepVoice", dot: "dotVoice" } };
    const done = { key: false, voice: false };
    function markDone(name, on) {
        done[name] = on;
        for (const id of [STEPS[name].card, STEPS[name].dot]) {
            const el = $(id);
            if (el) el.classList[on ? "add" : "remove"]("done");
        }
        const bar = $("stepper");
        if (bar) bar.dataset.done = String((done.key ? 1 : 0) + (done.voice ? 1 : 0));
    }

    function keyProblem(r) {
        if (!r) return "Không liên lạc được với Rót Lời. Hãy tải lại tiện ích ở chrome://extensions rồi thử lại.";
        switch (r.errorType) {
            case "auth": return "Google không nhận khóa này. Kiểm tra lại khóa và quyền truy cập trong Google AI Studio.";
            case "payment": return "Google từ chối thanh toán. Kiểm tra số dư của dự án trong Google AI Studio.";
            case "precondition": return "Dự án chưa đủ điều kiện dùng Gemini. Kiểm tra khu vực và cài đặt thanh toán.";
            case "quota": return "Đã hết hạn mức hôm nay. Thử lại khi Google cấp hạn mức mới.";
            case "rate_limit": return "Có quá nhiều yêu cầu cùng lúc. Chờ một lát rồi thử lại.";
            case "network": case "timeout": return "Không kết nối được với Google. Kiểm tra mạng rồi thử lại.";
            case "unavailable": return "Gemini tạm thời không phản hồi. Hãy thử lại sau.";
            case "unavailable_for_key": case "not_found": return "Khóa này chưa dùng được với các mô hình hiện có. Kiểm tra quyền truy cập trong Google AI Studio.";
            default: return "Chưa kiểm tra được khóa. Hãy thử lại hoặc kiểm tra dự án trong Google AI Studio.";
        }
    }

    const input = $("apiKey"), keyStatus = $("keyStatus"), testButton = $("btnTest");
    const editor = $("keyEditor"), editButton = $("btnEditKey");
    let hasKey = false, checking = false, saving = false, revision = 0;
    // Only the failed local write is retryable. Forget it on any edit or sync.
    let retry = null;
    const actionLabel = () => retry ? "Thử lưu lại" : "Kiểm tra và lưu";

    function setEditor(open) {
        const returnFocus = !open && editor.contains(document.activeElement);
        editor.hidden = !open;
        editButton.hidden = !hasKey;
        editButton.ariaExpanded = String(open);
        editButton.textContent = open ? "Hủy đổi khóa" : "Đổi khóa";
        input.placeholder = hasKey ? "Dán khóa mới" : "Dán khóa Gemini";
        input.ariaInvalid = "false";
        markDone("key", hasKey && !open);
        if (returnFocus) editButton.focus();
    }

    function showStored() {
        setEditor(!hasKey);
        setStatus(keyStatus, hasKey ? "ok" : "", hasKey ? "Đã lưu khóa Gemini." : "");
    }

    function toggleEditor() {
        if (checking || !hasKey) return;
        if (editor.hidden) {
            setEditor(true);
            setStatus(keyStatus, "", "Khóa cũ vẫn dùng được cho đến khi bạn lưu khóa mới.");
            input.focus();
        } else {
            input.value = "";
            retry = null;
            testButton.textContent = actionLabel();
            showStored();
            editButton.focus();
        }
    }
    editButton.addEventListener("click", toggleEditor);
    $("stepKey").addEventListener("keydown", e => {
        if (e.key !== "Escape" || e.isComposing || checking || !hasKey || editor.hidden) return;
        e.preventDefault();
        toggleEditor();
    });
    input.addEventListener("input", () => {
        retry = null;
        testButton.textContent = actionLabel();
        input.ariaInvalid = "false";
        markDone("key", false);
        setStatus(keyStatus, "", "");
    });

    async function testKey() {
        if (checking || testButton.disabled) return;
        const key = input.value.trim();
        if (!key) {
            input.ariaInvalid = "true";
            setStatus(keyStatus, "err", hasKey ? "Chưa dán khóa mới. Khóa đã lưu vẫn được giữ nguyên." : "Chưa dán khóa. Hãy sao chép khóa từ Google AI Studio.");
            input.focus();
            return;
        }
        const started = revision;
        checking = true;
        input.readOnly = true;
        input.ariaInvalid = "false";
        testButton.ariaBusy = "true";
        testButton.ariaDisabled = editButton.ariaDisabled = "true";
        try {
            let result = retry?.key === key ? retry : null;
            retry = null;
            if (!result) {
                testButton.textContent = "Đang kiểm tra…";
                setStatus(keyStatus, "", "Đang kiểm tra khóa với Google…");
                result = await send({ action: "testKey", key });
                if (started !== revision || input.value.trim() !== key) return;
                if (!result?.ok) {
                    markDone("key", false);
                    if (result?.errorType === "auth") input.ariaInvalid = "true";
                    setStatus(keyStatus, "err", keyProblem(result) + (hasKey ? " Khóa đã lưu vẫn được giữ nguyên." : ""));
                    return;
                }
            }
            testButton.textContent = "Đang lưu…";
            setStatus(keyStatus, "", "Đang lưu vào Chrome…");
            saving = true;
            try {
                await chrome.storage.sync.set({ geminiApiKey: key });
            } catch {
                if (started !== revision) return;
                retry = { key, model: result.model };
                markDone("key", false);
                setStatus(keyStatus, "err", "Khóa hoạt động nhưng Chrome chưa lưu được. Chọn Thử lưu lại để lưu mà không gọi lại Gemini.");
                return;
            }
            if (started !== revision) return;
            hasKey = true;
            void window.CST_GEMINI_CHECK?.remember(key, "auto", true);
            input.value = "";
            setEditor(false);
            setStatus(keyStatus, "ok", "Đã lưu khóa. Gemini hoạt động" + (result.model ? " với " + result.model : "") + ".");
        } finally {
            checking = saving = false;
            input.readOnly = false;
            testButton.textContent = actionLabel();
            testButton.ariaBusy = "false";
            testButton.ariaDisabled = editButton.ariaDisabled = "false";
        }
    }

    let voiceRequest = 0, retryingVoice = false;
    async function checkVoice(manual = false) {
        if (retryingVoice) return;
        retryingVoice = manual;
        const request = ++voiceRequest;
        const st = $("voiceStatus"), btn = $("btnVoice");
        btn.ariaBusy = "true";
        btn.ariaDisabled = String(manual);
        setStatus(st, "", "Đang kiểm tra giọng đọc…");
        const r = await send({ action: "localTtsStatus", playback: true });
        if (request !== voiceRequest) return;
        retryingVoice = false;
        btn.ariaBusy = btn.ariaDisabled = "false";
        markDone("voice", !!r?.running);
        $("voiceHelp").hidden = !!r?.running;
        if (r?.running) {
            setStatus(st, "ok", "VieNeu đã sẵn sàng. Bật Lồng tiếng Việt trên video để nghe.");
            return;
        }
        const local = window.CST_COST?.LOCAL_TTS;
        if (local?.startHint) $("voiceCmd").textContent = local.startHint();
        if (!r) setStatus(st, "err", "Rót Lời không phản hồi. Hãy tải lại tiện ích ở chrome://extensions rồi kiểm tra lại.");
        else if (r.errorType === "local_error") setStatus(st, "err", "Phiên bản giọng chưa tương thích. Hãy khởi động lại VieNeu rồi kiểm tra lại.");
        else setStatus(st, "", "Chưa kết nối được với VieNeu. Bạn vẫn có thể xem phụ đề.");
    }

    testButton.addEventListener("click", testKey);
    input.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.isComposing && !e.repeat) testKey();
    });
    $("btnVoice").addEventListener("click", () => checkVoice(true));
    // A late check may not replace an update from Settings or another device.
    chrome.storage.onChanged?.addListener((changes, area) => {
        if (area !== "sync") return;
        if (retry && changes.geminiModel) {
            retry = null;
            testButton.textContent = actionLabel();
            setStatus(keyStatus, "", "Mô hình dịch đã thay đổi. Kiểm tra lại khóa trước khi lưu.");
        }
        if (!changes.geminiApiKey) return;
        const next = changes.geminiApiKey.newValue;
        if (saving && next === input.value.trim()) return;
        revision++;
        retry = null;
        hasKey = !!next;
        if (input.value || checking) {
            setEditor(true);
            testButton.textContent = actionLabel();
            setStatus(keyStatus, "", "Khóa đã thay đổi ở nơi khác. Kiểm tra lại nếu bạn muốn lưu khóa đang nhập.");
        } else {
            showStored();
        }
    });
    try {
        chrome.storage.sync.get({ geminiApiKey: "" }, c => {
            if (revision || chrome.runtime.lastError || !c?.geminiApiKey) return;
            hasKey = true;
            if (!checking && !input.value && document.activeElement !== input) showStored();
            else setEditor(true);
        });
    } catch (e) { /* The sample and manual setup remain available. */ }
    checkVoice();
})();
