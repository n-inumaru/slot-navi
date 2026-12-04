// events.js：示唆のマスターと尤度ベクトル（設計書の第3-7章・第5-4章・16-5、第10章-1）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIG_END_SCREENS, AT_END_SCREENS, PLATES, CARDS, CHARA_INTROS, CHARA_INTRO_DEFAULT_IDS, STORY_ORDERS,
  eventOptions, hintVector, bigEndVector, atEndVector, plateVector, cardVector, charaIntroVector,
  storyCompletions, storyVector, storyInfo, storyEntry, isValidStoryPrefix, describeHint,
} from '../js/events.js';
import { NOTE_BIG_END, NOTE_AT_END, BIG_END_GROUPS_OF_SETTING, AT_END_GROUPS_OF_SETTING, empiricalProbs, EMPIRICAL_BIG_END, EMPIRICAL_AT_END } from '../js/spec.js';

const EPS = 0.02;
const opts = eventOptions({});
const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const closeVec = (a, b, tol = 1e-12) => { assert.equal(a.length, b.length); a.forEach((x, i) => close(x, b[i], tol)); };

test('マスターの件数（第3-7章）', () => {
  assert.equal(BIG_END_SCREENS.length, 9); // 8種＋デフォルト
  assert.equal(AT_END_SCREENS.length, 4); // 3種＋デフォルト
  assert.equal(PLATES.length, 6); // 銅・銀・金・花火柄・虹・なし
  assert.equal(CARDS.length, 12);
  assert.equal(CHARA_INTROS.length, 10); // デフォルト（①〜④のどれか。0.4.1）＋パターン①〜⑨（①〜④はデフォルト）
  assert.equal(STORY_ORDERS.length, 18);
  for (const list of [BIG_END_SCREENS, AT_END_SCREENS, PLATES, CARDS, CHARA_INTROS]) {
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, 'id が重なっていない');
  }
  const orders = STORY_ORDERS.map((o) => o.order);
  assert.equal(new Set(orders).size, orders.length, 'STORY の並びが重なっていない');
  for (const o of orders) assert.ok(isValidStoryPrefix([...o].map(Number)) && o.length === 5, `${o} は5話の並び`);
});

test('既定値：ε=0.02、弱1.2・強2（2026-12-05 ユーザー決定）、記載なしは強、経験尤度 w=0.5・alpha=0.5', () => {
  assert.deepEqual(opts, { epsilon: 0.02, weak: 1.2, strong: 2, plainLevel: 'strong', empW: 0.5, empAlpha: 0.5, introDefault: [0.9, 0.9, 0.9, 0.8, 0.8, 0.8] });
});

test('以上：「設定6確定」でも他の設定は0にならず ε', () => {
  const v = hintVector({ atLeast: 6 }, opts);
  assert.deepEqual(v, [EPS, EPS, EPS, EPS, EPS, 1]);
  assert.ok(v.every((x) => x > 0));
  assert.deepEqual(hintVector({ atLeast: 4 }, opts), [EPS, EPS, EPS, 1, 1, 1]);
});

test('否定：「設定2否定」は設定2だけ ε', () => {
  assert.deepEqual(hintVector({ deny: [2] }, opts), [1, EPS, 1, 1, 1, 1]);
});

