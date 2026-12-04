// ナビレコの画面の通しテスト（Chrome。Pixel 9 相当の 412×915。架空のデータで操作する）
// 実行：npm run e2e（スクリーンショットは引数のフォルダー、なければ一時フォルダーの slotnavi-e2e/main）
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, PREFIX } from './serve.mjs';

const OUT = process.argv[2] || join(tmpdir(), 'slotnavi-e2e', 'main');
mkdirSync(OUT, { recursive: true });
const PORT = 8134;
const server = await startServer(PORT);
const BASE = `http://localhost:${PORT}${PREFIX}`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
console.log(`スクリーンショット：${OUT}`);

const browser = await chromium.launch({ executablePath: CHROME });
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
  acceptDownloads: true,
});
// 同じドメインの他のアプリ（完済ナビ・スタディナビ）の保存データ（架空）。最後まで変わらないことを確かめる
const OTHER = { 'kanzai-navi:data': '{"dummy":"kanzai"}', 'studynavi:v1': '{"dummy":"study"}', 'kanzai-navi:tab': 'home' };
await context.addInitScript((other) => {
  if (!sessionStorage.getItem('seeded')) {
    for (const [k, v] of Object.entries(other)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }
}, OTHER);
const page = await context.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
});

let n = 0;
const shot = async (name, full = false) => {
  n += 1;
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, `${String(n).padStart(2, '0')}-${name}.png`), fullPage: full });
};
const step = (s) => console.log(`\n▶ ${s}`);
let checks = 0;
const ok = (cond, msg) => {
  if (!cond) throw new Error(`NG: ${msg}`);
  checks += 1;
  console.log(`  ✓ ${msg}`);
};
const text = (sel) => page.locator(sel).first().innerText();
const sheetOpen = () => page.waitForFunction(() => document.getElementById('sheet').open);
const sheetClosed = () => page.waitForFunction(() => !document.getElementById('sheet').open);
const answer = async (yes) => {
  await page.waitForFunction(() => document.getElementById('modal').open);
  await page.click(`#modal [data-answer="${yes ? 'yes' : 'no'}"]`);
  await page.waitForFunction(() => !document.getElementById('modal').open);
};
const tab = async (t) => {
  await page.click(`.tabbar [data-tab="${t}"]`);
  await page.waitForFunction((x) => document.body.dataset.tab === x, t);
};
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('slotnavi:v1')));
const cur = async () => { const d = await saved(); return d.machines.find((m) => m.id === d.currentId); };
const tapNum = async (digits) => { for (const d of digits) await page.click(`#sheet [data-np="${d}"]`); };

// ---------------------------------------------------------------
step('はじめて開く');
await page.goto(BASE);
await page.waitForSelector('#app:not([hidden])');
ok((await text('#machine-name')) === '台1', '台1 が作られている');
ok((await text('#minibar')).includes('情報不足'), 'ミニ結果バーは「情報不足」');
ok(await page.locator('#undo-btn').isDisabled(), '最初は「戻す」を押せない');
await shot('first');

step('5タブの切り替え');
const HEADS = { total: '総ゲーム数', normal: 'いまの区間', bonus: 'ボーナスの記録', at: 'AT中の示唆', result: '判別' };
for (const [t, h] of Object.entries(HEADS)) {
  await tab(t);
  ok((await text('#view h2')).includes(h), `${t} タブ：「${h}」が出る`);
  ok((await page.getAttribute(`.tabbar [data-tab="${t}"]`, 'aria-current')) === 'page', `${t} タブが選ばれている印`);
  if (t === 'at') ok((await text('#view')).includes('準備中'), 'AT中タブは「準備中」');
}
await tab('total');

step('総G：＋／−・元に戻す');
for (let i = 0; i < 3; i++) await page.click('[data-action="tg-add"][data-v="100"]');
ok((await text('#total-g')) === '300', '+100 を3回 → 300G');
await page.click('[data-action="tg-add"][data-v="500"]');
await page.click('[data-action="tg-add"][data-v="-50"]');
ok((await text('#total-g')) === '750', '+500・−50 → 750G');
ok(await page.locator('.toast.show .toast-btn').isVisible(), 'お知らせに［元に戻す］が出る');
await page.click('.toast .toast-btn');
ok((await text('#total-g')) === '800', 'お知らせの［元に戻す］→ 800G');
await page.click('#undo-btn');
ok((await text('#total-g')) === '300', '上の［戻す］でもう1つ戻る → 300G');
ok((await cur()).obs.totalG === 300, '戻した値が保存されている');

