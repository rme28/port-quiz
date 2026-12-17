'use strict';

/* Routes des classements, des profils et du suivi de progression */

const { BOARDS } = require('../config');
const { HttpError } = require('../errors');
const { q } = require('../db');
const { teams, teamCards, shownIn, isSuper, teamCard, trackable, canTrack } = require('../access');
const { card, playerCard, statsOf, currentUser } = require('../accounts');
const { dailyStreak } = require('../dates');
const { scopesOf, boardRows, pubRow, levelParam, canSeeProfile } = require('../boards');
const { masteryOf } = require('../mastery');
const { requireUser, userOr404 } = require('../http');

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

module.exports = {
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
};
