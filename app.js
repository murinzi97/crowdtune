'use strict';
/* =====================================================================
   CrowdTune – community music platform (PWA)
   Backend: Supabase (accounts + shared data) and Cloudflare R2 (MP3 + cover files,
   uploaded through the CrowdTune Worker). The only thing kept on the device is a
   small IndexedDB with songs saved for offline listening and the last-seen data.
   These three values are PUBLIC by design (security is enforced by the database rules).
   ===================================================================== */
const CONFIG = {
  SUPABASE_URL: 'https://ubnuervyoldxwujhwkqb.supabase.co',
  SUPABASE_KEY: 'sb_publishable_A6o8uukjhNy1rdwhck94DA_qGcTtqu-',
  UPLOAD_URL: 'https://crowdtune-upload.murinzi.workers.dev'
};
const DEFAULT_COVER = 'default-cover.jpg';   // shown whenever a song or playlist has no cover

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
const fmt = t => { if (!isFinite(t)) return '0:00'; t = Math.floor(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const ago = ts => { const s = (Date.now() - ts) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return Math.floor(s / 86400) + 'd ago'; };
async function sha(t) {
  if (window.crypto && crypto.subtle) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  return 'x' + btoa(unescape(encodeURIComponent(t)));
}
const GENRES = ['Pop', 'Hip-Hop', 'R&B', 'Afrobeat', 'Gospel', 'Rock', 'Electronic', 'Jazz', 'Reggae', 'Classical', 'Country', 'Other'];

/* ---------- safe storage (falls back to memory when the browser blocks it) ---------- */
const mem = { l: {}, s: {} };
const mkStore = (name, key) => ({
  get: k => { try { const v = window[name].getItem(k); if (v !== null) return v; } catch (e) { } return mem[key][k] ?? null; },
  set: (k, v) => { mem[key][k] = String(v); try { window[name].setItem(k, v); } catch (e) { } },
  del: k => { delete mem[key][k]; try { window[name].removeItem(k); } catch (e) { } }
});
const ls = mkStore('localStorage', 'l'), ss = mkStore('sessionStorage', 's');

/* ---------- icons ---------- */
const IC = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  discover: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/>',
  next: '<path d="M5 4l10 8-10 8zM17 4h2v16h-2z" fill="currentColor"/>',
  prev: '<path d="M19 4L9 12l10 8zM5 4h2v16H5z" fill="currentColor"/>',
  heart: '<path d="M12 21s-8-5.5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 10c0 5.5-8 11-8 11z"/>',
  comment: '<path d="M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z"/>',
  download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
  upload: '<path d="M12 16V4m0 0l-4 4m4-4l4 4M4 20h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  list: '<path d="M4 6h12M4 12h12M4 18h8M18 15v6M15 18h6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M9 12h10"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/>',
  install: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 8v6m0 0l-3-3m3 3l3-3"/>',
  shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  repeat1: '<path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  eq: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  volume: '<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  queue: '<path d="M4 6h16M4 12h16M4 18h9M17 16l4 2.5-4 2.5z" />',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
  rew: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  fwd: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 21c0-3.5 3-5.5 7-5.5s7 2 7 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14.5c3 0 5 1.6 5 4.5"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="2"/><rect x="17" y="14" width="4" height="7" rx="2"/>',
  sync: '<path d="M5 12a7 7 0 0 1 12-5M19 12a7 7 0 0 1-12 5"/><path d="M17 3v4h-4M7 21v-4h4"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/>',
  block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  tick: '<path d="M4 12.5l4.5 4.5L18 7.5"/>',
  dtick: '<path d="M1.5 12.5L6 17l9-9.5M9 14.5l2.5 2.5 9-9.5"/>'
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[n] || ''}</svg>`;

/* ---------- on-device storage: offline downloads + last-seen snapshot ---------- */
const STORES = ['downloads', 'meta', 'dmimg'];
let db;
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open('crowdtune-offline', 2);
  r.onupgradeneeded = () => { STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const os = (s, m = 'readonly') => db.transaction(s, m).objectStore(s);
const dbAll = s => db ? req(os(s).getAll()) : Promise.resolve([]);
const dbGet = (s, id) => db ? req(os(s).get(id)) : Promise.resolve(null);
const dbPut = (s, v) => db ? req(os(s, 'readwrite').put(v)) : Promise.resolve();
const dbDel = (s, id) => db ? req(os(s, 'readwrite').delete(id)) : Promise.resolve();
let sb = null; // Supabase client
/* ---------- state ---------- */
const S = { users: [], tracks: [], playlists: [], comments: [], likes: [], notifs: [], msgs: [], groups: [], gm: [], gmsg: [], blocks: [], dl: new Set(), me: null };
const IMG = {}, PEND = {}; // private-chat photos: kept in memory + this device only, never on the server
const byU = id => S.users.find(u => u.id === id);
const byT = id => S.tracks.find(t => t.id === id);
const byP = id => S.playlists.find(p => p.id === id);
const isAdmin = () => S.me?.role === 'admin';
const offline = () => !navigator.onLine || ls.get('ct_offline') === '1';
const visibleTracks = () => offline() ? S.tracks.filter(t => S.dl.has(t.id)) : S.tracks;
const likeCount = (ty, id) => S.likes.filter(l => l.targetType === ty && l.targetId === id).length;
const liked = (ty, id) => !!S.me && S.likes.some(l => l.userId === S.me.id && l.targetType === ty && l.targetId === id);
const unreadCount = () => S.me ? S.notifs.filter(n => n.userId === S.me.id && !n.read).length : 0;
const targetName = (ty, id) => { const x = ty === 'track' ? byT(id) : byP(id); return x ? (x.title || x.name) : 'deleted'; };

/* ---------- server data -> app state ---------- */
const ms = s => Date.parse(s) || 0;
const mapU = r => ({ id: r.id, username: r.username, role: r.role, avatarUrl: r.avatar_url || null, avatarKey: r.avatar_key || null, created: ms(r.created_at) });
const mapT = r => ({ id: r.id, title: r.title, artist: r.artist, genre: r.genre, ownerId: r.owner_id, audioUrl: r.audio_url, audioKey: r.audio_key, cover: r.cover_url || DEFAULT_COVER, hasCover: !!r.cover_url, audioHash: r.audio_hash || null, coverKey: r.cover_key, duration: r.duration || 0, created: ms(r.created_at) });
const mapC = r => ({ id: r.id, targetType: r.target_type, targetId: r.target_id, userId: r.user_id, text: r.text, parentId: r.parent_id || null, created: ms(r.created_at) });
const mapM = r => ({ id: r.id, from: r.sender_id, to: r.recipient_id, text: r.text || '', hasImg: !!r.has_image, trackId: r.track_id || null, read: !!r.read_at, readAt: ms(r.read_at), created: ms(r.created_at) });
const mapB = r => ({ id: r.blocked_id });
const mapG = r => ({ id: r.id, name: r.name, ownerId: r.owner_id, created: ms(r.created_at) });
const mapGMem = r => ({ groupId: r.group_id, userId: r.user_id, lastRead: ms(r.last_read_at) });
const mapGM = r => ({ id: r.id, groupId: r.group_id, from: r.sender_id, text: r.text || '', trackId: r.track_id || null, created: ms(r.created_at) });
const mapL = r => ({ id: `${r.user_id}:${r.target_type}:${r.target_id}`, userId: r.user_id, targetType: r.target_type, targetId: r.target_id });
const mapN = r => ({ id: r.id, userId: r.user_id, actorId: r.actor_id, type: r.type, targetType: r.target_type, targetId: r.target_id, label: r.label, read: r.read, created: ms(r.created_at) });
function buildPlaylists(pl, pt) {
  const by = {};
  pt.forEach(x => (by[x.playlist_id] = by[x.playlist_id] || []).push(x));
  return pl.map(p => ({ id: p.id, name: p.name, ownerId: p.owner_id, cover: p.cover_url || DEFAULT_COVER, coverKey: p.cover_key, created: ms(p.created_at), trackIds: (by[p.id] || []).sort((a, b) => a.position - b.position).map(x => x.track_id) }));
}
// pages through a table 1000 rows at a time (the server's per-request limit)
async function fetchAll(table, order) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select('*');
    order.forEach(o => { q = q.order(o, { ascending: true }); });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

let authUid, authP = Promise.resolve();
async function load() {
  let snap = null;
  if (!offline() && sb) {
    try {
      const [u, t, p, pt, c, l] = await Promise.all([
        fetchAll('profiles', ['id']), fetchAll('tracks', ['created_at', 'id']), fetchAll('playlists', ['created_at', 'id']),
        fetchAll('playlist_tracks', ['playlist_id', 'track_id']), fetchAll('comments', ['created_at', 'id']), fetchAll('likes', ['user_id', 'target_type', 'target_id'])
      ]);
      const n = authUid ? await fetchAll('notifications', ['created_at', 'id']) : [];
      const m = authUid ? await fetchAll('messages', ['created_at', 'id']).catch(() => []) : [];
      const bl = authUid ? await fetchAll('blocks', ['blocked_id']).catch(() => []) : [];
      const gr = authUid ? await fetchAll('groups', ['created_at', 'id']).catch(() => []) : [];
      const gmm = authUid ? await fetchAll('group_members', ['group_id', 'user_id']).catch(() => []) : [];
      const gms = authUid ? await fetchAll('group_messages', ['created_at', 'id']).catch(() => []) : [];
      snap = { id: 'snap', users: u.map(mapU), tracks: t.map(mapT), playlists: buildPlaylists(p, pt), comments: c.map(mapC), likes: l.map(mapL), notifs: n.map(mapN), msgs: m.map(mapM), blocks: bl.map(mapB), groups: gr.map(mapG), gm: gmm.map(mapGMem), gmsg: gms.map(mapGM) };
      dbPut('meta', snap).catch(() => { });
    } catch (e) { console.warn('load failed', e); if (navigator.onLine) toast('Can’t reach the server – showing saved data'); }
  }
  if (!snap) snap = await dbGet('meta', 'snap').catch(() => null);
  snap = snap || {};
  S.users = snap.users || [];
  S.tracks = (snap.tracks || []).sort((a, b) => b.created - a.created);
  S.playlists = (snap.playlists || []).sort((a, b) => b.created - a.created);
  S.comments = snap.comments || []; S.likes = snap.likes || []; S.notifs = snap.notifs || []; S.msgs = authUid ? (snap.msgs || []) : [];
  S.blocks = authUid ? (snap.blocks || []) : [];
  S.groups = authUid ? (snap.groups || []) : []; S.gm = authUid ? (snap.gm || []) : []; S.gmsg = authUid ? (snap.gmsg || []) : [];
  S.dl = new Set((await dbAll('downloads').catch(() => [])).map(x => x.id));
  S.me = S.users.find(x => x.id === authUid) || null;
  // songs without their own cover use the uploader's profile photo (if they have one)
  S.tracks.forEach(t => { if (!t.hasCover) t.cover = byU(t.ownerId)?.avatarUrl || DEFAULT_COVER; });
  applyPend();
  checkMissed();
}
async function refresh() { await load(); render(); }

// called whenever the signed-in user changes (sign in, sign out, page load)
function onAuth(session) {
  const id = session?.user?.id || null;
  if (id === authUid) return authP;
  authUid = id; SEEN = null;
  authP = (async () => { await load(); if (id) { startNotifChannel(); startDM(); startGroups(); startPresence(); } else { stopNotifChannel(); stopDM(); stopGroups(); stopPresence(); ltReset(); } render(); })();
  return authP;
}
const getToken = async () => (await sb.auth.getSession()).data.session?.access_token;

/* ---------- live updates ---------- */
let rtTimer;
function scheduleReload() { clearTimeout(rtTimer); rtTimer = setTimeout(async () => { if (!offline()) { await load(); render(); } }, 1200); }
function startRealtime() {
  if (!sb) return;
  const ch = sb.channel('ct-public');
  ['tracks', 'playlists', 'playlist_tracks', 'comments', 'likes'].forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, scheduleReload));
  ch.subscribe();
}
let notifCh = null;
function stopNotifChannel() { if (notifCh && sb) { sb.removeChannel(notifCh); } notifCh = null; }
function startNotifChannel() {
  stopNotifChannel();
  if (!sb || !authUid) return;
  notifCh = sb.channel('ct-notifs-' + authUid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${authUid}` }, async payload => {
      const n = mapN(payload.new);
      if (S.notifs.some(x => x.id === n.id)) return;
      S.notifs.push(n);
      if (n.actorId && !byU(n.actorId)) { const { data } = await sb.from('profiles').select('*').eq('id', n.actorId).maybeSingle(); if (data) S.users.push(mapU(data)); }
      SEEN?.add('n' + n.id); render(); if (n.type !== 'message') sys(byU(n.actorId)?.username || 'CrowdTune', notifText(n), () => acts.opentarget({ dataset: { type: n.targetType, id: n.targetId } }), 'note', { t: 'target', type: n.targetType, id: n.targetId });
    }).subscribe();
}

/* ---------- file uploads (Cloudflare R2 through the Worker) ---------- */
async function uploadFile(kind, blob) {
  const t = await getToken(); if (!t) throw new Error('Please sign in again');
  const r = await fetch(`${CONFIG.UPLOAD_URL}/upload?kind=${kind}`, { method: 'POST', headers: { Authorization: 'Bearer ' + t }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j; // { key, url }
}
async function removeFile(key) {
  if (!key) return;
  try { const t = await getToken(); await fetch(`${CONFIG.UPLOAD_URL}/file?key=${encodeURIComponent(key)}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }); } catch (e) { }
}
const dataUrlToBlob = async u => (await fetch(u)).blob();

/* ---------- cover generators ---------- */
function genCover(hue, label) {
  const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 320, 320);
  hue = 255 + (hue % 110); // keep covers inside the purple → pink → orange palette
  gr.addColorStop(0, `hsl(${hue % 360},65%,36%)`); gr.addColorStop(1, `hsl(${(hue + 50) % 360},85%,58%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 320, 320);
  g.fillStyle = 'rgba(255,255,255,.12)';
  g.beginPath(); g.arc(240, 80, 120, 0, 7); g.fill(); g.beginPath(); g.arc(70, 270, 90, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = '700 110px system-ui,sans-serif'; g.textAlign = 'center';
  g.fillText(String(label || '♪')[0].toUpperCase(), 160, 195);
  return c.toDataURL('image/jpeg', .75);
}
function fileToCover(file) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d');
      const m = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 320, 320);
      URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', .8));
    };
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(file);
  });
}
const getDur = blob => new Promise(res => {
  const a = new Audio(); a.preload = 'metadata';
  a.onloadedmetadata = () => { const d = a.duration; URL.revokeObjectURL(a.src); res(isFinite(d) ? d : 0); };
  a.onerror = () => res(0);
  a.src = URL.createObjectURL(blob);
});



/* ---------- duplicate-music detection ---------- */
const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// SHA-256 of the audio itself (ID3 tags stripped, so renaming/re-tagging a file doesn't hide a duplicate)
async function audioHash(file) {
  try {
    const u = new Uint8Array(await file.arrayBuffer()); let a = 0, b = u.length;
    if (u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) a = 10 + (((u[6] & 127) << 21) | ((u[7] & 127) << 14) | ((u[8] & 127) << 7) | (u[9] & 127)) + ((u[5] & 16) ? 10 : 0);
    if (b - a > 128 && u[b - 128] === 0x54 && u[b - 127] === 0x41 && u[b - 126] === 0x47) b -= 128;
    const d = await crypto.subtle.digest('SHA-256', u.subarray(a, b));
    return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
  } catch (e) { return null; }
}
const dupOf = (hash, title, artist) => S.tracks.find(t => (hash && t.audioHash === hash) || (norm(t.title) === norm(title) && norm(t.artist) === norm(artist)));

/* ---------- private messages ----------
   Text is saved in the database (only the two people can read it).
   Photos are NOT saved: they are sent live through a private Realtime channel and kept only
   on the two devices. If the other person was offline, they can tap "request" when both are online. */