step('総G：直接入力（数字キー。キーボードを出さない）');
await page.click('.view [data-action="tg-input"] >> nth=0');
await sheetOpen();
ok((await page.locator('#sheet input').count()) === 0, '数字キーのシートに入力欄がない（キーボードが出ない）');
await page.click('#sheet [data-np="clear"]');
await tapNum('2400');
ok((await text('#np-value')) === '2,400', '数字キーで 2,400');
await shot('numpad');
await page.click('#np-ok');
await sheetClosed();
ok((await text('#total-g')) === '2,400', '決定 → 2,400G');

step('弱チェリー：＋1／−1');
for (let i = 0; i < 45; i++) await page.click('[data-action="ch-add"][data-v="1"]');
ok((await text('#cherry-count')).startsWith('45'), '＋1 を45回 → 45回');
await page.click('[data-action="ch-add"][data-v="-1"]');
ok((await text('#cherry-count')).startsWith('44'), '−1 → 44回');
ok((await text('#cherry-rate')) === '1/54.5', '出現率 1/54.5（2400÷44）');
ok((await page.locator('.set-table td.near').first().innerText()).includes('55.5'), '一番近い設定（設定3の 55.5）に印');
await page.click('#undo-btn');
ok((await text('#cherry-count')).startsWith('45'), '［戻す］→ 45回');

step('通常時G：履歴から計算');
await page.click('[data-action="ng-history"]');
await sheetOpen();
await tapNum('420'); await page.click('#sheet [data-hs="add"]');
await tapNum('610'); await page.click('#sheet [data-hs="add"]');
await tapNum('380'); await page.click('#sheet [data-hs="add"]');
await tapNum('150'); await page.click('#sheet [data-hs="hamari"]');
ok((await text('#hs-total')) === '1,560G', '420＋610＋380＋ハマり150 ＝ 1,560G');
await shot('history');
await page.click('#sheet [data-hs="save"]');
await sheetClosed();
ok((await text('#normal-g')) === '1,560', '通常時Gに 1,560G が入る');
ok(JSON.stringify((await cur()).obs.normalGLog) === '[420,610,380]', '履歴が保存されている');
await page.click('[data-action="ng-history"]');
await sheetOpen();
ok((await text('#hs-total')) === '1,560G', '開き直すと、ハマりGも含めて同じ合計');
await page.click('#sheet [data-action="close-sheet"]');
await sheetClosed();

step('回数の補正');
await page.click('[data-action="adj"][data-k="bonusAdjust"][data-v="1"]');
ok((await text('#adj-bonusAdjust')) === '1', 'ボーナスの補正 +1');
await page.click('[data-action="adj"][data-k="bonusAdjust"][data-v="-1"]');
ok((await text('#adj-bonusAdjust')) === '0', '補正 −1 → 0');
await shot('total', true);

step('通常時：区間・推定モード・スイカ');
await tab('normal');
ok((await text('#period-badge')).includes('朝一'), '区間1は朝一');
await page.click('[data-action="mode"][data-v="notIroha"]');
await page.click('[data-action="conf"][data-v="mid"]');
for (let i = 0; i < 10; i++) await page.click('[data-action="suika"][data-k="suika"][data-v="1"]');
await page.click('[data-action="suika"][data-k="suikaCz"][data-v="1"]');
await page.click('[data-action="suika"][data-k="suikaCz"][data-v="1"]');
ok((await text('#suika-count')) === '10' && (await text('#suikacz-count')) === '2', 'スイカ10・CZ2');
let mm = await cur();
ok(mm.periods[0].mode.m === 'notIroha' && mm.periods[0].mode.conf === 'mid', '推定モード「いろは以外」・自信度「中」が保存される');

