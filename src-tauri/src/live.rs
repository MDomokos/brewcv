// Live review sessions: a dumb pipe, on only while a session runs (live_start .. live_stop, from the host's window). It serves the
// app's own files from the bundle and the session's channels: GET /live/events (Server-Sent Events, host to guests), POST /live/post
// (a suggester to the host) and GET /live/check?t=<token> (204 while the token holds). What the messages mean is decided in the
// host's window (src/ui/live.js); checks/lib/live-twin.mjs is its Node twin.
// Two tokens: the viewer's and the suggester's; the token a guest joins with is its role. A guest names its kind when it joins
// (live/events?t=<token>&as=view: the replay page, view.html, the one kind a viewer's token takes; as=app: the app, for suggesters).
// Each guest gets an id and a key in its stream's first event; a suggester's POST carries them, so the host knows who sent what.

use std::{
    io::{Read, Write},
    net::{IpAddr, Shutdown, TcpListener, TcpStream, UdpSocket},
    sync::{atomic::{AtomicU64, Ordering}, Mutex, Once},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

#[derive(Clone)]
struct Session { port: u16, view: String, suggest: String }
struct Guest { id: u64, key: String, posts: bool, s: TcpStream }

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static GUESTS: Mutex<Vec<Guest>> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(1);
static GEN: AtomicU64 = AtomicU64::new(0);      // one per session: an accept loop of an ended session stops
static KEEPALIVE: Once = Once::new();
const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 256 * 1024;

// Loopback, private LAN ranges, link-local and the tailnet. Nothing else.
pub fn private(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(v) => {
            let o = v.octets();
            v.is_loopback() || v.is_private() || v.is_link_local() || (o[0] == 100 && (o[1] & 0xc0) == 64) // 100.64.0.0/10
        }
        // fc00::/7 holds the tailnet's fd7a:115c:a1e0::/48; fe80::/10 is link-local
        IpAddr::V6(v) => v.is_loopback() || (v.segments()[0] & 0xfe00) == 0xfc00 || (v.segments()[0] & 0xffc0) == 0xfe80,
    }
}

// The addresses guests can reach this machine by: the default route's, and the tailnet's (100.100.100.100 is Tailscale's resolver,
// routed through the tailnet when it is up). shortcut: while an exit node holds the default route, the LAN address is not found.
fn addresses() -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for to in ["192.0.2.1:9", "100.100.100.100:53"] {
        let Ok(a) = UdpSocket::bind("0.0.0.0:0").and_then(|u| { u.connect(to)?; u.local_addr() }) else { continue };
        let ip = a.ip().to_string();
        if private(a.ip()) && !a.ip().is_loopback() && !out.contains(&ip) { out.push(ip); }
    }
    out
}

fn is_token(t: &str) -> bool { t.len() == 32 && t.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) }

pub fn start(app: AppHandle, port: u16, view: String, suggest: String) -> Result<Vec<String>, String> {
    if !is_token(&view) || !is_token(&suggest) || view == suggest { return Err("two different tokens of 32 hex digits".into()); }
    stop();
    // "::" takes IPv4 too (mapped) on macOS and Linux; shortcut: Windows binds IPv6 only here, check there before a Windows release
    let listener = TcpListener::bind(("::", port)).map_err(|e| e.to_string())?;
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    *SESSION.lock().unwrap() = Some(Session { port, view, suggest });
    thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            if GEN.load(Ordering::SeqCst) != gen { break; }      // the session ended: the listener closes with this loop
            let app = app.clone();
            thread::spawn(move || { let _ = serve(&app, conn); });
        }
    });
    // a comment line now and then keeps proxies from closing a quiet stream, and finds guests who left
    KEEPALIVE.call_once(|| { thread::spawn(|| loop { thread::sleep(Duration::from_secs(20)); send(": keep-alive\n\n", None); }); });
    Ok(addresses())
}

pub fn stop() {
    let was = SESSION.lock().unwrap().take();
    GEN.fetch_add(1, Ordering::SeqCst);
    for g in GUESTS.lock().unwrap().drain(..) { let _ = g.s.shutdown(Shutdown::Both); }
    // wake the accept loop so it sees the session is over
    if let Some(s) = was { let _ = TcpStream::connect_timeout(&(std::net::Ipv6Addr::LOCALHOST, s.port).into(), Duration::from_secs(1)); }
}

// The test build: BREWCV_LIVE_PORT starts a session at launch with tokens of its own; the window picks it up with live_status.
pub fn start_from_env(app: AppHandle, port: u16) -> Result<(), String> {
    let (view, suggest) = (token()?, token()?);
    for at in start(app, port, view.clone(), suggest.clone())? {
        eprintln!("live: viewer    http://{at}:{port}/view.html#join={view}");
        eprintln!("live: suggester http://{at}:{port}/#join={suggest}");
    }
    Ok(())
}

