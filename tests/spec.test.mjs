// spec.js：機種データの形と整合（設計書の第3章・第16章）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_VERSION, BONUS_DENOM, AT_DENOM, PAYOUT, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT, AT_DIRECT_DENOM,
  EPISODE_PCT, EPISODE_PROB, MODE_PCT, MODE_PROB, MODE_BONUS_PCT, MODE_BONUS_PROB, MITAMA_AT_PCT, NOTE_BIG_END, NOTE_AT_END, NOTE_GROUPS, PT_EARLY,
} from '../js/spec.js';

test('SPEC_VERSION', () => {
  assert.equal(SPEC_VERSION, 'magireco-2026-12-05b');
});

test('設定別の表はどれも6つの正の数', () => {
  for (const t of [BONUS_DENOM, AT_DENOM, PAYOUT, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT, AT_DIRECT_DENOM,
    ...Object.values(EPISODE_PCT), ...Object.values(MODE_PCT), ...Object.values(MODE_BONUS_PCT), ...Object.values(MITAMA_AT_PCT)]) {
    assert.equal(t.length, 6);
    assert.ok(t.every((x) => Number.isFinite(x) && x > 0));
  }
});

test('高設定ほど当たりやすい・機械割が高い（表の向きの確認）', () => {
  for (const t of [BONUS_DENOM, AT_DENOM, CHERRY_WEAK_DENOM]) for (let i = 1; i < 6; i++) assert.ok(t[i] < t[i - 1]);
  for (const t of [PAYOUT, SUIKA_CZ_PCT]) for (let i = 1; i < 6; i++) assert.ok(t[i] > t[i - 1]);
  assert.deepEqual([...AT_DIRECT_DENOM], [11000, 11000, 7500, 7500, 4500, 4500]);
  assert.deepEqual({ ...PT_EARLY }, { low: 0.19, high: 0.43, w: 0.5 });
});

test('エピソード・モード：端数で100%にならない設定も、正規化で合計1', () => {
  const rawSum = (t, s) => Object.values(t).reduce((a, v) => a + v[s], 0);
  assert.ok(Math.abs(rawSum(EPISODE_PCT, 0) - 100.1) < 1e-9, '設定1のエピソードは 100.1%');
  for (let s = 0; s < 6; s++) {
    assert.ok(Math.abs(rawSum(EPISODE_PROB, s) - 1) < 1e-12);
    assert.ok(Math.abs(rawSum(MODE_PROB, s) - 1) < 1e-12);
    assert.ok(Math.abs(rawSum(MODE_PCT, s) - 100) <= 0.1 + 1e-9, 'モードの表は 99.9〜100.1%');
    assert.ok(Math.abs(rawSum(MODE_BONUS_PROB, s) - 1) < 1e-12);
    assert.ok(Math.abs(rawSum(MODE_BONUS_PCT, s) - 100) <= 0.2 + 1e-9, 'ボーナス終了時の移行の表は 99.9〜100.2%');
  }
});

test('ボーナス終了時のモード移行（なな徹、2026-12-05 ユーザー提供の画像と同じ値）：高設定ほど いろは以外に移りやすい', () => {
  assert.deepEqual([...MODE_BONUS_PCT.iroha], [77.7, 77.7, 74.2, 70.3, 66.4, 64.1]);
  assert.deepEqual([...MODE_BONUS_PCT.kuroe], [5.1, 5.1, 5.5, 6.3, 7.0, 7.8]);
  for (let i = 1; i < 6; i++) assert.ok(MODE_BONUS_PCT.iroha[i] <= MODE_BONUS_PCT.iroha[i - 1]);
  // AT終了時の振り分けより いろはに残りやすい（いろは以外へは少しずつ移る）
  for (let s = 0; s < 6; s++) assert.ok(MODE_BONUS_PROB.iroha[s] > MODE_PROB.iroha[s]);
});

test('noteの件数：種類の合計がサンプルと一致（第16-2章）', () => {
  for (const t of [NOTE_BIG_END, NOTE_AT_END]) {
    for (const g of NOTE_GROUPS) {
      const sum = Object.values(t.counts).reduce((a, c) => a + c[g], 0);
      assert.equal(sum, t.samples[g], `${g}`);
    }
  }
});
