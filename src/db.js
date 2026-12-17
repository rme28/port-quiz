'use strict';

/* Base SQLite : schema, migrations, liste de ports de depart et requetes preparees */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const { DATA_DIR } = require('./config');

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
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ports.seed.json'), 'utf8'));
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

module.exports = {
  db, seedPorts, q,
};
