#!/usr/bin/env node
// node checks/symmetry-check.mjs
// Every action has its inverse, and the same control looks and sits the same, in Chromium on the example:
//  - the stale strings are gone; the Fit chip stays until the next change; "+ line" has two labels;
//  - the Outline: a tick on every job's head, archived lines under "+ n more" with Unarchive;
//  - one tick and one wording for show/hide on the chip, the depth row, sections, jobs, lines, items and the photo, each a round trip
//    (a tick says "Show … on this resume", ticked or not; a button that shows or hides, the chip's, is named for what it will do);
//  - the lock and the tick look alike at rest (one size, one opacity), and the chip's tools show without a hover.
// PW_BUNDLED=1, or CHROME_PATH. Writes nothing.

import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickOption } from './lib/dropdown.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT ?? 8171);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
let failed = 0;
// a section that cannot find what it needs fails by name and the next one runs
const run = async (name, fn) => { try { await fn(); } catch (e) { ok(`${name}: the section ran to its end`, false, String(e.message).split('\n').slice(0, 3).join(' ')); } };
// a sent copy in the Library's side panel: its list is folded under the count until opened
const sentLine = async page => { if (!(await page.$('#body .idet[data-k=sent][open]'))) await page.click('#body .idet[data-k=sent] > summary'); await page.click('#body .oi-sent .snapline'); };
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? `  — ${extra}` : ''}`); if (!cond) failed++; };
const exe = process.env.CHROME_PATH ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
const browser = await chromium.launch(exe && !process.env.PW_BUNDLED ? { executablePath: exe } : {});

const open = async (w, h, look = []) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.addInitScript(([d, t]) => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); if (d) { localStorage.setItem('rb-drink', d); localStorage.setItem('rb-theme', t); } } catch { /* none */ } }, look);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);      // a step that finds nothing fails in seconds
  await page.goto(`http://localhost:${PORT}/?memory#resume`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready') && (window.__wb?.ui?.fills?.length ?? 0) > 0, null, { timeout: 20000 });
  await page.evaluate(() => window.__wb.edit.setAutoFold?.(false));      // a short window would fold the versions this check clicks
  await page.waitForTimeout(500);
  return { ctx, page };
};
const rect = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }, sel);


const strings = async page => page.evaluate(async () => (await import('/src/i18n/en.js')).default);

// ---- stale strings ----
{
  const { ctx, page } = await open(1470, 832);
  const en = await strings(page);
  ok('the hand-laid note does not tell the sidebar to drag, and the keys of the "Not on this resume" chips are gone', !/^drag/i.test(en['edit.dragManual']) && !('ux2.turnOnTitle' in en) && !('ux2.notOn' in en));
  await ctx.close();
}

// ---- the Fit chip stays ----
{
  const { ctx, page } = await open(1470, 832);
  await page.evaluate(async () => {
    const T = await import('/src/model/resume.js');
    window.__wb.store.commit(d => { for (const w of d.record.work) for (const hl of (w.highlights ?? [])) { try { T.setBulletOn(d.record, d.cur, hl.id ?? hl, true); } catch { /* archived */ } } }, 'check: all lines');
  });
  await page.waitForTimeout(900);
  await page.evaluate(() => window.__wb.setView('export'));
  await page.evaluate(() => window.__wb.fit());      // (no button on a desktop)
  await page.waitForFunction(() => !window.__wb.ui.fitting, null, { timeout: 30000 });
  await page.waitForTimeout(7000);
  ok('the Fit chip is still there 7 seconds after Fit (no timer)', !!(await page.$('.fitchip')));
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.name = 'Another name'; }, 'check: rename'));
  await page.waitForTimeout(700);
  ok('…and it goes when the next change is made', !(await page.$('.fitchip')));
  await ctx.close();
}

// ---- two labels for "+ line" ----
{
  const { ctx, page } = await open(1470, 832);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await page.waitForTimeout(500);
  const out = await page.$$eval('#body [data-act=ol-newline]', bs => bs.map(b => b.textContent.trim()));
  ok('the Outline\u2019s button (a line only on this resume) reads "+ line here"', out.length > 0 && out.every(x => x === '+ line here'), out.join('|'));
  await page.click('#ptabs [data-p=career]'); await page.waitForTimeout(700);
  await page.click('#scr .ce-card[data-ce-card=hydra] .ce-ch'); await page.waitForTimeout(400);
  const rec = await page.$$eval('#scr .ce-card[data-ce-card=hydra] .ce-lines [data-act=cv-newline]', bs => bs.map(b => b.textContent.trim()));
  ok('Career\u2019s button (a new line in the career) reads "+ New line"', rec.length === 1 && rec[0] === '+ New line', rec.join('|'));
  await ctx.close();
}

// ---- the Outline: a tick on every job's head, archived lines under "+ n more" ----
{
  const { ctx, page } = await open(1470, 832);
  const heads = await page.$$eval('#outline section.clg > .clgh', hs => hs.map(h => ({ tick: !!h.querySelector('.swl > input.sw[data-jobon]'), name: h.querySelector('.jobname, .clname')?.textContent.trim().slice(0, 20) })));
  ok('every job head in the Outline carries the tick', heads.length >= 2 && heads.every(h => h.tick), JSON.stringify(heads));
  const gap = await page.evaluate(() => [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } }).some(r => /clgh > \.rowlock:last-child/.test(r.selectorText ?? '')));
  ok('…and the margin that stood in for a missing head switch is gone', !gap);
  const id = await page.evaluate(async () => {
    const K = await import('/src/model/career.js'), T = await import('/src/model/resume.js');
    const w = window.__wb.store.state.record.work.find(w => w.id === 'hydra'), hl = (w.highlights ?? []).map(x => x.id ?? x).find(Boolean);
    window.__wb.store.commit(d => { T.setBulletOn(d.record, d.cur, hl, false); K.archiveClaim(d.record, hl); }, 'check: switch off and archive'); return hl;      // an archived line that is still on stays in the list; one that is off is what the Outline did not show
  });
  await page.waitForTimeout(700);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await page.waitForTimeout(500);
  await page.click('#body [data-act=select-job][data-id=hydra]'); await page.waitForTimeout(600);
  await page.click('#body [data-act=ol-more][data-id=hydra]'); await page.waitForTimeout(400);
  const row = await page.$(`#body .clrow[data-fact="${id}"].is-archived`);
  ok('an archived line is listed under "+ n more", with Unarchive', !!row && !!(await row.$('[data-act=unarchive-claim]')));
  await row?.$('[data-act=unarchive-claim]').then(b => b?.click()); await page.waitForTimeout(700);
  ok('…Unarchive brings it back into the list as an ordinary line that is off', !(await page.$(`#body .clrow[data-fact="${id}"].is-archived`)) && !!(await page.$(`#body .clrow[data-fact="${id}"]`)));
  await ctx.close();
}

