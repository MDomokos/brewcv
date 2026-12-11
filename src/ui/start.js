// The start screen, built from the editor's own layout.
//   - the header area: the logo, the name, the Tea and Coffee cups and the light and dark button, the title and the tagline; the inspector area:
//     the three ways in and the interface language; the footer area: the four "Yours to keep" points, each opening its sentence in a popover, and
//     "Why JSON?" opening its four points the same way (all drawn bare on the canvas: src/ui/intro-side.css); and the page area, where the story
//     of how it works plays (src/ui/story.js): one career file, a page pulled from it, any look, a resume for every job.
// Everything is drawn from tokens (src/ui/start.css). The three ways in change state rather than screens: the grey lines become the
// real page (shell.js).

import { t, h, tIn, uiLang } from '../i18n/index.js';
import { icon } from './icons.js';
import { logoBtn, drink, themePref, resolveTheme } from './drink.js';
import * as fx from './buttonfx.js';
import { play } from './motion.js';
import * as story from './story.js';


const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "JSON Resume" (also spelled JSON-Resume) links to the schema wherever it is named
export const jr = html => html.replace(/JSON[- ]Resume/, m => `<a class="oblink" href="https://jsonresume.org/schema" target="_blank" rel="noopener noreferrer">${m}</a>`);

// ---- the words ----
const ICON = d => `<svg class="obico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
// each point: its icon, the short line that shows, then the title and the sentence that open in a popover
const TILES = [
  [ICON('<path d="M8 4C5 4 5 6 5 8v2c0 1-1 2-2 2 1 0 2 1 2 2v2c0 2 0 4 3 4M16 4c3 0 3 2 3 4v2c0 1 1 2 2 2-1 0-2 1-2 2v2c0 2 0 4-3 4"/>'), 'intro.k1', 'onb.t1h', 'onb.t1'],
  [ICON('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), 'intro.k2', 'onb.t2h', 'onb.t2'],
  [ICON('<path d="M4 9a12 12 0 0 1 16 0M7 12.5a8 8 0 0 1 10 0M10 16a4 4 0 0 1 4 0"/><circle cx="12" cy="19" r="1"/><path d="M4 4l16 16"/>'), 'onb.t3h', 'onb.t3h', 'onb.t3'],
  [ICON('<path d="M12 4v10m0 0-4-4m4 4 4-4M5 19h14"/>'), 'onb.t4h', 'onb.t4h', 'onb.t4'],
];

// ---- the header area, the inspector area, the footer area ----
// the two cups are the Tea and Coffee switch, the sun and moon the light and dark one; the logo keeps asking about the drink too
const CUPS = {
  tea: '<path d="M3.5 10.5h13v1.5a6.5 6.5 0 0 1-13 0z"/><path d="M16.5 12h1.4a2.4 2.4 0 0 1 0 4.8h-2"/><path d="M2.5 21h15"/><path class="stm" d="M7 3.2c-.9 1 .9 2 0 3.2M11 3.2c-.9 1 .9 2 0 3.2"/><path class="liq" d="M3.5 10.5h13v1.5H3.5z"/>',
  coffee: '<path d="M4.5 8h11v8.5a3.5 3.5 0 0 1-3.5 3.5H8a3.5 3.5 0 0 1-3.5-3.5z"/><path d="M15.5 10.2h1.2a2.8 2.8 0 0 1 0 5.6h-1.2"/><path class="stm" d="M7.5 2.5c-.9 1 .9 2 0 3.2M11.5 2.5c-.9 1 .9 2 0 3.2"/><path class="liq" d="M4.5 8h11v3h-11z"/>',
};
const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>';
// A language chip under the pointer previews its language on the hero and the line under it alone (the interface's own language changes on a click).
// The block holds its height meanwhile, so nothing below it moves; the catalogue of `lang` must be loaded.
const PREVIEW = [['.obhero', 'onb.hero'], ['.obsub', 'onb.intro']];
function endPreview(){ const box = document.querySelector('.obtxt'); if (box){ delete box.dataset.pv; box.style.height = ''; } }
export function preview(lang){
  const box = document.querySelector('.obtxt'); if (!box) return;
  const on = !!lang && lang !== uiLang();
  if (!on && !box.dataset.pv) return;
  if (on && !box.dataset.pv) box.style.height = `${box.offsetHeight}px`;
  for (const [sel, key] of PREVIEW){
    const e = box.querySelector(sel); if (!e) continue;
    if (on) e.textContent = tIn(lang, key); else e.innerHTML = h(key);
    play(e, { opacity: [0, 1] }, { ms: 'fast', key: `pv-${sel}`, name: 'lang-preview' });
  }
  if (on) box.dataset.pv = lang; else endPreview();
}

const MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
const glyph = (d, cls = '') => `<svg class="obic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const cup = (d, key) => `<button type="button" class="obcup" data-act="drink-set" data-m="${d}" data-ht="${key}" title="${esc(t(key))}" aria-label="${esc(t(key))}" aria-pressed="${drink() === d}">${glyph(CUPS[d])}</button>`;

