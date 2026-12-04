// 画面の共通部品：シート（下から出る画面）、確認ダイアログ、数字キー、トースト（元に戻す つき）、表示の小道具
// 計算はしない（計算は engine.js）。

import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const byId = (id) => document.getElementById(id);

// ---- 表示の小道具 ------------------------------------------------------------

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 1234 → "1,234" */
export const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('ja-JP') : '—');

/** 0.684 → "68%"（0.5%未満は "<1%"、99.5%以上で100%未満は ">99%"） */
export function pct(p, digits = 0) {
  if (!Number.isFinite(p)) return '—';
  if (digits === 0 && p > 0 && p < 0.005) return '<1%';
  if (digits === 0 && p >= 0.995 && p < 1) return '>99%';
  return `${(p * 100).toFixed(digits)}%`;
}

/** 分母 → "1/53.7"（100以上は整数） */
export const denom = (x) => (Number.isFinite(x) && x > 0 ? `1/${x >= 100 ? x.toFixed(0) : x.toFixed(1)}` : '—');

/** 全角の数字・記号を半角にして数にする。空なら null、数でなければ NaN */
export function parseNum(text) {
  const t = String(text ?? '')
    .replace(/[０-９．－，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[ー−‐]/g, '-')
    .replace(/[,\s]/g, '');
  if (t === '') return null;
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : NaN;
}

/** 時刻 "2026-12-05T10:30:00" → "10:30" */
export const hhmm = (iso) => (typeof iso === 'string' && iso.length >= 16 ? iso.slice(11, 16) : '');

/** 振動（Android のみ。対応していなければ何もしない） */
export function buzz(ms = 12) {
  try { navigator.vibrate?.(ms); } catch { /* 何もしない */ }
}

// ---- ダイアログの準備 -----------------------------------------------------------

let sheetCloseCb = null;

export function setupDialogs() {
  const sheet = byId('sheet');
  // 背景（シートの外）をタップしたら閉じる
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) closeSheet();
  });
  // 戻るボタン・Esc で閉じたとき
  sheet.addEventListener('close', () => {
    if (sheet.open) return; // すぐ開き直した
    const cb = sheetCloseCb;
    sheetCloseCb = null;
    sheet.innerHTML = '';
    cb?.();
  });
  trackKeyboard();
  // シートの入力欄を押したら、キーボードの上に見えるようにする
  sheet.addEventListener('focusin', (e) => {
    if (e.target.matches('input, textarea, select')) {
      setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
    }
  });
}

/**
 * キーボードの高さを CSS の変数 --kb（px）に入れる。シートは、この高さだけ持ち上がる（style.css の .sheet）。
 * Android の Chrome・iPhone の Safari は、キーボードが出ても画面の高さが変わらず、見える範囲（visualViewport）だけが小さくなる。
 * 画面の高さも一緒に縮む環境では、差が0になるので、二重に持ち上げることはない（完済ナビと同じ考え方）。
 */
function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  let frame = 0;
  const update = () => {
    frame = 0;
    const raw = vv.scale > 1.01 ? 0 : document.documentElement.clientHeight - vv.height - vv.offsetTop;
    const kb = raw > 100 ? Math.round(raw) : 0; // 100px 以下の差（アドレスバーの出入りなど）は、キーボードではない
    document.documentElement.style.setProperty('--kb', `${kb}px`);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
}

/**
 * 入力欄の Enter：保存せずに、キーボードを閉じるだけにする（Enter を押すたびに画面が動くのを防ぐ）。
 * 保存は「決定」「保存」のボタンだけ。日本語の変換中の Enter（文字の確定）は、そのまま通す。完済ナビの calmEnter と同じ。
 */
export function calmEnter(root) {
  for (const input of $$('input', root)) {
    if (input.type !== 'checkbox' && input.type !== 'file') input.setAttribute('enterkeyhint', 'done');
  }
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox') return;
    e.preventDefault();
    e.target.blur();
  });
}

// ---- シート ---------------------------------------------------------------------

/**
 * シートを開く（開いていれば中身を入れ替える）。
 * @param {string} html
 * @param {() => void} [onClose] 閉じたときに1回だけ呼ぶ（入れ替えたときも呼ぶ）
 */
export function openSheet(html, onClose) {
  const dlg = byId('sheet');
  const prev = sheetCloseCb;
  sheetCloseCb = onClose || null;
  dlg.innerHTML = `<div class="sheet-inner">${html}</div>`;
  if (!dlg.open) dlg.showModal();
  else dlg.querySelector('.sheet-inner').scrollTop = 0;
  prev?.();
  return dlg;
}

