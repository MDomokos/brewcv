// The Design view: pages, paper, template, accent, theme import and export, and the photo.
// All per resume, except the photo and imported themes, which live once in the record.
// The look settings (`recipe.design`), an imported theme (`recipe.look`) and the accent become one CSS block (lookCss) that the
// sheet and the exports add after the base theme. None touches the renderer.

import * as K from '../model/tokens.js';
import { designOf, lookCss, tokensOf, setDesign, PRESETS, FONTS, SIZES, DENSITIES, COLOURS, WORDS, PAGE_NUMBERS, LINKS } from '../model/design.js';
import { THEMES, lookOf } from '../themes.js';
import { toAuto, setPhoto as setResumePhoto, setRecordPhoto } from '../model/resume.js';
import { t, h, errText, keyed } from '../i18n/index.js';
import { askPhotoLocked } from './ask.js';
import { LANG_INFO } from '../model/lang.js';
import { groupHtml, delBtn } from './parts.js';
import { chosen } from '../fit.js';
import { offOf, isOmitted } from '../recipe.js';
import { webLinks } from '../render.js';
import { qrModules, QR_SHAPES, QR_COLOURS, QR_SIZES } from '../qr.js';
import { canvasReadable } from '../parse/pdf.js';

let C = null;
export function initDesign(ctx){ C = ctx; return api; }

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const st = () => C.store.state;
// The picker lists the looks a resume can be given; an earlier one (src/themes.js `earlier`) only renders.
export const TEMPLATES = THEMES.filter(x => !x.earlier).map(x => ({ id: x.id, name: x.name, overlays: x.layers.slice(1), note: x.note }));
const BASE_TOKENS = { tab: '{color.accent}', 'tab-ink': '#1a1a1a', ink: '#1a1a1a' };
let customOpen = false;      // the field for any colour (a hex code) is shown under the swatches: the browser's own colour picker cannot take the app's theme
const tplName = x => t(`design.tpl.${x.id}`);
const tplNote = x => t(`design.tplNote.${x.id}`);

// The resume's whole extra CSS (src/model/design.js lookCss), for a screen or for an export's medium.
export const extraCss = (record, recipe, medium = 'screen') => lookCss(record, recipe, { medium });

// An image file → a 35 × 45 mm passport crop, a 472 × 600 JPEG data URL of at most 300 KB.
export async function cropPhoto(file){
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(keyed('error.imageUnreadable')); i.src = url; });
    const W = 472, H = 600, ratio = W / H;
    let sw = img.naturalWidth, sh = img.naturalHeight;
    if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) * 0.35;                   // a little above centre: heads, not chins
    if (!canvasReadable()) throw keyed('error.photoBlocked');      // the crop is read back from a canvas, which a fingerprint guard turns to noise
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
    for (const q of [0.86, 0.78, 0.7, 0.6, 0.5]){
      const d = cv.toDataURL('image/jpeg', q);
      if (d.length * 0.75 <= 300 * 1024) return d;
    }
    throw keyed('error.photoTooBig');
  } finally { URL.revokeObjectURL(url); }
}

