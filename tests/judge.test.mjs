// 判定ラベル（第7章の5・第13章-6。フェーズ2で追加。しきい値は 2026-12-05 ユーザー決定）
import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeLabel, computeResult, JUDGE_LABELS } from '../js/engine.js';
import { createMachine, defaultSettings, sanitizeSettings, sanitize, loadData, memoryStore, STORAGE_KEY } from '../js/storage.js';
import { CALC_DEFAULTS } from '../js/spec.js';

const NOW = new Date(2026, 11, 5, 10, 0, 0);
const UNIFORM = Array(6).fill(1 / 6);

test('既定のしきい値は 最大÷最小 2倍・設定4以上 65%／35%', () => {
  assert.deepEqual({ ...CALC_DEFAULTS.judge }, { infoRatio: 2, high: 0.65, low: 0.35 });
  assert.deepEqual(defaultSettings().judge, { infoRatio: 2, high: 0.65, low: 0.35 });
});

test('データなし（均等）は情報不足', () => {
  const j = judgeLabel(UNIFORM);
  assert.equal(j.id, 'insufficient');
  assert.equal(j.label, '情報不足');
  assert.ok(Math.abs(j.atLeast4 - 0.5) < 1e-12);
  assert.ok(Math.abs(j.ratio - 1) < 1e-12);
});

test('最大÷最小が2倍未満なら、設定4以上が高くても情報不足', () => {
  const p = [0.12, 0.12, 0.12, 0.2, 0.21, 0.23]; // 0.23/0.12 ≒ 1.92
  const sum = p.reduce((a, b) => a + b, 0);
  const j = judgeLabel(p.map((x) => x / sum));
  assert.equal(j.id, 'insufficient');
});

test('設定4以上 65%以上＝高設定寄り、35%以下＝低設定寄り、その間＝五分（境界を含む）', () => {
  const make = (hi) => [ (1 - hi) * 0.7, (1 - hi) * 0.2, (1 - hi) * 0.1, hi * 0.1, hi * 0.2, hi * 0.7 ];
  assert.equal(judgeLabel(make(0.65)).id, 'high');
  assert.equal(judgeLabel(make(0.8)).id, 'high');
  assert.equal(judgeLabel(make(0.35)).id, 'low');
  assert.equal(judgeLabel(make(0.2)).id, 'low');
  assert.equal(judgeLabel(make(0.5)).id, 'even');
  assert.equal(judgeLabel(make(0.64)).id, 'even');
  assert.equal(judgeLabel(make(0.36)).id, 'even');
});

test('しきい値は設定で変えられる。壊れた値は既定値', () => {
  const p = [0.05, 0.05, 0.1, 0.2, 0.25, 0.35]; // 設定4以上 0.8
  assert.equal(judgeLabel(p, { infoRatio: 2, high: 0.85, low: 0.35 }).id, 'even');
  assert.equal(judgeLabel(p, { infoRatio: 10, high: 0.65, low: 0.35 }).id, 'insufficient');
  assert.equal(judgeLabel(p, { infoRatio: 'x', high: null }).id, 'high');
  assert.equal(judgeLabel([NaN, 1, 1, 1, 1, 1]).id, 'insufficient'); // 壊れた確率は均等扱い
  assert.equal(judgeLabel(undefined).id, 'insufficient');
  assert.deepEqual(Object.keys(JUDGE_LABELS), ['insufficient', 'low', 'even', 'high']);
});

test('確率0の設定があっても落ちない（最大÷最小＝∞）', () => {
  const j = judgeLabel([0, 0, 0, 0, 0, 1]);
  assert.equal(j.ratio, Infinity);
  assert.equal(j.id, 'high');
});

test('computeResult の列ごとに judge が付く（設定のしきい値を使う）', () => {
  const m = createMachine('t', 'm1', NOW);
  const r0 = computeResult(m, defaultSettings());
  assert.equal(r0.columns.number.judge.id, 'insufficient');
  assert.equal(r0.columns.hint.judge.id, 'insufficient');
  // 小さいキュゥべえ（設定6）を入れると、示唆込みは高設定寄り・数字のみは情報不足のまま
  m.hits = [{ id: 'h1', kind: 'big', pt: null, at: false, periodId: 'p1', createdAt: null, detail: { endScreen: 'big-kyubey-small' } }];
  const r1 = computeResult(m, defaultSettings());
  assert.equal(r1.columns.number.judge.id, 'insufficient');
  assert.equal(r1.columns.hint.judge.id, 'high');
  const r2 = computeResult(m, { ...defaultSettings(), judge: { infoRatio: 2, high: 0.99, low: 0.01 } });
  assert.equal(r2.columns.hint.judge.id, 'even');
});

test('sanitizeSettings：judge の範囲を直す。judge のない古い設定は既定値で読める（format はそのまま）', () => {
  const w = [];
  const s = sanitizeSettings({ judge: { infoRatio: 0, high: 2, low: -1 } }, w);
  assert.deepEqual(s.judge, { infoRatio: 1, high: 0.99, low: 0.01 });
  assert.ok(w.some((x) => x.includes('judge.infoRatio')));
  const old = defaultSettings();
  delete old.judge;
  const w2 = [];
  assert.deepEqual(sanitizeSettings(old, w2).judge, { infoRatio: 2, high: 0.65, low: 0.35 });
  assert.deepEqual(w2, []);
  // フェーズ1の保存データ（judge なし）がそのまま読める
  const raw = sanitize({ format: 1, settings: old, machines: [createMachine('a', 'm1', NOW)] }, NOW).data;
  const store = memoryStore({ [STORAGE_KEY]: JSON.stringify(raw).replace(/,"judge":\{[^}]*\}/, '') });
  const loaded = loadData(store, NOW);
  assert.equal(loaded.status, 'loaded');
  assert.deepEqual(loaded.data.settings.judge, { infoRatio: 2, high: 0.65, low: 0.35 });
});
