// シミュレーションの結果を表（Markdown）で出す：npm run sim
// 設計書の「15. 進み具合」に貼る用。固定シードなので、何度実行しても同じ結果になる（テストとも同じ）。
import { runAll, analyticKl61 } from './sim-lib.mjs';

const TRIALS = Number(process.argv[2]) || 1000; // 設定ごとの試行数
const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '—');

const t0 = Date.now();
const results = runAll(TRIALS);
console.log(`# シミュレーション（固定シード・設定ごとに ${TRIALS} 回 × 6設定・事前＝均等・「数字のみ」の列）\n`);

console.log('## (a) 真の設定の事後確率の平均（1/6＝16.7% より高ければ、正しい方向に動いている）\n');
console.log('| モデル | ボーナス・ATの重み | N | 設1 | 設2 | 設3 | 設4 | 設5 | 設6 | 平均 |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  console.log(`| ${r.name} | ${r.w} | ${r.N} | ${r.cal.meanTrue.map(pct).join(' | ')} | ${pct(r.cal.meanTrueAvg)} |`);
}

console.log('\n## (b) 較正：「設定3以上」の確率が 75〜85% と出たもののうち、本当に設定3以上だった割合（80%前後なら正しい）\n');
console.log('| モデル | ボーナス・ATの重み | N | 件数 | 出した確率の平均 | 当たった割合 | 「80%以上」と出た件数 | その平均 | 当たった割合 | Brier |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  const { bin80: b, over80: o } = r.cal;
  console.log(`| ${r.name} | ${r.w} | ${r.N} | ${b.n} | ${pct(b.predicted)} | ${pct(b.observed)} | ${o.n} | ${pct(o.predicted)} | ${pct(o.observed)} | ${r.cal.brier.toFixed(4)} |`);
}

console.log('\n## 第6章の見積もりとの比較（真の設定6。設定6 vs 設定1 の対数尤度比）\n');
const a1 = analyticKl61(1);
const a7 = analyticKl61(0.7);
console.log(`式（第6章と同じ計算）：重み1 → 1000Gあたり ${a1.total.toFixed(3)} nat（弱チェ ${a1.cherry.toFixed(3)}・スイカ→CZ ${a1.suika.toFixed(3)}・ボーナス ${a1.bonus.toFixed(3)}・ボーナス→AT当選 ${a1.atPerBonus.toFixed(3)}）→ 10倍まで約 ${Math.round(a1.gTo10x)}G。重み0.7 → ${a7.total.toFixed(3)} nat → 約 ${Math.round(a7.gTo10x)}G`);
console.log(`（参考）AT直撃（示唆込みの列）は ${a1.atDirect.toFixed(3)} nat。前の版の「AT初当たり」を独立に足すと ${a1.atFirstOld.toFixed(3)} nat（ボーナス経由の AT を二重に数えていた分を含む）\n`);
console.log('| モデル | ボーナス・ATの重み | N | 平均の対数尤度比 | 1000Gあたり | 10倍の差がつくまで |');
console.log('|---|---|---|---|---|---|');
for (const r of results) {
  console.log(`| ${r.name} | ${r.w} | ${r.N} | ${r.slope.mean.toFixed(2)} | ${r.slope.per1000.toFixed(3)} | 約${Math.round(r.slope.gTo10x).toLocaleString('ja-JP')}G |`);
}

console.log('\n## 較正の全体（実機の形・重み1・N=3000。「設定3以上」の確率を10%刻み）\n');
const ref = results.find((r) => r.model === 'struct' && r.w === 1 && r.N === 3000);
console.log('| 出した確率 | 件数 | 平均 | 当たった割合 |');
console.log('|---|---|---|---|');
for (const b of ref.cal.bins) console.log(`| ${pct(b.lo)}〜${pct(b.hi)} | ${b.n} | ${pct(b.predicted)} | ${pct(b.observed)} |`);

console.log(`\n（計算時間 ${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
