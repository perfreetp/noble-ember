/** 生成 PWA 图标到 client/public/icons（零依赖） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderIcon } from '../shared/png-paint.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = path.join(root, 'client', 'public', 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

const targets = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
  ['favicon.png', 64],
];
for (const [name, size] of targets) {
  const png = renderIcon(size);
  fs.writeFileSync(path.join(iconsDir, name), png);
  console.log(`icons/${name}  ${(png.length / 1024).toFixed(1)} KB`);
}
// 兼容旧浏览器的 apple-touch-icon
fs.writeFileSync(path.join(root, 'client', 'public', 'apple-touch-icon.png'), renderIcon(180));
console.log('apple-touch-icon.png  180x180');
