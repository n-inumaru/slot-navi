// シミュレーション（較正の確認）の共通部分（設計書の第10章-2・3、第6章）
// テスト（simulation.test.mjs）と、結果の表を出すスクリプト（sim-report.mjs）から使う。
//
// 擬似データ：設定 s で N ゲーム回したときの
//   弱チェリー ~ 二項(N, 1/弱チェ_s)、スイカ ~ 二項(N, 1/79.9)、CZ ~ 二項(スイカ, CZ率_s)、
//   ボーナス・AT 初当たり（下の2つのモデル）。
// 第6章の見積もりと同じく、総G＝通常時G＝N とする（4項目：ボーナス・AT・弱チェリー・スイカ→CZ）。
// 真の設定は均等に選ぶ（アプリの事前＝均等と同じ）。乱数は固定シード。

import { computeResult } from '../js/engine.js';
import { createMachine, defaultSettings } from '../js/storage.js';
import { BONUS_DENOM, AT_DENOM, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT, COMMON_DENOM } from '../js/spec.js';

/** 固定シードの乱数（mulberry32）。[0, 1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 二項乱数（p が小さいときは成功の間隔を幾何分布で飛ばす。正確） */
export function binomial(rng, n, p) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (p > 0.2) {
    let k = 0;
    for (let i = 0; i < n; i++) if (rng() < p) k++;
    return k;
  }
  const logQ = Math.log(1 - p);
  let k = 0;
  let pos = -1;
  for (;;) {
    pos += 1 + Math.floor(Math.log(1 - rng()) / logQ);
    if (pos >= n) return k;
    k++;
  }
}

/**
 * ボーナスと AT の作り方
 * - independent：ボーナス ~ 二項(N, 1/B_s)、AT ~ 二項(N, 1/A_s) を別々に（重なりなし。w=1 が正しいモデル）
 * - overlap(f)：AT の割合 f がボーナス経由（ボーナス1回ごとに確率 f·B_s/A_s で AT）、残り 1−f は別ルート。
 *   AT の出現率は 1/A_s のまま（周辺分布は同じ）だが、ボーナスと AT の回数が相関する（二重に数える状態）
 */
export function generateMachine(rng, s, N, model = { kind: 'independent' }) {
  const i = s - 1;
  const suika = binomial(rng, N, 1 / COMMON_DENOM.suika);
  const cz = binomial(rng, suika, SUIKA_CZ_PCT[i] / 100);
  const cherry = binomial(rng, N, 1 / CHERRY_WEAK_DENOM[i]);
  const bonus = binomial(rng, N, 1 / BONUS_DENOM[i]);
  let at;
  if (model.kind === 'overlap') {
    const f = model.f;
    at = binomial(rng, bonus, f * BONUS_DENOM[i] / AT_DENOM[i]) + binomial(rng, N, (1 - f) / AT_DENOM[i]);
  } else {
    at = binomial(rng, N, 1 / AT_DENOM[i]);
  }
  const m = createMachine('sim', 'm1', new Date(2026, 11, 5));
  m.obs = { ...m.obs, totalG: N, normalG: N, cherry, bonusAdjust: bonus, atAdjust: at };
  m.periods[0] = { ...m.periods[0], morning: false, suika, suikaCz: cz };
  return m;
}

/** 重みの組（数字のみの4項目） */
export function weightSettings(bonusAt) {
  const st = defaultSettings();
  st.weights = { ...st.weights, bonus: bonusAt, at: bonusAt };
  st.cherryZeroIsData = true; // シミュレーションでは0回も本当のデータ
  return st;
}

/**
 * 1つのモデル・1つの N で、trialsPerSetting × 6 回の試行。
 * 同じ擬似データを、settingsList の各設定で評価する（重みの比較を公平にする）。
 * @returns {Array<{truth:number, post:number[], llr61:number}[]>} settingsList の順
 */
export function runTrials({ seed, N, trialsPerSetting, model, settingsList }) {
  const rng = mulberry32(seed);
  const out = settingsList.map(() => []);
  for (let t = 0; t < trialsPerSetting; t++) {
    for (let s = 1; s <= 6; s++) {
      const m = generateMachine(rng, s, N, model);
      settingsList.forEach((st, j) => {
        const r = computeResult(m, st);
        out[j].push({ truth: s, post: r.columns.number.posterior, llr61: r.columns.number.effect61 });
      });
    }
  }
  return out;
}