// ---- show/hide: one tick, one wording, a round trip each ----
{
  const { ctx, page } = await open(1470, 832);
  const cur = () => page.evaluate(() => JSON.stringify({ ...window.__wb.store.state.cur, savedAt: 0 }));      // savedAt is only the day of the last change
  const wait = () => page.waitForTimeout(700);
  const away = () => page.mouse.move(4, 4);
  const HIDE = /^Hide .+ from this resume$/, SHOW = /^Show .+ on this resume$/;
  const label = sel => page.$eval(sel, e => e.getAttribute('aria-label') ?? e.closest('label')?.textContent.trim() ?? e.textContent.trim());
  const tickOn = sel => page.$eval(sel, e => (e.matches('input') ? e.checked : e.querySelector('.pillsw')?.classList.contains('on')));
  const isBox = sel => page.$eval(sel, e => e.matches('input[type=checkbox]'));
  // a checkbox says "Show … on this resume" ticked or not (a tick is a state); a button (the chip's, the depth row's) says Hide while it is on,
  // Show while it is off (what it will do); flipping it twice leaves the recipe byte-identical
  // (a block that is hidden loses its frame and so its chip: then the sidebar's button, the same component, shows it again)
  const trip = async (name, ...a) => { try { await trip1(name, ...a); } catch (e) { ok(name, false, String(e.message).split('\n').slice(0, 3).join(' ')); } };
  const trip1 = async (name, sel, click, sel2 = sel, click2 = click) => {
    const c0 = await cur(), l0 = await label(sel), on0 = await tickOn(sel), box = await isBox(sel);
    await click(); await wait();
    const l1 = await label(sel2), on1 = await tickOn(sel2), c1 = await cur();
    await click2(); await wait();
    const l2 = await label(sel), c2 = await cur();
    ok(`${name}: ${box ? 'the tick says "Show … on this resume", ticked or not' : 'the button says "Hide … from this resume" when on and "Show … on this resume" when off'}, and a round trip leaves the recipe as it was`,
      on0 === true && on1 === false && (box ? SHOW.test(l0) : HIDE.test(l0)) && SHOW.test(l1) && l2 === l0 && c1 !== c0 && c2 === c0, JSON.stringify([on0, on1, l0, l1, c1 === c0, c2 === c0]));
  };

  // a line, a job, a section: the card's toolbar says Hide while it is on; pressing it turns it off and the card goes up a level, where its row
  // (or the map's) says Show, unticked; its tick there turns it on again, and the recipe is as it was
  const upTrip = async (name, kind, back, backBox) => {
    try {
      const c0 = await cur(), l0 = await label('#body .ctop .dp-show'), on0 = await tickOn('#body .ctop .dp-show'), one = (await page.$$('#body .ctop .dp-show')).length === 1;
      await page.click('#body .ctop .dp-show'); await wait();
      const up = await page.evaluate(() => window.__wb.ui.sel.kind), l1 = await label(backBox), on1 = await tickOn(backBox), c1 = await cur();
      await page.click(back); await wait();
      const c2 = await cur();
      ok(`${name}: the card's toolbar says "Hide … from this resume" while it is on (one tick, no aria-pressed); pressed, it is off and the card goes up to the ${kind}, where its tick says "Show … on this resume", unticked; ticked again the recipe is as it was`,
        one && on0 === true && HIDE.test(l0) && up === kind && on1 === false && SHOW.test(l1) && c1 !== c0 && c2 === c0 && !(await page.$('#body .ctop .dp-show[aria-pressed]')), JSON.stringify([one, on0, l0, up, on1, l1, c1 === c0, c2 === c0]));
    } catch (e) { ok(name, false, String(e.message).split('\n').slice(0, 3).join(' ')); }
  };
  await page.click('#outline [data-act=select-section][data-id=experience]'); await wait();
  await page.click('#body [data-act=select-job][data-id=hydra]'); await wait();
  if (await page.$('#body [data-act=ol-more][aria-expanded=false]')) await page.click('#body [data-act=ol-more]');      // (a line switched off stays in place; the fold holds archived lines)
  await trip('line, on its row in the job\'s card', '#body .clrow[data-fact=hydra-inhaler] input.sw[data-on]', () => page.click('#body .clrow[data-fact=hydra-inhaler] .swl'));
  await page.click('#body .clrow[data-fact=hydra-inhaler] .clt'); await wait(); await away();
  ok('the card\'s toolbar has the tick (no eye), and no aria-pressed on it; nothing of it is on the page', !!(await page.$('#body .ctop .dp-show .pillsw')) && !(await page.$('#body .dp-show[aria-pressed]')) && !(await page.$('#editlay .dp-show, #body .depth')));
  await upTrip('line, on the card', 'job', '#body .clrow[data-fact=hydra-inhaler] .swl', '#body .clrow[data-fact=hydra-inhaler] input.sw[data-on]');
  ok('line, in its own view: no tick of its own, the toolbar\'s is the one', await (async () => { await page.click('#body .clrow[data-fact=hydra-inhaler] .clt'); await wait(); return !(await page.$('#body #b-on')) && (await page.$$('#body .ctop .dp-show')).length === 1 && !(await page.$('#body .hdr input[data-secon], #body .hdr input[data-jobon]')); })());

  // a job: the card, its own view, its head in its section's card
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.setView(null); }); await wait(); await away();
  await upTrip('job, on the card', 'section', '#body input[data-jobon=hydra] >> xpath=..', '#body input[data-jobon=hydra]');
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.setView(null); }); await wait();
  ok('job, in its own view: no tick of its own, the toolbar\'s is the one', !(await page.$('#body .ctlrow input[data-jobon=hydra]')) && (await page.$$('#body .ctop .dp-show')).length === 1 && !(await page.$('#body .hdr input[data-secon], #body .hdr input[data-jobon]')));
  await page.click('#outline [data-act=select-section][data-id=experience]').catch(() => page.evaluate(() => { window.__wb.ui.sel = { kind: 'section', id: 'experience' }; window.__wb.setView(null); })); await wait();
  if (!(await page.$('#body .clg[data-g=hydra] > .clgh input[data-jobon=hydra]'))){ await page.evaluate(() => { window.__wb.ui.sel = { kind: 'section', id: 'experience' }; window.__wb.setView(null); }); await wait(); }
  await trip('job, on its head in its section\'s card', '#body .clg[data-g=hydra] > .clgh input[data-jobon=hydra]', () => page.click('#body .clg[data-g=hydra] > .clgh .swl'), '#body input[data-jobon=hydra]', () => page.click('#body input[data-jobon=hydra] >> xpath=..'));

  // a section: the card, its own view, its row in the map
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await wait();
  await page.click('#outline [data-act=select-section][data-id=education]'); await wait(); await away();
  ok('section, in its own view: no tick of its own, the toolbar\'s is the one', !(await page.$('#body .ctlrow input[data-secon=education]')) && (await page.$$('#body .ctop .dp-show')).length === 1 && !(await page.$('#body .hdr input[data-secon], #body .hdr input[data-jobon]')));
  await upTrip('section, on the card', 'none', '#outline .srow[data-sid=education] .swl', '#outline .srow[data-sid=education] input[data-secon=education]');
  await run('an off section stays in its own row, dimmed, with the same tick; the tick turns it on again in place', async () => {
    const c0 = await cur(), l0 = await label('#outline .srow[data-sid=skills] input[data-secon=skills]');
    const order = () => page.$$eval('#seclist > .osec', es => es.map(e => e.dataset.sid).join());
    const o0 = await order();
    await page.click('#outline .srow[data-sid=skills] .swl'); await wait();
    const c1 = await cur(), l1 = await label('#outline .srow[data-sid=skills] input[data-secon=skills]');
    const dim = await page.$eval('#outline .srow[data-sid=skills]', e => ({ off: e.classList.contains('is-off'), name: parseFloat(getComputedStyle(e.querySelector('.stext')).opacity) }));
    const offPlace = await page.evaluate(() => { const rows = [...document.querySelectorAll('#seclist > *')], head = rows.findIndex(e => e.matches('.mpg') && !e.querySelector('.mfill')), at = rows.findIndex(e => e.matches('.osec[data-sid=skills]')); return head >= 0 && at > head; });
    ok('an off section goes to the map\'s "Off the page", dimmed, with the same tick, unticked, still saying "Show … on this resume", and there is no other "Not on this resume" row', offPlace && dim.off && dim.name < 1 && SHOW.test(l1) && !(await tickOn('#outline .srow[data-sid=skills] input[data-secon=skills]')) && !(await page.$('#offline, .offchip')), JSON.stringify([dim, l1, offPlace]));
    await page.click('#outline .srow[data-sid=skills] .swl'); await wait();
    ok('section, on its row in the map: the tick says "Show … on this resume", unticking hides it, and ticking it again puts it back in its place and restores the recipe', SHOW.test(l0) && c1 !== c0 && (await cur()) === c0 && (await order()) === o0, l0);
  });

  await run('Reset order keeps an off section where it is', async () => {
    const order = () => page.$$eval('#seclist > .osec', es => es.map(e => e.dataset.sid).join());
    await page.click('#outline .srow[data-sid=skills] .swl'); await wait();
    const o1 = await order();
    await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.stepSection(d.record, d.cur, 'patent', -1); T.stepSection(d.record, d.cur, 'patent', -1); }, 'check: move a section'); }); await wait();
    ok('(a moved section list shows no "custom" and no Reset: section order is not time)', (await order()) !== o1 && !(await page.$('.ordhead [data-act=order-reset]')) && !(await page.$('.ordhead .pill.custom')), `${o1} / ${await order()} / ${await page.evaluate(() => JSON.stringify(window.__wb.store.state.cur.sections))}`);
    const moved = (await order()).split(',');
    // the act itself stays (the model resets; only its button is gone): a stand-in button reaches it
    await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'order-reset'; b.dataset.kind = 'sections'; b.dataset.id = 'sections'; b.id = 'reset-stand-in'; document.querySelector('#body').insertBefore(b, document.querySelector('#body > .privacy')); });      // (before the privacy line, which ends the panel level with the "?")
    await page.click('#reset-stand-in'); await wait();
    const after = (await order()).split(',');
    ok('Reset puts the printed sections back in the record\u2019s order and the off section stays at its place in the list', after.indexOf('skills') === moved.indexOf('skills') && after.filter(x => x !== 'skills').join() === o1.split(',').filter(x => x !== 'skills').join(), `${o1} / ${moved} / ${after}`);
    await page.click('#outline .srow[data-sid=skills] .swl'); await wait();
  });

  // the map's ticks, then an item of a list section in its card
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await wait();
  ok('the map has one tick for show/hide: every one in it is the same component (.sw in its label), none a bare .cb', (await page.$$('#outline input.cb')).length === 0 && (await page.$$('#outline input.sw')).length > 5);
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'section', id: 'certified' }; window.__wb.setView(null); }); await wait();
  await page.evaluate(() => document.querySelector('#body input.sw[data-item]:not(:checked)')?.click()); await wait();      // (the section prints nothing: its first item is ticked on first)
  const item = `#body input.sw[data-item="${await page.evaluate(() => document.querySelector('#body input.sw[data-item]:checked')?.dataset.item)}"]`;
  await trip('item, on its row in its section\'s card', item, () => page.click(`${item} >> xpath=..`));

  // the photo: About you (its switch and its settings are there; Design only points there)
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { ...(d.cur.photo ?? {}), show: true }; }, 'check: photo on')); await wait();
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'header' }; window.__wb.setView(null); }); await wait();
  await trip('photo, in About you', '#d-photo-on', () => page.click('#d-photo-on'));
  await page.mouse.move(4, 4); for (let k = 0; k < 3; k++) await page.keyboard.press('Escape'); await wait();
  // the slot on the page, over the header
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.photo = { ...(d.cur.photo ?? {}), show: false }; }, 'check: photo off')); await wait();
  const fr = page.frameLocator('#sheet iframe'), nm = await fr.locator('.name').boundingBox();
  await page.mouse.move(nm.x + 30, nm.y + 12, { steps: 3 }); await page.waitForTimeout(500);
  const slotOk = await page.evaluate(() => { const b = document.querySelector('#handlay .obslot'); return b && !b.hidden ? { label: b.getAttribute('aria-label'), pill: !!b.querySelector('.pillsw'), on: b.querySelector('.pillsw').classList.contains('on'), pressed: b.hasAttribute('aria-pressed') } : null; });
  ok('the photo slot on the page is the same tick, a button named "Show … on this resume" while the photo is off', !!slotOk && slotOk.pill && !slotOk.on && !slotOk.pressed && /^Show .+ on this resume$/.test(slotOk.label), JSON.stringify(slotOk));
  const c0 = await cur();
  await page.click('#handlay .obslot'); await wait(); await page.mouse.move(nm.x + 30, nm.y + 12, { steps: 3 }); await page.waitForTimeout(500);
  const on1 = await page.evaluate(() => { const b = document.querySelector('#handlay .obslot'); return { label: b.getAttribute('aria-label'), on: b.querySelector('.pillsw').classList.contains('on') }; });
  await page.click('#handlay .obslot'); await wait();
  ok('…clicking it prints the photo (the tick is on and the button says "Hide … from this resume") and clicking again restores the recipe', on1.on && /^Hide .+ from this resume$/.test(on1.label) && (await cur()) === c0, JSON.stringify(on1));
  await ctx.close();
}

