// 判別タブ：事後確率のグラフ（数字のみ／示唆込み）・要約・事前＝均等との比較・項目ごとの効き・判定ラベル・注意・注意書き
// 計算は engine.js の computeResult の結果を表示するだけ。

import { SOURCES, SPEC_VERSION, PRIOR_EXAMPLES } from './spec.js';
import { GROUP_LABELS, COLUMN_LABELS, summarize, normalizePrior } from './engine.js';
import { esc, pct, fmtInt } from './ui.js';
import { posteriorChart, effectBar, ratioText } from './chart.js';
import { icon } from './icons.js';

const ROWS = [
  ['atLeast3', '設定3以上'],
  ['atLeast4', '設定4以上'],
  ['atLeast5', '設定5以上'],
  ['six', '設定6'],
];

const judgeChip = (col) => `
  <div class="judge-row">
    <span class="judge-col">${esc(col.label)}</span>
    <span class="judge j-${col.judge.id}">${esc(col.judge.label)}</span>
    <span class="judge-sub">設定4以上 <b>${pct(col.judge.atLeast4)}</b></span>
  </div>`;

/** 項目の「何を使ったか」を短く */
function itemDetail(it) {
  const d = it.detail || {};
  switch (it.id) {
    case 'cherry': return `${d.k}回 ／ ${d.n ?? 0}G`;
    case 'suikaCz': return `CZ ${d.k} ／ スイカ ${d.n}${d.excludedSuika ? `（さなの区間 ${d.excludedSuika} を除く）` : ''}`;
    case 'bonus': return `${d.k}回 ／ 通常時 ${d.n}G`;
    case 'atPerBonus': return `AT当選 ${d.k} ／ ボーナス ${d.n}回${d.epi ? `（エピボ ${d.epi}回はAT確定）` : ''}${d.unknown ? `・AT当選が未入力の ${d.unknown}回は「なし」として数える` : ''}`;
    case 'atDirect': return `${d.k}回 ／ 通常時 ${d.n}G${d.morningExcluded ? `（朝一 ${d.morningExcluded}回は除く）` : ''}`;
    case 'atReturn': return `引き戻し ${d.k}回 ／ AT終了 ${d.n}回${d.pending ? '（いまのATは結果待ちなので数えない）' : ''}`;
    case 'charaIntro': return `${it.count}回${d.defaults ? `（うちデフォルト ${d.defaults}回）` : ''}`;
    case 'pt': return `100〜299pt台 ${d.early}回・300〜899pt台 ${d.late}回${d.rareLate ? `（うちCZ・レア役で300pt台以上 ${d.rareLate}回）` : ''}`;
    case 'episode': return `${it.count}回${d.excluded ? `（集計外 ${d.excluded}）` : ''}`;
    case 'mode': return `${it.count}回${d.merged ? `（同じ抽選の結果を見ている ${d.merged}区間は1回にまとめた）` : ''}`;
    case 'card': return `${it.count}枚`;
    case 'story': return `${it.count}回（途中までは表の並びの平均）`;
    case 'atEnd': case 'plate': case 'bigEnd': return `${it.count}回`;
    default: return `${it.count}件`;
  }
}

const signed = (v, unit) => `${v >= 0 ? '+' : '−'}${fmtInt(Math.round(Math.abs(v)))}${unit}`;
const yenText = (v) => `${+Number(v).toFixed(2)}円`;
/** データがないときの期待機械割（事前確率だけで決まる値） */
const basePayout = (prior) => summarize(normalizePrior([...prior])).payout;

