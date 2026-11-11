import { describe, it, expect } from 'vitest';
import { parseUserScript, generateMetadataHeader, updateCodeWithMetadata } from '../src/utils/parser';

describe('Userscript Metadata Parser & Generator', () => {
  const sampleScript = `// ==UserScript==
// @name         Form Auto-Filler Pro
// @namespace    autobrow
// @version      2.1.0
// @description  Automates complex inputs
// @author       Dev User
// @match        https://*.example.com/*
// @match        https://*.workday.com/*
// @exclude      https://*.example.com/logout
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @tag          automation
// @tag          forms
// ==/UserScript==

console.log('Execution start');
`;

  it('correctly parses all metadata directives', () => {
    const { metadata } = parseUserScript(sampleScript);

    expect(metadata.name).toBe('Form Auto-Filler Pro');
    expect(metadata.namespace).toBe('autobrow');
    expect(metadata.version).toBe('2.1.0');
    expect(metadata.description).toBe('Automates complex inputs');
    expect(metadata.author).toBe('Dev User');
    expect(metadata.matches).toEqual(['https://*.example.com/*', 'https://*.workday.com/*']);
    expect(metadata.excludes).toEqual(['https://*.example.com/logout']);
    expect(metadata.runAt).toBe('document-idle');
    expect(metadata.grants).toEqual(['GM_xmlhttpRequest', 'GM_setValue']);
    expect(metadata.tags).toEqual(['automation', 'forms']);
  });

  it('generates standard metadata header string', () => {
    const { metadata } = parseUserScript(sampleScript);
    const generated = generateMetadataHeader(metadata);

    expect(generated).toContain('// ==UserScript==');
    expect(generated).toContain('// @name         Form Auto-Filler Pro');
    expect(generated).toContain('// @version      2.1.0');
    expect(generated).toContain('// @match        https://*.example.com/*');
    expect(generated).toContain('// @grant        GM_xmlhttpRequest');
    expect(generated).toContain('// ==/UserScript==');
  });

  it('updates existing code with new metadata cleanly', () => {
    const { metadata } = parseUserScript(sampleScript);
    metadata.version = '2.2.0';
    metadata.name = 'Updated Auto-Filler';

    const updated = updateCodeWithMetadata(sampleScript, metadata);
    expect(updated).toContain('// @version      2.2.0');
    expect(updated).toContain('// @name         Updated Auto-Filler');
    expect(updated).toContain("console.log('Execution start');");
  });
});
