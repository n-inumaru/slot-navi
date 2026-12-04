// ナビレコ　保存・初期データ・sanitize・バックアップ（設計書の第8章）
// 保存キー（slotnavi:）とバックアップの app（"slotnavi"）は、アプリ名を変えても変えない（2026-12-05）
//
// - 保存キーは必ず slotnavi: から始める（n-inumaru.github.io は完済ナビ・スタディナビと保存領域を共有する）。
//   他のアプリのキーには触れない（読みもしない）。
// - localStorage に触るのは loadData／saveData に渡す「store」（getItem/setItem/removeItem を持つもの）だけ。
//   ブラウザでは browserStore()、node のテストでは memoryStore() を使う。
// - sanitize は例外を投げない。壊れた値は既定値に直し、直したことを warnings に残す。

import {
  SPEC_VERSION, CALC_DEFAULTS, AT_DIRECT_DENOM, AT_RETURN_PCT, INTRO_DEFAULT_PCT, PT_EARLY, PT_VALUES, EPISODE_CHARAS,
} from './spec.js';
import { BIG_END_IDS, AT_END_IDS, PLATE_IDS, CARD_IDS, CHARA_INTRO_IDS, isValidStoryPrefix } from './events.js';

export const APP_ID = 'slotnavi';
export const KEY_PREFIX = 'slotnavi:';
export const STORAGE_KEY = 'slotnavi:v1';
/** 読めなかった保存データの退避先（上書きで失わないため） */
export const CORRUPT_KEY = 'slotnavi:v1:corrupt';
/**
 * データの形の版。
 * 1＝フェーズ1・2（区間＝AT終了〜次のAT当選。当たりに当選契機なし）
 * 2＝フェーズ3（2026-12-05。区間＝ボーナス間（当たりを記録すると次の区間が始まる）、当たりに当選契機 via、区間に afterAt）
 * 読み込みは 1 も読める（sanitize で 2 の形に直す）。保存・書き出しは常に 2。
 */
export const FORMAT = 2;
export const READABLE_FORMATS = Object.freeze([1, 2]);

// ---- 選択肢（データの値）----------------------------------------------------
export const HIT_KINDS = Object.freeze(['big', 'mitama', 'epi', 'atDirect']);
export const BONUS_KINDS = Object.freeze(['big', 'mitama', 'epi']);
/** AT確定のボーナス（エピボ。2026-12-05 ユーザー確認）。記録した時点で AT当選あり（at＝true）にする */
export const AT_CERTAIN_KINDS = Object.freeze(['epi']);
/**
 * AT の契機。CZ経由の AT は存在しない（CZ で当たるのはボーナス。2026-12-05 ユーザー指摘）ので、
 * 前の版の 'cz' の記録は読み込むときに外す（sanitize）。
 */
export const AT_TRIGGERS = Object.freeze(['bonus', 'direct', 'return']);
/** 当たりの当選契機：規定pt到達／CZ（マギアチャレンジ）／強チェリー／チャンス目（2026-12-05 追加） */
export const VIA_IDS = Object.freeze(['pt', 'cz', 'strongCherry', 'chance']);
/** 規定ptに届く前に当たった契機（pt はそのときのpt台） */
export const EARLY_VIA = Object.freeze(['cz', 'strongCherry', 'chance']);
export const MODE_IDS = Object.freeze(['iroha', 'notIroha', 'yachiyo', 'tsuruno', 'sana', 'felicia', 'kuroe', 'unknown']);
export const CONF_IDS = Object.freeze(['high', 'mid', 'low']);
export const MITAMA_HATTEN = Object.freeze(['lv2', 'lv3', 'chousei', 'none', 'other']);
export const EPI_CHARAS = Object.freeze([...EPISODE_CHARAS, 'iroha', 'ui']);

const LIMIT = { games: 1_000_000, count: 100_000, adjust: 10_000, log: 1000, items: 2000, machines: 100, label: 40 };

// ---- 初期データ -------------------------------------------------------------

