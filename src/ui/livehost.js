// "Live review": the host's panel. Off: the resumes to share and Start. On: the viewer's and the suggester's links, who is in,
// New links and End. The session itself is src/ui/live.js; this only draws it and asks it.

import { t, h } from '../i18n/index.js';
import { groupHtml } from './parts.js';
import { session, linkOf, startSession, stopSession, newLinks } from './live.js';

let C = null;
const P = { pick: null, addr: 0, busy: false };      // the ticks before Start (null: the open resume), the address the links use
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function initLiveHost(ctx){ C = ctx; return api; }

const resumes = () => C.store.state.resumes ?? [];
const picked = () => P.pick ?? new Set([C.store.state.openId].filter(Boolean));

function offHtml(){
  const pick = picked(), rs = resumes();
  return `${groupHtml(t('live.shareHead'), `<ul class="livelist">${rs.map(r => `<li><label><input type="checkbox" data-live-share="${esc(r.id)}" ${pick.has(r.id) ? 'checked' : ''}> ${esc(C.resumeName(r))}</label></li>`).join('')}</ul>
    <div class="btns"><button class="sm" data-act="live-all" ${pick.size === rs.length ? 'disabled' : ''}>${h('live.all')}</button></div>`)}
    <div class="btns"><button class="primary" data-act="live-start" ${!pick.size || P.busy ? 'disabled' : ''}>${h('live.start')}</button></div>
    <p class="note">${h('live.stays')}</p>`;
}

function onHtml(){
  const addrs = session.addrs.length ? session.addrs : [location.hostname];
  const at = addrs[Math.min(P.addr, addrs.length - 1)];
  const link = (kind, head) => `<span class="lbl">${h(head)}</span>
    <div class="liverow"><input type="text" readonly value="${esc(linkOf(at, kind))}" aria-label="${esc(t(head))}" data-live-link="${kind}"><button class="sm" data-act="live-copy" data-k="${kind}">${h('live.copy')}</button></div>`;
  const pick = addrs.length > 1 ? `<span class="lbl">${h('live.address')}</span><span class="seg" role="group" aria-label="${esc(t('live.address'))}">${addrs.map((a, i) => `<button type="button" class="sm" data-act="live-addr" data-i="${i}" aria-pressed="${a === at}">${esc(a)}</button>`).join('')}</span>` : '';
  const guests = [...session.guests.values()];
  const who = guests.length ? `<ul class="livelist">${guests.map(g => `<li><b>${esc(g.name || t('live.guest'))}</b> <span class="muted">${h(g.kind === 'view' ? 'live.viewer' : 'live.suggester')} · ${esc(g.addr)}</span></li>`).join('')}</ul>` : `<p class="small muted">${h('live.noOne')}</p>`;
  const shared = resumes().filter(r => session.shared.includes(r.id));
  return `${groupHtml(t('live.links'), `<div class="livelinks">${pick}${link('view', 'live.viewLink')}${link('suggest', 'live.suggestLink')}</div><p class="note">${h('live.linkNote')}</p>`)}
    ${groupHtml(t('live.who'), who)}
    ${groupHtml(t('live.shared'), `<ul class="livelist">${shared.map(r => `<li>${esc(C.resumeName(r))}</li>`).join('')}</ul>`)}
    <div class="btns"><button data-act="live-new" ${P.busy ? 'disabled' : ''}>${h('live.newLinks')}</button><button class="del" data-act="live-stop" ${P.busy ? 'disabled' : ''}>${h('live.end')}</button></div>`;
}

const view = () => `<h2 class="title">${h(session.on ? 'live.onTitle' : 'live.title')}</h2>
  ${session.on ? '' : `<p class="small muted">${h('live.intro')}</p>`}
  ${session.on ? onHtml() : offHtml()}`;

async function busy(fn){
  P.busy = true; C.renderBody();
  try { await fn(); } catch (e) { C.toast(t('live.failed', { why: e?.message ?? String(e) }), 'bad'); }
  P.busy = false; C.renderBody();
}

async function act(a, tg){
  switch (a){
    case 'live-addr': P.addr = +tg.dataset.i; C.renderBody(); return true;
    case 'live-all': P.pick = new Set(resumes().map(r => r.id)); C.renderBody(); return true;
    case 'live-start': await busy(() => startSession([...picked()])); return true;
    case 'live-stop': await busy(stopSession); return true;
    case 'live-new': await busy(newLinks); C.toast(t('live.newDone')); return true;
    case 'live-copy': {
      const v = document.querySelector(`[data-live-link="${tg.dataset.k}"]`)?.value ?? '';
      let ok = false;
      try { await navigator.clipboard.writeText(v); ok = true; } catch { /* no clipboard: the link stays to select by hand */ }
      C.toast(t(ok ? 'live.copied' : 'live.copyFailed'), ok ? '' : 'bad');
      return true;
    }
  }
  return false;
}

function bind(body){
  body.addEventListener('change', e => {
    const el = e.target;
    if (!el.closest?.('[data-mode=live]')) return;
    if (el.dataset.liveShare !== undefined){
      const pick = new Set(picked());
      if (el.checked) pick.add(el.dataset.liveShare); else pick.delete(el.dataset.liveShare);
      P.pick = pick; C.renderBody();
    }
  });
}

// what a guest coming and going says, as a toast
export function sayOf(what, g){
  const name = g?.name || t('live.guest');
  return { join: t(g?.kind === 'view' ? 'live.joinedView' : 'live.joinedSuggest'), leave: t('live.left', { name }), warn: t('live.idleWarn'), ended: t('live.idleEnded') }[what];
}

const api = { views: { live: view }, act, bind };
