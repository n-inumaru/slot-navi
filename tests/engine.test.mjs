// engine.js：計算本体（設計書の第4〜5章、第10章-1）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResult, buildItems, logSumExp, normalizeLog, normalizePrior, binomialLogLik, summarize,
  countFirstHits, observedDenominator, sumNormalGLog, ITEM_DEFS, modeObservations, modeDistribution,
  atPerBonusRate, expectedMoney, adviceLabel, countReturns,
} from '../js/engine.js';
import { createMachine, defaultSettings, sanitizeSettings } from '../js/storage.js';
import {
  PAYOUT, BONUS_DENOM, AT_DENOM, AT_DIRECT_DENOM, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT, COMMON_DENOM, EPISODE_PROB, MODE_PROB, MODE_BONUS_PROB, MITAMA_AT_PCT,
} from '../js/spec.js';

const EPS = 0.02;
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const closeVec = (a, b, tol = 1e-9) => a.forEach((x, i) => close(x, b[i], tol));
const sum = (v) => v.reduce((a, b) => a + b, 0);
const argmax = (v) => v.indexOf(Math.max(...v));
const UNIFORM = Array(6).fill(1 / 6);
const settings = (patch = {}) => sanitizeSettings({ ...defaultSettings(), ...patch });
/** ボーナス初当たり・ボーナス→AT当選の重みを0にした設定（ほかの項目だけを確かめるとき。当たりを足すとボーナスの回数も変わるため） */
const noFirst = (patch = {}) => settings({ ...patch, weights: { ...defaultSettings().weights, bonus: 0, atPerBonus: 0, ...(patch.weights || {}) } });
const machine = (patch = {}) => {
  const m = createMachine('test', 'm1', new Date(2026, 11, 5, 10, 0, 0));
  return { ...m, ...patch, obs: { ...m.obs, ...(patch.obs || {}) } };
};
const item = (r, id) => r.items.find((it) => it.id === id);
const assertProb = (p) => {
  assert.equal(p.length, 6);
  assert.ok(p.every((x) => Number.isFinite(x) && x >= 0 && x <= 1), `有限で0〜1：${p}`);
  close(sum(p), 1, 1e-12);
};
const assertAllFinite = (r) => {
  for (const col of ['number', 'hint']) {
    const c = r.columns[col];
    assertProb(c.posterior);
    assertProb(c.posteriorUniform);
    for (const v of [...Object.values(c.summary), ...Object.values(c.summaryUniform), c.effect61, ...c.logLik]) {
      assert.ok(Number.isFinite(v), `${col}: ${v}`);
    }
  }
  for (const it of r.items) assert.ok(it.logLik.every(Number.isFinite) && Number.isFinite(it.effect61), it.id);
};

// ---- 数の道具 ----

test('logSumExp：大きな値・-Infinity でも桁あふれしない', () => {
  close(logSumExp([1000, 1000]), 1000 + Math.log(2));
  close(logSumExp([-1e6, -1e6 - Math.log(3)]), -1e6 + Math.log(4 / 3));
  assert.equal(logSumExp([-Infinity, -Infinity]), -Infinity);
  closeVec(normalizeLog([1e308, 1e308, -Infinity, -Infinity, -Infinity, -Infinity]), [0.5, 0.5, 0, 0, 0, 0]);
  closeVec(normalizeLog([NaN, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity]), UNIFORM);
});

test('normalizePrior：不正なら均等', () => {
  closeVec(normalizePrior([40, 22, 15, 10, 8, 5]), [0.4, 0.22, 0.15, 0.1, 0.08, 0.05]);
  closeVec(normalizePrior([0, 0, 0, 0, 0, 0]), UNIFORM);
  closeVec(normalizePrior([1, 2]), UNIFORM);
  closeVec(normalizePrior(null), UNIFORM);
});

test('binomialLogLik と summarize', () => {
  closeVec(binomialLogLik(2, 10, [0.5]), [10 * Math.log(0.5)]);
  const s = summarize(UNIFORM);
  close(s.atLeast3, 4 / 6); close(s.atLeast4, 3 / 6); close(s.atLeast5, 2 / 6); close(s.six, 1 / 6);
  close(s.payout, sum(PAYOUT) / 6);
});

// ---- 第10章-1 ----

test('事後確率の合計が1。N が大きくても NaN・Infinity が出ない', () => {
  const m = machine({
    obs: { totalG: 1_000_000, normalG: 900_000, cherry: 20_000, bonusAdjust: 4000, atAdjust: 1500 },
    periods: [{ id: 'p1', morning: true, mode: { m: 'kuroe', conf: 'high' }, suika: 12_000, suikaCz: 3500 }],
    hits: [
      ...Array.from({ length: 300 }, (_, i) => ({ id: `h${i + 1}`, kind: 'big', pt: 100, at: false, periodId: 'p1', detail: { endScreen: 'big-kyubey-small' } })),
      { id: 'h999', kind: 'atDirect', pt: null, at: true, periodId: null, detail: {} },
    ],
    ats: Array.from({ length: 300 }, (_, i) => ({ id: `a${i + 1}`, trigger: 'bonus', hitId: null, endScreen: 'at-madoka-iroha', plate: 'bronze', stories: [[5, 4, 3, 2, 1]], cards: ['witch-sekichugyo', 'witch-furiko'], charaIntro: [9] })),
  });
  assertAllFinite(computeResult(m, settings()));
  // 「設定6確定」と「設定6否定」が何百回もぶつかっても NaN にならない
  const clash = machine({ ats: Array.from({ length: 400 }, (_, i) => ({ id: `a${i + 1}`, trigger: 'return', hitId: null, endScreen: 'at-madoka-iroha', plate: null, stories: [], cards: ['witch-furiko'], charaIntro: [] })) });
  assertAllFinite(computeResult(clash, settings({ prior: [0, 0, 0, 0, 0, 1] })));
});