/** 設定の既定値（設計書の第8章。ここに足したものは第15章に記録） */
export function defaultSettings() {
  return {
    prior: [1, 1, 1, 1, 1, 1],
    weights: { ...CALC_DEFAULTS.weights },
    epsilon: CALC_DEFAULTS.epsilon,
    hintWeights: { ...CALC_DEFAULTS.hintWeights },
    hintPlainLevel: CALC_DEFAULTS.hintPlainLevel,
    empirical: { ...CALC_DEFAULTS.empirical },
    modeConf: { ...CALC_DEFAULTS.modeConf },
    excludeSanaSuika: true,
    cherryDenominator: 'total',
    cherryZeroIsData: false,
    atDirectRate: [...AT_DIRECT_DENOM],
    atDirectMorning: false,
    atDirectColumn: 'hint',
    /** 引き戻し率（%。設定1〜6）。2026-12-05 追加（推測値） */
    atReturnPct: [...AT_RETURN_PCT],
    /** STORYキャラ紹介のデフォルト（①〜④）の割合（%。設定1〜6）。2026-12-05 追加（本人の体感） */
    introDefaultPct: [...INTRO_DEFAULT_PCT],
    ptEarly: { ...PT_EARLY },
    exchangeYen: 20,
    lendYen: 20,
    gPerHour: 800,
    judge: { ...CALC_DEFAULTS.judge },
    advice: { ...CALC_DEFAULTS.advice },
  };
}

/**
 * 区間を1つ作る。区間＝ボーナス間（当たりを1つ記録すると、次の区間が始まる。2026-12-05 ユーザー指示）。
 * morning：区間1だけが意味を持つ（「朝一から打っている」）。区間2以降は periodSegments で決まる（sanitize が書き直す）。
 * afterAt：この区間の前で AT が終わった、という印（前の版＝format 1 の区間は AT終了ごとに区切っていたので、読み込み時に付ける）
 */
export function createPeriod(id = 'p1', morning = false, afterAt = false) {
  return { id, morning: !!morning, mode: { m: 'unknown', conf: 'low' }, suika: 0, suikaCz: 0, afterAt: !!afterAt };
}

/** 台を1つ作る（区間1は朝一オン） */
export function createMachine(label = '台1', id = 'm1', now = new Date()) {
  return {
    id,
    label,
    createdAt: isoLocal(now),
    obs: { totalG: 0, normalG: null, normalGLog: [], cherry: 0, bonusAdjust: 0, atAdjust: 0 },
    periods: [createPeriod('p1', true)],
    hits: [],
    ats: [],
  };
}

/**
 * 当たりの記録を1件作る（detail は種類ごと）。
 * via＝当選契機（VIA_IDS）。pt＝via が 'pt' なら当選pt台（規定pt）、CZ・レア役なら当選したときのpt台
 */
export function createHit({ id, kind, pt = null, via = 'pt', at = false, periodId = null, detail = {}, createdAt = null } = {}) {
  return {
    id, kind, pt, via: VIA_IDS.includes(via) ? via : null, at: AT_CERTAIN_KINDS.includes(kind) ? true : at, periodId, createdAt,
    detail: sanitizeDetail(kind, detail, [], ''),
  };
}

/** 当たりが AT当選か（AT直撃、または AT当選ありのボーナス） */
export function isAtWin(hit) {
  return !!hit && (hit.kind === 'atDirect' || (BONUS_KINDS.includes(hit.kind) && hit.at === true));
}

/**
 * 区間の並びを「AT間」（AT当選から次の AT当選まで）に分け、朝一かどうかを決める（純粋関数。2026-12-05）。
 * - 区間 i（2つ目以降）は、前の区間で AT に当たっていたら（その区間の当たりが isAtWin）、または afterAt なら、新しい AT間
 * - 朝一＝区間1の morning（朝一から打っている）がオンで、最初の AT間（その日の最初の AT当選まで）
 * @returns {{id:string, index:number, segment:number, morning:boolean, atWin:boolean}[]} periods と同じ順
 */
export function periodSegments(machine) {
  const periods = Array.isArray(machine?.periods) ? machine.periods : [];
  const hits = Array.isArray(machine?.hits) ? machine.hits : [];
  const atWin = new Set(hits.filter(isAtWin).map((h) => h.periodId).filter((x) => x != null));
  const start = periods[0]?.morning === true;
  let seg = 0;
  return periods.map((p, i) => {
    if (i > 0 && (atWin.has(periods[i - 1]?.id) || p?.afterAt === true)) seg += 1;
    return { id: p?.id, index: i, segment: seg, morning: start && seg === 0, atWin: atWin.has(p?.id) };
  });
}

const CONF_RANK = { high: 3, mid: 2, low: 1 };

/**
 * 当たりを1件消す（純粋関数）。消した当たりで区切られていた区間と次の区間を、1つにまとめる
 * （区間＝ボーナス間なので、当たりがなくなれば同じ区間。その区間にほかの当たりがあるとき・次の区間が afterAt のときはまとめない）。
 * まとめ方：スイカ・CZ は足す。推定モードは、片方が不明ならもう片方、両方あれば自信度の高いほう（同じなら前の区間）。
 * @returns {{machine: object, merged: boolean}}
 */
