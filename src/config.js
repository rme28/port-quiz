'use strict';

/* Configuration lue dans l'environnement et constantes du jeu */

const path = require('node:path');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ROOT_PASSWORD = process.env.ROOT_PASSWORD || '';
const SESSION_DAYS = 30;
const PROTOCOLS = ['TCP', 'UDP', 'TCP/UDP'];
const ASSIGNABLE = ['user', 'isolated', 'admin', 'superadmin'];
const BOARDS = ['classic', 'sudden', 'chrono', 'daily', 'duel'];
const LEVELS = {
  1: { name: 'Débutant', mult: 1, desc: 'Les ports incontournables' },
  2: { name: 'Confirmé', mult: 1.5, desc: 'Les ports courants en plus' },
  3: { name: 'Expert', mult: 2, desc: 'Tous les ports, même les plus rares' },
};

module.exports = {
  PORT, DATA_DIR, PUBLIC_DIR, ROOT_PASSWORD, SESSION_DAYS, PROTOCOLS, ASSIGNABLE, BOARDS, LEVELS,
};