// The look's settings, compact: the section styles and the fonts as buttons (the chosen one's note below), size, density, colour and
// key words as rows of a label and its control. All of them come from designOf, so only what the look offers is drawn and the
// look's default is marked.
function settingsHtml(r, look){
  const L = look.design, D = designOf(r, look);
  const letter = r.format === 'us-letter';
  const set = (k, v) => `data-act="d-set" data-k="${k}" data-v="${v}"`;
  // a label may carry a second line (the size's px) and a title
  const seg = (k, items, on, off = () => false) => `<div class="seg fill" role="group" aria-label="${esc(t(`look.set.${k}`))}">${items.map(([v, l, sub, title]) => `<button ${set(k, v)} aria-pressed="${on === v}"${off(v) ? ' disabled' : ''}${title ? ` title="${esc(title)}"` : ''}>${esc(l)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  const row = (k, ctl, note = '', title = '') => `<span class="lbl"${title ? ` title="${esc(title)}"` : ''}>${h(`look.set.${k}`)}</span><div>${ctl}</div>${note ? `<p class="note">${note}</p>` : ''}`;
  const sizeOf = id => (L.sizes ?? SIZES)[id] ?? SIZES[id];
  const colourOn = !r.accent && D.colour;
  const shade = r.accent ?? COLOURS[D.colour][0];
  const chk = K.accentCheck(shade, '#1a1a1a');
  const dflt = esc(t('look.default'));
  const sizeWhy = letter ? h('look.sizeLetter') : L.sizes ? h('look.sizeFull', { px: Math.min(...Object.values(L.sizes)) }) : '';
  const presets = L.presets ?? Object.keys(PRESETS), fonts = L.fonts ?? Object.keys(FONTS);
  const style = (look.earlier ? '' : `<span class="lbl">${h('look.set.preset')}</span><div class="opts oneline" data-row="preset" role="group" aria-label="${esc(t('look.set.preset'))}">${presets.map(id =>
      `<button ${set('preset', id)} aria-pressed="${D.preset === id}" title="${esc(t(`look.presetNote.${id}`))}"${id === L.preset ? ` aria-label="${esc(t(`look.preset.${id}`))}, ${dflt}"` : ''}>${h(`look.preset.${id}`)}${id === L.preset ? '<i class="dflt" aria-hidden="true"></i>' : ''}</button>`).join('')}</div>`);
  const text = `<div class="kv"><span class="lbl">${h('look.set.fonts')}</span><div class="opts three" role="group" aria-label="${esc(t('look.set.fonts'))}">${fonts.map(id =>
      `<button ${set('fonts', id)} aria-pressed="${D.fonts === id}" title="${esc(FONTS[id].name)}${id === L.font ? ` · ${dflt}` : ''}"><span class="sample" style="font-family:${esc(FONTS[id].head)}">${esc(FONTS[id].short)}</span>${id === L.font ? '<i class="dflt" aria-hidden="true"></i>' : ''}</button>`).join('')}</div>`
    + row('size', seg('size', Object.keys(SIZES).map(id => [id, t(`look.size.${id}`), `${sizeOf(id)}px`, id === 'small' && sizeWhy ? sizeWhy.replace(/<[^>]*>/g, '') : '']), D.size, id => (id === 'small' && letter) || (L.sizes && !(id in L.sizes))))      // (why Small is off is its tooltip)
    + row('density', seg('density', Object.keys(DENSITIES).map(id => [id, t(`look.density.${id}`)]), D.density), '', t(`look.densityNote.${D.density}`))
    + row('colour', `<div class="sws">${Object.entries(COLOURS).map(([id, [screen, print]]) => { const title = t('look.colourTitle', { name: t(`look.colour.${id}`), screen, print });
        return `<button class="swatch split" style="background:linear-gradient(90deg,${screen} 50%,${print} 50%)" ${set('colour', id)} aria-pressed="${colourOn === id}" aria-label="${esc(title)}" title="${esc(title)}"></button>`; }).join('')}
        <button type="button" class="swatch custom press" data-tier="tertiary" data-act="d-custom" aria-expanded="${customOpen}" aria-controls="d-hexrow" title="${esc(t('design.anyColour'))}" aria-label="${esc(t('design.pickColour'))}"></button>
        ${r.accent ? `<button class="sm ghost" data-act="d-accent" data-c="">${h('design.themesOwn')}</button>` : ''}</div>
        ${customOpen ? `<div class="hexrow" id="d-hexrow"><label class="field"><span class="lbl inline">${h('ux6f.hexColour')}</span><input type="text" id="d-color" value="${esc(shade)}" maxlength="7" spellcheck="false" autocomplete="off"></label></div>` : ''}`,
      chk.ok && !customOpen ? '' : `<span class="${chk.ok ? '' : 'bad'}">${chk.ok ? h('design.contrastOk', { r: chk.ratio.toFixed(1) }) : h('design.contrastBad', { r: chk.ratio?.toFixed(1) })}</span>`,
      chk.ok ? `${t('look.colourNote')} ${t('design.contrastOk', { r: chk.ratio.toFixed(1) })}` : t('look.colourNote'))      // (the note shows while a colour is typed or when it reads poorly; a named colour's is the tooltip)
    + row('words', seg('words', WORDS.map(id => [id, t(`look.words.${id}`)]), D.words))
    + row('links', seg('links', LINKS.map(id => [id, t(`look.links.${id}`)]), D.links), '', t('look.linksNote'))
    + '</div>';
  return [style, text];       // the look's own style and fonts, then the text and colour rows
}

// the one-row pickers (templates, section styles) scroll sideways: the body is drawn again at every change, so their place is kept, and the chosen one stays in view
const rowX = {};
function keepRows(){
  setTimeout(() => {
    for (const el of document.querySelectorAll('#body [data-row]')){
      el.scrollLeft = rowX[el.dataset.row] ?? 0;
      const on = el.querySelector('[aria-pressed=true]');
      if (on && (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)) el.scrollLeft = on.offsetLeft - 8;
    }
  });
}

function designView(){
  const r = C.cur(), rec = st().record;
  const tpl = lookOf(r);
  const themes = rec.themes ?? [];
  const look = themes.find(t => t.id === r.look);
  const fontWarn = look ? Object.entries(look.tokens).filter(([k]) => k.startsWith('font-')).flatMap(([, v]) => K.unknownFonts(v)) : [];
  const a4 = r.format !== 'us-letter';
  const manual = Array.isArray(r.pages);
  // the usual case (Fit keeps it to the limit) is the tooltip; a note shows only when something is out of the ordinary
  const fitNote = t(manual ? 'design.manualNote' : r.pageLimit === 0 ? 'design.flowNote' : r.pageLimit === 2 ? 'design.fitTwo' : 'design.fitOne', { n: r.pages?.length });
  const [lookSet, textSet] = tpl.design ? settingsHtml(r, tpl) : ['', ''];
  const numbers = designOf(r, tpl)?.pageNumbers;
  keepRows();
  // paper first (the pages fit on it), then the look, its text and colour, the imported themes and the photo's pointer
  return `<h2 class="title">${h('head.design')}</h2>
    ${groupHtml(t('uxs.paperPages'), `<div class="kv">
      <span class="lbl">${h('design.paper')}</span><div class="seg fill" role="group" aria-label="${esc(t('design.paper'))}"><button data-act="d-paper" data-f="us-letter" aria-pressed="${!a4}">${h('paper.letter')}</button><button data-act="d-paper" data-f="a4" aria-pressed="${a4}">${h('paper.a4')}</button></div>
      <span class="lbl">${h('design.pages')}</span><div class="seg fill" role="group" aria-label="${esc(t('design.pages'))}" title="${esc(fitNote)}">${[[1, t('design.onePage')], [2, t('design.twoPages')], [0, t('design.anyPages')]].map(([n, l]) => `<button data-act="d-pages" data-n="${n}" aria-pressed="${!manual && (r.pageLimit ?? 1) === n}">${esc(l)}</button>`).join('')}</div>
      ${numbers ? `<span class="lbl">${h('look.set.pageNumbers')}</span><div class="seg fill" role="group" aria-label="${esc(t('look.set.pageNumbers'))}" title="${esc(t('look.pageNumbersNote'))}">${PAGE_NUMBERS.map(v => `<button data-act="d-set" data-k="pageNumbers" data-v="${v}" aria-pressed="${numbers === v}">${h(`look.pageNumbers.${v}`)}</button>`).join('')}</div>` : ''}
    </div>
    ${manual || r.pageLimit === 0 ? `<p class="note">${manual ? h('design.manualNote', { n: r.pages.length }) : h('design.flowNote')}</p>` : ''}`)}
    ${groupHtml(t('design.template'), `<div class="tpls" data-row="tpl" role="group" aria-label="${esc(t('design.template'))}">${TEMPLATES.map(x => `<button class="tpl" data-act="d-tpl" data-t="${x.id}" aria-pressed="${tpl?.id === x.id}" title="${esc(tplNote(x))}"><i class="tpl-${x.id}"></i>${esc(tplName(x))}</button>`).join('')}</div>
    ${tpl.earlier ? `<p class="note">${h('look.earlier', { name: tplName(tpl) })}</p><div class="btns"><button class="sm" data-act="d-earlier">${h('look.earlierBtn', { name: tplName(THEMES[0]) })}</button></div>`
      : ''}
    ${lookSet}`)}
    ${textSet ? groupHtml(t('look.textColour'), textSet) : ''}
    ${certHtml(r)}
    ${qrHtml(r)}
    ${groupHtml(t('design.theme'), `<div class="list">${['', ...themes.map(x => x.id)].map(id => { const th = themes.find(x => x.id === id);
      return `<button class="item ${(r.look ?? '') === id ? 'is-cur' : ''}" data-act="d-look" data-id="${esc(id)}"><span>${esc(th ? th.name : t('design.templatesOwn'))}</span><span class="muted small">${th ? h('design.tokensImported', { n: Object.keys(th.tokens).length }) : h('design.builtIn')}</span></button>`; }).join('')}</div>
    ${fontWarn.length ? `<p class="note bad">${h('design.fontWarn', { fonts: fontWarn.join(', '), n: fontWarn.length })}</p>` : ''}
    <div class="btns"><button class="sm" data-act="d-import">${h('design.import')}</button><button class="sm ghost" data-act="d-export">${h('design.export')}</button>${look ? delBtn(`data-act="d-drop" data-id="${esc(look.id)}"`, t('design.removeX', { name: look.name })) : ''}</div>
    <p class="note">${h('ux6g.photoMoved')} <button class="sm ghost" data-act="select-header">${h('career.step1')}</button></p>`)}`;
}

function commit(fn, label, done, undo = false, merge = null){
  try { const ok = C.store.commit(d => { fn(d); }, label, merge); if (ok && done) C.toast(done, '', undo); return ok; }
  catch (e){ C.toast(errText(e), 'bad'); return false; }
}

// The picture goes in the record (basics.image); `show`: and on this resume
export async function setPhoto(file, { show = true } = {}){
  try {
    const data = await cropPhoto(file);
    if (!await askPhotoLocked(C.store.state)) return;
    commit(d => { setRecordPhoto(d.record, data, d.cur); if (show) setResumePhoto(d.record, d.cur, { show: true }); }, t('design.photo'), show ? t('toast.photoAdded') : t('ux6c.photoKept'));
  } catch (e){ C.toast(errText(e), 'bad'); }
}
// The photo slot by the name on the page: the photo is printed on this resume, or not
export function togglePhoto(){
  const on = !C.cur().photo?.show;
  commit(d => setResumePhoto(d.record, d.cur, { show: on }), on ? t('undo.showPhoto') : t('undo.hidePhoto'));
}
// A picture dropped on the page asks what it is for: this resume's photo, or only the record's
export function askPhoto(file){
  document.querySelector('.photoask')?.remove();
  const box = document.createElement('div');
  box.className = 'photoask';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', t('ux6c.imgFor'));
  box.innerHTML = `<p class="pa-q">${esc(t('ux6c.imgFor'))}</p><p class="pa-f muted small">${esc(file.name)}</p>
    <div class="pa-btns"><button class="primary sm" data-pa="resume">${esc(t('ux6c.imgResume'))}</button><button class="sm" data-pa="record">${esc(t('ux6c.imgRecord'))}</button><button class="sm ghost" data-pa="cancel">${esc(t('btn.cancel'))}</button></div>`;
  document.getElementById('body').prepend(box);        // an inline notice at the top of the editor card: it covers no printed text
  const done = a => {
    box.remove(); document.removeEventListener('keydown', onKey, true);
    if (a === 'resume') setPhoto(file); else if (a === 'record') setPhoto(file, { show: false });
  };
  const onKey = e => { if (!box.isConnected) return document.removeEventListener('keydown', onKey, true); if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); done('cancel'); } };
  document.addEventListener('keydown', onKey, true);
  box.addEventListener('click', e => { const a = e.target.closest('[data-pa]')?.dataset.pa; if (a) done(a); });
  box.querySelector('button').focus();
}