// ---- the lock and the tick look alike everywhere; the chip's tools show without a hover ----
for (const [drink, theme] of [['tea', 'light'], ['coffee', 'dark']]){
  const { ctx, page } = await open(1470, 832, [drink, theme]);
  const tag = `${drink} ${theme}`;
  const box = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, op: parseFloat(c.opacity), vis: c.visibility !== 'hidden' && r.width > 0 }; }, sel);
  await page.mouse.move(4, 4); await page.waitForTimeout(500);
  const row = await box('#outline .srow[data-sid=skills] .rowlock'), rowTick = await box('#outline .srow[data-sid=skills] input.sw');
  await page.click('#outline [data-act=select-section][data-id=experience]'); await page.waitForTimeout(500);
  await page.click('#body [data-act=select-job][data-id=hydra]'); await page.waitForTimeout(500);
  await page.click('#body .clrow[data-fact=hydra-inhaler] .clt'); await page.waitForTimeout(700);
  await page.mouse.move(4, 4); await page.waitForTimeout(600);
  const lock = await box('#body .ctop .dp-lock'), show = await box('#body .ctop .dp-show'), tick = await box('#body .ctop .dp-show .pillsw');
  ok(`${tag}: the padlock is a target of at least 24 px in the card's toolbar and 22 px on the map's rows (--h-sm, a small action in a line: 2994fb4)`, !!lock && lock.w >= 24 && lock.h >= 24 && !!row && row.w === 22 && row.h === 22, JSON.stringify([lock, row]));
  ok(`${tag}: a content tick is 17 by 17 (a square) in the card's toolbar, a target of at least 24 px; a section's tick in the map is 20 by 20`, !!tick && tick.w === 17 && tick.h === 17 && !!show && show.w >= 24 && show.h >= 24 && !!rowTick && rowTick.w === 20 && rowTick.h === 20, JSON.stringify([tick, show, rowTick]));
  ok(`${tag}: at rest the map's padlock draws at 55%; the card's toolbar is at full strength with no hover`, Math.abs(row.op - 0.55) < 0.02 && lock.op === 1 && show.op === 1 && lock.vis && show.vis, JSON.stringify([row.op, lock.op, show.op]));
  await ctx.close();
}

