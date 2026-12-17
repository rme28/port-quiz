'use strict';

/* Reglages generaux, droits, groupes et appartenances (gardes en memoire) */

const crypto = require('node:crypto');

const { q } = require('./db');

const SETTINGS_SPEC = {
  registration: { section: 'Accès', type: 'bool', def: true, label: 'Inscriptions ouvertes', desc: 'Sinon, seuls les comptes créés depuis l\'administration peuvent se connecter.' },
  guest: { section: 'Accès', type: 'bool', def: true, label: 'Mode invité', desc: 'Jouer sans compte, sans enregistrement ni classement.' },
  daily: { section: 'Défi du jour', type: 'bool', def: true, label: 'Défi du jour activé' },
  dailyQuestions: { section: 'Défi du jour', type: 'int', def: 10, min: 5, max: 30, unit: 'questions', label: 'Longueur du défi' },
  review: { section: 'Révision ciblée', type: 'bool', def: true, label: 'Révision ciblée activée' },
  reviewQuestions: { section: 'Révision ciblée', type: 'int', def: 15, min: 5, max: 40, unit: 'questions', label: 'Longueur d\'une révision' },
  duels: { section: 'Duels', type: 'bool', def: true, label: 'Duels activés' },
  duelQuestions: { section: 'Duels', type: 'int', def: 10, min: 5, max: 30, unit: 'questions', label: 'Longueur d\'un duel' },
  chronoSeconds: { section: 'Chrono', type: 'int', def: 120, min: 30, max: 600, unit: 'secondes', label: 'Durée d\'une partie' },
  chronoPenalty: { section: 'Chrono', type: 'int', def: 5, min: 0, max: 30, unit: 'secondes', label: 'Pénalité par erreur' },
  showTeams: { section: 'Profils', type: 'bool', def: false, label: 'Afficher les groupes', desc: 'Groupes de chaque joueur sous son pseudo : classements, profils et duels. Sinon, chacun ne voit que les siens.' },
  showRoles: { section: 'Profils', type: 'bool', def: false, label: 'Afficher les statuts', desc: 'Badges Administrateur et Super admin visibles sur les profils. Sinon, seule l\'administration les montre.' },
  hints: { section: 'Partie', type: 'bool', def: true, label: 'Aides autorisées', desc: 'Indice et 50/50, qui divisent les points par deux.' },
  achievements: { section: 'Partie', type: 'bool', def: true, label: 'Succès', desc: 'Badges à débloquer en jouant.' },
  carryStreak: { section: 'Partie', type: 'bool', def: false, label: 'Séries sur plusieurs parties', desc: 'Pour les succès de série, les bonnes réponses d\'affilée continuent d\'une partie à l\'autre et seule une erreur remet le compteur à zéro. Le score et le multiplicateur restent comptés partie par partie.' },
};

const PERMS = [
  { key: 'mode_classic', cat: 'Modes de jeu', label: 'Classique', def: true },
  { key: 'mode_sudden', cat: 'Modes de jeu', label: 'Mort subite', def: true },
  { key: 'mode_chrono', cat: 'Modes de jeu', label: 'Chrono', def: true },
  { key: 'mode_daily', cat: 'Modes de jeu', label: 'Défi du jour', def: true },
  { key: 'mode_review', cat: 'Modes de jeu', label: 'Révision ciblée', def: true },
  { key: 'level_2', cat: 'Difficulté', label: 'Palier Confirmé', desc: 'Les ports courants en plus des incontournables', def: true },
  { key: 'level_3', cat: 'Difficulté', label: 'Palier Expert', desc: 'Tous les ports, y compris les plus rares', def: true },
  { key: 'hints', cat: 'Difficulté', label: 'Aides en partie', desc: 'Indice et 50/50', def: true },
  { key: 'duel', cat: 'Duels', label: 'Lancer et accepter des duels', def: true },
  { key: 'board_global', cat: 'Classement et visibilité', label: 'Voir le classement général', def: true },
  { key: 'board_group', cat: 'Classement et visibilité', label: 'Voir le classement du groupe', def: true },
  { key: 'appear_global', cat: 'Classement et visibilité', label: 'Apparaître dans le classement général', def: true },
  { key: 'see_profiles', cat: 'Classement et visibilité', label: 'Consulter le profil des autres', desc: 'Succès et meilleurs scores des joueurs visibles', def: true },
  { key: 'track_group', cat: 'Responsabilités', label: 'Suivre la progression du groupe', desc: 'Rôle de formateur : statistiques port par port de chaque membre', def: false },
  { key: 'ports_edit', cat: 'Responsabilités', label: 'Modifier la liste des ports', def: false },
  { key: 'ach_edit', cat: 'Responsabilités', label: 'Créer et modifier des succès', desc: 'Nouveaux badges à débloquer, avec leur déclencheur', def: false },
];
const PERM_KEYS = PERMS.map(p => p.key);
const HIDDEN_FOR_ISOLATED = ['duel', 'board_global', 'board_group', 'appear_global', 'see_profiles', 'track_group'];

