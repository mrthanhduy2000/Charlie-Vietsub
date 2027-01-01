document.addEventListener("DOMContentLoaded", async () => {
    // Chrome chưa nạp lại tiện ích sau khi cập nhật file: báo rõ + nút nạp lại
    if (window.CST_VERSION_CHECK) window.CST_VERSION_CHECK.watch(document, chrome, ".header-badge", ".content-area");

    // ========================================================
    // 1. CHUYỂN TAB ĐIỀU HƯỚNG
    // ========================================================
    const navTabs = document.querySelectorAll(".nav-tab");
    const tabPanels = document.querySelectorAll(".tab-panel");
    // Only static setting names enter the index. Never read form values or history text.
    const panelLabels = {
        "tab-subtitle": "Phụ đề", "tab-dubbing": "Lồng tiếng", "tab-gemini": "Dịch & AI",
        "tab-data": "Chi phí & dữ liệu", "tab-history": "Lịch sử phiên bản"
    };
    const foldText = text => String(text || "").toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").trim();
    const finderLabels = { ...panelLabels, theme: "Giao diện" };
    const finderSelectors = {
        themeLight: "[data-theme-set=\"light\"]",
        themeDark: "[data-theme-set=\"dark\"]",
        themeAuto: "[data-theme-set=\"auto\"]",
        positionTop: "[data-pos=\"top\"]",
        positionBottom: "[data-pos=\"bottom\"]",
        colorffffff: "[data-color=\"#ffffff\"]",
        colorffeb3b: "[data-color=\"#ffeb3b\"]",
        color00e5ff: "[data-color=\"#00e5ff\"]",
        color69f0ae: "[data-color=\"#69f0ae\"]",
        colorff9800: "[data-color=\"#ff9800\"]",
        color000000: "[data-color=\"#000000\"]"
    };
    const searchTerm = value => foldText(value).replace(/[^a-z0-9]+/g, " ").trim();
    const destinations = [
        ["tab-subtitle", "zoomPreview", "Phóng to phụ đề mẫu", "xem trước toàn màn hình xem thử mở rộng"],
        ["tab-subtitle", "studioSample", "Câu mẫu", "nội dung mẫu đoạn mẫu lời xem trước câu ngắn câu dài nhiều dấu"],
        ["tab-subtitle", "studioScale", "Tỷ lệ xem trước", "thu phóng kích thước khung zoom tỉ lệ mẫu thử kiểu chữ như trình phát"],
        ["tab-subtitle", "sceneLake", "Hồ nước", "nền xem trước phong cảnh mẫu"],
        ["tab-subtitle", "sceneLight", "Bài giảng", "cảnh sáng nền sáng xem trước"],
        ["tab-subtitle", "sceneDark", "Cảnh tối", "nền tối xem trước"],
        ["tab-subtitle", "sceneDetail", "Cảnh nhiều chi tiết", "nền phức tạp xem trước"],
        ["tab-subtitle", "subModeSingle", "Chỉ bản dịch", "một dòng đơn ngữ tiếng Việt"],
        ["tab-subtitle", "subModeDual", "Song ngữ", "hai dòng tiếng Anh bản gốc bilingual"],
        ["tab-subtitle", "flipLines", "Đổi thứ tự hai dòng", "đổi thứ tự đảo dòng tiếng Anh ở trên tiếng Việt ở trên bản gốc trước song ngữ"],
        ["tab-subtitle", "styleCinema", "Điện ảnh", "kiểu có sẵn phim cinema trắng có viền"],
        ["tab-subtitle", "styleFocus", "Dễ đọc", "kiểu có sẵn rõ chữ tương phản cao"],
        ["tab-subtitle", "styleWarm", "Vàng ấm", "kiểu có sẵn dịu mắt chữ vàng nhạt"],
        ["tab-subtitle", "saveLook", "Lưu kiểu riêng", "kiểu cá nhân lưu mẫu yêu thích"],
        ["tab-subtitle", "useLook", "Dùng kiểu riêng", "khôi phục áp dụng mẫu cá nhân đã lưu"],
        ["tab-subtitle", "undoStyle", "Hoàn tác", "quay lại undo kiểu trước đó"],
        ["tab-subtitle", "resetDefaultBtn", "Đặt lại kiểu phụ đề", "khôi phục mặc định reset"],
        ["tab-subtitle", "subFontSize", "Cỡ chữ", "kích thước chữ to nhỏ phóng to font size"],
        ["tab-subtitle", "subFontFamily", "Phông chữ", "font kiểu chữ họ phông"],
        ["tab-subtitle", "subFontColorPicker", "Màu chữ", "màu sắc chữ chính tùy chỉnh color"],
        ["tab-subtitle", "subFontWeight", "Độ đậm chữ", "in đậm độ dày nét chữ đậm nhạt weight bold"],
        ["tab-subtitle", "subLineHeight", "Giãn dòng", "khoảng cách dòng chiều cao dòng dãn hàng line height"],
        ["tab-subtitle", "subStrokeStyle", "Viền chữ và bóng", "đổ bóng nét viền kiểu viền stroke outline"],
        ["tab-subtitle", "subStrokeColor", "Màu viền", "màu đường viền chữ bóng"],
        ["tab-subtitle", "subOrigScale", "Cỡ chữ dòng phụ", "kích thước dòng gốc song ngữ tỷ lệ"],
        ["tab-subtitle", "subOrigColor", "Màu chữ dòng phụ", "màu dòng gốc song ngữ"],
        ["tab-subtitle", "positionTop", "Vị trí phía trên", "trên cùng lề trên phía trên"],
        ["tab-subtitle", "positionBottom", "Vị trí phía dưới", "dưới cùng lề dưới phía dưới"],
        ["tab-subtitle", "subOffset", "Khoảng cách đến mép", "lề độ lệch khoảng cách trên dưới dịch chuyển vị trí offset"],
        ["tab-subtitle", "subBgColor", "Màu nền", "phông nền màu hộp nền phụ đề"],
        ["tab-subtitle", "subBgOpacity", "Độ đậm của nền", "độ mờ nền trong suốt opacity"],
        ["tab-subtitle", "subBorderRadius", "Bo góc", "độ bo tròn góc nền bán kính radius"],
        ["tab-subtitle", "subPinBottom", "Ghim phụ đề", "ghim dưới cố định vị trí đáy"],
        ["theme", "themeLight", "Giao diện sáng", "chủ đề màu ban ngày light mode"],
        ["theme", "themeDark", "Giao diện tối", "chủ đề màu ban đêm dark mode"],
        ["theme", "themeAuto", "Giao diện theo máy", "chủ đề tự động sáng tối hệ thống"],
        ["tab-subtitle", "colorffffff", "Màu trắng", "màu chữ có sẵn"],
        ["tab-subtitle", "colorffeb3b", "Màu vàng tươi", "màu chữ có sẵn"],
        ["tab-subtitle", "color00e5ff", "Màu xanh ngọc", "màu chữ có sẵn"],
        ["tab-subtitle", "color69f0ae", "Màu xanh lá", "màu chữ có sẵn"],
        ["tab-subtitle", "colorff9800", "Màu cam", "màu chữ có sẵn"],
        ["tab-subtitle", "color000000", "Màu đen", "màu chữ có sẵn"],
        ["tab-dubbing", "dubLocalVoice", "Giọng đọc", "VieNeu Kim Thanh chính chọn giọng miền Nam Bắc Trung thuyết minh"],
        ["tab-dubbing", "testVoice", "Nghe thử giọng", "kiểm tra âm thanh phát thử tiếng nói"],
        ["tab-dubbing", "autoDub", "Tự động lồng tiếng", "bật tắt dịch giọng đọc tiếng Việt"],
        ["tab-dubbing", "dubMaxRate", "Tốc độ đọc", "nhanh chậm nhịp tốc độ giọng giới hạn"],
        ["tab-dubbing", "dubSpeakers", "Nhiều người nói", "hội thoại phân vai theo người một giọng"],
        ["tab-dubbing", "dubLocalVoice2", "Giọng thứ hai", "giọng phụ nhiều người thứ 2"],
        ["tab-dubbing", "dubSpeakerAi", "Nhận diện người nói", "Gemini AI ai đang nói nhiều người phân biệt"],
        ["tab-dubbing", "dubVolume", "Âm lượng lồng tiếng", "to nhỏ tiếng Việt volume"],
        ["tab-dubbing", "dubDuck", "Âm lượng tiếng gốc", "nhạc nền tiếng gốc nhỏ ducking"],
        ["tab-dubbing", "dubPrepareWait", "Chờ giọng đọc", "phát video đợi chuẩn bị"],
        ["tab-dubbing", "dubSystemFallback", "Giọng dự phòng", "trình duyệt hệ thống thay thế"],
        ["tab-gemini", "optUseAi", "Dịch bằng Gemini", "bật tắt Google Dịch AI"],
        ["tab-gemini", "geminiApiKeyInput", "Khóa API Gemini", "key kết nối Google AI Studio api key nhập khóa"],
        ["tab-gemini", "testAiKeyBtn", "Kiểm tra khóa", "kiểm tra key thử kết nối Gemini"],
        ["tab-gemini", "geminiModelSelect", "Mô hình dịch", "model Gemini tự động AI"],
        ["tab-gemini", "customModelInput", "Tên mô hình riêng", "nhập model khác tùy chỉnh"],
        ["tab-gemini", "costMode", "Chế độ dịch", "tiết kiệm cân bằng cao cấp"],
        ["tab-gemini", "geminiStrongModel", "Mô hình cho câu khó", "nâng cao model mạnh cao cấp"],
        ["tab-gemini", "autoTranslate", "Tự động dịch", "bật tắt khi mở video"],
        ["tab-gemini", "skipSameLang", "Dùng phụ đề có sẵn", "tiếng Việt bỏ qua dịch lại"],
        ["tab-gemini", "shortcutList", "Phím tắt", "bàn phím shortcut tổ hợp tùy chỉnh"],
        ["tab-gemini", "glossaryEnabled", "Bảo vệ thuật ngữ", "bật tắt từ điển"],
        ["tab-gemini", "glossaryFilter", "Nhóm thuật ngữ", "từ điển nhóm ngành lọc lĩnh vực y khoa tài chính"],
        ["tab-gemini", "glossarySelectAll", "Chọn tất cả nhóm ngành", "thuật ngữ kết quả"],
        ["tab-gemini", "glossarySelectNone", "Bỏ chọn tất cả nhóm ngành", "thuật ngữ kết quả"],
        ["tab-gemini", "userKeep", "Từ giữ nguyên", "tên riêng ngoại lệ thuật ngữ"],
        ["tab-gemini", "userNormalize", "Quy tắc dịch riêng", "thuật ngữ thay thế chuẩn hóa"],
        ["tab-data", "costRefresh", "Chi phí Gemini", "thống kê hôm nay tiền ước tính làm mới cập nhật"],
        ["tab-data", "tokenDetails", "Lịch sử token", "token vào ra mô hình chi tiết theo ngày bảng giá"],
        ["tab-data", "topVideos", "Video có chi phí cao nhất", "video tốn tiền nhất xếp hạng"],
        ["tab-data", "budgetDailyUsd", "Ngân sách ngày", "mỗi ngày giới hạn chi tiêu USD"],
        ["tab-data", "budgetVideoUsd", "Ngân sách video", "mỗi video giới hạn chi tiêu USD"],
        ["tab-data", "budgetStrict", "Dừng khi hết ngân sách", "giới hạn nghiêm ngặt khóa Gemini"],
        ["tab-data", "costUsdVnd", "Tỷ giá", "tỉ giá quy đổi tiền Việt đồng USD VND"],
        ["tab-data", "costExtraPct", "Thuế và phí thẻ", "thuế phí ngân hàng tỷ giá"],
        ["tab-data", "costReset", "Đặt lại bộ đếm", "xóa thống kê chi phí hôm nay"],
        ["tab-data", "cacheRefresh", "Bộ nhớ đệm", "làm mới dung lượng bản dịch giọng cache"],
        ["tab-data", "clearTrCache", "Xóa bản dịch", "bộ nhớ đệm cache"],
        ["tab-data", "clearAudioCache", "Xóa giọng đọc", "bộ nhớ đệm âm thanh audio cache"],
        ["tab-data", "clearReviewedVideos", "Xóa video đã rà soát", "bộ nhớ đệm bản lưu cache"],
        ["tab-data", "clearAllCache", "Xóa hết bộ nhớ đệm", "xóa tất cả cache"],
        ["tab-data", "backupIncludeKey", "Kèm khóa API Gemini", "bản sao lưu bao gồm key"],
        ["tab-data", "backupExport", "Sao lưu cài đặt", "xuất tệp tải về dữ liệu backup"],
        ["tab-data", "backupImport", "Khôi phục cài đặt", "nhập tệp sao lưu dữ liệu restore"],
        ["tab-history", "historyFilter", "Lịch sử phiên bản", "giới thiệu tìm kiếm cập nhật thay đổi changelog"]
    ].map(([panel, target, name, words]) => ({
        panel, target, name,
        title: searchTerm(name),
        keywords: searchTerm(words),
        section: searchTerm(finderLabels[panel])
    }));
    function searchSettings(value) {
        const query = searchTerm(value);
        if (!query) return destinations;
        const words = query.split(" ");
        const score = entry => {
            if (entry.title === query) return 0;
            if (entry.title.startsWith(query)) return 1;
            if (entry.title.includes(query)) return 2;
            if (words.every(word => entry.title.includes(word))) return 3;
            if (entry.keywords.includes(query)) return 4;
            if (words.every(word => entry.title.includes(word) || entry.keywords.includes(word))) return 5;
            return words.every(word => entry.title.includes(word) || entry.keywords.includes(word) || entry.section.includes(word)) ? 6 : -1;
        };
        return destinations.map(entry => ({ entry, rank: score(entry) }))
            .filter(hit => hit.rank >= 0).sort((a, b) => a.rank - b.rank).map(hit => hit.entry);
    }
    const panelTitle = document.getElementById("panelTitle");
    let onPanelShown = () => {};
    const tabList = document.querySelector(".nav-tabs");
    const wideNav = window.matchMedia?.("(min-width: 801px)");
    const setOrientation = () => {
        if (wideNav?.matches) tabList?.setAttribute("aria-orientation", "vertical");
        else tabList?.setAttribute("aria-orientation", "horizontal");
    };
    setOrientation();
    wideNav?.addEventListener?.("change", setOrientation);
    let lastMainTab = [...navTabs].find(t => t.classList.contains("active")) || navTabs[0];

    // WAI-ARIA tabs: the active tab is the only one in the Tab order, arrow keys / Home / End move between tabs.
    // Shown by panel id, so the About link (outside the tab row) can open the same panel.
    const selectPanel = (panelId, focusTab) => {
        // History is a separate button. Keep the last main tab reachable on Shift+Tab.
        lastMainTab = [...navTabs].find(t => t.dataset.tab === panelId) || lastMainTab;
        navTabs.forEach(t => {
            const on = t.dataset.tab === panelId;
            t.classList.toggle("active", on);
            t.setAttribute("aria-selected", on ? "true" : "false");
            t.tabIndex = t === lastMainTab ? 0 : -1;
            if (on && focusTab) t.focus();
        });
        document.querySelectorAll(".nav-about").forEach(a => a.classList.toggle("active", a.dataset.tab === panelId));
        tabPanels.forEach(p => p.classList.toggle("active", p.id === panelId));
        document.getElementById("navtab-tab-history")?.setAttribute("aria-pressed", String(panelId === "tab-history"));
        if (panelTitle) panelTitle.textContent = panelLabels[panelId];
        onPanelShown(panelId);
        if (focusTab && !wideNav?.matches) return;
        if (!focusTab && wideNav && !wideNav.matches) panelTitle?.focus({ preventScroll: true });
        panelTitle?.scrollIntoView?.({ block: "start" });
    };
    navTabs.forEach((tab, i) => {
        tab.addEventListener("click", () => selectPanel(tab.dataset.tab, false));
        tab.addEventListener("keydown", e => {
            const last = navTabs.length - 1;
            const next = i === last ? 0 : i + 1, previous = i === 0 ? last : i - 1;
            const to = { ArrowRight: next, ArrowLeft: previous, ArrowDown: next, ArrowUp: previous, Home: 0, End: last }[e.key];
            if (to === undefined) return;
            e.preventDefault();
            selectPanel(navTabs[to].dataset.tab, true);
        });
    });
    document.querySelectorAll(".nav-about").forEach(link => {
        link.addEventListener("click", () => selectPanel(link.dataset.tab, false));
    });

    // ========================================================
    // Resolve only named panels. The shortcuts target waits for the controls below.
    const requestedTab = window.location?.hash?.slice(1);
    if (Object.hasOwn(panelLabels, requestedTab)) selectPanel(requestedTab, true);

    // 2. KIỂU PHỤ ĐỀ (dùng chung subtitle-style.js với trang video)
    // ========================================================
    const S = window.CST_STYLE;
    const SEG = window.CST_VI_SEG;
    const defaultSubStyle = { ...S.DEFAULT_STYLE };

    const $ = id => document.getElementById(id);
    const statusEl = $("saveStatus");
    const subModeSingle = $("subModeSingle");
    const subModeDual = $("subModeDual");
    const previewBox = $("previewBox");
    const previewOrigLine = $("previewOrigLine");
    const previewViLine = $("previewViLine");

    const subPosition = $("subPosition");
    // Position picker: two visual buttons drive the same select that the saved settings use
    const posPicks = document.querySelectorAll(".pos-pick-btn");
    const syncPosPick = () => posPicks.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pos === subPosition.value)));
    posPicks.forEach(b => b.addEventListener("click", () => {
        subPosition.value = b.dataset.pos;
        subPosition.dispatchEvent(new Event("change"));
        syncPosPick();
    }));
    subPosition.addEventListener("change", syncPosPick);
    const subOffset = $("subOffset");
    const subOffsetVal = $("subOffsetVal");
    const subPinBottom = $("subPinBottom");

    const subFontFamily = $("subFontFamily");
    const fontStatus = $("fontStatus");
    const subFontSize = $("subFontSize");
    const subFontWeight = $("subFontWeight");
    const subLineHeight = $("subLineHeight");
    const subStrokeStyle = $("subStrokeStyle");
    const subStrokeColor = $("subStrokeColor");
    const subFontColorPicker = $("subFontColorPicker");
    const fontColorPalette = $("fontColorPalette");
    const fontColorCustom = $("fontColorCustom");
    const subOrigScale = $("subOrigScale");
    const subOrigColor = $("subOrigColor");

    const subBgColor = $("subBgColor");
    const subBgOpacity = $("subBgOpacity");
    const subBgOpacityVal = $("subBgOpacityVal");
    const subBorderRadius = $("subBorderRadius");

    const resetDefaultBtn = $("resetDefaultBtn");

    // Dựng danh sách phông & kiểu viền từ nguồn dùng chung
    if (subFontFamily) {
        const groupsDef = [
            ["Phông web tối ưu tiếng Việt (tự tải)", f => !!f.web && f.kind === "sans"],
            ["Phông có sẵn trên máy", f => !f.web],
            ["Có chân / đơn cách (tự tải)", f => !!f.web && f.kind !== "sans"]
        ];
        for (const [label, test] of groupsDef) {
            const og = document.createElement("optgroup");
            og.label = label;
            for (const f of S.FONTS.filter(test)) {
                const o = document.createElement("option");
                o.value = f.id;
                o.textContent = f.family || "Hệ thống";
                o.title = f.label;
                if (!f.web) o.style.fontFamily = S.fontStack(f.id);
                if (f.local && !S.isLocalFontAvailable(document, f.family)) {
                    o.title += " (máy này không có)";
                }
                og.appendChild(o);
            }
            if (og.children.length) subFontFamily.appendChild(og);
        }
    }
    if (subStrokeStyle) {
        for (const k of S.STROKES) {
            const o = document.createElement("option");
            o.value = k.id;
            o.textContent = k.label.split(" (")[0];
            o.title = k.label;
            subStrokeStyle.appendChild(o);
        }
    }

    // Load saved styles (tự chuyển giá trị cũ như "Helvetica Neue" sang mã phông mới)
    let currentStyle = { ...defaultSubStyle };
    let originalFirst = false;
    try {
        const res = await chrome.storage.sync.get(["subStyle", "dualMode", "originalFirst"]);
        currentStyle = S.normalizeStyle(res.subStyle);
        originalFirst = !!res.originalFirst;
        if (res.dualMode !== undefined) {
            currentStyle.mode = res.dualMode ? "dual" : "single";
        }
    } catch (e) {
        console.warn("Chưa đọc được cài đặt kiểu phụ đề:", e);
    }


    const PREVIEW_VI = "Làn sương mỏng vẫn phủ trên mặt hồ.";

    function setLines(el, lines) {
        el.replaceChildren();
        lines.forEach((l, i) => {
            if (i) el.appendChild(document.createElement("br"));
            el.appendChild(document.createTextNode(l));
        });
    }

    // A preset only touches appearance. Keep fonts, size, position and both language choices.
    const presetBase = { fontColor: "#ffffff", strokeColor: "#000000", bgColor: "#000000" };
    const looks = [
        [$("styleCinema"), { ...presetBase, fontWeight: "500", strokeStyle: "thin", bgOpacity: 0 }],
        [$("styleFocus"), { ...presetBase, fontWeight: "700", strokeStyle: "none", bgOpacity: 90 }],
        [$("styleWarm"), { ...presetBase, fontColor: "#ffe39a", fontWeight: "600", strokeStyle: "shadow", bgColor: "#0f172a", bgOpacity: 80 }]
    ];
    const notice = $("styleNotice");
    const activeLook = (style, attributes) => Object.entries(attributes).every(([key, value]) => value === style[key]);
    function reflectStyle(style) {
        for (const [button, patch] of looks) {
            button.setAttribute("aria-pressed", String(activeLook(style, patch)));
        }
        $("smallerSize").disabled = style.fontSize <= 50;
        $("largerSize").disabled = style.fontSize >= 300;
        updateRange(subBgOpacity);
        updateRange(subOffset);
        $("orderLabel").textContent = originalFirst ? "Tiếng Anh ở trên" : "Tiếng Việt ở trên";
        $("flipLines").setAttribute("aria-label", $("orderLabel").textContent + ". Đổi thứ tự hai dòng");
        $("bgSample").style.backgroundColor = style.bgColor;
        $("zoomSize").value = String(style.fontSize);
        $("zoomSizeLabel").textContent = style.fontSize + "%";
        $("zoomBg").value = String(style.bgOpacity);
        $("zoomBgLabel").textContent = style.bgOpacity + "%";
        $("zoomInk").value = style.fontColor;
        $("zoomDual").setAttribute("aria-pressed", String(style.mode === "dual"));
        updateRange($("zoomSize"));
        updateRange($("zoomBg"));
    }
    function updateRange(slider) {
        if (!slider) return;
        const min = Number(slider.min || 0), max = Number(slider.max || 100);
        const percent = (Number(slider.value) - min) * 100 / (max - min);
        slider.style.setProperty?.("--fill", Math.max(0, Math.min(100, percent)) + "%");
        slider.setAttribute("aria-valuetext", slider.value + "%");
    }
    const undoStyle = $("undoStyle"), undoZoom = $("zoomUndo");
    let previousStyle = null, undoTarget = null, gesture = null;
    function clearStyleUndo() {
        previousStyle = null;
        gesture = null;
        notice.textContent = "";
        undoStyle.hidden = true;
        undoZoom.disabled = true;
    }
    // Capture only fields this gesture changed. Repeated clicks and preview-only
    // changes do not count as edits. A drag is one gesture until change/blur.
    function changeStyle(patch, target, continuous = false) {
        const keys = Object.keys(patch).filter(key => patch[key] !== currentStyle[key]);
        if (!keys.length) return false;
        if (!continuous || gesture !== target) {
            previousStyle = Object.fromEntries(keys.map(key => [key, currentStyle[key]]));
            undoTarget = target;
            notice.textContent = "";
        }
        Object.assign(currentStyle, patch);
        gesture = continuous ? target : null;
        if (activeLook(currentStyle, previousStyle)) clearStyleUndo();
        undoStyle.hidden = !previousStyle;
        undoZoom.disabled = !previousStyle;
        return true;
    }
    function undo() {
        if (!previousStyle) return;
        Object.assign(currentStyle, previousStyle);
        clearStyleUndo();
        populateStyleInputs();
        if (cinema.open) $("zoomSize").focus();
        else (cinema.contains?.(undoTarget) ? $("zoomPreview") : undoTarget)?.focus();
        scheduleSave();
    }
    undoStyle.addEventListener("click", undo);
    undoZoom.addEventListener("click", undo);
    function applyLook(target, patch, label) {
        if (!changeStyle(patch, target)) return;
        notice.textContent = label;
        populateStyleInputs();
        scheduleSave();
    }
    function stepSize(step) {
        const next = Math.max(50, Math.min(300, Number(currentStyle.fontSize) + step));
        if (!changeStyle({ fontSize: next }, $(step > 0 ? "largerSize" : "smallerSize"))) return;
        selectNumber(subFontSize, next, "%");
        updatePreview();
        scheduleSave();
    }
    $("smallerSize").addEventListener("click", () => stepSize(-10));
    $("largerSize").addEventListener("click", () => stepSize(10));
    for (const [button, patch] of looks) {
        button.addEventListener("click", () => applyLook(button, patch, button.getAttribute("aria-label")));
    }
    // Keep one private appearance on this device. Never serialize the form, the
    // language order, position, account fields or unknown settings from imports.
    const localKey = "cstPersonalAppearance";
    const lookKeys = ["fontFamily", "fontWeight", "fontSize", "fontColor", "strokeStyle",
        "strokeColor", "lineHeight", "bgColor", "bgOpacity", "borderRadius", "origScale", "origColor"];
    function appearanceFrom(style) {
        if (!style || !lookKeys.every(k => Object.hasOwn(style, k))) return null;
        const normalized = S.normalizeStyle(style);
        if (!["fontColor","origColor","strokeColor","bgColor"].every(k =>
            /^#[0-9a-f]{6}$/i.test(normalized[k]) || (k === "bgColor" && normalized[k] === "transparent"))) return null;
        if (!/^[1-9]00$/.test(normalized.fontWeight)) return null;
        return Object.fromEntries(lookKeys.map(k => [k, normalized[k]]));
    }
    const useLook = $("useLook"), saveLook = $("saveLook");
    function readLook() {
        try { return appearanceFrom(JSON.parse(localStorage.getItem(localKey))); } catch { return null; }
    }
    function showLook(look) {
        useLook.hidden = !look;
        saveLook.textContent = look ? "Cập nhật kiểu riêng" : "Lưu kiểu riêng";
    }
    showLook(readLook());
    window.addEventListener("storage", e => { if (e.key === localKey) showLook(readLook()); });
    saveLook.addEventListener("click", () => {
        const look = appearanceFrom(currentStyle);
        if (!look) { notice.textContent = "Hãy kiểm tra màu và độ đậm chữ trước khi lưu."; return; }
        try {
            const previous = readLook();
            if (previous && activeLook(currentStyle, previous)) { notice.textContent = "Kiểu này đã được lưu."; return; }
            if (previous && !confirm("Thay kiểu riêng trên máy này bằng kiểu hiện tại?")) return;
            localStorage.setItem(localKey, JSON.stringify(look));
            showLook(look);
            notice.textContent = "Đã lưu kiểu riêng trên máy này.";
        } catch { notice.textContent = "Chưa lưu được kiểu riêng. Hãy kiểm tra dung lượng rồi thử lại."; }
    });
    useLook.addEventListener("click", () => {
        const look = readLook();
        if (look) applyLook(useLook, look, "Kiểu riêng");
        else { showLook(null); notice.textContent = "Chưa có kiểu riêng trên máy này."; saveLook.focus(); }
    });

    const cinema = $("cinema"), stage = $("studioStage"), surface = $("previewSurface");
    const sceneChoices = [["sceneLake", "lake"], ["sceneLight", "light"], ["sceneDark", "dark"], ["sceneDetail", "detail"]];
    for (const [id, scene] of sceneChoices) {
        $(id).addEventListener("click", () => {
            $("previewContainer").dataset.scene = scene;
            for (const [other] of sceneChoices) $(other).setAttribute("aria-pressed", String(other === id));
        });
    }
    const samples = {
        lake: [PREVIEW_VI, "A veil of mist still hangs over the lake."],
        short: ["Trời vừa sáng.", "Daybreak."],
        long: ["Khi thay đổi góc nhìn, chúng ta có thể nhận ra những chi tiết trước đây mình từng bỏ lỡ.",
            "A change in perspective can reveal details that we may have missed before."],
        tones: ["Những vệt nắng cuối chiều nghiêng xuống bến thuyền.", "Late sunlight falls across the landing."]
    };
    const scaleMode = $("studioScale"), sampleChoice = $("studioSample");
    scaleMode.addEventListener("change", updatePreview);
    sampleChoice.addEventListener("change", updatePreview);
    $("zoomPreview").addEventListener("click", () => {
        if (cinema.open) return;
        $("cinemaStage").appendChild(surface);
        cinema.showModal();
        queuePreview();
    });
    $("closeCinema").addEventListener("click", () => cinema.close());
    cinema.addEventListener("close", () => {
        stage.appendChild(surface);
        queuePreview();
        $("zoomPreview").focus({ preventScroll: true });
    });
    for (const [id, key, parse, control] of [
        ["zoomSize", "fontSize", Number, subFontSize],
        ["zoomInk", "fontColor", String, subFontColorPicker],
        ["zoomBg", "bgOpacity", Number, subBgOpacity]
    ]) {
        const slider = $(id);
        slider.addEventListener("input", () => {
            if (!changeStyle({ [key]: parse(slider.value) }, slider, true)) return;
            if (control === subFontSize) selectNumber(control, currentStyle[key], "%");
            else control.value = slider.value;
            queuePreview();
            scheduleSave();
        });
        slider.addEventListener("change", () => { gesture = null; });
    }
    $("zoomDual").addEventListener("click", () => {
        changeStyle({ mode: currentStyle.mode === "dual" ? "single" : "dual" }, $("zoomDual"));
        updatePreview();
        scheduleSave();
    });
    $("flipLines").addEventListener("click", () => {
        originalFirst = !originalFirst;
        updatePreview();
        scheduleSave();
    });
    $("cinemaRetry").addEventListener("click", () => saveNow());
    function selectNumber(select, value, suffix) {
        if (String(select.value) === String(value)) return;
        if (![...select.options].some(o => Number(o.value) === Number(value))) {
            const option = select.querySelector("option[data-custom]") || document.createElement("option");
            option.dataset.custom = "1";
            option.value = String(value);
            option.textContent = String(value).replace(".", ",") + suffix;
            if (!option.parentElement) select.appendChild(option);
        }
        select.value = String(value);
    }

    let lastWrap = "";
    let previewFrame = 0;

    let fontCheckSeq = 0;
    function refreshFontStatus() {
        if (!fontStatus) return;
        const f = S.getFont(currentStyle.fontFamily);
        const seq = ++fontCheckSeq;
        subFontFamily.title = f.label;
        if (f.stack) {
            fontStatus.className = "field-hint ok";
            fontStatus.textContent = "Dùng phông hệ thống.";
            return;
        }
        fontStatus.className = "field-hint";
        fontStatus.textContent = f.web ? "Đang tải phông tiếng Việt…" : "Đang kiểm tra phông trên máy...";
        S.ensureFont(document, f.id, currentStyle.fontWeight).then(ok => {
            if (seq !== fontCheckSeq) return;
            lastWrap = "";
            if (ok) {
                fontStatus.className = "field-hint ok";
                fontStatus.textContent = f.web
                    ? `Đã tải phông ${f.family}.`
                    : `Máy đã có phông ${f.family}.`;
            } else {
                fontStatus.className = "field-hint warn";
                fontStatus.textContent = f.web
                    ? `Chưa tải được ${f.family}. Đang dùng phông dự phòng. Hãy kiểm tra mạng hoặc chọn phông trên máy.`
                    : `Máy thiếu ${f.family}. Đang dùng phông dự phòng. Bạn có thể chọn phông khác.`;
            }
            updatePreview();
        });
    }

    // Update Live Interactive Preview
    function updatePreview() {
        if (!previewBox) return;
        const s = S.normalizeStyle(currentStyle);

        reflectStyle(s);
        // 1. Mode (Single vs Dual)
        const dual = s.mode === "dual";
        subModeDual.classList.toggle("active", dual);
        subModeSingle.classList.toggle("active", !dual);
        subModeSingle.setAttribute("aria-pressed", String(!dual));
        subModeDual.setAttribute("aria-pressed", String(dual));
        previewOrigLine.style.display = dual ? "block" : "none";
        // the original line's own options matter in Song ngữ only
        const origOptions = document.getElementById("origOptions");
        if (origOptions) origOptions.classList.toggle("is-off", !dual);

        const legib = document.getElementById("legibilityHint");
        if (legib) {
            const issue = S.legibilityIssue(s);
            legib.hidden = !issue;
            legib.textContent = issue ? issue.message : "";
        }

        // 2. Position & Offset
        subOffsetVal.textContent = `${s.offset}%`;
        const container = previewBox.parentElement;
        const width = container?.clientWidth || 0;
        const margin = Math.round(Math.max(10, width * 0.035));
        if (s.position === "top") {
            previewBox.style.top = `calc(${s.offset}% + ${margin}px)`;
            previewBox.style.bottom = "auto";
        } else {
            previewBox.style.bottom = `calc(${s.offset}% + ${margin}px)`;
            previewBox.style.top = "auto";
        }

        // 3. Typography: dùng đúng hàm như trên trang video
        previewBox.style.fontFamily = S.fontStack(s.fontFamily);
        previewBox.style.fontWeight = s.fontWeight;
        // The video player has a safety floor. The editor must still distinguish small sizes.
        const referenceWidth = Math.max(800, width);
        const actual = scaleMode.value === "player";
        const fontPx = actual ? S.overlayFontPx(width, s.fontSize)
            : referenceWidth * 0.026 * S.sizeFactor(s.fontSize);
        previewBox.style.fontSize = fontPx.toFixed(1) + "px";
        previewBox.style.lineHeight = String(s.lineHeight);
        previewBox.style.textShadow = S.textShadow(s);
        const englishPrimary = dual && originalFirst;
        for (const [line, secondary] of [[previewViLine, englishPrimary], [previewOrigLine, !englishPrimary]]) {
            const appearance = S.lineAppearance(s, secondary);
            line.style.fontSize = `${appearance.scale.toFixed(2)}em`;
            line.style.color = secondary ? s.origColor : s.fontColor;
            line.style.fontWeight = String(secondary ? 400 : s.fontWeight);
        }
        previewViLine.style.lineHeight = String(s.lineHeight);
        previewOrigLine.style.order = originalFirst ? "0" : "2";

        // Ngắt dòng bằng chính thuật toán tiếng Việt của tiện ích; nếu khung xem
        // trước hẹp hơn dòng thì ngắt lại theo cú pháp (như trên YouTube), không
        // để trình duyệt tự xuống dòng tạo từ mồ côi.
        const [vi, en] = samples[sampleChoice.value] || samples.lake;
        const wrapKey = [vi, width, s.fontFamily, fontPx, s.fontWeight, englishPrimary, s.origScale].join("|");
        if (wrapKey !== lastWrap) {
            const appearance = S.lineAppearance(s, englishPrimary);
            const textPx = fontPx * appearance.scale;
            previewOrigLine.textContent = en;
            let lines = SEG ? SEG.breakLines(vi) : [vi];
            if (SEG && width) {
                const available = width * .9 - fontPx * 1.44;
                const ctx = updatePreview._ctx ||= document.createElement("canvas").getContext("2d");
                ctx.font = (englishPrimary ? 400 : s.fontWeight) + " " + textPx + "px " + S.fontStack(s.fontFamily);
                const ratio = Math.max(...lines.map(line => ctx.measureText(line).width / Math.max(1, available)));
                if (ratio > 1) {
                    const maxLineChars = Math.max(10, Math.floor(Math.max(...lines.map(line => line.length)) / ratio));
                    lines = SEG.breakLines(vi, { maxLineChars, maxLines: 4 });
                }
            }
            setLines(previewViLine, lines);
            lastWrap = wrapKey;
        }

        // 4. Background & Border
        previewBox.style.backgroundColor = S.backgroundColor(s);
        previewBox.style.borderRadius = `${s.borderRadius}px`;
        // Fit the sample as a whole even at the largest bilingual type setting.
        // This affects only the preview, never the viewer's chosen size on video.
        if (container?.clientWidth) {
            const usable = container.clientHeight * (1 - s.offset / 100) - margin - 8;
            const scale = Math.min(1, Math.max(1, usable) / Math.max(previewBox.offsetHeight, 1));
            const rendered = (Math.round(fontPx * 10) / 10).toLocaleString("vi-VN") + " px";
            const note = actual ? width + " px · " + rendered + (fontPx === S.MIN_FONT_PX ? " tối thiểu" : "") : "Mẫu " + rendered;
            $("scaleNote").textContent = note + (scale < .999 ? " · thu còn " + Math.round(scale * 100) + "%" : "");
            previewBox.style.transformOrigin = s.position === "top" ? "top center" : "bottom center";
            previewBox.style.transform = "translateX(-50%) scale(" + scale + ")";
        }
        subBgOpacityVal.textContent = `${s.bgOpacity}%`;
        markFontColor(s.fontColor);
    }

    // Populate inputs from currentStyle
    function populateStyleInputs() {
        const s = currentStyle;
        if (subPosition) subPosition.value = s.position;
        syncPosPick();
        if (subOffset) subOffset.value = s.offset;
        if (subPinBottom) subPinBottom.checked = !!s.pinBottom;
        if (subFontFamily) subFontFamily.value = s.fontFamily;
        selectNumber(subFontSize, s.fontSize, "%");
        if (subFontWeight) subFontWeight.value = s.fontWeight;
        if (subLineHeight) selectNumber(subLineHeight, s.lineHeight, "");
        if (subStrokeStyle) subStrokeStyle.value = s.strokeStyle;
        if (subStrokeColor) subStrokeColor.value = s.strokeColor;
        if (subFontColorPicker) subFontColorPicker.value = s.fontColor;
        if (subOrigScale) selectNumber(subOrigScale, s.origScale, "%");
        if (subOrigColor) subOrigColor.value = s.origColor;

        if (subBgColor) subBgColor.value = s.bgColor;
        if (subBgOpacity) subBgOpacity.value = s.bgOpacity;
        if (subBorderRadius) selectNumber(subBorderRadius, s.borderRadius, " px");

        markFontColor(s.fontColor);

        refreshFontStatus();
        updatePreview();
    }

    // Setup events for Subtitle Style Controls
    const bind = (el, evt, key, parse = v => v, after) => {
        if (!el) return;
        if (evt === "input") el.addEventListener("change", () => { gesture = null; });
        el.addEventListener(evt, () => {
            if (!changeStyle({ [key]: parse(el.value) }, el, evt === "input")) return;
            if (after) after();
            if (evt === "input") queuePreview();
            else updatePreview();
        });
    };

    if (subModeSingle && subModeDual) {
        subModeSingle.addEventListener("click", () => { if (changeStyle({ mode: "single" }, subModeSingle)) updatePreview(); });
        subModeDual.addEventListener("click", () => { if (changeStyle({ mode: "dual" }, subModeDual)) updatePreview(); });
    }

    bind(subPosition, "change", "position");
    bind(subOffset, "input", "offset", v => parseInt(v, 10));
    if (subPinBottom) subPinBottom.addEventListener("change", () => { if (changeStyle({ pinBottom: subPinBottom.checked }, subPinBottom)) updatePreview(); });
    bind(subFontFamily, "change", "fontFamily", v => v, refreshFontStatus);
    bind(subFontSize, "change", "fontSize", v => parseInt(v, 10));
    bind(subFontWeight, "change", "fontWeight", v => v, refreshFontStatus);
    bind(subLineHeight, "change", "lineHeight", v => parseFloat(v));
    bind(subStrokeStyle, "change", "strokeStyle");
    bind(subStrokeColor, "input", "strokeColor");
    bind(subOrigScale, "change", "origScale", v => parseInt(v, 10));
    bind(subOrigColor, "input", "origColor");
    bind(subBgColor, "change", "bgColor");
    bind(subBgOpacity, "input", "bgOpacity", v => parseInt(v, 10));
    bind(subBorderRadius, "change", "borderRadius", v => parseInt(v, 10));

    // The preset dot of this colour lights up; a colour of the viewer's own lights the wheel instead
    function markFontColor(color) {
        if (!fontColorPalette) return;
        const c = String(color || "").toLowerCase();
        let preset = false;
        let label = c.toUpperCase();
        fontColorPalette.querySelectorAll(".color-dot").forEach(d => {
            const on = d.dataset.color.toLowerCase() === c;
            d.classList.toggle("active", on);
            d.setAttribute("aria-pressed", String(on));
            if (on) label = d.getAttribute("aria-label");
            preset = preset || on;
        });
        $("selectedColor").textContent = label;
        // the wheel wears the viewer's own colour while it is the one in use
        if (fontColorCustom) {
            fontColorCustom.classList.toggle("active", !preset && !!c);
            fontColorCustom.style.background = !preset && c ? c : "";
            if (!preset && /^#[0-9a-f]{6}$/.test(c)) fontColorCustom.style.setProperty?.("--check", S.contrastRatio(c, "#ffffff") >= 4.5 ? "#ffffff" : "#111111");
        }
    }

    if (subFontColorPicker) {
        subFontColorPicker.addEventListener("change", () => { gesture = null; });
        subFontColorPicker.addEventListener("input", () => {
            if (!changeStyle({ fontColor: subFontColorPicker.value }, subFontColorPicker, true)) return;
            markFontColor(currentStyle.fontColor);
            updatePreview();
        });
    }

    if (fontColorPalette) {
        fontColorPalette.querySelectorAll(".color-dot").forEach(dot => {
            dot.addEventListener("click", () => {
                if (!changeStyle({ fontColor: dot.dataset.color }, dot)) return;
                markFontColor(currentStyle.fontColor);
                if (subFontColorPicker) subFontColorPicker.value = dot.dataset.color;
                updatePreview();
            });
        });
    }

    resetDefaultBtn.addEventListener("click", () => {
        if (activeLook(currentStyle, defaultSubStyle)) return;
        if (confirm("Khôi phục kiểu phụ đề mặc định?")) {
            applyLook(resetDefaultBtn, defaultSubStyle, "Đã đặt lại kiểu phụ đề.");
            undoStyle.focus();
        }
    });

    populateStyleInputs();
    function queuePreview() {
        if (previewFrame || !$("tab-subtitle").classList.contains("active")) return;
        if (!window.requestAnimationFrame) return updatePreview();
        previewFrame = window.requestAnimationFrame(() => {
            previewFrame = 0;
            updatePreview();
        });
    }
    window.addEventListener("resize", queuePreview);
    if (window.ResizeObserver) new ResizeObserver(queuePreview).observe($("previewContainer"));

    // ========================================================
    // 3. GEMINI AI & MODEL SETTINGS
    // ========================================================
    // HTML-escape anything that did not originate in this file (model ids, server replies, error text)
    const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const optUseAiBox = document.getElementById("optUseAi");
    const geminiKeyInput = document.getElementById("geminiApiKeyInput");
    const geminiModelSelect = document.getElementById("geminiModelSelect");
    const customModelRow = document.getElementById("customModelRow");
    const customModelInput = document.getElementById("customModelInput");
    const testAiKeyBtn = document.getElementById("testAiKeyBtn");
    const aiKeyStatus = document.getElementById("aiKeyStatus");

    const COST = window.CST_COST;
    const savedAi = await chrome.storage.sync.get({
        useAi: true,
        geminiApiKey: "",
        geminiModel: COST.DEFAULT_MODELS.cheap,
        geminiStrongModel: COST.DEFAULT_MODELS.strong,
        costMode: "balanced",
        autoTranslate: true,
        dubEnabled: true,
        perCueMode: false,
        skipSameLang: true,
        budgetDailyUsd: COST.BUDGET_DEFAULTS.daily,
        budgetVideoUsd: COST.BUDGET_DEFAULTS.video,
        budgetStrict: false,
        ...COST.MONEY_DEFAULTS
    });
    const autoTranslateBox = document.getElementById("autoTranslate");
    if (autoTranslateBox) autoTranslateBox.checked = savedAi.autoTranslate !== false;
    const autoDubBox = document.getElementById("autoDub");
    if (autoDubBox) autoDubBox.checked = savedAi.dubEnabled !== false;
    const skipSameLangBox = document.getElementById("skipSameLang");
    if (skipSameLangBox) skipSameLangBox.checked = savedAi.skipSameLang !== false;
    const perCueBox = document.getElementById("perCueMode");
    if (perCueBox) perCueBox.checked = !!savedAi.perCueMode;
    const budgetDailyInput = document.getElementById("budgetDailyUsd");
    const budgetVideoInput = document.getElementById("budgetVideoUsd");
    const budgetStrictBox = document.getElementById("budgetStrict");
    if (budgetStrictBox) budgetStrictBox.checked = savedAi.budgetStrict === true;

    // ---- Money display (VND / USD / both) and budgets ----
    // Budgets are stored in USD (what the service worker compares against). In the VND view the
    // budget fields show and take đồng, converted at the chosen rate; the stored USD is the state.
    const byId = id => document.getElementById(id);
    let moneyO = COST.moneyOpts(savedAi);
    const budgetUsd = { daily: Math.max(0, Number(savedAi.budgetDailyUsd) || 0), video: Math.max(0, Number(savedAi.budgetVideoUsd) || 0) };
    const rateInput = byId("costUsdVnd"), extraInput = byId("costExtraPct");
    if (rateInput) rateInput.value = moneyO.rate;
    if (extraInput) extraInput.value = moneyO.extraPct;
    const BUDGET_FIELDS = [
        { key: "daily", input: budgetDailyInput, label: "budgetDailyLabel", hint: "budgetDailyHint", name: "mỗi ngày", usdStep: "0.1" },
        { key: "video", input: budgetVideoInput, label: "budgetVideoLabel", hint: "budgetVideoHint", name: "mỗi video", usdStep: "0.05" }
    ];
    // Budgets are kept and typed in USD (what Google bills); the hint gives the đồng
    function budgetHint(f) {
        const v = budgetUsd[f.key];
        const el = byId(f.hint);
        if (!el) return;
        if (f.invalid) el.textContent = "Cần nhập số từ 0 trở lên. Vẫn giữ ngân sách đã lưu.";
        else if (f.pendingZero) el.textContent = "Rời ô để xác nhận bỏ giới hạn.";
        else el.textContent = !v ? "Không giới hạn" : `Khoảng ${COST.formatVnd(v * moneyO.rate)}`;
    }
    function renderMoneyControls() {
        for (const f of BUDGET_FIELDS) {
            if (!f.input) continue;
            f.input.step = f.usdStep;
            if (!f.invalid && !f.pendingZero && document.activeElement !== f.input) f.input.value = budgetUsd[f.key];
            const label = byId(f.label);
            if (label) label.textContent = `Ngân sách ${f.name} (USD)`;
            budgetHint(f);
        }
        const rateHint = byId("costRateHint");
        if (rateHint) rateHint.textContent = `Tham khảo ngày ${COST.FX.asOf.split("-").reverse().join("/")}: ${COST.formatVnd(COST.FX.usdVnd)} (giá giữa thị trường). Thẻ ngân hàng thường tính theo giá bán ra, cao hơn một chút: nhập đúng tỷ giá trên sao kê để khớp số tiền đã trả.`;
    }
    for (const f of BUDGET_FIELDS) {
        if (!f.input) continue;
        // Erasing a value or starting a decimal with 0 must never lift a cap mid-edit.
        const edit = commit => {
            const raw = String(f.input.value).trim();
            const value = Number(raw);
            f.invalid = !raw || !Number.isFinite(value) || value < 0 || !!f.input.validity?.badInput;
            f.pendingZero = !f.invalid && value === 0 && !commit && budgetUsd[f.key] !== 0;
            f.input.setAttribute("aria-invalid", String(f.invalid));
            if (!f.invalid && !f.pendingZero) budgetUsd[f.key] = value;
            budgetHint(f);
        };
        f.input.addEventListener("input", () => edit(false));
        f.input.addEventListener("change", () => edit(true));
        f.input.addEventListener("blur", () => {
            if (f.pendingZero) { edit(true); scheduleSave(); }
            if (!f.invalid) return;
            f.input.value = budgetUsd[f.key];
            edit(true);
        });
    }
    // Do not persist an empty field or a partial exchange rate while typing.
    for (const [control, key, issue, minimum, maximum] of [
        [rateInput, "rate", "rateIssue", COST.FX.min, COST.FX.max], [extraInput, "extraPct", "feeIssue", 0, 50]
    ]) {
        if (!control) continue;
        const note = byId(issue);
        control.addEventListener("input", () => {
            const raw = String(control.value).trim(), n = Number(raw);
            const invalid = !raw || !Number.isFinite(n) || n < minimum || n > maximum || control.validity?.badInput;
            control.setAttribute("aria-invalid", String(!!invalid));
            note.textContent = invalid ? "Nhập số từ " + toks(minimum) + " đến " + toks(maximum) + ". Vẫn giữ giá trị trước đó." : "";
            if (invalid) return;
            moneyO = COST.moneyOpts({
                costUsdVnd: key === "rate" ? n : moneyO.rate,
                costExtraPct: key === "extraPct" ? n : moneyO.extraPct
            });
            renderMoneyControls();
            if (lastCost) showCostStats(lastCost);
        });
        control.addEventListener("blur", () => {
            if (control.getAttribute("aria-invalid") !== "true") return;
            control.value = moneyO[key];
            control.setAttribute("aria-invalid", "false");
            note.textContent = "";
        });
    }
    renderMoneyControls();
    const bgSend = msg => new Promise(resolve => {
        try { chrome.runtime.sendMessage(msg, r => resolve(chrome.runtime.lastError ? null : r)); } catch (e) { resolve(null); }
    });

    // ---- Chế độ sử dụng ----
    const costModeSel = document.getElementById("costMode");
    const costModeDesc = document.getElementById("costModeDesc");
    const strongSel = document.getElementById("geminiStrongModel");
    const showModeDesc = () => { if (costModeDesc) costModeDesc.textContent = COST.getMode(costModeSel.value).desc; };
    if (costModeSel) {
        costModeSel.value = COST.MODES[savedAi.costMode] ? savedAi.costMode : "balanced";
        showModeDesc();
        costModeSel.addEventListener("change", showModeDesc);
    }
    // ---- Danh sách model: dựng từ danh mục duy nhất (cost-policy.js) ----
    // Nhãn phản ánh quyền truy cập THẬT của API key hiện tại (theo kết quả gọi API đã ghi nhận).
    const fmtDate = d => d.split("-").reverse().join("/");
    function modelText(m, role, st) {
        const state = st && st.models && st.models[m.id] ? st.models[m.id].state : "unknown";
        const isDefault = m.id === COST.DEFAULT_MODELS[role];
        let note;
        if (state === "unavailable") note = "Không khả dụng với API key hiện tại";
        else if (state === "retry") note = "Google từng từ chối model này với key hiện tại, sẽ thử lại một lần";
        else if (m.shutdown) note = `Google ngừng hỗ trợ ${fmtDate(m.shutdown)}, nên chuyển sang ${COST.modelLabel(m.replacement)}`;
        else if (m.access === "restricted" && state !== "ok") note = "Chỉ dành cho API key có quyền truy cập";
        else note = m.hint + (state === "ok" ? ", dùng được với key này" : "");
        return `${m.label} (${isDefault ? "Mặc định: " : ""}${note})`;
    }
    function fillModelOptions(st) {
        if (geminiModelSelect) {
            const keep = geminiModelSelect.value;
            geminiModelSelect.querySelectorAll("option:not([value=custom])").forEach(o => o.remove());
            const customOp = geminiModelSelect.querySelector('option[value="custom"]');
            const autoOp = document.createElement("option");
            autoOp.value = COST.AUTO;
            autoOp.textContent = "Tự động (khuyên dùng)";
            geminiModelSelect.insertBefore(autoOp, customOp);
            COST.TRANSLATION_MODELS.forEach(m => {
                const op = document.createElement("option");
                op.value = m.id;
                op.textContent = modelText(m, "cheap", st);
                geminiModelSelect.insertBefore(op, customOp);
            });
            if (keep) geminiModelSelect.value = keep;
        }
        if (strongSel) {
            const keep = strongSel.value || savedAi.geminiStrongModel;
            strongSel.innerHTML = "";
            COST.TRANSLATION_MODELS.forEach(m => {
                const op = document.createElement("option");
                op.value = m.id;
                op.textContent = modelText(m, "strong", st);
                strongSel.appendChild(op);
            });
            if (![...strongSel.options].some(op => op.value === keep)) {
                const op = document.createElement("option");
                op.value = keep;
                op.textContent = keep;
                strongSel.appendChild(op);
            }
            strongSel.value = keep;
        }
        const eff = document.getElementById("modelEffective");
        if (eff && st && st.ok && st.hasKey && st.effective) {
            // the paid voice is off (cost-policy PAID_TTS): its model is not named here
            eff.textContent = `Đang dùng: ${COST.modelLabel(st.effective.cheap) || "chưa có mô hình khả dụng"}` +
                (st.effective.cheapRetry ? ` (lượt tới thử lại ${COST.modelLabel(st.effective.cheapRetry)} một lần)` : "") +
                ` · câu khó: ${COST.modelLabel(st.effective.strong) || "không có"}`;
        } else if (eff) eff.textContent = "";
    }
    async function refreshModelStatus(key) {
        const st = await bgSend({ action: "modelStatus", key });
        fillModelOptions(st);
        return st;
    }
    fillModelOptions(null);
    refreshModelStatus();

    // ---- Bộ nhớ đệm ----
    bindCachePanel($, bgSend, flashStatus);

    if (optUseAiBox) optUseAiBox.checked = savedAi.useAi !== false;
    if (geminiKeyInput) geminiKeyInput.value = savedAi.geminiApiKey || "";

    if (geminiModelSelect) {
        if (savedAi.geminiModel === COST.AUTO || COST.findModel(savedAi.geminiModel)) {
            geminiModelSelect.value = savedAi.geminiModel;
            if (customModelRow) customModelRow.style.display = "none";
        } else if (savedAi.geminiModel) {
            geminiModelSelect.value = "custom";
            if (customModelRow) customModelRow.style.display = "flex";
            if (customModelInput) customModelInput.value = savedAi.geminiModel;
        }

        geminiModelSelect.addEventListener("change", () => {
            if (geminiModelSelect.value === "custom") {
                if (customModelRow) customModelRow.style.display = "flex";
            } else {
                if (customModelRow) customModelRow.style.display = "none";
            }
        });
    }

    function getEffectiveModel() {
        if (!geminiModelSelect) return COST.DEFAULT_MODELS.cheap;
        if (geminiModelSelect.value === "custom") {
            return (customModelInput?.value || "").trim() || COST.DEFAULT_MODELS.cheap;
        }
        return geminiModelSelect.value;
    }

    function connectionIssue(result) {
        if (!result) return "Không kết nối được với Rót Lời. Nạp lại tiện ích rồi thử lại.";
        switch (result.errorType) {
            case "auth": return "Google không nhận khóa này. Kiểm tra khóa và quyền truy cập trong Google AI Studio.";
            case "payment": return "Kiểm tra số dư và phương thức thanh toán của dự án trong Google AI Studio.";
            case "precondition": return "Kiểm tra điều kiện khu vực và thanh toán của dự án.";
            case "quota": return "Đã hết hạn mức hôm nay. Hãy thử lại khi hạn mức được cấp mới.";
            case "rate_limit": return "Có quá nhiều yêu cầu cùng lúc. Chờ một lát rồi thử lại.";
            case "network": case "timeout": return "Chưa nhận được phản hồi từ Google. Kiểm tra mạng rồi thử lại.";
            case "not_found": case "unavailable_for_key": return "Khóa chưa dùng được mô hình này. Hãy chọn Tự động và kiểm tra lại.";
            default: return "Thử lại sau hoặc kiểm tra quyền truy cập trong Google AI Studio.";
        }
    }
    function clearKeyResult() {
        if (aiKeyStatus) aiKeyStatus.textContent = "";
        geminiKeyInput?.setAttribute("aria-invalid", "false");
    }
    geminiKeyInput?.addEventListener("input", clearKeyResult);
    geminiModelSelect?.addEventListener("change", clearKeyResult);
    customModelInput?.addEventListener("input", clearKeyResult);
    if (testAiKeyBtn) {
        testAiKeyBtn.addEventListener("click", async () => {
            const key = (geminiKeyInput?.value || "").trim();
            const model = getEffectiveModel();
            if (!key) {
                aiKeyStatus.style.color = "";
                aiKeyStatus.textContent = "Dán khóa API Gemini vào ô trên rồi chọn Kiểm tra khóa.";
                geminiKeyInput?.setAttribute("aria-invalid", "true");
                geminiKeyInput?.focus();
                return;
            }

            if (testAiKeyBtn.disabled) return;
            clearKeyResult();
            const keepFocus = document.activeElement === testAiKeyBtn;
            testAiKeyBtn.disabled = true;
            testAiKeyBtn.setAttribute("aria-busy", "true");
            aiKeyStatus.textContent = "Đang kiểm tra kết nối với Gemini…";
            setGemTrack("testing");
            setReadyChip("readyGemini", "pending", "Đang kiểm tra khóa");
            if (saveTimer || key !== savedKey) void saveNow();
            const r = await bgSend({ action: "testKey", key, model });
            testAiKeyBtn.disabled = false;
            if (keepFocus && document.activeElement === document.body) testAiKeyBtn.focus({ preventScroll: true });
            testAiKeyBtn.setAttribute("aria-busy", "false");
            if (key !== geminiKeyInput.value.trim() || model !== getEffectiveModel() || !optUseAiBox?.checked) {
                clearKeyResult();
                renderReadiness();
                return;
            }
            ++checkRevision;
            geminiTest = { key, model, ok: !!(r && r.ok) };
            if (r) void window.CST_GEMINI_CHECK?.remember(key, model, r.ok);
            renderReadiness();
            const skipped = r && r.skipped && r.skipped.length
                ? `<br>• Mô hình không dùng được với khóa này: <b>${r.skipped.map(x => esc(COST.modelLabel(x))).join(", ")}</b>` : "";
            if (r && r.ok) {
                aiKeyStatus.style.color = "";
                // One line for the result; the model id, latency and sample sit behind "Chi tiết"
                aiKeyStatus.innerHTML = `
                    <div class="cst-note ok">
                        <div class="cst-note-title">✓ Gemini đang hoạt động · ${esc(COST.modelLabel(r.model))} · ${esc(r.latency)} ms</div>
                        <details class="key-details">
                            <summary>Chi tiết</summary>
                            <div class="cst-note-body">
                                Mô hình: <b>${esc(r.model)}</b>${skipped}<br>
                                Kết quả dịch mẫu: <i>"${esc(r.sample || "")}"</i>
                            </div>
                        </details>
                    </div>`;
            } else {
                aiKeyStatus.style.color = "";
                geminiKeyInput?.setAttribute("aria-invalid", String(r?.errorType === "auth"));
                aiKeyStatus.innerHTML = `
                    <div class="cst-note err">
                        <div class="cst-note-title">✕ Chưa gọi được Gemini API</div>
                        <div class="cst-note-body">
                            ${esc(connectionIssue(r))}${skipped}
                        </div>
                    </div>`;
            }
            refreshModelStatus(key);
        });
    }

    // ---- Chi phí ước tính & ngân sách ----
    const toks = n => Math.round(n || 0).toLocaleString("vi-VN");
    const nameOf = id => (COST.findModel(id) || { label: id }).label;
    const mins = sec => `${((sec || 0) / 60).toFixed(1).replace(".", ",")} phút`;
    const ddmm = d => d.slice(8, 10) + "/" + d.slice(5, 7);
    // Money: text for sentences ("28.903 đ (1,11 USD)"), cell for tables (đồng over USD)
    const fm = x => COST.money(x, moneyO).text;
    const cell = x => { const m = COST.money(x, moneyO); return `${m.vnd}<span class="cost-money-sub">${m.usd}</span>`; };
    const table = (caption, head, rows) => `<div class="cost-cap">${caption}</div><div class="cost-scroll" tabindex="0" role="region" aria-label="${esc(caption)}"><table class="ver-table" aria-label="${esc(caption)}">` +
        `<tr>${head.map((h, i) => `<th${i ? ' class="num"' : ""}>${h}</th>`).join("")}</tr>` +
        rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ""}>${c}</td>`).join("")}</tr>`).join("") + "</table></div>";
    // One bar per saved day, height = estimated USD from the same per-day history the table reads.
    // No extra data is stored for the chart, and days with no spend still get a slot.
    const dailyCostChart = (points, today) => {
        const W = 640, H = 150, pad = 8, gap = 6;
        const max = Math.max(...points.map(p => p.usd), 1e-9);
        const bw = (W - pad * 2 - gap * (points.length - 1)) / points.length;
        const bars = points.map((p, i) => {
            const h = Math.max(2, (p.usd / max) * (H - 36));
            const x = pad + i * (bw + gap);
            const label = ddmm(p.k);
            return `<g><title>${label}: ${esc(fm(p.usd))}</title>` +
                `<rect class="cost-bar${p.k === today ? " cost-bar-today" : ""}" x="${x.toFixed(1)}" y="${(H - 20 - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4"></rect>` +
                `<text class="cost-bar-label" x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${label}</text></g>`;
        }).join("");
        return `<div class="cost-cap">Chi phí mỗi ngày (ước tính)</div><svg class="cost-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ chi phí ${points.length} ngày gần nhất">${bars}</svg>`;
    };
    // Today against the previous saved day in the history; null when there is no earlier day to compare
    function trendVsPrevious(history, today, usd) {
        const earlier = Object.keys(history || {}).filter(k => k < today).sort().pop();
        if (!earlier) return null;
        const prev = (history[earlier].trUsd || 0) + (history[earlier].ttsUsd || 0);
        if (!(prev > 0)) return null;
        return { pct: (usd - prev) / prev * 100, against: `ngày ${ddmm(earlier)}` };
    }
    // trend: { pct } compares today with the previous saved day; shown as one coloured chip, never a claim without data
    const kpi = (label, usd, sub, trend, share) => {
        const m = usd == null ? null : COST.money(usd, moneyO);
        const value = !m ? "Chưa đủ dữ liệu" : m.vnd;
        const second = m ? `<div class="cost-kpi-sub">${m.usd}</div>` : "";
        const chip = trend && trend.pct != null
            ? `<span class="cost-trend ${trend.pct > 0 ? "up" : "down"}">${trend.pct > 0 ? "▲" : "▼"} ${Math.abs(Math.round(trend.pct))}% so với ${esc(trend.against)}</span>`
            : "";
        // share: 0 to 1, how far the month has got toward the projection (drawn as a thin bar, never a claim beyond the data)
        const bar = share != null ? `<div class="cost-kpi-bar" role="img" aria-label="${Math.round(Math.min(1, share) * 100)}% dự kiến"><i style="width:${(Math.min(1, Math.max(0, share)) * 100).toFixed(1)}%"></i></div>` : "";
        return `<div class="cost-kpi"><div class="cost-kpi-label">${label}</div><div class="cost-kpi-value">${value}</div>${second}${chip}${bar}${sub ? `<div class="cost-kpi-sub">${sub}</div>` : ""}</div>`;
    };
    // This month by the machine's calendar, from the days the ledger has recorded. The projection is
    // only an extrapolation of the average so far, shown from 3 days of records.
    function monthOf(history, today) {
        if (!today) return null;
        const month = today.slice(0, 7);
        const days = Object.keys(history || {}).filter(k => k.startsWith(month)).sort();
        if (!days.length) return null;
        const usdOf = h => (h.trUsd || 0) + (h.ttsUsd || 0);
        const total = days.reduce((t, k) => t + usdOf(history[k]), 0);
        const [y, mo, d] = today.split("-").map(Number);
        const inMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        const span = d - Number(days[0].slice(8, 10)) + 1;      // days since the first record, idle days included
        return { month: mo, first: days[0], total, span, projected: span >= 3 ? total + total / span * (inMonth - d) : null };
    }
    let lastCost = null, costRequest = 0;
    async function showCostStats(res) {
        const load = byId("costLoadStatus"), kpiEl = byId("costKpis");
        const sumEl = byId("costSummary"), tabEl = byId("costTables"), meter = byId("costMeter");
        const repaint = !!res && res === lastCost;
        const request = repaint ? costRequest : ++costRequest;
        if (!res) kpiEl?.setAttribute("aria-busy", "true");
        const r = res || await bgSend({ action: "costStats" });
        if (!sumEl || request !== costRequest) return;
        if (!repaint) {
            kpiEl?.setAttribute("aria-busy", "false");
            const failed = !r?.ok || !r.day || !r.budget;
            load.hidden = !failed;
            load.textContent = failed
                ? (lastCost ? "Đang hiện dữ liệu cũ. " : "") + "Chưa tải được chi phí. Chọn Cập nhật số liệu để thử lại."
                : "";
            if (failed) {
                if (!lastCost) {
                    tabEl.textContent = "Chưa đọc được lịch sử.";
                    byId("costVideos").textContent = "Chưa đọc được chi phí video.";
                }
                return;
            }
        }
        lastCost = r;
        const d = r.day, b = r.budget, m = r.model;
        const dayUsd = (d.trUsd || 0) + (d.ttsUsd || 0);
        const mon = monthOf(r.history, r.today);
        if (kpiEl) kpiEl.innerHTML = [
            kpi(`Hôm nay (${ddmm(d.day)})`, dayUsd, `${d.trCalls || 0} lượt dịch`, trendVsPrevious(r.history, d.day, dayUsd)),
            mon ? kpi(`Tháng ${mon.month}`, mon.total, mon.first.endsWith("-01") ? "" : `ghi từ ${ddmm(mon.first)}`) : "",
            mon ? kpi("Dự kiến cả tháng", mon.projected, mon.projected == null ? "cần ít nhất 3 ngày số liệu" : `nếu dùng đều như ${mon.span} ngày qua`, null, mon.projected > 0 ? mon.total / mon.projected : null) : "",
            d.trCalls ? kpi("Trung bình mỗi lượt dịch", d.trUsd / d.trCalls, m ? esc(m.label) : "") : ""
        ].join("");
        const counts = byId("tokenCounts");
        counts.textContent = (d.inTok || d.outTok)
            ? toks(d.inTok) + " vào · " + toks(d.outTok) + " ra · Tổng " + toks((d.inTok || 0) + (d.outTok || 0))
            : "Chưa ghi nhận token hôm nay.";
        byId("tokenSummary").hidden = false;
        if (meter) {
            meter.hidden = !b.dailyBudget;
            if (b.dailyBudget) {
                const pct = Math.min(100, Math.round(b.spentDay / b.dailyBudget * 100));
                meter.setAttribute("aria-valuenow", String(pct));
                meter.setAttribute("aria-valuetext", Math.round(b.spentDay / b.dailyBudget * 100) + "% ngân sách ngày");
                meter.firstElementChild.style.width = `${pct}%`;
                meter.className = `cost-meter ${b.level === "ok" ? "" : b.level}`;
                meter.title = `${pct}% ngân sách ngày`;
            }
        }
        const line = (label, x = {}) => {
            const parts = [`<b>${label}</b>: ${fm((x.trUsd || 0) + (x.ttsUsd || 0))}, ${x.trCalls || 0} lượt gọi Gemini tính tiền`];
            if (x.ttsCalls) parts.push(`giọng Gemini ${fm(x.ttsUsd)} (${x.ttsCalls} lượt)`);
            if (x.localSec) parts.push(`giọng VieNeu trên máy ${mins(x.localSec)} (miễn phí)`);
            if (x.hitsTr || x.hitsAudio) parts.push(`dùng lại bản đã lưu ${(x.hitsTr || 0) + (x.hitsAudio || 0)} lần, không tốn tiền`);
            return parts.join(" · ");
        };
        const notes = [];
        // How much of today's amount rests on Google's own token counts rather than an estimate
        if (d.trUsd > 0 && d.inTok) {
            const share = Math.max(0, Math.min(1, (d.estUsd || 0) / d.trUsd));
            const pct = share > 0 && share < 0.001 ? "dưới 0,1" : (share * 100).toFixed(1).replace(".", ",");
            notes.push(d.estCalls
                ? `Các lượt cần ước tính chiếm ${pct}% chi phí dịch hôm nay.`
                : "Chi phí dịch hôm nay dựa trên số token Google trả về và đơn giá trong tiện ích.");
        }
        if (d.estCalls) notes.push(`${d.estCalls} lượt thiếu hoặc có số liệu token không khớp, có thể do quá thời gian chờ. ${d.countedCalls ? `Google đã đếm riêng token vào cho ${Math.min(d.estCalls, d.countedCalls)} lượt. ` : ""}Chi phí thực tế có thể khác.`);
        // Models whose price is not in the catalog under their own name
        const unsure = Object.keys(d.byModel || {}).map(id => [id, COST.priceOf(id)]).filter(([id, p]) => p.how !== "exact" && !(m && id === m.id && p.how !== "unknown"));
        for (const [id, p] of unsure) notes.push(p.how === "unknown"
            ? `⚠ Chưa có giá của model ${esc(id)} trong tiện ích: số tiền của model này có thể thấp hơn thật. Xem bảng giá Google.`
            : `Model ${esc(id)} được tính theo giá của ${esc(nameOf(p.base))}.`);
        if (d.lateCalls) notes.push(`${d.lateCalls} lượt Google trả về muộn đã được đối chiếu lại, không cộng thêm lượt gọi.`);
        if (d.trCalls && !d.inTok) notes.push("Số token chỉ được đếm từ bản 2.1.0; các lượt trước đó của hôm nay bị đếm thiếu.");
        if (moneyO.extraPct) notes.push(`Mọi số tiền đã cộng ${String(moneyO.extraPct).replace(".", ",")}% thuế và phí.`);
        const price = m && m.how !== "unknown" && m.price;
        const checked = COST.PRICES_CHECKED.split("-").reverse().join("/");
        byId("costNotes").innerHTML = [
            m ? `Mô hình dịch: <b>${esc(m.label)}</b>${price ? `. Giá Google cho 1 triệu token: vào ${fm(price.in)}, ra ${fm(price.out)} (token ra gồm cả phần model "suy nghĩ")${m.how && m.how !== "exact" && m.base ? `, lấy theo giá của ${esc(nameOf(m.base))}` : ""}` : ". Chưa có giá của model này trong tiện ích"}${m.retry ? `. Lượt dịch tới sẽ thử lại ${esc(m.retryLabel || m.retry)} một lần: Google từng từ chối model này với key hiện tại, nếu vẫn bị từ chối thì dùng tiếp ${esc(m.label)}, không tốn tiền` : ""}. Bảng giá kiểm tra ngày ${checked}, <a href="${COST.PRICING_URL}" target="_blank" rel="noopener">xem giá mới nhất</a>.` : "Chưa có thông tin mô hình cho lần cập nhật này.",
            line("Hôm nay, giờ máy", d),
            line("Từ lúc mở trình duyệt", r.session),
            ...notes
        ].map(x => `<div>${x}</div>`).join("");
        sumEl.innerHTML = [
            b.dailyBudget ? `Đã dùng ${Math.round(b.spentDay / b.dailyBudget * 100)}% ngân sách ngày (${fm(b.dailyBudget)}).` : "Không giới hạn ngân sách ngày.",
            ...(b.pendingUsd ? [`Đang chờ xử lý khoảng ${fm(b.pendingUsd)}.`] : []),
            ...(b.level === "over" ? [b.strict || b.runaway ? "Đã chạm giới hạn, tạm dừng gọi Gemini." : "Đã chạm ngân sách, tạm dừng hiệu đính."] :
                b.level === "warn" ? ["Sắp chạm ngân sách."] : []),
            ...(d.estCalls ? [toks(d.estCalls) + " lượt có số liệu token chưa đầy đủ. Xem chi tiết trong lịch sử."] : []),
            ...(unsure.length || m?.how === "unknown" ? ["Một số đơn giá chưa xác định. Xem chi tiết trong lịch sử."] : [])
        ].map(x => `<div>${x}</div>`).join("");

        let html = "";
        const models = Object.entries(d.byModel || {}).filter(([, x]) => x.calls).sort((a, c) => c[1].usd - a[1].usd);
        if (models.length) html += table("Hôm nay theo mô hình", ["Mô hình", "Lượt", "Token vào", "Token ra", "Chi phí"],
            models.map(([id, x]) => [esc(nameOf(id)), x.calls, toks(x.inTok), toks(x.outTok), cell(x.usd)]));
        // Split by token kind only with a single model: one price applies to every row
        const tokId = models.length ? models[0][0] : m && m.id;
        const p = models.length <= 1 && tokId && COST.priceOf(tokId).how !== "unknown" && COST.priceOf(tokId).price;
        if ((d.inTok || d.outTok) && p) {
            const cached = d.cachedTok || 0, thought = d.thoughtTok || 0;
            const rows = [["Token vào: lời nhắc, ngữ cảnh, câu cần dịch", toks(d.inTok - cached), cell((d.inTok - cached) * p.in / 1e6)]];
            if (cached) rows.push(["Token vào Google lấy từ bộ nhớ đệm (giá rẻ hơn)", toks(cached), cell(cached * (p.cache ?? p.in) / 1e6)]);
            rows.push(["Token ra: bản dịch", toks(d.outTok - thought), cell((d.outTok - thought) * p.out / 1e6)]);
            rows.push(['Token "suy nghĩ" của model (giá như token ra)', toks(thought), cell(thought * p.out / 1e6)]);
            // Visual first: one bar of today's tokens by kind; the exact table sits behind a disclosure
            const parts = [["Lời nhắc và ngữ cảnh", d.inTok - cached, "var(--primary)"], ["Bộ nhớ đệm", cached, "var(--tc-success)"],
                ["Bản dịch", d.outTok - thought, "var(--tc-warning)"], ["Suy nghĩ của model", thought, "var(--text-sub)"]].filter(x => x[1] > 0);
            const all = parts.reduce((a, x) => a + x[1], 0) || 1;
            html += `<div class="tok-split" role="img" aria-label="Tỷ lệ token hôm nay">` + parts.map(([name, n, col]) =>
                `<i style="width:${(n / all * 100).toFixed(2)}%;background:${col}" title="${esc(name)}: ${toks(n)}"></i>`).join("") + `</div>` +
                `<div class="tok-legend">` + parts.map(([name, n, col]) =>
                `<span><b style="background:${col}"></b>${esc(name)} <em>${Math.round(n / all * 100)}%</em></span>`).join("") + `</div>` +
                `<details class="more" id="tokenKinds"><summary>Bảng chi tiết theo loại token</summary>${table("Hôm nay theo loại token", ["Loại", "Token", "Chi phí"], rows)}</details>`;
        }
        const chartDays = Object.keys(r.history || {}).sort().slice(-14);
        if (chartDays.length > 1) html += dailyCostChart(chartDays.map(k => ({ k, usd: (r.history[k].trUsd || 0) + (r.history[k].ttsUsd || 0) })), r.today);
        const days = Object.keys(r.history || {}).sort().reverse().slice(0, 7);
        if (days.length) html += table("7 ngày gần nhất",
            ["Ngày", "Lượt", "Token vào", "Token ra", "Chi phí"],
            days.map(k => { const h = r.history[k]; return [k === r.today ? `${ddmm(k)} (hôm nay)` : ddmm(k), h.trCalls || 0, toks(h.inTok), toks(h.outTok), cell((h.trUsd || 0) + (h.ttsUsd || 0))]; }));
        if (html) html += `<div class="field-hint" style="margin-top: 6px;">Đối chiếu mục Usage hoặc Billing trong Google AI Studio. Khác múi giờ hoặc dùng chung khóa ở nơi khác có thể làm số liệu chênh lệch.</div>`;
        if (tabEl) {
            const keepOpen = byId("tokenKinds")?.open;
            tabEl.innerHTML = html || '<p class="field-hint">Chưa ghi nhận lượt dịch nào trong lịch sử.</p>';
            const types = byId("tokenKinds");
            if (types && keepOpen) types.open = true;
        }

        renderTopVideos();
    }
    // The videos that cost most today, this week (from Monday), month, quarter or year, by local day
    // (background.js videoSpend). The period picked is remembered on this machine.
    let topPeriod = "day";
    try { topPeriod = localStorage.getItem("cstTopPeriod") || "day"; } catch (e) { /* bỏ qua */ }
    const PERIODS = { day: "hôm nay", week: "tuần này", month: "tháng này", quarter: "quý này", year: "năm nay" };
    function periodStart(today, period) {
        const [y, m, d] = today.split("-").map(Number);
        const iso = x => `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${String(x.getUTCDate()).padStart(2, "0")}`;
        if (period === "week") { const t = new Date(Date.UTC(y, m - 1, d)); t.setUTCDate(d - (t.getUTCDay() + 6) % 7); return iso(t); }
        if (period === "month") return `${y}-${String(m).padStart(2, "0")}-01`;
        if (period === "quarter") return `${y}-${String(m - (m - 1) % 3).padStart(2, "0")}-01`;
        if (period === "year") return `${y}-01-01`;
        return today;
    }
    function renderTopVideos() {
        const vidEl = byId("costVideos"), r = lastCost;
        if (!vidEl || !r || !r.today) return;
        if (!PERIODS[topPeriod]) topPeriod = "day";
        document.querySelectorAll(".cost-period .mode-btn").forEach(b => {
            const on = b.dataset.period === topPeriod;
            b.classList.toggle("active", on);
            b.setAttribute("aria-pressed", String(on));
        });
        const from = periodStart(r.today, topPeriod);
        let first = "";
        const rows = Object.entries(r.videos || {}).map(([k, v]) => {
            let usd = 0;
            for (const [day, x] of Object.entries(v.days || {})) {
                if (!first || day < first) first = day;
                if (day >= from && day <= r.today) usd += x;
            }
            return { k, v, usd };
        }).filter(x => x.usd > 0).sort((a, c) => c.usd - a.usd);
        const total = rows.reduce((t, x) => t + x.usd, 0);
        const name = ({ k, v }) => {
            const title = esc(v.title || k);
            const id = k.startsWith("yt:") ? k.slice(3) : "";
            return /^[\w-]{6,20}$/.test(id) ? `<a class="cost-vid" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">${title}</a>` : title;
        };
        let html = rows.length
            ? table(`${rows.length} video ${PERIODS[topPeriod]}, tổng ${fm(total)}`, ["Video", "Video dài", "Chi phí"],
                rows.slice(0, 10).map(x => [name(x), x.v.videoSec ? mins(x.v.videoSec) : "", cell(x.usd)]))
            : `<p class="cost-top-sum">Chưa có video nào tốn tiền ${PERIODS[topPeriod]}.</p>`;
        if (rows.length > 10) html += `<p class="cost-top-sum">Còn ${rows.length - 10} video khác, tổng ${fm(rows.slice(10).reduce((t, x) => t + x.usd, 0))}.</p>`;
        if (first && first > from) html += `<p class="cost-top-sum">Chi phí theo từng video được ghi từ ngày ${ddmm(first)}/${first.slice(0, 4)}.</p>`;
        vidEl.innerHTML = html;
    }
    document.querySelectorAll(".cost-period .mode-btn").forEach(b => b.addEventListener("click", () => {
        topPeriod = b.dataset.period;
        try { localStorage.setItem("cstTopPeriod", topPeriod); } catch (e) { /* bỏ qua */ }
        renderTopVideos();
    }));
    const refreshCosts = $("costRefresh");
    refreshCosts?.addEventListener("click", async () => {
        if (refreshCosts.disabled) return;
        refreshCosts.disabled = true;
        refreshCosts.setAttribute("aria-busy", "true");
        refreshCosts.textContent = "Đang cập nhật…";
        try { await showCostStats(); }
        finally {
            refreshCosts.textContent = "Cập nhật số liệu";
            refreshCosts.setAttribute("aria-busy", "false");
            refreshCosts.disabled = false;
        }
    });
    document.getElementById("costReset")?.addEventListener("click", async () => {
        if (!confirm("Đặt lại bộ đếm hôm nay và phiên này về 0? Phần ngân sách ngày đã dùng, lịch sử chi phí và tổng chi phí của từng video vẫn được giữ nguyên.")) return;
        const result = await bgSend({ action: "costReset" });
        if (!result?.ok) return flashStatus("⚠ Chưa đặt lại được bộ đếm chi phí. Hãy thử lại.");
        showCostStats(result);
    });
    showCostStats();

    // ========================================================
    // 4. TỪ ĐIỂN THUẬT NGỮ
    // ========================================================
    const keepBox = document.getElementById("userKeep");
    const normBox = document.getElementById("userNormalize");
    const enabledBox = document.getElementById("glossaryEnabled");
    const listEl = document.getElementById("groupList");
    const glossarySummaryEl = document.getElementById("glossarySummary");
    const glossaryFilterInput = document.getElementById("glossaryFilter");
    const glossaryFilterEmpty = document.getElementById("glossaryFilterEmpty");
    const glossarySelectAllBtn = document.getElementById("glossarySelectAll");
    const glossarySelectNoneBtn = document.getElementById("glossarySelectNone");
    const glossaryCustomStatus = document.getElementById("glossaryCustomStatus");

    const groups = window.CST_GLOSSARY_GROUPS || {};
    const allKeys = Object.keys(groups);

    const savedGlossary = await chrome.storage.sync.get({
        userKeep: "", userNormalize: "", glossaryEnabled: true,
        enabledGroups: allKeys, knownGroups: null
    });
    // A group added in a later version starts ticked even when an older enabledGroups list is stored
    if (!Array.isArray(savedGlossary.enabledGroups)) savedGlossary.enabledGroups = allKeys;
    const enabledGroupKeys = window.CST_resolveEnabledGroups
        ? window.CST_resolveEnabledGroups(savedGlossary) : savedGlossary.enabledGroups;

    if (keepBox) keepBox.value = savedGlossary.userKeep;
    if (normBox) normBox.value = savedGlossary.userNormalize;
    if (enabledBox) enabledBox.checked = savedGlossary.glossaryEnabled;

    const groupRows = [];
    if (listEl) {
        listEl.innerHTML = "";
        const frag = document.createDocumentFragment();
        const enabledSet = new Set(enabledGroupKeys);
        for (const key of allKeys) {
            const row = document.createElement("label");
            row.className = "group-row";
            const box = document.createElement("input");
            box.type = "checkbox";
            box.dataset.group = key;
            box.checked = enabledSet.has(key);
            const name = document.createElement("span");
            name.textContent = groups[key].label;
            const count = document.createElement("span");
            count.className = "group-count";
            const viCount = Object.keys(groups[key].vi || {}).length;
            const termCount = groups[key].terms.length;
            count.textContent = viCount
                ? `${termCount.toLocaleString("vi-VN")} từ · ${viCount.toLocaleString("vi-VN")} dịch sẵn`
                : `${termCount.toLocaleString("vi-VN")} từ`;
            count.title = "Từ \"dịch sẵn\" luôn hiện theo một cách dịch tiếng Việt chuẩn; các từ còn lại giữ nguyên tiếng Anh";
            row.append(box, name, count);
            frag.appendChild(row);
            groupRows.push({
                key, row, box, termCount,
                search: foldText(key + " " + groups[key].label)
            });
        }
        listEl.appendChild(frag);
    }

    function renderGlossarySummary() {
        if (!glossarySummaryEl) return;
        if (enabledBox && !enabledBox.checked) {
            glossarySummaryEl.textContent = "Đang tắt bảo vệ thuật ngữ khi dịch.";
            return;
        }
        if (!groupRows.length) {
            glossarySummaryEl.textContent = "";
            return;
        }
        let activeGroups = 0, activeTerms = 0;
        for (const r of groupRows) {
            if (!r.box.checked) continue;
            activeGroups++;
            activeTerms += r.termCount;
        }
        glossarySummaryEl.textContent = `Đang bật ${activeGroups}/${groupRows.length} nhóm ngành (${activeTerms.toLocaleString("vi-VN")} lượt từ).`;
    }

    function renderGlossaryCustomStatus() {
        if (!glossaryCustomStatus) return;
        const keepCount = String(keepBox?.value || "")
            .split("\n")
            .map(s => s.trim())
            .filter(s => s.length > 0 && !s.startsWith("#")).length;
        let ruleCount = 0;
        const badLines = [];
        for (const raw of String(normBox?.value || "").split("\n")) {
            const line = raw.trim();
            if (!line || line.startsWith("#")) continue;
            const parts = line.split("=>");
            const from = (parts[0] || "").trim(), to = (parts[1] || "").trim();
            if (parts.length !== 2 || !from || !to) badLines.push(line);
            else ruleCount++;
        }
        if (badLines.length) {
            glossaryCustomStatus.className = "field-hint warn";
            const sample = badLines[0].length > 44 ? badLines[0].slice(0, 44) + "…" : badLines[0];
            glossaryCustomStatus.textContent = `⚠ Có ${badLines.length} dòng quy tắc chưa đúng mẫu "gốc => muốn hiện" nên sẽ bị bỏ qua (ví dụ: "${sample}").`;
        } else if (keepCount || ruleCount) {
            glossaryCustomStatus.className = "field-hint ok";
            glossaryCustomStatus.textContent = `✓ Đang áp dụng ${keepCount} từ giữ nguyên · ${ruleCount} quy tắc dịch riêng.`;
        } else {
            glossaryCustomStatus.className = "field-hint";
            glossaryCustomStatus.textContent = "";
        }
    }

    function filterGlossaryGroups(rawQuery) {
        const q = foldText(rawQuery);
        let shown = 0;
        for (const r of groupRows) {
            const match = !q || r.search.includes(q);
            r.row.hidden = !match;
            if (match) shown++;
        }
        if (glossaryFilterEmpty) glossaryFilterEmpty.hidden = !q || shown > 0;
        for (const id of ["glossarySelectAll", "glossarySelectNone"]) {
            const btn = $(id), all = id === "glossarySelectAll";
            btn.textContent = q ? (all ? "Chọn kết quả" : "Bỏ chọn kết quả") : (all ? "Chọn tất cả" : "Bỏ chọn tất cả");
            btn.disabled = !shown;
        }
    }

    const setVisibleGroups = checked => {
        let changed = false;
        for (const r of groupRows) {
            if (r.row.hidden || r.box.checked === checked) continue;
            r.box.checked = checked;
            changed = true;
        }
        if (changed) {
            renderGlossarySummary();
            scheduleSave();
        }
    };
    glossaryFilterInput?.addEventListener("input", () => filterGlossaryGroups(glossaryFilterInput.value));
    glossarySelectAllBtn?.addEventListener("click", () => setVisibleGroups(true));
    glossarySelectNoneBtn?.addEventListener("click", () => setVisibleGroups(false));
    listEl?.addEventListener("change", renderGlossarySummary);
    enabledBox?.addEventListener("change", renderGlossarySummary);
    keepBox?.addEventListener("input", renderGlossaryCustomStatus);
    normBox?.addEventListener("input", renderGlossaryCustomStatus);
    renderGlossarySummary();
    renderGlossaryCustomStatus();

    // ========================================================
    // 5. CÀI ĐẶT LỒNG TIẾNG
    // ========================================================
    const voiceSel = document.getElementById("dubVoice");
    const duckSlider = document.getElementById("dubDuck");
    const duckValue = document.getElementById("dubDuckValue");
    const volSlider = document.getElementById("dubVolume");
    const volValue = document.getElementById("dubVolumeValue");
    const providerSel = document.getElementById("dubProvider");
    const localVoiceSel = document.getElementById("dubLocalVoice");
    const localVoice2Sel = document.getElementById("dubLocalVoice2");
    const localStatusEl = document.getElementById("localTtsStatus");
    const gVoiceSel = document.getElementById("dubGeminiVoice");
    const gVoice2Sel = document.getElementById("dubGeminiVoice2");
    const ttsModelInput = document.getElementById("dubTtsModel");
    const testBtn = document.getElementById("testVoice");
    const testStatus = document.getElementById("testVoiceStatus");

    const dubSaved = await chrome.storage.sync.get({
        dubVoiceName: "", dubDuck: 0.2, dubVolume: 1, dubProvider: "vieneu", dubPrepareWait: true, dubSystemFallback: true, dubSpeakers: "auto", dubSpeakerAi: true,
        dubGeminiVoice: "Kore", dubGeminiVoice2: "Charon", dubTtsModel: "", dubMaxRate: 0,
        dubLocalVoice: "", dubLocalVoice2: ""
    });

    // Saved and verified are different states. Restore only a matching explicit check.
    let savedKey = String(savedAi.geminiApiKey || "").trim();
    let checkRevision = 0;
    async function restoreCheck() {
        const key = geminiKeyInput?.value.trim() || "";
        const model = getEffectiveModel();
        const revision = ++checkRevision;
        if (!key || !window.CST_GEMINI_CHECK) return;
        const ok = await window.CST_GEMINI_CHECK.read(key, model);
        if (revision !== checkRevision || key !== geminiKeyInput.value.trim() || model !== getEffectiveModel()) return;
        if (geminiTest?.key === key && geminiTest.model === model && geminiTest.ok === ok) return;
        geminiTest = ok == null ? null : { key, model, ok, restored: true };
        renderReadiness();
    }
    let geminiTest = null; // { key, model, ok } of the last "Kiểm tra" click
    let vieneuRunning = null; // null until the first server check answers
    const readyChips = document.querySelectorAll(".ready-chip[data-goto]");
    function setReadyChip(id, state, text) {
        const chip = document.getElementById(id);
        if (!chip) return;
        if (chip.dataset.state === state && chip.querySelector(".ready-text").textContent === text) return;
        chip.dataset.state = state;
        chip.querySelector(".ready-text").textContent = text;
    }
    // Four-step track under the key field: no key, key entered, testing, connected (a failed test stays on "Đang kiểm tra" in red)
    const gemTrack = document.getElementById("gemTrack");
    function setGemTrack(state, failed) {
        if (!gemTrack) return;
        const steps = ["off", "warn", "testing", "ok"];
        const current = state === "err" ? "testing" : state;
        gemTrack.dataset.state = state;
        const at = steps.indexOf(current);
        gemTrack.querySelectorAll("li").forEach((li, i) => {
            li.classList.toggle("done", i < at || (i === at && state === "ok"));
            li.classList.toggle("now", i === at);
            li.setAttribute("aria-current", i === at ? "step" : "false");
            li.classList.toggle("err", i === at && !!failed);
            if (steps[i] === "testing" && li.lastChild?.nodeType === 3) {
                li.lastChild.nodeValue = failed ? "Chưa kết nối" : "Kiểm tra";
            }
        });
    }
    function renderReadiness() {
        const key = (geminiKeyInput?.value || "").trim();
        if (optUseAiBox && !optUseAiBox.checked) {
            setReadyChip("readyGemini", "off", "Đang tắt (dùng Google Dịch)");
            setGemTrack("off");
        } else if (!key) { setReadyChip("readyGemini", "off", "Chưa có khóa API"); setGemTrack("off"); }
        else if (testAiKeyBtn?.disabled && aiKeyStatus?.textContent) {
            setReadyChip("readyGemini", "pending", "Đang kiểm tra khóa");
            setGemTrack("testing");
        } else if (geminiTest && geminiTest.key === key && geminiTest.model === getEffectiveModel()) {
            setReadyChip("readyGemini", geminiTest.ok ? "ok" : "err", geminiTest.ok ? (geminiTest.restored ? "Đã kiểm tra thành công" : "Gọi được Gemini") : "Lần kiểm tra chưa thành công");
            setGemTrack(geminiTest.ok ? "ok" : "err", !geminiTest.ok);
        } else {
            const saved = key === savedKey;
            setReadyChip("readyGemini", saved ? "saved" : "warn", saved ? "Đã lưu khóa" : "Khóa chưa lưu");
            setGemTrack("warn");
        }
        if (vieneuRunning === null) setReadyChip("readyVieneu", "pending", "Đang kiểm tra máy chủ");
        else if (!vieneuRunning && autoDubBox && !autoDubBox.checked) setReadyChip("readyVieneu", "off", "Đang tắt lồng tiếng");
        else setReadyChip("readyVieneu", vieneuRunning ? "ok" : "err", vieneuRunning ? "Đang chạy trên máy này" : "Chưa sẵn sàng");
    }
    readyChips.forEach(chip => chip.addEventListener("click", () => {
        const tab = document.getElementById(chip.dataset.goto);
        if (tab && tab.dataset.tab) selectPanel(tab.dataset.tab, true);
    }));
    geminiKeyInput?.addEventListener("input", renderReadiness);
    geminiModelSelect?.addEventListener("change", renderReadiness);
    customModelInput?.addEventListener("input", renderReadiness);
    optUseAiBox?.addEventListener("change", renderReadiness);
    autoDubBox?.addEventListener("change", renderReadiness);
    renderReadiness();
    void restoreCheck();

    // ---- Giọng Việt trên máy (VieNeu): danh sách giọng theo vùng + trạng thái máy chủ ----
    const LOCAL = COST.LOCAL_TTS;
    function fillLocalVoices(sel, current, fallback) {
        if (!sel) return;
        sel.innerHTML = "";
        for (const region of ["Nam", "Bắc", "Trung"]) {
            const group = document.createElement("optgroup");
            group.label = `Giọng miền ${region}`;
            for (const v of LOCAL.voices.filter(x => x.region === region)) {
                const op = document.createElement("option");
                op.value = v.id;
                op.textContent = window.CST_COST && window.CST_COST.voiceLabel ? window.CST_COST.voiceLabel(v) : `${v.id} (${v.gender.toLowerCase()}, ${v.style})`;
                group.appendChild(op);
            }
            sel.appendChild(group);
        }
        sel.value = LOCAL.voices.some(v => v.id === current) ? current : fallback;
    }
    fillLocalVoices(localVoiceSel, dubSaved.dubLocalVoice, LOCAL.defaultVoice);
    fillLocalVoices(localVoice2Sel, dubSaved.dubLocalVoice2, LOCAL.defaultVoice2);
    let voiceCheck = 0, statusMarkup = "";
    async function refreshLocalStatus() {
        if (!localStatusEl) return false;
        const currentCheck = ++voiceCheck;
        const r = await bgSend({ action: "localTtsStatus" });
        if (currentCheck !== voiceCheck) return !!vieneuRunning;
        const running = !!(r && r.running);
        vieneuRunning = running;
        renderReadiness();
        localStatusEl.className = "cst-note " + (running ? "ok" : "err");
        if (!r) {
            if (statusMarkup || !localStatusEl.dataset.unavailable) {
                localStatusEl.textContent = "Chưa liên lạc được với tiện ích. Trang sẽ tự kiểm tra lại.";
                localStatusEl.dataset.unavailable = "1";
                statusMarkup = "";
            }
            return false;
        }
        // Tốc độ tạo giọng thật: dưới 0,4 là thoải mái; gần 1 thì giọng sẽ trễ dần
        const rtf = Number(r && r.rtf) || 0;
        // The machine and, when the voice cannot keep up, the video speed it can (dub-hardware.js)
        const HW = window.CST_HW;
        let may = null;
        try { if (HW && running) may = await HW.readMachine(); } catch { /* Optional device details. */ }
        if (currentCheck !== voiceCheck) return !!vieneuRunning;
        const mayTa = may && HW.describeMachine(may) ? ` Máy: ${HW.describeMachine(may)}.` : "";
        const tocChamLai = HW && HW.sustainableRate(rtf) ? ` Thử phát video ở ${String(HW.sustainableRate(rtf)).replace(".", ",")}× nếu giọng bị trễ.` : "";
        const speedReliable = r.samples == null || r.samples >= 4;
        const tocDo = rtf && !speedReliable ? `<br>Đang đo tốc độ tạo giọng ổn định (${r.samples}/4 lượt). Thời gian chờ hàng đợi không được tính là tốc độ sinh giọng.` : rtf ? `<br>Tốc độ tạo giọng đo được: <b>${rtf.toFixed(2)}</b> (tạo 1 giây lời nói mất ${rtf.toFixed(2)} giây).${mayTa} ${rtf < 0.4 ? "Tốt." : rtf < 0.8 ? "Đoạn nhiều lời vẫn có thể trễ." : "Các lượt sinh giọng gần đây đang chậm. Cần kiểm tra tải máy chủ và hàng đợi trước khi kết luận nguyên nhân." + tocChamLai}` : "";
        const nextStatus = running
            ? `<div class="cst-note-title">✓ Máy chủ VieNeu đang chạy trên máy này (${r.model === LOCAL.model ? LOCAL.modelLabel : esc(r.model || "không rõ model")})</div><div class="cst-note-body">Miễn phí, chạy trên máy này, lời thoại không gửi ra ngoài.${tocDo}</div>`
            : `<div class="cst-note-title">Máy chủ VieNeu chưa sẵn sàng</div><div class="cst-note-body">${autostartSteps()}</div>`;
        if (statusMarkup !== nextStatus) {
            statusMarkup = nextStatus;
            localStatusEl.innerHTML = nextStatus;
            delete localStatusEl.dataset.unavailable;
        }
        return running;
    }
    // Only the autostart file of this machine (the box used to name both, and the viewer needed one)
    function autostartSteps() {
        const p = String((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
        const win = /^win/i.test(p);
        const file = win ? "tools\\vieneu-autostart.cmd" : "tools/vieneu-autostart.command";
        return `Để VieNeu tự chạy khi đăng nhập, nhấp đúp tệp <b>${file}</b> trong thư mục tiện ích (máy ${win ? "Windows" : "Mac"}). `
            + `Rót Lời sẽ tự kiểm tra lại khi bạn mở trang này.`;
    }
    // The status updates itself: a server that just came up (autostart installed) shows within 5 s,
    // and once it runs every 30 s is enough. Left open, the page asked every 5 s, two requests each
    // time (health, then the model): 5,082 requests in 6 idle hours of the user's server log (2.3.3)
    // The first check runs even in a background tab, as it always did
    let localRunning = false;
    const pollLocal = async first => {
        if (first === true || !document.hidden) localRunning = await refreshLocalStatus();
        setTimeout(pollLocal, localRunning ? 30000 : 5000);
    };
    if (localStatusEl) pollLocal(true);

    function fillVoices() {
        if (!voiceSel) return;
        const voices = window.speechSynthesis?.getVoices?.() || [];
        const vi = voices.filter(v => (v.lang || "").toLowerCase().startsWith("vi"));
        voiceSel.innerHTML = "";
        if (vi.length === 0) {
            const opt = document.createElement("option");
            opt.textContent = "Máy chưa có giọng tiếng Việt";
            opt.value = "";
            voiceSel.appendChild(opt);
            return;
        }
        for (const v of vi) {
            const opt = document.createElement("option");
            opt.value = v.name;
            opt.textContent = `${v.name} (${v.lang})`;
            if (v.name === dubSaved.dubVoiceName) opt.selected = true;
            voiceSel.appendChild(opt);
        }
    }
    fillVoices();
    window.speechSynthesis?.addEventListener?.("voiceschanged", fillVoices);

    if (providerSel) providerSel.value = dubSaved.dubProvider;
    // 1.8.1: only VieNeu is offered while the paid voice is off; an old "gemini" / "auto" shows VieNeu
    if (providerSel && !providerSel.value) providerSel.value = "vieneu";
    const speakersSel = document.getElementById("dubSpeakers");
    if (speakersSel) speakersSel.value = dubSaved.dubSpeakers === "one" ? "one" : "auto";
    const speakerAiBox = document.getElementById("dubSpeakerAi");
    if (speakerAiBox) speakerAiBox.checked = dubSaved.dubSpeakerAi !== false;
    const prepareWaitBox = document.getElementById("dubPrepareWait");
    if (prepareWaitBox) prepareWaitBox.checked = dubSaved.dubPrepareWait !== false;
    const systemFallbackBox = document.getElementById("dubSystemFallback");
    if (systemFallbackBox) systemFallbackBox.checked = dubSaved.dubSystemFallback !== false;
    if (gVoiceSel) gVoiceSel.value = dubSaved.dubGeminiVoice;
    if (gVoice2Sel) gVoice2Sel.value = dubSaved.dubGeminiVoice2;
    const maxRateSel = document.getElementById("dubMaxRate");
    if (maxRateSel) maxRateSel.value = String(Number(dubSaved.dubMaxRate) || 0);
    const showRateHelp = () => {
        const el = $("rateHelp");
        if (!el) return;
        const cap = Number(maxRateSel?.value);
        const message = costModeSel?.value === "subtitles"
            ? "Chế độ Chỉ phụ đề đang tắt lồng tiếng. Bạn có thể đổi chế độ ở mục Dịch & AI."
            : cap > 0
                ? `Giọng tự điều chỉnh đến tối đa ${String(cap).replace(".", ",")}×. Câu dài có thể trễ để đọc đủ lời.`
                : "Giọng tự điều chỉnh nhịp theo từng câu để đọc đủ lời. Chọn mức thấp hơn nếu bạn muốn nghe chậm hơn.";
        if (el.textContent !== message) el.textContent = message;
    };
    maxRateSel?.addEventListener("change", showRateHelp);
    costModeSel?.addEventListener("change", showRateHelp);
    showRateHelp();
    if (ttsModelInput) {
        ttsModelInput.value = dubSaved.dubTtsModel || "";
        ttsModelInput.placeholder = COST.DEFAULT_MODELS.tts;
    }
    const bindPct = (slider, label, val) => {
        if (!slider || !label) return;
        slider.value = Math.round(val * 100);
        label.textContent = `${slider.value}%`;
        updateRange(slider);
        slider.addEventListener("input", () => { updateRange(slider); label.textContent = `${slider.value}%`; });
    };
    bindPct(duckSlider, duckValue, dubSaved.dubDuck);
    bindPct(volSlider, volValue, dubSaved.dubVolume);

    if (testBtn) bindVoicePreview({
        testBtn, testStatus, COST, bgSend, refreshLocalStatus, localVoiceSel, systemFallbackBox,
        maxRateSel, volSlider, providerSel, voiceSel, geminiKeyInput, optUseAiBox, gVoiceSel, ttsModelInput
    });

    // ========================================================
    // 6. LƯU TẤT CẢ CÀI ĐẶT
    // ========================================================
    // Thu thap toan bo cai dat hien tai tren trang
    function collectSettings() {
        const pickedGroups = listEl
            ? [...listEl.querySelectorAll("input:checked")].map(b => b.dataset.group)
            : allKeys;
        return {
            // Subtitle style
            subStyle: S.normalizeStyle(currentStyle),
            dualMode: currentStyle.mode === "dual",
            originalFirst,

            // AI
            useAi: optUseAiBox ? optUseAiBox.checked : true,
            geminiApiKey: (geminiKeyInput?.value || "").trim(),
            geminiModel: getEffectiveModel(),
            geminiStrongModel: strongSel ? strongSel.value : COST.DEFAULT_MODELS.strong,
            costMode: costModeSel ? costModeSel.value : "balanced",
            autoTranslate: autoTranslateBox ? autoTranslateBox.checked : true,
            dubEnabled: autoDubBox ? autoDubBox.checked : true,
            perCueMode: perCueBox ? perCueBox.checked : false,
            skipSameLang: skipSameLangBox ? skipSameLangBox.checked : true,
            budgetDailyUsd: budgetUsd.daily,
            budgetVideoUsd: budgetUsd.video,
            budgetStrict: !!budgetStrictBox?.checked,
            costUsdVnd: moneyO.rate,
            costExtraPct: moneyO.extraPct,

            // Glossary
            glossaryEnabled: enabledBox ? enabledBox.checked : true,
            userKeep: keepBox ? keepBox.value : "",
            userNormalize: normBox ? normBox.value : "",
            enabledGroups: pickedGroups,
            knownGroups: allKeys,

            // Lồng tiếng
            dubVoiceName: voiceSel ? voiceSel.value : "",
            dubDuck: duckSlider ? Number(duckSlider.value) / 100 : 0.2,
            dubVolume: volSlider ? Number(volSlider.value) / 100 : 1,
            dubProvider: providerSel ? providerSel.value : "vieneu",
            dubPrepareWait: document.getElementById("dubPrepareWait") ? document.getElementById("dubPrepareWait").checked : true,
            dubSystemFallback: document.getElementById("dubSystemFallback") ? document.getElementById("dubSystemFallback").checked : true,
            dubSpeakers: speakersSel ? speakersSel.value : "auto",
            dubSpeakerAi: speakerAiBox ? speakerAiBox.checked : true,
            dubGeminiVoice: gVoiceSel ? gVoiceSel.value : "Kore",
            dubGeminiVoice2: gVoice2Sel ? gVoice2Sel.value : "Charon",
            dubTtsModel: ttsModelInput ? ttsModelInput.value.trim() : "",
            dubMaxRate: maxRateSel ? Number(maxRateSel.value) || 0 : 0,
            dubLocalVoice: localVoiceSel ? localVoiceSel.value : "",
            dubLocalVoice2: localVoice2Sel ? localVoice2Sel.value : ""
        };
    }

    // ---- TỰ ĐỘNG LƯU & ÁP DỤNG NGAY ----
    // Mọi thay đổi được lưu sau ~0,35 giây (gộp các thao tác kéo thanh trượt,
    // gõ phím) để không vượt hạn mức ghi của chrome.storage.sync. Trang video
    // đang mở lắng nghe thay đổi và cập nhật phụ đề ngay, không cần tải lại.
    let saveTimer = null;
    let feedbackTimer;
    function flashStatus(msg, state = msg.startsWith("⚠") ? "error" : "ok", retry = false) {
        if (!statusEl) return;
        statusEl.textContent = msg;
        const feedback = statusEl.parentElement;
        if (!feedback) return;
        $("cinemaError").hidden = !retry;
        const retryBtn = feedback.querySelector("#retrySave");
        clearTimeout(feedbackTimer);
        feedback.dataset.state = state;
        retryBtn.hidden = !retry;
        if (state === "ok" || (state === "error" && !retry)) {
            feedbackTimer = setTimeout(() => {
                feedback.dataset.state = "idle";
                if (state === "ok") statusEl.textContent = "Tự động lưu";
            }, state === "ok" ? 2200 : 6500);
        }
    }
    let lastSaved = "";
    let saveChain = Promise.resolve();
    let savingSettings = false;
    let pendingSettingsChanges = {};
    // Set once a backup is imported: the form on screen is stale until the page reloads, and any
    // save from it (a pending one, the pagehide flush) would write the old values over the import
    let saveFrozen = false;
    async function saveNow() {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (saveFrozen) return;
        // Serialize this form's saves; compare against the last successful form snapshot,
        // never against storage, where another surface may already have newer values.
        const run = saveChain.then(async () => {
            if (saveFrozen) return;
            const data = collectSettings();
            const before = JSON.parse(lastSaved || "{}");
            const values = {};
            for (const [key, value] of Object.entries(data)) {
                if (JSON.stringify(value) === JSON.stringify(before[key])) continue;
                if (key === "subStyle") {
                    const fields = Object.fromEntries(Object.entries(value).filter(([field, v]) =>
                        JSON.stringify(v) !== JSON.stringify((before.subStyle || {})[field])));
                    if (Object.keys(fields).length) values.subStyle = fields;
                } else values[key] = value;
            }
            // The catalog itself is constant on this page, but it is part of every group choice.
            // Without this snapshot the migration treats intentionally unchecked groups as new.
            if ("enabledGroups" in values) values.knownGroups = data.knownGroups;
            if (!Object.keys(values).length) {
                if (statusEl?.parentElement?.dataset.state === "error") flashStatus("Không còn thay đổi cần lưu.", "idle");
                return true;
            }
            flashStatus("Đang lưu…", "busy");
            savingSettings = true;
            try {
                const result = await bgSend({ action: "settingsPatch", values });
                if (!result || !result.ok) throw new Error(result?.error || "Chưa kết nối được với Rót Lời. Hãy nạp lại tiện ích rồi thử lại.");
                lastSaved = JSON.stringify(data);
                if ("geminiApiKey" in values) {
                    savedKey = values.geminiApiKey;
                    renderReadiness();
                }
                flashStatus("Đã lưu thay đổi");
                return true;
            } catch (e) {
                flashStatus(/quota/i.test(e?.message)
                ? "Đã chạm giới hạn đồng bộ của Chrome (quota). Lựa chọn vẫn còn trên trang này."
                : "Chưa lưu được. Lựa chọn vẫn còn trên trang này.", "error", true);
                return false;
            } finally {
                savingSettings = false;
                const changes = pendingSettingsChanges;
                pendingSettingsChanges = {};
                if (Object.keys(changes).length) syncExternalSettings(changes);
            }
        });
        saveChain = run.catch(() => {});
        return run;
    }
    function scheduleSave() {
        clearTimeout(saveTimer);
        if (saveFrozen) { saveTimer = null; return; }
        saveTimer = setTimeout(saveNow, 350);
    }
    $("retrySave").addEventListener("click", () => saveNow());
    const area = document.querySelector(".content-area") || document.body;
    // backup controls are not settings: ticking "include the key" must not rewrite every key
    const saveUnlessBackup = e => {
        if (e.target && e.target.dataset && e.target.dataset.noSave) return;
        // Dispatch a complete pasted credential immediately, without writing each keystroke.
        if (e.target === geminiKeyInput && (e.inputType === "insertFromPaste" || e.type === "change")) {
            void saveNow();
        } else scheduleSave();
    };
    area.addEventListener("input", saveUnlessBackup, true);
    area.addEventListener("change", saveUnlessBackup, true);
    document.addEventListener("click", e => {
        if (e.target.closest(".mode-btn:not([data-period]), .color-dot")) scheduleSave();
    }, true);
    // Đóng tab khi còn thay đổi chưa ghi: ghi ngay
    window.addEventListener("pagehide", () => { if (saveTimer) saveNow(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden && saveTimer) saveNow(); });

    // ---- Khung xem thử: hiện luôn nhãn lồng tiếng như ngoài đời ----
    function veNhanLongTieng() {
        const badge = document.getElementById("previewDubBadge");
        if (!badge) return;
        const on = autoDubBox ? autoDubBox.checked : true;
        const prov = providerSel ? providerSel.value : "vieneu";
        const giong = prov === "gemini" ? (gVoiceSel ? gVoiceSel.value : "Kore")
            : prov === "system" ? ((voiceSel && voiceSel.value) || "giọng hệ thống")
                : ((localVoiceSel && localVoiceSel.value) || COST.LOCAL_TTS.defaultVoice);
        badge.textContent = `Lồng tiếng: ${giong}`;
        badge.hidden = !on;
        $("previewDubLink").hidden = !on;
    }
    $("previewDubLink").addEventListener("click", () => {
        goToSetting({ panel: "tab-dubbing", target: "dubLocalVoice" });
    });
    [autoDubBox, providerSel, localVoiceSel, gVoiceSel, voiceSel].forEach(el => el && el.addEventListener("change", veNhanLongTieng));
    veNhanLongTieng();

    // ---- Lịch sử phiên bản (dữ liệu ở version-history.js) ----
    // Search every version but mount only one page of results at a time.
    const HIST_PAGE = 15;
    let histShown = HIST_PAGE;
    let installed = "";
    try { installed = chrome.runtime.getManifest().version; } catch (e) { /* ngoài tiện ích */ }
    function veLichSu(loc) {
        const box = document.getElementById("historyList");
        if (!box || !window.CST_HISTORY) return;
        const tu = foldText(loc);
        const khop = m => !tu || foldText([m.v, m.ten, m.y.join(" "), m.bang ? JSON.stringify(m.bang) : ""].join(" ")).includes(tu);
        const ds = window.CST_HISTORY.HISTORY.filter(khop);
        box.replaceChildren();
        if (!ds.length) {
            const p = document.createElement("p");
            p.className = "ver-empty";
            p.textContent = "Không có bản nào khớp với từ khóa này.";
            box.appendChild(p);
            return;
        }
        if (tu) {
            const p = document.createElement("p");
            p.className = "ver-count";
            p.textContent = `${ds.length} bản khớp`;
            box.appendChild(p);
        }
        const shown = ds.slice(0, histShown);
        for (const [i, m] of shown.entries()) {
            const item = document.createElement("details");
            item.className = "ver-item";
            item.open = !!tu || i === 0;
            const head = document.createElement("summary");
            head.className = "ver-head";
            const num = document.createElement("span");
            num.className = "ver-num";
            num.textContent = "v" + m.v;
            const ten = document.createElement("span");
            ten.className = "ver-name";
            ten.textContent = m.ten;
            head.appendChild(num);
            head.appendChild(ten);
            if (m.v === installed) {
                const now = document.createElement("span");
                now.className = "ver-badge";
                now.textContent = "Đang dùng";
                head.appendChild(now);
            }
            if (m.luc) {
                const t = document.createElement("span");
                t.className = "ver-time";
                t.textContent = m.luc;
                head.appendChild(t);
            }
            item.appendChild(head);
            const ul = document.createElement("ul");
            ul.className = "ver-list";
            for (const d of m.y) {
                const li = document.createElement("li");
                li.textContent = d;
                ul.appendChild(li);
            }
            item.appendChild(ul);
            if (m.bang) {
                const tb = document.createElement("table");
                tb.className = "ver-table";
                const thead = document.createElement("thead");
                const trh = document.createElement("tr");
                for (const c of m.bang.cot) {
                    const th = document.createElement("th");
                    th.textContent = c;
                    trh.appendChild(th);
                }
                thead.appendChild(trh);
                tb.appendChild(thead);
                const tbody = document.createElement("tbody");
                for (const h of m.bang.hang) {
                    const tr = document.createElement("tr");
                    for (const o of h) {
                        const td = document.createElement("td");
                        td.textContent = o;
                        tr.appendChild(td);
                    }
                    tbody.appendChild(tr);
                }
                tb.appendChild(tbody);
                item.appendChild(tb);
            }
            box.appendChild(item);
        }
        if (ds.length > shown.length) {
            const more = document.createElement("button");
            more.type = "button";
            more.className = "btn btn-secondary ver-more";
            more.textContent = `Xem thêm ${Math.min(20, ds.length - shown.length)} bản cũ hơn (còn ${ds.length - shown.length})`;
            more.addEventListener("click", () => {
                histShown += 20;
                veLichSu(loc);
                box.querySelectorAll(".ver-head")[shown.length]?.focus();
            });
            box.appendChild(more);
        }
    }
    const historyFilter = document.getElementById("historyFilter");
    let historyRendered = false, historyTimer;
    if (historyFilter) historyFilter.addEventListener("input", () => {
        clearTimeout(historyTimer);
        histShown = HIST_PAGE;
        historyTimer = setTimeout(() => veLichSu(historyFilter.value), 120);
    });
    onPanelShown = panel => {
        if (panel === "tab-subtitle") queuePreview();
        if (panel !== "tab-history" || historyRendered) return;
        historyRendered = true;
        veLichSu(historyFilter?.value || "");
    };
    if ($("tab-history").classList.contains("active")) onPanelShown("tab-history");
    const historySummary = document.getElementById("historySummary");
    if (historySummary && window.CST_HISTORY) {
        const ds = window.CST_HISTORY.HISTORY;
        historySummary.textContent = `Có ${ds.length} phiên bản. Chọn một bản để xem thay đổi.`;
    }

    // ---- Shortcuts (shortcuts.js): none set out of the box; "Tùy chỉnh" records the next combination ----
    const SC = window.CST_SHORTCUTS;
    const scList = document.getElementById("shortcutList");
    const scStatus = document.getElementById("shortcutStatus");
    if (SC && scList) {
        const mac = SC.isMac();
        let scMap = {};
        let recording = null, saving = false;
        const lowerFirst = t => t.charAt(0).toLowerCase() + t.slice(1);
        const say = (msg, warn) => { if (scStatus) { scStatus.textContent = msg; scStatus.style.color = warn ? "var(--primary)" : ""; } };
        const desc = document.getElementById("shortcutDesc");
        if (desc) desc.textContent = mac
            ? "Chọn “Tùy chỉnh”, rồi nhấn một tổ hợp có ⌘ Command, ⌥ Option hoặc ⌃ Control."
            : "Chọn “Tùy chỉnh”, rồi nhấn một tổ hợp có Ctrl hoặc Alt.";
        const retryShortcut = $("retryShortcut");
        let failedShortcut = null;
        retryShortcut.addEventListener("click", () => {
            if (failedShortcut && !saving) save(failedShortcut.map, failedShortcut.message);
        });
        const save = async (map, message) => {
            failedShortcut = null;
            retryShortcut.hidden = true;
            if (saving) return;
            saving = true;
            say("Đang lưu phím tắt…");
            renderShortcuts();
            try {
                const next = SC.clean(map);
                await chrome.storage.sync.set({ [SC.KEY]: next });
                scMap = next;
                say(message);
            } catch {
                failedShortcut = { map, message };
                retryShortcut.hidden = false;
                say("Chưa lưu được phím tắt. Tổ hợp cũ vẫn được giữ.", true);
            } finally {
                saving = false;
                renderShortcuts();
            }
        };
        function stopRecording() {
            if (!recording) return;
            window.removeEventListener("keydown", onRecordKey, true);
            recording = null;
            renderShortcuts();
        }
        function onRecordKey(e) {
            if (!recording) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) { say("Đã hủy, giữ phím cũ."); stopRecording(); return; }
            const combo = SC.fromEvent(e);
            if (!combo) {
                // only modifiers so far: show them while the viewer looks for the key
                const held = SC.format({ code: "-", ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey }, mac).replace(/\+?-$/, "");
                recording.chip.textContent = held ? held + (mac ? "…" : "+…") : "Nhấn tổ hợp phím…";
                return;
            }
            const why = SC.problem(combo, scMap, recording.action, mac);
            if (why) { say(`⚠ ${why}`, true); return; }
            const action = recording.action;
            window.removeEventListener("keydown", onRecordKey, true);
            recording = null;
            save({ ...scMap, [action]: combo }, `✓ Đã đặt ${SC.format(combo, mac)} cho "${lowerFirst(SC.ACTIONS.find(a => a.id === action).label)}".`);
        }
        let restoreAction;
        function renderShortcuts() {
            const focused = document.activeElement;
            if (scList.contains?.(focused)) restoreAction = focused.dataset.shortcutAction;
            else if (focused && focused !== document.body) restoreAction = null;
            scList.textContent = "";
            for (const a of SC.ACTIONS) {
                const row = document.createElement("div");
                row.className = "sc-row";
                const label = document.createElement("span");
                label.className = "sc-label";
                label.textContent = a.label;
                const chip = document.createElement("span");
                const isRec = recording && recording.action === a.id;
                if (isRec) recording.chip = chip;
                chip.className = "sc-keys" + (isRec ? " recording" : scMap[a.id] ? "" : " empty");
                chip.textContent = isRec ? "Nhấn tổ hợp phím…" : scMap[a.id] ? SC.format(scMap[a.id], mac) : "Chưa đặt";
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "btn btn-secondary";
                btn.dataset.shortcutAction = a.id;
                btn.textContent = isRec ? "Hủy" : "Tùy chỉnh";
                btn.disabled = saving;
                btn.setAttribute("aria-label", `${btn.textContent} phím tắt ${lowerFirst(a.label)}`);
                btn.addEventListener("click", () => {
                    if (isRec) { say("Đã hủy, giữ phím cũ."); stopRecording(); return; }
                    if (recording) stopRecording();
                    recording = { action: a.id, chip };
                    say(mac ? "Nhấn tổ hợp phím, ví dụ ⌥S hoặc ⌃⇧D. Esc để hủy." : "Nhấn tổ hợp phím, ví dụ Alt+S hoặc Ctrl+Shift+D. Esc để hủy.");
                    window.addEventListener("keydown", onRecordKey, true);
                    renderShortcuts();
                });
                row.appendChild(label);
                row.appendChild(chip);
                row.appendChild(btn);
                {
                    // always there, hidden when there is nothing to clear, so the columns line up
                    const del = document.createElement("button");
                    if (!scMap[a.id] || isRec) del.style.visibility = "hidden";
                    del.type = "button";
                    del.className = "btn btn-secondary";
                    del.textContent = "Xóa";
                    del.dataset.shortcutAction = a.id;
                    del.title = "Bỏ phím tắt này";
                    del.disabled = saving || !!recording;
                    del.setAttribute("aria-label", `Xóa phím tắt ${lowerFirst(a.label)}`);
                    del.addEventListener("click", () => {
                        const next = { ...scMap };
                        delete next[a.id];
                        save(next, `Đã bỏ phím tắt "${lowerFirst(a.label)}".`);
                    });
                    row.appendChild(del);
                }
                scList.appendChild(row);
                if (!saving && restoreAction === a.id) btn.focus({ preventScroll: true });
            }
        }
        const cancel = () => { if (recording) { say("Đã hủy, giữ phím cũ."); stopRecording(); } };
        window.addEventListener("blur", cancel);
        document.addEventListener("click", e => { if (recording && !scList.contains(e.target)) cancel(); }, true);
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== "sync" || !changes[SC.KEY]) return;
            failedShortcut = null;
            retryShortcut.hidden = true;
            scMap = SC.clean(changes[SC.KEY].newValue);
            renderShortcuts();
        });
        Promise.resolve().then(() => chrome.storage.sync.get({ [SC.KEY]: {} }))
            .then(r => { scMap = SC.clean(r && r[SC.KEY]); renderShortcuts(); },
                () => say("⚠ Chưa đọc được phím tắt. Hãy mở lại trang cài đặt.", true));
    }

    // ---- Giao diện Sáng / Tối / Theo máy ----
    const themeBtns = [...document.querySelectorAll(".theme-btn")];
    function veTheme() {
        const cur = window.CST_THEME ? window.CST_THEME.get() : "auto";
        themeBtns.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
    }
    const themeNotice = $("themeNotice"), retryTheme = $("retryTheme");
    let themeRequest = 0;
    async function chooseTheme(value) {
        const request = ++themeRequest;
        const writing = window.CST_THEME?.set(value);
        veTheme();
        retryTheme.setAttribute("aria-busy", "true");
        const ok = await writing;
        if (request !== themeRequest) return;
        retryTheme.setAttribute("aria-busy", "false");
        if (ok && document.activeElement === retryTheme) {
            themeBtns.find(b => b.dataset.themeSet === value)?.focus();
        }
        themeNotice.hidden = !!ok;
        $("themeMessage").textContent = ok ? "" : "Đã đổi giao diện trên trang này. Chrome chưa lưu được lựa chọn.";
    }
    retryTheme.addEventListener("click", () => {
        if (retryTheme.getAttribute("aria-busy") !== "true") chooseTheme(window.CST_THEME?.get());
    });
    themeBtns.forEach(b => b.addEventListener("click", () => chooseTheme(b.dataset.themeSet)));
    veTheme();

    // ---- TỐI GIẢN: chỉ hiện mục thuộc lựa chọn hiện tại ----
    // Giọng VieNeu / Gemini / hệ thống: chỉ hiện ô chọn giọng của nguồn đang dùng; mục Gemini (key,
    // model, ngân sách) chỉ hiện khi bật dịch Gemini hoặc chọn giọng Gemini; model mạnh chỉ ở chế độ Cao cấp
    const groupOf = id => { const el = document.getElementById(id); return el ? (el.closest(".form-group") || el) : null; };
    const showIf = (el, on) => { if (el) el.classList.toggle("is-off", !on); };
    function capNhatHienThi() {
        const prov = providerSel ? providerSel.value : "vieneu";
        const useAi = optUseAiBox ? optUseAiBox.checked : true;
        const local = prov === "vieneu" || prov === "auto";
        const gem = prov === "gemini" || prov === "auto";
        const sys = prov === "system" || prov === "auto";
        const two = !speakersSel || speakersSel.value !== "one";
        ["localTtsStatus", "dubLocalVoice"].forEach(id => showIf(groupOf(id), local));
        showIf(groupOf("dubLocalVoice2"), local && two);
        ["dubGeminiVoice", "dubTtsModel"].forEach(id => showIf(groupOf(id), gem));
        showIf(groupOf("dubGeminiVoice2"), gem && two);
        showIf(groupOf("dubVoice"), sys);
        ["geminiApiKeyInput", "geminiModelSelect", "customModelInput"].forEach(id => showIf(groupOf(id), useAi || gem));
        showIf(groupOf("geminiStrongModel"), useAi && (!costModeSel || costModeSel.value === "premium"));
        // Historical spend stays visible while AI is off.
        showIf(document.getElementById("budgetFields"), useAi || gem);
        showIf(document.getElementById("glossaryDetails"), !enabledBox || enabledBox.checked);
    }
    [providerSel, optUseAiBox, costModeSel, speakersSel, enabledBox].forEach(el => el && el.addEventListener("change", capNhatHienThi));
    capNhatHienThi();

    // Giá trị ban đầu coi như đã lưu (tránh ghi thừa khi vừa mở trang)
    lastSaved = JSON.stringify(collectSettings());
    // Prevent an edit during async initialization from becoming the saved baseline.
    if (geminiKeyInput) geminiKeyInput.disabled = false;
    if (testAiKeyBtn) testAiKeyBtn.disabled = false;

    // Refresh clean controls without disturbing local edits awaiting autosave. The baseline
    // follows only fields reflected into the form, so unrelated future saves remain patches.
    function syncExternalSettings(changes) {
        if (saveFrozen) return;
        if (savingSettings) {
            for (const [key, change] of Object.entries(changes)) {
                pendingSettingsChanges[key] = { ...change, oldValue: pendingSettingsChanges[key]?.oldValue ?? change.oldValue };
            }
            return;
        }
        const before = JSON.parse(lastSaved || "{}");
        const form = collectSettings();
        const styleBeforeSync = previousStyle && { ...currentStyle };
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const controls = {
            useAi: optUseAiBox, geminiApiKey: geminiKeyInput, geminiStrongModel: strongSel,
            costMode: costModeSel, autoTranslate: autoTranslateBox, dubEnabled: autoDubBox,
            budgetStrict: budgetStrictBox,
            skipSameLang: skipSameLangBox, perCueMode: perCueBox, glossaryEnabled: enabledBox,
            userKeep: keepBox, userNormalize: normBox, dubVoiceName: voiceSel,
            dubProvider: providerSel, dubSpeakers: speakersSel, dubSpeakerAi: speakerAiBox,
            dubGeminiVoice: gVoiceSel, dubGeminiVoice2: gVoice2Sel, dubTtsModel: ttsModelInput,
            dubMaxRate: maxRateSel, dubLocalVoice: localVoiceSel, dubLocalVoice2: localVoice2Sel,
            dubPrepareWait: byId("dubPrepareWait"), dubSystemFallback: byId("dubSystemFallback")
        };
        for (const [key, change] of Object.entries(changes)) {
            const value = change.newValue;
            if (value === undefined || !(key in before)) continue;
            if (key === "subStyle") {
                for (const [field, next] of Object.entries(value || {})) {
                    // dualMode is authoritative; the nested mirror can be stale after a popup edit.
                    if (field === "mode" || same(next, change.oldValue?.[field]) || !same(form.subStyle[field], before.subStyle?.[field])) continue;
                    currentStyle[field] = next;
                    before.subStyle[field] = next;
                }
                continue;
            }
            if (!same(form[key], before[key])) continue;
            let applied = true;
            if (controls[key]) {
                const control = controls[key];
                if (control.type === "checkbox") control.checked = !!value;
                else control.value = String(value);
            } else if (key === "originalFirst") {
                originalFirst = !!value;
            } else if (key === "dualMode") {
                currentStyle.mode = value ? "dual" : "single";
                before.subStyle.mode = currentStyle.mode;
            } else if (key === "dubDuck" || key === "dubVolume") {
                const slider = key === "dubDuck" ? duckSlider : volSlider;
                if (slider) slider.value = Number(value) * 100;
            } else if (key === "budgetDailyUsd" || key === "budgetVideoUsd") {
                budgetUsd[key === "budgetDailyUsd" ? "daily" : "video"] = value;
            } else if (key === "costUsdVnd" || key === "costExtraPct") {
                moneyO[key === "costUsdVnd" ? "rate" : "extraPct"] = value;
                const input = key === "costUsdVnd" ? rateInput : extraInput;
                if (input) input.value = value;
            } else if (key === "enabledGroups" && listEl && Array.isArray(value)) {
                listEl.querySelectorAll("input").forEach(input => { input.checked = value.includes(input.dataset.group); });
            } else if (key === "geminiModel" && geminiModelSelect) {
                const custom = value !== COST.AUTO && !COST.findModel(value);
                geminiModelSelect.value = custom ? "custom" : value;
                if (customModelInput) customModelInput.value = custom ? value : "";
                if (customModelRow) customModelRow.style.display = custom ? "flex" : "none";
            } else applied = false;
            if (applied) before[key] = value;
        }
        if (previousStyle) {
            // A change from another window takes priority only for the fields it actually replaced.
            for (const key of Object.keys(previousStyle)) {
                if (!same(styleBeforeSync[key], currentStyle[key])) delete previousStyle[key];
            }
            if (!Object.keys(previousStyle).length) clearStyleUndo();
        }
        lastSaved = JSON.stringify(before);
        populateStyleInputs();
        renderMoneyControls();
        showModeDesc();
        showRateHelp();
        capNhatHienThi();
        veNhanLongTieng();
        renderReadiness();
        renderGlossarySummary();
        renderGlossaryCustomStatus();
        updateRange(duckSlider);
        updateRange(volSlider);
        if (duckValue && duckSlider) duckValue.textContent = `${duckSlider.value}%`;
        if (volValue && volSlider) volValue.textContent = `${volSlider.value}%`;
    }
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.geminiLastCheck) void restoreCheck();
        if (area !== "sync") return;
        if (changes.geminiApiKey) savedKey = String(changes.geminiApiKey.newValue || "").trim();
        if (changes.uiTheme) {
            veTheme();
            if (retryTheme.getAttribute("aria-busy") !== "true" && changes.uiTheme.newValue === window.CST_THEME?.get()) themeNotice.hidden = true;
            if (Object.keys(changes).length === 1) return;
        }
        if ((changes.geminiApiKey && changes.geminiApiKey.newValue !== geminiKeyInput?.value) ||
            (changes.geminiModel && changes.geminiModel.newValue !== getEffectiveModel())) clearKeyResult();
        syncExternalSettings(changes);
        if (changes.geminiApiKey || changes.geminiModel) void restoreCheck();
    });

    let highlighted, clearHighlight;
    function goToSetting({ panel, target }) {
        if (panel !== "theme") selectPanel(panel, false);
        let control = finderSelectors[target] ? document.querySelector(finderSelectors[target]) : $(target);
        let reason = "";
        // Focus prerequisites, never toggle them or select a search hit's setting.
        if (target === "useLook" && (control?.hidden || control?.disabled)) {
            control = $("saveLook");
            reason = "Lưu một kiểu riêng trước khi dùng lại.";
        } else if (target === "undoStyle" && (control?.hidden || control?.disabled)) {
            control = $("presetTitle");
            if (control) control.tabIndex = -1;
            reason = "Chưa có thay đổi để hoàn tác.";
        } else if (["flipLines", "subOrigScale", "subOrigColor"].includes(target) && currentStyle.mode !== "dual") {
            control = subModeDual;
            reason = target === "flipLines" ? "Bật Song ngữ để đổi thứ tự hai dòng." : "Bật Song ngữ để chỉnh dòng phụ.";
        } else if (["glossaryFilter", "glossarySelectAll", "glossarySelectNone", "userKeep", "userNormalize"].includes(target) && !enabledBox?.checked) {
            control = enabledBox;
            reason = "Bật bảo vệ thuật ngữ để chỉnh danh sách.";
        } else if (target === "dubLocalVoice2" && speakersSel?.value === "one") {
            control = speakersSel;
            reason = "Chọn chế độ nhiều người nói để chỉnh giọng thứ hai.";
        } else if (target === "dubLocalVoice" && control?.closest(".is-off")) {
            control = providerSel || autoDubBox;
        } else if (target === "geminiStrongModel" && optUseAiBox?.checked && costModeSel?.value !== "premium") {
            control = costModeSel;
            reason = "Mô hình cho câu khó chỉ dùng ở chế độ Cao cấp.";
        } else if (target === "customModelInput" && optUseAiBox?.checked && geminiModelSelect?.value !== "custom") {
            control = geminiModelSelect;
            reason = "Chọn Nhập tên mô hình khác để nhập tên riêng.";
        } else if (control?.closest(".is-off")) {
            control = optUseAiBox;
            selectPanel("tab-gemini", false);
            reason = "Bật dịch bằng Gemini để xem tùy chọn này.";
        }
        if (target === "shortcutList") control = control?.querySelector("button") || $("shortcutDesc");
        if (!control) return;
        if (control.disabled || control === $("shortcutDesc")) {
            control = control.closest(".card")?.querySelector(".card-title") || control;
            control.tabIndex = -1;
        }
        let fold = control.closest("details");
        while (fold) {
            fold.open = true;
            fold = fold.parentElement?.closest("details");
        }
        clearTimeout(clearHighlight);
        highlighted?.classList.remove("finder-hit");
        const note = $("finderHint");
        note.textContent = reason;
        note.hidden = !reason;
        highlighted = control.closest(".toggle, .form-group, .color-dot-custom") || control;
        highlighted.classList.add("finder-hit");
        control.focus({ preventScroll: true });
        control.scrollIntoView?.({ block: "center", inline: "nearest" });
        clearHighlight = setTimeout(() => {
            highlighted.classList.remove("finder-hit");
            note.hidden = true;
        }, reason ? 5500 : 1800);
    }
    const finder = $("settingsFinder"), field = $("finderInput"), resultList = $("finderList");
    function renderFinder() {
        const matches = searchSettings(field.value);
        resultList.replaceChildren();
        $("finderCount").textContent = matches.length
            ? matches.length + " cài đặt" : "Không tìm thấy. Thử một từ ngắn hơn, như “giọng”.";
        for (const entry of matches) {
            const button = document.createElement("button"), section = document.createElement("span");
            button.type = "button";
            button.textContent = entry.name;
            button.dataset.setting = entry.target;
            button.tabIndex = -1;
            section.textContent = finderLabels[entry.panel];
            button.appendChild(section);
            button.addEventListener("click", () => {
                finder.close();
                goToSetting(entry);
            });
            resultList.appendChild(button);
        }
        if (resultList.children.length) resultList.children[0].tabIndex = 0;
        resultList.scrollTop = 0;
    }
    function openFinder() {
        if (finder.open) return;
        field.value = "";
        renderFinder();
        finder.showModal();
        field.focus();
    }
    $("openFinder").addEventListener("click", openFinder);
    $("closeFinder").addEventListener("click", () => finder.close());
    field.addEventListener("input", renderFinder);
    finder.addEventListener("keydown", event => {
        if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
        if (event.key === "Escape") {
            event.preventDefault();
            finder.close();
            return;
        }
        const buttons = [...resultList.children], index = buttons.indexOf(event.target);
        if (event.target !== field && index < 0) return;
        if (event.key === "Enter" && event.target === field) {
            event.preventDefault();
            buttons[0]?.click();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp" ||
                   (index !== -1 && ["Home", "End"].includes(event.key))) {
            event.preventDefault();
            const to = event.key === "Home" ? 0 : event.key === "End" || (index === -1 && event.key === "ArrowUp")
                ? buttons.length - 1 : index + (event.key === "ArrowDown" ? 1 : -1);
            for (const [i, button] of buttons.entries()) button.tabIndex = i === (buttons[to] ? to : 0) ? 0 : -1;
            (buttons[to] || field).focus();
        }
    });
    if (/mac/i.test(navigator.platform)) $("finderKey").textContent = "⌘ K";
    document.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
            document.querySelector(".sc-keys.recording") || event.target?.isContentEditable ||
            event.target?.closest?.("input,textarea,select,dialog")) return;
        if ((!event.ctrlKey && !event.metaKey && event.key === "/") || ((event.metaKey || event.ctrlKey) && event.code === "KeyK")) {
            event.preventDefault();
            openFinder();
        }
    });
    const shortcutTarget = destinations.find(entry => entry.target === "shortcutList");
    $("shortcutJump").addEventListener("click", () => goToSetting(shortcutTarget));
    if (requestedTab === "shortcutList") goToSetting(shortcutTarget);

    // ---- Backup / restore (settings-backup.js) ----
    const BK = window.CST_BACKUP;
    const backupStatus = document.getElementById("backupStatus");
    const sayBackup = (msg, warn) => {
        if (!backupStatus) return;
        backupStatus.textContent = msg;
        backupStatus.style.color = warn ? "var(--tc-danger)" : "";
    };
    const exportBtn = document.getElementById("backupExport");
    if (BK && exportBtn) exportBtn.addEventListener("click", async () => {
        if (exportBtn.getAttribute("aria-busy") === "true") return;
        exportBtn.setAttribute("aria-busy", "true");
        sayBackup("Đang chuẩn bị tệp sao lưu…");
        try {
            if (!(await saveNow())) {
                sayBackup("⚠ Chưa xuất tệp vì cài đặt mới chưa lưu được. Hãy kiểm tra rồi thử lại.", true);
                return;
            }
            const sync = await chrome.storage.sync.get(null);
            const includeKey = !!(document.getElementById("backupIncludeKey") || {}).checked;
            const data = BK.buildBackup(sync, { includeKey, appVersion: chrome.runtime.getManifest ? chrome.runtime.getManifest().version : "" });
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = BK.fileName();
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            sayBackup(`Đã tạo bản sao lưu gồm ${Object.keys(data.sync).length} mục cài đặt${data.hasKey ? ", kèm khóa API" : includeKey ? " (chưa có khóa để kèm)" : ", không kèm khóa API"}. Xem tệp trong danh sách tải xuống của Chrome.`);
        } catch (e) {
            sayBackup("Chưa xuất được tệp. Kiểm tra quyền tải xuống rồi thử lại.", true);
        } finally {
            exportBtn.setAttribute("aria-busy", "false");
        }
    });
    const importBtn = document.getElementById("backupImport");
    const fileInput = document.getElementById("backupFile");
    if (BK && importBtn && fileInput) {
        importBtn.addEventListener("click", () => { fileInput.value = ""; fileInput.click(); });
        fileInput.addEventListener("change", async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            let parsed;
            try {
                sayBackup("Đang kiểm tra tệp sao lưu…");
                parsed = BK.parseBackup(await file.text());
            } catch {
                sayBackup("Chưa đọc được tệp. Hãy chọn lại tệp sao lưu JSON có trên máy.", true);
                return;
            }
            if (!parsed.ok) { sayBackup(`⚠ ${parsed.error}`, true); return; }
            const sm = parsed.summary;
            const when = sm.exported ? new Date(sm.exported).toLocaleString("vi-VN") : "không rõ";
            const ask = `Nhập tệp sao lưu (tạo lúc ${when}${sm.app ? `, phiên bản ${sm.app}` : ""})?\n\n` +
                `- ${sm.settings} mục cài đặt${sm.hasKey ? ", kèm API Key" : " (giữ khóa Gemini hiện tại)"}\n\n` +
                "Chỉ các mục có trong tệp sẽ được cập nhật. Những mục khác vẫn giữ nguyên.";
            if (!confirm(ask)) { sayBackup("Đã hủy, không đổi gì."); return; }
            let wroteSync = false;
            try {
                saveFrozen = true;                             // the form on screen is about to be stale
                clearTimeout(saveTimer);
                saveTimer = null;
                await saveChain;
                await chrome.storage.sync.set(parsed.sync);
                wroteSync = true;
                sayBackup("✓ Đã nhập. Đang tải lại trang Cài đặt…");
                setTimeout(() => location.reload(), 600);
            } catch (e) {
                if (!wroteSync) saveFrozen = false;            // nothing was replaced: the form is current
                sayBackup("Chrome chưa khôi phục được cài đặt. Kiểm tra dung lượng đồng bộ rồi thử lại.", true);
            }
        });
    }
    if (statusEl) {
        statusEl.textContent = "Tự động lưu";
        statusEl.classList.add("show");
    }
});

