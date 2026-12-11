#!/usr/bin/env node
// node checks/columns-export-check.mjs
// A resume in columns through the rest of BrewCV, laid out as the app lays it out: the HTML and the PDF for a screen, for printing and for
// a pen; the PDF's text in reading order (its content stream, which copy and paste and a screen reader follow): the summary, the jobs,
// then the side, with the side on the left too; a page mark on each page; no separator dot that starts a line; a QR code beside the
// languages in the side at every size, inside the column; and JSON Resume the same with columns as without.
// Needs playwright and a Chromium (CHROME_PATH). Writes only under out/, and removes it.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process';
const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url))), OUT = path.join(REPO, 'out', 'columns-export-check');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let chromium;
try { ({ chromium } = await import('playwright')); } catch { console.log('NOT RUN  this check needs playwright and a Chromium on this machine.'); process.exit(1); }
const exe = process.env.CHROME_PATH ?? ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
const { readLibrary, readRecipe } = await import('../scripts/lib/library.mjs');
const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
let failed = 0; const ok = (n, c, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && x ? '  — ' + x : ''}`); if (!c) failed++; };
// a copy of the example whose first language line links the website, so a QR code has a list to sit beside
const data = JSON.parse(fs.readFileSync(REPO + '/data/example.json', 'utf8'));
(function walk(x){ if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object'){ if (x.id === 'lang-portuguese-v1') x.links = [{ start: 0, end: 6, href: 'https://danaokonkwo.example' }]; Object.values(x).forEach(walk); } })(data);
const DATA = path.join(OUT, 'data.json'); fs.writeFileSync(DATA, JSON.stringify(data));
const model = readLibrary(DATA).model;
const base = readRecipe(`${REPO}/data/example-resumes/Medtech Lisboa - Mechanical Engineer.json`, model).recipe;
const node = (args, o = {}) => execFileSync(process.execPath, args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...o });
pdfjs.GlobalWorkerOptions.workerSrc = REPO + '/vendor/pdfjs/pdf.worker.min.mjs';
const text = async file => { const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0, disableFontFace: true, isEvalSupported: false }).promise;
  const pages = []; for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.map(i => i.str).join(' ').replace(/\s+/g, ' ')); return pages; };
const CASES = [
  { name: 'one page, side right, hairline', r: { ...structuredClone(base), pageLimit: 0, layout: { side: 'right' } } },
  { name: 'side left, panel, header across, every page, page numbers', r: { ...structuredClone(base), pageLimit: 0, pageMark: 'Curriculum Vitae', design: { pageNumbers: 'full' }, layout: { side: 'left', between: 'panel', head: 'across', pages: 'every' } } },
];
const { openMeasurer } = await import('./lib/browser-measure.mjs');
const M = await openMeasurer({ repo: REPO, data: DATA, port: 8099 });
for (const c of CASES){ delete c.r.pages; c.r = await M.layout(c.r); }
await M.close();
for (const c of CASES){
  const R = path.join(OUT, 'r.json'); fs.writeFileSync(R, JSON.stringify(c.r));
  for (const medium of ['screen', 'print', 'pen']){
    const html = path.join(OUT, `${medium}.html`), pdf = path.join(OUT, `${medium}.pdf`);
    node(['scripts/render.mjs', DATA, R, html, '--medium', medium]);
    const H = fs.readFileSync(html, 'utf8');
    ok(`${c.name}, ${medium}: the HTML has the columns`, /page--cols/.test(H) && /class="colwrap"/.test(H) && H.indexOf('data-col="main"') < H.indexOf('data-col="side"'));
    const msg = node(['scripts/export-pdf.mjs', html, pdf]);
    const pages = await text(pdf), all = pages.join(' ');
    const at = s => all.indexOf(s);
    const sum = at('Mechanical engineer working'), job = at('HYDRA MEDICAL'), side = at('S K I L L S');
    ok(`  ${pages.length} PDF page(s); the text reads the summary, the jobs, then the side (${msg.trim().split('\n').at(-1)})`, sum >= 0 && sum < job && job < side, `${sum} ${job} ${side}`);
    if (c.r.pageMark) ok('  a page mark on each page (its number is a CSS counter, not in the text)', (H.match(/class="page-mark/g) ?? []).length === (H.match(/class="page /g) ?? []).length);
    ok('  no separator dot starts a line of the text', !/\n\s*·/.test(pages.join('\n')));
  }
}
// a QR code beside the languages in the side column, at every size: drawn there, inside the column, clear of the text
{ 
  const b = await chromium.launch(exe ? { executablePath: exe } : {}), pg = await b.newPage();
  for (const size of ['small', 'medium', 'large']) for (const width of ['narrow', 'wide']){
    const r = { ...structuredClone(base), pageLimit: 0, layout: { side: 'right', width }, qr: { href: 'https://danaokonkwo.example', ...(size === 'medium' ? {} : { size }) } }; delete r.pages;
    const R = path.join(OUT, 'q.json'), html = path.join(OUT, 'qr.html'); fs.mkdirSync(path.dirname(html), { recursive: true }); fs.writeFileSync(R, JSON.stringify(r));
    node(['scripts/render.mjs', DATA, R, html]);
    await pg.goto('file://' + html); await pg.evaluate(() => document.fonts.ready);
    const g = await pg.evaluate(() => { const q = document.querySelector('.qr-wrap svg'), side = q?.closest('.col-side'); if (!q || !side) return { found: !!q };
      const a = q.getBoundingClientRect(), c = side.getBoundingClientRect();
      const over = [...side.querySelectorAll('dd, dt')].map(e => e.getBoundingClientRect()).some(d => d.right > a.left + 1 && d.left < a.right - 1 && d.bottom > a.top + 1 && d.top < a.bottom - 1);
      return { found: true, inSide: true, inside: a.left >= c.left - 0.5 && a.right <= c.right + 0.5, over, w: Math.round(a.width), cw: Math.round(c.width) }; });
    ok(`QR ${size} in the ${width} side: in the side column, inside it, clear of the languages (${g.w}px in ${g.cw}px)`, g.inSide && g.inside && !g.over, JSON.stringify(g));
    fs.rmSync(html);
  }
  await b.close(); }
// JSON Resume: the same with or without columns
const jr = r => { const R = path.join(OUT, 'j.json'); fs.writeFileSync(R, JSON.stringify(r)); return node(['scripts/to-jsonresume.mjs', DATA, R, '-o', '/dev/stdout']); };
ok('JSON Resume is the same with columns as without', jr({ ...base, layout: { side: 'right', between: 'panel' }, sections: base.sections.map(s => (typeof s === 'string' ? { id: s, col: 'main' } : { ...s, col: s.id === 'experience' ? undefined : 'main' })) }) === jr(base));
fs.rmSync(OUT, { recursive: true, force: true });
console.log(failed ? `\n${failed} columns export check(s) FAILED` : '\nall columns export checks passed');
process.exit(failed ? 1 : 0);
