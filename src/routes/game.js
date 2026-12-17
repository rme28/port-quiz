'use strict';

/* Routes d'une partie : depart, aide, reponse, suite et abandon */

const { LEVELS } = require('../config');
const { HttpError } = require('../errors');
const { q } = require('../db');
const { settings, secret, permsOf } = require('../access');
const { currentUser, rateLimited } = require('../accounts');
const { dayKey } = require('../dates');
const { PROTO_CHOICES, speedBonus, multiplier, totalOf, exhausted } = require('../game/rules');
const { games, duelsLive } = require('../game/store');
const {
  seededRng, shuffle, makeScript, reviewPick, portRange, newGame, buildQuestion, publicQuestion,
  gameState, finishGame, dropGame, dropGamesOf,
} = require('../game/engine');
const { levelOpen, duelProgress } = require('../game/duels');
const { readJson } = require('../http');

/* Une partie invitee est identifiee par son identifiant aleatoire, une partie de joueur par sa session */
function ownGame(req, gameId) {
  const game = games.get(String(gameId || ''));
  if (!game) throw new HttpError(404, 'Partie introuvable');
  if (game.guest) return game;
  const u = currentUser(req);
  if (!u || game.userId !== u.id) throw new HttpError(404, 'Partie introuvable');
  return game;
}

module.exports = {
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
