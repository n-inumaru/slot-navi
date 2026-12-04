// ナビレコ　示唆演出のマスター（設計書の第3-7章）と、尤度ベクトルの作り方（第5-4章・16-5）
//
// 尤度ベクトルは [設定1, …, 設定6] の「出やすさの倍率」（掛け算する値。合計1でなくてよい）。
// 示唆の書き方（hint）：
//   { atLeast: n }                    設定n以上：n以上は 1、未満は ε
//   { deny: [s, …] }                  否定：該当設定は ε、他は 1
//   { favor: [{ set, level }, …] }    候補：集合内は m、集合外は 1（m は弱・強の仮の重み）
//   上の組み合わせは掛け算（同じ設定に ε が重なっても ε は1回だけ）
// level：'weak'（弱）／'strong'（強）／'plain'（強弱の記載なし。設定 hintPlainLevel で弱か強に読む。既定は強）
// BIG終了画面・AT終了画面の「濃厚」以外は、集計の経験尤度（16-5）を使う。
// STORYキャラ紹介のデフォルト（①〜④）は、設定ごとのデフォルトの割合（本人の体感）を使う（2026-12-05、0.4.1）。

import {
  SETTINGS, CALC_DEFAULTS, NOTE_BIG_END, NOTE_AT_END, INTRO_DEFAULT_PCT,
  BIG_END_GROUPS_OF_SETTING, AT_END_GROUPS_OF_SETTING, empiricalProbs,
} from './spec.js';

/** 候補の示唆で使う設定の集合 */
export const HINT_SETS = Object.freeze({
  s356: Object.freeze({ label: '設定3・5・6', settings: Object.freeze([3, 5, 6]) }),
  s246: Object.freeze({ label: '設定2・4・6', settings: Object.freeze([2, 4, 6]) }),
  odd: Object.freeze({ label: '奇数設定', settings: Object.freeze([1, 3, 5]) }),
  even: Object.freeze({ label: '偶数設定', settings: Object.freeze([2, 4, 6]) }),
  high: Object.freeze({ label: '高設定', settings: Object.freeze([4, 5, 6]) }),
});

export const LEVEL_LABELS = Object.freeze({ weak: '弱', strong: '強', plain: '強弱の記載なし' });

const f = (set, level) => ({ set, level });

// ---- マスター ---------------------------------------------------------------

/** BIG終了画面（8種＋デフォルト）。empirical があるものは経験尤度、hint があるものは規則 */
export const BIG_END_SCREENS = deepFreeze([
  { id: 'big-default', label: 'デフォルト（示唆なし）', meaning: '示唆なし（集計では低設定にやや多い）', empirical: 'default' },
  { id: 'big-iroha-felicia', label: 'いろは＆フェリシア', meaning: '設定3・5・6 示唆', empirical: 'hint356' },
  { id: 'big-iroha-sana', label: 'いろは＆さな', meaning: '設定2・4・6 示唆', empirical: 'hint246' },
  { id: 'big-iroha-yachiyo-tsuruno', label: 'いろは＆やちよ＆鶴乃', meaning: '高設定示唆（弱）', empirical: 'highWeak' },
  { id: 'big-iroha-yachiyo-momoko', label: 'いろは＆やちよ＆ももこチーム', meaning: '高設定示唆（強）', empirical: 'highStrong' },
  { id: 'big-swimsuit', label: '水着みかづき荘', meaning: '設定2以上', hint: { atLeast: 2 } },
  { id: 'big-2nd-season', label: '2nd Season キービジュアル', meaning: '設定4以上', hint: { atLeast: 4 } },
  { id: 'big-1st-season', label: '1st Season キービジュアル', meaning: '設定5以上', hint: { atLeast: 5 } },
  { id: 'big-kyubey-small', label: '小さいキュゥべえ', meaning: '設定6', hint: { atLeast: 6 } },
]);

