import { UserScript } from '../types/script';
import { parseUserScript } from './parser';

import pt10CombinedCode from '../builtin-scripts/pt10-combined-auto.user.js?raw';
import pt10CurrentCode from '../builtin-scripts/pt10-current-auto.user.js?raw';
import uiptPt5ChallanCode from '../builtin-scripts/uipt-pt5-challan.user.js?raw';
import uiptPrintChallanCode from '../builtin-scripts/uipt-print-challan.user.js?raw';
import uiptCalcTaxCode from '../builtin-scripts/uipt-calc-tax.user.js?raw';
import uiptMenuAutoscrollCode from '../builtin-scripts/uipt-menu-autoscroll.user.js?raw';
import uiptAutoAdjustPt5Code from '../builtin-scripts/uipt-auto-adjust-pt5.user.js?raw';
import sfPrintChallanCode from '../builtin-scripts/sf-print-challan.user.js?raw';
import sfSearchUnissuedCode from '../builtin-scripts/sf-search-unissued.user.js?raw';
import uiptAddPropertyCode from '../builtin-scripts/uipt-add-property.user.js?raw';
import newpropertySubmitCode from '../builtin-scripts/newproperty-submit.user.js?raw';
import uiptDcValueCode from '../builtin-scripts/uipt-dc-value.user.js?raw';
import hiptAddPropertyCode from '../builtin-scripts/hipt-add-property.user.js?raw';
import hiptOwnerOccupierCode from '../builtin-scripts/hipt-owner-occupier.user.js?raw';

export interface BuiltinPortalScriptEntry {
  id: string;
  slug: string;
  file: string;
  defaultEnabled: boolean;
  tags: string[];
  code: string;
  script: UserScript;
}

interface RawSpec {
  id: string;
  slug: string;
  defaultEnabled: boolean;
  tags: string[];
  rawCode: string;
}

const BASE_TIMESTAMP = 1767225600000; // Deterministic built-in release baseline (2026-01-01)

const SPECS: RawSpec[] = [
  {
    id: 'builtin-uipt-pt5-challan',
    slug: 'uipt-pt5-challan',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'pt5', 'challan'],
    rawCode: uiptPt5ChallanCode,
  },
  {
    id: 'builtin-uipt-print-challan',
    slug: 'uipt-print-challan',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'pt5', 'print', 'challan'],
    rawCode: uiptPrintChallanCode,
  },
  {
    id: 'builtin-uipt-calc-tax',
    slug: 'uipt-calc-tax',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'tax', 'balance', 'bulk'],
    rawCode: uiptCalcTaxCode,
  },
  {
    id: 'builtin-uipt-menu-autoscroll',
    slug: 'uipt-menu-autoscroll',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'popover', 'scroll', 'ui'],
    rawCode: uiptMenuAutoscrollCode,
  },
  {
    id: 'builtin-uipt-auto-adjust-pt5',
    slug: 'uipt-auto-adjust-pt5',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'pt5', 'auto-adjust'],
    rawCode: uiptAutoAdjustPt5Code,
  },
  {
    id: 'builtin-sf-print-challan',
    slug: 'sf-print-challan',
    defaultEnabled: true,
    tags: ['excise', 'sf', 'print', 'challan'],
    rawCode: sfPrintChallanCode,
  },
  {
    id: 'builtin-sf-search-unissued',
    slug: 'sf-search-unissued',
    defaultEnabled: true,
    tags: ['excise', 'sf', 'unissued', 'challan'],
    rawCode: sfSearchUnissuedCode,
  },
  {
    id: 'builtin-uipt-add-property',
    slug: 'uipt-add-property',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'property', 'autofill'],
    rawCode: uiptAddPropertyCode,
  },
  {
    id: 'builtin-newproperty-submit',
    slug: 'newproperty-submit',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'newproperty', 'submit'],
    rawCode: newpropertySubmitCode,
  },
  {
    id: 'builtin-uipt-dc-value',
    slug: 'uipt-dc-value',
    defaultEnabled: true,
    tags: ['excise', 'uipt', 'dc-value', 'autofill'],
    rawCode: uiptDcValueCode,
  },
  {
    id: 'builtin-hipt-add-property',
    slug: 'hipt-add-property',
    defaultEnabled: false,
    tags: ['excise', 'punjab-highway', 'hipt', 'autofill'],
    rawCode: hiptAddPropertyCode,
  },
  {
    id: 'builtin-hipt-owner-occupier',
    slug: 'hipt-owner-occupier',
    defaultEnabled: false,
    tags: ['excise', 'punjab-highway', 'hipt', 'owner-occupier'],
    rawCode: hiptOwnerOccupierCode,
  },
  {
    id: 'builtin-pt10-combined',
    slug: 'pt10-combined-auto',
    defaultEnabled: false,
    tags: ['excise', 'pt10', 'combined', 'legacy'],
    rawCode: pt10CombinedCode,
  },
  {
    id: 'builtin-pt10-current',
    slug: 'pt10-current-auto',
    defaultEnabled: false,
    tags: ['excise', 'pt10', 'current', 'legacy'],
    rawCode: pt10CurrentCode,
  },
];

