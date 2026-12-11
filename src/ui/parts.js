// The parts of a panel: a claim, its versions, the editor, the write-in box, the rows of a list. One panel
// serves a claim wherever it was opened from (the page, the record checklist, the timeline). Pure string
// functions, rendered in Node by checks/parts-check.mjs.

import * as R from '../model/record.js';
import { isSame, sameKey, langName, DEFAULT_LANG } from '../model/lang.js';
import { t, h } from '../i18n/index.js';
import { icon } from './icons.js';
import { keyText } from './help.js';

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clip = (s, n = 90) => (String(s).length > n ? String(s).slice(0, n - 1).trimEnd() + '…' : String(s));
const LANG_NAME = new Proxy({}, { get: (_, l) => langName(l) });
// A titled group of a panel (Settings, Design, Export): titled by what it acts on, with its scope when that is not this resume
export const groupHtml = (title, inner, scope = '') => `<section class="sgroup"><h3 class="sgh">${esc(title)}${scope ? ` <span class="sgs">· ${esc(scope)}</span>` : ''}</h3>${inner}</section>`;

export const crumb = (parts, { close = 'deselect' } = {}) => `<div class="crumb">${parts.map((p, i) => (p.act ? `<a data-act="${p.act}" ${p.attrs ?? ''}>${esc(p.t)}</a>` : `<span>${esc(p.t)}</span>`) + (i < parts.length - 1 ? '<span>›</span>' : '')).join('')}<button class="x ghost sm" data-act="${close}" title="Esc" aria-label="${esc(t('body.close'))}">${icon('close')}</button></div>`;

// One look for every delete and remove: the X (the registry's delete) at the control size, the warning colour, an outline in it that fills on hover (buttons.css .del),
// press.js gives it the destructive tier. `label` (plain text) is drawn where there is room; `text: false` draws the X alone, named `name`. `row`: a
// menu's row. It stands last in its row, after a gap.
export const delBtn = (attrs, label, { text = true, name = '', row = false } = {}) =>
  `<button ${row ? 'role="menuitem" ' : ''}class="del${row ? '' : ' sm'}" ${attrs}${name || !text ? ` title="${esc(name || label)}"` : ''}${text ? '' : ` aria-label="${esc(name || label)}"`}>${icon('delete')}${text ? `<span>${esc(label)}</span>` : ''}</button>`;
// The second step of a delete that takes more than one thing with it (a line with its versions, a resume with its sent copies, a kind with its
// entries): the question, then what else may be done, Cancel, and the delete last. Undo still brings it back.
// a line is a string, or [bold, rest]
export const askLines = (lines, cls = '') => lines.map(l => `<p${cls}>${[].concat(l).map((x, i, a) => a.length > 1 && !i ? `<b>${esc(x)}</b>` : esc(x)).join(' ')}</p>`).join('');
// one wrapping text block (bold lead, the rest after it), for the slim band and the row menu
export const askInline = (lines, cls = '') => `<p${cls}>${lines.map(l => [].concat(l).map((x, i, a) => a.length > 1 && !i ? `<b>${esc(x)}</b>` : esc(x)).join(' ')).join(' ')}</p>`;
export const delAskHtml = (question, yes, yesLabel, no, extra = '') => yes || extra
  ? `<div class="missbar delask" role="alert">${askLines([].concat(question))}<div class="btns">${extra}<button class="ghost sm" ${no}>${h('btn.cancel')}</button>${yes ? delBtn(yes, yesLabel) : ''}</div></div>`
  : `<div class="missbar delask is-slim" role="alert">${icon('warn', { role: 'inline' })}${askInline([].concat(question))}<button class="ghost sm" ${no}>${h('btn.cancel')}</button></div>`;

// Every on/off in the sidebar is drawn here (and named by showSw): the tick, or with ?switches in the address the old pill.
// shortcut: review flag for the tick-or-switch decision, remove when decided (deciding for switches: PILL = true, and sidebar.css's .sw.pill block stays)
export const PILL = /[?&]switches\b/.test(globalThis.location?.search ?? '');
export const sw = (attrs, on, label = '', disabled = false) =>
  `<label class="swl" ${disabled ? 'aria-disabled="true"' : ''}><input type="checkbox" class="${PILL ? 'sw pill' : 'sw press" data-tier="tertiary'}" ${attrs} ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>${label ? `<span>${label}</span>` : ''}</label>`;

// Show or hide, one look everywhere: the tick, named for what a tick means ("Show {name} on this resume", ticked or not; a button that
// shows or hides, the page chip's, is named for what it will do). `text`: the words are drawn beside the tick (the sidebar's views); else they name it.
export const showSw = (attrs, on, name, { text = false, disabled = false } = {}) => {
  const l = t(PILL && on ? 'ux6c.hideX' : 'ux6c.showX', { name });      // a pill is named for what it will do, a tick for what it means
  return sw(text ? attrs : `${attrs} aria-label="${esc(l)}"`, on, text ? esc(l) : '', disabled);
};
// A line that a printed line already says (T.coveringLines) never prints, so its tick is held (disabled, unticked): `coveredAttrs`
// describes that tick by `coveredHtml`, which says why and offers the way out, `act` (the covering line's wordings, to pick one that
// does not say it too). `where` keeps the ids apart when two lists of one line are drawn at once (Record, the Outline, Career).
const cut = s => (s.length > 60 ? `${s.slice(0, 59).trimEnd()}…` : s);
const coverId = (id, where) => `cov-${where}-${String(id).replace(/[^\w-]/g, '_')}`;
export const coveredAttrs = (id, by, where) => `aria-describedby="${coverId(id, where)}" title="${esc(t('cover.by', { text: cut(by) }))}"`;
export const coveredHtml = (id, by, act, where) =>
  `<p class="covered" id="${coverId(id, where)}"><span>${h('cover.by', { text: cut(by) })}</span> <button type="button" class="ghost sm" ${act} aria-label="${esc(t('cover.pickTip', { text: cut(by) }))}">${h('cover.pick')}</button></p>`;
