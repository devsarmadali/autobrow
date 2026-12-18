import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'zlib';
import {
  buildScriptsJsonExport,
  buildScriptsZipBytes,
  computeCrc32,
  createZipBytes,
  mergeImportedScripts,
  parseImportedScriptFiles,
  readZipTextEntries,
} from '../src/utils/script-archive';
import { INITIAL_SCRIPTS } from '../src/utils/storage';
import { UserScript } from '../src/types/script';

function buildDeflateZip(files: Array<{ name: string; content: string }>): ArrayBuffer {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const plain = enc.encode(f.content);
    const compressed = new Uint8Array(deflateRawSync(plain));
    const crc = computeCrc32(plain);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true); // DEFLATE method 8
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, plain.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, compressed);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, plain.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centralParts.push(cd);

    offset += lh.length + compressed.length;
  }

  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + 22);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of centralParts) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out.buffer;
}

describe('Script Archive (Bulk ZIP/JSON/Multi-File Import & Export)', () => {
  const sampleScripts: UserScript[] = [
    {
      id: 'script_vm_a',
      name: 'UIPT: DC Value › Check',
      version: '1.9.0',
      namespace: 'http://tampermonkey.net/',
      matches: ['http://116.0.52.52:82/DCValue/*'],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['none'],
      enabled: true,
      createdAt: 100,
      updatedAt: 100,
      code: `// ==UserScript==\n// @name         UIPT: DC Value › Check\n// @namespace    http://tampermonkey.net/\n// @match        http://116.0.52.52:82/DCValue/*\n// @grant        none\n// ==/UserScript==\nconsole.log("“Unicode › test”");`,
    },
    {
      id: 'script_vm_b',
      name: 'UIPT: Add Property',
      version: '1.1.0',
      namespace: 'http://tampermonkey.net/',
      matches: [],
      includes: ['http://116.0.52.52:82/Property/AddProperty*'],
      excludes: [],
      runAt: 'document-idle',
      grants: ['none'],
      enabled: true,
      createdAt: 100,
      updatedAt: 100,
      code: `// ==UserScript==\n// @name         UIPT: Add Property\n// @namespace    http://tampermonkey.net/\n// @include      http://116.0.52.52:82/Property/AddProperty*\n// @grant        none\n// ==/UserScript==\nconsole.log("add");`,
    },
  ];

  it('round-trips STORE ZIP archives with Unicode content cleanly', async () => {
    const zipBytes = buildScriptsZipBytes(sampleScripts, '1.6.3');
    const copy = new Uint8Array(zipBytes.byteLength);
    copy.set(zipBytes);
    const entries = await readZipTextEntries(copy.buffer);

    expect(entries.length).toBe(3);
    expect(entries.some((e) => e.name.endsWith('.user.js'))).toBe(true);
    expect(entries.some((e) => e.name === 'autobrow-scripts.json')).toBe(true);
    const unicodeEntry = entries.find((e) => e.content.includes('“Unicode › test”'));
    expect(unicodeEntry).toBeTruthy();
  });

  it('parses DEFLATE-compressed Violentmonkey ZIP exports and Tampermonkey/Autobrow JSON bundles', async () => {
    const deflateBuf = buildDeflateZip([
      {
        name: 'scripts/UIPT_DC_Value.user.js',
        content: `\uFEFF${sampleScripts[0].code}`,
      },
      {
        name: 'scripts/UIPT_Add_Property.user.js',
        content: sampleScripts[1].code,
      },
    ]);

    const zipRes = await parseImportedScriptFiles([
      { name: 'violentmonkey-backup.zip', arrayBuffer: deflateBuf },
    ]);
    expect(zipRes.errors).toEqual([]);
    expect(zipRes.scripts.length).toBe(2);
    expect(zipRes.scripts[1].includes).toEqual(['http://116.0.52.52:82/Property/AddProperty*']);

    const tmJson = JSON.stringify({
      scripts: [
        {
          name: 'TM Script',
          source: `// ==UserScript==\n// @name TM Script\n// @match https://example.com/*\n// ==/UserScript==\nconsole.log(1);`,
          enabled: true,
        },
      ],
    });
    const abJson = buildScriptsJsonExport([INITIAL_SCRIPTS[0], sampleScripts[0]], '1.6.3');

    const multiRes = await parseImportedScriptFiles([
      { name: 'tm.json', text: tmJson },
      { name: 'ab.json', text: abJson },
      { name: 'single.user.js', text: sampleScripts[1].code },
    ]);

    expect(multiRes.errors).toEqual([]);
    expect(multiRes.singleUserJsMode).toBe(false);
    // Built-in starter template INITIAL_SCRIPTS[0] skipped from bundle; 3 custom scripts parsed
    expect(multiRes.scripts.length).toBe(3);
  });

  it('deduplicates imported scripts against existing entries by id or name+namespace', () => {
    const existing: UserScript[] = [
      INITIAL_SCRIPTS[0],
      {
        ...sampleScripts[0],
        id: 'existing_id_1',
        updatedAt: 50,
      },
    ];

    const incoming: UserScript[] = [
      {
        ...sampleScripts[0],
        id: 'new_random_id',
        code: `${sampleScripts[0].code}\n// updated`,
      },
      sampleScripts[1],
    ];

    const merged = mergeImportedScripts(existing, incoming);
    expect(merged.updatedCount).toBe(1);
    expect(merged.addedCount).toBe(1);
    expect(merged.mergedToSave[0].id).toBe('existing_id_1');
    expect(merged.mergedToSave[0].code).toContain('// updated');
    expect(merged.mergedToSave[1].id).toBe('script_vm_b');
  });

  it('updates canonical built-in portal scripts in-place across mismatched namespaces and collapses same-batch duplicates', () => {
    const existingBuiltin: UserScript = {
      id: 'builtin-uipt-pt5-challan',
      name: 'UIPT: Issue PT5 Challan Bulk + PIN-wise',
      namespace: 'autobrow',
      version: '2.0.2',
      matches: ['http://116.0.52.52:82/Property/SearchPropertyETI*'],
      includes: [],
      excludes: [],
      runAt: 'document-idle',
      grants: ['none'],
      enabled: false,
      createdAt: 100,
      updatedAt: 100,
      code: '// v2.0.2',
    };

    const batchOlder: UserScript = {
      ...existingBuiltin,
      id: 'script_rand_1',
      namespace: 'http://tampermonkey.net/',
      version: '2.0.3',
      enabled: true,
      code: '// v2.0.3',
    };

    const batchNewer: UserScript = {
      ...existingBuiltin,
      id: 'script_rand_2',
      namespace: '',
      version: '2.0.4',
      enabled: true,
      code: '// v2.0.4',
    };

    const merged = mergeImportedScripts([existingBuiltin], [batchOlder, batchNewer]);
    expect(merged.updatedCount).toBe(1);
    expect(merged.addedCount).toBe(0);
    expect(merged.mergedToSave.length).toBe(1);
    expect(merged.mergedToSave[0].id).toBe('builtin-uipt-pt5-challan');
    expect(merged.mergedToSave[0].version).toBe('2.0.4');
    expect(merged.mergedToSave[0].enabled).toBe(false);
    expect(merged.mergedToSave[0].code).toBe('// v2.0.4');
  });

  it('writes single STORE entry ZIP cleanly', async () => {
    const bytes = createZipBytes([{ name: 'hello.txt', content: 'world' }]);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const out = await readZipTextEntries(copy.buffer);
    expect(out).toEqual([{ name: 'hello.txt', content: 'world' }]);
  });
});