test('候補（弱・強）と組み合わせ（掛け算）', () => {
  closeVec(hintVector({ favor: [{ set: 'odd', level: 'weak' }] }, opts), [1.2, 1, 1.2, 1, 1.2, 1]);
  closeVec(hintVector({ favor: [{ set: 'even', level: 'strong' }] }, opts), [1, 2, 1, 2, 1, 2]);
  closeVec(hintVector({ favor: [{ set: 'high', level: 'weak' }] }, opts), [1, 1, 1, 1.2, 1.2, 1.2]);
  // 委員長の魔女：設定1否定＋高設定示唆（弱）
  closeVec(cardVector('witch-iincho', opts), [EPS, 1, 1, 1.2, 1.2, 1.2]);
  // 以上と否定が同じ設定に重なっても ε は1回だけ
  closeVec(hintVector({ atLeast: 2, deny: [1] }, opts), [EPS, 1, 1, 1, 1, 1]);
  // 奇数＋高設定（記載なし＝強で読む）
  closeVec(hintVector({ favor: [{ set: 'odd', level: 'plain' }, { set: 'high', level: 'plain' }] }, opts), [2, 1, 2, 2, 4, 2]);
  // STORY：「やや奇数」(1→2→3→4→5)は弱、「奇数」(1→3→2→4→5)は強
  closeVec(storyVector([1, 2, 3, 4, 5], opts), [1.2, 1, 1.2, 1, 1.2, 1]);
  closeVec(storyVector([1, 3, 2, 4, 5], opts), [2, 1, 2, 1, 2, 1]);
});

test('強弱の記載なし（plain）は設定で弱としても読める', () => {
  const weak = eventOptions({ hintPlainLevel: 'weak' });
  closeVec(hintVector({ favor: [{ set: 'odd', level: 'plain' }] }, weak), [1.2, 1, 1.2, 1, 1.2, 1]);
});

test('ユニバプレート・カード・キャラ紹介', () => {
  assert.deepEqual(plateVector('gold', opts), [EPS, EPS, EPS, 1, 1, 1]);
  assert.deepEqual(plateVector('rainbow', opts), [EPS, EPS, EPS, EPS, EPS, 1]);
  assert.equal(plateVector('none', opts), null, '「なし」は計算に入れない');
  assert.equal(plateVector('unknown-id', opts), null);
  assert.deepEqual(cardVector('witch-butai', opts), [EPS, EPS, EPS, 1, 1, 1]);
  assert.deepEqual(cardVector('witch-furiko', opts), [1, 1, 1, EPS, 1, 1]);
  closeVec(charaIntroVector(5, opts), [1, 1, 1, 1.2, 1.2, 1.2]);
  closeVec(charaIntroVector(6, opts), [1, 1, 1, 2, 2, 2]);
  assert.deepEqual(charaIntroVector(9, opts), [EPS, EPS, EPS, EPS, 1, 1]);
  // デフォルト（0＝①〜④のどれか、①〜④）は体感の割合（設定1〜3＝90%、4〜6＝80%。2026-12-05 ユーザー）
  for (const n of [0, 1, 2, 3, 4]) closeVec(charaIntroVector(n, opts), [0.9, 0.9, 0.9, 0.8, 0.8, 0.8]);
  assert.deepEqual(CHARA_INTRO_DEFAULT_IDS, [0, 1, 2, 3, 4]);
  closeVec(charaIntroVector(0, eventOptions({ introDefaultPct: [95, 94, 93, 92, 91, 90] })), [0.95, 0.94, 0.93, 0.92, 0.91, 0.9]);
  closeVec(charaIntroVector(0, eventOptions({ introDefaultPct: [1, 2] })), [0.9, 0.9, 0.9, 0.8, 0.8, 0.8]); // 壊れた設定は既定
  assert.equal(charaIntroVector(10, opts), null);
});

test('STORY：続きの並びの数（最大120通り）', () => {
  assert.equal(storyCompletions([]).length, 120);
  assert.equal(storyCompletions([5]).length, 24);
  assert.equal(storyCompletions([5, 4, 3]).length, 2);
  assert.equal(storyCompletions([5, 4, 3, 2]).length, 1);
  assert.equal(storyCompletions([5, 4, 3, 2, 1]).length, 1);
  assert.deepEqual(storyCompletions([5, 4, 3]).map((x) => x.join('')).sort(), ['54312', '54321']);
  assert.deepEqual(storyCompletions([1, 1]), []);
});

test('STORY：5→4→3 は 5→4→3→1→2 と 5→4→3→2→1 の平均', () => {
  const a = hintVector(storyEntry('54312').hint, opts);
  const b = hintVector(storyEntry('54321').hint, opts);
  closeVec(storyVector([5, 4, 3], opts), a.map((x, i) => (x + b[i]) / 2));
  const info = storyInfo([5, 4, 3], opts);
  assert.equal(info.candidates, 2);
  assert.deepEqual(info.hinted.map((h) => h.order).sort(), ['54312', '54321']);
});