// the pill drawn by a button (the page chip's and the photo slot's), the same shape as the input's
// ico: a picture drawn in the tick's place (the page's photo slot) instead of the check
export const pillHtml = (on, ico = '') => `<span class="pillsw${on ? ' on' : ''}" aria-hidden="true">${ico ? icon(ico, { role: 'inline' }) : ''}</span>`;

// where a version starts to differ from the one in use
export function gist(text, curText){
  const a = text.split(' '), c = curText.split(' ');
  let k = 0;
  while (k < a.length && k < c.length && a[k] === c[k]) k++;
  return k < 3 ? esc(text) : `<span class="muted">…</span>${esc(a.slice(Math.max(0, k - 1)).join(' '))}`;
}

// a version in full, with the words that are not in the one in use marked
export const marked = (text, curText) => R.wordDiff(curText, text).filter(y => y.op !== '-').map(y => (y.op === '+' ? `<mark class="dw">${esc(y.text)}</mark>` : esc(y.text))).join('');

// A row with its switch (Resume). Without `swAttrs`, the same row minus the switch (Career).
// archived: dimmed, with a badge. unarchive: its button (Career, where archived claims are revealed).
export function claimRow({ id, act = 'select-bullet', text, on = true, swAttrs = null, pill = '', pillMiss = false, kept = false, attrs = '', archived = false, unarchive = false }){
  return `<div class="item row ${swAttrs ? '' : 'noswitch '}${on ? '' : 'is-off'}${archived ? ' is-archived' : ''}">${swAttrs ? sw(swAttrs, on) : ''}
        <a class="t" data-act="${act}" data-id="${esc(id)}"${attrs ? ' ' + attrs : ''}>${esc(text)}</a>
        ${archived ? `<span class="pill arch" title="${esc(t('arch.badgeTitle'))}">${h('arch.badge')}</span>` : ''}${pill ? `<span class="pill ${pillMiss ? 'miss' : ''}">${esc(pill)}</span>` : ''}${kept ? `<span class="kept" title="${esc(t('edit.keepTitle'))}">${icon('pin', { role: 'inline' })}</span>` : ''}${unarchive ? `<button class="ghost sm" data-act="unarchive-claim" data-id="${esc(id)}">${h('arch.unarchive')}</button>` : ''}</div>`;
}

// In a group of language copies (`group`) it names every language, English too, and sums the list up: what to translate, what changed in the
// other language. `offer` ({ name }): an old copy of `name`'s resume in another language, with the switch that puts it in step.
export function missBar({ lang, list, act = 'go-missing', group = false, offer = null }){
  const keep = offer ? `<span class="keepstep" title="${esc(t('ml2.keepInStepTip'))}">${sw('data-instep="1"', false, h('ml2.keepInStep', { name: offer.name }))}</span>` : '';
  if (lang === DEFAULT_LANG && !group) return keep ? `<div class="okbar">${keep}</div>` : '';
  if (!list.length) return `<div class="okbar">${h('edit.allInLang', { lang: LANG_NAME[lang] })}${keep}</div>`;
  const changed = list.filter(m => m.kind === 'behind' || m.kind === 'heading-changed'), edited = list.filter(m => m.kind === 'edited-elsewhere'), todo = list.length - changed.length - edited.length;
  const langs = (some, key) => [...new Set(some.map(m => m.from))].map(f => t(key, { n: some.filter(m => m.from === f).length, lang: LANG_NAME[f] }));
  const sum = group ? `<b>${esc(lang.toUpperCase())}</b> · ${[todo && t('ml2.toTranslate', { n: todo }), ...langs(changed, 'ml2.changedIn'), ...langs(edited, 'ml3.editedIn')].filter(Boolean).map(esc).join(', ')}` : h('edit.missingBar', { n: list.length, lang: LANG_NAME[lang] });
  // what a row says beside its words: a heading or a one-off text that the other language moved on from
  const note = m => (m.kind === 'edited-elsewhere' ? t('ml3.editedRow', { lang: LANG_NAME[m.from] }) : m.kind === 'heading-changed' ? t(m.labelKey.startsWith('~f:') ? 'ml3.changedRow' : 'ml3.headingRow', { lang: LANG_NAME[m.from] }) : '');
  return `<div class="missbar">${sum}${keep}
    <div class="list">${list.slice(0, 8).map(m => `<button class="item miss-go" data-act="${act}" data-kind="${m.kind}" data-id="${esc(m.id)}"${m.labelKey ? ` data-lkey="${esc(m.labelKey)}"` : ''} ${m.where?.owner ? `data-owner="${esc(m.where.owner)}"` : ''} ${m.where?.section ? `data-section="${esc(m.where.section)}"` : ''}><span>◌ ${esc(clip(m.label, 60))}</span><span class="muted">${note(m) ? esc(note(m)) + ' ' : ''}›</span></button>`).join('')}</div>
    ${list.length > 8 ? `<div class="tiny muted">${h('edit.andMore', { n: list.length - 8 })}</div>` : ''}</div>`;
}