export function importTheme(input, fileName){
  const p = K.parseTheme(input, { fileName });
  if (!Object.keys(p.tokens).length){ C.toast(t('toast.noTokens', { file: fileName }) + (p.ignored[0] ? ` ${p.ignored[0].key}: ${p.ignored[0].why}` : ''), 'bad'); return; }
  const id = `theme-${(p.name || 'imported').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'imported'}`;
  commit(d => {
    d.record.themes = [...(d.record.themes ?? []).filter(x => x.id !== id), { id, name: p.name || t('design.importedTheme'), tokens: p.tokens }];
    d.cur.look = id;
  }, t('undo.importTheme'));
  const fonts = Object.entries(p.tokens).filter(([k]) => k.startsWith('font-')).flatMap(([, v]) => K.unknownFonts(v));
  const n = Object.keys(p.tokens).length;
  C.toast(t('toast.themeApplied', { name: p.name || t('design.importedTheme'), n })
    + (p.ignored.length ? t('toast.themeIgnored', { n: p.ignored.length, keys: `${p.ignored.slice(0, 3).map(i => i.key).join(', ')}${p.ignored.length > 3 ? '…' : ''}` }) : '')
    + (fonts.length ? t('toast.themeFonts', { fonts: fonts.join(', ') }) : '') + t('toast.themeEnd'), p.ignored.length || fonts.length ? 'warn' : '');
  C.setView('design');
}

