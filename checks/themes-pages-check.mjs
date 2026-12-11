#!/usr/bin/env node
// node checks/themes-pages-check.mjs
// Every built-in look (src/themes.js) on a one-page and a two-page resume, in A4 and Letter, paginated from Chromium's own
// measurements, and held to the rules in docs/THEME-DESIGN-RULES.md that a machine can read. Then every look in the picker again
// with each setting it offers (src/model/design.js offersOf): each section style and each density at the look's own font and size,
// each font and each size at its own section style, and the export for printing and for a highlighter pen, all on the two-page A4
// resume with the small sections grouped as the setting draws them. The same rules, against B2 Marker at the same settings:
//   1 a look never changes the paper: B2 Marker's page size, margins of at least MIN_MARGIN, nothing painted within PRINT_EDGE
//     of the paper's edge, no page overflows, no more pages than B2 needs
//   2 a grouped section's label is quieter than its section's: plain text, or a tint lighter than the main tabs, never an outline
//     or underline, and its text reads on what is behind it (4.5:1)
//   3 a label is never louder than a job title
//   4 a page carries at most four marked section labels once the small sections are grouped
// Then column layouts (src/model/columns.js), arranged as "Arrange for me" does, on every look that offers them and on the fixtures:
// the long record (Medtech), a short one (Helix), Hungarian A4 with a photo, the long one with a photo, a skills-heavy one
// (checks/fixtures/columns-skills-heavy.json) and two pages. Each page as drawn, against the rules above and these:
//   5 nothing past the page or a column's foot; the side holds at least MIN_CHARS characters a line; a section heading on one line
//     and inside its column, no text past a column's edge; a date line in the side breaks only after a separator; no line starts
//     with "·"; no two pieces of text overlap; the source order is header, main column, side column
//   6 on the long record fitted to one page, the shorter column ends at BALANCE % or lower down
// ONLY=columns draws the column layouts alone. Needs playwright and a Chromium (CHROME_PATH). Writes only under out/, which the measurer cleans up.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as eq } from 'node:util';
import { load, loadResume } from '../src/model/schema.js';
import { setSectionGrouped } from '../src/model/resume.js';
import { contrast, luminance } from '../src/model/tokens.js';
import { THEMES } from '../src/themes.js';
import { designOf, offersOf, PRESETS } from '../src/model/design.js';
import { LAYOUT, offersColumns } from '../src/model/columns.js';
import { arrangeColumns, BALANCE } from '../src/columns-fit.js';
import { fit } from '../src/fit.js';

