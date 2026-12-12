// The renderer: library plus recipe in, DOM out, in the browser and in Node alike.
// Class names are the contract with themes/: nothing here sets a colour, size or position.

import { render as renderInline, encode } from '../scripts/lib/html.mjs';
import { isOmitted, offOf, inOrder, isLocal, withLocal, keepLinks, termOf } from './recipe.js';
import { entriesOf } from './model/entries.js';
import { designOf, pageNumbersOf, PRESETS, DENSITIES, RELATED } from './model/design.js';
import { lookOf } from './themes.js';
import { layoutOf, colOf, colSuffix, canSide } from './model/columns.js';
import { wordText, shelfName, findWord } from './model/skillbank.js';
import { qrSvg, QR_SIZES } from './qr.js';

const GAP = '⬜';
const RUN_SEP = ' · ';
const RUN_NOTE = ' — ';

export class RenderError extends Error {}

// ⬜ is a missing value. It prints red so it can't be sent unnoticed.
function gapSpans(text){
  const out = [];
  [...text].forEach((c, i) => {
    if (c === GAP) out.push({ start: i, end: i + 1, open: '<span class="gap">', close: '</span>' });
  });
  return out;
}

const markOpen = slot =>
  `<span class="${slot && slot !== 'primary' ? `mark mark--${slot}` : 'mark'}">`;