test('データなし → 事後＝事前（均等・自分の事前とも）', () => {
  const r = computeResult(machine(), settings({ prior: [40, 22, 15, 10, 8, 5] }));
  for (const col of ['number', 'hint']) {
    closeVec(r.columns[col].posterior, [0.4, 0.22, 0.15, 0.1, 0.08, 0.05]);
    closeVec(r.columns[col].posteriorUniform, UNIFORM);
  }
  assert.ok(r.items.every((it) => !it.used));
  assert.deepEqual(r.warnings, []);
});

test('通常時Gが未入力なら、初当たり（ボーナス・AT直撃）は計算に入らない。ボーナス→AT当選（ボーナスあたり）は入る', () => {
  const hits = [
    { id: 'h1', kind: 'big', pt: null, at: true, periodId: 'p1', detail: { endScreen: null } },
    { id: 'h2', kind: 'atDirect', pt: null, at: true, periodId: 'p1', detail: {} },
  ];
  const ats = [{ id: 'a1', trigger: 'bonus', hitId: 'h1', endScreen: null, plate: null, stories: [], cards: [], charaIntro: [] }];
  // 引き戻し（示唆込み。通常時Gは要らない）は重み0にして、通常時Gが要る項目だけを見る
  const noReturn = settings({ weights: { ...defaultSettings().weights, atReturn: 0 } });
  const r = computeResult(machine({ obs: { totalG: 2000, normalG: null }, hits, ats, periods: [{ id: 'p1', morning: false, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0 }] }), noReturn);
  for (const id of ['bonus', 'atDirect']) assert.equal(item(r, id).used, false, id);
  assert.equal(item(r, 'atPerBonus').used, true, 'ボーナス→AT当選は通常時Gがなくても使う');
  closeVec(r.columns.hint.posterior, r.columns.number.posterior, 1e-12);
  const r2 = computeResult(machine({ obs: { totalG: 2000, normalG: 1500 }, hits, ats }), settings());
  for (const id of ['bonus', 'atPerBonus', 'atDirect']) assert.equal(item(r2, id).used, true, id);
  assert.equal(ITEM_DEFS.some((d) => d.id === 'at'), false, '「AT初当たり」の項目はもうない（重なりを直した）');
});

test('設定sの期待値どおりのデータを入れると、sの事後が最大（s=1〜6）', () => {
  const N = 600_000;
  const rate = atPerBonusRate();
  for (let s = 0; s < 6; s++) {
    const suika = Math.round(N / COMMON_DENOM.suika);
    const bonus = Math.round(N / BONUS_DENOM[s]);
    const m = machine({
      obs: { totalG: N, normalG: N, cherry: Math.round(N / CHERRY_WEAK_DENOM[s]), bonusAdjust: bonus, atAdjust: Math.round(bonus * rate[s]) },
      periods: [{ id: 'p1', morning: false, mode: { m: 'unknown', conf: 'low' }, suika, suikaCz: Math.round(suika * SUIKA_CZ_PCT[s] / 100) }],
    });
    const r = computeResult(m, settings());
    assert.equal(argmax(r.columns.number.posterior), s, `設定${s + 1}`);
    // 項目ひとつずつでも同じ
    for (const id of ['cherry', 'suikaCz', 'bonus', 'atPerBonus']) assert.equal(argmax(item(r, id).logLik), s, `${id} 設定${s + 1}`);
  }
});

test('重み w=0 の項目は影響しない。w が大きいほど事後が尖る', () => {
  const m = machine({ obs: { totalG: 3000, cherry: 60 } });
  const w0 = computeResult(m, settings({ weights: { ...defaultSettings().weights, cherry: 0 } }));
  closeVec(w0.columns.number.posterior, UNIFORM);
  const w1 = computeResult(m, settings({ weights: { ...defaultSettings().weights, cherry: 1 } }));
  const w2 = computeResult(m, settings({ weights: { ...defaultSettings().weights, cherry: 2 } }));
  const maxP = (r) => Math.max(...r.columns.number.posterior);
  assert.ok(maxP(w2) > maxP(w1) && maxP(w1) > maxP(w0));
  close(item(w2, 'cherry').effect61, 2 * item(w1, 'cherry').effect61);
});

test('示唆：「設定6確定」でも他の設定は0にならず ε 由来の値。「設定2否定」は設定2だけ下がる', () => {
  const six = machine({ hits: [{ id: 'h1', kind: 'big', pt: null, at: false, periodId: 'p1', detail: { endScreen: 'big-kyubey-small' } }] });
  const r = computeResult(six, noFirst());
  const p = r.columns.hint.posterior;
  for (let s = 0; s < 5; s++) close(p[s], EPS / (5 * EPS + 1));
  close(p[5], 1 / (5 * EPS + 1));
  closeVec(r.columns.number.posterior, UNIFORM, 1e-12); // 「数字のみ」には入らない

  const deny2 = machine({ ats: [{ id: 'a1', trigger: 'return', hitId: null, endScreen: null, plate: null, stories: [], cards: ['witch-sekichugyo'], charaIntro: [] }] });
  const q = computeResult(deny2, settings()).columns.hint.posterior;
  const others = [0, 2, 3, 4, 5].map((i) => q[i]);
  assert.ok(others.every((x) => Math.abs(x - others[0]) < 1e-12), '設定2以外は同じ');
  close(q[1], EPS / (5 + EPS));
});

test('「数字のみ」の列には、示唆・AT直撃・当選pt が入らない', () => {
  const base = machine({ obs: { totalG: 3000, normalG: 2400, cherry: 55 } });
  const withHints = machine({
    obs: { totalG: 3000, normalG: 2400, cherry: 55 },
    hits: [
      { id: 'h1', kind: 'big', pt: 100, at: true, periodId: 'p1', detail: { endScreen: 'big-1st-season' } },
      { id: 'h2', kind: 'atDirect', pt: 200, at: true, periodId: null, detail: {} },
    ],
    ats: [{ id: 'a1', trigger: 'return', hitId: null, endScreen: 'at-magius', plate: 'gold', stories: [[5, 4, 3]], cards: ['card-mannen-zakura'], charaIntro: [6] }],
  });
  // 当たりを足すとボーナス回数も変わるので、比べるときはボーナス・ATの重みを0にする
  const st = settings({ weights: { ...defaultSettings().weights, bonus: 0, atPerBonus: 0 } });
  closeVec(computeResult(withHints, st).columns.number.posterior, computeResult(base, st).columns.number.posterior, 1e-12);
  const r = computeResult(withHints, st);
  for (const id of ['bigEnd', 'atEnd', 'plate', 'card', 'story', 'charaIntro', 'atDirect', 'pt']) {
    assert.ok(item(r, id).used, id);
    assert.deepEqual(item(r, id).columns, ['hint'], id);
  }
});

