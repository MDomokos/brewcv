// Column layouts: a main column and a side column on a page. Pure: no DOM.
// recipe.layout = { side, width, between, head, pages }, absent for one column. Each key takes only the values below; one left out is
// its default, and a resume at the defaults keeps `side` alone, so `layout` is never empty. A look offers columns with `design.layouts`
// in src/themes.js. recipe.sections[i].col = 'main' | 'side' is a section the person placed (a pin); without it a short section goes in the
// side column, unless Arrange for me put it in the main column (`layout.spill`, a list of section ids, not a pin). A section of jobs
// (entries with bullets) never goes in the side.

import { lookOf } from '../themes.js';
import { PAGE } from './lock.js';

export const LAYOUT = {
  side: ['right', 'left'],                // where the side column stands
  width: ['narrow', 'wide'],              // the side's share: 34 or 40 of 100
  between: ['rule', 'space', 'panel'],    // a hairline in the gap, the gap alone, or the side on a tinted panel
  head: ['sidebar', 'across'],            // the photo and the contact head the side column, or the header runs across both columns
  pages: ['first', 'every'],              // columns on page 1 only (the rest full width), or on every page
};
export const MAIN_ONLY = ['experience', 'projects'];
// the parts of a page that are not a section of a column
const HEAD = ['header', 'summary'];

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
export const offersColumns = look => !!look?.design?.layouts;

// A resume's layout on its look, every key filled in; null for one column, or on a look that offers no columns.
export function layoutOf(recipe, look = lookOf(recipe)){
  const L = recipe?.layout;
  if (!isObj(L) || !LAYOUT.side.includes(L.side) || !offersColumns(look)) return null;
  const out = Object.fromEntries(Object.entries(LAYOUT).map(([k, vs]) => [k, vs.includes(L[k]) ? L[k] : vs[0]]));
  if (look.design.layouts.head) out.head = look.design.layouts.head;      // Banner: its colour band is the header, across the page
  out.spill = Array.isArray(L.spill) ? L.spill.filter(x => typeof x === 'string') : [];
  return out;
}
export const colsOn = recipe => !!layoutOf(recipe);

// Why a `layout` (as an agent writes it in picks.json) is not one `look` offers: one line per problem, [] when it is.
export function layoutProblems(layout, look){
  if (layout === null || layout === undefined) return [];
  if (!offersColumns(look)) return [`layout: ${look?.id ?? 'this look'} offers no columns`];
  if (!isObj(layout)) return ['layout: must be an object'];
  if (!('side' in layout)) return ['layout.side: needed (right or left)'];
  return Object.entries(layout).filter(([k]) => k !== 'spill').map(([k, v]) => !(k in LAYOUT) ? `layout.${k}: not a setting (${Object.keys(LAYOUT).join(', ')})`
    : LAYOUT[k].includes(v) ? '' : `layout.${k}: ${JSON.stringify(v)} is not one of ${LAYOUT[k].join(', ')}`).filter(Boolean);
}

// Sets one key of the layout; side null is one column. Only what differs from the defaults is kept, side always.
export function setLayout(recipe, key, value){
  if (key === 'side' && value === null){ delete recipe.layout; return; }
  if (!(key in LAYOUT) || !LAYOUT[key].includes(value)) return;
  const L = { side: LAYOUT.side[0], ...(isObj(recipe.layout) ? recipe.layout : {}), [key]: value };
  for (const k of Object.keys(L)) if (k !== 'spill' && (!(k in LAYOUT) || (k !== 'side' && L[k] === LAYOUT[k][0]))) delete L[k];
  recipe.layout = L;
}

const entryOf = (recipe, id) => (recipe?.sections ?? []).find(x => isObj(x) && x.id === id);
// The column a section prints in: { col, pinned, fixed }. fixed: it can only go in the main column. null for the header and the summary.
export function colOf(recipe, id){
  if (HEAD.includes(id)) return null;
  if (MAIN_ONLY.includes(id)) return { col: 'main', pinned: false, fixed: true };
  const c = entryOf(recipe, id)?.col;
  if (c === 'main' || c === 'side') return { col: c, pinned: true, fixed: false };
  return { col: Array.isArray(recipe?.layout?.spill) && recipe.layout.spill.includes(id) ? 'main' : 'side', pinned: false, fixed: false };
}
export const canSide = id => !HEAD.includes(id) && !MAIN_ONLY.includes(id);

