// Saved resumes. Pure: changes the store state draft in place.
//
// How saving works. Everything autosaves; there is no unsaved draft.
//  - `resumes` holds every saved resume (a recipe plus its `id`, which is its file name).
//  - `cur` is the open resume's working copy and `openId` says which saved resume it is. After every commit
//    settle() (the store runs it inside the commit, so it is one undo step) writes `cur` into `resumes`, so the
//    two are equal and `snapshots` are the only thing the saved copy has that `cur` has not.
//  - A `cur` with no `openId` (a fresh start, an import) is saved at once under a default name.
//  - `frozen[id]` is the body the saved resume prints. settle() refreshes it for the open resume only: editing a
//    version never rewrites another resume's frozen text. On open, bullets whose live text differs from the
//    frozen one are held at it (`held`) and offered as newer wording.
//  - A snapshot is the open resume as it printed when Save was pressed, plus the sends (where and when it went).

import { t, keyed } from '../i18n/index.js';
import { resolve, printedFacts, frozenDiffs, newResume, chooseVariant, isLocal, jobRefs, arrangementOf, groupLabel, keepHere, printedLabel, ownLabels, labelIn, wordsOnResume, takeWord, isDraft, isArchive, setLabel } from './resume.js';
import { entriesOf } from './entries.js';
import { sim } from './diff.js';
import { linesOf, currentRound, removeDocuments, keepTextOnly, safety } from './documents.js';
import { resumeFileName, nameKey } from './schema.js';
import { switchLang, stashOwn, printedFactIds, resumeLangs, lineNumber, versionIn, ownChoice, langPaper, DEFAULT_LANG } from './lang.js';
import { LockedError, guard, isLocked } from './lock.js';
import { matchNumber, reanchor, tombstone, normText } from './record.js';
import * as SB from './skillbank.js';

const clone = x => structuredClone(x);
export const today = () => new Date().toISOString().slice(0, 10);
export const resumeLabel = r => (!r ? t('resumes.noResume') : r.name || (r.company && r.role ? `${r.company} — ${r.role}` : r.company || r.title || r.application || t('resumes.untitled')));
// "<Role>, <Company> · <word>"; the word is optional
export const nameFrom = ({ company = '', role = '', word = '' } = {}) => {
  const head = [String(role).trim(), String(company).trim()].filter(Boolean).join(', '), w = String(word).trim();
  return [head, w].filter(Boolean).join(' · ');
};
// The custom word of a name: what follows "Role, Company" (or the older "Company - Role", with a hyphen, en dash or em dash; either may end in
// a language suffix " (FR)", which is no word). A name of neither form is all word.
export function wordOf(r){
  const name = String(r?.name ?? '').trim(), company = String(r?.company ?? '').trim(), role = String(r?.role ?? '').trim();
  const pair = sep => [company, role].filter(Boolean).join(sep);
  for (const head of [[role, company].filter(Boolean).join(', '), pair(' - '), pair(' \u2013 '), pair(' \u2014 ')]){
    if (!head) continue;
    const rest = name.startsWith(head) ? name.slice(head.length).replace(/^ \([A-Za-z]{2,3}\)(?= · | - |$)/, '') : null;
    if (rest === '') return '';
    const m = rest?.match(/^(?: · | - )(.*)$/);
    if (m) return m[1].trim();
  }
  return name;
}

// unique case-insensitively
export function uniqueId(resumes, recipe, except = null){
  const taken = new Set((resumes ?? []).filter(r => r.id !== except).map(r => nameKey(r.id)));
  const base = resumeFileName(recipe);
  let id = base, n = 2;
  while (taken.has(nameKey(id))) id = base.replace(/\.json$/, ` ${n++}.json`);
  return id;
}

export const savedOf = (state, id = state.openId) => (state.resumes ?? []).find(r => r.id === id) ?? null;

// One-off texts excluded.
export function usedVersions(model, recipe){
  const p = printedFacts(model, recipe);
  const out = [];
  const add = slot => {
    if (!slot || recipe.overrides?.[slot.fact] !== undefined) return;
    const v = chooseVariant(model, slot.fact, recipe).v;
    if (v) out.push({ fact: slot.fact, variant: v.id });
  };
  add(p.summary);
  for (const w of p.work){ for (const h of w.highlights) add(h); }
  return out;
}

// Key order and bookkeeping don't change what a resume prints.
export const canon = x => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x);
const NOT_PRINTED = ['id', 'savedAt', 'date', 'application', 'title', 'name', 'company', 'role', 'forKind', 'jobType', 'tags', 'snapshots', 'held', 'byLang', 'parent', 'parked', 'earlier', 'locked', 'inStep', 'labelFrom', 'round', 'archived', 'inLine'];
export const printedKey = (recipe, body) => {
  const r = clone(recipe);
  for (const k of NOT_PRINTED) delete r[k];
  return JSON.stringify(canon([r, body]));
};
const bodyOf = (state, recipe, fallback = null) => { try { return resolve(state.record, recipe).body; } catch { return fallback; } };

const kindOf = (r, forKind) => {
  const k = forKind ?? r.forKind;
  if (r.company || r.role || k === 'outreach') r.forKind = k === 'outreach' ? 'outreach' : 'company'; else delete r.forKind;
};

// Saves state.cur as a new resume and opens it. Nothing is required: the name falls back to the For fields, then
// what the resume was called. A job type or tags an older file gave the resume are kept as they were.
export function saveNew(state, { name, company, role, forKind, date = today() } = {}){
  const r = clone(state.cur);
  delete r.snapshots;
  r.company = String(company ?? r.company ?? '').trim();
  r.role = String(role ?? r.role ?? '').trim();
  kindOf(r, forKind);
  r.name = String(name ?? '').trim() || nameFrom({ company: r.company, role: r.role }) || r.name || r.application || r.title || t('resumes.untitled');
  r.application = r.title = r.name;
  r.savedAt = date;
  r.date = date;
  delete r.id;
  r.id = uniqueId(state.resumes, r);
  delete r.archived;
  const round = currentRound(state);      // a new resume goes into the current round (a copy does not keep its original's)
  if (round) r.round = round.id; else delete r.round;
  state.resumes = [...(state.resumes ?? []), r];
  state.cur = clone(r);
  state.openId = r.id;
  delete state.closed;
  state.frozen = { ...(state.frozen ?? {}), [r.id]: bodyOf(state, r) };
  return { id: r.id };
}

// Runs inside every commit (src/store/store.js): the open resume is written into `resumes` and its frozen text
// refreshed, so what is on the page is always what is saved. A resume that was never saved is saved now. Its language copies
// take the same change (mirror), so a change to any of them is still one undo step.
export function settle(state){
  if (!state?.record || !state.cur || state.closed) return;      // closed: nothing is open, and the blank `cur` is never saved
  const i = state.openId ? (state.resumes ?? []).findIndex(r => r.id === state.openId) : -1;
  if (i < 0){ saveNew(state); return; }
  const prev = state.resumes[i];
  const next = { ...clone(state.cur), id: state.openId };
  delete next.snapshots;
  const bare = ({ savedAt, snapshots, ...r }) => JSON.stringify(canon(r));
  noteLabels(state, prev, next);
  next.savedAt = bare(prev) === bare(next) ? prev.savedAt : today();
  state.cur = clone(next);
  state.resumes[i] = prev.snapshots?.length ? { ...next, snapshots: prev.snapshots } : next;
  const body = bodyOf(state, next, state.frozen?.[next.id] ?? null);
  if (body) state.frozen = { ...(state.frozen ?? {}), [next.id]: body };
  mirror(state, next.id);
}

// A label this resume wrote (or cleared) while it is in a group keeps the text of the other languages it was written against (`labelFrom`), so a
// later change there is seen. It runs in every commit, so a heading, a language's name and a skill group's name all follow.
function noteLabels(state, prev, next){
  if (langOfR(prev) !== langOfR(next)) return;
  const was = ownLabels(prev), now = ownLabels(next), keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter(k => was[k] !== now[k]);
  if (!keys.length) return;
  const others = groupOf(state, prev).filter(o => o.id !== next.id), lf = { ...(next.labelFrom ?? {}) };
  if (!others.length) return;
  for (const k of keys){
    if (now[k] === undefined) delete lf[k];
    else lf[k] = Object.fromEntries(others.map(o => [langOfR(o), printedLabel(state.record, o, k)]));
  }
  if (Object.keys(lf).length) next.labelFrom = lf; else delete next.labelFrom;
}
// "The label is still right": the open resume's label, written or not, is taken as written against the other languages' text as it is now
// (English too: the record's own words when no English resume is in the group).
export function keepLabelAs(state, key){
  const r = state.cur, others = groupOf(state, savedOf(state)).filter(o => o.id !== state.openId);
  const langs = key.startsWith('~f:') ? ['en'] : [...new Set(['en', ...others.map(langOfR)])].filter(l => l !== langOfR(r));
  const from = Object.fromEntries(langs.map(l => [l, labelIn(state.record, others, key, l)]).filter(([, x]) => typeof x === 'string'));
  const lf = { ...(r.labelFrom ?? {}), [key]: from };
  if (!Object.keys(from).length) delete lf[key];
  if (Object.keys(lf).length) r.labelFrom = lf; else delete r.labelFrom;
}

