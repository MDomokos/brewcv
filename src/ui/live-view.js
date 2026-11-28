// The live review's viewer (view.html#join=<token>): it replays the host's window, streamed as rrweb batches over the pipe (src/ui/live.js
// records them). It keeps everything in memory and runs none of the app. While the host is away it clears the screen and keeps trying,
// so a viewer comes back by itself (a tab the browser put to sleep, a host that restarted its network); only a link the pipe refuses
// (the app started again, a new session) ends it.
// shortcut: its few words are English only; they join the catalogues with Start a live review.

import { Replayer, EventType } from '../../vendor/rrweb/rrweb.js';

const CLEAR_AFTER = 30_000;      // this long without the host, and its screen is cleared
const RETRY = 5000;
// The token stays in the address, so a reload, or a tab the browser unloaded while it slept, joins again; it is dead once the session ends.
// Kept in the browser's storage instead it would outlive the tab.
const token = /^#join=([0-9a-f]{32})$/.exec(location.hash)?.[1] ?? null;      // as live.js joinToken; this page loads none of the app
const stateEl = document.getElementById('state'), stage = document.getElementById('stage');
const say = s => { stateEl.textContent = s; };
export const view = { rep: null, size: null, batches: 0, others: [], ended: false };      // read by the check (others: the types of the messages that were not rrweb's)
let es = null, lost = null, retry = null;

// the host's whole window, scaled to fit this one
function fit(){
  const { rep, size } = view;
  if (!rep || !size) return;
  const s = Math.min(stage.clientWidth / size.width, stage.clientHeight / size.height);
  Object.assign(rep.wrapper.style, { transform: `scale(${s})`, left: `${Math.max(0, (stage.clientWidth - size.width * s) / 2)}px` });
}
addEventListener('resize', fit);

// the replay goes; whatever the host sends next starts a new one from its full snapshot
function clear(){
  view.rep?.destroy();
  view.rep = view.size = null;
  stage.replaceChildren();
}

function end(){
  if (view.ended) return;
  view.ended = true;
  es?.close();
  clearTimeout(lost); clearTimeout(retry);
  clear();
  say(view.batches ? 'The session has ended.' : 'This session is not running.');
}

const away = () => {
  say(view.rep ? 'Reconnecting…' : 'Waiting for the host…');
  lost ??= setTimeout(() => { clear(); say('Waiting for the host…'); }, CLEAR_AFTER);
};

// The browser gave up on the stream (a refused token, or, in some browsers, a host it could not reach): ask the pipe which.
async function check(){
  const r = await fetch(`live/check?t=${token}`, { cache: 'no-store' }).catch(() => null);
  if (view.ended) return;
  if (r?.status === 403) return end();
  clearTimeout(retry);
  retry = setTimeout(connect, r?.ok ? 500 : RETRY);
}

function connect(){
  if (view.ended) return;
  clearTimeout(retry); retry = null;
  es?.close();
  es = new EventSource(`live/events?t=${token}&as=view`);
  // the host sends each viewer who joins a full snapshot, so this also redraws a screen that was cleared
  es.onopen = () => { clearTimeout(lost); lost = null; say(view.rep ? 'Following the host' : 'Connecting…'); };
  es.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.type !== 'rr') return void view.others.push(m.type);
    view.batches++;
    // the recording names files by the host window's address (tauri://localhost in the app); here they come from the pipe
    const from = JSON.stringify(m.origin ?? '').slice(1, -1);
    play(from && from !== location.origin ? JSON.parse(e.data.split(from).join(location.origin)).events : m.events);
  };
  es.onerror = () => {
    away();
    if (es.readyState === EventSource.CLOSED) check();      // otherwise the browser is already trying again
  };
}

function play(events){
  for (const ev of events){
    if (!view.rep){
      if (ev.type !== EventType.Meta) continue;      // nothing can be drawn before the first full snapshot
      view.rep = new Replayer([], {
        root: stage, liveMode: true, mouseTail: false, showWarning: false,
        // the replay starts each animation at its first frame and would leave it there (a panel at opacity 0)
        insertStyleRules: ['*, *::before, *::after { animation: none !important; transition: none !important; }'],
      });
      view.rep.on('resize', d => { view.size = d; fit(); });
      view.rep.startLive(ev.timestamp - 500);      // the host's clock, not this device's
      say('Following the host');
    }
    view.rep.addEvent(ev);
  }
}

if (!token) say('This link has no session in it.');
else {
  connect();
  // a phone or tablet that slept may have dropped the stream without telling the page: try at once when it is looked at again
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && es?.readyState !== EventSource.OPEN) connect(); });
}