step('当たりを記録（BIG 200pt台・AT直撃）');
await page.click('[data-action="hit-kind"][data-v="big"]');
await page.click('[data-action="hit-pt"][data-v="200"]');
ok((await text('[data-action="hit-save"]')).includes('BIG（200pt台）'), '記録ボタンに選んだ内容が出る');
await page.click('[data-action="hit-save"]');
ok(await page.locator('[data-action="hit-save"]').isDisabled(), '記録すると選択が空に戻る');
await page.click('[data-action="hit-kind"][data-v="atDirect"]');
await page.click('[data-action="hit-save"]');
mm = await cur();
ok(mm.hits.length === 2 && mm.hits[1].kind === 'atDirect' && mm.hits[1].pt === null, 'AT直撃（pt不明）が記録される');
ok(mm.hits.every((h) => h.periodId === 'p1'), '当たりは今の区間（朝一）に入る');
ok(mm.ats.length === 1 && mm.ats[0].trigger === 'direct', 'AT直撃 → AT記録（契機：直撃）を自動で作る');
await page.click('[data-action="cz-at"]');
ok((await cur()).ats.some((a) => a.trigger === 'cz'), 'CZ経由のAT記録を作る');

step('新しい区間（朝一ではない）・さなの区間のスイカ');
await page.click('[data-action="per-new"]');
ok((await text('#period-badge')) === '区間2', '区間2を始める（朝一ではない）');
await page.click('[data-action="mode"][data-v="sana"]');
ok(await page.locator('#sana-note').isVisible(), 'さな推定 →「集計から外れています」が出る');
for (let i = 0; i < 3; i++) await page.click('[data-action="suika"][data-k="suika"][data-v="1"]');
ok((await text('#view')).includes('スイカ 10回・CZ 2回'), 'さなの区間のスイカは集計に入らない（10回のまま）');
await shot('normal', true);

step('ボーナス：BIG の詳細（終了画面・AT当選あり → AT記録を自動で作る）');
await tab('bonus');
await page.click('.view [data-action="hit-open"]');
await sheetOpen();
await page.click('#sheet [data-action="hd-end"][data-v="big-kyubey-small"]');
await page.click('#sheet [data-action="hd-at"][data-v="true"]');
await shot('hit-sheet');
await page.click('#sheet [data-action="hd-save"]');
await sheetClosed();
mm = await cur();
const big = mm.hits.find((h) => h.kind === 'big');
ok(big.detail.endScreen === 'big-kyubey-small' && big.at === true, '終了画面・AT当選が保存される');
ok(mm.ats.some((a) => a.trigger === 'bonus' && a.hitId === big.id), 'AT当選あり → AT記録（契機：ボーナス）を自動で作る');
await tab('at');
ok((await text('#view')).includes('ボーナス経由') && (await text('#view')).includes('CZ経由'), 'AT中タブの一覧に出る');

step('判別：示唆込みの列・判定ラベル・効き');
await tab('result');
const judges = await page.locator('.judge').allInnerTexts();
ok(judges[1] === '高設定寄り', `小さいキュゥべえ（設定6）→ 示唆込みは「高設定寄り」（${judges.join('／')}）`);
ok(await page.locator('svg.chart .bar.s2 text').count() === 6 && await page.locator('svg.chart .bar.s1 text').count() === 6, '棒グラフの12本すべてに数値ラベル');
ok(await page.locator('.effect-row[data-item="bigEnd"]').isVisible(), '項目ごとの効きに BIG終了画面');
ok((await text('.notes')).includes('非公式の解析値') && (await text('.notes')).includes('本人の実践値') && (await text('.notes')).includes('推定設定ごとの集計（追試なし）'), '注意書き（非公式・実践値・集計）');
await shot('result', true);

step('AT当選を「なし」に戻す → ボーナス経由の AT 記録が消える');
await tab('bonus');
await page.click('.view [data-action="hit-open"]');
await sheetOpen();
await page.click('#sheet [data-action="hd-at"][data-v="false"]');
await page.click('#sheet [data-action="hd-save"]');
await sheetClosed();
ok(!(await cur()).ats.some((a) => a.trigger === 'bonus'), 'ボーナス経由の AT 記録が消える');

step('当たりの削除（確認つき）');
await tab('normal');
const before = (await cur()).hits.length;
await page.click('.view [data-action="hit-open"] >> nth=0');
await sheetOpen();
await page.click('#sheet [data-action="hd-delete"]');
await answer(false);
ok((await cur()).hits.length === before, '確認で「やめる」なら消えない');
await page.click('#sheet [data-action="hd-delete"]');
await answer(true);
await sheetClosed();
ok((await cur()).hits.length === before - 1, '確認で「削除」なら消える');
await page.click('#undo-btn');
ok((await cur()).hits.length === before, '［戻す］で戻る');

