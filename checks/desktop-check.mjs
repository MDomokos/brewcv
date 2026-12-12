#!/usr/bin/env node
// node checks/desktop-check.mjs
// The desktop build ships a copy of the app (scripts/desktop-stage.mjs). Every module the app imports, statically or on
// demand, must be in that copy, and every example name must already be NFC, or Tauri cannot find the file.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DIRS, FILES, DATA, IPC, isPrivate, listFiles } from '../scripts/desktop-stage.mjs';

let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? `  — ${extra}` : ''}`); if (!cond) failed++; };

const graph = new Set();
(function walk(file){
  const rel = path.relative(ROOT, file);
  if (graph.has(rel)) return;
  graph.add(rel);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/^(?:import|export)[^;]*?from\s+'(\.[^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1]));
  for (const m of src.matchAll(/\bimport\('(\.[^']+)'\)/g)) walk(path.resolve(path.dirname(file), m[1]));
})(path.join(ROOT, 'src/ui/shell.js'));

const covered = f => FILES.includes(f) || DIRS.some(d => f.startsWith(`${d}/`));
const missing = [...graph].filter(f => !covered(f));
ok('the stage script copies every module shell.js imports', !missing.length, missing.join(', '));
// vendor/ is copied whole (rrweb, which src/ui/live.js imports)
const outside = [...graph].filter(f => !f.startsWith('src/') && !f.startsWith('vendor/'));
ok('the imports from outside src/ and vendor/ are the ones it lists', outside.sort().join() === FILES.filter(f => /\.mjs$/.test(f)).sort().join(), outside.join(', '));
ok('every file it names exists', FILES.every(f => fs.existsSync(path.join(ROOT, f))));

const names = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/example-resumes/index.json'), 'utf8'));
const bad = names.filter(n => n !== n.normalize('NFC'));
ok('every name in data/example-resumes/index.json is NFC', !bad.length, bad.join(', '));

// data/ is staged from an allowlist: only what the app fetches, nothing else that happens to sit in the folder
const inData = f => DATA.some(d => f === d || f.startsWith(`${d}/`));
const fetched = new Set();
for (const file of fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter(f => f.endsWith('.js')))
  for (const m of fs.readFileSync(path.join(ROOT, 'src', file), 'utf8').matchAll(/fetch\(\s*[`'"]\.\/(data\/[^`'"$]*)/g)) fetched.add(m[1].replace(/\/$/, ''));
ok('every data/ path the app fetches is on the allowlist', fetched.size >= 2 && [...fetched].every(p => inData(p) || DATA.some(d => p.startsWith(`${d}/`))), [...fetched].join(', '));
ok('nothing else under data/ is staged (not example-recipe.json, not a stray private file)', listFiles().filter(f => f.startsWith('data/')).every(inData));

// the website's deploy drops these (pages.yml); so must the app, which would embed them in its binary
ok('private files are not staged: *.local.json, a library, recipes', ['data/identity.local.json', 'x/y.local.json', 'data/resume-data.json', 'data/recipes/a.json', 'data/me.jsonresume.json'].every(isPrivate)
  && !['data/example.json', 'data/example-resumes/index.json', 'src/ui/shell.js'].some(isPrivate));

const csp = /connect-src[^;]*/.exec(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))?.[0];
ok("the web build's connect-src is still 'self' only (the desktop copy alone adds the IPC schemes)", csp === "connect-src 'self'" && IPC.startsWith(csp));
// The export is one HTML page with its CSS and fonts inlined (inline <style>, data: fonts). The print window writes it into itself, so
// its own CSP must allow those, or the PDF comes out as unstyled serif text; scripts stay limited to this app's files.
const printCsp = fs.readFileSync(path.join(ROOT, 'desktop/print.html'), 'utf8').match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';
ok('the print window lets the export keep its inline styles, data: fonts and images', /style-src[^;]*'unsafe-inline'/.test(printCsp) && /font-src[^;]*data:/.test(printCsp) && /img-src[^;]*data:/.test(printCsp), printCsp);
ok('…and still allows script only from the app\'s own files', /script-src 'self'(;|$)/.test(printCsp));
// PDF.js is loaded by URL from src/parse/pdf.js, so the import walk above does not see it: the staged copy must hold it, or the desktop build 404s when a PDF is opened
const staged = listFiles();
ok('the staged copy holds PDF.js and its worker (src/parse/pdf.js loads them by URL)', ['vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/pdfjs/LICENSE'].every(f => staged.includes(f)), staged.filter(f => f.startsWith('vendor')).join(', '));

