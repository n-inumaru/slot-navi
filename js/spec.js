// ナビレコ（旧仮称：判別ナビ）機種データ：スマスロ マギアレコード 魔法少女まどか☆マギカ外伝
//
// 出どころ（設計書の第2章・第5-6章・第16章）
//   - 解析値：なな徹・ちょんぼりすた・flick7・pachislot.win（2026-12-04 に確認）。非公式。公式の判別表ではない
//     STORY の順番・キャラ紹介は p-town（ぱちタウン）の表とも一致（2026-12-05、ユーザーのスクリーンショット）
//   - AT直撃：本人の実践値（2026-12-04 ユーザー提供）。公式・解析サイトの値ではない。標本数は不明
//   - BIG・AT終了画面の件数：スロタイガーの集計（推定設定ごとの実戦データ・追試なし。数値のみ使用。2026-12-05 ユーザー決定）
//   - 引き戻し率：スロットHacks の推測値（本人も「推測の域を出ない」と書いている。2026-12-05 ユーザーがスクリーンショットで提供・使うと決定）
//   - キャラ紹介のデフォルトの割合：本人の体感（2026-12-05）
// 配列はすべて [設定1, 設定2, 設定3, 設定4, 設定5, 設定6] の順。

// 2026-12-05：ボーナス終了時のモード移行の表（MODE_BONUS_PCT）を足したので版を上げた
// 2026-12-05（0.4.1）：引き戻し率（AT_RETURN_PCT）・キャラ紹介のデフォルトの割合（INTRO_DEFAULT_PCT）を足したので b にした
export const SPEC_VERSION = 'magireco-2026-12-05b';
export const MACHINE_NAME = 'スマスロ マギアレコード 魔法少女まどか☆マギカ外伝';

export const SOURCES = Object.freeze([
  // label・note は画面の注意書きにそのまま出る（2026-12-05：集計の出どころは「推定設定ごとの集計（追試なし）」と書く）
  { id: 'analysis', label: '数値は非公式の解析値（なな徹・ちょんぼりすた・flick7・pachislot.win。2026-12-04〜05 確認）', note: '公式の判別表ではありません' },
  { id: 'atDirect', label: 'AT直撃は本人の実践値（2026-12-04）、キャラ紹介のデフォルトの割合は本人の体感、引き戻し率はブログの推測値です（2026-12-05）', note: '公式・解析サイトの値ではありません。標本数は不明です' },
  { id: 'note', label: '当選pt台・BIG終了画面・AT終了画面は、推定設定ごとの集計（追試なし）から作りました', note: '設定4・5・6の区別はできません' },
  { id: 'hint', label: '示唆の倍率（弱・強）と項目の重みは、公開された確率ではなく仮の数字です（設定で変更可）', note: '「設定○以上」「否定」も確定扱いにしません（下限 ε）' },
]);

export const SETTINGS = Object.freeze([1, 2, 3, 4, 5, 6]);

// ---- 3-1. 基本スペック ----------------------------------------------------
/** ボーナス初当たり 1/x（通常時Gあたり） */
export const BONUS_DENOM = Object.freeze([240.6, 236.1, 222.8, 208.5, 195.1, 184.3]);
/** AT初当たり 1/x（通常時Gあたり） */
export const AT_DENOM = Object.freeze([654.6, 633.4, 571.8, 516.6, 456.5, 416.7]);
/** 機械割（%） */
export const PAYOUT = Object.freeze([97.6, 98.9, 102.0, 106.0, 110.4, 114.9]);
/** 弱チェリー 1/x（全状態共通。分母は総G） */
export const CHERRY_WEAK_DENOM = Object.freeze([60.0, 57.7, 55.5, 53.5, 51.7, 50.0]);
/** スイカ成立→マギアチャレンジ（CZ）当選率（%）。さなモード以外 */
export const SUIKA_CZ_PCT = Object.freeze([19.9, 22.3, 24.6, 27.3, 30.1, 32.8]);
/** スイカ成立→黒江チャレンジ（%）。参考（計算には使わない） */
export const SUIKA_KUROE_PCT = Object.freeze([0.4, 0.4, 0.4, 0.8, 0.8, 0.8]);
/** 設定差なしの小役 1/x */
export const COMMON_DENOM = Object.freeze({
  replay: 7.3, bellA: 8.2, bellB: 39.7, suika: 79.9, strongCherry: 327.7, chanceMe: 256.0,
});
/** 純増（枚/G）と、50枚あたりのG数 */
export const NET_PER_G = 2.6;
export const G_PER_50 = 32.6;

