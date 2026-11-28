// A suggester's screen in a live review (the app opened by the suggester's link, src/ui/live.js joinAsGuest). The page in the middle,
// a quiet bar on top, a card beside each line they changed. A click on a line opens a small menu below it: the line's other versions,
// new words, a comment, remove, move. Their edits go to their own copy in memory; as they make them, what that copy prints goes to the
// host (src/model/suggest.js), who takes or rejects each change. A new state from the host (a change taken, the host's own edit) is the
// new base: the suggester's changes that still differ are put back on it.

import { t, h } from '../i18n/index.js';
import { versionsIn, wordDiff } from '../model/record.js';
import { pickVersion, setBulletOn, setOverride, moveBullet, printedFacts } from '../model/resume.js';
import * as RS from '../model/resumes.js';
import { linesOf, suggestionOf, changesOf, applyChange } from '../model/suggest.js';
import { live, post } from './live.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = x => structuredClone(x);
const SEND_MS = 300, CARD_W = 270;

let C = null;
let hovered = null;
const R = {
  name: '', base: new Map(), comments: new Map(), hostChanged: new Set(),
  pop: null,      // { fact, job, mode: 'menu' | 'words' | 'comment' | 'off' | 'resume' | 'general', at }
  sent: new Map(), timer: null, n: 0, lastId: null,
};
export const reviewer = R;      // read by the check

const st = () => C.store.state, rec = () => st().record, cur = () => st().cur;
const lang = () => cur()?.lang ?? 'en';
const commentsOf = id => R.comments.get(id) ?? [];
const textOf = l => (l ? (l.text ?? rec().variants.find(v => v.id === l.vid)?.text ?? '') : '');

export function initReviewer(ctx){
  C = ctx;
  for (const r of st().resumes) R.base.set(r.id, clone(r));
  document.body.classList.add('is-reviewer');
  if (!C.side().off) C.toggleSide();
  const lay = document.createElement('div');
  lay.id = 'revlay'; lay.className = 'editlay revlay';
  document.getElementById('pages').append(lay);
  const bar = document.createElement('div');
  bar.id = 'revbar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', t('rv.bar'));
  document.body.append(bar);
  document.addEventListener('click', onClick);
  const card = e => e.target.closest?.('#revlay .rvcard');
  document.addEventListener('mouseover', e => { const c = card(e); if (c && c.dataset.change !== hovered && !e.target.closest('button')) play(c.dataset.change); });
  document.addEventListener('mouseout', e => { const c = card(e); if (c && !c.contains(e.relatedTarget)) unplay(); });
  document.addEventListener('focusin', e => { const c = card(e); if (c && e.target === c) play(c.dataset.change); });
  document.addEventListener('focusout', e => { if (card(e) && !card({ target: e.relatedTarget ?? document.body })) unplay(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && R.pop){ R.pop = null; draw(); } });
  C.store.subscribe(() => { schedule(); draw(); later(); });
  live.onMessage = onHost;
  R.lastId = live.id;
  draw();
  askName();
  return { pick, place, draw };
}

// ---- the host's messages ----
function onHost(m){
  if (m.type === 'ended') return end();
  if (m.type === 'snapshot'){
    // a new connection (the network came back, the tab woke up) is a new guest to the host: say who this is again, and send it all
    if (live.id !== R.lastId){ R.lastId = live.id; R.sent.clear(); sayHello(); }
    rebase(m.state);
  }
  if (m.type === 'rejected' && typeof m.resumeId === 'string' && Array.isArray(m.ids)) revert(m.resumeId, m.ids);
}

// The host's new state is the new base; the suggester's changes that still differ from it are put back, as their own words.
function rebase(next){
  const openId = st().openId, s = clone(next);
  for (const r of s.resumes){
    const mine = st().resumes.find(x => x.id === r.id), old = R.base.get(r.id);
    R.base.set(r.id, clone(r));
    if (!mine || !old) continue;
    // only what this suggester changed, against the base they worked from: a line the host changed meanwhile is the host's
    const changes = changesOf(rec(), old, linesOf(rec(), mine), commentsOf(r.id));
    // a line the host changed since this suggester's last base
    const was = linesOf(rec(), old), now = linesOf(s.record, r);
    for (const c of changes) if (c.fact && JSON.stringify(find(was, c.fact)) !== JSON.stringify(find(now, c.fact))) R.hostChanged.add(`${r.id}|${c.id}`);
    RS.openSaved(s, r.id);
    for (const c of changes) try { applyChange(s, c, { resumeId: r.id, own: true }); } catch { /* a line the host has locked or removed: dropped */ }
    RS.settle(s);
  }
  if (s.resumes.some(r => r.id === openId)) RS.openSaved(s, openId);
  C.store.reset(s, 'live review');
  C.renderAll();
}
const find = (L, fact) => (L.summary?.fact === fact ? L.summary : Object.values(L.jobs).flat().find(l => l.fact === fact) ?? null);

