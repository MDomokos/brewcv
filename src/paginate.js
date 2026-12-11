// Cuts a recipe without `pages` into pages at block boundaries (the header, a
// section, or one job), so a bullet never breaks across pages. A hand-written
// `pages` is left alone. Past `pageLimit` the rest stays on the last page and
// overflows, which is what Fit trims.

import { isOmitted, inOrder } from './recipe.js';
import { pageNumbersOf } from './model/design.js';
import { layoutOf } from './model/columns.js';

const TOLERANCE = 0.5;      // px, the same slack pageFill() gives a band

export function flowSlots(data, recipe){
  const sections = new Map((data.sections ?? []).map(s => [s.id, s]));
  const ids = [...new Set(['header', 'summary', ...(recipe.sections ?? []).map(s => (typeof s === 'string' ? s : s?.id))])]
    .filter(id => sections.has(id) && !isOmitted(data, recipe, id));
  return ids.map(id => {
    const s = sections.get(id);
    if (s.kind !== 'entries') return { id };
    const e = recipe.sections?.find(x => x?.id === id);
    return { id, work: structuredClone(inOrder(e?.work ?? s.content.work ?? [], e?.order)) };
  });
}

export const flowRecipe = (data, recipe) => ({ ...structuredClone(recipe), pages: [flowSlots(data, recipe)] });

export const isAuto = recipe => !Array.isArray(recipe?.pages);

// Needs a page mounted with { annotate: true } so each band has data-section.
// Returns plain numbers so paginate() can be tested without a browser.
export function measureBlocks(root){
  const doc = root.ownerDocument ?? globalThis.document;
  const view = doc.defaultView ?? globalThis;
  const pg = root.querySelector('.page');
  if (!pg) throw new Error('measureBlocks: nothing is mounted');
  const cs = view.getComputedStyle(pg);
  const r = pg.getBoundingClientRect();
  const top = r.top + parseFloat(cs.paddingTop);
  const usable = r.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  // what a page that prints the page mark gives up (themes/b2-marker.css); the flowed page is one page, so it has no mark
  const markRoom = parseFloat(cs.getPropertyValue('--page-mark-room')) || 0;
  // in columns a band sits in its column (data-col), in the page's order: the main column's, then the side's
  const side = pg.querySelector(':scope > .colwrap > .col-side');
  const sideFoot = side ? parseFloat(view.getComputedStyle(side).paddingBottom) || 0 : 0;      // the panel's foot
  const bands = [...pg.querySelectorAll(':scope > .band, :scope > .colwrap > div > .band')].map(el => {
    const b = el.getBoundingClientRect(), col = el.parentElement?.getAttribute('data-col');
    return {
      section: el.getAttribute('data-section'),
      ...(col ? { col, sub: el.classList.contains('band--sub') } : {}),
      top: b.top - top, bottom: b.bottom - top,
      entries: [...el.querySelectorAll('.entry')].map(e => {
        const x = e.getBoundingClientRect();
        return { top: x.top - top, bottom: x.bottom - top };
      }),
    };
  });
  return { usable, markRoom, bands, ...(side ? { sideFoot } : {}) };
}

// A job block's `head` is its band's top padding, paid again when the section
// continues on a new page.
export function blocksOf(measured, slots){
  const blocks = [];
  const bands = measured.bands ?? [];
  if (bands.length !== slots.length)
    throw new Error(`paginate: ${bands.length} measured bands for ${slots.length} slots; measure the flowRecipe() of the same recipe`);
  bands.forEach((b, i) => {
    const slot = slots[i];
    if (b.section && b.section !== slot.id)
      throw new Error(`paginate: band ${i} is ${b.section}, expected ${slot.id}`);
    const nextTop = bands[i + 1]?.top ?? b.bottom;
    const gap = Math.max(0, nextTop - b.bottom);
    if (!Array.isArray(slot.work) || !b.entries.length){
      blocks.push({ slot, h: b.bottom - b.top, gap });
      return;
    }
    if (b.entries.length !== slot.work.length)
      throw new Error(`paginate: ${slot.id} measured ${b.entries.length} jobs for ${slot.work.length} listed`);
    const head = b.entries[0].top - b.top;
    b.entries.forEach((e, j) => {
      const last = j === b.entries.length - 1;
      const own = last ? b.bottom - e.top : e.bottom - e.top + (b.bottom - b.entries.at(-1).bottom);
      const step = last ? own : b.entries[j + 1].top - e.top;
      blocks.push({ slot, job: slot.work[j], head, h: own, step, gap: last ? gap : 0, last });
    });
  });
  return blocks;
}

