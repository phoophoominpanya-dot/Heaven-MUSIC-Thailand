const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');

let mainWindow = null;
let localServer = null;
let localOrigin = null;
let pendingDeepLink = null;

// Native zero-dependency Discord Local RPC client (named pipe / unix socket)
const rawDiscordClientId = String(process.env.DISCORD_CLIENT_ID || '').trim();
const DISCORD_CLIENT_ID = /^\d{15,25}$/.test(rawDiscordClientId) ? rawDiscordClientId : '';
let discordEnabled = Boolean(DISCORD_CLIENT_ID);
let discordConnected = false;
let discordSocket = null;
let discordLastActivity = null;
let discordNonce = 1;
let discordReconnectTimer = null;

function getDiscordIpcPaths() {
  if (process.platform === 'win32') {
    const pipes = [];
    for (let i = 0; i < 10; i++) pipes.push(`\\\\.\\pipe\\discord-ipc-${i}`);
    return pipes;
  }
  const base =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    '/tmp';
  const paths = [];
  for (let i = 0; i < 10; i++) paths.push(path.join(base, `discord-ipc-${i}`));
  return paths;
}

function sendDiscordFrame(socket, op, payload) {
  if (!socket || socket.destroyed) return;
  try {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(body.length, 4);
    socket.write(Buffer.concat([header, body]));
  } catch {
    // ignore broken pipe errors
  }
}

function pushDiscordActivity(activity) {
  discordLastActivity = activity || null;
  if (!discordEnabled || !discordConnected || !discordSocket) return;
  const nonce = String(discordNonce++);
  if (!activity) {
    sendDiscordFrame(discordSocket, 1, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid },
      nonce,
    });
    return;
  }
  const details = String(activity.title || 'Heaven Music').slice(0, 128);
  const state = String(activity.artist ? `by ${activity.artist}` : 'Listening on Heaven Music').slice(0, 128);
  const payload = {
    details,
    state,
    assets: {
      large_text: String(activity.album || 'Heaven Music').slice(0, 128),
    },
  };
  if (activity.isPlaying && typeof activity.startTimestamp === 'number') {
    payload.timestamps = { start: Math.floor(activity.startTimestamp) };
  }
  sendDiscordFrame(discordSocket, 1, {
    cmd: 'SET_ACTIVITY',
    args: { pid: process.pid, activity: payload },
    nonce,
  });
}

function destroyDiscordSocket() {
  if (discordReconnectTimer) {
    clearTimeout(discordReconnectTimer);
    discordReconnectTimer = null;
  }
  discordConnected = false;
  if (discordSocket) {
    try {
      discordSocket.destroy();
    } catch {
      // ignore
    }
    discordSocket = null;
  }
}

function connectDiscordIpc(pathIndex = 0) {
  if (!discordEnabled || !DISCORD_CLIENT_ID) return;
  if (discordSocket && !discordSocket.destroyed) return;
  const paths = getDiscordIpcPaths();
  if (pathIndex >= paths.length) {
    discordConnected = false;
    if (!discordReconnectTimer) {
      discordReconnectTimer = setTimeout(() => {
        discordReconnectTimer = null;
        if (discordEnabled) connectDiscordIpc(0);
      }, 15000);
    }
    return;
  }

  let settled = false;
  let sock;
  try {
    sock = net.createConnection(paths[pathIndex]);
  } catch {
    connectDiscordIpc(pathIndex + 1);
    return;
  }

  let readBuf = Buffer.alloc(0);

  sock.on('connect', () => {
    settled = true;
    discordSocket = sock;
    sendDiscordFrame(sock, 0, { v: 1, client_id: DISCORD_CLIENT_ID });
  });

  sock.on('data', (chunk) => {
    readBuf = Buffer.concat([readBuf, chunk]);
    while (readBuf.length >= 8) {
      const op = readBuf.readInt32LE(0);
      const len = readBuf.readInt32LE(4);
      if (len < 0 || len > 1024 * 1024) {
        sock.destroy();
        break;
      }
      if (readBuf.length < 8 + len) break;
      const bodyStr = readBuf.slice(8, 8 + len).toString('utf8');
      readBuf = readBuf.slice(8 + len);
      try {
        const msg = JSON.parse(bodyStr);
        if (op === 1 && msg?.evt === 'READY') {
          discordConnected = true;
          if (discordLastActivity) pushDiscordActivity(discordLastActivity);
        }
      } catch {
        // ignore malformed frame
      }
    }
  });

  sock.on('error', () => {
    if (!settled) {
      settled = true;
      sock.destroy();
      connectDiscordIpc(pathIndex + 1);
    }
  });

  sock.on('close', () => {
    if (discordSocket === sock) {
      discordSocket = null;
      discordConnected = false;
      if (discordEnabled && !discordReconnectTimer) {
        discordReconnectTimer = setTimeout(() => {
          discordReconnectTimer = null;
          if (discordEnabled) connectDiscordIpc(0);
        }, 12000);
      }
    }
  });
}

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient('heavenmusic', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('heavenmusic');
}

