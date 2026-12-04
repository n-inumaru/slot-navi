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
const HEADS = { total: '総ゲーム数', normal: 'いまの区間', bonus: 'ボーナスの記録', at: 'ATの記録', result: '判別' };
for (const [t, h] of Object.entries(HEADS)) {
  await tab(t);
  ok((await text('#view h2')).includes(h), `${t} タブ：「${h}」が出る`);
  ok((await page.getAttribute(`.tabbar [data-tab="${t}"]`, 'aria-current')) === 'page', `${t} タブが選ばれている印`);
  if (t === 'at') ok(!(await text('#view')).includes('準備中') && (await page.locator('[data-action="at-add-return"]').count()) === 1, 'AT中タブ（準備中ではない・引き戻しの追加ボタン）');
}

step('空の状態（データなし）：各タブに案内が出る・期待収支は「まだ判断できない」');
await tab('normal');
ok((await text('#view')).includes('まだありません'), '通常時：当たりの記録「まだありません」');
await tab('bonus');
ok((await text('#view')).includes('まだありません'), 'ボーナス：「まだありません」と記録のしかた');
await tab('at');
ok((await text('#view')).includes('まだありません'), 'AT中：「まだありません」と記録のしかた');
await tab('result');
const advEmpty = await page.locator('#money-table .advice').allInnerTexts();
ok(advEmpty.length === 2 && advEmpty.every((x) => x === 'まだ判断できない'), `期待収支の目安は2列とも「まだ判断できない」（${advEmpty.join('／')}）`);
ok((await text('#money-table')).includes('105.0%') && (await text('#prior-note')).includes('約105.0%') && (await text('#prior-note')).includes('約101.3%'), '事前＝均等なら約105.0%・低設定寄りの例なら約101.3%（事前確率の影響を画面に書く）');
ok((await page.locator('#cash-loss').count()) === 0, '等価（貸出20円・交換20円）なら現金の損の説明は出ない');
await shot('result-empty', true);
await tab('total');

step('総G：＋／−・元に戻す');
for (let i = 0; i < 3; i++) await page.click('[data-action="tg-add"][data-v="100"]');
ok((await text('#total-g')) === '300', '+100 を3回 → 300G');
await page.click('[data-action="tg-add"][data-v="500"]');
await page.click('[data-action="tg-add"][data-v="-50"]');
ok((await text('#total-g')) === '750', '+500・−50 → 750G');
// お知らせは次の描画（requestAnimationFrame）で出るので、出るまで待つ（すぐ確かめると、たまに間に合わない）
ok(await page.waitForSelector('.toast.show .toast-btn', { state: 'visible', timeout: 3000 }).then(() => true, () => false), 'お知らせに［元に戻す］が出る');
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

step('弱チェリー：回数を直接入力（追加注文）');
await page.click('[data-action="ch-input"]');
await sheetOpen();
ok((await page.locator('#sheet input').count()) === 0, '数字キーのシート（キーボードが出ない）');
await page.click('#sheet [data-np="clear"]');
await tapNum('52');
await page.click('#np-ok');
await sheetClosed();
ok((await text('#cherry-count')).startsWith('52') && (await cur()).obs.cherry === 52, '直接入力 → 52回');
ok((await text('#cherry-rate')) === '1/46.2', '出現率も変わる（2400÷52）');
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

step('当たりを記録（BIG 200pt台）→ 区間＝ボーナス間なので、次の区間が自動で始まる');
ok((await page.locator('[data-action="cz-at"]').count()) === 0 && (await page.locator('[data-action="per-new"]').count()) === 0, 'CZ経由ATのボタン・手で区間を始めるボタンはない');
ok((await page.getAttribute('[data-action="hit-via"][data-v="pt"]', 'aria-pressed')) === 'true', '当選契機の既定は「規定pt」');
await page.click('[data-action="hit-kind"][data-v="big"]');
await page.click('[data-action="hit-pt"][data-v="200"]');
ok((await text('[data-action="hit-save"]')).includes('BIG（200pt台）'), '記録ボタンに選んだ内容が出る');
await page.click('[data-action="hit-save"]');
ok(await page.locator('[data-action="hit-save"]').isDisabled(), '記録すると選択が空に戻る');
mm = await cur();
ok(mm.periods.length === 2 && mm.hits[0].periodId === 'p1' && mm.hits[0].via === 'pt', 'BIG は区間1に入り、区間2が始まる');
ok((await text('#period-badge')) === '区間2・朝一', '区間2もまだ朝一（AT当選前）');
ok((await text('#suika-count')) === '0', '区間2のスイカは0から');