// ---- 3-2. エピソードボーナス選択率（%）------------------------------------
// 黒江チャレンジ経由・ドッペル（いろは）・フリーズ（うい）は固定なので除く。
// 端数で合計が 100.1% の設定がある → 計算では設定ごとに合計1へ正規化する（EPISODE_PROB）。
export const EPISODE_CHARAS = Object.freeze(['yachiyo', 'tsuruno', 'sana', 'felicia', 'kuroe']);
export const EPISODE_PCT = Object.freeze({
  yachiyo: Object.freeze([28.1, 32.7, 23.4, 28.1, 17.2, 23.4]),
  tsuruno: Object.freeze([28.1, 23.4, 31.3, 15.6, 21.9, 14.1]),
  sana: Object.freeze([21.9, 21.9, 21.9, 31.3, 23.4, 31.3]),
  felicia: Object.freeze([21.9, 21.9, 21.9, 23.4, 31.3, 25.0]),
  kuroe: Object.freeze([0.1, 0.1, 1.6, 1.6, 6.3, 6.3]),
});

// ---- 3-3. みたまボーナス「ウワサバトル」発展→AT当選率（%）------------------
// 「調整屋」・発展なしは設定差なし（計算に使わない）
export const MITAMA_AT_PCT = Object.freeze({
  lv2: Object.freeze([0.8, 1.2, 2.3, 4.7, 6.3, 7.8]),
  lv3: Object.freeze([5.1, 6.3, 7.8, 9.4, 10.9, 12.5]),
});

// ---- 3-5. 魔法少女モード振り分け（有利区間移行時・AT終了時、%）--------------
// なな徹の表。端数で合計が 99.9〜100.1% → 計算では設定ごとに正規化する（MODE_PROB）。
export const MODES = Object.freeze(['iroha', 'yachiyo', 'tsuruno', 'sana', 'felicia', 'kuroe']);
export const MODE_PCT = Object.freeze({
  iroha: Object.freeze([75.0, 73.4, 68.4, 61.7, 54.7, 50.0]),
  yachiyo: Object.freeze([5.5, 6.3, 6.3, 9.4, 9.4, 10.9]),
  tsuruno: Object.freeze([5.5, 5.5, 7.8, 7.8, 10.9, 10.9]),
  sana: Object.freeze([5.5, 6.3, 6.3, 9.4, 9.4, 10.9]),
  felicia: Object.freeze([5.5, 5.5, 7.8, 7.8, 10.9, 10.9]),
  kuroe: Object.freeze([3.1, 3.1, 3.5, 3.9, 4.7, 6.3]),
});

// ---- 3-5. 魔法少女モードの移行（AT非当選のボーナス終了時、%）（2026-12-05 追加）------
// なな徹「AT非当選ボーナス終了時の振り分け ※いろはモードのみ」（ユーザーが画像で提供、同じ値をなな徹のページで確認）。
// 「ボーナス（みたまボーナス/ビッグボーナス）終了時に いろはモードの場合はモード昇格抽選」＝ BIG・みたまのあとだけ（エピボは対象外）。
// いろは以外のモードは次の AT終了まで続く。端数で合計が 99.9〜100.2% → 設定ごとに正規化する（MODE_BONUS_PROB）。
export const MODE_BONUS_PCT = Object.freeze({
  iroha: Object.freeze([77.7, 77.7, 74.2, 70.3, 66.4, 64.1]),
  yachiyo: Object.freeze([4.7, 4.7, 4.7, 6.3, 6.3, 7.0]),
  tsuruno: Object.freeze([3.9, 3.9, 5.5, 5.5, 7.0, 7.0]),
  sana: Object.freeze([4.7, 4.7, 4.7, 6.3, 6.3, 7.0]),
  felicia: Object.freeze([3.9, 3.9, 5.5, 5.5, 7.0, 7.0]),
  kuroe: Object.freeze([5.1, 5.1, 5.5, 6.3, 7.0, 7.8]),
});

// ---- 5-6. AT直撃（本人の実践値。1/x、通常時Gあたり）-------------------------
export const AT_DIRECT_DENOM = Object.freeze([11000, 11000, 7500, 7500, 4500, 4500]);

// ---- 引き戻し率（%。引き戻し回数 ÷ AT終了回数）（2026-12-05 追加、ユーザー決定）--------
// スロットHacks の推測値（設定1・2＝5〜7%、3・4＝8〜10%、5・6＝12〜15%）の真ん中。本人も「推測の域を出ない」と書いており、
// 「設定6でも10%ちょっと」という話もある。解析サイトに設定別の値はない（なな徹の引き戻しのページにも当選率の記載なし）。
// そのため重みは 0.5（CALC_DEFAULTS.weights.atReturn）、「示唆込み」の列だけに入れる
export const AT_RETURN_PCT = Object.freeze([6, 6, 9, 9, 13.5, 13.5]);

