// ==UserScript==
// @name         UIPT: Print Issued PT5 Challan (Bulk 50 + By PIN)
// @namespace    autobrow
// @version      1.7.1
// @author       Autobrow
// @description  On UIPT Issued PT5 Challans: bulk-print type-wise (Current / Combined / Arrears) with mandatory Locality, optional Undelivered filter (#ddlbillDelivery), Date of Issue (#txtPaymentDate), and suffixed serials (304/E, 288/1, 1926/2) + PIN fallback, or print/view by PIN / shared Excel/CSV sheet.
// @match        http://116.0.52.52:82/PT10/SearchIssuedPT10*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (document.getElementById('uipt-print-root')) return;
    if (window.top !== window.self) return;
    if (!document.body) return;

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = {
        prefs: 'UIPT_PRINT_PREFS_V1',
        pins: 'UIPT_PRINT_PINS_V1',
        bulkBatches: 'UIPT_PRINT_BULK50_BATCHES_V1'
    };

    const BULK_BILL_TYPES = [
        { value: 'Current Year Bill', short: 'Current', cls: 'cur' },
        { value: 'Combined Bill', short: 'Combined', cls: 'com' },
        { value: 'Arrears Bill', short: 'Arrears', cls: 'arr' }
    ];

    const FIELDS = {
        actionType: 'print',
        printDueDate: '',
        bulkMaxBatch: 50,
        tBaseWait: 8000,
        tMaxWait: 45000,
        tSettle: 250,
        tGap: 800
    };

    const POLL = 120;
    const LOG_LIMIT = 200;

    const STEPS = {
        bulk50: ['Filter', 'Search', 'Bulk', 'Done'],
        pin: ['Search', 'Menu', 'Action', 'Next']
    };

    const STAT_LABELS = {
        bulk50: ['Batches', 'Challans', 'Left'],
        pin: ['Done', 'Skipped', 'Left']
    };

    const DESCRIPTIONS = {
        bulk50: 'Scan each selected challan type separately for the active Locality + Issued + This Month, auto-split serials into ≤50 ranges per type, and print bulk PDFs.',
        pin: 'Search each PIN directly, verify its row and hidden fields, then trigger Print or View PT5.'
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

        button, input, textarea, select, summary { font: inherit; color: inherit; }
        button { cursor: pointer; }
        button:disabled, input:disabled, textarea:disabled, select:disabled { cursor: not-allowed; opacity: .55; }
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

        textarea, input[type="number"], input[type="date"], select {
            width: 100%; border: 1px solid #d3dae5; border-radius: 8px;
            background: #fff; padding: 6px 10px; color: var(--ink);
        }
        textarea { height: 92px; resize: vertical; font-family: var(--mono); font-size: 12px; line-height: 1.55; }
        input[type="number"], input[type="date"], select { height: 30px; font-variant-numeric: tabular-nums; }

        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .field { margin-bottom: 8px; }
        .field label { display: block; margin-bottom: 5px; }

        .row-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 7px; }
        .hint { font-size: 11.5px; color: var(--mute); }
        .link {
            border: 0; background: none; padding: 2px 0; color: var(--ink-2);
            font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap;
        }
        .link:hover { color: var(--ink); }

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
        .panel[data-theme="dark"] input[type="date"],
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
        .sheet-month { font-size: 10.5px; color: var(--mute); margin-bottom: 6px; line-height: 1.35; }
        .sheet-month.ok { color: var(--teal); font-weight: 600; }
        .sheet-month.warn { color: var(--amber); font-weight: 600; }
        .sbtn.filter { width: 100%; margin-bottom: 6px; background: var(--teal-wash); border-color: rgba(11,122,102,.3); color: var(--teal); }
        .sheet-sync-status { font-size: 10.5px; color: var(--teal); background: var(--teal-wash); border-radius: 7px; padding: 5px 7px; margin-bottom: 7px; line-height: 1.35; font-weight: 600; }
        .sheet-sync-status.err { color: var(--red); background: var(--red-wash); }
        .sheet-sync-status.warn { color: var(--amber); background: var(--amber-wash); }
        .sbtn.sync { width: 100%; margin-bottom: 5px; }
        .sheet-scope { font-size: 10.5px; font-weight: 600; color: var(--teal); background: var(--teal-wash); border-radius: 7px; padding: 4px 7px; margin-bottom: 6px; line-height: 1.35; overflow-wrap: anywhere; }
        .mini-stop { display: none; height: 24px; padding: 0 8px; border: 0; border-radius: 7px; background: var(--red); color: #fff; font-size: 11px; font-weight: 650; align-items: center; justify-content: center; flex-shrink: 0; }
        .mini-stop:hover { filter: brightness(1.08); }
        .panel[data-phase="running"]:not(.open) .mini-stop { display: inline-flex; }
        .bulk-list { display: flex; flex-direction: column; gap: 4px; max-height: 148px; overflow-y: auto; margin-top: 7px; padding-right: 2px; }
        .bulk-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 7px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); font-size: 11px; }
        .bulk-row.done { border-color: rgba(11,122,102,.35); background: var(--teal-wash); }
        .bulk-row.error { border-color: rgba(180,35,24,.35); background: var(--red-wash); }
        .bulk-info { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
        .bulk-range { font-family: var(--mono); font-size: 11px; font-weight: 650; color: var(--ink); white-space: nowrap; }
        .bulk-sub { font-size: 10px; color: var(--mute); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .bulk-row.done .bulk-sub { color: var(--teal); font-weight: 600; }
        .bulk-row.error .bulk-sub { color: var(--red); font-weight: 600; }
        .bulk-btn { flex-shrink: 0; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--teal); background: var(--teal); color: #fff; font-size: 10.5px; font-weight: 650; }
        .bulk-btn:hover:not(:disabled) { filter: brightness(1.07); }
        .bulk-btn.reprint { background: var(--surface); color: var(--teal); }
        .bulk-foot { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-top: 7px; }
        .type-pills { display: grid; grid-template-columns: auto 1fr 1.15fr 1fr; gap: 3px; padding: 3px; background: var(--surface); border: 1px solid var(--line); border-radius: 9px; }
        .delivery-pills { display: grid; grid-template-columns: 1fr 1.25fr; gap: 3px; padding: 3px; background: var(--surface); border: 1px solid var(--line); border-radius: 9px; }
        .tpill { height: 24px; padding: 0 5px; border: 0; border-radius: 6px; background: transparent; color: var(--ink-2); font-size: 10px; font-weight: 600; white-space: nowrap; transition: background .15s, color .15s; }
        .tpill:hover:not(:disabled) { background: var(--wash); color: var(--ink); }
        .tpill.active { background: var(--teal); color: #fff; }
        .tpill[data-type="ALL"].active { background: var(--ink); color: #fff; }
        .panel[data-theme="dark"] .tpill[data-type="ALL"].active { background: #4f46e5; color: #fff; }
        .bulk-max-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
        .bulk-max-row label { font-size: 11px; font-weight: 600; color: var(--ink-2); margin: 0; }
        .bulk-max-row input { width: 64px; height: 26px; padding: 2px 7px; font-size: 11.5px; text-align: center; }
        .bulk-head { display: flex; align-items: center; gap: 4px; min-width: 0; }
        .btype { display: inline-flex; align-items: center; height: 15px; padding: 0 4px; border-radius: 4px; font-size: 9px; font-weight: 700; letter-spacing: .1px; flex-shrink: 0; }
        .btype.cur { background: var(--teal-wash); color: var(--teal); }
        .btype.com { background: #e0e7ff; color: #3730a3; }
        .btype.arr { background: var(--amber-wash); color: var(--amber); }
        .panel[data-theme="dark"] .btype.com { background: rgba(99,102,241,.22); color: #a5b4fc; }
    `;

    const mountPanelTemplate = (targetRoot) => {
        const styleEl = document.createElement('style');
        styleEl.textContent = STYLE;
        const tpl = document.createElement('template');
        tpl.innerHTML = `
<div class="panel" id="panel" data-phase="idle" data-mode="bulk50">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>Print PT5</strong>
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
            <div class="tabs" role="tablist" aria-label="Print mode" id="tabs">
                <span class="thumb"></span>
                <button class="tab" role="tab" id="tab-bulk50" data-mode="bulk50" aria-selected="true" type="button">Bulk 50</button>
                <button class="tab" role="tab" id="tab-pin" data-mode="pin" aria-selected="false" type="button">By PIN</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body" id="body">

            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">

                <div class="field" id="actionTypeField" hidden>
                    <label for="actionType">Row action</label>
                    <select id="actionType">
                        <option value="print">Print PT5 (fallback View)</option>
                        <option value="view">View PT5 (new tab)</option>
                    </select>
                </div>

                <div class="field" id="dueDateField">
                    <div class="field-head">
                        <label for="printDueDate">Due date<span class="muted">optional</span></label>
                        <button class="link" id="clearDueDate" type="button" hidden>Clear</button>
                    </div>
                    <input id="printDueDate" type="date" title="Optional custom due date applied in the Print dialog for each challan (leave blank for default)">
                </div>

                <div class="view" data-view="bulk50">
                    <div class="sheet-box">
                        <div class="sheet-scope" id="bulkScopeBadge">All Localities</div>
                        <div class="field" style="margin-bottom:6px;">
                            <div class="field-head" style="margin-bottom:4px;">
                                <label>Challan types</label>
                                <span class="count" id="bulkTypeCount">All 3</span>
                            </div>
                            <div class="type-pills" id="bulkTypePills" role="group" aria-label="Challan types">
                                <button class="tpill active" type="button" data-type="ALL" aria-pressed="true">All</button>
                                <button class="tpill active" type="button" data-type="Current Year Bill" aria-pressed="true">Current</button>
                                <button class="tpill active" type="button" data-type="Combined Bill" aria-pressed="true">Combined</button>
                                <button class="tpill active" type="button" data-type="Arrears Bill" aria-pressed="true">Arrears</button>
                            </div>
                        </div>
                        <div class="field" style="margin-bottom:6px;">
                            <div class="field-head" style="margin-bottom:4px;">
                                <label>Delivery status</label>
                                <span class="count" id="bulkDeliveryState">All</span>
                            </div>
                            <div class="delivery-pills" id="bulkDeliveryPills" role="group" aria-label="Delivery status">
                                <button class="tpill active" type="button" data-delivery="all" aria-pressed="true">All</button>
                                <button class="tpill" type="button" data-delivery="undelivered" aria-pressed="false">Undelivered</button>
                            </div>
                        </div>
                        <div class="bulk-max-row">
                            <label for="bulkMaxBatch">Max challans / PDF</label>
                            <input id="bulkMaxBatch" type="number" min="5" max="50" value="50">
                        </div>
                        <button class="sbtn pri sync" id="bulkScanBtn" type="button" title="Scan each selected challan type for active Locality + Issued + This Month and split serials into ≤50 batches">Scan Serial Ranges</button>
                        <div class="sheet-sync-status" id="bulkScanStatus" hidden></div>
                        <div class="sheet-meta empty" id="bulkPlanMeta">No serial ranges scanned yet. Select challan type(s), apply Locality filter (optional), and click Scan Serial Ranges.</div>
                        <div class="bulk-list" id="bulkBatchList" hidden></div>
                        <div class="bulk-foot" id="bulkFoot" hidden>
                            <button class="link" id="bulkResetDone" type="button">Mark all pending</button>
                            <button class="link" id="bulkClearPlan" type="button">Clear batches</button>
                        </div>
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
                        <input id="sheetIssuedInput" type="file" accept=".xlsx,.xls,.csv" hidden>
                        <div class="sheet-box">
                            <button class="sbtn pri sync" id="sheetAutoSyncBtn" type="button" title="Auto-capture Properties &amp; current-month Issued PT5 in one click">Auto Sync Portal</button>
                            <div class="sheet-sync-status" id="sheetSyncStatus" hidden></div>
                            <div class="sheet-scope" id="sheetScopeBadge" hidden></div>
                            <button class="sbtn filter" id="sheetFilterIssuedMonthBtn" type="button" title="Select Status = Issued (PMTI) + Current Month and run Search">Filter: Issued + This Month</button>
                            <div class="sheet-meta empty" id="sheetMeta">No shared sheet loaded. Click Auto Sync Portal or upload SearchPropertyRecords.xlsx.</div>
                            <div class="sheet-month" id="sheetMonthNote" hidden></div>
                            <div class="sheet-stats" id="sheetStats" hidden></div>
                            <div class="sheet-actions">
                                <button class="sbtn" id="sheetUploadBtn" type="button">Upload Sheet</button>
                                <button class="sbtn" id="sheetSyncIssuedBtn" type="button" hidden title="Upload exported PT10_Issued_Search.xlsx to sync current-month Issued PINs">Sync Issued</button>
                                <button class="sbtn" id="sheetExportXlsx" type="button" hidden>.xlsx</button>
                                <button class="sbtn" id="sheetExportCsv" type="button" hidden>.csv</button>
                                <button class="sbtn danger" id="sheetRemoveBtn" type="button" hidden>Remove</button>
                            </div>
                            <label class="sheet-chk" id="sheetOnlyIssuedWrap" hidden><input type="checkbox" id="sheetOnlyIssued" checked> Only Issued Challans (from sheet)</label>
                            <label class="sheet-chk" id="sheetRetryWrap" hidden><input type="checkbox" id="sheetRetryErrors"> Retry skipped/error rows</label>
                        </div>
                    </div>
                </div>

                <details class="timing">
                    <summary>Adaptive timing <span class="unit">(milliseconds)</span></summary>
                    <div class="grid2">
                        <div class="field"><label for="tBaseWait">Base wait</label><input id="tBaseWait" type="number" min="1000" step="500"></div>
                        <div class="field"><label for="tMaxWait">Max wait</label><input id="tMaxWait" type="number" min="2000" step="1000"></div>
                        <div class="field"><label for="tSettle">Settle</label><input id="tSettle" type="number" min="0" step="50"></div>
                        <div class="field"><label for="tGap">Between rows</label><input id="tGap" type="number" min="0" step="100"></div>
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
    host.id = 'uipt-print-root';
    document.body.appendChild(host);

    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-uipt-print-challan';
    const AB_POS_KEY = 'AB_POS_UIPT_PRINT';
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
        if (typeof window.open !== 'function' || window.__abPt5PrintOpenHooked) return;
        window.__abPt5PrintOpenHooked = true;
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

    const AB_ROUTE_RE = /^\/PT10\/SearchIssuedPT10/i;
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
            if (Array.isArray(incoming.bulkBillTypes) && incoming.bulkBillTypes.length > 0) {
                const valid = incoming.bulkBillTypes.filter(v => BULK_BILL_TYPES.some(t => t.value === v));
                if (valid.length > 0) {
                    selectedBulkTypes = valid;
                    if (typeof renderBulkTypePills === 'function') renderBulkTypePills();
                }
            }
            if (typeof incoming.bulkOnlyUndelivered === 'boolean') {
                bulkOnlyUndelivered = incoming.bulkOnlyUndelivered;
                if (typeof renderBulkDeliveryPills === 'function') renderBulkDeliveryPills();
            }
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

    let mode = 'bulk50';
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

    let bulkPlan = store.get(KEYS.bulkBatches, null);
    let selectedBulkTypes = BULK_BILL_TYPES.map(t => t.value);
    let bulkOnlyUndelivered = false;
    let bulkScanning = false;
    let bulkScanCancelled = false;
    let bulkPrintedChallans = 0;
    let bulkBatchesLeft = 0;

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
    const normStr = v => String(v ?? '').trim();
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    function chk(id) {
        if (activeRun !== id) throw new Aborted('stopped');
    }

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

    // Mouse click with real coordinates (ToggleMenu positions #contextMenu and relies on Kendo row selection).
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

    function refreshStats() {
        V.stats = mode === 'bulk50'
            ? [String(V.done), String(bulkPrintedChallans), String(bulkBatchesLeft)]
            : [String(V.done), String(skipped.length), String(queue.length)];
    }

    function setPhase(next) {
        phase = next;
        panel.dataset.phase = next;
        $('startBtn').textContent = next === 'idle' ? 'Start' : 'Start again';
        $('tabs').querySelectorAll('.tab').forEach(t => { t.disabled = next === 'running'; });
        $('setup').disabled = next === 'running';
        const bulkScanBtn = $('bulkScanBtn');
        if (bulkScanBtn && !bulkScanning) bulkScanBtn.disabled = next === 'running';
        if (next !== 'running') {
            panel.classList.remove('show-settings');
            $('toggleBtn').setAttribute('aria-expanded', 'false');
            $('toggleBtn').textContent = 'Settings';
        }
        if (typeof renderBulk50Ui === 'function') renderBulk50Ui();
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
        if (nextPhase === 'done') V.title = 'Finished';
        if (nextPhase === 'stopped') V.title = 'Stopped';
        if (nextPhase === 'error') V.title = 'Couldn’t continue';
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
        console.error('[UIPT-PRINT]', error);
        endRun('error', (prefix || '') + error.message, 'error');
    }

    function stopByUser() {
        if (!activeRun) return;
        const message = mode === 'bulk50'
            ? `Stopped after ${plural(V.done, 'batch')} (${bulkPrintedChallans} challans). ${plural(bulkBatchesLeft, 'batch')} left.`
            : `Stopped. ${V.done} done, ${skipped.length} skipped, ${plural(queue.length, 'PIN')} left.`;
        endRun('stopped', message, 'warn');
    }

    // =====================================================
    // KENDO GRID & CONTEXT MENU HELPERS
    // =====================================================

    function getGrid() {
        try {
            if (!window.jQuery) return null;
            const el = document.querySelector('#grid');
            return el ? window.jQuery(el).data('kendoGrid') || null : null;
        } catch (e) { return null; }
    }

    function gridRows() {
        const grid = getGrid();
        if (grid && grid.tbody) {
            return grid.tbody.find('tr').toArray().filter(r => visible(r) && r.cells && r.cells.length > 1);
        }
        return [...document.querySelectorAll('#grid tbody tr')].filter(r => visible(r) && r.cells && r.cells.length > 1);
    }

    function getRowMeta(row) {
        const grid = getGrid();
        let pin = '', serial = '';
        if (grid && typeof grid.dataItem === 'function') {
            try {
                const d = grid.dataItem(row);
                if (d) {
                    pin = normStr(d.Pin || d.PIN || d.pin);
                    serial = normStr(d.Serial || d.PT10Serial || d.PT5Serial || d.serial);
                }
            } catch (e) { /* ignore */ }
        }
        return { pin, serial };
    }

    function readHiddenIdentity() {
        const pinEl = document.getElementById('hdnPin');
        const serEl = document.getElementById('hdnSerial');
        return {
            pin: pinEl ? normStr(pinEl.value) : '',
            serial: serEl ? normStr(serEl.value) : ''
        };
    }

    const menuIsOpen = () => visible(document.querySelector('#contextMenu'));

    async function closeMenu(id, reason) {
        if (!menuIsOpen()) return true;
        const menu = document.querySelector('#contextMenu');
        const steps = [
            ['outside click', () => {
                const opts = {
                    bubbles: true, cancelable: true, view: window, button: 0,
                    clientX: 2, clientY: window.innerHeight - 2
                };
                ['mousedown', 'mouseup', 'click'].forEach(type =>
                    document.body.dispatchEvent(new MouseEvent(type, opts))
                );
            }],
            ['hide', () => {
                if (window.jQuery) window.jQuery(menu).hide();
                menu.style.display = 'none';
            }]
        ];
        for (const [, run] of steps) {
            try { run(); } catch (e) { /* try next */ }
            await wait(150);
            chk(id);
            if (!menuIsOpen()) return true;
        }
        log(`Could not close context menu (${reason}).`, 'warning');
        return false;
    }

    function pickMenuActionLink(actionType) {
        const menu = document.querySelector('#contextMenu');
        if (!menu || !menuIsOpen()) return null;
        const printLink = menu.querySelector('#li_print > a');
        const viewLink = menu.querySelector('#li_view > a');
        if (actionType === 'view') {
            return viewLink && visible(viewLink) ? { link: viewLink, label: 'View' } : null;
        }
        if (printLink && visible(printLink)) return { link: printLink, label: 'Print' };
        if (viewLink && visible(viewLink)) return { link: viewLink, label: 'View' };
        return null;
    }

    function findDueDateOkButton() {
        const modal = document.getElementById('modal_DueDate');
        if (!modal || !visible(modal)) return null;
        const direct = modal.querySelector('button[onclick*="PrintDueDatePT10"]');
        if (direct && visible(direct)) return direct;
        const btns = modal.querySelectorAll('button');
        for (let i = 0; i < btns.length; i++) {
            if (visible(btns[i]) && normStr(btns[i].textContent).toLowerCase() === 'ok') return btns[i];
        }
        return null;
    }

    function applyModalDueDate(isoDate) {
        const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return;
        const modal = document.getElementById('modal_DueDate');
        const dueInput = (modal && modal.querySelector('#txtDueDate')) || document.getElementById('txtDueDate');
        if (!dueInput) return;
        let picker = null;
        try {
            picker = window.jQuery && window.jQuery(dueInput).data('kendoDatePicker');
        } catch (e) { picker = null; }
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        if (picker && typeof picker.value === 'function') {
            picker.value(dt);
            if (typeof picker.trigger === 'function') picker.trigger('change');
        }
        if (!normStr(dueInput.value)) {
            setNativeValue(dueInput, `${m[3]}/${m[2]}/${m[1]}`);
        }
    }

    function findBulkDueDateOkButton() {
        const modal = document.getElementById('modal_DueDateBulk');
        if (!modal || !visible(modal)) return null;
        const direct = modal.querySelector('button[onclick*="PrintDueDatePT10Bulk"]');
        if (direct && visible(direct)) return direct;
        const btns = modal.querySelectorAll('button');
        for (let i = 0; i < btns.length; i++) {
            if (visible(btns[i]) && normStr(btns[i].textContent).toLowerCase() === 'ok') return btns[i];
        }
        return null;
    }

    function applyBulkModalDueDate(isoDate) {
        const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return;
        const modal = document.getElementById('modal_DueDateBulk');
        const dueInput = (modal && modal.querySelector('#txtDueDateBulk')) || document.getElementById('txtDueDateBulk');
        if (!dueInput) return;
        let picker = null;
        try {
            picker = window.jQuery && window.jQuery(dueInput).data('kendoDatePicker');
        } catch (e) { picker = null; }
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        if (picker && typeof picker.value === 'function') {
            picker.value(dt);
            if (typeof picker.trigger === 'function') picker.trigger('change');
        }
        if (!normStr(dueInput.value)) {
            setNativeValue(dueInput, `${m[3]}/${m[2]}/${m[1]}`);
        }
    }

    function syncDueDateFieldUi() {
        const actionField = $('actionTypeField');
        const field = $('dueDateField');
        const clearBtn = $('clearDueDate');
        if (actionField) actionField.hidden = mode === 'bulk50';
        if (field) field.hidden = mode !== 'bulk50' && $('actionType').value === 'view';
        if (clearBtn) clearBtn.hidden = !normStr($('printDueDate').value);
    }

    async function triggerRowAction(id, row, expectedMeta, actionType, T, labelCtx) {
        const button = row.querySelector('button.btnAction[onclick*="ToggleMenu"]');
        if (!visible(button)) return { ok: false, reason: 'Action button missing' };

        if (!(await closeMenu(id, 'before opening'))) {
            throw new Error('Stale context menu could not be closed.');
        }

        // Preserve real user-like click so Kendo selectable:"single" triggers onChange -> #hdnPin / #hdnSerial.
        realClick(button);

        const picked = await waitAdaptive(id, 1, 'Opening row menu', Math.min(T.base, 6000), T.max, () => {
            if (!menuIsOpen()) return null;
            const hid = readHiddenIdentity();
            if (expectedMeta.pin && hid.pin && hid.pin !== expectedMeta.pin) return null;
            if (expectedMeta.serial && hid.serial && hid.serial !== expectedMeta.serial) return null;
            return pickMenuActionLink(actionType);
        });

        if (!picked) {
            const hid = readHiddenIdentity();
            if (menuIsOpen() && ((expectedMeta.pin && hid.pin && hid.pin !== expectedMeta.pin) ||
                (expectedMeta.serial && hid.serial && hid.serial !== expectedMeta.serial))) {
                throw new Error(`${labelCtx}: stale hidden field mismatch (hdnPin="${hid.pin}", hdnSerial="${hid.serial}"). Refusing click.`);
            }
            return { ok: false, reason: 'Print/View action unavailable' };
        }

        if (T.settle > 0) await pause(id, T.settle, 'Verifying menu', 1);

        const hidFinal = readHiddenIdentity();
        if (expectedMeta.pin && hidFinal.pin && hidFinal.pin !== expectedMeta.pin) {
            throw new Error(`${labelCtx}: stale #hdnPin before click ("${hidFinal.pin}" != "${expectedMeta.pin}").`);
        }
        if (expectedMeta.serial && hidFinal.serial && hidFinal.serial !== expectedMeta.serial) {
            throw new Error(`${labelCtx}: stale #hdnSerial before click ("${hidFinal.serial}" != "${expectedMeta.serial}").`);
        }

        setItem(labelCtx, `Clicking ${picked.label} PT5`, 2);
        picked.link.click();
        log(`${labelCtx}: clicked ${picked.label} PT5.`, 'success');

        // Close #contextMenu first because its z-index (100000) overlaps #modal_DueDate (10003).
        await closeMenu(id, 'after action');

        if (picked.label === 'Print') {
            setItem(labelCtx, 'Confirming due date', 2);
            const okBtn = await waitAdaptive(id, 2, 'Waiting for due-date modal', Math.min(T.base, 6000), T.max, findDueDateOkButton);
            if (okBtn) {
                const customDue = normStr($('printDueDate').value);
                if (customDue) applyModalDueDate(customDue);
                if (T.settle > 0) await pause(id, T.settle, customDue ? 'Setting due date' : 'Confirming Print Ok', 2);
                okBtn.click();
                await waitAdaptive(id, 2, 'Starting PDF download', Math.min(T.base, 6000), T.max, () => {
                    const m = document.getElementById('modal_DueDate');
                    return (!m || !visible(m)) && !isPortalBusy();
                });
                log(`${labelCtx}: confirmed due-date dialog${customDue ? ' (' + customDue + ')' : ''} — PDF download triggered.`, 'success');
            } else {
                log(`${labelCtx}: due-date modal did not appear; continuing.`, 'warning');
            }
        }

        if (T.settle > 0) await pause(id, T.settle, 'Action triggered', 2);
        return { ok: true, label: picked.label };
    }

    // =====================================================
    // MODE: BY PIN
    // =====================================================

    function parsePins() {
        return $('pins').value.split(/\r?\n/).map(normStr).filter(Boolean);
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
        const others = ['#txtSerial', '#txtAddress', '#txtOwnerName', '#txtExSerial'];
        if (others.some(sel => {
            const el = document.querySelector(sel);
            return el && normStr(el.value) !== '';
        })) return true;
        return gridRows().length > 0;
    }

    async function clearFiltersOnce(id, T) {
        const btn = document.querySelector('#btnClear');
        if (!visible(btn) || btn.disabled) return;
        log('Clearing existing filters/rows once before first PIN.');
        btn.click();
        await waitAdaptive(id, 0, 'Clearing filters', T.base, T.max, () => {
            const txtPin = document.querySelector('#txtPin');
            return !isPortalBusy() && (!txtPin || !normStr(txtPin.value));
        });
        if (T.settle > 0) await pause(id, T.settle, 'Filters cleared', 0);
    }

    async function searchByPin(id, pin, T) {
        const input = document.querySelector('#txtPin');
        const search = document.querySelector('#btnSearch');
        if (!input || !search) throw new Error('PIN input or Search button missing.');

        await closeMenu(id, 'before search');
        setNativeValue(input, pin);
        setItem(`PIN ${pin}`, 'Searching', 0);

        const oldGrid = getGrid();
        const ds = oldGrid && oldGrid.dataSource;
        let changed = false;
        const onChange = () => { changed = true; };
        if (ds && typeof ds.bind === 'function') {
            ds.bind('change', onChange);
            ds.bind('requestEnd', onChange);
        }

        try {
            search.click();
            const found = await waitAdaptive(id, 0, 'Waiting for PIN result', T.base, T.max, () => {
                if (isPortalBusy()) return null;
                const rows = gridRows();
                const matches = rows.filter(r => getRowMeta(r).pin === pin || (r.textContent || '').includes(pin));
                const fresh = changed || !oldGrid || getGrid() !== oldGrid;
                if (fresh && matches.length > 0) return matches[0];
                if (fresh && rows.length === 0) return 'empty';
                return null;
            });
            if (!found || found === 'empty') return null;
            if (T.settle > 0) await pause(id, T.settle, 'Confirming row', 0);
            const rowsNow = gridRows();
            return rowsNow.find(r => getRowMeta(r).pin === pin) || rowsNow.find(r => (r.textContent || '').includes(pin)) || null;
        } finally {
            if (ds && typeof ds.unbind === 'function') {
                ds.unbind('change', onChange);
                ds.unbind('requestEnd', onChange);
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
        ['startBtn', 'sheetUploadBtn', 'sheetSyncIssuedBtn', 'sheetFilterIssuedMonthBtn', 'sheetRemoveBtn'].forEach(id => {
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
        const del = readKendoFilter('#ddlbillDelivery');
        if (!del) return null;
        return {
            value: del.value,
            text: del.text,
            isUndelivered: UNDELIVERED_RE.test(del.text)
        };
    }

    function applyPortalDeliveryFilter(onlyUndelivered, targetVal, targetText) {
        const el = document.querySelector('#ddlbillDelivery');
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

    function readPortalIssueDate() {
        const el = document.getElementById('txtPaymentDate');
        if (!el) return { text: '', monthVal: '' };
        try {
            const picker = window.jQuery && window.jQuery(el).data('kendoDatePicker');
            if (picker && typeof picker.value === 'function') {
                const dt = picker.value();
                if (dt instanceof Date && !isNaN(dt.getTime())) {
                    const dd = String(dt.getDate()).padStart(2, '0');
                    const mm = String(dt.getMonth() + 1).padStart(2, '0');
                    return { text: `${dd}/${mm}/${dt.getFullYear()}`, monthVal: String(dt.getMonth() + 1) };
                }
            }
        } catch (e) { /* fall back to raw input value */ }
        const raw = normStr(el.value);
        const m = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (!m) return { text: '', monthVal: '' };
        const dd = m[1].padStart(2, '0');
        const mm = m[2].padStart(2, '0');
        return { text: `${dd}/${mm}/${m[3]}`, monthVal: String(Number(m[2])) };
    }

    function applyPortalIssueDate(ddmmyyyy) {
        const m = String(ddmmyyyy || '').trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (!m) return false;
        const el = document.getElementById('txtPaymentDate');
        if (!el) return false;
        const targetText = `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[3]}`;
        if (readPortalIssueDate().text === targetText) return true;
        let picker = null;
        try {
            picker = window.jQuery && window.jQuery(el).data('kendoDatePicker');
        } catch (e) { picker = null; }
        const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        if (picker && typeof picker.value === 'function') {
            picker.value(dt);
            if (typeof picker.trigger === 'function') picker.trigger('change');
        }
        if (normStr(el.value) !== targetText) {
            setNativeValue(el, targetText);
        }
        return true;
    }

    function formatBulkScopeSummary(localitySummary, issueDateText, onlyUndelivered) {
        const parts = [localitySummary || 'All Localities'];
        if (onlyUndelivered && !/undelivered/i.test(parts[0])) parts.push('Undelivered');
        if (issueDateText) parts.push(`Issue Date: ${issueDateText}`);
        return parts.join(' · ');
    }

    async function captureIssuedPt5Records(opts) {
        const isCancelled = opts.isCancelled || (() => false);
        const onProgress = opts.onProgress || (() => {});
        const now = new Date();
        const hasIssueDate = Boolean(opts.issueDateText);
        const monthVal = hasIssueDate
            ? (opts.issueDateMonth || readPortalIssueDate().monthVal || String(now.getMonth() + 1))
            : String(now.getMonth() + 1);
        const monthDate = new Date(now.getFullYear(), Math.max(0, Number(monthVal) - 1), 1);
        const monthName = monthDate.toLocaleString('en-US', { month: 'long' });

        // Wait briefly for dropdowns on freshly opened background tab
        const startedDd = Date.now();
        while (Date.now() - startedDd < 20000) {
            if (isCancelled()) throw new Error('Sync cancelled.');
            if (document.querySelector('#ddlStatus') && document.querySelector('#ddlMonth') && document.querySelector('#btnSearch')) {
                break;
            }
            await wait(160);
        }
        if (opts.filterScope && (opts.filterScope.localityValue || opts.filterScope.localityText)) {
            onProgress(`Applying filter (${opts.filterScope.summary || 'Locality'})…`);
            await applyCascadeFilterScope(opts.filterScope);
        }
        if (opts.clearSerialRange) {
            ['#txtStart', '#txtEnd', '#txtPin', '#txtSerial', '#txtExSerial'].forEach(sel => {
                const inp = document.querySelector(sel);
                if (inp && normStr(inp.value) !== '') setNativeValue(inp, '');
            });
        }
        const okStatus = applyKendoOrNativeSelect('#ddlStatus', 'PMTI');
        const okMonth = applyKendoOrNativeSelect('#ddlMonth', monthVal);
        if (!okStatus || !okMonth) {
            throw new Error('Could not locate Status or Issue Month filter on SearchIssuedPT10.');
        }
        if (opts.deliveryMode === 'undelivered') {
            applyPortalDeliveryFilter(true);
        } else if (opts.deliveryMode === 'all') {
            applyPortalDeliveryFilter(false);
        }
        if (hasIssueDate) {
            applyPortalIssueDate(opts.issueDateText);
        }
        if (opts.billTypeText) {
            applyKendoSelectByTextOrValue('#ddlType', opts.billTypeText);
        }
        const searchBtn = document.querySelector('#btnSearch');
        if (!searchBtn) throw new Error('Search button (#btnSearch) not found.');
        // Ensure no trailing request from a previous type scan overlaps this search
        const waitIdleStart = Date.now();
        while (isPortalBusy() && Date.now() - waitIdleStart < 8000) {
            if (isCancelled()) throw new Error('Sync cancelled.');
            await wait(120);
        }
        onProgress(`Filtering Issued + ${hasIssueDate ? opts.issueDateText : monthName}${opts.billTypeText ? ' · ' + opts.billTypeText : ''}…`);
        let gridBefore = getGrid();
        let dsBefore = gridBefore && gridBefore.dataSource;
        let searchDone = false;
        let respTotal = null;
        const onEnd = e => {
            searchDone = true;
            if (e && e.response && typeof e.response.Total === 'number') {
                respTotal = e.response.Total;
            }
        };
        if (dsBefore && dsBefore.bind) try { dsBefore.bind('requestEnd', onEnd); } catch (e) {}
        searchBtn.click();
        const startedSearch = Date.now();
        while (Date.now() - startedSearch < 30000) {
            if (isCancelled()) {
                if (dsBefore && dsBefore.unbind) try { dsBefore.unbind('requestEnd', onEnd); } catch (e) {}
                throw new Error('Sync cancelled.');
            }
            const gNow = getGrid();
            const dNow = gNow && gNow.dataSource;
            if (!isPortalBusy() && gNow && dNow && (searchDone || gNow !== gridBefore || Date.now() - startedSearch > 4500)) {
                break;
            }
            await wait(160);
        }
        if (dsBefore && dsBefore.unbind) try { dsBefore.unbind('requestEnd', onEnd); } catch (e) {}
        if (searchDone) await wait(120);

        const grid = await waitForGridLoaded(20000, isCancelled);
        const ds = grid.dataSource;
        let effectiveTotal = respTotal !== null ? respTotal : (Number(ds.total()) || 0);
        if (effectiveTotal === 0) return [];

        const origPageSize = typeof ds.pageSize === 'function' ? (ds.pageSize() || 20) : 20;
        const origPage = typeof ds.page === 'function' ? (ds.page() || 1) : 1;
        const collected = [];
        const seenKeys = new Set();
        const pushBatch = dataList => {
            const arr = dataList && typeof dataList.length === 'number' ? dataList : [];
            let added = 0;
            for (let i = 0; i < arr.length; i++) {
                const rec = toPlainKendoRecord(arr[i]);
                const key = `${rec.pin || rec.Pin || ''}::${rec.PT10Serial || rec.PT5Serial || i}`;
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
                return collected;
            }
        }
        const candidates = [];
        [Math.min(1000, Math.max(origPageSize, effectiveTotal)), 250, 100, 50, origPageSize].forEach(sz => {
            if (sz > 0 && candidates.indexOf(sz) === -1) candidates.push(sz);
        });
        try {
            for (let ci = 0; ci < candidates.length && collected.length < effectiveTotal; ci++) {
                if (isCancelled()) throw new Error('Sync cancelled.');
                const trySize = candidates[ci];
                const isNativeSize = trySize === origPageSize;
                const startPage = collected.length === 0 ? 1 : Math.max(1, Math.floor(collected.length / trySize) + 1);
                const estTotalPages = Math.max(startPage, Math.ceil(effectiveTotal / trySize));
                onProgress(`Loading Issued PT5 (${monthName}, size ${trySize}, p${startPage}/${estTotalPages})…`);
                let firstData = null;
                try {
                    firstData = await loadKendoGridPage(ds, grid, startPage, trySize, 25000, isCancelled, { useNativePage: isNativeSize });
                } catch (err) {
                    if (isCancelled() || ci === candidates.length - 1) throw err;
                    onProgress(`Batch size ${trySize} failed — switching to smaller batch…`);
                    continue;
                }
                if (firstData && typeof firstData._total === 'number' && firstData._total > effectiveTotal) {
                    effectiveTotal = firstData._total;
                }
                const firstLen = firstData ? firstData.length : 0;
                const addedFirst = pushBatch(firstData);
                if (firstLen === 0) {
                    if (ci < candidates.length - 1) {
                        onProgress(`Batch size ${trySize} returned empty — switching to smaller batch…`);
                        continue;
                    }
                    break;
                }
                const actualSize = (startPage === 1 && firstLen > 0 && firstLen < trySize && firstLen < effectiveTotal)
                    ? firstLen
                    : trySize;
                let totalPages = Math.max(startPage, Math.ceil(effectiveTotal / Math.max(1, actualSize)));
                onProgress(`Captured ${collected.length}/${effectiveTotal} Issued PT5 (batch ${actualSize}, p${startPage}/${totalPages})…`);
                if (collected.length >= effectiveTotal) break;
                if (addedFirst === 0 && !isNativeSize && ci < candidates.length - 1) {
                    onProgress(`Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`);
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
                        onProgress(`Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`);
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
                            onProgress(`Batch size ${actualSize} stalled at ${collected.length}/${effectiveTotal} — switching to smaller batch…`);
                            break;
                        }
                        if (!batch || batch.length === 0 || consecutiveZeroAdded >= 2) break;
                    }
                    onProgress(`Captured ${collected.length}/${effectiveTotal} Issued PT5 (batch ${actualSize}, p${p}/${totalPages})…`);
                }
            }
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

    async function runLocalIssuedReconcile(targetMonth, filterScope) {
        const records = await captureIssuedPt5Records({
            isCancelled: () => autoSyncCancelled,
            filterScope: filterScope || (sharedSheet && sharedSheet.filterScope) || readPortalFilterScope(),
            onProgress: label => setAutoSyncStatus(label, '')
        });
        setAutoSyncStatus(`Reconciling ${records.length} Issued PT5 rows…`, '');
        const res = await sendSheetOp('autobrow:uipt-sheet-ingest-issued', {
            fileName: 'PortalAutoSync_IssuedPT5.xlsx',
            records,
            targetMonth: targetMonth || currentYearMonthTag()
        });
        sharedSheet = res.sheet;
        renderSharedSheetUi();
        setPinSource('sheet');
        const st = res.stats || {};
        const msg = `Synced ${records.length} Issued PT5 (${st.targetMonth || currentYearMonthTag()}): ${st.matchedIssuedInSheet ?? 0} matched, ${st.resetToPendingCount ?? 0} reset, ${st.remainingToIssueCount ?? 0} Bal > 0 left.`;
        finishAutoSyncUi(msg, '');
        say(msg, 'ok');
        log(msg, 'success');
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
        const filterScope = (sharedSheet && sharedSheet.filterScope && sharedSheet.filterScope.localityValue)
            ? sharedSheet.filterScope
            : readPortalFilterScope();
        if ((!sharedSheet || !Array.isArray(sharedSheet.rows)) && !filterScope.localityValue) {
            const msg = 'Select a Locality filter first before running Auto Sync Portal.';
            setAutoSyncStatus(msg, 'warn');
            say(msg, 'error');
            log(msg, 'error');
            return;
        }
        autoSyncCancelled = false;
        setAutoSyncUiBusy(true);
        abEmitRunState(true);
        try {
            if (!sharedSheet || !Array.isArray(sharedSheet.rows)) {
                const jobId = `ab_sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                autoSyncActiveJobId = jobId;
                setAutoSyncStatus(`Opening SearchProperty (${filterScope.summary})…`, '');
                await sendSheetOp('autobrow:uipt-autosync-start', {
                    jobId,
                    stage: 'sync_properties',
                    targetMonth: currentYearMonthTag(),
                    originUrl: location.href,
                    targetUrl: 'http://116.0.52.52:82/Property/SearchPropertyETI?ab_autosync=1',
                    filterScope,
                    progressText: 'Opening SearchProperty in background…'
                });
                clearTimeout(autoSyncTimeout);
                autoSyncTimeout = setTimeout(() => {
                    if (autoSyncActiveJobId === jobId) {
                        finishAutoSyncUi('Background SearchProperty sync timed out.', 'err');
                    }
                }, 180000);
                return;
            }
            await runLocalIssuedReconcile(currentYearMonthTag(), filterScope);
        } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            finishAutoSyncUi(msg, autoSyncCancelled ? 'warn' : 'err');
            if (!autoSyncCancelled) {
                say(`Auto Sync error: ${msg}`, 'error');
                log(`Auto Sync error: ${msg}`, 'error');
            }
        }
    }

    async function runBackgroundIssuedSyncWorker(job) {
        if (!job || job.stage !== 'sync_issued') return;
        if (window.__abIssuedAutoSyncClaimed === job.jobId) return;
        window.__abIssuedAutoSyncClaimed = job.jobId;
        abEmitRunState(true);
        const emitUpd = patch => {
            window.dispatchEvent(new CustomEvent('autobrow:uipt-autosync-update', {
                detail: Object.assign({ jobId: job.jobId }, patch)
            }));
        };
        try {
            const records = await captureIssuedPt5Records({
                filterScope: job.filterScope,
                onProgress: label => emitUpd({ progressText: label })
            });
            emitUpd({ progressText: `Reconciling ${records.length} Issued PT5 rows…` });
            const res = await sendSheetOp('autobrow:uipt-sheet-ingest-issued', {
                fileName: 'PortalAutoSync_IssuedPT5.xlsx',
                records,
                targetMonth: job.targetMonth || currentYearMonthTag()
            });
            emitUpd({
                stage: 'done',
                issuedCount: records.length,
                stats: res.stats,
                progressText: 'Sync complete.'
            });
            abEmitRunState(false);
            setTimeout(() => {
                window.dispatchEvent(new CustomEvent('autobrow:close-autosync-tab'));
            }, 250);
        } catch (err) {
            emitUpd({
                stage: 'error',
                error: err && err.message ? err.message : String(err),
                progressText: err && err.message ? err.message : 'Issued PT5 sync failed.'
            });
            abEmitRunState(false);
            setTimeout(() => {
                window.dispatchEvent(new CustomEvent('autobrow:close-autosync-tab'));
            }, 1000);
        }
    }

    function getEligibleSheetPrintRows(sheet, onlyIssued, includeRetry) {
        if (!sheet || !Array.isArray(sheet.rows)) return [];
        return sheet.rows.filter(r => {
            if (onlyIssued && r.challanIssuedStatus !== 'Issued') return false;
            if (r.challanPrintedStatus === 'Printed') return false;
            if (!includeRetry && r.challanPrintedStatus !== '') return false;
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

    function currentYearMonthTag() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    function applyKendoOrNativeSelect(selector, value) {
        const el = document.querySelector(selector);
        if (!el) return false;
        try {
            const widget = window.jQuery && window.jQuery(el).data('kendoDropDownList');
            if (widget) {
                widget.value(value);
                widget.trigger('change');
                return true;
            }
        } catch (e) { /* fall back to native */ }
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    function applyKendoSelectByTextOrValue(selector, target) {
        const el = document.querySelector(selector);
        if (!el || !target) return false;
        const want = String(target).replace(/\s+/g, ' ').trim();
        const wantLower = want.toLowerCase();
        try {
            const jq = window.jQuery && window.jQuery(el);
            const w = jq && (jq.data('kendoDropDownList') || jq.data('kendoComboBox'));
            if (w && w.dataSource && typeof w.dataSource.data === 'function') {
                const items = w.dataSource.data();
                const vf = (w.options && w.options.dataValueField) || 'value';
                const tf = (w.options && w.options.dataTextField) || 'text';
                for (let i = 0; i < items.length; i++) {
                    const it = items[i];
                    const iv = String(it[vf] ?? '').trim();
                    const itxt = String(it[tf] ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
                    if (iv === want || itxt === wantLower) {
                        w.value(iv);
                        if (typeof w.trigger === 'function') w.trigger('change');
                        return true;
                    }
                }
            }
        } catch (e) { /* fall back to native */ }
        if (el.tagName === 'SELECT' && el.options) {
            for (let i = 0; i < el.options.length; i++) {
                const opt = el.options[i];
                const ov = String(opt.value ?? '').trim();
                const ot = String(opt.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
                if (ov === want || ot === wantLower) {
                    el.value = ov;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    return true;
                }
            }
        }
        return false;
    }

    // =====================================================
    // MODE: BULK 50 (RANGE OF SERIAL + PRINT GRID DATA)
    // =====================================================

    function parseSerialBucket(rawValue) {
        const raw = String(rawValue ?? '').trim();
        const match = raw.match(/^(\d+)(.*)$/);
        if (!match) return null;
        const serial = parseInt(match[1], 10);
        if (!Number.isSafeInteger(serial)) return null;
        return { serial, isSuffixed: match[2].trim().length > 0, raw };
    }

    function computeSerialRangeBatches(records, maxBatchSize) {
        const limit = Math.max(5, Math.min(50, Math.floor(Number(maxBatchSize) || 50)));
        const list = Array.isArray(records) ? records : [];
        const countsBySerial = new Map();
        const suffixedBySerial = new Map();
        const fallbackPins = [];
        const seenFallbackKeys = new Set();
        let totalNumbered = 0;
        let suffixedCount = 0;
        let unnumberedCount = 0;

        for (let i = 0; i < list.length; i++) {
            const r = list[i];
            const rawVal = (r && (r.Existing_serial != null ? r.Existing_serial : (r.ExistingSerial != null ? r.ExistingSerial : r['Existing Serial']))) ?? '';
            const parsed = parseSerialBucket(rawVal);
            if (!parsed) {
                unnumberedCount++;
                const pin = normStr(r && (r.pin || r.Pin || r.PIN));
                const rawSerial = String(rawVal ?? '').trim();
                if (pin) {
                    const key = `${pin}::${rawSerial}`;
                    if (!seenFallbackKeys.has(key)) {
                        seenFallbackKeys.add(key);
                        fallbackPins.push({ pin, serial: rawSerial });
                    }
                }
                continue;
            }
            countsBySerial.set(parsed.serial, (countsBySerial.get(parsed.serial) || 0) + 1);
            totalNumbered++;
            if (parsed.isSuffixed) {
                suffixedBySerial.set(parsed.serial, (suffixedBySerial.get(parsed.serial) || 0) + 1);
                suffixedCount++;
            }
        }

        const sortedSerials = Array.from(countsBySerial.keys()).sort((a, b) => a - b);
        const batches = [];
        let current = null;

        for (let i = 0; i < sortedSerials.length; i++) {
            const serial = sortedSerials[i];
            const cnt = countsBySerial.get(serial) || 0;
            const suf = suffixedBySerial.get(serial) || 0;
            if (current && !current.oversized && current.count + cnt <= limit) {
                current.endSerial = serial;
                current.count += cnt;
                current.suffixedCount = (current.suffixedCount || 0) + suf;
            } else {
                current = {
                    index: batches.length + 1,
                    kind: 'range',
                    startSerial: serial,
                    endSerial: serial,
                    count: cnt,
                    oversized: cnt > limit,
                    suffixedCount: suf,
                    status: 'pending'
                };
                batches.push(current);
            }
        }

        return {
            batches,
            totalRecords: list.length,
            totalNumbered,
            suffixedCount,
            unnumberedCount,
            fallbackPins,
            maxBatchSize: limit
        };
    }

    function billTypeMeta(billType) {
        const s = String(billType || '').trim().toLowerCase();
        if (s.includes('combined')) return BULK_BILL_TYPES[1];
        if (s.includes('arrear')) return BULK_BILL_TYPES[2];
        return BULK_BILL_TYPES[0];
    }

    function renderBulkTypePills() {
        const wrap = $('bulkTypePills');
        const countEl = $('bulkTypeCount');
        if (!wrap) return;
        const allSelected = BULK_BILL_TYPES.every(t => selectedBulkTypes.indexOf(t.value) !== -1);
        const busy = phase === 'running' || bulkScanning;
        wrap.querySelectorAll('button[data-type]').forEach(btn => {
            const val = btn.dataset.type;
            const active = val === 'ALL' ? allSelected : selectedBulkTypes.indexOf(val) !== -1;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
            btn.disabled = busy;
        });
        if (countEl) {
            if (allSelected) countEl.textContent = 'All 3';
            else if (selectedBulkTypes.length === 1) countEl.textContent = billTypeMeta(selectedBulkTypes[0]).short;
            else countEl.textContent = `${selectedBulkTypes.length} types`;
        }
    }

    function renderBulkDeliveryPills() {
        const wrap = $('bulkDeliveryPills');
        const stateEl = $('bulkDeliveryState');
        if (!wrap) return;
        const busy = phase === 'running' || bulkScanning;
        wrap.querySelectorAll('button[data-delivery]').forEach(btn => {
            const isUndel = btn.dataset.delivery === 'undelivered';
            const active = isUndel ? bulkOnlyUndelivered : !bulkOnlyUndelivered;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
            btn.disabled = busy;
        });
        if (stateEl) stateEl.textContent = bulkOnlyUndelivered ? 'Undelivered' : 'All';
    }

    function saveBulkPlan() {
        try {
            if (bulkPlan) store.set(KEYS.bulkBatches, bulkPlan);
            else localStorage.removeItem(KEYS.bulkBatches);
        } catch (e) { /* ignore */ }
    }

    function setBulkScanStatus(text, kind) {
        const el = $('bulkScanStatus');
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

    function renderBulk50Ui() {
        renderBulkTypePills();
        renderBulkDeliveryPills();
        const badge = $('bulkScopeBadge');
        const meta = $('bulkPlanMeta');
        const listEl = $('bulkBatchList');
        const foot = $('bulkFoot');
        if (!badge || !meta || !listEl || !foot) return;

        const liveScope = readPortalFilterScope();
        const liveIssueDate = readPortalIssueDate();
        const locSummary = liveScope.localityValue
            ? `Locality: ${liveScope.localityText}`
            : (bulkPlan && bulkPlan.localitySummary ? bulkPlan.localitySummary : 'All Localities');
        const dateSummary = liveIssueDate.text || (bulkPlan && bulkPlan.issueDate ? bulkPlan.issueDate : '');
        const undelActive = bulkOnlyUndelivered || Boolean(liveScope.onlyUndelivered) || Boolean(bulkPlan && bulkPlan.onlyUndelivered);
        badge.textContent = formatBulkScopeSummary(locSummary, dateSummary, undelActive);

        if (!bulkPlan || !Array.isArray(bulkPlan.batches) || bulkPlan.batches.length === 0) {
            meta.textContent = 'No serial ranges scanned yet. Select a Locality (required), choose type/delivery filters, and click Scan Serial Ranges.';
            meta.classList.add('empty');
            listEl.hidden = true;
            listEl.replaceChildren();
            foot.hidden = true;
            return;
        }

        const batches = bulkPlan.batches;
        const doneCount = batches.filter(b => b.status === 'done').length;
        const totalCovered = bulkPlan.totalNumbered + (bulkPlan.fallbackPinCount || 0);
        const parts = [
            `${totalCovered} challans`,
            `${batches.length} batch${batches.length === 1 ? '' : 'es'} (≤${bulkPlan.maxBatch || 50})`,
            `${doneCount}/${batches.length} done`
        ];
        if (Array.isArray(bulkPlan.byType) && bulkPlan.byType.length > 0) {
            const typeParts = bulkPlan.byType
                .filter(t => t.totalNumbered > 0 || t.batchCount > 0)
                .map(t => `${billTypeMeta(t.billType).short.slice(0, 3)}: ${t.totalNumbered + (t.fallbackPinCount || 0)} (${t.batchCount})`);
            if (typeParts.length > 0) parts.push(typeParts.join(' · '));
        } else if (bulkPlan.billType) {
            parts.push(billTypeMeta(bulkPlan.billType).short);
        }
        parts.push(formatBulkScopeSummary(bulkPlan.localitySummary || 'All Localities', bulkPlan.issueDate || '', Boolean(bulkPlan.onlyUndelivered)));
        if (bulkPlan.suffixedCount > 0) {
            parts.push(`incl. ${bulkPlan.suffixedCount} suffixed`);
        }
        if (bulkPlan.fallbackPinCount > 0) {
            parts.push(`${bulkPlan.fallbackPinCount} PIN fallback`);
        }
        const missedNoPin = Math.max(0, (bulkPlan.unnumberedCount || 0) - (bulkPlan.fallbackPinCount || 0));
        if (missedNoPin > 0) {
            parts.push(`${missedNoPin} no-PIN skipped`);
        }
        if (bulkPlan.monthTag && bulkPlan.monthTag !== currentYearMonthTag()) {
            parts.push(`scanned ${bulkPlan.monthTag} — rescan`);
        }
        meta.textContent = parts.join(' · ');
        meta.classList.remove('empty');

        listEl.replaceChildren();
        const busy = phase === 'running' || bulkScanning;
        batches.forEach((b, idx) => {
            const tMeta = billTypeMeta(b.billType || bulkPlan.billType);
            const isFallback = b.kind === 'pin-fallback';
            const row = document.createElement('div');
            row.className = 'bulk-row' + (b.status === 'done' ? ' done' : b.status === 'error' ? ' error' : '');

            const info = document.createElement('div');
            info.className = 'bulk-info';

            const head = document.createElement('div');
            head.className = 'bulk-head';

            const typeBadge = document.createElement('span');
            typeBadge.className = 'btype ' + (b.billTypeCls || tMeta.cls);
            typeBadge.textContent = b.billTypeShort || tMeta.short;

            const rangeEl = document.createElement('span');
            rangeEl.className = 'bulk-range';
            rangeEl.textContent = isFallback
                ? `#${b.index} · Special PINs (${b.count})`
                : `#${b.index} · ${b.startSerial}–${b.endSerial} (${b.count})`;

            head.append(typeBadge, rangeEl);

            const subEl = document.createElement('span');
            subEl.className = 'bulk-sub';
            if (b.oversized) {
                subEl.textContent = b.note || 'Exceeds 50 cap (same serial)';
            } else if (b.status === 'done') {
                subEl.textContent = b.note ? `Done · ${b.note}` : 'Done';
            } else if (b.status === 'error') {
                subEl.textContent = b.note ? `Error · ${b.note}` : 'Error';
            } else if (isFallback) {
                const sample = (b.fallbackPins || [])
                    .slice(0, 3)
                    .map(fp => fp.serial || 'blank')
                    .join(', ');
                subEl.textContent = sample ? `Pending · PIN print (${sample})` : 'Pending · PIN print';
            } else {
                subEl.textContent = b.suffixedCount > 0
                    ? `Pending · incl. ${b.suffixedCount} suffixed`
                    : 'Pending';
            }

            info.append(head, subEl);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'bulk-btn' + (b.status === 'done' ? ' reprint' : '');
            btn.dataset.batchIdx = String(idx);
            btn.textContent = b.status === 'done' ? 'Reprint' : 'Print';
            btn.disabled = busy;

            row.append(info, btn);
            listEl.appendChild(row);
        });

        listEl.hidden = false;
        foot.hidden = false;
    }

    async function scanBulk50Ranges() {
        if (activeRun) return;
        if (bulkScanning) {
            bulkScanCancelled = true;
            setBulkScanStatus('Cancelling scan…', 'warn');
            return;
        }
        const typesToScan = BULK_BILL_TYPES.filter(t => selectedBulkTypes.indexOf(t.value) !== -1);
        if (typesToScan.length === 0) {
            say('Select at least one challan type first.', 'error');
            return;
        }
        const maxBatch = Math.max(5, Math.min(50, parseInt($('bulkMaxBatch').value, 10) || 50));
        $('bulkMaxBatch').value = String(maxBatch);
        const scope = readPortalFilterScope();
        if (!scope.localityValue) {
            const errMsg = 'Select a Locality filter first before scanning Bulk 50.';
            setBulkScanStatus(errMsg, 'err');
            say(errMsg, 'error');
            log('Locality not selected — please select a Locality first.', 'error');
            return;
        }
        const onlyUndelivered = bulkOnlyUndelivered || Boolean(scope.onlyUndelivered);
        const issueDate = readPortalIssueDate();

        bulkScanning = true;
        bulkScanCancelled = false;
        const btn = $('bulkScanBtn');
        btn.textContent = 'Cancel Scan';
        btn.className = 'sbtn danger sync';
        $('startBtn').disabled = true;
        $('sheetAutoSyncBtn').disabled = true;
        abEmitRunState(true);
        renderBulk50Ui();
        setBulkScanStatus(`Scanning ${plural(typesToScan.length, 'type')}${onlyUndelivered ? ' · Undelivered' : ''}${issueDate.text ? ' · ' + issueDate.text : ''} (${typesToScan.map(t => t.short).join(', ')})…`, '');

        try {
            const allBatches = [];
            const byType = [];
            let totalRecords = 0;
            let totalNumbered = 0;
            let suffixedCount = 0;
            let unnumberedCount = 0;
            let fallbackPinCount = 0;

            for (let ti = 0; ti < typesToScan.length; ti++) {
                if (bulkScanCancelled) throw new Error('Sync cancelled.');
                const bt = typesToScan[ti];
                setBulkScanStatus(`[${ti + 1}/${typesToScan.length} · ${bt.short}] Searching…`, '');
                const records = await captureIssuedPt5Records({
                    clearSerialRange: true,
                    billTypeText: bt.value,
                    skipRestorePage: true,
                    filterScope: scope,
                    deliveryMode: onlyUndelivered ? 'undelivered' : 'all',
                    issueDateText: issueDate.text,
                    issueDateMonth: issueDate.monthVal,
                    isCancelled: () => bulkScanCancelled,
                    onProgress: txt => setBulkScanStatus(`[${bt.short}] ${txt}`, '')
                });
                const res = computeSerialRangeBatches(records, maxBatch);
                totalRecords += res.totalRecords;
                totalNumbered += res.totalNumbered;
                suffixedCount += res.suffixedCount;
                unnumberedCount += res.unnumberedCount;

                let typeBatchCount = 0;
                for (let bi = 0; bi < res.batches.length; bi++) {
                    const b = res.batches[bi];
                    allBatches.push(Object.assign({}, b, {
                        index: allBatches.length + 1,
                        billType: bt.value,
                        billTypeShort: bt.short,
                        billTypeCls: bt.cls
                    }));
                    typeBatchCount++;
                }

                if (res.fallbackPins.length > 0) {
                    const taggedFallback = res.fallbackPins.map(fp => ({
                        pin: fp.pin,
                        serial: fp.serial,
                        billType: bt.value,
                        billTypeShort: bt.short
                    }));
                    fallbackPinCount += taggedFallback.length;
                    allBatches.push({
                        index: allBatches.length + 1,
                        kind: 'pin-fallback',
                        startSerial: 0,
                        endSerial: 0,
                        count: taggedFallback.length,
                        oversized: false,
                        status: 'pending',
                        billType: bt.value,
                        billTypeShort: bt.short,
                        billTypeCls: bt.cls,
                        fallbackPins: taggedFallback
                    });
                    typeBatchCount++;
                }

                byType.push({
                    billType: bt.value,
                    billTypeShort: bt.short,
                    totalRecords: res.totalRecords,
                    totalNumbered: res.totalNumbered,
                    suffixedCount: res.suffixedCount,
                    unnumberedCount: res.unnumberedCount,
                    fallbackPinCount: res.fallbackPins.length,
                    batchCount: typeBatchCount
                });
            }

            bulkPlan = {
                scannedAt: Date.now(),
                monthTag: currentYearMonthTag(),
                localityValue: scope.localityValue || '',
                localityText: scope.localityText || '',
                localitySummary: scope.localityValue ? `Locality: ${scope.localityText}` : 'All Localities',
                onlyUndelivered,
                issueDate: issueDate.text || '',
                issueDateMonth: issueDate.monthVal || '',
                selectedTypes: typesToScan.map(t => t.value),
                byType,
                maxBatch,
                totalRecords,
                totalNumbered,
                suffixedCount,
                unnumberedCount,
                fallbackPinCount,
                batches: allBatches
            };
            saveBulkPlan();

            const totalCovered = totalNumbered + fallbackPinCount;
            const breakdown = byType
                .filter(t => t.totalNumbered > 0 || t.batchCount > 0)
                .map(t => `${t.billTypeShort}: ${t.totalNumbered + (t.fallbackPinCount || 0)} (${t.batchCount})`)
                .join(', ');
            const extras = [];
            if (onlyUndelivered) extras.push('Undelivered');
            if (issueDate.text) extras.push(`Issue Date ${issueDate.text}`);
            if (suffixedCount > 0) extras.push(`incl. ${suffixedCount} suffixed`);
            if (fallbackPinCount > 0) extras.push(`${fallbackPinCount} PIN fallback`);
            const missedNoPin = Math.max(0, unnumberedCount - fallbackPinCount);
            if (missedNoPin > 0) extras.push(`${missedNoPin} no-PIN skipped`);
            const msg = allBatches.length
                ? `Ready: ${totalCovered} challans in ${plural(allBatches.length, 'batch')} (≤${maxBatch})${breakdown ? ' — ' + breakdown : ''}${extras.length ? ' · ' + extras.join(' · ') : ''}.`
                : `No printable challans found across ${plural(typesToScan.length, 'type')} (${totalRecords} rows scanned).`;
            setBulkScanStatus(msg, allBatches.length ? '' : 'warn');
            say(msg, allBatches.length ? 'ok' : 'warn');
            log(msg, allBatches.length ? 'success' : 'warning');
        } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            setBulkScanStatus(msg, bulkScanCancelled ? 'warn' : 'err');
            if (!bulkScanCancelled) {
                say(`Bulk scan error: ${msg}`, 'error');
                log(`Bulk scan error: ${msg}`, 'error');
            }
        } finally {
            bulkScanning = false;
            bulkScanCancelled = false;
            btn.textContent = 'Scan Serial Ranges';
            btn.className = 'sbtn pri sync';
            btn.disabled = phase === 'running';
            $('startBtn').disabled = false;
            $('sheetAutoSyncBtn').disabled = false;
            abEmitRunState(false);
            renderBulk50Ui();
        }
    }

    function startBulk50(singleIdx) {
        if (!bulkPlan || !Array.isArray(bulkPlan.batches) || bulkPlan.batches.length === 0) {
            say('Click Scan Serial Ranges first.', 'error');
            return;
        }
        const liveLoc = readPortalFilterScope().localityValue;
        if (!bulkPlan.localityValue && !liveLoc) {
            const errMsg = 'Select a Locality filter first and re-scan before printing Bulk 50.';
            say(errMsg, 'error');
            log('Locality not selected — please select a Locality first.', 'error');
            return;
        }
        const indices = typeof singleIdx === 'number'
            ? [singleIdx]
            : bulkPlan.batches.map((b, i) => (b.status !== 'done' ? i : -1)).filter(i => i >= 0);

        if (!indices.length) {
            say('All scanned Bulk 50 batches are already printed.', 'ok');
            return;
        }
        V.done = 0;
        V.total = indices.length;
        bulkPrintedChallans = 0;
        bulkBatchesLeft = indices.length;
        refreshStats();
        say('');
        const T = timing();
        const label = typeof singleIdx === 'number'
            ? `batch #${bulkPlan.batches[singleIdx].index} (${billTypeMeta(bulkPlan.batches[singleIdx].billType || bulkPlan.billType).short})`
            : plural(indices.length, 'pending batch');
        log(`STARTED Bulk 50: ${label} (${formatBulkScopeSummary(bulkPlan.localitySummary || 'All Localities', bulkPlan.issueDate || '', Boolean(bulkPlan.onlyUndelivered))}).`, 'success');
        runBulk50Batches(beginRun(), indices, T);
    }

    async function runBulk50Batches(id, indices, T) {
        let errorCount = 0;
        let currentAppliedType = '';
        try {
            setItem('Applying filters', formatBulkScopeSummary(bulkPlan.localitySummary || 'All Localities', bulkPlan.issueDate || '', Boolean(bulkPlan.onlyUndelivered)), 0);
            if (bulkPlan.localityValue || bulkPlan.localityText) {
                await applyCascadeFilterScope({
                    localityValue: bulkPlan.localityValue,
                    localityText: bulkPlan.localityText
                });
            }
            const monthVal = bulkPlan.issueDateMonth || String(new Date().getMonth() + 1);
            if (!applyKendoOrNativeSelect('#ddlStatus', 'PMTI')) {
                throw new Error('Could not set Status to Issued (#ddlStatus).');
            }
            if (!applyKendoOrNativeSelect('#ddlMonth', monthVal)) {
                throw new Error('Could not set Issue Month (#ddlMonth).');
            }
            applyPortalDeliveryFilter(Boolean(bulkPlan.onlyUndelivered));
            if (bulkPlan.issueDate) {
                applyPortalIssueDate(bulkPlan.issueDate);
            }
            ['#txtPin', '#txtSerial', '#txtExSerial'].forEach(sel => {
                const inp = document.querySelector(sel);
                if (inp && normStr(inp.value) !== '') setNativeValue(inp, '');
            });

            const startInput = document.getElementById('txtStart');
            const endInput = document.getElementById('txtEnd');
            const searchBtn = document.getElementById('btnSearch');
            if (!startInput || !endInput || !searchBtn) {
                throw new Error('Serial range inputs (#txtStart/#txtEnd) or #btnSearch not found.');
            }

            for (let k = 0; k < indices.length; k++) {
                chk(id);
                const bIdx = indices[k];
                const batch = bulkPlan.batches[bIdx];
                if (!batch) continue;
                const batchType = batch.billType || bulkPlan.billType || 'Current Year Bill';
                const batchShort = batch.billTypeShort || billTypeMeta(batchType).short;
                const isFallback = batch.kind === 'pin-fallback';
                const label = isFallback
                    ? `Batch #${batch.index} · ${batchShort} Special PINs`
                    : `Batch #${batch.index} · ${batchShort} (${batch.startSerial}–${batch.endSerial})`;

                if (batchType !== currentAppliedType) {
                    setItem(label, `Selecting ${batchShort}`, 0);
                    applyKendoSelectByTextOrValue('#ddlType', batchType);
                    currentAppliedType = batchType;
                    await pause(id, 150, `Selected ${batchShort}`, 0);
                }

                applyPortalDeliveryFilter(Boolean(bulkPlan.onlyUndelivered));
                if (bulkPlan.issueDate) {
                    applyPortalIssueDate(bulkPlan.issueDate);
                }

                const waitIdleStart = Date.now();
                while (isPortalBusy() && Date.now() - waitIdleStart < 8000) {
                    chk(id);
                    await wait(120);
                }

                if (isFallback) {
                    const fallbackList = Array.isArray(batch.fallbackPins) ? batch.fallbackPins : [];
                    if (normStr(startInput.value) !== '') setNativeValue(startInput, '');
                    if (normStr(endInput.value) !== '') setNativeValue(endInput, '');

                    let okPins = 0;
                    let missPins = 0;
                    for (let fi = 0; fi < fallbackList.length; fi++) {
                        chk(id);
                        const fp = fallbackList[fi];
                        const pLabel = `${label} (${fi + 1}/${fallbackList.length})`;
                        setItem(pLabel, `PIN ${fp.pin}`, 1);
                        const row = await searchByPin(id, fp.pin, T);
                        if (!row) {
                            missPins++;
                            log(`${pLabel}: PIN ${fp.pin} (${fp.serial || 'blank'}) not found.`, 'warning');
                        } else {
                            const meta = getRowMeta(row);
                            if (!meta.pin) meta.pin = fp.pin;
                            const res = await triggerRowAction(id, row, meta, 'print', T, `PIN ${fp.pin}`);
                            if (res.ok) {
                                okPins++;
                            } else {
                                missPins++;
                                log(`${pLabel}: ${res.reason}.`, 'warning');
                            }
                        }
                        if (fi < fallbackList.length - 1 && T.gap > 0) {
                            await pause(id, T.gap, 'Next special PIN', 3);
                        }
                    }

                    const pinInp = document.getElementById('txtPin');
                    if (pinInp && normStr(pinInp.value) !== '') setNativeValue(pinInp, '');

                    if (okPins > 0) {
                        batch.status = 'done';
                        batch.note = missPins > 0 ? `${okPins} printed, ${missPins} missed` : `${okPins} printed via PIN`;
                        V.done++;
                        bulkPrintedChallans += okPins;
                        log(`${label}: printed ${okPins}/${fallbackList.length} special unit(s) via PIN.`, 'success');
                    } else {
                        batch.status = 'error';
                        batch.note = `0/${fallbackList.length} printed`;
                        errorCount++;
                        log(`${label}: 0/${fallbackList.length} special units printed.`, 'warning');
                    }
                    bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                    saveBulkPlan();
                    renderBulk50Ui();
                    refreshStats();
                    paint();
                    if (k < indices.length - 1 && T.gap > 0) {
                        await pause(id, Math.max(T.gap, 1000), 'Next batch', 3);
                    }
                    continue;
                }

                const pinInpClear = document.getElementById('txtPin');
                if (pinInpClear && normStr(pinInpClear.value) !== '') setNativeValue(pinInpClear, '');

                setItem(label, 'Searching serial range', 1);
                setNativeValue(startInput, String(batch.startSerial));
                setNativeValue(endInput, String(batch.endSerial));

                const oldGrid = getGrid();
                const ds = oldGrid && oldGrid.dataSource;
                let searchEnded = false;
                const onReqEnd = () => { searchEnded = true; };
                if (ds && typeof ds.bind === 'function') {
                    try { ds.bind('requestEnd', onReqEnd); } catch (e) {}
                }
                try {
                    searchBtn.click();
                    await waitAdaptive(id, 1, 'Loading serial range', T.base, T.max, () => {
                        if (isPortalBusy()) return false;
                        return searchEnded || getGrid() !== oldGrid;
                    });
                } finally {
                    if (ds && typeof ds.unbind === 'function') {
                        try { ds.unbind('requestEnd', onReqEnd); } catch (e) {}
                    }
                }

                await pause(id, Math.max(120, T.settle), 'Checking row count', 1);

                const liveGrid = getGrid();
                const liveTotal = Number(liveGrid && liveGrid.dataSource && typeof liveGrid.dataSource.total === 'function'
                    ? liveGrid.dataSource.total()
                    : 0) || gridRows().length;

                if (liveTotal === 0) {
                    batch.status = 'error';
                    batch.note = '0 rows matched';
                    errorCount++;
                    bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                    saveBulkPlan();
                    renderBulk50Ui();
                    refreshStats();
                    paint();
                    log(`${label}: 0 rows matched. Marked error.`, 'warning');
                    continue;
                }
                if (liveTotal > 50) {
                    batch.status = 'error';
                    batch.note = `${liveTotal} rows (>50 cap)`;
                    errorCount++;
                    bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                    saveBulkPlan();
                    renderBulk50Ui();
                    refreshStats();
                    paint();
                    log(`${label}: ${liveTotal} rows exceed the 50-challan bulk PDF cap. Marked error.`, 'warning');
                    continue;
                }

                const printDataBtn = await waitAdaptive(id, 2, 'Waiting for Print Grid Data', Math.min(T.base, 6000), T.max, () => {
                    const el = document.getElementById('btnPrintData');
                    return el && visible(el) ? el : null;
                });
                if (!printDataBtn) {
                    batch.status = 'error';
                    batch.note = '#btnPrintData unavailable — check Challan Type';
                    errorCount++;
                    bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                    saveBulkPlan();
                    renderBulk50Ui();
                    refreshStats();
                    paint();
                    log(`${label}: #btnPrintData unavailable — check Challan Type.`, 'warning');
                    continue;
                }

                setItem(label, `Opening bulk PDF (${liveTotal})`, 2);
                printDataBtn.click();

                const okBtn = await waitAdaptive(id, 2, 'Waiting for bulk due-date modal', Math.min(T.base, 8000), T.max, findBulkDueDateOkButton);
                if (!okBtn) {
                    batch.status = 'error';
                    batch.note = 'Bulk due-date modal did not appear';
                    errorCount++;
                    bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                    saveBulkPlan();
                    renderBulk50Ui();
                    refreshStats();
                    paint();
                    log(`${label}: bulk due-date modal did not appear.`, 'warning');
                    continue;
                }

                const customDue = normStr($('printDueDate').value);
                if (customDue) applyBulkModalDueDate(customDue);
                if (T.settle > 0) await pause(id, T.settle, customDue ? 'Setting due date' : 'Confirming Bulk Ok', 2);
                okBtn.click();
                await waitAdaptive(id, 2, 'Triggering bulk PDF download', Math.min(T.base, 8000), T.max, () => {
                    const m = document.getElementById('modal_DueDateBulk');
                    return (!m || !visible(m)) && !isPortalBusy();
                });

                batch.status = 'done';
                batch.note = `${liveTotal} challans${customDue ? ' · due ' + customDue : ''}`;
                V.done++;
                bulkPrintedChallans += liveTotal;
                bulkBatchesLeft = Math.max(0, bulkBatchesLeft - 1);
                saveBulkPlan();
                renderBulk50Ui();
                refreshStats();
                paint();
                log(`${label}: bulk PDF triggered (${liveTotal} challans${customDue ? ', due ' + customDue : ''}).`, 'success');

                if (k < indices.length - 1) {
                    await pause(id, Math.max(T.gap, 1500), 'Next bulk PDF', 3);
                }
            }

            const summary = errorCount === 0
                ? `Bulk 50 finished: ${plural(V.done, 'batch')} (${bulkPrintedChallans} challans) triggered.`
                : `Bulk 50 finished: ${V.done} done (${bulkPrintedChallans} challans), ${errorCount} error(s).`;
            endRun('done', summary, errorCount ? 'warn' : 'ok');
        } catch (error) {
            failRun(id, error, 'Bulk 50: ');
        }
    }

    async function filterIssuedCurrentMonth() {
        if (activeRun) return;
        const now = new Date();
        const monthVal = String(now.getMonth() + 1);
        const monthName = now.toLocaleString('en-US', { month: 'long' });
        const pageScope = readPortalFilterScope();
        if (!pageScope.localityValue && sharedSheet && sharedSheet.filterScope && (sharedSheet.filterScope.localityValue || sharedSheet.filterScope.localityText)) {
            await applyCascadeFilterScope(sharedSheet.filterScope);
        }
        const okStatus = applyKendoOrNativeSelect('#ddlStatus', 'PMTI');
        const okMonth = applyKendoOrNativeSelect('#ddlMonth', monthVal);
        if (!okStatus || !okMonth) {
            say('Could not locate Status or Issue Month filter on this page.', 'error');
            return;
        }
        const searchBtn = document.querySelector('#btnSearch');
        if (!searchBtn) {
            say('Search button (#btnSearch) not found.', 'error');
            return;
        }
        searchBtn.click();
        const activeScope = readPortalFilterScope();
        const scopeNote = activeScope.summary !== 'All Localities' ? ` (${activeScope.summary})` : '';
        const msg = `Filtered Issued + ${monthName}${scopeNote}.`;
        say(msg, 'ok');
        log(msg, 'success');
    }

    function renderSharedSheetUi() {
        const meta = $('sheetMeta');
        const scopeBadge = $('sheetScopeBadge');
        const monthNote = $('sheetMonthNote');
        const stats = $('sheetStats');
        const uploadBtn = $('sheetUploadBtn');
        const syncIssuedBtn = $('sheetSyncIssuedBtn');
        const expXlsx = $('sheetExportXlsx');
        const expCsv = $('sheetExportCsv');
        const rmBtn = $('sheetRemoveBtn');
        const issuedWrap = $('sheetOnlyIssuedWrap');
        const retryWrap = $('sheetRetryWrap');

        if (!sharedSheet || !Array.isArray(sharedSheet.rows)) {
            const liveScope = readPortalFilterScope();
            if (scopeBadge) {
                scopeBadge.hidden = liveScope.summary === 'All Localities';
                scopeBadge.textContent = liveScope.summary === 'All Localities' ? '' : liveScope.summary;
            }
            meta.textContent = 'No shared sheet loaded. Upload SearchPropertyRecords.xlsx or CSV.';
            meta.classList.add('empty');
            monthNote.hidden = true;
            monthNote.textContent = '';
            stats.hidden = true;
            stats.replaceChildren();
            uploadBtn.textContent = 'Upload Sheet';
            syncIssuedBtn.hidden = true;
            expXlsx.hidden = true;
            expCsv.hidden = true;
            rmBtn.hidden = true;
            issuedWrap.hidden = true;
            retryWrap.hidden = true;
            return;
        }

        if (scopeBadge) {
            const scopeText = sharedSheet.filterScope && sharedSheet.filterScope.summary
                ? sharedSheet.filterScope.summary
                : readPortalFilterScope().summary;
            scopeBadge.textContent = scopeText;
            scopeBadge.hidden = false;
        }

        const rows = sharedSheet.rows;
        const onlyIssued = $('sheetOnlyIssued').checked;
        const issuedInSheet = rows.filter(r => r.challanIssuedStatus === 'Issued').length;
        const printedCount = rows.filter(r => r.challanPrintedStatus === 'Printed').length;
        const pendingPrint = getEligibleSheetPrintRows(sharedSheet, onlyIssued, false).length;
        const retryCount = rows.filter(r => r.challanPrintedStatus === 'Skipped' || r.challanPrintedStatus === 'Error').length;

        meta.textContent = `${sharedSheet.fileName} (${rows.length} rows)`;
        meta.classList.remove('empty');
        const thisMonth = currentYearMonthTag();
        if (sharedSheet.issuedMonthTag === thisMonth) {
            monthNote.textContent = `Issued synced: ${thisMonth} (${sharedSheet.issuedSyncMatchedCount ?? issuedInSheet} matched)`;
            monthNote.className = 'sheet-month ok';
        } else if (sharedSheet.issuedMonthTag) {
            monthNote.textContent = `Synced for ${sharedSheet.issuedMonthTag} — sync ${thisMonth} Issued PT5`;
            monthNote.className = 'sheet-month warn';
        } else {
            monthNote.textContent = `Not synced for ${thisMonth} — export & Sync Issued`;
            monthNote.className = 'sheet-month warn';
        }
        monthNote.hidden = false;
        stats.replaceChildren();
        addStatCell(stats, 'Issued', issuedInSheet);
        addStatCell(stats, 'Printed', printedCount);
        addStatCell(stats, 'Pending', pendingPrint);
        addStatCell(stats, 'Err/Skip', retryCount);
        stats.hidden = false;
        uploadBtn.textContent = 'Replace';
        syncIssuedBtn.hidden = false;
        expXlsx.hidden = false;
        expCsv.hidden = false;
        rmBtn.hidden = false;
        issuedWrap.hidden = false;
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
                    r.challanPrintedStatus = status;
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
                    field: 'challanPrintedStatus',
                    status,
                    note: note || ''
                }
            }));
        } catch (e) { /* ignore */ }
    }

    function sendSheetOp(eventName, payload) {
        return new Promise((resolve, reject) => {
            const requestId = `prt_${++sheetOpSeq}_${Date.now()}`;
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
        if (!job) return;
        if (location.search.includes('ab_autosync=1') && job.stage === 'sync_issued') {
            runBackgroundIssuedSyncWorker(job);
            return;
        }
        if (!autoSyncActiveJobId || job.jobId !== autoSyncActiveJobId) return;
        if (job.stage === 'sync_properties' || job.stage === 'sync_issued') {
            if (job.progressText) setAutoSyncStatus(job.progressText, '');
        } else if (job.stage === 'done') {
            clearTimeout(autoSyncTimeout);
            autoSyncTimeout = null;
            autoSyncActiveJobId = '';
            runLocalIssuedReconcile(job.targetMonth || currentYearMonthTag()).catch(err => {
                const msg = err && err.message ? err.message : String(err);
                finishAutoSyncUi(msg, autoSyncCancelled ? 'warn' : 'err');
                if (!autoSyncCancelled) {
                    say(`Auto Sync error: ${msg}`, 'error');
                    log(`Auto Sync error: ${msg}`, 'error');
                }
            });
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
        const actionType = $('actionType').value;
        if (pinSource === 'sheet') {
            if (!sharedSheet || !Array.isArray(sharedSheet.rows)) {
                say('Upload a SearchPropertyRecords Excel or CSV file first.', 'error');
                return;
            }
            const onlyIssued = $('sheetOnlyIssued').checked;
            const includeRetry = $('sheetRetryErrors').checked;
            const eligibleRows = getEligibleSheetPrintRows(sharedSheet, onlyIssued, includeRetry);
            if (!eligibleRows.length) {
                const issuedInSheet = sharedSheet.rows.filter(r => r.challanIssuedStatus === 'Issued').length;
                const printedCount = sharedSheet.rows.filter(r => r.challanPrintedStatus === 'Printed').length;
                const msg = onlyIssued && issuedInSheet === 0
                    ? `No rows are marked Issued in "${sharedSheet.fileName}" yet. Run Issue PT 5 first or uncheck "Only Issued Challans".`
                    : `All ${onlyIssued ? 'issued ' : ''}challans in "${sharedSheet.fileName}" have already been printed (${printedCount}/${onlyIssued ? issuedInSheet : sharedSheet.rows.length}).`;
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
            log(`STARTED By PIN from sheet "${sharedSheet.fileName}": ${plural(sheetQueue.length, 'pending PIN')} (${actionType}).`, 'success');
            runByPin(beginRun(), actionType, T, true);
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
        log(`STARTED By PIN: ${plural(queue.length, 'PIN')} (${actionType}).`, 'success');
        runByPin(beginRun(), actionType, T, false);
    }

    async function runByPin(id, actionType, T, fromSheet) {
        try {
            await closeMenu(id, 'before first PIN');
            if (hasNonPinFiltersOrRows()) {
                await clearFiltersOnce(id, T);
            }

            while (fromSheet ? sheetQueue.length : queue.length) {
                chk(id);
                const sheetItem = fromSheet ? sheetQueue[0] : null;
                const pin = fromSheet ? sheetItem.pin : queue[0];
                refreshStats();
                log(`===== ${V.done + skipped.length + 1}/${V.total}: ${pin} =====`);

                const row = await searchByPin(id, pin, T);
                if (!row) {
                    log(`PIN ${pin}: no matching issued PT5 row. Skipped.`, 'warning');
                    if (fromSheet && sheetItem) {
                        updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Skipped', 'No matching issued PT5 row');
                    }
                    skipped.push(pin);
                } else {
                    const meta = getRowMeta(row);
                    if (!meta.pin) meta.pin = pin;
                    const res = await triggerRowAction(id, row, meta, actionType, T, `PIN ${pin}`);
                    if (res.ok) {
                        if (fromSheet && sheetItem) {
                            updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Printed', `${res.label} PT5 triggered`);
                        }
                        V.done++;
                        say(`PIN ${pin}: ${res.label} PT5 triggered.`, 'ok');
                    } else {
                        log(`PIN ${pin}: ${res.reason}. Skipped.`, 'warning');
                        if (fromSheet && sheetItem) {
                            updateSharedSheetRow(sheetItem.sheetId, sheetItem.rowIndex, pin, 'Skipped', res.reason);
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
                const printedTotal = sharedSheet.rows.filter(r => r.challanPrintedStatus === 'Printed').length;
                const issuedTotal = sharedSheet.rows.filter(r => r.challanIssuedStatus === 'Issued').length;
                const summary = skipped.length === 0
                    ? `All issued challans in "${sharedSheet.fileName}" processed for print (${printedTotal}/${issuedTotal || sharedSheet.rows.length} Printed).`
                    : `${V.done} printed, ${skipped.length} skipped (${printedTotal} Printed total).`;
                endRun('done', summary, skipped.length ? 'warn' : 'ok');
            } else {
                endRun('done', `${V.done} processed, ${skipped.length} skipped, ${plural(V.total, 'PIN')} total.`, skipped.length ? 'warn' : 'ok');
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
        const out = {
            mode,
            pinSource,
            onlyIssued: $('sheetOnlyIssued').checked,
            bulkBillTypes: selectedBulkTypes.slice(),
            bulkOnlyUndelivered
        };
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
        if (typeof prefs.bulkOnlyUndelivered === 'boolean') {
        bulkOnlyUndelivered = prefs.bulkOnlyUndelivered;
    }
    syncDueDateFieldUi();
        updatePinCount();
        renderBulk50Ui();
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

    $('tabs').addEventListener('click', e => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        if (tab.dataset.mode !== mode) setMode(tab.dataset.mode, false);
        setOpen(true);
    });

    $('tabs').addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setMode(mode === 'bulk50' ? 'pin' : 'bulk50', true);
    });

    $('startBtn').addEventListener('click', () => {
        if (activeRun) return;
        if (mode === 'bulk50') startBulk50();
        else startByPin();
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
    $('bulkTypePills').addEventListener('click', e => {
        if (activeRun || bulkScanning) return;
        const btn = e.target.closest('button[data-type]');
        if (!btn) return;
        const val = btn.dataset.type;
        if (val === 'ALL') {
            selectedBulkTypes = BULK_BILL_TYPES.map(t => t.value);
        } else {
            const idx = selectedBulkTypes.indexOf(val);
            if (idx >= 0) {
                if (selectedBulkTypes.length === 1) {
                    say('Keep at least one challan type selected.', 'warn');
                    return;
                }
                selectedBulkTypes.splice(idx, 1);
            } else {
                selectedBulkTypes.push(val);
            }
            selectedBulkTypes = BULK_BILL_TYPES
                .filter(t => selectedBulkTypes.indexOf(t.value) !== -1)
                .map(t => t.value);
        }
        renderBulkTypePills();
        savePrefs();
    });
    $('bulkDeliveryPills').addEventListener('click', e => {
        if (activeRun || bulkScanning) return;
        const btn = e.target.closest('button[data-delivery]');
        if (!btn) return;
        bulkOnlyUndelivered = btn.dataset.delivery === 'undelivered';
        renderBulkDeliveryPills();
        renderBulk50Ui();
        savePrefs();
    });
    $('bulkScanBtn').addEventListener('click', scanBulk50Ranges);
    $('bulkBatchList').addEventListener('click', e => {
        if (activeRun || bulkScanning) return;
        const btn = e.target.closest('button[data-batch-idx]');
        if (!btn) return;
        const idx = parseInt(btn.dataset.batchIdx, 10);
        if (Number.isInteger(idx) && idx >= 0) startBulk50(idx);
    });
    $('bulkResetDone').addEventListener('click', () => {
        if (activeRun || bulkScanning || !bulkPlan || !Array.isArray(bulkPlan.batches)) return;
        bulkPlan.batches.forEach(b => {
            b.status = 'pending';
            delete b.note;
        });
        saveBulkPlan();
        renderBulk50Ui();
        say('All Bulk 50 batches reset to Pending.', 'ok');
    });
    $('bulkClearPlan').addEventListener('click', () => {
        if (activeRun || bulkScanning) return;
        bulkPlan = null;
        saveBulkPlan();
        setBulkScanStatus('', '');
        renderBulk50Ui();
        say('Cleared Bulk 50 serial range batches.', 'ok');
    });
    $('sheetAutoSyncBtn').addEventListener('click', startPortalAutoSync);
    $('sheetFilterIssuedMonthBtn').addEventListener('click', filterIssuedCurrentMonth);
    $('sheetOnlyIssued').addEventListener('change', () => { savePrefs(); renderSharedSheetUi(); });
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
                if (res.autoReconciledIssued && res.stats) {
                    const st = res.stats;
                    const msg = `Synced "${file.name}" (${st.targetMonth}): ${st.matchedIssuedInSheet} matched Issued, ${st.resetToPendingCount} reset to Pending, ${st.remainingToIssueCount} Bal > 0 left.`;
                    say(msg, 'ok');
                    log(msg, 'success');
                } else {
                    const msg = `Loaded "${file.name}" (${sharedSheet.rows.length} rows).`;
                    say(msg, 'ok');
                    log(msg, 'success');
                }
            } catch (err) {
                say(err.message || 'Upload failed.', 'error');
                log(`Sheet upload error: ${err.message || err}`, 'error');
            }
        };
        reader.readAsDataURL(file);
    });
    $('sheetSyncIssuedBtn').addEventListener('click', () => {
        if (activeRun) return;
        $('sheetIssuedInput').value = '';
        $('sheetIssuedInput').click();
    });
    $('sheetIssuedInput').addEventListener('change', e => {
        const file = e.target && e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const dataUrl = String(reader.result || '');
                const comma = dataUrl.indexOf(',');
                const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
                say('Reconciling current-month Issued PT5…');
                const res = await sendSheetOp('autobrow:uipt-sheet-sync-issued', {
                    fileName: file.name,
                    base64,
                    isCsv: /\.csv$/i.test(file.name),
                    targetMonth: currentYearMonthTag()
                });
                sharedSheet = res.sheet;
                renderSharedSheetUi();
                const st = res.stats || {};
                const msg = `Synced "${file.name}" (${st.targetMonth}): ${st.matchedIssuedInSheet ?? 0} matched Issued, ${st.resetToPendingCount ?? 0} reset to Pending, ${st.remainingToIssueCount ?? 0} eligible (Bal > 0) left.`;
                say(msg, 'ok');
                log(msg, 'success');
            } catch (err) {
                say(err.message || 'Sync failed.', 'error');
                log(`Issued PT5 sync error: ${err.message || err}`, 'error');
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

    $('dedupePins').addEventListener('click', () => {
        if (activeRun) return;
        const seen = new Set();
        const kept = [];
        for (const p of parsePins()) {
            const k = p.toLowerCase();
            if (!seen.has(k)) { seen.add(k); kept.push(p); }
        }
        const removed = parsePins().length - kept.length;
        $('pins').value = kept.join('\n');
        store.set(KEYS.pins, $('pins').value);
        updatePinCount();
        say(`Removed ${plural(removed, 'duplicate PIN')}.`, 'ok');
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
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, fallback);
        } else {
            fallback();
        }
    }

    $('copySkipped').addEventListener('click', () => copyText(skipped.join('\n'), `Copied ${plural(skipped.length, 'skipped PIN')}.`, 'Couldn’t copy skipped PINs.'));
    $('clearLog').addEventListener('click', () => { $('log').replaceChildren(); });
    $('copyLog').addEventListener('click', () => copyText([...$('log').children].map(x => x.textContent).join('\n'), 'Log copied.', 'Couldn’t copy the log.'));

    Object.keys(FIELDS).forEach(id => {
        $(id).addEventListener('input', () => {
            savePrefs();
            if (id === 'printDueDate' || id === 'actionType') syncDueDateFieldUi();
        });
        $(id).addEventListener('change', () => {
            savePrefs();
            if (id === 'printDueDate' || id === 'actionType') syncDueDateFieldUi();
        });
    });
    $('clearDueDate').addEventListener('click', () => {
        if (activeRun) return;
        $('printDueDate').value = '';
        if (typeof prefs.bulkOnlyUndelivered === 'boolean') {
        bulkOnlyUndelivered = prefs.bulkOnlyUndelivered;
    }
    syncDueDateFieldUi();
        savePrefs();
        say('Custom due date cleared (portal default will be used).', 'ok');
    });

    // =====================================================
    // INIT
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        const saved = prefs[id];
        $(id).value = saved !== undefined && saved !== '' ? saved : FIELDS[id];
    });
    if (Array.isArray(prefs.bulkBillTypes) && prefs.bulkBillTypes.length > 0) {
        const valid = prefs.bulkBillTypes.filter(v => BULK_BILL_TYPES.some(t => t.value === v));
        if (valid.length > 0) selectedBulkTypes = valid;
    } else if (typeof prefs.bulkBillType === 'string' && BULK_BILL_TYPES.some(t => t.value === prefs.bulkBillType)) {
        selectedBulkTypes = [prefs.bulkBillType];
    }
    if (typeof prefs.bulkOnlyUndelivered === 'boolean') {
        bulkOnlyUndelivered = prefs.bulkOnlyUndelivered;
    }
    syncDueDateFieldUi();
    $('sheetOnlyIssued').checked = prefs.onlyIssued !== false;
    $('pins').value = store.get(KEYS.pins, '');
    setPinSource(prefs.pinSource === 'sheet' ? 'sheet' : 'manual', false);
    renderSharedSheetUi();
    renderBulk50Ui();
    window.dispatchEvent(new CustomEvent('autobrow:uipt-sheet-request'));
    if (location.search.includes('ab_autosync=1')) {
        window.dispatchEvent(new CustomEvent('autobrow:uipt-autosync-query'));
    }

    setPhase('idle');
    setMode(prefs.mode === 'pin' ? 'pin' : 'bulk50', false);
    setOpen(false);
    log('Print PT5 automation ready.', 'success');

})();