// `markRoom`: the height a page loses to the page mark, which prints only once there are two pages or more.
export function paginate(measured, slots, { pageLimit = 0, markRoom = 0 } = {}){
  const blocks = blocksOf(measured, slots);
  const one = cut(measured.usable);
  return one.length > 1 && markRoom > 0 ? cut(measured.usable - markRoom) : one;

  function cut(usable){
    const pages = [[]];
    let y = 0;
    let openJobs = null;             // the entries slot being filled on this page
    const limitReached = () => pageLimit > 0 && pages.length >= pageLimit;

    for (const b of blocks){
      const page = pages.at(-1);
      // The first job of a section on a page also pays the band's top padding.
      const continuing = b.job !== undefined && openJobs?.id === b.slot.id;
      const need = (continuing ? 0 : b.job !== undefined ? b.head : 0) + b.h;
      const fits = y + need <= usable + TOLERANCE;
      if (!fits && page.length && !limitReached()){
        pages.push([]);
        y = 0;
        openJobs = null;
      }
      place(b);
    }
    // the hand-written shape: a plain id, or { id, work }
    return pages.map(p => p.map(s => (s.work ? s : s.id)));

    function place(b){
      const page = pages.at(-1);
      if (b.job === undefined){
        page.push({ id: b.slot.id });
        y += b.h + b.gap;
        openJobs = null;
        return;
      }
      if (openJobs?.id !== b.slot.id){
        openJobs = { id: b.slot.id, work: [] };
        page.push(openJobs);
        y += b.head;
      }
      openJobs.work.push(structuredClone(b.job));
      y += b.last ? b.h + b.gap : b.step;
      if (b.last) openJobs = null;
    }
  }
}

export async function autoLayout(data, recipe, measureFlow){
  if (!isAuto(recipe)) return recipe;
  const slots = flowSlots(data, recipe);
  const measured = await measureFlow({ ...structuredClone(recipe), pages: [slots] });
  if (layoutOf(recipe) && measured.bands.some(b => b.col)) return colLayout(data, recipe, measureFlow, slots, measured);
  const markRoom = pageNumbersOf(recipe) === 'off' ? 0 : measured.markRoom ?? 0;
  return { ...structuredClone(recipe), pages: paginate(measured, slots, { pageLimit: recipe.pageLimit ?? 0, markRoom }) };
}

