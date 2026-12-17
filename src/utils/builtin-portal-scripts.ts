import { UserScript } from '../types/script';
import { parseUserScript } from './parser';

import pt10CombinedCode from '../builtin-scripts/pt10-combined-auto.user.js?raw';
import pt10CurrentCode from '../builtin-scripts/pt10-current-auto.user.js?raw';
import uiptPt5ChallanCode from '../builtin-scripts/uipt-pt5-challan.user.js?raw';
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

const ENTRY_BY_LEGACY_NAME = new Map<string, BuiltinPortalScriptEntry>(
  BUILTIN_PORTAL_ENTRIES.map((entry) => [entry.script.name.trim().toLowerCase(), entry])
);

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
  return ENTRY_BY_LEGACY_NAME.get(name.trim().toLowerCase());
}
