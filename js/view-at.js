// AT中タブ（フェーズ3。設計書の第7章「AT中」）：ATの記録の一覧と、ATの詳細シート
// 詳細シート：STORYの順（途中まで可・複数回）・エンディングのカード（複数枚）・AT終了画面・ユニバプレート・STORYキャラ紹介（デフォルト・⑤〜⑨）
// 2026-12-05（0.4.1）：キャラ紹介のデフォルト（①〜④のどれか）も記録して数える。引き戻しの回数は「引き戻し率」として判別に使う（示唆込み）
// 入れた内容は押すたびに保存する（ホールで、シートを閉じてしまっても消えないように）。計算は engine.js（示唆込みの列）。
// AT の契機：ボーナス経由・直撃は当たりの記録から自動（syncAtRecords）。引き戻しはここで追加（初当たりに数えない）。
// CZ で当たるのはボーナスなので、CZ経由の AT はない（前の版の記録は読み込むときに外す。2026-12-05 ユーザー指摘）。

import { AT_END_SCREENS, PLATES, CARDS, CHARA_INTROS, storyInfo, eventOptions } from './events.js';
import { createAt, nextId } from './storage.js';
import { countFirstHits } from './engine.js';
import { esc, hhmm, buzz, openSheet, closeSheet, updateSheet, sheetHead, choiceButtons, confirmDialog } from './ui.js';
import { TRIGGER_LABELS, KIND_LABELS, hitLabel } from './labels.js';
import { ratioText } from './chart.js';
import { icon } from './icons.js';

const END_MAP = new Map(AT_END_SCREENS.map((s) => [s.id, s]));
const PLATE_MAP = new Map(PLATES.map((s) => [s.id, s]));
const CARD_MAP = new Map(CARDS.map((s) => [s.id, s]));
const INTRO_MAP = new Map(CHARA_INTROS.map((s) => [s.id, s]));
/** AT中の示唆の項目（engine の ITEM_DEFS の id） */
const AT_ITEMS = ['story', 'card', 'atEnd', 'plate', 'charaIntro', 'atReturn'];
/** 効きの欄の回数の書き方 */
const effectCount = (it) => {
  if (it.id === 'card') return `${it.count}枚`;
  if (it.id === 'atReturn') return `引き戻し ${it.detail.k}回／AT終了 ${it.detail.n}回`;
  return `${it.count}件`;
};

const arrow = (s) => (Array.isArray(s) ? s : [...String(s)]).join('→');

/** AT 1件の中身を1行で（一覧用） */
export function atSummary(a) {
  const parts = [];
  if (a.stories.length) parts.push(`STORY ${a.stories.map(arrow).join('／')}`);
  if (a.cards.length) parts.push(`カード ${a.cards.length}枚`);
  if (a.endScreen) parts.push(`終了画面：${END_MAP.get(a.endScreen)?.label ?? '?'}`);
  if (a.plate) parts.push(`プレート：${PLATE_MAP.get(a.plate)?.label ?? '?'}`);
  if (a.charaIntro.length) parts.push(`キャラ紹介 ${a.charaIntro.map((n) => INTRO_MAP.get(n)?.label ?? '?').join(' ')}`);
  return parts.length ? parts.join('・') : 'AT中の示唆 未入力';
}

/**
 * STORY の「この続きの候補○通り、示唆：…」の文（events の storyInfo から）
 * @param {ReturnType<typeof storyInfo>} info
 * @param {number} len 入れた話数
 */
export function storyText(info, len) {
  if (!info.valid) return '';
  if (len === 0) return `表の並びは${info.candidates}通り。見た順に話数を押すと、候補を絞り込みます`;
  if (info.candidates > 0) {
    if (len === 5 || info.candidates === 1) {
      const h = info.hinted[0];
      return `${len === 5 ? 'この並び' : `この続きは1通り（${arrow(h.order)}）`}、示唆：${h.meaning}`;
    }
    if (info.candidates <= 3) {
      return `この続きの候補${info.candidates}通り、示唆：${info.hinted.map((h) => `${arrow(h.order)}＝${h.meaning}`).join('／')}（平均して計算）`;
    }
    const meanings = [...new Set(info.hinted.map((h) => h.meaning))];
    return `この続きの候補${info.candidates}通り、示唆：${meanings.join('／')}（平均して計算）`;
  }
  if (info.rule) return `表にない崩れ方：${info.rule.meaning}`;
  return '表にない並び（示唆なし）';
}

