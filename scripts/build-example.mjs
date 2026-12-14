#!/usr/bin/env node
// node scripts/build-example.mjs [data/example.json]
// Builds the fictional example career (resume-data/4) and its saved resumes into
// data/. Every name, number, link and company in it is invented.
// Hungarian is incomplete on purpose: the missing-translation features are tested on it.

import fs from 'node:fs';
import path from 'node:path';
import { author, cps } from './lib/authoring.mjs';
import { migrate, save, serialize, saveResume, resumeFileName } from '../src/model/schema.js';
import { seedBank } from '../src/model/skillbank.js';
import { validate } from '../checks/lib/validate.mjs';
import { fmtMonth } from '../src/model/build.js';
import { LANGS, load, loadResume } from '../src/model/schema.js';
import crypto from 'node:crypto';
import * as RS from '../src/model/resumes.js';
import * as DOC from '../src/model/documents.js';
import { readFile, metaOf } from '../src/model/intake.js';
import { newResume } from '../src/model/resume.js';
import { loadCatalogue } from '../src/i18n/index.js';
import { pdf } from '../checks/lib/pdf.mjs';
import { zip } from '../checks/lib/zip.mjs';

const OUT = process.argv[2] ?? 'data/example.json';
const DIR = path.dirname(OUT);
const RESUMES = path.join(DIR, 'example-resumes');

const SEP = '  ·  ', RUN_SEP = ' · ', TITLE_SEP = '  ';
const ALL = ['us-letter', 'a4', 'a4-hu'];