export function removeHit(machine, hitId) {
  const m = JSON.parse(JSON.stringify(machine));
  const hit = m.hits.find((h) => h.id === hitId);
  m.hits = m.hits.filter((h) => h.id !== hitId);
  if (!hit || hit.periodId == null) return { machine: m, merged: false };
  const i = m.periods.findIndex((p) => p.id === hit.periodId);
  const p = m.periods[i];
  const q = m.periods[i + 1];
  if (i < 0 || !q || q.afterAt === true || m.hits.some((h) => h.periodId === p.id)) return { machine: m, merged: false };
  p.suika += q.suika;
  p.suikaCz += q.suikaCz;
  if (p.mode.m === 'unknown' || (q.mode.m !== 'unknown' && (CONF_RANK[q.mode.conf] ?? 0) > (CONF_RANK[p.mode.conf] ?? 0))) p.mode = { ...q.mode };
  for (const h of m.hits) if (h.periodId === q.id) h.periodId = p.id;
  m.periods.splice(i + 1, 1);
  return { machine: m, merged: true };
}

/** AT の記録を1件作る */
export function createAt({ id, trigger = 'return', hitId = null } = {}) {
  return { id, trigger, hitId, endScreen: null, plate: null, stories: [], cards: [], charaIntro: [] };
}

export function createInitialData(now = new Date()) {
  return {
    format: FORMAT,
    specVersion: SPEC_VERSION,
    settings: defaultSettings(),
    currentId: 'm1',
    machines: [createMachine('台1', 'm1', now)],
  };
}

/** 接頭辞＋連番で、items の中で使われていない id（例：h1, h2 …） */
export function nextId(prefix, items = []) {
  let max = 0;
  for (const it of items) {
    const m = typeof it?.id === 'string' && it.id.startsWith(prefix) ? Number(it.id.slice(prefix.length)) : NaN;
    if (Number.isInteger(m) && m > max) max = m;
  }
  return `${prefix}${max + 1}`;
}

/** 台を複製する（新しい id・ラベル。記録ごとコピー） */
export function duplicateMachine(machine, newId, label, now = new Date()) {
  const copy = JSON.parse(JSON.stringify(machine));
  copy.id = newId;
  copy.label = label ?? `${machine.label}（コピー）`;
  copy.createdAt = isoLocal(now);
  return copy;
}

/** AT の記録に、示唆などの詳細が入っているか（消す前の確認用） */
export function atHasDetail(at) {
  return !!(at && (at.endScreen || at.plate || at.stories?.length || at.cards?.length || at.charaIntro?.length));
}

/**
 * 当たりの記録と AT の記録をそろえる（純粋関数。新しい machine を返す）。
 * - AT直撃 → 契機 direct の AT 記録を作る。ボーナスで AT当選あり → 契機 bonus の AT 記録を作る
 * - 元の当たりが消えた／AT当選なしに変わった AT 記録は消す（消す前の確認は画面で atHasDetail を見て行う）
 * @returns {{machine: object, created: object[], removed: object[]}}
 */
export function syncAtRecords(machine) {
  const m = JSON.parse(JSON.stringify(machine));
  const want = new Map(); // hitId → trigger
  for (const h of m.hits) {
    if (h.kind === 'atDirect') want.set(h.id, 'direct');
    else if (BONUS_KINDS.includes(h.kind) && h.at === true) want.set(h.id, 'bonus');
  }
  const removed = [];
  const kept = [];
  for (const a of m.ats) {
    if (a.hitId == null) { kept.push(a); continue; }
    if (!want.has(a.hitId)) { removed.push(a); continue; }
    a.trigger = want.get(a.hitId);
    kept.push(a);
  }
  const created = [];
  for (const [hitId, trigger] of want) {
    if (!kept.some((a) => a.hitId === hitId)) {
      const a = createAt({ id: nextId('a', [...kept, ...removed]), trigger, hitId });
      kept.push(a);
      created.push(a);
    }
  }
  m.ats = kept;
  return { machine: m, created, removed };
}

// ---- sanitize ---------------------------------------------------------------

/**
 * 設定を検証して直す（例外を投げない）。
 * @param {unknown} raw
 * @param {string[]} [warnings] 直したことを足す
 */
