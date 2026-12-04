// 総ゲームタブ：総G・弱チェリー・通常時G（任意。履歴から計算）・回数の補正（設計書の第7章）
// 計算は engine.js を呼ぶだけ。

import { CHERRY_WEAK_DENOM, BONUS_DENOM, AT_DENOM } from './spec.js';
import { countFirstHits, observedDenominator, sumNormalGLog, atPerBonusRate } from './engine.js';
import {
  $, esc, fmtInt, denom, pct, buzz, askNumber, openSheet, closeSheet, updateSheet, sheetHead, numpadKeys, applyNumpadKey,
} from './ui.js';
import { icon } from './icons.js';

/** 設定1〜6の値の表（いまの値に一番近い設定に印） */
function settingTable(values, current, fmt = (v) => v.toFixed(1)) {
  let near = -1;
  if (Number.isFinite(current)) {
    let best = Infinity;
    values.forEach((v, i) => { const d = Math.abs(v - current); if (d < best) { best = d; near = i; } });
  }
  return `<table class="set-table">
    <thead><tr>${values.map((_, i) => `<th scope="col">設定${i + 1}</th>`).join('')}</tr></thead>
    <tbody><tr>${values.map((v, i) => `<td class="${i === near ? 'near' : ''}">${i === near ? '<span class="sr-only">いまに近い：</span>' : ''}${fmt(v)}</td>`).join('')}</tr></tbody>
  </table>`;
}

export function render(ctx) {
  const { m, settings } = ctx;
  const o = m.obs;
  const c = countFirstHits(m);
  const cherryN = settings.cherryDenominator === 'normal' ? o.normalG : o.totalG;
  const cherryRate = observedDenominator(o.cherry, cherryN);
  const ng = o.normalG;
  const bonusRate = observedDenominator(c.bonus, ng);
  const atRate = observedDenominator(c.at, ng);
  const perBonus = c.bonus > 0 ? c.bonusAt / c.bonus : null;
  const rateTable = atPerBonusRate(settings.atDirectRate);
  const cherryItem = ctx.result.items.find((it) => it.id === 'cherry');

  return `
  <section class="card" aria-labelledby="h-total">
    <div class="card-head"><h2 id="h-total">総ゲーム数</h2><span class="card-sub">ユニメモの総G</span></div>
    <button type="button" class="big-value" data-action="tg-input" aria-label="総ゲーム数を直接入力（いま ${fmtInt(o.totalG)}G）">
      <span class="big-num" id="total-g">${fmtInt(o.totalG)}</span><span class="big-unit">G</span>
    </button>
    <div class="btn-grid cols-3">
      <button type="button" class="btn btn-step" data-action="tg-add" data-v="50">+50</button>
      <button type="button" class="btn btn-step" data-action="tg-add" data-v="100">+100</button>
      <button type="button" class="btn btn-step" data-action="tg-add" data-v="500">+500</button>
    </div>
    <div class="btn-grid cols-2 mt-8">
      <button type="button" class="btn" data-action="tg-add" data-v="-50">−50</button>
      <button type="button" class="btn" data-action="tg-input">直接入力</button>
    </div>
  </section>

  <section class="card" aria-labelledby="h-cherry">
    <div class="card-head"><h2 id="h-cherry">弱チェリー</h2><span class="card-sub">ユニメモの弱チェリー</span></div>
    <div class="counter">
      <button type="button" class="btn counter-minus" data-action="ch-add" data-v="-1" aria-label="弱チェリー −1">−1</button>
      <output class="counter-num" id="cherry-count" aria-live="polite">${fmtInt(o.cherry)}<span class="counter-unit">回</span></output>
      <button type="button" class="btn btn-primary counter-plus" data-action="ch-add" data-v="1" aria-label="弱チェリー +1">＋1</button>
    </div>
    <button type="button" class="btn btn-block btn-small mt-8" data-action="ch-input">回数を直接入力</button>
    <p class="rate-line">いまの出現率 <b id="cherry-rate">${denom(cherryRate)}</b>
      <span class="muted">（${settings.cherryDenominator === 'normal' ? '通常時G' : '総G'} ${cherryN ? fmtInt(cherryN) : '未入力'}）</span></p>
    ${settingTable(CHERRY_WEAK_DENOM, cherryRate)}
    ${cherryItem?.note ? `<p class="hint">${icon('info')} ${esc(cherryItem.note)}</p>` : ''}
  </section>

  <section class="card" aria-labelledby="h-normal">
    <div class="card-head"><h2 id="h-normal">通常時G（任意）</h2></div>
    <button type="button" class="big-value small" data-action="ng-input" aria-label="通常時Gを直接入力">
      <span class="big-num" id="normal-g">${ng === null ? '未入力' : fmtInt(ng)}</span>${ng === null ? '' : '<span class="big-unit">G</span>'}
    </button>
    <div class="btn-grid cols-2">
      <button type="button" class="btn" data-action="ng-input">直接入力</button>
      <button type="button" class="btn" data-action="ng-history">履歴から計算</button>
    </div>
    <p class="hint">入れたときだけ、ボーナス・AT直撃の初当たり確率を計算に入れます（通常時のGあたり）。台データの当たり履歴のG数から計算できます。</p>
    <dl class="kv">
      <div><dt>ボーナス初当たり</dt><dd><b>${denom(bonusRate)}</b>（${c.bonus}回）</dd></div>
      <div><dt>ボーナス→AT当選</dt><dd id="per-bonus"><b>${perBonus === null ? '—' : pct(perBonus)}</b>（${c.bonusAt}／${c.bonus}回）</dd></div>
      <div><dt>AT初当たり（参考）</dt><dd><b>${denom(atRate)}</b>（${c.at}回）</dd></div>
    </dl>
    <p class="hint">ATはボーナス経由か AT直撃なので、計算では「ボーナス初当たり」「ボーナスのうちAT当選の割合」「AT直撃（示唆込み）」に分けます（同じATを二重に数えないため）。エピボはAT確定。AT当選が未入力のボーナスは「なし」として数えます。</p>
    <details class="more">
      <summary>設定1〜6の初当たり確率・AT当選の割合</summary>
      <p class="table-cap">ボーナス初当たり</p>${settingTable(BONUS_DENOM, bonusRate, (v) => v.toFixed(0))}
      <p class="table-cap">ボーナス→AT当選（AT初当たりから AT直撃の分を引いた割合）</p>${settingTable(rateTable, perBonus, (v) => `${(100 * v).toFixed(1)}%`)}
      <p class="table-cap">AT初当たり（参考。計算には使わない）</p>${settingTable(AT_DENOM, atRate, (v) => v.toFixed(0))}
    </details>
  </section>

  <section class="card" aria-labelledby="h-adjust">
    <div class="card-head"><h2 id="h-adjust">回数の補正</h2><span class="card-sub">記録がない分</span></div>
    <p class="hint">打つ前の当たりなど、記録していない回数を足します（台選びでデータカウンタの回数だけ見たときなど）。ATの補正は「ボーナスのうちATに当たった回数」として数えます（直撃は少ないので区別しません）。</p>
    ${adjustRow('ボーナス', 'bonusAdjust', c.bonusRecorded, c.bonusAdjust)}
    ${adjustRow('AT', 'atAdjust', c.atRecorded, c.atAdjust, 'ボーナス経由')}
  </section>`;
}