#[tauri::command]
pub fn live_start(app: AppHandle, port: u16, view: String, suggest: String) -> Result<Vec<String>, String> { start(app, port, view, suggest) }

#[tauri::command]
pub fn live_stop() { stop(); }

// The running session, if any: (port, viewer token, suggester token, addresses).
#[tauri::command]
pub fn live_status() -> Option<(u16, String, String, Vec<String>)> {
    SESSION.lock().unwrap().clone().map(|s| (s.port, s.view, s.suggest, addresses()))
}

// One message from the host's window to every guest, or only to guest `to`.
#[tauri::command]
pub fn live_send(data: String, to: Option<u64>) {
    send(&format!("data: {}\n\n", data.replace('\n', "\ndata: ")), to);
}

// shortcut: writes under the lock, so one slow guest slows the rest; a queue per guest when sessions get big
fn send(frame: &str, to: Option<u64>) {
    GUESTS.lock().unwrap().retain_mut(|g| to.is_some_and(|t| t != g.id) || g.s.write_all(frame.as_bytes()).and_then(|_| g.s.flush()).is_ok());
}

// compared in constant time: tokens and keys
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |x, (p, q)| x | (p ^ q)) == 0 }

// "t=<token>" and, optionally, "&as=<kind>" (a-z): (the role, true for a suggester; the kind), or None if the query is anything else
fn join_of(query: &str, s: &Session) -> Option<(bool, String)> {
    let q = query.strip_prefix("t=")?;
    let (t, rest) = q.find('&').map_or((q, ""), |i| q.split_at(i));
    let suggester = if same(t, &s.suggest) { true } else if same(t, &s.view) { false } else { return None };
    let kind = if rest.is_empty() { String::new() } else {
        let k = rest.strip_prefix("&as=")?;
        if k.is_empty() || k.len() > 12 || !k.bytes().all(|b| b.is_ascii_lowercase()) { return None; }
        k.to_owned()
    };
    (suggester || kind == "view").then_some((suggester, kind))      // a viewer's token is for the replay page only
}

fn serve(app: &AppHandle, mut s: TcpStream) -> std::io::Result<()> {
    let peer = s.peer_addr()?.ip().to_canonical();
    if !private(peer) { return reply(&mut s, "403 Forbidden", "text/plain", b"private networks only"); }      // before a byte is read
    s.set_read_timeout(Some(Duration::from_secs(10)))?;
    let (mut buf, mut chunk) = (Vec::new(), [0u8; 4096]);
    let (method, path, heads, start) = loop {
        let n = s.read(&mut chunk)?;
        if n == 0 { return Ok(()); }
        buf.extend_from_slice(&chunk[..n]);
        let mut h = [httparse::EMPTY_HEADER; 48];
        let mut req = httparse::Request::new(&mut h);
        match req.parse(&buf) {
            Ok(httparse::Status::Complete(at)) => {
                let heads: Vec<(String, String)> = req.headers.iter().map(|h| (h.name.to_ascii_lowercase(), String::from_utf8_lossy(h.value).into_owned())).collect();
                break (req.method.unwrap_or("").to_owned(), req.path.unwrap_or("/").to_owned(), heads, at);
            }
            Ok(httparse::Status::Partial) if buf.len() < MAX_HEAD => continue,
            _ => return reply(&mut s, "400 Bad Request", "text/plain", b"bad request"),
        }
    };
    let head = |k: &str| heads.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    let (route, query) = path.split_once('?').unwrap_or((&path, ""));
    eprintln!("live: {method} {route} from {peer}");      // never the query, which holds the token
    // Tailscale Funnel's traffic arrives from loopback, so its header is what tells a public request apart
    if head("tailscale-funnel-request").is_some() { return reply(&mut s, "403 Forbidden", "text/plain", b"private networks only"); }
    let Some(sess) = SESSION.lock().unwrap().clone() else { return reply(&mut s, "403 Forbidden", "text/plain", b"no session"); };
    match (method.as_str(), route) {
        ("GET", "/live/events") => {
            let Some((suggester, kind)) = join_of(query, &sess) else { return reply(&mut s, "403 Forbidden", "text/plain", b"no session"); };
            let (id, key) = (NEXT.fetch_add(1, Ordering::Relaxed), token().map_err(std::io::Error::other)?);
            s.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nX-Accel-Buffering: no\r\n\r\n")?;
            write!(s, "event: guest\ndata: {{\"id\":{id},\"key\":\"{key}\"}}\n\n")?;
            let posts = suggester && kind == "app";
            GUESTS.lock().unwrap().push(Guest { id, key, posts, s: s.try_clone()? });
            let _ = app.emit_to("main", "live", ("join", id, peer.to_string(), if posts { "suggest" } else { "view" }));
            s.set_read_timeout(None)?;
            while matches!(s.read(&mut chunk), Ok(n) if n > 0) {}
            GUESTS.lock().unwrap().retain(|g| g.id != id);
            let _ = app.emit_to("main", "live", ("leave", id, peer.to_string(), String::new()));
            Ok(())
        }
        // whether a link still holds: a guest that lost the stream asks, to tell a dead link (403) from a host that is away (no answer)
        ("GET", "/live/check") => {
            let t = query.strip_prefix("t=").unwrap_or("");
            if same(t, &sess.view) || same(t, &sess.suggest) { reply(&mut s, "204 No Content", "text/plain", b"") } else { reply(&mut s, "403 Forbidden", "text/plain", b"no session") }
        }
        ("POST", "/live/post") => {
            // "<id>.<key>" of a suggester who is in
            let who = head("x-live-guest").and_then(|v| v.split_once('.')).and_then(|(i, k)| Some((i.parse::<u64>().ok()?, k.to_owned())));
            let ok = who.as_ref().is_some_and(|(i, k)| GUESTS.lock().unwrap().iter().any(|g| g.id == *i && g.posts && same(&g.key, k)));
            let Some((id, _)) = who.filter(|_| ok) else { return reply(&mut s, "403 Forbidden", "text/plain", b"not a suggester"); };
            let len: usize = head("content-length").and_then(|v| v.trim().parse().ok()).unwrap_or(0);
            if len > MAX_BODY { return reply(&mut s, "413 Payload Too Large", "text/plain", b"too large"); }
            let mut body = buf[start..].to_vec();
            while body.len() < len {
                let n = s.read(&mut chunk)?;
                if n == 0 { break; }
                body.extend_from_slice(&chunk[..n]);
            }
            body.truncate(len);
            let _ = app.emit_to("main", "live", ("post", id, peer.to_string(), String::from_utf8_lossy(&body).into_owned()));
            reply(&mut s, "204 No Content", "text/plain", b"")
        }
        // the bundle's own files: a lookup in the embedded assets, never the disk, so ".." finds nothing
        ("GET", _) => {
            let p = percent_encoding::percent_decode_str(route).decode_utf8_lossy().into_owned();
            match app.asset_resolver().get(if p == "/" { "/index.html".into() } else { p }) {
                Some(a) => reply(&mut s, "200 OK", &a.mime_type, &a.bytes),
                None => reply(&mut s, "404 Not Found", "text/plain", b"not found"),
            }
        }
        _ => reply(&mut s, "405 Method Not Allowed", "text/plain", b"method not allowed"),
    }
}