test('STORY の接頭辞は engine でも平均として入る', () => {
  const m = machine({ ats: [{ id: 'a1', trigger: 'return', hitId: null, endScreen: null, plate: null, stories: [[5, 4, 3]], cards: [], charaIntro: [] }] });
  const r = computeResult(m, settings());
  // 5→4→3→1→2（設定1否定＋高設定示唆＝強2）と 5→4→3→2→1（設定5以上）の平均
  closeVec(item(r, 'story').logLik, [EPS, 0.51, 0.51, 1.01, 1.5, 1.5].map(Math.log));
});

test('エピソード：正規化した選択率の多項。黒江チャレンジ経由・いろは・うい は集計から外れる', () => {
  const epi = (id, chara, kuroeChallenge = false) => ({ id, kind: 'epi', pt: null, at: false, periodId: 'p1', detail: { chara, kuroeChallenge } });
  const onlyExcluded = machine({ hits: [epi('h1', 'kuroe', true), epi('h2', 'iroha'), epi('h3', 'ui')] });
  const r0 = computeResult(onlyExcluded, noFirst());
  assert.equal(item(r0, 'episode').used, false);
  assert.equal(item(r0, 'episode').detail.excluded, 3);
  closeVec(r0.columns.number.posterior, UNIFORM);
  const m = machine({ hits: [epi('h1', 'yachiyo'), epi('h2', 'kuroe'), epi('h3', 'kuroe', true)] });
  const r = computeResult(m, settings());
  closeVec(item(r, 'episode').logLik, EPISODE_PROB.yachiyo.map((q, s) => Math.log(q) + Math.log(EPISODE_PROB.kuroe[s])));
  assert.equal(item(r, 'episode').count, 2);
});

test('みたま：レベル2・3 だけ。AT当選が未入力（null）なら入れない', () => {
  const mi = (id, hatten, at) => ({ id, kind: 'mitama', pt: null, at, periodId: 'p1', detail: { hatten } });
  const r = computeResult(machine({ hits: [mi('h1', 'lv2', true), mi('h2', 'lv3', false), mi('h3', 'chousei', true), mi('h4', 'none', false), mi('h5', 'lv2', null)] }), settings());
  const it = item(r, 'mitama');
  assert.deepEqual(it.detail, { n: 2, k: 1, pending: 1 });
  closeVec(it.logLik, MITAMA_AT_PCT.lv2.map((p, s) => Math.log(p / 100) + Math.log(1 - MITAMA_AT_PCT.lv3[s] / 100)));
});

test('モード：自信度 c=0 なら影響なし。c=1 で q_s(m) そのもの。「いろは以外」は 1−q_s(いろは)', () => {
  const m = (mode, conf) => machine({ periods: [{ id: 'p1', morning: true, mode: { m: mode, conf }, suika: 0, suikaCz: 0 }] });
  const c0 = settings({ modeConf: { high: 0, mid: 0, low: 0 } });
  closeVec(computeResult(m('kuroe', 'high'), c0).columns.number.posterior, UNIFORM);
  const c1 = settings({ modeConf: { high: 1, mid: 1, low: 1 } });
  const q = MODE_PROB.kuroe;
  closeVec(computeResult(m('kuroe', 'high'), c1).columns.number.posterior, q.map((x) => x / sum(q)));
  const ni = MODE_PROB.iroha.map((x) => 1 - x);
  closeVec(computeResult(m('notIroha', 'mid'), c1).columns.number.posterior, ni.map((x) => x / sum(ni)));
  // 既定 c（高 0.4）：L = 0.4 q + 0.6 q̄
  const qbar = sum(q) / 6;
  closeVec(item(computeResult(m('kuroe', 'high'), settings()), 'mode').logLik, q.map((x) => Math.log(0.4 * x + 0.6 * qbar)));
});

test('モード：さな推定の区間のスイカ・CZ は集計から外れる（設定で切り替え可）', () => {
  const m = machine({
    periods: [
      { id: 'p1', morning: true, mode: { m: 'sana', conf: 'low' }, suika: 10, suikaCz: 6 },
      { id: 'p2', morning: false, mode: { m: 'unknown', conf: 'low' }, suika: 20, suikaCz: 5 },
    ],
  });
  const r = computeResult(m, settings({ modeConf: { high: 0, mid: 0, low: 0 } }));
  assert.deepEqual(item(r, 'suikaCz').detail, { n: 20, k: 5, excludedSuika: 10, excludedCz: 6 });
  closeVec(item(r, 'suikaCz').logLik, binomialLogLik(5, 20, SUIKA_CZ_PCT.map((x) => x / 100)));
  const r2 = computeResult(m, settings({ excludeSanaSuika: false }));
  assert.deepEqual(item(r2, 'suikaCz').detail, { n: 30, k: 11, excludedSuika: 0, excludedCz: 0 });
});

