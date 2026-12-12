// The Design view: pages, paper, template, accent, theme import and export, and the photo.
// All per resume, except the photo and imported themes, which live once in the record.
// The look settings (`recipe.design`), an imported theme (`recipe.look`) and the accent become one CSS block (lookCss) that the
// sheet and the exports add after the base theme. None touches the renderer.

import * as K from '../model/tokens.js';
import { designOf, lookCss, tokensOf, setDesign, offersOf, PRESETS, FONTS, SIZES, DENSITIES, COLOURS, WORDS, PAGE_NUMBERS, LINKS } from '../model/design.js';
import { LAYOUT, layoutOf, offersColumns, setLayout } from '../model/columns.js';
import { THEMES, lookOf } from '../themes.js';
import { toAuto, setPhoto as setResumePhoto, setRecordPhoto } from '../model/resume.js';
import { t, h, errText, keyed } from '../i18n/index.js';
import { askPhotoLocked } from './ask.js';
import { LANG_INFO } from '../model/lang.js';
import { delBtn } from './parts.js';
import { icon } from './icons.js';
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

// The Look view: one collapsible group per kind of choice (Template, Text, Colour, Paper and pages, then what only some resumes print,
// then the theme files). A closed group's head says what is chosen in it, so the whole view fits on a screen closed. Every choice is a
// tile that draws what it does (a heading's style, the line spacing, the paper), and hovering one shows the page with it (bind).
const openGroups = new Set(['tpl']);       // which groups are open; kept while the body is drawn again at every change
const tile = (attrs, on, glyph, label, { title = '', aria = '', dflt = false, off = false } = {}) =>
  `<button class="lt" ${attrs} aria-pressed="${on}"${off ? ' disabled' : ''}${title ? ` title="${esc(title)}"` : ''}${aria ? ` aria-label="${esc(aria)}"` : ''}>${glyph}<span>${label}${dflt ? '<i class="dflt" aria-hidden="true"></i>' : ''}</span></button>`;
const tiles = (label, inner, cls = '') => `<div class="lrow"><span class="lbl">${h(label)}</span><div class="lts ${cls}" role="group" aria-label="${esc(t(label))}">${inner}</div></div>`;
const gl = (kind, v = '', style = '', text = '') => `<i class="gl gl-${kind}${v ? ` gl-${kind}-${v}` : ''}" aria-hidden="true"${style ? ` style="${esc(style)}"` : ''}>${text}</i>`;
const grp = (id, ic, title, now, inner) => `<details class="sgroup lk" data-g="${id}"${openGroups.has(id) ? ' open' : ''}><summary class="sgh"><span class="lk-ic">${ic}</span><span class="lk-t">${esc(title)}</span><span class="lk-now">${esc(now)}</span>${icon('caret')}</summary><div class="lk-in">${inner}</div></details>`;
const PAPER = { 'us-letter': '8.5 × 11 in', a4: '210 × 297 mm' };

