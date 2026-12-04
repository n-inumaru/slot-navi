// iPhone 16（Safari）相当の確認：Playwright の WebKit（393×852・タッチ・iPhone の UA）
// 実行：npm run e2e:webkit（WebKit が入っていないときは `npx playwright-core install webkit`）
// 注意：Windows の WebKit は、本物の iPhone の Safari と同じではない（キーボード・ホーム画面に追加・セーフエリアは再現できない）。
import { webkit } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, PREFIX } from './serve.mjs';

const OUT = process.argv[2] || join(tmpdir(), 'slotnavi-e2e', 'webkit');
mkdirSync(OUT, { recursive: true });
const PORT = 8135;
const server = await startServer(PORT);
const BASE = `http://localhost:${PORT}${PREFIX}`;
console.log(`スクリーンショット：${OUT}`);

const browser = await webkit.launch();
const results = {};
let checks = 0;
const ok = (cond, msg) => {
  if (!cond) throw new Error(`NG: ${msg}`);
  checks += 1;
  console.log(`  ✓ ${msg}`);
};
const problems = [];

for (const scheme of ['light', 'dark']) {
  console.log(`\n▶ WebKit・${scheme}`);
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    colorScheme: scheme,
    locale: 'ja-JP',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  // WebKit の page.screenshot は、Playwright がスタイルを差し込む。アプリの CSP（インラインのスタイル禁止）がそれを止めて
  // 「Refused to apply a stylesheet」が出るので、撮影中のその1種類だけは数えない（アプリの不具合ではない）
  let shooting = false;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (shooting && m.text().startsWith('Refused to apply a stylesheet')) return;
    problems.push(`${m.type()}: ${m.text()}`);
  });
  const shoot = async (path, fullPage = false) => {
    shooting = true;
    await page.screenshot({ path, fullPage });
    await page.waitForTimeout(100);
    shooting = false;
  };
  await page.goto(BASE);
  await page.waitForSelector('#app:not([hidden])');
  ok((await page.locator('#machine-name').innerText()) === '台1', '開ける');

  // タップで操作できる
  await page.tap('[data-action="tg-add"][data-v="100"]');
  for (let i = 0; i < 5; i++) await page.tap('[data-action="ch-add"][data-v="1"]');
  ok((await page.locator('#cherry-count').innerText()).startsWith('5'), 'タップで弱チェリー＋1（5回）');
  await page.tap('#undo-btn');
  ok((await page.locator('#cherry-count').innerText()).startsWith('4'), '［戻す］');
  await page.tap('.view [data-action="tg-input"] >> nth=0');
  await page.waitForFunction(() => document.getElementById('sheet').open);
  for (const d of ['clear', '1', '2', '0', '0']) await page.tap(`#sheet [data-np="${d}"]`);
  await page.tap('#np-ok');
  await page.waitForFunction(() => !document.getElementById('sheet').open);
  ok((await page.locator('#total-g').innerText()) === '1,200', '数字キーのシートで 1,200G');
  await shoot(join(OUT, `${scheme}-total.png`));

  // 5タブ・ボタンの大きさ・はみ出し
  for (const t of ['normal', 'bonus', 'at', 'result', 'total']) {
    await page.tap(`.tabbar [data-tab="${t}"]`);
    await page.waitForFunction((x) => document.body.dataset.tab === x, t);
    const r = await page.evaluate(() => {
      const small = [];
      for (const b of document.querySelectorAll('#view button, .tabbar button, .topbar button')) {
        const rc = b.getBoundingClientRect();
        if (rc.width > 0 && rc.height < 48 - 0.5) small.push(b.textContent.trim().slice(0, 10));
      }
      for (const s of document.querySelectorAll('#view summary')) {
        const rc = s.getBoundingClientRect();
        if (rc.width > 0 && rc.height < 48 - 0.5) small.push(s.textContent.trim().slice(0, 10));
      }
      return { small, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    ok(r.small.length === 0 && r.overflow <= 0, `${t}：ボタン48px以上・横にはみ出さない${r.small.length ? `（小さい：${r.small.join('、')}）` : ''}`);
    if (t === 'result') {
      const money = await page.locator('#money-table').innerText();
      ok(money.includes('期待差枚') && (await page.locator('#money-table .advice').count()) === 2 && (await page.locator('#prior-note').innerText()).includes('事前確率で大きく変わります'), '判別：期待収支・続行／ヤメの目安（2列）・事前確率の注意');
    }
    if (scheme === 'light') await shoot(join(OUT, `${scheme}-${t}.png`), true);
  }

  // AT中タブ（フェーズ3）：引き戻しのATを追加して、STORY とカードをタップで入れる
  await page.tap('.tabbar [data-tab="at"]');
  await page.tap('[data-action="at-add-return"]');
  await page.waitForFunction(() => document.getElementById('sheet').open);
  for (const n of [5, 4, 3]) await page.tap(`#sheet [data-action="st-ep"][data-v="${n}"]`);
  ok((await page.locator('#story-info').innerText()).includes('この続きの候補2通り'), 'AT中：STORY 5→4→3 → 候補2通り');
  await page.tap('#sheet [data-action="card-add"][data-v="card-mannen-zakura"]');
  await page.tap('#sheet [data-action="card-add"][data-v="card-mannen-zakura"]');
  ok((await page.locator('#card-chips .chip').count()) === 2, 'AT中：同じカードを2枚');
  const sheetOverflow = await page.evaluate(() => {
    const inner = document.querySelector('#sheet .sheet-inner');
    return inner.scrollWidth - inner.clientWidth;
  });
  ok(sheetOverflow <= 0, 'AT中：シートが横にはみ出さない');
  if (scheme === 'light') await shoot(join(OUT, `${scheme}-at-sheet.png`));
  await page.tap('#sheet .sheet-actions [data-action="close-sheet"]');
  await page.waitForFunction(() => !document.getElementById('sheet').open);
  await page.tap('.tabbar [data-tab="total"]');

  // 入力欄の文字は16px以上（iOS が勝手に拡大しないように）
  await page.tap('.tabbar [data-tab="result"]');
  await page.tap('[data-action="open-settings"]');
  await page.waitForFunction(() => document.getElementById('sheet').open);
  const fonts = await page.evaluate(() => [...document.querySelectorAll('#sheet input')].map((i) => parseFloat(getComputedStyle(i).fontSize)));
  ok(fonts.length > 10 && fonts.every((f) => f >= 16), `設定の入力欄 ${fonts.length}個がすべて16px以上`);
  await page.tap('#sheet [data-action="close-sheet"]');
  await page.waitForFunction(() => !document.getElementById('sheet').open);
  await page.tap('[data-action="open-machines"]');
  await page.tap('#sheet [data-action="m-add"]');
  await page.waitForSelector('#ask-text');
  ok(parseFloat(await page.evaluate(() => getComputedStyle(document.getElementById('ask-text')).fontSize)) >= 16, '台の名前の入力欄も16px以上');
  ok(!(await page.evaluate(() => document.activeElement?.id === 'ask-text')), '入力欄に勝手にフォーカスしない');
  await page.tap('#ask-text');
  await page.fill('#ask-text', '架空の台');
  await page.press('#ask-text', 'Enter');
  ok(await page.evaluate(() => document.getElementById('sheet').open), 'Enter ではシートが閉じない');
  await page.tap('#sheet button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('sheet').open);
  ok((await page.locator('#machine-name').innerText()) === '架空の台', '台を追加できる');

  // iPhone 用の指定
  const meta = await page.evaluate(() => ({
    capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
    title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content,
    icon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('sizes'),
    cover: document.querySelector('meta[name="viewport"]').content.includes('viewport-fit=cover'),
  }));
  ok(meta.capable === 'yes' && meta.title === 'ナビレコ' && meta.icon === '180x180' && meta.cover, 'apple-mobile-web-app の meta・apple-touch-icon（180×180）・viewport-fit=cover');
  const iconRes = await page.request.get(`${BASE}icons/apple-touch-icon.png`);
  ok(iconRes.ok(), 'apple-touch-icon.png を取れる');

  // 再読み込みで残る
  await page.reload();
  await page.waitForSelector('#app:not([hidden])');
  ok((await page.locator('#machine-name').innerText()) === '架空の台', '再読み込みしても残る');

  // オフライン（Windows の WebKit はサービスワーカーが動かないことがある。動けば確かめる）
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'none';
    try {
      await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]);
      return 'ready';
    } catch { return 'timeout'; }
  });
  if (sw === 'ready') {
    await page.reload();
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('#app:not([hidden])');
    ok(true, 'オフラインで開き直せる');
    await context.setOffline(false);
    results[scheme] = 'オフライン確認済み';
  } else {
    console.log(`  － オフラインは確かめられない（サービスワーカー：${sw}）`);
    results[scheme] = `オフライン未確認（${sw}）`;
  }
  await context.close();
}

console.log(`\n確認 ${checks}件。${Object.entries(results).map(([k, v]) => `${k}：${v}`).join('、')}`);
if (problems.length) {
  for (const p of problems) console.log(`  ${p}`);
  throw new Error(`エラーが ${problems.length}件`);
}
console.log('エラー 0件');
await browser.close();
server.close();