const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = f => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const clone = x => structuredClone(x);
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? '  — ' + extra : ''}`); if (!cond) failed++; };
const section = t => console.log(`\n— ${t}`);

const MAX_MARKED = 4;
const MIN_MARGIN = 36;       // px, about 9.5 mm: the text's margin, clear of any office printer's unprintable edge
const PRINT_EDGE = 24;       // px, ¼ in or 6.35 mm: no ink nearer the edge (most printers lose the outer 3 to 6 mm, some more)
const SMALL = ['certified', 'patent', 'languages', 'interests'];      // the sections the Design view's grouping is for
const { model } = load(read('data/example.json'));
const resumes = read('data/example-resumes/index.json').map(n => loadResume(read(`data/example-resumes/${n}`), model).recipe);
const pick = (limit, format) => clone(resumes.find(r => r.pageLimit === limit && r.format === format && (r.lang ?? 'en') === 'en' && r.sections.some(s => s.id === 'patent')));
const group = r => { for (const id of SMALL) if (r.sections.some(s => s.id === id && s.weight !== 0)) setSectionGrouped(model, r, id, true); return r; };
const letter = r => ({ ...r, format: 'us-letter', photo: { ...(r.photo ?? {}), show: false } });

// What the page says about itself, read in Chromium (no closures: it is sent there).
function probe(){
  const cs = el => getComputedStyle(el), px = v => Math.round(parseFloat(v) * 100) / 100;
  document.documentElement.classList.add('medium-print');      // the printer edge is about paper: a look may bleed on a screen
  return [...document.querySelectorAll('.page')].map(pg => {
    const r = pg.getBoundingClientRect(), p = cs(pg), title = pg.querySelector('.role-title');
    const bands = [...pg.querySelectorAll(':scope > .band')];
    return {
      box: [r.width, r.height, ...['Top', 'Right', 'Bottom', 'Left'].map(s => px(p[`padding${s}`]))].map(px),
      over: px(Math.max(0, ...bands.map(b => b.getBoundingClientRect().bottom)) - (r.bottom - px(p.paddingBottom))),
      paper: p.backgroundColor,
      // the nearest an element with a fill, a border or a shadow comes to the paper's edge (pseudo-elements are not seen)
      ink: Math.min(Infinity, ...[...pg.querySelectorAll('*')].filter(el => { const c = cs(el);
        return !/rgba\(.*, 0\)$|transparent/.test(c.backgroundColor) || c.backgroundImage !== 'none' || c.boxShadow !== 'none'
          || ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(c[`border${s}Width`]) > 0 && c[`border${s}Style`] !== 'none'); })
        .map(el => { const e = el.getBoundingClientRect(); return e.width && e.height ? Math.min(e.left - r.left, r.right - e.right, e.top - r.top, r.bottom - e.bottom) : Infinity; })),
      title: title ? px(cs(title).fontSize) : null,
      tabs: [...pg.querySelectorAll('.band .tab')].map(t => { const c = cs(t); return { sub: !!t.closest('.band--sub'), bg: c.backgroundColor, shadow: c.boxShadow, color: c.color, size: px(c.fontSize) }; }),
    };
  });
}
// The page mark against what is above it: `gap` from the content box's foot (where the text may reach) to the mark's top, `over`
// how far a band runs past that foot, `edge` from the mark's foot to the paper's.
const MARK_GAP = 16;
function markProbe(){
  return [...document.querySelectorAll('.page')].map(pg => {
    const r = pg.getBoundingClientRect(), foot = r.bottom - parseFloat(getComputedStyle(pg).paddingBottom);
    const mk = pg.querySelector(':scope > .page-mark'), k = mk?.getBoundingClientRect();
    const low = Math.max(...[...pg.querySelectorAll(':scope > .band')].map(b => b.getBoundingClientRect().bottom));
    return { text: mk?.textContent ?? null, gap: k ? Math.round(k.top - foot) : -1, over: Math.round((low - foot) * 100) / 100, edge: k ? Math.round(r.bottom - k.bottom) : -1 };
  });
}
// rgb(255, 236, 128), or color(srgb 1 0.92 0.5) as Chromium writes a color-mix()
const hex = c => '#' + (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(n => Math.round(+n * (c.startsWith('color(') ? 255 : 1)).toString(16).padStart(2, '0')).join('');
const clear = c => /^rgba\(.*, 0\)$/.test(c) || c === 'transparent';
const marked = t => !t.sub && (!clear(t.bg) || t.shadow !== 'none');

// Rule 5 on each page with columns, read in Chromium (no closures). Per page: its fill, each column's end (% of the usable height), what broke.
const MIN_CHARS = 28;
function colProbe(){
  const pages = [...document.querySelectorAll('.page')], W = window;
  const lines = el => { const r = document.createRange(); r.selectNodeContents(el); const tops = new Set(); for (const q of r.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 3)); return tops.size; };
  const right = el => { const r = document.createRange(); r.selectNodeContents(el); return Math.max(-1e9, ...[...r.getClientRects()].filter(q => q.width > 0).map(q => q.right)); };
  const txt = el => el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
  return pages.map(pg => {
    const cs = W.getComputedStyle(pg), R = pg.getBoundingClientRect(), top = R.top + parseFloat(cs.paddingTop), usable = R.bottom - parseFloat(cs.paddingBottom) - top;
    const pct = v => (v == null ? null : Math.round(1000 * (v - top) / usable) / 10);
    const end = el => { const b = [...(el?.querySelectorAll(':scope > .band') ?? [])]; return b.length ? Math.max(...b.map(x => x.getBoundingClientRect().bottom)) : null; };
    const main = pg.querySelector('.col-main'), side = pg.querySelector('.col-side'), fails = [];
    const m = pct(end(main)), sd = pct(end(side));
    if (!main) return { cols: false, fails };
    if (m > 100.5) fails.push(`main column past the page (${m}%)`);
    if (sd > 100.5) fails.push(`side column past the page (${sd}%)`);
    const probe = document.createElement('p'); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;margin:0';
    probe.textContent = 'the quick brown fox jumps over the lazy dog, and then some more words';
    (side.querySelector('.band') ?? side).appendChild(probe);
    const sc = W.getComputedStyle(side), chars = Math.round((side.getBoundingClientRect().width - parseFloat(sc.paddingLeft) - parseFloat(sc.paddingRight)) / (probe.getBoundingClientRect().width / probe.textContent.length));
    probe.remove();
    if (chars < 28) fails.push(`the side holds ${chars} characters a line`);
    const wrap = pg.querySelector('.colwrap');
    const order = [...wrap.children].filter(e => !e.matches('.colhead'));      // (the heads, a row of their own, come first: the header)
    if (order[0] !== main || wrap.querySelector(':scope > .colhead ~ .col-main ~ .colhead, :scope > .col-main ~ .colhead')) fails.push('source order: side before main');
    for (const col of [main, side]){
      const edge = col.getBoundingClientRect().right - parseFloat(W.getComputedStyle(col).paddingRight) + 1.5, name = col === main ? 'main' : 'side';
      for (const h of col.querySelectorAll('h2.tab')) if (h.textContent.trim()){
        if (lines(h) > 1) fails.push(`${name}: heading wraps: "${txt(h)}"`);
        if (right(h) > edge) fails.push(`${name}: heading past the edge: "${txt(h)}"`);
      }
      for (const el of col.querySelectorAll('li, p, .meta, dd, dt, td, span.lang, .skills *')){
        if (el.children.length && [...el.children].some(c => W.getComputedStyle(c).display !== 'inline')) continue;
        if (right(el) > edge){ fails.push(`${name}: text past the edge: "${txt(el)}"`); break; }
      }
      if (col === side) for (const el of col.querySelectorAll('.meta')) if (lines(el) > 1 && (!el.textContent.includes('·') || /\S \S/.test(el.textContent.replace(/· /g, ''))))
        fails.push(`side: a date line wraps inside a part: "${txt(el)}"`);
    }
    { const w = document.createTreeWalker(pg, 4), T = []; for (let t; (t = w.nextNode()); ) T.push(t);
      const rect = (t, i) => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); return r.getBoundingClientRect(); };
      const shown = t => t.parentElement.getBoundingClientRect().height > 0;      // a separator the header hides (one contact item a line) is not on a line
      dots: for (let k = 0; k < T.length; k++) if (shown(T[k])) for (let i = T[k].data.indexOf('·'); i >= 0; i = T[k].data.indexOf('·', i + 1)){
        let kk = k, j = i - 1;
        while (kk >= 0){ while (j >= 0 && /\s/.test(T[kk].data[j])) j--; if (j >= 0) break; kk--; if (kk >= 0) j = T[kk].data.length - 1; }
        if (kk < 0) continue;
        const ra = rect(T[kk], j), rb = rect(T[k], i);
        if (ra.height && rb.height && rb.top > ra.top + 3){ fails.push(`a line starts with "·": "${T[k].data.slice(i, i + 25).trim()}"`); break dots; }
      } }
    const leaves = [...pg.querySelectorAll('li, p, .meta, .tab, h1, h2, h3, dd, dt, .citem, img.portrait, .tagline')].filter(e => e.getBoundingClientRect().height > 0), boxes = leaves.map(e => e.getBoundingClientRect());
    outer: for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++){
      if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
      const a = boxes[i], b = boxes[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3){ fails.push(`overlap: "${txt(leaves[i])}" / "${txt(leaves[j])}"`); break outer; }
    }
    return { cols: true, main: m, side: sd, chars, fails };
  });
}

let open;
try { await import('playwright'); ({ openMeasurer: open } = await import('./lib/browser-measure.mjs')); }
catch { console.log('NOT RUN  this check needs playwright and a Chromium on this machine.'); process.exit(1); }

const cases = [
  { name: 'one page, A4', recipe: pick(1, 'a4') },
  { name: 'two pages, A4', recipe: pick(2, 'a4') },
  { name: 'two pages, A4, small sections grouped', recipe: group(pick(2, 'a4')), grouped: true },
  { name: 'two pages, Letter', recipe: letter(pick(2, 'a4')) },
  { name: 'two pages, Letter, small sections grouped', recipe: group(letter(pick(2, 'a4'))), grouped: true },
];
ok('the example has the resumes this needs', cases.every(c => c.recipe) && cases[1].recipe.pageLimit === 2);

const m = await open({ repo: REPO, data: path.join(REPO, 'data/example.json'), port: 8097 });
// What B2 Marker draws for a case at the same settings (design: a full set, or null for its own defaults), drawn once.
const baselines = new Map();
const baseOf = async (c, design, medium) => {
  const key = JSON.stringify([c.name, design, medium]);
  if (!baselines.has(key)){
    const recipe = { ...clone(c.recipe), overlays: [] };
    if (design) recipe.design = design;
    baselines.set(key, await draw(recipe, medium));
  }
  return baselines.get(key);
};
const draw = async (recipe, medium) => {
  const laid = await m.layout(recipe);
  const pages = await m.inspect(laid, probe, undefined, medium);
  return { count: pages.length, pages };
};
// The rules over one drawing. `grouped`: the small sections are grouped (a two-level section style does it by itself, or the case
// did), so the labels under another are held quiet and the marked ones are counted.
async function hold(c, recipe, { design = null, medium, grouped = c.grouped, label = c.name } = {}){
  const { count, pages } = await draw(recipe, medium), base = await baseOf(c, design, medium);
  const tag = `${label}: ${pages.length} page${pages.length === 1 ? '' : 's'}`;
  ok(`${tag}, nothing overflows`, pages.every(p => p.over <= 0.5), pages.map(p => p.over).join(' · '));
  ok(`  no more pages than B2 Marker's ${base.count}`, count <= base.count);
  ok(`  nothing printed within ${PRINT_EDGE}px of the paper's edge`, pages.every(p => p.ink >= PRINT_EDGE - 0.5), pages.map(p => p.ink).join(' · '));
  ok(`  B2 Marker's page size, margins of ${MIN_MARGIN}px or more`, pages.every((p, i) => (!base.pages[i] || eq(p.box.slice(0, 2), base.pages[i].box.slice(0, 2))) && p.box.slice(2).every(m => m >= MIN_MARGIN)), JSON.stringify(pages.map(p => p.box)));
  const tabs = pages.flatMap(p => p.tabs.map(t => ({ ...t, paper: p.paper, title: p.title })));
  const louder = tabs.filter(t => t.title && t.size > t.title);
  ok('  no label is louder than a job title', !louder.length, louder.map(t => `${t.size}px > ${t.title}px`).join(', '));
  const subs = tabs.filter(t => t.sub);
  if (grouped){
    // the palest main tab on the pages: a grouped label may be a tint only where the main ones are filled, and paler still
    const main = Math.max(...tabs.filter(t => !t.sub && !clear(t.bg)).map(t => luminance(hex(t.bg))));
    const behind = t => hex(clear(t.bg) ? t.paper : t.bg);
    const quiet = t => t.shadow === 'none' && (clear(t.bg) || luminance(hex(t.bg)) > main + 0.03) && contrast(hex(t.color), behind(t)) >= 4.5;
    ok(`  ${subs.length} grouped labels are quieter than the main ones and read on what is behind them`, subs.length > 0 && subs.every(quiet),
      subs.map(t => `${t.bg} ${t.shadow} ${contrast(hex(t.color), behind(t))?.toFixed(2)}`).join(', '));
    const per = pages.map(p => p.tabs.filter(marked).length);
    ok(`  at most ${MAX_MARKED} marked labels on a page [${per.join(' · ')}]`, per.every(n => n <= MAX_MARKED));
  }
}

