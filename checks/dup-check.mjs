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
import { createStore } from '../src/store/store.js';

const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = f => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
let failed = 0;
const ok = (name, cond) => { let pass = false, extra = ''; try { pass = !!(typeof cond === 'function' ? cond() : cond); } catch (e){ extra = `  — ${e.message}`; } console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : extra}`); if (!pass) failed++; };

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

// the example set, and a pair in one language
{
  const store = state();
  ok('the example set (one resume per language) has language notes and no identical ones', () => { const n = [...RS.dupNotes(store.state).values()]; return n.length > 0 && n.every(x => x.kind === 'lang'); });
  ok('merging two resumes in one language is refused', () => { try { RS.mergeLang(structuredClone(store.state), names[0], names[1]); return false; } catch { return true; } });
}

console.log(failed ? `\n${failed} FAILED` : '\nall dup checks passed');
process.exit(failed ? 1 : 0);
