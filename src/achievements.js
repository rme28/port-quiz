'use strict';

/* Succes : catalogue, succes crees depuis l'application, attribution et rattrapage */

const { LEVELS } = require('./config');
const { HttpError } = require('./errors');
const { q } = require('./db');
const { settings } = require('./access');
const { dayNum, dailyStreak } = require('./dates');
const { masteryOf } = require('./mastery');
const { totalOf } = require('./game/rules');

const ACHIEVEMENTS = [
  { code: 'first_game', name: 'Premier pas', desc: 'Terminer une première partie', icon: 'flag', tier: 1 },
  { code: 'streak_10', name: 'Faillot', desc: 'Enchaîner 10 bonnes réponses', icon: 'apple', tier: 1 },
  { code: 'streak_25', name: 'Inarrêtable', desc: 'Enchaîner 25 bonnes réponses', icon: 'flame', tier: 3 },
  { code: 'miss_5', name: 'Gros looser', desc: 'Enchaîner 5 erreurs dans une partie', icon: 'slump', tier: 1 },
  { code: 'miss_10', name: 'C\'est honteux !', desc: 'Enchaîner 10 erreurs dans une partie', icon: 'shame', tier: 2 },
  { code: 'flawless', name: 'Sans une égratignure', desc: 'Finir une partie Classique sans perdre de vie', icon: 'heart', tier: 2 },
  { code: 'sudden_clear', name: 'Funambule', desc: 'Aller au bout d\'une Mort subite', icon: 'skull', tier: 3 },
  { code: 'chrono_30', name: 'Contre la montre', desc: '30 bonnes réponses dans une partie Chrono', icon: 'stopwatch', tier: 2 },
  { code: 'lightning', name: 'Éclair', desc: '10 réponses en moins de 2 secondes dans une partie', icon: 'bolt', tier: 2 },
  { code: 'expert', name: 'Expert réseau', desc: 'Finir une partie Classique en palier Expert', icon: 'star', tier: 3 },
  { code: 'daily_first', name: 'Rendez-vous', desc: 'Terminer un défi du jour', icon: 'calendar', tier: 1 },
  { code: 'daily_perfect', name: 'Journée parfaite', desc: 'Réussir tout le défi du jour', icon: 'check', tier: 2 },
  { code: 'daily_7', name: 'Assidu', desc: 'Relever le défi du jour 7 jours de suite', icon: 'calendar', tier: 3 },
  { code: 'duel_win', name: 'Duelliste', desc: 'Gagner un duel', icon: 'swords', tier: 1 },
  { code: 'duel_10', name: 'Gladiateur', desc: 'Gagner 10 duels', icon: 'swords', tier: 3 },
  { code: 'duel_arena', name: 'Roi de l\'arène', desc: 'Gagner un duel à 5 joueurs ou plus', icon: 'crown', tier: 3 },
  { code: 'review_10', name: 'Studieux', desc: 'Terminer 10 révisions ciblées', icon: 'book', tier: 2 },
  { code: 'master_half', name: 'Mi-parcours', desc: 'Maîtriser la moitié des ports', icon: 'target', tier: 2 },
  { code: 'master_all', name: 'Encyclopédie', desc: 'Maîtriser tous les ports', icon: 'crown', tier: 3 },
  { code: 'games_50', name: 'Habitué', desc: 'Jouer 50 parties', icon: 'trophy', tier: 2 },
  { code: 'record', name: 'Numéro un', desc: 'Battre le record d\'un mode', icon: 'trophy', tier: 3 },
  { code: 'score_10k', name: 'Faillot suprême', desc: 'Marquer 10 000 points dans une partie', icon: 'apple', tier: 2 },
  { code: 'score_20k', name: 'IA originel', desc: 'Marquer 20 000 points dans une partie', icon: 'chip', tier: 3 },
  { code: 'almost', name: 'Cheh', desc: 'Finir une partie à une seule réponse du sans-faute', icon: 'shame', tier: 2 },
];
const ACH_BY_CODE = new Map(ACHIEVEMENTS.map(a => [a.code, a]));

/* Declencheurs proposes pour les succes crees depuis l'application.
   game : evalue sur la partie qui vient de se terminer, avec filtre de mode et de palier. */
