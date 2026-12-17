'use strict';

/* Routes du contenu : ports et succes crees depuis l'application */

const { PROTOCOLS } = require('../config');
const { HttpError } = require('../errors');
const { q } = require('../db');
const { broadcast } = require('../realtime');
const {
  customAchs, loadCustomAchs, allAchievements, validCustomAch, backfillAll,
} = require('../achievements');
const { readJson, requirePerm } = require('../http');

function validPort(body) {
  const p = Number(body.port);
  const label = String(body.label || '').trim();
  const protocol = String(body.protocol || '');
  const level = Number(body.level ?? 2);
  const info = String(body.info || '').trim().replace(/\s+/g, ' ');
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'Le port doit être compris entre 1 et 65535');
  if (!label || label.length > 120) throw new HttpError(400, 'Le nom du service est vide ou trop long');
  if (!PROTOCOLS.includes(protocol)) throw new HttpError(400, 'Protocole inconnu');
  if (![1, 2, 3].includes(level)) throw new HttpError(400, 'Palier inconnu');
  if (info.length > 300) throw new HttpError(400, 'L\'explication est trop longue (300 caractères au plus)');
  return { port: p, label, protocol, level, info };
}

module.exports = {
  /* ---- Succes crees depuis l'application ---- */

  'POST /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Création de succès non autorisée');
    const a = validCustomAch(await readJson(req));
    if (allAchievements().some(x => x.name.toLowerCase() === a.name.toLowerCase())) throw new HttpError(409, 'Un succès porte déjà ce nom');
    const code = 'c' + q.insertCustomAch.run(a.name, a.desc, a.icon, a.tier, a.kind, a.mode, a.level, a.threshold, u.username, Date.now()).lastInsertRowid;
    loadCustomAchs();
    backfillAll();
    const granted = q.achHolders.get(code).n;
    broadcast('achievements', { by: u.username, action: 'add', name: a.name });
    return { achievements: allAchievements(), granted };
  },

  'PATCH /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Modification des succès non autorisée');
    const body = await readJson(req);
    const id = Number(body.id);
    if (!customAchs.some(x => x.id === id)) throw new HttpError(404, 'Succès introuvable');
    const a = validCustomAch(body);
    if (allAchievements().some(x => x.id !== id && x.name.toLowerCase() === a.name.toLowerCase())) throw new HttpError(409, 'Un succès porte déjà ce nom');
    const before = q.achHolders.get('c' + id).n;
    q.updateCustomAch.run(a.name, a.desc, a.icon, a.tier, a.kind, a.mode, a.level, a.threshold, id);
    loadCustomAchs();
    backfillAll();
    const granted = q.achHolders.get('c' + id).n - before;
    broadcast('achievements', { by: u.username, action: 'edit', name: a.name });
    return { achievements: allAchievements(), granted };
  },

  'DELETE /api/achievements': async (req) => {
    const u = requirePerm(req, 'ach_edit', 'Suppression des succès non autorisée');
    const { id } = await readJson(req);
    const a = customAchs.find(x => x.id === Number(id));
    if (!a) throw new HttpError(404, 'Succès introuvable');
    q.deleteAchCode.run(a.code);
    q.deleteCustomAch.run(a.id);
    loadCustomAchs();
    broadcast('achievements', { by: u.username, action: 'delete', name: a.name });
    return { achievements: allAchievements() };
  },

  'GET /api/achievements/holders': (req, res, url) => {
    requirePerm(req, 'ach_edit', 'Non autorisé');
    return { n: q.achHolders.get(String(url.searchParams.get('code') || '')).n };
  },

  /* ---- Ports ---- */

  'GET /api/ports': () => ({ ports: q.ports.all() }),

  'POST /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const p = validPort(await readJson(req));
    if (q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portInsert.run(p.port, p.label, p.protocol, p.level, p.info);
    broadcast('ports', { by: u.username, action: 'add', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'PATCH /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const body = await readJson(req);
    const previous = Number(body.previous);
    if (!q.portGet.get(previous)) throw new HttpError(404, 'Port introuvable');
    const p = validPort(body);
    if (p.port !== previous && q.portGet.get(p.port)) throw new HttpError(409, `Le port ${p.port} existe déjà`);
    q.portUpdate.run(p.port, p.label, p.protocol, p.level, p.info, previous);
    if (p.port !== previous) q.portStatsRenumber.run(p.port, previous);
    broadcast('ports', { by: u.username, action: 'edit', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },

  'DELETE /api/ports': async (req) => {
    const u = requirePerm(req, 'ports_edit', 'Modification des ports non autorisée');
    const { port } = await readJson(req);
    const p = q.portGet.get(Number(port));
    if (!p) throw new HttpError(404, 'Port introuvable');
    if (q.ports.all().length <= 4) throw new HttpError(400, 'Il faut garder au moins 4 ports');
    q.portDelete.run(p.port);
    broadcast('ports', { by: u.username, action: 'delete', port: p.port, label: p.label });
    return { ports: q.ports.all() };
  },
};