// The host ended the session: the app's page goes.
function end(){
  clearTimeout(R.timer);
  const p = document.createElement('main');
  p.className = 'revend';
  p.innerHTML = `<h1>${h('rv.ended')}</h1><p>${h('rv.endedNote')}</p>`;
  document.body.replaceChildren(p);      // the copy leaves memory with the tab
}

// The host rejected these: they go back to the line as shared.
function revert(resumeId, ids){
  if (st().openId !== resumeId) return;
  for (const c of changes().filter(x => ids.includes(x.id))) undo(c);
  C.toast(t('rv.rejected', { n: ids.length }));
}

// ---- sending ----
function schedule(){
  clearTimeout(R.timer);
  R.timer = setTimeout(() => {
    const r = cur();
    if (!r || !live.id) return;
    const msg = JSON.stringify(suggestionOf(rec(), r, commentsOf(r.id)));
    if (R.sent.get(r.id) === msg) return;
    R.sent.set(r.id, msg);
    // not there: sent again with the next change
    post(JSON.parse(msg)).then(res => { if (!res.ok) throw new Error(res.status); }).catch(() => { R.sent.delete(r.id); C.toast(t('rv.notSent'), 'bad'); });
  }, SEND_MS);
}
const sayHello = () => post({ type: 'hello', name: R.name || t('live.guest') }).catch(() => {});

function askName(){
  const d = document.createElement('dialog');
  d.className = 'revname';
  d.innerHTML = `<form method="dialog"><h2>${h('rv.joinTitle')}</h2><p class="small">${h('rv.joinIntro')}</p>
    <label>${h('rv.yourName')} <input name="n" maxlength="60" autocomplete="name" required></label>
    <p class="note">${h('rv.honest')}</p>
    <div class="btns"><button class="primary" value="ok">${h('rv.join')}</button></div></form>`;
  document.body.append(d);
  d.addEventListener('close', () => { R.name = d.querySelector('input').value.replace(/\s+/g, ' ').trim().slice(0, 60); d.remove(); sayHello(); draw(); });
  d.addEventListener('cancel', e => e.preventDefault());
  d.showModal();
}

// ---- the changes, as the host will see them ----
const changes = () => {
  const r = cur(), base = r && R.base.get(r.id);
  return base ? changesOf(rec(), base, linesOf(rec(), r), commentsOf(r.id)) : [];
};

// Takes a change back on this copy: the line as shared, a comment gone.
function undo(c){
  const r = cur(), base = R.base.get(r.id), B = linesOf(rec(), base);
  if (c.kind === 'note' || c.comment){
    const at = commentsOf(r.id).filter(x => (c.kind === 'note' ? `note:${x.id}` !== c.id : x.on !== c.fact));
    R.comments.set(r.id, at);
    if (c.kind === 'note'){ draw(); schedule(); return; }
  }
  C.store.commit(d => { undoOn(d, c, B); }, t('rv.undo'));
}
// the line of change `c` as shared (B: what the shared resume prints), on a draft or a copy
function undoOn(d, c, B){
  const m = d.record, x = d.cur;
  if (c.kind === 'swap' || c.kind === 'wording'){ const b = find(B, c.fact); if (b?.vid) pickVersion(m, x, c.fact, b.vid); else if (b) setOverride(m, x, c.fact, b.text); }
  if (c.kind === 'on') setBulletOn(m, x, c.fact, false);
  if (c.kind === 'off'){
    setBulletOn(m, x, c.fact, true);
    const order = (B.jobs[c.job] ?? []).map(l => l.fact), next = order.slice(order.indexOf(c.fact) + 1).find(f => linesOf(m, x).jobs[c.job]?.some(l => l.fact === f));
    if (next) moveBullet(m, x, c.fact, next);
  }
  if (c.kind === 'order'){
    const here = new Set((linesOf(m, x).jobs[c.job] ?? []).map(l => l.fact)), o = (B.jobs[c.job] ?? []).map(l => l.fact).filter(f => here.has(f));
    for (let i = o.length - 2; i >= 0; i--) moveBullet(m, x, o[i], o[i + 1]);
  }
}