/** AT終了画面（3種＋デフォルト） */
export const AT_END_SCREENS = deepFreeze([
  { id: 'at-default', label: 'デフォルト（示唆なし）', meaning: '示唆なし（集計では低設定にやや多い）', empirical: 'default' },
  { id: 'at-magius', label: 'マギウスメンバー', meaning: '設定3・5・6 示唆', empirical: 'hint356' },
  { id: 'at-mikazuki', label: 'みかづき荘メンバー', meaning: '設定2・4・6 示唆', empirical: 'hint246' },
  { id: 'at-madoka-iroha', label: 'まどか＆いろは', meaning: '設定6（確度：中。サイトにより画面名が違う）', hint: { atLeast: 6 } },
]);

/** ユニバプレート（確度：中。「管理人予想」と書くサイトあり）。「なし」は示唆なし（計算に入れない） */
export const PLATES = deepFreeze([
  { id: 'bronze', label: '銅', meaning: '設定2以上', hint: { atLeast: 2 } },
  { id: 'silver', label: '銀', meaning: '設定3以上', hint: { atLeast: 3 } },
  { id: 'gold', label: '金', meaning: '設定4以上', hint: { atLeast: 4 } },
  { id: 'fireworks', label: '花火柄', meaning: '設定5以上', hint: { atLeast: 5 } },
  { id: 'rainbow', label: '虹', meaning: '設定6', hint: { atLeast: 6 } },
  { id: 'none', label: 'なし', meaning: '示唆なし', hint: null },
]);

/** エンディング中のカード（12種。1回のエンディングで複数枚出てよい） */
export const CARDS = deepFreeze([
  { id: 'card-zekkou-kaidan', label: '絶交階段のウワサ', meaning: '奇数設定示唆（弱）', hint: { favor: [f('odd', 'weak')] } },
  { id: 'card-fukurou', label: 'フクロウの幸運水のウワサ', meaning: '奇数設定示唆（強）', hint: { favor: [f('odd', 'strong')] } },
  { id: 'card-machibito', label: 'マチビト馬のウワサ', meaning: '偶数設定示唆（弱）', hint: { favor: [f('even', 'weak')] } },
  { id: 'card-hitoribocchi', label: 'ひとりぼっちの最果てのウワサ', meaning: '偶数設定示唆（強）', hint: { favor: [f('even', 'strong')] } },
  { id: 'card-kioku-museum', label: '記憶ミュージアムのウワサ', meaning: '高設定示唆（弱）', hint: { favor: [f('high', 'weak')] } },
  { id: 'card-mannen-zakura', label: '万年桜のウワサ', meaning: '高設定示唆（強）', hint: { favor: [f('high', 'strong')] } },
  { id: 'witch-sekichugyo', label: '石中魚の魔女', meaning: '設定2否定', hint: { deny: [2] } },
  { id: 'witch-tachimimi', label: '立ち耳の魔女', meaning: '設定3否定', hint: { deny: [3] } },
  { id: 'witch-furiko', label: '振子の魔女', meaning: '設定4否定', hint: { deny: [4] } },
  { id: 'witch-iincho', label: '委員長の魔女', meaning: '設定1否定＋高設定示唆（弱）', hint: { deny: [1], favor: [f('high', 'weak')] } },
  { id: 'witch-yodaka', label: 'ヨダカの魔女', meaning: '設定4否定＋高設定示唆（弱）', hint: { deny: [4], favor: [f('high', 'weak')] } },
  { id: 'witch-butai', label: '舞台装置の魔女', meaning: '設定4以上', hint: { atLeast: 4 } },
]);

/**
 * STORY のキャラ紹介（パターン①〜⑨。chars＝見分け方＝紹介されるキャラの順）。
 * ストーリーコンプリート後やエンブリオ・イブ覚醒中に引いたストーリーで出る。
 * ①〜④はデフォルト。2026-12-05（0.4.1）から数える（ユーザー決定）：高設定ほど⑤〜⑧が出やすいなら、そのぶんデフォルトは低設定に多い。
 * デフォルトの割合は本人の体感（settings.introDefaultPct。既定 設定1〜3＝90%、4〜6＝80%）。
 * 画面ではどのデフォルトかを選ばず、id 0（「デフォルト（①〜④のどれか）」）で記録する（①〜④の id も同じ扱い）
 */