// builder. A version is [n, text, tags, lang?, extra?]; ids are <fact>-v<n>[-lang].
const facts = [], variants = [];
const vid = (fact, n, lang) => `${fact}-v${n.replace('.', '-')}${lang && lang !== 'en' ? `-${lang}` : ''}`;
function fact(id, def, versions){
  const made = [];
  const order = v => [(v[3] ?? 'en') === 'en' ? 0 : 1, ...v[0].split('.').map(Number)];
  const sorted = [...versions].sort((a, b) => {
    const x = order(a), y = order(b);
    for (let i = 0; i < 3; i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
    return 0;
  });
  for (const [n, src, own = [], lang = 'en', extra = {}] of sorted){
    const tags = own.length ? own : def.tags ?? [];
    const { text, marks, links } = author(src);
    const v = { id: vid(id, n, lang), n, lang, text, marks, links, tags,
      seenIn: extra.seenIn ?? [], metrics: { chars: cps(text), measured: {} } };
    if (extra.separator) v.separator = extra.separator;
    if (extra.note) v.note = extra.note;
    variants.push(v);
    made.push(v.id);
  }
  facts.push({ id, ...(def.work ? { work: def.work } : {}), axis: def.axis ?? 'density',
    ...(def.term ? { term: def.term } : {}), ...(def.label ? { label: def.label } : {}),
    ...(def.archived ? { archived: true } : {}), summary: def.summary, variants: made });
}
// Written once in English, listed in record.same, printed in every language.
const same = (text, tags = [], extra = {}) => [['1', text, tags, 'en', extra]];

// header
fact('name', { summary: 'Full name' }, same('Dana Okonkwo', ['identity']));
fact('tagline', { summary: 'Discipline line for the gutter' }, [
  ['1', 'Mechanical &\nDesign Engineer', ['identity']],
  ['1', 'Gépész- és\ntervezőmérnök', ['identity'], 'hu'],
]);
const EMAIL = '{{dana@example.org|mailto:dana@example.org}}', PHONE = '+351 900 000 000', SITE = '{{danaokonkwo.example|https://danaokonkwo.example}}';
fact('contact', { summary: 'Contact block and work-rights line', axis: 'market' }, [
  ['1', `Lisbon, Portugal${SEP}${EMAIL}${SEP}${PHONE}\n${SITE}${SEP}EU citizen, no sponsorship`, ['identity', 'work-rights'], 'en', { separator: SEP, seenIn: ['us-letter'] }],
  ['2', `Lisbon, Portugal${SEP}${EMAIL}${SEP}${PHONE}\n${SITE}${SEP}Portuguese citizen, no permit needed in the EU`, ['identity', 'work-rights'], 'en', { separator: SEP, seenIn: ['a4'] }],
  ['1', `Lisszabon, Portugália${SEP}${EMAIL}${SEP}${PHONE}\n${SITE}${SEP}EU-állampolgár, munkavállalási engedély nem kell`, ['identity', 'work-rights'], 'hu', { separator: SEP }],
]);

// summary
fact('summary', { summary: 'Positioning line' }, [
  ['1', 'Mechanical engineer working on single-use medical devices from first sketch to tooling release; [[EU patent holder]]. Spent three years on the clean-room side of a contract manufacturer before moving into design.', ['Medical devices']],
  ['2', 'Mechanical engineer on single-use medical devices, from sketch to tooling release; [[EU patent holder]].', ['Hardware design']],
  ['2.1', 'Mechanical engineer on single-use medical devices, sketch to tooling; co-inventor on an EU patent.', ['hardware']],
  ['3', 'Design engineer who started on the factory floor: three years running clean-room lines, then five designing the parts that run on them.', ['Manufacturing engineering']],
  ['4', 'Engineer who builds things to test them: ran a seven-machine prototyping lab, now designs and verifies medical hardware.', ['Prototyping']],
  ['1', 'Gépészmérnök: egyszer használatos orvostechnikai eszközök az első vázlattól a szerszámkiadásig; [[EU-szabadalom társfeltalálója]].', ['Hardware design'], 'hu'],
  ['2', 'Gyártásból jött tervezőmérnök: három év tisztatéri gyártósoron, utána öt év az ott gyártott alkatrészek tervezésével.', ['Manufacturing engineering'], 'hu'],
]);

// jobs
const JOBS = [
  { id: 'hydra', position: ['Design Engineer', 'Tervezőmérnök'], name: 'Hydra Medical', location: ['Lisbon, Portugal', 'Lisszabon'],
    start: '2023-03', end: null, meta: ['Hydra Medical · Mar 2023 – Present · Lisbon', 'Hydra Medical · 2023. márc. – jelenleg · Lisszabon'] },
  { id: 'poly', position: ['Prototyping Technician', 'Prototípus-technikus'], name: 'Polytechnic Prototyping Lab', location: ['Porto, Portugal', 'Porto'],
    start: '2021-09', end: '2023-02', meta: ['Polytechnic Prototyping Lab · Sep 2021 – Feb 2023 · Porto', 'Polytechnic Prototyping Lab · 2021. szept. – 2023. febr. · Porto'] },
  { id: 'free', position: ['Freelance CAD Designer', 'Szabadúszó CAD-tervező'], name: 'Self-employed', location: ['Remote', 'Távmunka'],
    start: '2021-01', end: '2021-08', meta: ['Self-employed · Jan 2021 – Aug 2021 · Remote', 'Egyéni vállalkozó · 2021. jan. – 2021. aug. · Távmunka'] },
  { id: 'medisure', position: ['Clean-room Technician', 'Tisztatéri technikus'], name: 'Medisure Contract Manufacturing', location: ['Porto, Portugal', 'Porto'],
    start: '2018-06', end: '2020-12', meta: ['Medisure Contract Manufacturing · Jun 2018 – Dec 2020 · Porto', 'Medisure Contract Manufacturing · 2018. jún. – 2020. dec. · Porto'] },
  { id: 'atelier', position: ['Design Intern', 'Tervezőgyakornok'], name: 'Atelier Norte', location: ['Porto, Portugal', 'Porto'],
    start: '2017-06', end: '2017-09', meta: ['Atelier Norte · Jun 2017 – Sep 2017 · Porto', 'Atelier Norte · 2017. jún. – 2017. szept. · Porto'] },
];
for (const j of JOBS){
  fact(`${j.id}-position`, { work: j.id, summary: 'Job title', tags: ['work-history'] }, [['1', j.position[0]], ['1', j.position[1], [], 'hu']]);
  fact(`${j.id}-meta`, { work: j.id, summary: 'Employer, dates and location', tags: ['work-history'] }, [['1', j.meta[0]], ['1', j.meta[1], [], 'hu']]);
}

const BULLETS = {
  hydra: [
    ['hydra-inhaler', 'Led the dose-counter redesign, 400,000 units a year', [
      ['1', 'Led the dose-counter redesign on an inhaler running [[400,000 units a year]]; cut the part count from nine to five.', ['hardware', 'cad']],
      ['2', 'Led the dose-counter redesign on an inhaler running [[400,000 units a year]], cutting the part count from nine to five and taking two weeks out of the tooling schedule.', ['Hardware design', 'manufacturing', 'leadership']],
      ['2.1', 'Led the dose-counter redesign on a [[400,000-unit-a-year]] inhaler: nine parts down to five, two weeks off the tooling schedule.', ['hardware']],
      ['2.2', 'Led the dose-counter redesign on an inhaler running [[400,000 units a year]], cutting nine parts to five and two weeks from tooling.', ['Manufacturing engineering']],
      ['3', 'Redesigned the dose counter of a high-volume inhaler ([[400,000 units a year]]) with five parts instead of nine.', ['Medical devices']],
      ['1', 'Vezettem egy [[évi 400 000 darabos]] inhalátor adagszámlálójának újratervezését; az alkatrészek számát kilencről ötre csökkentettem.', ['Hardware design'], 'hu'],
      ['2', '[[Évi 400 000 darabos]] inhalátor adagszámlálójának újratervezése: kilenc helyett öt alkatrész, két héttel rövidebb szerszámozás.', ['Manufacturing engineering'], 'hu'],
    ]],
    ['hydra-testing', 'Built the drop and cycle testing rig', [
      ['1', 'Built the drop and cycle test rig the team now uses for design verification, and wrote the test protocols that go with it.', ['prototyping', 'Medical devices', 'Prototyping']],
      ['1.1', 'Built the team’s drop and cycle test rig and wrote its verification protocols.', ['Hardware design']],
      ['2', 'Built the drop and cycle test rig used for design verification, wrote the test protocols, and qualified the moulding suppliers behind them.', ['prototyping', 'manufacturing']],
      ['1', 'Megépítettem az ejtő- és ciklusvizsgáló berendezést, amelyet a csapat a tervezés verifikálására használ, és megírtam a vizsgálati protokollokat.', ['Hardware design'], 'hu'],
    ]],
    ['hydra-suppliers', 'Qualified suppliers in two countries', [
      ['1', 'Qualified two moulding suppliers, one in Portugal and one in Poland, and ran the first-article inspections.', ['manufacturing', 'Hardware design', 'Manufacturing engineering']],
      ['2', 'Qualified moulding suppliers in Portugal and Poland, including first-article inspection and the PPAP paperwork.', ['Medical devices']],
      ['1', 'Két fröccsöntő beszállítót minősítettem (Portugália, Lengyelország), és lefolytattam az első darabos ellenőrzéseket.', ['Manufacturing engineering'], 'hu'],
    ]],
    ['hydra-dfm', 'Ran DFM reviews with the toolmaker', [
      ['1', 'Ran the weekly DFM reviews with the toolmaker through three rounds of T1 samples, closing 41 of 44 issues before tooling release.', ['manufacturing', 'Hardware design', 'Manufacturing engineering']],
      ['1.1', 'Ran DFM reviews with the toolmaker through three T1 rounds; 41 of 44 issues closed.', ['manufacturing']],
      ['1', 'Heti DFM-egyeztetéseket vezettem a szerszámkészítővel három T1-mintakörön át; 44 hibából 41-et zártunk le szerszámkiadás előtt.', ['Manufacturing engineering'], 'hu'],
    ]],
    ['hydra-tolerance', 'Built the tolerance stack for the counter', [
      ['1', 'Built the tolerance stack for the counter mechanism and caught a 0.3 mm interference before the first tool was cut.', ['cad', 'Hardware design', 'Medical devices']],
    ]],
    ['hydra-dhf', 'Kept the design history file', [
      ['1', 'Kept the design history file for the counter: 140 controlled documents through two design reviews.', ['documentation', 'Medical devices']],
    ]],
    ['hydra-human', 'Ran formative usability studies with patients', [
      ['1', 'Ran three rounds of formative usability testing with 14 asthma patients and changed the counter window after the second.', ['Medical devices', 'ux']],
      ['2', 'Planned and ran formative usability studies (14 patients, three rounds) under IEC 62366, and fed the findings into the design history file.', ['Medical devices', 'documentation']],
      ['1', 'Három kör formatív használhatósági vizsgálatot végeztem 14 asztmás beteggel; a második után átterveztük a számlálóablakot.', ['Medical devices'], 'hu'],
    ]],
  ],
  poly: [
    ['poly-shop', 'Ran a seven-machine prototyping shop', [
      ['1', 'Ran a [[seven-machine prototyping shop]]: four FDM printers, a resin printer, a benchtop mill and a laser cutter.', ['fabrication', 'Prototyping']],
      ['2', 'Ran a [[seven-machine prototyping shop]] — four FDM printers, a resin printer, a benchtop mill and a laser cutter — including the calibration and the repair log.', ['fabrication', 'Hardware design']],
      ['1', '[[Hét gépes prototípus-műhelyt]] vezettem: négy FDM-nyomtató, egy gyantanyomtató, egy asztali maró és egy lézervágó.', ['fabrication'], 'hu'],
    ]],
    ['poly-teaching', 'Taught the machine-safety induction', [
      ['1', 'Taught the machine-safety induction to about 120 students a year and wrote the handbook for it.', ['teaching', 'Prototyping']],
      ['2', 'Trained about 120 students a year on the lab machines and wrote the safety handbook still in use.', ['teaching']],
      ['1', 'Évente mintegy 120 hallgatónak tartottam gépbiztonsági oktatást, és megírtam hozzá a kézikönyvet.', ['teaching'], 'hu'],
    ]],
    ['poly-jigs', 'Designed fixtures for student projects', [
      ['1', 'Designed and printed over 60 jigs and fixtures for student capstone projects, from drill guides to a vacuum-forming frame.', ['fabrication', 'cad', 'Prototyping']],
      ['2', 'Designed over 60 jigs and fixtures, including a vacuum-forming frame now used across three departments.', ['Manufacturing engineering']],
      ['1', 'Több mint 60 készüléket és befogót terveztem és nyomtattam hallgatói projektekhez, a fúrósablontól a vákuumformázó keretig.', ['fabrication'], 'hu'],
    ]],
    ['poly-repairs', 'Kept the shop’s machines running', [
      ['1', 'Kept the shop’s machines running: logged and fixed about 300 faults a year, most of them within a day.', ['fabrication', 'Prototyping', 'Manufacturing engineering']],
    ]],
    ['poly-grant', 'Wrote the equipment grant for a five-axis mill', [
      ['1', 'Wrote the lab’s equipment grant application: €48,000 for a five-axis mill, approved on first submission.', ['Prototyping', 'leadership']],
      ['2', 'Secured €48,000 in equipment funding for a five-axis mill.', ['leadership']],
    ]],
  ],
  free: [
    ['free-work', 'CAD and rendering for two furniture studios', [
      ['1', 'CAD and rendering for two small furniture studios, including the assembly drawings they shipped with the product.', ['cad']],
      ['2', 'Modelled, rendered and detailed two furniture ranges, through to the flat-pack assembly drawings.', ['cad', 'Hardware design']],
    ]],
    ['free-proto', 'Printed prototypes for test assemblies', [
      ['1', 'Printed and finished 25 hinge and joint prototypes for the studios’ test assemblies.', ['Prototyping', 'fabrication']],
    ]],
    ['free-site', 'Built a parts-library website', [
      ['1', 'Built a searchable parts library for one studio so their joiners could find hardware by fixing type and load.', ['web']],
    ]],
  ],
  medisure: [
    ['med-lines', 'Ran ISO 7 clean-room assembly lines', [
      ['1', 'Ran ISO 7 clean-room assembly for three catheter products, about 9,000 units a week across two shifts.', ['manufacturing', 'Manufacturing engineering', 'Medical devices']],
      ['2', 'Ran clean-room assembly for three catheter products, about 9,000 units a week.', ['manufacturing']],
      ['1', 'ISO 7-es tisztatéri összeszerelést vezettem három katéterterméknél, heti mintegy 9000 darabbal, két műszakban.', ['Manufacturing engineering'], 'hu'],
    ]],
    ['med-scrap', 'Cut scrap on the balloon-bonding line', [
      ['1', 'Cut scrap on the balloon-bonding line from 6% to 2.5% by redesigning the bonding fixture.', ['Manufacturing engineering', 'manufacturing', 'Hardware design']],
      ['2', 'Redesigned a bonding fixture that brought line scrap down from 6% to 2.5%.', ['Medical devices']],
      ['1', 'A ballonragasztó sor selejtarányát 6%-ról 2,5%-ra csökkentettem a ragasztókészülék áttervezésével.', ['Manufacturing engineering'], 'hu'],
    ]],
    ['med-spc', 'Set up SPC on the highest-scrap stations', [
      ['1', 'Set up SPC charts on the two highest-scrap stations and trained the line leads to read them.', ['manufacturing', 'Manufacturing engineering']],
    ]],
    ['med-trial', 'Ran the validation build for a new line', [
      ['1', 'Ran the validation build for a new catheter line: installation, operational and performance qualification on 11 stations.', ['manufacturing', 'Medical devices', 'verification']],
    ]],
    ['med-wi', 'Wrote work instructions', [
      ['1', 'Wrote or rewrote 22 work instructions after a customer audit, all accepted without findings at the follow-up.', ['documentation', 'Medical devices']],
    ]],
  ],
  atelier: [
    ['atl-range', 'Modelled an outdoor furniture range', [
      ['1', 'Modelled and rendered an eight-piece outdoor furniture range for the studio’s trade-fair catalogue.', ['cad']],
    ]],
  ],
};
// archived: hidden in Career, never switched on by a new resume (a saved one may still print it)
const ARCHIVED = new Set(['free-proto']);
for (const [job, list] of Object.entries(BULLETS))
  for (const [id, summary, versions] of list) fact(id, { work: job, summary, tags: ['experience'], archived: ARCHIVED.has(id) }, versions);

// the rest
const SKILLS = [
  ['skills-cad', 'CAD & 3D', 'CAD és 3D', 'SolidWorks (CSWP), Creo, Fusion 360, KeyShot', null],
  ['skills-fabrication', 'Fabrication', 'Gyártás', '3D printing FDM/SLA, CNC milling, laser cutting, silicone tooling, injection-moulding DFM',
    '3D-nyomtatás FDM/SLA, CNC-marás, lézervágás, szilikonszerszám, fröccsöntési DFM'],
  ['skills-testing', 'Test & QA', 'Vizsgálat és QA', 'ISO 13485, IEC 62366, design verification, first-article inspection, PPAP', null],
  ['skills-software', 'Software', 'Szoftver', 'Python, MATLAB, Git, Excel', null],
];
for (const [id, label, , en, hu] of SKILLS)
  fact(id, { label, summary: `${label} skills` }, hu ? [['1', en, ['cad']], ['1', hu, ['cad'], 'hu']] : same(en, ['cad']));

fact('cert-solidworks', { summary: 'SolidWorks certification' }, same('SolidWorks CSWP', ['cad', 'certification']));
fact('cert-gdt', { summary: 'GD&T certification' }, same('GD&T ASME Y14.5', ['cad', 'certification']));
fact('cert-iso', { summary: 'ISO 13485 internal auditor' }, [
  ['1', 'ISO 13485 internal auditor', ['certification', 'documentation']],
  ['1', 'ISO 13485 belső auditor', ['certification', 'documentation'], 'hu'],
]);

fact('patent-title', { summary: 'Patent title' }, [
  ['1', 'Dose-counting mechanism for a metered inhaler', ['patent']],
  ['1', 'Adagszámláló mechanizmus adagolós inhalátorhoz', ['patent'], 'hu'],
]);
fact('patent-meta', { summary: 'Patent metadata line' }, [
  ['1', 'CO-INVENTOR · [[EP 3 000 000 B1]] · 2025', ['patent']],
  ['1', 'TÁRSFELTALÁLÓ · [[EP 3 000 000 B1]] · 2025', ['patent'], 'hu'],
]);

fact('edu-degree', { summary: 'Degree' }, [['1', 'M.Eng. Mechanical Engineering', ['education']], ['1', 'Gépészmérnök MSc', ['education'], 'hu']]);
fact('edu-school', { summary: 'Institution' }, [['1', 'Universidade do Porto', ['education']], ['1', 'Portói Egyetem', ['education'], 'hu']]);
fact('edu-meta', { summary: 'Conferral date and honours' }, [['1', 'JUL 2021 · DISTINCTION', ['education']], ['1', '2021. JÚL. · KITÜNTETÉSSEL', ['education'], 'hu']]);

const LANG_ROWS = [['lang-portuguese', 'Portuguese', 'Portugál', 'Native', 'anyanyelv'],
  ['lang-english', 'English', 'Angol', 'C2', 'C2'], ['lang-hungarian', 'Hungarian', 'Magyar', 'B1', 'B1']];
for (const [id, term, , en, hu] of LANG_ROWS)
  fact(id, { term, summary: `${term}, ${en}` }, [['1', en, ['languages']], ['1', hu, ['languages'], 'hu']]);

// No Hungarian on purpose: the missing-translation case.
const INTERESTS = [['interest-sailing', 'Dinghy sailing'], ['interest-bookbinding', 'Bookbinding'], ['interest-watches', 'Restoring mechanical watches']];
for (const [id, text] of INTERESTS) fact(id, { summary: text }, [['1', text, ['interests']]]);

// eight more languages. NEEDS A NATIVE REVIEW: machine-written, tagged `needs-review`.
// Bullets left off each one-pager stay untranslated on purpose.
const NEW = ['de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs'];
const T = Object.fromEntries(NEW.map(l => [l, JSON.parse(fs.readFileSync(new URL(`./lib/example-i18n/${l}.json`, import.meta.url), 'utf8'))]));
const CAT = Object.fromEntries(await Promise.all(NEW.map(async l => [l, (await import(`../src/i18n/${l}.js`)).default])));
const REVIEW = 'needs-review';
function addIn(factId, lang, text, tags = [], extra = {}){
  const f = facts.find(x => x.id === factId);
  if (!f) throw new Error(`no fact ${factId}`);
  const { text: t, marks, links } = author(text);
  const v = { id: vid(factId, '1', lang), n: '1', lang, text: t, marks, links, tags: [...new Set([...tags, REVIEW])],
    seenIn: [], metrics: { chars: cps(t), measured: {} } };
  if (extra.separator) v.separator = extra.separator;
  variants.push(v); f.variants.push(v.id);
}
const BULLETS_IN = ['hydra-inhaler', 'hydra-testing', 'hydra-suppliers', 'hydra-dfm', 'hydra-tolerance', 'poly-shop', 'poly-teaching', 'poly-jigs', 'med-lines', 'med-scrap'];
// Spanish has more: its one-pager is in two columns, whose main column holds more bullets than one column does
const MORE_IN = { es: ['hydra-human', 'poly-repairs', 'med-spc', 'med-trial'] };
const IN = L => [...BULLETS_IN, ...(MORE_IN[L] ?? [])];
const meta = (j, L, x) => [j.id === 'free' ? x['employer.free'] : j.name, `${fmtMonth(j.start, L)} – ${j.end ? fmtMonth(j.end, L) : CAT[L]['doc.present']}`,
  x[`loc.${j.id === 'hydra' ? 'lisbon' : j.id === 'free' ? 'remote' : 'porto'}`]].join(' · ');
for (const L of NEW){
  const x = T[L];
  addIn('tagline', L, x.tagline, ['identity']);
  addIn('contact', L, `${x.city}${SEP}${EMAIL}${SEP}${PHONE}\n${SITE}${SEP}${x.rights}`, ['identity', 'work-rights'], { separator: SEP });
  addIn('summary', L, x.summary, ['Hardware design']);
  for (const j of JOBS){ addIn(`${j.id}-position`, L, x[`pos.${j.id}`]); addIn(`${j.id}-meta`, L, meta(j, L, x)); }
  for (const b of IN(L)) addIn(b, L, x[`b.${b}`], variants.find(v => v.id === vid(b, '1', 'en'))?.tags ?? []);
  addIn('skills-fabrication', L, x['skills.fabrication'], ['cad']);
  addIn('skills-testing', L, x['skills.testing'], ['cad']);
  addIn('cert-iso', L, x['cert.iso'], ['certification']);
  addIn('patent-title', L, x['patent.title'], ['patent']);
  addIn('patent-meta', L, `${x['patent.role'].toUpperCase()} · [[EP 3 000 000 B1]] · 2025`, ['patent']);
  addIn('edu-degree', L, x['edu.degree'], ['education']);
  addIn('edu-school', L, 'Universidade do Porto', ['education']);
  addIn('edu-meta', L, `${fmtMonth('2021-07', L).toUpperCase()} · ${x.honours.toUpperCase()}`, ['education']);
  addIn('lang-portuguese', L, x['lang.native'], ['languages']);
  addIn('lang-english', L, 'C2', ['languages']);
  addIn('lang-hungarian', L, 'B1', ['languages']);
}
const i18nFor = L => {
  const x = T[L], C = CAT[L];
  return {
    sections: Object.fromEntries(['summary', 'experience', 'skills', 'certified', 'patent', 'education', 'languages', 'interests'].map(id => [id, C[`doc.section.${id}`]])),
    labels: { 'skills-cad': x['skill.cad'], 'skills-fabrication': x['skill.fabrication'], 'skills-testing': x['skill.testing'], 'skills-software': x['skill.software'] },
    terms: { 'lang-portuguese': x['lang.portuguese'], 'lang-english': x['lang.english'], 'lang-hungarian': x['lang.hungarian'] },
    continued: C['doc.continued'],
    fields: Object.fromEntries(JOBS.flatMap(j => [[`work/${j.id}/position`, x[`pos.${j.id}`]], [`work/${j.id}/location`, x[`loc.${j.id === 'hydra' ? 'lisbon' : j.id === 'free' ? 'remote' : 'porto'}`]]])),
  };
};

// projects: their section is off on every saved resume
fact('caliper-stand-position', { summary: 'Project', tags: ['projects'] }, [['1', 'Open-source caliper stand']]);
fact('caliper-stand-meta', { summary: 'With whom and when', tags: ['projects'] }, [['1', 'Independent · Apr 2022 – Sep 2022']]);
fact('caliper-stand-files', { summary: 'Published a printable caliper stand', tags: ['projects'] }, [['1', 'Designed a printable caliper stand and published the files; about 3,000 downloads in its first year.', ['fabrication', 'Prototyping']]]);
fact('chassis-jig-position', { summary: 'Project', tags: ['projects'] }, [['1', 'Formula Student chassis jig']]);
fact('chassis-jig-meta', { summary: 'With whom and when', tags: ['projects'] }, [['1', 'FEUP Formula Student team · Oct 2019 – Jun 2020 · Porto']]);
fact('chassis-jig-welding', { summary: 'Designed the chassis welding jig', tags: ['projects'] }, [
  ['1', 'Designed the welding jig for the team’s steel spaceframe chassis; it held tolerance through two builds.', ['fabrication', 'cad']],
  ['2', 'Designed the chassis welding jig.', ['fabrication']]]);
const PROJECTS = [
  { id: 'caliper-stand', name: 'Open-source caliper stand', entity: 'Independent', startDate: '2022-04', endDate: '2022-09',
    display: { position: 'caliper-stand-position', meta: 'caliper-stand-meta' }, highlights: ['caliper-stand-files'] },
  { id: 'chassis-jig', name: 'Formula Student chassis jig', entity: 'FEUP Formula Student team', startDate: '2019-10', endDate: '2020-06', location: 'Porto, Portugal',
    during: 'porto-meng', display: { position: 'chassis-jig-position', meta: 'chassis-jig-meta' }, highlights: ['chassis-jig-welding'] },
];

// One short list of tags (the record's list is capped at 12): near-duplicates are merged, and the section names
// nothing reads are left off.
const MERGE = { 'Hardware design': 'hardware', 'Prototyping': 'fabrication', 'prototyping': 'fabrication', 'Manufacturing engineering': 'manufacturing' };
const DROP_TAGS = new Set(['education', 'languages', 'identity', 'work-history', 'patent', 'certification', 'work-rights', 'documentation', 'projects', 'interests']);
for (const v of variants) v.tags = [...new Set(v.tags.map(t => MERGE[t] ?? t).filter(t => !DROP_TAGS.has(t)))];

// the record
const tags = [...new Set(variants.flatMap(v => v.tags))].sort((a, b) => a.localeCompare(b));
const record = migrate({
  schema: 'resume-data/3',
  meta: {
    owner: 'Dana Okonkwo (fictional)', updated: '2026-10-06', appVersion: '0.5.1',
    note: 'Fictional: every name, number, link, employer, company and patent number is invented. '
      + 'Written by scripts/build-example.mjs; edit that, not this. metrics.measured is written by the renderer.',
  },
  vocabulary: { slots: ['primary'], axes: ['density', 'market'], tags },
  basics: {
    name: 'Dana Okonkwo', label: 'Mechanical & Design Engineer',
    email: 'dana@example.org', phone: PHONE, url: 'https://danaokonkwo.example',
    location: { city: 'Lisbon', countryCode: 'PT' },
    profiles: [{ network: 'Portfolio', username: 'danaokonkwo.example', url: 'https://danaokonkwo.example' }],
    summary: 'summary',
    display: { name: 'name', label: 'tagline', contact: 'contact' },
    // No photo ships (the deploy refuses embedded images); the ⬜ placeholder
    // is what the export guard and the gap chip are tested on.
    portrait: { state: 'missing', placeholder: '⬜', label: 'PHOTO', formats: ['a4', 'a4-hu'] },
  },
  work: JOBS.map(j => ({
    id: j.id, position: j.position[0], name: j.name, location: j.location[0],
    startDate: j.start, endDate: j.end,
    display: { position: `${j.id}-position`, meta: `${j.id}-meta` },
    highlights: BULLETS[j.id].map(([id]) => id),
  })),
  education: [{ id: 'porto-meng', institution: 'Universidade do Porto', studyType: 'M.Eng.', area: 'Mechanical Engineering',
    startDate: '2016-09', endDate: '2021-07', score: 'Distinction',
    display: { studyType: 'edu-degree', institution: 'edu-school', meta: 'edu-meta' } }],
  publications: [{ id: 'dose-counter', name: 'Dose-counting mechanism for a metered inhaler', publisher: 'EPO',
    releaseDate: '2025', identifier: 'EP 3 000 000 B1', role: 'Co-inventor',
    display: { name: 'patent-title', meta: 'patent-meta' } }],
  skills: SKILLS.map(([id, name, , en]) => ({ id, name, keywords: en.split(', ') })),
  certificates: [
    { id: 'cert-solidworks', name: 'SolidWorks CSWP', issuer: 'Example Systems' },
    { id: 'cert-gdt', name: 'GD&T ASME Y14.5', issuer: 'Example Institute' },
    { id: 'cert-iso', name: 'ISO 13485 internal auditor', issuer: 'Example Certification Body' },
  ],
  languages: LANG_ROWS.map(([id, language, , fluency]) => ({ id, language, fluency })),
  projects: PROJECTS,
  interests: INTERESTS.map(([id, name]) => ({ id, name })),
  sections: [
    { id: 'header',     title: null,         kind: 'header',  content: { basics: true } },
    { id: 'summary',    title: 'Summary',    kind: 'prose',   content: { fact: 'summary' } },
    { id: 'experience', title: 'Experience', kind: 'entries', content: { work: JOBS.map(j => j.id) } },
    { id: 'skills',     title: 'Skills',     kind: 'grid',    content: { groups: SKILLS.map(([id]) => id) } },
    { id: 'certified',  title: 'Certified',  kind: 'runs',    content: { items: ['cert-solidworks', 'cert-gdt', 'cert-iso'], separator: RUN_SEP } },
    { id: 'patent',     title: 'Patent',     kind: 'item',    content: { title: 'patent-title', meta: 'patent-meta' } },
    { id: 'education',  title: 'Education',  kind: 'item',    content: { title: 'edu-degree', subtitle: 'edu-school', meta: 'edu-meta', titleSeparator: TITLE_SEP } },
    { id: 'languages',  title: 'Languages',  kind: 'pairs',   content: { pairs: LANG_ROWS.map(([id]) => id) } },
    { id: 'interests',  title: 'Interests',  kind: 'runs',    content: { items: INTERESTS.map(([id]) => id), separator: RUN_SEP } },
    { id: 'projects',   title: 'Projects',   kind: 'entries', off: true, content: { work: PROJECTS.map(p => p.id) } },
  ],
  facts,
  variants,
  // Labels measured to fit the 112px a4-hu gutter; longer ones do not.
  i18n: { hu: {
    sections: { summary: 'Profil', experience: 'Tapasztalat', skills: 'Készségek', certified: 'Képesítés',
      patent: 'Szabadalom', education: 'Végzettség', languages: 'Nyelvtudás', interests: 'Érdeklődés' },
    labels: Object.fromEntries(SKILLS.map(([id, , hu]) => [id, hu])),
    terms: Object.fromEntries(LANG_ROWS.map(([id, , hu]) => [id, hu])),
    continued: 'FOLYTATÁS',
    fields: Object.fromEntries(JOBS.map(j => [`work/${j.id}/location`, j.location[1]])),
  }, ...Object.fromEntries(NEW.map(L => [L, i18nFor(L)])) },
});
record.langs = [...LANGS];
record.same = ['fact:name', 'fact:skills-cad', 'fact:skills-testing', 'fact:skills-software', 'fact:cert-solidworks', 'fact:cert-gdt'];
// one tag-only job type (the old form) and three bundles
record.jobTypes = ['Medical devices',
  { id: 'Hardware design', label: 'Hardware design', tags: ['hardware', 'cad'] },
  { id: 'Prototyping', label: 'Prototyping', tags: ['fabrication'] },
  { id: 'Manufacturing engineering', label: 'Manufacturing engineering', tags: ['manufacturing'] }];
record.requireSource = false;

// saved resumes. Off bullets are written twice: as the printed `highlights`
// subset and as `off`, the intent, which Fit never adds back.
const SECTION_IDS = record.sections.map(s => s.id).filter(id => id !== 'header');
const byN = (factId, n, lang) => {
  const v = variants.find(x => x.id === vid(factId, n, lang));
  if (!v) throw new Error(`no v${n} (${lang}) on ${factId}`);
  return v.id;
};
function resume(o){
  const lang = o.lang ?? 'en';
  const off = new Set(o.off ?? []);
  const work = JOBS.map(j => {
    const hs = BULLETS[j.id].map(([id]) => id);
    const on = hs.filter(id => !off.has(id));
    return on.length === 0 ? null : on.length === hs.length ? j.id : { id: j.id, highlights: on };
  }).filter(Boolean);
  const sections = SECTION_IDS.filter(id => id !== 'summary' && !(o.sectionsOff ?? []).includes(id))
    .map(id => (id === 'experience' ? { id, weight: 5, work } : id === 'projects' ? { id, weight: 0, work: PROJECTS.map(p => p.id) } : { id }));
  const picks = Object.fromEntries(Object.entries(o.picks ?? {}).map(([f, n]) => [f, byN(f, n, lang)]));
  const r = {
    application: `${o.company} - ${o.role}`,
    title: `${o.company} — ${o.role}`,
    company: o.company, role: o.role, jobType: o.jobType, tags: o.tags ?? [],
    date: o.savedAt, savedAt: o.savedAt,
    format: o.format, theme: 'b2-marker', overlays: o.overlays ?? [],
    ...(lang !== 'en' ? { lang } : {}),
    summary: 'summary',
    sections, picks, overrides: {},
    ...(off.size ? { off: [...off] } : {}),
    pageLimit: o.pages,
    photo: o.photo ?? { show: false, shape: 'rect' },
    ...(o.layout ? { layout: o.layout } : {}),
  };
  // No `pages`: paginated by measurement (src/paginate.js) within pageLimit.
  return r;
}
const OLD = ['free-site', 'atl-range', 'med-wi', 'poly-grant'];
// what each new language's one-pager leaves off (tuned in Chromium to 88-96% fill)
const ALL_BULLETS = Object.values(BULLETS).flat().map(([id]) => id);
const KEEP_ON = { de: [], fr: [], es: [], it: [], pt: [], nl: [], pl: [], cs: [] };
const DROP = { de: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-suppliers'], fr: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-suppliers'], es: [], it: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-suppliers'],
  pt: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-suppliers'], nl: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-suppliers'], pl: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-dfm', 'hydra-suppliers'], cs: ['hydra-tolerance', 'poly-jigs', 'poly-teaching', 'hydra-dfm', 'hydra-suppliers'] };