step('当選契機：強チェリー（そのときのpt台）・AT直撃');
await page.click('[data-action="hit-kind"][data-v="epi"]');
await page.click('[data-action="hit-via"][data-v="strongCherry"]');
ok((await text('#hit-pt-head')) === '当たったときのpt台', 'pt台の見出しが「当たったときのpt台」に変わる');
await page.click('[data-action="hit-pt"][data-v="400"]');
ok((await text('[data-action="hit-save"]')).includes('エピボ（強チェリー・400pt台）'), '記録ボタンに契機も出る');
await page.click('[data-action="hit-save"]');
await page.click('[data-action="hit-kind"][data-v="atDirect"]');
await page.click('[data-action="hit-save"]');
mm = await cur();
ok(mm.hits[1].via === 'strongCherry' && mm.hits[1].pt === 400 && mm.hits[1].periodId === 'p2', 'エピボ（強チェリー・400pt台）が区間2に入る');
ok(mm.hits.length === 3 && mm.hits[2].kind === 'atDirect' && mm.hits[2].pt === null && mm.hits[2].periodId === 'p3', 'AT直撃（pt不明）が区間3に入る');
ok(mm.hits[1].at === true && mm.ats.some((a) => a.trigger === 'bonus' && a.hitId === mm.hits[1].id), 'エピボは AT確定 → 記録した時点で AT当選あり・AT記録（契機：ボーナス）を作る');
ok(mm.ats.length === 2 && mm.ats.some((a) => a.trigger === 'direct' && a.hitId === mm.hits[2].id), 'AT直撃 → AT記録（契機：直撃）を自動で作る');
ok((await text('#period-badge')) === '区間4', 'AT当選のあとの区間4は朝一ではない');
ok((await text('#view')).includes('強チェリー・400pt台'), '当たりの一覧に契機が出る');

step('さなの区間のスイカ');
await page.click('[data-action="mode"][data-v="sana"]');
ok(await page.locator('#sana-note').isVisible(), 'さな推定 →「集計から外れています」が出る');
for (let i = 0; i < 3; i++) await page.click('[data-action="suika"][data-k="suika"][data-v="1"]');
ok((await text('#view')).includes('スイカ 10回・CZ 2回'), 'さなの区間のスイカは集計に入らない（10回のまま）');
await shot('normal', true);

step('ボーナス：BIG の詳細（終了画面・AT当選あり → AT記録を自動で作る）');
await tab('bonus');
await page.click('.view [data-action="hit-open"][data-id="h1"]');
await sheetOpen();
ok((await page.getAttribute('#sheet [data-action="hd-via"][data-v="pt"]', 'aria-pressed')) === 'true', '詳細シートにも当選契機（規定pt）');
await page.click('#sheet [data-action="hd-end"][data-v="big-kyubey-small"]');
await page.click('#sheet [data-action="hd-at"][data-v="true"]');
await shot('hit-sheet');
await page.click('#sheet [data-action="hd-save"]');
await sheetClosed();
mm = await cur();
const big = mm.hits.find((h) => h.kind === 'big');
ok(big.detail.endScreen === 'big-kyubey-small' && big.at === true, '終了画面・AT当選が保存される');
ok(mm.ats.some((a) => a.trigger === 'bonus' && a.hitId === big.id), 'AT当選あり → AT記録（契機：ボーナス）を自動で作る');
ok(JSON.stringify(mm.periods.map((p) => p.morning)) === '[true,false,false,false]', 'あとから AT当選ありにすると、区間2以降は朝一でなくなる');
ok((await text('#bonus-at')) === '2回', 'ボーナスタブ：うちAT当選 2回（BIG・エピボ）');
await page.click(`.view [data-action="hit-open"][data-id="${mm.hits[1].id}"]`);
await sheetOpen();
ok((await page.locator('#sheet [data-action="hd-at"]').count()) === 0 && (await text('#hd-at-fixed')).includes('AT確定'), 'エピボの詳細シート：AT当選は「あり（AT確定）」で選べない');
await page.click('#sheet [data-action="close-sheet"]');
await sheetClosed();

