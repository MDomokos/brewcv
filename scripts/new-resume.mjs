#!/usr/bin/env node
// node scripts/new-resume.mjs <resume-data.json> <picks.json> <out-dir> [--force]
// Writes a saved resume from a list of picks: which version of which claim to print. It chooses among the
// versions that exist and never takes text, so an agent can tailor a resume without writing a bullet.
//
// picks.json: { company, role, lang, format, pageLimit, look?, design?, exportMedium?, jobType?, summary?: versionId,
//   bullets: [versionId, ...], jobOrder?: [jobId, ...], skills?: [{ group, words: [wordId, ...] }] }  (print order of the jobs that have picked bullets: some or all; the rest follow
//   in the record's order). look: a look's id (b2 when left out); design: { preset, fonts, size, density, colour, words }, the settings
//   that look offers; exportMedium: screen, print or pen. `theme` (a stylesheet name) and `jobType` (a label the app no longer shows, kept
//   in the file as given) still work in an old picks.json.
// The order of bullets is the print order within each job; an order equal to the record's is not stored. skills: the resume's own skill
//   groups, in print order: `group` a record group's id (its heading is the record's) or a shelf's (its name is the heading), `words` the
//   bank's word ids in print order (claims.mjs lists them). Left out, the record's groups print as they are.
// layout: columns, on a look that offers them (claims.mjs lists them): { side: right|left, width?, between?, head?, pages? }; left out, one
//   column. columns: { main?: [sectionId, ...], side?: [sectionId, ...] }, the sections held in a column (as dragged in the app); the rest
//   go where fit.mjs's Arrange puts them. A section of jobs never goes in the side.
// Writes nothing, and says why, if anything in it is wrong. Never overwrites a file without --force.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newResume, setBulletOn, setJobOn, moveEntry, moveBullet, jobRefs, chooseVariant, refusal } from '../src/model/resume.js';
import { entriesOf, entryKey } from '../src/model/entries.js';
import { LANGS, resumeFileName, migrateRecipe, saveResume } from '../src/model/schema.js';
import { today } from '../src/model/resumes.js';
import { readLibrary, readJson, writeResume } from './lib/library.mjs';
import { indexOf, langOf, versionsOf, factIdsOfSection, optionsOf, stylesheetsOf, bankOf } from './lib/claims.mjs';
import { THEMES } from '../src/themes.js';
import { MEDIA, designProblems, setDesign } from '../src/model/design.js';
import { layoutProblems, setLayout, pinCol, canSide } from '../src/model/columns.js';

const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const argv = process.argv.slice(2);
const FORCE = argv.includes('--force');
const [DATA, PICKS, OUT] = argv.filter(a => !a.startsWith('--'));
if (!DATA || !PICKS || !OUT){
  console.error('usage: node scripts/new-resume.mjs <resume-data.json> <picks.json> <out-dir> [--force]');
  process.exit(2);
}

const stop = e => { console.error(e.message); process.exit(1); };
let model, picks;
try {
  const lib = readLibrary(DATA);
  model = lib.model;
  for (const w of lib.warnings ?? []) console.error(`warning: ${DATA}: ${w}`);
  picks = readJson(PICKS);
} catch (e){ stop(e); }
const ix = indexOf(model);
const errors = [];
const bad = m => errors.push(m);

const ALLOWED = ['company', 'role', 'lang', 'format', 'pageLimit', 'theme', 'look', 'design', 'exportMedium', 'jobType', 'summary', 'bullets', 'jobOrder', 'skills', 'layout', 'columns'];
if (!picks || typeof picks !== 'object' || Array.isArray(picks)){ console.error(`${PICKS}: not an object`); process.exit(1); }
for (const k of Object.keys(picks))
  if (!ALLOWED.includes(k)) bad(`${k}: not allowed in picks.json. The only text it takes is company and role; wording comes from the record's versions, by id.`);

