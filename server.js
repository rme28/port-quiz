'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ROOT_PASSWORD = process.env.ROOT_PASSWORD || '';
const SESSION_DAYS = 30;
const PROTOCOLS = ['TCP', 'UDP', 'TCP/UDP'];
const ASSIGNABLE = ['user', 'isolated', 'admin'];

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

/* Migrations des bases creees par la premiere version */
const columns = table => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
if (!columns('users').includes('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, 'ports.seed.json'), 'utf8'));
if (!columns('ports').includes('protocol')) {
  db.exec("ALTER TABLE ports ADD COLUMN protocol TEXT NOT NULL DEFAULT 'TCP'");
  const set = db.prepare('UPDATE ports SET protocol = ? WHERE port = ?');
  for (const p of SEED) set.run(p.protocol, p.port);
}

function seedPorts() {
  db.exec('DELETE FROM ports');
  const ins = db.prepare('INSERT INTO ports (port, label, protocol) VALUES (?, ?, ?)');
  for (const p of SEED) ins.run(p.port, p.label, p.protocol);
}
if (db.prepare('SELECT COUNT(*) n FROM ports').get().n === 0) seedPorts();

const q = {
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (username, pass_hash, avatar, color, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  updateLook: db.prepare('UPDATE users SET avatar = ?, color = ? WHERE id = ?'),
  updateRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  updatePass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  listUsers: db.prepare(`
    SELECT u.username, u.avatar, u.color, u.role, u.created_at,
      (SELECT COUNT(*) FROM scores s WHERE s.user_id = u.id) AS games
    FROM users u ORDER BY u.role = 'root' DESC, u.created_at ASC`),
  insertSession: db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  ports: db.prepare('SELECT port, label, protocol FROM ports ORDER BY port'),
  portGet: db.prepare('SELECT port, label, protocol FROM ports WHERE port = ?'),
  portInsert: db.prepare('INSERT INTO ports (port, label, protocol) VALUES (?, ?, ?)'),
  portUpdate: db.prepare('UPDATE ports SET port = ?, label = ?, protocol = ? WHERE port = ?'),
  portDelete: db.prepare('DELETE FROM ports WHERE port = ?'),
  insertScore: db.prepare(`INSERT INTO scores (user_id, mode, score, correct, total, best_combo, duration_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  deleteScoresMode: db.prepare('DELETE FROM scores WHERE mode = ?'),
  deleteScoresAll: db.prepare('DELETE FROM scores'),
  deleteScoresUser: db.prepare('DELETE FROM scores WHERE user_id = ?'),
  board: db.prepare(`
    SELECT u.username, u.avatar, u.color, MAX(s.score) AS score, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ? AND u.role != 'isolated'
    GROUP BY s.user_id
    ORDER BY score DESC, MIN(s.created_at) ASC
    LIMIT ?`),
  boardSelf: db.prepare(`
    SELECT u.username, u.avatar, u.color, MAX(s.score) AS score, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ? AND s.user_id = ?
    GROUP BY s.user_id`),
  bestOf: db.prepare('SELECT MAX(score) AS best FROM scores WHERE user_id = ? AND mode = ? AND created_at >= ?'),
  rankAbove: db.prepare(`
    SELECT COUNT(*) AS n FROM (
      SELECT MAX(s.score) AS best FROM scores s JOIN users u ON u.id = s.user_id
      WHERE s.mode = ? AND s.created_at >= ? AND u.role != 'isolated' GROUP BY s.user_id
    ) WHERE best > ?`),
  top: db.prepare(`
    SELECT u.username, u.avatar, u.color, s.score, s.created_at
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ? AND u.role != 'isolated'
    ORDER BY s.score DESC, s.created_at ASC LIMIT 1`),
  topSelf: db.prepare(`
    SELECT u.username, u.avatar, u.color, s.score, s.created_at
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ? AND s.user_id = ?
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
const COLORS = ['#ff7a1a', '#f5b82e', '#ef5350', '#35b872', '#3d8fe0', '#9166e0', '#e25d9c', '#1fb5c4', '#c8ced6', '#7cbf3a'];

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

/* Compte super administrateur, cree ou mis a jour au demarrage */
if (ROOT_PASSWORD) {
  const root = q.userByName.get('root');
  if (!root) q.insertUser.run('root', hashPassword(ROOT_PASSWORD), 'crown', '#f5b82e', 'root', Date.now());
  else {
    if (!checkPassword(ROOT_PASSWORD, root.pass_hash)) q.updatePass.run(hashPassword(ROOT_PASSWORD), root.id);
    if (root.role !== 'root') q.updateRole.run('root', root.id);
  }
} else {
  console.warn('ROOT_PASSWORD non défini : le compte root n\'est pas créé.');
}

function publicUser(u) {
  return {
    username: u.username,
    avatar: u.avatar,
    color: u.color,
    role: u.role,
    admin: u.role === 'admin' || u.role === 'root',
    root: u.role === 'root',
    isolated: u.role === 'isolated',
  };
}

function statsOf(userId) {
  const stats = {};
  for (const r of q.userStats.all(userId)) stats[r.mode] = r;
  return stats;
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* cookie illisible */ }
    }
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

function checkUsername(name) {
  if (!/^[A-Za-z0-9_.-]{3,16}$/.test(name)) throw new HttpError(400, 'Pseudo : 3 à 16 caractères (lettres, chiffres, point, tiret bas)');
  if (name.toLowerCase() === 'root') throw new HttpError(400, 'Ce pseudo est réservé');
  if (q.userByName.get(name)) throw new HttpError(409, 'Ce pseudo est déjà pris');
}

function checkPasswordRules(pw) {
  if (pw.length < 6 || pw.length > 128) throw new HttpError(400, 'Mot de passe : 6 caractères minimum');
}

/* ------------------------------------------------------------------ */
/* Temps reel (Server-Sent Events)                                     */
/* ------------------------------------------------------------------ */

const listeners = new Set();
function broadcast(type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners) res.write(msg);
}
setInterval(() => { for (const res of listeners) res.write(': ping\n\n'); }, 25e3).unref();

/* ------------------------------------------------------------------ */
/* Moteur de jeu (cote serveur, les scores ne peuvent pas etre forges) */
/* ------------------------------------------------------------------ */

const MODES = {
  classic: { lives: 3, duration: 0 },
  sudden: { lives: 1, duration: 0 },
  chrono: { lives: 0, duration: 120e3 },
};
const CHRONO_PENALTY = 5e3;
const PROTO_CHOICES = ['TCP', 'UDP', 'TCP/UDP'];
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
  return 'Port enregistré, 1024 ou plus';
}

function buildQuestion(game) {
  if (game.queue.length === 0) game.queue = shuffle(game.pool);
  const target = game.queue.pop();
  const roll = crypto.randomInt(100);
  let kind = 'type';
  if (game.pool.length >= 4 && roll < 35) kind = 'pick';
  else if (roll >= 82) kind = 'proto';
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
  if (c.kind === 'type') {
    out.label = c.target.label;
    out.protocol = c.target.protocol;
  } else if (c.kind === 'pick') {
    out.port = c.target.port;
    out.protocol = c.target.protocol;
    out.options = c.options.map(o => o.label);
  } else {
    out.port = c.target.port;
    out.label = c.target.label;
    out.options = PROTO_CHOICES;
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
    maxLives: MODES[game.mode].lives,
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
  const base = {
    mode: game.mode,
    score: game.score,
    correct: game.correct,
    answered: game.answered,
    bestCombo: game.bestStreak,
    durationMs: duration,
    livesBonus: bonus,
    mistakes: game.mistakes,
  };
  const u = game.guest ? null : q.userById.get(game.userId);
  if (!u) {
    game.result = { ...base, guest: true, personalBest: false, previousBest: null, worldRecord: false, rank: null };
    return game.result;
  }
  const isolated = u.role === 'isolated';
  const prevBest = q.bestOf.get(game.userId, game.mode, 0).best;
  const prevTop = q.top.get(game.mode, 0);
  q.insertScore.run(game.userId, game.mode, game.score, game.correct, game.answered, game.bestStreak, duration, now);
  const rank = isolated ? null : q.rankAbove.get(game.mode, 0, game.score).n + 1;
  const worldRecord = !isolated && game.score > 0 && (!prevTop || game.score > prevTop.score);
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
    worldRecord,
    rank,
    mistakes: game.mistakes,
  };
  if (isolated) broadcast('scores', {});
  else broadcast('scores', { mode: game.mode, username: u.username, score: game.score, record: worldRecord });
  return game.result;
}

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
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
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

function requireRoot(req) {
  const u = requireUser(req);
  if (u.role !== 'root') throw new HttpError(403, 'Réservé au super administrateur');
  return u;
}

/* Une partie invitee est identifiee par son identifiant aleatoire, une partie de joueur par sa session */
function ownGame(req, gameId) {
  const game = games.get(String(gameId || ''));
  if (!game) throw new HttpError(404, 'Partie introuvable');
  if (game.guest) return game;
  const u = currentUser(req);
  if (!u || game.userId !== u.id) throw new HttpError(404, 'Partie introuvable');
  return game;
}

function since(period) {
  if (period !== 'week') return 0;
  return Date.now() - 7 * 86400e3;
}

function validLook(avatar, color) {
  if (!AVATARS.includes(avatar)) throw new HttpError(400, 'Avatar inconnu');
  if (!COLORS.includes(color)) throw new HttpError(400, 'Couleur inconnue');
}

function validPort(body) {
  const p = Number(body.port);
  const label = String(body.label || '').trim();
  const protocol = String(body.protocol || '');
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'Le port doit être compris entre 1 et 65535');
  if (!label || label.length > 120) throw new HttpError(400, 'Le nom du service est vide ou trop long');
  if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'Protocole inconnu');
  return { port: p, label, protocol };
}