export const headHtml = () => `<div class="obhead"><div class="obrow"><span class="oblogo">${logoBtn(42, { base: 'oblogobtn' })}<span>BrewCV</span></span>
  <div class="obswitch"><div class="obcups" role="group" data-hl="intro.drinks" aria-label="${esc(t('intro.drinks'))}">${cup('tea', 'm11.tea')}${cup('coffee', 'm11.coffee')}</div>
    <button type="button" class="obsun" data-act="theme-toggle" data-ht="intro.dark" title="${esc(t('intro.dark'))}" aria-label="${esc(t('intro.dark'))}" aria-pressed="${resolveTheme(themePref()) === 'dark'}">${glyph(SUN, 'sun')}${glyph(MOON, 'moon')}</button></div></div>
  <div class="obtxt"><h2 class="obhero" data-h="onb.hero">${h('onb.hero')}</h2><p class="obsub" data-h="onb.intro">${h('onb.intro')}</p></div></div>`;

// the three ways in are told apart by their shape (src/ui/intro-side.css): bringing in old resumes first, as most people have some. Each has a label and, where the
// column is tall, a second line that says what it does; the first says it at every height
// (it is the button's hint where it is not). A wrapper holds each still, the layer inside it leans toward the pointer (src/ui/buttonfx.js), and the first has
// a string (Tea only) that hangs from its hole.
const way = (cls, act, key, note, extra = '') => `<div class="obw ${cls}">${extra}<div class="obmv"><button class="obb${cls === 'p' ? ' primary' : ''}" data-act="${act}" data-ht="${note}" title="${esc(t(note))}"><span class="obtx"><span data-h="${key}">${h(key)}</span><small class="obnote" data-h="${note}">${h(note)}</small></span></button></div></div>`;

export function bodyHtml({ langs, current }){
  return `<div class="obstart">
    <div class="obgap" id="obgap" aria-hidden="true"></div>
    <div class="obchoices">
      ${way('p', 'ob-import', 'onb.import', 'onb.importNote', '<svg class="obstr" viewBox="0 0 130 80" aria-hidden="true"><path d=""/></svg>')}
      ${way('s', 'ob-scratch', 'onb.scratch', 'onb.scratchNote')}
      ${way('t', 'ob-example', 'onb.example', 'onb.exampleNote')}
    </div>
    <div class="obgap" id="obgap2" aria-hidden="true"></div>
    <div class="oblangrow"><span class="obeye" data-h="intro.lang">${h('intro.lang')}</span>
      <ul class="oblangs" aria-label="${esc(t('ux3.startLangs'))}">${langs.map(([l, name]) => `<li><button lang="${l}" class="oblang${l === current ? ' on' : ''}" data-act="ob-intro-lang" data-l="${l}" aria-pressed="${l === current}" aria-label="${esc(name)}" title="${esc(name)}">${l.toUpperCase()}</button></li>`).join('')}</ul></div>
  </div>`;
}

