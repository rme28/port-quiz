'use strict';

/* Classements filtres selon ce que chacun a le droit de voir */

const { q } = require('./db');
const { memberOf, teamsOf, shownIn, sharedVisibleTeams, isSuper, permsOf, canTrack } = require('./access');
const { shownTeams } = require('./accounts');
const { dayKey, since } = require('./dates');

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

module.exports = {
  scopesOf, appearsGlobal, boardRows, pubRow, rankIn, levelParam, canSeeProfile,
};
