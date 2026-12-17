'use strict';

/* Routes de la super administration : comptes, groupes, reglages et remises a zero */

const crypto = require('node:crypto');

const { ASSIGNABLE, BACKUP_KEEP } = require('../config');
const { HttpError } = require('../errors');
const { seedPorts, q } = require('../db');
const {
  SETTINGS_SPEC, normPerms, settings, defaultPerms, teams, loadTeams, permsCache, loadMemberships,
  defaultTeam, setDefaultTeam, regroup, teamIdsOf,
} = require('../access');
const { AVATARS, COLORS, hashPassword, checkUsername, checkPasswordRules } = require('../accounts');
const { broadcast } = require('../realtime');
const { MODES } = require('../game/rules');
const { backfillAll } = require('../achievements');
const { dropGamesOf } = require('../game/engine');
const { leaveRooms } = require('../game/duels');
const { readJson, requireSuper, userOr404 } = require('../http');
const { stamp, listBackups, freshCopy } = require('../backups');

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

module.exports = {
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
    setDefaultTeam(Number(id));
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
      Object.assign(settings, next);
      permsCache.clear();
      q.setSetting.run('config', JSON.stringify(settings));
      if (wasOff && settings.achievements) backfillAll();
      /* Les series continues repartent de zero a chaque activation */
      if (carryWasOff && settings.carryStreak) q.runReset.run();
    }
    if (body.defaultPerms) {
      Object.assign(defaultPerms, normPerms({ ...defaultPerms, ...body.defaultPerms }));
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

  /* ---- Sauvegardes ---- */

  'GET /api/admin/backups': (req) => {
    requireSuper(req);
    return { backups: listBackups(), keep: BACKUP_KEEP };
  },

  /* Copie complete de la base, faite a l'instant et envoyee comme fichier */
  'GET /api/admin/backup': (req, res) => {
    requireSuper(req);
    const data = freshCopy();
    res.writeHead(200, {
      'Content-Type': 'application/vnd.sqlite3',
      'Content-Length': data.length,
      'Content-Disposition': `attachment; filename="portquiz-${stamp()}.db"`,
      'Cache-Control': 'no-store',
    });
    res.end(data);
  },
};