const SECTIONS_OFF = {};
const OFF_IN = L => ALL_BULLETS.filter(id => !IN(L).includes(id) || DROP[L].includes(id));
const SAVED = [
  resume({ company: 'Example Instruments', role: 'Design Engineer', jobType: 'Hardware design', tags: ['hardware'],
    format: 'us-letter', pages: 1, sectionsOff: ['interests', 'certified', 'languages'], savedAt: '2026-09-28',
    picks: { summary: '2', 'hydra-inhaler': '2.1', 'hydra-testing': '1.1', 'poly-shop': '1', 'med-scrap': '1' },
    off: [...OLD, 'hydra-human', 'poly-teaching', 'med-lines', 'free-work', 'hydra-dfm', 'poly-jigs', 'hydra-dhf', 'free-proto'] }),
  resume({ company: 'Medtech Lisboa', role: 'Mechanical Engineer', jobType: 'Medical devices', tags: ['medical'],
    format: 'a4', pages: 2, savedAt: '2026-09-12',
    picks: { summary: '1', 'hydra-inhaler': '3', 'hydra-human': '2', 'hydra-suppliers': '2', 'med-scrap': '1', 'hydra-testing': '2', 'poly-shop': '2', 'free-work': '1', 'poly-teaching': '1', 'hydra-dfm': '1' },
    off: [] }),
  resume({ company: 'Dunamenti Műszer Kft.', role: 'Terméktervező', jobType: 'Hardware design', tags: ['hardware'], lang: 'hu',
    format: 'a4-hu', pages: 1, sectionsOff: ['interests', 'certified'], savedAt: '2026-10-01',
    photo: { show: true, shape: 'rect' },     // expected in Hungary
    picks: { summary: '1', 'hydra-inhaler': '1', 'poly-shop': '1' },
    // bullets with no Hungarian version stay off
    off: [...OLD, 'free-work', 'hydra-human', 'poly-teaching', 'med-lines', 'hydra-dfm', 'poly-jigs',
      'hydra-tolerance', 'hydra-dhf', 'poly-repairs', 'free-proto', 'med-spc', 'med-trial'] }),
  resume({ company: 'Oficina Aberta', role: 'Workshop Lead', jobType: 'Prototyping', tags: ['fabrication', 'teaching'],
    format: 'a4', pages: 1, sectionsOff: ['certified', 'patent', 'interests'], savedAt: '2026-08-30',
    picks: { summary: '4', 'hydra-inhaler': '1', 'poly-shop': '2', 'poly-teaching': '2' },
    off: ['hydra-dfm', 'hydra-suppliers', 'hydra-human', 'med-wi', 'med-lines', 'free-site', 'atl-range', 'free-work', 'poly-grant', 'med-scrap',
      'hydra-tolerance', 'hydra-dhf', 'med-trial'] }),
  resume({ company: 'Helix Diagnostics', role: 'Product Development Engineer', jobType: 'Medical devices', tags: ['medical', 'verification'],
    format: 'a4', pages: 1, sectionsOff: ['interests', 'certified'], savedAt: '2026-09-20',
    picks: { summary: '1', 'hydra-inhaler': '2', 'hydra-testing': '2', 'hydra-human': '2', 'med-lines': '1' },
    off: [...OLD, 'poly-teaching', 'poly-jigs', 'poly-repairs', 'free-work', 'free-proto', 'med-spc', 'hydra-dfm', 'hydra-suppliers',
      'med-trial', 'hydra-dhf', 'hydra-tolerance'] }),
  resume({ company: 'Ferro Tools', role: 'Manufacturing Engineer', jobType: 'Manufacturing engineering', tags: ['manufacturing'],
    format: 'a4', pages: 1, sectionsOff: ['interests', 'patent', 'languages'], savedAt: '2026-08-15',
    picks: { summary: '3', 'hydra-inhaler': '2.2', 'poly-jigs': '2', 'med-lines': '1', 'med-scrap': '1' },
    off: ['hydra-human', 'poly-teaching', 'poly-grant', 'free-site', 'free-work', 'atl-range', 'med-wi', 'hydra-testing', 'hydra-suppliers', 'poly-shop',
      'hydra-dhf', 'free-proto'] }),
  // one A4 one-pager per new language
  ...NEW.map(L => resume({ company: T[L].company, role: T[L].role, jobType: 'Hardware design', tags: ['hardware'], lang: L,
    format: 'a4', pages: 1, savedAt: '2026-10-06', sectionsOff: SECTIONS_OFF[L] ?? ['interests', 'certified'],
    photo: { show: ['de', 'pl', 'cs'].includes(L), shape: 'rect' }, ...(L === 'es' ? { layout: { side: 'right', head: 'across' } } : {}),
    picks: { summary: '1', 'hydra-inhaler': '1' },
    off: OFF_IN(L) })),
];