function normalizeCode(code: string): string {
  return code.replace(/\r\n/g, '\n').trim();
}

export const BUILTIN_PORTAL_ENTRIES: readonly BuiltinPortalScriptEntry[] = SPECS.map(
  (spec, index) => {
    const normalizedCode = normalizeCode(spec.rawCode) + '\n';
    const { metadata } = parseUserScript(normalizedCode);
    const script: UserScript = {
      id: spec.id,
      name: metadata.name,
      namespace: metadata.namespace || 'autobrow',
      version: metadata.version || '1.0.0',
      description: metadata.description,
      author: metadata.author,
      matches: [...(metadata.matches || [])],
      includes: [...(metadata.includes || [])],
      excludes: [...(metadata.excludes || [])],
      runAt: metadata.runAt || 'document-idle',
      grants: metadata.grants?.length ? [...metadata.grants] : ['none'],
      connects: metadata.connects?.length ? [...metadata.connects] : undefined,
      icon: metadata.icon,
      tags: Array.from(new Set([...(metadata.tags || []), ...spec.tags])),
      code: normalizedCode,
      enabled: spec.defaultEnabled,
      createdAt: BASE_TIMESTAMP + index * 1000,
      updatedAt: BASE_TIMESTAMP + index * 1000,
    };

    return {
      id: spec.id,
      slug: spec.slug,
      file: `builtin-scripts/${spec.slug}.user.js`,
      defaultEnabled: spec.defaultEnabled,
      tags: [...spec.tags],
      code: normalizedCode,
      script,
    };
  }
);

export const BUILTIN_PORTAL_SCRIPTS: UserScript[] = BUILTIN_PORTAL_ENTRIES.map(
  (entry) => entry.script
);

export const BUILTIN_PORTAL_SCRIPT_IDS: ReadonlySet<string> = new Set(
  BUILTIN_PORTAL_ENTRIES.map((entry) => entry.id)
);

const ENTRY_BY_ID = new Map<string, BuiltinPortalScriptEntry>(
  BUILTIN_PORTAL_ENTRIES.map((entry) => [entry.id, entry])
);

export function normalizeScriptName(name: string | undefined): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const ENTRY_BY_LEGACY_NAME = new Map<string, BuiltinPortalScriptEntry>(
  BUILTIN_PORTAL_ENTRIES.map((entry) => [normalizeScriptName(entry.script.name), entry])
);
const printChallanEntry = ENTRY_BY_ID.get('builtin-uipt-print-challan');
if (printChallanEntry) {
  ENTRY_BY_LEGACY_NAME.set(
    'uipt: print issued pt5 challan (by page + by pin)',
    printChallanEntry
  );
  ENTRY_BY_LEGACY_NAME.set(
    'uipt: print issued pt5 challan (by page + by pin + bulk 50)',
    printChallanEntry
  );
}

export function getBuiltinPortalEntry(id: string): BuiltinPortalScriptEntry | undefined {
  return ENTRY_BY_ID.get(id);
}

export function isBuiltinPortalScript(script: Pick<UserScript, 'id'>): boolean {
  return ENTRY_BY_ID.has(script.id);
}

export function isBuiltinPortalScriptUnmodified(
  script: Pick<UserScript, 'id' | 'code'>
): boolean {
  const entry = ENTRY_BY_ID.get(script.id);
  if (!entry || !script.code) return false;
  return normalizeCode(script.code) === normalizeCode(entry.code);
}

export function findBuiltinPortalEntryByLegacyName(
  name: string | undefined
): BuiltinPortalScriptEntry | undefined {
  if (!name) return undefined;
  return ENTRY_BY_LEGACY_NAME.get(normalizeScriptName(name));
}