test('AT直撃：通常時G未入力なら入らない。朝一区間は既定で外れる。確率表が全設定同じなら影響なし。「数字のみ」は切り替えで入る', () => {
  const periods = [
    { id: 'p1', morning: true, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0 },
    { id: 'p2', morning: false, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0 },
  ];
  const hits = [
    { id: 'h1', kind: 'atDirect', pt: null, at: true, periodId: 'p1', detail: {} },
    { id: 'h2', kind: 'atDirect', pt: null, at: true, periodId: 'p2', detail: {} },
  ];
  const st0 = { weights: { ...defaultSettings().weights, bonus: 0, atPerBonus: 0, atReturn: 0 } };
  assert.equal(item(computeResult(machine({ periods, hits }), settings(st0)), 'atDirect').used, false);
  const m = machine({ obs: { normalG: 4000 }, periods, hits });
  const r = computeResult(m, settings(st0));
  assert.deepEqual({ k: item(r, 'atDirect').detail.k, morning: item(r, 'atDirect').detail.morningExcluded }, { k: 1, morning: 1 });
  closeVec(item(r, 'atDirect').logLik, binomialLogLik(1, 4000, [11000, 11000, 7500, 7500, 4500, 4500].map((x) => 1 / x)));
  closeVec(r.columns.number.posterior, UNIFORM, 1e-12);
  assert.ok(r.columns.hint.summary.atLeast5 > 2 / 6);
  const rm = computeResult(m, settings({ ...st0, atDirectMorning: true }));
  assert.equal(item(rm, 'atDirect').detail.k, 2);
  const flat = computeResult(m, settings({ ...st0, atDirectRate: [7000, 7000, 7000, 7000, 7000, 7000] }));
  closeVec(flat.columns.hint.posterior, UNIFORM, 1e-12);
  const num = computeResult(m, settings({ ...st0, atDirectColumn: 'number' }));
  assert.deepEqual(item(num, 'atDirect').columns, ['number', 'hint']);
  closeVec(num.columns.number.posterior, r.columns.hint.posterior, 1e-12);
});

test('経験尤度：w=0 なら BIG・AT終了画面は影響なし', () => {
  const m = machine({
    hits: [{ id: 'h1', kind: 'big', pt: null, at: false, periodId: 'p1', detail: { endScreen: 'big-default' } }],
    ats: [{ id: 'a1', trigger: 'return', hitId: null, endScreen: 'at-magius', plate: null, stories: [], cards: [], charaIntro: [] }],
  });
  closeVec(computeResult(m, noFirst({ empirical: { w: 0, alpha: 0.5 } })).columns.hint.posterior, UNIFORM, 1e-12);
  const r = computeResult(m, settings());
  assert.ok(item(r, 'bigEnd').effect61 < 0, 'BIGのデフォルトは低設定寄り');
  assert.ok(item(r, 'atEnd').effect61 > 0, 'マギウスメンバーは設定6寄り');
});

test('当選pt：100〜299pt台は設定4〜6寄り、それ以外は弱く設定1〜3寄り。0台・900台・天井は影響なし', () => {
  const hit = (pt) => ({ id: `h${pt}`, kind: 'big', pt, at: false, periodId: 'p1', detail: { endScreen: null } });
  const st = settings({ weights: { ...defaultSettings().weights, bonus: 0, atPerBonus: 0 } });
  const early = computeResult(machine({ hits: [hit(100)] }), st).columns.hint;
  closeVec(early.posterior, [0.19, 0.19, 0.19, 0.43, 0.43, 0.43].map(Math.sqrt).map((x, _, a) => x / sum(a)));
  assert.ok(early.summary.atLeast4 > 0.5);
  const late = computeResult(machine({ hits: [hit(600)] }), st).columns.hint;
  assert.ok(late.summary.atLeast4 < 0.5 && late.summary.atLeast4 > 0.45, '弱く低設定寄り');
  for (const pt of [0, 900, 950]) closeVec(computeResult(machine({ hits: [hit(pt)] }), st).columns.hint.posterior, UNIFORM, 1e-12);
  closeVec(computeResult(machine({ hits: [hit(100)] }), st).columns.number.posterior, UNIFORM, 1e-12);
});

test('ボーナス・ATの数え方：AT直撃はボーナスに入れない。引き戻しは AT に入れない。補正を足す', () => {
  const m = machine({
    obs: { normalG: 3000, bonusAdjust: 2, atAdjust: 1 },
    hits: [
      { id: 'h1', kind: 'big', pt: null, at: true, periodId: 'p1', detail: {} },
      { id: 'h2', kind: 'mitama', pt: null, at: false, periodId: 'p1', detail: {} },
      { id: 'h3', kind: 'epi', pt: null, at: false, periodId: 'p1', detail: {} },
      { id: 'h4', kind: 'atDirect', pt: null, at: true, periodId: 'p1', detail: {} },
      { id: 'h5', kind: 'big', pt: null, at: null, periodId: 'p1', detail: {} },
    ],
    ats: ['bonus', 'direct', 'return'].map((t, i) => ({ id: `a${i + 1}`, trigger: t, hitId: null, endScreen: null, plate: null, stories: [], cards: [], charaIntro: [] })),
  });
  const c = countFirstHits(m);
  assert.equal(c.bonus, 6, 'BIG2・みたま・エピボ＋補正2（AT直撃は入れない）');
  assert.equal(c.at, 3, 'ボーナス経由・直撃・補正1（引き戻しは数えない）');
  assert.deepEqual({ bonusAt: c.bonusAt, unknown: c.bonusAtUnknown, epi: c.epi }, { bonusAt: 3, unknown: 1, epi: 1 }, 'AT当選あり：BIG1・エピボ（AT確定）・補正1。未入力の BIG は「なし」');
  const r = computeResult(m, settings());
  closeVec(item(r, 'bonus').logLik, binomialLogLik(6, 3000, BONUS_DENOM.map((x) => 1 / x)), 1e-9);
  closeVec(item(r, 'atPerBonus').logLik, binomialLogLik(3, 6, atPerBonusRate()), 1e-9);
  assert.equal(item(r, 'bonus').weight, 1, '重なりを直したので重みは1');
});

