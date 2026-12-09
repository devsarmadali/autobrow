import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
// @ts-ignore ESM helper script without .d.ts
import { buildFirefoxUpdateManifest, computeSha256UpdateHash } from '../scripts/generate-firefox-updates.mjs';
// @ts-ignore ESM helper script without .d.ts
import { createAmoJwt, extractSignedFileInfo } from '../scripts/sign-firefox.mjs';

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

  it('creates valid HS256 AMO JWT tokens and extracts signed XPI file metadata cleanly', () => {
    const token = createAmoJwt('user:123:456', 'secret-key-xyz', 1_700_000_000);
    const parts = token.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const expectedSig = crypto
      .createHmac('sha256', 'secret-key-xyz')
      .update(`${parts[0]}.${parts[1]}`)
      .digest('base64url');

    expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(payload.iss).toBe('user:123:456');
    expect(payload.iat).toBe(1_700_000_000);
    expect(payload.exp).toBe(1_700_000_300);
    expect(typeof payload.jti).toBe('string');
    expect(parts[2]).toBe(expectedSig);

    expect(
      extractSignedFileInfo({
        file: {
          status: 'public',
          url: 'https://addons.mozilla.org/api/v5/file/999999/autobrow-1.4.5.xpi',
        },
      })
    ).toEqual({
      status: 'public',
      url: 'https://addons.mozilla.org/api/v5/file/999999/autobrow-1.4.5.xpi',
      filename: 'autobrow-1.4.5.xpi',
    });

    expect(extractSignedFileInfo({})).toBeNull();
  });
});