function forwardDeepLink(rawUrl) {
  if (!rawUrl || !/^heavenmusic:\/\//i.test(String(rawUrl))) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('auth:deep-link', String(rawUrl));
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  } else {
    pendingDeepLink = String(rawUrl);
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const deepUrl = commandLine.find((arg) => /^heavenmusic:\/\//i.test(arg));
    if (deepUrl) forwardDeepLink(deepUrl);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  forwardDeepLink(url);
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

const OAUTH_POPUP_HOSTS = [
  'accounts.google.com',
  'apis.google.com',
  'googleusercontent.com',
  'gstatic.com',
  'discord.com',
  'discordapp.com',
  'firebaseapp.com',
  'double-frame-gdw77.firebaseapp.com',
  'localhost',
  '127.0.0.1',
];

function isOAuthPopupUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!['https:', 'http:'].includes(parsed.protocol)) return false;
    return OAUTH_POPUP_HOSTS.some(
      (h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`)
    ) || parsed.hostname.endsWith('.run.app');
  } catch {
    return false;
  }
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

async function validatePublicHttpsUrl(rawUrl, allowedHostSuffixes) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || isPrivateIp(host)) return null;
  if (
    allowedHostSuffixes &&
    !allowedHostSuffixes.some((s) => host === s || host.endsWith(`.${s}`))
  ) {
    return null;
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return null;
  } catch {
    return null;
  }
  return parsed;
}

const ALLOWED_ARTWORK_HOSTS = [
  'mzstatic.com',
  'saavncdn.com',
  'jiosaavn.com',
  'scdn.co',
  'ytimg.com',
  'googleusercontent.com',
  'ggpht.com',
  'audius.co',
  'sndcdn.com',
  'dzcdn.net',
  'wikimedia.org',
];

const ALLOWED_AUDIO_HOSTS = [
  'saavncdn.com',
  'audius.co',
  'sndcdn.com',
  'googlevideo.com',
];

async function proxyUpstream(req, res, targetUrl, allowedSuffixes) {
  const safe = await validatePublicHttpsUrl(targetUrl, allowedSuffixes);
  if (!safe) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Blocked upstream URL');
    return;
  }
  try {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
    };
    if (req.headers.range) headers.Range = req.headers.range;
    const upstream = await fetch(safe.toString(), {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    const outHeaders = {
      'Access-Control-Allow-Origin': localOrigin || 'http://localhost:17841',
    };
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
      const val = upstream.headers.get(h);
      if (val) outHeaders[h] = val;
    }
    if (!outHeaders['accept-ranges'] && allowedSuffixes === ALLOWED_AUDIO_HOSTS) {
      outHeaders['accept-ranges'] = 'bytes';
    }
    res.writeHead(upstream.status, outHeaders);
    if (!upstream.body) {
      res.end();
      return;
    }
    const reader = upstream.body.getReader();
    req.on('close', () => {
      reader.cancel().catch(() => {});
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded) res.write(Buffer.from(value));
    }
    res.end();
  } catch {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Upstream proxy failed');
  }
}

async function resolveSaavnAudio(id, query) {
  const saavnBase = 'https://jiosaavn-api-privatecvc2.vercel.app';
  if (id && id.startsWith('saavn:')) {
    const sid = id.slice('saavn:'.length);
    const r = await fetch(`${saavnBase}/songs?id=${encodeURIComponent(sid)}`, {
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (r && r.ok) {
      const j = await r.json().catch(() => null);
      const urls = j?.data?.[0]?.downloadUrl || [];
      const best =
        urls.find((d) => String(d.quality || '').includes('320')) ||
        urls.find((d) => String(d.quality || '').includes('160')) ||
        urls[urls.length - 1];
      const u = best?.link || best?.url;
      if (u) return u;
    }
  }
  if (query) {
    const r = await fetch(
      `${saavnBase}/search/songs?query=${encodeURIComponent(query)}&limit=3`,
      { signal: AbortSignal.timeout(6000) }
    ).catch(() => null);
    if (r && r.ok) {
      const j = await r.json().catch(() => null);
      for (const song of j?.data?.results || []) {
        const urls = song?.downloadUrl || [];
        const best =
          urls.find((d) => String(d.quality || '').includes('320')) ||
          urls.find((d) => String(d.quality || '').includes('160')) ||
          urls[urls.length - 1];
        const u = best?.link || best?.url;
        if (u) return u;
      }
    }
  }
  if (id && id.startsWith('audius:')) {
    const aid = id.slice('audius:'.length);
    return `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(aid)}/stream?app_name=HeavenMusic`;
  }
  return null;
}

const ELECTRON_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function cleanWs(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function readJsonBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function fetchPublicTextElectron(rawUrl, maxRedirects = 4) {
  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safe = await validatePublicHttpsUrl(current, null);
    if (!safe) return null;
    const res = await fetch(safe.toString(), {
      headers: {
        'User-Agent': ELECTRON_UA,
        'Accept-Language': 'en-US,en;q=0.9,th;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      current = new URL(loc, safe.toString()).toString();
      continue;
    }
    if (!res.ok) return null;
    const text = await res.text();
    return { finalUrl: safe.toString(), text: text.slice(0, 2.5 * 1024 * 1024) };
  }
  return null;
}

function makeElectronResolveTrack(title, artist, album, duration, artwork) {
  const t = cleanWs(title) || 'Untitled';
  const a = cleanWs(artist) || 'Unknown Artist';
  const dur = Math.max(0, Math.round(Number(duration) || 0));
  return {
    id: `resolve:${encodeURIComponent(a)}|${encodeURIComponent(t)}|${dur}`,
    title: t,
    artist: a,
    album: cleanWs(album) || 'Imported Playlist',
    duration: dur,
    artwork: artwork || '',
    source: 'resolve',
    fallbackQuery: `${a} ${t}`,
  };
}

function parseElectronPlaylistText(rawText, fallbackName) {
  const lines = String(rawText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tracks = [];
  for (const line of lines) {
    if (tracks.length >= 150) break;
    if (/^#EXTM3U|^#PLAYLIST:/i.test(line) || /^https?:\/\//i.test(line)) continue;
    const cleaned = line.replace(/^#EXTINF:[^,]*,/, '').trim();
    const parts = cleaned.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      tracks.push(makeElectronResolveTrack(parts.slice(1).join(' - '), parts[0], fallbackName, 0, ''));
    } else if (cleaned) {
      tracks.push(makeElectronResolveTrack(cleaned, 'Unknown Artist', fallbackName, 0, ''));
    }
  }
  return { name: fallbackName, sourceLabel: 'Text / File', tracks };
}

async function importPlaylistElectron(payload) {
  const rawUrl = cleanWs(payload?.url || '');
  const rawText = String(payload?.text || '');
  const customName = cleanWs(payload?.name || '');
  const lang = payload?.lang === 'en' ? 'en' : 'th';
  const defaultName = customName || (lang === 'en' ? 'Imported Playlist' : 'เพลย์ลิสต์นำเข้า');

  if (!rawUrl && rawText.trim()) {
    const trimmed = rawText.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const j = JSON.parse(trimmed);
        const list = Array.isArray(j) ? j : j.tracks?.data || j.tracks?.items || j.tracks || j.items || j.songs || [];
        const tracks = [];
        for (const item of list.slice(0, 150)) {
          const obj = item?.track || item;
          const t = cleanWs(obj?.title || obj?.name || obj?.trackName);
          if (!t) continue;
          const a = cleanWs(
            Array.isArray(obj?.artists)
              ? obj.artists.map((x) => x?.name).filter(Boolean).join(', ')
              : obj?.artist?.name || obj?.artist || obj?.artistName || 'Unknown Artist'
          );
          tracks.push(makeElectronResolveTrack(t, a, cleanWs(j.name || j.title || defaultName), obj?.duration || 0, obj?.artwork || ''));
        }
        if (tracks.length) return { name: customName || cleanWs(j.name || j.title) || defaultName, sourceLabel: 'JSON', tracks };
      } catch {
        // fall through to text lines
      }
    }
    return parseElectronPlaylistText(rawText, defaultName);
  }

  if (!rawUrl) return null;

  // Spotify playlist / album
  let normalized = rawUrl;
  const spUri = normalized.match(/^spotify:(playlist|album):([a-zA-Z0-9]+)$/i);
  if (spUri) normalized = `https://open.spotify.com/${spUri[1].toLowerCase()}/${spUri[2]}`;
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;

  if (/(open\.spotify\.com|spotify\.link|spoti\.fi)/i.test(normalized)) {
    let spTarget = normalized;
    if (spTarget.includes('spotify.link') || spTarget.includes('spoti.fi')) {
      const r = await fetchPublicTextElectron(spTarget).catch(() => null);
      if (r?.finalUrl) spTarget = r.finalUrl;
    }
    const m = spTarget.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\/([a-zA-Z0-9]+)/i);
    if (m) {
      const embed = await fetchPublicTextElectron(`https://open.spotify.com/embed/${m[1].toLowerCase()}/${m[2]}`).catch(() => null);
      const nextMatch = embed?.text?.match(/<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
      if (nextMatch?.[1]) {
        const nextJson = JSON.parse(nextMatch[1]);
        const entity = nextJson?.props?.pageProps?.state?.data?.entity;
        const name = cleanWs(entity?.name || entity?.title) || `Spotify ${m[1]}`;
        const cover = entity?.coverArt?.sources?.[0]?.url || entity?.visualIdentity?.image?.[0]?.url || '';
        const list = entity?.trackList || entity?.tracks?.items || [];
        const tracks = [];
        for (const item of list.slice(0, 150)) {
          const obj = item?.track || item;
          const title = cleanWs(obj?.title || obj?.name);
          if (!title) continue;
          const artist = cleanWs(
            obj?.subtitle ||
              (Array.isArray(obj?.artists) ? obj.artists.map((a) => a?.name).filter(Boolean).join(', ') : '') ||
              'Unknown Artist'
          );
          const rawDur = Number(obj?.duration ?? obj?.duration_ms ?? 0);
          const dur = rawDur > 1000 ? Math.round(rawDur / 1000) : rawDur;
          tracks.push(makeElectronResolveTrack(title, artist, name, dur, cover));
        }
        if (tracks.length) return { name: customName || name, sourceLabel: 'Spotify', tracks };
      }
    }
    return null;
  }

  // Deezer playlist / album
  if (/(deezer\.com|deezer\.page\.link)/i.test(normalized)) {
    let dzTarget = normalized;
    if (dzTarget.includes('deezer.page.link')) {
      const r = await fetchPublicTextElectron(dzTarget).catch(() => null);
      if (r?.finalUrl) dzTarget = r.finalUrl;
    }
    const m = dzTarget.match(/deezer\.com\/(?:[a-z]{2}\/)?(playlist|album)\/(\d+)/i);
    if (m) {
      const r = await fetchPublicTextElectron(`https://api.deezer.com/${m[1].toLowerCase()}/${m[2]}`).catch(() => null);
      if (r?.text) {
        const data = JSON.parse(r.text);
        const list = data?.tracks?.data || [];
        const tracks = list.slice(0, 150).map((t) =>
          makeElectronResolveTrack(
            t.title,
            t.artist?.name,
            t.album?.title || data.title || 'Deezer',
            t.duration,
            t.album?.cover_xl || t.album?.cover_big || data.cover_xl || data.picture_xl || ''
          )
        );
        if (tracks.length) return { name: customName || cleanWs(data.title) || 'Deezer Playlist', sourceLabel: 'Deezer', tracks };
      }
    }
    return null;
  }

  // Apple Music album & playlist
  if (/music\.apple\.com/i.test(normalized)) {
    const albumMatch = normalized.match(/\/album\/[^/]+\/(?:id)?(\d+)/i);
    if (albumMatch?.[1]) {
      const r = await fetchPublicTextElectron(`https://itunes.apple.com/lookup?id=${albumMatch[1]}&entity=song&limit=200`).catch(() => null);
      if (r?.text) {
        const data = JSON.parse(r.text);
        const results = data?.results || [];
        const col = results.find((x) => x.wrapperType === 'collection');
        const songs = results.filter((x) => x.wrapperType === 'track');
        if (songs.length) {
          const tracks = songs.slice(0, 150).map((s) =>
            makeElectronResolveTrack(
              s.trackName,
              s.artistName,
              s.collectionName || col?.collectionName || 'Apple Music',
              Math.round((s.trackTimeMillis || 0) / 1000),
              String(s.artworkUrl100 || '').replace('100x100bb', '600x600bb')
            )
          );
          return { name: customName || cleanWs(col?.collectionName) || 'Apple Music Album', sourceLabel: 'Apple Music', tracks };
        }
      }
    }
    const page = await fetchPublicTextElectron(normalized).catch(() => null);
    const serMatch = page?.text?.match(/<script[^>]+id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/i);
    if (serMatch?.[1]) {
      const json = JSON.parse(serMatch[1]);
      const tracks = [];
      const seen = new Set();
      let plName = '';
      const walk = (node) => {
        if (!node || typeof node !== 'object' || tracks.length >= 150) return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        if (!plName && node.playlistHeader?.title) plName = cleanWs(node.playlistHeader.title);
        if (typeof node.title === 'string' && typeof node.artistName === 'string' && node.duration) {
          const key = `${node.title}::${node.artistName}`;
          if (!seen.has(key)) {
            seen.add(key);
            const rawArt = String(node.artwork?.dictionary?.url || node.artwork?.url || '')
              .replace('{w}', '600')
              .replace('{h}', '600')
              .replace('{f}', 'jpg');
            const rawDur = Number(node.duration || 0);
            tracks.push(makeElectronResolveTrack(node.title, node.artistName, node.albumName || 'Apple Music', rawDur > 1000 ? rawDur / 1000 : rawDur, rawArt));
          }
        }
        for (const v of Object.values(node)) walk(v);
      };
      walk(json);
      if (tracks.length) return { name: customName || plName || 'Apple Music Playlist', sourceLabel: 'Apple Music', tracks };
    }
    return null;
  }

  // YouTube / YouTube Music playlist
  const ytMatch = normalized.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  if (ytMatch?.[1] && /(youtube\.com|youtu\.be)/i.test(normalized)) {
    const page = await fetchPublicTextElectron(`https://www.youtube.com/playlist?list=${encodeURIComponent(ytMatch[1])}`).catch(() => null);
    const initMatch = page?.text?.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (initMatch?.[1]) {
      const ytData = JSON.parse(initMatch[1]);
      const title =
        ytData?.metadata?.playlistMetadataRenderer?.title ||
        ytData?.header?.playlistHeaderRenderer?.title?.simpleText ||
        'YouTube Playlist';
      const tabs = ytData?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
      const items =
        tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0]
          ?.playlistVideoListRenderer?.contents || [];
      const tracks = [];
      for (const item of items) {
        if (tracks.length >= 150) break;
        const r = item?.playlistVideoRenderer;
        if (!r?.videoId) continue;
        const t = r.title?.runs?.map((x) => x.text || '').join('') || r.title?.simpleText || 'Untitled';
        const a = (r.shortBylineText?.runs?.[0]?.text || r.longBylineText?.runs?.[0]?.text || 'Unknown Artist')
          .replace(/\s*-\s*Topic$/i, '')
          .trim();
        const thumbs = r.thumbnail?.thumbnails || [];
        tracks.push({
          id: `piped:${r.videoId}`,
          videoId: r.videoId,
          title: cleanWs(t),
          artist: cleanWs(a),
          album: cleanWs(title),
          duration: Math.max(0, Number(r.lengthSeconds) || 0),
          artwork: thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`,
          source: 'piped',
          fallbackQuery: `${cleanWs(a)} ${cleanWs(t)}`,
        });
      }
      if (tracks.length) return { name: customName || cleanWs(title), sourceLabel: 'YouTube / YouTube Music', tracks };
    }
  }

  // Generic public text/M3U/CSV/JSON URL
  const fetched = await fetchPublicTextElectron(normalized).catch(() => null);
  if (fetched?.text) {
    return parseElectronPlaylistText(fetched.text, defaultName);
  }
  return null;
}

function startEmbeddedServer(distDir) {
  const remoteApiBase = (process.env.HEAVEN_API_BASE_URL || '').trim().replace(/\/+$/, '');

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://localhost');
        const pathname = decodeURIComponent(reqUrl.pathname);

        // Optional remote backend passthrough
        if (pathname.startsWith('/api/') && remoteApiBase && /^https?:\/\//i.test(remoteApiBase)) {
          const target = `${remoteApiBase}${reqUrl.pathname}${reqUrl.search}`;
          const fwdHeaders = { ...req.headers };
          delete fwdHeaders.host;
          const isBodyMethod = !['GET', 'HEAD'].includes(req.method || 'GET');
          const upstream = await fetch(target, {
            method: req.method,
            headers: fwdHeaders,
            ...(isBodyMethod ? { body: req, duplex: 'half' } : {}),
            signal: AbortSignal.timeout(15000),
          });
          const outHeaders = {};
          upstream.headers.forEach((v, k) => {
            if (k !== 'transfer-encoding') outHeaders[k] = v;
          });
          res.writeHead(upstream.status, outHeaders);
          if (!upstream.body) return res.end();
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!res.writableEnded) res.write(Buffer.from(value));
          }
          return res.end();
        }

        // Local SSRF-safe artwork proxy for CORS-free dynamic backdrops & accents
        if (pathname === '/api/artwork') {
          const rawTarget = reqUrl.searchParams.get('url') || '';
          return proxyUpstream(req, res, rawTarget, ALLOWED_ARTWORK_HOSTS);
        }

        // Local SSRF-safe audio stream proxy with full Range header support
        if (pathname === '/api/audio-proxy') {
          const id = reqUrl.searchParams.get('id') || '';
          const q = reqUrl.searchParams.get('q') || '';
          const audioUrl = await resolveSaavnAudio(id, q);
          if (!audioUrl) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            return res.end('Stream unavailable');
          }
          return proxyUpstream(req, res, audioUrl, ALLOWED_AUDIO_HOSTS);
        }

        // Local native CORS-free playlist importer for packaged Windows desktop builds
        if (pathname === '/api/import-playlist' && req.method === 'POST') {
          try {
            const payload = await readJsonBody(req);
            const result = await importPlaylistElectron(payload);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', localOrigin || 'http://localhost:17841');
            if (!result || !result.tracks || !result.tracks.length) {
              res.writeHead(422);
              return res.end(
                JSON.stringify({
                  error:
                    payload?.lang === 'en'
                      ? 'No tracks found from this link. Make sure the playlist is public, or paste track names in the Text tab.'
                      : 'ไม่พบรายชื่อเพลงในลิงก์นี้ กรุณาตรวจสอบว่าเพลย์ลิสต์เป็นสาธารณะ หรือสลับไปวางรายชื่อเพลงในแท็บข้อความ',
                })
              );
            }
            res.writeHead(200);
            return res.end(
              JSON.stringify({
                name: result.name,
                sourceLabel: result.sourceLabel,
                totalParsed: result.tracks.length,
                tracks: result.tracks,
              })
            );
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({ error: err?.message || 'Playlist import failed' }));
          }
        }

        // Static file serving with strict base-dir confinement
        const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        let filePath = path.resolve(distDir, safeRel);
        if (!filePath.startsWith(distDir + path.sep) && filePath !== distDir) {
          res.writeHead(403);
          return res.end('Forbidden');
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(distDir, 'index.html');
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch {
        if (!res.headersSent) res.writeHead(500);
        res.end('Internal error');
      }
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });

    server.listen(17841, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 17841;
      localOrigin = `http://localhost:${port}`;
      resolve({ server, origin: localOrigin });
    });
  });
}

function stripElectronUa(ua) {
  return String(ua || '')
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*heaven-music\/[^\s]+/gi, '');
}

async function createWindow() {
  // Allow media playback & standard desktop permissions
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['media', 'mediaKeySystem', 'fullscreen', 'clipboard-sanitized-write'];
    callback(allowed.includes(permission));
  });

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    frame: false,
    titleBarStyle: 'hidden',
    transparent: true,
    roundedCorners: true,
    hasShadow: true,
    backgroundColor: '#00000000',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Clean Chrome UA across main window and all child OAuth popups so Google does not reject Electron
  const cleanUa = stripElectronUa(app.userAgentFallback || mainWindow.webContents.getUserAgent());
  app.userAgentFallback = cleanUa;
  mainWindow.webContents.setUserAgent(cleanUa);
  mainWindow.webContents.on('did-create-window', (childWindow) => {
    try {
      childWindow.webContents.setUserAgent(cleanUa);
    } catch {
      // ignore closed child window
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isOAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  if (process.env.HEAVEN_APP_URL) {
    mainWindow.loadURL(process.env.HEAVEN_APP_URL);
  } else if (app.isPackaged) {
    const distDir = path.join(__dirname, '..', 'dist');
    const started = await startEmbeddedServer(distDir);
    localServer = started.server;
    mainWindow.loadURL(started.origin);
  } else {
    mainWindow.loadURL('http://localhost:3000');
  }

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false);
  });
}

ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:is-maximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

