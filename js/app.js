// ナビレコ：画面の組み立てと操作（タブの切り替え・台の一覧・元に戻す・保存・バックアップ）
// 計算は engine.js の computeResult を呼ぶだけ（計算を画面に書かない）。保存は storage.js（キー slotnavi:v1）。
// ファイルを変えたら、APP_VERSION と sw.js の VERSION を同じ値に上げる。

import {
  loadData, saveData, sanitize, createMachine, createInitialData, duplicateMachine, nextId, exportBackup, importBackup,
  STORAGE_KEY,
} from './storage.js';
import { computeResult } from './engine.js';
import {
  $, esc, pct, fmtInt, setupDialogs, setupToast, toast, openSheet, closeSheet, updateSheet, sheetHead, confirmDialog,
  alertDialog, askText, choiceButtons,
} from './ui.js';
import { icon, fillIcons } from './icons.js';
import * as totalView from './view-total.js';
import * as normalView from './view-normal.js';
import * as bonusView from './view-bonus.js';
import * as atView from './view-at.js';
import * as resultView from './view-result.js';
import { actions as settingsActions } from './view-settings.js';

export const APP_VERSION = '0.4.0';

const TABS = ['total', 'normal', 'bonus', 'at', 'result'];
const VIEWS = { total: totalView, normal: normalView, bonus: bonusView, at: atView, result: resultView };
const TAB_KEY = 'slotnavi:tab'; // 最後に開いていたタブ（保存キーは必ず slotnavi: から）
const WAKE_KEY = 'slotnavi:wake'; // 画面を点けたままにする（端末ごと。'1'＝オン）
const UNDO_MAX = 60;

let data;
let tab = 'total';
const undoStack = [];
let machineSort = 'created';

const currentMachine = (d = data) => d.machines.find((m) => m.id === d.currentId) || d.machines[0];

// ---- 画面を点けたまま（Screen Wake Lock。フェーズ4）-------------------------------------
// アプリが前に出ているあいだだけ効く（ほかのアプリに切り替えると、ブラウザが自動で外す）。戻ってきたら取り直す。

const wake = {
  supported: typeof navigator !== 'undefined' && 'wakeLock' in navigator,
  on: false,
  lock: null,
  async acquire() {
    if (!this.supported || !this.on || this.lock || document.visibilityState !== 'visible') return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      this.lock = lock;
      lock.addEventListener('release', () => { if (this.lock === lock) this.lock = null; });
    } catch {
      this.lock = null; // 電池の節約モードなどで断られたときは、何もしない（次に押したとき・戻ってきたときにまた試す）
    }
  },
  async set(on) {
    this.on = !!on;
    try { localStorage.setItem(WAKE_KEY, this.on ? '1' : '0'); } catch { /* 保存できなくても続ける */ }
    if (this.on) {
      await this.acquire();
      toast('画面を点けたままにします（このアプリを開いているあいだ）');
    } else {
      const lock = this.lock;
      this.lock = null;
      try { await lock?.release(); } catch { /* 何もしない */ }
      toast('画面を点けたままにするのをやめました');
    }
  },
};

function ctx() {
  const m = currentMachine();
  return {
    data, m, settings: data.settings, result: computeResult(m, data.settings), appVersion: APP_VERSION,
    commit, render, replaceData,
    wake: { supported: wake.supported, on: wake.on, set: (on) => wake.set(on) },
    fresh: ctx, // 保存したあとの新しい ctx（開いているシートを描き直すとき）
  };
}

// ---- 保存と元に戻す ------------------------------------------------------------

/**
 * データを変える。fn(下書きのデータ, 下書きの今の台) が台を返したら、今の台をそれに入れ替える。false なら何もしない。
 * 変えたら保存し、［元に戻す］つきのお知らせを出す。
 */
function commit(fn, message) {
  const before = JSON.stringify(data);
  const draft = JSON.parse(before);
  const m = currentMachine(draft);
  const res = fn(draft, m);
  if (res === false) return false;
  if (res && typeof res === 'object' && res !== draft && res !== m) {
    const i = draft.machines.indexOf(m);
    if (i >= 0) draft.machines[i] = res;
  }
  const next = sanitize(draft).data;
  if (JSON.stringify(next) === before) { render(); return false; }
  pushUndo(before);
  data = next;
  persist(message);
  return true;
}

