'use strict';

/* Aides HTTP communes aux routes : reponse JSON, lecture du corps, controles d'acces */

const { HttpError } = require('./errors');
const { q } = require('./db');
const { isSuper, permsOf } = require('./access');
const { AVATARS, COLORS, currentUser } = require('./accounts');

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 32768) { reject(new HttpError(413, 'Requête trop volumineuse')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'JSON invalide')); }
    });
    req.on('error', reject);
  });
}

function requireUser(req) {
  const u = currentUser(req);
  if (!u) throw new HttpError(401, 'Connexion requise');
  return u;
}

function requirePerm(req, key, message) {
  const u = requireUser(req);
  if (!permsOf(u)[key]) throw new HttpError(403, message || 'Action non autorisée pour ton compte');
  return u;
}

function requireSuper(req) {
  const u = requireUser(req);
  if (!isSuper(u)) throw new HttpError(403, 'Réservé aux super administrateurs');
  return u;
}

function validLook(avatar, color) {
  if (!AVATARS.includes(avatar)) throw new HttpError(400, 'Avatar inconnu');
  if (!COLORS.includes(color)) throw new HttpError(400, 'Couleur inconnue');
}

function userOr404(name) {
  const u = q.userByName.get(String(name || ''));
  if (!u) throw new HttpError(404, 'Joueur introuvable');
  return u;
}

module.exports = {
  send, readJson, requireUser, requirePerm, requireSuper, validLook, userOr404,
};
