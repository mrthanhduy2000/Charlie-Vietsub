// Remember only the last explicit connection check on this device. Never replay
// a paid request on page load or copy credentials, samples or errors to local.
(() => {
    const slot = "geminiLastCheck";
    const fingerprint = async (key, model) => {
        const bytes = new TextEncoder().encode(JSON.stringify([key.trim(), model || "auto"]));
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
    };
    async function remember(key, model, ok) {
        try {
            if (!key.trim()) return;
            const id = await fingerprint(key, model);
            await chrome.storage.local.set({ [slot]: { id, ok: !!ok } });
        } catch { /* A failed cache write must not invalidate a saved key. */ }
    }
    async function read(key, model) {
        try {
            if (!key.trim()) return null;
            const record = (await chrome.storage.local.get(slot))[slot];
            if (typeof record?.ok === "boolean" && record.id === await fingerprint(key, model)) return record.ok;
        } catch { /* The saved credential and its verification are independent. */ }
        return null;
    }
    window.CST_GEMINI_CHECK = { read, remember, slot };
})();
