#!/usr/bin/env node
// node scripts/intro-media/capture-examples.mjs OUT
// The example resumes of docs/intro/example-*.webp (the README's row and the start screen's examples): some of the example career's saved
// resumes, in several looks and languages, a page each as OUT/example-<key>.png. Needs Playwright and a Chromium (CHROME_PATH).
// Then: for f in OUT/example-*.png; do cwebp -q 82 -resize 700 0 $f -o docs/intro/$(basename $f .png).webp; done

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../export-pdf.mjs';
import { readRecipe } from '../lib/library.mjs';
import { openMeasurer } from '../../checks/lib/browser-measure.mjs';

const REPO = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = path.resolve(process.argv[2] || 'out/examples');
// file key, the saved resume, the look it is shown in (the look's layers over b2-marker, see src/themes.js) and that look's settings. A resume of
// several pages gives one picture a page (2a, 2b: the app's own page breaks, printed by the browser and drawn by the app's PDF reader in vendor/pdfjs); 3a to 3c are one resume saved in three languages. src/ui/start.js names the same files.
// in place of a photo: a person in outline, in the resume's own ink on a tint of its colour (the example career has no photo, only its place)
const PERSON = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="24" cy="18" r="8"/><path d="M7 48c1-11 8-17 17-17s16 6 17 17"/></svg>';
const PERSON_CSS = '<style>.portrait--missing{background:color-mix(in srgb,var(--accent) 24%,#fff);color:var(--ink);align-items:flex-end;overflow:hidden;box-shadow:none}.portrait--missing svg{width:82%;display:block}</style>';
export const EXAMPLES = [
  ['1', 'Example Instruments - Design Engineer', [], {}],
  ['2', 'Medtech Lisboa - Mechanical Engineer', ['classic', 'classic-full'], { words: 'bold' }],
  ['3a', 'Feinmess Instrumente GmbH - Konstrukteur', [], { preset: 'soft', colour: 'violet' }],
  ['3b', 'Feinmess Instrumente GmbH - Konstrukteur (EN)', [], { preset: 'soft', colour: 'violet' }],
  ['3c', 'Feinmess Instrumente GmbH - Konstrukteur (FR)', [], { preset: 'soft', colour: 'violet' }],
  ['4', 'Ingeniería Brava - Ingeniera de diseño', ['dots'], { colour: 'blue', words: 'bold' }],
];

if (process.argv[1] === fileURLToPath(import.meta.url)){
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || findBrowser() });
  const page = await browser.newPage();
  // one made-up origin for the reader and the PDFs, so its worker loads (it would not from file:)
  await page.context().route('http://examples.test/**', (route, req) => {
    const u = decodeURIComponent(new URL(req.url()).pathname), f = u.startsWith('/out/') ? path.join(OUT, u.slice(5)) : path.join(REPO, u);
    if (u === '/') return route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' });
    route.fulfill({ contentType: f.endsWith('.mjs') ? 'text/javascript' : 'application/pdf', body: fs.readFileSync(f) });
  });
  await page.goto('http://examples.test/');
  // a resume of more than one page is cut into its pages as the app cuts it, so each starts under its own top margin
  const measurer = await openMeasurer({ repo: REPO, data: path.join(REPO, 'data/example.json') });
  for (const [k, name, overlays, design] of EXAMPLES){
    const saved = JSON.parse(fs.readFileSync(path.join(REPO, 'data/example-resumes', `${name}.json`), 'utf8'));
    Object.assign(saved.meta.resumeBuilder.resume, { overlays, design });
    const recipe = path.join(OUT, `example-${k}.json`), html = path.join(OUT, `example-${k}.html`), pdf = path.join(OUT, `example-${k}.pdf`);
    fs.writeFileSync(recipe, JSON.stringify(saved));
    saved.meta.resumeBuilder.resume = await measurer.layout(readRecipe(recipe).recipe);
    fs.writeFileSync(recipe, JSON.stringify(saved));
    execFileSync('node', [path.join(REPO, 'scripts/render.mjs'), path.join(REPO, 'data/example.json'), recipe, html], { stdio: 'inherit' });
    fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/(<div class="portrait portrait--missing[^"]*">)[^<]*/g, `$1${PERSON}`).replace('</head>', `${PERSON_CSS}</head>`));
    execFileSync('node', [path.join(REPO, 'scripts/export-pdf.mjs'), html, pdf], { stdio: 'inherit' });
    const pngs = await page.evaluate(async url => {
      const lib = await import('/vendor/pdfjs/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      const doc = await lib.getDocument({ url }).promise, out = [], canvas = document.querySelector('canvas');
      for (let n = 1; n <= doc.numPages; n++){
        const pg = await doc.getPage(n), viewport = pg.getViewport({ scale: 2 });
        canvas.width = viewport.width; canvas.height = viewport.height;
        await pg.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        out.push(canvas.toDataURL('image/png').split(',')[1]);
      }
      return out;
    }, `/out/example-${k}.pdf`);
    pngs.forEach((b64, i) => fs.writeFileSync(path.join(OUT, `example-${k}${pngs.length > 1 ? 'ab'[i] : ''}.png`), Buffer.from(b64, 'base64')));
  }
  await measurer.close();
  await browser.close();
}
