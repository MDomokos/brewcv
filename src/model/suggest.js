// Live review suggestions (src/ui/live.js): what a suggester is sent, and what their edits become on the host. Pure: no DOM.

import { wordDiff, addVersion } from './record.js';
import { printedFacts, chooseVariant, pickVersion, setBulletOn, moveBullet, setOverride } from './resume.js';
import { openSaved } from './resumes.js';

const clone = x => structuredClone(x);
const jobsOf = r => new Set((r.sections ?? []).flatMap(s => s.work ?? []).map(w => (typeof w === 'string' ? w : w.id)));

// The state a suggester gets: the shared resumes and the career they draw on. The jobs none of them prints go, with their lines;
// the Library, history and the other resumes never leave. The open resume stays open if it is shared, else the first shared one.
export function scoped(state, ids){
  const resumes = (state.resumes ?? []).filter(r => ids.includes(r.id));
  if (!resumes.length) throw new Error('nothing shared');
  const keep = new Set(resumes.flatMap(r => [...jobsOf(r)]));
  const rec = clone(state.record);
  const goneJobs = (rec.work ?? []).filter(w => !keep.has(w.id));
  const goneFacts = new Set((rec.facts ?? []).filter(f => f.work && !keep.has(f.work)).map(f => f.id));
  for (const w of goneJobs) for (const k of ['position', 'meta']) if (w.display?.[k]) goneFacts.add(w.display[k]);
  const goneVars = new Set((rec.facts ?? []).filter(f => goneFacts.has(f.id)).flatMap(f => f.variants ?? []));
  rec.work = (rec.work ?? []).filter(w => keep.has(w.id));
  rec.facts = (rec.facts ?? []).filter(f => !goneFacts.has(f.id));
  rec.variants = (rec.variants ?? []).filter(v => !goneVars.has(v.id));
  // the record's own order of a section's jobs, which a resume without one of its own prints
  const gone = new Set(goneJobs.map(w => w.id));
  for (const sec of rec.sections ?? []) if (Array.isArray(sec.content?.work)) sec.content.work = sec.content.work.filter(w => !gone.has(typeof w === 'string' ? w : w.id));
  const open = resumes.find(r => r.id === state.openId) ?? resumes[0];
  return {
    record: rec, resumes: clone(resumes), cur: clone(open), openId: open.id,
    frozen: Object.fromEntries(resumes.filter(r => state.frozen?.[r.id]).map(r => [r.id, clone(state.frozen[r.id])])),
    documents: [], rounds: [], imports: [], merged: [],
  };
}

// ---- suggestions ----
// A suggester sends what their copy of a resume prints, not its recipe: the summary and each job's lines in order, each line a version
// (vid) or their own words (text). The host checks every part against its own record (readSuggestion), lists the difference from the
// resume as it was sent (changesOf) and takes one change at a time (applyChange), each one undo step.

const isLocal = id => String(id).startsWith('~');      // a line only on this resume (resume.js localLines)
const own = (o, k) => o && typeof o === 'object' && Object.hasOwn(o, k);
const variantsOf = record => new Map((record.variants ?? []).map(v => [v.id, v]));

// What a resume prints, line by line: { summary: line | null, jobs: { [job]: [line] } }, a line { fact, vid } or { fact, text }.
export function linesOf(record, recipe){
  const p = printedFacts(record, recipe);
  const line = fact => own(recipe.overrides, fact) ? { fact, text: String(recipe.overrides[fact]) } : { fact, vid: chooseVariant(record, fact, recipe).v?.id ?? null };
  return { summary: p.summary ? line(p.summary.fact) : null, jobs: Object.fromEntries(p.work.map(w => [w.job, w.highlights.map(x => line(x.fact))])) };
}

// The suggester's message: what their copy prints, and their comments ([{ id, on: fact | null, text }]).
export const suggestionOf = (record, scratch, comments = []) => ({ type: 'suggest', resumeId: scratch.id, lines: linesOf(record, scratch), comments });