// Pins a section to a column (the person placed it). Refused for a section of jobs in the side.
export function pinCol(recipe, id, col){
  if (col === 'side' && !canSide(id)) return false;
  const i = (recipe.sections ?? []).findIndex(x => x === id || (isObj(x) && x.id === id));
  if (i < 0) return false;      // only a section the resume lists: listing one would switch it on
  if (typeof recipe.sections[i] === 'string') recipe.sections[i] = { id };
  recipe.sections[i].col = col;
  return true;
}
// Arrange for me: every section's place is the arrangement's again, `spill` the sections it puts in the main column.
export function unpinAll(recipe, spill = []){
  const held = Array.isArray(recipe?.locked) ? recipe.locked : [];      // a locked section, or the locked page, keeps its place
  if (held.includes(PAGE)) return;
  for (const e of recipe?.sections ?? []) if (isObj(e) && !held.includes(e.id)) delete e.col;
  if (isObj(recipe?.layout)){ if (spill.length) recipe.layout.spill = [...spill]; else delete recipe.layout.spill; }
}

// A version's line count is stored per column width (src/render.js measureKey, then this): the side's width, and which column.
export const colSuffix = (L, col) => (L && col ? `|cols-${L.width}-${col}` : '');
// The column a fact prints in: the header's name and title head the main column, its contact the side; the summary is the main's.
export function colOfRow(recipe, sectionId, fact, display){
  if (sectionId === 'header') return fact === display?.contact ? 'side' : 'main';
  if (sectionId === 'summary') return 'main';
  return colOf(recipe, sectionId)?.col ?? null;
}
// A column's share of the one-column text width, for a version not yet measured there (about, on both papers).
export const COL_SHARE = { narrow: { main: 0.85, side: 0.44 }, wide: { main: 0.77, side: 0.51 } };