export function sanitizeSettings(raw, warnings = []) {
  const d = defaultSettings();
  const s = isObj(raw) ? raw : {};
  if (raw !== undefined && !isObj(raw)) warnings.push('settings を既定値に戻しました');
  const w = (msg) => warnings.push(`settings.${msg}`);
  const out = {};

  // 事前確率：0以上の6つの数。合計が0なら均等
  const prior = Array.isArray(s.prior) && s.prior.length === 6 ? s.prior.map((x) => toNum(x)) : null;
  if (prior && prior.every((x) => Number.isFinite(x) && x >= 0) && prior.some((x) => x > 0)) out.prior = prior;
  else { out.prior = d.prior; if (s.prior !== undefined) w('prior を均等に戻しました'); }

  const wsrc = isObj(s.weights) ? { ...s.weights } : {};
  if (wsrc.mitama === undefined && wsrc.midama !== undefined) wsrc.mitama = wsrc.midama; // 設計書の綴り
  // 2026-12-05 フェーズ4：「AT初当たり」（weights.at）を「ボーナス→AT当選」（weights.atPerBonus）に変えて、重なりの重み0.7をやめた。
  // 前の版の設定（atPerBonus がない）で、ボーナスの重みが前の既定 0.7 のままなら、新しい既定 1 にする（自分で変えた値はそのまま）。
  // 前の版の weights.at と firstHitUse（どちらか一方だけ使う）は、使わなくなったので読まない
  if (isObj(s.weights) && wsrc.atPerBonus === undefined && wsrc.bonus === 0.7) {
    wsrc.bonus = d.weights.bonus;
    w('weights.bonus を新しい既定（1）にしました（ボーナスとATの重なりを直したため）');
  }
  out.weights = {};
  for (const k of Object.keys(d.weights)) out.weights[k] = num(wsrc[k], 0, 5, d.weights[k], `weights.${k}`, w);

  out.epsilon = num(s.epsilon, 1e-6, 1, d.epsilon, 'epsilon', w);
  out.hintWeights = {
    weak: num(s.hintWeights?.weak, 1, 50, d.hintWeights.weak, 'hintWeights.weak', w),
    strong: num(s.hintWeights?.strong, 1, 50, d.hintWeights.strong, 'hintWeights.strong', w),
  };
  out.hintPlainLevel = oneOf(s.hintPlainLevel, ['weak', 'strong'], d.hintPlainLevel, 'hintPlainLevel', w);
  out.empirical = {
    w: num(s.empirical?.w, 0, 5, d.empirical.w, 'empirical.w', w),
    alpha: num(s.empirical?.alpha, 0.01, 10, d.empirical.alpha, 'empirical.alpha', w),
  };
  out.modeConf = {};
  for (const k of CONF_IDS) out.modeConf[k] = num(s.modeConf?.[k], 0, 1, d.modeConf[k], `modeConf.${k}`, w);
  out.excludeSanaSuika = bool(s.excludeSanaSuika, d.excludeSanaSuika, 'excludeSanaSuika', w);
  out.cherryDenominator = oneOf(s.cherryDenominator, ['total', 'normal'], d.cherryDenominator, 'cherryDenominator', w);
  out.cherryZeroIsData = bool(s.cherryZeroIsData, d.cherryZeroIsData, 'cherryZeroIsData', w);

  const rate = Array.isArray(s.atDirectRate) && s.atDirectRate.length === 6 ? s.atDirectRate.map(toNum) : null;
  if (rate && rate.every((x) => Number.isFinite(x) && x >= 2 && x <= 1e7)) out.atDirectRate = rate;
  else { out.atDirectRate = d.atDirectRate; if (s.atDirectRate !== undefined) w('atDirectRate を既定に戻しました'); }
  out.atDirectMorning = bool(s.atDirectMorning, d.atDirectMorning, 'atDirectMorning', w);
  out.atDirectColumn = oneOf(s.atDirectColumn, ['hint', 'number'], d.atDirectColumn, 'atDirectColumn', w);
  // 引き戻し率・キャラ紹介のデフォルトの割合（0.4.1 で追加。古いデータにはないので既定値で補う＝format はそのまま）
  out.atReturnPct = sixPct(s.atReturnPct, 0.1, 99.9, d.atReturnPct, 'atReturnPct', w);
  out.introDefaultPct = sixPct(s.introDefaultPct, 1, 100, d.introDefaultPct, 'introDefaultPct', w);
  out.ptEarly = {
    low: num(s.ptEarly?.low, 0.001, 0.999, d.ptEarly.low, 'ptEarly.low', w),
    high: num(s.ptEarly?.high, 0.001, 0.999, d.ptEarly.high, 'ptEarly.high', w),
    w: num(s.ptEarly?.w, 0, 5, d.ptEarly.w, 'ptEarly.w', w),
  };
  out.exchangeYen = num(s.exchangeYen, 0.01, 1000, d.exchangeYen, 'exchangeYen', w);
  out.lendYen = num(s.lendYen, 0.01, 1000, d.lendYen, 'lendYen', w);
  out.gPerHour = num(s.gPerHour, 1, 5000, d.gPerHour, 'gPerHour', w);
  // 判定ラベルのしきい値（フェーズ2で追加。古いデータにはないので既定値で補う＝format はそのまま）
  out.judge = {
    infoRatio: num(s.judge?.infoRatio, 1, 1000, d.judge.infoRatio, 'judge.infoRatio', w),
    high: num(s.judge?.high, 0.5, 0.99, d.judge.high, 'judge.high', w),
    low: num(s.judge?.low, 0.01, 0.5, d.judge.low, 'judge.low', w),
  };
  // 続行／ヤメの目安（フェーズ4で追加。期待機械割の%）。ヤメのラインは続行のライン以下
  const keep = num(s.advice?.keep, 80, 150, d.advice.keep, 'advice.keep', w);
  let stop = num(s.advice?.stop, 80, 150, d.advice.stop, 'advice.stop', w);
  if (stop > keep) { stop = keep; w('advice.stop を続行のライン以下にしました'); }
  out.advice = { keep, stop };
  return out;
}