// Under a version: its flags (machine-translated, imported), and which saved resumes print it, folded until asked (x.uses: version id → { id, name } of each, a button that opens it at this line;
// x.useOpen: the ones unfolded). The summary's own data-act keeps a click on it from choosing the row's version.
const FLAG = { 'needs-review': () => [t('wb.review'), t('wb.reviewTip')], imported: v => [t('flag.imported'), v.source ?? ''] };
function vtags(v, x){
  const read = f => (f === 'needs-review' ? `<button type="button" class="tag vread" data-act="v-read" data-v="${esc(v.id)}" title="${esc(t('cv.markReadTip'))}">${h('cv.markRead')}</button>` : '');
  const flags = R.flagsOf(v).map(f => { const [label, tip] = FLAG[f](v); return `<span class="tag flag" title="${esc(tip)}">${esc(label)}</span>${read(f)}`; }).join('');
  // the resume's other languages that print this version's number on the line
  const langs = (x.line?.others ?? []).filter(o => String(o.n) === String(v.n)).map(o => `<span class="tag ltag" title="${esc(t('edit.langUses', { lang: LANG_NAME[o.lang] ?? o.lang }))}">${esc(o.lang.toUpperCase())}</span>`).join('');
  const names = x.uses?.get(v.id) ?? [];
  const use = names.length ? `<details class="vuse" data-v="${esc(v.id)}"${x.useOpen?.has(v.id) ? ' open' : ''}><summary data-act="vuse">${h('use.count', { n: names.length })}</summary><ul class="vuses">${names.map(n => n.id === x.openId ? `<li class="this">${esc(n.name)} ${h('use.this')}</li>` : `<li><button type="button" class="vuseb" data-act="vuse-open" data-rid="${esc(n.id)}" title="${esc(n.name)}">${esc(n.name)}</button></li>`).join('')}</ul></details>` : '';
  return flags || use || langs ? `<div class="vtags">${langs}${flags}${use}</div>` : '';
}

// The editor, in place of the row it edits. x.dirty: the draft is worth saving;
// x.canOnly: a resume can hold its own text for this claim.
export function editorHtml(ed, v, x){
  const f = ed.fact, L = x.lang;
  let title, btns;
  if (ed.mode === 'edit'){
    title = t('edit.editing', { v: v.n });
    btns = `<button class="primary sm" data-act="ed-save" ${x.dirty ? '' : 'disabled'}>${h('edit.saveV', { v: v.n })}</button>
      <button class="sm" data-act="ed-saveas" ${x.dirty ? '' : 'disabled'}>${h('edit.saveAsV', { v: R.nextMinor(x.m, f, v.n, L) })}</button>
      ${x.canOnly ? `<button class="sm" data-act="ed-only" ${x.dirty ? '' : 'disabled'}>${h('edit.thisOnly')}</button>` : ''}`;
  } else if (ed.mode === 'new'){
    title = t('edit.newV', { v: R.nextMajor(x.m, f, L) });
    btns = `<button class="primary sm" data-act="ed-new" ${x.dirty ? '' : 'disabled'}>${h('edit.saveAsV', { v: R.nextMajor(x.m, f, L) })}</button>`;
  } else {
    title = t('edit.thisOnly');
    btns = `<button class="primary sm" data-act="ed-only" ${x.dirty ? '' : 'disabled'}>${h('head.save')}</button>
      ${x.using ? `<button class="sm" data-act="ed-promote" ${ed.draft.trim() ? '' : 'disabled'}>${h('edit.saveAsV', { v: R.nextMinor(x.m, f, x.using.n, L) })}</button>` : ''}`;
  }
  return `<div class="editor" data-fact="${esc(f)}">
    <div class="ed-h">${esc(title)}</div>
    <textarea id="ed" spellcheck="true" rows="3" aria-label="${esc(title)}">${esc(ed.draft)}</textarea>
    <div class="btns">${btns}<span class="grow"></span><button class="sm ghost" data-act="ed-cancel">${h('btn.cancel')}</button></div>
  </div>`;
}
const diffMarkup = d => d.map(y => (y.op === '=' ? esc(y.text) : y.op === '-' ? `<del>${esc(y.text)}</del>` : `<ins>${esc(y.text)}</ins>`)).join('');
export function writeInHtml({ m, fact, lang, ref }){
  const same = isSame(m, sameKey(fact));
  return `<div class="writein">
    <div class="${same ? 'okbar' : 'missbar'}">${same ? h('edit.markedSame') : h('edit.noVersionYet', { lang: LANG_NAME[lang] })}</div>
    <span class="lbl inline">${esc(LANG_NAME.en)}</span><div class="ref">${esc(ref?.text ?? '')}</div>
    <label class="field"><span class="lbl inline">${esc(LANG_NAME[lang])}</span><textarea id="ed-new" rows="3" placeholder="${esc(t('edit.writeItIn', { lang: LANG_NAME[lang] }))}" data-from="${esc(ref?.id ?? '')}"></textarea></label>
    <div class="btns"><button class="sm primary" data-act="write-in">${h('edit.saveAsVLang', { v: R.nextMajor(m, fact, lang), code: lang.toUpperCase() })}</button><span class="grow"></span>${sw(`data-same="${esc(sameKey(fact))}"`, same, h('edit.sameEvery'))}</div>
  </div>`;
}

