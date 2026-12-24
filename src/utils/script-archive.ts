import { UserScript } from '../types/script';
import { parseUserScript } from './parser';
import { isStarterTemplateScript } from './storage';
import {
  compareScriptVersions,
  findBuiltinPortalEntryByLegacyName,
  getBuiltinPortalEntry,
  isBuiltinPortalScript,
  normalizeScriptName,
} from './builtin-portal-scripts';

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  content: string | Uint8Array;
}

/**
 * Creates a standard PKZIP archive (STORE method 0, UTF-8 names) with zero external dependencies.
 */
export function createZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = UTF8_ENCODER.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string' ? UTF8_ENCODER.encode(entry.content) : entry.content;
    const crc = computeCrc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE compression
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra len
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cv.setUint16(10, 0, true); // STORE compression
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

export function createZipBlob(entries: ZipEntryInput[]): Blob {
  const bytes = createZipBytes(entries);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/zip' });
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DEFLATE ZIP decompression is not supported in this runtime.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(copy).catch(() => {});
  writer.close().catch(() => {});
  const outBuf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(outBuf);
}

/**
 * Extracts text files from a `.zip` archive (supports both STORE method 0 and DEFLATE method 8,
 * including standard Violentmonkey & Tampermonkey ZIP backups).
 */
export async function readZipTextEntries(
  buffer: ArrayBuffer
): Promise<Array<{ name: string; content: string }>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of archive
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const results: Array<{ name: string; content: string }> = [];

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const fileNameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);

    const fileName = UTF8_DECODER.decode(
      bytes.subarray(cdOffset + 46, cdOffset + 46 + fileNameLen)
    );
    cdOffset += 46 + fileNameLen + extraLen + commentLen;

    // Skip directories and OSX resource fork metadata
    if (fileName.endsWith('/') || fileName.startsWith('__MACOSX/')) {
      continue;
    }

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let plainBytes: Uint8Array;
    if (method === 0) {
      plainBytes = rawSlice;
    } else if (method === 8) {
      plainBytes = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }

    const content = UTF8_DECODER.decode(plainBytes).replace(/^\uFEFF/, '');
    results.push({ name: fileName, content });
  }

  return results;
}

export function buildScriptsJsonExport(scripts: UserScript[], version: string): string {
  return JSON.stringify(
    {
      app: 'Autobrow',
      version,
      timestamp: Date.now(),
      exportDate: new Date().toISOString(),
      scripts,
    },
    null,
    2
  );
}