const str = (k, req) => {
  const v = picks[k];
  if (v === undefined){ if (req) bad(`${k}: missing`); return null; }
  if (typeof v !== 'string' || !v.trim()){ bad(`${k}: must be a non-empty string`); return null; }
  return v.trim().normalize('NFC');   // a decomposed accent would otherwise drop out of the file name
};
// company, role and jobType are names, not wording: no markup, no line breaks, short
const plain = k => {
  const v = str(k, k !== 'jobType');
  if (v !== null && (v.length > 80 || /[<>$\u0000-\u001f]/.test(v))) bad(`${k}: must be a plain name of at most 80 characters, with no <, > or $ and no line breaks`);
  return v;
};
const company = plain('company'), role = plain('role');
const lang = str('lang', true), format = str('format', true), theme = str('theme', false) ?? 'b2-marker', lookId = str('look', false);
const jobType = picks.jobType === undefined ? '' : plain('jobType');
if (!Number.isInteger(picks.pageLimit) || picks.pageLimit < 0) bad('pageLimit: must be a whole number, 0 for as many pages as needed');
if (lang && !LANGS.includes(lang)) bad(`lang: ${lang} is not one of ${LANGS.join(', ')}`);
const { formats, looks, exportMedia } = optionsOf();
if (format && !formats.includes(format)) bad(`format: ${format} is not one of ${formats.join(', ')}`);
const stylesheets = stylesheetsOf(model);
if (picks.theme !== undefined && !stylesheets.includes(theme)) bad(`theme: ${theme} is not a stylesheet; name the look with "look" (${looks.map(l => l.id).join(', ')})`);
if (picks.theme !== undefined && lookId) bad('theme and look both name the look; use look');
// a look, and the settings it offers; the earlier looks only render, so they cannot be given
const look = lookId ? THEMES.find(x => x.id === lookId && !x.earlier) : THEMES[0];
if (lookId && !look) bad(`look: ${lookId} is not one of ${looks.map(l => l.id).join(', ')}`);
if (picks.design !== undefined && look) for (const why of designProblems(picks.design, look, format)) bad(why);
if (picks.layout !== undefined && look){
  for (const why of layoutProblems(picks.layout, look)) bad(why);
  if (picks.layout && typeof picks.layout === 'object' && 'spill' in picks.layout) bad('layout.spill: is Arrange\'s own; hold a section in a column with "columns"');
}
// columns: sections held in a column, only with a layout; a section once, never a section of jobs in the side
const SECTIONS = new Set((model.sections ?? []).map(s => s.id));
if (picks.columns !== undefined){
  const C = picks.columns, seen = new Set();
  if (!picks.layout) bad('columns: needs a "layout"');
  else if (!C || typeof C !== 'object' || Array.isArray(C) || Object.keys(C).some(k => !['main', 'side'].includes(k))) bad('columns: must be { main?: [sectionId, ...], side?: [sectionId, ...] }');
  else for (const [col, ids] of Object.entries(C)){
    if (!Array.isArray(ids)){ bad(`columns.${col}: must be a list of section ids`); continue; }
    for (const id of ids){
      if (typeof id !== 'string' || !SECTIONS.has(id) || ['header', 'summary'].includes(id)) bad(`columns.${col}: ${JSON.stringify(id)} is not a section of the record (${[...SECTIONS].filter(x => !['header', 'summary'].includes(x)).join(', ')})`);
      else if (seen.has(id)) bad(`columns: ${id} is listed twice`);
      else if (col === 'side' && !canSide(id)) bad(`columns.side: ${id} holds jobs, which never go in the side`);
      seen.add(id);
    }
  }
}
if (picks.exportMedium !== undefined && !exportMedia.includes(picks.exportMedium)) bad(`exportMedium: ${JSON.stringify(picks.exportMedium)} is not one of ${exportMedia.join(', ')}`);
if (!Array.isArray(picks.bullets) || picks.bullets.some(b => typeof b !== 'string')) bad('bullets: must be a list of version ids');
else if (!picks.bullets.length) bad('bullets: empty. A resume with no bullets is not a tailored resume');

// version id → the claim, checked the same way for the summary and every bullet
const bullets = new Map();     // fact id → version id, in the order given
const jobOf = new Map(entriesOf(model).flatMap(j => (j.highlights ?? []).map(h => [h, j])));
function check(what, id){
  const v = ix.version.get(id), f = ix.factOf.get(id);
  if (!v || !f){ bad(`${what}: ${id} is not a version in the record`); return null; }
  if (lang && langOf(v) !== lang) bad(`${what}: ${id} is in ${langOf(v)}, and this resume is ${lang}`);
  const why = refusal(f, v);
  if (why) bad(`${what}: ${id} can't be picked (${why})`);
  if (!v.source && model.requireSource !== false) bad(`${what}: ${id} has no source, so it can't be exported. Wording added to the record by hand looks like this`);
  if ((v.text ?? '').includes('⬜')) bad(`${what}: ${id} carries a ⬜ placeholder`);
  return { v, f };
}

const summaryFact = model.basics?.summary ?? 'summary';
if (picks.summary !== undefined){
  if (typeof picks.summary !== 'string') bad('summary: must be a version id');
  else {
    const got = check('summary', picks.summary);
    if (got && got.f.id !== summaryFact) bad(`summary: ${picks.summary} is a version of ${got.f.id}, not of the summary (${summaryFact})`);
  }
}
for (const id of Array.isArray(picks.bullets) ? picks.bullets.filter(b => typeof b === 'string') : []){
  const got = check('bullets', id);
  if (!got) continue;
  if (!jobOf.has(got.f.id)){ bad(`bullets: ${id} is a version of ${got.f.id}, which is not a bullet of any job`); continue; }
  if (jobOf.get(got.f.id).archived){ bad(`bullets: ${id} can't be picked (archived job: ${jobOf.get(got.f.id).id})`); continue; }
  if (bullets.has(got.f.id)){ bad(`bullets: ${bullets.get(got.f.id)} and ${id} are two versions of ${got.f.id}; pick one`); continue; }
  bullets.set(got.f.id, id);
}