// The write-in box for a line that prints another language's version in a group (src/model/lang.js writeInPlan): the other language's text above
// (with what changed in it, for a line that is behind), the box below starting from `seed`, and saving at the number the line prints.
// `vs`: this language's versions. With some, a line the other language wrote (no older version of its own) offers three ways: write it, start
// from one of `vs`, or go back to a version both print (`mode` 'translate' | 'from' | 'both'; the version list under the box is the pick).
// `others`: the names of the other languages of the group.
export function groupWriteInHtml({ m, fact, lang, plan, mode = 'translate', seed = null, vs = [], others = '', match = null }){
  const same = isSame(m, sameKey(fact)), L = LANG_NAME[lang], F = LANG_NAME[plan.from], ways = !plan.have && vs.length > 0, both = ways && mode === 'both', matching = ways && !!match && mode === 'match';
  const head = same ? h('edit.markedSame') : plan.have ? h('ml2.behindBox', { from: F, old: plan.have.n, n: plan.n, lang: L }) : h('ml2.noVersionAt', { lang: L, n: plan.n, from: F });
  const seg = ways ? `<div class="seg fill" role="group" aria-label="${esc(t('ml2.modeLabel', { n: plan.n }))}">${[['translate', t('ml2.modeTranslate', { n: plan.n })], ['from', t('ml2.modeFrom', { lang: L })], ['both', t('ml2.modeBoth')], ...(match ? [['match', t('ml3.modeMatch')]] : [])].map(([k, l]) => `<button type="button" data-act="wi-mode" data-mode="${k}" aria-pressed="${mode === k}">${esc(l)}</button>`).join('')}</div>` : '';
  const rows = ways && mode === 'from' ? `<div class="wifrom"><p class="note">${h('ml2.fromHead', { n: plan.n })}</p>${vs.map(v => `<button type="button" class="wirow" data-act="wi-seed" data-vid="${esc(v.id)}"><span class="n">v${esc(v.n)}</span><span class="tx">${esc(v.text)}</span></button>`).join('')}</div>` : '';
  const picked = matching ? match.rows.find(r => r.v.id === match.pick && r.free) : null;
  const matchRows = !matching ? '' : `<div class="wifrom wimatch"><p class="note">${h('ml3.matchHead', { lang: F, n: plan.n })}</p>${match.rows.map(r => `<button type="button" class="wirow${r.v.id === match.pick ? ' on' : ''}" data-act="wi-pick" data-vid="${esc(r.v.id)}" aria-pressed="${r.v.id === match.pick}" ${r.free ? '' : 'disabled'}><span class="n">v${esc(r.v.n)}</span><span class="tx">${esc(r.v.text)}${r.probably ? ` <b class="probably">${h('ml3.probably')}</b>` : ''}${!r.free ? ` <span class="muted">${h('ml3.taken', { n: r.n, lang: L })}</span>` : r.twin ? ` <span class="muted">${h('ml3.twin', { n: r.v.n, lang: F })}</span>` : ''}</span></button>`).join('')}</div>
    <div class="btns"><button class="sm primary" data-act="wi-match" data-vid="${esc(picked?.v.id ?? '')}" data-n="${esc(picked?.n ?? '')}" ${picked ? '' : 'disabled'}>${picked ? h('ml3.matchGo', { from: picked.v.n, n: picked.n }) : h('ml3.matchPick')}</button></div>`;
  const ref = `<span class="lbl inline">${esc(`${F} v${plan.n}`)}</span><div class="ref">${plan.diff ? diffMarkup(plan.diff) : esc(plan.ref.text)}</div>`;
  const form = both ? `<p class="note">${h('ml2.bothNote', { langs: others })}</p>` : matching ? matchRows
    : `<label class="field"><span class="lbl inline">${esc(`${L} v${plan.n}`)}</span><textarea id="ed-new" rows="3" placeholder="${esc(t('edit.writeItIn', { lang: L }))}" data-from="${esc(plan.ref.id)}" data-n="${esc(plan.n)}">${esc(seed ?? plan.seed)}</textarea></label>
    <div class="btns"><button class="sm primary" data-act="write-in">${h('edit.saveAsVLang', { v: plan.n, code: lang.toUpperCase() })}</button><span class="grow"></span>${sw(`data-same="${esc(sameKey(fact))}"`, same, h('edit.sameEvery'))}</div>`;
  return `<div class="writein group">
    <div class="${same ? 'okbar' : 'missbar'}">${head}</div>
    ${ref}${seg}${rows}${form}
  </div>`;
}

// A heading, a language's name or a skill group's name written against text that has moved on in `from`'s language: that language's old words struck
// through and the new ones marked, and the way to keep this one as it is. Writing it again in its box keeps the new words it was written against.
export function labelChangedHtml(m){
  return `<div class="labelchg"><div class="missbar">${h(m.labelKey.startsWith('~f:') ? 'ml3.changedBox' : 'ml3.headingBox', { lang: LANG_NAME[m.from] })}</div>
    <div class="ref">${diffMarkup(R.wordDiff(m.was, m.now))}</div>
    <div class="btns"><button class="sm" data-act="label-keep" data-key="${esc(m.labelKey)}">${h('ml3.keepAsIs')}</button></div></div>`;
}