function readSetting(key, fallback) {
  const row = q.setting.get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}

function normSettings(raw) {
  const out = {};
  for (const [k, spec] of Object.entries(SETTINGS_SPEC)) {
    const v = raw && raw[k];
    if (spec.type === 'bool') out[k] = typeof v === 'boolean' ? v : spec.def;
    else out[k] = Number.isInteger(v) && v >= spec.min && v <= spec.max ? v : spec.def;
  }
  return out;
}

function normPerms(raw) {
  const out = {};
  for (const p of PERMS) out[p.key] = raw && typeof raw[p.key] === 'boolean' ? raw[p.key] : p.def;
  return out;
}

const settings = normSettings(readSetting('config', {}));
const defaultPerms = normPerms(readSetting('perms', {}));
/* Graine du defi du jour, tiree une fois pour toutes a la premiere installation */
const secret = readSetting('secret', null) || (() => {
  const s = crypto.randomBytes(16).toString('hex');
  q.setSetting.run('secret', JSON.stringify(s));
  return s;
})();

/* Les tables en memoire sont videes puis remplies, jamais remplacees : les autres modules en gardent la reference */
const teams = new Map();
function loadTeams() {
  teams.clear();
  for (const t of q.teams.all()) {
    let perms = {};
    try { perms = JSON.parse(t.perms); } catch { /* droits illisibles, valeurs par defaut */ }
    teams.set(t.id, { id: t.id, name: t.name, color: t.color, perms: normPerms(perms), created_at: t.created_at });
  }
  loadMemberships();
}

/* Appartenances gardees en memoire : les classements les consultent pour chaque ligne */
const memberOf = new Map();
const permsCache = new Map();
const hiddenIn = new Map();
function loadMemberships() {
  permsCache.clear();
  memberOf.clear();
  hiddenIn.clear();
  for (const r of q.memberships.all()) {
    if (!memberOf.has(r.user_id)) memberOf.set(r.user_id, []);
    memberOf.get(r.user_id).push(r.team_id);
    if (r.hidden) {
      if (!hiddenIn.has(r.user_id)) hiddenIn.set(r.user_id, new Set());
      hiddenIn.get(r.user_id).add(r.team_id);
    }
  }
}
loadTeams();

/* Groupe par defaut : les nouveaux joueurs y entrent, et tout joueur qui perd son dernier groupe y revient.
   Il existe toujours : s'il manque, le groupe "Général" est repris ou cree. Root reste hors groupe. */
let defaultTeamId = readSetting('defaultTeam', null);
if (defaultTeamId == null || !teams.has(defaultTeamId)) {
  let t = q.teamByName.get('Général');
  if (!t) {
    q.insertTeam.run('Général', '#c8ced6', JSON.stringify(defaultPerms), Date.now());
    t = q.teamByName.get('Général');
  }
  defaultTeamId = t.id;
  q.setSetting.run('defaultTeam', JSON.stringify(defaultTeamId));
  loadTeams();
}
const defaultTeam = () => defaultTeamId;
function setDefaultTeam(id) {
  defaultTeamId = id;
  q.setSetting.run('defaultTeam', JSON.stringify(id));
}