async function act(a, tg){
  const r = C.cur();
  switch (a){
    case 'd-pages': {
      const n = Number(tg.dataset.n);
      commit(d => { toAuto(d.record, d.cur); d.cur.pageLimit = n; }, t('design.pages'));
      return true;
    }
    case 'd-paper': {
      const f = tg.dataset.f === 'a4' ? (LANG_INFO[r.lang ?? 'en']?.a4Format ?? 'a4') : 'us-letter';
      commit(d => { d.cur.format = f; }, t('design.paper'), f === 'us-letter' && r.photo?.show ? t('toast.letterPhoto') : null);
      return true;
    }
    case 'd-tpl': { const tp = TEMPLATES.find(x => x.id === tg.dataset.t); commit(d => { d.cur.overlays = [...tp.overlays]; d.cur.theme = 'b2-marker'; }, t('undo.template', { name: tplName(tp) })); return true; }
    case 'd-set': {
      const { k, v } = tg.dataset;       // a named colour replaces the resume's own, which would hide it
      commit(d => { setDesign(d.cur, lookOf(d.cur), k, v); if (k === 'colour') delete d.cur.accent; }, t(`look.set.${k}`));
      return true;
    }
    case 'd-certs': { const lines = tg.dataset.lines === 'true'; commit(d => { setCert(d.cur, { lines }); }, t('cert.group')); return true; }
    case 'd-qr': { const { k, v } = tg.dataset; commit(d => { setQr(d.cur, { [k]: v }); }, t('qr.group')); return true; }
    case 'd-earlier': {      // an earlier look → B2 Marker with the settings that draw its labels
      const to = THEMES[0], was = lookOf(r);
      if (!was.earlier) return true;
      commit(d => { d.cur.overlays = []; d.cur.theme = 'b2-marker'; for (const [k, v] of Object.entries(was.earlier)) setDesign(d.cur, to, k, v); }, t('undo.template', { name: tplName(to) }));
      return true;
    }
    case 'd-custom': customOpen = !customOpen; C.renderBody(); if (customOpen) document.getElementById('d-color')?.focus(); return true;
    case 'd-accent': { const c = tg.dataset.c; commit(d => { if (c) d.cur.accent = c; else delete d.cur.accent; }, t('design.accent')); return true; }
    case 'd-look': { const id = tg.dataset.id; commit(d => { if (id) d.cur.look = id; else delete d.cur.look; }, t('design.theme')); return true; }
    case 'd-drop': { const id = tg.dataset.id; commit(d => { d.record.themes = (d.record.themes ?? []).filter(x => x.id !== id); for (const x of [d.cur, ...(d.resumes ?? [])]) if (x.look === id) delete x.look; }, t('undo.removeTheme'), t('toast.themeRemoved'), true); return true; }
    case 'd-import': C.pickFile('theme'); return true;
    case 'd-export': {
      const file = lookOf(r).file;
      const built = await fetch(`themes/${file}.tokens.json`).then(x => x.json()).then(j => K.parseTheme(j).tokens).catch(() => ({}));
      const base = { ...BASE_TOKENS, ...built };
      const tokens = { ...base, ...tokensOf(st().record, r) };
      const name = (st().record.themes ?? []).find(x => x.id === r.look)?.name ?? `${lookOf(r).name}${r.accent ? ` ${r.accent}` : ''}`;   // English name on purpose: it becomes a file name
      C.download(JSON.stringify(K.serialize(name, tokens), null, 2) + '\n', `${name.replace(/[^\p{L}\p{N} _.-]+/gu, ' ').trim()}.tokens.json`);
      C.toast(t('toast.themeExported'));
      return true;
    }
    case 'd-photo': C.pickFile('photo'); return true;
    case 'd-photo-rm': {
      if (!await askPhotoLocked(C.store.state)) return true;
      commit(d => { setRecordPhoto(d.record, null, d.cur); if (d.cur.photo) setResumePhoto(d.record, d.cur, { show: false }); }, t('undo.removePhoto'), t('toast.photoRemoved'), true);
      return true;
    }
    case 'd-shape': { const s = tg.dataset.s; commit(d => setResumePhoto(d.record, d.cur, { shape: s, ...(d.cur.photo ? {} : { show: true }) }), t('design.shape')); return true; }
  }
  return false;
}