// Everything under the claim's heading: the comparison, the version list (the editor in place
// of the row being edited) and + Write a new version. x.vs: the versions in `lang`, in number
// order. x.using and x.over: the resume's chosen version and its own text.
export function versionsHtml(x){
  const { m, fact, lang: L, vs, using, over, ed } = x;
  let out = '';

  if (x.compare && vs.some(v => v.id === x.compare) && (using || over !== undefined)){
    const other = vs.find(v => v.id === x.compare);
    const tag = `<del>v${esc(other.n)}</del> → <ins>${over !== undefined ? h('edit.thisResume') : `v${esc(using.n)}`}</ins>`;
    out += `<div class="diff"><div class="dh"><span>${tag}</span><a data-act="compare-close">${h('body.close')}</a></div>
      ${diffMarkup(R.wordDiff(other.text, over ?? using.text))}</div>`;
  }

  // a group's line that prints the other language's version: the box stands open when there is no version here, else once its number was clicked
  const wi = x.wi ? groupWriteInHtml({ m, fact, lang: L, plan: x.wi.plan, mode: x.wi.mode, seed: x.wi.seed, vs, others: x.wi.others, match: x.wi.match }) : '';
  if (!vs.length && over === undefined) return out + `<span class="lbl">${esc(LANG_NAME[L])}</span>` + (wi || writeInHtml({ m, fact, lang: L, ref: x.ref }));
  out += x.wi?.open ? wi : '';

  const E = v => editorHtml(ed, v, x);
  // folded: only the version in use, an edit on this resume and the editor stay; the toggle counts the ones put away
  const hidden = x.folded ? vs.filter(v => !v_isCur(v, using, over)).length : 0, fold = x.folded && hidden > 0, hide = v => fold && !v_isCur(v, using, over);
  const toggle = vs.length > 1 ? `<button type="button" class="sm press fold" data-tier="secondary" data-act="fold" data-fact="${esc(fact)}" aria-expanded="${!x.folded}" aria-controls="vl-${esc(fact)}">${icon(x.folded ? 'right' : 'caret', { role: 'inline' })} ${h(x.folded ? 'ux6f.vHidden' : 'ux6f.fewer', { n: hidden || vs.length - 1 })}</button>` : '';
  out += `<div class="vhead"><span class="lbl">${h('edit.versions', { code: L.toUpperCase() })}</span>${toggle}</div><div class="vlist${x.full ? ' full' : ''}${fold ? ' folded' : ''}" id="vl-${esc(fact)}" data-fact="${esc(fact)}">`;
  if (over !== undefined){
    if (ed?.mode === 'only') out += E();
    else if (!x.pend) out += `<div class="vrow cur only"><span class="rad"></span><span class="n" title="${esc(t('edit.onlyTitle'))}">${h('edit.only')}</span><span class="tx">${esc(over)}</span>
      <span class="vbtn">${x.full ? '' : pencil}<button class="ghost sm" data-act="only-remove" title="${esc(t('edit.backToSaved'))}" aria-label="${esc(t('edit.backToSaved'))}">${icon('revert')}</button></span></div>`;
  } else if (x.parked !== undefined){
    // an edit set aside when a version was picked over it: picking it puts it back
    out += `<div class="vrow only" data-act="use-edit" tabindex="0" title="${esc(x.parked)}"><span class="rad"></span><span class="n" title="${esc(t('edit.onlyTitle'))}">${h('edit.only')}</span><span class="tx">${esc(x.parked)}</span></div>`;
  }
  // grouped by major; minors fold unless one is in use
  const groups = new Map();
  for (const v of vs) (groups.get(R.major(v.n)) ?? groups.set(R.major(v.n), []).get(R.major(v.n))).push(v);
  // the pending rows (the edit on this resume, and the line's earlier edits) stand where each would be numbered, the lower numbers first
  const todo = ed?.mode === 'only' ? [] : [...(x.earlier ?? []), ...(x.pend ? [x.pend] : [])].sort((p, q) => R.compareN(p.n, q.n)), placed = new Set();
  const flush = (list, before) => { let o = ''; for (const p of list) if (!placed.has(p) && (before == null || R.compareN(before, p.n) > 0)){ placed.add(p); o += pendRow(x, over, p); } return o; };
  for (const [M, g] of groups){
    const head = g.find(v => !String(v.n).includes('.')) ?? g[0];
    const minors = g.filter(v => v !== head);
    const here = todo.filter(p => String(p.n).includes('.') && R.major(p.n) === M);      // pending sub-versions stand among these
    const open = x.openMinor.has(`${fact}:${L}:${M}`) || minors.some(v => v.id === using?.id) || here.length > 0;
    if (!hide(head)) out += ed?.mode === 'edit' && v_isCur(head, using, over) ? E(head) : vrow(head, using, over, x);
    if (minors.length || here.length){
      if (open || fold){
        for (const v of minors){
          out += flush(here, v.n);
          if (!hide(v)) out += ed?.mode === 'edit' && v_isCur(v, using, over) ? E(v) : vrow(v, using, over, x);
        }
        out += flush(here);
      } else out += `<div class="vmore" data-act="unfold" data-m="${esc(M)}">${icon('right', { role: 'inline' })} ${h('edit.moreUnder', { n: minors.length, v: M })}</div>`;
    }
  }
  out += flush(todo);      // a new version after the last one
  if (ed?.mode === 'new') out += E();
  out += '</div>';
  return out;
}

const pencil = `<button class="ghost sm" data-act="edit" title="${esc(t('edit.editThis'))}" aria-label="${esc(t('edit.editThis'))}">${icon('edit')}</button>`;
// An edit on this resume, in the list where it would be numbered: the number, "on this resume only", the Review list's choices for it
// (p.html; none when locked) and the way back to the saved version. An earlier edit of the line (`p.at`) is a row of its own: its words,
// a button to show it on the page, the same choices, and a way to throw it away.
const pendRow = (x, over, p = x.pend) => {
  const early = p.at !== undefined, at = early ? ` data-at="${p.at}"` : '';
  const btns = early
    ? `<button class="ghost sm" data-act="use-earlier" title="${esc(t('ux6f.showEarlier'))}" aria-label="${esc(t('ux6f.showEarlier'))}">${h('ux6f.useEarlier')}</button>${delBtn('data-act="earlier-remove"', t('ux6f.discard'), { text: false })}`
    : `${x.full ? '' : pencil}<button class="ghost sm" data-act="only-remove" title="${esc(t('edit.backToSaved'))}" aria-label="${esc(t('edit.backToSaved'))}">${icon('revert')}</button>`;
  return `<div class="vrow only pend${early ? ' earlier' : ' cur'}" data-fact="${esc(x.fact)}"${at}><span class="rad"></span>
    <span class="pendhd"><span class="n" title="${esc(t('edit.onlyTitle'))}">v${esc(p.n)}</span><span class="mine">${h(early ? 'ux6f.earlierHere' : 'ux6g.onlyHere')}</span><span class="grow"></span><span class="vbtn">${btns}</span></span>
    <div class="pendbody">${early ? `<span class="tx">${esc(p.text)}</span>` : ''}${p.html || (early ? '' : `<span class="tx">${esc(over)}</span>`)}</div></div>`;
};
const v_isCur = (v, using, over) => over === undefined && v.id === using?.id;

