import fs from 'node:fs';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const r = size * 0.2;
  const setPx = (x, y, red, green, blue, alpha = 255) => {
    const idx = (y * size + x) * 4;
    buf[idx] = red;
    buf[idx + 1] = green;
    buf[idx + 2] = blue;
    buf[idx + 3] = alpha;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(0, r - x, x - (size - 1 - r));
      const dy = Math.max(0, r - y, y - (size - 1 - r));
      if (dx * dx + dy * dy <= r * r) {
        setPx(x, y, 15, 23, 42, 255);
      } else {
        setPx(x, y, 0, 0, 0, 0);
      }
    }
  }

  const bars = [
    { x0: 0.18, x1: 0.34, y0: 0.56, y1: 0.80, color: [16, 185, 129] },
    { x0: 0.42, x1: 0.58, y0: 0.38, y1: 0.80, color: [59, 130, 246] },
    { x0: 0.66, x1: 0.82, y0: 0.22, y1: 0.80, color: [245, 158, 11] },
  ];

  for (const b of bars) {
    const sx = Math.round(b.x0 * size);
    const ex = Math.round(b.x1 * size);
    const sy = Math.round(b.y0 * size);
    const ey = Math.round(b.y1 * size);
    for (let y = sy; y < ey; y++) {
      for (let x = sx; x < ex; x++) {
        setPx(x, y, b.color[0], b.color[1], b.color[2], 255);
      }
    }
  }

  return encodePng(size, buf);
}

for (const size of [16, 32, 48, 96, 128]) {
  fs.writeFileSync(`public/icon/${size}.png`, renderIcon(size));
}
console.log('Generated icons in public/icon/');
