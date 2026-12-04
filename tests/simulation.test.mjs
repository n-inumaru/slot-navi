// シミュレーション（設計書の第10章-2 較正・第6章の見積もりとの比較）
// 固定シード。結果の表は npm run sim で出る（同じ数字）。
// 2026-12-05 フェーズ4：データは実機の形（AT＝ボーナス経由＋AT直撃。ボーナスとATの重なりを直したモデルで計算）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, binomial, runTrials, runAll, analyticKl61, weightSettings, SIM_NS } from './sim-lib.mjs';

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const results = runAll(1000);
const pick = (model, w, N) => results.find((r) => r.model === model && r.w === w && r.N === N);

test('乱数：固定シードで同じ結果。二項乱数の平均が np に近い', () => {
  const a = runTrials({ seed: 7, N: 500, trialsPerSetting: 3, model: { kind: 'struct', directScale: 1 }, settingsList: [weightSettings(1)] });
  const b = runTrials({ seed: 7, N: 500, trialsPerSetting: 3, model: { kind: 'struct', directScale: 1 }, settingsList: [weightSettings(1)] });
  assert.deepEqual(a, b);
  const rng = mulberry32(1);
  for (const [n, p] of [[3000, 1 / 60], [80, 0.3], [6000, 1 / 4500]]) {
    let s = 0;
    const T = 4000;
    for (let i = 0; i < T; i++) s += binomial(rng, n, p);
    const mean = s / T;
    const se = Math.sqrt((n * p * (1 - p)) / T);
    assert.ok(Math.abs(mean - n * p) < 4 * se, `n=${n} p=${p}: ${mean} vs ${n * p}`);
  }
});

test('(a) 真の設定の事後確率の平均が 1/6 より高い（N が増えるほど高い）', (t) => {
  for (const r of results) {
    assert.ok(r.cal.meanTrueAvg > 1 / 6, `${r.name} w=${r.w} N=${r.N}: ${pct(r.cal.meanTrueAvg)}`);
    if (r.N >= 3000) r.cal.meanTrue.forEach((p, i) => assert.ok(p > 1 / 6, `${r.name} w=${r.w} N=${r.N} 設定${i + 1}: ${pct(p)}`));
  }
  for (const w of [1, 0.7]) {
    const avg = SIM_NS.map((N) => pick('struct', w, N).cal.meanTrueAvg);
    assert.ok(avg[0] < avg[1] && avg[1] < avg[2]);
  }
  for (const N of SIM_NS) {
    const r = pick('struct', 1, N);
    t.diagnostic(`実機の形・既定の重み1・N=${N}：真の設定の事後の平均 ${r.cal.meanTrue.map(pct).join(' / ')}（平均 ${pct(r.cal.meanTrueAvg)}）`);
  }
});

test('(b) 較正：「設定3以上 80%」前後と出たもののうち、本当に設定3以上の割合が 80% 前後（実機の形・既定の重み1）', (t) => {
  for (const N of SIM_NS) {
    const { bin80, bins } = pick('struct', 1, N).cal;
    assert.ok(bin80.n >= 300, `件数 ${bin80.n}`);
    assert.ok(Math.abs(bin80.observed - bin80.predicted) <= 0.04, `N=${N}: 出した ${pct(bin80.predicted)} → 当たり ${pct(bin80.observed)}`);
    for (const b of bins.filter((x) => x.n >= 200)) {
      assert.ok(Math.abs(b.observed - b.predicted) <= 0.06, `N=${N} ${pct(b.lo)}〜: ${pct(b.predicted)} vs ${pct(b.observed)}`);
    }
    t.diagnostic(`実機の形・重み1・N=${N}：75〜85%と出た ${bin80.n} 件 → 出した平均 ${pct(bin80.predicted)}、当たった割合 ${pct(bin80.observed)}`);
  }
});

test('AT直撃の実践値がずれていても、較正のずれは小さい（本当は直撃なし／2倍）', (t) => {
  for (const model of ['d0', 'd2']) {
    for (const N of SIM_NS) {
      const line = [1, 0.7].map((w) => {
        const { bin80: b } = pick(model, w, N).cal;
        assert.ok(Math.abs(b.observed - b.predicted) <= 0.07, `${model} w=${w} N=${N}: ${pct(b.predicted)} vs ${pct(b.observed)}`);
        return `重み${w}：出した ${pct(b.predicted)} → 当たり ${pct(b.observed)}（${b.n}件）`;
      });
      t.diagnostic(`${model === 'd0' ? '本当は直撃なし' : '本当は直撃が2倍'}・N=${N}：${line.join('／')}`);
    }
  }
});

test('第6章の見積もりとの比較：式とシミュレーションの「設定6 vs 設定1」の証拠の量が合う（重み1）', (t) => {
  const a = analyticKl61(1);
  // 前の版（AT初当たりを独立に足す）は 1.28 nat。ボーナス経由の AT を二重に数えていた分が減る
  assert.ok(a.total < 1.28 && a.total > 1.0, `式：${a.total}`);
  assert.ok(a.atPerBonus < a.atFirstOld, 'ボーナス→AT当選の証拠は、前の AT初当たりより小さい（重なっていた分）');
  for (const N of SIM_NS) {
    const s = pick('struct', 1, N).slope;
    assert.ok(Math.abs(s.per1000 - a.total) / a.total < 0.05, `N=${N}: ${s.per1000} vs ${a.total}`);
    t.diagnostic(`実機の形・重み1・N=${N}：1000Gあたり ${s.per1000.toFixed(3)} nat → 10倍まで約${Math.round(s.gTo10x)}G（式：${a.total.toFixed(3)} nat・約${Math.round(a.gTo10x)}G）`);
  }
  t.diagnostic(`式の内訳：弱チェ ${a.cherry.toFixed(3)}・スイカ→CZ ${a.suika.toFixed(3)}・ボーナス ${a.bonus.toFixed(3)}・ボーナス→AT当選 ${a.atPerBonus.toFixed(3)}（前の AT初当たり ${a.atFirstOld.toFixed(3)}）・AT直撃（示唆込み）${a.atDirect.toFixed(3)}`);
});
