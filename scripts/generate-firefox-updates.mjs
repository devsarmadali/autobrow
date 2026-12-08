import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function computeSha256UpdateHash(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Signed .xpi file not found: ${filePath}`);
  }
  const bytes = fs.readFileSync(filePath);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  return `sha256:${digest}`;
}

export function buildFirefoxUpdateManifest({
  addonId,
  version,
  updateLink,
  xpiPath,
  minGeckoVersion = '140.0',
  minAndroidVersion = '142.0',
  existingManifest = null,
}) {
  if (!addonId || !String(addonId).trim()) {
    throw new Error('addonId is required to generate Firefox updates.json');
  }
  if (!version || !String(version).trim()) {
    throw new Error('version is required to generate Firefox updates.json');
  }
  if (!updateLink || !String(updateLink).startsWith('https://')) {
    throw new Error(`updateLink must be an HTTPS URL (received: ${updateLink})`);
  }

  const updateHash = computeSha256UpdateHash(xpiPath);
  const normalizedId = String(addonId).trim();
  const normalizedVersion = String(version).trim();

  const existingUpdates = Array.isArray(existingManifest?.addons?.[normalizedId]?.updates)
    ? existingManifest.addons[normalizedId].updates.filter((entry) => entry && entry.version !== normalizedVersion)
    : [];

  const newEntry = {
    version: normalizedVersion,
    update_link: String(updateLink).trim(),
    update_hash: updateHash,
    applications: {
      gecko: { strict_min_version: minGeckoVersion },
      gecko_android: { strict_min_version: minAndroidVersion },
    },
  };

  return {
    addons: {
      ...(existingManifest?.addons || {}),
      [normalizedId]: {
        updates: [...existingUpdates, newEntry],
      },
    },
  };
}

function findSignedXpiFile(signedDir, version) {
  if (!fs.existsSync(signedDir)) {
    throw new Error(`Signed artifacts directory not found: ${signedDir}`);
  }
  const xpis = fs
    .readdirSync(signedDir)
    .filter((name) => name.toLowerCase().endsWith('.xpi'))
    .map((name) => {
      const fullPath = path.join(signedDir, name);
      return { name, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (xpis.length === 0) {
    throw new Error(`No signed .xpi files found in ${signedDir}`);
  }

  const versionMatch = xpis.find((item) => item.name.includes(`-${version}.xpi`));
  return (versionMatch || xpis[0]).fullPath;
}

function runCli() {
  const args = process.argv.slice(2);
  let outPath = '';
  let existingPath = '';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outPath = args[++i];
    } else if (args[i] === '--existing' && args[i + 1]) {
      existingPath = args[++i];
    }
  }

  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = (process.env.RELEASE_VERSION || pkg.version || '').trim();
  const releaseTag = (process.env.RELEASE_TAG || `v${version}`).trim();
  const addonId = (process.env.FIREFOX_EXTENSION_ID || 'autobrow@extension.local').trim();
  const signedDir = path.join(rootDir, '.output', 'firefox-signed');
  const xpiPath = findSignedXpiFile(signedDir, version);
  const xpiFileName = path.basename(xpiPath);

  let updateLink = (process.env.FIREFOX_XPI_URL || '').trim();
  if (!updateLink) {
    const repo = (process.env.GITHUB_REPOSITORY || '').trim();
    if (!repo) {
      throw new Error('Set GITHUB_REPOSITORY (e.g. owner/repo) or FIREFOX_XPI_URL to build update_link.');
    }
    updateLink = `https://github.com/${repo}/releases/download/${encodeURIComponent(releaseTag)}/${encodeURIComponent(xpiFileName)}`;
  }

  let existingManifest = null;
  if (existingPath && fs.existsSync(existingPath)) {
    try {
      existingManifest = JSON.parse(fs.readFileSync(existingPath, 'utf8'));
    } catch {
      existingManifest = null;
    }
  }

  const manifest = buildFirefoxUpdateManifest({
    addonId,
    version,
    updateLink,
    xpiPath,
    existingManifest,
  });

  const targetOut = outPath ? path.resolve(rootDir, outPath) : path.join(signedDir, 'updates.json');
  fs.mkdirSync(path.dirname(targetOut), { recursive: true });
  fs.writeFileSync(targetOut, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[Autobrow] Generated Firefox updates manifest: ${path.relative(rootDir, targetOut)}`);
  console.log(`[Autobrow]   addonId: ${addonId} | version: ${version}`);
  console.log(`[Autobrow]   update_link: ${updateLink}`);
}

const isDirectExecution =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli();
}