test('ボーナス→AT当選の割合：r ＝ B×(1/A − 1/D)。AT直撃の実践値を引く（設定1＝34.6%〜設定6＝40.1%）', () => {
  const r = atPerBonusRate();
  closeVec(r.map((x) => Math.round(1000 * x) / 10), [34.6, 35.1, 36.0, 37.6, 38.4, 40.1]);
  closeVec(r, BONUS_DENOM.map((b, i) => b * (1 / AT_DENOM[i] - 1 / AT_DIRECT_DENOM[i])));
  assert.ok(r.every((x, i) => i === 0 || x > r[i - 1]), '高設定ほど高い');
  // 設定の AT直撃の表を変えると割合も変わる。直撃がほぼない（1/10,000,000）なら B÷A
  closeVec(atPerBonusRate(Array(6).fill(1e7)), BONUS_DENOM.map((b, i) => b / AT_DENOM[i] - b / 1e7));
  assert.ok(atPerBonusRate([2, 2, 2, 2, 2, 2]).every((x) => x === 0.001), '壊れた表でも 0.001〜0.999 に収める');
  // ATの補正がボーナスの回数を超えたら計算に入れず、注意を出す
  const bad = computeResult(machine({ obs: { bonusAdjust: 1, atAdjust: 2 } }), settings());
  assert.equal(item(bad, 'atPerBonus').used, false);
  assert.ok(bad.warnings.some((w) => w.includes('ボーナスの回数を超えています')));
  // 設定6の期待どおりの割合なら設定6寄り、設定1の割合なら設定1寄り
  for (const s of [0, 5]) {
    const m = machine({ obs: { bonusAdjust: 1000, atAdjust: Math.round(1000 * r[s]) } });
    assert.equal(argmax(item(computeResult(m, settings()), 'atPerBonus').logLik), s);
  }
});

test('期待収支：1,000Gあたりの差枚＝3×(機械割−1)×1000、円＝×交換単価、時給＝×1時間のG数/1000。現金の損', () => {
  const st = { exchangeYen: 20, lendYen: 20, gPerHour: 800 };
  const m = expectedMoney(105, st);
  close(m.diffPer1000, 150);
  close(m.yenPer1000, 3000);
  close(m.yenPerHour, 2400);
  close(m.cashLossPer1000Yen, 0);
  const non = expectedMoney(97.6, { exchangeYen: 100 / 5.6, lendYen: 20, gPerHour: 700 });
  close(non.diffPer1000, -72, 1e-9);
  close(non.yenPer1000, -72 * 100 / 5.6, 1e-9);
  close(non.yenPerHour, (-72 * 100 / 5.6) * 0.7, 1e-9);
  close(non.cashLossPer1000Yen, 50 * (20 - 100 / 5.6), 1e-9); // 1,000円＝50枚。1枚あたり約2.14円の損 → 約107円
  assert.equal(Math.round(non.cashLossPer1000Yen), 107);
  close(expectedMoney(100, st).yenPer1000, 0);
});

test('続行／ヤメの目安：102%以上＝続行、100%未満＝ヤメ、その間＝様子見。情報不足なら「まだ判断できない」', () => {
  const j = { id: 'even' };
  assert.equal(adviceLabel(102, j).id, 'keep');
  assert.equal(adviceLabel(101.99, j).id, 'watch');
  assert.equal(adviceLabel(100, j).id, 'watch');
  assert.equal(adviceLabel(99.99, j).id, 'stop');
  assert.equal(adviceLabel(110, { id: 'insufficient' }).id, 'unknown');
  assert.equal(adviceLabel(101, j, { keep: 101, stop: 99 }).id, 'keep');
  assert.equal(adviceLabel(98, j, { keep: 101, stop: 99 }).label, 'ヤメ');
  // computeResult の各列に money・advice・summaryLowPrior が付く
  const none = computeResult(machine(), settings());
  for (const col of ['number', 'hint']) {
    const c = none.columns[col];
    assert.equal(c.advice.id, 'unknown', 'データなし＝情報不足 → まだ判断できない');
    close(c.summary.payout, sum(PAYOUT) / 6);
    close(c.summaryLowPrior.payout, [40, 22, 15, 10, 8, 5].reduce((a, p, i) => a + p * PAYOUT[i], 0) / 100, 1e-9);
    close(c.money.diffPer1000, 3 * (c.summary.payout / 100 - 1) * 1000, 1e-9);
  }
  // 設定6寄りのデータ → 続行。設定1寄り → ヤメ（目安は設定で変えられる）
  const rate = atPerBonusRate();
  const G = 30000;
  const data = (s) => machine({ obs: { totalG: G, normalG: G, cherry: Math.round(G / CHERRY_WEAK_DENOM[s]), bonusAdjust: Math.round(G / BONUS_DENOM[s]), atAdjust: Math.round((G / BONUS_DENOM[s]) * rate[s]) } });
  assert.equal(computeResult(data(5), settings()).columns.number.advice.id, 'keep');
  assert.equal(computeResult(data(0), settings()).columns.number.advice.id, 'stop');
  const strict = computeResult(data(5), settings({ advice: { keep: 140, stop: 80 } })).columns.number.advice.id;
  assert.equal(strict, 'watch');
});

test('弱チェリー：分母は総G。0回は既定で未入力扱い（設定で変更可）。分母を通常時Gにも切り替えられる', () => {
  const m0 = machine({ obs: { totalG: 3000, normalG: 2000, cherry: 0 } });
  assert.equal(item(computeResult(m0, settings()), 'cherry').used, false);
  assert.equal(item(computeResult(m0, settings({ cherryZeroIsData: true })), 'cherry').used, true);
  const m = machine({ obs: { totalG: 3000, normalG: 2000, cherry: 50 } });
  closeVec(item(computeResult(m, settings()), 'cherry').logLik, binomialLogLik(50, 3000, CHERRY_WEAK_DENOM.map((x) => 1 / x)));
  closeVec(item(computeResult(m, settings({ cherryDenominator: 'normal' })), 'cherry').logLik, binomialLogLik(50, 2000, CHERRY_WEAK_DENOM.map((x) => 1 / x)));
});

