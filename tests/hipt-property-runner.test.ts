import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSXMini from 'xlsx/dist/xlsx.mini.min.js';
import {
  isHiptTargetUrl,
  isHiptAddEditPropertyUrl,
  isHiptNewPropertyUrl,
  isHiptPropertySearchUrl,
  isHiptArrearSearchUrl,
} from '../src/utils/matcher';
import {
  buildHiptStatusExportWorkbook,
  buildHiptTemplateWorkbook,
  buildUpdatedHiptCsv,
  DEFAULT_HIPT_STATIC_CONFIG,
  formatCnicDashed,
  formatStatusForSheet,
  HIPT_ARREAR_YEARS,
  HIPT_DROPDOWN_CATALOG,
  isValidPortalSystemPin,
  normalizeArrearAmount,
  normalizeCnicDigits,
  normalizePositiveAreaValue,
  parseRowsToHiptUnits,
  parseShareFraction,
  parseUnitStatus,
  parseWorkbookToTable,
  splitPipeValues,
  workbookToUint8Array,
} from '../src/utils/automation-modules/hipt-schema';
import { HiptPropertyRunner } from '../src/utils/automation-modules/hipt-property-runner';

const XLSX: any = (XLSXMini as any)?.default || XLSXMini;

// ---------------------------------------------------------------------------
// Lightweight Mock DOM for Angular + @ng-select/ng-select (node vitest env)
// ---------------------------------------------------------------------------

interface MockNode {
  tagName: string;
  id: string;
  type: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  readOnly: boolean;
  textContent: string;
  className: string;
  isConnected: boolean;
  attributes: Record<string, string>;
  style: Record<string, string>;
  children: MockNode[];
  parent: MockNode | null;
  classList: {
    contains: (c: string) => boolean;
    add: (...c: string[]) => void;
    remove: (...c: string[]) => void;
    toggle: (c: string, force?: boolean) => boolean;
  };
  listeners: Record<string, Array<(ev: any) => void>>;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  appendChild: (child: MockNode) => MockNode;
  querySelector: (sel: string) => MockNode | null;
  querySelectorAll: (sel: string) => MockNode[];
  closest: (sel: string) => MockNode | null;
  contains: (target: MockNode | null | undefined) => boolean;
  addEventListener: (ev: string, fn: (e: any) => void) => void;
  dispatchEvent: (ev: any) => boolean;
  click: () => void;
  focus: () => void;
  blur: () => void;
  scrollIntoView: () => void;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  getClientRects: () => Array<{ left: number; top: number; width: number; height: number }>;
}

function makeMockNode(tagName: string, attrs: Record<string, string> = {}, textContent = ''): MockNode {
  const listeners: Record<string, Array<(ev: any) => void>> = {};
  let ownText = String(textContent ?? '');
  const node: MockNode = {
    tagName: tagName.toUpperCase(),
    id: attrs.id || '',
    type: attrs.type || '',
    value: attrs.value || '',
    checked: false,
    disabled: false,
    readOnly: false,
    get textContent() {
      return ownText || node.children.map((c) => c.textContent).join(' ');
    },
    set textContent(v: string) {
      ownText = String(v ?? '');
    },
    className: attrs.class || '',
    isConnected: true,
    attributes: { ...attrs },
    style: {},
    children: [],
    parent: null,
    listeners,
    classList: {
      contains: (c: string) => node.className.split(/\s+/).filter(Boolean).includes(c),
      add: (...cs: string[]) => {
        const set = new Set(node.className.split(/\s+/).filter(Boolean));
        cs.forEach((c) => set.add(c));
        node.className = Array.from(set).join(' ');
      },
      remove: (...cs: string[]) => {
        const drop = new Set(cs);
        node.className = node.className
          .split(/\s+/)
          .filter((c) => c && !drop.has(c))
          .join(' ');
      },
      toggle: (c: string, force?: boolean) => {
        const has = node.classList.contains(c);
        const next = force !== undefined ? force : !has;
        if (next) node.classList.add(c);
        else node.classList.remove(c);
        return next;
      },
    },
    setAttribute(k: string, v: string) {
      node.attributes[k] = String(v);
      if (k === 'id') node.id = String(v);
      if (k === 'class') node.className = String(v);
      if (k === 'type') node.type = String(v);
    },
    getAttribute(k: string) {
      return Object.prototype.hasOwnProperty.call(node.attributes, k) ? node.attributes[k] : null;
    },
    appendChild(child: MockNode) {
      child.parent = node;
      node.children.push(child);
      return child;
    },
    querySelector(sel: string) {
      return node.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel: string) {
      const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
      const out: MockNode[] = [];
      const walk = (cur: MockNode) => {
        for (const ch of cur.children) {
          if (parts.some((p) => matchesSelector(ch, p))) {
            out.push(ch);
          }
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    closest(sel: string) {
      let cur: MockNode | null = node;
      while (cur) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parent;
      }
      return null;
    },
    contains(target: MockNode | null | undefined) {
      let cur: MockNode | null | undefined = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parent;
      }
      return false;
    },
    addEventListener(ev: string, fn: (e: any) => void) {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    dispatchEvent(ev: any) {
      const type = ev?.type || '';
      if (type === 'click') {
        for (const fn of listeners['click'] || []) fn(ev);
      } else {
        for (const fn of listeners[type] || []) fn(ev);
      }
      return true;
    },
    click() {
      node.dispatchEvent({ type: 'click', target: node });
    },
    focus() {},
    blur() {},
    scrollIntoView() {},
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 100, height: 30 }),
    getClientRects: () =>
      node.style.display === 'none' ? [] : [{ left: 10, top: 10, width: 100, height: 30 }],
  };
  return node;
}

