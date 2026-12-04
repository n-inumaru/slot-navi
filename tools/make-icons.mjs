// icons/icon.svg から PNG を書き出す（インストール済みの Chrome で描く。完済ナビと同じやり方）
// 実行：npm run icons
// - icon-192.png・icon-512.png：角丸（purpose any）
// - icon-maskable-512.png：角なし・全面（purpose maskable。端末が丸や角丸に切り抜く）
// - apple-touch-icon.png（180×180）：角なし・全面（iPhone が角丸に切り抜く。透明は黒くなるので使わない）
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../icons/', import.meta.url));
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const svg = readFileSync(`${DIR}icon.svg`, 'utf8');
const square = svg.replace('rx="112"', 'rx="0"');

const browser = await chromium.launch({ executablePath: CHROME });
const page = await browser.newPage();
async function render(src, size, file) {
  await page.setViewportSize({ width: size, height: size });
  const url = `data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}`;
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${url}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: `${DIR}${file}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log(`${file}（${size}×${size}）`);
}
await render(svg, 192, 'icon-192.png');
await render(svg, 512, 'icon-512.png');
await render(square, 512, 'icon-maskable-512.png');
await render(square, 180, 'apple-touch-icon.png');
await browser.close();