// Yours to keep: a heading with the Why JSON? pill, and four short lines that are links in all but name: pointing at one, focusing it or clicking it opens its
// sentence in a popover (bindSide, below). The words of both popovers are the catalogue's, as they were when they showed in the open.
export const footHtml = () => `<section class="obkeep"><div class="obkhead"><h3 data-h="onb.keepHead">${h('onb.keepHead')}</h3>
    <button type="button" class="obwhy" aria-expanded="false" aria-controls="obwhypop" data-h="onb.whyJson">${h('onb.whyJson')}</button></div>
  <div class="obpop" id="obwhypop"><ul>${['onb.why1', 'onb.why2', 'onb.why3', 'onb.why4'].map(k => `<li data-h="${k}"${k === 'onb.why3' ? ' data-jr' : ''}>${k === 'onb.why3' ? jr(h(k)) : h(k)}</li>`).join('')}</ul>
    <a href="https://stephango.com/file-over-app" target="_blank" rel="noopener noreferrer"><span data-h="onb.whyLink">${h('onb.whyLink')}</span> ${icon('external', { role: 'inline' })}</a></div>
  <ul class="obkl">${TILES.map(([ic, lk, hk, tk], i) => `<li class="obkp"><button type="button" class="obkb" aria-expanded="false" aria-controls="obkp${i}">${ic}<span data-h="${lk}">${h(lk)}</span></button>
    <div class="obpop" id="obkp${i}"><b data-h="${hk}">${h(hk)}</b><span data-h="${tk}"${hk === 'onb.t1h' ? ' data-jr' : ''}>${hk === 'onb.t1h' ? jr(h(tk)) : h(tk)}</span></div></li>`).join('')}</ul></section>`;

// ---- the picture: the story (src/ui/story.js) ----
export const { stageHtml, mount, unmount, begin, setStep, replay, act, current } = story;

// the words change language in place (nothing is drawn again, so the chips stay under the pointer)
export function retext(){
  const lg = uiLang();
  endPreview();
  document.querySelectorAll('#head [data-h], #body [data-h], #foot [data-h]').forEach(e => {
    if (e.dataset.lg === lg) return;
    e.dataset.lg = lg;
    const v = h(e.dataset.h);
    e.innerHTML = 'jr' in e.dataset ? jr(v) : v;
  });
  // a hint or a name for the screen reader, on a control that has no words of its own
  document.querySelectorAll('#head [data-ht], #body [data-ht], #foot [data-ht], #head [data-hl]').forEach(e => {
    if (e.dataset.lg === lg) return;
    e.dataset.lg = lg;
    const v = t(e.dataset.ht ?? e.dataset.hl);
    if (e.dataset.ht) e.title = v;
    if (e.hasAttribute('aria-label')) e.setAttribute('aria-label', v);
  });
  story.retext();
}

// ---- the column's rows follow the picture's ----
// The board (src/ui/story.js) says where its career file starts: --ways-top on the body, the screen y of the file's top edge (and --lang-top, where its
// first line is, for the language row), and an introlayout event whenever they change. The gaps grow so the ways in and the language chips start there;
// before the board has said, and on a phone, they are their least.
const metric = name => parseFloat(getComputedStyle(document.body).getPropertyValue(name));
// A tall column (ROOMY_H layout px) also says what each way in does and shows Yours to keep in full, right after the languages (body.intro-roomy); a short
// one keeps the one-line ways in and the icons at its foot. The rows follow the picture's where they can: when the extra lines would overflow the column,
// the alignment gives way before anything is cut, and the column keeps the short form if even that is not enough.
const ROOMY_H = 800;
export function fit(){
  const g1 = document.getElementById('obgap'), g2 = document.getElementById('obgap2'), ways = document.querySelector('.obchoices'), col = document.getElementById('col');
  if (!g1 || !g2 || !ways || !col) return;
  if (document.body.classList.contains('intro-top')){ g1.style.height = g2.style.height = ''; document.body.classList.remove('intro-roomy'); chrome(col); return; }
  const phone = document.body.dataset.phone === 'true', top = metric('--ways-top'), lang = metric('--lang-top');
  const z = !phone && document.body.classList.contains('intro-hug') ? metric('--hug-z') || 1 : 1;      // the column is zoomed: its lengths are the screen's over z
  const cut = () => col.scrollHeight - col.clientHeight > 1;
  const gaps = () => {
    g1.style.height = !phone && top ? `${Math.max(18, (top - g1.getBoundingClientRect().top) / z)}px` : '';
    g2.style.height = !phone && lang ? `${Math.max(28, (lang - ways.getBoundingClientRect().bottom) / z)}px` : '';
    for (const [g, min] of [[g2, 28], [g1, 18]]) if (!phone && cut()) g.style.height = `${Math.max(min, g.getBoundingClientRect().height / z - (col.scrollHeight - col.clientHeight))}px`;
  };
  const roomy = !phone && col.clientHeight >= ROOMY_H;
  document.body.classList.toggle('intro-roomy', roomy);
  gaps();
  if (roomy && cut()){ document.body.classList.remove('intro-roomy'); gaps(); }
}