function matchesSelector(el: MockNode, sel: string): boolean {
  if (sel === '*') return true;
  // Handle simple compound selectors used by HiptPropertyRunner
  if (sel === '[formcontrolname]' || sel === '[formControlName]') {
    return Boolean(el.getAttribute('formcontrolname') || el.getAttribute('formControlName'));
  }
  if (sel === '[formcontrolname].ng-invalid') {
    return Boolean(el.getAttribute('formcontrolname')) && el.classList.contains('ng-invalid');
  }
  if (sel === '.ng-option:not(.ng-option-disabled):not(.ng-optgroup)') {
    return (
      el.classList.contains('ng-option') &&
      !el.classList.contains('ng-option-disabled') &&
      !el.classList.contains('ng-optgroup')
    );
  }
  if (sel === '.ng-input input') {
    return el.tagName === 'INPUT' && Boolean(el.parent?.classList.contains('ng-input'));
  }
  if (sel === 'table tbody tr') {
    return el.tagName === 'TR' && el.parent?.tagName === 'TBODY' && Boolean(el.closest('table'));
  }
  if (sel === 'table tbody td') {
    return el.tagName === 'TD' && Boolean(el.closest('tbody'));
  }
  if (sel === '.ng-value .ng-value-icon') {
    return el.classList.contains('ng-value-icon') && Boolean(el.parent?.classList.contains('ng-value'));
  }
  if (sel === 'button[type="submit"]') {
    return el.tagName === 'BUTTON' && el.type === 'submit';
  }
  if (sel === 'button.btn-success') {
    return el.tagName === 'BUTTON' && el.classList.contains('btn-success');
  }
  const hasUnquotedSpace = / (?=(?:[^"]*"[^"]*")*[^"]*$)/.test(sel.trim()) && !/^[a-zA-Z0-9_-]*\[[^\]]+\]$/.test(sel.trim());
  if (hasUnquotedSpace) {
    const parts = sel.trim().match(/(?:[^\s"]+|"[^"]*")+/g) || sel.trim().split(/\s+/);
    const tail = parts[parts.length - 1];
    if (!matchesSelector(el, tail)) return false;
    let cur = el.parent;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cur && !matchesSelector(cur, parts[i])) {
        cur = cur.parent;
      }
      if (!cur) return false;
      cur = cur.parent;
    }
    return true;
  }
  if (sel.startsWith('[') && sel.endsWith(']') && !sel.slice(1, -1).includes('[')) {
    const inner = sel.slice(1, -1);
    const startsMatch = /^([a-zA-Z0-9_-]+)\^="([^"]+)"$/.exec(inner);
    if (startsMatch) {
      return (el.getAttribute(startsMatch[1]) || '').startsWith(startsMatch[2]);
    }
    const subMatch = /^([a-zA-Z0-9_-]+)\*="([^"]+)"$/.exec(inner);
    if (subMatch) {
      return (el.getAttribute(subMatch[1]) || '').includes(subMatch[2]);
    }
    const eqMatch = /^([a-zA-Z0-9_-]+)="([^"]*)"$/.exec(inner);
    if (eqMatch) {
      return (el.getAttribute(eqMatch[1]) || '') === eqMatch[2];
    }
    return el.getAttribute(inner) !== null;
  }
  // General compound selector support (tag, #id, .cls, [attr="val"])
  const compoundMatch = /^([a-zA-Z0-9_-]+)?((?:#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\])+)$/.exec(sel);
  if (compoundMatch) {
    const [, tag, rest] = compoundMatch;
    const tokens = rest.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || [];
    if (tokens.length > 1 || tag) {
      if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      return tokens.every((tok) => matchesSelector(el, tok));
    }
  }
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  return el.tagName.toLowerCase() === sel.toLowerCase();
}

function createMockNgSelect(
  formControlName: string,
  optionsList: string[],
  opts: { multiple?: boolean } = {}
): MockNode {
  const classes = ['ng-select', opts.multiple ? 'ng-select-multiple' : 'ng-select-single'];
  const ngSelect = makeMockNode('ng-select', {
    formcontrolname: formControlName,
    class: classes.join(' '),
  });
  const container = makeMockNode('div', { class: 'ng-select-container' });
  const valueContainer = makeMockNode('div', { class: 'ng-value-container' });
  const inputWrap = makeMockNode('div', { class: 'ng-input' });
  const searchInput = makeMockNode('input', { type: 'text', role: 'combobox' });
  inputWrap.appendChild(searchInput);
  valueContainer.appendChild(inputWrap);
  const clearWrapper = makeMockNode('span', { class: 'ng-clear-wrapper', title: 'Clear all' });
  clearWrapper.addEventListener('click', () => {
    valueContainer.children = valueContainer.children.filter((c) => !c.classList.contains('ng-value'));
    ngSelect.dispatchEvent({ type: 'change', target: ngSelect });
  });
  const arrow = makeMockNode('span', { class: 'ng-arrow-wrapper' });
  container.appendChild(valueContainer);
  container.appendChild(clearWrapper);
  container.appendChild(arrow);
  ngSelect.appendChild(container);

  const panel = makeMockNode('div', { class: 'ng-dropdown-panel' });
  panel.style.display = 'none';
  ngSelect.appendChild(panel);

  const setOptions = (items: string[]) => {
    panel.children.length = 0;
    for (const label of items) {
      const opt = makeMockNode('div', { class: 'ng-option' });
      const lbl = makeMockNode('span', { class: 'ng-option-label' }, label);
      opt.textContent = label;
      opt.appendChild(lbl);
      opt.addEventListener('click', () => {
        if (!opts.multiple) {
          valueContainer.children = valueContainer.children.filter(
            (c) => !c.classList.contains('ng-value')
          );
        }
        const valChip = makeMockNode('div', { class: 'ng-value' });
        const removeIcon = makeMockNode('span', { class: 'ng-value-icon left' }, '×');
        removeIcon.addEventListener('click', () => {
          valueContainer.children = valueContainer.children.filter((c) => c !== valChip);
          ngSelect.dispatchEvent({ type: 'change', target: ngSelect });
        });
        const valLbl = makeMockNode('span', { class: 'ng-value-label' }, label);
        valChip.appendChild(removeIcon);
        valChip.appendChild(valLbl);
        valueContainer.appendChild(valChip);
        if (!opts.multiple) {
          ngSelect.classList.remove('ng-select-opened');
          panel.style.display = 'none';
        }
        ngSelect.classList.remove('ng-invalid');
        ngSelect.dispatchEvent({ type: 'change', target: ngSelect });
      });
      panel.appendChild(opt);
    }
  };

  setOptions(optionsList);

  const toggleOpen = () => {
    const next = !ngSelect.classList.contains('ng-select-opened');
    ngSelect.classList.toggle('ng-select-opened', next);
    panel.style.display = next ? 'block' : 'none';
  };
  container.addEventListener('click', toggleOpen);
  arrow.addEventListener('click', toggleOpen);

  (ngSelect as any).__setOptions = setOptions;
  return ngSelect;
}

describe('HIPT URL Matchers', () => {
  it('matches HIPT base, addEditProperty, and new-property URLs accurately', () => {
    expect(isHiptTargetUrl('http://116.0.52.43:90/PunjabHighway/')).toBe(true);
    expect(
      isHiptTargetUrl('http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null')
    ).toBe(true);
    expect(isHiptTargetUrl('https://chatgpt.com/')).toBe(false);

    expect(
      isHiptAddEditPropertyUrl(
        'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/123/456'
      )
    ).toBe(true);
    expect(isHiptAddEditPropertyUrl('http://116.0.52.43:90/PunjabHighway/main/dashboard')).toBe(
      false
    );

    expect(
      isHiptNewPropertyUrl(
        'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null'
      )
    ).toBe(true);
    expect(
      isHiptNewPropertyUrl(
        'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/999/1'
      )
    ).toBe(false);
  });
});

describe('HIPT Schema, Dropdown Catalog & Excel/CSV Parser', () => {
  it('contains the complete verified Building Types and DC Rate catalog from live scan', () => {
    expect(HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Residential).toHaveLength(8);
    expect(HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Residential).toContain('Demolished / Under Construction');
    expect(HIPT_DROPDOWN_CATALOG.buildingTypesByClassification.Commercial).toHaveLength(171);
    expect(HIPT_DROPDOWN_CATALOG.portionIdsByPrefix.B).toHaveLength(50);
    expect(HIPT_DROPDOWN_CATALOG.portionIdsByPrefix.GF).toEqual(['GF']);
    expect(HIPT_DROPDOWN_CATALOG.dcRateTowns).toHaveLength(66);
    expect(HIPT_DROPDOWN_CATALOG.dcRateMauzas).toHaveLength(12);
  });

  it('normalizes CNICs, share fractions, and pipe values without splitting Killa semicolons', () => {
    expect(normalizeCnicDigits('36603-1234567-1')).toBe('3660312345671');
    expect(formatCnicDashed('3660312345671')).toBe('36603-1234567-1');
    expect(parseShareFraction(' 1 / 8 ')).toEqual(['1', '8']);
    expect(parseShareFraction('invalid')).toEqual(['', '']);

    // Semicolons in Killa No must NEVER be split
    expect(splitPipeValues('14;16;18;24-25')).toEqual(['14;16;18;24-25']);
    expect(splitPipeValues('14;16;18;24-25 | 1;2;3')).toEqual(['14;16;18;24-25', '1;2;3']);
  });

  it('parses rows with static fallback, pipe multi-owner/occupier, and grouped Property No rows', () => {
    const table = [
      [
        'Sr No',
        'Prop No',
        'Total Land Area',
        'Construction',
        'Owner Name',
        'Owner CNIC',
        'Owner Share',
        'Occupier Name',
        'Occupier CNIC',
        'Cover Area',
        'Classification',
        'Building Type',
        'Known For',
        'Killa No',
      ],
      [
        '101',
        '201',
        '120',
        'RCC',
        'Ali | Bilal',
        '3660311111111 | 3660322222222',
        '1/2 | 1/2',
        'Usman Store',
        '3660333333333',
        '450',
        'Commercial',
        'Shop',
        'Usman General Store',
        '14;16;18;24-25',
      ],
      [
        // Continuation row sharing Property No 201 adds second occupier without duplicating unit
        '',
        '201',
        '',
        '',
        '',
        '',
        '',
        'Zafar Clinic',
        '3660344444444',
        '300',
        'Commercial',
        'Clinic',
        'Zafar Medical',
        '',
      ],
      [
        '102',
        '202',
        '200',
        'Non-RCC',
        'Tariq',
        '3660355555555',
        '1/1',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ];

    const records = parseRowsToHiptUnits(table, DEFAULT_HIPT_STATIC_CONFIG, {
      groupByPropertyNo: true,
    });

    expect(records).toHaveLength(2);

    const first = records[0];
    expect(first.rowNumbers).toEqual([2, 3]);
    expect(first.unit.division).toBe('Multan'); // static fallback
    expect(first.unit.highway).toBe(DEFAULT_HIPT_STATIC_CONFIG.highway);
    expect(first.unit.dcRateKillaNo).toBe('14;16;18;24-25');
    expect(first.unit.owners).toHaveLength(2);
    expect(first.unit.owners[0].name).toBe('Ali');
    expect(first.unit.owners[1].name).toBe('Bilal');
    expect(first.unit.owners[1].gender).toBe('Male'); // broadcast static default
    expect(first.unit.occupiers).toHaveLength(2);
    expect(first.unit.occupiers[0].knownFor).toBe('Usman General Store');
    expect(first.unit.occupiers[1].buildingType).toBe('Clinic');

    const second = records[1];
    expect(second.rowNumbers).toEqual([4]);
    expect(second.unit.propertyNo).toBe('202');
    expect(second.unit.owners).toHaveLength(1);
    expect(second.unit.occupiers).toHaveLength(0);
  });

  it('round-trips generated template workbook and builds status export workbook', () => {
    const tpl = buildHiptTemplateWorkbook(DEFAULT_HIPT_STATIC_CONFIG);
    expect(tpl.SheetNames).toEqual(['Units', 'Dropdown Values', 'Instructions']);

    const bytes = workbookToUint8Array(tpl);
    const parsed = parseWorkbookToTable(bytes, 'Units');
    expect(parsed.activeSheet).toBe('Units');
    const units = parseRowsToHiptUnits(parsed.rows, DEFAULT_HIPT_STATIC_CONFIG, {
      groupByPropertyNo: true,
    });
    expect(units).toHaveLength(2);
    expect(units[0].unit.propertyNo).toBe('201');
    expect(units[1].unit.owners).toHaveLength(2);
    expect(units[1].unit.occupiers).toHaveLength(2);

    units[0].status = 'saved';
    const exportWb = buildHiptStatusExportWorkbook(units);
    expect(exportWb.SheetNames).toEqual(['HIPT Status']);
    const exportRows = XLSX.utils.sheet_to_json(exportWb.Sheets['HIPT Status'], { header: 1 });
    expect(exportRows[1][0]).toBe('V-8-1');
    expect(exportRows[1][3]).toBe('Done');
    expect(exportRows[1][4]).toBe('Pending');
    expect(exportRows[1][10]).toBe('201');
  });

  it('keeps distinct PIN units separate across clusters sharing Property No and round-trips Status in CSV', () => {
    const csv = [
      'PIN,Status,Serial No,Property No,Owner Name,Owner Share,Owner Phone,Occupier Name,Cover Area,Known For,Killa No',
      'V-8-1,Done,1,1,Salman Khan,1/1,03007725521,Salman Shop,450,Hardware Store,14;16;18;24-25',
      'V-9-1,Pending,1,1,Tariq Mahmood,1/1,03011234567,Tariq Clinic,500,Medical Clinic,',
    ].join('\n');

    const parsed = parseWorkbookToTable(new TextEncoder().encode(csv));
    const units = parseRowsToHiptUnits(parsed.rows, DEFAULT_HIPT_STATIC_CONFIG, {
      groupByPropertyNo: true,
    });

    // Must NOT merge V-8-1 and V-9-1 even though both have Property No = 1
    expect(units).toHaveLength(2);
    expect(units[0].unitKey).toBe('V-8-1');
    expect(units[0].status).toBe('saved');
    expect(units[1].unitKey).toBe('V-9-1');
    expect(units[1].status).toBe('pending');
    expect(formatStatusForSheet(units[0].status)).toBe('Done');

    // Mark V-9-1 saved and write updated CSV back
    units[1].status = 'saved';
    const updatedCsv = buildUpdatedHiptCsv(parsed.rows, units);
    const reparsed = parseWorkbookToTable(new TextEncoder().encode(updatedCsv));
    const reunits = parseRowsToHiptUnits(reparsed.rows, DEFAULT_HIPT_STATIC_CONFIG, {
      groupByPropertyNo: true,
    });

    expect(reunits).toHaveLength(2);
    expect(reunits[0].status).toBe('saved');
    expect(reunits[1].status).toBe('saved');
    expect(reunits[0].unit.owners[0].share).toBe('1/1');
    expect(reunits[0].unit.owners[0].phone).toBe('03007725521');
    expect(reunits[0].unit.dcRateKillaNo).toBe('14;16;18;24-25');
  });

  it('preserves fraction shares (1/1), leading zeros on phone numbers, and Killa semicolons when parsing CSV exports', () => {
    const csv = [
      'Serial No,Property No,Owner Name,Owner Share,Owner Phone,Occupier Name,Cover Area,Known For,Killa No',
      '2,2,Sumreen Kamran,1/1,03007725521,Sumreen Kamran,8364,Riphah International College,14;16;18;24-25',
    ].join('\n');
    const bytes = new TextEncoder().encode(csv);
    const parsed = parseWorkbookToTable(bytes);
    const units = parseRowsToHiptUnits(parsed.rows, DEFAULT_HIPT_STATIC_CONFIG, {
      groupByPropertyNo: false,
    });
    expect(units).toHaveLength(1);
    expect(units[0].unit.owners[0].share).toBe('1/1');
    expect(units[0].unit.owners[0].phone).toBe('03007725521');
    expect(units[0].unit.dcRateKillaNo).toBe('14;16;18;24-25');
  });
});

describe('HiptPropertyRunner Angular DOM Automation & Security Audit', () => {
  let origDocument: any;
  let origWindow: any;
  let globalSaveClicked: boolean;

  beforeEach(() => {
    HiptPropertyRunner.resetForTests();
    origDocument = (globalThis as any).document;
    origWindow = (globalThis as any).window;
    globalSaveClicked = false;

    const rootDoc = makeMockNode('html');
    const body = makeMockNode('body');
    rootDoc.appendChild(body);

    // Build Property Detail & Highway controls
    const division = createMockNgSelect('divisionId', ['Multan']);
    const district = createMockNgSelect('districtId', ['Vehari']);
    const tehsil = createMockNgSelect('tehsilId', ['Vehari']);
    const circle = createMockNgSelect('circleId', ['Khanewal Road']);
    const serialNo = makeMockNode('input', { formcontrolname: 'serialNo', type: 'number' });
    const highway = createMockNgSelect('highwayId', [DEFAULT_HIPT_STATIC_CONFIG.highway]);
    const propertyNo = makeMockNode('input', { formcontrolname: 'propertyNo', type: 'number' });
    const propertyType = createMockNgSelect('propertyTypeId', ['Regular', 'Plaza']);
    const totalLandAreaUnit = createMockNgSelect('totalLandAreaUnit', ['Sq.yds', 'Marla']);
    const totalLandArea = makeMockNode('input', { formcontrolname: 'totalLandArea', type: 'number' });
    const propertyAddress = makeMockNode('input', { formcontrolname: 'propertyAddress', type: 'text' });

    [
      division,
      district,
      tehsil,
      circle,
      serialNo,
      highway,
      propertyNo,
      propertyType,
      totalLandAreaUnit,
      totalLandArea,
      propertyAddress,
    ].forEach((n) => body.appendChild(n));

    // Owner Card (initially collapsed, expands on clicking "Show Owner's Information")
    const ownerCard = makeMockNode('div', { class: 'card border-navy' });
    const ownerHdr = makeMockNode('div', { class: 'card-header' }, "Owner's information");
    const orgSwitch = makeMockNode('input', { type: 'checkbox', id: 'customSwitch1' });
    const showOwnerLink = makeMockNode('a', {}, "Show Owner's Information");
    ownerHdr.appendChild(orgSwitch);
    ownerHdr.appendChild(showOwnerLink);
    ownerCard.appendChild(ownerHdr);

    const ownerForm = makeMockNode('div', { class: 'card-body' });
    const ownerName = makeMockNode('input', { formcontrolname: 'ownerName' });
    const ownerFather = makeMockNode('input', { formcontrolname: 'fatherHusbandName' });
    const ownerCnic = makeMockNode('input', { formcontrolname: 'cnic', cnicmaskdirective: '' });
    const ownerType = createMockNgSelect('ownerTypeId', ['Regular', 'Widow']);
    const ownerGender = createMockNgSelect('gender', ['Male', 'Female']);
    const holding1 = makeMockNode('input', { formcontrolname: 'holding1', type: 'number' });
    const holding2 = makeMockNode('input', { formcontrolname: 'holding2', type: 'number' });
    const ownerAddBtn = makeMockNode('button', { type: 'submit', class: 'btn btn-success' }, 'Add');
    const ownerTbody = makeMockNode('tbody');
    const ownerEmptyTr = makeMockNode('tr', {}, 'No owner added yet.');
    ownerTbody.appendChild(ownerEmptyTr);
    const ownerTable = makeMockNode('table');
    ownerTable.appendChild(ownerTbody);

    orgSwitch.addEventListener('change', () => {
      ownerFather.style.display = orgSwitch.checked ? 'none' : 'block';
    });

    ownerAddBtn.addEventListener('click', () => {
      ownerTbody.children = ownerTbody.children.filter((tr) => !tr.textContent.includes('No owner added yet'));
      ownerTbody.appendChild(makeMockNode('tr', {}, ownerName.value || 'Added Owner'));
    });

    showOwnerLink.addEventListener('click', () => {
      ownerForm.appendChild(ownerName);
      ownerForm.appendChild(ownerFather);
      ownerForm.appendChild(ownerCnic);
      ownerForm.appendChild(ownerType);
      ownerForm.appendChild(ownerGender);
      ownerForm.appendChild(holding1);
      ownerForm.appendChild(holding2);
      ownerForm.appendChild(ownerAddBtn);
      ownerCard.appendChild(ownerForm);
      ownerCard.appendChild(ownerTable);
    });
    body.appendChild(ownerCard);

    // Occupier Card (expanded)
    const occCard = makeMockNode('div', { class: 'card border-navy' });
    const occHdr = makeMockNode('div', { class: 'card-header' }, "Occupier's information");
    const portionPrefix = createMockNgSelect('portionPrefix', ['B', 'GF', 'F']);
    const portionId = createMockNgSelect('portionId', ['1', '2', 'GF']);
    const occupierName = makeMockNode('input', { formcontrolname: 'occupierName' });
    const occFather = makeMockNode('input', { formcontrolname: 'fatherHusbandName' });
    const occCnic = makeMockNode('input', { formcontrolname: 'cnic', cnicmaskdirective: '' });
    const coverAreaUnit = createMockNgSelect('coverAreaUnit', ['Sq.ft']);
    const coveredAreaInSqFt = makeMockNode('input', { formcontrolname: 'coveredAreaInSqFt', type: 'number' });
    const classification = createMockNgSelect('classificationOfPropertyId', ['Residential', 'Commercial']);
    const buildingType = createMockNgSelect('buildingTypeId', ['Shop', 'House']);
    const knownFor = makeMockNode('input', { formcontrolname: 'knownFor' });
    const occConstructionType = createMockNgSelect('constructionTypeId', ['RCC', 'Non-RCC']);
    const selfRented = createMockNgSelect('selfRented', ['Self', 'Rented']);
    const occPhone = makeMockNode('input', { formcontrolname: 'cellNo' });
    const occAddBtn = makeMockNode('button', { type: 'submit', class: 'btn btn-success' }, 'Add');
    const occTbody = makeMockNode('tbody');
    occTbody.appendChild(makeMockNode('tr', {}, 'No occupier added yet.'));
    const occTable = makeMockNode('table');
    occTable.appendChild(occTbody);
    const clearOccErrors = () => {
      occCard.children = occCard.children.filter((c) => !c.classList.contains('invalid-feedback'));
      [occupierName, coveredAreaInSqFt, occConstructionType].forEach((c) => c.classList.remove('ng-invalid', 'is-invalid'));
    };
    occAddBtn.addEventListener('click', () => {
      clearOccErrors();
      const ctVal = HiptPropertyRunner.readNgSelectDisplayText(occConstructionType);
      const areaNum = Number(String(coveredAreaInSqFt.value || '').trim());
      const errs: Array<[MockNode, string]> = [];
      if (!String(occupierName.value || '').trim()) errs.push([occupierName, 'Please enter Name .']);
      if (!coveredAreaInSqFt.value || !Number.isFinite(areaNum) || areaNum < 1) {
        errs.push([coveredAreaInSqFt, coveredAreaInSqFt.value ? 'Must be greater than 0.' : 'Please enter covered area.']);
      }
      if (!ctVal) errs.push([occConstructionType, 'Please select construction type.']);
      if (errs.length > 0) {
        for (const [ctrl, msg] of errs) {
          ctrl.classList.add('ng-invalid', 'is-invalid');
          const fb = makeMockNode('div', { class: 'invalid-feedback d-block' }, msg);
          fb.appendChild(makeMockNode('span', {}, msg));
          occCard.appendChild(fb);
        }
        return;
      }
      occTbody.children = occTbody.children.filter((tr) => !tr.textContent.includes('No occupier added yet'));
      occTbody.appendChild(makeMockNode('tr', {}, `${occupierName.value} | ${ctVal}`));
      // Simulate resetOccupier() clearing fields after successful Add
      occupierName.value = '';
      coveredAreaInSqFt.value = '';
      const vc = occConstructionType.querySelector('.ng-value-container')!;
      vc.children = vc.children.filter((c: any) => !c.classList.contains('ng-value'));
    });
    occCard.appendChild(occHdr);
    [
      portionPrefix,
      portionId,
      occupierName,
      occFather,
      occCnic,
      coverAreaUnit,
      coveredAreaInSqFt,
      classification,
      buildingType,
      knownFor,
      occConstructionType,
      selfRented,
      occPhone,
      occAddBtn,
      occTable,
    ].forEach((n) => occCard.appendChild(n));
    body.appendChild(occCard);

    // DC Rate Card
    const dcCard = makeMockNode('div', { class: 'card border-navy' });
    const dcHdr = makeMockNode('div', { class: 'card-header' }, 'Dc Rate Information');
    const dcTehsil = createMockNgSelect('dcRateTehsil', ['Vehari']);
    const dcTown = createMockNgSelect('dcRateTown', ['Vehari']);
    const dcCircle = createMockNgSelect('dcRateCircle', ['3-R']);
    const dcMauza = createMockNgSelect('dcRatePropertyAreaLocation', [
      DEFAULT_HIPT_STATIC_CONFIG.dcRateMauza,
    ]);
    const dcSquare = createMockNgSelect('dcRateSquareNo', ['64', '78'], { multiple: true });
    const dcKilla = createMockNgSelect('dcRateKillaNo', ['14;16;18;24-25'], { multiple: true });
    const dcKhasra = createMockNgSelect('dcRateKhasraNo', [''], { multiple: true });
    const dcTbody = makeMockNode('tbody');
    const dcTable = makeMockNode('table');
    dcTable.appendChild(dcTbody);
    const renderDcRow = (sq: string, killa = '14;16;18;24-25') => {
      const tr = makeMockNode('tr');
      tr.appendChild(makeMockNode('td', {}, sq));
      tr.appendChild(makeMockNode('td', {}, killa));
      return tr;
    };
    dcSquare.addEventListener('change', () => {
      const sqTxt = HiptPropertyRunner.readNgSelectDisplayText(dcSquare);
      dcTbody.children.length = 0;
      if (sqTxt) {
        for (const sq of sqTxt.split('|').map((s) => s.trim()).filter(Boolean)) {
          dcTbody.appendChild(renderDcRow(sq));
        }
      }
    });
    dcKilla.addEventListener('change', () => {
      const sqTxt = HiptPropertyRunner.readNgSelectDisplayText(dcSquare) || '64';
      dcTbody.children.length = 0;
      dcTbody.appendChild(renderDcRow(sqTxt, '14;16;18;24-25'));
    });
    dcCard.appendChild(dcHdr);
    [dcTehsil, dcTown, dcCircle, dcMauza, dcSquare, dcKilla, dcKhasra, dcTable].forEach((n) =>
      dcCard.appendChild(n)
    );
    body.appendChild(dcCard);

    // Global Save button (outside cards)
    const saveBtn = makeMockNode('button', { type: 'submit', class: 'btn btn-success float-end' }, 'Save');
    saveBtn.addEventListener('click', () => {
      globalSaveClicked = true;
    });
    body.appendChild(saveBtn);

    (globalThis as any).document = {
      body,
      querySelector: (sel: string) => rootDoc.querySelector(sel),
      querySelectorAll: (sel: string) => rootDoc.querySelectorAll(sel),
      getElementById: (id: string) => {
        const all = rootDoc.querySelectorAll('*');
        return all.find((el) => el.id === id) || null;
      },
      createElement: (tag: string) => makeMockNode(tag),
      createTextNode: (t: string) => makeMockNode('TEXT', {}, t),
    };
    (globalThis as any).window = {
      location: { href: 'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null' },
      getComputedStyle: (el: MockNode) => ({
        display: el.style.display || 'block',
        visibility: 'visible',
      }),
    };
  });

  afterEach(() => {
    HiptPropertyRunner.resetForTests();
    (globalThis as any).document = origDocument;
    (globalThis as any).window = origWindow;
  });

  it('fills all 5 sections cleanly with scoped Owner/Occupier, separate Cover Area unit/input, and pauses before Save', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveInBulk: false,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const records = parseRowsToHiptUnits(
      [
        [
          'Serial No',
          'Property No',
          'Total Land Area',
          'Construction Type',
          'Owner Name',
          'Owner Father/Husband',
          'Owner CNIC/NTN',
          'Owner Share',
          'Portion Prefix',
          'Portion No',
          'Occupier Name',
          'Occupier Father/Husband',
          'Occupier CNIC',
          'Cover Area',
          'Classification',
          'Type Of Building',
          'Known For',
          'Killa No',
          'Khasra No',
        ],
        [
          '101',
          '201',
          '120',
          'RCC',
          'Muhammad Ali',
          'Ghulam Muhammad',
          '3660312345671',
          '1/8',
          'GF',
          'GF',
          'Usman Traders',
          'Tariq Mahmood',
          '3660376543219',
          '450',
          'Commercial',
          'Shop',
          'Ali Store',
          '14;16;18;24-25',
          'N/A', // skipped gracefully because dcRateKhasraNo has only empty option
        ],
      ],
      (runner as any).config
    );

    // Override dcRateKhasraNo to empty so allowEmptySkip skips gracefully
    records[0].unit.dcRateKhasraNo = '';

    await runner.fillBulkUnit(records[0]);

    expect(records[0].status).toBe('filled');
    expect(globalSaveClicked).toBe(false);

    // Verify Owner section expanded & scoped fields filled separately from Occupier
    const ownerCard = HiptPropertyRunner.getSectionCard('owner')!;
    const occCard = HiptPropertyRunner.getSectionCard('occupier')!;
    expect((HiptPropertyRunner.findFormControl('ownerName', ownerCard) as any).value).toBe('Muhammad Ali');
    expect((HiptPropertyRunner.findFormControl('fatherHusbandName', ownerCard) as any).value).toBe('Ghulam Muhammad');
    expect((HiptPropertyRunner.findFormControl('cnic', ownerCard) as any).value).toBe('36603-1234567-1');
    expect((HiptPropertyRunner.findFormControl('holding1', ownerCard) as any).value).toBe('1');
    expect((HiptPropertyRunner.findFormControl('holding2', ownerCard) as any).value).toBe('8');

    expect((HiptPropertyRunner.findFormControl('occupierName', occCard) as any).value).toBe('');
    expect(occCard.querySelectorAll('table tbody tr').some((tr: any) => tr.textContent.includes('Usman Traders | RCC'))).toBe(true);
    expect(
      HiptPropertyRunner.readNgSelectDisplayText(HiptPropertyRunner.findFormControl('dcRateKillaNo')!)
    ).toBe('14;16;18;24-25');
  }, 15000);

  it('toggles Organization mode (#customSwitch1) when owner.isOrganization is true', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
    };

    await runner.addOwnerEntry(
      {
        isOrganization: true,
        name: 'Punjab Agro Corp',
        cnic: '12345671',
        ownerType: 'Regular',
      },
      false
    );

    const orgSwitch = (globalThis as any).document.getElementById('customSwitch1');
    const ownerCard = HiptPropertyRunner.getSectionCard('owner')!;
    expect(orgSwitch.checked).toBe(true);
    expect((HiptPropertyRunner.findFormControl('ownerName', ownerCard) as any).value).toBe('Punjab Agro Corp');
    expect((HiptPropertyRunner.findFormControl('cnic', ownerCard) as any).value).toBe('12345671');
  });

  it('waits dropdownReadyDelayMs and re-queries live option nodes when an Angular dropdown refreshes after opening', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 10,
      dropdownReadyDelayMs: 60,
      gapMs: 5,
    };

    const constEl = HiptPropertyRunner.findFormControl('constructionTypeId') as any;
    const container = constEl.querySelector('.ng-select-container');
    // Pre-populate stale options that include 'Non-RCC', then replace DOM nodes 25ms after opening
    const staleOpt = makeMockNode('div', { class: 'ng-option' }, 'Non-RCC');
    const panel = constEl.querySelector('.ng-dropdown-panel');
    panel.children.length = 0;
    panel.appendChild(staleOpt);

    let staleClicked = false;
    staleOpt.addEventListener('click', () => {
      staleClicked = true;
    });

    container.addEventListener('click', () => {
      setTimeout(() => {
        constEl.__setOptions(['RCC', 'Non-RCC']);
      }, 25);
    });

    const result = await runner.selectNgSelect(constEl, 'Non-RCC', {
      label: 'Construction Type',
      readyDelayMs: 60,
      settleMs: 10,
    });

    expect(staleClicked).toBe(false);
    expect(result.selectedText).toBe('Non-RCC');
    expect(HiptPropertyRunner.readNgSelectDisplayText(constEl)).toBe('Non-RCC');
  });

  it('detects a late dropdown regression in post-fill mathematical cross-check and auto-repairs it before completion', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveInBulk: false,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const propTypeEl = HiptPropertyRunner.findFormControl('propertyTypeId')!;
    const dcKilla = HiptPropertyRunner.findFormControl('dcRateKillaNo')!;
    let corruptedOnce = false;
    dcKilla.addEventListener('change', () => {
      if (corruptedOnce) return;
      corruptedOnce = true;
      // Simulate another control's refresh wiping propertyTypeId back to empty
      const vc = propTypeEl.querySelector('.ng-value-container')!;
      vc.children = vc.children.filter((c: any) => !c.classList.contains('ng-value'));
    });

    const records = parseRowsToHiptUnits(
      [
        ['Serial No', 'Property No', 'Total Land Area', 'Construction Type', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For', 'Killa No'],
        ['101', '201', '120', 'RCC', 'Muhammad Ali', 'Usman Traders', '450', 'Ali Store', '14;16;18;24-25'],
      ],
      (runner as any).config
    );
    records[0].unit.dcRateKhasraNo = '';

    await runner.fillBulkUnit(records[0]);

    expect(corruptedOnce).toBe(true);
    expect(records[0].status).toBe('filled');
    expect(HiptPropertyRunner.readNgSelectDisplayText(propTypeEl)).toBe('Regular');
    expect(runner.verifyFilledUnit(records[0].unit).passed).toBe(true);
  }, 15000);

  it('hard-blocks Auto-Save and marks error when a field stays mismatched after repair', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveInBulk: true,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const propTypeEl = HiptPropertyRunner.findFormControl('propertyTypeId')!;
    // Simulate a stuck dropdown that clears every time 'Regular' is picked
    propTypeEl.addEventListener('change', () => {
      if (HiptPropertyRunner.readNgSelectDisplayText(propTypeEl) === 'Regular') {
        const vc = propTypeEl.querySelector('.ng-value-container')!;
        vc.children = vc.children.filter((c: any) => !c.classList.contains('ng-value'));
      }
    });

    const records = parseRowsToHiptUnits(
      [
        ['Serial No', 'Property No', 'Total Land Area', 'Construction Type', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For', 'Killa No'],
        ['101', '201', '120', 'RCC', 'Muhammad Ali', 'Usman Traders', '450', 'Ali Store', '14;16;18;24-25'],
      ],
      (runner as any).config
    );
    records[0].unit.dcRateKhasraNo = '';

    await runner.fillBulkUnit(records[0]);

    expect(globalSaveClicked).toBe(false);
    expect(records[0].status).toBe('error');
    expect(records[0].error).toContain('Property Type');
    expect(records[0].error).toContain('expected "Regular"');
  }, 15000);

  it('persists completed PINs permanently across restarts and blocks accidental double-feed', async () => {
    const origLocalStorage = (globalThis as any).localStorage;
    const origChrome = (globalThis as any).chrome;

    const lsMap = new Map<string, string>();
    const chromeMap = new Map<string, any>();

    (globalThis as any).localStorage = {
      getItem: (k: string) => (lsMap.has(k) ? lsMap.get(k)! : null),
      setItem: (k: string, v: string) => lsMap.set(k, String(v)),
      removeItem: (k: string) => lsMap.delete(k),
    };
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: (keys: string[], cb: (res: Record<string, any>) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (chromeMap.has(k)) out[k] = JSON.parse(JSON.stringify(chromeMap.get(k)));
            }
            cb(out);
          },
          set: (items: Record<string, any>, cb?: () => void) => {
            for (const [k, v] of Object.entries(items)) {
              chromeMap.set(k, JSON.parse(JSON.stringify(v)));
            }
            cb?.();
          },
        },
      },
    };

    try {
      HiptPropertyRunner.resetForTests();
      const runner1 = HiptPropertyRunner.getInstance();
      const csv = [
        'PIN,Status,Serial No,Property No,Owner Name,Owner Share,Owner CNIC,Cover Area,Known For',
        'V-8-1,Pending,1,1,Ali,1/1,3660311111111,200,Ali Shop',
        'V-9-1,Pending,1,1,Bilal,1/1,3660322222222,300,Bilal Shop',
      ].join('\n');
      const makeCsvFile = (text: string) => ({
        name: 'batch.csv',
        arrayBuffer: async () => new TextEncoder().encode(text).buffer,
      });

      await (runner1 as any).handleWorkbookUpload(makeCsvFile(csv));
      expect((runner1 as any).bulkState.records).toHaveLength(2);
      expect((runner1 as any).bulkState.activeIndex).toBe(0);

      // Simulate marking V-8-1 Done
      (runner1 as any).handleMarkSavedAndNext();
      expect((runner1 as any).bulkState.records[0].status).toBe('saved');
      expect((runner1 as any).bulkState.activeIndex).toBe(1);
      expect(chromeMap.get('autobrow_hipt_completed_ledger_v1')?.['v-8-1']).toBeTruthy();

      // Simulate browser close: clear page localStorage & reset singleton, keeping only chrome.storage.local
      lsMap.clear();
      HiptPropertyRunner.resetForTests();

      const runner2 = HiptPropertyRunner.getInstance();
      await runner2.hydrateFromExtensionStorage();

      // Re-uploading the original "Pending" CSV must still remember V-8-1 is Done and skip to V-9-1
      await (runner2 as any).handleWorkbookUpload(makeCsvFile(csv));
      const records2 = (runner2 as any).bulkState.records;
      expect(records2[0].unitKey).toBe('V-8-1');
      expect(records2[0].status).toBe('saved');
      expect(records2[1].unitKey).toBe('V-9-1');
      expect(records2[1].status).toBe('pending');
      expect((runner2 as any).bulkState.activeIndex).toBe(1);

      // Double-feed guard when user selects V-8-1 again and declines confirmation
      const confirmMock = vi.fn(() => false);
      (globalThis as any).window.confirm = confirmMock;
      (runner2 as any).bulkState.activeIndex = 0;
      const fillSpy = vi.spyOn(runner2, 'fillBulkUnit');
      await (runner2 as any).startBulkFillCurrent();
      expect(confirmMock).toHaveBeenCalledOnce();
      expect(fillSpy).not.toHaveBeenCalled();
    } finally {
      HiptPropertyRunner.resetForTests();
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).chrome = origChrome;
    }
  });

  it('recognizes HIPT propertySearch URLs and coerces 0 Cover Area / Total Land Area to 1', async () => {
    expect(isHiptPropertySearchUrl('http://116.0.52.43:90/PunjabHighway/main/property/propertySearch')).toBe(true);
    expect(isHiptPropertySearchUrl('http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null')).toBe(false);
    expect(isHiptPropertySearchUrl('https://example.com/main/property/propertySearch')).toBe(false);

    expect(normalizePositiveAreaValue('0')).toEqual({ value: '1', coercedFromZero: true });
    expect(normalizePositiveAreaValue('0.0')).toEqual({ value: '1', coercedFromZero: true });
    expect(normalizePositiveAreaValue('450')).toEqual({ value: '450', coercedFromZero: false });
    expect(normalizePositiveAreaValue('')).toEqual({ value: '', coercedFromZero: false });

    const records = parseRowsToHiptUnits([
      ['PIN', 'Serial No', 'Property No', 'Total Land Area', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For'],
      ['V-8-1', '1', '1', '0', 'Ali', 'Ali | Bilal', '0 | 450', 'Shop 1 | Shop 2'],
    ]);
    expect(records[0].unit.totalLandArea).toBe('1');
    expect(records[0].unit.occupiers[0].coverArea).toBe('1');
    expect(records[0].unit.occupiers[1].coverArea).toBe('450');

    // Runtime normalization when an un-normalized unit object has coverArea: "0"
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
    };
    const runtimeUnit = records[0].unit;
    runtimeUnit.occupiers[0].coverArea = '0';
    await runner.addOccupierEntry(runtimeUnit.occupiers[0], true, undefined, 'RCC');

    const occCard = HiptPropertyRunner.getSectionCard('occupier')!;
    expect(occCard.querySelectorAll('table tbody tr').some((tr: any) => tr.textContent.includes('Ali | RCC'))).toBe(true);
    expect(
      HiptPropertyRunner.valuesMatchMathematically(
        normalizePositiveAreaValue(runtimeUnit.occupiers[0].coverArea || '').value,
        '1',
        'number'
      )
    ).toBe(true);
  });

  it('fills per-occupier Construction Type inside Occupier card including pipe-separated RCC | Non-RCC', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const records = parseRowsToHiptUnits([
      ['Serial No', 'Property No', 'Total Land Area', 'Construction Type', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For', 'Killa No'],
      ['301', '401', '500', 'RCC | Non-RCC', 'Ali | Bilal', 'Shop Occupier | House Occupier', '250 | 300', 'Shop | House', '14;16;18;24-25'],
    ], (runner as any).config);
    records[0].unit.dcRateKhasraNo = '';

    expect(records[0].unit.occupiers).toHaveLength(2);
    expect(records[0].unit.occupiers[0].constructionType).toBe('RCC');
    expect(records[0].unit.occupiers[1].constructionType).toBe('Non-RCC');

    const occCard = HiptPropertyRunner.getSectionCard('occupier')!;
    const occTbody = occCard.querySelector('tbody')!;
    const addedRows: string[] = [];
    const origAppend = occTbody.appendChild.bind(occTbody);
    occTbody.appendChild = (ch: MockNode) => {
      if (!ch.textContent.includes('No occupier added yet')) addedRows.push(ch.textContent);
      return origAppend(ch);
    };

    await runner.fillBulkUnit(records[0]);
    expect(records[0].status).toBe('filled');
    expect(addedRows).toEqual(['Shop Occupier | RCC', 'House Occupier | Non-RCC']);
  }, 15000);

  it('detects failed Occupier Add validation, auto-heals 0 Cover Area & missing Construction Type, and retries', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
    };

    const occCard = HiptPropertyRunner.getSectionCard('occupier')!;
    const areaEl = HiptPropertyRunner.findFormControl('coveredAreaInSqFt', occCard) as MockNode;
    const occAddBtn = occCard.querySelectorAll('button').find((b) => /\badd\b/i.test(b.textContent))!;

    // Force Cover Area to 0 right before the first Add click so Angular validation rejects Attempt 1
    let saboteurRan = false;
    const origListeners = occAddBtn.listeners['click'] || [];
    occAddBtn.listeners['click'] = [
      () => {
        if (!saboteurRan) {
          saboteurRan = true;
          areaEl.value = '0';
        }
      },
      ...origListeners,
    ];

    await runner.addOccupierEntry(
      {
        portionPrefix: 'GF',
        portionNo: 'GF',
        name: 'Repair Test Occupier',
        cnic: '3660312345671',
        coverAreaUnit: 'Sq.ft',
        coverArea: '0',
        classification: 'Commercial',
        buildingType: 'Shop',
        knownFor: 'Test Shop',
        constructionType: 'Non-RCC',
        occupancyStatus: 'Self',
      },
      true
    );

    expect(saboteurRan).toBe(true);
    expect(occCard.querySelectorAll('table tbody tr').some((tr) => tr.textContent.includes('Repair Test Occupier | Non-RCC'))).toBe(true);
  }, 10000);

  it('halts with exact Angular validation or business-rule toast errors when Add cannot succeed', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
    };

    // Case A: Mandatory Construction Type omitted -> reports exact .invalid-feedback error
    await expect(
      runner.addOccupierEntry(
        {
          portionPrefix: 'GF',
          portionNo: 'GF',
          name: 'Incomplete Occupier',
          cnic: '3660312345671',
          coverAreaUnit: 'Sq.ft',
          coverArea: '100',
          classification: 'Commercial',
          buildingType: 'Shop',
          knownFor: 'Test',
          constructionType: '',
          occupancyStatus: 'Self',
        },
        true
      )
    ).rejects.toThrow(/Please select construction type\./i);

    // Case B: Owner Add triggers ngx-toastr duplicate CNIC warning -> throws immediately with toast message
    const doc = (globalThis as any).document;
    const toastContainer = makeMockNode('div', { id: 'toast-container' });
    doc.body.appendChild(toastContainer);

    const ownerCard = HiptPropertyRunner.getSectionCard('owner')!;
    await runner.ensurePanelExpanded('owner');
    const ownerAddBtn = ownerCard.querySelectorAll('button').find((b) => /\badd\b/i.test(b.textContent))!;
    ownerAddBtn.listeners['click'] = [
      () => {
        toastContainer.appendChild(makeMockNode('div', { class: 'toast toast-warning' }, 'The CNIC must not be the same.'));
      },
    ];

    await expect(
      runner.addOwnerEntry(
        {
          name: 'Second Owner',
          cnic: '3666666666666',
          ownerType: 'Regular',
          gender: 'Male',
          share: '1/1',
        },
        true
      )
    ).rejects.toThrow(/The CNIC must not be the same\./i);
  }, 15000);

  it('runs autonomous 2-unit batch from propertySearch -> + Add New Property -> verified Save -> next unit', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      interUnitDelayMs: 10,
      waitTimeoutMs: 2500,
      clickAddOwner: true,
      clickAddOccupier: true,
      autoSaveInBulk: true,
      autonomousBulkMode: true,
    };

    const doc = (globalThis as any).document;
    const win = (globalThis as any).window;
    const body = doc.body as MockNode;
    const savedAddEditChildren = [...body.children];

    // Mount toast container
    const toastContainer = makeMockNode('div', { id: 'toast-container' });
    // Build Save button listener & propertySearch view
    const saveBtn = body.querySelectorAll('button[type="submit"], button.btn-success').find((b: MockNode) =>
      b.textContent.trim() === 'Save'
    )!;
    const savedSerials: string[] = [];

    const switchToSearchPage = () => {
      win.location.href = 'http://116.0.52.43:90/PunjabHighway/main/property/propertySearch';
      body.children.length = 0;
      const rightBar = makeMockNode('div', { class: 'page-title-right' });
      const filterLink = makeMockNode('a', { class: 'd-sm-flex text-navy px-1' }, 'Show Search Options');
      const addPropLink = makeMockNode('a', { class: 'd-sm-flex text-navy px-1' }, ' Add New Property ');
      addPropLink.addEventListener('click', () => {
        setTimeout(() => switchToAddEditPage(), 10);
      });
      rightBar.appendChild(filterLink);
      rightBar.appendChild(addPropLink);
      body.appendChild(rightBar);
      body.appendChild(toastContainer);
    };

    const resetAddEditForm = () => {
      (['serialNo', 'propertyNo', 'totalLandArea', 'propertyAddress'] as const).forEach((name) => {
        const el = HiptPropertyRunner.findFormControl(name) as any;
        if (el) el.value = '';
      });
      const ownerCard = HiptPropertyRunner.getSectionCard('owner');
      const ownerTbody = ownerCard?.querySelector('tbody');
      if (ownerTbody) {
        ownerTbody.children.length = 0;
        ownerTbody.appendChild(makeMockNode('tr', {}, 'No owner added yet.'));
      }

      const occCard = HiptPropertyRunner.getSectionCard('occupier');
      const occTbody = occCard?.querySelector('tbody');
      if (occTbody) {
        occTbody.children.length = 0;
        occTbody.appendChild(makeMockNode('tr', {}, 'No occupier added yet.'));
      }
    };

    const switchToAddEditPage = () => {
      win.location.href = 'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null';
      body.children.length = 0;
      savedAddEditChildren.forEach((c) => body.appendChild(c));
      if (!body.children.includes(toastContainer)) body.appendChild(toastContainer);
      resetAddEditForm();
    };

    let saveCallCount = 0;
    saveBtn.addEventListener('click', () => {
      saveCallCount++;
      const sVal = (HiptPropertyRunner.findFormControl('serialNo') as any).value;
      savedSerials.push(sVal);
      setTimeout(() => {
        const toast = makeMockNode('div', { class: 'toast toast-success' }, 'Property added successfully');
        toastContainer.appendChild(toast);
        if (saveCallCount === 1) {
          resetAddEditForm();
        } else {
          switchToSearchPage();
        }
      }, 15);
    });

    // Start on propertySearch page
    switchToSearchPage();

    const csv = [
      'PIN,Status,Serial No,Property No,Total Land Area,Construction Type,Owner Name,Owner Share,Owner CNIC/NTN,Occupier Name,Cover Area,Known For,Killa No',
      'V-8-1,Pending,101,201,120,RCC,Muhammad Ali,1/1,3660312345671,Muhammad Ali,0,Shop 1,14;16;18;24-25',
      'V-8-2,Pending,102,202,240,RCC,Sumreen Kamran,1/1,3660368343146,Sumreen Kamran,8364,College 2,14;16;18;24-25',
    ].join('\n');
    await (runner as any).handleWorkbookUpload({
      name: 'two_units.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer,
    });
    (runner as any).bulkState.records.forEach((r: any) => {
      r.unit.dcRateKhasraNo = '';
    });

    await runner.startAutonomousBulkRun();

    expect(saveCallCount).toBe(2);
    expect(savedSerials).toEqual(['101', '102']);
    expect((runner as any).bulkState.records[0].status).toBe('saved');
    expect((runner as any).bulkState.records[1].status).toBe('saved');
    expect((runner as any).completedLedger['v-8-1']).toBeTruthy();
    expect((runner as any).completedLedger['v-8-2']).toBeTruthy();
    expect((runner as any).autonomousActive).toBe(false);
    expect((runner as any).phase).toBe('done');
  }, 20000);

  it('marks duplicate PIN unit as error, reloads/continues, and saves next pending unit', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      interUnitDelayMs: 10,
      waitTimeoutMs: 2000,
      clickAddOwner: true,
      clickAddOccupier: true,
      autoSaveInBulk: true,
      autonomousBulkMode: true,
    };

    const doc = (globalThis as any).document;
    const body = doc.body as MockNode;
    const toastContainer = makeMockNode('div', { id: 'toast-container' });
    body.appendChild(toastContainer);

    const saveBtn = body.querySelectorAll('button[type="submit"], button.btn-success').find((b: MockNode) =>
      b.textContent.trim() === 'Save'
    )!;
    let saveCalls = 0;
    const savedSerials: string[] = [];
    saveBtn.addEventListener('click', () => {
      saveCalls++;
      const ser = (HiptPropertyRunner.findFormControl('serialNo') as any).value;
      setTimeout(() => {
        if (ser === '101') {
          toastContainer.appendChild(makeMockNode('div', { class: 'toast toast-warning' }, 'Pin Already Exist'));
        } else {
          savedSerials.push(ser);
          toastContainer.appendChild(makeMockNode('div', { class: 'toast toast-success' }, 'Property added successfully'));
        }
      }, 10);
    });

    const csv = [
      'PIN,Status,Serial No,Property No,Total Land Area,Construction Type,Owner Name,Owner Share,Owner CNIC/NTN,Occupier Name,Cover Area,Known For,Killa No',
      'V-8-1,Pending,101,201,120,RCC,Muhammad Ali,1/1,3660312345671,Muhammad Ali,450,Shop 1,14;16;18;24-25',
      'V-8-2,Pending,102,202,240,RCC,Sumreen Kamran,1/1,3660368343146,Sumreen Kamran,8364,College 2,14;16;18;24-25',
    ].join('\n');
    await (runner as any).handleWorkbookUpload({
      name: 'dup_pin.csv',
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer,
    });
    (runner as any).bulkState.records.forEach((r: any) => {
      r.unit.dcRateKhasraNo = '';
    });

    const reloadSpy = vi.spyOn(runner as any, 'reloadFreshForNextUnit').mockImplementation(() => {});
    await runner.startAutonomousBulkRun();

    expect(saveCalls).toBe(2);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(savedSerials).toEqual(['102']);
    expect((runner as any).bulkState.records[0].status).toBe('error');
    expect((runner as any).bulkState.records[0].error).toContain('PIN Already Exists');
    expect((runner as any).bulkState.records[1].status).toBe('saved');
    expect((runner as any).completedLedger['v-8-1']).toBeUndefined();
    expect((runner as any).completedLedger['v-8-2']).toBeTruthy();
    expect((runner as any).autonomousActive).toBe(false);
    expect((runner as any).phase).toBe('done');
  }, 20000);

  it('fails verification when "No occupier added yet." or "No owner added yet." placeholder remains in table', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const records = parseRowsToHiptUnits([
      ['Serial No', 'Property No', 'Total Land Area', 'Construction Type', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For', 'Killa No'],
      ['101', '201', '120', 'RCC', 'Muhammad Ali', 'Usman Traders', '450', 'Ali Store', '14;16;18;24-25'],
    ]);
    records[0].unit.dcRateKhasraNo = '';

    // Expand Owner panel (collapsed by default) so its empty "No owner added yet." table is present
    await runner.ensurePanelExpanded('owner');

    const occCard = HiptPropertyRunner.getSectionCard('occupier')!;
    const occTbody = occCard.querySelector('tbody')!;
    const badTr = makeMockNode('tr');
    badTr.appendChild(makeMockNode('td', {}, 'No occupier added yet.'));
    occTbody.children.length = 0;
    occTbody.appendChild(badTr);

    const audit = runner.verifyFilledUnit(records[0].unit, { checkTables: true });
    expect(audit.passed).toBe(false);
    expect(audit.mismatches.some((m) => m.field === 'Owner Table Placeholder')).toBe(true);
    expect(audit.mismatches.some((m) => m.field === 'Occupier Table Placeholder')).toBe(true);
  });

  it('detects extra foreign squares in DC Rate table, clears Square No, re-selects, and leaves single square row', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 10,
      dropdownReadyDelayMs: 40,
      gapMs: 10,
      waitTimeoutMs: 2000,
    };

    const dcCard = HiptPropertyRunner.getSectionCard('dcRate')!;
    const dcSquare = HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard)!;
    const dcTbody = dcCard.querySelector('tbody')!;

    let pollutedOnce = false;
    dcSquare.addEventListener('change', () => {
      const sqTxt = HiptPropertyRunner.readNgSelectDisplayText(dcSquare);
      if (!pollutedOnce && sqTxt === '64') {
        pollutedOnce = true;
        // Simulate slow Mauza getDcRateValueForProperty overwriting table with all squares (2, 64, 78)
        setTimeout(() => {
          dcTbody.children.length = 0;
          for (const sq of ['2', '64', '78']) {
            const tr = makeMockNode('tr');
            tr.appendChild(makeMockNode('td', {}, sq));
            tr.appendChild(makeMockNode('td', {}, 'Rate'));
            dcTbody.appendChild(tr);
          }
        }, 15);
      }
    });

    await (runner as any).fillDcRateSection(
      {
        dcRateTehsil: 'Vehari',
        dcRateTown: 'Vehari',
        dcRateCircle: '3-R',
        dcRateMauza: DEFAULT_HIPT_STATIC_CONFIG.dcRateMauza,
        dcRateSquareNo: '64',
        dcRateKillaNo: '',
        dcRateKhasraNo: '',
      },
      undefined
    );

    expect(pollutedOnce).toBe(true);
    const info = (runner as any).inspectDcRateTableSquares(dcCard, '64');
    expect(info.ok).toBe(true);
    expect(info.squares).toEqual(['64']);
    expect(info.rowCount).toBe(1);
  }, 15000);

  it('contains zero innerHTML / outerHTML / insertAdjacentHTML assignments in HIPT modules', () => {
    const runnerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/automation-modules/hipt-property-runner.ts'),
      'utf8'
    );
    const schemaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/automation-modules/hipt-schema.ts'),
      'utf8'
    );
    for (const src of [runnerSrc, schemaSrc]) {
      expect(src).not.toMatch(/\.innerHTML\s*=/);
      expect(src).not.toMatch(/\.outerHTML\s*=/);
      expect(src).not.toMatch(/insertAdjacentHTML\s*\(/);
    }
  });

  it('defaults singleAutoRun to false and migrates legacy singleAutoRun=true configs on v1.6.6 load', () => {
    expect(DEFAULT_HIPT_STATIC_CONFIG.singleAutoRun).toBe(false);

    const origLs = (globalThis as any).localStorage;
    const store = new Map<string, string>();
    store.set('autobrow_hipt_config_v1', JSON.stringify({ singleAutoRun: true, delayMs: 250 }));
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    try {
      HiptPropertyRunner.resetForTests();
      const runner = HiptPropertyRunner.getInstance();
      expect((runner as any).config.singleAutoRun).toBe(false);
      expect(store.get('autobrow_hipt_migration_v166_done')).toBe('1');
      const persistedCfg = JSON.parse(store.get('autobrow_hipt_config_v1') || '{}');
      expect(persistedCfg.singleAutoRun).toBe(false);
    } finally {
      (globalThis as any).localStorage = origLs;
    }
  });

  it('parses only Pending/Todo/New/blank as pending and strictly skips Done, Filled, Error, Skipped, and ledger-completed rows', async () => {
    expect(parseUnitStatus('')).toBe('pending');
    expect(parseUnitStatus('Pending')).toBe('pending');
    expect(parseUnitStatus('Todo')).toBe('pending');
    expect(parseUnitStatus('New')).toBe('pending');
    expect(parseUnitStatus('Done')).toBe('saved');
    expect(parseUnitStatus('Filled')).toBe('filled');
    expect(parseUnitStatus('Error')).toBe('error');
    expect(parseUnitStatus('Failed')).toBe('error');
    expect(parseUnitStatus('Skipped')).toBe('skipped');
    expect(parseUnitStatus('Hold')).toBe('skipped');
    expect(formatStatusForSheet('skipped')).toBe('Skipped');

    const origSess = (globalThis as any).sessionStorage;
    const sessMap = new Map<string, string>();
    (globalThis as any).sessionStorage = {
      getItem: (k: string) => sessMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        sessMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        sessMap.delete(k);
      },
    };

    try {
      const runner = HiptPropertyRunner.getInstance();
      (runner as any).config = {
        ...DEFAULT_HIPT_STATIC_CONFIG,
        settleMs: 5,
        dropdownReadyDelayMs: 5,
        gapMs: 5,
        interUnitDelayMs: 10,
        waitTimeoutMs: 2500,
        clickAddOwner: true,
        clickAddOccupier: true,
        autoSaveInBulk: true,
        autonomousBulkMode: true,
      };
      (runner as any).completedLedger = {
        'v-8-4': {
          unitKey: 'V-8-4',
          propertyNo: '104',
          serialNo: '104',
          savedAt: Date.now(),
        },
      };

      const doc = (globalThis as any).document;
      const body = doc.body as MockNode;
      const toastContainer = makeMockNode('div', { id: 'toast-container' });
      body.appendChild(toastContainer);

      const saveBtn = body.querySelectorAll('button[type="submit"], button.btn-success').find((b: MockNode) =>
        b.textContent.trim() === 'Save'
      )!;
      const savedSerials: string[] = [];
      saveBtn.addEventListener('click', () => {
        savedSerials.push((HiptPropertyRunner.findFormControl('serialNo') as any).value);
        setTimeout(() => {
          toastContainer.appendChild(makeMockNode('div', { class: 'toast toast-success' }, 'Property added successfully'));
        }, 10);
      });

      const csv = [
        'PIN,Status,Serial No,Property No,Total Land Area,Construction Type,Owner Name,Owner Share,Owner CNIC/NTN,Occupier Name,Cover Area,Known For,Killa No',
        'V-8-1,Done,101,101,120,RCC,Ali,1/1,3660312345671,Ali,450,Shop 1,14;16;18;24-25',
        'V-8-2,Error,102,102,120,RCC,Bilal,1/1,3660312345672,Bilal,450,Shop 2,14;16;18;24-25',
        'V-8-3,Skipped,103,103,120,RCC,Zaid,1/1,3660312345673,Zaid,450,Shop 3,14;16;18;24-25',
        'V-8-4,Pending,104,104,120,RCC,Usman,1/1,3660312345674,Usman,450,Shop 4,14;16;18;24-25',
        'V-8-5,Filled,105,105,120,RCC,Hassan,1/1,3660312345675,Hassan,450,Shop 5,14;16;18;24-25',
        'V-8-6,Pending,106,106,120,RCC,Sumreen Kamran,1/1,3660368343146,Sumreen Kamran,8364,College 6,14;16;18;24-25',
      ].join('\n');

      await (runner as any).handleWorkbookUpload({
        name: 'pending_only.csv',
        arrayBuffer: async () => new TextEncoder().encode(csv).buffer,
      });
      (runner as any).bulkState.records.forEach((r: any) => {
        r.unit.dcRateKhasraNo = '';
      });

      // Strictly Pending index must skip Done (0), Error (1), Skipped (2), Ledger-Done (3), Filled (4) -> index 5 (V-8-6)
      expect((runner as any).findNextPendingIndex()).toBe(5);
      expect(sessMap.get('autobrow_hipt_autonomous_active_v1')).toBeUndefined();

      await runner.startAutonomousBulkRun();

      // Only V-8-6 (serial 106) ran and saved; non-pending rows untouched; session flag cleared when batch finished
      expect(savedSerials).toEqual(['106']);
      expect((runner as any).bulkState.records[1].status).toBe('error');
      expect((runner as any).bulkState.records[2].status).toBe('skipped');
      expect((runner as any).bulkState.records[3].status).toBe('saved');
      expect((runner as any).bulkState.records[4].status).toBe('filled');
      expect((runner as any).bulkState.records[5].status).toBe('saved');
      expect(sessMap.get('autobrow_hipt_autonomous_active_v1')).toBeUndefined();

      // Simulate active same-session bulk transition across URL navigation vs closed browser (cleared sessionStorage)
      (runner as any).mode = 'bulk';
      (runner as any).host = makeMockNode('div');
      (runner as any).bulkState.records[5].status = 'pending';
      delete (runner as any).completedLedger['v-8-6'];
      (runner as any).setAutonomousActive(true);
      expect(sessMap.get('autobrow_hipt_autonomous_active_v1')).toBe('1');
      const schedSpy = vi.spyOn(runner as any, 'scheduleAutonomousResume').mockImplementation(() => {});
      (runner as any).mountInternal(false);
      expect(schedSpy).toHaveBeenCalledTimes(1);

      // Simulate browser reopen (sessionStorage wiped) -> mount(false) must NOT resume automatically
      schedSpy.mockClear();
      sessMap.clear();
      HiptPropertyRunner.resetForTests();
      const reopenedRunner = HiptPropertyRunner.getInstance();
      (reopenedRunner as any).host = makeMockNode('div');
      (reopenedRunner as any).mode = 'bulk';
      const reopenedSchedSpy = vi.spyOn(reopenedRunner as any, 'scheduleAutonomousResume').mockImplementation(() => {});
      const autoSingleSpy = vi.spyOn(reopenedRunner as any, 'maybeTriggerAutoSingleFill').mockImplementation(async () => {});
      (reopenedRunner as any).mountInternal(false);
      expect(reopenedSchedSpy).not.toHaveBeenCalled();
      expect(autoSingleSpy).not.toHaveBeenCalled();
    } finally {
      (globalThis as any).sessionStorage = origSess;
    }
  }, 20000);

  it('keeps blank Square No for Off-Road Mauzas and only inherits default Square No when column is absent and Mauza matches default', () => {
    const offRoadMauza = 'Chak No.24/WB (24 Adda CVT Area) For all Khasra Numbers - Off Road';

    // 1. Explicit empty Square No column -> stays '' (never overwritten by default '64')
    const tableWithSquareCol = [
      ['PIN', 'Serial No', 'Property No', 'DC Mauza', 'Square No', 'Killa No', 'Khasra No'],
      ['V-9-30', '45', '45', offRoadMauza, '', '', ''],
      ['V-10-2', '147', '2', 'Chak No.34/WB (Pipli Adda CVT Area) - Off Road', '16', '', ''],
    ];
    const parsedWithCol = parseRowsToHiptUnits(tableWithSquareCol, DEFAULT_HIPT_STATIC_CONFIG);
    expect(parsedWithCol[0].unit.dcRateSquareNo).toBe('');
    expect(parsedWithCol[1].unit.dcRateSquareNo).toBe('16');

    // 2. No Square No column + different Mauza -> ''
    const tableDiffMauzaNoCol = [
      ['PIN', 'Serial No', 'Property No', 'DC Mauza'],
      ['V-9-31', '46', '46', offRoadMauza],
    ];
    expect(parseRowsToHiptUnits(tableDiffMauzaNoCol, DEFAULT_HIPT_STATIC_CONFIG)[0].unit.dcRateSquareNo).toBe('');

    // 3. Default catalog Square No is '' (no mock '64' bleed); custom explicit default inherits only when col absent + same Mauza
    expect(DEFAULT_HIPT_STATIC_CONFIG.dcRateSquareNo).toBe('');
    const tableSameMauzaNoCol = [
      ['PIN', 'Serial No', 'Property No'],
      ['V-9-18', '18', '18'],
    ];
    expect(parseRowsToHiptUnits(tableSameMauzaNoCol, DEFAULT_HIPT_STATIC_CONFIG)[0].unit.dcRateSquareNo).toBe('');
    expect(
      parseRowsToHiptUnits(tableSameMauzaNoCol, { ...DEFAULT_HIPT_STATIC_CONFIG, dcRateSquareNo: '64' })[0].unit.dcRateSquareNo
    ).toBe('64');
  });

  it('selects live-style blank Square No option on Off-Road Mauzas, heals stale cached "64", and still rejects mismatched non-empty options', async () => {
    const offRoadMauza = 'Chak No.24/WB (24 Adda CVT Area) For all Khasra Numbers - Off Road';
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1200,
    };

    const dcCard = HiptPropertyRunner.getSectionCard('dcRate')!;
    const dcMauzaEl = HiptPropertyRunner.findFormControl('dcRatePropertyAreaLocation', dcCard)!;
    const dcSqEl = HiptPropertyRunner.findFormControl('dcRateSquareNo', dcCard)!;
    const dcTbody = dcCard.querySelector('tbody')!;

    // Configure Mauza dropdown with Off-Road option and live-style single blank option [''] in Square No
    (dcMauzaEl as any).__setOptions([DEFAULT_HIPT_STATIC_CONFIG.dcRateMauza, offRoadMauza]);
    (dcSqEl as any).__setOptions(['']);
    const renderOffRoadRow = () => {
      dcTbody.children.length = 0;
      const tr = makeMockNode('tr');
      tr.appendChild(makeMockNode('td', {}, 'N/A'));
      tr.appendChild(makeMockNode('td', {}, 'Residential'));
      dcTbody.appendChild(tr);
    };
    dcMauzaEl.addEventListener('change', () => {
      dcTbody.children.length = 0;
      setTimeout(renderOffRoadRow, 20);
    });
    // Mirror live web app: selecting the blank Square No option sends &squareNo= and keeps the N/A rate row
    dcSqEl.addEventListener('change', () => {
      if (
        HiptPropertyRunner.readNgSelectDisplayText(dcMauzaEl) === offRoadMauza &&
        !HiptPropertyRunner.readNgSelectDisplayText(dcSqEl)
      ) {
        renderOffRoadRow();
      }
    });

    const baseUnit = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      serialNo: '45',
      propertyNo: '45',
      totalLandArea: '195',
      propertyAddress: 'Chak 24/WB',
      owners: [{ name: 'M. Munwar', cnic: '3666666666666', ownerType: 'Regular', gender: 'Male', share: '1/1' }],
      occupiers: [
        {
          portionPrefix: 'GF',
          portionNo: 'GF',
          name: 'M. Munwar',
          cnic: '3666666666666',
          coverAreaUnit: 'Sq.ft',
          coverArea: '810',
          classification: 'Residential',
          buildingType: 'House',
          knownFor: 'Residence',
          constructionType: 'RCC',
          occupancyStatus: 'Self',
        },
      ],
      dcRateMauza: offRoadMauza,
      dcRateSquareNo: '',
      dcRateKillaNo: '',
      dcRateKhasraNo: '',
    };

    const makeRecord = (unit: typeof baseUnit, id: string) => ({
      id,
      unitKey: id,
      rowNumbers: [2],
      unit,
      status: 'pending' as const,
    });

    // Case A: dcRateSquareNo is '' -> selects blank option (adds .ng-value chip), waits for N/A rate row, passes verification
    const statusEmpty = await runner.fillBulkUnit(makeRecord(baseUnit, 'V-9-30'), undefined, { forceAutoSave: false });
    expect(statusEmpty).toBe('filled');
    expect(dcSqEl.querySelectorAll('.ng-value').length).toBe(1);
    expect((runner as any).inspectDcRateTableSquares(dcCard, '').rowCount).toBe(1);
    const auditEmpty = (runner as any).verifyFilledUnit(baseUnit);
    expect(auditEmpty.passed).toBe(true);

    // Case B: dcRateSquareNo is '64' (legacy stale value) with only blank option [''] -> selects blank instead of throwing
    const unitWithDefaultSq = { ...baseUnit, dcRateSquareNo: '64' };
    const statusSkipped = await runner.fillBulkUnit(makeRecord(unitWithDefaultSq, 'V-9-31'), undefined, { forceAutoSave: false });
    expect(statusSkipped).toBe('filled');
    expect(dcSqEl.querySelectorAll('.ng-value').length).toBe(1);
    const auditSkipped = (runner as any).verifyFilledUnit(unitWithDefaultSq);
    expect(auditSkipped.passed).toBe(true);
    expect(auditSkipped.items.some((i: any) => i.field === 'DC Rate Table (Square Filter)')).toBe(false);

    // Case C: sanitizeCachedBulkSquares heals stale cached '64' back to '' when rawTable Square No column is blank
    (runner as any).bulkState = {
      fileName: 'residential.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [
        ['PIN', 'Serial No', 'Property No', 'DC Mauza', 'Square No'],
        ['V-9-30', '45', '45', offRoadMauza, ''],
        ['V-10-2', '147', '2', 'Chak No.34/WB (Pipli Adda CVT Area) - Off Road', '16'],
      ],
      records: [
        { ...makeRecord({ ...baseUnit, dcRateSquareNo: '64' }, 'V-9-30'), rowNumbers: [2] },
        { ...makeRecord({ ...baseUnit, dcRateSquareNo: '16' }, 'V-10-2'), rowNumbers: [3] },
      ],
      activeIndex: 0,
    };
    const healed = (runner as any).sanitizeCachedBulkSquares();
    expect(healed).toBe(true);
    expect((runner as any).bulkState.records[0].unit.dcRateSquareNo).toBe('');
    expect((runner as any).bulkState.records[1].unit.dcRateSquareNo).toBe('16');

    // Case D: Non-empty options ['16'] do NOT match '64' -> MUST still throw
    (dcSqEl as any).__setOptions(['16']);
    await expect(
      (runner as any).fillDcRateSection(unitWithDefaultSq, undefined)
    ).rejects.toThrow(/Option "64" not found in Square No\. Available: 16/);
  }, 20000);

  it('fills a matching Manual PIN row (case-insensitive "v-8-5") in Single mode and strictly blocks Auto-Save even when autoSaveInBulk=true', async () => {
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveInBulk: true,
      autonomousBulkMode: false,
      clickAddOwner: true,
      clickAddOccupier: true,
    };

    const records = parseRowsToHiptUnits(
      [
        ['PIN', 'Feed Status', 'Serial No', 'Property No', 'Total Land Area', 'Construction Type', 'Owner Name', 'Occupier Name', 'Cover Area', 'Known For', 'Killa No'],
        ['V-8-5', 'Done', '5', '5', '120', 'RCC', 'Muhammad Ali', 'Usman Traders', '450', 'Ali Store', '14;16;18;24-25'],
      ],
      (runner as any).config
    );
    records[0].unit.dcRateKhasraNo = '';
    (runner as any).bulkState = {
      fileName: 'batch.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [],
      records,
      activeIndex: 0,
    };

    // Unknown PIN returns clear error without saving
    const missingRes = await runner.fillSingleByManualPin('v-99-999');
    expect(missingRes).toBe('error');
    expect(globalSaveClicked).toBe(false);

    // Lowercase "v-8-5" matches "V-8-5", fills form, and NEVER auto-saves
    const res = await runner.fillSingleByManualPin('v-8-5');
    expect(res).toBe('filled');
    expect(records[0].status).toBe('filled');
    expect(globalSaveClicked).toBe(false);
    expect((HiptPropertyRunner.findFormControl('serialNo') as MockNode).value).toBe('5');
    expect((HiptPropertyRunner.findFormControl('propertyNo') as MockNode).value).toBe('5');

    // Manual single-row Bulk fill also strictly blocks Auto-Save (clear ledger so it is strictly Pending)
    (runner as any).completedLedger = {};
    records[0].status = 'pending';
    await (runner as any).startBulkFillCurrent();
    expect(records[0].status, `statusText=${(runner as any).statusText}`).toBe('filled');
    expect(globalSaveClicked).toBe(false);
  }, 15000);
});