let drawn = 0;
const ALL = process.env.ONLY !== 'columns';
try {
  if (ALL) for (const look of THEMES){
    section(`${look.name} (${look.id})`);
    for (const c of cases){
      await hold(c, { ...clone(c.recipe), overlays: look.layers.slice(1) }); drawn++;
    }
  }

  // Every setting a look in the picker offers, one at a time.
  const c = cases[1], total = { combos: 0 };
  if (ALL) for (const look of THEMES.filter(x => !x.earlier)){
    section(`${look.name} (${look.id}): every setting it offers`);
    const O = offersOf(look, c.recipe.format), D = designOf({ format: c.recipe.format }, look), seen = new Set();
    const tries = [
      ...O.preset.map(v => ['preset', v]), ...O.density.map(v => ['density', v]),
      ...O.fonts.map(v => ['fonts', v]), ...O.size.map(v => ['size', v]),
      ['medium', 'print'], ['medium', 'pen'],
    ];
    for (const [key, value] of tries){
      const medium = key === 'medium' ? value : undefined, design = key === 'medium' ? D : { ...D, [key]: value };
      const id = JSON.stringify([design, medium]);
      if (seen.has(id) || (key !== 'medium' && D[key] === value)) continue;      // the look's own defaults are the cases above
      seen.add(id); total.combos++;
      const recipe = { ...clone(c.recipe), overlays: look.layers.slice(1), design: Object.fromEntries(Object.entries(design).filter(([k, v]) => v !== D[k])) };
      if (!Object.keys(recipe.design).length) delete recipe.design;
      // the settings in force, which B2 Marker is drawn at too; a two-level section style groups the small sections itself
      const eff = designOf(recipe, look), two = PRESETS[eff.preset]?.rank === 'two';
      await hold(c, recipe, { design: eff, medium, grouped: two, label: `${key} ${value}` }); drawn++;
    }
  }
  // The page mark (Design > Page numbers) on every look, two pages in A4 and Letter, on a screen, printed and for a pen: one on
  // every page, its text the setting's, clear of the printer's edge, and the text above it never nearer than MARK_GAP.
  if (ALL) for (const look of THEMES){
    section(`${look.name} (${look.id}): page numbers`);
    for (const c of [cases[1], cases[3]]) for (const [pageNumbers, medium] of [['full'], ['full', 'print'], ['full', 'pen'], ['minimal']]){
      const recipe = { ...clone(c.recipe), overlays: look.layers.slice(1), pageMark: 'Curriculum Vitae', design: { ...c.recipe.design, pageNumbers } };
      const laid = await m.layout(recipe), pages = await m.inspect(laid, markProbe, undefined, medium); drawn++;
      const text = pageNumbers === 'minimal' ? /^\d \/ \d$/ : /^.+ · Curriculum Vitae · \d \/ \d$/;
      ok(`${c.name}, ${pageNumbers}${medium ? `, ${medium}` : ''}: ${pages.length} pages, a mark on each, ${Math.min(...pages.map(p => p.gap))}px or more above it, nothing overflows`,
        pages.length > 1 && pages.every(p => text.test(p.text ?? '') && p.over <= 0.5 && p.gap >= MARK_GAP && p.edge >= PRINT_EDGE),
        JSON.stringify(pages));
    }
  }
  // Column layouts: arranged, laid out, and every page held to rules 1 and 5; the long record fitted to one page held to rule 6 too.
  const lib = n => loadResume(read(`data/example-resumes/${n}.json`), model).recipe;
  const long = { ...lib('Medtech Lisboa - Mechanical Engineer'), pageLimit: 1 };
  const skills = loadResume(read('checks/fixtures/columns-skills-heavy.json'), model).recipe;
  skills.sections = clone(long.sections);
  const FIX = {
    long, short: lib('Helix Diagnostics - Product Development Engineer'), hu: lib('Dunamenti Műszer Kft. - Terméktervező'),
    photo: { ...clone(long), photo: { shape: 'rect', show: true } }, skills, two: lib('Medtech Lisboa - Mechanical Engineer'),
  };
  const colCases = [];
  for (const side of LAYOUT.side) for (const width of LAYOUT.width) for (const between of LAYOUT.between) for (const head of LAYOUT.head)
    colCases.push({ fx: 'long', look: 'b2', layout: { side, width, between, head } });
  for (const look of THEMES.filter(x => offersColumns(x) && x.id !== 'b2')) for (const side of LAYOUT.side) for (const between of ['rule', 'panel'])
    colCases.push({ fx: 'long', look: look.id, layout: { side, between } });
  for (const fx of ['short', 'hu', 'photo', 'skills']) colCases.push({ fx, look: 'b2', layout: { side: 'right' } }, { fx, look: 'b2', layout: { side: 'left', width: 'wide', between: 'panel', head: 'across' } });
  for (const look of ['b2', 'dots', 'classic']) for (const pages of LAYOUT.pages) colCases.push({ fx: 'two', look, layout: { side: 'right', pages } });
  colCases.push({ fx: 'two', look: 'b2', layout: { side: 'right' }, letter: true });
  for (const sc of ['right', 'left']) for (const between of ['rule', 'panel']) colCases.push({ fx: 'long', look: 'b2', layout: { side: sc, between }, fitted: true });
  section('column layouts: arranged, then held to the page rules');
  const lookById = id => THEMES.find(x => x.id === id);
  for (const k of colCases){
    const L = lookById(k.look), name = `${k.fx}${k.letter ? ', Letter' : ''}, ${L.name}, ${Object.entries(k.layout).map(([a, b]) => `${a} ${b}`).join(', ')}${k.fitted ? ', fitted' : ''}`;
    let r = { ...clone(FIX[k.fx]), overlays: L.layers.slice(1), layout: { ...k.layout } };
    delete r.pages;
    if (k.letter) r = letter(r);
    if (!k.fitted) r.pageLimit = 0;      // flowed: the rules hold on every page the cut makes
    r = await arrangeColumns(model, r, m.measureFlow);
    if (k.fitted){ const res = await fit(model, r, { measure: m.measure, layout: m.layout }); r = res.recipe ?? r; }
    const laid = await m.layout(r), pages = await m.inspect(laid, colProbe); drawn++;
    const base = await m.inspect(laid, probe);
    const fails = pages.flatMap((p, i) => p.fails.map(f => `p${i + 1}: ${f}`));
    if (base.some(p => p.ink < PRINT_EDGE - 0.5)) fails.push(`printed within ${PRINT_EDGE}px of the edge: ${base.map(p => p.ink).join(' · ')}`);
    if (base.some(p => p.box.slice(2).some(x => x < MIN_MARGIN))) fails.push('a margin under the minimum');
    const last = pages.at(-1), C = pages.filter(p => p.cols);
    if (k.fitted){
      if (pages.length !== 1) fails.push(`fitted to ${pages.length} pages`);
      else if (Math.min(last.main ?? 0, last.side ?? 0) < BALANCE) fails.push(`the shorter column ends at ${Math.min(last.main ?? 0, last.side ?? 0)}% (under ${BALANCE}%)`);
    }
    ok(`${name}: ${pages.length} page${pages.length > 1 ? 's' : ''}, columns on ${C.length}, side ${C.map(p => p.chars).join('/')} ch a line`, C.length > 0 && !fails.length, fails.slice(0, 4).join('; '));
  }
  console.log(`\n${drawn} drawings (${ALL ? `${cases.length * THEMES.length} of the looks at their defaults, ${total.combos} with one setting changed, ` : ''}${colCases.length} in columns)`);
} finally { await m.close(); }

console.log(failed ? `\n${failed} themes-pages check(s) FAILED` : '\nall themes-pages checks passed');
process.exit(failed ? 1 : 0);