// A held bullet is a one-off override listed in `held`.
export function holdFrozen(model, recipe, frozen){
  const free = clone(recipe);
  for (const id of free.held ?? []) delete free.overrides?.[id];
  const diffs = frozenDiffs(model, free, frozen);
  const held = new Set(recipe.held ?? []);
  for (const d of diffs){
    if (recipe.overrides?.[d.fact] !== undefined && !held.has(d.fact)) continue;    // the user's own one-off wins
    recipe.overrides = { ...(recipe.overrides ?? {}), [d.fact]: d.frozen };
    held.add(d.fact);
  }
  if (held.size) recipe.held = [...held]; else delete recipe.held;
  return diffs;
}

export function newerOf(model, recipe){
  const out = [];
  for (const id of recipe.held ?? []){
    if (isLocked(model, recipe, id)) continue;      // a locked line is not offered newer wording
    const text = recipe.overrides?.[id];
    const free = clone(recipe);
    delete free.overrides[id];
    const live = chooseVariant(model, id, free).v?.text ?? null;
    if (text !== undefined && live !== null && live !== text) out.push({ fact: id, frozen: text, live });
  }
  return out;
}
// keepOlder leaves the saved text as this resume's own one-off, kept here so the Review list does not offer it as an edit.
export function acceptNewer(recipe, factId, model = null){
  guard(model, recipe, factId);
  if (recipe.overrides) delete recipe.overrides[factId];
  recipe.held = (recipe.held ?? []).filter(x => x !== factId);
  if (!recipe.held.length) delete recipe.held;
}
export function keepOlder(recipe, factId){
  recipe.held = (recipe.held ?? []).filter(x => x !== factId);
  if (!recipe.held.length) delete recipe.held;
  keepHere(recipe, factId);
}

// The saved copy takes the same holds, so opening doesn't count as a change.
export function openSaved(state, id){
  const i = (state.resumes ?? []).findIndex(r => r.id === id);
  if (i < 0) throw new Error(`no saved resume ${id}`);
  const snaps = state.resumes[i].snapshots;
  const r = clone(state.resumes[i]);
  delete r.snapshots;
  const diffs = holdFrozen(state.record, r, state.frozen?.[id] ?? null);
  state.resumes[i] = snaps?.length ? { ...clone(r), snapshots: snaps } : clone(r);
  state.cur = r;
  state.openId = id;
  delete state.closed;
  return { held: newerOf(state.record, r), diffs };
}

// A copy of a saved resume's recipe to start something else from: no name, no snapshots, no For. Lines it holds at older wording stay held.
function copyOf(src){
  const r = clone(src);
  for (const k of ['id', 'savedAt', 'date', 'snapshots', 'forKind', 'parent', 'inStep', 'round', 'archived']) delete r[k];
  r.company = ''; r.role = '';
  return r;
}

// The recipe a new resume would start as, without saving anything (the form previews it).
// start: 'latest' (copy fromId, or the saved resume most like `company` and `role`), 'all' (everything in the record) or 'empty'.
export function startRecipe(state, { start = 'all', fromId = null, company = '', role = '', format, lang } = {}){
  const f = format ?? state.cur?.format ?? 'a4';
  const L = lang ?? state.cur?.lang ?? 'en';
  let r;
  if (start === 'latest'){
    const src = fromId ? savedOf(state, fromId) : similarTo(state, { company, role });
    if (!src) throw new Error('no saved resume to start from');
    r = copyOf(src);
    r.jobType = ''; r.tags = [];      // the copy starts with no job type or tags, as a new resume does; the original keeps its own
    holdFrozen(state.record, r, state.frozen?.[src.id] ?? null);
    switchLang(r, L, state.record, { whole: true });
    if (format) r.format = format;
  } else {
    r = newResume(state.record, { format: f, lang: L, pageLimit: state.cur?.pageLimit ?? 1 });
    if (start === 'empty') r.sections = r.sections.map(s => ({ ...s, weight: 0, ...(s.work ? { work: [] } : {}) }));
  }
  return r;
}

// The saved resume most like a new job: the most words of the role in common, then the same company, then the newest. Null with none saved.
export function similarTo(state, { company = '', role = '' } = {}){
  const words = x => new Set(String(x ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1));
  const mine = words(role), co = String(company).trim().toLowerCase();
  const score = r => [...words(r.role)].filter(w => mine.has(w)).length * 2 + (co && String(r.company ?? '').trim().toLowerCase() === co ? 1 : 0);
  return byNewest((state.resumes ?? []).filter(r => !r.archived)).reduce((best, r) => (!best || score(r) > score(best) ? r : best), null);
}

// The result is saved and open.
export function newFrom(state, { name, company, role, forKind, ...start } = {}){
  const r = startRecipe(state, { ...start, company, role });
  state.cur = r;
  state.openId = null;
  return saveNew(state, { name, company, role, forKind });
}

// Saves a copy of a resume (in another language, if asked) and opens it. Holds come along.
export function duplicate(state, id, { lang = null, name = null, company, role } = {}){
  const src = savedOf(state, id);
  if (!src) throw new Error(`no saved resume ${id}`);
  const r = copyOf(src);
  r.company = src.company ?? ''; r.role = src.role ?? '';
  r.parent = src.id;
  if (src.forKind) r.forKind = src.forKind;
  holdFrozen(state.record, r, state.frozen?.[id] ?? null);
  const base = resumeLabel(src);
  const to = lang && lang !== (r.lang ?? 'en') ? lang : null;
  if (to){ switchLang(r, to, state.record, { whole: true }); r.inStep = true; delete r.labelFrom; }      // what the original's labels were written against is no word of this language's
  state.cur = r;
  state.openId = null;
  const out = saveNew(state, { name: name ?? (to ? t('ux1.langCopy', { name: base, lang: to.toUpperCase() }) : t('ux1.copyOf', { name: base })), company, role });
  if (to){ mirror(state, src.id); syncCur(state); }      // the new copy starts as the group prints, not with the empty picks switchLang leaves
  return out;
}

export function renameSaved(state, id, name, fields){
  const i = (state.resumes ?? []).findIndex(r => r.id === id);
  if (i < 0) throw new Error(`no saved resume ${id}`);
  const r = state.resumes[i];
  if (fields){ r.company = String(fields.company ?? '').trim(); r.role = String(fields.role ?? '').trim(); }
  r.name = String(name ?? '').trim() || nameFrom({ company: r.company, role: r.role }) || t('resumes.untitled');
  r.application = r.title = r.name;
  const nid = uniqueId(state.resumes, r, id);
  if (nid !== id){
    r.id = nid;
    if (state.frozen?.[id] !== undefined){ state.frozen = { ...state.frozen, [nid]: state.frozen[id] }; delete state.frozen[id]; }
  }
  if (nid !== id) for (const o of [...state.resumes, state.cur]) if (o?.parent === id) o.parent = nid;    // a parent link is an id, and a rename changes the id
  if (state.openId === id){
    state.openId = nid;
    state.cur = { ...state.cur, id: nid, name: r.name, application: r.name, title: r.name, ...(fields && { company: r.company, role: r.role }) };
  }
  return { id: nid };
}

// Closing the open resume: none is open (`closed`), and `cur` is a blank nothing saves. Opening or making any resume clears it.
export function closeSaved(state){
  const gone = state.cur;
  state.openId = null;
  state.closed = true;
  if (state.record) state.cur = newResume(state.record, { format: gone?.format ?? 'a4', lang: gone?.lang ?? 'en', pageLimit: gone?.pageLimit ?? 1 });
}

// Deleting the open resume opens the newest one left, or a fresh one.
export function deleteSaved(state, id){
  const was = state.openId === id;
  const gone = state.cur;
  const r = (state.resumes ?? []).find(x => x.id === id);
  if (r) tombstone(state.record, 'resume', id, r);
  state.resumes = (state.resumes ?? []).filter(r => r.id !== id);
  if (state.frozen) delete state.frozen[id];
  if (!was) return;
  state.openId = null;
  const next = byNewest(state.resumes)[0];
  if (next) openSaved(state, next.id);
  else if (gone && state.record) state.cur = newResume(state.record, { format: gone.format, lang: gone.lang ?? 'en', pageLimit: gone.pageLimit ?? 1 });
}

// ---- snapshots: what was sent, and to whom ----

const SEND_KINDS = ['company', 'outreach'];
export const normalSend = (s = {}, date = today()) => ({
  kind: SEND_KINDS.includes(s.kind) ? s.kind : 'company',
  company: String(s.company ?? '').trim(), role: String(s.role ?? '').trim(), date: String(s.date || date),
});
export const sameSend = (a, b) => a.kind === b.kind && a.company === b.company && a.role === b.role && a.date === b.date;
export const snapshotsOf = r => r?.snapshots ?? [];
export const sendLabel = s => [s.company || (s.kind === 'outreach' ? t('ux1.outreach') : ''), s.role].filter(Boolean).join(' - ');

