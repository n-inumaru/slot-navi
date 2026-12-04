// storage.js：初期データ・sanitize・バックアップ・保存（設計書の第8章、第10章-4）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, CORRUPT_KEY, KEY_PREFIX, FORMAT, createInitialData, createMachine, createHit, createAt, defaultSettings,
  sanitize, sanitizeSettings, exportBackup, importBackup, loadData, saveData, memoryStore, nextId, syncAtRecords,
  duplicateMachine, atHasDetail,
} from '../js/storage.js';
import { computeResult } from '../js/engine.js';
import { SPEC_VERSION } from '../js/spec.js';

const NOW = new Date(2026, 11, 5, 10, 30, 0);

/** 記録の入った台（テスト用） */
function sampleData() {
  const d = createInitialData(NOW);
  const m = d.machines[0];
  m.label = '123番';
  m.obs = { totalG: 2500, normalG: 1900, normalGLog: [320, 410], cherry: 47, bonusAdjust: 1, atAdjust: 0 };
  m.periods = [
    { id: 'p1', morning: true, mode: { m: 'sana', conf: 'mid' }, suika: 8, suikaCz: 4 },
    { id: 'p2', morning: false, mode: { m: 'yachiyo', conf: 'high' }, suika: 22, suikaCz: 6 },
  ];
  m.hits = [
    createHit({ id: 'h1', kind: 'big', pt: 200, at: true, periodId: 'p1', detail: { endScreen: 'big-kyubey-small' }, createdAt: '2026-12-05T11:00:00' }),
    createHit({ id: 'h2', kind: 'epi', pt: 500, at: false, periodId: 'p2', detail: { chara: 'kuroe', kuroeChallenge: false } }),
    createHit({ id: 'h3', kind: 'mitama', pt: 950, at: false, periodId: 'p2', detail: { hatten: 'lv3' } }),
    createHit({ id: 'h4', kind: 'atDirect', pt: 0, at: true, periodId: 'p2' }),
  ];
  m.ats = [
    { ...createAt({ id: 'a1', trigger: 'bonus', hitId: 'h1' }), endScreen: 'at-magius', plate: 'gold', stories: [[5, 4, 3], [1, 2]], cards: ['witch-iincho', 'card-fukurou'], charaIntro: [6, 9] },
    createAt({ id: 'a2', trigger: 'direct', hitId: 'h4' }),
  ];
  d.machines.push(createMachine('456番', 'm2', NOW));
  d.currentId = 'm2';
  d.settings.prior = [40, 22, 15, 10, 8, 5];
  return d;
}

test('保存キーは slotnavi: から始まる', () => {
  assert.equal(KEY_PREFIX, 'slotnavi:');
  assert.equal(STORAGE_KEY, 'slotnavi:v1');
  assert.ok(CORRUPT_KEY.startsWith(KEY_PREFIX));
});

