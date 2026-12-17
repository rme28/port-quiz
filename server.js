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
const BOARDS = ['classic', 'sudden', 'chrono', 'daily', 'duel'];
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
  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY,
    players INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS match_players (
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    score INTEGER NOT NULL,
    place INTEGER NOT NULL,
    won INTEGER NOT NULL DEFAULT 0,
    forfeit INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, user_id)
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
/* Explication courte de chaque port, montree apres une erreur */
if (!columns('ports').includes('info')) {
  db.exec("ALTER TABLE ports ADD COLUMN info TEXT NOT NULL DEFAULT ''");
  const set = db.prepare('UPDATE ports SET info = ? WHERE port = ?');
  for (const p of SEED) set.run(p.info || '', p.port);
}
/* Serie de bonnes reponses qui continue d'une partie a l'autre (reglage desactive par defaut) */
if (!columns('users').includes('run_streak')) db.exec('ALTER TABLE users ADD COLUMN run_streak INTEGER NOT NULL DEFAULT 0');
/* Preference du joueur apres une erreur : 0 = attendre Entree ou un clic, 1 = suite automatique apres 5 s */
if (!columns('users').includes('auto_next')) db.exec('ALTER TABLE users ADD COLUMN auto_next INTEGER NOT NULL DEFAULT 0');
/* Choix du joueur de ne pas apparaitre dans le classement de tout le monde */
if (!columns('users').includes('hide_global')) db.exec('ALTER TABLE users ADD COLUMN hide_global INTEGER NOT NULL DEFAULT 0');
/* Succes crees depuis l'application */
db.exec(`
  CREATE TABLE IF NOT EXISTS custom_achievements (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    icon TEXT NOT NULL,
    tier INTEGER NOT NULL,
    kind TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'any',
    level INTEGER NOT NULL DEFAULT 0,
    threshold INTEGER NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
`);
if (!columns('scores').includes('level')) db.exec('ALTER TABLE scores ADD COLUMN level INTEGER NOT NULL DEFAULT 1');
if (!columns('scores').includes('day')) db.exec('ALTER TABLE scores ADD COLUMN day TEXT');
db.exec('CREATE INDEX IF NOT EXISTS scores_day ON scores(mode, day)');
db.exec('CREATE INDEX IF NOT EXISTS users_team ON users(team_id)');
db.exec(`
  CREATE TABLE IF NOT EXISTS user_teams (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, team_id)
  );
  CREATE INDEX IF NOT EXISTS user_teams_team ON user_teams(team_id);
  CREATE INDEX IF NOT EXISTS match_players_user ON match_players(user_id);
`);