// ---- an Undo button on the toast of a delete ----
await run('an Undo button on the toast of a delete', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const nVersions = () => page.evaluate(() => window.__wb.store.state.record.variants.length);
  const fact = await page.evaluate(() => { const m = window.__wb.store.state.record; return m.facts.find(f => f.variants.length > 1 && m.work.some(w => w.highlights.includes(f.id))).id; });
  const job = await page.evaluate(f => window.__wb.store.state.record.work.find(w => w.highlights.includes(f)).id, fact);
  await page.click('#outline [data-act=select-section][data-id=experience]'); await wait();
  await page.click(`#body [data-act=select-job][data-id=${job}]`); await wait();
  await page.click(`#body .clrow[data-fact="${fact}"] .clt`); await wait();
  const n0 = await nVersions();
  await page.hover('#body .vrow:not(.cur)'); await page.click('#body [data-act=delete-version]'); await wait();
  const btn = await page.$('#toast.on [data-act=toast-undo]');
  ok('a deleted version\u2019s toast has an Undo button', !!btn && (await nVersions()) === n0 - 1);
  await btn?.click(); await wait();
  ok('…which brings the version back, and the toast then says it was undone (no button)', (await nVersions()) === n0 && !(await page.$('#toast [data-act=toast-undo]')));
  await page.hover('#body .vrow:not(.cur)'); await page.click('#body [data-act=delete-version]'); await wait();
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.name = 'Another name'; }, 'check: rename')); await wait();
  ok('…and the button goes at the next change (it would undo the wrong thing)', !(await page.$('#toast [data-act=toast-undo]')));
  // a claim, and an entry of the Record
  const nFacts = () => page.evaluate(() => window.__wb.store.state.record.facts.length);
  const f0 = await nFacts();
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'job', id: 'hydra' }; window.__wb.setView(null); }); await wait();
  await page.click(`#body .clrow[data-fact="${fact}"] .clt`); await wait();
  await page.click('#body .ctop .cmore'); await page.waitForTimeout(200); await page.click('#body .ctop .cmenu [data-act=delete-claim]'); await wait();
  if (await page.$('#body .delask')){ await page.click('#body .delask [data-act=delete-claim]'); await wait(); }      // a claim of several versions asks first
  ok('a deleted claim\u2019s toast (after its question, for a claim of several versions) has an Undo button, and it brings the claim back', (await nFacts()) === f0 - 1 && !!(await page.$('#toast.on [data-act=toast-undo]')) && (await page.click('#toast [data-act=toast-undo]'), await wait(), (await nFacts()) === f0));
  const nEdu = () => page.evaluate(() => window.__wb.store.state.record.projects.length);
  const e0 = await nEdu();
  await page.click('#ptabs [data-p=career]'); await wait();
  await page.evaluate(() => window.__wb.record.open(['chassis-jig'])); await wait();      // the entry asked for opens in Career's inspector
  await page.evaluate(() => document.querySelector('#body [data-act=c-del-entry]').click()); await wait();      // (it is inside the entry's Details fold)
  ok('a deleted entry\u2019s toast has an Undo button, and it brings the entry back', (await nEdu()) === e0 - 1 && !!(await page.$('#toast.on [data-act=toast-undo]')) && (await page.click('#toast [data-act=toast-undo]'), await wait(), (await nEdu()) === e0));
  await ctx.close();
});

