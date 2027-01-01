// Shared player UI: the product mark, the control-bar button and the quick-menu stylesheet.
// Both players draw from here, so the button on YouTube and the button on Coursera cannot drift
// apart again. Loaded before content.js and youtube.js (see manifest.json).
(function (root) {
    "use strict";

    // The product mark, drawn inline where we own the container (menu header, popup, Settings).
    const MARK_SVG = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" aria-hidden="true" focusable="false">
        <g transform="scale(.125)"><rect width="192" height="192" rx="32" fill="#0044EC"/>
<path fill="#FFDF00" d="M127 72C140 92 131 108 124 111C77 129 92 180 140 179.5C187 179 195 126 156 111Q155 111 154 108C150 91 135 74 127 72Z"/>
<path stroke="#280483" stroke-width="11" stroke-linecap="round" d="M122.5 136H160 M122.5 154H160"/>
<path fill="#FFF" fill-rule="evenodd" d="M21.4 80C1 36 42 10 66.6 33.6C62 3 100 28 111 38C132 56 136 71 122 70C105 68 100 80 99 90C95 146 55 158 25 135C8 122 3 97 21.4 80Z
M30 73.6C41 65 67 54 62.5 45.5C51 24 16 43 30 73.6Z
M75 28C72 35 102 60 118 62C132 64 100 34 81 28Q76 26 75 28Z
M15.3 96C24 88 29 90 35 97C42 105 46 92 55 97C62 100 61 110 71 107C79 103 85 111 88 118.5L84.5 126C81 125 79 116 71 119C65 121 61 120 57 111C50 99 46 111 37 109.5C31 109 31 99 24 100.5C20 101 18 105 13.8 105Q14 99 15.3 96Z
M14.8 113.5C22 108 26 107 31 114C37 123 42 113 49 114.5C56 116 56 128 65 124C74 120 76 125 79.5 131.5L73 137C70 128 64 134 59 134C51 134 51 120 43 123C35 127 32 128 28 123C24 117 21 119 18 121Q16 118 14.8 113.5Z"/></g>
    </svg>`;

    // The same mark on a cobalt tile, for the button that sits in a player's control bar.
    // It is painted as a background image: measured on a real YouTube page, their stylesheet
    // computes an inline <svg> inside .ytp-button to width 0 and the button goes blank.
    const BTN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none">
        <g transform="scale(.125)"><rect width="192" height="192" rx="32" fill="#0044EC"/>
<path fill="#FFDF00" d="M127 72C140 92 131 108 124 111C77 129 92 180 140 179.5C187 179 195 126 156 111Q155 111 154 108C150 91 135 74 127 72Z"/>
<path stroke="#280483" stroke-width="11" stroke-linecap="round" d="M122.5 136H160 M122.5 154H160"/>
<path fill="#FFF" fill-rule="evenodd" d="M21.4 80C1 36 42 10 66.6 33.6C62 3 100 28 111 38C132 56 136 71 122 70C105 68 100 80 99 90C95 146 55 158 25 135C8 122 3 97 21.4 80Z
M30 73.6C41 65 67 54 62.5 45.5C51 24 16 43 30 73.6Z
M75 28C72 35 102 60 118 62C132 64 100 34 81 28Q76 26 75 28Z
M15.3 96C24 88 29 90 35 97C42 105 46 92 55 97C62 100 61 110 71 107C79 103 85 111 88 118.5L84.5 126C81 125 79 116 71 119C65 121 61 120 57 111C50 99 46 111 37 109.5C31 109 31 99 24 100.5C20 101 18 105 13.8 105Q14 99 15.3 96Z
M14.8 113.5C22 108 26 107 31 114C37 123 42 113 49 114.5C56 116 56 128 65 124C74 120 76 125 79.5 131.5L73 137C70 128 64 134 59 134C51 134 51 120 43 123C35 127 32 128 28 123C24 117 21 119 18 121Q16 118 14.8 113.5Z"/></g>
    </svg>`;
    const BTN_ICON_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(BTN_ICON_SVG)}`;

    const MENU_CSS = `
/* Injected into the host page, scoped to Rót Lời controls. Opaque surfaces keep
   contrast stable over moving video without a live blur filter. */
.cst-yt-menu, .cst-tr-panel {
    color-scheme:light dark;
    --cst-bg:light-dark(#F5F8FF,#0C1429);
    --cst-card:light-dark(#FFFFFF,#131F39);
    --cst-card-hover:light-dark(#ECF1FB,#1B2A49);
    --cst-soft:light-dark(#ECF1FB,#182949);
    --cst-text:light-dark(#121F40,#F4F7FF);
    --cst-text-2:light-dark(#50617D,#B8C8E7);
    --cst-muted:light-dark(#52627F,#B8C8E7);
    --cst-border:light-dark(#D4DEEF,#314568);
    --cst-control:light-dark(#71809D,#879ABA);
    --cst-accent:light-dark(#0044EC,#96BBFF);
    --cst-accent-soft:light-dark(#E4EDFF,#193465);
    --cst-warn:light-dark(#80510B,#F2C46D);
    --cst-mark:#0044EC;
    --cst-sans:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
    box-sizing:border-box; background:var(--cst-bg); color:var(--cst-text); font:13px/1.45 var(--cst-sans);
    font-variant-numeric:tabular-nums; text-shadow:none; letter-spacing:normal; text-align:left; direction:ltr;
    white-space:normal; overflow-wrap:anywhere; overscroll-behavior:contain; scrollbar-width:thin;
    border:1px solid var(--cst-border); border-radius:12px; box-shadow:0 6px 24px rgba(0,0,0,.24);
}
:is(.cst-yt-menu,.cst-tr-panel)[data-cst-theme="light"] { color-scheme:light; }
:is(.cst-yt-menu,.cst-tr-panel)[data-cst-theme="dark"] { color-scheme:dark; }
:is(.cst-yt-menu,.cst-tr-panel) * { box-sizing:border-box; }
:is(.cst-yt-menu,.cst-tr-panel) [hidden] { display:none !important; }
:is(.cst-yt-menu,.cst-tr-panel) :is(button,input,select) {
    font:inherit; font-variant-numeric:tabular-nums; text-transform:none; text-shadow:none;
    transition:background-color .14s ease,border-color .14s ease,color .14s ease;
}
:is(.cst-yt-menu,.cst-tr-panel) button { cursor:pointer; }
:is(.cst-yt-menu,.cst-tr-panel) :focus-visible { outline:2px solid var(--cst-accent); outline-offset:2px; }
:is(.cst-ytp-btn,.cst-cs-btn):focus-visible .cst-btn-badge { outline:2px solid white; outline-offset:2px; }
:is(.cst-ytp-btn,.cst-cs-btn):hover .cst-btn-badge { transform:translateY(-1px); }
:is(.cst-yt-menu,.cst-tr-panel) button:enabled:active { background:var(--cst-accent-soft); }
.cst-yt-menu { position:absolute; bottom:58px; right:12px; width:min(340px,calc(100% - 24px));
    max-height:min(600px,calc(100% - var(--cst-menu-reserve,88px))); overflow-y:auto; padding:12px 16px 16px;
    z-index:1000; user-select:none; }
.cst-menu-head, .cst-tr-head { display:flex; align-items:center; gap:8px; }
.cst-menu-mark { flex:none; width:24px; height:24px; border-radius:7px; background:transparent;
    display:flex; align-items:center; justify-content:center; }
.cst-menu-mark svg { width:24px; height:24px; display:block; }
.cst-menu-title, .cst-tr-title { flex:1; font-size:15px; font-weight:650; letter-spacing:-.2px; color:var(--cst-text); }
:is(.cst-yt-menu,.cst-tr-panel) .cst-menu-x { background:none; border:0; color:var(--cst-muted);
    font-size:15px; line-height:1; min-width:32px; min-height:32px; padding:4px; border-radius:8px; }
:is(.cst-yt-menu,.cst-tr-panel) .cst-menu-x:hover { color:var(--cst-text); background:var(--cst-card-hover); }
.cst-sec { display:flex; align-items:center; gap:12px; margin:12px 0 8px; }
.cst-sec-title { font-size:14px; font-weight:650; color:var(--cst-text); }
.cst-sec::after { content:""; flex:1; height:1px; background:var(--cst-border); }
.cst-row { display:flex; align-items:center; gap:8px; width:100%; text-align:left; padding:8px 10px;
    border:1px solid var(--cst-border); border-radius:8px; background:var(--cst-card); color:var(--cst-text);
    margin-bottom:8px; }
.cst-yt-menu .cst-row:hover { background:var(--cst-card-hover); }
.cst-yt-menu .cst-row[aria-disabled="true"] { color:var(--cst-muted); cursor:progress; }
.cst-row-label { flex:1; font-weight:600; }
.cst-row-sub { display:block; font-weight:400; font-size:12px; color:var(--cst-text-2); margin-top:2px; }
.cst-kbd { font-size:12px; color:var(--cst-text-2); border:1px solid var(--cst-border);
    background:var(--cst-soft); border-radius:4px; padding:2px 6px; }
.cst-sw { flex:none; width:36px; height:20px; border-radius:10px; background:var(--cst-control);
    position:relative; transition:background-color .15s ease; }
.cst-sw::after { content:""; position:absolute; top:2px; left:2px; width:16px; height:16px;
    border-radius:50%; background:var(--cst-card); transition:transform .16s ease; }
.cst-row[aria-checked="true"] .cst-sw { background:var(--cst-accent); }
.cst-row[aria-checked="true"] .cst-sw::after { transform:translateX(16px); }
.cst-field { padding-bottom:8px; }
.cst-field-label { font-size:12px; font-weight:550; color:var(--cst-text-2); margin-bottom:4px; }
.cst-seg { display:flex; gap:4px; padding:4px; border-radius:8px; background:var(--cst-soft); }
.cst-seg + .cst-row { margin:8px 0 0; }
.cst-seg button { flex:1; min-height:32px; padding:4px; border-radius:6px; border:none;
    background:none; color:var(--cst-text-2); }
.cst-seg button:hover { color:var(--cst-text); }
.cst-yt-menu .cst-seg button[aria-pressed="true"] { background:var(--cst-card); color:var(--cst-accent);
    font-weight:600; box-shadow:0 1px 3px rgba(0,0,0,.12); }
.cst-select, .cst-tr-search { width:100%; min-width:0; min-height:36px; padding:7px 10px; border-radius:8px;
    border:1px solid var(--cst-control); background:var(--cst-card); color:var(--cst-text); }
.cst-select { cursor:pointer; }
.cst-select:hover, .cst-tr-search:hover { border-color:var(--cst-accent); }
.cst-select option, .cst-select optgroup { background:var(--cst-card); color:var(--cst-text); }
.cst-note-line, .cst-health[data-warn="1"] { color:var(--cst-warn); font-size:12px; }
.cst-health { display:block; margin-top:4px; font-size:12px; color:var(--cst-text-2); }
.cst-menu-foot { display:flex; gap:8px; margin-top:8px; padding-top:12px; border-top:1px solid var(--cst-border); }
.cst-menu-foot button, .cst-step button, .cst-tr-panel .cst-tr-act {
    border-radius:8px; border:1px solid var(--cst-border); color:var(--cst-text);
    background:var(--cst-card); min-height:32px; font-weight:550; padding:6px 8px;
}
.cst-menu-foot button { flex:1; min-height:36px; }
.cst-menu-foot button:hover, .cst-tr-panel .cst-tr-act:hover, .cst-step button:hover {
    background:var(--cst-card-hover); border-color:var(--cst-control);
}
.cst-field:has(> .cst-step) { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.cst-field:has(> .cst-step) .cst-field-label { margin:0; }
.cst-step { min-width:min(148px,70%); display:flex; align-items:center; gap:8px; }
.cst-yt-menu .cst-step button { flex:none; min-width:40px; font-weight:600; }
.cst-yt-menu .cst-step button:disabled { opacity:.5; cursor:default; }
.cst-step-val { flex:1; text-align:center; font-weight:600; }
.cst-range-head { display:flex; align-items:baseline; justify-content:space-between; }
.cst-range-head .cst-field-label { margin-bottom:0; }
.cst-range-val { color:var(--cst-text-2); font-size:12px; }
.cst-range { appearance:none; width:100%; height:28px; margin:0; padding:0; cursor:pointer;
    background:linear-gradient(to right,var(--cst-accent) var(--cst-fill,50%),var(--cst-control) var(--cst-fill,50%)) center/100% 4px no-repeat; }
.cst-range::-webkit-slider-thumb { appearance:none; width:16px; height:16px; border-radius:50%;
    background:var(--cst-card); border:2px solid var(--cst-accent); }
.cst-range::-moz-range-thumb { width:12px; height:12px; border-radius:50%; background:var(--cst-card); border:2px solid var(--cst-accent); }

/* The player box, not the browser viewport, limits both overlays. Short embeds
   can scroll their controls independently of the transcript results. */
.cst-tr-panel { position:absolute; top:12px; right:12px; bottom:68px;
    width:min(392px,max(320px,44%),calc(100% - 24px)); overflow-y:auto;
    display:flex; flex-direction:column; gap:8px; padding:12px; z-index:62; user-select:text; }
.cst-tr-panel > :not(.cst-tr-list) { flex-shrink:0; }
/* When switching to controls, keep the search and scroll position behind them. */
.cst-tr-panel:has(~ .cst-yt-menu:not([data-cst-leaving])) { visibility:hidden; }
.cst-tr-panel :is(.cst-tr-act,.cst-tr-search,.cst-tr-row), .cst-yt-menu :is(button,input,select) { scroll-margin:6px; }
.cst-tr-actions { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
.cst-tr-panel .cst-tr-act { min-width:0; font-size:12px; }
.cst-tr-actions .cst-tr-act { flex:1 1 auto; }
.cst-tr-panel .cst-tr-follow[aria-pressed="true"] {
    background:var(--cst-accent-soft); color:var(--cst-accent); border-color:var(--cst-accent);
}
.cst-tr-panel .cst-tr-follow[data-resume="true"] { border-color:var(--cst-control); }
.cst-tr-search::placeholder { color:var(--cst-muted); opacity:1; }
.cst-tr-list { flex:1; min-height:100px; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; }
.cst-tr-panel .cst-tr-row { position:relative; display:flex; gap:8px; width:100%; text-align:left; padding:8px;
    border:0; border-left:3px solid transparent; border-radius:0 8px 8px 0;
    background:none; color:var(--cst-text); cursor:pointer; transition:background-color .14s ease; }
.cst-tr-panel .cst-tr-row:hover { background:var(--cst-card-hover); }
.cst-tr-panel .cst-tr-row:focus-visible { outline-offset:-2px; }
.cst-tr-panel .cst-tr-row[data-cst-now="1"] { background:var(--cst-accent-soft); border-left-color:var(--cst-accent); }
.cst-tr-time { flex:none; min-width:40px; font-size:12px; color:var(--cst-muted); padding-top:2px; }
.cst-tr-row[data-cst-now="1"] .cst-tr-time { color:var(--cst-accent); font-weight:600; }
.cst-tr-text { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; overflow-wrap:anywhere; }
.cst-tr-vi { font-size:14px; line-height:1.5; }
.cst-tr-en { font-size:13px; line-height:1.45; color:var(--cst-text-2); }
.cst-tr-row mark { background:light-dark(#F5DDA7,#63431F); color:var(--cst-text); border-radius:2px; padding:0; }
.cst-tr-meta { font-size:12px; color:var(--cst-muted); margin-top:-4px; }
.cst-tr-panel .cst-tr-term { align-items:center; }
.cst-tr-confidence { font-size:12px; color:var(--cst-muted); }
.cst-tr-help { line-height:1.45; margin-top:0; }
.cst-tr-empty { padding:16px 4px; color:var(--cst-text-2); text-align:center; }
@media (forced-colors: active) {
    .cst-sw { border:1px solid ButtonText; }
    .cst-sw::after { background:ButtonText; top:1px; }
    .cst-row[aria-checked="true"] .cst-sw, .cst-tr-panel .cst-tr-row[data-cst-now="1"],
    :is(.cst-yt-menu,.cst-tr-panel) button[aria-pressed="true"] { outline:1px solid Highlight; outline-offset:-2px; }
    .cst-range, .cst-range::-webkit-slider-thumb { appearance:auto; }
}
/* ---- Motion: short and soft, and none at all for "reduce motion" ---- */
@keyframes cst-pop-in { from { opacity:0; transform:translateY(8px) scale(.985); } to { opacity:1; transform:none; } }
@keyframes cst-pop-out { from { opacity:1; transform:none; } to { opacity:0; transform:translateY(6px) scale(.99); } }
@keyframes cst-slide-in { from { opacity:0; transform:translateX(14px); } to { opacity:1; transform:none; } }
@keyframes cst-slide-out { from { opacity:1; transform:none; } to { opacity:0; transform:translateX(10px); } }
.cst-yt-menu { transform-origin:bottom right; animation:cst-pop-in .2s cubic-bezier(.16,1,.3,1) both; }
.cst-yt-menu[data-cst-leaving] { animation:cst-pop-out .13s ease-in both; pointer-events:none; }
.cst-tr-panel { animation:cst-slide-in .24s cubic-bezier(.16,1,.3,1) both; }
.cst-tr-panel[data-cst-leaving] { animation:cst-slide-out .15s ease-in both; pointer-events:none; }
@media (prefers-reduced-motion: reduce) {
    .cst-yt-menu, .cst-tr-panel, .cst-yt-menu[data-cst-leaving], .cst-tr-panel[data-cst-leaving] { animation:none !important; }
    .cst-yt-menu *, .cst-yt-menu *::after, .cst-tr-panel *, .cst-btn-badge { transition:none !important; }
    :is(.cst-ytp-btn,.cst-cs-btn):hover .cst-btn-badge { transform:none; }
}
`;

    // A long-lived video tab may outlive its settings page. Read the adapter's
    // startup theme until a newer sync event arrives, including a reset to auto.
    let updatedTheme;
    const currentTheme = initial => updatedTheme || initial || "auto";
    root.chrome?.storage?.onChanged?.addListener?.((changes, area) => {
        if (area !== "sync" || !changes.uiTheme) return;
        updatedTheme = changes.uiTheme.newValue || "auto";
        if (!root.document?.querySelectorAll) return;
        for (const panel of root.document.querySelectorAll(".cst-yt-menu, .cst-tr-panel")) {
            if (!panel.dataset.cstLeaving) panel.dataset.cstTheme = updatedTheme;
        }
    });

    const styleBorn = Date.now();
    function napCss(doc) {
        if (!doc?.getElementById) return;
        // Reload can leave the previous stylesheet in an open tab. Update it once,
        // and never let a retiring content script replace newer CSS.
        const existing = doc.getElementById("cst-yt-menu-css");
        if (existing && (existing.tagName.toLowerCase() !== "style" || Number(existing.dataset.cstBorn || 0) >= styleBorn)) return;
        const st = existing || doc.createElement("style");
        st.id = "cst-yt-menu-css";
        st.dataset.cstBorn = String(styleBorn);
        st.textContent = MENU_CSS;
        if (!existing) (doc.head || doc.documentElement).appendChild(st);
    }

    // The badge inside the button: accent square, the mark painted on it, a status dot on top.
    function badgeCss(size) {
        return `width:${size}px;height:${size}px;border-radius:8px;background-color:#0044EC;` +
            `background-image:url("${BTN_ICON_URL}");background-repeat:no-repeat;background-position:center;` +
            `background-size:${Math.round(size * 0.88)}px ${Math.round(size * 0.88)}px;` +
            `box-shadow:0 1px 3px rgba(0,0,0,.18);` +
            `transition:transform .14s ease, background-color .14s ease;`;
    }

    function dotCss(size) {
        return `display:none;position:absolute;top:${Math.round(size * 0.17)}px;right:${Math.round(size * 0.17)}px;` +
            `width:8px;height:8px;border-radius:50%;background:#22C55E;border:1.5px solid #0C1429;` +
            `box-sizing:border-box;`;
    }

    // doc: the document to build in. size: the badge's side in px (the control bars differ).
    function taoNut(doc, { size = 30, title = "", className = "", onClick, onDblClick } = {}) {
        napCss(doc);
        const btn = doc.createElement("button");
        btn.setAttribute("aria-haspopup", "dialog");
        btn.setAttribute("aria-expanded", "false");
        btn.type = "button";
        if (className) btn.className = className;
        btn.setAttribute("title", title);
        btn.setAttribute("aria-label", title);
        btn.style.cssText = "position:relative;display:inline-flex;align-items:center;justify-content:center;" +
            "cursor:pointer;border:none;background:transparent;padding:0;flex-shrink:0;";
        const badge = doc.createElement("div");
        badge.className = "cst-btn-badge";
        badge.style.cssText = badgeCss(size);
        const dot = doc.createElement("span");
        dot.className = "cst-btn-dot";
        dot.style.cssText = dotCss(size);
        btn.appendChild(badge);
        btn.appendChild(dot);
        if (onClick) btn.addEventListener("click", e => {
            e.stopPropagation();
            e.preventDefault();
            onClick(e);
            if (btn.getAttribute("aria-expanded") !== "true") return;
            // An exiting menu can still be in the DOM on a fast second click.
            const menu = [...doc.querySelectorAll(".cst-yt-menu")].find(el => !el.dataset.cstLeaving);
            if (!menu) return;
            menu.dataset.cstTheme = currentTheme(menu.dataset.cstTheme);
            if (!menu.contains(doc.activeElement)) menu.querySelector(".cst-row")?.focus();
        });
        if (onDblClick) btn.addEventListener("dblclick", e => { e.stopPropagation(); e.preventDefault(); onDblClick(e); });
        return btn;
    }

    // Two states only, the same two the popup shows: amber while it works, green while it is on.
    // What exactly is on goes in the title, where a screen reader can read it.
    function datTrangThai(btn, { busy = false, on = false, title = "" } = {}) {
        if (!btn) return;
        const badge = btn.querySelector(".cst-btn-badge");
        const dot = btn.querySelector(".cst-btn-dot");
        btn.dataset.cstOn = on ? "1" : "0";
        btn.setAttribute("aria-pressed", String(!!on));
        btn.setAttribute("aria-busy", String(!!busy));
        if (title) {
            btn.setAttribute("title", title);
            btn.setAttribute("aria-label", title);
        }
        if (dot) {
            const mau = busy ? "#E8B84B" : on ? "#22C55E" : null;
            dot.style.display = mau ? "block" : "none";
            if (mau) dot.style.backgroundColor = mau;
        }
        if (badge) badge.style.backgroundColor = on ? "#FFDF00" : "#0044EC";
    }

    // A section heading inside the quick menu ("Phụ đề", "Giọng đọc")
    function buildSection(doc, title) {
        const h = doc.createElement("div");
        h.className = "cst-sec";
        h.setAttribute("role", "heading");
        h.setAttribute("aria-level", "3");
        const t = doc.createElement("span");
        t.className = "cst-sec-title";
        t.textContent = title;
        h.appendChild(t);
        return h;
    }

    // [-] value [+] for a number the viewer nudges often (subtitle size). get() reads the current
    // value, set(n) stores it; the stepper clamps and redraws itself.
    function buildStepper(doc, { label, get, set, min, max, step, format }) {
        const box = doc.createElement("div");
        box.className = "cst-field";
        const head = doc.createElement("div");
        head.className = "cst-field-label";
        head.textContent = label;
        box.appendChild(head);
        const row = doc.createElement("div");
        row.className = "cst-step";
        const minus = doc.createElement("button");
        const plus = doc.createElement("button");
        const val = doc.createElement("span");
        val.className = "cst-step-val";
        val.setAttribute("aria-live", "polite");
        minus.type = plus.type = "button";
        minus.textContent = "A−";
        plus.textContent = "A+";
        minus.setAttribute("aria-label", `Giảm ${label.toLowerCase()}`);
        plus.setAttribute("aria-label", `Tăng ${label.toLowerCase()}`);
        row.appendChild(minus);
        row.appendChild(val);
        row.appendChild(plus);
        box.appendChild(row);
        const refresh = () => {
            const n = Number(get());
            const text = format ? format(n) : String(n);
            if (val.textContent !== text) val.textContent = text;
            minus.disabled = n <= min;
            plus.disabled = n >= max;
        };
        const nudge = dir => {
            const n = Math.min(max, Math.max(min, Math.round((Number(get()) + dir * step) / step) * step));
            Promise.resolve(set(n)).then(refresh, refresh);
            refresh();
        };
        minus.addEventListener("click", () => nudge(-1));
        plus.addEventListener("click", () => nudge(1));
        refresh();
        return { el: box, refresh };
    }

    // A labelled range input that stores on release and shows its value while dragging.
    function buildSlider(doc, { label, get, set, min, max, step, format }) {
        const box = doc.createElement("div");
        box.className = "cst-field";
        const head = doc.createElement("div");
        head.className = "cst-range-head";
        const name = doc.createElement("span");
        name.className = "cst-field-label";
        name.textContent = label;
        const val = doc.createElement("span");
        val.className = "cst-range-val";
        head.appendChild(name);
        head.appendChild(val);
        const input = doc.createElement("input");
        input.type = "range";
        input.className = "cst-range";
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        input.setAttribute("aria-label", label);
        box.appendChild(head);
        box.appendChild(input);
        const show = n => {
            const text = format ? format(n) : String(n);
            if (val.textContent === text) return;
            val.textContent = text;
            input.setAttribute("aria-valuetext", text);
            // the filled part of the track: drawn by us, so it matches the theme in light and dark
            const fill = `${Math.round((n - min) / Math.max(1e-9, max - min) * 100)}%`;
            if (input.style.setProperty) input.style.setProperty("--cst-fill", fill);
        };
        const refresh = () => {
            if (doc.activeElement === input) return;          // do not yank the thumb mid-drag
            const n = Number(get());
            if (input.value !== String(n)) input.value = String(n);
            show(n);
        };
        input.addEventListener("input", () => show(Number(input.value)));
        input.addEventListener("change", () => set(Number(input.value)));
        refresh();
        return { el: box, refresh, input };
    }

    // Close transient surfaces when an SPA reuses the same player for a new
    // lesson. Ignore timestamps and other query changes within a single video.
    function viewGuard() {
        const location = root.location;
        const path = location?.pathname;
        const videoId = () => /(?:^|[?&])v=([^&]+)/.exec(location?.search || "")?.[1];
        const original = videoId();
        const runtime = root.chrome?.runtime;
        const id = runtime?.id;
        return () => {
            try {
                return (!id || runtime.id === id) && location?.pathname === path && videoId() === original;
            } catch { return false; }
        };
    }

    // Both menu builders attach this group before replacing their final child
    // order. The next microtask sees the mounted menu, including shortcut opens.
    function menuLifecycle(doc, group) {
        const current = viewGuard();
        let menu;
        Promise.resolve().then(() => {
            menu = group.closest?.(".cst-yt-menu");
            if (!menu || menu.dataset.cstLeaving || menu.isConnected === false) return;
            menu.dataset.cstTheme = currentTheme(menu.dataset.cstTheme);
            const bottom = parseFloat(menu.style.bottom) || 58;
            menu.style.setProperty?.("--cst-menu-reserve", (bottom + 12) + "px");
            if (!menu.contains(doc.activeElement)) menu.querySelector(".cst-row")?.focus();
            // Preserve native controls and menu Tab/Esc, without also seeking
            // the host video when an arrow key adjusts a range or voice.
            const keepLocal = e => {
                if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key !== "Escape" && e.key !== "Tab") e.stopPropagation();
            };
            menu.addEventListener("keydown", keepLocal);
            menu.addEventListener("keyup", keepLocal);
        });
        // Reuse the existing refresh cadence. The host's close handler also
        // retires its timer, document handlers and subtitle layout reservation.
        return () => {
            if (!menu || menu.dataset.cstLeaving) return;
            if (menu.isConnected !== false && current()) return;
            const active = doc.activeElement;
            if (menu.cstDong) menu.cstDong();
            else menu.remove();
            if (active?.isConnected && !menu.contains(active)) active.focus?.({ preventScroll: true });
            menu = null;
        };
    }

    // The two volume sliders every dubbing viewer reaches for: the Vietnamese voice, and how far the
    // original is turned down under it. Same storage keys and ranges as the Settings page;
    // dubbing.js's storage listener applies a change while the voice is playing.
    function buildVolumeControls(doc) {
        const vol = { dubVolume: 1, dubDuck: 0.2 };
        const pct = n => `${Math.round(n)}%`;
        const store = obj => { try { return chrome.storage.sync.set(obj); } catch (e) { return null; } };
        const box = doc.createElement("div");
        const voice = buildSlider(doc, {
            label: "Âm lượng giọng", min: 40, max: 100, step: 5, format: pct,
            get: () => Math.round(vol.dubVolume * 100),
            set: n => { vol.dubVolume = n / 100; return store({ dubVolume: vol.dubVolume }); }
        });
        const duck = buildSlider(doc, {
            label: "Tiếng gốc khi đọc", min: 0, max: 60, step: 5, format: n => (n ? pct(n) : "tắt hẳn"),
            get: () => Math.round(vol.dubDuck * 100),
            set: n => { vol.dubDuck = n / 100; return store({ dubDuck: vol.dubDuck }); }
        });
        box.appendChild(voice.el);
        box.appendChild(duck.el);
        const checkMenu = menuLifecycle(doc, box);
        const refresh = () => { checkMenu(); voice.refresh(); duck.refresh(); };
        try {
            chrome.storage.sync.get({ dubVolume: 1, dubDuck: 0.2 }, r => {
                const L = root.CST_DUB && root.CST_DUB.level;
                vol.dubVolume = L ? L(r && r.dubVolume, 1) : Number(r && r.dubVolume) || 1;
                vol.dubDuck = L ? L(r && r.dubDuck, 0.2) : Number(r && r.dubDuck);
                refresh();
            });
        } catch (e) { /* no extension context */ }
        return { el: box, refresh };
    }

    // Remove a menu or panel after a short exit animation. Marked data-cst-leaving at once, so a
    // lookup for "the open menu" can skip it; removed right away where there is no animation to
    // wait for (reduced motion, or a test harness without matchMedia).
    function dismiss(el) {
        if (!el || el.dataset.cstLeaving) return;
        const w = typeof window !== "undefined" ? window : null;
        const still = !w || !w.matchMedia || w.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (still) { el.remove(); return; }
        el.inert = true;
        el.dataset.cstLeaving = "1";
        setTimeout(() => el.remove(), 170);
    }

    // Tab and Shift+Tab go round inside an open quick menu instead of falling behind the player.
    // Every focusable control counts, the range sliders too (the YouTube menu listed buttons and
    // selects only, so Tab left from the volume slider; the Coursera menu had no loop at all).
    // Returns true when it moved the focus.
    function trapTab(menu, e, doc) {
        const d = doc || (typeof document !== "undefined" ? document : null);
        if (!d || e.key !== "Tab" || !menu.contains(d.activeElement)) return false;
        const items = [...menu.querySelectorAll("button, select, input, textarea, [tabindex]:not([tabindex='-1'])")]
            .filter(x => !x.disabled && x.getAttribute("aria-disabled") !== "true" && !x.hidden && x.getClientRects().length > 0);
        if (!items.length) return false;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); return true; }
        if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); return true; }
        return false;
    }

    root.CST_PLAYER_UI = { MARK_SVG, BTN_ICON_SVG, BTN_ICON_URL, MENU_CSS, currentTheme, viewGuard, napCss, taoNut, datTrangThai, buildStepper, buildSlider, buildVolumeControls, buildSection, dismiss, trapTab };
})(typeof window !== "undefined" ? window : globalThis);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.CST_PLAYER_UI;
