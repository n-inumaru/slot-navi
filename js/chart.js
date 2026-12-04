// グラフ（SVG）。色は style.css の変数（--series-1・--series-2・--pos・--neg。dataviz の検証済みの色）。
// 色だけに頼らないように、すべての棒に数値ラベルを付け、凡例と表も出す。計算はしない。

import { esc, pct } from './ui.js';

/** 目盛りの最大（25%・50%・75%・100%のどれか。データの最大を超える一番小さいもの） */
function niceMax(values) {
  const m = Math.max(0, ...values.filter(Number.isFinite));
  for (const x of [0.25, 0.5, 0.75, 1]) if (m <= x) return x;
  return 1;
}

/**
 * 設定1〜6の事後確率の横棒（2列：数字のみ・示唆込み）
 * @param {{key:string, label:string, values:number[]}[]} series 1つ目＝--series-1、2つ目＝--series-2
 */
export function posteriorChart(series) {
  const W = 360;
  const left = 46;
  const right = 46; // 数値ラベルの場所
  const plotW = W - left - right;
  const barH = 12;
  const gapIn = 2;
  const gapOut = 11;
  const groupH = series.length * barH + (series.length - 1) * gapIn;
  const top = 4;
  const H = top + 6 * groupH + 5 * gapOut + 22;
  const max = niceMax(series.flatMap((s) => s.values));
  const x = (v) => left + (Math.max(0, v) / max) * plotW;
  const ticks = [0, max / 2, max];
  const plotBottom = top + 6 * groupH + 5 * gapOut + 4;
  let out = '';
  for (const t of ticks) {
    out += `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 2}" y2="${plotBottom}"/>`;
    out += `<text class="tick" x="${x(t)}" y="${plotBottom + 14}" text-anchor="middle">${pct(t)}</text>`;
  }
  for (let s = 0; s < 6; s++) {
    const gy = top + s * (groupH + gapOut);
    out += `<text class="cat" x="${left - 8}" y="${gy + groupH / 2 + 4}" text-anchor="end">設定${s + 1}</text>`;
    series.forEach((ser, i) => {
      const v = ser.values[s];
      const y = gy + i * (barH + gapIn);
      const w = Math.max(0, x(v) - left);
      const r = Math.min(4, w / 2, barH / 2);
      // 右端（データの端）だけ角を丸める
      const d = w < 0.5 ? '' : `M${left},${y}H${left + w - r}Q${left + w},${y} ${left + w},${y + r}V${y + barH - r}Q${left + w},${y + barH} ${left + w - r},${y + barH}H${left}Z`;
      out += `<g class="bar s${i + 1}"><title>設定${s + 1}・${esc(ser.label)}：${pct(v, 1)}</title>`;
      if (d) out += `<path d="${d}"/>`;
      out += `<text class="val" x="${left + w + 4}" y="${y + barH - 2}">${pct(v)}</text></g>`;
    });
  }
  out += `<line class="axis" x1="${left}" x2="${left}" y1="${top - 2}" y2="${plotBottom}"/>`;
  const legend = series.map((ser, i) => `<span class="legend-item"><span class="swatch s${i + 1}" aria-hidden="true"></span>${esc(ser.label)}</span>`).join('');
  const label = series.map((ser) => `${ser.label}：${ser.values.map((v, s) => `設定${s + 1} ${pct(v)}`).join('、')}`).join('。');
  return `<div class="legend">${legend}</div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${out}</svg>`;
}

/** 倍率の表示（×2.3、×0.45、×50） */
export function ratioText(logRatio) {
  if (!Number.isFinite(logRatio)) return '—';
  const r = Math.exp(logRatio);
  if (r >= 1000) return '×999+';
  if (r < 0.001) return '×0.001未満';
  if (r >= 10) return `×${r.toFixed(0)}`;
  if (r >= 1) return `×${r.toFixed(1)}`;
  return `×${r.toFixed(2)}`;
}

/**
 * 項目ごとの効きの横棒（設定6 vs 設定1 の対数尤度比。右＝高設定寄り、左＝低設定寄り。中央が0）
 * @param {number} value 対数尤度比
 * @param {number} scale 端までの大きさ（全項目の最大）
 */
export function effectBar(value, scale) {
  const W = 300;
  const mid = W / 2;
  const v = Number.isFinite(value) ? Math.max(-scale, Math.min(scale, value)) : 0;
  const len = scale > 0 ? (Math.abs(v) / scale) * (mid - 2) : 0;
  const cls = v >= 0 ? 'pos' : 'neg';
  const x0 = v >= 0 ? mid : mid - len;
  return `<svg class="effect-bar" viewBox="0 0 ${W} 12" preserveAspectRatio="none" aria-hidden="true">
    <line class="axis" x1="${mid}" x2="${mid}" y1="0" y2="12"/>
    ${len >= 0.5 ? `<rect class="${cls}" x="${x0}" y="2" width="${len}" height="8" rx="2"/>` : ''}
  </svg>`;
}