step('台の追加・切り替え・名前変更・複製・並べ替え・削除');
await page.click('[data-action="open-machines"]');
await sheetOpen();
await shot('machines');
await page.click('#sheet [data-action="m-add"]');
await page.waitForSelector('#ask-text');
ok(!(await page.evaluate(() => document.activeElement?.id === 'ask-text')), '入力欄に勝手にフォーカスしない（キーボードを勝手に出さない）');
await page.fill('#ask-text', '架空の456番');
await page.press('#ask-text', 'Enter');
ok(await page.evaluate(() => document.getElementById('sheet').open), 'Enter では追加されない（シートが閉じない）');
await page.click('#sheet button[type="submit"]');
await sheetClosed();
ok((await text('#machine-name')) === '架空の456番', '追加した台に切り替わる');
await tab('total');
ok((await text('#total-g')) === '0', '新しい台は 0G');
await page.click('[data-action="tg-add"][data-v="500"]');
for (let i = 0; i < 12; i++) await page.click('[data-action="ch-add"][data-v="1"]');
ok((await text('#minibar')).length > 0, '台2でも結果が出る');
await page.click('[data-action="open-machines"]');
await sheetOpen();
ok((await page.locator('#machine-list .m-row').count()) === 2, '一覧に2台');
await page.click('#sheet [data-action="m-select"] >> text=台1');
await sheetClosed();
ok((await text('#total-g')) === '2,400', '台1に戻すと 2,400G のまま');
await page.click('[data-action="open-machines"]');
await sheetOpen();
await page.click('#sheet .m-row.is-current [data-action="m-more"]');
await page.click('#sheet [data-action="m-rename"]');
await page.fill('#ask-text', '架空の123番');
await page.click('#sheet button[type="submit"]');
await sheetClosed();
ok((await text('#machine-name')) === '架空の123番', '名前を変える');
await page.click('[data-action="open-machines"]');
await sheetOpen();
await page.click('#sheet .m-row.is-current [data-action="m-more"]');
await page.click('#sheet [data-action="m-dup"]');
await sheetClosed();
let d = await saved();
ok(d.machines.length === 3 && d.machines[2].label === '架空の123番（コピー）' && d.machines[2].hits.length === d.machines[0].hits.length, '複製（記録ごとコピー）');
await page.click('[data-action="open-machines"]');
await sheetOpen();
await page.click('#sheet [data-action="m-sort"][data-v="hint"]');
const order = await page.locator('#machine-list .row-title').allInnerTexts();
ok(order[order.length - 1] === '架空の456番', `設定3以上（示唆込み）の順に並ぶ：${order.join('、')}`);
await page.click('#sheet .m-row:last-child [data-action="m-more"]');
await page.click('#sheet [data-action="m-delete"]');
await answer(true);
await sheetClosed();
d = await saved();
ok(d.machines.length === 2 && !d.machines.some((m) => m.label === '架空の456番'), '削除（確認つき）');

step('設定：判定ラベルのしきい値を変える・入力の間違い');
await tab('result');
await page.click('[data-action="open-settings"]');
await sheetOpen();
await shot('settings');
await page.fill('[data-path="judge.high"]', 'あ');
await page.click('#st-save');
ok((await text('#st-err')).includes('数字で入れてください'), '数字でないとエラー（保存しない）');
await page.fill('[data-path="judge.high"]', '７０');
await page.press('[data-path="judge.high"]', 'Enter');
ok(await page.evaluate(() => document.getElementById('sheet').open), 'Enter では保存しない（シートが閉じない）');
await page.click('[data-action="st-toggle"][data-path="excludeSanaSuika"]');
await page.click('#st-save');
await sheetClosed();
d = await saved();
ok(d.settings.judge.high === 0.7 && d.settings.excludeSanaSuika === false, '全角の７０ → 70%、さな除外オフが保存される');
ok((await text('#view')).includes('70%以上で「高設定寄り」'), '判別タブの説明も 70% になる');
await page.click('#undo-btn');
ok((await saved()).settings.judge.high === 0.65, '［戻す］で設定も戻る');