// Preview owns one playback session. Changing voice or leaving the page retires the
// response, queued browser speech and object URL together.
function bindVoicePreview({
    testBtn, testStatus, COST, bgSend, refreshLocalStatus, localVoiceSel, systemFallbackBox,
    maxRateSel, volSlider, providerSel, voiceSel, geminiKeyInput, optUseAiBox, gVoiceSel, ttsModelInput
}) {
    const LOCAL = COST.LOCAL_TTS;
    let current = null;
    function stop(message) {
        const session = current;
        if (!session) return;
        current = null;
        for (const timer of session.timers) clearTimeout(timer);
        session.system?.stopAll();
        session.audio?.pause();
        if (session.url) URL.revokeObjectURL(session.url);
        if (message != null) testStatus.textContent = message;
        testBtn.disabled = false;
    }
    window.addEventListener("pagehide", () => stop(""));
    for (const el of [providerSel, localVoiceSel, maxRateSel, systemFallbackBox, voiceSel, gVoiceSel]) {
        el?.addEventListener("change", () => stop(""));
    }
    volSlider?.addEventListener("input", () => {
        if (current?.audio) current.audio.volume = Number(volSlider.value) / 100;
    });
    testBtn.addEventListener("click", async () => {
        if (testBtn.disabled) return;
        stop();
        const session = current = { timers: [] };
        const live = () => current === session;
        const failed = () => { if (live()) stop("✕ Không phát được giọng nghe thử. Hãy kiểm tra âm thanh và thử lại."); };
        testBtn.disabled = true;
        testStatus.textContent = "Đang kiểm tra giọng đọc…";
        try {
            const P = window.CST_DUB_PLAN, E = window.CST_DUB_ENGINE, A = window.CST_DUB_AUDIO;
            const sample = [
                { en: "Now... what we need to understand is how the model processes its input.", vi: "Bây giờ, ¦ điều chúng ta cần hiểu là ¦ cách mô hình xử lý dữ liệu đầu vào.", start: 0, end: 3.6, pauses: [{ frac: 0.06, dur: 0.35, opener: true }] },
                { en: "Really?", vi: "Thật sao?", start: 4.2, end: 5, pauses: [] },
                { en: "This is a very important concept, so remember it.", vi: "Đây là một khái niệm rất quan trọng, ¦ các bạn hãy ghi nhớ nhé.", start: 5.6, end: 8.8, pauses: [] }
            ];
            const plans = sample.map((s, i) => P.planSegment({ id: "t" + i, index: i, start: s.start, end: s.end, slotEnd: s.end + 0.4, speaker: "S1", subtitleText: s.vi, speechSource: s.vi, srcText: s.en, sourcePauses: s.pauses, continuesNext: false }));
            const provider = COST.PAID_TTS && providerSel ? providerSel.value : "vieneu";
            const key = (geminiKeyInput?.value || "").trim();
            const useGemini = !!COST.PAID_TTS && (provider === "gemini" || (provider === "auto" && key && (optUseAiBox ? optUseAiBox.checked : true)));
            const max = Number(maxRateSel?.value);
            const limit = max >= 1 && max <= 2 ? max : Infinity;
            const wantsLocal = provider === "vieneu" || provider === "auto";
            const voice = localVoiceSel.value || LOCAL.defaultVoice;
            const local = wantsLocal && await refreshLocalStatus();
            if (!live()) return;
            if (local || useGemini) {
                testStatus.textContent = local ? "Đang tạo giọng VieNeu trên máy…" : "Đang tạo giọng Gemini AI…";
                const t0 = performance.now();
                const label = local ? voice : gVoiceSel.value;
                const res = await bgSend(local
                    ? { action: "synthesizeSpeech", engine: LOCAL.id, text: plans.map(p => E.plainScript(p)).join(" "), voice }
                    : { action: "synthesizeSpeech", text: E.geminiScript(plans), voice: label, model: ttsModelInput.value.trim() });
                if (!live()) return;
                if (res?.ok) {
                    const bytes = A.base64ToBytes(res.audio);
                    // Local WAV has already gone through the worker's cleanup and pause shaping.
                    const wav = /wav/i.test(res.mimeType || "") ? bytes
                        : A.encodeWav(A.prepareSpeech(A.pcm16leToFloat(bytes), res.sampleRate), res.sampleRate);
                    session.url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
                    const audio = session.audio = new Audio(session.url);
                    const sps = local ? E.createVieneuProvider({}, { localVoice: voice }).naturalSps("S1") : 1;
                    const tempo = local ? Math.max(0.95, Math.min(LOCAL.maxFloor || 1.15, (LOCAL.minSps || 4) / sps)) : 1;
                    audio.volume = Number(volSlider.value) / 100;
                    audio.preservesPitch = true;
                    audio.playbackRate = Math.min(limit, tempo);
                    audio.addEventListener("ended", () => { if (live()) stop(); }, { once: true });
                    audio.addEventListener("error", failed, { once: true });
                    await audio.play();
                    if (!live()) return;
                    const rate = audio.playbackRate.toFixed(2).replace(".", ",");
                    const elapsed = ((performance.now() - t0) / 1000).toFixed(1).replace(".", ",");
                    const duration = Number.isFinite(audio.duration)
                        ? `, dài ${(audio.duration / audio.playbackRate).toFixed(1).replace(".", ",")} giây` : "";
                    testStatus.textContent = `✓ Giọng ${label} (${local ? "VieNeu trên máy, miễn phí" : "Gemini AI"}), nhịp ${rate}×${duration}, chờ ${elapsed} giây.`;
                    return;
                }
                if (!local || res?.errorType !== "local_unavailable") {
                    stop(`✕ Chưa tạo được giọng đọc. ${res?.error || "Hãy thử lại."}`);
                    return;
                }
            }
            if (wantsLocal && systemFallbackBox?.checked === false) {
                stop("✕ Máy chủ VieNeu chưa chạy. Bạn đã tắt giọng dự phòng của trình duyệt.");
                return;
            }
            const system = E.createWebSpeechProvider(window);
            const ready = window.speechSynthesis && window.SpeechSynthesisUtterance && await system.init(voiceSel?.value);
            if (!live()) return;
            if (!ready) { stop("✕ Chưa có giọng tiếng Việt của trình duyệt. Hãy khởi động VieNeu."); return; }
            session.system = system;
            testStatus.textContent = `Đang nghe thử giọng trình duyệt ${system.voiceLabel}.`;
            const start = performance.now();
            for (const p of plans) for (const ph of p.phrases) {
                const at = (p.start + ph.offset) * 1000;
                session.timers.push(setTimeout(() => {
                    if (!live()) return;
                    try {
                        system.speak(ph.text, {
                            speaker: "S1", pitch: ph.pitchMul, rate: Math.min(limit, p.rate * ph.rateMul),
                            volume: Number(volSlider.value) / 100
                        }, { onerror: failed });
                    } catch { failed(); }
                }, Math.max(0, at - (performance.now() - start))));
            }
        } catch { failed(); }
        finally { if (live()) testBtn.disabled = false; }
    });
}

