// Settings.
// The interface language is a per-browser setting in localStorage['rb-ui'], never in the
// record, a resume, a backup or undo. With storage blocked: English, following the resume,
// this session only. "follow" uses the language you're working in; "fixed" always one.

import { LANGS } from '../model/schema.js';
import { langName, langsInUse, setLangsInUse } from '../model/lang.js';
import { t, h, errText, MACHINE, UI_LANGS } from '../i18n/index.js';
import { DRINKS, THEMES, drink, themePref, setDrink, setThemePref } from './drink.js';
import { readReduce, setReduce } from './motion.js';
import { viewSettingsHtml, viewSettingChanged } from './dock.js';
import { groupHtml, sw } from './parts.js';
import { icon } from './icons.js';

let C = null;
export function initSettings(ctx){ C = ctx; return api; }

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'rb-ui';

export function readPref(){
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (v && ['follow', 'fixed'].includes(v.mode) && (v.mode === 'follow' || UI_LANGS.includes(v.lang))) return v;
  } catch { /* blocked or garbled: no preference */ }
  return null;
}
export function writePref(p){ try { localStorage.setItem(KEY, JSON.stringify(p)); return true; } catch { return false; } }
export function clearPref(){ try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } }

export function browserLang(){
  for (const l of (globalThis.navigator?.languages ?? [globalThis.navigator?.language ?? 'en'])){
    const code = String(l).slice(0, 2).toLowerCase();
    if (LANGS.includes(code)) return code;
  }
  return 'en';
}

// "Garden while you rest" (tea only): on unless it was switched off; per browser, like the other settings.
const GARDEN_KEY = 'rb-garden';
export const readGarden = () => { try { return localStorage.getItem(GARDEN_KEY) !== 'off'; } catch { return true; } };
const writeGarden = on => { try { localStorage.setItem(GARDEN_KEY, on ? 'on' : 'off'); } catch { /* this session only */ } };

// At least one language stays ticked.
export function langChecks(ticked, { id = 'langs' } = {}){
  return `<div class="langs-pick" role="group" aria-label="${esc(t('set.langsUse'))}" id="${id}">${LANGS.map(l => {
    const on = ticked.includes(l), last = on && ticked.length === 1;
    return `<label class="${on ? 'on' : ''}" lang="${l}"><input type="checkbox" class="cb press" data-tier="tertiary" data-langtick="${l}" ${on ? 'checked' : ''} ${last ? 'disabled' : ''}>${esc(langName(l))}</label>`;
  }).join('')}</div>`;
}
export function uiChoice(pref, offer, { name = 'ui' } = {}){
  const fixed = pref.mode === 'fixed';
  const opts = [...new Set(['en', ...offer])].filter(l => UI_LANGS.includes(l));
  return `<div class="uichoice" role="radiogroup" aria-label="${esc(t('set.uiHead'))}">
    <label class="opt"><input type="radio" name="${name}" value="follow" data-uimode="follow" ${fixed ? '' : 'checked'}><span class="opt-t">${h('ux3b.uiFollow')}</span></label>
    <label class="opt"><input type="radio" name="${name}" value="fixed" data-uimode="fixed" ${fixed ? 'checked' : ''}> ${h('set.uiFixed')}
      <select data-uilang aria-label="${esc(t('set.uiFixedLang'))}">${opts.map(l => `<option value="${l}" ${(fixed ? pref.lang : 'en') === l ? 'selected' : ''}>${esc(langName(l))}${MACHINE.has(l) ? ` ${esc(t('set.machine'))}` : ''}</option>`).join('')}</select></label>
  </div>`;
}