/**
 * 台を検証して直す（例外を投げない）。
 * @param {number} [fromFormat] 元のデータの format。1 なら 2 の形に直す（区間2以降に afterAt、当たりに via）
 * @returns {object|null} 台として扱えないもの（オブジェクトでない）は null
 */
export function sanitizeMachine(raw, index = 0, warnings = [], now = new Date(), fromFormat = FORMAT) {
  if (!isObj(raw)) { warnings.push(`machines[${index}] を読めないので外しました`); return null; }
  const p = `machines[${index}]`;
  const w = (msg) => warnings.push(`${p}.${msg}`);
  const m = {};
  m.id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 40) : '';
  m.label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, LIMIT.label) : `台${index + 1}`;
  m.createdAt = typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : isoLocal(now);

  const o = isObj(raw.obs) ? raw.obs : {};
  if (!isObj(raw.obs)) w('obs を空にしました');
  m.obs = {
    totalG: int(o.totalG, 0, LIMIT.games, 0, 'obs.totalG', w),
    normalG: o.normalG === null || o.normalG === undefined || o.normalG === '' ? null : int(o.normalG, 0, LIMIT.games, null, 'obs.normalG', w),
    normalGLog: Array.isArray(o.normalGLog)
      ? o.normalGLog.slice(0, LIMIT.log).map(toNum).filter((x) => Number.isFinite(x) && x >= 0).map((x) => Math.min(LIMIT.games, Math.floor(x)))
      : [],
    cherry: int(o.cherry, 0, LIMIT.count, 0, 'obs.cherry', w),
    bonusAdjust: int(o.bonusAdjust, 0, LIMIT.adjust, 0, 'obs.bonusAdjust', w),
    atAdjust: int(o.atAdjust, 0, LIMIT.adjust, 0, 'obs.atAdjust', w),
  };

  // 区間
  const periods = [];
  const pIds = new Set();
  for (const [i, rp] of (Array.isArray(raw.periods) ? raw.periods : []).slice(0, LIMIT.items).entries()) {
    if (!isObj(rp)) { w(`periods[${i}] を外しました`); continue; }
    const per = {
      id: uniqueId(rp.id, 'p', pIds, periods),
      morning: rp.morning === true,
      mode: {
        m: MODE_IDS.includes(rp.mode?.m) ? rp.mode.m : 'unknown',
        conf: CONF_IDS.includes(rp.mode?.conf) ? rp.mode.conf : 'low',
      },
      suika: int(rp.suika, 0, LIMIT.count, 0, `periods[${i}].suika`, w),
      suikaCz: int(rp.suikaCz, 0, LIMIT.count, 0, `periods[${i}].suikaCz`, w),
      // format 1 の区間は「AT終了〜次のAT当選」だったので、2つ目以降は AT が終わったあとの区間
      afterAt: fromFormat === 1 ? periods.length > 0 : rp.afterAt === true,
    };
    pIds.add(per.id);
    periods.push(per);
  }
  if (periods.length === 0) { periods.push(createPeriod('p1', true)); pIds.add('p1'); }
  m.periods = periods;

  // 当たり
  const hits = [];
  const hIds = new Set();
  let atFixed = false;
  for (const [i, rh] of (Array.isArray(raw.hits) ? raw.hits : []).slice(0, LIMIT.items).entries()) {
    if (!isObj(rh) || !HIT_KINDS.includes(rh.kind)) { w(`hits[${i}] を外しました（種類が不明）`); continue; }
    const pt = rh.pt === null || rh.pt === undefined ? null : toNum(rh.pt);
    const cleanPt = PT_VALUES.includes(pt) ? pt : null;
    // 当選契機：なければ（format 1 など）pt台があれば規定pt、なければ不明
    let via = VIA_IDS.includes(rh.via) ? rh.via : null;
    if (rh.via !== undefined && rh.via !== null && via === null) w(`hits[${i}].via を直しました`);
    if (via === null && cleanPt !== null) via = 'pt';
    const hit = {
      id: uniqueId(rh.id, 'h', hIds, hits),
      kind: rh.kind,
      pt: cleanPt,
      via,
      at: rh.at === true ? true : rh.at === false ? false : null,
      periodId: typeof rh.periodId === 'string' && pIds.has(rh.periodId) ? rh.periodId : null,
      createdAt: typeof rh.createdAt === 'string' ? rh.createdAt.slice(0, 40) : null,
      detail: sanitizeDetail(rh.kind, rh.detail, warnings, `${p}.hits[${i}].detail`),
    };
    if (pt !== null && hit.pt === null) w(`hits[${i}].pt を空にしました`);
    // エピボは AT確定（2026-12-05 ユーザー確認）。前の版で「なし」「未入力」にしていたものは「あり」に直す
    if (AT_CERTAIN_KINDS.includes(hit.kind) && hit.at !== true) {
      hit.at = true;
      atFixed = true;
      w(`hits[${i}].at を「あり」にしました（エピボはAT確定）`);
    }
    hIds.add(hit.id);
    hits.push(hit);
  }
  m.hits = hits;

  // AT
  const ats = [];
  const aIds = new Set();
  for (const [i, ra] of (Array.isArray(raw.ats) ? raw.ats : []).slice(0, LIMIT.items).entries()) {
    if (isObj(ra) && ra.trigger === 'cz') { w(`ats[${i}] を外しました（CZ経由の AT はないため）`); continue; }
    if (!isObj(ra) || !AT_TRIGGERS.includes(ra.trigger)) { w(`ats[${i}] を外しました（契機が不明）`); continue; }
    const at = {
      id: uniqueId(ra.id, 'a', aIds, ats),
      trigger: ra.trigger,
      hitId: typeof ra.hitId === 'string' && hIds.has(ra.hitId) ? ra.hitId : null,
      endScreen: AT_END_IDS.includes(ra.endScreen) ? ra.endScreen : null,
      plate: PLATE_IDS.includes(ra.plate) ? ra.plate : null,
      stories: (Array.isArray(ra.stories) ? ra.stories : []).slice(0, 50).map(cleanStory).filter((x) => x.length > 0),
      cards: (Array.isArray(ra.cards) ? ra.cards : []).slice(0, 100).filter((c) => CARD_IDS.includes(c)),
      charaIntro: (Array.isArray(ra.charaIntro) ? ra.charaIntro : []).slice(0, 50).map(toNum).filter((n) => CHARA_INTRO_IDS.includes(n)),
    };
    aIds.add(at.id);
    ats.push(at);
  }
  m.ats = ats;
  // エピボを AT当選ありに直したら、その AT の記録（契機：ボーナス）を作る（ほかの記録は消さない）
  if (atFixed) m.ats.push(...syncAtRecords(m).created);
  // 区間2以降の朝一は、区間1の「朝一から打っている」と AT当選の位置から決まる（その日の最初の AT当選まで）
  const segs = periodSegments(m);
  m.periods.forEach((per, i) => { per.morning = segs[i].morning; });
  return m;
}