test('矛盾した入力は計算に入れず、注意（warnings）を出す。壊れた台でも落ちない', () => {
  const bad = machine({ obs: { totalG: 100, cherry: 500 }, periods: [{ id: 'p1', morning: true, mode: { m: 'unknown', conf: 'low' }, suika: 2, suikaCz: 5 }] });
  const r = computeResult(bad, settings());
  assert.equal(item(r, 'cherry').used, false);
  assert.equal(item(r, 'suikaCz').used, false);
  assert.ok(r.warnings.length >= 2);
  for (const junk of [null, undefined, {}, { obs: 'x', periods: 'y', hits: [null, 1, 'a'], ats: [{}, null] }, 42]) {
    const out = computeResult(junk, { prior: 'bad', weights: null, epsilon: -1 });
    assertAllFinite(out);
  }
});

test('効き：項目の効きの合計＝列の設定6 vs 設定1の対数尤度比。グループ別の合計', () => {
  const m = machine({
    obs: { totalG: 3000, normalG: 2500, cherry: 62 },
    periods: [{ id: 'p1', morning: false, mode: { m: 'yachiyo', conf: 'high' }, suika: 37, suikaCz: 12 }],
    hits: [{ id: 'h1', kind: 'big', pt: 200, at: false, periodId: 'p1', detail: { endScreen: 'big-iroha-yachiyo-momoko' } }],
  });
  const r = computeResult(m, settings());
  for (const col of ['number', 'hint']) {
    const s = r.items.filter((it) => it.used && it.columns.includes(col)).reduce((a, it) => a + it.effect61, 0);
    close(s, r.columns[col].effect61, 1e-9);
  }
  const g = Object.fromEntries(r.groups.map((x) => [x.id, x.effect61]));
  close(g.number + g.hint + g.provisional, r.columns.hint.effect61, 1e-9);
  assert.deepEqual(r.groups.map((x) => x.id), ['number', 'hint', 'provisional']);
  assert.equal(r.items.length, ITEM_DEFS.length);
});

test('期待機械割：均等なら約105%。事前を変えると変わる', () => {
  const r = computeResult(machine(), settings());
  close(r.columns.number.summary.payout, sum(PAYOUT) / 6);
  const low = computeResult(machine(), settings({ prior: [40, 22, 15, 10, 8, 5] }));
  close(low.columns.number.summary.payout, [0.4, 0.22, 0.15, 0.1, 0.08, 0.05].reduce((a, p, i) => a + p * PAYOUT[i], 0));
  close(low.columns.number.summaryUniform.payout, sum(PAYOUT) / 6);
});

test('computeResult は入力を書き換えない（純粋関数）', () => {
  const m = machine({ obs: { totalG: 1000, normalG: 800, cherry: 20 }, hits: [{ id: 'h1', kind: 'big', pt: 100, at: false, periodId: 'p1', detail: { endScreen: 'big-default' } }] });
  const st = settings();
  const before = JSON.stringify([m, st]);
  computeResult(m, st);
  buildItems(m, st, []);
  assert.equal(JSON.stringify([m, st]), before);
});

test('表示用の小道具', () => {
  assert.equal(observedDenominator(50, 3000), 60);
  assert.equal(observedDenominator(0, 3000), null);
  assert.equal(sumNormalGLog([120, 340, -5, 'x', 99.7], 50), 120 + 340 + 99 + 50);
});

// ---- フェーズ3（2026-12-05）-------------------------------------------------------

test('カードの複数枚：1回のエンディングで見た枚数だけ掛ける（同じカード2枚なら2乗）', () => {
  const at = (cards) => ({ id: 'a1', trigger: 'bonus', hitId: null, endScreen: null, plate: null, stories: [], cards, charaIntro: [] });
  const one = item(computeResult(machine({ ats: [at(['card-mannen-zakura'])] }), settings()), 'card');
  const two = item(computeResult(machine({ ats: [at(['card-mannen-zakura', 'card-mannen-zakura', 'witch-furiko'])] }), settings()), 'card');
  closeVec(one.logLik, [1, 1, 1, 2, 2, 2].map(Math.log));
  closeVec(two.logLik, [1, 1, 1, 4 * EPS, 4, 4].map(Math.log));
  assert.equal(two.count, 3);
  // AT が2つ（別の契機）でも、全部足し合わせる
  const both = machine({ ats: [at(['card-fukurou']), { ...at(['card-fukurou']), id: 'a2', trigger: 'return' }] });
  closeVec(item(computeResult(both, settings()), 'card').logLik, [4, 1, 4, 1, 4, 1].map(Math.log));
});

test('推定モード：区間（ボーナス間）ごとに入れても、いろは以外に移ったあとの同じ AT間は1回にまとめる', () => {
  const per = (id, m, conf = 'low') => ({ id, morning: id === 'p1', mode: { m, conf }, suika: 0, suikaCz: 0, afterAt: false });
  const periods = [per('p1', 'iroha'), per('p2', 'iroha', 'mid'), per('p3', 'sana', 'low'), per('p4', 'sana', 'high'), per('p5', 'unknown'), per('p6', 'sana', 'mid')];
  const hits = [
    { id: 'h1', kind: 'big', pt: 200, via: 'pt', at: false, periodId: 'p1', detail: {} },
    { id: 'h2', kind: 'big', pt: 200, via: 'pt', at: false, periodId: 'p2', detail: {} },
    { id: 'h3', kind: 'big', pt: 200, via: 'pt', at: false, periodId: 'p3', detail: {} },
    { id: 'h4', kind: 'epi', pt: 200, via: 'pt', at: true, periodId: 'p4', detail: {} }, // ここで AT → p5 から新しい AT間
    { id: 'h5', kind: 'big', pt: 200, via: 'pt', at: false, periodId: 'p5', detail: {} },
  ];
  const m = machine({ periods, hits });
  const obs = modeObservations(m);
  assert.deepEqual(obs.used.map((o) => [o.period.id, o.from, o.draws]), [
    ['p1', 'start', 0], // AT間の始まりの振り分け
    ['p2', 'iroha', 1], // いろはから BIG のあとの移行抽選1回
    ['p4', 'iroha', 1], // さなは自信度の高い p4 の1回（p3 と同じ抽選の結果）
    ['p6', 'start', 1], // 次の AT間：p5 は不明、BIG のあとの抽選を1回経て さな
  ]);
  assert.equal(obs.merged, 1);
  const st = settings();
  const r = computeResult(m, st);
  assert.equal(item(r, 'mode').count, 4);
  assert.deepEqual(item(r, 'mode').detail, { n: 4, merged: 1 });
  const L = (q, conf) => {
    const c = st.modeConf[conf];
    return q.map((x) => Math.log(c * x + (1 - c) * (sum(q) / 6)));
  };
  const sanaAfter1 = MODE_PROB.sana.map((a, s) => a + MODE_PROB.iroha[s] * MODE_BONUS_PROB.sana[s]);
  const expect = [L(MODE_PROB.iroha, 'low'), L(MODE_BONUS_PROB.iroha, 'mid'), L(MODE_BONUS_PROB.sana, 'high'), L(sanaAfter1, 'mid')]
    .reduce((a, v) => a.map((x, i) => x + v[i]), [0, 0, 0, 0, 0, 0]);
  closeVec(item(r, 'mode').logLik, expect);
  // AT当選がなければ、さなは p3〜p6 で1回だけ
  const noAt = machine({ periods, hits: hits.map((h) => ({ ...h, at: false })) });
  assert.deepEqual(modeObservations(noAt).used.map((o) => o.period.id), ['p1', 'p2', 'p4']);
  assert.equal(modeObservations(noAt).merged, 2);
});

