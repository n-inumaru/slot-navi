// storage.js：初期データ・sanitize・バックアップ・保存（設計書の第8章、第10章-4）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, CORRUPT_KEY, KEY_PREFIX, FORMAT, createInitialData, createMachine, createHit, createAt, defaultSettings,
  sanitize, sanitizeSettings, exportBackup, importBackup, loadData, saveData, memoryStore, nextId, syncAtRecords,
  duplicateMachine, atHasDetail, periodSegments, removeHit, createPeriod, READABLE_FORMATS,
} from '../js/storage.js';
import { computeResult, countFirstHits } from '../js/engine.js';
import { SPEC_VERSION } from '../js/spec.js';

const NOW = new Date(2026, 11, 5, 10, 30, 0);

/** 記録の入った台（テスト用） */
function sampleData() {
  const d = createInitialData(NOW);
  const m = d.machines[0];
  m.label = '123番';
  m.obs = { totalG: 2500, normalG: 1900, normalGLog: [320, 410], cherry: 47, bonusAdjust: 1, atAdjust: 0 };
  m.periods = [
    { id: 'p1', morning: true, mode: { m: 'sana', conf: 'mid' }, suika: 8, suikaCz: 4, afterAt: false },
    { id: 'p2', morning: false, mode: { m: 'yachiyo', conf: 'high' }, suika: 22, suikaCz: 6, afterAt: false },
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
  assert.equal(d.format, 2);
  assert.equal(d.specVersion, SPEC_VERSION);
  assert.equal(d.currentId, 'm1');
  assert.equal(d.machines.length, 1);
  const m = d.machines[0];
  assert.deepEqual(m.obs, { totalG: 0, normalG: null, normalGLog: [], cherry: 0, bonusAdjust: 0, atAdjust: 0 });
  assert.deepEqual(m.periods, [{ id: 'p1', morning: true, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0, afterAt: false }]);
  assert.equal(m.createdAt, '2026-12-05T10:30:00');
  const s = d.settings;
  assert.deepEqual(s.prior, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(s.weights, { bonus: 1, atPerBonus: 1, cherry: 1, czSuika: 1, episode: 1, mitama: 1, mode: 1, atDirect: 1, atReturn: 0.5 });
  assert.deepEqual(s.atReturnPct, [6, 6, 9, 9, 13.5, 13.5], '引き戻し率（推測値の真ん中。0.4.1）');
  assert.deepEqual(s.introDefaultPct, [90, 90, 90, 80, 80, 80], 'キャラ紹介のデフォルトの割合（体感。0.4.1）');
  assert.deepEqual(s.advice, { keep: 102, stop: 100 });
  assert.equal(s.firstHitUse, undefined, '「どちらか一方だけ使う」はなくした（重なりを直したため）');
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

test('バックアップの書き出し → 読み込みで一致（format 2）', () => {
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
  for (const t of ['', 'null', '[]', '"x"', '42', '{"format":3,"machines":[]}', '{"format":0,"machines":[]}']) {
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
    { machines: [{ obs: null, periods: [null, { suika: -5, suikaCz: 'abc' }], hits: [{ kind: 'nope' }, null, { kind: 'big', detail: 'x', pt: 123 }], ats: [{ trigger: 'x' }, { trigger: 'cz' }, { trigger: 'return', stories: 'x', cards: [1, 'bad'], charaIntro: ['9', 10] }] }] }];
  for (const raw of junk) {
    const { data } = sanitize(raw, NOW);
    assert.equal(data.format, 2);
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
  const r2 = importBackup(JSON.stringify({ app: 'slotnavi', format: 3, machines: [] }));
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
  m.ats = [createAt({ id: 'a1', trigger: 'return' })];
  const r1 = syncAtRecords(m);
  assert.equal(r1.created.length, 2);
  assert.deepEqual(r1.machine.ats.map((a) => [a.trigger, a.hitId]), [['return', null], ['bonus', 'h1'], ['direct', 'h3']]);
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

// ---- フェーズ3（2026-12-05）：format 2・区間＝ボーナス間・当選契機 ---------------------------

/** 前の版（format 1）の保存データ（架空）。区間は「AT終了〜次のAT当選」、当たりに via がない、CZ経由の AT がある */
function format1Data() {
  return {
    format: 1,
    specVersion: SPEC_VERSION,
    settings: defaultSettings(),
    currentId: 'm1',
    machines: [{
      id: 'm1', label: '架空の旧台', createdAt: '2026-12-05T10:00:00',
      obs: { totalG: 1500, normalG: 1200, normalGLog: [], cherry: 25, bonusAdjust: 0, atAdjust: 0 },
      periods: [
        { id: 'p1', morning: true, mode: { m: 'sana', conf: 'high' }, suika: 5, suikaCz: 1 },
        { id: 'p2', morning: false, mode: { m: 'yachiyo', conf: 'mid' }, suika: 7, suikaCz: 2 },
      ],
      hits: [
        { id: 'h1', kind: 'big', pt: 300, at: false, periodId: 'p1', createdAt: '2026-12-05T10:30:00', detail: { endScreen: 'big-default' } },
        { id: 'h2', kind: 'mitama', pt: null, at: null, periodId: 'p2', createdAt: '2026-12-05T11:30:00', detail: { hatten: 'lv2' } },
      ],
      ats: [{ id: 'a1', trigger: 'cz', hitId: null, endScreen: 'at-magius', plate: null, stories: [[5, 4]], cards: [], charaIntro: [] }],
    }],
  };
}

test('format 1（前の版）を読み込める：区間2以降に afterAt、当たりに via。CZ経由の AT は外す（CZ経由の AT はない）', () => {
  const store = memoryStore({ [STORAGE_KEY]: JSON.stringify(format1Data()) });
  const r = loadData(store, NOW);
  assert.equal(r.status, 'repaired');
  assert.deepEqual(r.warnings, ['machines[0].ats[0] を外しました（CZ経由の AT はないため）']);
  assert.equal(r.data.format, 2);
  const m = r.data.machines[0];
  assert.deepEqual(m.periods.map((p) => [p.id, p.afterAt, p.morning]), [['p1', false, true], ['p2', true, false]]);
  assert.deepEqual(m.hits.map((h) => [h.id, h.via]), [['h1', 'pt'], ['h2', null]], 'pt台があれば規定pt、なければ不明');
  assert.deepEqual(m.ats, []);
  // 計算：区間1・2は別の AT間（旧い区間は AT終了ごと）なので、さな・やちよは両方数える。CZ経由の AT は AT初当たりに入らない
  const res = computeResult(m, r.data.settings);
  assert.equal(res.items.find((it) => it.id === 'mode').count, 2);
  assert.equal(countFirstHits(m).at, 0);
  // 書き出し・読み込みは format 2 で、もう直すところがない
  const again = importBackup(exportBackup(r.data, NOW).text, NOW);
  assert.equal(again.ok, true);
  assert.deepEqual(again.data, r.data);
  assert.deepEqual(again.warnings, []);
  assert.deepEqual(READABLE_FORMATS, [1, 2]);
  // format 1 のバックアップも読める
  assert.equal(importBackup(JSON.stringify({ app: 'slotnavi', ...format1Data() }), NOW).ok, true);
});

test('periodSegments：AT当選（AT直撃・AT当選ありのボーナス）の次の区間から新しい AT間。朝一は最初の AT間だけ', () => {
  const m = createMachine('t', 'm1', NOW);
  m.periods = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => createPeriod(id, false));
  m.periods[0].morning = true;
  m.hits = [
    createHit({ id: 'h1', kind: 'big', pt: 200, at: false, periodId: 'p1' }),
    createHit({ id: 'h2', kind: 'epi', pt: 400, at: true, periodId: 'p2' }),
    createHit({ id: 'h3', kind: 'mitama', pt: 100, at: null, periodId: 'p3' }),
    createHit({ id: 'h4', kind: 'atDirect', pt: null, periodId: 'p4' }),
  ];
  assert.deepEqual(periodSegments(m).map((p) => [p.segment, p.morning, p.atWin]), [
    [0, true, false], [0, true, true], [1, false, false], [1, false, true], [2, false, false],
  ]);
  // sanitize が区間2以降の morning を書き直す（区間1の「朝一から打っている」がオフなら全部オフ）
  m.periods[3].morning = true;
  assert.deepEqual(sanitize({ machines: [m] }, NOW).data.machines[0].periods.map((p) => p.morning), [true, true, false, false, false]);
  m.periods[0].morning = false;
  assert.deepEqual(sanitize({ machines: [m] }, NOW).data.machines[0].periods.map((p) => p.morning), [false, false, false, false, false]);
  // あとから AT当選を「あり」にすると、次の区間から朝一でなくなる
  m.periods[0].morning = true;
  m.hits[0].at = true;
  assert.deepEqual(periodSegments(m).map((p) => p.morning), [true, false, false, false, false]);
  assert.deepEqual(periodSegments({}), []);
});

test('removeHit：当たりを消すと、その当たりで区切られていた区間と次の区間を1つにまとめる', () => {
  const m = createMachine('t', 'm1', NOW);
  m.periods = [
    { ...createPeriod('p1', true), mode: { m: 'iroha', conf: 'low' }, suika: 3, suikaCz: 1 },
    { ...createPeriod('p2'), mode: { m: 'sana', conf: 'high' }, suika: 4, suikaCz: 0 },
    createPeriod('p3'),
  ];
  m.hits = [createHit({ id: 'h1', kind: 'big', periodId: 'p1' }), createHit({ id: 'h2', kind: 'big', periodId: 'p2' })];
  const r = removeHit(m, 'h1');
  assert.equal(r.merged, true);
  assert.deepEqual(r.machine.periods.map((p) => [p.id, p.suika, p.suikaCz, p.mode.m]), [['p1', 7, 1, 'sana'], ['p3', 0, 0, 'unknown']]);
  assert.deepEqual(r.machine.hits.map((h) => [h.id, h.periodId]), [['h2', 'p1']]);
  assert.equal(m.hits.length, 2, '元の台は変わらない');
  // 次の区間が afterAt（前の版の AT 区切り）ならまとめない
  const m2 = JSON.parse(JSON.stringify(m));
  m2.periods[1].afterAt = true;
  assert.equal(removeHit(m2, 'h1').merged, false);
  assert.equal(removeHit(m2, 'h1').machine.hits.length, 1);
  // 最後の区間の当たり・ない id
  assert.equal(removeHit(m, 'h99').merged, false);
});

test('当選契機 via：CZ・強チェリー・チャンス目を保存できる。不正な値は直す', () => {
  const d = createInitialData(NOW);
  d.machines[0].hits = [
    createHit({ id: 'h1', kind: 'big', pt: 400, via: 'strongCherry', periodId: 'p1' }),
    createHit({ id: 'h2', kind: 'epi', pt: 300, via: 'cz', periodId: 'p1' }),
    createHit({ id: 'h3', kind: 'mitama', pt: 100, via: 'chance', periodId: 'p1' }),
    { ...createHit({ id: 'h4', kind: 'big', pt: 200, periodId: 'p1' }), via: 'nope' },
  ];
  const { data, warnings } = sanitize(d, NOW);
  assert.deepEqual(data.machines[0].hits.map((h) => h.via), ['strongCherry', 'cz', 'chance', 'pt']);
  assert.ok(warnings.some((w) => w.includes('hits[3].via')));
  assert.equal(createHit({ id: 'x', kind: 'big' }).via, 'pt', '既定は規定pt');
});

test('AT記録の自動作成：ボーナスで AT当選あり → 契機＝ボーナス。引き戻しは作らず残す', () => {
  const m = createMachine('t', 'm1', NOW);
  m.hits = [createHit({ id: 'h1', kind: 'big', pt: 200, at: null, periodId: 'p1' })];
  m.ats = [createAt({ id: 'a1', trigger: 'return' })];
  assert.equal(syncAtRecords(m).created.length, 0, 'AT当選が未入力なら作らない');
  m.hits[0].at = true;
  const r = syncAtRecords(m);
  assert.deepEqual(r.machine.ats.map((a) => [a.id, a.trigger, a.hitId]), [['a1', 'return', null], ['a2', 'bonus', 'h1']]);
  assert.equal(countFirstHits(r.machine).atRecorded, 1, '引き戻しは AT初当たりに数えない');
});

test('エピボは AT確定（2026-12-05 ユーザー確認）：記録した時点で AT当選あり。前の版の「なし」「未入力」は読み込みで直し、ATの記録も作る', () => {
  assert.equal(createHit({ id: 'h1', kind: 'epi', at: null }).at, true);
  assert.equal(createHit({ id: 'h1', kind: 'epi', at: false }).at, true);
  assert.equal(createHit({ id: 'h1', kind: 'big' }).at, false, 'ほかの種類はそのまま');
  const d = createInitialData(NOW);
  const m = d.machines[0];
  m.hits = [
    { ...createHit({ id: 'h1', kind: 'epi', pt: 300, periodId: 'p1', detail: { chara: 'sana' } }), at: null },
    { ...createHit({ id: 'h2', kind: 'epi', pt: 100, periodId: 'p1', detail: { chara: 'felicia' } }), at: false },
    createHit({ id: 'h3', kind: 'big', pt: 200, at: null, periodId: 'p1' }),
  ];
  m.ats = [createAt({ id: 'a1', trigger: 'return' })];
  const store = memoryStore({ [STORAGE_KEY]: JSON.stringify(d) });
  const r = loadData(store, NOW);
  assert.equal(r.status, 'repaired');
  assert.deepEqual(r.warnings, ['machines[0].hits[0].at を「あり」にしました（エピボはAT確定）', 'machines[0].hits[1].at を「あり」にしました（エピボはAT確定）']);
  const mm = r.data.machines[0];
  assert.deepEqual(mm.hits.map((h) => h.at), [true, true, null], 'BIG の未入力はそのまま');
  assert.deepEqual(mm.ats.map((a) => [a.trigger, a.hitId]), [['return', null], ['bonus', 'h1'], ['bonus', 'h2']], 'ATの記録を作る（引き戻しは残す）');
  // 直したあとは、もう直すところがない
  assert.deepEqual(sanitize(r.data, NOW).warnings, []);
});

test('前の版の設定（重み0.7・AT初当たり）：ボーナスの重みが前の既定 0.7 なら 1 に直す。自分で変えた値はそのまま', () => {
  const old = { ...defaultSettings(), weights: { bonus: 0.7, at: 0.7, cherry: 1, czSuika: 1, episode: 1, mitama: 1, mode: 1, atDirect: 1 }, firstHitUse: 'bonus' };
  delete old.advice;
  const w = [];
  const s = sanitizeSettings(old, w);
  assert.deepEqual(s.weights, defaultSettings().weights);
  assert.deepEqual(w, ['settings.weights.bonus を新しい既定（1）にしました（ボーナスとATの重なりを直したため）']);
  assert.equal(s.firstHitUse, undefined);
  assert.deepEqual(s.advice, { keep: 102, stop: 100 }, '目安のない古い設定は既定値で補う');
  const custom = sanitizeSettings({ ...old, weights: { ...old.weights, bonus: 0.5 } }, []);
  assert.equal(custom.weights.bonus, 0.5);
  // 新しい形（atPerBonus あり）なら 0.7 もそのまま
  assert.equal(sanitizeSettings({ weights: { bonus: 0.7, atPerBonus: 1 } }, []).weights.bonus, 0.7);
  // 続行／ヤメの目安：範囲と、ヤメ ≤ 続行
  const w2 = [];
  assert.deepEqual(sanitizeSettings({ advice: { keep: 101, stop: 103 } }, w2).advice, { keep: 101, stop: 101 });
  assert.ok(w2.some((x) => x.includes('advice.stop')));
  assert.deepEqual(sanitizeSettings({ advice: { keep: 500, stop: 'x' } }, []).advice, { keep: 150, stop: 100 });
});

test('CZ経由の AT（0.3.0 までの記録）は読み込むときに外す。ほかの AT・当選契機の CZ は残す（2026-12-05 ユーザー指摘）', () => {
  const d = sampleData();
  const m = d.machines[0];
  m.hits = [createHit({ id: 'h1', kind: 'big', pt: 300, via: 'cz', at: true, periodId: 'p1' })];
  m.ats = [
    { ...createAt({ id: 'a1', trigger: 'bonus', hitId: 'h1' }), cards: ['card-fukurou'] },
    { ...createAt({ id: 'a2', trigger: 'return' }), trigger: 'cz', stories: [[5, 4]] },
    createAt({ id: 'a3', trigger: 'return' }),
  ];
  const store = memoryStore({ [STORAGE_KEY]: JSON.stringify(d) });
  const r = loadData(store, NOW);
  assert.equal(r.status, 'repaired');
  assert.ok(r.warnings.includes('machines[0].ats[1] を外しました（CZ経由の AT はないため）'));
  const got = r.data.machines[0];
  assert.deepEqual(got.ats.map((a) => [a.id, a.trigger]), [['a1', 'bonus'], ['a3', 'return']]);
  assert.equal(got.hits[0].via, 'cz', 'CZ で当たったボーナス（当選契機）はそのまま');
  assert.equal(createAt({ id: 'x' }).trigger, 'return', '既定は引き戻し');
  // もう一度読んでも直すところはない
  assert.deepEqual(sanitize(r.data, NOW).warnings, []);
});

test('引き戻し率・キャラ紹介のデフォルトの割合（0.4.1）：前の版の設定にはないので既定（注意なし）。壊れていたら既定に戻して注意', () => {
  const old = { ...defaultSettings() };
  delete old.atReturnPct;
  delete old.introDefaultPct;
  const w = [];
  const s = sanitizeSettings(old, w);
  assert.deepEqual(s.atReturnPct, [6, 6, 9, 9, 13.5, 13.5]);
  assert.deepEqual(s.introDefaultPct, [90, 90, 90, 80, 80, 80]);
  assert.equal(s.weights.atReturn, 0.5);
  assert.deepEqual(w, []);
  const w2 = [];
  const bad = sanitizeSettings({ ...defaultSettings(), atReturnPct: [0, 6, 9, 9, 13.5, 13.5], introDefaultPct: [90, 'x', 90, 80, 80, 80] }, w2);
  assert.deepEqual(bad.atReturnPct, [6, 6, 9, 9, 13.5, 13.5]);
  assert.deepEqual(bad.introDefaultPct, [90, 90, 90, 80, 80, 80]);
  assert.deepEqual(w2, ['settings.atReturnPct を既定に戻しました', 'settings.introDefaultPct を既定に戻しました']);
  assert.deepEqual(sanitizeSettings({ atReturnPct: ['5', 5, 8, 8, 12, 12] }, []).atReturnPct, [5, 5, 8, 8, 12, 12]);
});
