// ============================================================
// BỘ NHỚ ĐỆM BỀN VỮNG (L1 RAM -> L2 IndexedDB) CHO BẢN DỊCH & AUDIO
//
// Chạy trong service worker (background.js). Sống qua: tải lại extension,
// khởi động lại trình duyệt, service worker bị Chrome tắt khi rảnh.
//
// - Khóa = SHA-256 của mọi thứ quyết định kết quả (phiên bản prompt/chiến
//   lược, model, giọng, văn bản đã chuẩn hóa, ngữ cảnh...). Không dùng mã
//   video làm khóa -> cùng một câu ở video khác vẫn dùng lại được.
// - Mỗi kho có PHIÊN BẢN riêng: đổi prompt/giọng/kiểu đọc thì tăng số
//   phiên bản, bản ghi cũ tự thành "không khớp" và bị dọn dần.
// - Giới hạn dung lượng, xóa mục ÍT DÙNG GẦN ĐÂY NHẤT (LRU) khi vượt.
// - Dữ liệu và thông tin phụ (kích thước, lần dùng cuối) để ở hai kho
//   riêng: cập nhật "lần dùng cuối" không phải ghi lại cả file audio.
// - AN TOÀN KHI LỖI: IndexedDB hỏng / bị chặn / quá chậm thì coi như "không
//   có trong kho" và tiếp tục gọi API. Kho đệm không bao giờ làm hỏng việc dịch.
// ============================================================
(function (root) {
    "use strict";

    const DB_NAME = "cst-cache";
    const DB_VERSION = 1;
    // One policy for the extension's reusable data. Changing a size or lifetime
    // must not change the content keys, schema or quality of a saved translation.
    const policy = Object.freeze({
        translationBytes: 30 * 1024 * 1024,
        translationEntries: 400,
        audioBytes: 3 * 1024 * 1024 * 1024,
        audioEntries: 24,
        workerAudioBytes: 8 * 1024 * 1024,
        audioWriteBytes: 4 * 1024 * 1024,
        pageAudioBytes: 8 * 1024 * 1024,
        renderAudioBytes: 12 * 1024 * 1024,
        pageAudioEntries: 40,
        audioResetKey: "cstAudioReset",
        translationResetKey: "cstTranslationReset",
        termsAge: 60 * 864e5,
        courseEntries: 200,
        videoBytes: 64 * 1024 * 1024,
        progressAge: 30 * 864e5,
        progressEntries: 20,
        progressBytes: 16 * 1024 * 1024,
        progressRecordBytes: 2 * 1024 * 1024
    });
    const READ_TIMEOUT_MS = 1500;     // tra kho chậm hơn mức này: coi như trượt, gọi API luôn
    const WRITE_TIMEOUT_MS = 3000;    // ghi / thống kê / xóa treo quá mức này: bỏ qua

    function withTimeout(p, ms) {
        let timer;
        return Promise.race([
            p,
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Kho đệm phản hồi quá chậm")), ms); })
        ]).finally(() => clearTimeout(timer));
    }

    // ---------------- Tính khóa ----------------
    function normalizeText(s) {
        return String(s == null ? "" : s).normalize("NFC").replace(/\s+/g, " ").trim();
    }

    async function hashKey(parts) {
        const data = new TextEncoder().encode(JSON.stringify(parts));
        const c = (root && root.crypto && root.crypto.subtle) ? root.crypto : (typeof crypto !== "undefined" ? crypto : null);
        const buf = await c.subtle.digest("SHA-256", data);
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    function sizeOf(value) {
        if (value == null) return 0;
        if (value instanceof ArrayBuffer) return value.byteLength;
        if (ArrayBuffer.isView(value)) return value.byteLength;
        if (typeof Blob !== "undefined" && value instanceof Blob) return value.size;
        if (typeof value === "string") return value.length * 2;
        let n = 0;
        for (const k of Object.keys(value)) n += k.length * 2 + sizeOf(value[k]);
        return n + 16;
    }

    function usableAudio(rec) {
        return !!rec && ArrayBuffer.isView(rec.wav) && rec.wav.BYTES_PER_ELEMENT === 1 && rec.wav.length > 0 &&
            Number.isFinite(rec.duration) && rec.duration > 0 && Number.isFinite(rec.sampleRate) && rec.sampleRate > 0;
    }

    // A small subarray can keep a much larger allocation live.
    function audioBytes(value) {
        return value?.wav?.buffer?.byteLength ?? sizeOf(value);
    }

    // ---------------- Backend IndexedDB ----------------
    function openDb(stores) {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                for (const s of stores) {
                    if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
                    const m = s + "_meta";
                    if (!db.objectStoreNames.contains(m)) {
                        const ms = db.createObjectStore(m, { keyPath: "k" });
                        ms.createIndex("t", "t");
                    }
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            req.onblocked = () => reject(new Error("IndexedDB đang bị chặn"));
        });
    }

    function idbBackend(storeNames) {
        let dbp = null;
        // Mở thất bại (trình duyệt chặn, hết dung lượng...) hoặc kết nối bị trình
        // duyệt đóng: lần sau mở lại, không kẹt mãi ở một kết nối hỏng
        const db = () => (dbp = dbp || openDb(storeNames).then(d => {
            d.onclose = () => { dbp = null; };
            d.onversionchange = () => { d.close(); dbp = null; };
            return d;
        }, e => { dbp = null; throw e; }));
        const run = async (stores, mode, fn) => {
            const d = await db();
            return new Promise((resolve, reject) => {
                const tx = d.transaction(stores, mode);
                let out;
                Promise.resolve(fn(tx)).then(v => { out = v; }, reject);
                tx.oncomplete = () => resolve(out);
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error);
            });
        };
        const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        return {
            async get(store, key) {
                return run([store, store + "_meta"], "readonly", async tx => {
                    const meta = await req(tx.objectStore(store + "_meta").get(key));
                    if (!meta) return null;
                    const value = await req(tx.objectStore(store).get(key));
                    return value === undefined ? null : { meta, value };
                });
            },
            async put(store, key, value, meta) {
                return run([store, store + "_meta"], "readwrite", tx => {
                    tx.objectStore(store).put(value, key);
                    tx.objectStore(store + "_meta").put({ ...meta, k: key });
                });
            },
            async touch(store, key, t) {
                return run([store + "_meta"], "readwrite", async tx => {
                    const ms = tx.objectStore(store + "_meta");
                    const m = await req(ms.get(key));
                    if (m && t > m.t) { m.t = t; ms.put(m); }
                });
            },
            async del(store, keys) {
                return run([store, store + "_meta"], "readwrite", tx => {
                    for (const k of keys) { tx.objectStore(store).delete(k); tx.objectStore(store + "_meta").delete(k); }
                });
            },
            // Liệt kê thông tin phụ theo thứ tự "dùng lâu nhất" trước
            async listMeta(store) {
                return run([store + "_meta"], "readonly", tx => new Promise((resolve, reject) => {
                    const out = [];
                    const c = tx.objectStore(store + "_meta").index("t").openCursor();
                    c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.value); cur.continue(); } else resolve(out); };
                    c.onerror = () => reject(c.error);
                }));
            },
            async clear(store) {
                return run([store, store + "_meta"], "readwrite", tx => { tx.objectStore(store).clear(); tx.objectStore(store + "_meta").clear(); });
            }
        };
    }

    // ---------------- Backend bộ nhớ (kiểm thử / dự phòng khi không có IndexedDB) ----------------
    function memoryBackend() {
        const data = new Map();
        const m = s => { if (!data.has(s)) data.set(s, { v: new Map(), meta: new Map() }); return data.get(s); };
        return {
            async get(s, k) { const st = m(s); return st.meta.has(k) ? { meta: { ...st.meta.get(k) }, value: st.v.get(k) } : null; },
            async put(s, k, value, meta) { const st = m(s); st.v.set(k, value); st.meta.set(k, { ...meta, k }); },
            async touch(s, k, t) { const meta = m(s).meta.get(k); if (meta && t > meta.t) meta.t = t; },
            async del(s, keys) { const st = m(s); for (const k of keys) { st.v.delete(k); st.meta.delete(k); } },
            async listMeta(s) { return [...m(s).meta.values()].map(x => ({ ...x })).sort((a, b) => a.t - b.t); },
            async clear(s) { data.delete(s); }
        };
    }

    // ---------------- Kho đệm 2 tầng ----------------
    // opts: { version, maxBytes, memEntries, now }
    class TieredCache {
        constructor(backend, store, opts = {}) {
            this.b = backend;
            this.store = store;
            this.version = opts.version || 1;
            this.maxBytes = opts.maxBytes || 50 * 1024 * 1024;
            this.memEntries = opts.memEntries || 300;
            this.now = opts.now || (() => Date.now());
            this.mem = new Map();          // L1: LRU theo thứ tự chèn
            this.stats = { l1: 0, l2: 0, miss: 0, writes: 0, evicted: 0, errors: 0 };
            this.totals = null;            // { bytes, count } (tính lười)
            this.touchQueue = new Map();
            this.readers = new Map();
            this.deleting = new Map();
            this.clearing = 0;
            this.mutationChain = Promise.resolve();
            this.queuedAudioBytes = 0;
            this.queuedAudioCount = 0;
        }

        l1Get(key) {
            if (this.clearing || this.deleting.has(key) || !this.mem.has(key)) return undefined;
            const v = this.mem.get(key);
            this.mem.delete(key);
            this.mem.set(key, v);
            return v;
        }

        l1Set(key, value) {
            if (this.clearing || this.deleting.has(key)) return;
            this.mem.delete(key);
            if (this.store === "audio") {
                let bytes = audioBytes(value);
                if (bytes > policy.workerAudioBytes) return;
                // A short LRU (at most 24 rows). Recounting keeps all the
                // invalidation, replacement and clear paths free of counters.
                for (const rec of this.mem.values()) bytes += audioBytes(rec);
                while (bytes > policy.workerAudioBytes && this.mem.size) {
                    const first = this.mem.keys().next().value;
                    bytes -= audioBytes(this.mem.get(first));
                    this.mem.delete(first);
                }
            }
            this.mem.set(key, value);
            while (this.mem.size > this.memEntries) this.mem.delete(this.mem.keys().next().value);
        }

        invalidate(key) {
            this.readers.delete(key);
            this.mem.delete(key);
            this.touchQueue.delete(key);
        }

        async get(key) {
            if (this.clearing || this.deleting.has(key)) { this.stats.miss++; return null; }
            const hit = this.l1Get(key);
            if (hit !== undefined) { this.stats.l1++; this.scheduleTouch(key); return hit; }
            // Retain a ticket only while a read is pending. A mutation retires every
            // outstanding read of this key without invalidating other keys.
            const pending = this.readers.get(key);
            if (pending) return pending.result;
            const ticket = {};
            this.readers.set(key, ticket);
            ticket.result = this.readOnce(key, ticket);
            return ticket.result;
        }

        async readOnce(key, ticket) {
            let rec = null;
            try { rec = await withTimeout(this.b.get(this.store, key), READ_TIMEOUT_MS); } catch (e) { rec = null; this.stats.errors++; }
            if (this.readers.get(key) !== ticket) {
                // Requests for an obsolete storage schema are still misses.
                const fresh = rec?.meta && rec.meta.v !== this.version ? undefined : this.l1Get(key);
                if (fresh !== undefined) { this.stats.l1++; return fresh; }
                this.stats.miss++;
                return null;
            }
            this.readers.delete(key);
            if (!rec || !rec.meta || rec.meta.v !== this.version) {
                this.stats.miss++;
                // Bản ghi phiên bản cũ: xóa cho gọn (không bắt người gọi chờ)
                if (rec && rec.meta) this.mutate(async () => {
                    // A newer write may have replaced this stale record while the read waited.
                    const current = await this.b.get(this.store, key);
                    if (current && current.meta && current.meta.v !== this.version) {
                        await this.b.del(this.store, [key]);
                        this.totals = null;
                    }
                }).catch(() => {});
                return null;
            }
            this.stats.l2++;
            this.l1Set(key, rec.value);
            this.scheduleTouch(key);
            return rec.value;
        }

        // Cập nhật "lần dùng cuối" gộp lại, không ghi mỗi lần đọc
        scheduleTouch(key) {
            this.touchQueue.set(key, this.now());
            if (this.touchTimer) return;
            this.touchTimer = setTimeout(() => this.flushTouches(), 2000);
        }

        async flushTouches() {
            clearTimeout(this.touchTimer);
            this.touchTimer = null;
            const q = [...this.touchQueue];
            this.touchQueue.clear();
            for (const [k, t] of q) { try { await this.b.touch(this.store, k, t); } catch (e) { /* bỏ qua */ } }
        }

        adjust(bytes, count) {
            if (!this.totals) return;
            this.totals.bytes = Math.max(0, this.totals.bytes + bytes);
            this.totals.count = Math.max(0, this.totals.count + count);
        }

        // Serialize metadata mutations, including scans. A timeout bounds the caller's wait;
        // it must not release the queue while an IndexedDB operation can still complete.
        mutate(fn) {
            const run = this.mutationChain.then(fn);
            this.mutationChain = run.catch(() => { this.totals = null; });
            return run;
        }

        async set(key, value, extraMeta = {}, accept = null) {
            const size = sizeOf(value);
            if (size > this.maxBytes * 0.5) return false;
            try {
                return await withTimeout(this.mutate(async () => {
                    // Check and write in one mutation. A failed read cannot grant permission.
                    let row;
                    if (accept) {
                        let current = this.mem.get(key);
                        if (current === undefined) {
                            row = await this.b.get(this.store, key);
                            current = row?.meta?.v === this.version ? row.value : null;
                        }
                        if (!accept(current)) return false;
                    }
                    return this.write(key, value, size, extraMeta, row);
                }), WRITE_TIMEOUT_MS);
            } catch (e) {
                this.stats.errors++;
                return false;
            }
        }

        // Only for reproducible, free speech. Publish the take before returning it
        // to the page, then use the same ordered mutation queue as set/delete.
        // If IndexedDB stalls, limit retained references and keep playing from L1.
        queueAudio(key, value) {
            if (this.store !== "audio" || !usableAudio(value)) return false;
            const size = sizeOf(value), bytes = audioBytes(value);
            if (size > this.maxBytes * 0.5) return false;
            const fenced = this.clearing || this.deleting.has(key);
            if (!fenced) {
                this.invalidate(key);
                this.l1Set(key, value);
            }
            if (this.queuedAudioCount >= policy.audioEntries ||
                this.queuedAudioBytes + bytes > policy.audioWriteBytes) return false;
            this.queuedAudioBytes += bytes;
            this.queuedAudioCount++;
            this.mutate(async () => {
                try {
                    // A take made after a delete was requested must wait for that
                    // delete to finish. Otherwise never republish an older take.
                    await this.write(key, value, size, {}, undefined, fenced);
                } finally {
                    this.queuedAudioBytes -= bytes;
                    this.queuedAudioCount--;
                }
            }).catch(() => { this.stats.errors++; });
            return true;
        }

        async write(key, value, size, extraMeta, row, publish = true) {
            if (publish) {
                this.invalidate(key);
                this.l1Set(key, value);
            }
            const t = this.now();
            // Count the old store before writing, then apply exactly one delta. A failed
            // previous-record read cannot safely be treated as a new entry.
            await this.ensureTotals();
            const prev = row === undefined ? await this.b.get(this.store, key) : row;
            await this.b.put(this.store, key, value, { ...extraMeta, v: this.version, size, t, c: t });
            this.stats.writes++;
            this.adjust(size - (prev && prev.meta ? prev.meta.size : 0), prev ? 0 : 1);
            if (this.totals.bytes > this.maxBytes) await this.evictNow();
            return true;
        }

        async ensureTotals() {
            if (this.totals) return this.totals;
            const list = await this.b.listMeta(this.store);
            this.totals = { bytes: list.reduce((a, m) => a + (m.size || 0), 0), count: list.length };
            return this.totals;
        }

        // Xóa mục dùng lâu nhất (và mục khác phiên bản) tới khi còn 85% trần
        async evict() {
            return this.mutate(() => this.evictNow());
        }

        async evictNow() {
            const list = await this.b.listMeta(this.store);
            // A hot item may have been read since the last two-second touch flush.
            // Respect its pending access before choosing any eviction victims.
            if (this.touchQueue.size) {
                const age = m => Math.max(m.t || 0, this.touchQueue.get(m.k) || 0);
                list.sort((a,b) => age(a) - age(b));
            }
            const target = this.maxBytes * 0.85;
            let bytes = list.reduce((a, m) => a + (m.size || 0), 0);
            const victims = [];
            for (const m of list) if (m.v !== this.version) { victims.push(m.k); bytes -= m.size || 0; }
            for (const m of list) {
                if (bytes <= target) break;
                if (m.v !== this.version) continue;
                victims.push(m.k);
                bytes -= m.size || 0;
            }
            if (victims.length) {
                await this.b.del(this.store, victims);
                for (const k of victims) this.invalidate(k);
                this.stats.evicted += victims.length;
            }
            // The totals follow from the scan above (BACKLOG 12, 1.9.4): a second full scan of the
            // store here only counted what had just been counted
            this.totals = { bytes: Math.max(0, bytes), count: list.length - victims.length };
        }

        async info({ strict = false } = {}) {
            let t = { bytes: 0, count: 0 };
            try {
                t = await withTimeout(this.mutate(() => {
                    this.totals = null;
                    return this.ensureTotals();
                }), WRITE_TIMEOUT_MS);
            } catch (e) { this.stats.errors++; if (strict) throw e; }
            return { bytes: t.bytes, count: t.count, maxBytes: this.maxBytes, version: this.version, ...this.stats };
        }

        // Xóa đúng các khóa cho trước (ví dụ audio của MỘT video); trả về số mục đã xóa khỏi kho bền
        async remove(keys, { strict = false } = {}) {
            // Stop serving old rows at the call boundary, even while earlier
            // writes are still queued. Keep the fence until the real commit.
            const want = new Set(keys || []);
            if (!want.size) return 0;
            for (const key of want) {
                this.deleting.set(key, (this.deleting.get(key) || 0) + 1);
                this.invalidate(key);
            }
            const run = this.mutate(async () => {
                try { return await this.removeNow(want, strict); }
                finally {
                    for (const key of want) {
                        const left = this.deleting.get(key) - 1;
                        if (left) this.deleting.set(key, left);
                        else this.deleting.delete(key);
                    }
                }
            });
            try { return await withTimeout(run, WRITE_TIMEOUT_MS); }
            catch (e) { this.stats.errors++; if (strict) throw e; return 0; }
        }

        async removeNow(want, strict) {
            let n = 0;
            try {
                const list = await this.b.listMeta(this.store);
                const hit = list.filter(m => want.has(m.k));
                if (hit.length) await this.b.del(this.store, hit.map(m => m.k));
                n = hit.length;
                // the scan gave the whole store: totals without another one (BACKLOG 12, 1.9.4)
                const left = list.filter(m => !want.has(m.k));
                this.totals = { bytes: left.reduce((a, m) => a + (m.size || 0), 0), count: left.length };
            } catch (e) { this.totals = null; if (strict) throw e; this.stats.errors++; }
            return n;
        }

        async clear({ strict = false } = {}) {
            this.clearing++;
            this.mem.clear();
            this.readers.clear();
            this.touchQueue.clear();
            clearTimeout(this.touchTimer);
            this.touchTimer = null;
            try {
                await withTimeout(this.mutate(async () => {
                    try { await this.b.clear(this.store); }
                    finally { this.totals = null; this.clearing--; }
                }), WRITE_TIMEOUT_MS);
            } catch (e) { this.stats.errors++; if (strict) throw e; }
        }
    }

    function createCaches(opts = {}) {
        // A memory-only fallback must never inherit the multi-gigabyte disk quota.
        const volatile = !opts.backend && typeof indexedDB === "undefined";
        const backend = opts.backend || (volatile ? memoryBackend() : idbBackend(["tr", "audio"]));
        const audioLimit = volatile ? policy.workerAudioBytes : policy.audioBytes;
        return {
            backend,
            tr: new TieredCache(backend, "tr", { version: opts.trVersion || 1, maxBytes: opts.trMaxBytes || policy.translationBytes, memEntries: policy.translationEntries, now: opts.now }),
            audio: new TieredCache(backend, "audio", { version: opts.audioVersion || 1, maxBytes: opts.audioMaxBytes || audioLimit, memEntries: policy.audioEntries, now: opts.now })
        };
    }

    const api = { policy, hashKey, normalizeText, sizeOf, usableAudio, TieredCache, memoryBackend, idbBackend, createCaches };
    if (typeof module === "object" && module.exports) module.exports = api;
    if (root) root.CST_CACHE = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