export function render(ctx) {
  const { m } = ctx;
  const hitMap = new Map(m.hits.map((h) => [h.id, h]));
  const c = countFirstHits(m);
  const list = m.ats.map((a, i) => ({ a, no: i + 1 })).reverse();
  const effects = AT_ITEMS.map((id) => ctx.result.items.find((it) => it.id === id)).filter(Boolean);
  const returns = m.ats.filter((a) => a.trigger === 'return').length;
  return `
  <section class="card" aria-labelledby="h-at-list">
    <div class="card-head"><h2 id="h-at-list">ATの記録</h2><span class="card-sub">${m.ats.length}件・AT初当たり ${c.at}回・引き戻し ${returns}回</span></div>
    ${list.length === 0 ? '<p class="muted">まだありません。ボーナスで「AT当選あり」・AT直撃を記録すると、ここに出ます。</p>' : `<ul class="rows" id="at-list">${list.map(({ a, no }) => {
      const h = a.hitId ? hitMap.get(a.hitId) : null;
      return `<li><button type="button" class="row" data-action="at-open" data-id="${esc(a.id)}">
        <span class="row-main"><span class="kind-badge t-${a.trigger}">${esc(TRIGGER_LABELS[a.trigger])}</span>
          <span class="row-title">AT ${no}</span>
          <span class="row-meta">${h ? `${esc(KIND_LABELS[h.kind])}・${esc(hitLabel(h))} ${esc(hhmm(h.createdAt))}` : ''}</span></span>
        <span class="row-sub">${esc(atSummary(a))}</span>
      </button></li>`;
    }).join('')}</ul>`}
    <button type="button" class="btn btn-block mt-12" data-action="at-add-return">${icon('plus')}引き戻しのATを追加</button>
    <p class="hint">タップして、AT中の示唆（STORYの順・エンディングのカード・AT終了画面・ユニバプレート・キャラ紹介）を入れます。ボーナス経由・直撃のATは、元の当たりから自動で作ります。引き戻しは初当たりに数えません（示唆は数えます）。</p>
    <p class="hint">引き戻しの回数は「引き戻し率」（引き戻し÷AT終了）として判別に使います（示唆込みの列・推測値）。セット継続・特殊セット継続は引き戻しではありません（ATの続き）。いまのATは、終わって次の当たりを記録するまで数えません。</p>
  </section>

  <section class="card" aria-labelledby="h-at-effect">
    <div class="card-head"><h2 id="h-at-effect">AT中の示唆の効き</h2><span class="card-sub">示唆込みの列</span></div>
    <dl class="kv" id="at-effects">${effects.map((it) => `<div data-item="${esc(it.id)}"><dt>${esc(it.label)}</dt><dd>${it.used
      ? `<b class="${it.effect61 >= 0 ? 'pos-text' : 'neg-text'}">${ratioText(it.effect61)}</b> <span class="muted">${esc(effectCount(it))}</span>`
      : `<span class="muted">${esc(it.id === 'atReturn' && it.note ? it.note : '入力なし')}</span>`}</dd></div>`).join('')}</dl>
    <p class="hint">設定6が設定1より何倍出やすいか（数字のみの列には入りません）。示唆の倍率（弱1.2・強2）・キャラ紹介のデフォルトの割合（体感）・引き戻し率（推測値）は仮の数字です。くわしくは「判別」タブ。</p>
  </section>`;
}

// ---- 詳細シート ------------------------------------------------------------------

/** 開いているシート：どの AT か、どの STORY を入力中か（null＝次に押すと新しい STORY） */
let sheet = null;