// ---- a squarish window: the column's content above the picture (body.intro-top, intro-side.css) ----
// Beside the column the picture is as wide as the window less the column, so a window about as tall as it is wide draws it small with height to spare.
// There the column's content becomes rows over and under the picture, on the picture's own grid, when that draws the picture clearly larger.
// The picture's host (#startstage) then lives in the column, as on a phone, and story.js scales it to its width.
const TOP_ROWS = 340;      // the height the rows around the picture usually take (the top bar, the hero, the footer, their gaps and the padding)
function onTop(){
  const B = document.body, side = Math.min((metric('--startw') - 28) / 1022, (innerHeight - 34) / 820);
  const top = Math.min(innerWidth - 56, (innerHeight - TOP_ROWS) * 1022 / 820) / 1022;
  return top > side * (B.classList.contains('intro-top') ? 1.05 : 1.12);      // a margin each way, so a window at the edge does not flip back and forth
}
export function place(){
  const host = document.getElementById('startstage'), col = document.getElementById('col'), B = document.body;
  if (!host || !col) return;
  const phone = B.dataset.phone === 'true', top = !phone && B.classList.contains('is-intro') && onTop();
  B.classList.toggle('intro-top', top);
  if ((phone || top) && host.parentElement !== col) col.insertBefore(host, document.getElementById('foot'));
  else if (!phone && !top && host.parentElement !== B) B.append(host);
}
// the picture's width follows the height its rows leave (--rows-h); the rows are measured from the column's grid, which holds them and the picture
function chrome(col){
  const s = getComputedStyle(col), rows = s.gridTemplateRows.split(' ').map(parseFloat), host = document.getElementById('startstage');
  const i = host ? Math.round(parseFloat(getComputedStyle(host).gridRowStart)) - 1 : -1;
  if (!(i >= 0 && rows.length > i)) return;
  const h = rows.reduce((a, r, k) => a + (k === i ? 0 : r), 0) + (rows.length - 1) * parseFloat(s.rowGap) + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
  if (!(Math.abs(h - metric('--rows-h')) <= 1)) document.body.style.setProperty('--rows-h', `${Math.ceil(h)}px`);      // (unset the first time: NaN)
}

// once, at start-up: what the column does when something around it changes (a part is drawn again, the window, the board says where its rows are, the fonts)
let bound = false;
export function bindSide(){
  if (bound) return;
  bound = true;
  let queued = 0;
  const again = () => { if (!queued && document.body.classList.contains('is-intro')) queued = requestAnimationFrame(() => { queued = 0; place(); fit(); fx.refresh(); }); };
  const seen = new MutationObserver(again);
  for (const id of ['head', 'body', 'foot']){ const e = document.getElementById(id); if (e) seen.observe(e, { childList: true, subtree: true }); }
  document.addEventListener('introlayout', again);
  new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ['data-drink'] });      // the other drink's type is another size
  addEventListener('resize', again);
  document.fonts?.ready.then(again);
  popovers();
  fx.initButtonFx();
}

// The popovers of Yours to keep: a click opens one and keeps it open (aria-expanded) until another click, another popover or Esc; pointing at an entry or focusing it
// with the keyboard shows it without keeping it, and Esc puts that away too until the pointer or the focus has left (it can always be dismissed).
const HOST = '.obkp, .obkhead';
function popovers(){
  const shut = except => document.querySelectorAll(`${HOST}.open`).forEach(x => { if (x !== except){ x.classList.remove('open'); x.querySelector('button').setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('click', e => {
    if (e.target.closest('.obpop')) return;
    const b = e.target.closest('.obkb, .obwhy'), host = b?.closest(HOST), was = host?.classList.contains('open');
    shut();
    if (host && !was){ host.classList.add('open'); b.setAttribute('aria-expanded', 'true'); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector(`${HOST}.open`), shown = document.querySelector('.obkp:hover, .obkp:has(:focus-visible)');
    if (!open && !shown) return;
    shut();
    shown?.setAttribute('data-quiet', '');
    if (open?.contains(document.activeElement)) open.querySelector('button').focus();
  });
  const left = e => { const x = e.target.closest?.('.obkp'); if (x && !x.contains(e.relatedTarget)) x.removeAttribute('data-quiet'); };
  document.addEventListener('pointerout', left);
  document.addEventListener('focusout', left);
}