/**
 * 保存データ全体を検証して直す。どんな入力でも例外を投げず、使えるデータを返す。
 * @param {unknown} raw JSON.parse の結果
 * @returns {{data: object, warnings: string[]}}
 */
export function sanitize(raw, now = new Date()) {
  const warnings = [];
  if (!isObj(raw)) return { data: createInitialData(now), warnings: ['データを読めないので、初期データにしました'] };
  if (raw.format !== undefined && !READABLE_FORMATS.includes(raw.format)) {
    warnings.push(`format ${String(raw.format)} は読めない形式です（この版は format ${FORMAT}）`);
  }
  // format 1（フェーズ1・2の形）は 2 の形に直す。format がない（手で作ったもの）は今の形として読む
  const fromFormat = raw.format === 1 ? 1 : FORMAT;
  if (raw.specVersion !== undefined && raw.specVersion !== SPEC_VERSION) {
    warnings.push(`数値データの版が変わりました（${String(raw.specVersion)} → ${SPEC_VERSION}）`);
  }
  const settings = sanitizeSettings(raw.settings, warnings);
  const machines = [];
  const used = new Set();
  for (const [i, rm] of (Array.isArray(raw.machines) ? raw.machines : []).slice(0, LIMIT.machines).entries()) {
    const m = sanitizeMachine(rm, i, warnings, now, fromFormat);
    if (!m) continue;
    if (!m.id || used.has(m.id)) {
      if (m.id) warnings.push(`machines[${i}].id が重なっていたので付け直しました`);
      m.id = nextId('m', [...used].map((id) => ({ id })));
    }
    while (used.has(m.id)) m.id = `${m.id}x`;
    used.add(m.id);
    machines.push(m);
  }
  if (machines.length === 0) {
    if (raw.machines !== undefined) warnings.push('台がないので、台を1つ作りました');
    machines.push(createMachine('台1', 'm1', now));
  }
  const currentId = machines.some((m) => m.id === raw.currentId) ? raw.currentId : machines[0].id;
  return { data: { format: FORMAT, specVersion: SPEC_VERSION, settings, currentId, machines }, warnings };
}