export const CHARA_INTROS = deepFreeze([
  { id: 0, label: 'デフォルト', chars: '①〜④のどれか', meaning: 'デフォルト（低設定にやや多い・体感）', hint: null, isDefault: true },
  { id: 1, label: '①', chars: 'いろは→やちよ→鶴乃→フェリシア→さな', meaning: 'デフォルト', hint: null, isDefault: true },
  { id: 2, label: '②', chars: 'ももこ→レナ→かえで→みたま→黒江', meaning: 'デフォルト', hint: null, isDefault: true },
  { id: 3, label: '③', chars: '灯花→ねむ→天音姉妹→みふゆ→アリナ', meaning: 'デフォルト', hint: null, isDefault: true },
  { id: 4, label: '④', chars: 'まどか→さやか→マミ→杏子→ほむら', meaning: 'デフォルト', hint: null, isDefault: true },
  { id: 5, label: '⑤', chars: '①〜④のどれかの逆順', meaning: '高設定示唆（弱）', hint: { favor: [f('high', 'weak')] } },
  { id: 6, label: '⑥', chars: 'ももこ→やちよ→鶴乃→みふゆ→みたま', meaning: '高設定示唆（強）', hint: { favor: [f('high', 'strong')] } },
  { id: 7, label: '⑦', chars: 'いろは→うい→灯花→ねむ→アリナ', meaning: '高設定示唆（強）', hint: { favor: [f('high', 'strong')] } },
  { id: 8, label: '⑧', chars: 'まどか→さやか→マミ→杏子（4人）', meaning: '高設定示唆（強）', hint: { favor: [f('high', 'strong')] } },
  { id: 9, label: '⑨', chars: '①〜⑦の最後に小さいキュゥべえ', meaning: '設定5以上!?（確定扱いにしない）', hint: { atLeast: 5 } },
]);

/** STORY の話数順（5話の並び）。ここにない並びは示唆なし（全設定1） */
export const STORY_ORDERS = deepFreeze([
  { order: '12345', meaning: '奇数設定示唆（弱）', hint: { favor: [f('odd', 'weak')] } },
  { order: '21345', meaning: '偶数設定示唆（弱）', hint: { favor: [f('even', 'weak')] } },
  { order: '13245', meaning: '奇数設定示唆', hint: { favor: [f('odd', 'plain')] } },
  { order: '31245', meaning: '奇数設定示唆', hint: { favor: [f('odd', 'plain')] } },
  { order: '24135', meaning: '偶数設定示唆', hint: { favor: [f('even', 'plain')] } },
  { order: '41235', meaning: '偶数設定示唆', hint: { favor: [f('even', 'plain')] } },
  { order: '12354', meaning: '奇数設定示唆＋高設定示唆', hint: { favor: [f('odd', 'plain'), f('high', 'plain')] } },
  { order: '13254', meaning: '奇数設定示唆＋高設定示唆', hint: { favor: [f('odd', 'plain'), f('high', 'plain')] } },
  { order: '31254', meaning: '奇数設定示唆＋高設定示唆', hint: { favor: [f('odd', 'plain'), f('high', 'plain')] } },
  { order: '21354', meaning: '偶数設定示唆＋高設定示唆', hint: { favor: [f('even', 'plain'), f('high', 'plain')] } },
  { order: '24153', meaning: '偶数設定示唆＋高設定示唆', hint: { favor: [f('even', 'plain'), f('high', 'plain')] } },
  { order: '41253', meaning: '偶数設定示唆＋高設定示唆', hint: { favor: [f('even', 'plain'), f('high', 'plain')] } },
  { order: '51234', meaning: '設定1否定', hint: { atLeast: 2 } },
  { order: '52134', meaning: '設定2否定', hint: { deny: [2] } },
  { order: '54213', meaning: '設定2否定', hint: { deny: [2] } },
  { order: '53124', meaning: '設定3否定', hint: { deny: [3] } },
  { order: '54312', meaning: '設定1否定＋高設定示唆', hint: { atLeast: 2, favor: [f('high', 'plain')] } },
  { order: '54321', meaning: '設定5以上', hint: { atLeast: 5 } },
]);