ipcMain.handle('shell:open-external', async (_event, rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (!['https:', 'http:'].includes(parsed.protocol)) return false;
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('discord:get-status', () => ({
  supported: true,
  configured: Boolean(DISCORD_CLIENT_ID),
  enabled: discordEnabled,
  connected: discordConnected,
}));

ipcMain.handle('discord:set-enabled', (_event, enabled) => {
  discordEnabled = Boolean(enabled) && Boolean(DISCORD_CLIENT_ID);
  if (discordEnabled) {
    connectDiscordIpc(0);
    if (discordConnected && discordLastActivity) pushDiscordActivity(discordLastActivity);
  } else {
    if (discordConnected && discordSocket) {
      sendDiscordFrame(discordSocket, 1, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid },
        nonce: String(discordNonce++),
      });
    }
    destroyDiscordSocket();
  }
  return {
    supported: true,
    configured: Boolean(DISCORD_CLIENT_ID),
    enabled: discordEnabled,
    connected: discordConnected,
  };
});

ipcMain.handle('discord:update-activity', (_event, activity) => {
  pushDiscordActivity(activity);
  return { connected: discordConnected };
});

ipcMain.handle('discord:clear-activity', () => {
  pushDiscordActivity(null);
  return { connected: discordConnected };
});

app.whenReady().then(async () => {
  await createWindow();
  if (discordEnabled) connectDiscordIpc(0);
  if (pendingDeepLink) {
    const saved = pendingDeepLink;
    pendingDeepLink = null;
    mainWindow?.webContents.once('did-finish-load', () => {
      forwardDeepLink(saved);
    });
  }
});
app.on('before-quit', () => {
  destroyDiscordSocket();
});
app.on('window-all-closed', () => {
  destroyDiscordSocket();
  if (localServer) {
    try {
      localServer.close();
    } catch {
      // ignore
    }
    localServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