function sanitizeDetail(kind, raw, warnings, path) {
  const d = isObj(raw) ? raw : {};
  if (kind === 'big') return { endScreen: BIG_END_IDS.includes(d.endScreen) ? d.endScreen : null };
  if (kind === 'mitama') return { hatten: MITAMA_HATTEN.includes(d.hatten) ? d.hatten : null };
  if (kind === 'epi') {
    return { chara: EPI_CHARAS.includes(d.chara) ? d.chara : null, kuroeChallenge: d.kuroeChallenge === true };
  }
  return {};
}

function cleanStory(x) {
  if (!Array.isArray(x)) return [];
  const out = [];
  for (const v of x.slice(0, 5)) {
    const n = toNum(v);
    if (Number.isInteger(n) && n >= 1 && n <= 5 && !out.includes(n)) out.push(n);
  }
  return isValidStoryPrefix(out) ? out : [];
}

// ---- 書き出し・読み込み（バックアップ。書き出しは format 2、読み込みは 1・2）-------------------------------

/** 保存用の JSON 文字列 */
export function serialize(data) {
  return JSON.stringify(data);
}

/**
 * バックアップの書き出し。
 * @returns {{filename: string, text: string}} text は JSON（app・format・exportedAt つき）
 */
export function exportBackup(data, now = new Date()) {
  const { data: clean } = sanitize(data, now);
  const body = { app: APP_ID, format: FORMAT, exportedAt: isoLocal(now), ...clean };
  const stamp = isoLocal(now).replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  return { filename: `slotnavi-backup-${stamp}.json`, text: JSON.stringify(body, null, 2) };
}

/**
 * バックアップの読み込み（文字列 → データ）。例外を投げない。
 * 他のアプリ（スタディナビなど）のバックアップや、新しい format は読み込まない。
 * @returns {{ok: true, data: object, warnings: string[]} | {ok: false, error: string}}
 */
export function importBackup(text, now = new Date()) {
  let raw;
  try {
    raw = JSON.parse(String(text));
  } catch {
    return { ok: false, error: 'JSON として読めません' };
  }
  if (!isObj(raw)) return { ok: false, error: 'バックアップの形ではありません' };
  if (raw.app !== undefined && raw.app !== APP_ID) return { ok: false, error: `ナビレコのバックアップではありません（${String(raw.app)}）` };
  if (!Array.isArray(raw.machines)) return { ok: false, error: '台のデータがありません' };
  if (typeof raw.format === 'number' && raw.format > FORMAT) return { ok: false, error: `新しい版のバックアップです（format ${raw.format}）。アプリを更新してください` };
  if (raw.format !== undefined && !READABLE_FORMATS.includes(raw.format)) return { ok: false, error: `読めない形式です（format ${String(raw.format)}）` };
  const { app, exportedAt, ...rest } = raw;
  const { data, warnings } = sanitize(rest, now);
  return { ok: true, data, warnings };
}

// ---- 保存の読み書き（store を渡す）-------------------------------------------

/** メモリ上の store（テスト用。localStorage と同じ getItem/setItem/removeItem） */
export function memoryStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    dump: () => Object.fromEntries(map),
  };
}

