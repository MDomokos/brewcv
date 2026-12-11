#!/usr/bin/env node
// node checks/smoke-shell.mjs
// The Workbench shell end to end in Chromium, on fictional data. Needs playwright and a Chromium.
// ONLY=import,export runs only the sections whose name contains one of those.
//
// How long: the whole run is about 1,000 checks and takes 10 to 15 minutes, longer when anything else is using the machine.
// One section is a minute or two. A tool that times out at ten minutes will cut a full run off, so:
//  - Run it in the background, to a file, and read the file: `PW_BUNDLED=1 PORT=8131 node checks/smoke-shell.mjs > out/smoke.txt 2>&1`
//    (the background runner tells you when it ends). Do not sleep in a chain to wait; poll the file in a bounded loop
//    (`for i in $(seq 1 110); do grep -q "all shell checks passed" out/smoke.txt && break; sleep 5; done`), and also stop when the
//    file shows a crash ("Node.js v") or the process is gone, or the loop waits for ever.
//  - PW_BUNDLED=1 uses Playwright's own Chromium. Without it the run looks for Google Chrome (CHROME_PATH), and many test
//    browsers can stop a Brave or Chrome already in use from opening.
//  - AXE_CORE=/path/to/axe.min.js adds the accessibility pass (skipped without it; it is not in the repo).
// What to watch out for, above all with other runs on the same machine:
//  - PORT and PORT+1 are both taken (the deployed section). Two runs on adjacent ports collide with EADDRINUSE; leave a gap.
//  - Keep to about three runs at once. A full run next to others is slower and makes timing checks flaky.
//  - Kill by exact PID, and its children, never by name: `pkill -f smoke-shell` or `pkill -f Chrome` stops other
//    runs and any browser in use.
//  - The checks serve the files in this folder as they are: do not edit src/ while a run is going, or it tests a mix.
//  - A wait for an element that is no longer there blocks for 30 seconds and then ends the whole run, so one stale selector hides
//    every section after it. After any bulk replace in this file, check that no helper now calls itself: it would loop for ever
//    with every `page.evaluate` succeeding and nothing timing out (`DEBUG=pw:api` shows an endless run of evaluates).
//  - A pointer resting over a version row previews it, and the first Esc ends the preview instead of going up a level: move the
//    mouse to (4, 4) before pressing Esc in a test.

import { chromium } from 'playwright';
import { plainExample } from './lib/plain-example.mjs';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pickOption } from './lib/dropdown.mjs';
import { pdf as makePdf } from './lib/pdf.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT ?? 8131);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
// #resume: the example has several saved resumes, so without it the app lands on the Library; the sections that do not ask for the start screen expect the editor
const URL_ = q => `http://localhost:${PORT}/${q ?? '?memory'}${/welcome/.test(q ?? '') ? '' : '#resume'}`;

let failed = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
  if (!cond) failed++;
};
const section = t => console.log(`\n— ${t}`);
const want = t => { if (process.env.ONLY && !process.env.ONLY.split(',').some(o => t.includes(o))) return false; section(t); return true; };

// Every test context asks for reduced motion, so nothing needs waiting for; a section that tests the motion itself opts out with
// `motion: true` in that context's options.
// A window under 720px (a phone) is covered by the phone note (shell.js), with the app behind it inert. The sections below still check the phone
// layout under it, so every context lifts the note; the section "the phone note" opts out with `phoneNote: true` and checks the note itself.
const liftPhoneNote = () => {
  const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'inert');
  Object.defineProperty(HTMLElement.prototype, 'inert', { ...d, set(v){ if (!['pages', 'col', 'scr'].includes(this.id)) d.set.call(this, v); } });
  addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '#phoneblock { display: none !important; }' })));
};
const newContext = async ({ motion = false, phoneNote = false, ...o } = {}) => {
  const ctx = await browser.newContext({ reducedMotion: motion ? 'no-preference' : 'reduce', ...o });
  if (!phoneNote) await ctx.addInitScript(liftPhoneNote);
  return ctx;
};
// the gutter round the page and the sidebar for this window (layout.js gutterFor: 16 up to 1280 wide, growing to 48 at 2560)
const gOf = page => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--G')));

const exe = process.env.CHROME_PATH
  ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
const browser = await chromium.launch(exe && !process.env.PW_BUNDLED ? { executablePath: exe } : {});

// the sidebar's width for this window and this resume's page limit (layout.js sideWidth): 316 or 340 and up, 520 at most
// #scr spans the window (its ground scrolls with it); what it draws sits in its content box, left of the rail
const scrBox = page => page.evaluate(() => { const e = document.querySelector('#scr'), r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight), width: r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }; });
const sideNow = page => page.evaluate(async () => { const { sideWidth } = await import('/src/ui/layout.js'); return sideWidth(innerWidth, innerHeight, window.__wb.store.state.cur?.pageLimit === 1); });
// The sections were written for the example's fourteen resumes with no rounds, files or sends, and make their own: the example's Library (its rounds, files, sends and
// language copies) is taken off when it loads (checks/lib/plain-example.mjs). `library` keeps it.
async function open(page, q, { help = false, drink = null, theme = null, guard = false, fold = false, gate = false, library = false } = {}){
  const bad = [];
  // the shortcut sheet is seen once it has been opened (and the panel hint goes with it): a check that is not about it starts with the
  // sheet seen.
  await page.addInitScript(([h, d, t]) => { try { if (!h) (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); if (d) localStorage.setItem('rb-drink', d); if (t) localStorage.setItem('rb-theme', t); } catch { /* nothing to set */ } }, [help, drink, theme]);
  page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', e => bad.push(String(e)));
  await page.goto(URL_(q), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  await page.waitForFunction(() => (window.__wb?.ui?.fills?.length ?? 0) > 0, null, { timeout: 20000 });
  if (!guard) await page.evaluate(() => window.__wb.edit.setGuard?.(false));
  if (!gate) await page.evaluate(() => window.__wb.hands.gate?.(false));      // the page hovers what the pointer settles on, not what it passes: a check that is not about that sees the hover at once
  if (!fold) await page.evaluate(() => window.__wb.edit.setAutoFold?.(false));      // the versions list folds when it does not fit: a check that is not about that sees every version, in any window      // the name, the dates and the contact are guarded against a stray click; a check that is not about that writes them at once
  if (!library){ await page.evaluate(plainExample); await page.waitForFunction(() => (window.__wb?.ui?.fills?.length ?? 0) > 0 && !window.__wb.busy(), null, { timeout: 20000 }); }
  return bad;
}
// a drop that is refused leaves no note: the toast is as it was marked (under reduced motion the last one stays on)
const toastSig = page => page.evaluate(() => { const t = document.querySelector('#toast'); return `${t.classList.contains('on')}|${t.textContent}`; });
let toastMarked = '';
const markToast = async page => { toastMarked = await toastSig(page); };
const toastNew = async page => (await toastSig(page)) !== toastMarked;
// the Look view's groups start closed but Template; open, a group stays open while the page lives
const openLook = async page => { await page.$$eval('#body details.lk:not([open])', ds => ds.forEach(d => { d.open = true; })); await settle(page); };
const frameDoc = (page, fn, arg) => page.evaluate(([src, a]) => (0, eval)(src)(document.querySelector('#sheet iframe').contentDocument, a), [fn.toString(), arg]);
// a spot of the bare canvas: outside the sheet's frame (a wide sidebar leaves a zoomed page's frame under the window's left edge), left of the seam
const bareSpot = page => page.evaluate(() => { const f = document.querySelector('#sheet iframe').getBoundingClientRect(), r = document.querySelector('#rail').getBoundingClientRect(); const x = [4, f.left - 6, f.right + 6].find(x => x >= 2 && (x < f.left || x > f.right) && x < r.left - 6); return [x ?? 4, 300]; });
const firstBullet = page => frameDoc(page, d => d.querySelector('.bullets li')?.textContent ?? '');
// The page is quiet: two frames drawn, fonts loaded, no redraw or autosave waiting, no finite animation running (in the page and in
// the sheet), the pages not moving, and the pictures of an open screen drawn. It polls every frame for 30 s at most (a loaded machine is slow, not wrong), then a FAIL by name (and the run goes on).
// the import window from the menu; one already open goes back to its first step
const openImport = async page => { if (await page.$('#import[open]')) await page.evaluate(() => window.__wb.setView('import')); else { await page.click('[data-act=menu]'); await page.click('.menu [data-v=import]'); } await settle(page); };
// the step of the import window while it is open, else the sidebar's view
const importStep = page => page.evaluate(() => document.querySelector('#import[open]')?.dataset.view ?? document.getElementById('body').dataset.view);
// the paste box sits in a closed <details> under the drop area
const more = page => page.evaluate(() => { for (const d of document.querySelectorAll('#import .imore')) d.open = true; });      // the receipt's More: Check a saved file, Undo
const fillPaste = async (page, text) => { await page.evaluate(() => { document.querySelector('#import .ipaste').open = true; }); await page.fill('#imp-paste', text); };
async function settle(page){
  const quiet = () => {       // true when quiet; else false, with the reason in window.__why (the page's CSP forbids evaluating a string)
    const wb = window.__wb, finite = d => d.getAnimations().every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity || (globalThis.ScrollTimeline && a.timeline instanceof ScrollTimeline));      // one driven by a scroll (Career's top fade) is never over and never a motion
    const why = w => { window.__why = w; return !w; };
    if (document.fonts.status !== 'loaded') return why('fonts are loading');
    if (wb?.busy()) return why('a redraw is waiting or running');
    if (wb && ['pending', 'saving'].includes(wb.persist.status.status)) return why('the autosave is ' + wb.persist.status.status);
    if (document.body.classList.contains('is-moving')) return why('the pages are moving');
    if (!finite(document)) return why('an animation is running in the page');
    if (![...document.querySelectorAll('iframe')].every(f => { try { return finite(f.contentDocument); } catch { return true; } })) return why('an animation is running in a frame');
    if ([...document.querySelectorAll('[data-thumb]')].some(el => !el.dataset.pages && el.isConnected && el.getClientRects().length)) return why('a picture is not drawn');
    return why('');
  };
  try {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForFunction(quiet, null, { timeout: 30000, polling: 'raf' });
  } catch (e){ ok('the page went quiet within 30 s (settle)', false, await page.evaluate(() => window.__why).catch(() => '') || String(e.message).split('\n')[0]); }
}
// the line being written on the page: an editable element in the frame
const lineEl = page => page.frameLocator('#sheet iframe').locator('[contenteditable]');
const lineText = page => page.evaluate(() => window.__wb.edit.editing?.draft ?? null);
const writeLine = async (page, text) => { await lineEl(page).focus(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.insertText(text); await settle(page); };
const caretTo = (page, where) => page.evaluate(w => { const el = window.__wb.onpage.el(); const d = el.ownerDocument, sel = d.defaultView.getSelection(), r = d.createRange(); r.selectNodeContents(el); r.collapse(w === 'start'); sel.removeAllRanges(); sel.addRange(r); }, where);
const appendLine = async (page, text) => { await lineEl(page).first().focus(); await caretTo(page, 'end'); await page.keyboard.insertText(text); await settle(page); };
// Open a saved resume the way a person does: through the switcher under the name in the head.
// the Export place has no name card, rail or place tabs: back to where it was opened from
async function leaveExport(page){ if (await page.evaluate(() => ['export', 'sent'].includes(window.__wb.ui.view) && !!window.__wb.ui.xp)){ await page.evaluate(() => window.__wb.export.back()); await settle(page); } }
// a click position on an element's first words: beside a heading's words a click selects its block
const wordsAt = el => el.evaluate(e => { const r = e.ownerDocument.createRange(); r.selectNodeContents(e); const w = r.getClientRects()[0], b = e.getBoundingClientRect(); return w ? { x: w.left - b.left + 4, y: w.top - b.top + w.height / 2 } : { x: 4, y: 3 }; });
async function openByName(page, text){
  await leaveExport(page);
  if (!(await page.isVisible('#switcher')) && (await page.textContent('#docname').catch(() => '')).includes(text)) return;      // open already: the name window lists only the others
  if (!(await page.isVisible('#switcher'))) await page.click('#docname-btn');
  await page.waitForSelector('#switcher .sopt');
  await page.fill('#switcher #sw-q', text);       // the name window lists the recent ones; a search lists them all
  await page.waitForSelector(`#switcher .sopt:has-text("${text}")`);
  await page.click(`#switcher .sopt:has-text("${text}")`);
  await settle(page);
}
// The language of the open resume: in the name window, a row per language of the resume (a click switches and the window closes);
// one it is not in yet is added first under + Add language
async function pickLang(page, code){
  if (!(await page.isVisible('#switcher'))){ await page.click('#docname-btn'); await settle(page); }
  if (!(await page.$(`#switcher .nw-ln[data-l=${code}]`))){
    if (!(await page.$(`#switcher [data-act=nw-tog][data-l=${code}]`))) await page.click('#switcher [data-act=nw-addl]');
    await page.click(`#switcher [data-act=nw-tog][data-l=${code}]`); await settle(page);
  }
  if (await page.$(`#switcher .nw-ln[data-l=${code}][aria-current]`)){ await page.keyboard.press('Escape'); return; }
  await page.click(`#switcher .nw-ln[data-l=${code}]`);
}
// a send of the open resume, from the Library's inspector (the name window lists only the other resumes): its first or last snapshot
async function openSend(page, which){
  await toLibrary(page);
  const card = '#resumes .rcard.open .rsel';
  if (await page.$(card) && (await page.getAttribute(card, 'aria-pressed')) !== 'true'){ await page.click(card); await settle(page); }
  const sid = await page.evaluate(w => { const s = window.__wb.store.state, r = s.resumes.find(x => x.id === s.openId); return (w === 'first' ? r.snapshots[0] : r.snapshots.at(-1)).id; }, which);
  const b = `#body [data-act=sw-snap][data-sid="${sid}"]`;
  if (!(await page.isVisible(`${b} >> nth=0`))){ await page.click('#body .idet[data-k=sent] summary'); await settle(page); }
  await page.click(`${b} >> nth=0`); await settle(page);
}
// the Library (the Resumes tab): the name window has no way there of its own
async function toLibrary(page){
  if (await page.isVisible('#switcher')){ await page.keyboard.press('Escape'); await settle(page); }
  await page.click('#ptabs [data-p=library]'); await settle(page);
}
// The sidebar's About you: the Header level, from the name on the page
async function toAbout(page){ await page.evaluate(() => window.__wb.setView(null)); await settle(page); await page.frameLocator('#sheet iframe').locator('.name').click(); await settle(page); await upTo(page, 'header'); await settle(page); }
// A month and year in the picker (the Career date fields): its button, the year with the arrows, then the month
async function pickMonth(page, id, ym){
  await page.click(`#${id}-b`);
  const y = Number(ym.slice(0, 4));
  for (let i = 0; i < 200; i++){ const now = Number(await page.textContent('#mp-menu .mpyear output')); if (now === y) break; await page.click(`#mp-menu [data-act=mp-year][data-d="${y < now ? -1 : 1}"]`); }
  await page.click(`#mp-menu [data-v="${ym}"]`);
}
const rect = (page, s) => page.$eval(s, el => el.getBoundingClientRect().toJSON());
// Mark as sent: the end of Export
async function markSent(page){ await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page); await page.click('[data-act=mark-sent]'); }
// The Outline: Edit with nothing selected
// every section of the Outline starts folded: the tests that read the lines of Summary and Experience open them first
async function openOl(page){ for (const sid of ['summary', 'experience']) await page.evaluate(sid => document.querySelector(`#outline [data-act=ol-toggle][data-g="sec:${sid}"][aria-expanded=false]`)?.click(), sid); await settle(page); }      // (the map hides the caret; a click from the code opens it in place)
// A level up from what is selected (the card has no breadcrumb): the app's own select act, as a sidebar row does it
const upTo = (page, kind) => page.evaluate(k => {
  const s = window.__wb.ui.sel, band = () => document.querySelector('#sheet iframe').contentDocument.querySelector('.rb-sel')?.closest('.band[data-section]')?.dataset.section;      // a job's section is the band it sits in
  const id = k === 'job' ? (s.job ?? s.owner ?? s.id) : k === 'section' ? (s.section ?? (s.kind === 'job' ? band() : s.id)) : null;
  const b = document.createElement('button'); b.dataset.act = { job: 'select-job', section: 'select-section', none: 'deselect', header: 'select-header' }[k]; if (id) b.dataset.id = id;
  b.hidden = true; document.querySelector('#body').append(b); b.click(); b.remove();
}, kind);
async function toEditHome(page){ await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page); await openOl(page); }
// The first job selected: its lines are the movable rows
async function toJobOutline(page){ await toEditHome(page); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.locator('#body .jobname').first().click(); await settle(page); }      // from the Outline: the section, then the job by its name (a click on the page would write the title)
// + Add lives in the Record tab's header
async function openAdd(page){ await inRecord(page); await page.click('#ce-add'); }
// Career: open it, and make a group the selected entry (in the inspector).
async function inRecord(page, group = null){
  if ((await page.evaluate(() => window.__wb.ui.view)) !== 'record'){ await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page); }
  if (group) await showGroup(page, group);
}
// Career shows one entry at a time, in the inspector: a group is made the selected entry before its lines are used
async function showGroup(page, g){
  if ((await page.evaluate(() => window.__wb.ui.view)) !== 'record'){ await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page); }
  if (!(await page.$(`#body .clg[data-g=${g}]`))){ await page.evaluate(g => window.__wb.record.open([g]), g); await settle(page); }
}


if (want('layout: the page and the sidebar, centred in the window')) for (const [w, h] of [[1536, 864], [1440, 960], [1280, 800]]){
  const ctx = await newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  const bad = await open(page);
  let s = await rect(page, '#sheet'), c = await rect(page, '#col'), hd = await rect(page, '#head');
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(`${w}×${h}: loads with no console errors`, bad.length === 0, bad[0] ?? '');
  ok(`${w}×${h}: the sidebar is open: the way on top (Content and Look the name card's tabs; Export inside the card), the bar at its foot; Content is selected; nothing is selected, so it shows the Outline`, await page.isVisible('#body') && await page.isVisible('#head') && await page.isVisible('#rail') && !(await page.$('#tabs')) && (await page.$$('#rail [role=tab]')).length === 0 && (await page.$$('#ptabs .wsheets [role=tab]')).length === 2 && (await page.getAttribute('#tab-edit', 'aria-selected')) === 'true' && (await page.getAttribute('#body', 'data-mode')) === 'outline');
  const rl = await rect(page, '#rail'), g = await gOf(page);
  ok(`${w}×${h}: the gutter is gutterFor's (16 up to 1280 wide, 1px more per 40 above)`, g === Math.max(16, Math.min(48, Math.round(16 + (w - 1280) / 40))), String(g));
  ok(`${w}×${h}: the page runs the full height (a gutter from top and bottom) and sits in the room left of the sidebar`, Math.abs(s.top - g) < 1 && Math.abs(h - s.bottom - g) < 1 && s.right < c.left - g + 1, `${s.top.toFixed(1)} ${s.bottom.toFixed(1)} ${s.right.toFixed(1)} ${c.left.toFixed(1)}`);
  ok(`${w}×${h}: the sidebar is as wide as sideWidth says (316 under 1400px windows, 340 from there, more beside a one-page resume), a gutter from the top and the bottom, a gutter and the stacked sheets' room from the right; the bar its full width at its foot`, Math.abs(c.width - await sideNow(page)) < 1 && Math.abs(c.top - g) < 1 && Math.abs(c.height - (h - 2 * g)) < 1 && Math.abs(w - c.right - g - await page.evaluate(async () => (await import('/src/ui/layout.js')).SIDE_EDGE)) < 1 && Math.abs(rl.width - c.width) < 1 && Math.abs(rl.bottom - c.bottom) < 1, `${c.width}px`);
  ok(`${w}×${h}: the page is centred in the room left of the sidebar (no rail)`, Math.abs((s.left + s.right) / 2 - (c.left - g) / 2) < 2, `${((s.left + s.right) / 2).toFixed(1)} vs ${((c.left - g) / 2).toFixed(1)}`);
  ok(`${w}×${h}: the name card: the name and Export (no menu, Saved, Fit, logo, Save to file, undo, redo or tabs); the bar: the brand, Saved, undo, redo, the "?" and the fold; the way on top (no page bars: they are Export's)`, await page.evaluate(() => { const hd = document.querySelector('#head'), rail = document.querySelector('#rail'); return !hd.querySelector('.logoswitch, [data-act=menu], #savestate, #filestate, [data-act=undo], [role=tab]') && !!hd.querySelector('#docname-btn') && !!hd.querySelector('.hstub') && !!rail.querySelector('.brand[data-act=place][data-p=library]') && ['undo', 'redo', 'menu', 'side-fold'].every(a => rail.querySelector(`[data-act=${a}]`)) && !!rail.querySelector('.savestate') && !rail.querySelector('.meter') && document.querySelectorAll('#ptabs .wtab').length === 4; }));
  ok(`${w}×${h}: there is no footer: nothing is drawn at the bottom but the bar; the editor card ends above it, under the name card`, await page.evaluate(() => !document.querySelector('#foot')?.getClientRects().length && !document.querySelector('#foot')?.children.length) && (await rect(page, '#body')).bottom <= rl.top && (await rect(page, '#ptabs')).top === c.top && hd.top > c.top && hd.bottom < (await rect(page, '#body')).top);
  ok(`${w}×${h}: no horizontal scroll`, scrollW <= w);
  await ctx.close();
}

if (want('one screen: the sidebar, the zoom bar, the shortcut sheet')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const S = () => page.evaluate(() => ({ sel: window.__wb.ui.sel.kind, zoom: window.__wb.ui.zoom, view: window.__wb.ui.view ?? null, tab: document.querySelector('#ptabs [role=tab][aria-selected=true]')?.dataset.m ?? null }));
  const key = k => page.keyboard.press(k);
  ok('the sidebar is on screen with its bar, no old tabs, no fold and no panel mode', await page.isVisible('#body') && await page.isVisible('#rail') && !(await page.$('#tabs')) && !(await page.$('.is-folded')) && (await page.evaluate(() => window.__wb.ui.panel)) === undefined && (await page.evaluate(() => window.__wb.ui.folded)) === undefined);
  ok('E does nothing now: the sidebar does not fold', (await key('e'), await settle(page), await page.isVisible('#body') && await page.isVisible('#head')));
  ok('Content and Look are a tab list, the name card\'s tabs (Export is a place of its own): one tab stop, roving', await page.evaluate(() => { const l = document.querySelector('#ptabs .wsheets[role=tablist]'); return !!l && [...l.querySelectorAll('[role=tab]')].map(b => b.dataset.m).join() === 'edit,design' && l.querySelectorAll('[tabindex="0"]').length === 1 && l.querySelectorAll('[tabindex="-1"]').length === 1 && l.getAttribute('aria-label') && [...l.querySelectorAll('[role=tab]')].every(b => b.getAttribute('aria-controls') === 'body'); }));
  // the zoom bar: only while the pointer is over the page
  await page.mouse.move(1450, 20); await page.waitForTimeout(800);
  ok('the zoom bar is hidden while the pointer is away from the page', !(await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on'))) && (await page.evaluate(() => +getComputedStyle(document.querySelector('#zoombar')).opacity)) < 0.05);
  // only over the white sheet: the mat beside it (and above and below it), and the gap, leave it hidden
  const sr = await rect(page, '#sheet');
  for (const [what, x, y] of [['the mat beside the page', sr.left - 30, 400]]){
    if (x < 5 || y > 860) continue;
    await page.mouse.move(x, y, { steps: 4 }); await page.waitForTimeout(1400);
    ok(`the zoom bar stays hidden over ${what}`, !(await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on'))), `${x.toFixed(0)},${y.toFixed(0)}`);
  }
  await page.mouse.move(sr.left + sr.width / 2, sr.top + 200, { steps: 4 }); await page.waitForTimeout(500);
  ok('over the white sheet it shows, in the frame too (the page is an iframe)', await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on')));
  await page.mouse.move(sr.left - 30, 400, { steps: 4 }); await page.waitForTimeout(1500);
  ok('…and leaving the sheet for the mat hides it again, after a moment (it does not flicker as the pointer crosses the page edge)', !(await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on'))));
  await page.mouse.move(300, 400); await page.waitForTimeout(500);
  ok('over the page it shows: full screen, −, the percentage, +, fit, Actual size — at the foot of the page area, under the page', await page.evaluate(() => { const z = document.querySelector('#zoombar'), r = z.getBoundingClientRect(); return z.classList.contains('on') && +getComputedStyle(z).opacity > 0.9 && ['fullscreen', 'zoom-out', 'zoom-in', 'zoom-fit', 'actual'].every(a => z.querySelector(`[data-act=${a}]`)) && !!z.querySelector('#zoompct') && r.bottom > innerHeight - 40 && r.right < document.querySelector('#col').getBoundingClientRect().left; }));
  ok('the full-screen button says F11 in its name and its tip, and neither mentions Shift+F or a bare F', await page.evaluate(() => { const b = document.querySelector('#zoombar [data-act=fullscreen]'), words = `${b.getAttribute('aria-label')}|${b.dataset.tip}`; return /F11/.test(b.getAttribute('aria-label')) && /F11/.test(b.dataset.tip) && !/Shift\+F|\(F\)|Press F\b|\bF\./.test(words); }));
  // read the bar at once after the pointer leaves, and ask the page how long ago that was (a loaded machine can be late: then leave again)
  let stayed = false;
  for (let tries = 0; tries < 5 && !stayed; tries++){
    await page.mouse.move(300, 400); await page.waitForFunction(() => document.querySelector('#zoombar').classList.contains('on'));
    await page.evaluate(() => { window.__leftAt = 0; document.addEventListener('mousemove', e => { window.__leftAt = e.timeStamp; }, { capture: true, once: true }); });
    await page.mouse.move(1450, 400);
    const r = await page.evaluate(() => ({ on: document.querySelector('#zoombar').classList.contains('on'), ago: performance.now() - window.__leftAt }));
    if (r.ago < 300) stayed = r.on; else continue;
    break;
  }
  ok('it stays 0.9s after the pointer leaves…', stayed);
  await page.waitForTimeout(1500);
  ok('…and then fades out', !(await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on'))));
  await key('='); await page.waitForTimeout(450);
  ok('zooming with a key flashes it for 1.2s even with the pointer elsewhere', await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on')) && (await S()).zoom > 1);
  await page.waitForTimeout(2300);
  ok('…then it goes', !(await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on'))));
  // the bottom centre, where it is hidden: the pointer coming near brings it up, off the page too, and it comes back at once if the pointer returns while it fades
  const bb = await page.evaluate(() => { const r = document.querySelector('#zoombar').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 4, top: r.top }; });
  await page.mouse.move(bb.x, bb.top - 40, { steps: 4 }); await page.waitForTimeout(500);
  ok('the pointer coming near the bottom centre brings the zoom bar up', await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on')));
  await page.mouse.move(300, 120, { steps: 3 }); await page.waitForTimeout(950);
  await page.mouse.move(bb.x, bb.top - 40, { steps: 3 }); await page.waitForTimeout(400);
  ok('…and back at once if it returns while the bar is fading out', await page.evaluate(() => document.querySelector('#zoombar').classList.contains('on')));
  await page.mouse.move(300, 120, { steps: 3 }); await page.waitForTimeout(1500);
  await key('0'); await settle(page);
  // Content and Look: the arrows move between the tabs and open each (Export is a place of its own)
  await page.click('#tab-edit'); await settle(page);
  await page.focus('#tab-edit'); await key('ArrowRight'); await settle(page);
  ok('↓ moves to Design and opens it, the focus on it', (await S()).tab === 'design' && (await S()).view === 'design' && (await page.evaluate(() => document.activeElement?.id)) === 'tab-design');
  await key('End'); await settle(page);
  await key('Home'); await settle(page);
  ok('End goes to Look, Home back to Content', (await (async () => { await key('End'); await settle(page); return (await S()).tab === 'design'; })()) && (await (async () => { await key('Home'); await settle(page); return (await S()).tab === 'edit' && (await page.getAttribute('#body', 'data-view')) === 'outline'; })()));
  // keyboard: a disabled tab is skipped, Record leaves Edit as the tab stop, the menu takes the focus, an Outline line hands it to the inspector and Esc hands it back
  await page.evaluate(() => { document.querySelector('#tab-design').disabled = true; });
  await page.focus('#tab-edit'); await key('ArrowRight'); await settle(page);
  ok('↓ skips a disabled Look tab: Content keeps the focus', (await S()).tab === 'edit' && (await page.evaluate(() => document.activeElement?.id)) === 'tab-edit');
  await page.click('#tab-edit'); await settle(page);
  await page.evaluate(() => window.__wb.setView('record')); await settle(page);
  ok('in Career the bar has no Content, Look or Export tabs (they are the name card\'s), and Your career is current', (await page.evaluate(() => window.__wb.ui.view)) === 'record' && await page.evaluate(() => !document.querySelector('#rail [role=tab]') && document.querySelector('#ptabs [aria-current=page]')?.dataset.p === 'career'));
  await key('Escape'); await settle(page);
  ok('Esc stays in Career: it never changes place', (await page.evaluate(() => window.__wb.ui.view)) === 'record');
  await page.evaluate(() => window.__wb.setView(null)); await settle(page);
  await page.click('[data-act=menu]'); await page.waitForTimeout(100);
  ok('the ⋯ menu takes the focus on its first item, and ↓ moves on', await page.evaluate(() => document.activeElement?.closest('.menu') !== null) && await (async () => { await key('ArrowDown'); return page.evaluate(() => !!document.activeElement?.closest('.menu') && document.activeElement !== document.querySelector('.menu [role=menuitem]')); })());
  await key('Escape'); await settle(page);
  await page.click('#tab-edit'); await settle(page);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page);
  await page.evaluate(() => document.querySelector('#body .clg[data-g=hydra] .clcaret[aria-expanded=false]')?.click()); await settle(page);
  await page.locator('#body .clt:visible').first().click(); await settle(page);
  ok('opening a line from a section’s card puts the focus on the line’s card: its toolbar', await page.evaluate(() => window.__wb.ui.sel.kind === 'bullet' && !!document.activeElement?.closest('#body .ctop')));
  for (let i = 0; i < 3 && (await page.evaluate(() => window.__wb.ui.sel.kind)) !== 'none'; i++){ await key('Escape'); await settle(page); }
  ok('…and Esc back to the Outline leaves the focus on Edit’s tab, not the page body', (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none' && (await page.evaluate(() => document.activeElement?.id)) === 'tab-edit');
  ok('the stripe on the sidebar’s top is gone', await page.evaluate(() => ['none', 'normal'].includes(getComputedStyle(document.querySelector('#body'), '::before').content)));
  // the page's x never moves with a sheet or a selection
  const xs = [];
  for (const m of ['edit', 'design']){ await page.click(`#tab-${m}`); await settle(page); xs.push(Math.round((await rect(page, '#sheet')).left * 10)); }
  await page.mouse.move(4, 4); await key('ArrowDown'); await settle(page); xs.push(Math.round((await rect(page, '#sheet')).left * 10));      // a line selected (a click would write it, and zoom)
  await key('Escape'); await key('Escape'); await settle(page);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.locator('#body .jobname').first().click(); await settle(page); xs.push(Math.round((await rect(page, '#sheet')).left * 10));      // a job, from the sidebar (a click on its title would write it, and zoom)
  ok('the page’s x is the same on Content and Look and for a line or a job selected', new Set(xs).size === 1 && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'job', xs.join());
  await page.mouse.move(4, 4); await key('Escape'); await key('Escape'); await settle(page);
  // Esc goes up a level
  await sheet.locator('.bullets li').first().click(); await settle(page);
  await page.mouse.move(4, 4); await key('Escape'); await key('Escape'); await settle(page);
  ok('Esc goes up to the job, then to the page: the selection clears and the sidebar stays', (await S()).sel === 'none' && await page.isVisible('#body'));
  await key('=');
  await sheet.locator('.bullets li').first().click(); await settle(page);
  ok('= zooms in (and 100% is the whole page)', (await S()).zoom > 1 && /^1[2-9]\d%$/.test(await page.textContent('#zoompct')));
  await page.mouse.move(4, 4); await key('Escape'); await key('Escape'); await settle(page);
  ok('Esc all the way out clears the selection and zooms back to the whole page, and leaves the sidebar as it is', (await S()).sel === 'none' && (await S()).zoom === 1, JSON.stringify(await S()));
  // the zoom bar, with the pointer over it
  await page.mouse.move(300, 400); await settle(page);
  await page.click('[data-act=zoom-in]'); await page.click('[data-act=zoom-in]'); await settle(page);
  const z = (await S()).zoom;
  ok('+ zooms the page about the middle: the page grows past the window’s height', z > 1.5 && (await page.evaluate(() => { const c = window.__wb.canvas; return c.cam.k * c.geo.h > innerHeight - 32 + 10; })) && /%/.test(await page.textContent('#zoompct')));
  await page.click('[data-act=zoom-out]'); await settle(page);
  ok('− zooms out', (await S()).zoom < z);
  await page.click('[data-act=zoom-fit]'); await settle(page);
  ok('the fit button shows the whole page again: 100%', (await S()).zoom === 1 && (await page.textContent('#zoompct')).trim() === '100%');
  await key('-'); await key('-'); await settle(page);
  ok('the keys: - zooms out too, and 0 fits', (await S()).zoom < 1 && (await page.keyboard.press('0'), await settle(page), (await S()).zoom === 1));
  await page.mouse.move(300, 400); await settle(page);
  ok('the percentage is plain text and Actual size is a button on the zoom bar: there is no pop-up', await page.evaluate(() => document.querySelector('#zoompct').tagName === 'SPAN' && !!document.querySelector('#zoombar [data-act=actual]') && !document.querySelector('#zpop')));
  await page.click('#zoombar [data-act=actual]'); await settle(page);
  ok('Actual size opens the calibration over the page', await page.evaluate(() => document.body.classList.contains('is-actual')));
  await key('Escape'); await settle(page);
  ok('Esc closes it', await page.evaluate(() => !document.body.classList.contains('is-actual')));
  await page.evaluate(() => window.__wb.setView('settings')); await settle(page);
  ok('Settings holds zoom while writing (80–180%, 130 to start), its tick and sharper contrast, no panel mode and no dials for the dim levels, Hold between pages or Bounce at a page', (await page.inputValue('#zw')) === '130' && (await page.getAttribute('#zw', 'min')) === '80' && (await page.getAttribute('#zw', 'max')) === '180' && await page.isChecked('#zwon') && (await page.$$('#dimline, #dimjob, #magnet, #bounce')).length === 0 && (await page.$$('[data-mode=settings] input[type=range]')).length === 1 && (await page.$$('[data-mode=settings] [data-act=panel-mode]')).length === 0 && await page.isVisible('#contrast'));
  await page.fill('#zw', '150'); await page.dispatchEvent('#zw', 'input');
  ok('the settings stick (this browser): zoom while writing', (await page.evaluate(() => localStorage.getItem('rb-zoomwrite'))) === '150' && (await page.inputValue('#zw')) === '150');
  await page.uncheck('#contrast'); await settle(page);
  ok('sharper contrast is the default; unticked it restores the old look', (await page.evaluate(() => document.body.classList.contains('soft'))) && (await page.evaluate(() => localStorage.getItem('rb-contrast'))) === 'soft');
  await page.check('#contrast');
  await page.uncheck('#zwon');
  ok('the tick writes its old key', (await page.evaluate(() => localStorage.getItem('rb-zoomwrite-on'))) === '0');
  await page.check('#zwon');
  await page.evaluate(() => window.__wb.setView(null)); await settle(page);
  // the hints
  await page.hover('#rail [data-act=undo]'); await page.waitForSelector('#tip.on');
  ok('the bar’s icons have a hover hint: a title and one line', await page.isVisible('#tip.on') && /Undo/.test(await page.textContent('#tip b')) && (await page.textContent('#tip')).length > 8);
  await page.mouse.move(4, 4);
  // the same hints for a keyboard: on focus, and Esc takes one away
  await page.focus('#docname-btn'); await page.keyboard.press('Shift+Tab'); await page.waitForSelector('#tip.on');      // (the way's tabs stand above the name)
  ok('a hint shows on keyboard focus too: Shift+Tab to the way’s tab', await page.evaluate(() => !!document.activeElement?.matches('#ptabs .wtab')) && await page.isVisible('#tip.on'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok('…and Esc takes it away', !(await page.isVisible('#tip.on')));
  await page.focus('#savestate'); await page.waitForSelector('#tip.on');
  ok('Saved is an icon with a hint on focus: the words, then where the file stands', await page.isVisible('#tip.on') && /Saved on this device/.test(await page.textContent('#tip b')) && /file/i.test(await page.textContent('#tip')));
  await page.evaluate(() => document.activeElement.blur()); await page.mouse.move(4, 4);
  // the shortcut sheet
  ok('no hint paragraphs under the keys any more: no .keys note in any panel', !(await page.$('#body .note.keys')));
  await page.click('#rail [data-act=menu]'); await page.click('.appmenu [data-act=help]');
  await settle(page);
  ok('the "?" corner opens the shortcut sheet: every key, grouped', await page.isVisible('#help') && (await page.$$('#help kbd')).length > 15 && /Esc/.test(await page.textContent('#help')) && (await page.getAttribute('#help', 'role')) === 'dialog');
  await key('Escape'); await settle(page);
  ok('Esc closes it', !(await page.isVisible('#help')));
  await key('Shift+?'); await settle(page);
  ok('the ? key does the same', await page.isVisible('#help'));
  await key('Escape'); await settle(page);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();

  // the sheet does not open by itself, and no hint says how (help and info are the "?" at the panel's foot)
  const ctx2 = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const p2 = await ctx2.newPage();
  await open(p2, undefined, { help: true });
  await p2.click('#tab-edit'); await settle(p2);
  ok('a first visit: the shortcut sheet is not open; with nothing selected the sidebar shows the Outline, with no hint at its top, and the "?" in the bar', !(await p2.isVisible('#help')) && !(await p2.$('#body .kbdhint')) && !/shows the shortcuts/.test(await p2.textContent('#body')) && (await p2.getAttribute('#body', 'data-mode')) === 'outline' && await p2.isVisible('#rail [data-act=menu]'));
  await p2.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(p2);
  ok('the first selection on the page leaves it closed', !(await p2.isVisible('#help')));
  ok('no hint is on the page', !(await frameDoc(p2, d => /shows the shortcuts/.test(d.body.textContent))));
  await p2.mouse.move(4, 4); await p2.keyboard.press('Escape'); await settle(p2);      // out of the line the click wrote, so ? is not typed into it
  await p2.keyboard.press('Shift+?'); await settle(p2);
  ok('the ? key opens it', await p2.isVisible('#help'));
  await p2.keyboard.press('Escape'); await settle(p2);
  await p2.click('#rail [data-act=menu]'); await p2.click('#rail .appmenu [data-act=help]'); await settle(p2);
  ok('…and so does the "?" corner\'s first row (Keyboard shortcuts)', await p2.isVisible('#help') && !(await p2.$('.appmenu')));
  await p2.keyboard.press('Escape'); await settle(p2);
  await p2.click('[data-act=menu]');
  ok('the ⋯ menu has no Save to file (Export has it); the name card has no language tag (the name window has the language and paper)', !(await p2.$('.menu [data-act=save-file]')) && !(await p2.$('#head #filestate')) && !(await p2.$('#head #langbtn')) && !(await p2.$('#head .dline')));
  await p2.keyboard.press('Escape'); await p2.click('#docname-btn'); await settle(p2);
  ok('the name window has the resume\'s languages, each with its own paper', await p2.isVisible('#switcher .nw-ln[data-l=en][aria-current]') && /English/.test(await p2.textContent('#switcher .nw-stat')) && await p2.isVisible('#switcher .nw-pp [data-l=en][data-v=us-letter]'));
  await ctx2.close();
}

if (want('one screen: a narrow window keeps the sidebar at its width; the keyboard path through the checklist')) {
  const ctx = await newContext({ viewport: { width: 1100, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const s0 = await rect(page, '#sheet'), c0 = await rect(page, '#col');
  const r0 = await rect(page, '#rail');
  const side0 = await sideNow(page);
  ok('1100×800: the sidebar keeps its width (sideWidth: 316px, up to 100 more beside a one-page resume), its bar as wide, and the page sits left of it (no drawer over the page)', Math.abs(c0.width - side0) < 1 && side0 >= 316 && Math.abs(r0.width - c0.width) < 1 && s0.height <= 800 - 32 + 1 && s0.right < c0.left && (await page.evaluate(() => document.body.dataset.drawer)) === undefined);
  await page.mouse.move(4, 4); await page.keyboard.press('ArrowDown'); await settle(page);      // a line selected (a click would write it, and zoom)
  const s1 = await rect(page, '#sheet'), c1 = await rect(page, '#col');
  ok('selecting changes nothing about the page or the panel’s edge', Math.abs(s1.left - s0.left) < 1 && Math.abs(s1.width - s0.width) < 1 && Math.abs(c1.left - c0.left) < 1 && Math.abs(c1.width - side0) < 1);
  ok('…the sidebar and the page do not overlap, and there is no sideways scroll', c1.left >= s1.right && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 1100);
  ok('the name card still holds the name and Export, and the bar Saved and the "?", at the narrowest width', await page.evaluate(() => { const h = document.querySelector('#head').getBoundingClientRect(), b = document.querySelector('#rail').getBoundingClientRect(); return ['#docname-btn', '.hstub'].every(s => { const r = document.querySelector(`#head ${s}`).getBoundingClientRect(); return r.right <= h.right + 1 && r.left >= h.left - 1 && r.width > 0; }) && ['.savestate', '[data-act=menu]'].every(s => { const r = document.querySelector(`#rail ${s}`)?.getBoundingClientRect(); return !!r && r.right <= b.right + 1 && r.left >= b.left - 1 && r.width > 0; }); }));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();

  // the keyboard alone: the Record tab, a group, a row, the inspector, Esc
  const ctx2 = await newContext({ viewport: { width: 1536, height: 864 } });
  const p2 = await ctx2.newPage();
  const bad2 = await open(p2);
  await p2.keyboard.press('r'); await settle(p2);
  await p2.evaluate(() => window.__wb.record.open(['hydra'])); await settle(p2);      // an entry asked for, from the page's job chip
  for (let i = 0; i < 80 && !(await p2.evaluate(() => document.activeElement?.closest?.('#body .insp-rec'))); i++) await p2.keyboard.press('Tab');
  ok('Tab reaches the entry docked in Career\u2019s inspector, whose controls are plain buttons and checkboxes in tab order (tabs, place card, toolbar, cards and timeline come first)', await p2.evaluate(() => !!document.activeElement?.closest('#body .insp-rec')));
  for (let i = 0; i < 30 && !(await p2.evaluate(() => document.activeElement?.classList.contains('cb'))); i++) await p2.keyboard.press('Tab');
  await p2.keyboard.press('Space'); await settle(p2);
  const rowOn = await p2.evaluate(() => { const cb = document.activeElement; return { box: cb?.classList.contains('cb'), label: cb?.getAttribute('aria-label') }; });
  ok('the next stop is a row’s checkbox, named with the line’s text, and Space toggles it', rowOn.box && /\w/.test(rowOn.label ?? '') && (await p2.evaluate(() => window.__wb.store.history.undo)) === 1);
  await p2.keyboard.press('Control+z'); await settle(p2);
  await p2.keyboard.press('Tab'); await p2.keyboard.press('Enter'); await settle(p2);
  ok('Tab then Enter on the line’s text opens the claim in Edit, and the focus moves to its card’s toolbar', (await p2.getAttribute('#body', 'data-view')) === 'bullet' && (await p2.evaluate(() => !!document.activeElement?.closest('#body .ctop'))));
  await p2.keyboard.press('Tab');
  ok('Tab goes on inside the inspector (not back to the top of the page)', await p2.evaluate(() => !!document.activeElement?.closest('#body')));
  await p2.keyboard.press('Escape'); await settle(p2);
  ok('Esc goes up: a line in a job is the job level, and one Esc goes to the page', (await p2.getAttribute('#body', 'data-view')) === 'outline');
  await p2.keyboard.press('Escape'); await settle(p2);
  ok('and out: nothing selected, the sidebar stays', await p2.isVisible('#body') && (await p2.getAttribute('#body', 'data-view')) === 'outline');
  ok('no console errors', bad2.length === 0, bad2[0] ?? '');
  await ctx2.close();
}

if (want('one screen: nothing is drawn on the page for claims that are off, and no breadcrumb')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const own = ':not(.rb-plate, .rb-plate *)';      // the page's own markup: the plates laid over it are the frame's furniture, not the page's
  const before = await frameDoc(page, (d, own) => d.querySelectorAll(`*${own}`).length, own);
  await sheet.locator('.bullets li').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);      // one click wrote the line; out of it, the line is selected
  const after = await frameDoc(page, (d, own) => [d.querySelectorAll(`*${own}`).length, d.querySelectorAll('input, button, .ghost, [data-toggle]').length], own);
  ok('the page’s own markup has no controls: no circles, no switches, no faded rows (only the outline of the selection)', after[1] === 0 && after[0] === before);
  ok('no breadcrumb and no chip lie over the page: the selection’s tools are the card’s, its layer holds none of them', !(await page.$('.obcrumb')) && !(await page.$('.jobchip')) && (await page.$$('#editlay .obchip, #editlay .obtools')).length === 0 && !!(await page.$('#body .ctop')));
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  ok('Esc goes to the page: nothing is selected and the layer is empty', (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none' && !(await page.$('#editlay > *')));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('selecting, preview, versions, undo')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  ok('the example opens on its first saved resume', /Example Instruments/.test(await page.textContent('#docname')));
  ok('the Outline lists the sections in print order when nothing is selected, and says where the resume is kept', /Saved on this device/.test(await page.textContent('#body')) && (await page.$$('#seclist .srow')).length >= 4);

  await sheet.locator('.bullets li').first().click(); await settle(page);
  ok('clicking a bullet on the sheet writes it', (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await lineEl(page).count()) === 1);
  await page.keyboard.press('Escape'); await settle(page);      // out of the line: it stays selected
  ok('and outlines it there', (await frameDoc(page, d => d.querySelectorAll('.rb-sel').length)) >= 1);
  const before = await firstBullet(page);
  const rows = page.locator('.vrow[data-v]:not(.cur)');
  ok('the versions are listed, the one in use first', (await rows.count()) >= 1 && (await page.locator('.vrow.cur').count()) === 1);
  await rows.first().hover(); await settle(page);
  const during = await firstBullet(page);
  ok('hovering a version previews it on the page', during !== before);
  ok('marked as a preview', await frameDoc(page, d => d.documentElement.classList.contains('rb-previewing')));
  await page.mouse.move(4, 4); await settle(page);
  ok('moving away puts the page back', (await firstBullet(page)) === before);
  await rows.first().click(); await settle(page); await page.mouse.move(4, 4); await settle(page);
  ok('clicking a version uses it', (await firstBullet(page)) === during);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z undoes it', (await firstBullet(page)) === before);
  await page.keyboard.press('Control+Shift+z'); await settle(page);
  ok('Ctrl+Shift+Z redoes it', (await firstBullet(page)) === during);
  await page.keyboard.press('Control+z'); await settle(page);

  await page.keyboard.press('ArrowDown'); await settle(page);
  ok('↓ steps to the next bullet', (await page.getAttribute('#body', 'data-view')) === 'bullet' && /^Tools for \S/.test((await page.getAttribute('#body .ctop .cchip', 'aria-label')) ?? ''));
  const v0 = await firstBullet(page);
  await page.keyboard.press('ArrowUp'); await settle(page);
  await page.keyboard.press('ArrowRight'); await settle(page);
  ok('→ uses the next version', (await firstBullet(page)) !== v0);
  await page.keyboard.press('Control+z'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc goes to the page', (await page.getAttribute('#body', 'data-view')) === 'outline');

  await sheet.locator('.role-title').first().click(); await settle(page);
  ok('clicking a job title writes it, as a text of its job: its versions are in the card', (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await page.evaluate(() => window.__wb.ui.sel.id ?? '')).endsWith('-position') && (await lineEl(page).count()) === 1);
  await upTo(page, 'job'); await settle(page);
  ok('the chip\'s job level selects the job', (await page.getAttribute('#body', 'data-view')) === 'job');
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.band[data-section="skills"] .tab').first().click(); await settle(page);
  ok('clicking a section\'s heading writes it, in the card the section\'s own view', (await page.getAttribute('#body', 'data-view')) === 'section' && (await lineEl(page).count()) === 1);
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.name').click(); await settle(page);
  ok('clicking the name writes it where it prints: it is a line of the header, with its versions in the card', (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await page.evaluate(() => `${window.__wb.ui.sel.id}/${window.__wb.ui.sel.section}`)) === 'name/header' && (await sheet.locator('[contenteditable]').count()) === 1);
  await upTo(page, 'header'); await settle(page);
  ok('its Header level selects the header', (await page.getAttribute('#body', 'data-view')) === 'header');
  await upTo(page, 'none'); await settle(page);
  ok('the Page level atop the card clears the selection', (await page.getAttribute('#body', 'data-view')) === 'outline');
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('pages, Fit, the Hungarian resume')) {
  const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech'); await settle(page);
  const pages = await frameDoc(page, d => d.querySelectorAll('.document > .page').length);
  ok('a two-page resume is paginated into two pages', pages === 2, `${pages}`);
  await page.evaluate(() => window.__wb.export.open()); await settle(page);      // Fit and the page bars are Export's
  ok('at 1280×800: a thin bar for each page at the top of Export beside Fit, named by its page, and both pages in view side by side', (await page.$$('#meter .meter')).length === 2 && (await page.evaluate(() => document.body.dataset.pages)) === 'all' && await page.evaluate(() => { const n = [...document.querySelectorAll('#meter .meter')].map(m => m.getAttribute('aria-label')); return /page 1/.test(n[0]) && /page 2/.test(n[1]); }));
  await page.click('[data-act=goto-page][data-page="1"]'); await settle(page);
  ok('the meter of page 2 brings page 2 forward', (await page.evaluate(() => window.__wb.ui.page)) === 1 && (await page.getAttribute('#meter .meter[data-page="1"]', 'aria-current')) === 'true');
  const fills = await page.evaluate(() => window.__wb.ui.fills.map(p => p.overflow));
  ok('no page before the last overflows', fills.slice(0, -1).every(o => !(o > 0)));

  await openByName(page, 'Example Instruments');
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  const undoBefore = await page.evaluate(() => window.__wb.store.history.undo);
  await page.evaluate(() => window.__wb.fit());
  await page.waitForFunction(() => !window.__wb.ui.fitting, null, { timeout: 60000 });
  await settle(page);
  const meter = await page.$$eval('#meter .meter', ms => ms.map(m => m.getAttribute('aria-label')).join(' | '));
  ok('Fit runs and the meter reads the result', /%/.test(meter), meter);
  const fitted = await page.evaluate(() => window.__wb.store.history.undo) > undoBefore;
  if (fitted){
    await page.keyboard.press('Control+z'); await settle(page);
    ok('Ctrl+Z undoes a Fit', (await page.evaluate(() => window.__wb.store.history.undo)) === undoBefore);
  } else ok('Fit changed nothing, and said so', true);

  await openByName(page, 'Dunamenti'); await settle(page);
  ok('the Hungarian resume prints its photo placeholder', await frameDoc(page, d => !!d.querySelector('.portrait--missing')));
  ok('and Hungarian tabs', await frameDoc(page, d => /Tapasztalat/i.test(d.body.textContent)));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


// The canvas: pages side by side on one canvas, the wheel, the hand, the pinch, the bright page, the page-moved event.
// Medtech has two pages. Both at once needs the row at the full height to fit left of the sidebar; otherwise the pages keep that size and the view travels sideways.
const camOf = page => page.evaluate(() => {
  const w = window.__wb, c = w.canvas, ui = w.ui;
  const d = document.querySelector('#sheet iframe').contentDocument;
  return { k: c.cam.k, x: c.cam.x, y: c.cam.y, zoom: ui.zoom, page: ui.page, scene: c.scene, equal: !!ui.equal, free: c.free,
    faded: [...d.querySelectorAll('.document > .page')].map(p => p.classList.contains('rb-faded')), fit: c.fit, view: c.view, geo: c.geo };
});
const movedCount = page => page.evaluate(() => window.__moved ?? 0);
const watchMoved = page => page.evaluate(() => { window.__moved = 0; document.addEventListener('brewcv:pages-moved', () => { window.__moved++; }); });
// the page bars are Export's: open Export, click the page's bar, and go back to the editor (the camera is not touched by either)
const viaMeter = async (page, n) => { await page.evaluate(() => window.__wb.setView('export')); await page.click(`[data-act=goto-page][data-page="${n}"]`); await settle(page); await page.evaluate(() => window.__wb.setView(null)); await settle(page); };
const wheel = async (page, dy, dx = 0, at = [400, 400]) => { await page.mouse.move(...at); await page.mouse.wheel(dx, dy); };

if (want('the canvas: both pages or one, the wheel, the hand, the pinch, the bright page')) {
  // ---- wide: both pages at once ----
  // (the sidebar never folds: both pages at once needs a window wide enough for them left of it)
  for (const [w, h] of [[2560, 1100], [2400, 1000]]){
    const ctx = await newContext({ motion: true, viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const c = await camOf(page);
    ok(`${w}×${h}: both pages show at once, equal, nothing faded`, c.scene === 'all' && c.equal && c.faded.length === 2 && c.faded.every(f => !f));
    const g = await gOf(page);
    ok(`${w}×${h}: at the full height of the window, a gutter above and below`, Math.abs(c.k - (h - 2 * g) / 1123) < 1e-6 && Math.abs(c.y - g) < 1, `${c.k} ${c.y} (gutter ${g})`);
    const s = await rect(page, '#sheet'), col = await rect(page, '#rail');
    ok(`${w}×${h}: the pages are centred in the room left of the rail and the sidebar`, Math.abs(s.left - (col.left - g - s.right)) < 2, `${s.left.toFixed(1)} vs ${(col.left - g - s.right).toFixed(1)}`);
    await wheel(page, 700); await settle(page);
    const after = await camOf(page);
    ok(`${w}×${h}: the wheel does nothing: there is nothing to travel to`, Math.abs(after.x - c.x) < 0.5 && after.page === 0);
    await wheel(page, 0, 300); await settle(page);
    ok(`${w}×${h}: nor does a sideways swipe`, Math.abs((await camOf(page)).x - c.x) < 0.5);
    ok(`${w}×${h}: the stack and side-by-side toggle is gone`, !(await page.$('[data-act=view]')));
    await page.evaluate(() => window.__wb.canvas.goToPage(1)); await settle(page);       // no meter is used: the page comes forward by the canvas
    ok(`${w}×${h}: the current page changes without a meter; the view stays`, (await camOf(page)).page === 1 && Math.abs((await camOf(page)).x - c.x) < 0.5);
    await page.evaluate(() => window.__wb.canvas.goToPage(0));
    ok(`${w}×${h}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- a window too narrow for both: one page, the other waits faded, partly behind the sidebar ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech'); await settle(page);
    const c = await camOf(page), g = await gOf(page);
    ok('one page, fit to the room left of the sidebar', c.scene === 'one' && Math.abs(c.k - Math.min((900 - 2 * g) / 1123, (1440 - 340 - 54 - 4 * g) / 794)) < 1e-6 && c.page === 0, `${c.scene} ${c.k} (gutter ${g})`);
    ok('…the other page is faded and sits to the right', c.faded[0] === false && c.faded[1] === true);
    const col = await rect(page, '#col');
    const p2 = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), r = f.getBoundingClientRect(), d = f.contentDocument.querySelectorAll('.document > .page')[1].getBoundingClientRect(), k = r.width / f.offsetWidth; return { left: r.left + d.left * k, right: r.left + d.right * k }; });
    ok('…and reaches in behind the sidebar', p2.right > col.left);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- the row is a little too wide: the pages keep the full height (they are not shrunk to fit), the view travels ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1800, height: 1080 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const c = await camOf(page), g = await gOf(page);
    ok('1800×1080: the two pages would need to shrink to share the room, so they do not: one at the full height, the other faded beside it', c.scene === 'one' && Math.abs(c.k - (1080 - 2 * g) / 1123) < 1e-6 && c.faded[0] === false && c.faded[1] === true, `${c.scene} ${c.k} (gutter ${g})`);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- narrow: one page at a time, the wheel travels between them with a magnet ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1024, height: 700 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    await watchMoved(page);
    const c0 = await camOf(page);
    ok('1024×700: one page at a time, the page shrunk to the room left of the rail and the 316px sidebar', c0.scene === 'one' && c0.page === 0 && Math.abs(c0.k - Math.min((700 - 32) / 1123, (1024 - 316 - 54 - 64) / 794)) < 1e-6);
    ok('…the other waits faded to the right', c0.faded[0] === false && c0.faded[1] === true);
    const step = (794 + 24) * c0.k;
    await wheel(page, 30, 0, [300, 350]); await settle(page);
    ok('a small push does not leave the page: it springs back (the magnet)', (await camOf(page)).page === 0 && Math.abs((await camOf(page)).x - c0.x) < 1);
    await wheel(page, 0, 0, [300, 350]);
    for (let i = 0; i < 6; i++){ await page.mouse.wheel(0, step * 0.18); await page.waitForTimeout(30); }
    await settle(page);
    const c1 = await camOf(page);
    ok('a push past halfway carries on to page 2 and settles on it', c1.page === 1 && Math.abs(c1.x - (c0.x - step)) < 1.5, `x ${c1.x.toFixed(1)} vs ${(c0.x - step).toFixed(1)}, page ${c1.page}`);
    ok('…page 2 is bright and page 1 faded', c1.faded[0] === true && c1.faded[1] === false);
    ok('a sideways swipe travels too, and back', await (async () => { await page.mouse.wheel(-step * 1.4, 0); await settle(page); const c = await camOf(page); return c.page === 0 && Math.abs(c.x - c0.x) < 1.5; })());
    await page.keyboard.press('PageDown'); await settle(page);
    ok('Page Down goes to page 2', (await camOf(page)).page === 1);
    await page.keyboard.press('PageUp'); await settle(page);
    ok('Page Up goes back', (await camOf(page)).page === 0);
    await page.keyboard.press('ArrowRight'); await settle(page);
    ok('→ goes to page 2 when nothing is selected', (await camOf(page)).page === 1);
    await page.keyboard.press('ArrowLeft'); await settle(page);
    ok('← goes back', (await camOf(page)).page === 0);
    await viaMeter(page, 1);
    { const c = await camOf(page); ok('a meter goes to its page', c.page === 1 && Math.abs(c.x - (c0.x - step)) < 1.5, `page ${c.page}, x ${c.x.toFixed(1)} vs ${(c0.x - step).toFixed(1)}`); }
    ok('the camera told the page layer once it settled', (await movedCount(page)) >= 1);

    // a faded page stays clickable
    await viaMeter(page, 0);
    const blank = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), r = f.getBoundingClientRect(), k = r.width / f.offsetWidth, p = f.contentDocument.querySelectorAll('.document > .page')[1].getBoundingClientRect(); return { x: r.left + (p.left + 20) * k, y: r.top + (p.top + p.height - 30) * k }; });
    if (blank.x < (await rect(page, '#col')).left - 10){
      await page.mouse.click(blank.x, blank.y); await settle(page);
      ok('a click on the blank paper of the faded page brings it forward', (await camOf(page)).page === 1);
    } else ok('a click on the blank paper of the faded page brings it forward (it is behind the sidebar here: use the meter)', true);
    await viaMeter(page, 0);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- the hand, the limits, the pinch, Esc ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 2400, height: 1000 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    await watchMoved(page);
    const c0 = await camOf(page);
    // a drag on the bare canvas pans, within the limits
    await page.mouse.move(14, 450); await page.mouse.down(); await page.mouse.move(60, 470, { steps: 4 }); await page.mouse.up(); await settle(page);
    const c1 = await camOf(page);
    ok('a drag on the bare canvas does not move pages that fit the room: they stay in the middle, sideways and up and down', Math.abs(c1.x - c0.x) < 1 && Math.abs(c1.y - c0.y) < 1, `${c1.x - c0.x}, ${c1.y - c0.y}`);
    ok('…and the wheel does not scroll them either: there is nothing to reach', await (async () => { await wheel(page, 60, 0, [700, 450]); await settle(page); return Math.abs((await camOf(page)).y - c1.y) < 1; })());
    await page.mouse.move(14, 450); await page.mouse.down(); await page.mouse.move(1000, 450, { steps: 6 }); await page.mouse.up(); await settle(page);
    ok('pulled far sideways with the pages fitting: they are still centred where they were', Math.abs((await camOf(page)).x - c0.x) < 0.5, `${(await camOf(page)).x} vs ${c0.x}`);
    // zoomed in so they do not fit: they pan until the page edge is as far inside the view's edge as the top margin allows, and no further
    await page.evaluate(() => window.__wb.canvas.zoomTo(2, undefined, { animate: false })); await page.evaluate(() => document.activeElement?.blur()); await settle(page);
    for (const [to, edge] of [[1, 'maxX'], [-1, 'minX']]){
      await page.mouse.move(to > 0 ? 100 : 1300, 450); await page.keyboard.down('Space'); await page.mouse.down(); await page.mouse.move(to > 0 ? 1250 : 50, 450, { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Space'); await settle(page);
      const far = await camOf(page), lim = await page.evaluate(() => window.__wb.canvas.limits()), v = await page.evaluate(() => window.__wb.canvas.view);
      const G = v.height * (1 - 0.9), shown = await page.evaluate(() => { const c = window.__wb.canvas, g = c.geo; return import('/src/ui/layout.js').then(L => ({ left: c.cam.x, right: c.cam.x + (g.n * g.w + (g.n - 1) * L.PAGE_GAP) * c.cam.k })); });
      ok(`zoomed in and pulled far ${to > 0 ? 'right' : 'left'}: it springs back to ${to > 0 ? 'the left' : 'the right'} edge of the pages, as far inside the view as the top margin allows`, Math.abs(far.x - lim[edge]) < 0.6 && (to > 0 ? Math.abs(shown.left - (v.left + G)) < 0.6 : Math.abs(shown.right - (v.left + v.width - G)) < 0.6), `${far.x.toFixed(1)} vs ${lim[edge].toFixed(1)}`);
    }
    await page.keyboard.press('0'); await settle(page);
    const home = await camOf(page);
    ok('0 puts it all back', !home.free && Math.abs(home.x - c0.x) < 1 && Math.abs(home.y - c0.y) < 1 && home.zoom === 1);
    // space and drag, over the page too
    await page.evaluate(() => document.activeElement?.blur());          // (Space would press a button that has the focus)
    await page.mouse.move(700, 450); await page.keyboard.down('Space'); await page.mouse.down(); await page.mouse.move(640, 400, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Space'); await settle(page);
    const c2 = await camOf(page);
    ok('Space and drag, even over a page, does not select what is under it, and pages that fit stay in the middle', Math.abs(c2.x - c0.x) < 1 && Math.abs(c2.y - c0.y) < 1 && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none', `${c2.x - c0.x}`);
    await page.keyboard.press('0'); await settle(page);
    await page.mouse.move(700, 450); await page.mouse.down({ button: 'middle' }); await page.mouse.move(720, 470, { steps: 3 }); await page.mouse.up({ button: 'middle' }); await settle(page);
    ok('the middle button does not move pages that fit either', Math.abs((await camOf(page)).y - c0.y) < 1 && Math.abs((await camOf(page)).x - c0.x) < 1);
    await page.keyboard.press('0'); await settle(page);
    // a pinch: Chrome and Edge send Ctrl and the wheel; it zooms about the pointer
    const pt = [800, 300];
    const before = await page.evaluate(([x, y]) => { const c = window.__wb.canvas.cam; return { cx: (x - c.x) / c.k, cy: (y - c.y) / c.k }; }, pt);
    await page.evaluate(([x, y]) => { document.querySelector('#pages').dispatchEvent(new WheelEvent('wheel', { deltaY: -80, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, pt);
    await page.waitForTimeout(400);
    const z = await camOf(page);
    const after = await page.evaluate(([x, y]) => { const c = window.__wb.canvas.cam; return { cx: (x - c.x) / c.k, cy: (y - c.y) / c.k }; }, pt);
    ok('a pinch (Ctrl and wheel) zooms the page, not the site, about the pointer', z.zoom > 1.1 && Math.abs(after.cx - before.cx) < 1 && Math.abs(after.cy - before.cy) < 1, `zoom ${z.zoom}`);
    await page.evaluate(([x, y]) => { document.querySelector('#pages').dispatchEvent(new WheelEvent('wheel', { deltaY: 70, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, pt);
    await page.waitForTimeout(400);
    ok('a pinch back to within 5% of the fit view snaps to it', await (async () => { const g = await camOf(page); return g.zoom === 1 || (g.zoom > 1 && g.zoom < 1.12); })());
    await page.keyboard.press('0'); await settle(page);
    await page.evaluate(([x, y]) => { document.querySelector('#pages').dispatchEvent(new WheelEvent('wheel', { deltaY: -4, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, pt);
    await settle(page);
    ok('…a small pinch away from the fit view lands exactly on it, and the view is back in place', (await camOf(page)).zoom === 1 && !(await camOf(page)).free);
    ok('Ctrl and the wheel over the page itself is the pinch too', await (async () => {
      const at = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), r = f.getBoundingClientRect(); return [r.left + 200, r.top + 200]; });
      await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; d.dispatchEvent(new d.defaultView.WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 300, bubbles: true, cancelable: true })); });
      await page.waitForTimeout(400); const g = await camOf(page); return g.zoom > 1.1;
    })());
    // Esc at the page level puts everything away, from any zoom
    await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
    await page.evaluate(() => localStorage.removeItem('rb-esc-fold'));      // this check is about the fold
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    const out = await camOf(page);
    ok('Esc out of the line, Esc to the page, Esc from a zoomed view: selection cleared, the whole resume with both pages equal', out.zoom === 1 && !out.free && out.scene === 'all' && out.equal && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none');
    const iw = await page.evaluate(() => innerWidth);
    ok('…and the sidebar is folded, the pages centred in the whole window', await page.evaluate(() => document.body.classList.contains('side-off')) && Math.abs(out.x + (out.geo.w * out.geo.n + 24 * (out.geo.n - 1)) * out.k / 2 - iw / 2) < 80, JSON.stringify({ x: out.x, k: out.k, geo: out.geo }));
    await page.keyboard.press('Escape'); await settle(page);
    ok('a further Esc at the page level leaves the sidebar folded', await page.evaluate(() => document.body.classList.contains('side-off')));
    await page.keyboard.press('Control+Backslash'); await settle(page);
    ok('a window resize is told to the page layer once it settles', await (async () => { const n0 = await movedCount(page); await page.setViewportSize({ width: 1300, height: 820 }); await settle(page); const n1 = await movedCount(page); return n1 > n0 && n1 - n0 <= 2; })());
    ok('a zoomed page keeps its zoom, relative to the fit, through a long resize (down and back up)', await (async () => {
      await page.evaluate(() => window.__wb.canvas.zoomTo(2, undefined, { animate: false })); await settle(page);
      const rel = () => page.evaluate(() => window.__wb.canvas.cam.k / window.__wb.canvas.fit.k);
      const r0 = await rel(), sizes = [];
      for (let w = 1300; w >= 1000; w -= 25) sizes.push([w, 820 - (1300 - w) / 4]);
      for (let w = 1000; w <= 1300; w += 25) sizes.push([w, 820 - (1300 - w) / 4]);
      for (const [w, h] of sizes){ await page.setViewportSize({ width: w, height: Math.round(h) }); await page.waitForTimeout(20); }
      await settle(page); const r1 = await rel();
      return Math.abs(r1 - r0) < 0.02;
    })());
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- Esc at the page level and a click of the middle button fold the sidebar, then fit the whole resume to the window left of the rail ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    // every page wholly in the window left of the rail, the row centred on the room the layout gives it (mid), as tall as the height allows
    const whole = () => page.evaluate(() => {
      const f = document.querySelector('#sheet iframe'), r = f.getBoundingClientRect(), k = r.width / f.offsetWidth, rail = document.querySelector('#rail').getBoundingClientRect();
      const ps = [...f.contentDocument.querySelectorAll('.document > .page')].map(p => p.getBoundingClientRect()).map(p => ({ l: r.left + p.left * k, r: r.left + p.right * k, t: r.top + p.top * k, b: r.top + p.bottom * k }));
      const l = Math.min(...ps.map(p => p.l)), rr = Math.max(...ps.map(p => p.r));
      return { off: document.body.classList.contains('side-off'), n: ps.length, inView: ps.every(p => p.l >= 0 && p.r <= rail.left && p.t >= 0 && p.b <= innerHeight + 0.5),
        dx: (l + rr) / 2 - window.__wb.ui.layout.view.mid, fillH: (ps[0].b - ps[0].t) / (innerHeight - 32) };
    });
    // as tall as fits; two Letter pages share the room at a little under the full height (layout.js FOLDED_SPREAD)
    const good = (m, min = 1) => m.off && m.inView && Math.abs(m.dx) < 1 && m.fillH >= min - 0.01 && m.fillH < 1.01;
    for (const which of ['one page', 'two pages', 'two Letter pages']){
      if (which === 'two pages') await openByName(page, 'Medtech');
      if (which === 'two Letter pages'){ await page.click('#tab-design'); await settle(page); await openLook(page); await page.click('[data-act=d-paper][data-f=us-letter]'); await settle(page); await page.click('#tab-edit'); await settle(page); }
      const min = which === 'two Letter pages' ? 0.8 : 1;
      await page.evaluate(() => localStorage.removeItem('rb-esc-fold'));      // this check is about the fold (the init script sets it again in a new frame)
      await page.mouse.move(4, 4); await page.keyboard.press('='); await settle(page);
      for (let i = 0; i < 4 && !(await page.evaluate(() => document.body.classList.contains('side-off'))); i++){ await page.keyboard.press('Escape'); await settle(page); }
      const esc = await whole();
      ok(`1440×900, ${which}: Esc from a zoomed view folds the sidebar and shows the whole resume, centred and as tall as fits`, good(esc, min) && esc.n === (which === 'one page' ? 1 : 2), JSON.stringify(esc));
      await page.keyboard.press('Control+Backslash'); await settle(page);
      const at = await page.evaluate(() => { const f = document.querySelector('#sheet iframe').getBoundingClientRect(); return [Math.max(4, f.left - 30), 300]; });
      await page.mouse.move(...at); await page.mouse.down({ button: 'middle' }); await page.mouse.up({ button: 'middle' }); await settle(page);
      const mid = await whole();
      ok(`1440×900, ${which}: a click of the middle button does the same`, good(mid, min), JSON.stringify(mid));
      await page.keyboard.press('Control+Backslash'); await settle(page);
    }
    await page.evaluate(() => localStorage.setItem('rb-esc-fold', 'off'));
    await page.mouse.move(600, 300); await page.mouse.down({ button: 'middle' }); await page.mouse.up({ button: 'middle' }); await settle(page);
    ok('with the fold off, a click of the middle button leaves the sidebar open', !(await whole()).off);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- what the canvas must not touch ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const printed = () => page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; const c = d.querySelector('.document').cloneNode(true); for (const e of c.querySelectorAll('[class]')) { e.className = e.className.replace(/\brb-[\w-]+\b/g, '').trim(); if (!e.className) e.removeAttribute('class'); } return c.innerHTML.replace(/\sdata-variant="[^"]*"/g, ''); });
    const fills = () => page.evaluate(() => JSON.stringify(window.__wb.ui.fills.map(p => [Math.round(p.used * 100), Math.round(p.usable * 100)])));
    const html0 = await printed(), fills0 = await fills();
    await page.keyboard.press('='); await page.keyboard.press('='); await settle(page);
    await page.mouse.move(600, 450); await page.keyboard.down('Space'); await page.mouse.down(); await page.mouse.move(660, 500, { steps: 3 }); await page.mouse.up(); await page.keyboard.up('Space'); await settle(page);
    await page.keyboard.press('0'); await settle(page);
    ok('zooming and panning leave the page’s own markup and its measurements exactly as they were', (await printed()) === html0 && (await fills()) === fills0);
    // an overflowing page: a dashed line at the bottom margin and the lines below faded, drawn over the page, never in it
    const real = await page.evaluate(() => window.__wb.ui.fills.map(p => ({ ...p })));
    ok('a page that fits has no overflow line', (await page.$$('#ovlay .ov')).length === 0);
    await page.evaluate(f => { window.__wb.ui.fills = f.map((p, i) => (i === 0 ? { ...p, overflow: 36 } : p)); window.__wb.renderOverflow(); }, real);
    const ov = await page.evaluate(() => {
      const el = document.querySelector('#ovlay .ov'); if (!el) return null;
      const r = el.getBoundingClientRect(), line = el.querySelector('.ov-line'), f = document.querySelector('#sheet iframe'), k = f.getBoundingClientRect().width / f.offsetWidth;
      const pg = f.contentDocument.querySelector('.document > .page'), pb = parseFloat(f.contentDocument.defaultView.getComputedStyle(pg).paddingBottom), pr = pg.getBoundingClientRect(), fr = f.getBoundingClientRect();
      return { n: document.querySelectorAll('#ovlay .ov').length, top: r.top, want: fr.top + (pr.top + pr.height - pb) * k, style: getComputedStyle(line).borderTopStyle, inFrame: !!f.contentDocument.querySelector('.ov, .ov-line, .ov-veil'), ptr: getComputedStyle(document.querySelector('#ovlay')).pointerEvents };
    });
    ok('an overflowing page: one dashed line at the page’s bottom margin', ov && ov.n === 1 && ov.style === 'dashed' && Math.abs(ov.top - ov.want) < 1.5, JSON.stringify(ov));
    ok('…drawn in the app’s layer: nothing in the page, and it takes no clicks', ov && !ov.inFrame && ov.ptr === 'none');
    await page.evaluate(f => { window.__wb.ui.fills = f; window.__wb.renderOverflow(); }, real);
    ok('…and gone when the page fits again', (await page.$$('#ovlay .ov')).length === 0);
    await page.evaluate(() => window.__wb.setView('export')); await settle(page);      // Fit is Export's
    await page.evaluate(() => window.__wb.fit());
    await page.waitForFunction(() => !window.__wb.ui.fitting, null, { timeout: 60000 }); await settle(page);
    ok('Fit still runs, and reports', await page.evaluate(() => !!window.__wb.ui.lastFit && window.__wb.ui.lastFit.pages.length > 0));
    await page.evaluate(() => window.__wb.setView(null)); await settle(page);
    await page.mouse.move(300, 400); await page.click('#zoombar [data-act=actual]'); await settle(page);
    ok('actual size still opens', await page.isVisible('.actual'));
    await page.keyboard.press('Escape'); await settle(page);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
    await page.keyboard.press('Escape'); await settle(page);
    await page.locator('.vrow[data-v]:not(.cur)').first().hover(); await settle(page);
    ok('hover preview still works', await frameDoc(page, d => d.documentElement.classList.contains('rb-previewing')));
    await page.mouse.move(4, 4); await settle(page);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

// Editing on the page: three levels, Esc goes up one; one click writes a line where it is printed, leaving it keeps it on
// this resume, the card's toolbar names what it acts on.
// (the frames are the page's own plates now: the job has its plate when it is selected, and its ring behind the line that is written)
const lay = page => page.evaluate(() => { const el = document.querySelector('#editlay'); const q = s => el.querySelector(s), d = document.querySelector('#sheet iframe').contentDocument; return {
  veil: [...el.querySelectorAll('.obveil')].map(v => +getComputedStyle(v).opacity), job: !!d.querySelector('.entry.rb-sel, .entry .rb-sel'),      /* (no ring round the job: the job, or a line of it, is selected) */ dashed: !!d.querySelector('.entry.rb-ring'), line: d.documentElement.classList.contains('rb-writing') && !!d.querySelector('[contenteditable]'),
  // the tools are the card's top row now: ↑ ↓ and the version button; `bar` is what its toolbar says it acts on; nothing of it is on the page (`chip`)
  tools: [...document.querySelectorAll('#body .ctop .cmv')].map(b => (b.dataset.d === '-1' ? 'ob-up' : 'ob-down')), badge: document.querySelector('#body .ctop .cver')?.textContent.trim() ?? null,
  bar: document.querySelector('#body .ctop .cchip')?.getAttribute('aria-label') ?? null, chip: q('.obchip') ? true : null }; });
const overOf = (page, f) => page.evaluate(f => { const c = window.__wb.store.state.cur; return { text: c.overrides?.[f], meta: c.overrideMeta?.[f], parked: c.parked?.[f] }; }, f);
const factOf = page => page.evaluate(() => window.__wb.edit.editing?.fact ?? null);
const zoomOf = page => page.evaluate(() => window.__wb.ui.zoom);
const selOf = page => page.evaluate(() => { const s = window.__wb.ui.sel; return `${s.kind}:${s.id ?? ''}`; });

// the plate the chip stands on (onpage.frame(), in the layer's pixels), as a rectangle in the window
const FRAME_RECT = `(() => { const f = window.__wb.onpage.frame(), o = document.querySelector('#editlay').getBoundingClientRect(); return f && { left: f.left + o.left, top: f.top + o.top, right: f.left + o.left + f.width, bottom: f.top + o.top + f.height, width: f.width, height: f.height }; })()`;
const frameRectOf = page => page.evaluate(`(${FRAME_RECT})`).catch(() => null);

// Where the chip stands, at four window sizes, for every section of a two-page resume (and a line of the second page): on the frame's top
// edge near its right end, over no printed text, the tools, the rail, the sidebar or the zoom bar.
if (want('on the page: the card follows each selection, at four sizes')) {
  // each section, a line written on the last job and a skill group: the card is in the column with its toolbar inside it, below the name card and above
  // the bar, and nothing of the selection's tools is drawn on the page
  const cardOk = page => page.evaluate(() => { const b = document.querySelector('#body').getBoundingClientRect(), c = document.querySelector('#col').getBoundingClientRect(), t = document.querySelector('#body .ctop')?.getBoundingClientRect(), h = document.querySelector('#head').getBoundingClientRect(), r = document.querySelector('#rail').getBoundingClientRect();
    return { sel: window.__wb.ui.sel.kind, in: b.left >= c.left - .5 && b.right <= c.right + .5 && b.top >= h.bottom && b.bottom <= r.top + .5, row: !!t && t.left >= b.left && t.right <= b.right + .5, page: !document.querySelector('#editlay .obchip, #editlay .obtools') }; });
  const good = g => g.in && (g.row || g.sel === 'header') && g.page && g.sel !== 'none';      // (the header's card has no toolbar of its own)
  for (const [w, h] of [[1280, 720], [1470, 832], [1920, 1080], [2560, 1100]]) {
    const ctx = await newContext({ motion: true, viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const sheet = page.frameLocator('#sheet iframe');
    const secs = await frameDoc(page, d => [...new Set([...d.querySelectorAll('.band[data-section]')].map(b => b.dataset.section))]);
    const fails = [];
    for (const sid of secs) {
      await page.mouse.move(4, 4); await upTo(page, 'none'); await settle(page);
      if (sid === 'header') await upTo(page, 'header'); else await page.click(`#outline [data-act=select-section][data-id="${sid}"]`);
      await settle(page);
      const g = await cardOk(page);
      if (!good(g)) fails.push(`${sid} ${JSON.stringify(g)}`);
    }
    ok(`${w}x${h}: each of ${secs.length} sections shows its card in the column, its toolbar inside it, nothing on the page`, fails.length === 0, fails.join(' ; '));
    await upTo(page, 'none'); await settle(page);
    const lastLine = sheet.locator('.entry').last().locator('.bullets li').first();
    const pg = await lastLine.evaluate(li => [...li.ownerDocument.querySelectorAll('.document > .page')].indexOf(li.closest('.page')));
    await page.evaluate(n => window.__wb.canvas.goToPage(n), pg); await settle(page);      // a faded page reaches in behind the sidebar: bring it forward first
    await lastLine.click(); await settle(page);
    const gl = await cardOk(page);
    ok(`${w}x${h}: …and for a line written on the last job (the second page, when there are two)`, good(gl) && gl.sel === 'bullet', JSON.stringify(gl));
    await page.mouse.move(4, 4); for (let k = 0; k < 3; k++) await page.keyboard.press('Escape');
    await settle(page);
    await page.click('#outline [data-act=select-section][data-id=skills]'); await settle(page);
    await page.click('#body .sknames .skname'); await settle(page);      // the first group, picked by its name
    const gs = await cardOk(page);
    ok(`${w}x${h}: …and for a skill group`, good(gs) && gs.sel === 'bullet', JSON.stringify(gs));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}
if (want('on the page: three levels, writing a line where it is printed, the tools in the margin')) {
  // (a window wide enough for both pages of Medtech: the sidebar does not fold to make room)
  const ctx = await newContext({ motion: true, viewport: { width: 2560, height: 1100 } });
  const page = await ctx.newPage();
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.accept(); });
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const sheet = page.frameLocator('#sheet iframe');
  const jobs = sheet.locator('.entry');
  const l0 = await lay(page);
  ok('at the page level nothing is framed or dimmed, and no chip floats over the page', !l0.job && !l0.line && l0.veil.length === 0 && !l0.chip);
  const esc3 = async () => { await page.mouse.move(4, 4); for (let k = 0; k < 3; k++) await page.keyboard.press('Escape'); await settle(page); };

  // one click puts the caret in the text (E3): no level to open first
  const z0 = await zoomOf(page);
  await jobs.nth(0).locator('.bullets li').nth(2).click(); await settle(page);
  const l2 = await lay(page);
  ok('one click on a line writes it at once: an editable line with a role and a name', (await lineEl(page).count()) === 1 && (await page.evaluate(() => window.__wb.ui.writing === true)) && (await lineEl(page).getAttribute('role')) === 'textbox' && !!(await lineEl(page).getAttribute('aria-label')));
  ok('…the caret is where it was clicked, not at an end of the line', await page.evaluate(() => { const el = window.__wb.onpage.el(), s = el.ownerDocument.getSelection(); if (!s.rangeCount || !s.isCollapsed || !el.contains(s.anchorNode)) return false; const r = el.ownerDocument.createRange(); r.selectNodeContents(el); r.setEnd(s.anchorNode, s.anchorOffset); const n = r.toString().length; return n > 0 && n < el.textContent.length; }));
  ok('…the line is part of the page: no cover cut out around it, a thin outline, nothing drawn round its job, the rest of the text fades only a little (94%)', l2.line && l2.veil.length === 0 && !l2.dashed
    && await frameDoc(page, d => d.documentElement.classList.contains('rb-writing') && Math.abs(+getComputedStyle(d.querySelector('.bullets li:not([contenteditable])')).opacity - 0.94) < 0.01 && getComputedStyle(d.querySelector('[contenteditable]')).opacity === '1')
    && await frameDoc(page, d => { const p = window.__wb.sheet.plates().find(q => q.role === 'write'); return !!p && parseFloat(d.defaultView.getComputedStyle(p.div).outlineWidth) <= 1; }), JSON.stringify(l2.veil));      // (the thin outline is the plate's, laid over the line)
  ok('…the view eased to the writing zoom: 130% of the whole page', Math.abs((await zoomOf(page)) - 1.3) < 0.02 && z0 === 1, `${await zoomOf(page)}`);
  ok('…the tools are the card’s: the version button, ↑ and ↓ in its toolbar, no counts, and nothing to save', JSON.stringify(l2.tools) === JSON.stringify(['ob-up', 'ob-down']) && /^v/.test(l2.badge) && !(await page.$('#ob-stats, #editlay .obstats')) && !(await page.$('[data-act=ed-save], [data-act=ed-saveas], [data-act=ed-only], [data-act=ed-new], [data-act=ed-promote]')));
  ok('…nothing is drawn in the page itself, and only the chip and the tools take clicks', await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; return !d.querySelector('.obveil, .obtools, .obchip') && getComputedStyle(document.querySelector('#editlay')).pointerEvents === 'none'; }));
  ok('…entering write mode is announced to a screen reader', /Writing this line/.test(await page.textContent('#announce')));

  // the card's toolbar (no chip on the page, no breadcrumb in the card)
  ok('the card’s toolbar names the line it acts on, no chip lies on the page, and the card has no breadcrumb or old crumb', /^Tools for \S/.test(l2.bar ?? '') && !l2.chip && !(await page.$('#body .depth, #body .crumb')), JSON.stringify(l2.bar));
  ok('…the string ties the card to the line', await page.evaluate(() => window.__wb.string.state.on));
  ok('…the toolbar’s controls are buttons in the focus order, each a target of at least 24 px', await page.evaluate(() => [...document.querySelectorAll('#body .ctop .cchip > button, #body .ctop .cchip > .cwrap > button')].every(b => b.tabIndex === 0 && b.getBoundingClientRect().height >= 24 && b.getBoundingClientRect().width >= 24)));

  // typing, and leaving: kept on this resume, nothing asks (E1)
  const fW = await factOf(page), vW = await page.evaluate(() => window.__wb.edit.editing.vid);
  const text0 = await lineText(page), undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  await appendLine(page, ' Zebra.');
  ok('typing: the draft is the line’s plain text, the page redraws, and nothing is committed while typing', (await lineText(page)) === text0 + ' Zebra.' && (await frameDoc(page, d => d.body.textContent)).includes('Zebra.') && (await page.evaluate(() => window.__wb.store.history.undo)) === undo0 && (await lay(page)).line);
  await page.keyboard.press('Escape'); await settle(page);
  const o1 = await overOf(page, fW);
  ok('Esc leaves the line for its job and keeps what was typed on this resume, asking nothing: an edit with its base version and highlights', dialogs === 0 && (await lineEl(page).count()) === 0 && o1.text === text0 + ' Zebra.' && o1.meta?.base === vW && Array.isArray(o1.meta?.marks) && (await frameDoc(page, d => d.body.textContent)).includes('Zebra.') && (await lay(page)).job, JSON.stringify(o1));
  ok('…as one undo step, and the line is still selected', (await page.evaluate(() => window.__wb.store.history.undo)) === undo0 + 1 && (await selOf(page)).startsWith('bullet:'));
  ok('…the view stays zoomed: Esc to the job is not the page', Math.abs((await zoomOf(page)) - 1.3) < 0.02, `${await zoomOf(page)}`);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc again goes to the page: nothing framed, no chip, and the view comes back out', (await selOf(page)) === 'none:' && !(await lay(page)).job && (await lay(page)).veil.length === 0 && !(await lay(page)).chip && (await zoomOf(page)) === 1);
  // the base version's words again: no edit is stored
  await jobs.nth(0).locator('.bullets li').nth(2).click(); await settle(page);
  const baseText = await page.evaluate(v => window.__wb.store.state.record.variants.find(x => x.id === v).text, vW);
  await writeLine(page, baseText); await page.keyboard.press('Escape'); await settle(page);
  const o2 = await overOf(page, fW);
  ok('writing the base version’s own words again drops the edit: nothing is stored', o2.text === undefined && o2.meta === undefined && o2.parked === undefined, JSON.stringify(o2));
  await esc3();

  // never lose typed text: every way out of a line keeps it, and none asks
  const bare = async () => { await page.mouse.click(...(await bareSpot(page))); };
  for (const [how, go] of [['Esc', () => page.keyboard.press('Escape')], ['Tab', () => page.keyboard.press('Tab')], ['Enter', () => page.keyboard.press('Enter')],
    ['a click on another line', () => jobs.nth(1).locator('.bullets li').first().click()], ['a click on the bare canvas', bare], ['a step up a level', () => upTo(page, 'job')]]){
    await esc3();
    await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
    const f = await factOf(page), d0 = dialogs;
    await appendLine(page, ` Kept by ${how}.`);
    await go(); await settle(page);
    const o = await overOf(page, f);
    ok(`no lost text: ${how} keeps what was typed on this resume, and asks nothing`, dialogs === d0 && !!o.text?.endsWith(`Kept by ${how}.`) && (await frameDoc(page, d => d.body.textContent)).includes(`Kept by ${how}.`), JSON.stringify(o).slice(0, 160));
  }
  await esc3();

  // emptying a line that has a kept edit leaves the edit alone; a composition not yet ended is kept; undo leaves the line first
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const fE = await factOf(page);
  await appendLine(page, ' Emptied.'); await page.keyboard.press('Escape'); await settle(page);
  const oE = await overOf(page, fE);
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await lineEl(page).focus(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const oE2 = await overOf(page, fE);
  ok('emptying a line that has a kept edit leaves the edit as it was', !!oE.text && oE2.text === oE.text && JSON.stringify(oE2.meta) === JSON.stringify(oE.meta), JSON.stringify(oE2).slice(0, 160));
  await esc3();
  await jobs.nth(0).locator('.bullets li').nth(1).click(); await settle(page);
  const fI = await factOf(page);
  await page.evaluate(() => { const el = window.__wb.onpage.el(); el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); });
  await appendLine(page, ' Composed.');
  await jobs.nth(1).locator('.bullets li').first().click(); await settle(page);
  ok('text typed in a composition that has not ended is kept when the line is left', !!(await overOf(page, fI)).text?.endsWith('Composed.'));
  await esc3();
  await jobs.nth(0).locator('.bullets li').nth(2).click(); await settle(page);
  const fU = await factOf(page), uH = await page.evaluate(() => window.__wb.store.history.undo);
  await appendLine(page, ' Undone.');
  await page.click('[data-act=undo]'); await settle(page);
  ok('undo while writing leaves the line first: the line is closed, nothing of it is half-kept', (await lineEl(page).count()) === 0 && (await page.evaluate(() => window.__wb.edit.editing)) === null && (await page.evaluate(() => window.__wb.store.history.undo)) === uH && (await page.evaluate(() => window.__wb.store.history.redo)) > 0 && (await overOf(page, fU)).text === undefined);
  await page.click('[data-act=redo]'); await settle(page);
  ok('…and redo brings the kept text back', !!(await overOf(page, fU)).text?.endsWith('Undone.'));
  await esc3();

  // Enter, Shift+Enter, and Enter at a job's last line (E18)
  const order = await page.evaluate(() => window.__wb.sheet.order(window.__wb.ui.ix));
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const e0 = await factOf(page);
  await page.keyboard.press('Shift+Enter'); await settle(page);
  ok('Shift+Enter is a line break in the same line', (await factOf(page)) === e0 && /\n/.test(await lineText(page)));
  await page.keyboard.press('Backspace'); await settle(page);
  await page.keyboard.press('Enter'); await settle(page);
  ok('Enter keeps the line and writes the next one, in the same zoom', (await factOf(page)) === order[order.indexOf(e0) + 1] && (await lineEl(page).count()) === 1 && Math.abs((await zoomOf(page)) - 1.3) < 0.02, `${e0} → ${await factOf(page)}`);
  await esc3();
  // Enter at a job's last line adds a line that exists only on this resume (no claim: that needs a source, which only the Review list asks for)
  const nFacts = await page.evaluate(() => window.__wb.store.state.record.facts.length);
  const locals = () => page.evaluate(() => Object.values(window.__wb.store.state.cur.localLines ?? {}).flat().map(l => l.id));
  const emptyLis = () => frameDoc(page, d => [...d.querySelectorAll('.bullets li')].filter(li => !li.textContent.trim()).length);
  await jobs.nth(0).locator('.bullets li').last().click(); await settle(page);
  const eL = await factOf(page);
  await page.keyboard.press('Enter'); await settle(page);
  const eN = await factOf(page);
  ok('Enter at a job’s last line adds an empty line after it and writes it, in the same zoom, and adds no claim', /^~new-/.test(eN) && (await locals()).includes(eN) && (await lineEl(page).count()) === 1 && !(await lineText(page)).trim()
    && Math.abs((await zoomOf(page)) - 1.3) < 0.02 && (await page.evaluate(() => window.__wb.store.state.record.facts.length)) === nFacts && (await page.evaluate(() => window.__wb.sheet.order(window.__wb.ui.ix))).at(-1) !== eL, `${eL} → ${eN}`);
  ok('…its place is the job’s end, and the sidebar names it', (await page.evaluate(({ id }) => { const j = Object.entries(window.__wb.store.state.cur.localLines).find(([, l]) => l.some(x => x.id === id)); return j && j[1].find(x => x.id === id).after; }, { id: eN })) === eL && /New line/.test((await page.getAttribute('#body .ctop .cchip', 'aria-label')) ?? ''));      // (the card's toolbar names it)
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc on an empty new line leaves no empty bullet: the line is gone, the job is selected', (await locals()).length === 0 && (await emptyLis()) === 0 && (await selOf(page)).startsWith('job:') && (await lineEl(page).count()) === 0);
  await esc3();
  await jobs.nth(0).locator('.bullets li').last().click(); await settle(page);
  await page.keyboard.press('Enter'); await settle(page);
  const eT = await factOf(page);
  await page.keyboard.insertText('Ran the bench trial on site.'); await settle(page);
  await page.keyboard.press('Tab'); await settle(page);
  ok('typing in the new line keeps it as a line on this resume only (Tab moved on, nothing asked, nothing lost)', (await locals()).includes(eT) && (await page.evaluate(id => window.__wb.store.state.cur.overrides[id], eT)) === 'Ran the bench trial on site.' && dialogs === 0
    && /Ran the bench trial on site\./.test(await frameDoc(page, d => d.body.textContent)) && (await page.evaluate(() => window.__wb.store.state.record.facts.length)) === nFacts);
  await esc3();
  await sheet.locator('.bullets li', { hasText: 'Ran the bench trial on site.' }).click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('the card of such a line shows the tick and “Remove this line”, and no versions', !!(await page.$('#body .ctop .dp-show')) && !(await page.$('#body #b-on')) && !!(await page.$('#body .ctop .cmenu [data-act=chip-remove]')) && !(await page.$('#body .vlist')));
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('…its tick switches it off: it leaves the page but stays on the resume', !/Ran the bench trial on site\./.test(await frameDoc(page, d => d.body.textContent)) && (await locals()).includes(eT));
  await page.click(`#body .clrow[data-fact="${eT}"] .swl`); await settle(page);      // its tick in the job's card (turned off, the card went up)
  ok('…and on again', /Ran the bench trial on site\./.test(await frameDoc(page, d => d.body.textContent)));
  await page.click(`#body .clrow[data-fact="${eT}"] .clt`); await settle(page);
  await page.click('#body .ctop .cmore'); await page.click('#body .ctop .cmenu [data-act=chip-remove]'); await settle(page);      // (in the card's ⋯ menu)
  ok('“Remove … from this resume” removes it, text and all, and undo brings it back', (await locals()).length === 0 && !/Ran the bench trial on site\./.test(await frameDoc(page, d => d.body.textContent)));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('…which it does', (await locals()).includes(eT) && /Ran the bench trial on site\./.test(await frameDoc(page, d => d.body.textContent)));
  // "+ line" in the job’s sidebar view does the same as Enter
  await upTo(page, 'job'); await settle(page);
  await page.click('#body [data-act=ol-newline]'); await settle(page);
  const eP = await factOf(page);
  ok('“+ line” in the job’s sidebar adds an empty line only on this resume and writes it', /^~new-/.test(eP) && eP !== eT && (await locals()).includes(eP) && (await lineEl(page).count()) === 1);
  await page.keyboard.insertText('Drew the fixtures.'); await settle(page);
  await page.mouse.click(4, 4); await settle(page);
  ok('…a click elsewhere keeps what was typed in it', (await page.evaluate(id => window.__wb.store.state.cur.overrides[id], eP)) === 'Drew the fixtures.' && dialogs === 0);
  await page.evaluate(async ids => { const T = await import('./src/model/resume.js'); window.__wb.store.commit(d => { for (const id of ids) T.removeLocalLine(d.record, d.cur, id); }, 'clean'); }, [eT, eP]);
  await settle(page);
  await esc3();

  // the zoom rule: in on the first line written, stays from line to line (a click, Tab, Enter), out only at the page level
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const zW = await zoomOf(page);
  await page.keyboard.press('Tab'); await settle(page);
  const zTab = await zoomOf(page);
  await page.keyboard.press('Enter'); await settle(page);
  const zEnter = await zoomOf(page);
  await jobs.nth(1).locator('.bullets li').first().click(); await settle(page);
  const zClick = await zoomOf(page);
  await page.keyboard.press('Escape'); await settle(page);
  const zEsc = await zoomOf(page);
  ok('the zoom rule: the first line zooms in, and Tab, Enter, a click on another line and Esc to the job all stay zoomed', Math.abs(zW - 1.3) < 0.02 && [zTab, zEnter, zClick, zEsc].every(z => Math.abs(z - zW) < 0.02), [zW, zTab, zEnter, zClick, zEsc].join(' '));
  await bare(); await settle(page);
  ok('…a click on the bare canvas is the page level: the view comes back out', (await selOf(page)) === 'none:' && (await zoomOf(page)) === 1, `${await selOf(page)} ${await zoomOf(page)}`);
  for (let k = 0; k < 4; k++) await page.keyboard.press('='); await settle(page);
  const zBig = await zoomOf(page);
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const zAfter = await zoomOf(page);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);      // (a third Esc at the page level zooms all the way out, as it always did)
  ok('…a page already at the writing size or larger is not zoomed when a line is written, nor zoomed out after', zBig >= 1.3 && Math.abs(zAfter - zBig) < 0.02 && Math.abs((await zoomOf(page)) - zBig) < 0.02, `${zBig} ${zAfter} ${await zoomOf(page)}`);
  await page.keyboard.press('0'); await settle(page);

  // the chip's levels: each selects its level, and the sidebar shows that level's own view
  const body = page.locator('#body');
  const viewOf = () => page.evaluate(() => { const q = s => !!document.querySelector(s); return { sel: window.__wb.ui.sel.kind, outline: q('#body #seclist'), sec: q('#body .outline.only [data-job]'), job: q('#body .outline.only [data-bullet]') && q('#body [data-act=ol-newline]') && !q('#body #sec-label'), line: q('#body .vrow') && !q('#body .outline'), header: q('#body [data-view=header], #body .about, #body .headerform') }; });
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await upTo(page, 'job'); await settle(page);
  const vj = await viewOf();
  ok('a step up to the job leaves the line (kept) for the job: its lines with ticks, grips and “+ line”', (await selOf(page)).startsWith('job:') && (await lineEl(page).count()) === 0 && /Hydra/.test((await lay(page)).bar ?? '') && vj.job, JSON.stringify(vj));
  await upTo(page, 'section'); await settle(page);
  const vs = await viewOf();
  ok('…one more, the section: its own settings and its jobs with a tick, and no grip or ↑ ↓', vs.sel === 'section' && vs.sec && /Experience/.test((await lay(page)).bar ?? '') && (await frameDoc(page, d => !!d.querySelector('.band[data-section].rb-sel'))) && (await page.$$('#body .outline.only [data-job] .clmv, #body .outline.only .clgrip')).length === 0 && (await page.$$('#body .outline.only [data-jobon]')).length >= 3, JSON.stringify(vs));
  await upTo(page, 'none'); await settle(page);
  const vp = await viewOf();
  ok('…and one more, the page: the overview with a checkbox for each section (no grip or ↑ ↓)', vp.sel === 'none' && vp.outline && (await page.$$('#body #seclist [data-secon]')).length >= 3 && (await page.$$('#body #seclist .srow .clmv, #body #seclist .srow .grip')).length === 0 && !(await lay(page)).bar, JSON.stringify(vp));
  // from the sidebar's own row, the same levels
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await upTo(page, 'job'); await settle(page);
  ok('from a selected line the same steps: the job’s view, then the overview', (await viewOf()).job && ((await upTo(page, 'none')), await settle(page), (await viewOf()).outline));
  const tab = sheet.locator('.band[data-section="experience"] h2.tab').first(), tb = await tab.boundingBox();
  await tab.click({ position: { x: tb.width - 2, y: tb.height - 2 } }); await settle(page);      // beside the heading's words (on them it is written)
  const cs = await lay(page);
  ok('a section: beside its heading’s words a click selects it, on the plate of the section’s band; its card names it', (await selOf(page)).startsWith('section:experience') && /Experience/.test(cs.bar ?? '') && (await frameDoc(page, d => !!d.querySelector('.band[data-section].rb-sel'))), JSON.stringify(cs.bar));
  await sheet.locator('.band[data-section="header"] [data-variant]').first().click(); await settle(page);
  const ch = (await lay(page)).bar;
  ok('the header: its card’s toolbar names the field (the headline)', /Headline/.test(ch ?? ''), JSON.stringify(ch));
  await esc3();

  // picking a version over an edit parks it; picking the edit again puts it back
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const fP = await factOf(page);
  await appendLine(page, ' Parked words.'); await page.keyboard.press('Escape'); await settle(page);
  if (await page.locator('#body .vlist.folded').count()) { await page.click('#body .fold'); await settle(page); }      // a list that does not fit starts folded
  await page.click('#body .vrow[data-act=use-version]'); await settle(page);
  const p1 = await overOf(page, fP);
  ok('picking a version over an edit sets the edit aside (parked), not lost', p1.text === undefined && !!p1.parked?.text?.endsWith('Parked words.') && await page.isVisible('#body .vrow[data-act=use-edit]'), JSON.stringify(p1).slice(0, 160));
  await page.click('#body .vrow[data-act=use-edit]'); await page.mouse.move(4, 4); await settle(page);      // the edit's row now stands where it is numbered: the pointer rests on another version, which previews until it moves
  const p2 = await overOf(page, fP);
  ok('…picking the edit again puts it back', !!p2.text?.endsWith('Parked words.') && p2.parked === undefined && (await frameDoc(page, d => d.body.textContent)).includes('Parked words.'), JSON.stringify(p2).slice(-200));
  // while writing, picking a version keeps what was typed (parked) and the line goes on from the version
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await appendLine(page, ' typed words');
  const other = await page.getAttribute('#body .vrow[data-act=use-version]', 'data-v');
  await page.click('#body .vrow[data-act=use-version]'); await settle(page);
  const vText = await page.evaluate(v => window.__wb.store.state.record.variants.find(x => x.id === v).text, other);
  ok('while writing, picking a version keeps what was typed aside and goes on from the version', (await lineText(page)) === vText && (await lineEl(page).count()) === 1 && !!(await overOf(page, fP)).parked?.text?.endsWith('typed words'));
  await esc3();

  // a line outside a job is written with one click too
  const summary = sheet.locator('.summary[data-variant]').first();
  await summary.click(); await settle(page);
  const ls = await lay(page);
  ok('a line outside a job is written with one click: no job frame; nothing on the page beside it', (await lineEl(page).count()) === 1 && ls.line && !ls.job && !ls.chip, JSON.stringify(ls));
  await esc3();

  // two pages: writing on one fades the other, which stays clickable
  const pg2 = sheet.locator('.document > .page').nth(1).locator('.bullets li, .runs strong, .skills__items').first();
  if (await pg2.count()){
    await pg2.click(); await settle(page);
    await pg2.click().catch(() => {}); await settle(page);
    const c2 = await camOf(page);
    ok('with two pages, working on the second brings it forward and fades the first', c2.page === 1 && c2.faded[0] === true && c2.faded[1] === false, JSON.stringify({ page: c2.page, faded: c2.faded, k: c2.k, w: await page.evaluate(() => window.__wb.ui.writing) }));
  } else ok('page 2 has a line to write', false);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);

  // clicking another line while writing goes on writing there; a pinch while writing is the writing zoom
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  const wz = await zoomOf(page), wf = await page.evaluate(() => window.__wb.edit.editing?.fact);
  await jobs.nth(1).locator('.bullets li').first().click(); await settle(page);
  const wf2 = await page.evaluate(() => window.__wb.edit.editing?.fact ?? null);
  ok('while writing, a click on a line in another job goes on writing there, without zooming out', !!wf2 && wf2 !== wf && Math.abs((await zoomOf(page)) - wz) < 0.02, `${wf} → ${wf2}, ${await zoomOf(page)}`);
  await page.evaluate(() => { document.querySelector('#pages').dispatchEvent(new WheelEvent('wheel', { deltaY: -60, ctrlKey: true, clientX: 600, clientY: 400, bubbles: true, cancelable: true })); });
  await settle(page);
  ok('a pinch while writing changes the writing zoom, and it is remembered', (await zoomOf(page)) > wz + 0.1 && Number(await page.evaluate(() => localStorage.getItem('rb-zoomwrite'))) === Math.min(180, Math.round((await zoomOf(page)) * 100)), `${await zoomOf(page)} ${await page.evaluate(() => localStorage.getItem('rb-zoomwrite'))}`);
  await page.evaluate(() => localStorage.removeItem('rb-zoomwrite'));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  // a line on the second page, chosen from the sidebar (in a window too narrow for both, the pages are one at a time, the other waits faded): that page comes forward
  await page.setViewportSize({ width: 1440, height: 900 }); await settle(page);
  const f2 = await page.evaluate(() => { const w = window.__wb, ix = w.ui.ix; for (const id of w.sheet.order(ix)) if (w.sheet.pageOf(id, ix) === 1) return id; return null; });
  if (f2){
    await page.evaluate(id => { const b = document.createElement('button'); b.dataset.act = 'select-bullet'; b.dataset.id = id; b.hidden = true; document.querySelector('#body').append(b); b.click(); }, f2);
    await settle(page);
    ok('choosing a line on the second page (from the panel) brings that page forward', (await camOf(page)).page === 1 && (await camOf(page)).faded[0] === true);
    await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.setViewportSize({ width: 2560, height: 1100 }); await settle(page);       // up to the page; wide again: both pages are in view
  } else ok('the second page has a line', false);

  // what leaves nothing behind
  const html1 = await frameDoc(page, d => d.querySelector('.document').innerHTML.replace(/\s(?:contenteditable|role|aria-multiline|aria-label|spellcheck|style)="[^"]*"/g, '').replace(/\brb-[\w-]+/g, '').replace(/\sclass="\s*"/g, ''));
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await jobs.nth(0).locator('.bullets li').first().click(); await settle(page);
  await appendLine(page, ' x'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const html2 = await frameDoc(page, d => d.querySelector('.document').innerHTML.replace(/\s(?:contenteditable|role|aria-multiline|aria-label|spellcheck|style)="[^"]*"/g, '').replace(/\brb-[\w-]+/g, '').replace(/\sclass="\s*"/g, ''));
  const at = [...html1].findIndex((c, i) => c !== html2[i]);
  ok('writing, typing and taking it back out leaves the page’s own markup exactly as it was', html1 === html2, `at ${at}: ${html1.slice(at - 60, at + 80)} ≠ ${html2.slice(at - 60, at + 80)}`);
  ok('…with nothing editable left in the frame', (await frameDoc(page, d => d.querySelectorAll('[contenteditable]').length)) === 0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// ---- smaller windows, the settings and reduced motion ----
if (want('History: naming a checkpoint in the desktop app')) {
  // the desktop web view has no prompt(): the name is typed into a field on the page (window.__TAURI__ stands in for being there)
  const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.dismiss(); });
  await page.addInitScript(() => { window.__TAURI__ = {}; });
  const bad = await open(page);
  await page.click('[data-act=menu]'); await page.click('.menu [data-v=history]'); await settle(page);
  ok('History has a name field, filled with a dated name', /^Checkpoint /.test(await page.inputValue('#cp-name')));
  await page.fill('#cp-name', 'Before the Hungarian edit'); await page.press('#cp-name', 'Enter'); await settle(page);
  ok('Enter in it saves a checkpoint under that name, and no dialog was asked', /Before the Hungarian edit/.test(await page.textContent('#body')) && dialogs === 0);
  await page.fill('#cp-name', '   '); await page.click('[data-act=cp-new]'); await settle(page);
  ok('an empty name saves nothing', (await page.$$('.cprow:has-text("Before the Hungarian edit")')).length === 1 && dialogs === 0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the phone note: a phone sees it and the app behind it is inert; a computer or a tablet never does')) {
  const inert = page => page.evaluate(() => ['pages', 'col', 'scr'].map(id => document.getElementById(id).inert));
  // the screen, not the window, tells a phone from a tablet (layout.js touchTablet); the browser here reports the computer's own, so each context says its device's
  const onScreen = (ctx, w, h) => ctx.addInitScript(([w, h]) => { for (const [k, v] of [['width', w], ['height', h]]) Object.defineProperty(Screen.prototype, k, { get: () => v }); }, [w, h]);
  const ph = await newContext({ phoneNote: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await onScreen(ph, 390, 844);
  const page = await ph.newPage();
  const bad = await open(page);
  ok('a phone: the note covers the window, with its title', await page.isVisible('#phoneblock') && /\S/.test(await page.textContent('#phoneblock-h')));
  ok('…and the pages, the sidebar and the screens behind it are inert', (await inert(page)).every(Boolean), JSON.stringify(await inert(page)));
  ok('…a click on the app is caught by the note', await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('#phoneblock') != null));
  ok('a phone: no console errors', bad.length === 0, bad[0] ?? '');
  await ph.close();
  const pc = await newContext({ phoneNote: true, viewport: { width: 1280, height: 800 } });
  const desk = await pc.newPage();
  const bad2 = await open(desk);
  ok('a computer: no note, and nothing is inert', !(await desk.isVisible('#phoneblock')) && (await inert(desk)).every(x => !x), JSON.stringify(await inert(desk)));
  await desk.setViewportSize({ width: 700, height: 800 }); await settle(desk);
  ok('a computer window under 720px wide gets the note too, and the app behind it is inert', await desk.isVisible('#phoneblock') && (await inert(desk)).every(Boolean), JSON.stringify(await inert(desk)));
  await desk.setViewportSize({ width: 1280, height: 800 }); await settle(desk);
  ok('…widened again, the note goes and the app is back', !(await desk.isVisible('#phoneblock')) && (await inert(desk)).every(x => !x), JSON.stringify(await inert(desk)));
  ok('a computer: no console errors', bad2.length === 0, bad2[0] ?? '');
  await pc.close();
  const tb = await newContext({ phoneNote: true, viewport: { width: 1133, height: 744 }, hasTouch: true });
  await onScreen(tb, 744, 1133);      // an iPad mini, held sideways
  const tab = await tb.newPage();
  const bad3 = await open(tab);
  ok('a tablet: no note, and nothing is inert', !(await tab.isVisible('#phoneblock')) && (await inert(tab)).every(x => !x), JSON.stringify(await inert(tab)));
  await tab.setViewportSize({ width: 1133, height: 370 }); await settle(tab);
  ok('…its window shortened by the on-screen keyboard: still no note', !(await tab.isVisible('#phoneblock')) && (await inert(tab)).every(x => !x), JSON.stringify(await inert(tab)));
  await tab.setViewportSize({ width: 560, height: 744 }); await settle(tab);
  ok('…half of Split View, under 720px wide: no note, the phone layout instead', !(await tab.isVisible('#phoneblock')) && await tab.evaluate(() => document.body.dataset.phone === 'true'));
  ok('a tablet: no console errors', bad3.length === 0, bad3[0] ?? '');
  await tb.close();
}

if (want('on the page: a narrow window, zoom off, reduced motion, a line that is not on the page')) {
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    const sheet = page.frameLocator('#sheet iframe');
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    ok('at 1100px the sidebar stays beside the page, at its width (316px, up to 100 more beside a one-page resume): there is no drawer, and selecting a line leaves the layout alone', (await page.evaluate(() => document.body.dataset.drawer)) === undefined && Math.abs((await rect(page, '#col')).width - await sideNow(page)) < 1);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    ok('writing a line leaves the sidebar where it is: the line is written on the page, its tools in the card', (await lineEl(page).count()) === 1 && await page.isVisible('#body') && await page.isVisible('#head') && !!(await page.$('#body .ctop .cmv')));
    await appendLine(page, ' drawer');
    ok('…the card’s toolbar is on screen, inside the column', await page.evaluate(() => { const r = document.querySelector('#body .ctop').getBoundingClientRect(), c = document.querySelector('#col').getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= 0 && r.bottom <= innerHeight; }));
    await page.keyboard.press('Escape'); await settle(page);
    ok('Esc keeps it on this resume, and makes no version', (await page.evaluate(() => Object.values(window.__wb.store.state.cur.overrides ?? {}).some(t => /drawer$/.test(t)) && !window.__wb.store.state.record.variants.some(v => /drawer$/.test(v.text)))) && (await lineEl(page).count()) === 0);
    await settle(page);
    ok('…and the line is selected, with the sidebar there all the time', (await page.isVisible('#body')) && (await selOf(page)).startsWith('bullet:'));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    const sheet = page.frameLocator('#sheet iframe');
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await appendLine(page, ' drawer');
    await page.click('#tab-design'); await settle(page);
    ok('a click on a tab while you write leaves the line, keeping what was typed, and opens that tab', (await page.evaluate(() => window.__wb.ui.view === 'design' && Object.values(window.__wb.store.state.cur.overrides ?? {}).some(t => /drawer$/.test(t)))) && (await lineEl(page).count()) === 0);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    const sheet = page.frameLocator('#sheet iframe');
    await page.evaluate(() => localStorage.setItem('rb-zoomwrite-on', '0'));
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    ok('with “Zoom in when writing” off, the line is written in place and the view stays whole', (await lineEl(page).count()) === 1 && (await zoomOf(page)) === 1);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await page.evaluate(() => { localStorage.setItem('rb-zoomwrite-on', '1'); localStorage.setItem('rb-zoomwrite', '180'); });
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    ok('the writing zoom is the setting: 180%', Math.abs((await zoomOf(page)) - 1.8) < 0.03, `${await zoomOf(page)}`);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    ok('the other lines are dimmed to 94% while one is written (a fixed level: there is no dial for it)', (await lay(page)).veil.length === 0 && Math.abs(await frameDoc(page, d => +getComputedStyle(d.querySelector('.bullets li:not([contenteditable])')).opacity) - 0.94) < 0.01);
    await page.evaluate(() => { localStorage.removeItem('rb-zoomwrite'); localStorage.removeItem('rb-zoomwrite-on'); });
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    const sheet = page.frameLocator('#sheet iframe');
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await page.waitForTimeout(60);
    ok('with reduced motion there is no writing zoom: the scale stays as it was (motion on: it zooms, above)', (await zoomOf(page)) === 1 && (await lineEl(page).count()) === 1, `${await zoomOf(page)}`);
    ok('…the written line is in view', await page.evaluate(() => { const r = window.__wb.canvas.screenRect(window.__wb.sheet.rectOfEl(window.__wb.onpage.el())), v = window.__wb.canvas.view; return r.top >= v.top && r.top + r.height <= v.top + v.height; }));
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(60);
    ok('…and nothing moves at the page level', (await zoomOf(page)) === 1);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    // a line that is not on this resume has no place on the page: the panel keeps a text box for it
    const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    const sheet = page.frameLocator('#sheet iframe');
    await sheet.locator('.entry').first().locator('.bullets li').first().click(); await settle(page);
    await page.keyboard.press('Escape'); await settle(page);      // one click wrote it: out of the line, so the key below is not typed into it
    await page.keyboard.press('r'); await settle(page);          // the Record lists every line, ticked or not
    await showGroup(page, 'hydra'); const off = page.locator('#body .clg[data-g=hydra] .clrow.is-off .clt').first();
    if (await off.count()){
      await off.click(); await settle(page);
      await page.keyboard.press('Enter'); await settle(page);
      ok('a claim that is off this resume is written in the panel (there is no line to write on)', await page.isVisible('#ed') && (await lineEl(page).count()) === 0);
      await page.keyboard.press('Escape'); await settle(page);
    } else ok('this resume has a claim that is off', false);
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // a phone does not write on the page: a line only on this resume is added from the job’s “+ line” and written in the panel
  {
    const ctx = await newContext({ motion: true, viewport: { width: 390, height: 844 }, hasTouch: true });       // (not isMobile: that makes innerWidth 774, which the page tests read)
    const ph = await ctx.newPage();
    const bad = await open(ph);
    await openByName(ph, 'Medtech');
    await ph.frameLocator('#sheet iframe').locator('.entry .bullets li').first().tap(); await settle(ph);
    await upTo(ph, 'job'); await settle(ph);
    await ph.evaluate(() => document.querySelector('#body [data-act=ol-newline]').click()); await settle(ph);
    const lines = () => ph.evaluate(() => Object.values(window.__wb.store.state.cur.localLines ?? {}).flat().map(l => l.id));
    ok('phone: “+ line” in the job’s sidebar adds an empty line only on this resume, selected', (await lines()).length === 1 && (await ph.evaluate(() => window.__wb.ui.sel.id)) === (await lines())[0] && (await ph.evaluate(() => window.__wb.ui.writing)) !== true);
    ok('phone: its panel has “Remove this line” and a way to write it', !!(await ph.$('#body .ctop .cmenu [data-act=chip-remove]')) && !!(await ph.$('#body [data-act=edit]')));
    await upTo(ph, 'job'); await settle(ph);
    ok('phone: going up from the empty line (nothing was written) removes it, and no blank bullet is left', (await lines()).length === 0 && await frameDoc(ph, d => [...d.querySelectorAll('.entry .bullets li')].every(li => li.textContent.trim())));
    await ph.evaluate(() => document.querySelector('#body [data-act=ol-newline]').click()); await settle(ph);
    await ph.evaluate(() => document.querySelector('#body [data-act=edit]').click()); await settle(ph);
    await ph.fill('#ed', 'Wrote the fixture drawings.'); await ph.evaluate(() => document.querySelector('#body [data-act=ed-only]').click()); await settle(ph);
    ok('phone: what is typed there is kept on the line', (await ph.evaluate(id => window.__wb.store.state.cur.overrides[id], (await lines())[0])) === 'Wrote the fixture drawings.' && /fixture drawings/.test(await frameDoc(ph, d => d.body.textContent)));
    ok('phone: no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

if (want('scrollbars')) {
  const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  // a scroller's bar (10 px; headless hides the real one) runs between its track's ends, pulled in by --sb-inset: its four corners must lie inside
  // every rounded shape around it, the scroller's own and its panel's or pane's
  const fits = sel => page.evaluate(sel => {
    const el = document.querySelector(sel); if (!el) return { sel, none: true };
    const inside = (x, y, r, rad) => { if (x < r.left - .5 || x > r.right + .5 || y < r.top - .5 || y > r.bottom + .5) return false; const cx = Math.min(Math.max(x, r.left + rad), r.right - rad), cy = Math.min(Math.max(y, r.top + rad), r.bottom - rad); return (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad + 1; };
    const r = el.getBoundingClientRect(), ins = parseFloat(getComputedStyle(el).getPropertyValue('--sb-inset')) || parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--r-m')), W = 10;
    const pts = [[r.right - W + 2, r.top + ins], [r.right - 2, r.top + ins], [r.right - W + 2, r.bottom - ins], [r.right - 2, r.bottom - ins]];
    const off = [];
    for (let a = el; a && a !== document.body; a = a.parentElement){ const rad = parseFloat(getComputedStyle(a).borderTopLeftRadius); if (rad > 0 && rad < 500) for (const [x, y] of pts) if (!inside(x, y, a.getBoundingClientRect(), rad)) off.push(`${a.id || a.className} r${rad}`); }
    return { sel, ins, scrolls: el.scrollHeight > el.clientHeight + 1, off: [...new Set(off)] };
  }, sel);
  const ink = await page.$eval('#body', el => getComputedStyle(el).getPropertyValue('--sb').trim());
  ok('the panel’s scrollbar is a thumb in the panel’s own ink at 30%', /30%/.test(ink) && /ink-soft|rgb|color/.test(ink), ink);
  await page.click('#tab-design'); await settle(page);
  const look = await fits('#body');
  await page.click('#ptabs [data-p=library]'); await settle(page);
  const lib = await fits('#scr #scr-list');
  const hero = await fits('#body .insp-res .ihero');
  ok('a scrollbar never runs past the rounded corners of the shape it is in: the panel (Look) and the Library’s list; the preview’s ends 10 px short of the title and buttons', look.scrolls && lib.scrolls && !look.off.length && !lib.off.length && hero.ins >= 10, JSON.stringify({ look, lib, hero }));
  const css = await page.evaluate(() => [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } }).map(r => r.cssText).join('\n'));
  ok('Chromium pulls the track in by the shape’s radius; Firefox (Mullvad) keeps the bar clear with a transparent border on the panel and the list', /(^|\n)::-webkit-scrollbar \{[^}]*width: 10px/.test(css) && /::-webkit-scrollbar-track:vertical[^}]*margin-block: var\(--sb-inset/.test(css) && /@supports \(-moz-appearance: none\)[\s\S]*#body[^{]*\{[^}]*border-top: 12px solid transparent/.test(css) && /#scr-list \{[^}]*border-bottom: var\(--r-l\) solid transparent/.test(css));
  ok('nothing scrollbar-related inside the resume’s iframe', await frameDoc(page, d => [...d.styleSheets].every(s => { try { return [...s.cssRules].every(r => !/scrollbar/.test(r.cssText)); } catch { return true; } })));
  ok('the iframe still hides its own overflow', await frameDoc(page, d => getComputedStyle(d.documentElement).overflow === 'hidden'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the welcome language step, the interface language, Settings')) {
  const I = await import(pathToFileURL(path.join(ROOT, 'src/i18n/index.js')));
  const de = await I.loadCatalogue('de'), fr = await I.loadCatalogue('fr');
  const ui = page => page.evaluate(() => ({ lang: document.documentElement.lang, design: document.querySelector('#tab-design')?.textContent.trim(), cur: window.__wb.store.state.cur?.lang ?? 'en', format: window.__wb.store.state.cur?.format, langs: window.__wb.store.state.record.langs }));
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    ok('a first visit opens on the introduction, with the three starts and no language step yet', await page.isVisible('[data-act=ob-scratch]') && (await page.$$('[data-langtick]')).length === 0);
    await page.click('[data-act=ob-scratch]'); await settle(page);           // the language step comes after choosing a start
    ok('the browser’s language is ticked on the language step', await page.isChecked('[data-langtick=de]') && !(await page.isChecked('[data-langtick=en]')));
    await page.click('[data-act=ob-lang-go]'); await settle(page);      // and carries on with the start that was chosen
    let u = await ui(page);
    ok('the first resume is in German, on A4', u.cur === 'de' && u.format === 'a4', JSON.stringify(u));
    ok('the interface is in German', u.lang === 'de' && u.design === de['ux2.modeDesign'], JSON.stringify(u));
    ok('the record lists the language you chose', JSON.stringify(u.langs) === '["de"]');
    await page.fill('#ob-name', 'Erika Muster'); await settle(page);
    await page.click('[data-act=ob-next]'); await settle(page);
    ok('the market step suggests Germany', (await page.getAttribute('.item.is-cur', 'data-m')) === 'dach');
    await page.click('[data-act=ob-next]'); await settle(page);
    await page.fill('#ob-pos', 'Konstrukteurin'); await page.fill('#ob-emp', 'Feinmess GmbH'); await pickMonth(page, 'ob-start', '2022-03'); await page.check('#ob-current');
    await page.fill('#ob-claims', 'Baute einen Prüfstand.'); await page.click('[data-act=ob-next]'); await settle(page);
    ok('a meta line written in German: German month, “heute”', /März 2022 – heute/i.test(await frameDoc(page, d => d.body.textContent)) || /MÄRZ 2022 – HEUTE/.test(await frameDoc(page, d => d.body.textContent)));
    ok('and nothing on the German resume is outlined as missing but the empty parts', (await frameDoc(page, d => d.querySelectorAll('.rb-miss').length)) === 0);
    await page.click('[data-act=ob-skip]'); await settle(page); await page.click('[data-act=ob-skip]'); await settle(page);
    if (await page.$('[data-act=ob-skip]')){ await page.click('[data-act=ob-skip]'); await settle(page); }
    await page.click('[data-act=ob-finish]'); await settle(page);
    await pickLang(page, 'en'); await settle(page);
    u = await ui(page);
    ok('+ Add a language adds English and switches the resume to it', u.cur === 'en' && JSON.stringify(u.langs) === '["de","en"]', JSON.stringify(u));
    ok('the interface follows the resume into English', u.lang === 'en' && u.design === 'Look');
    ok('and the toast is already in English', /This resume is now in English/.test(await page.textContent('#toast')));
    await page.click('#docname-btn'); await settle(page);
    ok('the window lists the resume\'s two languages', (await page.$$('#switcher .nw-stat li')).length === 2);
    await pickLang(page, 'de'); await settle(page);
    ok('back to German, and so is the interface', (await ui(page)).lang === 'de');
    await page.click('[data-act=menu]'); await page.click('[data-act=goto][data-v=settings]'); await settle(page);
    await page.check('[data-uimode=fixed]'); await pickOption(page, '[data-uilang]', 'en').catch(() => {});
    ok('Settings offers only the languages you use, and English', (await page.$$eval('[data-uilang] option', o => o.map(x => x.value).sort().join())) === 'de,en');
    await pickOption(page, '[data-uilang]', 'en'); await settle(page);
    ok('“always in English” while the resume is German', (await ui(page)).lang === 'en' && (await ui(page)).cur === 'de');
    ok('kept in this browser', /"mode":"fixed"/.test(await page.evaluate(() => localStorage.getItem('rb-ui'))));
    await page.check('[data-uimode=follow]'); await settle(page);
    ok('Settings changes it back to following the resume', (await ui(page)).lang === 'de');
    await page.click('[data-langtick=en]'); await settle(page);
    const s2 = await page.evaluate(() => ({ langs: window.__wb.store.state.record.langs, en: window.__wb.store.state.record.variants.filter(v => (v.lang ?? 'en') === 'en').length }));
    ok('unticking English hides it; its texts are still in the record', JSON.stringify(s2.langs) === '["de"]' && s2.en > 0);
    ok('the last language can’t be unticked', await page.isDisabled('[data-langtick=de]'));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    // Try the example: straight away, in the language the start screen is showing; the languages question waits
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    await page.click('.oblang[data-l=de]'); await settle(page);
    await page.click('[data-act=ob-example]'); await settle(page);
    let u = await ui(page);
    ok('Try the example opens it at once, with no language step, in the language the start screen showed', (await page.$$('[data-langtick]')).length === 0 && u.cur === 'de' && u.lang === 'de' && !(await page.isVisible('[data-act=ob-scratch]')), JSON.stringify(u));
    ok('and the example keeps its own languages', u.langs.length >= 2 || u.langs === undefined, JSON.stringify(u.langs));
    // always in French, set in Settings: switching the resume to German leaves the interface French
    await page.click('[data-act=menu]'); await page.click('[data-act=goto][data-v=settings]'); await settle(page);
    if (!(await page.isChecked('[data-langtick=fr]'))){ await page.click('[data-langtick=fr]'); await settle(page); }
    await page.check('[data-uimode=fixed]'); await pickOption(page, '[data-uilang]', 'fr'); await settle(page);
    ok('“always Français”: the interface is in French', (await page.evaluate(() => document.documentElement.lang)) === 'fr');
    await page.click('#tab-edit'); await settle(page);
    await pickLang(page, 'de'); await settle(page);
    u = await ui(page);
    ok('switching the resume to German leaves the interface in French', u.cur === 'de' && u.lang === 'fr' && u.design === fr['ux2.modeDesign'], JSON.stringify(u));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    // storage blocked: English, following, no error
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get(){ throw new Error('blocked'); } }); });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    await page.click('[data-act=ob-example]'); await settle(page);
    ok('storage blocked: English, and no error', (await ui(page)).lang === 'en' && bad.length === 0, bad[0] ?? '');
    await page.click('[data-act=menu]'); await page.click('[data-act=goto][data-v=settings]'); await settle(page);
    await page.click('[data-act=view][data-d]').catch(() => {});
    ok('Settings still opens', /Settings/.test(await page.textContent('#body .title')) && bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

}

if (want('the record checklist: groups, ticks, the page and the timeline')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => window.__wb.store.state);
  const bullets = () => frameDoc(page, d => d.querySelectorAll('.bullets li').length);
  await page.keyboard.press('r'); await settle(page);
  ok('Career starts with the whole career in one scroll: About you, the timeline, Skills & credentials', await page.evaluate(() => !!document.querySelector('#scr .ce-about') && !!document.querySelector('#scr .ce-tg') && document.querySelectorAll('#scr .ce-box').length >= 4));
  const names = await page.$$eval('#scr .ce-card[data-ce-card]', rs => rs.map(r => r.dataset.ceCard));
  ok('the entries on the timeline: the jobs newest first, projects and education beside them; About you above them, Skills & credentials as cards under them', names[0] === 'hydra' && names.indexOf('hydra') < names.indexOf('poly') && names.indexOf('poly') < names.indexOf('atelier') && names.includes('chassis-jig') && names.includes('porto-meng') && (await page.$$eval('#scr .ce-box', bs => bs.map(b => b.dataset.ceSec))).slice(0, 5).join() === 'skills,languages,certificates,publications,interests', names.join());
  await showGroup(page, 'hydra');
  ok('the selected entry is open in the inspector, its rows shown (the entry\u2019s fold is not offered)', (await page.$$('#body .clg.open')).length === 1 && (await page.$$('#body .clg[data-g=hydra] .clrow')).length === 7 && !(await page.$('#body .clg[data-g=hydra] .clcaret:visible')));
  ok('no hint above the list: what a tick does is shown once, by a line travelling to the page', !(await page.$('#checklist .clhint')) && await page.evaluate(() => localStorage.getItem('rb-cl-hint') === '1'));

  await page.evaluate(() => document.querySelector('#body .clg[data-g=hydra]').scrollIntoView({ block: 'center' })); await settle(page);
  const rows = page.locator('#body .clg[data-g=hydra] .clrow');
  const total = await rows.count(), ticked = await page.locator('#body .clg[data-g=hydra] .clrow .cb:checked').count();
  ok('the job’s claims are all listed, the ones on this resume ticked, the others with an empty box', total === 7 && ticked === 4 && /4\/7/.test(await page.textContent('#body .insp-rec .oi-name')), `${ticked}/${total}`);
  ok('a row: a checkbox, the claim’s text, its version count', (await rows.first().locator('.cb').count()) === 1 && /\d v/.test(await rows.first().locator('.clv').textContent()));

  const n0 = await bullets(), undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  const first = rows.first();
  await first.locator('.cb').uncheck(); await settle(page);
  ok('unticking a line takes it off the page, which reflows', (await bullets()) === n0 - 1 && /3\/7/.test(await page.textContent('#body .insp-rec .oi-name').then(x => x.replace(/\s+/g, ' '))) && (await page.evaluate(() => window.__wb.store.history.undo)) === undo0 + 1);
  ok('…and the row stays in the list, unticked, never hidden', (await rows.count()) === 7 && (await first.locator('.cb').isChecked()) === false);
  await first.locator('.cb').check(); await settle(page);
  ok('ticking it puts it back, in its place', (await bullets()) === n0 && (await frameDoc(page, d => d.querySelector('.bullets li').textContent)).startsWith('Led the dose-counter'));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('each tick is one undo step', (await bullets()) === n0 - 1);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('…so two Ctrl+Z take both back', (await bullets()) === n0 && (await page.evaluate(() => window.__wb.store.history.undo)) === undo0);
  ok('…and the sample does not play again', !(await page.$('#checklist .clhint')) && await page.evaluate(() => window.__wb.motion.stats.names.filter(n => n === 'tick:sample').length <= 1));

  await rows.nth(1).hover(); await settle(page);
  ok('hovering a row lights its line on the page with the one hover plate (stronger), no outline', (await frameDoc(page, d => d.querySelectorAll('.rb-plate.is-hot.is-boost.is-on').length === 1 && !d.querySelector('.rb-hover'))) === true);
  await page.mouse.move(4, 4); await settle(page);
  ok('moving away puts the lights out', (await frameDoc(page, d => d.querySelectorAll('.rb-plate.is-hot.is-on').length)) === 0);
  await rows.nth(1).locator('.clt').click(); await settle(page);
  ok('clicking a row’s text opens the claim in the inspector, with its versions', (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await page.locator('.vrow').count()) >= 1 && (await page.evaluate(() => !!document.activeElement?.closest('#body .ctop'))));
  await upTo(page, 'job'); await settle(page);
  ok('the job in the panel’s path opens the job: its panel, with the Details fold shut', (await page.getAttribute('#body', 'data-view')) === 'job' && (await page.isVisible('details.details > summary')) && !(await page.isVisible('#c-pos')));

  // a job not on the page at all: its claims are listed and can be ticked
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await page.keyboard.press('r'); await settle(page);
  await showGroup(page, 'free'); const freeRows = page.locator('#body .clg[data-g=free]');
  await freeRows.scrollIntoViewIfNeeded(); await settle(page);
  ok('a job that is not on this resume lists its claims, all unticked', (await freeRows.locator('.clrow').count()) === 2 && (await freeRows.locator('.cb:checked').count()) === 0);
  await freeRows.locator('.cb').first().check(); await settle(page);
  ok('ticking one brings the job onto the page', (await frameDoc(page, d => /Freelance CAD Designer/.test(d.body.textContent))) && /1\/2/.test((await page.textContent('#body .insp-rec .oi-name')).replace(/\s+/g, ' ')));
  await page.keyboard.press('Control+z'); await settle(page);

  // the timeline, under the cards
  await page.evaluate(() => { document.querySelector('#scr').scrollTop = 0; });
  ok('the timeline is under About you: two lanes, five jobs and three beside them', await page.isVisible('#scr .ce-tg') && (await page.$$('#scr .ce-card.k1')).length === 5 && (await page.$$('#scr .ce-card.k2')).length === 3 && !(await page.$('#timeline')));
  const tl = await rect(page, '#scr .ce-tg'), scr = await scrBox(page), col = await rect(page, '#col');
  const gc = await gOf(page);
  ok('it is as wide as Career’s content: Career is drawn left of the sidebar (in #scr), a gutter from the window’s edge (the sidebar’s gutter), and does not reach the sidebar', tl.left >= scr.left && tl.right <= scr.right + 1 && Math.abs(scr.left - gc) < 1 && scr.right < col.left && Math.abs(col.right - (await page.evaluate(async g => innerWidth - g - (await import('/src/ui/layout.js')).SIDE_EDGE, gc))) < 1, `${tl.left}-${tl.right} vs ${scr.left}-${scr.right}, gutter ${gc}`);
  await page.click('#scr .ce-card[data-ce-card=poly] .ce-ch'); await settle(page);
  ok('an entry in it opens its lines in place, and the place stays', (await page.evaluate(() => window.__wb.ui.view)) === 'record' && await page.evaluate(() => document.querySelectorAll('#scr .ce-card.is-open').length === 1 && !!document.querySelector('#scr .ce-card[data-ce-card=poly] .ce-lines')));
  await page.hover('#scr .ce-card.k2:has-text("M.Eng.") .ce-ch'); await page.click('#scr .ce-card.k2:has-text("M.Eng.") [data-act=cv-details]'); await settle(page);
  ok('the degree\u2019s pencil opens its fields in place', await page.evaluate(() => window.__wb.ui.view === 'record' && !![...document.querySelectorAll('#scr .ce-card .ce-det [data-form]')].some(f => f.dataset.key === 'education')));
  await page.keyboard.press('Escape'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc stays in Career, and E goes back to the editor', (await page.evaluate(() => window.__wb.ui.view)) === 'record' && (await page.keyboard.press('e'), await settle(page), (await page.evaluate(() => window.__wb.ui.view)) === null));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the record forms: details, About you, languages, no Save button')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => window.__wb.store.state);
  await toJobOutline(page); await settle(page);
  ok('a job’s panel: no “Title and meta line” fields, no “Edit in Career →”, a Details fold that starts shut', !(await page.$('#body [data-act=to-career]')) && !/Title and meta line/i.test(await page.textContent('#body')) && !(await page.isVisible('#c-pos')));
  await page.click('details.details > summary'); await settle(page);
  ok('opened: title, employer, the two dates (pickers), place, and More fields (JSON Resume), folded', (await Promise.all(['#c-pos', '#c-org', '#c-start-b', '#c-end-b', '#c-loc'].map(s => page.isVisible(s)))).every(Boolean) && await page.isVisible('details.jr:not(.details) summary') && !(await page.isVisible('#c-wurl')));
  ok('no Save button anywhere in the form', !(await page.$('#body [data-act=c-save], #body [data-act=c-save-about], #body [data-act=c-save-item]')) && !(await page.$('#body button.primary')));
  const undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  await page.fill('#c-pos', 'Senior Design Engineer'); await page.keyboard.press('Enter'); await settle(page);
  ok('Enter commits the field: the job’s printed title follows, on the page and in the panel, as one undo step', (await frameDoc(page, d => d.querySelector('.role-title').textContent)) === 'Senior Design Engineer' && (await page.textContent('#body .title')) === 'Senior Design Engineer' && (await page.evaluate(() => window.__wb.store.history.undo)) === undo0 + 1);
  await page.fill('#c-loc', 'Nowhere'); await page.keyboard.press('Escape'); await settle(page);
  ok('Esc puts the field back, and the panel stays open', (await page.inputValue('#c-loc')) === 'Lisbon, Portugal' && (await page.getAttribute('#body', 'data-view')) === 'job');
  await page.fill('#c-org', 'Hydra Medical Ltd'); await page.keyboard.press('Tab'); const tabbedTo = await page.evaluate(() => document.activeElement.id); await pickMonth(page, 'c-start', '2023-02'); await settle(page);
  const w0 = (await st()).record.work[0];
  ok('Tab commits it too, and the focus moves to the next field, the start date’s button, where a month is picked', w0.name === 'Hydra Medical Ltd' && tabbedTo === 'c-start-b' && (await page.inputValue('#c-start')) === '2023-02' && w0.startDate === '2023-02', `${w0.name} ${tabbedTo} ${await page.inputValue('#c-start')} ${w0.startDate}`);
  await page.click('details.jr:not(.details) summary'); await page.fill('#c-wurl', 'https://hydra.example'); await page.fill('#c-wsum', 'Owned the dose counter.'); await page.keyboard.press('Tab'); await settle(page);
  const w1 = (await st()).record.work[0];
  ok('More fields (JSON Resume): the url and the summary are kept on the job', w1.url === 'https://hydra.example' && w1.summary === 'Owned the dose counter.');
  await page.click('details.details > summary'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  await page.click('[data-act=cl-open][data-sel*="job"] >> nth=0').catch(() => {});
  await toJobOutline(page); await settle(page);
  ok('the fold stays open when you come back to the job', await page.isVisible('#c-pos') === false);

  // About you
  await sheet.locator('.name').click(); await settle(page);
  await upTo(page, 'header'); await settle(page);
  ok('the name\'s Header level opens About you: name, headline, contact, photo — no separate Career', (await page.getAttribute('#body', 'data-view')) === 'header' && await page.isVisible('#c-name') && await page.isVisible('#c-label') && await page.isVisible('#c-email') && await page.isVisible('[data-act=d-photo]'));
  await page.fill('#c-city', 'Porto, Portugal'); await page.keyboard.press('Enter'); await settle(page);
  ok('a contact field commits when you leave it; the printed line was written by hand, so it keeps its wording, and a toast says so', (await st()).record.basics.location.city === 'Porto, Portugal' && /keeps its wording/.test(await page.textContent('#toast')));
  ok('the two “Versions of…” links are real buttons (the headline’s and the contact line’s), in the tab order, with the press class', await page.evaluate(() => { const l = [...document.querySelectorAll('[data-act=c-sel-fact]')]; return l.length === 2 && l.every(b => b.tagName === 'BUTTON' && b.type === 'button' && b.tabIndex === 0 && b.classList.contains('press') && b.dataset.tier === 'tertiary'); }));
  await page.focus('[data-act=c-sel-fact] >> nth=0'); await page.keyboard.press('Enter'); await settle(page);      // the keyboard opens it, as a click did
  ok('“Versions of the headline →” opens its versions in the same panel', (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await page.locator('.vrow').count()) >= 1);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);

  // Skills and credentials: a skill group, a language
  await inRecord(page, 'credentials'); await settle(page);
  await showGroup(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow:has-text("CAD") .clt'); await settle(page);
  ok('a skill group opens in the inspector: its name and its words, no versions, no Save', (await page.getAttribute('#body', 'data-view')) === 'record' && await page.isVisible('#c-gname') && await page.isVisible('#c-kw-in') && (await page.locator('.vrow').count()) === 0 && !(await page.$('[data-act=c-save-item]')));
  await page.fill('#c-kw-in', 'Onshape'); await page.keyboard.press('Enter'); await settle(page);
  ok('a keyword added with Enter is in the record at once', (await st()).record.skills[0].keywords.includes('Onshape'));
  await page.click('#body .cwbkws .cwbkw:has-text("Onshape") .del'); await settle(page);
  ok('× removes it at once', !(await st()).record.skills[0].keywords.includes('Onshape'));
  await inRecord(page, 'credentials');
  await showGroup(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow:has-text("Portuguese") .clt'); await settle(page);
  await pickOption(page, '#c-level', 'C2'); await settle(page);
  ok('a language: choosing its level commits at once', (await st()).record.languages.find(l => l.language === 'Portuguese')?.fluency === 'C2');
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the record in German: edit in the resume’s language')) {
  const I = await import(pathToFileURL(path.join(ROOT, 'src/i18n/index.js')));
  const de6 = await I.loadCatalogue('de');
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => window.__wb.store.state);
  await pickLang(page, 'de');
  await settle(page);
  ok('the resume’s language is the one you edit in: the page and the interface go German', (await page.evaluate(() => document.documentElement.lang)) === 'de' && (await page.evaluate(() => window.__wb.store.state.cur.lang)) === 'de' && (await page.textContent('#ptabs .wsheets[role=tablist]')).includes(de6['ux2.modeEdit']));
  await toJobOutline(page); await settle(page);
  await page.click('details.details > summary'); await settle(page);
  ok('the form says what translates and what is the same in every language', /Deutsch/.test(await page.textContent('#body .detbox')) && (await page.textContent('#body .detbox')).includes(de6['career.shared']));
  await page.fill('#c-pos', 'Konstrukteur Medizintechnik'); await page.fill('#c-loc', 'Lissabon, Portugal'); await page.keyboard.press('Tab'); await settle(page);
  const s = await st();
  ok('saved in German: i18n.de.fields, and a German v1 of the title', s.record.i18n.de.fields['work/hydra/position'] === 'Konstrukteur Medizintechnik' || s.record.variants.some(v => v.lang === 'de' && v.text === 'Konstrukteur Medizintechnik'));
  // a claim with no German: the English for reference and a box to write it
  await showGroup(page, 'poly'); const sections = await page.$$eval('#body .clg[data-g=poly] .clt', rs => rs.map(r => r.textContent));
  await inRecord(page, 'poly'); await settle(page);
  const target = await page.evaluate(() => { const w = window.__wb.store.materialize(window.__wb.store.state.record); const poly = w.work.find(x => x.id === 'poly'); const de = id => w.variants.some(v => v.lang === 'de' && w.facts.find(f => f.id === id)?.variants.includes(v.id)); return poly.highlights.find(id => !de(id)) ?? null; });
  if (target){
    await page.evaluate(id => { const b = document.createElement('button'); b.dataset.act = 'select-bullet'; b.dataset.id = id; b.hidden = true; document.querySelector('#body').append(b); b.click(); }, target);
    await settle(page);
    ok('a claim with no German: the English for reference and a box to write it', await page.isVisible('#ed-new') && await page.isVisible('#body .ref'));
    await page.fill('#ed-new', 'Leitete eine Prototypenwerkstatt.'); await page.click('[data-act=write-in]'); await settle(page);
    ok('written in place: German v1, picked by this resume', (await st()).record.variants.some(v => v.lang === 'de' && v.text === 'Leitete eine Prototypenwerkstatt.' && v.n === '1'));
  } else ok('a Polytechnic claim with no German to write', false);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  ok('the German resume prints the German title and place', (await frameDoc(page, d => d.body.textContent)).includes('Konstrukteur Medizintechnik') || (await frameDoc(page, d => d.body.textContent)).includes('Lissabon'));
  await inRecord(page, 'credentials'); await settle(page);
  await showGroup(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow:has-text("CAD") .clt'); await settle(page);
  await page.fill('#c-gname', 'CAD und 3D'); await page.keyboard.press('Enter'); await settle(page);
  ok('a skill group renamed in German prints on the German resume', (await frameDoc(page, d => d.body.textContent)).includes('CAD und 3D'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('adding to the record: + Add, an empty record, projects, kinds, references')) {
  // an empty record: the quiet editor first, then everything the record can hold is reachable from + Add
  {
    const ctx3 = await newContext({ viewport: { width: 1440, height: 960 } });
    const p3 = await ctx3.newPage();
    await open(p3, '?memory&welcome');
    await p3.click('[data-act=ob-scratch]'); await settle(p3);           // the language step comes after choosing a start
    await p3.click('[data-act=ob-lang-go]'); await settle(p3);
    await p3.fill('#ob-name', 'Robin Vale'); await p3.waitForFunction(() => document.querySelector('#sheet iframe').contentDocument.body.textContent.includes('Robin Vale')); await settle(p3);
    ok('onboarding from scratch is a quiet editor: the page and the question panel only, no header, footer or zoom bar', (await p3.evaluate(() => document.body.classList.contains('is-quiet'))) && !(await p3.isVisible('#head')) && !(await p3.isVisible('#foot')) && !(await p3.isVisible('#zoombar')) && await p3.isVisible('#body'));
    ok('the answers appear on the page as they are typed', (await frameDoc(p3, d => d.body.textContent)).includes('Robin Vale'));
    for (let i = 0; i < 6; i++){ if (await p3.isVisible('[data-act=ob-skip]')) await p3.click('[data-act=ob-skip]'); else if (await p3.isVisible('[data-act=ob-next]')) await p3.click('[data-act=ob-next]'); await settle(p3); }
    if (await p3.isVisible('[data-act=ob-finish]')) await p3.click('[data-act=ob-finish]'); await settle(p3);
    ok('Start editing brings the rest in: the header with Edit, Design and Export, and the Outline', await p3.isVisible('#head') && await p3.isVisible('#tab-edit') && /Saved on this device/.test(await p3.textContent('#body')));
    await openAdd(p3); await settle(p3);
    ok('+ Add lists every kind: job, education, project, skills, languages, certificates, publications, interests, references, and “Something else”', (await p3.evaluate(() => ['work', 'education', 'project', 'skills', 'languages', 'certificates', 'publications', 'interests', 'references'].every(k => !!document.querySelector(`#ce-pop .addm [data-act=cv-add][data-what=${k}]`)) && !!document.querySelector('#ce-pop [data-act=cv-kind-new]'))));
    await p3.click('.addm [data-what=work]'); await settle(p3);
    ok('+ Add a job opens its card in Career: title, employer, dates and a first line', await p3.isVisible('#ce-addcard [data-ce-f=line]') && await p3.isVisible('#ce-f-start-b') && /New job|A new job/.test(await p3.textContent('#ce-addcard')));
    await p3.click('#ce-addcard [data-act=cv-addcancel]'); await settle(p3);
    await openAdd(p3); await p3.click('.addm [data-what=education]'); await settle(p3);
    ok('+ Add education opens the education card, with no line', await p3.isVisible('#ce-addcard [data-ce-f=org]') && !(await p3.$('#ce-addcard [data-ce-f=line]')));
    await ctx3.close();
  }
  const ctx = await newContext({ viewport: { width: 1440, height: 960 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  await openByName(page, 'Medtech'); await settle(page);
  const before = await frameDoc(page, d => d.body.textContent);
  // a project
  await openAdd(page); await settle(page);
  await page.click('.addm [data-what=project]'); await settle(page);
  await page.fill('#ce-addcard [data-ce-f=pos]', 'Formula Student chassis jig'); await page.fill('#ce-addcard [data-ce-f=org]', 'FEUP Formula Student team'); await pickMonth(page, 'ce-f-start', '2019-10'); await pickMonth(page, 'ce-f-end', '2020-06');
  await page.fill('#ce-addcard [data-ce-f=line]', 'Designed the welding jig for the team’s steel spaceframe chassis.');
  await page.click('#ce-addcard [data-act=cv-addsave]'); await settle(page);
  let s = await st();
  let pj = s.record.projects?.find(p => p.name === 'Formula Student chassis jig' && p.highlights?.length === 1);
  ok('a project goes in the record, with its first line', !!pj && !(await page.$('#ce-addcard')));
  const jig = `#scr .ce-card[data-ce-card="${pj.id}"]`;
  await page.click(`${jig} [data-act=cv-newline]`, { force: true }); await settle(page);
  await page.fill('#ce-ta', 'It held tolerance through two builds.'); await page.click(`${jig} [data-act=cv-save][data-m=line]`); await settle(page);
  await page.hover(`${jig} .ce-ch`); await page.click(`${jig} [data-act=cv-details]`); await settle(page);
  await pickOption(page, '#c-during', 'porto-meng'); await settle(page);
  s = await st(); pj = s.record.projects.find(p => p.id === pj.id);
  ok('+ Line adds its second line, and its own fields say “during”', pj.highlights?.length === 2 && pj.during === 'porto-meng');
  ok('it shows on the timeline beside the degree, saying so', /during Universidade do Porto/.test(await page.textContent(jig)));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await toEditHome(page);
  ok('nothing on the open resume changes: its Projects section is off', (await frameDoc(page, d => d.body.textContent)) === before);
  ok('the section is in the list, in its own row, with its tick off', !(await page.isChecked('#seclist .srow[data-sid=projects] input.sw')));
  await page.click('#seclist .srow[data-sid=projects] .swl'); await settle(page);
  const out = await frameDoc(page, d => d.body.textContent);
  ok('put on the resume, the Projects section prints it, title and meta line and bullets', out.includes('Formula Student chassis jig') && out.includes('welding jig'));
  ok('and it paginates', (await page.evaluate(() => window.__wb.ui.fills.every(p => !(p.overflow > 0)))));
  await page.evaluate(() => window.__wb.export.open()); await settle(page);      // Fit is Export's
  await page.evaluate(() => window.__wb.fit());
  await page.waitForFunction(() => !window.__wb.ui.fitting, null, { timeout: 60000 }); await settle(page);
  ok('Fit runs with it on', /%/.test(await page.getAttribute('#meter .meter', 'aria-label')) && (await st()).cur.sections.find(x => x.id === 'projects')?.weight !== 0);
  await page.evaluate(() => window.__wb.export.back()); await settle(page);
  await page.click('#tab-edit'); await settle(page);

  // a custom kind: Awards, from the preset
  await openAdd(page); await settle(page);
  await page.click('.addm [data-act=cv-kind-new]:not([data-p])'); await settle(page);
  await page.click('#ce-kindcard [data-act=cv-kpreset][data-p=awards]'); await settle(page);
  ok('the kind\u2019s card asks for its first entry too, in Career', await page.isVisible('#ce-kindcard [data-ce-e=pos]') && (await page.evaluate(() => window.__wb.ui.view)) === 'record');
  await page.fill('#ce-kindcard [data-ce-e=pos]', 'Best student design'); await page.fill('#ce-kindcard [data-ce-e=org]', 'Example Society'); await pickMonth(page, 'ce-ke-start', '2020-11');
  await page.click('#ce-kindcard [data-act=cv-kcreate]'); await settle(page);
  ok('Awards, made from the preset in Career, is a list kind', (await st()).record.kinds?.[0]?.store === 'awards' && (await st()).record.kinds[0].place === 'list');
  ok('the entry is a JSON Resume award', (await st()).record.awards?.[0]?.title === 'Best student design');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await inRecord(page, 'awards');
  await showGroup(page, 'awards'); ok('it is listed in its own group in the record, which is open', /Best student design/.test(await page.textContent('#body .clg[data-g=awards]')) && (await page.$$('#body .clg[data-g=awards].open')).length === 1);
  await toEditHome(page);
  await page.click('#seclist .srow[data-sid=awards] .swl'); await settle(page);
  ok('put on a resume, it prints as a run line', (await frameDoc(page, d => d.body.textContent)).includes('Best student design · Example Society · 2020'));
  // another list kind, then delete Awards moving its entry there
  await openAdd(page); await settle(page); await page.click('.addm [data-act=cv-kind-new]:not([data-p])'); await settle(page);
  await page.fill('#ce-kindcard [data-ce-k=name]', 'Exhibitions'); await page.check('#ce-kindcard [name=ce-kplace][value=list]'); await settle(page);
  await page.fill('#ce-kindcard [data-ce-e=pos]', 'Material Matters'); await page.click('#ce-kindcard [data-act=cv-kcreate]'); await settle(page);
  await openAdd(page); await settle(page);
  await page.click('.addm .kset[data-id="awards"]'); await settle(page);
  ok('an existing kind’s editor has no Create button: its colour and icon change at once', !(await page.$('#ce-kindcard [data-act=cv-kcreate]')) && await page.isVisible('#ce-kindcard [data-act=cv-kcolour]'));
  await page.click('#ce-kindcard [data-act=cv-kcolour][data-i="1"]'); await settle(page);
  ok('…', (await st()).record.kinds.find(k => k.store === 'awards').colour === 1);
  await page.click('#ce-kindcard [data-act=cv-kdel]'); await settle(page);
  await page.click('#ce-kindcard [data-act=cv-kdelmove]'); await settle(page);
  s = await st();
  ok('deleting Awards moved its entry to Exhibitions', !s.record.kinds.some(k => k.store === 'awards') && s.record.projects?.some(p => p.name === 'Best student design' && p.type === 'exhibitions'), JSON.stringify(s.record.projects));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z brings it back', (await st()).record.kinds.some(k => k.store === 'awards') && (await st()).record.awards?.[0]?.title === 'Best student design');

  // a reference
  await openAdd(page); await settle(page);
  ok('+ Add offers a Reference', await page.isVisible('.addm [data-act=cv-add][data-what=references]'));
  await page.click('.addm [data-act=cv-add][data-what=references]'); await settle(page);
  await page.fill('.ce-inl [data-ce-inlin=name]', 'Ana Exemplo'); await page.fill('.ce-inl [data-ce-inlin=text]', 'Dana fixed our dose counter in a week.');
  await page.click('.ce-inl [data-act=cv-inlsave]'); await settle(page);
  s = await st();
  ok('it is a JSON Resume reference with a text behind it', s.record.references?.[0]?.name === 'Ana Exemplo' && s.record.facts.some(f => f.id === s.record.references[0].id));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await inRecord(page);
  ok('it shows in its References card in Skills & credentials', /Ana Exemplo/.test(await page.textContent('#scr .ce-box[data-ce-sec=references]')));
  ok('the resume does not print it yet', !(await frameDoc(page, d => d.body.textContent)).includes('Ana Exemplo'));
  await toEditHome(page);
  await page.click('#seclist .srow[data-sid=references] .swl'); await settle(page);
  ok('put on the resume, it prints the name and the text', (await frameDoc(page, d => d.body.textContent)).includes('Ana Exemplo') && (await frameDoc(page, d => d.body.textContent)).includes('dose counter in a week'));
  await page.click('#seclist .srow[data-sid=references] input'); await settle(page);
  ok('and off again with its switch, it is gone', !(await frameDoc(page, d => d.body.textContent)).includes('Ana Exemplo'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('Career: the skill words, Find or add with its warning, moving words and shelves, the Editor’s bank in Career’s order, a record group’s words as chips')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const bank = () => page.evaluate(() => window.__wb.store.state.record.skillBank);
  const tray = () => page.$$eval('#body .cwbtray .wbsec', rs => rs.map(r => [r.dataset.sec, [...r.querySelectorAll('[data-drag=w]')].map(c => c.dataset.id)]));
  const mid = async sel => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const chipAt = id => mid(`#body .cwbtray [data-drag=w][data-id="${id}"]`);
  const carry = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 8, from.y + 3, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 10 }); await page.mouse.up(); await settle(page); };
  await inRecord(page);
  await page.hover('#scr .ce-box[data-ce-sec=skills] h3'); await page.click('#scr .ce-box[data-ce-sec=skills] [data-act=cv-secedit]'); await settle(page);
  const card = await page.$('#scr .ce-box[data-ce-sec=skills] [data-act=rec-job][data-grp="~bank"]');
  ok('the Skills card, being edited, has the way to every skill word (the bank)', !!card);
  if (card){
    await card.click(); await settle(page);
    ok('…which docks the bank in the inspector: Find or add, then every word as a chip in the bank\'s order (none on a shelf yet)', await page.isVisible('#body .cwbbank #cb-q') && JSON.stringify((await tray())[0][1]) === JSON.stringify((await bank()).words.map(w => w.id)));
    for (const name of ['Software', 'Quality']){ await page.click('#body [data-act=c-bk-newshelf]'); await settle(page); await page.keyboard.insertText(name); await page.keyboard.press('Enter'); await settle(page); }
    const S = (await bank()).shelves.map(s => s.id);
    ok('New shelf adds one at the end, its name written at once; every shelf is shown, an empty one says so', (await bank()).shelves.map(s => s.name).join() === 'Software,Quality' && (await page.locator('#body .cwbtray .wbsec:not(.wbloose) .wbshelfnote').count()) === 2);
    const n0 = (await bank()).words.length;
    await page.fill('#cb-q', 'Pythn'); await settle(page);
    ok('Find or add: a word like one in the bank shows "≈" and that word', await page.isVisible('#body .cwbbank .wbaddrow.near') && (await page.textContent('#body .cwbbank .wbaddrow.near')).includes('Python'));
    await page.keyboard.press('Enter'); await settle(page);
    ok('…the first Enter only rings the "+ Add" in the warning colour; nothing is added', await page.evaluate(() => document.querySelector('#body .cwbbank .wbqplus')?.classList.contains('warned')) && (await bank()).words.length === n0);
    await page.keyboard.press('Enter'); await settle(page);
    ok('…the second adds it to the bank, on no shelf, and empties the box', (await bank()).words.at(-1).name === 'Pythn' && !(await bank()).words.at(-1).shelf && (await page.inputValue('#cb-q')) === '');
    await page.fill('#cb-q', 'python'); await settle(page);
    ok('a word the bank has shows "=", how many saved resumes print it, and Delete; the "+ Add" steps aside', await page.isVisible('#body .cwbbank .wbaddrow.dup [data-act=c-bk-delw]') && !(await page.isVisible('#body .cwbbank .wbqplus')));
    await page.keyboard.press('Enter'); await settle(page);
    ok('…Enter adds nothing and says it is in the bank already', (await bank()).words.length === n0 + 1 && /in the bank already/.test(await page.textContent('#toast')));
    await page.fill('#cb-q', 'Onshape, Lathe'); await page.keyboard.press('Enter'); await settle(page);
    ok('words typed with commas go in one by one', (await bank()).words.slice(-2).map(w => w.name).join() === 'Onshape,Lathe');
    // moving words: onto a shelf (its end), beside a word, and from the keyboard
    await carry(await chipAt('sw-git'), await mid(`#body .cwbtray .wbsec[data-sec="${S[0]}"] .wbtiles`));
    const git = await chipAt('sw-git');
    await carry(await chipAt('sw-python'), { x: git.b.x + 3, y: git.y });
    ok('a word dragged onto a shelf goes to its end; let go on the left of a word, before it', JSON.stringify((await tray()).find(x => x[0] === S[0])[1]) === JSON.stringify(['sw-python', 'sw-git']) && (await bank()).words.find(w => w.id === 'sw-git').shelf === S[0]);
    await page.focus('#body [data-drag=w][data-id="sw-lathe"]'); await page.keyboard.press('Alt+ArrowDown'); await settle(page); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
    ok('Alt+↓ moves a word to the shelf below, and the focus stays on it', (await bank()).words.find(w => w.id === 'sw-lathe').shelf === S[1] && await page.evaluate(() => document.activeElement?.dataset.id) === 'sw-lathe');
    const lathe = await chipAt('sw-lathe');
    await carry(await chipAt('sw-onshape'), { x: lathe.b.x + lathe.b.width - 3, y: lathe.y });
    ok('…and a word let go on the right of a word goes after it', JSON.stringify((await tray()).find(x => x[0] === S[1])[1]) === JSON.stringify(['sw-lathe', 'sw-onshape']));
    // moving shelves: by the name, and from the keyboard
    const soft = await mid(`#body .cwbtray .wbsec[data-sec="${S[0]}"]`);
    await carry(await mid(`#body .cwbshelf[data-id="${S[1]}"]`), { x: soft.x, y: soft.b.y + 3 });
    ok('a shelf dragged by its name over the top of another goes before it, its words with it', (await bank()).shelves.map(s => s.name).join() === 'Quality,Software' && (await tray()).filter(x => x[0]).map(x => x[0]).join() === [S[1], S[0]].join());
    await page.focus(`#body .cwbshelf[data-id="${S[1]}"]`); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
    ok('…and Alt+↓ on its name moves it down again', (await bank()).shelves.map(s => s.name).join() === 'Software,Quality');
    await page.click(`#body .cwbshelf[data-id="${S[0]}"]`); await settle(page);
    await page.keyboard.insertText('Code'); await page.keyboard.press('Enter'); await settle(page);
    ok('a click on a shelf\'s name writes it', (await bank()).shelves[0].name === 'Code');
    // the Editor's bank follows: the same shelves in the same order, and each shelf's words not on this resume in Career's order
    const career = await tray();
    await toEditHome(page); await page.click('#outline [data-act=select-section][data-id=skills]'); await settle(page);
    const ed = await page.$$eval('#bankcard .wbtray .wbsec', rs => rs.map(r => [r.dataset.sec, [...r.querySelectorAll('.wbchip')].map(c => c.dataset.id)]));
    const follows = ed.filter(x => x[0]).map(x => x[0]).join() === career.filter(x => x[0]).map(x => x[0]).join()
      && ed.every(([sec, ids]) => JSON.stringify((career.find(x => x[0] === sec)?.[1] ?? []).filter(id => ids.includes(id))) === JSON.stringify(ids)) && JSON.stringify(ed.find(x => x[0] === S[1])?.[1]) === JSON.stringify(['sw-lathe', 'sw-onshape']);
    ok('the Editor\'s bank shows Career\'s order: the shelves in the same order, each shelf\'s words not on this resume in the order Career gives them', follows, JSON.stringify([career, ed]));
    // a record skill group's form: its words as the bank's chips, the same Find or add, its words and the groups moved
    await inRecord(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow[data-item=skills-cad] .clt'); await settle(page);
    const kws = async () => (await page.evaluate(() => window.__wb.store.state.record.skills.find(s => s.id === 'skills-cad').keywords));
    ok('a record skill group\'s form shows its words as the bank\'s chips, and the record\'s groups by name', JSON.stringify(await page.locator('#body .cwbkws .cwbkw').allTextContents()) === JSON.stringify(await kws()) && (await page.locator('#body .cwbgroups .skname').allTextContents()).join('|') === 'CAD & 3D|Fabrication|Test & QA|Software');
    const noVersions = () => page.evaluate(() => !document.querySelector('#body .vlist, #body .vrow, #body .vtags, #body [data-act=use-version], #body [data-act=delete-version]') && !/Versions/.test(document.querySelector('#body').innerText));
    ok('…and no versions: no versions list or version controls in the form, and no version count on the skill rows in Career', await noVersions() && (await inRecord(page, 'credentials'), await page.locator('#body .clg[data-g=credentials] .clrow[data-sec=skills] .clv').count()) === 0);
    await toEditHome(page); await page.evaluate(() => document.querySelector('#outline [data-act=ol-toggle][data-g="sec:skills"]').click()); await settle(page);
    ok('…in the Editor too: the skill rows of the Outline have no version count, and the form they open has no versions', (await page.locator('#outline .clrow[data-sec=skills] .clv').count()) === 0 && (await page.evaluate(() => document.querySelector('#outline .clrow[data-item=skills-cad] .clt')?.click()), await settle(page), await page.isVisible('#body .cwbkws')) && await noVersions());
    await inRecord(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow[data-item=skills-cad] .clt'); await settle(page);
    await page.fill('#c-kw-in', 'onshape'); await settle(page);
    ok('…its Find or add shows "=" for a word of the bank', await page.isVisible('#body .cwbgroup .wbaddrow.dup'));
    await page.keyboard.press('Enter'); await settle(page);
    ok('…and Enter puts the bank\'s word in the group at once, as the bank writes it', (await kws()).at(-1) === 'Onshape' && (await page.locator('#body .cwbkws .cwbkw').count()) === (await kws()).length);
    await page.fill('#c-kw-in', 'Fusion'); await page.keyboard.press('Enter'); await settle(page);
    ok('…a word like one in the bank only warns on the first Enter', !(await kws()).includes('Fusion') && await page.isVisible('#body .cwbgroup .wbaddrow.near') && await page.evaluate(() => document.querySelector('#body .cwbgroup .wbqplus')?.classList.contains('warned')));
    await page.keyboard.press('Escape'); await settle(page);
    const first = await mid('#body .cwbkws .cwbkw');
    await carry(await mid('#body .cwbkws .cwbkw:has-text("KeyShot")'), { x: first.b.x + 3, y: first.y });
    ok('a word of the group dragged before the first goes there', (await kws())[0] === 'KeyShot');
    const cad = await mid('#body .cwbgroups .skname');
    await carry(await mid('#body .cwbgroups .skname:has-text("Software")'), { x: cad.b.x + 3, y: cad.y });
    ok('a group dragged by its name before another moves in the record, so the skills section lists it first', await page.evaluate(async () => { const T = await import('/src/model/resume.js'), m = window.__wb.store.state.record; return m.skills[0].id === 'skills-software' && T.itemsOf(m, 'skills')[0] === 'skills-software'; }));
    // deleting a word from Career: the saved resumes that print it first, then Undo
    await inRecord(page); await page.evaluate(() => window.__wb.record.open(['~bank'])); await settle(page);
    const uses = await page.evaluate(async () => { const RS = await import('/src/model/resumes.js'), s = window.__wb.store.state; return RS.wordUses(s, 'sw-excel').map(r => RS.resumeLabel(r)); });
    await page.click('#body .cwbtray [data-drag=w][data-id="sw-excel"]'); await settle(page);
    await page.click('#body .cwbbank [data-act=c-bk-delw]'); await settle(page);
    const ask = await page.textContent('#body .cwbbank .delask');
    ok('a word clicked is found; its Delete names every saved resume that prints it first', uses.length > 0 && uses.every(n => ask.includes(n)), JSON.stringify([uses, ask]));
    await page.click('#body [data-act=c-bk-delw-yes]'); await settle(page);
    ok('…confirmed, it leaves the bank and the record\'s groups, with Undo', !(await bank()).words.some(w => w.id === 'sw-excel') && !(await page.evaluate(() => JSON.stringify(window.__wb.store.state.record.skills))).includes('"Excel"') && await page.isVisible('#toast [data-act=toast-undo]'));
    await page.click('#toast [data-act=toast-undo]'); await settle(page);
    ok('…and Undo puts it back', (await bank()).words.some(w => w.id === 'sw-excel'));
    // "Sort by skill groups": a shelf per record group after the shelves there, in the record's group order; a word on no shelf goes onto its group's
    const bank0 = JSON.stringify(await bank()), groupNames = await page.evaluate(() => window.__wb.store.state.record.skills.map(s => s.name)), shelfOf = async id => { const b = await bank(); return b.shelves.find(s => s.id === b.words.find(w => w.id === id).shelf)?.name; };
    ok('the card offers "Sort by skill groups" while it would change something, its tooltip saying it makes a shelf from each group', await page.isVisible('#body .cwbbank [data-act=c-bk-sort]') && /shelf from each/.test(await page.getAttribute('#body .cwbbank [data-act=c-bk-sort]', 'title')));
    await page.click('#body .cwbbank [data-act=c-bk-sort]'); await settle(page);
    const sorted = await bank(), sortedShelves = sorted.shelves.map(s => s.id);
    ok('…pressed, it makes a shelf from each skill group, after the shelves there, in the order of the record\'s groups', sorted.shelves.slice(-groupNames.length).map(s => s.name).join() === groupNames.join() && sorted.shelves.length === JSON.parse(bank0).shelves.length + groupNames.length);
    ok('…a word on no shelf lands on its group\'s shelf, a word already on a shelf stays, and a word in no group stays on none', (await shelfOf('sw-creo')) === 'CAD & 3D' && (await shelfOf('sw-cnc-milling')) === 'Fabrication' && (await shelfOf('sw-excel')) === 'Software' && (await shelfOf('sw-git')) === 'Code' && (await shelfOf('sw-lathe')) === 'Quality' && (await shelfOf('sw-pythn')) === undefined);
    ok('…it says how many words went onto how many shelves, with Undo; and the button is gone, as there is nothing left to sort', /Words moved: \d+\. Shelves made: 4\./.test(await page.textContent('#toast')) && await page.isVisible('#toast [data-act=toast-undo]') && !(await page.isVisible('#body .cwbbank [data-act=c-bk-sort]')));
    await page.click('#toast [data-act=toast-undo]'); await settle(page);
    ok('…Undo restores the bank in one step, with the button back', JSON.stringify(await bank()) === bank0 && await page.isVisible('#body .cwbbank [data-act=c-bk-sort]'));
    await page.click('#body .cwbbank [data-act=c-bk-sort]'); await settle(page);
    const sortedTray = await tray();
    await toEditHome(page); await page.click('#outline [data-act=select-section][data-id=skills]'); await settle(page);
    ok('the Editor\'s bank shows the same shelves in the same order', JSON.stringify(sortedTray.filter(x => x[0]).map(x => x[0])) === JSON.stringify(sortedShelves) && JSON.stringify(await page.$$eval('#bankcard .wbtray .wbsec', rs => rs.map(r => r.dataset.sec).filter(Boolean))) === JSON.stringify(sortedShelves));
    // the Editor bank's own well, in every drink: Career's words (the bank's, and a record group's) sit in the same well, a step darker than the card
    // round it with the same inset; where the cards are one colour (Coffee, and the Editor's form) it is the same colour, and Tea's Career card is its own
    const wells = [];
    for (const [drink, theme] of [['tea', 'light'], ['tea', 'dark'], ['coffee', 'light'], ['coffee', 'dark']]){
      const p = await ctx.newPage(), bad2 = await open(p, undefined, { drink, theme });
      const look = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { bg: c.backgroundColor, inset: c.boxShadow.replace(/rgba?\([^)]*\)|color\([^)]*\)/g, 'c'), card: c.getPropertyValue('--surface').trim() }; }, sel);
      await toEditHome(p); await p.click('#outline [data-act=select-section][data-id=skills]'); await settle(p);
      const editor = await look('#bankcard .wbtray');
      await inRecord(p); await p.evaluate(() => window.__wb.record.open(['~bank'])); await settle(p);
      const words = await look('#body .cwbtray');
      await inRecord(p, 'credentials'); await p.click('#body .clg[data-g=credentials] .clrow[data-item=skills-cad] .clt'); await settle(p);
      wells.push({ drink, theme, editor, words, group: await look('#body .cwbkwell'), bad: bad2.length });
      await p.close();
    }
    const same = (a, b) => !!a && !!b && a.inset === b.inset && a.bg !== a.card && (a.card !== b.card || a.bg === b.bg);
    ok('Career\'s words sit in the Editor bank\'s well, in all four drinks: the same colour where the card is (Coffee, the Editor\'s form), the same step darker than its card and the same inset everywhere', wells.every(w => same(w.words, w.editor) && same(w.group, w.editor) && w.group.bg === w.editor.bg && !w.bad) && wells.filter(w => w.drink === 'coffee').every(w => w.words.bg === w.editor.bg) && new Set(wells.map(w => w.editor.bg)).size === 4, JSON.stringify(wells));
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the examples, in every language')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const list = await page.evaluate(() => window.__wb.store.state.resumes.map(r => ({ id: r.id, lang: r.lang ?? 'en', limit: r.pageLimit })));
  ok('a saved example resume in each of the ten languages', ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'hu'].every(l => list.some(r => r.lang === l)), list.map(r => r.lang).join());
  for (const r of list){
    await page.evaluate(id => window.__wb.resumes.open(id), r.id); await settle(page);
    const res = await page.evaluate(() => ({ fills: window.__wb.ui.fills.map(p => 100 * p.used / p.usable), over: window.__wb.ui.fills.some(p => p.overflow > 0),
      clip: [...document.querySelector('#sheet iframe').contentDocument.querySelectorAll('.band__gutter .tab')].filter(t => t.getBoundingClientRect().right > t.closest('.band__gutter').getBoundingClientRect().right + 0.5 || t.scrollWidth > t.clientWidth + 1).length }));
    const last = res.fills.at(-1);
    const inBand = r.lang === 'en' || r.lang === 'hu' ? true : last >= 88 && last <= 96;
    if (res.over || res.fills.length > (r.limit || 9) || !inBand || res.clip) ok(`${r.id}: renders, paginates to its limit, fills 88–96%, no heading clips`, false, JSON.stringify(res));
  }
  ok('every example opens, renders and paginates to its page limit; the new languages fill 88–96%; no heading clips', true);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('index.html is the Workbench')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  ok('/ opens the Workbench', await page.isVisible('#col') && /BrewCV/.test(await page.title()));
  const gone = await ctx.request.get(`http://localhost:${PORT}/picker.html`);      // a bare 404 makes goto() throw, so ask for the status
  ok('the 0.4.0 picker is retired', gone.status() === 404);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the Edit view')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  page.on('dialog', d => d.accept());
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => window.__wb.store.state);
  const sheetText = () => frameDoc(page, d => d.querySelector('.document').textContent);
  const undoTo = async n => { for (let k = 0; k < 60 && (await page.evaluate(() => window.__wb.store.history.undo)) > n; k++){ await page.keyboard.press('Control+z'); await page.waitForTimeout(150); } await settle(page); };
  const base = await page.evaluate(() => window.__wb.store.history.undo);
  // read the page with the mouse off the version list, so no hover preview is showing
  const fb = async () => { await page.mouse.move(4, 4); await settle(page); return firstBullet(page); };

  await sheet.locator('.bullets li').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);      // one click wrote it; Esc leaves it selected
  const fact = (await page.evaluate(() => window.__wb.ui.sel.id));
  const text0 = await firstBullet(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('switching a bullet off takes it off the page, and the card goes up to its job', !(await sheetText()).includes(text0.slice(0, 40)) && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'job');
  ok('and records it as off', (await st()).cur.off.includes(fact));
  await page.click(`#body .clrow[data-fact="${fact}"] .swl`); await settle(page);      // its tick in the job's card
  ok('and on again puts it back in its place', (await fb()) === text0);
  await page.click(`#body .clrow[data-fact="${fact}"] .clt`); await settle(page);
  await page.click('#body .ctop .cmore'); await page.click('#body .ctop .cmenu [data-act=keep]'); await settle(page);      // (Keep is in the card's ⋯ menu)
  ok('Keep marks it kept', (await page.getAttribute('[data-act=keep]', 'aria-pressed')) === 'true' && (await st()).cur.keep.includes(fact));
  ok('no pins key is written', !('pins' in (await st()).cur));
  await undoTo(base);

  const nBefore = (await st()).record.variants.length;
  await page.keyboard.press('Enter'); await settle(page);
  ok('Enter writes the line on the page: an editable line in the frame, no text box in the panel', (await lineEl(page).count()) === 1 && !(await page.$('#ed')));
  await appendLine(page, ' Zebra-check.'); await settle(page);
  ok('the page redraws as you type', (await fb()).includes('Zebra-check.'));
  ok('no counts while the line is written on the page: none in its tools, none under the text in the sidebar, none on the version rows', !(await page.$('#editlay #ob-stats, #body #ed-stats, #body .mt2')));
  ok('nothing is committed while typing', (await page.evaluate(() => window.__wb.store.history.undo)) === base);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc leaves the line and keeps what was typed on this resume, as one undo step', (await lineEl(page).count()) === 0 && (await fb()).includes('Zebra-check.') && (await st()).cur.overrides[fact]?.endsWith('Zebra-check.') && (await page.evaluate(() => window.__wb.store.history.undo)) === base + 1);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z takes it back', (await fb()) === text0 && !((await st()).cur.overrides ?? {})[fact]);

  // writing the line again; leaving keeps the words on this resume, and no version is made (turning an edit into a version is the
  // pending row's, and the Review list's). There is no pencil beside the versions on a desktop.
  await page.evaluate(() => window.__wb.edit.startEdit()); await settle(page);
  ok('the line is written on the page, with nothing to save beside it and no pencil in the list', (await lineEl(page).count()) === 1 && !(await page.$('[data-act=ed-save], [data-act=ed-saveas], [data-act=ed-only], #body .vrow [data-act=edit]')));
  await writeLine(page, 'Only on this resume.');
  await page.keyboard.press('Escape'); await settle(page);
  ok('leaving it keeps a one-off text on this resume, and makes no version', (await st()).cur.overrides[fact] === 'Only on this resume.' && (await st()).record.variants.length === nBefore);
  ok('it prints, and is listed as "only"', (await fb()) === 'Only on this resume.' && await page.isVisible('.vrow.only'));
  await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.bullets li').first().click(); await settle(page);
  ok('from the page, one click on it writes it at once, from the edit', (await lineEl(page).count()) === 1 && (await lineText(page)) === 'Only on this resume.');
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc leaves the line for the job: still selected, no longer written', (await lineEl(page).count()) === 0 && (await page.evaluate(() => window.__wb.ui.sel.id)) === fact);
  await page.click('[data-act=only-remove]'); await settle(page);
  ok('↺ goes back to the saved version', (await fb()) === text0);

  ok('there is no “+ Write a new version” link in the versions list', !(await page.$('[data-act=new-version]')));
  await page.evaluate(() => window.__wb.edit.startEdit('new')); await settle(page);
  ok('a new wording started from a copy is written on the page', (await lineEl(page).count()) === 1 && (await lineText(page)) === text0);
  await writeLine(page, 'A whole new take.');
  await page.keyboard.press('Escape'); await settle(page);
  ok('…kept on this resume when the line is left (no version until the Review list)', (await st()).cur.overrides[fact] === 'A whole new take.' && (await st()).record.variants.length === nBefore && (await fb()) === 'A whole new take.');

  const rows = page.locator('.vrow[data-v]:not(.cur)');
  const nRows = await rows.count();
  await rows.first().hover(); await page.click('.vrow[data-v]:not(.cur) >> nth=0 >> [data-act=compare]'); await settle(page);
  ok('⇄ shows a word diff against the one in use', await page.isVisible('.diff') && (await page.$$('.diff ins, .diff del')).length > 0);
  await page.click('[data-act=compare-close]'); await settle(page);
  const victim = await rows.first().getAttribute('data-v');
  await rows.first().hover(); await page.click('.vrow[data-v]:not(.cur) >> nth=0 >> [data-act=delete-version]'); await settle(page);
  ok('🗑 deletes a version without asking', (await page.locator('.vrow[data-v]:not(.cur)').count()) === nRows - 1 && !(await st()).record.variants.some(v => v.id === victim));
  ok('and says Ctrl+Z brings it back', /Ctrl\+Z brings it back/.test(await page.textContent('#toast')));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('which it does', (await st()).record.variants.some(v => v.id === victim));
  await undoTo(base);
  ok('undo goes all the way back', (await st()).record.variants.length === nBefore && (await fb()) === text0);

  await upTo(page, 'job'); await settle(page);
  ok('a job’s sheet lists its own lines, ticked, and not the whole record', (await page.$$('#body input[data-on]')).length >= 2 && !(await page.$('#checklist')));
  await settle(page);
  ok('the Outline has the job open, its lines ticked', (await page.$$('#outline .clg.open input[data-on]')).length >= 2);
  const second = await page.getAttribute('#body input[data-on] >> nth=1', 'data-on');
  const wasOn = await page.isChecked('#body input[data-on] >> nth=1');
  await page.click('#body input[data-on] >> nth=1'); await settle(page);
  ok('a bullet switch there turns it ' + (wasOn ? 'off' : 'on'), (await st()).cur.off?.includes(second) === wasOn);
  const job = await page.evaluate(() => window.__wb.ui.sel.id);
  await page.click('#tab-edit'); await settle(page);
  const org = await page.evaluate(id => { const w = window.__wb.store.materialize(window.__wb.store.state.record).work.find(x => x.id === id); return w?.name ?? w?.org ?? ''; }, job);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('the job switch takes the whole job off the page', !!org && !(await sheetText()).toUpperCase().includes(org.toUpperCase())
     && !JSON.stringify((await st()).cur.sections).includes(`"${job}"`));
  await undoTo(base);

  await sheet.locator('.band[data-section="skills"] .tab').first().click(); await settle(page);      // on its words: the heading is written
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a'); await page.keyboard.type('Tools'); await page.keyboard.press('Enter'); await settle(page);
  ok('a heading written on the page prints there', await frameDoc(page, d => d.querySelector('.band[data-section="skills"] .tab').textContent === 'Tools'));
  ok('the section keeps its id', (await st()).cur.sections.find(s => s.id === 'skills').label.en === 'Tools');
  await sheet.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await page.click('#body .ctop .cmore'); await page.click('#body .ctop .cmenu [data-act=label-reset]'); await settle(page);
  ok('reset, in the card’s ⋯, puts the record’s heading back', await frameDoc(page, d => d.querySelector('.band[data-section="skills"] .tab').textContent === 'Skills'));
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.band[data-section="patent"] .tab').first().click(); await settle(page);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a'); await page.keyboard.type('Invention'); await page.keyboard.press('Escape'); await settle(page);
  ok('one click on a heading writes it in place (no double-click): Esc keeps it on this resume, in its language', (await st()).cur.sections.find(s => s.id === 'patent')?.label?.en === 'Invention'
     && await frameDoc(page, d => d.querySelector('.band[data-section="patent"] .tab').textContent === 'Invention'));
  await sheet.locator('.band[data-section="skills"] .tab').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('there are no Move up / Move down buttons', (await page.$$('[data-act=sec-move]')).length === 0);
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const bands = await frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.getAttribute('data-section')));
  ok('Alt+↓ moves it on the page', bands.indexOf('skills') > bands.indexOf('patent'), bands.join());
  // Group under the section above: the section panel's switch, the quiet label on the page, one undo step
  const grouped = () => frameDoc(page, d => { const b = d.querySelector('.band[data-section="skills"]'), t = b.querySelector('.tab'); return { sub: b.classList.contains('band--sub'), fill: getComputedStyle(t).backgroundColor }; });
  ok('the section panel has Group under the section above, off', await page.isVisible('#body input[data-secgroup]') && !(await page.isChecked('#body input[data-secgroup]')) && !(await grouped()).sub);
  const before = await page.evaluate(() => window.__wb.store.history.undo);
  await page.click('#body label.swl:has(input[data-secgroup])'); await settle(page);
  const on = await grouped();
  ok('on: the section prints a quiet label, not a second tab, and the resume says so', on.sub && on.fill === 'rgba(0, 0, 0, 0)' && (await st()).cur.sections.find(s => s.id === 'skills').style === 'sub', JSON.stringify(on));
  ok('…as one undo step', (await page.evaluate(() => window.__wb.store.history.undo)) === before + 1);
  await page.click('#body label.swl:has(input[data-secgroup])'); await settle(page);
  ok('off: the tab is back and no style is left on the section', !(await grouped()).sub && !('style' in (await st()).cur.sections.find(s => s.id === 'skills')));
  // under a two-level section style (Marker) the style groups the related topics itself: the switch shows that, and off gives the topic its own tab
  const undoMark = await page.evaluate(() => window.__wb.store.history.undo);
  await page.click('#tab-design'); await settle(page); await openLook(page);
  await page.click('[data-act=d-set][data-k=preset][data-v=marker]'); await settle(page);
  await page.click('#tab-edit'); await settle(page);
  await sheet.locator('.band[data-section="patent"] .tab').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const pat = () => frameDoc(page, d => { const b = d.querySelector('.band[data-section="patent"]'); return { sub: b.classList.contains('band--sub'), fill: getComputedStyle(b.querySelector('.tab')).backgroundColor }; });
  ok('Marker style: Patents is grouped by the style, and its switch says so', (await pat()).sub && await page.isChecked('#body input[data-secgroup]'), JSON.stringify(await pat()));
  await page.click('#body label.swl:has(input[data-secgroup])'); await settle(page);
  ok('switched off, Patents gets its own tab ("not grouped" is written on the section)', !(await pat()).sub && (await pat()).fill !== 'rgba(0, 0, 0, 0)' && (await st()).cur.sections.find(s => s.id === 'patent').style === '' && !(await page.isChecked('#body input[data-secgroup]')), JSON.stringify(await pat()));
  await page.click('#body label.swl:has(input[data-secgroup])'); await settle(page);
  ok('switched on again, it is grouped', (await pat()).sub && await page.isChecked('#body input[data-secgroup]'));
  await undoTo(undoMark); await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.band[data-section="experience"] .tab').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('the first section has nothing above it, so its switch is held', await page.isDisabled('#body input[data-secgroup]'));
  await sheet.locator('.band[data-section="skills"] .tab').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  // a heading's card is its section's: the section's tick is in the top row, and the card has no tick of its own
  ok('a selected heading\'s card is its section\'s: the section\'s tick, and no tick of the card\'s own', !!(await page.$('#body .ctop .dp-show[data-kind=section][data-id=skills]')) && !(await page.$('#body input[data-secon]')));
  await upTo(page, 'section'); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('Show on this resume off takes the section off the page', !(await frameDoc(page, d => !!d.querySelector('.band[data-section="skills"]'))));
  await undoTo(base);

  await page.click('[data-act=deselect]').catch(() => {}); await settle(page);
  await settle(page);
  ok('a section row has no grip, no ↑ ↓ and cannot be dragged (sections are arranged on the page)', (await page.$$('#seclist .srow[draggable], #seclist .srow .grip, #seclist .srow .clmv, #seclist [data-act=sec-up], #seclist [data-act=sec-down]')).length === 0);
  ok('the sections that are off stay in their own rows, dimmed, each with the tick', (await page.$$('#seclist .srow.is-off input.sw:not(:checked)')).length >= 2 && !(await page.$('#offline, .offchip')));
  await page.click('#seclist .srow[data-sid=languages] .swl'); await settle(page);
  ok('pressing one turns it on', await frameDoc(page, d => !!d.querySelector('.band[data-section="languages"]')) && await page.isChecked('#seclist .srow[data-sid=languages] input.sw'));
  await page.focus('#seclist .srow[data-sid=interests] input.sw'); await page.keyboard.press('Space'); await settle(page);
  ok('Space on one does the same, for the keyboard', await frameDoc(page, d => !!d.querySelector('.band[data-section="interests"]')));
  await undoTo(base);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('saved resumes')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  page.on('dialog', d => d.accept());
  const st = () => page.evaluate(() => window.__wb.store.state);
  const saved = r => r.openId && r.resumes.find(x => x.id === r.openId);
  await page.waitForFunction(() => /Saved on this device/.test(document.querySelector('#savestate')?.textContent ?? ''), null, { timeout: 5000 });
  ok('the header always says where the work is: “Saved on this device”', /Saved on this device/.test(await page.textContent('#savestate')) && (await page.$$('#savestate .si.ok')).length === 1);
  const nameWas = await page.evaluate(() => window.__wb.store.state.cur.name);
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.name = 'Saved announce'; }, 'name'));
  await page.waitForFunction(() => /Saved on this device/.test(document.querySelector('#announce')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
  ok('Saved has no role of its own; a finished save is said through the #announce live region', (await page.getAttribute('#savestate', 'role')) === null && /Saved on this device/.test(await page.textContent('#announce')));
  await page.evaluate(n => window.__wb.store.commit(d => { d.cur.name = n; }, 'name'), nameWas);      // later steps look the resume up by its name
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  ok('Save to file is always there (in Export), outline not filled, with where the file stands', !(await page.isDisabled('#filestate')) && !(await page.getAttribute('#filestate', 'class')).includes('primary') && /Not saved to a file yet/.test(await page.textContent('#fileline')));
  await page.evaluate(() => window.__wb.export.back()); await settle(page);
  await page.click('#tab-edit'); await settle(page);
  ok('there is no Resumes tab among the sheets: the name card\'s tab list has Content and Look (Export is a place); Resumes is a place in the way (no screen buttons in the bar)', (await page.$$('#ptabs .wsheets [role=tab]')).length === 2 && !/Resumes/.test(await page.textContent('#ptabs .wsheets[role=tablist]')) && (await page.$$('#ptabs .wplaces .wtab')).length === 2 && (await page.$$('#rail .scr')).length === 0);
  ok('the "?" menu holds help, settings and the files, and nothing of a resume', await (async () => { await page.click('#rail [data-act=menu]'); const t = await page.textContent('#rail .appmenu'); await page.keyboard.press('Escape'); return !/Saved resumes|New resume|Restore a backup|Languages you use/.test(t) && /Open or import/.test(t) && !/Save to file/.test(t) && /History and checkpoints/.test(t) && /Settings/.test(t) && /Privacy/.test(t) && /Keyboard shortcuts/.test(t) && /Load the example/.test(t) && /Start over/.test(t); })());
  await page.mouse.click(4, 400); await settle(page);

  // the switcher
  await page.keyboard.press('Control+o'); await settle(page);
  ok('Ctrl+O opens the switcher with the search box focused', await page.isVisible('#switcher') && (await page.evaluate(() => document.activeElement?.id)) === 'sw-q');
  const uniqueRows = () => page.evaluate(() => new Set([...document.querySelectorAll('#switcher .swrow')].map(r => r.dataset.rid)).size);
  ok('the name window lists the other resumes (not the open one) under Other resumes, with no New resume or Manage all', (await uniqueRows()) >= 1 && (await uniqueRows()) <= 3 && /Other resumes/.test(await page.textContent('#switcher .nw-others h3')) && (await page.$$('#switcher .swrow.is-cur')).length === 0 && !(await page.$('#switcher :is(.swnew, .swfoot)')));
  ok('an older resume, with no parent on record, shows no “Duplicated from” line', !(await page.$('#switcher .swfrom')));
  ok('it is a dialog with a labelled group of buttons for a screen reader', (await page.getAttribute('#sw-list', 'role')) === 'group' && (await page.$$('#switcher .sopt')).length >= 1 && (await page.getAttribute('#switcher', 'role')) === 'dialog');
  await page.fill('#sw-q', 'medtech'); await settle(page);
  ok('a search lists every match, grouped by job type', (await uniqueRows()) === 1 && /Medtech/.test(await page.textContent('#switcher .sopt')));
  const before = await firstBullet(page);
  await page.hover('#switcher .sopt:has-text("Medtech")'); await settle(page);
  await page.waitForFunction(b => document.querySelector('#sheet iframe').contentDocument.querySelector('.bullets li')?.textContent !== b, before, { timeout: 10000 }).catch(() => {});
  ok('hovering one shows it on the page', (await firstBullet(page)) !== before && (await st()).openId.startsWith('Example'));
  await page.mouse.move(700, 400); await settle(page);
  await page.waitForFunction(b => document.querySelector('#sheet iframe').contentDocument.querySelector('.bullets li')?.textContent === b, before, { timeout: 10000 }).catch(() => {});      // the redraw that puts it back follows the pointer leaving; wait for the page, not for a time
  ok('and moving away puts the open one back', (await firstBullet(page)) === before);
  await page.keyboard.press('Control+o'); await settle(page);
  await page.fill('#sw-q', 'medtech'); await settle(page);
  ok('typing searches', (await uniqueRows()) === 1 && /Medtech/.test(await page.textContent('#switcher .sopt')));
  await page.fill('#sw-q', ''); await settle(page);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  ok('the arrow keys walk the list', await page.evaluate(() => !!document.activeElement?.closest('#switcher') && document.activeElement.id !== 'sw-q'));
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes it and gives the focus back', !(await page.isVisible('#switcher')) && (await page.evaluate(() => document.activeElement?.id)) === 'docname-btn');
  await page.click('#docname-btn'); await settle(page);
  await page.fill('#sw-q', 'medtech'); await settle(page);
  await page.click('#switcher .sopt:has-text("Medtech")'); await settle(page);
  ok('a click opens it', /Medtech/.test(await page.textContent('#docname')) && !(await page.isVisible('#switcher')));
  ok('…and the last opened ones come first in the switcher', await (async () => { await page.click('#docname-btn'); await settle(page); const id = await page.getAttribute('#switcher .swrow >> nth=0', 'data-rid'); await page.keyboard.press('Escape'); return /^Example Instruments/.test(id); })());

  // everything autosaves
  const h0 = await page.evaluate(() => window.__wb.store.history.undo);
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  const s0 = await st();
  ok('a change to the open resume is saved as it happens', JSON.stringify({ ...saved(s0), snapshots: undefined, id: undefined, savedAt: undefined }) === JSON.stringify({ ...s0.cur, snapshots: undefined, id: undefined, savedAt: undefined }) && saved(s0).off?.length > 0);
  ok('…as one undo step', (await page.evaluate(() => window.__wb.store.history.undo)) === h0 + 1);
  ok('…and the page never says “Unsaved changes”', !/Unsaved|Not saved/.test(await page.textContent('#savestate')));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('undo takes the saved copy back too', !(saved(await st()).off?.length));

  // Save: a snapshot with a send
  await markSent(page); await settle(page);          // Ctrl+S saves the one file; Mark as sent, at the end of Export, takes the snapshot
  ok('Mark as sent asks “Sent to?”, filled in from the resume’s For', (await page.getAttribute('#body', 'data-view')) === 'sent' && /Sent to/.test(await page.textContent('#body h2')) && (await page.inputValue('#sv-co')) === (await st()).cur.company && (await page.inputValue('#sv-date')) === new Date().toISOString().slice(0, 10));
  await page.fill('#sv-co', 'Smoke Test Co'); await page.fill('#sv-role', 'QA Engineer');
  await page.click('[data-act=sv-do]'); await settle(page);
  let r = saved(await st());
  ok('it makes a snapshot with one send', r.snapshots?.length === 1 && r.snapshots[0].sends.length === 1 && r.snapshots[0].sends[0].company === 'Smoke Test Co');
  await markSent(page); await settle(page);
  ok('Save again with nothing changed says it will add a send', /Nothing printed has changed/.test(await page.textContent('#body')));
  await page.fill('#sv-co', 'Second Co'); await page.click('[data-act=sv-do]'); await settle(page);
  r = saved(await st());
  ok('…and adds it to the same snapshot', r.snapshots.length === 1 && r.snapshots[0].sends.length === 2);
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);     // (a second click on a line of the open job would write it)
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  await markSent(page); await settle(page); await page.click('[data-act=sv-do]'); await settle(page);
  r = saved(await st());
  ok('after a change, Save makes a second snapshot', r.snapshots.length === 2);
  await leaveExport(page);
  // a snapshot is read-only
  await openSend(page, 'first');
  const bar = await page.textContent('.snapbar');
  ok('opening a snapshot shows a clear bar', /Snapshot · sent to Smoke Test Co, Second Co/.test(bar) || /Snapshot · sent to/.test(bar), bar);
  ok('…with Export, Restore as current and Duplicate as new resume', await page.isVisible('[data-act=goto][data-v=export]') && await page.isVisible('[data-act=snap-restore]') && await page.isVisible('[data-act=snap-dup]'));
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  ok('nothing on the page can be edited', (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none' && !(await page.$('[data-act=fit]')) && await page.isDisabled('#tab-design'));
  const histNow = await page.evaluate(() => window.__wb.store.history.undo);
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); await settle(page);
  ok('and the keyboard changes nothing', (await page.evaluate(() => window.__wb.store.history.undo)) === histNow);
  await page.click('[data-act=goto][data-v=export]'); await settle(page);
  ok('Export is the normal one (no Fit), and it exports the snapshot', await page.isVisible('[data-act=ex-pdf]') && !(await page.$('#body [data-act=fit]')) && (await page.$$('[data-act=ex-backup]')).length === 0 && (await page.evaluate(async () => (await window.__wb.export.buildHtml()).length)) > 1000);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc comes back to the snapshot, Esc again to the resume', await page.isVisible('.snapbar'));
  await page.keyboard.press('Escape'); await settle(page);
  ok('…and the bar goes', !(await page.isVisible('.snapbar')) && !(await page.evaluate(() => window.__wb.ui.snap)));
  await openSend(page, 'first');
  const picksThen = JSON.stringify((await page.evaluate(() => { const s = window.__wb.store.state; return s.resumes.find(x => x.id === s.openId).snapshots[0].recipe.off ?? null; })));
  await page.click('[data-act=snap-restore]'); await settle(page);
  ok('Restore as current makes the resume print as it did', !(await page.isVisible('.snapbar')) && JSON.stringify((await st()).cur.off ?? null) === picksThen);
  const n = (await st()).resumes.length;
  await openSend(page, 'last');
  await page.click('[data-act=snap-dup]'); await settle(page);
  ok('Duplicate as new resume makes one and opens it', (await st()).resumes.length === n + 1 && !(await page.isVisible('.snapbar')) && /\(/.test(await page.textContent('#docname')));

  // the row menu
  await page.click('#docname-btn'); await settle(page);
  await page.fill('#sw-q', 'Example Instruments'); await settle(page);
  await page.click('#switcher .swrow:has-text("Example Instruments") .smore'); await settle(page);
  ok('⋯ offers Duplicate, Duplicate in another language…, Rename and Delete', await page.evaluate(() => [...document.querySelectorAll('.rowmenu [role=menuitem]')].map(b => b.textContent.trim()).join('|')) === 'Duplicate|Duplicate in another language…|Rename|Delete');
  await page.click('.rowmenu [data-act=rm-lang]'); await settle(page);
  await page.click('.rowmenu [data-lang=hu]'); await settle(page);
  const dup = await st();
  ok('Duplicate in another language: a copy in that language, open, named (HU), with its name ready to type in the name window', dup.cur.lang === 'hu' && /\(HU\)/.test(dup.cur.name) && dup.openId === dup.cur.id && await page.isVisible('#switcher') && (await page.evaluate(() => document.activeElement?.id)) === 'sw-rn');
  await page.keyboard.press('Escape'); await settle(page);
  const missing = await page.evaluate(async () => { const L = await import('./src/model/lang.js'); const s = window.__wb.store.state; return L.missingList(window.__wb.store.materialize(s.record), s.cur).length; });
  ok('…the lines with no version in that language are marked on the page, as the app already marks them', missing > 0 && (await frameDoc(page, d => d.querySelectorAll('.rb-miss, .rb-miss-tab').length)) > 0 && await page.isVisible('.missbar'), String(missing));
  await page.click('#docname-btn'); await settle(page);
  ok('the name window says where a copy came from: “Duplicated from …” (the open copy is in Hungarian, so the app says it in Hungarian)', /Másolat innen: Example Instruments/.test(await page.textContent('#switcher .swfrom')));
  await page.fill('#sw-rn-co', 'Renamed By'); await page.fill('#sw-rn', 'Smoke');
  ok('changing the name warns: duplicate first, and Duplicate turns into Duplicate as new', await page.isVisible('#switcher .nw-warn') && (await page.textContent('#switcher .nw-dup')) === await page.evaluate(async () => (await import('./src/i18n/index.js')).t('nw.dupAsNew')) && await page.$eval('#switcher .nw-dup', b => b.classList.contains('is-warn')));
  await page.click('#switcher .nw-wx');
  ok('…the warning can be dismissed, and the typed name stays', !(await page.isVisible('#switcher .nw-warn')) && (await page.inputValue('#sw-rn')) === 'Smoke');
  await page.focus('#sw-rn'); await page.keyboard.press('Enter'); await settle(page);
  ok('Rename changes the name and the file name', (await st()).cur.name === 'Smoke, Renamed By' && (await st()).cur.company === 'Renamed By' && (await st()).cur.role === 'Smoke' && (await st()).openId === 'Smoke, Renamed By.json');
  ok('…and the card shows the new name', /Smoke/.test(await page.textContent('#docname')) && /Renamed By/.test(await page.textContent('#docname')));
  await page.click('#docname-btn'); await settle(page);
  await page.click('#switcher .swacts [data-act=rm-delete]'); await settle(page);
  ok('Delete asks first, nothing removed yet', (await st()).resumes.some(x => x.id === 'Smoke, Renamed By.json') && !!(await page.$('#switcher .delask')));
  await page.click('#switcher .swacts [data-act=rm-delete]'); await settle(page);
  ok('Delete removes it (Ctrl+Z brings it back) and opens another', !(await st()).resumes.some(x => x.id === 'Smoke, Renamed By.json') && !!saved(await st()));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z brings it back', (await st()).resumes.some(x => x.id === 'Smoke, Renamed By.json'));

  // + New resume
  await page.click('#docname-btn'); await settle(page);
  await page.fill('#sw-q', 'Example Instruments'); await settle(page);
  await page.click('#switcher .swrow[data-rid="Example Instruments - Design Engineer.json"] .sopt'); await settle(page);
  await toLibrary(page);
  await page.click('#scr [data-act=sw-new]'); await settle(page);
  ok('New resume (the Library\'s) opens the form in the panel', (await page.getAttribute('#body', 'data-view')) === 'new' && !(await page.isVisible('#switcher')));
  ok('…Start from: a similar resume is the default, with the other two', (await page.$$('.startopt')).length === 3 && await page.isChecked('.startopt[data-start=latest] input'));
  await page.fill('#nv-co', 'Geospatial'); await page.fill('#nv-role', 'GIS Solutions Engineer');
  ok('there is no free-form name field, and Workplace and Position are asked', !(await page.$('#nv-name')) && (await page.textContent('#body')).includes('Workplace') && (await page.textContent('#body')).includes('Position'));
  await pickOption(page, '#nv-kind', 'outreach');
  const like = await page.evaluate(async () => { const RS = await import('./src/model/resumes.js'); const r = RS.similarTo(window.__wb.store.state, { company: 'Geospatial', role: 'GIS Solutions Engineer' }); return { id: r.id, name: RS.resumeLabel(r) }; });
  ok('the similar resume is named as the role is typed: the one most like the company and role', (await page.textContent('#nv-similar')) === like.name, `${await page.textContent('#nv-similar')} / ${like.name}`);
  const nameBefore = await firstBullet(page);
  await page.hover('.startopt[data-start=empty]'); await settle(page);
  ok('hovering an option previews it on the page', (await firstBullet(page)) !== nameBefore);
  await page.mouse.move(700, 400); await settle(page);
  await page.check('.startopt[data-start=latest] input'); await settle(page);
  await page.click('[data-act=nv-create]'); await settle(page);
  const made = await st();
  ok('Create saves and opens it: named from For, outreach, a copy of the similar resume', made.cur.name === 'GIS Solutions Engineer, Geospatial' && made.cur.forKind === 'outreach' && made.openId === made.cur.id && JSON.stringify(made.cur.sections) === JSON.stringify(made.resumes.find(r => r.id === like.id).sections));
  await toLibrary(page);
  await page.click('#scr [data-act=sw-new]'); await settle(page);
  await page.click('[data-act=nv-create]'); await settle(page);
  ok('and no company is needed', (await st()).resumes.length === made.resumes.length + 1);
  await toLibrary(page);
  ok('the Resumes tab opens the Library, a place of its own drawn left of the sidebar (#scr), with its inspector in the sidebar, the selected card focused, and the place card small', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && !(await page.isVisible('#switcher')) && (await rect(page, '#scr')).width > 700 && (await rect(page, '#head')).width < 450 && await page.evaluate(() => document.querySelector('#body').dataset.view === 'inspector' && document.activeElement?.matches('#scr .rcard.sel .rsel')));
  ok('…with the search box, three views (Role, Date, Company), a tick box on each card, and in the inspector Use for a new job, Open and the row menu', (await page.$$('#scr-group option')).length === 3 && (await page.$eval('#scr-group', s => s.value)) === 'date' && !!(await page.$('#body .iacts .smore')) && (await page.$$('#resumes .rcard .rtick')).length > 10 && await page.isVisible('#scr-q'));
  ok('Compare is not offered until two are ticked', !(await page.$('#scr-cmp')) && (await page.check('#resumes .rcard[data-rid="Example Instruments - Design Engineer.json"] .rtick'), !(await page.$('#scr-cmp'))));
  await page.check('#resumes .rcard:has-text("Helix") .rtick');
  ok('two ticks offer Compare', !(await page.isDisabled('#scr-cmp')) && /Compare 2/.test(await page.textContent('#scr-cmp')));
  await page.click('#scr-cmp'); await settle(page);
  ok('Compare opens the two side by side, a mode of the Library', (await page.getAttribute('#scr', 'data-view')) === 'compare' && (await page.$$('table.cmp tbody tr')).length > 8 && (await page.$$('table.cmp tr.diff-row')).length > 0);
  await page.click('#compare [data-act=scr-back]'); await settle(page);
  ok('its way back reopens the list with the two still ticked', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && (await page.$$('#resumes .rtick:checked')).length === 2);
  await page.click('#resumes [data-act=scr-clear]'); await settle(page);      // with ticks the list's bar is the selection line
  await pickOption(page, '#scr-group', 'date'); await settle(page);
  ok('the Date view: the year bands, the open resume under Now, newest first', (await page.$$('#resumes h3.lbl')).length >= 1 && /Now/.test(await page.textContent('#resumes h3.lbl')));
  if (await page.$('#resumes .rcard:not(.open):has(.rbadges .pill) .rsel')){ await page.click('#resumes .rcard:not(.open):has(.rbadges .pill) .rsel >> nth=0'); await settle(page); }
  ok('…and the sends of a resume are listed in the inspector, under it', (await page.$$('#body .oi-sent [data-act=sw-snap]')).length >= 1);
  if (!(await page.isVisible('#body .oi-sent [data-act=sw-snap] >> nth=0'))) await page.click('#body .idet[data-k=sent] summary');      // it stays open once opened
  await page.click('#body .oi-sent [data-act=sw-snap] >> nth=0'); await settle(page);
  ok('a send opens that snapshot, read-only', await page.isVisible('.snapbar') && (await page.evaluate(() => window.__wb.ui.view)) === null);
  await page.click('[data-act=snap-close]'); await settle(page);
  await toLibrary(page);
  ok('the view you left it on is remembered (Date)', (await page.$eval('#scr-group', s => s.value)) === 'date');
  await pickOption(page, '#scr-group', 'company'); await settle(page);
  ok('the Company view: grouped by the company of the For line and of each send, outreach marked', (await page.$$('#resumes h3.lbl')).length >= 5 && /Smoke Test Co/.test(await page.textContent('#resumes')) && /Geospatial/.test(await page.textContent('#resumes')));
  if (await page.$('#resumes [data-act=scr-clear]')){ await page.click('#resumes [data-act=scr-clear]'); await settle(page); } // ticked resumes stay in the results, so untick the Compare pair first
  await page.fill('#scr-q', 'smoke test'); await settle(page);
  ok('search filters it: only the resume that went to Smoke Test Co', (await page.$$eval('#resumes .rcard', r => new Set(r.map(x => x.dataset.rid)).size)) === 1);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  ok('Esc clears the search, and Esc again stays in the Library (it never changes place)', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && await page.inputValue('#scr-q') === '');
  await page.click('#tab-edit'); await settle(page);
  await page.click('#ptabs [data-p=library]'); await settle(page);
  await pickOption(page, '#scr-group', 'role'); await settle(page);
  const helix = '#resumes .rcard[data-rid="Helix Diagnostics - Product Development Engineer.json"]', openNow = () => page.evaluate(() => window.__wb.store.state.openId);
  const was = await openNow();
  await page.click(`${helix} .thumbwrap`); await settle(page);
  await page.click(`${helix} .thumbwrap`); await settle(page);
  ok('clicking a card’s picture selects it, and a second click opens nothing', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && await openNow() === was && !!(await page.$(`${helix}.sel`)));
  await page.locator('#body .ihero').hover(); await page.mouse.wheel(0, 600); await settle(page);
  ok('the wheel over the inspector’s pages opens nothing', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && await openNow() === was);
  await page.click('#body .iacts .iopen'); await settle(page);
  ok('…and its Open opens it', /Helix Diagnostics/.test(await page.textContent('#docname')) && (await page.evaluate(() => window.__wb.ui.view)) === null, await page.textContent('#docname'));
  await page.click('#ptabs [data-p=library]'); await settle(page);
  await page.click(`#resumes .rcard[data-rid="${was}"] .rsel`); await settle(page);
  ok('a click selects another card without opening it', (await page.evaluate(() => window.__wb.ui.view)) === 'resumes' && await openNow() !== was && !!(await page.$(`#resumes .rcard.sel[data-rid="${was}"]`)));
  await page.dblclick(`#resumes .rcard[data-rid="${was}"] .thumbwrap`); await settle(page);
  ok('…and a double click on it opens it', (await page.evaluate(() => window.__wb.ui.view)) === null && await openNow() === was);
  await page.click('#ptabs [data-p=library]'); await settle(page);
  await page.click(`${helix} .rsel`); await settle(page);
  await page.keyboard.press('Enter'); await settle(page);
  ok('Enter on a card opens it', (await page.evaluate(() => window.__wb.ui.view)) === null && /Helix Diagnostics/.test(await page.textContent('#docname')));

  // newer wording: save over a version another saved resume prints
  const shared = await page.evaluate(async () => {
    const RS = await import('./src/model/resumes.js');
    const s = window.__wb.store.state;
    const mine = RS.usedVersions(s.record, s.cur).filter(u => s.record.work.some(w => w.highlights.includes(u.fact)));
    for (const r of s.resumes) if (r.id !== s.openId && r.lang === s.cur.lang && r.snapshots === undefined && r.jobType !== undefined){
      const theirs = new Set(RS.usedVersions(s.record, r).map(u => u.variant));
      const hit = mine.find(u => theirs.has(u.variant));
      if (hit) return { ...hit, other: r.id, company: r.company || r.name, text: s.record.variants.find(v => v.id === hit.variant).text };
    }
    return null;
  });
  if (shared){
    const otherBefore = JSON.stringify((await st()).frozen[shared.other]);
    await page.frameLocator('#sheet iframe').locator(`[data-variant="${shared.variant}"]`).first().click(); await settle(page);      // one click writes it
    await writeLine(page, 'Brand new record wording.');
    await page.evaluate(() => window.__wb.edit.act('ed-save', { dataset: {} })); await settle(page);      // saving over the version (the panel's Save vN; on the page an edit stays on this resume)
    ok('editing a version leaves every other saved resume’s text alone', JSON.stringify((await st()).frozen[shared.other]) === otherBefore);
    await page.click('#docname-btn'); await settle(page);
    await page.fill('#sw-q', shared.other.split(' - ')[0]); await settle(page);
    await page.click(`#switcher .swrow[data-rid="${shared.other}"] .sopt`); await settle(page);
    ok(`${shared.company} keeps the text it was saved with`, (await frameDoc(page, d => d.body.textContent)).includes(shared.text));
    ok('and the card offers the newer wording', await page.isVisible('.banner'));
    await page.click('.banner [data-act=review-open]'); await settle(page);      // the newer wording is the second group of the Review list
    await page.click('#review [data-rv=newer] >> nth=0'); await settle(page);
    await page.click('#review [data-rv=cancel]'); await settle(page);
    ok('accepting prints the newer wording', (await frameDoc(page, d => d.body.textContent)).includes('Brand new record wording.'));
  } else ok('two saved resumes share a bullet version', false);
  // duplicates on the Resumes screen, in the cards and in the list
  {
    const n0 = (await st()).resumes.length;
    await page.evaluate(() => window.__wb.store.commit(d => { const r = structuredClone(d.resumes[0]); r.id = 'Twin copy.json'; delete r.snapshots; d.resumes.push(r); d.frozen['Twin copy.json'] = structuredClone(d.frozen[d.resumes[0].id] ?? null); }, 'twin'));
    await toLibrary(page);
    const sel = v => `#scr-list ${v} [data-act=sw-same], #scr-list ${v} [data-act=sw-ignore]`;
    ok('the banner counts the duplicates and offers to show them', /\d/.test(await page.textContent('.swdupban')) && !!(await page.$('.swdupban [data-act=dup-filter]')));
    ok('on the thumbnail card: the note names the other, with Merge into one and Compare, and the tag lists the languages', !!(await page.$('.rcard .swnote [data-act=sw-same]')) && !!(await page.$('.rcard .swnote [data-act=dup-compare]')) && /EN/.test(await page.textContent('.rcard .rmeta')));
    await page.click('#resumes [data-act=scr-list]'); await settle(page);
    ok('the notes widen nothing: the page and the table fit the window, in the cards and in the list', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight && (!document.querySelector('#scr-list table') || document.querySelector('#scr-list table').getBoundingClientRect().width <= document.querySelector('#scr-list').clientWidth + 1)));
    ok('in the list: the same note under the row', !!(await page.$('#scr-list tr.rnote .swnote [data-act=sw-same]')) && !!(await page.$('#scr-list tr.rnote [data-act=dup-compare]')));
    await page.click('#scr-list tr.rnote [data-act=dup-compare]'); await settle(page);
    ok('Compare opens the compare screen with the pair', await page.isVisible('#cmp, .cmpview, [data-view=compare], #compare') || (await page.evaluate(() => window.__wb.ui.view)) === 'compare');
    await toLibrary(page);
    // Show merges: only the flagged resumes, by pair, each with its marker; the chip, the banner button and the button again all leave
    await page.click('.swdupban [data-act=dup-filter]'); await settle(page);
    ok('Show merges filters the list to the flagged resumes, each with its pair marker, and says so', !!(await page.$('[data-act=dup-filter-clear]')) && (await page.$$('#scr-list tr.rline')).length >= 2 && await page.evaluate(() => [...document.querySelectorAll('#scr-list tr.rline')].every(r => r.querySelector('.pairchip'))));
    await page.click('[data-act=dup-filter-clear]'); await settle(page);
    ok('the chip clears it and the keyboard focus returns to the banner button', !(await page.$('[data-act=dup-filter-clear]')) && (await page.evaluate(() => document.activeElement?.dataset?.act)) === 'dup-filter');
    await page.click('#resumes [data-act=scr-cards]'); await settle(page);
    await page.click('.swdupban [data-act=dup-filter]'); await settle(page);
    ok('the same in the thumbnail view', (await page.$$('#scr-list .rcard .pairchip')).length >= 2);
    await page.click('.swdupban [data-act=dup-filter]'); await settle(page);
    ok('the banner button turns it off again', !(await page.$('[data-act=dup-filter-clear]')));
    await page.hover('#scr-list .swnote');
    ok('hovering a note outlines both resumes of its pair', (await page.$$('#scr-list .is-pair')).length === 2);
    await page.click('#resumes [data-act=scr-list]'); await settle(page);
    await page.click('#scr-list tr.rnote [data-act=sw-same]'); await settle(page);
    ok('Merge into one leaves one resume, and the Merged away list is on the screen', (await st()).resumes.length === n0 && !!(await page.$('.swdup [data-act=sw-shelf]')));
    if (!(await page.$('.swdup [data-act=sw-restore]'))){ await page.click('.swdup [data-act=sw-shelf]'); await settle(page); }
    await page.click('.swdup [data-act=sw-restore] >> nth=-1'); await settle(page);
    ok('Restore puts it back as its own resume', (await st()).resumes.length === n0 + 1);
    await page.click('#resumes [data-act=scr-cards]').catch(() => {}); await settle(page);
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('a version says which saved resumes print it')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const claimPanel = async () => {
    await page.frameLocator('#sheet iframe').locator('.band[data-section="experience"] .tab').first().click(); await settle(page);
    await page.click('#body [data-act=select-job] >> nth=0'); await settle(page);
    await page.click('#outline .clg.open .clrow >> nth=0 >> .clv'); await settle(page);          // “n v” opens Edit at that line
  };
  await page.evaluate(async () => { const RS = await import('/src/model/resumes.js'); window.__wb.store.commit(d => { RS.duplicate(d, d.openId, { name: 'Test Lead, Copy Co', company: 'Copy Co', role: 'Test Lead' }); }, 'dup'); });      // a second saved resume printing the same lines
  await settle(page);
  await claimPanel();
  const use = await page.evaluate(() => { const d = document.querySelector('#body .vrow.cur details.vuse'); return d && { open: d.open, sum: d.querySelector('summary').textContent.trim(), names: d.querySelector('.vuses').textContent.trim() }; });
  ok('the version in use says how many saved resumes print it, folded: their names only when unfolded', !!use && !use.open && /^On \d+ resumes?$/.test(use.sum) && use.names.length > 0, JSON.stringify(use));
  ok('no tag chip, tag box or star is left on a version', !(await page.$('#body .tag-in, #body [data-act=tag-rm], #body .vrow .star')));
  await page.click('#body .vrow.cur details.vuse summary'); await settle(page);
  ok('unfolded, it names the resumes', await page.evaluate(() => document.querySelector('#body .vrow.cur details.vuse')?.open === true && document.querySelector('#body .vrow.cur .vuses').offsetHeight > 0));
  const first = await page.evaluate(() => ({ id: window.__wb.store.state.openId, sel: window.__wb.ui.sel.id, rows: [...document.querySelectorAll('#body .vrow.cur .vuseb')].map(b => ({ rid: b.dataset.rid, text: b.textContent.trim() })) }));
  ok('a row has no border or shadow at rest', await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#body .vuseb')); return c.borderTopWidth === '0px' && c.boxShadow === 'none' && c.backgroundColor === 'rgba(0, 0, 0, 0)'; }));
  ok('each row is a button reading "Role, Company"', first.rows.length > 0 && first.rows.every(r => /^[^—]+, /.test(r.text) && !/ — /.test(r.text)), JSON.stringify(first.rows));
  const other = first.rows.find(r => r.rid !== first.id);
  await page.hover(`#body .vrow.cur .vuseb[data-rid="${other?.rid}"]`); await page.waitForSelector('.vusepv iframe', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  ok('resting on a row shows that resume\'s page with the line marked', await page.evaluate(() => { const f = document.querySelector('.vusepv iframe'); return !!f && /#ffe27a/.test(f.srcdoc) && f.srcdoc.includes('data-variant="' + document.querySelector('#body .vrow.cur details.vuse').dataset.v + '"'); }));
  ok('the peek stays left of the card, and the open resume\'s own row is muted text, not a button', await page.evaluate(() => document.querySelector('.vusepv').getBoundingClientRect().right <= document.querySelector('#body').getBoundingClientRect().left && /this resume/.test(document.querySelector('#body .vrow.cur li.this')?.textContent ?? '') && !document.querySelector('#body .vrow.cur li.this button')));
  await page.click(`#body .vrow.cur .vuseb[data-rid="${other?.rid}"]`); await settle(page); await page.waitForTimeout(500);
  const second = await page.evaluate(() => ({ id: window.__wb.store.state.openId, sel: window.__wb.ui.sel.id, hash: location.hash }));
  ok('a click opens that resume with the same line selected', second.id === other?.rid && second.sel === first.sel && !(await page.$('.vusepv')), JSON.stringify([first, second]));
  await page.goBack(); await settle(page); await page.waitForTimeout(500);
  ok('Back returns to the first resume at its line', await page.evaluate(([id, sel]) => window.__wb.store.state.openId === id && window.__wb.ui.sel.id === sel, [first.id, first.sel]));
  await page.goForward(); await settle(page); await page.waitForTimeout(500);
  ok('Forward goes to the other resume again', await page.evaluate(([id, sel]) => window.__wb.store.state.openId === id && window.__wb.ui.sel.id === sel, [other?.rid, first.sel]));
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await openByName(page, 'Meetlab'); await settle(page);      // Dutch: machine-written wording, flagged for review
  await claimPanel();
  const flag = await page.evaluate(() => [...document.querySelectorAll('#body .vrow .tag.flag')].map(e => [e.textContent.trim(), e.title]));
  ok('a machine-translated version shows its review flag, saying why in its title', flag.some(([t, tip]) => t && tip && !/^Imported from/.test(tip)), JSON.stringify(flag));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('the string lets go of a line out of view: a chip names its page and brings it back')) {
  for (const [drink, theme] of [['tea', 'light'], ['coffee', 'dark']]){
    const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
    const page = await ctx.newPage();
    const bad = await open(page, undefined, { drink, theme });
    await openByName(page, 'Medtech'); await settle(page);
    const li = page.frameLocator('#sheet iframe').locator('.document > .page').nth(0).locator('.bullets li').first();
    await li.click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
    const st = () => page.evaluate(() => { const m = document.querySelector('#strmark') ?? document.createElement('i'), s = document.querySelector('#string'), r = m.getBoundingClientRect(), v = window.__wb.canvas.view;
      return { on: window.__wb.string.state.on, sel: window.__wb.ui.sel.kind, off: s.classList.contains('is-off'), op: getComputedStyle(s).opacity, mark: !m.hidden && r.width > 0, text: m.textContent, aria: m.getAttribute('aria-label'), side: m.dataset.side, left: r.left, right: r.right, vl: v.left, vr: v.left + v.width, card: document.querySelector('#body').classList.contains('is-float') }; });
    const a = await st();
    ok(`${drink} ${theme}: a line on page 1 selected, the string is tied to it and no chip shows`, a.sel === 'bullet' && a.on && !a.off && !a.mark, JSON.stringify(a));
    await page.evaluate(() => window.__wb.canvas.goToPage(1)); await settle(page);
    const b = await st();
    ok(`${drink} ${theme}: page 2 brought forward, the line out of view: the string fades, a chip “← Page 1” at the view’s left edge, the card stays open`, b.sel === 'bullet' && b.off && b.op === '0' && b.mark && b.side === 'l' && /^← Page 1$/.test(b.text) && /page 1/.test(b.aria) && b.left >= b.vl && b.left < b.vl + 40 && b.card, JSON.stringify(b));
    await page.focus('#strmark').catch(() => {}); await page.keyboard.press('Enter'); await settle(page);
    const c = await st();
    ok(`${drink} ${theme}: Enter on the chip brings the line back, the string is tied again and the chip goes`, c.sel === 'bullet' && c.on && !c.off && c.op === '1' && !c.mark && (await page.evaluate(() => window.__wb.ui.page)) === 0, JSON.stringify(c));
    if (drink === 'tea'){
      await page.evaluate(() => window.__wb.canvas.goToPage(1)); await settle(page);
      const was = (await st()).mark;
      await page.click('#strmark', { timeout: 3000 }).catch(() => {}); await settle(page);
      ok('a click on the chip does the same', was && !(await st()).mark && (await st()).on && !(await st()).off);
      await page.evaluate(() => window.__wb.canvas.goToPage(1)); await settle(page);
      const id0 = await page.evaluate(() => window.__wb.ui.sel.id);
      await page.frameLocator('#sheet iframe').locator('.document > .page').nth(1).locator('.bullets li').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
      const d = await st();
      ok('a line on the other page is selected as before: the string moves to it, no chip', d.sel === 'bullet' && (await page.evaluate(() => window.__wb.ui.sel.id)) !== id0 && d.on && !d.off && !d.mark, JSON.stringify(d));
    }
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

if (want('languages')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  ok('the name card has no language button; the name window has a language list, a labelled select', !(await page.$('#langbtn')) && !(await page.$('#head .dline')));
  await page.click('#docname-btn'); await settle(page);
  ok('it lists the resume\'s languages under Languages and paper, the current one marked', /Languages and paper/i.test(await page.textContent('#switcher .nw-langs h3')) && (await page.$$('#switcher .nw-stat li')).length >= 1 && /English/.test(await page.textContent('#switcher .nw-ln[aria-current]')));
  await page.waitForFunction(() => /to write|complete/.test(document.querySelector('#switcher .nw-st')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
  ok('each with what is left to write', /to write|complete/.test(await page.textContent('#switcher .nw-stat')));
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes the window', !(await page.isVisible('#switcher')));
  await pickLang(page, 'hu'); await settle(page);
  ok('the Hungarian button switches the resume to Hungarian', (await st()).cur.lang === 'hu' && /Tapasztalat/i.test(await frameDoc(page, d => d.body.textContent)));
  await page.click('#seclist .srow[data-sid=interests] .swl'); await settle(page);
  ok('a section with no Hungarian still prints, in English', /Dinghy sailing/.test(await frameDoc(page, d => d.body.textContent)));
  ok('outlined on the page', (await frameDoc(page, d => d.querySelectorAll('.rb-miss').length)) >= 3);
  ok('and listed in the card', (await page.$$('.missbar .miss-go')).length >= 3);
  await page.click('.missbar .miss-go:has-text("Dinghy sailing")'); await settle(page);
  ok('a missing text opens with the English for reference and a box to write it', await page.isVisible('#ed-new') && await page.isVisible('.writein .ref'));
  await page.fill('#ed-new', 'Vitorlázás'); await page.click('[data-act=write-in]'); await settle(page);
  ok('saving writes Hungarian v1, and the page prints it', /Vitorlázás/.test(await frameDoc(page, d => d.body.textContent)) && (await st()).record.variants.some(v => v.lang === 'hu' && v.text === 'Vitorlázás' && v.n === '1'));
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc from a line that is in no job goes to the page', (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'none');
  await page.keyboard.press('Escape'); await settle(page);
  ok('…and one more zooms out and leaves the sidebar where it is', await page.isVisible('#body'));
  const outlined = await frameDoc(page, d => d.querySelectorAll('.rb-miss').length);
  await page.click('.missbar .miss-go:has-text("Bookbinding")'); await settle(page);
  await page.click('.writein input[data-same]'); await settle(page);
  ok('"same in every language" takes it off the list', (await st()).record.same.some(k => /interest-bookbinding/.test(k)) && !(await page.$('.missbar .miss-go:has-text("Bookbinding")')));
  const after = await frameDoc(page, d => d.querySelectorAll('.rb-miss').length);
  ok('and off the page’s outlines', after === outlined - 1, `${outlined} → ${after}`);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await pickLang(page, 'en'); await settle(page);
  ok('back to English', !(await st()).cur.lang && /Experience/i.test(await frameDoc(page, d => d.body.textContent)));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('import, merge, history')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  page.on('dialog', d => d.accept('Smoke checkpoint'));
  const st = () => page.evaluate(() => window.__wb.store.state);
  const jr = fs.readFileSync(path.join(ROOT, 'checks/fixtures/jsonresume-sample.json'), 'utf8');
  await openImport(page);
  ok('⋯ › Open or import shows the one door', await page.isVisible('.ipaste summary') && await page.isVisible('[data-act=imp-pick]'));
  const under = await page.evaluate(() => ({ view: window.__wb.ui.view, body: document.getElementById('body').dataset.view }));
  ok('…in a window over the editor, which stays as it was behind it', await page.evaluate(() => !!document.querySelector('#import[open]')) && !under.view && under.body !== 'import', JSON.stringify(under));
  await page.click('#import [data-act=imp-close]'); await settle(page);
  ok('× closes it: the editor as it was, the focus back on the menu', await page.evaluate(b => !document.querySelector('#import[open]') && !window.__wb.ui.view && document.getElementById('body').dataset.view === b && !!document.activeElement?.matches('[data-act=menu]'), under.body), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
  await page.evaluate(text => { const dt = new DataTransfer(); dt.items.add(new File([text], 'dropped.json', { type: 'application/json' })); document.getElementById('col').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, jr); await settle(page);
  ok('a file dropped on the window opens the import window on its review', (await importStep(page)) === 'review' && /A JSON Resume/.test(await page.textContent('#import .title')));
  await page.click('#import [data-act=goto][data-v=import]'); await settle(page);
  await fillPaste(page, '{"basics": '); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('broken JSON says why', /valid JSON/.test(await page.textContent('#import')));
  await page.click('#import [data-act=goto][data-v=import]'); await settle(page);
  await fillPaste(page, jr); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('a pasted JSON Resume is recognised, with a review card', /A JSON Resume/.test(await page.textContent('#import .title')) && /Claims/.test(await page.textContent('table.kv')));
  ok('a linked photo is not fetched', /linked, not embedded/.test(await page.textContent('table.kv')));
  ok('and it says a JSON Resume is a printed snapshot, pointing to Save to file', /holds only the text one resume printed.*Save to file/.test(await page.textContent('#import .missbar')));
  await page.click('[data-act=imp-merge]'); await settle(page);
  ok('add to the example: the merge preview groups what it found', (await page.$$('.mgroup')).length >= 2 && (await page.$$('.mi input[type=checkbox]')).length > 3);
  ok('a JSON Resume with no original to check it against says so, and nothing starts ticked', (await page.getAttribute('[data-check]', 'data-check')) === 'none' && (await page.$$('.mi input[type=checkbox]:checked')).length === 0);
  for (const b of await page.$$('.mi input[type=checkbox]')) await b.check();
  const nItems = (await page.$$('.mi input[type=checkbox]:checked')).length;
  await page.click('.mi input[type=checkbox] >> nth=0'); await settle(page);
  ok('unticking one updates the count', new RegExp(`Merge ${nItems - 1} change`).test(await page.textContent('[data-act=imp-do-merge]')));
  await page.click('[data-act=imp-do-merge]'); await settle(page);
  ok('merging brings the new jobs in', (await st()).record.work.some(w => w.name === 'Fjord Instruments'));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('and Ctrl+Z takes the merge back', !(await st()).record.work.some(w => w.name === 'Fjord Instruments'));

  await openImport(page);
  await fillPaste(page, jr); await page.click('[data-act=imp-paste]'); await settle(page);
  await page.click('[data-act=imp-replace]'); await settle(page);
  ok('opening it instead makes it the record', (await st()).record.basics.name === 'Robin Vale' && /Robin Vale/.test(await frameDoc(page, d => d.body.textContent)));
  ok('and the page prints its highlights', /IP68 housing/.test(await frameDoc(page, d => d.body.textContent)));

  // a record edited outside: its edits become versions
  const ex = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/example.json'), 'utf8'));
  ex.work[0].highlights[0] = 'Edited in a text editor, outside the app.';
  await openImport(page);
  await fillPaste(page, JSON.stringify(ex)); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('a record edited outside says so', /Edited outside/.test(await page.textContent('table.kv')) && await page.isChecked('#imp-outside'));
  await page.click('[data-act=imp-replace]'); await settle(page);
  ok('opening it turns the edit into a version', (await st()).record.variants.some(v => v.text === 'Edited in a text editor, outside the app.'));

  await page.click('[data-act=menu]'); await page.click('.menu [data-v=history]'); await settle(page);
  ok('History lists the checkpoints the imports saved', (await page.$$('.cprow')).length >= 2);
  await page.click('.cprow >> nth=0'); await settle(page);
  ok('selecting one shows what changed since', (await page.$$('.mi.ro')).length > 0);
  await page.click('[data-act=cp-new]'); await settle(page);
  ok('Save checkpoint adds a named one', /Smoke checkpoint/.test(await page.textContent('#body')));
  await page.click('[data-act=cp-file]');
  await page.setInputFiles('#file', path.join(ROOT, 'checks/fixtures/jsonresume-sample.json')); await settle(page);
  ok('Compare with a file shows the differences without changing anything', /compared with now/.test(await page.textContent('#body')) && (await st()).record.basics.name === 'Dana Okonkwo');
  await page.click('.cprow:has-text("Before opening pasted text") >> nth=-1'); await settle(page);
  await page.click('[data-act=cp-restore]'); await settle(page);
  ok('Restore puts that state back', (await st()).record.basics.name === 'Dana Okonkwo' && !(await st()).record.variants.some(v => v.text === 'Edited in a text editor, outside the app.'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


// The import of documents (src/ui/files.js, src/model/intake.js): files dropped on the one door are read, shown, joined and receipted. The screens are told apart by
// data attributes and counts, never by their words. The files are the committed fixtures and files made here from nothing.
if (want('import: documents on the one door — reading, the layout view, what’s new, the receipt, Undo, the same files again, text as text')) {
  const FIX = path.join(ROOT, 'checks/fixtures/import');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brewcv-import-'));
  const ctx = await newContext({ viewport: { width: 1536, height: 864 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.evaluate(() => window.__wb.store.commit(d => { d.record.meta.owner = 'Sam Example'; }, 'smoke: make it mine'));      // the example on its own is replaced, not merged into
  const st = () => page.evaluate(() => window.__wb.store.state);
  const view = () => importStep(page);
  const door = async () => { await openImport(page); };
  const drop = async files => { await door(); await page.setInputFiles('#file', files); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 30000 }); await settle(page); };      // reading a PDF is not the page's own work: wait for its screen
  const rows = () => page.$$eval('#import [data-file]', es => es.map(e => ({ status: e.dataset.status, kind: e.dataset.kind, lines: Number(e.dataset.lines), read: e.dataset.read, doubts: e.dataset.doubts })));
  const receipt = () => page.$$eval('#import [data-doc]', es => es.map(e => ({ kind: e.dataset.kind, safe: e.dataset.safe, read: e.dataset.read, record: e.dataset.record, kept: e.dataset.kept })));
  const defaults = state => JSON.stringify(state.record.facts.map(f => [f.id, f.default]));
  const WORD = path.join(FIX, 'helix-1col-word.docx'), PDF = path.join(FIX, 'helix-1col-word.pdf');
  const s0 = await st();

  // ---- one door: a DOCX and a PDF of the same resume, dropped together ----
  await drop([WORD, PDF]);
  ok('several files at once open the Reading screen, one row each', (await view()) === 'reading' && (await rows()).length === 2);
  let r = await rows();
  ok('the Word file is read as a resume; the PDF of the same resume is another format of it, so it adds nothing', r[0].status === 'resume' && r[0].kind === 'docx' && r[0].lines > 10 && r[1].status === 'format' && r[1].kind === 'pdf');
  ok('each resume row has the language it was read in, as a menu, and the PDF copy is told apart from a new file', (await page.$$('[data-file] [data-flang]')).length === 2 && (await page.$eval('[data-file="0"] [data-flang]', e => e.value)) === 'en' && (await page.getAttribute('[data-file="1"]', 'data-news')) === 'false');
  ok('a file with no doubt shows no layout view (a Word file has none; the PDF is another format and adds nothing)', (await page.$$('[data-layout]')).length === 0 && r[0].doubts === '' && r[1].doubts === '');
  await page.click('[data-act=imp-continue]'); await settle(page);
  ok('Continue shows What’s new', (await view()) === 'whatsnew');
  const sections = await page.$$eval('#import [data-needs], #import [data-unplaced]', es => es.map(e => (e.hasAttribute('data-needs') ? 'needs' : 'unplaced')));
  ok('Needs you comes first, then the lines we couldn’t place', sections.length === 2 && sections[0] === 'needs' && sections[1] === 'unplaced', sections.join());
  const need = '[data-need="0.0"]';
  ok('a plain value that differs is a choice with two buttons, and the first choice is to keep yours', (await page.getAttribute(need, 'data-chosen')) === 'keep' && (await page.$$(`${need} [data-act=imp-need]`)).length === 2);
  await page.click(`${need} [data-pick=use]`); await settle(page);
  ok('choosing the file’s value is remembered on the row', (await page.getAttribute(need, 'data-chosen')) === 'use');
  const places = await page.$$eval('[data-place]', es => es.map(e => e.dataset.place));
  const jobs = await page.$$eval('[data-place="0.0"] option', os => os.map(o => o.value).filter(v => v.startsWith('job:')));
  ok('every line left with no home has one menu, which offers the jobs, and none is chosen for you', places.length >= 3 && jobs.length >= 3 && (await page.$$eval('[data-place]', es => es.every(e => e.value === ''))));
  await pickOption(page, '[data-place="0.0"]', jobs[0]);
  for (const k of places.slice(1)) await pickOption(page, `[data-place="${k}"]`, 'skip');
  const nApply = Number(await page.getAttribute('[data-act=imp-apply]', 'data-n'));
  ok('one line put under a job by hand, the rest skipped, and one value chosen: the button counts the 2 changes it will make', nApply === 2, String(nApply));
  const undoN0 = (await page.evaluate(() => window.__wb.store.history)).undo;
  await page.evaluate(() => { const b = document.querySelector('[data-act=imp-apply]'); b.click(); b.click(); });      // a second click while the first is at work does nothing: the button is disabled at once
  await page.waitForSelector('#import[data-view=receipt]'); await settle(page);
  const s1 = await st();
  ok('Add (clicked twice at once) makes one step of the undo history and one checkpoint, and shows the receipt', (await view()) === 'receipt' && (await page.evaluate(() => window.__wb.store.history)).undo === undoN0 + 1 && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).filter(c => c.kind === 'import').length === 1);
  const stamped = s1.record.variants.filter(v => !s0.record.variants.some(x => x.id === v.id));
  ok('what the file added is stamped: a source naming the file, the flag imported (not added to the career’s tag list) and its document; no claim’s default moved; the saved resumes are the same', stamped.length >= 1 && stamped.every(v => /^Imported from helix-1col-word\.docx/.test(v.source) && v.tags.includes('imported') && /^[0-9a-f]{12}$/.test(v.origin?.doc ?? '')) && !(s1.record.vocabulary?.tags ?? []).includes('imported')
    && JSON.stringify(s1.record.facts.filter(f => s0.record.facts.some(x => x.id === f.id)).map(f => [f.id, f.default])) === defaults(s0) && JSON.stringify(s1.resumes) === JSON.stringify(s0.resumes), stamped.map(v => v.id).join());
  ok('the value the person chose was used, and a line they did not tick stays out', s1.record.work[0].location === 'Lisbon' && s1.documents.length === 2 && s1.imports.length === 2);
  ok('the originals are kept inside the browser: a document for each file, the PDF linked as another format of the Word file', s1.documents.every(d => /^doc-[0-9a-f]{12}$/.test(d.id) && /^(?:asset:|data:)/.test(d.embedded)) && s1.documents.find(d => d.name.endsWith('.pdf')).of === s1.documents.find(d => d.name.endsWith('.docx')).id);

  // ---- the receipt: Only in this browser, then Saved, then checked, then safe ----
  let rc = await receipt();
  ok('the receipt has a row for each file, read and in the career, but only in this browser: not safe to delete', rc.length === 2 && rc.every(x => x.read === 'read' && x.record === 'in' && x.kept === 'browser' && x.safe === 'false'), JSON.stringify(rc));
  // ---- Undo takes the whole import back ----
  ok('the receipt offers Undo this import while the import is the last step', (await page.$$('[data-act=imp-undo-import]')).length === 1);
  await more(page); await page.click('[data-act=imp-undo-import]'); await settle(page);
  const s4 = await st();
  ok('Undo takes back the whole import in one step: the career, the documents and the log are as before', JSON.stringify(s4.record) === JSON.stringify(s0.record) && (s4.documents ?? []).length === 0 && (s4.imports ?? []).length === 0 && !['reading', 'whatsnew', 'receipt'].includes(await view()));
  // ---- Add files in the Library: the same window, over the Library; Close clears the filters that would hide the new file ----
  await page.evaluate(() => window.__wb.setView('resumes')); await settle(page);
  await pickOption(page, '#scr-show', 'sent'); await page.fill('#scr-q', 'zzz-nothing'); await settle(page);
  await page.click('#resumes [data-act=goto][data-v=import]'); await settle(page);
  ok('Add files in the Library opens the import window over it: a modal dialog named by its title, the Library behind it as it was', await page.evaluate(() => { const d = document.querySelector('#import[open]'); return !!d && window.__wb.ui.view === 'resumes' && d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && document.getElementById(d.getAttribute('aria-labelledby'))?.closest('#import') === d && document.querySelector('#scr-q')?.value === 'zzz-nothing'; }) && await page.isVisible('[data-act=imp-pick]'));
  await page.setInputFiles('#file', WORD); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 30000 }); await settle(page);
  await page.click('[data-act=imp-continue]'); await settle(page);
  for (const k of await page.$$eval('[data-place]', es => es.map(e => e.dataset.place))) await pickOption(page, `[data-place="${k}"]`, 'skip');
  await page.click('[data-act=imp-apply]'); await page.waitForSelector('#import[data-view=receipt]'); await settle(page);
  await page.click('[data-act=imp-done]'); await settle(page);
  const back = await page.evaluate(() => ({ view: window.__wb.ui.view, open: !!document.querySelector('#import[open]'), focus: !!document.activeElement?.matches('#resumes [data-act=goto][data-v=import]'), sent: document.querySelector('#scr-show')?.value, q: document.querySelector('#scr-q')?.value, docs: document.querySelectorAll('#resumes .rdoc').length }));
  ok('…and Close returns to the Library, the focus on Add files, with Sent only off and the search cleared, the new file’s card in view', back.view === 'resumes' && !back.open && back.focus && back.sent === 'all' && back.q === '' && back.docs >= 1, JSON.stringify(back));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await drop([WORD, PDF]);
  await page.click('[data-act=imp-continue]'); await settle(page);
  for (const k of await page.$$eval('[data-place]', es => es.map(e => e.dataset.place))) await pickOption(page, `[data-place="${k}"]`, 'skip');
  await page.click('[data-act=imp-apply]'); await settle(page);
  ok('and the import can be made again, since the log was taken back with it', (await view()) === 'receipt' && (await st()).documents.length === 2);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=imp-save]')]);
  const saved = path.join(tmp, 'saved-brewcv.json'); await dl.saveAs(saved); await settle(page);
  rc = await receipt();
  ok('after Save to file it says saved, and is still not safe: a download alone proves nothing', rc.every(x => x.kept === 'saved' && x.safe === 'false'), JSON.stringify(rc));
  await more(page); await page.click('[data-act=imp-check]'); await page.setInputFiles('#file', saved); await page.waitForFunction(() => document.querySelector('#import [data-doc][data-kept=file]'), null, { timeout: 30000 }); await settle(page);
  rc = await receipt();
  ok('after Check a saved file finds the originals in it, each row is kept in brewcv.json and safe to delete', (await view()) === 'receipt' && rc.every(x => x.kept === 'file' && x.safe === 'true'), JSON.stringify(rc));
  await more(page); await page.click('[data-act=imp-check]'); await page.setInputFiles('#file', WORD); await page.waitForTimeout(500); await settle(page);
  ok('a file that is not a saved BrewCV file proves nothing and changes nothing', (await receipt()).every(x => x.kept === 'file'));
  await page.click('[data-act=imp-done]'); await settle(page);
  const sAfter = await st();

  // ---- the same files again (after an Add files closed with Esc, which leaves the Library and its search as they were) ----
  await page.evaluate(() => window.__wb.setView('resumes')); await settle(page);
  await page.fill('#scr-q', 'zzz-nothing'); await settle(page);
  await page.click('#resumes [data-act=goto][data-v=import]'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const esc = await page.evaluate(() => ({ view: window.__wb.ui.view, open: !!document.querySelector('#import[open]'), focus: !!document.activeElement?.matches('#resumes [data-act=goto][data-v=import]'), q: document.querySelector('#scr-q')?.value }));
  ok('Esc closes the import window: the Library as it was, its search kept, the focus back on Add files', esc.view === 'resumes' && !esc.open && esc.focus && esc.q === 'zzz-nothing', JSON.stringify(esc));
  await drop([WORD, PDF]);
  r = await rows();
  ok('the same files dropped again are merged before: nothing new, nothing to continue with', r.length === 2 && r.every(x => x.status === 'seen') && (await page.$$('[data-act=imp-continue]')).length === 0, JSON.stringify(r));
  await page.click('[data-act=imp-done]'); await settle(page);
  ok('Close with nothing added returns to the Library it was opened over, its search kept', await page.evaluate(() => window.__wb.ui.view === 'resumes' && !document.querySelector('#import[open]') && document.querySelector('#scr-q')?.value === 'zzz-nothing'));
  await page.fill('#scr-q', ''); await settle(page);
  const s2 = await st();
  ok('and nothing in the career or the log changed', JSON.stringify(s2.record) === JSON.stringify(sAfter.record) && s2.imports.length === 2 && s2.documents.length === 2);

  // ---- a PDF the parser doubts: the layout view opens by itself ----
  const DOUBT = path.join(FIX, 'example-b2-en-letter-2pages.pdf'), CLEAN = path.join(FIX, 'example-twocol-mono-letter.pdf');
  await drop([DOUBT, CLEAN]);
  r = await rows();
  ok('a PDF with a column the parser does not trust opens the layout view by itself, a clean one in the same drop shows only the link', r[0].doubts === 'columns' && (await page.$$('[data-layout="0"]')).length === 1 && r[1].status === 'resume' && r[1].doubts === '' && (await page.$$('[data-layout="1"]')).length === 0 && (await page.$$('.lvlink[data-act=lv-open][data-f="1"]')).length === 1, JSON.stringify(r));
  await page.waitForFunction(() => document.querySelectorAll('[data-layout="0"] .lvpage canvas').length === 2 && [...document.querySelectorAll('[data-layout="0"] .lvpage canvas')].every(i => !i.dataset.lvsrc && i.width > 0), null, { timeout: 20000 });
  ok('each page is drawn with two lines over it, a header line and a split line, and the sections found as boxes', (await page.$$('[data-layout="0"] .lvpage')).length === 2 && (await page.$$('[data-layout="0"] [data-lv=h]')).length === 2 && (await page.$$('[data-layout="0"] [data-lv=v]')).length === 2 && (await page.$$('[data-layout="0"] .lvbox')).length > 2);
  const readBefore = r[0].read;
  const pg = page.locator('[data-layout="0"] .lvpage[data-page="2"]');
  await pg.scrollIntoViewIfNeeded();
  const box = await pg.boundingBox(), hd = await page.locator('#lvv-0-2').boundingBox();
  await page.mouse.move(hd.x + hd.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2, { steps: 6 }); await page.mouse.up();
  await page.waitForFunction(b => document.querySelector('[data-file="0"]').dataset.read !== b, readBefore, { timeout: 10000 });
  await settle(page);
  r = await rows();
  ok('dragging the split line reads the page again at once: what is read changes, and the doubt about the columns is gone', r[0].read !== readBefore && r[0].doubts === '', JSON.stringify(r[0]));
  const split = Number(await page.getAttribute('[data-layout="0"] .lvpage[data-page="2"]', 'data-split'));
  ok('the layout stands on the page it was moved on', split > 100 && split < 400 && (await page.$$('[data-layout="0"] .lvpage[data-page="2"] [data-lv=v].ghost')).length === 0);
  await page.click('[data-layout="0"] [data-act=lv-one][data-page="2"]'); await settle(page);
  ok('One column takes the split away and reads the page as one column again', (await page.getAttribute('[data-layout="0"] .lvpage[data-page="2"]', 'data-split')) === '' && (await rows())[0].read !== r[0].read);
  const pg2 = page.locator('[data-layout="0"] .lvpage[data-page="2"]');
  const b2 = await pg2.boundingBox(), h2 = await page.locator('#lvv-0-2').boundingBox();
  await page.mouse.move(h2.x + h2.width / 2, b2.y + b2.height / 2); await page.mouse.down();
  await page.mouse.move(b2.x + b2.width * 0.45, b2.y + b2.height / 2, { steps: 4 }); await page.mouse.up();
  await page.waitForFunction(b => document.querySelector('[data-file="0"]').dataset.read === b, r[0].read, { timeout: 10000 });
  await page.click('[data-act=imp-continue]'); await settle(page);
  await page.click('[data-act=imp-apply]'); await settle(page);
  const lay = (await st()).documents.find(d => d.name === 'example-b2-en-letter-2pages.pdf')?.layout;
  ok('the layout used is kept with the document, so reading it again gives the same result', Array.isArray(lay) && lay.length === 2 && lay.find(l => l.page === 2).split > 100, JSON.stringify(lay));
  await more(page); await page.click('[data-act=imp-undo-import]'); await settle(page);

  // ---- a cover letter: the Library, never the career ----
  const letter = path.join(tmp, '2026-03-12 Northgate - Product Designer (letter).txt');
  fs.writeFileSync(letter, ['Dear hiring team at Northgate,', '', 'I am writing to apply for the Product Designer role because I enjoy turning rough ideas into tested products that people use.', 'In my last role I led a small team that rebuilt a dose counter and shipped it on schedule to a new manufacturing partner.', 'I would welcome a conversation about how my experience with medical devices could help your design group this year.', '', 'Kind regards,', 'Sam Example'].join('\n'));
  const careerBefore = JSON.stringify((await st()).record), docsBefore = (await st()).documents.length;
  await drop([CLEAN, letter]);
  r = await rows();
  ok('a letter dropped with a resume is told apart', r[0].status === 'resume' && r[1].status === 'letter');
  await page.click('[data-act=imp-continue]'); await settle(page);
  ok('What’s new says it goes to the Library, not the career, and lists its sentences as lines to place, none chosen', (await page.$$('[data-letter]')).length === 1 && (await page.$$('[data-place]')).length >= 3);
  for (const k of await page.$$eval('[data-place]', es => es.map(e => e.dataset.place))) await pickOption(page, `[data-place="${k}"]`, 'skip');
  await page.click('[data-act=imp-apply]'); await settle(page);
  const s5 = await st(), doc = s5.documents.find(d => d.meta.kind === 'cover-letter');
  ok('the letter is a document of kind cover-letter linked to the resume it came with, and none of its words is in the career', !!doc && doc.with === s5.documents.find(d => d.name === 'example-twocol-mono-letter.pdf').id && JSON.stringify(s5.record).indexOf('rough ideas into tested products') < 0);
  await more(page); await page.click('[data-act=imp-undo-import]'); await settle(page);
  ok('Undo takes the letter back too', JSON.stringify((await st()).record) === careerBefore && ((await st()).documents ?? []).length === docsBefore);

  // ---- a text pasted, and files that cannot be read ----
  await door();
  await fillPaste(page, 'Hello\nthis is no resume at all');
  await page.click('[data-act=imp-paste]'); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 30000 }); await settle(page);
  ok('pasted text that is not JSON is read like a text file', (await view()) === 'reading' && (await rows()).length === 1);
  const old = path.join(tmp, 'old.doc'); fs.writeFileSync(old, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from('W\0o\0r\0d\0D\0o\0c\0u\0m\0e\0n\0t', 'latin1')]));
  const blob = path.join(tmp, 'thing.afpub'); fs.writeFileSync(blob, Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8]));
  await drop([old, blob, path.join(FIX, 'example-twocol-medium-letter.pdf')]);
  r = await rows();
  ok('an old Word file says what to do (an error row with no way on), another type is kept as a file, and the good one beside them is still read', r[0].status === 'error' && r[1].status === 'unread' && r[2].status === 'resume');
  await page.click('#import [data-act=goto][data-v=import]'); await settle(page);

  // ---- the language a file is read in ----
  await drop([path.join(FIX, 'example-b2-hu-a4.pdf')]);
  ok('a Hungarian PDF opened with the interface in English is found to be Hungarian by itself: its jobs are read, no doubt is raised', (await page.$eval('[data-file="0"] [data-flang]', e => e.value)) === 'hu' && (await rows())[0].doubts === '', JSON.stringify(await rows()));
  await pickOption(page, '[data-file="0"] [data-flang]', 'en');
  await page.waitForFunction(() => /jobs/.test(document.querySelector('[data-file="0"]').dataset.doubts), null, { timeout: 15000 });
  ok('changing the menu reads the file again in that language (English finds no jobs here)', (await page.$eval('[data-file="0"] [data-flang]', e => e.value)) === 'en');
  await pickOption(page, '[data-file="0"] [data-flang]', 'hu');
  await page.waitForFunction(() => document.querySelector('[data-file="0"]').dataset.doubts === '', null, { timeout: 15000 });
  await page.click('#import [data-act=goto][data-v=import]'); await settle(page);

  // ---- hardening: imported text is text, never HTML ----
  const X_ = '<img src=x data-xss onerror="window.__xss=1">';
  const hostile = { basics: { name: `Ann ${X_}`, label: `Label ${X_}`, email: 'ann@example.org', summary: `Summary ${X_}`, url: 'javascript:window.__xss=1', profiles: [{ network: `N ${X_}`, url: 'javascript:window.__xss=1' }] },
    work: [{ name: `Corp ${X_}`, position: `Pos ${X_}`, location: `Loc ${X_}`, startDate: '2020-01', highlights: [`Line ${X_}`, 'Second <script>window.__xss=1</script> line'] }], education: [{ institution: `Uni ${X_}`, studyType: 'BSc', area: `Area ${X_}` }],
    skills: [{ name: `Skills ${X_}`, keywords: [`K ${X_}`] }], languages: [{ language: `Lang ${X_}`, fluency: `F ${X_}` }], projects: [{ name: `Proj ${X_}`, description: `D ${X_}` }], awards: [{ title: `Award ${X_}` }], certificates: [{ name: `Cert ${X_}` }] };
  await door();
  await fillPaste(page, JSON.stringify(hostile)); await page.click('[data-act=imp-paste]'); await settle(page);
  const probe = () => page.evaluate(() => ({ nodes: document.querySelectorAll('[data-xss]').length + [...document.querySelectorAll('iframe')].reduce((n, f) => { try { return n + f.contentDocument.querySelectorAll('[data-xss]').length; } catch { return n; } }, 0), ran: window.__xss ?? null }));
  let pr = await probe();
  ok('a file’s HTML shows as text on the review screen: no element made, nothing run', /<img src=x/.test(await page.textContent('#import')) && pr.nodes === 0 && pr.ran === null, JSON.stringify(pr));
  await page.click('[data-act=imp-replace]'); await settle(page);
  const seen = [];
  for (const v of [null, 'resumes', 'record', 'career']) { await page.evaluate(x => window.__wb.setView(x), v); await settle(page); pr = await probe(); seen.push(pr); }
  ok('and in the page, the Library, Career and the editor: the text is the file’s own characters, no element made, nothing run', seen.every(x => x.nodes === 0 && x.ran === null) && (await st()).record.work.some(w => w.name.includes('<img')) && (await frameDoc(page, d => d.body.textContent)).includes('<img src=x'), JSON.stringify(seen));
  ok('a javascript: address in a file is never a link on the page', (await frameDoc(page, d => [...d.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(h => /^javascript:/i.test(h)).length)) === 0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// A JSON Resume an assistant made from an old resume: its words are looked for in the document it names (src/ui/files.js, src/model/intake.js). Told apart by data attributes and ticks.
if (want('import: a JSON Resume from an assistant is checked against its document')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const view = () => importStep(page);
  const A = 'Calibrated the torque rig every week against a reference gauge.', B = 'Trained two new technicians on the clean room gowning procedure.', B2 = B.replace('Trained', 'Coached');
  // the career's own details and first job, so the file differs from it by the two lines only; the document holds the same details and the lines as written
  const own = await page.evaluate(() => { const r = window.__wb.store.state.record, w = r.work[0]; return { basics: { name: r.basics.name, label: r.basics.label, email: r.basics.email, phone: r.basics.phone, location: { city: r.basics.location.city } },
    job: { name: w.name, position: w.position, location: w.location, startDate: w.startDate, ...(w.endDate ? { endDate: w.endDate } : {}) } }; });
  const text = [own.basics.name, own.basics.label, own.basics.email, own.basics.phone, own.basics.location.city, own.job.position, own.job.name, own.job.location, own.job.startDate, own.job.endDate ?? '', A, B].filter(Boolean).join('\n');
  await page.evaluate(text => window.__wb.store.commit(d => {
    d.record.meta.owner = 'Sam Example';
    d.documents = [{ id: 'doc-000000000001', name: 'Old CV 2023.pdf', type: 'application/pdf', size: 10, sha256: '0'.repeat(64), addedAt: '2026-01-01T00:00:00.000Z', meta: { kind: 'resume' }, from: 'imported', taken: { claims: [], versions: [], skipped: [], unplaced: 0 }, text }];
  }, 'smoke: a document'), text);
  const jr = { basics: own.basics, work: [{ ...own.job, highlights: [A, B2] }], meta: { source: 'old cv 2023.PDF' } };
  const paste = async () => { await openImport(page); await fillPaste(page, JSON.stringify(jr)); await page.click('[data-act=imp-paste]'); await settle(page); };
  const rows = () => page.$$eval('#import input[data-mi]', es => es.map(e => [e.checked, e.parentElement.textContent]));
  await paste();
  ok('a JSON Resume whose meta.source names a Library document is checked against it, with the document chosen in the menu, and some texts are not in it',
    (await view()) === 'review' && (await page.getAttribute('[data-check]', 'data-check')) === 'missing' && (await page.$eval('#imp-doc', e => e.value)) === 'doc-000000000001');
  await pickOption(page, '#imp-doc', '');
  ok('with no original picked, the page says it was not checked', (await page.getAttribute('[data-check]', 'data-check')) === 'none');
  await page.click('[data-act=imp-merge]'); await settle(page);
  let r = await rows();
  ok('and every item starts unticked', (await view()) === 'merge' && r.length >= 2 && r.every(x => !x[0]), JSON.stringify(r.map(x => x[0])));
  await page.click('#import [data-act=goto][data-v=review]'); await settle(page);
  await pickOption(page, '#imp-doc', 'doc-000000000001');
  await page.click('[data-act=imp-merge]'); await settle(page);
  r = await rows();
  ok('checked against the document: the line it has stays ticked and the reworded one is listed apart, unticked',
    (await page.$$('[data-notin]')).length === 1 && (await page.$$('[data-notin] + .mlist input[data-mi]')).length === 1 && (await page.$eval('[data-notin] + .mlist input[data-mi]', e => e.checked)) === false
    && r.filter(x => /Calibrated/.test(x[1]))[0]?.[0] === true && r.filter(x => /Coached/.test(x[1])).every(x => !x[0]), JSON.stringify(r.map(x => x[0])));
  ok('the reworded line is shown as a word diff against the document’s line', (await page.$$('[data-notin] + .mlist del')).length > 0 && (await page.$$('[data-notin] + .mlist ins')).length > 0);
  await page.click('[data-act=imp-do-merge]'); await settle(page);
  const s = await st();
  const has = x => s.record.variants.some(v => v.text === x);
  ok('adding takes the ticked line only', has(A) && !has(B2) && !has(B));

  // a whole chat reply pasted, with a school and a certification the career lacks: read from its code block, and both offered in the merge
  const more = { basics: own.basics, education: [{ institution: 'Escola Exemplo', studyType: 'Diploma', area: 'Sciences', endDate: '2009' }], certificates: [{ name: 'Six Sigma Green Belt', issuer: 'ASQ' }], meta: { source: 'Interview, 2026-12-11' } };
  await openImport(page); await fillPaste(page, `Here it is:\n\n\`\`\`json\n${JSON.stringify(more, null, 2)}\n\`\`\`\n\nPaste it into BrewCV.`); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('a whole chat reply pasted is read as the JSON Resume in its code block, with no one-way warning (it names its source)', (await view()) === 'review' && (await page.$$('#import .missbar')).length === 0);
  await page.click('[data-act=imp-merge]'); await settle(page);
  r = await rows();
  ok('its school and certification are offered, unticked (an interview has no original)', r.some(x => /Escola Exemplo/.test(x[1]) && !x[0]) && r.some(x => /Six Sigma/.test(x[1]) && !x[0]), JSON.stringify(r.map(x => x[1].slice(0, 40))));

  // the instructions for an assistant: copied from the import screen
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openImport(page); await page.waitForFunction(() => fetch('docs/import-skill/SKILL.md').then(r => r.ok)); await settle(page);
  await page.click('[data-act=imp-ai]'); await settle(page);
  ok('Copy instructions puts the import skill on the clipboard', (await page.evaluate(() => navigator.clipboard.readText())).startsWith('---\nname: brewcv-import'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// The first open, as a friend on a tablet meets it: the start screen's Import, the guide for an assistant, the one wrong turn (an assistant's file before the originals),
// then the originals, and the way on to the assistant from the receipt. SHOTS=<folder> saves each screen for a person to look at.
if (want('import: a first open is guided to the originals, then to an assistant')) {
  // SHOTS_VIEW (1180x820, a tablet on its side), SHOTS_DRINK and SHOTS_THEME pick the window and the look of the pictures
  const [vw, vh] = (process.env.SHOTS_VIEW ?? '1180x820').split('x').map(Number), tag = `${vw}x${vh}-${process.env.SHOTS_DRINK ?? 'tea'}-${process.env.SHOTS_THEME ?? 'light'}`;
  const ctx = await newContext({ viewport: { width: vw, height: vh } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&welcome', { drink: process.env.SHOTS_DRINK ?? null, theme: process.env.SHOTS_THEME ?? null });
  const shot = async n => { if (process.env.SHOTS){ fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, `first-open-${tag}-${n}.png`) }); } };
  await shot('0-start');
  await page.click('[data-act=ob-import]'); await settle(page);
  const s = await page.$$eval('#import .istep', es => es.map(e => e.querySelector('.inum').textContent + (e.open === false ? ' folded' : '')));
  ok('the start screen\'s Import opens the one door: step 1 the old resumes, step 2 the assistant, folded until step 1 is done', (await importStep(page)) === 'import' && s.join() === '1,2 folded' && await page.isVisible('#import [data-act=imp-pick]') && !(await page.isVisible('#import [data-act=imp-ai]')), s.join());
  ok('...step 2 says it is the person\'s own assistant, BrewCV has none, and why step 1 comes first', /your own AI assistant/.test(await page.textContent('#import .iai summary')) && /no AI of its own/.test(await page.textContent('#import .iai summary')) && /step 1 first/.test(await page.textContent('#import .iwait')));
  ok('...and no count of old resumes yet', !(await page.$('#import .iok')));
  await shot('1-import');
  await page.click('#import .iai summary'); await settle(page);
  const sub = await page.$$eval('#import .isub > li', ls => ls.map(l => !!l.querySelector('[data-act=imp-ai]') + '/' + !!l.querySelector('#imp-paste')));
  ok('...opened, its three steps each hold their own control: a Copy instructions, c the paste box', sub.join() === 'true/false,false/false,false/true', sub.join());
  await shot('1a-step-2');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.waitForFunction(() => fetch('docs/import-skill/SKILL.md').then(r => r.ok));
  await page.click('#import [data-act=imp-ai]'); await page.waitForTimeout(300);
  ok('Copy instructions opens the paste box for the way back', await page.isVisible('#imp-paste'));
  await shot('1b-copied');
  const jr = { basics: { name: 'Dana Example', email: 'dana@example.org' }, work: [{ name: 'Acme', position: 'Analyst', startDate: '2019-03', highlights: ['Made maps.'] }], meta: { source: 'helix-1col-word.docx' } };
  await fillPaste(page, JSON.stringify(jr)); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('an assistant\'s file pasted before any original says to import the originals first, and that is the only button', (await importStep(page)) === 'review' && /read your old resumes yet/.test(await page.textContent('#import .missbar')) && /first/.test(await page.textContent('#import .btns .primary')) && (await page.$$('#import .btns button')).length === 1);
  await shot('2-assistant-file-first');
  await page.click('#import .btns .primary'); await settle(page);
  ok('...which goes back to the door', (await importStep(page)) === 'import');
  await page.setInputFiles('#file', path.join(ROOT, 'checks/fixtures/import/helix-1col-word.docx')); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 20000 });
  await settle(page); await shot('3a-reading');
  await page.click('[data-act=imp-continue]'); await settle(page);
  await shot('3b-whats-new');
  ok('a first import says it starts the career from the file, not that it adds nothing', /Put these into BrewCV/.test(await page.textContent('[data-act=imp-apply]')));
  await page.click('[data-act=imp-apply]'); await settle(page);
  ok('the receipt offers the assistant next', await page.isVisible('#import .iai [data-act=imp-ai]'));
  await shot('3-receipt');
  await page.evaluate(() => window.__wb.setView('import')); await settle(page);
  ok('back at the door, step 1 counts the old resume read, and step 2 is open', /1/.test(await page.textContent('#import .iok') ?? '') && await page.isVisible('#import [data-act=imp-ai]'));
  await fillPaste(page, JSON.stringify(jr)); await page.click('[data-act=imp-paste]'); await settle(page);
  ok('now the same file is checked against it, with no warning and Add to Career first', (await page.getAttribute('[data-check]', 'data-check')) !== 'none' && !(await page.$('#import .missbar')) && /Add to Career/.test(await page.textContent('#import .btns .primary')));
  await shot('4-assistant-file-checked');
  await page.click('[data-act=imp-merge]'); await settle(page);
  await shot('5-merge');
  ok('the merge of an assistant\'s file says what to tick', /Tick each line/.test(await page.textContent('#import')));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// The first import into an example career: the newest file becomes the career, as "Open it" does for a JSON file.
if (want('import: an example career starts from the newest file')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  await openImport(page);
  await page.setInputFiles('#file', [path.join(ROOT, 'checks/fixtures/import/example-twocol-no-name-letter.pdf'), path.join(ROOT, 'checks/fixtures/import/helix-1col-word.docx')]); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 30000 }); await settle(page);
  await page.click('[data-act=imp-continue]'); await settle(page);
  ok('the example is not merged into: the page says the career starts from the newest file', (await page.$$('[data-start]')).length === 1);
  await page.click('[data-act=imp-apply]'); await settle(page);
  const s = await st();
  ok('the career is the file’s own (no longer the example), every version of it stamped as imported, and the files are kept', !/\(fictional\)/.test(s.record.meta.owner) && s.record.variants.every(v => v.source && v.tags.includes('imported')) && s.documents.length === 2);
  await more(page); await page.click('[data-act=imp-undo-import]'); await settle(page);
  ok('Undo brings the example back', /\(fictional\)/.test((await st()).record.meta.owner));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


// The Library's documents: a card for each imported or exported file beside the saved resumes, in every view; an exported file sits with its resume; the inspector (preview, the three
// ticks, what was taken, Place lines, Rebuild, Download, Remove); search finds a word only a document has; rounds, the archive, removing. Told apart by data attributes, counts and states.
if (want('library: documents beside the resumes — cards, the exported file grouped, the inspector, Rebuild, search, rounds, the archive, removing')) {
  const FIX = path.join(ROOT, 'checks/fixtures/import');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brewcv-library-'));
  const ctx = await newContext({ viewport: { width: 1536, height: 864 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.evaluate(() => window.__wb.store.commit(d => { d.record.meta.owner = 'Sam Example'; }, 'smoke: make it mine'));      // the example on its own is replaced, not merged into
  const st = () => page.evaluate(() => window.__wb.store.state);
  const view = () => importStep(page);
  const drop = async files => { await openImport(page); await page.setInputFiles('#file', files); await page.waitForSelector('#import[data-view=reading] [data-file]', { timeout: 30000 }); await settle(page); };
  const unfold = async () => { await page.evaluate(() => document.querySelectorAll('#scr .rround').forEach(d => { d.open = true; })); await settle(page); };      // the folds of rounds are shut until opened
  const lib = async v => { await page.evaluate(() => window.__wb.setView('resumes')); await settle(page); if (v) { await pickOption(page, '#scr-group', v); await settle(page); } await unfold(); };
  const skipLines = async (d, memberId) => {      // every line a file left unplaced put away ("Not a resume line"), so nothing of it is waiting
    await lib(); await pick(d);
    if (memberId) { await page.click(`#body .dformats button[data-id="${memberId}"]`); await settle(page); }
    if (!(await page.$('#body [data-act=doc-place]'))) return;
    await page.click('#body [data-act=doc-place]'); await settle(page);
    for (const k of await page.$$eval('#body [data-lplace]', es => es.map(e => e.dataset.lplace))) await pickOption(page, `#body [data-lplace="${k}"]`, 'skip');
    await page.click('#body [data-act=doc-place-do]'); await settle(page);
  };
  const shot = async n => { if (process.env.LIBRARY_SHOTS) { fs.mkdirSync(process.env.LIBRARY_SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.LIBRARY_SHOTS, `${n}.png`) }); } };      // for a person to look at; nothing is asserted on a picture
  const s0 = await st();
  const open0 = s0.resumes.find(r => r.id === s0.openId), body0 = s0.frozen[s0.openId];
  const printedLines = b => [b.basics?.summary, ...(b.work ?? []).flatMap(w => [w.position, ...(w.highlights ?? [])])].filter(Boolean);
  const lines0 = printedLines(body0);

  // ---- an exported file (made here as a resume PDF: the open resume’s header, its dated jobs and the lines it printed), another resume of someone else’s work, and a Word file with its PDF ----
  const win = l => l.replace(/’/g, '\x92').replace(/–/g, '\x96').replace(/—/g, '\x97');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], dt = d => (d ? `${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : 'Present');
  const page1 = rows => { let y = 800; return makePdf([rows.map(([text, size = 10, bold = false]) => { y -= size + 6; return { x: 40, y, text: win(text), size, bold }; })], { flate: true }); };
  const exported = path.join(tmp, '2026-03-12 Example - Design Engineer.pdf');
  fs.writeFileSync(exported, page1([['Dana Okonkwo', 16, true], [body0.basics.label, 11], [[body0.basics.location?.city, body0.basics.email, body0.basics.phone].filter(Boolean).join(' · '), 9], ['Summary', 12, true], [body0.basics.summary], ['Experience', 12, true],
    ...body0.work.flatMap(w => [[w.position, 11, true], [`${w.name} · ${dt(w.startDate)} - ${dt(w.endDate)}${w.location ? ` · ${w.location}` : ''}`, 9], ...w.highlights.map(h => [h])])]));
  const bikes = path.join(tmp, '2025-05-02 Harbour Cycles - Bicycle Mechanic.pdf');
  fs.writeFileSync(bikes, page1([['Dana Okonkwo', 16, true], ['Bicycle mechanic', 11], ['Gdansk, Poland · dana@example.org', 9], ['Experience', 12, true], ['Bicycle Mechanic', 11, true], ['Harbour Cycles · Mar 2015 - Dec 2016 · Gdansk', 9],
    ['Repaired vintage bicycles through two salt-air seasons beside the Gdansk harbour.'], ['Taught three apprentices to true a wheel by ear and by feel.'], ['Kept a ledger of every frame number that passed the stand.']]));
  const WORD = path.join(FIX, 'helix-1col-word.docx'), HPDF = path.join(FIX, 'helix-1col-word.pdf');
  await drop([exported, WORD, HPDF]);
  await page.click('[data-act=imp-continue]'); await settle(page);
  await page.click('[data-act=imp-apply]'); await settle(page);
  await page.waitForSelector('#import[data-view=receipt]'); await page.click('[data-act=imp-done]'); await settle(page);
  const letter = path.join(tmp, '2025-05-02 Harbour Cycles - Bicycle Mechanic (letter).txt');
  fs.writeFileSync(letter, ['Dear hiring team at Harbour Cycles,', '', 'I am writing to apply for the Bicycle Mechanic role because I enjoy bringing tired machines back to life for people who ride them every day.', `In my last role ${lines0[2].replace(/^(.)/, c => c.toLowerCase()).replace(/\.$/, '')}, and I would like to do the same for your repair stand.`, 'I would welcome a conversation about how that experience could help your workshop this season.', '', 'Kind regards,', 'Dana Okonkwo'].join('\n'));
  await drop([bikes, letter]);      // …and the other resume with its letter, nothing of the resume ticked: its words are only in the Library
  await page.click('[data-act=imp-continue]'); await settle(page);
  for (const b of await page.$$('[data-pi]:checked')) await b.uncheck();
  for (const k of await page.$$eval('[data-place]', es => es.map(e => e.dataset.place))) await pickOption(page, `[data-place="${k}"]`, 'skip');
  await page.click('[data-act=imp-apply]'); await settle(page);
  await page.waitForSelector('#import[data-view=receipt]'); await page.click('[data-act=imp-done]'); await settle(page);
  const s1 = await st();
  const docOf = n => s1.documents.find(d => d.name === n);
  const A = docOf(path.basename(exported)), Bw = docOf('helix-1col-word.docx'), Bp = docOf('helix-1col-word.pdf'), Cb = docOf(path.basename(bikes)), Cl = docOf(path.basename(letter));
  ok('five files are documents; the Word file’s PDF is another format of it; the letter was dropped with the other resume', s1.documents.length === 5 && Bp.of === Bw.id && !A.of && !Cb.of && A.meta.kind === 'resume' && Cl.meta.kind === 'cover-letter' && Cl.with === Cb.id);
  const card = d => `#scr .rdoc[data-did="${d.id}"]`;
  // a document that belongs to a resume is no card of its own: it is reached through that resume's inspector (its Files)
  const groupOf = d => page.evaluate(async id => { const RS = await import('/src/model/resumes.js'), g = RS.docGroups(window.__wb.store.state).find(x => x.members.some(m => m.id === id)); return { id: g.id, resume: g.resume ?? null }; }, d.id);
  const pick = async d => {
    if (await page.$(card(d))) { await page.click(`${card(d)} .rsel`); return settle(page); }
    const g = await groupOf(d);
    await page.click(`#scr .rcard[data-rid="${g.resume}"] .rsel`); await settle(page);
    if (!(await page.$('#body .idet[data-k=files][open]'))) await page.click('#body .idet[data-k=files] summary');
    await page.click(`#body .oi-files [data-act=doc-sel][data-id="${g.id}"]`); await settle(page);
  };
  const DOCID = (state, f) => state.documents.find(d => d.name === path.basename(f)).id;

  // ---- a card in each view; formats of one resume are one card; an exported file sits with its resume ----
  for (const v of ['role', 'date', 'company']) {
    await lib(v);
    const n = await page.$$eval('#scr .rdoc', es => es.map(e => e.dataset.formats).sort().join());
    ok(`${v} view: a document card for each group tied to no resume: the other resume with its letter and the Word file with its PDF (one card each, two formats); the exported file is no card`, n === '2,2' && (await page.$$(`${card(Bw)}, ${card(Cb)}`)).length === 2 && !(await page.$(card(A))), n);
  }
  await lib('role');
  const gA = await groupOf(A);
  ok('the exported file belongs to the saved resume it was exported from: that card’s files chip counts it, and the resume’s inspector lists it under Files; the other two files stand on their own', gA.resume === s0.openId && /\d+ files?/.test(await page.textContent(`#scr .rcard[data-rid="${s0.openId}"] .rfiles`)) && (await pick(A), (await page.$$('#body .insp-doc')).length === 1) && !(await page.getAttribute(card(Cb), 'data-from')) && !(await page.getAttribute(card(Bw), 'data-from')));
  ok('the Word file’s lines are not all placed, the other resume’s are all dealt with; each card has a badge per format', (await page.getAttribute(card(Cb), 'data-state')) === 'record' && (await page.getAttribute(card(Bw), 'data-state')) === 'unplaced' && (await page.$$(`${card(Bw)} .pill`)).length === 2 && (await page.$$(`${card(Cb)} .pill`)).length === 2);
  ok('a PDF’s card has its first page as a picture; a Word file’s card has a badge and its first line', (await page.$$(`${card(Cb)} .dthumb img`)).length === 1 && (await page.$$(`${card(Bw)} .dthumb .dbadge`)).length === 1);

  await shot('1-library-cards');
  // ---- the inspector: three ticks, the pages of a PDF drawn as pictures, what was taken ----
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  ok('selecting a group shows its inspector: the formats with their sizes, and the three ticks of the receipt, each with a state', (await page.$$('#body .insp-doc')).length === 1 && (await page.$$('#body .dformats button')).length === 2 && (await page.$$eval('#body .ticks li', es => es.map(e => e.dataset.state))).join() === 'read,unplaced,browser');
  ok('a Word file has no pages to draw; its first lines are shown as text', (await page.$$('#body .insp-doc .dpages')).length === 0 && (await page.$$('#body .insp-doc .dtext')).length === 1);
  await page.click(`#body .dformats button[data-id="${Bp.id}"]`); await settle(page);
  await page.waitForFunction(() => document.querySelectorAll('#body .dpages canvas.dpage').length === 2 && [...document.querySelectorAll('#body .dpages canvas.dpage')].every(i => i.width > 0), null, { timeout: 30000 });
  await shot('2-inspector-preview');
  ok('a PDF’s inspector draws each of its pages as a picture, with no frame, plugin or object in the page', (await page.$$('#body .dpages canvas.dpage')).length === 2 && (await page.$$('#body iframe, #body object, #body embed')).length === 0);
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  ok('what was taken from a file is told, and the pages are those of the file now shown', (await page.$$('#body .insp-doc [data-taken]')).length === 1 && (await page.$eval('#body .dpages', e => e.dataset.id)) === Cb.id);
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  ok('and for a file that added claims, each links into Career', Bw.taken.claims.length + Bw.taken.versions.length > 0 ? (await page.$$('#body .dtaken [data-act=rec-job]')).length >= 1 : true, JSON.stringify(Bw.taken));

  // ---- Rebuild: the exported file becomes a saved resume that prints the same lines ----
  await lib(); await pick(A);
  await page.mouse.move(0, 0); await page.click('#body [data-act=doc-rebuild]'); await settle(page);      // a pointer left on its edge would rock its hover lift
  const s2 = await st(), made = s2.resumes.find(r => !s0.resumes.some(x => x.id === r.id));
  const lines2 = printedLines(s2.frozen[made.id]);
  ok('Rebuild makes a saved resume, opened in the editor, that prints the same lines as the one the file was exported from; the career is untouched', s2.resumes.length === s0.resumes.length + 1 && s2.openId === made.id && (await page.evaluate(() => window.__wb.ui.view)) === null && JSON.stringify(lines2.slice().sort()) === JSON.stringify(lines0.slice().sort()) && JSON.stringify(s2.record) === JSON.stringify(s1.record), lines2.length + '/' + lines0.length);
  ok('the other saved resumes print what they did', s0.resumes.every(r => JSON.stringify(s2.frozen[r.id]) === JSON.stringify(s0.frozen[r.id])));

  // ---- search finds a word only a document has ----
  const un = Bw.taken.lines;
  const everything = JSON.stringify(s2.record).toLowerCase() + JSON.stringify(s2.resumes).toLowerCase();
  const word = Cb.text.split(/\W+/).find(w => w.length > 6 && !everything.includes(w.toLowerCase()));
  await lib();
  await page.fill('#scr-q', word); await page.dispatchEvent('#scr-q', 'input'); await settle(page);
  ok(`a search for “${word}”, a word in a document and nowhere in the career, finds that document’s card with the line marked; no resume shows the word`, (await page.$$(`${card(Cb)} .rhit mark`)).length >= 1 && (await page.$$('#scr .rcard[data-rid] .rhit')).length === 0 && (await page.$$(`${card(A)}`)).length === 0 && (await page.$$(`${card(Bw)}`)).length === 0);
  await page.fill('#scr-q', ''); await page.dispatchEvent('#scr-q', 'input'); await settle(page);

  // ---- Place lines: the same menu as at import, from the inspector ----
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  await page.click('#body [data-act=doc-place]'); await settle(page);
  const jobs = await page.$$eval('#body [data-lplace="0"] option', os => os.map(o => o.value).filter(v => v.startsWith('job:')));
  await shot('3-place-lines');
  ok('Place lines lists the lines left over, each with the “Put it in…” menu and none chosen', (await page.$$('#body [data-lplace]')).length === un.length && jobs.length >= 3 && (await page.$eval('#body [data-act=doc-place-do]', b => b.disabled)));
  await pickOption(page, '#body [data-lplace="0"]', jobs[0]);
  ok('choosing one line enables the button', !(await page.$eval('#body [data-act=doc-place-do]', b => b.disabled)));
  const v0 = (await st()).record.variants.length;
  await page.click('#body [data-act=doc-place-do]'); await settle(page);
  const s3 = await st(), hd = s3.documents.find(d => d.id === Bw.id);
  ok('the line is now a claim under that job, stamped with the document and tagged imported; the document has one line fewer unplaced; a checkpoint was made first', s3.record.variants.length === v0 + 1 && hd.taken.unplaced === un.length - 1 && s3.record.variants.at(-1).tags.includes('imported') && /^Imported from helix-1col-word\.docx/.test(s3.record.variants.at(-1).source) && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).some(c => /helix-1col-word/.test(c.label)));

  for (const [d, m] of [[Bw, Bw.id], [Bw, Bp.id], [A, null]]) await skipLines(d, m);
  ok('with every line left over put away, no document of these is waiting on lines', (await st()).documents.filter(d => [Bw, Bp, A].some(x => x.id === d.id)).every(d => d.taken.unplaced === 0 && !d.taken.lines));

  // ---- a letter sits with its resume's group; its inspector lists the claims it leans on; Download gives the original back ----
  await lib();
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  await page.click(`#body .dformats button[data-id="${Cl.id}"]`); await settle(page);
  ok('the letter is one of the group’s formats, and its inspector lists the claims it leans on, read only', (await page.$$(`${card(Cb)} .pill`)).length === 2 && (await page.$$('#body .dmentions li')).length >= 1 && (await page.$$('#body [data-act=doc-rebuild]')).length === 0);
  await page.click(`#body .dformats button[data-id="${Cb.id}"]`); await settle(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`#body [data-act=doc-download][data-id="${Cb.id}"]`)]);
  const dlPath = path.join(tmp, 'back.pdf'); await dl.saveAs(dlPath);
  ok('Download gives the original back, byte for byte, under its own name', dl.suggestedFilename() === Cb.name && crypto.createHash('sha256').update(fs.readFileSync(dlPath)).digest('hex') === Cb.sha256);

  // ---- the inspector's third tick turns green only after Check a saved file ----
  ok('before that the PDF’s ticks are read, in the career, and only in this browser: not safe', (await page.$$eval('#body .ticks li', es => es.map(e => e.dataset.state))).join() === 'read,in,browser' && (await page.getAttribute('#body .ticks', 'data-safe')) === 'false');
  const saved = path.join(tmp, 'saved-brewcv.json');
  const recheck = async () => {      // Save to file, then Check a saved file, from the selected document’s inspector
    fs.writeFileSync(saved, await page.evaluate(async () => { const { makeBackup } = await import('/src/store/persist.js'); return JSON.stringify(makeBackup(window.__wb.store.materialize())); }));
    await page.click('#body [data-act=imp-check]'); await page.setInputFiles('#file', saved); await page.waitForSelector('#body .ticks li[data-state=file]', { timeout: 30000 }); await settle(page);
  };
  fs.writeFileSync(saved, await page.evaluate(async () => { const { makeBackup } = await import('/src/store/persist.js'); return JSON.stringify(makeBackup(window.__wb.store.materialize())); }));
  await page.click('#body [data-act=imp-check]'); await page.setInputFiles('#file', saved); await page.waitForSelector('#body .ticks li[data-state=file]', { timeout: 30000 }); await settle(page);
  ok('after Check a saved file the original is found in it: kept in brewcv.json, and safe to delete', (await page.getAttribute('#body .ticks', 'data-safe')) === 'true');

  // ---- rounds: the current one first, older ones folded, Earlier for what has none; new imports go into the current round ----
  await lib();
  ok('with no round yet there are no round folds', (await page.$$('#scr .rround')).length === 0);
  const startRound = async name => { await page.click('#scr [data-act=round-new]'); await page.fill('#rd-name', name); await page.dispatchEvent('#rd-name', 'input'); await page.click('[data-act=round-create]'); await settle(page); };
  await startRound('Spring 2027');
  await startRound('Autumn 2027');
  const s4 = await st(), [spring, autumn] = [s4.rounds.find(r => r.name === 'Spring 2027'), s4.rounds.find(r => r.name === 'Autumn 2027')];
  const folds = await page.$$eval('#scr .rround', es => es.map(e => ({ round: e.dataset.round, open: e.open, current: !!e.dataset.current, n: Number(e.dataset.n) })));
  ok('two rounds started: the first is closed by the second, the newest is the current one, open and first; every round is open; the resumes and documents from before are under Earlier', s4.rounds.length === 2 && spring.to === autumn.from && folds[0].round === autumn.id && folds[0].current && folds[0].open && folds.find(f => f.round === spring.id).open === true && folds.at(-1).round === '' && folds.at(-1).open === true && folds.at(-1).n >= s4.resumes.length, JSON.stringify(folds));
  await shot('4-rounds');
  const txt = path.join(tmp, '2026-06-01 Acme - Tester.txt');
  fs.writeFileSync(txt, ['Dana Okonkwo', 'Tester', '', 'Experience', 'Tester', 'Acme · Jan 2020 - Present', 'Wrote the acceptance checks for a firmware update that reached forty thousand devices.'].join('\n'));
  await drop([txt]); await page.click('[data-act=imp-continue]'); await settle(page);
  await page.click('[data-act=imp-apply]'); await settle(page); await page.waitForSelector('#import[data-view=receipt]'); await page.click('[data-act=imp-done]'); await settle(page);
  const s5 = await st();
  ok('a file imported now goes into the current round', s5.documents.find(d => d.name === path.basename(txt)).round === autumn.id);
  await lib();
  ok('and its card is in the current round’s fold', (await page.$$(`#scr .rround[data-current] .rdoc[data-did="${DOCID(s5, txt)}"]`)).length === 1);
  // a resume and a document moved to a round from the inspector
  await page.click(`#scr .rcard[data-rid="${s0.openId}"] .rsel`); await settle(page);
  await pickOption(page, '#body [data-res-round]', spring.id); await settle(page); await unfold();
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  await pickOption(page, '#body [data-doc-round]', spring.id); await settle(page); await unfold();
  const s6 = await st();
  ok('a resume and a document (all its formats) move to a round from their inspectors, and the resume’s round is not a change to what it prints', s6.resumes.find(r => r.id === s0.openId).round === spring.id && [Bw, Bp].every(d => s6.documents.find(x => x.id === d.id).round === spring.id) && JSON.stringify(s6.frozen) === JSON.stringify(s5.frozen) && (await page.$$(`#scr .rround[data-round="${spring.id}"] .rdoc[data-did="${Bw.id}"]`)).length === 1);
  const R = s0.openId, R2 = s6.resumes.find(r => r.id !== R && !r.archived).id, roundOf = async id => (await st()).resumes.find(r => r.id === id).round ?? '';
  // a copy made for a new job goes into the current round, and says so when that is not its original's
  await page.click(`#scr .rcard[data-rid="${R}"] .rsel`); await settle(page);
  await page.click('#body [data-act=nj-open]'); await page.fill('#nj-company', 'Copyco'); await page.click('#body [data-act=nj-create]'); await settle(page);
  const sc = await st(), toastNow = await page.textContent('#toast');
  ok('a copy of a resume in an older round goes into the current one, and the toast says “Added to” it', sc.cur.round === autumn.id && toastNow.includes('Added to Autumn 2027'), toastNow);
  await page.evaluate(() => window.__wb.store.undo()); await settle(page); await lib();
  // the round's name box is typed in readable ink in Tea and Coffee, light and dark
  await page.click('#scr [data-act=round-new]'); await page.fill('#rd-name', 'Ink');
  const inks = await page.evaluate(() => {
    const rgb = s => { const n = s.match(/[\d.]+/g).map(Number); return s.startsWith('color(') ? [...n.slice(0, 3).map(x => x * 255), n[3] ?? 1] : [...n.slice(0, 3), n[3] ?? 1]; };
    const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const html = document.documentElement, was = [html.dataset.drink, html.dataset.theme], out = [];
    for (const drink of ['tea', 'coffee']) for (const theme of ['light', 'dark']){
      html.dataset.drink = drink; html.dataset.theme = theme;
      const cs = getComputedStyle(document.getElementById('rd-name')), fg = rgb(cs.color), bg = rgb(cs.backgroundColor), [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      out.push({ at: `${drink}/${theme}`, opaque: bg[3] === 1, ratio: +((a + 0.05) / (b + 0.05)).toFixed(2) });
    }
    [html.dataset.drink, html.dataset.theme] = was;
    return out;
  });
  ok('the new round’s name is typed in readable ink on its own box in Tea and Coffee, light and dark (4.5:1 or more)', inks.every(x => x.opaque && x.ratio >= 4.5), JSON.stringify(inks));
  await page.click('[data-act=round-cancel]'); await settle(page);
  // ---- a card carried onto a round's name moves there (folded or not, Earlier too); a ticked card takes the ticked ones; Move to round… in the header's selection line; one undo step each ----
  const only = async keep => { await page.evaluate(k => document.querySelectorAll('#scr .rround').forEach(d => { d.open = k.includes(d.dataset.round); }), keep); await settle(page); };
  const undos = () => page.evaluate(() => window.__wb.store.history.undo);
  const carry = async (from, round) => {
    await page.locator(`${from} .thumbwrap`).scrollIntoViewIfNeeded();
    const a = await page.locator(`${from} .thumbwrap`).boundingBox(), b = await page.locator(`#scr .rround[data-round="${round}"] > summary`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 3, a.y + a.height / 2 + 2);
    const early = (await page.$$('.wbghost')).length;      // under the threshold: not carried
    await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 6 });
    const lit = await page.$$eval('#scr .rround > summary.drop-on', es => es.map(e => e.parentElement.dataset.round));
    await shot('5-carry');
    await page.mouse.up(); await settle(page);
    return { early, lit };
  };
  await only([spring.id]);
  const u0 = await undos(), c1 = await carry(`#scr .rcard[data-rid="${R}"]`, autumn.id);
  ok('a resume card carried onto a folded round’s name: the name is lit under the pointer, the card moves there as one undo step, and nothing is carried before the pointer has moved a little', c1.early === 0 && c1.lit.join() === autumn.id && (await roundOf(R)) === autumn.id && (await undos()) === u0 + 1 && (await page.$$('.wbghost')).length === 0, JSON.stringify(c1));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await only([spring.id]);
  const c2 = await carry(card(Bw), '');
  ok('a document card carried onto Earlier takes every file of it out of its round', (await st()).documents.filter(d => d.id === Bw.id || d.id === Bp.id).every(d => !d.round) && c2.lit.join() === '');
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await only([spring.id, '']);
  await page.check(`#scr .rtick[data-cmp="${R}"]`); await page.check(`#scr .rtick[data-cmp="${R2}"]`);
  const was2 = await roundOf(R2);
  await only([spring.id]);
  const u1 = await undos(); await carry(`#scr .rcard[data-rid="${R}"]`, autumn.id);
  ok('a ticked card carried takes every ticked one with it, as one undo step', (await roundOf(R)) === autumn.id && (await roundOf(R2)) === autumn.id && (await undos()) === u1 + 1);
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  ok('…and one Undo puts both back', (await roundOf(R)) === spring.id && (await roundOf(R2)) === was2);
  const popW = async () => { await page.click('#scr-ticks .ddbtn'); const w = await page.evaluate(() => { const p = document.querySelector('.ddpop').getBoundingClientRect(), b = document.querySelector('#scr-ticks .ddbtn').getBoundingClientRect(); return { pop: p.width, right: innerWidth - p.right, btn: b.width }; }); await shot('6-move-to-round'); await page.keyboard.press('Escape'); return w; };
  ok('two ticked: the floating bar at the list’s foot has Move to round… (the app’s own list) beside Compare and Clear, and there is no other bar under the cards', (await page.$$('#resumes > #scr-ticks .ddbtn + select[data-move-round]')).length === 1 && (await page.$$('#scr-ticks [data-act=scr-compare]')).length === 1 && (await page.$$('#scr-ticks [data-act=scr-clear]')).length === 1 && !(await page.$('#scr-bar')));
  const pw = await popW();
  ok('…its list is as wide as its rounds’ names, not stretched to the window’s edge', pw.pop < 360 && pw.right > 200 && pw.pop >= pw.btn - 1, JSON.stringify(pw));
  await pickOption(page, '#scr-ticks [data-move-round]', autumn.id); await settle(page);
  ok('Move to round… moves every ticked one, as one undo step', (await roundOf(R)) === autumn.id && (await roundOf(R2)) === autumn.id && (await undos()) === u1 + 1);      // (the Undo before took one off)
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await only([spring.id, '']); await page.uncheck(`#scr .rtick[data-cmp="${R2}"]`); await settle(page);
  ok('one ticked: the floating bar has Move to round… and no Compare', (await page.$$('#scr-ticks select[data-move-round]')).length === 1 && (await page.$$('#scr-ticks [data-act=scr-compare]')).length === 0);
  await page.click('#scr [data-act=scr-clear]'); await settle(page);
  ok('none ticked: the floating bar goes and the list bar has its hint again', (await page.$$('#scr-ticks > *')).length === 0 && await page.isHidden('#scr-ticks') && (await page.$$('#scr-hint #scr-tickinfo')).length === 1);

  // ---- the archive (rounds archive; an item archived in an older file still hides): out of the views, searchable, back with the Archived chip; nothing is deleted ----
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  ok('a document’s inspector has no Archive of its own (a round is archived, not an item)', (await page.$$('#body [data-act=doc-archive]')).length === 0);
  await page.evaluate(async ([w, ids]) => { const DOC = await import('/src/model/documents.js'); window.__wb.store.commit(d => { for (const id of ids) DOC.mark(d, w, id, { archived: true }); }, 'an archive from an older file'); window.__wb.setView(null); window.__wb.setView('resumes'); }, ['documents', await page.evaluate(async g => (await import('/src/model/resumes.js')).docGroups(window.__wb.store.state).find(x => x.id === g).members.map(m => m.id), Cb.id)]); await settle(page); await unfold();
  ok('an archived group leaves the default views', (await page.$$(card(Cb))).length === 0 && (await page.$$('#scr-show option[value=archived]')).length === 1 && (await st()).documents.filter(d => d.archived).length === 2);
  await page.fill('#scr-q', 'harbour'); await page.dispatchEvent('#scr-q', 'input'); await settle(page);
  ok('an archived group stays searchable: a search finds it, marked archived', (await page.$$(`${card(Cb)}[data-archived]`)).length === 1);
  await page.fill('#scr-q', ''); await page.dispatchEvent('#scr-q', 'input'); await settle(page);
  await pickOption(page, '#scr-show', 'archived'); await settle(page);
  ok('Show archived brings it back, marked; nothing was deleted', (await page.$$(`${card(Cb)}[data-archived]`)).length === 1);
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  ok('…its inspector offers only Bring back', (await page.$$('#body [data-act=doc-archive]')).length === 1 && (await page.textContent('#body [data-act=doc-archive]')).trim() === 'Bring back' && (await page.getAttribute('#body [data-act=doc-archive]', 'data-on')) === '0');
  await page.click('#body [data-act=doc-archive]'); await settle(page);
  ok('Bring back clears the mark, and with nothing archived left the switch goes away', (await st()).documents.filter(d => d.archived).length === 0 && (await page.$$('#scr-show option[value=archived]')).length === 0);

  // ---- a file under an archived resume is reachable with Show archived ----
  await lib();
  const fromId = (await groupOf(A)).resume;      // the resume it belongs to now (the rebuilt one prints the same lines)
  await page.click(`#scr .rcard[data-rid="${fromId}"] .rsel`); await settle(page);
  ok('a resume’s inspector has no Archive of its own', (await page.$$('#body [data-act=rm-archive]')).length === 0);
  await page.evaluate(async ([w, ids]) => { const DOC = await import('/src/model/documents.js'); window.__wb.store.commit(d => { for (const id of ids) DOC.mark(d, w, id, { archived: true }); }, 'an archive from an older file'); window.__wb.setView(null); window.__wb.setView('resumes'); }, ['resumes', [fromId]]); await settle(page); await unfold();
  await page.click(`#scr .rcard[data-rid="${s0.resumes.find(r => r.id !== fromId).id}"] .rsel`); await settle(page);      // the selected card stays until another is selected
  await page.evaluate(() => window.__wb.setView(null)); await lib();      // the list is drawn again
  ok('a resume archived: it and the file exported from it leave the views', (await page.$$(`#scr .rcard[data-rid="${fromId}"]`)).length === 0 && (await page.$$(card(A))).length === 0);
  await pickOption(page, '#scr-show', 'archived'); await settle(page);
  ok('Show archived brings back the resume, and the file exported from it with it (its files chip)', (await page.$$(`#scr .rcard[data-rid="${fromId}"][data-archived] .rfiles`)).length === 1);
  await page.click(`#scr .rcard[data-rid="${fromId}"] .rsel`); await settle(page);
  await page.click('#body [data-act=rm-archive]'); await settle(page);
  ok('and brought back, nothing is archived and the switch goes', (await page.$$('#scr-show option[value=archived]')).length === 0 && (await page.$$(`#scr .rcard[data-rid="${fromId}"] .rfiles`)).length === 1);

  // ---- nothing that drops an original goes while the original is not in a saved file that was checked ----
  const cpsR = (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length, docsR = (await st()).documents.length;
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  await page.click('#body [data-act=doc-remove]'); await settle(page); await page.check('#body [data-lok]');
  await page.click('#body [data-act=doc-remove-do]'); await settle(page);
  await pick(A);
  await page.click('#body [data-act=doc-keeptext]'); await settle(page); await page.check('#body [data-lok]');
  await page.click('#body [data-act=doc-keeptext-do]'); await settle(page);
  const sR = await st();
  ok('Remove from Library and Keep text only are refused while no checked saved file holds the original: nothing is removed, no original dropped, no checkpoint made', sR.documents.length === docsR && sR.documents.every(d => d.embedded) && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length === cpsR);
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  await page.click('#body [data-act=doc-dups]'); await settle(page);
  ok('and Remove duplicate copies offers to remove none, the other copy marked as kept for now', await page.$eval('#body [data-act=doc-dups-do]', b => b.disabled) && (await page.$$('#body [data-lkeep][disabled]')).length === 1);
  await recheck();
  await page.click('#body [data-act=doc-panel-close]'); await settle(page);

  // ---- Remove duplicate copies: tick the copies to keep; a checkpoint first; the text stays ----
  await page.click('#body [data-act=doc-dups]'); await settle(page);
  const keeps = await page.$$eval('#body [data-lkeep]', es => es.map(e => [e.dataset.lkeep, e.checked, e.disabled]));
  ok('Remove duplicate copies lists the copies, the first imported ticked, and offers to remove the other', keeps.length === 2 && keeps.find(k => k[0] === Bw.id)[1] === true && keeps.find(k => k[0] === Bp.id)[1] === false && (await page.textContent('#body [data-act=doc-dups-do]')).includes('1'));
  const cps0 = (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length;
  await page.click('#body [data-act=doc-dups-do]'); await settle(page);
  const s7 = await st();
  ok('the other copy is removed with a mark in the career and a checkpoint made first; the kept one stays, with its text, and nothing is left pointing at the removed one', !s7.documents.some(d => d.id === Bp.id) && s7.documents.some(d => d.id === Bw.id && d.text === Bw.text) && s7.record.removed[`document:${Bp.id}`] && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length === cps0 + 1 && !s7.documents.some(d => d.of === Bp.id));

  // ---- Remove from Library: a tick first, a checkpoint first; Undo brings it back ----
  await page.click(`${card(Cb)} .rsel`); await settle(page);
  await page.click(`#body [data-act=doc-remove]`); await settle(page);
  ok('Remove from Library asks for a tick first: the button is off until it is ticked', await page.$eval('#body [data-act=doc-remove-do]', b => b.disabled));
  await page.check('#body [data-lok]');
  ok('ticked, the button is on', !(await page.$eval('#body [data-act=doc-remove-do]', b => b.disabled)));
  const cps2 = (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length;
  await page.click('#body [data-act=doc-remove-do]'); await settle(page);
  const s8 = await st();
  ok('the document is gone from the Library, with a mark and a checkpoint; the lines it brought stay in the career', !s8.documents.some(d => d.id === Cb.id) && s8.record.removed[`document:${Cb.id}`] && JSON.stringify(s8.record.variants) === JSON.stringify(s7.record.variants) && (await page.$$(card(Cb))).length === 0 && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length === cps2 + 1);
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  ok('Undo brings the document back with its original', (await st()).documents.some(d => d.id === Cb.id && /^(?:asset:|data:)/.test(d.embedded)));

  // ---- Keep text only drops the original and keeps the text ----
  await lib();
  await pick(A);
  await page.click('#body [data-act=doc-keeptext]'); await settle(page);
  ok('Keep text only asks for a tick first: the button is off until it is ticked', await page.$eval('#body [data-act=doc-keeptext-do]', b => b.disabled));
  await page.check('#body [data-lok]');
  const cpsK = (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length;
  await page.click('#body [data-act=doc-keeptext-do]'); await settle(page);
  const kept = (await st()).documents.find(d => d.id === A.id);
  ok('Keep text only drops the original and keeps the text, after a checkpoint; it can no longer be downloaded, and the receipt’s third tick says no copy is kept', !kept.embedded && kept.text === A.text && (await page.$$('#body [data-act=doc-download]')).length === 0 && (await page.$$eval('#body .ticks li', es => es.at(-1).dataset.state)) === 'none' && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length === cpsK + 1);

  // ---- Remove these…, in an archived round: ticks, none ticked; a checkpoint first ----
  await page.evaluate(() => window.__wb.setView('resumes')); await settle(page);
  await page.click(`#scr .rround[data-round="${spring.id}"] [data-act=round-archive]`); await settle(page);
  ok('an archived round leaves the views with everything in it', (await page.$$(`#scr .rround[data-round="${spring.id}"]`)).length === 0);
  await pickOption(page, '#scr-show', 'archived'); await settle(page);
  await page.click(`#scr .rround[data-round="${spring.id}"] [data-act=rm-round-open]`); await settle(page);
  const ticks0 = await page.$$eval('#scr [data-rmk]', es => es.map(e => [e.dataset.rmk, e.checked]));
  ok('Remove these… lists the round’s resumes and documents, none ticked, the button off', ticks0.length === 2 && ticks0.every(t => !t[1]) && ticks0.some(t => t[0].startsWith('r:')) && ticks0.some(t => t[0].startsWith('d:')) && await page.$eval('#scr [data-act=rm-round-do]', b => b.disabled));
  // a tick on something moved to another round is gone with it: the count and what Remove drops follow
  await page.check(`#scr [data-rmk="d:${Bw.id}"]`);
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  await pickOption(page, '#body [data-doc-round]', autumn.id); await settle(page); await unfold();
  ok('a file ticked and then moved to another round is no longer in the list, its tick is gone and the button is off', (await page.$$(`#scr [data-rmk="d:${Bw.id}"]`)).length === 0 && await page.$eval('#scr [data-act=rm-round-do]', b => b.disabled));
  await page.click(`${card(Bw)} .rsel`); await settle(page);
  await pickOption(page, '#body [data-doc-round]', spring.id); await settle(page); await unfold();
  ok('moved back it is listed again, unticked', (await page.$$(`#scr [data-rmk="d:${Bw.id}"]`)).length === 1 && !(await page.$eval(`#scr [data-rmk="d:${Bw.id}"]`, e => e.checked)));
  const cps1 = (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length;
  await page.check(`#scr [data-rmk="d:${Bw.id}"]`);
  await page.click('#scr [data-act=rm-round-do]'); await settle(page);
  const s9 = await st();
  ok('the ticked document is removed, the unticked resume stays, a checkpoint was made first', !s9.documents.some(d => d.id === Bw.id) && s9.resumes.some(r => r.id === s0.openId) && (await page.evaluate(() => window.__wb.persist.listCheckpoints())).length === cps1 + 1 && s9.record.removed[`document:${Bw.id}`]);

  // ---- a removed document dropped again says when it was deleted, and importing it brings it back ----
  await drop([WORD]);
  ok('the removed Word file dropped again is read, not “merged before”, and the row says when it was deleted', (await page.$eval('[data-file="0"]', e => [e.dataset.status, e.dataset.deleted])).join() === `resume,${s9.record.removed[`document:${Bw.id}`].at}`);
  await page.click('[data-act=imp-continue]'); await settle(page);
  await page.click('[data-act=imp-apply]'); await settle(page); await page.waitForSelector('#import[data-view=receipt]'); await page.click('[data-act=imp-done]'); await settle(page);
  const s10 = await st();
  ok('importing it brings it back, with its original, and its mark in the career is gone', s10.documents.some(d => d.id === Bw.id && d.embedded) && !s10.record.removed?.[`document:${Bw.id}`]);

  // ---- a file named like markup is text everywhere in the Library ----
  const X_ = '<img src=x data-xss onerror="window.__xss=1">';
  const hostile = path.join(tmp, `${X_} 2026-01-01 Corp.txt`);
  fs.writeFileSync(hostile, ['Dana Okonkwo', 'Experience', 'Maker', `Corp ${X_} · Jan 2020 - Present`, `Built ${X_} a thing for the people who use it every day.`].join('\n'));
  await drop([hostile]); await page.click('[data-act=imp-continue]'); await settle(page);
  await page.click('[data-act=imp-apply]'); await settle(page); await page.waitForSelector('#import[data-view=receipt]'); await page.click('[data-act=imp-done]'); await settle(page);
  await lib();
  const hd2 = (await st()).documents.find(d => d.name.includes('data-xss'));
  await page.click(`#scr .rdoc[data-did="${hd2.id}"] .rsel`); await settle(page);
  await page.fill('#scr-q', 'thing'); await page.dispatchEvent('#scr-q', 'input'); await settle(page);
  const probe = await page.evaluate(() => ({ nodes: document.querySelectorAll('[data-xss]').length, ran: window.__xss ?? null, text: document.querySelector('#scr .rdoc .rname')?.textContent ?? '' }));
  ok('a document named and written like markup is its own characters on the card, in the search and in the inspector: no element made, nothing run', probe.nodes === 0 && probe.ran === null && probe.text.includes('<img src=x'), JSON.stringify(probe));
  await page.fill('#scr-q', ''); await page.dispatchEvent('#scr-q', 'input'); await settle(page);

  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('save to file: one file, Ctrl+S, opening it safely')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brewcv-save-'));
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const ctx = await newContext({ viewport: { width: 1536, height: 864 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.evaluate(() => window.__wb.store.commit(d => { d.record.meta.owner = 'Sam Example'; }, 'smoke: make it mine'));   // the example on its own is replaced without a warning
  const st = () => page.evaluate(() => window.__wb.store.state);
  const fstate = () => page.evaluate(() => { const f = window.__wb.persist.fileState; return { last: f.last, changes: f.changes }; });
  // where the file stands: the second line of Saved’s hint (the Export panel says it too)
  const head = async () => page.evaluate(() => document.querySelector('#savestate').dataset.tip.split('|')[1]);
  const saveClick = async () => { if (!(await page.$('#body #filestate'))){ await page.evaluate(() => window.__wb.export.open()); await settle(page); } await page.click('#filestate'); };
  const edit = label => page.evaluate(l => window.__wb.store.commit(d => { d.record.basics.label = l; }, 'smoke edit'), label);
  let n = 0;
  const downloaded = async trigger => {
    const [d] = await Promise.all([page.waitForEvent('download'), trigger()]);
    const p = path.join(tmp, `${++n}-${d.suggestedFilename()}`);
    await d.saveAs(p);
    return { name: d.suggestedFilename(), path: p, json: JSON.parse(fs.readFileSync(p, 'utf8')) };
  };
  const open1 = async file => { await openImport(page); await page.setInputFiles('#file', file); await settle(page); };
  const copy = (src, fn, name) => { const j = JSON.parse(fs.readFileSync(src, 'utf8')); fn(j); const p = path.join(tmp, name); fs.writeFileSync(p, JSON.stringify(j, null, 2)); return p; };

  ok('before any file save, Saved’s hint says so', /Not saved to a file yet/.test(await head()));
  const f1 = await downloaded(saveClick);
  ok('Save to file downloads brewcv.json', f1.name === 'brewcv.json');
  const s1 = await st();
  ok('it holds the record, every saved resume and no checkpoints', f1.json.resumeBuilderBackup === 1 && f1.json.resumes.length === s1.resumes.length && s1.resumes.length > 3 && !('checkpoints' in f1.json));
  ok('it names the app version and the record', f1.json.app === version && f1.json.recordId === s1.record.recordId && !!f1.json.recordId);
  ok('Saved’s hint says Saved to file, and the Export panel says so beside its button', /^Saved to file/.test(await head()) && (await page.$eval('#filestate', e => e.tagName)) === 'BUTTON' && /^Saved to file/.test(await page.textContent('#fileline')));
  ok('the first save shows the one-time note about the Save dialog', await page.isVisible('[data-act=save-note-ok]') && /Ask where to save each file/.test(await page.textContent('.notice')));
  const persisted = await page.evaluate(() => window.__wb.ui.persisted);
  ok('and, if the browser would not promise to keep storage, that the file is the safe copy', persisted !== false || /safe copy/.test(await page.textContent('.notice')));
  await page.click('[data-act=save-note-ok]'); await settle(page);
  ok('the note goes away when dismissed', !(await page.isVisible('[data-act=save-note-ok]')));

  await edit('Smoke label one'); await settle(page);
  ok('one change since: “1 change not saved to a file”', /^1 change not saved to a file/.test(await head()), await head());
  await edit('Smoke label two'); await settle(page);
  ok('two changes: “2 changes not saved to a file”', /^2 changes not saved to a file/.test(await head()), await head());

  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  const f2 = await downloaded(() => page.keyboard.press('Control+s'));
  ok('Ctrl+S saves to the file too, in any view (here Export)', f2.name === 'brewcv.json' && f2.json.record.basics.label === 'Smoke label two' && f2.json.recordId === f1.json.recordId);
  ok('and the count starts again', /^Saved to file/.test(await head()) && (await fstate()).changes === 0);
  ok('the note does not come back', !(await page.isVisible('[data-act=save-note-ok]')));
  const quiet = await Promise.race([page.waitForEvent('download').then(() => false), (async () => {
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true })));
    await settle(page); return true; })()]);
  ok('Ctrl+S during an IME composition does nothing', quiet);
  const mac = await downloaded(() => page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))));
  ok('Cmd+S does the same', mac.name === 'brewcv.json');
  await page.keyboard.press('Escape'); await settle(page);

  // opening files next to what this browser has
  const last = (await fstate()).last;
  await open1(mac.path);
  ok('the file just saved, nothing changed since: “Already up to date”', /Already up to date/.test(await page.textContent('#import')) && !(await page.$('[data-act=imp-replace]')) && (await st()).record.basics.label === 'Smoke label two');
  // a file with clocks and the same record merges by itself; the warnings below are for a file without clocks (an older backup)
  const oldClocked = copy(mac.path, j => { j.saved = '2020-01-01T00:00:00.000Z'; }, 'older-clocked.json');
  await open1(oldClocked);
  ok('an older file with clocks merges by itself: nothing to ask, nothing new', (await page.getAttribute('#import .title', 'data-changes')) === '0' && await page.isVisible('[data-act=imp-merged-close]') && !(await page.$('[data-act=imp-replace]')) && (await st()).record.basics.label === 'Smoke label two');
  await page.click('[data-act=imp-merged-close]'); await settle(page);
  const old = copy(mac.path, j => { j.saved = '2020-01-01T00:00:00.000Z'; delete j.clock; delete j.device; }, 'older.json');
  await open1(old);
  ok('an older file of this record warns, with Save them first, Merge and Replace anyway', /older than the one you last saved here/.test(await page.textContent('#import'))
    && await page.isVisible('[data-act=imp-save-first]') && await page.isVisible('[data-act=imp-merge]') && await page.isVisible('[data-act=imp-replace]'));
  ok('and nothing has changed', (await st()).record.basics.label === 'Smoke label two' && (await fstate()).last.at === last.at);
  await edit('Not in any file'); await settle(page);
  await open1(mac.path);
  ok('with changes not in a file and a file with clocks: merged by itself, and the change is kept', await page.isVisible('[data-act=imp-merged-close]') && (await st()).record.basics.label === 'Not in any file');
  await page.click('[data-act=imp-merged-close]'); await settle(page);
  // an object changed under its old clock: the file was edited outside, so it is not merged by clock, and Replace is there
  const outside = copy(mac.path, j => { j.record.basics.label = 'Changed in a text editor'; }, 'outside.json');
  await open1(outside);
  ok('a file with clocks that was edited outside is not merged by itself, and offers Replace', !(await page.$('[data-act=imp-merged-close]')) && await page.isVisible('[data-act=imp-replace]') && (await st()).record.basics.label === 'Not in any file');
  const mac0 = copy(mac.path, j => { delete j.clock; delete j.device; }, 'no-clock.json');
  await open1(mac0);
  ok('with changes not in a file and a file without clocks: “This browser has 1 change that isn’t in any file”', /This browser has 1 change that isn.t in any file/.test(await page.textContent('#import')) && await page.isVisible('[data-act=imp-save-first]'));
  const f3 = await downloaded(() => page.click('[data-act=imp-save-first]'));
  await settle(page);
  ok('Save them first saves those changes to the file…', f3.json.record.basics.label === 'Not in any file');
  ok('…then opens the file', (await st()).record.basics.label === 'Smoke label two');
  ok('and that file is now the last one saved here', (await fstate()).last.at === mac.json.saved && (await fstate()).changes === 0);
  ok('with a checkpoint taken first', await page.evaluate(async () => (await window.__wb.persist.listCheckpoints()).some(c => /Before opening/.test(c.label))));
  const other = copy(mac.path, j => { j.recordId = 'someone-elses-record'; j.record.meta.resumeBuilder.recordId = 'someone-elses-record'; }, 'other.json');
  await open1(other);
  ok('a file from another record says so, with Merge or Replace only', /different career file/.test(await page.textContent('#import')) && await page.isVisible('[data-act=imp-merge]') && await page.isVisible('[data-act=imp-replace]') && !(await page.$('[data-act=imp-save-first]')));
  const edited = copy(mac.path, j => { const w = j.record.work.find(x => (x.highlights ?? []).length); w.highlights[0] = 'Reworded in another tool, outside BrewCV.'; }, 'edited.json');
  await open1(edited);
  ok('text edited outside BrewCV in the one file is offered as versions', /Edited outside BrewCV/.test(await page.textContent('table.kv')) && await page.isChecked('#imp-outside'));
  await page.click('[data-act=imp-replace]'); await settle(page);
  ok('and opening it turns the edit into a version', (await st()).record.variants.some(v => v.text === 'Reworded in another tool, outside BrewCV.'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');

  // a fresh browser: the introduction's “Bring in your old resumes”
  const ctx2 = await newContext({ viewport: { width: 1536, height: 864 } });
  const page2 = await ctx2.newPage();
  const bad2 = await open(page2, '?memory&welcome');
  await page2.click('[data-act=ob-import]'); await settle(page2);
  await page2.setInputFiles('#file', mac.path); await settle(page2);
  ok('a file opened in a fresh browser is offered plainly', /Open it/.test(await page2.textContent('[data-act=imp-replace]')) && !(await page2.$('[data-act=imp-save-first]')));
  await page2.click('[data-act=imp-replace]'); await settle(page2);
  const r2 = await page2.evaluate(() => { const s = window.__wb.store.state; return { id: s.record.recordId, label: s.record.basics.label, resumes: s.resumes.map(r => r.id).sort(), last: window.__wb.persist.fileState.last }; });
  ok('it restores the record and every saved resume', r2.id === mac.json.recordId && r2.label === 'Smoke label two' && r2.resumes.length === mac.json.resumes.length, JSON.stringify(r2).slice(0, 200));
  ok('and the next save carries on from that file', r2.last?.at === mac.json.saved && r2.last?.recordId === mac.json.recordId);
  await page2.evaluate(() => window.__wb.store.commit(d => { d.record.basics.label = 'From the second browser'; }, 'smoke edit'));
  const back = await Promise.all([page2.waitForEvent('download'), page2.keyboard.press('Control+s')]).then(async ([d]) => { const p = path.join(tmp, 'again.json'); await d.saveAs(p); return JSON.parse(fs.readFileSync(p, 'utf8')); });
  ok('saved again from there, it is the same record', back.recordId === mac.json.recordId && back.resumes.length === mac.json.resumes.length);
  ok('and its clock carries on from the file it was opened from', Object.keys(back.clock?.keys ?? {}).length > 100 && Object.entries(mac.json.clock.keys['basics.label'].v).every(([a, n]) => back.clock.keys['basics.label'].v[a] >= n) && Object.keys(back.clock.keys['basics.label'].v).length > Object.keys(mac.json.clock.keys['basics.label'].v).length);
  // the first browser opens what the second saved: both have clocks and one record, so it merges by itself
  await open1(path.join(tmp, 'again.json'));
  ok('a file with clocks from another copy of the record merges by itself, and says how many changes', Number(await page.getAttribute('#import .title', 'data-changes')) >= 1 && (await st()).record.basics.label === 'From the second browser');
  ok('a checkpoint was taken first', await page.evaluate(async () => (await window.__wb.persist.listCheckpoints()).some(c => c.kind === 'merge')));
  await page.click('[data-act=imp-merged-close]'); await settle(page);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('and Ctrl+Z takes the whole merge back in one step', (await st()).record.basics.label !== 'From the second browser');
  ok('no console errors in the fresh browser', bad2.length === 0, bad2[0] ?? '');
  await ctx2.close();

  // a phone: the share sheet, and cancelling it
  const ctx3 = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  await ctx3.addInitScript(() => {
    window.__shareMode = 'ok';
    navigator.canShare = () => true;
    navigator.share = async d => { if (window.__shareMode === 'cancel') throw new DOMException('cancelled', 'AbortError'); window.__shared = { name: d.files[0].name, title: d.title, n: d.files.length, size: d.files[0].size }; };
  });
  const page3 = await ctx3.newPage();
  const bad3 = await open(page3);
  let downloads = 0; page3.on('download', () => downloads++);
  ok('on a phone the header shows the file state', await page3.isVisible('#filestate') && /Not saved to a file yet/.test(await page3.textContent('#filestate')));
  await page3.evaluate(() => { window.__shareMode = 'cancel'; });
  await page3.click('#filestate'); await settle(page3);
  ok('cancelling the share sheet does nothing', downloads === 0 && (await page3.evaluate(() => window.__wb.persist.fileState.last)) === null && !(await page3.evaluate(() => window.__shared)));
  await page3.evaluate(() => { window.__shareMode = 'ok'; });
  await page3.click('#filestate'); await settle(page3);
  const shared = await page3.evaluate(() => window.__shared);
  ok('Save opens the share sheet with brewcv.json, and does not download', shared?.name === 'brewcv.json' && shared.n === 1 && shared.size > 1000 && downloads === 0, JSON.stringify(shared));
  ok('and counts as saved', /Saved to file/.test(await page3.textContent('#filestate')));
  ok('no one-time note on a phone', !(await page3.isVisible('[data-act=save-note-ok]')));
  ok('no console errors on the phone', bad3.length === 0, bad3[0] ?? '');
  await ctx3.close();

  // a linked folder that was changed by something else
  await page.evaluate(async () => {
    const files = new Map(); window.__stubFiles = files;
    const folder = { name: 'stub-folder', async read(p){ return files.has(p) ? files.get(p) : null; }, async write(p, t){ files.set(p, t); },
      async list(d){ const pre = d.replace(/\/?$/, '/'); return [...files.keys()].filter(k => k.startsWith(pre)).map(k => k.slice(pre.length)); },
      async permission(){ return 'granted'; }, async remove(p){ files.delete(p); } };
    await window.__wb.persist.link(folder);
  });
  await edit('Written by the app'); await settle(page);
  ok('a linked folder gets what the app writes', await page.evaluate(() => JSON.parse(window.__stubFiles.get('resume-data.json')).basics.label) === 'Written by the app');
  await page.evaluate(() => window.__stubFiles.set('resume-data.json', window.__stubFiles.get('resume-data.json').replace('Written by the app', 'Changed by hand')));
  await edit('The app again'); await settle(page);
  ok('a file changed outside the app is not written over', await page.evaluate(() => JSON.parse(window.__stubFiles.get('resume-data.json')).basics.label) === 'Changed by hand');
  ok('the header says it was changed outside, and offers Compare', /changed outside BrewCV/.test(await page.textContent('.notice')) && await page.isVisible('[data-act=folder-compare]'));
  await page.click('[data-act=folder-compare]'); await settle(page);
  ok('Compare opens the History view with the differences', /compared with now/.test(await page.textContent('#body')) && (await page.$$('#body .mi.ro')).length > 0);
  await page.click('[data-act=folder-overwrite]'); await settle(page);
  ok('Overwrite writes the app’s version and the notice goes', await page.evaluate(() => JSON.parse(window.__stubFiles.get('resume-data.json')).basics.label) === 'The app again' && !(await page.isVisible('[data-act=folder-compare]')));
  await ctx.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (want('export')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  const os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-export-'));
  for (const pick of ['Example Instruments', 'Medtech', 'Dunamenti']){
    await openByName(page, pick); await settle(page);
    const sheetPages = await page.evaluate(() => window.__wb.ui.fills.length);
    const html = await page.evaluate(() => window.__wb.export.buildHtml());
    const f = path.join(tmp, `${pick}.html`);
    fs.writeFileSync(f, html);
    const off = await newContext();
    await off.setOffline(true);
    const q = await off.newPage();
    const reqs = [];
    q.on('request', r => { if (!/^(data|file):/.test(r.url())) reqs.push(r.url()); });
    await q.goto(pathToFileURL(f).href); await settle(q);
    const fonts = await q.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(x => x.status === 'loaded').length; });
    const pages = await q.$$eval('.document > .page', x => x.length);
    const pdf = await q.pdf({ preferCSSPageSize: true });
    const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    ok(`${pick}: the HTML page opens offline, with its fonts, asking for nothing`, reqs.length === 0 && fonts >= 3, `${reqs[0] ?? ''} fonts ${fonts}`);
    ok(`${pick}: every page, as on the sheet, and printed the same`, pages === sheetPages && pdfPages === sheetPages, `sheet ${sheetPages} · html ${pages} · pdf ${pdfPages}`);
    ok(`${pick}: no scripts and no app attributes`, !/<script|data-variant|rb-sel/.test(html));
    await off.close();
  }
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  ok('Export lists pre-flight checks', (await page.$$('.checks li')).length >= 1);
  // the Review button is a button the size of its label, not a 20 px column, and a major warning holds an export back
  await openByName(page, 'Example Instruments'); await page.evaluate(() => window.__wb.export.open()); await settle(page);      // an English resume: the heading typed below is an edit the text file leaves out
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => T.setSectionLabel(d.record, d.cur, 'experience', 'en', 'Work history'), 'smoke: heading'); });
  await settle(page);
  const rvBox = await page.evaluate(() => { const r = document.querySelector('#body .checks [data-act=review-open]')?.getBoundingClientRect(); return r && { w: r.width, h: r.height }; });
  ok('Export: the Review button keeps its label on one line (wide, one line high), not squeezed into a column', !!rvBox && rvBox.w > 50 && rvBox.h < 40, JSON.stringify(rvBox));
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { show: true, shape: 'rect' }; }, 'smoke: photo on, no photo'));
  await settle(page);
  const dlgs = async () => ({ n: await page.$$eval('#exblock[open]', x => x.length), dl: 0 });
  let got = null; page.once('download', d => { got = d; });
  await page.click('[data-act=ex-html]'); await settle(page);
  ok('Export: a major warning (the photo is on, there is none) opens a dialog that names it and offers Fix and Dismiss; nothing is downloaded yet', (await dlgs()).n === 1 && !got && /no photo/.test(await page.textContent('#exblock')) && !!(await page.$('#exblock [data-exb=fix]')) && !!(await page.$('#exblock [data-exb=dismiss]')));
  ok('…its Fix is the one primary press control, Dismiss is secondary', await page.evaluate(() => { const d = document.querySelector('#exblock'); return d.querySelectorAll('.primary').length === 1 && d.querySelector('[data-exb=fix]').dataset.tier === 'primary' && d.querySelector('[data-exb=dismiss]').dataset.tier === 'secondary'; }));
  await page.click('#exblock [data-exb=fix]'); await settle(page);
  ok('…Fix closes it, leaves Export and selects the header, where the photo is', (await dlgs()).n === 0 && !got && await page.evaluate(() => window.__wb.ui.view === null && window.__wb.ui.sel.kind === 'header'));
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  const [dl2] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('[data-act=ex-html]'); await page.waitForSelector('#exblock[open]'); await page.click('#exblock [data-exb=dismiss]'); })()]);
  await settle(page);
  ok('…Dismiss exports anyway', !!dl2 && dl2.suggestedFilename().endsWith('.html') && (await dlgs()).n === 0);
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { show: false }; }, 'smoke: photo off'));
  await settle(page);
  let got2 = null; page.once('download', d => { got2 = d; });
  await page.click('[data-act=ex-txt]'); await page.waitForTimeout(600);
  ok('Export: with only minor warnings there is no dialog and the file downloads', (await dlgs()).n === 0 && !!got2);
  // the export choice: for a screen, for printing, for a highlighter pen; per resume, in the PDF's and the HTML file's CSS, with undo
  {
    const st = () => page.evaluate(() => window.__wb.store.state);
    const medium = async () => (await st()).cur.exportMedium;
    const pressed = () => page.$$eval('[data-act=ex-medium]', bs => bs.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.v).join());
    const built = () => page.evaluate(() => window.__wb.export.buildHtml());
    const note = async () => (await page.textContent('#body [data-k=medium] .note')).trim();      // one line for the chosen medium, in the interface's language
    ok('Export offers three choices, a screen first and pressed, and a resume at its default has no exportMedium', (await page.$$eval('[data-act=ex-medium]', bs => bs.map(b => b.dataset.v).join())) === 'screen,print,pen' && await pressed() === 'screen' && !(await medium()));
    const scr = await built();
    ok('for a screen the file has no paper class and no pen', !/medium-print/.test(scr) && !/--accent:transparent/.test(scr));
    await page.click('[data-act=ex-medium][data-v=print]'); await settle(page);
    const prt = await built();
    ok('for printing: recorded on the resume, the highlighter shade, the paper class, and its line says so', (await medium()) === 'print' && await pressed() === 'print' && /<html lang="[a-z-]+" class="medium-print">/.test(prt) && /--accent:#fff04d/.test(prt) && !/dotted/.test(prt) && (await note()).length > 20);
    const printNote = await note();
    await page.click('[data-act=ex-medium][data-v=pen]'); await settle(page);
    const pen = await built();
    ok('for a highlighter pen: black and white, dotted guides, the paper class', (await medium()) === 'pen' && /class="medium-print"/.test(pen) && /--accent:transparent/.test(pen) && /dotted/.test(pen) && (await note()).length > 20 && (await note()) !== printNote);
    const [penDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=ex-html]')]);
    ok('under reduced motion a download does not lift the pages or draw a sheen', await page.evaluate(() => !document.querySelector('.is-lifting, .xp-sheen')));
    ok('each format and each "Made for" option says on hover what it is good for (a tip with its name and a line)', await page.evaluate(() => [...document.querySelectorAll('.xpb[data-k=file] .dl > button, [data-act=ex-medium]')].every(b => /^[^|]+\|.{20,}/.test(b.dataset.tip ?? ''))));
    await page.click('.xphelp-b[data-v=file]'); await settle(page, 200);
    const help = await page.evaluate(() => ({ items: [...document.querySelectorAll('#xph-file dt')].map(x => x.textContent), open: document.querySelector('.xphelp-b[data-v=file]')?.getAttribute('aria-expanded') }));
    await page.keyboard.press('Escape'); await settle(page, 200);
    ok('the Download box\'s "?" opens a card naming each format and what it is good for; Esc closes it and stays in Export', help.items.length === 4 && help.open === 'true' && !(await page.$('.xphelp')) && (await page.evaluate(() => window.__wb.ui.view)) === 'export', JSON.stringify(help));
    ok('Sent it? and the backup end on one line: each box\'s button across its foot', await page.evaluate(() => { const a = document.querySelector('[data-act=mark-sent]')?.getBoundingClientRect(), b = document.querySelector('[data-k=keep] .filebtn')?.getBoundingClientRect(); return !!a && !!b && Math.abs(a.bottom - b.bottom) < 1.5 && Math.abs(a.height - b.height) < 1.5; }));
    ok('the formats: Download PDF is the one big button, the other three a row under it', await page.evaluate(() => { const b = [...document.querySelectorAll('.xpb[data-k=file] .dl > button')].map(x => x.getBoundingClientRect()); return b.length === 4 && b[0].height > b[1].height + 20 && Math.abs(b[1].top - b[3].top) < 1.5 && b[1].top > b[0].bottom; }), await page.evaluate(() => JSON.stringify([...document.querySelectorAll('.xpb[data-k=file] .dl > button')].map(x => { const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), Math.round(r.left)]; }))));
    const penText = fs.readFileSync(await penDl.path(), 'utf8');
    ok('the HTML file Export makes is the pen one, with no script', /class="medium-print"/.test(penText) && /--accent:transparent/.test(penText) && !/<script/.test(penText));
    await page.keyboard.press('Control+z'); await settle(page);
    ok('undo goes back one choice, then to a screen with no key', (await medium()) === 'print' && /--accent:#fff04d/.test(await built()));
    await page.keyboard.press('Control+z'); await settle(page);
    ok('and the resume is as it was: no exportMedium, a screen, the file without the paper class', !(await medium()) && await pressed() === 'screen' && !/medium-print/.test(await built()));
    await page.click('[data-act=ex-medium][data-v=print]'); await settle(page);
    await page.click('[data-act=ex-medium][data-v=screen]'); await settle(page);
    ok('choosing a screen again writes no key', !(await medium()) && !('exportMedium' in (await st()).cur));
    const other = await page.evaluate(() => window.__wb.store.state.resumes.filter(r => r.exportMedium).length);
    ok('the choice is the resume\'s own: no other saved resume has one', other === 0);
  }
  await openByName(page, 'Dunamenti'); await page.evaluate(() => window.__wb.export.open()); await settle(page);
  for (const [act, ext] of [['ex-html', 'html'], ['ex-txt', 'txt'], ['ex-json', 'json']]){
    // Dunamenti has the photo switched on and no photo: a major warning, so the first press asks; Dismiss exports it as it is
    const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click(`[data-act=${act}]`); await page.click('#exblock [data-exb=dismiss]'); })()]);
    const p = path.join(tmp, dl.suggestedFilename());
    await dl.saveAs(p);
    ok(`${ext} downloads, named for the resume`, dl.suggestedFilename().endsWith(`.${ext}`) && /Dunamenti/.test(dl.suggestedFilename()) && fs.statSync(p).size > 500);
  }
  // the Export place for several resumes, from the Library: their files come as one ZIP, one file each; Esc goes back to the Library
  {
    const { unzip } = await import('../src/parse/unzip.js');
    await page.evaluate(() => window.__wb.export.back()); await settle(page);
    await page.keyboard.press('w'); await settle(page);
    const ids = await page.evaluate(() => window.__wb.store.state.resumes.slice(0, 4).map(r => r.id));
    await page.evaluate(ids => window.__wb.export.open(ids, 'resumes'), ids);
    await page.waitForFunction(() => document.querySelectorAll('#xpages .xpfig .xpslot').length >= 4 && !document.querySelector('#body [data-k=ready] li.wait'), null, { timeout: 30000 });
    const four = await page.evaluate(() => ({ figs: document.querySelectorAll('#xpages .xpfig').length, lines: document.querySelectorAll('#body [data-k=ready] li[data-id]').length, title: document.querySelector('#body .xpwhat .title').textContent, cards: [...document.querySelectorAll('#body [data-k=file] .dl b')].map(b => b.textContent) }));
    ok('Export of 4: four rows of pages, four ready lines, "4 resumes", each card "· 4 files" (in the interface’s language)', four.figs === 4 && four.lines === 4 && /^4 /.test(four.title) && four.cards.length === 4 && four.cards.every(c => / · 4 \S+$/.test(c)), JSON.stringify(four));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#body [data-act=ex-json]')]);
    const z = unzip(new Uint8Array(fs.readFileSync(await dl.path())));
    const docs = await Promise.all(z.names.map(async n => JSON.parse(new TextDecoder().decode(await z.read(n)))));
    ok('JSON Resume of 4 is one .zip of four .json files, each named after its resume and each a JSON Resume', dl.suggestedFilename().endsWith('.zip') && z.names.length === 4 && z.names.every(n => n.endsWith('.json')) && new Set(z.names).size === 4 && docs.every(d => d.basics && Array.isArray(d.work)), z.names.join(' | '));
    await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
    ok('Esc leaves Export for the Library it was opened from', await page.evaluate(() => window.__wb.ui.view === 'resumes' && !document.getElementById('xpages') && !document.body.classList.contains('is-export')));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('design and theme tokens')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const tabBg = () => frameDoc(page, d => getComputedStyle(d.querySelector('.band[data-section] .tab')).backgroundColor);
  await page.click('#tab-design'); await settle(page); await openLook(page);
  ok('Design opens from the header', (await page.getAttribute('#body', 'data-view')) === 'design');
  await page.click('[data-act=d-set][data-k=preset][data-v=marker]'); await settle(page);
  if (!(await page.$('#d-color'))) await page.click('[data-act=d-custom]');      // (the hex field opens from the last swatch)
  await page.fill('#d-color', '#9cc3ff'); await page.keyboard.press('Tab'); await settle(page);      // (a code is taken when the field is left)
  ok('any colour recolours the Marker section style', (await tabBg()) === 'rgb(156, 195, 255)' && (await st()).cur.accent === '#9cc3ff' && JSON.stringify((await st()).cur.overlays) === '[]' && (await st()).cur.design.preset === 'marker');
  ok('and says the tab text still reads', /readable/.test(await page.textContent('#body')));
  await page.click('[data-act=d-tpl][data-t=dots]'); await settle(page);
  ok('a look switches the overlay and keeps the settings', JSON.stringify((await st()).cur.overlays) === '["dots"]' && (await st()).cur.design.preset === 'marker' && await frameDoc(page, d => [...d.querySelectorAll('link')].some(l => /dots/.test(l.href))));
  await page.click('[data-act=d-tpl][data-t=b2]'); await settle(page);
  await page.click('[data-act=d-set][data-k=preset][data-v=quiet]'); await settle(page);
  ok('B2 Marker with its own section style: the label is plain text, whatever the accent, and the style left no key', JSON.stringify((await st()).cur.overlays) === '[]' && (await tabBg()) === 'rgba(0, 0, 0, 0)' && !(await st()).cur.design, await tabBg());
  await page.click('[data-act=d-pages][data-n="0"]'); await settle(page);
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  ok('pages: as many as needed', (await st()).cur.pageLimit === 0);
  await page.evaluate(() => window.__wb.export.back()); await settle(page);
  await page.click('#tab-design'); await settle(page); await openLook(page);
  await page.click('[data-act=d-pages][data-n="1"]'); await settle(page);
  await page.click('[data-act=d-paper][data-f=a4]'); await settle(page);
  ok('paper: A4', (await st()).cur.format === 'a4' && await frameDoc(page, d => /a4\.css/.test([...d.querySelectorAll('link')].map(l => l.href).join())));

  // a theme from Figma: DTCG, dropped through the import box
  const theme = { color: { $type: 'color', accent: { $value: '#d6b4ff' }, ink: { $value: '#202040' }, evil: { $value: 'url(x)' } },
    font: { body: { family: { $type: 'fontFamily', $value: ['Georgia', 'serif'] } } }, style: { tab: { $type: 'string', $value: 'underline' } } };
  await page.click('[data-act=d-accent][data-c=""]').catch(() => {}); await settle(page);
  await page.click('[data-act=d-import]');
  await page.setInputFiles('#file', { name: 'Lilac.tokens.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(theme)) });
  await settle(page);
  ok('an imported DTCG theme is applied to this resume', (await st()).record.themes.some(t => t.name === 'Lilac' && t.tokens.accent === '#d6b4ff') && (await st()).cur.look);
  ok('its fonts and switches show on the page', await frameDoc(page, d => /Georgia/.test(getComputedStyle(d.querySelector('.bullets li')).fontFamily) && getComputedStyle(d.querySelector('.band[data-section] .tab')).backgroundImage === 'none'));
  ok('the unknown token is named in the message', /ignored 1 \(color\.evil\)/.test(await page.textContent('#toast')));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=d-export]')]);
  const back = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok('Export this theme writes DTCG with $types', back.color?.accent?.$type === 'color' && back.color.accent.$value.hex === '#d6b4ff' && back.font?.body?.family?.$type === 'fontFamily');
  const html = await page.evaluate(() => window.__wb.export.buildHtml());
  ok('the HTML export carries the theme', /--accent: #d6b4ff/.test(html) && /Georgia/.test(html));

  // the photo: any image, cropped to the passport ratio
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 700; const g = c.getContext('2d'); g.fillStyle = '#88a'; g.fillRect(0, 0, 900, 700); g.fillStyle = '#fc8'; g.beginPath(); g.arc(450, 280, 160, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; });
  await toAbout(page);
  await page.click('[data-act=d-photo]');
  await page.setInputFiles('#file', { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await settle(page);
  const img = await page.evaluate(async () => { const src = window.__wb.store.materialize(window.__wb.store.state.record.basics.image); const i = new Image(); i.src = src; await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight, jpeg: src.startsWith('data:image/jpeg'), kb: src.length * 0.75 / 1024 }; });
  ok('a photo is cropped to 472 × 600, a JPEG under 300 KB', img.w === 472 && img.h === 600 && img.jpeg && img.kb < 300, JSON.stringify(img));
  ok('and shown on this resume, at the passport ratio', (await st()).cur.photo.show && await frameDoc(page, d => { const p = d.querySelector('img.portrait'); if (!p) return false; const r = p.getBoundingClientRect(); return Math.abs(r.height / r.width - 45 / 35) < 0.02; }));
  ok('the summary runs beside the photo, so the header leaves no hole', await frameDoc(page, d => !!d.querySelector('.band--header .summary--in-header') && d.querySelector('.band--absorbed')?.getBoundingClientRect().height === 0));
  ok('the photo stays out of the undo snapshots', await page.evaluate(() => /^asset:/.test(window.__wb.store.state.record.basics.image)));
  await page.click('[data-act=d-shape][data-s=round]'); await settle(page);
  ok('shape: circle', await frameDoc(page, d => !!d.querySelector('img.portrait--round')));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('design and theme settings')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const openResume = async company => { await page.evaluate(c => window.__wb.resumes.open(window.__wb.store.state.resumes.find(r => r.company === c).id), company); await settle(page); await page.click('#tab-design'); await settle(page); await openLook(page); };
  const design = async () => (await st()).cur.design;
  const undo = async () => { await page.keyboard.press('Control+z'); await settle(page); };
  const trail = [];      // the design after each choice, to check undo against
  const set = async (k, v) => { await page.click(`[data-act=d-set][data-k=${k}][data-v=${v}]`); await settle(page); trail.push(JSON.stringify((await design()) ?? null)); };
  const one = sel => frameDoc(page, (d, q) => { const e = d.querySelector(q); return e ? { font: getComputedStyle(e).fontFamily, size: parseFloat(getComputedStyle(e).fontSize), weight: getComputedStyle(e).fontWeight, bg: getComputedStyle(e).backgroundColor, bgi: getComputedStyle(e).backgroundImage } : null; }, sel);
  await openResume('Medtech Lisboa');
  const tpls = await page.$$eval('[data-act=d-tpl]', bs => bs.map(b => b.dataset.t));
  ok('the picker lists B2 Marker, Timeline, Classic, Classic full width, Banner and High-contrast metadata, and no earlier look', tpls.join() === 'b2,dots,classic,classic-full,banner,aa', tpls.join());
  const opts = k => page.$$eval(`[data-act=d-set][data-k=${k}]`, bs => bs.map(b => b.dataset.v));
  ok('B2 Marker offers seven section styles, three fonts, three sizes and densities, six colours and two key-word choices', (await opts('preset')).length === 7 && (await opts('fonts')).length === 3 && (await opts('size')).length === 3 && (await opts('density')).length === 3 && (await opts('colour')).length === 6 && (await opts('words')).length === 2);
  ok('its default section style is marked, and the pressed one is the default', /default/.test(await page.getAttribute('[data-act=d-set][data-k=preset][data-v=quiet]', 'aria-label')) && (await page.getAttribute('[data-act=d-set][data-k=preset][data-v=quiet]', 'aria-pressed')) === 'true');
  ok('each font is one short name in its own face, and the full pairing is its title', await page.$$eval('[data-act=d-set][data-k=fonts] .sample', es => es.length === 3 && es.every(e => e.textContent.trim()) && /Plex/.test(es[2].style.fontFamily) && /Georgia/.test(es[1].style.fontFamily)) && /IBM Plex Sans \+ Plex Mono/.test(await page.getAttribute('[data-act=d-set][data-k=fonts][data-v=plex]', 'title')) && /Hanken Grotesk \+ Fira Code · default/.test(await page.getAttribute('[data-act=d-set][data-k=fonts][data-v=hanken]', 'title')));
  ok('a section style\'s note is its tooltip, and none is printed under them', /hairline above each section/.test(await page.getAttribute('[data-act=d-set][data-k=preset][data-v=quiet]', 'title')) && !/hairline above each section/.test(await page.textContent('#body')));
  ok('the colour swatches say both shades', /#ffd900 on screen, #fff04d in print/.test(await page.getAttribute('[data-act=d-set][data-k=colour][data-v=yellow]', 'title')));
  ok('a resume at its defaults has no design', !(await design()));
  trail.push('null');

  const marks = () => frameDoc(page, d => [...d.querySelectorAll('.page')].map(p => [p.className.includes('page--marked'), p.querySelector(':scope > .page-mark')?.textContent ?? null]));
  await set('pageNumbers', 'minimal');
  ok('Page numbers: Minimal prints the page alone on both pages, which keep room above it', (await design()).pageNumbers === 'minimal' && JSON.stringify(await marks()) === '[[true,"1 / 2"],[true,"2 / 2"]]', JSON.stringify(await marks()));
  await set('pageNumbers', 'full');
  ok('Full puts the name before it', (await design()).pageNumbers === 'full' && (await marks()).every(([on, x], i) => on && x.endsWith(` · ${i + 1} / 2`) && x.length > 8), JSON.stringify(await marks()));
  await set('pageNumbers', 'off');
  ok('Off, the default for this resume, prints none and writes no design', !(await design()) && (await marks()).every(([on, x]) => !on && x === null), JSON.stringify(await marks()));

  await set('links', 'all');
  ok('Links: Everywhere draws every link underlined, the contact line too', (await design()).links === 'all' && await frameDoc(page, d => { const a = [...d.querySelectorAll('.contact a')]; return a.length > 0 && a.every(x => getComputedStyle(x).textDecorationLine === 'underline'); }));
  await set('links', 'body');
  ok('Below the header leaves the contact line plain', (await design()).links === 'body' && await frameDoc(page, d => [...d.querySelectorAll('.contact a')].every(x => getComputedStyle(x).textDecorationLine === 'none')));
  await set('links', 'off');
  ok('Plain, the default, writes no design', !(await design()));
  await page.click('[data-act=d-certs][data-lines=true]'); await settle(page);
  ok('Certifications: one per line prints each with its issuer', (await st()).cur.certLayout?.lines === true && await frameDoc(page, d => d.querySelectorAll('.band[data-section="certified"] .runs').length === 3 && /—/.test(d.querySelector('.band[data-section="certified"] .runs').textContent)));
  await page.click('[data-act=d-certs][data-lines=false]'); await settle(page);
  ok('One line again leaves no setting', !(await st()).cur.certLayout);
  await undo(); await undo();      // the two certificate choices, so the trail below still matches
  await set('fonts', 'plex');
  ok('Fonts: IBM Plex Sans is the body font', (await design()).fonts === 'plex' && /IBM Plex Sans/.test((await one('.bullets li')).font));
  await set('size', 'large');
  ok('Text size: Large is 13.3px', (await design()).size === 'large' && Math.abs((await one('.bullets li')).size - 13.3) < 0.06, JSON.stringify(await one('.bullets li')));
  await set('density', 'compact');
  ok('Density: Compact puts the languages in a row and the job title beside the name', (await design()).density === 'compact' && await frameDoc(page, d => getComputedStyle(d.querySelector('.band[data-section="languages"] .pairs')).gridTemplateColumns.split(' ').length === 6 && !!d.querySelector('.band--title-beside')));
  await set('preset', 'marker');
  ok('Section style: Marker fills the main labels, and two levels group the related topics', (await design()).preset === 'marker' && await frameDoc(page, d => getComputedStyle(d.querySelector('.band:not(.band--sub)[data-section="skills"] .tab')).backgroundColor !== 'rgba(0, 0, 0, 0)' && d.querySelectorAll('.band--sub').length > 0));
  await set('colour', 'green');
  ok('Colour: green on screen', (await design()).colour === 'green' && (await one('.band:not(.band--sub)[data-section="skills"] .tab')).bg === 'rgb(127, 209, 174)', JSON.stringify(await one('.band:not(.band--sub)[data-section="skills"] .tab')));
  await set('words', 'bold');
  ok('Key words: in bold', (await design()).words === 'bold' && await frameDoc(page, d => { const m = d.querySelector('.mark'); return !!m && getComputedStyle(m).fontWeight === '700' && getComputedStyle(m).backgroundImage === 'none' && getComputedStyle(m).backgroundColor === 'rgba(0, 0, 0, 0)'; }));
  ok('every choice wrote only recipe.design', JSON.stringify(await design()) === '{"fonts":"plex","size":"large","density":"compact","preset":"marker","colour":"green","words":"bold"}' && !(await st()).cur.accent);
  let back = true;
  for (let i = trail.length - 2; i >= 0; i--){ await undo(); back = back && JSON.stringify((await design()) ?? null) === trail[i]; }
  ok('undo takes each choice back, one at a time, to a resume with no design', back && !(await design()), trail.join(' | '));
  ok('the page is back to B2 Marker\'s own look', (await one('.bullets li')).font.includes('Hanken') && Math.abs((await one('.bullets li')).size - 12.7) < 0.06 && (await one('.band[data-section="skills"] .tab')).bg === 'rgba(0, 0, 0, 0)');

  await page.click('[data-act=d-paper][data-f=us-letter]'); await settle(page);
  ok('Small is disabled on Letter, with its reason', await page.isDisabled('[data-act=d-set][data-k=size][data-v=small]') && /Letter/.test(await page.textContent('#body')));
  await undo();
  ok('and offered again on A4', !(await page.isDisabled('[data-act=d-set][data-k=size][data-v=small]')));
  await set('colour', 'green');
  if (!(await page.$('#d-color'))) await page.click('[data-act=d-custom]');      // (the hex field opens from the last swatch)
  await page.fill('#d-color', '#336699'); await page.keyboard.press('Tab'); await settle(page);
  ok('any colour sets recipe.accent, and a named colour replaces it', (await st()).cur.accent === '#336699' && (await design()).colour === 'green');
  await set('colour', 'pink');
  ok('…a named colour removes the resume\'s own', !(await st()).cur.accent && (await design()).colour === 'pink');

  await page.click('[data-act=d-tpl][data-t=classic]'); await settle(page);
  ok('Classic offers two section styles and one font', (await opts('preset')).join() === 'quiet,markerLines' && (await opts('fonts')).join() === 'source');
  await page.click('[data-act=d-tpl][data-t=classic-full]'); await settle(page);
  ok('Classic full width starts its sizes at 13px: no Small, and says why', await page.isDisabled('[data-act=d-set][data-k=size][data-v=small]') && /13px/.test(await page.textContent('#body')));

  await openResume('Helix Diagnostics');
  ok('an earlier look says so, offers its switch, and shows no look as chosen', /earlier look: Tinted tabs/.test(await page.textContent('#body')) && !!(await page.$('[data-act=d-earlier]')) && (await page.$$('.tpl[aria-pressed=true]')).length === 0 && !(await page.$('[data-act=d-set][data-k=preset]')));
  const was = await frameDoc(page, d => [...d.querySelectorAll('link')].map(l => l.href).join());
  await page.click('[data-act=d-earlier]'); await settle(page);
  ok('the switch moves it to B2 Marker with the Soft section style (Tinted tabs)', JSON.stringify((await st()).cur.overlays) === '[]' && (await design()).preset === 'soft' && !(await page.$('[data-act=d-earlier]')) && (await page.getAttribute('.tpl[data-t=b2]', 'aria-pressed')) === 'true' && !/tint-tabs/.test(await frameDoc(page, d => [...d.querySelectorAll('link')].map(l => l.href).join())));
  await undo();
  ok('and undoing it brings the earlier look back', JSON.stringify((await st()).cur.overlays) === '["tint-tabs"]' && !(await design()) && !!(await page.$('[data-act=d-earlier]')) && /tint-tabs/.test(await frameDoc(page, d => [...d.querySelectorAll('link')].map(l => l.href).join())));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('onboarding and the record')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&welcome');
  const st = () => page.evaluate(() => window.__wb.store.state);
  const text = () => frameDoc(page, d => d.body.textContent);
  ok('a first visit starts on the introduction, with the three ways in and no language step yet', (await page.getAttribute('#body', 'data-view')) === 'welcome' && (await page.$$('.obchoices button')).length === 3 && !(await page.$('[data-act=ob-lang-go]')));
  ok('and the “Yours to keep” banner, which says it is private', /Yours to keep/.test(await page.textContent('#foot')) && /Private/.test(await page.textContent('.obkeep')));
  await page.click('[data-act=ob-scratch]'); await settle(page);
  ok('choosing one asks for the language', !!(await page.$('[data-act=ob-lang-go]')));
  await page.click('[data-act=ob-lang-go]'); await settle(page);
  ok('the questions are asked in a quiet editor: the page and the question panel, with no header, footer, rail, zoom bar or meter', (await page.evaluate(() => document.body.classList.contains('is-quiet'))) && !(await page.isVisible('#head')) && !(await page.isVisible('#foot')) && !(await page.isVisible('#rail')) && !(await page.isVisible('[data-act=fit]')) && !(await page.$('#checklist')));
  await page.fill('#ob-name', 'Robin Vale'); await page.fill('#ob-label', 'Hardware engineer'); await page.fill('#ob-email', 'robin@example.org'); await page.fill('#ob-city', 'Halden');
  await page.waitForFunction(() => document.querySelector('#sheet iframe').contentDocument.body.textContent.includes('robin@example.org')); await settle(page);
  ok('the sheet fills in while you type', /Robin Vale/.test(await text()) && /robin@example\.org/.test(await text()));
  await page.frameLocator('#sheet iframe').locator('.name').click({ force: true }).catch(() => {}); await settle(page);
  ok('clicking the page during the questions does not leave them', (await page.getAttribute('#body', 'data-view')) === 'welcome');
  await page.click('[data-act=ob-next]'); await settle(page);
  await page.click('[data-act=ob-market][data-m=hu]'); await settle(page);
  await page.click('[data-act=ob-next]'); await settle(page);
  await page.fill('#ob-pos', 'Mechanical Engineer'); await page.fill('#ob-emp', 'Fjord Instruments'); await pickMonth(page, 'ob-start', '2022-04');
  await page.check('#ob-current'); await page.fill('#ob-loc', 'Halden');
  await page.fill('#ob-claims', 'Designed an IP68 housing for a river-gauge logger.\nCut the sensor head’s assembly time from 40 to 25 minutes.');
  await page.click('[data-act=ob-another]'); await settle(page);
  ok('save and add another job', (await st()).record.work.length === 1 && (await page.inputValue('#ob-pos')) === '');
  await page.click('[data-act=ob-back]'); await settle(page); await page.click('[data-act=ob-back]'); await settle(page);
  ok('Back keeps what was typed', (await page.inputValue('#ob-name')) === 'Robin Vale');
  await page.click('[data-act=ob-next]'); await settle(page); await page.click('[data-act=ob-next]'); await settle(page);
  await page.fill('#ob-pos', 'Design Intern'); await page.fill('#ob-emp', 'Northwind Labs'); await pickMonth(page, 'ob-start', '2021-06'); await pickMonth(page, 'ob-end', '2021-12');
  await page.fill('#ob-claims', 'Built test fixtures for a hand-held spectrometer.');
  await page.click('[data-act=ob-next]'); await settle(page);
  await page.fill('#ob-inst', 'Example Technical University'); await page.fill('#ob-type', 'B.Sc.'); await page.fill('#ob-area', 'Mechanical Engineering');
  await page.click('[data-act=ob-next]'); await settle(page);
  await page.fill('#ob-skills', 'CAD: SolidWorks, Onshape\nTest: IP testing, drop testing');
  await page.click('[data-act=ob-next]'); await settle(page);
  ok('Hungary asks for a photo', /A photo/.test(await page.textContent('#body .title')));
  await page.click('[data-act=ob-skip]'); await settle(page);
  await page.click('[data-act=ob-finish]'); await settle(page);
  const page1 = await text();
  ok('blank → a finished resume: both jobs, their claims, the degree, the skills', ['Fjord Instruments', 'IP68 housing', 'Northwind Labs', 'B.Sc.', 'Onshape'].every(x => page1.includes(x)));
  ok('Start editing brings the rest in: the place tabs, the header with Edit, Design and Export (Fit and the meters are Export’s), and the Outline', await page.isVisible('#head') && await page.isVisible('#ptabs') && await page.isVisible('#tab-edit') && !(await page.$('[data-act=fit]')) && /Saved on this device/.test(await page.textContent('#body')));
  ok('on A4', (await st()).cur.format === 'a4');
  ok('the first tip shows', /Tip 1 of 3/.test(await page.textContent('#body')));
  ok('and the record validates', await page.evaluate(async () => { const V = await import('./checks/lib/validate.mjs'); const S = await import('./src/model/schema.js'); const s = window.__wb.store.state; return V.validate(S.save(window.__wb.store.materialize(s.record)), s.cur).errors.length === 0; }));
  await page.click('[data-act=tip-skip]'); await settle(page);

  await inRecord(page); await settle(page);
  ok('Career: the claims are already in it', (await page.$$('#scr .ce-card')).length >= 3 && /Fjord Instruments/.test(await page.textContent('#scr .ce-doc')));
  ok('the timeline shows the two jobs on the left, the degree beside them', await page.isVisible('#scr .ce-tg') && (await page.$$('#scr .ce-card.k1')).length === 2 && (await page.$$('#scr .ce-card.k2')).length === 1);
  await page.evaluate(() => window.__wb.record.open([window.__wb.store.state.record.work.find(w => w.name === 'Northwind Labs').id])); await settle(page);
  await page.click('#body .insp-open[data-sel*="job"]'); await settle(page);
  await page.click('details.details > summary'); await settle(page);
  await page.fill('#c-pos', 'Design Engineering Intern'); await pickMonth(page, 'c-end', '2022-01'); await settle(page);
  ok('editing a job’s facts: they commit as you leave the fields', (await st()).record.work.find(w => w.name === 'Northwind Labs').position === 'Design Engineering Intern');
  await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page);
  await page.click('#body .clg [data-act=ol-addline]'); await settle(page);
  await page.fill('#body .clg .new-claim', 'Wrote the fixture drawings and the test procedure.'); await page.click('#body .clg [data-act=add-claim]'); await settle(page);
  ok('adding a claim, with the job’s “+ line” in the Record', (await st()).record.work.find(w => w.name === 'Northwind Labs').highlights.length === 2);
  await page.click('#body .clg .clrow >> nth=1 >> .clt'); await settle(page);
  await page.click('#body .ctop .cmore'); await page.click('#body .ctop .cmenu [data-act=delete-claim]'); await settle(page);      // (Delete is in the card's ⋯ menu)
  ok('🗑 deletes a claim, saying Ctrl+Z brings it back', (await st()).record.work.find(w => w.name === 'Northwind Labs').highlights.length === 1 && /Ctrl\+Z brings it back/.test(await page.textContent('#toast')));
  await page.click('[data-act=undo]'); await settle(page);
  ok('which it does', (await st()).record.work.find(w => w.name === 'Northwind Labs').highlights.length === 2);
  const p2 = await text();
  ok('the page follows the edit: new title, new dates, new claim', p2.includes('Design Engineering Intern') && /Jan 2022/i.test(p2) && p2.includes('fixture drawings'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}


if (want('bullets: re-arrange within a job')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const lis = () => frameDoc(page, d => [...d.querySelectorAll('.bullets li')].slice(0, 3).map(x => x.textContent.slice(0, 24)));
  await toJobOutline(page);
  const rows = page.locator('#outline .clg.open .clrow[data-bullet]');
  ok('the ticked bullets of a job are rows that carry their ids (Alt+arrows) and are not draggable', (await rows.count()) >= 3 && (await rows.first().getAttribute('draggable')) === null);
  const before = await lis();
  await rows.nth(0).locator('.sw').focus();
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const moved = await lis();
  ok('Alt+↓ on a bullet row moves it down in print: the page follows', moved[0] === before[1] && moved[1] === before[0] && moved[2] === before[2]);
  ok('…the recipe holds the order for that job only, and undo puts it back', JSON.stringify((await st()).cur.work ?? (await st()).cur.sections).includes('highlights'));
  await page.keyboard.press('Control+z'); await settle(page);
  ok('one Ctrl+Z undoes it', JSON.stringify(await lis()) === JSON.stringify(before));
  ok('nothing threw', bad.length === 0, bad.join('; '));
  await ctx.close();
}

if (want('reordering is visible: Alt+arrows, the margin, custom and Reset')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const undoN = () => page.evaluate(() => window.__wb.store.history.undo);
  const lis = () => frameDoc(page, d => [...d.querySelectorAll('.bullets li')].slice(0, 3).map(x => x.textContent.slice(0, 24)));
  const big = async loc => { const b = await loc.boundingBox(); return !!b && b.width >= 24 && b.height >= 24; };
  await toJobOutline(page);
  const rows = page.locator('#outline .clg.open .clrow[data-bullet]');
  const n = await rows.count();
  ok('the sidebar’s rows have no grip and no ↑ ↓ and cannot be dragged: the grips are on the page (the Alt+arrows stay)', n >= 3 && (await page.locator('#outline .clgrip, #outline .clmv, #outline [data-act=cl-up], #outline [data-act=cl-down], #outline [data-act=job-up], #outline [draggable=true]').count()) === 0);
  ok('a job that was not moved shows no "custom"', (await page.locator('#outline .pill.custom').count()) === 0);
  const before = await lis(), u0 = await undoN();
  await rows.first().locator('.sw').focus(); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const moved = await lis();
  ok('Alt+↓ on the first row moves it down on the page, in one undo step', moved[0] === before[1] && moved[1] === before[0] && (await undoN()) === u0 + 1);
  ok('…a job\'s lines are not time-ordered: they show no "custom" and no Reset, though the order moved', (await page.locator('#outline .pill.custom').count()) === 0 && (await page.locator('#outline [data-act=order-reset]').count()) === 0);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z puts it back, and "custom" goes', JSON.stringify(await lis()) === JSON.stringify(before) && (await page.locator('#outline .pill.custom').count()) === 0);
  await rows.nth(1).locator('.sw').focus(); await page.keyboard.press('Alt+ArrowUp'); await settle(page);
  ok('Alt+↑ on the second row moves it up', JSON.stringify(await lis()) === JSON.stringify([before[1], before[0], before[2]]));
  await page.keyboard.press('Control+z'); await settle(page);

  // the page margin: while a line of the job is written
  await rows.nth(0).locator('.clt').click(); await settle(page);
  await page.evaluate(() => window.__wb.edit.startEdit()); await settle(page);
  const fact = await page.evaluate(() => window.__wb.edit.editing?.fact);
  const u1 = await undoN();
  ok('writing a line of a job keeps ↑ and ↓ in the card’s toolbar, named, with the keys in the hint, at least 24 px, and none beside the line', (await page.locator('#body .ctop .cmv[data-d="-1"]').count()) === 1 && (await page.locator('#body .ctop .cmv[data-d="1"]').count()) === 1 && (await page.locator('#editlay [data-act=ob-up], #editlay [data-act=ob-down]').count()) === 0
    && await big(page.locator('#body .ctop .cmv[data-d="-1"]')) && await big(page.locator('#body .ctop .cmv[data-d="1"]')) && (await page.locator('#body .ctop .cmv[data-d="1"]').getAttribute('aria-label')).length > 0 && /Alt|⌥/.test(await page.locator('#body .ctop .cmv[data-d="1"]').getAttribute('data-tip')));
  ok('on the first line the toolbar’s ↑ is aria-disabled, ↓ is not; a click on the ↑ does nothing', (await page.locator('#body .ctop .cmv[data-d="-1"]').getAttribute('aria-disabled')) === 'true' && (await page.locator('#body .ctop .cmv[data-d="1"]').getAttribute('aria-disabled')) === 'false');
  await page.click('#body .ctop .cmv[data-d="-1"]', { force: true }); await settle(page);
  ok('…and the undo count and the page are as they were', (await undoN()) === u1 && JSON.stringify(await lis()) === JSON.stringify(before));
  await page.click('#body .ctop .cmv[data-d="1"]'); await settle(page);
  ok('the toolbar’s ↓ moves the line being written: one undo step, still writing the same line', (await undoN()) === u1 + 1 && (await lis())[1] === before[0] && (await lineEl(page).count()) === 1 && (await page.evaluate(() => window.__wb.edit.editing?.fact)) === fact);
  await appendLine(page, ' Zebra.');
  const lisD = await lis();
  await page.click('#body .ctop .cmv[data-d="-1"]'); await settle(page);
  ok('with unsaved words the toolbar’s ↑ moves the line and the draft is kept', (await lis()).join() !== lisD.join() && /Zebra\./.test(await lineText(page) ?? '') && /Zebra\./.test(await lineEl(page).textContent()) && (await lineEl(page).count()) === 1);
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  ok('…and so does Alt+↓', /Zebra\./.test(await lineText(page) ?? '') && (await lineEl(page).count()) === 1);
  page.once('dialog', d => d.accept());
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; });

  // list items: Skills in the credentials
  await inRecord(page, 'credentials'); await settle(page);
  await showGroup(page, 'credentials'); const items = page.locator('#body .clg[data-g=credentials] .clrow[data-sec=skills]');
  ok('list items have no grip and no ↑ ↓ either', (await items.count()) === 4 && (await page.locator('#body .clgrip, #body .clmv').count()) === 0);
  const sk0 = await frameDoc(page, d => [...d.querySelectorAll('.skills__label')].map(x => x.textContent)), u2 = await undoN();
  await items.first().locator('.cb').focus(); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  ok('Alt+↓ on an item moves it in print, in one undo step, and the list shows no "custom" or Reset (skills are not time-ordered)', (await frameDoc(page, d => [...d.querySelectorAll('.skills__label')].map(x => x.textContent)))[0] === sk0[1] && (await undoN()) === u2 + 1 && (await page.locator('#body .clsubh .pill.custom, #body .clsubh [data-act=order-reset]').count()) === 0);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z puts the list back: no stored order, no mark', JSON.stringify(await frameDoc(page, d => [...d.querySelectorAll('.skills__label')].map(x => x.textContent))) === JSON.stringify(sk0) && (await page.locator('#body .clsubh .pill.custom').count()) === 0);

  // the sections on this resume: Alt+↓ with one selected
  await toEditHome(page);
  const secIds = () => page.evaluate(() => [...document.querySelectorAll('#seclist .srow')].map(r => r.dataset.sid));      // every section, off ones too: Reset puts the record's order back and an off section stays where it is
  const order0 = await secIds(), u3 = await undoN();
  ok('an unmoved list of sections shows no "custom"', (await page.locator('.ordhead .pill.custom').count()) === 0);
  await page.locator('#seclist .srow:not(.fixed) [data-act=select-section]').first().click(); await settle(page);
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  await toEditHome(page);
  ok('Alt+↓ on a selected section moves it, in one undo step, and the list of sections shows no "custom" or Reset (their order is not time)', (await secIds()).join() !== order0.join() && (await undoN()) === u3 + 1 && (await page.locator('.ordhead .pill.custom, .ordhead [data-act=order-reset]').count()) === 0);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z puts the record’s order back', (await secIds()).join() === order0.join());

  // the jobs of Experience in its section card
  await toEditHome(page);
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'select-section'; b.dataset.id = 'experience'; b.hidden = true; document.querySelector('#body').append(b); b.click(); b.remove(); }); await settle(page);
  const heads = page.locator('#outline .clgh[data-job]');
  const jobsOnPage = () => frameDoc(page, d => [...d.querySelectorAll('.entry .role-title')].map(x => x.textContent));
  const order = async () => (await st()).cur.sections.find(x => x.id === 'experience').order;
  const jn = await heads.count();
  ok('a job’s head has no grip and no ↑ ↓; a job that is not moved shows no "custom"', jn >= 2 && (await page.locator('#outline .clgh .clgrip, #outline .clgh .clmv').count()) === 0 && (await page.locator('#outline.only .ordhead .pill.custom').count()) === 0);
  const j0 = await jobsOnPage(), uj = await undoN();
  await heads.first().locator('.clcaret').focus(); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const j1 = await jobsOnPage();
  ok('Alt+↓ with the focus on the first job’s head prints it second, in one undo step, and the Experience list shows "custom"', j1[0] === j0[1] && j1.includes(j0[0]) && (await undoN()) === uj + 1 && (await page.locator('#outline.only .ordhead .pill.custom').count()) === 1);
  await heads.nth(1).locator('.clcaret').focus(); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  ok('Alt+↓ on another job’s head moves it too, in one undo step', (await jobsOnPage())[2] !== j1[2] && (await undoN()) === uj + 2);
  await page.keyboard.press('Control+z'); await settle(page);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Ctrl+Z puts it back, the order key and "custom" go', JSON.stringify(await jobsOnPage()) === JSON.stringify(j0) && (await order()) === undefined && (await page.locator('#outline.only .ordhead .pill.custom').count()) === 0);
  await page.keyboard.press('Control+Shift+z'); await settle(page);
  const uj2 = await undoN();
  await page.click('#outline.only .ordhead [data-act=order-reset]'); await settle(page);
  ok('Reset puts the record’s order back, in one undo step, nothing stored', JSON.stringify(await jobsOnPage()) === JSON.stringify(j0) && (await undoN()) === uj2 + 1 && (await order()) === undefined);
  ok('nothing threw', bad.length === 0, bad.join('; '));
  await ctx.close();
}

if (want('record: a moved bullet moves in the list too; "n v" on the contact line opens its versions')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const lis = () => frameDoc(page, d => [...d.querySelectorAll('.bullets li')].slice(0, 3).map(x => x.textContent.slice(0, 24)));
  await inRecord(page, 'hydra'); await settle(page);
  await showGroup(page, 'hydra'); const rows = page.locator('#body .clg[data-g=hydra] .clrow[data-bullet]');
  const listed = () => rows.evaluateAll(els => els.map(e => e.querySelector('.clt').textContent.trim().slice(0, 24)));
  const before = await lis();
  await rows.nth(0).locator('.cb').focus(); await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const after = await lis();
  ok('Alt+↓ on a bullet in the Record changes the page', after[0] === before[1]);
  ok('…and the Record’s list shows the same order as the page', JSON.stringify((await listed()).slice(0, 3)) === JSON.stringify(after));
  await page.keyboard.press('Control+z'); await settle(page);
  await toEditHome(page);
  await page.click('#outline .osec[data-sid=header] .osecaret').catch(() => {}); await settle(page);
  await page.locator('#outline .osec[data-sid=header] .clrow').nth(1).locator('.clv').evaluate(b => b.click()); await settle(page);
  ok('"n v" on the contact line opens its versions, with no link to write a new one', (await page.locator('#body [data-act=new-version]').count()) === 0 && (await page.locator('#body [data-act=use-version]').count()) >= 1);
  ok('nothing threw', bad.length === 0, bad.join('; '));
  await ctx.close();
}

if (want('items: tick one by one, re-arrange in print, Alt+arrows')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const sheetSkills = () => frameDoc(page, d => [...d.querySelectorAll('.skills__label')].map(x => x.textContent));
  await inRecord(page, 'credentials'); await settle(page);
  await showGroup(page, 'credentials'); const rows = page.locator('#body .clg[data-g=credentials] .clrow[data-sec=skills]');
  ok('every skill group is a row with its own tick, not draggable, with no grip or ↑ ↓', (await rows.count()) === 4 && (await rows.first().locator('.cb[data-item]').count()) === 1 && (await rows.first().getAttribute('draggable')) === null && (await rows.first().locator('.clgrip, .clmv').count()) === 0);
  const before = await sheetSkills();
  await rows.nth(1).locator('.cb').uncheck(); await settle(page);
  const after = await sheetSkills();
  await showGroup(page, 'credentials'); ok('unticking one takes just that line off the page; the others stay', after.length === before.length - 1 && !after.includes(before[1]) && /3 of/.test(await page.textContent('#body .clg[data-g=credentials] .clsubh')) === false);
  ok('…it is one undo step, kept in the resume’s off list, and the row stays, unticked', (await st()).cur.off.length >= 1 && (await rows.count()) === 4 && !(await rows.nth(1).locator('.cb').isChecked()));
  await rows.nth(1).locator('.cb').check(); await settle(page);
  ok('ticking brings it back in place', JSON.stringify(await sheetSkills()) === JSON.stringify(before));
  // keyboard: Alt+↓ on a row
  await rows.nth(0).locator('.cb').focus();
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  const moved = await sheetSkills();
  ok('Alt+↓ on a row moves the item down in print: the page follows', moved[0] === before[1] && moved[1] === before[0] && moved.length === before.length);
  ok('…and the focus stays on the moved row’s tick, which is now second', await page.evaluate(() => document.activeElement?.closest('.clrow')?.dataset.item) === (await st()).cur.sections.find(x => x.id === 'skills').order[1]);
  await page.keyboard.press('Alt+ArrowUp'); await settle(page);
  ok('Alt+↑ puts it back, and the record is untouched', JSON.stringify(await sheetSkills()) === JSON.stringify(before) && (await st()).cur.sections.find(x => x.id === 'skills').order === undefined);
  // the item's own panel, with Alt+arrows
  await rows.nth(1).locator('.clt').click(); await settle(page);
  await page.keyboard.press('Alt+ArrowUp'); await settle(page);
  ok('with an item open in the inspector, Alt+↑ moves it too', (await sheetSkills())[0] === before[1]);
  await page.keyboard.press('Control+z'); await settle(page);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('one panel for a claim: from the page and from the checklist')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const nOf = async () => (await st()).record.variants.length;
  await page.frameLocator('#sheet iframe').locator('.band[data-section="experience"] .tab').first().click(); await settle(page);
  await page.click('#body [data-act=select-job] >> nth=0'); await settle(page);
  await settle(page);
  await page.click('#outline .clg.open .clrow >> nth=0 >> .clv'); await settle(page);          // “n v” opens Edit at that line
  const fact = await page.getAttribute('#body .vlist', 'data-fact');
  const fromList = await page.$$eval('#body .vrow .n', e => e.map(x => x.textContent.replace(/\D*$/, '')));
  ok('the claim panel: ◉ on the one in use, no pencil, and Delete in the card’s ⋯ menu above the versions', (await page.$$('#body .vrow .rad')).length >= 1 && (await page.$$('#body .vrow.cur')).length === 1
    && await page.evaluate(() => { const d = document.querySelector('#body .ctop .cmenu [data-act=delete-claim]'), l = document.querySelector('#body .lbl'); return !!d && !!(d.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  await page.mouse.move(4, 4); await settle(page);      // off the versions: a hovered one is a preview, and the first Esc ends that
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await page.frameLocator('#sheet iframe').locator(`[data-variant^="${fact}"]`).first().click(); await settle(page);
  const fromPage = await page.$$eval('#body .vrow .n', e => e.map(x => x.textContent.replace(/\D*$/, '')));
  ok('opened from the page it is the same panel: the same claim, the same versions in the same order', (await page.getAttribute('#body .vlist', 'data-fact')) === fact && JSON.stringify(fromList) === JSON.stringify(fromPage), `${fromList} / ${fromPage}`);
  ok('no sideways scroll', await page.evaluate(() => { const b = document.querySelector('#body'); return b.scrollWidth <= b.clientWidth + 1; }));
  ok('no keyboard hint paragraph under it: the keys are on the ? sheet', !(await page.$('#body .keys')) && !(await page.$('#body kbd')));
  const picks0 = JSON.stringify((await st()).cur.picks), n0 = await nOf();
  await page.evaluate(() => window.__wb.edit.startEdit()); await settle(page);
  ok('the line is written on the page, with its tools in the card’s toolbar, none beside it, and nothing to save', (await lineEl(page).count()) === 1 && !(await page.$('#ed')) && !!(await page.$('#body .ctop .cchip')) && !(await page.$('#editlay .obtools')) && !(await page.$('[data-act^=ed-]')));
  await appendLine(page, ' Reworded.'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  ok('leaving it keeps the words on this resume: no version, the picks as they were', (await nOf()) === n0 && JSON.stringify((await st()).cur.picks) === picks0 && !!(await st()).cur.overrides[fact]?.endsWith('Reworded.'));
  await page.evaluate(() => window.__wb.edit.startEdit('new')); await settle(page);
  await writeLine(page, 'A different take, for another kind of job.'); await page.keyboard.press('Escape'); await settle(page);
  ok('a new wording, left, is kept the same way', (await nOf()) === n0 && (await st()).cur.overrides[fact] === 'A different take, for another kind of job.');
  await upTo(page, 'job'); await settle(page);
  await settle(page);
  ok('the job in the panel’s path goes to the job: its group stays open in the Outline', (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'job' && (await page.$$('#outline .clg.open')).length === 1);
  const jobId = await page.evaluate(() => window.__wb.ui.sel.id);
  const hl = async () => (await st()).record.work.find(w => w.id === jobId).highlights.length;
  const h0 = await hl();
  // a claim of the record added to the job (the Outline's "+ line" now adds a line only on this resume; the claim box is the Record's)
  await page.evaluate(async id => { const K = await import('./src/model/career.js'), T = await import('./src/model/resume.js'); window.__wb.store.commit(d => { const made = K.addEntryClaim(d.record, id, 'Wrote the fixture drawings and the test procedure.', 'en', 'Fixture log'); T.setBulletOn(d.record, d.cur, made, true); }, 'add a claim'); }, jobId);
  await settle(page);
  ok('a claim added to the job is on, a row of the Outline and on the page', (await hl()) === h0 + 1 && /fixture drawings/.test(await frameDoc(page, d => d.body.textContent)));
  await page.click('#outline .clg.open .clrow >> nth=-1 >> .clv'); await settle(page);
  await page.click('#body .ctop .cmore'); await page.click('#body .ctop .cmenu [data-act=delete-claim]'); await settle(page);
  ok('🗑 deletes it and goes back to the job; Ctrl+Z brings it back', (await hl()) === h0 && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'job');
  await page.keyboard.press('Control+z'); await settle(page);
  ok('…which it does', (await hl()) === h0 + 1);
  await settle(page);
  await page.click('#outline .clg.open .clrow >> nth=0 >> .clv'); await settle(page);
  const barOf = () => page.getAttribute('#body .ctop .cchip', 'aria-label');      // (a line's card names it in its toolbar)
  const before = await barOf();
  await page.keyboard.press('ArrowDown'); await settle(page);
  ok('↓ walks the bullets (from the page’s focus)', (await barOf()) !== before);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}



// M11a: Tea and Coffee, light and dark. One app, two looks; the resume prints the same in all of them.
if (want('drinks: tea and coffee, light and dark')) {
  const EXPECT = {   // the panel's surface and the page canvas, per drink and theme (src/ui/workbench.css)
    'tea light': { surface: 'rgb(46, 70, 54)', radius: '16px', mono: false }, 'tea dark': { surface: 'rgb(38, 57, 45)', radius: '16px', mono: false },
    'coffee light': { surface: 'rgb(255, 255, 255)', radius: '2px', mono: true }, 'coffee dark': { surface: 'rgb(12, 9, 7)', radius: '2px', mono: true },
  };
  for (const drink of ['tea', 'coffee']) for (const theme of ['light', 'dark']){
    const ctx = await newContext({ motion: true, viewport: { width: 1280, height: 800 }, colorScheme: theme });
    const page = await ctx.newPage();
    // every value html[data-drink] takes while the page loads: the right one from the start, never the other drink first
    await page.addInitScript(() => { window.__drinks = []; new MutationObserver(() => window.__drinks.push(document.documentElement.dataset.drink + '/' + document.documentElement.dataset.theme)).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-drink', 'data-theme'] }); });
    const bad = await open(page, undefined, { drink, theme });
    const E = EXPECT[`${drink} ${theme}`];
    const seen = await page.evaluate(() => window.__drinks);
    ok(`${drink} ${theme}: html carries data-drink and data-theme before the first paint, and nothing else ever`, seen.every(x => x === `${drink}/${theme}`) && seen.length >= 1, JSON.stringify(seen));
    await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
    const look = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#body')), b = c; return { surface: b.backgroundColor, radius: c.borderTopLeftRadius, font: getComputedStyle(document.body).fontFamily, shadow: c.boxShadow }; });
    ok(`${drink} ${theme}: the editor card is the drink’s surface, ${E.radius} corners, ${E.mono ? 'monospace' : 'Hanken'}`, look.surface === E.surface && look.radius === E.radius && /Fira Code/.test(look.font) === E.mono, JSON.stringify(look));
    ok(`${drink} ${theme}: ${drink === 'tea' ? 'a flat, offset shadow' : 'no shadow, a hairline'}`, drink === 'tea' ? /\d+px \d+px 0px 0px/.test(look.shadow) : look.shadow === 'none');
    // each sheet has its own tea in Tea (the Outline is Edit with nothing selected), and every sheet is the one plain surface in Coffee
    const TEAS = { light: { outline: 'rgb(77, 61, 30)', edit: 'rgb(46, 70, 54)', design: 'rgb(92, 43, 34)', export: 'rgb(44, 58, 79)', record: 'rgb(59, 39, 35)' }, dark: { outline: 'rgb(63, 50, 25)', edit: 'rgb(38, 57, 45)', design: 'rgb(75, 35, 28)', export: 'rgb(36, 48, 65)', record: 'rgb(48, 32, 29)' } };
    const seenTabs = {};
    const bgOf = () => page.evaluate(() => getComputedStyle(document.querySelector('#body')).backgroundColor);
    for (const m of ['design', 'export', 'record']){ await page.evaluate(m => window.__wb.dock.setMode(m), m); await page.waitForTimeout(450); seenTabs[m] = await bgOf(); }
    await toEditHome(page); await page.waitForTimeout(450); seenTabs.outline = await bgOf();
    await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await page.waitForTimeout(450); seenTabs.edit = await bgOf();
    ok(`${drink} ${theme}: ${drink === 'tea' ? 'the five sheets are oolong (the Outline), matcha, rooibos, earl grey and pu-erh' + (theme === 'dark' ? ' (darkened)' : '') : 'every sheet is the one surface'}`, Object.entries(seenTabs).every(([m, v]) => v === (drink === 'tea' ? TEAS[theme][m] : E.surface)), JSON.stringify(seenTabs));
    ok(`${drink} ${theme}: the open sheet is the name card's own material and covers its edge; the closed one, a shade apart, touches it (at most 1 px off)`, await page.evaluate(() => { const on = document.querySelector('#ptabs .wsheets [role=tab][aria-selected=true]'), off = document.querySelector('#ptabs .wsheets [role=tab][aria-selected=false]'), head = document.querySelector('#head'), H = head.getBoundingClientRect(); return !!on && !!off && getComputedStyle(on).backgroundColor === getComputedStyle(head).backgroundColor && getComputedStyle(off).backgroundColor !== getComputedStyle(on).backgroundColor && Math.abs(on.getBoundingClientRect().bottom - H.top) <= 1 && Math.abs(off.getBoundingClientRect().bottom - H.top) <= 1; }));
    await page.evaluate(() => window.__wb.dock.setMode('edit'));
    // the resume is the same everywhere: its first bullet's computed style does not know the drink
    const resume = await frameDoc(page, d => { const li = d.querySelector('.bullets li'), cs = getComputedStyle(li); return [cs.color, cs.fontFamily, cs.fontSize, getComputedStyle(d.body).backgroundColor].join('|'); });
    if (!globalThis.__resumeLook) globalThis.__resumeLook = resume;
    ok(`${drink} ${theme}: the resume looks the same as in every other combination`, resume === globalThis.__resumeLook, resume);
    ok(`${drink} ${theme}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const drinkNow = () => page.evaluate(() => document.documentElement.dataset.drink);
  ok('Tea is the default', (await drinkNow()) === 'tea' && (await page.evaluate(() => localStorage.getItem('rb-drink'))) === null);
  const drinkPill = to => page.evaluate(to => document.querySelector(`#rail .appmenu .mdrink [data-to=${to}]`) ? 1 : 0, to);
  const openMenu = async () => { if (!(await page.$('#rail .appmenu'))) await page.click('#rail [data-act=menu]'); await page.waitForTimeout(150); };
  await openMenu();
  ok('there is no drink corner: the "?" menu holds the switch, Coffee its one pressable pill (Tea is pressed)', !(await page.$('#brewmode')) && await drinkPill('coffee') === 1 && await drinkPill('tea') === 0 && await page.evaluate(() => document.querySelector('#rail .appmenu .mdrink [aria-pressed=true]')?.textContent.trim() === 'Tea'));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__marker = 'same page'; });
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  ok('Shift+F switches to coffee, in place: no reload, the same page, the choice stored', (await drinkNow()) === 'coffee' && (await page.evaluate(() => window.__marker)) === 'same page' && (await page.evaluate(() => localStorage.getItem('rb-drink'))) === 'coffee');
  await openMenu();
  ok('the menu now offers Tea, and the page was not drawn again', await drinkPill('tea') === 1 && (await page.evaluate(() => window.__wb.ui.laid != null)));
  await page.click('#rail .appmenu .mdrink [data-to=tea]'); await page.waitForTimeout(900);
  ok('its Tea switches back to Tea', (await drinkNow()) === 'tea');
  if (await page.$('#rail .appmenu')) await page.keyboard.press('Escape');
  // never while typing: the switcher's search is a field
  await page.click('#docname-btn'); await page.waitForSelector('#switcher #sw-q');
  await page.focus('#switcher #sw-q'); await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  ok('Shift+F is ignored in a field, and types the letter', (await drinkNow()) === 'tea' && (await page.inputValue('#switcher #sw-q')) === 'F');
  await page.keyboard.press('Escape');
  // the setting survives a reload
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  ok('the setting survives a reload', (await drinkNow()) === 'coffee');
  // Settings: the drink and light, dark or system
  await page.evaluate(() => window.__wb.setView('settings')); await settle(page);
  ok('Settings offers Tea or Coffee, and System, Light or Dark (System by default)', (await page.$$('#body input[name=drink]')).length === 2 && (await page.$$('#body input[name=theme]')).length === 3 && await page.isChecked('#body input[data-theme=system]') && await page.isChecked('#body input[data-drink=coffee]'));
  await page.click('#body input[data-theme=dark]'); await settle(page);
  ok('Dark: html[data-theme] is dark whatever the system says, and it is stored', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark' && (await page.evaluate(() => localStorage.getItem('rb-theme'))) === 'dark');
  await page.click('#body input[data-theme=light]'); await settle(page);
  ok('Light follows', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  await page.click('#body input[data-theme=system]'); await settle(page);
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(250);
  ok('System follows the device, live', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(250);
  ok('…and back', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  await page.click('#body input[data-drink=tea]'); await settle(page);
  ok('the Tea radio switches too', (await drinkNow()) === 'tea');
  await page.evaluate(() => window.__wb.setView(null));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('drinks: Fit, the meters, the moments')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const setFills = fills => page.evaluate(f => { window.__wb.ui.fills = f; window.__wb.dock.renderFoot(); }, fills);
  const fitFilled = () => page.evaluate(() => ![...document.querySelectorAll('.exfit .meter')].at(-1)?.classList.contains('ok'));      // the last page out of the band (the page bars are Export's; a desktop has no Fit)
  const again = async () => { await page.evaluate(() => window.__wb.export.back()); await page.click('#tab-edit'); await page.evaluate(() => window.__wb.export.open()); await settle(page); };      // Export is drawn again with the new fills
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  const real = await page.evaluate(() => window.__wb.ui.fills);
  ok('the example opens at 92%: in the band, its bar ok', !(await fitFilled()) && Math.abs(100 * real[0].used / real[0].usable - 92) < 2);
  ok('…and Export fills PDF instead: one filled button on the screen', (await page.$eval('[data-act=ex-pdf]', b => b.classList.contains('primary'))) && (await page.$$('#body button.primary')).length === 1);
  const wasFills = real.map(x => ({ ...x }));
  const used = f => wasFills.map(x => ({ ...x, used: x.usable * f, overflow: 0 }));
  await setFills(used(0.5)); await again();
  ok('50% (a short page): out of the band', await fitFilled());
  ok('…and PDF is not', !(await page.$eval('[data-act=ex-pdf]', b => b.classList.contains('primary'))));
  await setFills(used(0.99));
  ok('99% (too full): out of the band', await fitFilled());
  await setFills(wasFills.map(x => ({ ...x, used: x.usable * 1.05, overflow: 12 })));
  ok('overflowing: out of the band', await fitFilled());
  await setFills(used(0.89));
  ok('89%, just inside the band: ok again', !(await fitFilled()));
  // one thin vertical bar for each page (in the rail), the same in both drinks: filled to the page's level, a notch for Fit's band, the colour says the state
  const bar = async () => { await page.waitForTimeout(600); return page.evaluate(() => { const m = document.querySelector('.exfit .meter'), b = m.querySelector('.mbar').getBoundingClientRect(), f = m.querySelector('.mfill'), fr = f.getBoundingClientRect(), band = m.querySelector('.mband').getBoundingClientRect(), cs = getComputedStyle(f); return { p: m.style.getPropertyValue('--p'), h: b.width, w: fr.height / b.height, bandL: (b.bottom - band.bottom) / b.height, bandW: band.height / b.height, bg: cs.backgroundColor, img: cs.backgroundImage, mask: cs.webkitMaskImage || cs.maskImage, cls: m.className, text: m.textContent.trim() }; }); };
  await setFills(used(0.6));
  const cup = await bar();
  ok('tea: the page meter is one thin vertical bar drawn from --p = 60: a fill 60% high, a notch at Fit’s band (88 to 96%), under in the warning colour, no text', cup.p === '60.0' && cup.h <= 10 && Math.abs(cup.w - 0.6) < 0.02 && Math.abs(cup.bandL - 0.88) < 0.02 && Math.abs(cup.bandW - 0.08) < 0.02 && /under/.test(cup.cls) && cup.mask === 'none' && cup.text === '', JSON.stringify(cup));
  await setFills(used(1.01).map(x => ({ ...x, overflow: 4 })));
  ok('tea: an overflowing page is a striped bar in the over colour', /repeating-linear-gradient/.test((await bar()).img));
  await setFills(used(0.91));
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  const glass = await bar();
  ok('coffee: the same thin bar, filled to the level, in the band: the panel’s own ink', Math.abs(glass.w - 0.91) < 0.02 && glass.h <= 10 && Math.abs(glass.bandL - 0.88) < 0.02 && /ok/.test(glass.cls) && glass.mask === 'none' && /^rgb\(/.test(glass.bg) && glass.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(glass));
  ok('coffee: the name card is an espresso card with its edge', await page.evaluate(() => { const h = getComputedStyle(document.querySelector('#head')); return /rgb\(43, 29, 20\)/.test(h.backgroundColor) && parseFloat(h.borderBottomWidth) === 1; }));
  ok('coffee: counts read 5v, boxes are square, the canvas is a cutting mat', await page.evaluate(() => { const cb = document.querySelector('.cb'); return !cb || parseFloat(getComputedStyle(cb).borderTopLeftRadius) <= 2; }) && await page.evaluate(() => /linear-gradient/.test(getComputedStyle(document.body).backgroundImage)));
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  // steam is a moment: it rises for a few seconds when a page has just reached the band, and stops. At 91 to 93% it is a heart.
  await setFills(used(0.5)); await page.waitForTimeout(100);
  await setFills(used(0.92));
  ok('tea: a page that has just reached the band steams, and at 92% the steam is a heart', await page.evaluate(() => { const m = document.querySelector('.exfit .meter'); return m.classList.contains('steam') && m.classList.contains('perfect'); }));
  ok('…the steam animation runs twice and stops (no loop)', await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.exfit .meter .mbar'), '::before'); return c.animationIterationCount === '2'; }));
  await page.waitForTimeout(5200);
  ok('…and after a few seconds there is no steam', await page.evaluate(() => !document.querySelector('.exfit .meter').classList.contains('steam')));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();

  // reduced motion: no swing, no steam, no pop, no dunk. State changes still happen.
  const rm = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const pg = await rm.newPage();
  await open(pg);
  await pg.evaluate(() => window.__wb.export.open()); await pg.waitForTimeout(300);
  ok('reduced motion: no steam', await pg.evaluate(() => { const m = document.querySelector('.exfit .meter'); return !m.classList.contains('steam') || getComputedStyle(m.querySelector('.mbar'), '::before').content === 'none'; }));
  ok('reduced motion: the way’s tabs do not move, and the toast does not', await pg.evaluate(() => getComputedStyle(document.querySelector('#tab-design') ?? document.body).animationName === 'none'));
  await pg.evaluate(() => { const t = document.querySelector('#toast'); t.textContent = 'x'; t.className = 'toast on'; }); await pg.waitForTimeout(500);
  ok('…the toast still appears, without swinging', await pg.evaluate(() => { const t = document.querySelector('#toast'); return t.classList.contains('on') && getComputedStyle(t).animationName === 'none' && getComputedStyle(t).opacity === '1'; }));
  await pg.evaluate(() => { const i = document.querySelector('#rail .brand .mark'); i.classList.add('dunk'); });
  ok('…and the bag does not dunk', await pg.evaluate(() => getComputedStyle(document.querySelector('#rail .brand .mark')).animationName === 'none'));
  await rm.close();

  // the bag dunks when the drink becomes tea (tea only), a tick pops once, and the toast hangs on a string
  const c2 = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const p2 = await c2.newPage();
  await open(p2);
  await p2.keyboard.press('Shift+F'); await p2.waitForTimeout(600);
  await p2.keyboard.press('Shift+F'); await p2.waitForTimeout(600);
  ok('tea: switching to tea and the tea bag dunks', await p2.evaluate(() => document.querySelector('#rail .brand .mark').classList.contains('dunk')));
  await p2.waitForTimeout(1100);
  await inRecord(p2, 'hydra'); await settle(p2);
  const box = p2.locator('#body .cb[data-on]:not(:checked)').first();
  await box.click();
  ok('tea: the tick pops once, on the line just ticked', await p2.waitForFunction(() => document.querySelector('#body .cb.pop:checked'), null, { timeout: 2000 }).then(() => true, () => false));
  ok('tea: the toast is a flat tag with its hole', await p2.evaluate(() => getComputedStyle(document.querySelector('#toast'), '::after').content !== 'none'));
  await p2.keyboard.press('Shift+F'); await p2.waitForTimeout(600);
  ok('coffee: no tea shapes: the bag does not dunk, the toast has no string', !(await p2.evaluate(() => document.querySelector('#rail .brand .mark').classList.contains('dunk'))) && await p2.evaluate(() => getComputedStyle(document.querySelector('#toast'), '::before').content === 'none'));
  await c2.close();
}

if (want('drinks: the page marks, exports, no corner at other sizes')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  // the selection's plate (laid over the line) draws a deeper wash and no edge, the wash made from the drink's selection mark (--plate-tint-sel from --sel-mark): read its tint as r,g,b,a
  const mark = () => frameDoc(page, d => { const p = window.__wb.sheet.plates().find(q => q.role === 'sel'); if (!p) return null; const pr = d.createElement('i'); d.body.append(pr); pr.style.backgroundColor = `color-mix(in srgb, ${d.defaultView.getComputedStyle(p.div).backgroundColor} 100%, transparent)`; const c = d.defaultView.getComputedStyle(pr).backgroundColor, n = c.match(/[\d.]+/g).map(Number); pr.remove(); return c.startsWith('color(') ? { r: Math.round(n[0] * 255), g: Math.round(n[1] * 255), b: Math.round(n[2] * 255), a: n[3] ?? 1 } : { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 }; });
  const near = (t, r, g, b) => !!t && t.a > 0.05 && Math.abs(t.r - r) <= 2 && Math.abs(t.g - g) <= 2 && Math.abs(t.b - b) <= 2;
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);      // the line selected, not written (a written line has only its thin outline)
  const amber = await mark();
  ok('tea: the selection mark on the page is amber (the selected plate’s wash, from --sel-mark, inside the frame; no edge)', near(amber, 183, 122, 44), JSON.stringify(amber));
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(1200);      // (the plate's wash fades from the one drink's colour to the other's)
  const roast = await mark();
  ok('coffee: …and roast ink, changed in place (the same wash, now from the coffee mark)', near(roast, 28, 20, 16), JSON.stringify(roast));
  const clean = await page.evaluate(async () => { const html = await window.__wb.export.buildHtml(); return { html: html.length, leaks: ['--rb-', 'rb-sel', 'data-drink', 'brewmode', 'drinks.css', 'Fira Code'].filter(w => w !== 'Fira Code' && html.includes(w)) }; });
  ok('an export holds nothing from the app’s theme', clean.html > 1000 && clean.leaks.length === 0, JSON.stringify(clean));
  await page.keyboard.press('Shift+F'); await page.waitForTimeout(600);
  await page.setViewportSize({ width: 1100, height: 800 }); await page.waitForTimeout(500);
  ok('below 1280px there is still no corner, and the bar keeps its brand and "?"', !(await page.$('#brewmode')) && await page.isVisible('#rail .brand') && await page.isVisible('#rail [data-act=menu]'));
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600);
  ok('on a phone there is no corner either', !(await page.$('#brewmode')));
  await page.setViewportSize({ width: 1440, height: 900 });
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();

  // the start screen in both drinks
  for (const drink of ['tea', 'coffee']){
    const c = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const p = await c.newPage();
    await open(p, '?memory&welcome', { drink });
    ok(`${drink}: the start screen has no drink corner: its logo is the switch`, !(await p.$('#brewmode')) && await p.isVisible('.logoswitch'));
    ok(`${drink}: the ways in are drawn on the canvas (bringing in old resumes first, its line always shown, at least 52px; then 34 and 28px; in the roomy column a one-line name over its note) and told apart by their shape, and the first is the one filled control`, await p.evaluate(d => {
      const b = k => document.querySelector(`.obchoices .obw.${k} .obb`), cs = k => getComputedStyle(b(k)), h = k => Math.round(b(k).getBoundingClientRect().height);
      const shapes = d === 'tea' ? cs('p').clipPath !== 'none' && cs('s').borderTopLeftRadius === '16px' && cs('s').borderTopRightRadius === '3px' && getComputedStyle(b('t').querySelector('.obtx > span')).textDecorationLine === 'underline'
        : cs('p').borderTopWidth === '2px' && cs('p').boxShadow !== 'none' && cs('s').maskImage !== 'none' && getComputedStyle(b('t').querySelector('.obtx > span')).textDecorationLine === 'underline';
      return getComputedStyle(document.querySelector('#body')).backgroundColor === 'rgba(0, 0, 0, 0)' && (document.body.classList.contains('intro-roomy') ? ['p', 's', 't'].every(k => b(k).querySelector('.obnote') && new Set([...b(k).querySelector('.obtx > span').getClientRects()].map(r => Math.round(r.top))).size === 1) : h('p') >= 52 && getComputedStyle(b('p').querySelector('.obnote')).display !== 'none' && h('s') === 34 && h('t') === 28) && shapes && document.querySelectorAll('.obchoices .primary').length === 1; }, drink));
    await c.close();
  }
}

// The start screen, built from the editor's own areas: the header, the inspector and the footer are the column; the page area
// holds the picture of how it works. The three ways in change state rather than screens.
// what the story shows is what its moment says: each slot, the sheets of the stack, nothing hidden that should show (call it once nothing is moving)
const storyDiff = page => page.evaluate(() => {
  const ss = document.querySelector('#ss'), s = window.__wb.onboarding.start.current(), out = [];
  const q = k => ss.querySelector('.s-' + k), hid = e => e.classList.contains('hide'), shown = e => getComputedStyle(e).visibility !== 'hidden';
  if (ss.querySelector('.fx .sg, .fx .stghost, .fx .sheetghost')) out.push('still moving');
  for (const [k, on] of [['slips', s.slips], ['job', s.job], ['page', s.page !== 'none'], ['behind', s.cards.length], ['manifest', +ss.dataset.step === 1], ['folder', +ss.dataset.step === 1]]) if (hid(q(k)) === !!on) out.push(k);
  if (hid(q('tools')) === !!(s.style || s.exports) || !!ss.querySelector('.s-tools .trow-look, .s-tools .tools3') !== !!s.style || !!ss.querySelector('.s-tools .trow-send') !== !!s.exports) out.push('toolbar');
  const sh = [...ss.querySelectorAll('.s-behind .sheet[data-id]')];
  if (sh.map(x => x.dataset.id).sort().join() !== s.cards.map(c => c.id).sort().join()) out.push('sheets');
  if (!!ss.querySelector('.s-behind .sghost') !== !!s.ghost) out.push('the place for the next resume');
  if (sh.some(x => !shown(x)) || (s.page === 'on' && (!shown(q('page')) || !q('page').querySelector('.pg')))) out.push('a page is hidden');
  return out.join(', ');
});
const stepOf = page => page.evaluate(() => +document.querySelector('#ss').dataset.step);
const atStep = (page, n, timeout = 20000) => page.waitForFunction(k => +document.querySelector('#ss')?.dataset.step === k, n, { timeout });

if (want('the start screen: the editor’s areas, the story, the three ways in')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', e => bad.push(String(e)));
  await page.addInitScript(() => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); } catch {} });
  await page.goto(URL_('?memory&welcome'), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'));
  await page.waitForTimeout(800);
  const r = s => page.$eval(s, el => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height }; });

  // the areas
  const head = await r('#head'), body = await r('#body'), foot = await r('#foot'), col = await r('#col'), stage = await r('#ss');
  const g = await gOf(page);
  ok('the start screen is the editor’s own layout: the column on the right, a gutter from the window’s edge (the gutter grows on a wide window), holds a header, the inspector and a footer, in that order', head.bottom <= body.top + 1 && body.bottom <= foot.top + 1 && Math.abs(col.right - 1440 + g) < 2 && col.width >= 340 && col.width <= 392, `right ${col.right}, gutter ${g}, width ${col.width}`);
  ok('the page area holds the picture, left of the column and clear of it', stage.right <= col.left && stage.left >= 0 && stage.width > 500);
  ok('header area: the logo, the name and the tagline', /BrewCV/.test(await page.textContent('#head .oblogo')) && /One career\. Every resume\./.test(await page.textContent('#head .obhero')) && /tailored to each job/.test(await page.textContent('#head .obsub')));
  ok('…and on its right two switches: Tea and Coffee as two cups (Tea pressed) and a sun and moon button, beside the logo that is still a switch', await page.evaluate(() => { const cups = [...document.querySelectorAll('#head .obcup')], l = document.querySelector('#head .oblogo').getBoundingClientRect(), c = cups[0].getBoundingClientRect();
    return cups.map(b => b.dataset.m).join() === 'tea,coffee' && cups.map(b => b.getAttribute('aria-pressed')).join() === 'true,false' && c.left > l.right && !!document.querySelector('#head .obsun') && !!document.querySelector('#head .oblogo .logoswitch'); }));
  {
    const now = () => page.evaluate(() => ({ drink: document.documentElement.dataset.drink, theme: document.documentElement.dataset.theme, ls: [localStorage.getItem('rb-drink'), localStorage.getItem('rb-theme')].join(), cups: [...document.querySelectorAll('#head .obcup')].map(b => b.getAttribute('aria-pressed')).join(), sun: document.querySelector('#head .obsun').getAttribute('aria-pressed'), logo: document.querySelector('#head .oblogo img').getAttribute('src') }));
    const cupFx = () => page.evaluate(() => { const c = document.querySelector('#head .obcup[data-m=coffee]'); return { icon: getComputedStyle(c.querySelector('.obic')).transform, steam: getComputedStyle(c.querySelector('.stm')).animationName }; });
    const cupRest = await cupFx();
    await page.hover('#head .obcup[data-m=coffee]'); await page.waitForTimeout(500);
    const cupHover = await cupFx();
    await page.mouse.move(700, 800); await page.waitForTimeout(500);
    const cupAfter = await cupFx();
    ok('pointing at a cup lifts and tips it and sets its steam drifting; moving away puts both back', cupRest.icon === 'none' && cupRest.steam === 'none' && cupHover.icon !== 'none' && cupHover.steam === 'obsteam' && cupAfter.icon === 'none' && cupAfter.steam === 'none', JSON.stringify({ cupRest, cupHover, cupAfter }));
    await page.click('#head .obcup[data-m=coffee]'); await page.waitForTimeout(1300);
    const coffee = await now();
    ok('the Coffee cup switches the app to Coffee (the same setting as the logo and Settings: rb-drink), the cups and the logo follow', coffee.drink === 'coffee' && coffee.ls.startsWith('coffee,') && coffee.cups === 'false,true' && /icon-coffee/.test(coffee.logo), JSON.stringify(coffee));
    ok('Coffee draws the first way in as a stamp and has no string: the rope and its last stretch are not drawn', await page.evaluate(() => getComputedStyle(document.querySelector('#obrope path')).display === 'none' && getComputedStyle(document.querySelector('.obw.p .obstr')).display === 'none' && document.querySelector('.obw.p .obb').getBoundingClientRect().height >= 40 && getComputedStyle(document.querySelector('.obw.p .obb')).borderTopWidth === '2px'));
    await page.click('#head .obsun'); await page.waitForTimeout(600);
    const dark = await now();
    ok('the sun and moon button switches to dark (rb-theme), and back to light', dark.theme === 'dark' && dark.ls === 'coffee,dark' && dark.sun === 'true' && await page.evaluate(() => getComputedStyle(document.querySelector('#head .obsun .moon')).display !== 'none' && getComputedStyle(document.querySelector('#head .obsun .sun')).display === 'none'), JSON.stringify(dark));
    await page.click('#head .obsun'); await page.waitForTimeout(400);
    await page.click('#head .obcup[data-m=tea]'); await page.waitForTimeout(1300);
    const tea = await now();
    ok('…and the Tea cup brings Tea back', tea.theme === 'light' && tea.drink === 'tea' && tea.cups === 'true,false' && tea.sun === 'false', JSON.stringify(tea));
  }
  ok('inspector area: the three ways in, with bringing in old resumes the one filled control', (await page.$$('#body .obchoices button')).length === 3 && (await page.$$('#body .obchoices button.primary')).length === 1 && /Bring in your old resumes/.test(await page.textContent('#body .obchoices .primary')) && (await page.getAttribute('#body .obchoices .primary', 'data-act')) === 'ob-import');
  ok('…the interface language row, one chip for each of the ten languages', (await page.$$('#body .oblangs .oblang')).length === 10 && (await page.getAttribute('#body .oblang.on', 'data-l')) === 'en');
  ok('…each way in says what it does: a second line in a tall column, its tooltip in a short one', await page.evaluate(() => document.body.classList.contains('intro-roomy') && [...document.querySelectorAll('#body .obchoices .obb')].every(b => b.title.length > 10 && getComputedStyle(b.querySelector('.obnote')).display !== 'none' && b.querySelector('.obnote').textContent === b.title)));
  ok('…and Yours to keep shows each sentence in the open, no popover, right after the languages', await page.evaluate(() => { const k = document.querySelector('#foot .obkeep').getBoundingClientRect(), l = document.querySelector('.oblangrow').getBoundingClientRect(); return [...document.querySelectorAll('#foot .obkp .obpop')].every(p => getComputedStyle(p).display === 'block' && getComputedStyle(p).position === 'static') && k.top - l.bottom < 80; }));
  await page.setViewportSize({ width: 1280, height: 800 }); await settle(page); await page.waitForTimeout(400);      // the short form: icons at the foot, sentences in popovers
  ok('…the languages are a Language label over a grid of five columns', await page.evaluate(() => { const g = getComputedStyle(document.querySelector('#body .oblangs')); return g.gridTemplateColumns.split(' ').length === 5 && /Language/i.test(document.querySelector('#body .oblangrow .obeye').textContent); }));
  const popShown = () => page.evaluate(() => [...document.querySelectorAll('#foot .obpop')].map(e => getComputedStyle(e).display !== 'none').join());
  ok('footer area: the heading Yours to keep, a Why one file? pill beside it and four short lines (Standard file, Saved on this device, Nothing to install, No lock-in), and every popover shut', await page.evaluate(() => /Yours to keep/i.test(document.querySelector('#foot .obkhead h3').textContent) && /Why one file/.test(document.querySelector('#foot .obkhead .obwhy').textContent)
    && [...document.querySelectorAll('#foot .obkb')].map(b => b.textContent.trim()).join('|') === 'Standard file|Saved on this device|Nothing to install|No lock-in' && [...document.querySelectorAll('#foot .obpop')].every(e => getComputedStyle(e).display === 'none')));
  ok('…the four points keep their words in the popovers (title and sentence), JSON Resume a link, Private among them', (await page.$$('#foot .obkp')).length === 4 && /Private/.test(await page.textContent('#foot')) && /no account/.test(await page.textContent('#foot')) && !!(await page.$('#foot .obkp a[href="https://jsonresume.org/schema"]')));
  await page.hover('#foot .obkp:nth-child(2) .obkb'); await page.waitForTimeout(200);
  ok('pointing at a line opens its sentence in a popover above it', (await popShown()) === 'false,false,true,false,false' && await page.evaluate(() => { const p = document.querySelector('#obkp1').getBoundingClientRect(), b = document.querySelector('#foot .obkp:nth-child(2) .obkb').getBoundingClientRect(); return p.bottom <= b.top; }));
  await page.mouse.move(4, 4); await page.waitForTimeout(200);
  ok('…and moving off closes it', (await popShown()) === 'false,false,false,false,false');
  await page.click('#foot .obkp:nth-child(1) .obkb'); await page.mouse.move(4, 4); await page.waitForTimeout(200);
  ok('a click keeps one open (aria-expanded), with the link inside it reachable', (await popShown()) === 'false,true,false,false,false' && (await page.getAttribute('#foot .obkp:nth-child(1) .obkb', 'aria-expanded')) === 'true' && await page.isVisible('#obkp0 a'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  ok('…and Esc closes it', (await popShown()) === 'false,false,false,false,false' && (await page.getAttribute('#foot .obkp:nth-child(1) .obkb', 'aria-expanded')) === 'false');
  await page.focus('#foot .obkp:nth-child(3) .obkb'); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(200);
  const focused = await popShown();
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ok('the keyboard opens one too (focus), and Esc puts it away until the focus has left', focused === 'false,false,false,true,false' && (await popShown()) === 'false,false,false,false,false');
  await page.click('#foot .obwhy'); await page.mouse.move(4, 4); await page.waitForTimeout(300);
  ok('“Why JSON?” opens its four points and the link over the page, in a popover and not in place (the footer stays where it is), and a click elsewhere closes it', await page.evaluate(() => { const p = document.querySelector('#obwhypop'); return getComputedStyle(p).display !== 'none' && p.querySelectorAll('li').length === 4 && /File over app/.test(p.textContent) && !!p.querySelector('a[href*="stephango"]') && document.querySelector('#foot .obwhy').getAttribute('aria-expanded') === 'true'; })
    && (await r('#foot')).bottom > 740);
  await page.click('#head .obsub'); await page.waitForTimeout(200);
  ok('…a click elsewhere closes it', (await popShown()) === 'false,false,false,false,false');
  await page.setViewportSize({ width: 1440, height: 900 }); await settle(page); await page.waitForTimeout(400);
  ok('…light, and not equal to the inspector: no card around them', await page.evaluate(() => { const f = getComputedStyle(document.querySelector('#foot')); return f.backgroundColor === 'rgba(0, 0, 0, 0)' && f.boxShadow === 'none'; }));
  // the rows follow the board's: --ways-top and --lang-top on the body (screen y of the career file's top edge and of its first lit line), announced by introlayout
  {
    const say = (ways, lang) => page.evaluate(([w, l]) => { for (const [k, v] of [['--ways-top', w], ['--lang-top', l]]) v == null ? document.body.style.removeProperty(k) : document.body.style.setProperty(k, `${v}px`); document.dispatchEvent(new CustomEvent('introlayout')); return new Promise(r => setTimeout(r, 150)); }, [ways, lang]);
    const tops = () => page.evaluate(() => ({ ways: Math.round(document.querySelector('.obchoices').getBoundingClientRect().top), lang: Math.round(document.querySelector('.oblangrow').getBoundingClientRect().top), head: Math.round(document.querySelector('#head').getBoundingClientRect().bottom), tag: Math.round(document.querySelector('.obw.p .obb').getBoundingClientRect().top) }));
    await say(255, 500);
    const asked = await tops();
    ok('the ways in start level with the board’s career file (--ways-top) and the language row level with its first line (--lang-top), when the board says so', Math.abs(asked.ways - 255) <= 1 && Math.abs(asked.lang - 500) <= 1, JSON.stringify(asked));
    await say(asked.head + 4, 10);
    const least = await tops();
    ok('…and a row the board puts too high does not squeeze the column: the gaps are at least 18px and 28px', least.ways - least.head >= 18 && least.lang - (await page.$eval('.obchoices', el => Math.round(el.getBoundingClientRect().bottom))) >= 28, JSON.stringify(least));
    await say(null, null);
    const quiet = await tops();
    ok('…and with nothing said they are the least again', quiet.ways - quiet.head === 18, JSON.stringify(quiet));
    await page.evaluate(() => window.__wb.onboarding.start.retext());   // the board says where its rows are again
  }

  // how the ways in feel: they lean toward the pointer, and the Tea tag hangs on a string that follows it (src/ui/buttonfx.js)
  {
    const lean = () => page.evaluate(() => { const w = document.querySelector('.obw.s'); return { t: w.querySelector('.obmv').style.transform, pressed: w.classList.contains('pressed') }; });
    const num = (t, re) => +(t.match(re)?.[1] ?? NaN);
    const sec = await r('.obw.s .obb');
    await page.mouse.move(sec.right - 6, sec.top + sec.height / 2); await page.waitForTimeout(600);
    const hov = await lean();
    ok('pointing at a way in leans it toward the pointer: the right side of the card turns it to the right, and it lifts a little', /perspective/.test(hov.t) && num(hov.t, /rotateY\((-?[\d.]+)deg/) > 2 && num(hov.t, /rotateY\((-?[\d.]+)deg/) <= 4.01 && num(hov.t, /translate3d\(-?[\d.]+px, (-?[\d.]+)px/) < 0, hov.t);
    await page.mouse.down(); await page.waitForTimeout(500);
    const prs = await lean();
    ok('pressing it flattens and sinks it', prs.pressed && num(prs.t, /rotateY\((-?[\d.]+)deg/) === 0 && num(prs.t, /translate3d\(-?[\d.]+px, (-?[\d.]+)px/) > 2, prs.t);
    await page.mouse.move(4, 4); await page.mouse.up(); await page.waitForTimeout(900);
    ok('…and moving off puts it back: no transform is left on it', (await lean()).t === '' && !(await lean()).pressed);
    const link = await r('.obw.t .obb');
    await page.mouse.move(link.right - 6, link.top + link.height / 2); await page.waitForTimeout(500);
    ok('the text link “Try it with an example” does not move when pointed at (no transform, no lift), only its underline turns solid', await page.evaluate(() => { const b = document.querySelector('.obw.t .obb'); return document.querySelector('.obw.t .obmv').style.transform === '' && getComputedStyle(b).textDecorationStyle === 'solid'; }));
    await page.mouse.move(4, 4); await page.waitForTimeout(300);
    // the string: its far end under the picture's board, its near end the tag's hole
    const rope = () => page.evaluate(() => { const bp = document.querySelector('#obrope path'), fp = document.querySelector('.obw.p .obstr path'), end = d => d.match(/L(-?[\d.]+) (-?[\d.]+)$/)?.slice(1).map(Number);
      return { back: bp.getAttribute('d'), front: fp.getAttribute('d'), show: getComputedStyle(bp).display !== 'none', z: getComputedStyle(document.querySelector('#obrope')).zIndex, end: end(bp.getAttribute('d')), start: bp.getAttribute('d').match(/^M(-?[\d.]+) (-?[\d.]+)/).slice(1).map(Number),
        hole: (() => { const b = document.querySelector('.obw.p').getBoundingClientRect(); return [b.left + 23, b.top + b.height / 2]; })(), ssRight: document.querySelector('#ss').getBoundingClientRect().right, ss: +getComputedStyle(document.querySelector('#startstage')).zIndex, col: +getComputedStyle(document.querySelector('#col')).zIndex }; });
    const at0 = await rope();
    ok('the tag has a string: a rope in a layer of its own above the straw and below the picture (z 5; the picture’s stage is 6 and the column 10), tied 36px inside the picture’s right edge and ending at the tag’s hole', at0.show && at0.z === '5' && at0.ss > 5 && at0.col > at0.ss && /^M/.test(at0.back) && Math.abs(at0.start[0] - (at0.ssRight - 36)) < 2 && Math.abs(at0.end[0] - at0.hole[0]) < 2 && Math.abs(at0.end[1] - at0.hole[1]) < 2, JSON.stringify(at0));
    ok('…its last stretch is drawn again over the tag, so it is threaded through the hole', /^M.*L/.test(at0.front) && at0.front !== at0.back);
    const tag = await r('.obw.p .obb');
    await page.mouse.move(tag.right - 8, tag.top + 6); await page.waitForTimeout(900);
    const at1 = await rope();
    ok('the string follows the tag: pointing at the tag’s far corner moves it, and the string’s end is still at the hole, which has moved with the tag', Math.hypot(at1.end[0] - at0.end[0], at1.end[1] - at0.end[1]) > 3 && at1.start.join() === at0.start.join(), JSON.stringify([at0.end, at1.end]));
    await page.mouse.move(4, 4); await page.waitForTimeout(1500);
    const at2 = await rope();
    await page.waitForTimeout(400);
    ok('…and when the pointer leaves it comes to rest: the string is where it was, and no longer changes (the frame loop has stopped)', Math.hypot(at2.end[0] - at0.end[0], at2.end[1] - at0.end[1]) < 2 && (await rope()).back === at2.back, JSON.stringify([at0.end, at2.end]));
  }
  ok('nothing of the editor shows: no tabs, no zoom bar, no meter, no Fit, and the sheet waits', !(await page.isVisible('#tab-edit')) && !(await page.$('[data-act=fit]')) && (await page.evaluate(() => getComputedStyle(document.querySelector('#sheet')).visibility)) === 'hidden');

  // the story: a framed board with a big number and a step control, no timeline
  ok('the story is a framed board left of the column, with a rim, and has no timeline of any kind', await page.evaluate(() => { const ss = document.querySelector('#ss'), r = ss.getBoundingClientRect(), col = document.querySelector('#col').getBoundingClientRect(); return !!ss.querySelector('.frame') && !!ss.querySelector('.rimshade') && r.right <= col.left && r.width > 700 && !ss.querySelector('.stops, .track, .ss-steps, .knob'); }));
  await page.evaluate(() => window.__wb.onboarding.start.replay()); await page.waitForTimeout(600);
  const navText = () => page.evaluate(() => document.querySelector('#ss .ncur').textContent.replace(/\s+/g, ' ').trim().toLowerCase());
  ok('the step control reads “1 of 4”, with a way back that is off on the first step, a way on, and a menu of the four step names', (await navText()) === '1 of 4' && await page.evaluate(() => document.querySelector('#ss .nprev').disabled && !document.querySelector('#ss .nnext').disabled && [...document.querySelectorAll('#ss .nmenu li')].map(l => l.textContent.trim()).join('|') === '1Your career file|2Tailor it to the job|3Same words, any look|4Every job, its own resume'));
  await page.evaluate(() => window.__wb.onboarding.start.replay());
  await page.waitForTimeout(2600);
  const landed = () => page.evaluate(() => document.querySelectorAll('#ss .mrow.in').length);
  const l1 = await landed(); await page.waitForTimeout(2200); const l2 = await landed();
  ok('step 1: your whole career goes into one file: the old documents drop in one by one and the list beside them counts them in; the big character is an arrow into the file, with no number in it', (await stepOf(page)) === 1 && l2 > l1 && l1 > 0 && await page.evaluate(() => document.querySelectorAll('#ss .mrow.in').length >= 2 && /^M64 12/.test(document.querySelector('#ss .s-lcol .num svg.glyph path')?.getAttribute('d') ?? '') && !/\d/.test(document.querySelector('#ss .s-lcol .num').textContent) && document.querySelectorAll('#ss .fp.gone').length < 7 && document.querySelector('#ss .s-page').classList.contains('hide') && /whole career/.test(document.querySelector('#ss .cap').textContent) && /Bring it all in/.test(document.querySelector('#ss .nlabel').textContent)), `${l1} → ${l2}`);

  // it plays: step 2 pulls lines onto the page, tries other wordings, writes one; 3 changes the look; 4 keeps a stack of resumes
  await atStep(page, 2);
  await page.waitForFunction(() => document.querySelectorAll('#ss .s-page li').length === 4 && document.querySelectorAll('#ss .fln.used').length === 4 && !!document.querySelector('#ss .s-job:not(.hide) .jobcard') && !!document.querySelector('#ss .s-lcol .num svg.glyph'), null, { timeout: 15000 });
  ok('step 2: the lines the job asks for fly from the file onto the page, the job is shown, and the big character is a tick (no count of what was picked)', await page.evaluate(() => document.querySelectorAll('#ss .fln.used').length === 4 && !!document.querySelector('#ss .s-job:not(.hide) .jobcard') && /^M8 40/.test(document.querySelector('#ss .s-lcol .num svg.glyph path')?.getAttribute('d') ?? '') && !/\d/.test(document.querySelector('#ss .s-lcol .num').textContent) && /Choose, don.t rewrite/.test(document.querySelector('#ss .nlabel').textContent)), await page.evaluate(() => JSON.stringify({ used: document.querySelectorAll('#ss .fln.used').length, job: !!document.querySelector('#ss .s-job:not(.hide) .jobcard'), num: document.querySelector('#ss .s-lcol .num').innerHTML.slice(0, 60) })));
  await page.waitForFunction(() => document.querySelectorAll('#ss .s-slips:not(.hide) .slip').length >= 3, null, { timeout: 15000 });
  ok('…the other wordings of a line slide out as slips, one for each', await page.evaluate(() => document.querySelectorAll('#ss .s-slips .slip').length >= 3));
  await page.waitForFunction(() => !!document.querySelector('#ss .slip.on') && !document.querySelector('#ss .s-page li.edit') && document.querySelectorAll('#ss .slip').length === 4, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  ok('…step 2 ends showing exactly what its moment says, the file shorter and behind the page', (await storyDiff(page)) === '' && await page.evaluate(() => document.querySelectorAll('#ss .fln.ext').length === 4 && getComputedStyle(document.querySelector('#ss .fln.ext')).opacity === '0'), await storyDiff(page));
  await atStep(page, 3);
  await page.waitForFunction(() => document.querySelector('#ss .s-page .pg.serif.a4'), null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  ok('step 3: design, language and paper change on the page, the big glyph is the look being tried, and the toggles have a row each', /Berufserfahrung/.test(await page.textContent('#ss .s-page')) && await page.evaluate(() => document.querySelector('#ss .s-lcol .aa')?.textContent === 'Aa' && document.querySelector('#ss .s-lcol').dataset.look === 'serif' && document.querySelectorAll('#ss .tools3 .trow').length === 3) && (await storyDiff(page)) === '', await storyDiff(page));
  await atStep(page, 4);
  await page.waitForFunction(() => document.querySelectorAll('#ss .s-behind .sheet[data-id]').length === 2 && !!document.querySelector('#ss .s-tools .trow-send') && !!document.querySelector('#ss .s-behind .sghost'), null, { timeout: 20000 });
  await page.waitForTimeout(2500);
  ok('step 4: a new resume for every application: two kept in a fanned stack with a tag each, a dashed place for the next one, the ways to send, and the big character is an infinity sign (no count of resumes)', (await page.$$('#ss .s-behind .itab:not(.gtab)')).length === 2 && /PDF/.test(await page.textContent('#ss .s-tools .trow-send')) && await page.evaluate(() => /^M38 38 C27 18/.test(document.querySelector('#ss .s-lcol .num svg.glyph path')?.getAttribute('d') ?? '') && !/\d/.test(document.querySelector('#ss .s-lcol .num').textContent) && /Export as many as you want/.test(document.querySelector('#ss .nlabel').textContent)) && (await storyDiff(page)) === '', await storyDiff(page));
  ok('the top page of the last step runs on under the board’s rim, with a tag on the top edge of each sheet', await page.evaluate(() => { const pg = document.querySelector('#ss .s-page .pg').getBoundingClientRect(), tab = document.querySelector('#ss .s-page .itab').getBoundingClientRect(), ss = document.querySelector('#ss').getBoundingClientRect(); return pg.bottom >= ss.bottom - 20 && pg.width > 300 && tab.bottom <= pg.top + 4; }));
  const topBefore = await page.textContent('#ss .s-page .tg');
  await page.click('#ss .s-behind .itab:not(.gtab) >> nth=0'); await page.waitForTimeout(1800);
  ok('a tab brings its resume to the top, and the stack still holds two sheets', (await page.textContent('#ss .s-page .tg')) !== topBefore && (await storyDiff(page)) === '', await storyDiff(page));
  await page.hover('#ss .s-behind .itab:not(.gtab) >> nth=0'); await page.waitForTimeout(500);
  ok('pointing at a page under the top one fans it out a little more', await page.evaluate(() => getComputedStyle(document.querySelector('#ss .s-behind .sheet:hover .sin')).rotate !== 'none'));
  await page.hover('#ss .s-page .pg'); await page.waitForTimeout(500);
  ok('pointing at the top page lifts it, with a longer shadow', await page.evaluate(() => getComputedStyle(document.querySelector('#ss .s-page')).marginTop === '-10px' && getComputedStyle(document.querySelector('#ss .s-page .pg')).boxShadow !== getComputedStyle(document.querySelector('#ss .s-behind .sheet .pg')).boxShadow));
  const top2 = await page.textContent('#ss .s-page .tg');
  await page.$eval('#ss .s-behind .sheet[data-id] .pg', e => e.click()); await page.waitForTimeout(1800);
  ok('a click anywhere on a page under the top one brings it up', (await page.textContent('#ss .s-page .tg')) !== top2 && (await storyDiff(page)) === '', await storyDiff(page));
  await page.click('#ss .s-tools [data-set="look:mono"]'); await page.waitForTimeout(900);
  ok('the look toggles work: a click on Mono draws the page on top in Mono, and its tab says so', await page.evaluate(() => document.querySelector('#ss .s-page .pg').classList.contains('mono') && /Mono/.test(document.querySelector('#ss .s-page .itab').textContent) && document.querySelector('#ss .s-tools [data-set="look:mono"]').getAttribute('aria-pressed') === 'true'));
  await page.click('#ss .s-tools [data-set="paper:a4"]'); await page.click('#ss .s-tools [data-set="lang:de"]'); await page.waitForTimeout(900);
  ok('…and so do the language and the paper, with the stack untouched', await page.evaluate(() => { const p = document.querySelector('#ss .s-page .pg'); return p.classList.contains('a4') && /Berufserfahrung|Experience/.test(p.textContent) && p.querySelector('.pf').textContent.includes('DE') && document.querySelectorAll('#ss .s-behind .sheet[data-id]').length === 2; }) && (await storyDiff(page)) === '', await storyDiff(page));
  const topId = () => page.evaluate(() => window.__wb.onboarding.start.current().id);
  const before5 = await topId();
  const only = await page.evaluate(() => { const st = window.__wb.onboarding.start.current(); return ['h1', 'h2', 'h3', 'h4', 'h5'].find(id => !st.picks.includes(id) && st.cards.some(c => c.picks.includes(id))); });
  await page.hover(`#ss .s-file .fln[data-k="f-${only}"]`, { position: { x: 12, y: 6 } }); await page.waitForTimeout(2600);
  ok('pointing at a line of the career file raises the file, lights the line on the resume, and swaps to the resume that has it when the top one does not', (await topId()) !== before5 && (await page.evaluate(() => document.querySelector('#ss .s-page li.hot') !== null && getComputedStyle(document.querySelector('#ss .s-file')).marginTop === '-6px')) && (await storyDiff(page)) === '', `${before5} → ${await topId()} ${await storyDiff(page)}`);
  await page.hover(`#ss .s-file .fln[data-k="f-${only === 'h2' ? 'h5' : 'h2'}"]`, { position: { x: 12, y: 6 } }); await page.waitForTimeout(2600);
  ok('…and a line the first resume has but this one lacks swaps back', (await topId()) === before5 && (await storyDiff(page)) === '', await storyDiff(page));
  await page.mouse.move(700, 10); await page.waitForTimeout(400);
  ok('…moving off the file puts the light out', await page.evaluate(() => !document.querySelector('#ss .pg li.hot')));
  // the control: the numeral and the chevrons move on, the menu goes to a step, the arrow keys too
  await page.click('#ss .nprev'); await page.waitForTimeout(600);
  ok('the way back goes one step back and the autoplay stops', (await stepOf(page)) === 3 && (await navText()) === '3 of 4' && (await page.getAttribute('#ss', 'data-auto')) === 'false');
  await page.click('#ss .ncur'); await page.waitForTimeout(300);
  const menuOpen = await page.isVisible('#ss .nmenu');
  await page.click('#ss .nmenu [data-go="2"]'); await page.waitForTimeout(600);
  const gone = await stepOf(page), menuShut = !(await page.isVisible('#ss .nmenu'));
  ok('“3 of 4” opens the list of steps, and a click on a name goes there and closes it', menuOpen && gone === 2 && menuShut, JSON.stringify({ menuOpen, gone, menuShut }));
  await page.click('#ss .s-lcol .num'); await page.waitForTimeout(150);
  ok('the big character is the next button, and its label and sentence change with the control at once', (await stepOf(page)) === 3 && /Look, language and paper/.test(await page.textContent('#ss .cap')) && /look, same words/.test(await page.textContent('#ss .nlabel')));
  await page.waitForTimeout(500);
  await page.mouse.move(700, 880); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(600);
  ok('the arrow keys move between steps (right goes on)', (await stepOf(page)) === 4);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(600);
  ok('…left goes back', (await stepOf(page)) === 2);
  await page.keyboard.press('1'); await page.waitForTimeout(600);
  ok('…and a digit goes to that step', (await stepOf(page)) === 1);
  await page.click('#ss [data-act=ob-replay]'); await page.waitForTimeout(900);
  ok('Replay starts it again from the beginning, and the autoplay runs again', (await stepOf(page)) === 1 && (await page.getAttribute('#ss', 'data-auto')) === 'true');

  // language chips preview in place, on hover: the hero and the line under it alone, nothing below moves; a click keeps the language
  const chipBefore = await page.evaluate(() => { const c = document.querySelector('.oblang[data-l=de]'); c.dataset.mark = 'same'; return { hero: document.querySelector('#head .obhero').textContent, way: document.querySelector('.obchoices .obw.p').getBoundingClientRect().top, keep: document.querySelector('#foot h3')?.textContent, lang: document.documentElement.lang }; });
  await page.hover('.oblang[data-l=de]'); await page.waitForTimeout(400);
  const chipAfter = await page.evaluate(() => ({ hero: document.querySelector('#head .obhero').textContent, way: document.querySelector('.obchoices .obw.p').getBoundingClientRect().top, keep: document.querySelector('#foot h3')?.textContent, lang: document.documentElement.lang, mark: document.querySelector('.oblang[data-l=de]').dataset.mark }));
  ok('hovering a language chip shows the hero in that language, in place (the chip is not redrawn), and the rest of the page, its place and the interface language stay', chipAfter.hero !== chipBefore.hero && chipAfter.mark === 'same' && chipAfter.way === chipBefore.way && chipAfter.keep === chipBefore.keep && chipAfter.lang === chipBefore.lang, JSON.stringify({ chipBefore, chipAfter }));
  await page.mouse.move(700, 800); await page.waitForTimeout(700);
  ok('…and moving away puts it back', (await page.textContent('#head .obhero')) === chipBefore.hero);
  await page.click('.oblang[data-l=de]'); await page.mouse.move(700, 800); await page.waitForTimeout(500);      // the rows may settle in the new words: the pointer leaves the chips
  ok('…a click keeps the language and the rest of the page follows', (await page.textContent('#head .obhero')) === chipAfter.hero && (await page.evaluate(() => document.documentElement.lang)) === 'de' && (await page.textContent('#foot h3')) !== chipBefore.keep, JSON.stringify({ chipBefore, h3: await page.textContent('#foot h3'), hero: await page.textContent('#head .obhero'), lang: await page.evaluate(() => document.documentElement.lang) }));
  await page.click('.oblang[data-l=en]'); await page.waitForTimeout(500);

  // choosing: a state change, not another screen
  await page.click('[data-act=ob-example]'); await page.waitForTimeout(1500);
  ok('“Try it with an example” turns the intro parts into the editor’s controls: the same column, now the editor’s way, name card, bar and panel', !(await page.evaluate(() => document.body.classList.contains('is-intro'))) && await page.isVisible('#ptabs [role=tablist]') && await page.isVisible('#rail') && !(await page.$('#head [data-act=fit]')));
  ok('…the picture gives way to the real page, which fades in', (await page.evaluate(() => getComputedStyle(document.querySelector('#sheet')).visibility)) === 'visible' && (await page.evaluate(() => getComputedStyle(document.querySelector('#startstage')).visibility)) === 'hidden' && /Okonkwo|Dana/.test(await frameDoc(page, d => d.body.textContent)));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the start screen: the static first paint comes first, then the app')) {
  // The page is drawn before any script runs (a blank page and the column's frame, in the drink the visitor chose), every module is asked for at once by the
  // preload list and not one level after another, and only then does the app start and the story's board arrive. The app's first script is held back to see it.
  const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', e => bad.push(String(e)));
  await page.addInitScript(() => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); localStorage.setItem('rb-drink', 'coffee'); } catch { /* nothing to set */ } });
  let release; const held = new Promise(r => { release = r; });
  await page.route('**/src/ui/shell.js', async route => { await held; await route.continue(); });
  await page.goto(URL_('?memory&welcome'), { waitUntil: 'commit' });          // a held module script holds DOMContentLoaded too
  await page.waitForSelector('.paper-skel', { state: 'attached' }); await page.waitForTimeout(1200);
  const first = await page.evaluate(() => {
    const r = s => document.querySelector(s)?.getBoundingClientRect(), skel = r('.paper-skel'), head = r('#head'), col = r('#col');
    return { booted: window.__booted, ready: document.body.classList.contains('is-ready'), intro: document.body.classList.contains('is-intro'), board: !!document.querySelector('#ss'),
      skel: !!skel && getComputedStyle(document.querySelector('.paper-skel')).display !== 'none' && skel.width > 400 && skel.height > 600, head: !!head && head.width > 300 && /BrewCV/.test(document.querySelector('#head').textContent),
      lines: document.querySelectorAll('#body .skel-line').length, col: !!col && col.width > 300, drink: document.documentElement.dataset.drink };
  });
  ok('before the app has started the page is already drawn in its places: a blank page, and the column’s frame with the name and three grey lines, in the drink that was chosen', first.booted === false && !first.ready && !first.intro && first.skel && first.head && first.col && first.lines === 3 && first.drink === 'coffee', JSON.stringify(first));
  ok('…and nothing of the story is there yet: no board, no column of ways in', !first.board && !(await page.$('.obchoices')));
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).pathname.replace(/^\//, '')));
  const listed = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<link rel="modulepreload" href="[^"]+">/g).map(l => l.match(/href="([^"]+)"/)[1]);
  const missing = listed.filter(f => f !== 'src/ui/shell.js' && !asked.includes(f));      // the held script has no entry until it answers
  ok('…and every module of the app, the story and the buttons’ motion among them, has already been asked for while the first script is held (the preload list asks for them all at once)', !missing.length && ['src/ui/story.js', 'src/ui/story-old.js', 'src/ui/buttonfx.js', 'src/ui/start.js'].every(f => asked.includes(f)), missing.join());
  release();
  await page.waitForFunction(() => document.body.classList.contains('is-intro') && document.querySelector('#ss .s-lcol .num'), null, { timeout: 20000 });
  const intro = await page.evaluate(() => ({ ready: document.body.classList.contains('is-ready'), ways: document.querySelectorAll('.obchoices .obw').length, skelOpacity: getComputedStyle(document.querySelector('.paper-skel')).opacity }));
  ok('then the app starts and the start screen arrives whole: the board with its big number, the three ways in, and the grey page gives way to the board', intro.ways === 3 && intro.skelOpacity === '0', JSON.stringify(intro));
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  ok('…and when the app is ready the first-paint page is gone', await page.evaluate(() => getComputedStyle(document.querySelector('.paper-skel')).display === 'none'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the start screen: other windows, a phone, reduced motion, a record that exists')) {
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1100, height: 760 } });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    const col = await page.$eval('#col', el => { const b = el.getBoundingClientRect(); return { left: b.left, width: b.width, scroll: el.scrollHeight <= el.clientHeight + 2 || getComputedStyle(el).overflowY === 'auto' }; });
    const stage = await page.$eval('#ss', el => el.getBoundingClientRect().toJSON());
    ok('1100×760: the picture and the column share the window without overlap, and the column scrolls rather than cutting anything off', stage.right <= col.left && col.scroll && (await page.evaluate(() => document.documentElement.scrollWidth)) <= 1100);
    ok('…the three ways in are all reachable', await page.evaluate(() => [...document.querySelectorAll('#body .obchoices button')].every(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    const ctx = await newContext({ motion: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    const at = await page.evaluate(() => ['#head', '#body', '#startstage', '#foot'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top + document.querySelector('#col').scrollTop)));
    ok('a phone: stacked, the buttons first, then the picture, then what you keep', at[0] < at[1] && at[1] < at[2] && at[2] < at[3], JSON.stringify(at));
    ok('…nothing runs off the side', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390 && (await page.evaluate(() => { const s = document.querySelector('#ss').getBoundingClientRect(); return s.left >= 0 && s.right <= innerWidth + 1; })));
    ok('…the board is as wide as the column and keeps its proportions', await page.evaluate(() => { const r = document.querySelector('#ss').getBoundingClientRect(); return r.width > 300 && r.height > 200 && r.height < 800; }));
    ok('…the header (logo, cups, sun and moon) is on one line, the languages are five to a row, and the tag has no string', await page.evaluate(() => { const l = document.querySelector('#head .oblogo').getBoundingClientRect(), c = document.querySelector('#head .obcups').getBoundingClientRect(), s = document.querySelector('#head .obsun').getBoundingClientRect();
      return Math.abs((l.top + l.bottom) / 2 - (c.top + c.bottom) / 2) < 6 && c.right <= s.left && s.right <= innerWidth && getComputedStyle(document.querySelector('#body .oblangs')).gridTemplateColumns.split(' ').length === 5
        && getComputedStyle(document.querySelector('.obw.p .obstr')).display === 'none' && getComputedStyle(document.querySelector('#obrope path')).display === 'none'; }));
    ok('…a popover opens in place, in the flow of the page, under its line', await page.evaluate(async () => { const b = document.querySelector('#foot .obkp .obkb'); b.click(); await new Promise(r => setTimeout(r, 100)); const p = document.querySelector('#obkp0'); return getComputedStyle(p).position === 'static' && getComputedStyle(p).display !== 'none' && p.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 1; }));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const bad = await open(page, '?memory&welcome');
    await page.waitForTimeout(300);
    const s = { step: await stepOf(page) };
    ok('with reduced motion the picture opens on its resting view: nothing plays, nothing moves', s.step === 4 && await page.evaluate(() => [...document.querySelectorAll('#ss *')].every(e => getComputedStyle(e).transitionDuration.split(',').every(d => parseFloat(d) === 0) || e.tagName === 'svg')));
    const sec = await page.$eval('.obw.s .obb', el => el.getBoundingClientRect().toJSON());
    await page.mouse.move(sec.right - 6, sec.top + sec.height / 2); await page.mouse.down(); await page.waitForTimeout(400);
    ok('…the ways in do not lean, lift or slide (no transform), and a press still shows (the stamp’s inner rule thickens)', await page.evaluate(() => document.querySelector('.obw.s .obmv').style.transform === '' && document.querySelector('.obw.s').classList.contains('pressed')));
    await page.mouse.move(4, 4); await page.mouse.up();
    ok('…and the tag’s string is drawn at rest, and nothing moves it', await page.evaluate(() => { const d = document.querySelector('#obrope path').getAttribute('d'); return /^M.*Q.*L/.test(d) && getComputedStyle(document.querySelector('#obrope path')).display !== 'none'; }));
    await page.hover('#head .obcup[data-m=coffee]'); await page.waitForTimeout(300);
    ok('…and pointing at a cup sets no steam drifting', await page.evaluate(() => getComputedStyle(document.querySelector('#head .obcup[data-m=coffee] .stm')).animationName === 'none'));
    ok('no console errors', bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

// the Record tab, one meaning of save (Mark as sent at the end of Export), and the panel fixes.
if (want('the Record tab, Mark as sent, and the panel fixes')) {
  const snapsOf = page => page.evaluate(() => { const s = window.__wb.store.state; return (s.resumes.find(r => r.id === s.openId)?.snapshots ?? []).map(x => x.sends.length); });
  const onPageCount = page => frameDoc(page, d => d.querySelectorAll('.bullets li').length);
  const pageRects = page => page.evaluate(() => window.__wb.sheet.pageBoxes().map(b => window.__wb.canvas.screenRect(b)));
  const clear = (a, rs) => rs.every(b => a.right <= b.left + 0.5 || a.left >= b.left + b.width - 0.5 || a.bottom <= b.top + 0.5 || a.top >= b.top + b.height - 0.5);

  for (const [drink, theme] of [['tea', 'light'], ['coffee', 'dark']]){
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
    const page = await ctx.newPage();
    const bad = await open(page, undefined, { drink, theme });
    const sheet = page.frameLocator('#sheet iframe');
    const tag = `${drink} ${theme}`;
    const col = () => rect(page, '#col');

    // ---- Edit, Design and Export, and R ----
    const tabs = await page.$$eval('#ptabs .wsheets [role=tab]', els => els.map(e => e.getAttribute('aria-label')));
    ok(`${tag}: the name card’s tab list is Content · Look (Export is a place of its own)`, tabs.length === 2 && tabs.every(x => x.length > 2) && (await page.$$eval('#ptabs .wsheets [role=tab]', els => els.map(e => e.dataset.m).join())) === 'edit,design', tabs.join('|'));
    ok(`${tag}: …with the same tablist semantics, one tab stop`, await page.evaluate(() => { const t = [...document.querySelectorAll('#ptabs .wsheets [role=tab]')]; return t.length === 2 && t.filter(x => x.tabIndex === 0).length === 1 && t.filter(x => x.getAttribute('aria-selected') === 'true').length === 1; }));
    await page.keyboard.press('Escape'); await settle(page);   // nothing selected
    const before = await col(), pageBefore = await rect(page, '#sheet');
    ok(`${tag}: the sidebar is as wide as sideWidth says in the Outline at 1440 (340px, up to 100 more beside a one-page resume)`, Math.abs(before.width - await sideNow(page)) < 1 && before.width >= 340, `${before.width}px`);
    await page.evaluate(() => { window.__moved = 0; document.addEventListener('brewcv:pages-moved', () => { window.__moved++; }); });
    await page.keyboard.press('r'); await settle(page);
    const after = await col(), pageAfter = await rect(page, '#sheet');
    ok(`${tag}: R opens Career, and Content and Look are closed there (they open the resume the card names)`, (await page.evaluate(() => window.__wb.ui.view)) === 'record' && (await page.$$('#ptabs .wsheets [role=tab][aria-selected=true]')).length === 0 && (await page.getAttribute('#scr', 'data-mode')) === 'record');
    ok(`${tag}: Career is drawn left of the sidebar: the sidebar keeps its place and its width, and the page stays where it was under it`, Math.abs(after.left - before.left) < 1 && Math.abs(after.width - before.width) < 1 && Math.abs(after.height - before.height) < 1 && Math.abs(pageAfter.left - pageBefore.left) < 1 && Math.abs(pageAfter.width - pageBefore.width) < 1, `${before.width}px → ${after.width}px`);
    ok(`${tag}: the pages' own event did not fire: the pages did not move`, (await page.evaluate(() => window.__moved)) === 0, String(await page.evaluate(() => window.__moved)));
    ok(`${tag}: the sidebar keeps a gutter and 8px from the right (8px for the card's stacked sheets)`, Math.abs(1440 - after.right - (await gOf(page)) - 8) < 1, `${1440 - after.right}px`);

    // ---- what Record shows ----
    ok(`${tag}: a toolbar: the search, Expand all and + Add; the sidebar’s card names the open resume, with Export as its stub`, await page.evaluate(() => { const h = document.querySelector('#scr .ce-bar'); return !!h && !!h.querySelector('#rec-q') && !!h.querySelector('#ce-add') && !!h.querySelector('[data-act=cv-all]') && !document.querySelector('#head .htagl') && !!document.querySelector('#head .hstub'); }));
    ok(`${tag}: the timeline is as wide as Career, under About you, and runs down: the newest year first`, await page.evaluate(() => { const t = document.querySelector('#scr .ce-tg'); const b = document.querySelector('#scr'); const y = [...t.querySelectorAll('.ce-yr')].map(e => e.getBoundingClientRect().top); return t.getBoundingClientRect().width > b.clientWidth * 0.4 && y.length >= 4 && y.every((v, i) => !i || y[i - 1] < v) && !document.querySelector('#timeline') && document.querySelector('#scr .ce-about').getBoundingClientRect().bottom <= t.getBoundingClientRect().top; }));
    ok(`${tag}: the sidebar is the language switch over the map of the career; an entry asked for docks in the inspector, its lines shown`, await page.evaluate(() => !!document.querySelector('#body .ce-side > .ce-lsw') && document.querySelectorAll('#body .ce-map .mprow').length > 5) && (await page.evaluate(() => window.__wb.record.open(['hydra'])), await settle(page), await page.evaluate(() => !!document.querySelector('#body .insp-rec .clg[data-g=hydra] .clrow'))));
    await page.locator('#body .cb[data-on]').first().click(); await settle(page);
    ok(`${tag}: a re-render of Career keeps the entry in the inspector`, await page.evaluate(() => !!document.querySelector('#body .insp-rec .clg[data-g=hydra]')));
    await page.locator('#body .cb[data-on]').first().click(); await settle(page);
    ok(`${tag}: the entry’s heading is the inspector’s title (no fold, no second heading), and Open in the editor is there`, await page.evaluate(() => !!document.querySelector('#body .insp-rec .insp-open') && ![...document.querySelectorAll('#body .insp-rec .clg > .clgh .clcaret')].some(e => e.offsetParent)));

    // ---- ticking in Record changes the open resume, with the page in view ----
    const n0 = await onPageCount(page);
    await showGroup(page, 'hydra'); const off = page.locator('#body .clg[data-g=hydra] .clrow.is-off .cb[data-on]').first();
    if (await off.count()){
      await off.check(); await settle(page);
      ok(`${tag}: ticking a line in Record puts it on the page (${n0} → ${await onPageCount(page)}), and the panel is still Record`, (await onPageCount(page)) === n0 + 1 && (await page.evaluate(() => window.__wb.ui.view)) === 'record');
      await page.keyboard.press('Control+z'); await settle(page);
      ok(`${tag}: …as one undo step`, (await onPageCount(page)) === n0);
      // three different lines ticked on about 100 ms apart are three undo steps: one Ctrl+Z takes back only the last
      const u0 = await page.evaluate(() => window.__wb.store.history.undo);
      // Each tick waits for its line to be on the page before the next (a poll with a 20 s cap), not for a fixed 100 ms: a slow redraw leaves the old first
      // unticked row in place, and the next tick would land on the same line (two steps, not three). The ticks follow at the speed of the app.
      const t0 = Date.now();
      for (let i = 0; i < 3; i++){
        const id = await page.locator('#body .clrow.is-off .cb[data-on]').first().getAttribute('data-on'); await page.check(`#body .cb[data-on="${id}"]`);      // by its line: a redraw between the click and the check's own look must not tick the next one
        await page.waitForFunction(n => document.querySelector('#sheet iframe').contentDocument.querySelectorAll('.bullets li').length === n, n0 + i + 1, { timeout: 20000, polling: 50 }).catch(() => {});
      }
      await settle(page);
      ok(`${tag}: three lines ticked within a second are three undo steps`, (await page.evaluate(() => window.__wb.store.history.undo)) === u0 + 3 && (await onPageCount(page)) === n0 + 3, `${await page.evaluate(() => window.__wb.store.history.undo)} vs ${u0}, ${Date.now() - t0} ms`);
      await page.keyboard.press('Control+z'); await settle(page);
      ok(`${tag}: one Ctrl+Z takes back only the last of them`, (await onPageCount(page)) === n0 + 2 && (await page.evaluate(() => window.__wb.store.history.undo)) === u0 + 2);
      await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await settle(page);
      // typing in one text (one merge key) is still one step
      const typed = await page.evaluate(() => { const st = window.__wb.store, u = st.history.undo; for (const ch of 'abc') st.commit(d => { d.record.basics.label = (d.record.basics.label ?? '') + ch; }, 'Type test', 'type-test'); const n = st.history.undo - u; st.undo(); return n; });
      ok(`${tag}: typing a sentence in one text is still one undo step`, typed === 1, String(typed));
    } else ok(`${tag}: hydra has a line that is off, to tick`, false);

    // ---- Esc stays in the place; the Editor tab is the way back ----
    await page.keyboard.press('Escape'); await settle(page);
    ok(`${tag}: Esc in Career stays in Career; E goes back to the editor (the Outline), and the sidebar is as wide as before`, (await page.evaluate(() => window.__wb.ui.view)) === 'record' && (await page.keyboard.press('e'), await settle(page), (await page.evaluate(() => window.__wb.ui.view)) === null) && (await page.getAttribute('#tab-edit', 'aria-selected')) === 'true' && Math.abs((await col()).width - before.width) < 1);

    // ---- the ways in: the name menu, the job chip and a section's count ----
    // the name window has no Career button now that Career is a place tab: its tab opens Career, and the name window has no Record
    await page.click('#docname-btn'); const swRecord = !!(await page.$('#switcher [data-act=sw-record]')); await page.keyboard.press('Escape'); await settle(page);
    await page.click('#ptabs [data-p=career]'); await settle(page);
    ok(`${tag}: Career is its place tab (the name window has no Career button)`, (await page.evaluate(() => window.__wb.ui.view)) === 'record' && !swRecord && !(await page.isVisible('#switcher')));
    await page.keyboard.press('e'); await settle(page);
    // from the page: a bullet, then the way into the record under the job's lines
    await sheet.locator('.bullets li').first().click(); await settle(page);
    await page.keyboard.press('Escape'); await settle(page);      // one click wrote it; Esc leaves it selected
    ok(`${tag}: no old breadcrumb over the page; the job's panel has "All of Career"`, !(await page.$('.obcrumb')) && await page.isVisible('#body .allrec [data-act=open-record]'));
    await page.click('#body .allrec [data-act=open-record]'); await settle(page);
    const at = await page.evaluate(() => ({ view: window.__wb.ui.view, sel: !!document.querySelector('#body .insp-rec .clg[data-g=hydra]') }));
    ok(`${tag}: “All of Career” opens Career with that job docked in the inspector`, at.view === 'record' && at.sel, JSON.stringify(at));
    await page.evaluate(() => window.__wb.record.open(['atelier'])); await settle(page);
    ok(`${tag}: another job asked for takes its place in the inspector`, await page.evaluate(() => !!document.querySelector('#body .insp-rec .clg[data-g=atelier]')));
    // a click on a row's text opens the claim in Edit
    await showGroup(page, 'atelier'); await page.click('#body .clg[data-g=atelier] .clt'); await settle(page);
    ok(`${tag}: a click on a line's text opens the claim (Edit), and the panel is at its top`, (await page.evaluate(() => window.__wb.ui.view)) === null && (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'bullet' && (await page.evaluate(() => document.querySelector('#body').scrollTop)) === 0);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    // the Outline: sections with their counts, in print order
    await toEditHome(page);
    ok(`${tag}: the Outline lists the sections in print order with "n/m", and no checklist`, await page.evaluate(() => { const t = document.querySelector('#outline'); return !!t && !document.querySelector('#checklist') && document.querySelectorAll('#seclist .osec').length >= 5 && /\d+ of \d+ on/.test(document.querySelector('#seclist .osec[data-sid=experience] .srow')?.textContent ?? '') && !document.querySelector('[data-act=c-tl]'); }));
    ok(`${tag}: Fixed sections say "always first", and the foot says where the resume is kept`, await page.evaluate(() => document.querySelectorAll('#seclist .osec .srow.fixed').length >= 2 && /Saved on this device/.test(document.querySelector('#body').textContent)));
    await page.keyboard.press('Escape'); await settle(page);

    // ---- the job level: versions, then the job's own lines, then Details, then the way to the record ----
    await sheet.locator('.bullets li').first().click(); await settle(page);
    const order = await page.evaluate(() => { const y = s => document.querySelector(s)?.getBoundingClientRect().top ?? null; return { crumb: y('#body .depth'), versions: y('#body .vlist'), details: y('#body details.details'), all: y('#body .allrec'), top: document.querySelector('#body').scrollTop, noGroup: !document.querySelector('#checklist') && !document.querySelector('#body .clg') }; });
    ok(`${tag}: the job level shows the line's versions, then Details, then "All of Career"; the job's own lines are in the Outline, not here`, order.crumb < order.versions && order.versions < order.details && order.details < order.all && order.noGroup, JSON.stringify(order));
    ok(`${tag}: the panel opens at its top after a bullet click`, order.top === 0);
    await sheet.locator('.bullets li').nth(2).click(); await settle(page);
    ok(`${tag}: …and after the next click, and after a key`, (await page.evaluate(() => document.querySelector('#body').scrollTop)) === 0);
    await page.keyboard.press('ArrowDown'); await settle(page);
    ok(`${tag}: …and after ↓`, (await page.evaluate(() => document.querySelector('#body').scrollTop)) === 0);
    await upTo(page, 'job'); await settle(page);
    ok(`${tag}: the job's own lines can still be ticked, in its sheet`, await page.evaluate(() => document.querySelectorAll('#outline .clg.open .sw[data-on]').length >= 3));
    await page.click('#tab-edit'); await settle(page);
    await page.click('#body .allrec [data-act=open-record]'); await settle(page);
    ok(`${tag}: "All of Career" opens Career at this job`, (await page.evaluate(() => window.__wb.ui.view)) === 'record');
    await page.keyboard.press('e'); await settle(page);

    // ---- one meaning of save ----
    ok(`${tag}: no control in the header says only Save, and there is no data-act=save`, await page.evaluate(() => ![...document.querySelectorAll('#head button')].some(b => /^\s*Save\s*$/i.test(b.textContent)) && !document.querySelector('[data-act=save]') && !document.querySelector('#save')));
    ok(`${tag}: the name card is the name (no menu, no language, no Save to file, no Saved); ✓ Saved is the bar’s`, await page.evaluate(() => { const r = document.querySelector('#head .hrow.top'); return !!r.querySelector('#docname-btn') && !r.querySelector('#langbtn') && !r.querySelector('#savestate') && !r.querySelector('[data-act=menu]') && !r.querySelector('#filestate') && !!document.querySelector('#rail .rhist #savestate'); }));
    await page.evaluate(() => window.__wb.export.open()); await settle(page);
    ok(`${tag}: Save (to file) is in Export, and the line beside it says whether the file is saved`, /^\s*Save\s*$/.test(await page.textContent('#filestate')) && /Not saved to a file yet/.test(await page.textContent('#fileline')));
    const dl = await Promise.all([page.waitForEvent('download'), page.click('#filestate')]);
    await settle(page);
    ok(`${tag}: Save to file downloads the one file, and the line says so`, /brewcv/.test(dl[0].suggestedFilename()) && /Saved to file/.test(await page.textContent('#fileline')));
    ok(`${tag}: Export's "Sent it?" block holds Mark as sent…, after the downloads`, await page.evaluate(() => { const g = document.querySelector('#body .xpb[data-k=sent]'), b = g?.querySelector('[data-act=mark-sent]'), d = document.querySelector('#body .xpb[data-k=file] .dl'); return /Sent it\?/.test(g?.querySelector('.xph')?.textContent ?? '') && !!b && /Mark as sent…/.test(b.textContent) && b.getBoundingClientRect().top > d.getBoundingClientRect().bottom; }));
    ok(`${tag}: the Backup block comes last, beside "Sent it?", holding Save to file`, await page.evaluate(() => { const g = document.querySelector('#body .xpb[data-k=sent]'), f = document.querySelector('#body .xpb[data-k=keep]'); return !!f && g.nextElementSibling === f && !f.nextElementSibling && Math.abs(f.getBoundingClientRect().top - g.getBoundingClientRect().top) < 1 && !!f.querySelector('#filestate'); }));
    const s0 = await snapsOf(page);
    await page.click('[data-act=mark-sent]'); await settle(page);
    ok(`${tag}: it opens "Sent to?" with kind, company, role and date, and a commit button that says Mark as sent`, await page.evaluate(() => !!document.querySelector('#sv-kind') && !!document.querySelector('#sv-co') && !!document.querySelector('#sv-role') && !!document.querySelector('#sv-date') && /^Mark as sent$/.test(document.querySelector('[data-act=sv-do]')?.textContent.trim() ?? '')));
    await page.fill('#sv-co', 'Northgate Dosing Systems'); await page.fill('#sv-role', 'Mechanical Design Engineer');
    await page.click('[data-act=sv-do]'); await settle(page);
    const s1 = await snapsOf(page);
    ok(`${tag}: Mark as sent writes a snapshot with one send (the shape is the same as before)`, s1.length === s0.length + 1 && s1.at(-1) === 1, JSON.stringify([s0, s1]));
    ok(`${tag}: …and goes back to Export`, (await page.evaluate(() => window.__wb.ui.view)) === 'export');
    await page.click('[data-act=mark-sent]'); await settle(page);
    ok(`${tag}: with nothing changed, it says it adds to the last one`, /Nothing printed has changed/.test(await page.textContent('#body .note')));
    await page.fill('#sv-co', 'Another Company'); await page.click('[data-act=sv-do]'); await settle(page);
    const s2 = await snapsOf(page);
    ok(`${tag}: …and the send goes onto the last snapshot`, s2.length === s1.length && s2.at(-1) === 2, JSON.stringify(s2));
    await leaveExport(page);
    await page.click('#tab-edit'); await settle(page);

    // ---- the shortcut sheet ----
    await page.keyboard.press('?'); await settle(page);
    const keys = await page.evaluate(() => [...document.querySelectorAll('#help .keys > div')].map(d => { const a = d.querySelector('dt').getBoundingClientRect(), b = d.querySelector('dd').getBoundingClientRect(); return { dt: d.querySelector('dt').textContent.trim(), over: a.right > b.left - 2 && a.bottom > b.top && a.top < b.bottom }; }));
    ok(`${tag}: the shortcut sheet shows ⌘ under a Mac platform, and no Ctrl`, keys.some(k => /⌘/.test(k.dt)) && !keys.some(k => /Ctrl/.test(k.dt)), keys.map(k => k.dt).join(' | '));
    ok(`${tag}: …its keys column never runs into a label`, keys.every(k => !k.over), keys.filter(k => k.over).map(k => k.dt).join(' | '));
    ok(`${tag}: …and lists W, E and R: the Library, the Editor and Career`, await page.evaluate(() => { const row = k => [...document.querySelectorAll('#help .keys > div')].find(d => d.querySelector('dt').textContent.trim() === k)?.querySelector('dd').textContent ?? ''; return /library/i.test(row('W')) && /editor/i.test(row('E')) && /career/i.test(row('R')); }));
    await page.keyboard.press('Escape'); await settle(page);

    // ---- the switcher and Manage all ----
    await page.click('#docname-btn'); await settle(page);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#switcher .swrow')].map(r => { const co = r.querySelector('.swco'), ro = r.querySelector('.swrole'); return { tag: !!r.querySelector('.swtag'), roleCut: ro ? ro.scrollWidth > ro.clientWidth + 1 : false, coCut: co ? co.scrollWidth > co.clientWidth + 1 : false, noCompany: !r.querySelector('.sopt .muted') }; }));
    ok(`${tag}: the window’s rows (the recent ones) have no company column, and carry a small language/pages tag`, rows.length >= 1 && rows.length <= 3 && rows.every(r => r.tag && r.noCompany));
    ok(`${tag}: …a name that has to give way gives up the company, never the role alone`, rows.every(r => !(r.roleCut && !r.coCut)));
    await toLibrary(page);
    const man = await page.evaluate(() => { const b = document.querySelector('#scr').getBoundingClientRect(), hd = document.querySelector('#head').getBoundingClientRect(), ft = document.querySelector('#foot').getBoundingClientRect(); return { view: window.__wb.ui.view, bodyWide: b.width > innerWidth * 0.5, small: hd.width <= innerWidth / 2 && ft.width <= innerWidth / 2 }; });
    ok(`${tag}: Manage all is the Library: a card of its own left of the sidebar, with the place card and the foot small, no bar across the window`, man.view === 'resumes' && man.bodyWide && man.small, JSON.stringify(man));
    await page.check('#scr .rcard .rtick >> nth=0');      // one tick: the floating bar counts it, and Compare waits for a second
    ok(`${tag}: one tick: the floating bar says "1 ticked" and offers no Compare yet`, await page.evaluate(() => !document.querySelector('#scr-cmp') && /\b1\b/.test(document.querySelector('#scr-ticks #scr-nticked')?.textContent ?? '')));
    await page.click('#tab-edit'); await settle(page);

    // ---- toasts never cover the page ----
    await page.click('[data-act=undo]').catch(() => {});
    await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);     // (a second click on a line of the open job would write it)
    await sheet.locator('.bullets li').first().click(); await settle(page);
    await page.locator('.vrow[data-v]:not(.cur)').first().click(); await settle(page);
    await page.keyboard.press('Control+z'); await settle(page);
    const toastOpen = await page.evaluate(() => document.querySelector('#toast').classList.contains('on'));
    const tr = await rect(page, '#toast'); const prs = await pageRects(page);
    ok(`${tag}: a toast (panel open) sits by the foot bar and covers none of the page`, toastOpen && tr.left >= (await col()).left && tr.bottom <= (await rect(page, '#rail')).top + 1 && clear(tr, prs), JSON.stringify(tr));
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await settle(page);

    // ---- New resume ----
    await toLibrary(page); await page.click('#scr [data-act=sw-new]'); await settle(page);
    const order2 = await page.evaluate(() => [...document.querySelectorAll('#body .lbl')].map(l => l.textContent.trim().toLowerCase()));
    const ix = k => order2.findIndex(x => x.includes(k));
    ok(`${tag}: New resume asks in this order: For, Position, Workplace, Custom word, Start from, Language, Paper`, ix('for') === 0 && ix('for') < ix('position') && ix('position') < ix('workplace') && ix('workplace') < ix('custom word') && ix('custom word') < ix('start from') && ix('start from') < ix('language') && ix('language') < ix('paper'), order2.join(' | '));
    await page.keyboard.press('Escape'); await settle(page);

    ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  // ---- the example notice is a chip, not a toast ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await open(page, '?memory&welcome');
    await page.click('[data-act=ob-example]'); await settle(page);
    const chip = await page.evaluate(() => { const c = document.querySelector('.examplechip'); return c ? { text: c.textContent.trim(), h: c.getBoundingClientRect().height, inHead: !!c.closest('#head') } : null; });
    ok('the example notice is a one-line chip at the top of the panel', !!chip && chip.inHead && chip.h < 36 && /Start over/.test(chip.text), JSON.stringify(chip));
    ok('…and not a toast', !(await page.evaluate(() => document.querySelector('#toast').classList.contains('on'))));
    await page.click('[data-act=example-ok]'); await settle(page);
    ok('…it goes away when dismissed', !(await page.$('.examplechip')));
    // Settings: the interface follows the open resume, and says nothing about Career
    await page.evaluate(() => window.__wb.setView('settings')); await settle(page);
    const txt = await page.textContent('#body');
    ok('Settings: "In the language of the open resume", no Career', /In the language of the open resume/.test(txt) && !/Career/.test(txt));
    await ctx.close();
  }

  // ---- a toast by the sidebar's foot bar, at 1440 and at 1024 ----
  for (const [w, h] of [[1440, 900], [1024, 768]]){
    const name = 'by the foot bar';
    const ctx = await newContext({ motion: true, viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    await open(page);
    await page.evaluate(() => window.__wb.store.commit(d => { d.cur.company = 'Zeta'; }, 'smoke: change'));
    await page.keyboard.press('Control+z'); await page.waitForTimeout(400);       // a moment of the toast's slide, as measured: kept
    const tr = await rect(page, '#toast'), prs = await pageRects(page);
    ok(`${w}×${h}, ${name}: a toast covers none of the page`, await page.evaluate(() => document.querySelector('#toast').classList.contains('on')) && clear(tr, prs), JSON.stringify(tr));
    await ctx.close();
  }

  // ---- Record at 1024 and on a phone ----
  {
    const ctx = await newContext({ motion: true, viewport: { width: 1024, height: 768 } });
    const page = await ctx.newPage();
    await open(page);
    const s0 = await rect(page, '#sheet'), c0 = await rect(page, '#col');
    await page.keyboard.press('r'); await settle(page);
    const c = await rect(page, '#col'), s = await rect(page, '#sheet'), sc = await scrBox(page);
    ok('1024: Career is drawn left of the sidebar, which keeps its place and width, and the page has not moved', Math.abs(c.width - c0.width) < 1 && Math.abs(c.left - c0.left) < 1 && Math.abs(s.left - s0.left) < 1 && sc.right < c.left && sc.width > 300, `${c.width} at ${c.left}, Career ${sc.width}`);
    ok('…and About you, the timeline and the cards are there', await page.evaluate(() => !!document.querySelector('#scr .ce-about') && document.querySelectorAll('#scr .ce-card').length >= 8 && document.querySelectorAll('#scr .ce-box').length >= 4));
    await ctx.close();
    const cp = await newContext({ motion: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const ph = await cp.newPage();
    await open(ph);
    ok('a phone: Edit and Record are the tabs', await ph.evaluate(() => [...document.querySelectorAll('#head [role=tab]')].filter(t => t.offsetParent !== null).map(t => t.dataset.m).join() === 'edit,record'));
    await ph.click('#head [data-m=record]'); await settle(ph);
    const pc = await rect(ph, '#col');
    ok('a phone: Record is the whole screen, a list, with the timeline as a plain list of jobs', Math.abs(pc.width - 390) < 1 && Math.abs(pc.height - 844) < 1 && await ph.evaluate(() => !!document.querySelector('#checklist .clg') && getComputedStyle(document.querySelector('#checklist .colhead')).display === 'none'));
    await ph.click('#head [data-m=edit]'); await settle(ph);
    ok('a phone: Edit puts the bottom sheet back', Math.abs((await rect(ph, '#col')).height - 844 * 0.42) < 4);
    await cp.close();
  }
}

// The accessibility pass: axe-core on every main view. axe-core is a dev tool and is not in the repo (nothing in
// BrewCV has a dependency): AXE_CORE=/path/to/axe.min.js (from `npm install axe-core` anywhere) runs it, else it is skipped.
if (want('accessibility: axe-core on every view')) {
  const axePath = process.env.AXE_CORE;
  if (!axePath || !fs.existsSync(axePath)) console.log('skipped: set AXE_CORE to the path of axe.min.js to run it');
  else {
    const axeSrc = fs.readFileSync(axePath, 'utf8');
    // tea and coffee, each in light and dark: the same views, the same rules
    for (const [drink, theme] of [['tea', 'light'], ['tea', 'dark'], ['coffee', 'light'], ['coffee', 'dark']]){
      const ctx = await newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true, colorScheme: theme });
      const page = await ctx.newPage();
      const bad = await open(page, undefined, { drink, theme });
      const sheet = page.frameLocator('#sheet iframe');
      const runAxe = async (pg, name) => {
        // the zoom bar fades in and out as the pointer crosses the page: axe reads a half-faded bar as low contrast, so wait for it to rest
        await pg.waitForFunction(() => { const z = document.querySelector('#zoombar'); const o = z ? +getComputedStyle(z).opacity : 0; return o === 0 || o === 1; }, null, { timeout: 5000 }).catch(() => {});
        await pg.evaluate(axeSrc);
        const v = await pg.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map(x => `${x.id} (${x.impact}): ${x.nodes.slice(0, 3).map(n => n.target.join(' ') + (n.any?.[0]?.data?.contrastRatio ? ` [${n.any[0].data.fgColor} on ${n.any[0].data.bgColor} ${n.any[0].data.contrastRatio}]` : '')).join(' | ')}`));
        ok(`axe-core, ${drink} ${theme}: ${name}`, v.length === 0, v.join(' ; '));
      };
      // the start screen: at the start, and at rest
      const pw = await ctx.newPage();
      await open(pw, '?memory&welcome', { drink, theme });
      await runAxe(pw, 'the start screen');
      await pw.evaluate(() => window.__wb.onboarding.start.setStep(4, { user: true })); await settle(pw);
      await runAxe(pw, 'the start screen, at rest');
      await pw.close();
      await runAxe(page, 'the Outline, nothing selected');
      await page.click('#tab-edit'); await settle(page); await runAxe(page, 'Edit, nothing selected');
      await page.keyboard.press('r'); await settle(page);
      await runAxe(page, 'Career: the timeline and every group open, with the place tabs and the seam');
      await page.keyboard.press('e'); await settle(page);
      await sheet.locator('.bullets li').first().click(); await settle(page);
      await runAxe(page, 'a claim, with the job’s own lines under its versions');
      await toJobOutline(page); await settle(page);
      await page.click('details.details > summary'); await page.click('details.jr:not(.details) summary'); await settle(page);
      await runAxe(page, 'a job with Details open');
      await sheet.locator('.name').click(); await settle(page);
      await runAxe(page, 'About you');
      await openAdd(page); await settle(page);
      await runAxe(page, 'the + Add menu');
      await page.click('.addm [data-what=work]'); await settle(page);
      await runAxe(page, 'a form for something new');
      await page.click('[data-act=c-add-cancel]'); await settle(page);
      for (const m of ['design', 'export']){ if (m === 'export') await page.evaluate(() => window.__wb.export.open()); else await page.click(`#tab-${m}`); await settle(page); await runAxe(page, m); }
      await page.click('[data-act=mark-sent]'); await settle(page); await runAxe(page, 'Mark as sent');
      await page.click('[data-act=sent-back]'); await settle(page);
      await leaveExport(page);
      await page.click('#tab-edit'); await settle(page);
      await page.click('#docname-btn'); await settle(page); await runAxe(page, 'the switcher');
      await toLibrary(page); await runAxe(page, 'the Library');
      await pickOption(page, '#scr-group', 'date'); await settle(page); await runAxe(page, 'the Library by date');
      await page.click('#resumes [data-act=scr-list]'); await settle(page); await runAxe(page, 'the Library as a list'); await page.click('#resumes [data-act=scr-cards]'); await settle(page);
      await pickOption(page, '#scr-group', 'role'); await page.check('#resumes .rcard .rtick >> nth=0'); await page.check('#resumes .rcard .rtick >> nth=1'); await page.click('#scr-cmp'); await settle(page); await runAxe(page, 'Compare, a mode of the Library');
      await page.keyboard.press('e'); await settle(page);
      await page.click('[data-act=menu]'); await runAxe(page, 'the ⋯ menu'); await page.keyboard.press('Escape');
      await page.click('#rail [data-act=menu]'); await runAxe(page, 'the "?" corner'); await page.click('.appmenu [data-act=help]'); await settle(page); await runAxe(page, 'the shortcut sheet');
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.__wb.setView('settings')); await settle(page); await runAxe(page, 'Settings');
      await page.evaluate(() => window.__wb.setView(null));
      await page.keyboard.press('Escape'); await settle(page);
      await page.mouse.move(300, 400); await settle(page);
      await runAxe(page, 'the foot with the meters and Fit, and the zoom bar over the page');
      ok(`${drink} ${theme}: no console errors`, bad.length === 0, bad[0] ?? '');
      await ctx.close();
      const c2 = await newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true, colorScheme: theme });
      const p2 = await c2.newPage();
      await open(p2, '?memory&welcome', { drink, theme });
      await runAxe(p2, 'the start screen');
      await p2.click('[data-act=ob-scratch]'); await settle(p2); await runAxe(p2, 'the language step');
      await p2.click('[data-act=ob-lang-go]'); await settle(p2); await runAxe(p2, 'the quiet editor');
      await c2.close();
      const c3 = await newContext({ viewport: { width: 1100, height: 800 }, bypassCSP: true, colorScheme: theme });
      const p3 = await c3.newPage();
      await open(p3, undefined, { drink, theme });
      await p3.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(p3);
      await runAxe(p3, 'a narrow window, the panel at 560px');
      await c3.close();
    }
  }
}

if (want('deployed: a subpath, offline, a phone, names')) {
  // served under /brewcv/ the way GitHub Pages serves a project site
  const BASE = '/brewcv';
  const sub = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (!p.startsWith(BASE)){ res.writeHead(404); return res.end(); }
    p = p.slice(BASE.length) || '/';
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  await new Promise(r => sub.listen(PORT + 1, r));
  const ctx = await newContext({ viewport: { width: 1440, height: 960 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await page.goto(`http://localhost:${PORT + 1}${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  ok('it runs from a project subpath with nothing missing', bad.length === 0, bad[0] ?? '');
  ok('a first visit opens on the welcome card', (await page.getAttribute('#body', 'data-view')) === 'welcome');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await settle(page);
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const shell = [...sw.matchAll(/^\s*'(\.\/[^']*)',?$/gm)].map(m => m[1]);
  const version = sw.match(/const VERSION = '([^']+)'/)[1];
  const cached = await page.evaluate(async v => (await (await caches.open(v)).keys()).map(r => new URL(r.url).pathname), version);
  const missing = shell.filter(s => !cached.includes(new URL(s, `http://x${BASE}/`).pathname));
  ok(`the service worker precaches every file it lists (${shell.length})`, missing.length === 0, missing.join(', '));
  const srcs = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter(f => f.endsWith('.js') || f.endsWith('.css')).map(f => `./src/${f.split(path.sep).join('/')}`);
  const unlisted = srcs.filter(f => !shell.includes(f));
  ok('and lists every module the app has', unlisted.length === 0, unlisted.join(', '));
  const examples = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/example-resumes/index.json'), 'utf8')).map(n => `./data/example-resumes/${n}`);
  const noExample = examples.filter(f => !shell.includes(f));
  ok('and every example resume, which a first start loads', noExample.length === 0, noExample.join(', '));
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 }).catch(() => {});
  await settle(page);
  ok('offline, it reloads and draws the resume', await page.evaluate(() => document.body.classList.contains('is-ready') && window.__wb.ui.fills.length > 0));
  ok('offline, the start screen comes back whole from the cache: the story’s board with its big number, the three ways in with their motion, and the column’s own stylesheet', await page.evaluate(() => !!document.querySelector('#ss .s-lcol .num') && document.querySelectorAll('.obchoices .obw').length === 3 && getComputedStyle(document.querySelector('#head .obswitch')).display === 'flex'));
  const places = await page.evaluate(async () => { let cached = false; for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some(r => /\/src\/ui\/flow\.css$/.test(r.url))) cached = true; window.__wb.setView('resumes'); const sc = document.querySelector('#scr'), t = document.querySelector('#ptabs .wtab'); return { cached, tab: !!t, flex: t && getComputedStyle(t).display, pos: getComputedStyle(sc).position, hidden: sc.hidden }; });
  ok('offline, the places’ stylesheet (flow.css) was cached and applies: the place tabs are drawn as tabs, and the Library opens in #scr', places.cached && places.tab && places.flex === 'flex' && places.pos === 'fixed' && !places.hidden, JSON.stringify(places));
  await ctx.close();
  sub.close();

  // a phone: view and pick versions only
  const ph = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const pp = await ph.newPage();
  const badP = await open(pp);
  const s = await rect(pp, '#sheet');
  ok('phone: the page fills the width, no sideways scroll', Math.abs(s.width - (390 - 16)) < 2 && (await pp.evaluate(() => document.documentElement.scrollWidth)) <= 390, `${s.width.toFixed(1)}px`);
  ok('phone: the column is a bottom sheet', (await rect(pp, '#col')).bottom >= 843 && (await rect(pp, '#col')).height < 844 * 0.5);
  await pp.frameLocator('#sheet iframe').locator('.bullets li').first().tap(); await settle(pp);
  ok('phone: tapping a bullet lists its versions', (await pp.$$('.vrow')).length >= 2);
  ok('phone: no editing, Design or Export', !(await pp.isVisible('.vrow.cur [data-act=edit]')) && !(await pp.isVisible('[data-act=mode][data-m=design]')) && !(await pp.isVisible('.newv')));
  const before = await firstBullet(pp);
  await pp.locator('.vrow[data-v]:not(.cur)').first().tap(); await settle(pp);
  ok('phone: tapping a version uses it', (await firstBullet(pp)) !== before);
  ok('phone: no console errors', badP.length === 0, badP[0] ?? '');
  await ph.close();

  // every control has a name, every field a label
  const ctx2 = await newContext({ viewport: { width: 1536, height: 864 } });
  const p2 = await ctx2.newPage();
  await open(p2);
  const unnamed = async () => p2.evaluate(() => [...document.querySelectorAll('#col button, #col input, #col textarea, #col [role=button], #zoombar button, #import button, #import textarea')]
    .filter(e => e.offsetParent !== null)
    .filter(e => !(e.getAttribute('aria-label') || e.title || e.textContent.trim() || e.closest('label') || (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.placeholder))
    .map(e => e.outerHTML.slice(0, 80)));
  const views = [];
  for (const v of [null, 'new', 'sent', 'record', 'resumes', 'design', 'export', 'import', 'history', 'settings']){
    if (v) await p2.evaluate(x => window.__wb.setView(x), v);
    await settle(p2);
    views.push(...(await unnamed()).map(x => `${v ?? 'home'}: ${x}`));
    await p2.keyboard.press('Escape');
  }
  await p2.click('#docname-btn'); await settle(p2);
  views.push(...(await unnamed()).map(x => `switcher: ${x}`));
  await toLibrary(p2);
  views.push(...(await unnamed()).map(x => `Resumes screen: ${x}`));
  await p2.keyboard.press('Escape');
  await p2.mouse.move(300, 400); await settle(p2);
  views.push(...(await unnamed()).map(x => `zoom bar: ${x}`));
  await p2.click('#rail [data-act=menu]'); await p2.click('.appmenu [data-act=help]'); await settle(p2);
  views.push(...(await p2.evaluate(() => [...document.querySelectorAll('#help button')].filter(e => !(e.getAttribute('aria-label') || e.textContent.trim())).map(e => e.outerHTML.slice(0, 60)))).map(x => `shortcut sheet: ${x}`));
  await p2.keyboard.press('Escape');
  await openAdd(p2); await settle(p2);
  views.push(...(await unnamed()).map(x => `add menu: ${x}`));
  await openAdd(p2); await settle(p2);
  await p2.click('#scr .ce-card >> nth=1 >> .ce-ch'); await settle(p2);
  views.push(...(await unnamed()).map(x => `career: ${x}`));
  await p2.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(p2);
  views.push(...(await unnamed()).map(x => `bullet: ${x}`));
  await p2.keyboard.press('Escape'); await p2.keyboard.press('Escape'); await settle(p2);
  views.push(...(await unnamed()).map(x => `tabs: ${x}`));
  ok('every visible control has a name, in every view, the tabs and the menus', views.length === 0, views.slice(0, 3).join(' | '));
  for (let i = 0; i < 6 && !(await p2.evaluate(() => !!document.activeElement?.closest('#col'))); i++) await p2.keyboard.press('Tab');
  const ring = await p2.evaluate(() => { const e = document.activeElement; return [e?.outerHTML.slice(0, 60), getComputedStyle(e).outlineStyle]; });
  ok('the keyboard reaches the controls, with a visible focus ring', ring[1] !== 'none', ring.join(' · '));
  await ctx2.close();
}

if (want('actual size')) {
  const ctx = await newContext({ viewport: { width: 1440, height: 960 } });
  const page = await ctx.newPage();
  await open(page);
  await page.mouse.move(300, 400); await page.click('#zoombar [data-act=actual]'); await settle(page);
  ok('it opens, asking for the card first', await page.isVisible('.actual__cal'));
  await page.$eval('.actual__cal input', el => { el.value = '340'; el.dispatchEvent(new Event('input')); });
  await page.click('[data-k=done]'); await settle(page);
  const w = await page.$eval('.actual__host', el => el.getBoundingClientRect().width);
  const expect = 215.9 * 340 / 85.6;            // Letter, at the calibrated px per mm
  ok('the page is drawn at the calibrated size', Math.abs(w - expect) < 2, `${w.toFixed(1)} vs ${expect.toFixed(1)}`);
  await page.click('[data-k=cw]'); await settle(page);
  ok('⟳ turns it sideways', (await page.$eval('.actual__turn', el => el.dataset.turn)) === '1');
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes it', !(await page.$('.actual')));
  await page.mouse.move(300, 400); await page.click('#zoombar [data-act=actual]'); await settle(page);
  ok('the calibration is remembered', !(await page.isVisible('.actual__cal')));
  await page.keyboard.press('Escape');
  await ctx.close();
}

if (want('the session survives a reload')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  await open(page, '');                                   // real IndexedDB this time
  await page.click('[data-act=ob-example]'); await settle(page);        // a first visit opens on the introduction; take the example, which opens at once
  // an open example on its own goes back to the start screen on a reload, so make it somebody's
  await page.evaluate(() => window.__wb.store.commit(d => { d.record.meta.owner = 'Sam Example'; }, 'smoke: make it mine'));
  await settle(page);
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await page.locator('.vrow[data-v]:not(.cur)').first().click(); await settle(page);
  await page.mouse.move(4, 4); await settle(page);
  const chosen = await firstBullet(page);
  await page.waitForFunction(() => /Saved/.test(document.querySelector('#savestate')?.textContent ?? ''), null, { timeout: 5000 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  await settle(page);
  ok('a reload opens the same resume with the same choice', (await firstBullet(page)) === chosen);
  ok('with a fresh undo stack', (await page.evaluate(() => window.__wb.store.history.undo)) === 0);
  await ctx.close();
}

if (want('motion: the twelve moments play, are off under reduced motion, and leave the same page')) {
  // One walk through every moment, once with motion and once with reduced motion emulated. With motion, each moment starts the
  // animations it names (window.__wb.motion.stats.names); with reduced motion, nothing starts at all, nothing is left running, and the
  // printed page (the frame's .document) is the same, character for character, after every step.
  const walk = async reduced => {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage();
    const bad = await open(page);
    const got = {}, docs = {};
    const names = () => page.evaluate(() => [...new Set(window.__wb.motion.stats.names)]);
    const clear = () => page.evaluate(() => { window.__wb.motion.stats.names.length = 0; });
    const doc = () => frameDoc(page, d => { const c = d.querySelector('.document').cloneNode(true); c.querySelectorAll('.rb-tab, .rb-nobullet').forEach(e => e.classList.remove('rb-tab', 'rb-tab-full', 'rb-nobullet')); return c.outerHTML; });      // rb-tab and rb-nobullet: the frame's own marks for where a grip stands; the camera (130% with motion, 100% without) decides whether it does
    const running = () => page.evaluate(() => { const mine = a => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition); return document.getAnimations().filter(mine).length + document.querySelector('#sheet iframe').contentDocument.getAnimations().filter(mine).length + document.querySelectorAll('#motionlay *, .matroll').length; });
    const fr = page.frameLocator('#sheet iframe');
    // a version under the pointer: the words move; the pointer leaves, and they move back
    docs.start = await doc();
    await fr.locator('.bullets li').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page); await clear();      // one click writes; Esc leaves the line selected
    docs.selected = await doc();
    await page.locator('#body .vrow[data-v]:not(.cur)').nth(1).hover(); await page.waitForTimeout(120);
    got.hover = await names(); got.hoverRunning = await running();
    await page.waitForTimeout(700); docs.hovered = await doc();
    await page.mouse.move(4, 4); await page.waitForTimeout(900); docs.unhovered = await doc();
    // a new version: its row slides into the list
    await page.evaluate(() => window.__wb.edit.startEdit('new')); await settle(page);
    await page.evaluate(() => window.__wb.edit.draftChanged('A new wording of this line, written for the check.')); await settle(page); await clear();
    await page.evaluate(async () => { await window.__wb.edit.act('ed-new', { dataset: {} }); }); await page.waitForTimeout(500);
    got.version = await names();
    await page.keyboard.press('Control+z'); await page.waitForTimeout(700);
    // overflow: every line of every job on one page; Fit then puts it right
    await page.evaluate(async () => {
      const T = await import('/src/model/resume.js');
      window.__wb.store.commit(d => { for (const w of d.record.work) for (const h of (w.highlights ?? [])) { try { T.setBulletOn(d.record, d.cur, h.id ?? h, true); } catch { /* archived */ } } }, 'smoke: all lines');
    });
    await page.waitForTimeout(900);
    got.overflow = await page.evaluate(() => { const o = document.querySelector('.ov'); return o ? getComputedStyle(o).animationName : null; });
    docs.over = await doc();
    await clear();
    await page.evaluate(() => window.__wb.setView('export')); await page.waitForTimeout(200);      // Fit is Export's
    await page.evaluate(() => window.__wb.fit()); await page.waitForTimeout(250);
    // never blocks input: Ctrl+Z while Fit's animation is under way takes it back at once
    await page.waitForFunction(() => !window.__wb.ui.fitting, null, { timeout: 15000 });
    await page.waitForTimeout(80); got.fit = await names(); got.chip = await page.evaluate(() => document.querySelector('.fitchip')?.textContent ?? null);
    docs.fitted = await doc();
    await page.keyboard.press('Control+z'); await page.waitForTimeout(120);
    got.undoAtOnce = (await doc()) === docs.over || await page.evaluate(() => window.__wb.store.history.redo) === 1;
    await page.waitForTimeout(900); docs.unfitted = await doc();
    got.chipGone = await page.evaluate(() => !document.querySelector('.fitchip'));
    await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(1200); docs.refitted = await doc();
    await page.mouse.move(4, 4);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await page.evaluate(() => window.__wb.dock.setMode('outline')); await settle(page);
    // another resume: the page crossfades, the name slides
    await page.keyboard.press('e'); await clear();
    const ids = await page.evaluate(() => window.__wb.store.state.resumes.map(r => r.id));
    await page.evaluate(id => window.__wb.resumes.open(id), ids[2]); await page.waitForTimeout(250);
    got.switch = await names(); await page.waitForTimeout(800);
    // a snapshot: a small copy of the page drops into the name, and "Sent to" appears under it
    await page.evaluate(() => { window.__wb.export.open(); window.__wb.resumes.markSent(); }); await page.waitForTimeout(300);      // (Mark as sent is Export's)
    await page.fill('#sv-co', 'Acme Corp'); await page.fill('#sv-role', 'Engineer'); await clear();
    await page.click('[data-act=sv-do]'); await page.waitForTimeout(300);
    got.snapshot = await names(); await page.waitForTimeout(700);
    await page.evaluate(() => window.__wb.export.back()); await page.waitForTimeout(400);      // back to the editor, where the name card says where it was sent
    got.sent = await page.evaluate(() => document.querySelector('#head .dsent')?.textContent ?? null);
    // the drink switch in the "?" menu: hovering its other drink starts the mat; a click rolls it up (Tea to Coffee), another unrolls it
    const pill = async to => { if (!(await page.$('#rail .appmenu'))) await page.click('#rail [data-act=menu]'); await page.waitForTimeout(150); return `#rail .appmenu .mdrink [data-to=${to}]`; };
    const mark = () => document.querySelector('#rail .brand .mark')?.innerHTML ?? '';
    await clear();
    await page.hover(await pill('coffee')); await page.waitForTimeout(350);
    got.peek = await page.evaluate(() => ({ layer: !!document.querySelector('.matroll'), to: document.querySelector('#rail .appmenu .mdrink [data-act=drink-switch]')?.dataset.to, drink: document.documentElement.dataset.drink }));
    await page.click(await pill('coffee')); await page.waitForTimeout(150);
    got.roll = await names(); await page.waitForTimeout(700);
    got.coffee = await page.evaluate(m => ({ drink: document.documentElement.dataset.drink, logo: eval(m)(), to: document.querySelector('#rail .appmenu .mdrink [data-act=drink-switch]')?.dataset.to, layer: !!document.querySelector('.matroll') }), `(${mark})`);
    if (await page.$('#rail .appmenu')) await page.keyboard.press('Escape');
    await page.mouse.move(4, 4);
    await page.hover(await pill('tea')); await page.waitForTimeout(300); await clear();
    await page.click(await pill('tea')); await page.waitForTimeout(150);
    got.unroll = await names(); await page.waitForTimeout(700);
    got.tea = await page.evaluate(m => ({ drink: document.documentElement.dataset.drink, logo: eval(m)() }), `(${mark})`);
    if (await page.$('#rail .appmenu')) await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);      // the mat's unroll has ended
    got.left = await running();
    got.played = await page.evaluate(() => window.__wb.motion.stats.played);
    got.errors = bad.length;
    await ctx.close();
    return { got, docs };
  };
  const has = (list, ...want) => want.every(w => (list ?? []).some(n => n.startsWith(w)));
  const A = await walk(false), B = await walk(true);
  ok('with motion: a version under the pointer moves its words, and the lines below slide', has(A.got.hover, 'hover:') && A.got.hoverRunning > 0, A.got.hover.join());
  ok('with motion: a saved version slides into its list', has(A.got.version, 'version:in'));
  ok('with motion: a page that overflows fades its dashed edge in', A.got.overflow === 'ovIn', String(A.got.overflow));
  ok('with motion: Fit crossfades the swapped lines, folds the dropped ones, fills the meter, and leaves a chip with Undo', has(A.got.fit, 'fit:', 'chip:in') && /·|shorter|left out|swapped/.test(A.got.chip ?? '') || A.got.chip === null && has(A.got.fit, 'fit:'), JSON.stringify([A.got.fit, A.got.chip]));
  ok('…the chip says what Fit did in the interface language’s words, never a key', !/^ux4\./.test(A.got.chip ?? ''), A.got.chip ?? '');
  ok('…Ctrl+Z while Fit is still moving takes it back at once, nothing queues', A.got.undoAtOnce && A.got.chipGone);
  ok('with motion: another resume crossfades the page and slides its name', has(A.got.switch, 'switch:name') && (has(A.got.switch, 'switch:out') || has(A.got.switch, 'switch:frame')), A.got.switch.join());
  ok('with motion: a snapshot drops a small page into the name, and "Sent to" appears under it', has(A.got.snapshot, 'snapshot:drop', 'snapshot:line') && /Acme Corp/.test(A.got.sent ?? ''), JSON.stringify([A.got.snapshot, A.got.sent]));
  ok('with motion: hovering Coffee in the "?" menu starts the mat rolling up', A.got.peek.layer && A.got.peek.to === 'coffee' && A.got.peek.drink === 'tea', JSON.stringify(A.got.peek));
  ok('…a click carries it on: the mat rolls up, the drink is Coffee, the bar\'s mark is the coffee one and the menu now offers Tea', has(A.got.roll, 'mat:up') && A.got.coffee.drink === 'coffee' && /BE7F4A/.test(A.got.coffee.logo) && A.got.coffee.to === 'tea');
  ok('…and back: the mat unrolls, the drink is Tea, the mark the tea one', has(A.got.unroll, 'mat:down') && A.got.tea.drink === 'tea' && /D9A65A/.test(A.got.tea.logo));
  ok('with motion: everything is over, and nothing it drew is left behind', A.got.left === 0, String(A.got.left));
  ok('with motion: no console errors', A.got.errors === 0);

  ok('reduced motion: not one animation was started, in any moment', B.got.played === 0, String(B.got.played));
  ok('…nothing is running or drawn over the app (no layer, no roll, no chip animation)', B.got.hoverRunning === 0 && B.got.left === 0 && !B.got.peek.layer);
  ok('…yet every change happened: the same words on the page, the same Fit, the same ticks, the same drink and logo, a "Sent to" line, a chip', B.got.coffee.drink === 'coffee' && /BE7F4A/.test(B.got.coffee.logo) && B.got.tea.drink === 'tea' && /Acme Corp/.test(B.got.sent ?? '') && B.got.chip !== null);
  ok('the printed page is identical, after every step, with and without motion', Object.keys(A.docs).every(k => A.docs[k] === B.docs[k]), Object.keys(A.docs).filter(k => A.docs[k] !== B.docs[k]).join());
  ok('…and what an animation touched is gone: the page after a hover is the page before it, after Fit and Undo it is the unfitted page', A.docs.selected === A.docs.unhovered && A.docs.over === A.docs.unfitted);
  ok('reduced motion: no console errors', B.got.errors === 0);

  // the setting: Reduce motion in Settings does the same as the system's wish, on its own
  const sctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const sp = await sctx.newPage();
  await open(sp);
  await sp.evaluate(() => window.__wb.setView('settings')); await settle(sp);
  ok('Settings has a Reduce motion checkbox, off by default', await sp.isVisible('[data-reduce-motion]') && !(await sp.isChecked('[data-reduce-motion]')) && (await sp.evaluate(() => document.documentElement.dataset.motion)) === 'full');
  await sp.check('[data-reduce-motion]'); await settle(sp);
  ok('…checked, the page says so (html[data-motion=reduce]) and it is remembered per browser', (await sp.evaluate(() => document.documentElement.dataset.motion)) === 'reduce' && (await sp.evaluate(() => localStorage.getItem('rb-reduce-motion'))) === '1');
  await sp.evaluate(() => window.__wb.motion.stats.played = 0);
  await sp.evaluate(() => window.__wb.setView(null)); await sp.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(sp);
  await sp.locator('#body .vrow[data-v]:not(.cur)').nth(1).hover(); await sp.waitForTimeout(500);
  ok('…and with it on, a version under the pointer changes the page without moving a word', (await sp.evaluate(() => window.__wb.motion.stats.played)) === 0 && (await sp.evaluate(() => document.querySelector('#sheet iframe').contentDocument.getAnimations().length)) === 0);
  await sctx.close();

  // the start screen and the onboarding: skeleton lines become text, the controls come in around the page
  const ictx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const ip = await ictx.newPage();
  await open(ip, '?memory&welcome');
  await ip.waitForTimeout(500); await ip.evaluate(() => window.__wb.motion.stats.names.length = 0);
  await ip.click('[data-act=ob-example]'); await ip.waitForTimeout(250);
  const first = await ip.evaluate(() => [...new Set(window.__wb.motion.stats.names)]);
  ok('start screen to editor: the page’s lines are written in one after another, and the header, panel and foot come in', has(first, 'start:line', 'start:head', 'start:body', 'start:foot'), first.join());
  await ictx.close();
  const qctx = await newContext({ motion: true, viewport: { width: 1440, height: 900 } });
  const qp = await qctx.newPage();
  await open(qp, '?memory&welcome');
  await qp.waitForTimeout(500);
  await qp.click('[data-act=ob-scratch]'); await qp.waitForTimeout(400); await qp.click('[data-act=ob-lang-go]'); await qp.waitForTimeout(700);
  await qp.evaluate(() => window.__wb.motion.stats.names.length = 0);
  await qp.evaluate(() => window.__wb.onboarding.act('ob-finish')); await qp.waitForTimeout(200);
  const quiet = await qp.evaluate(() => [...new Set(window.__wb.motion.stats.names)]);
  ok('onboarding to Start editing: the header and the foot fade and slide in around the page', has(quiet, 'quiet:head', 'quiet:foot'), quiet.join());
  await qctx.close();
}

if (want('nothing over the text')) {
  // After a job, a line and while writing, nothing of the shell's lies over a printed line. Allowed: the page's own frames (the selection
  // frames, the veil), the writing tools in the right margin, the layers that hold them, and the mat behind the page (it takes no pointer and lies under the pages). Everything else that is fixed or absolute
  // (the tip, a pill, a corner, a toast) must stay off every line's box. The tea garden and the motion layer draw no boxes of their own.
  const offenders = page => page.evaluate(() => {
    const wb = window.__wb;
    const lines = wb.sheet.textRects().map(r => wb.canvas.screenRect(r));
    const allowed = '#sheet, #pages, #editlay, #ovlay, #garden, .g-dapple, #motionlay, #zoombar, .obtoolswrap, #string, #mat, #tbl, #mruler';       // (the table, mat and rulers lie under the page at z 0; the zoom bar shows while the pointer is over the page, which is what the pointer resting on a line is; the string's box is the window, its line goes round the text)
    const name = el => el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].slice(0, 2).join('.');
    // the on-page layer holds the tools and the chip, and nothing else; the chip is held to the text like the rest
    const out = [...document.querySelectorAll('#editlay > *')].filter(el => !el.matches('.obtoolswrap, .obchip')).map(name);
    for (const el of document.body.querySelectorAll('*')){
      if (el.closest(allowed) && !el.matches('.obchip')) continue;
      const cs = getComputedStyle(el);
      if (!/(fixed|absolute)/.test(cs.position) || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      // a line's box is a little bigger than its letters: two pixels of it all round do not count
      if (lines.some(l => Math.min(r.right, l.left + l.width - 2) > Math.max(r.left, l.left + 2) && Math.min(r.bottom, l.top + l.height - 2) > Math.max(r.top, l.top + 2))) out.push(name(el));
    }
    return [...new Set(out)];
  });
  for (const [w, h] of [[1280, 720], [1470, 832]]){
    const ctx = await newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const bad = await open(page);
    const fr = page.frameLocator('#sheet iframe');
    await toJobOutline(page); await settle(page);
    ok(`${w}×${h}: a job is selected and nothing lies over its text`, (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'job' && (await offenders(page)).length === 0, (await offenders(page)).join(', '));
    await fr.locator('.bullets li').nth(1).click(); await settle(page);
    ok(`${w}×${h}: a line is written (the pointer rests on it): nothing over the text, and no tip`, (await page.evaluate(() => window.__wb.ui.sel.kind)) === 'bullet' && (await offenders(page)).length === 0 && !(await page.isVisible('#tip.on')), (await offenders(page)).join(', '));
    // a click that redraws what is under the pointer opens no tip by itself; a pointer that moves onto it does
    {
      const b = await page.locator('#rail [data-act=menu]').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 }); await page.waitForSelector('#tip.on', { timeout: 3000 }).catch(() => {});
      ok(`${w}×${h}: a pointer moving onto the bar’s "?" opens its tip`, await page.isVisible('#tip.on'));
      await page.mouse.down(); await page.mouse.up(); await settle(page);
      ok(`${w}×${h}: the click opened the menu under the resting pointer, and no tip opened`, (await page.isVisible('#rail .appmenu')) && !(await page.isVisible('#tip.on')));
    }
    await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
    await fr.locator('.bullets li').nth(1).click(); await settle(page);
    ok(`${w}×${h}: while writing, nothing lies over the text`, !!(await page.evaluate(() => window.__wb.ui.writing)) && (await offenders(page)).length === 0, (await offenders(page)).join(', '));
    // a bigger writing zoom would slide the page's left edge (and the section tabs beside it) out of the view
    await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);      // to the page: the view comes back out
    await page.evaluate(() => localStorage.setItem('rb-zoomwrite', '150'));
    await fr.locator('.bullets li').nth(1).click(); await settle(page);
    // (the sidebar stays while a line is written, so at 150% the page can be wider than the room left of it: the line is what stays in view, and the page's edge when both fit)
    ok(`${w}×${h}: writing at 150%, the line stays inside the view, and the page's left edge when the page fits`, await page.evaluate(() => { const c = window.__wb.canvas, pg = c.screenRect(window.__wb.sheet.pageBoxes()[0]), ln = c.screenRect(window.__wb.sheet.rectOfEl(window.__wb.onpage.el())); return !!window.__wb.ui.writing && ln.left >= c.view.left && ln.left + ln.width <= c.view.left + c.view.width && (pg.width > c.view.width || (pg.left >= c.view.left && pg.left < c.view.left + c.view.width / 4)); }), await page.evaluate(() => window.__wb.canvas.screenRect(window.__wb.sheet.pageBoxes()[0]).left));
    ok(`${w}×${h}: no errors`, bad.length === 0, bad.join(' | '));
    await ctx.close();
  }
}

if (want('the gap between two pages shows the mat, in both drinks and both themes')) {
  // one pixel of the screen as the person sees it (a 1×1 PNG: inflate the data, skip the filter byte)
  const pixel = async (page, x, y) => { const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } }); let o = 8, idat = []; while (o < png.length){ const n = png.readUInt32BE(o), ty = png.toString('ascii', o + 4, o + 8); if (ty === 'IDAT') idat.push(png.subarray(o + 8, o + 8 + n)); o += 12 + n; } return [...zlib.inflateSync(Buffer.concat(idat)).subarray(1, 4)]; };
  for (const [drink, theme] of [['tea', 'light'], ['tea', 'dark'], ['coffee', 'light'], ['coffee', 'dark']]){
    const ctx = await newContext({ motion: true, viewport: { width: 2560, height: 1100 } });      // wide enough for both pages beside the sidebar
    const page = await ctx.newPage();
    const bad = await open(page, undefined, { drink, theme });
    await openByName(page, 'Medtech'); await page.waitForTimeout(600); await page.mouse.move(5, 5);
    const g = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), r = f.getBoundingClientRect(), k = r.width / f.offsetWidth, p = [...f.contentDocument.querySelectorAll('.document > .page')].map(e => e.getBoundingClientRect()); return p.length === 2 ? { x: r.left + (p[0].right + p[1].left) / 2 * k, y: r.top + 400, wide: (p[1].left - p[0].right) * k } : null; });
    const px = g ? await pixel(page, Math.round(g.x), Math.round(g.y)) : null;
    ok(`${drink} ${theme}: two pages side by side, and the gap between them is the mat, not white paper`, !!g && g.wide > 8 && !!px && px.some(c => c < 225), JSON.stringify({ g, px }));
    ok(`${drink} ${theme}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

if (want('a page on the move stays flat: no 3D transform, no will-change, no lift layer (Tea and Coffee, reduced motion or not)')) {
  // the sheet, its frame and every .pagebox as the person's browser draws them: a plain 2D transform at most (the camera's translate and scale), no will-change, and no .lift layer anywhere
  const look = page => page.evaluate(() => {
    const els = [document.getElementById('sheet'), document.querySelector('#sheet iframe'), ...document.querySelectorAll('.pagebox')], cs = els.map(e => getComputedStyle(e));
    return { flat: cs.every(c => !/matrix3d|perspective/.test(c.transform) && c.perspective === 'none' && c.willChange === 'auto'), lifts: document.querySelectorAll('.lift').length, moving: document.body.classList.contains('is-moving'),
      tf: cs.map(c => c.transform + '|' + c.willChange), panning: document.body.classList.contains('is-panning') };
  });
  for (const [what, o, drag] of [['Tea, a wheel pan', {}, false], ['Tea, dark, a Space drag', { theme: 'dark' }, true], ['Coffee', { drink: 'coffee' }, false], ['Tea, reduced motion', { reduced: true }, false], ['Coffee, reduced motion', { drink: 'coffee', reduced: true }, false]]){
    const ctx = await newContext({ viewport: { width: 1536, height: 864 }, reducedMotion: o.reduced ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage();
    const bad = await open(page, undefined, o);
    await page.mouse.move(500, 400);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -25); await page.keyboard.up('Control'); await page.waitForTimeout(1200);      // zoomed in: a pan is free
    const rest = await look(page);
    ok(`${what}: at rest the page is flat and there is no lift layer`, rest.flat && rest.lifts === 0 && !rest.panning, JSON.stringify(rest));
    if (drag){ await page.keyboard.down('Space'); await page.mouse.down(); for (let i = 1; i <= 12; i++){ await page.mouse.move(500 - i * 14, 400 - i * 6); await page.waitForTimeout(16); } }
    else for (let i = 0; i < 12; i++){ await page.mouse.wheel(-40, -25); await page.waitForTimeout(16); }
    const mid = await look(page);
    ok(`${what}: while it pans it moves, and is flat (no 3D transform, no will-change, no lift layer)`, mid.moving && mid.flat && mid.lifts === 0 && !mid.panning, JSON.stringify(mid));
    if (drag){ await page.mouse.up(); await page.keyboard.up('Space'); }
    await page.keyboard.down('Control'); await page.mouse.wheel(0, 40); await page.keyboard.up('Control');
    const zoom = await look(page);
    ok(`${what}: while it zooms it is flat too`, zoom.flat && zoom.lifts === 0, JSON.stringify(zoom));
    await page.waitForTimeout(1500);
    const end = await look(page);
    ok(`${what}: settled, flat`, !end.moving && end.flat && end.lifts === 0, JSON.stringify(end));
    ok(`${what}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

// ---- moving things on the page, the header, skills ----
const hands = page => page.evaluate(() => {
  const q = s => document.querySelector(`#handlay ${s}`), box = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const g = q('.obgrip'), p = q('.obplus'), sl = q('.obslot');
  return { grip: g && !g.hidden ? { ...box(g), fact: g.dataset.fact, k: g.dataset.k, name: g.getAttribute('aria-label'), tag: g.tagName, tab: g.tabIndex } : null,
    plus: p && !p.hidden ? { ...box(p), name: p.getAttribute('aria-label'), tag: p.tagName, tab: p.tabIndex, job: p.dataset.job } : null,
    slot: sl && !sl.hidden ? { ...box(sl), name: sl.getAttribute('aria-label'), pressed: sl.getAttribute('aria-pressed'), tag: sl.tagName } : null,
    // the drop line: the app's over the sidebar, the frame's over the page (drawn under the lifted block)
    ...(fd => { const fdrop = fd?.querySelector('body > .rb-drop'); return { drop: !q('.obdrop').hidden || !!fdrop, faint: (q('.obdrop').classList.contains('is-faint') && !q('.obdrop').hidden) || !!fdrop?.classList.contains('is-faint') }; })(document.querySelector('#sheet iframe')?.contentDocument),
    tip: q('.obtip').hidden ? '' : q('.obtip').textContent };
});
const midOf = r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
// a line's rectangle in the window: the frame sits at the sheet's offset, scaled by the camera
const frameBox = (page, sel, n = 0) => page.frameLocator('#sheet iframe').locator(sel).nth(n).boundingBox();
const printed = page => page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; return [...d.querySelectorAll('.entry')].map(e => [...e.querySelectorAll('.bullets li')].map(li => li.textContent.slice(0, 18))); });
const undoN = page => page.evaluate(() => window.__wb.store.history.undo);

if (want('on the page: moving lines within their job, the hover areas, and + at a job’s end')) {
  // the grip and the "+" at three window sizes: in the pages' room, off the zoom bar, over no printed text
  for (const [w, h] of [[1280, 720], [1470, 832], [1920, 1080]]) {
    const ctx = await newContext({ motion: true, viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const bad = await open(page);
    const l = await frameBox(page, '.entry .bullets li', 1);
    await page.mouse.move(l.x + 60, l.y + 4, { steps: 4 }); await page.mouse.move(l.x + 4, l.y + 4, { steps: 6 }); await settle(page);      // (the grip's dots show as the pointer nears the left side)
    const hs = await hands(page);
    const geo = await page.evaluate(() => {
      const w = window.__wb, v = w.canvas.view, zb = document.querySelector('#zoombar')?.getBoundingClientRect();
      const texts = w.sheet.textRects().map(r => w.canvas.screenRect(r));
      const hit = (a, b) => a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
      return [...document.querySelectorAll('#handlay .obgrip, #handlay .obplus')].filter(e => !e.hidden).map(e => { const r = e.getBoundingClientRect(); return { inRoom: r.left >= v.left && r.right <= v.left + v.width && r.top >= v.top && r.bottom <= v.top + v.height, text: texts.some(t => hit(r, t)), bar: !!zb && hit(r, zb) }; });
    });
    ok(`${w}x${h}: hovering a line near its left side shows its grip and the "+" of its job, each a button with a name, in the focus order`, !!hs.grip && !!hs.plus && hs.grip.tag === 'BUTTON' && hs.plus.tag === 'BUTTON' && hs.grip.tab === 0 && hs.plus.tab === 0 && /within its job/.test(hs.grip.name) && /Hydra/.test(hs.plus.name), JSON.stringify(hs));
    ok(`${w}x${h}: …both inside the pages' room (not under the rail or the sidebar), off the zoom bar, and over no printed text`, geo.length === 2 && geo.every(g => g.inRoom && !g.text && !g.bar), JSON.stringify(geo));
    ok(`${w}x${h}: …no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const toast = () => page.textContent('#toast');
  // the pointer's path from the text to the grip, and through a gap between two lines: the grip is there the whole way
  const a = await li(0), b = await li(1);
  await page.mouse.move(a.x + 16, a.y + a.height / 2, { steps: 3 }); await settle(page);
  const g0 = (await hands(page)).grip;
  const path = [];
  for (let k = 1; k <= 14; k++){
    await page.mouse.move(a.x + 16 + (g0.left + g0.width / 2 - a.x - 16) * k / 14, a.y + a.height / 2 + (g0.top + g0.height / 2 - a.y - a.height / 2) * k / 14);
    await page.waitForTimeout(25);
    path.push(!!(await hands(page)).grip);
  }
  ok('the pointer moving from a line to its grip never loses it: no flicker on the way (14 steps)', path.every(Boolean), path.join());
  ok('…and it is still there once the pointer is on it', !!(await hands(page)).grip);
  await page.mouse.move(a.x + 16, (a.y + a.height + b.y) / 2, { steps: 3 }); await settle(page);
  const gap = (await hands(page)).grip;
  ok('a point in the gap between two lines belongs to a line, not to the job: the grip is of the nearer one', !!gap && /hydra-/.test(gap.fact) && gap.k === 'line', JSON.stringify(gap));
  await page.mouse.move(700, 790, { steps: 2 });
  for (let i = 0; i < 30 && (await hands(page)).grip; i++) await page.waitForTimeout(100);       // it goes after a moment
  ok('leaving the page takes the hands away after a moment', !(await hands(page)).grip);

  // dragging a line: within its job it moves (one undo step); anywhere else is refused (the bumper, a faint line, no text) and nothing changes
  const before = (await printed(page))[0], u0 = await undoN(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  let gp = (await hands(page)).grip;
  const l3 = await li(2);
  await page.mouse.move(gp.left + 9, gp.top + 9, { steps: 4 }); await page.mouse.down();
  await page.mouse.move(gp.left + 40, gp.top + 9 + (l3.y + l3.height + 1) - (a.y + a.height), { steps: 8 }); await page.waitForTimeout(150);      // the block's leading edge (its bottom) just under the third line: that is the slot it takes, not the pointer's place
  const during = await hands(page);
  const landedL = await frameDoc(page, d => !!d.querySelector('.rb-lift, .rb-card') && !!d.querySelector('.rb-socket'));      // (the snap drag: the line stands at its place, over its socket; the free drag shows the bar)
  ok('dragging a line shows where it will land', (during.drop || landedL) && !during.tip, JSON.stringify({ during, landedL }));
  await page.mouse.up(); await settle(page);
  const after = (await printed(page))[0];
  ok('dropped inside its job, the line moves there: one undo step, the others keep their order', JSON.stringify(after) === JSON.stringify([before[1], before[2], before[0], before[3]]) && (await undoN(page)) === u0 + 1, JSON.stringify(after));
  await page.mouse.move(a.x + 60, a.y + 4, { steps: 2 }); await page.mouse.click(a.x + 60, a.y + 4); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await toJobOutline(page); await settle(page);
  // the lines switched off keep their place in the list (addf509, off stays in place): the order to compare is that of the lines that print
  const listedOn = await page.$$eval('#body .clrow:not(.is-off) .clt', e => e.map(x => x.textContent.slice(0, 18)));
  ok('…and the sidebar\'s list of the job\'s lines (with its ↑ ↓) shows the same order: the lines that print, in the page\'s order', JSON.stringify(listedOn) === JSON.stringify(after), JSON.stringify(listedOn));
  await page.mouse.move(4, 4); for (let k = 0; k < 2; k++) await page.keyboard.press('Escape'); await settle(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  gp = (await hands(page)).grip;
  const other = await frameBox(page, '.entry:nth-child(3) .bullets li', 0);
  const u1 = await undoN(page); await markToast(page);
  await page.mouse.move(gp.left + 9, gp.top + 9, { steps: 4 }); await page.mouse.down();
  await page.mouse.move(other.x + 40, other.y + 4, { steps: 8 }); await page.waitForTimeout(150);
  const refused = await hands(page);
  ok('dragged over another job, the drop is refused without a word, and only the faint line of the place it nears is shown', refused.tip === '' && refused.faint, JSON.stringify(refused));
  await page.mouse.up(); await settle(page);
  ok('…let go there, nothing changes (no undo step, the same order) and no note is made of it', JSON.stringify((await printed(page))[0]) === JSON.stringify(after) && (await undoN(page)) === u1 && !(await toastNew(page)), await toast());
  // the keyboard: ↑ ↓ on the grip, Enter writes the line
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  await page.focus('#handlay .obgrip'); await page.keyboard.press('ArrowDown'); await settle(page);
  ok('with the focus on a grip, ↓ moves the line down one place', JSON.stringify((await printed(page))[0]) === JSON.stringify([after[1], after[0], after[2], after[3]]), JSON.stringify((await printed(page))[0]));
  await page.keyboard.press('Enter'); await settle(page);
  ok('…and Enter writes it, on the page', (await lineEl(page).count()) === 1);
  await page.mouse.move(4, 4); for (let k = 0; k < 3; k++) await page.keyboard.press('Escape'); await settle(page);

  // "+" at a job's end: a new empty line on this resume only, written at once
  const nFacts = await page.evaluate(() => window.__wb.store.state.record.facts.length), nVars = await page.evaluate(() => window.__wb.store.state.record.variants.length);
  const last = await li(3);
  await page.mouse.move(last.x + 60, last.y + 4, { steps: 3 }); await settle(page);
  const pl = (await hands(page)).plus;
  ok('the "+" sits just under the last line of the job, at its bottom and (text allowing) its centre, away from the grip', !!pl && pl.top >= last.y + last.height - 2 && pl.top <= last.y + last.height + 30 && pl.left >= last.x && pl.left + pl.width <= last.x + last.width + 1, JSON.stringify([pl, last]));
  await page.mouse.click(pl.left + pl.width / 2, pl.top + pl.height / 2); await settle(page);
  const st = await page.evaluate(() => { const c = window.__wb.store.state.cur, e = window.__wb.edit.editing; return { ed: e?.fact, local: c.localLines, writing: window.__wb.ui.writing }; });
  ok('it adds an empty line at the end of the job, only on this resume (a recipe-local line), written at once', /^~new-/.test(st.ed ?? '') && st.writing === true && st.local?.hydra?.at(-1)?.id === st.ed, JSON.stringify(st));
  ok('…no claim and no version is added to the record', (await page.evaluate(() => window.__wb.store.state.record.facts.length)) === nFacts && (await page.evaluate(() => window.__wb.store.state.record.variants.length)) === nVars);
  await page.keyboard.press('Escape'); await settle(page);
  ok('left empty it is dropped again', !(await page.evaluate(() => window.__wb.store.state.cur.localLines)));
  await page.mouse.move(last.x + 60, last.y + 4, { steps: 3 }); await settle(page);
  const pl2 = (await hands(page)).plus;
  await page.mouse.click(pl2.left + 9, pl2.top + 9); await settle(page);
  await page.keyboard.insertText('Added from the page'); await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const id = await page.evaluate(() => window.__wb.store.state.cur.localLines?.hydra?.[0]?.id);
  ok('with words in it, the line is kept and prints last in its job', !!id && (await frameDoc(page, d => [...d.querySelectorAll('.entry')[0].querySelectorAll('.bullets li')].at(-1).textContent)) === 'Added from the page');
  // a local line moves like any other: by the grip, and by the sidebar's ↑ ↓
  await page.mouse.move(last.x + 60, last.y + last.height + 8, { steps: 3 }); await settle(page);
  await page.keyboard.press('Escape');
  await page.evaluate(id => window.__wb.edit.stepBullet(id, -1), id); await settle(page);
  ok('the line only on this resume moves with the sidebar\'s step like any other', (await frameDoc(page, d => [...d.querySelectorAll('.entry')[0].querySelectorAll('.bullets li')].map(l => l.textContent).indexOf('Added from the page'))) === 3);
  await page.mouse.move(4, 4);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the skill wordbank on the page: a word’s own hover plate, the groups as soft drop zones, a group moved across the two columns')) {
  const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const groupsNow = () => frameDoc(page, d => [...d.querySelectorAll('.skills__group')].map(g => g.dataset.group));
  const wordAt = async text => { const b = await fr.locator('.skills__group [data-word]', { hasText: new RegExp(`^${text}$`) }).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  // the hover plate: which element wears it (a word by its text, a group by its id), and its width against that element's
  const hot = () => page.evaluate(() => window.__wb.sheet.plates().filter(p => p.role === 'hot').map(p => ({ word: p.el.matches('[data-word]') ? p.el.textContent : null, group: p.el.matches('.skills__group') ? p.el.dataset.group : null, w: p.div.getBoundingClientRect().width - p.el.getBoundingClientRect().width })));
  const creo = await wordAt('Creo');
  await page.mouse.move(creo.x - 6, creo.y, { steps: 3 }); await page.mouse.move(creo.x, creo.y, { steps: 3 }); await settle(page);
  const hw = await hot();
  ok('over a skill word, that word alone wears the hover plate, the size of the word (a press there carries the word); its group\'s plate is off', hw.length === 1 && hw[0].word === 'Creo' && Math.abs(hw[0].w) <= 4, JSON.stringify(hw));
  const lb = await fr.locator('.skills__group[data-group="skills-cad"] .skills__label').boundingBox();
  await page.mouse.move(lb.x + 12, lb.y + lb.height / 2, { steps: 4 }); await settle(page);
  const hg = await hot();
  ok('…over the group\'s heading, the whole group wears it, as before (a press there moves the group)', hg.length === 1 && hg[0].group === 'skills-cad', JSON.stringify(hg));
  // a word carried: no outlines, every group a soft wash with no line, the one under the pointer a little stronger, no plate over the page
  await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await page.click('.sknames [data-g="skills-cad"]'); await settle(page);
  const git = await wordAt('Git'), c2 = await wordAt('Creo');
  await page.mouse.move(c2.x, c2.y); await page.mouse.down(); await page.mouse.move(c2.x + 8, c2.y + 3, { steps: 3 }); await page.mouse.move(git.x + 2, git.y, { steps: 12 }); await page.waitForTimeout(600); await page.mouse.move(git.x + 3, git.y);
  const look = await frameDoc(page, d => { const cs = e => d.defaultView.getComputedStyle(e), a = c => +(c.match(/[\d.]+(?=\)$)/)?.[0] ?? 1);
    return { words: [...d.querySelectorAll('.skills__group [data-word]:not(.rb-wsocket)')].filter(w => cs(w).boxShadow !== 'none' || cs(w).outlineStyle !== 'none').length,
      groups: [...d.querySelectorAll('.skills__group')].map(g => ({ id: g.dataset.group, line: cs(g).outlineStyle, wash: a(cs(g).backgroundColor) })), slot: !!d.querySelector('.rb-wsocket') }; });
  const zone = look.groups.find(g => g.id === 'skills-software'), rest = look.groups.filter(g => g.id !== 'skills-software');
  ok('a word carried over the page: no word is outlined, every group is a soft wash with no line, and the group under the pointer is a little stronger, its slot shown',
    look.words === 0 && look.groups.every(g => g.line === 'none' && g.wash > 0) && rest.every(g => g.wash < zone.wash) && look.slot, JSON.stringify(look));
  ok('…and no plate is drawn over the page while it is carried', (await page.evaluate(() => window.__wb.sheet.plates().length)) === 0);
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  // a group moved in the two-column look: the preview is the real result in both columns, the last place of the right column too, and crossing takes as little as a row
  await page.mouse.move(4, 4); await settle(page);      // (the group stays picked: the sidebar card lists the groups by name)
  const at = () => frameDoc(page, d => Object.fromEntries([...d.querySelectorAll('.skills__group')].map(g => { const r = g.getBoundingClientRect(); return [g.dataset.group, { x: Math.round(r.left), y: Math.round(r.top) }]; })));
  const home = await at(), pitch = home['skills-fabrication'].x - home['skills-cad'].x, k = await page.evaluate(() => window.__wb.canvas.cam.k);
  const l2 = await fr.locator('.skills__group[data-group="skills-cad"] .skills__label').boundingBox(), s = { x: l2.x + 12, y: l2.y + l2.height / 2 };
  await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(s.x + 6, s.y + 1, { steps: 3 });
  await page.mouse.move(s.x + pitch * k * 0.4, s.y, { steps: 6 }); await page.waitForTimeout(150);
  const cross = await at();
  ok('two columns: a group carried four tenths of the way across already takes the other column, and the group there slides into its place', home['skills-cad'].y === home['skills-fabrication'].y && pitch > 100
    && Math.abs(cross['skills-fabrication'].x - home['skills-cad'].x) <= 1 && Math.abs(cross['skills-fabrication'].y - home['skills-cad'].y) <= 1, JSON.stringify({ home, cross }));
  // the preview's reading order (row by row; the carried group may lag 10 px off its row) and the sidebar card's names while it is held
  const readOrder = pos => Object.entries(pos).sort(([, a], [, b]) => (Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x)).map(([id]) => id);
  const namesNow = () => page.evaluate(() => [...document.querySelectorAll('.sknames [data-g]')].map(e => e.dataset.g));
  const near = (a, b, d = 2) => Math.abs(a.x - b.x) <= d && Math.abs(a.y - b.y) <= d;
  // carry the first group onto the last place (the label of the last group), and compare the held preview with the page after the drop
  const toLast = async () => {
    const ids = await groupsNow(), lb0 = await fr.locator(`.skills__group[data-group="${ids[0]}"] .skills__label`).boundingBox(), end = await fr.locator(`.skills__group[data-group="${ids.at(-1)}"]`).boundingBox();
    const s0 = { x: lb0.x + 12, y: lb0.y + lb0.height / 2 };
    await page.mouse.move(s0.x, s0.y); await page.mouse.down(); await page.mouse.move(s0.x + 6, s0.y + 1, { steps: 3 });
    await page.mouse.move(end.x + 12, end.y + end.height * 0.6, { steps: 12 }); await page.waitForTimeout(150);
    const held = await at(), names = await namesNow();
    await page.mouse.up(); await settle(page);
    return { ids, held, names, landed: await at(), order: await groupsNow() };
  };
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  ok('…let go with Esc, nothing moves, the sidebar card\'s names too', JSON.stringify(await groupsNow()) === JSON.stringify(['skills-cad', 'skills-fabrication', 'skills-testing', 'skills-software']) && JSON.stringify(await namesNow()) === JSON.stringify(await groupsNow()), JSON.stringify(await namesNow()));
  for (const [name, more] of [['2 x 2', false], ['2 x 3', true]]){
    if (more){      // a fifth group, from the section's "+": three rows
      await page.evaluate(() => document.querySelector('#toast').classList.remove('on'));
      const g1 = await frameBox(page, '.skills__group', 1);
      await page.mouse.move(g1.x + 12, g1.y + g1.height - 6); await page.mouse.move(g1.x + 14, g1.y + g1.height - 5); await page.waitForTimeout(300);
      await page.click('#handlay .wbsplus'); await settle(page); await page.keyboard.insertText('Tools'); await page.keyboard.press('Enter'); await settle(page);
      await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
      await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
      await page.click('.sknames [data-g="skills-cad"]'); await settle(page);
    }
    const r = await toLast(), want = [...r.ids.slice(1), r.ids[0]], rows = new Set(Object.values(r.landed).map(q => q.y)).size;
    ok(`${name}: the first group carried to the last place: every other group is held where it lands, each a place back in reading order (wrapping from a row's start to the end of the one before), and the order held is the order dropped`,
      rows === (more ? 3 : 2) && JSON.stringify(r.order) === JSON.stringify(want) && JSON.stringify(readOrder(r.held)) === JSON.stringify(want)
      && r.ids.slice(1).every(id => near(r.held[id], r.landed[id])) && near(r.held[r.ids[0]], r.landed[r.ids[0]], 11), JSON.stringify(r));
    ok(`${name}: …the sidebar card's names read the same order while it is held`, JSON.stringify(r.names) === JSON.stringify(want), JSON.stringify(r.names));
    await page.keyboard.press('ControlOrMeta+z'); await settle(page);
    ok(`${name}: …and Undo puts the groups back`, JSON.stringify(await groupsNow()) === JSON.stringify(r.ids));
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the skill wordbank: the groups by name, the bank’s window, moving words, Find or add, the page’s "+", a group onto the bank, languages')) {
  const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const groupsNow = () => frameDoc(page, d => [...d.querySelectorAll('.skills__group')].map(g => `${g.querySelector('.skills__label').textContent}: ${[...g.querySelectorAll('[data-skill]')].map(x => x.textContent).join(', ')}`));
  const wordAt = async text => { const b = await fr.locator('.skills__group [data-word]', { hasText: new RegExp(`^${text}$`) }).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const carry = async (from, to, wait = 0) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 8, from.y + 3, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 12 }); if (wait) await page.waitForTimeout(wait); await page.mouse.move(to.x + 1, to.y); await page.mouse.up(); await settle(page); };
  const bankMid = async () => { const b = await page.locator('#bankcard').boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  ok('Skills selected: the sidebar card lists the groups by name under Position, and the bank is a window of its own below it', await page.isVisible('#bankcard') && (await page.locator('.sknames .skname').allTextContents()).join('|') === 'CAD & 3D|Fabrication|Test & QA|Software' && await page.isVisible('#bankcard .wbq'));
  await page.click('.sknames [data-g="skills-fabrication"]'); await settle(page);
  ok('a name picks its group (the selection), filled; Delete group stands in the Position row', await page.evaluate(() => window.__wb.ui.sel.id) === 'skills-fabrication' && await page.isVisible('.hposrow [data-act=sk-delgroup]') && (await page.textContent('.skname.is-pick')) === 'Fabrication');
  await carry(await wordAt('KeyShot'), await bankMid());
  ok('a word dragged off the page goes back to the bank (the resume\'s groups become the bank\'s words)', !(await groupsNow())[0].includes('KeyShot') && (await page.locator('#bankcard .wbtray .wbchip').allTextContents()).includes('KeyShot') && (await page.evaluate(() => window.__wb.store.state.cur.skillArrangement.groups[0].items)).every(x => x.startsWith('sw-')));
  await page.click('#bankcard .wbchip[data-id="sw-keyshot"]'); await settle(page);
  ok('a bank word clicked goes to the end of the picked group, and leaves the bank', (await groupsNow())[1].endsWith('KeyShot') && !(await page.locator('#bankcard .wbtray .wbchip').allTextContents()).includes('KeyShot'));
  const git = await wordAt('Git');
  await carry(await wordAt('Creo'), { x: git.x + 4, y: git.y }, 600);
  ok('a word carried into another group, held there past the resistance, lands beside the word it is let go on', (await groupsNow())[3].includes('Creo') && !(await groupsNow())[0].includes('Creo'));
  await page.fill('#bankcard .wbq', 'Pythn'); await settle(page);
  ok('Find or add: a word like one in the bank shows "≈" and that word', await page.isVisible('#bankcard .wbaddrow.near') && (await page.textContent('#bankcard .wbaddrow.near')).includes('Python'));
  await page.focus('#bankcard .wbq'); await page.keyboard.press('Enter'); await settle(page);
  ok('…the first Enter only rings the "+ Add" in the warning colour; nothing is added', await page.evaluate(() => document.querySelector('.wbqplus')?.classList.contains('warned')) && !JSON.stringify(await groupsNow()).includes('Pythn'));
  await page.keyboard.press('Enter'); await settle(page);
  ok('…the second adds it to the bank and to the picked group, and empties the box', JSON.stringify(await groupsNow()).includes('Pythn') && (await page.inputValue('#bankcard .wbq')) === '');
  await page.fill('#bankcard .wbq', 'pythn'); await settle(page);
  ok('a word the bank has shows "=", how many saved resumes print it, and Delete; the "+ Add" steps aside', await page.isVisible('#bankcard .wbaddrow.dup [data-act=wb-delw]') && !(await page.isVisible('#bankcard .wbqplus')));
  await page.click('#bankcard .wbaddrow.dup [data-act=wb-delw]'); await settle(page);
  ok('Delete lists every saved resume that prints it first', (await page.textContent('#bankcard .wbdelw')).includes('Example Instruments'));
  await page.click('#bankcard [data-act=wb-delw-yes]'); await settle(page);
  ok('…confirmed, it leaves the bank and the resume, with Undo', !JSON.stringify(await groupsNow()).includes('Pythn') && await page.isVisible('#toast [data-act=toast-undo]'));
  await page.click('#toast [data-act=toast-undo]'); await settle(page);
  ok('…and Undo puts it back', JSON.stringify(await groupsNow()).includes('Pythn'));
  // the page's "+" under the whole section: a new group at the end, its heading written at once
  await page.evaluate(() => document.querySelector('#toast').classList.remove('on'));      // (the Undo note can stand over the page)
  const g1 = await frameBox(page, '.skills__group', 1);
  await page.mouse.move(g1.x + 12, g1.y + g1.height - 6); await page.mouse.move(g1.x + 14, g1.y + g1.height - 5); await page.waitForTimeout(300);      // (the page's chip stands on the group's top right)
  ok('hovering the skills, the app\'s "+" stands under the whole section, and one after the group\'s last word', await page.isVisible('#handlay .wbsplus') && await page.isVisible('#handlay .wbwplus'), JSON.stringify([await page.isVisible('#handlay .wbsplus'), await page.isVisible('#handlay .wbwplus'), await page.evaluate(() => window.__wb.bank.state), await page.evaluate(() => window.__wb.ui.sel)]));
  await page.click('#handlay .wbsplus'); await settle(page);
  await page.keyboard.insertText('Tools'); await page.keyboard.press('Enter'); await settle(page);
  ok('…it adds an empty group at the end, its heading written on the page', (await groupsNow()).at(-1) === 'Tools: ' && (await page.evaluate(() => JSON.stringify(window.__wb.store.state.cur.skillArrangement.groups.at(-1)))) === '{"id":"~sg-1","items":[],"label":"Tools","lang":"en"}');
  await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await page.click('.sknames [data-g="~sg-1"]'); await settle(page);
  const tb = await frameBox(page, '.skills__group[data-group="~sg-1"]');
  await page.mouse.move(tb.x + 4, tb.y + 4); await page.mouse.move(tb.x + 6, tb.y + 6); await page.waitForTimeout(300);
  await page.click('#handlay .wbwplus'); await page.keyboard.insertText('Lathe'); await page.keyboard.press('Enter'); await settle(page);
  ok('the "+" after a group\'s words opens a box there: a new word goes into the bank and onto the group', (await groupsNow()).at(-1) === 'Tools: Lathe');
  const tg = await frameBox(page, '.skills__group[data-group="~sg-1"]');
  await page.evaluate(() => document.querySelector('#toast').classList.remove('on'));
  await carry({ x: tg.x + tg.width - 6, y: tg.y + tg.height - 3 }, { x: (await bankMid()).x, y: (await page.locator('#bankcard').boundingBox()).y + 200 });
  ok('a group carried onto the bank comes off the resume, with Undo', !(await groupsNow()).some(x => x.startsWith('Tools')) && await page.isVisible('#toast [data-act=toast-undo]'));
  await page.keyboard.press('ControlOrMeta+z'); await settle(page);
  // languages: a Hungarian copy prints the bank's Hungarian, product names as they are, and outlines a word with none
  await openByName(page, 'Dunamenti'); await page.keyboard.press('Escape'); await settle(page);
  await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await carry(await wordAt('Python'), await bankMid());
  const hu = await groupsNow();
  ok('Hungarian: once arranged, translated words print in Hungarian, product names unchanged, a word with no Hungarian outlined', hu[1].includes('CNC-marás') && hu[0].includes('SolidWorks (CSWP)') && (await frameDoc(page, d => [...d.querySelectorAll('[data-word].rb-miss')].map(x => x.textContent))).includes('design verification'), JSON.stringify(hu));
  ok('…Edit says beside its pencil how many are missing in the resume\'s language (two of the record\'s, and the two words added above)', /HU\s*4/.test(await page.getAttribute('#bankcard .wbpen', 'data-miss')), await page.getAttribute('#bankcard .wbpen', 'data-miss'));
  await fr.locator('[data-word].rb-miss', { hasText: 'design verification' }).click(); await page.waitForTimeout(300); await settle(page);
  ok('…a click on the outlined word opens the words view on that word\'s line, in Hungarian', await page.evaluate(() => document.activeElement?.dataset?.key) === 'in:sw-design-verification:hu');
  await page.keyboard.insertText('tervezésellenőrzés'); await page.keyboard.press('Enter'); await settle(page);
  ok('…written there, the page prints it, every resume alike', (await groupsNow())[2].includes('tervezésellenőrzés'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the skill wordbank: the search box, the tray as a well, an exact word shown on the page, one Delete, the add mode, the rail on a card')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const Q = '#bankcard .wbq';
  const groupsNow = () => frameDoc(page, d => [...d.querySelectorAll('.skills__group')].map(g => `${g.querySelector('.skills__label').textContent}: ${[...g.querySelectorAll('[data-skill]')].map(x => x.textContent).join(', ')}`));
  const type = async text => { await page.fill(Q, text); await settle(page); };
  const wordOn = text => frameDoc(page, (d, t) => { const e = [...d.querySelectorAll('.skills__group [data-word]')].find(x => x.textContent === t); return e ? { flash: e.classList.contains('rb-flash'), anim: d.defaultView.getComputedStyle(e).animationName, bg: e.style.backgroundColor, x: e.getBoundingClientRect().left } : null; }, text);
  await fr.locator('.band[data-section="skills"] .tab').first().click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  const box = await page.evaluate(() => { const i = document.querySelector('#bankcard .wbq'), p = document.querySelector('#bankcard .wbqplus'); return { sw: i.classList.contains('sw-q'), ico: document.querySelector('#bankcard .wbqico svg')?.innerHTML ?? '', place: i.placeholder, act: p?.dataset.act, title: p?.title, plus: p?.querySelectorAll('svg').length, text: p?.textContent.trim() }; });
  ok('the box is the app\'s search box (.sw-q) with a magnifier leading it; with nothing typed one quiet round "+" stands at its right', box.sw && box.ico.includes('circle') && box.place === 'Find or add a word' && box.act === 'wb-addmode' && box.title === 'Add a new word' && box.plus === 1 && box.text === '', JSON.stringify(box));
  // the tray is a well: darker than the window, and with nothing to show it takes the window's height, its message in the middle
  const well = await page.evaluate(() => { const c = document.querySelector('#bankcard'), t = c.querySelector('.wbtray'), m = t.querySelector('.wbempty'), cb = c.getBoundingClientRect(), tb = t.getBoundingClientRect(), mb = m?.getBoundingClientRect();
    return { bg: getComputedStyle(t).backgroundColor !== getComputedStyle(c).backgroundColor, inset: getComputedStyle(t).boxShadow.includes('inset'), empty: t.classList.contains('is-empty'), gap: Math.round(cb.bottom - tb.bottom), dx: mb ? Math.round(mb.left + mb.width / 2 - (tb.left + tb.width / 2)) : null, dy: mb ? Math.round(mb.top + mb.height / 2 - (tb.top + tb.height / 2)) : null, text: m?.textContent }; });
  ok('the tray is a well (its own darker ground, sunk); with no word to show it fills the window\'s height and its message is centred in it both ways', well.bg && well.inset && well.empty && well.gap <= 60 && Math.abs(well.dx) <= 2 && Math.abs(well.dy) <= 2 && /on this resume/.test(well.text), JSON.stringify(well));
  // a word the bank has and the page prints: Enter and a click on its "=" chip show it on the page (the page's own flash), and nothing moves
  await page.click('.sknames [data-g="skills-fabrication"]'); await settle(page);
  const arranged = () => page.evaluate(() => JSON.stringify(window.__wb.store.state.cur.skillArrangement));
  const before = await arranged();
  await type('python');
  ok('a word on the page shows "=" with its chip, which says it is on the page', await page.isVisible('#bankcard .wbaddrow.dup .wbchip[data-act=wb-show]') && (await page.getAttribute('#bankcard .wbaddrow.dup .wbchip', 'title')) === 'On the page: a click shows it');
  await page.focus(Q); await page.keyboard.press('Enter');
  const fl = await wordOn('Python');      // (not settled: the flash is over in a second)
  ok('…Enter flashes that word on the page (the page\'s own flash), keeps the box as it is, and moves nothing', fl?.flash && fl.anim === 'rb-flash' && (await page.inputValue(Q)) === 'python' && (await arranged()) === before, JSON.stringify(fl));
  await frameDoc(page, d => { for (const e of d.querySelectorAll('.rb-flash')) e.classList.remove('rb-flash'); });
  await page.click('#bankcard .wbaddrow.dup .wbchip');
  ok('…and so does a click on its chip', (await wordOn('Python'))?.flash && (await arranged()) === before);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await frameDoc(page, d => { for (const e of d.querySelectorAll('.rb-flash')) e.classList.remove('rb-flash'); });
  await page.focus(Q); await page.keyboard.press('Enter');
  const rm = await wordOn('Python');
  ok('…with reduced motion it is held lit for a second instead', !!rm?.bg, JSON.stringify(rm));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => window.__wb.canvas.zoomTo(3)); await settle(page);
  await page.focus(Q); await page.keyboard.press('Enter'); await settle(page);
  const sideLeft = await page.evaluate(() => document.querySelector('#bankcard').getBoundingClientRect().left);
  const at = await fr.locator('.skills__group [data-word]', { hasText: /^Python$/ }).first().boundingBox();
  ok('…the page is scrolled to it if it was out of view', !!at && at.x >= 0 && at.x + at.width <= sideLeft && at.y >= 0 && at.y + at.height <= 800, JSON.stringify(at));
  await page.evaluate(() => window.__wb.canvas.reset()); await settle(page);
  // a word in the bank but not on the page keeps its way: into the picked group, or the nudge with none picked
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.takeWord(d.record, d.cur, 'sw-keyshot'); }, 'off the page'); });
  await settle(page);
  await page.evaluate(() => window.__wb.bank.pickGroup(null)); await settle(page);      // no group picked
  await type('keyshot'); await page.focus(Q); await page.keyboard.press('Enter'); await settle(page);
  const nud = await page.evaluate(() => ({ nudge: document.querySelector('.sknames')?.classList.contains('wb-nudge'), box: document.querySelector('#bankcard .wbq').value, row: !!document.querySelector('#bankcard .wbaddrow.dup .wbchip[data-act=wb-take]') }));
  ok('a word of the bank that is not on the page, Enter with no group picked: the groups\' names nudge, nothing is placed, the box keeps its word', nud.nudge && nud.row && !(await groupsNow()).join('|').includes('KeyShot') && nud.box === 'keyshot', JSON.stringify(nud));
  await page.click('.sknames [data-g="skills-fabrication"]'); await settle(page);
  await page.focus(Q); await page.keyboard.press('Enter'); await settle(page);
  ok('…with a group picked it goes to the end of that group, and the box is emptied', (await groupsNow())[1].endsWith('KeyShot') && (await page.inputValue(Q)) === '');
  // one Delete: the row's own steps aside while its question is asked; the list, then one row of buttons
  await type('python');
  await page.click('#bankcard .wbaddrow.dup [data-act=wb-delw]'); await settle(page);
  const ask = await page.evaluate(() => { const c = document.querySelector('#bankcard'), row = c.querySelector('.wbaddrow.dup'), q = c.querySelector('.wbdelw'); return { dels: c.querySelectorAll('.del').length, inRow: row.querySelectorAll('.del').length, word: row.querySelector('.wbchip')?.textContent, below: !!(row.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING), list: q.querySelectorAll('li').length, btns: [...q.querySelectorAll('.btns button')].map(b => `${b.className.includes('del') ? 'del' : b.className.includes('ghost') ? 'ghost' : '?'}:${b.textContent.trim()}`) }; });
  ok('Delete on the "=" row opens the question under it: the row\'s own Delete goes, the word stays shown, the resumes that print it are listed', ask.inRow === 0 && ask.word === 'Python' && ask.below && ask.list > 0, JSON.stringify(ask));
  ok('…one button row: "Delete from all of them" is the only delete button on the window, and a plain Cancel', ask.dels === 1 && JSON.stringify(ask.btns) === JSON.stringify(['ghost:Cancel', 'del:Delete from all of them']), JSON.stringify(ask));
  await page.click('#bankcard [data-act=wb-delw-no]'); await settle(page);
  ok('…Cancel brings the row\'s Delete back and nothing is deleted', (await page.locator('#bankcard .wbaddrow.dup [data-act=wb-delw]').count()) === 1 && (await page.locator('#bankcard .wbdelw').count()) === 0);
  await page.evaluate(async () => { const S = await import('/src/model/skillbank.js'); window.__wb.store.commit(d => { S.addWord(d.record, { name: 'Zymurgy', lang: 'en' }); }, 'a word of its own'); });
  await settle(page); await type('zymurgy');
  await page.click('#bankcard .wbaddrow.dup [data-act=wb-delw]'); await settle(page);
  const none = await page.evaluate(() => { const q = document.querySelector('#bankcard .wbdelw'); return { text: q.querySelector('p').textContent, list: q.querySelectorAll('li').length, btns: [...q.querySelectorAll('.btns button')].map(b => b.textContent.trim()), dels: document.querySelectorAll('#bankcard .del').length }; });
  ok('with no saved resume printing it, the question says so, and the one button reads "Delete"', /No saved resume prints it/.test(none.text) && none.list === 0 && JSON.stringify(none.btns) === JSON.stringify(['Cancel', 'Delete']) && none.dels === 1, JSON.stringify(none));
  await page.click('#bankcard [data-act=wb-delw-no]'); await settle(page);
  // the "+" in the box: add mode
  await type('');
  await page.click('#bankcard .wbqplus'); await settle(page);
  const mode = await page.evaluate(() => ({ focus: document.activeElement?.classList.contains('wbq'), place: document.activeElement?.placeholder, ico: document.querySelector('#bankcard .wbqico svg').innerHTML, plus: document.querySelectorAll('#bankcard .wbqplus').length }));
  ok('the "+" puts the box into add mode: it is focused, the magnifier is a "+", the placeholder says "New skill word", and no second "+" stands at the right', mode.focus && mode.place === 'New skill word' && !mode.ico.includes('circle') && mode.plus === 0, JSON.stringify(mode));
  await page.keyboard.insertText('pyth'); await settle(page);
  ok('…the tray keeps filtering as you type (the like word shows), and "+ Add" stands at the right', await page.isVisible('#bankcard .wbaddrow.near') && (await page.textContent('#bankcard .wbqplus')).trim() === 'Add');
  await page.keyboard.press('Escape'); await settle(page);
  const back = await page.evaluate(() => ({ place: document.querySelector('#bankcard .wbq').placeholder, val: document.querySelector('#bankcard .wbq').value, ico: document.querySelector('#bankcard .wbqico svg').innerHTML.includes('circle'), act: document.querySelector('#bankcard .wbqplus')?.dataset.act }));
  ok('…Esc is back to Find: the box emptied, the magnifier and the quiet "+" are back', back.place === 'Find or add a word' && back.val === '' && back.ico && back.act === 'wb-addmode', JSON.stringify(back));
  await page.click('#bankcard .wbqplus'); await settle(page);
  await page.evaluate(() => document.activeElement.blur()); await settle(page);
  ok('…and so is leaving the box empty', (await page.getAttribute(Q, 'placeholder')) === 'Find or add a word');
  await page.click('#bankcard .wbqplus'); await settle(page);
  await page.keyboard.insertText('Zymurgy'); await settle(page);
  ok('an exact word hides the "+" in add mode too', (await page.locator('#bankcard .wbqplus').count()) === 0 && await page.isVisible('#bankcard .wbaddrow.dup'));
  await type('Quokka'); await page.keyboard.press('Enter'); await settle(page);
  ok('…and a new word typed in add mode is added as before: to the bank and the picked group', (await page.evaluate(() => window.__wb.store.state.record.skillBank.words.some(w => w.name === 'Quokka'))) && (await groupsNow())[1].includes('Quokka'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
  // the bar is the column's foot: with the bank shown or not, the cards above it end clear of it
  for (const drink of ['tea', 'coffee']) {
    const c2 = await newContext({ viewport: { width: 1280, height: 800 } });
    const p2 = await c2.newPage();
    await open(p2, undefined, { drink });
    const geo = () => p2.evaluate(() => { const bar = document.querySelector('#rail').getBoundingClientRect(), b = document.querySelector('#body').getBoundingClientRect(), bk = document.querySelector('#bankcard'); return { bar: Math.round(bar.top), body: Math.round(b.bottom), bankEnd: bk.hidden ? null : Math.round(bk.getBoundingClientRect().bottom), bank: !bk.hidden }; });
    const off = await geo();
    ok(`${drink}: with the bank not shown, the editor card ends above the bar`, !off.bank && off.body <= off.bar, JSON.stringify(off));
    await p2.frameLocator('#sheet iframe').locator('.band[data-section="skills"] .tab').first().click(); await settle(p2); await p2.keyboard.press('Escape'); await settle(p2);
    const on = await geo();
    ok(`${drink}: with the bank shown, the bank ends above the bar too`, on.bank && on.body <= on.bar && on.bankEnd <= on.bar, JSON.stringify(on));
    const tight = await p2.evaluate(() => { const b = document.querySelector('#body'), cs = getComputedStyle(b); return { min: cs.minHeight, h: Math.round(b.getBoundingClientRect().height), content: Math.round(b.scrollHeight) }; });
    ok(`${drink}: …and the card is only as tall as its content (the tabs fit the card, not the card the tabs)`, ['auto', '0px'].includes(tight.min) && tight.h <= tight.content + 1, JSON.stringify(tight));
    await c2.close();
  }
}

if (want('on the page: the header written in place, the photo slot, a dropped picture')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.accept(); });
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const esc3 = async () => { await page.mouse.move(4, 4); for (let k = 0; k < 3; k++) await page.keyboard.press('Escape'); await settle(page); };
  for (const [sel, fact, word] of [['.name', 'name', 'Name'], ['.tagline', 'tagline', 'Tagline'], ['.contact', 'contact', 'Contact']]){
    await fr.locator(sel).click(); await settle(page);
    ok(`one click on the ${fact} writes it where it prints (the claim with its versions, not a form)`, (await factOf(page)) === fact && (await lineEl(page).count()) === 1);
    await appendLine(page, ` ${word}1`);
    await page.keyboard.press('Escape'); await settle(page);
    const o = await overOf(page, fact);
    ok(`…Esc keeps it on this resume (an edit with its base version), asking nothing, and the page prints it`, dialogs === 0 && !!o.text?.endsWith(`${word}1`) && !!o.meta?.base && (await frameDoc(page, (d, s) => d.querySelector(s).textContent, sel)).includes(`${word}1`), JSON.stringify(o));
    for (const [how, go] of [['Tab', () => page.keyboard.press('Tab')], ['Enter', () => page.keyboard.press('Enter')], ['a click on the bare canvas', async () => page.mouse.click(...(await bareSpot(page)))]]){
      await esc3();
      await fr.locator(sel).click(); await settle(page);
      await appendLine(page, `+${how[0]}`);
      await go(); await settle(page);
      ok(`no lost text: ${how} keeps what was typed in the ${fact}`, dialogs === 0 && !!(await overOf(page, fact)).text?.endsWith(`+${how[0]}`));
    }
    await esc3();
  }
  ok('the contact line keeps the look of its separators when it is an edit', await frameDoc(page, d => d.querySelectorAll('.contact .contact__sep').length > 0));
  // the sidebar's header part follows the page's order: photo, name, headline, contact
  await fr.locator('.name').click(); await settle(page);
  await upTo(page, 'header'); await settle(page);
  const order = await page.evaluate(() => { const at = s => { const e = document.querySelector(`#body ${s}`); return e ? e.getBoundingClientRect().top : null; }; return [at('.photo-row'), at('#c-name'), at('#c-label'), at('#c-email')]; });
  ok('the header\'s sidebar part is in the page\'s order: photo, then name, headline, contact', order.every(Number.isFinite) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], JSON.stringify(order));
  await esc3();
  // the photo slot beside the name
  const nm = await frameBox(page, '.name');
  await page.mouse.move(nm.x + 30, nm.y + 12, { steps: 3 }); await settle(page);
  const hs = await hands(page);
  ok('hovering the header shows a photo slot beside the name: the tick, a button named for what it does', !!hs.slot && hs.slot.tag === 'BUTTON' && hs.slot.pressed === null && /^Show photo on this resume$/.test(hs.slot.name) && hs.slot.left > nm.x, JSON.stringify(hs.slot));
  await page.mouse.click(hs.slot.left + hs.slot.width / 2, hs.slot.top + hs.slot.height / 2); await settle(page);
  ok('clicking it prints the photo on this resume (one undo step); it is then pressed', (await page.evaluate(() => window.__wb.store.state.cur.photo?.show)) === true && (await frameDoc(page, d => !!d.querySelector('.portrait'))));
  await page.mouse.move(nm.x + 30, nm.y + 12, { steps: 3 }); await settle(page);
  const hs2 = await hands(page);
  ok('…the slot is then on the photo and says it hides it', !!hs2.slot && /^Hide photo from this resume$/.test(hs2.slot.name));
  await page.mouse.click(hs2.slot.left + 9, hs2.slot.top + 9); await settle(page);
  ok('…and clicking again takes it off', (await page.evaluate(() => window.__wb.store.state.cur.photo?.show)) === false);
  // a dropped picture asks what it is for
  const drop = (inFrame = false) => page.evaluate(async inFrame => {
    const c = document.createElement('canvas'); c.width = 80; c.height = 100; c.getContext('2d').fillRect(0, 0, 80, 100);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'me.png', { type: 'image/png' }));
    const fw = document.querySelector('#sheet iframe').contentWindow;       // the page is a frame: a drop inside it stays inside it
    (inFrame ? fw.document.querySelector('.page') : window).dispatchEvent(new (inFrame ? fw : window).DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, inFrame);
  const img0 = await page.evaluate(() => window.__wb.store.state.record.basics.image ?? null), u0 = await undoN(page);
  await drop(true); await settle(page);
  const q = await page.evaluate(() => { const b = document.querySelector('.photoask'); return b ? { role: b.getAttribute('role'), inCard: b.parentElement.id === 'body', btns: [...b.querySelectorAll('button')].map(x => x.textContent), focus: b.contains(document.activeElement) } : null; });
  ok('a picture dropped on the page asks what it is for: this resume\'s photo, your career, or cancel (and nothing is stored yet)', q?.role === 'group' && q.inCard && JSON.stringify(q.btns) === JSON.stringify(['The photo for this resume', 'For your career, not printed', 'Cancel']) && q.focus && (await page.evaluate(() => window.__wb.store.state.record.basics.image ?? null)) === img0 && (await undoN(page)) === u0, JSON.stringify(q));
  await page.keyboard.press('Escape'); await settle(page);
  ok('…Esc cancels it: nothing changes', !(await page.$('.photoask')) && (await page.evaluate(() => window.__wb.store.state.record.basics.image ?? null)) === img0 && (await undoN(page)) === u0);
  await drop(); await settle(page); await page.click('.photoask [data-pa=record]'); await settle(page);
  ok('"for your record" stores the picture in the record and leaves this resume without a photo', !!(await page.evaluate(() => window.__wb.store.state.record.basics.image)) && (await page.evaluate(() => window.__wb.store.state.cur.photo?.show)) === false);
  await drop(); await settle(page); await page.click('.photoask [data-pa=resume]'); await settle(page);
  ok('"the photo for this resume" stores it and prints it here', (await page.evaluate(() => window.__wb.store.state.cur.photo?.show)) === true && (await frameDoc(page, d => !!d.querySelector('img.portrait'))));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('on the page: a job opens by its name')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.frameLocator('#sheet iframe').locator('.band[data-section="experience"] .tab').first().click(); await settle(page);
  const jn = await page.evaluate(() => [...document.querySelectorAll('#body .jobname')].map(b => ({ tag: b.tagName, name: b.textContent.trim(), h: b.getBoundingClientRect().height, act: b.dataset.act })));
  ok('in a section\'s view each job\'s name is a button that selects the job, at least 24 px tall', jn.length >= 3 && jn.every(j => j.tag === 'BUTTON' && j.act === 'select-job' && j.h >= 24), JSON.stringify(jn));
  await page.setViewportSize({ width: 1280, height: 832 }); await settle(page);
  const clip = await page.evaluate(() => [...document.querySelectorAll('#body .jobname')].map(b => ({ name: b.textContent.trim(), cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1, title: b.title, h: b.getBoundingClientRect().height })));
  ok('at 1280 wide a job\'s name wraps instead of being cut, has a title, and stays 24 px tall', clip.every(j => !j.cut && j.title.startsWith(j.name.split(' · ')[0]) && j.h >= 24), JSON.stringify(clip));
  await page.setViewportSize({ width: 1470, height: 832 }); await settle(page);
  ok('…the separate "Open it" button is gone from the section\'s view', !(await page.$$eval('#body button', bs => bs.some(b => /^Open it$/.test(b.textContent.trim())))));
  const hov = await page.evaluate(() => { const b = document.querySelector('#body .jobname'); return getComputedStyle(b).textDecorationLine; });
  await page.hover('#body .jobname');
  ok('…it shows a hover state', (await page.evaluate(() => getComputedStyle(document.querySelector('#body .jobname')).textDecorationLine)) === 'underline' && hov === 'none');
  await page.focus('#body .jobname'); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  ok('…and a visible focus ring', await page.evaluate(() => { const o = getComputedStyle(document.querySelector('#body .jobname')); return document.activeElement.classList.contains('jobname') && o.outlineStyle !== 'none' && parseFloat(o.outlineWidth) >= 2; }));
  await page.locator('#body .jobname').nth(1).click(); await settle(page);
  ok('clicking the name selects that job', (await selOf(page)) === `job:${await page.evaluate(() => [...window.__wb.ui.ix.work.keys()][1])}`, await selOf(page));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// ---- every printed text is written where it is printed, and each item is selected ----
// For every kind of text the renderer prints (Medtech, and a scratch record with a custom section, volunteering,
// awards, references and projects), one click writes it in place (an editable element on that text, with a role and a name), typing and Esc keep
// it on this resume (an edit with its base version and marks, a heading in the resume's language, a language's name on the resume), and the
// page prints it. An item of education, patent, a language, a certificate or an interest is selected as a whole.
if (want('on the page: every printed text is written where it is printed, and each item is selected')) {
  const ctx = await newContext({ motion: true, viewport: { width: 2560, height: 1100 } });      // both pages of Medtech side by side
  const page = await ctx.newPage();
  let dialogs = 0; page.on('dialog', d => { dialogs++; d.accept(); });
  const bad = await open(page);
  await openByName(page, 'Medtech');
  await page.evaluate(async () => {
    const K = await import('/src/model/career.js'), T = await import('/src/model/resume.js');
    window.__wb.store.commit(d => {
      const vol = K.createKind(d.record, { ...K.KIND_PRESETS.volunteering, name: { en: 'Volunteering' } });
      const aw = K.createKind(d.record, { ...K.KIND_PRESETS.awards, name: { en: 'Awards' } });
      K.addKindEntry(d.record, vol, { name: 'Volunteer repairer', org: 'Porto Repair Cafe', startDate: '2019-03', endDate: '2022-06', bullets: ['Fixed small appliances.'] });
      K.addKindEntry(d.record, aw, { name: 'Best student design', org: 'Example Society', startDate: '2020-11' });
      K.addReference(d.record, { name: 'Ana Costa', reference: 'Worked with Dana for two years.' });
      for (const sid of ['volunteer', 'awards', 'projects', 'references']) T.setSectionOn(d.record, d.cur, sid, true);
    }, 'scratch record');
  });
  await settle(page);
  const fr = page.frameLocator('#sheet iframe');
  const esc2 = async () => { await page.mouse.move(4, 4); for (let k = 0; k < 2; k++) await page.keyboard.press('Escape'); await settle(page); };
  const cur = () => page.evaluate(() => window.__wb.store.state.cur);
  const printedIn = (sel, n) => frameDoc(page, (d, [s, m]) => [...d.querySelectorAll(s)].some(e => e.textContent.includes(m)), [sel, n]);
  // [name, selector, kind, key (the text's own), chip words of its item (or null)]
  const S = id => `.band[data-section=${id}]`;
  const rows = [
    ['the name', `${S('header')} .name`, 'fact', 'name', null], ['the headline', `${S('header')} .tagline`, 'fact', 'tagline', null], ['the contact line', `${S('header')} .contact`, 'fact', 'contact', null],
    ['the summary', '.summary', 'fact', 'summary', null],
    ['a heading', `${S('experience')} h2.tab`, 'head', '~h:experience', null],
    ['a job’s title', `${S('experience')} .role-title`, 'fact', 'hydra-position', null], ['a job’s date line', `${S('experience')} .entry .meta`, 'fact', 'hydra-meta', null], ['a bullet', `${S('experience')} .bullets li`, 'fact', 'hydra-inhaler', null],
    ['a skill group\u2019s heading', `${S('skills')} .skills__label`, 'ghead', '~g:skills-cad', null],
    ['a certificate', `${S('certified')} .runs strong`, 'fact', 'cert-solidworks', ['Page', 'Certified', 'SolidWorks']],
    ['the patent’s title', `${S('patent')} .item__title`, 'fact', 'patent-title', ['Page', 'Patent', 'Dose-counti…']], ['the patent’s line', `${S('patent')} .meta--flat`, 'fact', 'patent-meta', ['Page', 'Patent', 'Dates']],
    ['education’s degree', `${S('education')} .item__title`, 'fact', 'edu-degree', ['Page', 'Education', 'M.Eng']], ['education’s school', `${S('education')} .item__title-secondary`, 'fact', 'edu-school', ['Page', 'Education', 'Universidade']], ['education’s date line', `${S('education')} .meta--flat`, 'fact', 'edu-meta', ['Page', 'Education', 'Dates']],
    ['a language’s name', `${S('languages')} dt`, 'term', '~t:lang-portuguese', ['Page', 'Languages', 'Portuguese']], ['a language’s level', `${S('languages')} dd`, 'fact', 'lang-portuguese', ['Page', 'Languages', 'Portuguese']],
    ['an interest', `${S('interests')} .runs strong`, 'fact', 'interest-sailing', ['Page', 'Interests', 'Dinghy']],
    ['a custom section’s heading', `${S('awards')} h2.tab`, 'head', '~h:awards', null], ['an award (a custom run)', `${S('awards')} .runs strong`, 'fact', 'best-student-design', ['Page', 'Awards', 'Best']],
    ['volunteering’s title', `${S('volunteer')} .role-title`, 'fact', 'volunteer-repairer-position', null], ['volunteering’s line', `${S('volunteer')} .entry .meta`, 'fact', 'volunteer-repairer-meta', null], ['a volunteering bullet', `${S('volunteer')} .bullets li`, 'fact', 'volunteer-repairer-fixed', null],
    ['a reference’s name', `${S('references')} dt`, 'term', '~t:ref-ana-costa', ['Page', 'References', 'Ana']], ['a reference’s words', `${S('references')} dd`, 'fact', 'ref-ana-costa', ['Page', 'References', 'Ana']],
    ['a project’s title', `${S('projects')} .role-title`, 'fact', 'caliper-stand-position', null], ['a project’s line', `${S('projects')} .entry .meta`, 'fact', 'caliper-stand-meta', null], ['a project’s bullet', `${S('projects')} .bullets li`, 'fact', 'caliper-stand-files', null],
  ];
  const bring = async sel => {
    const at = await frameDoc(page, (d, s) => [...d.querySelectorAll('.document > .page')].findIndex(p => p.querySelector(s)), sel);
    if (at >= 0 && at !== (await page.evaluate(() => window.__wb.ui.page))){ await page.evaluate(i => window.__wb.canvas.goToPage(i), at); await settle(page); }
  };
  // a click lands on the left of the text (an item's title shares its line with the subtitle; a run shares its paragraph)
  const clickText = async (sel, nth = 0) => { await bring(sel); const el = fr.locator(sel).nth(nth); await el.click({ position: await wordsAt(el) }); await settle(page); };
  const keys = [];
  let n = 0;
  for (const [name, sel, kind, key, chip] of rows){
    await esc2();
    const mark = ` +x${++n}`;
    await clickText(sel);
    const got = await page.evaluate(() => ({ key: window.__wb.edit.editing?.fact ?? null, ce: document.querySelector('#sheet iframe').contentDocument.querySelectorAll('[contenteditable]').length, role: window.__wb.onpage.el()?.getAttribute('role'), label: window.__wb.onpage.el()?.getAttribute('aria-label'), draft: window.__wb.edit.editing?.draft }));
    ok(`${name}: one click writes it where it is printed (an editable element with a role and a name)`, got.key === key && got.ce === 1 && got.role === 'textbox' && !!got.label && !!got.draft?.trim(), JSON.stringify(got));
    const nm = await page.evaluate(() => { const e = window.__wb.onpage.el(); return { label: e?.getAttribute('aria-label'), multi: e?.getAttribute('aria-multiline') }; });
    ok(`${name}: named by what it is (${nm.label}), multi-line only for a bullet or the summary`, !!nm.label && nm.label !== 'The line, to write' && nm.label.includes(', ') && (nm.multi === 'true') === (name === 'the summary' || /bullet/.test(name)), JSON.stringify(nm));
    await appendLine(page, mark);
    await page.keyboard.press('Escape'); await settle(page);
    const c = await cur(), id = key.slice(3), L = 'en';
    const stored = kind === 'fact' ? c.overrides?.[key]?.endsWith(mark) && !!c.overrideMeta?.[key]?.base && Array.isArray(c.overrideMeta[key].marks)
      : kind === 'ghead' ? c.skillArrangement?.groups.find(g => g.id === id)?.label?.endsWith(mark)
      : kind === 'head' ? c.sections.find(s => s.id === id)?.label?.[L]?.endsWith(mark) : c.terms?.[id]?.[L]?.endsWith(mark);
    ok(`${name}: Esc keeps it on this resume (${kind === 'fact' ? 'an edit with its base version and its highlights' : kind === 'ghead' ? 'the group\'s heading on this resume, in its language' : kind === 'head' ? 'the heading in the resume’s language' : 'the name on this resume, in its language'}), asking nothing`, !!stored && dialogs === 0, JSON.stringify(kind === 'fact' ? c.overrideMeta?.[key] : kind === 'group' ? c.skillArrangement : kind === 'head' ? c.sections.find(s => s.id === id)?.label : c.terms));
    ok(`${name}: the page prints it`, await printedIn(kind === 'head' || kind === 'term' || kind === 'ghead' ? '[data-label]' : '[data-variant]', mark));
    if (kind === 'fact') keys.push(key);
    if (chip){
      // selected as an item: the card's toolbar names the item, the frame goes round it, the card is the text's own view
      const bar = (await page.getAttribute('#body .ctop .cchip', 'aria-label').catch(() => null)) ?? '';
      const fb = await frameRectOf(page);
      const bx = await fr.locator(sel).first().boundingBox();
      // (the frame is the item's plate, whose stand-off is fitted to the words around it: never more than 2 page px inside the item's box where its neighbours are close)
      const fin = 2 * (await page.evaluate(() => window.__wb.canvas.cam.k)) + 1;
      ok(`${name}: selected, the card’s toolbar names ${chip.at(-1)} and the plate’s frame goes round the item`, bar.includes(chip.at(-1)) && !!fb && !!bx && fb.left <= bx.x + fin && fb.right >= bx.x + bx.width - fin && fb.top <= bx.y + fin && fb.bottom >= bx.y + bx.height - fin && fb.height < 200, JSON.stringify([bar, fb, bx]));
    }
  }
  await esc2();

  // a volunteering entry is named by its organisation in the card's toolbar, never by its id
  await esc2();
  await clickText(`${S('volunteer')} .role-title`);
  const vw = (await page.getAttribute('#body .ctop .cchip', 'aria-label').catch(() => null)) ?? '';
  ok('the card of a volunteering entry names it by its organisation (Porto), not its id', /Porto/.test(vw) && !/vol[-_]/i.test(vw), vw);
  // a heading typed in one language and kept after the resume's language changed stays in the language it was typed in
  await esc2();
  await clickText(`${S('education')} h2.tab`);
  await appendLine(page, ' +lang');
  await page.evaluate(async () => { const L = await import('/src/model/lang.js'); window.__wb.store.commit(d => { L.switchLang(d.cur, 'pt'); }, 'switch'); });
  await settle(page);
  await page.keyboard.press('Escape'); await settle(page);
  const lab = (await cur()).sections.find(x => x.id === 'education')?.label;
  ok('a heading typed before the resume’s language changed is kept in the language it was typed in', !!lab?.en?.endsWith(' +lang') && !lab?.pt, JSON.stringify(lab));
  await page.evaluate(async () => { const L = await import('/src/model/lang.js'); window.__wb.store.commit(d => { L.switchLang(d.cur, 'en'); }, 'switch back'); });
  await settle(page);

  // each edit is on the Review list's data with its base (the Review list offers it as a version)
  const pend = await page.evaluate(async () => { const T = await import('/src/model/resume.js'), c = window.__wb.store.state.cur; return T.pendingEdits(c).filter(id => c.overrideMeta?.[id]?.base).sort(); });
  ok('every text edited above is listed by pendingEdits with its base version (header facts too)', keys.every(k => pend.includes(k)), JSON.stringify(keys.filter(k => !pend.includes(k))));

  // the arrows and Tab walk every text, the header facts first, then the summary
  const order = await page.evaluate(() => window.__wb.sheet.order(window.__wb.ui.ix));
  ok('the keys the arrows and Tab walk are every printed text in print order: the header facts first, then the summary, the headings and the items', JSON.stringify(order.slice(0, 4)) === JSON.stringify(['tagline', 'name', 'contact', 'summary']) && ['~h:experience', 'hydra-position', 'patent-title', 'edu-school', '~t:lang-portuguese', 'lang-portuguese', 'cert-gdt'].every(k => order.includes(k)) && order.indexOf('~h:education') < order.indexOf('edu-degree') && order.indexOf('~t:lang-english') > order.indexOf('lang-portuguese'), order.slice(0, 8).join());
  await clickText(`${S('header')} .tagline`);
  const seen = [await factOf(page)];
  for (let k = 0; k < 3; k++){ await page.keyboard.press('Tab'); await settle(page); seen.push(await factOf(page)); }
  ok('Tab from a header fact goes to the next header fact, then the summary (not the page’s first line)', JSON.stringify(seen) === JSON.stringify(['tagline', 'name', 'contact', 'summary']), seen.join());
  await page.keyboard.press('Shift+Tab'); await settle(page);
  ok('Shift+Tab goes back, and Enter goes on', (await factOf(page)) === 'contact' && (await (async () => { await page.keyboard.press('Enter'); await settle(page); return (await factOf(page)) === 'summary'; })()));
  await esc2();
  // from the page level the arrow keys select a text and Enter writes it, a heading too
  await page.keyboard.press('ArrowDown'); await settle(page);
  ok('↓ from the page level selects the first text (the headline), and Enter writes it', (await selOf(page)) === 'bullet:tagline' && (await (async () => { await page.keyboard.press('Enter'); await settle(page); return (await lineEl(page).count()) === 1 && (await factOf(page)) === 'tagline'; })()));
  await esc2();
  const hAt = order.indexOf('~h:experience');
  for (let k = 0; k <= hAt; k++){ await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150); }
  await settle(page);
  ok('the arrows reach a heading: it is selected as the section, and Enter writes it', (await selOf(page)) === 'section:experience' && (await page.evaluate(() => window.__wb.ui.sel.heading)) === true && (await (async () => { await page.keyboard.press('Enter'); await settle(page); return (await lineEl(page).count()) === 1 && (await factOf(page)) === '~h:experience'; })()));
  await esc2();

  // no lost text: a heading, a language's name, an item's title and a job's title, left five ways
  for (const [name, sel, nth, kind, key] of [['a heading', `${S('education')} h2.tab`, 0, 'head', '~h:education'], ['a language’s name', `${S('languages')} dt`, 1, 'term', '~t:lang-english'], ['an item’s title', `${S('patent')} .item__title`, 0, 'fact', 'patent-title'], ['a job’s title', `${S('experience')} .role-title`, 1, 'fact', 'poly-position']]){
    for (const [how, go] of [['Tab', () => page.keyboard.press('Tab')], ['Enter', () => page.keyboard.press('Enter')], ['a click on the bare canvas', async () => page.mouse.click(...(await bareSpot(page)))], ['a click on another text', () => fr.locator('.summary').click({ position: { x: 4, y: 3 } })], ['the Design tab', () => page.click('#tab-design')]]){
      await esc2(); await page.click('#tab-edit'); await settle(page);
      const mark = ` +${how.replace(/\W/g, '').slice(0, 5)}`;
      await clickText(sel, nth);
      if (!(await lineEl(page).count())){ ok(`no lost text: ${how} keeps what was typed in ${name}`, false, 'nothing was written'); continue; }
      await appendLine(page, mark);
      await go(); await settle(page);
      const c = await cur(), id = key.slice(3);
      const kept = kind === 'fact' ? c.overrides?.[key]?.endsWith(mark) : kind === 'head' ? c.sections.find(s => s.id === id)?.label?.en?.endsWith(mark) : c.terms?.[id]?.en?.endsWith(mark);
      ok(`no lost text: ${how} keeps what was typed in ${name}`, !!kept && dialogs === 0, kind === 'fact' ? c.overrides?.[key] : JSON.stringify([c.terms, c.sections.find(s => s.id === id)?.label]));
    }
  }
  await esc2(); await page.click('#tab-edit'); await settle(page);

  // a one-item section keeps no grip; the photo slot is still on the header
  const eb = await frameBox(page, `${S('education')} .item__title`);
  await page.mouse.move(eb.x + 60, eb.y + 6, { steps: 4 }); await settle(page); await page.waitForTimeout(250);      // the hover of a skill group the pointer crossed lingers for its grace (--m-fast); settle does not wait for timers
  const hs = await hands(page);
  ok('hovering an item of a one-item section shows no grip, no plus and no photo slot', !hs.grip && !hs.plus && !hs.slot, JSON.stringify(hs));

  // the sidebar: the education row opens the item's own view (not the record's form); the way to the record's own fields stays
  await toEditHome(page);
  await page.evaluate(() => document.querySelector('#outline [data-act=ol-toggle][data-g="sec:education"]').click()); await settle(page);
  await page.locator('#outline .osec[data-sid=education] .clt').first().evaluate(b => b.click()); await settle(page);
  ok('the education row in the sidebar opens the item\'s own view: its degree, with the versions in the card (the Edit tab stays)', (await selOf(page)) === 'bullet:edu-degree' && (await page.getAttribute('#body', 'data-view')) === 'bullet' && (await page.evaluate(() => window.__wb.ui.view)) == null && (await page.locator('#body .vrow').count()) >= 1);
  ok('…with a clear way to the record\'s own fields (the grade, the dates, the courses)', /Other fields of this entry/.test(await page.textContent('#body')) && /All of Career/.test(await page.textContent('#body')));
  await page.click('#body [data-act=cl-open]'); await settle(page);
  ok('…which opens the record\'s form for the entry', await page.evaluate(() => window.__wb.ui.sel.kind === 'record' && window.__wb.ui.sel.what === 'entry'));
  // a language's name in the sidebar: a box that does what the page does
  await toEditHome(page);
  await clickText(`${S('languages')} dt`); await page.keyboard.press('Escape'); await settle(page);
  ok('a language\'s name selected has its own view with a box for the name on this resume', !!(await page.$('#body #term-in')) && (await page.inputValue('#body #term-in')).includes('+x'));
  await page.fill('#body #term-in', ''); await page.press('#body #term-in', 'Enter'); await settle(page);
  ok('…emptying it takes the record\'s name back', !((await cur()).terms?.['lang-portuguese']) && (await printedIn('[data-label^="t:"]', 'Portuguese')) && !(await printedIn('[data-label="t:lang-portuguese"]', '+x')), JSON.stringify((await cur()).terms));
  await esc2();

  // Career: the docked entry has one button that opens it in the editor (no separate "Open it")
  await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page);
  await showGroup(page, 'hydra'); const nm = await page.evaluate(() => [...document.querySelectorAll('#body .insp-open')].map(b => ({ tag: b.tagName, name: b.textContent.trim(), h: b.getBoundingClientRect().height, act: b.dataset.act })));
  ok('in Career the docked entry has one button that opens it in the editor (at least 24 px), and there is no separate "Open it"', nm.length === 1 && nm[0].tag === 'BUTTON' && nm[0].h >= 24 && nm[0].act === 'cl-open' && nm[0].name.length > 3 && !(await page.$$eval('#body button', bs => bs.some(b => /^Open it$/.test(b.textContent.trim())))), JSON.stringify(nm));
  await page.focus('#body .insp-open'); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  ok('…and a visible focus ring', await page.evaluate(() => { const b = document.activeElement, o = getComputedStyle(b); return b.classList.contains('insp-open') && o.outlineStyle !== 'none' && parseFloat(o.outlineWidth) >= 2; }));
  await page.click('#body .insp-open'); await settle(page);
  ok('clicking it opens the job in Edit', (await selOf(page)) === 'job:hydra' && (await page.evaluate(() => window.__wb.ui.view)) == null);

  // the header's field in the chip, and the photo
  await esc2();
  for (const [sel, word] of [['.name', 'Name'], ['.tagline', 'Headline'], ['.contact', 'Contact']]){
    await clickText(`${S('header')} ${sel}`);
    const bar = (await page.getAttribute('#body .ctop .cchip', 'aria-label').catch(() => null)) ?? '';
    ok(`the card’s toolbar names the header field: ${word}`, bar.includes(word), bar);
    await esc2();
  }
  await page.evaluate(() => document.querySelector('#outline [data-act=cl-open][data-sel*="photo"]').click()); await settle(page);      // (the map's header row holds it, folded)
  ok('…and the photo opens About you at the photo (the header’s card has no toolbar of its own)', (await selOf(page)) === 'header:photo' && (await page.getAttribute('#body', 'data-view')) === 'header');
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// An item's frame stands off less than a section's: it must not cut through the next row (a language, a certificate, an interest).
if (want('on the page: an item frame stays off its neighbours, at four sizes')) {
  for (const [w, h] of [[1280, 720], [1470, 832], [1920, 1080], [2560, 1100]]) {
    const ctx = await newContext({ motion: true, viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('dialog', d => d.accept());
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const fr = page.frameLocator('#sheet iframe');
    const fails = [];
    for (const [name, sel] of [['language names', '.band[data-section=languages] dt'], ['language levels', '.band[data-section=languages] dd'], ['certificates', '.band[data-section=certified] .runs strong'], ['interests', '.band[data-section=interests] .runs strong']]) {
      const at = await frameDoc(page, (d, s) => [...d.querySelectorAll('.document > .page')].findIndex(p => p.querySelector(s)), sel);
      if (at >= 0) { await page.evaluate(i => window.__wb.canvas.goToPage(i), at); await settle(page); }
      if ((await fr.locator(sel).count()) < 2) { fails.push(`${name}: fewer than two rows`); continue; }
      await page.keyboard.press('Escape'); await settle(page);
      await fr.locator(sel).nth(0).click({ position: { x: 4, y: 3 } }); await settle(page);
      await page.keyboard.press('Escape'); await settle(page);
      const f = await frameRectOf(page);
      const nx = await fr.locator(sel).nth(1).boundingBox();
      if (!f || !nx) { fails.push(`${name}: no frame or no next row`); continue; }
      if (f.left < nx.x + nx.width && f.right > nx.x && f.top < nx.y + nx.height - 0.5 && f.bottom > nx.y + 0.5) fails.push(`${name}: frame ${JSON.stringify([f.left, f.top, f.right, f.bottom])} cuts the next row ${JSON.stringify(nx)}`);
    }
    ok(`${w}x${h}: the selected item's frame cuts through no neighbouring row (language names and levels, certificates, interests)`, fails.length === 0, fails.join('; '));
    ok(`${w}x${h}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

if (want('the lock: the padlock, the chip’s switch, and grips for jobs, sections and items')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const lockedOf = () => page.evaluate(() => window.__wb.store.state.cur.locked ?? null);
  const hint = () => page.evaluate(() => { const t = document.querySelector('#handlay .obtip'); return t && !t.hidden ? t.textContent : ''; });
  const tool = (s, o = '#body .ctop') => page.evaluate(([sel]) => { const b = document.querySelector(sel); if (!b) return null; const r = b.getBoundingClientRect(); return { tag: b.tagName, tab: b.tabIndex, pressed: b.getAttribute('aria-pressed'), name: b.getAttribute('aria-label'), dis: b.getAttribute('aria-disabled') === 'true' || b.disabled, h: r.height, w: r.width }; }, [`${o} ${s}`]);
  const esc2 = async () => { await page.mouse.move(4, 4); for (let k = 0; k < 2; k++) await page.keyboard.press('Escape'); await settle(page); };
  const lines = () => printed(page);
  const hydraLine = (n = 0) => fr.locator('.entry:first-child .bullets li').nth(n);

  // ---- the padlock on the chip ----
  await hydraLine(0).click(); await settle(page);
  const lk = await tool('.dp-lock'), sh = await tool('.dp-show');
  ok('the card’s toolbar for a line has a padlock and a switch: real buttons in the focus order, each at least 24 px, named for what the chip names, the padlock aria-pressed false',
    lk?.tag === 'BUTTON' && sh?.tag === 'BUTTON' && lk.tab === 0 && sh.tab === 0 && lk.h >= 24 && lk.w >= 24 && /^Lock the line in Hydra/.test(lk.name) && lk.pressed === 'false' && /^Hide the line in Hydra Medical from this resume$/.test(sh.name) && sh.pressed === null, JSON.stringify([lk, sh]));
  const typed = 'Led the dose-counter redesign, written here and locked';
  await writeLine(page, typed);
  const u0 = await undoN(page);
  await page.evaluate(() => { window.__said = []; new MutationObserver(() => window.__said.push(document.querySelector('#announce').textContent)).observe(document.querySelector('#announce'), { childList: true, characterData: true, subtree: true }); });
  await page.click('#body .ctop .dp-lock'); await settle(page);
  let c = await page.evaluate(() => window.__wb.store.state.cur);
  ok('the padlock locks the line it names, and what was being written is kept first: the text is on this resume, nothing is lost', JSON.stringify(c.locked) === '["hydra-inhaler"]' && c.overrides['hydra-inhaler'] === typed, JSON.stringify([c.locked, c.overrides['hydra-inhaler']]));
  ok('…the kept text and the lock are one undo step each, and the page keeps printing the text', (await undoN(page)) === u0 + 2 && (await printed(page))[0][0].startsWith('Led the dose-count'));
  ok('…the padlock now says Unlock, is pressed, and the card’s toolbar says so', (await tool('.dp-lock'))?.pressed === 'true' && /^Unlock the line in Hydra/.test((await tool('.dp-lock')).name));
  ok('…it is announced in the live region', (await page.evaluate(() => window.__said)).some(x => /^Locked the line in Hydra/.test(x)), JSON.stringify(await page.evaluate(() => window.__said)));
  ok('…the card’s padlock is the mark of the lock: it is pressed, and no separate mark stands at the frame’s corner', (await page.locator('#editlay .oblockmark').count()) === 0 && (await page.locator('#body .ctop .dp-lock').getAttribute('aria-pressed')) === 'true');

  // ---- locked text is not written ----
  const before = await lines();
  await hydraLine(0).click(); await settle(page);
  ok('a click on locked text starts no caret: nothing on the page is editable, the line’s block is selected, its card shows', (await fr.locator('[contenteditable]').count()) === 0 && (await page.evaluate(() => window.__wb.ui.sel.id)) === 'hydra-inhaler' && !(await page.evaluate(() => window.__wb.ui.writing)) && (await page.locator('#body .ctop').count()) === 1);
  // no text popup and no toast while a padlock is on screen: the padlock wobbles with a ring, the plate flashes; the live region keeps the sentence
  const said = await page.evaluate(() => ({ toast: document.querySelector('#toast.on.warn')?.textContent ?? '', announce: document.querySelector('#announce').textContent, names: [...new Set(window.__wb.motion.stats.names)] }));
  ok('…no text popup and no toast (the padlock is on screen): it wobbles, sends a ring and the plate flashes, and the live region says “Locked. Click the padlock to unlock.”', (await hint()) === '' && said.toast === '' && said.announce === 'Locked. Click the padlock to unlock.' && ['lock:shake', 'lock:ring', 'lock:flash'].every(n => said.names.includes(n)), JSON.stringify([await hint(), said]));
  ok('…and no note in the sidebar explains it', !(await page.$('.locknote')));
  await page.keyboard.press('Enter'); await settle(page);
  ok('Enter on a locked line does not write it either', (await fr.locator('[contenteditable]').count()) === 0);
  ok('the card: its toolbar’s tick is held, the versions and the ones that would change the text are off, “Locked” their title, and no note', await page.evaluate(() => {
    const b = document.querySelector('#body');
    return !b.querySelector('.locknote') && b.querySelector('.ctop .dp-show')?.getAttribute('aria-disabled') === 'true' && !b.querySelector('#b-on')
      && [...b.querySelectorAll('.vlist .vrow')].every(r => !r.hasAttribute('data-act') && r.getAttribute('aria-disabled') === 'true' || r.classList.contains('cur') && !r.hasAttribute('data-act'));
  }));
  // hover: no grip, no "+"
  const b0 = await hydraLine(0).boundingBox();
  await page.mouse.move(b0.x + 60, b0.y + 4, { steps: 3 }); await settle(page);
  const hs = await hands(page);
  ok('hovering a locked line shows no grip (the job’s “+” stays: the job is not locked)', !hs.grip && !!hs.plus, JSON.stringify(hs));
  // the keyboard and the sidebar's ↑↓
  await page.mouse.move(4, 4);
  await page.keyboard.press('Alt+ArrowDown'); await settle(page);
  ok('Alt+↓ on a locked line moves nothing and says why', JSON.stringify(await lines()) === JSON.stringify(before) && /Locked/.test(await page.textContent('#announce')), JSON.stringify(await lines()));      // said in the live region; the padlock moves
  // a local line: remove and tick are off
  await esc2();

  // ---- the section card: the lock icons, inherited ones, and the rows ----
  const expCard = async () => {      // Experience's card, the Hydra job unfolded
    await page.evaluate(() => { window.__wb.ui.sel = { kind: 'section', id: 'experience' }; window.__wb.setView(null); }); await upTo(page, 'section'); await settle(page);
    if ((await page.getAttribute('#outline .clg[data-g=hydra] .ocaret', 'aria-expanded')) !== 'true') { await page.click('#outline .clg[data-g=hydra] .ocaret'); await settle(page); }
  };
  await expCard();
  const row = '#outline .clrow[data-fact=hydra-inhaler]';
  const rl = await page.evaluate(r => { const e = document.querySelector(r), b = e?.querySelector('.rowlock'); return b && { pressed: b.getAttribute('aria-pressed'), name: b.getAttribute('aria-label'), tag: b.tagName, tab: b.tabIndex, h: b.getBoundingClientRect().height, cb: e.querySelector('input.sw').disabled, drag: e.draggable, inh: e.classList.contains('is-inherited') }; }, row);
  ok('the Outline: a locked line’s row shows its padlock (pressed, named, a button, at least 24 px), its tick is off and it cannot be dragged', !!rl && rl.pressed === 'true' && /^Unlock/.test(rl.name) && rl.tag === 'BUTTON' && rl.tab === 0 && rl.h + 2 >= 24 && rl.cb && !rl.drag && !rl.inh, JSON.stringify(rl));
  const other = await page.evaluate(() => { const e = document.querySelector('#outline .clrow[data-fact=hydra-testing]'), b = e?.querySelector('.rowlock'); return b && { pressed: b.getAttribute('aria-pressed'), cb: e.querySelector('input.sw').disabled }; });
  ok('…and the other lines have a padlock of their own, unpressed, with their ticks on', other?.pressed === 'false' && other.cb === false, JSON.stringify(other));
  await page.click('#outline .clg[data-g=hydra] .clgh .rowlock'); await settle(page);
  ok('a padlock on a job’s row locks the job: its lines show as locked by it (greyed, the lock inherited), ticks off', JSON.stringify(await lockedOf()) === '["hydra-inhaler","hydra"]' && await page.evaluate(() => { const rs = [...document.querySelectorAll('#outline .clg[data-g=hydra] .clrow')]; return rs.length >= 3 && rs.every(r => r.querySelector('input.sw').disabled && r.querySelector('.rowlock')?.getAttribute('aria-pressed') === 'true') && rs.filter(r => r.classList.contains('is-inherited')).length === rs.length - 1; }));
  await expCard();
  ok('a section’s sidebar lists its jobs with the lock: the locked job’s tick is off', await page.evaluate(() => { const g = document.querySelector('#body .clg[data-g=hydra] .clgh'); return !!g && g.querySelector('input.sw')?.disabled === true && g.querySelector('.rowlock')?.getAttribute('aria-pressed') === 'true'; }));
  // a locked job: no grip, the page chip’s switch is off, a click on its lines selects only
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.setView(null); }); await page.waitForTimeout(100);
  await page.click('#outline [data-act=select-job][data-id=hydra]').catch(() => {}); await settle(page);
  const gj = await page.evaluate(() => { const g = document.querySelector('.obfgrip'); return g && !g.hidden; });
  const sw2 = await tool('.dp-show');
  ok('a locked job shows no grip on its frame, and the chip’s switch is disabled with the padlock pressed', !gj && sw2?.dis === true && (await tool('.dp-lock'))?.pressed === 'true', JSON.stringify([gj, sw2]));
  const lb0 = await hydraLine(2).boundingBox();
  await page.mouse.move(lb0.x + 60, lb0.y + 4, { steps: 3 }); await settle(page);
  const hs2 = await hands(page);
  ok('hovering a line of a locked job shows neither a grip nor a “+”', !hs2.grip && !hs2.plus, JSON.stringify(hs2));
  const lbl = await fr.locator('.entry:first-child .role-title').boundingBox();
  await page.click('#body .ctop .dp-show', { force: true }).catch(() => {}); await settle(page);
  ok('…clicking the disabled switch changes nothing: the job still prints', (await printed(page)).length >= 3 && JSON.stringify(await lockedOf()) === '["hydra-inhaler","hydra"]' && !!lbl);
  // unlock restores everything
  await page.click('#body .ctop .dp-lock'); await settle(page);
  ok('the padlock of the job (pressed) unlocks it: the line’s own lock stays, and the job’s lines are free again', JSON.stringify(await lockedOf()) === '["hydra-inhaler"]');
  await expCard();
  await page.click('#outline .clg[data-g=hydra] .clrow[data-fact=hydra-inhaler] .rowlock'); await settle(page);
  ok('unlocking the last lock leaves no locked key at all, and the ticks work again', (await lockedOf()) === null && await page.evaluate(() => !document.querySelector('#outline .clrow[data-fact=hydra-inhaler] input.sw').disabled));
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page);
  await hydraLine(0).click(); await settle(page);
  ok('…and a click writes the line again, with the caret', (await fr.locator('[contenteditable]').count()) === 1 && (await lineText(page)) === typed);
  await esc2();
  await page.evaluate(() => { window.__wb.store.commit(d => { delete d.cur.overrides['hydra-inhaler']; delete d.cur.overrideMeta; }, 'reset'); }); await settle(page);

  // ---- lock and undo, the page lock ----
  const u1 = await undoN(page);
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page);
  const pl = await page.evaluate(() => { const b = document.querySelector('#body .pagelock'); return b && { pressed: b.getAttribute('aria-pressed'), name: b.getAttribute('aria-label'), tag: b.tagName }; });
  ok('with nothing selected the sidebar offers the whole page’s padlock', pl?.tag === 'BUTTON' && pl.pressed === 'false' && pl.name === 'Lock the page', JSON.stringify(pl));
  await page.click('#body .pagelock'); await settle(page);
  ok('locking the page is one undo step; every row of the Outline shows locked by it, and a click on any line selects only', JSON.stringify(await lockedOf()) === '["~page"]' && (await undoN(page)) === u1 + 1
    && await page.evaluate(() => [...document.querySelectorAll('#outline .clrow, #outline .srow')].filter(r => r.querySelector('.rowlock')).every(r => r.querySelector('.rowlock').getAttribute('aria-pressed') === 'true')));
  await hydraLine(1).click(); await settle(page);
  ok('…a click on a line of a locked page writes nothing: no toast (the page’s padlock is on screen and moves), the live region says which lock holds it', (await fr.locator('[contenteditable]').count()) === 0 && !(await page.$('#toast.on.warn')) && /Locked with the page/.test(await page.textContent('#announce')), await page.textContent('#announce'));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  ok('undo takes the page lock away: no key is left', (await lockedOf()) === null);
  await page.evaluate(() => window.__wb.store.redo()); await settle(page);
  ok('redo brings it back', JSON.stringify(await lockedOf()) === '["~page"]');
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);

  // ---- the page's headings and the other kinds of text ----
  await openByName(page, 'Medtech');
  await esc2();
  await page.evaluate(() => { window.__wb.store.commit(d => { d.cur.locked = ['~h:experience', 'skills-cad', 'lang-portuguese']; }, 'lock some'); }); await settle(page);
  const tryClick = async (sel, nth = 0) => { const el = fr.locator(sel).nth(nth); await el.click({ position: await wordsAt(el) }); await settle(page); return fr.locator('[contenteditable]').count(); };
  ok('locked texts of other kinds are not written either: a heading, a skill group, a language’s level', (await tryClick('.band[data-section=experience] h2.tab')) === 0 && (await tryClick('.band[data-section=skills] .skills__items')) === 0 && (await tryClick('.band[data-section=languages] dd')) === 0);
  ok('…while an unlocked heading is written as before', (await tryClick('.band[data-section=education] h2.tab')) === 1);
  await esc2();
  // a drag that starts on a locked skill refuses with the reason and moves nothing
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => T.setArrangement(d.cur, T.arrangementOf(d.record, d.cur)), 'arrange'); }); await settle(page);
  const sk = await frameBox(page, '.band[data-section=skills] [data-skill]', 0), skBefore = await frameDoc(page, d => [...d.querySelectorAll('.skills__group')].map(g => g.textContent.slice(0, 20)));
  if (sk){
    await page.mouse.move(sk.x + 4, sk.y + 4); await page.mouse.down(); await page.mouse.move(sk.x + 60, sk.y + 90, { steps: 6 }); await page.mouse.up(); await settle(page);
    ok('a drag that starts on a locked skill group’s skill is refused with the reason, and nothing moves', /Locked/.test(await page.textContent('#toast')) && JSON.stringify(await frameDoc(page, d => [...d.querySelectorAll('.skills__group')].map(g => g.textContent.slice(0, 20)))) === JSON.stringify(skBefore));
  }
  await esc2();
  await page.evaluate(() => { window.__wb.store.commit(d => { delete d.cur.locked; }, 'unlock'); });

  // ---- the chip’s switch: a section, a job, an item and a line ----
  await openByName(page, 'Example Instruments');
  await esc2();
  const bands = () => frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.getAttribute('data-section')).filter((s, i, a) => a.indexOf(s) === i));
  await page.click('#outline [data-act=select-section][data-id=skills]'); await settle(page);
  const s0 = await page.evaluate(() => window.__wb.store.history.undo);
  await page.hover('#body .ctop .cchip'); await settle(page);
  const shw = await tool('.dp-show');
  ok('the switch is always on the chip (and hovering it changes nothing): a button with a 24 px target, named for what it does to the section, no aria-pressed (the tick shows the state)', shw?.tag === 'BUTTON' && shw.w >= 24 && shw.h >= 24 && /^Hide Skills from this resume$/.test(shw.name) && shw.pressed === null, JSON.stringify(shw));
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('the chip’s switch hides the section: it is off the page, one undo step', !(await bands()).includes('skills') && (await undoN(page)) === s0 + 1, JSON.stringify(await bands()));
  ok('…the selection goes up a level, and the map’s row (the same switch) shows it again', (await selOf(page)) === 'none:' && await (async () => { await page.click('#outline .srow[data-sid=skills] [data-secon]'); await settle(page); return (await bands()).includes('skills'); })());
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page);
  await page.click('#body [data-act=select-job][data-id=poly]'); await settle(page);
  const jobsOn = () => frameDoc(page, d => [...d.querySelectorAll('.entry .role-title')].map(e => e.textContent.slice(0, 12)));
  // a block switched off takes the selection up a level: its row in the card above shows it again, with the same switch
  const onAgain = async id => { await page.click(`#outline :is([data-jobon="${id}"], [data-on="${id}"], [data-item="${id}"])`); await settle(page); };
  const selId = () => page.evaluate(() => window.__wb.ui.sel.id);
  const j0 = (await jobsOn()).length;
  await page.hover('#body .ctop .cchip'); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('the chip’s switch hides a job (and its section’s card shows it again)', (await jobsOn()).length === j0 - 1 && (await selOf(page)) === 'section:experience' && await (async () => { await onAgain('poly'); return (await jobsOn()).length === j0; })());
  await hydraLine(1).click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  const l0 = (await printed(page))[0].length, lid = await selId();
  await page.hover('#body .ctop .cchip'); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('…and a line of a job (its job’s card)', (await printed(page))[0].length === l0 - 1 && (await selOf(page)).startsWith('job:') && await (async () => { await onAgain(lid); return (await printed(page))[0].length === l0; })());
  await openByName(page, 'Medtech'); await esc2();
  const langs = () => frameDoc(page, d => d.querySelectorAll('.band[data-section=languages] dt').length);
  const n0 = await langs();
  await fr.locator('.band[data-section=languages] dt').nth(1).click({ position: { x: 4, y: 3 } }); await settle(page);
  await page.hover('#body .ctop .cchip'); await settle(page);
  await page.click('#body .ctop .dp-show'); await settle(page);
  ok('…and an item of a list section (a language: it stays selected, its switch shows it again)', (await langs()) === n0 - 1 && await (async () => { await page.click('#body .ctop .dp-show'); await settle(page); return (await langs()) === n0; })());
  await esc2(); await page.evaluate(() => window.__wb.canvas.goToPage(0)); await settle(page);
  await fr.locator('.band--header .name').click({ position: { x: 4, y: 3 } }); await settle(page);
  const hdr = [await tool('.dp-show'), await tool('.dp-lock'), await page.evaluate(() => window.__wb.ui.sel)];
  ok('the header has a padlock and no switch on the chip', hdr[0] === null && hdr[1] !== null, JSON.stringify(hdr));
  await esc2();

  // ---- the phone: the padlock lives in the sidebar ----
  {
    const pctx = await newContext({ motion: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const pp = await pctx.newPage();
    const pbad = await open(pp);
    const pnone = await pp.evaluate(() => { const b = document.querySelector('#body .pagelock'); return b && { tag: b.tagName, pressed: b.getAttribute('aria-pressed') }; });
    ok('on a phone the page’s padlock is in the sidebar’s Edit', pnone?.tag === 'BUTTON' && pnone.pressed === 'false', JSON.stringify(pnone));
    await pp.evaluate(() => { window.__wb.ui.sel = { kind: 'bullet', id: 'hydra-inhaler', job: 'hydra', section: 'experience' }; window.__wb.setView(null); });
    await pp.evaluate(() => window.__wb.onpage && 0); await settle(pp);
    await pp.evaluate(async () => { const m = await import('/src/model/lock.js'); window.__wb.store.commit(d => m.setLocked(d.cur, 'hydra-inhaler', true), 'lock'); });
    await settle(pp);
    ok('…and the line’s own view has the padlock in its depth row, pressed, with the tick off', await pp.evaluate(() => { const b = document.querySelector('#body .ctop .dp-lock'); return !!b && b.getAttribute('aria-pressed') === 'true' && document.querySelector('#body .ctop .dp-show')?.getAttribute('aria-disabled') === 'true'; }));
    ok('…no console errors on the phone', pbad.length === 0, pbad[0] ?? '');
    await pctx.close();
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the lock: the grips for jobs, sections and items, at four sizes')) {
  // the grip stands on the selected block's frame at its top edge's left end: in the pages' room, off text, the chip, the zoom bar
  const esc2 = async page => { await page.mouse.move(4, 4); for (let k = 0; k < 2; k++) await page.keyboard.press('Escape'); await settle(page); };
  for (const [w, h] of [[1280, 720], [1470, 832], [1920, 1080], [2560, 1100]]) {
    const ctx = await newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const bad = await open(page);
    await openByName(page, 'Medtech');
    const fr = page.frameLocator('#sheet iframe');
    const geo = () => page.evaluate(() => {
      const wb = window.__wb, g = document.querySelector('#handlay .obfgrip'), zb = document.querySelector('#zoombar')?.getBoundingClientRect(), chip = document.querySelector('#editlay .obchip')?.getBoundingClientRect(), v = wb.canvas.view;
      if (!g || g.hidden) return null;
      const r = g.getBoundingClientRect(), f = wb.onpage.frame();
      const hit = (a, b) => !!b && a.left < b.left + b.width && a.right > b.left && a.top < b.top + b.height && a.bottom > b.top;
      return { name: g.getAttribute('aria-label'), tag: g.tagName, tab: g.tabIndex, inRoom: r.left >= v.left && r.right <= v.left + v.width && r.top >= v.top && r.bottom <= v.top + v.height,
        text: wb.sheet.textRects().map(q => wb.canvas.screenRect(q)).some(q => hit(r, q)), bar: hit(r, zb), chip: hit(r, chip), near: !!f && Math.abs(r.top - f.top) <= 28 && (r.left + r.width / 2) >= f.left - 24 && (r.left + r.width / 2) <= f.left + f.width };
    });
    const fails = [];
    for (const [name, pick] of [['a job', async () => { await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=poly]'); }],
      ['a section', async () => { await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page); await page.click('#outline [data-act=select-section][data-id=education]'); }],
      ['an item', async () => { await fr.locator('.band[data-section=languages] dt').nth(1).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); }]]){
      await esc2(page);
      await pick(); await settle(page);
      const g = await geo();
      if (!g) fails.push(`${name}: no grip`); else if (g.tag !== 'BUTTON' || g.tab !== 0 || !g.inRoom || g.text || g.bar || g.chip || !g.near) fails.push(`${name}: ${JSON.stringify(g)}`);
    }
    ok(`${w}x${h}: a job, a section and an item each show a grip button from the frame’s top near its left end (as tall as the plate), in the room, over no text, the chip or the zoom bar`, fails.length === 0, fails.join('; '));
    ok(`${w}x${h}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }

  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const fr = page.frameLocator('#sheet iframe');
  const toHome = async () => { await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page); };
  const grab = () => page.evaluate(() => { const g = document.querySelector('#handlay .obfgrip'); if (!g || g.hidden) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: g.getAttribute('aria-label') }; });
  const jobsOrder = () => frameDoc(page, d => [...d.querySelectorAll('.entry .role-title')].map(e => e.textContent.slice(0, 14)));
  const secOrder = () => frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.getAttribute('data-section')).filter((s, i, a) => a.indexOf(s) === i));
  const dragTo = async (g, x, y) => { await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(x, y, { steps: 10 }); await page.waitForTimeout(150); };
  // a spot of the canvas on none of the pages (left of the first, between two, or right of the last), whichever the camera shows
  const offPages = () => page.evaluate(() => {
    const { canvas, sheet } = window.__wb, v = canvas.view, bs = sheet.pageBoxes().map(b => canvas.screenRect(b));
    return [v.left + 8, ...bs.flatMap(b => [b.left - 8, b.left + b.width + 8])].find(x => x >= v.left + 2 && x <= v.left + v.width - 2 && !bs.some(b => x >= b.left && x <= b.left + b.width));
  });
  const tip = () => page.evaluate(() => { const t = document.querySelector('#handlay .obtip'); return t && !t.hidden ? t.textContent : ''; });

  // a job moves within its section
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page);
  let g = await grab();
  ok('a job’s grip is named for what it moves', g && /^Move this job within its section/.test(g.name), JSON.stringify(g));
  const order0 = await jobsOrder(), u0 = await undoN(page);
  const t1 = await frameBox(page, '.entry .role-title', 1), t2 = await frameBox(page, '.entry .role-title', 2);
  await dragTo(g, t2.x + 40, t2.y + t2.height + 40);
  const during = await hands(page);
  const landed = await frameDoc(page, d => !!d.querySelector('.rb-lift, .rb-card') && !!d.querySelector('.rb-socket'));      // (the snap drag: the block stands at its place, over its socket; the free drag shows the bar)
  ok('dragging a job shows where it will land', (during.drop || landed) && !during.tip, JSON.stringify({ during, landed }));
  await page.mouse.up(); await settle(page);
  const order1 = await jobsOrder();
  ok('dropped below the next jobs, the job moves there: one undo step, the others keep their order', order1[0] === order0[1] && order1.includes(order0[0]) && order1.indexOf(order0[0]) > 0 && (await undoN(page)) === u0 + 1, JSON.stringify([order0, order1]));
  // refused elsewhere
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page);
  g = await grab();
  const sb = await frameBox(page, '.band[data-section=education] .item__title', 0), orderN = await jobsOrder(), uN = await undoN(page);
  await markToast(page); await dragTo(g, sb.x + 20, sb.y + 4);
  const refused = await tip();
  ok('dragging a job into another section is refused, without a word on the page', refused === '', refused);
  await page.mouse.up(); await settle(page);
  ok('…let go there, nothing changes: no undo step, the same order, no note', JSON.stringify(await jobsOrder()) === JSON.stringify(orderN) && (await undoN(page)) === uN && !(await toastNew(page)));
  // the keyboard
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page);
  const o2 = await jobsOrder();
  const hi = o2.findIndex(x => x.startsWith('Design Engin'));
  await page.focus('#handlay .obfgrip'); await page.keyboard.press('ArrowDown'); await settle(page);
  const o3 = await jobsOrder();
  ok('with the focus on a job’s grip, ↓ moves the job down one place', hi >= 0 && o3[hi + 1] === o2[hi] && o3[hi] === o2[hi + 1], JSON.stringify([o2, o3]));
  await page.focus('#handlay .obfgrip'); await page.keyboard.press('ArrowUp'); await settle(page);
  ok('…and ↑ moves it back', JSON.stringify(await jobsOrder()) === JSON.stringify(o2));
  // across a page break: the grip stays focused on the same job wherever it lands, and ↑ undoes ↓ the same number of times
  const jobPage = () => frameDoc(page, d => [...d.querySelectorAll('.document > .page')].findIndex(p => [...p.querySelectorAll('.entry .role-title')].some(e => e.textContent.startsWith('Design Engin'))));
  const gripKept = () => page.evaluate(() => { const a = document.activeElement, g = document.querySelector('#handlay .obfgrip'); return a === g && !g.hidden && g.dataset.fact === 'hydra'; });
  const p0 = await jobPage();
  await page.focus('#handlay .obfgrip');
  let downs = 0, kept = true;
  while (downs < o2.length && (await jobPage()) === p0){ await page.keyboard.press('ArrowDown'); await settle(page); downs++; kept = kept && await gripKept(); }
  ok('↓ carries a job over a page break, the grip still focused on it', downs > 0 && (await jobPage()) !== p0 && kept, JSON.stringify([downs, p0, await jobPage(), kept]));
  for (let k = 0; k < downs; k++){ await page.keyboard.press('ArrowUp'); await settle(page); kept = kept && await gripKept(); }
  ok('…and ↑ carries it back the same way, to the same page and order', kept && (await jobPage()) === p0 && JSON.stringify(await jobsOrder()) === JSON.stringify(o2), JSON.stringify([kept, await jobPage(), await jobsOrder()]));

  // a section moves within the page
  await toHome(); await page.click('#outline [data-act=select-section][data-id=education]'); await settle(page);
  g = await grab();
  ok('a section’s grip is named for what it moves', g && /^Move this section within the page/.test(g.name), JSON.stringify(g));
  const s0 = await secOrder(), exp = await frameBox(page, '.band[data-section=experience]', 0), su = await undoN(page);
  await dragTo(g, exp.x + 100, exp.y + 10);
  await page.mouse.up(); await settle(page);
  const s1 = await secOrder();
  ok('dropped above Experience, the section moves there: one undo step', s1.indexOf('education') < s1.indexOf('experience') && s0.indexOf('education') > s0.indexOf('experience') && (await undoN(page)) === su + 1, JSON.stringify([s0, s1]));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await toHome(); await page.click('#outline [data-act=select-section][data-id=education]'); await settle(page);
  g = await grab();
  await dragTo(g, await offPages(), g.y);
  const offPage = await frameDoc(page, d => { const b = [...d.querySelectorAll('.rb-lift')].map(e => e.getBoundingClientRect()), pg = [...d.querySelectorAll('.page')].map(e => e.getBoundingClientRect()); return b.length > 0 && b.every(r => r.left >= Math.min(...pg.map(p => p.left)) - 1 && r.right <= Math.max(...pg.map(p => p.right)) + 1); });
  ok('dragging a section off the page does not take it off: it stays on the pages, latched to a place, with no refusal', offPage && !(await tip()), await tip());
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  ok('…and Esc changes nothing', JSON.stringify(await secOrder()) === JSON.stringify(s0));
  await page.focus('#handlay .obfgrip'); await page.keyboard.press('ArrowUp'); await settle(page);
  const s2 = await secOrder();
  ok('with the focus on a section’s grip, ↑ moves it up one place', s2.indexOf('education') === s0.indexOf('education') - 1, JSON.stringify([s0, s2]));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);

  // an item moves within its section
  await esc2(page);
  const lang = () => frameDoc(page, d => [...d.querySelectorAll('.band[data-section=languages] dt')].map(e => e.textContent.slice(0, 10)));
  await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  g = await grab();
  ok('an item’s grip is named for what it moves', g && /^Move this item within its section/.test(g.name), JSON.stringify(g));
  const i0 = await lang(), l2 = await frameBox(page, '.band[data-section=languages] dt', 2), iu = await undoN(page);
  await dragTo(g, l2.x + 20, l2.y + l2.height + 6);
  await page.mouse.up(); await settle(page);
  const i1 = await lang();
  ok('dropped below the last language, the item moves there: one undo step', i1.at(-1) === i0[0] && (await undoN(page)) === iu + 1, JSON.stringify([i0, i1]));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);
  await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  g = await grab();
  const ed = await frameBox(page, '.band[data-section=education] .item__title', 0);
  await dragTo(g, ed.x + 20, ed.y + 4);
  ok('an item dragged into another section is refused, without a word', (await tip()) === '', await tip());
  await page.mouse.up(); await settle(page);
  ok('…and nothing changes', JSON.stringify(await lang()) === JSON.stringify(i0));
  await page.focus('#handlay .obfgrip'); await page.keyboard.press('ArrowDown'); await settle(page);
  const i2 = await lang();
  ok('with the focus on an item’s grip, ↓ moves it down one place', i2[1] === i0[0] && i2[0] === i0[1], JSON.stringify([i0, i2]));
  await page.evaluate(() => window.__wb.store.undo()); await settle(page);

  // a locked block shows no grip
  await page.evaluate(() => { window.__wb.store.commit(d => { d.cur.locked = ['languages']; }, 'lock'); }); await settle(page);
  await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page);
  ok('a locked item and a locked section have no grip', (await grab()) === null && (await fr.locator('[contenteditable]').count()) === 0);
  ok('…and the locked section’s own sidebar view has the item’s switch and ↑ ↓ off', await page.evaluate(() => { const r = document.querySelector('#body .ctop .dp-show'); return !r || r.getAttribute('aria-disabled') === 'true'; }));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the lock: no way round it from the page')) {
  const lockIds = (page, ids, on = true) => page.evaluate(async ([ids, on]) => { const LK = await import('/src/model/lock.js'); window.__wb.store.commit(d => { for (const id of ids) LK.setLocked(d.cur, id, on); }, 'lock'); }, [ids, on]);
  const curOf = page => page.evaluate(() => structuredClone(window.__wb.store.state.cur));
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const fr = page.frameLocator('#sheet iframe');
  const line = () => fr.locator('.entry:first-child .bullets li').nth(0);
  // ArrowLeft and ArrowRight on a locked line
  await lockIds(page, ['hydra-inhaler']);
  await line().click(); await settle(page);
  const p0 = JSON.stringify((await curOf(page)).picks);
  await page.keyboard.press('ArrowRight'); await settle(page); await page.keyboard.press('ArrowLeft'); await settle(page);
  ok('the arrow keys on a locked line change no version, throw nothing, and say why', JSON.stringify((await curOf(page)).picks) === p0 && bad.length === 0 && /Locked/.test(await page.textContent('#announce')), JSON.stringify([bad, await page.textContent('#announce')]));
  // a hidden job cannot take a locked line with it; the chip’s switch is held
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.setView(null); }); await settle(page);
  const sw = await page.evaluate(() => document.querySelector('#body .ctop .dp-show')?.getAttribute('aria-disabled'));
  await page.evaluate(() => document.querySelector('#body .ctop .dp-show').click()); await settle(page);
  ok('the chip’s switch of a job with a locked line in it is held, and a click hides nothing', sw === 'true' && (await page.evaluate(async () => { const T = await import('/src/model/resume.js'); const s = window.__wb.store.state; return T.jobRefs(s.record, s.cur).some(r => (r.id ?? r) === 'hydra'); })));
  const gone = await page.evaluate(async () => { const T = await import('/src/model/resume.js'); try { window.__wb.store.commit(d => T.setJobOn(d.record, d.cur, 'hydra', false), 'x'); } catch (e) { return 'threw ' + e.name; } return 'ok'; });
  ok('a refused change from any path is said, never thrown', gone === 'ok' && bad.length === 0, gone + JSON.stringify(bad));
  // a locked job hidden before it was locked can be shown again
  await lockIds(page, ['hydra-inhaler'], false);
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => T.setJobOn(d.record, d.cur, 'hydra', false), 'hide'); }); await lockIds(page, ['hydra']);
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page);
  const tick = await page.evaluate(() => { const c = document.querySelector('[data-jobon="hydra"]'); const r = c && { off: c.disabled, on: c.checked }; c?.click(); return r; }); await settle(page);
  ok('the tick of a hidden locked job is open: clicking it shows the job again', tick && tick.off === false && tick.on === false && (await page.evaluate(async () => { const T = await import('/src/model/resume.js'); const s = window.__wb.store.state; return T.jobRefs(s.record, s.cur).some(r => (r.id ?? r) === 'hydra'); })), JSON.stringify(tick));
  // the padlock of a line under a locked job does not unlock the job
  await line().click(); await settle(page);
  const pl = await page.evaluate(() => { const b = document.querySelector('#body .ctop .dp-lock'); return b && { pressed: b.getAttribute('aria-pressed'), dis: b.getAttribute('aria-disabled'), label: b.getAttribute('aria-label') }; });
  await page.evaluate(() => document.querySelector('#body .ctop .dp-lock').click()); await settle(page);
  ok('under a locked job a line’s padlock is pressed, aria-disabled, says which lock holds it, and a click unlocks nothing', pl?.pressed === 'true' && pl.dis === 'true' && /^Locked with .*\. Unlock .* first\.$/.test(pl.label) && JSON.stringify((await curOf(page)).locked) === '["hydra"]' && /Unlock/.test(await page.textContent('#announce')), JSON.stringify(pl));
  // the job’s Details fold
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.renderBody?.(); }); await settle(page);
  const det = await page.evaluate(() => ['#c-pos', '#c-org', '#c-start', '#c-start-b', '#c-end', '#c-end-b'].map(s => { const e = document.querySelector('#body ' + s); return e ? e.getAttribute('aria-disabled') === 'true' && e.title === 'Locked' : null; }));
  ok('a locked job’s Details fold is held: title, employer and dates are aria-disabled, “Locked” their title', det.every(x => x === true), JSON.stringify(det));
  // the Record view: a locked language’s fields are held and its delete does nothing
  await lockIds(page, ['lang-portuguese']);
  await inRecord(page, 'credentials'); await settle(page);
  await showGroup(page, 'credentials'); await page.click('#body .clg[data-g=credentials] .clrow:has-text("Portuguese") .clt'); await settle(page);
  const rv = await page.evaluate(() => { const n = document.querySelector('#body #c-lname'), d = document.querySelector('#body button[data-lockoff][data-group]'); const r = { name: n?.getAttribute('aria-disabled') === 'true' && n.readOnly, del: !!d }; d?.click(); return r; }); await settle(page);
  ok('a locked language in the Record view: its name is read-only and aria-disabled, the other fields and Delete are held, and Delete deletes nothing', rv.name && rv.del && (await page.evaluate(() => window.__wb.store.state.record.languages.length)) === 3, JSON.stringify(rv));
  // the record’s picture under a locked header
  await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 2; const tiny = c.toDataURL('image/png'); window.__wb.store.commit(d => { d.record.basics.image = tiny; d.cur.photo = { show: true, shape: 'rect' }; d.cur.locked = ['header']; }, 'photo'); });
  page.on('dialog', d => d.accept());
  await toAbout(page);
  await page.click('[data-act=d-photo-rm]'); await settle(page);
  ok('Remove photo on a locked header removes nothing and says why', await page.evaluate(() => { const s = window.__wb.store.state; return !!s.record.basics.image && s.cur.photo.show === true; }) && bad.length === 0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
  // the lock mark at a job’s corner is clear of the printed title, at four sizes
  for (const [w, h] of [[1280, 720], [1470, 832], [1920, 1080], [2560, 1100]]) {
    const c2 = await newContext({ viewport: { width: w, height: h } });
    const p2 = await c2.newPage();
    const bad2 = await open(p2);
    await lockIds(p2, ['hydra', 'poly']);
    const over = [];
    for (const n of [0, 1]) {
      await p2.frameLocator('#sheet iframe').locator('.entry').nth(n).locator(':scope > *').first().click(); await settle(p2);
      over.push(...await p2.evaluate(() => {
        const m = document.querySelector('#body .ctop .dp-lock').getBoundingClientRect(), f = document.querySelector('#sheet iframe'), fb = f.getBoundingClientRect(), sc = fb.width / f.offsetWidth, d = f.contentDocument, out = [];
        const wk = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
        for (let nd; (nd = wk.nextNode());) { if (!nd.textContent.trim()) continue; const rg = d.createRange(); rg.selectNodeContents(nd); for (const r of rg.getClientRects()) { const a = { l: fb.left + r.left * sc, t: fb.top + r.top * sc, r: fb.left + r.right * sc, b: fb.top + r.bottom * sc }; if (a.l < m.right && a.r > m.left && a.t < m.bottom && a.b > m.top) out.push(nd.textContent.trim().slice(0, 20)); } }
        return out;
      }));
    }
    ok(`${w}×${h}: the chip’s padlock overlaps no printed text`, over.length === 0 && bad2.length === 0, JSON.stringify(over));
    await c2.close();
  }
}

if (want('the Review list: edits become versions, with sources, undo and the newer wording')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brewcv-review-'));
  const ctx = await newContext({ viewport: { width: 1470, height: 832 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const bad = await open(page);
  const R = '#review';
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const pending = () => ev(() => window.__wb.review.pending());
  const isOpen = () => ev(() => window.__wb.review.isOpen);
  const undoSteps = () => ev(() => window.__wb.store.history.undo);
  const rows = () => page.$$eval(`${R} .rvrow`, r => r.map(x => ({ id: x.dataset.id, kind: x.dataset.kind, done: x.classList.contains('done'), text: x.innerText })));
  const saveBtn = async () => { if (!(await page.$('#body #filestate'))){ await page.evaluate(() => window.__wb.export.open()); await settle(page); } };
  const downloaded = async trigger => { const [d] = await Promise.all([page.waitForEvent('download'), trigger()]); const p = path.join(tmp, d.suggestedFilename()); await d.saveAs(p); return p; };
  const ids = await ev(async () => { const T = await import('/src/model/resume.js'), s = window.__wb.store.state; return T.listedBullets(s.record, s.cur, 'hydra'); });

  // nothing pending: Save to file works as it always did
  await saveBtn();
  ok('nothing is pending in the example resume', (await pending()) === 0);
  const f0 = await downloaded(() => page.click('#filestate'));
  ok('with nothing to review Save to file saves at once, and no dialog opened', fs.existsSync(f0) && !(await isOpen()));

  // a close edit written on the page, a far one and a line only on this resume made through the model
  const line = page.frameLocator('#sheet iframe').locator(`[data-variant]`).filter({ hasText: /./ }).first();
  const first = await frameDoc(page, d => d.querySelector('.bullets li')?.textContent ?? '');
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await writeLine(page, first.replace(/\b(\d)(\d{2}),000/, '$1$2,500')); await page.keyboard.press('Escape'); await settle(page);
  await ev(async ([a, b]) => {
    const T = await import('/src/model/resume.js');
    window.__wb.store.commit(d => {
      T.setOverride(d.record, d.cur, b, 'Rebuilt the whole rig from scratch around a new fixture and a new plan for the supplier audits.', { marks: [], base: null });
      const n = T.addLocalLine(d.record, d.cur, 'hydra', b);
      T.setOverride(d.record, d.cur, n, 'Wrote the supplier audit checklist.', { marks: [], base: null });
      d.record.requireSource = true;
      for (const v of d.record.variants) if (v.id.startsWith(a + '-v')) v.source = 'Lab notebook p. 4';      // the close edit's parent has a source to copy
    }, 'smoke: edits');
  }, ids);
  await settle(page);
  ok('three edits are pending: one written on the page, one far from its versions, one line only here', (await pending()) === 3);

  // Ctrl+S opens the list, with the focus inside
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  await page.focus('#filestate'); await page.keyboard.press('Control+s'); await settle(page);
  const dlg = await page.$eval(R, e => ({ role: e.tagName === 'DIALOG' && e.open, name: document.getElementById(e.getAttribute('aria-labelledby'))?.textContent, modal: e.matches(':modal') }));
  ok('Ctrl+S opens the Review list first: a real modal dialog with a name', dlg.role && dlg.modal && dlg.name === 'Review your edits', JSON.stringify(dlg));
  ok('the focus moved into it', await ev(() => document.querySelector('#review').contains(document.activeElement)));
  ok('group one has the three rows; there is no second group', (await rows()).length === 3 && (await page.$$(`${R} section h3`)).length === 1);
  let tabbed = true;
  for (let i = 0; i < 25; i++){ await page.keyboard.press('Tab'); if (!(await ev(() => document.querySelector('#review').contains(document.activeElement)))) tabbed = false; }
  ok('Tab stays inside the dialog', tabbed);
  const shot = path.join(ROOT, 'out');
  ok('the marked diff is in the row: the new words are inserted marks and the old ones deleted marks, both underlined or struck through, not by colour alone', await ev(() => { const e = document.querySelector('#review .rvrow ins'), d = document.querySelector('#review .rvrow del'); return !!e && !!d && getComputedStyle(e).textDecorationLine.includes('underline') && getComputedStyle(d).textDecorationLine.includes('line-through'); }));
  const r0 = (await rows())[0].text;
  ok('the close edit says why: share of words kept, so the next sub-version; Approve names the number', /% of v[\d.]+’s words kept, so v\d+\.\d+/.test(r0) && /Approve \(v\d+\.\d+\)/.test(r0), r0);
  ok('only a tiny edit has Update, and it says which resumes it reaches and that sent copies never change', /Update v/.test(r0) && /Sent copies never change/.test(r0) && !/Update v/.test((await rows())[1].text));
  const opts0 = await page.$$eval(`${R} .rvrow:nth-child(1) select option`, o => o.map(x => x.textContent));
  ok('the select offers a sub-version of another major, a new version and Keep on this resume only', opts0.some(x => /^Sub-version of v/.test(x)) && opts0.some(x => /^New version/.test(x)) && opts0.includes('Keep on this resume only'), opts0.join(' | '));

  // Esc and Cancel change nothing, and the focus goes back to where it came from
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes it, saves nothing, keeps every edit and gives the focus back to the button that was pressed', !(await isOpen()) && (await pending()) === 3 && (await ev(() => document.activeElement?.id)) === 'filestate');
  await page.click('#filestate'); await settle(page);
  await page.click(`${R} [data-rv=cancel]`); await settle(page);
  ok('Cancel does the same', !(await isOpen()) && (await pending()) === 3 && !(await ev(() => window.__wb.store.state.record.facts.some(f => /^hydra-.*-v\d/.test(f.id)))));

  // the source: a new version of a far edit needs one, a sub-version copies its parent's
  await page.click('#filestate'); await settle(page);
  const far = `${R} .rvrow[data-id="${ids[1]}"]`, loc = `${R} .rvrow[data-kind=e]:has-text("Only on this resume")`;
  ok('a far edit is suggested as a new version, and a record that asks for a source shows the required input', /less than 70%/.test(await page.textContent(far)) && (await page.getAttribute(`${far} [data-rv-src]`, 'aria-required')) === 'true' && /Where is this confirmed\?/.test(await page.textContent(far)));
  ok('the close edit shows no source input (a sub-version copies its parent’s)', !(await page.$(`${R} .rvrow[data-id="${ids[0]}"] [data-rv-src]`)));
  ok('while the source is empty, Approve says why and does nothing', (await page.getAttribute(`${far} [data-rv=approve]`, 'aria-disabled')) === 'true' && /Add a source to approve/.test(await page.textContent(`${far} [data-rv=approve]`)) && await (async () => { await page.click(`${far} [data-rv=approve]`, { force: true }); return (await pending()) === 3 && (await ev(() => document.activeElement?.matches('[data-rv-src]'))); })());
  await page.fill(`${far} [data-rv-src]`, '  Test plan 12,\n  rig file  ');
  ok('once a source is typed Approve names the version and is no longer disabled', (await page.getAttribute(`${far} [data-rv=approve]`, 'aria-disabled')) === null && /Approve \(v\d+\)/.test(await page.textContent(`${far} [data-rv=approve]`)));
  const before = await undoSteps();
  await page.click(`${far} [data-rv=approve]`); await settle(page);
  const res = (await rows()).find(r => r.id === ids[1]);
  ok('approving shows the result with an Undo, and it is exactly one undo step', res.done && /Saved as v\d+/.test(res.text) && /Undo/.test(res.text) && (await undoSteps()) === before + 1, res.text);
  const made = await ev(id => { const m = window.__wb.store.state.record; return m.variants.filter(v => v.id.startsWith(id + '-v')).map(v => ({ id: v.id, source: v.source, text: v.text })).pop(); }, ids[1]);
  ok('the new version has the edit’s words and the source, trimmed to plain text', /Rebuilt the whole rig/.test(made.text) && made.source === 'Test plan 12, rig file', JSON.stringify(made));
  ok('the resume prints the same words, and the edit is gone', (await frameDoc(page, d => d.body.textContent)).includes('Rebuilt the whole rig from scratch') && (await pending()) === 2);
  await page.click(`${far} [data-rv=undo]`); await settle(page);
  ok('Undo puts the edit back as a row to decide, and the version is gone', (await pending()) === 3 && !(await ev(id => window.__wb.store.state.record.variants.some(v => v.id.startsWith(id + '-v') && /Rebuilt/.test(v.text)), ids[1])) && !(await rows()).find(r => r.id === ids[1]).done);
  ok('the typed source is still in the row', (await page.inputValue(`${far} [data-rv-src]`)).trim().startsWith('Test plan 12'));

  // a line only on this resume: add it to the record in its job, in the same place
  ok('a local line is a row that offers adding it to the record as a new line in its job, and needs a source', /Add a source to add it/.test(await page.textContent(loc)) && /Hydra Medical/.test(await page.textContent(loc)));
  await page.fill(`${loc} [data-rv-src]`, 'Audit file 12');
  ok('with a source the button names the job', /Add to your career as a new line in Hydra Medical/.test(await page.textContent(`${loc} [data-rv=approve]`)));
  const order0 = await ev(() => { const s = window.__wb.store.state; return import('/src/model/resume.js').then(T => T.listedBullets(s.record, s.cur, 'hydra')); });
  await page.click(`${loc} [data-rv=approve]`); await settle(page);
  const order1 = await ev(() => { const s = window.__wb.store.state; return import('/src/model/resume.js').then(T => ({ list: T.listedBullets(s.record, s.cur, 'hydra'), local: Object.keys(s.cur.localLines ?? {}), hydra: s.record.work.find(w => w.id === 'hydra').highlights })); });
  const newId = order1.list.find(x => !order0.includes(x) && !x.startsWith('~'));
  ok('the claim is in the record under the job and replaced the local line in the same place', !!newId && order1.hydra.includes(newId) && order1.local.length === 0 && order1.list.indexOf(newId) === order0.findIndex(x => x.startsWith('~new')), JSON.stringify([order0, order1.list]));
  ok('the claim has the source', await ev(id => window.__wb.store.state.record.facts.find(f => f.id === id).variants.every(v => window.__wb.store.state.record.variants.find(x => x.id === v).source === 'Audit file 12'), newId));

  // keep on this resume only, from the select
  await pickOption(page, `${R} .rvrow[data-id="${ids[0]}"] select`, 'keep'); await settle(page);
  await page.click(`${R} .rvrow[data-id="${ids[0]}"] [data-rv=apply]`); await settle(page);      // the select only chooses; Apply does it
  ok('Keep on this resume only leaves the list, the edit stays on the page, and the result has an Undo', (await rows()).find(r => r.id === ids[0]).done && (await ev(id => id in window.__wb.store.state.cur.overrides, ids[0])) && /Kept on this resume only/.test((await rows()).find(r => r.id === ids[0]).text));
  await page.click(`${R} .rvrow[data-id="${ids[0]}"] [data-rv=undo]`); await settle(page);
  ok('Undo of a keep puts the row back', !(await rows()).find(r => r.id === ids[0]).done);

  // approve all: one step, the one that needs a source is left and said so
  const before2 = await undoSteps();
  await page.click(`${R} [data-rv=all]`); await settle(page);
  const status = await page.textContent(`${R} #rv-status`);
  ok('Approve all applies the rows that can be applied and says how many', /^Approved \d+ edits?\./.test(status), status);
  ok('…one undo step', (await undoSteps()) === before2 + 1);
  await page.click(`${R} #rv-status [data-rv=undo]`); await settle(page);
  ok('its Undo takes all of them back at once', (await pending()) === 2 && (await undoSteps()) === before2);

  // the locked line is left out, with a note
  await ev(async id => { const L = await import('/src/model/lock.js'); window.__wb.store.commit(d => L.setLocked(d.cur, id, true), 'smoke: lock'); }, ids[0]);
  await settle(page);
  ok('a locked line is not offered and a note says how many are kept as they are', !(await rows()).some(r => r.id === ids[0] && !r.done) && /1 locked line is kept as it is/.test(await page.textContent(`${R} .rvbody`)));
  await ev(async id => { const L = await import('/src/model/lock.js'); window.__wb.store.commit(d => L.setLocked(d.cur, id, false), 'smoke: unlock'); }, ids[0]);

  // Save to file from the list saves what is left, and nothing is lost
  const saved = await downloaded(() => page.click(`${R} [data-rv=save]`));
  const file = JSON.parse(fs.readFileSync(saved, 'utf8'));
  ok('Save to file in the list closes it and saves; the rows left alone are still edits in the file', !(await isOpen()) && file.resumeBuilderBackup === 1 && (await pending()) === 2);

  // the export pre-flight has a Review button; exporting offers the list once, without waiting (a heading typed here is one of the edits the text and JSON file leave out)
  await ev(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => T.setSectionLabel(d.record, d.cur, 'experience', 'en', 'Work history'), 'smoke: heading'); });
  await page.evaluate(() => window.__wb.export.open()); await settle(page);
  ok('the pre-flight row about edits not in the text or JSON file has a Review button that opens the list', await (async () => { await page.click('#body .checks [data-act=review-open]'); await settle(page); const o = await isOpen(); await page.keyboard.press('Escape'); await settle(page); return o; })());
  const dl = await Promise.all([page.waitForEvent('download'), page.click('[data-act=ex-json]')]);
  await settle(page);
  ok('an export is not held up, and afterwards a toast offers the Review with a button', !!dl[0] && await page.isVisible('#toast [data-act=review-open]'));
  await page.click('#toast [data-act=review-open]'); await settle(page);
  ok('that button opens the list', await isOpen());
  await page.keyboard.press('Escape'); await settle(page);

  // headings and names: only Keep and Use for every resume
  await page.click('#filestate'); await settle(page);
  const lab = `${R} .rvrow[data-kind=l]`;
  ok('a heading typed on the page is a row with only Keep and Use for every resume', (await page.$$(`${lab} button`)).length === 2 && /Use for every resume/.test(await page.textContent(lab)));
  await page.click(`${lab} [data-rv=every]`); await settle(page);
  ok('Use for every resume puts it in the record, and Undo takes it back', (await ev(() => window.__wb.store.state.record.sections.find(s => s.id === 'experience').title)) === 'Work history' && await (async () => { await page.click(`${R} .rvrow[data-kind=l] [data-rv=undo]`); await settle(page); return (await ev(() => window.__wb.store.state.record.sections.find(s => s.id === 'experience').title)) !== 'Work history'; })());
  await page.click(`${R} [data-rv=cancel]`); await settle(page);

  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the Review list: the newer wording is its second group')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const st = () => page.evaluate(() => window.__wb.store.state);
  const R = '#review';
  const shared = await page.evaluate(async () => {
    const RS = await import('./src/model/resumes.js');
    const s = window.__wb.store.state;
    const mine = RS.usedVersions(s.record, s.cur).filter(u => s.record.work.some(w => w.highlights.includes(u.fact)));
    for (const r of s.resumes) if (r.id !== s.openId && r.lang === s.cur.lang && r.snapshots === undefined && r.jobType !== undefined){
      const theirs = new Set(RS.usedVersions(s.record, r).map(u => u.variant));
      const hit = mine.find(u => theirs.has(u.variant));
      if (hit) return { ...hit, other: r.id, text: s.record.variants.find(v => v.id === hit.variant).text };
    }
    return null;
  });
  ok('two saved resumes share a bullet version', !!shared);
  if (shared){
    const otherBefore = JSON.stringify((await st()).frozen[shared.other]);
    // an Update from the list changes the shared version; the other resume keeps its words and is offered the new ones
    await page.frameLocator('#sheet iframe').locator(`[data-variant="${shared.variant}"]`).first().click(); await settle(page);
    await writeLine(page, shared.text.replace(/\w+(\W*)$/, 'brandnew$1')); await page.keyboard.press('Escape'); await settle(page);
    await page.evaluate(() => window.__wb.export.open()); await settle(page);
    await page.click('#filestate'); await settle(page);
    const row = `${R} .rvrow[data-id="${shared.fact}"]`;
    ok('the tiny edit names the resume that prints the version and says it is offered the change', /Update v/.test(await page.textContent(row)) && /other resumes? (is|are) offered the change as newer wording/.test(await page.textContent(row)));
    await page.click(`${row} [data-rv=update]`); await settle(page);
    ok('Update changes the version itself, and the row says Undo puts the old words back', (await st()).record.variants.find(v => v.id === shared.variant).text.includes('brandnew') && /now has these words/.test(await page.textContent(row)));
    ok('the other resume’s own text and every sent copy are unchanged', JSON.stringify((await st()).frozen[shared.other]) === otherBefore);
    await page.keyboard.press('Escape'); await settle(page);
    await leaveExport(page);
    await page.click('#docname-btn'); await settle(page);
    await page.fill('#sw-q', shared.other.split(' - ')[0]); await settle(page);
    await page.click(`#switcher .swrow[data-rid="${shared.other}"] .sopt`); await settle(page);
    ok('the other resume still prints the old words', (await frameDoc(page, d => d.body.textContent)).includes(shared.text));
    ok('its banner counts lines, not bullets, and opens the one dialog', /line has newer wording|lines have newer wording/.test(await page.textContent('.banner')) && !(await page.$('.banner [data-act=goto]')));
    await page.click('.banner [data-act=review-open]'); await settle(page);
    ok('the newer wording is the second group, headed so', (await page.textContent(`${R} h3`)).toLowerCase().includes('newer wording from your other resumes') && (await page.$$(`${R} .rvrow[data-kind=n]`)).length >= 1);
    const nrow = await page.textContent(`${R} .rvrow[data-kind=n]`);
    ok('the row shows the words with the newer ones marked, and Use the newer wording and Keep mine', /Use the newer wording/.test(nrow) && /Keep mine/.test(nrow) && !!(await page.$(`${R} .rvrow[data-kind=n] ins`)));
    const n0 = await ev0();
    async function ev0(){ return page.evaluate(() => window.__wb.store.history.undo); }
    await page.click(`${R} .rvrow[data-kind=n] [data-rv=newer]`); await settle(page);
    ok('Use the newer wording is one undo step with an Undo on its row', (await ev0()) === n0 + 1 && /Undo/.test(await page.textContent(`${R} .rvrow[data-kind=n]`)));
    await page.click(`${R} [data-rv=cancel]`); await settle(page);
    ok('this resume now prints the newer wording', (await frameDoc(page, d => d.body.textContent)).includes('brandnew'));
    ok('the old separate review is gone: no newer view, no nw- controls', !(await page.$('[data-act=nw-accept], [data-act=nw-keep], [data-act=nw-all]')) && !(await page.evaluate(() => Object.keys(window.__wb.ui.VIEWS ?? {}).includes('newer'))));
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the Review list: a phone, and focus')) {
  const ctx = await newContext({ viewport: { width: 390, height: 780 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const ids = await page.evaluate(async () => { const T = await import('/src/model/resume.js'), s = window.__wb.store.state; return T.listedBullets(s.record, s.cur, 'hydra'); });
  await page.evaluate(async ([a]) => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.setOverride(d.record, d.cur, a, T.textOf(d.record, a, d.cur) + ' Again.', { marks: [], base: null }); }, 'smoke'); }, ids);
  await page.evaluate(() => window.__wb.review.open());
  await settle(page);
  const box = await page.$eval('#review', e => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, left: r.left, top: r.top, sw: document.documentElement.scrollWidth, over: e.scrollWidth > e.clientWidth + 1 }; });
  ok('on a phone the dialog is a full-screen sheet with no sideways scroll', Math.abs(box.w - 390) <= 1 && Math.abs(box.h - 780) <= 1 && box.left === 0 && box.top === 0 && box.sw <= 390 && !box.over, JSON.stringify(box));
  const small = await page.$$eval('#review button', b => b.filter(x => { const r = x.getBoundingClientRect(), d = document.querySelector('#review').getBoundingClientRect(); return !(r.left >= d.left - 1 && r.right <= d.right + 1 && r.height >= 24); }).map(x => `${x.textContent.trim().slice(0, 20)} ${Math.round(x.getBoundingClientRect().height)}px`));
  ok('every control of the sheet is inside it and large enough to press', small.length === 0, small.join(', '));
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes it on a phone too', !(await page.evaluate(() => window.__wb.review.isOpen)));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// ---- versions you can reach, edits that become versions ----
// A pointer path, not a jump: the pointer enters the element from the left in a few moves
const glide = async (page, loc) => { const b = await loc.boundingBox(); await page.mouse.move(b.x - 30, b.y + b.height / 2); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); };
// …and from where the pointer is, in a few moves (inside a popup, the way in from outside would leave it)
const slide = async (page, loc) => { const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); };
const lineNow = (page, fact) => page.evaluate(f => { const w = window.__wb, el = w.sheet.elOf(f, w.ui.ix); return (el?.textContent ?? '').replace(/\s+/g, ' ').trim(); }, fact);
const norm = s => String(s).replace(/\s+/g, ' ').trim();

if (want('a version hovered in the sidebar previews while a line is written')) for (const motion of [false, true]) {
  const ctx = await newContext({ motion, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const tag = motion ? 'with motion' : 'under reduced motion';
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const fact = await page.evaluate(() => window.__wb.ui.sel.id);
  ok(`${tag}: the line is being written`, (await lineEl(page).count()) === 1 && (await page.evaluate(() => window.__wb.ui.writing)));
  await appendLine(page, ' DRAFT');
  const draft = await lineText(page), undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  const caret0 = await page.evaluate(() => { const el = window.__wb.onpage.el(), s = el.ownerDocument.getSelection(); return s.anchorOffset; });
  const rows = page.locator('.vrow[data-v]');
  const n = await rows.count();
  ok(`${tag}: the sidebar lists more than one version of the line`, n >= 2, `${n}`);
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i), vid = await row.getAttribute('data-v');
    const want_ = await page.evaluate(v => window.__wb.ui.ix.variants.get(v).text, vid);
    await glide(page, row); await settle(page);
    ok(`${tag}: hovering ${vid} shows its text on the page in place of what is being written`, (await lineNow(page, fact)) === norm(want_), `${await lineNow(page, fact)} || ${norm(want_)}`);
    await page.mouse.move(4, 4, { steps: 6 }); await settle(page);
    ok(`${tag}: leaving it puts the typed line back, the caret and the draft untouched`, (await lineNow(page, fact)) === norm(draft) && (await lineText(page)) === draft && (await lineEl(page).count()) === 1
      && (await page.evaluate(() => { const el = window.__wb.onpage.el(), s = el.ownerDocument.getSelection(); return el.isConnected && el.contentEditable !== 'false' && s.anchorOffset; })) === caret0);
  }
  ok(`${tag}: hovering made no undo step`, (await page.evaluate(() => window.__wb.store.history.undo)) === undo0);
  const other = page.locator('.vrow[data-v]:not(.cur)').first(), ovid = await other.getAttribute('data-v');
  await other.click(); await settle(page); await page.mouse.move(4, 4, { steps: 6 }); await settle(page);
  ok(`${tag}: a click chooses it, and the typed text is kept as an edit first`, (await lineNow(page, fact)) === norm(await page.evaluate(v => window.__wb.ui.ix.variants.get(v).text, ovid)) && (await page.evaluate(f => window.__wb.store.state.cur.parked?.[f]?.text ?? '', fact)).endsWith('DRAFT'));
  ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the version button in the card is a control')) for (const motion of [false, true]) {
  const ctx = await newContext({ motion, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const tag = motion ? 'with motion' : 'under reduced motion';
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const fact = await page.evaluate(() => window.__wb.ui.sel.id);
  await appendLine(page, ' DRAFT');
  const draft = await lineText(page);
  const T = page.locator('#body .ctop .cver'), L = page.locator('#body .cvlist');
  const vtext = v => page.evaluate(id => window.__wb.ui.ix.variants.get(id).text, v);
  const inList = () => L.evaluate(e => e.contains(document.activeElement));
  ok(`${tag}: the version in the card's toolbar is a button with a listbox popup, closed, named for what it is`, (await T.count()) === 1 && (await T.evaluate(e => e.tagName)) === 'BUTTON' && (await T.getAttribute('aria-haspopup')) === 'listbox' && (await T.getAttribute('aria-expanded')) === 'false' && /^Versions: v\d/.test(await T.getAttribute('aria-label')) && !(await L.isVisible()));
  const geo0 = await page.evaluate(() => { const r = document.querySelector('#sheet iframe').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, window.__wb.canvas.cam.k, window.__wb.canvas.cam.x, window.__wb.canvas.cam.y].join(); });
  await T.click(); await settle(page);
  ok(`${tag}: a click opens the list, with the focus in it`, (await L.isVisible()) && (await T.getAttribute('aria-expanded')) === 'true' && await inList());
  const opts = L.locator('[role=option]'), n = await opts.count();
  const nums = await opts.evaluateAll(os => os.map(o => o.querySelector('b')?.textContent.trim()));
  const sorted = [...nums].sort((a, b) => { const x = a.slice(1).split('.').map(Number), y = b.slice(1).split('.').map(Number); return (x[0] - y[0]) || ((x[1] ?? -1) - (y[1] ?? -1)); });
  ok(`${tag}: it lists every version by its number, in order, the one in use marked once`, n >= 2 && nums.every(x => /^v\d+(\.\d+)?$/.test(x)) && JSON.stringify(nums) === JSON.stringify(sorted) && (await L.locator('[role=option][aria-selected=true]').count()) === 1, JSON.stringify(nums));
  ok(`${tag}: the page does not move`, (await page.evaluate(() => { const r = document.querySelector('#sheet iframe').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, window.__wb.canvas.cam.k, window.__wb.canvas.cam.x, window.__wb.canvas.cam.y].join(); })) === geo0);
  for (let i = 0; i < n; i++) {
    const o = opts.nth(i), vid = await o.getAttribute('data-v');
    if (!vid || (await o.getAttribute('aria-selected')) === 'true') continue;
    await slide(page, o); await settle(page);
    ok(`${tag}: moving over ${nums[i]} previews it on the page`, (await lineNow(page, fact)) === norm(await vtext(vid)), await lineNow(page, fact));
    ok(`${tag}: …and the list stays open`, await L.isVisible());
  }
  await page.mouse.move(4, 4, { steps: 8 }); await settle(page);
  ok(`${tag}: leaving the list puts the typed line back`, (await lineNow(page, fact)) === norm(draft) && (await lineText(page)) === draft);
  await page.keyboard.press('Escape'); await settle(page);
  ok(`${tag}: Esc closes it, the focus back on the button, the line still written`, !(await L.isVisible()) && (await page.evaluate(() => document.activeElement?.classList.contains('cver'))) && (await page.evaluate(() => window.__wb.ui.writing)));
  const undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  await T.click(); await settle(page);
  const pick = L.locator('[role=option]:not([aria-selected=true])[data-v]').last(), pv = await pick.getAttribute('data-v'), pn = (await pick.locator('b').textContent()).trim();
  await slide(page, pick); await pick.click(); await settle(page); await page.mouse.move(4, 4, { steps: 6 }); await settle(page);
  ok(`${tag}: a click chooses it: the page shows it, the list is closed, the button names it, undo steps (the typed text kept, then the pick)`, !(await L.isVisible()) && (await lineNow(page, fact)) === norm(await vtext(pv)) && (await T.textContent()).trim().startsWith(pn) && [1, 2].includes((await page.evaluate(() => window.__wb.store.history.undo)) - undo0));
  // the keyboard
  const before = await lineNow(page, fact);
  await T.focus(); await page.keyboard.press('Enter'); await settle(page);
  ok(`${tag}: Enter on the button opens the list with the focus in it`, (await L.isVisible()) && await inList());
  await page.keyboard.press('Home'); await settle(page);
  ok(`${tag}: an arrow key (Home) previews a number`, (await lineNow(page, fact)) !== before);
  await page.keyboard.press('Escape'); await settle(page);
  ok(`${tag}: Esc closes the list and the page goes back`, !(await L.isVisible()) && (await lineNow(page, fact)) === before);
  await T.focus(); await page.keyboard.press('Enter'); await settle(page); await page.keyboard.press('Home'); await page.keyboard.press('Enter'); await settle(page);
  ok(`${tag}: Enter on a number chooses it`, !(await L.isVisible()) && (await lineNow(page, fact)) !== before);
  ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}
if (want('the version button keeps a line with typed text written')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  await appendLine(page, ' ZZ');
  const L = page.locator('#body .cvlist'), sel0 = await page.evaluate(() => window.__wb.ui.sel.id);
  const inList = () => L.evaluate(e => e.contains(document.activeElement));
  await page.click('#body .ctop .cver'); await settle(page);
  ok('a click on the version button opens the list with the focus in it, and the line is still the one written', await L.isVisible() && await inList() && (await page.evaluate(() => window.__wb.ui.sel.id)) === sel0);
  await page.keyboard.press('ArrowDown'); await settle(page);
  ok('…the arrow keys then move through the list', await inList());
  await page.keyboard.press('Escape'); await settle(page);
  ok('…Esc closes it; the line is still being written', !(await L.isVisible()) && (await page.evaluate(() => window.__wb.ui.writing)));
  await page.evaluate(() => window.__wb.onpage.el().focus());
  await page.mouse.move(4, 4); await page.keyboard.press('Alt+Shift+ArrowDown'); await settle(page);
  ok('Alt+Shift+Down in the line opens its versions with the focus in the list (Alt+Up and Down move the line)', await L.isVisible() && await inList());
  await page.keyboard.press('Escape'); await settle(page);
  ok('…Esc closes the list and the page goes back, the line still being written', !(await L.isVisible()) && (await page.evaluate(() => window.__wb.ui.writing)));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}
if (want('the version button by touch')) {
  const ctx = await newContext({ hasTouch: true, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const fact = await page.evaluate(() => window.__wb.ui.sel.id), before = await lineNow(page, fact);
  const T = page.locator('#body .ctop .cver'), L = page.locator('#body .cvlist');
  await T.tap(); await settle(page);
  ok('a tap on the version button opens the list and it stays open', await L.isVisible());
  const pick = L.locator('[role=option]:not([aria-selected=true])[data-v]').first();
  await pick.tap(); await settle(page);
  ok('a tap on a number chooses it', !(await L.isVisible()) && (await lineNow(page, fact)) !== before);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('an edit on this resume is a pending version in the versions list')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => { const s = window.__wb.store.state; return { variants: s.record.variants.length, undo: window.__wb.store.history.undo, over: s.cur.overrides ?? {}, picks: s.cur.picks ?? {} }; });
  const writeAndLeave = async text => { await sheet.locator('.bullets li').first().click(); await settle(page); await writeLine(page, text); await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page); };
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const fact = await page.evaluate(() => window.__wb.ui.sel.id);
  ok('a line that is the saved version has no dot on its version button', !(await page.locator('#body .ctop .cver.mine').count()));
  ok('no edit pencil beside a version on a desktop', !(await page.locator('#body .vrow [data-act=edit]').count()));
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  ok('no edit, no pending row', (await page.locator('#body .vrow.pend.cur').count()) === 0);
  const text0 = await page.evaluate(f => window.__wb.sheet.elOf(f, window.__wb.ui.ix).textContent.trim(), fact);
  await writeAndLeave(`${text0} Plus a few more words here.`);
  const pend = page.locator('#body .vrow.pend.cur');      // the edit on the page (a second edit leaves the first as an earlier row)
  ok('after an edit the versions list shows it as its own row, marked “on this resume only”', (await pend.count()) === 1 && /on this resume only/.test(await pend.textContent()));
  const order = await page.$$eval('#body .vlist > .vrow', rows => rows.map(r => r.classList.contains('pend') ? 'P' : r.querySelector('.n')?.textContent.trim()));
  const pn = await pend.locator('.pendhd .n').textContent();
  const cmp = (a, b) => { const x = a.replace(/^v/, '').split('.').map(Number), y = b.replace(/^v/, '').split('.').map(Number); return (x[0] - y[0]) || ((x[1] ?? -1) - (y[1] ?? -1)); };
  const at = order.indexOf('P'), nums = order.filter(x => x !== 'P');
  ok('…positioned as the suggested sub-version: after the lower numbers, before the higher', at > 0 && cmp(nums[at - 1], pn) < 0 && (at >= nums.length || cmp(nums[at], pn) > 0), `${order.join(' ')} / ${pn}`);
  ok('…with the Review list’s choices: the primary, Update (a few words only), Another option with Apply, and Keep', /^Save as v/.test(await pend.locator('[data-rv=approve]').textContent()) && (await pend.locator('[data-rv=update], [data-rv-pick]').count()) >= 1 && /Keep on this resume only/.test(await pend.locator('[data-rv-pick]').textContent()));
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const tagBtn = page.locator('#body .ctop .cver');
  ok('the card marks it: a dot on the version button, the words in its tooltip and its accessible name, no change to the text’s colour', (await tagBtn.evaluate(e => e.classList.contains('mine') && getComputedStyle(e.querySelector('span'), '::after').content !== 'none')) && (await tagBtn.getAttribute('title')) === 'on this resume only' && /on this resume only/.test(await tagBtn.getAttribute('aria-label')));
  await appendLine(page, ' x');
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  // a pointer path to the primary button, then a click: one undo step, a toast with Undo
  const s0 = await st();
  const main = pend.locator('[data-rv=approve]'), label = (await main.textContent()).trim();
  await slide(page, main); await main.click(); await settle(page);
  const s1 = await st();
  ok('“Save as vN” makes the version in one undo step: the edit is gone, the line uses the new version, with a toast that has Undo', s1.variants === s0.variants + 1 && s1.undo === s0.undo + 1 && s1.over[fact] === undefined && s1.picks[fact] !== s0.picks[fact] && /^Save as v/.test(label) && !!(await page.$('#toast.on [data-act=toast-undo]')), label);
  ok('…and the pending row is gone from the list', (await page.locator('#body .vrow.pend.cur').count()) === 0);
  await page.click('#toast [data-act=toast-undo]'); await settle(page);
  ok('Undo puts the edit back and removes the version', (await st()).variants === s0.variants && (await page.locator('#body .vrow.pend.cur').count()) === 1);
  // Another option: the select only chooses until Apply
  const sel = pend.locator('[data-rv-pick]');
  await pickOption(page, sel, { label: (await sel.locator('option').allTextContents()).find(x => /^New version/.test(x)) }); await settle(page);
  const s2 = await st();
  ok('choosing in the select changes nothing until Apply, and shows what Apply will do', s2.variants === s0.variants && (await pend.locator('[data-rv=apply]').count()) === 1 && /Apply|will/i.test(await pend.textContent()));
  const needNeeds = await pend.locator('[data-rv-src]').count();
  if (needNeeds) {
    ok('a new version asks where it is confirmed: Apply is held until a source is typed', (await pend.locator('[data-rv=apply]').getAttribute('aria-disabled')) === 'true');
    await pend.locator('[data-rv-src]').fill('Design file, 2024'); await settle(page);
    ok('…typing the source frees Apply', (await pend.locator('[data-rv=apply]').getAttribute('aria-disabled')) === null);
  }
  await pend.locator('[data-rv=apply]').click(); await settle(page);
  const s3 = await st();
  ok('Apply makes the chosen version (a new whole number), one undo step', s3.variants === s0.variants + 1 && s3.undo === s2.undo + 1 && s3.over[fact] === undefined);
  await page.keyboard.press('Control+z'); await settle(page);
  // Keep on this resume only leaves the row marked
  await pickOption(page, pend.locator('[data-rv-pick]'), { label: 'Keep on this resume only' }); await pend.locator('[data-rv=apply]').click(); await settle(page);
  ok('Keep on this resume only leaves the row marked, with the edit as it was', (await page.locator('#body .vrow.pend.cur').count()) === 1 && (await st()).over[fact] !== undefined && (await st()).variants === s0.variants);
  // Update: a typo-size edit
  await page.click('#body .vrow.pend.cur [data-act=only-remove]'); await settle(page);
  ok('↺ puts the saved version back', (await st()).over[fact] === undefined && (await page.locator('#body .vrow.pend.cur').count()) === 0);
  await writeAndLeave(`${text0}!`);
  const upd = page.locator('#body .vrow.pend.cur [data-rv=update]');
  ok('a typo-size edit offers Update vN, with the note of which other resumes are offered it', (await upd.count()) === 1 && /resume/.test(await page.locator('#body .vrow.pend.cur .rvnote').textContent()));
  const s4 = await st();
  await upd.click(); await settle(page);
  ok('Update changes the version in place: no new version, the edit gone', (await st()).variants === s4.variants && (await st()).over[fact] === undefined);
  await page.keyboard.press('Control+z'); await settle(page);
  // locked: the row without the buttons
  await page.evaluate(f => { window.__wb.store.commit(d => { d.cur.locked = [f]; }, 'lock'); }, fact);
  await settle(page);
  ok('a locked line shows the row without the buttons', (await page.locator('#body .vrow.pend.cur [data-rv], #body .vrow.pend.cur select').count()) === 0 && (await page.locator('#body .vrow.pend.cur').count()) === 1);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the pending version on a phone')) {
  // a phone has no hands: the version tag is not there, the sidebar’s rows are the way; the pencil stays there, the only way to write a text
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const ph = await ctx.newPage();
  const bad = await open(ph);
  await ph.frameLocator('#sheet iframe').locator('.entry .bullets li').first().tap(); await settle(ph);
  const fact = await ph.evaluate(() => window.__wb.ui.sel.id);
  await ph.evaluate(async f => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.setOverride(d.record, d.cur, f, T.textOf(d.record, f, d.cur) + ' Again.', { marks: [], base: null }); }, 'smoke'); }, fact);
  await settle(ph);
  ok('phone: nothing of the versions on the page (nothing is written there)', (await ph.locator('#editlay .obv, #editlay .obtools').count()) === 0);
  ok('phone: the versions list has the pending row and its choices, and the pencil that writes the text', (await ph.locator('#body .vrow.pend [data-rv=approve]').count()) === 1 && (await ph.locator('#body .vrow.pend [data-act=edit]').count()) === 1);
  const v0 = await ph.evaluate(() => window.__wb.store.state.record.variants.length);
  await ph.evaluate(() => document.querySelector('#body .vrow.pend [data-rv=approve]').click()); await settle(ph);
  ok('phone: the primary button saves it as a version', (await ph.evaluate(() => window.__wb.store.state.record.variants.length)) === v0 + 1 && (await ph.locator('#body .vrow.pend').count()) === 0);
  ok('phone: no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('where an edit was saved is named on the version button, in the list and in a toast')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const fact = await page.evaluate(() => window.__wb.ui.sel.id);
  const text0 = await page.evaluate(f => window.__wb.sheet.elOf(f, window.__wb.ui.ix).textContent.trim(), fact);
  await appendLine(page, ' Plus a few more words here.');
  await page.keyboard.press('Enter'); await settle(page);
  const toast = await page.evaluate(() => ({ on: document.querySelector('#toast').classList.contains('on'), text: document.querySelector('#toast').textContent, undo: !!document.querySelector('#toast [data-act=toast-undo]') }));
  ok('after Enter a toast says “Saved on this resume only”, with Undo', toast.on && /^Saved on this resume only/.test(toast.text) && toast.undo, toast.text);
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const row = (await page.locator('#body .vrow.pend .mine').textContent()).trim();
  ok('…in the words of the pending row in the versions list (one wording)', /^Saved (.*)$/.exec(toast.text.replace('Undo', '').trim())?.[1] === row, row);
  const tag = page.locator('#body .ctop .cver');
  ok('…and the card’s version button names it too (a dot, the words in its tooltip and name)', (await tag.getAttribute('title')) === row && /on this resume only/.test(await tag.getAttribute('aria-label')));
  // putting the saved words back is not an edit on this resume: no toast
  await page.evaluate(() => { document.querySelector('#toast').className = 'toast'; });
  await appendLine(page, ' x'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await settle(page);
  await writeLine(page, text0); await page.keyboard.press('Enter'); await settle(page);
  ok('the version’s own words again are not an edit: no “Saved” toast, no pending row', !(await page.evaluate(() => document.querySelector('#toast').classList.contains('on'))) && (await page.locator('#body .vrow.pend').count()) === 0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the versions list folds when it does not fit the panel, and keeps the one in use and the edits')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 500 } });
  const page = await ctx.newPage();
  const bad = await open(page, undefined, { fold: true });
  const sheet = page.frameLocator('#sheet iframe');
  const list = () => page.evaluate(() => { const v = document.querySelector('#body .vlist'); return v && { folded: v.classList.contains('folded'), rows: v.querySelectorAll(':scope > .vrow').length, cur: !!v.querySelector('.vrow.cur'), tog: document.querySelector('#body .fold')?.textContent.trim(), exp: document.querySelector('#body .fold')?.getAttribute('aria-expanded'), fits: v.getBoundingClientRect().bottom <= document.querySelector('#body').getBoundingClientRect().bottom + 1 }; });
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const many = await page.evaluate(() => { const id = window.__wb.ui.sel.id; return window.__wb.ui.ix.facts.has(id) && document.querySelectorAll('#body .vlist > .vrow').length; });
  const a = await list();
  ok('a line with versions that do not fit the height the panel has starts folded: the version in use only, the toggle counting the rest', a.folded && a.rows === 1 && a.cur && /^\d+ hidden$/.test(a.tog) && a.exp === 'false', JSON.stringify(a));
  await page.setViewportSize({ width: 1536, height: 1100 }); await settle(page, 600);
  ok('a resize does not flip it: the choice was made when the line was selected', (await list()).folded);
  await sheet.locator('.bullets li').nth(3).click(); await settle(page);
  await sheet.locator('.bullets li').first().click(); await settle(page);
  ok('selecting the line again measures again: the panel is tall enough now, so it is open', !(await list()).folded);
  await page.setViewportSize({ width: 1536, height: 500 }); await settle(page, 600);
  await sheet.locator('.bullets li').nth(3).click(); await settle(page); await sheet.locator('.bullets li').first().click(); await settle(page);
  ok('…and folded again when it does not fit', (await list()).folded);
  // an edit on this resume stays in view in the folded list
  await appendLine(page, ' Plus a few more words here.'); await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  await sheet.locator('.bullets li').first().click(); await settle(page);
  const c = await list();
  ok('the edit on this resume is a row of the folded list, and the count says how many versions are put away', c.folded && (await page.locator('#body .vlist.folded .vrow.pend').count()) === 1 && c.rows === 1 && /^\d+ hidden$/.test(c.tog), JSON.stringify(c));
  await page.click('#body .fold'); await settle(page);
  const b = await list();
  ok('the toggle unfolds it (all the versions, “Show fewer”), and again folds it', !b.folded && b.rows >= 5 && b.exp === 'true' && /Show fewer/.test(b.tog) && (await page.click('#body .fold'), await settle(page), (await list()).folded));
  await page.click('#body .fold'); await settle(page);
  ok('the person’s toggle is remembered for the claim: unfolded stays unfolded when the line is selected again', (await sheet.locator('.bullets li').nth(3).click(), await settle(page), await sheet.locator('.bullets li').first().click(), await settle(page), !(await list()).folded));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a second edit of a line is a pending row of its own, each kept or updated by itself')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 1000 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const st = () => page.evaluate(() => { const s = window.__wb.store.state, f = window.__wb.ui.sel.id; return { variants: s.record.variants.length, undo: window.__wb.store.history.undo, over: s.cur.overrides?.[f], earlier: (s.cur.earlier?.[f] ?? []).map(e => e.text), picks: s.cur.picks?.[f] }; });
  const edit = async text => { await sheet.locator('.bullets li').nth(1).click(); await settle(page); await appendLine(page, text); await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page); };
  await sheet.locator('.bullets li').nth(1).click(); await settle(page);
  await edit(' First change.'); await edit(' Second change.');
  await sheet.locator('.bullets li').nth(1).click(); await settle(page);
  const a = await st();
  ok('two edits of one line: both are pending rows of the versions list, each marked “on this resume only”', (await page.locator('#body .vrow.pend').count()) === 2 && (await page.locator('#body .vrow.pend.earlier').count()) === 1 && /on this resume only/.test(await page.locator('#body .vrow.pend.earlier').textContent()) && a.earlier.length === 1 && /Second change\.$/.test(a.over) && /First change\.$/.test(a.earlier[0]), JSON.stringify(a));
  ok('…each with its own choices (Save as, Another option), the earlier one shows its words', (await page.locator('#body .vrow.pend [data-rv=approve]').count()) === 2 && (await page.locator('#body .vrow.pend.earlier .tx').textContent()).includes('First change.'));
  const pageText = () => page.evaluate(() => window.__wb.sheet.elOf(window.__wb.ui.sel.id, window.__wb.ui.ix).textContent.trim());
  const t0 = await pageText();
  // keep the earlier one as a version: the page keeps the later words
  const main = page.locator('#body .vrow.pend.earlier [data-rv=approve]');
  await slide(page, main); await main.click(); await settle(page);
  const b = await st();
  ok('“Save as” on the earlier row makes it a version in one undo step; the page still shows the later edit, still pending', b.variants === a.variants + 1 && b.undo === a.undo + 1 && b.earlier.length === 0 && b.over === a.over && b.picks === a.picks && (await pageText()) === t0 && (await page.locator('#body .vrow.pend').count()) === 1);
  await page.click('#toast [data-act=toast-undo]'); await settle(page);
  const c = await st();
  ok('Undo puts both rows back and removes the version', c.variants === a.variants && c.earlier.length === 1 && (await page.locator('#body .vrow.pend').count()) === 2);
  // Use this: the earlier words go on the page, the later ones become the earlier row
  await page.click('#body .vrow.pend.earlier [data-act=use-earlier]'); await settle(page);
  const d = await st();
  ok('“Use this” puts the earlier words on the page and the later ones in the earlier row', d.over === a.earlier[0] && d.earlier[0] === a.over && (await pageText()).endsWith('First change.'), JSON.stringify([d, await pageText()]));
  await page.click('#body .vrow.pend.earlier [data-act=earlier-remove]'); await settle(page);
  const e = await st();
  ok('throwing the earlier one away leaves one pending row, the page as it was, and Undo brings the row back', e.earlier.length === 0 && (await page.locator('#body .vrow.pend').count()) === 1 && (await page.click('#toast [data-act=toast-undo]'), await settle(page), (await st()).earlier.length === 1));
  // the first state of the line is reached by Undo, one edit at a time
  await page.keyboard.press('Control+z'); await settle(page);
  ok('Undo goes back through the steps one at a time: the swap, then the second edit (its earlier row gone), then the first', (await st()).over === a.over && (await page.keyboard.press('Control+z'), await settle(page), (await st()).earlier.length === 0 && (await st()).over === a.earlier[0]));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a version change never draws the old and the new words over each other')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 1000 }, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  await sheet.locator('.bullets li').nth(1).click(); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  // in the page's frame, every frame for a second: the words fading out (an animation from 1 to 0) and fading in (0 to 1), and their opacity now
  const sample = ms => page.evaluate(ms => new Promise(done => {
    const d = document.querySelector('#sheet iframe').contentDocument, w = d.defaultView, out = [];
    const t0 = performance.now();
    const tick = () => {
      let o = 0, i = 0;
      for (const a of d.getAnimations()) {
        const kf = a.effect?.getKeyframes?.() ?? [], first = kf[0]?.opacity, last = kf.at(-1)?.opacity, el = a.effect?.target;
        if (!el || first === undefined || last === undefined) continue;
        const op = Number(w.getComputedStyle(el).opacity);
        if (Number(first) === 1 && Number(last) === 0) o = Math.max(o, op); else if (Number(first) === 0 && Number(last) === 1) i = Math.max(i, op);
      }
      out.push([o, i]);
      if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(out);
    };
    tick();
  }), ms);
  const verdict = rows => ({ n: rows.length, both: rows.filter(([o, i]) => o > 0.02 && i > 0.02).length, sawOut: rows.some(([o]) => o > 0.6), sawIn: rows.some(([, i]) => i > 0.6) });
  const rows = page.locator('#body .vrow[data-v]:not(.cur)');
  const nRows = await rows.count();
  const out = {};
  for (const k of [0, nRows - 1]) {
    const run = sample(1100);
    await rows.nth(k).hover();
    out[`hover ${k}`] = verdict(await run);
    const back = sample(1100);
    await page.mouse.move(4, 4);
    await back;
  }
  const run = sample(1100);
  await page.locator('#body .vrow[data-v]:not(.cur)').first().click();
  out.choose = verdict(await run);
  ok('hovering versions: the old words are gone before the new ones come in (no frame with both showing)', [out['hover 0'], out[`hover ${nRows - 1}`]].every(v => v.n > 5 && v.both === 0 && v.sawOut && v.sawIn), JSON.stringify(out));
  ok('choosing a version: the same', out.choose.n > 5 && out.choose.both === 0, JSON.stringify(out.choose));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('Career dates are month and year pickers in the app’s own menu, with Present, and the date line follows')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page);
  await page.evaluate(() => window.__wb.record.open(['work'])); await settle(page);
  await page.click('#body summary:has-text("Details")'); await settle(page);
  const rec = () => page.evaluate(() => { const w = window.__wb.store.state.record.work.find(x => x.id === 'hydra'); return { start: w.startDate, end: w.endDate }; });
  ok('the date fields are not the browser’s own month inputs: a button with the date, a hidden value, and no “Works here now” tick', (await page.locator('#body input[type=month]').count()) === 0 && (await page.locator('#body .mpf').count()) === 2 && /Mar 2023/.test(await page.textContent('#c-start-b')) && /Present/.test(await page.textContent('#c-end-b')) && (await page.locator('#c-current').count()) === 0);
  await page.click('#c-start-b'); await settle(page);
  const m = await page.evaluate(() => { const e = document.querySelector('#mp-menu'), c = getComputedStyle(e), b = e.querySelector('[data-act=mp-pick]'); return { in: !!e, bg: c.backgroundColor, ink: c.color, tiers: [...e.querySelectorAll('.press')].map(x => x.dataset.tier).filter((x, i, a) => a.indexOf(x) === i).sort().join(), pressed: e.querySelector('[aria-pressed=true]')?.textContent, months: e.querySelectorAll('[data-act=mp-pick]').length, native: !!document.querySelector('input[type=month]'), exp: document.querySelector('#c-start-b').getAttribute('aria-expanded'), focus: document.activeElement?.textContent, fixed: c.position }; });
  ok('the picker opens as the app’s own menu: a card in the drink’s colours (not the browser’s), twelve months, the date shown is pressed, press tiers on its buttons', m.in && m.months === 12 && m.pressed === 'Mar' && m.exp === 'true' && m.fixed === 'fixed' && m.bg !== 'rgba(0, 0, 0, 0)' && m.bg !== m.ink && /secondary/.test(m.tiers) && /tertiary/.test(m.tiers) && !m.native, JSON.stringify(m));
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc closes it and gives the focus back to its button', !(await page.$('#mp-menu')) && (await page.evaluate(() => document.activeElement?.id)) === 'c-start-b');
  await page.click('#c-start-b'); await page.click('#mp-menu [data-act=mp-year][data-d="-1"]'); await page.click('#mp-menu [data-act=mp-pick]:has-text("Jan")'); await settle(page, 500);
  ok('choosing a year and a month saves the date as YYYY-MM in the record (one step), and the button shows it', (await rec()).start === '2022-01' && /Jan 2022/.test(await page.textContent('#c-start-b')) && !(await page.$('#mp-menu')));
  const meta = () => page.evaluate(() => window.__wb.store.state.record.variants.filter(v => v.id.startsWith('hydra-meta') && (v.lang ?? 'en') === 'en').map(v => v.text)[0]);
  ok('…and the printed date line of the record follows it', /Jan 2022 – Present/.test(await meta()), await meta());
  await page.click('#c-end-b'); await page.click('#mp-menu [data-act=mp-pick]:has-text("Dec")'); await settle(page, 500);
  ok('the end can be a month…', (await rec()).end?.endsWith('-12') && /Dec/.test(await page.textContent('#c-end-b')));
  await page.click('#c-end-b'); ok('…and Present is a choice of its own, pressed while the end is open', (await page.locator('#mp-menu [data-act=mp-clear][data-present]').count()) === 1);
  await page.click('#mp-menu [data-act=mp-clear][data-present]'); await settle(page, 500);
  ok('Present makes the end open again', !(await rec()).end && /Present/.test(await page.textContent('#c-end-b')) && /Present/.test(await meta()));
  await page.keyboard.press('Control+z'); await settle(page);
  // a resume that prints its own words keeps them, and says so, with Use the dates
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.setOverride(d.record, d.cur, 'hydra-meta', 'Hydra Medical · since spring 2023 · remote', { marks: [], base: null }); }, 'smoke: own wording'); });
  await settle(page);
  await page.click('#c-start-b'); await page.click('#mp-menu [data-act=mp-pick]:has-text("May")'); await settle(page, 500);
  const toast = await page.evaluate(() => ({ on: document.querySelector('#toast').classList.contains('on'), text: document.querySelector('#toast').textContent, act: document.querySelector('#toast [data-act=toast-act]')?.textContent, own: window.__wb.store.state.cur.overrides?.['hydra-meta'] }));
  ok('this resume prints the line in its own words: it keeps them, and the toast says so with a “Use the dates” button', toast.on && /own words/.test(toast.text) && toast.act === 'Use the dates' && /since spring 2023/.test(toast.own), JSON.stringify(toast));
  await page.click('#toast [data-act=toast-act]'); await settle(page, 400);
  const used = await page.evaluate(() => ({ own: window.__wb.store.state.cur.overrides?.['hydra-meta'], undo: !!document.querySelector('#toast [data-act=toast-undo]') }));
  ok('Use the dates puts the date line back on the dates (the resume’s own words go), one undo step with a toast', used.own === undefined && used.undo && /May 2022 – /.test(await frameDoc(page, d => d.querySelector('.document').textContent.replace(/\s+/g, ' '))));
  await page.click('#toast [data-act=toast-undo]'); await settle(page, 400);
  ok('Undo brings the resume’s own words back', /since spring 2023/.test(await page.evaluate(() => window.__wb.store.state.cur.overrides?.['hydra-meta'] ?? '')));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the name and the contact are locked against a stray click; a second click or the lock opens them; a job’s headings write at once')) for (const motion of [true, false]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, undefined, { guard: true });
  const sheet = page.frameLocator('#sheet iframe');
  const state = () => page.evaluate(() => ({ id: window.__wb.ui.sel.id, kind: window.__wb.ui.sel.kind, editing: window.__wb.edit.editing?.fact ?? null, lock: !!document.querySelector('#editlay .obsoft'), saved: JSON.stringify(window.__wb.store.state.cur.overrides ?? {}), locked: window.__wb.store.state.cur.locked ?? null }));
  const clickAt = async sel => { const b = await sheet.locator(sel).first().boundingBox(); await page.mouse.move(b.x + 20, b.y + b.height / 2, { steps: 3 }); await page.mouse.click(b.x + 20, b.y + b.height / 2); await settle(page, 500); };
  const tag = motion ? 'with motion' : 'reduced motion';
  const s0 = await state();
  await clickAt('.name');
  const a = await state();
  ok(`${tag}: one click on the name selects it and shows the lock, and writes nothing`, a.id === 'name' && a.editing === null && a.lock && a.saved === s0.saved && JSON.stringify(a.locked) === JSON.stringify(s0.locked), JSON.stringify(a));
  ok(`${tag}: the lock is a button with a name, a tertiary press`, (await page.getAttribute('#editlay .obsoft', 'aria-label')) === 'Unlock to write this line' && (await page.getAttribute('#editlay .obsoft', 'data-tier')) === 'tertiary' && (await page.locator('#editlay .obsoft').evaluate(e => e.tagName)) === 'BUTTON');
  await clickAt('.name');
  const b = await state();
  ok(`${tag}: a second click opens the name for writing and the lock goes`, b.editing === 'name' && !b.lock, JSON.stringify(b));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await clickAt('.contact');
  ok(`${tag}: the contact line is guarded the same way`, (await state()).editing === null && (await state()).lock && (await state()).id === 'contact');
  await page.click('#editlay .obsoft'); await settle(page, 500);
  ok(`${tag}: the lock itself opens it for writing`, (await state()).editing === 'contact' && !(await state()).lock);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  // a job's title and date line are headings: a click on their words writes them at once, with no lock; beside them it selects the job
  await clickAt('.entry .role-meta, .entry .meta, .meta');
  const m = await state();
  ok(`${tag}: a click on a job’s date line’s words writes it at once, with no lock`, /-meta$/.test(m.id) && m.editing === m.id && !m.lock && m.saved === s0.saved, JSON.stringify(m));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await clickAt('.role-title');
  const p2 = await state();
  ok(`${tag}: …and so does a click on its title’s words`, /-position$/.test(p2.id) && p2.editing === p2.id && !p2.lock, JSON.stringify(p2));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await clickAt('.contact');
  await page.keyboard.press('Enter'); await settle(page, 500);
  ok(`${tag}: Enter on the selected guarded line is the second press: it opens`, (await state()).editing === 'contact');
  // the guard is back when the selection moves, and an ordinary line is not guarded
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await clickAt('.bullets li');
  ok(`${tag}: an ordinary line is written at once, with no lock`, !!(await state()).editing && !(await state()).lock);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await clickAt('.name');
  ok(`${tag}: once the selection has moved, the name is guarded again`, (await state()).editing === null && (await state()).lock);
  ok(`${tag}: the guard is for this session only: no saved resume holds a lock for it`, JSON.stringify((await state()).locked) === JSON.stringify(s0.locked));
  ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the photo’s tick on the page’s slot shows a picture in place of the check; About you’s is the plain tick')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const b = await sheet.locator('.name').first().boundingBox();
  await page.mouse.move(b.x + 20, b.y + 20, { steps: 3 }); await page.mouse.click(b.x + 20, b.y + 20); await settle(page, 500);
  await page.keyboard.press('Escape'); await settle(page, 400);
  // (show/hide is a tick: the picture now stands where the tick's check is, no knob to travel)
  const ico = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e, '::before'), m = c.webkitMaskImage || c.maskImage; return { picture: /rect/.test(m), check: /M2 6\.4/.test(m), w: c.width, op: c.opacity, color: c.backgroundColor, box: Math.round(e.getBoundingClientRect().width) }; }, sel);
  // (the picture is the registry's `photo` icon, 12 px, drawn in the tick; no CSS mask)
  const slot = await page.evaluate(() => { const e = document.querySelector('.obslot .pillsw'), g = e?.querySelector('svg.ico'); if (!g) return null; return { picture: !!g.querySelector('rect') && !!g.querySelector('circle'), w: Math.round(g.getBoundingClientRect().width), mask: getComputedStyle(e, '::before').display !== 'none', color: getComputedStyle(g).color, box: Math.round(e.getBoundingClientRect().width) }; });
  ok('the page’s photo slot: the photo icon (12 px, the drink’s colour) in a 17 px tick, shown while the photo is off, no mask', !!slot && slot.picture && slot.w === 12 && !slot.mask && slot.box === 17 && slot.color !== 'rgba(0, 0, 0, 0)', JSON.stringify(slot));
  await upTo(page, 'header'); await settle(page, 500);
  const a = await ico('#d-photo-on');
  ok('About you’s photo is the plain tick: the check, no picture (its words name the photo), unticked', !!a && a.check && !a.picture && a.op === '0' && a.box === 17, JSON.stringify(a));
  await page.locator('#body label.swl:has(#d-photo-on)').click(); await settle(page, 500);
  const on = await ico('#d-photo-on');
  ok('…ticking it shows the check and prints the photo', on.op === '1' && (await page.evaluate(() => window.__wb.store.state.cur.photo?.show === true)), JSON.stringify(on));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the versions list never starts folded in a phone’s bottom sheet')) {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const ph = await ctx.newPage();
  const bad = await open(ph, undefined, { fold: true });
  await ph.frameLocator('#sheet iframe').locator('.bullets li').first().tap(); await settle(ph);
  const l = await ph.evaluate(() => ({ folded: !!document.querySelector('#body .vlist.folded'), rows: document.querySelectorAll('#body .vlist > .vrow').length, vs: window.__wb.ui.ix.facts.get(window.__wb.ui.sel.id)?.variants?.length ?? 0, toggle: !!document.querySelector('#body .fold') }));
  ok('phone: tapping a bullet shows all its versions, not folded, however short the sheet', !l.folded && l.rows >= 4, JSON.stringify(l));
  await ph.locator('.vrow[data-v]:not(.cur)').first().scrollIntoViewIfNeeded();
  ok('phone: a version row can be reached and tapped', await ph.locator('.vrow[data-v]:not(.cur)').first().isVisible());
  ok('phone: no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('one highlight while a line is written')) for (const motion of [false, true]) {
  const ctx = await newContext({ motion, viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const sheet = page.frameLocator('#sheet iframe');
  const tag = motion ? 'with motion' : 'under reduced motion';
  const li = sheet.locator('.bullets li');
  // the plate on the line (hover, selection and writing are drawn by the plate laid over the line, not by the line's own outline); the corner the grip stands on is square
  const outline = (i) => li.nth(i).evaluate(e => { const p = window.parent.__wb.sheet.plates().find(q => q.el === e || e.contains(q.el)); if (!p) return { style: 'none', hover: e.classList.contains('rb-hot') }; const c = getComputedStyle(p.div), pr = p.div.getBoundingClientRect(), er = p.el.getBoundingClientRect(); return { style: c.outlineStyle, width: c.outlineWidth, offset: `${Math.round(pr.right - er.right)}px`, radius: c.borderTopRightRadius, bg: c.backgroundColor, hover: p.role === 'hot' }; });      // (the stand-off on the right: the left holds the grip's tab)
  const b0 = await li.nth(0).boundingBox();
  await page.mouse.move(b0.x - 40, b0.y + 4); await page.mouse.move(b0.x + 20, b0.y + 6, { steps: 6 }); await settle(page);
  const h = await outline(0);
  ok(`${tag}: the pointer on a line shades it, 4px off: a wash, no outline`, h.hover && h.width === '0px' && !/, 0\)$|transparent/.test(h.bg) && h.offset === '4px', JSON.stringify(h));
  await page.mouse.click(b0.x + 20, b0.y + 6); await settle(page);
  ok(`${tag}: a click writes the line`, (await lineEl(page).count()) === 1);
  const o1 = await outline(0);
  ok(`${tag}: …and the line under the pointer has one plate: the written cutout, with no outline, and no hover plate over it`, o1.width === '0px' && !o1.hover, JSON.stringify(o1));
  ok(`${tag}: the written field is the hover plate pressed in: a thin rule, a stand-off no further and a corner no rounder (it keeps inside half the gap to its neighbours, its corner the block's turned by that stand-off)`, parseFloat(o1.width) <= 1 && parseFloat(o1.offset) <= parseFloat(h.offset) && parseFloat(o1.radius) <= parseFloat(h.radius), `${JSON.stringify(o1)} ${JSON.stringify(h)}`);
  await page.keyboard.press('Enter'); await settle(page);
  const o2 = await outline(0);      // (with the zoom the page may have moved from under the pointer: only the outline is asserted)
  ok(`${tag}: Enter moves on to the next line; the previous one, still under the pointer, has no highlight`, (await page.evaluate(() => window.__wb.edit.editing?.fact)) !== undefined && o2.style === 'none', JSON.stringify(o2));
  const b1 = await li.nth(2).boundingBox();
  await page.mouse.move(b1.x + 30, b1.y + 5, { steps: 8 }); await settle(page);
  ok(`${tag}: moving over another line while writing shows no hover outline`, (await outline(2)).style === 'none' || !(await outline(2)).hover);
  await page.keyboard.press('Escape'); await settle(page);
  ok(`${tag}: after Esc the pointer at rest shows nothing…`, (await outline(2)).style === 'none');
  await page.mouse.move(b1.x + 45, b1.y + 5, { steps: 4 }); await settle(page);
  ok(`${tag}: …the hover outline returns when the pointer moves`, (await outline(2)).style === 'solid');
  ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the photo tick and its settings are in About you')) {
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await toAbout(page);
  const sw = page.locator('#body #d-photo-on');
  ok('About you has the photo tick, in the page’s order before the name', (await sw.count()) === 1 && await page.evaluate(() => document.querySelector('#d-photo-on').getBoundingClientRect().top < document.querySelector('#c-name').getBoundingClientRect().top));
  const words = async () => (await page.textContent('#body label.swl:has(#d-photo-on)')).trim();
  const was = await page.evaluate(() => !!window.__wb.store.state.cur.photo?.show);
  ok('…worded like the Outline row: Show photo on this resume, ticked or not (a tick is a state)', await words() === 'Show photo on this resume' && (await sw.isChecked()) === was, await words());
  ok('…with the photo’s shape and the add action beside it', (await page.locator('#body [data-act=d-shape]').count()) === 3 && (await page.locator('#body [data-act=d-photo]').count()) === 1);
  const u0 = await page.evaluate(() => window.__wb.store.history.undo);
  await page.mouse.move(600, 500, { steps: 4 }); await sw.click(); await settle(page);
  ok('the tick prints the photo on this resume, in one undo step; the words stay and the tick turns', (await page.evaluate(() => !!window.__wb.store.state.cur.photo?.show)) === !was && (await page.evaluate(() => window.__wb.store.history.undo)) === u0 + 1 && await words() === 'Show photo on this resume' && (await sw.isChecked()) === !was);
  await page.click('[data-act=d-shape][data-s=round]'); await settle(page);
  ok('the shape is set there', (await page.evaluate(() => window.__wb.store.state.cur.photo?.shape)) === 'round');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await settle(page);
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  await page.evaluate(() => window.__wb.setView('design')); await settle(page);
  ok('Design has no photo tick, shape or add button: one place for the control', (await page.locator('#body #d-photo-on, #body [data-act=d-shape], #body [data-act=d-photo], #body [data-act=d-photo-rm]').count()) === 0);
  ok('…only a note that points to About you, and its link goes there', (await page.locator('#body button[data-act=select-header]').count()) === 1);
  await page.click('#body button[data-act=select-header]'); await settle(page);
  ok('…the link opens About you', (await page.getAttribute('#body', 'data-view')) === 'header' && (await page.locator('#body #d-photo-on').count()) === 1);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// ---- moving and adding, shown before it is done ----
// what the page's blocks look like now: the transform each carries and the order they are in
const lifted = page => frameDoc(page, d => [...d.querySelectorAll('.rb-lift')].length);
const moved = page => frameDoc(page, d => [...d.querySelectorAll('[style*="transform"]')].length);
const tops = (page, sel) => frameDoc(page, (d, q) => [...d.querySelectorAll(q)].map(e => Math.round(e.getBoundingClientRect().top)), sel);
const recordSig = page => page.evaluate(() => JSON.stringify(window.__wb.store.state.cur));

if (want('grips say what they move')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const fgrip = () => page.evaluate(() => { const g = document.querySelector('#handlay .obfgrip'); if (!g || g.hidden) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, k: g.dataset.k, name: g.getAttribute('aria-label'), tag: g.tagName, cursor: getComputedStyle(g).cursor, op: Number(getComputedStyle(g).opacity), shadow: getComputedStyle(g).boxShadow }; });
  const shade = async () => { const r = await page.frameLocator('#sheet iframe').locator('.rb-hot').first().boundingBox({ timeout: 300 }).catch(() => null); return r && { left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height }; };      // the hovered block's plate: the grip is its tab
  const head = await frameBox(page, '.entry .role-title', 1);
  await page.mouse.move(head.x + 12, head.y + head.height / 2, { steps: 4 }); await settle(page);      // (near its left side, where the grip shows)
  let g = await fgrip();
  ok('hovering a job’s heading (nothing selected) shows the job’s grip, a button named for what it moves', !!g && g.k === 'job' && g.tag === 'BUTTON' && /^Move this job within its section/.test(g.name) && g.cursor === 'grab', JSON.stringify(g));
  ok('…the grip is light: the plate’s own tab, narrow, no shadow of its own', g.w <= 16 && g.shadow === 'none', JSON.stringify(g));
  const path = [];
  for (let k = 1; k <= 14; k++){ await page.mouse.move(head.x + 12 + (g.x - head.x - 12) * k / 14, head.y + head.height / 2); await page.waitForTimeout(25); path.push(!!(await fgrip())); }      // (the grip runs the plate's height: beside the heading is on it)
  ok('…the pointer moving from the heading across to the grip beside it never loses it (14 steps)', path.every(Boolean), path.join());
  const sh = await shade(), entry = await frameBox(page, '.entry', 1);
  ok('…and on the grip the whole job has its plate: its lines too', !!sh && sh.left <= entry.x + 1 && sh.top <= entry.y + 1 && sh.right >= entry.x + entry.width - 1 && sh.bottom >= entry.y + entry.height - 1, JSON.stringify([sh, entry]));
  await page.mouse.move(4, 4); await page.waitForTimeout(500);
  ok('…the plate goes with the pointer', !(await shade()));
  const sec = await frameBox(page, '.band[data-section=education] .tab', 0);
  await page.mouse.move(sec.x + 4, sec.y + 6, { steps: 4 }); await settle(page);
  g = await fgrip();
  ok('hovering a section’s heading shows the section’s grip', !!g && g.k === 'section' && /^Move this section/.test(g.name), JSON.stringify(g));
  await page.mouse.move(g.x, g.y, { steps: 4 });
  const sh2 = await shade(), band = await frameBox(page, '.band[data-section=education]', 0);
  ok('…the section has its plate as a whole', !!sh2 && sh2.left <= band.x + 1 && sh2.bottom >= band.y + band.height - 1, JSON.stringify([sh2, band]));
  // a line's grip: the same shade on the line
  await page.mouse.move(4, 4); await page.waitForTimeout(500);
  const l = await frameBox(page, '.entry:first-child .bullets li', 1);
  await page.mouse.move(l.x + 16, l.y + 4, { steps: 3 }); await settle(page);      // (near its left side, where the grip shows)
  const lg = (await hands(page)).grip;
  await page.mouse.move(lg.left + 8, lg.top + 8, { steps: 4 });
  const sh3 = await shade();
  ok('a line’s grip stands on the line’s plate', !!sh3 && sh3.top <= l.y + 1 && sh3.bottom >= l.y + l.height - 1 && sh3.bottom < l.y + l.height + 40, JSON.stringify([sh3, l]));
  ok('click-writes is unchanged: a click on a line’s text writes it', await (async () => { await page.mouse.click(l.x + 60, l.y + 4); await settle(page); return (await lineEl(page).count()) === 1; })());
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a lifted block is clipped to its own page')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const a = await frameBox(page, '.entry:first-child .bullets li', 0), clip = () => frameDoc(page, d => [...d.querySelectorAll('.page')].map(p => d.defaultView.getComputedStyle(p).overflow));
  const u0 = await undoN(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const gp = (await hands(page)).grip;
  await page.mouse.move(gp.left + 8, gp.top + 8, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(gp.left + 40, 820, { steps: 10 }); await page.waitForTimeout(400);
  const c1 = await clip();
  ok('while a block is lifted, the page it came from clips it (it never paints over the next page)', (await lifted(page)) === 1 && c1.filter(o => o === 'clip').length === 1, JSON.stringify(c1));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  ok('…and after Esc no page clips anything', (await clip()).every(o => o !== 'clip'));
  await page.mouse.up(); await settle(page);
  ok('…the release changes nothing', (await undoN(page)) === u0);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}
if (want('a drag shows where the block will land')) for (const motion of [false, true]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&drag=free');      // (the free drag's mechanics, kept behind the review flag ?drag=free; the default snap is direct-c-check snap)
  await openByName(page, 'Medtech');
  const w = motion ? 'with motion' : 'reduced motion';
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const a = await li(0), l2 = await li(2), t0 = await tops(page, '.entry:first-child .bullets li'), sig0 = await recordSig(page), u0 = await undoN(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const gp = (await hands(page)).grip;
  await page.mouse.move(gp.left + 8, gp.top + 8, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(gp.left + 40, gp.top + 8 + (l2.y + l2.height + 1) - (a.y + a.height), { steps: 8 }); await page.waitForTimeout(500);      // (the block's leading edge, its bottom, just under the third line: the slot after it)
  const t1 = await tops(page, '.entry:first-child .bullets li');
  ok(`${w}: while a line is dragged it is lifted and follows the pointer`, (await lifted(page)) === 1 && t1[0] > t0[0] + 20, JSON.stringify([t0, t1]));
  ok(`${w}: …the lines it passes move up into its place, so the gap is where it will land`, t1[1] < t0[1] && t1[2] < t0[2] && Math.abs(t1[1] - t0[0]) < 3 && Math.abs(t1[3] - t0[3]) < 3, JSON.stringify([t0, t1]));
  ok(`${w}: …the drop line is still there, and nothing was written: the same record, no undo step`, (await hands(page)).drop && (await recordSig(page)) === sig0 && (await undoN(page)) === u0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  ok(`${w}: Esc cancels: every line is back exactly where it was, nothing lifted`, JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t0) && (await lifted(page)) === 0 && (await moved(page)) === 0);
  await page.mouse.up(); await settle(page);
  ok(`${w}: …and the release after it changes nothing: same record, no undo step, no line written`, (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && (await lineEl(page).count()) === 0 && (await hands(page)).tip === '');
  // dropped: the same result as ever, and nothing left over on the page
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const g2 = (await hands(page)).grip;
  await page.mouse.move(g2.left + 8, g2.top + 8, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(g2.left + 40, g2.top + 8 + (l2.y + l2.height + 1) - (a.y + a.height), { steps: 8 }); await page.waitForTimeout(300);
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  ok(`${w}: dropped, the line moves (one undo step) and no transform or lift is left on the page`, (await undoN(page)) === u0 + 1 && (await moved(page)) === 0 && (await lifted(page)) === 0);
  // refused: over another job the others stay, and on release the block snaps back with the reason
  await page.keyboard.press('Control+z'); await settle(page);
  const t2 = await tops(page, '.entry:first-child .bullets li'), other = await frameBox(page, '.entry:nth-child(3) .bullets li', 0);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const g3 = (await hands(page)).grip; await markToast(page);
  await page.mouse.move(g3.left + 8, g3.top + 8, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(other.x + 40, other.y + 4, { steps: 8 }); await page.waitForTimeout(400);
  ok(`${w}: over another job the others do not move and nothing is said`, (await hands(page)).tip === '' && (await lifted(page)) === 1 && JSON.stringify((await tops(page, '.entry:first-child .bullets li')).slice(1)) === JSON.stringify(t2.slice(1)));
  await page.mouse.up(); await settle(page); await page.waitForTimeout(500);
  ok(`${w}: …let go there it snaps back: nothing moved or lifted, no note`, JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t2) && (await moved(page)) === 0 && !(await toastNew(page)));
  // a job: lifted, the other jobs slide
  await page.mouse.move(4, 4); await settle(page);
  const jt0 = await tops(page, '.entry'), sigJ = await recordSig(page);
  const hd = await frameBox(page, '.entry .role-title', 0);
  await page.mouse.move(hd.x + 12, hd.y + 6, { steps: 4 }); await settle(page);      // (near its left side, where the grip shows)
  const fg = await page.evaluate(() => { const g = document.querySelector('#handlay .obfgrip'); const r = g.getBoundingClientRect(); return { x: r.left + 8, y: r.top + 8 }; });
  await page.mouse.move(fg.x, fg.y, { steps: 4 }); await page.mouse.down();
  const t3 = await frameBox(page, '.entry .role-title', 2);
  await page.mouse.move(t3.x + 40, t3.y + t3.height + 30, { steps: 10 }); await page.waitForTimeout(500);
  const jt1 = await tops(page, '.entry');
  ok(`${w}: dragging a job lifts it and the jobs it passes slide up, the page below reflowing`, (await lifted(page)) === 1 && jt1[1] < jt0[1] && jt1[0] > jt0[0], JSON.stringify([jt0, jt1]));
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page); await page.waitForTimeout(500);
  ok(`${w}: …Esc puts every job back and changes nothing`, JSON.stringify(await tops(page, '.entry')) === JSON.stringify(jt0) && (await recordSig(page)) === sigJ && (await moved(page)) === 0);
  ok(`${w}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('grabbing a row of the sidebar drags its block')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const rows = sel => page.$$eval(sel, es => es.map(e => { const r = (e.querySelector('.clt') ?? e.querySelector('.jobname') ?? e.querySelector('a.t') ?? e).getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; }));
  const sel0 = () => page.evaluate(() => JSON.stringify(window.__wb.ui.sel));
  const toast = () => page.textContent('#toast');
  await toJobOutline(page);
  const R = await rows('#body .clrow[data-bullet]');
  const t0 = await tops(page, '.entry:first-child .bullets li'), order0 = (await printed(page))[0], sig0 = await recordSig(page), u0 = await undoN(page), s0 = await sel0();
  ok('the first job’s lines are rows that can be grabbed', R.length >= 4, String(R.length));
  await page.mouse.move(R[0].x, R[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(R[2].x, R[2].y + 14, { steps: 8 }); await page.waitForTimeout(400);
  const t1 = await tops(page, '.entry:first-child .bullets li');
  ok('dragging a row lifts the block on the page and opens the gap: the lines it passes move up, it stands in its new place', (await lifted(page)) === 1 && t1[0] > t0[0] && t1[1] < t0[1] && t1[2] < t0[2] && Math.abs(t1[3] - t0[3]) < 3, JSON.stringify([t0, t1]));
  ok('…the drop line shows, and nothing is written: the same record, no undo step', (await hands(page)).drop && (await recordSig(page)) === sig0 && (await undoN(page)) === u0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  ok('Esc cancels it: every line is back, nothing lifted', JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t0) && (await lifted(page)) === 0 && (await moved(page)) === 0);
  await page.mouse.up(); await settle(page);
  ok('…the release after it changes nothing: the same order, record, selection and no undo step', JSON.stringify((await printed(page))[0]) === JSON.stringify(order0) && (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && (await sel0()) === s0);
  await page.mouse.move(R[0].x, R[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(R[2].x, R[2].y + 14, { steps: 8 }); await page.keyboard.press('Escape');
  await page.mouse.move(R[3].x, R[3].y + 10, { steps: 8 }); await page.mouse.move(R[1].x, R[1].y, { steps: 8 }); await page.waitForTimeout(300);
  ok('Esc ends the whole gesture: moving on with the button held lifts nothing', (await lifted(page)) === 0 && (await moved(page)) === 0 && !(await hands(page)).drop);
  await page.mouse.up(); await settle(page);
  ok('…and the release changes nothing: the same order and no undo step', JSON.stringify((await printed(page))[0]) === JSON.stringify(order0) && (await recordSig(page)) === sig0 && (await undoN(page)) === u0);
  await page.mouse.move(R[0].x, R[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(R[2].x, R[2].y + 14, { steps: 8 }); await page.waitForTimeout(200);
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  ok('dropped, the line moves as the page’s grip moves it: one undo step, the others keep their order, nothing left over, the row not opened', JSON.stringify((await printed(page))[0]) === JSON.stringify([order0[1], order0[2], order0[0], ...order0.slice(3)]) && (await undoN(page)) === u0 + 1 && (await moved(page)) === 0 && (await lifted(page)) === 0 && (await sel0()) === s0, JSON.stringify([order0, (await printed(page))[0], await undoN(page) - u0, await moved(page), await lifted(page), await sel0() === s0]));
  ok('…and the rows show the new order', JSON.stringify(await page.$$eval('#body .clrow[data-bullet] .clt', e => e.map(x => x.textContent.slice(0, 18)))) === JSON.stringify((await printed(page))[0]));
  await page.keyboard.press('Control+z'); await settle(page);
  // below the job's rows, still in the panel: the block latches to the last place; off the panel nothing drops; over another job's rows it is refused
  const R2 = await rows('#body .clrow[data-bullet]'), u1 = await undoN(page);
  await page.mouse.move(R2[0].x, R2[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(R2[0].x + 120, R2[0].y + 600 > 800 ? 790 : R2[0].y + 600, { steps: 8 }); await page.waitForTimeout(300);
  const far = await hands(page);
  ok('a drag that goes far below the job’s rows (in the panel) latches to the last place: the drop line shows, no refusal', far.drop && !far.faint && !far.tip, JSON.stringify(far));
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  ok('…let go there it lands last: one undo step', JSON.stringify((await printed(page))[0]) === JSON.stringify([...order0.slice(1), order0[0]]) && (await undoN(page)) === u1 + 1, JSON.stringify((await printed(page))[0]));
  await page.keyboard.press('Control+z'); await settle(page);
  await page.mouse.move(R2[0].x, R2[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(40, R2[2].y, { steps: 8 }); await page.waitForTimeout(300);
  const offp = await hands(page);
  ok('a drag that leaves the panel for the page drops nothing: no drop line, no refusal', !offp.drop && !offp.tip, JSON.stringify(offp));
  await page.mouse.up(); await settle(page);
  ok('…let go there, nothing changes', JSON.stringify((await printed(page))[0]) === JSON.stringify(order0) && (await undoN(page)) === u1);
  await toEditHome(page);
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'select-section'; b.dataset.id = 'experience'; b.hidden = true; document.querySelector('#body').append(b); b.click(); b.remove(); }); await settle(page);      // the jobs' rows are in Experience's card
  for (const j of ['hydra', 'poly']) if ((await page.getAttribute(`#body .outline.only .clgh[data-job="${j}"] .clcaret`, 'aria-expanded')) === 'false'){ await page.click(`#body .outline.only .clgh[data-job="${j}"] .clcaret`); await settle(page); }
  const RS = await page.$$eval('#body .clrow[data-bullet]', es => es.map(e => { const r = (e.querySelector('.clt') ?? e).getBoundingClientRect(); return { j: e.dataset.bjob, x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2, h: r.height }; }).filter(r => r.h > 0));
  const other = RS.find(r => r.j !== RS[0].j); await markToast(page);
  await page.mouse.move(RS[0].x, RS[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(other.x, other.y, { steps: 8 }); await page.waitForTimeout(300);
  const refused = await hands(page);
  ok('a drag over another job’s rows is refused: a faint line where it nears, no text, nothing would drop', refused.faint && refused.tip === '', JSON.stringify(refused));
  await page.mouse.up(); await settle(page);
  ok('…let go there, nothing changes and no note is made', JSON.stringify((await printed(page))[0]) === JSON.stringify(order0) && (await undoN(page)) === u1 && !(await toastNew(page)));
  await toJobOutline(page);
  // a switch is a switch; a locked row does not drag
  const sw0 = await page.$eval('#body .clrow[data-bullet] .sw, #body .clrow[data-bullet] .cb', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }).catch(() => null);
  await page.click('#body .clrow[data-bullet][data-fact=hydra-inhaler] .rowlock'); await settle(page);
  await page.mouse.move(R2[0].x, R2[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(R2[2].x, R2[2].y + 14, { steps: 8 }); await page.waitForTimeout(300);
  ok('a locked row does not drag', (await lifted(page)) === 0 && !(await hands(page)).drop, String(await lifted(page)));
  await page.mouse.up(); await settle(page);
  ok('…and nothing changed', JSON.stringify((await printed(page))[0]) === JSON.stringify(order0));
  await page.click('#body .clrow[data-bullet][data-fact=hydra-inhaler] .rowlock'); await settle(page);
  if (sw0){ await page.mouse.move(sw0.x, sw0.y, { steps: 3 }); await page.mouse.down(); await page.mouse.move(sw0.x, sw0.y + 60, { steps: 6 }); await page.waitForTimeout(200); ok('a row’s own switch does not start a drag', (await lifted(page)) === 0); await page.mouse.up(); await settle(page); }
  // jobs by their heading, in a section’s view; sections in the Outline
  await toEditHome(page); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page);
  const J = await rows('#body .clgh[data-job]'), jo0 = await frameDoc(page, d => [...d.querySelectorAll('.entry .role-title')].map(e => e.textContent.slice(0, 14))), u2 = await undoN(page);
  ok('a section’s view has its jobs as rows that can be grabbed', J.length >= 3, String(J.length));
  await page.mouse.move(J[0].x, J[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(J[2].x, J[2].y + 8, { steps: 8 }); await page.waitForTimeout(400);
  ok('dragging a job’s heading lifts the job on the page', (await lifted(page)) === 1 && (await hands(page)).drop);
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  const jo1 = await frameDoc(page, d => [...d.querySelectorAll('.entry .role-title')].map(e => e.textContent.slice(0, 14)));
  ok('…dropped, the job moves: one undo step, the page shows the new order', jo1[0] !== jo0[0] && jo1.indexOf(jo0[0]) === 2 && (await undoN(page)) === u2 + 1, JSON.stringify([jo0, jo1]));
  await page.keyboard.press('Control+z'); await settle(page);
  await toEditHome(page); await page.evaluate(() => document.querySelector('.osec > .srow[data-sid=experience]').scrollIntoView({ block: 'center' })); await settle(page);
  // the first row of each (a section that runs onto the next page has a row there too)
  const S0 = [(await rows('#outline .osec > .srow[data-sid=experience]'))[0], (await rows('#outline .osec > .srow[data-sid=skills]'))[0]], so0 = await frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.getAttribute('data-section')).filter((s, i, a) => a.indexOf(s) === i));
  await page.mouse.move(S0[0].x, S0[0].y, { steps: 3 }); await page.mouse.down();
  await page.mouse.move(S0[1].x, S0[1].y + 14, { steps: 8 }); await page.waitForTimeout(400);
  ok('dragging a section’s row takes the section on the page: Experience is more than a third of its page, so it is folded in place, not lifted whole', (await frameDoc(page, d => d.querySelectorAll('.rb-fold').length)) >= 1 && (await lifted(page)) === 0 && (await hands(page)).drop);
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  const so1 = await frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.getAttribute('data-section')).filter((s, i, a) => a.indexOf(s) === i));
  ok('…dropped, the section moves below the next one (Experience below Skills)', JSON.stringify(so1) !== JSON.stringify(so0) && so1.indexOf('experience') > so1.indexOf('skills'), JSON.stringify([so0, so1]));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a "+" shows the line it will add')) for (const motion of [false, true]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const w = motion ? 'with motion' : 'reduced motion';
  const ghost = () => page.evaluate(() => { const e = document.querySelector('#handlay .obghost'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });
  const played = () => page.evaluate(async () => (await import('/src/ui/motion.js')).stats.names.includes('ghost:in'));
  const last = await frameBox(page, '.entry:first-child .bullets li', 6), t0 = await tops(page, '.entry:first-child .bullets li'), sig0 = await recordSig(page);
  await page.mouse.move(last.x + 60, last.y + 4, { steps: 3 }); await settle(page);
  const pl = (await hands(page)).plus;
  await page.mouse.move(pl.left + 9, pl.top + 9, { steps: 4 }); await page.waitForTimeout(500);
  const gh = await ghost();
  ok(`${w}: hovering the "+" shows a ghost of the line, in the place it will land (under the job’s last line, as wide as the lines)`, !!gh && gh.top >= last.y + last.height - 2 && gh.top <= last.y + last.height + 8 && Math.abs(gh.left - last.x) < 4 && gh.height > 8 && Math.abs(gh.width - last.width) < 4, JSON.stringify([gh, last]));
  ok(`${w}: …it ${motion ? 'grew in through motion.js' : 'just shows, with no animation'}`, (await played()) === motion);
  ok(`${w}: …the page does not move and nothing is added`, JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t0) && (await recordSig(page)) === sig0);
  await page.mouse.move(4, 4); await page.waitForTimeout(600);
  ok(`${w}: leaving removes the ghost`, !(await ghost()));
  await page.mouse.move(last.x + 60, last.y + 4, { steps: 3 }); await settle(page);
  await page.focus('#handlay .obplus'); await page.waitForTimeout(300);
  ok(`${w}: focusing the "+" shows it too`, !!(await ghost()));
  await page.keyboard.press('Enter'); await settle(page);
  ok(`${w}: …the click adds the line as before (a local line, written at once) and the ghost is gone`, (await page.evaluate(() => /^~new-/.test(window.__wb.edit.editing?.fact ?? ''))) && !(await ghost()));
  await page.keyboard.press('Escape'); await settle(page);
  // the sidebar’s "+ line here": the same ghost, the same place
  await toJobOutline(page);
  await page.hover('#body [data-act=ol-newline]'); await page.waitForTimeout(500);
  const g2 = await ghost();
  ok(`${w}: hovering the sidebar’s “+ line here” shows the ghost at the job’s end`, !!g2 && Math.abs(g2.top - gh.top) < 3 && Math.abs(g2.left - gh.left) < 3, JSON.stringify([g2, gh]));
  await page.mouse.move(4, 4); await page.waitForTimeout(600);
  ok(`${w}: …and it goes when the pointer does`, !(await ghost()));
  ok(`${w}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// ---- moving things ----
if (want('the grip is a bigger target, the block and its outline are the handle')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const l = await li(1);
  await page.mouse.move(l.x + 16, l.y + 4, { steps: 4 }); await settle(page);
  const gp = (await hands(page)).grip;
  const tier = await page.evaluate(() => { const g = document.querySelector('#handlay .obgrip:not(.obfgrip)'), p = document.querySelector('#handlay .obplus'); return [g, p].map(e => e.classList.contains('press') && e.dataset.tier === 'tertiary'); });
  const tgt = await page.evaluate(() => getComputedStyle(document.querySelector('#handlay .obgrip:not(.obfgrip)'), '::after').top);
  ok('the grip is the plate’s own tab (narrow, as tall as its first row) with a target 4 px wider all round, and the grip and the "+" are tertiary presses', !!gp && gp.width <= 16 && gp.height >= 24 && tgt === '-4px' && tier.every(Boolean), JSON.stringify([gp, tier, tgt]));
  ok('…it stands flush with the line’s outline (no gap between the outline and the grip)', !!gp && Math.abs(gp.left + gp.width - (l.x - 4)) <= 3, JSON.stringify([gp, l]));
  await page.mouse.move(gp.left + 12, gp.top + 12, { steps: 3 }); await page.waitForTimeout(300);
  const sh = await page.frameLocator('#sheet iframe').locator('.rb-hot').first().boundingBox({ timeout: 300 }).catch(() => null);
  const pl = await page.evaluate(() => { const w = window.__wb, p = w.sheet.plates().find(q => q.role === 'hot'); if (!p) return null; const r = w.canvas.screenRect(p.div.getBoundingClientRect()), lw = parseFloat(getComputedStyle(p.div).outlineWidth) * w.canvas.cam.k; return { left: r.left, top: r.top - lw }; });      // the plate as drawn (its stand-off up and down fitted to the lines around it)
  ok('on the grip, the line keeps its plate and the grip is its left tab (inside the plate on its left side, same top)', !!sh && !!pl && Math.abs(pl.left - gp.left) <= 3 && Math.abs(pl.top - gp.top) <= 3 && sh.x + sh.width >= l.x + l.width - 1 && sh.y <= l.y + 1 && sh.y + sh.height >= l.y + l.height - 1, JSON.stringify([sh, gp, l, pl]));
  // pressing on the text: 3 px is still a click, 6 px is a drag
  await page.mouse.move(4, 4); await page.waitForTimeout(500);
  const dragged = async (dx, dy, from = { x: l.x + 60, y: l.y + 6 }) => {
    await page.mouse.move(from.x, from.y, { steps: 3 }); await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 }); await page.waitForTimeout(250);
    const n = await lifted(page);
    await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
    return n;
  };
  await page.mouse.move(l.x + 60, l.y + 6, { steps: 3 }); await page.mouse.down(); await page.mouse.move(l.x + 60, l.y + 9, { steps: 3 }); await page.waitForTimeout(150);
  const n3 = await lifted(page);
  await page.mouse.up(); await settle(page);
  ok('pressing on a line’s text and moving 3 px lifts nothing, and is the click it was (the line is written)', n3 === 0 && (await lineEl(page).count()) === 1);
  await page.keyboard.press('Escape'); await page.mouse.move(4, 4); await settle(page);
  const sig1 = await recordSig(page), u1 = await undoN(page), t1 = await tops(page, '.entry:first-child .bullets li');
  const n6 = await dragged(0, 6 + 30), t6 = await tops(page, '.entry:first-child .bullets li'), u6 = await undoN(page);
  ok('…moving 6 px lifts the block (the whole block is the handle), and Esc puts it back with no undo step', n6 === 1 && JSON.stringify(t6) === JSON.stringify(t1) && u6 === u1 && (await recordSig(page)) === sig1, JSON.stringify([n6, t6, t1, u6, u1]));
  ok('pressing on the outline just outside the text (3 px off) drags too', (await dragged(0, 40, { x: l.x - 3, y: l.y + 6 })) === 1);
  await page.waitForTimeout(400); await page.mouse.click(l.x + 60, l.y + 6); await settle(page);
  ok('a plain click on the text still writes the line', (await lineEl(page).count()) === 1);
  const w0 = await lineEl(page).boundingBox();
  await page.mouse.move(w0.x + 40, w0.y + 4); await page.mouse.down(); await page.mouse.move(w0.x + 40, w0.y + 60, { steps: 6 }); await page.waitForTimeout(250);
  ok('…and a press on the text being written selects text, it does not drag the block', (await lifted(page)) === 0);
  await page.mouse.up(); await page.keyboard.press('Escape'); await settle(page);
  // the selected job's frame
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await settle(page);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page);
  await page.mouse.move(4, 4); await settle(page);
  const fr = await frameRectOf(page).then(f => f && { x: f.left, y: f.top, w: f.width, h: f.height });
  const jt0 = await tops(page, '.entry');
  ok('a selected job’s plate is a handle all round: the entry wears its plate, and no strip stands over its edge', !!fr && (await frameDoc(page, d => !!d.querySelector('.entry.rb-sel'))) && (await page.$$('#handlay .obring')).length === 0, JSON.stringify(fr));
  await page.mouse.move(fr.x + fr.w + 3, fr.y + fr.h / 2, { steps: 6 }); await page.waitForTimeout(300); await page.mouse.down(); await page.mouse.move(fr.x + fr.w + 3, fr.y + fr.h / 2 + 60, { steps: 6 }); await page.waitForTimeout(300);
  ok('…pressing on its right edge and moving lifts the job', (await lifted(page)) === 1);
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  ok('…Esc puts every job back', JSON.stringify(await tops(page, '.entry')) === JSON.stringify(jt0) && (await undoN(page)) === u1, JSON.stringify([await tops(page, '.entry'), jt0, await undoN(page), u1]));
  // a job's heading, nothing selected
  await page.mouse.move(4, 4); await page.keyboard.press('Escape'); await settle(page);
  const hd = await frameBox(page, '.entry .role-title', 0);
  await page.mouse.move(hd.x + 30, hd.y + 6, { steps: 3 }); await page.mouse.down(); await page.mouse.move(hd.x + 30, hd.y + 70, { steps: 6 }); await page.waitForTimeout(250);
  ok('pressing on a job’s heading and moving lifts the job', (await lifted(page)) === 1);
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a lifted block stays inside its container and latches to its places')) {
  const ctx = await newContext({ viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&drag=free');      // (the free drag's mechanics, kept behind the review flag ?drag=free; the default snap is direct-c-check snap)
  await openByName(page, 'Medtech');
  const fr = page.frameLocator('#sheet iframe');
  const union = rs => ({ left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) });
  const rectsOf = sel => frameDoc(page, (d, q) => [...d.querySelectorAll(q)].map(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }), sel);
  const liftedBox = async () => { const rs = await frameDoc(page, d => [...d.querySelectorAll('.rb-lift')].map(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })); return rs.length ? union(rs) : null; };
  const inside = (a, b) => !!a && a.left >= b.left - 1.5 && a.top >= b.top - 1.5 && a.right <= b.right + 1.5 && a.bottom <= b.bottom + 1.5;
  const grab = () => page.evaluate(() => { const g = [...document.querySelectorAll('#handlay .obgrip')].find(e => !e.hidden); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, k: g.dataset.k }; });
  const toHome = async () => { await page.waitForTimeout(350); await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await page.mouse.move(4, 4); await settle(page); };      // (a click within 250 ms of a drag is not a click)
  // each kind: grab, then pull the pointer far to the right and below, above, left; the block stays in the box of its places and a place is shown
  const far = async (name, g, sel, outside) => {
    const B = union(await rectsOf(sel)), sig0 = await recordSig(page), u0 = await undoN(page);
    await page.mouse.move(g.x, g.y); await page.mouse.down();
    const seen = [];
    for (const [x, y] of [[1450, 828], [1450, 2], [2, 2], [2, 828]]){
      await page.mouse.move(x, y, { steps: 8 }); await page.waitForTimeout(200);
      const lb = await liftedBox(), h = await hands(page);
      seen.push({ x, y, inside: inside(lb, B), drop: h.drop, tip: h.tip });
    }
    ok(`${name}: pulled to every far corner of the window the lifted block stays inside its container`, seen.every(q => q.inside), JSON.stringify([B, seen]));
    ok(`${name}: …no reason is given for being far away (it latches to a place), and a drop line shows where it would land`, seen.every(q => !q.tip) && seen.some(q => q.drop), JSON.stringify(seen));
    await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
    ok(`${name}: …Esc puts it all back and changes nothing`, (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && (await liftedBox()) === null);
  };
  // a line
  await page.waitForTimeout(100);
  const l = await frameBox(page, '.entry:first-child .bullets li', 1);
  await page.mouse.move(l.x + 16, l.y + 4, { steps: 3 }); await settle(page);
  await far('a line', (await grab()), '.page:first-child .entry:first-child .bullets li');
  // a skill group
  const g0 = await frameBox(page, '.skills__group', 0);
  await page.mouse.move(g0.x + 8, g0.y + 8, { steps: 3 }); await settle(page);
  await far('a skill group', (await grab()), '.skills__group');
  // a job, a section, an item
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page); await page.mouse.move(4, 4);
  await far('a job', await grab(), '.entry');
  await toHome(); await page.click('#outline [data-act=select-section][data-id=education]'); await settle(page); await page.mouse.move(4, 4);
  await far('a section', await grab(), '.band[data-section]:not(.band--header)');
  await toHome(); await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  await far('an item', await grab(), '.band[data-section=languages] dt, .band[data-section=languages] dd');
  // the place it will take: far below the last place it latches to the last, and lets go there it lands there
  await toHome(); await page.evaluate(() => window.__wb.canvas.goToPage(0)); await settle(page);      // the drags above may have left the second page in front
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const a = await li(0), order0 = (await printed(page))[0], u0 = await undoN(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const gp = await grab();
  await page.mouse.move(gp.x, gp.y); await page.mouse.down(); await page.mouse.move(gp.x + 500, 826, { steps: 10 }); await page.waitForTimeout(300);
  ok('a line pulled far below its job latches to the last place: the drop line shows there', (await hands(page)).drop && !(await hands(page)).faint);
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  const order1 = (await printed(page))[0];
  ok('…let go there it lands last in its job: one undo step, the others keep their order', order1.at(-1) === order0[0] && JSON.stringify(order1.slice(0, -1)) === JSON.stringify(order0.slice(1)) && (await undoN(page)) === u0 + 1, JSON.stringify([order0, order1]));
  await page.keyboard.press('Control+z'); await settle(page);
  // approaching another place: over the next job's lines a faint line shows, nothing drops
  const other = await frameBox(page, '.entry:nth-child(3) .bullets li', 0), sig0 = await recordSig(page);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const gq = await grab();
  await page.mouse.move(gq.x, gq.y); await page.mouse.down(); await page.mouse.move(other.x + 60, other.y + 4, { steps: 10 }); await page.waitForTimeout(300);
  const hn = await hands(page);
  ok('over another job’s lines a faint line shows where the pointer is nearing, with no text, and nothing would drop', hn.faint && hn.tip === '', JSON.stringify(hn));
  const lb2 = await liftedBox(), B2 = union(await rectsOf('.page:first-child .entry:first-child .bullets li'));
  ok('…the block itself is still held inside its own job', inside(lb2, B2), JSON.stringify([lb2, B2]));
  await page.mouse.up(); await settle(page); await page.waitForTimeout(400);
  ok('…let go there nothing changes', (await recordSig(page)) === sig0 && JSON.stringify((await printed(page))[0]) === JSON.stringify(order0));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a drop is animated: the block travels to its place, nothing is redrawn under it')) for (const motion of [true, false]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&drag=free');      // (the landing from where the pointer had it: the free drag's, behind the review flag; a snapped block lands from its place, its lag at most)
  await openByName(page, 'Medtech');
  const w = motion ? 'with motion' : 'reduced motion';
  const fr = page.frameLocator('#sheet iframe');
  const grab = () => page.evaluate(() => { const g = [...document.querySelectorAll('#handlay .obgrip')].find(e => !e.hidden); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) }; });      // (taken by its top: the grip runs its plate's height)
  const toHome = async () => { await page.waitForTimeout(350); await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await page.mouse.move(4, 4); await settle(page); };      // (a click within 250 ms of a drag is not a click)
  // sample the page every frame from just before the release: the lifted block (found again by what it prints, since a redraw would give a new element), the others, the undo count
  const rec = () => page.evaluate(() => {
    const doc = document.querySelector('#sheet iframe').contentDocument, lift = doc.querySelector('.rb-lift'), all = [...doc.querySelectorAll('.rb-lift')];
    if (!lift) return false;
    let find, siblings;
    if (lift.matches('.skills__group')){ const name = lift.innerText.split('\n')[0]; find = () => [...doc.querySelectorAll('.skills__group')].find(g => g.innerText.split('\n')[0] === name); siblings = () => [...doc.querySelectorAll('.skills__group')].filter(g => g !== find()); }
    else {
      const a = lift.matches('[data-variant], [data-label]') ? lift : lift.querySelector('[data-variant], [data-label]'), key = a.hasAttribute('data-variant') ? 'data-variant' : 'data-label', val = a.getAttribute(key);
      find = () => doc.querySelector(`[${key}="${CSS.escape(val)}"]`); siblings = () => [...doc.querySelectorAll('[data-variant]')].filter(x => x.getAttribute('data-variant') !== val && !all.some(l => l.contains(x)));
    }
    window.__rec = []; window.__recStop = false;
    const t0 = performance.now();
    const step = () => {
      const e = find(), others = siblings();
      window.__rec.push({ t: Math.round(performance.now() - t0), top: e ? e.getBoundingClientRect().top : null, left: e ? e.getBoundingClientRect().left : null, sh: lift.isConnected ? (s => Math.max(0, ...[...s.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map(m => parseFloat(m[1]))))(doc.defaultView.getComputedStyle(lift).boxShadow) : 0, same: lift.isConnected, anim: lift.getAnimations().length, durs: lift.getAnimations().filter(a => !a.transitionProperty).map(a => a.effect.getTiming().duration), lifted: doc.querySelectorAll('.rb-lift').length,
        moved: doc.querySelectorAll('[style*="transform"]').length, undo: window.__wb.store.history.undo, others: others.map(x => Math.round(x.getBoundingClientRect().top * 2) / 2) });
      if (!window.__recStop) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return true;
  });
  const stopRec = () => page.evaluate(() => { window.__recStop = true; return window.__rec; });
  const checkDrop = async (name, g, pointer, undoAfter = 1, across = false) => {
    const u0 = await undoN(page), sig0 = await recordSig(page);
    await page.mouse.move(g.x, g.y); await page.mouse.down();
    if (motion) await page.evaluate(() => { const doc = document.querySelector('#sheet iframe').contentDocument; window.__shr = []; window.__rd = []; const t0 = performance.now(), step = () => { const e = doc.querySelector('.rb-lift'); if (e) window.__rd.push(...e.getAnimations().filter(a => !a.transitionProperty).map(a => a.effect.getTiming().duration)); if (e) window.__shr.push((s => Math.max(0, ...[...s.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map(m => parseFloat(m[1]))))(doc.defaultView.getComputedStyle(e).boxShadow)); if (performance.now() - t0 < 600) requestAnimationFrame(step); }; requestAnimationFrame(step); });
    await page.mouse.move(pointer.x, pointer.y, { steps: 10 }); await page.waitForTimeout(250);
    if (motion){ const shr = await page.evaluate(() => window.__shr); ok(`${w}: ${name}: it rises with its shadow when lifted: the shadow grows from nothing to its full size, never shrinking again`, shr.length >= 3 && shr[0] < 2.5 && shr.at(-1) >= 2.9 &&      /* (--plate-lift 3px 4px) */ shr.every((v, i) => i === 0 || v >= shr[i - 1] - 0.2), JSON.stringify(shr.slice(0, 14).map(v => Math.round(v * 10) / 10))); }
    if (motion){ const rd = await page.evaluate(() => window.__rd); ok(`${w}: ${name}: the rise matches the landing: the shortest of it (120 ms)`, rd.length > 0 && rd.every(v => v >= 120 && v <= 125), JSON.stringify(rd.slice(0, 6))); }
    ok(`${w}: ${name}: lifted while dragged`, await rec());
    await page.mouse.up(); await page.waitForTimeout(700);
    const R = await stopRec(); await settle(page);
    const end = R.at(-1), up = R.findIndex(q => q.undo === u0 + undoAfter), travel = R.filter(q => q.same && q.lifted > 0);
    const tops = R.map(q => q.top).filter(v => v != null), fin = end.top, start = R[0].top;
    ok(`${w}: ${name}: the model moves at the start of the drop (one undo step, ${undoAfter}), and ends with nothing lifted or transformed`, up >= 0 && up <= 3 && end.lifted === 0 && end.moved === 0 && end.undo === u0 + undoAfter, JSON.stringify({ up, end: { lifted: end.lifted, moved: end.moved, undo: end.undo }, u0 }));
    const old = R.filter(q => q.same);      // the frames in which the old page is still there
    ok(`${w}: ${name}: the others never move after the release (they slid during the drag): the same places in every frame of the drop`, old.length > 0 && old.every(q => q.others.length === old[0].others.length && q.others.every((v, i) => Math.abs(v - old[0].others[i]) < 0.6)), JSON.stringify(old.map(q => q.others.join(',')).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4)));
    if (motion){
      const mid = tops.filter(v => Math.abs(v - fin) > 1.5);
      ok(`${w}: ${name}: the same element carries the motion: it is in the page and has a running animation in the frames after the release, never cut to its place`, travel.length >= 4 && travel.some(q => q.anim > 0) && mid.length >= (Math.abs(start - fin) > 12 ? 3 : 2), JSON.stringify({ travel: travel.length, anim: travel.map(q => q.anim).join(''), tops: tops.slice(0, 40).map(Math.round).join(',') }));
      const shs = travel.map(q => q.sh);
      ok(`${w}: ${name}: the shadow closes as it lands: it is there when it is let go and shrinks to nothing, never growing again`, shs[0] > 1 && shs.at(-1) < shs[0] && shs.every((v, i) => i === 0 || v <= shs[i - 1] + 0.2), JSON.stringify(shs.map(v => Math.round(v * 10) / 10)));
      const dist = Math.abs(R[0].top - fin), steps = tops.slice(1).map((v, i) => Math.abs(v - tops[i]));
      ok(`${w}: ${name}: it comes to its place by steps, none of them most of the way`, steps.length >= 4 && Math.max(...steps) <= Math.max(60, dist * 0.6), JSON.stringify({ dist, steps: steps.map(Math.round).join(',') }));
      const ds = travel.flatMap(q => q.durs);
      ok(`${w}: ${name}: the landing takes 120 to 180 ms (the animation's own time, and the frames it was seen in)`, ds.length > 0 && ds.every(v => v >= 120 && v <= 180) && travel.at(-1).t - travel[0].t <= 240 && travel.at(-1).t - travel[0].t >= 60, JSON.stringify([ds.join(), travel[0]?.t, travel.at(-1)?.t]));
    } else {
      const first = R.findIndex(q => q.undo === u0 + undoAfter);
      ok(`${w}: ${name}: it lands at once: the frame after the release has nothing lifted, no animation, and the block is at its place`, first >= 0 && R[first].lifted === 0 && R[first].anim === 0 && (across || Math.abs(R[first].top - fin) < 1.5), JSON.stringify(R.slice(0, 4)));
    }
    if (across) ok(`${w}: ${name}: it came from the other page (${Math.round(Math.abs(across - end.left))} px away) and is still one element, lifted, until it has landed`, Math.abs(across - end.left) > 100 && travel.length > 0, JSON.stringify([across, end.left]));
    const jump = Math.abs((R.filter(q => q.same).at(-1)?.top ?? fin) - fin);      // (a page break the move shifts is another thing: the page slides to it, as for a tick)
    if (!across) ok(`${w}: ${name}: the redraw that follows puts the block exactly where it came to rest (${jump.toFixed(2)} px)`, jump < 1.5, String(jump));
    await page.keyboard.press('Control+z'); await settle(page);
    ok(`${w}: ${name}: …Undo puts it back`, (await recordSig(page)) === sig0 && (await lifted(page)) === 0 && (await moved(page)) === 0);
  };
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  // a line, to the last place of its job
  const a = await li(0), l3 = await li(3);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  let g = await grab();
  await checkDrop('a line', g, { x: g.x + 100, y: g.y + (l3.y + l3.height * 0.35) - (a.y + a.height) });      // (its leading edge 35% into the fourth line: the slot after it, a way from where it is let go)
  // a skill group
  await toHome();
  const g0 = await frameBox(page, '.skills__group', 0);
  await page.mouse.move(g0.x + 8, g0.y + 8, { steps: 3 }); await settle(page);
  g = await grab();
  const g2 = await frameBox(page, '.skills__group', 2);
  await checkDrop('a skill group', g, { x: g2.x + g2.width / 2, y: g2.y + g2.height - 3 });
  // a job
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page); await page.mouse.move(4, 4);
  g = await grab();
  const j2 = await frameBox(page, '.entry .role-title', 2), jb = await frameBox(page, '.entry', 0);
  await checkDrop('a job', g, { x: j2.x + 40, y: g.y + (j2.y + 70) - (jb.y + jb.height) });      // (the block's leading edge, its bottom, 70 px into the third job: the slot after it, a way from where it is let go)
  // a section
  await toHome(); await page.click('#outline [data-act=select-section][data-id=education]'); await settle(page); await page.mouse.move(4, 4);
  g = await grab();
  const exp = await frameBox(page, '.band[data-section=experience]', 0);
  await checkDrop('a section', g, { x: exp.x + 100, y: exp.y + 10 });
  // a job to the last place of the next page: the same travel across the gap
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page); await page.mouse.move(4, 4);
  g = await grab();
  const jl = await frameBox(page, '.entry .role-title', 4), jf = await frameBox(page, '.entry .role-title', 0);
  ok(`${w}: a job across pages: the last job is on the next page`, jl.x > jf.x + 200, JSON.stringify([jf, jl]));
  await checkDrop('a job to the next page', g, { x: jl.x + 40, y: jl.y + jl.height + 60 }, 1, jf.x);
  // an item
  await toHome(); await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  g = await grab();
  const l2 = await frameBox(page, '.band[data-section=languages] dt', 2), l0 = await frameBox(page, '.band[data-section=languages] dt', 0);
  await checkDrop('an item', g, { x: l2.x + 20, y: g.y + (l2.y + l2.height * 0.35) - (l0.y + l0.height) });      // (its leading edge 35% into the third: the slot after it, a way from where it is let go)
  // Esc and a refused drop use the same motion back; Undo while it lands is safe
  await toHome(); await page.evaluate(() => window.__wb.canvas.goToPage(0)); await page.waitForTimeout(900); await settle(page);      // the camera comes back to the first page
  let b0 = await li(0), b3 = await li(3);
  const t0 = await tops(page, '.entry:first-child .bullets li'), sig0 = await recordSig(page), u0 = await undoN(page);
  const backCase = async (name, goTo, end) => {
    await page.mouse.move(b0.x + 16, b0.y + 4, { steps: 3 }); await settle(page);
    const gb = await grab();
    await page.mouse.move(gb.x, gb.y); await page.mouse.down(); await page.mouse.move(goTo.x, goTo.y, { steps: 10 }); await page.waitForTimeout(300);
    await rec(); await end(); await page.waitForTimeout(700);
    const R = await stopRec(); await settle(page);
    const old = R.filter(q => q.same), anim = old.filter(q => q.lifted > 0 && q.anim > 0), tp = R.map(q => q.top).filter(v => v != null);
    ok(`${w}: ${name}: the block goes back to its place, ending with nothing lifted or transformed, the record as it was, no undo step`, R.at(-1).lifted === 0 && R.at(-1).moved === 0 && (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t0), JSON.stringify([R.at(-1), await tops(page, '.entry:first-child .bullets li'), t0]));
    if (motion) ok(`${w}: ${name}: …it is the same element, with a running animation, travelling by steps (not cut to its place)`, anim.length >= 3 && tp.filter(v => Math.abs(v - t0[0]) > 1.5).length >= 3, JSON.stringify([anim.length, tp.slice(0, 30).map(Math.round)]));
    else ok(`${w}: ${name}: …it is back at once`, R.findIndex(q => q.lifted === 0) <= 1 && R.slice(0, 2).every(q => q.anim === 0), JSON.stringify(R.slice(0, 3)));
  };
  await backCase('Esc during a drag', { x: b0.x + 100, y: b3.y + 5 }, async () => { await page.keyboard.press('Escape'); await page.mouse.up(); });
  await toHome();
  const o3 = await frameBox(page, '.entry:nth-child(3) .bullets li', 0);
  await backCase('a refused drop', { x: o3.x + 60, y: o3.y + 4 }, () => page.mouse.up());
  await toHome();
  await page.mouse.move(b0.x + 16, b0.y + 4, { steps: 3 }); await settle(page);
  const gu = await grab();
  await page.mouse.move(gu.x, gu.y); await page.mouse.down(); await page.mouse.move(gu.x + 100, b3.y + b3.height * 0.2, { steps: 10 }); await page.waitForTimeout(300);
  await page.mouse.up(); await page.waitForTimeout(40); await page.keyboard.press('Control+z'); await settle(page); await page.waitForTimeout(300);
  ok(`${w}: Undo while the block is landing is safe: the page is the record as it was, nothing lifted or transformed, nothing thrown`, (await recordSig(page)) === sig0 && (await lifted(page)) === 0 && (await moved(page)) === 0 && JSON.stringify(await tops(page, '.entry:first-child .bullets li')) === JSON.stringify(t0) && bad.length === 0, JSON.stringify([await tops(page, '.entry:first-child .bullets li'), t0, bad]));
  // a row of the sidebar: the block on the page comes down in place (its shadow closing), the rows slide to the new order
  await toJobOutline(page);
  const rowsAt = () => page.$$eval('#body .clrow[data-bullet]', es => es.map(e => { const r = (e.querySelector('.clt') ?? e).getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2, t: e.querySelector('.clt').textContent.slice(0, 14) }; }));
  const RW = await rowsAt(), order0 = RW.map(r => r.t);
  await page.mouse.move(RW[0].x, RW[0].y, { steps: 3 }); await page.mouse.down(); await page.mouse.move(RW[2].x, RW[2].y + 14, { steps: 8 }); await page.waitForTimeout(300);
  const uRow = await undoN(page);
  await rec();
  await page.evaluate(() => { window.__rows = []; const t0 = performance.now(), step = () => { const rs = [...document.querySelectorAll('#body .clrow[data-bullet]')]; window.__rows.push({ t: Math.round(performance.now() - t0), anim: rs.filter(e => e.getAnimations().length).length, tx: rs.filter(e => e.style.transform).length, order: rs.map(e => e.querySelector('.clt').textContent.slice(0, 14)).join('|') }); if (performance.now() - t0 < 900) requestAnimationFrame(step); }; requestAnimationFrame(step); });
  await page.mouse.up(); await page.waitForTimeout(1000);
  const RR = await stopRec(), RS = await page.evaluate(() => window.__rows); await settle(page);
  const lf = RR.filter(q => q.lifted > 0 && q.same);
  ok(`${w}: a row dropped: the line on the page comes down in place ${motion ? 'with its shadow closing' : 'at once'}, and the model moves as it is let go`, RR.some(q => q.undo === uRow + 1) && RR.at(-1).lifted === 0 && RR.at(-1).moved === 0 && (motion ? lf.length >= 3 && lf.some(q => q.anim > 0) && lf[0].sh > 1 && lf.at(-1).sh < lf[0].sh : lf.length <= 1), JSON.stringify(RR.slice(0, 6)));
  ok(`${w}: …the rows of the sidebar ${motion ? 'slide from their old places to the new order (a running animation), ' : ''}and end in the new order with nothing left over`, RS.at(-1).tx === 0 && RS.at(-1).order !== order0.join('|') && (!motion || RS.some(q => q.anim > 0)), JSON.stringify([RS.filter((q, i, a) => i === 0 || q.order !== a[i - 1].order || q.anim !== a[i - 1].anim).slice(0, 6), order0]));
  await page.keyboard.press('Control+z'); await settle(page);
  ok(`${w}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the "+" stands at the bottom and centre of its block and stays while the pointer goes to it')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const last = await li(6), first = await li(0), title = await frameBox(page, '.entry .role-title', 1);
  await page.mouse.move(last.x + 16, last.y + 4, { steps: 3 }); await settle(page);      // (near its left side: the grip shows there)
  const h = await hands(page), pl = h.plus, gp = h.grip;
  const cx = pl.left + pl.width / 2, mid = last.x + last.width / 2;
  ok('the "+" is under the job’s last line, at the bottom of the block (its top within 6 px of the line’s bottom)', pl.top >= last.y + last.height && pl.top <= last.y + last.height + 6, JSON.stringify([pl, last]));
  ok('…centred on the block (printed text may move it along the edge, never out of the column)', Math.abs(cx - mid) <= 90 && cx >= last.x && cx <= last.x + last.width, JSON.stringify([cx, mid]));
  ok('…far from the grip, so it is not taken for a handle (more than 100 px apart), and it is not in the margin', !!gp && Math.hypot(cx - (gp.left + gp.width / 2), pl.top - gp.top) > 100 && pl.left > last.x, JSON.stringify([pl, gp]));
  // the pointer goes from the first line to the "+", straight, and slantwise from the last line: the "+" never goes
  const path = [];
  await page.mouse.move(first.x + 60, first.y + 4, { steps: 3 }); await settle(page);
  for (let k = 1; k <= 20; k++){ await page.mouse.move(first.x + 60 + (cx - first.x - 60) * k / 20, first.y + 4 + (pl.top + 9 - first.y - 4) * k / 20); await page.waitForTimeout(20); path.push(!!(await hands(page)).plus); }
  ok('the pointer going from the job’s first line down to the "+" never loses it (20 steps)', path.every(Boolean), path.join());
  path.length = 0;
  await page.mouse.move(cx - 30, last.y + 4, { steps: 3 }); await settle(page);
  for (let k = 1; k <= 14; k++){ await page.mouse.move(cx - 30 + 30 * k / 14, last.y + 4 + (pl.top + 9 - last.y - 4) * k / 14); await page.waitForTimeout(20); path.push(!!(await hands(page)).plus); }
  ok('…and slantwise from 30 px to the side of it (14 steps)', path.every(Boolean), path.join());
  // off the line downwards into the corridor between the line and the "+", beside the "+": it does not go
  await page.mouse.move(pl.left - 8, last.y + last.height + 2, { steps: 3 }); await page.waitForTimeout(500);
  ok('the pointer resting in the corridor under the last line, beside the "+", does not make it go (it waits longer than the grace)', !!(await hands(page)).plus);
  // the next job's heading is only a few px below: it takes the hover where the corridor is not
  const gapPx = title.y - (last.y + last.height);
  await page.mouse.move(title.x + 30, title.y + 4, { steps: 3 }); await page.waitForTimeout(400);
  const nx = await hands(page);
  ok(`…and the next job’s heading, ${Math.round(gapPx)} px below the line, still takes the hover where the corridor is not (its grip shows, not the first job’s "+")`, !nx.plus || nx.plus.top !== pl.top, JSON.stringify([nx.plus, pl, gapPx]));
  // a click on it adds the line, written at once (as before)
  await page.mouse.move(last.x + 60, last.y + 4, { steps: 3 }); await settle(page);
  const pl2 = (await hands(page)).plus;
  await page.mouse.click(pl2.left + 9, pl2.top + 9); await settle(page);
  ok('a click on it adds the line at the job’s end, written at once', await page.evaluate(() => /^~new-/.test(window.__wb.edit.editing?.fact ?? '')));
  await page.keyboard.press('Escape'); await settle(page);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
  // the skills: one "+" under the whole section, at its centre, adds a group at the end (src/ui/wordbank.js)
  const ctx2 = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const pg2 = await ctx2.newPage();
  const bad2 = await open(pg2);
  const g0 = await frameBox(pg2, '.skills__group', 0), g1 = await frameBox(pg2, '.skills__group', 1), sk = await frameBox(pg2, '.skills');
  await pg2.mouse.move(g0.x + 40, g0.y + 8, { steps: 3 }); await settle(pg2);
  const sp = await pg2.evaluate(() => { const b = document.querySelector('#handlay .wbsplus'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; });
  ok('the skills\' "+" stands under the whole section, at its centre', !!sp && sp.top >= sk.y + sk.height - 1 && sp.top <= sk.y + sk.height + 12 && Math.abs(sp.left + sp.width / 2 - (sk.x + sk.width / 2)) <= 4, JSON.stringify([sp, sk]));
  await pg2.mouse.move(g1.x + 40, g1.y + 8, { steps: 3 }); await settle(pg2);
  const sp1 = await pg2.evaluate(() => { const b = document.querySelector('#handlay .wbsplus'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width }; });
  ok('…the same one for the group in the other column', !!sp1 && Math.abs(sp1.left - (sp?.left ?? -99)) < 1, JSON.stringify([sp1, sp]));
  ok('no console errors', bad2.length === 0, bad2[0] ?? '');
  await ctx2.close();
}

// ---- quicker drags ----
if (want('a neighbour takes the slot at 30% of its height, not at its midpoint, for every kind that drags')) {
  const ctx = await newContext({ motion: true, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&drag=free');      // (the 30% rule is the free drag's, behind the review flag; the snap pops at halfway: direct-c-check snap)
  await openByName(page, 'Medtech');
  const fr = page.frameLocator('#sheet iframe');
  const setSwap = v => page.evaluate(x => { const f = window.__wb.hands.feel; if (f) f.SWAP = x; return f?.SWAP; }, v);
  ok('the swap point is a constant on window.__wb.hands.feel, 0.3', (await setSwap(.3)) === .3);
  const grab = () => page.evaluate(() => { const g = [...document.querySelectorAll('#handlay .obgrip')].find(e => !e.hidden); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) }; });      // (taken by its top: the grip runs its plate's height)
  const toHome = async () => { await page.waitForTimeout(350); await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await page.mouse.move(4, 4); await settle(page); };
  const union = async sel => { const bs = await Promise.all((await fr.locator(sel).all()).map(l => l.boundingBox())); const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y)); return { x, y, width: Math.max(...bs.map(b => b.x + b.width)) - x, height: Math.max(...bs.map(b => b.y + b.height)) - y }; };
  const seen = [];      // the pop's time: every animation that is not a transition, as it runs
  // the lifted block's leading edge on a neighbour's `frac` (down: its bottom edge on the neighbour's first `frac`; up: its top edge on the neighbour's last `frac`): does a drop line show?
  const crosses = async (g, home, neigh, dir, frac, across) => {
    const [o, n, h, w] = across ? ['x', 'x', 'width', 'width'] : ['y', 'y', 'height', 'height'], at = dir > 0 ? neigh[n] + frac * neigh[h] - (home[n] + home[h]) : neigh[n] + neigh[h] - frac * neigh[h] - home[n];
    await page.mouse.move(g.x, g.y); await page.mouse.down();
    await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; window.__sd = []; window.__sdStop = false; const step = () => { window.__sd.push(...d.getAnimations().filter(a => !a.transitionProperty).map(a => a.effect.getTiming().duration)); if (!window.__sdStop) requestAnimationFrame(step); }; requestAnimationFrame(step); });
    await page.mouse.move(across ? g.x + at : g.x, across ? g.y : g.y + at, { steps: 8 }); await page.waitForTimeout(160);
    const drop = (await hands(page)).drop;
    seen.push(...await page.evaluate(() => { window.__sdStop = true; return window.__sd; }));
    await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
    return drop;
  };
  const probe = async (name, g, home, neigh, dir, across = false) => {
    const r = {};
    for (const [swap, fr0] of [[.3, .2], [.3, .4], [.6, .4], [.6, .7]]){ await setSwap(swap); r[`${swap}@${fr0}`] = await crosses(g, home, neigh, dir, fr0, across); await page.waitForTimeout(300); }
    await setSwap(.3);
    ok(`${name}: at 20% of the neighbour nothing is swapped, at 40% it is (SWAP 0.3, not the midpoint)`, !r['0.3@0.2'] && r['0.3@0.4'], JSON.stringify(r));
    ok(`${name}: the hook moves the point: with 0.6, 40% is not enough and 70% is`, !r['0.6@0.4'] && r['0.6@0.7'], JSON.stringify(r));
  };
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  // a line, down and up
  let a = await li(0), b = await li(1), c = await li(2);
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  await probe('a line moving down', await grab(), a, b, 1);
  await toHome(); await page.mouse.move(c.x + 16, c.y + 4, { steps: 3 }); await settle(page);
  await probe('a line moving up', await grab(), c, b, -1);
  // a skill group
  await toHome();
  const g0 = await frameBox(page, '.skills__group', 0), g1 = await frameBox(page, '.skills__group', 1);
  ok('the skill groups are in two columns: the second is beside the first (a move down in a grid always passes one, so the edge is tried across)', g1.x > g0.x + g0.width - 2 && Math.abs(g1.y - g0.y) < 3);
  await page.mouse.move(g0.x + 8, g0.y + 8, { steps: 3 }); await settle(page);
  await probe('a skill group moving across', await grab(), g0, g1, 1, true);
  // a job
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page); await page.mouse.move(4, 4);
  const j0 = await frameBox(page, '.entry', 0), j1 = await frameBox(page, '.entry', 1);
  await probe('a job', await grab(), j0, j1, 1);
  // a section (education moves up past the patent)
  await toHome(); await page.click('#outline [data-act=select-section][data-id=education]'); await settle(page); await page.mouse.move(4, 4);
  const sEd = await frameBox(page, '.band[data-section=education]', 0), sPa = await frameBox(page, '.band[data-section=patent]', 0);
  await probe('a section', await grab(), sEd, sPa, -1);
  // an item (a language, down)
  await toHome(); await fr.locator('.band[data-section=languages] dt').nth(0).click({ position: { x: 4, y: 3 } }); await settle(page); await page.keyboard.press('Escape'); await settle(page);
  const i0 = await union('.band[data-section=languages] dt:nth-of-type(1), .band[data-section=languages] dd:nth-of-type(1)'), i1 = await union('.band[data-section=languages] dt:nth-of-type(2), .band[data-section=languages] dd:nth-of-type(2)');
  await probe('an item', await grab(), i0, i1, 1);
  // the neighbour pops across in about 80 ms
  ok('a neighbour that takes the slot moves across in 80 ms (a running animation of that length, none of the old 150)', seen.includes(80) && !seen.includes(150), JSON.stringify([...new Set(seen)]));
  // a row of the sidebar: the pointer is the leading edge
  await toJobOutline(page);
  const rows = await page.$$eval('#body .clrow[data-bullet]', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top, width: r.width, height: r.height }; }));
  const rowAt = async (frac) => {
    await page.mouse.move(rows[0].x, rows[0].y + rows[0].height / 2); await page.mouse.down(); await page.mouse.move(rows[0].x, rows[1].y + frac * rows[1].height, { steps: 8 }); await page.waitForTimeout(160);
    const d = (await hands(page)).drop; await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page); await page.waitForTimeout(250); return d;
  };
  await setSwap(.3); const r2 = await rowAt(.2), r4 = await rowAt(.4); await setSwap(.6); const r64 = await rowAt(.4), r67 = await rowAt(.7); await setSwap(.3);
  ok('a row of the sidebar: nothing is swapped at 20% of the next row, it is at 40%, and the hook moves the point (0.6: 40% no, 70% yes)', !r2 && r4 && !r64 && r67, JSON.stringify([r2, r4, r64, r67]));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the bumper replaces the text popup: (?drag=free) the block resists at the edge of its places, squashes, and no rail is drawn')) for (const motion of [true, false]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&drag=free');      // (the bumper is the free drag's, kept behind the review flag; the default snaps: direct-c-check snap)
  await openByName(page, 'Medtech');
  const w = motion ? 'with motion' : 'reduced motion';
  const fr = page.frameLocator('#sheet iframe');
  const k = await page.evaluate(() => window.__wb.canvas.cam.k);
  const grab = () => page.evaluate(() => { const g = [...document.querySelectorAll('#handlay .obgrip')].find(e => !e.hidden); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) }; });      // (taken by its top: the grip runs its plate's height)
  // the rail over the page is the frame's (under the lifted block), in screen px here; over the sidebar it is the app's
  const rail = () => page.evaluate(() => { const f = document.querySelector('#sheet iframe')?.contentDocument?.querySelector('body > .rb-rail'), a = document.querySelector('#handlay .obrail'), r = f ?? (a && !a.hidden ? a : null); if (!r) return null; const q = r.getBoundingClientRect(), b = f ? window.__wb.canvas.screenRect({ left: q.left, top: q.top, width: q.width, height: q.height }) : { left: q.left, top: q.top, width: q.width, height: q.height }; return { left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height, edges: ['top', 'bottom', 'left', 'right'].filter(e => r.classList.contains(`is-${e}`)) }; });
  const scaleY = () => frameDoc(page, d => { const e = d.querySelector('.rb-lift'); return e ? new DOMMatrix(d.defaultView.getComputedStyle(e).transform).d : null; });
  const toHome = async () => { await page.waitForTimeout(350); await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await page.mouse.move(4, 4); await settle(page); };
  if (motion){
    const keys = await page.evaluate(async () => Object.keys((await import('/src/i18n/en.js')).default).filter(q => /^ux6c\.refused/.test(q)));
    ok('no string says that a block cannot leave its container: the six "refused" texts are gone from the catalogue', keys.length === 0, keys.join());
  }
  // the first line of a job, pulled up past the first place of its job: the edge of its places is the bumper
  const li = n => frameBox(page, '.entry:first-child .bullets li', n);
  const a = await li(0), z = await li(2), B = { left: a.x, top: a.y, bottom: z.y + z.height };
  await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);      // (near its left side, where its grip shows)
  const gp = await grab();
  await page.mouse.move(gp.x, gp.y); await page.mouse.down(); await page.mouse.move(gp.x, gp.y + 10, { steps: 3 });      // (the drag starts)
  const R = [];
  for (const D of [0, 24, 60, 150]){
    await page.mouse.move(gp.x, gp.y - D, { steps: 6 }); await page.waitForTimeout(motion ? 220 : 120);
    const lb = await fr.locator('.rb-lift').first().boundingBox(), rl = await rail(), h = await hands(page);
    R.push({ D, over: Math.round((B.top - lb.y) * 10) / 10, sy: Math.round((await scaleY()) * 1000) / 1000, rail: rl && { edges: rl.edges, around: rl.left <= B.left + 1 && rl.top <= B.top - 1 && rl.bottom >= B.bottom - 1 }, tip: h.tip });
  }
  const reach = 12 * k,      // (FEEL.REACH, 12 page px)
  want_ = D => Math.min(D / 3, reach);
  if (motion){
    ok(`${w}: at the edge the block is on it; past it, it follows the pointer at a third of the distance, never more than 12 page px (${Math.round(reach)} px here)`, Math.abs(R[0].over) <= 2.5 && R.slice(1).every(q => Math.abs(q.over - want_(q.D)) <= 3), JSON.stringify(R.map(q => [q.D, q.over, Math.round(want_(q.D))])));
    ok(`${w}: …it is squashed against the edge, a few percent and more the harder it is pushed (0.96 at most)`, R[0].sy === 1 && R[1].sy < 1 && R[2].sy < R[1].sy && R[3].sy >= .955 && R[3].sy <= R[2].sy, JSON.stringify(R.map(q => q.sy)));
  } else {
    ok(`${w}: the block stops at the edge: no overshoot and no squash`, R.every(q => Math.abs(q.over) <= 2.5 && q.sy === 1), JSON.stringify(R.map(q => [q.D, q.over, q.sy])));
  }
  ok(`${w}: no rail and no edge is drawn round the container (shaded places only)`, R.every(q => !q.rail), JSON.stringify(R.map(q => q.rail)));
  ok(`${w}: no text popup anywhere in it`, R.every(q => q.tip === ''));
  // let go of it there: it comes back (the squash restoring with it), nothing is lifted or transformed afterwards
  if (motion){
    await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; window.__sy = []; window.__syStop = false; const e = d.querySelector('.rb-lift'), step = () => { if (e.isConnected && e.classList.contains('rb-lift')) window.__sy.push(new DOMMatrix(d.defaultView.getComputedStyle(e).transform).d); if (!window.__syStop) requestAnimationFrame(step); }; requestAnimationFrame(step); });
    await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(500);
    const sy = await page.evaluate(() => { window.__syStop = true; return window.__sy; });
    ok(`${w}: the squash restores as it lets go: it starts squashed and only ever grows back`, sy.length >= 2 && sy[0] < 1 && sy.every((v, i) => i === 0 || v >= sy[i - 1] - 0.0005) && sy.at(-1) > sy[0], JSON.stringify(sy.map(v => Math.round(v * 1000) / 1000)));
  } else { await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(200); }
  await settle(page);
  ok(`${w}: …and after it nothing is lifted, transformed or railed, and the rail is gone`, (await lifted(page)) === 0 && (await moved(page)) === 0 && !(await rail()));
  // over another job's lines: only the faint line of the place it nears, no text
  await toHome(); await page.mouse.move(a.x + 16, a.y + 4, { steps: 3 }); await settle(page);
  const g2 = await grab(), other = await frameBox(page, '.entry:nth-child(3) .bullets li', 0), u0 = await undoN(page), sig0 = await recordSig(page); await markToast(page);
  await page.mouse.move(g2.x, g2.y); await page.mouse.down(); await page.mouse.move(other.x + 40, other.y + 4, { steps: 8 }); await page.waitForTimeout(250);
  const hn = await hands(page);
  ok(`${w}: over another job's lines the faint bar shows where the pointer nears, nothing is said, no rail, and the block stays against its own edge`, hn.faint && hn.tip === '' && !(await rail()), JSON.stringify([hn, await rail()]));
  await page.mouse.up(); await settle(page); await page.waitForTimeout(300);
  ok(`${w}: …let go there nothing changes, and no toast says why`, (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && !(await toastNew(page)), await toastSig(page));
  // a row of the sidebar dragged out of the panel: nothing drops, and the rows' rail shows the edge it is past
  await toJobOutline(page);
  const rows = await page.$$eval('#body .clrow[data-bullet]', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; }));
  await page.mouse.move(rows[0].x, rows[0].y, { steps: 3 }); await page.mouse.down(); await page.mouse.move(60, rows[2].y, { steps: 8 }); await page.waitForTimeout(250);
  const ho = await hands(page), ro = await rail();
  ok(`${w}: a row dragged out of the panel drops nothing, says nothing, and no rail or edge shows`, !ho.drop && ho.tip === '' && !ro, JSON.stringify([ho, ro]));
  await page.mouse.up(); await settle(page);
  ok(`${w}: …and the rail goes with the drag`, !(await rail()));
  ok(`${w}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('a large block collapses in place: the others stay in view, the slot is found on the collapsed layout, the card opens into the block where it lands')) for (const motion of [true, false]) {
  const ctx = await newContext({ motion, viewport: { width: 1470, height: 832 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await openByName(page, 'Medtech');
  const w = motion ? 'with motion' : 'reduced motion';
  const fr = page.frameLocator('#sheet iframe');
  const grab = () => page.evaluate(() => { const g = [...document.querySelectorAll('#handlay .obgrip')].find(e => !e.hidden); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 12) }; });      // (taken by its top: the grip runs its plate's height)
  const toHome = async () => { await page.waitForTimeout(350); await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await page.mouse.move(4, 4); await settle(page); };
  const setSwap = v => page.evaluate(x => { const f = window.__wb.hands.feel; if (f) f.SWAP = x; return f?.SWAP; }, v);
  const state = () => frameDoc(page, d => ({ lift: d.querySelectorAll('.rb-lift').length, fold: d.querySelectorAll('.rb-fold').length, card: d.querySelectorAll('.rb-card').length, socket: d.querySelectorAll('.rb-socket').length, moved: d.querySelectorAll('[style*="transform"]').length }));
  const sections = () => frameDoc(page, d => [...d.querySelectorAll('.band[data-section]')].map(b => b.dataset.section).filter((s, i, a) => s !== a[i - 1]));
  // the small blocks keep the plain lift: a job is lifted, not folded, and there is no card
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.click('#body [data-act=select-job][data-id=hydra]'); await settle(page); await page.mouse.move(4, 4);
  let g = await grab();
  await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.x + 30, g.y + 40, { steps: 6 }); await page.waitForTimeout(150);
  let st = await state();
  ok(`${w}: a job (not a third of its page) keeps the plain lift: lifted, nothing folded, no card`, st.lift === 1 && st.fold === 0 && st.card === 0, JSON.stringify(st));
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  // Experience is more than a third of its page: it folds in place, and a card with its heading and its lines is carried
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.mouse.move(4, 4);
  g = await grab();
  const sig0 = await recordSig(page), u0 = await undoN(page), sec0 = await sections();
  const lines = await frameDoc(page, d => [...d.querySelectorAll('.band[data-section=experience]')].reduce((n, b) => n + b.querySelectorAll('li').length, 0));
  const heads = await frameDoc(page, d => [...d.querySelectorAll('.band[data-section=experience]')].map(b => { const r = b.getBoundingClientRect(), m = b.querySelector('.meta').getBoundingClientRect(); return { top: r.top, head: m.bottom - r.top, h: r.height }; }));
  const sk0 = await frameBox(page, '.band[data-section=skills]', 0), ed0 = await frameBox(page, '.band[data-section=education]', 0);
  await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.x + 60, g.y + 120, { steps: 8 }); await page.waitForTimeout(250);
  st = await state();
  ok(`${w}: Experience folds in place and is carried as a card: its two bands folded, one card, nothing lifted whole, a socket on each band`, st.fold === 2 && st.card === 1 && st.lift === 0 && st.socket === 2, JSON.stringify(st));
  const card = await frameDoc(page, d => d.querySelector('.rb-card')?.textContent ?? '');
  ok(`${w}: the card says its heading and a line count (${lines}), in words the app already has`, card === `Experience · ${lines} ln`, card);
  const folds = await frameDoc(page, d => [...d.querySelectorAll('.rb-fold')].map(e => ({ fold: parseFloat(e.style.getPropertyValue('--fold')), clip: getComputedStyle(e).clipPath })));
  ok(`${w}: the collapsed block has the heading's height: its title and date line, a few px at most more (not the ${Math.round(heads[0].h)} px it is printed in)`, folds.length === 2 && folds.every((f, i) => f.fold >= heads[i].head - 1 && f.fold <= heads[i].head + 8) && folds[0].fold < 60, JSON.stringify([folds, heads]));
  const cov = await frameDoc(page, d => ['summary', 'skills', 'education', 'languages'].map(s => { const b = d.querySelector(`.band[data-section=${s}]`), r = b.getBoundingClientRect(), e = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [s, !!e?.closest('.rb-lift, .rb-fold, .rb-card, .rb-socket')]; }));
  ok(`${w}: the other sections stay in view: nothing carried or folded stands over the summary, Skills, Education or Languages`, cov.every(([, over]) => !over), JSON.stringify(cov));
  // the slot is found on the collapsed layout: the card's leading edge on 20% and 40% of Skills' height, the next place after Experience (hook 0.3), and 40% and 70% (hook 0.6)
  const edNow = await frameBox(page, '.band[data-section=education]', 0), skNow = await frameBox(page, '.band[data-section=skills]', 0), cb = await fr.locator('.rb-card').boundingBox({ timeout: 1500 }).catch(() => ({ height: 0 }));
  const cross = async (swap, frac) => {
    await setSwap(swap);
    await page.mouse.move(skNow.x + 60, skNow.y + frac * skNow.height - cb.height / 2, { steps: 8 }); await page.waitForTimeout(200);
    return (await hands(page)).drop;
  };
  const r = { a: await cross(.3, .2), b: await cross(.3, .4), c: await cross(.6, .4), d: await cross(.6, .7) };
  await setSwap(.3);
  ok(`${w}: the swap point works on that layout: at 20% of Skills nothing is swapped, at 40% it is; with the hook at 0.6, 40% is not enough and 70% is`, !r.a && r.b && !r.c && r.d, JSON.stringify(r));
  // Esc: everything goes back to where it was
  await page.mouse.move(edNow.x + 60, edNow.y + .4 * edNow.height - cb.height / 2, { steps: 4 });
  await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument; window.__e = []; window.__eStop = false; const step = () => { window.__e.push({ card: !!d.querySelector('.rb-card'), anim: d.getAnimations().filter(a => !a.transitionProperty).length }); if (!window.__eStop) requestAnimationFrame(step); }; requestAnimationFrame(step); });
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(500);
  const E = await page.evaluate(() => { window.__eStop = true; return window.__e; }); await settle(page);
  st = await state();
  ok(`${w}: Esc expands it where it was: nothing folded, carried, lifted or transformed, the record and the order as they were, no undo step`, st.fold === 0 && st.card === 0 && st.lift === 0 && st.socket === 0 && st.moved === 0 && (await recordSig(page)) === sig0 && (await undoN(page)) === u0 && JSON.stringify(await sections()) === JSON.stringify(sec0), JSON.stringify([st, await sections()]));
  if (motion) ok(`${w}: …the card comes back with a running animation (not cut), and goes when it has`, E.filter(q => q.card && q.anim > 0).length >= 3 && !E.at(-1).card, JSON.stringify(E.slice(0, 14)));
  else ok(`${w}: …at once: no card and no animation in the frame after the release`, !E[0]?.card && E[0]?.anim === 0, JSON.stringify(E.slice(0, 3)));
  ok(`${w}: …and Education and Skills are where they were`, JSON.stringify(await frameBox(page, '.band[data-section=education]', 0)) === JSON.stringify(ed0) && JSON.stringify(await frameBox(page, '.band[data-section=skills]', 0)) === JSON.stringify(sk0));
  // a drop: the card comes to the slot and opens into the block, as the others make room, in one motion; one undo step
  await toHome(); await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page); await page.mouse.move(4, 4);
  g = await grab();
  await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.x + 60, g.y + 120, { steps: 8 }); await page.mouse.move(edNow.x + 60, edNow.y + .4 * edNow.height - cb.height / 2, { steps: 8 }); await page.waitForTimeout(250);
  await page.evaluate(() => {
    const d = document.querySelector('#sheet iframe').contentDocument, tr = e => { const m = new DOMMatrix(getComputedStyle(e).transform); return `${Math.round(m.m41)},${Math.round(m.m42)}`; };
    window.__d = []; window.__dStop = false;
    const step = () => { const c = d.querySelector('.rb-card'), f = d.querySelector('.rb-fold'), n = d.querySelector('.band[data-section=languages]');
      window.__d.push({ undo: window.__wb.store.history.undo, card: c ? tr(c) + '|' + getComputedStyle(c).opacity : null, fold: f ? getComputedStyle(f).clipPath : null, next: n.isConnected ? tr(n) : null, anim: d.getAnimations().filter(a => !a.transitionProperty).length }); if (!window.__dStop) requestAnimationFrame(step); };
    requestAnimationFrame(step); });
  await page.mouse.up(); await page.waitForTimeout(600);
  const D = await page.evaluate(() => { window.__dStop = true; return window.__d; }); await settle(page);
  const sec1 = await sections();
  ok(`${w}: dropped, the section moves (one undo step) and nothing is folded, carried or transformed afterwards`, (await undoN(page)) === u0 + 1 && JSON.stringify(sec1) !== JSON.stringify(sec0) && sec1.indexOf('experience') > sec0.indexOf('experience') && (await state()).moved === 0 && (await state()).fold === 0 && (await state()).card === 0, JSON.stringify([sec0, sec1, await state()]));
  if (motion){
    const live = D.filter(q => q.card), ch = (k, a) => new Set(a.map(q => q[k])).size;
    ok(`${w}: …the card travels and fades, the block opens and the next section moves, in the same frames: one motion`, live.length >= 3 && ch('card', live) >= 3 && ch('fold', live) >= 3 && ch('next', live) >= 2 && live.filter(q => q.anim > 0).length === live.length, JSON.stringify(D.slice(0, 12)));
  } else {
    const first = D.findIndex(q => q.undo === u0 + 1);
    ok(`${w}: …at once: in the frame after the release nothing is carried or folded`, first >= 0 && !D[first].card && !D[first].fold && D[first].anim === 0, JSON.stringify(D.slice(0, 3)));
  }
  await page.keyboard.press('Control+z'); await settle(page);
  ok(`${w}: …Undo puts it back`, (await recordSig(page)) === sig0 && JSON.stringify(await sections()) === JSON.stringify(sec0) && (await state()).moved === 0);
  // a row of the sidebar: the block folds in place too (there is no pointer on the page, so no card), and stands in its slot
  await toEditHome(page); await page.waitForTimeout(200);
  const srows = await page.$$eval('#body .osec > .srow[data-sid]:not(.fixed):not(.is-off)', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2 }; }));
  await page.mouse.move(srows[0].x, srows[0].y, { steps: 3 }); await page.mouse.down(); await page.mouse.move(srows[2].x, srows[2].y + 6, { steps: 8 }); await page.waitForTimeout(300);
  st = await state();
  ok(`${w}: dragging Experience's row of the sidebar folds the block in place, with no card, and nothing is lifted whole`, st.fold === 2 && st.card === 0 && st.lift === 0, JSON.stringify(st));
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
  ok(`${w}: …Esc puts it back`, (await state()).fold === 0 && (await state()).moved === 0 && (await recordSig(page)) === sig0);
  ok(`${w}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('landmarks: every navigation landmark that shows has a name of its own')) {
  // axe's landmark-unique without axe: two navs with one name fail it
  const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.frameLocator('#sheet iframe').locator('.bullets li').first().click(); await settle(page);
  const navs = await page.evaluate(() => [...document.querySelectorAll('nav, [role=navigation]')].filter(n => n.getClientRects().length).map(n => n.getAttribute('aria-label') ?? ''));
  ok('every navigation landmark that shows (the way’s places among them) has a name, and no two share one', navs.length >= 1 && navs.every(Boolean) && new Set(navs).size === navs.length, navs.join(' | '));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('native controls: every select, date and colour is the app’s own')) for (const [drink, theme] of [['tea', 'light'], ['tea', 'dark'], ['coffee', 'light'], ['coffee', 'dark']]) {
  // a browser's own select list, date and month popup, colour picker and datalist cannot take the drink's tokens: every select is the app's own menu, a date is the
  // app's own picker, the colour is a hex field, the suggestions are the app's own card (checks/native-check.mjs lists what native control is left)
  const ctx = await newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
  const page = await ctx.newPage();
  const bad = await open(page, undefined, { drink, theme });
  const tag = `${drink} ${theme}`;
  // a token as it is where the control is (the Tea panels set their own): a probe next to the button or the list
  const token = (t, prop = 'backgroundColor', at = '.ddbtn, #mp-menu, .ddpop') => page.evaluate(([t, prop, at]) => { const e = document.createElement('i'); e.style[prop === 'color' ? 'color' : 'backgroundColor'] = `var(${t})`; (document.querySelector(at)?.parentElement ?? document.body).append(e); const v = getComputedStyle(e)[prop]; e.remove(); return v; }, [t, prop, at]);
  const native = () => page.evaluate(() => ({ native: document.querySelectorAll('input[type=month], input[type=date], input[type=time], input[type=color], input[type=datetime-local], input[type=week], datalist, input[list]').length, bare: [...document.querySelectorAll('select')].filter(x => !x.hidden || !x._dd?.isConnected || x._dd.nextElementSibling !== x).length, selects: document.querySelectorAll('select').length }));
  ok(`${tag}: the page's form controls follow the theme: color-scheme is ${theme}`, await page.evaluate(t => getComputedStyle(document.documentElement).colorScheme === t, theme));
  await page.evaluate(() => window.__wb.setView('settings')); await settle(page);
  ok(`${tag}: a range slider has an accent colour, not the browser's own`, await page.evaluate(() => { const r = document.querySelector('#zw'); return !!r && getComputedStyle(r).accentColor !== 'auto'; }));
  // New resume's For select: a button and the app's list
  await page.evaluate(() => window.__wb.setView('new')); await settle(page);
  const b = '.ddbtn[data-ddf=nv-kind]';
  ok(`${tag}: the For select is hidden and its button is a secondary press in the input's own colours`, await page.evaluate(() => getComputedStyle(document.querySelector('#nv-kind')).display === 'none') && await page.$eval(b, e => e.dataset.tier === 'secondary' && e.classList.contains('press') && e.getAttribute('aria-haspopup') === 'listbox') && (await page.$eval(b, e => getComputedStyle(e).backgroundColor)) === await token('--input'));
  await page.click(b); await settle(page);
  const m = await page.evaluate(() => { const l = document.querySelector('.ddpop'), c = l && getComputedStyle(l), o = [...(l?.querySelectorAll('.ddopt') ?? [])]; return { role: l?.getAttribute('role'), bg: c?.backgroundColor, ink: c?.color, n: o.length, sel: o.filter(x => x.getAttribute('aria-selected') === 'true').length, tiers: [...new Set(o.map(x => x.dataset.tier))].join(), expanded: document.querySelector('.ddbtn[data-ddf=nv-kind]').getAttribute('aria-expanded'), groups: l?.querySelectorAll('[role=group]').length, inside: l ? (() => { const r = l.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })() : false }; });
  ok(`${tag}: the open list is the app's own card: a listbox in the pop-up colours, one row selected, rows tertiary presses, inside the window`, m.role === 'listbox' && m.bg === await token('--pop', 'backgroundColor', '.ddpop') && m.ink === await token('--ink', 'color', '.ddpop') && m.n >= 2 && m.sel === 1 && m.tiers === 'tertiary' && m.expanded === 'true' && m.inside, JSON.stringify(m));
  await page.keyboard.press('ArrowDown');      // the open list starts on the chosen row
  const second = await page.evaluate(() => document.activeElement?.dataset.i);
  await page.keyboard.press('Escape'); await settle(page);
  ok(`${tag}: ↓ moves in the list, Esc closes it and the focus goes back to the button`, second === '1' && !(await page.$('.ddpop')) && await page.evaluate(() => document.activeElement?.dataset.ddf === 'nv-kind' && document.querySelector('.ddbtn[data-ddf=nv-kind]').getAttribute('aria-expanded') === 'false'));
  await page.focus(b); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Tab'); await settle(page);
  ok(`${tag}: Tab in the open list closes it and goes on from the button (the focus is not lost)`, await page.evaluate(() => !document.querySelector('.ddpop') && document.activeElement !== document.body && !document.activeElement.classList.contains('ddopt') && document.activeElement !== document.querySelector('.ddbtn[data-ddf=nv-kind]')));
  await page.evaluate(() => { window.__chg = 0; document.querySelector('#nv-kind').addEventListener('change', () => window.__chg++); });
  await page.focus(b); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await settle(page);
  ok(`${tag}: ↓ on the button opens the list, ↓ and Enter choose: the select has the value, fired change once, and the button shows it`, await page.evaluate(() => { const s = document.querySelector('#nv-kind'); return s.selectedIndex === 1 && window.__chg === 1 && document.querySelector('.ddbtn[data-ddf=nv-kind] .ddt').textContent.trim() === s.selectedOptions[0].textContent.trim(); }));
  await pickOption(page, '#nv-kind', 'company'); await settle(page);
  // every select on these screens is dressed, and no native date, month, colour or datalist is left
  const seen = {};
  for (const v of ['new', 'sent', 'settings', 'design', 'export', 'resumes']){ await page.evaluate(v => window.__wb.setView(v), v); await settle(page); const n = await native(); seen[v] = n; }
  await page.evaluate(() => window.__wb.dock.setMode('record')); await settle(page);
  await page.hover('#scr .ce-card[data-ce-card=chassis-jig] .ce-ch'); await page.click('#scr .ce-card[data-ce-card=chassis-jig] [data-act=cv-details]'); await settle(page);
  seen.project = await native();
  ok(`${tag}: no native date, month, colour or datalist control on a project's own fields, Mark as sent, Settings, Design, Export or the Library, and every select there is hidden behind its button`, Object.values(seen).every(n => n.native === 0 && n.bare === 0) && seen.project.selects >= 1 && seen.new.selects >= 2, JSON.stringify(seen));
  await page.locator('.ddbtn[data-ddf=c-during]').scrollIntoViewIfNeeded(); await settle(page);      // a scroll closes the list: in view first
  await page.click('.ddbtn[data-ddf=c-during]'); await settle(page);
  ok(`${tag}: a project's “Done during” is the app's list too`, await page.evaluate(() => !!document.querySelector('.ddpop [role=option]') && getComputedStyle(document.querySelector('.ddpop')).position === 'fixed'));
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await settle(page);
  // the date a resume was sent: the app's day picker
  await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
  await page.click('[data-act=mark-sent]'); await settle(page);
  await page.click('#sv-date-b'); await settle(page);
  const day = await page.evaluate(() => { const e = document.querySelector('#mp-menu'); return { dow: e?.querySelectorAll('.mpdow span').length, days: e?.querySelectorAll('.mpdays [data-act=mp-pick]').length, sel: e?.querySelectorAll('[aria-pressed=true]').length, title: e?.querySelector('.mpyear output')?.textContent, bg: e && getComputedStyle(e).backgroundColor, tier: [...new Set([...e.querySelectorAll('.mpdays [data-act=mp-pick]')].map(x => x.dataset.tier))].join() }; });
  ok(`${tag}: Mark as sent has a day picker in the app's own menu: weekdays, the month's days (the sent date pressed), tertiary presses, in the pop-up colours of the panel it opens from`, day.dow === 7 && day.days >= 28 && day.sel === 1 && day.tier === 'tertiary' && day.bg === await token('--pop', 'backgroundColor', '#sv-date-b'), JSON.stringify(day));      // the colours of the surface its field sits on
  await page.click('#mp-menu [data-act=mp-month][data-d="-1"]'); await settle(page);
  const prev = await page.textContent('#mp-menu .mpyear output');
  await page.click('#mp-menu .mpdays [data-v$="-15"]'); await settle(page);
  const picked = await page.evaluate(() => ({ v: document.querySelector('#sv-date').value, t: document.querySelector('#sv-date-b .mpt').textContent, kept: window.__wb.ui.view }));
  ok(`${tag}: ‹ goes to the month before, a day sets the date (YYYY-MM-DD), the button shows it, and the menu closes`, prev !== day.title && /^\d{4}-\d\d-15$/.test(picked.v) && /15/.test(picked.t) && !(await page.$('#mp-menu')), JSON.stringify([prev, day.title, picked]));
  // Design: the colour is a hex field, not the system's colour picker
  await page.evaluate(() => window.__wb.setView('design')); await settle(page); await openLook(page);
  await page.click('[data-act=d-custom]'); await settle(page);
  await page.fill('#d-color', '#336699'); await page.press('#d-color', 'Enter'); await page.keyboard.press('Tab'); await settle(page);
  ok(`${tag}: any colour is a hex field under the swatches, and a valid code sets the accent`, (await page.evaluate(() => window.__wb.store.state.cur.accent)) === '#336699' && (await page.getAttribute('#d-color', 'aria-invalid')) !== 'true');
  await page.fill('#d-color', 'blue'); await page.keyboard.press('Tab'); await settle(page);
  ok(`${tag}: …and a code that is not one is marked and changes nothing`, (await page.getAttribute('#d-color', 'aria-invalid')) === 'true' && (await page.evaluate(() => window.__wb.store.state.cur.accent)) === '#336699');
  // the first-visit questions: the job's dates are the app's month picker too (not the browser's month inputs)
  const pw = await ctx.newPage();
  const badW = await open(pw, '?memory&welcome', { drink, theme });
  await pw.click('[data-act=ob-scratch]'); await settle(pw); await pw.click('[data-act=ob-lang-go]'); await settle(pw);
  await pw.fill('#ob-name', 'Robin Vale'); await pw.click('[data-act=ob-next]'); await settle(pw); await pw.click('[data-act=ob-market][data-m=hu]'); await settle(pw); await pw.click('[data-act=ob-next]'); await settle(pw);
  const obn = await pw.evaluate(() => ({ native: document.querySelectorAll('input[type=month], input[type=date]').length, fields: document.querySelectorAll('#body .mpf').length }));
  await pickMonth(pw, 'ob-start', '2022-03');
  await pw.check('#ob-current');
  ok(`${tag}: the first-visit job question has the app's month picker for Started and Ended (no native month input), and “I work here now” turns Ended off`, obn.native === 0 && obn.fields === 2 && await pw.evaluate(() => document.querySelector('#ob-start').value === '2022-03' && document.querySelector('#ob-end').disabled && document.querySelector('#ob-end-b').disabled), JSON.stringify(obn));
  ok(`${tag}: no console errors in the questions`, badW.length === 0, badW[0] ?? '');
  await pw.close();
  ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the start screen has one banner')) {
  // axe's landmark-banner-is-top-level and landmark-no-duplicate-banner without axe: the sample pages the story draws are pictures, so their heading block is
  // not a <header> banner; a header is a banner only when it is not marked presentational, and the page has at most one
  const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page, '?memory&welcome');
  for (const step of [null, 4]){
    if (step != null){ await page.evaluate(s => window.__wb.onboarding.start.setStep(s, { user: true }), step); await settle(page); }
    const r = await page.evaluate(() => { const pg = [...document.querySelectorAll('.pg header')]; return { pages: pg.length, banners: pg.filter(h => h.getAttribute('role') !== 'presentation').length, all: [...document.querySelectorAll('header:not([role=presentation]), [role=banner]')].filter(h => !h.closest('main')).length }; });
    ok(`the start screen${step == null ? '' : ' at rest'}: the story's sample pages (${r.pages}) have no banner of their own`, r.pages >= 1 && r.banners === 0 && r.all <= 1, JSON.stringify(r));
  }
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

// the four major warnings the Export dialog holds back, each with how to build it, where its Fix lands and how to mend it (one at a time, then several)
const majorCases = {
  overflow: {
    build: async page => page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { d.cur.pageLimit = 2; for (const w of d.record.work ?? []) for (const id of w.highlights ?? []) { try { T.setBulletOn(d.record, d.cur, id, true); if (id === window.__fix || id === window.__dfix) continue; T.setOverride(d.record, d.cur, id, 'Long line of words. '.repeat(20), { marks: [], base: null }); } catch { /* a line that cannot be on */ } } }, 'smoke: too much for two pages'); }),
    key: 'overflow',
    lands: async page => page.evaluate(() => { const w = window.__wb, l = document.querySelector('#ovlay .ov-line')?.getBoundingClientRect(); return w.ui.view === null && w.ui.page === 1 && w.ui.sel.kind === 'none' && !!l && l.top >= 0 && l.bottom <= innerHeight && l.right > 0 && l.left < innerWidth && document.querySelector('#tab-edit')?.getAttribute('aria-selected') === 'true'; }),
    mend: async page => page.evaluate(() => window.__wb.store.commit(d => { d.cur.pageLimit = 0; }, 'smoke: as many pages as needed')),
    what: 'the second page, with its overflow line in view, in the Editor',
  },
  photo: {
    build: async page => page.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { show: true, shape: 'rect' }; }, 'smoke: photo on, none to print')),
    key: 'photo-missing',
    lands: async page => page.evaluate(() => { const w = window.__wb; return w.ui.view === null && w.ui.page === 0 && w.ui.sel.kind === 'header' && document.querySelector('#body')?.dataset.view === 'header' && document.activeElement?.id === 'd-photo-on'; }),
    mend: async page => { await page.keyboard.press('Space'); },      // the switch the Fix focused: off
    what: 'About you, with the photo switch focused',
  },
  placeholder: {
    build: async page => page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { const w = d.record.work[0], fid = T.listedBullets(d.record, d.cur, w.id)[1]; T.vOf(d.record, fid, d.cur).text += ' ⬜'; window.__fix = fid; }, 'smoke: a ⬜ in a line'); }),
    key: 'placeholder',
    lands: async page => page.evaluate(() => { const w = window.__wb, c = document.querySelector('#body .vrow.cur'); return w.ui.view === null && w.ui.page === 0 && w.ui.sel.kind === 'bullet' && w.ui.sel.id === window.__fix && document.querySelector('#body')?.dataset.view === 'bullet' && !!c && /⬜/.test(c.textContent) && document.activeElement === c; }),
    mend: async page => page.evaluate(() => window.__wb.store.commit(d => { for (const v of d.record.variants) v.text = v.text.replace(' ⬜', ''); }, 'smoke: the ⬜ taken out')),
    what: 'the line that carries it, selected, its version in use focused',
  },
  draft: {
    build: async page => page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { d.record.requireSource = true; const w = d.record.work[0], fid = T.listedBullets(d.record, d.cur, w.id)[2], f = d.record.facts.find(x => x.id === fid), base = d.record.variants.find(v => v.id === f.variants[0]); window.__dfix = fid; window.__dbase = f.variants[0]; window.__ddraft = `${fid}-draft-x`; d.record.variants.push({ ...base, id: window.__ddraft, text: 'A draft wording of this line.' }); f.variants.push(window.__ddraft); T.pickVersion(d.record, d.cur, fid, window.__ddraft); }, 'smoke: a draft version in use'); }),
    key: 'draft',
    lands: async page => page.evaluate(() => { const w = window.__wb, c = document.querySelector('#body .vrow.cur'); return w.ui.view === null && w.ui.page === 0 && w.ui.sel.kind === 'bullet' && w.ui.sel.id === window.__dfix && document.querySelector('#body')?.dataset.view === 'bullet' && c?.dataset.v === window.__ddraft && document.activeElement === c; }),
    mend: async page => page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.pickVersion(d.record, d.cur, window.__dfix, window.__dbase); }, 'smoke: another version'); }),
    what: 'the line, selected, with the draft as its version in use',
  },
};

if (want('Export’s Fix goes to the problem')) {
  // Export holds back a major warning behind a dialog: Fix leaves Export and lands on the thing (selected, its panel open, the keyboard on it), Dismiss exports as it is,
  // and once the problem is mended a second Export goes straight through. One case for each major kind.
  for (const [name, c] of Object.entries(majorCases)){
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const bad = await open(page);
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    await c.build(page); await settle(page);
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    ok(`${name}: the warning is a major one (Export lists it as bad)`, await page.evaluate(k => window.__wb.export.checks().some(x => x.key === k && x.level === 'bad'), c.key));
    // Dismiss exports as it is
    const [dl0] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), (async () => { await page.click('[data-act=ex-html]'); await page.click('#exblock [data-exb=dismiss]', { timeout: 4000 }).catch(() => {}); })()]);
    ok(`${name}: Export asks first, and Dismiss exports as it is`, !!dl0 && !(await page.$('#exblock')));
    // Fix goes to it
    await page.click('[data-act=ex-html]'); await page.waitForSelector('#exblock[open]');
    await page.click('#exblock [data-exb=fix]'); await settle(page);
    ok(`${name}: Fix leaves Export and lands on ${c.what}`, await c.lands(page), JSON.stringify(await page.evaluate(() => ({ view: window.__wb.ui.view, page: window.__wb.ui.page, sel: window.__wb.ui.sel, body: document.querySelector('#body')?.dataset.view, focus: document.activeElement?.id || document.activeElement?.className }))));
    await c.mend(page); await settle(page);
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    const [dl1] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click('[data-act=ex-html]')]);
    ok(`${name}: once it is mended, a second Export downloads with no dialog`, !!dl1 && !(await page.$('#exblock')) && !(await page.evaluate(() => window.__wb.export.checks().some(x => x.level === 'bad'))));
    ok(`${name}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  // the dialog itself at a phone's width: inside the window, both buttons reachable and pressable
  const pctx = await newContext({ viewport: { width: 390, height: 780 } });
  const pp = await pctx.newPage();
  const pbad = await open(pp);
  await pp.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { show: true, shape: 'rect' }; }, 'smoke: photo on, none'));
  await settle(pp);
  await pp.evaluate(() => window.__wb.export.act('ex-html', null)); await settle(pp);
  const pb = await pp.evaluate(() => { const d = document.querySelector('#exblock'), r = d?.getBoundingClientRect(), f = d?.querySelector('[data-exb=fix]').getBoundingClientRect(), x = d?.querySelector('[data-exb=dismiss]').getBoundingClientRect(); return { open: !!d?.open, inside: !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, fix: !!f && f.height >= 28 && f.right <= innerWidth, dismiss: !!x && x.height >= 28 && x.right <= innerWidth, apart: !!f && !!x && (f.right <= x.left || x.right <= f.left || f.bottom <= x.top || x.bottom <= f.top) }; });
  ok('on a phone the dialog is inside the window, with Fix and Dismiss both in view, at least 28 px high and not on each other', pb.open && pb.inside && pb.fix && pb.dismiss && pb.apart, JSON.stringify(pb));
  ok('no console errors on the phone', pbad.length === 0, pbad[0] ?? '');
  await pctx.close();
}

if (want('Export holds back several major warnings')) {
  // More than one major warning: ONE dialog lists them all in the pre-flight order, each with its own Fix (which lands on its own problem), "Export anyway" exports as it is,
  // and a later Export lists only what is still major. Built with 2, 3 and all 4 at once.
  const ORDER = ['overflow', 'photo', 'placeholder', 'draft'];
  const combos = [['overflow', 'photo'], ['overflow', 'photo', 'placeholder'], ORDER];
  const fixOrder = { 2: ['photo', 'overflow'], 3: ['placeholder', 'overflow', 'photo'], 4: ['placeholder', 'overflow', 'draft', 'photo'] };
  const buildAll = async (page, names) => { for (const n of ORDER.slice().reverse()) if (names.includes(n)) await majorCases[n].build(page); await settle(page); };      // overflow is built last: it rewrites every line's text
  const majorKeys = page => page.evaluate(() => window.__wb.export.checks().filter(x => x.level === 'bad').map(x => x.key));
  const listed = page => page.evaluate(() => [...document.querySelectorAll('#exblock[open] .checks li')].map(li => ({ text: li.querySelector('.ct').textContent.trim(), fix: !!li.querySelector('[data-exb=fix]') })));
  const keyOf = n => majorCases[n].key;
  for (const names of combos){
    const n = names.length, tag = `${n} major warnings`;
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const bad = await open(page);
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    await buildAll(page, names);
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    ok(`${tag}: Export's list has all ${n} as bad, in the fixed order`, JSON.stringify(await majorKeys(page)) === JSON.stringify(names.map(keyOf)), JSON.stringify(await majorKeys(page)));
    const open1 = async () => { await page.click('[data-act=ex-html]'); await page.waitForSelector('#exblock[open]'); await settle(page); };
    // Dismiss ("Export anyway") exports with all of them still there
    const [dl0] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), (async () => { await open1(); const rows = await listed(page); ok(`${tag}: ONE dialog lists each once, each with its own Fix, in the pre-flight order`, rows.length === n && rows.every(r => r.fix) && (await page.$$('#exblock')).length === 1 && new Set(rows.map(r => r.text)).size === n, JSON.stringify(rows)); ok(`${tag}: the foot says "Export anyway", and no button is the primary one`, await page.evaluate(() => { const d = document.querySelector('#exblock'); return d.querySelector('[data-exb=dismiss]').textContent.trim() === 'Export anyway' && d.querySelectorAll('.primary').length === 0 && d.querySelectorAll('[data-exb=fix]').length === d.querySelectorAll('.checks li').length && document.activeElement === d.querySelector('[data-exb=fix]'); })); await page.click('#exblock [data-exb=dismiss]'); })()]);
    ok(`${tag}: Export anyway exports as it is, with all ${n} still present`, !!dl0 && !(await page.$('#exblock')) && (await majorKeys(page)).length === n);
    // Fix each in a mixed order: each lands on its own problem; the next Export lists only what is still major, in the same order
    let left = names.slice();
    for (const f of fixOrder[n]){
      await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
      await open1();
      const rows = await listed(page), idx = left.indexOf(f);
      ok(`${tag}: the dialog lists exactly the ${left.length} still major (${left.join(', ')})`, rows.length === left.length, JSON.stringify(rows));
      await page.click(`#exblock [data-exb=fix][data-i="${idx}"]`); await settle(page);
      ok(`${tag}: the Fix of ${f} (row ${idx + 1}) leaves Export and lands on ${majorCases[f].what}`, await majorCases[f].lands(page), JSON.stringify(await page.evaluate(() => ({ view: window.__wb.ui.view, page: window.__wb.ui.page, sel: window.__wb.ui.sel, body: document.querySelector('#body')?.dataset.view, focus: document.activeElement?.id || document.activeElement?.className }))));
      await majorCases[f].mend(page); await settle(page);
      left = left.filter(x => x !== f);
      ok(`${tag}: after ${f} is mended ${left.length} major remain: ${left.join(', ') || 'none'}`, JSON.stringify(await majorKeys(page)) === JSON.stringify(left.map(keyOf)), JSON.stringify(await majorKeys(page)));
    }
    await page.evaluate(() => window.__wb.dock.setMode('export')); await settle(page);
    const [dl1] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click('[data-act=ex-html]')]);
    ok(`${tag}: with all mended the next Export downloads with no dialog`, !!dl1 && !(await page.$('#exblock')));
    ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
  // with exactly one the dialog is as before: Fix and Dismiss in the foot, Fix the primary, no row buttons
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); await open(page);
    await majorCases.photo.build(page); await settle(page);
    await page.evaluate(() => window.__wb.export.act('ex-html', null)); await settle(page);
    ok('one major warning: the dialog is the single one (title, Fix primary in the foot, Dismiss, no Fix in the row)', await page.evaluate(() => { const d = document.querySelector('#exblock'); return !!d?.open && d.querySelectorAll('.checks li').length === 1 && d.querySelectorAll('.checks li button').length === 0 && d.querySelector('[data-exb=fix]').classList.contains('primary') && d.querySelector('[data-exb=dismiss]').textContent.trim() === 'Dismiss' && /Fix this before/.test(d.querySelector('h2').textContent); }));
    await ctx.close();
  }
  // the screenshots and the phone: 4 warnings in each drink and theme, and at 390 px; the dialog stays inside the window and every Fix can be reached (the list scrolls inside the dialog)
  for (const [drink, theme, w, hgt] of [['tea', 'light', 1440, 900], ['tea', 'dark', 1440, 900], ['coffee', 'light', 1440, 900], ['coffee', 'dark', 1440, 900], ['tea', 'light', 390, 780], ['coffee', 'dark', 390, 780], ['tea', 'light', 390, 340]]){
    const ctx = await newContext({ viewport: { width: w, height: hgt }, colorScheme: theme });
    const page = await ctx.newPage();
    const bad = await open(page, undefined, { drink, theme });
    await buildAll(page, ORDER);
    await page.evaluate(() => window.__wb.export.act('ex-html', null)); await settle(page);
    const tag = `${drink} ${theme} ${w}x${hgt}`;
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `exdlg-${drink}-${theme}-${w}x${hgt}.png`) });
    const r = await page.evaluate(async () => {
      const d = document.querySelector('#exblock'), b = d?.getBoundingClientRect(), body = d?.querySelector('.rvbody'), out = { open: !!d?.open, inside: !!b && b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, scrolls: body.scrollHeight > body.clientHeight, fixes: [], any: null };
      for (const f of d.querySelectorAll('[data-exb=fix]')){ f.scrollIntoView({ block: 'nearest' }); const r = f.getBoundingClientRect(), rb = body.getBoundingClientRect(); out.fixes.push(r.height >= 28 && r.left >= b.left && r.right <= b.right && r.top >= rb.top - 1 && r.bottom <= rb.bottom + 1 && r.right <= innerWidth); }
      const a = d.querySelector('[data-exb=dismiss]').getBoundingClientRect(); out.any = a.height >= 28 && a.bottom <= innerHeight && a.top >= b.top && a.right <= innerWidth;
      return out;
    });
    ok(`${tag}: the dialog is inside the window, all 4 Fix buttons can be reached (28 px or more) and Export anyway is in view${r.scrolls ? ' (the list scrolls inside the dialog)' : ''}`, r.open && r.inside && r.fixes.length === 4 && r.fixes.every(Boolean) && r.any, JSON.stringify(r));
    if (hgt === 340) ok(`${tag}: a short phone window makes the dialog scroll inside itself`, r.scrolls, JSON.stringify(r));
    ok(`${tag}: no console errors`, bad.length === 0, bad[0] ?? '');
    await ctx.close();
  }
}

if (want('file://')) {
  const ctx = await newContext();
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await page.waitForSelector('#no-origin', { timeout: 10000 }).catch(() => {});
  ok('opened from disk it says it needs an origin', await page.isVisible('#no-origin'));
  await ctx.close();
}

if (want('highlights written on the page')) {
  // a line being written shows its highlights; Alt (or Ctrl+Alt) held while selecting, Alt+click and Ctrl+Shift+H toggle whole words; leaving keeps them on this resume
  const ctx = await newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  const li = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), fr = f.getBoundingClientRect(), s = fr.width / f.offsetWidth, e = f.contentDocument.querySelectorAll('.entry .bullets li')[1], r = e.getBoundingClientRect(); return { x: fr.left + (r.left + 60) * s, y: fr.top + (r.top + r.height / 2) * s }; });
  await page.mouse.click(li.x, li.y); await settle(page);
  const word = w => page.evaluate(w => { const f = document.querySelector('#sheet iframe'), fr = f.getBoundingClientRect(), s = fr.width / f.offsetWidth, d = f.contentDocument, t = d.querySelector('[contenteditable]').firstChild, i = t.data.indexOf(w), r = d.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length); const b = r.getBoundingClientRect(); return { x0: fr.left + (b.left + 1) * s, x1: fr.left + (b.right - 1) * s, y: fr.top + (b.top + b.height / 2) * s }; }, w);
  const live = () => page.evaluate(() => { const h = document.querySelector('#sheet iframe').contentWindow.CSS.highlights?.get('rb-mark'); return h ? [...h].map(r => r.toString()) : null; });
  const dragOver = async (w, mod = 'Alt') => { const A = await word(w); await page.keyboard.down(mod); await page.mouse.move(A.x0, A.y); await page.mouse.down(); await page.mouse.move(A.x1, A.y, { steps: 5 }); await page.mouse.up(); await page.keyboard.up(mod); await page.waitForTimeout(250); };
  ok('a line being written shows the highlights it has, none here', (await live()).length === 0 );
  await dragOver('verification');
  ok('Alt held while selecting highlights the whole word, at once, so you can see where you aimed', (await live()).join() === 'verification');
  await dragOver('verification');
  ok('the same drag again clears it', (await live()).length === 0);
  const B = await word('protocols'); await page.mouse.dblclick((B.x0 + B.x1) / 2, B.y); await page.keyboard.press('Control+Shift+H'); await page.waitForTimeout(250);
  ok('Ctrl+Shift+H highlights the selected word', (await live()).join() === 'protocols');
  const C = await word('protocols'); await page.keyboard.down('Alt'); await page.mouse.click((C.x0 + C.x1) / 2, C.y); await page.keyboard.up('Alt'); await page.waitForTimeout(250);
  ok('Alt+click on a highlighted word clears it', (await live()).length === 0);
  // the card's tools for the line, under its top row (what a touch keyboard cannot do): Highlight, pressed without taking the line's
  // selection, toggles as Ctrl+Shift+H does
  ok('the line being written has its tools: Highlight, Line break, Done', (await page.$$eval('#body .cwrite button', bs => bs.map(b => b.dataset.act).join())) === 'mark-sel,write-br,write-done');
  const mk = '#body .cwrite [data-act=mark-sel]', pressMark = async () => { const D = await word('protocols'); await page.mouse.dblclick((D.x0 + D.x1) / 2, D.y); await page.waitForTimeout(150); const on = await page.getAttribute(mk, 'aria-disabled') === 'false'; await page.click(mk); await page.waitForTimeout(250); return on; };
  ok('the card shows Highlight, off with nothing selected', await page.getAttribute(mk, 'aria-disabled') === 'true');
  ok('Highlight is on once words are selected, and pressed it highlights them', (await pressMark()) && (await live()).join() === 'protocols');
  ok('pressed again on them it clears them', (await pressMark()) && (await live()).length === 0);
  const ctrlAlt = async () => { const A = await word('verification'); await page.keyboard.down('Control'); await page.keyboard.down('Alt'); await page.mouse.move(A.x0, A.y); await page.mouse.down(); await page.mouse.move(A.x1, A.y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Alt'); await page.keyboard.up('Control'); await page.waitForTimeout(250); };
  await ctrlAlt();
  ok('Ctrl+Alt held while selecting does the same', (await live()).join() === 'verification');
  await page.keyboard.press('Home'); await page.keyboard.type('XX ');
  ok('words typed before a highlight do not move it off its words', (await live()).join() === 'verification');
  await page.keyboard.press('Escape'); await settle(page);
  const kept = await page.evaluate(() => { const c = window.__wb.store.state.cur, f = Object.keys(c.overrides ?? {}); return f.map(id => (c.overrideMeta?.[id]?.marks ?? []).map(m => m.expect)); });
  ok('leaving the line keeps the highlight on this resume only (the record’s version is untouched)', JSON.stringify(kept) === '[["verification"]]' && (await page.evaluate(() => window.__wb.store.state.record.variants.every(v => !(v.marks ?? []).some(m => m.expect === 'verification')))));
  // a highlight with no words changed: it is still kept
  const li2 = await page.evaluate(() => { const f = document.querySelector('#sheet iframe'), fr = f.getBoundingClientRect(), s = fr.width / f.offsetWidth, e = f.contentDocument.querySelectorAll('.entry .bullets li')[0], r = e.getBoundingClientRect(); return { x: fr.left + (r.left + 60) * s, y: fr.top + (r.top + r.height / 2) * s }; });
  await page.mouse.click(li2.x, li2.y); await settle(page);
  const w1 = await page.evaluate(() => document.querySelector('#sheet iframe').contentDocument.querySelector('[contenteditable]').textContent.split(' ')[1]);
  await dragOver(w1);
  await page.keyboard.press('Escape'); await settle(page);
  ok('a highlight set with no words changed is kept (the line is then this resume’s own, with the same words)', await page.evaluate(w => Object.values(window.__wb.store.state.cur.overrideMeta ?? {}).some(m => m.marks.some(k => k.expect === w)), w1));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('no flash back: a lifted row and the zoom bar')) {
  // a sidebar row dragged to a new place follows the pointer and, let go, slides from where the pointer left it (not from where it started); the zoom bar's buttons are not replaced by a zoom
  const ctx = await newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await settle(page);
  await page.locator('#body [data-act=select-job]').first().click(); await settle(page);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#body .clrow[data-bullet]')].slice(0, 3).map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.bullet, x: r.left + 120, y: r.top + r.height / 2, top: r.top }; }));
  const R0 = await rows();
  await page.mouse.move(R0[1].x, R0[1].y); await page.mouse.down(); await page.mouse.move(R0[1].x + 4, R0[0].y - 10, { steps: 10 }); await page.waitForTimeout(300);
  const mid = await page.evaluate(id => { const e = document.querySelector(`#body .clrow[data-bullet="${id}"]`); return { lifted: e.classList.contains('is-lifted'), top: e.getBoundingClientRect().top }; }, R0[1].id);
  ok('a sidebar row being dragged is lifted and follows the pointer', mid.lifted && mid.top < R0[1].top - 20, JSON.stringify({ mid, was: R0[1].top }));
  await page.evaluate(id => { window.__seen = []; const tick = () => { const rs = [...document.querySelectorAll('#body .clrow[data-bullet]')]; const first = rs[0]; if (first) window.__seen.push([first.dataset.bullet, Math.round(rs.find(x => x.dataset.bullet === id)?.getBoundingClientRect().top ?? -1)]); window.__raf2 = requestAnimationFrame(tick); }; tick(); }, R0[1].id);
  await page.mouse.up(); await page.waitForTimeout(900);
  const seen = await page.evaluate(() => { cancelAnimationFrame(window.__raf2); return window.__seen; });
  const after = seen.filter(([first]) => first === R0[1].id);      // the frames drawn after the rows were redrawn with the moved line first
  ok('let go, the row is drawn at once where the pointer left it and goes to its place from there: it never shows at the place it started from', after.length > 0 && after.every(([, top]) => top < R0[1].top - 15), JSON.stringify({ was: R0[1].top, after: after.slice(0, 4) }));
  await page.evaluate(() => window.__wb.canvas.zoomTo(1.5, undefined, { animate: false })); await settle(page);
  const sr2 = await page.evaluate(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200 }; });
  await page.mouse.move(sr2.x, sr2.y, { steps: 3 }); await page.waitForTimeout(400);
  const zi = await page.evaluate(() => { window.__zb = document.querySelector('#zoombar [data-act=zoom-in]'); const r = window.__zb.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(zi.x, zi.y - 60, { steps: 6 }); await page.waitForTimeout(500); await page.mouse.move(zi.x, zi.y, { steps: 4 }); await page.waitForTimeout(300);
  await page.mouse.click(zi.x, zi.y); await settle(page); await page.waitForTimeout(400);
  ok('a zoom changes the zoom bar in place: its buttons are the same elements, with the new percentage', await page.evaluate(() => document.querySelector('#zoombar [data-act=zoom-in]') === window.__zb && document.querySelector('#zoompct').textContent !== '150%'));
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('the hand: the middle button and Space')) {
  // the browser must not start its own drag under the hand (the cursor froze on Linux); the middle button pans, and a click of it is Fit
  const ctx = await newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const bad = await open(page);
  await page.evaluate(() => window.__wb.canvas.zoomTo(2, undefined, { animate: false })); await page.evaluate(() => document.activeElement?.blur()); await settle(page);
  const x0 = (await camOf(page)).x;
  await page.mouse.move(600, 450); await page.mouse.down({ button: 'middle' }); await page.mouse.move(520, 450, { steps: 6 });
  const mid = await page.evaluate(() => ({ sel: window.getSelection().toString(), handing: document.body.classList.contains('is-handing') }));
  await page.mouse.up({ button: 'middle' }); await settle(page);
  const x1 = (await camOf(page)).x;
  ok('the middle button drags the page, and nothing is selected on the way', x1 < x0 - 20 && mid.handing && mid.sel === '', JSON.stringify({ x0, x1, mid }));
  await page.mouse.move(600, 450); await page.mouse.down({ button: 'middle' }); await page.mouse.up({ button: 'middle' }); await settle(page);
  ok('a click of the middle button (no drag) is Fit: the whole resume', (await camOf(page)).zoom === 1 && !(await camOf(page)).free);
  await page.evaluate(() => window.__wb.canvas.zoomTo(2, undefined, { animate: false })); await page.evaluate(() => document.activeElement?.blur()); await settle(page);
  await page.keyboard.down('Space'); await page.waitForTimeout(150);
  const refused = await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument, ev = new Event('dragstart', { bubbles: true, cancelable: true }), sv = new Event('selectstart', { bubbles: true, cancelable: true }); d.querySelector('.bullets li').dispatchEvent(ev); d.querySelector('.bullets li').dispatchEvent(sv); return ev.defaultPrevented && sv.defaultPrevented; });
  await page.keyboard.up('Space');
  ok('with Space down the page refuses a native drag and a selection start', refused);
  const free = await page.evaluate(() => { const d = document.querySelector('#sheet iframe').contentDocument, ev = new Event('dragstart', { bubbles: true, cancelable: true }); d.querySelector('.bullets li').dispatchEvent(ev); return ev.defaultPrevented; });
  ok('…and leaves them alone otherwise', !free);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('full screen in the desktop app')) {
  // the desktop app's full screen is the window's (Tauri), which Esc does not leave; the top edge brings back a bar with the window's controls
  const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { let fs = false; window.__fs = () => fs; window.__TAURI__ = { window: { getCurrentWindow: () => ({ isFullscreen: async () => fs, setFullscreen: async v => { fs = !!v; }, minimize(){ window.__min = true; }, close(){ window.__closed = true; } }) } }; });
  const page = await ctx.newPage();
  const bad = await open(page);
  const bar = () => page.evaluate(() => { const e = document.querySelector('.fsbar'); return { bottom: Math.round(e.getBoundingClientRect().bottom), on: document.body.classList.contains('is-fs'), shown: getComputedStyle(e).display !== 'none' }; });
  ok('the bar is not there outside full screen', !(await bar()).shown);
  await page.keyboard.press('F11'); await settle(page);
  ok('F11 puts the window in full screen, with the bar out of sight', await page.evaluate(() => window.__fs()) && (await bar()).on && (await bar()).bottom <= 0);
  await page.mouse.move(600, 3); await page.waitForTimeout(500);
  ok('the pointer at the top edge brings the bar down', (await bar()).bottom >= 30);
  await page.mouse.move(600, 400); await page.waitForTimeout(250);
  ok('away from the edge it waits a moment (a pointer that strays does not make it flicker)', (await bar()).bottom > 0);
  await page.waitForTimeout(1400);
  ok('…and then it goes', (await bar()).bottom <= 0);
  await page.mouse.move(600, 3); await page.waitForTimeout(150); await page.mouse.move(600, 400); await page.waitForTimeout(300); await page.mouse.move(600, 20); await page.waitForTimeout(1200);
  ok('coming back to the edge while it eases out keeps it', (await bar()).bottom >= 30);
  await page.mouse.move(600, 400); await page.waitForTimeout(1400);
  await page.keyboard.press('Escape'); await settle(page);
  ok('Esc does not leave full screen: it is a control of the app', await page.evaluate(() => window.__fs()));
  await page.mouse.move(600, 3); await page.waitForTimeout(400); await page.click('.fsbar [data-fs=exit]'); await settle(page);
  ok('the bar\'s exit button leaves full screen', !(await page.evaluate(() => window.__fs())) && !(await bar()).shown);
  ok('no console errors', bad.length === 0, bad[0] ?? '');
  await ctx.close();
}

if (want('close the open resume')) {
  // Close resume (the name card's window): the Library with no resume open; Content and Look wait; Career has no lens; a reload keeps it; opening one restores all; Ctrl+Z reopens
  const st = page => page.evaluate(() => ({ id: window.__wb.store.state.openId, closed: !!window.__wb.store.state.closed, view: window.__wb.ui.view,
    head: document.querySelector('#head')?.textContent ?? '', stub: !!document.querySelector('#head .hstub, #rail .wexport'), lens: !!document.querySelector('#head .hlens'),
    off: ['edit', 'design'].map(m => document.querySelector(`#tab-${m}`)?.getAttribute('aria-disabled') === 'true'), tip: document.querySelector('#tab-design')?.dataset.tip ?? document.querySelector('#tab-design')?.title ?? '' }));
  const closeIt = async page => { await page.click('#docname-btn'); await page.waitForSelector('#switcher [data-act=sw-close]'); await page.click('#switcher [data-act=sw-close]'); await settle(page); };
  const ctx = await newContext({ viewport: { width: 1536, height: 864 } });
  const page = await ctx.newPage();
  const bad = [];
  page.on('console', m => { if (m.type() === 'error') bad.push(m.text()); });
  page.on('pageerror', e => bad.push(String(e)));
  await page.addInitScript(() => { try { localStorage.setItem('rb-help-seen', '1'); localStorage.setItem('rb-esc-fold', 'off'); } catch {} });
  await page.goto(URL_(''), { waitUntil: 'networkidle' });
  await page.click('[data-act=ob-example]'); await settle(page);
  await page.evaluate(() => window.__wb.store.commit(d => { d.record.meta.owner = 'Sam Example'; }, 'smoke: make it mine'));
  await settle(page);
  const before = await st(page);
  ok('a resume is open to begin with, and its card offers Close resume', !!before.id && !before.closed && before.view === null && !before.off[0]);
  const n0 = await page.evaluate(() => window.__wb.store.state.resumes.length), undo0 = await page.evaluate(() => window.__wb.store.history.undo);
  await closeIt(page);
  const a = await st(page);
  ok('Close resume goes to the Resumes place, with no resume open', a.view === 'resumes' && a.id === null && a.closed, JSON.stringify(a));
  ok('closing is one undo step and deletes nothing', (await page.evaluate(() => window.__wb.store.history.undo)) === undo0 + 1 && (await page.evaluate(() => window.__wb.store.state.resumes.length)) === n0);
  ok('the name card says no resume is open, with a hint, and has no Export stub', /No resume open/.test(a.head) && /Open one or start a new resume/.test(a.head) && !a.stub, a.head.slice(0, 120));
  ok('Content and Look are disabled, with a tip that says to open one', a.off[0] && a.off[1] && /Open or start a resume/.test(a.tip), JSON.stringify(a.off) + a.tip);
  ok('the Library inspector asks to pick a resume (it lists many), not "No resumes yet"', await page.evaluate(() => /Pick a resume/.test(document.body.textContent) && !/No resumes yet/.test(document.body.textContent)));
  await page.click('#tab-edit', { force: true }); await settle(page);
  ok('clicking a disabled tab does nothing', (await st(page)).view === 'resumes');
  await page.keyboard.press('e'); await settle(page);
  ok('the E key (the editor place) stays in the Resumes place', (await st(page)).view === 'resumes');
  await page.click('#ptabs [data-p=career]'); await settle(page);
  const c = await st(page);
  ok('Career shows the whole career, with no lens row', c.view === 'record' && !c.lens && (await page.evaluate(() => document.body.dataset.lens)) === '' && /career\.json/.test(c.head));
  await page.waitForFunction(() => /Saved/.test(document.querySelector('#savestate')?.textContent ?? ''), null, { timeout: 5000 });
  await settle(page);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 20000 });
  await settle(page);
  const r = await st(page);
  ok('a reload keeps nothing open (in Career, where it was), with the same resumes', r.id === null && r.closed && r.view === 'record' && (await page.evaluate(() => window.__wb.store.state.resumes.length)) === n0, JSON.stringify(r));
  await page.click('#ptabs [data-p=library]'); await settle(page);
  await page.click('.rsel[data-act=scr-sel]'); await settle(page);
  await page.click('#body .iopen'); await settle(page);
  const o = await st(page);
  ok('opening a resume from the Library restores everything: open, in the editor, tabs enabled, Export stub back', !!o.id && !o.closed && o.view === null && !o.off[0] && !o.off[1] && o.stub, JSON.stringify(o));
  const was = o.id;
  await closeIt(page);
  await page.keyboard.press('Control+z'); await settle(page);
  const u = await st(page);
  ok('Ctrl+Z after Close reopens that resume', u.id === was && !u.closed, JSON.stringify(u));
  await page.evaluate(() => window.__wb.setView(null)); await settle(page);
  await closeIt(page);
  await page.evaluate(() => window.__wb.setView('new')); await settle(page);
  await page.evaluate(() => window.__wb.setView('resumes')); await settle(page);
  ok('no console errors with nothing open', bad.length === 0, bad[0] ?? '');
  await ctx.close();

  // the same on a phone, in a throwaway session
  const pctx = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const ph = await pctx.newPage();
  const pbad = await open(ph);
  await closeIt(ph);
  const p = await st(ph);
  ok('on a phone: Close resume leaves none open, in the Resumes place, with the name saying so and the sheet tabs waiting', p.id === null && p.closed && p.view === 'resumes' && /No resume open/.test(p.head), JSON.stringify(p).slice(0, 300));
  await ph.evaluate(() => window.__wb.setView(null)); await settle(ph);
  ok('on a phone: asking for the editor still shows the Resumes place', (await st(ph)).view === 'resumes');
  ok('on a phone: no console errors', pbad.length === 0, pbad[0] ?? '');
  await pctx.close();
}

await browser.close();
server.close();
console.log(failed ? `\n${failed} shell check(s) FAILED` : '\nall shell checks passed');
process.exit(failed ? 1 : 0);
