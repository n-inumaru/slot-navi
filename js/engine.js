// ナビレコ　計算本体（設計書の第4〜5章）。画面に依存しない純粋な関数だけ。
//
// 事後(s) ∝ 事前(s) × Π 尤度ᵢ(s)^wᵢ   （s = 1〜6）
// 対数で足して、最後に log-sum-exp で戻す（桁あふれ・NaN を出さない）。
// 判定は2列：
//   number（数字のみ）＝ 弱チェリー・スイカ→CZ・ボーナス／AT初当たり・エピボのキャラ・みたま発展→AT・推定モード
//   hint（示唆込み）  ＝ 上に、BIG／AT終了画面・ユニバプレート・カード・STORY の順・キャラ紹介・AT直撃・当選pt台 を足す
// AT直撃は設定 atDirectColumn＝'number' のときだけ「数字のみ」にも入る。当選pt・示唆は「数字のみ」に入れない。

import {
  SPEC_VERSION, PAYOUT, BONUS_DENOM, AT_DENOM, CHERRY_WEAK_DENOM, SUIKA_CZ_PCT,
  EPISODE_CHARAS, EPISODE_PROB, MITAMA_AT_PCT, MODE_PROB, MODE_BONUS_PROB, CALC_DEFAULTS,
} from './spec.js';
import {
  eventOptions, bigEndVector, atEndVector, plateVector, cardVector, charaIntroVector, storyVector,
} from './events.js';
import { sanitizeSettings, BONUS_KINDS, EARLY_VIA, periodSegments } from './storage.js';

export const COLUMNS = Object.freeze(['number', 'hint']);
export const COLUMN_LABELS = Object.freeze({ number: '数字のみ', hint: '示唆込み' });
export const GROUP_LABELS = Object.freeze({ number: '数字のみ', hint: '示唆', provisional: '仮の重み・実践値' });

/** 項目の一覧（表示順）。group は「効き」のグループ */
export const ITEM_DEFS = Object.freeze([
  { id: 'cherry', label: '弱チェリー', group: 'number' },
  { id: 'suikaCz', label: 'スイカ→CZ', group: 'number' },
  { id: 'bonus', label: 'ボーナス初当たり', group: 'number' },
  { id: 'at', label: 'AT初当たり', group: 'number' },
  { id: 'episode', label: 'エピボのキャラ', group: 'number' },
  { id: 'mitama', label: 'みたま発展→AT当選', group: 'number' },
  { id: 'mode', label: '推定モード', group: 'number' },
  { id: 'bigEnd', label: 'BIG終了画面', group: 'hint' },
  { id: 'atEnd', label: 'AT終了画面', group: 'hint' },
  { id: 'plate', label: 'ユニバプレート', group: 'hint' },
  { id: 'card', label: 'エンディングのカード', group: 'hint' },
  { id: 'story', label: 'STORYの順', group: 'hint' },
  { id: 'charaIntro', label: 'STORYキャラ紹介', group: 'hint' },
  { id: 'atDirect', label: 'AT直撃（本人の実践値）', group: 'provisional' },
  { id: 'pt', label: '当選pt台（集計・重み0.5）', group: 'provisional' },
].map((d) => Object.freeze(d)));

const AT_FIRST_TRIGGERS = ['bonus', 'direct'];
const EARLY_PT = [100, 200];
const LATE_PT = [300, 400, 500, 600, 700, 800];

// ---- 数の道具 ----------------------------------------------------------------

const zeros6 = () => [0, 0, 0, 0, 0, 0];

/** log(Σ exp(xᵢ))。-Infinity を含んでもよい。全部 -Infinity なら -Infinity */
export function logSumExp(xs) {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  if (m === -Infinity || m === Infinity || Number.isNaN(m)) return m;
  let s = 0;
  for (const x of xs) s += Math.exp(x - m);
  return m + Math.log(s);
}

