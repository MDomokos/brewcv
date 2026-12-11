// Column layouts: a main column and a side column on a page. Pure: no DOM.
// recipe.layout = { side, width, between, head, pages }, absent for one column. Each key takes only the values below; one left out is
// its default, and a resume at the defaults keeps `side` alone, so `layout` is never empty. A look offers columns with `design.layouts`
// in src/themes.js. recipe.sections[i].col = 'main' | 'side' is a section the person placed (a pin); without it a short section goes in the
// side column. A section of jobs (entries with bullets) never goes in the side.

import { lookOf } from '../themes.js';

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
  return out;
}
export const colsOn = recipe => !!layoutOf(recipe);

// Why a `layout` (as an agent writes it in picks.json) is not one `look` offers: one line per problem, [] when it is.
export function layoutProblems(layout, look){
  if (layout === null || layout === undefined) return [];
  if (!offersColumns(look)) return [`layout: ${look?.id ?? 'this look'} offers no columns`];
  if (!isObj(layout)) return ['layout: must be an object'];
  if (!('side' in layout)) return ['layout.side: needed (right or left)'];
  return Object.entries(layout).map(([k, v]) => !(k in LAYOUT) ? `layout.${k}: not a setting (${Object.keys(LAYOUT).join(', ')})`
    : LAYOUT[k].includes(v) ? '' : `layout.${k}: ${JSON.stringify(v)} is not one of ${LAYOUT[k].join(', ')}`).filter(Boolean);
}

// Sets one key of the layout; side null is one column. Only what differs from the defaults is kept, side always.
export function setLayout(recipe, key, value){
  if (key === 'side' && value === null){ delete recipe.layout; return; }
  if (!(key in LAYOUT) || !LAYOUT[key].includes(value)) return;
  const L = { side: LAYOUT.side[0], ...(isObj(recipe.layout) ? recipe.layout : {}), [key]: value };
  for (const k of Object.keys(L)) if (!(k in LAYOUT) || (k !== 'side' && L[k] === LAYOUT[k][0])) delete L[k];
  recipe.layout = L;
}

const entryOf = (recipe, id) => (recipe?.sections ?? []).find(x => isObj(x) && x.id === id);
// The column a section prints in: { col, pinned, fixed }. fixed: it can only go in the main column. null for the header and the summary.
export function colOf(recipe, id){
  if (HEAD.includes(id)) return null;
  if (MAIN_ONLY.includes(id)) return { col: 'main', pinned: false, fixed: true };
  const c = entryOf(recipe, id)?.col;
  return c === 'main' || c === 'side' ? { col: c, pinned: true, fixed: false } : { col: 'side', pinned: false, fixed: false };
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
// Arrange for me: every section's place is the arrangement's again.
export function unpinAll(recipe){
  for (const e of recipe?.sections ?? []) if (isObj(e)) delete e.col;
}
