'use strict';

/* Regles pures d'une partie : vies, bonus de vitesse, multiplicateur, fin de partie */

const MODES = {
  classic: { lives: 3 },
  sudden: { lives: 1 },
  chrono: { lives: 0 },
  daily: { lives: 0 },
  review: { lives: 0 },
  duel: { lives: 0 },
};
const PROTO_CHOICES = ['TCP', 'UDP', 'TCP/UDP'];

function speedBonus(ms) {
  const s = ms / 1000;
  if (s <= 2) return 100;
  if (s >= 12) return 0;
  return Math.round(100 * (1 - (s - 2) / 10));
}

function multiplier(streak) {
  return 1 + 0.25 * Math.min(streak, 8);
}

function totalOf(game) {
  if (game.mode === 'chrono') return null;
  if (game.script) return game.script.length;
  if (game.mode === 'review') return game.answered + game.queue.length + (game.pending ? 1 : 0);
  return game.pool.length;
}

/* Plus de question a poser : temps ecoule, suite figee terminee ou tous les ports vus */
function exhausted(game) {
  if (game.mode === 'chrono') return Date.now() > game.deadline;
  if (game.script) return game.answered >= game.script.length;
  if (game.mode === 'review') return game.queue.length === 0 || game.answered >= game.limit;
  return game.answered >= game.pool.length;
}

module.exports = {
  MODES, PROTO_CHOICES, speedBonus, multiplier, totalOf, exhausted,
};