test('STORY：5話すべて入力すると完全な並びと一致。4話でも残り1通りなので一致', () => {
  for (const o of STORY_ORDERS) {
    const full = [...o.order].map(Number);
    closeVec(storyVector(full, opts), hintVector(o.hint, opts));
    closeVec(storyVector(full.slice(0, 4), opts), hintVector(o.hint, opts));
  }
});

test('STORY：空なら全設定1。載っていない並びは全設定1。不正なら null', () => {
  assert.deepEqual(storyVector([], opts), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(storyVector([3, 2, 1, 4, 5], opts), [1, 1, 1, 1, 1, 1]);
  assert.equal(storyVector([1, 1], opts), null);
  assert.equal(storyVector([6], opts), null);
  assert.equal(storyVector('123', opts), null);
  assert.equal(storyVector([1, 2, 3, 4, 5, 1], opts), null);
});

test('STORY：途中までの入力は、表の18通りのうち接頭辞が合う並びだけの平均（第13章-7。手計算と一致）', () => {
  // 5→… で表に載っているのは 51234・52134・54213・53124・54312・54321 の6つ（表にない並びは平均に入れない）
  const v = storyVector([5], opts);
  const sum = [0, 0, 0, 0, 0, 0];
  for (const o of ['51234', '52134', '54213', '53124', '54312', '54321']) {
    hintVector(storyEntry(o).hint, opts).forEach((x, i) => { sum[i] += x; });
  }
  closeVec(v, sum.map((x) => x / 6));
  assert.equal(storyInfo([5], opts).candidates, 6);
  // 1→… は 12345（奇数・弱）・13245（奇数）・12354・13254（奇数＋高設定）の4つ
  closeVec(storyVector([1], opts), [(1.2 + 2 + 2 + 2) / 4, 1, (1.2 + 2 + 2 + 2) / 4, (1 + 1 + 2 + 2) / 4, (1.2 + 2 + 4 + 4) / 4, (1 + 1 + 2 + 2) / 4]);
});

test('STORY：5→1 の時点で設定1否定がそのまま効く。1→3 は設定5が3倍（第13章-7の例）', () => {
  closeVec(storyVector([5, 1], opts), [EPS, 1, 1, 1, 1, 1]);
  const v = storyVector([1, 3], opts); // 13245（奇数 2）と 13254（奇数2×高設定2）の平均
  closeVec(v, [2, 1, 2, 1.5, 3, 1.5]);
  assert.equal(storyInfo([1, 3], opts).candidates, 2);
});

test('STORY：表にない崩れ方（5スタート）は、崩れた話数の設定を否定。ほかの表にない並びは示唆なし', () => {
  const a = storyInfo([5, 4, 1], opts); // 5→4 のあと 3 でなく 1 → 設定1否定
  assert.equal(a.candidates, 0);
  assert.deepEqual(a.rule.deny, 1);
  assert.deepEqual(a.vector, [EPS, 1, 1, 1, 1, 1]);
  assert.deepEqual(storyVector([5, 3, 2], opts), [1, 1, EPS, 1, 1, 1], '5→3（4でない）で崩れた → 設定3否定');
  assert.deepEqual(storyVector([5, 4, 1, 3, 2], opts), [EPS, 1, 1, 1, 1, 1], '5話そろっても表になければ同じ規則');
  const b = storyInfo([3, 2], opts);
  assert.equal(b.candidates, 0);
  assert.equal(b.rule, null);
  assert.deepEqual(b.vector, [1, 1, 1, 1, 1, 1], '5から始まらない表にない並びは示唆なし');
  // 表の並びを途中まで入れると、必ず候補がある（5スタートの降順はどこで止めても表にある）
  for (const o of STORY_ORDERS) {
    for (let k = 1; k <= 5; k++) assert.ok(storyInfo([...o.order].slice(0, k).map(Number), opts).candidates >= 1, o.order);
  }
  assert.equal(storyInfo([], opts).candidates, 18, '空のときの候補は18通り');
});

test('経験尤度：(件数+0.5)÷(サンプル+0.5×種類数)、群の対応（BIG＝低／高、AT＝低／4・5／6）', () => {
  // BIG・デフォルト：低＝155、高＝108+49+206＝363、サンプル 198／564、種類数9
  closeVec(EMPIRICAL_BIG_END.default, [...Array(3).fill(155.5 / 202.5), ...Array(3).fill(363.5 / 568.5)]);
  // AT・設定3/5/6示唆：低＝20/144、4・5＝(18+11)/(128+52)、6＝82/291、種類数3
  closeVec(EMPIRICAL_AT_END.hint356, [...Array(3).fill(20.5 / 145.5), 29.5 / 181.5, 29.5 / 181.5, 82.5 / 292.5]);
  // 群の対応
  assert.deepEqual(BIG_END_GROUPS_OF_SETTING.map((g) => g.join('+')), ['low', 'low', 'low', 's4+s5+s6', 's4+s5+s6', 's4+s5+s6']);
  assert.deepEqual(AT_END_GROUPS_OF_SETTING.map((g) => g.join('+')), ['low', 'low', 'low', 's4+s5', 's4+s5', 's6']);
  // 設定ごとに、種類の合計は1（確率になっている）
  for (const t of [EMPIRICAL_BIG_END, EMPIRICAL_AT_END]) {
    for (let s = 0; s < 6; s++) close(Object.values(t).reduce((a, p) => a + p[s], 0), 1, 1e-12);
  }
});

test('経験尤度：サンプル0件の種類でも0にならない', () => {
  const p = empiricalProbs(NOTE_BIG_END, BIG_END_GROUPS_OF_SETTING, 0.5).six; // 全群0件
  assert.ok(p.every((x) => x > 0));
  closeVec(p, [...Array(3).fill(0.5 / 202.5), ...Array(3).fill(0.5 / 568.5)]);
  const q = empiricalProbs(NOTE_AT_END, AT_END_GROUPS_OF_SETTING, 0.5);
  assert.ok(Object.values(q).every((v) => v.every((x) => x > 0)));
});

test('BIG・AT終了画面：経験尤度^w。w=0 なら影響なし。濃厚は「以上」の規則', () => {
  const v = bigEndVector('big-default', opts);
  closeVec(v, EMPIRICAL_BIG_END.default.map((p) => Math.sqrt(p)));
  assert.equal(v[0], v[2]);
  assert.equal(v[3], v[5]);
  assert.ok(v[0] > v[3], 'デフォルトは低設定寄り');
  const w0 = eventOptions({ empirical: { w: 0, alpha: 0.5 } });
  assert.deepEqual(bigEndVector('big-default', w0), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(atEndVector('at-magius', w0), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(bigEndVector('big-kyubey-small', opts), [EPS, EPS, EPS, EPS, EPS, 1]);
  assert.deepEqual(bigEndVector('big-swimsuit', opts), [EPS, 1, 1, 1, 1, 1]);
  assert.deepEqual(atEndVector('at-madoka-iroha', opts), [EPS, EPS, EPS, EPS, EPS, 1]);
  const at = atEndVector('at-magius', opts);
  assert.equal(at[3], at[4], 'AT終了は設定4と5が同じ群');
  assert.ok(at[5] > at[3], 'マギウスメンバーは設定6で多い');
  assert.equal(bigEndVector('nope', opts), null);
});

test('describeHint', () => {
  assert.equal(describeHint({ deny: [1], favor: [{ set: 'high', level: 'weak' }] }), '設定1否定＋高設定示唆（弱）');
  assert.equal(describeHint({ atLeast: 6 }), '設定6');
  assert.equal(describeHint({ atLeast: 2, favor: [{ set: 'high', level: 'plain' }] }), '設定2以上＋高設定示唆');
  assert.equal(describeHint(null), '示唆なし');
});
