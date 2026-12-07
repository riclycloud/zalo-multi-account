// Sinh build/icon.png (1024x1024) không cần thư viện ngoài: vẽ bằng SDF rồi mã hoá PNG qua zlib.
// Chạy: npm run icon
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 1024;
const px = Buffer.alloc(S * S * 4);

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const cov = (d) => clamp(0.5 - d); // độ phủ khử răng cưa từ khoảng cách có dấu

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
function sdTriangle(x, y, [ax, ay], [bx, by], [cx, cy]) {
  // khoảng cách có dấu tới tam giác (âm = bên trong)
  const edges = [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]];
  let d = Infinity;
  let pos = 0, neg = 0;
  for (const [x1, y1, x2, y2] of edges) {
    const ex = x2 - x1, ey = y2 - y1;
    const wx = x - x1, wy = y - y1;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    if (ex * wy - ey * wx >= 0) pos++;
    else neg++;
  }
  return pos === 3 || neg === 3 ? -d : d;
}

function blend(i, r, g, b, a) {
  const ia = 1 - a;
  px[i] = px[i] * ia + r * a;
  px[i + 1] = px[i + 1] * ia + g * a;
  px[i + 2] = px[i + 2] * ia + b * a;
  px[i + 3] = Math.min(255, px[i + 3] + 255 * a * (1 - px[i + 3] / 255));
}

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const fx = x + 0.5, fy = y + 0.5;

    // Nền: ô vuông bo góc, gradient xanh Zalo
    const bg = cov(sdRoundRect(fx, fy, 512, 512, 440, 440, 200));
    if (bg > 0) {
      const t = (fx + fy) / (2 * S);
      blend(i, 0 + 20 * t, 104 + 70 * t, 255, bg);
    }

    // Bong bóng chat sau (mờ) — tượng trưng cho tài khoản thứ hai
    const back = Math.min(
      sdRoundRect(fx, fy, 590, 420, 250, 170, 120),
      sdTriangle(fx, fy, [700, 560], [780, 660], [620, 580])
    );
    const cb = cov(back) * bg;
    if (cb > 0) blend(i, 255, 255, 255, cb * 0.45);

    // Bong bóng chat trước
    const front = Math.min(
      sdRoundRect(fx, fy, 450, 560, 270, 185, 130),
      sdTriangle(fx, fy, [270, 690], [220, 800], [380, 720])
    );
    const cf = cov(front) * bg;
    if (cf > 0) blend(i, 255, 255, 255, cf);

    // Ba chấm trong bong bóng trước
    for (const cx of [350, 450, 550]) {
      const cd = cov(sdCircle(fx, fy, cx, 560, 36)) * cf;
      if (cd > 0) blend(i, 0, 104, 255, cd);
    }
  }
}

// ---- mã hoá PNG ----
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('Đã tạo', out, `(${(png.length / 1024).toFixed(0)} KB)`);
