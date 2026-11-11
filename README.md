# Autobrow ⚡

**Autobrow** is an enterprise-grade, cross-browser automation suite and userscript manager for **Google Chrome**, **Mozilla Firefox**, Microsoft Edge, and Brave. It combines the userscript flexibility of Tampermonkey and Violentmonkey with built-in DOM automation helpers (smart form autofill from CV profiles, reliable element waiting, simulated human clicks, and background file downloads).

---

## 🚀 Key Modules & Capabilities

1. **Standard Userscript Engine (`GM_*` & `GM.*` APIs)**
   - Standard userscript metadata header support (`// ==UserScript==` ... `// ==/UserScript==`).
   - High-performance match pattern engine with **LRU-cached compiled RegExps** supporting `@match`, `@include`, `@exclude`, and `@run-at` (`document-start`, `document-body`, `document-end`, `document-idle`).
   - Sandboxed persistent storage per-script (`GM_setValue`, `GM_getValue`, `GM_deleteValue`, `GM_listValues`).
   - Background CORS-bypassing network requests (`GM_xmlhttpRequest` / `GM.xmlHttpRequest`).
   - Dynamic CSS injection (`GM_addStyle`), notifications (`GM_notification`), and clipboard operations (`GM_setClipboard`).

2. **Cyber Security & Remote Attack Hardening**
   - **Sender & Origin Verification**: Restricts background messages to internal extension callers.
   - **SSRF Defense**: Restricts protocols to `http:`/`https:` and blocks private cloud metadata endpoints (`169.254.169.254`, `localhost`, `127.0.0.1`).
   - **CRLF Injection Filter & Header Sanitizer**: Strips illegal `\r\n` characters and browser-managed headers from `GM_xmlhttpRequest`.
   - **Token Bucket Rate Limiter**: Throttles runaway loops and prevents DOS or IP bans.
   - **Path Traversal Sanitizer**: Strips directory sequences (`../`, `..\`) and Windows reserved names from download file targets.
   - **Prototype Pollution Defense**: Sanitizes all storage keys (`__proto__`, `constructor`, `prototype`).

3. **Heavy Repetitive Browser Automation Suite (`autobrow.*`)**
   - **`autobrow.smartFillCV(profileName?)`**: Analyzes forms (names, IDs, placeholders, labels, autocomplete) and populates them using your saved CV profile (React, Vue, Angular, and vanilla forms).
   - **`autobrow.humanClick(selector, options)`**: Natural click simulation with sub-pixel coordinate jitter and realistic pause timing.
   - **`autobrow.humanType(selector, text, options)`**: Natural human typing cadence simulation with random keystroke delays (35ms-95ms) and punctuation thinking pauses.
   - **`autobrow.queue(items, worker, options)`**: Concurrency-controlled task queue with pacing, error retry backoffs, and progress callbacks.
   - **`autobrow.persistentQueue(jobId, name, items, worker, options)`**: Resilient persistent queue that checkpoints progress to storage and resumes seamlessly across page reloads.
   - **`autobrow.paginate(options)`**: Multi-page looping automation that runs page actions, clicks next, and repeats up to $N$ pages.
   - **`autobrow.scrapeTable(selector)`**: Automatically parses table headers and rows into structured JSON.
   - **`autobrow.scrapeCards(containerSelector, mappings)`**: Extracts repeating cards/lists with mapped selectors and attributes.
   - **`autobrow.exportCSV(records, filename)` / `exportJSON()`**: RFC 4180-compliant CSV and JSON export with automatic download triggers.
   - **`autobrow.pickElement()`**: Point-and-click visual element inspector with CSS selector discovery.

4. **Visual Macro & Workflow Studio**
   - Build multi-step automation workflows (`Click`, `Type`, `Wait`, `Sleep`, `Autofill CV`, `Select`, `Scroll`, `Download`) with drag/reorder pacing.
   - 1-click **Convert to Userscript** converts visual workflows into clean, production JavaScript userscripts.

5. **Integrated CodeMirror 6 Editor & Diagnostics**
   - Syntax highlighting, dark theme, line numbers, and autocompletion for `GM_*` and `autobrow.*` primitives.
   - Real-time console log viewer streaming `GM_log()` calls.

---

## 🧪 Automated Test Suite

Autobrow includes 31 unit, smoke, and performance tests:
```bash
npm test
```
```
 ✓ tests/security.test.ts (10 tests)       # SSRF, path traversal, prototype pollution checks
 ✓ tests/security-headers.test.ts (3 tests) # CRLF injection & token bucket rate limiter
 ✓ tests/matcher.test.ts (6 tests)          # Chrome @match, @include, @exclude rules
 ✓ tests/matcher-perf.test.ts (2 tests)     # Compiled regex caching & speed validation
 ✓ tests/macro-engine.test.ts (1 test)      # Visual workflow to Userscript code generation
 ✓ tests/batch-runner.test.ts (2 tests)     # Queue pacing, retry backoffs, progress tracking
 ✓ tests/parser.test.ts (3 tests)           # Metadata header parsing & serialization
 ✓ tests/data-exporter.test.ts (2 tests)    # CSV & TSV RFC-4180 escaping
 ✓ tests/form-engine.test.ts (1 test)       # CV profile dictionary normalization
 ✓ tests/human-mimic.test.ts (1 test)       # Random typing cadence & jitter bounds

 Test Files  10 passed (10)
      Tests  31 passed (31)
```

---

## 📦 How to Install & Load in Browsers

### Chrome, Edge & Brave (Manifest V3)
1. Navigate to `chrome://extensions`.
2. Toggle on **Developer mode** in the top right.
3. Click **Load unpacked** and select:
   ```
   d:\Projects\autobrow\.output\chrome-mv3
   ```
4. Pin Autobrow to your browser toolbar.

### Firefox
1. Navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `d:\Projects\autobrow\.output\firefox-mv2\manifest.json` (or `autobrow-1.0.0-firefox.zip`).

---

## 🛠️ Build Commands

```bash
npm run dev            # Hot-reloading development (Chrome)
npm run dev:firefox    # Hot-reloading development (Firefox)
npm test               # Run Vitest test suite
npm run build          # Production build for Chrome MV3
npm run build:firefox  # Production build for Firefox
npm run zip            # Package Chrome distribution zip
npm run zip:firefox    # Package Firefox distribution zip
```