// the motion and the picture of one change (sheet.js preview, pagemotion.js picture), on either side of a live review
export function moOf(c){
  if (c.kind === 'swap' || c.kind === 'wording') return { kind: 'hover', words: c.fact, picture: [{ kind: 'words', fact: c.fact, ops: wordDiff(c.before, c.after) }] };
  if (c.kind === 'on') return { kind: 'apply', picture: [{ kind: 'add', fact: c.fact, label: t('rv.kindOn') }] };
  if (c.kind === 'off') return { kind: 'apply', picture: [{ kind: 'remove', fact: c.fact, label: t('rv.kindOff') }] };
  if (c.kind === 'order') return { kind: 'apply', picture: c.moves.map(m => ({ kind: 'move', fact: m.fact, wasLabel: t('sg.wasHere') })) };
  return null;
}

// A card under the pointer: the page goes back to the line as shared, then plays this suggester's change again and holds a picture
// of it until the card is left. Nothing is committed.
async function play(id){
  const c = changes().find(x => x.id === id), mo = c && moOf(c);
  if (!mo) return;
  if (c.kind === 'off') return hold(id, c, mo);
  hovered = id;
  const d = { record: clone(rec()), resumes: clone(st().resumes), cur: clone(cur()), openId: st().openId };
  try { undoOn(d, c, linesOf(rec(), R.base.get(cur().id))); } catch { hovered = null; return; }
  await C.livePreview(C.store.materialize(d.record), d.cur, { kind: mo.kind, words: mo.words });
  await new Promise(r => setTimeout(r, 450));
  if (hovered === id) await C.liveEnd(mo.picture);
}
// a line taken out is not on this suggester's page: it is shown back where it was, struck
async function hold(id, c, mo){
  hovered = id;
  const d = { record: clone(rec()), resumes: clone(st().resumes), cur: clone(cur()), openId: st().openId };
  try { undoOn(d, c, linesOf(rec(), R.base.get(cur().id))); } catch { hovered = null; return; }
  await C.livePreview(C.store.materialize(d.record), d.cur, mo);
}
async function unplay(){ if (!hovered) return; hovered = null; await C.liveEnd(); C.clearPicture(); }

// ---- a click on the page ----
// A line of the summary or of a job opens the menu; anything else only says what takes suggestions. Nothing is written in place.
export function pick(target){
  const L = linesOf(rec(), cur());
  const fact = target?.kind === 'bullet' ? target.id : null;
  const job = fact ? Object.entries(L.jobs).find(([, ls]) => ls.some(l => l.fact === fact))?.[0] ?? null : null;
  R.pop = fact && (job || L.summary?.fact === fact) ? { fact, job, mode: 'menu' } : { mode: 'other' };
  draw();
  return true;
}