test('推定モード：移行抽選は BIG・みたまのあとだけ（エピボのあとは同じ抽選の結果としてまとめる）', () => {
  const per = (id, m, conf = 'low') => ({ id, morning: id === 'p1', mode: { m, conf }, suika: 0, suikaCz: 0, afterAt: false });
  const hit = (id, kind, periodId) => ({ id, kind, pt: 200, via: 'pt', at: false, periodId, detail: {} });
  // いろは（低）→ エピボ → いろは（高）：同じ抽選なので1回（自信度の高い p2）
  const a = modeObservations(machine({ periods: [per('p1', 'iroha'), per('p2', 'iroha', 'high')], hits: [hit('h1', 'epi', 'p1')] }));
  assert.deepEqual(a.used.map((o) => [o.period.id, o.from, o.draws]), [['p2', 'start', 0]]);
  assert.equal(a.merged, 1);
  // みたまのあとは別の抽選
  const b = modeObservations(machine({ periods: [per('p1', 'iroha'), per('p2', 'iroha', 'high')], hits: [hit('h1', 'mitama', 'p1')] }));
  assert.deepEqual(b.used.map((o) => [o.period.id, o.from, o.draws]), [['p1', 'start', 0], ['p2', 'iroha', 1]]);
  // 入れなかった区間をはさむ：いろは → BIG →（不明）→ みたま → 黒江 は、いろはから抽選2回
  const c = modeObservations(machine({
    periods: [per('p1', 'iroha'), per('p2', 'unknown'), per('p3', 'kuroe')],
    hits: [hit('h1', 'big', 'p1'), hit('h2', 'mitama', 'p2')],
  }));
  assert.deepEqual(c.used.map((o) => [o.period.id, o.from, o.draws]), [['p1', 'start', 0], ['p3', 'iroha', 2]]);
});

test('modeDistribution：AT間の始まりの振り分けから、いろはのときだけ移行抽選を重ねる', () => {
  closeVec(modeDistribution('kuroe', 'start', 0), MODE_PROB.kuroe, 1e-15);
  closeVec(modeDistribution('iroha', 'iroha', 1), MODE_BONUS_PROB.iroha, 1e-15);
  closeVec(modeDistribution('sana', 'iroha', 1), MODE_BONUS_PROB.sana, 1e-15);
  // いろは → 抽選2回で黒江：1回目で黒江、または1回目いろは・2回目で黒江
  closeVec(modeDistribution('kuroe', 'iroha', 2), MODE_BONUS_PROB.kuroe.map((k, s) => k + MODE_BONUS_PROB.iroha[s] * k), 1e-15);
  // 始まり（不明）→ 抽選1回でいろは：両方いろは
  closeVec(modeDistribution('iroha', 'start', 1), MODE_PROB.iroha.map((a, s) => a * MODE_BONUS_PROB.iroha[s]), 1e-15);
  // 「いろは以外」は 1 − いろは。どの観測でも、全モードの合計は1
  for (const [from, n] of [['start', 0], ['start', 3], ['iroha', 1], ['iroha', 4]]) {
    closeVec(modeDistribution('notIroha', from, n), modeDistribution('iroha', from, n).map((x) => 1 - x), 1e-15);
    const total = ['iroha', 'yachiyo', 'tsuruno', 'sana', 'felicia', 'kuroe'].map((mm) => modeDistribution(mm, from, n));
    closeVec(total.reduce((acc, v) => acc.map((x, i) => x + v[i])), [1, 1, 1, 1, 1, 1], 1e-12);
  }
});

test('当選契機：CZ・強チェリー・チャンス目の当たりは、そのときの pt台が300〜800なら「100〜299pt台ではなかった」として数える', () => {
  const hit = (pt, via) => ({ id: `h${pt}${via}`, kind: 'big', pt, via, at: false, periodId: 'p1', detail: { endScreen: null } });
  const st = settings({ weights: { ...defaultSettings().weights, bonus: 0, atPerBonus: 0 } });
  const ptItem = (hits) => item(computeResult(machine({ hits }), st), 'pt');
  // 強チェリーで400pt台 → 規定pt 600pt台で当たったのと同じ（late）
  closeVec(ptItem([hit(400, 'strongCherry')]).logLik, ptItem([hit(600, 'pt')]).logLik, 1e-12);
  assert.deepEqual(ptItem([hit(400, 'strongCherry'), hit(300, 'cz')]).detail, { early: 0, late: 2, neutral: 0, rareLate: 2, rareNeutral: 0 });
  // 0〜200pt台（200pt台の規定ptはまだあり得る）・900台・天井は中立
  for (const [pt, via] of [[0, 'cz'], [100, 'chance'], [200, 'strongCherry'], [900, 'cz'], [950, 'chance']]) {
    const it = ptItem([hit(pt, via)]);
    assert.equal(it.used, false, `${via} ${pt}`);
    assert.equal(it.detail.rareNeutral, 1);
  }
  // 規定pt（via 'pt'）・契機不明（null）は今までどおり
  closeVec(ptItem([hit(100, null)]).logLik, ptItem([hit(100, 'pt')]).logLik, 1e-12);
});

