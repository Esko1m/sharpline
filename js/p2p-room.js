// Peer-to-peer private rooms hosted directly from a player's browser via WebRTC (PeerJS).
const PEER_CDN = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PREFIX = 'sharpline-room-';
const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ]
};

let peerJsPromise = null;
function loadPeerJS() {
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  if (!peerJsPromise) {
    peerJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PEER_CDN;
      s.onload = () => resolve(globalThis.Peer);
      s.onerror = () => { peerJsPromise = null; reject(new Error('Could not load PeerJS')); };
      document.head.appendChild(s);
    });
  }
  return peerJsPromise;
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

class LocalLoopbackSocket {
  constructor(hub) {
    this.hub = hub;
    this.binaryType = 'arraybuffer';
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    this.id = 'host-' + Math.random().toString(36).slice(2, 8);
    setTimeout(() => {
      this.readyState = 1;
      this.hub.attachLocal(this);
      this.onopen?.();
    }, 0);
  }
  send(data) {
    if (this.readyState !== 1) return;
    this.hub.handleFrom(this.id, data, msg => {
      queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data: msg }); });
    });
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.hub.removeRider(this.id);
    this.onclose?.({ code: 1000 });
  }
}

class PeerClientSocket {
  constructor(roomCode, onStatus) {
    this.roomCode = roomCode;
    this.onStatus = onStatus;
    this.binaryType = 'arraybuffer';
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    this.peer = null;
    this.conn = null;
    this._timer = null;
    this._connect();
  }
  async _connect() {
    try {
      this.onStatus?.('loading…');
      const Peer = await loadPeerJS();
      this.peer = new Peer({ config: ICE_CONFIG, debug: 0 });
      this._timer = setTimeout(() => {
        if (this.readyState === 0) {
          this.onStatus?.('timeout (check host)');
          this.close(1006);
        }
      }, 15000);
      this.peer.on('open', () => {
        if (this.readyState === 3) return;
        this.onStatus?.('handshaking…');
        const conn = this.peer.connect(PREFIX + this.roomCode, { reliable: true });
        this.conn = conn;
        conn.on('open', () => {
          clearTimeout(this._timer);
          this.readyState = 1;
          this.onStatus?.('connected');
          this.onopen?.();
        });
        conn.on('data', data => {
          if (this.readyState !== 1) return;
          if (typeof data === 'string' && data !== 'pong') {
            try {
              const p = JSON.parse(data);
              if (p.riders) this.onStatus?.(`${p.riders.length + 1} in room`);
            } catch {}
          }
          this.onmessage?.({ data });
        });
        conn.on('close', () => this.close(1006));
        conn.on('error', err => {
          this.onStatus?.(err?.type || 'conn error');
          this.close(1006);
        });
      });
      this.peer.on('error', err => {
        this.onStatus?.(err?.type === 'peer-unavailable' ? 'host offline' : (err?.type || 'net error'));
        this.close(1006);
      });
    } catch {
      this.onStatus?.('failed');
      this.close(1006);
    }
  }
  send(data) {
    if (this.readyState === 1 && this.conn?.open) this.conn.send(data);
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    clearTimeout(this._timer);
    this.readyState = 3;
    try { this.conn?.close(); } catch {}
    try { this.peer?.destroy(); } catch {}
    this.onclose?.({ code });
  }
}