test('初期データの形（設計書の第8章）', () => {
  const d = createInitialData(NOW);
  assert.equal(d.format, 1);
  assert.equal(d.specVersion, SPEC_VERSION);
  assert.equal(d.currentId, 'm1');
  assert.equal(d.machines.length, 1);
  const m = d.machines[0];
  assert.deepEqual(m.obs, { totalG: 0, normalG: null, normalGLog: [], cherry: 0, bonusAdjust: 0, atAdjust: 0 });
  assert.deepEqual(m.periods, [{ id: 'p1', morning: true, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0 }]);
  assert.equal(m.createdAt, '2026-12-05T10:30:00');
  const s = d.settings;
  assert.deepEqual(s.prior, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(s.weights, { bonus: 0.7, at: 0.7, cherry: 1, czSuika: 1, episode: 1, mitama: 1, mode: 1, atDirect: 1 });
  assert.equal(s.epsilon, 0.02);
  assert.deepEqual(s.hintWeights, { weak: 1.2, strong: 2 });
  assert.equal(s.hintPlainLevel, 'strong');
  assert.deepEqual(s.empirical, { w: 0.5, alpha: 0.5 });
  assert.deepEqual(s.modeConf, { high: 0.4, mid: 0.25, low: 0.15 });
  assert.deepEqual(s.atDirectRate, [11000, 11000, 7500, 7500, 4500, 4500]);
  assert.deepEqual(s.ptEarly, { low: 0.19, high: 0.43, w: 0.5 });
  assert.equal(s.atDirectMorning, false);
  assert.equal(s.atDirectColumn, 'hint');
  assert.equal(s.excludeSanaSuika, true);
  assert.equal(s.cherryDenominator, 'total');
  assert.equal(s.exchangeYen, 20);
  assert.equal(s.gPerHour, 800);
  // 初期データはそのまま sanitize を通る（直すところがない）
  const again = sanitize(d, NOW);
  assert.deepEqual(again.data, d);
  assert.deepEqual(again.warnings, []);
});

test('保存 → 読み込みで一致', () => {
  const store = memoryStore();
  const d = sampleData();
  assert.deepEqual(saveData(d, store), { ok: true });
  const r = loadData(store, NOW);
  assert.equal(r.status, 'loaded');
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.data, d);
});

test('バックアップの書き出し → 読み込みで一致（format 1）', () => {
  const d = sampleData();
  const { filename, text } = exportBackup(d, NOW);
  assert.equal(filename, 'slotnavi-backup-20261205-1030.json');
  const body = JSON.parse(text);
  assert.equal(body.app, 'slotnavi');
  assert.equal(body.format, FORMAT);
  assert.equal(body.exportedAt, '2026-12-05T10:30:00');
  const r = importBackup(text, NOW);
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.data, d);
  // 計算結果も一致
  assert.deepEqual(computeResult(r.data.machines[0], r.data.settings), computeResult(d.machines[0], d.settings));
});

test('壊れた JSON でも落ちない。元の文字列は退避して、初期データで始める', () => {
  const store = memoryStore({ [STORAGE_KEY]: '{"format":1, "machines": [ broken' });
  const r = loadData(store, NOW);
  assert.equal(r.status, 'corrupt');
  assert.deepEqual(r.data, createInitialData(NOW));
  assert.equal(store.getItem(CORRUPT_KEY), '{"format":1, "machines": [ broken');
  for (const t of ['', 'null', '[]', '"x"', '42', '{"format":2,"machines":[]}']) {
    const s = memoryStore({ [STORAGE_KEY]: t });
    const out = loadData(s, NOW);
    assert.equal(out.status, 'corrupt', t);
    assert.equal(s.getItem(CORRUPT_KEY), t);
  }
  assert.equal(loadData(memoryStore(), NOW).status, 'new');
});

test('完済ナビ・スタディナビなど、他のアプリのキーには触れない', () => {
  const others = { 'kansai-navi:v1': '{"debts":[1]}', 'studynavi:v1': '{"x":1}', 'jakuten-navi': 'abc', settings: 'z' };
  const store = memoryStore(others);
  const keys = [];
  const spy = { getItem: store.getItem, removeItem: () => { throw new Error('消さない'); }, setItem: (k, v) => { keys.push(k); store.setItem(k, v); } };
  loadData(spy, NOW);
  saveData(sampleData(), spy);
  spy.getItem = () => 'broken{';
  loadData(spy, NOW);
  assert.ok(keys.length >= 2 && keys.every((k) => k.startsWith('slotnavi:')), keys.join(','));
  const dump = store.dump();
  for (const [k, v] of Object.entries(others)) assert.equal(dump[k], v);
});

test('保存できない・読めない store でも落ちない', () => {
  const full = { getItem: () => null, setItem: () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }, removeItem: () => {} };
  const r = saveData(sampleData(), full);
  assert.equal(r.ok, false);
  assert.match(r.error, /QuotaExceededError/);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
  assert.equal(loadData(broken, NOW).status, 'unavailable');
  assert.equal(loadData(null, NOW).status, 'unavailable');
  assert.equal(saveData(sampleData(), null).ok, false);
});