const STORY_MAP = new Map(STORY_ORDERS.map((o) => [o.order, o]));
const BIG_MAP = new Map(BIG_END_SCREENS.map((o) => [o.id, o]));
const AT_MAP = new Map(AT_END_SCREENS.map((o) => [o.id, o]));
const PLATE_MAP = new Map(PLATES.map((o) => [o.id, o]));
const CARD_MAP = new Map(CARDS.map((o) => [o.id, o]));
const INTRO_MAP = new Map(CHARA_INTROS.map((o) => [o.id, o]));

export const BIG_END_IDS = Object.freeze(BIG_END_SCREENS.map((o) => o.id));
export const AT_END_IDS = Object.freeze(AT_END_SCREENS.map((o) => o.id));
export const PLATE_IDS = Object.freeze(PLATES.map((o) => o.id));
export const CARD_IDS = Object.freeze(CARDS.map((o) => o.id));
export const CHARA_INTRO_IDS = Object.freeze(CHARA_INTROS.map((o) => o.id));
/** キャラ紹介のデフォルト（0＝①〜④のどれか、①〜④）の id */
export const CHARA_INTRO_DEFAULT_IDS = Object.freeze(CHARA_INTROS.filter((o) => o.isDefault).map((o) => o.id));

// ---- 計算の設定 -------------------------------------------------------------

/**
 * 設定（storage の settings）から、尤度ベクトルを作るための値を取り出す。足りない値は既定値。
 * @param {object} [settings]
 * @returns {{epsilon:number, weak:number, strong:number, plainLevel:'weak'|'strong', empW:number, empAlpha:number, introDefault:number[]}}
 */
export function eventOptions(settings = {}) {
  const s = settings || {};
  const d = CALC_DEFAULTS;
  const intro = Array.isArray(s.introDefaultPct) && s.introDefaultPct.length === 6 && s.introDefaultPct.every((x) => Number.isFinite(x) && x > 0)
    ? s.introDefaultPct : INTRO_DEFAULT_PCT;
  return {
    introDefault: intro.map((x) => x / 100),
    epsilon: finiteOr(s.epsilon, d.epsilon),
    weak: finiteOr(s.hintWeights?.weak, d.hintWeights.weak),
    strong: finiteOr(s.hintWeights?.strong, d.hintWeights.strong),
    plainLevel: s.hintPlainLevel === 'weak' || s.hintPlainLevel === 'strong' ? s.hintPlainLevel : d.hintPlainLevel,
    empW: finiteOr(s.empirical?.w, d.empirical.w),
    empAlpha: finiteOr(s.empirical?.alpha, d.empirical.alpha),
  };
}

/** 示唆の強さ（弱・強・記載なし）→ 倍率 m */
export function levelMultiplier(level, opts) {
  if (level === 'strong') return opts.strong;
  if (level === 'weak') return opts.weak;
  return opts.plainLevel === 'strong' ? opts.strong : opts.weak;
}

/**
 * 示唆（hint）→ 尤度ベクトル（第5-4章）。hint が null なら null（示唆なし＝計算に入れない）。
 * @param {{atLeast?:number, deny?:number[], favor?:{set:string, level:string}[]}|null} hint
 * @param {ReturnType<typeof eventOptions>} opts
 * @returns {number[]|null}
 */
export function hintVector(hint, opts = eventOptions()) {
  if (!hint) return null;
  const v = [1, 1, 1, 1, 1, 1];
  const denied = new Set();
  if (Number.isFinite(hint.atLeast)) for (const s of SETTINGS) if (s < hint.atLeast) denied.add(s);
  if (Array.isArray(hint.deny)) for (const s of hint.deny) denied.add(s);
  for (const s of denied) if (s >= 1 && s <= 6) v[s - 1] *= opts.epsilon;
  if (Array.isArray(hint.favor)) {
    for (const { set, level } of hint.favor) {
      const m = levelMultiplier(level, opts);
      for (const s of HINT_SETS[set].settings) v[s - 1] *= m;
    }
  }
  return v;
}

