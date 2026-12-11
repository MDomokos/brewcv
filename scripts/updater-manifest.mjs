#!/usr/bin/env node
// node scripts/updater-manifest.mjs <tag> <names.txt> <sig-dir> <owner/repo> > latest.json
// node scripts/updater-manifest.mjs --self-check
// latest.json for the in-app updater (tauri-plugin-updater): the release's version, its changelog section as plain text, and for each
// platform whose update file and that file's .sig are both on the release, the file's download URL and the signature. names.txt lists
// the release's files, one a line; sig-dir holds its .sig files. A platform not built yet is left out, so the file fills in as builds land.

import fs from 'node:fs';
import path from 'node:path';

const PLATFORMS = {
  'darwin-aarch64': n => n === 'BrewCV.app.tar.gz',
  'windows-x86_64': n => /^BrewCV_[\w.-]+_x64-setup\.exe$/.test(n),
};
const TAG = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

// The section of the release's version (an rc's is its version's), without the Markdown marks.
export function notesOf(changelog, version){
  const lines = changelog.split('\n'), head = `## ${version.split('-')[0]} `;
  const at = lines.findIndex(l => l.startsWith(head));
  if (at < 0) return '';
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  return lines.slice(at + 1, end < 0 ? undefined : end).join('\n').trim()
    .replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

export function manifest({ tag, names, sigOf, changelog, repo, now }){
  if (!TAG.test(tag)) throw new Error(`not a release tag: ${tag}`);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`not owner/repo: ${repo}`);
  const version = tag.slice(1), platforms = {};
  for (const [platform, is] of Object.entries(PLATFORMS)){
    const file = names.find(is);
    if (!file || !names.includes(`${file}.sig`)) continue;
    platforms[platform] = { signature: sigOf(`${file}.sig`).trim(), url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(file)}` };
  }
  return { version, notes: notesOf(changelog, version), pub_date: now.toISOString(), platforms };
}

if (process.argv[2] === '--self-check'){
  const log = '# Changelog\n\n## Unreleased\n\n## 1.12.0 - 2026-12-20\n\n- **Updates in the app,** from [GitHub](https://x.example), with `one` click.\n\n## 1.11.0 - 2026-12-01\n\n- Old.\n';
  const at = new Date('2026-12-20T10:00:00Z'), sigOf = n => ` sig of ${n}\n`;
  const all = ['BrewCV-macos-arm64.zip', 'BrewCV.app.tar.gz', 'BrewCV.app.tar.gz.sig', 'BrewCV_1.12.0_x64-setup.exe', 'BrewCV_1.12.0_x64-setup.exe.sig', 'brewcv.exe'];
  const m = manifest({ tag: 'v1.12.0', names: all, sigOf, changelog: log, repo: 'o/r', now: at });
  const want = {
    version: '1.12.0', notes: '- Updates in the app, from GitHub, with one click.', pub_date: '2026-12-20T10:00:00.000Z',
    platforms: {
      'darwin-aarch64': { signature: 'sig of BrewCV.app.tar.gz.sig', url: 'https://github.com/o/r/releases/download/v1.12.0/BrewCV.app.tar.gz' },
      'windows-x86_64': { signature: 'sig of BrewCV_1.12.0_x64-setup.exe.sig', url: 'https://github.com/o/r/releases/download/v1.12.0/BrewCV_1.12.0_x64-setup.exe' },
    },
  };
  const checks = [
    ['both platforms, plain-text notes, URLs on the tag', JSON.stringify(m) === JSON.stringify(want)],
    ['a file without its .sig is left out', Object.keys(manifest({ tag: 'v1.12.0', names: all.filter(n => n !== 'BrewCV.app.tar.gz.sig'), sigOf, changelog: log, repo: 'o/r', now: at }).platforms).join() === 'windows-x86_64'],
    ['an rc takes its version\'s notes', manifest({ tag: 'v1.12.0-rc.1', names: [], sigOf, changelog: log, repo: 'o/r', now: at }).notes === want.notes],
    ['a tag that is not vX.Y.Z is refused', (() => { try { manifest({ tag: 'v1.12.0/../x', names: [], sigOf, changelog: log, repo: 'o/r', now: at }); return false; } catch { return true; } })()],
  ];
  for (const [name, pass] of checks) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`);
  process.exit(checks.every(c => c[1]) ? 0 : 1);
} else {
  const [tag, namesFile, sigDir, repo] = process.argv.slice(2);
  if (!repo){ console.error('usage: updater-manifest.mjs <tag> <names.txt> <sig-dir> <owner/repo>'); process.exit(2); }
  const names = fs.readFileSync(namesFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  const changelog = fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const out = manifest({ tag, names, sigOf: n => fs.readFileSync(path.join(sigDir, n), 'utf8'), changelog, repo, now: new Date() });
  console.error(`latest.json: ${tag}, ${Object.keys(out.platforms).join(', ') || 'no platform yet'}`);
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}
