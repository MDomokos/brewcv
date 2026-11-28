#!/usr/bin/env node
// node checks/suggest-check.mjs
// Live review suggestions (src/model/suggest.js): a suggester's edits on a copy of a shared resume (a version picked, a line reworded,
// one switched off, one on, one moved, comments) go through their message, the host's validation and the change list, each change with
// the words that changed; taking each is one undo step and gives what the suggester printed; new words become a version that is not the
// default, with a source; a hostile or oversized message loses only its bad parts; what is shared leaves out the rest of the career.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, loadResume } from '../src/model/schema.js';
import { versionsIn } from '../src/model/record.js';
import { pickVersion, setBulletOn, setOverride, moveBullet, printedFacts } from '../src/model/resume.js';
import * as RS from '../src/model/resumes.js';
import { createStore } from '../src/store/store.js';
import { scoped, linesOf, suggestionOf, readSuggestion, changesOf, markSince, applyChange, trimDiff } from '../src/model/suggest.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')), clone = x => structuredClone(x);
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? '  — ' + extra : ''}`); if (!cond) failed++; };

const model = load(read('data/example.json')).model, names = read('data/example-resumes/index.json');
function state(){
  const resumes = [], frozen = {};
  for (const n of names){ const got = loadResume(read(`data/example-resumes/${n}`), model); resumes.push({ ...got.recipe, id: n }); frozen[n] = got.frozen; }
  const st = { record: clone(model), resumes, frozen, cur: null, openId: null };
  RS.openSaved(st, resumes[0].id);
  return st;
}
const st = state(), rec = st.record, base = clone(st.cur), lang = base.lang ?? 'en';
const texts = (L, r = rec) => JSON.stringify({ s: L.summary && (L.summary.text ?? r.variants.find(v => v.id === L.summary.vid)?.text), j: Object.fromEntries(Object.entries(L.jobs).map(([j, ls]) => [j, ls.map(l => l.text ?? r.variants.find(v => v.id === l.vid)?.text)])) });

// the lines to edit: a job with three printed lines or more, one of them with another version, and a line of it that is off
const p = printedFacts(rec, base);
const job = p.work.find(w => w.highlights.length >= 3 && w.highlights.some(h => versionsIn(rec, h.fact, lang).length > 1));
const facts = job.highlights.map(h => h.fact);
const swapFact = facts.find(f => versionsIn(rec, f, lang).length > 1);
const [wordFact, offFact] = facts.filter(f => f !== swapFact);
const onFact = (rec.work.find(w => w.id === job.job).highlights ?? []).find(f => !facts.includes(f) && versionsIn(rec, f, lang).length);
const otherVid = versionsIn(rec, swapFact, lang).map(v => v.id).find(v => v !== linesOf(rec, base).jobs[job.job].find(l => l.fact === swapFact).vid);
ok('the example has what the check edits', !!(job && swapFact && wordFact && offFact && onFact && otherVid), JSON.stringify({ job: job?.job, swapFact, wordFact, offFact, onFact, otherVid }));

// the suggester's copy
const scratch = clone(base), sr = clone(rec);
const oldWords = linesOf(rec, base).jobs[job.job].find(l => l.fact === wordFact);
const before = oldWords.text ?? rec.variants.find(v => v.id === oldWords.vid).text;
const reworded = before.replace(/\b(\w{4,})\b/, 'Reworked');      // one word changed
pickVersion(sr, scratch, swapFact, otherVid);
setOverride(sr, scratch, wordFact, reworded);
setBulletOn(sr, scratch, offFact, false);
setBulletOn(sr, scratch, onFact, true);
moveBullet(sr, scratch, swapFact, null);      // to the end of the job
const comments = [{ id: 'c1', on: swapFact, text: 'Shorter reads better' }, { id: 'c2', on: null, text: 'Good overall' }];
const msg = JSON.parse(JSON.stringify(suggestionOf(sr, scratch, comments)));

const got = readSuggestion(rec, base, msg);
ok('a suggester\'s own message is taken whole', got.dropped === 0, `dropped ${got.dropped}`);
const changes = changesOf(rec, base, got.theirs, got.comments);
const kinds = changes.map(c => c.kind).sort().join();
ok('every kind of change is listed once', kinds === 'note,off,on,order,swap,wording', kinds);
const byKind = k => changes.find(c => c.kind === k);
ok('a comment on a changed line rides on its change; the other is a note', byKind('swap').comment === 'Shorter reads better' && byKind('note').comment === 'Good overall' && byKind('note').fact === null);
ok('a swap names the version numbers', byKind('swap').from && byKind('swap').to && byKind('swap').from !== byKind('swap').to, `${byKind('swap').from} → ${byKind('swap').to}`);
const wd = byKind('wording').diff;
ok('a reworded line\'s difference is its changed words', wd.some(o => o.op === '-') && wd.some(o => o.op === '+' && o.text.includes('Reworked')));
const keptWords = wd.filter(o => o.op === '=').map(o => o.text).join(' ').split(/\s+/).filter(Boolean).length;
ok('and only a few unchanged words around them', keptWords <= 8 && (before.split(/\s+/).length <= 10 || wd.some(o => o.op === '…')), `${keptWords} kept of ${before.split(/\s+/).length}`);
ok('the move says where the line went', byKind('order').moves.some(m => m.fact === swapFact && byKind('order').order.at(-1) === swapFact));
ok('the line switched on goes before the line that follows it', byKind('on').fact === onFact && (byKind('on').next === null || facts.includes(byKind('on').next)));
ok('ids stay the same when the list is made again', changesOf(rec, base, got.theirs, got.comments).map(c => c.id).join() === changes.map(c => c.id).join());

// trimmed differences
const td = trimDiff([{ op: '=', text: 'one two three four five six seven eight nine ten ' }, { op: '-', text: 'old' }, { op: '+', text: 'new' }, { op: '=', text: ' a b c d e f g h i j' }]);
ok('trimDiff keeps four words each side and marks the rest', td[0].op === '…' && td[1].text === 'seven eight nine ten ' && td.at(-1).op === '…' && td.at(-2).text.trim() === 'a b c', JSON.stringify(td));

// an edit undone is no change
{ const s2 = clone(base), r2 = clone(rec);
  const was = linesOf(rec, base).jobs[job.job].find(l => l.fact === swapFact).vid;
  pickVersion(r2, s2, swapFact, otherVid); pickVersion(r2, s2, swapFact, was);
  ok('an edit undone by the suggester is no change', changesOf(rec, base, readSuggestion(rec, base, suggestionOf(r2, s2)).theirs).length === 0); }

// since: the host changed the swapped line after it was shared
{ const now = clone(base), r3 = clone(rec);
  const third = versionsIn(rec, swapFact, lang).map(v => v.id).find(v => v !== otherVid && v !== linesOf(rec, base).jobs[job.job].find(l => l.fact === swapFact).vid) ?? otherVid;
  pickVersion(r3, now, swapFact, third);
  const marked = markSince(rec, base, now, changes);
  ok('a line the host changed since is marked, the others are not', marked.find(c => c.kind === 'swap').since && !marked.find(c => c.kind === 'off').since && !marked.find(c => c.kind === 'note').since); }

// taking them: one undo step each, and the host prints what the suggester printed
{ const store = createStore(clone(st), { settle: RS.settle });
  const at = { resumeId: base.id, by: 'Ann', date: '2026-11-28' };
  const one = byKind('wording');
  const beforeOne = texts(linesOf(store.state.record, store.state.cur), store.state.record);
  store.commit(d => applyChange(d, one, at), 'Suggestion');
  const v = store.state.record.variants.find(x => x.text === reworded);
  const f = store.state.record.facts.find(x => x.id === wordFact);
  ok('new words become a version with a source naming who suggested them', v && v.source === 'Suggested by Ann in a live review, 2026-11-28' && store.state.cur.picks?.[wordFact] === v.id);
  ok('and not the record\'s default', v && f.default?.[lang] !== v.id);
  store.undo();
  ok('one change is one undo step', texts(linesOf(store.state.record, store.state.cur), store.state.record) === beforeOne);
  for (const c of changes) store.commit(d => applyChange(d, c, at), 'Suggestion');
  const host = linesOf(store.state.record, store.state.cur), theirs = got.theirs;
  ok('taking every change prints what the suggester printed', texts(host, store.state.record) === texts(theirs, store.state.record), `\n   ${texts(host, store.state.record)}\n   vs ${texts(theirs, store.state.record)}`);
  ok('a change about a resume that is not open opens it', (() => { const s4 = createStore(clone(st), { settle: RS.settle }); s4.commit(d => { RS.openSaved(d, names[1]); }); s4.commit(d => applyChange(d, byKind('off'), at)); return s4.state.openId === base.id; })()); }

// the trust boundary
{ const bad = (m, label) => { let r; try { r = readSuggestion(rec, base, m); } catch (e) { return ok(`${label}: no throw`, false, String(e)); } ok(`${label}: dropped, and the rest is as shared`, r.dropped > 0 && changesOf(rec, base, r.theirs).length === 0, `dropped ${r.dropped}, changes ${changesOf(rec, base, r.theirs).map(c => c.id)}`); return r; };
  const lines = () => JSON.parse(JSON.stringify(linesOf(rec, base)));
  const otherJobFact = rec.facts.find(x => x.work && x.work !== job.job && rec.variants.some(v => v.id === x.variants?.[0] && v.lang === lang));
  const withLine = l => { const L = lines(); L.jobs[job.job] = [...L.jobs[job.job], l]; return { lines: L }; };
  bad(withLine({ fact: offFact, vid: otherVid }), 'a version of another line');
  bad(withLine({ fact: otherJobFact.id, vid: otherJobFact.variants[0] }), 'a line of another job');
  bad(withLine({ fact: facts[0], text: 'x' }), 'a line twice');
  bad({ lines: { ...lines(), jobs: { ...lines().jobs, [job.job]: lines().jobs[job.job].map((l, i) => (i ? l : { fact: l.fact, text: 'x'.repeat(10_000_000) })) } } }, 'ten million characters');
  bad({ lines: { ...lines(), jobs: { ...lines().jobs, ['not-a-job']: [] } } }, 'a job the resume does not print');
  bad(JSON.parse(`{"lines":{"jobs":{"__proto__":[{"fact":"${facts[0]}","text":"x"}]}}}`), '__proto__ as a job');
  bad({ lines: { ...lines(), jobs: { ...lines().jobs, [job.job]: 'all of them' } } }, 'lines that are not a list');
  bad({ lines: lines(), comments: Array.from({ length: 10_000 }, (_, i) => ({ id: `c${i}`, on: null, text: 'hi' })) }, 'ten thousand comments');
  bad({ lines: lines(), comments: [{ id: 'c', on: 'nobody-knows-this-line', text: 'hi' }, { id: 'd', on: null, text: '' }, { id: 'e', on: null, text: 'x'.repeat(5000) }] }, 'comments on no line, empty, too long');
  for (const m of [null, 7, 'text', [], { lines: null }, { lines: { summary: { fact: 'x', vid: 'y' } } }]){
    let threw = false; try { readSuggestion(rec, base, m); } catch { threw = true; }
    ok(`a message ${JSON.stringify(m)} does not throw`, !threw);
  } }

// what is shared
{ const s = scoped(st, [base.id]);
  const printedJobs = new Set(printedFacts(rec, base).work.map(w => w.job));
  ok('the shared state has the one resume, open', s.resumes.length === 1 && s.openId === base.id && s.cur.id === base.id);
  ok('and no Library, history or documents', ['documents', 'rounds', 'imports', 'merged'].every(k => Array.isArray(s[k]) && !s[k].length));
  ok('jobs the resume does not list are gone, from the record\'s section order too',
    s.record.work.every(w => (base.sections ?? []).some(x => (x.work ?? []).some(r => (typeof r === 'string' ? r : r.id) === w.id))) && s.record.sections.every(x => (x.content?.work ?? []).every(w => s.record.work.some(y => y.id === (typeof w === 'string' ? w : w.id)) || !rec.work.some(y => y.id === (typeof w === 'string' ? w : w.id)))));
  ok('the printed jobs are all there', [...printedJobs].every(j => s.record.work.some(w => w.id === j))); }

console.log(failed ? `\n${failed} suggestion check(s) FAILED` : '\nall suggestion checks passed');
process.exit(failed ? 1 : 0);
