// 通常時タブ：区間（ボーナス間）・朝一・推定モード＋自信度・スイカ／スイカ→CZ・当たりの記録（当選契機）・直近の当たり（設計書の第7章）
// 2026-12-05（フェーズ3）：区間＝ボーナス間。当たりを記録すると、次の区間が自動で始まる（マギレコはボーナスからATを目指すので、
// ボーナス→ボーナス→AT→ボーナス… の流れ）。CZ はボーナスにつながるので、CZ経由のAT のボタンはやめて、当選契機に CZ を入れた。

import { PT_VALUES } from './spec.js';
import { createPeriod, createHit, nextId, syncAtRecords, isoLocal, periodSegments, MODE_IDS, CONF_IDS, VIA_IDS, AT_CERTAIN_KINDS } from './storage.js';
import { esc, buzz, choiceButtons, toggleButton, hhmm, pct } from './ui.js';
import { KIND_LABELS, MODE_LABELS, CONF_LABELS, CONF_SUBS, VIA_LABELS, ptShort, hitLabel } from './labels.js';
import { hitSummary, openHitSheet } from './view-bonus.js';
import { icon } from './icons.js';

/** まだ保存していない「当たりを記録」の選択（画面のメモリだけ） */
const pending = { kind: null, via: 'pt', pt: null };
let showAllHits = false;

const current = (m) => m.periods[m.periods.length - 1];

/** 当選契機ごとの、pt台の見出しと説明 */
const ptHead = (via) => (via === 'pt' ? '当選pt台（規定pt）' : '当たったときのpt台');