const dmChat = (a, b) => S.msgs.filter(m => (m.from === a && m.to === b) || (m.from === b && m.to === a)).sort((x, y) => x.created - y.created);
const isBlocked = id => S.blocks.some(b => b.id === id);
const gLast = gid => { const me = S.gm.find(x => x.groupId === gid && x.userId === S.me?.id); return me ? me.lastRead : 0; };
const gUnread = gid => S.me ? S.gmsg.filter(m => m.groupId === gid && m.from !== S.me.id && m.created > gLast(gid)).length : 0;
const dmUnread = () => S.me ? S.msgs.filter(m => m.to === S.me.id && !m.read).length + S.groups.reduce((a, g) => a + gUnread(g.id), 0) : 0;
const msgPreview = m => m.text || (m.trackId ? '🎵 ' + (byT(m.trackId)?.title || 'A song') : m.hasImg ? '📷 Photo' : '');
let dmCh = null, dmQ = Promise.resolve(), DMFILE = null, DMURL = null;
const ASKED = new Set();
function dmSend(to, event, payload) {
  return new Promise(res => {
    const ch = sb.channel('dm-' + to, { config: { private: true } });
    let fin = false; const done = () => { if (fin) return; fin = true; clearTimeout(t); try { sb.removeChannel(ch); } catch (e) { } res(); };
    const t = setTimeout(done, 7000);
    ch.subscribe(async st => {
      if (st === 'SUBSCRIBED') { try { await ch.send({ type: 'broadcast', event, payload }); } catch (e) { } done(); }
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') done();
    });
  });
}
const pushDM = (to, event, payload) => (dmQ = dmQ.then(() => dmSend(to, event, payload)).catch(() => { }));
const okImg = d => typeof d === 'string' && d.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d);
function saveImg(id, data) { IMG[id] = data; dbPut('dmimg', { id, data }).catch(() => { }); }
function applyPend() {
  for (const id in PEND) {
    const m = S.msgs.find(x => x.id === id);
    if (m && m.hasImg && S.me && (m.to === S.me.id || m.from === S.me.id)) { if (!IMG[id]) saveImg(id, PEND[id]); delete PEND[id]; }
  }
}
function onImg(pl) {
  if (!pl || typeof pl.id !== 'string' || !okImg(pl.data) || IMG[pl.id]) return;
  if (Object.keys(PEND).length > 20) return;
  PEND[pl.id] = pl.data; applyPend(); render();
}
function onImgReq(pl) {
  if (!pl || !S.me) return;
  const m = S.msgs.find(x => x.id === pl.id), by = pl.by;
  if (!m || !IMG[m.id] || !by || by === S.me.id) return;
  if (!((m.from === S.me.id && m.to === by) || (m.to === S.me.id && m.from === by))) return;
  pushDM(by, 'img', { id: m.id, data: IMG[m.id] });
}
function askImages(partner) {
  if (!S.me || offline()) return;
  S.msgs.filter(m => m.hasImg && !IMG[m.id] && (m.from === partner || m.to === partner) && !ASKED.has(m.id)).slice(-8).forEach(m => { ASKED.add(m.id); pushDM(partner, 'imgreq', { id: m.id, by: S.me.id }); });
}
async function markRead(partner) {
  const un = S.msgs.filter(m => m.from === partner && m.to === S.me?.id && !m.read);
  if (!un.length || offline()) return;
  const { error } = await sb.rpc('mark_read', { other: partner });
  if (!error) un.forEach(m => { m.read = true; m.readAt = Date.now(); });
  const nn = S.notifs.filter(n => n.type === 'message' && n.actorId === partner && !n.read);
  if (nn.length) { const { error: e2 } = await sb.from('notifications').update({ read: true }).in('id', nn.map(n => n.id)); if (!e2) nn.forEach(n => { n.read = true; }); }
}
async function onNewMsg(payload) {
  const m = mapM(payload.new);
  if (S.msgs.some(x => x.id === m.id) || isBlocked(m.from)) return;
  S.msgs.push(m);
  if (!byU(m.from)) { const { data } = await sb.from('profiles').select('*').eq('id', m.from).maybeSingle(); if (data) S.users.push(mapU(data)); }
  applyPend(); clearTyper('u:' + m.from, m.from);
  const pg = nav.stack[nav.stack.length - 1], open = pg?.name === 'chat' && pg.id === m.from && !document.hidden;
  if (open) { nav.dmBottom = true; markRead(m.from); askImages(m.from); chime('msg'); } else sys(byU(m.from)?.username || 'New message', msgPreview(m), () => acts.openchat({ dataset: { id: m.from } }), 'msg', { t: 'chat', id: m.from });
  SEEN?.add('m' + m.id);
  render();
}
function startDM() {
  stopDM(); if (!sb || !authUid) return;
  dmCh = sb.channel('dm-' + authUid, { config: { private: true } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `recipient_id=eq.${authUid}` }, onNewMsg)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `sender_id=eq.${authUid}` }, e => onMsgUpdate(e.new))
    .on('broadcast', { event: 'img' }, e => onImg(e.payload))
    .on('broadcast', { event: 'imgreq' }, e => onImgReq(e.payload))
    .on('broadcast', { event: 'lt_invite' }, e => onLTInvite(e.payload))
    .on('broadcast', { event: 'lt_reply' }, e => onLTReply(e.payload))
    .subscribe();
}
function stopDM() { if (dmCh && sb) sb.removeChannel(dmCh); dmCh = null; }
// shrink a photo so it fits through the live channel (about 150 KB)
function shrinkImage(file) {
  return new Promise(res => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      for (const dim of [1000, 800, 640, 480, 360]) for (const q of [.72, .58, .45]) {
        const k = Math.min(1, dim / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const d = c.toDataURL('image/jpeg', q); if (d.length < 170000) return res(d);
      }
      res(null);
    };
    img.onerror = () => res(null); img.src = url;
  });
}
function clearDMFile() { if (DMURL) URL.revokeObjectURL(DMURL); DMFILE = null; DMURL = null; }
async function sendDM(to, text, song = null) {
  if (!requireLogin('send messages') || !needOnline('send messages')) return false;
  if (isBlocked(to)) { toast('Unblock this member to send messages'); return false; }
  text = (text || '').trim().slice(0, 1000);
  if (!text && !DMFILE && !song) return false;
  let img = null;
  if (DMFILE && !song) { img = await shrinkImage(DMFILE); if (!img) { toast('Could not use that image'); return false; } }
  const { data, error } = await sb.from('messages').insert({ sender_id: S.me.id, recipient_id: to, text, has_image: !!img, track_id: song }).select().single();
  if (error) { console.warn('send failed', error); toast(/row-level security|42501/i.test((error.code || '') + (error.message || '')) ? 'Can’t send – this member is blocked or isn’t accepting messages' : 'Could not send: ' + (error.message || 'unknown error') + (/relation|column|does not exist|schema cache/i.test(error.message || '') ? ' – run supabase-setup.sql' : '')); return false; }
  const m = mapM(data); if (!S.msgs.some(x => x.id === m.id)) S.msgs.push(m);
  if (img) { saveImg(m.id, img); pushDM(to, 'img', { id: m.id, data: img }); }
  if (!song) { clearDMFile(); document.querySelectorAll('input.keep[name=dm]').forEach(i => { i.value = ''; }); }
  sendTyping(false); nav.dmBottom = true; render();
  return true;
}
function onMsgUpdate(r) {
  const m = r && S.msgs.find(x => x.id === r.id); if (!m) return;
  m.read = !!r.read_at; m.readAt = ms(r.read_at); livePaint();
}

/* ---------- group chats ----------
   Text and shared songs, saved in the database; only members can read them.
   "Seen by" comes from each member's last_read_at. */
const gMembers = gid => S.gm.filter(x => x.groupId === gid);
const gMsgs = gid => S.gmsg.filter(m => m.groupId === gid).sort((a, b) => a.created - b.created);
const gSeen = m => gMembers(m.groupId).filter(x => x.userId !== m.from && x.lastRead >= m.created);
let grpCh = null;
function stopGroups() { if (grpCh && sb) sb.removeChannel(grpCh); grpCh = null; }
function startGroups() {
  stopGroups(); if (!sb || !authUid) return;
  grpCh = sb.channel('ct-groups-' + authUid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, onNewGMsg)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_members' }, e => {
      const r = e.new && mapGMem(e.new), x = r && S.gm.find(y => y.groupId === r.groupId && y.userId === r.userId);
      if (x) { x.lastRead = Math.max(x.lastRead, r.lastRead); livePaint(); }
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_members' }, scheduleReload)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'group_members' }, scheduleReload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, scheduleReload)
    .subscribe();
}
async function onNewGMsg(payload) {
  const m = mapGM(payload.new);
  if (S.gmsg.some(x => x.id === m.id) || !S.groups.some(g => g.id === m.groupId)) return;
  S.gmsg.push(m);
  if (!byU(m.from)) { const { data } = await sb.from('profiles').select('*').eq('id', m.from).maybeSingle(); if (data) S.users.push(mapU(data)); }
  clearTyper('g:' + m.groupId, m.from);
  if (m.from !== S.me?.id) {
    const g = S.groups.find(x => x.id === m.groupId), pg = nav.stack[nav.stack.length - 1], open = pg?.name === 'group' && pg.id === m.groupId && !document.hidden;
    if (open) { nav.dmBottom = true; markGroupRead(m.groupId); chime('msg'); }
    else sys(g?.name || 'Group', `${byU(m.from)?.username || 'Someone'}: ${msgPreview(m)}`, () => acts.opengroup({ dataset: { id: m.groupId } }), 'msg', { t: 'group', id: m.groupId });
  }
  render();
}
async function markGroupRead(gid) {
  const mine = S.gm.find(x => x.groupId === gid && x.userId === S.me?.id), last = gMsgs(gid).at(-1);
  if (!mine || !last || last.created <= mine.lastRead || offline()) return;
  mine.lastRead = last.created; // local copy; the server stores its own time
  await sb.rpc('mark_group_read', { gid });
}
async function sendGroup(gid, text, song = null) {
  if (!requireLogin('send messages') || !needOnline('send messages')) return false;
  text = (text || '').trim().slice(0, 1000);
  if (!text && !song) return false;
  const { data, error } = await sb.from('group_messages').insert({ group_id: gid, sender_id: S.me.id, text, track_id: song }).select().single();
  if (error) { console.warn('group send failed', error); toast('Could not send: ' + (error.message || 'unknown error') + (/relation|column|does not exist|schema cache/i.test(error.message || '') ? ' – run supabase-setup.sql' : '')); return false; }
  const m = mapGM(data); if (!S.gmsg.some(x => x.id === m.id)) S.gmsg.push(m);
  if (!song) document.querySelectorAll('input.keep[name=gm]').forEach(i => { i.value = ''; });
  sendTyping(false); nav.dmBottom = true; render(); markGroupRead(gid);
  return true;
}

/* ---------- online status, "listening to", typing ----------
   Everything here is live-only (nothing is saved): a private presence channel tells who is online and what they play,
   and a small private channel per open chat carries the "typing…" signal. */
const ONL = {}, TYP = {};
const shareOnline = () => ls.get('ct_p_online') !== '0', shareListening = () => ls.get('ct_p_listen') !== '0';
const isOnline = id => !!ONL[id];
const nowOf = id => { const n = ONL[id]?.np; return n ? byT(n) || null : null; };
let presCh = null, presT = null, paintT = null, chatCh = null, chatKey = null, lastTypeSent = 0;
function stopPresence() { if (presCh && sb) { try { sb.removeChannel(presCh); } catch (e) { } } presCh = null; for (const k in ONL) delete ONL[k]; }
const presState = () => ({ np: shareListening() && P.queue.length && !A.paused ? (P.queue[P.i] || null) : null, lt: LT.role === 'host' ? { s: LT.scope, g: LT.gid, to: LT.to } : null });
function startPresence() {
  stopPresence(); if (!sb || !authUid || offline()) return;
  const ch = presCh = sb.channel('ct-presence', { config: { private: true, presence: { key: authUid } } });
  ch.on('presence', { event: 'sync' }, () => {
    if (presCh !== ch) return;
    const st = ch.presenceState(); for (const k in ONL) delete ONL[k];
    for (const k in st) { const m = st[k][st[k].length - 1]; ONL[k] = { np: m && typeof m.np === 'string' ? m.np : null, lt: m && m.lt && typeof m.lt === 'object' ? m.lt : null }; }
    livePaint();
  }).subscribe(async st => { if (st === 'SUBSCRIBED' && shareOnline()) { try { await ch.track(presState()); } catch (e) { } } });
}
function updatePresence() {
  clearTimeout(presT);
  presT = setTimeout(async () => { if (!presCh) return; try { if (shareOnline()) await presCh.track(presState()); else await presCh.untrack(); } catch (e) { } }, 400);
}
// repaint chat-related screens after a live change (kept light: at most every 250 ms)
function livePaint() {
  clearTimeout(paintT);
  paintT = setTimeout(() => {
    const pg = nav.stack[nav.stack.length - 1];
    if (['chat', 'group', 'groupinfo', 'messages', 'newchat'].includes(pg?.name) || (!pg && nav.tab === 'chats')) { render(); paintTyping(); }
  }, 250);
}
const currentChat = () => { const pg = nav.stack[nav.stack.length - 1]; if (!S.me || !pg) return null; return pg.name === 'chat' ? { kind: 'u', id: pg.id } : pg.name === 'group' ? { kind: 'g', id: pg.id } : null; };
const typers = key => Object.keys(TYP[key] || {});
function typingLabel(key) {
  const n = typers(key).map(i => byU(i)?.username || 'Someone');
  return !n.length ? '' : n.length === 1 ? `${n[0]} is typing…` : n.length === 2 ? `${n[0]} and ${n[1]} are typing…` : `${n.length} people are typing…`;
}
function clearTyper(key, uid_) { const t = TYP[key]; if (t && t[uid_] !== undefined) { clearTimeout(t[uid_]); delete t[uid_]; } }
function onTyping(key, pl) {
  if (!pl || typeof pl.from !== 'string' || pl.from === S.me?.id || isBlocked(pl.from)) return;
  clearTyper(key, pl.from);
  if (pl.on !== false) { const t = TYP[key] = TYP[key] || {}; t[pl.from] = setTimeout(() => { delete t[pl.from]; paintTyping(); }, 4500); }
  paintTyping();
}
const ltJoinable = id => { const l = ONL[id]?.lt; return !!l && id !== S.me?.id && !isBlocked(id) && LT.host !== id && (l.s === 'u' ? l.to === S.me?.id : S.gm.some(x => x.groupId === l.g && x.userId === S.me?.id)); };
function dmStatus(id) {
  if (isBlocked(id)) return 'Blocked';
  if (typers('u:' + id).length) return '<span class="ty">typing…</span>';
  if (!isOnline(id)) return 'Offline';
  if (LT.host === id) return '<span class="onl">Listening together</span>';
  if (ltJoinable(id)) return `<span class="lis" role="button" tabindex="0" data-a="ltjoin" data-host="${id}">${ic('sync')}<span>Listening live · tap to join</span></span>`;
  const np = nowOf(id);
  return np ? `<span class="lis" role="button" tabindex="0" data-a="playshared" data-id="${np.id}">${ic('headphones')}<span>Listening to ${esc(np.title)}</span></span>` : '<span class="onl">Online</span>';
}
function groupStatus(gid) {
  const t = typingLabel('g:' + gid); if (t) return `<span class="ty">${esc(t)}</span>`;
  const ms_ = gMembers(gid), on = ms_.filter(x => x.userId !== S.me.id && isOnline(x.userId)).length;
  const hostId = ms_.map(x => x.userId).find(id => ltJoinable(id) && ONL[id].lt.s === 'g' && ONL[id].lt.g === gid);
  if (hostId) return `<span class="lis" role="button" tabindex="0" data-a="ltjoin" data-host="${hostId}">${ic('sync')}<span>${esc(byU(hostId)?.username || 'Someone')} is playing live · join</span></span>`;
  return `${ms_.length} member${ms_.length === 1 ? '' : 's'}${on ? ` · <span class="onl">${on} online</span>` : ''}`;
}
function paintTyping() {
  const c = currentChat(); if (!c) return;
  const key = c.kind + ':' + c.id, t = typingLabel(key), row = $('#typing'), st = $('#cstatus');
  if (st) st.innerHTML = c.kind === 'u' ? dmStatus(c.id) : groupStatus(c.id);
  if (row) {
    const was = row.classList.contains('show'); row.querySelector('small').textContent = t; row.classList.toggle('show', !!t);
    const v = $('#view'); if (t && !was && v.scrollHeight - v.scrollTop - v.clientHeight < 200) v.scrollTop = v.scrollHeight;
  }
}
// open / close the typing channel of whatever chat is on screen (called from render)
function syncChatChannel() {
  const c = currentChat(), key = c ? c.kind + ':' + c.id : null;
  if (key === chatKey && (chatCh || !key)) return;
  if (chatCh && sb) { try { sb.removeChannel(chatCh); } catch (e) { } }
  chatCh = null; chatKey = key; lastTypeSent = 0;
  if (!c || !sb || offline()) { chatKey = null; return; }
  const topic = c.kind === 'u' ? 'pair-' + [S.me.id, c.id].sort().join('-') : 'grp-' + c.id;
  chatCh = sb.channel(topic, { config: { private: true } });
  chatCh.on('broadcast', { event: 'typing' }, e => onTyping(key, e.payload)).subscribe();
}
function sendTyping(on = true) {
  if (!chatCh || !S.me || !shareOnline()) return;
  const now = Date.now(); if (on && now - lastTypeSent < 2500) return;
  lastTypeSent = on ? now : 0;
  try { chatCh.send({ type: 'broadcast', event: 'typing', payload: { from: S.me.id, on } }); } catch (e) { }
}
/* ---------- listen together ----------
   The host plays a song; people who accept hear the same song in sync and can leave any time.
   Invites travel on each person's private live channel; the session itself runs on listen-<host id>. Nothing is saved. */
