// The Workbench shell: the canvas, the sheet, and one column of three cards. State is in
// src/store/store.js; selection, preview and the page shown are view state, never undone.

import { createStore } from '../store/store.js';
import { askOk } from './ask.js';
import { createPersist, idbBackend, memoryBackend, fsaFolder, tauriApi, tauriFolder, folderOf, dataFolder, readFolder, keepOriginals, requestPersistence, SAVE_FILE_NAME } from '../store/persist.js';
import { createSpace, moveIntoBrewCV } from '../store/space.js';
import { reviewSync } from './syncreview.js';
import { load, loadResume } from '../model/schema.js';
import { chooseVariant, newResume, pickVersion } from '../model/resume.js';
import { LockedError } from '../model/lock.js';
import { groupOf } from '../model/checklist.js';
import { fit, key as measureKeyOf, FILL_BAND } from '../fit.js';
import { fitOffer } from '../columns-fit.js';
import { createSheet } from './sheet.js';
import { computeLayout, pageSize, pageInView, pageTop, G, PHONE_MAX, touchTablet, phoneScreen, portraitOn, keyboard, RAIL_ROOM, PANEL_SHARE, PANEL_SHARE_NAMED } from './layout.js';
import { initCanvas, PAGES_MOVED } from './canvas.js';
import { initOnPage } from './onpage.js';
import { initHands } from './hands.js';
import { initString } from './string.js';
import { pageLeft } from './camera.js';
import { initDock, storeZoomWrite, ib, barAside } from './dock.js';
import { initChecklist } from './checklist.js';
import { initRecord } from './record.js';
import { initHelp, keyText, isKey, writes } from './help.js';
import { initPlaceZoom } from './placezoom.js';
import { initPress, tierAll } from './press.js';
import { initSide, syncSide, side, toggleSide, openSide, foldForAll } from './sidewidth.js';
import { initDropdowns } from './dropdown.js';
import { initFind, isFindKey, hasFocus as inFind } from './find.js';
import { initReview } from './review.js';
import { icon, withArrows, wayIcon } from './icons.js';
import { indexModel, targetOf, up, same, step, lineSel, keyOf, versionsOf, NONE, isTyping } from './select.js';
import { openActualSize } from './actual.js';
import { initEdit } from './edit.js';
import { initWordbank } from './wordbank.js';
import { initResumes, snapBarText } from './resumes.js';
import { initSwitcher, nameHtml, cardName } from './switcher.js';
import { initScreens } from './screens.js';
import { initThumbs } from './thumbs.js';
import { initFiles } from './files.js';
import { initExport, inPlace, shownMedium } from './export.js';
import { onPaper } from '../model/design.js';
import { initDesign } from './design.js';
import { initOnboarding } from './onboarding.js';
import { initCareer } from './career.js';
import { initCareerView } from './careerview.js';
import * as RS from '../model/resumes.js';
import { switchLang, missingList, langName, langsInUse, addLangInUse, removeLang, removableLangs, resumeLangs, addResumeLang } from '../model/lang.js';
import { langMenuHtml, menuKey, focusMenu } from './langmenu.js';
import { delBtn } from './parts.js';
import { t, h, errText, uiLang, docChrome, loadCatalogue, setUiLang, setUiLangNow, UI_LANGS } from '../i18n/index.js';
import { initSettings, readPref, browserLang, readGarden } from './settings.js';
import * as motion from './motion.js';
import { reduced, onMotionChange, play, ghost, fly } from './motion.js';
import * as arrive from './arrive.js';
import { initDrink, onDrinkChange, isDrinkKey, toggleDrink, setDrink, setThemePref, themePref, resolveTheme, drink, logoBtn, logoSrc, markHtml } from './drink.js';
import { initMatRoll } from './matroll.js';
import { joinToken, joinAsGuest, hostLive, session as liveSession } from './live.js';
import { initLiveHost, sayOf } from './livehost.js';
import { initReviewer } from './reviewer.js';
import { initSuggestions, count as suggestionCount } from './suggestions.js';

// Where the source is published; the menu links to it (AGPL-3.0, section 13). Change it here when the repo moves.
const SOURCE_URL = 'https://github.com/MDomokos/brewcv';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const params = new URLSearchParams(location.search);
const join = joinToken();      // a suggester in a live review: memory only, their edits stay in this page (src/ui/live.js, reviewer.js)
// A suggester keeps nothing on this device: the app's own settings (zoom, hints, the sidebar) go to memory with the rest
if (join){
  window.__liveGuest = true;      // after-boot.js: no service worker (the module runs first, the hash is already gone by then)
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(String(k), String(v)), removeItem: k => void m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length(){ return m.size; } }; };
  for (const k of ['localStorage', 'sessionStorage']) try { Object.defineProperty(window, k, { value: mem(), configurable: true }); } catch { /* left as it is: the check finds out */ }
}
let reviewer = null;
const memory = params.has('memory') || !!join;
const backend = memory ? memoryBackend() : idbBackend();   // ?memory: a clean, throwaway session (checks)
// A window that does not hold the writer lock only reads: once it is up, nothing in it can be changed (what was typed would be lost when it starts again as the writer).
let editsOff = false;
const store = createStore({ record: null, resumes: [], cur: null, openId: null }, { settle: RS.settle, refuse: () => editsOff, refused: () => toast(t('i8.readOnly'), 'warn') });      // autosave of the open resume rides on every commit
// A change the lock refuses, from any path, says why and changes nothing: it never surfaces as an uncaught error.
const rawCommit = store.commit;
store.commit = (fn, label, merge) => {
  const peers = alsoSaid ? null : peersOf();
  try {
    const changed = rawCommit(fn, label, merge);
    if (changed && peers) alsoChanged(peers);
    return changed;
  } catch (e){ if (!(e instanceof LockedError)) throw e; edit.lockSaid([e.id ?? edit.lockIdOf()], e.message); return false; }
};
// The first change that reaches another language of a group says so, once per sitting. The saved copies of the open resume's group, as they are.
let alsoSaid = false;
const peersOf = () => {
  const st = store.state, me = st.cur && RS.savedOf(st, st.openId);
  return me ? RS.groupOf(st, me).filter(r => r.id !== me.id).map(r => [r.id, JSON.stringify(r)]) : [];
};
function alsoChanged(peers){
  const st = store.state, hit = peers.filter(([id, json]) => { const r = RS.savedOf(st, id); return r && JSON.stringify(r) !== json; });
  if (!hit.length) return;
  const names = [...new Set(hit.map(([id]) => langName(RS.savedOf(st, id).lang ?? 'en')))].join(', ');
  // after the change's own message, which stays if there is one: the next change says it then
  setTimeout(() => { if ($('#toast').classList.contains('on')) return; alsoSaid = true; toast(t('ml2.alsoChanged', { lang: names }), '', true); }, 0);
}
// One window of a browser profile writes its storage and its folder; the others only read (the throwaway ?memory session has its own storage and needs no lock)
const persist = createPersist({ store, backend, locks: memory ? null : globalThis.navigator?.locks });
const space = createSpace({ persist, store, review: plan => reviewSync(plan) });
let bank = null;       // the skill wordbank (src/ui/wordbank.js), made once the editor is
let garden = null, gardenLoading = false;       // the tea garden (src/ui/garden.js), loaded the first time it can run
const sheet = createSheet($('#sheet'), { onPick: pick, onKey: key, onDrop: e => dropFile(e), onPage: p => { ui.page = p; renderFoot(); },
  onReveal: reveal, chrome: r => docChrome(r.lang ?? 'en'),
  onDrawn: () => { panFrame(); onpage?.afterDraw(); hands?.drawn(); find?.refresh(); mapChanged(); if (ui.view === 'record') careerView.dim(); }, onPointer: e => { if (!bank?.pointer(e)) hands?.pointer(e); },
  extraCss: r => design.extraCss(store.state.record, r, shownMedium(r)), onPaper: r => onPaper(shownMedium(r)),      // the Export place shows the medium the files are made for
  // the hand, the wheel and the pinch over the page itself go to the canvas
  frameEvents: {
    wheel: (...a) => { garden?.wheel(); return canvas.frameEvents.wheel(...a); }, down: (...a) => { garden?.down(...a); return canvas.frameEvents.down(...a); },
    move: (...a) => { garden?.move(...a); return canvas.frameEvents.move(...a); },
    up: (...a) => canvas.frameEvents.up(...a), gesture: (...a) => canvas.frameEvents.gesture(...a),
    key: { down: e => { garden?.key(e); canvas.frameEvents.key.down(e); }, up: e => canvas.frameEvents.key.up(e) },
  } });

const cornerEl = document.getElementById('corner');      // a phone's "?" corner (its foot draws it)
let cardY = 0;      // the floating card's distance below its home, px
let string = null;      // the string between the card and the selection (string.js), made once the page's layers are
const ui = {
  pref: readPref() ?? { mode: 'follow' }, askLang: !readPref(),
  sel: NONE, previewing: false, page: 0, menu: false, laid: null, fills: [], zoom: 1,
  back: null, fitting: false, lastFit: null, work: null, workKey: null, ix: null, probed: new Set(), snap: null,
};
const canvas = initCanvas({ ui, host: $('#sheet'), box: $('#pages'), sheet, writeZoomChanged: pct => { storeZoomWrite(pct); ui.zoomWrite = pct; }, sheetOver: (on, y, x) => { dock?.sheetOver(on, y, x); fullBarAt(y); }, moved: () => { placeOverflow(); onpage?.place(); hands?.place(); reviewer?.place(); sugs?.place(); placeCard(); barAside(); const z = $('#zoompct'); if (z){ z.textContent = `${Math.round((ui.zoom ?? 1) * 100)}%`; z.setAttribute('aria-label', `${z.textContent}, ${t('ux2.zoomFit')}`); z.classList.toggle('is-off', z.textContent !== '100%'); } }, pageChanged: () => renderFoot(), bareClick: () => bareClick() });
const onpage = initOnPage({ ui, sheet, canvas, edit: () => edit, record: () => record(), cur: () => cur(), work: () => work(), lang: () => lang(), chooseVariant,
  ix: () => ui.ix ?? indexModel(work(), cur()), fillText: () => fillText(), select: sel => select(sel),
  writeStarted: () => { if (ui.layout?.portrait) relayout(); dock.renderFoot(); hands?.refresh(); }, writeEnded: () => { if (ui.layout?.portrait) relayout(); dock.renderFoot(); hands?.refresh(); }, redrawSoon: () => schedule(),
  endHover: () => { ui.hoverV = null; if (ui.previewing) endPreview(); }, previewVersion: (fact, vid) => { ui.hoverV = vid; return previewVersion(fact, vid); } });
const hands = initHands({ ui, sheet, canvas, busy: () => timer !== null || drawing > 0, edit: () => edit, bank: () => bank, onpage: () => onpage, record: () => record(), cur: () => cur(), ix: () => ui.ix ?? indexModel(work(), cur()), select: sel => select(sel), toast: (m, k) => toast(m, k), undoN: () => store.history.undo,
  jobName: id => (ui.ix ?? indexModel(work(), cur())).work.get(id)?.name ?? id, writingFact: () => onpage.fact(), togglePhoto: () => design.togglePhoto() });
string = initString({ ui, sheet, canvas, selRect: () => onpage.selRect(), leave: () => edit.leaveLine() });
window.__wb = { store, persist, space, sheet, ui, canvas, onpage, hands, string, renderOverflow: () => renderOverflow(), setView: v => setView(v), saveToFile: () => saveToFile(), fit: () => runFit(), busy: () => timer !== null || drawing > 0 };      // for checks and the console

// The tea garden runs in tea, with its setting on, with motion allowed, off a phone and off the start screen; otherwise it rests.
// ?garden-check[=idle seconds] is for checks/garden-check.mjs: a short idle time and the garden's test hooks on __wb.garden.
function syncGarden(){
  const can = drink() === 'tea' && readGarden() && !reduced() && !ui.layout?.phone && !introNow();
  if (garden) return garden.setOn(can);
  if (!can || gardenLoading) return;
  gardenLoading = true;
  import('./garden.js').then(m => {
    garden = m.initGarden({ ui, canvas, idle: Number(params.get('garden-check')) || 30, check: params.has('garden-check') });
    if (garden.hooks) window.__wb.garden = garden.hooks;
    syncGarden();
  }).catch(() => { gardenLoading = false; });
}

// The no-origin card stays English: when it shows, no module ran.
function staticText(){
  document.documentElement.lang = uiLang();
  $('#sheet').setAttribute('aria-label', t('aria.sheet'));
  $('#body').setAttribute('aria-label', t('ux2.panelLabel'));
  $('#rail').setAttribute('aria-label', t('ux6b.rail'));
}

function wantedUi(){
  if (ui.view === 'welcome' && onboarding.step === 'welcome' && ui.introLang) return ui.introLang;
  if (ui.askLang && ui.view === 'welcome') return ui.introLang ?? browserLang();
  const working = shown()?.lang ?? 'en';
  const want = ui.pref.mode === 'fixed' ? ui.pref.lang : working;
  return UI_LANGS.includes(want) ? want : 'en';
}
// A loaded catalogue switches at once, so a toast after a commit is already in the new language.
function syncUi(redrawAll = false){
  const want = wantedUi();
  if (want === uiLang()){ if (redrawAll) restyle(); return; }
  if (setUiLangNow(want)){ staticText(); if (redrawAll) restyle(); return; }
  setUiLang(want).then(() => restyle());
}
function restyle(){ staticText(); renderAll(); }

