#!/usr/bin/env node
// node checks/dup-check.mjs
// Duplicate saved resumes: identical ones, and one resume saved once per language (dupNotes, mergePlan, mergeLang). Example data, in memory.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/model/schema.js';
import * as RS from '../src/model/resumes.js';
import * as L from '../src/model/lang.js';
import * as T from '../src/model/resume.js';
import * as P from '../src/store/persist.js';
import * as R from '../src/model/record.js';
import * as M from '../src/model/merge.js';
import { createStore } from '../src/store/store.js';

const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = f => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
let failed = 0;
const ok = (name, cond) => { let pass = false, extra = ''; try { pass = !!(typeof cond === 'function' ? cond() : cond); } catch (e){ extra = `  — ${e.message}`; } console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : extra}`); if (!pass) failed++; };

const clone0 = x => structuredClone(x);
const model = S.load(read('data/example.json')).model;
const names = read('data/example-resumes/index.json'), EN = names[0];
const state = () => {
  const resumes = [], frozen = {};
  for (const n of names){ const got = S.loadResume(read(`data/example-resumes/${n}`), model); resumes.push({ ...got.recipe, id: n }); frozen[n] = got.frozen; }
  const st = { record: structuredClone(model), resumes, frozen, cur: null, openId: null };
  RS.openSaved(st, EN);
  return createStore(st, { settle: RS.settle });
};
const printed = (store, id) => { const r = RS.savedOf(store.state, id); return L.resumeLangs(r).map(l => { const c = structuredClone(r); L.switchLang(c, l, store.state.record); return [l, T.resolve(store.state.record, c).body]; }); };
const factsIn = (store, r, l) => { const c = structuredClone(r); L.switchLang(c, l, store.state.record); return new Set(L.printedFactIds(store.state.record, c).map(p => p.fact)); };

// identical
{
  const store = state();
  store.commit(d => { RS.duplicate(d, EN, { name: 'Copy' }); }, 'copy');
  const copy = store.state.openId;
  const notes = RS.dupNotes(store.state);
  ok('an identical copy is noted as the same as the earlier one', () => notes.get(copy)?.kind === 'same' && notes.get(copy).of === EN);
  ok('…and the earlier one carries no note', () => !notes.has(EN));
  ok('a different resume is not noted', () => names.slice(1).every(n => !notes.has(n) || notes.get(n).kind !== 'same' || notes.get(n).of !== EN));
  store.commit(d => { RS.deleteSaved(d, copy); }, 'delete');
  ok('deleting it clears the note, and one undo brings it back', () => { const a = !RS.dupNotes(store.state).has(copy); store.undo(); return a && RS.dupNotes(store.state).get(copy)?.kind === 'same'; });
}

// the same resume in two languages
{
  const store = state();
  store.commit(d => { T.pickVersion(d.record, d.cur, 'hydra-inhaler', 'hydra-inhaler-v2'); }, 'pick');
  store.commit(d => { RS.duplicate(d, EN, { lang: 'hu', name: 'HU' }); }, 'Hungarian copy');
  const hu = store.state.openId;
  store.commit(d => { RS.setInStep(d, hu, false); delete d.cur.parent; delete d.cur.byLang; }, 'a copy that is not kept in step');
  const note = RS.dupNotes(store.state).get(hu);
  ok('the Hungarian resume looks like the English one', () => note?.kind === 'lang' && note.of === EN && note.lang === 'hu');
  ok('…and the English one carries no note', () => !RS.dupNotes(store.state).has(EN));
  const plan = RS.mergePlan(store.state, EN, hu);
  ok('an unchanged pair has nothing to drop or add', () => plan.drop.length === 0 && plan.add.length === 0);
  // the Hungarian one drops a line and has its own pick; the English one has a line it lacks
  const en0 = RS.savedOf(store.state, EN), hu0 = RS.savedOf(store.state, hu);
  const a = [...factsIn(store, en0, 'en')].filter(f => (store.state.record.facts.find(x => x.id === f)?.variants ?? []).length), onlyEn = [...a].find(f => /hydra-suppliers|hydra-tolerance/.test(f));
  store.commit(d => { T.setBulletOn(d.record, RS.savedOf(d, hu) === d.cur ? d.cur : (RS.openSaved(d, hu), d.cur), onlyEn, false); }, 'hide a line in Hungarian');
  const before = { en: printed(store, EN)[0][1], hu: printed(store, hu)[0][1] };
  const p2 = RS.mergePlan(store.state, EN, hu);
  ok('a line the Hungarian one hides is reported as one the merge adds', () => p2.add.includes(onlyEn) && p2.drop.length === 0);
  store.commit(d => { RS.mergeLang(d, EN, hu); }, 'merge');
  const base = RS.savedOf(store.state, EN);
  ok('the other resume is gone and the base has both languages', () => !RS.savedOf(store.state, hu) && L.resumeLangs(base).sort().join() === 'en,hu');
  ok('English prints exactly what it printed', () => JSON.stringify(printed(store, EN).find(x => x[0] === 'en')[1]) === JSON.stringify(before.en));
  ok('Hungarian prints what the Hungarian one printed, plus the reported line', () => {
    const body = JSON.stringify(printed(store, EN).find(x => x[0] === 'hu')[1]);
    const hv = L.versionIn(store.state.record, base, onlyEn, 'hu');
    return (hv ? body.includes(hv.text ?? '') : true) && body.length >= JSON.stringify(before.hu).length;
  });
  store.undo();
  ok('one undo brings back both resumes as they were', () => !!RS.savedOf(store.state, hu) && L.resumeLangs(RS.savedOf(store.state, EN)).length === 1);
}

// what is asked about, and a dismissal
{
  const store = state();
  store.commit(d => { RS.duplicate(d, EN, { name: 'Copy' }); }, 'copy');
  const copy = store.state.openId, seen = new Set(names), key = RS.pairKey(copy, EN);
  ok('an identical resume is a row note, not a question', () => RS.dupAsks(store.state, { seen }).length === 0 && RS.dupNotes(store.state).get(copy)?.kind === 'same');
  ok('ignoring the pair (different companies) removes the note', () => !RS.dupNotes(store.state, { ignored: [key] }).has(copy));
  const info = RS.sameInfo(store.state, copy, EN);
  ok('the proof: fingerprint, lines, made by Duplicate, same name', () => /^[0-9a-f]{8}$/.test(info.print) && info.lines > 0 && info.byDuplicate && info.sameCompany);
  store.commit(d => { RS.mergeSame(d, EN, copy); }, 'merge identical');
  ok('merging identical resumes leaves one, and one undo brings the other back', () => { const a = !RS.savedOf(store.state, copy) && !!RS.savedOf(store.state, EN); store.undo(); return a && !!RS.savedOf(store.state, copy); });
  ok('the other one\'s name can be kept', () => { store.commit(d => { RS.mergeSame(d, EN, copy, { keepOther: true }); }, 'merge, other name'); return RS.resumeLabel(RS.savedOf(store.state, EN)) === 'Copy'; });
  ok('the pair key does not depend on the order', () => RS.pairKey(copy, EN) === RS.pairKey(EN, copy));
  ok('resumes already seen are not asked about (the first look)', () => RS.dupAsks(store.state, { seen: new Set(store.state.resumes.map(r => r.id)) }).length === 0);
  ok('every language shows as one tag, the open one first', () => { const r = { lang: 'hu', byLang: { en: {} } }; return L.langTag(r) === 'HU/EN' && L.langTag({}) === 'EN'; });
}

// sent copies of two merged resumes keep ids of their own
{
  const store = state();
  store.commit(d => { RS.duplicate(d, EN, { name: 'Copy' }); }, 'copy');
  const copy = store.state.openId, snap = id => ({ id, at: '2026-11-01T00:00:00.000Z', recipe: {}, sends: [] });
  store.commit(d => { RS.savedOf(d, EN).snapshots = [snap('s1')]; RS.savedOf(d, copy).snapshots = [snap('s1')]; if (d.cur) delete d.cur.snapshots; }, 'sent copies');
  store.commit(d => { RS.mergeSame(d, EN, copy); }, 'merge');
  const ids = RS.savedOf(store.state, EN).snapshots.map(s => s.id);
  ok('both resumes\' sent copies are kept, under different ids', ids.length === 2 && new Set(ids).size === 2);
}

// a copy made with Duplicate in another language is noted too, and merges
{
  const store = state();
  store.commit(d => { RS.duplicate(d, EN, { lang: 'hu', name: 'HU' }); }, 'Hungarian copy');
  const hu = store.state.openId;
  ok('a Duplicate-in-another-language copy is noted as the Hungarian version', () => RS.dupNotes(store.state).get(hu)?.kind === 'lang');
  store.commit(d => { RS.mergeLang(d, EN, hu); }, 'merge');
  ok('merging it leaves one resume with both languages', () => !RS.savedOf(store.state, hu) && L.resumeLangs(RS.savedOf(store.state, EN)).sort().join() === 'en,hu');
}

// the same lines in another look
{
  const store = state();
  store.commit(d => { const r = structuredClone(RS.savedOf(d, EN)); r.id = 'Mono.json'; r.name = 'Mono'; delete r.snapshots; r.overlays = ['print-mono']; r.portrait = 'portrait-mono'; d.resumes.push(r); d.frozen['Mono.json'] = structuredClone(d.frozen[EN] ?? null); }, 'mono copy');
  const n = RS.dupNotes(store.state).get('Mono.json');
  ok('the same lines in another look are noted as such, naming what differs', n?.kind === 'look' && n.of === EN && n.diff.includes('overlays') && n.diff.includes('portrait'));
  ok('it is not offered as identical, nor as a language pair', n.kind !== 'same' && n.kind !== 'lang');
  ok('merging a look needs the look flag (never silently)', () => { try { RS.mergeSame(structuredClone(store.state), EN, 'Mono.json'); return false; } catch { return true; } });
  store.commit(d => { RS.mergeSame(d, EN, 'Mono.json', { look: true }); }, 'merge look');
  ok('merging keeps the base and its look, and the other waits in Merged away', () => !RS.savedOf(store.state, 'Mono.json') && !RS.savedOf(store.state, EN).overlays?.length && RS.awayOf(store.state).some(e => e.why === 'look'));
  store.commit(d => { RS.restoreAway(d, RS.awayOf(d)[0].id); }, 'restore');
  ok('and it restores with its look', () => RS.savedOf(store.state, 'Mono.json')?.overlays?.[0] === 'print-mono');
  store.undo(); store.undo();
  ok('a different wording is never offered as a look', () => { const st = structuredClone(store.state); const r = RS.savedOf(st, 'Mono.json') ?? st.resumes.at(-1); st.resumes.push({ ...structuredClone(RS.savedOf(st, EN)), id: 'Other.json', name: 'Other', overrides: { [L.printedFactIds(st.record, RS.savedOf(st, EN)).find(p => p.kind === 'bullet').fact]: 'A different sentence.' } }); return RS.dupNotes(st).get('Other.json')?.kind !== 'look'; });
}

// language pairs with no company, and the same resume stored with another language open
{
  const store = state();
  const hu = store.state.resumes.find(r => r.lang === 'hu');
  store.commit(d => { for (const r of d.resumes) { r.company = ''; r.role = ''; } }, 'no companies');
  const n = RS.dupNotes(store.state).get(hu.id);
  ok('two language versions with no company are offered, saying they matched by content only', n?.kind === 'lang' && n.byContent === true);
  ok('…but never asked about out of the blue', RS.dupAsks(store.state, { seen: new Set() }).every(a => !a.byContent));
  store.commit(d => { RS.savedOf(d, EN).company = 'Some Co'; }, 'one company');
  ok('with a company on one of them, it is not offered against that one', RS.dupNotes(store.state).get(hu.id)?.of !== EN);
  // the same resume stored en-open and hu-open
  const st = structuredClone(store.state), m = st.record, e = structuredClone(RS.savedOf(st, EN));
  L.switchLang(e, 'hu', m); L.switchLang(e, 'en', m);      // en open, with Hungarian in byLang
  const f = structuredClone(e); L.switchLang(f, 'hu', m);      // hu open, with English in byLang
  e.id = 'E.json'; f.id = 'F.json'; e.company = f.company = 'Same Co'; e.name = f.name = 'Same name';
  st.resumes.push(e, f); st.frozen['E.json'] = st.frozen['F.json'] = structuredClone(st.frozen[EN] ?? null);
  const k = RS.dupNotes(st).get('F.json');
  ok('the same resume saved with a different open language is noted as the same (and not as the Hungarian version of something)', k?.kind === 'same' && k.of === 'E.json');
  const bf = L.printedFactIds(m, e).find(p => p.kind === 'bullet').fact;
  e.overrides = { [bf]: T.chooseVariant(m, bf, e).v.text };      // typed by hand, to the same words: a held one-off that prints the same
  const out = structuredClone(st), res = RS.mergeSame(out, 'E.json', 'F.json');
  ok('merging keeps the one with fewer held one-offs (here the second) and reports it', res.kept === 'F.json' && res.dropped === 'E.json' && !RS.savedOf(out, 'E.json') && RS.awayOf(out).length === 1);
}

// a different layout is not "the same"; a few lines worded differently is "close"; a resume that already holds the base's language is no language version of it
{
  const store = state(), m = store.state.record;
  store.commit(d => { const r = structuredClone(RS.savedOf(d, EN)); r.id = 'Layout.json'; delete r.snapshots; r.sections = [...r.sections].reverse(); r.pages = [{ sections: [] }]; d.resumes.push(r); d.frozen['Layout.json'] = structuredClone(d.frozen[EN] ?? null); }, 'layout copy');
  const n = RS.dupNotes(store.state).get('Layout.json');
  ok('the same lines with another section order and a manual page layout are not "the same": a layout note names what differs', n?.kind === 'layout' && n.diff.includes('sections') && n.diff.includes('pages'));
  ok('merging a layout needs the explicit flag', () => { try { RS.mergeSame(structuredClone(store.state), EN, 'Layout.json'); return false; } catch { return true; } });
  store.commit(d => { RS.mergeSame(d, EN, 'Layout.json', { look: true }); }, 'merge layout');
  ok('merging keeps the base layout and the other is restorable', () => !RS.savedOf(store.state, 'Layout.json') && RS.awayOf(store.state).length === 1 && RS.pairsOf(store.state, 'ignore').length === 0);
  // the same resume stored en-open and hu-open, one with a one-off line
  const st = structuredClone(state().state), e = structuredClone(RS.savedOf(st, EN));
  L.switchLang(e, 'hu', m); L.switchLang(e, 'en', m);
  const f = structuredClone(e); L.switchLang(f, 'hu', m);
  e.id = 'E.json'; f.id = 'F.json'; e.company = f.company = 'Same Co'; e.name = f.name = 'Same name'; st.resumes.push(e, f); st.frozen['E.json'] = st.frozen['F.json'] = structuredClone(st.frozen[EN] ?? null);
  const bf = L.printedFactIds(m, e).find(p => p.kind === 'bullet').fact;
  e.overrides = { [bf]: 'An English one-off text typed by hand.' };
  const k = RS.dupNotes(st).get('F.json');
  ok('lines worded differently by a one-off text are a close match, listing the line with both texts', k?.kind === 'close' && k.lines.length === 1 && k.lines[0].fact === bf && k.lines[0].a !== k.lines[0].b);
  ok('merging a close match needs a choice of wording', () => { try { RS.mergeSame(structuredClone(st), 'E.json', 'F.json'); return false; } catch { return true; } });
  const keepThis = structuredClone(st), keepBase = structuredClone(st);
  RS.mergeSame(keepThis, 'E.json', 'F.json', { keeper: 'other', keepOther: true }); RS.mergeSame(keepBase, 'E.json', 'F.json', { keeper: 'base' });
  ok('"keep this one\'s wording" keeps F (no one-off) and "keep the other\'s" keeps E; the other waits in Merged away either way', !!RS.savedOf(keepThis, 'F.json') && !RS.savedOf(keepThis, 'E.json') && !!RS.savedOf(keepBase, 'E.json') && !RS.savedOf(keepBase, 'F.json') && RS.awayOf(keepThis).length === 1 && RS.awayOf(keepBase).length === 1);
  // a resume that holds the base's language too
  const two = { record: m, resumes: [], frozen: {}, merged: [] }, b = structuredClone(RS.savedOf(st, EN)); b.id = 'B.json'; b.company = 'Same Co';
  const o = structuredClone(f); o.id = 'O.json'; o.company = 'Same Co'; delete o.parent; delete o.inStep;
  two.resumes.push(b, o);
  ok('a resume with {hu, en} is not offered as the Hungarian version of an English-only one unless it was made from it', RS.dupNotes(two).get('O.json')?.kind !== 'lang');
  o.parent = 'B.json'; two.resumes[1] = o;
  ok('…and it still is when it was made from it with Duplicate', RS.dupNotes(two).get('O.json')?.kind === 'lang');
}

// the example set, and a pair in one language
{
  const store = state();
  ok('the example set has only the one language pair that shares a company, and no identical ones', () => { const n = [...RS.dupNotes(store.state).values()]; return n.length <= 1 && n.every(x => x.kind === 'lang'); });
  ok('merging two resumes in one language is refused', () => { try { RS.mergeLang(structuredClone(store.state), names[0], names[1]); return false; } catch { return true; } });
}

// two devices, offline, kept exactly in step (the merged list syncs with the rest through the object clocks)
{
  const J = x => JSON.stringify(x), clone = x => structuredClone(x);
  const start = () => { const st = { record: clone(model), resumes: [], frozen: {}, merged: [] }; for (const n of names.slice(0, 2)){ const g = S.loadResume(read(`data/example-resumes/${n}`), model); st.resumes.push({ ...g.recipe, id: n }); st.frozen[n] = g.frozen; }
    st.resumes.push({ ...clone(st.resumes[0]), id: 'Copy.json', name: 'Copy' }); st.frozen['Copy.json'] = clone(st.frozen[names[0]]); return st; };
  const base = start(), c0 = M.baseline(base);
  const dev = (actor, at, edit) => { const st = clone(base); edit(st); return { state: st, clock: M.tick(c0, st, actor, at) }; };
  const both = (x, y) => [M.merge(x, y), M.merge(y, x)];
  const same = (a, b) => J(a.state) === J(b.state) && J(a.clock) === J(b.clock);
  const t0 = Date.UTC(2026, 10, 1);
  // A merges the copy away; B did nothing
  const A = dev('a', t0 + 1000, st => RS.mergeSame(st, names[0], 'Copy.json'));
  const B0 = dev('b', t0, () => {});
  let [ab, ba] = both(A, B0);
  ok('a merge on one device reaches the other: the copy is gone, its entry is there, in either order, byte for byte', same(ab, ba) && !ab.state.resumes.some(r => r.id === 'Copy.json') && ab.state.merged.filter(e => e.kind === 'away').length === 1);
  // B edits the copy offline while A merges it away: the edit wins, nothing is lost
  const B1 = dev('b', t0 + 2000, st => { st.resumes.find(r => r.id === 'Copy.json').company = 'Edited Co'; });
  [ab, ba] = both(A, B1);
  ok('an offline edit of the merged-away resume keeps it (no data loss), identically in both orders', same(ab, ba) && ab.state.resumes.find(r => r.id === 'Copy.json')?.company === 'Edited Co');
  // both merge it away offline, one keeping the other name
  const A2 = dev('a', t0 + 1000, st => RS.mergeSame(st, names[0], 'Copy.json'));
  const B2 = dev('b', t0 + 3000, st => RS.mergeSame(st, names[0], 'Copy.json', { keepOther: true }));
  [ab, ba] = both(A2, B2);
  ok('the same merge made on two devices is the same state in both orders, and the copy is gone', same(ab, ba) && !ab.state.resumes.some(r => r.id === 'Copy.json'));
  // A merges, then restores; B says "different companies" about another pair meanwhile
  const A3 = dev('a', t0 + 1000, st => { RS.mergeSame(st, names[0], 'Copy.json'); RS.restoreAway(st, RS.awayOf(st)[0].id); });
  const B3 = dev('b', t0 + 2000, st => { RS.decide(st, 'ignore', RS.pairKey('x.json', 'y.json')); });
  [ab, ba] = both(A3, B3);
  ok('a restore and a decision on two devices both survive, identically in both orders', same(ab, ba) && ab.state.resumes.length === 3 && RS.pairsOf(ab.state, 'ignore').length === 2 && RS.awayOf(ab.state).length === 0);
  // reviewing what another device brings, and rejecting it
  const old = dev('b', t0, () => {});      // this device was out of sync: it has the start
  const away = dev('a', t0 + 5000, st => { st.resumes = st.resumes.filter(r => r.id !== 'Copy.json'); R.tombstone(st.record, 'resume', 'Copy.json', {}); st.resumes.find(r => r.id === names[0]).company = 'Renamed Co'; st.resumes.push({ ...clone(st.resumes[0]), id: 'New.json', name: 'New' }); });
  const m = M.merge(old, away), plan = M.reviewPlan(old.state, m);
  ok('the plan names what changes: one removed, one added, one changed', ['removed', 'added', 'changed'].every(c => plan.changes.filter(x => x.change === c).length === 1) && plan.big);
  ok('a small change is not big', !M.reviewPlan(old.state, M.merge(old, dev('a', t0 + 5000, st => { st.resumes[1].company = 'X'; }))).big);
  const rej = M.rejection(old.state, m, 'b', t0 + 9000);
  ok('rejecting keeps this device as it was (the added resume stays out) and marks it', rej.state.resumes.length === old.state.resumes.length && !!rej.state.record.removed['resume:New.json']);
  const afterA = M.merge(away, { state: rej.state, clock: rej.clock }), afterB = M.merge({ state: rej.state, clock: rej.clock }, away);
  ok('the other device then takes this one\'s version, identically in both orders (pushed back to all)', same(afterA, afterB) && afterA.state.resumes.some(r => r.id === 'Copy.json') && !afterA.state.resumes.some(r => r.id === 'New.json') && afterA.state.resumes.find(r => r.id === names[0]).company !== 'Renamed Co');
  const V = await import('../src/ui/syncreview.js'), p0 = { ...plan, device: 'Linux', fresh: false }, h0 = V.reviewHtml(p0, 0), h1 = V.reviewHtml(p0, 1);
  ok('the review lists every resume; Accept is the way on and rejecting is not offered yet', plan.changes.every(c => h0.includes(c.name.replace(/&/g, '&amp;'))) && h0.includes('data-s="accept"') && !h0.includes('data-s="final"'));
  ok('Reject… first shows the warning and a box to tick; the final button starts disabled', h1.includes('syncwarn') && h1.includes('id="sync-ok"') && /data-s="final" disabled/.test(h1) && h1.includes('data-s="accept"'));
  const withField = dev('a', t0 + 5000, st => { st.record.basics.pronouns = 'they/them'; });
  const m2 = M.merge(old, withField), rej2 = M.rejection(old.state, m2, 'b', t0 + 9000), back = M.merge(withField, { state: rej2.state, clock: rej2.clock });
  ok('rejecting a new basics field keeps it from coming back', back.state.record.basics.pronouns === '');
  // meeting again changes nothing
  ok('meeting again changes nothing', M.merge({ state: ab.state, clock: ab.clock }, B3).changed === 0);
  // the lists travel in the backup file
  ok('the merged list is written to the file and read back', () => { const A4 = clone(A.state); const back = P.readBackup(P.makeBackup(A4)); return J(back.state.merged) === J(A4.merged); });
}

{
  const st = { record: clone0(model), resumes: [], frozen: {}, merged: [{ id: 'ignore a|b', kind: 'ignore', pair: 'a|b' }] };
  const files = P.filesOf(st), folder = P.memoryFolder(Object.fromEntries([...files].map(([k, v]) => [k, v])));
  const got = await P.readFolder(folder);
  ok('the merged list is written to the linked folder (library.json) and read back from it', JSON.stringify(got.state.merged) === JSON.stringify(st.merged));
}

console.log(failed ? `\n${failed} FAILED` : '\nall dup checks passed');
process.exit(failed ? 1 : 0);
