# Cache consistency

The shared limits, lifetimes and reset names live in `CST_CACHE.policy` in
`cst-cache.js`. In particular, `policy.audioBytes` replaces the former
`AUDIO_CACHE_MAX_BYTES` symbol. This change keeps the existing IndexedDB
schema, content keys and stored records. There is no installation-time purge.

## Storage and reuse

| Owner and data | Reuse check | Retention |
| --- | --- | --- |
| Worker `tr` in IndexedDB | Prompt v4, model, normalized source, context, user glossary choices and deferred terms. Speaker decisions use a separate key namespace. | 30 MiB on disk, 400 rows in worker memory |
| Worker `audio` in IndexedDB | Version 1, provider key, nonempty byte data and positive finite sample rate and duration | 3 GiB on disk, 24 rows and 8 MiB in worker memory. The automatic memory-only backend also uses an 8 MiB audio quota. |
| Page `audioCache` | Same key as the worker and current page revision | Up to 40 entries and 8 MiB of WAV data per page, least recently used first |
| Engine WAV URLs | Current plan, voice, source and session | VieNeu keeps 35 seconds behind. At 12 MiB it limits speculative work to the next three plans and sheds older URLs. |
| YouTube `ytcache4_` | Video, caption track when known, grouping and glossary choices | Up to 100 videos, about 64 MiB on sweep. Preserve the newest even if oversized. |
| Course `cscache1_` and `cscacheIdx` | Host, path, source groups and start times, grouping and glossary choices | 200 lectures by save time. Only course keys can be evicted through this index. |
| Checkpoints `cstprogress1_` and `cstprogressIndex` | Source text and time bounds, scope, grouping, restart, version and age | 30 days, 20 records, 16 MiB total and 2 MiB per record |
| Context `ctxterms_` | Course or channel, channel format stamp 2 and age | Ignore after 60 days on read. The YouTube sweep removes stale or empty lists. |

The last four rows use `chrome.storage.local`. Size estimates there are separate
from the worker budgets. The YouTube count limit and its Settings mirror are
checked together in `tests/audit.test.js`. An update to built-in terms within
an existing group keeps completed work. Explicit retranslation can refresh it.
VieNeu keys use model, sample rate, voice, style, spoken text, prosody and
pause variant. Identical utterances can share a take across videos.

## Playback and storage pressure

VieNeu selects tight and extended pauses from the nominal voice and cue spacing.
Changes to playback speed and measured voice calibration affect delivery without
moving an otherwise identical plan to a different pause variant. The key format
and existing data are unchanged. A previous adaptive choice may miss once.

A worker hit and a decoded page reply use `CST_CACHE.usableAudio`. Concurrent
page requests share a transfer per key. The volatile page and worker tiers
count backing buffers, including subarrays. The engine counts WAV bytes behind
object URLs. Its target is soft because active speech, decoder preparation and
overdue lines take priority. These are separate limits and exclude decoder and
browser overhead.

A free local take goes into worker memory and enters the ordered mutation
queue before the reply. The worker holds at most 24 pending writes and 4 MiB
of their buffers. If full, the memory copy remains usable where possible.
A failed write, overflow or worker shutdown can require later regeneration.
Paid audio still awaits persistence. Deletion, clearing and the write queue
share mutation ordering. Explicit regeneration also retires outstanding
engine work even if the plan ID is reused.

## Order of operations

1. A worker memory miss shares one pending disk lookup per key. Replacement,
   deletion or clear retires that lookup. An obsolete result cannot repopulate
   memory. Only a replacement of the current version can satisfy the old read.
2. Each store serializes data mutations, accounting and scans. Deletion hides
   the affected keys immediately, even behind another write. A whole-store
   clear applies the same rule to all keys. Overlapping deletions keep their
   own counts until the underlying operations finish, even after a timeout.
3. Reads wait up to 1.5 seconds. Mutations wait up to 3 seconds at the caller.
   A failed disk write can leave a usable memory copy. Strict deletion reports
   failure, and a surviving disk row becomes readable after the fence is gone.
   A timeout alone does not cancel the underlying IndexedDB transaction.
4. Eviction favors outdated versions and then the least recently used items
   until the store reaches 85% of its limit. One row over half the limit is
   refused. Pending touches count before the two-second flush. An older touch
   cannot move the persisted timestamp backwards.
5. A worker batch checks its audio generation and key revisions after parallel
   lookups. A late synthesis cannot restore a deleted key. A page also checks
   its own revision after lookup and before admitting a rendered take.
6. The worker reserves the checkpoint queue when a translation clear arrives.
   A new save queued after that request survives a slow IndexedDB clear.
   Only compatible, unexpired records can supply missing lines.

## Clear operations

| Request | Effect |
| --- | --- |
| `cacheClear` with `tr` | Worker translations and speaker results, completed videos, lectures, context terms and checkpoints, including indexes |
| `cacheClear` with `audio` | Reusable worker and page audio |
| `cacheClear` with `all` | Both operations. Wait for every requested branch to settle before replying. |
| `cacheClear` with `reviewed` | Only completed YouTube copies at or before the worker review mark |
| `audioCacheDelete` | Only the specified keys on disk. Drop the volatile page caches because keys may be shared. |

Missing and unknown scopes are rejected. Neither preferences nor the API key
belong to these stores. The worker uses `cstAudioReset` and
`cstTranslationReset` in local storage to notify open tabs after the relevant
deletion. These values contain a worker nonce and sequence only. Pages retire
pending saves and lookups on notification. Other tabs keep already scheduled
playback and visible subtitles. The page that explicitly regenerates a video
also discards its rendered copies after successful deletion.

## Boundaries and checks

IndexedDB, local storage and page memory cannot commit as one transaction.
An error can leave a partial clear. A direct local write already issued by
another tab before notification cannot be recalled. A browser restart can
also drop pending access-time updates. The offline speech audit and its
artifacts are independent of these extension caches.

Run `node --test tests/cache-consistency.test.js tests/cache-idb.test.js`
for the storage races and page reset behavior. For the surrounding workflows,
see [subtitle storage](SUBTITLE.md), [dubbing](DUBBING.md) and
[the test matrix](TESTING.md).
