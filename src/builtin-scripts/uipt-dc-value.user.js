// ==UserScript==
// @name         UIPT: DC Value Section#1 Auto-Fill
// @namespace    autobrow
// @version      2.3.0
// @author       Autobrow
// @description  Fills Property Revenue Information, Section#1 (Tehsil, Revenue Circle, Property Area, Square, Qila) on the DC Value page, clicks Submit after a short countdown, confirms the YES dialog, clicks OK on the success dialog, then (after the page refreshes) goes back 5 seconds later. Auto mode fills on every page load; Manual mode fills only on click (Residential / Commercial). Qila is required in both modes. Property Area gets an extra wait before it is picked, and after filling, both the dropdowns AND the rates table (road type) are re-verified; if the page changes them, the script goes back, re-inserts and checks again. Stop needs a second click to confirm. Live countdown, activity log.
// @match        http://116.0.52.52:82/DCValue/ViewDCPropertyValueNew*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const VERSION = '2.2.0';
    if (window.top !== window.self) return;
    if (!document.body) return;

    // Two copies of this script (old + new) would fight over the same page, and the old one can win silently.
    // Whichever copy loses says so on screen instead of exiting quietly.
    const already = document.getElementById('dcv-root');
    if (already) {
        const other = already.dataset.version || 'an older version';
        console.warn(`[DCV] v${VERSION} did not start: another DC Value script (${other}) is already running on this page.`);
        const note = document.createElement('div');
        note.textContent = `DC Value v${VERSION} did NOT start: another DC Value script (v${other.replace(/^v/, '')}) is already running. Open Autobrow Scripts and disable or delete the duplicate. (click to dismiss)`;
        note.style.cssText = 'position:fixed;left:20px;bottom:20px;width:272px;max-width:calc(100vw - 24px);padding:10px 12px;background:#fde7e4;color:#b42318;border:1px solid #b42318;border-radius:12px;font:12px/1.4 system-ui,Segoe UI,Arial,sans-serif;z-index:2147483647;cursor:pointer;box-shadow:0 8px 24px rgba(16,24,40,.25)';
        note.addEventListener('click', () => note.remove());
        document.body.appendChild(note);
        return;
    }

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = { prefs: 'SF_DCV_PREFS_V1', back: 'SF_DCV_BACK_V1' };

    // ======================= CONFIG: the source of truth =======================
    // Edit values here. The panel always shows these unless you type a different value into the panel yourself
    // (then the field turns amber). If you change a value here later, it replaces the saved one automatically.
    //   Residential: Mitroo,Main Road   | Square 63 | Qila 18
    //   Commercial : Mitroo,On Road     | Square 63 | Qila 24
    const FIELDS = {
        fTehsil: 'Mailsi',
        fCircle: 'Mitroo',
        fAreaRes: 'Mitroo,Main Road',
        fSquareRes: '63',
        fAreaCom: 'Mitroo,On Road',   // adjust to the exact option text on the page
        fSquareCom: '63',
        fQilaCom: '24',               // required (commercial)
        fQilaRes: '18',               // required (residential)
        fKhasra: '',                  // optional
        tDelay: 2500,   // Auto mode: countdown before filling, so saved records can load first
        tWait: 25000,   // per-step timeout for options / refreshed lists
        tSettle: 900,   // quiet time after a list refresh before the next pick
        tGap: 600,      // pause after each pick / before each dialog click
        tSubmit: 5000,  // countdown after a clean fill before Submit is clicked
        tDialog: 30000, // how long to wait for each dialog (YES confirmation, success OK) after Submit
        tBack: 5000,    // after the post-OK refresh: wait this long, then browser Back
        tStable: 1000,  // before picking in a list: it must be loaded, idle and quiet for this long
        tHold: 2000,    // after a pick: keep re-reading the field this long to catch the page changing it back
        tAreaWait: 3000, // extra wait before Property Area is picked (grows with every retry: x2, x3 ...)
        nRetry: 3       // how many times to re-insert a field (and how many times to come back to it) before giving up
    };
    const LOG_LIMIT = 200;
    const STOP_CONFIRM_MS = 3000;   // how long the Stop button stays armed after the first click
    const BACK_FLAG_MAX_AGE = 45000;  // a "go back after refresh" flag older than this is ignored
    const BACK_FLAG_CLEAR_MS = 20000; // if the page is still alive this long after OK, the refresh never came: drop the flag
    const KIND_LABEL = { residential: 'Residential', commercial: 'Commercial' };
    const SUBMIT_CHIP = 4;          // index of the "Submit" chip in STEPS

    // Rates-table check. The table under Property Area has a hidden "Location" column. After a fill, every row's
    // Location must equal the road type chosen in Property Area (the text after the last comma:
    // "Mitroo,Main Road" -> "Main Road"). If the table shows something else (e.g. "Off Road"), the fill is not accepted.
    // Set `on` to false to switch this check off.
    const GRID = { on: true, id: 'myGrid', field: 'Location' };

    // alertify dialogs the script is allowed to click through (matched on header text, and body where given)
    const DIALOGS = {
        confirm: { label: 'Confirmation', header: /confirmation/i, body: /dc property rates/i },
        success: { label: 'Success', header: /request.*succe/i, body: null }
    };

    // Kendo ComboBoxes on the page. "watch" = dropdowns the page reloads after this one changes.
    // cfg keys (fArea / fSquare) are resolved per kind in readConfig().
    // slowStart = wait T.areaWait (x try number) before picking, so late page loads can't overwrite the pick.
    const SPECS = {
        tehsil: { id: 'ddlTehsil', label: 'Tehsil', cfg: 'fTehsil', handler: 'onTehsilValueChanged', watch: ['ddlRevenueCircle'], chip: 0, soft: false, fuzzy: true },
        circle: { id: 'ddlRevenueCircle', label: 'Revenue Circle', cfg: 'fCircle', handler: 'onRevenueCicleByTehsilChanged', watch: ['ddlDcValue'], chip: 1, soft: false, fuzzy: true },
        area: { id: 'ddlDcValue', label: 'Property Area', cfg: 'fArea', handler: 'onDCValueChanged', watch: ['ddlSquare2', 'ddlQila2', 'ddlKhasra2'], chip: 2, soft: true, slowStart: true },
        square: { id: 'ddlSquare2', label: 'Square', cfg: 'fSquare', handler: 'onDCSquareChanged2', watch: ['ddlQila2', 'ddlKhasra2'], chip: 3, soft: true },
        qila: { id: 'ddlQila2', label: 'Qila', cfg: 'fQila', handler: 'onDCQilaChanged2', watch: ['ddlKhasra2'], chip: 3, soft: true },
        khasra: { id: 'ddlKhasra2', label: 'Khasra', cfg: 'fKhasra', handler: 'onDCKhasraChanged2', watch: [], chip: 3, soft: true }
    };
    const MAIN = [SPECS.tehsil, SPECS.circle, SPECS.area];
    const ADV = [SPECS.square, SPECS.qila, SPECS.khasra];

    const STEPS = ['Tehsil', 'Circle', 'Area', 'Filters', 'Submit'];
    const STAT_LABELS = ['Filled', 'Left', 'Total'];

    const DESCRIPTIONS = {
        auto: 'Fills Section#1 (Area, Square, Qila) by itself every time this page loads, using the kind chosen below. Pages that already have values are left alone. After Submit it confirms the dialogs and goes back once the page refreshes.',
        manual: 'Never fills by itself. Press Fill residential or Fill commercial to fill Section#1 (including Qila).'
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
        remove(key) {
            try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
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

        button, input, select, summary { font: inherit; color: inherit; }
        button { cursor: pointer; }
        button:disabled, input:disabled, select:disabled { cursor: not-allowed; opacity: .55; }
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
        .panel[data-phase="done"][data-warn="1"] .pill { background: var(--amber-wash); color: var(--amber); }
        .panel[data-phase="done"][data-warn="1"] .pill i { background: var(--amber); }
        .panel[data-phase="stopped"] .pill,
        .panel[data-phase="skipped"] .pill { background: var(--amber-wash); color: var(--amber); }
        .panel[data-phase="stopped"] .pill i,
        .panel[data-phase="skipped"] .pill i { background: var(--amber); }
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

        /* ---------- always-visible quick actions ---------- */
        .quick { display: flex; gap: 6px; margin-top: 8px; }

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
            max-height: var(--ab-body-max, calc(100vh - 200px)); overflow-y: auto;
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
        .panel[data-mode="manual"] .thumb { transform: translateX(100%); }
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

        .stack { display: grid; gap: 8px; }
        .field label { display: block; margin-bottom: 5px; font-size: 12px; font-weight: 600; color: var(--ink); }
        input[type="text"], input[type="number"], select {
            width: 100%; height: 30px; border: 1px solid #d3dae5; border-radius: 8px;
            background: #fff; padding: 0 10px; color: var(--ink);
        }
        input[type="number"] { font-variant-numeric: tabular-nums; }
        input[type="text"].edited, input[type="number"].edited { border-color: #e0a84a; background: var(--amber-wash); }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

        .check { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 12px; font-weight: 600; color: var(--ink); cursor: pointer; }
        .check input { width: 15px; height: 15px; margin: 0; accent-color: var(--teal); }

        .row-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 10px; }
        .hint { font-size: 11.5px; color: var(--mute); }
        .link {
            border: 0; background: none; padding: 2px 0; color: var(--ink-2);
            font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
        }
        .link:hover { color: var(--ink); }

        details.sec { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
        details.sec summary { cursor: pointer; font-weight: 600; font-size: 12px; color: var(--ink-2); list-style: none; display: flex; align-items: center; gap: 6px; }
        details.sec summary::-webkit-details-marker { display: none; }
        details.sec summary::before { content: "▸"; font-size: 10px; transition: transform .15s; }
        details.sec[open] summary::before { transform: rotate(90deg); }
        details.sec .stack, details.sec .grid2 { margin-top: 10px; }
        details.sec .unit { color: var(--mute); font-weight: 400; }

        .group-title { margin: 12px 0 8px; font-size: 11px; font-weight: 700; letter-spacing: .4px; text-transform: uppercase; color: var(--mute); }
        .panel[data-mode="manual"] .k-autoonly { display: none; }

        /* ---------- run view ---------- */
        .run { margin-bottom: 4px; }
        .panel[data-phase="idle"] .run { display: none; }
        .panel[data-phase="running"].show-settings .run,
        .panel[data-phase="done"] .run,
        .panel[data-phase="stopped"] .run,
        .panel[data-phase="skipped"] .run,
        .panel[data-phase="error"] .run { margin-bottom: 14px; }

        .run-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
        .run-title { font-size: 14.5px; font-weight: 650; letter-spacing: -.2px; overflow-wrap: anywhere; }
        .run-sub { color: var(--ink-2); font-size: 12px; margin-top: 1px; }
        .clock {
            font-family: var(--mono); font-size: 21px; font-weight: 600;
            letter-spacing: -.5px; font-variant-numeric: tabular-nums; color: var(--ink); line-height: 1;
        }
        .panel:not([data-phase="running"]) .clock { display: none; }

        .steps { list-style: none; margin: 10px 0 0; padding: 0; display: flex; gap: 4px; }
        .step {
            position: relative; flex: 1; min-width: 0; height: 28px; border-radius: 8px; overflow: hidden;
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

        /* ---------- buttons ---------- */
        .btn {
            flex: 1; height: 36px; border: 0; border-radius: 9px; padding: 0 8px;
            font-weight: 650; font-size: 12px; align-items: center; justify-content: center;
            display: inline-flex; white-space: nowrap; transition: filter .15s, background .15s;
        }
        .btn:hover:not(:disabled) { filter: brightness(1.07); }
        .btn.primary { background: var(--teal); color: #fff; }
        .btn.dark { background: var(--ink); color: #fff; }
        .btn.danger { background: var(--red); color: #fff; }
        .btn.ghost { background: var(--wash); color: var(--ink); }

        /* Stop: first click arms it (darker, new label), second click confirms */
        .btn.stop.armed { background: #7a1a12; box-shadow: 0 0 0 2px var(--red-wash), 0 0 0 4px var(--red); }

        /* which quick buttons show */
        .btn.stop { display: none; }
        .panel[data-mode="auto"] .btn.k-manual { display: none; }
        .panel[data-mode="manual"] .btn.k-auto { display: none; }
        .panel[data-phase="running"] .btn.start { display: none; }
        .panel[data-phase="running"] .btn.stop { display: inline-flex; }

        .actions { display: none; gap: 6px; margin-top: 12px; }
        .panel[data-phase="running"] .actions { display: flex; }

        .msg { margin: 8px 0 0; padding: 6px 9px; border-radius: 8px; background: var(--wash); color: var(--ink-2); font-size: 11.5px; overflow-wrap: anywhere; }
        .msg:empty { display: none; }
        .msg.ok { background: var(--teal-wash); color: #075c4c; }
        .msg.warn { background: var(--amber-wash); color: var(--amber); }
        .msg.error { background: var(--red-wash); color: var(--red); }

        @media (prefers-reduced-motion: reduce) {
            *, *::before, *::after { animation: none !important; transition: none !important; }
        }

        /* ---------- activity log ---------- */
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
<div class="panel" id="panel" data-phase="idle" data-mode="auto" data-warn="0">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>DC Value Fill</strong>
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
            <div class="tabs" role="tablist" aria-label="Fill mode" id="tabs">
                <span class="thumb"></span>
                <button class="tab" role="tab" id="tab-auto" data-mode="auto" aria-selected="true" type="button">Auto</button>
                <button class="tab" role="tab" id="tab-manual" data-mode="manual" aria-selected="false" type="button">Manual</button>
            </div>
            <div class="quick">
                <button class="btn primary start k-auto" id="fillAuto" type="button">Fill now</button>
                <button class="btn primary start k-manual" id="fillRes" type="button">Fill residential</button>
                <button class="btn dark start k-manual" id="fillCom" type="button">Fill commercial</button>
                <button class="btn danger stop" id="stopBtn" type="button" title="Click twice to stop">Stop</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body" id="body">

            <p class="hint" id="verLine" style="margin:0 0 6px"></p>
            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">

                <div class="stack">
                    <div class="field k-autoonly">
                        <label for="autoKind">Auto mode fills</label>
                        <select id="autoKind">
                            <option value="residential">Residential</option>
                            <option value="commercial">Commercial</option>
                        </select>
                    </div>
                    <div class="field"><label for="fTehsil">Tehsil</label><input id="fTehsil" type="text" spellcheck="false" autocomplete="off"></div>
                    <div class="field"><label for="fCircle">Revenue Circle</label><input id="fCircle" type="text" spellcheck="false" autocomplete="off"></div>
                </div>

                <div class="group-title">Residential</div>
                <div class="stack">
                    <div class="field"><label for="fAreaRes">Property Area</label><input id="fAreaRes" type="text" spellcheck="false" autocomplete="off"></div>
                    <div class="field"><label for="fSquareRes">Square <span class="hint">(optional)</span></label><input id="fSquareRes" type="text" spellcheck="false" autocomplete="off"></div>
                    <div class="field"><label for="fQilaRes">Qila no. <span class="hint">(required)</span></label><input id="fQilaRes" type="text" spellcheck="false" autocomplete="off"></div>
                </div>

                <div class="group-title">Commercial</div>
                <div class="stack">
                    <div class="field"><label for="fAreaCom">Property Area</label><input id="fAreaCom" type="text" spellcheck="false" autocomplete="off"></div>
                    <div class="field"><label for="fSquareCom">Square <span class="hint">(optional)</span></label><input id="fSquareCom" type="text" spellcheck="false" autocomplete="off"></div>
                    <div class="field"><label for="fQilaCom">Qila no. <span class="hint">(required)</span></label><input id="fQilaCom" type="text" spellcheck="false" autocomplete="off"></div>
                </div>

                <details class="sec">
                    <summary>Khasra <span class="unit">(optional, both kinds)</span></summary>
                    <div class="stack">
                        <div class="field"><label for="fKhasra">Khasra</label><input id="fKhasra" type="text" spellcheck="false" autocomplete="off"></div>
                    </div>
                    <p class="hint" style="margin:8px 0 0">Leave empty to skip. If the page offers options, you’ll be reminded to pick one.</p>
                </details>

                <label class="check" for="autoSubmit">
                    <input id="autoSubmit" type="checkbox">
                    Auto-submit after fill
                </label>
                <p class="hint" style="margin:4px 0 0">After a clean fill: clicks Submit, clicks YES on the confirmation, clicks OK on the success dialog, then goes back once the page has refreshed.</p>

                <details class="sec">
                    <summary>Timing &amp; re-checks <span class="unit">(ms, except tries)</span></summary>
                    <div class="grid2">
                        <div class="field"><label for="tDelay">Auto-start delay</label><input id="tDelay" type="number" min="0" step="500"></div>
                        <div class="field"><label for="tWait">List timeout</label><input id="tWait" type="number" min="0" step="1000"></div>
                        <div class="field"><label for="tSettle">Settle time</label><input id="tSettle" type="number" min="0" step="100"></div>
                        <div class="field"><label for="tGap">After each pick</label><input id="tGap" type="number" min="0" step="100"></div>
                        <div class="field"><label for="tSubmit">Submit delay</label><input id="tSubmit" type="number" min="0" step="500"></div>
                        <div class="field"><label for="tDialog">Dialog timeout</label><input id="tDialog" type="number" min="0" step="1000"></div>
                        <div class="field"><label for="tBack">Back delay</label><input id="tBack" type="number" min="0" step="500"></div>
                        <div class="field"><label for="tStable">Wait before pick</label><input id="tStable" type="number" min="0" step="250"></div>
                        <div class="field"><label for="tAreaWait">Wait before Area</label><input id="tAreaWait" type="number" min="0" step="500"></div>
                        <div class="field"><label for="tHold">Re-check window</label><input id="tHold" type="number" min="0" step="500"></div>
                        <div class="field"><label for="nRetry">Re-check tries <span class="hint">(count)</span></label><input id="nRetry" type="number" min="1" max="10" step="1"></div>
                    </div>
                </details>

                <div class="row-between">
                    <span class="hint">Saved here. Amber = differs from script.</span>
                    <button class="link" id="resetDefaults" type="button">Reset defaults</button>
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
                </div>
            </div>

            <div class="actions">
                <button class="btn ghost" id="toggleBtn" type="button" aria-expanded="false">Settings</button>
            </div>

            <p class="msg" id="msg" role="status" aria-live="polite"></p>

            <details class="sec" id="logBox">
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
    host.id = 'dcv-root';
    host.dataset.version = VERSION;
    document.body.appendChild(host);

    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS (v1.8.3)
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-uipt-dc-value';
    const AB_POS_KEY = 'AB_POS_UIPT_DC';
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
    const AB_ROUTE_RE = /^\/DCValue\/ViewDCPropertyValueNew/i;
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

    let mode = 'auto';
    let phase = 'idle'; // idle | running | done | stopped | skipped | error

    let runSeq = 0;
    let activeRun = 0;   // id of the live run, 0 when nothing runs
    let sleeper = null;  // { timer, resolve }
    let tick = null;

    let runStart = 0;
    let runEnd = 0;
    let step = { idx: -1, start: 0, deadline: 0 };

    let stopArmed = false;   // Stop button: first click arms, second click confirms
    let stopTimer = null;

    // doneIdx: chips before this index show ✓ once the run is "done" (99 = all, incl. Submit)
    const V = { title: 'Ready', sub: '', done: 0, total: 0, stats: ['0', '0', '0'], warn: false, doneIdx: 99 };

    class Aborted extends Error {}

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
        const raw = $(id).value;
        const v = Number(raw);
        return raw !== '' && Number.isFinite(v) && v >= 0 ? v : FIELDS[id];
    }

    const secs = ms => Math.round(ms / 1000);
    const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    function chk(id) {
        if (activeRun !== id) throw new Aborted('stopped');
    }

    // lower-case, collapse spaces, ignore spaces around commas
    const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').trim();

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
        panel.dataset.warn = V.warn ? '1' : '0';

        const activeIdx = running ? step.idx : (phase === 'done' ? V.doneIdx : -1);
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

        const pct = V.total > 0 ? Math.min(100, (V.done / V.total) * 100) : 0;
        $('bar').style.width = pct + '%';
        $('miniBar').style.width = pct + '%';
        $('barWrap').setAttribute('aria-valuenow', String(Math.round(pct)));
        [...$('stats').children].forEach((cell, i) => {
            cell.firstElementChild.textContent = V.stats[i] != null ? V.stats[i] : '0';
        });

        const pill = {
            idle: 'Idle',
            running: V.total ? `${V.done}/${V.total} · ${fmt(remaining)}` : (remaining ? fmt(remaining) : 'Running'),
            done: V.warn ? 'Done · check' : 'Done',
            stopped: 'Stopped',
            skipped: 'Skipped',
            error: 'Needs attention'
        };
        $('pillText').textContent = pill[phase];
    }

    function buildRunLayout() {
        const steps = $('steps');
        steps.replaceChildren();
        STEPS.forEach(label => {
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
        STAT_LABELS.forEach(label => {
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

    function refreshStats() {
        V.stats = [String(V.done), String(Math.max(0, V.total - V.done)), String(V.total)];
    }

    function setPhase(next) {
        disarmStop();
        phase = next;
        panel.dataset.phase = next;
        $('tabs').querySelectorAll('.tab').forEach(t => { t.disabled = next === 'running'; });
        $('setup').disabled = next === 'running';
        if (next !== 'running') {
            panel.classList.remove('show-settings');
            $('toggleBtn').setAttribute('aria-expanded', 'false');
            $('toggleBtn').textContent = 'Settings';
        }
    }

    // =====================================================
    // STOP BUTTON (two-step: arm, then confirm)
    // =====================================================

    function disarmStop() {
        clearTimeout(stopTimer);
        stopTimer = null;
        stopArmed = false;
        const btn = $('stopBtn');
        btn.classList.remove('armed');
        btn.textContent = 'Stop';
        btn.title = 'Click twice to stop';
    }

    function armStop() {
        stopArmed = true;
        const btn = $('stopBtn');
        btn.classList.add('armed');
        btn.textContent = 'Click again to stop';
        btn.title = 'Click again to confirm';
        clearTimeout(stopTimer);
        stopTimer = setTimeout(disarmStop, STOP_CONFIRM_MS);
    }

    function onStopClick() {
        if (!activeRun) return;
        if (!stopArmed) {
            armStop();
            return;
        }
        disarmStop();
        stopByUser();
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

    // Never expands the panel: the pill shows the outcome, the user opens the panel when they want details.
    function endRun(nextPhase, message, kind, title) {
        activeRun = 0;
        abEmitRunState(false);
        cancelSleep();
        clearInterval(tick);
        tick = null;
        runEnd = Date.now();
        step.deadline = 0;
        V.warn = kind === 'warn';
        setPhase(nextPhase);
        V.title = title || ({ done: 'Finished', stopped: 'Stopped', skipped: 'Skipped', error: 'Couldn’t continue' }[nextPhase] || 'Ready');
        V.sub = '';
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

    // fixed pause with countdown; throws Aborted if the run was stopped
    async function pause(id, ms, label, idx) {
        await sleep(ms, label, idx);
        chk(id);
    }

    // polls until poll() returns a truthy value or the timeout passes (countdown shows the timeout)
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

    function failRun(id, error) {
        if (error instanceof Aborted || activeRun !== id) return;
        console.error('[DCV]', error);
        endRun('error', error.message, 'error');
    }

    function stopByUser() {
        if (!activeRun) return;
        endRun('stopped', `Stopped. ${V.done} of ${plural(V.total, 'field')} filled.`, 'warn');
    }

    // =====================================================
    // PAGE HELPERS (Kendo ComboBoxes)
    // =====================================================

    function getCombo(id) {
        try {
            return window.jQuery ? window.jQuery('#' + id).data('kendoComboBox') || null : null;
        } catch (e) { return null; }
    }

    // true when the page has no ajax request or loading overlay in flight (Kendo + lightbox_me #wrap)
    function ajaxIdle() {
        try {
            if (window.jQuery && window.jQuery.active > 0) return false;
            const wrap = document.getElementById('wrap');
            if (wrap && wrap.getClientRects().length > 0 && getComputedStyle(wrap).display !== 'none' && getComputedStyle(wrap).visibility !== 'hidden') {
                return false;
            }
            const masks = document.querySelectorAll('.k-loading-mask, .k-loading-image');
            for (let i = 0; i < masks.length; i++) {
                if (masks[i].getClientRects().length > 0 && getComputedStyle(masks[i]).display !== 'none' && getComputedStyle(masks[i]).visibility !== 'hidden') {
                    return false;
                }
            }
            return true;
        } catch (e) { return true; }
    }

    // Records dropdown reloads (the page re-reads child lists after every change).
    function watchSource(combo) {
        if (!combo || !combo.dataSource) return null;
        const ds = combo.dataSource;
        const w = { changes: 0, pending: 0, last: Date.now() };
        const onChange = () => { w.changes++; w.last = Date.now(); };
        const onStart = () => { w.pending++; w.last = Date.now(); };
        const onEnd = () => { w.pending = Math.max(0, w.pending - 1); w.last = Date.now(); };
        ds.bind('change', onChange);
        ds.bind('requestStart', onStart);
        ds.bind('requestEnd', onEnd);
        w.stop = () => {
            ds.unbind('change', onChange);
            ds.unbind('requestStart', onStart);
            ds.unbind('requestEnd', onEnd);
        };
        return w;
    }

    function findOption(combo, wanted, label, fuzzy) {
        const textField = combo.options.dataTextField;
        const view = combo.dataSource.view();
        const target = norm(wanted);

        const rows = [];
        for (let i = 0; i < view.length; i++) {
            rows.push({ index: i, item: view[i], text: String(view[i][textField] == null ? '' : view[i][textField]) });
        }

        const exact = rows.filter(r => norm(r.text) === target);
        if (exact.length) {
            if (exact.length > 1) log(`${label}: ${exact.length} options match “${wanted}”; using the first.`, 'warning');
            return exact[0];
        }

        // Partial matching is only allowed for names (Tehsil, Circle). Area, Square, Qila and Khasra must match
        // exactly, otherwise "18" could silently pick "118", or one road/kind could pick another.
        if (fuzzy) {
            const partial = rows.filter(r => norm(r.text).includes(target));
            if (partial.length === 1) {
                log(`${label}: no exact match; using “${partial[0].text}”.`, 'warning');
                return partial[0];
            }
        }

        const sample = rows.slice(0, 12).map(r => r.text).join(' | ');
        throw new Error(`Couldn’t find “${wanted}” in ${label}${fuzzy ? '' : ' (exact match required)'}. Options: ${sample || 'none'}${rows.length > 12 ? ' …' : ''}`);
    }

    const sameText = (a, b) => norm(a) === norm(b);

    // The page really holds the chosen option: the value, the visible text AND the selected data item all match.
    function isChosen(combo, hit, wantedVal) {
        try {
            if (String(combo.value()) !== wantedVal || !sameText(combo.text(), hit.text)) return false;
            const item = combo.dataItem();
            if (!item) return true;
            const field = combo.options.dataTextField;
            return sameText(item[field], hit.text);
        } catch (e) { return false; }
    }

    // Picks the exact data item (by identity, not just by value: several rows can share a value and
    // combo.value() would then jump to the first one) and only reports success when the page confirms it.
    function applyChoice(combo, hit) {
        const wantedVal = String(hit.item[combo.options.dataValueField]);
        const attempts = [
            () => combo.select(item => item === hit.item || (!!item && !!hit.item && !!item.uid && item.uid === hit.item.uid)),
            () => combo.select(hit.index),
            () => combo.value(wantedVal),
            () => combo.text(hit.text)
        ];
        for (const attempt of attempts) {
            try { attempt(); } catch (e) { /* try the next way */ }
            if (isChosen(combo, hit, wantedVal)) return true;
        }
        return false;
    }

    // Index of the first filled dropdown that no longer shows its pick, or -1 when all still match.
    function firstMismatch(picks) {
        for (let i = 0; i < picks.length; i++) {
            const combo = getCombo(picks[i].spec.id);
            const shown = combo ? String(combo.text() || '') : '';
            if (!combo || !sameText(shown, picks[i].hit.text)) return i;
        }
        return -1;
    }

    function shownNow(pick) {
        const combo = getCombo(pick.spec.id);
        return combo ? String(combo.text() || '') : '';
    }

    // Message for the first dropdown that no longer shows its pick (null when all match).
    function verifyPicks(picks) {
        const i = firstMismatch(picks);
        if (i < 0) return null;
        return `${picks[i].spec.label} shows “${shownNow(picks[i]) || 'nothing'}” instead of “${picks[i].hit.text}”.`;
    }

    function fireChange(combo) {
        if (typeof combo.trigger === 'function') combo.trigger('change');
    }

    // =====================================================
    // RATES TABLE (the grid under Property Area)
    // =====================================================

    // "Mitroo,Main Road" -> "Main Road". Empty when the area name has no road type to compare.
    function expectedLocation(areaText) {
        const s = String(areaText || '');
        const i = s.lastIndexOf(',');
        return i < 0 ? '' : s.slice(i + 1).trim();
    }

    // Reads the grid: how many rows, what its hidden Location column says, and a signature that changes on every reload.
    function readGrid() {
        const out = { rows: 0, col: -1, locations: [], sig: '' };
        const grid = document.getElementById(GRID.id);
        if (!grid) return out;
        const heads = [...grid.querySelectorAll('.k-grid-header th')];
        out.col = heads.findIndex(h => h.getAttribute('data-field') === GRID.field);
        const trs = [...grid.querySelectorAll('tbody tr')];
        out.rows = trs.length;
        if (out.col >= 0) {
            out.locations = trs.map(tr => (tr.children[out.col] ? tr.children[out.col].textContent.trim() : ''));
        }
        const first = trs.length ? (trs[0].getAttribute('data-uid') || '') : '';
        const last = trs.length ? (trs[trs.length - 1].getAttribute('data-uid') || '') : '';
        out.sig = `${trs.length}|${out.locations.join(',')}|${first}|${last}`;
        return out;
    }

    // Message when the table does not match the chosen Property Area (null when it matches or can't be judged).
    function gridProblem(areaText) {
        if (!GRID.on) return null;
        const want = expectedLocation(areaText);
        if (!want) return null;
        const g = readGrid();
        if (g.col < 0 || !g.rows) return null;   // column or rows missing: nothing to compare yet
        const wrong = g.locations.filter(l => l && !sameText(l, want));
        if (!wrong.length) return null;
        const seen = [...new Set(wrong)].join(', ');
        return `the rates table shows “${seen}” instead of “${want}”`;
    }

    // Waits until the table has stopped changing (no ajax in flight, same content for T.stable ms).
    async function waitGridQuiet(id, T, label, idx) {
        let last = readGrid().sig;
        let since = Date.now();
        const ok = await waitFor(id, T.wait, label, idx, () => {
            const sig = readGrid().sig;
            const now = Date.now();
            if (sig !== last) { last = sig; since = now; }
            return ajaxIdle() && now - since >= T.stable;
        }, 150);
        if (!ok) log(`Rates table: still changing after ${secs(T.wait)} seconds; continuing carefully.`, 'warning');
    }

    // Waits until a list has data, has no request in flight and has been quiet for T.stable ms,
    // so a late reload can't overwrite what is picked next. A timeout only logs: the re-checks catch any fallout.
    async function waitQuiet(id, combo, T, label, idx) {
        const w = watchSource(combo);
        if (!w) return;
        try {
            const ready = await waitFor(id, T.wait, label, idx, () => {
                const quiet = Date.now() - w.last;
                return combo.dataSource.data().length > 0
                    && quiet >= T.stable
                    && (w.pending === 0 || quiet >= T.stable * 3)
                    && (ajaxIdle() || quiet >= T.stable * 3);
            }, 150);
            if (!ready) log(`${label}: still changing after ${secs(T.wait)} seconds; continuing carefully.`, 'warning');
        } finally {
            w.stop();
        }
    }

    // After a pick, keeps re-reading the field for T.hold ms. Returns {ok:true} if it never changed,
    // or {ok:false, after, shown} the moment the page puts something else in it.
    async function holdVerify(id, combo, hit, T, label, idx) {
        const wantedVal = String(hit.item[combo.options.dataValueField]);
        const began = Date.now();
        const until = began + T.hold;
        step = { idx: idx, start: began, deadline: until };
        V.sub = `Re-checking ${label}`;
        paint();
        for (;;) {
            chk(id);
            if (!isChosen(combo, hit, wantedVal)) {
                return { ok: false, after: Date.now() - began, shown: String(combo.text() || '') };
            }
            if (Date.now() >= until) return { ok: true };
            await wait(200);
        }
    }

    // Same idea for every filled field at once. Returns the index of the first one that changed, or -1.
    async function holdVerifyAll(id, picks, T) {
        const began = Date.now();
        const until = began + T.hold;
        step = { idx: 3, start: began, deadline: until };
        V.sub = 'Re-checking all fields';
        paint();
        for (;;) {
            chk(id);
            const bad = firstMismatch(picks);
            if (bad >= 0) return bad;
            if (Date.now() >= until) return -1;
            await wait(250);
        }
    }

    // Picks `wanted` in one dropdown, fires the page's own change handler, waits for the dependent lists to
    // reload, then re-reads the field for a while. If the page changes it back, it is inserted again
    // (up to T.retries tries) before the run gives up. Property Area (slowStart) waits before every try,
    // longer each time (T.areaWait x try number, plus one step for every round the run has already been back).
    async function fillCombo(id, spec, wanted, T) {
        const combo = getCombo(spec.id);
        if (!combo) throw new Error(`${spec.label} dropdown not found on this page.`);

        for (let attempt = 1; attempt <= T.retries; attempt++) {
            chk(id);
            const tryTag = attempt > 1 ? ` (try ${attempt}/${T.retries})` : '';
            setItem(`${T.tag} · ${spec.label}`, `Finding “${wanted}”${tryTag}`, spec.chip);

            if (spec.slowStart && T.areaWait > 0) {
                const ms = T.areaWait * (attempt + T.bump);
                log(`${spec.label}: waiting ${(ms / 1000).toFixed(1)}s before picking, so late page loads can’t overwrite it.`);
                await pause(id, ms, `Waiting before ${spec.label}${tryTag}`, spec.chip);
            }

            const loaded = await waitFor(id, T.wait, `Loading ${spec.label} options`, spec.chip,
                () => combo.dataSource.data().length > 0, 250);
            if (!loaded) throw new Error(`No ${spec.label} options loaded within ${secs(T.wait)} seconds.`);

            // Let the list finish loading and go quiet first: a late reload would otherwise undo the pick.
            await waitQuiet(id, combo, T, `Letting ${spec.label} list settle${tryTag}`, spec.chip);

            // Kendo's view() is an ObservableArray, not a real Array: no .map(), so read it with a plain loop.
            const offered = [];
            const rowsNow = combo.dataSource.view();
            for (let i = 0; i < rowsNow.length; i++) offered.push(String(rowsNow[i][combo.options.dataTextField]));
            log(`${spec.label} options (${offered.length}): ${offered.slice(0, 15).join(' | ')}${offered.length > 15 ? ' …' : ''}`);

            const hit = findOption(combo, wanted, spec.label, spec.fuzzy);
            const watchers = spec.watch.map(w => watchSource(getCombo(w))).filter(Boolean);

            try {
                if (!applyChoice(combo, hit)) {
                    log(`${spec.label}: couldn’t set “${hit.text}” (page shows “${combo.text() || 'nothing'}”).${attempt < T.retries ? ' Trying again.' : ''}`, 'warning');
                } else {
                    log(`${spec.label}: selected “${hit.text}”${tryTag}.`, 'success');
                    fireChange(combo);

                    await pause(id, T.gap, `${spec.label} selected`, spec.chip);

                    if (watchers.length) {
                        const began = Date.now();
                        let fallback = false;
                        const settled = await waitFor(id, T.wait, 'Refreshing dependent lists', spec.chip, () => {
                            const now = Date.now();
                            // The change event didn't reach the page's handler: call it directly, once.
                            if (!fallback && now - began > 2500 && watchers.every(w => w.changes === 0)
                                && typeof window[spec.handler] === 'function') {
                                fallback = true;
                                log(`${spec.label}: change event didn’t cascade; calling the page handler.`, 'warning');
                                window[spec.handler]();
                            }
                            return watchers.every(w => w.changes > 0 && now - w.last >= T.settle);
                        }, 150);

                        if (!settled) {
                            const msg = `${spec.label}: dependent lists didn’t refresh within ${secs(T.wait)} seconds.`;
                            if (spec.soft) log(msg, 'warning'); else throw new Error(msg);
                        }
                    }

                    // Re-read the field: it must still show the pick after everything has settled.
                    const held = await holdVerify(id, combo, hit, T, spec.label, spec.chip);
                    if (held.ok) {
                        log(`${spec.label}: confirmed “${hit.text}” (still set after ${secs(T.hold)}s).`, 'success');
                        V.done++;
                        refreshStats();
                        paint();
                        return hit;
                    }
                    log(`${spec.label}: the page changed it to “${held.shown || 'nothing'}” ${(held.after / 1000).toFixed(1)}s after it was set.${attempt < T.retries ? ' Inserting it again.' : ''}`, 'warning');
                }
            } finally {
                watchers.forEach(w => w.stop());
            }
        }
        throw new Error(`${spec.label}: couldn’t keep “${wanted}” after ${T.retries} tries (page shows “${combo.text() || 'nothing'}”). Nothing was submitted.`);
    }

    // Saved or in-progress records already have text in the Section#1 boxes or rows in the rates grid.
    function hasExistingRecord() {
        const filled = ['ddlTehsil', 'ddlRevenueCircle', 'ddlDcValue'].some(i => {
            const c = getCombo(i);
            return c && String(c.text() || '').trim() !== '';
        });
        return filled || document.querySelectorAll('#myGrid tbody tr').length > 0;
    }

    // =====================================================
    // DIALOGS (alertify): find a visible dialog and click its OK / YES button
    // =====================================================

    function findDialog(spec) {
        const dialogs = document.querySelectorAll('.ajs-dialog');
        for (const d of dialogs) {
            const wrap = d.closest('.alertify');
            if (wrap && wrap.classList.contains('ajs-hidden')) continue;   // closed, kept in the DOM
            if (!d.getClientRects().length) continue;                      // not displayed
            const head = (d.querySelector('.ajs-header') || {}).textContent || '';
            const body = (d.querySelector('.ajs-body') || {}).textContent || '';
            if (spec.header.test(head) && (!spec.body || spec.body.test(body))) return d;
        }
        return null;
    }

    function clickOk(dialog) {
        const btn = dialog.querySelector('.ajs-primary .ajs-ok') || dialog.querySelector('.ajs-ok');
        if (!btn || btn.disabled) return false;
        btn.click();
        return true;
    }

    // =====================================================
    // FILL
    // =====================================================

    // kind = 'residential' | 'commercial': only Property Area and Square change.
    function readConfig(kind) {
        const res = kind === 'residential';
        const label = KIND_LABEL[kind];
        const val = id => $(id).value.trim();
        const cfg = {
            fTehsil: val('fTehsil'),
            fCircle: val('fCircle'),
            fArea: val(res ? 'fAreaRes' : 'fAreaCom'),
            fSquare: val(res ? 'fSquareRes' : 'fSquareCom'),
            fQila: val(res ? 'fQilaRes' : 'fQilaCom'),
            fKhasra: val('fKhasra')
        };
        if (!cfg.fTehsil) return { err: 'Tehsil is required.' };
        if (!cfg.fCircle) return { err: 'Revenue Circle is required.' };
        if (!cfg.fArea) return { err: `Property Area (${label}) is required.` };
        if (!cfg.fQila) return { err: `Qila no. (${label}) is required.` };
        return cfg;
    }

    function startFill(auto, kind) {
        if (activeRun) return;
        const cfg = readConfig(kind);
        if (cfg.err) {
            say(cfg.err, 'error');
            setOpen(true);   // a missing required field can only be fixed in the settings
            return;
        }

        const advCount = ADV.filter(s => cfg[s.cfg]).length;
        V.done = 0;
        V.total = MAIN.length + advCount;
        V.warn = false;
        V.doneIdx = SUBMIT_CHIP;
        V.title = (auto ? 'Auto-fill' : 'Filling') + ' · ' + KIND_LABEL[kind];
        refreshStats();
        say('');

        const T = {
            delay: num('tDelay'), wait: num('tWait'), settle: num('tSettle'), gap: num('tGap'),
            submit: num('tSubmit'), dialog: num('tDialog'), back: num('tBack'), tag: KIND_LABEL[kind],
            stable: num('tStable'), hold: num('tHold'), retries: Math.max(1, Math.round(num('nRetry'))),
            areaWait: num('tAreaWait'), bump: 0,
            autoSubmit: $('autoSubmit').checked
        };
        log(`STARTED ${auto ? 'auto' : 'manual'} ${KIND_LABEL[kind].toUpperCase()} fill: ${cfg.fTehsil} › ${cfg.fCircle} › Area “${cfg.fArea}” › Square “${cfg.fSquare || 'none'}” › Qila “${cfg.fQila}”${cfg.fKhasra ? ` › Khasra “${cfg.fKhasra}”` : ''}.`, 'success');
        runFill(beginRun(), cfg, T, auto, kind);
    }

    // Counts down, clicks the page's Submit button, then stays alive to click YES on the
    // confirmation dialog and OK on the success dialog. Stop (two clicks) cancels at any point.
    async function submitForm(id, T, picks) {
        setItem('Submitting', 'Submitting soon', SUBMIT_CHIP);
        log(`Submitting in ${secs(T.submit)} seconds. Stop cancels.`, 'warning');
        await pause(id, T.submit, 'Submitting soon', SUBMIT_CHIP);

        // Last line of defence: the dropdowns AND the rates table must still match right before the click.
        const changed = verifyPicks(picks);
        if (changed) return { ok: false, reason: `${changed} Submit cancelled.` };

        const areaPick = picks.find(p => p.spec === SPECS.area);
        const tableBad = areaPick ? gridProblem(areaPick.hit.text) : null;
        if (tableBad) return { ok: false, reason: `Rates table check failed: ${tableBad}. Submit cancelled.` };

        const btn = document.getElementById('btnSubmit');
        if (!btn) return { ok: false, reason: 'The Submit button (#btnSubmit) wasn’t found on the page.' };
        if (btn.disabled) return { ok: false, reason: 'The Submit button is disabled.' };

        btn.click();
        log('Submit button clicked.', 'success');

        // 1) confirmation dialog -> YES
        setItem('Confirming', 'Waiting for the confirmation dialog', SUBMIT_CHIP);
        const confirmDlg = await waitFor(id, T.dialog, 'Waiting for the confirmation dialog', SUBMIT_CHIP,
            () => findDialog(DIALOGS.confirm), 200);
        if (!confirmDlg) {
            return { ok: false, reason: `The confirmation dialog didn’t appear within ${secs(T.dialog)} seconds.` };
        }
        await pause(id, T.gap, 'Confirmation dialog found', SUBMIT_CHIP);
        if (!clickOk(confirmDlg)) return { ok: false, reason: 'The YES button on the confirmation dialog couldn’t be clicked.' };
        log('Confirmation dialog: clicked YES.', 'success');

        // 2) success dialog -> OK (the page refreshes after this)
        setItem('Waiting for result', 'Waiting for the success dialog', SUBMIT_CHIP);
        const okDlg = await waitFor(id, T.dialog, 'Waiting for the success dialog', SUBMIT_CHIP,
            () => findDialog(DIALOGS.success), 200);
        if (!okDlg) {
            return { ok: false, reason: `The success dialog didn’t appear within ${secs(T.dialog)} seconds. Check the page.` };
        }
        await pause(id, T.gap, 'Success dialog found', SUBMIT_CHIP);

        // The page reloads after OK, which ends this script, so leave a note for the next load.
        store.set(KEYS.back, { ts: Date.now() });
        if (!clickOk(okDlg)) {
            store.remove(KEYS.back);
            return { ok: false, reason: 'The OK button on the success dialog couldn’t be clicked.' };
        }
        log('Success dialog: clicked OK. The page will refresh, then go back.', 'success');
        // If the page is still alive after this long, no refresh happened: drop the flag so a later load can't go back by surprise.
        setTimeout(() => store.remove(KEYS.back), BACK_FLAG_CLEAR_MS);
        return { ok: true };
    }

    async function runFill(id, cfg, T, auto, kind) {
        const tag = KIND_LABEL[kind];
        try {
            setItem('Getting ready', 'Waiting for the page', -1);
            const ready = await waitFor(id, T.wait, 'Waiting for dropdowns', -1,
                () => ['ddlTehsil', 'ddlRevenueCircle', 'ddlDcValue'].every(getCombo), 250);
            if (!ready) throw new Error('Section#1 dropdowns weren’t found. Is this the DC Value page?');

            if (auto) {
                setItem('Auto-fill · ' + tag, 'Starting soon', -1);
                await pause(id, T.delay, 'Starting soon', -1);

                if (hasExistingRecord()) {
                    endRun('skipped', 'Section#1 already has values, so nothing was changed. Use Fill now to override.', 'warn', 'Already filled');
                    return;
                }
            }

            // Steps: Tehsil, Circle, Area, then Square / Qila / Khasra when given (Qila is always required).
            // After a full pass everything is re-read for a while (dropdowns first, then the rates table's road type).
            // If the page changed something, the script goes back to the first wrong field (the rates table counts
            // against Property Area), waits a little longer, re-inserts it and everything after it, and checks again.
            const steps = MAIN.concat(ADV.filter(sp => cfg[sp.cfg]));
            const areaIdx = steps.indexOf(SPECS.area);
            V.total = steps.length;
            const picks = [];
            let from = 0;
            let rows = 0;
            for (let round = 1; ; round++) {
                chk(id);
                T.bump = round - 1;   // every extra round waits longer before Property Area
                picks.length = from;
                V.done = from;
                refreshStats();
                paint();
                for (let i = from; i < steps.length; i++) {
                    chk(id);
                    picks.push({ spec: steps[i], hit: await fillCombo(id, steps[i], cfg[steps[i].cfg], T) });
                }

                rows = await waitFor(id, T.wait, 'Waiting for rates table', 3,
                    () => document.querySelectorAll('#myGrid tbody tr').length, 300);
                if (!rows) log('Rates table didn’t appear yet. Check the page before submitting.', 'warning');
                else log(`Rates table loaded (${plural(rows, 'row')}).`, 'success');

                // A table that was already there (or a slow old response) must finish before it can be judged.
                await waitGridQuiet(id, T, 'Letting rates table settle', 3);

                let bad = await holdVerifyAll(id, picks, T);
                let why = '';
                if (bad >= 0) {
                    why = `${picks[bad].spec.label} now shows “${shownNow(picks[bad]) || 'nothing'}” instead of “${picks[bad].hit.text}”`;
                } else {
                    let problem = gridProblem(picks[areaIdx].hit.text);
                    if (problem) {
                        // First try the cheap fix: ask the page to rebuild the table from the current dropdowns.
                        log(`Dropdowns are right but ${problem}. Asking the page to refresh the rates table.`, 'warning');
                        const lastSpec = picks[picks.length - 1].spec;
                        if (typeof window[lastSpec.handler] === 'function') window[lastSpec.handler]();
                        await pause(id, T.gap, 'Rates table refreshing', 3);
                        await waitGridQuiet(id, T, 'Letting rates table settle', 3);
                        problem = gridProblem(picks[areaIdx].hit.text);
                        if (!problem) {
                            bad = await holdVerifyAll(id, picks, T);
                            if (bad >= 0) why = `${picks[bad].spec.label} now shows “${shownNow(picks[bad]) || 'nothing'}” instead of “${picks[bad].hit.text}”`;
                            else log('Rates table now matches the dropdowns.', 'success');
                        } else {
                            bad = areaIdx;   // still wrong: go back and re-insert Property Area (and everything after it)
                            why = problem.charAt(0).toUpperCase() + problem.slice(1);
                        }
                    }
                }
                if (bad < 0) break;

                if (round >= T.retries) {
                    throw new Error(`${why} (${round} rounds). Nothing was submitted.`);
                }
                log(`${why}. Going back to ${picks[bad].spec.label} (round ${round + 1}/${T.retries}).`, 'warning');
                from = bad;
            }
            rows = readGrid().rows;
            log('Verified on the page: ' + picks.map(p => `${p.spec.label} = ${p.hit.text}`).join(' | '), 'success');
            const wantRoad = expectedLocation(picks[areaIdx].hit.text);
            if (GRID.on && wantRoad && rows) log(`Rates table verified: ${plural(rows, 'row')}, all “${wantRoad}”.`, 'success');

            // Anything the page still offers that the script didn't fill (only Khasra can be left) is for the user.
            const needs = [];
            for (const spec of ADV) {
                const combo = getCombo(spec.id);
                if (!cfg[spec.cfg] && combo && combo.dataSource.data().length > 0) needs.push(spec.label);
            }

            const summary = `${tag}: ${cfg.fTehsil} › ${cfg.fCircle} › ${cfg.fArea} › Qila ${cfg.fQila}`;

            if (needs.length) {
                endRun('done', `Filled ${summary}. Pick ${needs.join(', ')} under Advanced Filters, then submit yourself.`, 'warn');
                return;
            }
            if (!rows) {
                endRun('done', `Filled ${summary}. The rates table hasn’t loaded; check it and submit yourself.`, 'warn');
                return;
            }
            if (!T.autoSubmit) {
                endRun('done', `Filled ${summary}. Review the rates, then press Submit.`, 'ok');
                return;
            }

            // Clean run: count down, Submit, YES, OK.
            const sent = await submitForm(id, T, picks);
            if (sent.ok) {
                V.doneIdx = 99;
                endRun('done', `Filled ${summary}, submitted and confirmed. Going back ${secs(T.back)} seconds after the refresh.`, 'ok', 'Submitted');
            } else {
                endRun('done', `Filled ${summary}. ${sent.reason} Continue manually.`, 'warn');
            }
        } catch (error) {
            failRun(id, error);
        }
    }

    // =====================================================
    // AFTER THE POST-SUCCESS REFRESH: wait, then browser Back
    // =====================================================

    // true when the previous load clicked OK on the success dialog moments ago (the flag is consumed)
    function takeBackFlag() {
        const flag = store.get(KEYS.back, null);
        if (flag) store.remove(KEYS.back);
        return !!(flag && typeof flag.ts === 'number' && Date.now() - flag.ts <= BACK_FLAG_MAX_AGE);
    }

    function startBack() {
        if (activeRun) return;
        const T = { back: num('tBack') };
        V.done = 0;
        V.total = 0;
        V.warn = false;
        V.doneIdx = SUBMIT_CHIP;
        V.title = 'Going back';
        refreshStats();
        say('');
        log(`Submission went through and the page refreshed. Going back in ${secs(T.back)} seconds. Stop cancels.`, 'success');
        runBack(beginRun(), T);
    }

    async function runBack(id, T) {
        try {
            setItem('Going back', 'Returning to the previous page', SUBMIT_CHIP);
            await pause(id, T.back, 'Going back soon', SUBMIT_CHIP);
            V.doneIdx = 99;
            endRun('done', 'Submitted. Went back to the previous page.', 'ok', 'Submitted');
            history.back();
            setTimeout(() => log('Back didn’t navigate: this tab has no earlier page.', 'warning'), 3000);
        } catch (error) {
            failRun(id, error);
        }
    }

    // =====================================================
    // MODE SWITCHING (a saved setting, not a one-off action)
    // =====================================================

    const prefs = store.get(KEYS.prefs, {});

    // A saved value is only trusted while the script's default for that field is unchanged since it was saved.
    // Anything saved by an older version (no snapshot) or under a different default is dropped, so the
    // CONFIG block above and the panel can never disagree because of stale browser storage.
    const savedDefaults = prefs.defaults && typeof prefs.defaults === 'object' ? prefs.defaults : {};

    function initialValue(id) {
        const saved = prefs[id];
        const keep = saved !== undefined && savedDefaults[id] !== undefined && String(savedDefaults[id]) === String(FIELDS[id]);
        return keep ? saved : FIELDS[id];
    }

    // amber = this field was changed in the panel and differs from the CONFIG default
    function markEdited(id) {
        const el = $(id);
        const edited = String(el.value) !== String(FIELDS[id]);
        el.classList.toggle('edited', edited);
        el.title = edited ? 'Differs from the script default: ' + (FIELDS[id] === '' ? '(empty)' : FIELDS[id]) : '';
    }

    function savePrefs() {
        const out = { mode, kind: $('autoKind').value, autoSubmit: $('autoSubmit').checked, defaults: Object.assign({}, FIELDS) };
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

        $('desc').textContent = DESCRIPTIONS[next];

        if (phase !== 'idle') setPhase('idle');
        V.title = 'Ready';
        V.sub = '';
        V.done = 0;
        V.total = 0;
        V.stats = ['0', '0', '0'];
        V.warn = false;
        V.doneIdx = 99;
        runStart = 0;
        runEnd = 0;
        say('');

        buildRunLayout();
        paint();
        savePrefs();
    }

    // Change mode from the UI. Switching to Auto starts an auto fill right away.
    function switchMode(next, focusTab) {
        if (next === mode || phase === 'running') return;
        setMode(next, focusTab);
        log(`Mode set to ${next}.`, 'success');
        if (next === 'auto') startFill(true, $('autoKind').value);
    }

    // =====================================================
    // EVENTS
    // =====================================================

    function setOpen(open) {
        abDrag.syncBudget();
        panel.classList.toggle('open', open);
        const btn = $('toggleOpen');
        btn.setAttribute('aria-expanded', String(open));
        btn.setAttribute('aria-label', open ? 'Collapse panel' : 'Expand panel');
        btn.title = open ? 'Collapse' : 'Expand';
    }

    const toggleOpen = () => setOpen(!panel.classList.contains('open'));

    $('tabs').addEventListener('click', e => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        switchMode(tab.dataset.mode, false);
    });

    $('tabs').addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        switchMode(mode === 'auto' ? 'manual' : 'auto', true);
    });

    $('fillAuto').addEventListener('click', () => { if (!activeRun) startFill(false, $('autoKind').value); });
    $('fillRes').addEventListener('click', () => { if (!activeRun) startFill(false, 'residential'); });
    $('fillCom').addEventListener('click', () => { if (!activeRun) startFill(false, 'commercial'); });

    $('stopBtn').addEventListener('click', onStopClick);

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
        clearTimeout(stopTimer);
        host.remove();
    });

    $('resetDefaults').addEventListener('click', () => {
        if (activeRun) return;
        Object.keys(FIELDS).forEach(id => { $(id).value = FIELDS[id]; markEdited(id); });
        $('autoKind').value = 'residential';
        $('autoSubmit').checked = true;
        savePrefs();
        say('Defaults restored.', 'ok');
    });

    $('clearLog').addEventListener('click', () => { $('log').replaceChildren(); });

    $('copyLog').addEventListener('click', () => {
        const text = [...$('log').children].map(x => x.textContent).join('\n');
        const done = () => say('Log copied.', 'ok');
        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); done(); } catch (e) { say('Couldn’t copy the log.', 'error'); }
            area.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, fallback);
        } else {
            fallback();
        }
    });

    Object.keys(FIELDS).forEach(id => {
        $(id).addEventListener('input', () => { markEdited(id); savePrefs(); });
    });
    $('autoKind').addEventListener('change', () => {
        savePrefs();
        const label = KIND_LABEL[$('autoKind').value];
        log(`Auto kind set to ${label}.`, 'success');
        if (!activeRun) say(`Auto mode now fills ${label}. Press Fill now to apply it on this page, or reload.`, 'ok');
    });
    $('autoSubmit').addEventListener('change', savePrefs);

    // =====================================================
    // INIT
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        $(id).value = initialValue(id);
        markEdited(id);
    });
    $('autoKind').value = prefs.kind === 'commercial' ? 'commercial' : 'residential';
    $('autoSubmit').checked = prefs.autoSubmit !== false;   // on by default

    setPhase('idle');
    setMode(prefs.mode === 'manual' ? 'manual' : 'auto', false);
    setOpen(false);
    $('verLine').textContent = 'Script v' + VERSION;
    log('DC Value fill v' + VERSION + ' ready (' + mode + ' mode).', 'success');
    log(`Residential: “${$('fAreaRes').value}” · Square ${$('fSquareRes').value || 'none'} · Qila ${$('fQilaRes').value}`, 'success');
    log(`Commercial: “${$('fAreaCom').value}” · Square ${$('fSquareCom').value || 'none'} · Qila ${$('fQilaCom').value}`, 'success');
    Object.keys(FIELDS).filter(id => id[0] === 'f' && String($(id).value) !== String(FIELDS[id])).forEach(id => {
        log(`Saved value in use for ${id}: “${$(id).value}” (script default “${FIELDS[id]}”).`, 'warning');
    });

    if (takeBackFlag()) {
        // This load is the refresh right after a successful submit: don't fill again, just go back.
        startBack();
    } else if (mode === 'auto') {
        startFill(true, $('autoKind').value);
    }

})();