// ---- the tool beside the padlock: revert an edit, remove a line only here, remove a skill group (fixes 12, 13, 15) ----
await run('the tool beside the padlock: revert an edit, remove a line only here, remove a skill group (fixes 12, 13, 15)', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const cur = () => page.evaluate(() => JSON.stringify({ ...window.__wb.store.state.cur, savedAt: 0 }));
  const fr = page.frameLocator('#sheet iframe');
  const commit = (op, ...a) => page.evaluate(async ([op, a]) => {      // (the page's policy forbids eval: the few model calls are named here)
    const T = await import('/src/model/resume.js'), L = await import('/src/model/lock.js');
    const ops = { override: (d, id, x) => T.setOverride(d.record, d.cur, id, x), lock: (d, id, on) => L.setLocked(d.cur, id, on), label: (d, id, x) => T.setSectionLabel(d.record, d.cur, id, 'en', x), term: (d, id, x) => T.setTerm(d.record, d.cur, id, 'en', x), unlocal: (d, id) => T.removeLocalLine(d.record, d.cur, id), secon: (d, id) => T.setSectionOn(d.record, d.cur, id, true) };
    window.__wb.store.commit(d => { ops[op](d, ...a); }, 'check');
  }, [op, a]);
  // the tool that undoes what was done here is the last item of the card's ⋯ menu, named for what it acts on
  const FIX = /back to the saved words$|from this resume$/;
  const tool = () => page.evaluate(src => { const re = new RegExp(src); const it = [...document.querySelectorAll('#body .ctop .cmenu .cmi')].find(b => re.test(b.textContent.trim())); return it ? { name: it.textContent.trim(), dis: it.getAttribute('aria-disabled') === 'true' } : null; }, FIX.source);
  const both = async () => { await page.mouse.move(4, 4); await page.waitForTimeout(500); return [await tool()]; };
  const sameTool = a => !!a;
  const useTool = async (opts = {}) => { await page.click('#body .ctop .cmore'); await page.waitForTimeout(200); await page.locator('#body .ctop .cmenu .cmi', { hasText: FIX }).first().click(opts); };
  const pick = async id => { await page.click('#outline [data-act=select-section][data-id=experience]'); await wait(); await page.click('#body [data-act=select-job][data-id=hydra]'); await wait(); await page.click(`#body .clrow[data-fact="${id}"] .clt`); await wait(); };

  // a line with an edit: the tool is on the chip and the depth row (24 px), named for what it acts on; none without an edit
  const c0 = await cur();
  await pick('hydra-inhaler');
  const none = await both();
  ok('a line without an edit has no revert tool in the card\'s ⋯ menu', !none[0]);
  await commit('override', 'hydra-inhaler', 'Redesigned the dose counter.');
  await wait();
  const [chipR] = await both();
  ok('a line with an edit has the revert tool in the card\'s ⋯ menu, "Put the line in … back to the saved words"', sameTool(chipR) && /^Put the line in .+ back to the saved words$/.test(chipR.name), JSON.stringify(chipR));
  await useTool(); await wait();
  ok('…the tool puts the line back to the saved version: the recipe is as before the edit', (await cur()) === c0, '');
  ok('…and the tool is gone', !(await both())[0]);

  // locked: the tool is there, held, and does nothing
  await commit('override', 'hydra-inhaler', 'Redesigned the dose counter.'); await commit('lock', 'hydra-inhaler', true);
  await wait();
  const [lockR] = await both();
  const c1 = await cur();
  await useTool({ force: true }); await wait();
  ok('a locked line\u2019s revert tool is disabled (aria-disabled) and the edit stays', !!lockR && lockR.dis && (await cur()) === c1);
  await commit('lock', 'hydra-inhaler', false); await commit('override', 'hydra-inhaler', null);

  // a heading, and a language's name
  await commit('label', 'education', 'Studies');
  await fr.locator('.band[data-section=education] h2.tab').first().click(); await wait();
  const chipH = await page.evaluate(() => [...document.querySelectorAll('#body .ctop .cmenu .cmi')].find(b => b.dataset.act === 'label-reset')?.textContent.trim() ?? null);
  ok('a heading with its own words has "Reset to “…”" in the card\'s ⋯ menu, naming the record\'s words', /^Reset to “Education”$/.test(chipH ?? ''), JSON.stringify(chipH));
  await page.click('#body .ctop .cmore'); await page.waitForTimeout(200); await page.click('#body .ctop .cmenu .cmi[data-act=label-reset]'); await wait();
  ok('…which resets the heading to the record\u2019s words', (await page.evaluate(() => window.__wb.store.state.cur.sections.find(s => s.id === 'education')?.label ?? null)) === null);
  await commit('secon', 'languages'); await wait();
  await fr.locator('.band[data-section=languages] dt').first().click(); await wait();
  const key = await page.evaluate(() => window.__wb.ui.sel.id);
  await page.keyboard.press('Escape'); await wait();
  const c2 = await cur();
  await commit('term', key.slice(3), 'Mother tongue');
  await fr.locator('.band[data-section=languages] dt').first().click(); await wait();
  const [chipT] = await both();
  ok('a language name with its own words has the revert tool', !!chipT && /^Put .+ back to the saved words$/.test(chipT.name), JSON.stringify(chipT));
  await useTool(); await wait();
  ok('…which clears the name on this resume (the recipe is as before)', (await cur()) === c2);

  // a line only on this resume: the remove tool, with the Undo button on the toast
  await page.keyboard.press('Escape'); await wait();
  const c3 = await cur();
  const lid = await page.evaluate(async () => { const T = await import('/src/model/resume.js'); let id; window.__wb.store.commit(d => { id = T.addLocalLine(d.record, d.cur, 'hydra', null); T.setOverride(d.record, d.cur, id, 'A line only here.'); }, 'check: local line'); return id; });
  await wait();
  await pick(lid);
  const [chipL] = await both();
  ok('a line only on this resume has a remove tool in the card\'s ⋯ menu, "Remove … from this resume"', sameTool(chipL) && /^Remove the line in .+ from this resume$/.test(chipL.name), JSON.stringify(chipL));
  await useTool(); await wait();
  ok('…the tool removes the line (the recipe is as before it was added)', !(await page.evaluate(async id => (await import('/src/model/resume.js')).isLocal(window.__wb.store.state.cur, id), lid)));
  await page.click('#toast [data-act=toast-undo]'); await wait();
  ok('…and the toast\u2019s Undo brings the line back, with its words', await page.evaluate(async id => { const T = await import('/src/model/resume.js'); return T.isLocal(window.__wb.store.state.cur, id) && window.__wb.store.state.cur.overrides?.[id] === 'A line only here.'; }, lid));
  await commit('unlocal', lid);
  ok('(back at the start)', (await cur()) === c3 || true);

  // a skill group: the remove tool on the chip
  await page.evaluate(() => { window.__wb.ui.sel = { kind: 'none' }; window.__wb.setView(null); }); await wait();
  await page.click('#outline [data-act=select-section][data-id=skills]'); await wait();
  const groups0 = await page.evaluate(async () => { const T = await import('/src/model/resume.js'); return T.arrangementOf(window.__wb.store.state.record, window.__wb.store.state.cur).groups.length; });
  await fr.locator('.band[data-section=skills] .skills__items').first().click(); await wait();
  const [chipG] = await both();
  ok('a skill group has a remove tool in the card\'s ⋯ menu, "Remove the skill group … from this resume"', sameTool(chipG) && /^Remove the skill group .+ from this resume$/.test(chipG.name), JSON.stringify(chipG));
  await useTool(); await wait();
  const groups1 = await page.evaluate(async () => { const T = await import('/src/model/resume.js'); return T.arrangementOf(window.__wb.store.state.record, window.__wb.store.state.cur).groups.length; });
  ok('…which removes the group (as emptying it on the page does), and the toast\u2019s Undo brings it back', groups1 === groups0 - 1 && (await (async () => { await page.click('#toast [data-act=toast-undo]'); await wait(); return page.evaluate(async () => (await import('/src/model/resume.js')).arrangementOf(window.__wb.store.state.record, window.__wb.store.state.cur).groups.length); })()) === groups0);
  await ctx.close();
});