function act(a, el){
  const r = cur(), p = R.pop;
  const commit = (fn, label) => { try { C.store.commit(d => { fn(d.record, d.cur); }, label); } catch (e) { C.toast(String(e?.message ?? e), 'bad'); } };
  switch (a){
    case 'version': commit((m, x) => pickVersion(m, x, p.fact, el.dataset.vid), t('rv.picked')); R.pop = null; break;
    case 'words': R.pop = { ...p, mode: 'words' }; break;
    case 'comment': R.pop = { ...p, mode: 'comment' }; break;
    case 'general': R.pop = { mode: 'general' }; break;
    case 'resumes': R.pop = R.pop?.mode === 'resume' ? null : { mode: 'resume' }; break;
    case 'open': C.openResume(el.dataset.id); R.pop = null; break;
    case 'remove': commit((m, x) => setBulletOn(m, x, p.fact, false), t('rv.removed')); R.pop = null; break;
    case 'up': case 'down': {
      const order = linesOf(rec(), r).jobs[p.job].map(l => l.fact), i = order.indexOf(p.fact);
      const before = a === 'up' ? order[i - 1] : order[i + 2] ?? null;
      if (a === 'up' ? i > 0 : i < order.length - 1) commit((m, x) => moveBullet(m, x, p.fact, before), t('rv.moved'));
      R.pop = null;      // the menu would cover the lines below, the next one to be clicked
      break;
    }
    case 'offs': R.pop = { job: el.dataset.job, mode: 'off' }; break;
    case 'putback': commit((m, x) => setBulletOn(m, x, el.dataset.fact, true), t('rv.putBack')); break;
    case 'save-words': {
      const v = document.querySelector('#revlay .rvpop textarea')?.value.replace(/\s+/g, ' ').trim();
      if (v && v !== textOf(find(linesOf(rec(), r), p.fact))) commit((m, x) => setOverride(m, x, p.fact, v), t('rv.reworded'));
      R.pop = null; break;
    }
    case 'save-comment': {
      const v = document.querySelector('#revlay .rvpop textarea, #revbar .rvpop textarea')?.value.trim().slice(0, 1000);
      if (v) R.comments.set(r.id, [...commentsOf(r.id), { id: `c${++R.n}-${Date.now().toString(36)}`, on: p.mode === 'general' ? null : p.fact, text: v }]);
      R.pop = null; schedule(); break;
    }
    case 'cancel': R.pop = null; break;
    case 'undo-change': { const c = changes().find(x => x.id === el.dataset.id); if (c) undo(c); break; }
    case 'rename': { const v = prompt(t('rv.yourName'), R.name); if (v != null){ R.name = v.replace(/\s+/g, ' ').trim().slice(0, 60); sayHello(); } break; }
    case 'leave': location.replace('about:blank'); return;
  }
  draw();
}

function onClick(e){
  const el = e.target.closest?.('[data-rv]');
  if (el){ e.preventDefault(); act(el.dataset.rv, el); return; }
  if (R.pop && !e.target.closest?.('.rvpop, #revbar') && !e.target.closest?.('#sheet')){ R.pop = null; draw(); }
}

// ---- drawing ----
const KIND = { swap: 'rv.kindSwap', wording: 'rv.kindWords', on: 'rv.kindOn', off: 'rv.kindOff', order: 'rv.kindOrder', note: 'rv.kindNote' };
export const diffHtml = ops => ops.map(o => (o.op === '…' ? '<span class="rvgap">…</span>' : o.op === '-' ? `<del>${esc(o.text)}</del>` : o.op === '+' ? `<ins>${esc(o.text)}</ins>` : esc(o.text))).join('');
export function changeHtml(c, { by = '', act = '' } = {}){
  const what = c.kind === 'swap' ? t('rv.kindSwapN', { from: c.from ?? '–', to: c.to ?? '–' }) : t(KIND[c.kind]);
  const body = c.kind === 'order' ? `<ul class="rvmoves">${c.moves.map(m => `<li>${m.to < m.from ? '↑' : '↓'} ${esc(m.text)}</li>`).join('')}</ul>` : c.diff.length ? `<p class="rvdiff">${diffHtml(c.diff)}</p>` : '';
  return `<span class="rvkind">${esc(what)}${by ? ` · ${esc(by)}` : ''}</span>${body}${c.comment ? `<blockquote>${esc(c.comment)}</blockquote>` : ''}${act}`;
}

function barHtml(){
  const rs = st().resumes, n = changes().length;
  const pop = R.pop?.mode === 'resume' ? `<div class="rvpop rvlist" role="menu">${rs.map(r => `<button role="menuitemradio" aria-checked="${r.id === st().openId}" data-rv="open" data-id="${esc(r.id)}">${esc(C.resumeName(r))}</button>`).join('')}</div>`
    : R.pop?.mode === 'general' ? `<div class="rvpop"><label>${h('rv.generalHead')}<textarea rows="3" maxlength="1000"></textarea></label><div class="btns"><button class="primary sm" data-rv="save-comment">${h('rv.addComment')}</button><button class="sm ghost" data-rv="cancel">${h('btn.cancel')}</button></div></div>` : '';
  return `<button class="sm" data-rv="resumes" aria-haspopup="menu" aria-expanded="${R.pop?.mode === 'resume'}" aria-label="${esc(`${t('rv.suggesting')} ${C.resumeName(cur())}`)}" title="${esc(C.resumeName(cur()))}" ${rs.length > 1 ? '' : 'disabled'}>${esc(C.resumeName(cur()))}${rs.length > 1 ? ' ▾' : ''}</button>
    <span class="rvcount" role="status">${h('rv.count', { n })}</span>
    <button class="sm" data-rv="general">${h('rv.general')}</button>
    <button class="sm ghost" data-rv="rename" title="${esc(t('rv.rename'))}">${esc(R.name || t('live.guest'))}</button>
    <button class="sm ghost" data-rv="leave">${h('rv.leave')}</button>${pop}`;
}