const adjustRow = (label, key, recorded, adjust, sub = '') => `
  <div class="adjust-row">
    <div class="adjust-text"><span class="adjust-label">${label}${sub ? `<span class="muted">（${sub}）</span>` : ''}</span><span class="muted">記録 ${recorded}回 ＋ 補正</span></div>
    <div class="stepper">
      <button type="button" class="btn" data-action="adj" data-k="${key}" data-v="-1" aria-label="${label}の補正 −1" ${adjust <= 0 ? 'disabled' : ''}>−</button>
      <output class="stepper-num" id="adj-${key}">${adjust}</output>
      <button type="button" class="btn" data-action="adj" data-k="${key}" data-v="1" aria-label="${label}の補正 +1">＋</button>
    </div>
  </div>`;

// ---- 操作 -------------------------------------------------------------------

export const actions = {
  'tg-add'(el, ctx) {
    const v = Number(el.dataset.v);
    const now = ctx.m.obs.totalG;
    if (now + v < 0) return;
    ctx.commit((d, m) => { m.obs.totalG = Math.max(0, m.obs.totalG + v); }, `総G ${v > 0 ? '+' : '−'}${Math.abs(v)}（${fmtInt(now + v)}G）`);
  },
  async 'tg-input'(el, ctx) {
    const v = await askNumber({ title: '総ゲーム数', sub: 'ユニメモの総G', value: ctx.m.obs.totalG || null, unit: 'G', max: 999999 });
    if (v === undefined) return;
    ctx.commit((d, m) => { m.obs.totalG = v ?? 0; }, `総G を ${fmtInt(v ?? 0)}G にしました`);
  },
  'ch-add'(el, ctx) {
    const v = Number(el.dataset.v);
    if (ctx.m.obs.cherry + v < 0) return;
    buzz();
    ctx.commit((d, m) => { m.obs.cherry += v; }, `弱チェリー ${v > 0 ? '+1' : '−1'}（${ctx.m.obs.cherry + v}回）`);
  },
  async 'ch-input'(el, ctx) {
    const v = await askNumber({
      title: '弱チェリー', sub: 'ユニメモの弱チェリー回数（総Gと同じ範囲の数）', value: ctx.m.obs.cherry || null, unit: '回', max: 99999,
    });
    if (v === undefined) return;
    ctx.commit((d, m) => { m.obs.cherry = v ?? 0; }, `弱チェリー を ${fmtInt(v ?? 0)}回 にしました`);
  },
  async 'ng-input'(el, ctx) {
    const v = await askNumber({
      title: '通常時G', sub: '当たりの間のG数の合計（ボーナス・AT中を除く）', value: ctx.m.obs.normalG, unit: 'G', max: 999999,
      allowEmpty: true, emptyLabel: '未入力に戻す',
    });
    if (v === undefined) return;
    ctx.commit((d, m) => { m.obs.normalG = v; }, v === null ? '通常時Gを未入力にしました' : `通常時G を ${fmtInt(v)}G にしました`);
  },
  'ng-history'(el, ctx) { openHistorySheet(ctx); },
  'adj'(el, ctx) {
    const key = el.dataset.k;
    const v = Number(el.dataset.v);
    if (ctx.m.obs[key] + v < 0) return;
    const label = key === 'bonusAdjust' ? 'ボーナス' : 'AT';
    ctx.commit((d, m) => { m.obs[key] += v; }, `${label}の補正 ${v > 0 ? '+1' : '−1'}`);
  },
};