// The CSS of a resume's columns, after its look's stylesheets and settings (lookCss adds it). The grid: 48 px margins, a 40 px gap with
// the hairline in its middle, 66/34 or 60/40, 26 px (times the density's scale) between sections. A page after page 1 in the page-1-only
// pattern keeps page 1's margins, with the labels above the text. '' for one column.
const BANDS = ['.page--cols .colwrap > div > .band', '.page--after-cols > .band--section'];
const each = (rest, sel = BANDS) => { const i = rest.indexOf('{'); return sel.map(x => x + rest.slice(0, i)).join(',') + rest.slice(i); };
export function columnCss(recipe, look = lookOf(recipe)){
  const L = layoutOf(recipe, look);
  if (!L) return '';
  return `
.page.page--cols{--page-pad-l:48px;--page-pad-r:48px;--colgap:40px;--side-tint:color-mix(in srgb,var(--accent) 16%,var(--paper));--col-band-gap:calc(26px * var(--space-scale))}
.page.w-narrow{--main:66fr;--side:34fr}.page.w-wide{--main:60fr;--side:40fr}
.page.cols-right{--cols:var(--main) var(--side);--areas:"hm hs" "m s"}.page.cols-left{--cols:var(--side) var(--main);--areas:"hs hm" "s m"}
.page--cols .colwrap{--band-gap:var(--col-band-gap);--rule-above:calc(13px * var(--space-scale));display:grid;grid-template-columns:var(--cols);grid-template-areas:var(--areas);column-gap:var(--colgap);align-items:start;margin-top:24px}
.page--cols .colwrap > .col-main{grid-area:m}.page--cols .colwrap > .col-side{grid-area:s}.page--cols .colwrap > .colhead--main{grid-area:hm}.page--cols .colwrap > .colhead--side{grid-area:hs}
.page--cols .colwrap:first-child,.page--cols.head-sidebar .colwrap{margin-top:0}
.page--cols .colwrap > .col-side{align-self:stretch;position:relative}
.page--cols.between-rule .colwrap > .col-side::after{content:"";position:absolute;top:2px;bottom:0;border-left:1px solid var(--rule-quiet)}
.page--cols.between-rule.cols-right .colwrap > .col-side::after{left:calc(var(--colgap) / -2)}
.page--cols.between-rule.cols-left .colwrap > .col-side::after{right:calc(var(--colgap) / -2)}
.page--cols.between-panel .colwrap > .col-side{background:var(--side-tint);padding:14px 16px 16px;border-radius:4px;margin:0 -16px}
${each('{display:block;margin:0}')}
${each(' + .band{margin-top:var(--col-band-gap)}')}
${each('.band--sub{margin-top:var(--band-gap-sub)}')}
.page--after-cols{--band-gap:var(--col-band-gap)}
${each(' > .band__gutter{width:auto;display:flex;flex-direction:row;align-items:baseline;margin-bottom:8px}')}
${each(' > .band__gutter:empty{display:none}')}
${each(' > .band__content{width:auto;padding-top:0}')}
${each(' .tab{align-self:auto}')}
.page--cols .colwrap > div > .band:first-child::before{display:none}
.page--cols .colwrap > div > .band:first-child > .band__gutter::before{display:none!important}
.page--cols .band--header.band--moved{display:block;height:0;min-height:0;margin:0;padding:0;border:0;overflow:hidden}
.page--cols .colhead{margin-bottom:var(--col-band-gap);align-self:start}
.page--cols .colwrap > .colhead--side{align-self:stretch;display:flex;flex-direction:column;justify-content:flex-end;position:relative;margin-bottom:0;padding-bottom:var(--col-band-gap)}
.page--cols.between-rule .colwrap > .colhead--side::after{content:"";position:absolute;top:2px;bottom:0;border-left:1px solid var(--rule-quiet)}
.page--cols.between-rule.cols-right .colwrap > .colhead--side::after{left:calc(var(--colgap) / -2)}
.page--cols.between-rule.cols-left .colwrap > .colhead--side::after{right:calc(var(--colgap) / -2)}
.page--cols.between-rule .colwrap > .colhead--side ~ .col-side::after{top:0}
.page--cols.between-panel .colwrap > .colhead--side{background:var(--side-tint);padding:14px 16px var(--col-band-gap);border-radius:4px 4px 0 0;margin:0 -16px}
.page--cols.between-panel .colwrap > .colhead--side ~ .col-side{padding-top:0;border-radius:0 0 4px 4px}
.page.page--cols :is(.colhead--main,.hsplit) :is(.namemark,.name){text-align:left;margin-left:0;margin-right:0}
.page.page--cols :is(.colhead--main,.hsplit) .tagline{text-align:left;margin:6px 0 0;padding:0;width:auto}
.page.page--cols :is(.colhead--main,.hsplit) .summary{margin:12px 0 0;text-align:left}
.page.page--cols :is(.colhead--side,.hsplit) .contact{margin:0;line-height:1.65;text-align:left}
.page.page--cols :is(.colhead--side,.hsplit) .contact__sep{display:block;height:0;overflow:hidden}
.page--cols .colhead--side .portrait{position:static;display:block;margin:0 0 16px;width:120px}
.page--cols .colwrap .col-side .runs,.page--cols .colwrap .col-side .runs *{font-weight:var(--fw-regular)}
.page--cols .colwrap .col-side .skills{grid-template-columns:minmax(0,1fr)}
.page--cols .colwrap .col-side .band[data-section="languages"] .pairs{grid-template-columns:max-content minmax(0,1fr)}
.page--cols .colwrap .sep{white-space:nowrap}
.page--cols .colwrap .col-side .meta{white-space:nowrap}
.page--cols .colwrap .col-side .meta .sep-gap{white-space:normal}
.page--cols .band--header.band--across{display:block;min-height:0;padding-bottom:20px;border-bottom:1px solid var(--rule-quiet)}
.page--cols .band--header.band--across > .band__gutter{display:none}
.page--cols .band--header.band--across > .band__content{width:auto;max-width:none;margin-left:0;margin-right:0}
.page--cols .hsplit{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,max-content);column-gap:var(--colgap);align-items:end;text-align:left}
.page--cols .hsplit .h-side{max-width:240px}
.page--cols .hsplit .h-main.has-photo{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:22px;align-items:center}
.page--cols .hsplit .h-main.has-photo .portrait{position:static;margin:0;width:104px}
${look.design.dotMarks ? DOT_RAILS : ''}`.trim();
}
// A look whose section marks are dots (Timeline): each column's dots stand in the space to its left, the page margin or the gap (on the
// hairline), 8 px inside a panel; the line runs through a section of entries in its column.
const DOT_RAILS = `
.page--cols.cols-right .col-main,.page--cols.cols-left .col-side{--rail:18px}
.page--cols.cols-right .col-side,.page--cols.cols-left .col-main{--rail:calc(var(--colgap) / 2)}
.page--cols.between-panel .col-side{--rail:8px}
.page--after-cols{--rail:18px}
${each(' .band--section{position:relative}')}
${each('.band--section::after{left:calc(-1 * var(--rail) - 4.5px)}')}
${each('.band--section.band--sub::after{left:calc(-1 * var(--rail) - 3.5px)}')}
${each('.band--section:has(.entries)::before{display:block;content:"";position:absolute;left:calc(-1 * var(--rail) - .75px);top:var(--dot-top);bottom:0;width:1.5px;border-top:0;background:var(--line)}')}
${each(' .entry::before{left:calc(-1 * var(--rail) - 3.5px)}')}`;
