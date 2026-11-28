// Live review sessions. The pipe (src-tauri/src/live.rs, or its twin checks/lib/live-twin.mjs) only carries messages; what they mean is
// decided here. The host starts a session from its window (src/ui/livehost.js) with two tokens, one per link:
// - a viewer (view.html#join=<viewer token>, src/ui/live-view.js) replays the host's window: while one is in, the host records itself
//   with rrweb (vendor/rrweb/) and streams the batches; each viewer who joins gets a full snapshot.
// - a suggester (#join=<suggester token>) runs the app, memory only, on the shared resumes alone (scoped, src/model/suggest.js).
// Messages from the pipe to the host are [kind, guest id, address, text]: "join" (text: "view" or "suggest"), "leave", "post" (from a
// suggester, whose id the pipe vouches for).

import { scoped, readSuggestion, changesOf, markSince, linesOf, applyChange } from '../model/suggest.js';

export const joinToken = (hash = location.hash) => /^#join=([0-9a-f]{32})$/.exec(hash)?.[1] ?? null;

// ---- the suggester's side ----

// onMessage: the reviewer's screen (src/ui/reviewer.js) hears every message after the first snapshot
export const live = { token: null, id: null, key: null, acks: [], snapshots: 0, onMessage: null };      // read by the check

export function joinAsGuest(token, backend){
  live.token = token;
  return new Promise((resolve, reject) => {
    const connect = () => {
      const es = new EventSource(`live/events?t=${token}&as=app`);
      es.addEventListener('guest', e => { const g = JSON.parse(e.data); live.id = g.id; live.key = g.key; });      // a new one on every connection
      es.onmessage = async e => {
        const m = JSON.parse(e.data);
        if (m.type === 'ack') return void live.acks.push(m);
        if (live.snapshots){ live.snapshots += m.type === 'snapshot'; return void live.onMessage?.(m); }
        if (m.type !== 'snapshot') return;
        live.snapshots++;
        await backend.put('state/current', { savedAt: m.at, state: m.state });
        resolve();
      };
      es.onerror = async () => {
        if (!live.snapshots){ es.close(); return reject(new Error('The live session could not be reached')); }
        if (es.readyState !== EventSource.CLOSED) return;      // the browser tries again by itself
        // given up on: a link the pipe refuses is the end of the session; a host that is away is tried again
        const r = await fetch(`live/check?t=${token}`, { cache: 'no-store' }).catch(() => null);
        if (r?.status === 403) live.onMessage?.({ type: 'ended' }); else setTimeout(connect, r?.ok ? 500 : 5000);
      };
    };
    connect();
  });
}