step('AT中タブ：一覧（契機）と詳細シート');
await tab('at');
ok((await text('#view')).includes('ボーナス経由') && (await text('#view')).includes('AT直撃'), 'AT中タブの一覧に、ボーナス経由・AT直撃');
ok((await text('#view')).includes('AT初当たり 3回'), 'AT初当たり 3回（BIG・エピボ・直撃）');
const bonusAt = mm.ats.find((a) => a.hitId === big.id);
await page.click(`.view [data-action="at-open"][data-id="${bonusAt.id}"]`);
await sheetOpen();
ok((await text('#sheet h2')).includes('の示唆'), 'ATの詳細シートが開く');
ok((await text('#story-info')).includes('18通り'), '最初は「表の並びは18通り」');

step('STORYの順：5→4→3（候補2通り）・1つ戻す・2回目のSTORY');
for (const n of [5, 4, 3]) await page.click(`#sheet [data-action="st-ep"][data-v="${n}"]`);
ok((await text('#story-cur')).replace(/\s/g, '').startsWith('5→4→3'), '押した順に 5→4→3');
ok((await text('#story-info')).includes('この続きの候補2通り') && (await text('#story-info')).includes('設定5以上'), `「この続きの候補2通り、示唆：…」（${await text('#story-info')}）`);
ok(await page.locator('#sheet [data-action="st-ep"][data-v="5"]').isDisabled(), '押した話数は押せない');
await page.click('#sheet [data-action="st-back"]');
ok((await text('#story-info')).includes('この続きの候補3通り'), '［1つ戻す］→ 5→4（候補3通り）');
await page.click('#sheet [data-action="st-ep"][data-v="3"]');
ok(JSON.stringify((await cur()).ats.find((a) => a.id === bonusAt.id).stories) === '[[5,4,3]]', '押すたびに保存される（5→4→3）');
await shot('at-sheet-story');
await page.click('#sheet [data-action="st-new"]');
await page.click('#sheet [data-action="st-ep"][data-v="5"]');
await page.click('#sheet [data-action="st-ep"][data-v="1"]');
ok((await text('#story-info')).includes('設定1否定'), '5→1 は表の1通り（設定1否定）');
await page.click('#sheet [data-action="st-back"]');
await page.click('#sheet [data-action="st-ep"][data-v="4"]');
await page.click('#sheet [data-action="st-ep"][data-v="1"]');
ok((await text('#story-info')).includes('表にない崩れ方') && (await text('#story-info')).includes('設定1否定'), '5→4→1 は表にない崩れ方 → 設定1否定');
ok(JSON.stringify((await cur()).ats.find((a) => a.id === bonusAt.id).stories) === '[[5,4,3],[5,4,1]]', 'STORYを2回入れられる');

step('エンディングのカード（複数枚）・AT終了画面・ユニバプレート・キャラ紹介');
await page.click('#sheet [data-action="card-add"][data-v="card-mannen-zakura"]');
await page.click('#sheet [data-action="card-add"][data-v="card-mannen-zakura"]');
await page.click('#sheet [data-action="card-add"][data-v="witch-iincho"]');
ok((await page.locator('#card-chips .chip').count()) === 3, 'カード3枚（同じカード2枚を含む）');
ok((await text('#sheet [data-action="card-add"][data-v="card-mannen-zakura"]')).includes('×2'), '同じカードは ×2 と出る');
await page.click('#card-chips .chip >> nth=2');
ok(JSON.stringify((await cur()).ats.find((a) => a.id === bonusAt.id).cards) === '["card-mannen-zakura","card-mannen-zakura"]', '上のカードを押すと1枚消える');
await page.click('#sheet [data-action="at-end"][data-v="at-magius"]');
await page.click('#sheet [data-action="at-plate"][data-v="gold"]');
await page.click('#sheet [data-action="intro-add"][data-v="6"]');
await page.click('#sheet [data-action="intro-add"][data-v="0"]');
ok((await page.locator('#sheet [data-action="intro-add"]').count()) === 6, 'キャラ紹介のボタンはデフォルト（①〜④のどれか）と⑤〜⑨の6つ');
ok((await text('#intro-chips')).includes('デフォルト') && (await text('#sheet [data-action="intro-add"][data-v="0"]')).includes('×1'), 'デフォルトも記録できる（0.4.1）');
const atNow = (await cur()).ats.find((a) => a.id === bonusAt.id);
ok(atNow.endScreen === 'at-magius' && atNow.plate === 'gold' && JSON.stringify(atNow.charaIntro) === '[6,0]', 'AT終了画面・プレート・キャラ紹介（デフォルトは 0）が保存される');
const sheetSmall = await page.evaluate(() => [...document.querySelectorAll('#sheet button')].filter((b) => {
  const r = b.getBoundingClientRect();
  return r.width > 0 && r.height < 48 - 0.5;
}).map((b) => b.textContent.trim().slice(0, 10)));
ok(sheetSmall.length === 0, `シートのボタンも48px以上${sheetSmall.length ? `（${sheetSmall.join('、')}）` : ''}`);
await shot('at-sheet-full', true);
await page.click('#sheet .sheet-actions [data-action="close-sheet"]');
await sheetClosed();
ok((await text('#at-list')).includes('STORY 5→4→3／5→4→1') && (await text('#at-list')).includes('カード 2枚'), '一覧に入れた示唆が出る');
ok((await text('#at-effects')).includes('×'), 'AT中の示唆の効きが出る');