// a Resume row: the version in use in full, the others as a gist
function vrow(v, using, over, x){
  const isCur = v_isCur(v, using, over);
  const minor = String(v.n).includes('.');
  const code = String(x.lang).toUpperCase(), many = (x.line?.langs.length ?? 0) > 1 && String(v.n) !== String(x.line.n);      // the in-line number is no choice of one language's
  const back = isCur && x.line?.own ? `<button class="ghost sm" data-act="back-in-line" title="${esc(t('edit.backInLineTitle', { n: x.line.n }))}">${h('edit.backInLine')}</button>` : '';
  if (isCur) return `<div class="vrow cur ${minor ? 'minor' : ''}" data-v="${esc(v.id)}"><span class="rad"></span><span class="n">v${esc(v.n)}</span><span class="tx">${esc(v.text)}</span>
    ${x.full && !back ? '' : `<span class="vbtn">${x.full ? '' : pencil}${back}</span>`}
    ${vtags(v, x)}</div>`;
  return `<div class="vrow ${minor ? 'minor' : ''}" data-act="use-version" data-v="${esc(v.id)}" tabindex="0" title="${esc(v.text)}">
    <span class="rad"></span><span class="n">v${esc(v.n)}</span><span class="tx">${x.full ? marked(v.text, over ?? using?.text ?? '') : gist(v.text, over ?? using?.text ?? '')}</span>
    <span class="acts">${many ? `<button class="ghost sm" data-act="use-only" data-v="${esc(v.id)}" title="${esc(t('edit.onlyInTitle', { v: v.n, lang: LANG_NAME[x.lang] ?? code, n: x.line.n }))}">${h('edit.onlyIn', { code })}</button>` : ''}<button class="ghost sm" data-act="compare" data-v="${esc(v.id)}" title="${esc(t('edit.compareTitle'))}" aria-label="${esc(t('edit.compareTitle'))}">${icon('compare')}</button>${delBtn(`data-act="delete-version" data-v="${esc(v.id)}"`, t('edit.deleteV', { v: v.n }), { text: false })}</span>
    ${vtags(v, x)}</div>`;
}

// One text box that adds on Enter (Shift+Enter is a new line). The button is only a visible way to do the same.
// There is one under every job in the checklist, so none of them has an id.
export const addClaimHtml = ({ id, key, draft = '' }) =>
  `<label class="field addclaim"><span class="lbl inline">${h('career.addClaim')}</span>
      <span class="addrow"><textarea class="new-claim" data-entry="${esc(id)}" rows="1" placeholder="${esc(t('career.claimPh'))}">${esc(draft)}</textarea><button class="sm addc" data-act="add-claim" data-key="${esc(key)}" data-id="${esc(id)}" title="${esc(t('ux1.addEnter'))}" aria-label="${esc(t('career.addClaim'))}">${h('ux1.add')}</button></span></label>`;

// ---- on the page: the three levels drawn over the page, and the tools in the line's right margin ----
// Pure strings, like the rest of this file; src/ui/onpage.js puts them over the page and keeps them in place.

const iconButton = (act, ic, name, tip, attrs = '') =>
  `<button class="ib" data-act="${act}" ${attrs} data-tip="${esc(name)}|${esc(tip)}" data-tip-pos="l" aria-label="${esc(name)}">${icon(ic)}</button>`;

// The version number beside a line is a control: hovering, focusing or clicking it lists the line's other versions as numbers (lower stacked above the
// pill, higher below it; the one in use is the pill and is not listed again); moving over one previews it on the page, a click or Enter chooses it, Esc closes. `tag`: { fact, items, locked },
// items [{ id, n, cur, mine }] in number order (`mine`: the edit on this resume, shown where it would be numbered); `mine` (of the tag): the text is on this resume only, a dot
// on the tag with the words in its tooltip and its name; `locked`: the lock's words.
// A line with no versions (one only on this resume) has the number alone.
// `tag.miss` ({ n, from }, a group's line that prints the other language's v{n}): the number is greyed and says which language has it; it opens the
// write-in box (the sidebar's) and has no list of its own.
export function versionTagHtml(vn, tag = null){
  if (tag?.miss && !tag.locked) return `<span class="obvwrap"><button type="button" class="obv miss" data-act="ob-miss" data-fact="${esc(tag.fact)}" title="${esc(t('ml2.tagMissTip', { lang: LANG_NAME[tag.miss.from] }))}" aria-label="${esc(t('ml2.tagMiss', { v: tag.miss.n, lang: LANG_NAME[tag.miss.from] }))}">v${esc(tag.miss.n)} · ${esc(tag.miss.from.toUpperCase())}</button></span>`;
  if (!tag?.items?.length) return `<span class="obv">v${esc(vn)}</span>`;
  if (tag.locked) return `<button type="button" class="obv" disabled aria-disabled="true" aria-label="${esc(tag.locked)}">v${esc(vn)}</button>`;
  // the pill IS the one in use and stays where it is: the lower versions stack above it (the nearest lower one next to it), the higher ones below it, the one in use is not repeated
  const opt = (o, i) => {
    const name = o.mine ? t('ux6g.optMine', { v: o.n }) : `v${o.n}`;
    return `<div class="obvopt${o.mine ? ' mine' : ''}" role="option" id="ob-vo-${i}" data-act="${o.mine ? 'use-edit' : 'use-version'}" data-v="${esc(o.id ?? '')}" aria-selected="false" aria-label="${esc(name)}">v${esc(o.n)}${o.mine ? '<span class="obdot" aria-hidden="true"></span>' : ''}</div>`;
  };
  // one version only: the caret is a small + and the list is one icon-only row below (aria-label "New version"), as wide as the pill, in the same column look (it starts a new version written from this one)
  const one = tag.items.length === 1;
  const at = tag.items.findIndex(o => o.cur), up = at < 0 ? 0 : at;
  const stack = (k, from, to) => to > from ? `<div class="obvstack ${k}" role="presentation">${tag.items.slice(from, to).map((o, i) => opt(o, from + i)).join('')}</div>` : '';
  const newRow = `<div class="obvstack dn" role="presentation"><div class="obvopt obnew" role="option" id="ob-vo-new" data-act="new-version" aria-selected="false" aria-label="${esc(t('diff.newVersion'))}" title="${esc(t('diff.newVersion'))}">${icon('add', { role: 'inline' })}</div></div>`;
  return `<span class="obvwrap"><button type="button" class="obv${one ? ' one' : ''}${tag.mine ? ' mine' : ''}" data-act="ob-vers" aria-haspopup="listbox" aria-expanded="false" aria-controls="ob-vlist"${tag.mine ? ` title="${esc(t('ux6g.onlyHere'))}"` : ''} aria-label="${esc(t(tag.mine ? 'ux6g.tagNameMine' : 'ux6g.tagName', { v: vn }))}">v${esc(vn)}${one ? icon('add', { role: 'inline' }) : ''}</button>
    <div class="obvlist" id="ob-vlist" data-fact="${esc(tag.fact)}" role="listbox" tabindex="-1" aria-label="${esc(t('ux6g.tagList'))}" hidden>${one ? newRow : `${stack('up', 0, up)}${stack('dn', at < 0 ? 0 : at + 1, tag.items.length)}`}</div></span>`;
}