/** ブラウザの localStorage（使えないときは null） */
export function browserStore() {
  try {
    const ls = globalThis.localStorage;
    return ls && typeof ls.getItem === 'function' ? ls : null;
  } catch {
    return null;
  }
}

function assertKey(key) {
  if (typeof key !== 'string' || !key.startsWith(KEY_PREFIX)) throw new Error(`保存キーは ${KEY_PREFIX} から始める：${key}`);
  return key;
}

/**
 * 保存データを読む。壊れていたら元の文字列を CORRUPT_KEY に退避して、初期データを返す。
 * @param {{getItem:Function, setItem:Function}|null} store
 * @returns {{data: object, warnings: string[], status: 'new'|'loaded'|'repaired'|'corrupt'|'unavailable'}}
 */
export function loadData(store = browserStore(), now = new Date()) {
  if (!store) return { data: createInitialData(now), warnings: ['保存領域が使えません（保存されません）'], status: 'unavailable' };
  let text;
  try {
    text = store.getItem(assertKey(STORAGE_KEY));
  } catch {
    return { data: createInitialData(now), warnings: ['保存領域を読めません'], status: 'unavailable' };
  }
  if (text === null || text === undefined) return { data: createInitialData(now), warnings: [], status: 'new' };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = undefined;
  }
  const unreadable = !isObj(raw) || (raw.format !== undefined && !READABLE_FORMATS.includes(raw.format));
  if (unreadable) {
    try { store.setItem(assertKey(CORRUPT_KEY), String(text)); } catch { /* 退避に失敗しても続ける */ }
    return { data: createInitialData(now), warnings: ['保存データを読めないので、初期データにしました（元のデータは退避しました）'], status: 'corrupt' };
  }
  const { data, warnings } = sanitize(raw, now);
  return { data, warnings, status: warnings.length ? 'repaired' : 'loaded' };
}

/**
 * 保存する（sanitize してから書く）。
 * @returns {{ok: true} | {ok: false, error: string}}
 */
export function saveData(data, store = browserStore()) {
  if (!store) return { ok: false, error: '保存領域が使えません' };
  try {
    const { data: clean } = sanitize(data);
    store.setItem(assertKey(STORAGE_KEY), serialize(clean));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `保存できませんでした（${e?.name || 'Error'}）` };
  }
}

// ---- 小道具 ------------------------------------------------------------------

function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function toNum(x) {
  if (typeof x === 'number') return x;
  if (typeof x === 'string' && x.trim() !== '') return Number(x);
  return NaN;
}
/** 設定1〜6の6つの%。どれかが数でない・範囲外なら、全部を既定に戻す（未入力＝undefined は黙って既定） */
function sixPct(v, min, max, def, name, warn) {
  if (v === undefined) return [...def];
  const a = Array.isArray(v) && v.length === 6 ? v.map(toNum) : null;
  if (a && a.every((x) => Number.isFinite(x) && x >= min && x <= max)) return a;
  warn(`${name} を既定に戻しました`);
  return [...def];
}
function num(v, min, max, def, name, warn) {
  if (v === undefined) return def;
  const n = toNum(v);
  if (!Number.isFinite(n)) { warn(`${name} を既定値に戻しました`); return def; }
  if (n < min || n > max) { warn(`${name} を範囲内に直しました`); return Math.min(max, Math.max(min, n)); }
  return n;
}
function int(v, min, max, def, name, warn) {
  if (v === undefined) return def;
  const n = toNum(v);
  if (!Number.isFinite(n)) { warn(`${name} を既定値に戻しました`); return def; }
  const f = Math.floor(n);
  if (f < min || f > max) { warn(`${name} を範囲内に直しました`); return Math.min(max, Math.max(min, f)); }
  return f;
}
function bool(v, def, name, warn) {
  if (v === undefined) return def;
  if (typeof v === 'boolean') return v;
  warn(`${name} を既定値に戻しました`);
  return def;
}
function oneOf(v, list, def, name, warn) {
  if (v === undefined) return def;
  if (list.includes(v)) return v;
  warn(`${name} を既定値に戻しました`);
  return def;
}
function uniqueId(raw, prefix, used, list) {
  const id = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 40) : '';
  if (id && !used.has(id)) return id;
  let n = nextId(prefix, list);
  while (used.has(n)) n = `${n}x`;
  return n;
}
/** 端末の時刻で "YYYY-MM-DDTHH:MM:SS"（タイムゾーンなし。設計書の例と同じ形） */
export function isoLocal(d = new Date()) {
  const t = d instanceof Date && Number.isFinite(d.getTime()) ? d : new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}:${z(t.getSeconds())}`;
}
