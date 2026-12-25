// ==UserScript==
// @name         SF: Print Challan (PIN + Page modes)
// @namespace    autobrow
// @version      2.1.2
// @author       Autobrow
// @description  One panel, two modes: print challans PIN by PIN, or page by page. Live step countdown, resume support, skip-on-error.
// @match        http://116.0.52.43:7925/sfPt5Search*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (document.getElementById('sfx-root')) return;
    if (window.top !== window.self) return;
    if (!document.body) return;

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = {
        page: 'SF_PT5_BULK_LAST_PROCESSED', // same key as the old page script, so progress carries over
        prefs: 'SF_BULK_PREFS_V2',
        pins: 'SF_BULK_PIN_TEXT_V2'
    };

    // input id -> default value
    const FIELDS = {
        dOpen: 1500, dInput: 1000, dSearch: 5000, dPrint: 20000, // PIN mode delays
        pPrint: 20000, pLoad: 10000, pMax: 55, pCount: 10         // Page mode settings
    };

    const STEPS = {
        pin: ['Enter', 'Search', 'Print'],
        page: ['Open page', 'Print']
    };

    const STAT_LABELS = {
        pin: ['Printed', 'Skipped', 'Left'],
        page: ['Printed', 'Page', 'Left']
    };

    const DESCRIPTIONS = {
        pin: 'Search each PIN, then bulk print its challans.',
        page: 'Print a range of result pages. Resumes where you left off.'
    };

    // =====================================================
    // STORAGE (never throws)
    // =====================================================

    const store = {
        get(key, fallback) {
            try {
                const value = localStorage.getItem(key);
                return value == null ? fallback : JSON.parse(value);
            } catch (e) { return fallback; }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
        },
        getPage() {
            try { return parseInt(localStorage.getItem(KEYS.page), 10) || 0; } catch (e) { return 0; }
        },
        setPage(n) {
            try { localStorage.setItem(KEYS.page, String(n)); } catch (e) { /* ignore */ }
        },
        clearPage() {
            try { localStorage.removeItem(KEYS.page); } catch (e) { /* ignore */ }
        }
    };

    // =====================================================
    // UI (Shadow DOM keeps the page's CSS out of the panel)
    // =====================================================

    const STYLE = `
:host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }

        .panel {
            --ink: #17233a;
            --ink-2: #44526b;
            --mute: #6f7c91;
            --line: #e3e8ef;
            --wash: #f3f5f9;
            --surface: #ffffff;
            --teal: #0b7a66;
            --teal-wash: #ddf2ec;
            --amber: #92570a;
            --amber-wash: #fcefd6;
            --red: #b42318;
            --red-wash: #fde7e4;
            --focus: #2f6feb;
            --sans: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
            --mono: ui-monospace, "Cascadia Mono", Consolas, "SFMono-Regular", monospace;

            position: fixed;
            left: 20px;
            bottom: 20px;
            width: 272px;
            max-width: calc(100vw - 24px);
            background: var(--surface);
            color: var(--ink);
            border: 1px solid var(--line);
            border-radius: 16px;
            box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 14px 34px -10px rgba(16,24,40,.28);
            font: 12.5px/1.4 var(--sans);
            z-index: 2147483647;
            overflow: hidden;
        }

        button, input, textarea, summary { font: inherit; color: inherit; }
        button { cursor: pointer; }
        button:disabled, input:disabled, textarea:disabled { cursor: not-allowed; opacity: .55; }
        :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

        /* ---------- header ---------- */
        header {
            display: flex; align-items: center; justify-content: space-between;
            height: 44px; padding: 0 6px 0 14px;
            cursor: pointer; user-select: none;
        }
        .ttl { display: flex; align-items: center; gap: 8px; min-width: 0; }
        .ttl strong { font-size: 13px; font-weight: 650; letter-spacing: -.1px; white-space: nowrap; }

        .pill {
            display: inline-flex; align-items: center; gap: 6px;
            height: 20px; padding: 0 8px; border-radius: 10px;
            background: var(--wash); color: var(--ink-2);
            font-size: 11px; white-space: nowrap;
            font-variant-numeric: tabular-nums;
        }
        .pill i { width: 7px; height: 7px; border-radius: 50%; background: #9aa5b8; }
        .panel[data-phase="running"] .pill { background: var(--teal-wash); color: var(--teal); }
        .panel[data-phase="running"] .pill i { background: var(--teal); animation: pulse 1.4s ease-in-out infinite; }
        .panel[data-phase="done"] .pill { background: var(--teal-wash); color: var(--teal); }
        .panel[data-phase="done"] .pill i { background: var(--teal); }
        .panel[data-phase="stopped"] .pill { background: var(--amber-wash); color: var(--amber); }
        .panel[data-phase="stopped"] .pill i { background: var(--amber); }
        .panel[data-phase="error"] .pill { background: var(--red-wash); color: var(--red); }
        .panel[data-phase="error"] .pill i { background: var(--red); }
        @keyframes pulse { 50% { opacity: .35; } }

        .icons { display: flex; gap: 2px; }
        .icon {
            width: 28px; height: 28px; border: 0; border-radius: 8px;
            background: transparent; color: var(--mute);
            display: grid; place-items: center;
            transition: background .15s, color .15s;
        }
        .icon:hover { background: var(--wash); color: var(--ink); }
        .icon.close:hover { background: var(--red-wash); color: var(--red); }
        .icon svg {
            width: 16px; height: 16px; fill: none; stroke: currentColor;
            stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
            transition: transform .3s cubic-bezier(.3,.7,.2,1);
        }
        .panel.open #chev { transform: rotate(180deg); }

        .modes { padding: 0 14px 12px; }

        /* ---------- collapsible body (grows upward from the bottom edge) ---------- */
        .collapse {
            display: grid; grid-template-rows: 0fr;
            transition: grid-template-rows .3s cubic-bezier(.3,.7,.2,1);
        }
        .panel.open .collapse { grid-template-rows: 1fr; }
        .collapse-in {
            min-height: 0; overflow: hidden; visibility: hidden;
            transition: visibility 0s linear .3s;
        }
        .panel.open .collapse-in { visibility: visible; transition-delay: 0s; }
        .body {
            padding: 14px; border-top: 1px solid var(--line);
            max-height: calc(100vh - 160px); overflow-y: auto;
        }

        .mini { display: none; height: 3px; background: var(--wash); }
        .mini i { display: block; height: 100%; width: 0; background: var(--teal); transition: width .25s; }
        .panel[data-phase="running"]:not(.open) .mini { display: block; }

        /* ---------- mode switch ---------- */
        .tabs {
            position: relative; display: grid; grid-template-columns: 1fr 1fr;
            padding: 3px; background: var(--wash); border-radius: 11px;
        }
        .thumb {
            position: absolute; top: 3px; bottom: 3px; left: 3px;
            width: calc(50% - 3px); border-radius: 8px; background: var(--ink);
            transition: transform .22s cubic-bezier(.3,.7,.2,1);
        }
        .panel[data-mode="page"] .thumb { transform: translateX(100%); }
        .tab {
            position: relative; z-index: 1; height: 28px; border: 0; background: transparent;
            border-radius: 8px; font-weight: 600; font-size: 12px; color: var(--ink-2);
            transition: color .18s;
        }
        .tab[aria-selected="true"] { color: #fff; }
        .panel[data-phase="running"] .tabs { pointer-events: none; opacity: .55; }

        .desc { margin: 0 0 12px; font-size: 12px; color: var(--ink-2); }

        /* ---------- setup ---------- */
        .setup { border: 0; padding: 0; margin: 0; min-width: 0; }
        .panel[data-phase="running"]:not(.show-settings) .setup { display: none; }
        .view { animation: viewin .18s ease; }
        @keyframes viewin { from { opacity: 0; transform: translateY(3px); } }

        .field-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 5px; }
        label { font-size: 12px; font-weight: 600; color: var(--ink); }
        label .muted { font-weight: 400; color: var(--mute); margin-left: 4px; }
        .count { font-size: 11.5px; color: var(--mute); font-variant-numeric: tabular-nums; }

        textarea, input[type="number"] {
            width: 100%; border: 1px solid #d3dae5; border-radius: 8px;
            background: #fff; padding: 8px 10px; color: var(--ink);
        }
        textarea { height: 92px; resize: vertical; font-family: var(--mono); font-size: 12px; line-height: 1.55; }
        input[type="number"] { height: 30px; font-variant-numeric: tabular-nums; }

        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .field label { display: block; margin-bottom: 5px; }

        .row-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 7px; }
        .hint { font-size: 11.5px; color: var(--mute); }
        .link {
            border: 0; background: none; padding: 2px 0; color: var(--ink-2);
            font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
        }
        .link:hover { color: var(--ink); }

        .range { margin: 10px 0 0; font-size: 12px; color: var(--teal); font-weight: 600; min-height: 18px; }
        .range.bad { color: var(--red); }

        details.timing { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
        details.timing summary { cursor: pointer; font-weight: 600; font-size: 12px; color: var(--ink-2); list-style: none; display: flex; align-items: center; gap: 6px; }
        details.timing summary::-webkit-details-marker { display: none; }
        details.timing summary::before { content: "▸"; font-size: 10px; transition: transform .15s; }
        details.timing[open] summary::before { transform: rotate(90deg); }
        details.timing .grid2 { margin-top: 10px; }
        details.timing .unit { color: var(--mute); font-weight: 400; }

        /* ---------- run view ---------- */
        .run { margin-bottom: 4px; }
        .panel[data-phase="idle"] .run { display: none; }
        .panel[data-phase="running"].show-settings .run { margin-bottom: 14px; }
        .panel[data-phase="done"] .run,
        .panel[data-phase="stopped"] .run,
        .panel[data-phase="error"] .run { margin-bottom: 14px; }

        .run-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
        .run-title { font-size: 14.5px; font-weight: 650; letter-spacing: -.2px; overflow-wrap: anywhere; }
        .run-sub { color: var(--ink-2); font-size: 12px; margin-top: 1px; }
        .clock {
            font-family: var(--mono); font-size: 21px; font-weight: 600;
            letter-spacing: -.5px; font-variant-numeric: tabular-nums; color: var(--ink); line-height: 1;
        }
        .panel:not([data-phase="running"]) .clock { display: none; }

        .steps { list-style: none; margin: 10px 0 0; padding: 0; display: flex; gap: 6px; }
        .step {
            position: relative; flex: 1; height: 28px; border-radius: 8px; overflow: hidden;
            background: var(--wash); color: var(--mute); border: 1px solid transparent;
            display: flex; align-items: center; justify-content: center; font-size: 11px;
        }
        .step .fill { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--teal-wash); }
        .step .t { position: relative; }
        .step.active { border-color: var(--teal); color: var(--ink); font-weight: 600; }
        .step.done { background: var(--teal-wash); color: var(--teal); font-weight: 600; }
        .step.done .t::before { content: "✓ "; }

        .bar { height: 5px; background: var(--wash); border-radius: 3px; overflow: hidden; margin-top: 10px; }
        .bar i { display: block; height: 100%; width: 0; background: var(--teal); border-radius: 3px; transition: width .25s; }

        .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 10px; }
        .stat { background: var(--wash); border-radius: 8px; padding: 6px 8px; }
        .stat b { display: block; font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; }
        .stat span { font-size: 10.5px; color: var(--mute); }

        .run-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 11.5px; color: var(--mute); }
        .run-foot b { font-family: var(--mono); font-weight: 600; color: var(--ink-2); }

        /* ---------- actions ---------- */
        .actions { display: flex; gap: 6px; margin-top: 12px; }
        .btn {
            flex: 1; height: 36px; border: 0; border-radius: 9px;
            font-weight: 650; align-items: center; justify-content: center;
            display: inline-flex; transition: filter .15s;
        }
        .btn:hover:not(:disabled) { filter: brightness(1.07); }
        .btn.primary { background: var(--teal); color: #fff; }
        .btn.danger { background: var(--red); color: #fff; }
        .btn.ghost { background: var(--wash); color: var(--ink); flex: 0 0 auto; padding: 0 12px; }
        .stop, .toggle { display: none; }
        .panel[data-phase="running"] .start { display: none; }
        .panel[data-phase="running"] .stop,
        .panel[data-phase="running"] .toggle { display: inline-flex; }

        .msg { margin: 8px 0 0; padding: 6px 9px; border-radius: 8px; background: var(--wash); color: var(--ink-2); font-size: 11.5px; overflow-wrap: anywhere; }
        .msg:empty { display: none; }
        .msg.ok { background: var(--teal-wash); color: #075c4c; }
        .msg.warn { background: var(--amber-wash); color: var(--amber); }
        .msg.error { background: var(--red-wash); color: var(--red); }

        @media (prefers-reduced-motion: reduce) {
            *, *::before, *::after { animation: none !important; transition: none !important; }
        }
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
<div class="panel" id="panel" data-phase="idle" data-mode="pin">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>Challan print</strong>
                <span class="pill"><i></i><span id="pillText">Idle</span></span>
            </div>
            <div class="icons">
                <button class="icon" id="toggleOpen" type="button" aria-expanded="false" aria-controls="collapse" aria-label="Expand panel" title="Expand">
                    <svg id="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>
                </button>
                <button class="icon close" id="closeBtn" type="button" aria-label="Close panel" title="Close">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
                </button>
            </div>
        </header>

        <div class="modes">
            <div class="tabs" role="tablist" aria-label="Print mode" id="tabs">
                <span class="thumb"></span>
                <button class="tab" role="tab" id="tab-pin" data-mode="pin" aria-selected="true" type="button">By PIN</button>
                <button class="tab" role="tab" id="tab-page" data-mode="page" aria-selected="false" type="button">By page</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body" id="body">

            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">

                <div class="view" data-view="pin">
                    <div class="field-head">
                        <label for="pins">PINs<span class="muted">one per line</span></label>
                        <span class="count" id="pinCount">0 PINs</span>
                    </div>
                    <textarea id="pins" spellcheck="false" placeholder="Paste PINs here"></textarea>
                    <div class="row-between">
                        <span class="hint">Handled PINs leave the list.</span>
                        <button class="link" id="clearPins" type="button">Clear list</button>
                    </div>
                    <details class="timing">
                        <summary>Timing <span class="unit">(milliseconds)</span></summary>
                        <div class="grid2">
                            <div class="field"><label for="dOpen">Open search</label><input id="dOpen" type="number" min="0" step="100"></div>
                            <div class="field"><label for="dInput">After typing</label><input id="dInput" type="number" min="0" step="100"></div>
                            <div class="field"><label for="dSearch">After search</label><input id="dSearch" type="number" min="0" step="100"></div>
                            <div class="field"><label for="dPrint">After print</label><input id="dPrint" type="number" min="0" step="100"></div>
                        </div>
                    </details>
                </div>

                <div class="view" data-view="page" hidden>
                    <div class="grid2">
                        <div class="field"><label for="startPage">Start page</label><input id="startPage" type="number" min="1"></div>
                        <div class="field"><label for="pCount">Pages to print</label><input id="pCount" type="number" min="1"></div>
                    </div>
                    <p class="range" id="rangeNote"></p>
                    <div class="row-between">
                        <span class="hint" id="lastNote"></span>
                        <button class="link" id="resetPage" type="button">Reset progress</button>
                    </div>
                    <details class="timing">
                        <summary>Timing and limits</summary>
                        <div class="grid2">
                            <div class="field"><label for="pPrint">Print wait <span class="unit">ms</span></label><input id="pPrint" type="number" min="0" step="100"></div>
                            <div class="field"><label for="pLoad">Load wait <span class="unit">ms</span></label><input id="pLoad" type="number" min="0" step="100"></div>
                            <div class="field"><label for="pMax">Last page</label><input id="pMax" type="number" min="1"></div>
                        </div>
                    </details>
                </div>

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
                <button class="btn primary start" id="startBtn" type="button">Start printing</button>
                <button class="btn danger stop" id="stopBtn" type="button">Stop</button>
                <button class="btn ghost toggle" id="toggleBtn" type="button" aria-expanded="false">Settings</button>
            </div>

            <p class="msg" id="msg" role="status" aria-live="polite"></p>

            <details class="timing" id="logBox">
                <summary>Activity log</summary>
                <div id="log" role="log" style="height:104px;overflow:auto;margin-top:6px;padding:6px 8px;background:var(--wash);border-radius:8px;font:10.5px/1.5 var(--mono);color:var(--ink-2);"></div>
                <div class="row-between" style="margin-top:6px;">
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
    host.id = 'sfx-root';
    document.body.appendChild(host);

    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS (v1.8.3)
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-sf-print-challan';
    const AB_POS_KEY = 'AB_POS_SF_PRINT';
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

        function applyTop(l, t) {
            const r = target.getBoundingClientRect();
            const w = r.width || 272;
            const h = r.height || 64;
            const maxL = Math.max(margin, window.innerWidth - Math.min(w, window.innerWidth - margin * 2) - margin);
            const maxT = Math.max(margin, window.innerHeight - Math.min(h, window.innerHeight - margin * 2) - margin);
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
            const maxL = Math.max(margin, window.innerWidth - Math.min(w, window.innerWidth - margin * 2) - margin);
            const maxE = Math.max(margin, window.innerHeight - Math.min(h, window.innerHeight - margin * 2) - margin);
            const cl = Math.min(maxL, Math.max(margin, a.left));
            target.style.left = Math.round(cl) + 'px';
            target.style.right = 'auto';
            target.style.transform = 'none';
            if (a.anchorY === 'bottom') {
                const cb = Math.min(maxE, Math.max(margin, a.bottom != null ? a.bottom : margin));
                target.style.bottom = Math.round(cb) + 'px';
                target.style.top = 'auto';
            } else {
                const ct = Math.min(maxE, Math.max(margin, a.top != null ? a.top : margin));
                target.style.top = Math.round(ct) + 'px';
                target.style.bottom = 'auto';
            }
        }

        function commitAnchor(l, t) {
            const r = target.getBoundingClientRect();
            const w = r.width || 272;
            const h = r.height || 64;
            const maxL = Math.max(margin, window.innerWidth - Math.min(w, window.innerWidth - margin * 2) - margin);
            const maxT = Math.max(margin, window.innerHeight - Math.min(h, window.innerHeight - margin * 2) - margin);
            const cl = Math.round(Math.min(maxL, Math.max(margin, l)));
            const ct = Math.round(Math.min(maxT, Math.max(margin, t)));
            const isBottomHalf = ct + h / 2 >= window.innerHeight / 2;
            anchor = isBottomHalf
                ? { left: cl, bottom: Math.round(Math.max(margin, window.innerHeight - (ct + h))), anchorY: 'bottom' }
                : { left: cl, top: ct, anchorY: 'top' };
            applyAnchor(anchor);
            return anchor;
        }

        function restore() {
            const saved = store.get(storageKey, null);
            if (!saved || typeof saved.left !== 'number') return;
            if (saved.anchorY === 'bottom' && typeof saved.bottom === 'number') {
                anchor = { left: saved.left, bottom: saved.bottom, anchorY: 'bottom' };
            } else if (typeof saved.top === 'number') {
                anchor = { left: saved.left, top: saved.top, anchorY: 'top' };
            } else if (typeof saved.bottom === 'number') {
                anchor = { left: saved.left, bottom: saved.bottom, anchorY: 'bottom' };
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
            try { localStorage.removeItem(storageKey); } catch (err) { /* ignore */ }
        });

        function clampCurrent() {
            if (anchor) { applyAnchor(anchor); return; }
            if (!target.style.left && !target.style.top && !target.style.bottom) return;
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
        return { clamp: clampCurrent };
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
    const AB_ROUTE_RE = /^\/sfPt5Search/i;
    let abClosedForUrl = '';

    function abUnmountForRoute() {
        try {
            if (typeof activeRun !== 'undefined' && activeRun) {
                activeRun = 0;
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
        if (typeof abDrag !== 'undefined' && abDrag && abDrag.clamp) abDrag.clamp();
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

    let mode = 'pin';
    let phase = 'idle'; // idle | running | done | stopped | error

    let runSeq = 0;
    let activeRun = 0;      // id of the live run, 0 when nothing runs
    let sleeper = null;     // { timer, resolve }
    let tick = null;

    let runStart = 0;
    let runEnd = 0;
    let step = { idx: -1, start: 0, deadline: 0 };

    let queue = [];
    let skipped = [];

    const V = { title: 'Ready', sub: '', done: 0, total: 0, stats: ['0', '0', '0'] };

    // =====================================================
    // SMALL HELPERS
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
        if (type === 'success' || type === 'warning' || type === 'error') {
            abEmitLog(type === 'warning' ? 'warn' : type === 'error' ? 'error' : 'info', message);
        }
        console.log('[SF Print]', line);
        const box = $('log');
        if (!box) return;
        const entry = document.createElement('div');
        entry.textContent = line;
        if (type === 'success') entry.style.color = 'var(--teal)';
        else if (type === 'warning') entry.style.color = 'var(--amber)';
        else if (type === 'error') entry.style.color = 'var(--red)';
        box.appendChild(entry);
        while (box.children.length > 200) box.removeChild(box.firstChild);
        box.scrollTop = box.scrollHeight;
    }

    function num(id) {
        const v = Number($(id).value);
        return Number.isFinite(v) && v >= 0 ? v : FIELDS[id];
    }

    function plural(n, word) {
        return n + ' ' + word + (n === 1 ? '' : 's');
    }

    // =====================================================
    // PAINT (called on every tick and on state changes)
    // =====================================================

    function paint() {
        const now = Date.now();
        const running = phase === 'running';
        const remaining = step.deadline ? Math.max(0, step.deadline - now) : 0;

        $('runTitle').textContent = V.title;
        $('runSub').textContent = V.sub;
        $('clock').textContent = fmt(remaining);
        $('elapsed').textContent = fmt(runStart ? (running ? now : runEnd) - runStart : 0);

        // step chips
        const activeIdx = running ? step.idx : (phase === 'done' ? 99 : -1);
        [...$('steps').children].forEach((chip, i) => {
            chip.classList.toggle('done', i < activeIdx);
            chip.classList.toggle('active', running && i === step.idx);
            const fill = chip.firstElementChild;
            if (running && i === step.idx && step.deadline > step.start) {
                fill.style.width = Math.min(100, ((now - step.start) / (step.deadline - step.start)) * 100) + '%';
            } else {
                fill.style.width = '0';
            }
        });

        // progress + stats
        const pct = V.total > 0 ? Math.min(100, (V.done / V.total) * 100) : 0;
        $('bar').style.width = pct + '%';
        $('miniBar').style.width = pct + '%';
        $('barWrap').setAttribute('aria-valuenow', String(Math.round(pct)));
        [...$('stats').children].forEach((cell, i) => {
            cell.firstElementChild.textContent = V.stats[i] != null ? V.stats[i] : '0';
        });

        // header pill (useful when the panel is minimized)
        const pill = {
            idle: 'Idle',
            running: V.total ? `${V.done}/${V.total} · ${fmt(remaining)}` : 'Running',
            done: 'Done',
            stopped: 'Stopped',
            error: 'Needs attention'
        };
        $('pillText').textContent = pill[phase];

        $('copySkipped').hidden = !(mode === 'pin' && skipped.length > 0 && phase !== 'idle');
    }

    function buildRunLayout() {
        const steps = $('steps');
        steps.replaceChildren();
        STEPS[mode].forEach(label => {
            const li = document.createElement('li');
            li.className = 'step';
            const fill = document.createElement('span');
            fill.className = 'fill';
            const text = document.createElement('span');
            text.className = 't';
            text.textContent = label;
            li.append(fill, text);
            steps.appendChild(li);
        });

        const stats = $('stats');
        stats.replaceChildren();
        STAT_LABELS[mode].forEach(label => {
            const cell = document.createElement('div');
            cell.className = 'stat';
            const value = document.createElement('b');
            value.textContent = '0';
            const caption = document.createElement('span');
            caption.textContent = label;
            cell.append(value, caption);
            stats.appendChild(cell);
        });
    }

    function setPhase(next) {
        phase = next;
        panel.dataset.phase = next;
        $('startBtn').textContent = (next === 'idle') ? 'Start printing' : 'Start again';
        $('tabs').querySelectorAll('.tab').forEach(t => { t.disabled = next === 'running'; });
        $('setup').disabled = next === 'running';
        if (next !== 'running') {
            panel.classList.remove('show-settings');
            $('toggleBtn').setAttribute('aria-expanded', 'false');
            $('toggleBtn').textContent = 'Settings';
        }
    }

    // =====================================================
    // RUN ENGINE (shared by both modes)
    // =====================================================

    function beginRun() {
        activeRun = ++runSeq;
        runStart = Date.now();
        runEnd = 0;
        step = { idx: -1, start: 0, deadline: 0 };
        setPhase('running');
        clearInterval(tick);
        tick = setInterval(() => { if (!document.hidden) paint(); }, 200);
        return activeRun;
    }

    function endRun(nextPhase, message, kind) {
        activeRun = 0;
        cancelSleep();
        clearInterval(tick);
        tick = null;
        runEnd = Date.now();
        step.deadline = 0;
        setPhase(nextPhase);
        if (nextPhase === 'done') V.title = 'Finished';
        if (nextPhase === 'stopped') V.title = 'Stopped';
        if (nextPhase === 'error') V.title = 'Couldn’t continue';
        V.sub = '';
        say(message, kind);
        paint();
        refreshPageNotes(true);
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
            sleeper = {
                resolve,
                timer: setTimeout(() => { sleeper = null; resolve(true); }, ms)
            };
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

    function stopByUser() {
        if (!activeRun) return;
        const message = mode === 'pin'
            ? `Stopped. ${V.done} printed, ${skipped.length} skipped, ${plural(queue.length, 'PIN')} left in the list.`
            : `Stopped after ${plural(V.done, 'page')}. Progress is saved.`;
        endRun('stopped', message, 'warn');
    }

    // =====================================================
    // PAGE ELEMENT FINDERS
    // =====================================================

    function findButton(text) {
        return [...document.querySelectorAll('button')].find(b =>
            b.textContent.trim().includes(text) && b.offsetParent !== null && !b.disabled
        ) || null;
    }

    function findSearchLink() {
        return [...document.querySelectorAll('a')].find(a =>
            a.textContent.includes('Search Sf Challan') && a.offsetParent !== null
        ) || null;
    }

    function findPinInput() {
        return document.querySelector('input[formcontrolname="pin"]');
    }

    function findPageInput() {
        return document.querySelector('input[aria-label="Go to page"]');
    }

    function setNativeValue(input, value) {
        const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
        if (!descriptor || !descriptor.set) throw new Error('Can’t set the input value.');
        descriptor.set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function goToPage(n) {
        const input = findPageInput();
        if (!input) return false;
        input.focus();
        setNativeValue(input, String(n));
        ['keydown', 'keyup'].forEach(type => {
            input.dispatchEvent(new KeyboardEvent(type, {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
            }));
        });
        return true;
    }

    // =====================================================
    // MODE: PIN
    // =====================================================

    function parsePins() {
        return $('pins').value.split(/\r?\n/).map(p => p.trim()).filter(Boolean);
    }

    function syncPinList() {
        $('pins').value = queue.join('\n');
        store.set(KEYS.pins, $('pins').value);
        updatePinCount();
    }

    function updatePinCount() {
        $('pinCount').textContent = plural(parsePins().length, 'PIN');
    }

    function pinStats() {
        V.stats = [String(V.done), String(skipped.length), String(queue.length)];
    }

    function startPins() {
        queue = parsePins();
        if (!queue.length) {
            say('Paste at least one PIN to begin.', 'error');
            $('pins').focus();
            return;
        }

        skipped = [];
        V.done = 0;
        V.total = queue.length;
        pinStats();
        syncPinList();
        say('');

        const timing = {
            open: num('dOpen'), input: num('dInput'), search: num('dSearch'), print: num('dPrint')
        };

        const id = beginRun();
        runPins(id, timing);
    }

    async function runPins(id, T) {
        const alive = () => activeRun === id;

        setItem('Getting ready', 'Opening Search Sf Challan', -1);

        const link = findSearchLink();
        if (!link) {
            endRun('error', 'Couldn’t find the “Search Sf Challan” link. Open the SF challan page and start again.', 'error');
            return;
        }
        link.click();
        if (!await sleep(T.open, 'Opening Search Sf Challan', -1) || !alive()) return;

        while (alive() && queue.length) {
            const pin = queue[0];
            setItem(`PIN ${pin}`, 'Entering PIN', 0);

            try {
                const input = findPinInput();
                if (!input) throw new Error('PIN field not found');

                input.focus();
                setNativeValue(input, pin);
                if (!await sleep(T.input, 'Entering PIN', 0) || !alive()) return;

                const searchBtn = findButton('Search');
                if (!searchBtn) throw new Error('Search button not found');
                searchBtn.click();
                log(`Searching PIN ${pin}…`);

                // Poll quickly for Bulk Print button readiness instead of waiting blindly for full T.search
                const searchDeadline = Date.now() + Math.max(800, T.search);
                let printBtn = null;
                while (alive() && Date.now() < searchDeadline) {
                    if (!await sleep(250, 'Searching', 1) || !alive()) return;
                    const candidate = findButton('Bulk Print');
                    if (candidate) { printBtn = candidate; break; }
                }
                if (!alive()) return;
                if (!printBtn) throw new Error('Bulk Print isn’t available (no results?)');
                if (!await sleep(450, 'Settling results', 1) || !alive()) return;
                printBtn.click();
                log(`Bulk Print clicked for PIN ${pin}.`, 'success');
                if (!await sleep(T.print, 'Printing', 2) || !alive()) return;

                queue.shift();
                V.done++;
                pinStats();
                syncPinList();
                say(`Printed ${pin}. ${plural(queue.length, 'PIN')} left.`, 'ok');
            } catch (error) {
                if (!alive()) return;
                queue.shift();
                skipped.push(pin);
                pinStats();
                syncPinList();
                console.warn('[SF Challan] Skipped PIN', pin, '|', error.message);
                say(`Skipped ${pin}: ${error.message}.`, 'warn');
            }
        }

        if (alive()) {
            endRun(
                'done',
                `${V.done} printed, ${skipped.length} skipped, ${V.total} total.`,
                skipped.length ? 'warn' : 'ok'
            );
        }
    }

    function copySkipped() {
        const text = skipped.join('\n');
        const ok = () => say(`Copied ${plural(skipped.length, 'skipped PIN')}.`, 'ok');
        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); ok(); } catch (e) { say('Couldn’t copy. Check the console for the list.', 'error'); console.log(text); }
            area.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok, fallback);
        } else {
            fallback();
        }
    }

    // =====================================================
    // MODE: PAGE
    // =====================================================

    function readPageSettings() {
        const start = parseInt($('startPage').value, 10);
        const count = parseInt($('pCount').value, 10);
        const max = parseInt($('pMax').value, 10);

        if (!Number.isInteger(max) || max < 1) return { err: 'Set the last page to 1 or higher.' };
        if (!Number.isInteger(start) || start < 1 || start > max) return { err: `Start page must be between 1 and ${max}.` };
        if (!Number.isInteger(count) || count < 1) return { err: 'Pages to print must be 1 or more.' };
        if (start + count - 1 > max) {
            return { err: `Pages ${start}–${start + count - 1} run past page ${max}. Use ${max - start + 1} or fewer.` };
        }
        return { start, count, max, end: start + count - 1 };
    }

    function refreshPageNotes(suggestStart) {
        const last = store.getPage();
        $('lastNote').textContent = `Last printed page: ${last || 'none'}`;

        if (suggestStart && phase !== 'running') {
            const max = parseInt($('pMax').value, 10) || FIELDS.pMax;
            $('startPage').value = String(Math.min(last + 1, max));
        }

        const note = $('rangeNote');
        const result = readPageSettings();
        if (result.err) {
            note.textContent = result.err;
            note.classList.add('bad');
        } else {
            note.textContent = `Prints pages ${result.start}–${result.end} (${plural(result.count, 'page')}).`;
            note.classList.remove('bad');
        }
    }

    function startPages() {
        const settings = readPageSettings();
        if (settings.err) {
            say(settings.err, 'error');
            return;
        }
        if (!findPageInput()) {
            say('Couldn’t find the “Go to page” box. Run a search so results show, then start again.', 'error');
            return;
        }

        V.done = 0;
        V.total = settings.count;
        V.stats = ['0', String(settings.start), String(settings.count)];
        say('');

        const timing = { print: num('pPrint'), load: num('pLoad') };
        const id = beginRun();
        runPages(id, settings, timing);
    }

    async function runPages(id, S, T) {
        const alive = () => activeRun === id;
        let current = S.start;

        const stats = () => { V.stats = [String(V.done), String(current), String(S.count - V.done)]; };

        if (current !== 1) {
            setItem(`Page ${current} of ${S.max}`, 'Opening page', 0);
            if (!goToPage(current)) {
                endRun('error', 'Couldn’t find the “Go to page” box.', 'error');
                return;
            }
            if (!await sleep(T.load, 'Opening page', 0) || !alive()) return;
        }

        while (alive() && V.done < S.count) {
            stats();
            setItem(`Page ${current} of ${S.max}`, 'Printing', 1);

            const printBtn = findButton('Bulk Print');
            if (!printBtn) {
                endRun('error', `Bulk Print isn’t available on page ${current}. Progress is saved up to page ${store.getPage() || 'none'}.`, 'error');
                return;
            }
            printBtn.click();
            if (!await sleep(T.print, 'Printing', 1) || !alive()) return;

            store.setPage(current);
            V.done++;
            stats();
            say(`Page ${current} printed and saved.`, 'ok');
            refreshPageNotes(false);

            if (V.done >= S.count) break;

            current++;
            setItem(`Page ${current} of ${S.max}`, 'Opening page', 0);
            if (!goToPage(current)) {
                endRun('error', 'Couldn’t find the “Go to page” box.', 'error');
                return;
            }
            if (!await sleep(T.load, 'Opening page', 0) || !alive()) return;
        }

        if (alive()) {
            endRun('done', `${plural(V.done, 'page')} printed (${S.start}–${S.start + V.done - 1}). Progress is saved.`, 'ok');
        }
    }

    // =====================================================
    // MODE SWITCHING
    // =====================================================

    const prefs = store.get(KEYS.prefs, {});

    function savePrefs() {
        const out = { mode };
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
        root.querySelectorAll('[data-view]').forEach(view => {
            view.hidden = view.dataset.view !== next;
        });

        $('desc').textContent = DESCRIPTIONS[next];

        // reset the run readout when switching modes
        if (phase !== 'idle') setPhase('idle');
        V.title = 'Ready';
        V.sub = '';
        V.done = 0;
        V.total = 0;
        V.stats = ['0', '0', '0'];
        runStart = 0;
        runEnd = 0;
        say('');

        buildRunLayout();
        refreshPageNotes(true);
        updatePinCount();
        paint();
        savePrefs();
    }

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
        setMode(mode === 'pin' ? 'page' : 'pin', true);
    });

    $('startBtn').addEventListener('click', () => {
        if (activeRun) return;
        if (mode === 'pin') startPins(); else startPages();
    });

    $('stopBtn').addEventListener('click', stopByUser);

    $('toggleBtn').addEventListener('click', () => {
        const open = panel.classList.toggle('show-settings');
        $('toggleBtn').setAttribute('aria-expanded', String(open));
        $('toggleBtn').textContent = open ? 'Hide settings' : 'Settings';
    });

    function setOpen(open) {
        panel.classList.toggle('open', open);
        abDrag.clamp();
        setTimeout(() => abDrag.clamp(), 320);
        const btn = $('toggleOpen');
        btn.setAttribute('aria-expanded', String(open));
        btn.setAttribute('aria-label', open ? 'Collapse panel' : 'Expand panel');
        btn.title = open ? 'Collapse' : 'Expand';
    }

    const toggleOpen = () => setOpen(!panel.classList.contains('open'));
    $('toggleOpen').addEventListener('click', toggleOpen);
    $('head').addEventListener('click', e => { if (Date.now() - abLastDragAt < 220) return; if (!e.target.closest('button')) toggleOpen(); });

    $('closeBtn').addEventListener('click', () => {
        if (activeRun) {
            if (!abArmClose($('closeBtn'), 'Click Stop? again to stop and close.')) return;
            activeRun = 0;
            cancelSleep();
        }
        abClosedForUrl = location.href;
        clearInterval(tick);
        host.remove();
    });

    $('pins').addEventListener('input', () => {
        store.set(KEYS.pins, $('pins').value);
        updatePinCount();
    });

    $('clearPins').addEventListener('click', () => {
        if (activeRun) return;
        $('pins').value = '';
        store.set(KEYS.pins, '');
        updatePinCount();
        say('PIN list cleared.');
    });

    $('resetPage').addEventListener('click', () => {
        if (activeRun) return;
        store.clearPage();
        refreshPageNotes(true);
        say('Progress reset. Next run starts at page 1.', 'ok');
    });

    $('copySkipped').addEventListener('click', copySkipped);

    $('clearLog').addEventListener('click', () => { $('log').replaceChildren(); });
    $('copyLog').addEventListener('click', () => {
        const text = [...$('log').children].map(x => x.textContent).join('\n');
        const ok = () => say('Log copied.', 'ok');
        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); ok(); } catch (e) { say('Couldn’t copy the log.', 'error'); }
            area.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
        else fallback();
    });

    Object.keys(FIELDS).forEach(id => {
        $(id).addEventListener('input', () => {
            savePrefs();
            if (mode === 'page') refreshPageNotes(false);
        });
    });
    $('startPage').addEventListener('input', () => refreshPageNotes(false));

    // =====================================================
    // INIT
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        const saved = prefs[id];
        $(id).value = saved !== undefined && saved !== '' ? saved : FIELDS[id];
    });

    $('pins').value = store.get(KEYS.pins, '');

    setPhase('idle');
    setMode(prefs.mode === 'page' ? 'page' : 'pin', false);
    setOpen(false);

})();