/** 期待収支・続行／ヤメの目安・事前確率の影響（フェーズ4。計算は engine の money・advice・summaryLowPrior） */
function moneyCard(ctx, r) {
  const s = ctx.settings;
  const num = r.columns.number;
  const hint = r.columns.hint;
  const uniformPrior = r.prior.every((p) => Math.abs(p - 1 / 6) < 1e-12);
  const low = normalizePrior([...PRIOR_EXAMPLES.low]);
  const isLowExample = r.prior.every((p, i) => Math.abs(p - low[i]) < 1e-9);
  const cell = (c, f) => `<td>${f(c)}</td>`;
  const row = (label, f, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th>${cell(num, f)}${cell(hint, f)}</tr>`;
  const priorRows = [
    ...(uniformPrior || isLowExample ? [] : [['いまの事前確率', (c) => c.summary.payout]]),
    [uniformPrior ? '均等（いまの設定）' : '均等', (c) => c.summaryUniform.payout],
    [isLowExample ? '低設定寄りの例（いまの設定）' : '低設定寄りの例', (c) => c.summaryLowPrior.payout],
  ];
  const loss = num.money.cashLossPer1000Yen;
  return `
  <section class="card" aria-labelledby="h-money">
    <div class="card-head"><h2 id="h-money">期待収支</h2><span class="card-sub">1,000Gあたり・交換 ${esc(yenText(s.exchangeYen))}</span></div>
    <table class="sum-table money-table" id="money-table">
      <thead><tr><th></th><th scope="col">数字のみ</th><th scope="col">示唆込み</th></tr></thead>
      <tbody>
        ${row('目安', (c) => `<span class="advice a-${c.advice.id}">${esc(c.advice.label)}</span>`, 'advice-row')}
        ${row('期待機械割', (c) => `${c.summary.payout.toFixed(1)}%`)}
        ${row('期待差枚', (c) => signed(c.money.diffPer1000, '枚'))}
        ${row('期待収支', (c) => signed(c.money.yenPer1000, '円'))}
        ${row(`時給（${fmtInt(s.gPerHour)}G）`, (c) => signed(c.money.yenPerHour, '円'), 'payout')}
      </tbody>
    </table>
    <p class="hint">目安（設定で変更可）：期待機械割が${esc(String(s.advice.keep))}%以上＝続行、${esc(String(s.advice.stop))}%未満＝ヤメ、その間＝様子見。判定が「情報不足」のあいだは「まだ判断できない」。</p>
    <div class="note warn" id="prior-note">
      <p><b>期待機械割は、事前確率で大きく変わります。</b>事前確率は「この店がどの設定をどれくらい使うか」の見込みです。データが少ないうちは、ほぼ事前確率だけで決まります（何も入れていなければ、均等で約${basePayout(PRIOR_EXAMPLES.uniform).toFixed(1)}%、低設定寄りの例で約${basePayout(PRIOR_EXAMPLES.low).toFixed(1)}%）。続行・ヤメは、事前確率を店に合わせてから見てください（判別タブの歯車 → 事前確率）。</p>
      <table class="sum-table prior-table mt-8">
        <caption class="table-cap">いまのデータで、事前確率を変えたときの期待機械割</caption>
        <thead><tr><th scope="col">事前確率</th><th scope="col">数字のみ</th><th scope="col">示唆込み</th></tr></thead>
        <tbody>${priorRows.map(([label, f]) => `<tr><th scope="row">${esc(label)}</th><td>${f(num).toFixed(1)}%</td><td>${f(hint).toFixed(1)}%</td></tr>`).join('')}</tbody>
      </table>
      <p class="small mt-8">低設定寄りの例＝設定1〜6が 40・22・15・10・8・5%（例であって、実際の店の分布ではありません）。</p>
    </div>
    ${loss > 0 ? `<p class="hint" id="cash-loss">現金で打つと、貸出${esc(yenText(s.lendYen))}と交換${esc(yenText(s.exchangeYen))}の差で、1,000円ごとに約${fmtInt(Math.round(loss))}円の損があります（持ち玉なら損はありません）。上の期待収支には入れていません。</p>` : ''}
    <p class="hint">期待値は、長く打ったときの平均です。1日の収支は大きくぶれます。</p>
  </section>`;
}

export function render(ctx) {
  const r = ctx.result;
  const num = r.columns.number;
  const hint = r.columns.hint;
  const uniformPrior = r.prior.every((p) => Math.abs(p - 1 / 6) < 1e-12);

  const used = r.items.filter((it) => it.used);
  const scale = Math.max(Math.log(3), ...used.map((it) => Math.abs(it.effect61)));
  const groups = r.groups.map((g) => {
    const its = r.items.filter((it) => it.group === g.id);
    const u = its.filter((it) => it.used);
    const nu = its.filter((it) => !it.used);
    return `<div class="effect-group">
      <h3 class="effect-head">${esc(GROUP_LABELS[g.id])}<span class="muted">${u.length ? `合計 ${ratioText(g.effect61)}` : 'まだなし'}</span></h3>
      ${u.map((it) => `
        <div class="effect-row" data-item="${esc(it.id)}">
          <div class="effect-text"><span class="effect-label">${esc(it.label)}</span><span class="effect-val ${it.effect61 >= 0 ? 'pos-text' : 'neg-text'}">${ratioText(it.effect61)}</span></div>
          ${effectBar(it.effect61, scale)}
          <div class="effect-sub">${esc(itemDetail(it))}${it.columns.includes('number') ? '' : '・示唆込みだけ'}${it.weight !== 1 && !it.label.includes('重み') ? `・重み${it.weight}` : ''}</div>
        </div>`).join('')}
      ${nu.length ? `<details class="more small"><summary>使っていない項目（${nu.length}）</summary><ul class="plain-list">
        ${nu.map((it) => `<li>${esc(it.label)}：${esc(it.note || '入力なし')}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  }).join('');

  const sumRow = (key, label) => `<tr><th scope="row">${label}</th>
    <td>${pct(num.summary[key])}${uniformPrior ? '' : `<span class="muted">（${pct(num.summaryUniform[key])}）</span>`}</td>
    <td>${pct(hint.summary[key])}${uniformPrior ? '' : `<span class="muted">（${pct(hint.summaryUniform[key])}）</span>`}</td></tr>`;

  return `
  <section class="card" aria-labelledby="h-result">
    <div class="card-head"><h2 id="h-result">判別</h2>
      <button type="button" class="icon-btn" data-action="open-settings" aria-label="設定">${icon('gear')}</button></div>
    <div class="judges">${judgeChip(num)}${judgeChip(hint)}</div>
    ${posteriorChart([
    { key: 'number', label: COLUMN_LABELS.number, values: num.posterior },
    { key: 'hint', label: COLUMN_LABELS.hint, values: hint.posterior },
  ])}
    <p class="hint">判定（仮）：最大÷最小が${ctx.settings.judge.infoRatio}倍未満は「情報不足」、設定4以上が${pct(ctx.settings.judge.high)}以上で「高設定寄り」・${pct(ctx.settings.judge.low)}以下で「低設定寄り」（設定で変更可）。</p>
  </section>

  <section class="card" aria-labelledby="h-summary">
    <div class="card-head"><h2 id="h-summary">要約</h2></div>
    <table class="sum-table">
      <thead><tr><th></th><th scope="col">数字のみ</th><th scope="col">示唆込み</th></tr></thead>
      <tbody>
        ${ROWS.map(([k, l]) => sumRow(k, l)).join('')}
        <tr class="payout"><th scope="row">期待機械割</th>
          <td>${num.summary.payout.toFixed(1)}%${uniformPrior ? '' : `<span class="muted">（${num.summaryUniform.payout.toFixed(1)}%）</span>`}</td>
          <td>${hint.summary.payout.toFixed(1)}%${uniformPrior ? '' : `<span class="muted">（${hint.summaryUniform.payout.toFixed(1)}%）</span>`}</td></tr>
      </tbody>
    </table>
    <p class="hint">${uniformPrior ? '事前確率は均等（設定1〜6が同じ）です。設定で、店の傾向などに合わせて変えられます。' : '（　）の中は、事前確率を均等にしたときの値です。'}</p>
  </section>

  ${moneyCard(ctx, r)}

  ${r.warnings.length ? `<section class="card card-warn" aria-labelledby="h-warn">
    <div class="card-head"><h2 id="h-warn">${icon('warn')} 入力の確認</h2></div>
    <ul class="plain-list" id="warnings">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
  </section>` : ''}

  <section class="card" aria-labelledby="h-effect">
    <div class="card-head"><h2 id="h-effect">項目ごとの効き</h2></div>
    <p class="hint">設定6が設定1より何倍出やすいか（重みをかけたあと）。右＝高設定寄り、左＝低設定寄り。</p>
    ${groups}
  </section>

  <section class="card notes" aria-labelledby="h-notes">
    <div class="card-head"><h2 id="h-notes">注意</h2></div>
    <ul class="plain-list">
      ${SOURCES.map((s) => `<li>${esc(s.label)}。${esc(s.note)}。</li>`).join('')}
      <li><b>設定4・5・6の区別は、ほとんどできません</b>（数字の差が小さく、集計も4・5・6を分けられない）。</li>
      <li>確率は「この台がどの設定か」の見込みで、出玉や勝ちを保証するものではありません。判定ラベルは仮のものです。</li>
      <li>数値データの版：${esc(SPEC_VERSION)}・アプリの版：${esc(ctx.appVersion)}</li>
    </ul>
  </section>`;
}

export const actions = {};
