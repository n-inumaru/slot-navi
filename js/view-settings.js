// 設定（判別タブの歯車）：計算の設定・実機で確かめること（第13章）の切り替え・判定ラベル・交換単価・続行／ヤメの目安・
// 画面を点けたまま・バックアップ・全データ削除
// 保存は「保存する」ボタンだけ（入力欄の Enter はキーボードを閉じるだけ）。値の範囲は storage.js の sanitizeSettings で直す。
// 「画面を点けたまま」だけは押すとすぐ切り替わる（端末ごと。保存キー slotnavi:wake）。

import { SPEC_VERSION, PRIOR_EXAMPLES } from './spec.js';
import { defaultSettings, sanitizeSettings } from './storage.js';
import {
  $, $$, esc, parseNum, openSheet, closeSheet, sheetHead, calmEnter, confirmDialog,
} from './ui.js';

const num = (path, label, value, { scale = 1, unit = '', hint = '' } = {}) => `
  <label class="field field-num">
    <span class="field-label">${esc(label)}${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}</span>
    <span class="input-wrap"><input class="input" inputmode="decimal" autocomplete="off" data-path="${path}" data-scale="${scale}" value="${esc(+(value * scale).toFixed(4))}">${unit ? `<span class="suffix">${esc(unit)}</span>` : ''}</span>
  </label>`;

const six = (path, label, values, unit = '') => `
  <fieldset class="six">
    <legend class="field-label">${esc(label)}</legend>
    <div class="six-grid">${values.map((v, i) => `
      <label class="six-cell"><span>設${i + 1}</span><input class="input" inputmode="decimal" autocomplete="off" data-path="${path}.${i}" data-scale="1" value="${esc(v)}" aria-label="${esc(label)} 設定${i + 1}${unit}"></label>`).join('')}</div>
  </fieldset>`;

const toggle = (path, on, label, sub = '') => `
  <button type="button" class="toggle" data-action="st-toggle" data-path="${path}" aria-pressed="${on ? 'true' : 'false'}">
    <span class="toggle-text"><span class="toggle-label">${esc(label)}</span>${sub ? `<span class="toggle-sub">${esc(sub)}</span>` : ''}</span>
    <span class="toggle-switch" aria-hidden="true"></span>
  </button>`;

const seg = (path, label, options, current, sub = '') => `
  <div class="field">
    <span class="field-label">${esc(label)}${sub ? `<span class="field-hint">${esc(sub)}</span>` : ''}</span>
    <div class="choices cols-${options.length}" data-seg="${path}">${options.map(([v, l]) => `
      <button type="button" class="choice" data-action="st-seg" data-path="${path}" data-v="${esc(v)}" aria-pressed="${String(v) === String(current)}"><span class="choice-label">${esc(l)}</span></button>`).join('')}</div>
  </div>`;

const EXCHANGE = [['20', '等価（20円）'], ['17.86', '5.6枚（17.86円）'], ['custom', 'その他']];

