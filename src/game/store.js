'use strict';

/* Parties, salles d'attente et duels en cours, gardes en memoire */

const games = new Map();
const rooms = new Map();
const duelsLive = new Map();

module.exports = {
  games, rooms, duelsLive,
};