/** データを丸ごと入れ替える（読み込み・全削除）。元に戻せる */
function replaceData(next, message) {
  pushUndo(JSON.stringify(data));
  data = sanitize(next).data;
  persist(message);
}

function pushUndo(text) {
  undoStack.push(text);
  if (undoStack.length > UNDO_MAX) undoStack.shift();
}

function persist(message) {
  const r = saveData(data);
  render();
  if (!r.ok) toast(r.error, { ms: 5000 });
  else if (message) toast(message, { undo });
}

function undo() {
  const prev = undoStack.pop();
  if (!prev) return;
  closeSheet();
  data = sanitize(JSON.parse(prev)).data;
  const r = saveData(data);
  render();
  toast(r.ok ? '元に戻しました' : r.error);
}

// ---- 描画 ---------------------------------------------------------------------

function minibarHtml(r) {
  const row = (c) => `<span class="mb-row">
    <span class="mb-name">${esc(c.label)}</span>
    <span class="mb-v">設定3以上 <b>${pct(c.summary.atLeast3)}</b></span>
    <span class="mb-v">機械割 <b>${c.summary.payout.toFixed(1)}%</b></span>
    <span class="mb-judge j-${c.judge.id}">${esc(c.judge.label)}</span></span>`;
  return row(r.columns.number) + row(r.columns.hint);
}