export function render(ctx) {
  const { m, settings } = ctx;
  const p = current(m);
  const pIndex = m.periods.length;
  const segs = periodSegments(m);
  const morningNow = segs[segs.length - 1]?.morning === true;
  const sana = settings.excludeSanaSuika && p.mode.m === 'sana';
  const czItem = ctx.result.items.find((it) => it.id === 'suikaCz');
  const modeItem = ctx.result.items.find((it) => it.id === 'mode');
  const det = czItem?.detail || { n: 0, k: 0 };
  const hits = [...m.hits].reverse();
  const shown = showAllHits ? hits : hits.slice(0, 6);
  const periodNo = new Map(m.periods.map((x, i) => [x.id, i + 1]));
  const morningIds = new Set(segs.filter((x) => x.morning).map((x) => x.id));
  const hitOf = (pid) => m.hits.filter((h) => h.periodId === pid);

  return `
  <section class="card" aria-labelledby="h-period">
    <div class="card-head"><h2 id="h-period">いまの区間</h2>
      <span class="badge ${morningNow ? 'badge-morning' : ''}" id="period-badge">区間${pIndex}${morningNow ? '・朝一' : ''}</span></div>
    <p class="hint mt-0">区間＝ボーナス間。当たりを記録すると、次の区間が自動で始まります（AT終了後もそのまま続けて入れます）。</p>
    <div class="mt-8">${toggleButton('per-morning', m.periods[0].morning, '朝一から打っている', '区間1から、その日の最初のAT当選まで。途中から打ち始めたらオフ。朝一のAT直撃は計算から外して記録だけ（設定で変更可）')}</div>
    ${m.periods.length > 1 ? `<details class="more"><summary>前の区間（${m.periods.length - 1}）</summary><ul class="plain-list" id="period-list">
      ${m.periods.slice(0, -1).map((x, i) => {
        const hs = hitOf(x.id);
        return `<li>区間${i + 1}${morningIds.has(x.id) ? '（朝一）' : ''}：${hs.length ? hs.map((h) => `${esc(KIND_LABELS[h.kind])}（${esc(hitLabel(h))}）`).join('・') : '当たりなし'}・モード ${MODE_LABELS[x.mode.m]}${x.mode.m !== 'unknown' ? `（${CONF_LABELS[x.mode.conf]}）` : ''}・スイカ ${x.suika}・CZ ${x.suikaCz}</li>`;
      }).join('')}
    </ul></details>` : ''}
  </section>

  <section class="card" aria-labelledby="h-mode">
    <div class="card-head"><h2 id="h-mode">推定モード</h2><span class="card-sub">区間${pIndex}</span></div>
    ${choiceButtons('mode', MODE_IDS.map((v) => ({ v, label: MODE_LABELS[v] })), p.mode.m, 'cols-4')}
    <p class="field-label mt-12">自信度</p>
    ${choiceButtons('conf', CONF_IDS.map((v) => ({ v, label: CONF_LABELS[v], sub: CONF_SUBS[v] })), p.mode.conf, 'cols-3')}
    <p class="hint">ステージチェンジのアイキャッチで見分けます。キャラが出た＝高、マグカップなど＝中、推測＝低。「環いろは」のアイキャッチは「いろは以外」。強い示唆でも滞在は確実ではありません（32〜42%程度）。</p>
    <p class="hint">区間（ボーナス）ごとに入れます。いろはのあいだは AT非当選の BIG・みたまのあとに移行抽選（エピボのあとは抽選なし）、いろは以外に移ったら次のAT終了まで同じモードなので、計算では同じ抽選の結果を1回にまとめます${modeItem?.detail?.merged ? `（いま ${modeItem.detail.merged}区間をまとめています）` : ''}。</p>
  </section>

  <section class="card" aria-labelledby="h-suika">
    <div class="card-head"><h2 id="h-suika">スイカ</h2><span class="card-sub">区間${pIndex}</span></div>
    <div class="btn-grid cols-2">
      <button type="button" class="btn btn-primary btn-tall" data-action="suika" data-k="suika" data-v="1">スイカ ＋1<span class="btn-count" id="suika-count">${p.suika}</span></button>
      <button type="button" class="btn btn-primary btn-tall" data-action="suika" data-k="suikaCz" data-v="1" aria-label="スイカ→CZ当選 ＋1">CZ当選 ＋1<span class="btn-count" id="suikacz-count">${p.suikaCz}</span></button>
    </div>
    <div class="btn-grid cols-2 mt-8">
      <button type="button" class="btn btn-small" data-action="suika" data-k="suika" data-v="-1" ${p.suika ? '' : 'disabled'}>スイカ −1</button>
      <button type="button" class="btn btn-small" data-action="suika" data-k="suikaCz" data-v="-1" ${p.suikaCz ? '' : 'disabled'}>CZ −1</button>
    </div>
    ${sana ? `<p class="note warn" id="sana-note">${icon('warn')} 推定がさなの区間なので、この区間のスイカは<b>集計から外れています</b>（さなモードはスイカでのCZ当選が優遇されるため）。</p>` : ''}
    <p class="rate-line">集計（全区間${det.excludedSuika ? '・さなの区間を除く' : ''}）：スイカ ${det.n}回・CZ ${det.k}回${det.n ? `（<b>${pct(det.k / det.n)}</b>）` : ''}</p>
    <p class="hint">スイカを数え、そのスイカでCZ（マギアチャレンジ）に当たったら「CZ当選」も押します。スイカ→CZ当選率は 設定1＝19.9%〜設定6＝32.8%。CZからボーナスに当たったら、下の「当たりを記録」で当選契機「CZ」にします。</p>
  </section>

  <section class="card" aria-labelledby="h-hit">
    <div class="card-head"><h2 id="h-hit">当たりを記録</h2><span class="card-sub">区間${pIndex}${morningNow ? '・朝一' : ''}</span></div>
    <p class="field-label">種類</p>
    ${choiceButtons('hit-kind', ['big', 'mitama', 'epi', 'atDirect'].map((v) => ({ v, label: KIND_LABELS[v] })), pending.kind, 'cols-4')}
    <p class="field-label mt-12">当選契機</p>
    ${choiceButtons('hit-via', VIA_IDS.map((v) => ({ v, label: VIA_LABELS[v] })), pending.via, 'cols-4')}
    <p class="field-label mt-12" id="hit-pt-head">${ptHead(pending.via)}</p>
    ${choiceButtons('hit-pt', [...PT_VALUES.map((v) => ({ v, label: ptShort(v) })), { v: '', label: '不明' }], pending.pt ?? '', 'cols-4 compact')}
    ${pending.via !== 'pt' ? '<p class="hint">CZ・強チェリー・チャンス目で当たったときは、そのときのpt台を入れます。300pt台以上なら「規定ptは100〜299pt台ではなかった」として計算に使います。</p>' : ''}
    <button type="button" class="btn btn-primary btn-block btn-tall mt-12" data-action="hit-save" ${pending.kind ? '' : 'disabled'}>
      ${pending.kind ? `${esc(KIND_LABELS[pending.kind])}（${esc(hitLabel(pending))}）を記録する` : '種類を選んでください'}
    </button>
    <p class="hint">記録すると、区間${pIndex + 1}が始まります。BIG・みたま・エピボの詳細（終了画面・AT当選など）は「ボーナス」タブで入れます。AT直撃と、AT当選ありのボーナス（エピボはAT確定）は、ATの記録を自動で作ります（AT中の示唆は「AT中」タブ）。</p>
  </section>

  <section class="card" aria-labelledby="h-recent">
    <div class="card-head"><h2 id="h-recent">当たりの記録</h2><span class="card-sub">${m.hits.length}件</span></div>
    ${hits.length === 0 ? '<p class="muted">まだありません</p>' : `<ul class="rows">${shown.map((h) => `
      <li><button type="button" class="row" data-action="hit-open" data-id="${esc(h.id)}">
        <span class="row-main"><span class="kind-badge k-${h.kind}">${esc(KIND_LABELS[h.kind])}</span>
          <span class="row-title">${esc(hitLabel(h))}</span>
          <span class="row-meta">区間${periodNo.get(h.periodId) ?? '?'}${morningIds.has(h.periodId) ? '・朝一' : ''} ${esc(hhmm(h.createdAt))}</span></span>
        <span class="row-sub">${esc(hitSummary(h))}</span>
      </button></li>`).join('')}</ul>
      ${hits.length > 6 ? `<button type="button" class="btn btn-block btn-small mt-8" data-action="hits-more">${showAllHits ? '少なく表示' : `すべて表示（${hits.length}件）`}</button>` : ''}`}
  </section>`;
}