for (const [fact, id] of bullets)
  for (const c of ix.version.get(id).covers ?? [])
    if (bullets.has(c)) bad(`bullets: ${id} already says ${c}, which is also picked; pick one of them`);

// jobOrder: ids as claims.mjs prints them for --job, each a job with a picked bullet, none twice
const jobOrder = picks.jobOrder ?? [];
if (!Array.isArray(jobOrder) || jobOrder.some(j => typeof j !== 'string')) bad('jobOrder: must be a list of job ids');
else for (const [i, id] of jobOrder.entries()){
  const job = entriesOf(model).find(j => j.id === id);
  if (!job || entryKey(model, id) !== 'work') bad(`jobOrder: ${id} is not a job in the record`);
  else if (job.archived) bad(`jobOrder: ${id} can't be placed (archived job)`);
  else if (!(job.highlights ?? []).some(h => bullets.has(h))) bad(`jobOrder: ${id} has no picked bullet, so it is not on the page and has no place`);
  else if (jobOrder.indexOf(id) !== i) bad(`jobOrder: ${id} is listed twice`);
}

// skills: groups of the bank's words, each group a record group or a shelf, no group or word twice, every word printable in this language
const skills = [];
if (picks.skills !== undefined){
  const bank = bankOf(model, lang ?? 'en'), groups = new Map(bank.groups.map(g => [g.id, g])), words = new Map(bank.words.map(w => [w.id, w])), seenG = new Set(), seenW = new Set();
  if (!Array.isArray(picks.skills) || !picks.skills.length) bad('skills: must be a list of groups, each { group, words }; leave it out to print the record\'s groups as they are');
  else for (const [i, g] of picks.skills.entries()){
    const at = `skills[${i}]`;
    if (!g || typeof g !== 'object' || Array.isArray(g)){ bad(`${at}: must be { group, words }`); continue; }
    for (const k of Object.keys(g)) if (!['group', 'words'].includes(k)) bad(`${at}.${k}: not allowed. A group takes no text: its heading is the record group's or the shelf's`);
    if (!groups.has(g.group)) bad(`${at}.group: ${JSON.stringify(g.group)} is not a record skill group or a shelf (${bank.groups.map(x => x.id).join(', ') || 'none'})`);
    else if (seenG.has(g.group)) bad(`${at}.group: ${g.group} is listed twice`);
    seenG.add(g.group);
    if (!Array.isArray(g.words) || !g.words.length){ bad(`${at}.words: must be a list of word ids, not empty`); continue; }
    for (const id of g.words){
      const w = typeof id === 'string' && words.get(id);
      if (!w){ bad(`${at}.words: ${JSON.stringify(id)} is not a word of the bank`); continue; }
      if (seenW.has(id)){ bad(`${at}.words: ${id} is in two groups or listed twice; a word prints once`); continue; }
      seenW.add(id);
      if (!w.printable) bad(`${at}.words: ${id} ("${w.name}") has no ${lang} wording and is not the same in every language`);
    }
    if (groups.has(g.group)) skills.push({ group: groups.get(g.group), words: g.words });
  }
}