// What the open resume prints now, in the shape a snapshot keeps it.
function printOf(state){
  const body = resolve(state.record, state.cur).body;
  const recipe = clone(state.cur);
  delete recipe.id; delete recipe.snapshots;
  return { recipe, body, key: printedKey(recipe, body) };
}
// Would Save add a send to the latest snapshot rather than make a new one?
export function sameAsLatest(state){
  const latest = snapshotsOf(savedOf(state)).at(-1);
  return !!latest && !!state.cur && printedKey(latest.recipe, latest.body) === printOf(state).key;
}

// Save: freeze the open resume as it prints. If nothing printed has changed since the latest snapshot, the send
// goes onto that snapshot instead of a new one.
export function takeSnapshot(state, send = {}, { at = new Date().toISOString(), date = today() } = {}){
  if (!savedOf(state) || !state.cur) throw new Error('no resume is open');
  settle(state);
  const saved = savedOf(state);
  const { recipe, body, key } = printOf(state);
  const snaps = [...(saved.snapshots ?? [])];
  const s = normalSend(send, date);
  const latest = snaps.at(-1);
  let snap, added = false, repeated = false;
  if (latest && printedKey(latest.recipe, latest.body) === key){
    snap = { ...latest, sends: [...latest.sends] };
    if (snap.sends.some(x => sameSend(x, s))) repeated = true; else snap.sends.push(s);
    snaps[snaps.length - 1] = snap;
  } else {
    const n = 1 + Math.max(0, ...snaps.map(x => parseInt(String(x.id).replace(/^\D+/, ''), 10) || 0));
    snap = { id: `s${n}`, at, sends: [s], recipe, body };
    snaps.push(snap);
    added = true;
  }
  saved.snapshots = snaps;
  return { id: snap.id, added, repeated };
}

export function findSnapshot(state, sid, rid = state.openId){
  return snapshotsOf(savedOf(state, rid)).find(x => x.id === sid) ?? null;
}

// The recipe a snapshot shows: the sent wording is held over the record's present one.
export function snapshotRecipe(model, snap){
  const r = clone(snap.recipe);
  holdFrozen(model, r, snap.body);
  return r;
}

export function deleteSnapshot(state, sid){
  const saved = savedOf(state);
  const s = saved && snapshotsOf(saved).find(x => x.id === sid);
  if (s) tombstone(state.record, 'snapshot', `${saved.id}/${sid}`, s);
  if (saved) saved.snapshots = snapshotsOf(saved).filter(x => x.id !== sid);
  if (saved && !saved.snapshots.length) delete saved.snapshots;
}

const KEEP_ON_RESTORE = ['id', 'name', 'application', 'title', 'company', 'role', 'forKind', 'jobType', 'tags', 'savedAt', 'date', 'inStep', 'round', 'archived'];
// Restore as current: the open resume prints as the snapshot did; its name and For stay.
export function restoreSnapshot(state, sid){
  const snap = findSnapshot(state, sid);
  if (!snap) throw new Error(`no snapshot ${sid}`);
  if (state.cur?.locked?.length) throw new LockedError(null, 'ux6c.restoreLocked');      // a restore would replace the locked text and drop the lock
  const r = snapshotRecipe(state.record, snap);
  for (const k of KEEP_ON_RESTORE){ if (state.cur[k] === undefined) delete r[k]; else r[k] = state.cur[k]; }
  state.cur = r;
  settle(state);
}

// Duplicate as new resume: a resume of its own that starts as the snapshot printed.
export function duplicateSnapshot(state, sid, { name = null } = {}){
  const src = savedOf(state);
  const snap = findSnapshot(state, sid);
  if (!snap) throw new Error(`no snapshot ${sid}`);
  const r = snapshotRecipe(state.record, snap);
  for (const k of ['id', 'savedAt', 'date']) delete r[k];
  const when = snap.sends[0]?.date || snap.at.slice(0, 10);
  state.cur = r;
  state.openId = null;
  return saveNew(state, { name: name ?? t('ux1.copyOfSnap', { name: resumeLabel(src), date: when }), company: src.company, role: src.role, forKind: src.forKind, tagVersions: false });
}

// ---- language copies kept in step ----
// A copy made in another language (`parent`) with `inStep` is in its original's group. Whatever one of them prints, the rest print too (mirror),
// except what each keeps for its own language: lang, paper format, text size and density, one-off texts, headings, and NOT_PRINTED
// (locks excepted: they are shared). Copies made before `inStep` existed are left alone until setInStep turns it on.

const langOfR = r => r?.lang ?? 'en';
const OWN = new Set([...NOT_PRINTED.filter(k => k !== 'locked'), 'lang', 'format', 'overrides', 'overrideMeta', 'design', 'sections', 'skillArrangement', 'terms', 'certLayout', 'qr']);

// The resume with its language copies, as saved (the resume itself first if it has no original). One resume alone is no group.
export function groupOf(state, r){
  const all = state.resumes ?? [], byId = new Map(all.map(x => [x.id, x]));
  const up = x => { const p = x.inStep && x.parent ? byId.get(x.parent) : null; return p && langOfR(p) !== langOfR(x) ? p : null; };
  let root = byId.get(r?.id) ?? r;
  for (let n = 0; root && up(root) && n < 50; n++) root = up(root);
  const out = root ? [root] : [];
  for (let i = 0; i < out.length; i++) for (const x of all) if (!out.includes(x) && up(x) === out[i]) out.push(x);
  return out;
}
export const inGroup = (state, r) => groupOf(state, r).length > 1;
// What missingList (lang.js) needs of a resume's group: whether it is in one, and the other resumes of it
export function groupOpts(state, r){
  const g = groupOf(state, r);
  return { inGroup: g.length > 1, others: g.filter(o => o.id !== r?.id) };
}

// The version of `fact` in `lang` with the number of `vid`; `vid` itself when it has no such twin (the line is then missing there).
function sameNumber(model, fact, vid, lang){
  const v = model.variants.find(x => x.id === vid);
  if (!v || (v.lang ?? 'en') === lang) return vid;
  const ids = model.facts.find(f => f.id === fact)?.variants ?? [];
  return model.variants.find(x => ids.includes(x.id) && (x.lang ?? 'en') === lang && String(x.n) === String(v.n))?.id ?? vid;
}
// the other side's own words, kept by id
const withOwn = (list, mine, keys) => (list ?? []).map(x => {
  if (!x || typeof x !== 'object') return x;
  const m = (mine ?? []).find(y => y && typeof y === 'object' && y.id === x.id), out = Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k)));
  for (const k of keys) if (m?.[k] !== undefined) out[k] = m[k];
  return out;
});

// `o` as it prints when it follows `src`
function mirrored(state, src, o){
  const model = state.record, lang = langOfR(o), next = {};
  for (const [k, v] of Object.entries(o)) if (OWN.has(k)) next[k] = v;
  for (const [k, v] of Object.entries(src)) if (!OWN.has(k)) next[k] = clone(v);
  if (src.picks !== undefined) next.picks = Object.fromEntries(Object.entries(src.picks).map(([f, vid]) => [f, sameNumber(model, f, vid, lang)]));
  // a line with no pick prints its language's default, which may be another number: pick the one that matches (or the original's, if missing)
  for (const p of printedFactIds(model, src)){
    if (src.overrides?.[p.fact] !== undefined) continue;
    const a = chooseVariant(model, p.fact, src).v, b = a && chooseVariant(model, p.fact, next).v;
    if (a && String(b?.n) !== String(a.n)) next.picks = { ...(next.picks ?? {}), [p.fact]: sameNumber(model, p.fact, a.id, lang) };
  }
  const { size, density, ...look } = src.design ?? {}, mine = o.design ?? {};
  const design = { ...clone(look), ...(mine.size !== undefined ? { size: mine.size } : {}), ...(mine.density !== undefined ? { density: mine.density } : {}) };
  if (Object.keys(design).length) next.design = design; else delete next.design;
  if (src.sections) next.sections = withOwn(clone(src.sections), o.sections, ['label']);
  if (src.skillArrangement){
    const a = clone(src.skillArrangement), b = o.skillArrangement;
    // a group of the original's own with no heading here yet prints the original's, in its language, until this copy writes its own
    next.skillArrangement = { ...a, ...(b?.lang !== undefined ? { lang: b.lang } : {}), groups: withOwn(a.groups, b?.groups, ['label', 'lang']).map((g, i) => (g.label === undefined && a.groups[i]?.label !== undefined ? { ...g, label: a.groups[i].label, lang: a.groups[i].lang ?? langOfR(src) } : g)) };
  } else delete next.skillArrangement;
  // a line only on the original has its text there; here it starts as typed, and goes with the line
  const over = { ...(o.overrides ?? {}) }, meta = { ...(o.overrideMeta ?? {}) };
  for (const id of Object.keys(o.overrides ?? {})) if (isLocal(o, id) && !isLocal(next, id)){ delete over[id]; delete meta[id]; }
  for (const [id, text] of Object.entries(src.overrides ?? {})) if ((isLocal(src, id) || isLocked(model, src, id)) && !(id in over)){ over[id] = text; if (src.overrideMeta?.[id]) meta[id] = clone(src.overrideMeta[id]); }
  if (o.overrides !== undefined || Object.keys(over).length) next.overrides = over;
  if (Object.keys(meta).length) next.overrideMeta = meta; else delete next.overrideMeta;
  return next;
}