// The look's own groups: Template (with its section headings), Text and Colour. Only what the look offers is drawn, its default marked.
function lookGroups(r, look){
  const L = look.design, D = designOf(r, look);
  const letter = r.format === 'us-letter';
  const set = (k, v) => `data-act="d-set" data-k="${k}" data-v="${v}"`;
  const sizeOf = id => (L.sizes ?? SIZES)[id] ?? SIZES[id];
  const colourOn = !r.accent && D.colour;
  const shade = r.accent ?? COLOURS[D.colour][0];
  const chk = K.accentCheck(shade, '#1a1a1a');
  const dflt = t('look.default');
  const sizeWhy = (letter ? h('look.sizeLetter') : L.sizes ? h('look.sizeFull', { px: Math.min(...Object.values(L.sizes)) }) : '').replace(/<[^>]*>/g, '');
  const presets = L.presets ?? Object.keys(PRESETS), fonts = L.fonts ?? Object.keys(FONTS);
  const face = FONTS[D.fonts]?.head ?? '';
  const style = look.earlier ? '' : tiles('look.set.preset', presets.map(id => tile(set('preset', id), D.preset === id, gl('ps', id), h(`look.preset.${id}`),
    { title: t(`look.presetNote.${id}`), aria: id === L.preset ? `${t(`look.preset.${id}`)}, ${dflt}` : '', dflt: id === L.preset })).join(''), 'four')
    + (look.earlier ? '' : tiles('look.set.marks', offersOf(look, r.format).marks.map(id => tile(set('marks', id), D.marks === id, gl('mk', id), h(`look.marks.${id}`))).join(''), 'three'));
  const text = tiles('look.set.fonts', fonts.map(id => tile(set('fonts', id), D.fonts === id, gl('aa', 'font', `font-family:${FONTS[id].head}`, 'Aa'),
      `<span class="sample" style="font-family:${esc(FONTS[id].head)}">${esc(FONTS[id].short)}</span>`, { title: `${FONTS[id].name}${id === L.font ? ` · ${dflt}` : ''}`, dflt: id === L.font })).join(''), 'three')
    + tiles('look.set.size', Object.keys(SIZES).map((id, i) => { const off = (id === 'small' && letter) || (L.sizes && !(id in L.sizes));
      return tile(set('size', id), D.size === id, gl('aa', 'size', `font-family:${face};font-size:${12 + i * 4}px`, 'Aa'), `${h(`look.size.${id}`)} <small>${sizeOf(id)}px</small>`, { off, title: off ? sizeWhy : '' }); }).join(''), 'three')
    + tiles('look.set.density', Object.keys(DENSITIES).map(id => tile(set('density', id), D.density === id, gl('dn', id), h(`look.density.${id}`), { title: t(`look.densityNote.${id}`) })).join(''), 'three');
  const colour = `<div class="lrow"><span class="lbl">${h('look.set.colour')}</span><div class="sws" title="${esc(t('look.colourNote'))}">${Object.entries(COLOURS).map(([id, [screen, print]]) => { const title = t('look.colourTitle', { name: t(`look.colour.${id}`), screen, print });
        return `<button class="swatch split" style="background:linear-gradient(90deg,${screen} 50%,${print} 50%)" ${set('colour', id)} aria-pressed="${colourOn === id}" aria-label="${esc(title)}" title="${esc(title)}"></button>`; }).join('')}
      <button type="button" class="swatch custom press" data-tier="tertiary" data-act="d-custom" aria-expanded="${customOpen}" aria-controls="d-hexrow" title="${esc(t('design.anyColour'))}" aria-label="${esc(t('design.pickColour'))}"></button>
      ${r.accent ? `<button class="sm ghost" data-act="d-accent" data-c="">${h('design.themesOwn')}</button>` : ''}</div>
      ${customOpen ? `<div class="hexrow" id="d-hexrow"><label class="field"><span class="lbl inline">${h('ux6f.hexColour')}</span><input type="text" id="d-color" value="${esc(shade)}" maxlength="7" spellcheck="false" autocomplete="off"></label></div>` : ''}
      ${chk.ok && !customOpen ? '' : `<p class="note ${chk.ok ? '' : 'bad'}">${chk.ok ? h('design.contrastOk', { r: chk.ratio.toFixed(1) }) : h('design.contrastBad', { r: chk.ratio?.toFixed(1) })}</p>`}</div>`
    + tiles('look.set.words', WORDS.map(id => tile(set('words', id), D.words === id, gl('kw', id), h(`look.words.${id}`))).join(''), 'three')
    + tiles('look.set.links', LINKS.map(id => tile(set('links', id), D.links === id, gl('ln', id), h(`look.links.${id}`), { title: t('look.linksNote') })).join(''), 'three');
  return {
    style,
    text: { now: [FONTS[D.fonts]?.short, t(`look.size.${D.size}`), t(`look.density.${D.density}`)].filter(Boolean).join(' · '), html: text },
    colour: { now: [r.accent ?? t(`look.colour.${D.colour}`), t(`look.words.${D.words}`)].join(' · '), html: colour },
    shade,
  };
}