if (errors.length){
  console.error(`refusing, ${errors.length} problem${errors.length === 1 ? '' : 's'}; nothing was written:`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

const recipe = newResume(model, { format, lang, pageLimit: picks.pageLimit, theme });
// the look is its overlays; each setting is written as the Design view writes it (the look's own default is no key)
if (lookId) recipe.overlays = look.layers.slice(1);
for (const [k, v] of Object.entries(picks.design ?? {})) setDesign(recipe, look, k, v);
if (picks.exportMedium && picks.exportMedium !== MEDIA[0]) recipe.exportMedium = picks.exportMedium;
if (picks.layout){ setLayout(recipe, 'side', picks.layout.side); for (const [k, v] of Object.entries(picks.layout)) if (k !== 'side') setLayout(recipe, k, v); }
for (const [col, ids] of Object.entries(picks.columns ?? {})) for (const id of ids) if (!pinCol(recipe, id, col)){ console.error(`refusing; nothing was written:\n  ✗ columns.${col}: ${id} is not on this resume`); process.exit(1); }
// exactly the listed bullets
for (const f of model.facts) if (jobOf.has(f.id)) setBulletOn(model, recipe, f.id, bullets.has(f.id));
// a job with no picked bullet would print as a bare heading
for (const j of entriesOf(model)) if (!(j.highlights ?? []).some(h => bullets.has(h))) setJobOn(model, recipe, j.id, false);
// the listed jobs first, in the order given, then the others as they were; moveEntry drops an order that is the record's
const sec = (model.sections ?? []).find(x => x.kind === 'entries')?.id ?? 'experience';
if (jobOrder.length) for (const id of [...jobOrder, ...jobRefs(model, recipe, sec).map(r => (typeof r === 'string' ? r : r.id)).filter(id => !jobOrder.includes(id) && entryKey(model, id) === 'work')]) moveEntry(model, recipe, id);
// each bullet to the end of its job, in the order listed: the job ends up in the listed order (moveBullet stores nothing for the record's own)
for (const fact of bullets.keys()) moveBullet(model, recipe, fact);
for (const [fact, version] of bullets) recipe.picks[fact] = version;
if (skills.length) recipe.skillArrangement = { groups: skills.map((g, i) => (g.group.kind === 'shelf' ? { id: `~sg-${i + 1}`, items: [...g.words], shelf: g.group.id } : { id: g.group.id, items: [...g.words] })) };
if (picks.summary !== undefined) recipe.picks[summaryFact] = picks.summary;
Object.assign(recipe, { company, role, jobType });
recipe.application = `${company} - ${role}`;
recipe.title = `${company} — ${role}`;
recipe.savedAt = recipe.date = today();

// Whatever isn't picked prints by the renderer's own rule. Where that rule would land on a draft or an
// archive copy, pick the record's own safe version of that fact instead, or refuse if it has none.
const auto = [];
{
  const jobsOn = entriesOf(model).filter(j => (j.highlights ?? []).some(h => bullets.has(h)));
  const printed = new Set([summaryFact, ...jobsOn.flatMap(j => [j.display?.position, j.display?.meta])]);
  const secs = new Map((model.sections ?? []).map(sec => [sec.id, sec]));
  for (const sec of recipe.sections ?? []){
    const def = secs.get(sec.id);
    if (def && def.kind !== 'entries' && sec.weight !== 0) for (const id of factIdsOfSection(def, ix)) printed.add(id);
  }
  const lost = [];
  for (const id of printed){
    const f = ix.fact.get(id);
    if (!f || recipe.picks[id]) continue;
    const v = chooseVariant(model, id, recipe).v;
    if (!v || !refusal(f, v)) continue;
    const safe = versionsOf(model, ix, f, lang).filter(x => !x.refused)
      .sort((a, b) => (b.default - a.default) || (b.id.endsWith('-base') - a.id.endsWith('-base')))[0];
    if (safe){ recipe.picks[id] = safe.id; auto.push(`${id} → ${safe.id} (it would have printed ${v.id}, a ${refusal(f, v)})`); }
    else lost.push(`${id}: it would print ${v.id} (${refusal(f, v)}) and the record has no other ${lang} version`);
  }
  if (lost.length){
    console.error(`refusing, ${lost.length} problem${lost.length === 1 ? '' : 's'}; nothing was written:`);
    for (const e of lost) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
}

const name = resumeFileName(migrateRecipe(recipe)).normalize('NFC');
const file = path.join(OUT, name);
if (fs.existsSync(file) && !FORCE){
  console.error(`refusing: ${file} exists. Pass --force to replace it.`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const problems = writeResume(file, model, recipe);

const empty = entriesOf(model).filter(j => !(j.highlights ?? []).some(h => bullets.has(h)));
console.log(`wrote ${file}`);
console.log(`  ${bullets.size} bullet${bullets.size === 1 ? '' : 's'}${picks.summary !== undefined ? ' and a summary' : ''}${skills.length ? `, ${skills.reduce((n, g) => n + g.words.length, 0)} skill words in ${skills.length} group${skills.length === 1 ? '' : 's'}` : ''} picked, ${lang}, ${format}@${lookId ?? theme}${recipe.design ? ` ${JSON.stringify(recipe.design)}` : ''}${recipe.layout ? `, two columns ${JSON.stringify(recipe.layout)}` : ''}${recipe.exportMedium ? `, for ${recipe.exportMedium}` : ''}, ${picks.pageLimit === 0 ? 'any number of pages' : `${picks.pageLimit} page${picks.pageLimit === 1 ? '' : 's'}`}`);
if (empty.length) console.log(`  jobs left off, no bullet picked: ${empty.map(j => j.id).join(', ')}`);
for (const a of auto) console.log(`  chose, because the default would print a refused version: ${a}`);
for (const p of problems) console.log(`  ⚠  will not export: ${p}`);
