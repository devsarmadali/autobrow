// ==UserScript==
// @name         Auto Issue Combined PT10 Challan, Handle Prompts, & Close Window
// @namespace    autobrow
// @match        http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*
// @run-at       document-idle
// @grant        none
// @version      1.9.0
// @author       Autobrow
// @description  Legacy fallback: issue Combined PT10, handle prompts, and close window with draggable abort-close pill. Yields automatically if Auto Adjust PT5 is active.
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;
    if (window.__abPt10CombinedLoaded) return;
    if (window.__abPt5AutoLoaded) return; // Yield to modern Auto Adjust PT5 script
    window.__abPt10CombinedLoaded = true;

    const SCRIPT_ID = 'builtin-pt10-combined';
    const POS_KEY = 'AB_POS_PT10_COMBINED';
    let closeTimer = null;
    let closeTick = null;
    let pillStatusEl = null;
    let cancelBtnEl = null;

    function emitLog(level, message) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-log', {
                detail: { scriptId: SCRIPT_ID, level, message }
            }));
        } catch (e) { /* ignore */ }
    }

    function resolveTheme() {
        const attr = document.documentElement && document.documentElement.dataset && document.documentElement.dataset.autobrowTheme;
        if (attr === 'dark' || attr === 'light') return attr;
        try { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
        catch (e) { return 'light'; }
    }

    function mountPill() {
        if (!document.body || document.getElementById('ab-pt10-comb-pill')) return;
        const host = document.createElement('div');
        host.id = 'ab-pt10-comb-pill';
        const shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = [
            ':host{all:initial}',
            '.pill{--bg:#fff;--ink:#0f172a;--line:#cbd5e1;--mut:#64748b;--acc:#4f46e5;--red:#dc2626;position:fixed;left:18px;bottom:18px;z-index:2147483647;display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:11px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:600 11.5px/1.3 "Segoe UI",system-ui,sans-serif;box-shadow:0 12px 28px -8px rgba(15,23,42,.28);cursor:grab;user-select:none;max-width:280px}',
            '.pill[data-theme="dark"]{--bg:#0f172a;--ink:#f8fafc;--line:#334155;--mut:#94a3b8}',
            '.grip{color:var(--mut);letter-spacing:-1px;font-size:11px}',
            '.txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            'button{border:1px solid var(--line);background:transparent;color:var(--red);font:700 10.5px/1 system-ui,sans-serif;padding:4px 7px;border-radius:6px;cursor:pointer;white-space:nowrap}',
            'button:hover{background:rgba(220,38,38,.12)}'
        ].join('');
        const pill = document.createElement('div');
        pill.className = 'pill';
        pill.dataset.theme = resolveTheme();
        pill.title = 'Drag to move · Double-click to reset';

        const grip = document.createElement('span');
        grip.className = 'grip';
        grip.textContent = '⋮⋮';
        pillStatusEl = document.createElement('span');
        pillStatusEl.className = 'txt';
        pillStatusEl.textContent = 'PT10 Combined: starting…';
        cancelBtnEl = document.createElement('button');
        cancelBtnEl.type = 'button';
        cancelBtnEl.textContent = 'Cancel Close';
        cancelBtnEl.hidden = true;
        cancelBtnEl.addEventListener('click', function () {
            if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
            if (closeTick) { clearInterval(closeTick); closeTick = null; }
            cancelBtnEl.hidden = true;
            setStatus('Auto-close cancelled');
            emitLog('info', 'Auto-close cancelled by user');
        });

        pill.appendChild(grip);
        pill.appendChild(pillStatusEl);
        pill.appendChild(cancelBtnEl);
        shadow.appendChild(style);
        shadow.appendChild(pill);
        document.body.appendChild(host);

        try {
            const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
            if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
                pill.style.left = Math.max(8, Math.min(window.innerWidth - 180, saved.left)) + 'px';
                pill.style.top = Math.max(8, Math.min(window.innerHeight - 44, saved.top)) + 'px';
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
            pill.style.bottom = '';
            try { localStorage.removeItem(POS_KEY); } catch (err) { /* ignore */ }
        });
        window.addEventListener('autobrow:theme-change', function (ev) {
            if (ev && ev.detail && ev.detail.theme) pill.dataset.theme = ev.detail.theme;
        });
    }

    function setStatus(text) {
        if (pillStatusEl) pillStatusEl.textContent = text;
    }

    function scheduleClose(ms) {
        const end = Date.now() + ms;
        if (cancelBtnEl) cancelBtnEl.hidden = false;
        setStatus('Closing in ' + Math.ceil(ms / 1000) + 's');
        closeTick = setInterval(function () {
            const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            setStatus('Closing in ' + left + 's');
            if (left <= 0 && closeTick) { clearInterval(closeTick); closeTick = null; }
        }, 500);
        closeTimer = setTimeout(function () {
            window.close();
        }, ms);
    }

    function overridePrompts() {
        window.alert = function (msg) {
            emitLog('info', 'Alert auto-accepted: ' + msg);
        };
        window.confirm = function (msg) {
            emitLog('info', 'Confirm auto-accepted: ' + msg);
            return true;
        };
        window.prompt = function (msg, defaultVal) {
            emitLog('info', 'Prompt auto-accepted: ' + msg);
            return defaultVal || '';
        };
    }

    function run() {
        if (window.__abPt5AutoLoaded) return;
        mountPill();
        overridePrompts();
        setStatus('Selecting Combined PT10…');
        window.scrollBy(0, 3000);

        setTimeout(function () {
            const radioButton = document.querySelector('input[name="Rtype"][value="1"]');
            if (radioButton) {
                radioButton.checked = true;
                const issueButton = document.querySelector('#btnGeneratePT10');
                if (issueButton) {
                    setStatus('Opening PT10 modal…');
                    issueButton.click();

                    setTimeout(function () {
                        const nocCheckbox = document.querySelector('#cbNOC');
                        if (nocCheckbox) {
                            nocCheckbox.style.display = 'block';
                            nocCheckbox.disabled = false;
                            nocCheckbox.click();
                            nocCheckbox.checked = true;

                            if (typeof EnableIssuept10 === 'function') {
                                EnableIssuept10();
                            }

                            setTimeout(function () {
                                const btnNOC = document.querySelector('#btnNOC');
                                if (btnNOC) {
                                    btnNOC.style.display = 'block';
                                    overridePrompts();
                                    btnNOC.click();
                                    if (typeof GenertePT10 === 'function') {
                                        GenertePT10();
                                    }
                                    emitLog('info', 'Combined PT10 issued');
                                    scheduleClose(30000);
                                } else {
                                    setStatus('btnNOC not found');
                                    emitLog('warn', 'btnNOC not found');
                                }
                            }, 2000);
                        } else {
                            setStatus('NOC checkbox missing');
                            emitLog('warn', 'NOC checkbox not found');
                        }
                    }, 2000);
                } else {
                    setStatus('Issue button missing');
                }
            } else {
                setStatus('Combined radio missing');
            }
        }, 2000);
    }

    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run, { once: true });
})();