step('バックアップの書き出し → 読み込み');
await page.click('[data-action="open-settings"]');
await sheetOpen();
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#sheet [data-action="bk-export"]')]);
const backupPath = join(OUT, download.suggestedFilename());
await download.saveAs(backupPath);
const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
ok(/^slotnavi-backup-\d{8}-\d{4}\.json$/.test(download.suggestedFilename()) && backup.app === 'slotnavi' && backup.machines.length === 2, `書き出し（${download.suggestedFilename()}）`);
const wrong = join(OUT, 'wrong.json');
writeFileSync(wrong, JSON.stringify({ app: 'studynavi', format: 1, machines: [] }));
await page.setInputFiles('#import-file', wrong);
await page.waitForFunction(() => document.getElementById('modal').open);
ok((await text('#modal')).includes('ナビレコのバックアップではありません'), '他のアプリのバックアップは読み込まない');
await answer(true);
await page.click('#sheet [data-action="data-reset"]');
await answer(true);
await sheetClosed();
ok((await saved()).machines.length === 1 && (await text('#machine-name')) === '台1', '全データ削除（確認つき）→ 台1だけ');
await page.click('[data-action="open-settings"]');
await sheetOpen();
await page.setInputFiles('#import-file', backupPath);
await answer(true);
await sheetClosed();
d = await saved();
ok(d.machines.length === 2 && d.machines[0].obs.totalG === 2400, 'バックアップを読み込むと元に戻る');

step('再読み込みしても残る・保存キーは slotnavi: だけ・他のアプリのデータに触れない');
await page.reload();
await page.waitForSelector('#app:not([hidden])');
ok((await text('#machine-name')) === '架空の123番', '再読み込み後も同じ台');
ok(await page.evaluate(() => document.body.dataset.tab === 'result'), '最後に開いていたタブから始まる');
const keys = await page.evaluate(() => Object.keys(localStorage));
const mine = keys.filter((k) => !Object.keys({ 'kanzai-navi:data': 1, 'studynavi:v1': 1, 'kanzai-navi:tab': 1 }).includes(k));
ok(mine.every((k) => k.startsWith('slotnavi:')), `このアプリのキーは slotnavi: だけ（${mine.join('、')}）`);
const other = await page.evaluate((ks) => Object.fromEntries(ks.map((k) => [k, localStorage.getItem(k)])), Object.keys(OTHER));
ok(JSON.stringify(other) === JSON.stringify(OTHER), '完済ナビ・スタディナビの保存データ（架空）は変わっていない');

step('Pixel 9 の画面幅：ボタンが小さすぎない・隠れない・はみ出さない');
for (const t of ['total', 'normal', 'bonus', 'at', 'result']) {
  await tab(t);
  const r = await page.evaluate(() => {
    const small = [];
    for (const b of document.querySelectorAll('#view button, .tabbar button, .topbar button')) {
      const rc = b.getBoundingClientRect();
      if (rc.width === 0) continue;
      const min = b.classList.contains('link-btn') || b.classList.contains('chip') ? 44 : 48;
      if (rc.height < min - 0.5) small.push(`${b.textContent.trim().slice(0, 12)}(${Math.round(rc.height)})`);
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    const all = [...document.querySelectorAll('#view button, #view .card')];
    const last = all[all.length - 1].getBoundingClientRect();
    const tabTop = document.querySelector('.tabbar').getBoundingClientRect().top;
    return { small, overflow: document.documentElement.scrollWidth - window.innerWidth, lastBottom: last.bottom, tabTop };
  });
  ok(r.small.length === 0, `${t}：ボタンの高さは48px以上${r.small.length ? `（小さい：${r.small.join('、')}）` : ''}`);
  ok(r.overflow <= 0, `${t}：横にはみ出さない`);
  ok(r.lastBottom <= r.tabTop, `${t}：一番下までスクロールすると、最後の要素が下タブに隠れない`);
}
await page.evaluate(() => window.scrollTo(0, 0));

step('オフライン（機内モード）で開ける');
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
await page.waitForFunction(() => !!navigator.serviceWorker.controller);
await context.setOffline(true);
await page.reload();
await page.waitForSelector('#app:not([hidden])');
ok((await text('#machine-name')) === '架空の123番', 'オフラインで開き直せる（データもある）');
await tab('total');
await page.click('[data-action="ch-add"][data-v="1"]');
ok((await cur()).obs.cherry === 46, 'オフラインでも入力・保存できる');
await tab('result');
ok((await page.locator('svg.chart').count()) === 1, 'オフラインでも結果が出る');
await shot('offline');
await context.setOffline(false);

// ---------------------------------------------------------------
console.log(`\n確認 ${checks}件`);
if (problems.length) {
  console.log('\nコンソールのエラー・警告：');
  for (const p of problems) console.log(`  ${p}`);
  throw new Error(`エラー・警告が ${problems.length}件`);
}
console.log('エラー・警告 0件');
await browser.close();
server.close();