/** 対数の値 → 合計1の確率。NaN は -Infinity 扱い。全部 -Infinity なら均等 */
export function normalizeLog(logs) {
  const clean = logs.map((x) => (Number.isNaN(x) ? -Infinity : x));
  if (clean.some((x) => x === Infinity)) {
    const k = clean.filter((x) => x === Infinity).length;
    return clean.map((x) => (x === Infinity ? 1 / k : 0));
  }
  // log-sum-exp と同じ考え方：最大値を引いてから exp し、合計で割る（m + log Σ と足し戻すと、巨大な値で丸めが起きる）
  let m = -Infinity;
  for (const x of clean) if (x > m) m = x;
  if (m === -Infinity) return clean.map(() => 1 / clean.length);
  const w = clean.map((x) => Math.exp(x - m));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / s);
}

/** 事前確率（6つの数）→ 合計1。不正なら均等 */
export function normalizePrior(prior) {
  if (!Array.isArray(prior) || prior.length !== 6) return Array(6).fill(1 / 6);
  const p = prior.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = p.reduce((a, b) => a + b, 0);
  if (!(sum > 0) || !Number.isFinite(sum)) return Array(6).fill(1 / 6);
  return p.map((x) => x / sum);
}

/**
 * 二項分布の対数尤度（定数の組合せの項は省く）：k ln p + (n−k) ln(1−p)
 * @param {number} k 回数
 * @param {number} n 試行数（k ≤ n）
 * @param {number[]} probs 設定別の p（0 < p < 1）
 */
export function binomialLogLik(k, n, probs) {
  return probs.map((p) => k * Math.log(p) + (n - k) * Math.log(1 - p));
}

/** 事後確率 → 設定3以上／4以上／5以上／6の確率と期待機械割（%） */
export function summarize(post) {
  const tail = (from) => clamp01(post.slice(from - 1).reduce((a, b) => a + b, 0));
  return {
    atLeast3: tail(3),
    atLeast4: tail(4),
    atLeast5: tail(5),
    six: clamp01(post[5]),
    payout: post.reduce((a, p, i) => a + p * PAYOUT[i], 0),
  };
}

export const JUDGE_LABELS = Object.freeze({ insufficient: '情報不足', low: '低設定寄り', even: '五分', high: '高設定寄り' });

/**
 * 判定ラベル（第7章の5。しきい値は 2026-12-05 ユーザー決定。設定の judge で変えられる）。
 * 6つの設定の確率の 最大÷最小 が infoRatio 未満なら「情報不足」（データがまだ確率をほとんど動かしていない）。
 * そうでなければ「設定4以上」の確率で、high 以上＝高設定寄り、low 以下＝低設定寄り、その間＝五分。
 * @param {number[]} post 事後確率[6]
 * @param {{infoRatio:number, high:number, low:number}} [judge]
 * @returns {{id:'insufficient'|'low'|'even'|'high', label:string, atLeast4:number, ratio:number}}
 */
export function judgeLabel(post, judge = CALC_DEFAULTS.judge) {
  const p = Array.isArray(post) && post.length === 6 && post.every((x) => Number.isFinite(x) && x >= 0) ? post : Array(6).fill(1 / 6);
  const j = {
    infoRatio: Number.isFinite(judge?.infoRatio) ? judge.infoRatio : CALC_DEFAULTS.judge.infoRatio,
    high: Number.isFinite(judge?.high) ? judge.high : CALC_DEFAULTS.judge.high,
    low: Number.isFinite(judge?.low) ? judge.low : CALC_DEFAULTS.judge.low,
  };
  const max = Math.max(...p);
  const min = Math.min(...p);
  const ratio = min > 0 ? max / min : Infinity;
  const atLeast4 = clamp01(p[3] + p[4] + p[5]);
  const tol = 1e-9; // ちょうど境界（表示が 65%）のときに、足し算の端数で外れないように
  let id;
  if (ratio < j.infoRatio) id = 'insufficient';
  else if (atLeast4 >= j.high - tol) id = 'high';
  else if (atLeast4 <= j.low + tol) id = 'low';
  else id = 'even';
  return { id, label: JUDGE_LABELS[id], atLeast4, ratio };
}

/** 出現率の分母（1/○ の ○）。回数0なら null */
export function observedDenominator(count, games) {
  return Number.isFinite(count) && count > 0 && Number.isFinite(games) && games > 0 ? games / count : null;
}