function popHtml(){
  const p = R.pop;
  if (!p || p.mode === 'resume' || p.mode === 'general') return '';
  if (p.mode === 'other') return `<div class="rvpop" role="dialog"><p class="small">${h('rv.onlyLines')}</p><div class="btns"><button class="sm" data-rv="general">${h('rv.general')}</button><button class="sm ghost" data-rv="cancel">${h('rv.close')}</button></div></div>`;
  const r = cur(), L = linesOf(rec(), r);
  if (p.mode === 'off'){
    const offs = offLines(p.job);
    return `<div class="rvpop" role="dialog"><p class="small">${h('rv.offHead')}</p><ul class="rvoffs">${offs.map(f => `<li><span>${esc(versionsIn(rec(), f, lang())[0]?.text ?? f)}</span><button class="sm" data-rv="putback" data-fact="${esc(f)}">${h('rv.putBackBtn')}</button></li>`).join('')}</ul><button class="sm ghost" data-rv="cancel">${h('rv.close')}</button></div>`;
  }
  const line = find(L, p.fact), now = textOf(line);
  if (p.mode === 'words') return `<div class="rvpop" role="dialog"><label>${h('rv.wordsHead')}<textarea rows="4" maxlength="2000">${esc(now)}</textarea></label><div class="btns"><button class="primary sm" data-rv="save-words">${h('rv.suggestWords')}</button><button class="sm ghost" data-rv="cancel">${h('btn.cancel')}</button></div></div>`;
  if (p.mode === 'comment') return `<div class="rvpop" role="dialog"><label>${h('rv.commentHead')}<textarea rows="3" maxlength="1000"></textarea></label><div class="btns"><button class="primary sm" data-rv="save-comment">${h('rv.addComment')}</button><button class="sm ghost" data-rv="cancel">${h('btn.cancel')}</button></div></div>`;
  const vs = versionsIn(rec(), p.fact, lang()), order = p.job ? L.jobs[p.job].map(l => l.fact) : [], i = order.indexOf(p.fact);
  return `<div class="rvpop" role="dialog" aria-label="${esc(t('rv.lineMenu'))}">
    ${vs.length > 1 ? `<p class="rvh">${h('rv.versions')}</p><div class="rvvers" role="radiogroup">${vs.map(v => `<button role="radio" aria-checked="${line?.vid === v.id}" data-rv="version" data-vid="${esc(v.id)}"><b>v${esc(v.n)}</b> ${esc(v.text)}</button>`).join('')}</div>` : ''}
    <div class="btns"><button class="sm" data-rv="words">${h('rv.newWords')}</button><button class="sm" data-rv="comment">${h('rv.comment')}</button>
      ${p.job ? `<button class="sm" data-rv="up" ${i > 0 ? '' : 'disabled'} aria-label="${esc(t('rv.up'))}">↑</button><button class="sm" data-rv="down" ${i < order.length - 1 ? '' : 'disabled'} aria-label="${esc(t('rv.down'))}">↓</button><button class="sm del" data-rv="remove">${h('rv.remove')}</button>` : ''}
      <button class="sm ghost" data-rv="cancel">${h('rv.close')}</button></div></div>`;
}

// a job's lines the record has and this resume does not print
const offLines = job => {
  const printed = new Set((linesOf(rec(), cur()).jobs[job] ?? []).map(l => l.fact));
  return (rec().work.find(w => w.id === job)?.highlights ?? []).filter(f => !printed.has(f) && versionsIn(rec(), f, lang()).length);
};

