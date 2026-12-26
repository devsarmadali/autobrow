// ==UserScript==
// @name         Punjab Highway: Owner & Occupier Quick Fill
// @namespace    autobrow
// @version      1.2.0
// @author       Autobrow
// @description  On the Punjab Highway Add Property form: opens the Owner and Occupier panels and fills their fields from the panel settings. Manual by default (names and CNICs change per property), Auto optional. You press Save.
// @match        http://116.0.52.43:90/PunjabHighway/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;
    if (window.__phqoLoaded) return;
    window.__phqoLoaded = true;

    // =====================================================
    // CONSTANTS
    // =====================================================

    const KEYS = { prefs: 'SF_PHQO_PREFS_V1' };

    // input id -> default value. Blank = skip that field. o* = owner, p* = occupier, t* = timing.
    const FIELDS = {
        oName: '',
        oFather: '',
        oCnic: '',
        oType: '',
        oEmail: '',
        oPhone: '',
        oGender: 'Male',
        oShare: '',              // like 1/8
        pPortion1: 'B',
        pPortion2: '1',
        oConstrType: 'RCC',
        pName: '',
        pFather: '',
        pCnic: '',
        pArea: '',
        pClass: 'Residential',
        pBuilding: '',
        pKnown: '',
        pStatus: 'Self',
        pPhone: '',
        tDelay: 2500,   // Auto mode: countdown before filling
        tWait: 20000,   // per-step timeout for lists, fields and panels
        tSettle: 700,   // quiet time after a list refreshes
        tGap: 500       // pause between steps
    };
    const FLAGS = { cAddOwner: false, cAddOcc: false };

    const LABELS = {
        oName: 'Name of Owner', oFather: 'Father / Husband name', oCnic: 'CNIC', oShare: 'Share (like 1/8)',
        oType: 'Owner type', oGender: 'Gender', oEmail: 'Email', oPhone: 'Phone no',
        pPortion1: 'Portion', pPortion2: 'Portion no.', oConstrType: 'Construction type', pName: 'Name', pFather: 'Father / Husband name',
        pCnic: 'CNIC', pArea: 'Cover area (sq.ft)', pClass: 'Classification', pBuilding: 'Type of building',
        pKnown: 'Known for', pStatus: 'Occupancy status', pPhone: 'Phone no'
    };

    const SECTIONS = [
        { title: 'Owner', open: true, rows: [['oName'], ['oFather'], ['oCnic', 'oShare'], ['oType', 'oGender'], ['oEmail', 'oPhone']] },
        { title: 'Occupier', open: false, rows: [['pPortion1', 'pPortion2'], ['oConstrType', 'pArea'], ['pName'], ['pFather'], ['pCnic'], ['pClass', 'pBuilding'], ['pKnown', 'pStatus'], ['pPhone']] }
    ];

    const LOG_LIMIT = 200;
    const STOP_CONFIRM_MS = 3000;

    const shareParts = s => {
        const m = /^\s*(\d{1,4})\s*\/\s*(\d{1,4})\s*$/.exec(s || '');
        return m ? [m[1], m[2]] : ['', ''];
    };

    // Each task finds its field by the visible label text, inside the Owner or Occupier part of the page.
    // nth = which label with that text; idx = which control after the label (Share and Portion have two).
    const TASKS = [
        { sec: 'owner', label: 'Owner name', find: 'Name of Owner', val: c => c.oName },
        { sec: 'owner', label: 'Owner father/husband', find: 'Father\'s / Husband\'s Name', val: c => c.oFather },
        { sec: 'owner', label: 'Owner CNIC', find: 'CNIC Number', val: c => c.oCnic, cnic: true },
        { sec: 'owner', label: 'Owner type', find: 'Owner Type', val: c => c.oType },
        { sec: 'owner', label: 'Owner email', find: 'Email', val: c => c.oEmail },
        { sec: 'owner', label: 'Owner phone', find: 'Phone No', val: c => c.oPhone },
        { sec: 'owner', label: 'Gender', find: 'Gender', val: c => c.oGender, choice: true },
        { sec: 'owner', label: 'Share (top)', find: '(Share, if any) i-e 1/8', val: c => shareParts(c.oShare)[0] },
        { sec: 'owner', label: 'Share (bottom)', find: '(Share, if any) i-e 1/8', idx: 1, val: c => shareParts(c.oShare)[1] },

        { sec: 'occupier', label: 'Portion', find: 'Portion', val: c => c.pPortion1 },
        { sec: 'occupier', label: 'Portion no.', find: 'Portion', idx: 1, val: c => c.pPortion2 },
        { sec: 'occupier', label: 'Construction type', find: 'Construction Type', val: c => c.oConstrType },
        { sec: 'occupier', label: 'Occupier name', find: 'Name', val: c => c.pName },
        { sec: 'occupier', label: 'Occupier father/husband', find: 'Father\'s / Husband\'s Name', val: c => c.pFather },
        { sec: 'occupier', label: 'Occupier CNIC', find: 'CNIC Number', val: c => c.pCnic, cnic: true },
        { sec: 'occupier', label: 'Cover area', find: 'Cover Area', val: c => c.pArea },
        { sec: 'occupier', label: 'Classification', find: 'Classification Of Property', val: c => c.pClass },
        { sec: 'occupier', label: 'Type of building', find: 'Type Of Building', val: c => c.pBuilding },
        { sec: 'occupier', label: 'Known for', find: 'Known For', val: c => c.pKnown },
        { sec: 'occupier', label: 'Occupancy status', find: 'Occupancy Status', val: c => c.pStatus },
        { sec: 'occupier', label: 'Occupier phone', find: 'Phone No', val: c => c.pPhone }
    ];
    TASKS.forEach(t => { t.chip = t.sec === 'owner' ? 0 : 1; });

    const STEPS = ['Owner', 'Occupier'];
    const STAT_LABELS = ['Filled', 'Left', 'Total'];

    const DESCRIPTIONS = {
        auto: 'Fills owner and occupier by itself when the Add Property page opens (after the location fill finishes). You press Save.',
        manual: 'Fills only when you press Fill. Type this property’s names and CNICs in Settings first. You press Save.'
    };

    const LABEL_SEL = 'label, .form-label, .control-label, mat-label, legend';
    const CTRL_SEL = 'select, ng-select, mat-select, p-dropdown, input, textarea';
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    const PRECEDING = Node.DOCUMENT_POSITION_PRECEDING;

    const isTextId = id => id[0] === 'o' || id[0] === 'p';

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
    // UI (Shadow DOM keeps the page's CSS out of the panel)
    // =====================================================

    const STYLE = `
        :host { all: initial; }
        * { box-sizing: border-box; }
        [hidden] { display: none !important; }

        .panel {
            --ink: #17233a; --ink-2: #44526b; --mute: #6f7c91; --line: #e3e8ef; --wash: #f3f5f9; --surface: #ffffff;
            --teal: #0b7a66; --teal-wash: #ddf2ec; --amber: #92570a; --amber-wash: #fcefd6;
            --red: #b42318; --red-wash: #fde7e4; --focus: #2f6feb;
            --sans: "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
            --mono: ui-monospace, "Cascadia Mono", Consolas, "SFMono-Regular", monospace;

            position: fixed; right: 254px; bottom: 20px; width: 218px; max-width: calc(100vw - 24px);
            background: var(--surface); color: var(--ink);
            border: 1px solid var(--line); border-radius: 14px;
            box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 12px 28px -10px rgba(16,24,40,.26);
            font: 12.5px/1.4 var(--sans); z-index: 2147483647; overflow: hidden;
            transition: width .26s cubic-bezier(.22,1,.36,1);
        }
        .panel.open { width: 268px; }
        .panel:not(.open) header { padding: 0 4px 0 9px; }
        .panel:not(.open) .ttl { gap: 5px; }
        .panel:not(.open) .ttl strong { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; }
        .panel:not(.open) .modes { padding: 0 8px 8px; }
        .panel:not(.open) .tab { font-size: 11px; }
        .panel:not(.open) .btn.start { padding: 0 10px; font-size: 11.5px; }

        button, input, summary { font: inherit; color: inherit; }
        button { cursor: pointer; }
        button:disabled, input:disabled { cursor: not-allowed; opacity: .55; }
        :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

        header { display: flex; align-items: center; justify-content: space-between; height: 38px; padding: 0 5px 0 12px; cursor: pointer; user-select: none; }
        .ttl { display: flex; align-items: center; gap: 8px; min-width: 0; }
        .ttl strong { font-size: 12.5px; font-weight: 650; letter-spacing: -.1px; white-space: nowrap; }

        .pill { display: inline-flex; align-items: center; gap: 5px; height: 18px; padding: 0 7px; border-radius: 9px; background: var(--wash); color: var(--ink-2); font-size: 10.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .pill i { width: 6px; height: 6px; border-radius: 50%; background: #9aa5b8; }
        .panel[data-phase="running"] .pill { background: var(--teal-wash); color: var(--teal); }
        .panel[data-phase="running"] .pill i { background: var(--teal); animation: pulse 1.4s ease-in-out infinite; }
        .panel[data-phase="done"] .pill { background: var(--teal-wash); color: var(--teal); }
        .panel[data-phase="done"] .pill i { background: var(--teal); }
        .panel[data-phase="stopped"] .pill, .panel[data-phase="skipped"] .pill { background: var(--amber-wash); color: var(--amber); }
        .panel[data-phase="stopped"] .pill i, .panel[data-phase="skipped"] .pill i { background: var(--amber); }
        .panel[data-phase="error"] .pill { background: var(--red-wash); color: var(--red); }
        .panel[data-phase="error"] .pill i { background: var(--red); }
        @keyframes pulse { 50% { opacity: .35; } }

        .icons { display: flex; gap: 1px; }
        .icon { width: 26px; height: 26px; border: 0; border-radius: 7px; background: transparent; color: var(--mute); display: grid; place-items: center; transition: background .15s, color .15s; }
        .icon:hover { background: var(--wash); color: var(--ink); }
        .icon.close:hover { background: var(--red-wash); color: var(--red); }
        .icon svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: transform .3s cubic-bezier(.3,.7,.2,1); }
        .panel.open #chev { transform: rotate(180deg); }

        .modes { padding: 0 10px 10px; }
        .rowline { display: flex; gap: 6px; align-items: stretch; }

        .collapse { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .26s cubic-bezier(.22,1,.36,1); }
        .panel.open .collapse { grid-template-rows: 1fr; }
        .collapse-in { min-height: 0; overflow: hidden; visibility: hidden; transition: visibility 0s linear .26s; }
        .panel.open .collapse-in { visibility: visible; transition-delay: 0s; }
        .body { padding: 14px; border-top: 1px solid var(--line); max-height: var(--ab-body-max, calc(100vh - 160px)); overflow-y: auto; }

        .mini { display: none; height: 3px; background: var(--wash); }
        .mini i { display: block; height: 100%; width: 0; background: var(--teal); transition: width .25s; }
        .panel[data-phase="running"]:not(.open) .mini { display: block; }

        .tabs { position: relative; flex: 1; display: grid; grid-template-columns: 1fr 1fr; padding: 3px; background: var(--wash); border-radius: 10px; }
        .thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px); border-radius: 7px; background: var(--ink); transition: transform .22s cubic-bezier(.3,.7,.2,1); }
        .panel[data-mode="manual"] .thumb { transform: translateX(100%); }
        .tab { position: relative; z-index: 1; height: 26px; border: 0; background: transparent; border-radius: 7px; font-weight: 600; font-size: 12px; color: var(--ink-2); transition: color .18s; }
        .tab[aria-selected="true"] { color: #fff; }
        .panel[data-phase="running"] .tabs, .panel[data-phase="running"] .start { display: none; }

        .desc { margin: 0 0 12px; font-size: 12px; color: var(--ink-2); }

        .setup { border: 0; padding: 0; margin: 0; min-width: 0; }
        .panel[data-phase="running"]:not(.show-settings) .setup { display: none; }

        .stack { display: grid; gap: 8px; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
        .field { min-width: 0; }
        .field label { display: block; margin-bottom: 5px; font-size: 12px; font-weight: 600; color: var(--ink); }
        input[type="text"], input[type="number"] { width: 100%; height: 30px; border: 1px solid #d3dae5; border-radius: 8px; background: #fff; padding: 0 10px; color: var(--ink); }
        input[type="number"] { font-variant-numeric: tabular-nums; }
        .check { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--ink-2); cursor: pointer; }
        .check input { margin: 2px 0 0; flex: none; }

        .row-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 10px; }
        .hint { font-size: 11.5px; color: var(--mute); }
        .link { border: 0; background: none; padding: 2px 0; color: var(--ink-2); font-size: 11.5px; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; }
        .link:hover { color: var(--ink); }

        details.sec { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 10px; }
        details.sec:first-of-type { margin-top: 0; border-top: 0; padding-top: 0; }
        details.sec summary { cursor: pointer; font-weight: 600; font-size: 12px; color: var(--ink-2); list-style: none; display: flex; align-items: center; gap: 6px; }
        details.sec summary::-webkit-details-marker { display: none; }
        details.sec summary::before { content: "▸"; font-size: 10px; transition: transform .15s; }
        details.sec[open] summary::before { transform: rotate(90deg); }
        details.sec .stack { margin-top: 10px; }
        details.sec .unit { color: var(--mute); font-weight: 400; }

        .run { margin-bottom: 4px; }
        .panel[data-phase="idle"] .run { display: none; }
        .panel[data-phase="running"].show-settings .run, .panel[data-phase="done"] .run, .panel[data-phase="stopped"] .run,
        .panel[data-phase="skipped"] .run, .panel[data-phase="error"] .run { margin-bottom: 14px; }

        .run-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
        .run-title { font-size: 14.5px; font-weight: 650; letter-spacing: -.2px; overflow-wrap: anywhere; }
        .run-sub { color: var(--ink-2); font-size: 12px; margin-top: 1px; }
        .clock { font-family: var(--mono); font-size: 21px; font-weight: 600; letter-spacing: -.5px; font-variant-numeric: tabular-nums; color: var(--ink); line-height: 1; }
        .panel:not([data-phase="running"]) .clock { display: none; }

        .steps { list-style: none; margin: 10px 0 0; padding: 0; display: flex; gap: 6px; }
        .step { position: relative; flex: 1; height: 28px; border-radius: 8px; overflow: hidden; background: var(--wash); color: var(--mute); border: 1px solid transparent; display: flex; align-items: center; justify-content: center; font-size: 11px; }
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

        .actions { display: none; gap: 6px; margin-top: 12px; }
        .panel[data-phase="running"] .actions { display: flex; }
        .btn { flex: 1; height: 32px; border: 0; border-radius: 9px; font-weight: 650; align-items: center; justify-content: center; display: inline-flex; white-space: nowrap; transition: filter .15s, background .15s, box-shadow .15s; }
        .btn:hover:not(:disabled) { filter: brightness(1.07); }
        .btn.primary { background: var(--teal); color: #fff; }
        .btn.danger { background: var(--red); color: #fff; }
        .btn.ghost { background: var(--wash); color: var(--ink); flex: 0 0 auto; padding: 0 12px; }
        .btn.start { flex: 0 0 auto; padding: 0 18px; }

        .stop, .toggle { display: none; }
        .panel[data-phase="running"] .stop, .panel[data-phase="running"] .toggle { display: inline-flex; }

        .btn.danger.armed { background: #7d1a11; box-shadow: 0 0 0 3px var(--red-wash); animation: arm 1s ease-in-out infinite; }
        @keyframes arm { 50% { box-shadow: 0 0 0 3px transparent; } }

        .msg { margin: 8px 0 0; padding: 6px 9px; border-radius: 8px; background: var(--wash); color: var(--ink-2); font-size: 11.5px; overflow-wrap: anywhere; }
        .msg:empty { display: none; }
        .msg.ok { background: var(--teal-wash); color: #075c4c; }
        .msg.warn { background: var(--amber-wash); color: var(--amber); }
        .msg.error { background: var(--red-wash); color: var(--red); }

        @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }

        .log { height: 108px; overflow: auto; margin-top: 10px; padding: 6px 8px; background: var(--wash); border-radius: 8px; font: 10.5px/1.5 var(--mono); color: var(--ink-2); }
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
<div class="panel" id="panel" data-phase="idle" data-mode="manual">
        <header id="head" title="Drag to move · Click to expand · Double-click to reset position">
            <div class="ttl">
                <span class="grip" aria-hidden="true">⋮⋮</span>
                <strong>Owner Fill</strong>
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
            <div class="rowline">
                <div class="tabs" role="tablist" aria-label="Fill mode" id="tabs">
                    <span class="thumb"></span>
                    <button class="tab" role="tab" id="tab-auto" data-mode="auto" aria-selected="false" type="button" title="Fill automatically when the form opens">Auto</button>
                    <button class="tab" role="tab" id="tab-manual" data-mode="manual" aria-selected="true" type="button" title="Fill only when you press Fill">Manual</button>
                </div>
                <button class="btn primary start" id="startBtn" type="button" title="Fill the owner and occupier now">Fill</button>
                <button class="btn danger stop" id="stopBtn" type="button" aria-label="Stop fill">Stop</button>
            </div>
        </div>

        <div class="collapse" id="collapse"><div class="collapse-in"><div class="body" id="body">

            <p class="desc" id="desc"></p>

            <fieldset class="setup" id="setup">
                <div id="sections"></div>

                <details class="sec">
                    <summary>Options</summary>
                    <div class="stack">
                        <label class="check"><input type="checkbox" id="cAddOwner"><span>Click the owner “Add” button after filling</span></label>
                        <label class="check"><input type="checkbox" id="cAddOcc"><span>Click the occupier “Add” button after filling</span></label>
                        <p class="hint" style="margin:0">Off by default so you can check the details first.</p>
                    </div>
                </details>

                <details class="sec">
                    <summary>Timing <span class="unit">(milliseconds)</span></summary>
                    <div class="stack">
                        <div class="grid2">
                            <div class="field"><label for="tDelay">Auto-start delay</label><input id="tDelay" type="number" min="0" step="500"></div>
                            <div class="field"><label for="tWait">List timeout</label><input id="tWait" type="number" min="0" step="1000"></div>
                            <div class="field"><label for="tSettle">Settle time</label><input id="tSettle" type="number" min="0" step="100"></div>
                            <div class="field"><label for="tGap">Between steps</label><input id="tGap" type="number" min="0" step="100"></div>
                        </div>
                    </div>
                </details>

                <div class="row-between">
                    <span class="hint">Saved in this browser.</span>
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
                <button class="btn ghost toggle" id="toggleBtn" type="button" aria-expanded="false">Settings</button>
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
    host.id = 'phqo-root';
    const root = host.attachShadow({ mode: 'open' });
    mountPanelTemplate(root);

    const $ = id => root.getElementById(id);
    const panel = $('panel');

    // =====================================================
    // AUTOBROW BRIDGE, THEME & DRAG HELPERS (v1.8.3)
    // =====================================================
    const AB_SCRIPT_ID = 'builtin-hipt-owner-occupier';
    const AB_POS_KEY = 'AB_POS_HIPT_OCC';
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
    window.addEventListener('autobrow:builtin-command', function (ev) {
        if (!ev || !ev.detail || ev.detail.scriptId !== AB_SCRIPT_ID) return;
        if (ev.detail.action === 'reopen') {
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


    // Owner / Occupier setting boxes are generated from SECTIONS so the field list lives in one place.
    (function buildSettings() {
        const makeField = (id) => {
            const wrap = document.createElement('div');
            wrap.className = 'field';
            const label = document.createElement('label');
            label.setAttribute('for', id);
            label.textContent = LABELS[id];
            const input = document.createElement('input');
            input.id = id;
            input.type = 'text';
            input.spellcheck = false;
            input.autocomplete = 'off';
            wrap.appendChild(label);
            wrap.appendChild(input);
            return wrap;
        };
        const sectionsEl = $('sections');
        sectionsEl.replaceChildren();
        for (const s of SECTIONS) {
            const details = document.createElement('details');
            details.className = 'sec';
            if (s.open) details.open = true;
            const summary = document.createElement('summary');
            summary.textContent = s.title;
            const stack = document.createElement('div');
            stack.className = 'stack';
            for (const r of s.rows) {
                if (r.length === 1) {
                    stack.appendChild(makeField(r[0]));
                } else {
                    const grid = document.createElement('div');
                    grid.className = 'grid2';
                    for (const id of r) grid.appendChild(makeField(id));
                    stack.appendChild(grid);
                }
            }
            details.appendChild(summary);
            details.appendChild(stack);
            sectionsEl.appendChild(details);
        }
    })();

    // =====================================================
    // STATE
    // =====================================================

    let mode = 'manual';
    let phase = 'idle'; // idle | running | done | stopped | skipped | error

    let runSeq = 0;
    let activeRun = 0;
    let sleeper = null;
    let tick = null;

    let runStart = 0;
    let runEnd = 0;
    let step = { idx: -1, start: 0, deadline: 0 };
    let notes = [];
    let startScroll = { x: 0, y: 0 };

    let stopArmed = false;
    let stopTimer = null;
    let closedFor = '';

    const V = { title: 'Ready', sub: '', done: 0, total: 0, stats: ['0', '0', '0'] };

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
        console.log('[PHQO]', line);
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
    const digits = s => String(s == null ? '' : s).replace(/\D/g, '');

    function chk(id) {
        if (activeRun !== id) throw new Aborted('stopped');
    }

    // comparison key for option text: lower-case, no spaces
    const sq = s => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '');
    // comparison key for labels: also ignores *, : and apostrophes
    const lab = s => String(s == null ? '' : s).toLowerCase().replace(/['’‘`*:\s]+/g, '');

    // =====================================================
    // STOP BUTTON (two clicks: arm, then confirm)
    // =====================================================

    function disarmStop() {
        clearTimeout(stopTimer);
        stopTimer = null;
        stopArmed = false;
        const btn = $('stopBtn');
        btn.textContent = 'Stop';
        btn.classList.remove('armed');
        btn.setAttribute('aria-label', 'Stop fill');
    }

    function armStop() {
        stopArmed = true;
        const btn = $('stopBtn');
        btn.textContent = 'Click again to stop';
        btn.classList.add('armed');
        btn.setAttribute('aria-label', 'Click again to confirm stopping');
        clearTimeout(stopTimer);
        stopTimer = setTimeout(disarmStop, STOP_CONFIRM_MS);
    }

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
    // RUN ENGINE
    // =====================================================

    function beginRun() {
        activeRun = ++runSeq;
        runStart = Date.now();
        runEnd = 0;
        step = { idx: -1, start: 0, deadline: 0 };
        disarmStop();
        setPhase('running');
        clearInterval(tick);
        tick = setInterval(() => { if (!document.hidden) paint(); }, 200);
        return activeRun;
    }

    function endRun(nextPhase, message, kind, title) {
        activeRun = 0;
        cancelSleep();
        disarmStop();
        clearInterval(tick);
        tick = null;
        runEnd = Date.now();
        step.deadline = 0;
        setPhase(nextPhase);
        V.title = title || ({ done: 'Finished', stopped: 'Stopped', skipped: 'Skipped', error: 'Couldn’t continue' }[nextPhase] || 'Ready');
        V.sub = '';
        say(message, kind);
        log(message, kind === 'error' ? 'error' : kind === 'warn' ? 'warning' : 'success');
        paint();
        if (nextPhase === 'error' || (nextPhase === 'done' && kind === 'warn')) setOpen(true);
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

    // polls until poll() returns a truthy value or the timeout passes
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
        console.error('[PHQO]', error);
        endRun('error', error.message, 'error');
    }

    function stopByUser() {
        if (!activeRun) return;
        endRun('stopped', `Stopped. ${V.done} of ${plural(V.total, 'step')} done.`, 'warn');
    }

    // =====================================================
    // PAGE HELPERS
    // =====================================================

    function visible(el) {
        if (!el || !el.isConnected) return false;
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
    }

    function setNativeValue(el, value) {
        const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
        if (!descriptor || !descriptor.set) throw new Error('Can’t set the field value.');
        descriptor.set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function realClick(el) {
        const r = el.getBoundingClientRect();
        const opts = {
            bubbles: true, cancelable: true, view: window, button: 0, detail: 1,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
        };
        ['mouseover', 'mousemove', 'mousedown'].forEach(type => el.dispatchEvent(new MouseEvent(type, opts)));
        try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        ['mouseup', 'click'].forEach(type => el.dispatchEvent(new MouseEvent(type, opts)));
    }

    function pressEscape(target) {
        ['keydown', 'keyup'].forEach(type => {
            const ev = new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
            Object.defineProperty(ev, 'keyCode', { get: () => 27 });
            Object.defineProperty(ev, 'which', { get: () => 27 });
            target.dispatchEvent(ev);
        });
    }

    function restoreScroll() {
        if (Math.abs(window.scrollY - startScroll.y) < 2 && Math.abs(window.scrollX - startScroll.x) < 2) return;
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        try {
            window.scrollTo({ top: startScroll.y, left: startScroll.x, behavior: reduce ? 'auto' : 'smooth' });
        } catch (e) {
            window.scrollTo(startScroll.x, startScroll.y);
        }
        log('Page moved; scrolled back to where it started.');
    }

    // The location fill script has its own panel; read its phase so the two never fight over dropdowns.
    function locationFillBusy() {
        const h = document.getElementById('phqf-root');
        const p = h && h.shadowRoot && h.shadowRoot.getElementById('panel');
        return !!p && p.dataset.phase === 'running';
    }

    // ---------- finding a field by its label ----------

    function isCtrl(el) {
        if (el.matches('input')) {
            const t = (el.type || 'text').toLowerCase();
            if (['hidden', 'checkbox', 'radio', 'button', 'submit', 'file', 'reset', 'image'].indexOf(t) !== -1) return false;
            if (el.closest('ng-select, mat-select, p-dropdown, .ng-select, .p-dropdown, mat-autocomplete')) return false;
        }
        return true;
    }

    // "owner" = labels before the Portion label; "occupier" = Portion and every label after it
    function scoped(list, sec) {
        if (!sec) return list;
        const portion = findLabel('Portion', 0, null);
        if (sec === 'owner') return portion ? list.filter(l => l.compareDocumentPosition(portion) & FOLLOWING) : list;
        if (!portion) return [];
        return list.filter(l => l === portion || (portion.compareDocumentPosition(l) & FOLLOWING));
    }

    function findLabel(text, nth, sec) {
        const key = lab(text);
        const cands = [...document.querySelectorAll(LABEL_SEL)].filter(visible);
        let hits = scoped(cands.filter(l => lab(l.textContent) === key), sec);
        if (!hits.length) {
            hits = scoped(cands.filter(l => lab(l.textContent).indexOf(key) === 0 && lab(l.textContent).length <= key.length + 3), sec);
        }
        if (!hits.length) {
            const plain = [...document.querySelectorAll('span, div, p, b, strong, h5, h6')].filter(e => e.children.length === 0 && visible(e));
            hits = scoped(plain.filter(l => lab(l.textContent) === key), sec);
        }
        return hits[nth || 0] || null;
    }

    // every ordinary control after the label and before the next label, in page order
    function controlsFor(label) {
        const others = [...document.querySelectorAll('label, .form-label, .control-label, mat-label')].filter(l => l !== label && visible(l));
        const nextLabel = others.find(l => label.compareDocumentPosition(l) & FOLLOWING);
        let list = [...document.querySelectorAll(CTRL_SEL)].filter(c => isCtrl(c) && visible(c) && (label.compareDocumentPosition(c) & FOLLOWING));
        if (nextLabel) list = list.filter(c => nextLabel.compareDocumentPosition(c) & PRECEDING);

        if (label.htmlFor) {
            const byFor = document.getElementById(label.htmlFor);
            if (byFor && isCtrl(byFor)) {
                const main = byFor.closest('ng-select, mat-select, p-dropdown') || byFor;
                return [main].concat(list.filter(c => c !== main && !main.contains(c) && (main.compareDocumentPosition(c) & FOLLOWING)));
            }
        }
        const wrapped = [...label.querySelectorAll(CTRL_SEL)].filter(isCtrl);
        return wrapped.length ? wrapped.concat(list.filter(c => wrapped.indexOf(c) === -1)) : list;
    }

    // radio buttons right after the label (before any ordinary control)
    function radiosFor(label) {
        const all = [...document.querySelectorAll('input[type="radio"]')].filter(r => label.compareDocumentPosition(r) & FOLLOWING);
        if (!all.length) return [];
        const first = all[0];
        const ctrl = [...document.querySelectorAll(CTRL_SEL)].find(c => isCtrl(c) && visible(c) && (label.compareDocumentPosition(c) & FOLLOWING));
        if (ctrl && (first.compareDocumentPosition(ctrl) & PRECEDING)) return [];
        let group = ctrl ? all.filter(r => ctrl.compareDocumentPosition(r) & PRECEDING) : all.slice(0, 4);
        if (first.name) group = group.filter(r => r.name === first.name);
        return group.slice(0, 6);
    }

    function radioText(r) {
        const byFor = r.id ? document.querySelector('label[for="' + String(r.id).replace(/"/g, '\\"') + '"]') : null;
        if (byFor) return byFor.textContent;
        const wrap = r.closest('label');
        if (wrap) return wrap.textContent;
        const sib = r.nextSibling && r.nextSibling.textContent && r.nextSibling.textContent.trim();
        return sib || (r.nextElementSibling && r.nextElementSibling.textContent) || r.value || '';
    }

    function locate(task) {
        const label = findLabel(task.find, task.nth || 0, task.sec);
        if (!label) return null;
        if (task.choice) {
            const radios = radiosFor(label);
            if (radios.length) return { radios: radios };
        }
        const el = controlsFor(label)[task.idx || 0];
        return el ? { el: el } : null;
    }

    // ---------- dropdown kinds ----------

    const KINDS = {
        'NG-SELECT': {
            opener: el => el.querySelector('.ng-select-container') || el,
            options: el => {
                let p = el.querySelector('.ng-dropdown-panel');
                if (!p) { const all = [...document.querySelectorAll('.ng-dropdown-panel')].filter(visible); p = all[all.length - 1]; }
                return p ? [...p.querySelectorAll('.ng-option:not(.ng-option-disabled):not(.ng-optgroup)')] : [];
            },
            optText: o => (o.querySelector('.ng-option-label') || o).textContent,
            selected: el => [...el.querySelectorAll('.ng-value-label')].map(x => x.textContent.trim()),
            isOpen: el => el.classList.contains('ng-select-opened'),
            disabled: el => el.classList.contains('ng-select-disabled'),
            loading: el => !!el.querySelector('.ng-spinner-loader'),
            searchBox: el => el.querySelector('.ng-input input')
        },
        'MAT-SELECT': {
            opener: el => el.querySelector('.mat-mdc-select-trigger, .mat-select-trigger') || el,
            options: () => [...document.querySelectorAll('.cdk-overlay-container mat-option')],
            optText: o => o.textContent,
            selected: el => {
                const v = el.querySelector('.mat-mdc-select-value-text, .mat-select-value-text');
                const t = v ? v.textContent.trim() : '';
                return t ? [t] : [];
            },
            isOpen: el => el.getAttribute('aria-expanded') === 'true',
            disabled: el => el.getAttribute('aria-disabled') === 'true',
            loading: () => false,
            searchBox: () => null
        },
        'P-DROPDOWN': {
            opener: el => el.querySelector('.p-dropdown') || el,
            options: () => [...document.querySelectorAll('.p-dropdown-panel .p-dropdown-item, .p-select-overlay .p-select-option')],
            optText: o => o.textContent,
            selected: el => {
                const l = el.querySelector('.p-dropdown-label, .p-select-label');
                const t = l && !l.classList.contains('p-placeholder') ? l.textContent.trim() : '';
                return t ? [t] : [];
            },
            isOpen: () => !!document.querySelector('.p-dropdown-panel, .p-select-overlay'),
            disabled: el => el.classList.contains('p-disabled'),
            loading: () => false,
            searchBox: () => null
        }
    };

    const PLACEHOLDER = /^(please)?select|^--|^choose/i;

    function matchRows(rows, wanted) {
        const t = sq(wanted);
        const exact = rows.filter(r => sq(r.text) === t);
        if (exact.length) return { row: exact[0], partial: false, dup: exact.length };
        // partial matches are only safe for names, not for numbers like “1”
        if (!/^\d+$/.test(t)) {
            const part = rows.filter(r => sq(r.text).indexOf(t) !== -1);
            if (part.length === 1) return { row: part[0], partial: true, dup: 1 };
        }
        return null;
    }

    const kindName = el => el.tagName.toUpperCase();

    function readValue(el) {
        const tag = kindName(el);
        if (tag === 'SELECT') {
            if (el.selectedIndex < 0 || el.value === '') return '';
            const t = el.options[el.selectedIndex].textContent.trim();
            return PLACEHOLDER.test(t) ? '' : t;
        }
        if (KINDS[tag]) return KINDS[tag].selected(el).join(', ').trim();
        return (el.value || '').trim();
    }

    function searchFor(box, term) {
        try { box.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        d.set.call(box, term);
        box.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function closeList(el, K) {
        if (!K.isOpen(el)) return;
        const t = K.searchBox(el) || el;
        pressEscape(t);
        try { t.blur(); } catch (e) { /* ignore */ }
    }

    // =====================================================
    // SETTING A FIELD
    // =====================================================

    async function pickNative(id, el, wanted, label, T, chip) {
        const rowsOf = () => [...el.options]
            .map(o => ({ el: o, text: o.textContent.trim() }))
            .filter(r => r.text && !PLACEHOLDER.test(r.text));

        if (sq(readValue(el)) === sq(wanted)) { log(`${label}: “${wanted}” is already selected.`); return; }

        const found = await waitFor(id, T.wait, `Loading ${label} options`, chip,
            () => !el.disabled && matchRows(rowsOf(), wanted), 250);
        if (!found) {
            const sample = rowsOf().slice(0, 12).map(r => r.text).join(' | ');
            throw new Error(`Couldn’t find “${wanted}” in ${label}. Options: ${sample || 'none'}`);
        }
        await pause(id, T.settle, 'List settling', chip);
        const m = matchRows(rowsOf(), wanted) || found;
        if (m.partial) log(`${label}: no exact match; using “${m.row.text}”.`, 'warning');

        el.selectedIndex = m.row.el.index;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        if (sq(readValue(el)) !== sq(m.row.text)) {
            notes.push(`${label} shows “${readValue(el)}” instead of “${m.row.text}”.`);
            log(`${label}: field shows “${readValue(el)}”.`, 'warning');
        } else {
            log(`${label}: selected “${m.row.text}”.`, 'success');
        }
    }

    async function pickCustom(id, el, K, wanted, label, T, chip) {
        if (K.selected(el).some(s => sq(s) === sq(wanted))) { log(`${label}: “${wanted}” is already selected.`); return; }

        const ready = await waitFor(id, T.wait, `Waiting for ${label}`, chip, () => !K.disabled(el) && !K.loading(el), 200);
        if (!ready) throw new Error(`${label} stayed disabled or loading for ${secs(T.wait)} seconds.`);

        if (!K.isOpen(el)) {
            realClick(K.opener(el));
            await pause(id, 250, 'Opening list', chip);
        }

        const rowsOf = () => K.options(el).map(o => ({ el: o, text: K.optText(o).trim() })).filter(r => r.text && !PLACEHOLDER.test(r.text));
        const box = K.searchBox(el);
        const canType = !!box && !box.readOnly;
        const terms = canType ? [wanted, wanted.slice(0, 10), ''] : [''];

        let found = null;
        for (let a = 0; a < terms.length && !found; a++) {
            if (canType) searchFor(box, terms[a]);
            found = await waitFor(id, a === 0 ? T.wait : 4000, `Loading ${label} options`, chip, () => matchRows(rowsOf(), wanted), 200);
        }
        if (!found) {
            const sample = rowsOf().slice(0, 12).map(r => r.text).join(' | ');
            closeList(el, K);
            throw new Error(`Couldn’t find “${wanted}” in ${label}. Options: ${sample || 'none'}`);
        }

        await pause(id, T.settle, 'List settling', chip);
        const m = matchRows(rowsOf(), wanted) || found;
        if (m.partial) log(`${label}: no exact match; using “${m.row.text}”.`, 'warning');
        if (m.dup > 1) log(`${label}: ${m.dup} options match “${wanted}”; using the first.`, 'warning');

        realClick(m.row.el);

        const ok = await waitFor(id, 3000, `Checking ${label}`, chip, () => K.selected(el).some(s => sq(s) === sq(m.row.text)), 150);
        closeList(el, K);
        if (!ok) {
            notes.push(`${label} doesn’t show “${m.row.text}”; check it.`);
            log(`${label}: couldn’t confirm “${m.row.text}” was selected.`, 'warning');
        } else {
            log(`${label}: selected “${m.row.text}”.`, 'success');
        }
    }

    function pickRadio(radios, wanted, label) {
        const rows = radios.map(r => ({ el: r, text: radioText(r).trim() }));
        let hit = rows.find(r => sq(r.text) === sq(wanted)) || rows.find(r => sq(r.el.value) === sq(wanted));
        if (!hit) throw new Error(`Couldn’t find “${wanted}” in ${label}. Options: ${rows.map(r => r.text).join(' | ') || 'none'}`);
        if (hit.el.checked) { log(`${label}: “${hit.text}” is already selected.`); return; }
        hit.el.click();
        if (!hit.el.checked) {
            const l = (hit.el.id && document.querySelector('label[for="' + String(hit.el.id).replace(/"/g, '\\"') + '"]')) || hit.el.closest('label');
            if (l) l.click();
        }
        if (!hit.el.checked) {
            notes.push(`${label} doesn’t show “${hit.text}”; check it.`);
            log(`${label}: couldn’t confirm “${hit.text}”.`, 'warning');
        } else {
            log(`${label}: selected “${hit.text}”.`, 'success');
        }
    }

    async function fillField(id, task, wanted, T) {
        setItem(task.label, 'Finding the field', task.chip);
        const found = await waitFor(id, T.wait, `Looking for “${task.find}”`, task.chip, () => locate(task), 250);
        if (!found) throw new Error(`Couldn’t find the ${task.sec} “${task.find}” field on this page.`);

        if (found.radios) return pickRadio(found.radios, wanted, task.label);

        const el = found.el;
        const tag = kindName(el);
        if (tag === 'SELECT') return pickNative(id, el, wanted, task.label, T, task.chip);
        if (KINDS[tag]) return pickCustom(id, el, KINDS[tag], wanted, task.label, T, task.chip);

        if (tag === 'INPUT' || tag === 'TEXTAREA') {
            const ready = await waitFor(id, T.wait, `Waiting for ${task.label}`, task.chip, () => !el.disabled && !el.readOnly, 200);
            if (!ready) throw new Error(`${task.label} is read-only or disabled.`);
            if (el.value === wanted) { log(`${task.label} already shows “${wanted}”.`); return; }
            setNativeValue(el, wanted);
            await wait(150); // input masks re-format on the next tick
            if (task.cnic) {
                const ok = digits(el.value) === digits(wanted);
                log(`${task.label} now shows “${el.value}”.`, ok ? 'success' : 'warning');
                if (!ok) notes.push(`${task.label} shows “${el.value}” instead of “${wanted}”.`);
                if (digits(wanted).length !== 13) notes.push(`${task.label} has ${digits(wanted).length} digits; the field expects 13.`);
            } else if (el.value !== wanted) {
                notes.push(`${task.label} shows “${el.value}” instead of “${wanted}”.`);
                log(`${task.label}: field shows “${el.value}”.`, 'warning');
            } else {
                log(`${task.label} set to “${wanted}”.`, 'success');
            }
            return;
        }
        throw new Error(`${task.label}: unsupported field type <${tag.toLowerCase()}>.`);
    }

    // ---------- panels and Add buttons ----------

    async function ensurePanel(id, sec, T, chip) {
        const name = sec === 'owner' ? 'Owner' : 'Occupier';
        const probe = () => sec === 'owner' ? findLabel('Name of Owner', 0, null) : findLabel('Portion', 0, null);
        if (probe()) { log(`${name} panel is already open.`); return; }

        setItem(`${name} panel`, 'Looking for the button', chip);
        const re = sec === 'owner' ? /owner.?s\s+information/i : /occupier.?s\s+information/i;
        const btn = [...document.querySelectorAll('button, a, [role="button"]')]
            .filter(b => visible(b) && re.test(b.textContent) && !/hide/i.test(b.textContent))[0];
        if (!btn) throw new Error(`The ${name} panel is closed and its “${name}’s Information” button wasn’t found.`);

        realClick(btn);
        log(`Clicked “${btn.textContent.trim()}”.`);
        const opened = await waitFor(id, Math.min(T.wait, 8000), `Opening ${name.toLowerCase()} panel`, chip, probe, 150);
        if (!opened) throw new Error(`The ${name.toLowerCase()} panel didn’t open.`);
        log(`${name} panel is open.`, 'success');
        await pause(id, T.settle, 'Panel settling', chip);
    }

    async function clickAdd(id, sec, T, chip) {
        const name = sec === 'owner' ? 'owner' : 'occupier';
        setItem(`Add ${name}`, 'Looking for the button', chip);
        const anchorTask = sec === 'owner'
            ? TASKS.find(t => t.sec === 'owner' && t.idx === 1)
            : TASKS.find(t => t.label === 'Occupier phone');
        const loc = locate(anchorTask);
        const anchor = loc && (loc.el || loc.radios[0]);
        if (!anchor) throw new Error(`Couldn’t work out where the ${name} “Add” button is.`);

        const btn = [...document.querySelectorAll('button, a.btn, input[type="button"], input[type="submit"]')]
            .filter(b => visible(b) && (anchor.compareDocumentPosition(b) & FOLLOWING) && /\badd\b/i.test((b.textContent || b.value || '').trim()))[0];
        if (!btn) throw new Error(`The ${name} “Add” button wasn’t found.`);

        realClick(btn);
        log(`Clicked “${(btn.textContent || btn.value).trim()}” for the ${name}.`, 'success');
        await pause(id, Math.max(800, T.settle), 'Waiting for the table', chip);

        const bodyText = document.body.textContent || '';
        if (sec === 'owner' && bodyText.indexOf('No owner added yet') !== -1) {
            notes.push('The owner table still says “No owner added yet”; check the required fields.');
            log('Owner table still empty after clicking Add.', 'warning');
        }
        if (sec === 'occupier' && bodyText.indexOf('No occupier added yet') !== -1) {
            notes.push('The occupier table still says “No occupier added yet”; check the required fields.');
            log('Occupier table still empty after clicking Add.', 'warning');
        }
    }

    // =====================================================
    // FILL
    // =====================================================

    function readConfig() {
        const cfg = {};
        Object.keys(FIELDS).forEach(id => { if (isTextId(id)) cfg[id] = $(id).value.trim(); });
        Object.keys(FLAGS).forEach(id => { cfg[id] = $(id).checked; });
        if (cfg.oShare && !/^\d{1,4}\s*\/\s*\d{1,4}$/.test(cfg.oShare)) return { err: 'Share must look like 1/8.' };
        return cfg;
    }

    function buildTasks(cfg, T) {
        const tasks = [];
        ['owner', 'occupier'].forEach(sec => {
            const chip = sec === 'owner' ? 0 : 1;
            const mine = TASKS.filter(t => t.sec === sec && t.val(cfg));
            if (!mine.length) return;
            tasks.push({ chip: chip, title: (sec === 'owner' ? 'Owner' : 'Occupier') + ' panel', run: id => ensurePanel(id, sec, T, chip) });
            mine.forEach(t => tasks.push({ chip: chip, title: t.label, run: id => fillField(id, t, t.val(cfg), T) }));
            if (cfg[sec === 'owner' ? 'cAddOwner' : 'cAddOcc']) {
                tasks.push({ chip: chip, title: 'Add ' + sec, run: id => clickAdd(id, sec, T, chip) });
            }
        });
        return tasks;
    }

    // true when the owner name box already has something typed
    function hasExistingEntry() {
        const label = findLabel('Name of Owner', 0, 'owner');
        const ctrl = label && controlsFor(label)[0];
        return !!ctrl && readValue(ctrl) !== '';
    }

    function startFill(auto) {
        if (activeRun) return;
        const cfg = readConfig();
        if (cfg.err) {
            say(cfg.err, 'error');
            setOpen(true);
            return;
        }

        const T = { delay: num('tDelay'), wait: num('tWait'), settle: num('tSettle'), gap: num('tGap') };
        const tasks = buildTasks(cfg, T);
        if (!tasks.length) {
            say('Every owner and occupier box is empty, so there is nothing to fill. Type values in Settings.', 'error');
            setOpen(true);
            return;
        }

        notes = [];
        startScroll = { x: window.scrollX, y: window.scrollY };
        V.done = 0;
        V.total = tasks.length;
        V.title = auto ? 'Auto-fill' : 'Filling';
        refreshStats();
        say('');

        log(`STARTED ${auto ? 'auto' : 'manual'} fill: ${plural(tasks.length, 'step')}.`, 'success');
        runFill(beginRun(), tasks, T, auto);
    }

    async function runFill(id, tasks, T, auto) {
        try {
            setItem('Getting ready', 'Waiting for the form', -1);
            const ready = await waitFor(id, T.wait, 'Waiting for the form', -1, () => findLabel('Division', 0, null), 250);
            if (!ready) throw new Error('The Add Property form wasn’t found on this page.');

            if (auto) {
                setItem('Auto-fill', 'Starting soon', -1);
                await pause(id, T.delay, 'Starting soon', -1);
                const free = await waitFor(id, 120000, 'Waiting for the location fill', -1, () => !locationFillBusy(), 400);
                if (!free) throw new Error('The location fill is still running after 2 minutes.');
                if (hasExistingEntry()) {
                    endRun('skipped', 'The owner name already has something typed, so nothing was changed. Press Fill to override.', 'warn', 'Already started');
                    return;
                }
            } else if (locationFillBusy()) {
                throw new Error('The location fill is still running. Press Fill again when it finishes.');
            }

            for (let i = 0; i < tasks.length; i++) {
                chk(id);
                const task = tasks[i];
                setItem(task.title, 'Working', task.chip);
                await task.run(id);
                V.done++;
                refreshStats();
                paint();
                if (i < tasks.length - 1) await pause(id, T.gap, 'Next step', task.chip);
            }

            restoreScroll();
            if (notes.length) {
                endRun('done', `Filled ${plural(V.total, 'step')}. Check: ${notes.join(' ')}`, 'warn');
            } else {
                endRun('done', `Filled ${plural(V.total, 'step')}. Check the details, then press Save.`, 'ok');
            }
        } catch (error) {
            failRun(id, error);
        }
    }

    // =====================================================
    // MODE SWITCHING
    // =====================================================

    const prefs = store.get(KEYS.prefs, {});

    function savePrefs() {
        const out = { mode };
        Object.keys(FIELDS).forEach(id => { out[id] = $(id).value; });
        Object.keys(FLAGS).forEach(id => { out[id] = $(id).checked; });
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
        runStart = 0;
        runEnd = 0;
        say('');

        buildRunLayout();
        paint();
        savePrefs();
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
        if (tab.dataset.mode !== mode) setMode(tab.dataset.mode, false);
    });

    $('tabs').addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        setMode(mode === 'auto' ? 'manual' : 'auto', true);
    });

    $('startBtn').addEventListener('click', () => {
        if (!activeRun) startFill(false);
    });

    $('stopBtn').addEventListener('click', () => {
        if (!activeRun) return;
        if (!stopArmed) { armStop(); return; }
        disarmStop();
        stopByUser();
    });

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
            cancelSleep();
        }
        closedFor = location.href;
        unmount();
    });

    $('resetDefaults').addEventListener('click', () => {
        if (activeRun) return;
        Object.keys(FIELDS).forEach(id => { $(id).value = FIELDS[id]; });
        Object.keys(FLAGS).forEach(id => { $(id).checked = FLAGS[id]; });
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

    Object.keys(FIELDS).forEach(id => { $(id).addEventListener('input', savePrefs); });
    Object.keys(FLAGS).forEach(id => { $(id).addEventListener('change', savePrefs); });

    // =====================================================
    // INIT + SINGLE-PAGE-APP ROUTE WATCHER
    // =====================================================

    Object.keys(FIELDS).forEach(id => {
        const saved = prefs[id];
        $(id).value = saved !== undefined ? saved : FIELDS[id];
    });
    Object.keys(FLAGS).forEach(id => { $(id).checked = prefs[id] === true; });

    const onRoute = () => /\/property\/addEditProperty/i.test(location.pathname);
    const isAddRoute = () => /\/property\/addEditProperty\/null\/null\/?$/i.test(location.pathname);
    const nativeHiptHudActive = () => !!document.getElementById('autobrow-hipt-hud-root');

    let routeObserver = null;
    let routeCheckScheduled = false;

    function syncRouteState() {
        if (!document.body) return;
        if (nativeHiptHudActive()) {
            if (host.isConnected) {
                log('Yielding to native HIPT Property HUD.', 'warning');
                unmount();
            }
            return;
        }
        if (onRoute()) {
            if (!host.isConnected && location.href !== closedFor && findLabel('Division', 0, null)) {
                mount();
            }
            if (!routeObserver && !host.isConnected) {
                routeObserver = new MutationObserver(() => {
                    if (routeCheckScheduled) return;
                    routeCheckScheduled = true;
                    setTimeout(() => {
                        routeCheckScheduled = false;
                        if (onRoute() && !host.isConnected && location.href !== closedFor && findLabel('Division', 0, null)) {
                            routeObserver?.disconnect();
                            routeObserver = null;
                            mount();
                        }
                    }, 180);
                });
                routeObserver.observe(document.body, { childList: true, subtree: true });
            }
        } else {
            closedFor = '';
            if (routeObserver) { routeObserver.disconnect(); routeObserver = null; }
            if (host.isConnected) unmount();
        }
    }

    function mount() {
        if (nativeHiptHudActive()) return;
        if (routeObserver) { routeObserver.disconnect(); routeObserver = null; }
        document.body.appendChild(host);
        abDrag.clamp();
        setPhase('idle');
        setMode(prefs.mode === 'auto' ? 'auto' : 'manual', false);
        setOpen(mode === 'manual'); // manual: show the settings so this property's names can be typed
        log('Owner & Occupier fill ready (' + mode + ' mode).', 'success');
        if (mode === 'auto' && isAddRoute()) startFill(true);
    }

    function unmount() {
        activeRun = 0;
        cancelSleep();
        disarmStop();
        clearInterval(tick);
        tick = null;
        if (routeObserver) { routeObserver.disconnect(); routeObserver = null; }
        host.remove();
    }

    // Event-driven SPA route watcher (zero perpetual polling)
    ['pushState', 'replaceState'].forEach(fn => {
        const orig = history[fn];
        if (typeof orig !== 'function') return;
        history[fn] = function () {
            const ret = orig.apply(this, arguments);
            setTimeout(syncRouteState, 80);
            return ret;
        };
    });
    window.addEventListener('popstate', () => setTimeout(syncRouteState, 80));
    window.addEventListener('autobrow:builtin-route-sync', function (ev) {
        const ids = ev && ev.detail && Array.isArray(ev.detail.matchedIds) ? ev.detail.matchedIds : null;
        if (ids && ids.indexOf(AB_SCRIPT_ID) === -1) {
            closedFor = '';
            if (host.isConnected) unmount();
        } else {
            syncRouteState();
        }
    });
    syncRouteState();

})();
