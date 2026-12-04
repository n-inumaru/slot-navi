// シミュレーション（較正の確認）の共通部分（設計書の第10章-2・3、第6章）
// テスト（simulation.test.mjs）と、結果の表を出すスクリプト（sim-report.mjs）から使う。
//
// 擬似データ：設定 s で N ゲーム回したときの
//   弱チェリー ~ 二項(N, 1/弱チェ_s)、スイカ ~ 二項(N, 1/79.9)、CZ ~ 二項(スイカ, CZ率_s)、
//   ボーナス初当たりと、ボーナスのうち AT当選（下の generateMachine）。
// 第6章の見積もりと同じく、総G＝通常時G＝N とする（4項目：ボーナス・ボーナス→AT当選・弱チェリー・スイカ→CZ）。
// 真の設定は均等に選ぶ（アプリの事前＝均等と同じ）。乱数は固定シード。
// 2026-12-05 フェーズ4：ボーナスとATの重なりを直したので、データも実機の形（AT＝ボーナス経由＋AT直撃）で作る。

import { computeResult } from '../js/engine.js';
import { createMachine, defaultSettings } from '../js/storage.js';
import { BONUS_DENOM, AT_DENOM, AT_DIRECT_DENOM, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT, COMMON_DENOM } from '../js/spec.js';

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
 * ボーナスと AT の作り方（実機の形。2026-12-05 ユーザー確認：AT はボーナス経由か AT直撃。エピボは AT確定）
 *   ボーナス ~ 二項(N, 1/B_s)、ボーナスのうち AT ~ 二項(ボーナス, r_s)、（AT直撃 ~ 二項(N, p_D)。「数字のみ」の列には入らないので作らない）
 *   r_s ＝ B_s × (1/A_s − p_D)。AT初当たりの合計は 1/A_s になる（解析値と同じ）。
 * directScale：本当の AT直撃が、アプリの実践値（1/D_s）の何倍あるか。1＝実践値どおり（アプリのモデルと同じ＝正しいモデル）。
 *   0＝本当は直撃がない、2＝本当は2倍ある（実践値がずれていたときに、結果がどれだけずれるかの確認）
 */
export function generateMachine(rng, s, N, model = { kind: 'struct', directScale: 1 }) {
  const i = s - 1;
  const suika = binomial(rng, N, 1 / COMMON_DENOM.suika);
  const cz = binomial(rng, suika, SUIKA_CZ_PCT[i] / 100);
  const cherry = binomial(rng, N, 1 / CHERRY_WEAK_DENOM[i]);
  const bonus = binomial(rng, N, 1 / BONUS_DENOM[i]);
  const pDirect = (model.directScale ?? 1) / AT_DIRECT_DENOM[i];
  const r = BONUS_DENOM[i] * (1 / AT_DENOM[i] - pDirect);
  const atBonus = binomial(rng, bonus, r);
  const m = createMachine('sim', 'm1', new Date(2026, 11, 5));
  // ボーナスのうち AT当選は「ATの補正」で入れる（engine は ボーナス経由の AT として数える）
  m.obs = { ...m.obs, totalG: N, normalG: N, cherry, bonusAdjust: bonus, atAdjust: atBonus };
  m.periods[0] = { ...m.periods[0], morning: false, suika, suikaCz: cz };
  return m;
}

/** 重みの組（数字のみの4項目。ボーナス初当たりとボーナス→AT当選に同じ重み） */
export function weightSettings(bonusAt) {
  const st = defaultSettings();
  st.weights = { ...st.weights, bonus: bonusAt, atPerBonus: bonusAt };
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
  { id: 'struct', name: '実機の形（AT直撃は実践値どおり）', model: { kind: 'struct', directScale: 1 } },
  { id: 'd0', name: '実践値がずれていた：本当は直撃なし', model: { kind: 'struct', directScale: 0 } },
  { id: 'd2', name: '実践値がずれていた：本当は直撃が2倍', model: { kind: 'struct', directScale: 2 } },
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

/**
 * 第6章の見積もり（KL ダイバージェンス。1000Gあたり、真の設定6・設定6 vs 設定1）を式で計算する。
 * 2026-12-05 フェーズ4：ボーナス初当たり＋ボーナス→AT当選（ボーナスの期待回数 × 割合の KL）。
 * atFirstOld は前の版の「AT初当たりを独立に足した」値（比較用。ボーナス経由の AT を二重に数えていた分）
 */
export function analyticKl61(bonusAtWeight = 1) {
  const kl = (p, q) => p * Math.log(p / q) + (1 - p) * Math.log((1 - p) / (1 - q));
  const per = 1000;
  const r = (i) => BONUS_DENOM[i] * (1 / AT_DENOM[i] - 1 / AT_DIRECT_DENOM[i]);
  const cherry = per * kl(1 / CHERRY_WEAK_DENOM[5], 1 / CHERRY_WEAK_DENOM[0]);
  const suika = (per / COMMON_DENOM.suika) * kl(SUIKA_CZ_PCT[5] / 100, SUIKA_CZ_PCT[0] / 100);
  const bonus = per * kl(1 / BONUS_DENOM[5], 1 / BONUS_DENOM[0]);
  const atPerBonus = (per / BONUS_DENOM[5]) * kl(r(5), r(0));
  const atDirect = per * kl(1 / AT_DIRECT_DENOM[5], 1 / AT_DIRECT_DENOM[0]);
  const atFirstOld = per * kl(1 / AT_DENOM[5], 1 / AT_DENOM[0]);
  const total = cherry + suika + bonusAtWeight * (bonus + atPerBonus);
  return { cherry, suika, bonus, atPerBonus, atDirect, atFirstOld, total, gTo10x: (Math.log(10) / total) * 1000 };
}