// Makes the other resumes in `fromId`'s group print what it prints (see above), and refreshes their frozen text so opening one does not offer
// the change as newer wording. Only a resume that changes is written. Returns the ids written.
export function mirror(state, fromId){
  const src = savedOf(state, fromId), done = [];
  if (!src || !state.record) return done;
  const bare = ({ savedAt, ...r }) => JSON.stringify(canon(r));
  for (const o of groupOf(state, src)){
    if (o.id === fromId) continue;
    const next = mirrored(state, src, o);
    if (bare(o) === bare(next)) continue;
    next.savedAt = today();
    state.resumes[state.resumes.indexOf(o)] = next;
    const body = bodyOf(state, next, state.frozen?.[next.id] ?? null);
    if (body) state.frozen = { ...(state.frozen ?? {}), [next.id]: body };
    done.push(next.id);
  }
  return done;
}
// the open resume's working copy from its saved one, after something wrote the saved copy
function syncCur(state){
  const saved = savedOf(state);
  if (saved) state.cur = (({ snapshots, ...r }) => r)(clone(saved));
}

// A copy made before inStep: turning it on keeps its own picks, texts and holds in `byLang`, then it takes its original's.
export function setInStep(state, id, on = true){
  const r = savedOf(state, id);
  if (!r) throw new Error(`no saved resume ${id}`);
  if (!on){
    // out of step, a pick in another language would stop the page: it takes back its own picks, else drops those
    const L = langOfR(r), vs = new Map((state.record?.variants ?? []).map(v => [v.id, v])), own = r.byLang?.[L]?.picks;
    const picks = Object.fromEntries(Object.entries(own ?? r.picks ?? {}).filter(([, vid]) => langOfR(vs.get(vid)) === L));
    if (Object.keys(picks).length) r.picks = picks; else delete r.picks;
    if (own){ r.byLang = { ...r.byLang }; delete r.byLang[L]; if (!Object.keys(r.byLang).length) delete r.byLang; }
    delete r.inStep; syncCur(state); return;
  }
  const parent = parentOf(state, r);
  if (!parent || langOfR(parent) === langOfR(r)) throw new Error(`${id} is not a copy of another resume in another language`);
  stashOwn(r, state.record);
  r.inStep = true;
  mirror(state, parent.id);
  syncCur(state);
}

// Gives a version the number of the other language's text it translates (record.js matchNumber). Then every resume of the open one's group takes
// its picks by number again, the open one too: a copy whose pick still holds the other language's version now prints this one.
export function matchVersion(state, vid, n){
  const v = matchNumber(state.record, vid, n);
  for (const r of groupOf(state, savedOf(state))){
    if (!r.picks) continue;
    const picks = Object.fromEntries(Object.entries(r.picks).map(([f, p]) => [f, sameNumber(state.record, f, p, langOfR(r))]));
    if (JSON.stringify(picks) === JSON.stringify(r.picks)) continue;
    r.picks = picks;
    r.savedAt = today();
    const body = bodyOf(state, r, state.frozen?.[r.id] ?? null);
    if (body) state.frozen = { ...(state.frozen ?? {}), [r.id]: body };
  }
  syncCur(state);
  return v;
}

// The resume this one was copied from, if it is still saved.
export const parentOf = (state, r) => (r?.parent ? savedOf(state, r.parent) : null);
// A resume and its copies in other languages for the same company and role (kept in step or not) are one item of the Library: the original up the
// `parent` chain first, then the copies in saved order. A copy in the same language, or for another company or role, is a resume of its own.
const langUp = (state, x) => { const p = parentOf(state, x); return p && langOfR(p) !== langOfR(x) && (p.company ?? '') === (x.company ?? '') && (p.role ?? '') === (x.role ?? '') ? p : null; };
export function langRoot(state, r){ for (let n = 0; r && langUp(state, r) && n < 50; n++) r = langUp(state, r); return r ?? null; }
export function langFamily(state, r){
  const root = langRoot(state, r);
  return root ? [root, ...(state.resumes ?? []).filter(x => x !== root && langRoot(state, x) === root)] : [];
}
// For resumes made before parents were recorded: the other resume in the same language that prints most of the same lines.
// printedOf(r) lists what r prints.
export function closestTo(state, r, printedOf){
  const mine = new Set(printedOf(r));   // no common line: no guess; a tie goes to the newest
  let best = null;
  for (const o of state.resumes ?? []){
    if (o === r || (o.lang ?? 'en') !== (r.lang ?? 'en')) continue;
    const theirs = new Set(printedOf(o));
    let n = 0;
    for (const x of mine) if (theirs.has(x)) n++;
    const s = n / Math.max(mine.size, theirs.size, 1);
    if (s > 0 && (!best || s > best.s || (s === best.s && String(o.savedAt ?? '') > String(best.r.savedAt ?? '')))) best = { r: o, s };
  }
  return best;
}
// Other resumes for the same company.
export const sameCompany = (state, r) => (state.resumes ?? []).filter(o => o !== r && o.company && r.company && o.company.trim().toLowerCase() === r.company.trim().toLowerCase());

// The search box in the switcher.
export function matches(model, r, q){
  const needle = String(q ?? '').trim().toLowerCase();
  if (!needle) return true;
  return [resumeLabel(r), r.company, r.role, r.lang].some(x => String(x ?? '').toLowerCase().includes(needle));
}

// The lines a resume prints (its summary, a job's title and its bullets) whose words hold the search: [{ fact, text }]. The Library finds a resume by them.
export function hits(model, r, q){
  const needle = String(q ?? '').trim().toLowerCase();
  if (!needle) return [];
  const p = printedFacts(model, r);
  return [p.summary, ...p.work.flatMap(w => [w.position, ...w.highlights])].filter(x => x?.text && x.text.toLowerCase().includes(needle));
}

// Does the resume print one of these claims (when `vid` is given, in that very version)? A line on the page, a job's title, the header and a claim a merged
// version covers all count; a text edited on this resume only is not a version of the claim.
export function prints(model, r, facts, vid = null){
  const p = printedFacts(model, r), on = new Set([...printedIds(model, r), ...p.work.map(w => w.position?.fact), ...p.work.flatMap(w => w.highlights).flatMap(h => chooseVariant(model, h.fact, r).v?.covers ?? [])]);
  return facts.some(id => on.has(id) && (!vid || (r.overrides?.[id] === undefined && chooseVariant(model, id, r).v?.id === vid)));
}

export const byNewest = list => [...list].sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')) || resumeLabel(a).localeCompare(resumeLabel(b)));

