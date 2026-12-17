'use strict';

/* Routes du compte : connexion, inscription, profil et reglages personnels */

const { LEVELS } = require('../config');
const { HttpError } = require('../errors');
const { q } = require('../db');
const {
  SETTINGS_SPEC, PERMS, settings, loadMemberships, defaultTeam, teamIdsOf, teamCard, permsOf,
  trackable, publicConfig,
} = require('../access');
const {
  COLORS, hashPassword, checkPassword, publicUser, statsOf, parseCookies, setSessionCookie,
  openSession, currentUser, rateLimited, checkUsername, checkPasswordRules,
} = require('../accounts');
const { broadcast } = require('../realtime');
const { dayKey, nextDayAt, dailyStreak } = require('../dates');
const { scopesOf, rankIn } = require('../boards');
const { masteryOf } = require('../mastery');
const { ACH_MODES, TRIGGERS, allAchievements } = require('../achievements');
const { readJson, requireUser, validLook } = require('../http');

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

module.exports = {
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
};
