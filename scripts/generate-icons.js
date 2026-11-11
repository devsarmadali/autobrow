import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function createPng(size, r, g, b) {
  // A minimal valid PNG generator with raw RGBA pixels
  const width = size;
  const height = size;

  const rawRows = [];
  for (let y = 0; y < height; y++) {
    const row = [0]; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      // Create a nice rounded border and inner glyph
      const cx = width / 2;
      const cy = height / 2;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const isInner = dist < (size * 0.44);
      const isGlyph = Math.abs(dx) < (size * 0.2) && Math.abs(dy) < (size * 0.2);

      if (isInner) {
        if (isGlyph) {
          row.push(255, 255, 255, 255); // White inner glyph
        } else {
          row.push(r, g, b, 255); // Background color
        }
      } else {
        row.push(0, 0, 0, 0); // Transparent outside
      }
    }
    rawRows.push(Buffer.from(row));
  }

  const rawData = Buffer.concat(rawRows);
  const compressed = zlib.deflateSync(rawData);

  function createChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const body = Buffer.concat([typeBuf, data]);
    const crc = crc32(body);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc, 0);
    return Buffer.concat([len, body, crcBuf]);
  }

  // Precomputed CRC table
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff];
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  const header = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); // PNG Signature

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // 8-bit depth
  ihdrData[9] = 6; // RGBA
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const ihdr = createChunk('IHDR', ihdrData);
  const idat = createChunk('IDAT', compressed);
  const iend = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([header, ihdr, idat, iend]);
}

// Generate CRC table
const table = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  table[n] = c;
}

const dir = path.resolve('public/icon');
fs.mkdirSync(dir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  // Brand color: Indigo #6366f1 -> (99, 102, 241)
  const png = createPng(size, 99, 102, 241);
  fs.writeFileSync(path.join(dir, `${size}.png`), png);
}

console.log('Icons generated successfully!');
