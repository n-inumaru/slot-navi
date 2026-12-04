// 画面に出す名前（データの値 → 日本語）。計算には使わない。

export const KIND_LABELS = Object.freeze({ big: 'BIG', mitama: 'みたま', epi: 'エピボ', atDirect: 'AT直撃' });
/** AT の契機。cz は前の版の記録だけ（CZ はボーナスにつながる。2026-12-05） */
export const TRIGGER_LABELS = Object.freeze({ bonus: 'ボーナス経由', cz: 'CZ経由（旧い記録）', direct: 'AT直撃', return: '引き戻し' });
/** 当たりの当選契機 */
export const VIA_LABELS = Object.freeze({ pt: '規定pt', cz: 'CZ', strongCherry: '強チェリー', chance: 'チャンス目' });
export const MODE_LABELS = Object.freeze({
  iroha: 'いろは', notIroha: 'いろは以外', yachiyo: 'やちよ', tsuruno: '鶴乃', sana: 'さな', felicia: 'フェリシア', kuroe: '黒江', unknown: '不明',
});
export const CONF_LABELS = Object.freeze({ high: '高', mid: '中', low: '低' });
export const CONF_SUBS = Object.freeze({ high: 'キャラのアイキャッチ', mid: 'マグカップなど', low: '推測' });
export const HATTEN_LABELS = Object.freeze({ lv2: 'レベル2', lv3: 'レベル3', chousei: '調整屋', none: '発展なし', other: 'その他' });
export const HATTEN_SUBS = Object.freeze({ lv2: 'ウワサ発展', lv3: 'ウワサ発展', chousei: '設定差なし', none: '設定差なし', other: '記録だけ' });
export const EPI_LABELS = Object.freeze({
  yachiyo: 'やちよ', tsuruno: '鶴乃', sana: 'さな', felicia: 'フェリシア', kuroe: '黒江', iroha: 'いろは', ui: 'うい',
});
export const EPI_SUBS = Object.freeze({ iroha: 'ドッペル（集計外）', ui: 'フリーズ（集計外）' });

/** 当選pt台の表示（950＝天井、null＝不明） */
export const ptLabel = (pt) => (pt === null || pt === undefined ? 'pt不明' : pt === 950 ? '天井' : `${pt}pt台`);
export const ptShort = (pt) => (pt === null || pt === undefined ? '不明' : pt === 950 ? '天井' : `${pt}台`);

/** 当たりの契機と pt台（例：「200pt台」「強チェリー・400pt台」）。規定pt・契機不明は pt台だけ */
export const hitLabel = (h) => (h?.via && h.via !== 'pt' ? `${VIA_LABELS[h.via]}・${ptLabel(h.pt)}` : ptLabel(h?.pt));