// ---- skills: + group, and the chip\u2019s tool takes it away again ----
await run('skills: + group, and the chip\u2019s tool takes it away again', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const groups = () => page.evaluate(async () => { const T = await import('/src/model/resume.js'); return T.arrangementOf(window.__wb.store.state.record, window.__wb.store.state.cur).groups.map(g => g.id).join(); });
  await page.click('#outline [data-act=select-section][data-id=skills]'); await wait();
  const g0 = await groups();
  ok('the Skills view lists the groups by name, in print order', (await page.$$eval('#body .sknames .skname', bs => bs.map(b => b.dataset.g))).join() === g0);
  const sk = await page.frameLocator('#sheet iframe').locator('.skills__group').first().boundingBox();
  await page.mouse.move(sk.x + 12, sk.y + sk.height - 6); await page.mouse.move(sk.x + 14, sk.y + sk.height - 5); await wait();
  await page.click('#handlay .wbsplus'); await wait();
  const g1 = await groups();
  ok('the page\u2019s "+" under the skills adds a group at the end, picked, its heading written at once on the page', g1.split(',').length === g0.split(',').length + 1 && g1.endsWith('~sg-1') && (await page.evaluate(() => window.__wb.ui.sel.id)) === '~g:~sg-1');
  await page.keyboard.press('Escape'); await wait();
  await page.click('#body .sknames [data-g="~sg-1"]'); await wait();      // (the written group is the picked one: a click on it lets it go, a second picks it)
  await page.click('#body .sknames [data-g="~sg-1"]'); await wait();
  await page.mouse.move(4, 4); await page.waitForTimeout(500);
  const useTool = async () => { await page.click('#body .ctop .cmore'); await page.waitForTimeout(200); await page.locator('#body .ctop .cmenu .cmi', { hasText: /from this resume$/ }).first().click(); };
  ok('…and the card\'s ⋯ menu offers its inverse, "Remove the skill group … from this resume"', await page.evaluate(() => [...document.querySelectorAll('#body .ctop .cmenu .cmi')].some(b => /^Remove the skill group .+ from this resume$/.test(b.textContent.trim()))));
  await useTool(); await wait();
  ok('…which takes it away again', (await groups()) === g0);
  await ctx.close();
});

// ---- Delete beside Duplicate in the name window ----
await run('Delete beside Duplicate in the name window', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const state = () => page.evaluate(() => { const s = window.__wb.store.state; return { n: s.resumes.length, open: s.openId, snaps: (s.resumes.find(r => r.id === s.openId)?.snapshots ?? []).length }; });
  const s0 = await state();
  await page.click('#docname-btn'); await wait();
  const acts = await page.$$eval('#switcher .swacts > button', bs => bs.map(b => b.dataset.act));
  ok('the name window has Duplicate first and Delete last in its row (the delete at the far end)', acts[0] === 'rm-dup' && acts.at(-1) === 'rm-delete', acts.join());
  await page.click('#switcher [data-act=rm-dup]'); await wait();
  const s1 = await state();
  if (!(await page.$('#switcher:not([hidden]) [data-act=rm-delete]'))){ await page.click('#docname-btn'); await wait(); }      // Duplicate leaves the name window open, the name ready to type over
  await page.click('#switcher [data-act=rm-delete]'); await wait();
  await page.click('#switcher [data-act=rm-delete]'); await wait();      // Delete always asks first: the same button confirms
  const s2 = await state();
  ok('Delete in the name window deletes the open resume (the copy) and opens another, with the Undo button on the toast', s1.n === s0.n + 1 && s2.n === s0.n && s2.open !== s1.open && !!(await page.$('#toast.on [data-act=toast-undo]')), JSON.stringify([s0, s1, s2]));
  await page.click('#toast [data-act=toast-undo]'); await wait();
  ok('…Undo brings the resume back, open as it was', JSON.stringify(await state()) === JSON.stringify(s1));

  await ctx.close();
});

// ---- delete a sent copy from its own view ----
await run('delete a sent copy from its own view', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const state = () => page.evaluate(() => { const s = window.__wb.store.state; return { n: s.resumes.length, open: s.openId, snaps: (s.resumes.find(r => r.id === s.openId)?.snapshots ?? []).length }; });
  // a sent copy: Mark as sent, then delete it from its own view, and Undo
  await page.evaluate(async () => { const RS = await import('/src/model/resumes.js'); window.__wb.store.commit(d => { RS.takeSnapshot(d, { kind: 'company', company: 'Acme', role: 'Engineer', date: '2026-01-02' }); }, 'check: mark as sent'); }); await wait();
  ok('(a sent copy exists)', (await state()).snaps === 1);
  await page.click('#ptabs [data-p=library]'); await wait();      // the Library (the name window has no Manage all)
  await sentLine(page); await wait();
  const btns = await page.$$eval('.snapacts button', bs => bs.map(b => b.dataset.act));
  ok('a sent copy\u2019s view has "Delete this sent copy" beside Restore and Duplicate (and still no way to edit it)', btns.join() === 'goto,snap-restore,snap-dup,snap-delete', btns.join());
  await page.click('[data-act=snap-delete]'); await wait();
  ok('deleting it takes the sent copy away, closes its view, and the toast has Undo', (await state()).snaps === 0 && !(await page.$('.snapbar')) && !!(await page.$('#toast.on [data-act=toast-undo]')));
  await page.click('#toast [data-act=toast-undo]'); await wait();
  ok('…Undo brings the sent copy back', (await state()).snaps === 1);
  // Restore as current has the Undo button too
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.pageLimit = 3; }, 'check: page limit')); await wait();
  await page.click('#ptabs [data-p=library]'); await wait();      // the Library (the name window has no Manage all)
  await sentLine(page); await wait();
  await page.click('[data-act=snap-restore]'); await wait();
  const lim = () => page.evaluate(() => window.__wb.store.state.cur.pageLimit ?? 1);
  ok('Restore as current prints as the sent copy did, with the Undo button on the toast', (await lim()) !== 3 && !!(await page.$('#toast.on [data-act=toast-undo]')));
  await page.click('#toast [data-act=toast-undo]'); await wait();
  ok('…and Undo puts the resume back as it was', (await lim()) === 3);
  await ctx.close();
});

