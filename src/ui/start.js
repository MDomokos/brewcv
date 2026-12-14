// The start screen: one paper card on the mat, built from the editor's own areas.
//   - the header area: the logo, the language (the app's own dropdown), the Tea and Coffee cups and the light and dark button, the title and the line
//     under it; the inspector area: the ways in (one filled, two links) and the See how it works pill; the footer area: one line and More, which opens
//     the four "Yours to keep" points, each opening its sentence in a popover, and "Why one file?" opening its four points the same way (all drawn bare
//     on the card: src/ui/intro-side.css); and the page area: a still picture of three resumes on the board. The story of how it works (src/ui/story.js:
//     one career file, a page pulled from it, any look, a resume for every job) plays on the same board once the tour is opened.
// Everything is drawn from tokens (src/ui/start.css). The ways in change state rather than screens: the grey lines become the real page (shell.js).

import { t, h, uiLang } from '../i18n/index.js';
import { LANG_INFO, langName } from '../model/lang.js';
import { icon } from './icons.js';
import { logoBtn, drink, themePref, resolveTheme } from './drink.js';
import * as fx from './buttonfx.js';
import { reduced } from './motion.js';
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
const MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>';
const glyph = (d, cls = '') => `<svg class="obic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const cup = (d, key) => `<button type="button" class="obcup" data-act="drink-set" data-m="${d}" data-ht="${key}" title="${esc(t(key))}" aria-label="${esc(t(key))}" aria-pressed="${drink() === d}">${glyph(CUPS[d])}</button>`;

// the language is a select (the app turns it into its own dropdown, src/ui/dropdown.js); a pick is the act ob-intro-lang (src/ui/onboarding.js)
const langSelect = () => `<select class="oblsel" data-ht="intro.lang" aria-label="${esc(t('intro.lang'))}">${Object.keys(LANG_INFO).map(l => `<option value="${l}" lang="${l}"${l === uiLang() ? ' selected' : ''}>${esc(langName(l))}</option>`).join('')}</select>`;
export const headHtml = () => `<div class="obhead"><div class="obrow"><span class="oblogo">${logoBtn(42, { base: 'oblogobtn' })}<span>BrewCV</span></span>
  <div class="obswitch">${langSelect()}<div class="obcups" role="group" data-hl="intro.drinks" aria-label="${esc(t('intro.drinks'))}">${cup('tea', 'm11.tea')}${cup('coffee', 'm11.coffee')}</div>
    <button type="button" class="obsun" data-act="theme-toggle" data-ht="intro.dark" title="${esc(t('intro.dark'))}" aria-label="${esc(t('intro.dark'))}" aria-pressed="${resolveTheme(themePref()) === 'dark'}">${glyph(SUN, 'sun')}${glyph(MOON, 'moon')}</button></div></div>
  <div class="obtxt"><h2 class="obhero" data-h="onb.hero">${h('onb.hero')}</h2><p class="obsub" data-h="onb.intro">${h('onb.intro')}</p></div></div>`;

// the three ways in are told apart by their shape (src/ui/intro-side.css): bringing in old resumes first, as most people have some, as a filled tag; the other two
// are links. Each has a label and a second line that says what it does (the filled one says it at every size; on the links it is the button's hint). A wrapper holds
// each still, and the layer inside it leans toward the pointer (src/ui/buttonfx.js).
const way = (cls, act, key, note) => `<div class="obw ${cls}"><div class="obmv"><button class="obb${cls === 'p' ? ' primary' : ''}" data-act="${act}" data-ht="${note}" title="${esc(t(note))}"><span class="obtx"><span data-h="${key}">${h(key)}</span><small class="obnote" data-h="${note}">${h(note)}</small></span></button></div></div>`;

// See what you can build: some of the example career's saved resumes as pictures (docs/intro, made by scripts/intro-media/capture-examples.mjs): the
// name's key, the languages and paper, the files (a page each), a picture's height at 700 px wide and, for one resume in several languages, each page's language (named on it). They lie in one row that scrolls sideways; the bar under the board names
// all four (a name brings its own to the row's start, and the one most in view is marked), Next goes on to the next (and round again), and See how it works and Close are the ways out
const EXAMPLES = [['intro.ex1', 'EN · Letter', ['1'], 906], ['intro.ex2', 'EN · A4', ['2a', '2b'], 990], ['intro.ex3', 'DE · EN · FR', ['3a', '3b', '3c'], 990, ['de', 'en', 'fr']], ['intro.ex4', 'ES · A4', ['4'], 990]];

// the three ways in, the See how it works pill that lies on the board, and the tour's bar under it: four named steps (the line on the one that plays fills as
// long as it stays), Next (Done on the last) and Close. The bar is shown only while the tour is open (intro-side.css).
export const bodyHtml = () => `<div class="obstart">
    <div class="obchoices">
      ${way('p', 'ob-import', 'onb.import', 'onb.importNote')}
      ${way('t', 'ob-scratch', 'onb.scratch', 'onb.scratchNote')}
      ${way('t', 'ob-example', 'onb.example', 'onb.exampleNote')}
    </div>
    <button type="button" class="obsee" data-act="ob-tour-open" data-h="intro.see">${h('intro.see')}</button>
    <button type="button" class="obsee obsee2" data-act="ob-ex-open" data-h="intro.build">${h('intro.build')}</button>
    <div class="obtour" role="group" data-ht="onb.hdHow" aria-label="${esc(t('onb.hdHow'))}">${[1, 2, 3, 4].map(n => `<button type="button" class="obts" data-act="ob-tour-go" data-n="${n}"><i class="obtp"></i><b>${n}</b><span data-h="story.s${n}">${h(`story.s${n}`)}</span></button>`).join('')}
      <button type="button" class="obtn" data-act="ob-tour-go" data-n="next" data-h="onb.next">${h('onb.next')}</button><button type="button" class="obtx2" data-act="ob-tour-close" data-h="body.close">${h('body.close')}</button></div>
    <div class="obex" role="group" data-hl="intro.build" aria-label="${esc(t('intro.build'))}"><div class="obexrow" tabindex="0">${EXAMPLES.map(([, facts, files, hgt, langs]) => `<figure class="obexg"><div class="obexp${langs ? ' obexp--langs' : ''}">${files.map((f, i) => `${langs ? `<div class="obexpg"><span class="obexl" lang="${langs[i]}">${esc(langName(langs[i]))}</span>` : ''}<img src="docs/intro/example-${f}.webp" width="700" height="${hgt}" loading="lazy" alt="">${langs ? '</div>' : ''}`).join('')}</div>
        <figcaption>${facts}</figcaption></figure>`).join('')}</div>
      <div class="obexbar">${EXAMPLES.map(([key], i) => `<button type="button" class="obxs${i ? '' : ' on'}" data-act="ob-ex-go" data-n="${i + 1}" aria-current="${!i}"><i class="obtp"></i><b>${i + 1}</b><span data-h="${key}">${h(key)}</span></button>`).join('')}
        <button type="button" class="obxn" data-act="ob-ex-go" data-n="next" data-h="onb.next">${h('onb.next')}</button><button type="button" class="obtx2" data-act="ob-ex-tour" data-h="intro.see">${h('intro.see')}</button><button type="button" class="obtx2 obexx" data-act="ob-ex-close" data-h="body.close">${h('body.close')}</button></div></div>
    <div class="obhint" aria-hidden="true"><i class="lf a"></i><i class="lf b"></i><i class="bug"></i></div>
  </div>`;

// Yours to keep (shown by More): a heading with the Why one file? pill, and four short lines that are links in all but name: pointing at one, focusing it or clicking it opens its
// sentence in a popover (bindSide, below). The words of both popovers are the catalogue's, as they were when they showed in the open.
export const footHtml = () => `<section class="obkeep"><p class="obone"><span data-h="intro.free">${h('intro.free')}</span>
    <button type="button" class="obmore" data-act="ob-more" aria-expanded="false"><span class="mo" data-h="intro.more">${h('intro.more')}</span><span class="ls" data-h="intro.less">${h('intro.less')}</span></button></p>
  <div class="obkhead"><h3 data-h="onb.keepHead">${h('onb.keepHead')}</h3>
    <button type="button" class="obwhy" aria-expanded="false" aria-controls="obwhypop" data-h="onb.whyJson">${h('onb.whyJson')}</button></div>
  <div class="obpop" id="obwhypop"><ul>${['onb.why1', 'onb.why2', 'onb.why3', 'onb.why4'].map(k => `<li data-h="${k}"${k === 'onb.why3' ? ' data-jr' : ''}>${k === 'onb.why3' ? jr(h(k)) : h(k)}</li>`).join('')}</ul>
    <a href="https://stephango.com/file-over-app" target="_blank" rel="noopener noreferrer"><span data-h="onb.whyLink">${h('onb.whyLink')}</span> ${icon('external', { role: 'inline' })}</a></div>
  <ul class="obkl">${TILES.map(([ic, lk, hk, tk], i) => `<li class="obkp"><button type="button" class="obkb" aria-expanded="false" aria-controls="obkp${i}">${ic}<span data-h="${lk}">${h(lk)}</span></button>
    <div class="obpop" id="obkp${i}"><b data-h="${hk}">${h(hk)}</b><span data-h="${tk}"${hk === 'onb.t1h' ? ' data-jr' : ''}>${hk === 'onb.t1h' ? jr(h(tk)) : h(tk)}</span></div></li>`).join('')}</ul></section>`;

// ---- the picture: the story (src/ui/story.js) ----
export const { stageHtml, mount, unmount, setStep, replay, current } = story;
// a first start-up (or a return to the start screen) shows the still picture again, with Yours to keep shut
export function begin(){ document.body.classList.remove('intro-tour', 'intro-examples', 'intro-more'); story.begin(); }

// the tour opens and closes on the board's own grow: the board keeps its name, so it grows and shrinks and the rest fades (a view transition, where the
// browser has them and motion is welcome); the focus follows the control that went away
function swap(set, focus){
  const after = () => document.querySelector(focus)?.focus({ preventScroll: true });
  if (document.startViewTransition && !reduced()) document.startViewTransition(set).updateCallbackDone.then(after, () => {});
  else { set(); after(); }
}
const tour = on => swap(() => { document.body.classList.toggle('intro-tour', on); story.tour(on); }, on ? '.obtn' : '.obsee');
// the examples open and close the same way, on the first one; the arrow keys and 1 to 4 choose one while they are open
let exAt = 1;
let exJump = 0;      // while a jump scrolls, the bar keeps the name that was asked for
const exMark = n => { exAt = n; document.querySelectorAll('.obxs').forEach((b, i) => { b.classList.toggle('on', i + 1 === n); b.setAttribute('aria-current', String(i + 1 === n)); }); };
function exGo(n){
  const row = document.querySelector('.obexrow'), g = row?.children[(n - 1 + EXAMPLES.length) % EXAMPLES.length]; if (!g) return;
  exMark([...row.children].indexOf(g) + 1);
  clearTimeout(exJump); exJump = setTimeout(() => { exJump = 0; }, 800);
  row.scrollTo({ left: g.offsetLeft - 30, behavior: reduced() ? 'auto' : 'smooth' });
}
// scrolled by hand: the example with the most of itself in view is the one marked (the earlier of two that are whole)
function exSeen(){
  const row = document.querySelector('.obexrow'); if (exJump || !row) return;
  const part = [...row.children].map(g => (Math.min(g.offsetLeft + g.offsetWidth, row.scrollLeft + row.clientWidth) - Math.max(g.offsetLeft, row.scrollLeft)) / g.offsetWidth);
  exMark(part.indexOf(Math.max(...part)) + 1);
}
const exOpen = () => document.body.classList.contains('intro-examples');
const examples = on => swap(() => { document.body.classList.toggle('intro-examples', on); if (on){ const row = document.querySelector('.obexrow'); row.scrollLeft = 0; row.onscroll = exSeen; exMark(1); } }, on ? '.obxn' : '.obsee2');
// More shows Yours to keep, Less puts it away again
function more(){
  const on = document.body.classList.toggle('intro-more');
  document.querySelector('.obmore')?.setAttribute('aria-expanded', String(on));
}
// the acts of the card (onboarding.js passes them on): the tour, its bar, More
export function act(a, tg){
  if (a === 'ob-replay'){ story.act(a); return true; }
  if (a === 'ob-tour-open') tour(true);
  else if (a === 'ob-tour-close') tour(false);
  else if (a === 'ob-tour-go'){ const n = tg.dataset.n, at = story.tourAt(); if (n !== 'next') story.tourGo(+n); else if (at.last) tour(false); else story.tourGo(at.n + 1); }
  else if (a === 'ob-ex-open') examples(true);
  else if (a === 'ob-ex-close') examples(false);
  else if (a === 'ob-ex-go') exGo(tg.dataset.n === 'next' ? exAt + 1 : +tg.dataset.n);
  else if (a === 'ob-ex-tour') swap(() => { document.body.classList.remove('intro-examples'); document.body.classList.add('intro-tour'); story.tour(true); }, '.obtn');
  else if (a === 'ob-more') more();
  else return false;
  return true;
}
// the bar under the board: the step on show, and a line that fills for as long as it stays (ms; 0 when it does not move on by itself)
function barUpdate({ detail: { n, ms, last } }){
  document.querySelectorAll('.obts').forEach((b, i) => {
    b.classList.toggle('on', i + 1 === n); b.classList.toggle('done', i + 1 < n); b.setAttribute('aria-current', i + 1 === n ? 'step' : 'false');
    const p = b.querySelector('.obtp'); p.style.animation = 'none';
    if (i + 1 === n && ms && !last){ void p.offsetWidth; p.style.animation = `obtfill ${ms}ms linear forwards`; }
  });
  const nx = document.querySelector('.obtn'); if (nx){ nx.dataset.h = last ? 'intro.done' : 'onb.next'; nx.innerHTML = h(nx.dataset.h); nx.dataset.lg = uiLang(); }
}

// the words change language in place (nothing is drawn again, so the chips stay under the pointer)
export function retext(){
  const lg = uiLang();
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
  const sel = document.querySelector('.oblsel');
  if (sel && sel.value !== lg){ sel.value = lg; sel.dispatchEvent(new Event('change', { bubbles: true })); }      // another way to the same choice: the dropdown shows it
  story.retext();
}

// the picture's host (#startstage) lives in the card, after the ways in; it is the board's place both for the still picture and for the tour
export function place(){
  const host = document.getElementById('startstage'), col = document.getElementById('col');
  if (host && col && host.parentElement !== col) col.insertBefore(host, document.getElementById('foot'));
}

// once, at start-up: the popovers of Yours to keep, the motion of the ways in, the tour's bar and its Esc
let bound = false;
export function bindSide(){
  if (bound) return;
  bound = true;
  popovers();
  fx.initButtonFx();
  document.addEventListener('introstep', barUpdate);
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (story.isTouring()) tour(false); else if (exOpen()) examples(false); });
  document.addEventListener('keydown', e => { if (!exOpen() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
    if (e.key === 'ArrowRight') exGo(exAt + 1); else if (e.key === 'ArrowLeft') exGo(exAt - 1); else if (/^[1-4]$/.test(e.key)) exGo(+e.key); });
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
