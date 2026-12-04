// 画面のテスト用の架空のデータ（実在の台・実戦の数字ではない）
import { createInitialData, createMachine, syncAtRecords } from '../../js/storage.js';

const NOW = new Date(2026, 11, 5, 10, 0, 0);

/** 記録の入った台を2つ持つデータ */
export function sampleData() {
  const d = createInitialData(NOW);
  let m = d.machines[0];
  m.label = '架空の台A';
  m.obs = { totalG: 2400, normalG: 1800, normalGLog: [420, 610, 380], cherry: 45, bonusAdjust: 0, atAdjust: 0 };
  m.periods = [
    { id: 'p1', morning: true, mode: { m: 'notIroha', conf: 'mid' }, suika: 12, suikaCz: 3 },
    { id: 'p2', morning: false, mode: { m: 'sana', conf: 'high' }, suika: 4, suikaCz: 2 },
  ];
  m.hits = [
    { id: 'h1', kind: 'big', pt: 200, at: true, periodId: 'p1', createdAt: '2026-12-05T10:20:00', detail: { endScreen: 'big-iroha-yachiyo-tsuruno' } },
    { id: 'h2', kind: 'epi', pt: 400, at: false, periodId: 'p2', createdAt: '2026-12-05T11:05:00', detail: { chara: 'felicia', kuroeChallenge: false } },
    { id: 'h3', kind: 'mitama', pt: 100, at: null, periodId: 'p2', createdAt: '2026-12-05T11:40:00', detail: { hatten: 'lv3' } },
  ];
  m.ats = [];
  m = syncAtRecords(m).machine;
  m.ats.push({ id: 'a9', trigger: 'cz', hitId: null, endScreen: null, plate: null, stories: [], cards: [], charaIntro: [] });
  d.machines[0] = m;
  const b = createMachine('架空の台B', 'm2', NOW);
  b.obs.totalG = 800;
  b.obs.cherry = 13;
  d.machines.push(b);
  return d;
}