export const actions = {
  'per-morning'(el, ctx) {
    const on = !ctx.m.periods[0].morning;
    ctx.commit((d, m) => { m.periods[0].morning = on; }, on ? '朝一から打っている：オン' : '朝一から打っている：オフ');
  },
  'mode'(el, ctx) {
    const v = el.dataset.v;
    ctx.commit((d, m) => {
      const p = current(m);
      p.mode.m = v;
    }, `推定モード：${MODE_LABELS[v]}`);
  },
  'conf'(el, ctx) {
    const v = el.dataset.v;
    ctx.commit((d, m) => { current(m).mode.conf = v; }, `自信度：${CONF_LABELS[v]}`);
  },
  'suika'(el, ctx) {
    const k = el.dataset.k;
    const v = Number(el.dataset.v);
    const p = current(ctx.m);
    if (p[k] + v < 0) return;
    if (v > 0) buzz();
    ctx.commit((d, m) => { current(m)[k] += v; }, `${k === 'suika' ? 'スイカ' : 'スイカ→CZ'} ${v > 0 ? '+1' : '−1'}（区間 ${p[k] + v}回）`);
  },
  'hit-kind'(el, ctx) { pending.kind = el.dataset.v; ctx.render(); },
  'hit-via'(el, ctx) { pending.via = el.dataset.v; ctx.render(); },
  'hit-pt'(el, ctx) { pending.pt = el.dataset.v === '' ? null : Number(el.dataset.v); ctx.render(); },
  'hit-save'(el, ctx) {
    if (!pending.kind) return;
    const { kind, via, pt } = pending;
    pending.kind = null;
    pending.via = 'pt';
    pending.pt = null;
    buzz(20);
    const no = ctx.m.periods.length + 1;
    ctx.commit((d, m) => {
      const hit = createHit({
        id: nextId('h', m.hits), kind, via, pt, at: null, periodId: current(m).id, createdAt: isoLocal(new Date()),
      });
      m.hits.push(hit);
      // 区間＝ボーナス間：当たりで区間を閉じて、次の区間を始める
      m.periods.push(createPeriod(nextId('p', m.periods), false));
      return syncAtRecords(m).machine;
    }, `${KIND_LABELS[kind]}（${hitLabel({ via, pt })}）を記録しました。区間${no}へ${AT_CERTAIN_KINDS.includes(kind) ? '（AT確定なのでATの記録も作りました）' : ''}`);
  },
  'hit-open'(el, ctx) { openHitSheet(el.dataset.id, ctx); },
  'hits-more'(el, ctx) { showAllHits = !showAllHits; ctx.render(); },
};