// By role, as typed (case and spacing aside), in alphabetical order; no role last.
export function grouped(resumes){
  const groups = new Map();
  for (const r of byNewest(resumes)){
    const label = String(r.role ?? '').trim(), key = label.toLowerCase().replace(/\s+/g, ' ');
    (groups.get(key) ?? groups.set(key, { key, label, resumes: [] }).get(key)).resumes.push(r);
  }
  return [...groups.values()].sort((a, b) => (a.key === '') - (b.key === '') || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

// ---- the grown switcher's other two views ----

// The Date view: every send, newest first; a resume that was never sent comes in at the day it was last saved.
export function sendEvents(resumes){
  const out = [];
  for (const r of resumes){
    const snaps = snapshotsOf(r);
    for (const s of snaps) for (const x of s.sends) out.push({ date: String(x.date || s.at.slice(0, 10)), kind: 'send', resume: r, snap: s, send: x });
    if (!snaps.length) out.push({ date: String(r.savedAt ?? '').slice(0, 10), kind: 'saved', resume: r, snap: null, send: null });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || resumeLabel(a.resume).localeCompare(resumeLabel(b.resume)));
}
// …in bands of a year, the way the Career timeline was
export function sendBands(events){
  const bands = [];
  for (const e of events){
    const year = e.date.slice(0, 4) || '';
    let b = bands.at(-1);
    if (!b || b.year !== year){ b = { year, events: [] }; bands.push(b); }
    b.events.push(e);
  }
  return bands;
}
// The Company view: the company of a resume's For line and of each send, with the resumes that went there.
// Outreach is marked, since a sector or a made-up name is not a place you applied. A resume with no company at all
// comes last, ungrouped. Searching matches the company too.
export function byCompany(resumes){
  const groups = new Map();
  const add = (name, outreach, r, send = null) => {
    const label = String(name ?? '').trim();
    const key = label.toLowerCase();
    const g = groups.get(key) ?? groups.set(key, { key, label, rows: new Map() }).get(key);
    const row = g.rows.get(r.id) ?? g.rows.set(r.id, { resume: r, outreach, sends: [] }).get(r.id);
    row.outreach = row.outreach && outreach;
    if (send) row.sends.push(send);
  };
  for (const r of resumes){
    let any = false;
    if (String(r.company ?? '').trim()){ add(r.company, r.forKind === 'outreach', r); any = true; }
    for (const s of snapshotsOf(r)) for (const x of s.sends) if (String(x.company ?? '').trim()){ add(x.company, x.kind === 'outreach', r, { ...x, snapId: s.id }); any = true; }
    if (!any) add('', false, r);
  }
  const list = [...groups.values()].map(g => ({ key: g.key, label: g.label, rows: byNewest([...g.rows.values()].map(x => x.resume)).map(res => g.rows.get(res.id)) }));
  return list.sort((a, b) => (a.key === '') - (b.key === '') || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

// ---- compare: any number of resumes side by side ----

// what a resume prints for a claim: an edit on this resume, or the version it picks
function cellOf(model, r, factId){
  if (r.overrides?.[factId] !== undefined){ const held = (r.held ?? []).includes(factId); return { label: held ? t('cmp.savedText') : t('edit.onlyHere'), text: String(r.overrides[factId]), edit: !held }; }
  const v = chooseVariant(model, factId, r).v;
  return v ? { label: `v${v.n}`, text: v.text, variant: v.id } : { label: '—', text: '' };
}
// the claims a resume prints, header lines first: a line only on one resume has an id of its own on each, so it is keyed by its job and
// words, and is one claim when those are the same
function claimsOf(model, r){
  const p = printedFacts(model, r), header = Object.values(model.basics?.display ?? {}).filter(f => (model.facts ?? []).some(x => x.id === f));
  return new Map([...header.map(f => [f, f]), p.summary && [p.summary.fact, p.summary.fact], ...p.work.flatMap(w => w.highlights.map(h => [isLocal(r, h.fact) ? `local:${w.job}:${h.text}` : h.fact, h.fact]))].filter(Boolean));
}
// kept by the record and the resume's content, so a search keystroke or a redraw does not lay every resume out again
const idsKept = new WeakMap();
export const printedIds = (model, r) => {
  const kept = idsKept.get(model) ?? idsKept.set(model, new Map()).get(model), key = JSON.stringify(r);
  return kept.get(key) ?? kept.set(key, [...claimsOf(model, r).keys()]).get(key);
};
// the jobs that print: a job with no picked bullet is left off the page, so its place in the order is not a difference
const jobIdsOf = (model, r) => {
  const on = new Set(printedFacts(model, r).work.map(w => w.job)), isJob = new Set((model.work ?? []).map(w => w.id));
  return jobRefs(model, r).map(x => (typeof x === 'string' ? x : x.id)).filter(id => !isJob.has(id) || on.has(id));
};
const jobName = (model, id) => [...(model.work ?? []), ...(model.projects ?? [])].find(w => w.id === id)?.name ?? id;
const skillNames = (model, r) => arrangementOf(model, r).groups.map(g => g.label ?? groupLabel(model, r, g.id)).join(', ');
const claimLabel = (model, key, f, cells) => (model.facts ?? []).find(x => x.id === f)?.summary ?? (key.startsWith('local:') ? (cells.find(c => c.text)?.text ?? '').slice(0, 60) : f);

// Rows for a table with a column per resume: the settings, then every claim any of them prints. `cells` has one entry per resume.
export function compareMany(model, list){
  const pages = r => (r.pageLimit === 0 ? t('cmp.anyPages') : r.pageLimit ? String(r.pageLimit) : Array.isArray(r.pages) ? t('cmp.byHand', { n: r.pages.length }) : '—');
  const nSections = r => (r.sections ?? []).filter(s => s && s.weight !== 0).length;
  const settings = [
    [t('resumes.role'), r => r.role || '—'],
    [t('cmp.language'), r => (r.lang ?? 'en').toUpperCase()],
    [t('design.paper'), r => (r.format === 'us-letter' ? t('paper.letter') : t('paper.a4'))],
    [t('design.pages'), pages],
    [t('design.photo'), r => (r.photo?.show ? r.photo.shape ?? t('cmp.on') : t('cmp.off'))],
    [t('cmp.sections'), r => String(nSections(r))],
    [t('ux6e.rowJobs'), r => jobIdsOf(model, r).map(id => jobName(model, id)).join(' › ') || '—'],
    [t('ux6e.rowSkills'), r => skillNames(model, r) || '—'],
  ].map(([label, fn]) => { const cells = list.map(fn); return { kind: 'setting', label, cells, differs: cells.some(c => c !== cells[0]) }; });
  const maps = list.map(r => claimsOf(model, r)), none = { label: '—', text: '' };
  const claims = [...new Set(maps.flatMap(m => [...m.keys()]))].map(k => {
    const f = maps.find(m => m.has(k)).get(k);
    const cells = list.map((r, i) => (maps[i].has(k) ? cellOf(model, r, maps[i].get(k)) : none));
    return { kind: 'claim', fact: f, label: claimLabel(model, k, f, cells), cells, differs: cells.some(c => c.label !== cells[0].label || c.text !== cells[0].text) };
  });
  return [...settings, ...claims];
}
// Two resumes, as the first compare was: a and b on each row
export const compareRows = (model, a, b) => compareMany(model, [a, b]).map(r => ({ ...r, a: r.cells[0], b: r.cells[1] }));

// "What differs from <parent>": a short list in plain words of what the child has that the parent has not
export function differences(model, p, c){
  const out = [], A = claimsOf(model, p), B = claimsOf(model, c);
  if (resumeLabel(p) !== resumeLabel(c)) out.push(t('ux6e.sum.name', { name: resumeLabel(c) }));
  for (const k of new Set([...A.keys(), ...B.keys()])){
    const x = A.has(k) ? cellOf(model, p, A.get(k)) : null, y = B.has(k) ? cellOf(model, c, B.get(k)) : null;
    const what = claimLabel(model, k, (B.get(k) ?? A.get(k)), [y ?? x]);
    if (!x) out.push(t(k.startsWith('local:') ? 'ux6e.sum.local' : 'ux6e.sum.added', { what }));
    else if (!y) out.push(t('ux6e.sum.removed', { what }));
    else if (x.label !== y.label || x.text !== y.text) out.push(t(y.edit ? 'ux6e.sum.edited' : 'ux6e.sum.version', { what, a: x.label, b: y.label }));
  }
  const ja = jobIdsOf(model, p), jb = jobIdsOf(model, c);
  if (ja.join() !== jb.join() && ja.length === jb.length) out.push(t('ux6e.sum.jobs', { order: jb.map(id => jobName(model, id)).join(' › ') }));
  if (!!p.photo?.show !== !!c.photo?.show) out.push(t('ux6e.sum.photo', { a: t(p.photo?.show ? 'cmp.on' : 'cmp.off'), b: t(c.photo?.show ? 'cmp.on' : 'cmp.off') }));
  if (p.format !== c.format) out.push(t('ux6e.sum.paper', { a: t(p.format === 'us-letter' ? 'paper.letter' : 'paper.a4'), b: t(c.format === 'us-letter' ? 'paper.letter' : 'paper.a4') }));
  if (skillNames(model, p) !== skillNames(model, c) || JSON.stringify(arrangementOf(model, p).groups) !== JSON.stringify(arrangementOf(model, c).groups)) out.push(t('ux6e.sum.skills', { order: skillNames(model, c) }));
  return out;
}

// ---- the skill wordbank across every resume ----
// The saved resumes that print a word (its own groups, or the record's groups it prints as they are). A sent copy never changes and is not one.
export const wordUses = (state, wid) => (state.resumes ?? []).filter(r => wordsOnResume(state.record, r).has(wid));
// The record's skill groups follow the bank: a word written anew in `lang` (or taken out, `to` null) is written so in their wordings in that language,
// so a resume that prints the record's groups as they are says what the bank says. The highlights move with their words.
function syncClaims(model, lang, from, to){
  const n = SB.norm(from);
  if (!n) return;
  const vs = new Map((model.variants ?? []).map(v => [v.id, v]));
  for (const gid of SB.recordGroupIds(model)){
    const f = model.facts.find(x => x.id === gid), ens = f.variants.filter(id => (vs.get(id)?.lang ?? 'en') === 'en');
    for (const vid of f.variants){
      const v = vs.get(vid);
      if (!v || (v.lang ?? 'en') !== lang) continue;
      const toks = v.text.split(/,\s*/), i = toks.findIndex(x => SB.norm(x) === n);
      if (i < 0) continue;
      if (to == null) toks.splice(i, 1); else toks[i] = to;
      const old = v.text, text = toks.join(', ');
      v.text = text;
      v.marks = reanchor(v.marks, old, text, m => m.expect ?? [...old].slice(m.start, m.end).join(''));
      v.links = reanchor(v.links, old, text);
      v.metrics = { ...(v.metrics ?? {}), chars: [...text].length, measured: {} };
      const s = (model.skills ?? []).find(x => x.id === gid);
      if (s && lang === 'en' && vid === (f.default?.en ?? ens[0])) s.keywords = toks.map(x => x.trim()).filter(Boolean);
    }
  }
}
const langsOf = model => [...new Set((model.variants ?? []).map(v => v.lang ?? 'en'))];
// A word's English (`lang` en) or its wording in another language, written in the bank: every resume says it.
export function renameWord(model, wid, lang, text){
  const w = SB.wordOf(model, wid);
  if (!w) throw new Error(`no word ${wid}`);
  const was = lang === 'en' ? w.name : SB.labelIn(model, wid, lang);
  SB.setWordText(model, wid, lang, text);
  const now = lang === 'en' ? w.name : SB.labelIn(model, wid, lang);
  if (!was || !now || was === now) return;
  syncClaims(model, lang, was, now);
  if (lang === 'en') for (const L of langsOf(model)) if (L !== 'en' && (w.same || !SB.labelIn(model, wid, L))) syncClaims(model, L, was, now);      // where it prints its English
}
// A word deleted from the bank comes off every saved resume that prints it (and the open one), and out of the record's groups. Returns how many resumes.
export function dropWordEverywhere(state, wid){
  const m = state.record, w = SB.wordOf(m, wid);
  if (!w) return 0;
  const uses = new Set(wordUses(state, wid).map(r => r.id));
  for (const r of [...(state.resumes ?? []), state.cur].filter(Boolean)) if (r.skillArrangement && wordsOnResume(m, r).has(wid)) takeWord(m, r, wid);
  for (const L of langsOf(m)){ syncClaims(m, L, w.name, null); const l = SB.labelIn(m, wid, L); if (l) syncClaims(m, L, l, null); }
  SB.dropWord(m, wid);
  return uses.size;
}

// ---- the Library's documents beside the resumes ----

// The lines of a saved resume that are versions: the summary, a job's title and its bullets, as it printed when last saved (normText).
const versionLines = (state, r) => { const b = state.frozen?.[r.id] ?? bodyOf(state, r, {}); return [b.basics?.summary, ...(b.work ?? []).flatMap(w => [w.position, ...(w.highlights ?? [])])].filter(Boolean).map(normText); };
// The saved resume a document was exported from: at least 90% of the lines the resume prints as versions (three or more) are lines of the document, exact after normText.
// The best fit, then the newest.
// shortcut: it is the resume's lines found in the document, not the document's lines found in the resume (an export also holds the contact line, the dates and the headings, which no version has, so it could not reach 90%); a longer document that holds all of a resume's lines is taken for an export of it too. Upgrade when a real file shows a wrong group.
export function exportedFrom(state, text){
  const mine = linesOf(text);
  let best = null;
  for (const r of state.resumes ?? []){
    const want = [...new Set(versionLines(state, r))], s = want.filter(l => mine.has(l)).length / Math.max(1, want.length);
    if (want.length >= 3 && s >= 0.9 && (!best || s > best.s || (s === best.s && String(r.savedAt ?? '') > String(best.r.savedAt ?? '')))) best = { r, s };
  }
  return best?.r ?? null;
}

// The documents as cards: the formats of one resume (`of`) and the same company and role in other languages are one group (a letter joins the group of the file it was dropped with),
// and a group joins the saved resume it was exported from, else the one a letter says it went out with. [{ id, members, lead, resume }], members oldest first, resume an id or null.
export function docGroups(state){
  const docs = [...(state.documents ?? [])].sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)) || (a.id < b.id ? -1 : 1));
  const byId = new Map(docs.map(d => [d.id, d])), isLetter = d => (d.meta?.kind ?? d.kind) === 'cover-letter';
  const top = d => { for (let n = 0; d.of && byId.has(d.of) && n < 20; n++) d = byId.get(d.of); return d; };
  const stack = new Map(), gids = new Map(), groups = new Map();
  const gid = d => {
    const r = top(d), k = normText(r.meta?.company) && normText(r.meta?.role) ? `${normText(r.meta.company)}|${normText(r.meta.role)}` : '';
    if (!gids.has(r.id)){ gids.set(r.id, k && stack.has(k) ? stack.get(k) : r.id); if (k && !stack.has(k)) stack.set(k, r.id); }
    return gids.get(r.id);
  };
  for (const d of docs){ const id = isLetter(d) ? (byId.has(d.with) ? gid(byId.get(d.with)) : d.id) : gid(d); (groups.get(id) ?? groups.set(id, []).get(id)).push(d); }
  return [...groups].map(([id, members]) => {
    const resume = members.filter(m => !isLetter(m)).map(m => exportedFrom(state, m.text)).find(Boolean) ?? members.map(m => (m.resume ? savedOf(state, m.resume) : null)).find(Boolean) ?? null;
    return { id, members, lead: members.find(m => !isLetter(m)) ?? members[0], resume: resume?.id ?? null };
  });
}

// Rebuild as a BrewCV resume: a line of the document that is exactly a version of the record (normText) is picked; a line close to
// a claim's wording (60% of the words) is this resume's own text for that claim, the record's versions untouched; any other line is left out and counted. The new resume is saved and
// open, like newFrom. Returns { id, picked, own, left }.
// shortcut: a line with no close claim is not put on the resume (Place lines files it first), and the sections that are not versions (skills, education, languages) print as the career has them; upgrade with a document that says its jobs.
export function rebuildFrom(doc, state){
  const model = state.record, seen = new Set(), L0 = doc.meta?.lang || 'en';
  const lines = String(doc.text ?? '').split('\n').map(x => x.trim()).filter(x => x && !seen.has(normText(x)) && seen.add(normText(x)));
  const slots = [], ok = v => v && !isDraft(v) && !isArchive(v);
  const add = (fact, job, pos = false) => { const f = (model.facts ?? []).find(x => x.id === fact); if (f && !f.archived) slots.push({ fact, job, pos, vs: f.variants.map(id => model.variants.find(v => v.id === id)).filter(ok) }); };
  add(model.basics?.summary, null);
  for (const w of entriesOf(model).filter(e => !e.archived)){ add(w.display?.position, w.id, true); for (const h of w.highlights ?? []) add(h, w.id); }
  const lg = v => v.lang ?? 'en', tally = {};
  for (const l of lines) for (const s of slots) for (const v of s.vs) if (normText(v.text) === normText(l)) tally[lg(v)] = (tally[lg(v)] ?? 0) + 1;
  const lang = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] ?? L0, used = new Set(), picks = {}, overrides = {}, meta = {}, got = [], rest = [];
  lines.forEach((l, at) => {
    const hit = slots.filter(s => !used.has(s.fact)).map(s => [s, s.vs.find(v => lg(v) === lang && normText(v.text) === normText(l))]).find(([, v]) => v);
    if (hit){ picks[hit[0].fact] = hit[1].id; used.add(hit[0].fact); got.push({ s: hit[0], at }); } else rest.push([l, at]);
  });
  const picked = got.length;
  let left = 0;
  for (const [l, at] of rest){
    let best = null;
    for (const s of slots.filter(x => !used.has(x.fact))) for (const v of s.vs) if (lg(v) === lang){ const m = sim(v.text, l); if (m >= 0.6 && (!best || m > best.m)) best = { s, v, m }; }
    if (!best){ left++; continue; }
    used.add(best.s.fact); got.push({ s: best.s, at });
    overrides[best.s.fact] = l; meta[best.s.fact] = { marks: [], base: best.v.id, kept: true };
  }
  const r = newResume(model, { format: 'a4', lang, pageLimit: 0 }), byJob = new Map();
  for (const g of got.sort((a, b) => a.at - b.at)) if (g.s.job && !g.s.pos) (byJob.get(g.s.job) ?? byJob.set(g.s.job, []).get(g.s.job)).push(g);
  for (const sec of r.sections) if (Array.isArray(sec.work)){
    sec.work = sec.work.map(x => (typeof x === 'string' ? x : x.id)).filter(id => byJob.has(id)).sort((a, b) => byJob.get(a)[0].at - byJob.get(b)[0].at).map(id => ({ id, highlights: byJob.get(id).map(g => g.s.fact) }));
    if (!sec.work.length) sec.weight = 0;
  }
  r.picks = picks; r.overrides = overrides;
  if (Object.keys(meta).length) r.overrideMeta = meta;
  state.cur = r; state.openId = null;
  const company = doc.meta?.company ?? '', role = doc.meta?.role ?? '';
  return { ...saveNew(state, { name: nameFrom({ company, role }) || doc.name.replace(/\.[^.]+$/, ''), company, role, tagVersions: false }), picked, own: Object.keys(overrides).length, left };
}

