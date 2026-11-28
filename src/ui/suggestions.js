// "Suggestions": the host's list of what suggesters propose in a live review (src/ui/live.js pending), by suggester, resume and job.
// Each card says what kind of change it is and shows only the words that change; Accept takes it into the resume (one undo step) and
// plays it on the page as it lands, Reject sends it back. A card under the pointer or the keyboard plays the change on the page,
// on a copy, and holds a picture of it (src/ui/pagemotion.js picture) until it is left. Lines with a pending suggestion get a mark on the
// page, which viewers see too.

import { t, h } from '../i18n/index.js';
import { printedFacts } from '../model/resume.js';
import { applyChange } from '../model/suggest.js';
import { session, pending, accept, reject } from './live.js';
import { changeHtml, moOf } from './reviewer.js';

let C = null, hovered = null;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = x => structuredClone(x);
const st = () => C.store.state;

export function initSuggestions(ctx){
  C = ctx;
  const lay = document.createElement('div');
  lay.id = 'suglay'; lay.className = 'editlay suglay';
  document.getElementById('pages').append(lay);
  return api;
}

export const count = () => pending().reduce((n, p) => n + p.changes.length, 0);

// The host's resume with this one change, on a copy: new words as the line's own text, so the page can move its words.
function previewOf(item, c){
  const d = { record: clone(st().record), resumes: clone(st().resumes), cur: clone(st().cur), openId: st().openId };
  if (c.kind === 'off') return d;      // the line stays where it is, struck, rather than folding away under the others
  applyChange(d, c, { resumeId: item.resumeId, own: true });
  return d;
}

async function show(key){
  const [gid, rid, cid] = key.split('|');
  const item = pending().find(p => String(p.id) === gid && p.resumeId === rid), c = item?.changes.find(x => x.id === cid);
  if (!c || rid !== st().openId) return;      // a change on another resume plays once it is open (a click on its card)
  const mo = moOf(c);
  if (!mo) return;
  hovered = key;
  try { const d = previewOf(item, c); await C.livePreview(C.store.materialize(d.record), d.cur, mo); } catch { hovered = null; }
}
async function leave(){ if (!hovered) return; hovered = null; await C.liveEnd(); }

const KIND_ORDER = { summary: 0 };
function view(){
  const list = pending();
  if (!list.length) return `<h2 class="title">${h('sg.title')}</h2><p class="small muted">${h(session.on ? 'sg.none' : 'sg.off')}</p>`;
  const rs = st().resumes, many = new Set(list.map(p => p.resumeId)).size > 1 || list.some(p => p.resumeId !== st().openId);
  return `<h2 class="title">${h('sg.title')}</h2>${list.map(p => {
    const r = rs.find(x => x.id === p.resumeId), titles = new Map(printedFacts(st().record, r).work.map(w => [w.job, w.position?.text ?? '']));
    const groups = new Map();
    for (const c of p.changes){ const k = c.kind === 'note' && !c.fact ? '' : c.job ?? 'summary'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
    const head = k => (k === '' ? t('sg.whole') : k === 'summary' ? t('sg.summary') : titles.get(k) ?? k);
    const cards = [...groups].sort(([a], [b]) => (KIND_ORDER[a] ?? 1) - (KIND_ORDER[b] ?? 1)).map(([k, cs]) => `<h4 class="sgjob">${esc(head(k))}</h4>${cs.map(c => {
      const key = `${p.id}|${p.resumeId}|${c.id}`;
      const btns = c.kind === 'note' ? `<button class="sm" data-act="sg-reject" data-k="${esc(key)}">${h('sg.dismiss')}</button>`
        : `<button class="sm primary" data-act="sg-accept" data-k="${esc(key)}">${h('sg.accept')}</button><button class="sm" data-act="sg-reject" data-k="${esc(key)}">${h('sg.reject')}</button>`;
      return `<article class="sgcard rvcard" data-sg="${esc(key)}" tabindex="0">${changeHtml(c, { act: `${c.since ? `<p class="rvwarn">${h('sg.since')}</p>` : ''}<div class="btns">${btns}</div>` })}</article>`;
    }).join('')}`).join('');
    return `<section class="sgroup sgguest"><h3 class="sgh">${esc(p.name || t('live.guest'))} <span class="sgs">· ${h('rv.count', { n: p.changes.length })}</span></h3>
      ${many ? `<p class="small muted">${h('sg.on', { name: C.resumeName(r) })}</p>` : ''}
      ${p.changes.some(c => c.kind !== 'note') ? `<div class="btns"><button class="sm" data-act="sg-all" data-k="${esc(`${p.id}|${p.resumeId}`)}">${h('sg.acceptAll')}</button></div>` : ''}
      ${cards}</section>`;
  }).join('')}`;
}