async function boot(){
  requestPersistence().then(p => { ui.persisted = p; });
  let restored = false;
  if (!(await persist.becomeWriter())) ui.readOnly = true;      // before anything is read or saved: this window then writes nothing to the browser's storage
  if (join){ ui.readOnly = true; await joinAsGuest(join, backend); }
  try { restored = await persist.restore(); } catch { /* blocked storage: start fresh */ }
  if (!restored || !store.state.record){
    await loadExample({ quiet: true });
    if (!params.has('memory') || params.has('welcome')) ui.view = 'welcome';
  } else if (/\(fictional\)/.test(store.state.record.meta?.owner ?? '') && !memory){
    // Only the example is open, so nothing of yours is: a reload goes back to the start screen. The session stays as it is.
    ui.view = 'welcome';
  }
  if (ui.view === 'welcome') onboarding.begin(); else ui.askLang = false;
  await setUiLang(wantedUi());
  initDrink();
  initMatRoll();
  onDrinkChange(() => { sheet.restyle(); renderChip(); syncGarden(); renderHead(); if (ui.view === 'settings') renderBody(); });
  onMotionChange(() => { sheet.restyle(); syncGarden(); });
  // the languages you use load now, so switching between them is instant
  Promise.all(langsInUse(record()).map(l => loadCatalogue(l))).catch(() => {});
  staticText();
  bindChrome();
  dock.bind();
  mountFullBar();
  addEventListener('resize', () => { relayout(); dock.renderFoot(); syncWinFull(); });
  // upright, the keyboard comes or goes: the panel stands on it. A browser that lays the keyboard over the window sends no resize
  let kbWas = 0;
  globalThis.visualViewport?.addEventListener('resize', () => { const k = keyboard(); if (k !== kbWas && ui.layout?.portrait){ kbWas = k; relayout(); } });
  canvas.bind();
  document.addEventListener(PAGES_MOVED, () => { renderFoot(); renderChip(); });
  $('#pages').addEventListener('scroll', onPagesScroll, { passive: true });
  addEventListener('scroll', onPagesScroll, { passive: true });
  document.addEventListener('fullscreenchange', relayout);
  // the browser's storage is full: said once, in a toast; the header's Saved mark carries the same words from then on
  let toldFull = false;
  persist.onStatus(s => { renderHead(); if (s.status === 'saved') careerView.saved(); if (s.code === 'storage-full' && !toldFull) toast(s.error, 'bad'); toldFull = s.code === 'storage-full'; });
  store.subscribe(onChange);
  // an older session may hold a resume that was never saved: save it now, as every change from here on does
  if (cur() && !store.state.openId && !store.state.closed) store.commit(() => {}, t('ux1.undoSaveDraft'));
  checkFolder();
  addEventListener('focus', resync);
  setInterval(resync, 5 * 60_000);
  // and within seconds of a file of the linked folder changing outside: every three seconds while the window shows, its files' sizes and times are compared (nothing is read), and a change starts the same resync. Held while a text field has the focus, so what is being typed is never redrawn from under the person.
  setInterval(async () => {
    let a = document.activeElement;
    while (a?.contentDocument?.activeElement) a = a.contentDocument.activeElement;      // the sheet is a frame
    if (document.hidden || a?.isContentEditable || a?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea')) return;
    if (await space.changed().catch(() => false)) resync();
  }, 3000);
  // the column and its first words now; the sheet follows as soon as it has been laid out
  try { relayout(); renderAll(); } catch (e){ console.error(e); }
  let drew = await redraw();
  if (drew === false && restored){
    // The saved session does not fit this build: keep it as a checkpoint and start over.
    try { await persist.checkpoint(t('checkpoint.beforeExample'), 'replace'); } catch { /* the checkpoint is a courtesy */ }
    await loadExample({ quiet: true });
    ui.view = 'welcome'; ui.askLang = !readPref();
    onboarding.begin();
    await setUiLang(wantedUi());
    staticText();
    drew = await redraw();
  }
  // the landing (N8, D4): the address names a place; else one resume opens in the editor, and two or more in the Library, the open resume selected
  if (ui.view !== 'welcome'){
    if (['#resumes', '#compare', '#record'].includes(location.hash)) route();
    else if (!join && (store.state.closed || (location.hash !== '#resume' && (store.state.resumes?.length ?? 0) >= 2))) setView('resumes');      // a suggester starts on the page; their bar switches resumes
    history.replaceState(null, '', hashOf());
  }
  editsOff = !!ui.readOnly && !join;      // a suggester edits their own copy
  document.body.classList.add('is-ready');
  ui.ready = true;
  if (join) reviewer = initReviewer({ store, sheet, canvas, toast, work: () => work(), livePreview, liveEnd, clearPicture: () => sheet.endPreview(), ix: () => ui.ix ?? indexModel(work(), cur()), side, toggleSide, resumeName, openResume: id => resumes.open(id), renderAll: () => syncUi(true) });
  if (!join) hostLive({ store, changed: () => { if (ui.view === 'live' || ui.view === 'suggestions') renderBody(); renderHead(); sugs.mark(); setTimeout(() => sugs.place(), 150); }, say: (w, g) => toast(sayOf(w, g), w === 'warn' ? 'warn' : '') });
}

async function loadExample({ quiet = false } = {}){
  const json = await (await fetch('./data/example.json', { cache: 'no-cache' })).json();
  const { model } = load(json);
  const names = await (await fetch('./data/example-resumes/index.json', { cache: 'no-cache' })).json();
  const resumes = [], frozen = {};
  // the Library's lists: documents (their originals embedded), rounds and the import log
  const lib = fetch('./data/example-library.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  // all at once; the order of `names` is kept
  const files = await Promise.all(names.map(async n => {
    const r = await fetch(`./data/example-resumes/${encodeURIComponent(n)}`, { cache: 'no-cache' });
    // a server that answers a missing file with its own page (Tauri does) must not stop the start
    return r.ok ? r.json().catch(() => null) : null;
  }));
  for (const [i, n] of names.entries()){
    if (!files[i]) continue;
    const got = loadResume(files[i], model);
    resumes.push({ ...got.recipe, id: n });
    if (got.frozen) frozen[n] = got.frozen;
  }
  const lists = await lib;
  const state = { record: model, resumes, frozen, cur: newResume(model), openId: null, ...Object.fromEntries(['documents', 'rounds', 'imports', 'merged'].filter(k => lists?.[k]?.length).map(k => [k, lists[k]])) };
  if (resumes[0]) RS.openSaved(state, resumes[0].id);
  if (store.state.record && !quiet){ await persist.checkpoint(t('checkpoint.beforeExample'), 'replace'); store.replace(state, t('undo.loadExample')); }
  else store.reset(state, 'example');
  ui.sel = NONE;
}

const record = () => store.state.record;
const cur = () => store.state.cur;
// What the page shows: the open resume, or the snapshot being looked at (read-only).
const snapNow = () => (ui.snap ? RS.findSnapshot(store.state, ui.snap.id) : null);
let shownKey = null, shownRecipe = null;
function shown(){
  const s = snapNow();
  if (!s){ if (ui.snap) ui.snap = null; return cur(); }
  const k = `${ui.snap.id}|${store.state.openId}|${JSON.stringify(s.sends)}|${record() ? 1 : 0}`;
  if (k !== shownKey){ shownKey = k; shownRecipe = RS.snapshotRecipe(record(), s); }
  return shownRecipe;
}
function setSnap(id){
  const had = !!ui.snap;
  ui.snap = id ? { id } : null;
  shownKey = null;
  if (id || had){ ui.sel = NONE; sheet.select(NONE, ui.ix); if (ui.previewing) endPreview(); schedule(); }
}
// Career reads in a language of its own (its toolbar's switch), one of the languages in use; everywhere else, the shown resume's
const lang = () => (ui.view === 'record' && langsInUse(record()).includes(ui.careerLang) && ui.careerLang) || (shown()?.lang ?? 'en');

// The renderer's mutable copy of the record, rebuilt when the record changes. The probe
// caches line counts in it, never in the store.
let recJson = { rec: null, json: '' };      // the record as text, made once for each state (the state is frozen and a commit makes a new one): this runs on every call below
function work(){
  const rec = record();
  if (recJson.rec !== rec) recJson = { rec, json: JSON.stringify(rec) };
  const k = recJson.json + JSON.stringify(cur()?.localLines ?? null) + JSON.stringify(cur()?.skillArrangement?.groups?.map(g => g.id) ?? null);       // the index lists a resume's own lines and skill groups
  if (k !== ui.workKey){
    ui.work = store.materialize(record());
    ui.workKey = k;
    ui.ix = indexModel(ui.work, cur());
    ui.probed.clear();
  }
  return ui.work;
}

let seq = 0, timer = null, drawing = 0;
const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; redraw(); }, 40); };

let notedId = null;
function onChange({ kind, label }){
  shownKey = null;
  if (chipEl && store.history.undo !== chipAt) dropChip();      // the chip's Undo is for Fit's change only
  if (toastAt !== -1 && store.history.undo !== toastAt) dropToastUndo();      // so is the toast's, for the change it speaks of
  if (store.state.openId && store.state.openId !== notedId){ notedId = store.state.openId; switcher.noteOpen(notedId); }     // the switcher's “recent”
  if (ui.snap && !snapNow()) setSnap(null);
  if (ui.sel.kind !== 'none' && !stillThere(ui.sel)){ ui.sel = NONE; dock.renderFoot(); }
  syncUi();
  if (ui.exampleChip && !isExample()){ ui.exampleChip = false; renderHead(); }
  if (kind === 'undo' || kind === 'redo') hands?.settle();      // a block still landing is there at once: the page is drawn from the model as it is now
  if (kind === 'undo') toast(t('toast.undone', { label }));
  if (kind === 'redo') toast(t('toast.redone', { label }));
  schedule();
}

function stillThere(sel){
  const ix = indexModel(record(), cur());
  if (sel.kind === 'bullet') return ix.facts.has(sel.id) || (sel.id.startsWith('~t:') && ix.owned.has(sel.id.slice(3)));
  if (sel.kind === 'job') return ix.work.has(sel.id);
  if (sel.kind === 'section') return ix.sections.has(sel.id);
  if (sel.kind === 'record' && sel.what === 'entry') return (record().education ?? []).some((e, i) => (e.id ?? `edu-${i}`) === sel.id);
  if (sel.kind === 'record' && sel.what === 'item'){ const m = record(); return (m[sel.group] ?? []).some(x => x?.id === sel.id) || (m.projects ?? []).concat(m.awards ?? []).some(x => x?.id === sel.id); }
  return true;
}

async function redraw(){ drawing++; try { return await drawSheet(); } finally { drawing--; } }
async function drawSheet(){
  const my = ++seq;
  if (!record() || !cur()){ renderAll(); return true; }
  try {
    const shownNow = shown();
    await loadCatalogue(lang());
    const w = work();
    const r = structuredClone(shownNow);
    const mo = ui.morph; ui.morph = null;           // an action that asked for its change to be shown moving (Fit, a lens, a tick, another resume)
    const res = await sheet.show(w, r, mo ? { ...mo, ix: mo.ix ?? ui.ix } : null);
    if (my !== seq) return;
    ui.laid = res.laid; ui.fills = res.pages; ui.previewing = false; ui.previewSwitch = false;
    relayout();
    sheet.select(ui.sel, ui.ix);
    sheet.setMissing(missingList(w, r, RS.groupOpts(store.state, r)), ui.ix);
    renderAll();
    renderChip();
    checklist.landed();
    document.body.classList.add('is-ready');
    if (ui.flashAfter){ sheet.flash(ui.flashAfter); ui.flashAfter = null; }
    const pk = `${measureKeyOf(r)}|${lang()}`;
    if (!ui.probed.has(pk)){
      ui.probed.add(pk);
      await sheet.probe(w, r);
      if (my !== seq) return;
      const again = await sheet.show(w, r);
      ui.laid = again.laid; ui.fills = again.pages;
      sheet.select(ui.sel, ui.ix);
      renderAll();
    }
    return true;
  } catch (e){
    console.error(e);
    // place the column even when the draw failed, so only the sheet looks broken
    try { relayout(); renderAll(); } catch (e2){ console.error(e2); }
    toast(t('error.draw', { msg: e.message }), 'bad');
    return false;
  }
}

// The Library (with Compare) and Career are places of their own, drawn left of the sidebar in #scr; everything else is the editor's.
// On a phone they are the whole screen, as they were.
const SCREENS = ['record', 'resumes', 'compare'];
const fullWindow = () => innerWidth < PHONE_MAX && SCREENS.includes(ui.view);
// the layout changes only when the sidebar becomes the whole screen or stops being it (a phone), Export opens or closes, or the start screen's slim column ends
const syncFull = () => { if (!inPlace()) ui.xpWide = false; if ($('#col').classList.contains('is-full') !== fullWindow() || document.body.classList.contains('is-export') !== inPlace() || ui.layout?.slim !== (ui.view === 'welcome')){ if (cur()?.exportMedium) schedule(); relayout(); } };      // the page is drawn again in its medium, or back on a screen
// The macOS desktop app has no title bar (tauri.conf.json: titleBarStyle Overlay): its window buttons float over a band this tall at the top,
// which only drags the window (after-boot.js), so nothing starts above it.
const BAND = window.__TAURI__ && /Macintosh/.test(navigator.userAgent) ? 44 : 0;
// A finger on the page moves the view (canvas.js), not the frame's own document; on a phone the window scrolls the pages, so the browser keeps it
function panFrame(){ const d = sheet?.doc; if (d) d.documentElement.style.touchAction = document.body.dataset.phone === 'true' ? '' : 'none'; }
function relayout(){
  const c = shown();
  if (!c) return;
  const pages = ui.laid?.pages?.length ?? 1;
  // upright on a tablet: the page on top, the sidebar a panel under it; the tabs and the bar stand as a slim column at the right edge, the zoom
  // at the left (Export hides the tabs and the name card: no column there, and the panel takes the share of one that holds no name card)
  const tall = portraitOn(innerWidth, innerHeight) && ui.view !== 'welcome';
  const railed = tall && !$('#ptabs')?.hidden && !inPlace();
  const L = computeLayout({ vw: innerWidth, vh: innerHeight, format: c.format, pages, zoom: 1, wide: fullWindow(), slim: ui.view === 'welcome', oneUp: c.pageLimit === 1, side: side(), final: inPlace(), finalWide: inPlace() && !!ui.xpWide, band: BAND,
    portrait: tall ? { share: railed ? PANEL_SHARE_NAMED : PANEL_SHARE, kb: keyboard(), fold: !!ui.writing, ...(railed ? { left: RAIL_ROOM, right: RAIL_ROOM } : {}) } : null });
  document.body.classList.toggle('is-portrait', !!L.portrait);
  document.body.classList.toggle('is-folded', !!L.portrait && !!ui.writing);
  if (L.portrait){
    document.body.style.setProperty('--panel-gap', `${Math.round(innerHeight - L.col.top + 8)}px`);
    document.body.style.setProperty('--room-mid', `${Math.round(L.view.top + L.view.height / 2)}px`);
  }
  const host = $('#sheet'), box = $('#pages');
  const col = $('#col');
  document.documentElement.style.setProperty('--G', `${G}px`);
  document.documentElement.style.setProperty('--band', `${L.phone ? 0 : L.col.top - G}px`);      // what the window's buttons add to the top gutter
  Object.assign(col.style, { left: `${L.col.left}px`, top: `${L.col.top}px`, width: `${L.col.width}px`, height: `${L.col.height}px` });
  col.classList.toggle('is-full', fullWindow());
  document.body.classList.toggle('is-export', inPlace());
  ui.layout = { ...L, slim: ui.view === 'welcome' };
  syncSide(ui.layout);
  layoutScreen();
  document.body.dataset.phone = String(!!L.phone);
  panFrame();
  // BrewCV doesn't work on a phone yet: a full-screen block, and nothing behind it can be reached (a phone held sideways too). A narrow window on
  // a desktop gets it as well; a tablet never does (Split View, Stage Manager, the keyboard up): it gets the sheet layout
  const small = (!!L.phone && !touchTablet()) || phoneScreen();
  $('#phoneblock').hidden = !small;
  if (small) $('#phoneblock').innerHTML = `<div class="card"><span class="logo"><img src="${logoSrc()}" alt="" width="28" height="28">BrewCV</span><h2 id="phoneblock-h">${h('head.phoneTitle')}</h2><p>${h('head.phoneNote')}</p></div>`;
  for (const id of ['pages', 'col', 'scr']) $(`#${id}`).inert = small;
  syncGarden();
  if (L.phone){
    // on a phone the pages scroll above the bottom sheet
    Object.assign(box.style, { left: `${L.pages.left}px`, top: `${L.pages.top}px`, width: '', height: '' });
    box.firstElementChild.style.height = `${L.pages.content}px`;
    box.firstElementChild.style.width = '1px';
    host.style.left = `${L.sheet.left - L.pages.left}px`;
    host.style.top = `${L.sheet.top - L.pages.top}px`;
    document.body.style.minHeight = `${L.sheet.height + 16 + L.col.height}px`;
    host.style.transform = `translate(0px, 0px) scale(${L.scale})`;
    sheet.setView({ mode: L.stack ? 'stack' : 'spread', page: 0 });
    document.body.dataset.spread = String(L.spread);
    document.body.dataset.stack = String(!!L.stack);
    document.body.dataset.pages = 'phone';
    if (L.stack) ui.page = pageInView(L, scrollOf(), pages); else ui.page = 0;
    ui.zoom = 1; ui.equal = false;
    sheet.setFade([]);
  } else {
    // the pages are a canvas under the whole window; the sidebar sits on it. The camera places the sheet.
    document.body.style.minHeight = '';
    Object.assign(box.style, { left: '0px', top: '0px', width: `${innerWidth}px`, height: `${innerHeight}px` });
    box.firstElementChild.style.height = '0px';
    box.firstElementChild.style.width = '0px';
    sheet.setView({ mode: 'spread', page: 0 });
    canvas.layout(L, c.format);
    document.body.dataset.spread = String(canvas.scene === 'all');
    document.body.dataset.stack = 'false';
    document.body.dataset.pages = canvas.scene;
    // the zoom bar sits at the foot of the page area, under the page
    const zb = $('#zoombar');
    if (zb) zb.style.left = L.portrait ? '' : `${L.view.mid}px`;      // upright, it stands at the left edge (sidebar.css)
  }
  document.body.style.setProperty('--colw', `${L.col.width}px`);
  renderFoot();
  renderChip();
  exporter.drawPages();
}

// The pages scroll in #pages on a big screen, and in the window on a phone.
const scrollOf = () => (ui.layout?.phone ? scrollY : $('#pages').scrollTop);
function scrollPagesTo(top){
  if (ui.layout?.phone) scrollTo({ top, behavior: 'smooth' }); else $('#pages').scrollTo({ top, behavior: 'smooth' });
}
let scrollRaf = 0;
function onPagesScroll(){
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const L = ui.layout;
    if (!L?.stack) return;
    const p = pageInView(L, scrollOf(), ui.fills.length || 1);
    if (p !== ui.page){ ui.page = p; renderFoot(); }
  });
}
function reveal({ page, top, bottom }){
  const L = ui.layout;
  if (!L?.stack) return;
  const view = L.phone ? innerHeight - L.col.height : L.pages.height;
  const y0 = L.sheet.top + top * L.scale, y1 = L.sheet.top + bottom * L.scale;
  const at = scrollOf();
  if (y0 >= at && y1 <= at + view) return;
  scrollPagesTo(Math.max(0, Math.min(y0 - 48, pageTop(L, page) + (y1 - y0 > view ? 0 : Math.max(0, y1 - (L.sheet.top + page * L.pageStep) - view + 48)))));
}

