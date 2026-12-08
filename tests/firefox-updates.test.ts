import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
// @ts-ignore ESM helper script without .d.ts
import { buildFirefoxUpdateManifest, computeSha256UpdateHash } from '../scripts/generate-firefox-updates.mjs';

describe('Firefox Self-Hosted Update Manifest Generator (updates.json)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  function createTempXpi(contents: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autobrow-xpi-test-'));
    tempDirs.push(dir);
    const xpiPath = path.join(dir, 'autobrow-1.4.4.xpi');
    fs.writeFileSync(xpiPath, contents, 'utf8');
    return xpiPath;
  }

  it('computes exact sha256 update_hash and emits Mozilla updates.json schema', () => {
    const payload = 'mock-signed-xpi-binary-payload';
    const xpiPath = createTempXpi(payload);
    const expectedDigest = crypto.createHash('sha256').update(payload, 'utf8').digest('hex');

    expect(computeSha256UpdateHash(xpiPath)).toBe(`sha256:${expectedDigest}`);

    const manifest = buildFirefoxUpdateManifest({
      addonId: 'autobrow@example.com',
      version: '1.4.4',
      updateLink: 'https://github.com/acme/autobrow/releases/download/v1.4.4/autobrow-1.4.4.xpi',
      xpiPath,
    });

    expect(manifest).toEqual({
      addons: {
        'autobrow@example.com': {
          updates: [
            {
              version: '1.4.4',
              update_link: 'https://github.com/acme/autobrow/releases/download/v1.4.4/autobrow-1.4.4.xpi',
              update_hash: `sha256:${expectedDigest}`,
              applications: {
                gecko: { strict_min_version: '140.0' },
                gecko_android: { strict_min_version: '142.0' },
              },
            },
          ],
        },
      },
    });
  });

  it('preserves prior versions while upserting matching version entries and rejecting non-HTTPS URLs', () => {
    const xpiPath = createTempXpi('new-version-bytes');
    const existing = {
      addons: {
        'autobrow@example.com': {
          updates: [
            { version: '1.4.3', update_link: 'https://github.com/acme/autobrow/releases/download/v1.4.3/a.xpi', update_hash: 'sha256:111' },
            { version: '1.4.4', update_link: 'https://github.com/acme/autobrow/releases/download/v1.4.4/old.xpi', update_hash: 'sha256:old' },
          ],
        },
      },
    };

    const updated = buildFirefoxUpdateManifest({
      addonId: 'autobrow@example.com',
      version: '1.4.4',
      updateLink: 'https://github.com/acme/autobrow/releases/download/v1.4.4/new.xpi',
      xpiPath,
      existingManifest: existing,
    });

    const entries = updated.addons['autobrow@example.com'].updates;
    expect(entries).toHaveLength(2);
    expect(entries[0].version).toBe('1.4.3');
    expect(entries[1].update_link).toBe('https://github.com/acme/autobrow/releases/download/v1.4.4/new.xpi');

    expect(() =>
      buildFirefoxUpdateManifest({
        addonId: 'autobrow@example.com',
        version: '1.4.5',
        updateLink: 'http://insecure.example.com/a.xpi',
        xpiPath,
      })
    ).toThrow(/HTTPS/);
  });
});