/** 「履歴から計算」：当たりごとのゲーム数の合計＋いまのハマりG */
export function sumNormalGLog(log = [], currentG = 0) {
  const s = (Array.isArray(log) ? log : []).reduce((a, x) => a + (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0), 0);
  return s + (Number.isFinite(currentG) && currentG > 0 ? Math.floor(currentG) : 0);
}

/** 台の当たりの回数（ボーナス＝BIG・みたま・エピボ＋補正。AT＝ボーナス経由・直撃＋補正。引き戻しは数えない） */
export function countFirstHits(machine) {
  const hits = arr(machine?.hits);
  const ats = arr(machine?.ats);
  const obs = machine?.obs || {};
  const bonusRecorded = hits.filter((h) => BONUS_KINDS.includes(h?.kind)).length;
  const atRecorded = ats.filter((a) => AT_FIRST_TRIGGERS.includes(a?.trigger)).length;
  const bonusAdjust = nonNegInt(obs.bonusAdjust);
  const atAdjust = nonNegInt(obs.atAdjust);
  return {
    bonus: bonusRecorded + bonusAdjust, bonusRecorded, bonusAdjust,
    at: atRecorded + atAdjust, atRecorded, atAdjust,
  };
}

const CONF_ORDER = { high: 3, mid: 2, low: 1 };
/** モードの移行抽選がある当たり（AT非当選の BIG・みたまの終了時。エピボは対象外。なな徹） */
const MODE_DRAW_KINDS = ['big', 'mitama'];

/**
 * 推定モードのうち、計算に数えるもの（2026-12-05。区間＝ボーナス間）。
 * 仕様（ユーザー説明・なな徹）：
 *   - AT終了時・有利区間移行時に振り分け（第3-5章の表 MODE_PROB）。
 *   - いろはのあいだは、AT非当選の BIG・みたまの終了時に移行抽選（MODE_BONUS_PROB）。エピボのあとは抽選なし（同じモードのまま）。
 *   - いろは以外に移ったら、次の AT終了まで同じモード。
 * 数え方（AT間＝periodSegments ごと）：
 *   - 同じ抽選の結果を見ている推定は1回にまとめる（自信度の一番高い推定。同じなら早い区間）。
 *     同じ抽選＝あいだに BIG・みたまがない区間どうし、または いろは以外が出たあとの区間（AT間の終わりまで）。
 *   - それぞれの観測について、どこから何回の移行抽選を経たか（from・draws）を返す。engine が設定ごとの確率に直す（modeDistribution）。
 *     from＝'start'（AT間の始まりの振り分けから）／'iroha'（前に数えた いろはの推定から）。draws＝あいだの BIG・みたまの数。
 * @returns {{used: {period: object, from: 'start'|'iroha', draws: number}[], merged: number}}
 *   used＝数える観測、merged＝同じ抽選の結果としてまとめた（数えなかった）区間の数
 */
export function modeObservations(machine) {
  const periods = arr(machine?.periods);
  const hits = arr(machine?.hits);
  const segs = periodSegments(machine);
  const used = [];
  let merged = 0;
  let seg = -1;
  let draw = 0; // AT間の始まりから数えた移行抽選の回数
  let group = null; // { items: 区間[], draw, sticky（いろは以外が出た）, from, draws }
  let lastIroha = null; // この AT間で最後に数えた いろはの観測の抽選の位置
  const flush = () => {
    if (!group) return;
    const best = group.items.reduce((a, b) => ((CONF_ORDER[b.mode?.conf] ?? 0) > (CONF_ORDER[a.mode?.conf] ?? 0) ? b : a));
    used.push({ period: best, from: group.from, draws: group.draws });
    merged += group.items.length - 1;
    if (best.mode.m === 'iroha') lastIroha = group.draw;
    group = null;
  };
  periods.forEach((p, i) => {
    if (segs[i].segment !== seg) {
      flush();
      seg = segs[i].segment; draw = 0; lastIroha = null;
    } else {
      // 前の区間の BIG・みたま（同じ AT間なので AT非当選）の数だけ、移行抽選があった
      const prevId = periods[i - 1]?.id;
      const n = hits.filter((h) => h?.periodId === prevId && MODE_DRAW_KINDS.includes(h.kind)).length;
      if (n > 0) {
        draw += n;
        if (group && !group.sticky) flush(); // いろはの観測は、次の抽選で別の観測になる
      }
    }
    const m = p?.mode?.m;
    if (!m || !(m === 'notIroha' || MODE_PROB[m])) return; // 不明・知らない値は数えない
    if (!group) {
      group = lastIroha === null
        ? { items: [], draw, sticky: false, from: 'start', draws: draw }
        : { items: [], draw, sticky: false, from: 'iroha', draws: draw - lastIroha };
    }
    group.items.push(p);
    if (m !== 'iroha') group.sticky = true;
  });
  flush();
  return { used, merged };
}

