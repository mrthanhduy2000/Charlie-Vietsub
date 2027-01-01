// Giao diện Sáng / Tối cho bảng điều khiển và trang Cài đặt.
//   "auto"  : theo cài đặt của máy (mặc định, giống trước đây)
//   "light" : luôn sáng, kể cả khi máy đang ở chế độ tối
//   "dark"  : luôn tối
// Áp dụng NGAY khi trang mở (đọc từ bộ nhớ của chính trang) để không bị nháy sáng rồi tối;
// sau đó đồng bộ với cài đặt đã lưu để hai trang luôn giống nhau.
(function () {
    const KEY = "cstUiTheme";
    const apply = t => {
        const el = document.documentElement;
        if (t === "light" || t === "dark") el.setAttribute("data-theme", t);
        else el.removeAttribute("data-theme");
    };
    const normalize = t => t === "light" || t === "dark" ? t : "auto";
    let current = "auto", revision = 0, pending = false;
    let writes = Promise.resolve();
    const display = (t, persist) => {
        current = normalize(t);
        apply(current);
        if (persist) {
            try { localStorage.setItem(KEY, current); } catch { /* Chrome sync still works. */ }
        }
    };
    try { current = normalize(localStorage.getItem(KEY)); } catch { /* Use the system preference. */ }
    apply(current);

    // Keep the chosen appearance for this session, even when Chrome is offline or over quota.
    function set(value) {
        const id = ++revision, theme = normalize(value);
        pending = true;
        display(theme, false);
        writes = writes.then(async () => {
            if (id !== revision) return false;
            try {
                await chrome.storage.sync.set({ uiTheme: theme });
                if (id === revision) display(theme, true);
                return true;
            } catch {
                return false;
            } finally {
                if (id === revision) pending = false;
            }
        });
        return writes;
    }

    try {
        chrome.storage.sync.get({ uiTheme: "auto" }, r => {
            if (chrome.runtime?.lastError || revision) return;
            display(r?.uiTheme, true);
        });
        chrome.storage.onChanged.addListener((c, area) => {
            if (area !== "sync" || !c.uiTheme || pending) return;
            revision++;
            display(c.uiTheme.newValue, true);
        });
    } catch { /* Keep the locally applied theme. */ }

    window.CST_THEME = { get: () => current, set, apply };
})();