function html(s, appVersion, wake = { supported: false, on: false }) {
  const exPreset = EXCHANGE.find(([v]) => v !== 'custom' && Math.abs(Number(v) - s.exchangeYen) < 0.005)?.[0] ?? 'custom';
  return `
  ${sheetHead('設定', '仮の数字・実機で確かめることは、ここで変えられます')}
  <form class="form settings" id="settings-form" novalidate>
    <p class="field-error" id="st-err" role="alert"></p>

    <h3 class="sec-title">実機で確かめること（設計書の第13章）</h3>
    ${toggle('excludeSanaSuika', s.excludeSanaSuika, 'さなの区間のスイカを集計から外す', '推定がさなの区間は、スイカ→CZ率の集計に入れない（自信度が低くても外す）')}
    ${seg('cherryDenominator', '弱チェリーの分母', [['total', '総G'], ['normal', '通常時G']], s.cherryDenominator, '全状態共通の確率なら総G')}
    ${toggle('cherryZeroIsData', s.cherryZeroIsData, '弱チェリー0回もデータとして使う', 'オフ＝0回のうちは未入力扱い（数え忘れ対策）')}
    ${toggle('atDirectMorning', s.atDirectMorning, '朝一の区間のAT直撃も数える', 'オフ＝朝一の直撃は記録だけ')}
    ${seg('atDirectColumn', 'AT直撃を入れる列', [['hint', '示唆込みだけ'], ['number', '数字のみにも']], s.atDirectColumn)}
    ${seg('hintPlainLevel', '強弱の記載がない示唆（STORYなど）', [['strong', '強として読む'], ['weak', '弱として読む']], s.hintPlainLevel)}

    <h3 class="sec-title">事前確率</h3>
    <p class="hint">設定1〜6の見込みの比（合計は自動で1にします）。均等なら全部1。<b>期待機械割と続行・ヤメの目安は、事前確率で大きく変わります。</b></p>
    <div class="btn-grid cols-2 mb-8">
      <button type="button" class="btn btn-small" data-action="st-prior" data-v="uniform">均等にする</button>
      <button type="button" class="btn btn-small" data-action="st-prior" data-v="low">低設定寄りの例</button>
    </div>
    ${six('prior', '事前確率', s.prior)}
    <p class="hint">低設定寄りの例＝40・22・15・10・8・5（例であって、実際の店の分布ではありません）。</p>

    <h3 class="sec-title">項目の重み（0〜5。仮の数字）</h3>
    <div class="num-grid">
      ${num('weights.cherry', '弱チェリー', s.weights.cherry)}
      ${num('weights.czSuika', 'スイカ→CZ', s.weights.czSuika)}
      ${num('weights.bonus', 'ボーナス初当たり', s.weights.bonus)}
      ${num('weights.atPerBonus', 'ボーナス→AT当選', s.weights.atPerBonus, { hint: 'ボーナスのうち' })}
      ${num('weights.episode', 'エピボのキャラ', s.weights.episode)}
      ${num('weights.mitama', 'みたま発展', s.weights.mitama)}
      ${num('weights.mode', '推定モード', s.weights.mode)}
      ${num('weights.atDirect', 'AT直撃', s.weights.atDirect)}
      ${num('weights.atReturn', '引き戻し', s.weights.atReturn, { hint: '推測値なので0.5' })}
    </div>

    <h3 class="sec-title">示唆（仮の数字）</h3>
    <div class="num-grid">
      ${num('hintWeights.weak', '示唆（弱）の倍率', s.hintWeights.weak, { unit: '倍' })}
      ${num('hintWeights.strong', '示唆（強）の倍率', s.hintWeights.strong, { unit: '倍' })}
      ${num('epsilon', '「以上」「否定」の下限 ε', s.epsilon)}
      ${num('empirical.w', '終了画面の集計の重み', s.empirical.w)}
      ${num('empirical.alpha', '集計の水増し α', s.empirical.alpha)}
    </div>
    ${six('introDefaultPct', 'キャラ紹介のデフォルト（①〜④）の割合 %（体感）', s.introDefaultPct)}
    <p class="hint">キャラ紹介のうち、デフォルトが出る割合。全部同じ数にすると、デフォルトは判別に効きません。</p>

    <h3 class="sec-title">推定モードの自信度 c（0〜1）</h3>
    <div class="num-grid cols-3">
      ${num('modeConf.high', '高', s.modeConf.high)}
      ${num('modeConf.mid', '中', s.modeConf.mid)}
      ${num('modeConf.low', '低', s.modeConf.low)}
    </div>

    <h3 class="sec-title">AT直撃（本人の実践値。通常時Gあたり 1/x）</h3>
    ${six('atDirectRate', 'AT直撃 1/x', s.atDirectRate)}

    <h3 class="sec-title">引き戻し率（ブログの推測値。引き戻し÷AT終了）</h3>
    ${six('atReturnPct', '引き戻し率 %', s.atReturnPct)}
    <p class="hint">既定は推測値（設定1・2＝5〜7%、3・4＝8〜10%、5・6＝12〜15%）の真ん中。解析サイトに設定別の値はありません。</p>

    <h3 class="sec-title">当選pt台（推定設定ごとの集計・追試なし）</h3>
    <div class="num-grid cols-3">
      ${num('ptEarly.low', '設定1〜3', s.ptEarly.low, { scale: 100, unit: '%', hint: '100〜299pt台' })}
      ${num('ptEarly.high', '設定4〜6', s.ptEarly.high, { scale: 100, unit: '%', hint: '100〜299pt台' })}
      ${num('ptEarly.w', '重み', s.ptEarly.w)}
    </div>

    <h3 class="sec-title">判定ラベル（仮）</h3>
    <div class="num-grid cols-3">
      ${num('judge.infoRatio', '情報不足', s.judge.infoRatio, { unit: '倍', hint: '最大÷最小がこれ未満' })}
      ${num('judge.high', '高設定寄り', s.judge.high, { scale: 100, unit: '%', hint: '設定4以上' })}
      ${num('judge.low', '低設定寄り', s.judge.low, { scale: 100, unit: '%', hint: '設定4以上' })}
    </div>

    <h3 class="sec-title">収支</h3>
    ${seg('exchangePreset', '交換単価（1枚あたり）', EXCHANGE, exPreset)}
    <div class="num-grid cols-3">
      ${num('exchangeYen', '交換単価', s.exchangeYen, { unit: '円' })}
      ${num('lendYen', '貸出単価', s.lendYen, { unit: '円' })}
      ${num('gPerHour', '1時間のG数', s.gPerHour, { unit: 'G' })}
    </div>
    <p class="hint">期待収支＝1,000Gあたり 3×(期待機械割−1)×1000枚 × 交換単価。貸出単価は、現金で打ったときの損を出すのに使います。</p>

    <h3 class="sec-title">続行／ヤメの目安（期待機械割）</h3>
    <div class="num-grid cols-2">
      ${num('advice.keep', '続行', s.advice.keep, { unit: '%', hint: 'これ以上なら続行' })}
      ${num('advice.stop', 'ヤメ', s.advice.stop, { unit: '%', hint: 'これ未満ならヤメ' })}
    </div>
    <p class="hint">その間は「様子見」。判定が「情報不足」のあいだは「まだ判断できない」と出します。</p>

    <div class="sheet-actions sticky">
      <button type="button" class="btn" data-action="st-defaults">既定に戻す</button>
      <button type="submit" class="btn btn-primary" id="st-save">保存する</button>
    </div>
  </form>

  <h3 class="sec-title">画面</h3>
  ${wake.supported
    ? `<button type="button" class="toggle" data-action="wake-toggle" id="wake-toggle" aria-pressed="${wake.on ? 'true' : 'false'}">
      <span class="toggle-text"><span class="toggle-label">画面を点けたままにする</span><span class="toggle-sub">このアプリを開いているあいだ、画面が暗くならない（電池を使います）。押すとすぐ切り替わります（この端末だけ）</span></span>
      <span class="toggle-switch" aria-hidden="true"></span>
    </button>`
    : '<p class="hint" id="wake-unsupported">この端末のブラウザでは「画面を点けたままにする」が使えません。</p>'}

  <h3 class="sec-title">データ</h3>
  <p class="hint">データはこの端末の中だけにあります（外に送りません）。ときどきバックアップを書き出してください。</p>
  <div class="btn-grid cols-2">
    <button type="button" class="btn" data-action="bk-export">バックアップを書き出す</button>
    <button type="button" class="btn" data-action="bk-import">バックアップを読み込む</button>
  </div>
  ${typeof navigator.share === 'function' ? '<button type="button" class="btn btn-block mt-8" data-action="bk-share">バックアップを共有で送る（LINEなど）</button>' : ''}
  <button type="button" class="btn btn-danger btn-block mt-12" data-action="data-reset">全データを削除</button>
  <p class="hint mt-12">アプリの版 ${esc(appVersion)}・数値データの版 ${esc(SPEC_VERSION)}</p>`;
}