// Layout: one column or two, then how the two stand. Only the first row draws whole pages, since only it changes the whole page; every
// other choice is a short row whose icon zooms in on the one part it changes: the side's width, the gap, the top, which pages.
const R = (x, y, w, h, c, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${c}"${rx ? ` rx="${rx}"` : ''}/>`;
const LN = (x, y, w, n, c, gap = 3.6, ht = 1.6) => Array.from({ length: n }, (_, i) => R(x, y + i * gap, i % 3 === 2 ? +(w * .7).toFixed(1) : w, ht, c)).join('');
// drawn for the side on the right; a side on the left mirrors the icon (.zi-l). Classes: p paper, g grey lines, f faint, k ink, y the colour, t its tint
const ZOOM = {
  width: v => { const sw = v === 'wide' ? 15 : 8.5, sx = 33 - sw;
    return [36, 28, R(3, 6, 30, 20, 'p', 1.5) + LN(6, 9.5, 24 - sw, 5, 'f') + R(sx + .5, 6.5, sw - 1, 19, 't') + LN(sx + 2.5, 9.5, sw - 5, 5, 'y')
      + R(sx + .5, 1.9, sw - 1, 1.2, 'k') + R(sx + .5, .5, 1, 4, 'k') + R(sx + sw - 1.5, .5, 1, 4, 'k')]; },
  between: v => [36, 28, R(.5, 2.5, 35, 23, 'p', 1.5) + (v === 'panel' ? R(21, 3, 14.5, 22, 't') : '') + LN(3, 6, 14, 5, 'g', 3.8, 1.8)
      + LN(23, 6, 10, 5, v === 'panel' ? 'k' : 'y', 3.8, 1.8) + (v === 'rule' ? R(19, 4, 1.1, 20, 'k') : '')],
  head: v => [36, 32, R(1, 1, 34, 30, 'p', 1.5) + (v === 'across'
      ? R(4, 4, 14, 3.4, 'k') + R(23, 3.5, 9, 1.6, 'g') + R(25, 6.5, 7, 1.6, 'g') + R(3, 10.5, 30, 1, 'k') + LN(4, 14, 17, 5, 'f') + LN(26, 14, 7, 5, 'f')
      : R(4, 4, 13, 3.4, 'k') + LN(4, 10, 17, 6, 'f') + `<circle cx="29.5" cy="6.5" r="3.2" class="k"/>` + R(26, 12, 7, 1.6, 'k') + R(26, 15, 6, 1.6, 'k') + LN(26, 20, 7, 3, 'f') + R(23, 3, .8, 26, 'f'))],
  // three pages: the side column a solid strip of the colour on each page that has it
  // (page 1 stays first: only the strip moves to the left, so these are not mirrored)
  pages: (v, left) => [44, 22, [0, 1, 2].map(i => { const x = 1 + i * 12.5, on = i === 0 || v === 'every';
      return R(x, 1, 11, 16, 'p', 1) + (on ? LN(x + (left ? 4.6 : 1.8), 3.5, 5, 4, 'g', 3, 1.3) + R(x + (left ? .5 : 7.4), 1.5, 3.1, 15, 'y') : LN(x + 1.8, 3.5, 7.4, 4, 'g', 3, 1.3)); }).join('')],
};
const zoom = (k, v, left) => { const [w, ht, d] = ZOOM[k](v, left), vh = k === 'pages' ? '0 0 38 18' : `0 0 ${w} ${ht}`;
  return `<svg class="zi${left && k !== 'pages' ? ' zi-l' : ''}" width="${w}" height="${ht}" viewBox="${vh}" aria-hidden="true">${d}</svg>`; };
function layoutGroup(r, look){
  // an earlier look has no columns: the group says so, with the same switch as Template
  if (!offersColumns(look)) return look.earlier ? grp('layout', icon('columns'), t('look.grp.layout'), t('look.side.none'),
    `<p class="note">${h('look.noColumns', { name: tplName(look) })}</p><div class="btns"><button class="sm" data-act="d-earlier">${h('look.earlierBtn', { name: tplName(THEMES[0]) })}</button></div>`) : '';
  const L = layoutOf(r, look), lay = (k, v) => `data-act="d-lay" data-k="${k}" data-v="${v}"`;
  const base = L ?? { side: 'none', width: 'narrow', between: 'rule', head: 'sidebar', pages: 'first' };
  const page = P => `<i class="gl gl-cl" aria-hidden="true"><b class="mp s-${P.side} w-${P.width} b-${P.between} h-${P.head}"></b></i>`;
  const name = { side: v => h(`look.side.${v}`), width: v => h(`look.width.${v}`), between: v => h(`look.between.${v}`), head: v => h(`look.head.${v}`), pages: v => h(`look.pages.${v}`) };
  const left = L?.side === 'left';
  const row = (k, lbl) => tiles(lbl, LAYOUT[k].map(v => tile(lay(k, v), L?.[k] === v, zoom(k, v, left), name[k](v))).join(''), `rows ${LAYOUT[k].length === 3 ? 'three' : 'two'}`);
  const sub = (lbl, inner) => `<div class="lsub"><span class="lsub-t">${h(lbl)}</span>${inner}</div>`;
  // one column, then the side on the left and on the right, in the order they stand on the page
  const html = tiles('look.set.columns', ['none', 'left', 'right'].map(v => tile(lay('side', v), (L?.side ?? 'none') === v, page({ ...base, side: v }), name.side(v))).join(''), 'three')
    + (L ? sub('look.lay.side', row('width', 'look.set.width') + row('between', 'look.set.between'))
      + sub('look.lay.page', (look.design.layouts.head ? '' : row('head', 'look.set.head')) + row('pages', 'look.set.colPages'))
      + `<div class="btns"><button class="sm" data-act="d-arrange" title="${esc(t('cols.arrangeNote'))}">${h('cols.arrange')}</button></div>` : '');
  const now = L ? [t(`look.side.${L.side}`), t(`look.width.${L.width}`), t(`look.between.${L.between}`)].join(' · ') : t('look.side.none');
  return grp('layout', icon('columns'), t('look.grp.layout'), now, html);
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
  const G = tpl.design ? lookGroups(r, tpl) : null;
  const numbers = designOf(r, tpl)?.pageNumbers;
  const limit = manual ? -1 : (r.pageLimit ?? 1);
  const pagesName = { 1: t('design.onePage'), 2: t('design.twoPages'), 0: t('design.anyPages') }[limit] ?? '';
  // the drawings take the resume's own colour
  const tint = G ? ` style="--sample-1:${esc(G.shade)};--sample-1-soft:color-mix(in srgb, ${esc(G.shade)} 60%, #fff)"` : '';
  const paper = tiles('design.paper', [['us-letter', 'paper.letter'], ['a4', 'paper.a4']].map(([f, l]) =>
      tile(`data-act="d-paper" data-f="${f}"`, (f === 'a4') === a4, gl('pp', f === 'a4' ? 'a4' : 'letter'), `${h(l)} <small>${PAPER[f]}</small>`)).join(''), 'two')
    + `<div class="lrow"><span class="lbl">${h('design.pages')}</span><div class="lts three" role="group" aria-label="${esc(t('design.pages'))}" title="${esc(fitNote)}">${[[1, t('design.onePage')], [2, t('design.twoPages')], [0, t('design.anyPages')]].map(([n, l]) =>
      tile(`data-act="d-pages" data-n="${n}"`, limit === n, gl('pg', String(n)), esc(l))).join('')}</div></div>`
    + (numbers ? `<div class="lrow"><span class="lbl">${h('look.set.pageNumbers')}</span><div class="lts three" role="group" aria-label="${esc(t('look.set.pageNumbers'))}" title="${esc(t('look.pageNumbersNote'))}">${PAGE_NUMBERS.map(v =>
      tile(`data-act="d-set" data-k="pageNumbers" data-v="${v}"`, numbers === v, gl('pn', v, '', v === 'off' ? '' : `${v === 'full' ? '<b></b>' : ''}1 / 2`), h(`look.pageNumbers.${v}`))).join('')}</div></div>` : '')
    + (manual || r.pageLimit === 0 ? `<p class="note">${manual ? h('design.manualNote', { n: r.pages.length }) : h('design.flowNote')}</p>` : '');
  const tplHtml = `<div class="tpls" role="group" aria-label="${esc(t('design.template'))}">${TEMPLATES.map(x => `<button class="tpl" data-act="d-tpl" data-t="${x.id}" aria-pressed="${tpl?.id === x.id}" title="${esc(tplNote(x))}"><i class="tpl-${x.id}"></i>${esc(tplName(x))}</button>`).join('')}</div>
    ${tpl.earlier ? `<p class="note">${h('look.earlier', { name: tplName(tpl) })}</p><div class="btns"><button class="sm" data-act="d-earlier">${h('look.earlierBtn', { name: tplName(THEMES[0]) })}</button></div>` : ''}
    ${G?.style ?? ''}`;
  const filesHtml = `<div class="list">${['', ...themes.map(x => x.id)].map(id => { const th = themes.find(x => x.id === id);
      return `<button class="item ${(r.look ?? '') === id ? 'is-cur' : ''}" data-act="d-look" data-id="${esc(id)}"><span>${esc(th ? th.name : t('design.templatesOwn'))}</span><span class="muted small">${th ? h('design.tokensImported', { n: Object.keys(th.tokens).length }) : h('design.builtIn')}</span></button>`; }).join('')}</div>
    ${fontWarn.length ? `<p class="note bad">${h('design.fontWarn', { fonts: fontWarn.join(', '), n: fontWarn.length })}</p>` : ''}
    <div class="btns"><button class="sm" data-act="d-import">${h('design.import')}</button><button class="sm ghost" data-act="d-export">${h('design.export')}</button>${look ? delBtn(`data-act="d-drop" data-id="${esc(look.id)}"`, t('design.removeX', { name: look.name })) : ''}</div>`;
  if (look) openGroups.add('files');       // an imported theme is in use: say so
  const tplNow = [tplName(tpl), G ? t(`look.preset.${designOf(r, tpl).preset}`) : ''].filter(Boolean).join(' · ');
  return `<h2 class="title">${h('head.design')}</h2>
    <div class="lkv"${tint}>
    ${grp('tpl', icon('cards'), t('design.template'), tplNow, tplHtml)}
    ${G ? grp('text', '<b class="lk-aa">Aa</b>', t('look.grp.text'), G.text.now, G.text.html) : ''}
    ${G ? grp('colour', icon('design'), t('look.set.colour'), G.colour.now, G.colour.html) : ''}
    ${layoutGroup(r, tpl)}
    ${grp('paper', icon('document'), t('uxs.paperPages'), `${t(a4 ? 'paper.a4' : 'paper.letter')} · ${pagesName}`, paper)}
    ${certHtml(r)}
    ${qrHtml(r)}
    ${grp('files', icon('fileout'), t('design.theme'), look ? look.name : t('design.templatesOwn'), filesHtml)}
    </div>
    <p class="note lk-photo">${icon('photo', { role: 'inline' })} ${h('ux6g.photoMoved')} <button class="sm ghost" data-act="select-header">${h('career.step1')}</button></p>`;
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

// The choices a hover can preview, as changes to a draft ({ record, cur }): the click commits the same change
const CHANGE = {
  'd-paper': (d, s) => { d.cur.format = s.f === 'a4' ? (LANG_INFO[d.cur.lang ?? 'en']?.a4Format ?? 'a4') : 'us-letter'; },
  'd-tpl': (d, s) => { d.cur.overlays = [...TEMPLATES.find(x => x.id === s.t).overlays]; d.cur.theme = 'b2-marker'; },
  'd-set': (d, s) => { setDesign(d.cur, lookOf(d.cur), s.k, s.v); if (s.k === 'colour') delete d.cur.accent; },      // a named colour replaces the resume's own, which would hide it
  'd-certs': (d, s) => setCert(d.cur, { lines: s.lines === 'true' }),
  'd-qr': (d, s) => setQr(d.cur, { [s.k]: s.v }),
  'd-lay': (d, s) => setLayout(d.cur, s.k, s.k === 'side' && s.v === 'none' ? null : s.v),
};

async function act(a, tg){
  const r = C.cur();
  switch (a){
    case 'd-pages': {
      const n = Number(tg.dataset.n);
      commit(d => { toAuto(d.record, d.cur); d.cur.pageLimit = n; }, t('design.pages'));
      return true;
    }
    case 'd-paper': case 'd-tpl': case 'd-set': case 'd-certs': case 'd-qr': {
      if (C.ui.preview) await C.endPreview();      // a paper previewed under the pointer changed the page's frame: back to the resume's first
      const ds = { ...tg.dataset };
      const label = a === 'd-paper' ? t('design.paper') : a === 'd-tpl' ? t('undo.template', { name: tplName(TEMPLATES.find(x => x.id === ds.t)) })
        : a === 'd-set' ? t(`look.set.${ds.k}`) : t(a === 'd-certs' ? 'cert.group' : 'qr.group');
      commit(d => CHANGE[a](d, ds), label, a === 'd-paper' && ds.f !== 'a4' && r.photo?.show ? t('toast.letterPhoto') : null);
      return true;
    }
    case 'd-lay': {      // turning columns on arranges the short sections at once (one step to undo)
      if (C.ui.preview) await C.endPreview();
      const ds = { ...tg.dataset }, was = !!layoutOf(r), d = { record: st().record, cur: structuredClone(r) };
      CHANGE['d-lay'](d, ds);
      const R = !was && layoutOf(d.cur) ? await C.arrange(d.cur) : d.cur;
      commit(x => { if (R.layout) x.cur.layout = structuredClone(R.layout); else delete x.cur.layout; }, t('look.grp.layout'));
      return true;
    }
    case 'd-arrange': {      // the sections placed by hand are free again; locked ones keep their place
      const R = await C.arrange(structuredClone(r), { unpin: true });
      commit(x => { x.cur.layout = structuredClone(R.layout); x.cur.sections = structuredClone(R.sections); }, t('cols.arrange'));
      return true;
    }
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
  return grp('certs', icon('certificates'), t('cert.group'), t(c.lines ? 'cert.perLine' : 'cert.oneLine'), `<div class="kv"><span class="lbl">${h('cert.layout')}</span><div class="seg fill" role="group" aria-label="${esc(t('cert.layout'))}">${btn(false, 'cert.oneLine')}${btn(true, 'cert.perLine')}</div>
    <label class="lbl" for="d-cert-text">${h('cert.text')}</label><input type="text" id="d-cert-text" value="${esc(c.text ?? '')}" maxlength="80" autocomplete="off"></div><p class="note">${h('cert.note')}</p>`);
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
  return grp('qr', icon('external'), t('qr.group'), q ? (links.find(l => l.href === q.href)?.text ?? q.href) : t('qr.none'), `<div class="kv"><span class="lbl">${h('qr.link')}</span><select id="d-qr-link">${opts}</select>
    ${q ? seg('shape', QR_SHAPES, 'qr.shape', q.shape ?? 'square') + seg('colour', QR_COLOURS, 'look.set.colour', q.colour ?? 'ink')
      + `<span class="lbl">${h('look.set.size')}</span><div class="seg fill" role="group" aria-label="${esc(t('look.set.size'))}">${Object.keys(QR_SIZES).map(v => `<button data-act="d-qr" data-k="size" data-v="${v}" aria-pressed="${(q.size ?? 'medium') === v}">${h(`look.size.${v}`)}</button>`).join('')}</div>` : ''}</div>
    <p class="note${q && !qrModules(q.href) ? ' bad' : ''}">${h(q && !qrModules(q.href) ? 'qr.long' : 'qr.note')}</p>`);
}

function bind(body){
  // one group open at a time, as an accordion: a group opened by hand closes the others, whose heads say what they hold
  body.addEventListener('click', e => { const sm = e.target.closest?.('details.lk > summary'); if (sm && !sm.parentElement.open) for (const d of body.querySelectorAll('details.lk[open]')) if (d !== sm.parentElement) d.open = false; }, true);
  body.addEventListener('toggle', e => { const g = e.target.dataset?.g; if (g && e.target.matches('details.lk')) e.target.open ? openGroups.add(g) : openGroups.delete(g); }, true);      // (toggle does not bubble: caught on the way down)
  // A choice under the pointer or the focus is shown on the page before it is clicked: the same change on a copy of the resume
  // (shell's previewRecipe, as another resume under the pointer is), and the page comes back when the pointer leaves the tiles.
  const PV = '[data-act=d-set], [data-act=d-tpl], [data-act=d-paper], [data-act=d-certs], [data-act=d-qr], [data-act=d-lay]';
  let pvOn = null, pvT = 0;
  const enter = b => {
    if (b === pvOn) return;
    pvOn = b; clearTimeout(pvT);
    pvT = setTimeout(() => {
      if (b.getAttribute('aria-pressed') === 'true' || b.disabled) return C.endPreview();
      const d = { record: st().record, cur: structuredClone(C.cur()) };
      try { CHANGE[b.dataset.act](d, b.dataset); } catch { return; }       // (a locked layout: nothing to show)
      C.previewRecipe(d.cur);
    }, 70);
  };
  const leave = () => { if (!pvOn) return; pvOn = null; clearTimeout(pvT); pvT = setTimeout(() => C.endPreview(), 120); };
  body.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const b = e.target.closest?.(PV); if (b && body.contains(b)) enter(b); else leave(); });
  body.addEventListener('pointerleave', leave);
  body.addEventListener('focusin', e => { const b = e.target.closest?.(PV); if (b && e.target.matches(':focus-visible')) enter(b); });
  body.addEventListener('focusout', e => { if (!e.relatedTarget?.closest?.(PV)) leave(); });
  body.addEventListener('click', e => { if (e.target.closest?.(PV)){ clearTimeout(pvT); pvOn = null; } }, true);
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