function settingsView(){
  const rec = C.store.state.record;
  const inUse = langsInUse(rec);
  const pref = C.ui.pref;
  loadVersion();
  const browser = t('uxs.thisBrowser');
  // grouped by what each acts on, this browser first, then the career
  return `<h2 class="title">${h('set.title')}</h2>
    ${groupHtml(t('uxs.look'), `<div class="kv">
    <span class="lbl">${h('m11.setDrinkHead')}</span>
    <div class="seg fill rseg" role="radiogroup" aria-label="${esc(t('m11.setDrinkHead'))}">
      ${DRINKS.map(d => `<label title="${esc(t(`m11.${d}Hint`))}"><input type="radio" name="drink" data-drink="${d}" ${drink() === d ? 'checked' : ''}><span>${h(`m11.${d}`)}</span></label>`).join('')}
    </div>
    <span class="lbl">${h('m11.setThemeHead')}</span>
    <div class="seg fill rseg" role="radiogroup" aria-label="${esc(t('m11.setThemeHead'))}" title="${esc(t('m11.themeNote'))}">
      ${THEMES.map(m => `<label><input type="radio" name="theme" data-theme="${m}" ${themePref() === m ? 'checked' : ''}><span>${h(`m11.theme${m[0].toUpperCase()}${m.slice(1)}`)}</span></label>`).join('')}
    </div>
    <p class="note">${h('m11.setDrinkNote')}</p></div>
    <div title="${esc(t('ux4.reduceMotionNote'))}">${sw('data-reduce-motion', readReduce(), h('ux4.reduceMotion'))}</div>
    <div title="${esc(t('m11b.gardenNote'))}">${sw('data-garden', readGarden(), h('m11b.garden'))}</div>`, browser)}
    ${groupHtml(t('set.uiHead'), `${uiChoice(pref, inUse)}
    <p class="note">${h('set.machineNote')}</p>`, browser)}
    ${groupHtml(t('ux5a.viewHead'), viewSettingsHtml(), browser)}
    ${C.persist.folder?.space ? groupHtml(t('i8.folder'), folderHtml(), C.persist.status.linked) : ''}
    ${groupHtml(t('set.langsUse'), `<p class="small muted">${h('set.langsUseNote')}</p>
    ${langChecks(inUse)}
    <p class="note">${h('set.untickNote')}</p>`, t('uxs.everyResume'))}
    ${groupHtml(t('uxs.about'), `<span class="lbl">${h('set.startHead')}</span>
    <div class="btns"><button class="sm" data-act="set-ask-again">${h('set.askAgain')}</button></div>
    <p class="note">${h('set.thisBrowser')}</p>
    <span class="lbl">${h('set.versionHead')}</span>
    <p class="small" data-appversion>${esc(appVersion ?? '…')}</p>
    <p class="note">${h('set.versionNote')}</p>${updatesHtml()}`)}`;
}

