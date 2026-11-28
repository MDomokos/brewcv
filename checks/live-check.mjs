#!/usr/bin/env node
// node checks/live-check.mjs  (needs Playwright and a Chromium: CHROME_PATH)
// Live review: the Node twin of the pipe, a host page and guests in their own browser contexts. Guests open the twin by a name the
// browser maps to loopback, so their pages are plain HTTP and not a secure context, as on a LAN, whatever the firewall allows.
// The host starts the session from its panel (src/ui/livehost.js) and the guests join by the links it shows: the viewer (view.html)
// replays the host's window and follows it; the suggester's app (#join) gets the shared resumes, to it alone.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTwin, isPrivate, joinOf } from './lib/live-twin.mjs';
import { findBrowser } from '../scripts/export-pdf.mjs';

for (const a of ['127.0.0.1', '::1', '10.1.2.3', '172.31.0.1', '192.168.0.231', '169.254.1.1', '100.64.0.1', '100.127.255.254', 'fd7a:115c:a1e0::1', 'fe80::1', '::ffff:192.168.1.2'])
  assert.ok(isPrivate(a), a);
for (const a of ['8.8.8.8', '172.32.0.1', '100.63.255.255', '100.128.0.1', '192.169.0.1', '2001:db8::1', '::ffff:8.8.8.8', 'fec0::1'])
  assert.ok(!isPrivate(a), a);
{ const v = '0123456789abcdef0123456789abcdef', g = 'fedcba9876543210fedcba9876543210', s = { view: v, suggest: g };      // as join_of in live.rs
  assert.deepEqual(joinOf(`t=${v}&as=view`, s), { suggester: false, kind: 'view' }); assert.deepEqual(joinOf(`t=${g}&as=app`, s), { suggester: true, kind: 'app' });
  for (const q of ['', `t=${v}&as=app`, `t=${v}`, `t=${g}x`, `t=${g}&as=`, `t=${g}&as=App`, `t=${g}&as=app&x=1`, `as=app&t=${g}`, 't=0']) assert.equal(joinOf(q, s), null, q);
  assert.equal(joinOf(`t=${g}&as=app`, null), null); }

