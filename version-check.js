// ============================================================
// PHÁT HIỆN TIỆN ÍCH CHƯA ĐƯỢC NẠP LẠI SAU KHI CẬP NHẬT FILE
//
// Với tiện ích cài từ thư mục (unpacked), Chrome chỉ nạp lại service worker,
// manifest và content script khi bấm "Tải lại" trong chrome://extensions.
// Trang Cài đặt và popup thì đọc thẳng file trên đĩa. Hai bên có thể lệch phiên
// bản: trang Cài đặt mới nhưng tab YouTube vẫn chạy mã cũ (ví dụ nút Cài đặt cũ
// còn tự mở chrome-extension:// từ trang web -> ERR_BLOCKED_BY_CLIENT).
// So phiên bản ĐANG CHẠY (manifest trong bộ nhớ Chrome) với phiên bản của FILE
// (nhãn trên trang); lệch thì báo rõ và cho nạp lại bằng một nút.
//
// Feature PRs do not bump the version, so checkBuild() compares commits instead:
// build-stamp.js on disk (written by tools/git-autoupdate.js) against the stamp
// the background loaded at Chrome start (buildStamp route in background.js).
// ============================================================
(function (root) {
    "use strict";

    function diskVersion(doc, selector) {
        const el = doc.querySelector(selector);
        return el ? ((el.textContent.match(/v(\d+(?:\.\d+)+)/) || [])[1] || "") : "";
    }

    function loadedVersion(chromeApi) {
        try { return chromeApi.runtime.getManifest().version || ""; } catch (e) { return ""; }
    }

    // Shows the reload warning above the content. loadedText and diskText complete the sentence.
    function showStale(doc, chromeApi, mountSelector, loadedText, diskText) {
        const message = `Chrome đang chạy ${loadedText}. Trên máy đã có ${diskText}. ` +
            "Nạp lại Charlie để dùng bản mới.";
        const existing = doc.querySelector(".cst-stale-warning");
        if (existing) {
            if (existing.firstElementChild && existing.firstElementChild.textContent !== message) existing.firstElementChild.textContent = message;
            return;
        }
        const mount = doc.querySelector(mountSelector) || doc.body;
        const box = doc.createElement("div");
        box.className = "cst-stale-warning";
        box.setAttribute("role", "alert");
        box.style.cssText = "margin:0 0 14px;padding:12px 14px;border-radius:8px;border:1px solid #d97706;background:rgba(217,119,6,.12);color:inherit;font-size:13px;line-height:1.5";
        const msg = doc.createElement("div");
        msg.textContent = message;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.textContent = "Nạp lại tiện ích ngay";
        btn.style.cssText = "margin-top:8px;padding:8px 12px;border-radius:6px;border:0;background:var(--ui-accent,#A64428);color:var(--ui-on-accent,#fff);font-weight:600;cursor:pointer";
        const hint = doc.createElement("div");
        hint.style.cssText = "margin-top:6px";
        // No F5: background.js reinjectOpenTabs pushes the new code into open YouTube / Coursera tabs
        hint.textContent = "Trang này sẽ đóng. YouTube và Coursera tự nhận bản mới, không cần tải lại trang.";
        // Safe on an unpacked install, which always has developer mode on (probe: docs/DANGER.md §3)
        btn.addEventListener("click", async () => {
            try { await chromeApi.runtime.reload(); } catch {
                hint.textContent = "Không thể tự nạp lại. Mở chrome://extensions, bấm mũi tên tròn trên thẻ Charlie Vietsub. Không gỡ tiện ích để giữ cài đặt.";
            }
        });
        box.append(msg, btn, hint);
        mount.prepend(box);
    }

    // Trả về { stale, loaded, disk } hoặc null khi không chạy trong tiện ích
    function check(doc, chromeApi, badgeSelector, mountSelector, diskOverride) {
        const loaded = loadedVersion(chromeApi);
        if (!loaded) return null;
        const disk = diskOverride || diskVersion(doc, badgeSelector);
        const stale = !!(disk && loaded !== disk);
        const badge = doc.querySelector(badgeSelector);
        if (badge && diskOverride) {
            badge.textContent = (badge.textContent.startsWith("Phiên bản") ? "Phiên bản v" : "v") + disk;
            badge.title = "";
        }
        if (stale) showStale(doc, chromeApi, mountSelector, `bản ${loaded}`, `bản ${disk}`);
        else if (disk) doc.querySelector(".cst-stale-warning")?.remove?.();
        return { stale, loaded, disk };
    }

    // "2026-10-25T09:14:28+00:00" -> "09:14 25/10/2026" theo giờ của máy
    function stampLabel(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return "";
        return d.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
    }

    // Commit trên đĩa so với commit mà Chrome đã nạp lúc khởi động. diskStamp mặc định là
    // build-stamp.js mà trang vừa nạp; không có (bản cài không dùng git) thì chỉ so phiên bản.
    async function checkBuild(doc, chromeApi, badgeSelector, mountSelector, diskStamp = root && root.CST_STAMP) {
        if (!diskStamp || !diskStamp.commit) return check(doc, chromeApi, badgeSelector, mountSelector, diskStamp && diskStamp.version);
        let loadedStamp = null;
        try {
            // Bản tiện ích cũ (chưa có route buildStamp) không trả lời: coi như chưa có dấu commit
            const reply = await chromeApi.runtime.sendMessage({ action: "buildStamp" });
            loadedStamp = (reply && reply.stamp) || null;
        } catch (e) { loadedStamp = null; }
        const installed = loadedVersion(chromeApi);
        const version = diskStamp.version || diskVersion(doc, badgeSelector) || installed;
        const badge = doc.querySelector(badgeSelector);
        if (badge) {
            const when = stampLabel(diskStamp.committedAt);
            // Trang Cài đặt có nhãn dài "Phiên bản vX · ..."; popup chỉ có "vX" trong thẻ nhỏ
            if ((badge.textContent || "").startsWith("Phiên bản")) badge.textContent = `Phiên bản v${version} · commit ${diskStamp.commit} · cập nhật ${when}`;
            else badge.textContent = `v${version}`;
            badge.title = `Commit ${diskStamp.commit}, cập nhật ${when}`;
        }
        const loaded = loadedStamp ? loadedStamp.commit : "";
        const stale = loaded !== diskStamp.commit || !!(version && installed && version !== installed);
        if (stale) {
            const loadedText = loaded ? `bản ${installed}, commit ${loaded}` : "bản cũ (chưa có dấu commit)";
            showStale(doc, chromeApi, mountSelector, loadedText, `bản ${version}, commit ${diskStamp.commit}`);
        } else doc.querySelector(".cst-stale-warning")?.remove?.();
        return { stale, loaded, disk: diskStamp.commit };
    }

    // Re-read files without evaluating JavaScript; an already-open settings page must see new commits.
    function watch(doc, chromeApi, badgeSelector, mountSelector) {
        if (!chromeApi.runtime.id || !root.fetch || !chromeApi.runtime.getURL) {
            return checkBuild(doc, chromeApi, badgeSelector, mountSelector);
        }
        // A missing or malformed optional Git stamp must not discard a readable manifest.
        const readStamp = async () => {
            try {
                const reply = await root.fetch(chromeApi.runtime.getURL("build-stamp.js"), { cache: "no-store" });
                const match = reply.ok && (await reply.text()).match(/const info = (\{[^\n]+\});/);
                return match ? JSON.parse(match[1]) : null;
            } catch { return null; }
        };
        let busy = false, checked = false;
        const refresh = async () => {
            if (busy) return;
            busy = true;
            try {
                const [stamp, manifestReply] = await Promise.all([
                    readStamp(),
                    root.fetch(chromeApi.runtime.getURL("manifest.json"), { cache: "no-store" })
                ]);
                const manifest = await manifestReply.json();
                if (!manifestReply.ok || !manifest.version) throw new Error("Missing manifest version");
                await checkBuild(doc, chromeApi, badgeSelector, mountSelector, { ...stamp, version: manifest.version });
                checked = true;
            } catch {
                // A temporary read failure must not clear a previously verified warning.
                if (!checked) await checkBuild(doc, chromeApi, badgeSelector, mountSelector);
            } finally { busy = false; }
        };
        refresh();
        const timer = root.setInterval(refresh, 15000);
        root.addEventListener("focus", refresh);
        root.addEventListener("pagehide", () => {
            root.clearInterval(timer);
            root.removeEventListener("focus", refresh);
        }, { once: true });
    }

    const api = { diskVersion, loadedVersion, check, checkBuild, watch, stampLabel };
    if (typeof module === "object" && module.exports) module.exports = api;
    if (root) root.CST_VERSION_CHECK = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
