'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { GoogleDriveSync } = require('./gdrive-sync');

const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || '0.0.0.0';

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const SECRET_PATH = path.join(DATA_DIR, '.session_secret');

const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB
const MAX_JSON_BYTES = 45 * 1024 * 1024; // 45 MB
const SESSION_COOKIE = 'trio_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const gdrive = new GoogleDriveSync({
  bridgeUrl: process.env.GDRIVE_BRIDGE_URL,
  bridgeToken: process.env.GDRIVE_BRIDGE_TOKEN,
  uploadsDir: UPLOADS_DIR
});

// Persistent HMAC secret for signed HttpOnly session cookies
function loadOrCreateSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_PATH)) {
      const existing = fs.readFileSync(SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch (_) {}
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(SECRET_PATH, generated, { mode: 0o600 });
  } catch (_) {}
  return generated;
}

const SESSION_SECRET = loadOrCreateSessionSecret();

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf'
};

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function getLanUrls(req) {
  const urls = [];
  if (req && req.headers.host) {
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    const origin = `${proto}://${req.headers.host}`;
    urls.push(origin);
  }
  const localUrl = `http://localhost:${PORT}`;
  if (!urls.includes(localUrl) && !process.env.RENDER && !process.env.RAILWAY_ENVIRONMENT && !process.env.ZEABUR) {
    urls.push(localUrl);
  }
  if (!process.env.RENDER && !process.env.RAILWAY_ENVIRONMENT && !process.env.ZEABUR && !process.env.FLY_APP_NAME) {
    try {
      const nets = os.networkInterfaces();
      for (const name of Object.keys(nets)) {
        for (const net of nets[name] || []) {
          if (net.family === 'IPv4' && !net.internal) {
            const u = `http://${net.address}:${PORT}`;
            if (!urls.includes(u)) urls.push(u);
          }
        }
      }
    } catch (_) {}
  }
  return urls;
}

function seedSampleAlbumFiles() {
  const sample1Name = 'sample_picnic.svg';
  const sample2Name = 'sample_sunset.svg';
  const p1 = path.join(UPLOADS_DIR, sample1Name);
  const p2 = path.join(UPLOADS_DIR, sample2Name);

  if (!fs.existsSync(p1)) {
    const svg1 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#93C5FD"/>
      <stop offset="100%" stop-color="#E0F2FE"/>
    </linearGradient>
    <linearGradient id="hill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#6EE7B7"/>
      <stop offset="100%" stop-color="#0D9488"/>
    </linearGradient>
  </defs>
  <rect width="800" height="600" fill="url(#sky)"/>
  <circle cx="640" cy="115" r="50" fill="#FDE68A"/>
  <path d="M0 370 Q240 295 500 355 T800 330 L800 600 L0 600 Z" fill="url(#hill)"/>
  <text x="400" y="545" font-family="sans-serif" font-size="26" font-weight="700" fill="#FFFFFF" text-anchor="middle">草地野餐日</text>
</svg>`;
    fs.writeFileSync(p1, svg1, 'utf8');
  }

  if (!fs.existsSync(p2)) {
    const svg2 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
  <defs>
    <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#334155"/>
      <stop offset="55%" stop-color="#B47B84"/>
      <stop offset="100%" stop-color="#F6C28B"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#335C67"/>
      <stop offset="100%" stop-color="#1E293B"/>
    </linearGradient>
  </defs>
  <rect width="800" height="400" fill="url(#dusk)"/>
  <circle cx="400" cy="360" r="82" fill="#FDE68A" opacity="0.92"/>
  <rect y="360" width="800" height="240" fill="url(#sea)"/>
  <text x="400" y="545" font-family="sans-serif" font-size="26" font-weight="700" fill="#FFFFFF" text-anchor="middle">海邊看夕陽</text>
</svg>`;
    fs.writeFileSync(p2, svg2, 'utf8');
  }

  return [
    { url: `/uploads/${sample1Name}`, name: '草地野餐.svg' },
    { url: `/uploads/${sample2Name}`, name: '海邊夕陽.svg' }
  ];
}

