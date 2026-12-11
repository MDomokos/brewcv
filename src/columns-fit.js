// Column layouts and Fit: Arrange for me, and the offers Fit makes after it runs. No DOM of its own: the caller passes the measuring
// (src/paginate.js measureBlocks for a flowed page, src/render.js measurePages for drawn pages) and a dry run of Fit, so the app and the
// checks (checks/lib/browser-measure.mjs) run the same code.

import { FILL_BAND } from './fit.js';
import { flowSlots } from './paginate.js';
import { layoutOf, colOf, unpinAll } from './model/columns.js';
import { lookOf } from './themes.js';
import { offersOf, designOf, setDesign } from './model/design.js';

export const BALANCE = 75;      // a column page is balanced when its shorter column ends at 75% of the page or lower down
export const GAIN = 8;          // points of the page one column must fill more than two, to be offered
const SIDE_MAX = FILL_BAND[1] / 100;      // the side never ends past the band: Fit trims the main column's jobs, not the side
const MOST = 12;                // free sections tried in every split (4096 splits); past it the rest stay in the side

// Arrange for me: each free short section (not a job, not pinned) measured once in each column, then every split between the columns tried
// on those heights. Kept: the side within the band, then the page that ends highest, then the columns that end nearest each other. The
// sums are an estimate, so while the side still runs past, its last free section moves to the main column. `unpin`: the sections the
// person placed are free again (the button). Returns the recipe with `layout.spill`, the free sections it put in the main column.
export async function arrangeColumns(data, recipe, measureFlow, { unpin = false } = {}){
  const R = structuredClone(recipe);
  if (!layoutOf(R)) return R;
  if (unpin) unpinAll(R);
  const at = spill => { if (spill.length) R.layout.spill = [...spill]; else delete R.layout.spill; return measureFlow({ ...structuredClone(R), pages: [flowSlots(data, R)] }); };
  const col = (M, c) => M.bands.filter(b => b.col === c);
  const B = await at([]);
  const free = col(B, 'side').map(b => b.section).filter(id => !colOf(R, id).pinned).slice(0, MOST);
  const cap = B.usable * SIDE_MAX - (B.sideFoot ?? 0);
  const end = M => Math.max(0, ...col(M, 'side').map(b => b.bottom));
  let spill = [];
  if (free.length){
    const A = await at(free);
    const hs = (M, c) => Object.fromEntries(col(M, c).map(b => [b.section, b.bottom - b.top]));
    const gap = (M, c) => { const b = col(M, c).filter(x => !x.sub); return b.length > 1 ? b[1].top - b[0].bottom : null; };
    const hA = hs(A, 'main'), hB = hs(B, 'side'), gM = gap(A, 'main') ?? gap(B, 'main') ?? 26, gS = gap(B, 'side') ?? gM;
    const sideTop = Math.min(...col(B, 'side').map(b => b.top)), base = Math.max(0, ...col(B, 'main').map(b => b.bottom));
    const pinned = col(B, 'side').map(b => b.section).filter(id => !free.includes(id));
    let best = null;
    for (let m = 0; m < 1 << free.length; m++){
      const side = [...pinned, ...free.filter((_, i) => m & (1 << i))], inMain = free.filter((_, i) => !(m & (1 << i)));
      const sideEnd = side.length ? sideTop + side.reduce((v, id) => v + hB[id], 0) + gS * (side.length - 1) : sideTop;
      const mainEnd = base + inMain.reduce((v, id) => v + gM + hA[id], 0);
      const score = [sideEnd > cap + 0.5 ? 1 : 0, Math.max(mainEnd, sideEnd), Math.abs(mainEnd - sideEnd)];
      if (score.some(v => !Number.isFinite(v))) continue;      // a height not measured: this split can't be judged
      if (!best || better(score, best.score)) best = { inMain, score };
    }
    spill = best?.inMain ?? [];
  }
  for (let k = 0; k < 8; k++){
    const M = await at(spill);
    if (end(M) <= cap + 0.5) break;
    const id = col(M, 'side').map(b => b.section).filter(x => !colOf(R, x).pinned).at(-1);
    if (!id) break;
    spill = [...spill, id];
  }
  if (spill.length) R.layout.spill = spill; else delete R.layout.spill;
  return R;
}
// the side within the band first, then a page that ends higher (by more than half a pixel), then columns that end nearer each other
const better = (a, b) => a[0] !== b[0] ? a[0] < b[0] : Math.abs(a[1] - b[1]) > 0.5 ? a[1] < b[1] : a[2] < b[2];

