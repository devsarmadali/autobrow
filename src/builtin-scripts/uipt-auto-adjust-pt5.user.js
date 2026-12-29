// ==UserScript==
// @name         UIPT: Auto Adjust Balance & Download PT5 Challan
// @namespace    autobrow
// @match        http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*
// @grant        none
// @version      3.0.0
// @author       Autobrow
// @description  Persistent & synced 3-way challan type selector (Auto / Current / Combined), persistent On/Off scroll-only switch, prominent Stop control, strict PDF/download verification without false-positive closes, background report popup handling, and a sleek 236px auto-positioning draggable panel.
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;
    if (window.__abPt5AutoLoaded) return;
    window.__abPt5AutoLoaded = true;

    // ===================== CONFIG =====================
    const CONFIG = {
        CURRENT_YEAR_VALUE: '2',     // Rtype radio value for "Current Year"
        COMBINED_VALUE: '1',         // Rtype radio value for "Combined"
        BUTTON_TIMEOUT_MS: 8000,     // base wait for Issue PT5 button (extends while busy)
        MODAL_TIMEOUT_MS: 12000,     // base wait for confirmation modal (extends while busy)
        MAX_WAIT_MS: 45000,          // hard ceiling while portal remains busy
        POLL_MS: 150,                // polling interval
        SETTLE_MS: 200,              // short pause after modal opens (Kendo animation)
        CLOSE_ON_MESSAGE: true,      // close tab when blocked / already-issued / no-pending-amount / error message appears
        CLOSE_DELAY_MS: 3000,        // delay before closing after a message (e.g. no pending amount)
        POST_ISSUE_CLOSE_MS: 4000,   // delay before closing after confirmed challan generation / download
        FINAL_CLOSE_MS: 75000,       // hard ceiling only if portal stays busy after clicking Issue
        MAX_LOG_ENTRIES: 100,

        // ledger load / stability
        LEDGER_TIMEOUT_MS: 12000,
        LEDGER_STABLE_MS: 500,
        STABLE_POLL_MS: 150,

        // radio selection settle
        RADIO_SETTLE_MS: 200,
        RADIO_IDLE_MS: 350,
        RADIO_TIMEOUT_MS: 8000
    };

    const LOG_KEY = 'pt5_auto_log';
    const SCRIPT_ID = 'builtin-uipt-auto-adjust-pt5';
    const POS_KEY = 'AB_POS_PT5_AUTO_PILL';
    const PREFS_KEY = 'AB_PREFS_PT5_AUTO_V1';
    let scriptPrefs = { mode: 'auto', enabled: true, __updatedAt: 0 };
    let initialHydrateResolve = null;
    let hasLocalStoredPrefs = false;
    let halted = false;
    let runSeq = 0;
    let activeRun = 0;
    let challanIssued = false;
    let closeScheduled = false;
    let closeTimer = null;
    let closeCountdownTick = null;
    let balanceProblem = '';
    let pillEl = null;
    let pillHostEl = null;
    let pillStatusEl = null;
    let pillDetailEl = null;
    let pillCancelBtn = null;
    let pillCancelSlot = null;
    let pillStopBtn = null;
    let pillPowerBtn = null;
    let pillAutoBtn = null;
    let pillCurrentBtn = null;
    let pillCombinedBtn = null;
    let pillDotEl = null;
    let lastOpenedUrl = '';
    let openedDataPdf = false;
    let openedReportPopup = false;
    let anchorDownloadClicked = false;
    let anchorClickHooked = false;
    let windowOpenHooked = false;
    let ajaxHooked = false;
    let downloadHooked = false;
    let downloadState = 'idle'; // 'idle' | 'started' | 'complete' | 'interrupted'
    let downloadedFilename = '';
    let issueAjaxState = 'idle'; // 'idle' | 'pdf' | 'message' | 'error'
    let issueAjaxMessage = '';

    function emitRunState(running) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-run-state', {
                detail: { scriptId: SCRIPT_ID, running: Boolean(running) }
            }));
        } catch (e) { /* ignore */ }
    }

    function emitIssueState(action) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:portal-issue-state', {
                detail: { action: action, pin: getPin(), url: location.href }
            }));
        } catch (e) { /* ignore */ }
    }

    function closeTabNow() {
        emitIssueState('clear');
        emitRunState(false);
        try {
            window.dispatchEvent(new CustomEvent('autobrow:close-current-tab'));
        } catch (e) { /* ignore */ }
        try { window.close(); } catch (e) { /* ignore */ }
    }

    function isRunActive(id) {
        return id !== 0 && activeRun === id && !halted;
    }

    function clearCloseTimers() {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (closeCountdownTick) { clearInterval(closeCountdownTick); closeCountdownTick = null; }
        closeScheduled = false;
        if (pillCancelSlot) pillCancelSlot.classList.remove('open');
        if (pillCancelBtn) pillCancelBtn.hidden = true;
    }

    function normalizePrefs(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const mode = (src.mode === 'current' || src.mode === 'combined' || src.mode === 'auto') ? src.mode : 'auto';
        const enabled = typeof src.enabled === 'boolean' ? src.enabled : true;
        const ts = typeof src.__updatedAt === 'number' && Number.isFinite(src.__updatedAt) ? src.__updatedAt : 0;
        return { mode: mode, enabled: enabled, __updatedAt: ts };
    }

    function modeDisplayName(m) {
        if (m === 'current') return 'Current';
        if (m === 'combined') return 'Combined';
        return 'Auto';
    }

    function loadLocalPrefs() {
        try {
            const rawStr = localStorage.getItem(PREFS_KEY);
            if (rawStr) {
                hasLocalStoredPrefs = true;
                scriptPrefs = normalizePrefs(JSON.parse(rawStr));
                return;
            }
        } catch (e) { /* ignore */ }
        hasLocalStoredPrefs = false;
        scriptPrefs = { mode: 'auto', enabled: true, __updatedAt: 0 };
    }

    function persistLocalPrefs() {
        try {
            localStorage.setItem(PREFS_KEY, JSON.stringify(scriptPrefs));
            hasLocalStoredPrefs = true;
        } catch (e) { /* ignore */ }
    }

    function savePrefs(patch, broadcastRemote) {
        const next = normalizePrefs(Object.assign({}, scriptPrefs, patch || {}));
        next.__updatedAt = Math.max(Date.now(), scriptPrefs.__updatedAt + 1);
        scriptPrefs = next;
        persistLocalPrefs();
        syncControlButtons();
        if (broadcastRemote !== false) {
            try {
                window.dispatchEvent(new CustomEvent('autobrow:builtin-prefs-save', {
                    detail: JSON.stringify({ scriptId: SCRIPT_ID, prefs: scriptPrefs })
                }));
            } catch (e) { /* ignore */ }
        }
    }

    function applyIncomingPrefs(incoming) {
        if (!incoming || typeof incoming !== 'object') return;
        const next = normalizePrefs(incoming);
        const shouldApply = !hasLocalStoredPrefs ||
            scriptPrefs.__updatedAt === 0 ||
            next.__updatedAt >= scriptPrefs.__updatedAt;
        if (!shouldApply) return;
        const wasEnabled = scriptPrefs.enabled;
        scriptPrefs = next;
        persistLocalPrefs();
        syncControlButtons();
        if (wasEnabled && !scriptPrefs.enabled && activeRun !== 0 && !challanIssued) {
            activeRun = 0;
            halted = true;
            clearCloseTimers();
            emitIssueState('clear');
            emitRunState(false);
            setPill('Off · Scroll only', 'Auto-issue turned OFF', 'warn');
            syncControlButtons();
        }
    }

    function syncControlButtons() {
        if (pillAutoBtn) {
            const on = scriptPrefs.mode === 'auto';
            pillAutoBtn.classList.toggle('active', on);
            pillAutoBtn.setAttribute('aria-pressed', String(on));
        }
        if (pillCurrentBtn) {
            const on = scriptPrefs.mode === 'current';
            pillCurrentBtn.classList.toggle('active', on);
            pillCurrentBtn.setAttribute('aria-pressed', String(on));
        }
        if (pillCombinedBtn) {
            const on = scriptPrefs.mode === 'combined';
            pillCombinedBtn.classList.toggle('active', on);
            pillCombinedBtn.setAttribute('aria-pressed', String(on));
        }
        if (pillPowerBtn) {
            const enabled = Boolean(scriptPrefs.enabled);
            pillPowerBtn.classList.toggle('is-on', enabled);
            pillPowerBtn.classList.toggle('is-off', !enabled);
            pillPowerBtn.setAttribute('aria-pressed', String(enabled));
            pillPowerBtn.textContent = enabled ? 'On' : 'Off';
            pillPowerBtn.title = enabled
                ? 'Auto-issue is ON — click to switch Off (scroll-only mode)'
                : 'Auto-issue is OFF (scroll-only) — click to switch On';
        }
        if (pillStopBtn) {
            pillStopBtn.disabled = challanIssued && activeRun === 0 && !closeScheduled;
        }
    }

    function stopCurrentFlow(reason) {
        activeRun = 0;
        halted = true;
        clearCloseTimers();
        emitIssueState('clear');
        emitRunState(false);
        const msg = reason || 'Stopped by user';
        setPill(
            'Stopped',
            challanIssued ? 'Challan already issued' : 'Mode: ' + modeDisplayName(scriptPrefs.mode) + (scriptPrefs.enabled ? ' · On' : ' · Off'),
            'warn'
        );
        syncControlButtons();
        emitLog('warn', msg);
    }

    function selectPersistentMode(nextMode) {
        const label = modeDisplayName(nextMode);
        savePrefs({ mode: nextMode }, true);
        emitLog('info', 'Challan type mode saved & synced: ' + label);
        if (challanIssued) {
            setPill('Mode: ' + label, 'Applies to next challan tab', 'ok');
        } else if (!scriptPrefs.enabled) {
            setPill('Off · Scroll only', 'Saved mode: ' + label + ' (auto-issue OFF)', 'warn');
        } else if (activeRun === 0) {
            setPill('Mode: ' + label, 'Saved & synced (applies on next run)', 'ok');
        } else {
            setPill('Mode: ' + label, 'Saved & synced', 'ok');
        }
    }

    function togglePersistentPower() {
        const nextEnabled = !scriptPrefs.enabled;
        savePrefs({ enabled: nextEnabled }, true);
        emitLog('info', 'Auto-issue switched ' + (nextEnabled ? 'ON' : 'OFF') + ' (saved & synced)');
        if (!nextEnabled) {
            if (activeRun !== 0 && !challanIssued) {
                activeRun = 0;
                halted = true;
                clearCloseTimers();
                emitIssueState('clear');
                emitRunState(false);
            }
            setPill('Off · Scroll only', 'Balances revealed · Auto-issue is OFF', 'warn');
            syncControlButtons();
            return;
        }
        setPill('Auto-issue ON', 'Mode: ' + modeDisplayName(scriptPrefs.mode) + ' · active on next tab', 'ok');
        syncControlButtons();
    }

    function findRtypeRadio(value) {
        const direct = document.querySelector('input[name="Rtype"][value="' + value + '"]');
        if (direct) return direct;
        const radios = [...document.querySelectorAll('input[name="Rtype"]')];
        if (!radios.length) return null;
        const labelRe = value === CONFIG.CURRENT_YEAR_VALUE ? /current\s*year/i : /combined/i;
        for (let i = 0; i < radios.length; i++) {
            const r = radios[i];
            const next = r.nextElementSibling;
            const lbl = (next && next.tagName === 'LABEL')
                ? next
                : (r.closest('label') || (r.parentElement && r.parentElement.querySelector('label')));
            const txt = lbl ? String(lbl.textContent || '').replace(/\s+/g, ' ').trim() : '';
            if (txt && labelRe.test(txt)) return r;
        }
        if (radios.length === 2) {
            return value === CONFIG.CURRENT_YEAR_VALUE ? radios[0] : radios[1];
        }
        return null;
    }

    function getCheckedRadioValue() {
        const checked = document.querySelector('input[name="Rtype"]:checked');
        if (!checked) return '';
        const raw = String(checked.value || '').trim();
        if (raw === CONFIG.CURRENT_YEAR_VALUE || raw === CONFIG.COMBINED_VALUE) return raw;
        const next = checked.nextElementSibling;
        const lbl = (next && next.tagName === 'LABEL') ? next : checked.closest('label');
        const txt = lbl ? String(lbl.textContent || '').replace(/\s+/g, ' ').trim() : '';
        if (/current\s*year/i.test(txt)) return CONFIG.CURRENT_YEAR_VALUE;
        if (/combined/i.test(txt)) return CONFIG.COMBINED_VALUE;
        const radios = [...document.querySelectorAll('input[name="Rtype"]')];
        const idx = radios.indexOf(checked);
        if (radios.length === 2 && idx === 0) return CONFIG.CURRENT_YEAR_VALUE;
        if (radios.length === 2 && idx === 1) return CONFIG.COMBINED_VALUE;
        return raw;
    }

    function emitLog(level, message) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-log', {
                detail: { scriptId: SCRIPT_ID, level: level, message: message }
            }));
        } catch (e) { /* ignore */ }
    }

    function resolveTheme() {
        const attr = document.documentElement && document.documentElement.dataset && document.documentElement.dataset.autobrowTheme;
        if (attr === 'dark' || attr === 'light') return attr;
        try { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
        catch (e) { return 'light'; }
    }

    function setPill(status, detail, state) {
        if (pillStatusEl) pillStatusEl.textContent = status;
        if (pillDetailEl) pillDetailEl.textContent = detail || '';
        if (pillDotEl && state) pillDotEl.dataset.state = state;
    }

    function cancelClose() {
        clearCloseTimers();
        setPill('Close cancelled', challanIssued ? 'Challan issued — tab stays open' : 'Tab will stay open', 'ok');
        syncControlButtons();
        emitLog('info', 'Auto-close cancelled by user');
    }

    function mountStatusPill() {
        if (!document.body || document.getElementById('ab-pt5-auto-pill')) return;
        const host = document.createElement('div');
        host.id = 'ab-pt5-auto-pill';
        pillHostEl = host;
        const shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = [
            ':host{all:initial}',
            '*{box-sizing:border-box}',
            '[hidden]{display:none!important}',
            '.pill{--bg:#ffffff;--ink:#17233a;--ink2:#44526b;--line:#e3e8ef;--mut:#6f7c91;--wash:#f3f5f9;--wash-h:#e6ebf3;--teal:#0b7a66;--teal-h:#096655;--teal-wash:#ddf2ec;--amb:#92570a;--amb-wash:#fcefd6;--red:#b42318;--red-wash:#fde7e4;--sans:"Segoe UI Variable","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;position:fixed;right:18px;bottom:18px;z-index:2147483647;width:236px;max-width:calc(100vw - 24px);border-radius:16px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:12px/1.4 var(--sans);box-shadow:0 1px 2px rgba(16,24,40,.06),0 14px 34px -10px rgba(16,24,40,.28);cursor:grab;user-select:none;overflow:hidden;transition:box-shadow .22s ease,border-color .22s ease}',
            '.pill.dragging{cursor:grabbing;box-shadow:0 8px 24px -6px rgba(16,24,40,.35)}',
            '.pill[data-theme="dark"]{--bg:#0f172a;--ink:#f1f5f9;--ink2:#cbd5e1;--line:#334155;--mut:#94a3b8;--wash:#1e293b;--wash-h:#283548;--teal:#14b8a6;--teal-h:#0d9488;--teal-wash:rgba(20,184,166,.16);--amb:#fbbf24;--amb-wash:rgba(245,158,11,.18);--red:#f87171;--red-wash:rgba(239,68,68,.18);box-shadow:0 2px 6px rgba(0,0,0,.35),0 18px 38px -10px rgba(0,0,0,.68)}',
            '.head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line);touch-action:none}',
            '.ttl{display:flex;align-items:center;gap:6px;min-width:0;flex:1}',
            '.ttl-text{font-weight:650;font-size:12px;letter-spacing:-.1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.grip{color:var(--mut);letter-spacing:-1px;font-size:11.5px;flex-shrink:0}',
            '.dot{width:7px;height:7px;border-radius:50%;background:var(--teal);flex-shrink:0;animation:abPulse 1.6s ease-in-out infinite}',
            '.dot[data-state="warn"]{background:var(--amb);animation:none}',
            '.dot[data-state="error"]{background:var(--red);animation:none}',
            '@keyframes abPulse{50%{opacity:.35}}',
            '.body{padding:8px 10px 10px;display:flex;flex-direction:column;gap:7px}',
            '.detail{font-size:11px;line-height:1.38;color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:15px}',
            '.mode-seg{display:grid;grid-template-columns:1fr 1fr 1.12fr;gap:3px;padding:3px;background:var(--wash);border:1px solid var(--line);border-radius:10px}',
            '.ctrl-row{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
            'button{border:1px solid var(--line);background:var(--wash);color:var(--ink);font:600 11px/1 var(--sans);height:28px;padding:0 8px;border-radius:8px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,color .15s,transform .1s,filter .15s}',
            'button:hover:not(:disabled){background:var(--wash-h);border-color:var(--teal);color:var(--teal)}',
            'button:active:not(:disabled){transform:scale(.97)}',
            'button:disabled{opacity:.48;cursor:not-allowed}',
            'button.mode{display:inline-flex;align-items:center;justify-content:center;width:100%;height:26px;padding:0 4px;border:0;border-radius:7px;background:transparent;color:var(--ink2);font-size:11px;font-weight:600}',
            'button.mode:hover:not(:disabled){background:rgba(255,255,255,.55);color:var(--ink);border-color:transparent}',
            '.pill[data-theme="dark"] button.mode:hover:not(:disabled){background:rgba(255,255,255,.08);color:var(--ink)}',
            'button.mode.active{background:var(--teal);color:#fff;box-shadow:0 1px 2px rgba(16,24,40,.14)}',
            'button.mode.active:hover:not(:disabled){background:var(--teal-h);color:#fff}',
            'button.power{height:30px;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:11.5px;font-weight:700;border-radius:9px}',
            'button.power::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.9}',
            'button.power.is-on{background:var(--teal-wash);border-color:rgba(11,122,102,.35);color:var(--teal)}',
            'button.power.is-on:hover:not(:disabled){background:var(--teal);border-color:var(--teal);color:#fff}',
            'button.power.is-off{background:var(--amb-wash);border-color:rgba(146,87,10,.35);color:var(--amb)}',
            'button.power.is-off:hover:not(:disabled){filter:brightness(.96);border-color:var(--amb);color:var(--amb)}',
            'button.stop{height:30px;font-size:11.5px;font-weight:700;border-radius:9px;background:var(--red);color:#fff;border-color:var(--red);box-shadow:0 1px 2px rgba(180,35,24,.28)}',
            'button.stop:hover:not(:disabled){filter:brightness(1.07);background:var(--red);border-color:var(--red);color:#fff}',
            '.sub-slot{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .24s cubic-bezier(.22,1,.36,1),opacity .2s ease,margin-top .24s cubic-bezier(.22,1,.36,1)}',
            '.sub-slot.open{grid-template-rows:1fr;opacity:1;margin-top:2px}',
            '.sub-slot-in{min-height:0;overflow:hidden}',
            'button.cancel-close{width:100%;background:var(--amb-wash);color:var(--amb);border-color:transparent}',
            'button.cancel-close:hover:not(:disabled){filter:brightness(.97);border-color:var(--amb);color:var(--amb)}',
            '@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}'
        ].join('');

        const pill = document.createElement('div');
        pill.className = 'pill';
        pill.dataset.theme = resolveTheme();
        pill.title = 'Drag to move · Double-click to reset position';
        pillEl = pill;

        const top = document.createElement('div');
        top.className = 'head';
        const ttl = document.createElement('div');
        ttl.className = 'ttl';
        const grip = document.createElement('span');
        grip.className = 'grip';
        grip.textContent = '⋮⋮';
        pillDotEl = document.createElement('span');
        pillDotEl.className = 'dot';
        pillDotEl.dataset.state = 'ok';
        pillStatusEl = document.createElement('span');
        pillStatusEl.className = 'ttl-text';
        pillStatusEl.textContent = 'PT5 Auto';
        ttl.appendChild(grip);
        ttl.appendChild(pillDotEl);
        ttl.appendChild(pillStatusEl);

        top.appendChild(ttl);

        const body = document.createElement('div');
        body.className = 'body';
        pillDetailEl = document.createElement('div');
        pillDetailEl.className = 'detail';
        pillDetailEl.textContent = 'Waiting for ledger tables…';

        const modeSeg = document.createElement('div');
        modeSeg.className = 'mode-seg';
        modeSeg.setAttribute('role', 'group');
        modeSeg.setAttribute('aria-label', 'Challan type mode');

        pillAutoBtn = document.createElement('button');
        pillAutoBtn.id = 'ab-btn-auto';
        pillAutoBtn.type = 'button';
        pillAutoBtn.className = 'mode';
        pillAutoBtn.textContent = 'Auto';
        pillAutoBtn.title = 'Auto-decide Current or Combined from previous year balance (saved & synced)';
        pillAutoBtn.addEventListener('click', function () {
            selectPersistentMode('auto');
        });

        pillCurrentBtn = document.createElement('button');
        pillCurrentBtn.id = 'ab-btn-current';
        pillCurrentBtn.type = 'button';
        pillCurrentBtn.className = 'mode';
        pillCurrentBtn.textContent = 'Current';
        pillCurrentBtn.title = 'Always select Current Year (saved & synced until changed)';
        pillCurrentBtn.addEventListener('click', function () {
            selectPersistentMode('current');
        });

        pillCombinedBtn = document.createElement('button');
        pillCombinedBtn.id = 'ab-btn-combined';
        pillCombinedBtn.type = 'button';
        pillCombinedBtn.className = 'mode';
        pillCombinedBtn.textContent = 'Combined';
        pillCombinedBtn.title = 'Always select Combined (saved & synced until changed)';
        pillCombinedBtn.addEventListener('click', function () {
            selectPersistentMode('combined');
        });

        modeSeg.appendChild(pillAutoBtn);
        modeSeg.appendChild(pillCurrentBtn);
        modeSeg.appendChild(pillCombinedBtn);

        const ctrlRow = document.createElement('div');
        ctrlRow.className = 'ctrl-row';

        pillPowerBtn = document.createElement('button');
        pillPowerBtn.id = 'ab-btn-power';
        pillPowerBtn.type = 'button';
        pillPowerBtn.className = 'power is-on';
        pillPowerBtn.textContent = 'On';
        pillPowerBtn.addEventListener('click', togglePersistentPower);

        pillStopBtn = document.createElement('button');
        pillStopBtn.id = 'ab-btn-stop';
        pillStopBtn.type = 'button';
        pillStopBtn.className = 'stop';
        pillStopBtn.textContent = 'Stop';
        pillStopBtn.title = 'Stop current tab flow and cancel auto-close';
        pillStopBtn.addEventListener('click', function () {
            stopCurrentFlow('Stopped by user via Stop button');
        });

        ctrlRow.appendChild(pillPowerBtn);
        ctrlRow.appendChild(pillStopBtn);

        pillCancelSlot = document.createElement('div');
        pillCancelSlot.className = 'sub-slot';
        const pillCancelIn = document.createElement('div');
        pillCancelIn.className = 'sub-slot-in';

        pillCancelBtn = document.createElement('button');
        pillCancelBtn.id = 'ab-btn-cancel-close';
        pillCancelBtn.type = 'button';
        pillCancelBtn.className = 'cancel-close';
        pillCancelBtn.textContent = 'Cancel Close';
        pillCancelBtn.hidden = true;
        pillCancelBtn.addEventListener('click', cancelClose);

        pillCancelIn.appendChild(pillCancelBtn);
        pillCancelSlot.appendChild(pillCancelIn);

        body.appendChild(pillDetailEl);
        body.appendChild(modeSeg);
        body.appendChild(ctrlRow);
        body.appendChild(pillCancelSlot);

        pill.appendChild(top);
        pill.appendChild(body);
        shadow.appendChild(style);
        shadow.appendChild(pill);
        document.body.appendChild(host);
        syncControlButtons();

        const MARGIN = 8;
        let anchor = null;

        function applyAnchor(a) {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const r = pill.getBoundingClientRect();
            const pw = r.width || 236;
            const ph = r.height || 104;
            const maxX = Math.max(MARGIN, vw - pw - MARGIN);
            const maxY = Math.max(MARGIN, vh - ph - MARGIN);

            if (a.anchorX === 'right' && typeof a.right === 'number') {
                const rr = Math.round(Math.max(MARGIN, Math.min(maxX, a.right)));
                pill.style.left = 'auto';
                pill.style.right = rr + 'px';
            } else {
                const ll = Math.round(Math.max(MARGIN, Math.min(maxX, typeof a.left === 'number' ? a.left : MARGIN)));
                pill.style.right = 'auto';
                pill.style.left = ll + 'px';
            }
            if (a.anchorY === 'bottom' && typeof a.bottom === 'number') {
                const bb = Math.round(Math.max(MARGIN, Math.min(maxY, a.bottom)));
                pill.style.top = 'auto';
                pill.style.bottom = bb + 'px';
            } else {
                const tt = Math.round(Math.max(MARGIN, Math.min(maxY, typeof a.top === 'number' ? a.top : MARGIN)));
                pill.style.bottom = 'auto';
                pill.style.top = tt + 'px';
            }
        }

        function commitAnchor(leftPx, topPx) {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const r = pill.getBoundingClientRect();
            const pw = r.width || 236;
            const ph = r.height || 104;
            const useRight = leftPx + pw / 2 >= vw / 2;
            const useBottom = topPx >= vh * 0.35;
            const next = useRight
                ? { anchorX: 'right', right: Math.round(Math.max(MARGIN, vw - (leftPx + pw))) }
                : { anchorX: 'left', left: Math.round(Math.max(MARGIN, leftPx)) };
            if (useBottom) {
                next.anchorY = 'bottom';
                next.bottom = Math.round(Math.max(MARGIN, vh - (topPx + ph)));
            } else {
                next.anchorY = 'top';
                next.top = Math.round(Math.max(MARGIN, topPx));
            }
            anchor = next;
            applyAnchor(anchor);
            return anchor;
        }

        function clampPosition() {
            if (!pill.isConnected) return;
            if (anchor) {
                applyAnchor(anchor);
                return;
            }
            const r = pill.getBoundingClientRect();
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            if (r.top < MARGIN || r.bottom > vh - MARGIN || r.left < MARGIN || r.right > vw - MARGIN) {
                commitAnchor(r.left, r.top);
            }
        }

        try {
            const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
            if (saved && (typeof saved.left === 'number' || typeof saved.right === 'number')) {
                if (saved.anchorX || saved.anchorY) {
                    anchor = saved;
                    applyAnchor(anchor);
                } else if (typeof saved.left === 'number' && typeof saved.top === 'number') {
                    commitAnchor(saved.left, saved.top);
                    try { localStorage.setItem(POS_KEY, JSON.stringify(anchor)); } catch (err) { /* ignore */ }
                }
            }
        } catch (e) { /* ignore */ }

        if (typeof ResizeObserver === 'function') {
            try {
                const ro = new ResizeObserver(function () { clampPosition(); });
                ro.observe(pill);
            } catch (e) { /* ignore */ }
        }
        window.addEventListener('resize', clampPosition, { passive: true });

        pill.addEventListener('pointerdown', function (e) {
            if (e.target.closest('button')) return;
            const r = pill.getBoundingClientRect();
            const sx = e.clientX, sy = e.clientY, il = r.left, it = r.top;
            pill.classList.add('dragging');
            function move(me) {
                const l = Math.max(MARGIN, Math.min(window.innerWidth - r.width - MARGIN, il + me.clientX - sx));
                const t = Math.max(MARGIN, Math.min(window.innerHeight - r.height - MARGIN, it + me.clientY - sy));
                pill.style.left = Math.round(l) + 'px';
                pill.style.top = Math.round(t) + 'px';
                pill.style.right = 'auto';
                pill.style.bottom = 'auto';
            }
            function up() {
                pill.classList.remove('dragging');
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                try {
                    const pr = pill.getBoundingClientRect();
                    const savedAnchor = commitAnchor(pr.left, pr.top);
                    localStorage.setItem(POS_KEY, JSON.stringify(savedAnchor));
                } catch (err) { /* ignore */ }
            }
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
        });
        pill.addEventListener('dblclick', function (e) {
            if (e.target.closest('button')) return;
            anchor = null;
            pill.style.left = '';
            pill.style.top = '';
            pill.style.right = '';
            pill.style.bottom = '';
            try { localStorage.removeItem(POS_KEY); } catch (err) { /* ignore */ }
            clampPosition();
        });
        window.addEventListener('autobrow:theme-change', function (ev) {
            if (ev && ev.detail && ev.detail.theme) pill.dataset.theme = ev.detail.theme;
        });
        window.addEventListener('autobrow:builtin-route-sync', function (ev) {
            const ids = ev && ev.detail && Array.isArray(ev.detail.matchedIds) ? ev.detail.matchedIds : null;
            if (ids && ids.indexOf(SCRIPT_ID) === -1) {
                activeRun = 0;
                halted = true;
                clearCloseTimers();
                emitIssueState('clear');
                emitRunState(false);
                if (pillHostEl && pillHostEl.isConnected) pillHostEl.remove();
            } else if (pillHostEl && !pillHostEl.isConnected && document.body && /^\/TaxReports\/PaymentDetails/i.test(location.pathname)) {
                document.body.appendChild(pillHostEl);
            }
        });
    }

    // ===================== HELPERS =====================
    function sleep(ms, runId) {
        return new Promise(function (resolve) {
            setTimeout(function () {
                resolve(runId === undefined ? true : isRunActive(runId));
            }, ms);
        });
    }

    function waitFor(fn, timeout, interval, runId) {
        interval = interval || CONFIG.POLL_MS;
        return new Promise(function (resolve) {
            const start = Date.now();
            (function tick() {
                if (runId !== undefined && !isRunActive(runId)) return resolve(null);
                let result = null;
                try { result = fn(); } catch (e) { /* ignore */ }
                if (result) return resolve(result);
                if (Date.now() - start >= timeout) return resolve(null);
                setTimeout(tick, interval);
            })();
        });
    }

    function waitForStable(readState, stableMs, timeout, interval, runId) {
        interval = interval || CONFIG.STABLE_POLL_MS;
        return new Promise(function (resolve) {
            const start = Date.now();
            let lastSig = null;
            let since = 0;
            (function tick() {
                if (runId !== undefined && !isRunActive(runId)) return resolve(false);
                let sig = null;
                try { sig = readState(); } catch (e) { sig = null; }
                const now = Date.now();
                if (sig === null || sig === undefined) {
                    lastSig = null;
                } else if (sig !== lastSig) {
                    lastSig = sig;
                    since = now;
                } else if (now - since >= stableMs) {
                    return resolve(true);
                }
                if (now - start >= timeout) return resolve(false);
                setTimeout(tick, interval);
            })();
        });
    }

    function waitAdaptive(fn, baseTimeout, maxTimeout, interval, runId) {
        interval = interval || CONFIG.POLL_MS;
        maxTimeout = Math.max(maxTimeout || CONFIG.MAX_WAIT_MS, baseTimeout);
        return new Promise(function (resolve) {
            const start = Date.now();
            let deadline = start + baseTimeout;
            (function tick() {
                if (runId !== undefined && !isRunActive(runId)) return resolve(null);
                let result = null;
                try { result = fn(); } catch (e) { /* ignore */ }
                if (result) return resolve(result);
                const now = Date.now();
                if (now >= deadline) {
                    if (isPageBusy() && now - start < maxTimeout) {
                        deadline = Math.min(start + maxTimeout, now + 5000);
                    } else {
                        return resolve(null);
                    }
                }
                setTimeout(tick, interval);
            })();
        });
    }

    function isPortalVisible(el) {
        if (!el) return false;
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
    }

    function isPageBusy() {
        if (document.readyState !== 'complete') return true;
        try {
            if (window.jQuery && window.jQuery.active > 0) return true;
        } catch (e) { /* ignore */ }
        const wrap = document.getElementById('wrap');
        if (wrap && isPortalVisible(wrap)) return true;
        const masks = document.querySelectorAll('.k-loading-mask, .k-loading-image');
        for (let i = 0; i < masks.length; i++) {
            if (isPortalVisible(masks[i])) return true;
        }
        return false;
    }

    function getPin() {
        const el = [...document.querySelectorAll('.inner-div')]
            .find(function (d) { return /^Pin:/i.test(d.textContent.trim()); });
        return el ? el.textContent.replace(/^Pin:/i, '').trim() : '';
    }

    function record(status, message) {
        const entry = {
            time: new Date().toISOString(),
            pin: getPin(),
            status: status,
            message: message || ''
        };
        try {
            const log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
            log.push(entry);
            while (log.length > CONFIG.MAX_LOG_ENTRIES) log.shift();
            localStorage.setItem(LOG_KEY, JSON.stringify(log));
        } catch (e) { /* storage unavailable */ }
        emitLog(
            status === 'error' ? 'error' : status === 'blocked' || status === 'message' ? 'warn' : 'info',
            (entry.pin ? '[' + entry.pin + '] ' : '') + status + (message ? ': ' + message : '')
        );
    }

    window.pt5Log = function () {
        try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); }
        catch (e) { return []; }
    };
    window.pt5ClearLog = function () { localStorage.removeItem(LOG_KEY); };

    function closeSoon(delay) {
        if (!CONFIG.CLOSE_ON_MESSAGE || closeScheduled) return;
        closeScheduled = true;
        const ms = delay === undefined ? CONFIG.CLOSE_DELAY_MS : delay;
        const end = Date.now() + ms;
        if (pillCancelBtn) pillCancelBtn.hidden = false;
        if (pillCancelSlot) pillCancelSlot.classList.add('open');
        setPill('Closing in ' + Math.ceil(ms / 1000) + 's', 'Click Cancel Close to keep open', 'warn');
        closeCountdownTick = setInterval(function () {
            const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            if (pillStatusEl) pillStatusEl.textContent = 'Closing in ' + left + 's';
            if (left <= 0 && closeCountdownTick) { clearInterval(closeCountdownTick); closeCountdownTick = null; }
        }, 500);
        closeTimer = setTimeout(function () { closeTabNow(); }, ms);
    }

    // ===================== PROMPT / DIALOG HANDLING =====================
    function overridePrompts() {
        window.alert = function (msg) {
            halted = true;
            record('error', 'alert: ' + msg);
            closeSoon();
        };
        window.confirm = function () {
            return true;
        };
        window.prompt = function (msg, defaultVal) {
            return defaultVal || '';
        };
    }

    function hookWindowOpen() {
        if (windowOpenHooked || typeof window.open !== 'function') return;
        windowOpenHooked = true;
        const origOpen = window.open;
        window.open = function (url) {
            try {
                const rawUrl = String(url || '');
                if (challanIssued) {
                    if (/^data:application\/pdf/i.test(rawUrl)) {
                        openedDataPdf = true;
                        lastOpenedUrl = 'data:application/pdf';
                        return origOpen.apply(this, arguments);
                    }
                    if (rawUrl && !/^about:blank/i.test(rawUrl) && !/^javascript:/i.test(rawUrl)) {
                        let resolved = '';
                        try {
                            const parsed = new URL(rawUrl, location.href);
                            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                                resolved = parsed.href;
                            }
                        } catch (err) { resolved = ''; }
                        if (resolved && /pt10|pt5|challan|report/i.test(resolved)) {
                            openedReportPopup = true;
                            lastOpenedUrl = resolved;
                            window.dispatchEvent(new CustomEvent('autobrow:open-background-tab', {
                                detail: { url: resolved }
                            }));
                            return { closed: false, focus: function () {}, close: function () {} };
                        }
                    }
                }
            } catch (e) { /* ignore */ }
            return origOpen.apply(this, arguments);
        };
    }

    function hookAnchorDownloadClicks() {
        if (anchorClickHooked) return;
        anchorClickHooked = true;
        function markIfChallanAnchor(el) {
            if (!challanIssued || !el || !el.getAttribute) return;
            if (!el.hasAttribute('download')) return;
            const href = String(el.getAttribute('href') || '');
            if (/^data:application\/pdf/i.test(href) || /^blob:/i.test(href) || /pt10|pt5|challan/i.test(href)) {
                anchorDownloadClicked = true;
            }
        }
        document.addEventListener('click', function (ev) {
            try {
                const target = ev && ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
                markIfChallanAnchor(target);
            } catch (e) { /* ignore */ }
        }, true);
        if (typeof HTMLAnchorElement !== 'undefined' && HTMLAnchorElement.prototype && typeof HTMLAnchorElement.prototype.click === 'function' && !window.__abPt5AnchorClickHooked) {
            window.__abPt5AnchorClickHooked = true;
            const origAnchorClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
                try { markIfChallanAnchor(this); } catch (e) { /* ignore */ }
                return origAnchorClick.apply(this, arguments);
            };
        }
    }

    function hookPortalDownloadEvents() {
        if (downloadHooked) return;
        downloadHooked = true;
        window.addEventListener('autobrow:portal-download', function (ev) {
            const d = ev && ev.detail;
            if (!d || typeof d.state !== 'string') return;
            downloadState = d.state;
            if (d.filename) downloadedFilename = String(d.filename);
            if (d.state === 'started' && challanIssued) {
                setPill('Downloading…', downloadedFilename || 'Saving PT5 challan PDF', 'ok');
            }
        });
    }

    function decodeAjaxText(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return '';
        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed === 'string') return parsed.trim();
        } catch (e) { /* plain text response */ }
        return trimmed;
    }

    function hookIssueAjaxObserver() {
        if (ajaxHooked) return;
        if (!window.jQuery || typeof window.jQuery !== 'function') return;
        ajaxHooked = true;
        try {
            window.jQuery(document).ajaxComplete(function (_evt, xhr, settings) {
                try {
                    if (!challanIssued) return;
                    const url = String((settings && settings.url) || '');
                    if (!/\/pt10\/issuept10_new/i.test(url)) return;
                    const status = xhr && typeof xhr.status === 'number' ? xhr.status : 0;
                    const text = decodeAjaxText(xhr && xhr.responseText);
                    if (status >= 400 || /^<!doctype|^<html/i.test(text)) {
                        issueAjaxState = 'error';
                        issueAjaxMessage = status >= 400 ? 'Server error (HTTP ' + status + ')' : 'Unexpected HTML response from portal';
                        return;
                    }
                    if (status === 200 && /^JVBERi0/.test(text)) {
                        issueAjaxState = 'pdf';
                        issueAjaxMessage = '';
                        emitIssueState('pdf_ready');
                    } else if (text) {
                        issueAjaxState = 'message';
                        issueAjaxMessage = text.slice(0, 300);
                    }
                } catch (e) { /* ignore observer errors */ }
            });
        } catch (e) { /* ignore */ }
    }

    function getPortalMessage() {
        const simpleWrap = document.getElementById('simplemodal-container') || document.getElementById('basic-modal-content');
        if (simpleWrap && isPortalVisible(simpleWrap)) {
            const h3 = document.getElementById('msgH3');
            const div = document.getElementById('msgDiv');
            const text = [h3 ? h3.textContent.trim() : '', div ? div.textContent.trim() : ''].filter(Boolean).join(' — ');
            if (text) return text;
        }
        const alertNodes = document.querySelectorAll('.alertify.ajs-in:not(.ajs-hidden) .ajs-content, .alertify:not(.ajs-hidden) .ajs-body, #alertify .alertify-message, .alertify-dialog .alertify-message, .alertify-logs .alertify-log');
        for (let i = 0; i < alertNodes.length; i++) {
            if (isPortalVisible(alertNodes[i])) {
                const t = alertNodes[i].textContent.replace(/\s+/g, ' ').trim();
                if (t) return t;
            }
        }
        return '';
    }

    function waitForIssuanceCompletion(runId) {
        return new Promise(function (resolve) {
            const started = Date.now();
            let readyAt = 0;
            (function poll() {
                if (halted) return resolve({ reason: 'halted' });
                if (activeRun !== runId) return resolve({ reason: 'halted' });

                const msg = getPortalMessage() || (issueAjaxState === 'message' ? issueAjaxMessage : '');
                if (msg) {
                    return resolve({ reason: 'message', message: msg });
                }

                if (issueAjaxState === 'error') {
                    return resolve({ reason: 'error', message: issueAjaxMessage || 'Portal error during issuance' });
                }

                if (downloadState === 'complete') {
                    return resolve({
                        reason: 'downloaded',
                        detail: downloadedFilename ? 'Downloaded ' + downloadedFilename : 'Challan downloaded'
                    });
                }
                if (downloadState === 'interrupted') {
                    return resolve({ reason: 'error', message: 'Download interrupted — tab kept open' });
                }

                const elapsed = Date.now() - started;

                // Never close early while a matched browser download is actively in progress.
                if (downloadState === 'started') {
                    readyAt = 0;
                    if (elapsed >= CONFIG.FINAL_CLOSE_MS) {
                        return resolve({ reason: 'timeout' });
                    }
                    return setTimeout(poll, CONFIG.POLL_MS);
                }

                const deliveryTriggered = openedDataPdf || anchorDownloadClicked || openedReportPopup;
                if (issueAjaxState === 'pdf' && !isPageBusy() && !isConfirmModalOpen()) {
                    if (!readyAt) readyAt = Date.now();
                    // Allow 1500ms grace after explicit delivery trigger, or 3500ms if triggered via location.href.
                    const graceMs = deliveryTriggered ? 1500 : 3500;
                    if (Date.now() - readyAt >= graceMs && downloadState === 'idle') {
                        return resolve({ reason: 'downloaded', detail: 'Challan PDF generated' });
                    }
                } else {
                    readyAt = 0;
                }

                if (elapsed >= CONFIG.FINAL_CLOSE_MS) {
                    return resolve({ reason: 'timeout' });
                }
                setTimeout(poll, CONFIG.POLL_MS);
            })();
        });
    }

    function hookAlertify() {
        if (!window.alertify) {
            console.warn('[PT5 auto] alertify not found; message hooks not installed');
            return;
        }
        ['confirm', 'alert', 'error', 'warning', 'message', 'log', 'success'].forEach(function (name) {
            const original = window.alertify[name];
            if (typeof original !== 'function') return;

            window.alertify[name] = function () {
                try {
                    const text = [...arguments]
                        .filter(function (a) { return typeof a === 'string'; })
                        .join(' - ');
                    if (text) {
                        record(name === 'success' ? 'success' : 'message', text);
                        if (name !== 'success') {
                            halted = true;
                            closeSoon(CONFIG.CLOSE_DELAY_MS);
                        }
                    }
                } catch (e) { /* never break the page's own dialog */ }
                return original.apply(this, arguments);
            };
        });
    }

    // ===================== LEDGER READING =====================
    function parseAmount(text) {
        const t = text.trim();
        const neg = /^\(.*\)$/.test(t) || t.includes('-');
        const n = parseFloat(t.replace(/[^\d.]/g, ''));
        return isNaN(n) ? NaN : (neg ? -n : n);
    }

    function getYearSections() {
        const headings = [...document.querySelectorAll('h4')]
            .filter(function (h) { return /^\d{4}-\d{4}$/.test(h.textContent.trim()); });

        return headings.map(function (h) {
            let el = h.nextElementSibling;
            let table = null;
            while (el && el.tagName !== 'H4') {
                table = el.tagName === 'TABLE' ? el : el.querySelector('table');
                if (table) break;
                el = el.nextElementSibling;
            }
            return { heading: h, table: table };
        });
    }

    function ledgerSignature() {
        if (isPageBusy()) return null;
        const sections = getYearSections();
        if (sections.length < 2) return null;
        return sections.map(function (s) {
            const head = s.heading.textContent.trim();
            if (!s.table) return head + '|no-table';
            return head + '|' + s.table.querySelectorAll('tr').length + '|' +
                s.table.textContent.replace(/\s+/g, ' ').trim();
        }).join('##');
    }

    function findBalanceColumn(table) {
        const headerRow = [...table.querySelectorAll('tr')]
            .find(function (r) { return r.querySelector('th'); });
        if (!headerRow) { balanceProblem = 'no header row (<th>) in ledger table'; return null; }

        const cells = [...headerRow.children]
            .filter(function (c) { return c.tagName === 'TH' || c.tagName === 'TD'; });

        if (cells.some(function (c) { return (c.colSpan || 1) > 1; })) {
            balanceProblem = 'header row uses colspan; column index not reliable';
            return null;
        }

        const matches = [];
        cells.forEach(function (c, i) {
            if (/^balance$/i.test(c.textContent.replace(/\s+/g, ' ').trim())) matches.push(i);
        });

        if (matches.length !== 1) {
            balanceProblem = 'expected exactly 1 "Balance" header, found ' + matches.length;
            return null;
        }
        return { index: matches[0], count: cells.length };
    }

    function getPreviousYearBalance() {
        balanceProblem = '';
        const sections = getYearSections();

        if (sections.length < 2) { balanceProblem = 'fewer than 2 year headings'; return null; }

        for (let i = sections.length - 2; i >= 0; i--) {
            const table = sections[i].table;
            if (!table) continue;

            const dataRows = [...table.querySelectorAll('tr')]
                .filter(function (r) { return r.querySelectorAll('td').length > 0; });
            if (!dataRows.length) continue;

            const col = findBalanceColumn(table);
            if (!col) return null;

            const cells = [...dataRows[dataRows.length - 1].children]
                .filter(function (c) { return c.tagName === 'TH' || c.tagName === 'TD'; });

            if (cells.length !== col.count || cells.some(function (c) { return (c.colSpan || 1) > 1; })) {
                balanceProblem = 'last row has ' + cells.length + ' cells (or colspan) vs ' +
                    col.count + ' header cells';
                return null;
            }

            const balance = parseAmount(cells[col.index].textContent);
            return balance;
        }
        return 0;
    }

    // ===================== BALANCE -> RADIO =====================
    function decideRadio() {
        const balance = getPreviousYearBalance();
        if (balance === null || isNaN(balance)) {
            record('error', 'Could not determine previous year balance' +
                (balanceProblem ? ': ' + balanceProblem : ''));
            return null;
        }
        const value = balance <= 0 ? CONFIG.CURRENT_YEAR_VALUE : CONFIG.COMBINED_VALUE;
        return { value: value, balance: balance };
    }

    async function selectRadioVerified(decision, runId) {
        const value = decision.value;
        const name = value === CONFIG.CURRENT_YEAR_VALUE ? 'Current Year' : 'Combined';

        const radio = findRtypeRadio(value);
        if (!radio) {
            record('error', 'Radio not found for ' + name + ' (' + value + ')');
            return false;
        }
        if (radio.disabled) {
            record('error', 'Radio for ' + name + ' is disabled; cannot select');
            return false;
        }

        radio.click();
        if (!radio.checked) {
            radio.checked = true;
            radio.dispatchEvent(new Event('change', { bubbles: true }));
        }

        await sleep(CONFIG.RADIO_SETTLE_MS, runId);
        if (runId !== undefined && !isRunActive(runId)) return false;
        const idle = await waitForStable(function () {
            return isPageBusy() ? null : 'idle';
        }, CONFIG.RADIO_IDLE_MS, CONFIG.RADIO_TIMEOUT_MS, CONFIG.STABLE_POLL_MS, runId);

        if (runId !== undefined && !isRunActive(runId)) return false;
        if (halted) return false;
        if (!idle) {
            record('error', 'Page did not become idle after selecting ' + name);
            return false;
        }

        const checkedVal = getCheckedRadioValue();
        if (checkedVal !== value) {
            record('error', 'Radio verification failed: expected ' + value + ' (' + name +
                '), found ' + (checkedVal || 'none'));
            return false;
        }

        syncControlButtons();
        return true;
    }

    // ===================== STATE DETECTION =====================
    function isBlocked() {
        const h3 = document.getElementById('msgH3');
        return !!h3 && h3.textContent.trim() === 'Blocked Property';
    }

    function isConfirmModalOpen() {
        const content = document.getElementById('modal_Billissance');
        const wrap = content && content.closest('.k-window');
        return !!(wrap &&
            wrap.style.display !== 'none' &&
            wrap.getClientRects().length > 0 &&
            document.getElementById('cbNOC') &&
            document.getElementById('btnNOC'));
    }

    function getEnabledIssueButton() {
        const b = document.querySelector('#btnGeneratePT10');
        if (!b) return null;
        if (b.disabled || b.getAttribute('aria-disabled') === 'true' ||
            b.classList.contains('k-state-disabled') || b.classList.contains('disabled')) return null;
        return b;
    }

    // ===================== REVEAL BALANCES (visual only) =====================
    // Does not touch any data or decision logic.

    // Kill smooth scrolling so repeated scrolls don't cancel each other
    function disableSmoothScroll() {
        if (document.getElementById('pt5-no-smooth')) return;
        const st = document.createElement('style');
        st.id = 'pt5-no-smooth';
        st.textContent = 'html, body, * { scroll-behavior: auto !important; }';
        (document.head || document.documentElement).appendChild(st);
    }

    // Synthetic "real-like" input. Browsers ignore untrusted events for native
    // scrolling, but page-level scroll handlers (if any) may react to them.
    function simulateScrollInput(target) {
        try {
            target.dispatchEvent(new WheelEvent('wheel', {
                deltaX: 100000, deltaY: 100000, bubbles: true, cancelable: true, view: window
            }));
            const down = { key: 'End', code: 'End', keyCode: 35, which: 35, bubbles: true, cancelable: true };
            document.dispatchEvent(new KeyboardEvent('keydown', down));
            document.dispatchEvent(new KeyboardEvent('keyup', down));
        } catch (e) { /* ignore */ }
    }

    function revealBalances() {
        const root = document.scrollingElement || document.documentElement;
        const sections = getYearSections().slice(-2);
        const savedProblem = balanceProblem; // findBalanceColumn writes this; keep it clean

        disableSmoothScroll();

        sections.forEach(function (s) {
            if (!s.table) return;

            // 1. Scroll EVERY scrollable ancestor (not just the nearest)
            for (let p = s.table.parentElement; p; p = p.parentElement) {
                const cs = window.getComputedStyle(p);
                if (/(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) {
                    p.scrollLeft = p.scrollWidth;
                }
                if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) {
                    p.scrollTop = p.scrollHeight;
                }
            }

            // 2. Bring the Balance cell of the last data row into view
            const col = findBalanceColumn(s.table);
            if (col) {
                const rows = [...s.table.querySelectorAll('tr')]
                    .filter(function (r) { return r.querySelectorAll('td').length > 0; });
                const last = rows[rows.length - 1];
                const cell = last && last.children[col.index];
                if (cell) {
                    try {
                        cell.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'instant' });
                    } catch (e) {
                        cell.scrollIntoView(false);
                    }
                }
            }

            // 3. Synthetic wheel/End fallback on the table's wrapper
            simulateScrollInput(s.table.parentElement || s.table);
        });

        balanceProblem = savedProblem;

        // 4. The page itself: right edge (if it scrolls sideways) and bottom
        root.scrollLeft = root.scrollWidth;
        root.scrollTop = root.scrollHeight;
        window.scrollTo(root.scrollLeft, root.scrollHeight);
        document.body.scrollTop = document.body.scrollHeight;
    }

    // ===================== MAIN FLOW =====================
    async function completeIssueFlow(runId) {
        if (!isRunActive(runId) || challanIssued) return;

        // 2. Click "Issue PT5" (only once it exists AND is enabled)
        setPill('Opening modal…', 'Clicking Issue PT5', 'ok');
        const issueButton = await waitAdaptive(getEnabledIssueButton, CONFIG.BUTTON_TIMEOUT_MS, CONFIG.MAX_WAIT_MS, CONFIG.POLL_MS, runId);
        if (!isRunActive(runId)) return;

        if (!issueButton) {
            record('error', 'Issue PT5 button (#btnGeneratePT10) not found or still disabled');
            return closeSoon();
        }
        issueButton.click();

        // 3. Wait for the confirmation modal, blocked/no-pending-amount message, or alertify error
        const outcome = await waitAdaptive(function () {
            if (halted || !isRunActive(runId)) return 'halted';
            if (isBlocked()) return 'blocked';
            if (isConfirmModalOpen()) return 'modal';
            if (getPortalMessage()) return 'message';
            return null;
        }, CONFIG.MODAL_TIMEOUT_MS, CONFIG.MAX_WAIT_MS, CONFIG.POLL_MS, runId);

        if (!isRunActive(runId) || outcome === 'halted') return;

        if (outcome === 'blocked' || outcome === 'message') {
            const msg = getPortalMessage() || ((document.getElementById('msgDiv') || {}).textContent || '').trim();
            setPill('No action needed', msg || 'Blocked / no pending amount', 'warn');
            record(outcome === 'blocked' ? 'blocked' : 'message', msg);
            return closeSoon(CONFIG.CLOSE_DELAY_MS);
        }

        if (outcome !== 'modal') {
            record('error', 'Timed out waiting for confirmation modal');
            return closeSoon();
        }

        await sleep(CONFIG.SETTLE_MS, runId);
        if (!isRunActive(runId) || challanIssued) return;

        // 4. Tick the confirmation checkbox (its onclick runs EnableIssuept10)
        const nocCheckbox = document.getElementById('cbNOC');
        if (!nocCheckbox) {
            record('error', 'Confirmation checkbox (#cbNOC) not found');
            return closeSoon();
        }
        nocCheckbox.style.display = 'block';
        nocCheckbox.disabled = false;
        if (!nocCheckbox.checked) nocCheckbox.click();
        nocCheckbox.checked = true;

        // 5. Make sure the Issue button is visible, mark issued, then click it ONCE.
        const btnNOC = document.getElementById('btnNOC');
        if (!btnNOC) {
            record('error', 'Confirmation Issue button (#btnNOC) not found');
            return closeSoon();
        }
        btnNOC.style.display = 'block';

        await sleep(150, runId);
        if (!isRunActive(runId) || challanIssued) return;
        overridePrompts();
        hookIssueAjaxObserver();
        openedDataPdf = false;
        openedReportPopup = false;
        anchorDownloadClicked = false;
        downloadState = 'idle';
        downloadedFilename = '';
        issueAjaxState = 'idle';
        issueAjaxMessage = '';
        emitIssueState('arm');
        challanIssued = true;
        syncControlButtons();
        btnNOC.click();
        setPill('Issuing challan…', 'Waiting for portal confirmation or download', 'ok');
        record('submitted', 'Issue clicked');

        // 6. Strictly verify this tab's PDF generation, matched download, or portal message.
        const done = await waitForIssuanceCompletion(runId);
        if (done.reason === 'halted' || halted) return;
        if (done.reason === 'message') {
            setPill('Portal message', done.message || 'Closing soon', 'warn');
            record('message', done.message || '');
            return closeSoon(CONFIG.CLOSE_DELAY_MS);
        }
        if (done.reason === 'error') {
            emitIssueState('clear');
            emitRunState(false);
            setPill('Server error', done.message || 'Tab kept open for review', 'error');
            record('error', done.message || 'Issuance error');
            return;
        }
        if (done.reason === 'downloaded') {
            setPill('Challan ready', done.detail + ' — closing soon', 'ok');
            record('completed', done.detail + (lastOpenedUrl ? ' (' + lastOpenedUrl + ')' : ''));
            return closeSoon(CONFIG.POST_ISSUE_CLOSE_MS);
        }
        emitIssueState('clear');
        emitRunState(false);
        setPill('Needs review', 'No confirmed download — tab kept open', 'warn');
        record('warning', 'Timed out without confirmed PDF or download; tab kept open');
    }

    function resolveDecisionFromPrefs() {
        if (scriptPrefs.mode === 'current') {
            return { value: CONFIG.CURRENT_YEAR_VALUE, balance: 'Fixed: Current', label: 'Current (fixed)' };
        }
        if (scriptPrefs.mode === 'combined') {
            return { value: CONFIG.COMBINED_VALUE, balance: 'Fixed: Combined', label: 'Combined (fixed)' };
        }
        const decision = decideRadio();
        if (!decision) return null;
        return {
            value: decision.value,
            balance: decision.balance,
            label: decision.value === CONFIG.CURRENT_YEAR_VALUE ? 'Auto → Current Year' : 'Auto → Combined'
        };
    }

    async function run() {
        const id = ++runSeq;
        activeRun = id;
        halted = false;
        disableSmoothScroll();
        window.scrollTo(0, document.body.scrollHeight);

        // 0. Wait until the ledger is fully loaded and its content has stopped changing
        setPill('Reading ledger…', 'Waiting for tables to stabilise', 'ok');
        const ledgerReady = await waitForStable(
            ledgerSignature, CONFIG.LEDGER_STABLE_MS, CONFIG.LEDGER_TIMEOUT_MS, CONFIG.STABLE_POLL_MS, id);
        if (!isRunActive(id)) return;
        if (!ledgerReady) {
            setPill('Ledger timeout', 'Did not stabilise in time', 'error');
            record('error', 'Ledger did not finish loading / stabilise within ' +
                CONFIG.LEDGER_TIMEOUT_MS + ' ms');
            return closeSoon();
        }

        // Always scroll down and reveal the balance column at the right edge (even when Off)
        revealBalances();

        if (!scriptPrefs.enabled) {
            activeRun = 0;
            emitRunState(false);
            setPill('Off · Scroll only', 'Balances revealed · Auto-issue is OFF', 'warn');
            syncControlButtons();
            emitLog('info', 'Auto-issue is OFF — scrolled to balances and paused.');
            return;
        }

        // 1. Choose radio from persistent 3-way mode (Auto / Current / Combined)
        const decision = resolveDecisionFromPrefs();
        if (!decision) return closeSoon();
        setPill(
            decision.label,
            typeof decision.balance === 'number' ? 'Prev balance: ' + decision.balance : decision.balance,
            'ok'
        );
        syncControlButtons();
        if (!(await selectRadioVerified(decision, id))) {
            if (isRunActive(id)) return closeSoon();
            return;
        }
        revealBalances();   // re-apply after the radio re-render
        if (!isRunActive(id)) return;

        await completeIssueFlow(id);
    }

    function hookPrefsSync() {
        window.addEventListener('autobrow:builtin-prefs-hydrate', function (ev) {
            const d = ev && ev.detail;
            if (!d || d.scriptId !== SCRIPT_ID || !d.prefs) return;
            applyIncomingPrefs(d.prefs);
            if (initialHydrateResolve) {
                const res = initialHydrateResolve;
                initialHydrateResolve = null;
                res(true);
            }
        });
        window.addEventListener('storage', function (ev) {
            if (!ev || ev.key !== PREFS_KEY || !ev.newValue) return;
            try { applyIncomingPrefs(JSON.parse(ev.newValue)); } catch (e) { /* ignore */ }
        });
    }

    function waitForInitialPrefsHydrate(timeoutMs) {
        return new Promise(function (resolve) {
            let done = false;
            const finish = function () {
                if (done) return;
                done = true;
                initialHydrateResolve = null;
                resolve(true);
            };
            initialHydrateResolve = finish;
            try {
                window.dispatchEvent(new CustomEvent('autobrow:builtin-prefs-request', {
                    detail: JSON.stringify({ scriptId: SCRIPT_ID })
                }));
            } catch (e) { finish(); return; }
            setTimeout(finish, timeoutMs || 180);
        });
    }

    function start() {
        loadLocalPrefs();
        hookPrefsSync();
        mountStatusPill();
        overridePrompts();
        hookWindowOpen();
        hookAnchorDownloadClicks();
        hookPortalDownloadEvents();
        hookIssueAjaxObserver();
        hookAlertify();
        waitForInitialPrefsHydrate(180).then(function () {
            syncControlButtons();
            if (!scriptPrefs.enabled) {
                setPill('Off · Scroll only', 'Scrolling to balances…', 'warn');
            } else {
                emitRunState(true);
            }
            return run();
        }).catch(function (e) {
            setPill('Script error', String(e), 'error');
            record('error', 'Script exception: ' + e);
            closeSoon();
        });
    }

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });

})();
