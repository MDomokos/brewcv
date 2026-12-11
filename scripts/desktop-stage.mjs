#!/usr/bin/env node
// node scripts/desktop-stage.mjs
// The app has no build step, so the desktop build (Tauri's frontendDist) is a copy of exactly the files the app
// loads, in the gitignored _desktop/. Every copied name is normalised to Unicode NFC: a Mac can keep a name decomposed
// on disk, and Tauri then cannot find the file the page asks for. checks/desktop-check.mjs keeps the list below whole.
// index.html is the one file changed on the way: the desktop build's Content-Security-Policy also allows Tauri's IPC.
// sw.js is left out: service workers cannot register on tauri://.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const OUT = path.join(ROOT, '_desktop');
export const DIRS = ['src', 'fonts', 'icons', 'themes', 'formats', 'templates', 'desktop', 'vendor'];      // vendor: PDF.js, which src/parse/pdf.js loads by URL, and rrweb (src/ui/live.js)
// data/ is an allowlist, not a folder copy: whatever else lands in data/ (a backup, a private file with an unexpected name) is not
// embedded in the binary. These are the only data/ paths the app fetches; checks/desktop-check.mjs re-reads src/ to keep that true.
export const DATA = ['data/example.json', 'data/example-library.json', 'data/example-resumes'];
// the one module the app imports from outside src/ (found by walking the import graph; the check re-walks it)
export const FILES = ['index.html', 'view.html', 'manifest.webmanifest', 'scripts/lib/html.mjs', ...['1', '2a', '2b', '3a', '3b', '3c', '4'].map(k => `docs/intro/example-${k}.webp`)];      // view.html: the live review's viewer, served by the pipe; the pictures: the start screen's examples
// connect-src stays 'self' in the web build; only this staged copy adds the desktop IPC schemes
export const IPC = "connect-src 'self' ipc: http://ipc.localhost";

// What the website's deploy leaves out (.github/workflows/pages.yml) stays out of the app as well: a private file that is only
// ignored by git (data/identity.local.json, a library or recipes someone dropped in data/) must not be embedded in a binary.
export const isPrivate = rel => /\.local\.json$/.test(rel) || /(^|\/)resume-data\.json$/.test(rel) || /^data\/recipes\//.test(rel) || /\.jsonresume\.json$/.test(rel);

const nfc = rel => rel.split('/').map(s => s.normalize('NFC')).join('/');

function put(rel, data){
  const to = path.join(OUT, nfc(rel));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, data);
}

function* walk(dir){
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })){
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) yield* walk(rel); else yield rel;
  }
}

export function listFiles(){
  const data = DATA.flatMap(d => fs.statSync(path.join(ROOT, d)).isDirectory() ? [...walk(d)] : [d]);
  return [...FILES, ...DIRS.flatMap(d => [...walk(d)]), ...data].filter(f => f !== '.DS_Store' && !f.endsWith('/.DS_Store') && !isPrivate(f));
}

export function stage(){
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = listFiles();
  for (const f of files){
    let data = fs.readFileSync(path.join(ROOT, f));
    if (f === 'index.html'){
      const html = data.toString('utf8');
      if (!html.includes("connect-src 'self'")) throw new Error("index.html: no connect-src 'self' to extend");
      data = html.replace("connect-src 'self'", IPC);
    }
    put(f, data);
  }
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`staged ${stage()} files in _desktop/`);