export function compareScriptVersions(a: string | undefined, b: string | undefined): number {
  const parseParts = (v: string | undefined) =>
    String(v || '0')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const n = parseInt(part, 10);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
  const pa = parseParts(a);
  const pb = parseParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function hasLegacyThirdPartyNamespace(
  script: Pick<UserScript, 'namespace' | 'code'>
): boolean {
  return (
    script.namespace === 'http://tampermonkey.net/' ||
    script.namespace === 'Violentmonkey Scripts' ||
    /@namespace\s+(?:http:\/\/tampermonkey\.net\/|Violentmonkey Scripts)/i.test(
      script.code || ''
    )
  );
}

export function deduplicateBuiltinPortalScripts(
  input: UserScript[],
  options: { deletedMap?: Record<string, number> } = {}
): { scripts: UserScript[]; removedIds: string[]; changed: boolean } {
  const removedIds: string[] = [];
  let changed = false;

  const pickPreferred = (a: UserScript, b: UserScript, canonicalId?: string): number => {
    const verCmp = compareScriptVersions(a.version, b.version);
    if (verCmp !== 0) return verCmp > 0 ? -1 : 1;

    const aUpdated = a.updatedAt || 0;
    const bUpdated = b.updatedAt || 0;
    if (aUpdated !== bUpdated) return aUpdated > bUpdated ? -1 : 1;

    const aLegacy = hasLegacyThirdPartyNamespace(a) ? 1 : 0;
    const bLegacy = hasLegacyThirdPartyNamespace(b) ? 1 : 0;
    if (aLegacy !== bLegacy) return aLegacy - bLegacy;

    if (canonicalId) {
      const aCanon = a.id === canonicalId ? 0 : 1;
      const bCanon = b.id === canonicalId ? 0 : 1;
      if (aCanon !== bCanon) return aCanon - bCanon;

      const aUnmod = isBuiltinPortalScriptUnmodified({ id: canonicalId, code: a.code }) ? 0 : 1;
      const bUnmod = isBuiltinPortalScriptUnmodified({ id: canonicalId, code: b.code }) ? 0 : 1;
      if (aUnmod !== bUnmod) return aUnmod - bUnmod;
    }

    return 0;
  };

  // Pass 1: collapse any exact duplicate IDs
  const seenIdxById = new Map<string, number>();
  const working: UserScript[] = [];
  for (const s of input) {
    const prevIdx = seenIdxById.get(s.id);
    if (prevIdx === undefined) {
      seenIdxById.set(s.id, working.length);
      working.push(s);
    } else {
      changed = true;
      if (pickPreferred(s, working[prevIdx], s.id) < 0) {
        working[prevIdx] = s;
      }
    }
  }

  // Pass 2: collapse canonical + legacy/duplicate copies for each built-in portal script
  const deletedMap = options.deletedMap || {};
  for (const builtin of BUILTIN_PORTAL_SCRIPTS) {
    const indices: number[] = [];
    for (let i = 0; i < working.length; i++) {
      const s = working[i];
      if (
        s.id === builtin.id ||
        (!isBuiltinPortalScript(s) && findBuiltinPortalEntryByLegacyName(s.name)?.id === builtin.id)
      ) {
        indices.push(i);
      }
    }
    if (indices.length === 0) continue;
    if (indices.length === 1 && working[indices[0]].id === builtin.id) continue;

    if (indices.length === 1) {
      const single = working[indices[0]];
      const deletedAt = deletedMap[builtin.id];
      if (deletedAt !== undefined && (single.updatedAt || 0) < deletedAt) {
        continue;
      }
    }

    const candidates = indices.map((idx) => working[idx]);
    const sorted = [...candidates].sort((a, b) => pickPreferred(a, b, builtin.id));
    const winner = sorted[0];

    const canonicalCandidate = candidates.find((c) => c.id === builtin.id);
    const candidatesWithStateTs = candidates.filter((c) => (c.stateUpdatedAt || 0) > 0);
    let preservedEnabled: boolean;
    let preservedStateUpdatedAt: number | undefined;
    if (candidatesWithStateTs.length > 0) {
      const latestStateCandidate = [...candidatesWithStateTs].sort(
        (a, b) => (b.stateUpdatedAt || 0) - (a.stateUpdatedAt || 0)
      )[0];
      preservedEnabled = latestStateCandidate.enabled;
      preservedStateUpdatedAt = latestStateCandidate.stateUpdatedAt;
    } else {
      const mostRecentByTime = [...candidates].sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
      )[0];
      preservedEnabled = canonicalCandidate
        ? canonicalCandidate.enabled
        : mostRecentByTime.enabled;
      preservedStateUpdatedAt = undefined;
    }

    const positiveCreated = candidates
      .map((c) => c.createdAt)
      .filter((t): t is number => typeof t === 'number' && t > 0);
    const preservedCreatedAt =
      positiveCreated.length > 0 ? Math.min(...positiveCreated) : winner.createdAt;
    const maxUpdatedAt = Math.max(...candidates.map((c) => c.updatedAt || 0));

    const collapsed: UserScript = {
      ...winner,
      id: builtin.id,
      enabled: preservedEnabled,
      ...(preservedStateUpdatedAt ? { stateUpdatedAt: preservedStateUpdatedAt } : {}),
      createdAt: preservedCreatedAt,
      updatedAt: Math.max(winner.updatedAt || 0, maxUpdatedAt),
      builtinUserModified:
        winner.builtinUserModified !== undefined
          ? winner.builtinUserModified
          : !isBuiltinPortalScriptUnmodified({ id: builtin.id, code: winner.code }),
    };

    const canonicalIdxInWorking = indices.find((idx) => working[idx].id === builtin.id);
    const keepIdx = canonicalIdxInWorking !== undefined ? canonicalIdxInWorking : indices[0];
    working[keepIdx] = collapsed;

    for (const c of candidates) {
      if (c.id !== builtin.id) {
        removedIds.push(c.id);
      }
    }

    for (let i = indices.length - 1; i >= 0; i--) {
      if (indices[i] !== keepIdx) {
        working.splice(indices[i], 1);
      }
    }
    changed = true;
  }

  return {
    scripts: working,
    removedIds: Array.from(new Set(removedIds)),
    changed,
  };
}