let chromium;
try { ({ chromium } = await import('playwright')); } catch { console.log('live-check: skipped, no playwright'); process.exit(0); }
let sends = 0;
const { server, port, drop } = await startTwin({ log: l => { if (l.startsWith('POST /live/send')) sends++; } });
const GUEST = 'brewcv-guest.test';
const browser = await chromium.launch({ executablePath: findBrowser() ?? undefined, args: [`--host-resolver-rules=MAP ${GUEST} 127.0.0.1`] });
const fail = [];
const sheet = 'document.querySelector("iframe.sheet-frame")?.contentDocument?.querySelector(".document")?.textContent.trim().length > 200';
// what the host's screen shows: the pressed and current controls, by their text
const SIG = `[...document.querySelectorAll('[aria-pressed="true"],[aria-current]')].map(e => e.textContent.trim()).join('|')`;
// polled from here: the pages' policy refuses the string predicates waitForFunction would run in them
const until = async (p, expr, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 100))) if (await p.evaluate(expr).catch(() => false)) return true; return false; };
const replayed = f => `(() => { const document = window.document.querySelector('#stage iframe')?.contentDocument; return document ? (${f}) : null; })()`;
try {
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const hostErrors = [];
  host.on('pageerror', e => hostErrors.push(String(e)));
  await host.goto(`http://127.0.0.1:${port}/?memory&live-host`);
  await host.waitForFunction(() => window.__wb?.ui.ready);
  // Start, from the panel: the open resume is ticked
  await host.evaluate(() => window.__wb.setView('live'));
  await host.click('[data-act=live-start]');
  await host.waitForSelector('[data-live-link=suggest]');
  const guestLink = async k => (await host.inputValue(`[data-live-link=${k}]`)).replace('//127.0.0.1:', `//${GUEST}:`);
  const viewLink = await guestLink('view'), suggestLink = await guestLink('suggest');
  const token = new URL(viewLink).hash.slice(6), suggestToken = new URL(suggestLink).hash.slice(6);
  if (!/^[0-9a-f]{32}$/.test(token) || !/^[0-9a-f]{32}$/.test(suggestToken) || token === suggestToken) fail.push(`the panel's links: ${viewLink} ${suggestLink}`);
  await host.evaluate(() => window.__wb.setView(null));
  await until(host, sheet);

  // a viewer
  const viewer = async () => {
    const p = await (await browser.newContext({ viewport: { width: 1024, height: 700 } })).newPage();
    p.errors = [];
    p.on('pageerror', e => p.errors.push(String(e)));
    // the stream this check drops on purpose is logged by the browser as cut short
    p.on('console', m => { if (m.type() === 'error' && !/ERR_INCOMPLETE_CHUNKED_ENCODING/.test(m.text())) p.errors.push(m.text()); });
    await p.goto(viewLink);
    const shown = await until(p, replayed(sheet));
    return { p, shown };
  };
  const v1 = await viewer();
  if (!v1.shown) fail.push('the viewer does not show the host\'s resume');

  // the suggester's app, which gets the shared resumes and the career they print
  const same = 'window.same = r => JSON.stringify({ ...r, recordId: undefined })';      // restoring gives a record with no id one (persist.restore)
  await host.evaluate(same);
  const sharedNow = () => host.evaluate(async () => { const { scoped } = await import('/src/model/suggest.js'), { session } = await import('/src/ui/live.js');
    const st = scoped(window.__wb.store.materialize(), session.shared); return { record: same(st.record), resumes: st.resumes.map(r => r.id), all: window.__wb.store.state.resumes.length }; });
  const errors = [];
  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  guest.on('pageerror', e => errors.push(String(e)));
  guest.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await guest.goto(suggestLink);
  await guest.waitForFunction(() => window.__wb?.ui.ready, null, { timeout: 20_000 });
  await guest.fill('dialog.revname input', 'Ann');
  await guest.click('dialog.revname button.primary');
  await guest.evaluate(same);
  const g = await guest.evaluate(() => ({ secure: isSecureContext, subtle: !!globalThis.crypto?.subtle, sw: 'serviceWorker' in navigator, locks: !!navigator.locks,
    readOnly: window.__wb.ui.readOnly, record: same(window.__wb.store.state.record), resumes: window.__wb.store.state.resumes.map(r => r.id), hash: location.hash }));
  const h = await sharedNow();
  const acks = await guest.waitForFunction(async () => (await import('/src/ui/live.js')).live.acks.length, null, { timeout: 5000 }).then(() => true, () => false);
  if (g.record !== h.record) fail.push('the suggester has not got the shared part of the host\'s career');
  if (g.resumes.join() !== h.resumes.join() || h.all < 2 || g.resumes.length !== 1) fail.push(`the suggester got resumes ${g.resumes.join()} (shared: ${h.resumes.join()}, of ${h.all})`);
  const who = await host.evaluate(async () => [...(await import('/src/ui/live.js')).session.guests.values()].map(x => `${x.kind}:${x.name}`).sort().join());
  if (who !== 'suggest:Ann,view:') fail.push(`the host's guests: ${who}`);
  if (!g.readOnly) fail.push('the read-only app is not read-only');
  if (!g.hash.includes(suggestToken)) fail.push('the suggester\'s address lost its link, so a reload could not join again');
  if (!acks) fail.push('the read-only app\'s POST came back to it as no ack');
  if (g.secure) fail.push('the guest page is a secure context, so plain HTTP is not what was checked');
  console.log(`live-check: guest on plain HTTP: secure context ${g.secure}, crypto.subtle ${g.subtle}, service worker ${g.sw}, navigator.locks ${g.locks}`);
  if (errors.length) fail.push('suggester page errors:\n    ' + errors.join('\n    '));
  const kept = (await guest.context().storageState()).origins;
  if (kept.length) fail.push(`the suggester's browser kept: ${JSON.stringify(kept.map(o => [o.origin, o.localStorage.map(x => x.name)]))}`);
  const sw = await guest.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.() ?? []).length);
  if (sw) fail.push('the suggester registered a service worker');

  // ---- suggesting: every kind of change on the suggester's copy, seen, played, taken and turned down on the host ----
  await host.evaluate(() => window.__wb.setView(null));
  await until(host, sheet);
  const lines = guest.frameLocator('iframe.sheet-frame').locator('.entries li[data-variant]');
  // each step after the page is drawn again (a click on a page that is being redrawn can land on the line that was there)
  const menu = async (i, act) => { await lines.nth(i).click(); await guest.click(`#revlay [data-rv=${act}]`); await guest.waitForTimeout(400); };
  await lines.nth(1).click(); await guest.locator('#revlay .rvvers button[aria-checked=false]').first().click();
  await menu(0, 'words'); await guest.fill('#revlay .rvpop textarea', 'Led the dose-counter rebuild on a 400,000-unit-a-year inhaler: nine parts down to five, two weeks off the tooling schedule.'); await guest.click('#revlay [data-rv=save-words]');
  await menu(3, 'up'); await menu(2, 'up');      // the fourth line goes second
  await menu(3, 'remove');      // and the third line goes
  await menu(0, 'comment'); await guest.fill('#revlay .rvpop textarea', 'Lead with the numbers'); await guest.click('#revlay [data-rv=save-comment]');
  const guestCards = () => guest.evaluate(() => [...document.querySelectorAll('#revlay .rvkind')].map(e => e.textContent).sort().join(','));
  const kindsWanted = 'LINE REMOVED,MOVED,NEW WORDS,VERSION';
  if (!(await until(guest, `[...document.querySelectorAll('#revlay .rvkind')].length === 4`, 5000))) fail.push(`the suggester's cards: ${await guestCards()}`);
  if (!(await until(host, `document.querySelector('.sgpill')?.textContent.includes('4')`, 8000))) fail.push(`the host's count says "${await host.locator('.sgpill').textContent().catch(() => 'nothing')}"`);
  await host.click('.sgpill');
  await host.waitForSelector('[data-mode=suggestions] .sgcard');
  const hostKinds = await host.evaluate(() => [...document.querySelectorAll('[data-mode=suggestions] .rvkind')].map(e => e.textContent.replace(/ .*$/, '').toUpperCase()).sort().join(','));
  if (!hostKinds.startsWith('LINE,MOVED,NEW,VERSION')) fail.push(`the host's cards: ${hostKinds} (want ${kindsWanted})`);
  // a card by its kind's label, exactly (hasText would also find "Moved" in "Line removed")
  const card = kind => host.locator('[data-mode=suggestions] .sgcard').filter({ has: host.locator('.rvkind', { hasText: new RegExp(`^${kind}`) }) });
  const wordsCard = card('New words');
  await until(host, `[...document.querySelectorAll('[data-mode=suggestions] .sgcard blockquote')].some(b => b.textContent === 'Lead with the numbers')`, 5000);
  const wc = await wordsCard.evaluate(el => ({ ins: [...el.querySelectorAll('ins')].map(x => x.textContent.trim()).join(' '), del: [...el.querySelectorAll('del')].map(x => x.textContent.trim()).join(' '), note: el.querySelector('blockquote')?.textContent }));
  if (!/rebuild/.test(wc.ins) || !/redesign/.test(wc.del) || wc.note !== 'Lead with the numbers') fail.push(`the new-words card: ${JSON.stringify(wc)}`);
  const dots = await host.locator('#suglay .sgdot').count();
  if (dots < 3) fail.push(`the host's page marks ${dots} line(s) with a suggestion waiting`);
  if (!(await until(v1.p, replayed(`document.querySelectorAll('#suglay .sgdot').length >= 3`), 5000))) fail.push('the viewer does not see the host\'s marks');
  // a card under the pointer plays the change on a copy, with its picture, and leaving it puts the page back
  const curNow = () => host.evaluate(() => JSON.stringify([window.__wb.store.state.cur, window.__wb.store.state.record.variants.length]));
  const frameState = `(() => { const d = document.querySelector('iframe.sheet-frame').contentDocument; return { prev: d.documentElement.classList.contains('rb-previewing'), pic: d.getElementById('rb-picture')?.children.length ?? 0 }; })()`;
  const was = await curNow();
  await wordsCard.locator('.rvkind').hover();
  if (!(await until(host, `${frameState}.prev && ${frameState}.pic > 0`, 5000))) fail.push(`hovering a card: ${JSON.stringify(await host.evaluate(frameState))}`);
  if (await curNow() !== was) fail.push('hovering a card changed the host\'s resume');
  await host.mouse.move(5, 5);
  if (!(await until(host, `!${frameState}.prev && ${frameState}.pic === 0`, 5000))) fail.push(`leaving a card: ${JSON.stringify(await host.evaluate(frameState))}`);
  // the same under reduced motion: the picture at once, nothing played
  await host.emulateMedia({ reducedMotion: 'reduce' });
  const played = await host.evaluate(() => window.__wb.motion?.stats?.played ?? 0);
  const moved = card('Moved');
  if (!(await moved.count())) fail.push(`no Moved card on the host: ${await host.evaluate(() => [...document.querySelectorAll('[data-mode=suggestions] .rvkind')].map(e => e.textContent).join(' | ')) }, view ${await host.evaluate(() => window.__wb.ui.view)}`);
  else await moved.locator('.rvkind').hover({ timeout: 4000 }).catch(async e => fail.push(`hovering the Moved card: ${e.message.split('\n').slice(0, 6).join(' / ')} :: ${await host.evaluate(() => JSON.stringify({ mode: document.getElementById('body')?.dataset.mode, view: window.__wb.ui.view, cards: [...document.querySelectorAll('.sgcard .rvkind')].map(e => e.textContent), body: document.getElementById('body')?.textContent.slice(0, 120) }))}`));
  if (!(await until(host, `${frameState}.pic > 0`, 5000))) fail.push('under reduced motion a card shows no picture');
  if ((await host.evaluate(() => window.__wb.motion?.stats?.played ?? 0)) !== played) fail.push('under reduced motion a card still played motion');
  await host.mouse.move(5, 5); await host.emulateMedia({ reducedMotion: 'no-preference' });
  await until(host, `!${frameState}.prev`, 3000);
  // Accept: one undo step, a version with a source; the suggester's card goes
  await wordsCard.locator('[data-act=sg-accept]').click();
  if (!(await until(host, `window.__wb.store.state.record.variants.some(v => /rebuild/.test(v.text) && v.source === 'Suggested by Ann in a live review, ' + new Date().toISOString().slice(0, 10))`, 5000))) fail.push('Accept did not add the new words as a version with a source');
  if (!(await until(guest, `![...document.querySelectorAll('#revlay .rvkind')].some(e => e.textContent === 'New words')`, 6000))) fail.push(`after Accept the suggester still has: ${await guestCards()}`);
  const accepted = await curNow();
  await host.evaluate(() => window.__wb.store.undo());
  if (await curNow() === accepted || !(await host.evaluate(() => !window.__wb.store.state.record.variants.some(v => /rebuild/.test(v.text))))) fail.push('one undo did not take the accepted change back');
  await host.evaluate(() => window.__wb.store.redo());
  // Reject: the suggester's line comes back
  await card('Line removed').locator('[data-act=sg-reject]').click();
  if (!(await until(guest, `![...document.querySelectorAll('#revlay .rvkind')].some(e => e.textContent === 'Line removed')`, 6000))) fail.push(`after Reject the suggester still has: ${await guestCards()}`);
  // a message the host must not take: another resume, a made-up version
  const before2 = await host.evaluate(async () => (await import('/src/ui/live.js')).pending().reduce((n, p) => n + p.changes.length, 0));
  await guest.evaluate(async () => {
    const { post } = await import('/src/ui/live.js'), { linesOf } = await import('/src/model/suggest.js'), st = window.__wb.store.state;
    const L = linesOf(st.record, st.cur), job = Object.keys(L.jobs)[0];
    await post({ type: 'suggest', resumeId: 'not-shared.json', lines: L, comments: [] });
    await post({ type: 'suggest', resumeId: st.cur.id, lines: { ...L, jobs: { ...L.jobs, [job]: L.jobs[job].map((l, i) => (i ? l : { fact: l.fact, vid: 'made-up-version' })) } }, comments: [] });
  });
  await host.waitForTimeout(600);
  const after2 = await host.evaluate(async () => (await import('/src/ui/live.js')).pending().flatMap(p => p.changes).filter(c => c.vid === 'made-up-version' || c.kind === 'off').length);
  if (after2) fail.push('the host took a made-up version, or brought a turned-down change back');
  if (before2 < 1) fail.push('no suggestion left to compare after Accept and Reject');

  // the viewer: nothing kept, nothing that was not for it
  const v = await v1.p.evaluate(async () => {
    const { view } = await import('/src/ui/live-view.js');
    return { hash: location.hash, href: location.href, secure: isSecureContext, others: view.others, local: localStorage.length, session: sessionStorage.length,
      idb: (await indexedDB.databases?.() ?? []).length, cookies: document.cookie, state: document.getElementById('state').textContent };
  });
  if (!v.href.includes(token)) fail.push('the viewer\'s address lost its token, so a reload could not join again');
  if (v.others.includes('snapshot')) fail.push('the viewer got the state snapshot sent to the read-only app');
  if (v.local || v.session || v.idb || v.cookies) fail.push(`the viewer stored something: localStorage ${v.local}, sessionStorage ${v.session}, IndexedDB ${v.idb}, cookies "${v.cookies}"`);
  if (v.state !== 'Following the host') fail.push(`the viewer says "${v.state}"`);

  // following: the host moves, the viewer's replay shows the same controls pressed
  const follows = async (p, label) => {
    const want = await host.evaluate(SIG);
    const ok = await until(p, `${replayed(SIG)} === ${JSON.stringify(want)}`, 5000);
    if (!ok) fail.push(`the viewer did not follow the host to ${label}: host "${want}", viewer "${await p.evaluate(replayed(SIG))}"`);
  };
  await host.evaluate(() => window.__wb.setView('resumes'));
  await follows(v1.p, 'the resumes');
  await host.evaluate(() => window.__wb.setView(null));
  await until(host, sheet);
  await follows(v1.p, 'the editor');

  // a reload joins again (the link keeps its token), and so does a stream the network dropped
  await v1.p.reload();
  if (!(await until(v1.p, replayed(sheet)))) fail.push('the viewer did not join again after a reload');
  const before = await v1.p.evaluate(async () => (await import('/src/ui/live-view.js')).view.batches);
  drop();
  if (!(await until(v1.p, `(async () => (await import('/src/ui/live-view.js')).view.batches > ${before})() && ${replayed(sheet)}`)))
    fail.push('the viewer did not come back after its stream was dropped');
  // the suggester comes back too, as a new guest, and the host has their suggestions under their name again
  const ann = `(async () => (await import('/src/ui/live.js')).pending().some(p => p.name === 'Ann' && p.changes.length))()`;
  if (!(await until(host, ann, 12_000))) fail.push(`after a dropped stream the host has: ${await host.evaluate(async () => JSON.stringify((await import('/src/ui/live.js')).pending().map(p => [p.id, p.name, p.changes.length])))}`);

  // a second viewer: both show the host's screen
  const v2 = await viewer();
  if (!v2.shown) fail.push('a second viewer does not show the host\'s resume');
  if (!(await until(v1.p, replayed(sheet), 5000))) fail.push('the first viewer lost the replay when the second joined');
  await follows(v2.p, 'the editor (second viewer)');
  for (const x of [v1, v2]) if (x.p.errors.length) fail.push('viewer page errors:\n    ' + x.p.errors.join('\n    '));

  // a viewer's key can't post, nor a made-up one; a viewer's token can't open the app's stream
  const sse = async q => { const ac = new AbortController(), r = await fetch(`http://127.0.0.1:${port}/live/events?${q}`, { signal: ac.signal });
    if (r.status !== 200) return { status: r.status };
    const rd = r.body.getReader(); let text = '';
    while (!/\n\n/.test(text)){ const { value, done } = await rd.read(); if (done) break; text += Buffer.from(value).toString(); }
    ac.abort(); return { status: 200, guest: JSON.parse(/event: guest\ndata: (.*)\n/.exec(text)[1]) }; };
  const asViewer = await sse(`t=${token}&as=view`);
  const postAs = key => fetch(`http://127.0.0.1:${port}/live/post`, { method: 'POST', headers: { 'x-live-guest': key }, body: '{"type":"hello","name":"Mallory"}' }).then(r => r.status);
  if (asViewer.status !== 200 || await postAs(`${asViewer.guest.id}.${asViewer.guest.key}`) !== 403) fail.push('a viewer\'s key could post');
  if (await postAs('1.' + '0'.repeat(32)) !== 403 || await postAs('') !== 403) fail.push('a made-up guest key could post');
  if ((await sse(`t=${token}&as=app`)).status !== 403) fail.push('a viewer\'s token opened the app\'s stream');

  // the pipe says whether a link holds; after New links the old ones are refused, so the viewers end and clear the screen
  const check = t => fetch(`http://127.0.0.1:${port}/live/check?t=${t}`).then(r => r.status);
  if (await check(token) !== 204 || await check(suggestToken) !== 204 || await check('0'.repeat(32)) !== 403) fail.push(`live/check: ${await check(token)} for the token, ${await check('0'.repeat(32))} for another`);
  await host.evaluate(() => window.__wb.setView('live'));
  await host.click('[data-act=live-new]');
  await until(host, `document.querySelector('[data-live-link=view]')?.value.includes('#join=') && !document.querySelector('[data-live-link=view]').value.includes(${JSON.stringify(token)})`);
  if (await check(token) !== 403) fail.push('the old viewer link still holds after New links');
  const newToken = new URL(await host.inputValue('[data-live-link=view]')).hash.slice(6);
  for (const x of [v1, v2]){
    const ended = await until(x.p, `document.getElementById('state').textContent === 'The session has ended.' && !document.querySelector('#stage iframe')`);
    if (!ended) fail.push(`a viewer whose link no longer holds says "${await x.p.evaluate(() => document.getElementById('state').textContent)}"`);
  }
  if (!(await until(guest, `!!document.querySelector('main.revend') && !document.getElementById('pages')`, 15_000))) fail.push('a suggester whose link no longer holds still shows the resume');

  // when the last viewer leaves, the host stops recording
  await v1.p.context().close(); await v2.p.context().close();
  await host.waitForTimeout(600);
  sends = 0;
  await host.evaluate(() => window.__wb.setView('resumes'));
  await host.waitForTimeout(800);
  if (sends) fail.push(`the host still streams with no viewer in (${sends} batches)`);
  if (hostErrors.length) fail.push('host page errors:\n    ' + hostErrors.join('\n    '));

  // End: the panel goes back to Start, and the links are refused
  await host.evaluate(() => window.__wb.setView('live'));
  await host.click('[data-act=live-stop]');
  await host.waitForSelector('[data-act=live-start]');
  if (await check(newToken) !== 403) fail.push('a link still holds after End');
  const badView = await fetch(`http://127.0.0.1:${port}/live/events?t=${'0'.repeat(32)}&as=view`);
  if (badView.status !== 403) fail.push(`a viewer with a wrong token got ${badView.status}`);
  const funnel = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'tailscale-funnel-request': '?1' } });
  if (funnel.status !== 403) fail.push(`a Funnel request got ${funnel.status}`);
} finally {
  await browser.close();
  server.close();
}
if (fail.length){ console.log('live-check: FAIL\n  ' + fail.join('\n  ')); process.exit(1); }
console.log('live-check: ok');
process.exit(0);