export function openSettings(ctx) {
  openSheet(html(ctx.settings, ctx.appVersion, ctx.wake));
  const form = $('#settings-form');
  calmEnter(form);
  form.addEventListener('submit', (e) => { e.preventDefault(); save(ctx); });
  // 交換単価を直接変えたら、プリセットの選択を合わせる
  $('[data-path="exchangeYen"]', form).addEventListener('input', (e) => {
    const v = parseNum(e.target.value);
    const preset = EXCHANGE.find(([p]) => p !== 'custom' && Math.abs(Number(p) - v) < 0.005)?.[0] ?? 'custom';
    for (const b of $$('[data-seg="exchangePreset"] .choice', form)) b.setAttribute('aria-pressed', String(b.dataset.v === preset));
  });
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys[keys.length - 1]] = value;
}

function save(ctx) {
  const form = $('#settings-form');
  const s = JSON.parse(JSON.stringify(ctx.settings));
  const errors = [];
  for (const input of $$('input[data-path]', form)) {
    const v = parseNum(input.value);
    if (v === null || Number.isNaN(v)) {
      input.setAttribute('aria-invalid', 'true');
      errors.push(input.closest('label')?.querySelector('.field-label, span')?.textContent?.trim() || input.dataset.path);
      continue;
    }
    input.removeAttribute('aria-invalid');
    setPath(s, input.dataset.path, v / Number(input.dataset.scale || 1));
  }
  for (const b of $$('[data-action="st-toggle"]', form)) setPath(s, b.dataset.path, b.getAttribute('aria-pressed') === 'true');
  for (const group of $$('[data-seg]', form)) {
    if (group.dataset.seg === 'exchangePreset') continue;
    const on = $('[aria-pressed="true"]', group);
    if (on) setPath(s, group.dataset.seg, on.dataset.v);
  }
  if (errors.length) {
    $('#st-err').textContent = `数字で入れてください：${errors.slice(0, 3).join('、')}${errors.length > 3 ? ' ほか' : ''}`;
    $('#st-err').scrollIntoView({ block: 'center' });
    return;
  }
  if (s.judge.low >= s.judge.high) {
    $('#st-err').textContent = '判定ラベル：低設定寄りは、高設定寄りより小さくしてください';
    $('#st-err').scrollIntoView({ block: 'center' });
    return;
  }
  if (s.advice.stop > s.advice.keep) {
    $('#st-err').textContent = '続行／ヤメの目安：ヤメのラインは、続行のライン以下にしてください';
    $('#st-err').scrollIntoView({ block: 'center' });
    return;
  }
  const warnings = [];
  const clean = sanitizeSettings(s, warnings);
  closeSheet();
  ctx.commit((d) => { d.settings = clean; }, warnings.length ? '設定を保存しました（範囲の外の値を直しました）' : '設定を保存しました');
}