/** シートの中身だけ描き直す（スクロール位置はそのまま） */
export function updateSheet(html) {
  const inner = $('#sheet .sheet-inner');
  if (!inner) return;
  const top = inner.scrollTop;
  inner.innerHTML = html;
  inner.scrollTop = top;
}

export function closeSheet() {
  const dlg = byId('sheet');
  if (!dlg.open) return;
  const cb = sheetCloseCb;
  sheetCloseCb = null;
  dlg.close();
  dlg.innerHTML = '';
  cb?.();
}

export const sheetIsOpen = () => byId('sheet').open;

/** シートの見出し（タイトルと閉じるボタン） */
export const sheetHead = (title, sub = '') => `
  <div class="sheet-handle" aria-hidden="true"></div>
  <div class="sheet-head">
    <div><h2 id="sheet-title">${esc(title)}</h2>${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ''}</div>
    <button type="button" class="icon-btn" data-action="close-sheet" aria-label="閉じる">${icon('close')}</button>
  </div>`;

// ---- 確認ダイアログ ----------------------------------------------------------------

/** @returns {Promise<boolean>} */
export function confirmDialog({ title, message = '', html = '', okLabel = 'OK', cancelLabel = 'やめる', danger = false }) {
  return new Promise((resolve) => {
    const dlg = byId('modal');
    dlg.innerHTML = `
      <h2 class="modal-title">${esc(title)}</h2>
      ${message ? `<p class="modal-text">${esc(message)}</p>` : ''}
      ${html}
      <div class="modal-actions">
        ${cancelLabel ? `<button type="button" class="btn" data-answer="no">${esc(cancelLabel)}</button>` : ''}
        <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-answer="yes">${esc(okLabel)}</button>
      </div>`;
    let answered = false;
    const finish = (v) => {
      if (answered) return;
      answered = true;
      dlg.removeEventListener('click', onClick);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const onClick = (e) => {
      const b = e.target.closest('[data-answer]');
      if (b) finish(b.dataset.answer === 'yes');
      else if (e.target === dlg) finish(false);
    };
    const onClose = () => { if (!dlg.open) finish(false); };
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}

export const alertDialog = (opts) => confirmDialog({ ...opts, cancelLabel: '' });

// ---- トースト（元に戻す つき）--------------------------------------------------------

let toastSeq = 0;
let toastAction = null;

/**
 * 画面の下に短いお知らせを出す。undo を渡すと［元に戻す］ボタンが付く。
 * @param {string} text
 * @param {{undo?: () => void, ms?: number}} [opts]
 */
export function toast(text, { undo = null, ms = undo ? 4000 : 2400 } = {}) {
  const el = byId('toast');
  const seq = ++toastSeq;
  el.querySelector('.toast-text').textContent = text;
  const btn = el.querySelector('.toast-btn');
  btn.hidden = !undo;
  toastAction = undo;
  el.classList.remove('show');
  try {
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover(); // シートより手前に出す
  } catch { /* popover 非対応 */ }
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    if (seq !== toastSeq) return;
    hideToast();
  }, ms);
}

export function hideToast() {
  const el = byId('toast');
  el.classList.remove('show');
  toastAction = null;
  setTimeout(() => {
    try { if (!el.classList.contains('show') && el.matches(':popover-open')) el.hidePopover(); } catch { /* 何もしない */ }
  }, 250);
}

export function setupToast() {
  byId('toast').querySelector('.toast-btn').addEventListener('click', () => {
    const fn = toastAction;
    hideToast();
    fn?.();
  });
}

// ---- 数字キー（キーボードを出さずに数を入れる）---------------------------------------

/** 数字キーの HTML。押されたキーは data-np に入っている */
export const numpadKeys = () => `
  <div class="numpad" role="group" aria-label="数字キー">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="np-key" data-np="${n}">${n}</button>`).join('')}
    <button type="button" class="np-key np-sub" data-np="clear">クリア</button>
    <button type="button" class="np-key" data-np="0">0</button>
    <button type="button" class="np-key np-sub" data-np="back" aria-label="1文字消す">${icon('back')}</button>
  </div>`;

/** 数字キーの入力：今の文字列にキーを1つ当てる（最大 maxDigits 桁） */
export function applyNumpadKey(text, key, maxDigits = 7) {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  if (!/^\d$/.test(key)) return text;
  if (text === '0') return key;
  return text.length >= maxDigits ? text : text + key;
}

/**
 * 数を聞くシート（数字キー）。
 * @param {{title:string, sub?:string, value?:number|null, unit?:string, max?:number, allowEmpty?:boolean, emptyLabel?:string, hint?:string, okLabel?:string}} o
 * @returns {Promise<number|null|undefined>} 数／null（未入力にする）／undefined（やめた）
 */
export function askNumber(o) {
  return new Promise((resolve) => {
    let text = Number.isFinite(o.value) ? String(Math.round(o.value)) : '';
    let done = false;
    const max = o.max ?? 999999;
    const finish = (v) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      if (v !== undefined) closeSheet();
      resolve(v);
    };
    const paint = () => {
      const out = $('#np-value');
      if (!out) return;
      out.textContent = text === '' ? '—' : Number(text).toLocaleString('ja-JP');
      const n = text === '' ? null : Number(text);
      const err = n !== null && n > max ? `${max.toLocaleString('ja-JP')}${o.unit || ''}までです` : '';
      $('#np-err').textContent = err;
      $('#np-ok').disabled = !!err || (text === '' && !o.allowEmpty);
    };
    const press = (k) => { text = applyNumpadKey(text, k, String(max).length + 1); paint(); };
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
    };
    openSheet(`
      ${sheetHead(o.title, o.sub || '')}
      <div class="np-display"><output id="np-value" aria-live="polite"></output><span class="np-unit">${esc(o.unit || '')}</span></div>
      <p class="field-error center" id="np-err" role="alert"></p>
      ${o.hint ? `<p class="hint center">${esc(o.hint)}</p>` : ''}
      ${numpadKeys()}
      <div class="sheet-actions">
        ${o.allowEmpty ? `<button type="button" class="btn" data-np-act="empty">${esc(o.emptyLabel || '未入力にする')}</button>` : ''}
        <button type="button" class="btn btn-primary" id="np-ok" data-np-act="ok">${esc(o.okLabel || '決定')}</button>
      </div>`, () => finish(undefined));
    const dlg = byId('sheet');
    const onClick = (e) => {
      const k = e.target.closest('[data-np]');
      if (k) { press(k.dataset.np); return; }
      const a = e.target.closest('[data-np-act]');
      if (!a) return;
      if (a.dataset.npAct === 'empty') finish(null);
      else if (a.dataset.npAct === 'ok' && !$('#np-ok').disabled) finish(text === '' ? null : Number(text));
    };
    dlg.querySelector('.sheet-inner').addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    paint();
  });
}

/**
 * 文字を聞くシート（台の名前など。キーボードが出る。autofocus しない）
 * @returns {Promise<string|undefined>}
 */
export function askText({ title, label, value = '', maxLength = 40, placeholder = '', okLabel = '決定', hint = '' }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (v !== undefined) closeSheet();
      resolve(v);
    };
    openSheet(`
      ${sheetHead(title)}
      <form class="form" id="ask-text-form" novalidate>
        <label class="field">
          <span class="field-label">${esc(label)}</span>
          <input class="input" id="ask-text" type="text" maxlength="${maxLength}" autocomplete="off" value="${esc(value)}" placeholder="${esc(placeholder)}">
          <span class="field-error" id="ask-text-err" role="alert"></span>
        </label>
        ${hint ? `<p class="hint">${esc(hint)}</p>` : ''}
        <div class="sheet-actions"><button type="submit" class="btn btn-primary">${esc(okLabel)}</button></div>
      </form>`, () => finish(undefined));
    const form = $('#ask-text-form');
    calmEnter(form);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#ask-text').value.trim();
      if (!v) { $('#ask-text-err').textContent = '入れてください'; return; }
      finish(v.slice(0, maxLength));
    });
  });
}

// ---- 選択ボタン ------------------------------------------------------------------

/**
 * 並んだ選択ボタン（押されているものは aria-pressed="true"）
 * @param {string} action data-action の名前
 * @param {{v:string|number, label:string, sub?:string}[]} options
 * @param {string|number|null} current
 * @param {string} [cls] 並べ方のクラス（cols-2 / cols-3 / cols-4 など）
 */
export function choiceButtons(action, options, current, cls = 'cols-3', extra = '') {
  return `<div class="choices ${cls}">${options.map((o) => `
    <button type="button" class="choice" data-action="${action}" data-v="${esc(o.v)}" aria-pressed="${String(o.v) === String(current)}" ${extra}>
      <span class="choice-label">${esc(o.label)}</span>${o.sub ? `<span class="choice-sub">${esc(o.sub)}</span>` : ''}
    </button>`).join('')}</div>`;
}

/** オン／オフのスイッチ（ボタン。aria-pressed） */
export const toggleButton = (action, on, label, sub = '') => `
  <button type="button" class="toggle" data-action="${action}" aria-pressed="${on ? 'true' : 'false'}">
    <span class="toggle-text"><span class="toggle-label">${esc(label)}</span>${sub ? `<span class="toggle-sub">${esc(sub)}</span>` : ''}</span>
    <span class="toggle-switch" aria-hidden="true"></span>
  </button>`;
