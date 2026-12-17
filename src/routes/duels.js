'use strict';

/* Routes des duels : joueurs disponibles, salle d'attente et lancement */

const crypto = require('node:crypto');

const { LEVELS } = require('../config');
const { HttpError } = require('../errors');
const { q } = require('../db');
const { permsOf } = require('../access');
const { card, shownTeams, rateLimited } = require('../accounts');
const { sendTo, onlineIds } = require('../realtime');
const { rooms } = require('../game/store');
const { playStatus } = require('../game/engine');
const {
  ROOM_MAX, INVITE_MS, armRoom, expireInvites, levelOpen, maxLevelOf, canDuel, roomView, roomPush,
  closeRoom, leaveRooms, checkRoom, launchRoom,
} = require('../game/duels');
const { readJson, requireUser, requirePerm, userOr404 } = require('../http');

module.exports = {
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
};