export function buildScriptsZipBytes(scripts: UserScript[], version: string): Uint8Array {
  const usedNames = new Set<string>();
  const entries: ZipEntryInput[] = [];

  for (const script of scripts) {
    const base =
      (script.name || 'script')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'script';
    let candidate = `${base}.user.js`;
    let n = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_${n}.user.js`;
      n += 1;
    }
    usedNames.add(candidate);
    entries.push({ name: candidate, content: script.code || '' });
  }

  entries.push({
    name: 'autobrow-scripts.json',
    content: buildScriptsJsonExport(scripts, version),
  });

  return createZipBytes(entries);
}

export function buildScriptsZipBlob(scripts: UserScript[], version: string): Blob {
  const bytes = buildScriptsZipBytes(scripts, version);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/zip' });
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeImportedScriptObject(raw: any): UserScript | null {
  if (!raw || typeof raw !== 'object') return null;

  const code =
    typeof raw.code === 'string'
      ? raw.code
      : typeof raw.source === 'string'
        ? raw.source
        : typeof raw.customCode === 'string'
          ? raw.customCode
          : '';

  if (!code && !raw.name) return null;

  const { metadata } = code ? parseUserScript(code) : { metadata: undefined };
  const now = Date.now();

  const matches =
    Array.isArray(raw.matches) && raw.matches.length > 0
      ? raw.matches.filter((m: any) => typeof m === 'string' && m.trim())
      : metadata?.matches || [];
  const includes =
    Array.isArray(raw.includes) && raw.includes.length > 0
      ? raw.includes.filter((m: any) => typeof m === 'string' && m.trim())
      : metadata?.includes || [];
  const excludes =
    Array.isArray(raw.excludes) && raw.excludes.length > 0
      ? raw.excludes.filter((m: any) => typeof m === 'string' && m.trim())
      : metadata?.excludes || [];
  const grants =
    Array.isArray(raw.grants) && raw.grants.length > 0
      ? raw.grants.filter((m: any) => typeof m === 'string' && m.trim())
      : metadata?.grants || ['none'];

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : 'script_' + Math.random().toString(36).slice(2, 10),
    name: (typeof raw.name === 'string' && raw.name.trim()) || metadata?.name || 'Untitled Script',
    namespace:
      (typeof raw.namespace === 'string' && raw.namespace.trim()) || metadata?.namespace,
    version: (typeof raw.version === 'string' && raw.version.trim()) || metadata?.version || '1.0.0',
    description:
      (typeof raw.description === 'string' && raw.description) || metadata?.description,
    author: (typeof raw.author === 'string' && raw.author) || metadata?.author,
    matches: matches.length === 0 && includes.length === 0 ? ['<all_urls>'] : matches,
    includes,
    excludes,
    runAt: raw.runAt || metadata?.runAt || 'document-idle',
    grants,
    connects: raw.connects || metadata?.connects,
    icon: raw.icon || metadata?.icon,
    homepage: raw.homepage || metadata?.homepage,
    downloadURL: raw.downloadURL || metadata?.downloadURL,
    updateURL: raw.updateURL || metadata?.updateURL,
    tags: Array.isArray(raw.tags) ? raw.tags : metadata?.tags || [],
    code: stripBom(code),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    ...(typeof raw.stateUpdatedAt === 'number' ? { stateUpdatedAt: raw.stateUpdatedAt } : {}),
    ...(typeof raw.macroWorkflowId === 'string' && raw.macroWorkflowId.trim()
      ? { macroWorkflowId: raw.macroWorkflowId.trim() }
      : {}),
    ...(Array.isArray(raw.recordedSteps) && raw.recordedSteps.length > 0
      ? { recordedSteps: raw.recordedSteps }
      : {}),
  };
}

function parseJsonScriptBundle(jsonText: string): {
  scripts: UserScript[];
  fromBundle: boolean;
} {
  const parsed = JSON.parse(stripBom(jsonText));
  const candidates: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.scripts)
      ? parsed.scripts
      : [];

  const scripts: UserScript[] = [];
  for (const item of candidates) {
    const normalized = normalizeImportedScriptObject(item);
    if (normalized) {
      scripts.push(normalized);
    }
  }
  return { scripts, fromBundle: true };
}

function parseUserScriptText(text: string, fallbackName?: string): UserScript {
  const cleanText = stripBom(text);
  const { metadata } = parseUserScript(cleanText);
  const now = Date.now();
  const baseName =
    metadata.name && metadata.name !== 'Untitled Script'
      ? metadata.name
      : (fallbackName || 'Imported Script').replace(/\.(user\.)?js$/i, '');

  return {
    id: 'script_' + Math.random().toString(36).slice(2, 10),
    ...metadata,
    name: baseName,
    code: cleanText,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
}

export interface ImportedFileInput {
  name: string;
  text?: string;
  arrayBuffer?: ArrayBuffer;
}

export interface BulkImportParseResult {
  scripts: UserScript[];
  errors: string[];
  singleUserJsMode: boolean;
}

/**
 * Parses one or multiple `.user.js`, `.js`, `.json` (Autobrow/Tampermonkey), or `.zip`
 * (Autobrow/Violentmonkey) script files into normalized `UserScript` entries.
 */
export async function parseImportedScriptFiles(
  files: ImportedFileInput[]
): Promise<BulkImportParseResult> {
  const scripts: UserScript[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const lowerName = (file.name || '').toLowerCase();
    try {
      if (lowerName.endsWith('.zip')) {
        if (!file.arrayBuffer) {
          errors.push(`${file.name}: Missing binary ZIP content.`);
          continue;
        }
        const entries = await readZipTextEntries(file.arrayBuffer);
        const jsEntries = entries.filter((e) => /\.js$/i.test(e.name));
        if (jsEntries.length > 0) {
          for (const entry of jsEntries) {
            scripts.push(parseUserScriptText(entry.content, entry.name.split('/').pop()));
          }
        } else {
          const jsonEntries = entries.filter((e) => /\.json$/i.test(e.name));
          if (jsonEntries.length === 0) {
            errors.push(`${file.name}: No .user.js or .json script files found in ZIP.`);
            continue;
          }
          for (const entry of jsonEntries) {
            const { scripts: bundleScripts } = parseJsonScriptBundle(entry.content);
            for (const s of bundleScripts) {
              if (!isStarterTemplateScript(s)) scripts.push(s);
            }
          }
        }
      } else if (lowerName.endsWith('.json')) {
        const text =
          file.text ??
          (file.arrayBuffer ? UTF8_DECODER.decode(new Uint8Array(file.arrayBuffer)) : '');
        const { scripts: bundleScripts } = parseJsonScriptBundle(text);
        if (bundleScripts.length === 0) {
          errors.push(`${file.name}: No scripts found in JSON file.`);
        } else {
          for (const s of bundleScripts) {
            if (!isStarterTemplateScript(s)) scripts.push(s);
          }
        }
      } else {
        const text =
          file.text ??
          (file.arrayBuffer ? UTF8_DECODER.decode(new Uint8Array(file.arrayBuffer)) : '');
        if (!text.trim()) {
          errors.push(`${file.name}: File is empty.`);
          continue;
        }
        scripts.push(parseUserScriptText(text, file.name));
      }
    } catch (err: any) {
      errors.push(`${file.name}: ${err?.message || 'Failed to parse file'}`);
    }
  }

  const singleUserJsMode =
    files.length === 1 &&
    !/\.(json|zip)$/i.test(files[0].name || '') &&
    scripts.length === 1 &&
    errors.length === 0;

  return { scripts, errors, singleUserJsMode };
}

/**
 * Deduplicates imported scripts against existing installed scripts by ID, canonical built-in
 * portal match, or (name + namespace), preserving existing script IDs on updates and collapsing
 * duplicate entries within the same import batch.
 */
export function mergeImportedScripts(
  existing: UserScript[],
  imported: UserScript[]
): { mergedToSave: UserScript[]; addedCount: number; updatedCount: number } {
  const byId = new Map<string, UserScript>();
  const byNameNs = new Map<string, UserScript>();
  const byBuiltinId = new Map<string, UserScript>();
  const mergedIndexById = new Map<string, number>();
  const fromBatchIds = new Set<string>();

  const makeNameKey = (s: Pick<UserScript, 'name' | 'namespace'>) =>
    `${normalizeScriptName(s.name)}::${(s.namespace || '').trim().toLowerCase()}`;

  for (const s of existing) {
    byId.set(s.id, s);
    const builtinMatch = isBuiltinPortalScript(s)
      ? getBuiltinPortalEntry(s.id)
      : findBuiltinPortalEntryByLegacyName(s.name);
    if (builtinMatch) {
      const prev = byBuiltinId.get(builtinMatch.id);
      if (
        !prev ||
        s.id === builtinMatch.id ||
        compareScriptVersions(s.version, prev.version) > 0
      ) {
        byBuiltinId.set(builtinMatch.id, s);
      }
    }
    if (!isStarterTemplateScript(s)) {
      byNameNs.set(makeNameKey(s), s);
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  const mergedToSave: UserScript[] = [];

  for (const raw of imported) {
    const builtinEntry = isBuiltinPortalScript(raw)
      ? getBuiltinPortalEntry(raw.id)
      : findBuiltinPortalEntryByLegacyName(raw.name);
    const matchById = byId.get(raw.id);
    const matchByBuiltin = builtinEntry ? byBuiltinId.get(builtinEntry.id) : undefined;
    const matchByName = byNameNs.get(makeNameKey(raw));
    const existingMatch = matchById || matchByBuiltin || matchByName;
    const targetId = builtinEntry ? builtinEntry.id : existingMatch ? existingMatch.id : raw.id;

    if (existingMatch) {
      const incomingStateTs = raw.stateUpdatedAt || 0;
      const existingStateTs = existingMatch.stateUpdatedAt || existingMatch.updatedAt || 0;
      const shouldTakeIncomingState =
        incomingStateTs > 0 && incomingStateTs > existingStateTs;
      const preservedEnabled = shouldTakeIncomingState ? raw.enabled : existingMatch.enabled;
      const preservedStateUpdatedAt = shouldTakeIncomingState
        ? raw.stateUpdatedAt
        : existingMatch.stateUpdatedAt;

      if (fromBatchIds.has(targetId)) {
        if (compareScriptVersions(raw.version, existingMatch.version) >= 0) {
          const updated: UserScript = {
            ...raw,
            id: targetId,
            enabled: preservedEnabled,
            ...(preservedStateUpdatedAt ? { stateUpdatedAt: preservedStateUpdatedAt } : {}),
            createdAt: existingMatch.createdAt || raw.createdAt,
            updatedAt: Date.now(),
          };
          const idx = mergedIndexById.get(targetId);
          if (idx !== undefined) mergedToSave[idx] = updated;
          byId.set(targetId, updated);
          byNameNs.set(makeNameKey(updated), updated);
          if (builtinEntry) byBuiltinId.set(builtinEntry.id, updated);
        }
        continue;
      }

      const updated: UserScript = {
        ...raw,
        id: targetId,
        enabled: preservedEnabled,
        ...(preservedStateUpdatedAt ? { stateUpdatedAt: preservedStateUpdatedAt } : {}),
        createdAt: existingMatch.createdAt || raw.createdAt,
        updatedAt: Date.now(),
      };
      byId.set(updated.id, updated);
      byNameNs.set(makeNameKey(updated), updated);
      if (builtinEntry) byBuiltinId.set(builtinEntry.id, updated);
      mergedIndexById.set(updated.id, mergedToSave.length);
      mergedToSave.push(updated);
      fromBatchIds.add(updated.id);
      updatedCount += 1;
    } else {
      const entry: UserScript = { ...raw, id: targetId };
      byId.set(entry.id, entry);
      byNameNs.set(makeNameKey(entry), entry);
      if (builtinEntry) byBuiltinId.set(builtinEntry.id, entry);
      mergedIndexById.set(entry.id, mergedToSave.length);
      mergedToSave.push(entry);
      fromBatchIds.add(entry.id);
      addedCount += 1;
    }
  }

  return { mergedToSave, addedCount, updatedCount };
}