/* Range dans le groupe par defaut les joueurs restes sans groupe, et dit s'il y en avait */
function regroup() {
  const lost = q.groupless.all();
  for (const { id } of lost) q.joinTeam.run(id, defaultTeamId);
  return lost.length > 0;
}
if (regroup()) loadMemberships();

const teamIdsOf = u => (u ? (memberOf.get(u.id) || []).filter(id => teams.has(id)) : []);
const teamsOf = u => teamIdsOf(u).map(id => teams.get(id)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
const teamCards = u => teamsOf(u).map(t => teamCard(t.id));
/* Le joueur apparait-il dans le classement et les duels de ce groupe ? */
const shownIn = (uid, teamId) => !hiddenIn.get(uid)?.has(teamId);
const visibleTeamsOf = u => teamsOf(u).filter(t => shownIn(u.id, t.id));
function sharedTeams(a, b) {
  const other = new Set(teamIdsOf(b));
  return teamsOf(a).filter(t => other.has(t.id));
}
/* Groupes communs ou chacun des deux joueurs a choisi d'apparaitre */
function sharedVisibleTeams(a, b) {
  const other = new Set(visibleTeamsOf(b).map(t => t.id));
  return visibleTeamsOf(a).filter(t => other.has(t.id));
}

const isSuper = u => !!u && (u.role === 'root' || u.role === 'superadmin');

function teamCard(id) {
  const t = id != null ? teams.get(id) : null;
  return t ? { id: t.id, name: t.name, color: t.color } : null;
}

/* Droits effectifs, calcules une fois par joueur et par statut : les classements les consultent pour chaque ligne.
   Le cache se vide des que les groupes, les appartenances ou les reglages changent. */
function permsOf(u) {
  if (!u) return computePerms(null);
  const key = u.id + ':' + u.role;
  let p = permsCache.get(key);
  if (!p) permsCache.set(key, p = Object.freeze(computePerms(u)));
  return p;
}

/* Droits effectifs : statut, puis groupe (ou droits par defaut), puis interrupteurs globaux */
function computePerms(u) {
  const out = {};
  if (!u) {
    for (const k of PERM_KEYS) out[k] = false;
    Object.assign(out, { mode_classic: true, mode_sudden: true, mode_chrono: true, mode_daily: true, level_2: true, level_3: true, hints: true });
  } else if (isSuper(u)) {
    for (const k of PERM_KEYS) out[k] = true;
  } else {
    /* Plusieurs groupes : un droit est accorde des qu'un des groupes l'accorde */
    const mine = teamsOf(u);
    for (const k of PERM_KEYS) out[k] = mine.some(t => t.perms[k]);
    if (u.role === 'admin') { out.ports_edit = true; out.ach_edit = true; }
    if (u.role === 'isolated') for (const k of HIDDEN_FOR_ISOLATED) out[k] = false;
  }
  if (u && u.role === 'root') {
    for (const k of ['mode_classic', 'mode_sudden', 'mode_chrono', 'mode_daily', 'mode_review', 'duel']) out[k] = false;
  }
  if (!settings.daily) out.mode_daily = false;
  if (!settings.review) out.mode_review = false;
  if (!settings.duels) out.duel = false;
  if (!settings.hints) out.hints = false;
  return out;
}

/* Groupes dont un joueur peut suivre la progression */
function trackable(u) {
  if (!u || u.role === 'isolated') return [];
  return isSuper(u) ? teamsOf(u) : teamsOf(u).filter(t => t.perms.track_group);
}

function canTrack(v, t) {
  if (t.role === 'root') return false;
  if (t.id === v.id || isSuper(v)) return true;
  if (v.role === 'isolated') return false;
  return sharedTeams(v, t).some(x => x.perms.track_group);
}

function publicConfig() {
  const out = {};
  for (const k of Object.keys(SETTINGS_SPEC)) out[k] = settings[k];
  return out;
}

module.exports = {
  SETTINGS_SPEC, PERMS, normPerms, settings, defaultPerms, secret, teams, loadTeams, memberOf,
  permsCache, loadMemberships, defaultTeam, setDefaultTeam, regroup, teamIdsOf, teamsOf, teamCards,
  shownIn, visibleTeamsOf, sharedVisibleTeams, isSuper, teamCard, permsOf, trackable, canTrack,
  publicConfig,
};
