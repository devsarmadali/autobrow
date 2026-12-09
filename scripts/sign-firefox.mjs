import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const AMO_API_BASE = 'https://addons.mozilla.org/api/v5';

/**
 * Generates an HS256 JWT token for Mozilla AMO API v5 authentication.
 */
export function createAmoJwt(apiKey, apiSecret, nowSec = Math.floor(Date.now() / 1000)) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: apiKey,
      jti: crypto.randomBytes(16).toString('hex'),
      iat: nowSec,
      exp: nowSec + 300,
    })
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = crypto.createHmac('sha256', apiSecret).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

/**
 * Extracts signed XPI file metadata from an AMO API v5 version object.
 */
export function extractSignedFileInfo(versionData) {
  const fileObj =
    versionData?.file ||
    (Array.isArray(versionData?.files) && versionData.files.length > 0 ? versionData.files[0] : null);
  if (!fileObj) return null;

  const url = typeof fileObj.url === 'string' ? fileObj.url.trim() : '';
  let filename = typeof fileObj.filename === 'string' ? fileObj.filename.trim() : '';
  if (!filename && url) {
    try {
      const seg = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
      if (seg.toLowerCase().endsWith('.xpi')) {
        filename = decodeURIComponent(seg);
      }
    } catch {}
  }

  return {
    status: String(fileObj.status || ''),
    url,
    filename,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Checks Mozilla AMO API v5 for an existing version, waits cleanly through transient 5xx/unreviewed
 * states, and downloads the signed .xpi into artifactsDir once approved.
 */
export async function fetchOrWaitForSignedXpi({
  addonId,
  version,
  apiKey,
  apiSecret,
  artifactsDir,
  timeoutMs = 15 * 60 * 1000,
  pollIntervalMs = 15 * 1000,
}) {
  const versionUrl = `${AMO_API_BASE}/addons/addon/${encodeURIComponent(addonId)}/versions/${encodeURIComponent(version)}/`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() <= deadline) {
    let resp;
    try {
      const jwt = createAmoJwt(apiKey, apiSecret);
      resp = await fetch(versionUrl, {
        headers: {
          Authorization: `JWT ${jwt}`,
          Accept: 'application/json',
        },
      });
    } catch (err) {
      console.warn(`[Autobrow] Transient AMO network error while checking v${version}: ${err?.message || err}`);
      if (Date.now() + pollIntervalMs > deadline) {
        throw err;
      }
      await sleep(pollIntervalMs);
      continue;
    }

    if (resp.status === 404) {
      return { exists: false };
    }

    if (resp.status >= 500 || resp.status === 429) {
      console.warn(`[Autobrow] AMO returned HTTP ${resp.status} while checking v${version}; retrying in ${pollIntervalMs / 1000}s...`);
      if (Date.now() + pollIntervalMs > deadline) {
        throw new Error(`AMO returned HTTP ${resp.status} for ${addonId} v${version}`);
      }
      await sleep(pollIntervalMs);
      continue;
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`AMO version lookup failed (HTTP ${resp.status}): ${errBody.slice(0, 200)}`);
    }

    const versionData = await resp.json();
    const info = extractSignedFileInfo(versionData);

    if (!info) {
      console.log(`[Autobrow] Version ${version} exists on AMO (file record pending); waiting...`);
      if (Date.now() + pollIntervalMs > deadline) break;
      await sleep(pollIntervalMs);
      continue;
    }

    if (info.status === 'disabled') {
      throw new Error(`AMO version ${version} has file status "disabled" (rejected or disabled in Developer Hub).`);
    }

    if (info.status === 'public' && info.url) {
      const dlJwt = createAmoJwt(apiKey, apiSecret);
      const dlResp = await fetch(info.url, {
        headers: { Authorization: `JWT ${dlJwt}` },
        redirect: 'follow',
      });
      if (!dlResp.ok) {
        if (dlResp.status >= 500 && Date.now() + pollIntervalMs <= deadline) {
          console.warn(`[Autobrow] AMO download returned HTTP ${dlResp.status}; retrying...`);
          await sleep(pollIntervalMs);
          continue;
        }
        throw new Error(`Failed to download signed XPI from AMO (HTTP ${dlResp.status}).`);
      }

      const buf = Buffer.from(await dlResp.arrayBuffer());
      if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        throw new Error('Downloaded AMO file is not a valid XPI/ZIP archive.');
      }

      const safeFilename = (info.filename || `${addonId.replace(/[^a-zA-Z0-9._-]/g, '_')}-${version}.xpi`).replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      fs.mkdirSync(artifactsDir, { recursive: true });
      const xpiPath = path.join(artifactsDir, safeFilename);
      fs.writeFileSync(xpiPath, buf);
      console.log(`[Autobrow] Signed XPI downloaded via AMO API: ${xpiPath} (${buf.length} bytes)`);
      return { exists: true, xpiPath };
    }

    console.log(`[Autobrow] AMO v${version} status is "${info.status || 'pending'}"; waiting ${pollIntervalMs / 1000}s for signing...`);
    if (Date.now() + pollIntervalMs > deadline) {
      throw new Error(`Timed out waiting for AMO approval of ${addonId} v${version} (last status: ${info.status}).`);
    }
    await sleep(pollIntervalMs);
  }

  throw new Error(`Timed out waiting for AMO approval of ${addonId} v${version}.`);
}

async function runCli() {
  const rootDir = process.cwd();
  const sourceDir = path.join(rootDir, '.output', 'firefox-mv2');
  const artifactsDir = path.join(rootDir, '.output', 'firefox-signed');
  const manifestPath = path.join(sourceDir, 'manifest.json');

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

  if (!fs.existsSync(manifestPath)) {
    console.error(`[Autobrow] Missing Firefox build directory: ${sourceDir}. Run "npm run build:firefox" first.`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const addonId = (manifest?.browser_specific_settings?.gecko?.id || process.env.FIREFOX_EXTENSION_ID || '').trim();
  const version = String(manifest?.version || '').trim();

  fs.mkdirSync(artifactsDir, { recursive: true });

  // Step A: If this version already exists on AMO (e.g., CI re-run or prior 502 timeout), fetch/wait directly
  if (addonId && version) {
    try {
      const existing = await fetchOrWaitForSignedXpi({ addonId, version, apiKey, apiSecret, artifactsDir });
      if (existing.exists) {
        process.exit(0);
      }
    } catch (lookupErr) {
      console.error(`[Autobrow] AMO lookup error: ${lookupErr?.message || lookupErr}`);
      process.exit(1);
    }
  }

  // Step B: Submit new version via web-ext sign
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
    { stdio: 'inherit', shell: process.platform === 'win32' }
  );

  if (result.status === 0) {
    process.exit(0);
  }

  // Step C: Recover cleanly from transient 5xx/Bad Gateway during web-ext polling or race conflicts
  if (addonId && version) {
    console.warn(`[Autobrow] web-ext sign exited (${result.status}); checking AMO API v5 to recover v${version}...`);
    try {
      const recovered = await fetchOrWaitForSignedXpi({ addonId, version, apiKey, apiSecret, artifactsDir });
      if (recovered.exists) {
        process.exit(0);
      }
    } catch (recoveryErr) {
      console.error(`[Autobrow] AMO recovery failed: ${recoveryErr?.message || recoveryErr}`);
    }
  }

  process.exit(result.status ?? 1);
}

const isDirectExecution =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli();
}