step('引き戻しのATを追加（初当たりに数えない）・削除');
await page.click('[data-action="at-add-return"]');
await sheetOpen();
ok((await text('#sheet .sheet-sub')).includes('引き戻し'), '追加すると、そのATのシートが開く');
await page.click('#sheet [data-action="card-add"][data-v="card-fukurou"]');
await page.click('#sheet .sheet-actions [data-action="close-sheet"]');
await sheetClosed();
mm = await cur();
ok(mm.ats.some((a) => a.trigger === 'return' && a.cards[0] === 'card-fukurou'), '引き戻しのATに示唆が入る');
ok((await text('#view')).includes('AT初当たり 3回'), '引き戻しは AT初当たりに数えない（3回のまま）');
ok((await text('#h-at-list ~ .card-sub')).includes('引き戻し 1回') && (await page.locator('#at-effects [data-item="atReturn"]').count()) === 1, '引き戻しの回数と、引き戻し率の効きの欄が出る（0.4.1）');
const ret = mm.ats.find((a) => a.trigger === 'return');
await page.click(`.view [data-action="at-open"][data-id="${ret.id}"]`);
await sheetOpen();
await page.click('#sheet [data-action="at-delete"]');
await answer(true);
await sheetClosed();
ok(!(await cur()).ats.some((a) => a.trigger === 'return'), '引き戻しのATを削除（確認つき）');
ok((await page.locator(`.view [data-action="at-open"][data-id="${bonusAt.id}"]`).count()) === 1, 'ボーナス経由のATは残る');
await shot('at', true);

step('判別：示唆込みの列・判定ラベル・効き');
await tab('result');
const judges = await page.locator('.judge').allInnerTexts();
ok(judges[1] === '高設定寄り', `小さいキュゥべえ（設定6）→ 示唆込みは「高設定寄り」（${judges.join('／')}）`);
ok(await page.locator('svg.chart .bar.s2 text').count() === 6 && await page.locator('svg.chart .bar.s1 text').count() === 6, '棒グラフの12本すべてに数値ラベル');
ok(await page.locator('.effect-row[data-item="bigEnd"]').isVisible(), '項目ごとの効きに BIG終了画面');
for (const id of ['story', 'card', 'atEnd', 'plate', 'charaIntro', 'pt', 'mode']) {
  ok(await page.locator(`.effect-row[data-item="${id}"]`).isVisible(), `項目ごとの効きに ${id}`);
}
ok((await text('.effect-row[data-item="story"]')).includes('示唆込みだけ'), 'STORY は示唆込みの列だけ');
ok((await text('.effect-row[data-item="charaIntro"]')).includes('うちデフォルト 1回'), 'キャラ紹介の効きに、デフォルトの回数（0.4.1）');
ok((await text('.effect-row[data-item="pt"]')).includes('CZ・レア役で300pt台以上 1回'), '当選pt：強チェリー 400pt台は「100〜299pt台ではない」に数える');
ok((await text('.notes')).includes('非公式の解析値') && (await text('.notes')).includes('本人の実践値') && (await text('.notes')).includes('推定設定ごとの集計（追試なし）'), '注意書き（非公式・実践値・集計）');
await shot('result', true);