// ---- 履歴から計算（シート）-----------------------------------------------------------

function openHistorySheet(ctx) {
  const o = ctx.m.obs;
  const st = { log: [...o.normalGLog], text: '', hamari: 0 };
  const logSum = sumNormalGLog(st.log, 0);
  if (Number.isFinite(o.normalG) && o.normalG >= logSum) st.hamari = o.normalG - logSum;

  const html = () => `
    ${sheetHead('通常時Gを履歴から計算', '台データの当たり履歴のG数を、1件ずつ入れる')}
    <div class="np-display small"><output id="hs-cur" aria-live="polite">${st.text === '' ? '—' : Number(st.text).toLocaleString('ja-JP')}</output><span class="np-unit">G</span></div>
    ${numpadKeys()}
    <div class="btn-grid cols-2 mt-8">
      <button type="button" class="btn btn-primary" data-hs="add" ${st.text === '' ? 'disabled' : ''}>${icon('plus')}履歴に追加</button>
      <button type="button" class="btn" data-hs="hamari" ${st.text === '' ? 'disabled' : ''}>いまのハマりGにする</button>
    </div>
    <div class="hs-list" aria-label="入れた履歴">
      ${st.log.length === 0 ? '<p class="muted">まだありません</p>' : st.log.map((g, i) => `
        <button type="button" class="chip" data-hs="del" data-i="${i}" aria-label="${i + 1}件目 ${g}G を消す">${i + 1}. ${fmtInt(g)}G ${icon('close')}</button>`).join('')}
    </div>
    <dl class="kv">
      <div><dt>履歴の合計（${st.log.length}件）</dt><dd>${fmtInt(sumNormalGLog(st.log, 0))}G</dd></div>
      <div><dt>いまのハマりG</dt><dd>${fmtInt(st.hamari)}G ${st.hamari ? `<button type="button" class="link-btn" data-hs="hamari0">0にする</button>` : ''}</dd></div>
      <div class="kv-total"><dt>通常時G</dt><dd id="hs-total">${fmtInt(sumNormalGLog(st.log, st.hamari))}G</dd></div>
    </dl>
    <div class="sheet-actions"><button type="button" class="btn btn-primary" data-hs="save">通常時Gに入れる</button></div>`;

  const onKey = (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('back');
  };
  const press = (k) => { st.text = applyNumpadKey(st.text, k, 6); updateSheet(html()); };
  openSheet(html(), () => document.removeEventListener('keydown', onKey));
  document.addEventListener('keydown', onKey);
  $('#sheet').querySelector('.sheet-inner').addEventListener('click', (e) => {
    const k = e.target.closest('[data-np]');
    if (k) { press(k.dataset.np); return; }
    const b = e.target.closest('[data-hs]');
    if (!b || b.disabled) return;
    const act = b.dataset.hs;
    if (act === 'add') { st.log.push(Number(st.text)); st.text = ''; }
    else if (act === 'hamari') { st.hamari = Number(st.text); st.text = ''; }
    else if (act === 'hamari0') st.hamari = 0;
    else if (act === 'del') st.log.splice(Number(b.dataset.i), 1);
    else if (act === 'save') {
      const total = sumNormalGLog(st.log, st.hamari);
      closeSheet();
      ctx.commit((d, m) => { m.obs.normalGLog = [...st.log]; m.obs.normalG = total; }, `通常時G を ${fmtInt(total)}G にしました（履歴 ${st.log.length}件）`);
      return;
    }
    updateSheet(html());
  });
}