// A link comes from a file the person opened, so only these schemes make one (a `javascript:` or `data:` address prints as plain text), and its quotes cannot end the attribute.
const SAFE_HREF = /^(?:https?|mailto|tel):/i;
export const safeHref = h => (typeof h === 'string' && SAFE_HREF.test(h.trim()) ? h.trim().replace(/[&"'<>]/g, c => `&#${c.charCodeAt(0)};`) : null);

// A web or email address written in the text links by itself. Only lowercase TLDs from this list, so Node.js, ASP.NET, README.md or B.F.A. stay words.
const TLDS = new Set(('com org net edu gov mil int info biz name io dev app ai co me tv cc page site online tech xyz blog design studio art '
  + 'eu uk us ca au nz ie de at ch hu fr nl be lu it es pt se no dk fi is pl cz sk ro hr si bg gr tr ee lv lt ua ru il jp cn kr in sg hk br mx ar za').split(' '));
const LABEL = '[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?';
const ADDRESS = new RegExp('(?<![\\p{L}\\p{N}_.@/+%-])(?:https?:\\/\\/[^\\s<>"]+'
  + `|([\\p{L}\\p{N}._%+-]+@)?((?:${LABEL}\\.)+(\\p{L}{2,24}))(?![\\p{L}\\p{N}_@])((?::\\d{2,5})?[/?#][^\\s<>"]*)?)`, 'giu');
const TRAIL = /[.,;:!?'"’”…]$/;

// [{ start, end, href }] in code points: the addresses in a text, each with its trailing punctuation left out.
export function addressesIn(text){
  const out = [];
  for (const m of (text ?? '').matchAll(ADDRESS)){
    const [all, user, host, tld, path] = m;
    const scheme = !user && !host;
    if (!scheme && !user && !(tld === tld.toLowerCase() && TLDS.has(tld) && (path || /^www\./i.test(host) || host === host.toLowerCase()))) continue;
    let s = all;
    while (TRAIL.test(s) || (/[)\]]$/.test(s) && s.split(s.at(-1) === ')' ? '(' : '[').length < s.split(s.at(-1)).length)) s = s.slice(0, -1);
    const start = [...text.slice(0, m.index)].length;
    out.push({ start, end: start + [...s].length, href: user ? `mailto:${s}` : scheme ? s : `https://${s}` });
  }
  return out;
}

// [{ href, text }]: the web addresses a version links, written links first, each address once.
export function webLinks(v){
  const own = (v.links ?? []).map(l => ({ start: l.start, end: l.end, href: safeHref(l.href) }));
  const auto = addressesIn(v.text).filter(a => !own.some(l => l.start < a.end && a.start < l.end)).map(a => ({ ...a, href: safeHref(a.href) }));
  const seen = new Set();
  return [...own, ...auto].filter(l => l.href && /^https?:/i.test(l.href) && !seen.has(l.href) && seen.add(l.href))
    .map(l => ({ href: l.href, text: [...v.text].slice(l.start, l.end).join('') }));
}

// Bare addresses outside the version's own links; a link cut where a highlight or other span begins or ends inside it, so the tags still nest.
function autoLinks(v, spans){
  const own = v.links ?? [];
  return addressesIn(v.text).filter(a => !own.some(l => l.start < a.end && a.start < l.end) && safeHref(a.href)).flatMap(a => {
    const cuts = [...new Set(spans.flatMap(s => [s.start, s.end]).filter(i => i > a.start && i < a.end))].sort((x, y) => x - y);
    const at = [a.start, ...cuts, a.end], open = `<a href="${safeHref(a.href)}">`;
    return at.slice(1).map((end, i) => ({ start: at[i], end, open, close: '</a>' }));
  });
}

function spansFor(v, extra = []){
  const spans = [
    ...(v.marks ?? []).map(m => ({ start: m.start, end: m.end, open: markOpen(m.slot), close: '</span>' })),
    ...(v.links ?? []).filter(l => safeHref(l.href)).map(l => ({ start: l.start, end: l.end, open: `<a href="${safeHref(l.href)}">`, close: '</a>' })),
    ...extra,
    ...gapSpans(v.text ?? ''),
  ];
  return [...spans, ...autoLinks(v, spans)].sort((a, b) => a.start - b.start || b.end - a.end);
}

export function inlineOf(v, extra){ return renderInline(v.text, spansFor(v, extra)); }

// In columns, a line of parts joined by " · " breaks only after a separator: " ·" is one unbreakable span, so the dot stays at the end of its
// line, and the space after it a span of its own, where a narrow column (themes: .col-side .meta) may break when it keeps each part whole.
// A separator that a highlight or a link starts or ends inside is left as text, so the tags still nest.
function sepsIn(text, spans){
  const chars = [...text], out = [];
  for (let i = 0; i + 3 <= chars.length; i++){
    if (chars[i] !== ' ' || chars[i + 1] !== '·' || chars[i + 2] !== ' ') continue;
    if (spans.some(x => (x.start > i && x.start < i + 3) || (x.end > i && x.end < i + 3))) continue;
    out.push({ start: i, end: i + 2, open: '<span class="sep">', close: '</span>' }, { start: i + 2, end: i + 3, open: '<span class="sep-gap">', close: '</span>' });
    i += 2;
  }
  return out;
}
const sepsOf = v => sepsIn(v.text ?? '', spansFor(v));

function separatorSpans(text, sep){
  if (!sep) return [];
  const chars = [...text], want = [...sep], out = [];
  for (let i = 0; i + want.length <= chars.length; i++){
    if (want.every((c, k) => chars[i + k] === c)){
      out.push({ start: i, end: i + want.length, open: '<span class="contact__sep">', close: '</span>' });
      i += want.length - 1;
    }
  }
  return out;
}

function h(doc, tag, cls, opts = {}){
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(opts.attrs ?? {})) n.setAttribute(k, v);
  if (opts.html !== undefined) n.innerHTML = opts.html;
  if (opts.kids) n.append(...opts.kids);
  return n;
}

// Data attributes don't affect layout, so an annotated document lays out like a sent one.
const mark = (ctx, v) => ctx.annotate ? { 'data-variant': v.id } : {};
const markAttr = (ctx, v) => ctx.annotate ? ` data-variant="${v.id}"` : '';
const labelAttr = (ctx, gid) => ctx.annotate ? ` data-label="g:${encode(gid)}"` : '';      // a skill group's heading, written where it prints

function band(ctx, { tag = 'section', mod, label, section, gutter = [], content = [] }){
  const b = h(ctx.doc, tag, `band ${mod}`, { attrs: {
    ...(label ? { 'aria-label': label } : {}),
    ...((ctx.annotate || ctx.cols) && section ? { 'data-section': section } : {}),      // columns place a band by its section
  } });
  b.append(h(ctx.doc, 'div', 'band__gutter', { kids: gutter }),
           h(ctx.doc, 'div', 'band__content', { kids: content }));
  return b;
}

const tabs = (ctx, id, title, cont) => cont
  ? [h(ctx.doc, 'h2', 'tab tab--cont', { html: encode(title) }),
     h(ctx.doc, 'p', 'tab-note', { html: encode(ctx.data.i18n?.[ctx.lang]?.continued ?? ctx.chrome?.continued ?? 'CONTINUED') })]
  : [h(ctx.doc, 'h2', 'tab', { html: encode(title), attrs: ctx.annotate ? { 'data-label': `h:${id}` } : {} })];      // the page's copy: the heading is written where it is printed

// The optical nudge goes where the content beside a tab opens with small type
// rather than a 15px role title. Experience does not get it.
function sectionBand(ctx, s, content, cont = false){
  return band(ctx, {
    mod: `band--section${s.kind === 'entries' ? '' : ' band--nudged'}`,
    section: s.id,
    label: cont ? (ctx.chrome?.continued ? `${s.title} · ${ctx.chrome.continued}` : `${s.title} continued`) : s.title,
    gutter: tabs(ctx, s.id, s.title, cont),
    content,
  });
}

// sections

export function header(ctx){
  const { doc, data, recipe } = ctx;
  const b = data.basics;
  const gutter = [];

  let p = b.portrait;
  if (recipe.portrait){
    p = (b.altPortraits ?? []).find(x => x.id === recipe.portrait);
    if (!p) throw new RenderError(`the recipe asks for portrait ${recipe.portrait}, which basics.altPortraits does not have`);
  }
  // Without `recipe.photo`, the portrait's own `formats` decide.
  if (recipe.photo && typeof recipe.photo === 'object' && !recipe.portrait){
    if (recipe.photo.show){
      const src = b.image ?? (b.portrait?.state === 'present' ? b.portrait.src : null);
      const shape = ['soft', 'round'].includes(recipe.photo.shape) ? ` portrait--${recipe.photo.shape}` : '';
      if (src && !String(src).startsWith('asset:')) gutter.push(h(doc, 'img', `portrait${shape}`, { attrs: { src, alt: '' } }));
      else gutter.push(h(doc, 'div', `portrait portrait--missing${shape}`, { html: encode(b.portrait?.label ?? 'PHOTO') }));
    }
  } else if (p && (p.formats ?? ['a4']).includes(recipe.format)){
    if (p.state === 'present') gutter.push(h(doc, 'img', 'portrait', { attrs: { src: p.src, alt: '' } }));
    else gutter.push(h(doc, 'div', 'portrait portrait--missing', { html: encode(p.label ?? 'PHOTO') }));
  }
  // The job title goes beside the name in Compact density only, except in a centred header (a photo leaves it under the portrait).
  // Its line break becomes a space there and in a centred header (16px were lost to it in the Classic look): the same length,
  // so the highlights stay on their words.
  const look = lookOf(recipe), design = designOf(recipe, look);
  const centred = !!look.design?.centred;
  const beside = !!DENSITIES[design?.density]?.header && !centred && !ctx.cols;      // in columns the title stays under the name
  const label = ctx.pick(b.display.label);
  const tagline = beside || centred || ctx.cols ? { ...label, text: label.text.replace(/\r?\n/g, ' ') } : label;
  const tag = h(doc, 'p', 'tagline', { html: inlineOf(tagline), attrs: mark(ctx, label) });
  if (!beside) gutter.push(tag);

  // The name sits in the content column, not at the page margin, so it shares a
  // left edge with everything below it.
  const name = ctx.pick(b.display.name);
  const contact = ctx.pick(b.display.contact);
  const content = [
    h(doc, 'div', 'namemark', {
      kids: [h(doc, 'h1', 'name', { html: inlineOf(name), attrs: mark(ctx, name) })] }),
    ...(beside ? [tag] : []),
    h(doc, 'p', 'contact', { attrs: mark(ctx, contact),
      html: inlineOf(contact, separatorSpans(contact.text, contact.separator)) }),
  ];
  // Photo off frees the space a4.css reserves for it. Photo on makes the header tall
  // enough that a short contact block can't let the gutter run into the next tab.
  const switched = recipe.photo && typeof recipe.photo === 'object' && !recipe.portrait;
  const photoMod = !switched ? '' : recipe.photo.show ? ' band--photo' : ' band--no-photo';
  // With the photo on, the summary runs beside it in the header. Its own band stays,
  // empty and zero-high, so pagination still finds one band per slot.
  const summary = (switched && recipe.photo.show) || ctx.cols ? (ctx.data.sections ?? []).find(x => x.kind === 'prose' && x.id === 'summary') : null;
  if (summary && ctx.plansSummary){
    const v = ctx.pick(ctx.proseFact(summary));
    content.push(h(doc, 'p', 'summary summary--in-header', { html: inlineOf(v), attrs: mark(ctx, v) }));
    ctx.summaryInHeader = true;
  }
  if (ctx.cols) return columnHeader(ctx, gutter.filter(x => x !== tag), [content[0], tag, ...content.slice(1)]);      // beside is off in columns
  return band(ctx, { tag: 'header', mod: `band--header${photoMod}${beside ? ' band--title-beside' : ''}`, section: 'header', gutter, content });
}

// The header in columns. sidebar: the band stays in the flow at no height (Fit measures a page from its first child); the name, the title
// and the summary head the main column, the photo and the contact the side column (renderPages puts them there). across: one band over
// both columns, the name block over the main column and the contact over the side.
function columnHeader(ctx, photo, [namemark, tag, contact, ...summary]){
  const { doc } = ctx, el = (cls, kids) => h(doc, 'div', cls, { kids });
  if (ctx.cols.head === 'sidebar'){
    ctx.colHead = { main: el('colhead colhead--main', [namemark, tag, ...summary]), side: el('colhead colhead--side', [...photo, contact]) };
    return band(ctx, { tag: 'header', mod: 'band--header band--moved', section: 'header' });
  }
  const text = photo.length ? el('h-text', [namemark, tag, ...summary]) : null;
  const main = text ? el('h-main has-photo', [...photo, text]) : el('h-main', [namemark, tag, ...summary]);
  return band(ctx, { tag: 'header', mod: 'band--header band--across', section: 'header', content: [el('hsplit', [main, el('h-side', [contact])])] });
}

export function prose(ctx, s){
  if (s.id === 'summary' && ctx.summaryInHeader)
    return band(ctx, { mod: 'band--summary band--absorbed', label: s.title, section: s.id });
  const v = ctx.pick(ctx.proseFact(s));
  return band(ctx, { mod: 'band--summary', label: s.title, section: s.id,
    content: [h(ctx.doc, 'p', 'summary', { html: inlineOf(v), attrs: mark(ctx, v) })] });
}

export function entries(ctx, s, plan = {}){
  const { doc } = ctx;
  const list = h(doc, 'div', 'entries');
  for (const ref of plan.work ?? ctx.workOrder(s)){
    const w = ctx.workEntry(typeof ref === 'string' ? ref : ref.id);
    const only = typeof ref === 'string' ? null : ref.highlights;
    const position = ctx.pick(w.display.position);
    const meta = ctx.pick(w.display.meta);
    const e = h(doc, 'article', 'entry');
    e.append(h(doc, 'h3', 'role-title', { html: inlineOf(position), attrs: mark(ctx, position) }),
             h(doc, 'p', 'meta', { html: inlineOf(meta, ctx.cols ? sepsOf(meta) : undefined), attrs: mark(ctx, meta) }));
    const ul = h(doc, 'ul', 'bullets');
    for (const v of ctx.highlights(w, only))
      ul.append(h(doc, 'li', null, { html: inlineOf(v), attrs: mark(ctx, v) }));
    e.append(ul);
    list.append(e);
  }
  return sectionBand(ctx, s, [list], plan.cont);
}

// Deliberately not entries-with-no-bullets: it carries a different type size,
// and that difference is a section-level decision the theme owns.
export function item(ctx, s){
  const { doc } = ctx;
  const c = s.content;
  const t = ctx.pick(c.title);
  let title = inlineOf(t);
  if (c.subtitle){
    const sub = ctx.pick(c.subtitle);
    title += encode(c.titleSeparator ?? ' ')
      + `<span class="item__title-secondary"${markAttr(ctx, sub)}>${inlineOf(sub)}</span>`;
  }
  const meta = ctx.pick(c.meta);
  // The whole title line is annotated, not the title alone: a subtitle shares
  // the line, and the pair's line count is the number the fitter needs.
  return sectionBand(ctx, s, [
    h(doc, 'h3', 'item__title', { html: title, attrs: mark(ctx, t) }),
    h(doc, 'p', 'meta meta--flat', { html: inlineOf(meta), attrs: mark(ctx, meta) }),
  ]);
}

export function grid(ctx, s){
  const { doc } = ctx;
  const g = h(doc, 'div', 'skills');
  // This resume's own skill groups (recipe.skillArrangement): each group's words in the resume's language, joined, under its own heading, a
  // shelf's name or the record group's. The page's copy marks each group and word so they can be moved there; an empty group prints only there.
  const own = s.id === 'skills' ? ctx.recipe.skillArrangement?.groups : null;
  if (own){
    if (!ctx.annotate && !own.some(a => a.items.length)) return null;      // every group emptied: no band, not a heading over nothing
    for (const a of own){
      if (!a.items.length && !ctx.annotate) continue;
      const ws = a.items.map(ctx.word);
      const items = ctx.annotate ? ws.map(w => `<span data-skill${w.id ? ` data-word="${encode(w.id)}"` : ''}>${encode(w.text)}</span>`).join(', ') : encode(ws.map(w => w.text).join(', '));
      g.append(h(doc, 'p', 'skills__group', { attrs: ctx.annotate ? { 'data-variant': `${a.id}-override`, 'data-group': a.id } : {}, html:
        `<span class="skills__label"${labelAttr(ctx, a.id)}>${encode(a.label ?? (a.shelf ? shelfName(ctx.data, a.shelf, ctx.lang) : ctx.label(a.id)))}</span><br><span class="skills__items">${items}</span>` }));
    }
    return sectionBand(ctx, s, [g]);
  }
  for (const fid of s.content.groups){
    const v = ctx.pick(fid);
    // the page's copy: each word of a plain line is marked, so it can be moved before the resume has groups of its own
    const words = ctx.annotate && s.id === 'skills' && !(v.marks ?? []).length && !(v.links ?? []).length && !v.text.includes(GAP)
      ? v.text.split(', ').map(x => { const w = findWord(ctx.data, x, ctx.lang); return `<span data-skill${w ? ` data-word="${encode(w.id)}"` : ''}>${encode(x)}</span>`; }).join(', ') : null;
    g.append(h(doc, 'p', 'skills__group', { attrs: ctx.annotate && s.id === 'skills' ? { 'data-group': fid } : {}, html:
      `<span class="skills__label"${s.id === 'skills' ? labelAttr(ctx, fid) : ''}>${encode(ctx.label(fid))}</span><br>`
      + `<span class="skills__items"${markAttr(ctx, v)}>${words ?? inlineOf(v)}</span>` }));
  }
  return sectionBand(ctx, s, [g]);
}

export function pairs(ctx, s){
  const { doc } = ctx;
  const dl = h(doc, 'dl', 'pairs');
  for (const fid of s.content.pairs){
    const v = ctx.pick(fid);
    dl.append(h(doc, 'dt', null, { html: encode(ctx.term(fid)), attrs: ctx.annotate ? { 'data-label': `t:${fid}` } : {} }),
              h(doc, 'dd', null, { html: inlineOf(v), attrs: mark(ctx, v) }));
  }
  // this resume's QR code (recipe.qr) sits beside the list that links its address
  const q = ctx.recipe.qr;
  const svg = q?.href && s.content.pairs.some(fid => webLinks(ctx.pick(fid)).some(l => l.href === safeHref(q.href)))
    ? qrSvg(q.href, { shape: q.shape, mm: QR_SIZES[q.size] ?? QR_SIZES.medium, label: 'QR' }) : null;
  return sectionBand(ctx, s, [svg ? h(doc, 'div', 'pairs-qr', { kids: [dl, h(doc, 'div', `qr-wrap qr-wrap--${q.colour === 'accent' ? 'accent' : 'ink'}`, { html: svg })] }) : dl]);
}

export function runs(ctx, s){
  const sep = s.content.separator ?? RUN_SEP;
  // this resume's own certificate layout (recipe.certLayout): one per line with the issuer or its own closing text, or a closing text after the one line
  const certs = new Set((ctx.data.certificates ?? []).map(c => c.id));
  const cl = s.content.items.some(id => certs.has(id)) ? ctx.recipe.certLayout : null;
  if (cl?.lines){
    const tail = fid => cl.text || (ctx.data.certificates ?? []).find(c => c.id === fid)?.issuer;
    return sectionBand(ctx, s, s.content.items.map(fid => {
      const v = ctx.pick(fid), t = tail(fid), text = t ? v.text + RUN_NOTE + t : v.text;
      const strong = { start: 0, end: [...v.text].length, open: `<strong${markAttr(ctx, v)}>`, close: '</strong>' };
      return h(ctx.doc, 'p', 'runs', { html: renderInline(text, [strong, ...gapSpans(text)].sort((a, b) => a.start - b.start)) });
    }));
  }
  let text = '';
  const strongs = [];
  let note = null;
  for (const [n, fid] of s.content.items.entries()){
    const v = ctx.pick(fid);
    if (n) text += sep;
    const start = [...text].length;
    text += v.text;
    strongs.push({ start, end: [...text].length,
      open: `<strong${markAttr(ctx, v)}>`, close: '</strong>' });
    if (v.note) note = v.note;
  }
  if (cl?.text) note = cl.text;
  if (note) text += (s.content.noteSeparator ?? RUN_NOTE) + note;
  const sp = [...strongs, ...gapSpans(text)];
  const html = renderInline(text, [...sp, ...(ctx.cols ? sepsIn(text, sp) : [])].sort((a, b) => a.start - b.start || b.end - a.end));
  return sectionBand(ctx, s, [h(ctx.doc, 'p', 'runs', { html })]);
}

const KINDS = { header, prose, entries, item, grid, pairs, runs };


function makeCtx(data, recipe, doc, opts){
  const variants = new Map((data.variants ?? []).map(v => [v.id, v]));
  const facts    = new Map((data.facts ?? []).map(f => [f.id, f]));
  const works    = new Map(entriesOf(data).map(w => [w.id, w]));
  const sections = new Map((data.sections ?? []).map(s => [s.id, s]));
  const chosen   = new Map();

  // Language is filtered before any selection: a phrasing in another language is
  // never a substitute in the same document. That is why language is not a variant axis.
  const lang = recipe.lang ?? 'en';
  const inLang = v => (v?.lang ?? 'en') === lang;

  const probing = Number.isInteger(opts.probe);

  // Explicit pick wins; then a phrasing written for this format; then the
  // single -base phrasing; then the first. Anything cleverer is fit.js's job.
  const pick = ref => {
    if (!ref) throw new RenderError('a section asked for a phrasing and named none');
    const f = facts.get(ref);
    if (!f && !isLocal(recipe, ref)){
      if (variants.has(ref)) return variants.get(ref);
      throw new RenderError(`no such fact: ${ref}`);
    }
    if (chosen.has(ref)) return chosen.get(ref);

    let v;
    const over = probing && f ? undefined : recipe.overrides?.[ref] ?? (f ? undefined : '');   // a line only on this resume has no versions
    const want = probing ? undefined : recipe.picks?.[ref];
    if (over !== undefined){
      const sep = f?.variants.map(id => variants.get(id)?.separator).find(Boolean);      // the contact line keeps the look of its separators
      v = { id: `${ref}-override`, text: over, marks: recipe.overrideMeta?.[ref]?.marks ?? [], links: keepLinks(variants.get(recipe.overrideMeta?.[ref]?.base), over).kept, override: true, ...(sep ? { separator: sep } : {}),      // an edit keeps its highlights
            source: `recipe override — ${recipe.application ?? 'this application'}`,
            metrics: { chars: [...over].length, measured: {} } };
    } else if (want){
      if (!variants.has(want)) throw new RenderError(`the recipe picks ${want} for ${ref}, which does not exist`);
      if (!f.variants.includes(want)) throw new RenderError(`the recipe picks ${want} for ${ref}, which is not one of its phrasings`);
      v = variants.get(want);
      // A mixed-language document looks fine until a recruiter reads it. A language copy kept in step (inStep) keeps the original's version where
      // its language has none at that number: the line is missing there and prints as the original has it (the validator's rule too).
      if (!inLang(v) && !(recipe.inStep === true && !f.variants.some(id => { const w = variants.get(id); return w && inLang(w) && String(w.n) === String(v.n); })))
        throw new RenderError(`the recipe picks ${want} for ${ref}, which is lang "${v.lang ?? 'en'}", in a lang "${lang}" document`);
    } else {
      const vs = f.variants.map(id => variants.get(id)).filter(Boolean).filter(inLang);
      v = probing
        ? vs[Math.min(opts.probe, vs.length - 1)]
        : vs.find(x => (x.seenIn ?? []).includes(recipe.format))
          ?? vs.find(x => x.id.endsWith('-base'))
          ?? vs[0];
      // A fact in data.same prints its English phrasing in any language. With
      // opts.fallback (the app, which outlines it) so does any fact; the CLI throws.
      if (!v && (data.same?.includes(`fact:${ref}`) || opts.fallback)){
        const ens = f.variants.map(id => variants.get(id)).filter(Boolean).filter(x => (x.lang ?? 'en') === 'en');
        v = probing ? ens[Math.min(opts.probe, ens.length - 1)]
          : ens.find(x => (x.seenIn ?? []).includes(recipe.format)) ?? ens.find(x => x.id.endsWith('-base')) ?? ens[0];
      }
      if (!v){
        const had = f.variants.map(id => variants.get(id)?.lang ?? 'en');
        const e = new RenderError(`fact ${ref} has no "${lang}" phrasing to render` +
          (had.length ? ` — it has ${[...new Set(had)].join(', ')}` : ''));
        e.missingLang = true;
        throw e;
      }
    }
    chosen.set(ref, v);
    return v;
  };

  // A resume can leave single items out of a list section (its `off` names them, as it does a bullet) and print
  // them in its own order (the section's `order` in the recipe). With neither, the section is exactly the record's.
  const LIST = { grid: 'groups', pairs: 'pairs', runs: 'items' };
  const off = new Set(offOf(recipe));
  const shaped = s => {
    const key = s && LIST[s.kind];
    if (!key) return s;
    const was = s.content[key] ?? [];
    const order = recipe.sections?.find(x => x && typeof x === 'object' && x.id === s.id)?.order;
    let list = was;
    if (Array.isArray(order) && order.length) list = [...order.filter(x => was.includes(x)), ...was.filter(x => !order.includes(x))];
    if (off.size) list = list.filter(x => !off.has(x));
    return list.length === was.length && list.every((x, i) => x === was[i]) ? s : { ...s, content: { ...s.content, [key]: list } };
  };

  const slotsOf = new Map(), slotAt = new Map();   // a job's slots in the plan, and how many of them are drawn
  return {
    slotsOf,
    doc, data, recipe, pick, chosen, annotate: !!opts.annotate,
    // src/i18n docChrome, for a non-English resume in the app only.
    chrome: lang !== 'en' && opts.chrome?.lang === lang ? opts.chrome : null,
    fact: id => facts.get(id) ?? {},
    workEntry: id => {
      const w = works.get(id);
      if (!w) throw new RenderError(`no such work entry: ${id}`);
      return w;
    },
    section: id => {
      const s = shaped(sections.get(id));
      if (!s) throw new RenderError(`no such section: ${id}`);
      // A recipe's label (a string, or { lang: string }) wins. A missing translation
      // falls back to English rather than failing: one English tab is fixable, a
      // document that won't render is not.
      const own = recipe.sections?.find(x => x && typeof x === 'object' && x.id === id)?.label;
      const label = typeof own === 'string' ? own : own?.[lang];
      if (label && s.kind !== 'header') return { ...s, title: label };
      const t = data.i18n?.[lang]?.sections?.[id]
        ?? (lang !== 'en' && opts.chrome?.lang === lang ? opts.chrome.kinds?.[id] ?? opts.chrome.sections?.[id] : undefined);
      return t ? { ...s, title: t } : s;
    },
    lang,
    term: fid => termOf(recipe, fid) ?? data.i18n?.[lang]?.terms?.[fid] ?? facts.get(fid)?.term ?? fid,
    label: fid => data.i18n?.[lang]?.labels?.[fid] ?? facts.get(fid)?.label ?? '',
    // A skill word with no wording in this language prints its English with opts.fallback (the app, which outlines it); the CLI throws.
    word: item => {
      const w = wordText(data, item, lang);
      if (w.miss && !opts.fallback){
        const e = new RenderError(`skill word ${w.id} ("${w.text}") has no "${lang}" wording to render`);
        e.missingLang = true;
        throw e;
      }
      return w;
    },
    proseFact: s => (s.id === 'summary' && recipe.summary) || s.content.fact,
    workOrder: s => { const e = recipe.sections?.find(x => x.id === s.id); return inOrder(e?.work ?? s.content.work, e?.order); },
    // A merged phrasing drops the facts it covers, so nothing prints twice.
    highlights: (w, only) => {
      const base = only ?? w.highlights;
      for (const id of base)
        if (!w.highlights.includes(id))
          throw new RenderError(`the recipe asks ${w.id} for ${id}, which is not one of its highlights`);
      const mine = slotsOf.get(w.id) ?? [], n = slotAt.get(w.id) ?? 0;
      slotAt.set(w.id, n + 1);
      const ids = withLocal(recipe, w.id, base, { blank: !!opts.annotate, full: w.highlights,
        slots: mine.length > 1 ? { union: mine.flatMap(x => x ?? w.highlights), first: n === 0 } : null });
      // A covered fact never prints, so it needs no phrasing in this language.
      const picked = ids.map(id => {
        try { return [id, pick(id), null]; }
        catch (e){ if (e instanceof RenderError && e.missingLang) return [id, null, e]; throw e; }
      });
      const covered = new Set();
      if (!probing) for (const [, v] of picked) for (const c of v?.covers ?? []) covered.add(c);
      // A probe ignores `covers`, so a fact with no phrasing in this language is skipped.
      for (const [id, v, e] of picked) if (!v && !covered.has(id) && !probing) throw e;
      return picked.filter(([id, v]) => v && !covered.has(id)).map(([, v]) => v);
    },
  };
}

// pages

// A section named on more than one page continues across the break.
function planPages(data, recipe){
  const kept = slot => !isOmitted(data, recipe, slot.id);
  if (recipe.pages)
    return recipe.pages.map(p => p.map(x => typeof x === 'string' ? { id: x } : x).filter(kept));
  const have = new Set((data.sections ?? []).map(s => s.id));
  const ids = ['header', 'summary', ...(recipe.sections ?? []).map(s => s.id)];
  return [[...new Set(ids)].filter(id => have.has(id)).map(id => ({ id })).filter(kept)];
}

export function renderPages(data, recipe, doc = globalThis.document, opts = {}){
  const ctx = makeCtx(data, recipe, doc, opts);
  ctx.cols = layoutOf(recipe);      // null: one column
  const plan = planPages(data, recipe);
  ctx.plansSummary = plan.some(slots => slots.some(x => x.id === 'summary'));
  for (const r of plan.flat().flatMap(s => s.work ?? [])){
    const id = typeof r === 'string' ? r : r.id;
    ctx.slotsOf.set(id, [...(ctx.slotsOf.get(id) ?? []), typeof r === 'string' ? null : r.highlights]);
  }
  const seen = new Map();
  const pages = [];
  // A two-level section style groups the related topics under the band above; a style of the section's own, even '', wins.
  const grouping = PRESETS[designOf(recipe, lookOf(recipe))?.preset]?.rank === 'two' ? 'sub' : undefined;

  // A two-page CV whose sheets get separated needs the name on both. The page that prints the mark keeps room above it.
  const marks = plan.length > 1 ? pageNumbersOf(recipe) : 'off';
  const L = ctx.cols;
  plan.forEach((slots, n) => {
    const page = h(doc, 'article', marks === 'off' ? 'page' : 'page page--marked');
    // columns on this page, or a later page of a resume with columns on page 1 only (page 1's grid, the labels above the text)
    const colPage = !!L && !recipe.layout.flowAfter && (n === 0 || L.pages === 'every');      // flowAfter: the page cut measures a later page
    if (L) page.className += ` page--cols cols-${L.side} w-${L.width} between-${L.between} head-${L.head}${colPage ? '' : ' page--after-cols'}`;
    const colEls = { main: [], side: [] };
    ctx.colHead = null;
    const tabAboveIn = {};               // per column: a band above in it, on this page, that has a tab to group under
    for (const slot of slots){
      const s = ctx.section(slot.id);
      const fn = KINDS[s.kind];
      if (!fn) throw new RenderError(`section ${s.id}: unknown kind ${JSON.stringify(s.kind)}`);
      const cont = (seen.get(s.id) ?? 0) > 0;
      seen.set(s.id, (seen.get(s.id) ?? 0) + 1);
      const el = s.kind === 'entries' ? fn(ctx, s, { work: slot.work, cont }) : fn(ctx, s);
      if (!el) continue;
      // Opt-in keys. `style` (the slot's, else the resume's section entry) adds a band modifier (themes/b2-marker.css "sub":
      // a section grouped under the one above, with a quiet label), which only holds with a tab above it on this page.
      // `qr` names a basics.codes image.
      const style = slot.style ?? (recipe.sections ?? []).find(x => x?.id === slot.id)?.style ?? (RELATED.includes(s.id) ? grouping : undefined);
      const col = colPage ? colOf(recipe, s.id)?.col ?? null : 'page';
      if (style && (style !== 'sub' || tabAboveIn[col])) el.className += ` band--${style}`;
      tabAboveIn[col] = !/band--(header|summary)/.test(el.className);
      if (slot.qr){
        const code = (data.basics?.codes ?? []).find(c => c.id === slot.qr);
        if (!code) throw new RenderError(`the recipe asks for code ${slot.qr}, which basics.codes does not have`);
        // Not in the gutter, where it hangs below its text. No caption: the link is on the first row.
        const c = el.querySelector?.('.band__content') ?? el.children?.[1];
        c.append(h(doc, 'img', 'qr', { attrs: { src: code.src, alt: `QR: ${code.label}` } }));
      }
      if (colPage && (col === 'main' || col === 'side')) colEls[col].push(el); else page.append(el);
    }
    if (colPage){
      const main = h(doc, 'div', 'col-main', { attrs: { 'data-col': 'main' } }), side = h(doc, 'div', 'col-side', { attrs: { 'data-col': 'side' } });
      main.append(...(ctx.colHead ? [ctx.colHead.main] : []), ...colEls.main);
      side.append(...(ctx.colHead ? [ctx.colHead.side] : []), ...colEls.side);      // each column starts under its own head: no blank where one head is shorter
      page.append(h(doc, 'div', 'colwrap', { kids: [main, side] }));      // the main column first: the reading order
    }
    if (marks !== 'off'){
      const num = `${n + 1} / ${plan.length}`;
      // The `name` phrasing, not basics.name: a Hungarian CV puts the surname first.
      const text = marks === 'minimal' ? num : [ctx.pick(data.basics.display?.name ?? 'name').text, recipe.pageMark, num].filter(Boolean).join(' · ');
      page.append(h(doc, 'p', `page-mark page-mark--${marks}`, { html: encode(text) }));
    }
    pages.push(page);
  });

  return { pages, ctx };
}

export function mount(root, data, recipe, opts = {}){
  const doc = opts.doc ?? root.ownerDocument ?? globalThis.document;
  const { pages, ctx } = renderPages(data, recipe, doc, opts);
  if (root.replaceChildren) root.replaceChildren(...pages);
  else for (const p of pages) root.append(p);
  return ctx;
}

// measuring

// Cached per {format}@{theme} (one line in the 552px Letter column can be two in
// the 490px A4 one), with the column width so a stale entry is detectable.
export function countLines(el){
  const range = (el.ownerDocument ?? globalThis.document).createRange();
  range.selectNodeContents(el);
  const tops = new Set();
  for (const r of range.getClientRects())
    if (r.width > 0 && r.height > 0) tops.add(Math.round(r.top * 4) / 4);
  range.detach?.();
  return tops.size;
}

export function measureVariants(root){
  const col = root.querySelector('.band__content');
  const lines = {}, cols = {}, widths = {};
  // in columns each line is counted at its own column's width (the header's halves are the columns')
  const w = /\bw-(narrow|wide)\b/.exec(root.querySelector('.page.page--cols:not(.page--after-cols)')?.className ?? '')?.[1];
  for (const el of root.querySelectorAll('[data-variant]')){
    const n = countLines(el);
    if (!n) continue;
    const id = el.getAttribute('data-variant');
    lines[id] = n;
    const c = w && (el.closest('[data-col]')?.getAttribute('data-col') ?? (el.closest('.h-side, .colhead--side') ? 'side' : el.closest('.h-main, .colhead--main') ? 'main' : null));
    if (c){
      cols[id] = colSuffix({ width: w }, c);
      widths[id] = Math.round((el.closest('.band__content, .colhead, .h-main, .h-side') ?? el).getBoundingClientRect().width);
    }
  }
  return { colWidth: col ? Math.round(col.getBoundingClientRect().width) : null, lines, ...(w ? { cols, widths } : {}) };
}

// Only the fitter reads `measured`, so it can be deleted; it regenerates on render.
export function applyMeasured(data, key, measurement, at = new Date().toISOString().slice(0, 10)){
  const byId = new Map((data.variants ?? []).map(v => [v.id, v]));
  const written = [];
  for (const [id, lines] of Object.entries(measurement.lines ?? {})){
    const v = byId.get(id);
    if (!v) continue;                       // a recipe override has no home in the library
    v.metrics ??= { chars: [...v.text].length };
    v.metrics.measured ??= {};
    const c = measurement.cols?.[id];      // a line in a column is kept under its column's own key
    v.metrics.measured[key + (c ?? '')] = { lines, colWidth: c ? measurement.widths[id] : measurement.colWidth, at };
    written.push(id);
  }
  return written;
}

// The key of a stored measurement (src/fit.js `key` is this one): the paper and the theme alone for a resume with no overlays, no
// imported look and settings that are its look's own, so what is stored stays valid. Otherwise it adds what moves a line: the overlays,
// the imported look's id, and the settings that differ (preset: the ranking and the label padding; fonts, size, density, words).
// Colour moves none.
// shortcut: re-importing a theme under the same id keeps the old key; remove the theme or give it another name to re-measure.
export function measureKey(recipe){
  const look = lookOf(recipe), d = designOf(recipe, look), own = d && designOf({}, look);
  const moves = x => [x.preset, x.fonts, x.size, x.density, x.words].join();
  const more = [(recipe.overlays ?? []).join('+'), recipe.look ?? '', d && moves(d) !== moves(own) ? moves(d) : ''];
  return `${recipe.format}@${recipe.theme}${more.some(Boolean) ? `|${more.join('|')}` : ''}`;
}

// A page is full by pixels, not line counts, as checks/pagefit.mjs measures it,
// leaving out absolutely positioned furniture (.page-mark). The fitter checks its plan here.
export function pageFill(raw){
  const usable = raw.pageHeight - raw.padTop - raw.padBottom;
  const kids = raw.kids ?? [];
  const used = kids.length ? kids[kids.length - 1].bottom - kids[0].top : 0;
  const overflow = (raw.scrollHeight ?? 0) - (raw.clientHeight ?? 0);
  // The first band ending below the content box is the one that overflowed.
  const limit = raw.pageTop + raw.pageHeight - raw.padBottom;
  const bands = raw.bands ?? [];
  const past = bands.find(b => b.bottom > limit + 0.5) ?? null;
  const lineH = raw.lineH ?? null;
  return {
    usable, used,
    slack: usable - used,
    slackLines: lineH ? (usable - used) / lineH : null,
    fill: usable > 0 ? 100 * used / usable : 0,
    overflow,
    lineH,
    bands,
    overflowSection: overflow > 0 || past ? (past?.section ?? null) : null,
  };
}

// Read from the document, never assumed, because the theme owns it.
function bodyLineHeight(root, view){
  const li = root.querySelector('.bullets li');
  if (!li) return null;
  const cs = view.getComputedStyle(li);
  const lh = parseFloat(cs.lineHeight);
  if (Number.isFinite(lh)) return lh;                       // "normal" does not parse
  const fs = parseFloat(cs.fontSize);
  return Number.isFinite(fs) ? fs * 1.2 : null;
}

export function measurePages(root){
  const doc = root.ownerDocument ?? globalThis.document;
  const view = doc.defaultView ?? globalThis;
  const lineH = bodyLineHeight(root, view);
  return [...root.querySelectorAll('.page')].map((pg, n) => {
    const cs = view.getComputedStyle(pg);
    const r = pg.getBoundingClientRect();
    const kids = [...pg.children]
      .filter(el => { const p = view.getComputedStyle(el).position; return p !== 'absolute' && p !== 'fixed'; })
      .map(el => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
    const bands = [...pg.querySelectorAll('.band')].map(el => {
      const b = el.getBoundingClientRect();
      return { section: el.getAttribute('data-section') ?? el.getAttribute('aria-label') ?? null,
               top: b.top, bottom: b.bottom };
    });
    const fill = pageFill({
      pageTop: r.top, pageHeight: r.height,
      padTop: parseFloat(cs.paddingTop), padBottom: parseFloat(cs.paddingBottom),
      scrollHeight: pg.scrollHeight, clientHeight: pg.clientHeight,
      kids, bands, lineH,
    });
    // a page in columns ends where its longer column does (the grid's bottom); each column's own end, as a fill of the page, is for
    // Arrange for me and Fit's offers (the side's includes a panel's foot)
    const cw = pg.querySelector?.(':scope > .colwrap');
    if (cw && kids.length){
      const end = c => { const last = c?.lastElementChild; if (!last) return kids[0].top; return last.getBoundingClientRect().bottom + (parseFloat(view.getComputedStyle(c).paddingBottom) || 0); };
      const pct = y => (fill.usable > 0 ? 100 * (y - kids[0].top) / fill.usable : 0);
      fill.cols = { main: pct(end(cw.querySelector(':scope > .col-main'))), side: pct(end(cw.querySelector(':scope > .col-side'))) };
    }
    return { page: n + 1, ...fill };
  });
}

// probe

// The fitter swaps to phrasings it has never seen laid out. K passes, pass k printing
// every fact's k-th phrasing (opts.probe = k), give each one a line count.
export function probeCount(data, recipe){
  const lang = recipe.lang ?? 'en';
  const variants = new Map((data.variants ?? []).map(v => [v.id, v]));
  let k = 1;
  for (const f of data.facts ?? [])
    k = Math.max(k, (f.variants ?? []).filter(id => (variants.get(id)?.lang ?? 'en') === lang).length);
  return k;
}

// The recipe's own format and theme, so the column width is the printed one.
// The probe passes a resume needs: one, or in columns two, so each short section's lines are counted in the side and in the main column.
export function probeRecipes(data, recipe){
  const pr = probeRecipe(data, recipe);
  if (!pr.layout) return [pr];
  return [pr, { ...pr, layout: { ...pr.layout, spill: (data.sections ?? []).map(s => s.id).filter(canSide) } }];
}

export function probeRecipe(data, recipe){
  return {
    application: `${recipe.application ?? 'recipe'} (probe)`,
    format: recipe.format, theme: recipe.theme, overlays: recipe.overlays ?? [],
    ...(recipe.lang ? { lang: recipe.lang } : {}),
    ...(recipe.summary ? { summary: recipe.summary } : {}),
    ...(recipe.design ? { design: recipe.design } : {}),
    // in columns: every short section in the side; probeRecipes() adds the pass with them in the main column
    ...(layoutOf(recipe) ? { layout: { ...recipe.layout, spill: [] } } : {}),
    sections: (data.sections ?? []).filter(s => s.kind === 'entries').map(s => ({ id: s.id, work: s.content.work })),
    picks: {}, overrides: {},
    pages: [(data.sections ?? []).map(s => s.id)],
  };
}

export function defaultRecipe(data, format = 'us-letter', theme = 'b2-marker'){
  const ids = (data.sections ?? []).map(s => s.id);
  return {
    application: `${data.basics?.name ?? 'Untitled'} — ${format}`,
    date: new Date().toISOString().slice(0, 10),
    format, theme, overlays: [],
    sections: (data.sections ?? []).filter(s => s.kind === 'entries')
      .map(s => ({ id: s.id, work: s.content.work })),
    picks: {}, overrides: {},
    pages: [ids],
  };
}