/** 較正の集計 */
export function calibration(rows) {
  const meanTrue = [1, 2, 3, 4, 5, 6].map((s) => {
    const r = rows.filter((x) => x.truth === s);
    return r.reduce((a, x) => a + x.post[s - 1], 0) / r.length;
  });
  const ge3 = rows.map((x) => ({ p: x.post[2] + x.post[3] + x.post[4] + x.post[5], hit: x.truth >= 3 }));
  const bin = (lo, hi) => {
    const r = ge3.filter((x) => x.p >= lo && x.p < hi);
    return { n: r.length, predicted: r.length ? r.reduce((a, x) => a + x.p, 0) / r.length : NaN, observed: r.length ? r.filter((x) => x.hit).length / r.length : NaN };
  };
  const bins = [];
  for (let k = 0; k < 10; k++) bins.push({ lo: k / 10, hi: (k + 1) / 10, ...bin(k / 10, k === 9 ? 1.0000001 : (k + 1) / 10) });
  const brier = ge3.reduce((a, x) => a + (x.p - (x.hit ? 1 : 0)) ** 2, 0) / ge3.length;
  return {
    meanTrue,
    meanTrueAvg: meanTrue.reduce((a, b) => a + b, 0) / 6,
    bin80: bin(0.75, 0.85), // 「設定3以上 80%」前後
    over80: bin(0.8, 1.0000001), // 「設定3以上 80%以上」と出たもの全体
    bins,
    brier,
  };
}

/** 設定6が真のとき、設定6 vs 設定1 の対数尤度比の平均（1000Gあたり）と、10倍（ln10）に届くG数 */
export function llrSlope(rows, N) {
  const r = rows.filter((x) => x.truth === 6);
  const mean = r.reduce((a, x) => a + x.llr61, 0) / r.length;
  const per1000 = (mean / N) * 1000;
  return { mean, per1000, gTo10x: (Math.log(10) / per1000) * 1000 };
}

export const SIM_NS = Object.freeze([1000, 3000, 6000]);
export const SIM_WEIGHTS = Object.freeze([1, 0.7]);
export const SIM_MODELS = Object.freeze([
  { id: 'indep', name: '独立（ボーナスとATが別々）', model: { kind: 'independent' } },
  { id: 'f05', name: '重なり f=0.5（ATの半分がボーナス経由）', model: { kind: 'overlap', f: 0.5 } },
  { id: 'f1', name: '重なり f=1（ATが全部ボーナス経由）', model: { kind: 'overlap', f: 1 } },
]);

/**
 * 全部の組（モデル × N × 重み）を固定シードで回す。テストと sim-report で同じ結果になる。
 * @returns {{model:string, name:string, N:number, w:number, cal:ReturnType<typeof calibration>, slope:ReturnType<typeof llrSlope>}[]}
 */
export function runAll(trialsPerSetting = 1000) {
  const results = [];
  for (const [mi, { id, name, model }] of SIM_MODELS.entries()) {
    for (const [ni, N] of SIM_NS.entries()) {
      const seed = 20261205 + 100 * mi + ni;
      const rows = runTrials({ seed, N, trialsPerSetting, model, settingsList: SIM_WEIGHTS.map(weightSettings) });
      SIM_WEIGHTS.forEach((w, j) => results.push({ model: id, name, N, w, cal: calibration(rows[j]), slope: llrSlope(rows[j], N) }));
    }
  }
  return results;
}

/** 第6章の見積もり（KL ダイバージェンス。1000Gあたり、設定6 vs 設定1）を式で計算する */
export function analyticKl61(bonusAtWeight = 1) {
  const kl = (p, q) => p * Math.log(p / q) + (1 - p) * Math.log((1 - p) / (1 - q));
  const per = 1000;
  const cherry = per * kl(1 / CHERRY_WEAK_DENOM[5], 1 / CHERRY_WEAK_DENOM[0]);
  const suika = (per / COMMON_DENOM.suika) * kl(SUIKA_CZ_PCT[5] / 100, SUIKA_CZ_PCT[0] / 100);
  const bonus = per * kl(1 / BONUS_DENOM[5], 1 / BONUS_DENOM[0]);
  const at = per * kl(1 / AT_DENOM[5], 1 / AT_DENOM[0]);
  const total = cherry + suika + bonusAtWeight * (bonus + at);
  return { cherry, suika, bonus, at, total, gTo10x: (Math.log(10) / total) * 1000 };
}