/**
 * 推定モードの観測1回の、設定ごとの確率 q_s(m)（m は MODE_IDS のうち unknown 以外）。
 * 出発の分布 d（from＝'start' なら AT間の始まりの振り分け MODE_PROB、'iroha' なら いろは）から、
 * いろはのときだけ移行抽選 b（MODE_BONUS_PROB）を draws 回：
 *   P(いろは) ＝ d_いろは × b_いろは^n、P(m) ＝ d_m ＋ d_いろは × b_m × (1 − b_いろは^n) ／ (1 − b_いろは)。いろは以外＝1 − P(いろは)
 * @returns {number[]} 設定1〜6
 */
export function modeDistribution(m, from = 'start', draws = 0) {
  const n = Math.max(0, Math.floor(draws) || 0);
  return [0, 1, 2, 3, 4, 5].map((s) => {
    const dI = from === 'iroha' ? 1 : MODE_PROB.iroha[s];
    const bI = MODE_BONUS_PROB.iroha[s];
    const stay = bI ** n;
    const pIroha = dI * stay;
    if (m === 'iroha') return pIroha;
    if (m === 'notIroha') return 1 - pIroha;
    const dM = from === 'iroha' ? 0 : MODE_PROB[m][s];
    return dM + dI * MODE_BONUS_PROB[m][s] * (n === 0 ? 0 : (1 - stay) / (1 - bI));
  });
}

// ---- 項目ごとの対数尤度 --------------------------------------------------------

/**
 * 項目ごとの対数尤度（重みをかけたもの）を作る。
 * @param {object} machine sanitize 済みの台（足りない部分は空として扱う）
 * @param {object} settings sanitize 済みの設定
 * @param {string[]} warnings 入力の矛盾などの注意を足す
 * @returns {object[]} ITEM_DEFS の順。{id, label, group, columns, used, weight, count, logLik[6], effect61, detail, note}
 */