test('朝一の AT直撃：区間がボーナス間でも、その日の最初の AT当選までは朝一（AT当選のあとの直撃は数える）', () => {
  const per = (id) => ({ id, morning: id === 'p1', mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0, afterAt: false });
  const hits = [
    { id: 'h1', kind: 'big', pt: 200, via: 'pt', at: false, periodId: 'p1', detail: {} },
    { id: 'h2', kind: 'atDirect', pt: null, via: null, at: true, periodId: 'p2', detail: {} }, // 区間2も朝一（まだ AT当選がない）
    { id: 'h3', kind: 'atDirect', pt: null, via: null, at: true, periodId: 'p3', detail: {} },
  ];
  const m = machine({ obs: { normalG: 3000 }, periods: [per('p1'), per('p2'), per('p3')], hits });
  assert.deepEqual(item(computeResult(m, settings()), 'atDirect').detail.k, 1);
  assert.deepEqual(item(computeResult(m, settings()), 'atDirect').detail.morningExcluded, 1);
});

// ---- 0.4.1：引き戻し率・キャラ紹介のデフォルト（2026-12-05 ユーザー決定）----

const winHit = (id) => ({ id, kind: 'big', pt: null, at: true, periodId: 'p1', detail: { endScreen: null } });
const loseHit = (id) => ({ id, kind: 'big', pt: null, at: false, periodId: 'p1', detail: { endScreen: null } });
const atRec = (id, trigger, charaIntro = []) => ({ id, trigger, hitId: null, endScreen: null, plate: null, stories: [], cards: [], charaIntro });

test('引き戻しの回数：AT終了＝引き戻し＋そのあと当たりを記録したAT。最後のATが結果待ちなら数えない', () => {
  // AT中（結果待ち）
  assert.deepEqual(countReturns(machine({ hits: [winHit('h1')] })), { k: 0, n: 0, chains: 1, pending: true });
  // 引き戻し1回・まだ結果待ち：最初のATの終了（引き戻しあり）だけ数える
  assert.deepEqual(countReturns(machine({ hits: [winHit('h1')], ats: [atRec('a9', 'return')] })), { k: 1, n: 1, chains: 1, pending: true });
  // そのあとボーナスを記録：引き戻しのATも、引き戻しなしで終わった
  assert.deepEqual(countReturns(machine({ hits: [winHit('h1'), loseHit('h2')], ats: [atRec('a9', 'return')] })), { k: 1, n: 2, chains: 1, pending: false });
  // ATが2回（AT直撃も数える）・引き戻しなし・最後は結果待ち
  const direct = { id: 'h3', kind: 'atDirect', pt: null, at: true, periodId: 'p1', detail: {} };
  assert.deepEqual(countReturns(machine({ hits: [winHit('h1'), loseHit('h2'), direct] })), { k: 0, n: 1, chains: 2, pending: true });
  // 引き戻しの記録だけ（元のATの記録がない）は数えない
  assert.deepEqual(countReturns(machine({ ats: [atRec('a1', 'return')] })), { k: 1, n: 0, chains: 0, pending: false });
});

test('引き戻し：推測値（6・9・13.5%）で二項・重み0.5・示唆込みの列だけ。全設定同じ率なら影響なし', () => {
  const m = machine({ hits: [winHit('h1'), loseHit('h2')], ats: [atRec('a9', 'return')] });
  const r = computeResult(m, noFirst());
  const it = item(r, 'atReturn');
  assert.equal(it.used, true);
  assert.deepEqual(it.columns, ['hint']);
  assert.equal(it.weight, 0.5);
  assert.equal(it.count, 2);
  closeVec(it.logLik, binomialLogLik(1, 2, [0.06, 0.06, 0.09, 0.09, 0.135, 0.135]).map((x) => x * 0.5));
  assert.ok(it.effect61 > 0, '2回のうち1回引き戻し＝高設定寄り');
  closeVec(r.columns.number.posterior, UNIFORM, 1e-12);
  const none = computeResult(machine({ hits: [winHit('h1'), loseHit('h2')] }), noFirst());
  assert.ok(item(none, 'atReturn').effect61 < 0, '引き戻しなしで終わっただけなら、弱く低設定寄り');
  close(item(none, 'atReturn').effect61, 0.5 * Math.log(0.865 / 0.94));
  const pending = computeResult(machine({ hits: [winHit('h1')] }), noFirst());
  assert.equal(item(pending, 'atReturn').used, false, 'AT中・結果待ちは数えない');
  const flat = computeResult(m, noFirst({ atReturnPct: [10, 10, 10, 10, 10, 10] }));
  closeVec(flat.columns.hint.posterior, UNIFORM, 1e-12);
});

test('キャラ紹介のデフォルト：1回で 設定6÷設定1＝0.8÷0.9（体感）。割合が全設定同じなら影響なし', () => {
  const r = computeResult(machine({ ats: [atRec('a1', 'return', [0, 0, 6])] }), settings());
  const it = item(r, 'charaIntro');
  assert.equal(it.count, 3);
  assert.equal(it.detail.defaults, 2);
  close(it.effect61, 2 * Math.log(0.8 / 0.9) + Math.log(2));
  assert.ok(item(computeResult(machine({ ats: [atRec('a1', 'return', [0])] }), settings()), 'charaIntro').effect61 < 0, 'デフォルトだけなら低設定寄り');
  const flat = computeResult(machine({ ats: [atRec('a1', 'return', [0, 1, 4])] }), settings({ introDefaultPct: [85, 85, 85, 85, 85, 85] }));
  closeVec(flat.columns.hint.posterior, UNIFORM, 1e-12);
});