// ---- columns ----
// The page cut of a resume in columns (src/model/columns.js). The flow is measured on page 1, in columns. In the page-1-only pattern it is
// measured again as a later page draws it (page 1's grid, full width: `layout.flowAfter`, never saved), for what follows page 1.
// The main column is cut at job boundaries as in one column, from where its first section starts (below the name block with the sidebar
// header). A side section never splits: with the sections grouped under it, it goes on the first column page with room, in order (one that
// doesn't fit holds the rest back). What doesn't fit follows on a later column page (every page), or on the next full-width page
// (page 1 only). Past pageLimit the rest stays on the last page, where Fit trims it. A page with a page mark keeps its room, as in one column.
async function colLayout(data, recipe, measureFlow, slots, mc){
  const R = structuredClone(recipe), every = layoutOf(R).pages === 'every', pageLimit = R.pageLimit ?? 0;
  const byId = new Map(slots.map(x => [x.id, x]));
  const mainB = mc.bands.filter(b => b.col === 'main'), sideB = mc.bands.filter(b => b.col === 'side');
  const top = b => (b.length ? Math.min(...b.map(x => x.top)) : 0);
  const mainBlocks = blocksOf({ bands: mainB }, mainB.map(b => byId.get(b.section)));
  // the side's sections, each with those grouped under it, and the gap that follows
  const units = [];
  sideB.forEach((b, i) => {
    if (b.sub && units.length) units.at(-1).ids.push(b.section), units.at(-1).bottom = b.bottom;
    else units.push({ ids: [b.section], top: b.top, bottom: b.bottom });
    units.at(-1).gap = sideB[i + 1] ? sideB[i + 1].top - b.bottom : 0;
  });
  let flat = new Map();
  if (!every){
    const mf = await measureFlow({ ...R, layout: { ...R.layout, flowAfter: true }, pages: [slots] });
    const key = b => `${b.slot.id}|${b.job === undefined ? '' : JSON.stringify(b.job)}`;
    for (const b of blocksOf(mf, slots)) flat.set(key(b), b);
    flat.key = key;
  }
  const markRoom = pageNumbersOf(R) === 'off' ? 0 : mc.markRoom ?? 0;
  const one = cut(mc.usable);
  const pages = one.length > 1 && markRoom > 0 ? cut(mc.usable - markRoom) : one;
  const head = slots.filter(x => x.id === 'header' || x.id === 'summary').map(x => x.id);
  return { ...R, pages: pages.map((p, n) => [...(n === 0 ? head : []), ...p.main, ...p.side]) };

  function cut(usable){
    const sideRoom = usable - (mc.sideFoot ?? 0);
    const pages = [];
    let pg = null;
    const full = () => pageLimit > 0 && pages.length >= pageLimit;
    const open = () => {
      const n = pages.length;
      pg = { n, cols: every || n === 0, main: [], side: [], y: n === 0 ? top(mainB) : 0, sy: n === 0 ? top(sideB) : 0, last: null, jobs: null };
      pages.push(pg);
    };
    const dims = b => (pg.cols || !flat.key ? b : flat.get(flat.key(b)) ?? b);
    open();
    for (const b of mainBlocks){
      let d = dims(b);
      const need = () => (b.job !== undefined && pg.jobs?.id === b.slot.id ? 0 : b.job !== undefined ? d.head : 0) + d.h;
      if (pg.y + need() > usable + TOLERANCE && pg.main.length && !full()){ open(); d = dims(b); }
      if (b.job === undefined){ pg.main.push(b.slot.id); pg.y += d.h + (d.gap ?? 0); pg.jobs = null; continue; }
      if (pg.jobs?.id !== b.slot.id){ pg.jobs = { id: b.slot.id, work: [] }; pg.main.push(pg.jobs); pg.y += d.head; }
      pg.jobs.work.push(structuredClone(b.job));
      pg.y += b.last ? d.h + (d.gap ?? 0) : d.step;
      if (b.last) pg.jobs = null;
    }
    const fits = (p, u) => p.sy + (p.last ? p.last.gap : 0) + (u.bottom - u.top) <= sideRoom + TOLERANCE;
    const put = (p, u) => { p.sy += (p.last ? p.last.gap : 0) + (u.bottom - u.top); p.last = u; p.side.push(...u.ids); };
    const rest = [];
    for (const u of units){
      const p = !rest.length && pages.find(x => x.cols && fits(x, u));
      if (p) put(p, u); else rest.push(u);
    }
    for (const u of rest){
      if (every){
        if (!fits(pg, u) && !full()) open();
        put(pg, u);
        continue;
      }
      // page 1 only: after the main column on the next full-width page, measured as that page draws it
      for (const id of u.ids){
        const f = flat.get(`${id}|`), h = f?.h ?? 0, gap = f?.gap ?? 0;
        if (pg.cols || pg.y + h > usable + TOLERANCE){ if (!full()) open(); }
        (pg.cols ? pg.side : pg.main).push(id); pg.y += h + gap;      // past the limit on a column page: it overflows the side
      }
    }
    return pages;
  }
}
