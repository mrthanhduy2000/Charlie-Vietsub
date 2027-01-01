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
        if (!r) return "Không liên lạc được với Charlie. Hãy tải lại tiện ích ở chrome://extensions rồi thử lại.";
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
    let keyEdited = false, hasKey = false, checking = false;

    function showSaved(message = "Đã lưu khóa Gemini.") {
        input.placeholder = "Dán khóa mới nếu muốn thay";
        markDone("key", true);
        setStatus(keyStatus, "ok", message);
    }

    input.addEventListener("input", () => {
        keyEdited = true;
        input.ariaInvalid = "false";
        if (!input.value && hasKey) return showSaved();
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
        keyEdited = true;
        checking = true;
        // Retain keyboard focus while a slow validation runs; suppress duplicate requests.
        input.readOnly = true;
        input.ariaInvalid = "false";
        const idleLabel = testButton.textContent;
        testButton.textContent = "Đang kiểm tra…";
        testButton.ariaBusy = "true";
        testButton.ariaDisabled = "true";
        setStatus(keyStatus, "", "Đang kiểm tra khóa với Google…");
        try {
            const r = await send({ action: "testKey", key });
            if (!r?.ok) {
                markDone("key", false);
                if (r?.errorType === "auth") input.ariaInvalid = "true";
                setStatus(keyStatus, "err", keyProblem(r) + (hasKey ? " Khóa đã lưu vẫn được giữ nguyên." : ""));
                return;
            }
            testButton.textContent = "Đang lưu…";
            await chrome.storage.sync.set({ geminiApiKey: key });
            hasKey = true;
            input.value = "";
            showSaved("Đã lưu khóa. Gemini hoạt động" + (r.model ? " với " + r.model : "") + ".");
        } catch {
            markDone("key", false);
            setStatus(keyStatus, "err", "Khóa hoạt động nhưng Chrome chưa lưu được. Hãy thử lưu lại.");
        } finally {
            checking = false;
            input.readOnly = false;
            testButton.textContent = idleLabel;
            testButton.ariaBusy = "false";
            testButton.ariaDisabled = "false";
        }
    }

    let voiceRequest = 0;
    async function checkVoice() {
        const request = ++voiceRequest;
        const st = $("voiceStatus"), btn = $("btnVoice");
        btn.ariaBusy = "true";
        setStatus(st, "", "Đang kiểm tra giọng đọc…");
        const r = await send({ action: "localTtsStatus" });
        if (request !== voiceRequest) return;
        btn.ariaBusy = "false";
        markDone("voice", !!r?.running);
        $("voiceHelp").hidden = !!r?.running;
        if (r?.running) {
            setStatus(st, "ok", "VieNeu đã sẵn sàng. Bật Lồng tiếng Việt trên video để nghe.");
            return;
        }
        const local = window.CST_COST?.LOCAL_TTS;
        if (local?.startHint) $("voiceCmd").textContent = local.startHint();
        if (!r) setStatus(st, "err", "Charlie không phản hồi. Hãy tải lại tiện ích ở chrome://extensions rồi kiểm tra lại.");
        else if (r.errorType === "local_error") setStatus(st, "err", "Phiên bản giọng chưa tương thích. Hãy khởi động lại VieNeu rồi kiểm tra lại.");
        else setStatus(st, "", "Chưa kết nối được với VieNeu. Bạn vẫn có thể xem phụ đề.");
    }

    testButton.addEventListener("click", testKey);
    input.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.isComposing && !e.repeat) testKey();
    });
    $("btnVoice").addEventListener("click", checkVoice);
    // Never echo a stored credential or overwrite an edit while storage is loading.
    try {
        chrome.storage.sync.get({ geminiApiKey: "" }, c => {
            if (c?.geminiApiKey) {
                hasKey = true;
                if (!keyEdited && !input.value) showSaved();
            }
        });
    } catch (e) { /* The sample and manual setup remain available. */ }
    checkVoice();
})();
