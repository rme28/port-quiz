'use strict';

/* Comptes, mots de passe, sessions et fiches de joueur */

const crypto = require('node:crypto');

const { ROOT_PASSWORD, SESSION_DAYS } = require('./config');
const { HttpError } = require('./errors');
const { q } = require('./db');
const {
  settings, teamsOf, teamCards, shownIn, visibleTeamsOf, isSuper, teamCard, permsOf,
} = require('./access');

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

module.exports = {
  AVATARS, COLORS, hashPassword, checkPassword, card, publicUser, shownTeams, playerCard, statsOf,
  parseCookies, setSessionCookie, openSession, currentUser, attempts, rateLimited, checkUsername,
  checkPasswordRules,
};
