// ==UserScript==
// @name         UIPT: Calculate Bulk Tax + Unit Tax & Balance
// @namespace    autobrow
// @version      1.5.0
// @author       Autobrow
// @description  On UIPT Property Search: run Calculate Bulk Tax page by page, or calculate Tax + Balance by PIN manually or from the shared SearchPropertyRecords Excel/CSV sheet (1-click Auto Sync Portal with Locality & Undelivered Delivery Status via #ddldelivery, persistent Calculate Tax Status with Drive sync).
// @match        http://116.0.52.52:82/Property/SearchProperty*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (document.getElementById('uipt-tax-root')) return;
    if (window.top !== window.self) return;
    if (!document.body) return;

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = {
        page: 'UIPT_TAX_LAST_PAGE',
        prefs: 'UIPT_TAX_PREFS_V1',
        pins: 'UIPT_TAX_PINS_V1'
    };

    const FIELDS = {
        bCount: 10,
        tBaseWait: 8000,
        tMaxWait: 45000,
        tSettle: 250,
        tGap: 600
    };

    const POLL = 120;
    const LOG_LIMIT = 200;

    const STEPS = {
        bulk: ['Load', 'Calculate', 'Modal', 'Next'],
        pin: ['Search', 'Tax', 'Balance', 'Next']
    };

    const STAT_LABELS = {
        bulk: ['Done', 'Page', 'Left'],
        pin: ['Done', 'Skipped', 'Left']
    };

    const DESCRIPTIONS = {
        bulk: 'Run Calculate Bulk Tax (#btnBulkTaxCal) page by page, dismissing each result modal automatically.',
        pin: 'Search each PIN, open its Action menu with a real click, hover Calculate, and run Tax then Balance.'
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
    // UI (Shadow DOM keeps page CSS isolated)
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
            left: 238px;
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
        .field { margin-bottom: 8px; }
        .field label { display: block; margin-bottom: 5px; }

        .chk {
            display: flex; align-items: center; gap: 8px; margin-top: 8px;
            font-size: 12px; font-weight: 500; color: var(--ink-2); cursor: pointer;
        }
        .chk input { accent-color: var(--teal); width: 14px; height: 14px; cursor: pointer; }

        .row-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 7px; }
        .hint { font-size: 11.5px; color: var(--mute); }
        .link {
            border: 0; background: none; padding: 2px 0; color: var(--ink-2);
            font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
        }
        .link:hover { color: var(--ink); }

        .range { margin: 8px 0 0; font-size: 12px; color: var(--teal); font-weight: 600; min-height: 18px; }
        .range.bad { color: var(--red); }

        details.timing { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
        details.timing summary { cursor: pointer; font-weight: 600; font-size: 12px; color: var(--ink-2); list-style: none; display: flex; align-items: center; gap: 6px; }
        details.timing summary::-webkit-details-marker { display: none; }
        details.timing summary::before { content: "▸"; font-size: 10px; transition: transform .15s; }
        details.timing[open] summary::before { transform: rotate(90deg); }
        details.timing .grid2 { margin-top: 10px; }
        details.timing .unit { color: var(--mute); font-weight: 400; }

        .run { margin-bottom: 4px; }
        .panel[data-phase="idle"] .run { display: none; }
        .panel:not([data-phase="idle"]) .run { margin-bottom: 14px; }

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
            display: flex; align-items: center; justify-content: center; font-size: 10.5px;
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

        .actions { display: flex; gap: 6px; margin-top: 12px; }
        .btn {
            flex: 1; height: 36px; border: 0; border-radius: 9px;
            font-weight: 650; align-items: center; justify-content: center;
            display: inline-flex; transition: filter .15s, transform .1s;
        }
        .btn:hover:not(:disabled) { filter: brightness(1.07); }
        .btn:active:not(:disabled) { transform: scale(.98); }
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

        .log {
            height: 108px; overflow: auto; margin-top: 10px; padding: 6px 8px;
            background: var(--wash); border-radius: 8px;
            font: 10.5px/1.5 var(--mono); color: var(--ink-2);
        }
        .log div { overflow-wrap: anywhere; }
        .log .success { color: #075c4c; }
        .log .warning { color: var(--amber); }
        .log .error { color: var(--red); }
        .logtools { display: flex; justify-content: space-between; margin-top: 6px; }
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
        .panel[data-theme="dark"] input[type="number"],
        .panel[data-theme="dark"] textarea {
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
        .src-switch { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; background: var(--wash); border-radius: 9px; margin-bottom: 10px; }
        .src-btn { height: 26px; border: 0; border-radius: 7px; background: transparent; color: var(--ink-2); font-size: 11px; font-weight: 600; transition: background .15s, color .15s; }
        .src-btn.active { background: var(--surface); color: var(--teal); box-shadow: 0 1px 2px rgba(16,24,40,.1); }
        .sheet-box { border: 1px solid var(--line); border-radius: 10px; background: var(--wash); padding: 9px; }
        .sheet-meta { font-size: 11px; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; margin-bottom: 6px; }
        .sheet-meta.empty { font-weight: 500; color: var(--mute); }
        .sheet-stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; margin-bottom: 8px; }
        .sheet-stat { background: var(--surface); border: 1px solid var(--line); border-radius: 7px; padding: 4px 6px; display: flex; justify-content: space-between; align-items: baseline; font-size: 10.5px; color: var(--ink-2); }
        .sheet-stat b { font-size: 11.5px; color: var(--ink); font-variant-numeric: tabular-nums; }
        .sheet-actions { display: flex; flex-wrap: wrap; gap: 4px; }
        .sbtn { height: 26px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); font-size: 10.5px; font-weight: 600; }
        .sbtn:hover:not(:disabled) { border-color: var(--teal); color: var(--teal); }
        .sbtn.pri { background: var(--teal); border-color: var(--teal); color: #fff; flex: 1; }
        .sbtn.pri:hover:not(:disabled) { filter: brightness(1.07); color: #fff; }
        .sbtn.danger { color: var(--red); border-color: var(--red-wash); }
        .sbtn.danger.armed { background: var(--red); border-color: var(--red); color: #fff; }
        .sheet-chk { display: flex; align-items: center; gap: 6px; margin-top: 7px; font-size: 11px; color: var(--ink-2); cursor: pointer; }
        .sheet-chk input { accent-color: var(--teal); width: 13px; height: 13px; margin: 0; }
        .sheet-sync-status { font-size: 10.5px; color: var(--teal); background: var(--teal-wash); border-radius: 7px; padding: 5px 7px; margin-bottom: 7px; line-height: 1.35; font-weight: 600; }
        .sheet-sync-status.err { color: var(--red); background: var(--red-wash); }
        .sheet-sync-status.warn { color: var(--amber); background: var(--amber-wash); }
        .sbtn.sync { width: 100%; margin-bottom: 5px; }
        .sheet-scope { font-size: 10.5px; font-weight: 600; color: var(--teal); background: var(--teal-wash); border-radius: 7px; padding: 4px 7px; margin-bottom: 6px; line-height: 1.35; overflow-wrap: anywhere; }
        .sheet-scope.warn { color: var(--amber); background: var(--amber-wash); }
        .mini-stop { display: none; height: 24px; padding: 0 8px; border: 0; border-radius: 7px; background: var(--red); color: #fff; font-size: 11px; font-weight: 650; align-items: center; justify-content: center; flex-shrink: 0; }
        .mini-stop:hover { filter: brightness(1.08); }
        .panel[data-phase="running"]:not(.open) .mini-stop { display: inline-flex; }
    `;

    const mountPanelTemplate = (targetRoot) => {
        const styleEl = document.createElement('style');
        styleEl.textContent = STYLE;
        const tpl = document.createElement('template');
        tpl.innerHTML = `
<div class="panel" id="panel" data-phase="idle" data-mode="bulk">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>Calc Tax</strong>
                <span class="pill"><i></i><span id="pillText">Idle</span></span>
            </div>
            <div class="icons">
                <button class="mini-stop" id="miniStopBtn" type="button" title="Stop running automation">Stop</button>
                <button class="icon" id="toggleOpen" type="button" aria-expanded="false" aria-controls="collapse" aria-label="Expand panel" title="Expand">
                    <svg id="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>
                </button>
                <button class="icon close" id="closeBtn" type="button" aria-label="Close panel" title="Close">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
                </button>
            </div>
        </header>

        <div class="modes">
            <div class="tabs" role="tablist" aria-label="Tax calculation mode" id="tabs">
                <span class="thumb"></span>
                <button class="tab" role="tab" id="tab-bulk" data-mode="bulk" aria-selected="true" type="button">Bulk tax</button>
                <button class="tab" role="tab" id="tab-pin" data-mode="pin" aria-selected="false" type="button">By PIN</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body" id="body">

            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">

                <div class="view" data-view="bulk">
                    <div class="grid2">
                        <div class="field"><label for="bStart">Start page</label><input id="bStart" type="number" min="1"></div>
                        <div class="field"><label for="bCount">Pages</label><input id="bCount" type="number" min="1"></div>
                    </div>
                    <p class="range" id="rangeNote"></p>
                    <div class="row-between">
                        <span class="hint" id="lastNote"></span>
                        <button class="link" id="resetPage" type="button">Reset progress</button>
                    </div>
                </div>

                <div class="view" data-view="pin" hidden>
                    <div class="src-switch" role="group" aria-label="PIN source">
                        <button class="src-btn active" id="pinSrcManual" type="button">Manual PINs</button>
                        <button class="src-btn" id="pinSrcSheet" type="button">Excel / CSV</button>
                    </div>
                    <div id="manualPinWrap">
                        <div class="field-head">
                            <label for="pins">PINs<span class="muted">one per line</span></label>
                            <span class="count" id="pinCount">0 PINs</span>
                        </div>
                        <textarea id="pins" spellcheck="false" placeholder="Paste PINs here"></textarea>
                        <div class="row-between">
                            <span class="hint">Done PINs leave the list.</span>
                            <span style="display:flex;gap:10px;">
                                <button class="link" id="dedupePins" type="button" hidden>Dedupe</button>
                                <button class="link" id="clearPins" type="button">Clear list</button>
                            </span>
                        </div>
                    </div>
                    <div id="sheetPinWrap" hidden>
                        <input id="sheetFileInput" type="file" accept=".xlsx,.xls,.csv" hidden>
                        <div class="sheet-box">
                            <button class="sbtn pri sync" id="sheetAutoSyncBtn" type="button" title="Auto-capture SearchProperty rows &amp; current-month Issued PT5 in one click">Auto Sync Portal</button>
                            <div class="sheet-sync-status" id="sheetSyncStatus" hidden></div>
                            <div class="sheet-scope" id="sheetScopeBadge" hidden></div>
                            <div class="sheet-meta empty" id="sheetMeta">No shared sheet loaded. Click Auto Sync Portal or upload SearchPropertyRecords.xlsx.</div>
                            <div class="sheet-stats" id="sheetStats" hidden></div>
                            <div class="sheet-actions">
                                <button class="sbtn" id="sheetUploadBtn" type="button">Upload Sheet</button>
                                <button class="sbtn" id="sheetExportXlsx" type="button" hidden>.xlsx</button>
                                <button class="sbtn" id="sheetExportCsv" type="button" hidden>.csv</button>
                                <button class="sbtn danger" id="sheetRemoveBtn" type="button" hidden>Remove</button>
                            </div>
                            <label class="sheet-chk" id="sheetOnlyPosWrap" hidden><input type="checkbox" id="sheetOnlyPosBal"> Only Balance &gt; 0</label>
                            <label class="sheet-chk" id="sheetRetryWrap" hidden><input type="checkbox" id="sheetRetryErrors"> Retry skipped/error rows</label>
                        </div>
                    </div>
                    <label class="chk"><input type="checkbox" id="runBalance" checked> Also run Balance after Tax</label>
                </div>

                <details class="timing">
                    <summary>Adaptive timing <span class="unit">(milliseconds)</span></summary>
                    <div class="grid2">
                        <div class="field"><label for="tBaseWait">Base wait</label><input id="tBaseWait" type="number" min="1000" step="500"></div>
                        <div class="field"><label for="tMaxWait">Max wait</label><input id="tMaxWait" type="number" min="2000" step="1000"></div>
                        <div class="field"><label for="tSettle">Settle</label><input id="tSettle" type="number" min="0" step="50"></div>
                        <div class="field"><label for="tGap">Between items</label><input id="tGap" type="number" min="0" step="100"></div>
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
    host.id = 'uipt-tax-root';
    document.body.appendChild(host);

    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-uipt-calc-tax';
    const AB_POS_KEY = 'AB_POS_UIPT_CALC_TAX';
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
            syncBudget();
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

    const AB_ROUTE_RE = /^\/Property\/SearchProperty/i;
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
        if (abDrag && abDrag.clamp) { abDrag.clamp(); abDrag.syncBudget(); }
    }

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
            if (typeof incoming.runBalance === 'boolean') $('runBalance').checked = incoming.runBalance;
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

    let mode = 'bulk';
    let phase = 'idle';
    let runSeq = 0;
    let activeRun = 0;
    let sleeper = null;
    let tick = null;
    let runStart = 0;
    let runEnd = 0;
    let step = { idx: -1, start: 0, deadline: 0 };

    let queue = [];
    let skipped = [];
    let curPage = 0;
    let pageCount = 0;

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
        if (type === 'success' || type === 'warning' || type === 'error') {
            abEmitLog(type === 'warning' ? 'warn' : type === 'error' ? 'error' : 'info', message);
        }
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
    const pinValue = v => String(v ?? '').trim();
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    function chk(id) { if (activeRun !== id) throw new Aborted('stopped'); }

    function visible(el) {
        if (!el) return false;
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
    }

    function setNativeValue(input, value) {
        const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
        if (!descriptor || !descriptor.set) throw new Error('Can’t set the input value.');
        descriptor.set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Real mouse click with bounding-rect coordinates so Kendo selectable:"single" updates #hdnPin / #hdnEnPropertyId.
    function realClick(el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        const opts = {
            bubbles: true, cancelable: true, view: window, button: 0,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
        };
        ['mousedown', 'mouseup', 'click'].forEach(type => el.dispatchEvent(new MouseEvent(type, opts)));
    }

    function isPortalBusy() {
        if (document.readyState !== 'complete') return true;
        try {
            if (window.jQuery && window.jQuery.active > 0) return true;
        } catch (e) { /* ignore */ }
        const wrap = document.getElementById('wrap');
        if (wrap && visible(wrap)) return true;
        const masks = document.querySelectorAll('.k-loading-mask, .k-loading-image');
        for (let i = 0; i < masks.length; i++) {
            if (visible(masks[i])) return true;
        }
        return false;
    }

    function timing() {
        const base = num('tBaseWait');
        return { base, max: Math.max(num('tMaxWait'), base), settle: num('tSettle'), gap: num('tGap') };
    }

    // =====================================================
    // PAINT & RUN ENGINE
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

        const pct = V.total > 0 ? Math.min(100, (V.done / V.total) * 100) : 0;
        $('bar').style.width = pct + '%';
        $('miniBar').style.width = pct + '%';
        $('barWrap').setAttribute('aria-valuenow', String(Math.round(pct)));
        [...$('stats').children].forEach((cell, i) => {
            cell.firstElementChild.textContent = V.stats[i] != null ? V.stats[i] : '0';
        });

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
            const fill = document.createElement('span'); fill.className = 'fill';
            const text = document.createElement('span'); text.className = 't'; text.textContent = label;
            li.append(fill, text);
            steps.appendChild(li);
        });
        const stats = $('stats');
        stats.replaceChildren();
        STAT_LABELS[mode].forEach(label => {
            const cell = document.createElement('div'); cell.className = 'stat';
            const value = document.createElement('b'); value.textContent = '0';
            const caption = document.createElement('span'); caption.textContent = label;
            cell.append(value, caption);
            stats.appendChild(cell);
        });
    }

    function refreshStats() {
        V.stats = mode === 'bulk'
            ? [String(V.done), String(curPage), String(Math.max(0, pageCount - V.done))]
            : [String(V.done), String(skipped.length), String(queue.length)];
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
        V.title = nextPhase === 'done' ? 'Finished' : nextPhase === 'stopped' ? 'Stopped' : 'Couldn’t continue';
        V.sub = '';
        say(message, kind);
        log(message, kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success');
        paint();
        refreshBulkNotes(true);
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

    function failRun(id, error, prefix) {
        if (error instanceof Aborted || activeRun !== id) return;
        console.error('[UIPT-TAX]', error);
        endRun('error', (prefix || '') + error.message, 'error');
    }

    function stopByUser() {
        if (!activeRun) return;
        const message = mode === 'bulk'
            ? `Stopped after ${plural(V.done, 'page')}. Progress is saved.`
            : `Stopped. ${V.done} done, ${skipped.length} skipped, ${plural(queue.length, 'PIN')} left.`;
        endRun('stopped', message, 'warn');
    }

    // =====================================================
    // PORTAL MODAL, GRID & MENU HELPERS
    // =====================================================

    function getGrid() {
        try {
            if (!window.jQuery) return null;
            const el = document.querySelector('#grid');
            return el ? window.jQuery(el).data('kendoGrid') || null : null;
        } catch (e) { return null; }
    }

    function getBulkTaxButton() {
        const btn = document.getElementById('btnBulkTaxCal');
        return btn && !btn.disabled && visible(btn) ? btn : null;
    }

    function getSimpleModalClose() {
        const btn = document.querySelector('a.modalCloseImg.simplemodal-close');
        return btn && btn.isConnected && visible(btn) ? btn : null;
    }

    function getAlertifyOk() {
        const wrap = document.querySelector('.alertify:not(.ajs-hidden), #alertify');
        if (!wrap || !visible(wrap)) return null;
        const btn = wrap.querySelector('.ajs-ok, #alertify-ok');
        return btn && visible(btn) ? btn : null;
    }

    function readResultDialogText() {
        const h3 = document.getElementById('msgH3');
        const div = document.getElementById('msgDiv');
        const simple = [h3 ? h3.textContent.trim() : '', div ? div.textContent.trim() : ''].filter(Boolean).join(' — ');
        if (simple) return simple;
        const wrap = document.querySelector('.alertify:not(.ajs-hidden) .ajs-body, #alertify .alertify-message');
        return wrap ? wrap.textContent.replace(/\s+/g, ' ').trim() : '';
    }

    async function waitAndDismissResultModal(id, idx, label, T, opts) {
        const startedAt = Date.now();
        let sawBusy = false;
        const found = await waitAdaptive(id, idx, label, T.base, T.max, () => {
            if (isPortalBusy()) sawBusy = true;
            const closeBtn = getSimpleModalClose();
            if (closeBtn) return { type: 'simple', btn: closeBtn };
            const okBtn = getAlertifyOk();
            if (okBtn) return { type: 'alertify', btn: okBtn };
            if (opts && opts.allowBusyExit && sawBusy && !isPortalBusy() && Date.now() - startedAt > 500) {
                return { type: 'settled', btn: null };
            }
            return null;
        });

        if (!found) {
            return { ok: false, message: 'No confirmation modal appeared before timeout.' };
        }
        const message = readResultDialogText();
        if (found.btn) {
            found.btn.click();
            await waitAdaptive(id, idx, 'Closing dialog', Math.min(T.base, 4000), T.max,
                () => !getSimpleModalClose() && !getAlertifyOk());
        }
        const lower = message.toLowerCase();
        const isErr = /could not|failed|error|blocked|invalid|unable/.test(lower);
        return { ok: !isErr, message: message || 'Completed' };
    }

    function readHiddenPin() {
        const el = document.getElementById('hdnPin');
        return el ? pinValue(el.value) : '';
    }

    function getRowPin(grid, row) {
        try {
            const data = grid.dataItem(row);
            return data ? pinValue(data.Pin || data.PIN) : '';
        } catch (e) { return ''; }
    }

    function getExactRow(pin, quiet) {
        const grid = getGrid();
        if (!grid || !grid.tbody) return null;
        const matches = grid.tbody.find('tr').toArray().filter(row => getRowPin(grid, row) === pin);
        if (matches.length !== 1) {
            if (!quiet) log(`PIN ${pin}: expected 1 row, found ${matches.length}.`, 'error');
            return null;
        }
        return { grid, row: matches[0] };
    }

    const menuIsOpen = () => visible(document.querySelector('#contextMenu'));

    async function closeMenu(id) {
        if (!menuIsOpen()) return true;
        const menu = document.querySelector('#contextMenu');
        try {
            ['mousedown', 'mouseup', 'click'].forEach(type =>
                document.body.dispatchEvent(new MouseEvent(type, {
                    bubbles: true, cancelable: true, view: window, button: 0,
                    clientX: 2, clientY: window.innerHeight - 2
                }))
            );
        } catch (e) { /* ignore */ }
        await wait(120);
        chk(id);
        if (menuIsOpen() && menu) {
            try { if (window.jQuery) window.jQuery(menu).hide(); } catch (e) { /* ignore */ }
            menu.style.display = 'none';
        }
        return !menuIsOpen();
    }

    function revealCalculateSubmenu() {
        const menu = document.querySelector('#contextMenu');
        const calcLi = menu && menu.querySelector('#li_new_calculate');
        if (!menu || !calcLi) return null;
        const sub = calcLi.querySelector('ul.actionContextSubMenu');
        const opts = { bubbles: true, cancelable: true, view: window, relatedTarget: menu };
        try {
            calcLi.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, cancelable: true, view: window, relatedTarget: menu }));
            calcLi.dispatchEvent(new MouseEvent('mouseover', opts));
            const anchor = calcLi.querySelector(':scope > a');
            if (anchor) anchor.dispatchEvent(new MouseEvent('mouseover', opts));
        } catch (e) { /* ignore */ }
        // Synthetic mouse events don't activate CSS :hover, so ensure the submenu is displayed inside #contextMenu.
        if (sub && !visible(sub)) {
            sub.style.display = 'block';
        }
        return calcLi;
    }

    async function openMenuAndClickSubItem(id, pin, kind, T) {
        const foundRow = await waitAdaptive(id, kind === 'tax' ? 1 : 2, 'Waiting for PIN row', T.base, T.max, () => {
            if (isPortalBusy()) return null;
            return getExactRow(pin, true);
        });
        if (!foundRow) throw new Error(`Row for PIN ${pin} not ready.`);

        const actionBtn = foundRow.row.querySelector('button.btnAction[onclick*="ToggleMenu"]');
        if (!visible(actionBtn)) throw new Error(`Action button missing for PIN ${pin}.`);

        await closeMenu(id);
        // Preserve real user-like click so Kendo selectable:"single" triggers onChange -> #hdnPin / #hdnEnPropertyId.
        realClick(actionBtn);

        const link = await waitAdaptive(id, kind === 'tax' ? 1 : 2,
            kind === 'tax' ? 'Opening Calculate → Tax' : 'Opening Calculate → Balance',
            Math.min(T.base, 6000), T.max, () => {
                if (!menuIsOpen()) return null;
                const hidPin = readHiddenPin();
                if (hidPin && hidPin !== pin) return null;
                revealCalculateSubmenu();
                const selector = kind === 'tax'
                    ? '#contextMenu li[id*="li_taxcal"] > a, #contextMenu a[onclick*="CalculatePropertyTax"]'
                    : '#contextMenu #li_runtransaction > a, #contextMenu a[onclick*="Runtransaction"]';
                const a = document.querySelector(selector);
                return a && visible(a) ? a : null;
            });

        if (!link) {
            const hidPin = readHiddenPin();
            if (menuIsOpen() && hidPin && hidPin !== pin) {
                throw new Error(`Stale unit detected in #hdnPin ("${hidPin}" != "${pin}"). Refusing click.`);
            }
            throw new Error(`Calculate → ${kind === 'tax' ? 'Tax' : 'Balance'} option not available.`);
        }

        const hidFinal = readHiddenPin();
        if (hidFinal && hidFinal !== pin) {
            throw new Error(`Stale #hdnPin mismatch before ${kind} click ("${hidFinal}" != "${pin}").`);
        }

        link.click();
        log(`PIN ${pin}: clicked Calculate → ${kind === 'tax' ? 'Tax' : 'Balance'}.`);
        const res = await waitAndDismissResultModal(id, kind === 'tax' ? 1 : 2,
            kind === 'tax' ? 'Calculating tax…' : 'Calculating balance…', T, { allowBusyExit: true });
        log(`PIN ${pin} ${kind === 'tax' ? 'Tax' : 'Balance'}: ${res.message}`, res.ok ? 'success' : 'warning');

        // Both CalculatePropertyTax() and Runtransaction() trigger search() synchronously; wait for fresh grid settle.
        await waitAdaptive(id, kind === 'tax' ? 1 : 2, 'Waiting for grid refresh', T.base, T.max,
            () => !isPortalBusy() && Boolean(getExactRow(pin, true)));
        if (T.settle > 0) await pause(id, T.settle, 'Settled', kind === 'tax' ? 1 : 2);
        return res;
    }

    // =====================================================
    // MODE: BULK TAX
    // =====================================================

    function findPagerInput() {
        return document.querySelector('.k-pager-input input.k-textbox');
    }

    function goToPage(n) {
        const grid = getGrid();
        if (grid && grid.dataSource && typeof grid.dataSource.page === 'function') {
            grid.dataSource.page(n);
            return true;
        }
        const input = findPagerInput();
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

    async function loadPageAndWait(id, pageNum, T) {
        const grid = getGrid();
        const ds = grid && grid.dataSource;
        let finished = false;
        const onDone = () => { finished = true; };
        if (ds && typeof ds.bind === 'function') {
            ds.bind('requestEnd', onDone);
            ds.bind('dataBound', onDone);
        }
        try {
            if (!goToPage(pageNum)) throw new Error('Grid pager not found.');
            const ready = await waitAdaptive(id, 3, 'Loading page ' + pageNum, T.base, T.max, () => {
                if (isPortalBusy()) return false;
                const cur = getGrid();
                const atPage = cur && cur.dataSource && typeof cur.dataSource.page === 'function'
                    ? cur.dataSource.page()
                    : pageNum;
                return atPage === pageNum && (finished || !ds) && Boolean(getBulkTaxButton());
            });
            if (!ready) throw new Error(`Page ${pageNum} did not load within ${Math.round(T.max / 1000)}s.`);
            if (T.settle > 0) await pause(id, T.settle, 'Page ready', 3);
        } finally {
            if (ds && typeof ds.unbind === 'function') {
                ds.unbind('requestEnd', onDone);
                ds.unbind('dataBound', onDone);
            }
        }
    }

    function readBulkRange() {
        const start = parseInt($('bStart').value, 10);
        const count = parseInt($('bCount').value, 10);
        if (!Number.isInteger(start) || start < 1) return { err: 'Start page must be 1 or higher.' };
        if (!Number.isInteger(count) || count < 1) return { err: 'Pages must be 1 or more.' };
        return { start, count, end: start + count - 1 };
    }

    function refreshBulkNotes(suggestStart) {
        const last = store.getPage();
        $('lastNote').textContent = `Last calculated page: ${last || 'none'}`;
        if (suggestStart && phase !== 'running') $('bStart').value = String(last + 1);
        const note = $('rangeNote');
        const r = readBulkRange();
        if (r.err) {
            note.textContent = r.err;
            note.classList.add('bad');
        } else {
            note.textContent = `Calculates pages ${r.start}–${r.end} (${plural(r.count, 'page')}).`;
            note.classList.remove('bad');
        }
    }

    function startBulkTax() {
        const r = readBulkRange();
        if (r.err) { say(r.err, 'error'); return; }
        curPage = r.start;
        pageCount = r.count;
        V.done = 0;
        V.total = r.count;
        refreshStats();
        say('');
        const T = timing();
        log(`STARTED Bulk Tax: pages ${r.start}–${r.end}.`, 'success');
        runBulkTax(beginRun(), r, T);
    }

    async function runBulkTax(id, R, T) {
        try {
            if (!getBulkTaxButton()) {
                const searchBtn = document.querySelector('#btnSearch');
                if (!searchBtn) throw new Error('Search button (#btnSearch) not found.');
                setItem('Getting ready', 'Searching properties', 0);
                searchBtn.click();
                const ready = await waitAdaptive(id, 0, 'Waiting for results', T.base, T.max,
                    () => !isPortalBusy() && Boolean(getBulkTaxButton()));
                if (!ready) throw new Error('Calculate Bulk Tax button (#btnBulkTaxCal) not visible after Search.');
            }

            const startGrid = getGrid();
            const currentP = startGrid && startGrid.dataSource && typeof startGrid.dataSource.page === 'function'
                ? startGrid.dataSource.page()
                : 1;
            if (curPage !== currentP) {
                setItem(`Page ${curPage}`, 'Opening page', 0);
                await loadPageAndWait(id, curPage, T);
            }

            while (V.done < R.count) {
                chk(id);
                refreshStats();
                setItem(`Page ${curPage}`, 'Calculating bulk tax', 1);

                const btn = getBulkTaxButton();
                if (!btn) throw new Error(`Calculate Bulk Tax button unavailable on page ${curPage}.`);
                btn.click();
                log(`Page ${curPage}: clicked Calculate Bulk Tax.`);

                const res = await waitAndDismissResultModal(id, 2, 'Waiting for bulk tax result', T, { allowBusyExit: true });
                log(`Page ${curPage}: ${res.message}`, res.ok ? 'success' : 'warning');

                store.setPage(curPage);
                V.done++;
                refreshStats();
                refreshBulkNotes(false);

                if (V.done >= R.count) break;
                curPage++;
                if (T.gap > 0) await pause(id, T.gap, 'Next page', 3);
                await loadPageAndWait(id, curPage, T);
            }

            endRun('done', `${plural(V.done, 'page')} calculated (pages ${R.start}–${R.start + Math.max(0, V.done - 1)}).`, 'ok');
        } catch (error) {
            failRun(id, error, `Page ${curPage}: `);
        }
    }

    // =====================================================
    // MODE: BY PIN (Calculate -> Tax, then Calculate -> Balance)
    // =====================================================

    function parsePins() {
        return $('pins').value.split(/\r?\n/).map(pinValue).filter(Boolean);
    }

    function updatePinCount() {
        const list = parsePins();
        const unique = new Set(list.map(p => p.toLowerCase()));
        const dups = list.length - unique.size;
        $('pinCount').textContent = dups > 0
            ? `${plural(list.length, 'PIN')} (${dups} dup)`
            : plural(list.length, 'PIN');
        const btn = $('dedupePins');
        if (btn) btn.hidden = dups <= 0;
    }

    function syncPinList() {
        $('pins').value = queue.join('\n');
        store.set(KEYS.pins, $('pins').value);
        updatePinCount();
    }

    function hasNonPinFiltersOrRows() {
        const others = ['#txtOldReference', '#txtExSerialNo', '#txtStreetAddress', '#txtOwnername', '#txtOwnerCnic'];
        if (others.some(sel => {
            const el = document.querySelector(sel);
            return el && pinValue(el.value) !== '';
        })) return true;
        if (Boolean(readKendoFilter('#ddllocalityeto')) || Boolean(readPortalDeliveryFilter())) return true;
        const grid = getGrid();
        return !!(grid && grid.tbody && grid.tbody.find('tr').length > 0);
    }

    async function clearFiltersOnce(id, T) {
        const btn = document.querySelector('#btnClear');
        if (!visible(btn) || btn.disabled) return;
        log('Clearing existing filters/rows once before first PIN.');
        btn.click();
        await waitAdaptive(id, 0, 'Clearing filters', T.base, T.max, () => {
            const txtPin = document.querySelector('#txtPin');
            return !isPortalBusy() && (!txtPin || !pinValue(txtPin.value));
        });
        if (T.settle > 0) await pause(id, T.settle, 'Filters cleared', 0);
    }

    async function searchPin(id, pin, T) {
        const input = document.querySelector('#txtPin');
        const search = document.querySelector('#btnSearch');
        if (!input || !search) throw new Error('PIN input or Search button missing.');

        await closeMenu(id);
        setNativeValue(input, pin);
        setItem(`PIN ${pin}`, 'Searching', 0);

        const oldGrid = getGrid();
        const ds = oldGrid && oldGrid.dataSource;
        let changed = false;
        const handler = () => { changed = true; };
        if (ds && typeof ds.bind === 'function') {
            ds.bind('change', handler);
            ds.bind('requestEnd', handler);
        }

        try {
            search.click();
            const found = await waitAdaptive(id, 0, 'Verifying result', T.base, T.max, () => {
                if (isPortalBusy()) return null;
                const result = getExactRow(pin, true);
                const fresh = changed || !oldGrid || (result && result.grid !== oldGrid);
                return result && fresh ? result : null;
            });
            if (!found) return null;
            if (T.settle > 0) await pause(id, T.settle, 'Confirming row', 0);
            return getExactRow(pin, true);
        } finally {
            if (ds && typeof ds.unbind === 'function') {
                ds.unbind('change', handler);
                ds.unbind('requestEnd', handler);
            }
        }
    }

    let pinSource = 'manual';
    let sharedSheet = null;
    let sheetQueue = [];
    let sheetRemoveArmed = false;
    let sheetRemoveTimer = null;
    let sheetOpSeq = 0;
    const pendingSheetOps = new Map();
    let autoSyncActiveJobId = '';
    let autoSyncCancelled = false;
    let autoSyncTimeout = null;
    let autoSyncBusy = false;

    function currentYearMonthTag() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function setAutoSyncStatus(text, kind) {
        const el = $('sheetSyncStatus');
        if (!el) return;
        if (!text) {
            el.hidden = true;
            el.textContent = '';
            el.className = 'sheet-sync-status';
            return;
        }
        el.hidden = false;
        el.textContent = text;
        el.className = 'sheet-sync-status' + (kind ? ' ' + kind : '');
    }

    function setAutoSyncUiBusy(busy) {
        autoSyncBusy = Boolean(busy);
        const btn = $('sheetAutoSyncBtn');
        if (btn) {
            btn.textContent = autoSyncBusy ? 'Cancel Sync' : 'Auto Sync Portal';
            btn.className = autoSyncBusy ? 'sbtn danger sync' : 'sbtn pri sync';
        }
        ['startBtn', 'sheetUploadBtn', 'sheetRemoveBtn'].forEach(id => {
            const el = $(id);
            if (el) el.disabled = autoSyncBusy;
        });
    }

    function finishAutoSyncUi(text, kind) {
        clearTimeout(autoSyncTimeout);
        autoSyncTimeout = null;
        autoSyncActiveJobId = '';
        autoSyncCancelled = false;
        setAutoSyncUiBusy(false);
        abEmitRunState(false);
        if (text) setAutoSyncStatus(text, kind);
    }

    function toPlainKendoRecord(item) {
        let obj;
        try {
            obj = item && typeof item.toJSON === 'function' ? item.toJSON() : Object.assign({}, item);
        } catch (e) {
            obj = {};
        }
        const out = {};
        Object.keys(obj || {}).forEach(k => {
            const v = obj[k];
            if (v instanceof Date) {
                out[k] = isNaN(v.getTime())
                    ? ''
                    : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
            } else if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
                out[k] = v;
            }
        });
        return out;
    }

    function waitForGridLoaded(timeoutMs, isCancelled) {
        return new Promise((resolve, reject) => {
            const started = Date.now();
            const timer = setInterval(() => {
                if (isCancelled && isCancelled()) {
                    clearInterval(timer);
                    reject(new Error('Sync cancelled.'));
                    return;
                }
                const g = getGrid();
                const ds = g && g.dataSource;
                if (!isPortalBusy() && g && ds && typeof ds.data === 'function') {
                    clearInterval(timer);
                    resolve(g);
                    return;
                }
                if (Date.now() - started > timeoutMs) {
                    clearInterval(timer);
                    reject(new Error('Timed out waiting for portal grid.'));
                }
            }, 150);
        });
    }

    function loadKendoGridPage(ds, grid, page, pageSize, timeoutMs, isCancelled, opts) {
        return new Promise((resolve, reject) => {
            let settled = false;
            let gotRequestEnd = false;
            let gotPostChange = false;
            let responseRows = null;
            let responseTotal = null;
            let reqEndAt = 0;
            let started = Date.now();
            let pollTimer = null;
            let preWaitTimer = null;
            const cleanup = () => {
                clearInterval(pollTimer);
                clearInterval(preWaitTimer);
                try { if (ds.unbind) ds.unbind('requestEnd', onReqEnd); } catch (e) {}
                try { if (ds.unbind) ds.unbind('change', onPostChange); } catch (e) {}
                try { if (ds.unbind) ds.unbind('error', onErr); } catch (e) {}
                try { if (grid && grid.unbind) grid.unbind('dataBound', onPostChange); } catch (e) {}
            };
            const finishOk = () => {
                if (settled) return;
                settled = true;
                cleanup();
                let rows;
                if (Array.isArray(responseRows)) {
                    rows = responseRows;
                } else {
                    const d = ds.data();
                    rows = d && typeof d.length === 'number' ? Array.from(d) : [];
                }
                rows._total = responseTotal;
                resolve(rows);
            };
            const finishErr = err => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(err);
            };
            const onReqEnd = e => {
                gotRequestEnd = true;
                reqEndAt = Date.now();
                const resp = e && e.response;
                if (resp && typeof resp.Total === 'number') {
                    responseTotal = resp.Total;
                }
                if (resp && Array.isArray(resp.Data)) {
                    responseRows = resp.Data.slice();
                } else if (Array.isArray(resp)) {
                    responseRows = resp.slice();
                }
            };
            const onPostChange = () => {
                if (gotRequestEnd) gotPostChange = true;
            };
            const onErr = () => { finishErr(new Error('Portal grid request failed.')); };

            const issueRequest = () => {
                if (settled) return;
                if (isCancelled && isCancelled()) { finishErr(new Error('Sync cancelled.')); return; }
                started = Date.now();
                try { if (ds.bind) ds.bind('requestEnd', onReqEnd); } catch (e) {}
                try { if (ds.bind) ds.bind('change', onPostChange); } catch (e) {}
                try { if (ds.bind) ds.bind('error', onErr); } catch (e) {}
                try { if (grid && grid.bind) grid.bind('dataBound', onPostChange); } catch (e) {}
                const skip = Math.max(0, (page - 1) * pageSize);
                const useNativePage = Boolean(
                    opts && opts.useNativePage &&
                    typeof ds.page === 'function' &&
                    (typeof ds.pageSize === 'function' ? ds.pageSize() : 0) === pageSize
                );
                try {
                    if (useNativePage) {
                        ds.page(page);
                    } else {
                        ds.query({ page, pageSize, skip, take: pageSize });
                    }
                } catch (e) {
                    try { ds.pageSize(pageSize); ds.page(page); } catch (e2) { finishErr(e2); return; }
                }
                pollTimer = setInterval(() => {
                    if (isCancelled && isCancelled()) { finishErr(new Error('Sync cancelled.')); return; }
                    const ready = gotRequestEnd && !ds._requestInProgress && !isPortalBusy() && (
                        gotPostChange || (responseRows !== null && Date.now() - reqEndAt >= 120)
                    );
                    if (ready) { finishOk(); return; }
                    if (Date.now() - started > timeoutMs) finishErr(new Error(`Grid page ${page} timed out.`));
                }, 120);
            };

            const preWaitStarted = Date.now();
            if (!isPortalBusy() && !ds._requestInProgress) {
                issueRequest();
            } else {
                preWaitTimer = setInterval(() => {
                    if (isCancelled && isCancelled()) { finishErr(new Error('Sync cancelled.')); return; }
                    if ((!isPortalBusy() && !ds._requestInProgress) || Date.now() - preWaitStarted >= 6000) {
                        clearInterval(preWaitTimer);
                        preWaitTimer = null;
                        issueRequest();
                    }
                }, 100);
            }
        });
    }

    async function captureKendoGridAllRecords(opts) {
        const preferred = opts.preferredBatchSize || 250;
        const isCancelled = opts.isCancelled || (() => false);
        const onProgress = opts.onProgress || (() => {});
        let grid = getGrid();
        let ds = grid && grid.dataSource;
        const hasRows = grid && ds && Number(ds.total()) > 0;
        const mustSearch = Boolean(opts.forceSearch) || (!hasRows && Boolean(opts.searchIfEmpty));
        if (mustSearch) {
            const searchBtn = document.querySelector('#btnSearch');
            if (!searchBtn) throw new Error('Search button (#btnSearch) not found.');
            const waitIdleStart = Date.now();
            while ((isPortalBusy() || (ds && ds._requestInProgress)) && Date.now() - waitIdleStart < 8000) {
                if (isCancelled()) throw new Error('Sync cancelled.');
                await wait(120);
            }
            onProgress(0, 0, 0, 0, 'Searching properties…');
            const prevGrid = grid;
            let searchDone = false;
            const onEnd = () => { searchDone = true; };
            let boundOldDs = null;
            let boundNewDs = null;
            if (ds && ds.bind) try { ds.bind('requestEnd', onEnd); boundOldDs = ds; } catch (e) {}
            searchBtn.click();
            const started = Date.now();
            while (Date.now() - started < 30000) {
                if (isCancelled()) {
                    if (boundOldDs && boundOldDs.unbind) try { boundOldDs.unbind('requestEnd', onEnd); } catch (e) {}
                    if (boundNewDs && boundNewDs.unbind) try { boundNewDs.unbind('requestEnd', onEnd); } catch (e) {}
                    throw new Error('Sync cancelled.');
                }
                grid = getGrid();
                ds = grid && grid.dataSource;
                if (grid && grid !== prevGrid && ds && ds !== boundNewDs && ds !== boundOldDs && ds.bind) {
                    try { ds.bind('requestEnd', onEnd); boundNewDs = ds; } catch (e) {}
                }
                const gridRecreated = grid && grid !== prevGrid;
                if (!isPortalBusy() && grid && ds && !ds._requestInProgress && (
                    searchDone ||
                    (gridRecreated && (Number(ds.total()) > 0 || Date.now() - started > 1800)) ||
                    (opts.forceSearch ? Date.now() - started > 4500 : (Number(ds.total()) > 0 || (Date.now() - started > 1800 && ds.data && ds.data().length === 0)))
                )) {
                    break;
                }
                await wait(160);
            }
            if (boundOldDs && boundOldDs.unbind) try { boundOldDs.unbind('requestEnd', onEnd); } catch (e) {}
            if (boundNewDs && boundNewDs.unbind) try { boundNewDs.unbind('requestEnd', onEnd); } catch (e) {}
            if (searchDone) await wait(120);
        }
        grid = await waitForGridLoaded(20000, isCancelled);
        ds = grid.dataSource;
        let effectiveTotal = Number(ds.total()) || 0;
        if (effectiveTotal === 0) {
            const empty = [];
            empty.portalTotal = 0;
            return empty;
        }
        const origPageSize = typeof ds.pageSize === 'function' ? (ds.pageSize() || 20) : 20;
        const origPage = typeof ds.page === 'function' ? (ds.page() || 1) : 1;
        const collected = [];
        const seenKeys = new Set();
        const pushBatch = dataList => {
            const arr = dataList && typeof dataList.length === 'number' ? dataList : [];
            let added = 0;
            for (let i = 0; i < arr.length; i++) {
                const rec = toPlainKendoRecord(arr[i]);
                const key = `${rec.Pin || rec.pin || ''}::${rec.Pro_id || rec.PropertyId || rec.Id || rec.PT10Serial || i}`;
                if (seenKeys.has(key)) continue;
                seenKeys.add(key);
                collected.push(rec);
                added++;
            }
            return added;
        };
        if (effectiveTotal <= origPageSize) {
            pushBatch(ds.data());
            if (collected.length >= effectiveTotal) {
                collected.portalTotal = effectiveTotal;
                return collected;
            }
        }
        const candidates = [];
        [Math.min(preferred, Math.max(origPageSize, effectiveTotal)), 100, 50, origPageSize].forEach(sz => {
            if (sz > 0 && candidates.indexOf(sz) === -1) candidates.push(sz);
        });
        try {
            for (let ci = 0; ci < candidates.length && collected.length < effectiveTotal; ci++) {
                if (isCancelled()) throw new Error('Sync cancelled.');
                const trySize = candidates[ci];
                const isNativeSize = trySize === origPageSize;
                const startPage = collected.length === 0 ? 1 : Math.max(1, Math.floor(collected.length / trySize) + 1);
                const estTotalPages = Math.max(startPage, Math.ceil(effectiveTotal / trySize));
                onProgress(
                    collected.length,
                    effectiveTotal,
                    startPage,
                    estTotalPages,
                    `Loading batch (size ${trySize}, p${startPage}/${estTotalPages})…`
                );
                let firstData = null;
                try {
                    firstData = await loadKendoGridPage(ds, grid, startPage, trySize, 25000, isCancelled, { useNativePage: isNativeSize });
                } catch (err) {
                    if (isCancelled() || ci === candidates.length - 1) throw err;
                    onProgress(
                        collected.length,
                        effectiveTotal,
                        startPage,
                        estTotalPages,
                        `Batch size ${trySize} failed — switching to smaller batch…`
                    );
                    continue;
                }
                if (firstData && typeof firstData._total === 'number' && firstData._total > effectiveTotal) {
                    effectiveTotal = firstData._total;
                }
                const firstLen = firstData ? firstData.length : 0;
                const addedFirst = pushBatch(firstData);
                if (firstLen === 0) {
                    if (ci < candidates.length - 1) {
                        onProgress(
                            collected.length,
                            effectiveTotal,
                            startPage,
                            estTotalPages,
                            `Batch size ${trySize} returned empty — switching to smaller batch…`
                        );
                        continue;
                    }
                    break;
                }
                const actualSize = (startPage === 1 && firstLen > 0 && firstLen < trySize && firstLen < effectiveTotal)
                    ? firstLen
                    : trySize;
                let totalPages = Math.max(startPage, Math.ceil(effectiveTotal / Math.max(1, actualSize)));
                onProgress(
                    collected.length,
                    effectiveTotal,
                    startPage,
                    totalPages,
                    `Captured ${collected.length}/${effectiveTotal} properties (batch ${actualSize}, p${startPage}/${totalPages})…`
                );
                if (collected.length >= effectiveTotal) break;
                if (addedFirst === 0 && !isNativeSize && ci < candidates.length - 1) {
                    onProgress(
                        collected.length,
                        effectiveTotal,
                        startPage,
                        totalPages,
                        `Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`
                    );
                    continue;
                }
                let consecutiveZeroAdded = addedFirst > 0 ? 0 : 1;
                for (let p = startPage + 1; p <= totalPages && collected.length < effectiveTotal; p++) {
                    if (isCancelled()) throw new Error('Sync cancelled.');
                    let batch = null;
                    try {
                        batch = await loadKendoGridPage(ds, grid, p, actualSize, 25000, isCancelled, { useNativePage: isNativeSize });
                    } catch (err) {
                        if (isCancelled() || isNativeSize || ci === candidates.length - 1) throw err;
                        onProgress(
                            collected.length,
                            effectiveTotal,
                            p,
                            totalPages,
                            `Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`
                        );
                        break;
                    }
                    if (batch && typeof batch._total === 'number' && batch._total > effectiveTotal) {
                        effectiveTotal = batch._total;
                        totalPages = Math.max(totalPages, Math.ceil(effectiveTotal / Math.max(1, actualSize)));
                    }
                    const added = pushBatch(batch);
                    consecutiveZeroAdded = added > 0 ? 0 : consecutiveZeroAdded + 1;
                    if (!batch || batch.length === 0 || added === 0) {
                        if (!isNativeSize && ci < candidates.length - 1) {
                            onProgress(
                                collected.length,
                                effectiveTotal,
                                p,
                                totalPages,
                                `Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`
                            );
                            break;
                        }
                        if (!batch || batch.length === 0 || consecutiveZeroAdded >= 2) break;
                    }
                    onProgress(
                        collected.length,
                        effectiveTotal,
                        p,
                        totalPages,
                        `Captured ${collected.length}/${effectiveTotal} properties (batch ${actualSize}, p${p}/${totalPages})…`
                    );
                }
            }
            collected.portalTotal = effectiveTotal;
            return collected;
        } finally {
            if (!opts.skipRestorePage) {
                try {
                    ds.query({
                        page: origPage,
                        pageSize: origPageSize,
                        skip: Math.max(0, (origPage - 1) * origPageSize),
                        take: origPageSize
                    });
                } catch (e) {}
            }
        }
    }

    function readKendoFilter(selector) {
        const el = document.querySelector(selector);
        if (!el) return null;
        try {
            const jq = window.jQuery && window.jQuery(el);
            const w = jq && (jq.data('kendoComboBox') || jq.data('kendoDropDownList'));
            if (w) {
                const val = String(typeof w.value === 'function' ? (w.value() ?? '') : '').trim();
                const txt = String(typeof w.text === 'function' ? (w.text() ?? '') : '').replace(/\s+/g, ' ').trim();
                if (!val || val === '0' || /^select/i.test(txt) || /^any$/i.test(txt)) return null;
                return { value: val, text: txt || val };
            }
        } catch (e) { /* fall back to native */ }
        const val = String(el.value ?? '').trim();
        if (!val || val === '0') return null;
        const opt = el.tagName === 'SELECT' && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
        const txt = opt ? String(opt.textContent || '').replace(/\s+/g, ' ').trim() : val;
        if (/^select/i.test(txt) || /^any$/i.test(txt)) return null;
        return { value: val, text: txt || val };
    }

    const UNDELIVERED_RE = /un\s*delivered|not\s*delivered/i;

    function readPortalDeliveryFilter() {
        const del = readKendoFilter('#ddldelivery');
        if (!del) return null;
        return {
            value: del.value,
            text: del.text,
            isUndelivered: UNDELIVERED_RE.test(del.text)
        };
    }

    function applyPortalDeliveryFilter(onlyUndelivered, targetVal, targetText) {
        const el = document.querySelector('#ddldelivery');
        if (!el) return false;
        const wantVal = String(targetVal || '').trim();
        const wantTxt = String(targetText || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const wantAny = Boolean(onlyUndelivered) || Boolean(wantVal) || Boolean(wantTxt);
        try {
            const jq = window.jQuery && window.jQuery(el);
            const w = jq && (jq.data('kendoDropDownList') || jq.data('kendoComboBox'));
            if (w && w.dataSource && typeof w.dataSource.data === 'function') {
                const items = w.dataSource.data();
                const vf = (w.options && w.options.dataValueField) || 'value';
                const tf = (w.options && w.options.dataTextField) || 'text';
                if (!wantAny) {
                    for (let i = 0; i < items.length; i++) {
                        const it = items[i];
                        const iv = String(it[vf] ?? '').trim();
                        const itxt = String(it[tf] ?? '').replace(/\s+/g, ' ').trim();
                        if (!iv || iv === '0' || /^select/i.test(itxt) || /^all$/i.test(itxt)) {
                            w.value(iv);
                            if (typeof w.trigger === 'function') w.trigger('change');
                            return true;
                        }
                    }
                    if (typeof w.select === 'function') {
                        w.select(0);
                        if (typeof w.trigger === 'function') w.trigger('change');
                        return true;
                    }
                } else {
                    for (let i = 0; i < items.length; i++) {
                        const it = items[i];
                        const iv = String(it[vf] ?? '').trim();
                        const itxt = String(it[tf] ?? '').replace(/\s+/g, ' ').trim();
                        if (
                            (onlyUndelivered && UNDELIVERED_RE.test(itxt)) ||
                            (wantVal && iv === wantVal) ||
                            (wantTxt && itxt.toLowerCase() === wantTxt)
                        ) {
                            w.value(iv);
                            if (typeof w.trigger === 'function') w.trigger('change');
                            return true;
                        }
                    }
                }
            }
        } catch (e) { /* fall back to native */ }
        if (el.tagName === 'SELECT' && el.options) {
            if (!wantAny) {
                el.selectedIndex = 0;
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }
            for (let i = 0; i < el.options.length; i++) {
                const opt = el.options[i];
                const ov = String(opt.value ?? '').trim();
                const ot = String(opt.textContent ?? '').replace(/\s+/g, ' ').trim();
                if (
                    (onlyUndelivered && UNDELIVERED_RE.test(ot)) ||
                    (wantVal && ov === wantVal) ||
                    (wantTxt && ot.toLowerCase() === wantTxt)
                ) {
                    el.value = ov;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    return true;
                }
            }
        }
        return false;
    }

    function readPortalFilterScope() {
        const loc = readKendoFilter('#ddllocalityeto');
        const del = readPortalDeliveryFilter();
        const parts = [];
        parts.push(loc ? `Locality: ${loc.text}` : 'All Localities');
        if (del) parts.push(del.isUndelivered ? 'Undelivered' : del.text);
        const out = { summary: parts.join(' · ') };
        if (loc) {
            out.localityValue = loc.value;
            out.localityText = loc.text;
        }
        if (del) {
            out.deliveryValue = del.value;
            out.deliveryText = del.text;
            out.onlyUndelivered = del.isUndelivered;
        }
        return out;
    }

    async function applySingleCascadeFilter(selector, targetVal, targetText) {
        if (!targetVal && !targetText) return false;
        const wantVal = String(targetVal || '').trim();
        const wantTxt = String(targetText || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const started = Date.now();
        while (Date.now() - started < 3500) {
            const el = document.querySelector(selector);
            if (el) {
                try {
                    const jq = window.jQuery && window.jQuery(el);
                    const w = jq && (jq.data('kendoComboBox') || jq.data('kendoDropDownList'));
                    if (w && w.dataSource && typeof w.dataSource.data === 'function') {
                        const items = w.dataSource.data();
                        if (items && items.length > 0 && !el.disabled) {
                            let matchVal = null;
                            const vf = (w.options && w.options.dataValueField) || 'value';
                            const tf = (w.options && w.options.dataTextField) || 'text';
                            for (let i = 0; i < items.length; i++) {
                                const it = items[i];
                                const iv = String(it[vf] ?? '').trim();
                                const itxt = String(it[tf] ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
                                if ((wantVal && iv === wantVal) || (wantTxt && itxt === wantTxt)) {
                                    matchVal = iv;
                                    break;
                                }
                            }
                            if (matchVal !== null) {
                                w.value(matchVal);
                                if (typeof w.trigger === 'function') w.trigger('change');
                                return true;
                            }
                        }
                    }
                } catch (e) { /* retry briefly */ }
            }
            await wait(160);
        }
        return false;
    }

    async function applyCascadeFilterScope(scope) {
        if (!scope || typeof scope !== 'object') return false;
        let ok = false;
        if (scope.localityValue || scope.localityText) {
            const locOk = await applySingleCascadeFilter('#ddllocalityeto', scope.localityValue, scope.localityText);
            if (locOk) {
                ok = true;
                await wait(300);
            }
        }
        if (scope.onlyUndelivered || scope.deliveryValue || scope.deliveryText) {
            const delOk = applyPortalDeliveryFilter(Boolean(scope.onlyUndelivered), scope.deliveryValue, scope.deliveryText);
            if (delOk) ok = true;
        }
        return ok;
    }

    async function resetPortalFiltersAfterAutoSync() {
        try {
            applyPortalDeliveryFilter(false);
            const clearBtn = document.querySelector('#btnClear');
            if (clearBtn && visible(clearBtn) && !clearBtn.disabled) {
                clearBtn.click();
                const started = Date.now();
                while (isPortalBusy() && Date.now() - started < 3000) {
                    await wait(120);
                }
            }
            if (readPortalDeliveryFilter()) {
                applyPortalDeliveryFilter(false);
            }
            log('Portal filters reset to default.');
        } catch (e) { /* ignore reset errors */ }
    }

    async function startPortalAutoSync() {
        if (activeRun) return;
        if (autoSyncBusy) {
            autoSyncCancelled = true;
            if (autoSyncActiveJobId) {
                window.dispatchEvent(new CustomEvent('autobrow:uipt-autosync-cancel', {
                    detail: { jobId: autoSyncActiveJobId }
                }));
            }
            finishAutoSyncUi('Portal sync cancelled.', 'warn');
            return;
        }
        const locCheck = readKendoFilter('#ddllocalityeto');
        if (!locCheck || !locCheck.value) {
            const msg = 'Select a Locality filter first before running Auto Sync Portal.';
            setAutoSyncStatus(msg, 'warn');
            say(msg, 'error');
            log(msg, 'error');
            return;
        }
        autoSyncCancelled = false;
        setAutoSyncUiBusy(true);
        abEmitRunState(true);
        const filterScope = readPortalFilterScope();
        setAutoSyncStatus(`Reading SearchProperty (${filterScope.summary})…`, '');
        try {
            const records = await captureKendoGridAllRecords({
                preferredBatchSize: 250,
                searchIfEmpty: true,
                forceSearch: true,
                skipRestorePage: false,
                isCancelled: () => autoSyncCancelled,
                onProgress: (_got, _tot, _p, _tp, label) => {
                    if (label) setAutoSyncStatus(label, '');
                }
            });
            if (!records.length) throw new Error('No properties found for the current filters.');
            if (records.portalTotal && records.length < records.portalTotal) {
                log(`Partial capture: ${records.length}/${records.portalTotal} properties.`, 'warning');
            }
            setAutoSyncStatus(`Saving ${records.length} properties…`, '');
            const ingestRes = await sendSheetOp('autobrow:uipt-sheet-ingest-properties', {
                fileName: 'PortalAutoSync_SearchProperty.xlsx',
                records,
                filterScope
            });
            sharedSheet = ingestRes.sheet;
            renderSharedSheetUi();
            setPinSource('sheet');
            const jobId = `ab_sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            autoSyncActiveJobId = jobId;
            setAutoSyncStatus(`Saved ${records.length} properties. Opening Issued PT5 in background…`, '');
            await sendSheetOp('autobrow:uipt-autosync-start', {
                jobId,
                stage: 'sync_issued',
                targetMonth: currentYearMonthTag(),
                originUrl: location.href,
                targetUrl: 'http://116.0.52.52:82/PT10/SearchIssuedPT10?ab_autosync=1',
                propertiesCount: records.length,
                filterScope,
                progressText: 'Opening Issued PT5 in background…'
            });
            clearTimeout(autoSyncTimeout);
            autoSyncTimeout = setTimeout(() => {
                if (autoSyncActiveJobId === jobId) {
                    finishAutoSyncUi('Background Issued PT5 sync timed out. You can retry later.', 'err');
                }
            }, 180000);
        } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            finishAutoSyncUi(msg, autoSyncCancelled ? 'warn' : 'err');
            if (!autoSyncCancelled) {
                say(`Auto Sync error: ${msg}`, 'error');
                log(`Auto Sync error: ${msg}`, 'error');
            }
        }
    }

    function getEligibleSheetTaxRows(sheet, onlyPos, includeRetry) {
        if (!sheet || !Array.isArray(sheet.rows)) return [];
        return sheet.rows.filter(r => {
            if (onlyPos && sheet.hasBalanceColumn && !(r.balance !== null && r.balance > 0)) return false;
            if (r.calculateTaxStatus === 'Done') return false;
            if (!includeRetry && r.calculateTaxStatus !== '') return false;
            return true;
        });
    }

    function addStatCell(container, label, value) {
        const div = document.createElement('div');
        div.className = 'sheet-stat';
        const s = document.createElement('span');
        s.textContent = label;
        const b = document.createElement('b');
        b.textContent = String(value);
        div.appendChild(s);
        div.appendChild(b);
        container.appendChild(div);
    }

    function renderSharedSheetUi() {
        const meta = $('sheetMeta');
        const scopeBadge = $('sheetScopeBadge');
        const stats = $('sheetStats');
        const uploadBtn = $('sheetUploadBtn');
        const expXlsx = $('sheetExportXlsx');
        const expCsv = $('sheetExportCsv');
        const rmBtn = $('sheetRemoveBtn');
        const posWrap = $('sheetOnlyPosWrap');
        const retryWrap = $('sheetRetryWrap');

        if (!sharedSheet || !Array.isArray(sharedSheet.rows)) {
            const liveScope = readPortalFilterScope();
            if (scopeBadge) {
                if (!liveScope.localityValue) {
                    scopeBadge.textContent = 'Select a Locality first to Auto Sync';
                    scopeBadge.className = 'sheet-scope warn';
                    scopeBadge.hidden = false;
                } else {
                    scopeBadge.textContent = liveScope.summary;
                    scopeBadge.className = 'sheet-scope';
                    scopeBadge.hidden = false;
                }
            }
            meta.textContent = 'No shared sheet loaded. Upload SearchPropertyRecords.xlsx or CSV.';
            meta.classList.add('empty');
            stats.hidden = true;
            stats.replaceChildren();
            uploadBtn.textContent = 'Upload Sheet';
            expXlsx.hidden = true;
            expCsv.hidden = true;
            rmBtn.hidden = true;
            posWrap.hidden = true;
            retryWrap.hidden = true;
            return;
        }

        if (scopeBadge) {
            const scopeText = sharedSheet.filterScope && sharedSheet.filterScope.summary
                ? sharedSheet.filterScope.summary
                : readPortalFilterScope().summary;
            scopeBadge.textContent = scopeText;
            scopeBadge.className = 'sheet-scope';
            scopeBadge.hidden = false;
        }

        const rows = sharedSheet.rows;
        const onlyPos = $('sheetOnlyPosBal').checked;
        const doneCount = rows.filter(r => r.calculateTaxStatus === 'Done').length;
        const pendingCount = getEligibleSheetTaxRows(sharedSheet, onlyPos, false).length;
        const retryCount = rows.filter(r => r.calculateTaxStatus === 'Skipped' || r.calculateTaxStatus === 'Error').length;

        meta.textContent = `${sharedSheet.fileName} (${rows.length} rows)`;
        meta.classList.remove('empty');
        stats.replaceChildren();
        addStatCell(stats, 'Total', rows.length);
        addStatCell(stats, 'Done', doneCount);
        addStatCell(stats, 'Pending', pendingCount);
        addStatCell(stats, 'Err/Skip', retryCount);
        stats.hidden = false;
        uploadBtn.textContent = 'Replace';
        expXlsx.hidden = false;
        expCsv.hidden = false;
        rmBtn.hidden = false;
        posWrap.hidden = !sharedSheet.hasBalanceColumn;
        retryWrap.hidden = retryCount === 0;
    }

    function setPinSource(next, persistPref) {
        if (phase === 'running') return;
        pinSource = next === 'sheet' ? 'sheet' : 'manual';
        $('pinSrcManual').classList.toggle('active', pinSource === 'manual');
        $('pinSrcSheet').classList.toggle('active', pinSource === 'sheet');
        $('manualPinWrap').hidden = pinSource !== 'manual';
        $('sheetPinWrap').hidden = pinSource !== 'sheet';
        if (persistPref !== false) savePrefs();
    }

    function updateSharedSheetRow(sheetId, rowIndex, pin, status, note) {
        if (sharedSheet && sharedSheet.sheetId === sheetId && Array.isArray(sharedSheet.rows)) {
            sharedSheet.rows.forEach(r => {
                if (r.pin === pin || (r.rowIndex === rowIndex && r.pin === pin)) {
                    r.calculateTaxStatus = status;
                    if (note) r.lastNote = note;
                }
            });
            renderSharedSheetUi();
        }
        try {
            window.dispatchEvent(new CustomEvent('autobrow:uipt-sheet-update-row', {
                detail: {
                    sheetId,
                    rowIndex,
                    pin,
                    field: 'calculateTaxStatus',
                    status,
                    note: note || ''
                }
            }));
        } catch (e) { /* ignore */ }
    }

    function sendSheetOp(eventName, payload) {
        return new Promise((resolve, reject) => {
            const requestId = `tax_${++sheetOpSeq}_${Date.now()}`;
            const timer = setTimeout(() => {
                if (!pendingSheetOps.has(requestId)) return;
                pendingSheetOps.delete(requestId);
                reject(new Error('Extension bridge did not respond (reload page if Autobrow just updated).'));
            }, 35000);
            pendingSheetOps.set(requestId, { resolve, reject, timer });
            window.dispatchEvent(new CustomEvent(eventName, {
                detail: JSON.stringify(Object.assign({ requestId }, payload || {}))
            }));
        });
    }

    window.addEventListener('autobrow:uipt-sheet-state', ev => {
        const next = ev && ev.detail ? ev.detail.sheet : null;
        sharedSheet = next && Array.isArray(next.rows) ? next : null;
        renderSharedSheetUi();
    });

    window.addEventListener('autobrow:uipt-sheet-op-result', ev => {
        const d = ev && ev.detail;
        if (!d || !d.requestId) return;
        const p = pendingSheetOps.get(d.requestId);
        if (!p) return;
        clearTimeout(p.timer);
        pendingSheetOps.delete(d.requestId);
        if (d.ok) p.resolve(d);
        else p.reject(new Error(d.error || 'Sheet operation failed.'));
    });

    window.addEventListener('autobrow:uipt-autosync-state', ev => {
        const job = ev && ev.detail ? ev.detail.job : null;
        if (!job || !autoSyncActiveJobId || job.jobId !== autoSyncActiveJobId) return;
        if (job.stage === 'sync_issued' || job.stage === 'sync_properties') {
            if (job.progressText) setAutoSyncStatus(job.progressText, '');
        } else if (job.stage === 'done') {
            const st = job.stats || {};
            const msg = `Synced ${job.propertiesCount ?? (sharedSheet ? sharedSheet.rows.length : 0)} properties · ${st.matchedIssuedInSheet ?? 0} Issued (${st.targetMonth || currentYearMonthTag()}) · ${st.remainingToIssueCount ?? 0} Bal > 0 left.`;
            finishAutoSyncUi(msg, '');
            setPinSource('sheet');
            say(msg, 'ok');
            log(msg, 'success');
            resetPortalFiltersAfterAutoSync();
        } else if (job.stage === 'error') {
            const msg = job.error || job.progressText || 'Background sync failed.';
            finishAutoSyncUi(msg, 'err');
            say(`Auto Sync error: ${msg}`, 'error');
            log(`Auto Sync error: ${msg}`, 'error');
        } else if (job.stage === 'cancelled') {
            finishAutoSyncUi('Portal sync cancelled.', 'warn');
        }
    });

    function startByPin() {
        const doBalance = $('runBalance').checked;
        if (pinSource === 'sheet') {
            if (!sharedSheet || !Array.isArray(sharedSheet.rows)) {
                say('Upload a SearchPropertyRecords Excel or CSV file first.', 'error');
                return;
            }
            const onlyPos = $('sheetOnlyPosBal').checked;
            const includeRetry = $('sheetRetryErrors').checked;
            const eligibleRows = getEligibleSheetTaxRows(sharedSheet, onlyPos, includeRetry);
            if (!eligibleRows.length) {
                const doneCount = sharedSheet.rows.filter(r => r.calculateTaxStatus === 'Done').length;
                const msg = `All properties in "${sharedSheet.fileName}" matching the filter have already had tax calculated (${doneCount}/${sharedSheet.rows.length}).`;
                say(msg, 'ok');
                log(msg, 'success');
                return;
            }
            sheetQueue = eligibleRows.map(r => ({
                sheetId: sharedSheet.sheetId,
                rowIndex: r.rowIndex,
                pin: r.pin
            }));
            queue = sheetQueue.map(r => r.pin);
            skipped = [];
            V.done = 0;
            V.total = sheetQueue.length;
            refreshStats();
            say('');
            const T = timing();
            log(`STARTED By PIN from sheet "${sharedSheet.fileName}": ${plural(sheetQueue.length, 'pending PIN')} (Tax${doBalance ? ' + Balance' : ''}).`, 'success');
            runByPin(beginRun(), doBalance, T, true);
            return;
        }

        queue = parsePins();
        if (!queue.length) {
            say('Paste at least one PIN to begin.', 'error');
            $('pins').focus();
            return;
        }
        sheetQueue = [];
        skipped = [];
        V.done = 0;
        V.total = queue.length;
        refreshStats();
        syncPinList();
        say('');
        const T = timing();
        log(`STARTED By PIN: ${plural(queue.length, 'PIN')} (Tax${doBalance ? ' + Balance' : ''}).`, 'success');
        runByPin(beginRun(), doBalance, T, false);
    }

    async function runByPin(id, doBalance, T, fromSheet) {
        try {
            await closeMenu(id);
            if (hasNonPinFiltersOrRows()) {
                await clearFiltersOnce(id, T);
            }

            while (fromSheet ? sheetQueue.length : queue.length) {
                chk(id);
                const sheetItem = fromSheet ? sheetQueue[0] : null;
                const pin = fromSheet ? sheetItem.pin : queue[0];
                refreshStats();
                log(`===== ${V.done + skipped.length + 1}/${V.total}: ${pin} =====`);

                const rowObj = await searchPin(id, pin, T);
                if (!rowObj) {
                    log(`PIN ${pin}: row not found. Skipped.`, 'warning');
                    if (fromSheet && sheetItem) {
                        updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Skipped', 'Row not found');
                    }
                    skipped.push(pin);
                } else {
                    try {
                        await openMenuAndClickSubItem(id, pin, 'tax', T);
                        if (doBalance) {
                            await openMenuAndClickSubItem(id, pin, 'balance', T);
                        }
                        if (fromSheet && sheetItem) {
                            updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Done', doBalance ? 'Tax + Balance' : 'Tax only');
                        }
                        V.done++;
                        say(`PIN ${pin}: Tax${doBalance ? ' + Balance' : ''} done.`, 'ok');
                    } catch (err) {
                        if (err instanceof Aborted) throw err;
                        log(`PIN ${pin}: ${err.message} Skipped.`, 'warning');
                        if (fromSheet && sheetItem) {
                            updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Error', String(err.message || err));
                        }
                        skipped.push(pin);
                    }
                }

                if (fromSheet) sheetQueue.shift();
                queue.shift();
                refreshStats();
                if (!fromSheet) syncPinList();
                if ((fromSheet ? sheetQueue.length : queue.length) && T.gap > 0) await pause(id, T.gap, 'Next PIN', 3);
            }

            if (fromSheet && sharedSheet) {
                const doneTotal = sharedSheet.rows.filter(r => r.calculateTaxStatus === 'Done').length;
                const summary = skipped.length === 0
                    ? `Tax calculation finished for "${sharedSheet.fileName}" (${doneTotal}/${sharedSheet.rows.length} Done).`
                    : `${V.done} calculated, ${skipped.length} skipped/error (${doneTotal}/${sharedSheet.rows.length} Done).`;
                endRun('done', summary, skipped.length ? 'warn' : 'ok');
            } else {
                endRun('done', `${V.done} calculated, ${skipped.length} skipped, ${plural(V.total, 'PIN')} total.`, skipped.length ? 'warn' : 'ok');
            }
        } catch (error) {
            const pin = (fromSheet ? sheetQueue[0]?.pin : queue[0]) ? `PIN ${fromSheet ? sheetQueue[0].pin : queue[0]}: ` : '';
            failRun(id, error, pin);
        }
    }

    // =====================================================
    // MODE SWITCHING & EVENTS
    // =====================================================

    const prefs = store.get(KEYS.prefs, {});

    function savePrefs() {
        const out = { mode, pinSource, runBalance: $('runBalance').checked, onlyPosBal: $('sheetOnlyPosBal').checked };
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
        if (phase !== 'idle') setPhase('idle');
        V.title = 'Ready'; V.sub = ''; V.done = 0; V.total = 0; V.stats = ['0', '0', '0'];
        runStart = 0; runEnd = 0;
        say('');
        buildRunLayout();
        refreshBulkNotes(true);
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
        if (open) renderSharedSheetUi();
    }

    const toggleOpen = () => setOpen(!panel.classList.contains('open'));

    $('tabs').addEventListener('click', e => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        if (tab.dataset.mode !== mode) setMode(tab.dataset.mode, false);
        setOpen(true);
    });
    $('tabs').addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setMode(mode === 'bulk' ? 'pin' : 'bulk', true);
    });
    $('startBtn').addEventListener('click', () => {
        if (activeRun) return;
        if (mode === 'bulk') startBulkTax(); else startByPin();
    });
    $('stopBtn').addEventListener('click', stopByUser);
    $('miniStopBtn').addEventListener('click', e => { e.stopPropagation(); stopByUser(); });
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
            activeRun = 0;
            abEmitRunState(false);
            cancelSleep();
        }
        abClosedForUrl = location.href;
        clearInterval(tick);
        host.remove();
    });

    $('pinSrcManual').addEventListener('click', () => setPinSource('manual'));
    $('pinSrcSheet').addEventListener('click', () => setPinSource('sheet'));
    $('sheetAutoSyncBtn').addEventListener('click', startPortalAutoSync);
    $('sheetOnlyPosBal').addEventListener('change', () => { savePrefs(); renderSharedSheetUi(); });
    $('sheetUploadBtn').addEventListener('click', () => {
        if (activeRun) return;
        $('sheetFileInput').value = '';
        $('sheetFileInput').click();
    });
    $('sheetFileInput').addEventListener('change', e => {
        const file = e.target && e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const dataUrl = String(reader.result || '');
                const comma = dataUrl.indexOf(',');
                const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
                say('Parsing uploaded sheet…');
                const res = await sendSheetOp('autobrow:uipt-sheet-upload', {
                    fileName: file.name,
                    base64,
                    isCsv: /\.csv$/i.test(file.name)
                });
                sharedSheet = res.sheet;
                renderSharedSheetUi();
                setPinSource('sheet');
                const msg = `Loaded "${file.name}" (${sharedSheet.rows.length} rows).`;
                say(msg, 'ok');
                log(msg, 'success');
            } catch (err) {
                say(err.message || 'Upload failed.', 'error');
                log(`Sheet upload error: ${err.message || err}`, 'error');
            }
        };
        reader.readAsDataURL(file);
    });
    $('sheetExportXlsx').addEventListener('click', async () => {
        try {
            await sendSheetOp('autobrow:uipt-sheet-export', { format: 'xlsx' });
            say('Exported updated .xlsx sheet.', 'ok');
        } catch (err) { say(err.message || 'Export failed.', 'error'); }
    });
    $('sheetExportCsv').addEventListener('click', async () => {
        try {
            await sendSheetOp('autobrow:uipt-sheet-export', { format: 'csv' });
            say('Exported updated .csv sheet.', 'ok');
        } catch (err) { say(err.message || 'Export failed.', 'error'); }
    });
    $('sheetRemoveBtn').addEventListener('click', async () => {
        if (activeRun) return;
        const btn = $('sheetRemoveBtn');
        if (!sheetRemoveArmed) {
            sheetRemoveArmed = true;
            btn.classList.add('armed');
            btn.textContent = 'Remove?';
            clearTimeout(sheetRemoveTimer);
            sheetRemoveTimer = setTimeout(() => {
                sheetRemoveArmed = false;
                btn.classList.remove('armed');
                btn.textContent = 'Remove';
            }, 3000);
            return;
        }
        clearTimeout(sheetRemoveTimer);
        sheetRemoveArmed = false;
        btn.classList.remove('armed');
        btn.textContent = 'Remove';
        try {
            await sendSheetOp('autobrow:uipt-sheet-remove', {});
            sharedSheet = null;
            renderSharedSheetUi();
            say('Shared sheet removed from browser & Google Drive sync.', 'ok');
        } catch (err) { say(err.message || 'Remove failed.', 'error'); }
    });

    $('pins').addEventListener('input', () => { store.set(KEYS.pins, $('pins').value); updatePinCount(); });
    $('runBalance').addEventListener('change', savePrefs);
    $('clearPins').addEventListener('click', () => {
        if (activeRun) return;
        $('pins').value = ''; store.set(KEYS.pins, ''); updatePinCount(); say('PIN list cleared.');
    });
    $('dedupePins').addEventListener('click', () => {
        if (activeRun) return;
        const seen = new Set();
        const kept = [];
        for (const p of parsePins()) {
            const k = p.toLowerCase();
            if (!seen.has(k)) { seen.add(k); kept.push(p); }
        }
        const removed = parsePins().length - kept.length;
        $('pins').value = kept.join('\n'); store.set(KEYS.pins, $('pins').value); updatePinCount();
        say(`Removed ${plural(removed, 'duplicate PIN')}.`, 'ok');
    });
    $('resetPage').addEventListener('click', () => {
        if (activeRun) return;
        store.clearPage(); refreshBulkNotes(true); say('Progress reset. Next run starts at page 1.', 'ok');
    });

    function copyText(text, okMsg, failMsg) {
        const done = () => say(okMsg, 'ok');
        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); done(); } catch (e) { say(failMsg, 'error'); }
            area.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
        else fallback();
    }

    $('copySkipped').addEventListener('click', () => copyText(skipped.join('\n'), `Copied ${plural(skipped.length, 'skipped PIN')}.`, 'Couldn’t copy skipped PINs.'));
    $('clearLog').addEventListener('click', () => { $('log').replaceChildren(); });
    $('copyLog').addEventListener('click', () => copyText([...$('log').children].map(x => x.textContent).join('\n'), 'Log copied.', 'Couldn’t copy the log.'));

    Object.keys(FIELDS).forEach(id => {
        $(id).addEventListener('input', () => {
            savePrefs();
            if (mode === 'bulk') refreshBulkNotes(false);
        });
    });
    $('bStart').addEventListener('input', () => refreshBulkNotes(false));

    // =====================================================
    // INIT
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        const saved = prefs[id];
        $(id).value = saved !== undefined && saved !== '' ? saved : FIELDS[id];
    });
    $('runBalance').checked = prefs.runBalance !== false;
    $('sheetOnlyPosBal').checked = Boolean(prefs.onlyPosBal);
    $('pins').value = store.get(KEYS.pins, '');
    setPinSource(prefs.pinSource === 'sheet' ? 'sheet' : 'manual', false);
    renderSharedSheetUi();
    window.dispatchEvent(new CustomEvent('autobrow:uipt-sheet-request'));

    setPhase('idle');
    setMode(prefs.mode === 'pin' ? 'pin' : 'bulk', false);
    setOpen(false);
    log('Calculate Tax & Balance automation ready.', 'success');

})();