function createInitialDb() {
  const sampleFiles = seedSampleAlbumFiles();
  const now = Date.now();
  const minsAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

  const noteId = 'note_welcome_1';
  const albumId = 'alb_welcome_1';
  const msg1Id = 'msg_seed_1';

  return {
    security: {
      passcodeSalt: null,
      passcodeHash: null,
      tokenVersion: 1
    },
    group: {
      id: 'g-trio',
      name: '三人小天地',
      wallpaper: 'mist',
      announcement: {
        messageId: msg1Id,
        text: '歡迎來到 Trio AI 工作區。支援即時對話、訊息編輯與收回、圖片影片語音、歷史搜尋、記事本、相簿與整組自製貼圖包。',
        authorId: 'm1',
        updatedAt: minsAgo(25)
      }
    },
    members: [
      { id: 'm1', name: '小明', bio: '在線中', color: '#3B82F6', avatar: null },
      { id: 'm2', name: '小美', bio: '攝影與日常紀錄', color: '#D96B8A', avatar: null },
      { id: 'm3', name: '阿傑', bio: '隨時待命', color: '#D97706', avatar: null }
    ],
    messages: [
      {
        id: msg1Id,
        senderId: 'm1',
        type: 'text',
        text: '大家好，我們的三人工作區已經準備好了。\n點訊息下方可複製、回覆、編輯或收回，也能在「外觀與設定」設定通關密碼保護。',
        mediaUrl: null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: null,
        cardRef: null,
        replyTo: null,
        reactions: { '👍': ['m2', 'm3'] },
        readBy: ['m1', 'm2', 'm3'],
        unsent: false,
        editedAt: null,
        createdAt: minsAgo(25)
      },
      {
        id: 'msg_seed_2',
        senderId: 'm2',
        type: 'text',
        text: '我先在知識記事本整理了週末待辦清單，共用相簿也放了兩張示範圖片。',
        mediaUrl: null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: null,
        cardRef: null,
        replyTo: {
          id: msg1Id,
          senderId: 'm1',
          type: 'text',
          text: '大家好，我們的三人工作區已經準備好了。',
          mediaUrl: null,
          stickerUrl: null
        },
        reactions: {},
        readBy: ['m1', 'm2', 'm3'],
        unsent: false,
        editedAt: null,
        createdAt: minsAgo(18)
      },
      {
        id: 'msg_seed_3',
        senderId: 'm3',
        type: 'sticker',
        text: '[貼圖] 太讚了',
        mediaUrl: null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: {
          id: 'builtin_awesome',
          name: '太讚了',
          isCustom: false
        },
        cardRef: null,
        replyTo: null,
        reactions: {},
        readBy: ['m1', 'm2', 'm3'],
        unsent: false,
        editedAt: null,
        createdAt: minsAgo(12)
      },
      {
        id: 'msg_seed_4',
        senderId: 'm2',
        type: 'note_card',
        text: '小美 建立了記事本：週末聚餐與出遊待辦',
        mediaUrl: null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: null,
        cardRef: {
          noteId,
          title: '週末聚餐與出遊待辦',
          preview: '1. 週六中午 12:00 捷運站集合\n2. 討論要吃拉麵或火鍋\n3. 合照拍完直接存進共用相簿'
        },
        replyTo: null,
        reactions: {},
        readBy: ['m1', 'm2', 'm3'],
        unsent: false,
        editedAt: null,
        createdAt: minsAgo(8)
      }
    ],
    notes: [
      {
        id: noteId,
        authorId: 'm2',
        title: '週末聚餐與出遊待辦',
        content: '1. 週六中午 12:00 捷運站集合\n2. 討論要吃拉麵或火鍋\n3. 合照拍完直接存進共用相簿\n4. 歡迎在下方留言補充想去的店家',
        images: [{ url: sampleFiles[0].url, name: sampleFiles[0].name }],
        pinned: true,
        likes: ['m1', 'm3'],
        comments: [
          {
            id: 'cmt_seed_1',
            authorId: 'm3',
            text: '我投火鍋一票！',
            createdAt: minsAgo(5)
          }
        ],
        createdAt: minsAgo(8),
        updatedAt: minsAgo(5)
      }
    ],
    albums: [
      {
        id: albumId,
        title: '三人出遊精選',
        creatorId: 'm2',
        photos: [
          {
            id: 'pho_seed_1',
            url: sampleFiles[0].url,
            name: sampleFiles[0].name,
            uploaderId: 'm2',
            createdAt: minsAgo(15)
          },
          {
            id: 'pho_seed_2',
            url: sampleFiles[1].url,
            name: sampleFiles[1].name,
            uploaderId: 'm1',
            createdAt: minsAgo(14)
          }
        ],
        createdAt: minsAgo(15),
        updatedAt: minsAgo(14)
      }
    ],
    stickerPacks: [],
    aiConfig: {
      apiKey: null,
      model: 'gemini-2.5-flash'
    },
    aiThreads: [
      {
        id: 'ai_thread_welcome',
        title: '工作與專案討論',
        model: 'gemini-2.5-flash',
        messages: [
          {
            id: 'aim_seed_1',
            role: 'assistant',
            senderId: 'ai',
            text: '你好！我是 **Trio AI 助手**。\n\n這裡是獨立的 **AI 討論區**，與左側的三人協作聊天完全分開，你可以用來：\n- 整理會議重點、潤飾信件與文案\n- 討論專案構想、行程規劃與程式問題\n- 上傳圖片請 AI 協助分析，也能將 AI 回覆一鍵轉貼到三人協作區\n\n> 提示：只要在「外觀與設定」填入免費的 **Gemini API Key**，即可啟用完整即時 AI 回覆！',
            imageUrl: null,
            createdAt: minsAgo(10)
          }
        ],
        createdAt: minsAgo(10),
        updatedAt: minsAgo(10)
      }
    ]
  };
}

let db = null;

function migrateDb(loaded) {
  loaded.security = loaded.security || { passcodeSalt: null, passcodeHash: null, tokenVersion: 1 };
  if (typeof loaded.security.tokenVersion !== 'number') loaded.security.tokenVersion = 1;
  loaded.messages = (loaded.messages || []).map((m) => ({ editedAt: null, ...m }));
  loaded.notes = loaded.notes || [];
  loaded.albums = loaded.albums || [];
  loaded.members = loaded.members || createInitialDb().members;
  loaded.group = loaded.group || createInitialDb().group;
  loaded.aiConfig = loaded.aiConfig || { apiKey: null, model: 'gemini-2.5-flash' };
  if (!Array.isArray(loaded.aiThreads) || loaded.aiThreads.length === 0) {
    loaded.aiThreads = createInitialDb().aiThreads;
  }

  if (!Array.isArray(loaded.stickerPacks)) {
    loaded.stickerPacks = [];
    if (Array.isArray(loaded.customStickers) && loaded.customStickers.length > 0) {
      const byPack = new Map();
      for (const s of loaded.customStickers) {
        const pname = s.packName || '三人自製貼圖';
        if (!byPack.has(pname)) {
          byPack.set(pname, {
            id: uid('pack'),
            name: pname,
            description: '',
            authorId: s.creatorId || 'm1',
            coverUrl: s.url,
            iconUrl: s.url,
            stickers: [],
            createdAt: s.createdAt || new Date().toISOString(),
            updatedAt: s.createdAt || new Date().toISOString()
          });
        }
        byPack.get(pname).stickers.push({
          id: s.id || uid('stk'),
          name: s.name || '貼圖',
          url: s.url,
          creatorId: s.creatorId || 'm1',
          createdAt: s.createdAt || new Date().toISOString()
        });
      }
      loaded.stickerPacks = Array.from(byPack.values());
    }
    delete loaded.customStickers;
  }
  return loaded;
}

function loadDb() {
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      db = migrateDb(JSON.parse(raw));
      saveDbSync();
      return;
    } catch (err) {
      console.error('Failed to parse db.json, recreating:', err.message);
    }
  }
  db = createInitialDb();
  saveDbSync();
}

let saveScheduled = false;
function saveDbSync() {
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function persistDb() {
  if (saveScheduled) return;
  saveScheduled = true;
  setImmediate(() => {
    saveScheduled = false;
    try {
      saveDbSync();
      if (gdrive.enabled) gdrive.scheduleDbSync(db);
    } catch (err) {
      console.error('Failed to save db.json:', err.message);
    }
  });
}

// --- Passcode Security & Signed Session Cookie ---
const loginFailures = new Map(); // ip -> { count, resetAt }

function getClientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
}

function isRateLimited(ip) {
  const entry = loginFailures.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginFailures.delete(ip);
    return false;
  }
  return entry.count >= 10;
}