// ---- STORYキャラ紹介のデフォルト（①〜④）の割合（%）（2026-12-05 追加、本人の体感）--------
// 体感で設定1が約90%・設定6が約80%。⑤〜⑧の「高設定示唆」の高設定＝設定4〜6 に合わせて、設定1〜3＝90、4〜6＝80 にした
// （デフォルト以外が 10% → 20% ＝ 2倍で、示唆（強）の倍率2 とも合う）。デフォルト1回は 設定6÷設定1 ＝ 0.89倍
export const INTRO_DEFAULT_PCT = Object.freeze([90, 90, 90, 80, 80, 80]);

// ---- 5-6・16-5. 当選pt台の「早いゾーン」モデル ------------------------------
// 1回の当たりが 100〜299pt台である確率。設定1〜3＝low、設定4〜6＝high。重み w。
export const PT_EARLY = Object.freeze({ low: 0.19, high: 0.43, w: 0.5 });
/** 当選pt台として記録できる値（950＝天井） */
export const PT_VALUES = Object.freeze([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]);

// ---- 16-2. スロタイガーの集計（件数）---------------------------------------
// 群：low＝推定低設定（推定3以下）、s4＝推定設定4、s5＝推定設定5、s6＝設定6濃厚
export const NOTE_GROUPS = Object.freeze(['low', 's4', 's5', 's6']);

/** BIG終了画面（件数。全群で合計がサンプルと一致することを確認済み） */
export const NOTE_BIG_END = Object.freeze({
  samples: Object.freeze({ low: 198, s4: 165, s5: 76, s6: 323 }),
  counts: Object.freeze({
    default: Object.freeze({ low: 155, s4: 108, s5: 49, s6: 206 }),
    hint356: Object.freeze({ low: 5, s4: 5, s5: 3, s6: 14 }),
    hint246: Object.freeze({ low: 6, s4: 13, s5: 2, s6: 11 }),
    highWeak: Object.freeze({ low: 26, s4: 20, s5: 12, s6: 51 }),
    highStrong: Object.freeze({ low: 2, s4: 6, s5: 4, s6: 23 }),
    atLeast2: Object.freeze({ low: 4, s4: 11, s5: 5, s6: 12 }),
    atLeast4: Object.freeze({ low: 0, s4: 2, s5: 1, s6: 3 }),
    atLeast5: Object.freeze({ low: 0, s4: 0, s5: 0, s6: 3 }),
    six: Object.freeze({ low: 0, s4: 0, s5: 0, s6: 0 }),
  }),
});

/** AT終了画面（件数） */
export const NOTE_AT_END = Object.freeze({
  samples: Object.freeze({ low: 144, s4: 128, s5: 52, s6: 291 }),
  counts: Object.freeze({
    default: Object.freeze({ low: 101, s4: 79, s5: 32, s6: 142 }),
    hint356: Object.freeze({ low: 20, s4: 18, s5: 11, s6: 82 }),
    hint246: Object.freeze({ low: 23, s4: 31, s5: 9, s6: 67 }),
  }),
});

// ---- 16-5. 群の対応（設定 → 集計の群。複数の群は合算する）-----------------
/** BIG終了：設定1〜3→低設定、設定4〜6→推定4・5・6の合算 */
export const BIG_END_GROUPS_OF_SETTING = Object.freeze([
  ['low'], ['low'], ['low'], ['s4', 's5', 's6'], ['s4', 's5', 's6'], ['s4', 's5', 's6'],
].map((g) => Object.freeze(g)));
/** AT終了：設定1〜3→低設定、設定4・5→推定4・5の合算、設定6→設定6 */
export const AT_END_GROUPS_OF_SETTING = Object.freeze([
  ['low'], ['low'], ['low'], ['s4', 's5'], ['s4', 's5'], ['s6'],
].map((g) => Object.freeze(g)));

/** 経験尤度の既定（16-5）：水増し alpha＝0.5、重み w＝0.5 */
export const EMPIRICAL_DEFAULT = Object.freeze({ alpha: 0.5, w: 0.5 });

