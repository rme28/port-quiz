'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_USERS = (process.env.ADMIN_USERS || '')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const SESSION_DAYS = 30;

/* ------------------------------------------------------------------ */
/* Base de donnees                                                     */
/* ------------------------------------------------------------------ */

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'portquiz.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL,
    avatar TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ports (
    port INTEGER PRIMARY KEY,
    label TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS scores (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    score INTEGER NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    best_combo INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS scores_mode_score ON scores(mode, score DESC);
  CREATE INDEX IF NOT EXISTS scores_user ON scores(user_id);
`);

if (db.prepare('SELECT COUNT(*) n FROM ports').get().n === 0) {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'ports.seed.json'), 'utf8'));
  const ins = db.prepare('INSERT INTO ports (port, label) VALUES (?, ?)');
  for (const [p, label] of Object.entries(seed)) ins.run(Number(p), label);
}

const q = {
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (username, pass_hash, avatar, color, created_at) VALUES (?, ?, ?, ?, ?)'),
  updateLook: db.prepare('UPDATE users SET avatar = ?, color = ? WHERE id = ?'),
  insertSession: db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  ports: db.prepare('SELECT port, label FROM ports ORDER BY port'),
  portGet: db.prepare('SELECT port, label FROM ports WHERE port = ?'),
  portUpsert: db.prepare('INSERT INTO ports (port, label) VALUES (?, ?) ON CONFLICT(port) DO UPDATE SET label = excluded.label'),
  portDelete: db.prepare('DELETE FROM ports WHERE port = ?'),
  insertScore: db.prepare(`INSERT INTO scores (user_id, mode, score, correct, total, best_combo, duration_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  board: db.prepare(`
    SELECT u.username, u.avatar, u.color, MAX(s.score) AS score, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ?
    GROUP BY s.user_id
    ORDER BY score DESC, MIN(s.created_at) ASC
    LIMIT ?`),
  bestOf: db.prepare('SELECT MAX(score) AS best FROM scores WHERE user_id = ? AND mode = ? AND created_at >= ?'),
  rankAbove: db.prepare(`
    SELECT COUNT(*) AS n FROM (
      SELECT MAX(score) AS best FROM scores WHERE mode = ? AND created_at >= ? GROUP BY user_id
    ) WHERE best > ?`),
  top: db.prepare(`
    SELECT u.username, u.avatar, u.color, s.score, s.created_at
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ?
    ORDER BY s.score DESC, s.created_at ASC LIMIT 1`),
  userStats: db.prepare(`
    SELECT mode, MAX(score) AS best, COUNT(*) AS games, SUM(correct) AS correct, SUM(total) AS total
    FROM scores WHERE user_id = ? GROUP BY mode`),
  counts: db.prepare('SELECT (SELECT COUNT(*) FROM users) AS players, (SELECT COUNT(*) FROM scores) AS games'),
};

/* ------------------------------------------------------------------ */
/* Comptes et sessions                                                 */
/* ------------------------------------------------------------------ */

const AVATARS = ['anchor', 'terminal', 'server', 'router', 'satellite', 'shield', 'key', 'bolt',
  'rocket', 'ghost', 'crown', 'planet', 'flame', 'compass', 'cube', 'chip', 'wave', 'cat', 'bug', 'skull'];
const COLORS = ['#ff5f1f', '#f2b134', '#e5484d', '#2fa37c', '#3d8bd9', '#8e6cd8', '#e0629a', '#22b8c7', '#c9d1d9', '#7bc043'];

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 32);
  return salt.toString('hex') + ':' + hash.toString('hex');
}

function checkPassword(pw, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 32);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