function render() {
  const c = ctx();
  $('#machine-name').textContent = c.m.label;
  $('#minibar').innerHTML = minibarHtml(c.result);
  $('#undo-btn').disabled = undoStack.length === 0;
  for (const b of document.querySelectorAll('.tabbar [data-tab]')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  document.body.dataset.tab = tab;
  $('#view').innerHTML = VIEWS[tab].render(c);
}

function setTab(next) {
  if (!TABS.includes(next)) return;
  const changed = next !== tab;
  tab = next;
  try { localStorage.setItem(TAB_KEY, tab); } catch { /* 保存できなくても続ける */ }
  render();
  if (changed) window.scrollTo(0, 0);
}

// ---- 台の一覧 ------------------------------------------------------------------

function machinesHtml() {
  const rows = data.machines.map((m, i) => ({ m, i, r: computeResult(m, data.settings) }));
  if (machineSort === 'number') rows.sort((a, b) => b.r.columns.number.summary.atLeast3 - a.r.columns.number.summary.atLeast3 || a.i - b.i);
  if (machineSort === 'hint') rows.sort((a, b) => b.r.columns.hint.summary.atLeast3 - a.r.columns.hint.summary.atLeast3 || a.i - b.i);
  return `
    ${sheetHead('台の一覧', `${data.machines.length}台`)}
    <p class="field-label">並べ方</p>
    ${choiceButtons('m-sort', [{ v: 'created', label: '作った順' }, { v: 'number', label: '設定3以上', sub: '数字のみ' }, { v: 'hint', label: '設定3以上', sub: '示唆込み' }], machineSort, 'cols-3')}
    <ul class="rows mt-12" id="machine-list">${rows.map(({ m, r }) => `
      <li class="m-row ${m.id === data.currentId ? 'is-current' : ''}">
        <button type="button" class="row" data-action="m-select" data-id="${esc(m.id)}">
          <span class="row-main"><span class="row-title">${esc(m.label)}</span>${m.id === data.currentId ? '<span class="badge badge-current">表示中</span>' : ''}</span>
          <span class="row-sub">総G ${fmtInt(m.obs.totalG)}・設定3以上 数字 ${pct(r.columns.number.summary.atLeast3)}／示唆 ${pct(r.columns.hint.summary.atLeast3)}</span>
        </button>
        <button type="button" class="icon-btn" data-action="m-more" data-id="${esc(m.id)}" aria-label="${esc(m.label)}の操作">${icon('more')}</button>
      </li>`).join('')}</ul>
    <button type="button" class="btn btn-primary btn-block mt-12" data-action="m-add">${icon('plus')}台を追加</button>
    <p class="hint">友達と台を比べるときは「設定3以上」の順に並べられます。</p>`;
}

function openMachines() { openSheet(machinesHtml()); }

function machineMenuHtml(m) {
  return `
    ${sheetHead(m.label, `総G ${fmtInt(m.obs.totalG)}・当たり ${m.hits.length}件`)}
    <div class="menu">
      <button type="button" class="btn btn-block" data-action="m-select" data-id="${esc(m.id)}">この台を表示する</button>
      <button type="button" class="btn btn-block" data-action="m-rename" data-id="${esc(m.id)}">名前を変える</button>
      <button type="button" class="btn btn-block" data-action="m-dup" data-id="${esc(m.id)}">複製する</button>
      <button type="button" class="btn btn-danger btn-block" data-action="m-delete" data-id="${esc(m.id)}">${icon('trash')}削除する</button>
      <button type="button" class="btn btn-block btn-ghost" data-action="open-machines">一覧に戻る</button>
    </div>`;
}

// ---- バックアップ ---------------------------------------------------------------

function downloadBackup() {
  const { filename, text } = exportBackup(data);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  toast(`書き出しました：${filename}`);
}

async function shareBackup() {
  const { filename, text } = exportBackup(data);
  const file = new File([text], filename, { type: 'application/json' });
  if (!navigator.canShare?.({ files: [file] })) {
    toast('この端末では共有で送れません。「書き出す」を使ってください', { ms: 4000 });
    return;
  }
  try {
    await navigator.share({ files: [file], title: 'ナビレコのバックアップ' });
  } catch (e) {
    if (e?.name !== 'AbortError') toast('共有できませんでした');
  }
}

async function importFromFile(file) {
  if (!file) return;
  let text;
  try {
    text = await file.text();
  } catch {
    await alertDialog({ title: '読み込めませんでした', message: 'ファイルを開けません' });
    return;
  }
  const r = importBackup(text);
  if (!r.ok) {
    await alertDialog({ title: '読み込めませんでした', message: r.error });
    return;
  }
  const ok = await confirmDialog({
    title: 'バックアップを読み込みますか？',
    message: `台 ${r.data.machines.length}台のデータで、今のデータ（台 ${data.machines.length}台）を置き換えます。読み込んだすぐあとなら「元に戻す」で戻せます。`,
    okLabel: '置き換える', danger: true,
  });
  if (!ok) return;
  closeSheet();
  replaceData(r.data, `読み込みました（台 ${r.data.machines.length}台${r.warnings.length ? `・直した所 ${r.warnings.length}件` : ''}）`);
}

// ---- 操作の一覧 -----------------------------------------------------------------

const GLOBAL = {
  tab(el) { closeSheet(); setTab(el.dataset.tab); },
  undo() { undo(); },
  'close-sheet'() { closeSheet(); },
  'open-machines'() { openMachines(); },
  'm-sort'(el) { machineSort = el.dataset.v; updateSheet(machinesHtml()); },
  'm-select'(el) {
    const id = el.dataset.id;
    closeSheet();
    if (id === data.currentId) return;
    const m = data.machines.find((x) => x.id === id);
    commit((d) => { d.currentId = id; }, `「${m?.label}」を表示しています`);
  },
  'm-more'(el) {
    const m = data.machines.find((x) => x.id === el.dataset.id);
    if (m) openSheet(machineMenuHtml(m));
  },
  async 'm-add'() {
    const label = await askText({ title: '台を追加', label: '台番号やメモ', value: `台${data.machines.length + 1}`, placeholder: '例：123番', okLabel: '追加する', hint: '友達の台も追加できます（データはこの端末の中だけ）' });
    if (label === undefined) return;
    if (data.machines.length >= 100) { toast('台は100台までです'); return; }
    commit((d) => {
      const id = nextId('m', d.machines);
      d.machines.push(createMachine(label, id, new Date()));
      d.currentId = id;
    }, `「${label}」を追加しました`);
  },
  async 'm-rename'(el) {
    const m = data.machines.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const label = await askText({ title: '名前を変える', label: '台番号やメモ', value: m.label });
    if (label === undefined) return;
    commit((d) => { d.machines.find((x) => x.id === m.id).label = label; }, `名前を「${label}」にしました`);
  },
  'm-dup'(el) {
    const m = data.machines.find((x) => x.id === el.dataset.id);
    if (!m) return;
    if (data.machines.length >= 100) { toast('台は100台までです'); return; }
    closeSheet();
    commit((d) => {
      d.machines.push(duplicateMachine(m, nextId('m', d.machines), `${m.label}（コピー）`, new Date()));
    }, `「${m.label}」を複製しました`);
  },
  async 'm-delete'(el) {
    const m = data.machines.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const ok = await confirmDialog({
      title: `「${m.label}」を削除しますか？`,
      message: `この台の記録（当たり ${m.hits.length}件など）も消えます。消したすぐあとなら「元に戻す」で戻せます。`,
      okLabel: '削除する', danger: true,
    });
    if (!ok) return;
    closeSheet();
    commit((d) => {
      d.machines = d.machines.filter((x) => x.id !== m.id);
      if (d.machines.length === 0) d.machines.push(createMachine('台1', 'm1', new Date()));
      if (!d.machines.some((x) => x.id === d.currentId)) d.currentId = d.machines[0].id;
    }, `「${m.label}」を削除しました`);
  },
  'bk-export'() { downloadBackup(); },
  'bk-share'() { shareBackup(); },
  'bk-import'() { $('#import-file').click(); },
  async 'data-reset'() {
    const ok = await confirmDialog({
      title: '全データを削除しますか？',
      message: 'すべての台の記録と設定が消えます。バックアップを書き出していなければ、消したすぐあとの「元に戻す」以外では戻せません。',
      okLabel: '全部削除する', danger: true,
    });
    if (!ok) return;
    closeSheet();
    replaceData(createInitialData(new Date()), '全データを削除しました');
  },
};

const ACTIONS = {
  ...totalView.actions, ...normalView.actions, ...bonusView.actions, ...atView.actions, ...resultView.actions,
  ...settingsActions, ...GLOBAL,
};

function onClick(e) {
  if (wake.on && !wake.lock) wake.acquire(); // 開いたときに取れなかったら、画面を押したときにもう一度
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  Promise.resolve()
    .then(() => fn(el, ctx(), e))
    .catch((err) => {
      console.error(err);
      toast('うまく動きませんでした。もう一度試してください');
    });
}

// ---- 起動 ---------------------------------------------------------------------

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('新しい版を入れました。開き直すと切り替わります', { ms: 5000 });
  });
  navigator.serviceWorker.register('sw.js').catch(() => { /* オフライン用の保存ができなくても、アプリは動く */ });
}