step('AT当選を「なし」に戻す → 示唆の入った AT 記録は、確認してから消す');
await tab('bonus');
await page.click('.view [data-action="hit-open"][data-id="h1"]');
await sheetOpen();
await page.click('#sheet [data-action="hd-at"][data-v="false"]');
await page.click('#sheet [data-action="hd-save"]');
await page.waitForFunction(() => document.getElementById('modal').open);
ok((await text('#modal')).includes('AT中の示唆'), '示唆が入っているので確認が出る');
await answer(false);
ok((await cur()).ats.some((a) => a.hitId === 'h1'), '「やめる」なら消えない');
await page.click('#sheet [data-action="hd-save"]');
await answer(true);
await sheetClosed();
ok(!(await cur()).ats.some((a) => a.hitId === 'h1'), 'BIG の AT 記録が消える（エピボの AT は残る）');
await page.click('#undo-btn');
ok((await cur()).ats.some((a) => a.hitId === 'h1' && a.stories.length === 2), '［戻す］で AT の記録と示唆が戻る');

step('当たりの削除（確認つき）→ 前後の区間を1つにまとめる');
await tab('normal');
const before = await cur();
await page.click('.view [data-action="hit-open"][data-id="h2"]');
await sheetOpen();
await page.click('#sheet [data-action="hd-delete"]');
await answer(false);
ok((await cur()).hits.length === before.hits.length, '確認で「やめる」なら消えない');
await page.click('#sheet [data-action="hd-delete"]');
await answer(true);
await sheetClosed();
const after = await cur();
ok(after.hits.length === before.hits.length - 1, '確認で「削除」なら消える');
ok(after.periods.length === before.periods.length - 1 && after.hits.find((h) => h.id === 'h3').periodId === 'p2', '区間2と区間3が1つになる（AT直撃は区間2へ）');
await page.click('#undo-btn');
ok(JSON.stringify(await cur()) === JSON.stringify(before), '［戻す］で区間ごと戻る');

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

step('期待収支：交換単価 5.6枚・事前確率のプリセット・続行／ヤメの目安（フェーズ4）');
ok((await page.locator('#money-table .advice').count()) === 2, '判別タブに期待収支（目安は2列）');
await page.click('[data-action="open-settings"]');
await sheetOpen();
ok((await page.locator('#sheet [data-seg="firstHitUse"]').count()) === 0 && (await page.locator('#sheet [data-path="weights.atPerBonus"]').count()) === 1, '「初当たり確率で使うもの」はなくなり、重みは「ボーナス→AT当選」');
ok((await page.inputValue('[data-path="weights.bonus"]')) === '1', 'ボーナス初当たりの重みの既定は1（重なりを直した）');
const settingsSmall = await page.evaluate(() => [...document.querySelectorAll('#sheet button')].filter((b) => {
  const r = b.getBoundingClientRect();
  return r.width > 0 && r.height < 48 - 0.5;
}).map((b) => b.textContent.trim().slice(0, 10)));
ok(settingsSmall.length === 0, `設定のシートのボタンも48px以上${settingsSmall.length ? `（${settingsSmall.join('、')}）` : ''}`);
await page.click('#sheet [data-action="st-seg"][data-path="exchangePreset"][data-v="17.86"]');
await page.click('#sheet [data-action="st-prior"][data-v="low"]');
ok((await page.inputValue('[data-path="prior.0"]')) === '40' && (await page.inputValue('[data-path="prior.5"]')) === '5', '「低設定寄りの例」で6つの欄に 40〜5 が入る');
await page.fill('[data-path="advice.stop"]', '103');
await page.click('#st-save');
ok((await text('#st-err')).includes('ヤメのラインは'), 'ヤメのラインが続行より高いとエラー（保存しない）');
await page.fill('[data-path="advice.stop"]', '99');
await page.click('#st-save');
await sheetClosed();
d = await saved();
ok(Math.abs(d.settings.exchangeYen - 17.86) < 1e-9 && JSON.stringify(d.settings.prior) === '[40,22,15,10,8,5]' && d.settings.advice.stop === 99, '交換単価 17.86円・事前確率（低設定寄りの例）・ヤメ 99% が保存される');
ok((await text('#cash-loss')).includes('約107円'), '貸出20円・交換17.86円 → 現金は1,000円ごとに約107円の損');
ok((await text('#money-table')).includes('時給（800G）') && (await text('#money-table')).includes('枚'), '期待差枚・時給（1時間のG数）');
ok((await text('#prior-note')).includes('低設定寄りの例（いまの設定）') && (await text('#prior-note')).includes('均等'), '事前確率を変えたときの期待機械割（均等・低設定寄りの例）');
ok((await text('#view')).includes('99%未満＝ヤメ'), '目安の説明も 99% になる');
await shot('result-money', true);
await page.click('#undo-btn');
ok((await saved()).settings.exchangeYen === 20 && (await saved()).settings.advice.stop === 100, '［戻す］で設定も戻る');