// ---- dropping documents or their bytes: one guard for every path ----
// Checkpoints keep no bytes, so an original (a document with `embedded`) may go only when safety() says it is safe: in a saved file the person checked. The same holds for a copy a version a saved
// resume prints links back to (`origin.doc`) and for a copy the receipt on the screen depends on (`protect`). ctx: { checked, protect } (checked as safety() takes it). Returns the ids of `ids` that may not go.
export function dropGuard(state, ids, { checked = null, protect = [] } = {}){
  const vs = new Map(state.record.variants.map(v => [v.id, v]));      // every version a saved resume prints: the header, summary, titles, bullets and the items of other sections (a one-off text is no version)
  const used = new Set((state.resumes ?? []).flatMap(r => printedFactIds(state.record, r).filter(p => r.overrides?.[p.fact] === undefined).map(p => chooseVariant(state.record, p.fact, r).v?.id)).map(id => vs.get(id)?.origin?.doc).filter(Boolean));
  return ids.map(id => (state.documents ?? []).find(d => d.id === id)).filter(d => d && (d.embedded || protect.includes(d.id) || used.has(d.sha256.slice(0, 12))) && !safety(d, { checked }).safe).map(d => d.id);
}
const guarded = (state, ids, ctx) => { if (dropGuard(state, ids, ctx).length) throw keyed('i7.saveFirst'); };
// Remove from Library, and Remove these… (its documents): each refused unless its original is safe.
export function removeGuarded(state, ids, ctx){ guarded(state, ids, ctx); removeDocuments(state, ids); }
// Keep text only drops the original, so the same guard.
export function keepTextGuarded(state, id, ctx){ guarded(state, [id], ctx); keepTextOnly(state, id); }