describe('HIPT v1.7.7 Split Status, 6-Year Arrears (2020-21..2025-26) & Property Search Submit Flow', () => {
  afterEach(() => {
    HiptPropertyRunner.resetForTests();
    vi.restoreAllMocks();
  });

  it('parses Feed Status, Arrear & Submit Status, HIPT System PIN, and all 12 yearly arrear columns with comma stripping', () => {
    expect(normalizeArrearAmount('12,450')).toBe('12450');
    expect(normalizeArrearAmount('')).toBe('0');
    expect(normalizeArrearAmount('-50')).toBe('0');
    expect(normalizeArrearAmount('0')).toBe('0');

    const headers = [
      'PIN',
      'Feed Status',
      'Arrear & Submit Status',
      'Serial No',
      'Property No',
      'HIPT System PIN',
      ...HIPT_ARREAR_YEARS.flatMap((fy) => [`Net Payable Tax ${fy}`, `Amount Paid ${fy}`]),
    ];
    const row1 = [
      'V-9-1',
      'Done',
      'Pending',
      '16',
      '1',
      'PH-060230205010-16',
      '4,115', '0',
      '5,029', '0',
      '5,300', '5,300',
      '5,800', '0',
      '6,332', '23,269',
      '7,100', '',
    ];
    const row2 = [
      'V-9-2',
      'Pending',
      'Pending',
      '17',
      '2',
      '',
      '', '', '', '', '', '', '', '', '', '', '', '',
    ];

    const records = parseRowsToHiptUnits([headers, row1, row2]);
    expect(records).toHaveLength(2);
    expect(records[0].status).toBe('saved');
    expect(records[0].arrearStatus).toBe('pending');
    expect(records[0].unit.systemPin).toBe('PH-060230205010-16');
    expect(records[0].unit.arrears).toEqual([
      { year: '2020-21', demand: '4115', recovery: '0' },
      { year: '2021-22', demand: '5029', recovery: '0' },
      { year: '2022-23', demand: '5300', recovery: '5300' },
      { year: '2023-24', demand: '5800', recovery: '0' },
      { year: '2024-25', demand: '6332', recovery: '23269' },
      { year: '2025-26', demand: '7100', recovery: '0' },
    ]);
    expect(records[1].status).toBe('pending');
    expect(records[1].arrearStatus).toBe('pending');
    expect(records[1].unit.systemPin).toBeUndefined();
    expect(records[1].unit.arrears?.every((a) => a.demand === '0' && a.recovery === '0')).toBe(true);

    // Export CSV updates both status columns independently
    records[0].arrearStatus = 'submitted';
    const csv = buildUpdatedHiptCsv([headers, row1, row2], records);
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('Feed Status,Arrear & Submit Status');
    expect(lines[1].startsWith('V-9-1,Done,Submitted,')).toBe(true);
    expect(lines[2].startsWith('V-9-2,Pending,Pending,')).toBe(true);

    // Export XLSX includes PIN, HIPT System PIN, Feed Status, and Arrear & Submit Status
    const wb = buildHiptStatusExportWorkbook(records);
    const parsed = parseWorkbookToTable(workbookToUint8Array(wb));
    expect(parsed.rows[0].slice(0, 5)).toEqual([
      'PIN',
      'HIPT System PIN',
      'Rows',
      'Feed Status',
      'Arrear & Submit Status',
    ]);
    expect(parsed.rows[1].slice(0, 5)).toEqual(['V-9-1', 'PH-060230205010-16', '2', 'Done', 'Submitted']);
  });

  function setupMockPropertySearchDom(options?: {
    rowsData?: Array<{ pin: string; serialNo: string }>;
    arrearAlreadyExists?: boolean;
  }) {
    const rowsData = options?.rowsData ?? [{ pin: 'PH-060230205010-16', serialNo: '16' }];
    const state = {
      arrearSubmitClicks: 0,
      arrearSubmittedValues: [] as Array<{ year: string; demand: string; recovery: string }>,
      submitConfirmClicks: 0,
      submitRemarksCaptured: '',
      statusSelected: '',
      lastSearchedPin: '',
    };

    const body = makeMockNode('body');
    const doc = {
      body,
      activeElement: body,
      createElement: (tag: string) => makeMockNode(tag),
      createTextNode: (text: string) => makeMockNode('#text', {}, text),
      querySelector: (sel: string) => body.querySelector(sel),
      querySelectorAll: (sel: string) => body.querySelectorAll(sel),
      getElementById: (id: string) => body.querySelectorAll(`#${id}`)[0] || null,
    };
    const win = {
      location: { href: 'http://116.0.52.43:90/PunjabHighway/main/property/propertySearch' },
      confirm: () => true,
      getComputedStyle: (el: any) => ({
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
      }),
    };

    const addToast = (cls: string, text: string) => {
      const t = makeMockNode('div', { class: `toast ${cls}` }, text);
      body.appendChild(t);
    };

    // Show Search Options toggle
    const toggle = makeMockNode('a', { class: 'd-sm-flex text-navy px-1' }, 'Show Search Options');
    body.appendChild(toggle);

    // Search Options bottom offcanvas drawer
    const searchDrawer = makeMockNode('div', { class: 'offcanvas offcanvas-bottom bg-light' });
    const pinInput = makeMockNode('input', { formcontrolname: 'pin', type: 'text' });
    const serialInput = makeMockNode('input', { formcontrolname: 'serialNo', type: 'number' });
    const statusCol = makeMockNode('div', { class: 'col-md-3' });
    statusCol.appendChild(makeMockNode('label', {}, 'Status'));
    const statusNg = createMockNgSelect('searchStatus', ['Approved', 'Newly Added', 'Submitted']);
    statusNg.addEventListener('change', () => {
      state.statusSelected = HiptPropertyRunner.readNgSelectDisplayText(statusNg);
    });
    statusCol.appendChild(statusNg);

    const pt10Col = makeMockNode('div', { class: 'col-md-3' });
    pt10Col.appendChild(makeMockNode('label', {}, 'Pt10 Status'));
    const pt10Ng = createMockNgSelect('pt10Status', ['Pending', 'Approved']);
    pt10Col.appendChild(pt10Ng);

    const clearBtn = makeMockNode('button', { type: 'button', class: 'btn btn-primary btn-sm' }, 'Clear Filter');
    clearBtn.addEventListener('click', () => {
      pinInput.value = '';
      serialInput.value = '';
    });
    const searchBtn = makeMockNode('button', { type: 'button', class: 'btn btn-success btn-sm' }, 'Search');
    const closeSearchBtn = makeMockNode('button', { type: 'button', class: 'btn btn-dark btn-sm' }, 'Close');
    closeSearchBtn.addEventListener('click', () => {
      searchDrawer.classList.remove('show');
    });

    searchDrawer.appendChild(pinInput);
    searchDrawer.appendChild(serialInput);
    searchDrawer.appendChild(statusCol);
    searchDrawer.appendChild(pt10Col);
    searchDrawer.appendChild(clearBtn);
    searchDrawer.appendChild(searchBtn);
    searchDrawer.appendChild(closeSearchBtn);
    body.appendChild(searchDrawer);

    toggle.addEventListener('click', () => {
      searchDrawer.classList.add('show');
    });

    // AG Grid container
    const grid = makeMockNode('div', { class: 'ag-center-cols-container' });
    body.appendChild(grid);

    const clearTippyMenus = () => {
      body.children = body.children.filter((c) => c.tagName !== 'TIPPY-BOX');
    };

    const openTippyForRow = (rowPin: string) => {
      clearTippyMenus();
      const tippy = makeMockNode('tippy-box', { role: 'tooltip' });
      const content = makeMockNode('div', { class: 'tippy-content', 'data-state': 'visible' });
      const menu = makeMockNode('div', { class: 'dropdown-menu' });

      const addArrearItem = makeMockNode('a', { class: 'dropdown-item' }, 'Add Arrear');
      addArrearItem.addEventListener('click', () => {
        clearTippyMenus();
        if (options?.arrearAlreadyExists) {
          addToast('toast-warning', 'Manual arrear already exists for this property');
          return;
        }
        openAddArrearDrawer();
      });

      const submitItem = makeMockNode('a', { class: 'dropdown-item' }, 'Submit');
      submitItem.addEventListener('click', () => {
        clearTippyMenus();
        openSubmitSwal(rowPin);
      });

      menu.appendChild(addArrearItem);
      menu.appendChild(submitItem);
      content.appendChild(menu);
      tippy.appendChild(content);
      body.appendChild(tippy);
    };

    const openAddArrearDrawer = () => {
      const existing = body.querySelector('div.offcanvas.offcanvas-end.show');
      if (existing) return;
      const drawer = makeMockNode('div', { class: 'offcanvas offcanvas-end show' });
      drawer.appendChild(makeMockNode('h5', { id: 'offcanvasRightLabel' }, 'Add Arrear'));
      const formArr = makeMockNode('div', { formarrayname: 'arrears' });
      const rowRefs: Array<{ year: string; demand: MockNode; recovery: MockNode }> = [];

      const submitArrearBtn = makeMockNode('button', { type: 'submit', class: 'btn btn-success' }, 'Add Arrear');
      submitArrearBtn.disabled = true;

      const refreshValid = () => {
        submitArrearBtn.disabled = rowRefs.some((r) => r.demand.value === '' || r.recovery.value === '');
      };

      for (const fy of HIPT_ARREAR_YEARS) {
        const row = makeMockNode('div', { class: 'row align-items-center' });
        row.appendChild(makeMockNode('span', { class: 'fw-bold' }, fy));
        const dIn = makeMockNode('input', { type: 'number', formcontrolname: 'payableAmount', placeholder: 'Demand' });
        const rIn = makeMockNode('input', { type: 'number', formcontrolname: 'paidAmount', placeholder: 'Recovery' });
        dIn.addEventListener('input', refreshValid);
        rIn.addEventListener('input', refreshValid);
        row.appendChild(dIn);
        row.appendChild(rIn);
        formArr.appendChild(row);
        rowRefs.push({ year: fy, demand: dIn, recovery: rIn });
      }

      submitArrearBtn.addEventListener('click', () => {
        if (submitArrearBtn.disabled) return;
        state.arrearSubmitClicks++;
        state.arrearSubmittedValues = rowRefs.map((r) => ({
          year: r.year,
          demand: r.demand.value,
          recovery: r.recovery.value,
        }));
        drawer.classList.remove('show');
        body.children = body.children.filter((c) => c !== drawer);
        addToast('toast-success', 'Arrears added successfully');
      });

      drawer.appendChild(formArr);
      drawer.appendChild(submitArrearBtn);
      body.appendChild(drawer);
    };

    const openSubmitSwal = (_rowPin: string) => {
      const popup = makeMockNode('div', { class: 'swal2-popup swal2-modal swal2-icon-question swal2-show' });
      const ta = makeMockNode('textarea', { id: 'swal2-textarea', class: 'swal2-textarea', placeholder: 'Enter your Remarks...' });
      const confirmBtn = makeMockNode('button', { type: 'button', class: 'swal2-confirm swal2-styled' }, 'Submit');
      confirmBtn.addEventListener('click', () => {
        state.submitConfirmClicks++;
        state.submitRemarksCaptured = ta.value;
        popup.classList.remove('swal2-show');
        body.children = body.children.filter((c) => c !== popup);
        addToast('toast-success', 'Property submitted successfully');
      });
      popup.appendChild(ta);
      popup.appendChild(confirmBtn);
      body.appendChild(popup);
    };

    const renderRows = (pinFilter: string) => {
      grid.children.length = 0;
      const filtered = rowsData.filter(
        (r) => !pinFilter || r.pin.toLowerCase() === pinFilter.trim().toLowerCase()
      );
      for (const item of filtered) {
        const row = makeMockNode('div', { role: 'row' });
        row.appendChild(makeMockNode('div', { 'col-id': 'pin' }, item.pin));
        row.appendChild(makeMockNode('div', { 'col-id': 'serialNo' }, item.serialNo));
        // Mirror live AG Grid quirk: action cell sits at DOM index 6 BEFORE taxAmount/paidAmount/balance
        row.appendChild(makeMockNode('div', { 'col-id': 'propertyNo' }, '1'));
        row.appendChild(makeMockNode('div', { 'col-id': 'ownerName' }, 'Test Owner'));
        row.appendChild(makeMockNode('div', { 'col-id': 'totalLandAreaInSqYds' }, '120'));
        row.appendChild(makeMockNode('div', { 'col-id': 'totalCoveredAreaSqFt' }, '500'));
        const actionCell = makeMockNode('div', { 'col-id': 'action' });
        const menuBtn = makeMockNode('button', { type: 'button', class: 'btn btn-primary btn-sm menuBtn' }, 'Menu');
        menuBtn.addEventListener('click', () => openTippyForRow(item.pin));
        actionCell.appendChild(menuBtn);
        row.appendChild(actionCell);
        row.appendChild(makeMockNode('div', { 'col-id': 'taxAmount' }, '0'));
        row.appendChild(makeMockNode('div', { 'col-id': 'paidAmount' }, '0'));
        row.appendChild(makeMockNode('div', { 'col-id': 'balance' }, '0'));
        grid.appendChild(row);
      }
    };

    searchBtn.addEventListener('click', () => {
      state.lastSearchedPin = pinInput.value;
      renderRows(pinInput.value);
    });

    (globalThis as any).document = doc;
    (globalThis as any).window = win;
    return { state, doc, body };
  }

  function makeArrearRecord(overrides?: {
    unitKey?: string;
    systemPin?: string;
    status?: 'pending' | 'saved';
    arrearStatus?: 'pending' | 'saved';
  }) {
    return {
      id: `unit_${overrides?.unitKey || 'V-9-16'}`,
      unitKey: overrides?.unitKey || 'V-9-16',
      rowNumbers: [2],
      status: overrides?.status ?? ('saved' as const),
      arrearStatus: overrides?.arrearStatus ?? ('pending' as const),
      unit: {
        ...DEFAULT_HIPT_STATIC_CONFIG,
        serialNo: '16',
        propertyNo: '1',
        totalLandArea: '120',
        propertyAddress: '24/WB',
        owners: [{ name: 'Owner', cnic: '3666666666666' }],
        occupiers: [],
        systemPin: overrides?.systemPin ?? 'PH-060230205010-16',
        arrears: [
          { year: '2020-21' as const, demand: '4115', recovery: '0' },
          { year: '2021-22' as const, demand: '5029', recovery: '0' },
          { year: '2022-23' as const, demand: '5300', recovery: '5300' },
          { year: '2023-24' as const, demand: '5800', recovery: '0' },
          { year: '2024-25' as const, demand: '6332', recovery: '23269' },
          { year: '2025-26' as const, demand: '7100', recovery: '0' },
        ],
      },
    };
  }

  it('fills & verifies all 12 Add Arrear inputs and pauses before clicking Add Arrear when autoSaveArrears=false', async () => {
    const { state } = setupMockPropertySearchDom();
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveArrears: false,
      autoSubmitAfterArrear: false,
    };

    const rec = makeArrearRecord();
    const result = await runner.processUnitArrearsAndSubmit(rec);

    expect(result).toBe('filled');
    expect(state.lastSearchedPin).toBe('PH-060230205010-16');
    expect(state.statusSelected).toBe('Newly Added');
    expect(state.arrearSubmitClicks).toBe(0);
    expect(state.submitConfirmClicks).toBe(0);
    expect(rec.arrearStatus).toBe('filled');
  }, 15000);

  it('saves arrears and opens Submit confirmation with remarks without clicking Submit when autoSubmitAfterArrear=false', async () => {
    const { state, doc } = setupMockPropertySearchDom();
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveArrears: true,
      autoSubmitAfterArrear: false,
      submitRemarks: 'ETI reviewed arrears',
    };

    const rec = makeArrearRecord();
    const result = await runner.processUnitArrearsAndSubmit(rec);

    expect(result).toBe('filled');
    expect(state.arrearSubmitClicks).toBe(1);
    expect(state.arrearSubmittedValues).toHaveLength(6);
    expect(state.arrearSubmittedValues[0]).toEqual({ year: '2020-21', demand: '4115', recovery: '0' });
    expect(state.arrearSubmittedValues[4]).toEqual({ year: '2024-25', demand: '6332', recovery: '23269' });
    expect(state.submitConfirmClicks).toBe(0);
    const ta = doc.querySelector('#swal2-textarea')!;
    expect(ta.value).toBe('ETI reviewed arrears');
    expect(rec.arrearStatus).toBe('filled');
  }, 15000);

  it('completes full auto-arrear + auto-submit, persists arrear ledger, and prevents double submission on reload', async () => {
    const { state } = setupMockPropertySearchDom();
    const origLs = (globalThis as any).localStorage;
    const origChrome = (globalThis as any).chrome;
    const lsMap = new Map<string, string>();
    const chromeMap = new Map<string, any>();

    (globalThis as any).localStorage = {
      getItem: (k: string) => (lsMap.has(k) ? lsMap.get(k)! : null),
      setItem: (k: string, v: string) => lsMap.set(k, String(v)),
      removeItem: (k: string) => lsMap.delete(k),
    };
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: (keys: string[], cb: (res: Record<string, any>) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (chromeMap.has(k)) out[k] = JSON.parse(JSON.stringify(chromeMap.get(k)));
            }
            cb(out);
          },
          set: (items: Record<string, any>, cb?: () => void) => {
            for (const [k, v] of Object.entries(items)) {
              chromeMap.set(k, JSON.parse(JSON.stringify(v)));
            }
            cb?.();
          },
        },
      },
    };

    try {
      HiptPropertyRunner.resetForTests();
      const runner1 = HiptPropertyRunner.getInstance();
      (runner1 as any).config = {
        ...DEFAULT_HIPT_STATIC_CONFIG,
        settleMs: 5,
        dropdownReadyDelayMs: 5,
        gapMs: 5,
        waitTimeoutMs: 1500,
        autoSaveArrears: true,
        autoSubmitAfterArrear: true,
        submitRemarks: 'Auto submitted',
      };

      const rec = makeArrearRecord();
      const res = await runner1.processUnitArrearsAndSubmit(rec);
      expect(res).toBe('submitted');
      expect(state.arrearSubmitClicks).toBe(1);
      expect(state.submitConfirmClicks).toBe(1);
      expect(state.submitRemarksCaptured).toBe('Auto submitted');
      expect(rec.arrearStatus).toBe('submitted');
      expect(chromeMap.get('autobrow_hipt_arrear_ledger_v1')?.['v-9-16']?.submitted).toBe(true);

      // Reload & ensure arrear ledger blocks reprocessing
      lsMap.clear();
      HiptPropertyRunner.resetForTests();
      const runner2 = HiptPropertyRunner.getInstance();
      await runner2.hydrateFromExtensionStorage();
      const freshRec = makeArrearRecord({ status: 'saved', arrearStatus: 'pending' });
      (runner2 as any).reconcileArrearsWithLedger([freshRec]);
      expect(freshRec.arrearStatus).toBe('submitted');
    } finally {
      (globalThis as any).localStorage = origLs;
      (globalThis as any).chrome = origChrome;
    }
  }, 15000);

  it('skips Add Arrear drawer when portal reports arrears already exist and proceeds cleanly to Submit', async () => {
    const { state } = setupMockPropertySearchDom({ arrearAlreadyExists: true });
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1500,
      autoSaveArrears: true,
      autoSubmitAfterArrear: true,
      submitRemarks: 'Already had arrears',
    };

    const rec = makeArrearRecord();
    const res = await runner.processUnitArrearsAndSubmit(rec);
    expect(res).toBe('submitted');
    expect(state.arrearSubmitClicks).toBe(0);
    expect(state.submitConfirmClicks).toBe(1);
    expect(state.submitRemarksCaptured).toBe('Already had arrears');
    expect(rec.arrearStatus).toBe('submitted');
  }, 15000);

  it('autonomous arrear batch skips Feed!=Done units and processes only Feed=Done && Arrear=Pending', async () => {
    const { state } = setupMockPropertySearchDom({
      rowsData: [
        { pin: 'PH-060230205010-16', serialNo: '16' },
        { pin: 'PH-060230205010-99', serialNo: '99' },
      ],
    });
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      interUnitDelayMs: 10,
      waitTimeoutMs: 1500,
      autoSaveArrears: true,
      autoSubmitAfterArrear: true,
      submitRemarks: 'Batch submit',
    };

    const feedPendingRec = makeArrearRecord({ unitKey: 'V-9-99', systemPin: 'PH-060230205010-99', status: 'pending', arrearStatus: 'pending' });
    const readyRec = makeArrearRecord({ unitKey: 'V-9-16', systemPin: 'PH-060230205010-16', status: 'saved', arrearStatus: 'pending' });
    (runner as any).bulkState = {
      fileName: 'batch.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [],
      records: [feedPendingRec, readyRec],
      activeIndex: 0,
    };

    await runner.startAutonomousArrearRun();
    expect(feedPendingRec.arrearStatus).toBe('pending');
    expect(readyRec.arrearStatus).toBe('submitted');
    expect(state.arrearSubmitClicks).toBe(1);
    expect(state.submitConfirmClicks).toBe(1);
  }, 15000);

  it('enforces strict separation between Manual PIN and System PIN and rejects missing/manual PINs without serialNo fallback', async () => {
    expect(isValidPortalSystemPin('PH-060230205010-16', 'V-9-16')).toBe(true);
    expect(isValidPortalSystemPin('', 'V-9-16')).toBe(false);
    expect(isValidPortalSystemPin(undefined, 'V-9-16')).toBe(false);
    expect(isValidPortalSystemPin('V-9-16', 'V-9-16')).toBe(false);
    expect(isValidPortalSystemPin('V-10-5', 'V-9-16')).toBe(false);
    expect(isValidPortalSystemPin('PH-060230205010-16', 'PH-060230205010-16')).toBe(false);

    const { state } = setupMockPropertySearchDom();
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 1200,
      autoSaveArrears: true,
      autoSubmitAfterArrear: true,
    };

    const missingPinRec = makeArrearRecord({ unitKey: 'V-9-16', systemPin: '', status: 'saved', arrearStatus: 'pending' });
    const resMissing = await runner.processUnitArrearsAndSubmit(missingPinRec);
    expect(resMissing).toBe('error');
    expect(missingPinRec.arrearError).toMatch(/no valid HIPT System PIN mapped/i);
    expect(state.arrearSubmitClicks).toBe(0);
    expect(state.submitConfirmClicks).toBe(0);

    const manualPinRec = makeArrearRecord({ unitKey: 'V-9-16', systemPin: 'V-9-16', status: 'saved', arrearStatus: 'pending' });
    const resManual = await runner.processUnitArrearsAndSubmit(manualPinRec);
    expect(resManual).toBe('error');
    expect(manualPinRec.arrearError).toMatch(/no valid HIPT System PIN mapped/i);
    expect(state.arrearSubmitClicks).toBe(0);
  }, 15000);

  it('refuses to add arrears when Property Search returns more than 1 row for a System PIN', async () => {
    const { state } = setupMockPropertySearchDom({
      rowsData: [
        { pin: 'PH-060230205010-16', serialNo: '16' },
        { pin: 'PH-060230205010-16', serialNo: '16' },
      ],
    });
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      waitTimeoutMs: 2500,
      autoSaveArrears: true,
      autoSubmitAfterArrear: true,
    };

    const rec = makeArrearRecord({ unitKey: 'V-9-16', systemPin: 'PH-060230205010-16', status: 'saved', arrearStatus: 'pending' });
    const res = await runner.processUnitArrearsAndSubmit(rec);
    expect(res).toBe('error');
    expect(rec.arrearError).toMatch(/returned 2 rows instead of a single unit/i);
    expect(state.arrearSubmitClicks).toBe(0);
    expect(state.submitConfirmClicks).toBe(0);
  }, 15000);

  it('loops 1-by-1 across multiple Feed=Done units searching each System PIN individually and skipping missing SysPIN', async () => {
    const { state } = setupMockPropertySearchDom({
      rowsData: [
        { pin: 'PH-060230205010-16', serialNo: '16' },
        { pin: 'PH-060230205010-28', serialNo: '28' },
        { pin: 'PH-060230205010-99', serialNo: '99' },
      ],
    });
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      interUnitDelayMs: 10,
      waitTimeoutMs: 1500,
      autoSaveArrears: true,
      autoSubmitAfterArrear: true,
      submitRemarks: 'Loop verified',
    };

    const missingSysPin = makeArrearRecord({ unitKey: 'V-9-99', systemPin: '', status: 'saved', arrearStatus: 'pending' });
    const unit1 = makeArrearRecord({ unitKey: 'V-9-16', systemPin: 'PH-060230205010-16', status: 'saved', arrearStatus: 'pending' });
    const unit2 = makeArrearRecord({ unitKey: 'V-9-28', systemPin: 'PH-060230205010-28', status: 'saved', arrearStatus: 'pending' });

    const searchedPins: string[] = [];
    const origSearch = runner.searchPropertyOnSearchPage.bind(runner);
    vi.spyOn(runner, 'searchPropertyOnSearchPage').mockImplementation(async (u, id, uk) => {
      searchedPins.push(`${uk}=>${u.systemPin}`);
      return origSearch(u, id, uk);
    });

    (runner as any).bulkState = {
      fileName: 'batch.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [],
      records: [missingSysPin, unit1, unit2],
      activeIndex: 0,
    };

    await runner.startAutonomousArrearRun();
    expect(missingSysPin.arrearStatus).toBe('pending');
    expect(unit1.arrearStatus).toBe('submitted');
    expect(unit2.arrearStatus).toBe('submitted');
    expect(searchedPins).toEqual(['V-9-16=>PH-060230205010-16', 'V-9-28=>PH-060230205010-28']);
    expect(state.arrearSubmitClicks).toBe(2);
    expect(state.submitConfirmClicks).toBe(2);
    expect((runner as any).arrearLedger['v-9-16']?.systemPin).toBe('PH-060230205010-16');
    expect((runner as any).arrearLedger['v-9-28']?.systemPin).toBe('PH-060230205010-28');
  }, 15000);

  it('strips commas from Cover Area / Total Land Area and normalizes Under Construction/Demolished Owner Type', () => {
    expect(parseUnitStatus('Submitted')).toBe('submitted');
    expect(formatStatusForSheet('submitted')).toBe('Submitted');

    const records = parseRowsToHiptUnits([
      ['PIN', 'Feed Status', 'Arrear & Submit Status', 'Serial No', 'Property No', 'Total Land Area', 'Owner Name', 'Owner Type', 'Occupier Name', 'Cover Area'],
      ['V-10-35', 'Pending', 'Pending', '180', '35', '240,000', 'M. Altaf', 'Under Construction/Demolished', 'Altaf Hussain', '1,080'],
      ['V-8-5', 'Done', 'Submitted', '5', '5', '2,100', 'Shahid Rafiq', 'Regular', 'Shahid Rafiq | Shahid Rafiq', '4,800 | 16,000'],
    ]);
    expect(records[0].unit.totalLandArea).toBe('240000');
    expect(records[0].unit.owners[0].ownerType).toBe('Regular');
    expect(records[0].unit.occupiers[0].coverArea).toBe('1080');
    expect(records[1].arrearStatus).toBe('submitted');
    expect(records[1].unit.occupiers[0].coverArea).toBe('4800');
    expect(records[1].unit.occupiers[1].coverArea).toBe('16000');

    // sanitizeCachedBulkValues cleans stale cached commas and invalid ownerType
    const runner = HiptPropertyRunner.getInstance() as any;
    records[0].unit.totalLandArea = '1,200';
    records[0].unit.occupiers[0].coverArea = '1,144';
    records[0].unit.owners[0].ownerType = 'Under Construction/Demolished';
    runner.bulkState = { fileName: 'stale.csv', sheetNames: ['Sheet1'], activeSheet: 'Sheet1', rawTable: [], records, activeIndex: 0 };
    expect(runner.sanitizeCachedBulkValues()).toBe(true);
    expect(records[0].unit.totalLandArea).toBe('1200');
    expect(records[0].unit.occupiers[0].coverArea).toBe('1144');
    expect(records[0].unit.owners[0].ownerType).toBe('Regular');
  });

  it('startAutonomousSubmitRun submits Feed=Done & Arrear=Filled/Done units 1-by-1 and continues past errors', async () => {
    const { state } = setupMockPropertySearchDom({
      rowsData: [
        { pin: 'PH-060230205010-16', serialNo: '16' },
        { pin: 'PH-060230205010-28', serialNo: '28' },
      ],
    });
    const runner = HiptPropertyRunner.getInstance();
    (runner as any).config = {
      ...DEFAULT_HIPT_STATIC_CONFIG,
      settleMs: 5,
      dropdownReadyDelayMs: 5,
      gapMs: 5,
      interUnitDelayMs: 10,
      waitTimeoutMs: 1500,
      autoSubmitAfterArrear: true,
      submitRemarks: 'Batch final submit',
    };

    const arrearPending = makeArrearRecord({ unitKey: 'V-9-1', systemPin: 'PH-060230205010-1', status: 'saved', arrearStatus: 'pending' });
    const badMissing = makeArrearRecord({ unitKey: 'V-9-2', systemPin: 'PH-060230205010-999', status: 'saved', arrearStatus: 'filled' as any });
    badMissing.arrearStatus = 'filled';
    const filledUnit = makeArrearRecord({ unitKey: 'V-9-16', systemPin: 'PH-060230205010-16', status: 'saved', arrearStatus: 'pending' });
    filledUnit.arrearStatus = 'filled';
    const doneUnit = makeArrearRecord({ unitKey: 'V-9-28', systemPin: 'PH-060230205010-28', status: 'saved', arrearStatus: 'saved' });
    const alreadySubmitted = makeArrearRecord({ unitKey: 'V-9-30', systemPin: 'PH-060230205010-30', status: 'saved', arrearStatus: 'pending' });
    alreadySubmitted.arrearStatus = 'submitted';

    (runner as any).bulkState = {
      fileName: 'submit_batch.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [],
      records: [arrearPending, badMissing, filledUnit, doneUnit, alreadySubmitted],
      activeIndex: 0,
    };

    const reloadSpy = vi.spyOn(runner as any, 'reloadFreshForNextUnit').mockImplementation(() => {});
    await runner.startAutonomousSubmitRun();

    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(arrearPending.arrearStatus).toBe('pending');
    expect(badMissing.arrearStatus).toBe('error');
    expect(filledUnit.arrearStatus).toBe('submitted');
    expect(doneUnit.arrearStatus).toBe('submitted');
    expect(alreadySubmitted.arrearStatus).toBe('submitted');
    expect(state.arrearSubmitClicks).toBe(0); // Skipped Add Arrear drawer
    expect(state.submitConfirmClicks).toBe(2);
    expect(state.submitRemarksCaptured).toBe('Batch final submit');
    expect((runner as any).arrearLedger['v-9-16']?.submitted).toBe(true);
    expect((runner as any).arrearLedger['v-9-28']?.submitted).toBe(true);
  }, 20000);

  it('strictly errors on missing/unmatched Manual PIN without filling presets and clears PIN after successful fill', async () => {
    const origWindow = (globalThis as any).window;
    (globalThis as any).window = {
      ...(origWindow || {}),
      location: { href: 'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null' },
    };
    try {
      const runner = new HiptPropertyRunner() as any;
      const fillStaticSpy = vi.spyOn(runner, 'fillStaticOnly').mockResolvedValue(undefined);
      const fillBulkSpy = vi.spyOn(runner, 'fillBulkUnit').mockResolvedValue('filled');

      runner.bulkState = {
        fileName: 'ready.csv',
        sheetNames: ['Sheet1'],
        activeSheet: 'Sheet1',
        rawTable: [],
        records: [
          {
            id: 'r_8_5',
            unitKey: 'V-8-5',
            rowNumbers: [2],
            status: 'pending',
            arrearStatus: 'pending',
            unit: { propertyNo: '5', serialNo: '5', owners: [], occupiers: [] },
          },
        ],
        activeIndex: 0,
      };

      // Unmatched PIN must error & stop without calling static or bulk fill
      runner.config.singleManualPin = 'V-99-999';
      const badRes = await runner.fillSingleByManualPin('V-99-999');
      expect(badRes).toBe('error');
      expect(fillStaticSpy).not.toHaveBeenCalled();
      expect(fillBulkSpy).not.toHaveBeenCalled();

      // Empty PIN passed directly to fillSingleByManualPin must also error (never fills presets)
      const emptyPinRes = await runner.fillSingleByManualPin('');
      expect(emptyPinRes).toBe('error');
      expect(fillStaticSpy).not.toHaveBeenCalled();

      // Matching PIN fills with blockAutoSave: true and clears singleManualPin afterward
      runner.config.singleManualPin = 'v-8-5';
      const okRes = await runner.fillSingleByManualPin('v-8-5');
      expect(okRes).toBe('filled');
      expect(fillBulkSpy).toHaveBeenCalledTimes(1);
      expect(fillBulkSpy.mock.calls[0][0].unitKey).toBe('V-8-5');
      expect(fillBulkSpy.mock.calls[0][2]).toEqual({ forceAutoSave: false, blockAutoSave: true });
      expect(runner.config.singleManualPin).toBe('');

      // Empty PIN via startSingleFill() falls back to static defaults as requested
      await runner.startSingleFill();
      expect(fillStaticSpy).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as any).window = origWindow;
    }
  });

  it('matches HIPT Arrear Search URLs cleanly', () => {
    expect(isHiptArrearSearchUrl('http://116.0.52.43:90/PunjabHighway/main/arrear/arrearSearch')).toBe(true);
    expect(isHiptArrearSearchUrl('http://116.0.52.43:90/PunjabHighway/main/property/propertySearch')).toBe(false);
    expect(isHiptArrearSearchUrl('https://example.com/main/arrear/arrearSearch')).toBe(false);
  });

  it('retries Feed Error and Arrear Error units without requiring confirm and resets only errors', async () => {
    const runner = HiptPropertyRunner.getInstance() as any;
    const bulkRunSpy = vi.spyOn(runner, 'startAutonomousBulkRun').mockResolvedValue(undefined);
    const arrearRunSpy = vi.spyOn(runner, 'startAutonomousArrearRun').mockResolvedValue(undefined);

    const recDone = {
      id: 'r1',
      unitKey: 'V-8-1',
      rowNumbers: [2],
      status: 'saved',
      arrearStatus: 'submitted',
      unit: { propertyNo: '1', serialNo: '1', systemPin: 'PH-060230205010-1', owners: [], occupiers: [] },
    };
    const recFeedErr = {
      id: 'r2',
      unitKey: 'V-8-2',
      rowNumbers: [3],
      status: 'error',
      error: 'Timeout',
      arrearStatus: 'pending',
      unit: { propertyNo: '2', serialNo: '2', systemPin: '', owners: [], occupiers: [] },
    };
    const recArrErr = {
      id: 'r3',
      unitKey: 'V-9-35',
      rowNumbers: [4],
      status: 'saved',
      arrearStatus: 'error',
      arrearError: 'Already exist',
      unit: { propertyNo: '35', serialNo: '50', systemPin: 'PH-060230205010-50', owners: [], occupiers: [] },
    };
    runner.bulkState = {
      fileName: 'ready.csv',
      sheetNames: ['Sheet1'],
      activeSheet: 'Sheet1',
      rawTable: [],
      records: [recDone, recFeedErr, recArrErr],
      activeIndex: 0,
    };

    await runner.retryFeedErrors();
    expect(recFeedErr.status).toBe('pending');
    expect(recFeedErr.error).toBeUndefined();
    expect(recDone.status).toBe('saved');
    expect(recArrErr.status).toBe('saved');
    expect(bulkRunSpy).toHaveBeenCalledTimes(1);

    await runner.retryArrearErrors();
    expect(recArrErr.arrearStatus).toBe('pending');
    expect(recArrErr.arrearError).toBeUndefined();
    expect(recDone.arrearStatus).toBe('submitted');
    expect(arrearRunSpy).toHaveBeenCalledTimes(1);

    // Direct single-row retry on error units skips window.confirm
    const confirmSpy = vi.fn(() => false);
    const origWindow = (globalThis as any).window;
    (globalThis as any).window = {
      ...(origWindow || {}),
      confirm: confirmSpy,
      location: { href: 'http://116.0.52.43:90/PunjabHighway/main/property/addEditProperty/null/null' },
    };
    try {
      recFeedErr.status = 'error';
      recArrErr.arrearStatus = 'error';
      runner.config.autonomousBulkMode = false;
      const fillBulkSpy = vi.spyOn(runner, 'fillBulkUnit').mockResolvedValue('filled');
      const procArrSpy = vi.spyOn(runner, 'processUnitArrearsAndSubmit').mockResolvedValue('saved');

      runner.bulkState.activeIndex = 1;
      await runner.startBulkFillCurrent();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(fillBulkSpy).toHaveBeenCalledTimes(1);

      runner.bulkState.activeIndex = 2;
      await runner.startBulkArrearCurrent();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(procArrSpy).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as any).window = origWindow;
    }
  });

  it('edits arrears on /main/arrear/arrearSearch with AG Grid scroll virtualization, skips Clear Filter, and skips Save when unchanged', async () => {
    const buildArrearSearchDom = (opts: {
      systemPin: string;
      initialPayable?: Record<string, string>;
      initialPaid?: Record<string, string>;
      failOnPin?: string;
    }) => {
      const state = {
        clearFilterClicked: false,
        saveClicks: 0,
        scrolledRight: false,
        closeClicks: 0,
        savedValues: {} as Record<string, string>,
      };

      const body = makeMockNode('body');
      const toggleLink = makeMockNode('a', { href: 'javascript:void(0);' });
      toggleLink.textContent = 'Show Search Options';
      body.appendChild(toggleLink);

      const searchCard = makeMockNode('div', { class: 'card' });
      searchCard.style.display = 'none';
      const pinInput = makeMockNode('input', { type: 'text', formcontrolname: 'pin' });
      pinInput.style.display = 'none';
      const clearBtn = makeMockNode('button', { type: 'button', class: 'btn btn-primary btn-sm' });
      clearBtn.textContent = 'Clear Filter';
      clearBtn.addEventListener('click', () => {
        state.clearFilterClicked = true;
      });
      const searchBtn = makeMockNode('button', { type: 'button', class: 'btn btn-success btn-sm' });
      searchBtn.textContent = 'Search';
      searchCard.appendChild(pinInput);
      searchCard.appendChild(clearBtn);
      searchCard.appendChild(searchBtn);
      body.appendChild(searchCard);

      toggleLink.addEventListener('click', () => {
        searchCard.style.display = 'block';
        pinInput.style.display = 'block';
      });

      const totalEl = makeMockNode('span');
      totalEl.textContent = 'Total Records: 0';
      body.appendChild(totalEl);

      const viewport: any = makeMockNode('div', { class: 'ag-body-horizontal-scroll-viewport' });
      viewport.scrollLeft = 0;
      viewport.scrollWidth = 1000;
      const centerContainer = makeMockNode('div', { class: 'ag-center-cols-container' });
      viewport.appendChild(centerContainer);
      body.appendChild(viewport);

      const activeRow = makeMockNode('div', { role: 'row' });
      const pinCell = makeMockNode('div', { role: 'gridcell', 'col-id': 'pin' });
      const actionCell = makeMockNode('div', { role: 'gridcell', 'col-id': 'action' });
      const menuBtn = makeMockNode('button', { type: 'button', 'data-action': 'toggle' });
      menuBtn.textContent = 'Menu';
      actionCell.appendChild(menuBtn);

      const detachNode = (n: MockNode) => {
        if (n.parent) {
          n.parent.children = n.parent.children.filter((c) => c !== n);
          n.parent = null;
        }
        n.isConnected = false;
      };

      const mountMenuDropdown = () => {
        const dd = makeMockNode('div', { class: 'dropdown-menu' });
        const editItem = makeMockNode('button', { type: 'button', class: 'dropdown-item' });
        editItem.textContent = 'Edit Arrear';
        editItem.addEventListener('click', () => {
          detachNode(dd);
          openEditDrawer();
        });
        dd.appendChild(editItem);
        body.appendChild(dd);
      };
      menuBtn.addEventListener('click', mountMenuDropdown);

      viewport.addEventListener('scroll', () => {
        if (viewport.scrollLeft > 0 && !actionCell.parent) {
          state.scrolledRight = true;
          activeRow.appendChild(actionCell);
        }
      });

      searchBtn.addEventListener('click', () => {
        centerContainer.children = [];
        activeRow.children = [];
        const q = String(pinInput.value || '').trim();
        if (opts.failOnPin && q === opts.failOnPin) {
          totalEl.textContent = 'Total Records: 0';
          return;
        }
        pinCell.textContent = q;
        activeRow.appendChild(pinCell);
        // Action column starts unmounted (virtualized offscreen) until viewport scrolls right!
        centerContainer.appendChild(activeRow);
        totalEl.textContent = 'Total Records: 1';
      });

      const openEditDrawer = () => {
        const drawer = makeMockNode('div', { class: 'offcanvas offcanvas-end show arrear-edit-panel', role: 'dialog' });
        const hdr = makeMockNode('h5', { id: 'arrearEditTitle' });
        hdr.textContent = 'Edit Arrear';
        const closeBtn = makeMockNode('button', { type: 'button', class: 'btn-close', 'aria-label': 'Close' });
        closeBtn.addEventListener('click', () => {
          state.closeClicks++;
          detachNode(drawer);
        });
        const saveBtn = makeMockNode('button', { type: 'submit', class: 'btn btn-success' });
        saveBtn.textContent = 'Save';
        saveBtn.disabled = true;

        drawer.appendChild(hdr);
        drawer.appendChild(closeBtn);

        const inputs: Record<string, MockNode> = {};
        for (const year of HIPT_ARREAR_YEARS) {
          const row = makeMockNode('div', { class: 'row align-items-center' });
          const payEl = makeMockNode('input', {
            type: 'number',
            placeholder: 'Payable',
            'aria-label': `Payable for ${year}`,
          });
          payEl.value = opts.initialPayable?.[year] ?? '0';
          const paidEl = makeMockNode('input', {
            type: 'number',
            placeholder: 'Paid',
            'aria-label': `Paid for ${year}`,
          });
          paidEl.value = opts.initialPaid?.[year] ?? '0';
          for (const inp of [payEl, paidEl]) {
            inp.addEventListener('input', () => {
              saveBtn.disabled = false;
            });
          }
          inputs[`pay_${year}`] = payEl;
          inputs[`paid_${year}`] = paidEl;
          row.appendChild(payEl);
          row.appendChild(paidEl);
          drawer.appendChild(row);
        }

        saveBtn.addEventListener('click', () => {
          state.saveClicks++;
          for (const [k, el] of Object.entries(inputs)) {
            state.savedValues[k] = String(el.value || '');
          }
          detachNode(drawer);
        });
        drawer.appendChild(saveBtn);
        body.appendChild(drawer);
      };

      const docMock: any = {
        body,
        querySelector: (sel: string) => body.querySelector(sel),
        querySelectorAll: (sel: string) => body.querySelectorAll(sel),
        getElementById: (id: string) => body.querySelector(`#${id}`),
        createElement: (tag: string) => makeMockNode(tag),
      };
      return { state, docMock };
    };

    const targetArrears = HIPT_ARREAR_YEARS.map((y, i) => ({
      year: y,
      demand: String(1000 + i * 100),
      recovery: String(200 + i * 50),
    }));

    const recEdit = {
      id: 'e1',
      unitKey: 'V-8-1',
      rowNumbers: [2],
      status: 'saved' as const,
      arrearStatus: 'error' as const,
      arrearError: 'Already exist',
      unit: {
        propertyNo: '1',
        serialNo: '1',
        systemPin: 'PH-060230205010-1',
        owners: [],
        occupiers: [],
        arrears: targetArrears,
      },
    };
    const recSame = {
      id: 'e2',
      unitKey: 'V-8-2',
      rowNumbers: [3],
      status: 'saved' as const,
      arrearStatus: 'error' as const,
      unit: {
        propertyNo: '2',
        serialNo: '2',
        systemPin: 'PH-060230205010-2',
        owners: [],
        occupiers: [],
        arrears: targetArrears,
      },
    };

    const origDoc = (globalThis as any).document;
    const origWindow = (globalThis as any).window;
    const origSessionStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    try {
      // Simulate Node 22 CI where sessionStorage is unavailable
      Object.defineProperty(globalThis, 'sessionStorage', { value: undefined, configurable: true, writable: true });
      // Case 1: Values differ -> scrolls grid, skips Clear Filter, edits all 12 inputs, saves
      const env1 = buildArrearSearchDom({ systemPin: 'PH-060230205010-1' });
      (globalThis as any).document = env1.docMock;
      (globalThis as any).window = {
        ...(origWindow || {}),
        location: { href: 'http://116.0.52.43:90/PunjabHighway/main/arrear/arrearSearch' },
      };
      HiptPropertyRunner.resetForTests();
      const runner1 = HiptPropertyRunner.getInstance() as any;
      runner1.config.settleMs = 0;
      runner1.config.waitTimeoutMs = 4000;
      runner1.config.interUnitDelayMs = 10;
      runner1.bulkState = { fileName: 'ready.csv', sheetNames: ['S1'], activeSheet: 'S1', rawTable: [], records: [recEdit], activeIndex: 0 };

      const res1 = await runner1.processUnitEditArrear(recEdit, undefined, { forceAutoSave: true });
      expect(res1).toBe('saved');
      expect(env1.state.clearFilterClicked).toBe(false);
      expect(env1.state.scrolledRight).toBe(true);
      expect(env1.state.saveClicks).toBe(1);
      expect(env1.state.savedValues['pay_2020-21']).toBe('1000');
      expect(env1.state.savedValues['paid_2025-26']).toBe('450');
      expect(recEdit.arrearStatus).toBe('filled');
      expect(recEdit.arrearError).toBeUndefined();

      // Case 2: Values already match -> Save stays disabled, closes drawer cleanly, returns 'unchanged'
      const initPay: Record<string, string> = {};
      const initPaid: Record<string, string> = {};
      for (const a of targetArrears) {
        initPay[a.year] = a.demand;
        initPaid[a.year] = a.recovery;
      }
      const env2 = buildArrearSearchDom({ systemPin: 'PH-060230205010-2', initialPayable: initPay, initialPaid: initPaid });
      (globalThis as any).document = env2.docMock;
      HiptPropertyRunner.resetForTests();
      const runner2 = HiptPropertyRunner.getInstance() as any;
      runner2.config.settleMs = 0;
      runner2.config.waitTimeoutMs = 4000;
      runner2.bulkState = { fileName: 'ready.csv', sheetNames: ['S1'], activeSheet: 'S1', rawTable: [], records: [recSame], activeIndex: 0 };

      const res2 = await runner2.processUnitEditArrear(recSame, undefined, { forceAutoSave: true });
      expect(res2).toBe('unchanged');
      expect(env2.state.saveClicks).toBe(0);
      expect(env2.state.closeClicks).toBe(1);

      // Case 3: Autonomous Edit Arrear batch ('errors' scope) reloads fresh on error and continues
      const recFail = {
        id: 'e3',
        unitKey: 'V-9-35',
        rowNumbers: [4],
        status: 'saved' as const,
        arrearStatus: 'error' as const,
        unit: { propertyNo: '35', serialNo: '50', systemPin: 'PH-060230205010-50', owners: [], occupiers: [], arrears: targetArrears },
      };
      const recOk = {
        id: 'e4',
        unitKey: 'V-9-36',
        rowNumbers: [5],
        status: 'saved' as const,
        arrearStatus: 'error' as const,
        unit: { propertyNo: '36', serialNo: '51', systemPin: 'PH-060230205010-51', owners: [], occupiers: [], arrears: targetArrears },
      };
      const recPendingSkip = {
        id: 'e5',
        unitKey: 'V-9-37',
        rowNumbers: [6],
        status: 'saved' as const,
        arrearStatus: 'pending' as const,
        unit: { propertyNo: '37', serialNo: '52', systemPin: 'PH-060230205010-52', owners: [], occupiers: [], arrears: targetArrears },
      };
      const env3 = buildArrearSearchDom({ systemPin: 'PH-060230205010-51', failOnPin: 'PH-060230205010-50' });
      (globalThis as any).document = env3.docMock;
      HiptPropertyRunner.resetForTests();
      const runner3 = HiptPropertyRunner.getInstance() as any;
      runner3.config.settleMs = 0;
      runner3.config.waitTimeoutMs = 400;
      runner3.config.interUnitDelayMs = 10;
      runner3.bulkState = {
        fileName: 'ready.csv',
        sheetNames: ['S1'],
        activeSheet: 'S1',
        rawTable: [],
        records: [recFail, recOk, recPendingSkip],
        activeIndex: 0,
      };
      const reloadSpy = vi.spyOn(runner3, 'reloadFreshForNextUnit').mockImplementation(() => {});
      await runner3.startAutonomousEditArrearRun('errors');
      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(recFail.arrearStatus).toBe('error');
      expect(recOk.arrearStatus).toBe('filled');
      expect(recPendingSkip.arrearStatus).toBe('pending');

      // Case 4: 'all' scope processes non-error units too
      const env4 = buildArrearSearchDom({ systemPin: 'PH-060230205010-52' });
      (globalThis as any).document = env4.docMock;
      runner3.bulkState.records = [recPendingSkip];
      runner3.bulkState.activeIndex = 0;
      await runner3.startAutonomousEditArrearRun('all');
      expect(recPendingSkip.arrearStatus).toBe('filled');
      expect(env4.state.saveClicks).toBe(1);
    } finally {
      (globalThis as any).document = origDoc;
      (globalThis as any).window = origWindow;
      if (origSessionStorageDesc) {
        Object.defineProperty(globalThis, 'sessionStorage', origSessionStorageDesc);
      } else {
        delete (globalThis as any).sessionStorage;
      }
    }
  }, 20000);
});