// The updater: only from BrewCV's own GitHub releases, only signed with its key, and asked by the app's Rust side, never the page.
const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')), upd = conf.plugins?.updater ?? {};
ok('the updater has BrewCV\'s public key (a minisign key, base64)', /^[A-Za-z0-9+/]{40,}={0,2}$/.test(upd.pubkey ?? '') && Buffer.from(upd.pubkey, 'base64').toString().includes('minisign public key'), 'plugins.updater.pubkey is not set');
ok('the updater asks only the latest GitHub release', JSON.stringify(upd.endpoints) === '["https://github.com/MDomokos/brewcv/releases/latest/download/latest.json"]', JSON.stringify(upd.endpoints));
ok('the page cannot reach GitHub: no connect-src beyond the IPC schemes, in the web build or the desktop copy', !/github/i.test(csp + IPC) && !conf.app?.security?.csp);
const caps = fs.readdirSync(path.join(ROOT, 'src-tauri/capabilities')).map(f => fs.readFileSync(path.join(ROOT, 'src-tauri/capabilities', f), 'utf8')).join();
const lib = fs.readFileSync(path.join(ROOT, 'src-tauri/src/lib.rs'), 'utf8');
ok('the update permissions are granted in code, behind the updater feature, and only updater:default and process:allow-restart',
  !/updater:|process:/.test(caps) && /#\[cfg\(feature = "updater"\)\]\s*\{\s*use [^;]+;\s*app\.add_capability\(CapabilityBuilder[^;]*permission\("updater:default"\)\.permission\("process:allow-restart"\)\)/.test(lib) && (lib.match(/permission\("/g) ?? []).length === 2);

// Signing: the secrets reach only steps that run on a v* tag; a run by hand builds unsigned; the ad-hoc seal never replaces the certificate's signature.
const TAGGED = /if: (\$\{\{ )?startsWith\(github\.ref, 'refs\/tags\/v'\)/;
for (const name of ['macos', 'windows']){
  const wf = fs.readFileSync(path.join(ROOT, `.github/workflows/${name}.yml`), 'utf8'), steps = wf.split(/\n      - /).slice(1);
  ok(`${name}.yml runs by hand or on a v* tag only, with read-only contents`, /workflow_dispatch:/.test(wf) && /tags: \['v\*'\]/.test(wf) && !/pull_request|schedule|branches:/.test(wf) && /^permissions:\n\s+contents: read\s*$/m.test(wf));
  ok(`${name}.yml: every step that reads a secret runs only on a v* tag`, steps.filter(st => /secrets\./.test(st)).every(st => TAGGED.test(st)) && steps.some(st => /TAURI_SIGNING_PRIVATE_KEY:/.test(st)));
  ok(`${name}.yml: the signed build makes the update files, the one by hand does not`, steps.some(st => TAGGED.test(st) && /build .*--config src-tauri\/tauri\.release\.conf\.json/.test(st)) && steps.some(st => /if: \$\{\{ !startsWith/.test(st) && /cli@[\d.]+ build/.test(st) && !/--config/.test(st)));
}
const mac = fs.readFileSync(path.join(ROOT, '.github/workflows/macos.yml'), 'utf8').split(/\n      - /);
ok('macos.yml seals ad hoc only on a run by hand, and checks the signed app\'s requirement', mac.filter(st => /--sign -/.test(st)).every(st => /if: \$\{\{ !startsWith/.test(st)) && mac.some(st => /codesign -dr -/.test(st) && /cdhash/.test(st)));
ok('the update files are made only through tauri.release.conf.json', conf.bundle.createUpdaterArtifacts !== true && JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.release.conf.json'), 'utf8')).bundle?.createUpdaterArtifacts === true);
process.exit(failed ? 1 : 0);