const empCache = new Map();
function empiricalTables(alpha) {
  if (!empCache.has(alpha)) {
    empCache.set(alpha, {
      big: empiricalProbs(NOTE_BIG_END, BIG_END_GROUPS_OF_SETTING, alpha),
      at: empiricalProbs(NOTE_AT_END, AT_END_GROUPS_OF_SETTING, alpha),
    });
  }
  return empCache.get(alpha);
}

/** 経験尤度のベクトル（重み w をかけたもの＝p^w） */
function empiricalVector(kind, category, opts) {
  const p = empiricalTables(opts.empAlpha)[kind][category];
  return p.map((x) => Math.pow(x, opts.empW));
}

/**
 * BIG終了画面 → 尤度ベクトル。不明な id は null。
 * デフォルト・3/5/6・2/4/6・高設定（弱・強）は経験尤度^w、濃厚（2・4・5以上・6）は「以上」の規則。
 */
export function bigEndVector(id, opts = eventOptions()) {
  const e = BIG_MAP.get(id);
  if (!e) return null;
  return e.empirical ? empiricalVector('big', e.empirical, opts) : hintVector(e.hint, opts);
}

/** AT終了画面 → 尤度ベクトル。不明な id は null */
export function atEndVector(id, opts = eventOptions()) {
  const e = AT_MAP.get(id);
  if (!e) return null;
  return e.empirical ? empiricalVector('at', e.empirical, opts) : hintVector(e.hint, opts);
}

/** ユニバプレート → 尤度ベクトル。「なし」・不明は null */
export function plateVector(id, opts = eventOptions()) {
  const e = PLATE_MAP.get(id);
  return e ? hintVector(e.hint, opts) : null;
}

/** エンディングのカード（1枚）→ 尤度ベクトル。不明は null */
export function cardVector(id, opts = eventOptions()) {
  const e = CARD_MAP.get(id);
  return e ? hintVector(e.hint, opts) : null;
}

/**
 * STORY のキャラ紹介 → 尤度ベクトル。不明は null。
 * ⑤〜⑨は示唆（倍率）。デフォルト（0・①〜④）は、設定ごとのデフォルトの割合（体感。opts.introDefault）
 */
export function charaIntroVector(n, opts = eventOptions()) {
  const e = INTRO_MAP.get(Number(n));
  if (!e) return null;
  if (e.isDefault) return [...(opts.introDefault ?? INTRO_DEFAULT_PCT.map((x) => x / 100))];
  return hintVector(e.hint, opts);
}

// ---- STORY の順（途中まで可）------------------------------------------------

/** 話数の並び（途中まで）として正しいか：1〜5 の整数・重複なし・長さ0〜5 */
export function isValidStoryPrefix(prefix) {
  if (!Array.isArray(prefix) || prefix.length > 5) return false;
  const seen = new Set();
  for (const x of prefix) {
    if (!Number.isInteger(x) || x < 1 || x > 5 || seen.has(x)) return false;
    seen.add(x);
  }
  return true;
}

/**
 * 接頭辞の続きとして考えられる全ての並び（完全な5話の並び）。最大120通り。
 * （フェーズ1の平均の取り方で使っていた。2026-12-05 から平均は表の18通りだけ＝storyMatches。参考に残す）
 * @param {number[]} prefix
 * @returns {number[][]} 不正な接頭辞なら []
 */
export function storyCompletions(prefix) {
  if (!isValidStoryPrefix(prefix)) return [];
  const rest = [1, 2, 3, 4, 5].filter((x) => !prefix.includes(x));
  const out = [];
  const walk = (cur, left) => {
    if (left.length === 0) { out.push(cur); return; }
    for (let i = 0; i < left.length; i++) walk([...cur, left[i]], [...left.slice(0, i), ...left.slice(i + 1)]);
  };
  walk([...prefix], rest);
  return out;
}

/** 完全な並び → マスターの項目（なければ null＝示唆なし） */
export function storyEntry(order) {
  return STORY_MAP.get(Array.isArray(order) ? order.join('') : String(order)) || null;
}