function targetUser(name) {
  const u = q.userByName.get(String(name || ''));
  if (!u) throw new HttpError(404, 'Joueur introuvable');
  if (u.role === 'root') throw new HttpError(403, 'Le compte root ne peut pas être modifié ici');
  return u;
}

const routes = {
  'GET /api/me': (req) => {
    const u = currentUser(req);
    if (!u) return { user: null };
    return { user: publicUser(u), stats: statsOf(u.id) };
  },

  'POST /api/register': async (req, res) => {
    if (rateLimited(req, 'register', 10, 3600e3)) throw new HttpError(429, 'Trop de comptes créés, réessaie plus tard');
    const { username = '', password = '', avatar, color } = await readJson(req);
    const name = String(username).trim();
    checkUsername(name);
    checkPasswordRules(String(password));
    validLook(avatar, color);
    const r = q.insertUser.run(name, hashPassword(String(password)), avatar, color, 'user', Date.now());
    openSession(req, res, Number(r.lastInsertRowid));
    broadcast('players');
    return { user: publicUser(q.userById.get(Number(r.lastInsertRowid))), stats: {} };
  },

  'POST /api/login': async (req, res) => {
    if (rateLimited(req, 'login', 20, 15 * 60e3)) throw new HttpError(429, 'Trop de tentatives, patiente quelques minutes');
    const { username = '', password = '' } = await readJson(req);
    const u = q.userByName.get(String(username).trim());
    if (!u || !checkPassword(String(password), u.pass_hash)) throw new HttpError(401, 'Pseudo ou mot de passe incorrect');
    openSession(req, res, u.id);
    return { user: publicUser(u), stats: statsOf(u.id) };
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
    broadcast('scores', {});
    return { user: publicUser(q.userById.get(u.id)) };
  },

  /* ---- Ports ---- */

  'GET /api/ports': () => ({ ports: q.ports.all() }),

  'POST /api/ports': async (req) => {
    const u = requireAdmin(req);
    const p = validPort(await readJson(req));
    if (q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portInsert.run(p.port, p.label, p.protocol);
    broadcast('ports', { by: u.username, action: 'add', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'PATCH /api/ports': async (req) => {
    const u = requireAdmin(req);
    const body = await readJson(req);
    const previous = Number(body.previous);
    if (!q.portGet.get(previous)) throw new HttpError(404, 'Port introuvable');
    const p = validPort(body);
    if (p.port !== previous && q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portUpdate.run(p.port, p.label, p.protocol, previous);
    broadcast('ports', { by: u.username, action: 'edit', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'DELETE /api/ports': async (req) => {
    const u = requireAdmin(req);
    const { port } = await readJson(req);
    const p = q.portGet.get(Number(port));
    if (!p) throw new HttpError(404, 'Port introuvable');
    if (q.ports.all().length <= 4) throw new HttpError(400, 'Il faut garder au moins 4 ports');
    q.portDelete.run(p.port);
    broadcast('ports', { by: u.username, action: 'delete', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  /* ---- Classement ---- */

  'GET /api/leaderboard': (req, res, url) => {
    const mode = url.searchParams.get('mode');
    if (!MODES[mode]) throw new HttpError(400, 'Mode inconnu');
    const from = since(url.searchParams.get('period'));
    const u = currentUser(req);
    if (!u) return { rows: [], me: null };
    if (u.role === 'isolated') {
      const own = q.boardSelf.all(mode, from, u.id);
      return { rows: own, me: own.length ? { score: own[0].score, rank: 1 } : null, private: true };
    }
    const rows = q.board.all(mode, from, 20);
    let me = null;
    if (u) {
      const best = q.bestOf.get(u.id, mode, from).best;
      if (best !== null) me = { score: best, rank: q.rankAbove.get(mode, from, best).n + 1 };
    }
    return { rows, me };
  },

  'GET /api/overview': (req) => {
    const weekFrom = since('week');
    const u = currentUser(req);
    const self = u && u.role === 'isolated' ? u.id : null;
    const modes = {};
    for (const m of Object.keys(MODES)) {
      modes[m] = self
        ? { record: q.topSelf.get(m, 0, self) || null, week: q.topSelf.get(m, weekFrom, self) || null }
        : { record: q.top.get(m, 0) || null, week: q.top.get(m, weekFrom) || null };
    }
    return { modes, ...q.counts.get(), ports: q.ports.all().length };
  },

  /* ---- Super administration ---- */

  'GET /api/admin/users': (req) => {
    requireRoot(req);
    return { users: q.listUsers.all() };
  },

  'POST /api/admin/users': async (req) => {
    requireRoot(req);
    const { username = '', password = '', role = 'user' } = await readJson(req);
    const name = String(username).trim();
    checkUsername(name);
    checkPasswordRules(String(password));
    if (!ASSIGNABLE.includes(role)) throw new HttpError(400, 'Rôle inconnu');
    const avatar = AVATARS[crypto.randomInt(AVATARS.length)];
    const color = COLORS[crypto.randomInt(COLORS.length)];
    q.insertUser.run(name, hashPassword(String(password)), avatar, color, role, Date.now());
    broadcast('players');
    return { users: q.listUsers.all() };
  },

  'PATCH /api/admin/users': async (req) => {
    requireRoot(req);
    const { username, role, password } = await readJson(req);
    const u = targetUser(username);
    if (role !== undefined) {
      if (!ASSIGNABLE.includes(role)) throw new HttpError(400, 'Rôle inconnu');
      q.updateRole.run(role, u.id);
      broadcast('scores', {});
    }
    if (password !== undefined) {
      checkPasswordRules(String(password));
      q.updatePass.run(hashPassword(String(password)), u.id);
      q.deleteUserSessions.run(u.id);
    }
    return { users: q.listUsers.all() };
  },

  'DELETE /api/admin/users': async (req) => {
    requireRoot(req);
    const { username } = await readJson(req);
    const u = targetUser(username);
    for (const [id, g] of games) if (g.userId === u.id) games.delete(id);
    q.deleteUser.run(u.id);
    broadcast('scores', {});
    broadcast('players');
    return { users: q.listUsers.all() };
  },

  'POST /api/admin/reset-scores': async (req) => {
    requireRoot(req);
    const { mode, username } = await readJson(req);
    if (username) q.deleteScoresUser.run(targetUser(username).id);
    else if (mode === 'all') q.deleteScoresAll.run();
    else if (MODES[mode]) q.deleteScoresMode.run(mode);
    else throw new HttpError(400, 'Mode inconnu');
    broadcast('scores', { reset: true });
    return { users: q.listUsers.all(), ...q.counts.get() };
  },

  'POST /api/admin/reset-ports': (req) => {
    const u = requireRoot(req);
    seedPorts();
    broadcast('ports', { by: u.username, action: 'reset' });
    return { ports: q.ports.all() };
  },

  /* ---- Partie ---- */

  'POST /api/game/start': async (req) => {
    const u = currentUser(req);
    const { mode, guest } = await readJson(req);
    const conf = MODES[mode];
    if (!conf) throw new HttpError(400, 'Mode inconnu');
    if (!u) {
      if (!guest) throw new HttpError(401, 'Connexion requise');
      if (rateLimited(req, 'guest', 120, 3600e3)) throw new HttpError(429, 'Trop de parties, réessaie plus tard');
      if (games.size > 5000) throw new HttpError(503, 'Serveur chargé, réessaie dans un instant');
    } else {
      for (const [id, g] of games) if (g.userId === u.id) games.delete(id);
    }
    const pool = q.ports.all();
    if (pool.length < 4) throw new HttpError(500, 'Pas assez de ports en base');
    const now = Date.now();
    const game = {
      id: crypto.randomBytes(16).toString('base64url'),
      userId: u ? u.id : null, guest: !u, mode, pool,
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
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    const c = game.current;
    c.hinted = true;
    game.touchedAt = Date.now();
    if (c.kind === 'type') return { hint: portRange(c.target.port) };
    if (c.kind === 'proto') {
      const wrong = PROTO_CHOICES.map((p, i) => (p === c.target.protocol ? -1 : i)).filter(i => i >= 0);
      return { remove: shuffle(wrong).slice(0, 1) };
    }
    const wrong = c.options.map((o, i) => (o.port === c.target.port ? -1 : i)).filter(i => i >= 0);
    return { remove: shuffle(wrong).slice(0, 2) };
  },

  'POST /api/game/answer': async (req) => {
    const { gameId, answer } = await readJson(req);
    const game = ownGame(req, gameId);
    const now = Date.now();
    game.touchedAt = now;

    if (game.mode === 'chrono' && now > game.deadline + 1500) {
      return { finished: true, timeUp: true, result: finishGame(game), state: gameState(game) };
    }

    const c = game.current;
    let ok;
    let given;
    let expected;
    if (c.kind === 'type') {
      given = String(answer ?? '').trim();
      ok = /^\d{1,5}$/.test(given) && Number(given) === c.target.port;
      expected = { port: c.target.port, protocol: c.target.protocol };
    } else if (c.kind === 'pick') {
      const idx = Number(answer);
      given = c.options[idx] ? c.options[idx].label : '';
      ok = !!c.options[idx] && c.options[idx].port === c.target.port;
      expected = { index: c.options.findIndex(o => o.port === c.target.port), label: c.target.label, protocol: c.target.protocol };
    } else {
      const idx = Number(answer);
      given = PROTO_CHOICES[idx] || '';
      ok = given === c.target.protocol;
      expected = { index: PROTO_CHOICES.indexOf(c.target.protocol), protocol: c.target.protocol };
    }

    game.answered += 1;
    let gained = 0;
    let speed = 0;
    if (ok) {
      speed = speedBonus(now - c.issuedAt);
      gained = Math.round((100 + speed) * multiplier(game.streak) * (c.hinted ? 0.5 : 1));
      game.score += gained;
      game.correct += 1;
      game.streak += 1;
      game.bestStreak = Math.max(game.bestStreak, game.streak);
    } else {
      game.streak = 0;
      game.mistakes.push({ port: c.target.port, label: c.target.label, protocol: c.target.protocol, given, kind: c.kind });
      if (game.mode === 'chrono') game.deadline -= CHRONO_PENALTY;
      else game.lives -= 1;
    }

    const out = { correct: ok, gained, speed, hinted: c.hinted, expected, penaltyMs: !ok && game.mode === 'chrono' ? CHRONO_PENALTY : 0 };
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
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    if (game.mode !== 'chrono' || Date.now() < game.deadline - 1500) throw new HttpError(400, 'La partie n\'est pas terminée');
    return { finished: true, result: finishGame(game) };
  },

  'POST /api/game/quit': async (req) => {
    const { gameId } = await readJson(req);
    const game = games.get(gameId);
    if (game) {
      const u = currentUser(req);
      if (game.guest || (u && game.userId === u.id)) games.delete(gameId);
    }
    return { ok: true };
  },
};

/* ------------------------------------------------------------------ */
/* Fichiers statiques                                                  */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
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

  if (url.pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    listeners.add(res);
    req.on('close', () => listeners.delete(res));
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return send(res, 404, { error: 'Route inconnue' });
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      try {
        if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Origine refusée' });
      } catch { return send(res, 403, { error: 'Origine refusée' }); }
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
  for (const res of listeners) res.end();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