const ACH_MODES = { any: 'Tous les modes', classic: 'Classique', sudden: 'Mort subite', chrono: 'Chrono', daily: 'Défi du jour', review: 'Révision ciblée', duel: 'Duel' };
const TRIGGERS = [
  { key: 'streak', label: 'Enchaîner des bonnes réponses', unit: 'bonnes réponses d\'affilée', game: true, min: 2, max: 500 },
  { key: 'misses', label: 'Enchaîner des erreurs', unit: 'erreurs d\'affilée', game: true, min: 2, max: 500 },
  { key: 'correct', label: 'Bonnes réponses dans une partie', unit: 'bonnes réponses', game: true, min: 1, max: 1000 },
  { key: 'score', label: 'Score dans une partie', unit: 'points', game: true, min: 100, max: 10000000 },
  { key: 'fast', label: 'Réponses éclair dans une partie', unit: 'réponses en moins de 2 s', game: true, min: 1, max: 500 },
  { key: 'perfect', label: 'Partie sans aucune erreur', unit: 'réponses au moins', game: true, min: 1, max: 500 },
  { key: 'games', label: 'Parties jouées au total', unit: 'parties', game: false, mode: true, min: 1, max: 100000 },
  { key: 'duel_wins', label: 'Duels gagnés au total', unit: 'victoires', game: false, min: 1, max: 100000 },
  { key: 'mastered', label: 'Ports maîtrisés', unit: 'ports', game: false, min: 1, max: 1000 },
  { key: 'daily_streak', label: 'Défis du jour d\'affilée', unit: 'jours de suite', game: false, min: 2, max: 3650 },
];
const TRIGGER_BY_KEY = new Map(TRIGGERS.map(t => [t.key, t]));

function triggerText(t, a) {
  const n = new Intl.NumberFormat('fr-FR').format(a.threshold);
  const where = a.mode !== 'any' ? ` en ${ACH_MODES[a.mode]}` : '';
  const lvl = a.level ? `, palier ${LEVELS[a.level].name} ou plus` : '';
  switch (t.key) {
    case 'streak': return `Enchaîner ${n} bonnes réponses${where}${lvl}`;
    case 'misses': return `Enchaîner ${n} erreurs${where}${lvl}`;
    case 'correct': return `${n} bonnes réponses dans une partie${where}${lvl}`;
    case 'score': return `Marquer ${n} points dans une partie${where}${lvl}`;
    case 'fast': return `${n} réponses en moins de 2 secondes dans une partie${where}${lvl}`;
    case 'perfect': return `Finir une partie sans erreur avec au moins ${n} réponses${where}${lvl}`;
    case 'games': return `Jouer ${n} parties${where}`;
    case 'duel_wins': return `Gagner ${n} duels`;
    case 'mastered': return `Maîtriser ${n} ports`;
    default: return `Relever le défi du jour ${n} jours de suite`;
  }
}

/* Liste remplie sur place, pour que les autres modules gardent la meme reference */
const customAchs = [];
function loadCustomAchs() {
  customAchs.splice(0, customAchs.length, ...q.customAchs.all().map(r => ({
    code: 'c' + r.id, id: r.id, custom: true, name: r.name, desc: r.description, icon: r.icon, tier: r.tier,
    kind: r.kind, mode: r.mode, level: r.level, threshold: r.threshold, by: r.created_by,
  })));
}
loadCustomAchs();
const allAchievements = () => [...ACHIEVEMENTS, ...customAchs];
const achByCode = code => ACH_BY_CODE.get(code) || customAchs.find(a => a.code === code);

/* Meilleure serie a retenir pour les succes : celle de la partie, ou celle qui continue d'une partie a l'autre si le reglage est actif */
function seriesOf(game) {
  return settings.carryStreak ? Math.max(game.bestStreak, game.bestRun || 0) : game.bestStreak;
}

function customHit(a, u, game, ctx) {
  const t = TRIGGER_BY_KEY.get(a.kind);
  if (!t) return false;
  if (t.game && a.mode !== 'any' && game.mode !== a.mode) return false;
  if (t.game && a.level && (game.level || 0) < a.level) return false;
  switch (a.kind) {
    case 'streak': return seriesOf(game) >= a.threshold;
    case 'misses': return (game.worstMiss || 0) >= a.threshold;
    case 'correct': return game.correct >= a.threshold;
    case 'score': return game.score >= a.threshold;
    case 'fast': return game.fast >= a.threshold;
    case 'perfect': return game.answered >= a.threshold && game.correct === game.answered;
    case 'games':
      if (a.mode === 'duel') return q.duelStats.get(u.id).played >= a.threshold;
      return (a.mode === 'any' ? q.gamesCount.get(u.id).n : q.modeCount.get(u.id, a.mode).n) >= a.threshold;
    case 'duel_wins': return q.duelStats.get(u.id).wins >= a.threshold;
    case 'mastered': return ctx.mastery.mastered >= a.threshold;
    case 'daily_streak': return dailyStreak(u.id) >= a.threshold;
    default: return false;
  }
}