function sheetHtml(ctx) {
  const { m } = ctx;
  const idx = m.ats.findIndex((x) => x.id === sheet.atId);
  const a = m.ats[idx];
  if (!a) return `${sheetHead('ATの記録')}<p class="muted">このATの記録はありません</p>`;
  const h = a.hitId ? m.hits.find((x) => x.id === a.hitId) : null;
  const opts = eventOptions(ctx.settings);
  const editing = sheet.edit !== null && Array.isArray(a.stories[sheet.edit]) ? a.stories[sheet.edit] : null;
  const cur = editing || [];
  const info = storyInfo(cur, opts);
  const countOf = (list, v) => list.filter((x) => x === v).length;

  return `
    ${sheetHead(`AT ${idx + 1} の示唆`, `${TRIGGER_LABELS[a.trigger]}${h ? `・${KIND_LABELS[h.kind]}・${hitLabel(h)}` : ''}・押すたびに保存`)}

    <h3 class="sec-title first">STORYの順</h3>
    ${a.stories.length ? `<ul class="story-list" id="story-list">${a.stories.map((s, k) => `
      <li class="story-row ${k === sheet.edit ? 'is-editing' : ''}">
        <div class="story-row-text"><span class="story-row-title">STORY ${k + 1}：${esc(arrow(s))}${s.length < 5 ? '（途中）' : ''}${k === sheet.edit ? '<span class="badge badge-current">入力中</span>' : ''}</span>
          <span class="story-row-sub">${esc(storyText(storyInfo(s, opts), s.length))}</span></div>
        <button type="button" class="icon-btn" data-action="st-edit" data-i="${k}" aria-label="STORY ${k + 1} を直す" ${k === sheet.edit ? 'disabled' : ''}>${icon('edit')}</button>
        <button type="button" class="icon-btn" data-action="st-del" data-i="${k}" aria-label="STORY ${k + 1} を消す">${icon('trash')}</button>
      </li>`).join('')}</ul>` : ''}
    <div class="story-box">
      <p class="field-label">${editing ? `STORY ${sheet.edit + 1} を入力中` : `STORY ${a.stories.length + 1}（話数を押すと始まる）`}</p>
      <div class="story-cur" id="story-cur" aria-live="polite">${[0, 1, 2, 3, 4].map((j) => `<span class="story-slot ${cur[j] ? 'filled' : ''}">${cur[j] ?? '・'}</span>`).join('<span class="story-arrow" aria-hidden="true">→</span>')}</div>
      <p class="story-info" id="story-info">${esc(storyText(info, cur.length))}</p>
      <div class="choices cols-5 mt-8">${[1, 2, 3, 4, 5].map((n) => `
        <button type="button" class="choice ep-btn" data-action="st-ep" data-v="${n}" ${cur.includes(n) || cur.length >= 5 ? 'disabled' : ''}><span class="choice-label">${n}話</span></button>`).join('')}</div>
      <div class="btn-grid cols-2 mt-8">
        <button type="button" class="btn btn-small" data-action="st-back" ${editing ? '' : 'disabled'}>${icon('back')}1つ戻す</button>
        <button type="button" class="btn btn-small" data-action="st-new" ${editing ? '' : 'disabled'}>${icon('plus')}次のSTORYを入れる</button>
      </div>
      <p class="hint">見た順に話数を押します（途中まででよい。SPストーリーを挟んでも、1〜5話の順だけ）。STORYをもう一度見たら「次のSTORYを入れる」。途中までのときは、表の並び（18通り）のうち合うものの平均で計算します。</p>
    </div>

    <h3 class="sec-title">エンディングのカード</h3>
    <div class="chip-list" id="card-chips">${a.cards.length ? a.cards.map((cid, k) => `
      <button type="button" class="chip" data-action="card-del" data-i="${k}" aria-label="${esc(CARD_MAP.get(cid)?.label)} を1枚消す">${esc(CARD_MAP.get(cid)?.label)} ${icon('close')}</button>`).join('') : '<p class="muted">まだありません</p>'}</div>
    <div class="choices cols-2">${CARDS.map((cd) => {
      const n = countOf(a.cards, cd.id);
      return `<button type="button" class="choice" data-action="card-add" data-v="${esc(cd.id)}">
        <span class="choice-label">${esc(cd.label)}${n ? ` <span class="count-pill">×${n}</span>` : ''}</span><span class="choice-sub">${esc(cd.meaning)}</span></button>`;
    }).join('')}</div>
    <p class="hint">1回のエンディングで複数枚出たら、見た枚数だけ押します（同じカードを2回見たら2回）。押し間違いは、上に並んだカードを押すと1枚消えます。</p>

    <h3 class="sec-title">AT終了画面</h3>
    ${choiceButtons('at-end', [...AT_END_SCREENS.map((s) => ({ v: s.id, label: s.label, sub: s.empirical === 'default' ? '集計では低設定にやや多い' : s.meaning })), { v: '', label: '未入力' }], a.endScreen ?? '', 'cols-2 tall')}

    <h3 class="sec-title">ユニバプレート</h3>
    ${choiceButtons('at-plate', [...PLATES.map((p) => ({ v: p.id, label: p.label, sub: p.meaning })), { v: '', label: '未入力' }], a.plate ?? '', 'cols-4')}
    <p class="hint">AT終了時のサブ液晶。確度は中（「管理人予想」と書くサイトあり）。「なし」は計算に入れません。</p>

    <h3 class="sec-title">STORYキャラ紹介</h3>
    <div class="chip-list" id="intro-chips">${a.charaIntro.length ? a.charaIntro.map((n, k) => `
      <button type="button" class="chip" data-action="intro-del" data-i="${k}" aria-label="キャラ紹介 ${esc(INTRO_MAP.get(n)?.label)} を消す">${esc(INTRO_MAP.get(n)?.label)} ${icon('close')}</button>`).join('') : '<p class="muted">まだありません</p>'}</div>
    <div class="choices cols-1">${CHARA_INTROS.filter((c) => c.hint || c.id === 0).map((c) => {
      const n = c.id === 0 ? a.charaIntro.filter((x) => INTRO_MAP.get(x)?.isDefault).length : countOf(a.charaIntro, c.id);
      const label = c.id === 0 ? 'デフォルト（①〜④のどれか）' : `${c.label} ${c.meaning}`;
      const dp = ctx.settings.introDefaultPct;
      const sub = c.id === 0 ? `示唆なしの並び。低設定にやや多い（体感：設定1で${dp[0]}%・設定6で${dp[5]}%）` : c.chars;
      return `<button type="button" class="choice" data-action="intro-add" data-v="${c.id}">
        <span class="choice-label">${esc(label)}${n ? ` <span class="count-pill">×${n}</span>` : ''}</span><span class="choice-sub">${esc(sub)}</span></button>`;
    }).join('')}</div>
    <details class="more small"><summary>①〜④（デフォルト）の見分け方</summary><ul class="plain-list">
      ${CHARA_INTROS.filter((c) => c.isDefault && c.id > 0).map((c) => `<li>${esc(c.label)}：${esc(c.chars)}</li>`).join('')}</ul></details>
    <p class="hint">ストーリーコンプリート後や、エンブリオ・イブ覚醒中に引いたストーリーで出ます。紹介されるキャラの順で見分けます。デフォルトでも最後に小さいキュゥべえが出たら⑨を押します。</p>

    <div class="sheet-actions sticky">
      ${a.hitId ? '' : `<button type="button" class="btn btn-danger" data-action="at-delete">${icon('trash')}このATを削除</button>`}
      <button type="button" class="btn btn-primary" data-action="close-sheet">閉じる</button>
    </div>`;
}