// ---- updates: the desktop app on Mac and Windows. The check and the download run in the app's Rust side (tauri-plugin-updater), never
// in the page, and a download installs only if it is signed with BrewCV's update key. The Flatpak is built without the plugin: no
// __TAURI__.updater, and none of this shows. Nothing is checked until the person has said yes, or presses Check for updates. ----
const UPD_KEY = 'rb-updates';
const updater = () => globalThis.__TAURI__?.updater;
export const readAutoUpdate = () => { try { return { on: true, off: false }[localStorage.getItem(UPD_KEY)] ?? null; } catch { return null; } };
const writeAutoUpdate = on => { try { localStorage.setItem(UPD_KEY, on ? 'on' : 'off'); } catch { /* this session only */ } };
const U = { state: '', update: null, msg: '', got: 0, size: 0, later: false, notes: false };
function updStateHtml(){
  if (U.state === 'checking') return `<p class="small" role="status">${h('upd.checking')}</p>`;
  if (U.state === 'latest') return `<p class="small" role="status">${h('upd.latest')}</p>`;
  if (U.state === 'error') return `<p class="small" role="alert">${esc(U.msg)}</p>`;
  if (U.state === 'getting') return `<p class="small" role="status">${h('upd.getting', { n: U.size ? Math.min(99, Math.round(U.got / U.size * 100)) : 0 })}</p>`;
  if (U.state !== 'found') return '';
  return `<p class="small" role="status"><b>${h('upd.found', { v: U.update.version })}</b></p>
    ${U.update.body ? `<p class="small updnotes">${esc(U.update.body)}</p>` : ''}
    <div class="btns"><button class="primary sm" data-act="upd-install">${h('upd.install')}</button></div>`;
}
function updatesHtml(){
  if (!updater()) return '';
  return `<span class="lbl">${h('upd.head')}</span>
    <div class="btns"><button class="sm" data-act="upd-check" ${['checking', 'getting'].includes(U.state) ? 'disabled' : ''}>${h('upd.check')}</button></div>
    <div data-updstate>${updStateHtml()}</div>
    ${sw('data-upd-auto', readAutoUpdate() === true, h('upd.auto'))}
    <p class="note">${h('upd.note')}</p>`;
}
// The notice: the one place the app speaks about updates, a slip in the bar at the column's foot (shell.js drawRail) until it is
// acted on. The question until it is answered; then an update found, its download, or an install that failed. Later puts a found
// update away until the next start; Settings still shows it.
const STARTS_KEY = 'rb-starts';
const starts = () => { try { return +localStorage.getItem(STARTS_KEY) || 0; } catch { return 0; } };
// the question waits until BrewCV is in use: never on the start screen, and not on the first start
const askNow = () => starts() >= 2 && !document.body.classList.contains('is-intro');
const PRIVACY_CHECK = 'https://github.com/MDomokos/brewcv/blob/main/docs/PRIVACY.md#check-it-yourself';
function noticeHtml(){
  if (!updater()) return '';
  const ic = `<span class="updn-ic" aria-hidden="true">${icon('saving', { role: 'inline' })}</span>`;
  if (readAutoUpdate() === null && U.state !== 'getting') return !askNow() ? '' : `<div class="updn" role="group" aria-labelledby="updn-h">${ic}
    <div class="updn-t"><b id="updn-h">${h('upd.ask')}</b><span class="updn-s">${h('upd.note')}</span>
    <a class="updn-a" href="${PRIVACY_CHECK}" target="_blank" rel="noopener">${h('upd.netLink')}</a></div>
    <div class="updn-b"><button class="sm primary" data-act="upd-yes">${h('upd.yes')}</button><button class="sm" data-act="upd-no">${h('upd.no')}</button></div></div>`;
  if (U.state === 'getting'){ const pc = U.size ? Math.min(99, Math.round(U.got / U.size * 100)) : 0;
    return `<div class="updn" role="status">${ic}<div class="updn-t"><b>${h('upd.gettingHead', { v: U.update.version })}</b>
    <span class="updn-bar"><i style="width:${pc}%"></i></span><span class="updn-s">${h('upd.gettingNote', { n: pc })}</span></div></div>`; }
  if (U.state === 'found' && !U.later) return `<div class="updn" role="status" aria-labelledby="updn-h">${ic}
    <div class="updn-t"><b id="updn-h">${h('upd.ready', { v: U.update.version })}</b><span class="updn-s">${h('upd.readyNote')}${U.update.body ? ` <button class="updn-link" data-act="upd-notes" aria-expanded="${U.notes}">${h('upd.whatsNew')}</button>` : ''}</span>
    ${U.notes && U.update.body ? `<span class="updn-notes">${esc(U.update.body)}</span>` : ''}</div>
    <div class="updn-b"><button class="sm primary" data-act="upd-install">${h('upd.install')}</button><button class="sm" data-act="upd-later">${h('upd.later')}</button></div></div>`;
  if (U.state === 'error' && U.update) return `<div class="updn is-bad" role="alert">${ic}<div class="updn-t"><b>${esc(U.msg)}</b></div>
    <div class="updn-b"><button class="sm" data-act="upd-install">${h('upd.retry')}</button><button class="sm" data-act="upd-later">${h('upd.later')}</button></div></div>`;
  return '';
}
// the download's progress repaints in place; anything that opens or closes the slip redraws the bar and the panel
const paintUpd = () => {
  for (const el of document.querySelectorAll('[data-updstate]')) el.innerHTML = updStateHtml();
  const n = noticeHtml();
  for (const el of document.querySelectorAll('[data-updnote]')) if (el.innerHTML !== n) el.innerHTML = n;
};
const redrawUpd = () => { C.renderHead(); C.renderBody(); };
async function checkUpdate({ quiet = false } = {}){
  U.state = 'checking'; paintUpd();
  try {
    U.update = await updater().check();
    U.state = U.update ? 'found' : 'latest';
  } catch { U.state = 'error'; U.msg = t('upd.unreachable'); }
  if (quiet && U.state !== 'found') U.state = '';      // a quiet check that found nothing says nothing
  redrawUpd();
}
async function installUpdate(){
  U.state = 'getting'; U.got = U.size = 0; redrawUpd();
  try {
    await U.update.downloadAndInstall(ev => {
      if (ev.event === 'Started') U.size = ev.data.contentLength ?? 0;
      else if (ev.event === 'Progress') U.got += ev.data.chunkLength;
      paintUpd();
    });
    await C.persist.flush?.();      // the slip says the work is saved
    await globalThis.__TAURI__.process.relaunch();
  } catch (err){ U.state = 'error'; U.msg = t('upd.failed', { msg: errText(err) }); redrawUpd(); }
}
// After the app has started: count the start, then check quietly if the answer was yes. Unanswered, the question waits in the slip
// (askNow) and comes back at every start until it is answered.
function startUpdates(){
  if (!updater()) return;
  try { localStorage.setItem(STARTS_KEY, String(starts() + 1)); } catch { /* asked at a later start */ }
  if (readAutoUpdate() === true) checkUpdate({ quiet: true }); else C.renderHead();
}
function answerUpdates(on){
  writeAutoUpdate(on);
  if (on) checkUpdate({ quiet: true }); else redrawUpd();
}

