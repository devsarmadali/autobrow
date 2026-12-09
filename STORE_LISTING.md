# Firefox Add-ons Store (AMO Listed) Submission Kit

Use this copy-paste kit to submit **Autobrow** to the public Mozilla Add-ons Store (`addons.mozilla.org`).

---

## 1. Upload Files

1. Open: https://addons.mozilla.org/developers/addon/submit/agreement
2. Choose **On this site** (Listed / Public Store).
3. **Add-on Package (`.zip`)**:
   - Upload `.output/autobrow-1.4.5-firefox.zip`
   - Built cleanly with `gecko.id = "autobrow@devsarmadali.github.io"` and **no** `update_url` (required for AMO Listed add-ons).
4. **Source Code Archive (if prompted)**:
   - Upload `.output/autobrow-1.4.5-sources.zip`

---

## 2. Store Listing Details (Copy & Paste)

- **Name**:
  `Autobrow - Browser Automation & Scripts`
- **Add-on URL / Slug**:
  `autobrow-browser-automation`
- **Categories**:
  - Primary: `Productivity`
  - Secondary: `Developer Tools`
- **Summary** (194 characters, max 250):
  `Local-first browser automation suite with Macro Studio, Smart CV Autofill, Excel/CSV Batch Prompt Runner (up to 500 rows), encrypted Credential Vault, and optional Google Drive / Gist sync.`
- **Description**:

```text
Autobrow is a fast, local-first browser automation toolkit designed to save hours on repetitive web workflows—without telemetry, ads, or external tracking.

Key Features:
• Excel / CSV Batch Prompt Runner HUD (On-Demand): Launch via the toolbar popup or Alt+Shift+H on your configured websites. Upload .xlsx or .csv files (up to 500 rows), combine columns, track progress automatically across restarts, and re-run any missed row/scene numbers cleanly.
• Macro Studio & Action Recorder: Visually record clicks, hovers, typing, form selections, scrolls, and element extractions, then replay them reliably with self-healing selectors.
• Smart CV / Form Autofill: Store resume profiles locally and autofill multi-field application forms in one click.
• Encrypted Credential Vault: Protect reusable form secrets locally using Web Crypto AES-GCM encryption.
• Script Manager & Scheduler: Organize automation workflows, inspect logs, and schedule recurring local runs.
• Optional Private Cloud Sync: Disabled by default. Optionally back up and sync your local settings across browsers using your own private Google Drive appDataFolder or a private GitHub Gist.

Privacy & Security First:
• Zero telemetry, zero analytics, and zero third-party servers.
• Zero eval() or new Function() execution.
• Zero dynamic innerHTML assignments in extension code.
• Lazy-loaded, static-file-only tab injection.
```

- **Homepage**:
  `https://github.com/devsarmadali/autobrow`
- **Support Site**:
  `https://github.com/devsarmadali/autobrow/issues`
- **Privacy Policy URL**:
  `https://github.com/devsarmadali/autobrow/blob/master/PRIVACY.md`
- **License**:
  MIT (or your chosen repository license)

---

## 3. Notes to AMO Reviewer (Copy & Paste)

```text
Build & Reproduction Instructions:
- Environment: Node.js 22 LTS + npm (tested on Windows & Ubuntu 24.04)
- Commands:
  1. npm ci
  2. FIREFOX_EXTENSION_ID=autobrow@devsarmadali.github.io npm run build:firefox
- Output directory: .output/firefox-mv2/
- Note: Firefox production builds intentionally set `build.minify = false` in wxt.config.ts so all extension bundles are human-readable and auditable directly.

Architecture & Security Notes:
- Zero eval() or new Function() calls anywhere in the extension.
- Zero dynamic innerHTML assignments in extension code (all dynamic HUD/status/table DOM updates use src/utils/dom-safe.ts with createElement/createTextNode/textContent). The only two `UNSAFE_VAR_ASSIGNMENT` linter notices come from bundled React 18 (`react-dom`) internals.
- Firefox MV2 tab injection strictly uses packaged static extension files (`tabs.executeScript({ file })`) — no `tabs.executeScript({ code })` and no inline `<script>` injection.
- Chrome-only APIs (`chrome.userScripts`, `chrome.identity.getAuthToken`) are dead-code eliminated from Firefox builds via `import.meta.env.BROWSER !== 'firefox'`.
- All data stays local in browser.storage.local unless the user explicitly signs into optional Google Drive `appDataFolder` sync (`browser.identity.launchWebAuthFlow`) or provides a personal GitHub Gist token.

Permissions Justification:
- `storage` / `unlimitedStorage`: Local storage for workflows, CV profiles, encrypted vault, and Excel batch checkpoints.
- `tabs` / `activeTab` / `<all_urls>`: Users configure which domains/web apps their Macro Studio workflows, Smart CV Autofill, and on-demand Excel Batch HUD run on (all built-in templates and HUD auto-mount are disabled by default).
- `downloads`: Exports updated Excel workbooks or downloads assets when explicitly triggered by the user.
- `notifications` / `alarms`: User-configured completion alerts and scheduled local runs.
- `clipboardWrite`: Copy captured CSS selectors and workflow outputs on user request.
- `identity`: Optional user-initiated Google OAuth 2.0 sign-in for private Google Drive appDataFolder sync.
```

---

## 4. Recommended Screenshots to Capture (Before Clicking Submit)
Take 2–3 crisp PNG screenshots (e.g. `1280×800`) to attach on AMO:
1. **Popup Launcher** (showing Quick Launch Excel Batch HUD, Smart CV Autofill, Record Flow, and clean theme).
2. **Options Dashboard** (showing Macro Studio / Script Manager / Settings).
3. **Excel Batch HUD** (floating on a web page with collapsible Re-run Missed Rows drawer).
