// AT中タブ（フェーズ2は「準備中」。STORY・カード・AT終了画面・ユニバプレート・キャラ紹介はフェーズ3で作る）
// ATの記録の一覧だけ出す（契機・元の当たり）。CZ経由のATは「通常時」タブで記録する。

import { esc, confirmDialog } from './ui.js';
import { TRIGGER_LABELS, KIND_LABELS, ptLabel } from './labels.js';
import { icon } from './icons.js';

export function render(ctx) {
  const { m } = ctx;
  const hitMap = new Map(m.hits.map((h) => [h.id, h]));
  const ats = [...m.ats].reverse();
  return `
  <section class="card card-soon" aria-labelledby="h-at">
    <div class="card-head"><h2 id="h-at">AT中の示唆</h2><span class="badge">準備中</span></div>
    <p>STORYの順・エンディングのカード・AT終了画面・ユニバプレート・キャラ紹介は、次の版（フェーズ3）で入れられるようになります。</p>
    <p class="hint">それまでは、紙・メモに残してください（BIG終了画面は「ボーナス」タブで入れられます）。</p>
  </section>

  <section class="card" aria-labelledby="h-at-list">
    <div class="card-head"><h2 id="h-at-list">ATの記録</h2><span class="card-sub">${m.ats.length}件</span></div>
    ${ats.length === 0 ? '<p class="muted">まだありません。ボーナスで「AT当選あり」・AT直撃・CZ経由のAT を記録すると、ここに出ます。</p>' : `<ul class="rows">${ats.map((a, i) => {
      const h = a.hitId ? hitMap.get(a.hitId) : null;
      return `<li class="row static">
        <span class="row-main"><span class="kind-badge t-${a.trigger}">${esc(TRIGGER_LABELS[a.trigger])}</span>
          <span class="row-title">AT ${ats.length - i}</span>
          <span class="row-meta">${h ? `${esc(KIND_LABELS[h.kind])}・${esc(ptLabel(h.pt))}` : ''}</span></span>
        ${a.hitId ? '' : `<button type="button" class="icon-btn" data-action="at-del" data-id="${esc(a.id)}" aria-label="AT ${ats.length - i} の記録を削除">${icon('trash')}</button>`}
      </li>`;
    }).join('')}</ul>`}
    <p class="hint">ボーナス経由・直撃のATは、元の当たりから自動で作ります（消すときは元の当たりを消すか、AT当選を「なし」にします）。引き戻しは初当たりに数えません。</p>
  </section>`;
}

export const actions = {
  async 'at-del'(el, ctx) {
    const id = el.dataset.id;
    const ok = await confirmDialog({ title: 'このATの記録を削除しますか？', message: '元に戻すで戻せます', okLabel: '削除', danger: true });
    if (!ok) return;
    ctx.commit((d, m) => { m.ats = m.ats.filter((a) => a.id !== id); }, 'ATの記録を削除しました');
  },
};
