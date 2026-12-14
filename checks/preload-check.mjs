#!/usr/bin/env node
// node checks/preload-check.mjs
// index.html preloads the app's static import graph so the browser fetches it in parallel.
// The list must be exactly what src/ui/shell.js imports (statically, or on demand with import('./x.js')), or a new module loads late (or a
// removed one is fetched for nothing).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? `  — ${extra}` : ''}`); if (!cond) failed++; };

const graph = new Set();
(function walk(file){
  const rel = path.relative(ROOT, file);
  if (graph.has(rel)) return;
  graph.add(rel);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/^import[^;]*?from\s+'(\.[^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1]));
  // a module loaded on demand (the tea garden) is still preloaded, so it is there the moment it can run
  for (const m of src.matchAll(/\bimport\('(\.[^']+\.js)'\)/g)) walk(path.resolve(path.dirname(file), m[1]));
})(path.join(ROOT, 'src/ui/shell.js'));
// rrweb (vendor/rrweb/), which src/ui/live.js loads only while a viewer of a live review is in, and only in the desktop app: not
// preloaded or cached, so the website never fetches its 575 KB
graph.delete('vendor/rrweb/rrweb.js');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const listed = new Set([...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(m => m[1]));
const missing = [...graph].filter(f => !listed.has(f)), extra = [...listed].filter(f => !graph.has(f));
ok('every module shell.js imports is preloaded', !missing.length, missing.join(', '));
ok('nothing else is preloaded', !extra.length, extra.join(', '));
ok('the service worker caches each of them', [...graph].every(f => fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes(`'./${f}'`)));
// The first paint is a skeleton of its own (#bootskel: the start card, or the page and the column), styled inline in the head so it paints from the first packet.
// The one script that blocks it, the drink and theme setter, is asked for before the module list: behind seventy modules it arrived last. The app's stylesheets
// come after the skeleton, in the body, so they do not hold the first paint back (the app's module still waits for them).
const at = s => html.indexOf(s);
ok('the head’s only blocking script, drink-boot.js, comes after the skeleton’s inline style and before the module list', at('src/ui/drink-boot.js') > at('#bootskel {') && at('src/ui/drink-boot.js') < at('rel="modulepreload"'));
ok('the first-paint skeleton is the body’s first child, with the start card and the editor, and every stylesheet comes after it', /<body>\s*<div id="bootskel"/.test(html) && /class="bk-i"/.test(html) && /class="bk-a"/.test(html) && at('rel="stylesheet"') > at('id="bootskel"') && at('rel="stylesheet"') < at('<main id="col"'));
ok('the app starts after the markup (a module script, last in the body) and the start screen’s own stage is not in the markup', html.lastIndexOf('<script type="module" src="src/ui/shell.js">') > at('</main>') && !/id="ss"/.test(html));
process.exit(failed ? 1 : 0);