// write it out
let bad = 0;
const r0 = validate(record);
for (const e of r0.errors){ console.error(`  ✗ ${e}`); bad++; }
for (const r of SAVED){
  const { errors } = validate(record, r);
  for (const e of errors){ console.error(`  ✗ ${r.application}: ${e}`); bad++; }
}
if (bad){ console.error(`\nnot written: ${bad} error(s)`); process.exit(1); }

seedBank(record);      // the skill words, as the app makes them on first open
fs.writeFileSync(OUT, serialize(save(record)));
fs.mkdirSync(RESUMES, { recursive: true });
for (const r of SAVED) fs.writeFileSync(path.join(RESUMES, resumeFileName(r)), serialize(saveResume(record, r).file));

// ---- the Library: language copies, sent copies, documents and rounds ----
// Made with the app's own model functions on the state the app loads (as loadExample builds it), then written out: the resumes with their
// rounds and snapshots, the copies as resumes of their own, and the documents, rounds and import log in example-library.json.
const LIB = await (async () => {
  const model = load(JSON.parse(fs.readFileSync(OUT, 'utf8'))).model;
  const st = { record: model, resumes: [], frozen: {}, cur: newResume(model), openId: null };
  for (const n of SAVED.map(resumeFileName)){
    const got = loadResume(JSON.parse(fs.readFileSync(path.join(RESUMES, n), 'utf8')), model);
    st.resumes.push({ ...got.recipe, id: n });
    if (got.frozen) st.frozen[n] = got.frozen;
  }
  const id = (company, role) => st.resumes.find(r => r.company === company && r.role === role).id;
  const EI = id('Example Instruments', 'Design Engineer'), MED = id('Medtech Lisboa', 'Mechanical Engineer'), FEIN = id('Feinmess Instrumente GmbH', 'Konstrukteur');
  const OFI = id('Oficina Aberta', 'Workshop Lead');
  // rounds: an archived one, an older one, the current one; the resumes saved before the first are in none (Earlier)
  const summer = DOC.startRound(st, 'Summer 2026', '2026-08-01'), sept = DOC.startRound(st, 'September 2026', '2026-09-01');
  DOC.mark(st, 'rounds', summer.id, { archived: true });
  const oct = DOC.startRound(st, 'October 2026', '2026-09-26');
  const IN = [[summer, [OFI, id('Ferro Tools', 'Manufacturing Engineer')]], [sept, [MED, id('Helix Diagnostics', 'Product Development Engineer')]],
    [oct, [EI, id('Dunamenti Műszer Kft.', 'Terméktervező'), FEIN]]];
  for (const [r, ids] of IN) for (const x of ids) DOC.mark(st, 'resumes', x, { round: r.id });
  // one application in three languages: an English copy kept in step with the German original, a French one that is not
  const day = d => ({ savedAt: d, date: d });
  const EN = RS.duplicate(st, FEIN, { lang: 'en' }).id, FR = RS.duplicate(st, FEIN, { lang: 'fr' }).id;
  RS.setInStep(st, FR, false);
  // sent copies (Mark as sent); the first resume is left as it was, never sent, as the checks open it
  const sent = (rid, date, at) => { RS.openSaved(st, rid); const r = RS.savedOf(st, rid); RS.takeSnapshot(st, { company: r.company, role: r.role }, { at, date }); };
  sent(OFI, '2026-08-31', '2026-08-31T16:05:00.000Z');
  sent(MED, '2026-09-14', '2026-09-14T08:40:00.000Z');
  sent(FEIN, '2026-10-07', '2026-10-07T07:55:00.000Z');
  sent(EN, '2026-10-07', '2026-10-07T07:58:00.000Z');
  // made on that day, not on the day this script runs (saving the English copy wrote its German original too: the group prints as one)
  for (const x of [EN, FR, FEIN]) if (x !== FEIN || RS.savedOf(st, x).savedAt === RS.today()) Object.assign(RS.savedOf(st, x), day('2026-10-07'));
  const moved = st.resumes.filter(r => r.savedAt === RS.today()).map(r => r.id);
  if (moved.length) throw new Error(`took the date this script ran: ${moved.join(', ')}`);

  // documents, as an import makes them (src/model/intake.js applyPlan): the file's bytes embedded, the text the app's reader takes from it
  const WIN = { '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '•': 0x95, '…': 0x85, '€': 0x80, 'œ': 0x9c, 'Œ': 0x8c };
  const ansi = s => [...s].map(c => (WIN[c] ? String.fromCharCode(WIN[c]) : c.codePointAt(0) < 256 ? c : '?')).join('');
  // Helvetica's widths (thousandths of an em) for space to ~, so a line wraps where it meets the right margin, as a word processor's does, and the reader joins it again
  const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const widthOf = (s, size) => [...s].reduce((n, c) => n + (HELV[c.codePointAt(0) - 32] ?? 556), 0) * size / 1000;
  const LEFT = 48, MEASURE = 595 - 2 * LEFT;
  const wrap = (s, size, room) => { const out = []; let l = ''; for (const w of s.split(' ')){ if (l && widthOf(`${l} ${w}`, size) > room){ out.push(l); l = w; } else l = l ? `${l} ${w}` : w; } return l ? [...out, l] : out; };
  // [{ text, size?, bold?, indent?, gap? }] set down an A4 page in Helvetica
  const toPdf = lines => {
    let y = 800; const page = [];
    for (const l of lines){ const size = l.size ?? 9, x = LEFT + (l.indent ?? 0); for (const part of wrap(l.text, size, MEASURE - (l.indent ?? 0))){ page.push({ x, y, text: ansi(part), size, bold: !!l.bold }); y -= size + 3; } y -= l.gap ?? 3; }
    return pdf([page], { flate: true });
  };
  const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const toDocx = lines => zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${lines.map(l => `<w:p>${l.indent ? '<w:pPr><w:ind w:left="360"/></w:pPr>' : ''}<w:r>${l.bold || l.size > 9 ? `<w:rPr>${l.bold ? '<w:b/>' : ''}${l.size > 9 ? `<w:sz w:val="${l.size * 2}"/>` : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(l.text)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`,
  });
  // a saved resume's printed lines, as its PDF or Word copy holds them: name, contact, summary, then each job's title, line and bullets
  const vtext = (fact, L) => { const f = model.facts.find(x => x.id === fact), vs = (f?.variants ?? []).map(v => model.variants.find(x => x.id === v)); return (vs.find(v => v.lang === L) ?? vs.find(v => (v.lang ?? 'en') === 'en'))?.text ?? ''; };
  const head = (sec, L) => (L === 'en' ? record.sections.find(s => s.id === sec).title : record.i18n[L]?.sections?.[sec]) ?? record.sections.find(s => s.id === sec).title;
  const resumeLines = (body, L) => [
    { text: body.basics.name, size: 16, bold: true }, { text: body.basics.label }, { text: [body.basics.email, body.basics.phone, body.basics.url].filter(Boolean).join(' · '), gap: 8 },
    { text: head('summary', L), bold: true }, { text: body.basics.summary, gap: 8 }, { text: head('experience', L), bold: true },
    ...body.work.flatMap(w => [{ text: w.position, bold: true }, { text: vtext(`${model.work.find(j => j.name === w.name).id}-meta`, L) }, ...w.highlights.map(text => ({ text, indent: 12 })), { text: '', gap: 2 }].filter(l => l.text || l.gap)),
    { text: head('education', L), bold: true }, ...body.education.map(e => ({ text: `${e.studyType} ${e.area} · ${e.institution} · ${e.endDate.slice(0, 4)}` })),
  ].filter(l => l.text);
  const lastSent = rid => RS.snapshotsOf(RS.savedOf(st, rid)).at(-1).body;
  const docs = [];
  const add = async (name, bytes, { lang = 'en', modified, at, round, status = 'resume', of, with: mate, resume, unplaced = [] }) => {
    const ext = name.split('.').pop(), type = ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    await loadCatalogue(lang);
    const r = await readFile(bytes, name, { lang, fixed: true, words: [] });
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const doc = DOC.addDocument(st, { name, type, sha256, size: bytes.length, addedAt: at, bytesDataUrl: `data:${type};base64,${Buffer.from(bytes).toString('base64')}`,
      meta: { ...metaOf(name, modified), kind: status === 'letter' ? 'cover-letter' : 'resume', lang }, text: r.text ?? '', from: 'imported', layout: r.pdf ? r.layout : undefined,
      of: of?.id, round: round?.id, taken: { claims: [], versions: [], skipped: [], unplaced: unplaced.length, ...(unplaced.length ? { lines: unplaced } : {}) } });
    if (mate) doc.with = mate.id;
    if (resume) doc.resume = resume;
    DOC.logImport(st, { sha256, name, kind: ext, at, result: of ? 'format' : status, recordId: null, saved: new Date(modified).toISOString() });
    docs.push(doc);
    return doc;
  };
  // the PDF sent to Example Instruments, its Word copy and the letter that went with them
  const ei = resumeLines(st.frozen[EI], 'en');
  const eiPdf = await add('2026-09-29 Example Instruments - Design Engineer.pdf', toPdf(ei), { modified: '2026-09-29T09:05:00Z', at: '2026-09-29T09:20:00.000Z', round: oct });
  await add('2026-09-29 Example Instruments - Design Engineer.docx', toDocx(ei), { modified: '2026-09-29T09:02:00Z', at: '2026-09-29T09:20:01.000Z', round: oct, of: eiPdf });
  const letter = (to, lines) => [{ text: 'Dana Okonkwo', bold: true }, { text: 'dana@example.org · +351 900 000 000', gap: 10 }, { text: to, gap: 8 }, ...lines.map(text => ({ text, gap: 6 })), { text: 'Kind regards,' }, { text: 'Dana Okonkwo' }];
  await add('2026-09-29 Example Instruments - Cover letter.docx', toDocx(letter('Dear Example Instruments hiring team,', [
    'I am applying for the Design Engineer role. At Hydra Medical I led the dose-counter redesign on an inhaler running 400,000 units a year, cutting the part count from nine to five.',
    'I also built the drop and cycle test rig the team now uses for design verification, and before that ran a seven-machine prototyping shop at the Polytechnic Prototyping Lab in Porto.',
    'I would welcome the chance to talk about how that work fits your instruments.'])), { modified: '2026-09-28T18:30:00Z', at: '2026-09-29T09:20:02.000Z', round: oct, status: 'letter', with: eiPdf, resume: EI });
  // a letter that went out with the Medtech Lisboa resume, dropped in on its own
  await add('2026-09-14 Medtech Lisboa - Cover letter.pdf', toPdf(letter('Dear Medtech Lisboa team,', [
    'Your Mechanical Engineer opening asks for single-use device experience. I design single-use medical devices at Hydra Medical, from first sketch to tooling release, and I am a co-inventor on an EU patent for a dose-counting mechanism.',
    'Before moving into design I spent three years on the clean-room side of a contract manufacturer, so I know how the parts I draw are built and inspected.',
    'I live in Lisbon and would be glad to meet.'])), { modified: '2026-09-13T20:10:00Z', at: '2026-09-14T08:45:00.000Z', round: sept, status: 'letter', resume: MED });
  // the Feinmess application in German and in English: one company and role, two languages, one group
  await add('2026-10-07 Feinmess Instrumente GmbH - Konstrukteur (de).pdf', toPdf(resumeLines(lastSent(FEIN), 'de')), { lang: 'de', modified: '2026-10-07T07:50:00Z', at: '2026-10-07T08:05:00.000Z', round: oct });
  await add('2026-10-07 Feinmess Instrumente GmbH - Konstrukteur (en).pdf', toPdf(resumeLines(lastSent(EN), 'en')), { modified: '2026-10-07T07:52:00Z', at: '2026-10-07T08:05:01.000Z', round: oct });
  // an old resume on its own, from before the first round, with one line the career does not hold
  const old = ['poly', 'free', 'medisure', 'atelier'].map(j => model.work.find(w => w.id === j));
  const live = f => !model.facts.find(x => x.id === f)?.archived;
  const extra = 'Driving licence, category B';
  await add('Dana Okonkwo CV 2023.docx', toDocx([{ text: 'Dana Okonkwo', size: 16, bold: true }, { text: vtext('tagline', 'en').replace('\n', ' ') }, { text: 'dana@example.org' },
    { text: head('experience', 'en'), bold: true }, ...old.flatMap(w => [{ text: vtext(`${w.id}-position`, 'en'), bold: true }, { text: vtext(`${w.id}-meta`, 'en') }, ...w.highlights.filter(live).map(h => ({ text: vtext(h, 'en'), indent: 12 }))]),
    { text: head('education', 'en'), bold: true }, { text: vtext('edu-degree', 'en') }, { text: vtext('edu-school', 'en') }, { text: 'Other', bold: true }, { text: extra }]),
  { modified: '2023-02-20T10:00:00Z', at: '2026-07-20T19:30:00.000Z', unplaced: [extra] });
  // what each card should say: a resume it went out with, or none
  const groups = RS.docGroups(st), from = name => groups.find(g => g.members.some(m => m.name === name))?.resume ?? null;
  const want = { '2026-09-29 Example Instruments - Design Engineer.pdf': EI, '2026-09-14 Medtech Lisboa - Cover letter.pdf': MED, '2026-10-07 Feinmess Instrumente GmbH - Konstrukteur (de).pdf': FEIN, 'Dana Okonkwo CV 2023.docx': null };
  for (const [n, rid] of Object.entries(want)) if (from(n) !== rid) throw new Error(`${n} is not with ${rid}: ${from(n)}`);
  if (groups.length !== 4) throw new Error(`${groups.length} document groups, not 4`);
  return { st, docs };
})();

// remove only stale files; compare names in NFC since macOS may decompose "ő"
const ALL_NAMES = LIB.st.resumes.map(r => r.id);
const NAMES = new Set([...ALL_NAMES, 'index.json'].map(n => n.normalize('NFC')));
for (const f of fs.readdirSync(RESUMES)) if (f.endsWith('.json') && !NAMES.has(f.normalize('NFC'))) fs.rmSync(path.join(RESUMES, f));
for (const { id, ...r } of LIB.st.resumes) fs.writeFileSync(path.join(RESUMES, id), serialize(saveResume(LIB.st.record, r).file));      // the id is the file's name
fs.copyFileSync(path.join(RESUMES, ALL_NAMES[0]), path.join(DIR, 'example-recipe.json'));
const { documents, rounds, imports } = LIB.st;
fs.writeFileSync(path.join(DIR, 'example-library.json'), JSON.stringify({ documents, rounds, imports }, null, 2) + '\n');
// The browser cannot list a folder, so the app reads this to find the saved resumes.
fs.writeFileSync(path.join(RESUMES, 'index.json'), JSON.stringify(ALL_NAMES, null, 2) + '\n');

const hu = variants.filter(v => v.lang === 'hu').length;
console.log(`${path.relative('.', OUT)}: ${JOBS.length} jobs, ${facts.length} facts, ${variants.length} versions (${hu} hu), `
  + `${record.jobTypes.length} job types, ${ALL_NAMES.length} saved resumes, ${LIB.docs.length} documents and ${LIB.st.rounds.length} rounds in ${path.relative('.', RESUMES)}/`);