async function start() {
  const loaded = loadData();
  data = loaded.data;
  try {
    const t = localStorage.getItem(TAB_KEY);
    if (TABS.includes(t)) tab = t;
    wake.on = wake.supported && localStorage.getItem(WAKE_KEY) === '1';
  } catch { /* 何もしない */ }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake.acquire(); });
  wake.acquire();
  setupDialogs();
  setupToast();
  fillIcons();
  document.addEventListener('click', onClick);
  $('#import-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    importFromFile(file);
  });
  // ほかのタブ（同じアプリを2つ開いたとき）で保存されたら、読み直す
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    data = loadData().data;
    render();
  });
  $('#app').hidden = false;
  render();
  // 直したデータ（前の版の形・数値データの版の変更など）はすぐ保存する（開くたびに同じお知らせが出ないように）
  if (loaded.status === 'new' || loaded.status === 'repaired') saveData(data);
  if (loaded.status === 'corrupt') {
    await alertDialog({ title: '保存データを読めませんでした', message: '初期データで始めます（元のデータは、この端末の中に退避しました）。' });
  } else if (loaded.status === 'unavailable') {
    await alertDialog({ title: '保存できません', message: 'この画面では、入力が保存されません（プライベートブラウズなど）。通常の画面で開いてください。' });
  } else if (loaded.status === 'repaired') {
    toast(`保存データの一部を直しました（${loaded.warnings.length}件）`, { ms: 4000 });
  }
  registerServiceWorker();
  try { navigator.storage?.persist?.(); } catch { /* 何もしない */ }
}

start();