/**
 * STORY の順（途中まで可）→ 尤度ベクトル（第5-4章・第13章-7）。storyInfo の vector。
 * 表の18通りのうち、接頭辞が合う並びだけの平均。空なら全設定1。不正なら null。
 */
export function storyVector(prefix, opts = eventOptions()) {
  return storyInfo(prefix, opts).vector;
}

/** 表の18通りのうち、接頭辞（途中までの並び）が合うもの */
export function storyMatches(prefix) {
  if (!isValidStoryPrefix(prefix)) return [];
  const key = prefix.join('');
  return STORY_ORDERS.filter((o) => o.order.startsWith(key));
}

/**
 * 5から始まって、降順（5→4→3→2→1）が崩れた最初の話数（崩れていなければ null）。
 * p-town の説明：降順が崩れたときの話数の設定を否定する（5→1 なら設定1否定、5→4→2 なら設定2否定）
 */
export function storyBreak(prefix) {
  if (!Array.isArray(prefix) || prefix[0] !== 5) return null;
  for (let i = 1; i < prefix.length; i++) if (prefix[i] !== 5 - i) return prefix[i];
  return null;
}

/**
 * 画面の「この続きの候補○通り、示唆：…」用（2026-12-05 ユーザー了承：表の18通りだけで平均する。第13章-7）。
 * - 表の中で接頭辞が合う並び（candidates 通り）の尤度ベクトルを、同じ重みで平均する
 * - 表に合う並びがなく、5から始まって降順が崩れたとき：崩れた話数の設定を否定（rule）
 * - それ以外の表にない並び：示唆なし（全設定1）。空：全設定1（計算に入れない）
 * @returns {{valid:boolean, candidates:number, hinted:{order:string, meaning:string}[],
 *   rule:{deny:number, meaning:string}|null, vector:number[]|null}}
 */
export function storyInfo(prefix, opts = eventOptions()) {
  if (!isValidStoryPrefix(prefix)) return { valid: false, candidates: 0, hinted: [], rule: null, vector: null };
  const ones = [1, 1, 1, 1, 1, 1];
  if (prefix.length === 0) {
    return { valid: true, candidates: STORY_ORDERS.length, hinted: STORY_ORDERS.map(({ order, meaning }) => ({ order, meaning })), rule: null, vector: ones };
  }
  const matches = storyMatches(prefix);
  if (matches.length > 0) {
    const sum = [0, 0, 0, 0, 0, 0];
    for (const e of matches) {
      const v = hintVector(e.hint, opts);
      for (let i = 0; i < 6; i++) sum[i] += v[i];
    }
    return {
      valid: true,
      candidates: matches.length,
      hinted: matches.map(({ order, meaning }) => ({ order, meaning })),
      rule: null,
      vector: sum.map((x) => x / matches.length),
    };
  }
  const n = storyBreak(prefix);
  if (n !== null) {
    return { valid: true, candidates: 0, hinted: [], rule: { deny: n, meaning: `設定${n}否定（5から始まって降順が崩れた話数）` }, vector: hintVector({ deny: [n] }, opts) };
  }
  return { valid: true, candidates: 0, hinted: [], rule: null, vector: ones };
}

// ---- 表示用 -----------------------------------------------------------------

/** hint を日本語で（例：「設定1否定＋高設定示唆（弱）」） */
export function describeHint(hint) {
  if (!hint) return '示唆なし';
  const parts = [];
  if (Number.isFinite(hint.atLeast)) parts.push(hint.atLeast >= 6 ? '設定6' : `設定${hint.atLeast}以上`);
  if (Array.isArray(hint.deny)) parts.push(`設定${hint.deny.join('・')}否定`);
  if (Array.isArray(hint.favor)) {
    for (const { set, level } of hint.favor) {
      parts.push(`${HINT_SETS[set].label}示唆${level === 'plain' ? '' : `（${LEVEL_LABELS[level]}）`}`);
    }
  }
  return parts.join('＋');
}

function finiteOr(v, d) { return Number.isFinite(v) ? v : d; }

function deepFreeze(x) {
  if (x && typeof x === 'object') {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}
