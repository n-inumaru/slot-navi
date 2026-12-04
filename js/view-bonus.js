// ボーナスタブ：ボーナスの記録の一覧と、当たりの詳細シート（設計書の第7章）
// 詳細シート：BIG＝終了画面、みたま＝発展先、エピボ＝キャラ・黒江チャレンジ経由、AT当選（あり→AT記録を自動で作る）

import { PT_VALUES } from './spec.js';
import { BIG_END_SCREENS } from './events.js';
import { BONUS_KINDS, AT_CERTAIN_KINDS, MITAMA_HATTEN, EPI_CHARAS, VIA_IDS, syncAtRecords, atHasDetail, removeHit } from './storage.js';
import { countFirstHits } from './engine.js';
import {
  esc, hhmm, openSheet, closeSheet, updateSheet, sheetHead, choiceButtons, toggleButton, confirmDialog,
} from './ui.js';
import { KIND_LABELS, HATTEN_LABELS, HATTEN_SUBS, EPI_LABELS, EPI_SUBS, VIA_LABELS, ptShort, hitLabel } from './labels.js';
import { icon } from './icons.js';

const BIG_MAP = new Map(BIG_END_SCREENS.map((s) => [s.id, s]));
const atText = (at) => (at === true ? 'AT当選あり' : at === false ? 'AT当選なし' : 'AT当選 未入力');

/** 当たり1件の中身を1行で（一覧用） */
export function hitSummary(h) {
  if (h.kind === 'atDirect') return 'ATの記録（契機：直撃）あり';
  const parts = [];
  if (h.kind === 'big') parts.push(h.detail?.endScreen ? `終了画面：${BIG_MAP.get(h.detail.endScreen)?.label ?? '?'}` : '終了画面 未入力');
  if (h.kind === 'mitama') parts.push(h.detail?.hatten ? `発展：${HATTEN_LABELS[h.detail.hatten]}` : '発展先 未入力');
  if (h.kind === 'epi') {
    parts.push(h.detail?.chara ? `キャラ：${EPI_LABELS[h.detail.chara]}` : 'キャラ 未入力');
    if (h.detail?.kuroeChallenge) parts.push('黒江チャレンジ経由');
  }
  parts.push(atText(h.at));
  return parts.join('・');
}

const missing = (h) => (h.kind === 'big' && !h.detail?.endScreen) || (h.kind === 'mitama' && !h.detail?.hatten)
  || (h.kind === 'epi' && !h.detail?.chara) || (BONUS_KINDS.includes(h.kind) && h.at === null);

export function render(ctx) {
  const { m } = ctx;
  const list = m.hits.filter((h) => BONUS_KINDS.includes(h.kind)).reverse();
  const c = countFirstHits(m);
  const count = (k) => m.hits.filter((h) => h.kind === k).length;
  const periodNo = new Map(m.periods.map((x, i) => [x.id, i + 1]));
  return `
  <section class="card" aria-labelledby="h-bonus">
    <div class="card-head"><h2 id="h-bonus">ボーナスの記録</h2><span class="card-sub">${list.length}件</span></div>
    <p class="rate-line">BIG ${count('big')}・みたま ${count('mitama')}・エピボ ${count('epi')}　／　ボーナス初当たり ${c.bonus}回${c.bonusAdjust ? `（補正 ${c.bonusAdjust}を含む）` : ''}・うちAT当選 <b id="bonus-at">${c.bonusAt}回</b>${c.bonusAtUnknown ? `（AT当選が未入力 ${c.bonusAtUnknown}回は「なし」として計算）` : ''}</p>
    ${list.length === 0 ? '<p class="muted">まだありません。「通常時」タブの「当たりを記録」で BIG・みたま・エピボ を記録すると、ここに出ます。</p>' : `<ul class="rows">${list.map((h) => `
      <li><button type="button" class="row ${missing(h) ? 'row-missing' : ''}" data-action="hit-open" data-id="${esc(h.id)}">
        <span class="row-main"><span class="kind-badge k-${h.kind}">${esc(KIND_LABELS[h.kind])}</span>
          <span class="row-title">${esc(hitLabel(h))}</span>
          <span class="row-meta">区間${periodNo.get(h.periodId) ?? '?'} ${esc(hhmm(h.createdAt))}</span></span>
        <span class="row-sub">${missing(h) ? `${icon('info')} ` : ''}${esc(hitSummary(h))}</span>
      </button></li>`).join('')}</ul>`}
    <p class="hint">タップして、終了画面・発展先・キャラ・AT当選を入れます。AT当選を「あり」にすると、ATの記録（契機：ボーナス）を自動で作ります。エピボはAT確定なので、記録した時点で「あり」です。</p>
  </section>`;
}

