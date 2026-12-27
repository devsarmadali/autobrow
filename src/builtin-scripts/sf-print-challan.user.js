// ==UserScript==
// @name         SF: Print Challan (PIN + Page modes)
// @namespace    autobrow
// @version      3.2.0
// @author       Autobrow
// @description  Print challans PIN by PIN or page by page. Adaptive waits, live last-page detection, resume support.
// @match        http://116.0.52.43:7925/*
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
        pCount: 10,          // Page mode: pages to print (not ms)
        pMax: 0,             // Page mode: last page, 0 = detect from the portal
        tBaseWait: 6000,     // normal wait for any portal step; moves on the instant it completes
        tMaxWait: 45000,     // hard ceiling while the portal stays busy (waits extend in small steps)
        tPrintCooldown: 2500 // pause after Bulk Print so the print job can start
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
            width: 206px;
            max-width: calc(100vw - 24px);
            background: var(--surface);
            color: var(--ink);
            border: 1px solid var(--line);
            border-radius: 16px;
            box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 14px 34px -10px rgba(16,24,40,.28);
            font: 12.5px/1.4 var(--sans);
            z-index: 2147483647;
            overflow: hidden;
            transition: width .26s cubic-bezier(.22,1,.36,1);
        }
        .panel.open { width: 272px; }
        .panel:not(.open) header { height: 40px; padding: 0 5px 0 10px; }
        .panel:not(.open) .ttl { gap: 5px; }
        .panel:not(.open) .ttl strong { font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
        .panel:not(.open) .modes { padding: 0 10px 10px; }
        .panel:not(.open) .tab { height: 26px; font-size: 11.5px; }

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
            transition: grid-template-rows .26s cubic-bezier(.22,1,.36,1);
        }
        .panel.open .collapse { grid-template-rows: 1fr; }
        .collapse-in {
            min-height: 0; overflow: hidden; visibility: hidden;
            transition: visibility 0s linear .26s;
        }
        .panel.open .collapse-in { visibility: visible; transition-delay: 0s; }
        .body {
            padding: 14px; border-top: 1px solid var(--line);
            max-height: var(--ab-body-max, calc(100vh - 160px)); overflow-y: auto;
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
        .panel[data-mode="pin"] .thumb { transform: translateX(100%); }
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
                <button class="tab" role="tab" id="tab-page" data-mode="page" aria-selected="false" type="button">By page</button>
                <button class="tab" role="tab" id="tab-pin" data-mode="pin" aria-selected="true" type="button">By PIN</button>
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
                        <span><button class="link" id="dedupePins" type="button" hidden>Dedupe</button> <button class="link" id="clearPins" type="button">Clear list</button></span>
                    </div>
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
                    <div class="field-head" style="margin-top:10px"><label for="pMax">Last page <span class="muted">0 = auto</span></label><button class="link" id="detectPages" type="button">Detect now</button></div>
                    <input id="pMax" type="number" min="0">
                    <p class="hint" id="pagesNote" style="margin:6px 0 0"></p>
                </div>

                <details class="timing">
                    <summary>Waits <span class="unit">(milliseconds · adaptive)</span></summary>
                    <div class="grid2">
                        <div class="field"><label for="tBaseWait">Normal wait</label><input id="tBaseWait" type="number" min="0" step="500"></div>
                        <div class="field"><label for="tMaxWait">Max wait if busy</label><input id="tMaxWait" type="number" min="0" step="1000"></div>
                        <div class="field"><label for="tPrintCooldown">After print</label><input id="tPrintCooldown" type="number" min="0" step="250"></div>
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

    function abEmitRunState(running) {
        try {
            window.dispatchEvent(new CustomEvent('autobrow:builtin-run-state', {
                detail: { scriptId: AB_SCRIPT_ID, running: Boolean(running) }
            }));
        } catch (e) { /* ignore */ }
    }

    (function abHookBackgroundWindowOpen() {
        if (typeof window.open !== 'function' || window.__abSfPrintOpenHooked) return;
        window.__abSfPrintOpenHooked = true;
        const origOpen = window.open;
        window.open = function (url) {
            try {
                if (typeof activeRun !== 'undefined' && activeRun !== 0) {
                    const raw = String(url || '');
                    if (raw && !/^about:blank/i.test(raw) && !/^javascript:/i.test(raw)) {
                        const parsed = new URL(raw, location.href);
                        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                            window.dispatchEvent(new CustomEvent('autobrow:open-background-tab', {
                                detail: { url: parsed.href }
                            }));
                            return { closed: false, focus: function () {}, close: function () {} };
                        }
                    }
                }
            } catch (e) { /* fall through */ }
            return origOpen.apply(this, arguments);
        };
    })();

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
    const AB_ROUTE_RE = /^\/sfPt5Search(?:\/|\?|$)/i;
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
        abEmitRunState(true);
        clearInterval(tick);
        tick = setInterval(() => { if (!document.hidden) paint(); }, 200);
        return activeRun;
    }

    function endRun(nextPhase, message, kind) {
        activeRun = 0;
        abEmitRunState(false);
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
    // ADAPTIVE PORTAL HELPERS (Angular + AG Grid, zero network calls of our own)
    // =====================================================

    const API_PART = ':7654/api/Sf/';
    const POLL = 120;
    const SETTLE = 250;

    class Aborted extends Error {}

    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    function chk(id) {
        if (activeRun !== id) throw new Aborted('stopped');
    }

    async function pause(id, ms, label, idx) {
        await sleep(Math.max(0, ms), label, idx);
        chk(id);
    }

    function isVisible(el) {
        if (!el) return false;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    // Resource-timing entries only appear once a request has completed, so a rising count means "results arrived".
    function sfApiCount(part) {
        try {
            return performance.getEntriesByType('resource').filter(e =>
                e.name.indexOf(API_PART) !== -1 && (!part || e.name.indexOf(part) !== -1)).length;
        } catch (e) { return 0; }
    }

    // Snapshot before an action. Trims the browser's 250-entry buffer first so new entries are never dropped.
    function apiMark(part) {
        try {
            if (performance.getEntriesByType('resource').length > 200) performance.clearResourceTimings();
        } catch (e) { /* ignore */ }
        return sfApiCount(part);
    }

    const isGridLoading = () => {
        const el = document.querySelector('.ag-overlay-loading-center');
        return !!el && isVisible(el);
    };
    const isNoRows = () => {
        const el = document.querySelector('.ag-overlay-no-rows-center');
        return !!el && isVisible(el);
    };
    const gridPinCells = () => [...document.querySelectorAll('.ag-row [col-id="pin"]')];
    const hasGridRows = () => gridPinCells().length > 0;
    const gridHasPin = pin => gridPinCells().some(c => (c.textContent || '').trim() === pin);

    function readTotalRecords() {
        const a = [...document.querySelectorAll('a')].find(x => /Total Records:/i.test(x.textContent || ''));
        const m = a && /Total Records:\s*([\d,]+)/i.exec(a.textContent || '');
        return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0;
    }

    // Reads the live page count from the pagination box ("Go to page" carries max="N").
    function detectPortalPagination() {
        const input = findPageInput();
        const total = readTotalRecords();
        let max = input ? parseInt(input.getAttribute('max'), 10) : NaN;
        if (!(max > 0)) {
            const nums = [...document.querySelectorAll('app-custom-pagination .page-link')]
                .map(a => parseInt((a.textContent || '').trim(), 10)).filter(n => n > 0);
            if (nums.length) max = Math.max.apply(null, nums);
        }
        if (!(max > 0) && total) max = Math.ceil(total / 20);
        let active = NaN;
        const act = document.querySelector('app-custom-pagination .page-item.active');
        if (act) active = parseInt((act.textContent || '').trim(), 10);
        if (!(active > 0) && input) active = parseInt(input.value, 10);
        return { max: max > 0 ? max : 0, active: active > 0 ? active : 0, total: total };
    }

    // Polls fast and returns as soon as pollFn() is truthy. If the base time runs out while the portal is still
    // busy, the deadline is extended in small steps up to maxMs. Returns null on a real timeout.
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
                const busy = isBusyFn ? isBusyFn() : isGridLoading();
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

    function timing() {
        const base = num('tBaseWait');
        return { base: base, max: Math.max(num('tMaxWait'), base), cool: num('tPrintCooldown') };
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

    function findSearchButton() {
        return [...document.querySelectorAll('button')].find(b => {
            const span = b.querySelector('span');
            const t = ((span && span.innerText) || b.innerText || '').trim();
            return t === 'Search' && b.offsetParent !== null && !b.disabled;
        }) || null;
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

    const openOffcanvas = () => {
        const oc = document.querySelector('.offcanvas.offcanvas-bottom.show');
        return oc && isVisible(oc) ? oc : null;
    };

    // The Bootstrap backdrop blocks clicks on the toggle while the panel is open, so never click it twice.
    async function ensureSearchPanel(id, T) {
        if (openOffcanvas()) return;
        const link = await waitAdaptive(id, 0, 'Opening Search Sf Challan', 4000, T.max, findSearchLink, () => false);
        if (!link) throw new Error('Couldn’t find the “Search Sf Challan” link. Open the SF challan page and start again.');
        chk(id);
        link.click();
        const oc = await waitAdaptive(id, 0, 'Opening Search Sf Challan', 4000, T.max, openOffcanvas, () => false);
        if (!oc) throw new Error('Search panel did not open.');
        await pause(id, SETTLE, 'Search panel open', 0);
    }

    // The portal's Clear Filter does not reset PIN, so clear it directly.
    function clearPinField() {
        const input = findPinInput();
        if (input && input.value) setNativeValue(input, '');
    }

    // Searches and resolves as soon as results (or the empty state) are on screen.
    // Returns 'rows' | 'empty'. With a PIN, rows that do not include it count as empty.
    async function searchAndAwait(id, T, pin, idx) {
        const prev = apiMark('getSfPt5Search');
        const t0 = Date.now();
        const btn = await waitAdaptive(id, idx, 'Finding Search', 4000, T.max, findSearchButton, () => false);
        if (!btn) throw new Error('Search button not found');
        chk(id);
        btn.click();
        const settled = () => {
            if (isGridLoading()) return null;
            const answered = sfApiCount('getSfPt5Search') > prev;
            if (!answered && Date.now() - t0 < 2500) return null;
            if (isNoRows()) return 'empty';
            if (!hasGridRows()) return null;
            if (!pin) return 'rows';
            if (gridHasPin(pin)) return 'rows';
            return Date.now() - t0 > 600 ? 'empty' : null;
        };
        const result = await waitAdaptive(id, idx, 'Loading results', T.base, T.max, settled);
        if (!result) throw new Error('Results did not load in time');
        return result;
    }

    // Clicks Bulk Print, then moves on once the portal has answered and a short cooldown has passed.
    async function triggerBulkPrint(id, T, btn, idx) {
        const prev = apiMark('');
        const t0 = Date.now();
        chk(id);
        btn.click();
        await waitAdaptive(id, idx, 'Printing', T.base, T.max, () => {
            if (isGridLoading()) return null;
            if (sfApiCount('') > prev) return true;
            return Date.now() - t0 > 2000 ? true : null;
        });
        await pause(id, T.cool, 'Print cooldown', idx);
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
        const all = parsePins();
        const dups = all.length - new Set(all).size;
        $('pinCount').textContent = plural(all.length, 'PIN') + (dups ? ` (${dups} duplicate${dups === 1 ? '' : 's'})` : '');
        $('dedupePins').hidden = dups === 0;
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

        log(`STARTED by PIN: ${plural(queue.length, 'PIN')}.`, 'success');
        runPins(beginRun(), timing());
    }

    async function runPins(id, T) {
        try {
            while (queue.length) {
                chk(id);
                const pin = queue[0];
                try {
                    setItem(`PIN ${pin}`, 'Opening search', 0);
                    await ensureSearchPanel(id, T);
                    const input = await waitAdaptive(id, 0, 'Finding PIN field', 4000, T.max, findPinInput, () => false);
                    if (!input) throw new Error('PIN field not found');
                    input.focus();
                    setNativeValue(input, pin);

                    setItem(`PIN ${pin}`, 'Searching', 1);
                    const found = await searchAndAwait(id, T, pin, 1);
                    if (found === 'empty') throw new Error('no results for this PIN');

                    setItem(`PIN ${pin}`, 'Printing', 2);
                    const printBtn = await waitAdaptive(id, 2, 'Waiting for Bulk Print', T.base, T.max,
                        () => findButton('Bulk Print'), () => isGridLoading());
                    if (!printBtn) throw new Error('Bulk Print isn’t available');
                    await pause(id, SETTLE, 'Ready to print', 2);
                    await triggerBulkPrint(id, T, printBtn, 2);

                    queue.shift();
                    V.done++;
                    pinStats();
                    syncPinList();
                    log(`PIN ${pin} printed.`, 'success');
                    say(`Printed ${pin}. ${plural(queue.length, 'PIN')} left.`, 'ok');
                } catch (error) {
                    if (error instanceof Aborted || activeRun !== id) return;
                    queue.shift();
                    skipped.push(pin);
                    pinStats();
                    syncPinList();
                    log(`PIN ${pin} skipped: ${error.message}.`, 'warning');
                    say(`Skipped ${pin}: ${error.message}.`, 'warn');
                }
            }

            endRun(
                'done',
                `${V.done} printed, ${skipped.length} skipped, ${V.total} total.`,
                skipped.length ? 'warn' : 'ok'
            );
        } catch (error) {
            if (error instanceof Aborted || activeRun !== id) return;
            endRun('error', error.message, 'error');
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
        const typedMax = parseInt($('pMax').value, 10);
        const auto = !Number.isInteger(typedMax) || typedMax < 1;
        const max = auto ? detectPortalPagination().max : typedMax;

        if (!Number.isInteger(start) || start < 1) return { err: 'Start page must be 1 or higher.' };
        if (!Number.isInteger(count) || count < 1) return { err: 'Pages to print must be 1 or more.' };
        if (max) {
            if (start > max) return { err: `Start page must be between 1 and ${max}.` };
            if (start + count - 1 > max) {
                return { err: `Pages ${start}–${start + count - 1} run past page ${max}. Use ${max - start + 1} or fewer.` };
            }
        }
        return { start, count, max, auto, end: start + count - 1 };
    }

    function refreshPageNotes(suggestStart) {
        const last = store.getPage();
        $('lastNote').textContent = `Last printed page: ${last || 'none'}`;

        const info = detectPortalPagination();
        $('pagesNote').textContent = info.max
            ? `Detected ${plural(info.max, 'page')}${info.total ? ` · ${info.total.toLocaleString()} records` : ''}.`
            : 'Last page is detected automatically when you start.';

        if (suggestStart && phase !== 'running') {
            const typedMax = parseInt($('pMax').value, 10);
            const max = typedMax > 0 ? typedMax : info.max;
            $('startPage').value = String(max ? Math.min(last + 1, max) : last + 1);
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

        V.done = 0;
        V.total = settings.count;
        V.stats = ['0', String(settings.start), String(settings.count)];
        say('');

        const id = beginRun();
        runPages(id, settings, timing());
    }

    // Jumps to a page and resolves the moment its rows are on screen.
    async function gotoPageVerified(id, T, n) {
        if (detectPortalPagination().active === n && hasGridRows() && !isGridLoading()) return;
        const prev = apiMark('getSfPt5Search');
        const t0 = Date.now();
        if (!goToPage(n)) throw new Error('Couldn’t find the “Go to page” box.');
        const ok = await waitAdaptive(id, 0, `Opening page ${n}`, T.base, T.max, () => {
            if (isGridLoading() || !hasGridRows()) return null;
            if (sfApiCount('getSfPt5Search') > prev || detectPortalPagination().active === n) return true;
            return Date.now() - t0 > 2500 ? true : null;
        });
        if (!ok) throw new Error(`Page ${n} did not load in time.`);
        await pause(id, SETTLE, `Page ${n} ready`, 0);
    }

    async function runPages(id, S, T) {
        let current = S.start;
        const stats = () => { V.stats = [String(V.done), String(current), String(V.total - V.done)]; };

        try {
            setItem('Getting ready', 'Checking results', 0);
            if (!findPageInput() || !hasGridRows()) {
                await ensureSearchPanel(id, T);
                clearPinField();
                const found = await searchAndAwait(id, T, '', 0);
                if (found === 'empty') {
                    endRun('error', 'The search returned no challans to print.', 'error');
                    return;
                }
            }

            const max = S.auto ? detectPortalPagination().max : S.max;
            if (!max) {
                endRun('error', 'Couldn’t detect the last page. Set “Last page” and start again.', 'error');
                return;
            }
            if (S.start > max) {
                endRun('error', `Start page ${S.start} is past the last page (${max}).`, 'error');
                return;
            }
            if (S.start + S.count - 1 > max) {
                V.total = max - S.start + 1;
                log(`Only ${plural(max, 'page')} exist; printing ${plural(V.total, 'page')}.`, 'warning');
            }
            refreshPageNotes(false);

            while (V.done < V.total) {
                chk(id);
                stats();
                setItem(`Page ${current} of ${max}`, 'Opening page', 0);
                await gotoPageVerified(id, T, current);

                setItem(`Page ${current} of ${max}`, 'Printing', 1);
                const printBtn = await waitAdaptive(id, 1, 'Waiting for Bulk Print', T.base, T.max,
                    () => findButton('Bulk Print'), () => isGridLoading());
                if (!printBtn) {
                    endRun('error', `Bulk Print isn’t available on page ${current}. Progress is saved up to page ${store.getPage() || 'none'}.`, 'error');
                    return;
                }
                await triggerBulkPrint(id, T, printBtn, 1);

                store.setPage(current);
                V.done++;
                current++;
                stats();
                log(`Page ${current - 1} printed.`, 'success');
                say(`Page ${current - 1} printed and saved.`, 'ok');
                refreshPageNotes(false);
            }

            endRun('done', `${plural(V.done, 'page')} printed (${S.start}–${S.start + V.done - 1}). Progress is saved.`, 'ok');
        } catch (error) {
            if (error instanceof Aborted || activeRun !== id) return;
            endRun('error', error.message, 'error');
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
        abDrag.syncBudget();
        panel.classList.toggle('open', open);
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
            abEmitRunState(false);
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

    $('dedupePins').addEventListener('click', () => {
        if (activeRun) return;
        $('pins').value = [...new Set(parsePins())].join('\n');
        store.set(KEYS.pins, $('pins').value);
        updatePinCount();
        say('Duplicate PINs removed.', 'ok');
    });

    $('detectPages').addEventListener('click', () => {
        refreshPageNotes(false);
        const info = detectPortalPagination();
        say(info.max ? `Detected ${plural(info.max, 'page')}.` : 'Run a search first so the pages show up.', info.max ? 'ok' : 'warn');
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

    if (String($('pMax').value) === '55') $('pMax').value = '0';
    $('pins').value = store.get(KEYS.pins, '');

    setPhase('idle');
    setMode(prefs.mode === 'page' ? 'page' : 'pin', false);
    setOpen(false);

})();