const LT = { role: null, host: null, ch: null, scope: null, gid: null, to: null, n: 0, last: 0, playing: false, beat: null };
function ltReset() { if (LT.ch && sb) { try { if (LT.role === 'host') LT.ch.send({ type: 'broadcast', event: 'end', payload: {} }); sb.removeChannel(LT.ch); } catch (e) { } } clearInterval(LT.beat); Object.assign(LT, { role: null, host: null, ch: null, scope: null, gid: null, to: null, n: 0, last: 0, playing: false, beat: null }); ltPaint(); }
const ltState = () => ({ t: P.queue[P.i] || null, pos: A.currentTime || 0, playing: !A.paused });
function ltBroadcast() { if (LT.role !== 'host' || !LT.ch || !P.queue.length) return; try { LT.ch.send({ type: 'broadcast', event: 'state', payload: ltState() }); } catch (e) { } }
function ltPaint() {
  let b = $('#ltbar'); $('#app').classList.toggle('lton', !!LT.role);
  if (!LT.role) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'ltbar'; $('#app').appendChild(b); }
  b.innerHTML = LT.role === 'host'
    ? `${ic('sync')}<span>Hosting · ${LT.n ? LT.n + ' listening' : 'waiting for others'}</span><button data-a="ltend">End</button>`
    : `${ic('sync')}<span>Listening with ${esc(byU(LT.host)?.username || 'host')}</span><button data-a="ltleave">Leave</button>`;
}
function ltOpen(role, host, onState) {
  const ch = LT.ch = sb.channel('listen-' + host, { config: { private: true, presence: { key: S.me.id } } });
  if (role === 'host') ch.on('presence', { event: 'join' }, e => { if (e.key !== S.me.id) { ltBroadcast(); toast(`${byU(e.key)?.username || 'Someone'} joined`); } })
    .on('presence', { event: 'sync' }, () => { LT.n = Object.keys(ch.presenceState()).filter(k => k !== S.me.id).length; ltPaint(); });
  else ch.on('broadcast', { event: 'state' }, e => ltApply(e.payload)).on('broadcast', { event: 'end' }, () => { toast(`${byU(LT.host)?.username || 'The host'} ended the session`); ltReset(); updatePresence(); });
  ch.subscribe(async st => { if (st === 'SUBSCRIBED') { try { await ch.track({ n: S.me.username }); } catch (e) { } } });
  LT.beat = setInterval(() => { if (LT.role === 'host') ltBroadcast(); else if (LT.last && Date.now() - LT.last > 20000) { toast('The listening session ended'); ltReset(); } }, 4000);
}
async function ltHost(c) {
  if (!requireLogin('listen together') || !needOnline('listen together')) return;
  const t = byT(P.queue[P.i]);
  if (!t) return toast('Play a song first, then invite others to listen with you');
  if (LT.role === 'guest') return toast('Leave the session you are in first');
  if (c.kind === 'u' && isBlocked(c.id)) return toast('Unblock this member first');
  const fresh = LT.role !== 'host' || LT.scope !== c.kind || (c.kind === 'g' ? LT.gid !== c.id : LT.to !== c.id);
  if (LT.role !== 'host') { LT.role = 'host'; LT.host = S.me.id; ltOpen('host', S.me.id); }
  Object.assign(LT, { scope: c.kind, gid: c.kind === 'g' ? c.id : null, to: c.kind === 'u' ? c.id : null });
  const to = c.kind === 'u' ? [c.id] : gMembers(c.id).map(x => x.userId).filter(id => id !== S.me.id && !isBlocked(id));
  to.forEach(id => pushDM(id, 'lt_invite', { host: S.me.id, scope: c.kind, gid: LT.gid, t: t.id }));
  ltPaint(); updatePresence(); ltBroadcast();
  toast(c.kind === 'g' ? 'Invite sent to the group' : 'Invite sent – waiting for them to accept');
  if (fresh) { c.kind === 'g' ? sendGroup(c.id, `🎧 Started a listen-together: “${t.title}”`) : sendDM(c.id, `🎧 Invited you to listen together: “${t.title}”`); }
}
async function ltJoin(host) {
  if (!requireLogin('listen together') || !needOnline('listen together')) return;
  if (LT.role === 'host') return toast('End your own session first');
  if (LT.role === 'guest') { if (LT.host === host) return; ltReset(); }
  LT.role = 'guest'; LT.host = host; LT.last = Date.now(); ltOpen('guest', host); ltPaint();
  toast(`Listening with ${byU(host)?.username || 'host'} – tap Leave any time`);
}
async function ltApply(st) {
  if (LT.role !== 'guest' || !st || typeof st.t !== 'string') return;
  LT.last = Date.now();
  const target = (+st.pos || 0) + (st.playing ? .3 : 0), was = LT.playing; LT.playing = !!st.playing;
  try {
    if (P.queue[P.i] !== st.t || !P.queue.length) {
      if (!byT(st.t) || !playable(st.t)) return toast('You can’t play this song here');
      await playQueue([st.t], 0); if (!st.playing) A.pause();
    } else if (st.playing && !was && A.paused) A.play().catch(() => { });
    else if (!st.playing && was && !A.paused) A.pause();
    if ((st.playing && !A.paused && Math.abs(A.currentTime - target) > 2.5) || (!st.playing && Math.abs(A.currentTime - target) > 1)) A.currentTime = target;
  } catch (e) { }
}
let LTPEND = null; // invite waiting for an answer
function ltPopClose() { const o = $('#ltpop'); if (o) o.remove(); }
function ltPopup(pl) {
  const u = byU(pl.host), t = byT(pl.t), g = pl.scope === 'g' ? S.groups.find(x => x.id === pl.gid) : null;
  ltPopClose(); LTPEND = pl;
  const o = document.createElement('div'); o.id = 'ltpop';
  o.innerHTML = `<div class="ltcard" role="dialog" aria-label="Listen together invite">
    ${t ? `<img class="ltcv" src="${t.cover}" alt="">` : `<div class="ltcv ltnone">${ic('music')}</div>`}
    <h3>${esc(u?.username || 'Someone')} wants to listen together</h3>
    <p class="muted">${t ? '“' + esc(t.title) + '” · ' : ''}${g ? 'in ' + esc(g.name) : 'private invite'}</p>
    <p class="ltnote">You will hear the same song, in sync. You can leave any time.</p>
    <div class="btnrow"><button class="btn ghost" data-a="ltlater">Later</button><button class="btn" data-a="ltaccept" data-host="${pl.host}">${ic('sync')} Accept</button></div></div>`;
  $('#app').appendChild(o);
}
function onLTInvite(pl) {
  if (!pl || typeof pl.host !== 'string' || !S.me || pl.host === S.me.id || isBlocked(pl.host) || LT.role === 'host' || LT.host === pl.host) return;
  if (pl.scope === 'g' && !S.groups.some(g => g.id === pl.gid)) return;
  LTPEND = pl; chime('msg');
  if (!document.hidden) ltPopup(pl);
  else sys(byU(pl.host)?.username || 'Someone', 'invites you to listen together', () => ltPopup(pl), 'msg', { t: 'ltinvite', host: pl.host, scope: pl.scope, gid: pl.gid, tid: pl.t });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && LTPEND && !$('#ltpop') && LT.role !== 'host' && LT.host !== LTPEND.host) ltPopup(LTPEND); });
function onLTReply(pl) {
  if (!pl || pl.ok !== false || LT.role !== 'host' || typeof pl.from !== 'string') return;
  if (!(LT.scope === 'u' ? pl.from === LT.to : S.gm.some(x => x.groupId === LT.gid && x.userId === pl.from))) return;
  const n = byU(pl.from)?.username || 'Someone';
  toast(`${n}: Not now`); inapp(n, 'Not now – maybe later', null);
}

/* ---------- emojis ---------- */
const EMO_SETS = [
  ['😀', '😀😃😄😁😆😅😂🤣🥲😊😇🙂😉😌😍🥰😘😗😋😛😜🤪😎🤩🥳😏😒😞😔😟😕🙁😣😖😫😩🥺😢😭😤😠😡🤯😳🥵🥶😱😨😰😥😓🤗🤔🤭🤫😶😐😑😬🙄😯😴🤤😪😵🤐🥴🤢🤮🤧😷🤒🤕'],
  ['👍', '👍👎👌✌️🤞🤟🤘🤙👈👉👆👇✋🤚🖐️🖖👋🤝🙏👏🙌👐🤲💪🙋‍♂️🙋‍♀️🤷‍♂️🤷‍♀️🤦‍♂️🤦‍♀️🫶🫰💃🕺'],
  ['❤️', '❤️🧡💛💚💙💜🖤🤍🤎💔❣️💕💞💓💗💖💘💝💯✨🔥⭐🌟💫🎉🎊🎁🏆🥇'],
  ['🎵', '🎵🎶🎤🎧🎷🎸🎹🥁🎺🎻🪘📻💿🎼🔊🔔🎬🎮⚽🏀🏈🎯🚗✈️🏠📱💻📷'],
  ['🐶', '🐶🐱🐭🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦄🐝🦋🐢🐍🐙🐠🐬🌹🌸🌻🌴🍀🌍🌙☀️🌈🍎🍌🍉🍓🍕🍔🍟🌮🍩🍫☕🍺🥂'],
];
const segs = t => { try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map(x => x.segment); } catch (e) { return Array.from(t); } };
const bigEmo = t => { const x = String(t || '').replace(/\s/g, ''); return !!x && x.length <= 24 && /^[\p{Extended_Pictographic}‍️\u{1F3FB}-\u{1F3FF}]+$/u.test(x) && segs(x).length <= 3; };
let EMO = false, EMOTAB = 0;
const recentEmo = () => { try { return JSON.parse(ls.get('ct_emo') || '[]'); } catch (e) { return []; } };
function emoPanel() {
  if (!EMO) return '';
  const rec = recentEmo(), sets = rec.length ? [['🕘', rec.join('')], ...EMO_SETS] : EMO_SETS, tab = Math.min(EMOTAB, sets.length - 1);
  return `<div class="emopanel"><div class="emotabs">${sets.map((x, k) => `<button type="button" class="${k === tab ? 'on' : ''}" data-a="emotab" data-k="${k}">${x[0]}</button>`).join('')}</div><div class="emogrid">${segs(sets[tab][1]).map(e => `<button type="button" data-a="emoji" data-e="${e}">${e}</button>`).join('')}</div></div>`;
}
function insertEmoji(e) {
  const i = $('#dmin') || $('#gin'); if (!i || i.value.length + e.length > 1000) return;
  const a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? a;
  i.value = i.value.slice(0, a) + e + i.value.slice(b); const q = a + e.length;
  try { i.setSelectionRange(q, q); i.focus({ preventScroll: true }); } catch (x) { }
  i.dispatchEvent(new Event('input', { bubbles: true }));
  ls.set('ct_emo', JSON.stringify([e, ...recentEmo().filter(x => x !== e)].slice(0, 24)));
}
document.addEventListener('mousedown', e => { if (e.target.closest('.emopanel')) e.preventDefault(); });

/* ---------- block / unblock ---------- */
async function blockUser(id) {
  const u = byU(id); if (!requireLogin('block members') || !needOnline('block members') || isBlocked(id)) return;
  if (!await ask(`Block ${u?.username || 'this member'}? They won’t be able to message you and you won’t receive their messages. You can unblock any time.`, 'Block')) return;
  const { error } = await sb.from('blocks').insert({ blocker_id: S.me.id, blocked_id: id });
  if (error) return toast('Could not block' + (/relation|does not exist|schema cache/i.test(error.message || '') ? ' – run supabase-setup.sql' : ''));
  S.blocks.push({ id }); if (LT.role === 'host' && LT.to === id) ltReset(); render(); toast(`${u?.username || 'Member'} blocked`);
}
async function unblockUser(id) {
  if (!needOnline('unblock')) return;
  const { error } = await sb.from('blocks').delete().eq('blocker_id', S.me.id).eq('blocked_id', id);
  if (error) return toast('Could not unblock');
  S.blocks = S.blocks.filter(b => b.id !== id); closeSheet(); render(); toast('Unblocked');
}
function chatMenu(id) {
  const u = byU(id), b = isBlocked(id);
  sheet(`<div class="shead">${avatar(u, 'lg')}<div class="meta"><b>${esc(u?.username || 'Member')}</b></div></div>
    <button class="sact" data-a="openuser" data-id="${id}">${ic('user')}<span>View profile</span></button>
    <button class="sact ${b ? '' : 'danger'}" data-a="${b ? 'unblock' : 'block'}" data-id="${id}">${ic('block')}<span>${b ? 'Unblock' : 'Block'} ${esc(u?.username || '')}</span></button>`);
}

// song card shown inside a chat bubble
const songCard = id => { const t = byT(id); return t
  ? `<div class="dmsong" data-a="playshared" data-id="${t.id}"><img src="${t.cover}" alt=""><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div><span class="sp">${ic('play')}</span></div>`
  : `<div class="dmsong gone">${ic('music')}<span>This song is no longer available</span></div>`; };

/* ---------- audio player ---------- */
const A = $('#audio');
const P = { queue: [], orig: null, i: -1, url: null, played: false, retry: false };
const playable = id => byT(id) && (!offline() || S.dl.has(id));

/* player settings, remembered on this device */
const DEF = { repeat: 'off', shuffle: false, speed: 1, vol: 1, eqOn: false, eqPreset: 'Flat', eq: [0, 0, 0, 0, 0] };
let ST;
try { ST = { ...DEF, ...JSON.parse(ls.get('ct_player') || '{}') }; } catch (e) { ST = { ...DEF }; }
if (!Array.isArray(ST.eq) || ST.eq.length !== 5) ST.eq = [0, 0, 0, 0, 0];
const saveST = () => ls.set('ct_player', JSON.stringify(ST));
A.volume = Math.min(1, Math.max(0, +ST.vol || 0));
A.defaultPlaybackRate = A.playbackRate = ST.speed || 1;
let corsFailed = false;
A.crossOrigin = 'anonymous'; // lets the equalizer process the sound (needs the R2 CORS setting)

const shuf = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function playQueue(ids, i = 0) {
  const cur = ids[i]; ids = ids.filter(playable); i = ids.indexOf(cur);
  if (!ids.length) return toast('Download songs to play them offline');
  P.orig = null;
  if (ST.shuffle && ids.length > 1) { const c = ids[i < 0 ? 0 : i]; P.orig = [...ids]; ids = [c, ...shuf(ids.filter(x => x !== c))]; i = 0; }
  P.queue = ids; P.i = i < 0 ? 0 : i;
  await loadCurrent(true);
}
function setShuffle(on) {
  ST.shuffle = on; saveST();
  if (P.queue.length > 1) {
    const cur = P.queue[P.i];
    if (on) { P.orig = [...P.queue]; P.queue = [cur, ...shuf(P.queue.filter((x, k) => k !== P.i))]; P.i = 0; }
    else if (P.orig) { P.queue = P.orig.filter(x => P.queue.includes(x)); P.i = Math.max(0, P.queue.indexOf(cur)); P.orig = null; }
  }
  render();
}
function addToQueue(id, next) {
  if (!playable(id)) return;
  if (!P.queue.length) return playQueue([id], 0);
  P.queue.splice(next ? P.i + 1 : P.queue.length, 0, id);
  if (P.orig) P.orig.push(id);
  closeSheet(); render(); toast(next ? 'Playing next' : 'Added to queue');
}
function markRecent(id) { try { const r = JSON.parse(ls.get('ct_recent') || '[]').filter(x => x !== id); r.unshift(id); ls.set('ct_recent', JSON.stringify(r.slice(0, 20))); } catch (e) { } }
const recentTracks = () => { try { return JSON.parse(ls.get('ct_recent') || '[]').map(byT).filter(t => t && (!offline() || S.dl.has(t.id))); } catch (e) { return []; } };

async function loadCurrent(play) {
  const t = byT(P.queue[P.i]); if (!t) return;
  if (offline() && !S.dl.has(t.id)) return toast('Download this song to play it offline');
  P.retry = false; P.played = false;
  const rec = S.dl.has(t.id) ? await dbGet('downloads', t.id).catch(() => null) : null;
  if (P.url) { URL.revokeObjectURL(P.url); P.url = null; }
  if (corsFailed) A.removeAttribute('crossorigin'); else A.crossOrigin = 'anonymous';
  if (rec?.audio) { P.url = URL.createObjectURL(rec.audio); A.src = P.url; }
  else if (t.audioUrl) A.src = t.audioUrl;
  else return toast('Audio unavailable');
  A.defaultPlaybackRate = A.playbackRate = ST.speed || 1;
  setMedia(t);
  if (play) markRecent(t.id);
  render();
  if (play) { try { await A.play(); } catch (e) { /* needs a tap on some browsers */ } }
  syncPlay();
}
function step(d) { if (!P.queue.length) return; P.i = (P.i + d + P.queue.length) % P.queue.length; loadCurrent(true); }
function prevTrack() { if (A.currentTime > 3) { A.currentTime = 0; return; } step(-1); }
function togglePlay() { if (!P.queue.length) return; A.paused ? A.play().catch(() => { }) : A.pause(); }
function seekBy(sec) { if (!P.queue.length) return; const d = isFinite(A.duration) ? A.duration : Infinity; A.currentTime = Math.max(0, Math.min(d, A.currentTime + sec)); }
function syncPlay() { document.querySelectorAll('.pp').forEach(b => { b.innerHTML = ic(A.paused ? 'play' : 'pause'); }); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = A.paused ? 'paused' : 'playing'; }
function updateTime() {
  const d = A.duration || 0, c = A.currentTime || 0;
  const s = $('#seek'); if (s && document.activeElement !== s) s.value = d ? c / d * 1000 : 0;
  const tc = $('#tcur'); if (tc) tc.textContent = fmt(c);
  const mb = $('#mbar'); if (mb) mb.style.width = (d ? c / d * 100 : 0) + '%';
  try { if (d) navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: A.playbackRate || 1 }); } catch (e) { }
  if (SL.at && Date.now() >= SL.at) sleepNow();
}
// Background playback + lock-screen / notification-shade controls
function setMedia(t) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.genre, artwork: [{ src: t.cover, sizes: '512x512', type: 'image/jpeg' }] });
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) { } };
  h('play', () => A.play()); h('pause', () => A.pause());
  h('previoustrack', prevTrack); h('nexttrack', () => step(1));
  h('seekto', e => { A.currentTime = e.seekTime; });
  h('seekbackward', () => seekBy(-10));
  h('seekforward', () => seekBy(10));
}
A.addEventListener('seeked', () => ltBroadcast());
A.addEventListener('play', () => { updatePresence(); ltBroadcast(); syncPlay(); if (AC && AC.state === 'suspended') AC.resume(); });
A.addEventListener('pause', () => { syncPlay(); updatePresence(); ltBroadcast(); });
A.addEventListener('playing', () => { P.played = true; });
A.addEventListener('timeupdate', updateTime);
A.addEventListener('ended', () => {
  updatePresence();
  if (SL.eot) return sleepNow();
  if (ST.repeat === 'one') { A.currentTime = 0; A.play().catch(() => { }); return; }
  if (P.i < P.queue.length - 1 || (ST.repeat === 'all' && P.queue.length)) return step(1);
  A.currentTime = 0; syncPlay(); // end of the queue: stop
});
// If the song files do not allow this site (CORS), play without the equalizer instead of failing
A.addEventListener('error', () => {
  if (!P.queue.length || P.played) return;
  if (A.crossOrigin && !corsFailed) { corsFailed = true; A.removeAttribute('crossorigin'); loadCurrent(true); P.retry = true; }
  else if (P.retry) { corsFailed = false; P.retry = false; toast('Could not play this song'); }
});

/* ---------- sleep timer ---------- */
const SL = { at: 0, eot: false, min: 0 };
const sleepActive = () => SL.eot || SL.at > 0;
const fmtLeft = ms => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function setSleep(v) {
  SL.at = 0; SL.eot = false; SL.min = 0;
  if (v === 'eot') SL.eot = true; else if (v > 0) { SL.at = Date.now() + v * 60000; SL.min = v; }
  updateSleepUI();
  toast(v === 0 ? 'Sleep timer off' : v === 'eot' ? 'Music will stop after this song' : `Music will stop in ${v} minutes`);
}
function sleepNow() {
  SL.at = 0; SL.eot = false; SL.min = 0; updateSleepUI();
  if (A.paused) return;
  const v = A.volume; let k = 0; // fade out over 4 seconds, then pause
  const iv = setInterval(() => { k++; A.volume = Math.max(0, v * (1 - k / 20)); if (k >= 20) { clearInterval(iv); A.pause(); A.volume = v; } }, 200);
  toast('Sleep timer: goodnight 🌙');
}
function updateSleepUI() {
  const b = $('#sleepbtn'); if (!b) return;
  b.classList.toggle('on', sleepActive());
  b.querySelector('span').textContent = SL.eot ? 'End of song' : SL.at ? fmtLeft(Math.max(0, SL.at - Date.now())) : 'Sleep';
}
setInterval(() => { if (SL.at && Date.now() >= SL.at) sleepNow(); else updateSleepUI(); }, 1000);