// ---- the linked folder: what was found in it, Organise, and the devices that write to it ----
// A name from the folder (a device, a file) is only ever written through esc().
const P = { plan: null, result: null, undo: false };
const time = iso => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
function folderHtml(){
  const last = C.space.last, found = last?.fresh ?? [], devs = C.space.devices();
  const row = d => `<li class="mrow"><span>${esc(d.name)}</span> <span class="muted small">${esc(d.mine ? t('i8.deviceThis') : d.state === 'waiting' ? t('i8.deviceWaiting') : d.state === 'newer' ? t('sync.deviceNewer') : d.state === 'other' ? t('i8.deviceOther') : t('i8.deviceSeen', { time: time(d.saved) }))}</span>${d.state === 'merged' ? ` <button class="sm ghost" data-act="folder-forget" data-p="${esc(d.path)}">${h('i8.forget')}</button>` : ''}</li>`;
  return `${last?.outOfDate ? `<p class="small" role="alert"><b>${h('sync.outOfDate')}</b></p>` : ''}
    <p class="small">${h('i8.folderNote', { name: C.persist.status.linked })}</p>
    <label class="field"><span class="lbl">${h('i8b.docs')}</span><input data-docs autocomplete="off" maxlength="120" value="${esc(last?.docs ?? 'Documents')}"></label>
    <p class="note">${h('i8b.docsNote')}</p>
    <div class="btns"><button class="sm" data-act="folder-rescan">${h('i8.rescan')}</button></div>
    ${found.length ? `<p class="small">${h('i8.found', { n: found.length })}</p>
      <div class="btns"><button class="sm" data-act="folder-read">${h('i8.readFound')}</button><button class="sm" data-act="folder-organise">${h('i8.organise')}</button></div>` : ''}
    ${P.plan ? `<div class="dpanel"><p class="note">${h('i8.organiseNote')}</p>
      <ul class="mlist">${P.plan.map(m => `<li class="mrow"><span>${esc(m.from)}</span> <span class="muted">→</span> <span>${esc(m.to)}</span></li>`).join('')}</ul>
      <div class="btns"><button class="primary sm" data-act="folder-organise-ok">${h('i8.organiseOk', { n: P.plan.length })}</button><button class="sm ghost" data-act="folder-organise-no">${h('btn.cancel')}</button></div></div>` : ''}
    ${P.result ? `<p class="small" role="status">${esc(P.result)} ${P.undo ? `<button class="sm ghost" data-act="folder-organise-undo">${h('i8.organiseUndo')}</button>` : ''}</p>` : ''}
    <span class="lbl">${h('i8.devices')}</span>
    <ul class="mlist">${devs.map(row).join('')}</ul>
    ${devs.length < 2 ? `<p class="note">${h('i8.noOthers')}</p>` : ''}`;
}

// The app's version is the service worker's VERSION: one place, stamped with the commit on deploy. The desktop app has no
// service worker: it asks the app itself.
let appVersion = null;
async function loadVersion(){
  if (appVersion) return;
  try {
    const app = globalThis.__TAURI__?.app;
    appVersion = app ? await app.getVersion() : (await (await fetch('sw.js')).text()).match(/const VERSION = '([^']+)'/)?.[1] ?? null;
  } catch { /* offline and not cached: show a dash */ }
  if (!appVersion) appVersion = '—';
  for (const el of document.querySelectorAll('[data-appversion]')) el.textContent = appVersion;
}