// The row beside the line being written: the number of the version it was written from (a control), ↑ and ↓. Nothing to save:
// leaving the line keeps it on this resume. (The counts are in the sidebar while a line is written.)
export function toolsHtml({ vn, tag = null, canMove = false, ends = {} }){
  const badge = versionTagHtml(vn, tag);
  const tip = (k, arrow) => t(k, { keys: keyText('Alt', arrow) });
  const mv = !canMove ? '' : iconButton('ob-up', 'up', t('ux5b.lineUp'), tip('ux5b.lineUpTip', '↑'), `aria-disabled="${!!ends.first}"`) + iconButton('ob-down', 'caret', t('ux5b.lineDown'), tip('ux5b.lineDownTip', '↓'), `aria-disabled="${!!ends.last}"`);
  return `<div class="obtools writing" role="toolbar" aria-label="${esc(t('ux3.tools'))}">${badge}${mv}</div>`;
}

// The photo, in one place: the sidebar's About you. The picture (or its absence), add / replace / remove, the switch (the same pill
// as the page's slot and the Outline row), the shape. `rec`: the record, `r`: the open resume, `url`: the picture's address.
export function photoHtml({ rec, r, a4 = true, url = '' }){
  const hasPhoto = !!(rec.basics?.image || rec.basics?.portrait?.state === 'present');
  return `<div class="photo-row">${hasPhoto && rec.basics?.image ? `<img class="thumb" src="${esc(url)}" alt="">` : `<span class="thumb empty"><span class="sr">${hasPhoto ? h('design.photoWord') : h('design.none')}</span></span>`}
      <div class="photo-ctl">
        <div class="btns"><button class="sm" data-act="d-photo">${hasPhoto ? h('design.replacePhoto') : h('design.addPhoto')}</button>
          ${showSw('id="d-photo-on"', !!r.photo?.show, t('design.photoWord'), { text: true })}${rec.basics?.image ? delBtn('data-act="d-photo-rm"', t('design.remove')) : ''}</div>
        <div class="seg" role="group" aria-label="${esc(t('design.shape'))}">${[['rect', t('design.passport')], ['soft', t('design.rounded')], ['round', t('design.circle')]].map(([s, l]) => `<button data-act="d-shape" data-s="${s}" aria-pressed="${(r.photo?.shape ?? 'rect') === s}">${esc(l)}</button>`).join('')}</div>
        <p class="note" data-tip="${esc(t('design.photoNote') + ' ' + t('design.photoCrop'))}" aria-description="${esc(t('design.photoNote') + ' ' + t('design.photoCrop'))}" tabindex="0">${h('ux6b.photoHint')}${r.photo?.show && !a4 ? ' ' + h('design.letterPhoto') : ''}</p></div></div>`
}

// "custom" and Reset, at the header of a job, a list or the sections: this resume's order is not the record's. kind: job | items | sections
export const orderMarkHtml = (custom, kind, id, name) => (custom
  ? `<span class="pill custom">${h('ux5b.custom')}</span><button class="ghost sm" data-act="order-reset" data-kind="${kind}" data-id="${esc(id)}" aria-label="${esc(t('ux5b.resetTitle', { name }))}">${h('ux5b.reset')}</button>` : '');

// A row of the version menu: the version, the codes of the resume's other languages that print it (`vers.line`, lang.js lineState), and in a
// resume in several languages "Only in XX" beside a version the others do not print, "Back in line" beside the one in use when it is this language's own.
function cvRow(o, vers){
  const line = vers.line, code = String(vers.lang ?? '').toUpperCase();
  const langs = (line?.others ?? []).filter(x => !o.mine && String(x.n) === String(o.n)).map(x => `<i class="cvlt" title="${esc(t('edit.langUses', { lang: LANG_NAME[x.lang] }))}">${esc(x.lang.toUpperCase())}</i>`).join('');
  const opt = `<button type="button" class="cvo${o.cur ? ' is-cur' : ''}" role="option" aria-selected="${!!o.cur}" data-act="${o.mine ? 'use-edit' : 'use-version'}" data-v="${esc(o.id ?? '')}"><b>v${esc(o.n)}</b><span>${o.gist}</span>${langs ? `<span class="cvlts">${langs}</span>` : ''}</button>`;
  const side = (line?.langs.length ?? 0) < 2 || o.mine ? ''
    : o.cur ? (line.own ? `<button type="button" class="cvside is-on" role="option" aria-selected="false" data-act="back-in-line" title="${esc(t('edit.backInLineTitle', { n: line.n }))}">${h('edit.backInLine')}</button>` : '')
    : String(o.n) !== String(line.n) ? `<button type="button" class="cvside" role="option" aria-selected="false" data-act="use-only" data-v="${esc(o.id)}" title="${esc(t('edit.onlyInTitle', { v: o.n, lang: LANG_NAME[vers.lang], n: line.n }))}">${h('edit.onlyIn', { code })}</button>` : '';
  return side ? `<div class="cvrow" role="presentation">${opt}${side}</div>` : opt;
}

