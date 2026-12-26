// ==UserScript==
// @name         UIPT: Auto Adjust Balance & Download PT5 Challan
// @namespace    autobrow
// @match        http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*
// @grant        none
// @version      2.7.0
// @author       Autobrow
// @description  Select Current Year or Combined based on previous FY closing balance using adaptive waits (#wrap/Kendo/jQuery idle), issue PT5, allow manual Current Year/Combined override & Stop before issuance, show draggable live status/cancel-close pill, and log outcomes to Autobrow.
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
        CLOSE_ON_MESSAGE: true,      // close tab when blocked / already-issued / error message appears
        CLOSE_DELAY_MS: 2000,        // delay before closing after a message
        FINAL_CLOSE_MS: 75000,       // fallback close after clicking Issue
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
    let pillStopBtn = null;
    let pillCurrentBtn = null;
    let pillCombinedBtn = null;
    let pillDotEl = null;

    function isRunActive(id) {
        return id !== 0 && activeRun === id && !halted;
    }

    function clearCloseTimers() {
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (closeCountdownTick) { clearInterval(closeCountdownTick); closeCountdownTick = null; }
        closeScheduled = false;
        if (pillCancelBtn) pillCancelBtn.hidden = true;
    }

    function syncOverrideButtons(selectedVal) {
        if (pillCurrentBtn) {
            pillCurrentBtn.disabled = challanIssued;
            pillCurrentBtn.classList.toggle('active', selectedVal === CONFIG.CURRENT_YEAR_VALUE);
        }
        if (pillCombinedBtn) {
            pillCombinedBtn.disabled = challanIssued;
            pillCombinedBtn.classList.toggle('active', selectedVal === CONFIG.COMBINED_VALUE);
        }
        if (pillStopBtn) {
            pillStopBtn.disabled = challanIssued && activeRun === 0 && !closeScheduled;
        }
    }

    function stopCurrentFlow(reason) {
        activeRun = 0;
        halted = true;
        clearCloseTimers();
        const msg = reason || 'Stopped by user';
        setPill('Stopped', challanIssued ? 'Challan already issued' : 'Choose Current Year or Combined', 'warn');
        syncOverrideButtons(getCheckedRadioValue());
        emitLog('warn', msg);
    }

    function getCheckedRadioValue() {
        const checked = document.querySelector('input[name="Rtype"]:checked');
        return checked ? String(checked.value) : '';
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
        syncOverrideButtons(getCheckedRadioValue());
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
            '.pill{--bg:#fff;--ink:#0f172a;--ink2:#475569;--line:#cbd5e1;--mut:#64748b;--wash:#f1f5f9;--teal:#0d9488;--amb:#d97706;--red:#dc2626;position:fixed;right:18px;bottom:18px;z-index:2147483647;width:236px;max-width:calc(100vw - 24px);padding:9px 10px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:11.5px/1.35 "Segoe UI",system-ui,sans-serif;box-shadow:0 16px 34px -10px rgba(15,23,42,.28);cursor:grab;user-select:none}',
            '.pill[data-theme="dark"]{--bg:#0f172a;--ink:#f8fafc;--ink2:#cbd5e1;--line:#334155;--mut:#94a3b8;--wash:#1e293b}',
            '.row{display:flex;align-items:center;justify-content:space-between;gap:6px}',
            '.ttl{display:flex;align-items:center;gap:5px;min-width:0;font-weight:700;font-size:11.5px;flex:1}',
            '.ttl-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.grip{color:var(--mut);letter-spacing:-1px;font-size:11px;flex-shrink:0}',
            '.dot{width:7px;height:7px;border-radius:50%;background:var(--teal);flex-shrink:0}',
            '.dot[data-state="warn"]{background:var(--amb)}',
            '.dot[data-state="error"]{background:var(--red)}',
            '.detail{margin-top:3px;font-size:10.5px;color:var(--ink2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.actions{display:flex;align-items:center;gap:5px;margin-top:7px;flex-wrap:wrap}',
            'button{border:1px solid var(--line);background:var(--wash);color:var(--ink);font:600 10.5px/1 system-ui,sans-serif;padding:5px 7px;border-radius:7px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}',
            'button:hover:not(:disabled){border-color:var(--teal);color:var(--teal)}',
            'button:disabled{opacity:.45;cursor:not-allowed}',
            'button.mode{flex:1;text-align:center}',
            'button.mode.active{background:var(--teal);border-color:var(--teal);color:#fff}',
            'button.stop{background:transparent;color:var(--red);border-color:rgba(220,38,38,.35);padding:3px 6px;flex-shrink:0}',
            'button.stop:hover:not(:disabled){background:rgba(220,38,38,.12);border-color:var(--red);color:var(--red)}',
            'button.cancel-close{width:100%;background:transparent;color:var(--amb);border-color:rgba(217,119,6,.45)}',
            'button.cancel-close:hover:not(:disabled){background:rgba(217,119,6,.12);border-color:var(--amb);color:var(--amb)}'
        ].join('');

        const pill = document.createElement('div');
        pill.className = 'pill';
        pill.dataset.theme = resolveTheme();
        pill.title = 'Drag to move · Double-click to reset position';
        pillEl = pill;

        const top = document.createElement('div');
        top.className = 'row';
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
        pillStatusEl.textContent = 'PT5 Auto: starting…';
        ttl.appendChild(grip);
        ttl.appendChild(pillDotEl);
        ttl.appendChild(pillStatusEl);

        pillStopBtn = document.createElement('button');
        pillStopBtn.id = 'ab-btn-stop';
        pillStopBtn.type = 'button';
        pillStopBtn.className = 'stop';
        pillStopBtn.textContent = 'Stop';
        pillStopBtn.title = 'Stop auto flow and cancel auto-close';
        pillStopBtn.addEventListener('click', function () {
            stopCurrentFlow('Stopped by user via Stop button');
        });

        top.appendChild(ttl);
        top.appendChild(pillStopBtn);
        pillDetailEl = document.createElement('div');
        pillDetailEl.className = 'detail';
        pillDetailEl.textContent = 'Waiting for ledger tables…';

        const actions = document.createElement('div');
        actions.className = 'actions';

        pillCurrentBtn = document.createElement('button');
        pillCurrentBtn.id = 'ab-btn-current';
        pillCurrentBtn.type = 'button';
        pillCurrentBtn.className = 'mode';
        pillCurrentBtn.textContent = 'Current Year';
        pillCurrentBtn.title = 'Switch to Current Year and re-run issuance (before challan is issued)';
        pillCurrentBtn.addEventListener('click', function () {
            manualSelectAndComplete(CONFIG.CURRENT_YEAR_VALUE);
        });

        pillCombinedBtn = document.createElement('button');
        pillCombinedBtn.id = 'ab-btn-combined';
        pillCombinedBtn.type = 'button';
        pillCombinedBtn.className = 'mode';
        pillCombinedBtn.textContent = 'Combined';
        pillCombinedBtn.title = 'Switch to Combined and re-run issuance (before challan is issued)';
        pillCombinedBtn.addEventListener('click', function () {
            manualSelectAndComplete(CONFIG.COMBINED_VALUE);
        });

        pillCancelBtn = document.createElement('button');
        pillCancelBtn.id = 'ab-btn-cancel-close';
        pillCancelBtn.type = 'button';
        pillCancelBtn.className = 'cancel-close';
        pillCancelBtn.textContent = 'Cancel Close';
        pillCancelBtn.hidden = true;
        pillCancelBtn.addEventListener('click', cancelClose);

        actions.appendChild(pillCurrentBtn);
        actions.appendChild(pillCombinedBtn);
        actions.appendChild(pillCancelBtn);

        pill.appendChild(top);
        pill.appendChild(pillDetailEl);
        pill.appendChild(actions);
        shadow.appendChild(style);
        shadow.appendChild(pill);
        document.body.appendChild(host);

        try {
            const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
            if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
                pill.style.left = Math.max(8, Math.min(window.innerWidth - 244, saved.left)) + 'px';
                pill.style.top = Math.max(8, Math.min(window.innerHeight - 96, saved.top)) + 'px';
                pill.style.right = 'auto';
                pill.style.bottom = 'auto';
            }
        } catch (e) { /* ignore */ }

        pill.addEventListener('pointerdown', function (e) {
            if (e.target.closest('button')) return;
            const r = pill.getBoundingClientRect();
            const sx = e.clientX, sy = e.clientY, il = r.left, it = r.top;
            pill.style.cursor = 'grabbing';
            function move(me) {
                const l = Math.max(8, Math.min(window.innerWidth - r.width - 8, il + me.clientX - sx));
                const t = Math.max(8, Math.min(window.innerHeight - r.height - 8, it + me.clientY - sy));
                pill.style.left = Math.round(l) + 'px';
                pill.style.top = Math.round(t) + 'px';
                pill.style.right = 'auto';
                pill.style.bottom = 'auto';
            }
            function up() {
                pill.style.cursor = 'grab';
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                try {
                    const pr = pill.getBoundingClientRect();
                    localStorage.setItem(POS_KEY, JSON.stringify({ left: Math.round(pr.left), top: Math.round(pr.top) }));
                } catch (err) { /* ignore */ }
            }
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
        });
        pill.addEventListener('dblclick', function (e) {
            if (e.target.closest('button')) return;
            pill.style.left = '';
            pill.style.top = '';
            pill.style.right = '';
            pill.style.bottom = '';
            try { localStorage.removeItem(POS_KEY); } catch (err) { /* ignore */ }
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
        setPill('Closing in ' + Math.ceil(ms / 1000) + 's', 'Click Cancel Close to keep open', 'warn');
        closeCountdownTick = setInterval(function () {
            const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            if (pillStatusEl) pillStatusEl.textContent = 'Closing in ' + left + 's';
            if (left <= 0 && closeCountdownTick) { clearInterval(closeCountdownTick); closeCountdownTick = null; }
        }, 500);
        closeTimer = setTimeout(function () { window.close(); }, ms);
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

    function hookAlertify() {
        if (!window.alertify) {
            console.warn('[PT5 auto] alertify not found; message hooks not installed');
            return;
        }
        ['confirm', 'alert'].forEach(function (name) {
            const original = window.alertify[name];
            if (typeof original !== 'function') return;

            window.alertify[name] = function () {
                try {
                    const text = [...arguments]
                        .filter(function (a) { return typeof a === 'string'; })
                        .join(' - ');
                    halted = true;
                    record('message', text);
                    closeSoon();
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

        const radio = document.querySelector('input[name="Rtype"][value="' + value + '"]');
        if (!radio) {
            record('error', 'Radio not found for value ' + value);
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

        const checked = document.querySelector('input[name="Rtype"]:checked');
        if (!checked || checked.value !== value) {
            record('error', 'Radio verification failed: expected ' + value + ' (' + name +
                '), found ' + (checked ? checked.value : 'none'));
            return false;
        }

        syncOverrideButtons(checked.value);
        return true;
    }

    async function closeIssuanceModalIfOpen() {
        try {
            if (window.jQuery) {
                const kw = window.jQuery('#modal_Billissance').data('kendoWindow');
                if (kw && typeof kw.close === 'function') kw.close();
            }
        } catch (e) { /* ignore */ }
        try {
            if (window.alertify && typeof window.alertify.closeAll === 'function') {
                window.alertify.closeAll();
            }
        } catch (e) { /* ignore */ }
        const content = document.getElementById('modal_Billissance');
        const wrap = content && content.closest('.k-window');
        if (wrap && wrap.style.display !== 'none') {
            const closeBtn = wrap.querySelector('.k-window-action, .k-i-close');
            if (closeBtn && typeof closeBtn.click === 'function') {
                try { closeBtn.click(); } catch (e) { /* ignore */ }
            }
        }
        const cb = document.getElementById('cbNOC');
        if (cb && cb.checked) cb.checked = false;
        const closed = await waitFor(function () {
            return !isConfirmModalOpen();
        }, 4000, 100);
        return Boolean(closed);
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

        // 3. Wait for the confirmation modal, a blocked message, or an error
        const outcome = await waitAdaptive(function () {
            if (halted || !isRunActive(runId)) return 'halted';
            if (isBlocked()) return 'blocked';
            if (isConfirmModalOpen()) return 'modal';
            return null;
        }, CONFIG.MODAL_TIMEOUT_MS, CONFIG.MAX_WAIT_MS, CONFIG.POLL_MS, runId);

        if (!isRunActive(runId) || outcome === 'halted') return;

        if (outcome === 'blocked') {
            const msg = (document.getElementById('msgDiv') || {}).textContent || '';
            record('blocked', msg.trim());
            return closeSoon();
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
        challanIssued = true;
        syncOverrideButtons(getCheckedRadioValue());
        btnNOC.click();
        setPill('Challan issued', 'Auto-closing soon…', 'ok');
        record('submitted', 'Issue clicked');

        // 6. Fallback close with live countdown & Cancel Close button.
        closeSoon(CONFIG.FINAL_CLOSE_MS);
    }

    async function manualSelectAndComplete(radioValue) {
        if (challanIssued) {
            setPill('Challan already issued', 'Cannot switch mode after issuance', 'warn');
            syncOverrideButtons(getCheckedRadioValue());
            return;
        }
        const label = radioValue === CONFIG.CURRENT_YEAR_VALUE ? 'Current Year' : 'Combined';
        const id = ++runSeq;
        activeRun = id;
        halted = false;
        clearCloseTimers();

        syncOverrideButtons(radioValue);
        setPill('Switching…', 'Closing dialog & selecting ' + label, 'warn');
        emitLog('info', 'Manual override: switching to ' + label);

        await closeIssuanceModalIfOpen();
        if (!isRunActive(id) || challanIssued) return;

        const ok = await selectRadioVerified({ value: radioValue, balance: 'manual' }, id);
        if (!isRunActive(id)) return;
        if (!ok) {
            setPill('Switch failed', 'Could not select ' + label, 'error');
            return;
        }
        revealBalances();
        setPill(label + ' (manual)', 'Re-running issuance flow', 'ok');
        await completeIssueFlow(id);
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

        // Show the balances once the ledger stabilizes (no intrusive 8s scroll loop)
        revealBalances();

        // 1. Choose Current Year / Combined (verified, handlers settled)
        const decision = decideRadio();
        if (!decision) return closeSoon();
        setPill(
            decision.value === CONFIG.CURRENT_YEAR_VALUE ? 'Current Year' : 'Combined',
            'Prev balance: ' + decision.balance,
            'ok'
        );
        syncOverrideButtons(decision.value);
        if (!(await selectRadioVerified(decision, id))) {
            if (isRunActive(id)) return closeSoon();
            return;
        }
        revealBalances();   // re-apply after the radio re-render
        if (!isRunActive(id)) return;

        await completeIssueFlow(id);
    }

    function start() {
        mountStatusPill();
        overridePrompts();
        hookAlertify();
        run().catch(function (e) {
            setPill('Script error', String(e), 'error');
            record('error', 'Script exception: ' + e);
            closeSoon();
        });
    }

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });

})();