step('画面を点けたまま（Screen Wake Lock）：押すとすぐ切り替わり、開き直しても覚えている');
await page.click('[data-action="open-settings"]');
await sheetOpen();
if ((await page.locator('#wake-toggle').count()) === 1) {
  ok((await page.getAttribute('#wake-toggle', 'aria-pressed')) === 'false', '既定はオフ（電池を使うため）');
  await page.click('#wake-toggle');
  ok((await page.getAttribute('#wake-toggle', 'aria-pressed')) === 'true' && (await page.evaluate(() => localStorage.getItem('slotnavi:wake'))) === '1', 'オンにすると、すぐ切り替わって slotnavi:wake に覚える');
  await page.waitForFunction(() => document.querySelector('#toast .toast-text').textContent.includes('点けたまま'));
  ok(true, 'お知らせ「画面を点けたままにします」');
  await page.click('#sheet [data-action="close-sheet"]');
  await sheetClosed();
  await page.reload();
  await page.waitForSelector('#app:not([hidden])');
  await page.click('[data-action="open-settings"]');
  await sheetOpen();
  ok((await page.getAttribute('#wake-toggle', 'aria-pressed')) === 'true', '開き直してもオンのまま');
  await page.click('#wake-toggle');
  ok((await page.evaluate(() => localStorage.getItem('slotnavi:wake'))) === '0', 'オフに戻せる');
} else {
  ok((await text('#wake-unsupported')).includes('使えません'), 'この Chrome では使えない → そう書く');
}
await page.click('#sheet [data-action="close-sheet"]');
await sheetClosed();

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

step('前の版の記録：CZ経由の AT は読み込むときに外し、直したデータはすぐ保存する（お知らせは1回だけ）');
const beforeLegacy = await saved();
await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('slotnavi:v1'));
  const mm = d.machines.find((x) => x.id === d.currentId);
  mm.ats.push({ id: 'a99', trigger: 'cz', hitId: null, endScreen: null, plate: null, stories: [[5, 4]], cards: [], charaIntro: [] });
  d.specVersion = 'magireco-2026-12-04';
  localStorage.setItem('slotnavi:v1', JSON.stringify(d));
});
await page.reload();
await page.waitForSelector('#app:not([hidden])');
await page.waitForFunction(() => document.querySelector('#toast .toast-text').textContent.includes('保存データの一部を直しました'));
ok(true, '読み込むと「保存データの一部を直しました」');
d = await saved();
ok(d.machines.every((x) => x.ats.every((a) => a.trigger !== 'cz')) && d.specVersion === beforeLegacy.specVersion, 'CZ経由の AT が外れて、すぐ保存されている');
ok(JSON.stringify(d.machines) === JSON.stringify(beforeLegacy.machines), 'ほかの記録はそのまま');
await page.evaluate(() => { document.querySelector('#toast .toast-text').textContent = ''; });
await page.reload();
await page.waitForSelector('#app:not([hidden])');
await page.waitForTimeout(400);
ok(!(await page.evaluate(() => document.querySelector('#toast .toast-text').textContent.includes('直しました'))), '開き直しても、もうお知らせは出ない');