function pick({ variant, label = null, section, page = -1, at = null, words = true }){
  if (ui.fitting || ui.snap || ui.view === 'welcome' || canvas.handed || hands.justDragged() || bank?.justDragged()) return;
  const next = targetOf(ui.ix ?? indexModel(work(), cur()), { variant, label, section });
  if (reviewer) return void reviewer.pick(next);      // a suggester's click opens their menu; nothing is written in place
  // a faded page stays clickable: its blank paper brings it forward, and a line on it is worked on there
  const other = !ui.layout?.phone && page >= 0 && page !== ui.page;
  if (other && next.kind === 'none'){ canvas.goToPage(page); return; }
  // From the page, one click on a line puts the caret in it, where it was clicked (no mode to enter first); while a line is written, a
  // click on another goes on writing there, in the same zoom, whichever job or page it is on. A phone only selects.
  const writes = (next.kind === 'bullet' || next.heading) && !ui.layout?.phone;
  if (side().off && !ui.layout?.phone && next.kind !== 'none'){ openSide(); select(next); return; }
  // a heading (a job's or entry's title and dates, a section's name): a click on its words writes them, a click beside them selects its block
  const head = edit.headOf(next);
  if ((head || next.heading) && !ui.layout?.phone){
    if (!words){ select(head ? { kind: 'job', id: head } : { kind: 'section', id: next.id }); return; }
    if (head) edit.openGuard(next.id);
  } else if (head){      // a phone: the first click selects the job, a second writes
    const s = ui.sel;
    if (!(s.kind === 'job' && s.id === head) && !(s.kind === 'bullet' && (s.job === head || s.owner === head))){ select({ kind: 'job', id: head }); return; }
    edit.openGuard(next.id);
  }
  const go = () => { select(next, { stay: writes }); if (writes && keyOf(ui.sel) === keyOf(next) && !edit.editing){ ui.clickAt = at; edit.startEdit(); } };
  if (other && writes) ui.page = page;      // the page it is on is the bright one once the writing zoom has moved there
  if (ui.writing && writes) onpage.keepView(go); else go();
  if (other && !ui.writing) canvas.goToPage(page);      // a line written there is brought into view by the writing zoom
}
// the page a selection is on (the claim for a bullet, the title for a job), or -1
function pageOfSel(sel){
  const ix = ui.ix ?? indexModel(work(), cur());
  const fact = sel.kind === 'bullet' ? sel.id : sel.kind === 'job' ? ix.work.get(sel.id)?.display?.position : null;
  return fact ? sheet.pageOf(fact, ix) : -1;
}
// a click on the bare canvas (not on a page) puts you at the page level
function bareClick(){ if (ui.view || ui.snap) return; if (ui.sel.kind !== 'none') select(NONE); }
// `keepScroll`: the click was on a row of the job's own lines, where the person is already looking, so the panel stays where it is.
// `stay`: a line clicked on the page, about to be written: the camera stays for the writing zoom to move it.
function select(sel, { keepScroll = false, stay = false } = {}){
  if (!edit.leaving(sel)) return;
  if (sel.kind !== 'none') switcher.close();       // a click on the page never reaches the document, so the name window's outside click does not run
  // a selection made from Record, Design or Export (a row, a form to add something) is looked at in Edit
  const left = ui.view && ui.view !== 'welcome' && sel.kind !== 'none';
  if (left) ui.view = null;
  ui.sel = sel;
  if (ui.previewing){ ui.previewing = false; sheet.endPreview(); }
  sheet.select(sel, ui.ix);
  const was = ui.view;
  const at = ui.layout?.phone ? -1 : pageOfSel(sel);
  if (at >= 0 && at !== ui.page && !stay){ ui.page = at; canvas.goToPage(at); }       // a line on another page, chosen from the panel: that page comes forward
  if (left){ syncFull(); remember(); }         // a selection made in Career is looked at in the editor: the address follows
  dock.renderFoot();
  renderHead();
  // The sidebar opens at its top (the line's versions are what you came for). Only a click on a row of the Outline or the Record,
  // which keeps it where it is, leaves it alone; leaving a view is a new sheet.
  renderBody(!keepScroll || !!was);
  renderChip();
}

// a picture dropped on the editor or on the page asks what it is for; any other file goes through the one door
function dropFile(e){ e.preventDefault(); const list = [...(e.dataTransfer?.files ?? [])], f = list[0]; if (!f) return; if (list.length === 1 && /^image\//.test(f.type) && cur() && !ui.layout?.phone && !['welcome', 'record'].includes(ui.view) && !files.isOpen) design.askPhoto(f); else openFiles(list); }

function closeBodyMenus(){ return [resumes, career, careerView].some(m => m.closeMenus?.()); }
const hoverFact = id => sheet.setHover(id, ui.ix);

function bindChrome(){
  document.body.addEventListener('click', onClick);
  document.addEventListener('keydown', key);
  $('#file').addEventListener('change', e => { const list = [...(e.target.files ?? [])]; e.target.value = ''; if (list.length) openFiles(list); });
  addEventListener('dragover', e => { e.preventDefault(); });
  addEventListener('drop', dropFile);
  // the sidebar column's bare background, above or below the floating card, folds the sidebar: a press that starts there (a drag let go
  // over it is a click on the column too)
  let bare = false;
  $('#col').addEventListener('pointerdown', e => { bare = e.target.id === 'col'; });
  $('#col').addEventListener('click', e => { if (bare && e.target.id === 'col' && document.body.classList.contains('card-float')) toggleSide(); });
}

function renderAll(){ syncIntro(); renderHead(); renderBody(); renderFoot(); }

// Links that act (no href) are buttons to the keyboard and to a screen reader.
function keyboardable(root){
  for (const a of root.querySelectorAll('a[data-act]:not([href]), .vmore[data-act]')){ a.tabIndex = 0; a.setAttribute('role', 'button'); }
}
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role=button][data-act], .vrow[data-act]')){ e.preventDefault(); e.target.click(); }
});
new MutationObserver(() => { keyboardable($('#body')); keyboardable($('#head')); }).observe(document.getElementById('col'), { childList: true, subtree: true });

const resumeName = r => RS.resumeLabel(r);
const isExample = () => /\(fictional\)/.test(record()?.meta?.owner ?? '');

// Views that replace the body card until ← Back or Esc; null is the Edit view.
const VIEWS = {};
let switchTimer = 0;
function setView(v){
  if (files.show(v)){ renderHead(); return; }      // a step of opening a file is a window over the place, which stays as it is
  if (v && !VIEWS[v]) return;
  if (store.state.closed && (!v || ['design', 'export', 'sent'].includes(v))) v = 'resumes';      // nothing is open: no editor, Look or Export
  const was = ui.view;
  if (v === 'export' && !ui.xp) ui.xp = { ids: [store.state.openId], from: was };      // every way into Export is the place, for the open resume
  if (v !== 'export' && v !== 'sent') ui.xp = null;
  ui.focusKept = false;
  if (SCREENS.includes(was) && !ui.layout?.phone) (ui.scrolled ??= {})[was] = scroller().scrollTop;      // each place keeps its scroll (N6)
  ui.view = v;
  const isSheet = x => !x || x === 'design' || x === 'export' || x === 'sent';      // Content (the Edit view), Look and Export
  if (was !== v && !(isSheet(was) && isSheet(v))){ document.body.classList.add('is-switching'); clearTimeout(switchTimer); switchTimer = setTimeout(() => document.body.classList.remove('is-switching'), 520); }      // the garden holds still while a place's tabs and panel move (not between Content, Look and Export, which only swap the panel)
  find.sync();
  syncIntro();                 // the start screen's areas are the editor's again before they are drawn
  if (ui.previewing) endPreview();
  resumes.reset();
  syncFull();                  // on a phone a place is the whole screen
  dock.renderFoot();
  renderHead();
  renderBody(true);
  renderChip();
  if (SCREENS.includes(v) && !ui.layout?.phone) scroller().scrollTop = ui.scrolled?.[v] ?? 0;
  // a place opens with the focus on its tab (the Library: on the selected card); leaving one for the editor puts it on the Editor tab
  if (SCREENS.includes(v) && !SCREENS.includes(was)) (v === 'resumes' && screens.focusSel() || $(`#ptabs [data-p="${placeOf()}"]`) || $('#body [data-act=scr-back]'))?.focus({ preventScroll: true });
  else if (SCREENS.includes(was) && !SCREENS.includes(v) && !ui.focusKept) $(`#ptabs [data-p="${placeOf()}"]`)?.focus({ preventScroll: true });
  remember();
}
// The three places (N1): the Library (and Compare, its mode), the editor (the open resume and everything in its tabs), and Career.
const placeOf = (v = ui.view) => (v === 'resumes' || v === 'compare' ? 'library' : v === 'record' ? 'career' : 'editor');
async function goPlace(p){
  if (p === placeOf() && p !== 'library') return;
  if (ui.writing && !(await edit.cancelEdit())) return;      // a line being written is left first, asking if there is a draft
  if (p === 'career') return dock.setMode('record');
  if (p === 'library') return setView('resumes');
  if (SCREENS.includes(ui.view)) setView(null);
}
// D4: the address follows the place, so the browser's Back and Forward move between places. Ids only, never names.
// a suggester's address keeps their link, so a reload or a tab the browser unloaded joins again (it is dead once the session ends)
const hashOf = (v = ui.view) => (join ? `#join=${join}` : { resumes: '#resumes', compare: '#compare', record: '#record' }[v] ?? '#resume');
let routing = false;
// A jump from a version's list to another resume at the same line: each end of it is a history entry that knows its resume and line, so Back
// (the mouse's too) and Forward reopen them. shortcut: an entry keeps its resume when the person later leaves by other ways, only the next Back to it reopens it.
const lineOf = () => JSON.parse(JSON.stringify(ui.sel));
async function openLine(rid, sel){
  if (!resumes.open(rid, { quiet: true })) return false;
  clearTimeout(timer); timer = null; await redraw();
  select(sel);
  return true;
}
async function jumpTo(rid, sel){
  if (!rid || rid === store.state.openId) return;
  history.replaceState({ rid: store.state.openId, sel: lineOf() }, '', location.href);
  routing = true; try { if (!(await openLine(rid, sel))) return; } finally { routing = false; }
  history.pushState({ rid, sel: JSON.parse(JSON.stringify(sel)) }, '', hashOf());
}
function remember(){ if (!routing && ui.ready && ui.view !== 'welcome' && location.hash !== hashOf()) history.pushState(null, '', hashOf()); }
function route(){
  const s = history.state;
  // refused (a line is being written): the address names the open resume again
  if (s?.rid && s.rid !== store.state.openId && ui.view === null && ui.ready){ routing = true; openLine(s.rid, s.sel).then(ok => { if (!ok) history.pushState({ rid: store.state.openId, sel: lineOf() }, '', hashOf()); }).finally(() => { routing = false; }); return; }
  const v = { '#resumes': 'resumes', '#compare': screens.canCompare() ? 'compare' : 'resumes', '#record': 'record' }[location.hash] ?? null;
  if (ui.view === 'welcome' || (v === null && !SCREENS.includes(ui.view)) || v === ui.view) return;
  routing = true; try { setView(v); } finally { routing = false; }
  if (location.hash !== hashOf()) history.replaceState(null, '', hashOf());
}
addEventListener('popstate', route);
// Esc goes up one level inside a place and never to another: Compare to the grid (the ticks stay); then the selection is cleared
// (a phone's screens are the whole screen: their back button and Esc return to the editor, Compare to the Library)
const leaveView = () => (ui.view === 'compare' ? setView('resumes') : fullWindow() ? setView(null) : ui.view === 'resumes' ? screens.clearSel() : recordTab.clearSel());

// the head is redrawn on every save: the control that had the focus keeps it
const focusKey = el => (el?.id ? `#${el.id}` : el?.dataset?.act ? `[data-act="${el.dataset.act}"]${el.dataset.m ? `[data-m="${el.dataset.m}"]` : ''}${el.dataset.p ? `[data-p="${el.dataset.p}"]` : ''}` : null);
// the card's height as last laid out: asking the card itself in the middle of a change of place would lay the place being left out once more
let headH = 0;
new ResizeObserver(([e]) => { headH = e.target.offsetHeight; }).observe($('#head'));
function renderHead(){
  const ae = document.activeElement, kept = ae && ae.closest?.('#head, #rail, #ptabs') ? focusKey(ae) : null;
  const hd = $('#head'), h0 = headH;
  drawHead();
  // a place that adds or drops a row of the name card (Career's lens) changes its height: the card eases to it, and the panel under it follows, rather than jumping
  // measured once the place is drawn too (a microtask: before the paint), so the card and the place are laid out in one pass
  if (h0 && ui.ready && !reduced()) queueMicrotask(() => {
    const h1 = hd.offsetHeight;
    if (!h1 || h0 === h1) return;
    hd.style.overflow = 'hidden';
    const done = () => { hd.style.overflow = ''; };
    hd.animate([{ height: `${h0}px` }, { height: `${h1}px` }], { duration: 260, easing: 'cubic-bezier(.3, .7, .2, 1)' }).addEventListener('finish', done, { once: true });
  });
  for (const id of ['#head', '#rail', '#ptabs', '#foot']){ const n = $(id); if (n) tierAll(n); }      // styled before the first paint
  if (kept){ const n = $(`#head ${kept}`) ?? $(`#rail ${kept}`) ?? $(`#ptabs ${kept}`); if (n && n !== document.activeElement) n.focus({ preventScroll: true }); }
}
let saidSave = '';
function drawHead(){
  // on the start screen the header area is the logo, the name and the tagline
  if (document.body.classList.contains('is-intro')){ $('#head').innerHTML = onboarding.headHtml(); $('#rail').innerHTML = ''; $('#ptabs').hidden = true; return; }
  const r = shown();
  const st = persist.status;
  const saving = st.status === 'saving' || st.status === 'pending';
  const saveText = st.status === 'error' ? t('ux1.saveFailed') : saving ? t('head.saving') : t('ux1.savedDevice');
  // the head is drawn afresh, so a live region inside it is unreliable: say the end of a save through #announce
  if (saveText !== saidSave){ if (saidSave && !saving && $('#announce')) $('#announce').textContent = saveText; saidSave = saveText; }
  // Saved is an icon: a check (saved), a turning arrow (saving), a triangle (not saved); the words are in its tip and for a screen reader
  const saved = `<span class="si ${st.status === 'error' ? 'bad' : saving ? 'wait' : 'ok'}" aria-hidden="true">${icon(st.status === 'error' ? 'warn' : saving ? 'saving' : 'check', { role: 'control' })}</span><span class="sr">${esc(saveText)}${st.status === 'error' && st.error ? ': ' + esc(st.error) : ''}</span>`;
  const snap = snapNow();
  const file = fileLine();
  const sent = sentLine(), from = fromLine();
  const notices = `${ui.exampleChip && isExample() ? `<div class="hrow notice examplechip" role="status"><span class="small" title="${esc(t('toast.thisIsExample'))}">${esc(t('ux3b.exampleChip'))}</span><button class="ghost sm" data-act="example-ok" aria-label="${esc(t('body.close'))}">${icon('close', { role: 'inline' })}</button></div>` : ''}
    ${st.code === 'folder-changed' ? `<div class="hrow notice" role="alert"><span class="small">${esc(st.error)}</span><span class="btns"><button class="sm" data-act="folder-compare">${h('save.folderCompare')}</button><button class="sm" data-act="folder-overwrite">${h('save.folderOverwrite')}</button></span></div>` : ''}
    ${ui.saveNote ? `<div class="hrow notice" role="status"><span class="small">${esc(t('save.note'))}${ui.persisted === false ? ' ' + esc(t('save.noteStorage')) : ''}</span><button class="sm" data-act="save-note-ok">${h('save.noteOk')}</button></div>` : ''}
    ${snap ? `<div class="hrow notice snapbar" role="status"><span>${esc(snapBarText(snap))}</span><button class="sm" data-act="snap-close">${withArrows(h('ux1.backToResume'))}</button></div>` : ''}
    ${ui.reconnect ? `<div class="hrow notice"><span class="small">${h('head.reconnectNote', { name: ui.reconnect.name })}</span><button class="sm" data-act="reconnect">${h('head.reconnect')}</button></div>` : ''}
    ${ui.readOnly && !join ? `<div class="hrow notice" role="status"><span class="small">${h('i8.readOnly')}</span></div>` : ''}
    ${suggestionCount() ? `<div class="hrow"><button class="sm sgpill" data-act="goto" data-v="suggestions">${h('sg.count', { n: suggestionCount() })}</button></div>` : ''}
    ${space.last?.inbox.length ? `<div class="hrow notice"><span class="small">${h('i8.inbox', { n: space.last.inbox.length })}</span><button class="sm" data-act="inbox-read">${h('i8.inboxRead')}</button></div>` : ''}`;
  const savedState = `<span class="savestate ${st.status === 'error' ? 'bad' : 'muted'}" id="savestate" tabindex="0" data-tip="${esc(savedTip())}" data-tip-pos="b">${saved}${st.linked ? `<span class="sr"> · ${esc(t('head.linkedFolder'))}: ${esc(st.linked)}</span>` : ''}</span>`;
  const mode = dock.modeOf(), closed = !!store.state.closed;
  const tab = (m, key) => `<button role="tab" id="tab-${m}" data-act="mode" data-m="${m}" aria-selected="${mode === m}" aria-controls="body" tabindex="${mode === m || (m === 'edit' && !['edit', 'record', 'design', 'export'].includes(mode)) ? 0 : -1}" ${(m === 'design' || m === 'record') && ui.snap ? 'disabled' : ''} ${closed && m !== 'record' ? `aria-disabled="true" title="${esc(t('close.tip'))}"` : ''}>${h(key)}</button>`;
  if (!ui.layout?.phone){
    // One name card in every place: the name and Export inset at its end. It names the open resume; in the Library resumes ticked for
    // Compare win, under a tag line saying so. A selected resume is named at the inspector's top, not here.
    const place = SCREENS.includes(ui.view), editorHere = !place, lib = placeOf() === 'library' ? screens.target() : null, tg = lib?.kind === 'ticked' ? lib : { ids: [store.state.openId], kind: 'open' };      // a selected one is named by the inspector
    const rs = tg.ids.map(id => RS.savedOf(store.state, id)).filter(Boolean), many = rs.length > 1;
    // Career with no resume open, or showing the whole career: the card is the career file, and Export is the file's
    const lens = placeOf() === 'career' && !!RS.savedOf(store.state, store.state.openId), lensV = ui.careerWhole ? 'whole' : 'picks';
    const file = placeOf() === 'career' && (!lens || lensV === 'whole'), none = !rs.length && closed && !file;
    if (!many) ui.deckFold = false;
    const counts = file ? careerView.fileCounts() : null;
    const tag = file ? `<div class="htag"><span class="htagl">${h('cv.yourCareer')}</span></div>` : tg.kind === 'ticked' ? `<div class="htag"><span class="htagl is-other">${h('hc.tagTicked', { n: rs.length })}</span></div>` : '';      // the open resume needs no tag
    const name = file ? `<span class="docname is-file"><span class="dn">${esc(record().basics?.name || t('cv.yourCareer'))}</span><span class="dt">career.json · ${h('cv.nJobs', { n: counts.jobs })} · ${h('cv.nLangs', { n: counts.langs })}</span></span>`
      : none ? `<span class="docname is-none"><span class="dn">${h('close.none')}</span></span>`
      : editorHere
      ? `<button class="docname" id="docname-btn" data-act="switcher" aria-haspopup="dialog" aria-expanded="${switcher.isOpen}" aria-controls="switcher" title="${esc(t('head.docTitle'))}"><span class="dn" id="docname">${cardName(cur(), { cue: true, code: !ui.snap })}</span></button>`
      : !many ? `<button class="docname" ${rs[0]?.id === store.state.openId ? 'data-act="place" data-p="editor"' : `data-act="sw-open" data-id="${esc(rs[0]?.id ?? '')}"`} title="${esc(t('ux6e.open', { name: resumeName(rs[0]) }))}"><span class="dn">${cardName(rs[0], { code: rs[0]?.id === store.state.openId && !ui.snap })}</span></button>`
        : deckHtml(rs, screens.inspected());
    const stub = file ? `<button class="hstub" data-act="cv-filemenu" aria-haspopup="menu" aria-expanded="false" data-tip="${esc(t('cv.exportFile'))}|" aria-label="${esc(t('cv.exportFile'))}">${icon('fileout', { role: 'header' })}<span>${h('ux2.modeExport')}</span></button>`
      : `<button class="hstub" data-act="export-place" data-tip="${esc(many ? t('hc.exportMany', { n: rs.length }) : t('hc.exportOne', { name: resumeName(rs[0]) }))}|" aria-label="${esc(many ? t('hc.exportMany', { n: rs.length }) : t('hc.exportOne', { name: resumeName(rs[0]) }))}">${icon('fileout', { role: many ? 'control' : 'header' })}<span>${h('ux2.modeExport')}${many ? ` <b class="hn">${rs.length}</b>` : ''}</span></button>`;
    // Career with a resume open: the card's bottom row says whether Career shows its picks (the rest dimmed) or the whole career
    const lensRow = lens ? `<div class="hrow hlens"><div class="seg fill" role="group" aria-label="${esc(t('lens.label'))}">${['whole', 'picks'].map(v => `<button type="button" data-act="lens" data-v="${v}" aria-pressed="${lensV === v}">${h(`lens.${v}`)}</button>`).join('')}</div></div>` : '';
    document.body.dataset.lens = lens ? lensV : '';
    $('#head').classList.toggle('is-lens', lens && lensV === 'picks');
    $('#head').classList.toggle('is-place', place);
    $('#head').classList.toggle('is-many', many);
    $('#head').dataset.layers = many ? String(Math.min(rs.length, 3) - 1) : '0';
    $('#head').innerHTML = `
    <div class="hrow top"><div class="hmain">${tag}${name}</div></div>
    ${none ? `<div class="hrow sentrow"><span class="dnote">${h('close.hint')}</span></div>` : ''}
    ${editorHere && sent ? `<div class="hrow sentrow"><span class="dsent">${esc(sent)}</span></div>` : ''}
    ${ui.view === 'compare' ? screens.placeCard('compare') : ''}
    ${rs.length || file ? stub : ''}
    ${notices}
    ${lensRow}`;
    $('#head').classList.toggle('is-file', file);
    drawRail(savedState, many, rs.length || file ? stub.replace('class="hstub"', 'class="wexport"') : '');      // folded, Export is the way's strip's last cell
  } else {
  $('#ptabs').hidden = true;
  const meta = r && !store.state.closed ? [r.format === 'us-letter' ? t('paper.letter') : t('paper.a4'),
    r.pageLimit === 0 ? t('head.anyLength') : r.pageLimit ? t('head.pages', { n: r.pageLimit }) : null].filter(Boolean).join(' · ') : '';
  const savebtn = `<button class="sm filebtn ${file.stale ? 'stale' : ''}" data-act="save-file" id="filestate" title="${esc(t('save.title', { name: SAVE_FILE_NAME }) + ' · ' + file.text)}">${h('ux3b.saveFile')}<span class="sr"> · ${esc(file.text)}</span></button>`;
  $('#head').innerHTML = `
    <div class="hrow top">
      ${logoBtn(28)}
      <button class="docname" id="docname-btn" data-act="switcher" aria-haspopup="dialog" aria-expanded="${switcher.isOpen}" title="${esc(t('head.docTitle'))}"><span class="dn" id="docname">${esc(store.state.closed ? t('close.none') : resumeName(cur()))}<span aria-hidden="true"> ${icon('caret', { role: 'inline' })}</span></span><span class="dt">${esc(meta)}</span>${from ? `<span class="dfrom">${esc(from)}</span>` : ''}${sent ? `<span class="dsent">${esc(sent)}</span>` : ''}</button>
      ${r && !store.state.closed ? langButton(r) : ''}
      ${savedState}
      ${savebtn}
      <button class="tool" data-act="menu" aria-haspopup="true" aria-expanded="${ui.menu}" title="${esc(t('head.menuTitle'))}" aria-label="${esc(t('head.menuTitle'))}">${icon('more')}</button>
    </div>
    <div class="hrow modes">
      <div class="seg" role="tablist" aria-label="${esc(t('ux2.modes'))}">${tab('edit', 'ux2.modeEdit')}${tab('record', 'ux3b.modeRecord')}${tab('design', 'ux2.modeDesign')}${tab('export', 'ux2.modeExport')}</div>
    </div>
    ${notices}
    ${ui.menu ? menuHtml() : ''}`;
  $('#rail').innerHTML = ''; cornerEl.innerHTML = '';
  }
  headMoments(sent);
}