class HostHub {
  constructor(code, onStatus) {
    this.code = code;
    this.onStatus = onStatus;
    this.peer = null;
    this.clients = new Map(); // id -> { number, rider, send }
    this.nextNum = 1;
    this._init();
  }
  async _init() {
    try {
      const Peer = await loadPeerJS();
      this.peer = new Peer(PREFIX + this.code, { config: ICE_CONFIG, debug: 0 });
      this.peer.on('open', () => this.onStatus?.('hosting', this.clients.size));
      this.peer.on('connection', conn => {
        const cid = 'p-' + Math.random().toString(36).slice(2, 9);
        conn.on('open', () => {
          this.clients.set(cid, { number: this.nextNum++, rider: null, isOpen: () => conn.open, send: d => conn.open && conn.send(d) });
          this.onStatus?.('hosting', this.clients.size);
        });
        conn.on('data', data => this.handleFrom(cid, data, d => conn.open && conn.send(d)));
        conn.on('close', () => this.removeRider(cid));
        conn.on('error', () => this.removeRider(cid));
      });
      this.peer.on('error', err => this.onStatus?.('error', 0, err?.type || 'error'));
    } catch (err) {
      this.onStatus?.('error', 0, err?.message || 'error');
    }
  }
  attachLocal(sock) {
    this.clients.set(sock.id, {
      number: this.nextNum++,
      rider: null,
      isOpen: () => sock.readyState === 1,
      send: d => queueMicrotask(() => { if (sock.readyState === 1) sock.onmessage?.({ data: d }); })
    });
    this.onStatus?.('hosting', this.clients.size);
  }
  removeRider(id) {
    if (!this.clients.delete(id)) return;
    this.broadcastRiders();
    this.onStatus?.('hosting', this.clients.size);
  }
  broadcastRiders() {
    for (const [cid, c] of this.clients) {
      if (c.isOpen && !c.isOpen()) this.clients.delete(cid);
    }
    const all = [];
    for (const c of this.clients.values()) {
      if (c.rider) all.push({ number: c.number, ...c.rider });
    }
    for (const c of this.clients.values()) {
      const others = all.filter(r => r.number !== c.number);
      const place = all.findIndex(r => r.number === c.number);
      c.send(JSON.stringify({ riders: others, place: Math.max(0, place), room: this.code }));
    }
  }
  handleFrom(id, data, reply) {
    if (data === 'ping') { reply('pong'); return; }
    let msg;
    try { msg = typeof data === 'string' ? JSON.parse(data) : null; } catch { return; }
    if (!msg) return;
    const sender = this.clients.get(id);
    if (!sender) return;
    if (msg.me) {
      sender.rider = { ...msg.me, isPacked: false };
      this.broadcastRiders();
      for (const [oid, other] of this.clients) {
        if (oid !== id && other.lastState) {
          reply(JSON.stringify({ heard: [{ from: other.rider?.id || oid, ...other.lastState }] }));
        }
      }
      return;
    }
    if (msg.state) sender.lastState = msg;
    const fromId = sender.rider?.id || id;
    const packet = JSON.stringify({ heard: [{ from: fromId, ...msg }] });
    for (const [oid, other] of this.clients) {
      if (oid !== id) other.send(packet);
    }
  }
  destroy() {
    try { this.peer?.destroy(); } catch {}
    this.clients.clear();
  }
}

export function initPrivateRooms() {
  const input = document.getElementById('room-code');
  const hostBtn = document.getElementById('room-host');
  const joinBtn = document.getElementById('room-join');
  const leaveBtn = document.getElementById('room-leave');
  const copyBtn = document.getElementById('room-copy');
  const statusEl = document.getElementById('room-status');

  const state = { active: false, mode: 'public', code: '', hub: null };

  const render = (extra = '') => {
    if (!statusEl) return;
    if (state.mode === 'public') {
      statusEl.textContent = 'Solo (Offline)';
      if (leaveBtn) leaveBtn.hidden = true;
      if (copyBtn) copyBtn.hidden = true;
      if (hostBtn) hostBtn.hidden = false;
      if (joinBtn) joinBtn.hidden = false;
      if (input) input.disabled = false;
    } else {
      statusEl.textContent = state.mode === 'host'
        ? `Hosting ${state.code}${extra ? ' · ' + extra : ''}`
        : `Room ${state.code}${extra ? ' · ' + extra : ''}`;
      if (leaveBtn) leaveBtn.hidden = false;
      if (copyBtn) copyBtn.hidden = state.mode !== 'host';
      if (hostBtn) hostBtn.hidden = true;
      if (joinBtn) joinBtn.hidden = true;
      if (input) { input.value = state.code; input.disabled = true; }
    }
  };

  const leave = () => {
    state.hub?.destroy();
    state.hub = null;
    state.active = false;
    state.mode = 'public';
    state.code = '';
    const u = new URL(location.href);
    u.searchParams.delete('room');
    history.replaceState(null, '', u);
    render();
  };

  const startHost = (code = makeCode()) => {
    leave();
    state.active = true;
    state.mode = 'host';
    state.code = code.toUpperCase();
    const u = new URL(location.href);
    u.searchParams.set('room', state.code);
    history.replaceState(null, '', u);
    state.hub = new HostHub(state.code, (st, count, err) => {
      if (st === 'error') { render(err); return; }
      render(count ? `${count} in room` : 'waiting');
    });
    render('starting…');
  };

  const joinRoom = code => {
    const clean = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!clean) return;
    leave();
    state.active = true;
    state.mode = 'client';
    state.code = clean;
    const u = new URL(location.href);
    u.searchParams.set('room', state.code);
    history.replaceState(null, '', u);
    render('ready · click Ride');
  };

  hostBtn?.addEventListener('click', () => startHost());
  joinBtn?.addEventListener('click', () => joinRoom(input?.value));
  leaveBtn?.addEventListener('click', leave);
  copyBtn?.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('room', state.code);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    if (copyBtn) { copyBtn.textContent = 'Copied!'; setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 1500); }
  });

  const urlCode = new URLSearchParams(location.search).get('room');
  if (urlCode) joinRoom(urlCode);
  else render();

  globalThis.__sharplineRoom = {
    get active() { return state.active; },
    get code() { return state.code; },
    createSocket() {
      if (state.mode === 'host' && state.hub) return new LocalLoopbackSocket(state.hub);
      return new PeerClientSocket(state.code, msg => render(msg));
    }
  };
}