test('sanitize：どんな値でも落ちず、使えるデータを返す', () => {
  const junk = [undefined, null, 0, 'x', [], {}, { machines: 'x' }, { machines: [null, 1, 'a', []] }, { settings: [], machines: [{}] },
    { machines: [{ obs: null, periods: [null, { suika: -5, suikaCz: 'abc' }], hits: [{ kind: 'nope' }, null, { kind: 'big', detail: 'x', pt: 123 }], ats: [{ trigger: 'x' }, { trigger: 'cz', stories: 'x', cards: [1, 'bad'], charaIntro: ['9', 10] }] }] }];
  for (const raw of junk) {
    const { data } = sanitize(raw, NOW);
    assert.equal(data.format, 1);
    assert.ok(data.machines.length >= 1);
    assert.ok(data.machines.some((m) => m.id === data.currentId));
    for (const m of data.machines) {
      assert.ok(m.periods.length >= 1);
      const r = computeResult(m, data.settings);
      assert.ok(r.columns.hint.posterior.every(Number.isFinite));
    }
    // 2回目は直すところがない（冪等）
    const again = sanitize(data, NOW);
    assert.deepEqual(again.data, data);
    assert.deepEqual(again.warnings, []);
  }
});

test('sanitize：負数・NaN・文字列の数・範囲外を直し、warnings に残す', () => {
  const raw = sampleData();
  const m = raw.machines[0];
  m.obs.totalG = -10;
  m.obs.cherry = '12';
  m.obs.normalG = 'abc';
  m.periods[0].suika = 3.7;
  m.hits[0].pt = 150; // pt台は100刻み（150は不正）
  raw.settings.epsilon = 0;
  raw.settings.weights = { midama: 0.5, bonus: 99 };
  raw.settings.prior = [0, 0, 0, 0, 0, 0];
  raw.settings.atDirectRate = [1, 2, 3];
  const { data, warnings } = sanitize(raw, NOW);
  const o = data.machines[0].obs;
  assert.equal(o.totalG, 0);
  assert.equal(o.cherry, 12);
  assert.equal(o.normalG, null);
  assert.equal(data.machines[0].periods[0].suika, 3);
  assert.equal(data.machines[0].hits[0].pt, null);
  assert.equal(data.settings.epsilon, 1e-6, 'ε は 0 にしない（NaN 防止）');
  assert.equal(data.settings.weights.mitama, 0.5, '設計書の綴り midama も読む');
  assert.equal(data.settings.weights.bonus, 5);
  assert.deepEqual(data.settings.prior, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(data.settings.atDirectRate, [11000, 11000, 7500, 7500, 4500, 4500]);
  for (const key of ['settings.prior', 'settings.weights.bonus', 'settings.epsilon', 'settings.atDirectRate', 'obs.totalG', 'obs.normalG', 'hits[0].pt']) {
    assert.ok(warnings.some((w) => w.includes(key)), `${key} の warning がある：\n${warnings.join('\n')}`);
  }
});

test('sanitize：重なった id・つながらない参照・不正な STORY を直す', () => {
  const raw = sampleData();
  const m = raw.machines[0];
  raw.machines[1].id = m.id; // 台の id が重なる
  m.hits.push({ ...m.hits[0] }); // 当たりの id が重なる
  m.hits[1].periodId = 'p99';
  m.ats[0].hitId = 'h99';
  m.ats[0].stories = [[5, 5, 4], [6, 1], [1, 2, 3, 4, 5, 1], 'x', [2]];
  m.ats[0].cards.push('unknown-card');
  m.ats[0].charaIntro.push(10);
  m.hits.push({ id: 'h7', kind: 'unknown' });
  const { data } = sanitize(raw, NOW);
  const [a, b] = data.machines;
  assert.notEqual(a.id, b.id);
  assert.equal(new Set(a.hits.map((h) => h.id)).size, a.hits.length);
  assert.equal(a.hits.length, 5, '種類が不明な当たりは外す');
  assert.equal(a.hits[1].periodId, null);
  assert.equal(a.ats[0].hitId, null);
  assert.deepEqual(a.ats[0].stories, [[5, 4], [1], [1, 2, 3, 4, 5], [2]]);
  assert.deepEqual(a.ats[0].cards, ['witch-iincho', 'card-fukurou']);
  assert.deepEqual(a.ats[0].charaIntro, [6, 9]);
});

test('importBackup：他のアプリのバックアップ・新しい format・壊れた JSON は読まない', () => {
  assert.equal(importBackup('{ broken').ok, false);
  assert.equal(importBackup('[]').ok, false);
  assert.equal(importBackup(JSON.stringify({ app: 'studynavi', format: 1, machines: [] })).ok, false);
  const r2 = importBackup(JSON.stringify({ app: 'slotnavi', format: 2, machines: [] }));
  assert.equal(r2.ok, false);
  assert.match(r2.error, /新しい版/);
  assert.equal(importBackup(JSON.stringify({ format: 1, settings: {} })).ok, false, '台のデータがない');
  // app がない（手で作ったもの）でも、形が合えば読む
  const ok = importBackup(JSON.stringify({ format: 1, machines: [{ label: 'x' }] }), NOW);
  assert.equal(ok.ok, true);
  assert.equal(ok.data.machines[0].label, 'x');
});

test('nextId・duplicateMachine・atHasDetail', () => {
  assert.equal(nextId('h', []), 'h1');
  assert.equal(nextId('h', [{ id: 'h3' }, { id: 'h10' }, { id: 'x99' }]), 'h11');
  const d = sampleData();
  const copy = duplicateMachine(d.machines[0], 'm3', undefined, NOW);
  assert.equal(copy.id, 'm3');
  assert.equal(copy.label, '123番（コピー）');
  assert.deepEqual(copy.hits, d.machines[0].hits);
  copy.hits.pop();
  assert.equal(d.machines[0].hits.length, 4, '元の台は変わらない');
  assert.equal(atHasDetail(d.machines[0].ats[0]), true);
  assert.equal(atHasDetail(d.machines[0].ats[1]), false);
});

test('syncAtRecords：AT直撃・AT当選ありのボーナスに AT 記録を作り、外れたら消す', () => {
  const m = createMachine('t', 'm1', NOW);
  m.hits = [
    createHit({ id: 'h1', kind: 'big', at: true, periodId: 'p1' }),
    createHit({ id: 'h2', kind: 'mitama', at: false, periodId: 'p1' }),
    createHit({ id: 'h3', kind: 'atDirect', at: true, periodId: 'p1' }),
  ];
  m.ats = [createAt({ id: 'a1', trigger: 'cz' })];
  const r1 = syncAtRecords(m);
  assert.equal(r1.created.length, 2);
  assert.deepEqual(r1.machine.ats.map((a) => [a.trigger, a.hitId]), [['cz', null], ['bonus', 'h1'], ['direct', 'h3']]);
  assert.equal(m.ats.length, 1, '元の台は変わらない');
  const again = syncAtRecords(r1.machine);
  assert.equal(again.created.length + again.removed.length, 0, '2回目は何もしない');
  const m2 = JSON.parse(JSON.stringify(r1.machine));
  m2.hits[0].at = false;
  m2.hits = m2.hits.filter((h) => h.id !== 'h3');
  const r2 = syncAtRecords(m2);
  assert.deepEqual(r2.removed.map((a) => a.hitId).sort(), ['h1', 'h3']);
  assert.deepEqual(r2.machine.ats.map((a) => a.id), ['a1']);
});

test('sanitizeSettings：既定値の補完', () => {
  assert.deepEqual(sanitizeSettings(undefined), defaultSettings());
  assert.deepEqual(sanitizeSettings({}), defaultSettings());
  const w = [];
  sanitizeSettings('bad', w);
  assert.equal(w.length, 1);
});