// The shorter column as a share of the longer on a measured page (src/render.js measurePages, Fit's report); 1 in one column.
export const colRatio = page => { const c = page?.cols; if (!c) return 1; const hi = Math.max(c.main, c.side); return hi > 0 ? Math.min(c.main, c.side) / hi : 1; };
const kept = rep => rep.added.length - rep.dropped.length;
const fillOf = rep => rep.pages.at(-1)?.fill ?? 0;

// What Fit offers after it ran, or null. Never applied here: the caller shows it, and one click applies `recipe` (one Undo takes it back).
//   { kind: 'first' }: columns on every page, and the last page's side column is empty: columns on page 1 only.
//   { kind: 'one', fill, to, step? }: a one-page resume in columns left very empty (or the columns can't balance) where one column fits and
//     fills more; `step` the look's setting that also fills one column, when one column alone would still be under the band.
//   { kind: 'two', fill, more, to }: one column runs over the band or leaves lines out, where two columns fit and keep more.
//   { kind: 'fill', fill, to, step }: everything worth keeping is on the page and it is under the band: the look's next spacing, size or both.
// io: { fitDry(recipe) -> fit's result, arrange(recipe) -> Arrange for me }.
// `before` is the recipe Fit started from, `res` what it returned (already applied).
export async function fitOffer(before, res, io){
  const L = layoutOf(before);
  if (L?.pages === 'every'){
    const p = res.report.pages, last = p.at(-1);
    if (p.length > 1 && last?.cols && last.cols.side < 0.5) return { kind: 'first', recipe: { ...structuredClone(res.recipe), layout: { ...res.recipe.layout, pages: 'first' } } };
    return null;
  }
  if (before.pageLimit !== 1) return null;
  return (await layoutOffer(before, res, io, L)) ?? (await fillOffer(before, res, io, L));
}

async function layoutOffer(before, res, io, L){
  const rep = res.report, fill = fillOf(rep), [lo, hi] = FILL_BAND;
  const empty = !!L && fill < lo, full = !L && (fill > hi || rep.dropped.length > 0);
  if (!empty && !full) return null;
  let alt = structuredClone(before);
  if (L) delete alt.layout;
  else { alt.layout = { side: 'right' }; alt = await io.arrange(alt); }
  const r2 = await io.fitDry(alt);
  if (r2.error) return null;
  const to = fillOf(r2.report), fits = r2.report.pages.length === 1 && to <= hi && !(r2.report.pages[0].overflow > 0);
  if (L){
    const unbalanced = colRatio(rep.pages[0]) * fill < BALANCE;
    if (!fits || !(to - fill >= GAIN || unbalanced)) return null;
    if (to < lo){      // one column alone is still under the band: with the step that fills it, as one change
      const f = await fillSteps(alt, kept(rep), io);
      return f && { kind: 'one', fill, to: f.fill, step: f.step, recipe: f.recipe };
    }
    return { kind: 'one', fill, to, recipe: r2.recipe };
  }
  const more = kept(r2.report) - kept(rep);
  return fits && (more >= 2 || fill > hi) ? { kind: 'two', fill, more, dropped: rep.dropped.length, to, recipe: r2.recipe } : null;
}

async function fillOffer(before, res, io, L){
  const rep = res.report, fill = fillOf(rep);
  if (rep.pages.length !== 1 || fill >= FILL_BAND[0]) return null;
  // in columns the step must balance them too: only the longer column fills the page, so the shorter has to reach 75% as well
  const ratio = colRatio(rep.pages[0]);
  const f = await fillSteps(before, kept(rep), io, to => ratio * to >= BALANCE);
  return f && { kind: 'fill', fill, to: f.fill, step: f.step, recipe: f.recipe };
}

// The nearest of the look's own steps (roomier spacing, then larger text, then both) that lands `before` in the band keeping `need`
// lines: { step: { density?, size? }, fill, recipe }, or null. Only steps the look offers.
export async function fillSteps(before, need, io, ok = () => true){
  const [lo, hi] = FILL_BAND, look = lookOf(before), O = offersOf(look, before.format), d = designOf(before, look);
  if (!O) return null;
  const roomier = O.density.slice(0, O.density.indexOf(d.density)).reverse(), larger = O.size.slice(O.size.indexOf(d.size) + 1);      // nearest first
  const steps = [...roomier.map(x => ({ density: x })), ...larger.map(x => ({ size: x })), ...roomier.flatMap(x => larger.map(y => ({ density: x, size: y })))];
  for (const step of steps){
    const alt = structuredClone(before);
    for (const [k, v] of Object.entries(step)) setDesign(alt, look, k, v);
    const r = await io.fitDry(alt);
    if (r.error) continue;
    const p = r.report.pages, to = fillOf(r.report);
    if (p.length === 1 && to >= lo && to <= hi && !(p[0].overflow > 0) && kept(r.report) >= need && ok(to)) return { step, fill: to, recipe: r.recipe };
  }
  return null;
}