// ---- 詳細シート -------------------------------------------------------------

/** 編集中の当たり（保存するまで、データは変えない） */
let draft = null;

function sheetHtml(ctx) {
  const h = draft;
  const isBonus = BONUS_KINDS.includes(h.kind);
  let detail = '';
  if (h.kind === 'big') {
    detail = `<p class="field-label mt-12">BIG終了画面</p>
      ${choiceButtons('hd-end', BIG_END_SCREENS.map((s) => ({ v: s.id, label: s.label, sub: s.meaning.replace('（集計では低設定にやや多い）', '') })), h.detail.endScreen ?? '', 'cols-2 tall')}
      ${h.detail.endScreen ? '<button type="button" class="link-btn" data-action="hd-end-clear">終了画面を未入力に戻す</button>' : ''}`;
  } else if (h.kind === 'mitama') {
    detail = `<p class="field-label mt-12">発展先</p>
      ${choiceButtons('hd-hatten', MITAMA_HATTEN.map((v) => ({ v, label: HATTEN_LABELS[v], sub: HATTEN_SUBS[v] })), h.detail.hatten ?? '', 'cols-3')}`;
  } else if (h.kind === 'epi') {
    detail = `<p class="field-label mt-12">キャラ</p>
      ${choiceButtons('hd-chara', EPI_CHARAS.map((v) => ({ v, label: EPI_LABELS[v], sub: EPI_SUBS[v] || '' })), h.detail.chara ?? '', 'cols-3')}
      <div class="mt-8">${toggleButton('hd-kuroe', h.detail.kuroeChallenge === true, '黒江チャレンジ経由', '経由したエピボは集計から外れます')}</div>`;
  }
  return `
    ${sheetHead('当たりの詳細', `${KIND_LABELS[h.kind]}・${hitLabel(h)}`)}
    <p class="field-label">種類</p>
    ${choiceButtons('hd-kind', ['big', 'mitama', 'epi', 'atDirect'].map((v) => ({ v, label: KIND_LABELS[v] })), h.kind, 'cols-4')}
    <p class="field-label mt-12">当選契機</p>
    ${choiceButtons('hd-via', [...VIA_IDS.map((v) => ({ v, label: VIA_LABELS[v] }))], h.via ?? '', 'cols-4')}
    <p class="field-label mt-12">${h.via && h.via !== 'pt' ? '当たったときのpt台' : '当選pt台（規定pt）'}</p>
    ${choiceButtons('hd-pt', [...PT_VALUES.map((v) => ({ v, label: ptShort(v) })), { v: '', label: '不明' }], h.pt ?? '', 'cols-4 compact')}
    ${detail}
    ${AT_CERTAIN_KINDS.includes(h.kind) ? `<p class="field-label mt-12">AT当選</p>
      <p class="fixed-val" id="hd-at-fixed">あり（エピボはAT確定）</p>`
    : isBonus ? `<p class="field-label mt-12">AT当選</p>
      ${choiceButtons('hd-at', [{ v: 'true', label: 'あり' }, { v: 'false', label: 'なし' }, { v: 'null', label: '未入力' }], String(h.at), 'cols-3')}
      <p class="hint">未入力のままだと「なし」として計算します。</p>`
    : '<p class="hint mt-12">AT直撃は、ATの記録（契機：直撃）を自動で作ります。</p>'}
    ${isBonus && h.at === true ? '<p class="hint">AT中の示唆（STORY・カード・終了画面など）は「AT中」タブで入れます。</p>' : ''}
    <div class="sheet-actions sticky">
      <button type="button" class="btn btn-danger" data-action="hd-delete">${icon('trash')}削除</button>
      <button type="button" class="btn btn-primary" data-action="hd-save">保存する</button>
    </div>`;
}