function publicUser(u) {
  return {
    username: u.username,
    avatar: u.avatar,
    color: u.color,
    admin: ADMIN_USERS.includes(u.username.toLowerCase()),
  };
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isHttps(req) {
  return req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted === true;
}

function setSessionCookie(req, res, token, maxAge) {
  const parts = [`pq_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function openSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  q.insertSession.run(token, userId, Date.now() + SESSION_DAYS * 86400e3);
  setSessionCookie(req, res, token, SESSION_DAYS * 86400);
}

function currentUser(req) {
  const token = parseCookies(req).pq_session;
  if (!token) return null;
  const s = q.session.get(token);
  if (!s || s.expires_at < Date.now()) return null;
  return q.userById.get(s.user_id) || null;
}

/* Limiteur simple pour les tentatives de connexion */
const attempts = new Map();
function rateLimited(req, key, max, windowMs) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = key + ':' + ip;
  const now = Date.now();
  const entry = attempts.get(k);
  if (!entry || entry.reset < now) {
    attempts.set(k, { n: 1, reset: now + windowMs });
    return false;
  }
  entry.n += 1;
  return entry.n > max;
}

/* ------------------------------------------------------------------ */
/* Moteur de jeu (cote serveur, les scores ne peuvent pas etre forges) */
/* ------------------------------------------------------------------ */

const MODES = {
  classic: { lives: 3, duration: 0 },
  sudden: { lives: 1, duration: 0 },
  chrono: { lives: 0, duration: 120e3 },
};
const CHRONO_PENALTY = 5e3;
const games = new Map();

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function portRange(p) {
  if (p < 100) return 'Port bien connu, inférieur à 100';
  if (p < 1024) return 'Port système, entre 100 et 1023';
  return 'Port enregistré, au dessus de 1023';
}

function buildQuestion(game) {
  if (game.queue.length === 0) game.queue = shuffle(game.pool);
  const target = game.queue.pop();
  const kind = (game.pool.length >= 4 && crypto.randomInt(100) < 40) ? 'pick' : 'type';
  const qn = { kind, target, issuedAt: Date.now(), hinted: false };
  if (kind === 'pick') {
    const others = shuffle(game.pool.filter(p => p.port !== target.port)).slice(0, 3);
    qn.options = shuffle([target, ...others]);
  }
  game.index += 1;
  game.current = qn;
  return publicQuestion(game);
}

function publicQuestion(game) {
  const c = game.current;
  const out = { n: game.index, kind: c.kind };
  if (c.kind === 'type') out.label = c.target.label;
  else {
    out.port = c.target.port;
    out.options = c.options.map(o => o.label);
  }
  return out;
}

function speedBonus(ms) {
  const s = ms / 1000;
  if (s <= 2) return 100;
  if (s >= 12) return 0;
  return Math.round(100 * (1 - (s - 2) / 10));
}

function multiplier(streak) {
  return 1 + 0.25 * Math.min(streak, 8);
}

function gameState(game) {
  const out = {
    score: game.score,
    combo: game.streak,
    multiplier: multiplier(game.streak),
    correct: game.correct,
    answered: game.answered,
    lives: game.lives,
    total: game.mode === 'chrono' ? null : game.pool.length,
  };
  if (game.mode === 'chrono') out.remainingMs = Math.max(0, game.deadline - Date.now());
  return out;
}

function finishGame(game) {
  if (game.finished) return game.result;
  game.finished = true;
  games.delete(game.id);
  const now = Date.now();
  let bonus = 0;
  if (game.mode !== 'chrono' && game.lives > 0 && game.answered === game.pool.length) {
    bonus = game.lives * 250;
    game.score += bonus;
  }
  const duration = now - game.startedAt;
  const prevBest = q.bestOf.get(game.userId, game.mode, 0).best;
  const prevTop = q.top.get(game.mode, 0);
  q.insertScore.run(game.userId, game.mode, game.score, game.correct, game.answered, game.bestStreak, duration, now);
  const rank = q.rankAbove.get(game.mode, 0, game.score).n + 1;
  game.result = {
    mode: game.mode,
    score: game.score,
    correct: game.correct,
    answered: game.answered,
    bestCombo: game.bestStreak,
    durationMs: duration,
    livesBonus: bonus,
    personalBest: prevBest === null || game.score > prevBest,
    previousBest: prevBest,
    worldRecord: game.score > 0 && (!prevTop || game.score > prevTop.score),
    rank,
    mistakes: game.mistakes,
  };
  return game.result;
}

/* Nettoyage periodique des parties abandonnees et des sessions expirees */
setInterval(() => {
  const now = Date.now();
  for (const [id, g] of games) if (now - g.touchedAt > 30 * 60e3) games.delete(id);
  for (const [k, e] of attempts) if (e.reset < now) attempts.delete(k);
  q.purgeSessions.run(now);
}, 60e3).unref();

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 16384) { reject(new HttpError(413, 'Requête trop volumineuse')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'JSON invalide')); }
    });
    req.on('error', reject);
  });
}

function requireUser(req) {
  const u = currentUser(req);
  if (!u) throw new HttpError(401, 'Connexion requise');
  return u;
}

function requireAdmin(req) {
  const u = requireUser(req);
  if (!publicUser(u).admin) throw new HttpError(403, 'Réservé aux administrateurs');
  return u;
}

function since(period) {
  if (period !== 'week') return 0;
  return Date.now() - 7 * 86400e3;
}

function validLook(avatar, color) {
  if (!AVATARS.includes(avatar)) throw new HttpError(400, 'Avatar inconnu');
  if (!COLORS.includes(color)) throw new HttpError(400, 'Couleur inconnue');
}

const routes = {
  'GET /api/me': (req) => {
    const u = currentUser(req);
    if (!u) return { user: null };
    const stats = {};
    for (const r of q.userStats.all(u.id)) stats[r.mode] = r;
    return { user: publicUser(u), stats };
  },

  'POST /api/register': async (req, res) => {
    if (rateLimited(req, 'register', 10, 3600e3)) throw new HttpError(429, 'Trop de comptes créés, réessaie plus tard');
    const { username = '', password = '', avatar, color } = await readJson(req);
    const name = String(username).trim();
    if (!/^[A-Za-z0-9_.-]{3,16}$/.test(name)) throw new HttpError(400, 'Pseudo : 3 à 16 caractères (lettres, chiffres, . _ -)');
    if (String(password).length < 6 || String(password).length > 128) throw new HttpError(400, 'Mot de passe : 6 caractères minimum');
    validLook(avatar, color);
    if (q.userByName.get(name)) throw new HttpError(409, 'Ce pseudo est déjà pris');
    const r = q.insertUser.run(name, hashPassword(String(password)), avatar, color, Date.now());
    openSession(req, res, Number(r.lastInsertRowid));
    return { user: publicUser(q.userById.get(Number(r.lastInsertRowid))), stats: {} };
  },

  'POST /api/login': async (req, res) => {
    if (rateLimited(req, 'login', 20, 15 * 60e3)) throw new HttpError(429, 'Trop de tentatives, patiente quelques minutes');
    const { username = '', password = '' } = await readJson(req);
    const u = q.userByName.get(String(username).trim());
    if (!u || !checkPassword(String(password), u.pass_hash)) throw new HttpError(401, 'Pseudo ou mot de passe incorrect');
    openSession(req, res, u.id);
    const stats = {};
    for (const r of q.userStats.all(u.id)) stats[r.mode] = r;
    return { user: publicUser(u), stats };
  },

  'POST /api/logout': (req, res) => {
    const token = parseCookies(req).pq_session;
    if (token) q.deleteSession.run(token);
    setSessionCookie(req, res, '', 0);
    return { ok: true };
  },

  'PATCH /api/me': async (req) => {
    const u = requireUser(req);
    const { avatar, color } = await readJson(req);
    validLook(avatar, color);
    q.updateLook.run(avatar, color, u.id);
    return { user: publicUser(q.userById.get(u.id)) };
  },

  'GET /api/ports': () => ({ ports: q.ports.all() }),

  'PUT /api/ports': async (req) => {
    requireAdmin(req);
    const { port, label, previous } = await readJson(req);
    const p = Number(port);
    const text = String(label || '').trim();
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'Le port doit être compris entre 1 et 65535');
    if (!text || text.length > 120) throw new HttpError(400, 'Description vide ou trop longue');
    if (previous !== undefined && Number(previous) !== p) {
      if (q.portGet.get(p)) throw new HttpError(409, `Le port ${p} existe déjà`);
      q.portDelete.run(Number(previous));
    }
    q.portUpsert.run(p, text);
    return { ports: q.ports.all() };
  },

  'DELETE /api/ports': async (req) => {
    requireAdmin(req);
    const { port } = await readJson(req);
    if (q.ports.all().length <= 4) throw new HttpError(400, 'Il faut garder au moins 4 ports');
    q.portDelete.run(Number(port));
    return { ports: q.ports.all() };
  },

  'GET /api/leaderboard': (req, res, url) => {
    const mode = url.searchParams.get('mode');
    if (!MODES[mode]) throw new HttpError(400, 'Mode inconnu');
    const from = since(url.searchParams.get('period'));
    const rows = q.board.all(mode, from, 20);
    let me = null;
    const u = currentUser(req);
    if (u) {
      const best = q.bestOf.get(u.id, mode, from).best;
      if (best !== null) me = { score: best, rank: q.rankAbove.get(mode, from, best).n + 1 };
    }
    return { rows, me };
  },

  'GET /api/overview': () => {
    const weekFrom = since('week');
    const modes = {};
    for (const m of Object.keys(MODES)) {
      modes[m] = { record: q.top.get(m, 0) || null, week: q.top.get(m, weekFrom) || null };
    }
    return { modes, ...q.counts.get(), ports: q.ports.all().length };
  },

  'POST /api/game/start': async (req) => {
    const u = requireUser(req);
    const { mode } = await readJson(req);
    const conf = MODES[mode];
    if (!conf) throw new HttpError(400, 'Mode inconnu');
    for (const [id, g] of games) if (g.userId === u.id) games.delete(id);
    const pool = q.ports.all();
    if (pool.length < 4) throw new HttpError(500, 'Pas assez de ports en base');
    const now = Date.now();
    const game = {
      id: crypto.randomBytes(16).toString('base64url'),
      userId: u.id, mode, pool,
      queue: shuffle(pool),
      lives: conf.lives,
      score: 0, streak: 0, bestStreak: 0, correct: 0, answered: 0, index: 0,
      mistakes: [],
      startedAt: now, touchedAt: now,
      deadline: conf.duration ? now + conf.duration : 0,
    };
    games.set(game.id, game);
    const question = buildQuestion(game);
    return { gameId: game.id, mode, question, state: gameState(game) };
  },

  'POST /api/game/hint': async (req) => {
    const u = requireUser(req);
    const { gameId } = await readJson(req);
    const game = games.get(gameId);
    if (!game || game.userId !== u.id) throw new HttpError(404, 'Partie introuvable');
    const c = game.current;
    c.hinted = true;
    game.touchedAt = Date.now();
    if (c.kind === 'type') return { hint: portRange(c.target.port) };
    const wrong = c.options.map((o, i) => (o.port === c.target.port ? -1 : i)).filter(i => i >= 0);
    return { remove: shuffle(wrong).slice(0, 2) };
  },

  'POST /api/game/answer': async (req) => {
    const u = requireUser(req);
    const { gameId, answer } = await readJson(req);
    const game = games.get(gameId);
    if (!game || game.userId !== u.id) throw new HttpError(404, 'Partie introuvable');
    const now = Date.now();
    game.touchedAt = now;

    if (game.mode === 'chrono' && now > game.deadline + 1500) {
      return { finished: true, timeUp: true, result: finishGame(game), state: gameState(game) };
    }

    const c = game.current;
    let ok;
    let given;
    if (c.kind === 'type') {
      given = String(answer ?? '').trim();
      ok = /^\d{1,5}$/.test(given) && Number(given) === c.target.port;
    } else {
      const idx = Number(answer);
      given = c.options[idx] ? c.options[idx].label : '';
      ok = c.options[idx] && c.options[idx].port === c.target.port;
    }

    game.answered += 1;
    let gained = 0;
    let speed = 0;
    if (ok) {
      speed = speedBonus(now - c.issuedAt);
      const mult = multiplier(game.streak);
      gained = Math.round((100 + speed) * mult * (c.hinted ? 0.5 : 1));
      game.score += gained;
      game.correct += 1;
      game.streak += 1;
      game.bestStreak = Math.max(game.bestStreak, game.streak);
    } else {
      game.streak = 0;
      game.mistakes.push({ port: c.target.port, label: c.target.label, given, kind: c.kind });
      if (game.mode === 'chrono') game.deadline -= CHRONO_PENALTY;
      else game.lives -= 1;
    }

    const expected = c.kind === 'type'
      ? { port: c.target.port }
      : { index: c.options.findIndex(o => o.port === c.target.port), label: c.target.label };

    const out = { correct: !!ok, gained, speed, hinted: c.hinted, expected, penaltyMs: !ok && game.mode === 'chrono' ? CHRONO_PENALTY : 0 };
    const exhausted = game.mode !== 'chrono' && game.answered >= game.pool.length;
    if ((game.mode !== 'chrono' && game.lives <= 0) || exhausted || (game.mode === 'chrono' && Date.now() > game.deadline)) {
      out.finished = true;
      out.result = finishGame(game);
      out.state = gameState(game);
      return out;
    }
    out.state = gameState(game);
    out.question = buildQuestion(game);
    return out;
  },

  'POST /api/game/finish': async (req) => {
    const u = requireUser(req);
    const { gameId } = await readJson(req);
    const game = games.get(gameId);
    if (!game || game.userId !== u.id) throw new HttpError(404, 'Partie introuvable');
    if (game.mode !== 'chrono' || Date.now() < game.deadline - 1500) throw new HttpError(400, 'La partie n\'est pas terminée');
    return { finished: true, result: finishGame(game) };
  },

  'POST /api/game/quit': async (req) => {
    const u = requireUser(req);
    const { gameId } = await readJson(req);
    const game = games.get(gameId);
    if (game && game.userId === u.id) games.delete(gameId);
    return { ok: true };
  },
};

/* Fichiers statiques */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

/* index.html est servi avec une empreinte des fichiers pour forcer la mise a jour du cache */
const ASSET_VERSION = crypto.createHash('sha1')
  .update(['style.css', 'app.js', 'avatars.js'].map(f => fs.readFileSync(path.join(PUBLIC_DIR, f))).join(''))
  .digest('hex').slice(0, 10);
const INDEX_HTML = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
  .replace(/(href|src)="\/(style\.css|app\.js|avatars\.js)"/g, `$1="/$2?v=${ASSET_VERSION}"`);

function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/' || rel === '/index.html' || !path.extname(rel)) {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : INDEX_HTML);
  }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Introuvable'); }
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }

  if (url.pathname.startsWith('/api/')) {
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return send(res, 404, { error: 'Route inconnue' });
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Origine refusée' });
    }
    try {
      const body = await handler(req, res, url);
      return send(res, 200, body);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Erreur interne' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log(`Port Quiz en écoute sur le port ${PORT} (données : ${DATA_DIR})`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