// The true copies of a document: the formats of one document (its `of` chain), in the language of the one asked about (a copy with none is in its original's). Another language, another resume of one company and role, and a letter are not copies. Oldest first.
export function copiesOf(state, id){
  const docs = state.documents ?? [], byId = new Map(docs.map(d => [d.id, d])), root = d => { for (let n = 0; d.of && byId.has(d.of) && n < 20; n++) d = byId.get(d.of); return d; };
  const mine = byId.get(id), top = mine && root(mine), lang = d => d.meta?.lang || top.meta?.lang || '';      // a copy with no language is in its original's
  return top ? docs.filter(d => root(d) === top && (d.meta?.kind ?? d.kind) !== 'cover-letter' && lang(d) === lang(mine)).sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)) || (a.id < b.id ? -1 : 1)).map(d => d.id) : [];
}

// Remove duplicate copies: of the copies `ids`, the ticked ones in `keep` stay (the first when none of them is in `ids`), and the rest go by removeDocuments, except those dropGuard refuses. One copy that holds the
// bytes always stays: if the ones left are text only, the first with bytes is kept. Returns the ids removed (`dry`: that would be, and nothing is).
export function dropDuplicates(state, ids, keep = [], ctx = {}, dry = false){
  const docs = ids.map(id => (state.documents ?? []).find(d => d.id === id)).filter(Boolean), have = new Set(docs.map(d => d.id));
  const ticked = keep.filter(k => have.has(k)), stay = new Set(ticked.length ? ticked : docs.slice(0, 1).map(d => d.id)), refused = new Set(dropGuard(state, [...have], ctx));
  const gone = docs.filter(d => !stay.has(d.id) && !refused.has(d.id)).map(d => d.id);
  const left = docs.filter(d => !gone.includes(d.id));
  if (docs.some(d => d.embedded) && !left.some(d => d.embedded)){ const b = docs.find(d => d.embedded).id; gone.splice(gone.indexOf(b), 1); }
  if (gone.length && !dry) removeDocuments(state, gone);
  return gone;
}

// ---- the same resume twice: identical copies, and one resume saved once per language ----
const factsOf = (state, r) => new Set(printedFactIds(state.record, r).map(p => p.fact));
const printsKey = (state, r) => printedKey(r, bodyOf(state, r, {}));

// What merging `other` into `base` (two resumes in different single languages) would change: `drop` the lines only `other` prints, `add` the
// ones it lacks, `missing` the lines that print with no version in its language (they print in the base's), and `same` how many shared lines
// have the same version number in both. Null when they are not two single-language resumes.
// Two resumes that are one in two languages: `other` is in a language `base` lacks, and holds no language but its own and `base`'s (a copy made with Duplicate in another language keeps its original's).
const sameCo = (a, b) => !!(a.company ?? '').trim() && (a.company ?? '').trim().toLowerCase() === (b.company ?? '').trim().toLowerCase();
const langPair = (base, other) => !resumeLangs(base).includes(langOfR(other)) && resumeLangs(other).every(l => l === langOfR(other) || l === langOfR(base)) && (resumeLangs(other).length === 1 || other.parent === base.id);      // holding the base's language too: only a copy made from it with Duplicate
export function mergePlan(state, baseId, otherId){
  const base = savedOf(state, baseId), other = savedOf(state, otherId), m = state.record;
  if (!base || !other || base === other || !langPair(base, other)) return null;
  const A = factsOf(state, base), B = factsOf(state, other), L = langOfR(other);
  const shared = [...A].filter(f => B.has(f));
  const same = shared.filter(f => String(lineNumber(m, base, f)) === String(chooseVariant(m, f, other).v?.n)).length;
  const both = clone(base);      // the base with the other language added, as the merge leaves it
  switchLang(both, L, m); switchLang(both, langOfR(base), m);
  const missing = [...A].filter(f => { const v = versionIn(m, both, f, L); return !v || isDraft(v) || (v.lang ?? DEFAULT_LANG) !== L; }).length;
  return { drop: [...B].filter(f => !A.has(f)), add: [...A].filter(f => !B.has(f)), missing, shared: shared.length, same };
}