fn reply(s: &mut TcpStream, status: &str, kind: &str, body: &[u8]) -> std::io::Result<()> {
    write!(s, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", body.len())?;
    s.write_all(body)?;
    s.flush()
}

// 128 random bits, hex: guests' keys and the test build's tokens (the window makes a session's own). shortcut: /dev/urandom, so
// macOS and Linux only; a Windows build needs another source
fn token() -> Result<String, String> {
    let mut b = [0u8; 16];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).map_err(|e| e.to_string())?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::{join_of, private, same, Session};
    #[test]
    fn only_private_networks() {
        for ok in ["127.0.0.1", "::1", "10.1.2.3", "172.31.0.1", "192.168.0.231", "169.254.1.1", "100.64.0.1", "100.127.255.254", "fd7a:115c:a1e0::1", "fe80::1", "::ffff:192.168.1.2"] {
            assert!(private(ok.parse().unwrap()), "{ok}");
        }
        for no in ["8.8.8.8", "172.32.0.1", "100.63.255.255", "100.128.0.1", "192.169.0.1", "2001:db8::1", "::ffff:8.8.8.8", "fec0::1"] {
            assert!(!private(no.parse().unwrap()), "{no}");
        }
    }
    #[test]
    fn the_token_is_the_role() {
        let (v, g) = ("0123456789abcdef0123456789abcdef", "fedcba9876543210fedcba9876543210");
        let s = Session { port: 0, view: v.into(), suggest: g.into() };
        assert_eq!(join_of(&format!("t={v}&as=view"), &s), Some((false, "view".into())));
        assert_eq!(join_of(&format!("t={g}&as=app"), &s), Some((true, "app".into())));
        assert_eq!(join_of(&format!("t={g}&as=view"), &s), Some((true, "view".into())));
        assert_eq!(join_of(&format!("t={g}"), &s), Some((true, String::new())));
        for no in [String::new(), format!("t={v}&as=app"), format!("t={v}"), format!("t={g}x"), format!("t={g}&as="), format!("t={g}&as=App"),
                   format!("t={g}&as=app&x=1"), format!("as=app&t={g}"), "t=0".into(), format!("t={}", &g[..31])] {
            assert_eq!(join_of(&no, &s), None, "{no}");
        }
        assert!(same(v, v) && !same(v, g) && !same(v, &v[..31]));
    }
}
