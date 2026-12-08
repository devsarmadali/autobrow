import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;

const outputDir = path.join(rootDir, '.output');
const sourceZip = path.join(outputDir, `autobrow-${version}-firefox.zip`);
const targetXpi = path.join(outputDir, `autobrow-${version}-firefox.xpi`);

if (!fs.existsSync(sourceZip)) {
  console.error(`[Autobrow] Expected Firefox package not found: ${sourceZip}`);
  process.exit(1);
}

fs.copyFileSync(sourceZip, targetXpi);
const sizeKb = (fs.statSync(targetXpi).size / 1024).toFixed(2);
console.log(`[Autobrow] Created Firefox add-on package: .output/${path.basename(targetXpi)} (${sizeKb} kB)`);