// Local video snapshots and IndexedDB segments have different units and eviction rules.
function bindCachePanel(get, send, flash) {
    const actions = {
        clearTrCache: { which: "tr", label: "bản dịch", question: "Xóa các đoạn dịch, bản lưu video, tiến độ và thuật ngữ đã học? Giọng đọc và thuật ngữ riêng được giữ lại. Xem lại có thể phát sinh phí Gemini." },
        clearAudioCache: { which: "audio", label: "giọng đọc", question: "Xóa giọng đọc đã lưu? Bản dịch và tiến độ vẫn còn. VieNeu sẽ tạo lại giọng trên máy khi cần." },
        clearReviewedVideos: { which: "reviewed", label: "bản lưu đã rà soát", question: "Chỉ xóa bản lưu YouTube thuộc đợt đã rà soát? Bản lưu mới, các đoạn dịch dùng lại và giọng đọc vẫn còn." },
        clearAllCache: { which: "all", label: "bộ nhớ đệm", question: "Xóa bản dịch, tiến độ, thuật ngữ đã học và giọng đọc? Cài đặt, thuật ngữ riêng và lịch sử chi phí vẫn còn. Xem lại có thể phát sinh phí Gemini." }
    };
    const controls = [...Object.keys(actions), "cacheRefresh"].map(get).filter(Boolean);
    const message = get("cacheMessage"), grid = get("cacheGrid");
    const format = n => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
    const bytes = n => n >= 1024 ** 3 ? `${format(n / 1024 ** 3)} GB`
        : n >= 1024 ** 2 ? `${format(n / 1024 ** 2)} MB`
        : n >= 1024 ? `${format(n / 1024)} KB` : `${n} B`;
    const valid = x => Number.isFinite(x) && x >= 0;
    const text = (id, value) => { const el = get(id); if (el) el.textContent = value; };
    const say = (line, error = false) => {
        if (!message) return;
        message.dataset.state = error ? "error" : "info";
        message.textContent = line;
    };
    function showStore(id, store) {
        const meter = get(id + "Meter");
        const ok = valid(store?.bytes) && valid(store?.count);
        const capped = ok && valid(store.maxBytes) && store.maxBytes > 0;
        const size = ok ? bytes(store.bytes) : "";
        text(id, ok ? `${format(store.count)} đoạn · ${size}${capped ? " / " + bytes(store.maxBytes) : ""}` : "Chưa đọc được dung lượng.");
        if (meter) {
            meter.hidden = !capped;
            if (capped) {
                meter.max = store.maxBytes;
                meter.value = Math.min(store.bytes, store.maxBytes);
                meter.setAttribute("aria-valuetext", `${size} trên ${bytes(store.maxBytes)}`);
            }
        }
        return ok;
    }
    function render(stats) {
        const tr = showStore("cacheTr", stats?.tr);
        const audio = showStore("cacheAudio", stats?.audio);
        const local = stats?.local, v = stats?.videos;
        const videos = valid(v?.count) && valid(v?.max) && valid(v?.fresh);
        text("cacheLocal", valid(local?.bytes) ? `Khoảng ${bytes(local.bytes)} · gồm cả thuật ngữ đã học` : "Chưa đọc được dung lượng.");
        text("cacheVideos", videos ? `${v.count} / ${v.max} video đã lưu` : "Chưa đọc được số video.");
        text("cacheReview", videos ? `Video mới chưa rà soát: ${v.fresh} / ${v.max}.` : "");
        return tr && audio && videos && valid(local?.bytes) && !stats?.partial;
    }
    let busy = false;
    async function run(id) {
        if (busy) return;
        const action = actions[id];
        if (action && !confirm(action.question)) return;
        busy = true;
        // Leave the focused control in the tab order during the request.
        for (const btn of controls) btn.setAttribute("aria-disabled", "true");
        grid?.setAttribute("aria-busy", "true");
        if (id) say(action ? "Đang xóa…" : "Đang đọc dung lượng…");
        try {
            const response = await send(action ? { action: "cacheClear", which: action.which } : { action: "cacheStats" });
            if (!response?.ok) throw Error("Cache operation failed");
            const complete = render(response);
            const done = action?.which === "reviewed" ? `Đã xóa ${response.removed || 0} bản lưu đã rà soát.`
                : action ? `Đã xóa ${action.label}.` : id ? "Đã cập nhật số liệu." : "";
            const partial = "Chưa đọc đủ số liệu. Hãy thử làm mới.";
            say(complete ? done : action ? done + " " + partial : partial, !complete);
            if (action) flash("✓ " + done);
        } catch {
            render(null);
            const error = action ? `Chưa xóa được ${action.label}. Hãy làm mới số liệu rồi thử lại.` : "Chưa đọc được dữ liệu. Hãy thử làm mới.";
            say(error, true);
            if (action) flash("⚠ " + error);
        } finally {
            for (const btn of controls) btn.setAttribute("aria-disabled", "false");
            grid?.setAttribute("aria-busy", "false");
            busy = false;
        }
    }
    for (const btn of controls) btn.addEventListener("click", () => run(btn.id));
    return run();
}
