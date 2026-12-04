// 見た目の確認用：5タブのスクリーンショットを、ライト・ダークで撮る（テストではない）
// 実行：node tests/e2e/screens.mjs [出力フォルダー]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, PREFIX } from './serve.mjs';
import { sampleData } from './fixtures.mjs';

const OUT = process.argv[2] || join(tmpdir(), 'slotnavi-e2e', 'screens');
mkdirSync(OUT, { recursive: true });
const PORT = 8139;
const server = await startServer(PORT);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME });
const problems = [];
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, colorScheme: scheme, locale: 'ja-JP' });
  await ctx.addInitScript((text) => { if (!localStorage.getItem('slotnavi:v1')) localStorage.setItem('slotnavi:v1', text); }, JSON.stringify(sampleData()));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  await page.goto(`http://localhost:${PORT}${PREFIX}`);
  await page.waitForSelector('#app:not([hidden])');
  for (const t of ['total', 'normal', 'bonus', 'at', 'result']) {
    await page.click(`.tabbar [data-tab="${t}"]`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(OUT, `${scheme}-${t}.png`), fullPage: true });
  }
  await ctx.close();
}
console.log(problems.join('\n') || 'エラー0件');
console.log(`スクリーンショット：${OUT}`);
await browser.close();
server.close();