function validCustomAch(body) {
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const t = TRIGGER_BY_KEY.get(String(body.kind || ''));
  if (!name || name.length > 40) throw new HttpError(400, 'Le nom est vide ou trop long (40 caractères au plus)');
  if (!t) throw new HttpError(400, 'Déclencheur inconnu');
  const threshold = Number(body.threshold);
  if (!Number.isInteger(threshold) || threshold < t.min || threshold > t.max) throw new HttpError(400, `Le seuil doit être compris entre ${t.min} et ${t.max}`);
  const mode = t.game || t.mode ? String(body.mode || 'any') : 'any';
  if (!ACH_MODES[mode]) throw new HttpError(400, 'Mode inconnu');
  let level = t.game ? Number(body.level || 0) : 0;
  if (![0, 1, 2, 3].includes(level)) throw new HttpError(400, 'Palier inconnu');
  if (level === 1) level = 0;
  const tier = Number(body.tier);
  if (![1, 2, 3].includes(tier)) throw new HttpError(400, 'Rang inconnu');
  const icon = String(body.icon || '');
  if (!/^[a-z0-9_]{1,24}$/.test(icon)) throw new HttpError(400, 'Icône inconnue');
  const draft = { kind: t.key, mode, level, threshold };
  let desc = String(body.desc || '').trim().replace(/\s+/g, ' ');
  if (!desc) desc = triggerText(t, draft);
  if (desc.length > 120) throw new HttpError(400, 'La description est trop longue (120 caractères au plus)');
  return { name, desc, icon, tier, ...draft };
}

/* Rattrapage : un succes ajoute apres coup revient a ceux qui en remplissent deja la condition.
   Tout ce que l'historique des parties permet de verifier est recalcule ; les series d'erreurs
   et les reponses eclair ne sont pas conservees, ces succes-la ne comptent qu'a partir de maintenant. */
function longestDailyRun(userId) {
  const days = q.dailyDays.all(userId).map(r => dayNum(r.day));
  let best = 0, run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] - 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

function backfillUser(userId) {
  const rows = q.historyOf.all(userId);
  const duels = q.duelHistoryOf.all(userId);
  if (!rows.length && !duels.length) return [];
  const pools = { 1: 0, 2: 0, 3: 0 };
  for (const p of q.ports.all()) for (const l of [1, 2, 3]) if (p.level <= l) pools[l] += 1;
  /* Partie allee au bout : toutes les questions du palier posees */
  const full = r => r.level && pools[r.level] && r.total >= pools[r.level];
  const any = f => rows.some(f);
  const count = f => rows.filter(f).length;
  const wins = duels.filter(d => d.won).length;
  const m = masteryOf(userId).summary;
  const dailyRun = longestDailyRun(userId);
  const dailyN = settings.dailyQuestions;
  const c = [];
  if (rows.length) c.push('first_game');
  if (any(r => r.best_combo >= 10)) c.push('streak_10');
  if (any(r => r.best_combo >= 25)) c.push('streak_25');
  if (any(r => r.mode === 'classic' && full(r) && r.correct === r.total)) c.push('flawless');
  if (any(r => r.mode === 'classic' && full(r) && r.level === 3 && r.total - r.correct < 3)) c.push('expert');
  if (any(r => r.mode === 'sudden' && full(r) && r.correct === r.total)) c.push('sudden_clear');
  if (any(r => r.mode === 'chrono' && r.correct >= 30)) c.push('chrono_30');
  if (any(r => r.mode === 'daily')) c.push('daily_first');
  if (any(r => r.mode === 'daily' && r.total >= dailyN && r.correct === r.total)) c.push('daily_perfect');
  if (dailyRun >= 7) c.push('daily_7');
  if (count(r => r.mode === 'review') >= 10) c.push('review_10');
  if (rows.length >= 50) c.push('games_50');
  if (wins >= 1) c.push('duel_win');
  if (wins >= 10) c.push('duel_10');
  if (duels.some(d => d.won && d.players >= 5)) c.push('duel_arena');
  if (m.total && m.mastered >= Math.ceil(m.total / 2)) c.push('master_half');
  if (m.total && m.mastered === m.total) c.push('master_all');
  if (any(r => r.score >= 10000)) c.push('score_10k');
  if (any(r => r.score >= 20000)) c.push('score_20k');
  if (any(r => r.total >= 5 && r.correct === r.total - 1 && ((r.mode === 'daily' && r.total >= dailyN) || (['classic', 'sudden'].includes(r.mode) && full(r))))) c.push('almost');
  for (const a of customAchs) {
    const counted = r => (a.mode === 'any' || r.mode === a.mode) && (!a.level || r.level >= a.level);
    const t = a.threshold;
    let hit = false;
    switch (a.kind) {
      case 'streak': hit = any(r => counted(r) && r.best_combo >= t); break;
      case 'correct': hit = any(r => counted(r) && r.correct >= t); break;
      case 'score': hit = any(r => counted(r) && r.score >= t); break;
      case 'perfect': hit = any(r => counted(r) && r.total >= t && r.correct === r.total); break;
      case 'games': hit = (a.mode === 'duel' ? duels.length : count(r => a.mode === 'any' || r.mode === a.mode)) >= t; break;
      case 'duel_wins': hit = wins >= t; break;
      case 'mastered': hit = m.mastered >= t; break;
      case 'daily_streak': hit = dailyRun >= t; break;
      default: hit = false;
    }
    if (hit) c.push(a.code);
  }
  return grant(userId, c);
}

