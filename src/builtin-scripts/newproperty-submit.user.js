// ==UserScript==
// @name         NewProperty: Submit by PIN (Manual / Auto)
// @namespace    autobrow
// @version      1.4.0
// @author       Autobrow
// @description  Newly Added Properties Search: extract PINs via Kendo pagination, then search each PIN with adaptive waits, real-click the row Action menu (verifying #hdnPin), and Submit. Manual or Auto with resume support.
// @match        http://116.0.52.52:82/Property/NewProperty*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (document.getElementById('npx-root')) return;
    if (window.top !== window.self) return;
    if (!document.body) return;

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = { prefs: 'NP_SUBMIT_PREFS_V1', state: 'NP_SUBMIT_STATE_V1' };

    // input id -> default (milliseconds unless noted)
    const FIELDS = {
        remarks: 'Verified and submitted after data entry review',
        tBaseWait: 8000,  // normal wait for any portal step; exits early when ready
        tMaxWait: 45000,  // ceiling while portal stays busy (extends in 5s steps)
        tSettle: 250,     // short settle after step completes
        tGap: 600,        // between PINs
        pinCol: ''        // optional: PIN column header text or 1-based number
    };

    const FIXED = {
        initial: 400,
        resume: 1500,       // brief pause after a page reload before continuing
        element: 12000,
        windowClose: 30000
    };
    const POLL = 120;
    const LOG_LIMIT = 200;
    const MAX_PAGES = 500;
    const MIN_REMARKS = 13; // the page requires more than 12 characters

    const STEPS = ['Search', 'Menu', 'Submit', 'Confirm'];
    const STAT_LABELS = ['Done', 'Skipped', 'Left'];
    const DESCRIPTIONS = {
        manual: 'Clicks Search, takes the first PIN in the table, then searches that PIN and submits it.',
        auto: 'Clicks Search, extracts every PIN from the table, then submits them one by one. Resumes after a reload.'
    };

    // =====================================================
    // STORAGE
    // =====================================================

    const store = {
        get(key, fallback) {
            try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
            catch (e) { return fallback; }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
        }
    };

    // =====================================================
    // UI (Shadow DOM)
    // =====================================================

    const STYLE = `
:host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }

        .panel {
            --ink:#17233a; --ink-2:#44526b; --mute:#6f7c91; --line:#e3e8ef; --wash:#f3f5f9; --surface:#fff;
            --teal:#0b7a66; --teal-wash:#ddf2ec; --amber:#92570a; --amber-wash:#fcefd6;
            --red:#b42318; --red-wash:#fde7e4; --focus:#2f6feb;
            --sans:"Segoe UI Variable","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;
            --mono:ui-monospace,"Cascadia Mono",Consolas,monospace;
            position: fixed; left: 20px; bottom: 20px; width: 206px; max-width: calc(100vw - 24px);
            background: var(--surface); color: var(--ink);
            border: 1px solid var(--line); border-radius: 16px;
            box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 14px 34px -10px rgba(16,24,40,.28);
            font: 12.5px/1.4 var(--sans); z-index: 2147483647; overflow: hidden;
            transition: width .26s cubic-bezier(.22,1,.36,1);
        }
        .panel.open { width: 284px; }
        .panel:not(.open) header { height: 40px; padding: 0 5px 0 10px; }
        .panel:not(.open) .ttl { gap: 5px; }
        .panel:not(.open) .ttl strong { font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
        .panel:not(.open) .modes { padding: 0 10px 10px; }
        .panel:not(.open) .tab { height: 26px; font-size: 11.5px; }
        button, input, textarea, summary { font: inherit; color: inherit; }
        button { cursor: pointer; }
        button:disabled, input:disabled, textarea:disabled { cursor: not-allowed; opacity: .55; }
        :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

        header { display:flex; align-items:center; justify-content:space-between; height:44px; padding:0 6px 0 14px; cursor:pointer; user-select:none; }
        .ttl { display:flex; align-items:center; gap:8px; min-width:0; }
        .ttl strong { font-size:13px; font-weight:650; white-space:nowrap; }
        .pill { display:inline-flex; align-items:center; gap:6px; height:20px; padding:0 8px; border-radius:10px; background:var(--wash); color:var(--ink-2); font-size:11px; white-space:nowrap; font-variant-numeric:tabular-nums; }
        .pill i { width:7px; height:7px; border-radius:50%; background:#9aa5b8; }
        .panel[data-phase="running"] .pill { background:var(--teal-wash); color:var(--teal); }
        .panel[data-phase="running"] .pill i { background:var(--teal); animation:pulse 1.4s ease-in-out infinite; }
        .panel[data-phase="done"] .pill { background:var(--teal-wash); color:var(--teal); }
        .panel[data-phase="done"] .pill i { background:var(--teal); }
        .panel[data-phase="stopped"] .pill { background:var(--amber-wash); color:var(--amber); }
        .panel[data-phase="stopped"] .pill i { background:var(--amber); }
        .panel[data-phase="error"] .pill { background:var(--red-wash); color:var(--red); }
        .panel[data-phase="error"] .pill i { background:var(--red); }
        @keyframes pulse { 50% { opacity:.35; } }

        .icons { display:flex; gap:2px; }
        .icon { width:28px; height:28px; border:0; border-radius:8px; background:transparent; color:var(--mute); display:grid; place-items:center; transition:background .15s,color .15s; }
        .icon:hover { background:var(--wash); color:var(--ink); }
        .icon.close:hover { background:var(--red-wash); color:var(--red); }
        .icon svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; transition:transform .3s cubic-bezier(.3,.7,.2,1); }
        .panel.open #chev { transform:rotate(180deg); }

        .modes { padding:0 14px 12px; }
        .collapse { display:grid; grid-template-rows:0fr; transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1); }
        .panel.open .collapse { grid-template-rows:1fr; }
        .collapse-in { min-height:0; overflow:hidden; visibility:hidden; transition:visibility 0s linear .26s; }
        .panel.open .collapse-in { visibility:visible; transition-delay:0s; }
        .body { padding:14px; border-top:1px solid var(--line); max-height:var(--ab-body-max, calc(100vh - 160px)); overflow-y:auto; }

        .mini { display:none; height:3px; background:var(--wash); }
        .mini i { display:block; height:100%; width:0; background:var(--teal); transition:width .25s; }
        .panel[data-phase="running"]:not(.open) .mini { display:block; }

        .tabs { position:relative; display:grid; grid-template-columns:1fr 1fr; padding:3px; background:var(--wash); border-radius:11px; }
        .thumb { position:absolute; top:3px; bottom:3px; left:3px; width:calc(50% - 3px); border-radius:8px; background:var(--ink); transition:transform .22s cubic-bezier(.3,.7,.2,1); }
        .panel[data-mode="manual"] .thumb { transform:translateX(100%); }
        .tab { position:relative; z-index:1; height:28px; border:0; background:transparent; border-radius:8px; font-weight:600; font-size:12px; color:var(--ink-2); transition:color .18s; }
        .tab[aria-selected="true"] { color:#fff; }
        .panel[data-phase="running"] .tabs { pointer-events:none; opacity:.55; }

        .desc { margin:0 0 12px; font-size:12px; color:var(--ink-2); }

        .setup { border:0; padding:0; margin:0; min-width:0; }
        .panel[data-phase="running"]:not(.show-settings) .setup { display:none; }

        .field-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:5px; }
        label { font-size:12px; font-weight:600; }
        label .muted { font-weight:400; color:var(--mute); margin-left:4px; }
        .count { font-size:11.5px; color:var(--mute); font-variant-numeric:tabular-nums; }

        textarea, input[type="number"], input[type="text"] { width:100%; border:1px solid #d3dae5; border-radius:8px; background:#fff; padding:8px 10px; }
        textarea { height:92px; resize:vertical; font-family:var(--mono); font-size:12px; line-height:1.55; }
        input[type="number"], input[type="text"] { height:30px; }
        input[type="number"] { font-variant-numeric:tabular-nums; }
        .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
        .field label { display:block; margin-bottom:5px; }
        .row-between { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:7px; }
        .hint { font-size:11.5px; color:var(--mute); }
        .link { border:0; background:none; padding:2px 0; color:var(--ink-2); font-size:11.5px; text-decoration:underline; text-underline-offset:2px; white-space:nowrap; }
        .link:hover { color:var(--ink); }
        .block { margin-top:12px; }
        .chk { display:flex; align-items:center; gap:8px; margin-top:12px; font-weight:500; }

        details.timing { margin-top:10px; border-top:1px solid var(--line); padding-top:10px; }
        details.timing summary { cursor:pointer; font-weight:600; font-size:12px; color:var(--ink-2); list-style:none; display:flex; align-items:center; gap:6px; }
        details.timing summary::-webkit-details-marker { display:none; }
        details.timing summary::before { content:"▸"; font-size:10px; transition:transform .15s; }
        details.timing[open] summary::before { transform:rotate(90deg); }
        details.timing .grid2 { margin-top:10px; }
        details.timing .unit { color:var(--mute); font-weight:400; }

        .run { margin-bottom:4px; }
        .panel[data-phase="idle"] .run { display:none; }
        .panel:not([data-phase="idle"]) .run { margin-bottom:14px; }
        .run-top { display:flex; justify-content:space-between; align-items:flex-end; gap:10px; }
        .run-title { font-size:14.5px; font-weight:650; letter-spacing:-.2px; overflow-wrap:anywhere; }
        .run-sub { color:var(--ink-2); font-size:12px; margin-top:1px; }
        .clock { font-family:var(--mono); font-size:21px; font-weight:600; letter-spacing:-.5px; font-variant-numeric:tabular-nums; line-height:1; }
        .panel:not([data-phase="running"]) .clock { display:none; }

        .steps { list-style:none; margin:10px 0 0; padding:0; display:flex; gap:6px; }
        .step { position:relative; flex:1; height:28px; border-radius:8px; overflow:hidden; background:var(--wash); color:var(--mute); border:1px solid transparent; display:flex; align-items:center; justify-content:center; font-size:11px; }
        .step .fill { position:absolute; inset:0 auto 0 0; width:0; background:var(--teal-wash); }
        .step .t { position:relative; }
        .step.active { border-color:var(--teal); color:var(--ink); font-weight:600; }
        .step.done { background:var(--teal-wash); color:var(--teal); font-weight:600; }
        .step.done .t::before { content:"✓ "; }

        .bar { height:5px; background:var(--wash); border-radius:3px; overflow:hidden; margin-top:10px; }
        .bar i { display:block; height:100%; width:0; background:var(--teal); border-radius:3px; transition:width .25s; }
        .stats { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:10px; }
        .stat { background:var(--wash); border-radius:8px; padding:6px 8px; }
        .stat b { display:block; font-size:15px; font-weight:650; font-variant-numeric:tabular-nums; }
        .stat span { font-size:10.5px; color:var(--mute); }
        .run-foot { display:flex; justify-content:space-between; align-items:center; margin-top:10px; font-size:11.5px; color:var(--mute); }
        .run-foot b { font-family:var(--mono); font-weight:600; color:var(--ink-2); }

        .actions { display:flex; gap:6px; margin-top:12px; }
        .btn { flex:1; height:36px; border:0; border-radius:9px; font-weight:650; align-items:center; justify-content:center; display:inline-flex; transition:filter .15s; }
        .btn:hover:not(:disabled) { filter:brightness(1.07); }
        .btn.primary { background:var(--teal); color:#fff; }
        .btn.danger { background:var(--red); color:#fff; }
        .btn.ghost { background:var(--wash); color:var(--ink); flex:0 0 auto; padding:0 12px; }
        .stop, .toggle { display:none; }
        .panel[data-phase="running"] .start { display:none; }
        .panel[data-phase="running"] .stop, .panel[data-phase="running"] .toggle { display:inline-flex; }

        .msg { margin:8px 0 0; padding:6px 9px; border-radius:8px; background:var(--wash); color:var(--ink-2); font-size:11.5px; overflow-wrap:anywhere; }
        .msg:empty { display:none; }
        .msg.ok { background:var(--teal-wash); color:#075c4c; }
        .msg.warn { background:var(--amber-wash); color:var(--amber); }
        .msg.error { background:var(--red-wash); color:var(--red); }

        .log { height:108px; overflow:auto; margin-top:10px; padding:6px 8px; background:var(--wash); border-radius:8px; font:10.5px/1.5 var(--mono); color:var(--ink-2); }
        .log div { overflow-wrap:anywhere; }
        .log .success { color:#075c4c; }
        .log .warning { color:var(--amber); }
        .log .error { color:var(--red); }
        .logtools { display:flex; justify-content:space-between; margin-top:6px; }

        @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation:none !important; transition:none !important; } }
        .panel[data-theme="dark"] {
            --ink: #f1f5f9;
            --ink-2: #cbd5e1;
            --mute: #94a3b8;
            --line: #334155;
            --wash: #1e293b;
            --surface: #0f172a;
            --teal: #14b8a6;
            --teal-wash: rgba(20, 184, 166, 0.16);
            --amber: #fbbf24;
            --amber-wash: rgba(245, 158, 11, 0.18);
            --red: #f87171;
            --red-wash: rgba(239, 68, 68, 0.18);
            --focus: #6366f1;
            box-shadow: 0 2px 6px rgba(0,0,0,.35), 0 18px 38px -10px rgba(0,0,0,.68);
        }
        .panel[data-theme="dark"] input[type="text"],
        .panel[data-theme="dark"] input[type="number"],
        .panel[data-theme="dark"] textarea,
        .panel[data-theme="dark"] select {
            background: #1e293b;
            color: #f8fafc;
            border-color: #475569;
        }
        .panel[data-theme="dark"] .tab[aria-selected="true"] {
            background: #4f46e5;
            color: #ffffff;
        }
        .panel[data-theme="dark"] .thumb {
            background: #4f46e5;
        }
        .icon.close.armed {
            background: var(--red) !important;
            color: #ffffff !important;
            width: auto !important;
            padding: 0 7px !important;
            font-size: 10.5px;
            font-weight: 700;
        }
        .grip {
            color: var(--mute);
            font-size: 12px;
            line-height: 1;
            letter-spacing: -1px;
            cursor: grab;
            user-select: none;
        }
        header { cursor: grab; touch-action: none; }
        header.dragging { cursor: grabbing; }

    `;

    const mountPanelTemplate = (targetRoot) => {
        const styleEl = document.createElement('style');
        styleEl.textContent = STYLE;
        const tpl = document.createElement('template');
        tpl.innerHTML = `
<div class="panel" id="panel" data-phase="idle" data-mode="manual">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>New Property</strong>
                <span class="pill"><i></i><span id="pillText">Idle</span></span>
            </div>
            <div class="icons">
                <button class="icon" id="toggleOpen" type="button" aria-expanded="false" aria-label="Expand panel" title="Expand">
                    <svg id="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>
                </button>
                <button class="icon close" id="closeBtn" type="button" aria-label="Close panel" title="Close">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
                </button>
            </div>
        </header>

        <div class="modes">
            <div class="tabs" role="tablist" aria-label="Mode" id="tabs">
                <span class="thumb"></span>
                <button class="tab" role="tab" data-mode="auto" aria-selected="false" type="button">Auto</button>
                <button class="tab" role="tab" data-mode="manual" aria-selected="true" type="button">Manual</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body">

            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">
                <div data-view="auto" hidden>
                    <div class="field-head">
                        <label for="pins">PIN queue<span class="muted">one per line</span></label>
                        <span class="count" id="pinCount">0 PINs</span>
                    </div>
                    <textarea id="pins" spellcheck="false" placeholder="Filled when Start extracts the PINs"></textarea>
                    <div class="row-between">
                        <span class="hint">Handled PINs leave the list.</span>
                        <button class="link" id="clearPins" type="button">Clear list</button>
                    </div>
                </div>

                <div class="block">
                    <label for="remarks">Remarks <span class="muted">13+ characters</span></label>
                    <input id="remarks" type="text" maxlength="200" style="margin-top:5px">
                </div>

                <label class="chk"><input type="checkbox" id="autoStart"> Start automatically on page load</label>

                <div class="block">
                    <label for="pinCol">PIN column <span class="muted">optional</span></label>
                    <input id="pinCol" type="text" placeholder="Blank = auto. Header text or number" style="margin-top:5px">
                </div>

                <details class="timing">
                    <summary>Adaptive timing <span class="unit">(milliseconds)</span></summary>
                    <div class="grid2">
                        <div class="field"><label for="tBaseWait">Base wait</label><input id="tBaseWait" type="number" min="1000" step="500"></div>
                        <div class="field"><label for="tMaxWait">Max wait</label><input id="tMaxWait" type="number" min="2000" step="1000"></div>
                        <div class="field"><label for="tSettle">Settle</label><input id="tSettle" type="number" min="0" step="50"></div>
                        <div class="field"><label for="tGap">Between PINs</label><input id="tGap" type="number" min="0" step="100"></div>
                    </div>
                </details>
            </fieldset>

            <div class="run" id="run">
                <div class="run-top">
                    <div>
                        <div class="run-title" id="runTitle">Ready</div>
                        <div class="run-sub" id="runSub"></div>
                    </div>
                    <div class="clock" id="clock" aria-label="Time left in this step">00:00</div>
                </div>
                <ol class="steps" id="steps"></ol>
                <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" id="barWrap"><i id="bar"></i></div>
                <div class="stats" id="stats"></div>
                <div class="run-foot">
                    <span>Elapsed <b id="elapsed">00:00</b></span>
                    <button class="link" id="copySkipped" type="button" hidden>Copy skipped PINs</button>
                </div>
            </div>

            <div class="actions">
                <button class="btn primary start" id="startBtn" type="button">Start</button>
                <button class="btn danger stop" id="stopBtn" type="button">Stop</button>
                <button class="btn ghost toggle" id="toggleBtn" type="button" aria-expanded="false">Settings</button>
            </div>

            <p class="msg" id="msg" role="status" aria-live="polite"></p>

            <details class="timing" id="logBox">
                <summary>Activity log</summary>
                <div class="log" id="log" role="log"></div>
                <div class="logtools">
                    <button class="link" id="copyLog" type="button">Copy log</button>
                    <button class="link" id="clearLog" type="button">Clear log</button>
                </div>
            </details>

        </div></div></div>

        <div class="mini"><i id="miniBar"></i></div>
    </div>
        `;
        targetRoot.appendChild(styleEl);
        targetRoot.appendChild(tpl.content.cloneNode(true));
    };

    const host = document.createElement('div');
    host.id = 'npx-root';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS (v1.8.3)
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-newproperty-submit';
    const AB_POS_KEY = 'AB_POS_NP_SUBMIT';
    let abLastDragAt = 0;
    let abCloseArmed = false;
    let abCloseTimer = null;

    function abEmitLog(level, message) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-log', {
                detail: { scriptId: AB_SCRIPT_ID, level: level || 'info', message: String(message || '') }
            }));
        } catch (e) { /* ignore */ }
    }

    function abEmitRunState(running) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-run-state', {
                detail: { scriptId: AB_SCRIPT_ID, running: Boolean(running) }
            }));
        } catch (e) { /* ignore */ }
    }

    function abSaveRemotePrefs(prefsObj) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-prefs-save', {
                detail: { scriptId: AB_SCRIPT_ID, prefs: prefsObj }
            }));
        } catch (e) { /* ignore */ }
    }

    function abResolveTheme() {
        const attr = document.documentElement && document.documentElement.dataset && document.documentElement.dataset.autobrowTheme;
        if (attr === 'dark' || attr === 'light') return attr;
        try {
            return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        } catch (e) { return 'light'; }
    }

    function abApplyTheme(nextTheme) {
        if (panel) panel.dataset.theme = (nextTheme === 'dark' || nextTheme === 'light') ? nextTheme : abResolveTheme();
    }

    function abAttachDrag(target, handle, storageKey) {
        const margin = 8;
        let active = false, dragging = false, sx = 0, sy = 0, il = 0, it = 0, pid = null, anchor = null;
        const vw = function () { return (document.documentElement && document.documentElement.clientWidth) || window.innerWidth; };
        const vh = function () { return (document.documentElement && document.documentElement.clientHeight) || window.innerHeight; };

        function chromeH() {
            const r = target.getBoundingClientRect();
            const c = target.querySelector('.collapse');
            const ch = c ? c.getBoundingClientRect().height : 0;
            const d = Math.round((r.height || 88) - ch);
            return Math.max(72, d > 0 ? d : 88);
        }

        // Caps the expanded body so the panel always grows away from its anchored edge without needing a re-position.
        function syncBudget() {
            const H = vh();
            const ch = chromeH();
            let avail;
            if (anchor && anchor.anchorY === 'top') {
                avail = Math.floor(H - (anchor.top != null ? anchor.top : margin) - ch - margin - 4);
            } else {
                let b = anchor && anchor.bottom != null ? anchor.bottom : parseFloat(target.style.bottom);
                if (!Number.isFinite(b)) b = target.isConnected ? parseFloat(getComputedStyle(target).bottom) : 20;
                if (!Number.isFinite(b)) b = 20;
                avail = Math.floor(H - b - ch - margin - 4);
            }
            target.style.setProperty('--ab-body-max', Math.max(160, avail) + 'px');
        }

        function applyTop(l, t) {
            const r = target.getBoundingClientRect();
            const w = r.width || 272;
            const h = r.height || 64;
            const maxL = Math.max(margin, vw() - Math.min(w, vw() - margin * 2) - margin);
            const maxT = Math.max(margin, vh() - Math.min(h, vh() - margin * 2) - margin);
            const cl = Math.min(maxL, Math.max(margin, l));
            const ct = Math.min(maxT, Math.max(margin, t));
            target.style.left = Math.round(cl) + 'px';
            target.style.top = Math.round(ct) + 'px';
            target.style.right = 'auto';
            target.style.bottom = 'auto';
            target.style.transform = 'none';
            return { left: Math.round(cl), top: Math.round(ct) };
        }

        function applyAnchor(a) {
            const r = target.getBoundingClientRect();
            const w = r.width || 272;
            const h = r.height || 64;
            const maxX = Math.max(margin, vw() - Math.min(w, vw() - margin * 2) - margin);
            const maxE = Math.max(margin, vh() - Math.min(h, vh() - margin * 2) - margin);
            target.style.transform = 'none';
            if (a.anchorX === 'right') {
                const cr = Math.min(maxX, Math.max(margin, a.right != null ? a.right : margin));
                target.style.right = Math.round(cr) + 'px';
                target.style.left = 'auto';
            } else {
                const cl = Math.min(maxX, Math.max(margin, a.left != null ? a.left : margin));
                target.style.left = Math.round(cl) + 'px';
                target.style.right = 'auto';
            }
            if (a.anchorY === 'bottom') {
                const cb = Math.min(maxE, Math.max(margin, a.bottom != null ? a.bottom : margin));
                target.style.bottom = Math.round(cb) + 'px';
                target.style.top = 'auto';
            } else {
                const ct = Math.min(maxE, Math.max(margin, a.top != null ? a.top : margin));
                target.style.top = Math.round(ct) + 'px';
                target.style.bottom = 'auto';
            }
            syncBudget();
        }

        function commitAnchor(l, t) {
            const r = target.getBoundingClientRect();
            const w = r.width || 272;
            const h = r.height || 64;
            const maxL = Math.max(margin, vw() - Math.min(w, vw() - margin * 2) - margin);
            const maxT = Math.max(margin, vh() - Math.min(h, vh() - margin * 2) - margin);
            const cl = Math.round(Math.min(maxL, Math.max(margin, l)));
            const ct = Math.round(Math.min(maxT, Math.max(margin, t)));
            const isRightHalf = cl + w / 2 >= vw() / 2;
            const xPart = isRightHalf
                ? { right: Math.round(Math.max(margin, vw() - (cl + w))), anchorX: 'right' }
                : { left: cl, anchorX: 'left' };
            const bottom = Math.round(Math.max(margin, vh() - (ct + h)));
            const upwardRoom = vh() - bottom - chromeH() - margin - 4;
            anchor = upwardRoom >= 180
                ? Object.assign({}, xPart, { bottom: bottom, anchorY: 'bottom' })
                : Object.assign({}, xPart, { top: ct, anchorY: 'top' });
            applyAnchor(anchor);
            return anchor;
        }

        function restore() {
            const saved = store.get(storageKey, null);
            if (!saved || (typeof saved.left !== 'number' && typeof saved.right !== 'number')) return;
            const xPart = saved.anchorX === 'right' && typeof saved.right === 'number'
                ? { right: saved.right, anchorX: 'right' }
                : { left: typeof saved.left === 'number' ? saved.left : margin, anchorX: 'left' };
            if (saved.anchorY === 'bottom' && typeof saved.bottom === 'number') {
                anchor = Object.assign({}, xPart, { bottom: saved.bottom, anchorY: 'bottom' });
            } else if (typeof saved.top === 'number') {
                anchor = Object.assign({}, xPart, { top: saved.top, anchorY: 'top' });
                if (!saved.anchorY || saved.top >= vh() * 0.35) {
                    const estH = (target.isConnected && target.getBoundingClientRect().height) || 88;
                    const estBottom = Math.round(Math.max(margin, vh() - (saved.top + estH)));
                    if (vh() - estBottom - 88 - margin - 4 >= 180) {
                        anchor = Object.assign({}, xPart, { bottom: estBottom, anchorY: 'bottom' });
                        store.set(storageKey, anchor);
                    }
                }
            } else if (typeof saved.bottom === 'number') {
                anchor = Object.assign({}, xPart, { bottom: saved.bottom, anchorY: 'bottom' });
            }
            if (anchor) applyAnchor(anchor);
        }

        function onMove(e) {
            if (!active) return;
            if (pid !== null && e.pointerId !== undefined && e.pointerId !== pid) return;
            const dx = e.clientX - sx, dy = e.clientY - sy;
            if (!dragging) {
                if (Math.hypot(dx, dy) < 5) return;
                dragging = true;
                handle.classList.add('dragging');
            }
            applyTop(il + dx, it + dy);
        }

        function onUp() {
            if (!active) return;
            active = false;
            if (dragging) {
                dragging = false;
                abLastDragAt = Date.now();
                handle.classList.remove('dragging');
                const l = parseFloat(target.style.left), t = parseFloat(target.style.top);
                if (Number.isFinite(l) && Number.isFinite(t)) {
                    store.set(storageKey, commitAnchor(l, t));
                }
            }
            if (pid !== null && handle.releasePointerCapture) {
                try { handle.releasePointerCapture(pid); } catch (e) { /* ignore */ }
            }
            pid = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        }

        handle.addEventListener('pointerdown', function (e) {
            if (e.button !== undefined && e.button !== 0) return;
            if (e.target.closest('button, input, select, textarea, a, [role="tab"]')) return;
            active = true;
            dragging = false;
            sx = e.clientX;
            sy = e.clientY;
            const r = target.getBoundingClientRect();
            il = r.left;
            it = r.top;
            pid = typeof e.pointerId === 'number' ? e.pointerId : null;
            if (pid !== null && handle.setPointerCapture) {
                try { handle.setPointerCapture(pid); } catch (err) { /* ignore */ }
            }
            window.addEventListener('pointermove', onMove, { passive: true });
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        });

        handle.addEventListener('dblclick', function (e) {
            if (e.target.closest('button, input, select, textarea, a, [role="tab"]')) return;
            anchor = null;
            target.style.left = '';
            target.style.top = '';
            target.style.right = '';
            target.style.bottom = '';
            target.style.transform = '';
            target.style.removeProperty('--ab-body-max');
            try { localStorage.removeItem(storageKey); } catch (err) { /* ignore */ }
            syncBudget();
        });

        function clampCurrent() {
            if (anchor) { applyAnchor(anchor); return; }
            if (!target.style.left && !target.style.top && !target.style.bottom) { syncBudget(); return; }
            const l = parseFloat(target.style.left);
            if (target.style.bottom && target.style.bottom !== 'auto' && target.style.top === 'auto') {
                const b = parseFloat(target.style.bottom);
                if (Number.isFinite(l) && Number.isFinite(b)) applyAnchor({ left: l, bottom: b, anchorY: 'bottom' });
                return;
            }
            const t = parseFloat(target.style.top);
            if (Number.isFinite(l) && Number.isFinite(t)) applyAnchor({ left: l, top: t, anchorY: 'top' });
        }

        window.addEventListener('resize', clampCurrent, { passive: true });

        restore();
        if (!anchor) syncBudget();
        return { clamp: clampCurrent, syncBudget: syncBudget };
    }

    function abArmClose(btn, warnText) {
        if (abCloseArmed) {
            clearTimeout(abCloseTimer);
            abCloseTimer = null;
            abCloseArmed = false;
            btn.classList.remove('armed');
            btn.textContent = '';
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('aria-hidden', 'true');
            const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('d', 'M6 6l12 12M18 6L6 18');
            svg.appendChild(p);
            btn.appendChild(svg);
            return true;
        }
        abCloseArmed = true;
        btn.classList.add('armed');
        btn.textContent = 'Stop?';
        if (typeof say === 'function') say(warnText || 'Click Stop? again to stop and close.', 'warn');
        clearTimeout(abCloseTimer);
        abCloseTimer = setTimeout(function () {
            abCloseArmed = false;
            btn.classList.remove('armed');
            btn.textContent = '';
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('aria-hidden', 'true');
            const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('d', 'M6 6l12 12M18 6L6 18');
            svg.appendChild(p);
            btn.appendChild(svg);
        }, 3000);
        return false;
    }

    abApplyTheme();
    const abDrag = abAttachDrag(panel, $('head'), AB_POS_KEY);
    window.addEventListener('autobrow:theme-change', function (ev) {
        abApplyTheme(ev && ev.detail ? ev.detail.theme : undefined);
    });
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden && phase === 'running') paint();
    });

    // SPA soft-navigation auto-unmount / auto-remount (prevents stacked panels across routes)
    const AB_ROUTE_RE = /^\/Property\/NewProperty/i;
    let abClosedForUrl = '';

    function abUnmountForRoute() {
        try {
            if (typeof activeRun !== 'undefined' && activeRun) {
                activeRun = 0;
                abEmitRunState(false);
                if (typeof cancelSleep === 'function') cancelSleep();
            }
            if (typeof tick !== 'undefined' && tick) {
                clearInterval(tick);
                tick = null;
            }
        } catch (e) { /* ignore */ }
        if (host && host.isConnected) host.remove();
    }

    function abRemountForRoute() {
        if (!document.body || !host || host.isConnected) return;
        if (location.href === abClosedForUrl) return;
        document.body.appendChild(host);
        if (typeof abDrag !== 'undefined' && abDrag && abDrag.clamp) { abDrag.clamp(); abDrag.syncBudget(); }
    }

    function abHandleRouteCheck() {
        if (AB_ROUTE_RE.test(location.pathname)) {
            abRemountForRoute();
        } else {
            abClosedForUrl = '';
            abUnmountForRoute();
        }
    }

    if (!window.__abSpaNavHooked) {
        window.__abSpaNavHooked = true;
        ['pushState', 'replaceState'].forEach(function (fn) {
            const orig = history[fn];
            if (typeof orig !== 'function') return;
            history[fn] = function () {
                const ret = orig.apply(this, arguments);
                try { window.dispatchEvent(new CustomEvent('autobrow:spa-nav')); } catch (e) { /* ignore */ }
                return ret;
            };
        });
        window.addEventListener('popstate', function () {
            try { window.dispatchEvent(new CustomEvent('autobrow:spa-nav')); } catch (e) { /* ignore */ }
        });
    }
    window.addEventListener('autobrow:spa-nav', abHandleRouteCheck);
    window.addEventListener('autobrow:builtin-route-sync', function (ev) {
        const ids = ev && ev.detail && Array.isArray(ev.detail.matchedIds) ? ev.detail.matchedIds : null;
        if (ids && ids.indexOf(AB_SCRIPT_ID) === -1) {
            abClosedForUrl = '';
            abUnmountForRoute();
        } else if (AB_ROUTE_RE.test(location.pathname)) {
            abRemountForRoute();
        }
    });
    if (!AB_ROUTE_RE.test(location.pathname)) {
        abUnmountForRoute();
    }

    window.addEventListener('autobrow:builtin-command', function (ev) {
        if (!ev || !ev.detail || ev.detail.scriptId !== AB_SCRIPT_ID) return;
        if (ev.detail.action === 'reopen') {
            abClosedForUrl = '';
            if (!host.isConnected && document.body) document.body.appendChild(host);
            if (typeof setOpen === 'function') setOpen(true);
            abDrag.clamp();
        }
    });
    window.addEventListener('autobrow:builtin-prefs-hydrate', function (ev) {
        if (!ev || !ev.detail || ev.detail.scriptId !== AB_SCRIPT_ID) return;
        const incoming = ev.detail.prefs;
        if (!incoming || typeof incoming !== 'object') return;
        try {
            if (localStorage.getItem(KEYS.prefs) != null) return;
            store.set(KEYS.prefs, incoming);
            Object.keys(FIELDS).forEach(function (id) {
                const el = $(id);
                if (incoming[id] !== undefined && el) el.value = incoming[id];
            });
        } catch (e) { /* ignore */ }
    });
    try {
        window.dispatchEvent(new CustomEvent('autobrow:builtin-prefs-request', {
            detail: { scriptId: AB_SCRIPT_ID }
        }));
    } catch (e) { /* ignore */ }


    // =====================================================
    // STATE
    // =====================================================

    let mode = 'manual';
    let phase = 'idle'; // idle | running | done | stopped | error

    let runSeq = 0, activeRun = 0, sleeper = null, tick = null;
    let runStart = 0, runEnd = 0;
    let step = { idx: -1, start: 0, deadline: 0 };

    let queue = [];     // PINs still to do (auto)
    let skipped = [];   // PINs that could not be submitted
    let inflight = null; // PIN whose final Submit was clicked (survives reloads)
    let skipPin = null;  // PIN skipped by clicking OK on the DC Locality alert (OK leaves the page)
    let runFlag = false; // true while an auto run should continue after a reload

    const V = { title: 'Ready', sub: '', done: 0, total: 0, stats: ['0', '0', '0'] };

    class Aborted extends Error {}

    // =====================================================
    // HELPERS
    // =====================================================

    function fmt(ms) {
        const s = Math.max(0, Math.floor(ms / 1000));
        return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }

    function say(text, kind) {
        const el = $('msg');
        el.textContent = text || '';
        el.className = 'msg' + (kind ? ' ' + kind : '');
    }

    function log(message, type) {
        const line = `[${new Date().toLocaleTimeString()}] ${message}`;
        if (type === 'success' || type === 'warning' || type === 'error') abEmitLog(type === 'warning' ? 'warn' : type === 'error' ? 'error' : 'info', message);
        const box = $('log');
        const entry = document.createElement('div');
        if (type) entry.className = type;
        entry.textContent = line;
        box.appendChild(entry);
        while (box.children.length > LOG_LIMIT) box.removeChild(box.firstChild);
        box.scrollTop = box.scrollHeight;
    }

    function num(id) {
        const v = Number($(id).value);
        return Number.isFinite(v) && v >= 0 ? v : FIELDS[id];
    }

    const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const pg = sel => document.querySelector(sel);

    function chk(id) { if (activeRun !== id) throw new Aborted('stopped'); }

    // =====================================================
    // PERSISTED RUN STATE
    // =====================================================

    function persist() {
        store.set(KEYS.state, {
            running: runFlag,
            queue: queue,
            skipped: skipped,
            done: V.done,
            total: V.total,
            inflight: inflight,
            skipPin: skipPin
        });
    }

    function syncPinList() {
        $('pins').value = queue.join('\n');
        updatePinCount();
        persist();
    }

    const pinValue = v => String(v == null ? '' : v).trim();
    const parsePins = () => $('pins').value.split(/\r?\n/).map(pinValue).filter(Boolean);
    function updatePinCount() { $('pinCount').textContent = plural(parsePins().length, 'PIN'); }

    // =====================================================
    // PAINT
    // =====================================================

    function paint() {
        const now = Date.now();
        const running = phase === 'running';
        const remaining = step.deadline ? Math.max(0, step.deadline - now) : 0;

        $('runTitle').textContent = V.title;
        $('runSub').textContent = V.sub;
        $('clock').textContent = fmt(remaining);
        $('elapsed').textContent = fmt(runStart ? (running ? now : runEnd) - runStart : 0);

        const activeIdx = running ? step.idx : (phase === 'done' ? 99 : -1);
        [...$('steps').children].forEach((chip, i) => {
            chip.classList.toggle('done', i < activeIdx);
            chip.classList.toggle('active', running && i === step.idx);
            const fill = chip.firstElementChild;
            fill.style.width = (running && i === step.idx && step.deadline > step.start)
                ? Math.min(100, ((now - step.start) / (step.deadline - step.start)) * 100) + '%' : '0';
        });

        const pct = V.total > 0 ? Math.min(100, ((V.done + skipped.length) / V.total) * 100) : 0;
        $('bar').style.width = pct + '%';
        $('miniBar').style.width = pct + '%';
        $('barWrap').setAttribute('aria-valuenow', String(Math.round(pct)));
        [...$('stats').children].forEach((cell, i) => {
            cell.firstElementChild.textContent = V.stats[i] != null ? V.stats[i] : '0';
        });

        const pill = {
            idle: 'Idle',
            running: V.total ? `${V.done + skipped.length}/${V.total} · ${fmt(remaining)}` : 'Running',
            done: 'Done', stopped: 'Stopped', error: 'Needs attention'
        };
        $('pillText').textContent = pill[phase];
        $('copySkipped').hidden = !(skipped.length > 0 && phase !== 'idle');
    }

    function buildRunLayout() {
        const steps = $('steps');
        steps.replaceChildren();
        STEPS.forEach(label => {
            const li = document.createElement('li');
            li.className = 'step';
            const fill = document.createElement('span'); fill.className = 'fill';
            const text = document.createElement('span'); text.className = 't'; text.textContent = label;
            li.append(fill, text);
            steps.appendChild(li);
        });
        const stats = $('stats');
        stats.replaceChildren();
        STAT_LABELS.forEach(label => {
            const cell = document.createElement('div'); cell.className = 'stat';
            const value = document.createElement('b'); value.textContent = '0';
            const caption = document.createElement('span'); caption.textContent = label;
            cell.append(value, caption);
            stats.appendChild(cell);
        });
    }

    function refreshStats() {
        V.stats = [String(V.done), String(skipped.length), String(queue.length)];
    }

    function setPhase(next) {
        phase = next;
        panel.dataset.phase = next;
        $('startBtn').textContent = next === 'idle' ? 'Start' : 'Start again';
        $('tabs').querySelectorAll('.tab').forEach(t => { t.disabled = next === 'running'; });
        $('setup').disabled = next === 'running';
        if (next !== 'running') {
            panel.classList.remove('show-settings');
            $('toggleBtn').setAttribute('aria-expanded', 'false');
            $('toggleBtn').textContent = 'Settings';
        }
    }

    // =====================================================
    // RUN ENGINE
    // =====================================================

    function beginRun() {
        activeRun = ++runSeq;
        runStart = Date.now();
        runEnd = 0;
        step = { idx: -1, start: 0, deadline: 0 };
        setPhase('running');
        abEmitRunState(true);
        clearInterval(tick);
        tick = setInterval(() => { if (!document.hidden) paint(); }, 200);
        return activeRun;
    }

    function endRun(nextPhase, message, kind) {
        activeRun = 0;
        abEmitRunState(false);
        runFlag = false;
        cancelSleep();
        clearInterval(tick);
        tick = null;
        runEnd = Date.now();
        step.deadline = 0;
        setPhase(nextPhase);
        V.title = { done: 'Finished', stopped: 'Stopped', error: 'Couldn’t continue' }[nextPhase] || V.title;
        V.sub = '';
        persist();
        say(message, kind);
        log(message, kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success');
        paint();
    }

    function setItem(title, sub, idx) {
        V.title = title;
        V.sub = sub || '';
        step = { idx: idx, start: Date.now(), deadline: 0 };
        paint();
    }

    function sleep(ms, label, idx) {
        return new Promise(resolve => {
            const now = Date.now();
            step = { idx: idx, start: now, deadline: now + ms };
            V.sub = label;
            paint();
            sleeper = { resolve, timer: setTimeout(() => { sleeper = null; resolve(true); }, ms) };
        });
    }

    function cancelSleep() {
        if (sleeper) {
            clearTimeout(sleeper.timer);
            const resolve = sleeper.resolve;
            sleeper = null;
            resolve(false);
        }
    }

    async function pause(id, ms, label, idx) {
        await sleep(ms, label, idx);
        chk(id);
    }

    async function waitFor(id, timeout, label, idx, poll, interval) {
        const now = Date.now();
        step = { idx: idx, start: now, deadline: now + timeout };
        V.sub = label;
        paint();
        while (Date.now() < step.deadline) {
            chk(id);
            const result = poll();
            if (result) return result;
            await wait(interval);
        }
        chk(id);
        return null;
    }

    function isPortalBusy() {
        if (document.readyState !== 'complete') return true;
        try {
            if (window.jQuery && window.jQuery.active > 0) return true;
        } catch (e) { /* ignore */ }
        const wrap = document.getElementById('wrap');
        if (wrap && isVisible(wrap)) return true;
        const masks = document.querySelectorAll('.k-loading-mask, .k-loading-image');
        for (let i = 0; i < masks.length; i++) {
            if (isVisible(masks[i])) return true;
        }
        return false;
    }

    async function waitAdaptive(id, idx, label, baseMs, maxMs, pollFn, isBusyFn) {
        const start = Date.now();
        step = { idx: idx, start: start, deadline: start + baseMs };
        V.sub = label;
        paint();
        for (;;) {
            chk(id);
            let result = null;
            try { result = pollFn(); } catch (e) { result = null; }
            if (result) return result;
            const now = Date.now();
            if (now >= step.deadline) {
                const busy = isBusyFn ? isBusyFn() : isPortalBusy();
                if (busy && now - start < maxMs) {
                    step.deadline = Math.min(start + maxMs, now + 5000);
                    V.sub = label + ' (portal busy…)';
                } else {
                    return null;
                }
            }
            await wait(POLL);
        }
    }

    const until = (id, idx, label, poll, timeout) =>
        waitFor(id, timeout || FIXED.element, label, idx, () => {
            try { return poll(); } catch (e) { return null; }
        }, POLL);

    function failRun(id, error, prefix) {
        if (error instanceof Aborted || activeRun !== id) return;
        console.error('[NP-SUBMIT]', error);
        endRun('error', (prefix || '') + error.message, 'error');
    }

    function stopByUser() {
        if (!activeRun) return;
        endRun('stopped',
            `Stopped. ${V.done} submitted, ${skipped.length} skipped, ${plural(queue.length, 'PIN')} left in the list.`,
            'warn');
    }

    // =====================================================
    // PAGE HELPERS
    // =====================================================

    function isVisible(el) {
        if (!el) return false;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }
    const isEnabled = el => !!el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    const usable = el => (el && isVisible(el) && isEnabled(el)) ? el : null;

    function setNativeValue(el, value) {
        const proto = Object.getPrototypeOf(el);
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (!descriptor || !descriptor.set) throw new Error('Can’t set the field value.');
        descriptor.set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const fire = (el, types) => types.forEach(type =>
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
    );

    // Real coordinate mouse click so Kendo selectable:"single" triggers onChange -> #hdnPin.
    function realClick(el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        const opts = {
            bubbles: true, cancelable: true, view: window, button: 0,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
        };
        ['mousedown', 'mouseup', 'click'].forEach(type => el.dispatchEvent(new MouseEvent(type, opts)));
    }

    function readHiddenPin() {
        const el = document.getElementById('hdnPin');
        return el ? pinValue(el.value) : '';
    }

    function getGrid() {
        try {
            if (!window.jQuery) return null;
            const el = pg('#grid');
            return el ? window.jQuery(el).data('kendoGrid') || null : null;
        } catch (e) { return null; }
    }

    // ----- grid helpers -----

    function pinColumnIndex() {
        const ths = [...document.querySelectorAll('#grid .k-grid-header th, #grid thead th')];
        const text = th => (th.textContent || '').replace(/\s+/g, ' ').trim();
        const custom = ($('pinCol').value || '').trim();
        if (custom) {
            if (/^\d+$/.test(custom)) return Number(custom) - 1;
            return ths.findIndex(th => text(th).toLowerCase().includes(custom.toLowerCase()));
        }
        const field = th => (th.getAttribute('data-field') || '').toLowerCase();
        const title = th => (th.getAttribute('data-title') || '').trim().toLowerCase();
        let i = ths.findIndex(th => field(th) === 'pin');
        if (i < 0) i = ths.findIndex(th => title(th) === 'pin' || text(th).toLowerCase() === 'pin');
        if (i < 0) i = ths.findIndex(th => !/encrypt/i.test(field(th)) &&
            /(^|[^a-z])pin([^a-z]|$)/i.test(title(th) + ' ' + text(th)));
        return i;
    }

    function gridRows() {
        const rows = [...document.querySelectorAll('#grid tbody tr')];
        return rows.filter(r => isVisible(r) && r.cells && r.cells.length > 1);
    }

    function rowPin(row, idx) {
        const cell = row.cells[idx];
        return cell ? pinValue(cell.textContent) : '';
    }

    function pagePins() {
        const idx = pinColumnIndex();
        if (idx < 0) {
            const heads = [...document.querySelectorAll('#grid .k-grid-header th, #grid thead th')]
                .map(th => (th.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
            log('Table headers seen: ' + (heads || '(none)'), 'warning');
            throw new Error('PIN column not found. Set “PIN column” in Settings (header text or column number).');
        }
        return gridRows().map(r => rowPin(r, idx)).filter(Boolean);
    }

    function rowMatchesPin(row, pin) {
        const escaped = pin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp('(^|[^A-Za-z0-9])' + escaped + '([^A-Za-z0-9]|$)').test(row.textContent || '');
    }

    // true only once the grid shows the searched PIN and nothing else (guards against stale rows)
    function filteredRows(pin) {
        const rows = gridRows();
        return rows.length && rows.every(r => rowMatchesPin(r, pin)) ? rows : null;
    }

    function nextPageButton() {
        const icon = pg('#grid .k-pager-wrap .k-i-arrow-e');
        const a = icon && icon.closest('a');
        return a && !a.classList.contains('k-state-disabled') && isVisible(a) ? a : null;
    }

    function actionTrigger(row) {
        const direct = row.querySelector('.btnAction, button[title*="context menu"]');
        if (direct && isVisible(direct)) return direct;
        const els = [...row.querySelectorAll('a, button, input[type=button], input[type=submit], img, i, span')].filter(isVisible);
        const hit = els.find(e => /action|menu/i.test(
            [e.innerText, e.value, e.title, e.alt, e.className, e.id].join(' ')));
        if (hit) return hit;
        const last = row.cells[row.cells.length - 1];
        const inner = last && [...last.querySelectorAll('a, button, input, img, i, span')].find(isVisible);
        return inner || last || null;
    }

    // ----- dialogs -----

    const remarksBox = () => pg('#txtRemarks');
    const menuVisible = () => isVisible(pg('#contextMenu'));

    function dcDialog() {
        return [...document.querySelectorAll('.alertify, .ajs-dialog, #alertify')]
            .find(e => isVisible(e) && /DC Locality/i.test(e.innerText || '')) || null;
    }

    // dismisses info dialogs that may follow a successful submit (OK is safe here)
    function dismissInfoDialogs() {
        const ok = [...document.querySelectorAll('.ajs-ok, #alertify-ok, .swal2-confirm, .simplemodal-close')].find(isVisible);
        if (ok) { ok.click(); log('Dismissed a dialog after submit.'); }
    }

    // =====================================================
    // PROCESS ONE PIN
    // =====================================================

    // returns { ok: true } or { ok: false, reason }; throws on unexpected page problems
    async function processPin(id, pin, T, remarks) {
        setItem(`PIN ${pin}`, 'Entering PIN', 0);
        const input = await until(id, 0, 'Finding PIN field', () => usable(pg('#txtPin')));
        if (!input) throw new Error('PIN field not found.');
        input.focus();
        setNativeValue(input, pin);

        const search = await until(id, 0, 'Finding Search', () => usable(pg('#btnSearch')));
        if (!search) throw new Error('Search button not found.');
        chk(id);
        search.click();
        log(`PIN ${pin}: Search clicked.`);

        const rows = await waitAdaptive(id, 0, 'Waiting for results', T.base, T.max,
            () => (!isPortalBusy() ? filteredRows(pin) : null));
        if (!rows) {
            log(`PIN ${pin}: no matching row. Skipped.`, 'warning');
            return { ok: false, reason: 'no results' };
        }
        log(`PIN ${pin}: ${plural(rows.length, 'row')} found.`, 'success');
        if (T.settle > 0) await pause(id, T.settle, 'Verifying results', 0);

        // ----- open the Action menu on the row (preserve realClick for Kendo row selection) -----
        setItem(`PIN ${pin}`, 'Opening Action menu', 1);
        const row = rows[0];
        const trigger = actionTrigger(row);
        if (!trigger) throw new Error('Action button not found in the row.');
        realClick(trigger);
        let opened = await waitAdaptive(id, 1, 'Waiting for menu', Math.min(T.base, 3000), T.max, () => {
            if (!menuVisible()) return null;
            const hdnPin = readHiddenPin();
            if (hdnPin && hdnPin !== pin) return null;
            return true;
        });
        if (!opened) {
            const hdnPin = readHiddenPin();
            if (menuVisible() && hdnPin && hdnPin !== pin) {
                throw new Error(`Stale unit detected in #hdnPin ("${hdnPin}" != "${pin}"). Refusing submit.`);
            }
            log('Menu did not open on click; trying right-click.', 'warning');
            row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, button: 2 }));
            opened = await waitAdaptive(id, 1, 'Waiting for menu', 4000, T.max, () => {
                if (!menuVisible()) return null;
                const h = readHiddenPin();
                return !h || h === pin;
            });
        }
        if (!opened) throw new Error('Action menu did not open.');
        if (T.settle > 0) await pause(id, T.settle, 'Menu open', 1);

        // ----- Submit -----
        setItem(`PIN ${pin}`, 'Clicking Submit', 2);
        const hdnPinCheck = readHiddenPin();
        if (hdnPinCheck && hdnPinCheck !== pin) {
            throw new Error(`Refusing Submit: #hdnPin mismatch ("${hdnPinCheck}" != "${pin}").`);
        }
        const submit = pg('#submit');
        if (!submit || !isVisible(submit)) {
            fire(document.body, ['mousedown', 'click']);
            log(`PIN ${pin}: Submit is not available for this record. Skipped.`, 'warning');
            return { ok: false, reason: 'Submit not available' };
        }
        chk(id);
        submit.click();
        log(`PIN ${pin}: Submit clicked.`);

        const outcome = await waitAdaptive(id, 2, 'Waiting for remarks', T.base, T.max, () => {
            if (isVisible(remarksBox())) return 'remarks';
            if (dcDialog()) return 'dc';
            return null;
        });
        if (!outcome) throw new Error('Remarks window did not appear after Submit.');

        if (outcome === 'dc') {
            log(`PIN ${pin}: DC Locality value is missing. Clicking OK.`, 'warning');
            const dialog = dcDialog();
            const okBtn = dialog && ([...dialog.querySelectorAll('button')].find(b =>
                b.classList.contains('ajs-ok') || /^\s*ok\s*$/i.test(b.innerText || '')) || null);
            if (!okBtn) throw new Error('OK button not found on the DC Locality alert.');

            // OK sends the browser to the DC Value page, so record the skip first
            skipPin = pin;
            persist();
            chk(id);
            okBtn.click();
            await pause(id, Math.max(T.settle, 800), 'Alert accepted', 2);

            // still here: the page did not navigate away
            skipPin = null;
            persist();
            return { ok: false, reason: 'DC Locality value missing' };
        }

        // ----- remarks -----
        setItem(`PIN ${pin}`, 'Adding remarks', 3);
        setNativeValue(remarksBox(), remarks);
        const confirmBtn = await until(id, 3, 'Finding remarks Submit', () => usable(pg('#btnAddRemarks')));
        if (!confirmBtn) throw new Error('Remarks Submit button not found.');
        chk(id);

        inflight = pin;
        persist();
        confirmBtn.click();
        log(`PIN ${pin}: remarks submitted.`);

        const closed = await waitAdaptive(id, 3, 'Waiting for submit to finish', T.base, FIXED.windowClose,
            () => !isVisible(remarksBox()) && !isPortalBusy());
        if (!closed) throw new Error('Remarks window did not close (check the remarks length).');
        if (T.settle > 0) await pause(id, T.settle, 'Submitted', 3);
        dismissInfoDialogs();

        inflight = null;
        persist();
        return { ok: true };
    }

    function readRemarks() {
        const text = $('remarks').value.trim();
        if (text.length < MIN_REMARKS) {
            say(`Remarks need at least ${MIN_REMARKS} characters.`, 'error');
            $('remarks').focus();
            return null;
        }
        return text;
    }

    function timings() {
        const base = num('tBaseWait');
        return { base, max: Math.max(num('tMaxWait'), base), settle: num('tSettle'), gap: num('tGap') };
    }

    // =====================================================
    // MODE: MANUAL (first PIN in the table)
    // =====================================================

    // clicks Search and waits dynamically until the grid has rows (skips redundant Clear when already clean)
    async function searchAndWait(id, T, label) {
        const txtPin = pg('#txtPin');
        const hasFiltersOrRows = (txtPin && pinValue(txtPin.value) !== '') || gridRows().length > 0;
        if (hasFiltersOrRows) {
            setItem(label, 'Clearing filters', 0);
            const clear = usable(pg('#btnClear'));
            if (clear) {
                chk(id);
                clear.click();
                log('Clear Filters clicked.');
                await waitAdaptive(id, 0, 'Clearing filters', T.base, T.max,
                    () => !isPortalBusy() && (!txtPin || !pinValue(txtPin.value)));
                if (T.settle > 0) await pause(id, T.settle, 'Filters cleared', 0);
            }
        }

        setItem(label, 'Searching', 0);
        const search = await until(id, 0, 'Finding Search', () => usable(pg('#btnSearch')));
        if (!search) throw new Error('Search button not found.');
        chk(id);
        search.click();
        log('Search clicked.');
        const ok = await waitAdaptive(id, 0, 'Waiting for results', T.base, T.max,
            () => !isPortalBusy() && gridRows().length > 0);
        if (!ok) throw new Error('No results after Search. Check your filters.');
        if (T.settle > 0) await pause(id, T.settle, 'Results ready', 0);
        log(`Results loaded: ${plural(gridRows().length, 'row')}.`, 'success');
    }

    function startManual(delay) {
        const remarks = readRemarks();
        if (remarks == null) return;
        queue = [];
        skipped = [];
        V.done = 0;
        V.total = 1;
        refreshStats();
        say('');
        log('STARTED manual: Search, then the first PIN in the table.', 'success');
        runManual(beginRun(), timings(), remarks, delay);
    }

    async function runManual(id, T, remarks, delay) {
        let pin = '';
        try {
            await pause(id, delay || FIXED.initial, delay ? 'Starting on page load' : 'Getting ready', -1);
            await searchAndWait(id, T, 'Reading table');
            pin = pagePins()[0];
            if (!pin) throw new Error('The table has no PIN values.');
            log(`First PIN in table: ${pin}`, 'success');

            const result = await processPin(id, pin, T, remarks);
            if (result.ok) {
                V.done = 1;
                refreshStats();
                endRun('done', `PIN ${pin} submitted.`, 'ok');
            } else {
                skipped = [pin];
                refreshStats();
                endRun('done', `PIN ${pin} skipped: ${result.reason}.`, 'warn');
            }
        } catch (error) {
            failRun(id, error, pin ? `PIN ${pin}: ` : '');
        }
    }

    // =====================================================
    // MODE: AUTO (extract all PINs, then one by one)
    // =====================================================

    async function extractPins(id, T) {
        await searchAndWait(id, T, 'Extracting PINs');
        const seen = new Set();
        let pages = 0;
        while (pages < MAX_PAGES) {
            chk(id);
            const pins = pagePins();
            pins.forEach(p => seen.add(p));
            pages++;
            V.sub = `Page ${pages}: ${plural(seen.size, 'PIN')}`;
            paint();
            log(`Extraction: page ${pages} read, ${plural(seen.size, 'PIN')} so far.`);

            const grid = getGrid();
            const ds = grid && grid.dataSource;
            const totalPages = ds && typeof ds.totalPages === 'function' ? ds.totalPages() : 0;
            const nextPage = pages + 1;
            const firstPin = pins[0];

            if (ds && typeof ds.page === 'function' && totalPages > 0) {
                if (nextPage > totalPages) break;
                let changedEv = false;
                const onDone = () => { changedEv = true; };
                if (typeof ds.bind === 'function') ds.bind('requestEnd', onDone);
                try {
                    ds.page(nextPage);
                    const loaded = await waitAdaptive(id, 0, `Loading page ${nextPage}`, T.base, T.max, () => {
                        if (isPortalBusy()) return false;
                        const now = pagePins();
                        return (changedEv || ds.page() === nextPage) && now.length > 0 && now[0] !== firstPin;
                    });
                    if (!loaded) { log('Next page did not change; stopping extraction.', 'warning'); break; }
                } finally {
                    if (typeof ds.unbind === 'function') ds.unbind('requestEnd', onDone);
                }
            } else {
                const next = nextPageButton();
                if (!next) break;
                next.click();
                const changed = await waitAdaptive(id, 0, 'Loading next page', T.base, T.max, () => {
                    if (isPortalBusy()) return false;
                    const now = pagePins();
                    return now.length && now[0] !== firstPin ? true : null;
                });
                if (!changed) { log('Next page did not change; stopping extraction.', 'warning'); break; }
            }
            if (T.settle > 0) await pause(id, T.settle, 'Page ready', 0);
        }

        queue = [...seen];
        V.total = queue.length;
        V.done = 0;
        skipped = [];
        syncPinList();
        log(`Extraction finished: ${plural(queue.length, 'PIN')}.`, 'success');
    }

    function startAuto(delay) {
        const remarks = readRemarks();
        if (remarks == null) return;
        queue = [];
        skipped = [];
        inflight = null;
        V.done = 0;
        V.total = 0;
        $('pins').value = '';
        updatePinCount();
        persist();
        refreshStats();
        say('');
        log('STARTED auto: Search, extract all PINs, then submit one by one.', 'success');
        runAuto(beginRun(), timings(), remarks, { extract: true, delay: delay || FIXED.initial });
    }

    async function runAuto(id, T, remarks, opts) {
        try {
            await pause(id, opts.delay, opts.resume ? 'Resuming after reload' : (opts.delay > FIXED.initial ? 'Starting on page load' : 'Getting ready'), -1);

            if (opts.extract) await extractPins(id, T);

            runFlag = true;
            persist();

            while (queue.length) {
                chk(id);
                const pin = queue[0];
                const position = V.done + skipped.length + 1;
                refreshStats();
                log(`===== ${position}/${V.total}: ${pin} =====`);

                const result = await processPin(id, pin, T, remarks);

                queue.shift();
                if (result.ok) {
                    V.done++;
                    log(`PIN ${pin} submitted.`, 'success');
                    say(`PIN ${pin} submitted. ${plural(queue.length, 'PIN')} left.`, 'ok');
                } else {
                    skipped.push(pin);
                    say(`Skipped ${pin}: ${result.reason}.`, 'warn');
                }
                refreshStats();
                syncPinList();

                if (queue.length) await pause(id, T.gap, 'Next PIN', 3);
            }

            endRun('done',
                `${V.done} submitted, ${skipped.length} skipped, ${plural(V.total, 'PIN')} total.`,
                skipped.length ? 'warn' : 'ok');
        } catch (error) {
            const pin = queue[0] ? `PIN ${queue[0]}: ` : '';
            failRun(id, error, pin);
            if (phase === 'error') log('Halted for safety. The failed PIN stays at the top of the list.', 'warning');
        }
    }

    function copyText(text, okMessage, failMessage) {
        const ok = () => say(okMessage, 'ok');
        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); ok(); } catch (e) { say(failMessage, 'error'); }
            area.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
        else fallback();
    }

    // =====================================================
    // MODE SWITCHING + PREFS
    // =====================================================

    const prefs = store.get(KEYS.prefs, {});

    function savePrefs() {
        const out = { mode, autoStart: $('autoStart').checked };
        Object.keys(FIELDS).forEach(id => { out[id] = $(id).value; });
        store.set(KEYS.prefs, out);
        abSaveRemotePrefs(out);
    }

    function setMode(next, focusTab) {
        if (phase === 'running') return;
        mode = next;
        panel.dataset.mode = next;

        $('tabs').querySelectorAll('.tab').forEach(tab => {
            const selected = tab.dataset.mode === next;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected && focusTab) tab.focus();
        });
        root.querySelectorAll('[data-view]').forEach(view => { view.hidden = view.dataset.view !== next; });
        $('desc').textContent = DESCRIPTIONS[next];

        if (phase !== 'idle') setPhase('idle');
        V.title = 'Ready'; V.sub = ''; V.done = 0; V.total = 0; V.stats = ['0', '0', '0'];
        runStart = 0; runEnd = 0;
        say('');
        buildRunLayout();
        updatePinCount();
        paint();
        savePrefs();
    }

    function setOpen(open) {
        abDrag.syncBudget();
        panel.classList.toggle('open', open);
        const btn = $('toggleOpen');
        btn.setAttribute('aria-expanded', String(open));
        btn.setAttribute('aria-label', open ? 'Collapse panel' : 'Expand panel');
        btn.title = open ? 'Collapse' : 'Expand';
    }
    const toggleOpen = () => setOpen(!panel.classList.contains('open'));

    // =====================================================
    // EVENTS
    // =====================================================

    $('tabs').addEventListener('click', e => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        if (tab.dataset.mode !== mode) setMode(tab.dataset.mode, false);
        setOpen(true);
    });
    $('tabs').addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setMode(mode === 'manual' ? 'auto' : 'manual', true);
    });

    $('autoStart').addEventListener('change', savePrefs);

    $('startBtn').addEventListener('click', () => {
        if (activeRun) return;
        if (mode === 'manual') startManual(); else startAuto();
    });
    $('stopBtn').addEventListener('click', stopByUser);

    $('toggleBtn').addEventListener('click', () => {
        const open = panel.classList.toggle('show-settings');
        $('toggleBtn').setAttribute('aria-expanded', String(open));
        $('toggleBtn').textContent = open ? 'Hide settings' : 'Settings';
    });

    $('toggleOpen').addEventListener('click', toggleOpen);
    $('head').addEventListener('click', e => { if (Date.now() - abLastDragAt < 220) return; if (!e.target.closest('button')) toggleOpen(); });

    $('closeBtn').addEventListener('click', () => {
        if (activeRun) {
            if (!abArmClose($('closeBtn'), 'Click Stop? again to stop and close.')) return;
            runFlag = false;
            persist();
            activeRun = 0;
            abEmitRunState(false);
            cancelSleep();
        }
        abClosedForUrl = location.href;
        clearInterval(tick);
        host.remove();
    });

    $('pins').addEventListener('input', () => {
        queue = parsePins();
        updatePinCount();
        persist();
    });
    $('clearPins').addEventListener('click', () => {
        if (activeRun) return;
        queue = [];
        $('pins').value = '';
        updatePinCount();
        persist();
        say('PIN list cleared.');
    });

    $('copySkipped').addEventListener('click', () =>
        copyText(skipped.join('\n'), `Copied ${plural(skipped.length, 'skipped PIN')}.`, 'Couldn’t copy. See the activity log.'));
    $('clearLog').addEventListener('click', () => { $('log').replaceChildren(); });
    $('copyLog').addEventListener('click', () =>
        copyText([...$('log').children].map(x => x.textContent).join('\n'), 'Log copied.', 'Couldn’t copy the log.'));

    Object.keys(FIELDS).forEach(id => $(id).addEventListener('input', savePrefs));

    // =====================================================
    // INIT (restores the queue and resumes automatically after a reload)
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        const saved = prefs[id];
        $(id).value = saved !== undefined && saved !== '' ? saved : FIELDS[id];
    });

    $('autoStart').checked = prefs.autoStart !== false; // on by default

    const saved = store.get(KEYS.state, null);
    if (saved && Array.isArray(saved.queue)) {
        queue = saved.queue.map(pinValue).filter(Boolean);
        skipped = Array.isArray(saved.skipped) ? saved.skipped : [];
        V.done = saved.done || 0;
        V.total = saved.total || 0;
        inflight = saved.inflight || null;
        const leftPin = saved.skipPin || null;

        // the page left while this PIN's final Submit was in flight: count it as handled, go to the next
        if (inflight) {
            if (queue[0] === inflight) { queue.shift(); V.done++; }
            log(`PIN ${inflight} was mid-submit when the page changed; treated as submitted.`, 'warning');
            inflight = null;
        }
        // the page left through the DC Locality alert's OK: that PIN is skipped, go to the next
        if (leftPin) {
            if (queue[0] === leftPin) { queue.shift(); skipped.push(leftPin); }
            log(`PIN ${leftPin}: skipped (DC Locality value missing; page left via OK).`, 'warning');
        }
        $('pins').value = queue.join('\n');
        persist();
    }

    setPhase('idle');
    setMode(prefs.mode === 'auto' ? 'auto' : 'manual', false);
    setOpen(false);
    log('New Property automation ready.', 'success');

    if (saved && saved.running && queue.length) {
        setMode('auto', false);
        refreshStats();
        persist();
        const remarks = $('remarks').value.trim();
        if (remarks.length >= MIN_REMARKS) {
            say('Resuming the previous run. Press Stop to cancel.', 'warn');
            log(`Resuming: ${plural(queue.length, 'PIN')} left.`, 'success');
            runAuto(beginRun(), timings(), remarks, { extract: false, delay: FIXED.resume, resume: true });
        } else {
            runFlag = false;
            persist();
            say(`${plural(queue.length, 'PIN')} left from a previous run. Add remarks and press Start.`, 'warn');
        }
    } else {
        if (saved && saved.running) { runFlag = false; persist(); }
        if ($('autoStart').checked) {
            say(`Starting ${mode} mode on page load. Press Stop to cancel.`, 'warn');
            if (mode === 'manual') startManual(FIXED.resume); else startAuto(FIXED.resume);
        }
    }

})();