export function draw(){
  const bar = document.getElementById('revbar'), lay = document.getElementById('revlay');
  if (!bar || !lay || !cur()) return;
  bar.innerHTML = barHtml();
  const rid = st().openId;
  const cards = changes().map(c => `<article class="rvcard${R.hostChanged.has(`${rid}|${c.id}`) ? ' is-host' : ''}" data-change="${esc(c.id)}" tabindex="0">${changeHtml(c, { act: `${R.hostChanged.has(`${rid}|${c.id}`) ? `<p class="rvwarn">${h('rv.hostChanged')}</p>` : ''}<button class="sm ghost" data-rv="undo-change" data-id="${esc(c.id)}">${h('rv.undoBtn')}</button>` })}</article>`);
  const titles = new Map(printedFacts(rec(), cur()).work.map(w => [w.job, w.position?.text ?? '']));
  const chips = Object.keys(linesOf(rec(), cur()).jobs).map(j => [j, offLines(j).length]).filter(([, n]) => n)
    .map(([j, n]) => `<button class="rvchip sm" data-rv="offs" data-job="${esc(j)}">${h('rv.notOnPage', { n })}${titles.get(j) ? ` · ${esc(titles.get(j))}` : ''}</button>`);
  lay.innerHTML = cards.join('') + chips.join('') + popHtml();
  place();
}
const later = () => { setTimeout(place, 120); setTimeout(place, 600); };      // after the page is drawn again

// Every card beside its line, in the camera's pixels: cards follow their lines down the page, one under the other where they meet.
export function place(){
  const lay = document.getElementById('revlay'), pages = document.getElementById('pages');
  if (!lay || !pages || !cur()) return;
  const ix = C.ix(), boxes = C.sheet.pageBoxes().map(b => C.canvas.screenRect(b));
  if (!boxes.length) return;
  const right = Math.max(...boxes.map(b => b.left + b.width)), top0 = Math.min(...boxes.map(b => b.top));
  const room = pages.clientWidth - right - 24, w = Math.min(CARD_W, Math.max(200, room));
  const x = room >= 200 ? right + 16 : pages.clientWidth - w - 8;
  const rectOf = fact => { const el = fact && C.sheet.elOf(fact, ix); return el ? C.canvas.screenRect(C.sheet.rectOfEl(el)) : null; };
  const L = linesOf(rec(), cur()), B = linesOf(rec(), R.base.get(cur().id) ?? cur());
  const anchor = c => {
    if (c.kind === 'order') return rectOf(c.moves[0]?.fact);
    if (c.kind === 'off'){ const o = (B.jobs[c.job] ?? []).map(l => l.fact), i = o.indexOf(c.fact); return rectOf([...o.slice(i + 1), ...o.slice(0, i).reverse()].find(f => find(L, f))); }
    return c.fact ? rectOf(c.fact) : null;
  };
  const list = changes();
  const items = [...lay.querySelectorAll('.rvcard')].map((el, i) => ({ el, y: anchor(list[i])?.top ?? top0 }));
  for (const el of lay.querySelectorAll('.rvchip')){ const ls = L.jobs[el.dataset.job] ?? []; const r = rectOf(ls.at(-1)?.fact); items.push({ el, y: r ? r.top + r.height : top0 }); }
  items.sort((a, b) => a.y - b.y);
  const bar = document.getElementById('revbar')?.getBoundingClientRect(), box = pages.getBoundingClientRect();
  let floor = bar && bar.left < box.left + x + w ? bar.bottom - box.top + 8 : -Infinity;      // under the bar where they meet
  for (const it of items){
    const y = Math.max(it.y, floor);
    Object.assign(it.el.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.round(w)}px` });
    floor = y + it.el.offsetHeight + 8;
  }
  const pop = lay.querySelector('.rvpop');
  if (pop){
    const r = rectOf(R.pop?.fact) ?? (R.pop?.job ? rectOf((L.jobs[R.pop.job] ?? []).at(-1)?.fact) : null) ?? { left: boxes[0].left + 24, top: top0 + 24, height: 0 };
    const pw = Math.min(360, pages.clientWidth - 16);
    Object.assign(pop.style, { left: `${Math.round(Math.min(Math.max(8, r.left), pages.clientWidth - pw - 8))}px`, top: `${Math.round(r.top + r.height + 6)}px`, width: `${pw}px` });
  }
}