// The trust boundary: what may be taken from a suggester's message about `base` (the shared resume as it is on the host). Every line must
// be one of that resume's (its summary, a bullet of one of its jobs, or a line only on it) with a version of that line in the resume's
// language or words of its own within maxText; no line twice; comments within maxComment and maxComments. What fails is dropped and
// counted, never thrown: { theirs: { summary, jobs }, comments, dropped }.
export function readSuggestion(record, base, msg, { maxText = 2000, maxComment = 1000, maxComments = 200, maxLines = 200 } = {}){
  let dropped = 0;
  const B = linesOf(record, base), vars = variantsOf(record), lang = base.lang ?? 'en';
  const facts = new Map((record.facts ?? []).map(f => [f.id, f])), jobs = new Map((record.work ?? []).map(w => [w.id, w]));
  const lines = own(msg, 'lines') && msg.lines && typeof msg.lines === 'object' ? msg.lines : {};
  const words = t => typeof t === 'string' && t.trim() && t.length <= maxText;
  const versionOk = (fact, vid) => typeof vid === 'string' && vars.get(vid)?.lang === lang && !!facts.get(fact)?.variants?.includes(vid);
  const lineOk = (l, fact) => l && typeof l === 'object' && l.fact === fact && (own(l, 'vid') ? versionOk(fact, l.vid) : own(l, 'text') && words(l.text));
  const clean = l => (own(l, 'vid') ? { fact: l.fact, vid: l.vid } : { fact: l.fact, text: String(l.text).replace(/\s+/g, ' ').trim() });
  let summary = B.summary;
  if (own(lines, 'summary') && lines.summary != null){
    if (B.summary && lineOk(lines.summary, B.summary.fact)) summary = clean(lines.summary); else dropped++;
  }
  const out = {};
  const theirJobs = own(lines, 'jobs') && lines.jobs && typeof lines.jobs === 'object' ? lines.jobs : {};
  for (const k of Object.keys(theirJobs)) if (!own(B.jobs, k)) dropped++;      // a job the resume does not print
  for (const [job, mine] of Object.entries(B.jobs)){
    const got = own(theirJobs, job) ? theirJobs[job] : null;
    if (!Array.isArray(got)){ if (got != null) dropped++; out[job] = mine; continue; }
    const localHere = new Set(mine.filter(l => isLocal(l.fact)).map(l => l.fact));
    const ofJob = f => typeof f === 'string' && (localHere.has(f) || (!isLocal(f) && (facts.get(f)?.work === job || !!jobs.get(job)?.highlights?.includes(f))));
    const seen = new Set();
    out[job] = [];
    const shared = new Map(mine.map(l => [l.fact, l]));
    for (const l of got.slice(0, maxLines)){
      const fact = l && typeof l === 'object' ? l.fact : null;
      if (ofJob(fact) && !seen.has(fact) && lineOk(l, fact)){ seen.add(fact); out[job].push(clean(l)); continue; }
      dropped++;
      // a bad line the resume prints stays as shared, where the suggester put it, so it does not read as switched off
      if (shared.has(fact) && !seen.has(fact)){ seen.add(fact); out[job].push(shared.get(fact)); }
    }
    dropped += Math.max(0, got.length - maxLines);
  }
  const printed = new Set([summary?.fact, ...Object.values(out).flat().map(l => l.fact), ...Object.values(B.jobs).flat().map(l => l.fact)].filter(Boolean));
  const comments = [];
  const cs = own(msg, 'comments') && Array.isArray(msg.comments) ? msg.comments : [];
  for (const c of cs.slice(0, maxComments)){
    const okc = c && typeof c === 'object' && typeof c.id === 'string' && c.id.length <= 40 && typeof c.text === 'string' && c.text.trim() && c.text.length <= maxComment
      && (c.on == null || printed.has(c.on));
    if (okc) comments.push({ id: c.id, on: c.on ?? null, text: c.text.trim() }); else dropped++;
  }
  dropped += Math.max(0, cs.length - maxComments);
  return { theirs: { summary, jobs: out }, comments, dropped };
}

// A word difference to read at a glance: the changed words, with at most `ctx` unchanged words at each side; '…' where words were left out.
export function trimDiff(ops, ctx = 4){
  const out = [];
  const chunks = s => s.split(/(?<=\s)(?=\S)/);      // a word with the space after it
  ops.forEach((o, i) => {
    if (o.op !== '='){ out.push(o); return; }
    const w = chunks(o.text), first = i === 0, last = i === ops.length - 1;
    if (w.length <= (first || last ? ctx : 2 * ctx)){ out.push(o); return; }
    if (!first) out.push({ op: '=', text: w.slice(0, ctx).join('') });
    out.push({ op: '…' });
    if (!last) out.push({ op: '=', text: w.slice(-ctx).join('') });
  });
  return out;
}