export function openHitSheet(id, ctx) {
  const h = ctx.m.hits.find((x) => x.id === id);
  if (!h) return;
  draft = JSON.parse(JSON.stringify(h));
  draft.detail = { endScreen: null, hatten: null, chara: null, kuroeChallenge: false, ...draft.detail };
  openSheet(sheetHtml(ctx), () => { draft = null; });
}

const redraw = (ctx) => updateSheet(sheetHtml(ctx));

/** 保存・削除の前に、消える AT の記録に詳細（フェーズ3の示唆）が入っていないか確かめる */
async function confirmAtRemoval(machine) {
  const { removed } = syncAtRecords(machine);
  if (!removed.some(atHasDetail)) return true;
  return confirmDialog({
    title: 'ATの記録を消します',
    message: 'このATの記録に、AT中の示唆（STORY・カードなど）が入っています。一緒に消えます（元に戻すで戻せます）。',
    okLabel: '消す', danger: true,
  });
}

export const actions = {
  'hd-kind'(el, ctx) {
    const before = draft.kind;
    draft.kind = el.dataset.v;
    // エピボは AT確定。エピボから別の種類に直したら、AT当選は未入力に戻す（エピボだったので「あり」になっていただけ）
    if (AT_CERTAIN_KINDS.includes(draft.kind)) draft.at = true;
    else if (AT_CERTAIN_KINDS.includes(before) && BONUS_KINDS.includes(draft.kind)) draft.at = null;
    redraw(ctx);
  },
  'hd-via'(el, ctx) { draft.via = el.dataset.v; redraw(ctx); },
  'hd-pt'(el, ctx) { draft.pt = el.dataset.v === '' ? null : Number(el.dataset.v); redraw(ctx); },
  'hd-end'(el, ctx) { draft.detail.endScreen = el.dataset.v; redraw(ctx); },
  'hd-end-clear'(el, ctx) { draft.detail.endScreen = null; redraw(ctx); },
  'hd-hatten'(el, ctx) { draft.detail.hatten = el.dataset.v; redraw(ctx); },
  'hd-chara'(el, ctx) { draft.detail.chara = el.dataset.v; redraw(ctx); },
  'hd-kuroe'(el, ctx) { draft.detail.kuroeChallenge = !draft.detail.kuroeChallenge; redraw(ctx); },
  'hd-at'(el, ctx) { draft.at = el.dataset.v === 'true' ? true : el.dataset.v === 'false' ? false : null; redraw(ctx); },
  async 'hd-save'(el, ctx) {
    const h = draft;
    const next = JSON.parse(JSON.stringify(ctx.m));
    const i = next.hits.findIndex((x) => x.id === h.id);
    if (i < 0) { closeSheet(); return; }
    const at = AT_CERTAIN_KINDS.includes(h.kind) ? true : BONUS_KINDS.includes(h.kind) ? h.at : null;
    next.hits[i] = { ...next.hits[i], kind: h.kind, via: h.via, pt: h.pt, at, detail: h.detail };
    if (!(await confirmAtRemoval(next))) return;
    const synced = syncAtRecords(next);
    closeSheet();
    const made = synced.created.length ? '（ATの記録を作りました）' : synced.removed.length ? '（ATの記録を消しました）' : '';
    ctx.commit(() => synced.machine, `当たりの詳細を保存しました${made}`);
  },
  async 'hd-delete'(el, ctx) {
    const h = draft;
    const ok = await confirmDialog({ title: 'この当たりを削除しますか？', message: `${KIND_LABELS[h.kind]}・${hitLabel(h)}（元に戻すで戻せます）`, okLabel: '削除', danger: true });
    if (!ok) return;
    // 区間＝ボーナス間なので、この当たりで区切っていた区間は、次の区間とまとめる
    const { machine: next, merged } = removeHit(ctx.m, h.id);
    if (!(await confirmAtRemoval(next))) return;
    closeSheet();
    ctx.commit(() => syncAtRecords(next).machine, `当たりを削除しました${merged ? '（前後の区間を1つにまとめました）' : ''}`);
  },
};
