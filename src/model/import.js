// Opens any file the app knows, identified by its contents, never its name. Pure: no DOM, no I/O.
// outsideEdits() finds JSON Resume body text edited in another tool; schema.js load() ignores those.

import { t, catalogue } from '../i18n/index.js';
import { detect, load, loadResume, dropProto, BODY_KEYS } from './schema.js';
import { defaultVariant, DEFAULT_LANG } from './resume.js';
import { addVersion, setDefault } from './record.js';
import * as B from './build.js';
import { adoptImported, addCertificate } from './career.js';
import { seedBank } from './skillbank.js';

const clone = x => structuredClone(x);

const KEEP = ['projects', 'volunteer', 'awards', 'references'];

// Copies every field `to` lacks from `from`, so what the app doesn't model survives the round
// trip. `skip`: fields the builder already read under another name.
function carry(to, from, skip = []){
  if (!to || !from || typeof from !== 'object') return to;
  for (const [k, v] of Object.entries(from)) if (to[k] === undefined && !skip.includes(k) && v !== undefined && v !== null) to[k] = clone(v);
  return to;
}

export function fromJsonResume(json, lang = DEFAULT_LANG){      // `lang`: the language the file's job texts are written in
  const b = json.basics ?? {};
  // the printed contact line reads "City, Region" and shows a profile when
  // there's no website; the record keeps the fields as they came
  const city = [b.location?.city, b.location?.region].filter(Boolean).join(', ');
  const m = B.blankRecord({ name: b.name ?? '', label: b.label ?? '', email: b.email ?? '', phone: b.phone ?? '',
    url: b.url ?? (b.profiles ?? [])[0]?.url ?? '', city, countryCode: b.location?.countryCode ?? '' });
  if (Array.isArray(b.profiles)) m.basics.profiles = clone(b.profiles);
  if (b.location && typeof b.location === 'object') m.basics.location = clone(b.location);
  else delete m.basics.location;
  if (b.url === undefined) delete m.basics.url;
  for (const k of ['email', 'phone', 'label']) if (b[k] === undefined && m.basics[k] === '') delete m.basics[k];
  carry(m.basics, b, ['summary', 'image']);
  let photo = 'none';
  if (typeof b.image === 'string' && b.image){
    if (/^data:image\//.test(b.image)){ m.basics.image = b.image; photo = 'embedded'; }
    else photo = 'linked';                               // never fetched: nothing leaves the browser
  }
  B.setSummary(m, b.summary);
  let claims = 0;
  for (const w of json.work ?? []){
    const id = B.addJob(m, { position: w.position ?? '', name: w.name ?? w.company ?? '', location: w.location ?? '',
      startDate: w.startDate ?? '', endDate: w.endDate ?? '', lang, bullets: [...(w.highlights ?? []), ...(!(w.highlights ?? []).length && w.summary ? [w.summary] : [])] });
    if (id){ const x = m.work.find(y => y.id === id); carry(x, w, ['company', 'highlights', 'id']); claims += x.highlights.length; }
  }
  const edu = (json.education ?? [])[0];
  if (edu){
    B.setEducation(m, { institution: edu.institution ?? '', studyType: edu.studyType ?? '', area: edu.area ?? '',
      startDate: edu.startDate, endDate: edu.endDate, score: edu.score ?? '' });
    carry(m.education?.[0], edu, ['id', 'display']);
  }
  // a skill with a name and no keywords is a word: those make one group of their own, last
  const kw = (json.skills ?? []).filter(x => (x?.keywords ?? []).length), bare = (json.skills ?? []).filter(x => !(x?.keywords ?? []).length && typeof x?.name === 'string' && x.name.trim());
  B.setSkills(m, [...kw.map(s => ({ name: s.name ?? 'Skills', keywords: s.keywords })), ...(bare.length ? [{ name: 'Skills', keywords: bare.map(x => x.name) }] : [])]);
  (m.skills ?? []).forEach((s, i) => carry(s, kw[i], ['id']));
  B.setLanguages(m, (json.languages ?? []).map(l => ({ language: l.language, fluency: l.fluency })));
  (m.languages ?? []).forEach((l, i) => carry(l, (json.languages ?? []).filter(x => x?.language)[i], ['id']));
  B.setInterests(m, json.interests ?? []);
  const pub = (json.publications ?? [])[0];
  if (pub){ B.setPublication(m, pub); carry(m.publications?.[0], pub, ['id', 'display']); }
  if (json.meta && typeof json.meta === 'object'){ const { version, lastModified, resumeBuilder, ...rest } = json.meta; if (Object.keys(rest).length) m.jsonMeta = clone(rest); }
  // sections the app doesn't draw ride along so the round trip to JSON Resume loses nothing
  for (const k of KEEP) if (Array.isArray(json[k]) && json[k].length) m[k] = clone(json[k]);
  adoptImported(m);
  for (const c of (json.certificates ?? []).filter(x => x && typeof x === 'object' && x.name)) { const id = addCertificate(m, c); carry(m.certificates.find(x => x.id === id), c, ['id']); }      // printed, like one added in Career
  seedBank(m);
  if ((json.education ?? []).length > 1) m.education.push(...clone(json.education.slice(1)));
  if ((json.publications ?? []).length > 1) m.publications.push(...clone(json.publications.slice(1)));
  const versions = m.variants.length;
  return {
    model: m,
    review: {
      rows: [[t('imp.name'), m.basics.name || '—'], [t('imp.jobs'), String(m.work.length)], [t('imp.claims'), String(claims)],
        [t('imp.versions'), String(versions)], [t('imp.education'), String((json.education ?? []).length)], [t('imp.skillGroups'), String((m.skills ?? []).length)],
        [t('imp.photo'), photo === 'embedded' ? t('imp.embedded') : photo === 'linked' ? t('imp.linked') : t('imp.none')]],
      notShown: [...KEEP.filter(k => k !== 'references' && (json[k] ?? []).length).map(k => t('imp.keptForExport', { k, n: json[k].length })),
        ...((json.education ?? []).length > 1 ? [t('imp.moreEducation', { n: json.education.length - 1 })] : []),
        ...((json.work ?? []).filter(w => !(w.highlights ?? []).length && !w.summary).map(w => t('imp.noHighlights', { name: w.name ?? t('imp.aJob') })))],
    },
  };
}

// The word lists src/parse/ reads a resume in `lang` by: the catalogue's section headings and its word for "present",
// and the platform's month names. The catalogue must be loaded (loadCatalogue); the parser adds its English lists.
// shortcut: the catalogues hold no job titles, schools or degrees, so those stay English; add them to a catalogue when a language needs them.
export function lexiconFor(lang){
  const cat = catalogue(lang) ?? {};
  const words = (...keys) => [...new Set(keys.map(k => cat[k]).filter(Boolean).map(s => s.toLowerCase()))];
  const sections = {
    work: words('doc.section.experience', 'doc.plain.work'), education: words('doc.section.education', 'doc.plain.education'),
    project: words('doc.section.projects', 'doc.plain.projects'), skills: words('doc.section.skills', 'doc.plain.skills'),
    summary: words('doc.section.summary', 'doc.plain.summary'), contact: words('ux6c.f.contact'),
  };
  const month = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' });
  return {
    sections,
    titleWords: [...new Set([...Object.values(sections).flat(), ...words('doc.section.awards', 'doc.plain.awards', 'doc.section.patent', 'doc.section.publication', 'doc.section.publications', 'doc.section.languages', 'doc.section.interests', 'doc.section.certificates', 'doc.section.volunteer', 'doc.section.references')])],
    months: Array.from({ length: 12 }, (_, m) => month.format(Date.UTC(2000, m, 15))),
    present: words('doc.present'),
  };
}

const workKey = (w, i) => (typeof w?.id === 'string' && w.id ? w.id : `@${i}`);
const text = (model, id) => defaultVariant(model, id, DEFAULT_LANG)?.text ?? '';

export function outsideEdits(file){
  if (detect(file) !== 'library') return [];
  const rb = file.meta.resumeBuilder;
  const { model } = load(file);
  const out = [];
  const bs = file.basics?.summary;
  if (rb.summary && typeof bs === 'string' && bs !== text(model, rb.summary)) out.push({ kind: 'version', fact: rb.summary, text: bs, was: text(model, rb.summary), where: 'Summary' });
  (file.work ?? []).forEach((w, i) => {
    const ids = rb.highlights?.[workKey(w, i)] ?? [];
    const texts = Array.isArray(w.highlights) ? w.highlights : [];
    const job = model.work?.[i];
    texts.forEach((t, j) => {
      if (typeof t !== 'string' || !t.trim()) return;
      const id = ids[j];
      if (id && t !== text(model, id)){
        // a reorder is not an edit: only count it if no other claim of the job says it
        if (ids.some(x => text(model, x) === t)) return;
        out.push({ kind: 'version', fact: id, text: t, was: text(model, id), where: w.name ?? workKey(w, i) });
      } else if (!id && job) out.push({ kind: 'claim', work: job.id, text: t, where: w.name ?? job.id });
    });
  });
  return out;
}

export function applyOutsideEdits(model, edits){
  let n = 0;
  for (const e of edits){
    if (e.kind === 'version'){
      const from = defaultVariant(model, e.fact, DEFAULT_LANG);
      if (!from || from.text === e.text) continue;
      const v = addVersion(model, e.fact, { text: e.text, lang: DEFAULT_LANG, from: from.id, as: 'major' });
      setDefault(model, v.id);              // the body showed it as the record's text
      n++;
    } else if (e.kind === 'claim'){
      if (B.addBullet(model, e.work, e.text)) n++;
    }
  }
  return n;
}

// What was pasted, or the first JSON code block in it when a whole chat reply was copied (prose and ``` fences around it).
export const pastedJson = text => (/^\s*[{[]/.test(text) ? text : text.match(/```[a-z]*[ \t]*\r?\n(\s*[{[][\s\S]*?)\r?\n[ \t]*```/i)?.[1] ?? text);

// The one door. A file that is JSON but not shaped as a record expects (a damaged one: a list holding null, a number where a list goes) is an error result like any other, not an exception.
export function readImport(text, name = 'file'){
  try { return read(text, name); }
  catch (e){ return { kind: 'error', file: name, message: e?.key ? e.message : t('imp.unknown') }; }
}
function read(text, name){
  let json;
  try { json = dropProto(JSON.parse(text)); }
  catch (e){ return { kind: 'error', file: name, message: t('imp.notJson', { msg: e.message }) }; }
  const kind = detect(json);
  if (kind === 'library' || kind === 'library-v3'){
    const { model, warnings } = load(json);
    const outside = kind === 'library' ? outsideEdits(json) : [];
    const langs = [...new Set((model.variants ?? []).map(v => v.lang ?? 'en'))];
    return { kind: 'library', file: name, json, model, warnings, outside,
      review: { rows: [[t('imp.name'), model.basics?.name || '—'], [t('imp.jobs'), String((model.work ?? []).length)],
        ['Claims', String((model.facts ?? []).length)], ['Versions', String((model.variants ?? []).length)], ['Languages', langs.join(', ')],
        ...(kind === 'library-v3' ? [['Format', `${json.schema}, migrated on open`]] : []),
        ...(outside.length ? [['Edited outside BrewCV', `${outside.length} text${outside.length === 1 ? '' : 's'}`]] : [])],
        notShown: [] } };
  }
  if (kind === 'backup'){
    const { model } = load(json.record);
    // the one file is also a JSON Resume file inside: an edit made to its body text in another tool counts
    const outside = outsideEdits(json.record);
    return { kind: 'backup', file: name, json, model, outside,
      review: { rows: [[t('imp.name'), model.basics?.name || '—'], [t('imp.savedResumes'), String((json.resumes ?? []).length)],
        [t('imp.checkpoints'), String((json.checkpoints ?? []).length)], [t('imp.saved'), String(json.saved ?? '').slice(0, 10)],
        ...(outside.length ? [['Edited outside BrewCV', `${outside.length} text${outside.length === 1 ? '' : 's'}`]] : [])], notShown: [] } };
  }
  if (kind === 'resume' || kind === 'recipe-v3'){
    const got = loadResume(json);
    return { kind: 'resume', file: name, json, recipe: got.recipe, frozen: got.frozen,
      review: { rows: [[t('imp.resume'), [got.recipe.company, got.recipe.role].filter(Boolean).join(' — ') || got.recipe.title || got.recipe.application || name],
        [t('imp.picks'), String(Object.keys(got.recipe.picks ?? {}).length)]], notShown: [] } };
  }
  if (kind === 'theme') return { kind: 'theme', file: name, json, review: { rows: [[t('imp.theme'), json.name ?? name]], notShown: [] } };
  if (kind === 'jsonresume'){
    const got = fromJsonResume(json);
    return { kind: 'jsonresume', file: name, json, ...got };
  }
  return { kind: 'error', file: name, message: t('imp.unknown') };
}

export function picksMatched(model, recipe){
  const vs = new Set((model.variants ?? []).map(v => v.id));
  const all = Object.values(recipe.picks ?? {});
  return { matched: all.filter(v => vs.has(v)).length, total: all.length };
}

export { BODY_KEYS };