function setUiPref(pref){
  C.ui.pref = pref;
  if (!writePref(pref)) C.ui.prefVolatile = true;
  C.syncUi(true);
}
async function act(a, tg){
  switch (a){
    case 'set-ask-again': clearPref(); C.toast(t('toast.askAgain')); return true;
    case 'upd-check': await checkUpdate(); return true;
    case 'upd-install': await installUpdate(); return true;
    case 'upd-yes': answerUpdates(true); return true;
    case 'upd-no': answerUpdates(false); return true;
    case 'upd-later': U.later = true; redrawUpd(); return true;
    case 'upd-notes': U.notes = !U.notes; paintUpd(); return true;
    case 'folder-rescan': await C.space.sync(); P.result = null; C.renderBody(); return true;
    case 'folder-read': C.files.openFiles(await C.space.load(C.space.last.fresh.map(f => f.path))); return true;
    case 'folder-organise': P.plan = await C.space.plan(); P.result = null; C.renderBody(); return true;
    case 'folder-organise-no': P.plan = null; C.renderBody(); return true;
    case 'folder-organise-ok': {
      const res = await C.space.organise(P.plan);
      P.plan = null;
      P.result = res.failed ? t('i8.organiseStopped', { n: res.done.length, file: res.failed.from }) : t('i8.organiseDone', { n: res.done.length });
      P.undo = res.done.length > 0;
      await C.space.sync(); C.renderBody();
      return true;
    }
    case 'folder-organise-undo': await C.space.undoOrganise(); P.undo = false; P.result = null; await C.space.sync(); C.renderBody(); return true;
    case 'folder-forget': await C.space.forget(tg.dataset.p); await C.space.sync(); C.renderBody(); return true;
  }
  return false;
}

function bind(body){
  body.addEventListener('input', e => { if (e.target.closest?.('[data-mode=settings]') && e.target.type === 'range') viewSettingChanged(e); });
  body.addEventListener('change', e => {
    const el = e.target;
    if (!el.closest?.('[data-mode=settings]')) return;
    if (el.id === 'zwon' || el.id === 'contrast'){ viewSettingChanged(e); return; }
    if (el.dataset.langtick){
      const l = el.dataset.langtick, on = el.checked;
      const now = langsInUse(C.store.state.record);
      const next = on ? [...now, l] : now.filter(x => x !== l);
      try {
        C.store.commit(d => { setLangsInUse(d.record, next); }, on ? t('undo.addLanguage', { lang: langName(l) }) : t('undo.hideLanguage', { lang: langName(l) }));
        if (!on) C.toast(t('toast.langHidden', { lang: langName(l) }));
      } catch (err){ C.toast(errText(err), 'warn'); }
      C.renderBody();
      return;
    }
    if (el.dataset.uimode){ const sel = body.querySelector('[data-uilang]'); setUiPref(el.dataset.uimode === 'fixed' ? { mode: 'fixed', lang: sel?.value ?? 'en' } : { mode: 'follow' }); C.renderBody(); return; }
    if (el.dataset.uilang !== undefined){ setUiPref({ mode: 'fixed', lang: el.value }); C.renderBody(); return; }
    if (el.dataset.docs !== undefined){ C.space.setDocs(el.value).then(ok => { if (!ok) C.toast(t('i8b.docsBad'), 'warn'); return C.space.sync(); }).then(() => C.renderBody()); return; }
    if (el.dataset.reduceMotion !== undefined){ setReduce(el.checked); C.syncGarden(); return; }
    if (el.dataset.garden !== undefined){ writeGarden(el.checked); C.syncGarden(); return; }
    if (el.dataset.updAuto !== undefined){ answerUpdates(el.checked); return; }
    if (el.dataset.drink){ setDrink(el.dataset.drink); return; }
    if (el.dataset.theme){ setThemePref(el.dataset.theme); return; }
  });
}

const api = {
  views: { settings: () => settingsView() },
  act, bind, startUpdates, noticeHtml,
  // the version for the "?" corner (shell.js), the same line as About this copy's
  versionHtml: () => { loadVersion(); return `<span data-appversion>${esc(appVersion ?? '…')}</span>`; },
};