async function act(a, tg){
  if (!['sg-accept', 'sg-reject', 'sg-all'].includes(a)) return false;
  const [gid, rid, cid] = tg.dataset.k.split('|'), item = pending().find(p => String(p.id) === gid && p.resumeId === rid);
  if (!item) return true;
  await leave();
  const ids = a === 'sg-all' ? item.changes.map(c => c.id) : [cid];
  if (a === 'sg-reject'){ reject(+gid, rid, ids); return true; }
  const one = item.changes.find(c => c.id === ids[0]);
  if (ids.length === 1 && rid === st().openId){ const mo = moOf(one); if (mo) C.morphNext({ kind: mo.kind, words: mo.words }); }      // it plays as it lands
  const n = accept(+gid, rid, ids, t('sg.undo', { name: item.name || t('live.guest') }));
  if (n) C.toast(t('sg.accepted', { n }));
  return true;
}

function bind(body){
  const card = e => e.target.closest?.('[data-mode=suggestions] .sgcard');
  body.addEventListener('mouseover', e => { const c = card(e); if (c && c.dataset.sg !== hovered && !e.target.closest('button')) show(c.dataset.sg); });
  body.addEventListener('mouseout', e => { const c = card(e); if (c && !c.contains(e.relatedTarget)) leave(); });
  body.addEventListener('focusin', e => { const c = card(e); if (c && e.target === c) show(c.dataset.sg); });
  body.addEventListener('focusout', e => { if (card(e) && !card({ target: e.relatedTarget ?? document.body })) leave(); });
  // a click on a card: its resume opens if it is another, and the change plays again
  body.addEventListener('click', async e => {
    const c = card(e);
    if (!c || e.target.closest('button')) return;
    const rid = c.dataset.sg.split('|')[1];
    if (rid !== st().openId){ C.openResume(rid); return; }
    await leave(); show(c.dataset.sg);
  });
}

// a dot beside each line of the open resume that has a suggestion waiting, with how many
export function mark(){
  const lay = document.getElementById('suglay');
  if (!lay) return;
  const n = new Map();
  for (const p of pending()) if (p.resumeId === st().openId) for (const c of p.changes){ const f = c.kind === 'order' ? c.moves[0]?.fact : c.fact; if (f) n.set(f, (n.get(f) ?? 0) + 1); }
  lay.innerHTML = [...n].map(([f, k]) => `<span class="sgdot" data-fact="${esc(f)}" title="${esc(t('sg.waiting', { n: k }))}">${k}</span>`).join('');
  place();
}
export function place(){
  const lay = document.getElementById('suglay');
  if (!lay?.firstChild) return;
  const ix = C.ix();
  for (const el of lay.children){
    const line = C.sheet.elOf(el.dataset.fact, ix), r = line ? C.canvas.screenRect(C.sheet.rectOfEl(line)) : null;
    el.hidden = !r;
    if (r) Object.assign(el.style, { left: `${Math.round(r.left - 22)}px`, top: `${Math.round(r.top)}px` });
  }
}

const api = { views: { suggestions: view }, act, bind, mark, place };