// What `theirs` (readSuggestion's) changes in `base`, against the host's record. Each change: { id, kind, fact, job, before, after, diff,
// comment, since } and, by kind: swap { vid, from, to } (version numbers), wording { text }, on { vid | text, next } (the line it goes
// before), off, order { order (the job's lines as the suggester prints them), moves [{ fact, text, from, to }] (the lines both print that
// moved) }, note (a comment on no change).
// Ids are stable while the change stays the same kind, so a list can be redrawn as the suggester goes on.
export function changesOf(record, base, theirs, comments = []){
  const B = linesOf(record, base), vars = variantsOf(record);
  const text = l => (l ? (own(l, 'text') ? l.text : vars.get(l.vid)?.text ?? '') : '');
  const num = vid => vars.get(vid)?.n ?? null;
  const left = [...comments];
  const take = fact => { const i = left.findIndex(c => c.on === fact); return i < 0 ? '' : left.splice(i, 1)[0].text; };
  const out = [];
  const put = c => out.push({ comment: c.fact ? take(c.fact) : '', since: false, ...c });
  const reworded = (b, t, job) => {
    if (text(b) === text(t)) return;
    const base = { fact: t.fact, job, before: text(b), after: text(t), diff: trimDiff(wordDiff(text(b), text(t))) };
    if (own(t, 'vid')) put({ id: `swap:${t.fact}`, kind: 'swap', vid: t.vid, from: own(b, 'vid') ? num(b.vid) : null, to: num(t.vid), ...base });
    else put({ id: `wording:${t.fact}`, kind: 'wording', text: t.text, ...base });
  };
  if (B.summary && theirs.summary) reworded(B.summary, theirs.summary, null);
  for (const [job, bl] of Object.entries(B.jobs)){
    const tl = theirs.jobs?.[job] ?? bl;
    const inB = new Map(bl.map(l => [l.fact, l])), inT = new Map(tl.map(l => [l.fact, l]));
    tl.forEach((t, i) => {
      const b = inB.get(t.fact);
      if (b) return reworded(b, t, job);
      const next = tl.slice(i + 1).find(x => inB.has(x.fact))?.fact ?? null;
      put({ id: `on:${t.fact}`, kind: 'on', fact: t.fact, job, ...(own(t, 'vid') ? { vid: t.vid } : { text: t.text }), next, before: '', after: text(t), diff: [{ op: '+', text: text(t) }] });
    });
    for (const b of bl) if (!inT.has(b.fact)) put({ id: `off:${b.fact}`, kind: 'off', fact: b.fact, job, before: text(b), after: '', diff: [{ op: '-', text: text(b) }] });
    const bo = bl.filter(l => inT.has(l.fact)).map(l => l.fact), to = tl.filter(l => inB.has(l.fact)).map(l => l.fact);
    if (bo.join('\n') !== to.join('\n')){
      const moves = to.map((f, i) => ({ fact: f, text: text(inT.get(f)), from: bo.indexOf(f), to: i })).filter(m => m.from !== m.to);
      put({ id: `order:${job}`, kind: 'order', fact: null, job, order: tl.map(l => l.fact), moves, before: bo.map(f => text(inB.get(f))), after: to.map(f => text(inT.get(f))), diff: [] });
    }
  }
  for (const c of left) out.push({ id: `note:${c.id}`, kind: 'note', fact: c.on, job: null, before: '', after: '', diff: [], comment: c.text, since: false });
  return out;
}

// since: the host's resume now (hostNow) differs from `base` where the change lands, so taking it replaces the host's own change.
export function markSince(record, base, hostNow, changes){
  const B = linesOf(record, base), N = linesOf(record, hostNow);
  const find = (L, fact) => (L.summary?.fact === fact ? L.summary : Object.values(L.jobs).flat().find(l => l.fact === fact) ?? null);
  const key = l => (l ? JSON.stringify(l) : '');
  const orderOf = (L, job, keep) => (L.jobs[job] ?? []).map(l => l.fact).filter(f => keep.includes(f)).join('\n');
  return changes.map(c => ({ ...c, since: c.kind === 'order' ? orderOf(B, c.job, c.order) !== orderOf(N, c.job, c.order)
    : c.fact && c.kind !== 'note' ? key(find(B, c.fact)) !== key(find(N, c.fact)) : false }));
}

// Takes one change into a store.commit draft: the resume it is about is opened, new words become a version of the line (never the
// default) with a source naming who suggested it, or a line only on this resume gets them as its own text. Returns nothing: a value
// returned from a store.commit callback would become the state. `own`: the suggester's side, putting their changes back on a new base:
// new words stay their own text on the line.
export function applyChange(d, change, { resumeId, by, date, own = false }){
  if (d.openId !== resumeId) openSaved(d, resumeId);
  const m = d.record, r = d.cur, lang = r.lang ?? 'en';
  const words = (fact, text) => {
    if (own || isLocal(fact)) return setOverride(m, r, fact, text);
    const v = addVersion(m, fact, { text, lang, source: `Suggested by ${by} in a live review, ${date}` });
    pickVersion(m, r, fact, v.id);
  };
  if (change.kind === 'swap') pickVersion(m, r, change.fact, change.vid);
  else if (change.kind === 'wording') words(change.fact, change.text);
  else if (change.kind === 'off') setBulletOn(m, r, change.fact, false);
  else if (change.kind === 'on'){
    setBulletOn(m, r, change.fact, true);
    if (change.next) moveBullet(m, r, change.fact, change.next);
    if (change.vid) pickVersion(m, r, change.fact, change.vid); else if (change.text) words(change.fact, change.text);
  } else if (change.kind === 'order'){
    // the job's printed lines in the suggester's order, each placed before the next; a line the host does not print is skipped
    const here = new Set((linesOf(m, r).jobs[change.job] ?? []).map(l => l.fact));
    const o = change.order.filter(f => here.has(f));
    for (let i = o.length - 2; i >= 0; i--) moveBullet(m, r, o[i], o[i + 1]);
  }
}