export function buildItems(machine, settings, warnings = []) {
  const obs = machine?.obs || {};
  const periods = arr(machine?.periods);
  const hits = arr(machine?.hits);
  const ats = arr(machine?.ats);
  const W = settings.weights;
  const opts = eventOptions(settings);
  const items = new Map(ITEM_DEFS.map((d) => [d.id, {
    ...d,
    columns: d.group === 'number' || (d.id === 'atDirect' && settings.atDirectColumn === 'number') ? ['number', 'hint'] : ['hint'],
    used: false, weight: 1, count: 0, logLik: zeros6(), effect61: 0, detail: {}, note: '',
  }]));
  const use = (id, logLik, count) => {
    const it = items.get(id);
    it.logLik = logLik.map((x) => x * it.weight);
    it.used = true;
    it.count = count;
  };

  const totalG = Number.isFinite(obs.totalG) ? obs.totalG : 0;
  const normalG = Number.isFinite(obs.normalG) ? obs.normalG : null;
  if (normalG !== null && totalG > 0 && normalG > totalG) warnings.push('通常時Gが総Gより多くなっています。入力を確認してください');

  // 1. 弱チェリー（分母は総G。設定で通常時G）
  {
    const it = items.get('cherry');
    it.weight = W.cherry;
    const k = nonNegInt(obs.cherry);
    const byNormal = settings.cherryDenominator === 'normal';
    const n = byNormal ? normalG : totalG;
    it.detail = { k, n, denominator: byNormal ? 'normal' : 'total' };
    if (!(n > 0)) {
      it.note = byNormal ? '通常時Gが未入力' : '総Gが未入力';
      if (k > 0) warnings.push(`弱チェリーの分母（${byNormal ? '通常時G' : '総G'}）が未入力です`);
    } else if (k === 0 && !settings.cherryZeroIsData) {
      it.note = '0回は未入力として扱う（数え忘れ対策。設定で変更可）';
    } else if (k > n) {
      it.note = '回数がG数を超えている';
      warnings.push('弱チェリーの回数がG数を超えています。入力を確認してください');
    } else {
      use('cherry', binomialLogLik(k, n, CHERRY_WEAK_DENOM.map((x) => 1 / x)), k);
      if (n >= 1000 && k / n < 1 / 100) warnings.push(`弱チェリーが 1/${(n / Math.max(k, 1)).toFixed(0)} と少なすぎます。数え始める前のG数が入っていませんか`);
    }
  }

  // 2. スイカ→CZ（さな推定の区間は除外）
  {
    const it = items.get('suikaCz');
    it.weight = W.czSuika;
    let n = 0; let k = 0; let exN = 0; let exK = 0;
    for (const p of periods) {
      const s = nonNegInt(p?.suika); const c = nonNegInt(p?.suikaCz);
      if (settings.excludeSanaSuika && p?.mode?.m === 'sana') { exN += s; exK += c; } else { n += s; k += c; }
    }
    it.detail = { n, k, excludedSuika: exN, excludedCz: exK };
    if (n === 0 && k === 0) {
      it.note = exN + exK > 0 ? 'さな推定の区間だけなので除外' : 'スイカ0回';
    } else if (k > n) {
      it.note = 'CZ回数がスイカ回数を超えている';
      warnings.push('スイカ→CZ の回数がスイカの回数を超えています。入力を確認してください');
    } else {
      use('suikaCz', binomialLogLik(k, n, SUIKA_CZ_PCT.map((x) => x / 100)), k);
      if (n >= 10 && k / n >= 0.45) warnings.push(`スイカ→CZ率が ${(100 * k / n).toFixed(0)}% と高すぎます。さなモードの区間が入っていませんか`);
    }
  }

  // 3. ボーナス・AT初当たり（通常時Gが入っているときだけ）
  {
    const c = countFirstHits(machine);
    for (const [id, k, denom, w, skip] of [
      ['bonus', c.bonus, BONUS_DENOM, W.bonus, settings.firstHitUse === 'at'],
      ['at', c.at, AT_DENOM, W.at, settings.firstHitUse === 'bonus'],
    ]) {
      const it = items.get(id);
      it.weight = w;
      it.detail = { k, n: normalG, recorded: id === 'bonus' ? c.bonusRecorded : c.atRecorded, adjust: id === 'bonus' ? c.bonusAdjust : c.atAdjust };
      if (skip) it.note = '設定で外している（どちらか一方だけ使う）';
      else if (!(normalG > 0)) it.note = '通常時Gが未入力（入れたときだけ計算する）';
      else if (k > normalG) { it.note = '回数がG数を超えている'; warnings.push(`${it.label}の回数が通常時Gを超えています`); }
      else use(id, binomialLogLik(k, normalG, denom.map((x) => 1 / x)), k);
    }
    if (normalG >= 1000 && c.bonus === 0 && c.at === 0) {
      warnings.push(`通常時G ${normalG}G で当たりが0回です。打つ前の当たりは「補正」に入れましたか`);
    }
  }

  // 4. エピボのキャラ（多項。黒江チャレンジ経由・いろは・ういは除外）
  {
    const it = items.get('episode');
    it.weight = W.episode;
    const counts = Object.fromEntries(EPISODE_CHARAS.map((c) => [c, 0]));
    let excluded = 0; let unknown = 0;
    for (const h of hits) {
      if (h?.kind !== 'epi') continue;
      const ch = h.detail?.chara;
      if (!ch) unknown++;
      else if (h.detail.kuroeChallenge === true || ch === 'iroha' || ch === 'ui') excluded++;
      else if (EPISODE_CHARAS.includes(ch)) counts[ch]++;
      else unknown++;
    }
    const n = Object.values(counts).reduce((a, b) => a + b, 0);
    it.detail = { counts, excluded, unknown };
    if (n === 0) it.note = 'キャラの入ったエピボがない';
    else {
      const ll = zeros6();
      for (const c of EPISODE_CHARAS) for (let s = 0; s < 6; s++) ll[s] += counts[c] * Math.log(EPISODE_PROB[c][s]);
      use('episode', ll, n);
    }
  }

  // 5. みたま発展（レベル2・3）→ AT当選（調整屋・発展なし・その他は除外）
  {
    const it = items.get('mitama');
    it.weight = W.mitama;
    const ll = zeros6();
    let n = 0; let k = 0; let pending = 0;
    for (const h of hits) {
      if (h?.kind !== 'mitama') continue;
      const lv = h.detail?.hatten;
      if (lv !== 'lv2' && lv !== 'lv3') continue;
      if (typeof h.at !== 'boolean') { pending++; continue; }
      const p = MITAMA_AT_PCT[lv];
      for (let s = 0; s < 6; s++) ll[s] += Math.log(h.at ? p[s] / 100 : 1 - p[s] / 100);
      n++; if (h.at) k++;
    }
    it.detail = { n, k, pending };
    if (n === 0) it.note = pending ? 'AT当選の有無が未入力' : 'レベル2・3の発展がない';
    else use('mitama', ll, n);
  }

  // 6. 推定モード（移行抽選1回につき1回。柔らかい証拠 L = c·q_s(m) + (1−c)·q̄(m)）
  {
    const it = items.get('mode');
    it.weight = W.mode;
    const ll = zeros6();
    const counted = modeObservations(machine);
    for (const { period: p, from, draws } of counted.used) {
      const q = modeDistribution(p.mode.m, from, draws);
      const c = settings.modeConf[p.mode.conf] ?? settings.modeConf.low;
      const qbar = q.reduce((a, b) => a + b, 0) / 6;
      for (let s = 0; s < 6; s++) ll[s] += Math.log(c * q[s] + (1 - c) * qbar);
    }
    const n = counted.used.length;
    it.detail = { n, merged: counted.merged };
    if (n === 0) it.note = '推定モードの入った区間がない';
    else use('mode', ll, n);
  }

  // 7〜12. 示唆（尤度ベクトル。重みなし。経験尤度は events で ^w 済み）
  const addVectors = (id, vectors) => {
    const it = items.get(id);
    const ll = zeros6();
    let n = 0;
    for (const v of vectors) {
      if (!v) continue;
      for (let s = 0; s < 6; s++) ll[s] += Math.log(v[s]);
      n++;
    }
    it.detail = { n };
    if (n === 0) it.note = '入力なし';
    else use(id, ll, n);
  };
  addVectors('bigEnd', hits.filter((h) => h?.kind === 'big' && h.detail?.endScreen).map((h) => bigEndVector(h.detail.endScreen, opts)));
  addVectors('atEnd', ats.filter((a) => a?.endScreen).map((a) => atEndVector(a.endScreen, opts)));
  addVectors('plate', ats.filter((a) => a?.plate).map((a) => plateVector(a.plate, opts)));
  addVectors('card', ats.flatMap((a) => arr(a?.cards)).map((c) => cardVector(c, opts)));
  addVectors('story', ats.flatMap((a) => arr(a?.stories)).filter((s) => Array.isArray(s) && s.length > 0).map((s) => storyVector(s, opts)));
  addVectors('charaIntro', ats.flatMap((a) => arr(a?.charaIntro)).map((n) => charaIntroVector(n, opts)));

  // 13. AT直撃（本人の実践値。通常時Gが入っているときだけ。朝一区間の直撃は既定で外す）
  {
    const it = items.get('atDirect');
    it.weight = W.atDirect;
    const morningIds = new Set(periodSegments(machine).filter((p) => p.morning).map((p) => p.id));
    let k = 0; let morning = 0;
    for (const h of hits) {
      if (h?.kind !== 'atDirect') continue;
      if (!settings.atDirectMorning && morningIds.has(h.periodId)) morning++;
      else k++;
    }
    it.detail = { k, n: normalG, morningExcluded: morning, rate: [...settings.atDirectRate] };
    if (!(normalG > 0)) it.note = '通常時Gが未入力（入れたときだけ計算する）';
    else if (k > normalG) { it.note = '回数がG数を超えている'; warnings.push('AT直撃の回数が通常時Gを超えています'); }
    else use('atDirect', binomialLogLik(k, normalG, settings.atDirectRate.map((x) => 1 / x)), k);
  }

  // 14. 当選pt台（100〜299pt台で当たったかの2択。0台・900台・天井は中立）
  // CZ・強チェリー・チャンス目で当たったとき（pt＝そのときのpt台）は、規定ptにまだ届いていない。
  // 300〜800pt台なら「規定ptは100〜299pt台ではなかった」＝それ以外（late）と同じに数える。0〜200台・900台・天井は中立
  // （2026-12-05 ユーザー案。それより前の pt台では当たらなかった、と分かる）
  {
    const it = items.get('pt');
    const { low, high, w } = settings.ptEarly;
    it.weight = w;
    let early = 0; let late = 0; let neutral = 0; let rareLate = 0; let rareNeutral = 0;
    for (const h of hits) {
      if (h?.pt === null || h?.pt === undefined) continue;
      if (EARLY_VIA.includes(h.via)) {
        if (LATE_PT.includes(h.pt)) { late++; rareLate++; } else rareNeutral++;
      } else if (EARLY_PT.includes(h.pt)) early++;
      else if (LATE_PT.includes(h.pt)) late++;
      else neutral++;
    }
    it.detail = { early, late, neutral, rareLate, rareNeutral };
    if (early + late === 0) it.note = neutral + rareNeutral ? '中立の pt台だけ（0台・900台・天井、レア役・CZの300pt台未満）' : '入力なし';
    else {
      const pe = [low, low, low, high, high, high];
      use('pt', pe.map((p) => early * Math.log(p) + late * Math.log(1 - p)), early + late);
    }
  }

  const out = [...items.values()];
  for (const it of out) it.effect61 = it.logLik[5] - it.logLik[0];
  return out;
}

