// The Node twin of the live review pipe (src-tauri/src/live.rs), for checks. Same guard, same guest channels and roles, the same
// files as the desktop bundle (scripts/desktop-stage.mjs). Where the app talks to its window through Tauri, the twin gives the host
// page these, loopback only: GET /live/host (SSE, guest events), POST /live/send (one message to every guest, or ?to=<id> to that
// one), POST /live/start {view, suggest} and POST /live/stop (live_start and live_stop). Unlike the app, the twin serves its files
// with no session too: the host page itself comes from it.

import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, listFiles } from '../../scripts/desktop-stage.mjs';

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml',
  png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', webmanifest: 'application/manifest+json', ico: 'image/x-icon', pdf: 'application/pdf' };

const v4 = (a, base, bits) => (net.isIPv4(a) && ((a.split('.').reduce((n, o) => n * 256 + +o, 0) ^ base) >>> (32 - bits)) === 0);
const ip4 = s => s.split('.').reduce((n, o) => n * 256 + +o, 0);
export function isPrivate(addr){
  const a = addr.replace(/^::ffff:(?=\d+\.)/i, '');
  if (net.isIPv4(a)) return [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]].some(([b, n]) => v4(a, ip4(b), n));
  const first = parseInt(a.split(':')[0] || '0', 16);
  return a === '::1' || (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

const isToken = t => typeof t === 'string' && /^[0-9a-f]{32}$/.test(t);
// the query a guest joins with: "t=<token>" and, optionally, "&as=<kind>" (a-z): { suggester, kind }, or null (as join_of in live.rs)
export function joinOf(query, session){
  const m = /^t=([^&]*)(?:&as=([a-z]{1,12}))?$/.exec(query);
  if (!m || !session) return null;
  const suggester = m[1] === session.suggest ? true : m[1] === session.view ? false : null;
  if (suggester === null) return null;
  const kind = m[2] ?? '';
  return suggester || kind === 'view' ? { suggester, kind } : null;      // a viewer's token is for the replay page only
}

export function startTwin({ port = 0, log = () => {} } = {}){
  const files = new Set(listFiles()), guests = new Map(), hosts = new Set();
  let next = 1, session = null;
  const toHost = m => { for (const h of hosts) h.write(`data: ${JSON.stringify(m)}\n\n`); };
  const sse = res => res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const readBody = (req, max, done) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > max) req.destroy(); });
    req.on('end', () => done(body));
  };
  const stop = () => { session = null; for (const g of guests.values()) g.res.destroy(); guests.clear(); };
  const server = http.createServer((req, res) => {
    const peer = req.socket.remoteAddress, url = new URL(req.url, 'http://x'), loop = /^(::ffff:)?127\.|^::1$/.test(peer);
    log(`${req.method} ${url.pathname} from ${peer}`);
    const no = (code, text) => { res.writeHead(code, { 'cache-control': 'no-store' }); res.end(text); };
    if (!isPrivate(peer) || req.headers['tailscale-funnel-request']) return no(403, 'private networks only');
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /live/events'){
      const j = joinOf(url.search.slice(1), session);
      if (!j) return no(403, 'no session');
      const id = next++, key = crypto.randomBytes(16).toString('hex'), posts = j.suggester && j.kind === 'app';
      sse(res);
      res.write(`event: guest\ndata: ${JSON.stringify({ id, key })}\n\n`);
      guests.set(id, { res, key, posts });
      toHost(['join', id, peer, posts ? 'suggest' : 'view']);
      return req.on('close', () => { if (guests.get(id)?.res === res){ guests.delete(id); toHost(['leave', id, peer, '']); } });
    }
    if (route === 'GET /live/check'){
      const t = url.searchParams.get('t');
      return no(session && (t === session.view || t === session.suggest) ? 204 : 403, '');
    }
    if (route === 'POST /live/post'){
      const [id, key] = String(req.headers['x-live-guest'] ?? '').split('.'), g = guests.get(+id);
      if (!session || !g || !g.posts || g.key !== key) return no(403, 'not a suggester');
      return readBody(req, 256 * 1024, body => { toHost(['post', +id, peer, body]); no(204, ''); });
    }
    if (loop && route === 'GET /live/host'){ sse(res); hosts.add(res); return req.on('close', () => hosts.delete(res)); }
    if (loop && route === 'POST /live/send'){
      const to = url.searchParams.get('to');
      return readBody(req, Infinity, body => {
        for (const [id, g] of guests) if (!to || +to === id) g.res.write(`data: ${body.replace(/\n/g, '\ndata: ')}\n\n`);
        no(204, '');
      });
    }
    if (loop && route === 'POST /live/start') return readBody(req, 4096, body => {
      const { view, suggest } = JSON.parse(body || '{}');
      if (!isToken(view) || !isToken(suggest) || view === suggest) return no(400, 'two different tokens');
      stop(); session = { view, suggest };
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify([]));      // no addresses: the page uses its own
    });
    if (loop && route === 'POST /live/stop'){ stop(); return no(204, ''); }
    const rel = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
    if (req.method !== 'GET') return no(405, 'method not allowed');
    if (!files.has(rel)) return no(404, 'not found');
    res.writeHead(200, { 'content-type': TYPES[rel.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(path.join(ROOT, rel)));
  });
  // checks: drop every guest's stream, as a network that went away does (the session stays)
  const drop = () => { for (const g of guests.values()) g.res.destroy(); };
  return new Promise(resolve => server.listen(port, '::', 511, () => resolve({ server, port: server.address().port, guests, drop, session: () => session })));
}
