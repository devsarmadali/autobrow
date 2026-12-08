import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const sourceDir = path.join(rootDir, '.output', 'firefox-mv2');
const artifactsDir = path.join(rootDir, '.output', 'firefox-signed');

const apiKey = (process.env.AMO_JWT_ISSUER || '').trim();
const apiSecret = (process.env.AMO_JWT_SECRET || '').trim();

if (!apiKey || !apiSecret) {
  console.error('\n[Autobrow] Missing Mozilla AMO API credentials for unlisted .xpi signing.');
  console.error('  1. Generate free keys at: https://addons.mozilla.org/developers/addon/api/key/');
  console.error('  2. Set environment variables (optionally set FIREFOX_EXTENSION_ID for a globally unique ID):');
  console.error('     $env:AMO_JWT_ISSUER="user:..."');
  console.error('     $env:AMO_JWT_SECRET="..."');
  console.error('     npm run sign:firefox\n');
  process.exit(1);
}

if (!fs.existsSync(path.join(sourceDir, 'manifest.json'))) {
  console.error(`[Autobrow] Missing Firefox build directory: ${sourceDir}. Run "npm run build:firefox" first.`);
  process.exit(1);
}

fs.mkdirSync(artifactsDir, { recursive: true });

const result = spawnSync(
  'npx',
  [
    '--yes',
    'web-ext',
    'sign',
    `--source-dir=${sourceDir}`,
    `--artifacts-dir=${artifactsDir}`,
    '--channel=unlisted',
    `--api-key=${apiKey}`,
    `--api-secret=${apiSecret}`,
  ],
  { stdio: 'inherit', shell: true }
);

process.exit(result.status ?? 1);