// ---- 結果 ----------------------------------------------------------------------

/**
 * 判別の結果を計算する（画面はこれを呼ぶだけ）。例外を投げない。
 * @param {object} machine 台（storage の machines の1つ）
 * @param {object} settings 設定（storage の settings。足りない・壊れた値は既定値で補う）
 * @returns {{
 *   specVersion: string,
 *   prior: number[],
 *   columns: Record<'number'|'hint', {label:string, posterior:number[], posteriorUniform:number[],
 *     summary:{atLeast3:number, atLeast4:number, atLeast5:number, six:number, payout:number},
 *     summaryUniform:{atLeast3:number, atLeast4:number, atLeast5:number, six:number, payout:number},
 *     logLik:number[], effect61:number}>,
 *   items: object[],
 *   groups: {id:string, label:string, effect61:number, items:string[]}[],
 *   warnings: string[],
 * }}
 */
export function computeResult(machine, settings) {
  const warnings = [];
  const st = sanitizeSettings(settings ?? {}, []);
  const items = buildItems(machine, st, warnings);
  const prior = normalizePrior(st.prior);
  const logPrior = prior.map((p) => (p > 0 ? Math.log(p) : -Infinity));
  const columns = {};
  for (const col of COLUMNS) {
    const total = zeros6();
    for (const it of items) {
      if (!it.used || !it.columns.includes(col)) continue;
      for (let s = 0; s < 6; s++) total[s] += it.logLik[s];
    }
    const posterior = normalizeLog(total.map((x, i) => x + logPrior[i]));
    const posteriorUniform = normalizeLog(total);
    columns[col] = {
      label: COLUMN_LABELS[col],
      posterior,
      posteriorUniform,
      summary: summarize(posterior),
      summaryUniform: summarize(posteriorUniform),
      judge: judgeLabel(posterior, st.judge),
      logLik: total,
      effect61: total[5] - total[0],
    };
  }
  const groups = Object.keys(GROUP_LABELS).map((g) => {
    const its = items.filter((it) => it.group === g);
    return { id: g, label: GROUP_LABELS[g], effect61: its.filter((it) => it.used).reduce((a, it) => a + it.effect61, 0), items: its.map((it) => it.id) };
  });
  return { specVersion: SPEC_VERSION, prior, columns, items, groups, warnings };
}

function arr(x) { return Array.isArray(x) ? x : []; }
function nonNegInt(x) { return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0; }
function clamp01(x) { return Math.min(1, Math.max(0, x)); }