// ---- 計算の既定値（設計書の第4〜5章・第8章。設定画面で変えられる）-----------
// 示唆の重み（弱1.2・強2）・モードの自信度 c・重み w は「仮の数字」。
export const CALC_DEFAULTS = Object.freeze({
  /**
   * 項目の重み w（第5-1章）。
   * 2026-12-05 フェーズ4：ボーナスとATの重なりを直した（第4-1章）。「AT初当たり」をやめて「ボーナス→AT当選」（atPerBonus）にし、
   * 独立な形になったので、ボーナスの重みを 0.7 → 1 に戻した。
   * 2026-12-05（0.4.1）：引き戻し（atReturn）を足した。推測値なので 0.5
   */
  weights: Object.freeze({ bonus: 1, atPerBonus: 1, cherry: 1, czSuika: 1, episode: 1, mitama: 1, mode: 1, atDirect: 1, atReturn: 0.5 }),
  /** 「確定」「否定」の下限 ε（第5-3章） */
  epsilon: 0.02,
  /** 候補の示唆の仮の重み m（第5-4章。2026-12-05 ユーザー決定：弱1.2・強2） */
  hintWeights: Object.freeze({ weak: 1.2, strong: 2 }),
  /** 強弱の記載なしの示唆（STORY の「奇数設定示唆」など）の読み方。p-town の表で「やや」＝弱なので、記載なし＝強（2026-12-05） */
  hintPlainLevel: 'strong',
  /** 経験尤度（16-5） */
  empirical: EMPIRICAL_DEFAULT,
  /** 推定モードの自信度 c（第5-5章） */
  modeConf: Object.freeze({ high: 0.4, mid: 0.25, low: 0.15 }),
  /**
   * 判定ラベル（第7章・第13章-6。2026-12-05 ユーザー決定）：
   * 6つの設定の確率の 最大÷最小 が infoRatio 未満なら「情報不足」。
   * そうでなければ「設定4以上」の確率が high 以上＝高設定寄り、low 以下＝低設定寄り、その間＝五分
   */
  judge: Object.freeze({ infoRatio: 2, high: 0.65, low: 0.35 }),
  /**
   * 続行／ヤメの目安（2026-12-05 フェーズ4、ユーザー了承）：期待機械割（%）が keep 以上＝続行、stop 未満＝ヤメ、その間＝様子見。
   * 判定ラベルが「情報不足」のあいだは「まだ判断できない」
   */
  advice: Object.freeze({ keep: 102, stop: 100 }),
});

/**
 * 事前確率の例（第5-2章）。low は「低設定寄り」の**例**であって、実際の店の分布ではない。
 * 設定画面のプリセットと、判別タブの「事前確率を変えたときの期待機械割」に使う
 */
export const PRIOR_EXAMPLES = Object.freeze({
  uniform: Object.freeze([1, 1, 1, 1, 1, 1]),
  low: Object.freeze([40, 22, 15, 10, 8, 5]),
});

// ---- 計算用の表（作り方を関数にしておく）----------------------------------

/**
 * 「振り分け先 → 設定別の%」の表を、設定ごとに合計1へ正規化する。
 * @param {Record<string, number[]>} pctTable
 * @returns {Record<string, number[]>} 同じ形で、各設定の合計が1
 */
export function normalizeBySetting(pctTable) {
  const keys = Object.keys(pctTable);
  const sums = SETTINGS.map((_, i) => keys.reduce((a, k) => a + pctTable[k][i], 0));
  const out = {};
  for (const k of keys) out[k] = Object.freeze(pctTable[k].map((v, i) => v / sums[i]));
  return Object.freeze(out);
}

/**
 * 経験尤度（16-5）：p_群(種類) = (件数 + alpha) ÷ (サンプル + alpha × 種類数)
 * 群が複数（例：推定4・5・6）のときは、件数とサンプルを合算してから計算する。
 * 種類数は表の行の数（BIG終了＝9、AT終了＝3）。サンプルは表に載っている群の合計。
 * @param {{samples: Record<string, number>, counts: Record<string, Record<string, number>>}} table
 * @param {string[][]} groupsOfSetting 設定ごとの群（長さ6）
 * @param {number} alpha 水増し（> 0）
 * @returns {Record<string, number[]>} 種類 → 設定1〜6の確率
 */
export function empiricalProbs(table, groupsOfSetting, alpha = EMPIRICAL_DEFAULT.alpha) {
  const cats = Object.keys(table.counts);
  const k = cats.length;
  const out = {};
  for (const c of cats) {
    out[c] = Object.freeze(groupsOfSetting.map((groups) => {
      const n = groups.reduce((a, g) => a + table.counts[c][g], 0);
      const total = groups.reduce((a, g) => a + table.samples[g], 0);
      return (n + alpha) / (total + alpha * k);
    }));
  }
  return Object.freeze(out);
}

/** エピソード選択率（設定ごとに正規化済み） */
export const EPISODE_PROB = normalizeBySetting(EPISODE_PCT);
/** モード振り分け（設定ごとに正規化済み） */
export const MODE_PROB = normalizeBySetting(MODE_PCT);
/** AT非当選の BIG・みたま終了時の移行（いろはのときだけ。設定ごとに正規化済み） */
export const MODE_BONUS_PROB = normalizeBySetting(MODE_BONUS_PCT);
/** BIG終了画面の経験尤度（alpha＝0.5。重み w はかける前） */
export const EMPIRICAL_BIG_END = empiricalProbs(NOTE_BIG_END, BIG_END_GROUPS_OF_SETTING);
/** AT終了画面の経験尤度（alpha＝0.5。重み w はかける前） */
export const EMPIRICAL_AT_END = empiricalProbs(NOTE_AT_END, AT_END_GROUPS_OF_SETTING);