/* Passe sur tous les joueurs ; renvoie le nombre de joueurs qui ont recu au moins un succes */
function backfillAll() {
  if (!settings.achievements) return 0;
  let n = 0;
  for (const { id } of q.playerIds.all()) if (backfillUser(id).length) n += 1;
  return n;
}

function grant(userId, codes) {
  const now = Date.now();
  const out = [];
  for (const code of new Set(codes)) {
    if (q.grant.run(userId, code, now).changes > 0) out.push(achByCode(code));
  }
  return out;
}

function checkAchievements(u, game, ctx = {}) {
  if (!settings.achievements || !u || u.role === 'root') return [];
  const c = [];
  if (game.answered > 0) c.push('first_game');
  const streak = seriesOf(game);
  if (streak >= 10) c.push('streak_10');
  if (streak >= 25) c.push('streak_25');
  if (game.fast >= 10) c.push('lightning');
  if (game.worstMiss >= 5) c.push('miss_5');
  if (game.worstMiss >= 10) c.push('miss_10');
  if (game.mode === 'classic' && ctx.completed && game.lives === game.maxLives) c.push('flawless');
  if (game.mode === 'classic' && ctx.completed && game.level === 3) c.push('expert');
  if (game.mode === 'sudden' && ctx.completed) c.push('sudden_clear');
  if (game.mode === 'chrono' && game.correct >= 30) c.push('chrono_30');
  if (game.mode === 'daily' && game.answered > 0) {
    c.push('daily_first');
    if (game.script && game.correct === game.script.length) c.push('daily_perfect');
    if (dailyStreak(u.id) >= 7) c.push('daily_7');
  }
  if (game.mode === 'review' && q.modeCount.get(u.id, 'review').n >= 10) c.push('review_10');
  if (q.gamesCount.get(u.id).n >= 50) c.push('games_50');
  if (ctx.worldRecord) c.push('record');
  if (game.score >= 10000) c.push('score_10k');
  if (game.score >= 20000) c.push('score_20k');
  /* Toutes les questions posees, une seule ratee : il manquait une reponse pour le 100 % */
  const total = totalOf(game);
  if (total && total >= 5 && game.answered >= total && game.correct === game.answered - 1) c.push('almost');
  if (ctx.duelWin) {
    c.push('duel_win');
    if (q.duelStats.get(u.id).wins >= 10) c.push('duel_10');
    if (ctx.duelSize >= 5) c.push('duel_arena');
  }
  const m = masteryOf(u.id).summary;
  if (m.total && m.mastered >= Math.ceil(m.total / 2)) c.push('master_half');
  if (m.total && m.mastered === m.total) c.push('master_all');
  for (const a of customAchs) if (customHit(a, u, game, { ...ctx, mastery: m })) c.push(a.code);
  return grant(u.id, c);
}

module.exports = {
  ACH_MODES, TRIGGERS, customAchs, loadCustomAchs, allAchievements, validCustomAch, backfillAll,
  checkAchievements,
};