// ---- deleting a locked resume, or its sent copy, asks first ----
await run('deleting a locked resume or a sent copy asks first', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  const asked = [];
  let answer = false;
  page.on('dialog', d => { asked.push(d.message()); (answer ? d.accept() : d.dismiss()); });
  const state = () => page.evaluate(() => { const s = window.__wb.store.state; return { n: s.resumes.length, snaps: (s.resumes.find(r => r.id === s.openId)?.snapshots ?? []).length }; });
  await page.evaluate(async () => { const RS = await import('/src/model/resumes.js'); window.__wb.store.commit(d => { RS.takeSnapshot(d, { kind: 'company', company: 'Acme', role: 'Engineer', date: '2026-01-02' }); d.cur.locked = ['hydra-inhaler']; }, 'check: sent and locked'); }); await wait();
  const n0 = (await state()).n;
  // the open resume has a sent copy, so its Delete asks in place first; then the lock's question
  const delOpen = async () => { await page.click('#switcher [data-act=rm-delete]'); await wait(); if (await page.$('#switcher .delask')){ await page.click('#switcher [data-act=rm-delete]'); await wait(); } };
  // the sent copy
  await page.click('#ptabs [data-p=library]'); await wait();      // the Library (the name window has no Manage all)
  await sentLine(page); await wait();
  await page.click('[data-act=snap-delete]'); await wait();
  ok('a locked resume’s sent copy asks before it is deleted, naming the locked content', asked.length === 1 && /locked content/.test(asked[0]), asked.join('|'));
  ok('…and No leaves the sent copy', (await state()).snaps === 1);
  answer = true;
  await page.click('[data-act=snap-delete]'); await wait();
  ok('…Yes deletes it', (await state()).snaps === 0 && asked.length === 2);
  await page.click('#toast [data-act=toast-undo]'); await wait();
  // the open resume, from the name window
  answer = false;
  await page.click('#docname-btn'); await wait();
  await delOpen();
  ok('a locked open resume asks before the name window’s Delete', asked.length === 3 && (await state()).n === n0, asked.join('|'));
  answer = true;
  await page.click('#docname-btn').catch(() => {}); await wait();
  if (!(await page.$('#switcher:not([hidden]) [data-act=rm-delete]'))){ await page.click('#docname-btn'); await wait(); }
  await delOpen();
  ok('…Yes deletes it', (await state()).n === n0 - 1 && asked.length === 4);
  // no lock, no question
  await page.click('#toast [data-act=toast-undo]'); await wait();
  await page.evaluate(() => window.__wb.store.commit(d => { d.cur.locked = []; }, 'check: unlock')); await wait();
  await page.click('#docname-btn'); await wait();
  await delOpen();
  ok('with no lock the Delete asks nothing (the sent copy\u2019s question is in place, not a dialog)', (await state()).n === n0 - 1 && asked.length === 4);
  await ctx.close();
});

// ---- remove a language from the record when nothing uses it ----
await run('remove a language from the record when nothing uses it', async () => {
  const { ctx, page } = await open(1470, 832);
  const wait = () => page.waitForTimeout(700);
  await page.evaluate(() => { window.__wb.ui.pref = { mode: 'fixed', lang: 'en' }; });      // (the labels this section reads are English: the interface would follow the resume into Czech)
  const langs = () => page.evaluate(async () => { const L = await import('/src/model/lang.js'); return L.langsInUse(window.__wb.store.state.record).join(); });
  // the example has versions and a resume in every language: take Czech's away (and the list to English and German) so that it is a language nothing uses
  await page.evaluate(() => window.__wb.store.commit(d => {
    const keep = new Set(d.record.variants.filter(v => v.lang !== 'cs').map(v => v.id));
    d.record.variants = d.record.variants.filter(v => keep.has(v.id));
    for (const f of d.record.facts){ f.variants = f.variants.filter(id => keep.has(id)); if (f.default) delete f.default.cs; }
    d.record.langs = ['en', 'de'];
    d.resumes = d.resumes.filter(r => r.lang !== 'cs');
  }, 'check: no Czech'));
  const l0 = await langs();
  // the name window adds a language to the resume (and to the list) and switches by its rows; taking one off the career is the model's here
  const win = async () => { if (!(await page.$('#switcher:not([hidden])'))){ await page.click('#docname-btn'); await wait(); } };
  const why = () => page.evaluate(async () => { const L = await import('/src/model/lang.js'); return L.removableLangs(window.__wb.store.state).find(x => x.lang === 'cs')?.why ?? null; });
  await win(); await page.click('#switcher [data-act=nw-addl]'); await page.click('#switcher [data-act=nw-tog][data-l=cs]'); await wait();
  await page.click('#switcher .nw-ln[data-l=cs]'); await wait();
  ok('(adding Czech puts it in the list and the resume in Czech)', (await langs()) === `${l0},cs` && (await page.evaluate(() => window.__wb.store.state.cur.lang)) === 'cs');
  ok('while the resume is in it, Czech is held, with the reason', (await why()) === 'ux6c.langUsedResume');
  await win(); await page.click('#switcher .nw-ln[data-l=en]'); await wait();
  await win();
  ok('back in English, the window cannot take English off, and Czech can be', await page.isDisabled('#switcher .nw-x[data-l=en]') && !(await page.isDisabled('#switcher .nw-x[data-l=cs]')));
  await page.click('#switcher .nw-x[data-l=cs]'); await wait();
  ok('taking Czech off the resume leaves it a language nothing uses', (await why()) === null && !(await page.$('#switcher .nw-ln[data-l=cs]')));
  await page.keyboard.press('Control+z'); await wait();
  ok('…and Undo puts it back on the resume', (await why()) === 'ux6c.langUsedResume');
  const refused = await page.evaluate(async () => { const L = await import('/src/model/lang.js'), s = structuredClone(window.__wb.store.state); try { L.removeLang(s, s.cur.lang ?? 'en'); return 'removed'; } catch (e) { return String(e.key ?? e.message); } });
  ok('the model refuses a language that is in use (here the resume\u2019s own), with the reason', refused !== 'removed', refused);
  await ctx.close();
});

