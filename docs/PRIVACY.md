# What leaves the machine

Source review on 2026-12-29. Text translation and speaker analysis happen only when requested by a feature, including automatic translation when enabled.

| Destination | What is sent | When |
|---|---|---|
| `generativelanguage.googleapis.com` | Subtitle windows, surrounding text, previous translations and selected context, including available title, topic and term hints. Speaker identification may include title, roster and source lines. Image reading includes a JPEG crop around the captions and nearby lines. | Gemini features with a key, or a short explicit key test. The key travels in the request header. Paid Gemini voice is disabled. |
| `translate.googleapis.com`, `translate.google.com`, `clients5.google.com` | Text needing free translation, sent as URL query parameters | AI off, unavailable, blocked by budget, or repair of a partial answer |
| `api.mymemory.translated.net` | Remaining subtitle text and language pair as URL query parameters | If the Google translation endpoints fail |
| `127.0.0.1:8000` | Lines for speech and selected voice | Local VieNeu synthesis |
| Video host and its caption services | Video or caption requests using the site's normal session where required | Loading source or existing Vietnamese tracks. The YouTube page bridge limits caption requests to YouTube timed text. |

The extension does not upload a browsing history or a complete glossary or cache. Individual
requests can reveal what the viewer is watching. The viewer's display of term pairs in the
transcript is local and does not trigger translation. Copying a line or term writes to the system
clipboard only after an explicit action. The popup can also copy diagnostics on request.
It allows only the version, site type, activity flags, translation counts and dubbing provider
and status flags. It excludes URLs, video titles, subtitle text, keys and raw errors.

Chrome stores `geminiApiKey` in `chrome.storage.sync`. Settings may sync across devices when
the viewer has enabled Chrome sync. Content scripts in the extension can read it. Backups exclude
the key by default. Explicitly including it writes the key in plain text. Import ignores a missing
or blank key. Treat any backup containing a key as a secret.

Translated video copies, checkpoints, learned terms and cost records may include titles or video
identifiers in local extension storage. Audio and unit caches use IndexedDB. The optional offline
regression tool reads Chrome data in memory. Its local baseline may include video identifiers and
metrics, and stays under the ignored `review-archive/` directory.

Extension pages use `script-src 'self'` and `object-src 'self'`. See `tests/security.test.js`.