// Several ticked: a deck of names, one row each (they wrap, never cut), the inspector's resume marked; from four, the list folds to its first two
const DECK_LONG = 4, DECK_KEEP = 2;
function deckHtml(rs, insp){
  const shown = ui.deckFold ? rs.slice(0, DECK_KEEP) : rs;
  const more = rs.length >= DECK_LONG ? `<li class="hmore"><button class="hmorebtn" data-act="hc-fold" aria-expanded="${!ui.deckFold}">${h(ui.deckFold ? 'hc.more' : 'hc.fold', { n: rs.length - DECK_KEEP })}</button></li>` : '';
  return `<ul class="hdeck" aria-label="${esc(t('hc.tagTicked', { n: rs.length }))}">${shown.map(r => `<li ${r.id === insp ? 'class="is-insp" aria-current="true"' : ''}>${icon('document', { role: 'inline' })}<span class="hln">${nameHtml(resumeName(r))}</span></li>`).join('')}${more}</ul>`;
}
// Export opens the Export place for what the card names, with the view to come back to
const openExport = () => { const ids = (placeOf() === 'library' ? screens.target().ids : [store.state.openId]).filter(Boolean); if (ids.length) exporter.open(ids, ui.view ?? null); };

// ---- the bar (a desktop): the app's own level at the column's foot, the same in every place: the brand (home: Resumes), Saved, undo and redo,
// then the "?" (the one menu: the drink, help, settings and files) and the fold. Folded, it is the bottom strip. ----
function drawRail(saved = '', many = false, exp = ''){
  const hs = store.history, tp = side().off ? 'l' : 't';
  $('#rail').innerHTML = `<button type="button" class="brand" data-act="place" data-p="library" data-tip="BrewCV|${esc(t('way.homeTip'))}" data-tip-pos="${tp}" aria-label="${esc(t('way.home'))}">${markHtml()}<span>BrewCV</span></button>
    <div class="rhist" role="group" aria-label="${esc(t('ux6b.history'))}">
      <span class="rsaved">${saved}</span>
      ${ib('undo', 'undo', t('foot.undo'), hs.next ? t('foot.undoWhat', { what: hs.next, n: hs.undo }) : t('foot.undoN', { n: hs.undo }), hs.undo ? '' : 'disabled', tp)}
      ${ib('redo', 'redo', t('foot.redo'), hs.nextRedo ? t('foot.redoWhat', { what: hs.nextRedo }) : t('foot.redo'), hs.redo ? '' : 'disabled', tp)}
    </div>
    <span class="rgap"></span>
    <span class="rhelp">${ui.menu ? appMenuHtml() : ''}${ib('menu', 'help', t('way.menu'), '', `aria-haspopup="true" aria-expanded="${!!ui.menu}"`, tp)}</span>
    ${ib('side-fold', side().off ? 'left' : 'right', t(side().off ? 'uxs.sideShow' : 'uxs.sideHide'), keyText('Ctrl', '\\'), `aria-expanded="${!side().off}" aria-controls="body"`, tp)}`;
  drawPlaces(many, exp);
}
// The rows both menus share: open, link or unlink the folder, history
const fileRows = linked => `<button role="menuitem" data-act="goto" data-v="import">${h('menu.open')}</button>
    <button role="menuitem" data-act="${linked ? 'unlink' : 'link'}" ${'showDirectoryPicker' in window || tauriApi() || linked ? '' : `disabled title="${esc(t('menu.linkNeeds'))}"`}>${linked ? h('menu.unlink', { name: linked }) : h('menu.link')}</button>
    <button role="menuitem" data-act="goto" data-v="history">${h('menu.history')}</button>`;
