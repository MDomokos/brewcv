// "Changes from another device": shown before a big change from another device is applied (src/store/space.js asks, reviewPlan in
// src/model/merge.js lists it). Accept is the way on. Rejecting takes four clicks, since it is pushed back to every device.

import { t, h } from '../i18n/index.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const how = c => c.change === 'added' ? t('sync.added') : c.change === 'removed' ? t('sync.removed')
  : [c.add ? t('sync.linesAdded', { n: c.add }) : '', c.drop ? t('sync.linesDropped', { n: c.drop }) : ''].filter(Boolean).join(', ') || t('sync.otherChange');

export const reviewHtml = (plan, step = 0) => `<h2 id="sync-h">${h(plan.fresh ? 'sync.titleNew' : 'sync.title')}</h2>
  <p>${plan.file ? h('sync.introFile', { name: plan.device }) : h(plan.fresh ? 'sync.introNew' : 'sync.introOut', { device: plan.device, n: plan.changes.length })}</p>
  ${plan.older ? `<p class="syncwarn">${h('sync.older', { device: plan.device, app: plan.older })}</p>` : ''}
  <ul class="syncl">${plan.changes.map(c => `<li data-change="${c.change}"><b>${esc(c.name)}</b> <span>${esc(how(c))}</span></li>`).join('')}
  ${plan.other ? `<li><span>${h('sync.other', { n: plan.other })}</span></li>` : ''}</ul>
  ${step ? `<p class="syncwarn" role="alert">${h(plan.file ? 'sync.rejectFile' : 'sync.rejectWarn')}</p>
    <label class="syncok"><input type="checkbox" id="sync-ok"> ${h('sync.understand')}</label>` : ''}
  <div class="btns"><button class="primary" data-s="accept" ${step ? '' : 'autofocus'}>${h('sync.accept')}</button>
    ${step ? `<button class="del" data-s="final" disabled>${h('sync.rejectFinal')}</button><button class="ghost" data-s="back">${h('btn.cancel')}</button>` : `<button class="ghost" data-s="reject">${h('sync.reject')}</button>`}</div>`;

// Resolves 'accept' or 'reject'. Esc does neither: the question stays until one button is pressed.
export function reviewSync(plan, doc = document){
  return new Promise(done => {
    const d = doc.createElement('dialog');
    d.className = 'syncreview';
    d.setAttribute('aria-labelledby', 'sync-h');
    const draw = step => { d.innerHTML = reviewHtml(plan, step); d.querySelector('[autofocus]')?.focus(); };
    d.addEventListener('cancel', e => e.preventDefault());
    d.addEventListener('click', e => {
      const s = e.target.closest?.('[data-s]')?.dataset.s;
      if (s === 'reject') draw(1);
      else if (s === 'back') draw(0);
      else if (s === 'accept' || s === 'final'){ d.close(); d.remove(); done(s === 'accept' ? 'accept' : 'reject'); }
    });
    d.addEventListener('change', e => { if (e.target.id === 'sync-ok') d.querySelector('[data-s=final]').disabled = !e.target.checked; });
    doc.body.append(d);
    draw(0);
    d.showModal();
  });
}