export const post = m => fetch('live/post', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-live-guest': `${live.id}.${live.key}` }, body: JSON.stringify(m) });

// ---- the host's side ----

// The host's channel: Tauri's events and commands in the app; in a browser on loopback, ?live-host, the twin's /live/* routes.
function hostChannel(){
  const T = globalThis.__TAURI__;
  if (T?.event) return {
    on: fn => T.event.listen('live', e => fn(e.payload)),
    send: (data, to) => T.core.invoke('live_send', { data, to }),
    start: (port, view, suggest) => T.core.invoke('live_start', { port, view, suggest }),
    stop: () => T.core.invoke('live_stop'),
    status: () => T.core.invoke('live_status'),
  };
  if (!new URLSearchParams(location.search).has('live-host')) return null;
  const es = new EventSource('live/host');
  const json = r => { if (!r.ok) throw new Error(`live: ${r.status}`); return r.status === 204 ? null : r.json(); };
  return {
    port: +location.port,      // the twin's own: the page came from it
    on: fn => { es.onmessage = e => fn(JSON.parse(e.data)); },
    send: (data, to) => fetch(`live/send${to ? `?to=${to}` : ''}`, { method: 'POST', body: data }),
    start: async (port, view, suggest) => { await fetch('live/start', { method: 'POST', body: JSON.stringify({ view, suggest }) }).then(json); return [location.hostname]; },
    stop: () => fetch('live/stop', { method: 'POST' }).then(json),
    status: async () => null,
  };
}

// The host's window as rrweb events, in batches of 100 ms. The viewer swaps `origin` for the pipe's address, so the fonts and icons the
// recording names by this window's address (tauri://localhost in the app) load from the pipe.
// shortcut: everything on the host's screen is streamed, the Library included; a viewer of the shared resumes only needs the
// own-layout viewer (vault: Live Review Own-Layout Viewer)
async function recorder(send){
  const { record } = await import('../../vendor/rrweb/rrweb.js');
  const origin = `${location.protocol}//${location.host}`;      // not location.origin: "null" for a custom scheme
  let buf = [], timer = null;
  const flush = () => { timer = null; const events = buf; buf = []; send({ type: 'rr', origin, events }); };
  const stop = record({
    emit: e => { buf.push(e); timer ??= setTimeout(flush, 100); },
    recordCanvas: false, collectFonts: true,
    sampling: { mousemove: false, mouseInteraction: false, scroll: 150, input: 'last' },      // no pointer (decision d)
  });
  return { snapshot: () => record.takeFullSnapshot(true), stop: () => { stop?.(); clearTimeout(timer); } };
}

export const PORTS = [8790, 8791, 8792, 8793, 8794];
export const IDLE_WARN = 25 * 60_000, IDLE_END = 30 * 60_000;      // after the last guest leaves
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

// on: a session runs; shared: the resume ids suggesters get; guests: id → { kind: 'view'|'suggest', addr, name, and for a suggester base
// (resume id → the resume as last sent to them), got (resume id → their latest suggestion and the base it was made against),
// rejected (resume id → the ids turned down since) }.
export const session = { can: false, on: false, port: 0, view: '', suggest: '', addrs: [], shared: [], guests: new Map() };
export const linkOf = (addr, kind) => `http://${addr.includes(':') ? `[${addr}]` : addr}:${session.port}/${kind === 'view' ? `view.html#join=${session.view}` : `#join=${session.suggest}`}`;

let ch = null, host = null, rec = null, idle = [], resend = null;
const send = (m, to) => ch.send(JSON.stringify(m), to);
const changed = () => host?.changed?.();
const clearIdle = () => { idle.forEach(clearTimeout); idle = []; };
function stopRecording(){ const r = rec; rec = null; r?.then(x => x.stop()); }

// The shared state as it is now, to one suggester: their new base.
function snapshotFor(id){
  const state = scoped(host.store.materialize(), session.shared), g = session.guests.get(id);
  if (g) g.base = new Map(state.resumes.map(r => [r.id, r]));
  send({ type: 'snapshot', at: new Date().toISOString(), state }, id);
}

// ---- suggestions ----
const lineIn = (L, fact) => (L.summary?.fact === fact ? L.summary : Object.values(L.jobs).flat().find(l => l.fact === fact) ?? null);
// the host's resume already has it: taken, or made by the host too
function taken(record, L, c){
  const text = l => (l ? l.text ?? record.variants.find(v => v.id === l.vid)?.text ?? '' : null);
  if (c.kind === 'swap' || c.kind === 'wording') return text(lineIn(L, c.fact)) === c.after;
  if (c.kind === 'on') return !!lineIn(L, c.fact);
  if (c.kind === 'off') return !lineIn(L, c.fact);
  if (c.kind === 'order'){ const here = (L.jobs[c.job] ?? []).map(l => l.fact), o = c.order.filter(f => here.includes(f)); return here.filter(f => o.includes(f)).join('\n') === o.join('\n'); }
  return false;      // a comment stays until it is dismissed or its suggester takes it back
}

// What each suggester proposes now: [{ id (the guest), name, resumeId, changes }]. Their changes against the base they worked from,
// less what the host's resume already has and what was turned down; `since` where the host changed that line after their base.
export function pending(){
  const st = host?.store.state, out = [];
  if (!st || !session.on) return out;
  for (const [id, g] of session.guests) for (const [rid, got] of g.got ?? []){
    const now = st.resumes.find(r => r.id === rid);
    if (!now) continue;
    const L = linesOf(st.record, now), no = g.rejected?.get(rid) ?? new Set();
    const changes = markSince(st.record, got.base, now, changesOf(st.record, got.base, got.theirs, got.comments)).filter(c => !no.has(c.id) && !taken(st.record, L, c));
    if (changes.length) out.push({ id, name: g.name, resumeId: rid, changes });
  }
  return out;
}

function onSuggest(g, m){
  if (typeof m.resumeId !== 'string' || !session.shared.includes(m.resumeId)) return;
  const base = g.base?.get(m.resumeId);
  if (!base) return;
  const { theirs, comments } = readSuggestion(host.store.state.record, base, m);
  (g.got ??= new Map()).set(m.resumeId, { base, theirs, comments });
  g.rejected?.delete(m.resumeId);      // what they send now already leaves out what was turned down
}

// Takes these changes of one suggester into the host's resume, in one commit (one undo step). label: the undo step's name.
export function accept(gid, rid, ids, label){
  const g = session.guests.get(gid), item = pending().find(p => p.id === gid && p.resumeId === rid);
  const cs = item ? item.changes.filter(c => ids.includes(c.id) && c.kind !== 'note') : [];
  if (!g || !cs.length) return 0;
  const date = new Date().toISOString().slice(0, 10);
  host.store.commit(d => { for (const c of cs) applyChange(d, c, { resumeId: rid, by: g.name || 'a guest', date }); }, label);
  changed();
  return cs.length;
}

// Turns these down: they leave the list, and the suggester's copy puts the lines back as shared.
export function reject(gid, rid, ids){ dismiss(gid, rid, ids, true); changed(); }
function dismiss(gid, rid, ids, tell){
  const g = session.guests.get(gid);
  if (!g || !ids.length) return;
  const no = (g.rejected ??= new Map()).get(rid) ?? new Set();
  for (const i of ids) no.add(i);
  g.rejected.set(rid, no);
  if (tell) send({ type: 'rejected', resumeId: rid, ids }, gid);
}

export async function startSession(shared, { port = session.port } = {}){
  if (!shared.length) throw new Error('nothing shared');
  const view = hex(16), suggest = hex(16);
  let last = null;
  for (const p of ch.port ? [ch.port] : port ? [port] : PORTS){
    try { session.addrs = await ch.start(p, view, suggest); session.port = p; last = null; break; } catch (e) { last = e; }
  }
  if (last) throw last;
  stopRecording();      // New links: the old session's viewers are out
  Object.assign(session, { on: true, view, suggest, shared: [...shared], guests: new Map() });
  idleFrom();
  changed();
}

export async function stopSession(){
  clearIdle(); stopRecording();
  await ch.stop();
  Object.assign(session, { on: false, view: '', suggest: '', addrs: [], guests: new Map() });
  changed();
}

// New links: the same port and resumes with new tokens; everyone on the old links is out
export const newLinks = () => startSession(session.shared, { port: session.port });

// No one in: a warning, then the end
function idleFrom(){
  clearIdle();
  if (session.guests.size) return;
  idle = [setTimeout(() => host.say('warn'), IDLE_WARN), setTimeout(() => { stopSession(); host.say('ended'); }, IDLE_END)];
}

// ctx: { store, changed() (the panel redraws), say(what, guest) ('join' | 'leave' | 'warn' | 'ended': a toast) }
export async function hostLive(ctx){
  ch = hostChannel();
  if (!ch) return;
  host = ctx; session.can = true;
  ch.on(async ([kind, id, addr, text]) => {
    if (!session.on) return;
    if (kind === 'join'){
      session.guests.set(id, { kind: text, addr, name: '' });
      clearIdle();
      if (text === 'view'){
        // the first viewer starts the recording, whose first events are a full snapshot; a later one asks for another
        // shortcut: the batches and each new snapshot go to every guest, so the viewers already in redraw once
        if (rec) (await rec).snapshot(); else rec = recorder(send);
      } else snapshotFor(id);
      host.say('join', session.guests.get(id));
    }
    if (kind === 'leave'){
      const g = session.guests.get(id);
      session.guests.delete(id);
      if (![...session.guests.values()].some(x => x.kind === 'view')) stopRecording();
      idleFrom();
      if (g) host.say('leave', g);
    }
    if (kind === 'post'){
      let m = null;
      try { m = JSON.parse(text); } catch { /* not JSON: dropped */ }
      const g = session.guests.get(id);
      if (g && m?.type === 'hello' && typeof m.name === 'string') g.name = m.name.replace(/\s+/g, ' ').trim().slice(0, 60);
      if (g?.kind === 'suggest' && m?.type === 'suggest') onSuggest(g, m);
      send({ type: 'ack', bytes: text.length }, id);
    }
    changed();
  });
  // the host's changes, its own or a suggestion taken, go to the suggesters as their new base, a moment after they settle
  ctx.store.subscribe(() => {
    if (!session.on) return;
    changed();
    clearTimeout(resend);
    resend = setTimeout(() => { for (const [id, g] of session.guests) if (g.kind === 'suggest') snapshotFor(id); changed(); }, 600);
  });
  // the test build starts a session at launch (BREWCV_LIVE_PORT): take it over, sharing every resume
  const st = await ch.status().catch(() => null);
  if (st){
    const [port, view, suggest, addrs] = st;
    Object.assign(session, { on: true, port, view, suggest, addrs, shared: (ctx.store.state.resumes ?? []).map(r => r.id) });
    idleFrom();
    changed();
  }
}
