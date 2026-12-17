'use strict';

/* Moteur de jeu cote serveur : les questions et les scores ne peuvent pas etre forges par le navigateur */

const crypto = require('node:crypto');

const { q } = require('../db');
const { settings } = require('../access');
const { broadcast } = require('../realtime');
const { appearsGlobal, boardRows, rankIn } = require('../boards');
const { MODES, PROTO_CHOICES, multiplier, totalOf } = require('./rules');
const { checkAchievements } = require('../achievements');
const { games, duelsLive } = require('./store');

/* Les duels s'appuient sur ce moteur ; le moteur ne les appelle qu'en fin de partie, d'ou cet acces differe */
const duels = () => require('./duels');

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
      if (duels().duelOver(duel)) duels().resolveDuel(duel);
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
    if (duel) return duels().forfeitDuel(duel, game.userId);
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

module.exports = {
  cryptoRng, seededRng, shuffle, makeScript, reviewPick, portRange, newGame, buildQuestion,
  publicQuestion, gameState, finishGame, dropGame, dropGamesOf, playStatus,
};
