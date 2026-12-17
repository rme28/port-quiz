'use strict';

/* Duels en direct : salle d'attente, invitations, partie commune et classement final */

const crypto = require('node:crypto');

const { LEVELS } = require('../config');
const { q } = require('../db');
const { settings, sharedVisibleTeams, permsOf } = require('../access');
const { card } = require('../accounts');
const { sendTo, onlineIds } = require('../realtime');
const { checkAchievements } = require('../achievements');
const { games, rooms, duelsLive } = require('./store');
const { cryptoRng, makeScript, newGame, buildQuestion, gameState, dropGamesOf } = require('./engine');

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

module.exports = {
  ROOM_MAX, INVITE_MS, armRoom, expireInvites, levelOpen, maxLevelOf, canDuel, roomView, roomPush,
  closeRoom, leaveRooms, checkRoom, launchRoom, duelOver, duelProgress, forfeitDuel, resolveDuel,
};