// A line being written on the page: a row under the top row, on its grid, with what a touch screen's keyboard cannot do (each button names
// its keys): Highlight, on while words are selected (`write.mark`), a line break where the line takes one (`write.br`), and Done. onpage.js acts on them.
function writeHtml(write, tb){
  if (!write) return '';
  const ic = n => icon(n, { role: 'inline' });
  const edit = [tb('cmark', 'mark-sel', t('card.highlight'), ic('mark'), `aria-disabled="${!write.mark}"`, keyText('Ctrl', 'Shift', 'H')),
    write.br && tb('cbr', 'write-br', t('card.lineBreak'), ic('linebreak'), '', keyText('Shift', 'Enter'))].filter(Boolean).join('');
  return `<div class="ctop cwrite"><div class="cchip" role="toolbar" aria-label="${esc(t('ux3.tools'))}">${edit}<i class="csep" aria-hidden="true"></i>${tb('cdone', 'write-done', t('card.done'), ic('ok'), '', keyText('Esc'))}</div></div>`;
}

// The editor card's top row, the same at every depth: the tick and the padlock of what is selected (`show` and `lock`), the version menu (a line: `vers` { fact, n, items: [{ id, n, cur, mine, gist }], miss, locked }), ↑ ↓ only among siblings
// (`move` { first, last }), ⋯ (`more`: [{ act, label, attrs, del }]), and at its right end the add for this level (`add` { label }). A menu is its
// button's next sibling, hidden until the button opens it (edit.js).
export function topHtml({ name = '', lock = null, show = null, fix = null, vers = null, move = null, more = [], add = null, write = null } = {}){
  const tb = (cls, act, name, html, attrs = '', hint = '') => `<button type="button" class="ctb ${cls}" data-act="${act}" ${attrs} aria-label="${esc(name)}" data-tip="${esc(name)}|${esc(hint)}" data-tip-pos="b">${html}</button>`;
  const showL = show && t(show.on ? 'ux6c.hideX' : 'ux6c.showX', { name: show.name });
  const lockL = lock && (lock.byName ? t('ux6c.lockedUnder', { name: lock.byName }) : t(lock.on ? 'ux6c.unlockX' : 'ux6c.lockX', { name: lock.name }));
  const group = [
    show && `<button type="button" class="dp-t dp-show" data-act="chip-on" data-kind="${esc(show.kind)}" data-id="${esc(show.id)}" aria-label="${esc(showL)}" title="${esc(showL)}"${show.disabled ? ' aria-disabled="true"' : ''}>${pillHtml(show.on)}</button>`,
    lock && `<button type="button" class="dp-t dp-lock${lock.on ? ' is-locked' : ''}${lock.byName ? ' inherited' : ''}" data-act="lock-toggle" data-id="${esc(lock.id)}" aria-pressed="${lock.on}" aria-label="${esc(lockL)}" title="${esc(t(lock.on ? 'uxr.locked' : 'uxr.unlocked'))}"${lock.byName ? ' aria-disabled="true"' : ''}>${icon(lock.on ? 'lock' : 'unlock', { role: 'inline' })}</button>`,
  ].filter(Boolean).join('');
  const verHtml = !vers ? '' : vers.miss
    ? tb('cver miss', 'ob-miss', t('ml2.tagMiss', { v: vers.miss.n, lang: langName(vers.miss.from) }), `v${esc(vers.miss.n)} · ${esc(vers.miss.from.toUpperCase())}`, `data-fact="${esc(vers.fact)}"`)
    : `<span class="cwrap">${tb(vers.mine ? 'cver mine' : 'cver', 'top-menu', vers.mine ? t('ux6g.optMine', { v: vers.n }) : t('card.versions', { v: vers.n }), `<span>v${esc(vers.n)}</span>${vers.items.length ? icon('caret', { role: 'inline' }) : ''}`, `data-m="vers" aria-haspopup="listbox" aria-expanded="false"${vers.mine ? ` title="${esc(t('ux6g.onlyHere'))}"` : ''}${vers.locked || !vers.items.length ? ' disabled' : ''}`)}
      <div class="cpop cvlist" data-fact="${esc(vers.fact)}" role="listbox" aria-label="${esc(t('ux6g.tagList'))}" hidden>${vers.items.map(o => cvRow(o, vers)).join('')}</div></span>`;
  const mv = move && `${tb('cmv', 'top-step', t('card.up'), icon('up', { role: 'inline' }), `data-d="-1" aria-disabled="${!!move.first}"`, keyText('Alt', '↑'))}${tb('cmv', 'top-step', t('card.down'), icon('caret', { role: 'inline' }), `data-d="1" aria-disabled="${!!move.last}"`, keyText('Alt', '↓'))}`;      // (their keys in the hint)
  const items = [...more, fix && { act: fix.act, label: fix.name, del: fix.del, attrs: fix.disabled ? 'aria-disabled="true"' : '' }].filter(Boolean);
  const moreHtml = items.length ? `<span class="cwrap">${tb('cmore', 'top-menu', t('card.more'), icon('more', { role: 'inline' }), 'data-m="more" aria-haspopup="menu" aria-expanded="false"')}
      <div class="cpop cmenu" role="menu" hidden>${items.map(i => `<button type="button" role="menuitem" class="cmi${i.del ? ' del' : ''}" data-act="${i.act}" ${i.attrs ?? ''}>${esc(i.label)}</button>`).join('')}</div></span>` : '';
  const parts = [group, verHtml, mv, moreHtml].filter(Boolean);
  return `<div class="ctop"><div class="cchip" role="toolbar" aria-label="${esc(t('card.tools', { name }))}">${parts.join('<i class="csep" aria-hidden="true"></i>')}</div>${add ? `<button type="button" class="cadd" data-act="top-add">+ ${esc(add.label)}</button>` : ''}</div>${writeHtml(write, tb)}`;
}