export function openAtSheet(id, ctx) {
  if (!ctx.m.ats.some((a) => a.id === id)) return;
  sheet = { atId: id, edit: null };
  openSheet(sheetHtml(ctx), () => { sheet = null; });
}

const redraw = (ctx) => { if (sheet) updateSheet(sheetHtml(ctx.fresh())); };

/**
 * 開いている AT を変えて、すぐ保存する。fn(at, 台) が false を返したら変えない。
 * お知らせ（トースト）はシートのボタンに重ならないよう、消すときだけ出す。
 */
function commitAt(ctx, fn, message) {
  const id = sheet?.atId;
  if (!id) return;
  ctx.commit((d, m) => {
    const a = m.ats.find((x) => x.id === id);
    if (!a) return false;
    return fn(a, m) === false ? false : undefined;
  }, message);
  redraw(ctx);
}

export const actions = {
  'at-open'(el, ctx) { openAtSheet(el.dataset.id, ctx); },
  'at-add-return'(el, ctx) {
    let id = null;
    const ok = ctx.commit((d, m) => {
      id = nextId('a', m.ats);
      m.ats.push(createAt({ id, trigger: 'return', hitId: null }));
    }, '引き戻しのATを追加しました（初当たりには数えません）');
    if (ok && id) openAtSheet(id, ctx.fresh());
  },
  async 'at-delete'(el, ctx) {
    const id = sheet?.atId;
    if (!id) return;
    const ok = await confirmDialog({ title: 'このATの記録を削除しますか？', message: '入れた示唆も一緒に消えます（元に戻すで戻せます）', okLabel: '削除', danger: true });
    if (!ok) return;
    closeSheet();
    ctx.commit((d, m) => { m.ats = m.ats.filter((a) => a.id !== id); }, 'ATの記録を削除しました');
  },

  // STORY の順
  'st-ep'(el, ctx) {
    const n = Number(el.dataset.v);
    buzz();
    commitAt(ctx, (a) => {
      const s = sheet.edit !== null ? a.stories[sheet.edit] : null;
      if (!s) {
        a.stories.push([n]);
        sheet.edit = a.stories.length - 1;
        return undefined;
      }
      if (s.length >= 5 || s.includes(n)) return false;
      s.push(n);
      return undefined;
    });
  },
  'st-back'(el, ctx) {
    commitAt(ctx, (a) => {
      const s = a.stories[sheet.edit];
      if (!s) return false;
      s.pop();
      if (s.length === 0) { a.stories.splice(sheet.edit, 1); sheet.edit = null; }
      return undefined;
    });
  },
  'st-new'(el, ctx) { sheet.edit = null; redraw(ctx); },
  'st-edit'(el, ctx) { sheet.edit = Number(el.dataset.i); redraw(ctx); },
  'st-del'(el, ctx) {
    const i = Number(el.dataset.i);
    commitAt(ctx, (a) => {
      if (!a.stories[i]) return false;
      a.stories.splice(i, 1);
      if (sheet.edit === i) sheet.edit = null;
      else if (sheet.edit !== null && sheet.edit > i) sheet.edit -= 1;
      return undefined;
    }, `STORY ${i + 1} を消しました`);
  },

  // エンディングのカード（複数枚）
  'card-add'(el, ctx) {
    const v = el.dataset.v;
    buzz();
    commitAt(ctx, (a) => { a.cards.push(v); });
  },
  'card-del'(el, ctx) {
    const i = Number(el.dataset.i);
    commitAt(ctx, (a) => { if (i >= a.cards.length) return false; a.cards.splice(i, 1); return undefined; }, 'カードを1枚消しました');
  },

  // AT終了画面・ユニバプレート
  'at-end'(el, ctx) { const v = el.dataset.v || null; commitAt(ctx, (a) => { a.endScreen = v; }); },
  'at-plate'(el, ctx) { const v = el.dataset.v || null; commitAt(ctx, (a) => { a.plate = v; }); },

  // STORYキャラ紹介（デフォルト＝0・⑤〜⑨）
  'intro-add'(el, ctx) {
    const n = Number(el.dataset.v);
    buzz();
    commitAt(ctx, (a) => { a.charaIntro.push(n); });
  },
  'intro-del'(el, ctx) {
    const i = Number(el.dataset.i);
    commitAt(ctx, (a) => { if (i >= a.charaIntro.length) return false; a.charaIntro.splice(i, 1); return undefined; }, 'キャラ紹介を消しました');
  },
};