/* Visibilite choisie par le joueur dans chacun de ses groupes : 1 = absent du classement et des duels du groupe */
if (!columns('user_teams').includes('hidden')) db.exec('ALTER TABLE user_teams ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
/* Palier joue pendant un duel (0 pour les duels enregistres avant ce champ) */
if (!columns('matches').includes('level')) db.exec('ALTER TABLE matches ADD COLUMN level INTEGER NOT NULL DEFAULT 0');

/* Un joueur peut appartenir a plusieurs groupes : l'ancienne colonne team_id passe dans user_teams */
db.exec(`INSERT OR IGNORE INTO user_teams (user_id, team_id)
  SELECT id, team_id FROM users WHERE team_id IS NOT NULL AND role != 'root'`);
db.exec('UPDATE users SET team_id = NULL WHERE team_id IS NOT NULL');

/* Les anciens duels a deux deviennent des salles, qui acceptent maintenant jusqu'a 20 joueurs */
if (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'duels'").get()) {
  db.exec('BEGIN');
  try {
    const addMatch = db.prepare('INSERT INTO matches (players, created_at) VALUES (2, ?)');
    const addPlayer = db.prepare('INSERT INTO match_players (match_id, user_id, score, place, won, forfeit) VALUES (?, ?, ?, ?, ?, ?)');
    for (const d of db.prepare('SELECT * FROM duels ORDER BY id').all()) {
      const id = Number(addMatch.run(d.created_at).lastInsertRowid);
      for (const [uid, score, other] of [[d.a_id, d.a_score, d.b_id], [d.b_id, d.b_score, d.a_id]]) {
        const won = d.winner_id === uid ? 1 : 0;
        addPlayer.run(id, uid, score, d.winner_id == null || won ? 1 : 2, won, d.forfeit && d.winner_id === other ? 1 : 0);
      }
    }
    db.exec('DROP TABLE duels');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function seedPorts() {
  db.exec('DELETE FROM ports');
  const ins = db.prepare('INSERT INTO ports (port, label, protocol, level, info) VALUES (?, ?, ?, ?, ?)');
  for (const p of SEED) ins.run(p.port, p.label, p.protocol, p.level, p.info || '');
}
if (db.prepare('SELECT COUNT(*) n FROM ports').get().n === 0) seedPorts();

const BOARD_COLS = 'u.id, u.id AS uid, u.username, u.avatar, u.color, u.role, u.hide_global';

const q = {
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  usersOfTeam: db.prepare(`SELECT u.* FROM users u JOIN user_teams m ON m.user_id = u.id
    WHERE m.team_id = ? AND u.role != 'root' ORDER BY u.username`),
  insertUser: db.prepare('INSERT INTO users (username, pass_hash, avatar, color, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  updateLook: db.prepare('UPDATE users SET avatar = ?, color = ? WHERE id = ?'),
  updateAutoNext: db.prepare('UPDATE users SET auto_next = ? WHERE id = ?'),
  updateHideGlobal: db.prepare('UPDATE users SET hide_global = ? WHERE id = ?'),
  runHit: db.prepare('UPDATE users SET run_streak = run_streak + 1 WHERE id = ? RETURNING run_streak'),
  runMiss: db.prepare('UPDATE users SET run_streak = 0 WHERE id = ?'),
  runReset: db.prepare('UPDATE users SET run_streak = 0'),
  groupless: db.prepare("SELECT id FROM users WHERE role != 'root' AND id NOT IN (SELECT user_id FROM user_teams)"),
  customAchs: db.prepare('SELECT * FROM custom_achievements ORDER BY id'),
  insertCustomAch: db.prepare(`INSERT INTO custom_achievements (name, description, icon, tier, kind, mode, level, threshold, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  updateCustomAch: db.prepare('UPDATE custom_achievements SET name = ?, description = ?, icon = ?, tier = ?, kind = ?, mode = ?, level = ?, threshold = ? WHERE id = ?'),
  deleteCustomAch: db.prepare('DELETE FROM custom_achievements WHERE id = ?'),
  deleteAchCode: db.prepare('DELETE FROM achievements WHERE code = ?'),
  achHolders: db.prepare('SELECT COUNT(*) AS n FROM achievements WHERE code = ?'),
  updateRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  memberships: db.prepare('SELECT user_id, team_id, hidden FROM user_teams'),
  setTeamHidden: db.prepare('UPDATE user_teams SET hidden = ? WHERE user_id = ? AND team_id = ?'),
  joinTeam: db.prepare('INSERT OR IGNORE INTO user_teams (user_id, team_id) VALUES (?, ?)'),
  leaveTeam: db.prepare('DELETE FROM user_teams WHERE user_id = ? AND team_id = ?'),
  leaveTeams: db.prepare('DELETE FROM user_teams WHERE user_id = ?'),
  updatePass: db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  listUsers: db.prepare(`
    SELECT u.id, u.username, u.avatar, u.color, u.role, u.created_at,
      (SELECT COUNT(*) FROM scores s WHERE s.user_id = u.id AND s.total > 0) AS games,
      (SELECT MAX(s.created_at) FROM scores s WHERE s.user_id = u.id) AS last_game
    FROM users u
    ORDER BY u.role = 'root' DESC, u.role = 'superadmin' DESC, u.created_at ASC`),
  insertSession: db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?'),
  countOtherSessions: db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND token != ? AND expires_at > ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),

  teams: db.prepare('SELECT * FROM teams ORDER BY name'),
  teamByName: db.prepare('SELECT id FROM teams WHERE name = ?'),
  insertTeam: db.prepare('INSERT INTO teams (name, color, perms, created_at) VALUES (?, ?, ?, ?)'),
  updateTeam2: db.prepare('UPDATE teams SET name = ?, color = ?, perms = ? WHERE id = ?'),
  deleteTeam: db.prepare('DELETE FROM teams WHERE id = ?'),

  ports: db.prepare('SELECT port, label, protocol, level, info FROM ports ORDER BY port'),
  portGet: db.prepare('SELECT port, label, protocol, level, info FROM ports WHERE port = ?'),
  portInsert: db.prepare('INSERT INTO ports (port, label, protocol, level, info) VALUES (?, ?, ?, ?, ?)'),
  portUpdate: db.prepare('UPDATE ports SET port = ?, label = ?, protocol = ?, level = ?, info = ? WHERE port = ?'),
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
    WHERE s.mode = ? AND s.created_at >= ? AND s.total > 0 AND (? = 0 OR s.level = ?)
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
  bestOfLevel: db.prepare('SELECT MAX(score) AS best FROM scores WHERE user_id = ? AND mode = ? AND level = ? AND total > 0'),
  userStatsLevel: db.prepare(`
    SELECT mode, level, MAX(score) AS best, COUNT(*) AS games
    FROM scores WHERE user_id = ? AND total > 0 AND level > 0 GROUP BY mode, level`),
  userStats: db.prepare(`
    SELECT mode, MAX(score) AS best, COUNT(*) AS games, SUM(correct) AS correct, SUM(total) AS total
    FROM scores WHERE user_id = ? AND total > 0 GROUP BY mode`),
  userTotals: db.prepare('SELECT COUNT(*) AS games, MAX(created_at) AS last FROM scores WHERE user_id = ? AND total > 0'),
  gamesCount: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE user_id = ? AND total > 0'),
  modeCount: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE user_id = ? AND mode = ? AND total > 0'),
  dailyRow: db.prepare("SELECT id, score, correct, total FROM scores WHERE user_id = ? AND mode = 'daily' AND day = ?"),
  historyOf: db.prepare('SELECT mode, level, score, correct, total, best_combo FROM scores WHERE user_id = ? AND total > 0'),
  duelHistoryOf: db.prepare('SELECT mp.won, m.players FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = ?'),
  playerIds: db.prepare("SELECT id FROM users WHERE role != 'root'"),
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

  insertMatch: db.prepare('INSERT INTO matches (players, created_at, level) VALUES (?, ?, ?)'),
  /* Classement des duels : victoires, puis meilleur taux de victoire */
  boardDuel: db.prepare(`
    SELECT ${BOARD_COLS}, SUM(mp.won) AS score, MAX(m.created_at) AS at, 0 AS level, COUNT(*) AS games
    FROM match_players mp JOIN matches m ON m.id = mp.match_id JOIN users u ON u.id = mp.user_id
    WHERE m.created_at >= ? AND (? = 0 OR m.level = ?)
    GROUP BY mp.user_id`),
  insertMatchPlayer: db.prepare('INSERT INTO match_players (match_id, user_id, score, place, won, forfeit) VALUES (?, ?, ?, ?, ?, ?)'),
  duelStats: db.prepare('SELECT COUNT(*) AS played, COALESCE(SUM(won), 0) AS wins FROM match_players WHERE user_id = ?'),
  deleteDuelsAll: db.prepare('DELETE FROM matches'),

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
  showTeams: { section: 'Profils', type: 'bool', def: false, label: 'Afficher les groupes', desc: 'Groupes de chaque joueur sous son pseudo : classements, profils et duels. Sinon, chacun ne voit que les siens.' },
  showRoles: { section: 'Profils', type: 'bool', def: false, label: 'Afficher les statuts', desc: 'Badges Administrateur et Super admin visibles sur les profils. Sinon, seule l\'administration les montre.' },
  hints: { section: 'Partie', type: 'bool', def: true, label: 'Aides autorisées', desc: 'Indice et 50/50, qui divisent les points par deux.' },
  achievements: { section: 'Partie', type: 'bool', def: true, label: 'Succès', desc: 'Badges à débloquer en jouant.' },
  carryStreak: { section: 'Partie', type: 'bool', def: false, label: 'Séries sur plusieurs parties', desc: 'Pour les succès de série, les bonnes réponses d\'affilée continuent d\'une partie à l\'autre et seule une erreur remet le compteur à zéro. Le score et le multiplicateur restent comptés partie par partie.' },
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
  { key: 'board_global', cat: 'Classement et visibilité', label: 'Voir le classement général', def: true },
  { key: 'board_group', cat: 'Classement et visibilité', label: 'Voir le classement du groupe', def: true },
  { key: 'appear_global', cat: 'Classement et visibilité', label: 'Apparaître dans le classement général', def: true },
  { key: 'see_profiles', cat: 'Classement et visibilité', label: 'Consulter le profil des autres', desc: 'Succès et meilleurs scores des joueurs visibles', def: true },
  { key: 'track_group', cat: 'Responsabilités', label: 'Suivre la progression du groupe', desc: 'Rôle de formateur : statistiques port par port de chaque membre', def: false },
  { key: 'ports_edit', cat: 'Responsabilités', label: 'Modifier la liste des ports', def: false },
  { key: 'ach_edit', cat: 'Responsabilités', label: 'Créer et modifier des succès', desc: 'Nouveaux badges à débloquer, avec leur déclencheur', def: false },
];
const PERM_KEYS = PERMS.map(p => p.key);
const HIDDEN_FOR_ISOLATED = ['duel', 'board_global', 'board_group', 'appear_global', 'see_profiles', 'track_group'];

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
  loadMemberships();
}

/* Appartenances gardees en memoire : les classements les consultent pour chaque ligne */
let memberOf = new Map();
let permsCache = new Map();
let hiddenIn = new Map();
function loadMemberships() {
  permsCache = new Map();
  memberOf = new Map();
  hiddenIn = new Map();
  for (const r of q.memberships.all()) {
    if (!memberOf.has(r.user_id)) memberOf.set(r.user_id, []);
    memberOf.get(r.user_id).push(r.team_id);
    if (r.hidden) {
      if (!hiddenIn.has(r.user_id)) hiddenIn.set(r.user_id, new Set());
      hiddenIn.get(r.user_id).add(r.team_id);
    }
  }
}
loadTeams();

/* Groupe par defaut : les nouveaux joueurs y entrent, et tout joueur qui perd son dernier groupe y revient.
   Il existe toujours : s'il manque, le groupe "Général" est repris ou cree. Root reste hors groupe. */
let defaultTeamId = readSetting('defaultTeam', null);
if (defaultTeamId == null || !teams.has(defaultTeamId)) {
  let t = q.teamByName.get('Général');
  if (!t) {
    q.insertTeam.run('Général', '#c8ced6', JSON.stringify(defaultPerms), Date.now());
    t = q.teamByName.get('Général');
  }
  defaultTeamId = t.id;
  q.setSetting.run('defaultTeam', JSON.stringify(defaultTeamId));
  loadTeams();
}
const defaultTeam = () => defaultTeamId;

/* Range dans le groupe par defaut les joueurs restes sans groupe, et dit s'il y en avait */
function regroup() {
  const lost = q.groupless.all();
  for (const { id } of lost) q.joinTeam.run(id, defaultTeamId);
  return lost.length > 0;
}
if (regroup()) loadMemberships();

const teamIdsOf = u => (u ? (memberOf.get(u.id) || []).filter(id => teams.has(id)) : []);
const teamsOf = u => teamIdsOf(u).map(id => teams.get(id)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
const teamCards = u => teamsOf(u).map(t => teamCard(t.id));
/* Le joueur apparait-il dans le classement et les duels de ce groupe ? */
const shownIn = (uid, teamId) => !hiddenIn.get(uid)?.has(teamId);
const visibleTeamsOf = u => teamsOf(u).filter(t => shownIn(u.id, t.id));
function sharedTeams(a, b) {
  const other = new Set(teamIdsOf(b));
  return teamsOf(a).filter(t => other.has(t.id));
}
/* Groupes communs ou chacun des deux joueurs a choisi d'apparaitre */
function sharedVisibleTeams(a, b) {
  const other = new Set(visibleTeamsOf(b).map(t => t.id));
  return visibleTeamsOf(a).filter(t => other.has(t.id));
}

const isSuper = u => !!u && (u.role === 'root' || u.role === 'superadmin');

function teamCard(id) {
  const t = id != null ? teams.get(id) : null;
  return t ? { id: t.id, name: t.name, color: t.color } : null;
}

/* Droits effectifs, calcules une fois par joueur et par statut : les classements les consultent pour chaque ligne.
   Le cache se vide des que les groupes, les appartenances ou les reglages changent. */
function permsOf(u) {
  if (!u) return computePerms(null);
  const key = u.id + ':' + u.role;
  let p = permsCache.get(key);
  if (!p) permsCache.set(key, p = Object.freeze(computePerms(u)));
  return p;
}

/* Droits effectifs : statut, puis groupe (ou droits par defaut), puis interrupteurs globaux */
function computePerms(u) {
  const out = {};
  if (!u) {
    for (const k of PERM_KEYS) out[k] = false;
    Object.assign(out, { mode_classic: true, mode_sudden: true, mode_chrono: true, mode_daily: true, level_2: true, level_3: true, hints: true });
  } else if (isSuper(u)) {
    for (const k of PERM_KEYS) out[k] = true;
  } else {
    /* Plusieurs groupes : un droit est accorde des qu'un des groupes l'accorde */
    const mine = teamsOf(u);
    for (const k of PERM_KEYS) out[k] = mine.some(t => t.perms[k]);
    if (u.role === 'admin') { out.ports_edit = true; out.ach_edit = true; }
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

/* Groupes dont un joueur peut suivre la progression */
function trackable(u) {
  if (!u || u.role === 'isolated') return [];
  return isSuper(u) ? teamsOf(u) : teamsOf(u).filter(t => t.perms.track_group);
}

function canTrack(v, t) {
  if (t.role === 'root') return false;
  if (t.id === v.id || isSuper(v)) return true;
  if (v.role === 'isolated') return false;
  return sharedTeams(v, t).some(x => x.perms.track_group);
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
  if (!root) q.insertUser.run('root', hashPassword(ROOT_PASSWORD), 'crown', '#f5b82e', 'root', Date.now());
  else {
    if (!checkPassword(ROOT_PASSWORD, root.pass_hash)) q.updatePass.run(hashPassword(ROOT_PASSWORD), root.id);
    if (root.role !== 'root') q.updateRole.run('root', root.id);
    q.leaveTeams.run(root.id);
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
    autoNext: !!u.auto_next,
    /* null : le droit d'apparaitre dans le classement de tout le monde n'est pas accorde */
    showGlobal: permsOf(u).appear_global && u.role !== 'isolated' ? !u.hide_global : null,
    super: isSuper(u),
    root: u.role === 'root',
    isolated: u.role === 'isolated',
    teams: teamsOf(u).map(t => ({ ...teamCard(t.id), hidden: !shownIn(u.id, t.id) })),
  };
}

/* Ce que les autres voient d'un joueur : le statut n'apparait que si l'option est cochee */
/* Groupes des autres joueurs : visibles seulement si l'option est cochee */
const shownTeams = u => (settings.showTeams ? visibleTeamsOf(u).map(t => teamCard(t.id)) : []);

function playerCard(u, full = false) {
  const out = { ...card(u), teams: full ? teamCards(u) : shownTeams(u) };
  if (settings.showRoles) out.role = isSuper(u) ? 'superadmin' : u.role === 'admin' ? 'admin' : 'user';
  return out;
}

function statsOf(userId) {
  const stats = {};
  for (const r of q.userStats.all(userId)) stats[r.mode] = { ...r, levels: {} };
  for (const r of q.userStatsLevel.all(userId)) if (stats[r.mode]) stats[r.mode].levels[r.level] = { best: r.best, games: r.games };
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
  for (const t of teamsOf(u)) if (isSuper(u) || t.perms.board_group) out.push('g' + t.id);
  if (!out.length) out.push('self');
  return out;
}

/* Present dans le classement de tout le monde : droit du groupe, puis choix du joueur */
const appearsGlobal = u => u.role !== 'isolated' && u.role !== 'root' && permsOf(u).appear_global && !u.hide_global;

function inScope(r, scope, viewer) {
  if (r.role === 'root') return false;
  if (scope === 'self') return r.uid === viewer.id;
  if (r.role === 'isolated') return false;
  if (/^g\d+$/.test(scope)) {
    const id = Number(scope.slice(1));
    return (memberOf.get(r.uid) || []).includes(id) && shownIn(r.uid, id);
  }
  return appearsGlobal(r);
}

/* level : 0 pour tous les paliers confondus, sinon uniquement les parties jouees dans ce palier */
function boardRows(mode, period, scope, viewer, level = 0) {
  let rows;
  if (mode === 'daily') rows = period === 'day' ? q.boardDay.all(dayKey()) : q.boardSum.all(since(period));
  else if (mode === 'duel') rows = q.boardDuel.all(since(period), level, level);
  else rows = q.boardMax.all(mode, since(period), level, level);
  rows = rows.filter(r => inScope(r, scope, viewer));
  /* A egalite : en duel le meilleur taux de victoire, sinon le premier arrive */
  if (mode === 'duel') rows.sort((a, b) => b.score - a.score || b.score / b.games - a.score / a.games || b.games - a.games);
  else rows.sort((a, b) => b.score - a.score || a.at - b.at);
  return rows;
}

function pubRow(r) {
  return { username: r.username, avatar: r.avatar, color: r.color, score: r.score, games: r.games, at: r.at, created_at: r.at, level: r.level, teams: shownTeams({ id: r.uid }) };
}

function rankIn(mode, period, viewer, level = 0) {
  const scope = scopesOf(viewer)[0];
  if (!scope || scope === 'self') return null;
  const idx = boardRows(mode, period, scope, viewer, level).findIndex(r => r.uid === viewer.id);
  return idx >= 0 ? idx + 1 : null;
}

function levelParam(url) {
  const l = Number(url.searchParams.get('level') || 0);
  return [1, 2, 3].includes(l) ? l : 0;
}

function canSeeProfile(v, t) {
  if (v.id === t.id || isSuper(v)) return true;
  if (t.role === 'root') return false;
  if (canTrack(v, t)) return true;
  const p = permsOf(v);
  if (!p.see_profiles || v.role === 'isolated' || t.role === 'isolated') return false;
  if (sharedVisibleTeams(v, t).some(x => x.perms.board_group)) return true;
  return p.board_global && appearsGlobal(t);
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
  { code: 'streak_10', name: 'Faillot', desc: 'Enchaîner 10 bonnes réponses', icon: 'apple', tier: 1 },
  { code: 'streak_25', name: 'Inarrêtable', desc: 'Enchaîner 25 bonnes réponses', icon: 'flame', tier: 3 },
  { code: 'miss_5', name: 'Gros looser', desc: 'Enchaîner 5 erreurs dans une partie', icon: 'slump', tier: 1 },
  { code: 'miss_10', name: 'C\'est honteux !', desc: 'Enchaîner 10 erreurs dans une partie', icon: 'shame', tier: 2 },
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
  { code: 'duel_arena', name: 'Roi de l\'arène', desc: 'Gagner un duel à 5 joueurs ou plus', icon: 'crown', tier: 3 },
  { code: 'review_10', name: 'Studieux', desc: 'Terminer 10 révisions ciblées', icon: 'book', tier: 2 },
  { code: 'master_half', name: 'Mi-parcours', desc: 'Maîtriser la moitié des ports', icon: 'target', tier: 2 },
  { code: 'master_all', name: 'Encyclopédie', desc: 'Maîtriser tous les ports', icon: 'crown', tier: 3 },
  { code: 'games_50', name: 'Habitué', desc: 'Jouer 50 parties', icon: 'trophy', tier: 2 },
  { code: 'record', name: 'Numéro un', desc: 'Battre le record d\'un mode', icon: 'trophy', tier: 3 },
  { code: 'score_10k', name: 'Faillot suprême', desc: 'Marquer 10 000 points dans une partie', icon: 'apple', tier: 2 },
  { code: 'score_20k', name: 'IA originel', desc: 'Marquer 20 000 points dans une partie', icon: 'chip', tier: 3 },
  { code: 'almost', name: 'Cheh', desc: 'Finir une partie à une seule réponse du sans-faute', icon: 'shame', tier: 2 },
];
const ACH_BY_CODE = new Map(ACHIEVEMENTS.map(a => [a.code, a]));

/* Declencheurs proposes pour les succes crees depuis l'application.
   game : evalue sur la partie qui vient de se terminer, avec filtre de mode et de palier. */
const ACH_MODES = { any: 'Tous les modes', classic: 'Classique', sudden: 'Mort subite', chrono: 'Chrono', daily: 'Défi du jour', review: 'Révision ciblée', duel: 'Duel' };
const TRIGGERS = [
  { key: 'streak', label: 'Enchaîner des bonnes réponses', unit: 'bonnes réponses d\'affilée', game: true, min: 2, max: 500 },
  { key: 'misses', label: 'Enchaîner des erreurs', unit: 'erreurs d\'affilée', game: true, min: 2, max: 500 },
  { key: 'correct', label: 'Bonnes réponses dans une partie', unit: 'bonnes réponses', game: true, min: 1, max: 1000 },
  { key: 'score', label: 'Score dans une partie', unit: 'points', game: true, min: 100, max: 10000000 },
  { key: 'fast', label: 'Réponses éclair dans une partie', unit: 'réponses en moins de 2 s', game: true, min: 1, max: 500 },
  { key: 'perfect', label: 'Partie sans aucune erreur', unit: 'réponses au moins', game: true, min: 1, max: 500 },
  { key: 'games', label: 'Parties jouées au total', unit: 'parties', game: false, mode: true, min: 1, max: 100000 },
  { key: 'duel_wins', label: 'Duels gagnés au total', unit: 'victoires', game: false, min: 1, max: 100000 },
  { key: 'mastered', label: 'Ports maîtrisés', unit: 'ports', game: false, min: 1, max: 1000 },
  { key: 'daily_streak', label: 'Défis du jour d\'affilée', unit: 'jours de suite', game: false, min: 2, max: 3650 },
];
const TRIGGER_BY_KEY = new Map(TRIGGERS.map(t => [t.key, t]));

function triggerText(t, a) {
  const n = new Intl.NumberFormat('fr-FR').format(a.threshold);
  const where = a.mode !== 'any' ? ` en ${ACH_MODES[a.mode]}` : '';
  const lvl = a.level ? `, palier ${LEVELS[a.level].name} ou plus` : '';
  switch (t.key) {
    case 'streak': return `Enchaîner ${n} bonnes réponses${where}${lvl}`;
    case 'misses': return `Enchaîner ${n} erreurs${where}${lvl}`;
    case 'correct': return `${n} bonnes réponses dans une partie${where}${lvl}`;
    case 'score': return `Marquer ${n} points dans une partie${where}${lvl}`;
    case 'fast': return `${n} réponses en moins de 2 secondes dans une partie${where}${lvl}`;
    case 'perfect': return `Finir une partie sans erreur avec au moins ${n} réponses${where}${lvl}`;
    case 'games': return `Jouer ${n} parties${where}`;
    case 'duel_wins': return `Gagner ${n} duels`;
    case 'mastered': return `Maîtriser ${n} ports`;
    default: return `Relever le défi du jour ${n} jours de suite`;
  }
}

let customAchs = [];
function loadCustomAchs() {
  customAchs = q.customAchs.all().map(r => ({
    code: 'c' + r.id, id: r.id, custom: true, name: r.name, desc: r.description, icon: r.icon, tier: r.tier,
    kind: r.kind, mode: r.mode, level: r.level, threshold: r.threshold, by: r.created_by,
  }));
}
loadCustomAchs();
const allAchievements = () => [...ACHIEVEMENTS, ...customAchs];
const achByCode = code => ACH_BY_CODE.get(code) || customAchs.find(a => a.code === code);

/* Meilleure serie a retenir pour les succes : celle de la partie, ou celle qui continue d'une partie a l'autre si le reglage est actif */
function seriesOf(game) {
  return settings.carryStreak ? Math.max(game.bestStreak, game.bestRun || 0) : game.bestStreak;
}

function customHit(a, u, game, ctx) {
  const t = TRIGGER_BY_KEY.get(a.kind);
  if (!t) return false;
  if (t.game && a.mode !== 'any' && game.mode !== a.mode) return false;
  if (t.game && a.level && (game.level || 0) < a.level) return false;
  switch (a.kind) {
    case 'streak': return seriesOf(game) >= a.threshold;
    case 'misses': return (game.worstMiss || 0) >= a.threshold;
    case 'correct': return game.correct >= a.threshold;
    case 'score': return game.score >= a.threshold;
    case 'fast': return game.fast >= a.threshold;
    case 'perfect': return game.answered >= a.threshold && game.correct === game.answered;
    case 'games':
      if (a.mode === 'duel') return q.duelStats.get(u.id).played >= a.threshold;
      return (a.mode === 'any' ? q.gamesCount.get(u.id).n : q.modeCount.get(u.id, a.mode).n) >= a.threshold;
    case 'duel_wins': return q.duelStats.get(u.id).wins >= a.threshold;
    case 'mastered': return ctx.mastery.mastered >= a.threshold;
    case 'daily_streak': return dailyStreak(u.id) >= a.threshold;
    default: return false;
  }
}

function validCustomAch(body) {
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const t = TRIGGER_BY_KEY.get(String(body.kind || ''));
  if (!name || name.length > 40) throw new HttpError(400, 'Le nom est vide ou trop long (40 caractères au plus)');
  if (!t) throw new HttpError(400, 'Déclencheur inconnu');
  const threshold = Number(body.threshold);
  if (!Number.isInteger(threshold) || threshold < t.min || threshold > t.max) throw new HttpError(400, `Le seuil doit être compris entre ${t.min} et ${t.max}`);
  const mode = t.game || t.mode ? String(body.mode || 'any') : 'any';
  if (!ACH_MODES[mode]) throw new HttpError(400, 'Mode inconnu');
  let level = t.game ? Number(body.level || 0) : 0;
  if (![0, 1, 2, 3].includes(level)) throw new HttpError(400, 'Palier inconnu');
  if (level === 1) level = 0;
  const tier = Number(body.tier);
  if (![1, 2, 3].includes(tier)) throw new HttpError(400, 'Rang inconnu');
  const icon = String(body.icon || '');
  if (!/^[a-z0-9_]{1,24}$/.test(icon)) throw new HttpError(400, 'Icône inconnue');
  const draft = { kind: t.key, mode, level, threshold };
  let desc = String(body.desc || '').trim().replace(/\s+/g, ' ');
  if (!desc) desc = triggerText(t, draft);
  if (desc.length > 120) throw new HttpError(400, 'La description est trop longue (120 caractères au plus)');
  return { name, desc, icon, tier, ...draft };
}

/* Rattrapage : un succes ajoute apres coup revient a ceux qui en remplissent deja la condition.
   Tout ce que l'historique des parties permet de verifier est recalcule ; les series d'erreurs
   et les reponses eclair ne sont pas conservees, ces succes-la ne comptent qu'a partir de maintenant. */
function longestDailyRun(userId) {
  const days = q.dailyDays.all(userId).map(r => dayNum(r.day));
  let best = 0, run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] - 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

function backfillUser(userId) {
  const rows = q.historyOf.all(userId);
  const duels = q.duelHistoryOf.all(userId);
  if (!rows.length && !duels.length) return [];
  const pools = { 1: 0, 2: 0, 3: 0 };
  for (const p of q.ports.all()) for (const l of [1, 2, 3]) if (p.level <= l) pools[l] += 1;
  /* Partie allee au bout : toutes les questions du palier posees */
  const full = r => r.level && pools[r.level] && r.total >= pools[r.level];
  const any = f => rows.some(f);
  const count = f => rows.filter(f).length;
  const wins = duels.filter(d => d.won).length;
  const m = masteryOf(userId).summary;
  const dailyRun = longestDailyRun(userId);
  const dailyN = settings.dailyQuestions;
  const c = [];
  if (rows.length) c.push('first_game');
  if (any(r => r.best_combo >= 10)) c.push('streak_10');
  if (any(r => r.best_combo >= 25)) c.push('streak_25');
  if (any(r => r.mode === 'classic' && full(r) && r.correct === r.total)) c.push('flawless');
  if (any(r => r.mode === 'classic' && full(r) && r.level === 3 && r.total - r.correct < 3)) c.push('expert');
  if (any(r => r.mode === 'sudden' && full(r) && r.correct === r.total)) c.push('sudden_clear');
  if (any(r => r.mode === 'chrono' && r.correct >= 30)) c.push('chrono_30');
  if (any(r => r.mode === 'daily')) c.push('daily_first');
  if (any(r => r.mode === 'daily' && r.total >= dailyN && r.correct === r.total)) c.push('daily_perfect');
  if (dailyRun >= 7) c.push('daily_7');
  if (count(r => r.mode === 'review') >= 10) c.push('review_10');
  if (rows.length >= 50) c.push('games_50');
  if (wins >= 1) c.push('duel_win');
  if (wins >= 10) c.push('duel_10');
  if (duels.some(d => d.won && d.players >= 5)) c.push('duel_arena');
  if (m.total && m.mastered >= Math.ceil(m.total / 2)) c.push('master_half');
  if (m.total && m.mastered === m.total) c.push('master_all');
  if (any(r => r.score >= 10000)) c.push('score_10k');
  if (any(r => r.score >= 20000)) c.push('score_20k');
  if (any(r => r.total >= 5 && r.correct === r.total - 1 && ((r.mode === 'daily' && r.total >= dailyN) || (['classic', 'sudden'].includes(r.mode) && full(r))))) c.push('almost');
  for (const a of customAchs) {
    const inScope = r => (a.mode === 'any' || r.mode === a.mode) && (!a.level || r.level >= a.level);
    const t = a.threshold;
    let hit = false;
    switch (a.kind) {
      case 'streak': hit = any(r => inScope(r) && r.best_combo >= t); break;
      case 'correct': hit = any(r => inScope(r) && r.correct >= t); break;
      case 'score': hit = any(r => inScope(r) && r.score >= t); break;
      case 'perfect': hit = any(r => inScope(r) && r.total >= t && r.correct === r.total); break;
      case 'games': hit = (a.mode === 'duel' ? duels.length : count(r => a.mode === 'any' || r.mode === a.mode)) >= t; break;
      case 'duel_wins': hit = wins >= t; break;
      case 'mastered': hit = m.mastered >= t; break;
      case 'daily_streak': hit = dailyRun >= t; break;
      default: hit = false;
    }
    if (hit) c.push(a.code);
  }
  return grant(userId, c);
}

/* Passe sur tous les joueurs ; renvoie le nombre de joueurs qui ont recu au moins un succes */
function backfillAll() {
  if (!settings.achievements) return 0;
  let n = 0;
  for (const { id } of q.playerIds.all()) if (backfillUser(id).length) n += 1;
  return n;
}

function grant(userId, codes) {
  const now = Date.now();
  const out = [];
  for (const code of new Set(codes)) {
    if (q.grant.run(userId, code, now).changes > 0) out.push(achByCode(code));
  }
  return out;
}

function checkAchievements(u, game, ctx = {}) {
  if (!settings.achievements || !u || u.role === 'root') return [];
  const c = [];
  if (game.answered > 0) c.push('first_game');
  const streak = seriesOf(game);
  if (streak >= 10) c.push('streak_10');
  if (streak >= 25) c.push('streak_25');
  if (game.fast >= 10) c.push('lightning');
  if (game.worstMiss >= 5) c.push('miss_5');
  if (game.worstMiss >= 10) c.push('miss_10');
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
  if (game.score >= 10000) c.push('score_10k');
  if (game.score >= 20000) c.push('score_20k');
  /* Toutes les questions posees, une seule ratee : il manquait une reponse pour le 100 % */
  const total = totalOf(game);
  if (total && total >= 5 && game.answered >= total && game.correct === game.answered - 1) c.push('almost');
  if (ctx.duelWin) {
    c.push('duel_win');
    if (q.duelStats.get(u.id).wins >= 10) c.push('duel_10');
    if (ctx.duelSize >= 5) c.push('duel_arena');
  }
  const m = masteryOf(u.id).summary;
  if (m.total && m.mastered >= Math.ceil(m.total / 2)) c.push('master_half');
  if (m.total && m.mastered === m.total) c.push('master_all');
  for (const a of customAchs) if (customHit(a, u, game, { ...ctx, mastery: m })) c.push(a.code);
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
    score: 0, streak: 0, bestStreak: 0, correct: 0, answered: 0, index: 0, fast: 0, missRun: 0, worstMiss: 0,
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

/* Apres une erreur, la question suivante n'arrive que quand le joueur a fini de lire l'explication.
   Le chrono est fige pendant ce temps, sans limite : lire ne coute jamais de temps. */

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
  if (game.mode === 'chrono') out.remainingMs = Math.max(0, game.deadline - (game.paused || Date.now()));
  if (game.paused) out.paused = true;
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
      if (duelOver(duel)) resolveDuel(duel);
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
    /* Records et rang comptes dans le palier de la partie */
    const prevBest = q.bestOfLevel.get(u.id, game.mode, game.level).best;
    const prevTop = boardRows(game.mode, 'all', 'global', u, game.level)[0];
    const prevOverall = boardRows(game.mode, 'all', 'global', u)[0];
    q.insertScore.run(u.id, game.mode, game.score, game.correct, game.answered, game.bestStreak, duration, now, game.level, null);
    const counts = game.score > 0 && appearsGlobal(u);
    res.personalBest = prevBest === null || game.score > prevBest;
    res.previousBest = prevBest;
    res.worldRecord = counts && (!prevTop || game.score > prevTop.score);
    res.overallRecord = counts && (!prevOverall || game.score > prevOverall.score);
    res.rank = rankIn(game.mode, 'all', u, game.level);
  }
  res.unlocked = checkAchievements(u, game, { completed, worldRecord: res.overallRecord });
  const visible = appearsGlobal(u);
  broadcast('scores', visible ? { mode: game.mode, level: game.level, username: u.username, score: game.score, record: res.worldRecord } : {});
  return res;
}

/* Abandon : le defi du jour est enregistre tel quel, un duel est perdu par forfait */
function dropGame(game) {
  if (game.finished) return;
  if (game.mode === 'duel') {
    const duel = duelsLive.get(game.duelId);
    if (duel) return forfeitDuel(duel, game.userId);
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

/* Une partie compte comme "en cours" seulement si la page de jeu donne signe de vie.
   Un onglet ferme ou recharge en pleine partie laisse sinon un joueur bloque "en partie". */
const LIVE_MS = 75e3;
function playStatus(userId) {
  const g = activeGameOf(userId);
  if (!g) return 'free';
  if (g.mode === 'duel' && duelsLive.has(g.duelId) && Date.now() - g.touchedAt < 6 * 60e3) return 'duel';
  return Date.now() - g.touchedAt < LIVE_MS ? 'playing' : 'free';
}

/* ------------------------------------------------------------------ */
/* Duels en direct                                                     */
/* ------------------------------------------------------------------ */

const rooms = new Map();
const duelsLive = new Map();
const DUEL_MAX_MS = 5 * 60e3;
const ROOM_MAX = 20;
const INVITE_MS = 45e3;
/* Quand quelqu'un manque, l'hote a ce temps pour decider : lancer sans lui, le relancer ou annuler */
const DECIDE_MS = 60e3;

function armRoom(room, ms, fn) {
  clearTimeout(room.timer);
  room.expires = Date.now() + ms;
  room.timer = setTimeout(fn, ms);
  room.timer.unref();
}

/* Fin du temps de reponse : les invites muets passent absents, sans lancer la partie a leur place */
function expireInvites(room) {
  for (const [uid, state] of room.slots) {
    if (state !== 'pending') continue;
    room.slots.set(uid, 'late');
    sendTo(uid, 'duel-cancel', { id: room.id, reason: 'expired' });
  }
  checkRoom(room);
}

/* Palier ouvert a un joueur selon les droits de ses groupes */
const levelOpen = (perms, l) => l === 1 || (l === 2 && !!perms.level_2) || (l === 3 && !!perms.level_2 && !!perms.level_3);
const maxLevelOf = u => [3, 2, 1].find(l => levelOpen(permsOf(u), l));

function canDuel(a, b) {
  if (!a || !b || a.id === b.id || a.role === 'root' || b.role === 'root') return false;
  const pa = permsOf(a);
  const pb = permsOf(b);
  if (!pa.duel || !pb.duel) return false;
  return sharedVisibleTeams(a, b).length > 0;
}

/* ---- Salle d'attente : l'hote invite jusqu'a 19 joueurs, la partie part quand tout le monde a repondu */

function roomView(room) {
  return {
    id: room.id,
    host: room.cards.get(room.hostId),
    level: room.level,
    phase: room.phase || 'invite',
    players: [...room.slots].map(([uid, state]) => ({ ...room.cards.get(uid), state })),
    expiresIn: Math.max(0, room.expires - Date.now()),
  };
}

function roomPush(room) {
  const view = roomView(room);
  sendTo(room.hostId, 'duel-room', view);
  for (const [uid, state] of room.slots) if (state === 'in') sendTo(uid, 'duel-room', view);
}

function closeRoom(room, reason) {
  if (!rooms.has(room.id)) return;
  rooms.delete(room.id);
  clearTimeout(room.timer);
  for (const [uid, state] of room.slots) if (state === 'pending' || state === 'in') sendTo(uid, 'duel-cancel', { id: room.id, reason });
  if (reason !== 'host') sendTo(room.hostId, 'duel-closed', { id: room.id, reason });
}

function leaveRooms(userId, except) {
  for (const room of [...rooms.values()]) {
    if (room.id === except) continue;
    if (room.hostId === userId) closeRoom(room, 'host');
    else if (room.slots.get(userId) === 'in') {
      room.slots.set(userId, 'left');
      checkRoom(room);
    }
  }
}

function checkRoom(room) {
  if (!rooms.has(room.id)) return;
  const states = [...room.slots.values()];
  if (states.includes('pending')) return roomPush(room);
  /* Lancement automatique seulement si tout le monde a accepte */
  if (states.every(s => s === 'in')) return launchRoom(room);
  if (!states.includes('in')) return closeRoom(room, 'declined');
  if (room.phase !== 'decide') {
    room.phase = 'decide';
    armRoom(room, DECIDE_MS, () => closeRoom(room, 'undecided'));
  }
  roomPush(room);
}

function launchRoom(room) {
  rooms.delete(room.id);
  clearTimeout(room.timer);
  const online = onlineIds();
  const ids = [room.hostId, ...[...room.slots].filter(([, s]) => s === 'in').map(([uid]) => uid)];
  for (const [uid, state] of room.slots) if (state === 'pending') sendTo(uid, 'duel-cancel', { id: room.id, reason: 'started' });
  const players = ids.map(id => q.userById.get(id)).filter(u => u && online.has(u.id));
  if (players.length < 2 || !players.some(u => u.id === room.hostId)) {
    for (const u of players) sendTo(u.id, 'duel-cancel', { id: room.id, reason: 'empty' });
    if (!players.some(u => u.id === room.hostId)) return;
    return sendTo(room.hostId, 'duel-closed', { id: room.id, reason: 'empty' });
  }
  for (const u of players) leaveRooms(u.id, room.id);
  startDuel(players, room.level);
}

/* ---- Partie */

function startDuel(players, level = 2) {
  for (const u of players) dropGamesOf(u.id);
  let pool = q.ports.all().filter(p => p.level <= level);
  if (pool.length < 4) pool = q.ports.all();
  const n = Math.min(settings.duelQuestions, pool.length);
  const script = makeScript(pool, n, cryptoRng);
  const now = Date.now();
  const duel = {
    id: crypto.randomBytes(12).toString('base64url'),
    players: players.map(u => u.id),
    games: {},
    done: new Set(),
    out: new Set(),
    total: n,
    level,
    startedAt: now,
    startsAt: now + 4200 + Math.min(players.length, 20) * 60,
    resolved: false,
  };
  const first = {};
  for (const u of players) {
    const g = newGame(u, 'duel', { pool, script, level, mult: LEVELS[level].mult, perms: permsOf(u) });
    g.duelId = duel.id;
    first[u.id] = buildQuestion(g);
    g.current.issuedAt = duel.startsAt;
    duel.games[u.id] = g;
  }
  duelsLive.set(duel.id, duel);
  duel.timer = setTimeout(() => resolveDuel(duel), DUEL_MAX_MS);
  duel.timer.unref();
  const cards = players.map(card);
  for (const me of players) {
    const g = duel.games[me.id];
    sendTo(me.id, 'duel-start', {
      duelId: duel.id,
      gameId: g.id,
      players: cards,
      question: first[me.id],
      state: gameState(g),
      startsIn: duel.startsAt - Date.now(),
      total: n,
      level,
    });
  }
}

function duelOver(duel) {
  const alive = duel.players.filter(id => !duel.out.has(id));
  return alive.length <= 1 || alive.every(id => duel.done.has(id));
}

function duelProgress(duel, game, extra = {}) {
  const u = q.userById.get(game.userId);
  const payload = {
    duelId: duel.id,
    username: u ? u.username : '',
    answered: game.answered,
    score: game.score,
    correct: game.correct,
    total: duel.total,
    ...extra,
  };
  for (const id of duel.players) if (id !== game.userId) sendTo(id, 'duel-progress', payload);
}

/* Un abandon classe le joueur dernier ; s'il ne reste qu'un joueur en lice, le duel se termine */
function forfeitDuel(duel, userId) {
  if (duel.resolved || duel.out.has(userId)) return;
  duel.out.add(userId);
  const g = duel.games[userId];
  if (g && !g.finished) {
    g.finished = true;
    games.delete(g.id);
    g.result = { mode: 'duel', duel: true, score: g.score, correct: g.correct, answered: g.answered, mistakes: g.mistakes };
  }
  if (g) duelProgress(duel, g, { forfeit: true });
  if (duelOver(duel)) resolveDuel(duel);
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

function resolveDuel(duel) {
  if (duel.resolved) return;
  duel.resolved = true;
  clearTimeout(duel.timer);
  duelsLive.delete(duel.id);
  for (const g of Object.values(duel.games)) {
    if (!g.finished) {
      g.finished = true;
      games.delete(g.id);
      g.result = { mode: 'duel', duel: true, score: g.score, correct: g.correct, answered: g.answered, mistakes: g.mistakes };
    }
  }
  const rows = duel.players.map(id => ({ id, g: duel.games[id], u: q.userById.get(id), forfeit: duel.out.has(id) }));
  rows.sort((a, b) => a.forfeit - b.forfeit || b.g.score - a.g.score || b.g.correct - a.g.correct);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.place = prev && prev.forfeit === r.forfeit && prev.g.score === r.g.score ? prev.place : i + 1;
  });
  const leaders = rows.filter(r => r.place === 1 && !r.forfeit);
  for (const r of rows) r.won = leaders.length === 1 && leaders[0] === r;

  const known = rows.filter(r => r.u);
  if (known.length >= 2) {
    const now = Date.now();
    const matchId = Number(q.insertMatch.run(rows.length, now, duel.level || 0).lastInsertRowid);
    for (const r of known) q.insertMatchPlayer.run(matchId, r.id, r.g.score, r.place, r.won ? 1 : 0, r.forfeit ? 1 : 0);
  }

  const ranking = rows.map(r => ({ ...sideOf(r.g, r.u), place: r.place, forfeit: r.forfeit, won: r.won }));
  duel.payloads = {};
  for (const r of known) {
    const payload = {
      duelId: duel.id,
      total: duel.total,
      level: duel.level,
      size: rows.length,
      place: r.place,
      outcome: r.won ? 'win' : r.place === 1 && !r.forfeit ? 'tie' : 'loss',
      forfeit: r.forfeit,
      ranking: ranking.map((x, i) => ({ ...x, you: rows[i].id === r.id })),
      mistakes: r.g.mistakes,
      unlocked: checkAchievements(r.u, r.g, { duelWin: r.won, duelSize: r.won ? rows.length : 0 }),
    };
    duel.payloads[r.id] = payload;
    sendTo(r.id, 'duel-end', payload);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const g of [...games.values()]) if (now - g.touchedAt > 30 * 60e3) dropGame(g);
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
  const info = String(body.info || '').trim().replace(/\s+/g, ' ');
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'Le port doit être compris entre 1 et 65535');
  if (!label || label.length > 120) throw new HttpError(400, 'Le nom du service est vide ou trop long');
  if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'Protocole inconnu');
  if (![1, 2, 3].includes(level)) throw new HttpError(400, 'Palier inconnu');
  if (info.length > 300) throw new HttpError(400, 'L\'explication est trop longue (300 caractères au plus)');
  return { port: p, label, protocol, level, info };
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
  const users = q.listUsers.all().map(({ id, ...u }) => ({ ...u, teams: teamIdsOf({ id }) }));
  return {
    users,
    teams: [...teams.values()].map(t => ({ ...t, members: users.filter(u => u.teams.includes(t.id)).length })),
    settings,
    defaultPerms,
    defaultTeam: defaultTeam(),
  };
}

function teamList(list) {
  return [...new Set((Array.isArray(list) ? list : [list]).map(checkTeam).filter(id => id != null))];
}

/* Les groupes se gerent aussi sur son propre compte, jamais sur root */
function groupable(actor, target) {
  if (target.role === 'root') throw new HttpError(403, 'Le compte root n\'appartient à aucun groupe');
  if (target.role === 'superadmin' && actor.role !== 'root' && target.id !== actor.id) throw new HttpError(403, 'Seul root peut gérer un super admin');
  return target;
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
    achievements: allAchievements(),
    triggers: TRIGGERS,
    achModes: ACH_MODES,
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
      achievements: { unlocked: ach, total: allAchievements().length },
      mastery: masteryOf(u.id).summary,
      scopes: scopesOf(u),
      tracks: trackable(u).map(t => teamCard(t.id)),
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
    const r = q.insertUser.run(name, hashPassword(String(password)), avatar, color, 'user', Date.now());
    q.joinTeam.run(Number(r.lastInsertRowid), defaultTeam());
    loadMemberships();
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
    const { avatar, color, autoNext, hiddenTeams, showGlobal } = await readJson(req);
    if (avatar !== undefined || color !== undefined) {
      validLook(avatar, color);
      q.updateLook.run(avatar, color, u.id);
    }
    if (autoNext !== undefined) q.updateAutoNext.run(autoNext ? 1 : 0, u.id);
    if (showGlobal !== undefined) q.updateHideGlobal.run(showGlobal ? 0 : 1, u.id);
    /* Groupes dans lesquels le joueur ne veut pas apparaitre (classement et duels) */
    if (hiddenTeams !== undefined) {
      if (!Array.isArray(hiddenTeams)) throw new HttpError(400, 'Liste de groupes invalide');
      const hide = new Set(hiddenTeams.map(Number));
      for (const id of teamIdsOf(u)) q.setTeamHidden.run(hide.has(id) ? 1 : 0, u.id, id);
      loadMemberships();
    }
    broadcast('scores', {});
    return { user: publicUser(q.userById.get(u.id)) };
  },

  /* ---- Reglages du joueur ---- */

  'GET /api/me/sessions': (req) => {
    const u = requireUser(req);
    return { others: q.countOtherSessions.get(u.id, parseCookies(req).pq_session || '', Date.now()).n };
  },

  /* Changer son mot de passe : l'actuel est exige, les autres appareils sont deconnectes */
  'POST /api/me/password': async (req) => {
    const u = requireUser(req);
    if (u.role === 'root') throw new HttpError(403, 'Le mot de passe root se change dans la configuration du serveur');
    if (rateLimited(req, 'password', 10, 15 * 60e3)) throw new HttpError(429, 'Trop de tentatives, patiente quelques minutes');
    const { current = '', next = '' } = await readJson(req);
    if (!checkPassword(String(current), u.pass_hash)) throw new HttpError(401, 'Mot de passe actuel incorrect');
    checkPasswordRules(String(next));
    if (String(next) === String(current)) throw new HttpError(400, 'Le nouveau mot de passe est identique à l\'actuel');
    q.updatePass.run(hashPassword(String(next)), u.id);
    q.deleteOtherSessions.run(u.id, parseCookies(req).pq_session || '');
    return { ok: true };
  },

  'POST /api/me/logout-others': (req) => {
    const u = requireUser(req);
    const n = q.deleteOtherSessions.run(u.id, parseCookies(req).pq_session || '').changes;
    return { closed: n };
  },

  /* ---- Succes crees depuis l'application ---- */

  'POST /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Création de succès non autorisée');
    const a = validCustomAch(await readJson(req));
    if (allAchievements().some(x => x.name.toLowerCase() === a.name.toLowerCase())) throw new HttpError(409, 'Un succès porte déjà ce nom');
    const code = 'c' + q.insertCustomAch.run(a.name, a.desc, a.icon, a.tier, a.kind, a.mode, a.level, a.threshold, u.username, Date.now()).lastInsertRowid;
    loadCustomAchs();
    backfillAll();
    const granted = q.achHolders.get(code).n;
    broadcast('achievements', { by: u.username, action: 'add', name: a.name });
    return { achievements: allAchievements(), granted };
  },

  'PATCH /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Modification des succès non autorisée');
    const body = await readJson(req);
    const id = Number(body.id);
    if (!customAchs.some(x => x.id === id)) throw new HttpError(404, 'Succès introuvable');
    const a = validCustomAch(body);
    if (allAchievements().some(x => x.id !== id && x.name.toLowerCase() === a.name.toLowerCase())) throw new HttpError(409, 'Un succès porte déjà ce nom');
    const before = q.achHolders.get('c' + id).n;
    q.updateCustomAch.run(a.name, a.desc, a.icon, a.tier, a.kind, a.mode, a.level, a.threshold, id);
    loadCustomAchs();
    backfillAll();
    const granted = q.achHolders.get('c' + id).n - before;
    broadcast('achievements', { by: u.username, action: 'edit', name: a.name });
    return { achievements: allAchievements(), granted };
  },

  'DELETE /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Suppression des succès non autorisée');
    const { id } = await readJson(req);
    const a = customAchs.find(x => x.id === Number(id));
    if (!a) throw new HttpError(404, 'Succès introuvable');
    q.deleteAchCode.run(a.code);
    q.deleteCustomAch.run(a.id);
    loadCustomAchs();
    broadcast('achievements', { by: u.username, action: 'delete', name: a.name });
    return { achievements: allAchievements() };
  },

  'GET /api/achievements/holders': (req, res, url) => {
    requirePerm(req, 'ach_edit', 'Non autorisé');
    return { n: q.achHolders.get(String(url.searchParams.get('code') || '')).n };
  },

  /* ---- Ports ---- */

  'GET /api/ports': () => ({ ports: q.ports.all() }),

  'POST /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const p = validPort(await readJson(req));
    if (q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portInsert.run(p.port, p.label, p.protocol, p.level, p.info);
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
    q.portUpdate.run(p.port, p.label, p.protocol, p.level, p.info, previous);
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
    if (!BOARDS.includes(mode)) throw new HttpError(400, 'Mode inconnu');
    const u = currentUser(req);
    if (!u) return { rows: [], me: null, scopes: [] };
    let period = url.searchParams.get('period');
    const periods = mode === 'daily' ? ['day', 'week', 'all'] : ['week', 'all'];
    if (!periods.includes(period)) period = periods[0];
    const scopes = scopesOf(u);
    const asked = url.searchParams.get('scope');
    const scope = scopes.includes(asked) ? asked : scopes[0];
    const level = mode === 'daily' ? 0 : levelParam(url);
    const rows = boardRows(mode, period, scope, u, level);
    const idx = rows.findIndex(r => r.uid === u.id);
    return {
      rows: rows.slice(0, 20).map(pubRow),
      me: idx >= 0 ? { rank: idx + 1, score: rows[idx].score } : null,
      scope, scopes, period, level,
      hidden: /^g\d+$/.test(scope) && !shownIn(u.id, Number(scope.slice(1))),
      teams: teamCards(u),
    };
  },

  'GET /api/overview': (req, res, url) => {
    const u = currentUser(req);
    const base = { ...q.counts.get(), ports: q.ports.all().length };
    if (!u) return { modes: {}, scope: null, ...base };
    const scope = scopesOf(u)[0];
    const level = levelParam(url);
    const first = (m, p) => { const r = boardRows(m, p, scope, u, m === 'daily' ? 0 : level)[0]; return r ? pubRow(r) : null; };
    const modes = {};
    for (const m of ['classic', 'sudden', 'chrono']) modes[m] = { record: first(m, 'all'), week: first(m, 'week') };
    modes.daily = { record: first('daily', 'day'), week: null };
    return { modes, scope, level, teams: teamCards(u), ...base };
  },

  'GET /api/player': (req, res, url) => {
    const v = requireUser(req);
    const t = url.searchParams.get('username') ? userOr404(url.searchParams.get('username')) : v;
    if (!canSeeProfile(v, t)) throw new HttpError(403, 'Ce profil n\'est pas visible pour toi');
    const d = q.duelStats.get(t.id);
    return {
      user: playerCard(t, t.id === v.id || isSuper(v)),
      self: t.id === v.id,
      stats: statsOf(t.id),
      achievements: q.achievementsOf.all(t.id),
      duels: { played: d.played || 0, wins: d.wins || 0 },
      dailyStreak: dailyStreak(t.id),
      mastery: masteryOf(t.id).summary,
      canTrack: canTrack(v, t),
    };
  },

  'GET /api/progress': (req, res, url) => {
    const v = requireUser(req);
    const t = url.searchParams.get('username') ? userOr404(url.searchParams.get('username')) : v;
    if (!canTrack(v, t)) throw new HttpError(403, 'Progression non visible');
    return { user: card(t), self: t.id === v.id, ...masteryOf(t.id) };
  },

  'GET /api/group': (req, res, url) => {
    const v = requireUser(req);
    const list = trackable(v);
    const asked = url.searchParams.get('id');
    const teamId = asked ? Number(asked) : list[0]?.id;
    if (!isSuper(v) && !list.some(t => t.id === teamId)) throw new HttpError(403, 'Suivi du groupe non autorisé');
    const t = teams.get(teamId);
    if (!t) throw new HttpError(404, 'Aucun groupe à suivre');
    return { team: teamCard(t.id), groups: list.map(x => teamCard(x.id)), members: q.usersOfTeam.all(t.id).map(memberSummary) };
  },

  /* ---- Duels ---- */

  'GET /api/duel/players': (req) => {
    const u = requireUser(req);
    if (!permsOf(u).duel) return { allowed: false, players: [], max: ROOM_MAX - 1 };
    const players = [];
    for (const id of onlineIds()) {
      if (id === u.id) continue;
      const o = q.userById.get(id);
      if (!o || !canDuel(u, o)) continue;
      const status = playStatus(o.id);
      players.push({ ...card(o), teams: shownTeams(o), status, busy: status === 'duel', maxLevel: maxLevelOf(o) });
    }
    players.sort((a, b) => a.busy - b.busy || a.username.localeCompare(b.username, 'fr'));
    return { allowed: true, players, max: ROOM_MAX - 1 };
  },

  'POST /api/duel/invite': async (req) => {
    const u = requirePerm(req, 'duel', 'Les duels ne te sont pas ouverts');
    if (rateLimited(req, 'duel', 40, 10 * 60e3)) throw new HttpError(429, 'Trop de défis lancés, patiente un peu');
    const body = await readJson(req);
    const names = [...new Set((Array.isArray(body.usernames) ? body.usernames : [body.username]).map(n => String(n || '').toLowerCase()))].filter(Boolean);
    if (!names.length) throw new HttpError(400, 'Choisis au moins un adversaire');
    if (names.length > ROOM_MAX - 1) throw new HttpError(400, `${ROOM_MAX} joueurs au maximum dans une salle`);
    const level = [1, 2, 3].includes(Number(body.level)) ? Number(body.level) : 2;
    if (!levelOpen(permsOf(u), level)) throw new HttpError(403, 'Ce palier ne t\'est pas ouvert');
    const online = onlineIds();
    const targets = names.map(n => {
      const t = userOr404(n);
      if (!canDuel(u, t)) throw new HttpError(403, `Tu ne peux pas défier ${t.username}`);
      if (!online.has(t.id)) throw new HttpError(409, `${t.username} n'est plus en ligne`);
      if (playStatus(t.id) === 'duel') throw new HttpError(409, `${t.username} est en plein duel`);
      if (!levelOpen(permsOf(t), level)) throw new HttpError(403, `Le palier ${LEVELS[level].name} n'est pas ouvert à ${t.username}`);
      return t;
    });
    leaveRooms(u.id);
    const room = {
      id: crypto.randomBytes(9).toString('base64url'),
      hostId: u.id,
      slots: new Map(targets.map(t => [t.id, 'pending'])),
      cards: new Map([u, ...targets].map(x => [x.id, card(x)])),
      level,
      phase: 'invite',
    };
    rooms.set(room.id, room);
    armRoom(room, INVITE_MS, () => expireInvites(room));
    const view = roomView(room);
    for (const t of targets) sendTo(t.id, 'duel-invite', { ...view, from: card(u), teams: shownTeams(u), expiresIn: INVITE_MS });
    return view;
  },

  /* L'hote renvoie l'invitation a ceux qui ont refuse, laisse passer le delai ou quitte la salle */
  'POST /api/duel/reinvite': async (req) => {
    const u = requireUser(req);
    const { id } = await readJson(req);
    const room = rooms.get(String(id || ''));
    if (!room || room.hostId !== u.id) throw new HttpError(404, 'Cette salle n\'existe plus');
    const online = onlineIds();
    const again = [];
    for (const [uid, state] of room.slots) {
      if (state === 'in' || state === 'pending') continue;
      const t = q.userById.get(uid);
      if (!t || !online.has(uid) || playStatus(uid) === 'duel' || !canDuel(u, t) || !levelOpen(permsOf(t), room.level)) continue;
      room.slots.set(uid, 'pending');
      again.push(uid);
    }
    if (!again.length) throw new HttpError(409, 'Aucun absent n\'est disponible pour le moment');
    room.phase = 'invite';
    armRoom(room, INVITE_MS, () => expireInvites(room));
    const view = roomView(room);
    for (const uid of again) sendTo(uid, 'duel-invite', { ...view, from: room.cards.get(u.id), teams: shownTeams(u), expiresIn: INVITE_MS });
    roomPush(room);
    return view;
  },

  /* L'hote annule la salle, un invite qui avait accepte la quitte */
  'POST /api/duel/cancel': async (req) => {
    const u = requireUser(req);
    const { id } = await readJson(req);
    const room = rooms.get(String(id || ''));
    if (!room) return { ok: true };
    if (room.hostId === u.id) closeRoom(room, 'host');
    else if (room.slots.get(u.id) === 'in') {
      room.slots.set(u.id, 'left');
      checkRoom(room);
    }
    return { ok: true };
  },

  'POST /api/duel/respond': async (req) => {
    const u = requireUser(req);
    const { id, accept } = await readJson(req);
    const room = rooms.get(String(id || ''));
    if (!room || room.slots.get(u.id) !== 'pending') throw new HttpError(404, 'Ce défi a expiré');
    if (accept) {
      const host = q.userById.get(room.hostId);
      if (!host || !canDuel(host, u)) throw new HttpError(403, 'Ce duel n\'est plus possible');
      if (!levelOpen(permsOf(u), room.level)) throw new HttpError(403, `Le palier ${LEVELS[room.level].name} ne t'est pas ouvert`);
      if (!onlineIds().has(host.id)) throw new HttpError(409, `${host.username} n'est plus en ligne`);
      leaveRooms(u.id, room.id);
    }
    room.slots.set(u.id, accept ? 'in' : 'out');
    checkRoom(room);
    return rooms.has(room.id) ? roomView(room) : { ok: true };
  },

  /* L'hote lance la partie sans attendre les retardataires */
  'POST /api/duel/launch': async (req) => {
    const u = requireUser(req);
    const { id, force } = await readJson(req);
    const room = rooms.get(String(id || ''));
    if (!room || room.hostId !== u.id) throw new HttpError(404, 'Cette salle n\'existe plus');
    if (![...room.slots.values()].includes('in')) throw new HttpError(400, 'Personne n\'a encore accepté');
    /* Lancer sans tout le monde doit etre confirme, pour ne laisser personne de cote par erreur */
    const missing = [...room.slots].filter(([, s]) => s !== 'in').map(([uid]) => room.cards.get(uid).username);
    if (missing.length && !force) throw new HttpError(409, `Il manque ${missing.join(', ')}. Confirme pour lancer sans ${missing.length > 1 ? 'eux' : 'cette personne'}.`);
    launchRoom(room);
    return { ok: true };
  },

  /* ---- Super administration ---- */

  'GET /api/admin/state': (req) => {
    requireSuper(req);
    return adminState();
  },

  'POST /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const { username = '', password = '', role = 'user', teamId = null, teamIds } = await readJson(req);
    const name = String(username).trim();
    checkUsername(name);
    checkPasswordRules(String(password));
    checkRole(actor, role);
    const list = teamList(teamIds !== undefined ? teamIds : teamId);
    if (!list.length) list.push(defaultTeam());
    const avatar = AVATARS[crypto.randomInt(AVATARS.length)];
    const color = COLORS[crypto.randomInt(COLORS.length)];
    const r = q.insertUser.run(name, hashPassword(String(password)), avatar, color, role, Date.now());
    for (const id of list) q.joinTeam.run(Number(r.lastInsertRowid), id);
    loadMemberships();
    broadcast('players');
    return adminState();
  },

  'PATCH /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const body = await readJson(req);
    const target = userOr404(body.username);
    const groupsOnly = body.role === undefined && body.password === undefined;
    const u = groupsOnly ? groupable(actor, target) : manageable(actor, target);
    if (body.role !== undefined) checkRole(actor, body.role);
    /* Groupes voulus, calcules avant toute ecriture : un joueur garde toujours au moins un groupe,
       et retombe dans le groupe par defaut s'il perd le dernier */
    const teamsChanged = body.teams !== undefined || body.addTeam != null || body.removeTeam !== undefined;
    let next = null;
    if (teamsChanged) {
      next = new Set(body.teams !== undefined ? teamList(body.teams) : teamIdsOf(u));
      if (body.addTeam != null) next.add(checkTeam(body.addTeam));
      if (body.removeTeam !== undefined) next.delete(Number(body.removeTeam));
      if (!next.size) {
        if (Number(body.removeTeam) === defaultTeam()) throw new HttpError(400, `${u.username} doit garder au moins un groupe. Ajoute-le d'abord à un autre groupe.`);
        next.add(defaultTeam());
      }
    }
    if (body.role !== undefined) q.updateRole.run(body.role, u.id);
    if (next) {
      for (const id of teamIdsOf(u)) if (!next.has(id)) q.leaveTeam.run(u.id, id);
      for (const id of next) q.joinTeam.run(u.id, id);
      loadMemberships();
    }
    if (body.password !== undefined) {
      checkPasswordRules(String(body.password));
      q.updatePass.run(hashPassword(String(body.password)), u.id);
      q.deleteUserSessions.run(u.id);
    }
    if (body.role !== undefined || teamsChanged) configChanged();
    return adminState();
  },

  'DELETE /api/admin/users': async (req) => {
    const actor = requireSuper(req);
    const { username } = await readJson(req);
    const u = manageable(actor, userOr404(username));
    dropGamesOf(u.id);
    leaveRooms(u.id);
    q.deleteUser.run(u.id);
    loadMemberships();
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

  'POST /api/admin/teams/default': async (req) => {
    requireSuper(req);
    const { id } = await readJson(req);
    if (!teams.has(Number(id))) throw new HttpError(404, 'Groupe introuvable');
    defaultTeamId = Number(id);
    q.setSetting.run('defaultTeam', JSON.stringify(defaultTeamId));
    return adminState();
  },

  'DELETE /api/admin/teams': async (req) => {
    requireSuper(req);
    const { id } = await readJson(req);
    if (!teams.has(Number(id))) throw new HttpError(404, 'Groupe introuvable');
    if (Number(id) === defaultTeam()) throw new HttpError(409, 'C\'est le groupe par défaut. Choisis d\'abord un autre groupe par défaut.');
    q.deleteTeam.run(Number(id));
    /* Les membres qui n'avaient que ce groupe reviennent dans le groupe par defaut */
    regroup();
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
      const wasOff = !settings.achievements;
      const carryWasOff = !settings.carryStreak;
      settings = next;
      permsCache = new Map();
      q.setSetting.run('config', JSON.stringify(settings));
      if (wasOff && settings.achievements) backfillAll();
      /* Les series continues repartent de zero a chaque activation */
      if (carryWasOff && settings.carryStreak) q.runReset.run();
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
      if (!levelOpen(perms, level)) throw new HttpError(403, 'Ce palier ne t\'est pas ouvert');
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
    if (game.paused || !game.pending) throw new HttpError(409, 'Aucune question en cours');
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

    if (game.paused || !game.pending) throw new HttpError(409, 'Cette question a déjà reçu une réponse');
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
      expected = { port: c.target.port, label: c.target.label, protocol: c.target.protocol };
    } else if (c.kind === 'pick') {
      const idx = Number(answer);
      given = c.options[idx] ? c.options[idx].label : '';
      ok = !!c.options[idx] && c.options[idx].port === c.target.port;
      expected = { index: c.options.findIndex(o => o.port === c.target.port), port: c.target.port, label: c.target.label, protocol: c.target.protocol };
    } else {
      const idx = Number(answer);
      given = PROTO_CHOICES[idx] || '';
      ok = given === c.target.protocol;
      expected = { index: PROTO_CHOICES.indexOf(c.target.protocol), port: c.target.port, label: c.target.label, protocol: c.target.protocol };
    }

    expected.info = c.target.info || '';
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
      game.missRun = 0;
      if (settings.carryStreak && game.userId) {
        const run = q.runHit.get(game.userId);
        if (run) game.bestRun = Math.max(game.bestRun || 0, run.run_streak);
      }
    } else {
      game.streak = 0;
      if (settings.carryStreak && game.userId) q.runMiss.run(game.userId);
      game.missRun += 1;
      game.worstMiss = Math.max(game.worstMiss, game.missRun);
      game.mistakes.push({ port: c.target.port, label: c.target.label, protocol: c.target.protocol, info: c.target.info || '', given, kind: c.kind });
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
      if (duel) duelProgress(duel, game, { last: ok });
    }

    const dead = game.maxLives > 0 && game.lives <= 0;
    if (dead || exhausted(game)) {
      out.finished = true;
      out.result = finishGame(game, { completed: !dead && game.mode !== 'chrono' });
      out.state = gameState(game);
      return out;
    }
    if (!ok) {
      game.paused = now;
      out.paused = true;
      out.state = gameState(game);
      return out;
    }
    out.state = gameState(game);
    out.question = buildQuestion(game);
    out.state.total = totalOf(game);
    return out;
  },

  /* Le joueur a lu l'explication de son erreur : question suivante, le chrono repart */
  'POST /api/game/next': async (req) => {
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    const now = Date.now();
    game.touchedAt = now;
    if (!game.paused) {
      if (game.pending) return { question: publicQuestion(game), state: { ...gameState(game), total: totalOf(game) } };
      throw new HttpError(409, 'Aucune question en attente');
    }
    if (game.mode === 'chrono') game.deadline += now - game.paused;
    game.paused = 0;
    if (exhausted(game)) return { finished: true, result: finishGame(game), state: gameState(game) };
    const question = buildQuestion(game);
    const state = gameState(game);
    state.total = totalOf(game);
    return { question, state };
  },

  'POST /api/game/finish': async (req) => {
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    if (game.mode !== 'chrono' || game.paused || Date.now() < game.deadline - 1500) throw new HttpError(400, 'La partie n\'est pas terminée');
    return { finished: true, result: finishGame(game) };
  },

  /* Signe de vie de la page de jeu, toutes les 20 secondes */
  'POST /api/game/ping': async (req) => {
    const { gameId } = await readJson(req);
    const game = ownGame(req, gameId);
    game.touchedAt = Date.now();
    return { ok: true };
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
/* Changer ASSET_EPOCH force un nouveau nom de fichier chez tous les visiteurs et dans les caches intermediaires */
const ASSET_EPOCH = 2;
const ASSET_VERSION = crypto.createHash('sha1')
  .update(String(ASSET_EPOCH))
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
      /* Cache longue duree seulement si la version demandee est bien celle de ce serveur. Pendant un deploiement,
         l'ancien conteneur peut recevoir une demande de la nouvelle version : sa reponse ne doit pas etre gardee. */
      'Cache-Control': !url.searchParams.has('v') ? 'public, max-age=3600'
        : url.searchParams.get('v') === ASSET_VERSION ? 'public, max-age=31536000, immutable' : 'no-store',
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

/* Au demarrage : les succes ajoutes depuis la derniere version reviennent a ceux qui les meritent deja */
try {
  const n = backfillAll();
  if (n) console.log(`Succès rattrapés pour ${n} joueur${n > 1 ? 's' : ''}`);
} catch (e) { console.error('Rattrapage des succès impossible :', e.message); }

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
