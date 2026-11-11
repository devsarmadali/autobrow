# Autobrow ⚡

**Autobrow** is a modern, cross-browser automation suite and userscript manager for **Google Chrome**, **Mozilla Firefox**, Microsoft Edge, and Brave. It combines the userscript flexibility of Tampermonkey and Violentmonkey with built-in DOM automation helpers (smart form autofill from CV profiles, reliable element waiting, simulated human clicks, and background file downloads).

---

## 🚀 Key Features

1. **Full Userscript Compatibility (`GM_*` & `GM.*` APIs)**
   - Standard userscript metadata header support (`// ==UserScript==` ... `// ==/UserScript==`).
   - Match pattern engine supporting `@match`, `@include`, `@exclude`, and `@run-at` (`document-start`, `document-body`, `document-end`, `document-idle`).
   - Sandboxed persistent storage per-script (`GM_setValue`, `GM_getValue`, `GM_deleteValue`, `GM_listValues`).
   - Background CORS-bypassing network requests (`GM_xmlhttpRequest` / `GM.xmlHttpRequest`).
   - Dynamic CSS injection (`GM_addStyle`), notifications (`GM_notification`), and clipboard operations (`GM_setClipboard`).

2. **Built-in Browser Automation Suite (`autobrow.*`)**
   - **`autobrow.smartFillCV()`**: Intelligently inspects webpage forms (names, IDs, placeholders, labels, autocomplete attributes) and auto-populates them with your saved CV / resume profile. Supports React, Vue, Angular, and native forms.
   - **`autobrow.waitFor(selector, timeoutMs)`**: Waits for dynamic Single-Page Application (SPA) elements using `MutationObserver` with fallback polling.
   - **`autobrow.click(selector | element)`**: Scrolls target into view and simulates the full mouse/pointer event cycle (`pointerdown`, `mousedown`, `pointerup`, `mouseup`, `click`).
   - **`autobrow.type(selector | element, text, options)`**: Framework-compatible text input with configurable keystroke delays and clear modes.
   - **`autobrow.download(url, filename)`**: Triggers direct file and media downloads via the extension background downloads service.
   - **`autobrow.sleep(ms)`**: Async delay utility for human-like pauses.
   - **`autobrow.toast(message, duration)`**: Displays floating notification pills on the active page.

3. **CV & Form Profile Manager**
   - Store multiple resume profiles (Personal Details, Contact Info, URLs, Work Experience, Education, Skills).
   - Custom Questions Manager (e.g. `desiredSalary`, `noticePeriod`, `sponsorshipNeeded`, `yearsOfExperience`) for job applications.

4. **Integrated Script Editor**
   - CodeMirror 6 code editor with JavaScript syntax highlighting, One Dark theme, line numbers, and autocompletion for `GM_*` and `autobrow.*` primitives.
   - Real-time metadata header synchronization and linter.

5. **Ready-to-Use Template Library**
   - *Smart CV Form Auto-Filler*
   - *Dynamic Element Clicker & Waiting*
   - *Background File & Asset Downloader*
   - *Web Table & Data Scraper to CSV/JSON*

6. **Interactive Toolbar Popup**
   - View active scripts matching the current tab.
   - Individual script toggle switches.
   - One-click "Smart Autofill Form / CV" button.
   - "New Script for this Site" generator.

---

## 📦 How to Install & Load in Browsers

### Chrome, Edge & Brave (Manifest V3)
1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** in the top-left corner.
4. Select the `.output/chrome-mv3` folder inside this project directory (`d:\Projects\autobrow\.output\chrome-mv3`).
5. Autobrow is now installed! Click the puzzle icon in your toolbar to pin it.

### Firefox
1. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select the `manifest.json` file inside `d:\Projects\autobrow\.output\firefox-mv2\manifest.json` (or load `autobrow-1.0.0-firefox.zip`).

---

## 🛠️ Development & Build Commands

```bash
# Start live development with hot reload
npm run dev

# Start live development in Firefox
npm run dev:firefox

# Build production extensions
npm run build          # Builds Chrome MV3 to .output/chrome-mv3
npm run build:firefox  # Builds Firefox to .output/firefox-mv2

# Package distributable zip files
npm run zip            # Creates .output/autobrow-1.0.0-chrome.zip
npm run zip:firefox    # Creates .output/autobrow-1.0.0-firefox.zip
```

---

## 📄 Example Script

```javascript
// ==UserScript==
// @name         Job Application Quick Filler
// @namespace    autobrow
// @version      1.0.0
// @description  Autofills profile data and advances forms
// @match        *://*.example.com/*
// @run-at       document-idle
// @grant        GM_log
// @tag          job-search
// ==/UserScript==

(async function() {
  'use strict';
  GM_log('[Autobrow] Processing page...');

  // 1. Autofill form inputs matching your CV profile
  const result = await autobrow.smartFillCV();
  GM_log(\`Filled \${result.filledCount} fields\`);

  // 2. Wait for next button and click
  const nextBtn = await autobrow.waitFor('button.next-step');
  if (nextBtn) {
    await autobrow.sleep(800);
    await autobrow.click(nextBtn);
  }
})();
```
