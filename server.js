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
const ASSIGNABLE = ['user', 'isolated', 'admin', 'superadmin'];
const RANKED = ['classic', 'sudden', 'chrono', 'daily'];
const LEVELS = {
  1: { name: 'Débutant', mult: 1, desc: 'Les ports incontournables' },
  2: { name: 'Confirmé', mult: 1.5, desc: 'Les ports courants en plus' },
  3: { name: 'Expert', mult: 2, desc: 'Tous les ports, même les plus rares' },
};

/* ------------------------------------------------------------------ */
/* Base de donnees                                                     */
/* ------------------------------------------------------------------ */

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'portquiz.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL,
    perms TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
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
  CREATE TABLE IF NOT EXISTS port_stats (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    port INTEGER NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    last_seen INTEGER NOT NULL DEFAULT 0,
    last_wrong INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, port)
  );
  CREATE TABLE IF NOT EXISTS achievements (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    unlocked_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, code)
  );
  CREATE TABLE IF NOT EXISTS duels (
    id INTEGER PRIMARY KEY,
    a_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    b_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    a_score INTEGER NOT NULL,
    b_score INTEGER NOT NULL,
    winner_id INTEGER,
    forfeit INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS scores_mode_score ON scores(mode, score DESC);
  CREATE INDEX IF NOT EXISTS scores_user ON scores(user_id);
`);

/* Migrations des bases creees par les versions precedentes, sans perte de donnees */
const columns = table => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, 'ports.seed.json'), 'utf8'));
if (!columns('users').includes('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
if (!columns('users').includes('team_id')) db.exec('ALTER TABLE users ADD COLUMN team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL');
if (!columns('ports').includes('protocol')) {
  db.exec("ALTER TABLE ports ADD COLUMN protocol TEXT NOT NULL DEFAULT 'TCP'");
  const set = db.prepare('UPDATE ports SET protocol = ? WHERE port = ?');
  for (const p of SEED) set.run(p.protocol, p.port);
}
if (!columns('ports').includes('level')) {
  const hadPorts = db.prepare('SELECT COUNT(*) n FROM ports').get().n > 0;
  db.exec('ALTER TABLE ports ADD COLUMN level INTEGER NOT NULL DEFAULT 2');
  if (hadPorts) {
    const set = db.prepare('UPDATE ports SET level = ? WHERE port = ?');
    const add = db.prepare('INSERT OR IGNORE INTO ports (port, label, protocol, level) VALUES (?, ?, ?, ?)');
    for (const p of SEED) { set.run(p.level, p.port); add.run(p.port, p.label, p.protocol, p.level); }
  }
}
if (!columns('scores').includes('level')) db.exec('ALTER TABLE scores ADD COLUMN level INTEGER NOT NULL DEFAULT 1');
if (!columns('scores').includes('day')) db.exec('ALTER TABLE scores ADD COLUMN day TEXT');
db.exec('CREATE INDEX IF NOT EXISTS scores_day ON scores(mode, day)');
db.exec('CREATE INDEX IF NOT EXISTS users_team ON users(team_id)');

function seedPorts() {
  db.exec('DELETE FROM ports');
  const ins = db.prepare('INSERT INTO ports (port, label, protocol, level) VALUES (?, ?, ?, ?)');
  for (const p of SEED) ins.run(p.port, p.label, p.protocol, p.level);
}
if (db.prepare('SELECT COUNT(*) n FROM ports').get().n === 0) seedPorts();

const BOARD_COLS = 'u.id AS uid, u.username, u.avatar, u.color, u.role, u.team_id';

const q = {
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  usersOfTeam: db.prepare("SELECT * FROM users WHERE team_id = ? AND role != 'root' ORDER BY username"),
  insertUser: db.prepare('INSERT INTO users (username, pass_hash, avatar, color, role, team_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  updateLook: db.prepare('UPDATE users SET avatar = ?, color = ? WHERE id = ?'),
  updateRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  updateTeam: db.prepare('UPDATE users SET team_id = ? WHERE id = ?'),
  updatePass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  listUsers: db.prepare(`
    SELECT u.username, u.avatar, u.color, u.role, u.team_id, u.created_at,
      (SELECT COUNT(*) FROM scores s WHERE s.user_id = u.id AND s.total > 0) AS games,
      (SELECT MAX(s.created_at) FROM scores s WHERE s.user_id = u.id) AS last_game
    FROM users u
    ORDER BY u.role = 'root' DESC, u.role = 'superadmin' DESC, u.created_at ASC`),
  insertSession: db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),

  teams: db.prepare('SELECT * FROM teams ORDER BY name'),
  teamByName: db.prepare('SELECT id FROM teams WHERE name = ?'),
  insertTeam: db.prepare('INSERT INTO teams (name, color, perms, created_at) VALUES (?, ?, ?, ?)'),
  updateTeam2: db.prepare('UPDATE teams SET name = ?, color = ?, perms = ? WHERE id = ?'),
  deleteTeam: db.prepare('DELETE FROM teams WHERE id = ?'),

  ports: db.prepare('SELECT port, label, protocol, level FROM ports ORDER BY port'),
  portGet: db.prepare('SELECT port, label, protocol, level FROM ports WHERE port = ?'),
  portInsert: db.prepare('INSERT INTO ports (port, label, protocol, level) VALUES (?, ?, ?, ?)'),
  portUpdate: db.prepare('UPDATE ports SET port = ?, label = ?, protocol = ?, level = ? WHERE port = ?'),
  portDelete: db.prepare('DELETE FROM ports WHERE port = ?'),
  portStatsRenumber: db.prepare('UPDATE OR IGNORE port_stats SET port = ? WHERE port = ?'),

  insertScore: db.prepare(`INSERT INTO scores (user_id, mode, score, correct, total, best_combo, duration_ms, created_at, level, day)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  updateScore: db.prepare('UPDATE scores SET score = ?, correct = ?, total = ?, best_combo = ?, duration_ms = ? WHERE id = ?'),
  deleteScoresMode: db.prepare('DELETE FROM scores WHERE mode = ?'),
  deleteScoresAll: db.prepare('DELETE FROM scores'),
  deleteScoresUser: db.prepare('DELETE FROM scores WHERE user_id = ?'),
  boardMax: db.prepare(`
    SELECT ${BOARD_COLS}, MAX(s.score) AS score, s.created_at AS at, s.level AS level, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = ? AND s.created_at >= ? AND s.total > 0
    GROUP BY s.user_id`),
  boardSum: db.prepare(`
    SELECT ${BOARD_COLS}, SUM(s.score) AS score, MAX(s.created_at) AS at, 0 AS level, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = 'daily' AND s.created_at >= ? AND s.total > 0
    GROUP BY s.user_id`),
  boardDay: db.prepare(`
    SELECT ${BOARD_COLS}, MAX(s.score) AS score, s.created_at AS at, 0 AS level, COUNT(*) AS games
    FROM scores s JOIN users u ON u.id = s.user_id
    WHERE s.mode = 'daily' AND s.day = ? AND s.total > 0
    GROUP BY s.user_id`),
  bestOf: db.prepare('SELECT MAX(score) AS best FROM scores WHERE user_id = ? AND mode = ? AND created_at >= ? AND total > 0'),
  userStats: db.prepare(`
    SELECT mode, MAX(score) AS best, COUNT(*) AS games, SUM(correct) AS correct, SUM(total) AS total
    FROM scores WHERE user_id = ? AND total > 0 GROUP BY mode`),
  userTotals: db.prepare('SELECT COUNT(*) AS games, MAX(created_at) AS last FROM scores WHERE user_id = ? AND total > 0'),
  gamesCount: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE user_id = ? AND total > 0'),
  modeCount: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE user_id = ? AND mode = ? AND total > 0'),
  dailyRow: db.prepare("SELECT id, score, correct, total FROM scores WHERE user_id = ? AND mode = 'daily' AND day = ?"),
  dailyDays: db.prepare("SELECT DISTINCT day FROM scores WHERE user_id = ? AND mode = 'daily' AND total > 0 AND day IS NOT NULL ORDER BY day DESC LIMIT 400"),
  counts: db.prepare(`SELECT (SELECT COUNT(*) FROM users WHERE role != 'root') AS players,
    (SELECT COUNT(*) FROM scores WHERE total > 0) AS games`),

  portStatsOf: db.prepare('SELECT port, seen, correct, streak, last_seen, last_wrong FROM port_stats WHERE user_id = ?'),
  portStatsUp: db.prepare(`
    INSERT INTO port_stats (user_id, port, seen, correct, streak, last_seen, last_wrong) VALUES (?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(user_id, port) DO UPDATE SET
      seen = seen + 1,
      correct = correct + excluded.correct,
      streak = CASE WHEN excluded.correct = 1 THEN streak + 1 ELSE 0 END,
      last_seen = excluded.last_seen,
      last_wrong = CASE WHEN excluded.correct = 1 THEN last_wrong ELSE excluded.last_wrong END`),
  deletePortStatsUser: db.prepare('DELETE FROM port_stats WHERE user_id = ?'),
  deletePortStatsAll: db.prepare('DELETE FROM port_stats'),

  achievementsOf: db.prepare('SELECT code, unlocked_at FROM achievements WHERE user_id = ? ORDER BY unlocked_at'),
  grant: db.prepare('INSERT OR IGNORE INTO achievements (user_id, code, unlocked_at) VALUES (?, ?, ?)'),
  deleteAchUser: db.prepare('DELETE FROM achievements WHERE user_id = ?'),
  deleteAchAll: db.prepare('DELETE FROM achievements'),

  insertDuel: db.prepare('INSERT INTO duels (a_id, b_id, a_score, b_score, winner_id, forfeit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  duelStats: db.prepare(`SELECT COUNT(*) AS played, SUM(CASE WHEN winner_id = ? THEN 1 ELSE 0 END) AS wins
    FROM duels WHERE a_id = ? OR b_id = ?`),
  deleteDuelsAll: db.prepare('DELETE FROM duels'),

  setting: db.prepare('SELECT value FROM settings WHERE key = ?'),
  setSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
};

/* ------------------------------------------------------------------ */
/* Reglages, droits et groupes                                         */
/* ------------------------------------------------------------------ */

const SETTINGS_SPEC = {
  registration: { section: 'Accès', type: 'bool', def: true, label: 'Inscriptions ouvertes', desc: 'Sinon, seuls les comptes créés depuis l\'administration peuvent se connecter.' },
  guest: { section: 'Accès', type: 'bool', def: true, label: 'Mode invité', desc: 'Jouer sans compte, sans enregistrement ni classement.' },
  daily: { section: 'Défi du jour', type: 'bool', def: true, label: 'Défi du jour activé' },
  dailyQuestions: { section: 'Défi du jour', type: 'int', def: 10, min: 5, max: 30, unit: 'questions', label: 'Longueur du défi' },
  review: { section: 'Révision ciblée', type: 'bool', def: true, label: 'Révision ciblée activée' },
  reviewQuestions: { section: 'Révision ciblée', type: 'int', def: 15, min: 5, max: 40, unit: 'questions', label: 'Longueur d\'une révision' },
  duels: { section: 'Duels', type: 'bool', def: true, label: 'Duels activés' },
  duelQuestions: { section: 'Duels', type: 'int', def: 10, min: 5, max: 30, unit: 'questions', label: 'Longueur d\'un duel' },
  chronoSeconds: { section: 'Chrono', type: 'int', def: 120, min: 30, max: 600, unit: 'secondes', label: 'Durée d\'une partie' },
  chronoPenalty: { section: 'Chrono', type: 'int', def: 5, min: 0, max: 30, unit: 'secondes', label: 'Pénalité par erreur' },
  hints: { section: 'Partie', type: 'bool', def: true, label: 'Aides autorisées', desc: 'Indice et 50/50, qui divisent les points par deux.' },
  achievements: { section: 'Partie', type: 'bool', def: true, label: 'Succès', desc: 'Badges à débloquer en jouant.' },
};

const PERMS = [
  { key: 'mode_classic', cat: 'Modes de jeu', label: 'Classique', def: true },
  { key: 'mode_sudden', cat: 'Modes de jeu', label: 'Mort subite', def: true },
  { key: 'mode_chrono', cat: 'Modes de jeu', label: 'Chrono', def: true },
  { key: 'mode_daily', cat: 'Modes de jeu', label: 'Défi du jour', def: true },
  { key: 'mode_review', cat: 'Modes de jeu', label: 'Révision ciblée', def: true },
  { key: 'level_2', cat: 'Difficulté', label: 'Palier Confirmé', desc: 'Les ports courants en plus des incontournables', def: true },
  { key: 'level_3', cat: 'Difficulté', label: 'Palier Expert', desc: 'Tous les ports, y compris les plus rares', def: true },
  { key: 'hints', cat: 'Difficulté', label: 'Aides en partie', desc: 'Indice et 50/50', def: true },
  { key: 'duel', cat: 'Duels', label: 'Lancer et accepter des duels', def: true },
  { key: 'duel_outside', cat: 'Duels', label: 'Défier hors de son groupe', desc: 'Sinon, uniquement entre membres du même groupe', def: true },
  { key: 'board_global', cat: 'Classement et visibilité', label: 'Voir le classement général', def: true },
  { key: 'board_group', cat: 'Classement et visibilité', label: 'Voir le classement du groupe', def: true },
  { key: 'appear_global', cat: 'Classement et visibilité', label: 'Apparaître dans le classement général', def: true },
  { key: 'see_profiles', cat: 'Classement et visibilité', label: 'Consulter le profil des autres', desc: 'Succès et meilleurs scores des joueurs visibles', def: true },
  { key: 'track_group', cat: 'Responsabilités', label: 'Suivre la progression du groupe', desc: 'Rôle de formateur : statistiques port par port de chaque membre', def: false },
  { key: 'ports_edit', cat: 'Responsabilités', label: 'Modifier la liste des ports', def: false },
];
const PERM_KEYS = PERMS.map(p => p.key);
const HIDDEN_FOR_ISOLATED = ['duel', 'duel_outside', 'board_global', 'board_group', 'appear_global', 'see_profiles', 'track_group'];

function readSetting(key, fallback) {
  const row = q.setting.get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}

function normSettings(raw) {
  const out = {};
  for (const [k, spec] of Object.entries(SETTINGS_SPEC)) {
    const v = raw && raw[k];
    if (spec.type === 'bool') out[k] = typeof v === 'boolean' ? v : spec.def;
    else out[k] = Number.isInteger(v) && v >= spec.min && v <= spec.max ? v : spec.def;
  }
  return out;
}

function normPerms(raw) {
  const out = {};
  for (const p of PERMS) out[p.key] = raw && typeof raw[p.key] === 'boolean' ? raw[p.key] : p.def;
  return out;
}

let settings = normSettings(readSetting('config', {}));
let defaultPerms = normPerms(readSetting('perms', {}));
let secret = readSetting('secret', null);
if (!secret) {
  secret = crypto.randomBytes(16).toString('hex');
  q.setSetting.run('secret', JSON.stringify(secret));
}

let teams = new Map();
function loadTeams() {
  teams = new Map(q.teams.all().map(t => {
    let perms = {};
    try { perms = JSON.parse(t.perms); } catch { /* droits illisibles, valeurs par defaut */ }
    return [t.id, { id: t.id, name: t.name, color: t.color, perms: normPerms(perms), created_at: t.created_at }];
  }));
}
loadTeams();

const isSuper = u => !!u && (u.role === 'root' || u.role === 'superadmin');

function teamCard(id) {
  const t = id != null ? teams.get(id) : null;
  return t ? { id: t.id, name: t.name, color: t.color } : null;
}

/* Droits effectifs : statut, puis groupe (ou droits par defaut), puis interrupteurs globaux */
function permsOf(u) {
  const out = {};
  if (!u) {
    for (const k of PERM_KEYS) out[k] = false;
    Object.assign(out, { mode_classic: true, mode_sudden: true, mode_chrono: true, mode_daily: true, level_2: true, level_3: true, hints: true });
  } else if (isSuper(u)) {
    for (const k of PERM_KEYS) out[k] = true;
  } else {
    const t = u.team_id != null ? teams.get(u.team_id) : null;
    Object.assign(out, t ? t.perms : defaultPerms);
    if (u.role === 'admin') out.ports_edit = true;
    if (u.role === 'isolated') for (const k of HIDDEN_FOR_ISOLATED) out[k] = false;
  }
  if (u && u.role === 'root') {
    for (const k of ['mode_classic', 'mode_sudden', 'mode_chrono', 'mode_daily', 'mode_review', 'duel']) out[k] = false;
  }
  if (!settings.daily) out.mode_daily = false;
  if (!settings.review) out.mode_review = false;
  if (!settings.duels) out.duel = false;
  if (!settings.hints) out.hints = false;
  return out;
}

function publicConfig() {
  const out = {};
  for (const k of Object.keys(SETTINGS_SPEC)) out[k] = settings[k];
  return out;
}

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

/* Compte root, cree ou mis a jour au demarrage. Il ne joue pas et n'appartient a aucun groupe. */
if (ROOT_PASSWORD) {
  const root = q.userByName.get('root');
  if (!root) q.insertUser.run('root', hashPassword(ROOT_PASSWORD), 'crown', '#f5b82e', 'root', null, Date.now());
  else {
    if (!checkPassword(ROOT_PASSWORD, root.pass_hash)) q.updatePass.run(hashPassword(ROOT_PASSWORD), root.id);
    if (root.role !== 'root') q.updateRole.run('root', root.id);
    if (root.team_id != null) q.updateTeam.run(null, root.id);
  }
} else {
  console.warn('ROOT_PASSWORD non défini : le compte root n\'est pas créé.');
}

function card(u) {
  return { username: u.username, avatar: u.avatar, color: u.color };
}

function publicUser(u) {
  return {
    ...card(u),
    role: u.role,
    admin: permsOf(u).ports_edit,
    super: isSuper(u),
    root: u.role === 'root',
    isolated: u.role === 'isolated',
    team: teamCard(u.team_id),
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

const listeners = new Map();
function broadcast(type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners.keys()) res.write(msg);
}
function sendTo(userId, type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [res, id] of listeners) if (id === userId) res.write(msg);
}
function onlineIds() {
  return new Set([...listeners.values()].filter(id => id != null));
}
let presenceTimer = null;
function presenceChanged() {
  clearTimeout(presenceTimer);
  presenceTimer = setTimeout(() => broadcast('presence', { online: onlineIds().size }), 800);
}
setInterval(() => { for (const res of listeners.keys()) res.write(': ping\n\n'); }, 25e3).unref();

/* ------------------------------------------------------------------ */
/* Dates (le defi du jour change a minuit, heure de Paris)             */
/* ------------------------------------------------------------------ */

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (t = Date.now()) => dayFmt.format(t);
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400e3; };
let nextDayCache = { day: '', at: 0 };
function nextDayAt() {
  const now = Date.now();
  const today = dayKey(now);
  if (nextDayCache.day === today) return nextDayCache.at;
  let lo = now;
  let hi = now + 3600e3;
  while (dayKey(hi) === today) { lo = hi; hi += 3600e3; }
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(mid) === today) lo = mid; else hi = mid;
  }
  nextDayCache = { day: today, at: hi };
  return hi;
}

function dailyStreak(userId) {
  const days = q.dailyDays.all(userId).map(r => dayNum(r.day));
  if (!days.length) return 0;
  const today = dayNum(dayKey());
  if (days[0] < today - 1) return 0;
  let n = 1;
  for (let i = 1; i < days.length && days[i] === days[i - 1] - 1; i++) n++;
  return n;
}

function since(period) {
  if (period === 'week') return Date.now() - 7 * 86400e3;
  return 0;
}

/* ------------------------------------------------------------------ */
/* Classements filtres selon ce que chacun a le droit de voir          */
/* ------------------------------------------------------------------ */

function scopesOf(u) {
  if (!u) return [];
  if (u.role === 'isolated') return ['self'];
  const p = permsOf(u);
  const out = [];
  if (p.board_global) out.push('global');
  if (u.team_id != null && teams.has(u.team_id) && p.board_group) out.push('group');
  if (!out.length) out.push('self');
  return out;
}

function inScope(r, scope, viewer) {
  if (r.role === 'root') return false;
  if (scope === 'self') return r.uid === viewer.id;
  if (r.role === 'isolated') return false;
  if (scope === 'group') return viewer.team_id != null && r.team_id === viewer.team_id;
  return permsOf(r).appear_global;
}

function boardRows(mode, period, scope, viewer) {
  let rows;
  if (mode === 'daily') rows = period === 'day' ? q.boardDay.all(dayKey()) : q.boardSum.all(since(period));
  else rows = q.boardMax.all(mode, since(period));
  rows = rows.filter(r => inScope(r, scope, viewer));
  rows.sort((a, b) => b.score - a.score || a.at - b.at);
  return rows;
}

function pubRow(r) {
  return { username: r.username, avatar: r.avatar, color: r.color, score: r.score, games: r.games, at: r.at, created_at: r.at, level: r.level };
}

function rankIn(mode, period, viewer) {
  const scope = scopesOf(viewer)[0];
  if (!scope || scope === 'self') return null;
  const idx = boardRows(mode, period, scope, viewer).findIndex(r => r.uid === viewer.id);
  return idx >= 0 ? idx + 1 : null;
}

function canSeeProfile(v, t) {
  if (v.id === t.id || isSuper(v)) return true;
  if (t.role === 'root') return false;
  const p = permsOf(v);
  if (p.track_group && v.team_id != null && v.team_id === t.team_id) return true;
  if (!p.see_profiles || v.role === 'isolated' || t.role === 'isolated') return false;
  if (p.board_group && v.team_id != null && v.team_id === t.team_id) return true;
  return p.board_global && permsOf(t).appear_global;
}

/* ------------------------------------------------------------------ */
/* Maitrise des ports                                                  */
/* ------------------------------------------------------------------ */

function statusOf(s) {
  if (!s || !s.seen) return 'new';
  const ratio = s.correct / s.seen;
  if (s.streak === 0 || ratio < 0.5) return 'weak';
  if (s.streak >= 3 && ratio >= 0.75) return 'mastered';
  return 'learning';
}

function masteryOf(userId) {
  const stats = new Map(q.portStatsOf.all(userId).map(s => [s.port, s]));
  const ports = q.ports.all().map(p => {
    const s = stats.get(p.port);
    return { ...p, seen: s ? s.seen : 0, correct: s ? s.correct : 0, streak: s ? s.streak : 0, lastSeen: s ? s.last_seen : 0, status: statusOf(s) };
  });
  const summary = { total: ports.length, mastered: 0, learning: 0, weak: 0, new: 0, seen: 0, correct: 0, lastActive: 0 };
  for (const p of ports) {
    summary[p.status] += 1;
    summary.seen += p.seen;
    summary.correct += p.correct;
    summary.lastActive = Math.max(summary.lastActive, p.lastSeen);
  }
  summary.accuracy = summary.seen ? summary.correct / summary.seen : null;
  return { ports, summary };
}

/* ------------------------------------------------------------------ */
/* Succes                                                              */
/* ------------------------------------------------------------------ */

const ACHIEVEMENTS = [
  { code: 'first_game', name: 'Premier pas', desc: 'Terminer une première partie', icon: 'flag', tier: 1 },
  { code: 'streak_10', name: 'Bien lancé', desc: 'Enchaîner 10 bonnes réponses', icon: 'flame', tier: 1 },
  { code: 'streak_25', name: 'Inarrêtable', desc: 'Enchaîner 25 bonnes réponses', icon: 'flame', tier: 3 },
  { code: 'flawless', name: 'Sans une égratignure', desc: 'Finir une partie Classique sans perdre de vie', icon: 'heart', tier: 2 },
  { code: 'sudden_clear', name: 'Funambule', desc: 'Aller au bout d\'une Mort subite', icon: 'skull', tier: 3 },
  { code: 'chrono_30', name: 'Contre la montre', desc: '30 bonnes réponses dans une partie Chrono', icon: 'stopwatch', tier: 2 },
  { code: 'lightning', name: 'Éclair', desc: '10 réponses en moins de 2 secondes dans une partie', icon: 'bolt', tier: 2 },
  { code: 'expert', name: 'Expert réseau', desc: 'Finir une partie Classique en palier Expert', icon: 'star', tier: 3 },
  { code: 'daily_first', name: 'Rendez-vous', desc: 'Terminer un défi du jour', icon: 'calendar', tier: 1 },
  { code: 'daily_perfect', name: 'Journée parfaite', desc: 'Réussir tout le défi du jour', icon: 'check', tier: 2 },
  { code: 'daily_7', name: 'Assidu', desc: 'Relever le défi du jour 7 jours de suite', icon: 'calendar', tier: 3 },
  { code: 'duel_win', name: 'Duelliste', desc: 'Gagner un duel', icon: 'swords', tier: 1 },
  { code: 'duel_10', name: 'Gladiateur', desc: 'Gagner 10 duels', icon: 'swords', tier: 3 },
  { code: 'review_10', name: 'Studieux', desc: 'Terminer 10 révisions ciblées', icon: 'book', tier: 2 },
  { code: 'master_half', name: 'Mi-parcours', desc: 'Maîtriser la moitié des ports', icon: 'target', tier: 2 },
  { code: 'master_all', name: 'Encyclopédie', desc: 'Maîtriser tous les ports', icon: 'crown', tier: 3 },
  { code: 'games_50', name: 'Habitué', desc: 'Jouer 50 parties', icon: 'trophy', tier: 2 },
  { code: 'record', name: 'Numéro un', desc: 'Battre le record d\'un mode', icon: 'trophy', tier: 3 },
];
const ACH_BY_CODE = new Map(ACHIEVEMENTS.map(a => [a.code, a]));

function grant(userId, codes) {
  const now = Date.now();
  const out = [];
  for (const code of new Set(codes)) {
    if (q.grant.run(userId, code, now).changes > 0) out.push(ACH_BY_CODE.get(code));
  }
  return out;
}

function checkAchievements(u, game, ctx = {}) {
  if (!settings.achievements || !u || u.role === 'root') return [];
  const c = [];
  if (game.answered > 0) c.push('first_game');
  if (game.bestStreak >= 10) c.push('streak_10');
  if (game.bestStreak >= 25) c.push('streak_25');
  if (game.fast >= 10) c.push('lightning');
  if (game.mode === 'classic' && ctx.completed && game.lives === game.maxLives) c.push('flawless');
  if (game.mode === 'classic' && ctx.completed && game.level === 3) c.push('expert');
  if (game.mode === 'sudden' && ctx.completed) c.push('sudden_clear');
  if (game.mode === 'chrono' && game.correct >= 30) c.push('chrono_30');
  if (game.mode === 'daily' && game.answered > 0) {
    c.push('daily_first');
    if (game.script && game.correct === game.script.length) c.push('daily_perfect');
    if (dailyStreak(u.id) >= 7) c.push('daily_7');
  }
  if (game.mode === 'review' && q.modeCount.get(u.id, 'review').n >= 10) c.push('review_10');
  if (q.gamesCount.get(u.id).n >= 50) c.push('games_50');
  if (ctx.worldRecord) c.push('record');
  if (ctx.duelWin) {
    c.push('duel_win');
    if ((q.duelStats.get(u.id, u.id, u.id).wins || 0) >= 10) c.push('duel_10');
  }
  const m = masteryOf(u.id).summary;
  if (m.total && m.mastered >= Math.ceil(m.total / 2)) c.push('master_half');
  if (m.total && m.mastered === m.total) c.push('master_all');
  return grant(u.id, c);
}

/* ------------------------------------------------------------------ */
/* Moteur de jeu (cote serveur, les scores ne peuvent pas etre forges) */
/* ------------------------------------------------------------------ */

const MODES = {
  classic: { lives: 3 },
  sudden: { lives: 1 },
  chrono: { lives: 0 },
  daily: { lives: 0 },
  review: { lives: 0 },
  duel: { lives: 0 },
};
const PROTO_CHOICES = ['TCP', 'UDP', 'TCP/UDP'];
const games = new Map();
const cryptoRng = () => crypto.randomInt(1e9) / 1e9;

function seededRng(seed) {
  let a = crypto.createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng ? Math.floor(rng() * (i + 1)) : crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickKind(roll, poolSize) {
  if (poolSize >= 4 && roll < 35) return 'pick';
  if (roll >= 82) return 'proto';
  return 'type';
}

/* Suite de questions figee, identique pour tous (defi du jour) ou pour les deux joueurs (duel) */
function makeScript(pool, n, rng) {
  return shuffle(pool, rng).slice(0, n).map(t => {
    const spec = { kind: pickKind(Math.floor(rng() * 100), pool.length), port: t.port };
    if (spec.kind === 'pick') {
      const others = shuffle(pool.filter(p => p.port !== t.port), rng).slice(0, 3);
      spec.options = shuffle([t, ...others], rng).map(p => p.port);
    }
    return spec;
  });
}

/* Revision : tirage pondere vers les ports rates, recents ou jamais vus */
function reviewPick(userId, pool, n) {
  const stats = new Map(q.portStatsOf.all(userId).map(s => [s.port, s]));
  const now = Date.now();
  const keyed = pool.map(p => {
    const s = stats.get(p.port);
    let w;
    if (!s || !s.seen) w = p.level === 1 ? 1.6 : p.level === 2 ? 1.1 : 0.7;
    else {
      const miss = 1 - s.correct / s.seen;
      w = 0.25 + miss * 3 + (s.streak === 0 ? 2 : 0) - (s.streak >= 3 ? 0.15 : 0);
      if (s.last_wrong && now - s.last_wrong < 3 * 86400e3) w += 1;
    }
    return { p, key: Math.pow(cryptoRng() || 1e-9, 1 / Math.max(w, 0.05)) };
  });
  keyed.sort((a, b) => b.key - a.key);
  return keyed.slice(0, n).map(x => x.p);
}

function portRange(p) {
  if (p < 100) return 'Port bien connu, inférieur à 100';
  if (p < 1024) return 'Port système, entre 100 et 1023';
  return 'Port enregistré, 1024 ou plus';
}

function newGame(u, mode, { pool, script = null, queue = null, level = 0, mult = 1, perms }) {
  const now = Date.now();
  const game = {
    id: crypto.randomBytes(16).toString('base64url'),
    userId: u ? u.id : null,
    guest: !u,
    mode, level, mult, pool, script, perms,
    queue: queue || shuffle(pool),
    limit: queue ? queue.length + 12 : 0,
    lives: MODES[mode].lives,
    maxLives: MODES[mode].lives,
    score: 0, streak: 0, bestStreak: 0, correct: 0, answered: 0, index: 0, fast: 0,
    mistakes: [],
    startedAt: now, touchedAt: now,
    deadline: mode === 'chrono' ? now + settings.chronoSeconds * 1000 : 0,
    penalty: settings.chronoPenalty * 1000,
  };
  games.set(game.id, game);
  return game;
}

function buildQuestion(game) {
  let target;
  let kind;
  let options;
  const find = port => game.pool.find(p => p.port === port);
  if (game.script) {
    const spec = game.script[game.index];
    target = find(spec.port);
    kind = spec.kind;
    if (kind === 'pick') options = spec.options.map(find);
  } else {
    if (game.queue.length === 0) game.queue = shuffle(game.pool);
    target = game.queue.pop();
    kind = pickKind(crypto.randomInt(100), game.pool.length);
    if (kind === 'pick') {
      const others = shuffle(game.pool.filter(p => p.port !== target.port)).slice(0, 3);
      options = shuffle([target, ...others]);
    }
  }
  game.index += 1;
  game.pending = true;
  game.current = { kind, target, options, issuedAt: Date.now(), hinted: false };
  return publicQuestion(game);
}

function publicQuestion(game) {
  const c = game.current;
  const out = { n: game.index, kind: c.kind, level: c.target.level };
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

function totalOf(game) {
  if (game.mode === 'chrono') return null;
  if (game.script) return game.script.length;
  if (game.mode === 'review') return game.answered + game.queue.length + (game.pending ? 1 : 0);
  return game.pool.length;
}

function exhausted(game) {
  if (game.mode === 'chrono') return Date.now() > game.deadline;
  if (game.script) return game.answered >= game.script.length;
  if (game.mode === 'review') return game.queue.length === 0 || game.answered >= game.limit;
  return game.answered >= game.pool.length;
}

function gameState(game) {
  const out = {
    score: game.score,
    combo: game.streak,
    multiplier: multiplier(game.streak),
    correct: game.correct,
    answered: game.answered,
    lives: game.lives,
    maxLives: game.maxLives,
    total: totalOf(game),
    level: game.level,
  };
  if (game.mode === 'chrono') out.remainingMs = Math.max(0, game.deadline - Date.now());
  return out;
}

function finishGame(game, { completed = false } = {}) {
  if (game.finished) return game.result;
  game.finished = true;
  games.delete(game.id);
  const now = Date.now();
  let bonus = 0;
  if (completed && game.maxLives > 0 && game.lives > 0) {
    bonus = Math.round(game.lives * 250 * game.mult);
    game.score += bonus;
  }
  const duration = now - game.startedAt;
  const res = {
    mode: game.mode,
    level: game.level,
    score: game.score,
    correct: game.correct,
    answered: game.answered,
    total: totalOf(game),
    bestCombo: game.bestStreak,
    durationMs: duration,
    livesBonus: bonus,
    completed,
    mistakes: game.mistakes,
    personalBest: false,
    previousBest: null,
    worldRecord: false,
    rank: null,
    unlocked: [],
  };
  game.result = res;
  const u = game.guest ? null : q.userById.get(game.userId);
  if (!u) {
    res.guest = !!game.guest;
    return res;
  }

  if (game.mode === 'duel') {
    res.duel = true;
    const duel = duelsLive.get(game.duelId);
    if (duel) {
      duel.done.add(u.id);
      if (duel.done.size >= 2) resolveDuel(duel);
      if (duel.payloads) res.duelEnd = duel.payloads[u.id];
    }
    return res;
  }

  if (game.mode === 'daily') {
    if (game.dailyRowId) q.updateScore.run(game.score, game.correct, game.answered, game.bestStreak, duration, game.dailyRowId);
    res.rank = rankIn('daily', 'day', u);
  } else if (game.mode === 'review') {
    q.insertScore.run(u.id, 'review', game.score, game.correct, game.answered, game.bestStreak, duration, now, 0, null);
  } else {
    const prevBest = q.bestOf.get(u.id, game.mode, 0).best;
    const prevTop = boardRows(game.mode, 'all', 'global', u)[0];
    q.insertScore.run(u.id, game.mode, game.score, game.correct, game.answered, game.bestStreak, duration, now, game.level, null);
    res.personalBest = prevBest === null || game.score > prevBest;
    res.previousBest = prevBest;
    res.worldRecord = game.score > 0 && u.role !== 'isolated' && permsOf(u).appear_global && (!prevTop || game.score > prevTop.score);
    res.rank = rankIn(game.mode, 'all', u);
  }
  res.unlocked = checkAchievements(u, game, { completed, worldRecord: res.worldRecord });
  const visible = u.role !== 'isolated' && permsOf(u).appear_global;
  broadcast('scores', visible ? { mode: game.mode, username: u.username, score: game.score, record: res.worldRecord } : {});
  return res;
}

/* Abandon : le defi du jour est enregistre tel quel, un duel est perdu par forfait */
function dropGame(game) {
  if (game.finished) return;
  if (game.mode === 'duel') {
    const duel = duelsLive.get(game.duelId);
    if (duel) return resolveDuel(duel, game.userId);
    games.delete(game.id);
  } else if (game.mode === 'daily' && !game.guest) finishGame(game);
  else games.delete(game.id);
}

function dropGamesOf(userId) {
  for (const g of [...games.values()]) if (g.userId === userId) dropGame(g);
}

function activeGameOf(userId) {
  for (const g of games.values()) if (g.userId === userId && !g.finished) return g;
  return null;
}

/* ------------------------------------------------------------------ */
/* Duels en direct                                                     */
/* ------------------------------------------------------------------ */

const invites = new Map();
const duelsLive = new Map();
const DUEL_MAX_MS = 5 * 60e3;

function canDuel(a, b) {
  if (!a || !b || a.id === b.id || a.role === 'root' || b.role === 'root') return false;
  const pa = permsOf(a);
  const pb = permsOf(b);
  if (!pa.duel || !pb.duel) return false;
  if ((a.team_id ?? 0) === (b.team_id ?? 0)) return true;
  return pa.duel_outside && pb.duel_outside;
}

function startDuel(a, b) {
  dropGamesOf(a.id);
  dropGamesOf(b.id);
  let pool = q.ports.all().filter(p => p.level <= 2);
  if (pool.length < 4) pool = q.ports.all();
  const n = Math.min(settings.duelQuestions, pool.length);
  const script = makeScript(pool, n, cryptoRng);
  const now = Date.now();
  const duel = {
    id: crypto.randomBytes(12).toString('base64url'),
    players: [a.id, b.id],
    games: {},
    done: new Set(),
    total: n,
    startedAt: now,
    startsAt: now + 4200,
    resolved: false,
  };
  const first = {};
  for (const u of [a, b]) {
    const g = newGame(u, 'duel', { pool, script, level: 0, mult: 1, perms: permsOf(u) });
    g.duelId = duel.id;
    first[u.id] = buildQuestion(g);
    g.current.issuedAt = duel.startsAt;
    duel.games[u.id] = g;
  }
  duelsLive.set(duel.id, duel);
  duel.timer = setTimeout(() => resolveDuel(duel), DUEL_MAX_MS);
  duel.timer.unref();
  for (const [me, them] of [[a, b], [b, a]]) {
    const g = duel.games[me.id];
    sendTo(me.id, 'duel-start', {
      duelId: duel.id,
      gameId: g.id,
      opponent: card(them),
      question: first[me.id],
      state: gameState(g),
      startsIn: duel.startsAt - Date.now(),
      total: n,
    });
  }
}

function sideOf(g, u) {
  return {
    username: u ? u.username : 'Joueur supprimé',
    avatar: u ? u.avatar : 'ghost',
    color: u ? u.color : '#c8ced6',
    score: g.score,
    correct: g.correct,
    answered: g.answered,
    bestCombo: g.bestStreak,
  };
}

function resolveDuel(duel, forfeitId = null) {
  if (duel.resolved) return;
  duel.resolved = true;
  clearTimeout(duel.timer);
  duelsLive.delete(duel.id);
  const [aId, bId] = duel.players;
  const ga = duel.games[aId];
  const gb = duel.games[bId];
  for (const g of [ga, gb]) {
    if (!g.finished) {
      g.finished = true;
      games.delete(g.id);
      g.result = { mode: 'duel', duel: true, score: g.score, correct: g.correct, answered: g.answered, mistakes: g.mistakes };
    }
  }
  let winner = null;
  if (forfeitId) winner = forfeitId === aId ? bId : aId;
  else if (ga.score !== gb.score) winner = ga.score > gb.score ? aId : bId;
  const ua = q.userById.get(aId);
  const ub = q.userById.get(bId);
  if (ua && ub) q.insertDuel.run(aId, bId, ga.score, gb.score, winner, forfeitId ? 1 : 0, Date.now());
  duel.payloads = {};
  for (const [uid, me, g, og, other] of [[aId, ua, ga, gb, ub], [bId, ub, gb, ga, ua]]) {
    if (!me) continue;
    const payload = {
      duelId: duel.id,
      total: duel.total,
      winner: winner == null ? 'tie' : winner === uid ? 'you' : 'them',
      forfeit: forfeitId ? (forfeitId === uid ? 'you' : 'them') : null,
      you: sideOf(g, me),
      them: sideOf(og, other),
      mistakes: g.mistakes,
      unlocked: checkAchievements(me, g, { duelWin: winner === uid }),
    };
    duel.payloads[uid] = payload;
    sendTo(uid, 'duel-end', payload);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const g of [...games.values()]) if (now - g.touchedAt > 30 * 60e3) dropGame(g);
  for (const [id, inv] of invites) if (inv.expires < now) invites.delete(id);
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
      if (size > 32768) { reject(new HttpError(413, 'Requête trop volumineuse')); req.destroy(); return; }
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

function requirePerm(req, key, message) {
  const u = requireUser(req);
  if (!permsOf(u)[key]) throw new HttpError(403, message || 'Action non autorisée pour ton compte');
  return u;
}

function requireSuper(req) {
  const u = requireUser(req);
  if (!isSuper(u)) throw new HttpError(403, 'Réservé aux super administrateurs');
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

function validLook(avatar, color) {
  if (!AVATARS.includes(avatar)) throw new HttpError(400, 'Avatar inconnu');
  if (!COLORS.includes(color)) throw new HttpError(400, 'Couleur inconnue');
}

function validPort(body) {
  const p = Number(body.port);
  const label = String(body.label || '').trim();
  const protocol = String(body.protocol || '');
  const level = Number(body.level ?? 2);
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'Le port doit être compris entre 1 et 65535');
  if (!label || label.length > 120) throw new HttpError(400, 'Le nom du service est vide ou trop long');
  if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'Protocole inconnu');
  if (![1, 2, 3].includes(level)) throw new HttpError(400, 'Palier inconnu');
  return { port: p, label, protocol, level };
}

function userOr404(name) {
  const u = q.userByName.get(String(name || ''));
  if (!u) throw new HttpError(404, 'Joueur introuvable');
  return u;
}

/* Qui peut gerer qui : root gere tout le monde sauf lui-meme, un super admin gere les autres statuts */
function manageable(actor, target) {
  if (target.role === 'root') throw new HttpError(403, 'Le compte root ne peut pas être modifié');
  if (target.id === actor.id) throw new HttpError(400, 'Tu ne peux pas modifier ton propre compte ici');
  if (target.role === 'superadmin' && actor.role !== 'root') throw new HttpError(403, 'Seul root peut gérer un super admin');
  return target;
}

function checkRole(actor, role) {
  if (!ASSIGNABLE.includes(role)) throw new HttpError(400, 'Statut inconnu');
  if (role === 'superadmin' && actor.role !== 'root') throw new HttpError(403, 'Seul root peut nommer un super admin');
}

function checkTeam(teamId) {
  if (teamId === null || teamId === undefined || teamId === '') return null;
  const id = Number(teamId);
  if (!teams.has(id)) throw new HttpError(404, 'Groupe introuvable');
  return id;
}

function adminState() {
  const users = q.listUsers.all();
  return {
    users,
    teams: [...teams.values()].map(t => ({ ...t, members: users.filter(u => u.team_id === t.id).length })),
    settings,
    defaultPerms,
    noTeam: users.filter(u => u.team_id == null && u.role !== 'root').length,
  };
}

function configChanged() {
  broadcast('config');
  broadcast('scores', {});
}

function memberSummary(u) {
  const m = masteryOf(u.id).summary;
  const t = q.userTotals.get(u.id);
  return {
    ...card(u),
    role: u.role,
    games: t.games,
    lastActive: Math.max(t.last || 0, m.lastActive || 0) || null,
    accuracy: m.accuracy,
    mastered: m.mastered,
    weak: m.weak,
    learning: m.learning,
    total: m.total,
    dailyStreak: dailyStreak(u.id),
  };
}

function dailyInfo(u) {
  const day = dayKey();
  const row = u ? q.dailyRow.get(u.id, day) : null;
  return {
    day,
    nextAt: nextDayAt(),
    questions: settings.dailyQuestions,
    played: row ? { score: row.score, correct: row.correct, total: row.total, rank: row.total > 0 ? rankIn('daily', 'day', u) : null } : null,
    streak: u ? dailyStreak(u.id) : 0,
  };
}

const routes = {
  'GET /api/meta': () => ({
    levels: LEVELS,
    achievements: ACHIEVEMENTS,
    perms: PERMS,
    settings: SETTINGS_SPEC,
    colors: COLORS,
  }),

  'GET /api/me': (req) => {
    const u = currentUser(req);
    if (!u) return { user: null, config: publicConfig(), daily: dailyInfo(null) };
    const ach = q.achievementsOf.all(u.id).length;
    return {
      user: publicUser(u),
      perms: permsOf(u),
      stats: statsOf(u.id),
      config: publicConfig(),
      daily: dailyInfo(u),
      achievements: { unlocked: ach, total: ACHIEVEMENTS.length },
      mastery: masteryOf(u.id).summary,
      scopes: scopesOf(u),
    };
  },

  'POST /api/register': async (req, res) => {
    if (!settings.registration) throw new HttpError(403, 'Les inscriptions sont fermées');
    if (rateLimited(req, 'register', 10, 3600e3)) throw new HttpError(429, 'Trop de comptes créés, réessaie plus tard');
    const { username = '', password = '', avatar, color } = await readJson(req);
    const name = String(username).trim();
    checkUsername(name);
    checkPasswordRules(String(password));
    validLook(avatar, color);
    const r = q.insertUser.run(name, hashPassword(String(password)), avatar, color, 'user', null, Date.now());
    openSession(req, res, Number(r.lastInsertRowid));
    broadcast('players');
    return { user: publicUser(q.userById.get(Number(r.lastInsertRowid))) };
  },

  'POST /api/login': async (req, res) => {
    if (rateLimited(req, 'login', 20, 15 * 60e3)) throw new HttpError(429, 'Trop de tentatives, patiente quelques minutes');
    const { username = '', password = '' } = await readJson(req);
    const u = q.userByName.get(String(username).trim());
    if (!u || !checkPassword(String(password), u.pass_hash)) throw new HttpError(401, 'Pseudo ou mot de passe incorrect');
    openSession(req, res, u.id);
    return { user: publicUser(u) };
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
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const p = validPort(await readJson(req));
    if (q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portInsert.run(p.port, p.label, p.protocol, p.level);
    broadcast('ports', { by: u.username, action: 'add', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'PATCH /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const body = await readJson(req);
    const previous = Number(body.previous);
    if (!q.portGet.get(previous)) throw new HttpError(404, 'Port introuvable');
    const p = validPort(body);
    if (p.port !== previous && q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portUpdate.run(p.port, p.label, p.protocol, p.level, previous);
    if (p.port !== previous) q.portStatsRenumber.run(p.port, previous);
    broadcast('ports', { by: u.username, action: 'edit', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'DELETE /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const { port } = await readJson(req);
    const p = q.portGet.get(Number(port));
    if (!p) throw new HttpError(404, 'Port introuvable');
    if (q.ports.all().length <= 4) throw new HttpError(400, 'Il faut garder au moins 4 ports');
    q.portDelete.run(p.port);
    broadcast('ports', { by: u.username, action: 'delete', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  /* ---- Classement, profils et progression ---- */

  'GET /api/leaderboard': (req, res, url) => {
    const mode = url.searchParams.get('mode');
    if (!RANKED.includes(mode)) throw new HttpError(400, 'Mode inconnu');
    const u = currentUser(req);
    if (!u) return { rows: [], me: null, scopes: [] };
    let period = url.searchParams.get('period');
    const periods = mode === 'daily' ? ['day', 'week', 'all'] : ['week', 'all'];
    if (!periods.includes(period)) period = periods[0];
    const scopes = scopesOf(u);
    const asked = url.searchParams.get('scope');
    const scope = scopes.includes(asked) ? asked : scopes[0];
    const rows = boardRows(mode, period, scope, u);
    const idx = rows.findIndex(r => r.uid === u.id);
    return {
      rows: rows.slice(0, 20).map(pubRow),
      me: idx >= 0 ? { rank: idx + 1, score: rows[idx].score } : null,
      scope, scopes, period,
      team: teamCard(u.team_id),
    };
  },

  'GET /api/overview': (req) => {
    const u = currentUser(req);
    const base = { ...q.counts.get(), ports: q.ports.all().length };
    if (!u) return { modes: {}, scope: null, ...base };
    const scope = scopesOf(u)[0];
    const first = (m, p) => { const r = boardRows(m, p, scope, u)[0]; return r ? pubRow(r) : null; };
    const modes = {};
    for (const m of ['classic', 'sudden', 'chrono']) modes[m] = { record: first(m, 'all'), week: first(m, 'week') };
    modes.daily = { record: first('daily', 'day'), week: null };
    return { modes, scope, team: teamCard(u.team_id), ...base };
  },

  'GET /api/player': (req, res, url) => {
    const v = requireUser(req);
    const t = url.searchParams.get('username') ? userOr404(url.searchParams.get('username')) : v;
    if (!canSeeProfile(v, t)) throw new HttpError(403, 'Ce profil n\'est pas visible pour toi');
    const d = q.duelStats.get(t.id, t.id, t.id);
    return {
      user: publicUser(t),
      self: t.id === v.id,
      stats: statsOf(t.id),
      achievements: q.achievementsOf.all(t.id),
      duels: { played: d.played || 0, wins: d.wins || 0 },
      dailyStreak: dailyStreak(t.id),
      mastery: masteryOf(t.id).summary,
      canTrack: t.id === v.id || isSuper(v) || (permsOf(v).track_group && v.team_id != null && v.team_id === t.team_id),
    };
  },

  'GET /api/progress': (req, res, url) => {
    const v = requireUser(req);
    const t = url.searchParams.get('username') ? userOr404(url.searchParams.get('username')) : v;
    const allowed = t.id === v.id || isSuper(v) || (permsOf(v).track_group && v.team_id != null && v.team_id === t.team_id);
    if (!allowed || t.role === 'root') throw new HttpError(403, 'Progression non visible');
    return { user: card(t), self: t.id === v.id, ...masteryOf(t.id) };
  },

  'GET /api/group': (req, res, url) => {
    const v = requireUser(req);
    let teamId = v.team_id;
    if (url.searchParams.get('id') && isSuper(v)) teamId = Number(url.searchParams.get('id'));
    else if (!permsOf(v).track_group) throw new HttpError(403, 'Suivi du groupe non autorisé');
    const t = teamId != null ? teams.get(teamId) : null;
    if (!t) throw new HttpError(404, 'Aucun groupe à suivre');
    return { team: teamCard(t.id), members: q.usersOfTeam.all(t.id).map(memberSummary) };
  },

  /* ---- Duels ---- */

  'GET /api/duel/players': (req) => {
    const u = requireUser(req);
    if (!permsOf(u).duel) return { allowed: false, players: [] };
    const players = [];
    for (const id of onlineIds()) {
      if (id === u.id) continue;
      const o = q.userById.get(id);
      if (o && canDuel(u, o)) players.push({ ...card(o), team: teamCard(o.team_id), busy: !!activeGameOf(o.id) });
    }
    players.sort((a, b) => a.busy - b.busy || a.username.localeCompare(b.username));
    return { allowed: true, players };
  },

  'POST /api/duel/invite': async (req) => {
    const u = requirePerm(req, 'duel', 'Les duels ne te sont pas ouverts');
    if (rateLimited(req, 'duel', 30, 10 * 60e3)) throw new HttpError(429, 'Trop de défis lancés, patiente un peu');
    const { username } = await readJson(req);
    const t = userOr404(username);
    if (!canDuel(u, t)) throw new HttpError(403, `Tu ne peux pas défier ${t.username}`);
    if (!onlineIds().has(t.id)) throw new HttpError(409, `${t.username} n'est plus en ligne`);
    if (activeGameOf(t.id)) throw new HttpError(409, `${t.username} est en pleine partie`);
    for (const [id, inv] of invites) if (inv.fromId === u.id) { invites.delete(id); sendTo(inv.toId, 'duel-cancel', { id }); }
    const inv = { id: crypto.randomBytes(9).toString('base64url'), fromId: u.id, toId: t.id, expires: Date.now() + 30e3 };
    invites.set(inv.id, inv);
    sendTo(t.id, 'duel-invite', { id: inv.id, from: card(u), team: teamCard(u.team_id), expiresIn: 30e3 });
    return { id: inv.id, expiresIn: 30e3, opponent: card(t) };
  },

  'POST /api/duel/cancel': async (req) => {
    const u = requireUser(req);
    const { id } = await readJson(req);
    const inv = invites.get(String(id || ''));
    if (inv && inv.fromId === u.id) {
      invites.delete(inv.id);
      sendTo(inv.toId, 'duel-cancel', { id: inv.id });
    }
    return { ok: true };
  },

  'POST /api/duel/respond': async (req) => {
    const u = requireUser(req);
    const { id, accept } = await readJson(req);
    const inv = invites.get(String(id || ''));
    if (!inv || inv.toId !== u.id || inv.expires < Date.now()) throw new HttpError(404, 'Ce défi a expiré');
    invites.delete(inv.id);
    const from = q.userById.get(inv.fromId);
    if (!from) throw new HttpError(404, 'Ce joueur n\'existe plus');
    if (!accept) {
      sendTo(from.id, 'duel-declined', { id: inv.id, by: u.username });
      return { ok: true };
    }
    if (!canDuel(from, u)) throw new HttpError(403, 'Ce duel n\'est plus possible');
    if (!onlineIds().has(from.id)) throw new HttpError(409, `${from.username} n'est plus en ligne`);
    startDuel(from, u);
    return { ok: true };
  },

  /* ---- Super administration ---- */

  'GET /api/admin/state': (req) => {
    requireSuper(req);
    return adminState();
  },

  'POST /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const { username = '', password = '', role = 'user', teamId = null } = await readJson(req);
    const name = String(username).trim();
    checkUsername(name);
    checkPasswordRules(String(password));
    checkRole(actor, role);
    const team = checkTeam(teamId);
    const avatar = AVATARS[crypto.randomInt(AVATARS.length)];
    const color = COLORS[crypto.randomInt(COLORS.length)];
    q.insertUser.run(name, hashPassword(String(password)), avatar, color, role, team, Date.now());
    broadcast('players');
    return adminState();
  },

  'PATCH /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const body = await readJson(req);
    const u = manageable(actor, userOr404(body.username));
    if (body.role !== undefined) {
      checkRole(actor, body.role);
      q.updateRole.run(body.role, u.id);
    }
    if (body.teamId !== undefined) q.updateTeam.run(checkTeam(body.teamId), u.id);
    if (body.password !== undefined) {
      checkPasswordRules(String(body.password));
      q.updatePass.run(hashPassword(String(body.password)), u.id);
      q.deleteUserSessions.run(u.id);
    }
    if (body.role !== undefined || body.teamId !== undefined) configChanged();
    return adminState();
  },

  'DELETE /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const { username } = await readJson(req);
    const u = manageable(actor, userOr404(username));
    dropGamesOf(u.id);
    q.deleteUser.run(u.id);
    broadcast('scores', {});
    broadcast('players');
    return adminState();
  },

  'POST /api/admin/teams': async (req) => {
    requireSuper(req);
    const { name = '', color } = await readJson(req);
    const n = String(name).trim();
    if (n.length < 2 || n.length > 30) throw new HttpError(400, 'Nom du groupe : 2 à 30 caractères');
    if (q.teamByName.get(n)) throw new HttpError(409, 'Ce groupe existe déjà');
    const c = COLORS.includes(color) ? color : COLORS[crypto.randomInt(COLORS.length)];
    q.insertTeam.run(n, c, JSON.stringify(defaultPerms), Date.now());
    loadTeams();
    return adminState();
  },

  'PATCH /api/admin/teams': async (req) => {
    requireSuper(req);
    const body = await readJson(req);
    const t = teams.get(Number(body.id));
    if (!t) throw new HttpError(404, 'Groupe introuvable');
    let name = t.name;
    if (body.name !== undefined) {
      name = String(body.name).trim();
      if (name.length < 2 || name.length > 30) throw new HttpError(400, 'Nom du groupe : 2 à 30 caractères');
      const other = q.teamByName.get(name);
      if (other && other.id !== t.id) throw new HttpError(409, 'Ce groupe existe déjà');
    }
    const color = body.color !== undefined && COLORS.includes(body.color) ? body.color : t.color;
    const perms = body.perms ? normPerms({ ...t.perms, ...body.perms }) : t.perms;
    q.updateTeam2.run(name, color, JSON.stringify(perms), t.id);
    loadTeams();
    configChanged();
    return adminState();
  },

  'DELETE /api/admin/teams': async (req) => {
    requireSuper(req);
    const { id } = await readJson(req);
    if (!teams.has(Number(id))) throw new HttpError(404, 'Groupe introuvable');
    q.deleteTeam.run(Number(id));
    loadTeams();
    configChanged();
    return adminState();
  },

  'PATCH /api/admin/settings': async (req) => {
    requireSuper(req);
    const body = await readJson(req);
    if (body.settings) {
      const next = { ...settings };
      for (const [k, v] of Object.entries(body.settings)) {
        const spec = SETTINGS_SPEC[k];
        if (!spec) continue;
        if (spec.type === 'bool') next[k] = !!v;
        else {
          const n = Math.round(Number(v));
          if (!Number.isFinite(n) || n < spec.min || n > spec.max) throw new HttpError(400, `${spec.label} : entre ${spec.min} et ${spec.max}`);
          next[k] = n;
        }
      }
      settings = next;
      q.setSetting.run('config', JSON.stringify(settings));
    }
    if (body.defaultPerms) {
      defaultPerms = normPerms({ ...defaultPerms, ...body.defaultPerms });
      q.setSetting.run('perms', JSON.stringify(defaultPerms));
    }
    configChanged();
    return adminState();
  },

  'POST /api/admin/reset': async (req) => {
    requireSuper(req);
    const { what, mode, username } = await readJson(req);
    const target = username ? userOr404(username) : null;
    if (what === 'scores') {
      if (target) q.deleteScoresUser.run(target.id);
      else if (mode === 'all') q.deleteScoresAll.run();
      else if (MODES[mode]) q.deleteScoresMode.run(mode);
      else throw new HttpError(400, 'Mode inconnu');
    } else if (what === 'achievements') {
      if (target) q.deleteAchUser.run(target.id); else q.deleteAchAll.run();
    } else if (what === 'progress') {
      if (target) q.deletePortStatsUser.run(target.id); else q.deletePortStatsAll.run();
    } else if (what === 'duels') {
      q.deleteDuelsAll.run();
    } else throw new HttpError(400, 'Remise à zéro inconnue');
    broadcast('scores', { reset: true });
    return { ...adminState(), ...q.counts.get() };
  },

  'POST /api/admin/reset-ports': (req) => {
    const u = requireSuper(req);
    seedPorts();
    broadcast('ports', { by: u.username, action: 'reset' });
    return { ports: q.ports.all() };
  },

  /* ---- Partie ---- */

  'POST /api/game/start': async (req) => {
    const u = currentUser(req);
    const body = await readJson(req);
    const mode = body.mode;
    if (!['classic', 'sudden', 'chrono', 'daily', 'review'].includes(mode)) throw new HttpError(400, 'Mode inconnu');
    if (u && u.role === 'root') throw new HttpError(403, 'Le compte root ne joue pas');
    if (!u) {
      if (!body.guest) throw new HttpError(401, 'Connexion requise');
      if (!settings.guest) throw new HttpError(403, 'Le mode invité est désactivé');
      if (mode === 'review') throw new HttpError(403, 'La révision ciblée demande un compte');
      if (rateLimited(req, 'guest', 120, 3600e3)) throw new HttpError(429, 'Trop de parties, réessaie plus tard');
      if (games.size > 5000) throw new HttpError(503, 'Serveur chargé, réessaie dans un instant');
    }
    const perms = permsOf(u);
    if (!perms['mode_' + mode]) throw new HttpError(403, 'Ce mode ne t\'est pas ouvert');
    if (u) dropGamesOf(u.id);

    const all = q.ports.all();
    let opts;
    if (mode === 'daily') {
      const day = dayKey();
      if (u && q.dailyRow.get(u.id, day)) throw new HttpError(409, 'Tu as déjà relevé le défi du jour, reviens demain');
      let pool = all.filter(p => p.level <= 2);
      if (pool.length < 4) pool = all;
      const script = makeScript(pool, Math.min(settings.dailyQuestions, pool.length), seededRng(`daily:${day}:${secret}`));
      opts = { pool, script, level: 0, mult: 1, perms };
    } else if (mode === 'review') {
      const picked = reviewPick(u.id, all, Math.min(settings.reviewQuestions, all.length));
      opts = { pool: all, queue: shuffle(picked), level: 0, mult: 1, perms };
    } else {
      const level = [1, 2, 3].includes(Number(body.level)) ? Number(body.level) : 1;
      if ((level >= 2 && !perms.level_2) || (level === 3 && !perms.level_3)) throw new HttpError(403, 'Ce palier ne t\'est pas ouvert');
      const pool = all.filter(p => p.level <= level);
      if (pool.length < 4) throw new HttpError(400, 'Pas assez de ports dans ce palier');
      opts = { pool, level, mult: LEVELS[level].mult, perms };
    }
    if (all.length < 4) throw new HttpError(500, 'Pas assez de ports en base');

    const game = newGame(u, mode, opts);
    if (mode === 'daily' && u) {
      game.dailyRowId = Number(q.insertScore.run(u.id, 'daily', 0, 0, 0, 0, 0, Date.now(), 0, dayKey()).lastInsertRowid);
    }
    const question = buildQuestion(game);
    return { gameId: game.id, mode, level: game.level, question, state: gameState(game) };
  },

  'POST /api/game/hint': async (req) => {
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    if (!game.perms.hints) throw new HttpError(403, 'Les aides sont désactivées');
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
    if (game.mode === 'duel') {
      const duel = duelsLive.get(game.duelId);
      if (duel && now < duel.startsAt - 300) throw new HttpError(400, 'Le duel n\'a pas encore commencé');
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
    game.pending = false;
    let gained = 0;
    let speed = 0;
    if (ok) {
      speed = speedBonus(Math.max(0, now - c.issuedAt));
      if (speed === 100) game.fast += 1;
      gained = Math.round((100 + speed) * multiplier(game.streak) * (c.hinted ? 0.5 : 1) * game.mult);
      game.score += gained;
      game.correct += 1;
      game.streak += 1;
      game.bestStreak = Math.max(game.bestStreak, game.streak);
    } else {
      game.streak = 0;
      game.mistakes.push({ port: c.target.port, label: c.target.label, protocol: c.target.protocol, given, kind: c.kind });
      if (game.mode === 'chrono') game.deadline -= game.penalty;
      else if (game.maxLives > 0) game.lives -= 1;
      /* En revision, un port rate revient quelques questions plus tard */
      if (game.mode === 'review' && game.answered < game.limit) {
        game.queue.splice(Math.max(0, game.queue.length - 3), 0, c.target);
      }
    }
    if (game.userId) q.portStatsUp.run(game.userId, c.target.port, ok ? 1 : 0, ok ? 1 : 0, now, ok ? 0 : now);

    const out = {
      correct: ok, gained, speed, hinted: c.hinted, expected,
      penaltyMs: !ok && game.mode === 'chrono' ? game.penalty : 0,
      requeued: !ok && game.mode === 'review',
    };

    if (game.mode === 'duel') {
      const duel = duelsLive.get(game.duelId);
      if (duel) {
        const other = duel.players.find(id => id !== game.userId);
        sendTo(other, 'duel-progress', { duelId: duel.id, answered: game.answered, score: game.score, correct: game.correct, last: ok, total: duel.total });
      }
    }

    const dead = game.maxLives > 0 && game.lives <= 0;
    if (dead || exhausted(game)) {
      out.finished = true;
      out.result = finishGame(game, { completed: !dead && game.mode !== 'chrono' });
      out.state = gameState(game);
      return out;
    }
    out.state = gameState(game);
    out.question = buildQuestion(game);
    out.state.total = totalOf(game);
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
    const game = games.get(String(gameId || ''));
    if (game) {
      const u = currentUser(req);
      if (game.guest || (u && game.userId === u.id)) dropGame(game);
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
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

/* index.html est servi avec une empreinte des fichiers pour forcer la mise a jour du cache */
const ASSETS = ['style.css', 'app.js', 'extra.js', 'avatars.js'];
const ASSET_VERSION = crypto.createHash('sha1')
  .update(ASSETS.map(f => fs.readFileSync(path.join(PUBLIC_DIR, f))).join(''))
  .digest('hex').slice(0, 10);
const INDEX_HTML = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
  .replace(/(href|src)="\/(style\.css|app\.js|extra\.js|avatars\.js)"/g, `$1="/$2?v=${ASSET_VERSION}"`);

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
    const u = currentUser(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    listeners.set(res, u ? u.id : null);
    presenceChanged();
    req.on('close', () => { listeners.delete(res); presenceChanged(); });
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
  for (const res of listeners.keys()) res.end();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