// The "?" menu (a desktop): Tea or Coffee and light or dark, then help and settings, then the files
function appMenuHtml(){
  const linked = persist.status.linked, d = drink(), dark = resolveTheme(themePref()) === 'dark';
  const pill = k => `<button type="button" aria-pressed="${k === d}" ${k === d ? 'disabled' : `data-act="drink-switch" data-to="${k}"`}>${h(`m11.${k}`)}</button>`;
  return `<div class="menu card appmenu" role="menu" aria-label="${esc(t('way.menu'))}">
    <div class="mdrink"><span class="seg" role="group" aria-label="${esc(t('way.drink'))}">${pill('tea')}${pill('coffee')}</span>${ib('theme-toggle', dark ? 'moon' : 'sun', t('intro.dark'), '', `aria-pressed="${dark}"`, 'l')}</div>
    <hr>
    <button role="menuitem" data-act="help">${h('ux2.shortcuts')}</button>
    <button role="menuitem" data-act="goto" data-v="settings">${h('menu.settings')} <span class="muted">${settings.versionHtml()}</span></button>
    ${liveSession.can ? `<button role="menuitem" data-act="goto" data-v="live">${h(liveSession.on ? 'live.menuOn' : 'live.menu')}</button>` : ''}
    <a role="menuitem" href="${SOURCE_URL}/blob/main/docs/PRIVACY.md" target="_blank" rel="noopener">${h('priv.link')}</a>
    <a role="menuitem" href="${SOURCE_URL}" target="_blank" rel="noopener">${h('src.link')}</a>
    <hr>
    ${fileRows(linked)}
    <hr>
    <button role="menuitem" data-act="example">${h('menu.example')}</button>
    ${delBtn('data-act="start-over"', t('menu.startOver'), { row: true })}
  </div>`;
}
// The way: one row, two levels, read left to right: Your career → Resumes (the app's places, buttons one step above the card),
// then Content → Look (this resume's sheets, the card's own folder tabs), then Export inside the card. Only the open tab says its name; the others are
// drawings, with the name and the key in the tip. In Career and the Library, Content and Look open the resume the card names; with several ticked they rest.
function drawPlaces(many = false, exp = ''){
  const pt = $('#ptabs'), here = placeOf(), ed = here === 'editor', mode = dock.modeOf(), closed = !!store.state.closed;
  const cur = ed ? (mode === 'design' ? 'design' : 'edit') : here;
  const tip = (name, line, key) => `${esc(name)}|${esc(line)}${key ? ` ${esc(t('ux6h.key', { key: keyText(key) }))}` : ''}`;
  const face = (k, name) => `${wayIcon(k)}<span class="ww">${esc(name)}</span>`;
  const place = (k, name, key) => `<button class="wtab ${cur === k ? 'is-on' : ''}" data-act="place" data-p="${k}" ${cur === k ? 'aria-current="page"' : ''} data-tip="${tip(name, t(`way.${k}Tip`), key)}" data-tip-pos="b" aria-label="${esc(name)}">${face(k, name)}</button>`;
  const id = placeOf() === 'library' ? screens.target().ids[0] : store.state.openId;
  const sheet = (m, name, key) => `<button role="tab" class="wtab ${cur === m ? 'is-on' : ''}" id="tab-${m}" ${ed ? `data-act="mode" data-m="${m}"` : `data-act="sheet" data-m="${m}" data-id="${esc(id ?? '')}"`} aria-selected="${cur === m}" aria-controls="body"
    tabindex="${cur === m || (m === 'edit' && cur !== 'design') ? 0 : -1}" ${m === 'design' && ui.snap ? 'disabled' : ''} ${many || closed ? 'aria-disabled="true"' : ''} data-tip="${tip(name, closed ? t('close.tip') : many ? t('way.oneAtATime') : t(`way.${m}Tip`), key)}" data-tip-pos="b" aria-label="${esc(name)}">${face(m, name)}</button>`;
  pt.hidden = false;
  pt.setAttribute('aria-label', t('ux6h.places'));
  const next = pt.cloneNode(false);
  next.innerHTML = `<div class="wplaces">${place('career', t('ux6h.placeCareer'), 'R')}${place('library', t('ux6h.placeLibrary'), 'W')}</div>
    <div class="wsheets" role="tablist" aria-label="${esc(t('ux2.modes'))}">${sheet('edit', t('ux2.modeEdit'), 'E')}${sheet('design', t('ux2.modeDesign'))}</div>${exp}`;
  const ns = [...next.childNodes];
  if (pt.childNodes.length === ns.length) [...pt.childNodes].forEach((c, i) => morph(c, ns[i])); else pt.replaceChildren(...ns);
  $('#col').classList.toggle('is-l-open', cur === 'design');      // the card's corner under Look is square while Look is open, where the tab hides it
}
// The way is redrawn with the head, on every save: its tabs are patched in place (attributes and words), so a change of place eases (the
// width, the name) and the open tab's rise plays once, when it opens, never on a save
function morph(a, b){
  if (a.nodeName !== b.nodeName || a.childNodes.length !== b.childNodes.length){ a.replaceWith(b); return; }
  if (a.nodeType === 3){ if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== 1) return;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  const bs = [...b.childNodes];
  [...a.childNodes].forEach((c, i) => morph(c, bs[i]));
}
// What scrolls in a place: the list inside the Library's pane, else #scr (Career, a phone)
const scroller = () => $('#scr #scr-list') ?? $('#scr');
// A pane's marks: a shadow under its pinned header once scrolled, a fade at its foot while there is more below
function paneMarks(){
  const el = $('#scr #scr-list'); if (!el) return;
  el.classList.toggle('is-top', el.scrollTop > 2);
  el.classList.toggle('is-more', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
}
// #scr holds the Library and Career: the list runs from the left gutter to the seam, the sidebar's height. Its box is the whole window, so the
// mat it carries and scrolls (drinks.css) reaches every edge; its padding keeps the list where it was. The rail and the sidebar stand over it.
function layoutScreen(){
  const L = ui.layout, scr = $('#scr');
  if (L?.phone) scr.style.padding = '';
  if (!L || L.phone || scr.hidden) return;
  if (L.portrait){ Object.assign(scr.style, { left: '0px', top: '0px', height: `${innerHeight}px`, width: `${innerWidth}px`, padding: `${L.view.top + G}px ${G}px ${innerHeight - L.col.top + G}px ${G}px` }); return; }      // the room above the panel
  const w = Math.max(0, L.col.left - L.railW - 2 * G);
  Object.assign(scr.style, { left: '0px', top: '0px', height: `${innerHeight}px`, width: `${innerWidth}px`, padding: `${L.col.top}px ${innerWidth - G - w}px ${G}px ${G}px` });
}


// "Saved on this device", and under it where the file stands
const savedTip = () => {
  const st = persist.status, saving = st.status === 'saving' || st.status === 'pending';
  return `${st.status === 'error' ? t('ux1.saveFailed') : saving ? t('head.saving') : t('ux1.savedDevice')}|${fileLine().text}`;
};

// "from <parent>": a copy says what it was made from, under its name
function fromLine(){
  const r = RS.savedOf(store.state, store.state.openId), p = r && !ui.snap ? RS.parentOf(store.state, r) : null;
  return p ? t('ux6f.from', { name: RS.resumeLabel(p) }) : '';
}
// "Sent to Company - Role · 2026-10-11": the open resume's latest send, under its name (none until it has been sent)
function sentLine(){
  const r = RS.savedOf(store.state, store.state.openId), snap = r && !ui.snap ? RS.snapshotsOf(r).at(-1) : null, send = snap?.sends.at(-1);
  return send && RS.sendLabel(send) ? `${t('ux1.sentTo2', { to: RS.sendLabel(send) })} · ${send.date || snap.at.slice(0, 10)}` : '';
}

// ---- moments in the header ----
// Another resume was opened: its name slides in. A snapshot was taken: a small copy of the page drops into the name, and the "Sent to"
// line appears under it. All of it after the fact: the head already says the new thing.
let namedId;
function headMoments(sent){
  const id = store.state.openId, dn = $('#docname');
  if (dn && namedId !== undefined && id !== namedId) play(dn, [{ opacity: 0.2, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }], { key: 'name', name: 'switch:name' });
  if (dn || namedId === undefined) namedId = id;      // in the Library or Career there is no name card: the new name slides in when the editor shows it
  if (ui.sentEnter && sent){
    ui.sentEnter = false;
    play($('#head .dsent'), [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { key: 'sent', name: 'snapshot:line', delay: 160, fill: 'backwards' });
  }
}
function snapshotTaken(){
  ui.sentEnter = true;
  const box = ui.layout?.phone ? null : sheet.pageBoxes()[ui.page], to = $('#docname-btn')?.getBoundingClientRect();
  if (!box || !to) return;
  const from = canvas.screenRect(box);
  const g = ghost(from, '<i></i><i></i><i></i><i></i><i></i>', 'mo-ghost mo-mini');
  fly(g, from, { left: to.left + 6, top: to.top + 2, width: 22, height: 31 }, { key: 'snapshot', ms: 'slow', name: 'snapshot:drop' });
}

// "n changes not saved to a file", "Saved to file 10 min ago", or "Not saved to a file yet"
function fileLine(){
  const { last, changes } = persist.fileState;
  if (!last) return { text: t('save.never'), stale: true };
  if (changes) return { text: t('save.changes', { n: changes }), stale: true };
  const mins = Math.max(0, Math.round((Date.now() - new Date(last.at)) / 60000));
  const rtf = new Intl.RelativeTimeFormat(uiLang(), { numeric: 'auto', style: 'short' });
  const when = mins < 1 ? rtf.format(0, 'second') : mins < 60 ? rtf.format(-mins, 'minute') : mins < 1440 ? rtf.format(-Math.round(mins / 60), 'hour') : rtf.format(-Math.round(mins / 1440), 'day');
  return { text: t('save.ago', { when }), stale: false };
}
function refreshFileLine(){
  const b = $('#filestate'), l = fileLine();
  if (b){ const sr = b.querySelector('.sr'); if (sr) sr.textContent = ` · ${l.text}`; b.classList.toggle('stale', l.stale); b.title = `${t('save.title', { name: SAVE_FILE_NAME })} · ${l.text}`; }
  const f = $('#fileline'); if (f) f.textContent = l.text;
  const sv = $('#savestate'); if (sv) sv.dataset.tip = savedTip();
}
setInterval(refreshFileLine, 30000);

function langButton(r){
  const L = r.lang ?? 'en';
  const n = missingList(work(), r, RS.groupOpts(store.state, r)).length;
  const inUse = langsInUse(record());
  const open = ui.langMenu === 'resume';
  return `<span class="langs lang-menu"><button class="sm langbtn ${inUse.includes(L) ? '' : 'off'}" id="langbtn" data-act="lang-menu" aria-haspopup="menu" aria-expanded="${open}" aria-label="${esc(t('head.langGroup'))}: ${esc(langName(L))}${n ? esc(t('head.langMissing', { n })) : ''}" ${ui.snap ? 'disabled' : ''} title="${esc(langName(L))}${n ? esc(t('head.langMissing', { n })) : ''}">${esc(L.toUpperCase())} ${icon('caret', { role: 'inline' })}${n ? `<span class="badge">${n}</span>` : ''}</button>
    ${open ? langMenuHtml({ for: 'resume', current: L, inUse, more: ui.langMore, label: t('head.langGroup'),
      count: l => (ui.langCounts?.[l] ?? null), removable: removableLangs(store.state) }) : ''}</span>`;
}
// how many texts each language lacks, were the open resume switched to it (English has none, unless the resume is in a group)
function langCounts(langs){
  const g = RS.groupOpts(store.state, cur());
  return Object.fromEntries(langs.map(l => { const c = structuredClone(cur()); switchLang(c, l, work()); return [l, missingList(work(), c, g).length]; }));
}
async function openLangMenu(){
  if (ui.langMenu === 'resume'){ ui.langMenu = null; renderHead(); return; }
  switcher.close();
  ui.menu = false; ui.langMenu = 'resume'; ui.langMore = false;
  const inUse = langsInUse(record());
  await Promise.all(inUse.map(l => loadCatalogue(l)));
  ui.langCounts = langCounts(inUse);
  renderHead();
  focusMenu('.langpop');
}
async function useLanguage(to, { add = false } = {}){
  ui.langMenu = null;
  switcher.close({ focusBack: true });
  if (to === lang() && !add){ renderHead(); return; }
  ui.sel = NONE;
  await loadCatalogue(to);
  store.commit(d => { if (add) addLangInUse(d.record, to); switchLang(d.cur, to, d.record); }, add ? t('undo.addLanguage', { lang: langName(to) }) : t('undo.language', { lang: langName(to) }));
  const n = missingList(work(), cur(), RS.groupOpts(store.state, cur())).length;
  toast(t('toast.langNow', { lang: langName(to) }) + (n ? ' ' + t('toast.langMissing', { n, lang: langName(to) }) : ''));
}

// The inverse of adding a language: it leaves the list when no resume and no version uses it, and says why when one does
function removeLanguage(l){
  ui.langMenu = null;
  switcher.close({ focusBack: true });
  try {
    store.commit(d => { removeLang(d, l); }, t('ux6c.undoRemoveLang', { lang: langName(l) }));
    toast(t('ux6c.langRemoved', { lang: langName(l) }), '', true);
  } catch (e){ toast(errText(e), 'warn'); }
  renderHead();
}

// The name window's languages: what each of the resume's languages has left to write, once their words are in
async function loadLangCounts(){
  const langs = resumeLangs(cur());
  await Promise.all(langs.map(l => loadCatalogue(l)));
  ui.langCounts = { ...ui.langCounts, ...langCounts(langs) };
  switcher.counts();
}

// A phone's "?" corner: help and info at the end of its foot (dock.js): the shortcuts, privacy, the source, the version. A desktop has the bar's "?" menu.
function cornerHtml(){
  const open = !!ui.corner;
  return `<span class="corner">${open ? `<div class="menu card cornermenu" role="menu" aria-label="${esc(t('uxr.help'))}">
    <button role="menuitem" data-act="help">${h('ux2.shortcuts')}</button>
    <a role="menuitem" href="${SOURCE_URL}/blob/main/docs/PRIVACY.md" target="_blank" rel="noopener">${h('priv.link')}</a>
    <a role="menuitem" href="${SOURCE_URL}" target="_blank" rel="noopener">${h('src.link')}</a>
    <button role="menuitem" data-act="goto" data-v="settings">${h('uxs.about')} <span class="muted">${settings.versionHtml()}</span></button>
  </div>` : ''}${ib('corner', 'help', t('uxr.help'), '', `aria-haspopup="true" aria-expanded="${open}"`, 'l')}</span>`;
}
const drawCorner = () => { cornerEl.innerHTML = ''; if (ui.layout?.phone) renderFoot(); };      // a desktop's "?" is the bar's
const closeCorner = () => { if (!ui.corner) return false; ui.corner = false; drawCorner(); return true; };

function menuHtml(){
  const linked = persist.status.linked;
  return `<div class="menu card" role="menu">
    ${fileRows(linked)}
    <hr>
    <button role="menuitem" data-act="goto" data-v="settings">${h('menu.settings')}</button>
    <hr>
    <button role="menuitem" data-act="example">${h('menu.example')}</button>
    <hr>
    ${delBtn('data-act="start-over"', t('menu.startOver'), { row: true })}
  </div>`;
}

const introNow = () => ui.view === 'welcome' && ['welcome', 'lang'].includes(onboarding.step);
let wasIntro = null, wasQuiet = null;
function syncIntro(){
  const welcome = ui.view === 'welcome';
  // the start screen (and the language question that follows a choice on it) is laid out in the editor's own areas
  const intro = introNow();
  document.body.classList.toggle('is-intro', intro);
  onboarding.stage(intro);
  syncGarden();
  // onboarding from scratch is a quiet editor: the page and the question panel, nothing else
  const quiet = welcome && !['welcome', 'lang'].includes(onboarding.step);
  document.body.classList.toggle('is-quiet', quiet);
  // leaving the start screen for the editor, or the quiet editor for the whole one: the change is shown moving (src/ui/arrive.js)
  const left = wasIntro === true && !intro && !quiet, opened = wasQuiet === true && !quiet && !intro;
  wasIntro = intro; wasQuiet = quiet;
  if (left) requestAnimationFrame(() => arrive.fromStart({ sheet }));
  else if (opened) requestAnimationFrame(() => arrive.fromQuiet());
}
function renderBody(animate = false){
  syncIntro();
  let el = $('#body');
  if (!record() || !cur()){ el.innerHTML = `<p class="muted">${h('body.loading')}</p>`; return; }
  // the Library and Career are drawn in #scr, left of the sidebar, and their inspector (the selected resume or entry) in the sidebar's body; a phone draws them in the body
  const there = SCREENS.includes(ui.view) && !ui.layout?.phone, scr = $('#scr');
  document.body.classList.toggle('has-scr', there);
  scr.hidden = !there;
  if (there){ $('#body').dataset.view = $('#body').dataset.mode = 'inspector'; el = scr; layoutScreen(); }
  else if (scr.innerHTML) scr.innerHTML = '';
  const s = ui.sel, before = el.dataset.view;
  const inner = () => (there ? $('#scr #scr-list') : null) ?? el;
  const keep = animate ? 0 : inner().scrollTop, keepSide = there && !animate ? $('#body').scrollTop : 0;      // a new panel opens at its top: not asked, since asking lays out the one being left
  // a record form with something typed in it is not redrawn under the caret; one you have left or not changed is, and the focus stays where it was
  // (a place's inspector is in the sidebar's body: the focus may be there)
  const ae = document.activeElement, fh = there && $('#body').contains(ae) ? $('#body') : el;
  const typing = !animate && fh.contains(ae) && ae.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea') && !!ae.closest('[data-form], .ce-ed');
  if (typing && ae.value !== ae.defaultValue) return;
  const had = typing && ae.id ? { id: ae.id, start: ae.selectionStart, end: ae.selectionEnd } : null;
  // a tick or a switch redraws the panel; the control that had the focus keeps it: found by what it is, else by its place
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  const q = v => String(v).replace(/["\\]/g, '\\$&');
  const keyOf = e => {
    const d = e.dataset ?? {};
    if (e.id) return `#${CSS.escape(e.id)}`;
    for (const k of ['on', 'item', 'secon', 'jobon', 'same', 'cmp']) if (d[k] !== undefined) return `input[data-${k}="${q(d[k])}"]`;
    if (d.act) return `[data-act="${q(d.act)}"]${d.id ? `[data-id="${q(d.id)}"]` : ''}${d.g ? `[data-g="${q(d.g)}"]` : ''}${d.v ? `[data-v="${q(d.v)}"]` : ''}${d.sel ? `[data-sel="${q(d.sel)}"]` : ''}`;
    return null;
  };
  const tabs0 = !animate && !had && ae && ae !== fh && fh.contains(ae) ? [...fh.querySelectorAll(FOCUSABLE)] : null;
  const at0 = tabs0 ? tabs0.indexOf(ae) : -1, key0 = tabs0 ? keyOf(ae) : null;
  if (ui.snap && !ui.view && !snapNow()) ui.snap = null;
  const finish = () => {
    bank?.render();      // the word bank's own window, while Skills is selected
    tierAll(el); if (there) tierAll($('#body'));      // styled before the first paint, so no button fades its shadow in
    // a step between two lines of one kind of panel does not animate; a new kind of panel fades in once (opacity only)
    el.classList.remove('anim-in');
    if (animate && el.dataset.view !== before){ void el.offsetWidth; el.classList.add('anim-in'); }
    if (there){ const side = $('#body'); side.classList.remove('anim-in'); if (animate && el.dataset.view !== before){ void side.offsetWidth; side.classList.add('anim-in'); } }      // the sidebar's panel fades with its place, the same fade
    inner().scrollTop = animate ? 0 : keep;
    paneMarks();
    // Export's panel is the sidebar's width; only when its content does not fit the height does it widen (until Export is left)
    if (inPlace() && !ui.layout?.phone && !ui.xpWide && el.scrollHeight > el.clientHeight + 1){ ui.xpWide = true; relayout(); }
    if (there) $('#body').scrollTop = animate ? 0 : keepSide;
    if (had){ const n = document.getElementById(had.id); if (n && n !== document.activeElement){ n.focus(); try { n.setSelectionRange(had.start, had.end); } catch { /* not a text box */ } } }
    else if (at0 >= 0){
      const now = [...fh.querySelectorAll(FOCUSABLE)];
      const to = (key0 && fh.querySelector(key0)) || (now.length === tabs0.length ? now[at0] : null);
      if (to && to !== document.activeElement) to.focus({ preventScroll: true });
    }
  };
  if (ui.snap && !ui.view){
    el.innerHTML = VIEWS.snapshot();
    el.dataset.view = el.dataset.mode = 'snapshot';
    finish();
    return;
  }
  if (ui.view && VIEWS[ui.view]){
    // don't redraw a form under the caret (the claim editor and write-in box excepted)
    if (!animate && ui.view === 'welcome' && el.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]):not([type=radio]), textarea') && !document.activeElement.closest('.editor, .writein')) return;
    el.innerHTML = VIEWS[ui.view]();
    el.dataset.view = ui.view;
    el.dataset.mode = ui.view;
    if (ui.view === 'record') recordTab.afterRender();
    screens.after[ui.view]?.();
    finish();
    if (ui.view === 'record') recordTab.refocus();
    if (ui.view === 'export' && !ui.layout?.phone) el.querySelector('.exstat')?.insertAdjacentHTML('beforeend', `<div class="exfit">${dock.barsHtml()}</div>`);      // the page fill lives in Export, once: at the end of the status row (a desktop has no Fit; a phone's foot keeps it)
    return;
  }
  // Edit is whatever is selected: nothing selected is the Outline, a job is its lines, a line its versions (a phone has no Outline: its
  // Edit says how to pick a line)
  const outline = s.kind === 'none' && !ui.layout?.phone;
  const main = outline ? edit.outlineView() : s.kind === 'bullet' && s.section === 'skills' ? edit.sectionView({ kind: 'section', id: 'skills' }, s) : s.kind === 'bullet' ? edit.bulletView(s) : s.kind === 'job' ? edit.jobView(s, { details: false }) + checklist.outlineHtml(s.id) : s.kind === 'section' ? edit.sectionView(s)
    : ['header', 'record', 'add', 'kind'].includes(s.kind) ? career.panel(s) : edit.noneView();
  el.innerHTML = main + jobTail(s) + (s.kind === 'none' ? `<p class="muted tiny privacy">${h('body.privacy')}</p>` : '');
  el.dataset.mode = outline ? 'outline' : 'edit';
  el.dataset.view = outline ? 'outline' : s.kind;
  el.dataset.editing = edit.editing ? edit.editing.mode : '';
  finish();
  edit.afterRender();
  checklist.afterRender();
  placeCard();
}

// Under a job or a line of one: its details, and the way to the rest of the record. Under anything else that
// belongs to a group (About you, a skill, an education line), only the way into the record.
function jobTail(s){
  if (!['job', 'bullet', 'record'].includes(s.kind)) return '';
  const g = groupOf(work(), s);
  if (!g) return '';
  const w = ui.ix?.work.get(g);
  const link = `<p class="allrec"><button class="sm ghost" data-act="open-record" data-g="${esc(g)}">${withArrows(h('ux3b.allRecord'))}</button></p>`;
  return (w ? career.detailsHtml(g) : '') + link;
}


function sectionTitle(id){
  const s = ui.ix.sections.get(id);
  const own = shown().sections?.find(x => x?.id === id)?.label;
  return (typeof own === 'string' ? own : own?.[lang()]) ?? record().i18n?.[lang()]?.sections?.[id] ?? s?.title ?? (id === 'header' ? t('section.header') : id);
}
const textOfFact = id => (id && cur().overrides?.[id]) ?? chooseVariant(ui.work, id, cur()).v?.text ?? '';

function fillText(){
  const last = (ui.fills ?? []).at(-1);
  if (!last) return '';
  const over = ui.fills.find(p => p.overflow > 0);
  return over ? t('foot.overflowOn', { page: over.page }) : `${ui.fills.length > 1 ? t('foot.pageSep', { page: ui.fills.length }) : ''}${t('foot.full', { pct: (100 * last.used / last.usable).toFixed(1) })}`;
}
const renderFoot = () => { dock.renderFoot(); renderOverflow(); };

// A page that overflows shows a dashed line at the bottom margin, and the lines below it faded. Drawn over the page in the app's
// own layer, never in the page: what prints is untouched.
let ovBoxes = [];
function renderOverflow(){
  const el = $('#ovlay');
  if (!el) return;
  ovBoxes = [];
  if (!ui.layout?.phone && !ui.preview && ui.view !== 'welcome'){
    const boxes = sheet.pageBoxes();
    (ui.fills ?? []).forEach((p, i) => { if (p.overflow > 0 && boxes[i]) ovBoxes.push({ ...boxes[i], extra: p.overflow }); });
  }
  if (el.children.length !== ovBoxes.length) el.innerHTML = ovBoxes.map(() => '<div class="ov"><i class="ov-veil"></i><i class="ov-line"></i></div>').join('');
  placeOverflow();
}
function placeOverflow(){
  const el = $('#ovlay');
  ovBoxes.forEach((b, i) => {
    const o = el?.children[i];
    if (!o) return;
    const r = canvas.screenRect({ left: b.left, top: b.limit, width: b.width, height: b.top + b.height - b.limit + b.extra });
    Object.assign(o.style, { left: `${r.left.toFixed(1)}px`, top: `${r.top.toFixed(1)}px`, width: `${r.width.toFixed(1)}px`, height: `${r.height.toFixed(1)}px` });
  });
}

// The layers over the page (the job's frame, the breadcrumb that says which job and how many of its lines are on, the tools) are
// src/ui/onpage.js's; the shell only says when to draw them again
function renderChip(){ onpage?.render(); hands?.refresh(); placeCard(); }

// ---- The editor card follows the selection (a desktop, the editor's Content). It lives in the sidebar column, its x never changes, only as tall as
// what it holds; it aims at the visible part of what is selected and moves only when that leaves its span, by as little as it must (the glide is CSS).
// Nothing selected is the map, at home under the name card. The page never moves for it: the camera is the page's own. It stays above the bar. ----
const CARD_IN = 24;
function placeCard(){ placeCardNow(); string?.update(); }      // the string follows the card and the selection
function placeCardNow(){
  const body = $('#body'), col = $('#col'), head = $('#head');
  const float = !!body && !ui.layout?.phone && !ui.view && !ui.snap && !side().off && !document.body.classList.contains('is-intro') && !document.body.classList.contains('is-quiet') && ['outline', 'edit'].includes(body.dataset.mode);
  body?.classList.toggle('is-float', float);
  document.body.classList.toggle('card-float', float);
  if (!float){ if (cardY){ cardY = 0; body?.style.removeProperty('--card-y'); } return; }
  const r = ui.sel.kind === 'none' ? null : onpage?.selRect?.();
  const foot = $('#rail').getBoundingClientRect().top - G, home = head.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(head).marginBottom) || 0);
  const bank = $('#bankcard'), below = bank && !bank.hidden ? 8 + Math.max(160, .45 * innerHeight) : 0;      // the word bank keeps its room under the card
  const h = body.scrollHeight, most = Math.max(0, foot - home - h - below);
  let y = cardY;
  if (!r) y = 0;
  else {
    const vh = innerHeight, at = r.top + r.height < 8 ? 8 : r.top > vh - 8 ? vh - 8 : Math.max(r.top, 8), top = home + y, span = Math.max(CARD_IN, Math.min(h, foot - below - top) - CARD_IN);
    if (at < top + CARD_IN) y = at - CARD_IN - home; else if (at > top + span) y = at - span - home;
  }
  y = Math.round(Math.max(0, Math.min(y, most)));
  if (y !== cardY){ cardY = y; body.style.setProperty('--card-y', `${y}px`); }
}
// the map lists the sections by page: drawn again when the page's split or its fill has changed
let mapSig = '';
function mapChanged(){
  const sig = JSON.stringify([sheet.sectionsByPage(), (ui.fills ?? []).map(f => Math.round(100 * f.used / f.usable))]);
  if (sig === mapSig) return;
  mapSig = sig;
  if ($('#body')?.dataset.mode === 'outline' && !ui.view) renderBody();
}
// a meter was clicked: bring that page into view (stacked pages on a phone scroll; on a desktop the camera travels)
function goToPage(i){
  const L = ui.layout, n = ui.fills.length || 1;
  if (L && !L.phone){ canvas.goToPage(i); renderFoot(); return; }
  ui.page = Math.max(0, Math.min(n - 1, i));
  if (L?.stack) scrollPagesTo(pageTop(L, ui.page));
  renderFoot();
}

async function onClick(e){
  const tg = e.target.closest('[data-act]');
  if (ui.menu && (!e.target.closest('.menu') || e.target.closest('.appmenu a')) && tg?.dataset.act !== 'menu') setTimeout(() => { ui.menu = false; renderHead(); });      // a link opens its tab first
  if (ui.corner && tg?.dataset.act !== 'corner' && !(e.target.closest('.cornermenu') && !e.target.closest('a'))) setTimeout(closeCorner);      // a link opens its tab first
  if (ui.langMenu && !e.target.closest('.langpop') && tg?.dataset.act !== 'lang-menu'){ ui.langMenu = null; renderHead(); }
  if (!e.target.closest('.langpop, .rowmenu') && tg?.dataset.act !== 'lang-menu-body') closeBodyMenus();      // a click on a row menu's own item is its act's to handle, which needs the row it came from
  if (!tg || !tg.dataset.act) return;
  const act = tg.dataset.act, id = tg.dataset.id;
  if (await onpage.act(act, tg)) return;
  if (await find.act(act, tg)) return;
  if (await recordTab.act(act, tg)) return;
  if (await switcher.act(act, tg)) return;
  if (act === 'goto'){ ui.menu = false; ui.corner = false; setView(tg.dataset.v); return; }
  if (await dock.act(act, tg)) return;
  if (await checklist.act(act, tg)) return;
  if (await onboarding.act(act, tg)) return;
  if (await settings.act(act, tg)) return;
  if (await livehost.act(act, tg)) return;
  if (await sugs.act(act, tg)) return;
  if (await career.act(act, tg)) return;
  if (act === 'view-back'){ setView(null); return; }
  if (act === 'place'){ goPlace(tg.dataset.p); return; }
  if (act === 'scr-back'){ leaveView(); return; }
  if (await screens.act(act, tg)) return;
  if (await resumes.act(act, tg)) return;
  if (await files.act(act, tg)) return;
  if (await exporter.act(act, tg)) return;
  if (await design.act(act, tg)) return;
  if (await edit.act(act, tg)) return;
  switch (act){
    case 'export-place': openExport(); break;
    case 'lens': ui.careerWhole = tg.dataset.v === 'whole'; renderHead(); if (ui.view === 'record') renderBody(); break;
    case 'sheet': {      // Content or Look from Career or the Library: the resume the card names, then that sheet
      if (tg.getAttribute('aria-disabled') === 'true') { tg.dispatchEvent(new Event('tip-now', { bubbles: true })); break; }      // why it rests: its hint, shown at once
      if (id && id !== store.state.openId && !resumes.open(id)) break;
      await dock.setMode(tg.dataset.m); break;
    }
    case 'hc-fold': ui.deckFold = !ui.deckFold; renderHead(); break;
    case 'menu': ui.menu = !ui.menu; if (ui.menu) switcher.close(); renderHead(); if (ui.menu) focusMenu(ui.layout?.phone ? '.menu' : '.appmenu'); break;
    case 'select-record': {
      const d = tg.dataset;
      select({ kind: 'record', what: d.what, ...(d.group ? { group: d.group } : {}), ...(d.key ? { key: d.key } : {}), id });
      break;
    }
    case 'help': if (ui.menu){ ui.menu = false; renderHead(); } closeCorner(); help.toggle(); break;
    case 'corner': ui.corner = !ui.corner; if (ui.corner && ui.menu){ ui.menu = false; renderHead(); } drawCorner(); if (ui.corner) focusMenu('.cornermenu'); break;
    case 'deselect': select(NONE); break;
    case 'select-header': select({ kind: 'header' }); break;
    case 'select-section': select({ kind: 'section', id }); sheet.flash(id); break;
    case 'select-job': select({ kind: 'job', id }); break;
    case 'select-fact': select({ kind: 'bullet', id, section: tg.dataset.section ?? 'summary', ...(tg.dataset.owner ? { owner: tg.dataset.owner } : {}) }); break;
    case 'lang-menu': openLangMenu(); break;
    case 'lang-more': ui.langMore = true; renderHead(); focusMenu('.langpop [data-act=lang-add]'); break;
    case 'lang': if ((tg.dataset.for ?? 'resume') === 'resume') useLanguage(tg.dataset.lang); break;
    case 'lang-add': if ((tg.dataset.for ?? 'resume') === 'resume') useLanguage(tg.dataset.lang, { add: true }); break;
    case 'lang-remove': if ((tg.dataset.for ?? 'resume') === 'resume') removeLanguage(tg.dataset.lang); break;
    case 'select-bullet': {
      const job = ui.ix.highlight.get(id);
      select(job ? { kind: 'bullet', id, job, section: 'experience' } : { kind: 'bullet', id, section: 'summary' });
      break;
    }
    case 'use-version': useVersion(tg.closest('.vlist, .obvlist, .cvlist')?.dataset.fact ?? ui.sel.id, tg.dataset.v); break;
    case 'drink-switch': switchDrink(); break;
    case 'drink-set': setDrink(tg.dataset.m); break;          // the start screen's two cups
    case 'theme-toggle': setThemePref(resolveTheme(themePref()) === 'dark' ? 'light' : 'dark'); break;
    case 'chip-undo': store.undo(); dropChip(); break;
    case 'toast-act': { const run = toastAct; toastAct = null; $('#toast').classList.remove('on'); run?.(); break; }
    case 'toast-undo': if (store.history.undo === toastAt) store.undo(); else dropToastUndo(); break;
    case 'undo': stepHistory('undo'); break;
    case 'redo': stepHistory('redo'); break;
    case 'side-fold': toggleSide(); break;
    case 'fit': if (placeOf() === 'editor') runFit(); break;      // a phone's screen holds Fit
    case 'actual': openActual(); break;
    case 'fullscreen': toggleFullscreen(); break;
    case 'open': ui.menu = false; pickFile(); break;
    case 'link': ui.menu = false; linkFolder(); break;
    case 'unlink': ui.menu = false; await persist.unlink(); await space.sync(); renderHead(); toast(t('toast.unlinked')); break;
    case 'reconnect': reconnect(); break;
    case 'inbox-read': files.openFiles(await space.load(space.last.inbox)); break;
    case 'save-file': ui.menu = false; review.saveFlow(tg); break;
    case 'review-open': review.open(tg); break;
    case 'save-note-ok': ui.saveNote = false; renderHead(); break;
    case 'folder-compare': files.compareFolder(); break;
    case 'folder-overwrite': await persist.overwriteFolder(); renderHead(); break;

    case 'checkpoint': ui.menu = false; await persist.checkpoint(t('checkpoint.named', { date: new Date().toLocaleString() })); toast(t('toast.checkpointSaved')); renderHead(); break;
    case 'example': ui.menu = false; await loadExample(); toast(t('toast.exampleOpen')); break;
    case 'example-ok': ui.exampleChip = false; renderHead(); break;
  }
}

// a version under the pointer, or a version of the card's list with the focus on it, is previewed on the page
const previewRow = e => {
  const row = e.target.closest?.('.vrow[data-v], .obvopt[data-v], .cvo[data-v]');
  if (!row || !row.dataset.v || ui.fitting || edit.editing?.panel || (row.classList.contains('cur') && !edit.editing)) return;      // while a line is written its own version is previewed too: the draft is what differs
  if (ui.hoverV === row.dataset.v) return;
  const fact = row.closest('.vlist, .obvlist, .cvlist')?.dataset.fact;
  if (!fact) return;
  ui.hoverV = row.dataset.v;
  previewVersion(fact, row.dataset.v);
};
document.addEventListener('mouseover', previewRow);
document.addEventListener('focusin', e => { if (e.target.closest?.('.cvlist')) previewRow(e); });
const leaveRows = e => {
  const list = e.target.closest?.('.vlist, .obvlist, .cvlist');
  if (!list || list.contains(e.relatedTarget)) return;
  ui.hoverV = null;
  endPreview();
};
document.addEventListener('mouseout', leaveRows);
document.addEventListener('focusout', e => { if (e.target.closest?.('.cvlist')) leaveRows(e); });

async function previewVersion(factId, vid){
  const r = structuredClone(cur());
  ui.previewing = true; ui.hoverFact = factId;
  let res;
  try {
    pickVersion(store.state.record, r, factId, vid);      // on the copy: an edit on this resume is set aside there, and a locked line is not previewed
    res = await sheet.preview(work(), r, factId, { kind: 'hover', words: factId, ix: ui.ix });      // the words move from one version to the other
  } catch { ui.previewing = false; ui.hoverFact = null; return; }       // the version was deleted under the pointer: nothing to show
  if (!ui.previewing) return sheet.endPreview({ kind: 'hover', words: factId, ix: ui.ix });
  ui.fills = res.pages; renderFoot();
}
async function endPreview(){
  if (!ui.previewing) return;
  ui.previewing = false;
  const back = ui.hoverFact, sw = ui.previewSwitch; ui.hoverFact = null; ui.previewSwitch = false;
  const res = await sheet.endPreview(back ? { kind: 'hover', words: back, ix: ui.ix } : sw ? { kind: 'switch' } : null);
  if (ui.preview){ ui.preview = null; relayout(); }    // back to the open resume's size and view
  if (res){ ui.fills = res.pages; renderFoot(); }
  sheet.select(ui.sel, ui.ix);
  if (back) edit.redraft();      // a line being written gets its draft on the page again
}
// A live review's change under the pointer (src/ui/suggestions.js, reviewer.js): drawn on a copy, never committed. mo: the morph,
// with the picture held while it is looked at; liveEnd draws the resume as it is again, with a picture of its own if one is given.
async function livePreview(w, r, mo){
  ui.previewing = true; ui.livePrev = mo;
  const res = await sheet.preview(w, r, mo.words ?? null, mo);
  if (ui.livePrev === mo && res){ ui.fills = res.pages; renderFoot(); }
}
async function liveEnd(picture = null){
  const mo = ui.livePrev;
  if (!mo) return;
  ui.livePrev = null; ui.previewing = false;
  const res = await sheet.endPreview({ kind: mo.kind, words: mo.words, ...(picture ? { picture } : {}) });
  if (res){ ui.fills = res.pages; renderFoot(); }
  sheet.select(ui.sel, ui.ix);
}
async function previewRecipe(r, fact = null, w = work()){
  ui.previewing = true;
  const my = ui.previewSeq = (ui.previewSeq ?? 0) + 1;
  if (!fact) ui.previewSwitch = true;            // another resume under the pointer: the page crossfades to it, and back
  const res = await sheet.preview(w, r, fact, fact ? null : { kind: 'switch' });
  if (!ui.previewing || my !== ui.previewSeq) return;
  // Another saved resume can be another paper size or page count. The column never moves:
  // its first page is shown in the space the open resume's page has.
  if (r.format !== shown().format || res.laid?.pages?.length !== ui.laid?.pages?.length){
    ui.preview = { format: r.format };
    const L = ui.layout, a = pageSize(shown().format), b = pageSize(r.format);
    sheet.setView({ mode: 'single', page: 0 });
    sheet.setFade([]);
    const k = Math.min(a.h / b.h, a.w / b.w, 1.2);
    if (L.phone){
      $('#sheet').style.top = `${L.sheet.top + (L.stack ? $('#pages').scrollTop : 0)}px`;
      $('#sheet').style.transform = `translate(0px, 0px) scale(${L.scale * k})`;
    } else {
      // its first page, where the bright page was, a little larger or smaller to fill the same room
      const c = canvas.cam;
      canvas.showOnly({ k: c.k * k, x: c.x + pageLeft(canvas.geo, ui.page) * c.k, y: c.y });
    }
  } else if (ui.preview){ ui.preview = null; relayout(); }
  ui.fills = res.pages; renderFoot();
}

function useVersion(factId, vid){
  ui.previewing = false; ui.hoverV = null; ui.hoverFact = null;
  if (edit.editing?.fact === factId && !edit.editing.panel){ edit.pickWhileWriting(vid); return; }
  const v = ui.ix.variants.get(vid);
  store.commit(d => pickVersion(d.record, d.cur, factId, vid), t('undo.useVersion', { n: v?.n ?? '?' }));      // an edit on this resume is set aside, not lost
}


async function runFit(){
  if (ui.fitting || !cur() || ui.snap) return;
  const pre = sheet.take({ kind: 'fit', ix: ui.ix });      // how the page is now, before Fit draws its candidates in the frame
  ui.fitting = true; renderFoot();
  const w = work();
  const before = structuredClone(cur());
  try {
    await sheet.probe(w, before);
    const res = await fit(w, before, {
      measure: r => sheet.measure(w, r),
      layout: r => sheet.layout(w, r),
    });
    if (res.error){ toast(res.errorKey ? t(res.errorKey) : res.error, 'bad'); return; }
    ui.lastFit = res.report;
    const changed = JSON.stringify(res.recipe) !== JSON.stringify(before);
    if (changed){ ui.morph = { kind: 'fit', pre }; store.commit(d => { d.cur = res.recipe; }, t('undo.fit')); }
    toast(fitSummary(res.report) + (changed ? ' ' + t('toast.ctrlZUndoes') : ''), res.report.converged ? '' : 'warn');
    if (changed) fitChip(res.report);
    await offerAfterFit(w, before, res);
  } catch (e){
    console.error(e); toast(t('fit.stopped', { msg: errText(e) }), 'bad');
  } finally {
    ui.fitting = false;
    await redraw();
  }
}

// After Fit, on a resume it could suit better: the other layout, columns on page 1 only, or the look's next spacing or size step
// (src/columns-fit.js). Each is a dry run of Fit, never applied without the click; one Undo takes it back.
async function offerAfterFit(w, before, res){
  const io = { fitDry: r => fit(w, r, { measure: x => sheet.measure(w, x), layout: x => sheet.layout(w, x) }), arrange: r => sheet.arrange(w, r) };
  const o = await fitOffer(before, res, io);
  if (!o) return;
  const pc = x => Math.round(x);
  const stepName = st => [st.density && t(`cols.step.${st.density}`), st.size && t(`cols.step.${st.size}`)].filter(Boolean).join(t('cols.stepAnd'));
  const [msg, label] = o.kind === 'first' ? [t('cols.offerFirst', { n: res.report.pages.length }), t('cols.btnFirst')]
    : o.kind === 'one' && o.step ? [t('cols.offerOneStep', { fill: pc(o.fill), to: pc(o.to), step: stepName(o.step) }), t('cols.btnOneStep', { step: stepName(o.step) })]
    : o.kind === 'one' ? [t('cols.offerOne', { fill: pc(o.fill), to: pc(o.to) }), t('cols.btnOne')]
    : o.kind === 'two' ? [o.fill > FILL_BAND[1] ? t('cols.offerTwoOver', { fill: pc(o.fill), more: o.more, to: pc(o.to) }) : t('cols.offerTwoOut', { n: o.dropped, more: o.more, to: pc(o.to) }), t('cols.btnTwo')]
    : [t('cols.offerFill', { fill: pc(o.fill), to: pc(o.to), step: stepName(o.step) }), t('cols.btnFill', { step: stepName(o.step) })];
  toast(msg, '', false, false, { label, run: () => store.commit(d => { d.cur = structuredClone(o.recipe); }, label) });
}

// The chip sits by Fit's place and never over the page: in the sidebar, just under the Fit button in the name card, at the card's right edge; on a phone it stays above the sheet.
function placeChip(el){
  const L = ui.layout;
  for (const k of ['left', 'right', 'top', 'maxWidth']) el.style[k] = '';
  if (!L || L.phone) return;
  const btn = $('.fitslot .fit'), ft = (btn ?? $('#body')).getBoundingClientRect();      // under a Fit button (a phone's), else at the panel's top
  Object.assign(el.style, { left: `${Math.round(Math.max(L.col.left + 8, ft.right - el.offsetWidth - (btn ? 0 : 8)))}px`, top: `${Math.round(btn ? ft.bottom + 6 : ft.top + 8)}px`, maxWidth: `${L.col.width - 16}px` });
}
// After Fit: what it did, in a chip that stays until the next change (dropChip runs when the history moves), with Undo. Fit only chose among wordings that were already there.
let chipEl = null, chipAt = -1;
function dropChip(now = false){
  const el = chipEl; chipEl = null; chipAt = -1;
  if (!el) return;
  const a = now ? null : play(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px)' }], { kind: 'leave', ms: 'fast', fill: 'forwards', name: 'chip:out' });
  if (a) a.finished.catch(() => {}).then(() => el.remove()); else el.remove();
}
function fitChip(rep){
  const shorter = rep.swaps.filter(x => x.lines[1] < x.lines[0]).length, longer = rep.swaps.filter(x => x.lines[1] > x.lines[0]).length;
  const same = rep.swaps.length - shorter - longer, out = rep.dropped.length, added = rep.added.length;
  const parts = [shorter && t('ux4.chipShorter', { n: shorter }), longer && t('ux4.chipLonger', { n: longer }), same && t('ux4.chipSwapped', { n: same }),
    out && t('ux4.chipOut', { n: out }), added && t('ux4.chipAdded', { n: added })].filter(Boolean);
  dropChip(true);
  if (!parts.length) return;
  chipEl = document.createElement('div');
  chipEl.className = 'fitchip'; chipEl.setAttribute('role', 'status');
  chipEl.innerHTML = `<span>${esc(parts.join(' · '))}</span><button class="sm" data-act="chip-undo">${h('foot.undo')}</button>`;
  document.body.append(chipEl);
  placeChip(chipEl);
  chipAt = store.history.undo;
  play(chipEl, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { kind: 'arrive', fill: 'backwards', name: 'chip:in' });
}

// the first line of Fit's report (src/fit.js formatReport, which the CLI prints in English)
function fitSummary(r){
  const pages = r.pages.map(x => t(x.held ? 'fit.pageHeld' : 'fit.page', { page: x.page, fill: x.fill })).join(' · ');
  return t(r.converged ? 'fit.inBand' : 'fit.notInBand', { n: r.rounds, pages, lo: r.band[0], hi: r.band[1] });
}

// the panel redraws on leaving a line, which drops the focus to the body: Edit's tab takes it
function backToTab(){ if (document.activeElement === document.body || !document.activeElement) $('#tab-edit')?.focus({ preventScroll: true }); }
// the line being written is left first (its text kept, as Esc does), so undo never runs under an open draft
const stepHistory = async kind => { if (edit.editing) await edit.cancelEdit(); store[kind](); };
function key(e){
  if (menuKey(e)) return;
  const typing = isTyping(e.target);
  const mod = e.ctrlKey || e.metaKey;
  if (typing && mod && isKey(e, 'z', 'y')) return;      // the text box's own undo
  if (e.key === 'F11' && !mod && !e.altKey && !e.shiftKey){ e.preventDefault(); toggleFullscreen(); return; }      // full screen is F11, in a text box too; a plain F is a letter
  if (mod && !e.altKey && isKey(e, 'z')){ e.preventDefault(); stepHistory(e.shiftKey ? 'redo' : 'undo'); return; }
  if (mod && isKey(e, 'y')){ e.preventDefault(); stepHistory('redo'); return; }
  if (mod && !e.altKey && isKey(e, 's')){ e.preventDefault(); if (!e.isComposing && e.keyCode !== 229) review.saveFlow(); return; }
  if (mod && isKey(e, 'o')){ e.preventDefault(); switcher.openOrFocus(); return; }
  if (mod && !e.altKey && isKey(e, '\\') && !ui.layout?.phone && ui.view !== 'welcome'){ e.preventDefault(); toggleSide(); return; }      // the sidebar folds to the rail and back (sidewidth.js)
  // the app's search: the first press is ours, the next one (the field has the focus) is the browser's own find; a dialog keeps its keys
  if (isFindKey(e) && ui.view !== 'welcome' && !inFind() && !e.target.closest?.('dialog, [aria-modal=true]')){ e.preventDefault(); find.open(); return; }
  if (typing || e.isComposing || e.keyCode === 229) return;      // an IME at work is typing too
  if (isDrinkKey(e)){ e.preventDefault(); switchDrink(); return; }          // Shift+F: tea or coffee, in place
  if (ui.view === 'welcome') return;                    // the introduction and the questions have their own keys
  if (ui.snap && e.key !== 'Escape') return;           // a snapshot is read-only
  if (e.key === 'Escape'){
    if (help.isOpen){ help.close(); return; }
    if (switcher.isOpen){ switcher.close({ focusBack: true }); return; }
    if (ui.menu){ ui.menu = false; renderHead(); $('#rail [data-act=menu]')?.focus(); return; }
    if (closeCorner()){ $('[data-act=corner]')?.focus(); return; }
    if (ui.langMenu){ ui.langMenu = null; renderHead(); $('#langbtn')?.focus(); return; }
    if (closeBodyMenus()) return;
    if (edit.key(e)) return;
    if (SCREENS.includes(ui.view)){ leaveView(); return; }      // up one level inside the place, never to another
    if (inPlace()){ exporter.back(); return; }      // Export: back where it was opened from
    if (ui.view){ setView(null); return; }
    if (ui.snap){ setSnap(null); renderAll(); return; }
    if (ui.previewing){ endPreview(); return; }
    // up one level (writing a line is left by edit.js before this); a job, or a line in one, is the job level, and one Esc
    // goes to the page. At the page level, the sidebar folds and the view zooms out
    const next = up(ui.sel);
    if (next.kind !== 'none'){ select(next); return; }
    if (ui.sel.kind !== 'none'){ select(NONE); backToTab(); return; }
    foldForAll(ui.layout);      // the sidebar folds away, and the pages centre in the whole window
    dock.allTheWayOut();
    return;
  }
  const place = !mod && !writes(e) && !e.shiftKey && { KeyW: 'library', KeyE: 'editor', KeyR: 'career' }[e.code];
  if (place){ e.preventDefault(); goPlace(place); return; }      // W E R: the three places, in a row, by where the keys sit (Z E R on AZERTY)
  if (edit.key(e)) return;
  if (e.key === '?' && !mod && !writes(e)){ e.preventDefault(); help.toggle(); return; }
  if (e.key === '/' && !mod && !writes(e) && ui.view !== 'welcome'){ e.preventDefault(); find.open(); return; }      // the way in where a browser or a window keeps Ctrl+F
  if (placeZoom.key(e)) return;      // the Library and Career zoom their own cards
  if (dock.onKey(e)) return;
  // the arrows walk the page; inside the panel, the timeline or a menu they belong to what has the focus
  if (e.target.closest?.('#col, #timeline, #help, #switcher')) return;
  // between the pages: Page Up and Page Down, and the side arrows when nothing is selected
  if (!mod && !e.altKey && !ui.layout?.phone && (e.key === 'PageDown' || e.key === 'PageUp' || (ui.sel.kind === 'none' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')))){
    e.preventDefault(); canvas.travel(e.key === 'PageDown' || e.key === 'ArrowRight' ? 1 : -1); return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){
    const id = step(sheet.order(ui.ix), ui.sel, e.key === 'ArrowDown' ? 1 : -1);
    if (typeof id === 'string'){ e.preventDefault(); select(lineSel(ui.ix, id)); }
    return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ui.sel.kind === 'bullet' && ui.sel.section !== 'skills'){
    const vs = versionsOf(ui.ix, ui.sel.id, lang());
    const at = vs.findIndex(v => v.id === chooseVariant(ui.work, ui.sel.id, cur()).v?.id);
    const next = vs[at + (e.key === 'ArrowRight' ? 1 : -1)];
    if (next){ e.preventDefault(); useVersion(ui.sel.id, next.id); }
  }
}

// The canvas roll of a drink switch (matroll.js) is the whole mat, so a zoomed view comes back to the fit first and the switch plays after it
async function switchDrink(){
  if (!ui.layout?.phone && (ui.zoom ?? 1) !== 1){
    canvas.reset();
    await new Promise(r => { const t = setTimeout(r, 1200); document.addEventListener(PAGES_MOVED, () => { clearTimeout(t); r(); }, { once: true }); });
  }
  toggleDrink();
}
async function toggleFullscreen(){
  const win = globalThis.__TAURI__?.window?.getCurrentWindow?.();      // the desktop app: the window itself, which Esc does not leave (the page's full screen is left by Esc)
  if (win){
    try { await win.setFullscreen(!(await win.isFullscreen())); await syncWinFull(); relayout(); } catch { toast(t('toast.noFullscreen'), 'warn'); }
    return;
  }
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.()
    // ask the browser to hand Esc to the page: one press steps up a level, and holding it leaves full screen (Chrome and Edge)
    .then(() => navigator.keyboard?.lock?.(['Escape']).catch(() => {}))
    .catch(() => toast(t('toast.noFullscreen'), 'warn'));
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) navigator.keyboard?.unlock?.(); });
// The desktop app's full screen has no title bar, so the top edge brings one back: a bar with the window's controls (src/ui/workbench.css, .fsbar)
const fsWin = () => globalThis.__TAURI__?.window?.getCurrentWindow?.();
async function syncWinFull(){
  const w = fsWin(); if (!w) return;
  const on = await w.isFullscreen().catch(() => false);
  document.body.classList.toggle('is-fs', on);
  if (on) for (const [act, key] of [['min', 'fs.minimise'], ['exit', 'fs.exit'], ['close', 'fs.close']]){ const b = document.querySelector(`.fsbar [data-fs=${act}]`); if (b) b.title = b.ariaLabel = t(key); }
}
let fullBarAt = () => {};
function mountFullBar(){
  const w = fsWin(); if (!w || document.querySelector('.fsbar')) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="fsbar" role="toolbar" aria-label="BrewCV"><b>BrewCV</b>
    <button type="button" data-fs="min">${icon('minus')}</button><button type="button" data-fs="exit">${icon('full')}</button><button type="button" data-fs="close">${icon('close')}</button></div>`);
  // The bar comes down when the pointer is within 24 px of the top edge and stays while it is on the bar or within 28 px of it; it goes 0.7 s after the pointer
  // has left, and comes straight back if the pointer returns while it eases out (a hover rule flickered as the bar moved under a still pointer)
  const fsbar = document.querySelector('.fsbar');
  let away = 0;
  // y: the pointer's, from the page's own stream of moves (canvas.js sheetOver: the frame's moves are in it too, which a listener on this document does not get); undefined: it left
  fullBarAt = y => {
    if (!document.body.classList.contains('is-fs')) return;
    const shown = fsbar.classList.contains('show');
    if (y !== undefined && (y <= 24 || (shown && y <= fsbar.offsetHeight + 28))){ clearTimeout(away); away = 0; fsbar.classList.add('show'); }
    else if (shown && !away) away = setTimeout(() => { away = 0; if (!fsbar.matches(':focus-within')) fsbar.classList.remove('show'); }, 700);
  };
  fsbar.addEventListener('click', async e => {
    const b = e.target.closest('[data-fs]'); if (!b) return;
    if (b.dataset.fs === 'min') w.minimize();
    else if (b.dataset.fs === 'close') w.close();
    else { await w.setFullscreen(false); await syncWinFull(); relayout(); }
  });
}
function openActual(){
  if (!cur()) return;
  document.body.classList.add('is-actual');
  openActualSize({ work: work(), recipe: structuredClone(shown()), laid: ui.laid, onClose: () => document.body.classList.remove('is-actual') });
}

// Every file goes through one door (src/ui/files.js); `ui.pickMode` says who asked.
async function openFiles(list){
  const mode = ui.pickMode ?? null, file = list[0]; ui.pickMode = null;
  try {
    if (mode === 'photo' || (list.length === 1 && /^image\//.test(file.type))) return await design.setPhoto(file);
    if (mode === 'theme') return design.importTheme(await file.text(), file.name);
    return await files.openFiles(mode ? [file] : list, mode);      // a mode (Compare, Check a saved file) is about one file
  } catch (e){ toast(`${file.name}: ${errText(e)}`, 'bad'); }
}
function pickFile(mode = null){ ui.pickMode = mode; $('#file').click(); }
function download(text, name, type = 'application/json'){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

// Save to file: everything in one file with a fixed name. Desktop downloads it; a touch device opens the
// share sheet when it can. The page never asks for file access. Resolves true once the file was delivered.
let saving = null;
function saveToFile(){ return saving ??= doSaveToFile().finally(() => { saving = null; }); }
async function doSaveToFile(){
  if (!store.state.record) return false;
  if (edit.editing) await edit.cancelEdit();      // the line being written is kept on this resume first, so the file has it
  try {
    const f = await persist.prepareFile();
    const touch = !matchMedia('(pointer: fine)').matches;
    const file = new File([f.text], f.name, { type: 'application/json' });
    let how = 'download';
    if (touch && navigator.canShare?.({ files: [file] })){
      try { await navigator.share({ files: [file], title: SAVE_FILE_NAME }); how = 'share'; }
      catch (e){ if (e?.name === 'AbortError') return false; how = 'download'; }      // cancelled: do nothing; refused: download
    }
    if (how === 'download') download(f.text, f.name);
    await persist.markFileSaved(f);
    toast(t('save.done', { name: f.name }));
    if (how === 'download' && !touch && !readFlag('rb-save-note')){
      setFlag('rb-save-note');
      ui.saveNote = true;
    }
    renderHead(); refreshFileLine();
    return true;
  } catch (e){ toast(t('toast.exportFailed', { msg: errText(e) }), 'bad'); return false; }
}
function readFlag(k){ try { return localStorage.getItem(k) === '1'; } catch { return false; } }
function setFlag(k){ try { localStorage.setItem(k, '1'); } catch { /* shown again next time */ } }

// A linked folder mirrors the record and its resumes to disk. It is never needed.
async function linkFolder(startAt){
  let f;
  try {
    const T = tauriApi();
    if (T){ const dir = await T.dialog.open({ directory: true, recursive: true, ...(startAt ? { defaultPath: startAt } : {}) }); if (!dir) return; f = tauriFolder(dir); }
    else f = fsaFolder(await showDirectoryPicker({ id: 'brewcv', mode: 'readwrite' }));
  } catch { return; }
  if ((await f.permission(true)) !== 'granted') return toast(t('toast.noFolderPermission'), 'warn');
  await adoptFolder(f);
}

// `root` is the folder the person picked. Its data is in BrewCV/ (or, in an older folder, at the top); the documents (Documents/) and BrewCV/ are the only folders it makes.
async function adoptFolder(root){
  if (!(await persist.becomeWriter())){ ui.readOnly = true; ui.reconnect = null; renderHead(); return; }      // another window writes this folder; this one only reads
  const f = await dataFolder(root);
  const devs = await space.probe(f);      // the other devices' files of this career merge by themselves; another career's files are asked about
  let disk = null, adopted = false, keepMine = false;
  if (!devs.mergeable && devs.newest){
    if (await askOk(t('confirm.folderHasResumes', { name: root.name, n: devs.newest.got.state.resumes.length }), { ok: 'OK', cancel: 'Cancel' })){ ui.sel = NONE; await space.adopt(devs.newest); adopted = true; }
    else keepMine = true;
  } else if (!devs.mergeable){
    disk = await readFolder(f).catch(e => { toast(`${root.name}: ${errText(e)}`, 'bad'); return null; });
    if (disk && !(await persist.compareFolder(f)).same){
      if (await askOk(t(disk.state.resumes.length ? 'confirm.folderHasResumes' : 'confirm.folderHas', { name: root.name, n: disk.state.resumes.length }), { ok: 'OK', cancel: 'Cancel' })){
        await persist.checkpoint(t('checkpoint.beforeFolder', { name: root.name }), 'replace');
        ui.sel = NONE;
        const st = keepOriginals(disk.state, store.state);      // the folder holds documents text-only: the originals this browser has stay
        if (st.openId) RS.openSaved(st, st.openId);
        if (!st.cur){ st.cur = newResume(st.record); st.openId = null; }
        store.replace(st, t('undo.useFolder', { name: root.name }));
        adopted = true;
      } else keepMine = true;
    }
  }
  await persist.link(f);
  ui.readOnly = false;
  if (keepMine) await persist.acceptAll();      // the person said this device's state may be written over what is there
  if (adopted && disk) await persist.dropMerged(disk.leftovers).catch(() => {});     // a spelling of a name that was merged into the one just written
  ui.reconnect = null;
  const r = await space.sync().catch(e => { toast(`${root.name}: ${errText(e)}`, 'bad'); return null; });
  renderHead();
  toast(r?.outOfDate ? t('sync.outOfDate') : r?.changed ? t('i8.synced', { n: r.changed }) : t('toast.linked', { name: root.name }));
  // an older folder keeps its data at the top: moving it into BrewCV/ is offered once
  if (f.legacy && (await persist.local('moveAsked')) !== root.name){
    const yes = await askOk(t('i8.move', { name: root.name }), { ok: 'OK', cancel: 'Cancel' });
    await persist.setLocal('moveAsked', root.name);      // asked once: after the answer
    if (yes){
      try { await persist.checkpoint(t('i8.checkpointMove'), 'replace'); toast(t('i8.moved', { n: await moveIntoBrewCV(root) })); await adoptFolder(root); }
      catch (e){ toast(`${root.name}: ${errText(e)}`, 'bad'); }
    }
  }
}

// On launch, on coming back to the window, every five minutes and when a file of the folder changed outside: the other devices' files, what changed outside, the documents, the Inbox. A window that was not the writer tries again.
async function resync(){
  if (join) return;      // a suggester's copy comes from the host, never from this browser's storage
  if (ui.readOnly){ if (await persist.becomeWriter()) location.reload(); return; }      // the other window closed: start again as the writer, from what it saved
  if (!persist.folder?.space) return;
  let r = null;
  try { r = await space.sync(); } catch (e){ console.error(e); }
  if (r?.outOfDate && !ui.outOfDateSaid){ ui.outOfDateSaid = true; toast(t('sync.outOfDate'), 'warn'); }      // once a session; the folder panel says it too
  if (!r?.outOfDate) ui.outOfDateSaid = false;
  renderHead(); if (ui.view === 'settings') renderBody();
}

async function checkFolder(){
  const h = await persist.rememberedFolder().catch(() => null);
  if (!h) return;
  const f = folderOf(h);
  if ((await f.permission(false)) === 'granted') return adoptFolder(f);
  ui.reconnect = f; renderHead();
}
async function reconnect(){
  const f = ui.reconnect;
  if (!f) return;
  // desktop: a path has no permission to ask for and the folder may have moved, so the person picks it again, starting beside the old one
  if (typeof f.handle === 'string') return linkFolder(f.handle.replace(/[\\/][^\\/]*$/, '') || undefined);
  if ((await f.permission(true)) !== 'granted') return toast(t('toast.stillNoDisk'), 'warn');
  await adoptFolder(f);
}

// A toast sits just above the foot bar, centred on the sidebar column and over only the panel's bottom edge. On a phone it
// rests on top of the bottom sheet; over the import dialog it centres on the window.
function placeToast(el){
  const over = el.parentElement !== document.body, col = $('#col')?.getBoundingClientRect(), rail = $('#rail')?.getBoundingClientRect();
  let x = '50%', y = 24;
  if (!over && col){
    if (document.body.dataset.phone === 'true') y = Math.round(innerHeight - col.top + 10);
    else { x = `${Math.round(col.left + col.width / 2)}px`; y = Math.round(innerHeight - (rail?.height ? rail.top : col.bottom) + 6); }
  }
  el.style.setProperty('--toast-x', x); el.style.setProperty('--toast-y', `${y}px`);
}
// the live region (a lock explains itself by moving, edit.js lockSaid, not by a sentence)
const say = text => { const el = $('#announce'); if (el){ el.textContent = ''; setTimeout(() => { el.textContent = text; }, 30); } };
// `undo`: the action is one Ctrl+Z away, and the toast carries the button for it (the same undo, for as long as nothing else has changed)
let toastAt = -1, toastAct = null;
const dropToastUndo = () => { toastAt = -1; $('#toast [data-act=toast-undo]')?.remove(); };
// `act`: { label, run }, one more button that does something (Use the dates)
function toast(msg, tone = '', undo = false, offer = false, act = null){
  const el = $('#toast');
  el.replaceChildren(msg);
  toastAt = -1; toastAct = act?.run ?? null;
  if (act){ const b = Object.assign(document.createElement('button'), { className: 'sm', textContent: act.label }); b.dataset.act = 'toast-act'; el.append(' ', b); }
  // after an export: the Review list, offered once and never in the way
  if ((offer = offer && review.pending() > 0)){ const b = Object.assign(document.createElement('button'), { className: 'sm', textContent: t('newer.review') }); b.dataset.act = 'review-open'; el.append(` ${t('ux6d.offer', { n: review.pending() })} `, b); }
  if (undo){ const b = Object.assign(document.createElement('button'), { className: 'sm', textContent: t('foot.undo') }); b.dataset.act = 'toast-undo'; el.append(b); toastAt = store.history.undo; }
  el.className = `toast on ${tone}`;
  placeToast(el);
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), undo || offer || act ? 7000 : 3600);
}

const review = initReview({ store, ui, work, saveToFile, leaveLine: () => (edit.editing ? edit.cancelEdit() : null), fieldName: ed => edit.fieldName(ed), renderBody: () => renderBody(), toast });
window.__wb.review = review;
const edit = initEdit({
  pendingHtml: (id, at) => review.pendingHtml(id, at), canPend: (id, at) => review.canPend(id, at),
  store, ui, sheet, toast, say, record, cur, lang, work, chooseVariant, sectionTitle, textOfFact, resumeName, fillText,
  ix: () => ui.ix ?? indexModel(work(), cur()), togglePhoto: () => design.togglePhoto(),
  redrawNow: () => { clearTimeout(timer); timer = null; return redraw(); }, bank: () => bank,
  onpage: { keepView: fn => onpage.keepView(fn), begin: () => onpage.begin(), end: () => onpage.end(), text: () => onpage.text(), setText: t => onpage.setText(t), refresh: () => onpage.refresh(), render: f => onpage.render(f) },
  newerBanner: () => resumes.newerBanner() + onboarding.tipHtml(),
  outlineHtml: (...a) => checklist.outlineHtml(...a), sectionInfo: (...a) => checklist.sectionInfo(...a),
  select: (sel, o) => select(sel, o), jumpTo, heldRecipe: id => resumes.heldRecipe(id), thumbEntry: r => thumbs.entry(r),
  renderBody: () => renderBody(),
  flash: id => { ui.flashAfter = id; },
  // a move that can't be made: the section gives a small shake where it is (none under reduced motion)
  bump: id => { if (!reduced()) sheet.doc?.querySelector(`.band[data-section="${CSS.escape(id)}"]`)?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 220 }); },
  endHover: () => { ui.hoverV = null; if (ui.previewing) endPreview(); },
  endPreview: () => endPreview(),
  previewRecipe,
  detailsHtml: id => career.detailsHtml(id),
  careerAdd: () => { goPlace('career'); const b = $('#ce-add'); if (b?.getAttribute('aria-expanded') !== 'true') b?.click(); },      // Career's + Add (careerview.js)
});
edit.bind($('#body'));
window.__wb.edit = edit;
bank = initWordbank({ store, ui, sheet, canvas, toast, say, record, cur, lang, select: (sel, o) => select(sel, o), resumeName, edit: () => edit,
  redrawNow: () => { clearTimeout(timer); timer = null; return redraw(); } });
window.__wb.bank = bank;
window.__wb.motion = motion;
const resumes = initResumes({
  store, ui, persist, toast, work, NONE, setView, setSnap, snapshotTaken: () => snapshotTaken(),
  renderBody: () => renderBody(), renderHead: () => renderHead(),
  leaveOk: () => edit.leaving(NONE),
  endPreview: () => endPreview(),
  previewRecipe,
  noteOpen: id => switcher.noteOpen(id), noteRename: (a, b) => switcher.noteRename(a, b),
  nameReady: () => { if (ui.layout?.phone){ switcher.close(); return false; } switcher.open({ name: true }); return true; }, renderSwitcher: () => switcher.render(),
  fit: () => runFit(),
});
const switcher = initSwitcher({ store, ui, space, toast, renderBody: () => renderBody(), setView, work, previewRecipe, resumes,
  endPreview: () => endPreview(),
  opened: loadLangCounts,
  chooseLang: v => { const add = v.startsWith('+'); useLanguage(add ? v.slice(1) : v, { add }); },
  addLang: (d, l) => { addLangInUse(d.record, l); addResumeLang(d.cur, l); },      // on this resume, and in the career's languages
  choosePaper: v => design.act('d-paper', { dataset: { f: v === 'us-letter' ? 'us-letter' : 'a4' } }),
  relayout: () => syncFull(),
  closeMenus: () => { if (ui.menu || ui.langMenu){ ui.menu = false; ui.langMenu = null; renderHead(); } },
});
switcher.bind();
Object.assign(VIEWS, resumes.views);
VIEWS.record = () => recordTab.view();
const thumbs = initThumbs({ work, extraCss: (r, medium) => design.extraCss(store.state.record, r, medium), chrome: r => docChrome(r.lang ?? 'en') });
const screens = initScreens({ store, work, setView, resumes, view: () => ui.view, renderBody: () => renderBody(), renderHead: () => renderHead(), leave: () => leaveView(), persist, space, toast, files: { checked: () => files.checked(), receipt: () => files.receipt() } }, thumbs);
Object.assign(VIEWS, screens.views);
window.__wb.thumbs = thumbs; window.__wb.screens = screens;
const files = initFiles({
  store, ui, persist, space, toast, NONE, setView, pickFile, download, saveToFile,
  onImage: f => design.setPhoto(f), onThemeText: (t, n) => design.importTheme(t, n), onTheme: (j, n) => design.importTheme(j, n),
  renderBody: () => renderBody(),
});
Object.assign(VIEWS, files.views);
files.bind($('#body'));
window.__wb.files = files;
const exporter = initExport({ store, ui, persist, space, toast, work, cur: () => shown(), setView, held: id => resumes.heldRecipe(id), thumb: (r, m) => thumbs.entry(r, m),
  // the Fix of a major warning: to the page, the header or the line it is about, in the Editor, with the thing in view and the keyboard on it (the photo's switch, the line's version in use)
  goFix: async f => {
    await dock.setMode('edit');
    if (f.header){ goToPage(0); select({ kind: 'header' }); document.getElementById('d-photo-on')?.focus({ preventScroll: false }); }
    else if (f.fact){ select(lineSel(ui.ix, f.fact)); const v = document.querySelector('#body .vrow.cur'); if (v){ v.tabIndex = -1; v.focus(); } }
    else if (f.page != null){ select(NONE); goToPage(f.page); }      // the page itself: a line or the header picked by an earlier Fix is let go
  },
  reviewCount: () => review.count(), offerReview: () => review.pending() && toast('', '', false, true), download, fileLine, linkedFolder: () => persist.status.linked ? { name: persist.status.linked, path: persist.status.linkedPath } : null, renderBody: () => renderBody(),
  pageBox: () => { const b = ui.layout?.phone ? null : sheet.pageBoxes()[ui.page]; return b ? canvas.screenRect(b) : null; },
  extraCss: (r, medium) => design.extraCss(store.state.record, r, medium) });
const design = initDesign({ store, ui, toast, cur, setView, arrange: (r, o) => sheet.arrange(work(), r, o), renderBody: () => renderBody(), previewRecipe, endPreview, pickFile, download, photoUrl: () => store.materialize(store.state.record?.basics?.image) });
Object.assign(VIEWS, design.views);
const onboarding = initOnboarding({ store, ui, persist, toast, setView, renderBody: (a) => renderBody(a), restyle: () => restyle() });
Object.assign(VIEWS, onboarding.views);
onboarding.bind($('#body'));
window.__wb.onboarding = onboarding;
const career = initCareer({ store, ui, toast, work, setView, syncUi: r => syncUi(r), edit, lang, select: s => select(s), renderBody: (a) => renderBody(a),
  openBank: () => { setView(null); select({ kind: 'section', id: 'skills' }); bank.openWords('en'); },
  renderHead: () => renderHead(), photoUrl: () => store.materialize(store.state.record?.basics?.image) });
career.bind($('#body'));
window.__wb.career = career;
const checklist = initChecklist({ store, ui, work, cur, lang, edit, career, sectionTitle, sectionsByPage: () => sheet.sectionsByPage(), lineBox: id => { const r = ui.ix && sheet.rectOf(id, ui.ix); return r ? canvas.screenRect(r) : null; }, select: (s, o) => select(s, { keepScroll: true, ...o }), hoverFact, renderBody: () => renderBody(), timelineHtml: () => career.timelineHtml() });
checklist.bind($('#body'));
window.__wb.checklist = checklist;
// the facts the open resume's page prints, as drawn
const printedNow = () => { const ix = ui.ix ?? indexModel(work(), cur()); return new Set([...(sheet.doc?.querySelectorAll('[data-variant]') ?? [])].map(e => ix.factOfVariant.get(e.dataset.variant)).filter(Boolean)); };
const careerView = initCareerView({ store, ui, work, lang, career, toast, download, printed: printedNow, savedAt: () => (persist.savedAt ? new Date(persist.savedAt) : null), openAt: (rid, sel) => jumpTo(rid, sel), renderBody: () => renderBody(),
  setLang: l => { ui.careerLang = l; renderBody(); }, record: { release: () => recordTab.release() } });
const recordTab = initRecord({ ui, checklist, career, view: careerView, work, cur, lang, openName: () => resumeName(RS.savedOf(store.state, store.state.openId)), renderBody: () => renderBody(), setMode: m => dock.setMode(m) });
window.__wb.record = recordTab;
const help = initHelp({ ui });
const find = initFind({ view: () => ui.view, leaveWriting: async () => !ui.writing || edit.cancelEdit(), goLibrary: () => goPlace('library'), renderBody: () => renderBody(), work, cur, lang, openLang: () => shown()?.lang ?? null,
  setFind: q => sheet.setFind(q, ui.ix), finds: () => sheet.finds(ui.ix), selectFact: id => select(lineSel(ui.ix, id)),
  resumes: () => store.state.resumes ?? [], held: id => resumes.heldRecipe(id), pickResume: id => { screens.pick(id); goPlace('library'); } });
window.__wb.find = find;
initPress();
initSide(document.getElementById('col'), () => relayout());
initDropdowns();      // every select is shown in the app's own menu (dropdown.js)
window.__wb.help = help;
const dock = initDock({ store, ui, shown, setView, toPage: () => bareClick(), leaveWriting: () => edit.cancelEdit(), goToPage, canvas, sheet, restyleMarks: () => sheet.restyle(), startFoot: () => onboarding.footHtml(), cornerHtml: () => cornerHtml() });
window.__wb.dock = dock;
design.bind($('#body'));
window.__wb.design = design;
Object.assign(VIEWS, exporter.views);
window.__wb.export = exporter;
resumes.bind($('#body'));
screens.bind($('#body'));
for (const m of [screens, resumes, checklist, career, edit]) m.bind($('#scr'));
{ let q = 0; const soon = () => { q ||= requestAnimationFrame(() => { q = 0; paneMarks(); }); };
  $('#scr').addEventListener('scroll', soon, true); addEventListener('resize', soon); new MutationObserver(soon).observe($('#scr'), { childList: true, subtree: true }); }      // the Library and Career have their own host (the ticks are edit.js's)
const placeZoom = initPlaceZoom({ view: () => ui.view, scr: $('#scr') });
window.__wb.resumes = resumes;
window.__wb.switcher = switcher;

const settings = initSettings({ store, ui, persist, space, files, toast, setView, renderBody: () => renderBody(), syncUi: r => syncUi(r), syncGarden });
Object.assign(VIEWS, settings.views);
settings.bind($('#body'));
window.__wb.settings = settings;
const livehost = initLiveHost({ store, toast, renderBody: () => renderBody(), resumeName });
Object.assign(VIEWS, livehost.views);
livehost.bind($('#body'));
const sugs = initSuggestions({ store, sheet, canvas, toast, ix: () => ui.ix ?? indexModel(work(), cur()), resumeName, openResume: id => resumes.open(id), livePreview, liveEnd, morphNext: mo => { ui.morph = mo; } });
Object.assign(VIEWS, sugs.views);
sugs.bind($('#body'));

window.__booted = true;
boot().catch(e => { console.error(e); toast(t('error.start', { msg: errText(e) }), 'bad'); });
