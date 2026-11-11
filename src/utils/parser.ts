import { ScriptMetadata, RunAt } from '../types/script';

/**
 * Parses a userscript file content, extracting its metadata block and clean code.
 */
export function parseUserScript(rawCode: string): { metadata: ScriptMetadata; cleanCode: string } {
  const metadata: ScriptMetadata = {
    name: 'Untitled Script',
    version: '1.0.0',
    matches: [],
    includes: [],
    excludes: [],
    runAt: 'document-idle',
    grants: ['none'],
    tags: [],
  };

  const headerRegex = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/;
  const match = rawCode.match(headerRegex);

  if (!match) {
    return {
      metadata,
      cleanCode: rawCode,
    };
  }

  const headerContent = match[1];
  const lines = headerContent.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('//')) continue;

    const directiveMatch = line.match(/^\/\/\s*@([\w-]+)(?:\s+(.*))?$/);
    if (!directiveMatch) continue;

    const key = directiveMatch[1];
    const value = (directiveMatch[2] || '').trim();

    switch (key.toLowerCase()) {
      case 'name':
        metadata.name = value || 'Untitled Script';
        break;
      case 'namespace':
        metadata.namespace = value;
        break;
      case 'version':
        metadata.version = value || '1.0.0';
        break;
      case 'description':
        metadata.description = value;
        break;
      case 'author':
        metadata.author = value;
        break;
      case 'match':
        if (value) metadata.matches.push(value);
        break;
      case 'include':
        if (value) metadata.includes.push(value);
        break;
      case 'exclude':
        if (value) metadata.excludes.push(value);
        break;
      case 'run-at':
        if (['document-start', 'document-body', 'document-end', 'document-idle'].includes(value)) {
          metadata.runAt = value as RunAt;
        }
        break;
      case 'grant':
        if (value) {
          // If we had the default ['none'] and got a real grant, replace it
          if (metadata.grants.length === 1 && metadata.grants[0] === 'none' && value !== 'none') {
            metadata.grants = [value];
          } else if (!metadata.grants.includes(value)) {
            metadata.grants.push(value);
          }
        }
        break;
      case 'connect':
        if (value) {
          if (!metadata.connects) metadata.connects = [];
          if (!metadata.connects.includes(value)) {
            metadata.connects.push(value);
          }
        }
        break;
      case 'icon':
        metadata.icon = value;
        break;
      case 'homepage':
      case 'homepageurl':
        metadata.homepage = value;
        break;
      case 'downloadurl':
        metadata.downloadURL = value;
        break;
      case 'updateurl':
        metadata.updateURL = value;
        break;
      case 'tag':
        if (value) metadata.tags?.push(value);
        break;
    }
  }

  // Ensure fallback if no matches or includes were defined
  if (metadata.matches.length === 0 && metadata.includes.length === 0) {
    metadata.matches = ['<all_urls>'];
  }

  return {
    metadata,
    cleanCode: rawCode,
  };
}

/**
 * Serializes metadata object back into standard ==UserScript== header string.
 */
export function generateMetadataHeader(metadata: ScriptMetadata): string {
  const lines: string[] = ['// ==UserScript=='];

  lines.push(`// @name         ${metadata.name || 'Untitled Script'}`);
  if (metadata.namespace) lines.push(`// @namespace    ${metadata.namespace}`);
  lines.push(`// @version      ${metadata.version || '1.0.0'}`);
  if (metadata.description) lines.push(`// @description  ${metadata.description}`);
  if (metadata.author) lines.push(`// @author       ${metadata.author}`);
  if (metadata.icon) lines.push(`// @icon         ${metadata.icon}`);

  for (const match of metadata.matches) {
    lines.push(`// @match        ${match}`);
  }
  for (const include of metadata.includes) {
    lines.push(`// @include      ${include}`);
  }
  for (const exclude of metadata.excludes) {
    lines.push(`// @exclude      ${exclude}`);
  }

  lines.push(`// @run-at       ${metadata.runAt || 'document-idle'}`);

  for (const grant of metadata.grants) {
    lines.push(`// @grant        ${grant}`);
  }

  if (metadata.connects && metadata.connects.length > 0) {
    for (const connect of metadata.connects) {
      lines.push(`// @connect      ${connect}`);
    }
  }

  if (metadata.tags && metadata.tags.length > 0) {
    for (const tag of metadata.tags) {
      lines.push(`// @tag          ${tag}`);
    }
  }

  lines.push('// ==/UserScript==\n');
  return lines.join('\n');
}

/**
 * Replaces or prepends the metadata header in existing code.
 */
export function updateCodeWithMetadata(rawCode: string, metadata: ScriptMetadata): string {
  const newHeader = generateMetadataHeader(metadata);
  const headerRegex = /\/\/\s*==UserScript==[\s\S]*?\/\/\s*==\/UserScript==\s*\n?/;
  if (headerRegex.test(rawCode)) {
    return rawCode.replace(headerRegex, newHeader);
  } else {
    return `${newHeader}\n${rawCode}`;
  }
}