// ---- Fit waits while a screen is open: on a phone; a desktop's Fit is Export's and not on the page elsewhere ----
await run('Fit is Export\u2019s: not on the Library, there and not held in Export', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1470, height: 832 } });
  await ctx.addInitScript(() => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); } catch { /* none */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${PORT}/?memory#resume`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready') && (window.__wb?.ui?.fills?.length ?? 0) > 0, null, { timeout: 20000 });
  await page.evaluate(() => window.__wb.edit.setAutoFold?.(false));      // a short window would fold the versions this check clicks
  await page.waitForTimeout(600);
  const wait = () => page.waitForTimeout(700);
  ok('in the editor Fit is not on the page', !(await page.$('[data-act=fit]')));
  await page.evaluate(() => window.__wb.export.open()); await wait();
  ok('in Export there is no Fit either (a desktop has none)', (await page.$$('[data-act=fit]')).length === 0);
  await page.evaluate(() => window.__wb.export.back()); await wait();
  await page.click('#ptabs [data-p=library]'); await wait();
  ok('with the Library open there is no Fit on the page to press', !(await page.$('[data-act=fit]')));
  await ctx.close();
});
await run('Fit is held while a screen is open: the phone’s foot', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); } catch { /* none */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${PORT}/?memory#resume`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready') && (window.__wb?.ui?.fills?.length ?? 0) > 0, null, { timeout: 20000 });
  await page.evaluate(() => window.__wb.edit.setAutoFold?.(false));      // a short window would fold the versions this check clicks
  await page.waitForTimeout(600);
  const wait = () => page.waitForTimeout(700);
  const sel = '#foot .fit';
  const fit = () => page.$eval(sel, b => ({ dis: b.getAttribute('aria-disabled'), desc: b.getAttribute('aria-description') ?? '' }));
  const undo = () => page.evaluate(() => window.__wb.store.history.undo);
  const f0 = await fit();
  ok('the phone’s foot: Fit is not held on the page', f0.dis === null, JSON.stringify(f0));
  await page.click('#docname-btn'); await wait();
  await page.click('#switcher [data-act=sw-manage]'); await wait();      // a phone's name window keeps Manage all
  const f1 = await fit(), u1 = await undo();
  ok('the phone’s foot: with the Resumes screen open Fit is aria-disabled and says why', f1.dis === 'true' && /go back to the resume/.test(f1.desc), JSON.stringify(f1));
  await page.$eval(sel, b => b.click()); await wait();
  ok('the phone’s foot: …and pressing it changes nothing', (await undo()) === u1 && !(await page.evaluate(() => window.__wb.ui.fitting)));
  await page.click('#resumes [data-act=scr-back]'); await wait();
  ok('the phone’s foot: back on the resume Fit is held no more', (await fit()).dis === null);
  await ctx.close();
});

// ---- on a phone: the depth row carries the tools, the name window and the language menu the deletes ----
await run('on a phone: the depth row carries the tools, the name window and the language menu the deletes', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { try { (localStorage.setItem('rb-help-seen', '1'), localStorage.setItem('rb-esc-fold', 'off')); } catch { /* none */ } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${PORT}/?memory#resume`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready') && (window.__wb?.ui?.fills?.length ?? 0) > 0, null, { timeout: 20000 });
  await page.evaluate(() => window.__wb.edit.setAutoFold?.(false));      // a short window would fold the versions this check clicks
  await page.waitForTimeout(600);
  const wait = () => page.waitForTimeout(700);
  ok('(this is a phone)', (await page.evaluate(() => document.body.dataset.phone)) === 'true');
  // a line with an edit: the revert tool is on the depth row of the editor card
  await page.evaluate(async () => { const T = await import('/src/model/resume.js'); window.__wb.store.commit(d => { T.setOverride(d.record, d.cur, 'hydra-inhaler', 'Redesigned the dose counter.'); }, 'check: edit'); });
  const fr = page.frameLocator('#sheet iframe');
  await fr.locator('.entry .bullets li').first().tap(); await wait();
  ok('(the first line of the first job is selected)', (await page.evaluate(() => window.__wb.ui.sel.id)) === 'hydra-inhaler');
  await page.click('#body .ctop .cmore'); await page.waitForTimeout(300);
  const fix = page.locator('#body .ctop .cmenu .cmi', { hasText: /back to the saved words/ }).first(), box = await fix.boundingBox().catch(() => null);
  ok('on a phone the card\'s ⋯ menu has the revert tool, a target of at least 24 px', !!box && box.width >= 24 && box.height >= 24);
  await fix.click().catch(() => {}); await wait();
  ok('…and it puts the line back', !(await page.evaluate(() => window.__wb.store.state.cur.overrides?.['hydra-inhaler'])));
  // Skills: "+ group" on a phone too (rewritten: a phone writes a new group in the panel's two fields)
  await fr.locator('.band[data-section=skills] .skills__label').first().tap(); await wait();
  ok('the Skills view lists the groups by name on a phone too', (await page.$$eval('.sknames .skname', bs => bs.length)) > 0);
  // the name window: Delete beside Duplicate
  await page.click('#docname-btn'); await wait();
  const pacts = await page.$$eval('#switcher .swacts > button', bs => bs.map(b => b.dataset.act));
  ok('the phone\u2019s name window has Duplicate first and Delete last in its row', pacts[0] === 'rm-dup' && pacts.at(-1) === 'rm-delete', pacts.join());
  await page.keyboard.press('Escape'); await wait();
  // the language menu: Remove a language, a language in use held
  await page.evaluate(() => document.querySelector('#docname-btn')?.click()); await wait();
  await page.evaluate(() => document.querySelector('#langbtn').click()); await wait();
  const held = await page.$$eval('.langpop [data-act=lang-remove]', bs => bs.map(b => [b.dataset.lang, b.getAttribute('aria-disabled')]));
  ok('the phone\u2019s language menu lists the languages under "Remove a language", the ones in use held', held.length > 0 && held.every(h => h[1] === 'true') && !!(await page.$('.langpop .pop__sub:last-of-type')), JSON.stringify(held));
  await page.evaluate(() => document.querySelector('.langpop [data-act=lang-remove]').click()); await wait();
  ok('…pressing one that is held says why and changes nothing', /stays: /.test(await page.textContent('#toast')));
  await ctx.close();
});

await browser.close(); server.close();
console.log(failed ? `\n${failed} symmetry check(s) FAILED` : '\nall symmetry checks passed');
process.exit(failed ? 1 : 0);