step('長い台名：上の台の名前は「…」で切れて、はみ出さない。一覧・シートでは折り返す');
const LONG = '架空のとても長い台の名前ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
await page.click('[data-action="open-machines"]');
await sheetOpen();
await page.click('#sheet .m-row.is-current [data-action="m-more"]');
await page.click('#sheet [data-action="m-rename"]');
await page.fill('#ask-text', LONG);
await page.click('#sheet button[type="submit"]');
await sheetClosed();
const longCheck = await page.evaluate(() => {
  const n = document.getElementById('machine-name');
  const s = getComputedStyle(n);
  return { cut: n.scrollWidth > n.clientWidth, ellipsis: s.textOverflow === 'ellipsis', overflow: document.documentElement.scrollWidth - window.innerWidth };
});
ok(longCheck.cut && longCheck.ellipsis && longCheck.overflow <= 0, '上の台の名前は「…」で切れて、画面が横にはみ出さない');
await page.click('[data-action="open-machines"]');
await sheetOpen();
const listOverflow = await page.evaluate(() => { const i = document.querySelector('#sheet .sheet-inner'); return i.scrollWidth - i.clientWidth; });
ok(listOverflow <= 0, '台の一覧でも横にはみ出さない（折り返す）');
await page.click('#sheet .m-row.is-current [data-action="m-more"]');
const menuOverflow = await page.evaluate(() => { const i = document.querySelector('#sheet .sheet-inner'); return i.scrollWidth - i.clientWidth; });
ok(menuOverflow <= 0, '台の操作のシート（見出しに台名）も横にはみ出さない');
await shot('long-name');
await page.click('#sheet [data-action="close-sheet"]');
await sheetClosed();
await page.click('#undo-btn');
ok((await text('#machine-name')) === '架空の123番', '［戻す］で名前が戻る');

step('Pixel 9 の画面幅：ボタンが小さすぎない（48px以上）・隠れない・はみ出さない');
for (const t of ['total', 'normal', 'bonus', 'at', 'result']) {
  await tab(t);
  await page.evaluate(() => { for (const x of document.querySelectorAll('#view details')) x.open = true; }); // 開いた中のボタンも確かめる
  const r = await page.evaluate(() => {
    const small = [];
    for (const b of document.querySelectorAll('#view button, #view summary, .tabbar button, .topbar button')) {
      const rc = b.getBoundingClientRect();
      if (rc.width === 0) continue;
      if (rc.height < 48 - 0.5) small.push(`${b.textContent.trim().slice(0, 12)}(${Math.round(rc.height)})`);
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

step('ダーク表示：背景が暗く、文字・目安・判定ラベルが背景と見分けられる');
await page.emulateMedia({ colorScheme: 'dark' });
const lum = (rgb) => {
  const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const t of ['total', 'normal', 'bonus', 'at', 'result']) {
  await tab(t);
  const c = await page.evaluate(() => {
    const card = document.querySelector('#view .card');
    const h2 = card.querySelector('h2');
    return { body: getComputedStyle(document.body).backgroundColor, card: getComputedStyle(card).backgroundColor, text: getComputedStyle(h2).color };
  });
  ok(lum(c.body) < 0.05 && contrast(c.text, c.card) >= 7, `${t}：ダークで背景が暗い・見出しのコントラスト ${contrast(c.text, c.card).toFixed(1)}`);
}
const chips = await page.evaluate(() => [...document.querySelectorAll('#money-table .advice, .judge')].map((el) => {
  let bg = 'rgb(0, 0, 0)';
  for (let n = el; n; n = n.parentElement) { const b = getComputedStyle(n).backgroundColor; if (!b.includes('rgba(0, 0, 0, 0)') && b !== 'transparent') { bg = b; break; } }
  return { fg: getComputedStyle(el).color, bg, text: el.textContent.trim() };
}));
const worst = Math.min(...chips.map((x) => contrast(x.fg, x.bg)));
ok(chips.length >= 4 && worst >= 4.5, `ダークで目安・判定ラベルの文字のコントラスト 4.5 以上（最小 ${worst.toFixed(1)}）`);
await shot('dark-result', true);
await tab('at');
await shot('dark-at', true);
await page.emulateMedia({ colorScheme: 'light' });
await tab('result');
const chipsLight = await page.evaluate(() => [...document.querySelectorAll('#money-table .advice, .judge')].map((el) => {
  let bg = 'rgb(255, 255, 255)';
  for (let n = el; n; n = n.parentElement) { const b = getComputedStyle(n).backgroundColor; if (!b.includes('rgba(0, 0, 0, 0)') && b !== 'transparent') { bg = b; break; } }
  return { fg: getComputedStyle(el).color, bg };
}));
const worstLight = Math.min(...chipsLight.map((x) => contrast(x.fg, x.bg)));
ok(worstLight >= 4.5, `ライトでも目安・判定ラベルのコントラスト 4.5 以上（最小 ${worstLight.toFixed(1)}）`);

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