function recordLoginFailure(ip) {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry || now > entry.resetAt) {
    loginFailures.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function isEnvLocked() {
  return Boolean(process.env.ACCESS_CODE && process.env.ACCESS_CODE.trim().length > 0);
}

function isAuthRequired() {
  return isEnvLocked() || Boolean(db.security?.passcodeHash);
}

function hashPasscode(passcode, salt) {
  return crypto.scryptSync(String(passcode), String(salt), 32).toString('hex');
}

function verifyPasscode(candidate) {
  const input = String(candidate || '');
  if (isEnvLocked()) {
    const expected = Buffer.from(process.env.ACCESS_CODE.trim(), 'utf8');
    const actual = Buffer.from(input.trim(), 'utf8');
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  }
  if (!db.security?.passcodeHash || !db.security?.passcodeSalt) return true;
  const computed = Buffer.from(hashPasscode(input, db.security.passcodeSalt), 'hex');
  const stored = Buffer.from(db.security.passcodeHash, 'hex');
  if (computed.length !== stored.length) return false;
  return crypto.timingSafeEqual(computed, stored);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function createSessionToken() {
  const version = isEnvLocked()
    ? `env_${crypto.createHash('sha256').update(process.env.ACCESS_CODE.trim()).digest('hex').slice(0, 8)}`
    : `v${db.security.tokenVersion || 1}`;
  const exp = Date.now() + SESSION_MAX_AGE_SEC * 1000;
  const payload = `${version}.${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function isRequestAuthenticated(req) {
  if (!isAuthRequired()) return true;
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [ver, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!isFinite(exp) || Date.now() > exp) return false;

  const expectedVer = isEnvLocked()
    ? `env_${crypto.createHash('sha256').update(process.env.ACCESS_CODE.trim()).digest('hex').slice(0, 8)}`
    : `v${db.security.tokenVersion || 1}`;
  if (ver !== expectedVer) return false;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(`${ver}.${expStr}`).digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function buildSessionCookieHeader(req, token, clear = false) {
  const isHttps = String(req.headers['x-forwarded-proto'] || '').includes('https');
  const attrs = [
    `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    clear ? 'Max-Age=0' : `Max-Age=${SESSION_MAX_AGE_SEC}`
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

// --- SSE Real-time Pub/Sub ---
const sseClients = new Set();

function getOnlineMemberIds() {
  const set = new Set();
  for (const client of sseClients) {
    if (client.memberId) set.add(client.memberId);
  }
  return Array.from(set);
}

function broadcast(event, payload) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.res.write(data);
    } catch (_) {
      sseClients.delete(client);
    }
  }
}

setInterval(() => {
  for (const client of sseClients) {
    try {
      client.res.write(': ping\n\n');
    } catch (_) {
      sseClients.delete(client);
    }
  }
}, 25000).unref();

// --- HTTP Helpers ---
function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BYTES) {
        reject(new Error('請求內容超過大小上限'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (_) {
        reject(new Error('無效的 JSON 格式'));
      }
    });
    req.on('error', reject);
  });
}

function safeExtFromNameOrMime(name, mime) {
  const fromName = path.extname(String(name || '')).toLowerCase().replace(/[^.a-z0-9]/g, '');
  if (fromName && fromName.length <= 6) return fromName;
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('svg')) return '.svg';
  if (m.includes('mp4')) return '.mp4';
  if (m.includes('quicktime')) return '.mov';
  if (m.includes('webm')) return '.webm';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('mpeg')) return '.mp3';
  if (m.includes('wav')) return '.wav';
  if (m.includes('m4a')) return '.m4a';
  return '.bin';
}

function saveDataUrlFile(dataUrl, prefix = 'img') {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!match) throw new Error('無效的圖片資料');
  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > MAX_JSON_BYTES) throw new Error('圖片超過大小限制');
  const ext = safeExtFromNameOrMime('', mime);
  const filename = `${uid(prefix)}${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buf);
  if (gdrive.enabled) {
    gdrive.uploadFileFromDisk(fullPath, filename, mime).catch(() => {});
  }
  return { url: `/uploads/${filename}`, size: buf.length, mime, filename };
}

function resolveIncomingImage(urlVal, dataUrlVal, prefix = 'stk') {
  if (typeof dataUrlVal === 'string' && dataUrlVal.startsWith('data:image/')) {
    return saveDataUrlFile(dataUrlVal, prefix).url;
  }
  if (typeof urlVal === 'string' && urlVal.startsWith('/uploads/')) {
    return urlVal;
  }
  return null;
}

function serveFileWithRange(req, res, filePath, cacheControl = 'public, max-age=3600') {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
  } catch (_) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const totalSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        'Cache-Control': cacheControl
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': totalSize,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl
  });
  fs.createReadStream(filePath).pipe(res);
}

// --- Gemini AI Helper (Real API when configured + clean structured offline demo fallback) ---
function getActiveGeminiKey() {
  return String(process.env.GEMINI_API_KEY || db.aiConfig?.apiKey || '').trim();
}

function getActiveGeminiModel() {
  return String(process.env.GEMINI_MODEL || db.aiConfig?.model || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
}

function buildOfflineAiReply(userText, hasImage) {
  const q = String(userText || '').trim();
  const preview = q.length > 36 ? q.slice(0, 36) + '…' : (q || '這張圖片');
  return [
    `已收到你的提問：**「${preview}」**${hasImage ? '（含附加圖片）' : ''}。`,
    '',
    '### 建議整理方向',
    '1. **釐清核心目標**：先列出這次討論最關鍵的 2–3 項結論或決策點。',
    '2. **拆解執行步驟**：依照優先順序與負責對象排列，方便團隊快速對齊。',
    '3. **整理待確認事項**：把需要另外兩位夥伴投票或確認的細節列成清單。',
    '',
    '> 目前為**未設定 API Key 的本機示範模式**。只要前往右側「外觀與設定 → AI 助手設定」填入免費的 **Gemini API Key**（可至 Google AI Studio 免費取得），就能立刻啟用真正的 Gemini 即時智慧對話與圖片分析！'
  ].join('\n');
}

async function generateAiAssistantReply(thread, latestImageUrl) {
  const apiKey = getActiveGeminiKey();
  const model = getActiveGeminiModel();

  if (!apiKey) {
    const lastUser = [...thread.messages].reverse().find((m) => m.role === 'user');
    return {
      text: buildOfflineAiReply(lastUser?.text || '', Boolean(latestImageUrl)),
      mode: 'demo',
      model
    };
  }

  // Build recent conversation turns for Gemini generateContent API
  const recent = thread.messages.slice(-16);
  const contents = [];
  for (const m of recent) {
    const parts = [];
    if (m.text) parts.push({ text: m.text });
    if (m.imageUrl && m.role === 'user') {
      try {
        const fname = path.basename(m.imageUrl);
        const fpath = path.join(UPLOADS_DIR, fname);
        if (!fs.existsSync(fpath) && gdrive.enabled) {
          await gdrive.restoreFileToDisk(fname);
        }
        if (fs.existsSync(fpath)) {
          const buf = fs.readFileSync(fpath);
          const ext = path.extname(fname).toLowerCase();
          const mime = MIME_MAP[ext] || 'image/png';
          if (buf.length <= 12 * 1024 * 1024 && mime.startsWith('image/')) {
            parts.push({ inline_data: { mime_type: mime, data: buf.toString('base64') } });
          }
        }
      } catch (_) {}
    }
    if (parts.length > 0) {
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts
      });
    }
  }

  // Gemini requires first turn to be 'user'
  while (contents.length > 0 && contents[0].role !== 'user') {
    contents.shift();
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    system_instruction: {
      parts: [{
        text: '你是 Trio AI，一位專業、簡潔、友善的繁體中文 AI 助手。請使用清楚的繁體中文與適度 Markdown 排版（條列、粗體、程式碼區塊）協助使用者思考、寫作、規劃與解答問題。'
      }]
    },
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 2048
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      return {
        text: `呼叫 Gemini API 時發生錯誤：\`${errMsg}\`\n\n請確認「外觀與設定」中的 Gemini API Key 與模型名稱（建議使用 \`gemini-2.5-flash\`）是否正確。`,
        mode: 'error',
        model
      };
    }
    const text = (data?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    return {
      text: text || '（AI 未回傳文字內容，請換個說法再試一次）',
      mode: 'live',
      model
    };
  } catch (err) {
    return {
      text: `無法連線至 Gemini 伺服器：\`${err.message || err}\`，請稍後再試。`,
      mode: 'error',
      model
    };
  } finally {
    clearTimeout(timer);
  }
}