// The Certifications group, shown when the resume prints any: one line or one per line, and a closing text (recipe.certLayout)
function certHtml(r){
  if (!(st().record.sections ?? []).some(x => x.kind === 'runs' && (x.content?.items ?? []).some(i => (st().record.certificates ?? []).some(c => c.id === i)))) return '';
  const c = r.certLayout ?? {}, btn = (on, l) => `<button data-act="d-certs" data-lines="${on}" aria-pressed="${!!c.lines === on}">${h(l)}</button>`;
  return groupHtml(t('cert.group'), `<div class="kv"><span class="lbl">${h('cert.layout')}</span><div class="seg fill" role="group" aria-label="${esc(t('cert.layout'))}">${btn(false, 'cert.oneLine')}${btn(true, 'cert.perLine')}</div>
    <span class="lbl">${h('cert.text')}</span><input type="text" id="d-cert-text" value="${esc(c.text ?? '')}" maxlength="80" autocomplete="off"></div><p class="note">${h('cert.note')}</p>`);
}

// The QR code group: which link in a term/value section (Portfolio) gets one, and how it is drawn (recipe.qr)
function qrHtml(r){
  const rec = st().record;
  // only what this resume prints: a section it lists, and the lines of it that are not turned off
  const off = new Set(offOf(r)), listed = new Set((r.sections ?? []).map(x => x?.id ?? x));
  const links = (rec.sections ?? []).filter(x => x.kind === 'pairs' && listed.has(x.id) && !isOmitted(rec, r, x.id))
    .flatMap(x => (x.content?.pairs ?? []).filter(fid => !off.has(fid)).flatMap(fid => { const v = chosen(rec, r, fid); return v ? webLinks(v) : []; }));
  if (!links.length) return '';
  const q = r.qr, seg = (k, list, label, on) => `<span class="lbl">${h(label)}</span><div class="seg fill" role="group" aria-label="${esc(t(label))}">${list.map(v => `<button data-act="d-qr" data-k="${k}" data-v="${v}" aria-pressed="${on === v}">${k === 'shape' ? h(`qr.shape.${v}`) : h(`qr.colour.${v}`)}</button>`).join('')}</div>`;
  const opts = [{ href: '', text: t('qr.none') }, ...links].map(l => `<option value="${esc(l.href)}"${l.href === (q?.href ?? '') ? ' selected' : ''}>${esc(l.href ? `${l.text} (${l.href.replace(/^https?:\/\//, '')})` : l.text)}</option>`).join('');
  return groupHtml(t('qr.group'), `<div class="kv"><span class="lbl">${h('qr.link')}</span><select id="d-qr-link">${opts}</select>
    ${q ? seg('shape', QR_SHAPES, 'qr.shape', q.shape ?? 'square') + seg('colour', QR_COLOURS, 'look.set.colour', q.colour ?? 'ink')
      + `<span class="lbl">${h('look.set.size')}</span><div class="seg fill" role="group" aria-label="${esc(t('look.set.size'))}">${Object.keys(QR_SIZES).map(v => `<button data-act="d-qr" data-k="size" data-v="${v}" aria-pressed="${(q.size ?? 'medium') === v}">${h(`look.size.${v}`)}</button>`).join('')}</div>` : ''}</div>
    <p class="note${q && !qrModules(q.href) ? ' bad' : ''}">${h(q && !qrModules(q.href) ? 'qr.long' : 'qr.note')}</p>`);
}

function bind(body){
  body.addEventListener('scroll', e => { const k = e.target.dataset?.row; if (k) rowX[k] = e.target.scrollLeft; }, true);
  body.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'd-photo-on'){ const on = el.checked; commit(d => setResumePhoto(d.record, d.cur, { show: on }), on ? t('undo.showPhoto') : t('undo.hidePhoto')); }
    if (el.id === 'd-cert-text'){ const text = el.value; commit(d => { setCert(d.cur, { text }); }, t('cert.group'), null, false, 'certs'); }
    if (el.id === 'd-qr-link'){ const href = el.value; commit(d => { setQr(d.cur, { href }); }, t('qr.group')); }
    if (el.id === 'd-color'){ const c = el.value.trim(), good = /^#[0-9a-f]{6}$/i.test(c); el.setAttribute('aria-invalid', String(!good)); if (good) commit(d => { d.cur.accent = c.toLowerCase(); }, t('design.accent'), null, false, 'accent'); }
  });
}

// recipe.certLayout holds only what differs from the plain one line, so a resume that never touched it prints as before
function setCert(recipe, patch){
  const n = { ...recipe.certLayout, ...patch };
  n.text = String(n.text ?? '').replace(/[\r\n<>]+/g, ' ').trim();
  if (!n.lines) delete n.lines;
  if (!n.text) delete n.text;
  if (Object.keys(n).length) recipe.certLayout = n; else delete recipe.certLayout;
}

// recipe.qr holds the address and only what differs from the plain square ink code of medium size; no address, no key
function setQr(recipe, patch){
  const n = { ...recipe.qr, ...patch };
  if (!n.href){ delete recipe.qr; return; }
  const out = { href: n.href };
  for (const [k, dflt] of [['shape', 'square'], ['colour', 'ink'], ['size', 'medium']]) if (n[k] && n[k] !== dflt) out[k] = n[k];
  recipe.qr = out;
}

const api = { views: { design: designView }, act, bind, setPhoto, togglePhoto, askPhoto, importTheme, extraCss, tokensOf };
