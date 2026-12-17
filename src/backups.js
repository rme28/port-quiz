'use strict';

/* Sauvegardes de la base : une copie par jour dans DATA_DIR/backups, les plus anciennes au-dela de BACKUP_KEEP
   sont supprimees. VACUUM INTO ecrit une copie compacte et coherente sans arreter le serveur. */

const fs = require('node:fs');
const path = require('node:path');

const { DATA_DIR, BACKUP_KEEP } = require('./config');
const { db } = require('./db');

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const NAME = /^portquiz-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.db$/;
/* Verifie toutes les heures ; une copie de moins de 23 h 30 suffit, ce qui donne une copie par jour */
const CHECK_MS = 3600e3;
const MAX_AGE_MS = 23.5 * 3600e3;

/* Horodatage UTC lisible et triable : 2026-12-17-0930 */
const stamp = (t = Date.now()) => new Date(t).toISOString().slice(0, 16).replace('T', '-').replace(':', '');

function snapshot(file) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const tmp = `${file}.part`;
  fs.rmSync(tmp, { force: true });
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  fs.renameSync(tmp, file);
  return file;
}

/* Copies automatiques, la plus recente en premier */
function listBackups() {
  let names;
  try { names = fs.readdirSync(BACKUP_DIR); } catch { return []; }
  return names.map(name => {
    const m = NAME.exec(name);
    if (!m) return null;
    const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return { name, at, size: fs.statSync(path.join(BACKUP_DIR, name)).size };
  }).filter(Boolean).sort((a, b) => b.at - a.at);
}

function prune() {
  for (const old of listBackups().slice(BACKUP_KEEP)) fs.rmSync(path.join(BACKUP_DIR, old.name), { force: true });
}

/* Fait la copie du jour si la derniere date de plus de 23 h 30 ; renvoie le fichier cree, ou null */
function dailyBackup() {
  if (!BACKUP_KEEP) return null;
  const last = listBackups()[0];
  if (last && Date.now() - last.at < MAX_AGE_MS) return null;
  const file = snapshot(path.join(BACKUP_DIR, `portquiz-${stamp()}.db`));
  prune();
  return file;
}

function safeDailyBackup() {
  try {
    const file = dailyBackup();
    if (file) console.log(`Sauvegarde ${path.basename(file)}`);
  } catch (e) { console.error('Sauvegarde impossible :', e.message); }
}

/* Copie a la demande, lue en memoire puis effacee : c'est le fichier telecharge depuis l'administration */
function freshCopy() {
  const file = path.join(BACKUP_DIR, `telechargement-${process.pid}-${Date.now()}.tmp`);
  snapshot(file);
  try { return fs.readFileSync(file); } finally { fs.rmSync(file, { force: true }); }
}

function startBackups() {
  safeDailyBackup();
  setInterval(safeDailyBackup, CHECK_MS).unref();
}

module.exports = {
  BACKUP_DIR, stamp, listBackups, dailyBackup, freshCopy, startBackups,
};