/* ---------- equalizer (Web Audio) ---------- */
const EQ_BANDS = [[60, 'lowshelf'], [230, 'peaking'], [910, 'peaking'], [3600, 'peaking'], [14000, 'highshelf']];
const EQ_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'];
const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0], 'Bass boost': [7, 5, 1, 0, 0], 'Treble boost': [0, 0, 1, 5, 7], Vocal: [-2, 0, 4, 4, 1], Rock: [5, 3, -1, 3, 5],
  Pop: [-1, 3, 4, 2, -1], 'Hip-Hop': [6, 4, 0, 1, 3], Jazz: [3, 2, -2, 2, 4], Classical: [4, 2, -1, 2, 4], Electronic: [5, 3, 0, 3, 5], Acoustic: [4, 3, 2, 2, 3]
};
const fmtDb = v => (v > 0 ? '+' : '') + v + ' dB';
let AC = null, eqNodes = [], eqPre = null;
function initEQ() {
  if (AC) return true;
  if (corsFailed) return false;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return false;
    AC = new Ctx();
    let prev = eqPre = AC.createGain();
    AC.createMediaElementSource(A).connect(eqPre);
    eqNodes = EQ_BANDS.map(([f, type]) => { const n = AC.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = 1; prev.connect(n); prev = n; return n; });
    prev.connect(AC.destination);
    applyEQ(); return true;
  } catch (e) { console.warn('Equalizer unavailable', e); AC = null; return false; }
}
function applyEQ() {
  if (!AC) return;
  const g = ST.eqOn ? ST.eq : [0, 0, 0, 0, 0];
  eqNodes.forEach((n, i) => { n.gain.value = g[i]; });
  eqPre.gain.value = Math.pow(10, -(Math.max(0, ...g) * 0.6) / 20); // lower the level a little when boosting, to avoid distortion
}

/* ---------- toast + system notifications ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
/* ---- notification sound (generated with the browser's audio engine, no file needed) ---- */
let actx = null;
const soundOn = () => ls.get('ct_sound') !== '0';
function unlockSound() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { } }
['pointerdown', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, unlockSound, { passive: true }));
function chime(kind = 'note') {
  try { if (navigator.vibrate) navigator.vibrate(kind === 'msg' ? [40, 40, 40] : 50); } catch (e) { }
  if (!soundOn() || !actx || actx.state !== 'running') return;
  const notes = kind === 'msg' ? [880, 1175] : [660, 880, 1100], t0 = actx.currentTime;
  notes.forEach((f, i) => {
    const o = actx.createOscillator(), g = actx.createGain(), t = t0 + i * .13;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(.22, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .28);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + .3);
  });
}
let inappT, inappGo = null;
function inapp(title, body, go) {
  let b = $('#inapp'); if (!b) { b = document.createElement('div'); b.id = 'inapp'; b.dataset.a = 'inappgo'; $('#app').appendChild(b); }
  b.innerHTML = `<i>${ic('bell')}</i><div><b>${esc(title)}</b><span>${esc(body)}</span></div>`;
  inappGo = go || null; b.classList.add('show'); clearTimeout(inappT); inappT = setTimeout(() => b.classList.remove('show'), 5000);
}
const notifState = () => ('Notification' in window ? Notification.permission : 'unsupported');
async function showSystem(title, body, data) {
  try {
    if (notifState() !== 'granted') return;
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    const o = { body, icon: 'icon.svg', badge: 'icon.svg', tag: 'ct-' + Date.now(), vibrate: [120, 60, 120], data: data || null };
    if (reg) reg.showNotification(title, o); else new Notification(title, o);
  } catch (e) { }
}
// visible app -> sound + in-app banner; app in background / another window -> sound + system banner
async function sys(title, body, go, kind, data) {
  chime(kind);
  if (document.hidden || !document.hasFocus()) showSystem(title, body, data);
  if (!document.hidden) inapp(title, body, go);
}
function openFrom(d) {
  if (!d || !S.me) return;
  if (d.t === 'chat' && d.id) acts.openchat({ dataset: { id: d.id } });
  else if (d.t === 'group' && d.id) acts.opengroup({ dataset: { id: d.id } });
  else if (d.t === 'target' && d.id) acts.opentarget({ dataset: { type: d.type, id: d.id } });
  else if (d.t === 'page') acts.page({ dataset: { p: d.p } });
  else if (d.t === 'ltinvite' && d.host) ltPopup({ host: d.host, scope: d.scope, gid: d.gid, t: d.tid });
}
// ask for banner permission once, on the first tap after signing in (browsers require a tap)
document.addEventListener('click', () => {
  if (!S.me || notifState() !== 'default' || ls.get('ct_asked') === '1') return;
  ls.set('ct_asked', '1'); try { Notification.requestPermission().then(render).catch(() => { }); } catch (e) { }
}, true);
let SEEN = null; // ids of unread items already alerted, so nothing alerts twice
function catchUp(n) { sys('CrowdTune', `${n} new ${n > 1 ? 'notifications' : 'notification'} while you were away`, () => acts.page({ dataset: { p: 'notifs' } }), 'note', { t: 'page', p: 'notifs' }); }
function checkMissed() {
  if (!S.me) return;
  const ids = [...S.notifs.filter(n => n.userId === S.me.id && !n.read && n.type !== 'message').map(n => 'n' + n.id), ...S.msgs.filter(m => m.to === S.me.id && !m.read).map(m => 'm' + m.id)];
  if (SEEN === null) { SEEN = new Set(ids); return; }
  const fresh = ids.filter(x => !SEEN.has(x)); ids.forEach(x => SEEN.add(x));
  if (fresh.length) setTimeout(() => catchUp(fresh.length), 0);
}
function notifText(n) {
  const a = byU(n.actorId)?.username || 'Someone';
  if (n.type === 'like') return `${a} liked your ${n.targetType} “${n.label}”`;
  if (n.type === 'message') return `${a} sent you a message${n.label ? ': ' + n.label : ''}`;
  if (n.type === 'reply') return `${a} replied to your comment “${n.label}”`;
  if (n.type === 'comment') return `${a} commented on your ${n.targetType} “${n.label}”`;
  return `An admin removed your ${n.targetType}: “${n.label}”`;
}

/* ---------- routing ---------- */
const nav = { tab: 'home', stack: [], q: '', genre: '' };
const go = page => { nav.stack.push(page); render(); $('#view').scrollTop = 0; };
const back = () => { nav.stack.pop(); render(); };
const setTab = t => { nav.tab = t; nav.stack = []; render(); $('#view').scrollTop = 0; };

/* ---------- view pieces ---------- */
const avatar = (u, size = '', dot = false) => {
  const a = `<span class="av ${size}" style="--h:${hash(u?.username || '?')}">${u?.avatarUrl ? `<img src="${esc(u.avatarUrl)}" alt="">` : esc((u?.username || '?')[0].toUpperCase())}</span>`;
  return dot && u && isOnline(u.id) ? `<span class="avw">${a}<i class="dot" title="Online"></i></span>` : a;
};
const gAvatar = (g, size = 'lg') => `<span class="av gav ${size}" style="--h:${hash(g?.name || '?')}">${ic('users')}</span>`;
const ph = (title, right = '') => `<div class="ph"><button class="icbtn" data-a="back">${ic('back')}</button><h2>${esc(title)}</h2>${right}</div>`;
const empty = msg => `<div class="empty">${msg}</div>`;

function row(t, ids, i) {
  const cur = P.queue[P.i] === t.id;
  return `<div class="row ${cur ? 'cur' : ''}" data-a="play" data-ids="${ids.join(',')}" data-i="${i}"><img class="cv" src="${t.cover}" alt=""><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)}${S.dl.has(t.id) ? ' · saved offline' : ''}</small></div><span class="dur">${fmt(t.duration)}</span><button class="icbtn sm" data-a="tmenu" data-id="${t.id}" aria-label="More">${ic('more')}</button></div>`;
}
const trackList = ts => ts.length ? `<div class="list">${ts.map((t, i) => row(t, ts.map(x => x.id), i)).join('')}</div>` : empty('No songs here yet.');
const pcard = p => `<div class="pcard" data-a="openpl" data-id="${p.id}"><img src="${p.cover}" alt=""><b>${esc(p.name)}</b><small>by ${esc(byU(p.ownerId)?.username || '?')}</small></div>`;
const banner = () => offline() ? `<div class="banner">You’re in offline mode – only songs you downloaded are shown.</div>` : '';

let REPLY = null; // { type, id, parent, name }
function commentsHTML(type, id, inputId) {
  const all = S.comments.filter(c => c.targetType === type && c.targetId === id);
  const tops = all.filter(c => !c.parentId || !all.some(x => x.id === c.parentId)).sort((a, b) => a.created - b.created);
  const item = (c, isReply) => {
    const u = byU(c.userId), l = liked('comment', c.id), n = likeCount('comment', c.id), top = c.parentId || c.id;
    return `<div class="cm ${isReply ? 'rp' : ''}">${avatar(u)}<div><b>${esc(u?.username || 'deleted')}</b>${dmBtn(c.userId)} <small>${ago(c.created)}</small><p>${esc(c.text)}</p>
      <div class="cacts"><button class="clk ${l ? 'on' : ''}" data-a="like" data-type="comment" data-id="${c.id}" aria-label="Like comment">${ic('heart', l ? 'fill' : '')}<span>${n || ''}</span></button>${S.me ? `<button data-a="reply" data-type="${type}" data-tid="${id}" data-id="${c.id}" data-parent="${top}" data-name="${esc(u?.username || '')}">Reply</button>` : ''}</div></div>${S.me && (S.me.id === c.userId || isAdmin()) ? `<button class="icbtn sm danger" data-a="delcm" data-id="${c.id}" aria-label="Delete comment">${ic('trash')}</button>` : ''}</div>`;
  };
  const rp = REPLY && REPLY.type === type && REPLY.id === id ? REPLY : null;
  return `<h3 class="ch">Comments (${all.length})</h3>` +
    (tops.map(c => item(c, false) + all.filter(r => r.parentId === c.id).sort((a, b) => a.created - b.created).map(r => item(r, true)).join('')).join('') || '<p class="muted">No comments yet.</p>') +
    (S.me
      ? `${rp ? `<div class="rpbar"><span>Replying to @${esc(rp.name)}</span><button data-a="cancelreply" aria-label="Cancel reply">✕</button></div>` : ''}<form class="cform" data-form="comment" data-type="${type}" data-id="${id}"><input class="keep" id="${inputId}" name="text" placeholder="${rp ? 'Write a reply…' : 'Add a comment…'}" maxlength="500" autocomplete="off"><button class="btn sm">Post</button></form>`
      : `<button class="btn ghost block" style="margin-top:8px" data-a="login" data-msg="comment">Sign in to comment</button>`);
}

function convRows() {
  const by = {};
  S.msgs.forEach(m => { const o = m.from === S.me.id ? m.to : m.from; (by[o] = by[o] || []).push(m); });
  const dm = Object.entries(by).map(([o, ms_]) => { ms_.sort((a, b) => a.created - b.created); const last = ms_[ms_.length - 1]; return { kind: 'u', o, last, t: last.created, un: ms_.filter(m => m.to === S.me.id && !m.read).length }; });
  const gr = S.groups.map(g => { const last = gMsgs(g.id).at(-1) || null; return { kind: 'g', g, last, t: last ? last.created : g.created, un: gUnread(g.id) }; });
  return [...dm, ...gr].sort((a, b) => b.t - a.t);
}
function convList() {
  const rows = convRows();
  return `<p class="muted" style="margin-bottom:12px">Private. Only the people in a chat can read it. Photos are never stored on our servers.</p>
    ${rows.map(r => {
      const badge = r.un ? `<i class="badge" style="position:static;display:inline-block;margin-top:4px">${r.un}</i>` : '';
      if (r.kind === 'g') {
        const sn = r.last ? (r.last.from === S.me.id ? 'You' : byU(r.last.from)?.username || 'Someone') : '';
        return `<div class="nrow ${r.un ? 'unread' : ''}" data-a="opengroup" data-id="${r.g.id}">${gAvatar(r.g)}<div style="flex:1;min-width:0"><b>${esc(r.g.name)}</b><p class="cut">${r.last ? esc(sn + ': ' + msgPreview(r.last)) : 'No messages yet'}</p></div><div style="text-align:right"><small>${r.last ? ago(r.last.created) : ''}</small>${badge}</div></div>`;
      }
      const u = byU(r.o), ty = typers('u:' + r.o).length;
      return `<div class="nrow ${r.un ? 'unread' : ''}" data-a="openchat" data-id="${r.o}">${avatar(u, '', true)}<div style="flex:1;min-width:0"><b>${esc(u?.username || 'deleted')}</b>${isBlocked(r.o) ? ' <span class="blk">Blocked</span>' : ''}<p class="cut">${ty ? '<span class="ty">typing…</span>' : (r.last.from === S.me.id ? 'You: ' : '') + esc(msgPreview(r.last))}</p></div><div style="text-align:right"><small>${ago(r.last.created)}</small>${badge}</div></div>`;
    }).join('') || empty('No messages yet. Tap + to start a chat or a group.')}`;
}
function chatsPage() {
  if (!S.me) return `<h2 class="title">Chats</h2><div class="prof"><p class="muted">Sign in to send private messages to other members.</p><div class="btnrow"><button class="btn" data-a="login" data-msg="send messages">Sign in / Create account</button></div></div>`;
  return `${banner()}<div class="ph"><h2>Chats</h2><button class="icbtn" style="margin-left:auto" data-a="page" data-p="newchat" aria-label="New message">${ic('plus')}</button></div>${convList()}`;
}
// small "leave a message" icon shown next to a member's name
const dmBtn = id => S.me && id && id !== S.me.id ? `<button class="dmico" data-a="openchat" data-id="${id}" aria-label="Send a private message" title="Send a private message">${ic('comment')}</button>` : '';
const memberLine = id => { if (!isOnline(id)) return ''; const np = nowOf(id); return `<p class="cut">${np ? '🎧 ' + esc(np.title) : '<span class="onl">Online</span>'}</p>`; };
const memberList = q => {
  q = norm(q); const us = S.users.filter(u => u.id !== S.me?.id && (!q || norm(u.username).includes(q))).sort((a, b) => a.username.localeCompare(b.username)).slice(0, 60);
  return us.map(u => `<div class="nrow" data-a="openchat" data-id="${u.id}">${avatar(u, '', true)}<div style="flex:1"><b>${esc(u.username)}</b>${memberLine(u.id)}</div></div>`).join('') || empty('No members found.');
};
/* ---------- tab pages ---------- */
function homePage() {
  const me = S.me, unread = unreadCount(), lk = t => likeCount('track', t.id), rec = recentTracks().slice(0, 12), recIds = rec.map(t => t.id).join(',');
  const top = [...visibleTracks()].sort((a, b) => lk(b) - lk(a) || b.created - a.created).slice(0, 10);
  const artists = S.users.map(u => { const ts = S.tracks.filter(t => t.ownerId === u.id); return { u, ts, likes: ts.reduce((a, t) => a + lk(t), 0) }; })
    .filter(x => x.ts.length).sort((a, b) => b.likes - a.likes).slice(0, 8);
  return `${banner()}<header class="top">${me ? avatar(me, 'lg') : '<img class="lgi" src="icon.svg" alt="">'}
    <div class="hello"><small>${me ? 'Good to see you,' : 'Welcome to CrowdTune'}</small><b>${me ? esc(me.username) : 'Listening as guest'}</b></div>
    ${me ? `<button class="icbtn badge-wrap" data-a="page" data-p="notifs" aria-label="Notifications">${ic('bell')}${unread ? `<i class="badge">${unread}</i>` : ''}</button><button class="icbtn" data-a="page" data-p="likes" aria-label="Liked">${ic('heart')}</button>` : `<button class="btn sm" data-a="login">Sign in</button>`}</header>
    <p class="kicker">Your music . Your flow</p><h1 class="hero">Listen to what moves you</h1>
    <button class="searchbar" data-a="gosearch">${ic('search')}<span>Search music, artists, playlists...</span></button>
    ${rec.length ? `<div class="sec"><h3>Recently played</h3></div><div class="hscroll">${rec.map((t, k) => `<div class="pcard" data-a="play" data-ids="${recIds}" data-i="${k}"><img src="${t.cover}" alt=""><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div>`).join('')}</div>` : ''}
    <div class="sec"><h3>Trending Artists</h3></div>
    <div class="hscroll">${artists.map(({ u, ts, likes }) => `<div class="acard" data-a="openuser" data-id="${u.id}"><img src="${ts[0].cover}" alt=""><div class="shade"></div><b>${esc(u.username)}</b><small>${ts.length} track${ts.length > 1 ? 's' : ''} · ${likes} like${likes === 1 ? '' : 's'}</small><span class="pill">View</span></div>`).join('') || empty('No artists yet.')}</div>
    <div class="sec"><h3>Top Tracks</h3>${top.length ? `<button class="btn sm ghost" data-a="shuffleall" data-ids="${top.map(t => t.id).join(',')}">${ic('shuffle')} Shuffle</button>` : ''}</div>${trackList(top)}`;
}