// --- Route Handler ---
async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  // Health check for cloud platforms (Render / Zeabur / Railway / Fly.io)
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
  }

  // Auth status & login/logout (accessible before login)
  if (method === 'GET' && pathname === '/api/auth/status') {
    return sendJson(res, 200, {
      authRequired: isAuthRequired(),
      authenticated: isRequestAuthenticated(req),
      lockedByEnv: isEnvLocked()
    });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return sendJson(res, 429, { error: '密碼錯誤次數過多，請 5 分鐘後再試' });
    }
    const body = await readJsonBody(req);
    if (!verifyPasscode(body.passcode)) {
      recordLoginFailure(ip);
      return sendJson(res, 401, { error: '通關密碼不正確，請重新輸入' });
    }
    loginFailures.delete(ip);
    const cookie = buildSessionCookieHeader(req, createSessionToken(), false);
    return sendJson(res, 200, { ok: true, authenticated: true }, { 'Set-Cookie': cookie });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const cookie = buildSessionCookieHeader(req, '', true);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
  }

  // Enforce passcode authentication on all protected API routes
  if (!isRequestAuthenticated(req)) {
    return sendJson(res, 401, { error: '請先輸入工作區通關密碼', authRequired: true });
  }

  // Configure / clear passcode from Settings (when not overridden by ACCESS_CODE env var)
  if (method === 'POST' && pathname === '/api/auth/passcode') {
    if (isEnvLocked()) {
      return sendJson(res, 400, { error: '目前由雲端環境變數 ACCESS_CODE 控制密碼，請從雲端後台修改' });
    }
    const body = await readJsonBody(req);
    const nextCode = String(body.passcode || '').trim();
    if (!nextCode) {
      db.security.passcodeSalt = null;
      db.security.passcodeHash = null;
      db.security.tokenVersion = (db.security.tokenVersion || 1) + 1;
      persistDb();
      const cookie = buildSessionCookieHeader(req, '', true);
      return sendJson(res, 200, { ok: true, authRequired: false }, { 'Set-Cookie': cookie });
    }
    if (nextCode.length < 4) {
      return sendJson(res, 400, { error: '通關密碼至少需要 4 個字元' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    db.security.passcodeSalt = salt;
    db.security.passcodeHash = hashPasscode(nextCode, salt);
    db.security.tokenVersion = (db.security.tokenVersion || 1) + 1;
    persistDb();
    const cookie = buildSessionCookieHeader(req, createSessionToken(), false);
    return sendJson(res, 200, { ok: true, authRequired: true }, { 'Set-Cookie': cookie });
  }

  // Manual trigger to force-sync db.json to Google Drive
  if (method === 'POST' && pathname === '/api/storage/sync') {
    if (!gdrive.enabled) {
      return sendJson(res, 200, { ok: true, storage: gdrive.getStatus() });
    }
    try {
      await gdrive.scheduleDbSync(db, true);
      return sendJson(res, 200, { ok: true, storage: gdrive.getStatus() });
    } catch (err) {
      return sendJson(res, 500, { error: err.message, storage: gdrive.getStatus() });
    }
  }

  // 1. State bootstrap
  if (method === 'GET' && pathname === '/api/state') {
    return sendJson(res, 200, {
      group: db.group,
      members: db.members,
      messages: db.messages,
      notes: db.notes,
      albums: db.albums,
      stickerPacks: db.stickerPacks,
      aiThreads: db.aiThreads,
      aiConfig: {
        hasApiKey: Boolean(getActiveGeminiKey()),
        lockedByEnv: Boolean(process.env.GEMINI_API_KEY),
        model: getActiveGeminiModel()
      },
      onlineMembers: getOnlineMemberIds(),
      security: {
        authRequired: isAuthRequired(),
        lockedByEnv: isEnvLocked()
      },
      storage: gdrive.getStatus(),
      serverInfo: {
        port: PORT,
        urls: getLanUrls(req)
      }
    });
  }

  // 1b. AI Config & Independent AI Discussion Threads
  if (method === 'POST' && pathname === '/api/ai/config') {
    const body = await readJsonBody(req);
    db.aiConfig = db.aiConfig || { apiKey: null, model: 'gemini-2.5-flash' };
    if (typeof body.model === 'string' && body.model.trim()) {
      db.aiConfig.model = body.model.trim().slice(0, 60);
    }
    if ('apiKey' in body && !process.env.GEMINI_API_KEY) {
      const k = String(body.apiKey || '').trim();
      db.aiConfig.apiKey = k || null;
    }
    persistDb();
    const safeCfg = {
      hasApiKey: Boolean(getActiveGeminiKey()),
      lockedByEnv: Boolean(process.env.GEMINI_API_KEY),
      model: getActiveGeminiModel()
    };
    broadcast('ai_config_updated', { aiConfig: safeCfg });
    return sendJson(res, 200, { ok: true, aiConfig: safeCfg });
  }

  if (method === 'POST' && pathname === '/api/ai/threads') {
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const thread = {
      id: uid('ait'),
      title: String(body.title || '新 AI 對話').trim().slice(0, 40) || '新 AI 對話',
      model: getActiveGeminiModel(),
      messages: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.aiThreads.unshift(thread);
    persistDb();
    broadcast('ai_thread_created', { thread });
    return sendJson(res, 201, { thread });
  }

  let aiMatch;
  if (method === 'PUT' && (aiMatch = /^\/api\/ai\/threads\/([^/]+)$/.exec(pathname))) {
    const thread = db.aiThreads.find((t) => t.id === aiMatch[1]);
    if (!thread) return sendJson(res, 404, { error: '找不到此 AI 對話串' });
    const body = await readJsonBody(req);
    if (typeof body.title === 'string' && body.title.trim()) {
      thread.title = body.title.trim().slice(0, 40);
    }
    if (body.clearMessages === true) {
      thread.messages = [];
    }
    thread.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('ai_thread_updated', { thread });
    return sendJson(res, 200, { thread });
  }

  if (method === 'DELETE' && (aiMatch = /^\/api\/ai\/threads\/([^/]+)$/.exec(pathname))) {
    const idx = db.aiThreads.findIndex((t) => t.id === aiMatch[1]);
    if (idx < 0) return sendJson(res, 404, { error: '找不到此 AI 對話串' });
    const [removed] = db.aiThreads.splice(idx, 1);
    persistDb();
    broadcast('ai_thread_deleted', { threadId: removed.id });
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && (aiMatch = /^\/api\/ai\/threads\/([^/]+)\/messages$/.exec(pathname))) {
    const thread = db.aiThreads.find((t) => t.id === aiMatch[1]);
    if (!thread) return sendJson(res, 404, { error: '找不到此 AI 對話串' });
    const body = await readJsonBody(req);
    const text = String(body.text || '').trim();
    const imageUrl = body.imageUrl || null;
    if (!text && !imageUrl) return sendJson(res, 400, { error: '請輸入提問內容' });

    const nowIso = new Date().toISOString();
    const userMsg = {
      id: uid('aim'),
      role: 'user',
      senderId: String(body.senderId || 'm1'),
      text,
      imageUrl,
      createdAt: nowIso
    };
    thread.messages.push(userMsg);

    // Auto-title new threads from first user prompt
    if ((thread.title === '新 AI 對話' || !thread.title) && text) {
      thread.title = text.replace(/\s+/g, ' ').slice(0, 22);
    }
    thread.updatedAt = nowIso;
    persistDb();
    broadcast('ai_thread_updated', { thread });

    // Generate AI reply (real Gemini API or offline structured demo)
    const reply = await generateAiAssistantReply(thread, imageUrl);
    const aiMsg = {
      id: uid('aim'),
      role: 'assistant',
      senderId: 'ai',
      text: reply.text,
      imageUrl: null,
      model: reply.model,
      mode: reply.mode,
      createdAt: new Date().toISOString()
    };
    thread.messages.push(aiMsg);
    thread.model = reply.model;
    thread.updatedAt = aiMsg.createdAt;
    persistDb();
    broadcast('ai_thread_updated', { thread });

    return sendJson(res, 201, { thread, userMessage: userMsg, assistantMessage: aiMsg });
  }

  // 2. SSE Events stream
  if (method === 'GET' && pathname === '/api/events') {
    const memberId = urlObj.searchParams.get('memberId') || '';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const client = { res, memberId };
    sseClients.add(client);
    broadcast('presence', { onlineMembers: getOnlineMemberIds() });

    req.on('close', () => {
      sseClients.delete(client);
      broadcast('presence', { onlineMembers: getOnlineMemberIds() });
    });
    return;
  }

  // 3. Binary file streaming upload
  if (method === 'POST' && pathname === '/api/upload') {
    const rawName = urlObj.searchParams.get('name') || 'file';
    const rawMime = urlObj.searchParams.get('mime') || 'application/octet-stream';
    const prefix = (urlObj.searchParams.get('prefix') || 'media').replace(/[^a-z0-9_-]/gi, '').slice(0, 12) || 'media';
    const ext = safeExtFromNameOrMime(rawName, rawMime);
    const filename = `${uid(prefix)}${ext}`;
    const fullPath = path.join(UPLOADS_DIR, filename);

    let size = 0;
    let aborted = false;
    const ws = fs.createWriteStream(fullPath);

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES && !aborted) {
        aborted = true;
        ws.destroy();
        fs.unlink(fullPath, () => {});
        sendJson(res, 413, { error: '檔案超過 150MB 上限' });
        req.destroy();
      }
    });

    req.pipe(ws);

    ws.on('finish', () => {
      if (aborted) return;
      if (gdrive.enabled) {
        gdrive.uploadFileFromDisk(fullPath, filename, rawMime).catch(() => {});
      }
      sendJson(res, 200, {
        url: `/uploads/${filename}`,
        name: rawName,
        size,
        mime: rawMime
      });
    });

    ws.on('error', (err) => {
      if (aborted) return;
      aborted = true;
      fs.unlink(fullPath, () => {});
      sendJson(res, 500, { error: err.message });
    });
    return;
  }

  // 4. Typing indicator
  if (method === 'POST' && pathname === '/api/typing') {
    const body = await readJsonBody(req);
    broadcast('typing', {
      memberId: String(body.memberId || ''),
      isTyping: Boolean(body.isTyping)
    });
    return sendJson(res, 200, { ok: true });
  }

  // 5. Messages CRUD + Edit + Unsend + React + Read
  if (method === 'POST' && pathname === '/api/messages') {
    const body = await readJsonBody(req);
    const senderId = String(body.senderId || 'm1');
    const type = String(body.type || 'text');

    const msg = {
      id: uid('msg'),
      senderId,
      type,
      text: String(body.text || ''),
      mediaUrl: body.mediaUrl || null,
      mediaName: body.mediaName || null,
      mediaSize: typeof body.mediaSize === 'number' ? body.mediaSize : null,
      mediaMime: body.mediaMime || null,
      duration: typeof body.duration === 'number' ? body.duration : null,
      waveform: Array.isArray(body.waveform) ? body.waveform.slice(0, 64) : null,
      sticker: body.sticker || null,
      cardRef: body.cardRef || null,
      replyTo: body.replyTo || null,
      reactions: {},
      readBy: senderId === 'system' ? [] : [senderId],
      unsent: false,
      editedAt: null,
      createdAt: new Date().toISOString()
    };

    db.messages.push(msg);
    persistDb();
    broadcast('message_created', { message: msg });
    return sendJson(res, 201, { message: msg });
  }

  if (method === 'POST' && pathname === '/api/messages/read') {
    const body = await readJsonBody(req);
    const memberId = String(body.memberId || '');
    if (!memberId) return sendJson(res, 400, { error: 'memberId required' });

    const updatedIds = [];
    for (const msg of db.messages) {
      if (msg.senderId !== 'system' && !msg.readBy.includes(memberId)) {
        msg.readBy.push(memberId);
        updatedIds.push(msg.id);
      }
    }
    if (updatedIds.length > 0) {
      persistDb();
      broadcast('messages_read', { memberId, messageIds: updatedIds });
    }
    return sendJson(res, 200, { updatedCount: updatedIds.length });
  }

  let match;
  if (method === 'PUT' && (match = /^\/api\/messages\/([^/]+)$/.exec(pathname))) {
    const msg = db.messages.find((m) => m.id === match[1]);
    if (!msg) return sendJson(res, 404, { error: '找不到該則訊息' });
    if (msg.unsent) return sendJson(res, 400, { error: '已收回的訊息無法編輯' });
    const body = await readJsonBody(req);
    const memberId = String(body.memberId || '');
    if (memberId && msg.senderId !== memberId) {
      return sendJson(res, 403, { error: '只能編輯自己傳送的訊息' });
    }
    const nextText = String(body.text ?? '').trim();
    if (msg.type === 'text' && !nextText) {
      return sendJson(res, 400, { error: '訊息內容不能為空白' });
    }
    msg.text = nextText;
    msg.editedAt = new Date().toISOString();
    persistDb();
    broadcast('message_updated', { message: msg });
    return sendJson(res, 200, { message: msg });
  }

  if (method === 'POST' && (match = /^\/api\/messages\/([^/]+)\/react$/.exec(pathname))) {
    const msg = db.messages.find((m) => m.id === match[1]);
    if (!msg) return sendJson(res, 404, { error: 'Message not found' });
    const body = await readJsonBody(req);
    const memberId = String(body.memberId || '');
    const emoji = String(body.emoji || '');
    if (!memberId || !emoji) return sendJson(res, 400, { error: 'Invalid input' });

    msg.reactions = msg.reactions || {};
    const list = msg.reactions[emoji] || [];
    const idx = list.indexOf(memberId);
    if (idx >= 0) {
      list.splice(idx, 1);
      if (list.length === 0) delete msg.reactions[emoji];
    } else {
      list.push(memberId);
      msg.reactions[emoji] = list;
    }
    persistDb();
    broadcast('message_updated', { message: msg });
    return sendJson(res, 200, { message: msg });
  }

  if (method === 'POST' && (match = /^\/api\/messages\/([^/]+)\/unsend$/.exec(pathname))) {
    const msg = db.messages.find((m) => m.id === match[1]);
    if (!msg) return sendJson(res, 404, { error: 'Message not found' });
    const body = await readJsonBody(req);
    const memberId = String(body.memberId || '');
    if (memberId && msg.senderId !== memberId) {
      return sendJson(res, 403, { error: '只能收回自己傳送的訊息' });
    }
    msg.unsent = true;
    msg.text = '';
    msg.mediaUrl = null;
    msg.sticker = null;
    msg.cardRef = null;
    msg.reactions = {};
    persistDb();
    broadcast('message_updated', { message: msg });
    return sendJson(res, 200, { message: msg });
  }

  // 6. Group Settings & Announcement
  if (method === 'POST' && pathname === '/api/group') {
    const body = await readJsonBody(req);
    if (typeof body.name === 'string' && body.name.trim()) {
      db.group.name = body.name.trim().slice(0, 40);
    }
    if (typeof body.wallpaper === 'string') {
      db.group.wallpaper = body.wallpaper;
    }
    if ('announcement' in body) {
      db.group.announcement = body.announcement;
    }
    persistDb();
    broadcast('group_updated', { group: db.group });
    return sendJson(res, 200, { group: db.group });
  }

  // 7. Member Profile Updates
  if (method === 'PUT' && (match = /^\/api\/members\/([^/]+)$/.exec(pathname))) {
    const member = db.members.find((m) => m.id === match[1]);
    if (!member) return sendJson(res, 404, { error: 'Member not found' });
    const body = await readJsonBody(req);
    if (typeof body.name === 'string' && body.name.trim()) {
      member.name = body.name.trim().slice(0, 20);
    }
    if (typeof body.bio === 'string') {
      member.bio = body.bio.trim().slice(0, 60);
    }
    if (typeof body.color === 'string') {
      member.color = body.color;
    }
    if (typeof body.avatarDataUrl === 'string' && body.avatarDataUrl.startsWith('data:')) {
      const saved = saveDataUrlFile(body.avatarDataUrl, 'avatar');
      member.avatar = saved.url;
    } else if (body.avatar === null) {
      member.avatar = null;
    }
    persistDb();
    broadcast('member_updated', { member });
    return sendJson(res, 200, { member });
  }

  // 8. Notes
  if (method === 'POST' && pathname === '/api/notes') {
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const note = {
      id: uid('note'),
      authorId: String(body.authorId || 'm1'),
      title: String(body.title || '').trim().slice(0, 80),
      content: String(body.content || '').trim(),
      images: Array.isArray(body.images) ? body.images : [],
      pinned: Boolean(body.pinned),
      likes: [],
      comments: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.notes.unshift(note);

    let cardMsg = null;
    if (body.shareToChat !== false) {
      const author = db.members.find((m) => m.id === note.authorId);
      cardMsg = {
        id: uid('msg'),
        senderId: note.authorId,
        type: 'note_card',
        text: `${author ? author.name : '成員'} 建立了記事本：${note.title || note.content.slice(0, 24)}`,
        mediaUrl: note.images[0]?.url || null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: null,
        cardRef: {
          noteId: note.id,
          title: note.title || '群組記事本',
          preview: note.content.slice(0, 120)
        },
        replyTo: null,
        reactions: {},
        readBy: [note.authorId],
        unsent: false,
        editedAt: null,
        createdAt: nowIso
      };
      db.messages.push(cardMsg);
    }

    persistDb();
    broadcast('note_created', { note });
    if (cardMsg) broadcast('message_created', { message: cardMsg });
    return sendJson(res, 201, { note, message: cardMsg });
  }

  if (method === 'PUT' && (match = /^\/api\/notes\/([^/]+)$/.exec(pathname))) {
    const note = db.notes.find((n) => n.id === match[1]);
    if (!note) return sendJson(res, 404, { error: 'Note not found' });
    const body = await readJsonBody(req);
    if (typeof body.title === 'string') note.title = body.title.trim().slice(0, 80);
    if (typeof body.content === 'string') note.content = body.content.trim();
    if (Array.isArray(body.images)) note.images = body.images;
    if (typeof body.pinned === 'boolean') note.pinned = body.pinned;
    note.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('note_updated', { note });
    return sendJson(res, 200, { note });
  }

  if (method === 'DELETE' && (match = /^\/api\/notes\/([^/]+)$/.exec(pathname))) {
    const idx = db.notes.findIndex((n) => n.id === match[1]);
    if (idx < 0) return sendJson(res, 404, { error: 'Note not found' });
    const [removed] = db.notes.splice(idx, 1);
    persistDb();
    broadcast('note_deleted', { noteId: removed.id });
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && (match = /^\/api\/notes\/([^/]+)\/like$/.exec(pathname))) {
    const note = db.notes.find((n) => n.id === match[1]);
    if (!note) return sendJson(res, 404, { error: 'Note not found' });
    const body = await readJsonBody(req);
    const memberId = String(body.memberId || '');
    const idx = note.likes.indexOf(memberId);
    if (idx >= 0) note.likes.splice(idx, 1);
    else if (memberId) note.likes.push(memberId);
    persistDb();
    broadcast('note_updated', { note });
    return sendJson(res, 200, { note });
  }

  if (method === 'POST' && (match = /^\/api\/notes\/([^/]+)\/comments$/.exec(pathname))) {
    const note = db.notes.find((n) => n.id === match[1]);
    if (!note) return sendJson(res, 404, { error: 'Note not found' });
    const body = await readJsonBody(req);
    const text = String(body.text || '').trim();
    if (!text) return sendJson(res, 400, { error: 'Empty comment' });
    const comment = {
      id: uid('cmt'),
      authorId: String(body.authorId || 'm1'),
      text,
      createdAt: new Date().toISOString()
    };
    note.comments.push(comment);
    note.updatedAt = comment.createdAt;
    persistDb();
    broadcast('note_updated', { note });
    return sendJson(res, 201, { note, comment });
  }

  // 9. Albums
  if (method === 'POST' && pathname === '/api/albums') {
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const creatorId = String(body.creatorId || 'm1');
    const title = String(body.title || '未命名相簿').trim().slice(0, 50);
    const photos = Array.isArray(body.photos)
      ? body.photos.map((p) => ({
          id: uid('pho'),
          url: p.url,
          name: p.name || 'photo.jpg',
          uploaderId: p.uploaderId || creatorId,
          createdAt: nowIso
        }))
      : [];

    const album = {
      id: uid('alb'),
      title,
      creatorId,
      photos,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.albums.unshift(album);

    let cardMsg = null;
    if (body.shareToChat !== false) {
      const author = db.members.find((m) => m.id === creatorId);
      cardMsg = {
        id: uid('msg'),
        senderId: creatorId,
        type: 'album_card',
        text: `${author ? author.name : '成員'} 建立了相簿「${album.title}」（${photos.length} 張照片）`,
        mediaUrl: photos[0]?.url || null,
        mediaName: null,
        mediaSize: null,
        mediaMime: null,
        duration: null,
        waveform: null,
        sticker: null,
        cardRef: {
          albumId: album.id,
          title: album.title,
          coverUrl: photos[0]?.url || null,
          photoCount: photos.length
        },
        replyTo: null,
        reactions: {},
        readBy: [creatorId],
        unsent: false,
        editedAt: null,
        createdAt: nowIso
      };
      db.messages.push(cardMsg);
    }

    persistDb();
    broadcast('album_created', { album });
    if (cardMsg) broadcast('message_created', { message: cardMsg });
    return sendJson(res, 201, { album, message: cardMsg });
  }

  if (method === 'PUT' && (match = /^\/api\/albums\/([^/]+)$/.exec(pathname))) {
    const album = db.albums.find((a) => a.id === match[1]);
    if (!album) return sendJson(res, 404, { error: 'Album not found' });
    const body = await readJsonBody(req);
    if (typeof body.title === 'string' && body.title.trim()) {
      album.title = body.title.trim().slice(0, 50);
    }
    album.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('album_updated', { album });
    return sendJson(res, 200, { album });
  }

  if (method === 'DELETE' && (match = /^\/api\/albums\/([^/]+)$/.exec(pathname))) {
    const idx = db.albums.findIndex((a) => a.id === match[1]);
    if (idx < 0) return sendJson(res, 404, { error: 'Album not found' });
    const [removed] = db.albums.splice(idx, 1);
    persistDb();
    broadcast('album_deleted', { albumId: removed.id });
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && (match = /^\/api\/albums\/([^/]+)\/photos$/.exec(pathname))) {
    const album = db.albums.find((a) => a.id === match[1]);
    if (!album) return sendJson(res, 404, { error: 'Album not found' });
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const uploaderId = String(body.uploaderId || 'm1');
    const incoming = Array.isArray(body.photos) ? body.photos : [];
    const added = incoming.map((p) => ({
      id: uid('pho'),
      url: p.url,
      name: p.name || 'photo.jpg',
      uploaderId,
      createdAt: nowIso
    }));
    album.photos.unshift(...added);
    album.updatedAt = nowIso;
    persistDb();
    broadcast('album_updated', { album });
    return sendJson(res, 200, { album, added });
  }

  if (method === 'DELETE' && (match = /^\/api\/albums\/([^/]+)\/photos\/([^/]+)$/.exec(pathname))) {
    const album = db.albums.find((a) => a.id === match[1]);
    if (!album) return sendJson(res, 404, { error: 'Album not found' });
    const idx = album.photos.findIndex((p) => p.id === match[2]);
    if (idx < 0) return sendJson(res, 404, { error: 'Photo not found' });
    album.photos.splice(idx, 1);
    album.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('album_updated', { album });
    return sendJson(res, 200, { album });
  }

  // 10. Sticker Packs
  if (method === 'POST' && pathname === '/api/sticker-packs') {
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const authorId = String(body.authorId || 'm1');
    const name = String(body.name || '未命名貼圖組').trim().slice(0, 30) || '未命名貼圖組';
    const description = String(body.description || '').trim().slice(0, 80);

    const incomingStickers = Array.isArray(body.stickers) ? body.stickers : [];
    const stickers = [];
    for (const s of incomingStickers) {
      const url = resolveIncomingImage(s.url, s.dataUrl, 'stk');
      if (!url) continue;
      stickers.push({
        id: uid('stk'),
        name: String(s.name || '貼圖').trim().slice(0, 24) || '貼圖',
        url,
        creatorId: authorId,
        createdAt: nowIso
      });
    }

    const coverUrl = resolveIncomingImage(body.coverUrl, body.coverDataUrl, 'pack_cover') || stickers[0]?.url || null;
    const iconUrl = resolveIncomingImage(body.iconUrl, body.iconDataUrl, 'pack_icon') || coverUrl || stickers[0]?.url || null;

    const pack = {
      id: uid('pack'),
      name,
      description,
      authorId,
      coverUrl,
      iconUrl,
      stickers,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    db.stickerPacks.unshift(pack);
    persistDb();
    broadcast('sticker_pack_created', { pack });
    return sendJson(res, 201, { pack });
  }

  if (method === 'PUT' && (match = /^\/api\/sticker-packs\/([^/]+)$/.exec(pathname))) {
    const pack = db.stickerPacks.find((p) => p.id === match[1]);
    if (!pack) return sendJson(res, 404, { error: '找不到此貼圖組' });
    const body = await readJsonBody(req);
    if (typeof body.name === 'string' && body.name.trim()) {
      pack.name = body.name.trim().slice(0, 30);
    }
    if (typeof body.description === 'string') {
      pack.description = body.description.trim().slice(0, 80);
    }
    const nextCover = resolveIncomingImage(body.coverUrl, body.coverDataUrl, 'pack_cover');
    if (nextCover) pack.coverUrl = nextCover;
    const nextIcon = resolveIncomingImage(body.iconUrl, body.iconDataUrl, 'pack_icon');
    if (nextIcon) pack.iconUrl = nextIcon;

    pack.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('sticker_pack_updated', { pack });
    return sendJson(res, 200, { pack });
  }

  if (method === 'DELETE' && (match = /^\/api\/sticker-packs\/([^/]+)$/.exec(pathname))) {
    const idx = db.stickerPacks.findIndex((p) => p.id === match[1]);
    if (idx < 0) return sendJson(res, 404, { error: '找不到此貼圖組' });
    const [removed] = db.stickerPacks.splice(idx, 1);
    persistDb();
    broadcast('sticker_pack_deleted', { packId: removed.id });
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && (match = /^\/api\/sticker-packs\/([^/]+)\/stickers$/.exec(pathname))) {
    const pack = db.stickerPacks.find((p) => p.id === match[1]);
    if (!pack) return sendJson(res, 404, { error: '找不到此貼圖組' });
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const creatorId = String(body.creatorId || 'm1');
    const incoming = Array.isArray(body.stickers) ? body.stickers : [body];
    const added = [];

    for (const s of incoming) {
      const url = resolveIncomingImage(s.url, s.dataUrl, 'stk');
      if (!url) continue;
      const item = {
        id: uid('stk'),
        name: String(s.name || '貼圖').trim().slice(0, 24) || '貼圖',
        url,
        creatorId,
        createdAt: nowIso
      };
      pack.stickers.push(item);
      added.push(item);
    }

    if (!pack.coverUrl && added[0]) pack.coverUrl = added[0].url;
    if (!pack.iconUrl && added[0]) pack.iconUrl = added[0].url;
    pack.updatedAt = nowIso;

    persistDb();
    broadcast('sticker_pack_updated', { pack });
    return sendJson(res, 201, { pack, added });
  }

  if (method === 'DELETE' && (match = /^\/api\/sticker-packs\/([^/]+)\/stickers\/([^/]+)$/.exec(pathname))) {
    const pack = db.stickerPacks.find((p) => p.id === match[1]);
    if (!pack) return sendJson(res, 404, { error: '找不到此貼圖組' });
    const idx = pack.stickers.findIndex((s) => s.id === match[2]);
    if (idx < 0) return sendJson(res, 404, { error: '找不到該張貼圖' });
    pack.stickers.splice(idx, 1);
    pack.updatedAt = new Date().toISOString();
    persistDb();
    broadcast('sticker_pack_updated', { pack });
    return sendJson(res, 200, { pack });
  }

  return sendJson(res, 404, { error: 'API endpoint not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }

    if (pathname.startsWith('/uploads/')) {
      if (!isRequestAuthenticated(req)) {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Unauthorized');
        return;
      }
      const safeName = path.basename(pathname);
      const filePath = path.join(UPLOADS_DIR, safeName);
      if (!fs.existsSync(filePath) && gdrive.enabled) {
        await gdrive.restoreFileToDisk(safeName);
      }
      serveFileWithRange(req, res, filePath, 'private, max-age=86400');
      return;
    }

    let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolved = path.resolve(PUBLIC_DIR, relPath);
    if (!resolved.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    serveFileWithRange(req, res, resolved, 'no-cache');
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Internal Server Error' });
    }
  }
});

async function gracefulShutdown() {
  try {
    saveDbSync();
    if (gdrive.enabled) {
      await Promise.race([
        gdrive.flushDbSync(),
        new Promise((r) => setTimeout(r, 3500))
      ]);
    }
  } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

async function startServer() {
  const hydrated = await gdrive.hydrateDbOnStartup(DB_PATH);
  loadDb();
  if (gdrive.enabled && !hydrated) {
    // First-time bootstrap: upload initial DB and sample SVG files to Google Drive
    gdrive.scheduleDbSync(db, true).catch(() => {});
    for (const f of ['sample_picnic.svg', 'sample_sunset.svg']) {
      const fp = path.join(UPLOADS_DIR, f);
      if (fs.existsSync(fp)) gdrive.uploadFileFromDisk(fp, f, 'image/svg+xml').catch(() => {});
    }
  }

  server.listen(PORT, HOST, () => {
    console.log('===============================================');
    console.log('  Trio AI Workspace 已啟動');
    console.log(`  DATA_DIR: ${DATA_DIR}`);
    console.log(`  雲端儲存: ${gdrive.enabled ? 'Google 雲端硬碟同步已啟用' : '本機磁碟模式'}`);
    console.log(`  通關密碼保護: ${isAuthRequired() ? '已啟用' : '未啟用（可於設定或 ACCESS_CODE 環境變數啟用）'}`);
    for (const u of getLanUrls()) {
      console.log(`  -> ${u}`);
    }
    console.log('===============================================');
  });
}

startServer();