export const actions = {
  'st-toggle'(el) { el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true')); },
  'st-seg'(el) {
    const group = el.closest('[data-seg]');
    for (const b of $$('.choice', group)) b.setAttribute('aria-pressed', String(b === el));
    if (group.dataset.seg === 'exchangePreset' && el.dataset.v !== 'custom') {
      $('[data-path="exchangeYen"]').value = el.dataset.v;
    }
  },
  // 事前確率のプリセット：6つの欄に入れるだけ（保存は［保存する］）
  'st-prior'(el) {
    const v = PRIOR_EXAMPLES[el.dataset.v];
    if (!v) return;
    v.forEach((x, i) => { $(`[data-path="prior.${i}"]`).value = String(x); });
  },
  // 画面を点けたまま：押すとすぐ切り替わる（端末ごとの設定。バックアップには入れない）
  async 'wake-toggle'(el, ctx) {
    const on = el.getAttribute('aria-pressed') !== 'true';
    el.setAttribute('aria-pressed', String(on));
    await ctx.wake.set(on);
  },
  async 'st-defaults'(el, ctx) {
    const ok = await confirmDialog({ title: '設定を既定に戻しますか？', message: '台の記録はそのままです（元に戻すで戻せます）', okLabel: '既定に戻す' });
    if (!ok) return;
    closeSheet();
    ctx.commit((d) => { d.settings = defaultSettings(); }, '設定を既定に戻しました');
  },
  'open-settings'(el, ctx) { openSettings(ctx); },
};
