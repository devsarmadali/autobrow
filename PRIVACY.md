# Privacy Policy — Autobrow

**Last Updated:** December 2026

**Autobrow - Browser Automation & Scripts** is a local-first browser automation, macro recording, Smart CV autofill, and spreadsheet batch workflow extension for Firefox and Chrome.

## 1. Zero Telemetry & Zero Data Collection
- Autobrow collects **no telemetry, no usage analytics, no crash diagnostics, and no browsing history**.
- Autobrow does **not** sell, rent, share, or transmit any personal or browsing data to the developer or any third-party servers.
- In Firefox's manifest, `browser_specific_settings.gecko.data_collection_permissions.required` is declared as `["none"]`.

## 2. Local-Only Data Storage by Default
All data you create or import stays strictly on your own device inside your browser's local extension storage (`browser.storage.local` / `chrome.storage.local`):
- Userscripts and Macro Studio workflows
- Smart CV / Resume autofill profiles
- Excel / CSV batch sessions and row progress
- Encrypted Credential Vault items (encrypted locally with Web Crypto AES-GCM using your master passphrase)
- Extension settings and local execution logs

## 3. Optional User-Initiated Cloud Sync
Cloud synchronization is **100% disabled by default** and only runs if you explicitly sign in and enable it in **Settings**:
- **Google Account Sync (Optional):** Uses OAuth 2.0 (`identity.launchWebAuthFlow`) to store your extension backup exclusively in your own private Google Drive `appDataFolder` (`https://www.googleapis.com/auth/drive.appdata`) and display your signed-in name/email (`userinfo.email`, `userinfo.profile`). Autobrow cannot read or access any other files in your Google Drive.
- **GitHub Private Gist Sync (Optional):** If you provide your own GitHub Personal Access Token, Autobrow syncs your backup directly to a private Gist in your own GitHub account.

All optional sync traffic goes directly from your browser to Google APIs or GitHub APIs with no intermediary server.

## 4. Permissions Usage
Permissions are requested strictly to execute user-initiated automation features on websites chosen by the user:
- `storage` / `unlimitedStorage`: Persist local scripts, macros, CV profiles, and up to 500-row Excel batch checkpoints.
- `tabs` / `activeTab` / `<all_urls>`: Run user-launched macros, Smart CV autofill, and Excel Batch HUD on user-selected websites.
- `downloads`: Save exported spreadsheets or downloaded assets when explicitly triggered by the user.
- `notifications` / `alarms`: Show completion alerts and run user-configured scheduled tasks.
- `clipboardWrite`: Copy selectors or outputs when requested.
- `identity`: Support optional user-initiated Google Drive `appDataFolder` backup.

## 5. Data Deletion
You can delete any individual task, script, CV profile, vault item, or log inside the Autobrow Options Dashboard, sign out of optional cloud sync at any time, or uninstall the extension to remove all local extension storage immediately.

## 6. Contact & Support
For questions, privacy inquiries, or issue reports, please open an issue on GitHub:
https://github.com/devsarmadali/autobrow/issues
