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
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '1345000000000000000';
let discordEnabled = true;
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
  if (!discordEnabled) return;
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
  enabled: discordEnabled,
  connected: discordConnected,
}));

ipcMain.handle('discord:set-enabled', (_event, enabled) => {
  discordEnabled = Boolean(enabled);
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
  return { supported: true, enabled: discordEnabled, connected: discordConnected };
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