function searchResults() {
  const q = nav.q.trim().toLowerCase(), g = nav.genre;
  let ts = visibleTracks();
  if (g) ts = ts.filter(t => t.genre === g);
  if (q) ts = ts.filter(t => [t.title, t.artist, t.genre].some(x => x.toLowerCase().includes(q)));
  const pls = g ? [] : S.playlists.filter(p => !q || p.name.toLowerCase().includes(q));
  const us = (g || !q) ? [] : S.users.filter(u => u.username.toLowerCase().includes(q));
  return (us.length ? `<div class="sec"><h3>People</h3></div><div class="list">${us.map(u => `<div class="row" data-a="openuser" data-id="${u.id}">${avatar(u, 'lg')}<div class="meta"><b>${esc(u.username)}</b><small>${S.tracks.filter(t => t.ownerId === u.id).length} uploads</small></div></div>`).join('')}</div>` : '') +
    (pls.length ? `<div class="sec"><h3>Playlists</h3></div><div class="hscroll">${pls.map(pcard).join('')}</div>` : '') +
    `<div class="sec"><h3>Songs</h3></div>${trackList(ts)}`;
}
function searchPage() {
  return `${banner()}<h2 class="title">Search</h2><div class="searchbar">${ic('search')}<input id="q" class="keep" placeholder="Search music, artists, playlists..." value="${esc(nav.q)}" autocomplete="off"></div>
    <div class="chips">${GENRES.map(g => `<button class="chip ${nav.genre === g ? 'on' : ''}" data-a="genre" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div><div id="sres">${searchResults()}</div>`;
}

function discoverPage() {
  return `${banner()}<h2 class="title">Discover</h2><p class="muted">Explore new music and more</p>
    <button class="searchbar" data-a="gosearch">${ic('search')}<span>Search music, artists, podcasts...</span></button>
    <div class="box"><div class="sec"><h3>Daily Mix</h3><small>Community playlists</small></div>
    <div class="hscroll"><div class="pcard new" data-a="newpl">${ic('plus')}<br>New<br>playlist</div>${S.playlists.map(pcard).join('')}</div></div>
    <div class="sec"><h3>New Releases</h3></div>${trackList(visibleTracks().slice(0, 15))}`;
}

function profilePage() {
  const me = S.me;
  if (!me) return `<div class="prof"><img class="lgi" style="width:96px;height:96px;border-radius:28px" src="icon.svg" alt=""><h2>Hi, guest</h2><p class="muted">You can listen to everything. Create a free account to upload music, build playlists, like and comment.</p><div class="btnrow"><button class="btn" data-a="login">Sign in / Create account</button></div></div>
    <div class="menu"><button class="mi" data-a="offline"><span style="flex:1">Offline mode</span><span class="switch ${ls.get('ct_offline') === '1' ? 'on' : ''}"></span></button></div>`;
  const mine = S.tracks.filter(t => t.ownerId === me.id), myp = S.playlists.filter(p => p.ownerId === me.id);
  const got = S.likes.filter(l => (l.targetType === 'track' ? byT(l.targetId)?.ownerId : byP(l.targetId)?.ownerId) === me.id).length;
  const myLikes = S.likes.filter(l => l.userId === me.id && l.targetType === 'track').length, un = unreadCount();
  const item = (icn, label, sub, p, extra = '') => `<button class="mi" data-a="page" data-p="${p}">${ic(icn)}<div class="meta"><b>${label}</b><small>${sub}</small></div>${extra}${ic('chev', 'chev')}</button>`;
  return `<header class="top"><span style="flex:1"></span><button class="icbtn badge-wrap" data-a="page" data-p="messages" aria-label="Messages">${ic('comment')}${dmUnread() ? `<i class="badge">${dmUnread()}</i>` : ''}</button><button class="icbtn badge-wrap" style="margin-left:8px" data-a="page" data-p="notifs">${ic('bell')}${un ? `<i class="badge">${un}</i>` : ''}</button></header>
    <div class="prof">${avatar(me, 'xl')}<h2>${esc(me.username)}</h2><small>@${esc(me.username)}</small><span class="tag mem">Member</span><button class="btn ghost sm" style="margin-top:10px" data-a="editprofile">${ic('image')} ${me.avatarUrl ? 'Change photo' : 'Add profile photo'}</button></div>
    <div class="stats"><div class="stat"><b>${mine.length}</b><small>Uploads</small></div><div class="stat"><b>${myp.length}</b><small>Playlists</small></div><div class="stat"><b>${got}</b><small>Likes received</small></div></div>
    <div class="btnrow" style="margin:0 0 16px"><button class="btn" data-a="upload">${ic('upload')} Upload music</button><button class="btn ghost" data-a="newpl">${ic('plus')} New playlist</button></div>
    <div class="menu">
      ${item('download', 'Downloads', `${S.dl.size} songs`, 'downloads')}
      ${item('heart', 'Liked Songs', `${myLikes} songs`, 'likes')}
      ${item('music', 'My uploads', `${mine.length} songs`, 'uploads')}
      ${item('list', 'My playlists', `${myp.length} playlists`, 'myplaylists')}
      ${item('comment', 'Messages', dmUnread() ? `${dmUnread()} unread` : 'Private chats and groups', 'messages')}
      ${item('bell', 'Notifications', un ? `${un} new` : 'All caught up', 'notifs')}
      ${item('block', 'Blocked members', S.blocks.length ? `${S.blocks.length} blocked` : 'Nobody blocked', 'blocked')}
      ${isAdmin() ? item('eq', 'Moderation', 'Remove songs, playlists and comments', 'admin') : ''}
      ${notifState() !== 'unsupported' ? `<button class="mi" data-a="notifperm">${ic('bell')}<div class="meta"><b>Banner notifications</b><small>${{ granted: 'On – you get banners when the app is in the background', default: 'Tap to turn on', denied: 'Blocked – allow notifications for this site in your browser settings' }[notifState()]}</small></div><span class="switch ${notifState() === 'granted' ? 'on' : ''}"></span></button>` : ''}
      <button class="mi" data-a="sound">${ic('bell')}<div class="meta"><b>Notification sound</b><small>Sound for messages, likes and comments</small></div><span class="switch ${soundOn() ? 'on' : ''}"></span></button>
      <button class="mi" data-a="ponline">${ic('wifi')}<div class="meta"><b>Online status &amp; typing</b><small>Let others see when you are online or typing</small></div><span class="switch ${shareOnline() ? 'on' : ''}"></span></button>
      <button class="mi" data-a="plisten">${ic('headphones')}<div class="meta"><b>Share what I’m listening to</b><small>Show the song you are playing next to your name</small></div><span class="switch ${shareListening() ? 'on' : ''}"></span></button>
      <button class="mi" data-a="offline">${ic('wifi')}<div class="meta"><b>Offline mode</b><small>Only play downloaded songs</small></div><span class="switch ${ls.get('ct_offline') === '1' ? 'on' : ''}"></span></button>
      ${deferredInstall ? `<button class="mi" data-a="install">${ic('install')}<div class="meta"><b>Install CrowdTune</b><small>Add to your home screen</small></div></button>` : ''}
      <button class="mi danger" data-a="logout">${ic('logout')}<b>Sign out</b></button>
    </div>`;
}

/* ---------- sub pages ---------- */
const pages = {
  playlist({ id }) {
    const p = byP(id); if (!p) return ph('Playlist') + empty('This playlist was removed.');
    const ts = p.trackIds.map(byT).filter(t => t && (!offline() || S.dl.has(t.id)));
    const o = byU(p.ownerId), mine = S.me?.id === p.ownerId, l = liked('playlist', p.id);
    return `${ph('Playlist')}${banner()}<div class="hero-pl"><img src="${p.cover}" alt=""><h2>${esc(p.name)}</h2><small>by <a data-a="openuser" data-id="${p.ownerId}" style="text-decoration:underline">${esc(o?.username || '?')}</a>${dmBtn(p.ownerId)} · ${ts.length} songs</small>
      <div class="btnrow"><button class="btn" data-a="playall" data-ids="${ts.map(t => t.id).join(',')}">${ic('play')} Play</button>
      <button class="btn ghost ${l ? 'on' : ''}" data-a="like" data-type="playlist" data-id="${p.id}">${ic('heart', l ? 'fill' : '')} ${likeCount('playlist', p.id)}</button>
      ${mine ? `<button class="btn ghost" data-a="editpl" data-id="${p.id}">Edit</button>` : ''}
      ${mine || isAdmin() ? `<button class="btn ghost" style="color:#ff7b8c" data-a="delpl" data-id="${p.id}">${ic('trash')}</button>` : ''}</div></div>
      ${trackList(ts)}${commentsHTML('playlist', p.id, 'pcin')}`;
  },
  user({ id }) {
    const u = byU(id); if (!u) return ph('Profile') + empty('User not found.');
    const ts = S.tracks.filter(t => t.ownerId === id && (!offline() || S.dl.has(t.id))), pls = S.playlists.filter(p => p.ownerId === id);
    return `${ph(u.username)}<div class="prof">${avatar(u, 'xl')}<h2>${esc(u.username)}</h2>${S.me && S.me.id !== id ? `<button class="btn sm" style="margin-top:10px" data-a="openchat" data-id="${id}">${ic('comment')} Message</button>` : ''}</div>
      <div class="sec"><h3>Uploads</h3></div>${trackList(ts)}${pls.length ? `<div class="sec"><h3>Playlists</h3></div><div class="hscroll">${pls.map(pcard).join('')}</div>` : ''}`;
  },
  messages() {
    if (!S.me) return ph('Messages') + empty('Sign in to message members.');
    return `${ph('Messages', `<button class="icbtn" style="margin-left:auto" data-a="page" data-p="newchat" aria-label="New message">${ic('plus')}</button>`)}${convList()}`;
  },
  newchat() {
    return `${ph('New message')}<button class="mi newgrp" data-a="newgroup">${ic('users')}<div class="meta"><b>New group</b><small>Chat with several members at once</small></div>${ic('chev', 'chev')}</button>
      <div class="searchbar" style="margin-bottom:14px">${ic('search')}<input id="mq" class="keep" placeholder="Find a member…" autocomplete="off"></div><div id="mres">${memberList('')}</div>`;
  },
  chat({ id }) {
    const u = byU(id); if (!S.me) return ph('Chat') + empty('Sign in to message members.');
    const ms_ = dmChat(S.me.id, id), lastSeen = [...ms_].reverse().find(m => m.from === S.me.id && m.read)?.id;
    const bub = m => {
      const mine = m.from === S.me.id;
      const img = m.hasImg ? (IMG[m.id] ? `<img class="dmimg" src="${IMG[m.id]}" alt="Photo" data-a="viewimg" data-id="${m.id}">` : `<button class="dmreq" data-a="reqimg" data-id="${m.id}" data-with="${id}">${ic('image')}<span>Photo isn’t on this device – tap to request</span></button>`) : '';
      const tk = mine ? `<span class="tick ${m.read ? 'seen' : ''}" title="${m.read ? 'Seen' : 'Sent'}">${ic(m.read ? 'dtick' : 'tick')}</span>${m.id === lastSeen ? ' Seen' + (m.readAt ? ' ' + ago(m.readAt) : '') : ''}` : '';
      return `<div class="dmb ${mine ? 'me' : ''}">${img}${m.trackId ? songCard(m.trackId) : ''}${m.text ? `<p class="${bigEmo(m.text) ? 'big' : ''}">${esc(m.text)}</p>` : ''}<small>${ago(m.created)} ${tk}</small></div>`;
    };
    const t = typingLabel('u:' + id);
    return `<div class="ph chath"><button class="icbtn" data-a="back" aria-label="Back">${ic('back')}</button><button class="chtop" data-a="openuser" data-id="${id}">${avatar(u, '', true)}<span class="cht"><h2>${esc(u?.username || 'Chat')}</h2><small id="cstatus">${dmStatus(id)}</small></span></button><button class="icbtn ${LT.role === 'host' && LT.to === id ? 'on' : ''}" data-a="ltstart" aria-label="Listen together" title="Listen together">${ic('sync')}</button><button class="icbtn" data-a="chatmenu" data-id="${id}" aria-label="More">${ic('more')}</button></div>
      <p class="muted dmnote">Photos in this chat are never saved on our servers – they only live on your two devices.</p>
      <div class="dmlist">${ms_.map(bub).join('') || '<p class="muted" style="text-align:center;margin:30px 0">Say hi 👋</p>'}<div id="typing" class="tyrow ${t ? 'show' : ''}"><span class="dots"><i></i><i></i><i></i></span><small>${esc(t)}</small></div></div>
      ${DMURL ? `<div class="rpbar"><img src="${DMURL}" alt="" class="dmthumb"><span>Photo ready to send</span><button data-a="clearimg" aria-label="Remove photo">✕</button></div>` : ''}
      ${isBlocked(id) ? `<div class="blockbar"><span>You blocked ${esc(u?.username || 'this member')}.</span><button class="btn sm" data-a="unblock" data-id="${id}">Unblock</button></div>` : `<div class="dmfoot">${emoPanel()}<form class="cform dmbar" data-form="dm" data-to="${id}"><label class="icbtn" aria-label="Attach photo">${ic('image')}<input type="file" name="dmimg" accept="image/*" hidden></label><button type="button" class="icbtn" data-a="sharenow" aria-label="Share the song I’m listening to" title="Share the song I’m listening to">${ic('headphones')}</button><button type="button" class="icbtn" data-a="emojis" aria-label="Emojis">${ic('smile')}</button><input class="keep" id="dmin" name="dm" placeholder="Message…" maxlength="1000" autocomplete="off"><button class="btn sm" aria-label="Send">${ic('send')}</button></form></div>`}`;
  },
  group({ id }) {
    if (!S.me) return ph('Group') + empty('Sign in to chat.');
    const g = S.groups.find(x => x.id === id); if (!g) return ph('Group') + empty('This group no longer exists, or you left it.');
    const ms_ = gMsgs(id), total = gMembers(id).length - 1, lastMine = [...ms_].reverse().find(m => m.from === S.me.id)?.id;
    const bub = m => {
      const mine = m.from === S.me.id, u = byU(m.from);
      let tk = '';
      if (mine) { const n = gSeen(m).length; tk = `<span class="tick ${n ? 'seen' : ''}" title="${n ? 'Seen by ' + n : 'Sent'}">${ic(n ? 'dtick' : 'tick')}</span>${m.id === lastMine && n ? (n >= total ? ' Seen by all' : ` Seen by ${n}`) : ''}`; }
      return `<div class="dmb ${mine ? 'me' : ''}">${mine ? '' : `<b class="who" style="--h:${hash(u?.username || '?')}">${esc(u?.username || 'deleted')}</b>`}${m.trackId ? songCard(m.trackId) : ''}${m.text ? `<p class="${bigEmo(m.text) ? 'big' : ''}">${esc(m.text)}</p>` : ''}<small>${ago(m.created)} ${tk}</small></div>`;
    };
    const t = typingLabel('g:' + id);
    return `<div class="ph chath"><button class="icbtn" data-a="back" aria-label="Back">${ic('back')}</button><button class="chtop" data-a="groupinfo" data-id="${id}">${gAvatar(g)}<span class="cht"><h2>${esc(g.name)}</h2><small id="cstatus">${groupStatus(id)}</small></span></button><button class="icbtn ${LT.role === 'host' && LT.gid === id ? 'on' : ''}" data-a="ltstart" aria-label="Listen together" title="Listen together">${ic('sync')}</button></div>
      <div class="dmlist">${ms_.map(bub).join('') || '<p class="muted" style="text-align:center;margin:30px 0">Say hi to the group 👋</p>'}<div id="typing" class="tyrow ${t ? 'show' : ''}"><span class="dots"><i></i><i></i><i></i></span><small>${esc(t)}</small></div></div>
      <div class="dmfoot">${emoPanel()}<form class="cform dmbar" data-form="gmsg" data-id="${id}"><button type="button" class="icbtn" data-a="sharenow" aria-label="Share the song I’m listening to" title="Share the song I’m listening to">${ic('headphones')}</button><button type="button" class="icbtn" data-a="emojis" aria-label="Emojis">${ic('smile')}</button><input class="keep" id="gin" name="gm" placeholder="Message the group…" maxlength="1000" autocomplete="off"><button class="btn sm" aria-label="Send">${ic('send')}</button></form></div>`;
  },
  groupinfo({ id }) {
    const g = S.groups.find(x => x.id === id); if (!S.me || !g) return ph('Group') + empty('This group no longer exists, or you left it.');
    const mem = gMembers(id).map(x => byU(x.userId)).filter(Boolean).sort((a, b) => (isOnline(b.id) - isOnline(a.id)) || a.username.localeCompare(b.username));
    return `${ph('Group info')}<div class="prof">${gAvatar(g, 'xl')}<h2>${esc(g.name)}</h2><small>${mem.length} members · created by ${esc(byU(g.ownerId)?.username || 'someone')}</small>
      <div class="btnrow"><button class="btn sm" data-a="addmembers" data-id="${id}">${ic('plus')} Add members</button><button class="btn ghost sm" style="color:#ff7b8c" data-a="leavegroup" data-id="${id}">Leave</button>${g.ownerId === S.me.id ? `<button class="btn ghost sm" style="color:#ff7b8c" data-a="delgroup" data-id="${id}">${ic('trash')} Delete</button>` : ''}</div></div>
      <div class="sec"><h3>Members</h3></div>${mem.map(u => `<div class="nrow" data-a="${u.id === S.me.id ? 'noop' : 'openchat'}" data-id="${u.id}">${avatar(u, '', true)}<div style="flex:1"><b>${esc(u.username)}${u.id === S.me.id ? ' (you)' : ''}${u.id === g.ownerId ? ' · creator' : ''}</b>${memberLine(u.id)}</div></div>`).join('')}`;
  },
  blocked() {
    const us = S.blocks.map(b => byU(b.id)).filter(Boolean);
    return `${ph('Blocked members')}<p class="muted" style="margin-bottom:12px">Blocked members can’t message you, and you won’t receive their messages. Groups are not affected.</p>${us.map(u => `<div class="nrow">${avatar(u)}<div style="flex:1;align-self:center"><b>${esc(u.username)}</b></div><button class="btn ghost sm" data-a="unblock" data-id="${u.id}">Unblock</button></div>`).join('') || empty('You haven’t blocked anyone.')}`;
  },
  likes() {
    const ts = S.likes.filter(l => l.userId === S.me?.id && l.targetType === 'track').map(l => byT(l.targetId)).filter(t => t && (!offline() || S.dl.has(t.id)));
    const pls = S.likes.filter(l => l.userId === S.me?.id && l.targetType === 'playlist').map(l => byP(l.targetId)).filter(Boolean);
    return `${ph('Liked Songs')}${trackList(ts)}${pls.length ? `<div class="sec"><h3>Liked playlists</h3></div><div class="hscroll">${pls.map(pcard).join('')}</div>` : ''}`;
  },
  downloads() {
    const ts = S.tracks.filter(t => S.dl.has(t.id));
    return `${ph('Downloads')}<p class="muted" style="margin-bottom:14px">These songs play without an internet connection.</p>${trackList(ts)}`;
  },
  uploads() { return `${ph('My uploads', `<button class="icbtn" data-a="upload">${ic('plus')}</button>`)}${trackList(S.tracks.filter(t => t.ownerId === S.me?.id))}`; },
  myplaylists() { const m = S.playlists.filter(p => p.ownerId === S.me?.id); return `${ph('My playlists', `<button class="icbtn" data-a="newpl">${ic('plus')}</button>`)}${m.length ? `<div class="hscroll" style="flex-wrap:wrap;overflow:visible">${m.map(pcard).join('')}</div>` : empty('No playlists yet.')}`; },
  notifs() {
    const ns = S.notifs.filter(n => n.userId === S.me?.id).sort((a, b) => b.created - a.created);
    return `${ph('Notifications')}${ns.map(n => {
      const a = byU(n.actorId);
      return `<div class="nrow ${n.read ? '' : 'unread'}" data-a="opentarget" data-type="${n.targetType}" data-id="${n.targetId}">${n.type === 'removed' ? `<span class="av" style="--h:0">${ic('shield')}</span>` : avatar(a)}<div style="flex:1"><p>${esc(notifText(n))}</p><small>${ago(n.created)}</small></div></div>`;
    }).join('') || empty('No notifications yet. You’ll see likes and comments on your music here.')}`;
  },
  admin() {
    if (!isAdmin()) return ph('Admin') + empty('Admins only.');
    return `${ph('Admin panel')}<p class="muted">Remove any song, playlist or comment that breaks the community rules.</p>
      <div class="sec"><h3>Songs (${S.tracks.length})</h3></div>${S.tracks.map(t => `<div class="arow"><img class="cv sm" src="${t.cover}" alt=""><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)} · @${esc(byU(t.ownerId)?.username || '?')}</small></div><button class="icbtn sm danger" data-a="deltrack" data-id="${t.id}">${ic('trash')}</button></div>`).join('') || empty('No songs.')}
      <div class="sec"><h3>Playlists (${S.playlists.length})</h3></div>${S.playlists.map(p => `<div class="arow"><img class="cv sm" src="${p.cover}" alt=""><div class="meta"><b>${esc(p.name)}</b><small>@${esc(byU(p.ownerId)?.username || '?')} · ${p.trackIds.length} songs</small></div><button class="icbtn sm danger" data-a="delpl" data-id="${p.id}">${ic('trash')}</button></div>`).join('') || empty('No playlists.')}
      <div class="sec"><h3>Comments (${S.comments.length})</h3></div>${[...S.comments].sort((a, b) => b.created - a.created).map(c => `<div class="arow"><div class="meta"><b>@${esc(byU(c.userId)?.username || '?')} on “${esc(targetName(c.targetType, c.targetId))}”</b><small>${esc(c.text)}</small></div><button class="icbtn sm danger" data-a="delcm" data-id="${c.id}">${ic('trash')}</button></div>`).join('') || empty('No comments.')}`;
  }
};

/* ---------- render ---------- */
const NAVI = { home: 'home', search: 'search', discover: 'discover', chats: 'comment', profile: 'user' };
function render() {
  const v = $('#view'), top = v.scrollTop;
  const keep = {}; document.querySelectorAll('.keep').forEach(el => { keep[el.id] = { v: el.value, f: document.activeElement === el }; });
  const page = nav.stack[nav.stack.length - 1];
  v.innerHTML = page ? (pages[page.name] ? pages[page.name](page) : '') : ({ home: homePage, search: searchPage, discover: discoverPage, chats: chatsPage, profile: profilePage }[nav.tab])();
  v.scrollTop = top;
  $('#app').classList.toggle('chatmode', page?.name === 'chat' || page?.name === 'group');
  if (nav.dmBottom && (page?.name === 'chat' || page?.name === 'group')) { v.scrollTop = v.scrollHeight; nav.dmBottom = false; }
  document.querySelectorAll('#nav button').forEach(b => { b.classList.toggle('on', b.dataset.t === nav.tab); const n = !S.me ? 0 : b.dataset.t === 'profile' ? unreadCount() : b.dataset.t === 'chats' ? dmUnread() : 0; b.innerHTML = ic(NAVI[b.dataset.t]) + (n ? `<i class="badge">${n > 9 ? '9+' : n}</i>` : ''); });
  for (const id in keep) { const el = document.getElementById(id); if (el) { el.value = keep[id].v; if (keep[id].f) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { } } } }
  renderMini(); renderFull(); syncChatChannel();
}
function renderMini() {
  const t = byT(P.queue[P.i]), m = $('#mini');
  if (!t) { m.innerHTML = ''; m.style.display = 'none'; return; }
  m.style.display = 'flex';
  m.innerHTML = `<div class="mbar"><i id="mbar"></i></div><img src="${t.cover}" data-a="openfull" alt=""><div class="meta" data-a="openfull"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div><button class="pp" data-a="pp" aria-label="Play or pause">${ic(A.paused ? 'play' : 'pause')}</button><button class="icbtn" data-a="next" aria-label="Next">${ic('next')}</button>`;
  updateTime();
}
function renderFull() {
  const f = $('#full'), t = byT(P.queue[P.i]);
  if (!t) { f.innerHTML = ''; f.classList.remove('open'); return; }
  const keep = $('#cin'), kv = keep?.value, kf = keep && document.activeElement === keep;
  const o = byU(t.ownerId), l = liked('track', t.id), d = S.dl.has(t.id), cc = S.comments.filter(c => c.targetType === 'track' && c.targetId === t.id).length;
  f.innerHTML = `<div class="fp-head"><button class="icbtn" data-a="closefull" aria-label="Close">${ic('chev')}</button><b>Now Playing</b><button class="icbtn" data-a="tmenu" data-id="${t.id}">${ic('more')}</button></div>
    <img class="fp-cover" src="${t.cover}" alt=""><div class="fp-meta"><h2>${esc(t.title)}</h2><p>${esc(t.artist)} · ${esc(t.genre)}</p><small>Uploaded by ${o ? '@' + esc(o.username) : 'someone'}</small>${o ? dmBtn(o.id) : ''}</div>
    <input type="range" id="seek" min="0" max="1000" value="0"><div class="times"><span id="tcur">0:00</span><span>${fmt(t.duration)}</span></div>
    <div class="ctrls"><button class="icbtn ${ST.shuffle ? 'on' : ''}" data-a="shuffle" aria-label="Shuffle">${ic('shuffle')}</button><button class="icbtn lg" data-a="prev" aria-label="Previous">${ic('prev')}</button><button class="pp big" data-a="pp" aria-label="Play or pause">${ic(A.paused ? 'play' : 'pause')}</button><button class="icbtn lg" data-a="next" aria-label="Next">${ic('next')}</button><button class="icbtn ${ST.repeat !== 'off' ? 'on' : ''}" data-a="repeat" aria-label="Repeat: ${ST.repeat}">${ic(ST.repeat === 'one' ? 'repeat1' : 'repeat')}</button></div>
    <div class="tools"><button data-a="back10">${ic('rew')}<span>−10s</span></button><button data-a="playback"><b class="spd">${ST.speed}×</b><span>Speed</span></button><button id="sleepbtn" data-a="sleepsheet">${ic('moon')}<span>Sleep</span></button><button class="${ST.eqOn ? 'on' : ''}" data-a="eq">${ic('eq')}<span>Equalizer</span></button><button data-a="queue">${ic('queue')}<span>Queue</span></button><button data-a="fwd10">${ic('fwd')}<span>+10s</span></button></div>
    <div class="acts"><button class="${l ? 'on' : ''}" data-a="like" data-type="track" data-id="${t.id}">${ic('heart', l ? 'fill' : '')}<span>${likeCount('track', t.id)}</span></button>
    <button data-a="scrollcm">${ic('comment')}<span>${cc}</span></button><button data-a="addpl" data-id="${t.id}">${ic('list')}<span>Playlist</span></button>
    <button class="${d ? 'on' : ''}" data-a="dl" data-id="${t.id}">${ic(d ? 'check' : 'download')}<span>${d ? 'Saved' : 'Offline'}</span></button><button data-a="sendsong" data-id="${t.id}">${ic('send')}<span>Send</span></button><button data-a="share" data-id="${t.id}">${ic('share')}<span>Link</span></button></div>
    <section id="fcm">${commentsHTML('track', t.id, 'cin')}</section>`;
  if (keep) { const n = $('#cin'); if (n) { n.value = kv; if (kf) n.focus(); } }
  updateTime(); updateSleepUI();
}
const openFull = () => { if (P.queue.length) $('#full').classList.add('open'); };
const closeFull = () => $('#full').classList.remove('open');

/* ---------- sheets ---------- */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const sheet = html => { const s = $('#sheet'); s.innerHTML = `<div class="sbg" data-a="closeSheet"></div><div class="scard">${html}</div>`; s.classList.add('open'); };
let askRes = null;
const closeSheet = () => { const s = $('#sheet'); s.classList.remove('open'); s.innerHTML = ''; if (askRes) { const r = askRes; askRes = null; r(false); } };
const ask = (msg, label = 'Remove') => new Promise(res => {
  sheet(`<h2>Are you sure?</h2><p class="muted">${esc(msg)}</p><div class="btnrow" style="margin-top:18px"><button class="btn ghost" data-a="askno">Cancel</button><button class="btn" data-a="askyes">${esc(label)}</button></div>`);
  askRes = res;
});
let authMsg = '';
function requireLogin(what) { if (S.me) return true; authMsg = `Sign in to ${what}.`; authSheet('login'); return false; }

function authSheet(mode = 'login') {
  sheet(`<div class="sh-logo"><img src="icon.svg" alt=""></div><h2 style="text-align:center">${mode === 'login' ? 'Welcome back' : 'Join CrowdTune'}</h2>
    <p class="muted" style="text-align:center">${esc(authMsg || 'Sign in to upload, like, comment and build playlists.')}</p>
    <div class="seg"><button class="${mode === 'login' ? 'on' : ''}" data-a="authmode" data-m="login">Sign in</button><button class="${mode === 'register' ? 'on' : ''}" data-a="authmode" data-m="register">Create account</button></div>
    <form data-form="auth" data-mode="${mode}">
    ${mode === 'register' ? '<input name="username" placeholder="Username (3–20 letters, numbers, _)" required maxlength="20" autocomplete="username">' : ''}
    <input name="email" type="email" placeholder="Email" required autocomplete="email">
    <input name="password" type="password" placeholder="Password (min 6 characters)" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}">
    <button class="btn block" type="submit">${mode === 'login' ? 'Sign in' : 'Create account'}</button></form>`);
}

const GEN_OPTS = g => GENRES.map(x => `<option ${x === g ? 'selected' : ''}>${esc(x)}</option>`).join('');
const MAX_UP = 20, MAX_MB = 30;
let UP = [];
const mbs = n => (n / 1048576).toFixed(1) + ' MB';
function uploadSheet() {
  if (!requireLogin('upload music')) return;
  if (offline()) return toast('Go online to upload music');
  UP = [];
  sheet(`<h2>Upload music</h2><form data-form="upload">
    <label class="drop"><input type="file" name="audio" accept=".mp3,audio/mpeg" multiple hidden><span id="aname">${ic('music')} Choose up to ${MAX_UP} MP3 files</span></label>
    <div id="ulist" class="ulist"></div>
    <input name="artist" placeholder="Artist" value="${esc(S.me.username)}" required maxlength="60">
    <select name="genre">${GEN_OPTS('Pop')}</select>
    <label class="cover-pick"><img id="prev" src="${S.me.avatarUrl || DEFAULT_COVER}" alt=""><span>Cover art (optional) – if empty, your profile photo is used</span><input type="file" name="cover" accept="image/*" data-preview hidden></label>
    <button class="btn block" type="submit" id="ubtn">Upload</button></form>`);
}
function addUploadFiles(files) {
  let skipped = 0;
  for (const f of files) {
    if (UP.length >= MAX_UP || !f.size || f.size > MAX_MB * 1048576 || (!/\.mp3$/i.test(f.name) && f.type !== 'audio/mpeg')) { skipped++; continue; }
    UP.push({ file: f, title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'Untitled', st: 'wait', msg: '' });
  }
  if (skipped) toast(`${skipped} file${skipped > 1 ? 's' : ''} skipped (MP3 only, up to ${MAX_MB} MB each, ${MAX_UP} per upload)`);
  renderUList();
}
function renderUList() {
  const l = $('#ulist'); if (!l) return;
  l.innerHTML = UP.map((u, k) => `<div class="urow"><span class="ust ${u.st}">${u.st === 'done' ? ic('check') : u.st === 'busy' ? '…' : u.st === 'err' ? '!' : k + 1}</span><div class="ubody"><input class="ut" data-k="${k}" value="${esc(u.title)}" maxlength="80" aria-label="Song name" ${u.st === 'busy' || u.st === 'done' ? 'disabled' : ''}><small>${mbs(u.file.size)}${u.msg ? ' · ' + esc(u.msg) : ''}</small></div>${u.st === 'wait' || u.st === 'err' ? `<button type="button" class="icbtn sm" data-a="urm" data-k="${k}" aria-label="Remove">${ic('trash')}</button>` : ''}</div>`).join('');
  const n = $('#aname'); if (n) n.innerHTML = UP.length ? `${ic('music')} ${UP.length} song${UP.length > 1 ? 's' : ''} selected – tap to add more` : `${ic('music')} Choose up to ${MAX_UP} MP3 files`;
}
function playlistSheet(id, pre) {
  if (!requireLogin('create playlists')) return;
  const p = id ? byP(id) : null, sel = new Set(p?.trackIds || (pre ? [pre] : []));
  sheet(`<h2>${p ? 'Edit playlist' : 'New playlist'}</h2><form data-form="playlist" data-id="${id || ''}">
    <input name="name" placeholder="Playlist name" required maxlength="60" value="${esc(p?.name || '')}">
    <label class="cover-pick"><img id="prev" src="${p?.cover || DEFAULT_COVER}" alt=""><span>Cover art (optional)</span><input type="file" name="cover" accept="image/*" data-preview hidden></label>
    <p class="lbl">Add songs</p><div class="checks">${S.tracks.map(t => `<label class="chk"><input type="checkbox" name="t" value="${t.id}" ${sel.has(t.id) ? 'checked' : ''}><img class="cv sm" src="${t.cover}" alt=""><span><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span></label>`).join('') || '<p class="muted">No songs yet.</p>'}</div>
    <button class="btn block" type="submit">Save playlist</button></form>`);
}
function playbackSheet() {
  sheet(`<h2>Playback</h2><p class="lbl" style="margin-top:12px">Speed</p>
    <div class="chips" style="margin:10px -20px 16px;padding:0 20px">${SPEEDS.map(v => `<button class="chip ${ST.speed === v ? 'on' : ''}" data-a="speed" data-s="${v}">${v}×</button>`).join('')}</div>
    <p class="lbl">Volume</p><div class="volrow">${ic('volume')}<input type="range" id="vol" min="0" max="100" value="${Math.round(A.volume * 100)}" aria-label="Volume"></div>
    <small>On phones you can also use the volume buttons.</small>`);
}
function sleepSheet() {
  const opts = [['Off', 0], ['5 minutes', 5], ['10 minutes', 10], ['15 minutes', 15], ['30 minutes', 30], ['45 minutes', 45], ['1 hour', 60], ['End of this song', 'eot']];
  const cur = v => v === 0 ? !sleepActive() : v === 'eot' ? SL.eot : SL.min === v;
  sheet(`<h2>Sleep timer</h2><p class="muted" style="margin-bottom:8px">The music fades out and stops.</p>${opts.map(([l, v]) => `<button class="sact ${cur(v) ? 'on' : ''}" data-a="sleep" data-v="${v}"><span style="flex:1">${l}</span>${cur(v) ? ic('check') : ''}</button>`).join('')}`);
}
function eqSheet() {
  sheet(`<div style="display:flex;align-items:center;justify-content:space-between"><h2>Equalizer</h2><button class="switch ${ST.eqOn ? 'on' : ''}" data-a="eqtoggle" aria-label="Equalizer on or off"></button></div>
    ${corsFailed ? '<p class="muted">The equalizer is unavailable: the song storage must allow this website (R2 CORS setting).</p>' : ''}
    <div class="chips" style="margin:12px -20px 6px;padding:0 20px">${Object.keys(EQ_PRESETS).map(n => `<button class="chip ${ST.eqPreset === n ? 'on' : ''}" data-a="eqpreset" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    <div class="eq">${EQ_LABELS.map((l, i) => `<div class="eqb"><small id="eqv${i}">${fmtDb(ST.eq[i])}</small><input type="range" class="eqr" data-eq="${i}" min="-12" max="12" step="1" value="${ST.eq[i]}" aria-label="${l}"><small>${l}</small></div>`).join('')}</div>`);
}
function queueSheet() {
  if (!P.queue.length) return toast('Nothing in the queue yet');
  const rows = P.queue.map((id, k) => { const t = byT(id); if (!t) return ''; return `<div class="sact qrow ${k === P.i ? 'on' : ''}" data-a="qplay" data-i="${k}"><img class="cv sm" src="${t.cover}" alt=""><div class="meta" style="flex:1"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div>${k === P.i ? ic('play') : `<button class="icbtn sm" data-a="qdel" data-i="${k}" aria-label="Remove from queue">${ic('trash')}</button>`}</div>`; }).join('');
  sheet(`<h2>Queue</h2><p class="muted" style="margin-bottom:6px">${P.queue.length} song${P.queue.length > 1 ? 's' : ''}${ST.shuffle ? ' · shuffled' : ''}${ST.repeat !== 'off' ? ' · repeat ' + ST.repeat : ''}</p>${rows}`);
}
let SENDT = null;
function sendTargets() {
  const out = [], seen = new Set();
  const add = x => { const k = x.k + x.id; if (!seen.has(k)) { seen.add(k); out.push(x); } };
  convRows().forEach(r => add(r.kind === 'g' ? { k: 'g', id: r.g.id, name: r.g.name } : { k: 'u', id: r.o, name: byU(r.o)?.username || 'deleted' }));
  S.groups.forEach(g => add({ k: 'g', id: g.id, name: g.name }));
  S.users.filter(u => u.id !== S.me.id).sort((a, b) => a.username.localeCompare(b.username)).forEach(u => add({ k: 'u', id: u.id, name: u.username }));
  return out;
}
function sendList(q) {
  q = norm(q);
  return sendTargets().filter(x => !q || norm(x.name).includes(q)).slice(0, 40).map(x =>
    `<button class="sact" data-a="sendto" data-k="${x.k}" data-id="${x.id}">${x.k === 'g' ? gAvatar({ name: x.name }, '') : avatar(byU(x.id), '', true)}<span style="flex:1;min-width:0"><b>${esc(x.name)}</b><small style="display:block">${x.k === 'g' ? 'Group' : 'Private chat'}</small></span>${ic('send')}</button>`).join('') || '<p class="muted" style="margin:10px 0">No chats or members found.</p>';
}
function sendSheet(tid) {
  if (!requireLogin('send songs')) return;
  if (offline()) return toast('Go online to send songs');
  const t = byT(tid); if (!t) return; SENDT = tid;
  sheet(`<div class="shead"><img src="${t.cover}" alt=""><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div></div>
    <div class="searchbar" style="margin:0 0 6px;height:46px">${ic('search')}<input id="sq" placeholder="Search a chat, group or member…" autocomplete="off"></div>
    <div class="sendlist" id="sendlist">${sendList('')}</div>`);
}
function groupSheet() {
  if (!requireLogin('create groups')) return;
  const us = S.users.filter(u => u.id !== S.me.id).sort((a, b) => a.username.localeCompare(b.username));
  sheet(`<h2>New group</h2><form data-form="group"><input name="name" placeholder="Group name" required maxlength="60">
    <p class="lbl">Add members</p><div class="checks">${us.map(u => `<label class="chk"><input type="checkbox" name="m" value="${u.id}">${avatar(u, '', true)}<span><b>${esc(u.username)}</b></span></label>`).join('') || '<p class="muted">No other members yet.</p>'}</div>
    <button class="btn block" type="submit">Create group</button></form>`);
}
function addMembersSheet(gid) {
  const have = new Set(gMembers(gid).map(x => x.userId)), us = S.users.filter(u => !have.has(u.id)).sort((a, b) => a.username.localeCompare(b.username));
  sheet(`<h2>Add members</h2><form data-form="gadd" data-id="${gid}"><div class="checks">${us.map(u => `<label class="chk"><input type="checkbox" name="m" value="${u.id}">${avatar(u, '', true)}<span><b>${esc(u.username)}</b></span></label>`).join('') || '<p class="muted">Everyone is already in this group.</p>'}</div>
    ${us.length ? '<button class="btn block" type="submit">Add to group</button>' : ''}</form>`);
}
async function shareTrack(id) {
  const t = byT(id); if (!t) return;
  const url = `${location.origin}${location.pathname}?t=${t.id}`;
  try { if (navigator.share) { await navigator.share({ title: t.title, text: `Listen to “${t.title}” by ${t.artist} on CrowdTune`, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link', url); }
}
function addPlSheet(tid) {
  if (!requireLogin('add songs to playlists')) return;
  const mine = S.playlists.filter(p => p.ownerId === S.me.id);
  sheet(`<h2>Add to playlist</h2>${mine.map(p => { const has = p.trackIds.includes(tid); return `<button class="sact ${has ? 'on' : ''}" data-a="pltoggle" data-p="${p.id}" data-t="${tid}"><img class="cv sm" src="${p.cover}" alt=""><span style="flex:1"><b>${esc(p.name)}</b></span>${has ? ic('check') : ic('plus')}</button>`; }).join('') || '<p class="muted" style="margin:10px 0">You have no playlists yet.</p>'}
    <button class="btn block" style="margin-top:14px" data-a="newplwith" data-t="${tid}">${ic('plus')} New playlist</button>`);
}
function trackMenu(id) {
  const t = byT(id); if (!t) return;
  const l = liked('track', id), d = S.dl.has(id), canDel = S.me && (isAdmin() || S.me.id === t.ownerId);
  sheet(`<div class="shead"><img src="${t.cover}" alt=""><div class="meta"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div></div>
    <button class="sact ${l ? 'on' : ''}" data-a="like" data-type="track" data-id="${id}">${ic('heart', l ? 'fill' : '')}<span>${l ? 'Unlike' : 'Like'} · ${likeCount('track', id)}</span></button>
    <button class="sact" data-a="commentsfor" data-id="${id}">${ic('comment')}<span>Comments</span></button>
    <button class="sact" data-a="addpl" data-id="${id}">${ic('list')}<span>Add to playlist</span></button>
    <button class="sact" data-a="playnext" data-id="${id}">${ic('queue')}<span>Play next</span></button>
    <button class="sact" data-a="qadd" data-id="${id}">${ic('plus')}<span>Add to queue</span></button>
    <button class="sact" data-a="sendsong" data-id="${id}">${ic('send')}<span>Send in a chat</span></button>
    <button class="sact" data-a="share" data-id="${id}">${ic('share')}<span>Share link</span></button>
    <button class="sact" data-a="dl" data-id="${id}">${ic(d ? 'check' : 'download')}<span>${d ? 'Remove download' : 'Download for offline'}</span></button>
    <button class="sact" data-a="openuser" data-id="${t.ownerId}">${ic('user')}<span>View uploader</span></button>
    ${canDel ? `<button class="sact danger" data-a="deltrack" data-id="${id}">${ic('trash')}<span>${isAdmin() && S.me.id !== t.ownerId ? 'Take down (admin)' : 'Delete my upload'}</span></button>` : ''}`);
}

/* ---------- mutations ---------- */
const needOnline = what => { if (offline()) { toast(`Go online to ${what}`); return false; } return true; };
async function toggleLike(type, id) {
  if (!requireLogin('like music') || !needOnline('like music')) return;
  const mine = S.likes.find(l => l.userId === S.me.id && l.targetType === type && l.targetId === id);
  if (mine) {
    const { error } = await sb.from('likes').delete().eq('user_id', S.me.id).eq('target_type', type).eq('target_id', id);
    if (error) return toast('Could not remove your like');
    S.likes = S.likes.filter(l => l !== mine);
  } else {
    const { error } = await sb.from('likes').insert({ user_id: S.me.id, target_type: type, target_id: id });
    if (error) return toast('Could not like this');
    S.likes.push({ id: `${S.me.id}:${type}:${id}`, userId: S.me.id, targetType: type, targetId: id });
  }
  render();
  if ($('#sheet').classList.contains('open') && !$('#sheet form')) trackMenu(id);
}
async function addComment(type, id, text) {
  if (!requireLogin('comment') || !needOnline('comment')) return;
  text = text.trim().slice(0, 500); if (!text) return;
  const rp = REPLY && REPLY.type === type && REPLY.id === id ? REPLY : null;
  const { data, error } = await sb.from('comments').insert({ target_type: type, target_id: id, user_id: S.me.id, text, parent_id: rp ? rp.parent : null }).select().single();
  if (error) return toast('Could not post your comment');
  S.comments.push(mapC(data)); REPLY = null;
  document.querySelectorAll('input[name=text].keep').forEach(i => { i.value = ''; });
  render();
}
async function toggleDownload(id) {
  if (!requireLogin('download songs for offline')) return;
  const t = byT(id); if (!t) return;
  if (S.dl.has(id)) { await dbDel('downloads', id); toast('Removed from downloads'); }
  else {
    if (!needOnline('download songs')) return;
    toast('Downloading…');
    try {
      const r = await fetch(t.audioUrl); if (!r.ok) throw new Error('bad response');
      await dbPut('downloads', { id, audio: await r.blob() });
      toast('Saved for offline listening');
    } catch (e) { return toast('Download failed – try again'); }
  }
  S.dl = new Set((await dbAll('downloads')).map(x => x.id));
  render();
  if ($('#sheet').classList.contains('open') && !$('#sheet form')) trackMenu(id);
}
const coverInUse = (key, exceptTrack, exceptPl) => !!key && (S.tracks.some(x => x.id !== exceptTrack && x.coverKey === key) || S.playlists.some(p => p.id !== exceptPl && p.coverKey === key));
async function deleteTrack(id) {
  const t = byT(id); if (!t || !S.me || !(isAdmin() || S.me.id === t.ownerId)) return;
  if (!await ask(`Remove “${t.title}”? This can’t be undone.`)) return;
  if (!needOnline('remove songs')) return;
  const { data, error } = await sb.from('tracks').delete().eq('id', id).select('id');
  if (error || !data?.length) return toast('Could not remove the song');
  removeFile(t.audioKey); if (!coverInUse(t.coverKey, id)) removeFile(t.coverKey);
  await dbDel('downloads', id).catch(() => { });
  const cur = P.queue[P.i];
  if (cur === id) { A.pause(); A.removeAttribute('src'); P.queue = []; P.i = -1; closeFull(); } else { P.queue = P.queue.filter(x => x !== id); if (P.orig) P.orig = P.orig.filter(x => x !== id); P.i = P.queue.indexOf(cur); }
  closeSheet(); await refresh(); toast('Song removed');
}
async function deletePlaylist(id) {
  const p = byP(id); if (!p || !S.me || !(isAdmin() || S.me.id === p.ownerId)) return;
  if (!await ask(`Remove playlist “${p.name}”?`)) return;
  if (!needOnline('remove playlists')) return;
  const { data, error } = await sb.from('playlists').delete().eq('id', id).select('id');
  if (error || !data?.length) return toast('Could not remove the playlist');
  if (!coverInUse(p.coverKey, null, id)) removeFile(p.coverKey);
  if (nav.stack.at(-1)?.name === 'playlist') nav.stack.pop();
  await refresh(); toast('Playlist removed');
}
async function deleteComment(id) {
  const c = S.comments.find(x => x.id === id); if (!c || !S.me || !(isAdmin() || S.me.id === c.userId)) return;
  if (!await ask('Remove this comment?')) return;
  if (!needOnline('remove comments')) return;
  const { data, error } = await sb.from('comments').delete().eq('id', id).select('id');
  if (error || !data?.length) return toast('Could not remove the comment');
  S.comments = S.comments.filter(x => x.id !== id && x.parentId !== id);
  S.likes = S.likes.filter(l => !(l.targetType === 'comment' && l.targetId === id));
  render(); toast('Comment removed');
}

/* ---------- forms ---------- */
const forms = {
  async auth(f, fd) {
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => { }); } catch (e) { }
    if (!sb) return toast('Could not reach the server – check your connection and reload');
    if (!needOnline('sign in')) return;
    const mode = f.dataset.mode, email = fd.get('email').trim().toLowerCase(), pw = fd.get('password');
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      if (mode === 'login') {
        const { data, error } = await sb.auth.signInWithPassword({ email, password: pw });
        if (error) return toast(/confirm/i.test(error.message) ? 'Confirm your email first, then sign in' : 'Wrong email or password');
        return await startSession(data.session);
      }
      const name = fd.get('username').trim();
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(name)) return toast('Username: 3–20 letters, numbers or _');
      const { data: free } = await sb.rpc('username_available', { name });
      if (free === false) return toast('That username is taken');
      const { data, error } = await sb.auth.signUp({ email, password: pw, options: { data: { username: name } } });
      if (error) return toast(/registered|already/i.test(error.message) ? 'That email is already registered' : error.message);
      if (!data.session) { closeSheet(); return toast('Check your email to confirm your account, then sign in'); }
      return await startSession(data.session);
    } finally { btn.disabled = false; }
  },
  async upload(f, fd) {
    if (!needOnline('upload music')) return;
    const todo = UP.filter(u => u.st === 'wait' || u.st === 'err');
    if (!todo.length) return toast('Choose at least one MP3 file');
    if (todo.some(u => !u.title.trim())) return toast('Every song needs a name');
    const artist = fd.get('artist').trim(), genre = fd.get('genre'), cf = fd.get('cover');
    const btn = $('#ubtn'); btn.disabled = true; btn.textContent = 'Uploading…';
    let shared = null; // one cover file shared by all songs of this upload
    try { if (cf && cf.size) { const url = await fileToCover(cf); if (url) shared = await uploadFile('cover', await dataUrlToBlob(url)); } }
    catch (e) { btn.disabled = false; btn.textContent = 'Upload'; return toast(e.message || 'Cover upload failed'); }
    const queue = [...todo], total = todo.length; let done = 0; const seen = new Set();
    const worker = async () => {
      while (queue.length) {
        const u = queue.shift(); u.st = 'busy'; u.msg = 'uploading…'; renderUList(); btn.textContent = `Uploading… ${done}/${total}`;
        let a = null;
        try {
          const h = await audioHash(u.file), dup = dupOf(h, u.title, artist);
          if (dup) throw new Error(`Already on CrowdTune (“${dup.title}”)`);
          if ((h && seen.has(h)) || seen.has('t:' + norm(u.title) + '|' + norm(artist))) throw new Error('Duplicate in this upload');
          if (h) seen.add(h); seen.add('t:' + norm(u.title) + '|' + norm(artist));
          const duration = await getDur(u.file);
          a = await uploadFile('audio', u.file);
          const { error } = await sb.from('tracks').insert({ owner_id: S.me.id, title: u.title.trim(), artist, genre, audio_key: a.key, audio_url: a.url, cover_key: shared?.key || null, cover_url: shared?.url || null, duration, audio_hash: h });
          if (error) throw (error.code === '23505' ? new Error('Already on CrowdTune') : error);
          u.st = 'done'; u.msg = ''; done++;
        } catch (e) { removeFile(a?.key); u.st = 'err'; u.msg = e.message || 'failed'; }
        renderUList(); btn.textContent = `Uploading… ${done}/${total}`;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const failed = total - done;
    if (shared && !done) removeFile(shared.key);
    if (done) await refresh();
    if (!failed) { closeSheet(); toast(`${done} song${done > 1 ? 's' : ''} uploaded – live now`); }
    else { btn.disabled = false; btn.textContent = 'Retry failed'; toast(`${done} uploaded, ${failed} failed`); }
  },
  async playlist(f, fd) {
    if (!needOnline('save playlists')) return;
    const id = f.dataset.id, name = fd.get('name').trim(), sel = fd.getAll('t'), cf = fd.get('cover');
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    const rows = (pid, ids, from) => ids.map((t, i) => ({ playlist_id: pid, track_id: t, position: from + i }));
    let up = null;
    try {
      const cover = cf && cf.size ? await fileToCover(cf) : null;
      if (id) {
        const p = byP(id); if (!p || p.ownerId !== S.me.id) { btn.disabled = false; return; }
        const patch = { name };
        if (cover) { up = await uploadFile('cover', await dataUrlToBlob(cover)); patch.cover_key = up.key; patch.cover_url = up.url; }
        const { error } = await sb.from('playlists').update(patch).eq('id', id); if (error) throw error;
        if (up) removeFile(p.coverKey);
        const drop = p.trackIds.filter(x => !sel.includes(x)), add = sel.filter(x => !p.trackIds.includes(x));
        if (drop.length) { const { error: e2 } = await sb.from('playlist_tracks').delete().eq('playlist_id', id).in('track_id', drop); if (e2) throw e2; }
        if (add.length) { const { error: e3 } = await sb.from('playlist_tracks').insert(rows(id, add, p.trackIds.length - drop.length)); if (e3) throw e3; }
      } else {
        if (cover) up = await uploadFile('cover', await dataUrlToBlob(cover));
        const { data, error } = await sb.from('playlists').insert({ owner_id: S.me.id, name, cover_key: up?.key || null, cover_url: up?.url || null }).select().single(); if (error) throw error;
        if (sel.length) { const { error: e4 } = await sb.from('playlist_tracks').insert(rows(data.id, sel, 0)); if (e4) throw e4; }
      }
      closeSheet(); await refresh(); toast('Playlist saved');
    } catch (e) { toast(e.message || 'Could not save the playlist'); btn.disabled = false; }
  },
  async avatar(f, fd) {
    if (!needOnline('update your photo')) return;
    const cf = fd.get('photo'); if (!cf || !cf.size) return toast('Choose a photo first');
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const url = await fileToCover(cf); if (!url) throw new Error('Could not read that image');
      const up = await uploadFile('cover', await dataUrlToBlob(url)), old = S.me.avatarKey;
      const { error } = await sb.from('profiles').update({ avatar_url: up.url, avatar_key: up.key }).eq('id', S.me.id);
      if (error) { removeFile(up.key); throw error; }
      removeFile(old); closeSheet(); await refresh(); toast('Profile photo updated');
    } catch (e) { toast(e.message || 'Could not save your photo'); btn.disabled = false; }
  },
  dm(f, fd) { return sendDM(f.dataset.to, fd.get('dm')); },
  gmsg(f, fd) { return sendGroup(f.dataset.id, fd.get('gm')); },
  async group(f, fd) {
    if (!needOnline('create a group')) return;
    const name = fd.get('name').trim(); if (!name) return;
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    const { data, error } = await sb.rpc('create_group', { gname: name, members: fd.getAll('m') });
    if (error || !data) { btn.disabled = false; return toast('Could not create the group' + (/function|schema cache/i.test(error?.message || '') ? ' – run supabase-setup.sql' : '')); }
    await refresh(); closeSheet(); acts.opengroup({ dataset: { id: data } });
  },
  async gadd(f, fd) {
    if (!needOnline('add members')) return;
    const ids = fd.getAll('m'); if (!ids.length) return toast('Choose at least one member');
    const { error } = await sb.rpc('add_group_members', { gid: f.dataset.id, members: ids });
    if (error) return toast('Could not add members');
    closeSheet(); await refresh(); toast('Members added');
  },
  comment(f, fd) { return addComment(f.dataset.type, f.dataset.id, fd.get('text')); }
};
async function startSession(session) {
  await onAuth(session);
  closeSheet();
  if (S.me) toast(`Welcome, ${S.me.username}`);
}

/* ---------- events ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
const acts = {
  tab: el => { clearDMFile(); EMO = false; setTab(el.dataset.t); },
  back: () => { clearDMFile(); EMO = false; back(); },
  gosearch: () => { setTab('search'); setTimeout(() => $('#q')?.focus(), 60); },
  genre: el => { nav.genre = nav.genre === el.dataset.g ? '' : el.dataset.g; render(); },
  play: el => {
    const ids = el.dataset.ids.split(','), i = +el.dataset.i;
    if (P.queue[P.i] === ids[i] && !A.paused) return togglePlay();
    if (P.queue[P.i] === ids[i]) return togglePlay();
    playQueue(ids, i);
  },
  playall: el => { const ids = el.dataset.ids.split(',').filter(Boolean); if (ids.length) playQueue(ids, 0); else toast('Nothing to play'); },
  pp: togglePlay, next: () => step(1), prev: prevTrack,
  openfull: openFull, closefull: closeFull,
  scrollcm: () => $('#fcm')?.scrollIntoView({ behavior: 'smooth' }),
  commentsfor: el => { closeSheet(); const id = el.dataset.id; if (P.queue[P.i] !== id) playQueue([id], 0).then(openFull); else openFull(); },
  tmenu: el => trackMenu(el.dataset.id),
  like: el => toggleLike(el.dataset.type, el.dataset.id),
  dl: el => toggleDownload(el.dataset.id),
  addpl: el => addPlSheet(el.dataset.id),
  pltoggle: async el => {
    const p = byP(el.dataset.p), t = el.dataset.t; if (!p || p.ownerId !== S.me?.id) return;
    if (!needOnline('edit playlists')) return;
    const has = p.trackIds.includes(t);
    const { error } = has ? await sb.from('playlist_tracks').delete().eq('playlist_id', p.id).eq('track_id', t)
      : await sb.from('playlist_tracks').insert({ playlist_id: p.id, track_id: t, position: p.trackIds.length });
    if (error) return toast('Could not update the playlist');
    p.trackIds = has ? p.trackIds.filter(x => x !== t) : [...p.trackIds, t];
    render(); addPlSheet(t);
  },
  newpl: () => playlistSheet(),
  newplwith: el => playlistSheet(null, el.dataset.t),
  editpl: el => playlistSheet(el.dataset.id),
  openpl: el => { closeSheet(); closeFull(); go({ name: 'playlist', id: el.dataset.id }); },
  openuser: el => { closeSheet(); closeFull(); go({ name: 'user', id: el.dataset.id }); },
  opentarget: async el => {
    if (el.dataset.type === 'user') return acts.openchat(el);
    if (el.dataset.type === 'playlist') { if (byP(el.dataset.id)) go({ name: 'playlist', id: el.dataset.id }); else toast('That playlist was removed'); }
    else if (el.dataset.type === 'comment') { const c = S.comments.find(x => x.id === el.dataset.id); if (!c) return toast('That comment was removed'); c.targetType === 'playlist' ? go({ name: 'playlist', id: c.targetId }) : (byT(c.targetId) && (await playQueue([c.targetId], 0), openFull())); }
    else if (byT(el.dataset.id)) { await playQueue([el.dataset.id], 0); openFull(); }
    else toast('That item was removed');
  },
  page: async el => {
    closeSheet(); go({ name: el.dataset.p });
    if (el.dataset.p === 'notifs' && S.me) {
      const un = S.notifs.filter(n => n.userId === S.me.id && !n.read);
      if (un.length && !offline()) {
        const { error } = await sb.from('notifications').update({ read: true }).in('id', un.map(n => n.id));
        if (!error) un.forEach(n => { n.read = true; });
      }
      // keep the "unread" highlight on screen for this visit; badges clear on next render
      setTimeout(() => { render(); }, 0);
    }
  },
  upload: uploadSheet,
  editprofile: () => sheet(`<h2>Profile photo</h2><form data-form="avatar"><label class="cover-pick"><img id="prev" src="${S.me.avatarUrl || DEFAULT_COVER}" alt=""><span>Choose a photo (optional). It becomes the cover of your songs that have no cover.</span><input type="file" name="photo" accept="image/*" data-preview hidden></label><button class="btn block" type="submit">Save photo</button>${S.me.avatarUrl ? `<button type="button" class="btn ghost block" style="margin-top:8px;color:#ff7b8c" data-a="rmavatar">Remove photo</button>` : ''}</form>`),
  rmavatar: async () => {
    if (!needOnline('remove your photo')) return;
    const old = S.me.avatarKey;
    const { error } = await sb.from('profiles').update({ avatar_url: null, avatar_key: null }).eq('id', S.me.id);
    if (error) return toast('Could not remove your photo');
    removeFile(old); closeSheet(); await refresh(); toast('Profile photo removed');
  },
  reply: el => {
    REPLY = { type: el.dataset.type, id: el.dataset.tid, parent: el.dataset.parent, name: el.dataset.name };
    render();
    const ins = document.querySelectorAll(`.cform[data-type="${REPLY.type}"][data-id="${REPLY.id}"] input`), inp = ins[ins.length - 1];
    if (inp) { if (el.dataset.parent !== el.dataset.id && !inp.value) inp.value = '@' + REPLY.name + ' '; inp.focus(); }
  },
  cancelreply: () => { REPLY = null; render(); },
  noop: () => { },
  ltstart: () => { const c = currentChat(); if (c) ltHost(c); },
  ltjoin: el => ltJoin(el.dataset.host),
  ltaccept: el => { ltPopClose(); LTPEND = null; ltJoin(el.dataset.host); pushDM(el.dataset.host, 'lt_reply', { from: S.me.id, ok: true }); },
  ltlater: () => {
    const pl = LTPEND; ltPopClose(); LTPEND = null; if (!pl) return;
    pushDM(pl.host, 'lt_reply', { from: S.me.id, ok: false });
    if (pl.scope === 'u' && !isBlocked(pl.host)) sendDM(pl.host, '⏳ Not now – maybe later');
    toast('Host told “Not now” – you can still join from the chat while it is live');
  },
  ltleave: () => { ltReset(); toast('You left the session'); },
  ltend: () => { ltReset(); updatePresence(); toast('Session ended'); },
  chatmenu: el => chatMenu(el.dataset.id),
  block: el => blockUser(el.dataset.id),
  unblock: el => unblockUser(el.dataset.id),
  emojis: () => { EMO = !EMO; render(); },
  emotab: el => { EMOTAB = +el.dataset.k; render(); },
  emoji: el => insertEmoji(el.dataset.e),
  newgroup: groupSheet,
  opengroup: async el => {
    if (!requireLogin('chat')) return;
    const id = el.dataset.id; clearDMFile(); closeSheet(); closeFull();
    const pg = nav.stack[nav.stack.length - 1];
    if (pg?.name === 'newchat') nav.stack.pop();
    EMO = false; nav.stack.push({ name: 'group', id }); nav.dmBottom = true; render();
    await markGroupRead(id); render();
  },
  groupinfo: el => go({ name: 'groupinfo', id: el.dataset.id }),
  addmembers: el => addMembersSheet(el.dataset.id),
  leavegroup: async el => {
    const g = S.groups.find(x => x.id === el.dataset.id); if (!g || !needOnline('leave the group')) return;
    if (!await ask(`Leave “${g.name}”? You will stop receiving its messages.`, 'Leave')) return;
    const { error } = await sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', S.me.id);
    if (error) return toast('Could not leave the group');
    nav.stack = nav.stack.filter(x => x.name !== 'group' && x.name !== 'groupinfo'); await refresh(); toast('You left the group');
  },
  delgroup: async el => {
    const g = S.groups.find(x => x.id === el.dataset.id); if (!g || g.ownerId !== S.me?.id || !needOnline('delete the group')) return;
    if (!await ask(`Delete “${g.name}” for everyone? All its messages will be lost.`, 'Delete')) return;
    const { data, error } = await sb.from('groups').delete().eq('id', g.id).select('id');
    if (error || !data?.length) return toast('Could not delete the group');
    nav.stack = nav.stack.filter(x => x.name !== 'group' && x.name !== 'groupinfo'); await refresh(); toast('Group deleted');
  },
  sendsong: el => sendSheet(el.dataset.id),
  sendto: async el => {
    const k = el.dataset.k, id = el.dataset.id, t = byT(SENDT); if (!t) return;
    const name = k === 'g' ? S.groups.find(g => g.id === id)?.name : byU(id)?.username;
    closeSheet();
    const ok = k === 'g' ? await sendGroup(id, '', t.id) : await sendDM(id, '', t.id);
    if (ok) toast(`Sent “${t.title}” to ${name || 'chat'}`);
  },
  sharenow: async () => {
    const c = currentChat(), t = byT(P.queue[P.i]);
    if (!c) return;
    if (!t) return toast('Play a song first, then tap here to share it');
    const ok = c.kind === 'g' ? await sendGroup(c.id, '', t.id) : await sendDM(c.id, '', t.id);
    if (ok) toast(`Shared “${t.title}”`);
  },
  playshared: el => { const id = el.dataset.id; if (!byT(id)) return toast('That song is no longer available'); if (P.queue[P.i] === id) togglePlay(); else playQueue([id], 0); },
  ponline: () => { ls.set('ct_p_online', shareOnline() ? '0' : '1'); updatePresence(); render(); toast(shareOnline() ? 'Others can see when you are online' : 'You now appear offline and your typing is hidden'); },
  plisten: () => { ls.set('ct_p_listen', shareListening() ? '0' : '1'); updatePresence(); render(); toast(shareListening() ? 'Others can see what you listen to' : 'What you listen to is now hidden'); },
  openchat: async el => {
    if (!requireLogin('send messages')) return;
    const id = el.dataset.id; clearDMFile(); closeSheet(); closeFull();
    const pg = nav.stack[nav.stack.length - 1];
    if (pg?.name === 'newchat') nav.stack.pop();
    EMO = false; nav.stack.push({ name: 'chat', id }); nav.dmBottom = true; render();
    await markRead(id); askImages(id); render();
  },
  viewimg: el => { if (IMG[el.dataset.id]) sheet(`<img src="${IMG[el.dataset.id]}" alt="Photo" style="width:100%;border-radius:14px;display:block">`); },
  reqimg: el => { ASKED.delete(el.dataset.id); askImages(el.dataset.with); toast('Requested – it arrives when they’re online'); },
  clearimg: () => { clearDMFile(); render(); },
  login: el => { authMsg = el.dataset.msg ? `Sign in to ${el.dataset.msg}.` : ''; authSheet('login'); },
  authmode: el => authSheet(el.dataset.m),
  logout: async () => { try { await sb.auth.signOut(); } catch (e) { } try { for (const x of await dbAll('dmimg')) await dbDel('dmimg', x.id); } catch (e) { } for (const k in IMG) delete IMG[k]; clearDMFile(); await onAuth(null); nav.stack = []; render(); toast('Signed out'); },
  offline: () => { ls.set('ct_offline', ls.get('ct_offline') === '1' ? '0' : '1'); render(); toast(offline() ? 'Offline mode on' : 'Offline mode off'); },
  install: async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); },
  deltrack: el => deleteTrack(el.dataset.id),
  delpl: el => deletePlaylist(el.dataset.id),
  delcm: el => deleteComment(el.dataset.id),
  askyes: () => { const r = askRes; askRes = null; closeSheet(); r?.(true); },
  askno: () => closeSheet(),
  urm: el => { UP.splice(+el.dataset.k, 1); renderUList(); },
  shuffle: () => { setShuffle(!ST.shuffle); toast(ST.shuffle ? 'Shuffle on' : 'Shuffle off'); },
  repeat: () => { ST.repeat = { off: 'all', all: 'one', one: 'off' }[ST.repeat] || 'off'; saveST(); render(); toast({ off: 'Repeat off', all: 'Repeat all', one: 'Repeat this song' }[ST.repeat]); },
  back10: () => seekBy(-10), fwd10: () => seekBy(10),
  playback: playbackSheet, sleepsheet: sleepSheet, eq: eqSheet, queue: queueSheet,
  speed: el => { ST.speed = +el.dataset.s; A.defaultPlaybackRate = A.playbackRate = ST.speed; saveST(); playbackSheet(); render(); },
  sleep: el => { setSleep(el.dataset.v === 'eot' ? 'eot' : +el.dataset.v); closeSheet(); },
  eqtoggle: () => {
    if (!ST.eqOn && !initEQ()) return toast('Equalizer unavailable on this connection');
    ST.eqOn = !ST.eqOn; applyEQ(); saveST(); render(); eqSheet();
  },
  eqpreset: el => {
    if (!initEQ()) return toast('Equalizer unavailable on this connection');
    ST.eq = [...EQ_PRESETS[el.dataset.n]]; ST.eqPreset = el.dataset.n; ST.eqOn = true; applyEQ(); saveST(); render(); eqSheet();
  },
  qplay: el => { P.i = +el.dataset.i; closeSheet(); loadCurrent(true); },
  qdel: el => { const k = +el.dataset.i, id = P.queue[k]; P.queue.splice(k, 1); if (k < P.i) P.i--; if (P.orig) P.orig = P.orig.filter(x => x !== id); render(); queueSheet(); },
  playnext: el => addToQueue(el.dataset.id, true),
  qadd: el => addToQueue(el.dataset.id, false),
  share: el => shareTrack(el.dataset.id),
  shuffleall: el => { const ids = el.dataset.ids.split(',').filter(Boolean); if (!ids.length) return; ST.shuffle = true; saveST(); playQueue(ids, Math.floor(Math.random() * ids.length)); },
  sound: () => { ls.set('ct_sound', soundOn() ? '0' : '1'); unlockSound(); if (soundOn()) chime('note'); render(); toast(soundOn() ? 'Notification sound on' : 'Notification sound off'); },
  notifperm: async () => {
    const st = notifState();
    if (st === 'denied') return toast('Notifications are blocked – allow them in your browser or phone settings for this site');
    if (st === 'granted') return showSystem('CrowdTune', 'Banner notifications are on 🎉', null).then(() => toast('Sent a test banner'));
    try { await Notification.requestPermission(); } catch (e) { }
    render(); if (notifState() === 'granted') showSystem('CrowdTune', 'Banner notifications are on 🎉', null);
  },
  inappgo: () => { const g = inappGo; $('#inapp')?.classList.remove('show'); g?.(); },
  closeSheet
};
document.addEventListener('click', e => { const el = e.target.closest('[data-a]'); if (el && acts[el.dataset.a]) { e.preventDefault(); acts[el.dataset.a](el, e); } });
document.addEventListener('submit', e => { const f = e.target.closest('form[data-form]'); if (!f) return; e.preventDefault(); forms[f.dataset.form]?.(f, new FormData(f)); });
document.addEventListener('input', e => {
  if (e.target.id === 'mq') $('#mres').innerHTML = memberList(e.target.value);
  if (e.target.id === 'sq') $('#sendlist').innerHTML = sendList(e.target.value);
  if (e.target.id === 'dmin' || e.target.id === 'gin') sendTyping(!!e.target.value.trim());
  if (e.target.id === 'q') { nav.q = e.target.value; $('#sres').innerHTML = searchResults(); }
  if (e.target.id === 'seek' && A.duration) A.currentTime = e.target.value / 1000 * A.duration;
  if (e.target.matches('.ut')) { const u = UP[+e.target.dataset.k]; if (u) u.title = e.target.value; }
  if (e.target.id === 'vol') { A.volume = e.target.value / 100; ST.vol = A.volume; }
  if (e.target.matches('.eqr')) {
    if (!initEQ()) return toast('Equalizer unavailable on this connection');
    const i = +e.target.dataset.eq; ST.eq[i] = +e.target.value; ST.eqOn = true; ST.eqPreset = 'Custom'; applyEQ(); saveST();
    const v = $('#eqv' + i); if (v) v.textContent = fmtDb(ST.eq[i]);
    document.querySelectorAll('[data-a=eqpreset].on').forEach(c => c.classList.remove('on'));
    const sw = $('[data-a=eqtoggle]'); if (sw) sw.classList.add('on');
  }
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !P.queue.length) return;
  const tg = e.target;
  if (tg.closest('input,textarea,select,button,a') || $('#sheet').classList.contains('open')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'arrowright') { e.preventDefault(); seekBy(10); } else if (k === 'arrowleft') { e.preventDefault(); seekBy(-10); }
  else if (k === 'arrowup') { e.preventDefault(); A.volume = Math.min(1, A.volume + .05); ST.vol = A.volume; saveST(); }
  else if (k === 'arrowdown') { e.preventDefault(); A.volume = Math.max(0, A.volume - .05); ST.vol = A.volume; saveST(); }
  else if (k === 'n') step(1); else if (k === 'p') prevTrack();
  else if (k === 's') acts.shuffle(); else if (k === 'r') acts.repeat();
  else if (k === 'm') A.muted = !A.muted;
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('input[data-preview]') && t.files[0]) $('#prev').src = URL.createObjectURL(t.files[0]);
  if (t.name === 'audio' && t.files.length) { addUploadFiles([...t.files]); t.value = ''; }
  if (t.name === 'dmimg' && t.files[0]) { clearDMFile(); DMFILE = t.files[0]; DMURL = URL.createObjectURL(DMFILE); t.value = ''; render(); }
  if (t.id === 'vol') saveST();
});
window.addEventListener('online', render); window.addEventListener('offline', () => { render(); toast('You’re offline – showing downloaded songs'); });

window.addEventListener('online', () => { scheduleReload(); if (authUid && !presCh) startPresence(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleReload(); });

/* ---------- boot ---------- */
(async function init() {
  try { db = await openDB(); } catch (e) { console.warn('IndexedDB unavailable – offline downloads disabled', e); }
  try { (await dbAll('dmimg')).forEach(x => { IMG[x.id] = x.data; }); } catch (e) { }
  if (window.supabase) {
    sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { }
    sb.auth.onAuthStateChange((ev, s) => { setTimeout(() => onAuth(s), 0); });
    await onAuth(session);
    startRealtime();
  } else {
    await load();
    toast('Could not load the connection library – showing saved data');
  }
  render();
  const shared = new URLSearchParams(location.search).get('t');
  if (shared && byT(shared)) { history.replaceState(null, '', location.pathname); playQueue([shared], 0).then(openFull); }
  const op = new URLSearchParams(location.search).get('open');
  if (op) { history.replaceState(null, '', location.pathname); try { openFrom(JSON.parse(op)); } catch (e) { } }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'open') openFrom(e.data.data); });
  setTimeout(() => $('#splash').classList.add('hide'), 900);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