// What a resume prints in each of its languages, whichever one is open and whatever its look: switched to each language, with the look settings
// taken off, resolved (`body`, with its one-off texts), the version each printed line uses (`vers`) and each line's text (`text`). Null when it
// cannot be resolved (never the same as another).
const LOOK = ['theme', 'look', 'overlays', 'photo', 'portrait', 'design', 'exportMedium', 'medium', 'pageLimit'];
// what is neither look nor lines: the rest of the recipe that decides what lands where on the paper (the sections' order and on-state, the manual page
// layout, job order, the skills' arrangement, the headings…); a key the recipe gains later is part of it until it is listed here
const NOT_LAYOUT = new Set([...NOT_PRINTED, ...LOOK, 'format', 'picks', 'overrides', 'overrideMeta', 'held', 'inLine', 'lang', 'frozen']);
function bodiesOf(state, r){
  const out = {}, m = state.record;
  for (const l of resumeLangs(r)){
    const c = clone(r);
    if (langOfR(c) !== l) switchLang(c, l, m);
    for (const k of [...LOOK, 'format']) delete c[k];
    const body = bodyOf(state, c, null);
    if (!body) return null;
    const facts = [...new Set(printedFactIds(m, c).map(p => p.fact))], v = f => chooseVariant(m, f, c).v;
    out[l] = { body: JSON.stringify(canon(body)), vers: JSON.stringify(facts.map(f => [f, v(f)?.id ?? null])), text: Object.fromEntries(facts.map(f => [f, c.overrides?.[f] ?? v(f)?.text ?? ''])) };
  }
  return out;
}
const layoutOf = r => canon(Object.fromEntries(Object.entries(r).filter(([k, v]) => !NOT_LAYOUT.has(k) && v !== undefined)));
const diffKeys = (a, b) => Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
// 'same': the same lines, wordings, layout and look in every language; 'look': the same except the look (diff: which settings); 'layout': the same lines
// and wordings, another layout (diff: which parts, with the look settings that differ); 'close': the same lines and versions, the layout and look the
// same, but some lines are worded differently (a one-off text or a held line; `lines`: { lang, fact, label, a, b }). Null otherwise.
// `memo`: bodiesOf results by resume id, for a run over many pairs.
export function sameKind(state, a, b, memo = new Map()){
  const bo = r => (memo.has(r.id) ? memo.get(r.id) : (memo.set(r.id, bodiesOf(state, r)), memo.get(r.id)));
  const x = bo(a), y = bo(b);
  if (!x || !y) return null;
  const langs = [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
  if (!langs.every(l => x[l] && y[l])) return null;
  const look = r => ({ ...Object.fromEntries(LOOK.map(k => [k, r[k]]).filter(([, v]) => v !== undefined)), paper: langs.map(l => langPaper(r, l)) });
  const lookDiff = diffKeys(canon(look(a)), canon(look(b))), layoutDiff = diffKeys(layoutOf(a), layoutOf(b));
  if (langs.every(l => x[l].body === y[l].body)){
    if (layoutDiff.length) return { kind: 'layout', diff: [...layoutDiff, ...lookDiff] };
    return lookDiff.length ? { kind: 'look', diff: lookDiff } : { kind: 'same', diff: [] };
  }
  if (layoutDiff.length || lookDiff.length || !langs.every(l => x[l].vers === y[l].vers)) return null;
  const fx = new Map((m => m.facts ?? [])(state.record).map(f => [f.id, f])), lines = [];
  for (const l of langs) for (const f of Object.keys(x[l].text)) if (x[l].text[f] !== y[l].text[f]) lines.push({ lang: l, fact: f, label: fx.get(f)?.summary ?? fx.get(f)?.label ?? f, a: y[l].text[f], b: x[l].text[f] });
  return lines.length ? { kind: 'close', diff: [], lines } : null;
}
// Per saved resume id: { kind: 'same', of } (prints what an earlier one prints), or { kind: 'lang', of, lang } (the same lines as `of`, in another
// language: `of` is the English one, else the earlier). The note sits on the later / non-base row.
export function dupNotes(state, { ignored = [] } = {}){
  const out = new Map(), list = state.resumes ?? [], memo = new Map();
  if (!state.record) return out;
  const sets = list.map(r => factsOf(state, r));
  list.forEach((r, j) => {
    for (let i = 0; i < j; i++){      // the same resume twice, or the same lines in another look: first, so it wins over a language pair
      if (ignored.includes(pairKey(r.id, list[i].id))) continue;
      const k = sameKind(state, list[i], r, memo);
      if (k){ out.set(r.id, k.kind === 'same' ? { kind: 'same', of: list[i].id } : { kind: k.kind, of: list[i].id, diff: k.diff, ...(k.lines ? { lines: k.lines } : {}) }); return; }
    }
    for (let x = 0; x < list.length; x++){
      const o = list[x];
      if (ignored.includes(pairKey(r.id, o.id))) continue;
      const byContent = !(o.company ?? '').trim() && !(r.company ?? '').trim();      // neither has a company: matched by its lines alone
      if (x === j || !langPair(o, r) || !(byContent || sameCo(o, r))) continue;      // a resume for another company is not known to be the same resume
      if (!(langOfR(o) === DEFAULT_LANG || (langOfR(r) !== DEFAULT_LANG && x < j))) continue;      // the English one is the base; else the earlier
      const a = sets[x], b = sets[j], shared = [...a].filter(f => b.has(f));
      if (shared.length < 3 || shared.length < 0.85 * Math.max(a.size, b.size)) continue;
      const m = state.record, same = shared.filter(f => String(lineNumber(m, o, f)) === String(chooseVariant(m, f, r).v?.n)).length;
      if (same * 2 > shared.length){ out.set(r.id, { kind: 'lang', of: o.id, lang: langOfR(r), ...(byContent ? { byContent: true } : {}) }); break; }
    }
  });
  return out;
}

// One commit: `other` becomes a language of `base`, then it is removed. Its own picks (where its number differs from the line's, never a draft),
// one-off texts, paper and section headings come along; a skill group's heading does not.
export function mergeLang(state, baseId, otherId){
  const plan = mergePlan(state, baseId, otherId);
  if (!plan) throw new Error('these two resumes are not one resume in two languages');
  const m = state.record, i = state.resumes.findIndex(r => r.id === baseId), other = savedOf(state, otherId), L = langOfR(other), home = langOfR(state.resumes[i]);
  const r = clone(state.resumes[i]);
  switchLang(r, L, m);
  for (const f of factsOf(state, state.resumes[i])){
    const n = lineNumber(m, r, f), v = ownChoice(m, other.picks?.[f], f, L, n);
    if (v){ r.picks = { ...r.picks, [f]: v.id }; r.inLine = { ...r.inLine, [f]: n }; }
    if (other.overrides?.[f] !== undefined && r.overrides?.[f] === undefined){
      r.overrides = { ...r.overrides, [f]: other.overrides[f] };
      if (other.overrideMeta?.[f]) r.overrideMeta = { ...r.overrideMeta, [f]: other.overrideMeta[f] };
    }
  }
  for (const [k, text] of Object.entries(ownLabels(other))) if (!k.startsWith('~g:') && !ownLabels(r)[k]) { try { setLabel(m, r, k, L, text); } catch { /* a locked heading stays as it is */ } }
  if (other.format) r.format = other.format;
  switchLang(r, home, m);
  carrySnapshots(r, other);
  state.resumes[i] = { ...r, savedAt: today() };
  const wasOpen = state.openId;
  putAway(state, baseId, otherId, 'lang');
  if (state.frozen) delete state.frozen[otherId];
  deleteSaved(state, otherId);
  if (wasOpen === otherId || wasOpen === baseId){ state.openId = null; openSaved(state, baseId); }
  return plan;
}

// The language pairs worth asking about now (an identical pair only gets its row note, nor does a copy made with Duplicate from the other): noted by dupNotes, not dismissed, and with a resume that is new since `seen` (ids). `dismissed` holds pairKey()s.
export const pairKey = (a, b) => [a, b].sort().join('|');
export const dupAsks = (state, { seen = new Set(), dismissed = [] } = {}) =>
  [...dupNotes(state)].filter(([id, n]) => n.kind === 'lang' && !n.byContent && savedOf(state, id)?.parent !== n.of && savedOf(state, n.of)?.parent !== id && !dismissed.includes(pairKey(id, n.of)) && (!seen.has(id) || !seen.has(n.of))).map(([id, n]) => ({ ...n, id }));

// The proof that two saved resumes are the same, and what tells them apart: the fingerprint of what they print (the same for both), the lines,
// when each was last saved, whether one was made with Duplicate from the other (else it came in separately: another device, an import, the folder;
// a resume does not record which device wrote it), and whether the name or the company differs.
export function sameInfo(state, id, ofId){
  const a = savedOf(state, ofId), b = savedOf(state, id);
  if (!a || !b) return null;
  let h = 5381;
  for (const c of Object.values(bodiesOf(state, b) ?? {}).join('|')) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return { lines: factsOf(state, b).size, print: h.toString(16).padStart(8, '0'), saved: [a.savedAt, b.savedAt], byDuplicate: a.parent === b.id || b.parent === a.id,
    sameName: resumeLabel(a) === resumeLabel(b), sameCompany: (a.company ?? '').trim().toLowerCase() === (b.company ?? '').trim().toLowerCase() };
}

// The sent copies of `other` join `r`'s, each under an id of its own (two resumes can both hold an "s1"; a file keeps only the first of two).
function carrySnapshots(r, other){
  if (!other.snapshots?.length) return;
  const taken = new Set((r.snapshots ?? []).map(s => s.id));
  r.snapshots = [...(r.snapshots ?? []), ...clone(other.snapshots).map(s => { let id = s.id, n = 2; while (taken.has(id)) id = `${s.id}-${n++}`; taken.add(id); return { ...s, id }; })];
}

// One commit: `other` (it prints exactly what `base` prints) is folded into `base` and removed. Its sent copies move across; `keepOther` gives the
// base the other's name, company and role.
export function mergeSame(state, baseId, otherId, { keepOther = false, look = false, keeper = null } = {}){
  const idx = id => state.resumes.findIndex(r => r.id === id), base = savedOf(state, baseId), other = savedOf(state, otherId);
  const k = base && other && baseId !== otherId ? sameKind(state, base, other) : null;
  if (!k || ((k.kind === 'look' || k.kind === 'layout') && !look) || (k.kind === 'close' && !keeper)) throw new Error('these two resumes do not print the same');
  // the resume that stays is the one with fewer lines held as typed one-offs (the newer wordings are the ones that follow the career), the base on a tie;
  // a merge of two looks keeps the base, and with it its look
  const held = r => (r.held?.length ?? 0) + Object.keys(r.overrides ?? {}).length + Object.values(r.byLang ?? {}).reduce((n, x) => n + (x.held?.length ?? 0) + Object.keys(x.overrides ?? {}).length, 0);
  const swap = keeper ? keeper === 'other' : !look && held(other) < held(base), keepId = swap ? otherId : baseId, dropId = swap ? baseId : otherId;
  const r = clone(savedOf(state, keepId)), gone = savedOf(state, dropId), wasOpen = state.openId;
  putAway(state, keepId, dropId, look ? 'look' : 'same');
  const named = keepOther ? other : base;      // the name the person chose, whichever resume's content stays
  for (const f of ['name', 'company', 'role', 'forKind']){ if (named[f] !== undefined) r[f] = named[f]; else delete r[f]; }
  carrySnapshots(r, gone);
  state.resumes[idx(keepId)] = r;
  deleteSaved(state, dropId);
  if (wasOpen === dropId || wasOpen === keepId){ state.openId = null; openSaved(state, keepId); }
  return { kept: keepId, dropped: dropId };
}

// ---- what merging decided, kept in state.merged so it syncs like any list (merge.js, persist.js): a resume that went into another (kind 'away', with
// why and what it was closest to, restorable), and the pairs the person said no to ('ignore': different companies; 'later': Not now) ----
const decisionId = (kind, key) => `${kind} ${key}`;
export const pairsOf = (state, kind) => (state.merged ?? []).filter(e => e.kind === kind).map(e => e.pair);
export const awayOf = state => (state.merged ?? []).filter(e => e.kind === 'away');
export function decide(state, kind, key){
  const id = decisionId(kind, key);
  if ((state.merged ??= []).some(e => e.id === id)) return false;
  state.merged.push({ id, kind, pair: key });
  return true;
}
// the resume that is about to be removed by a merge goes on the list, in the merge's own commit
function putAway(state, baseId, otherId, why){
  const other = savedOf(state, otherId), base = savedOf(state, baseId);
  (state.merged ??= []).push({ id: `away ${otherId} ${Date.now().toString(36)}`, kind: 'away', resume: clone(other), ...(state.frozen?.[otherId] ? { frozen: clone(state.frozen[otherId]) } : {}),
    why, of: resumeLabel(base), ofId: baseId, lang: langOfR(other), at: today() });
}
// Puts an 'away' resume back as a resume of its own. The pair is no longer noted or asked about.
export function restoreAway(state, entryId){
  const e = awayOf(state).find(x => x.id === entryId);
  if (!e) throw new Error('nothing to restore');
  const r = clone(e.resume);
  r.id = uniqueId(state.resumes, r);
  (state.resumes ??= []).push(r);
  if (e.frozen) state.frozen = { ...(state.frozen ?? {}), [r.id]: clone(e.frozen) };
  state.merged = state.merged.filter(x => x.id !== entryId);
  tombstone(state.record, 'merged', entryId, e);
  decide(state, 'ignore', pairKey(r.id, e.ofId)); decide(state, 'later', pairKey(r.id, e.ofId));
  return r.id;
}
