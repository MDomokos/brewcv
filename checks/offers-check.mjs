#!/usr/bin/env node
// node checks/offers-check.mjs
// Fit's offers after it ran (src/columns-fit.js fitOffer), on the example's own resumes measured in Chromium: each kind fires where it
// should, the recipe it offers does what it says (one page, in the band, the lines it promised), and a resume that is fine gets none.
// Needs playwright and a Chromium (CHROME_PATH). Writes only under out/, which the measurer cleans up.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, loadResume } from '../src/model/schema.js';
import { arrangeColumns, fitOffer, colRatio, BALANCE } from '../src/columns-fit.js';
import { fit, FILL_BAND } from '../src/fit.js';
import { THEMES, lookOf } from '../src/themes.js';
import { designOf } from '../src/model/design.js';

const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = f => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? '  — ' + extra : ''}`); if (!cond) failed++; };

let open;
try { await import('playwright'); ({ openMeasurer: open } = await import('./lib/browser-measure.mjs')); }
catch { console.log('NOT RUN  this check needs playwright and a Chromium on this machine.'); process.exit(1); }

const { model } = load(read('data/example.json'));
const lib = n => { const r = loadResume(read(`data/example-resumes/${n}.json`), model).recipe; delete r.pages; return r; };
const medtech = lib('Medtech Lisboa - Mechanical Engineer'), helix = lib('Helix Diagnostics - Product Development Engineer');
const b2 = THEMES.find(x => x.id === 'b2').layers.slice(1);
const CASES = [
  { name: 'the long record in one column runs over: two columns', want: 'two', recipe: { ...structuredClone(medtech), pageLimit: 1, overlays: b2 } },
  { name: 'a short record in columns is left empty: one column', want: 'one', recipe: { ...structuredClone(helix), overlays: b2, layout: { side: 'right' } } },
  { name: 'a short record in one column, in the band: nothing', want: null, recipe: { ...structuredClone(helix), overlays: b2 } },
  { name: 'a short record, compact: the roomier step', want: 'fill', recipe: { ...structuredClone(helix), overlays: b2, design: { density: 'compact' } } },
  { name: 'two pages with columns on every page, the side empty on page 2: columns on page 1 only', want: 'first', recipe: { ...structuredClone(medtech), overlays: b2, layout: { side: 'right', pages: 'every' } } },
];

const m = await open({ repo: REPO, data: path.join(REPO, 'data/example.json'), port: 8098 });
const fitDry = r => fit(model, r, { measure: m.measure, layout: m.layout });
const io = { fitDry, arrange: r => arrangeColumns(model, r, m.measureFlow) };
try {
  for (const c of CASES){
    const before = c.recipe.layout ? await io.arrange(c.recipe) : c.recipe;
    const snap = JSON.stringify(before), res = await fitDry(before);
    const o = res.error ? null : await fitOffer(before, res, io);
    const fill = res.report?.pages.at(-1)?.fill;
    ok(`${c.name}: ${o ? o.kind : 'no offer'} (Fit left ${fill?.toFixed(1)}%)`, (o?.kind ?? null) === c.want, JSON.stringify(o && { ...o, recipe: undefined }));
    if (!o || o.kind !== c.want) continue;
    // the offer, applied and measured: what it says it does
    const laid = await m.layout(o.recipe), pages = await m.measure(laid), last = pages.at(-1);
    if (o.kind === 'first') ok('  applied: page 2 runs full width', !o.recipe.layout.pages || o.recipe.layout.pages === 'first' ? !pages[1]?.cols : false, JSON.stringify(pages.map(p => !!p.cols)));
    else {
      ok(`  applied: one page at ${last.fill.toFixed(1)}%, in the band ${FILL_BAND.join('–')}`, pages.length === 1 && last.fill >= FILL_BAND[0] - 0.5 && last.fill <= FILL_BAND[1] + 0.5 && !(last.overflow > 0));
      ok(`  the fill it named (${o.to.toFixed(1)}%) is what it gives`, Math.abs(o.to - last.fill) < 1.5, `${o.to} vs ${last.fill}`);
      if (last.cols) ok(`  in columns, balanced: the shorter ends at ${(colRatio(last) * last.fill).toFixed(1)}%`, colRatio(last) * last.fill >= BALANCE);
      if (o.kind === 'two') ok(`  keeps ${o.more} more lines`, o.more >= 2 || o.fill > FILL_BAND[1]);
      if (o.step) ok(`  the step is the look's own: ${JSON.stringify(o.step)}`, Object.entries(o.step).every(([k, v]) => designOf(o.recipe, lookOf(o.recipe))[k] === v));
    }
    ok('  working out the offer left the resume Fit started from as it was', JSON.stringify(before) === snap);
  }
} finally { await m.close(); }

console.log(failed ? `\n${failed} offers check(s) FAILED` : '\nall offers checks passed');
process.exit(failed ? 1 : 0);
