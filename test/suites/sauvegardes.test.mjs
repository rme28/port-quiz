/* Sauvegardes : copie au demarrage, rotation des copies quotidiennes et telechargement reserve aux super admins. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DAY = 86400e3;
const stamp = t => new Date(t).toISOString().slice(0, 16).replace('T', '-').replace(':', '');

export default async function ({ ok, session, rootPassword, restart, dataDir, base }) {
  const dir = path.join(dataDir, 'backups');
  const copies = () => fs.readdirSync(dir).filter(f => /^portquiz-.*\.db$/.test(f)).sort();

  ok(copies().length === 1, 'une copie est faite au premier demarrage');

  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/users', { username: 'sv1', password: 'test1234', teamIds: [] });
  const player = await session('sv1', 'test1234');

  const list = await root.call('GET', '/api/admin/backups');
  ok(list.keep === 7 && list.backups.length === 1 && list.backups[0].size > 0, 'liste des copies visible par root');
  ok((await player.call('GET', '/api/admin/backups'))._status === 403, 'liste refusee a un joueur');

  const download = cookie => fetch(base + '/api/admin/backup', { headers: { cookie } });
  const r = await download(root.cookie);
  const bytes = Buffer.from(await r.arrayBuffer());
  ok(r.status === 200 && /attachment; filename="portquiz-[\d-]+\.db"/.test(r.headers.get('content-disposition')), 'telechargement en piece jointe');
  ok(bytes.subarray(0, 15).toString() === 'SQLite format 3', 'le fichier telecharge est une base SQLite');
  const file = path.join(dataDir, 'telechargee.db');
  fs.writeFileSync(file, bytes);
  const copy = new DatabaseSync(file, { readOnly: true });
  ok(copy.prepare('SELECT COUNT(*) AS n FROM users WHERE username = ?').get('sv1').n === 1, 'la copie contient le joueur cree juste avant');
  copy.close();
  ok(!fs.readdirSync(dir).some(f => f.endsWith('.tmp') || f.endsWith('.part')), 'aucun fichier temporaire laisse');
  ok((await download(player.cookie)).status === 403, 'telechargement refuse a un joueur');
  ok((await fetch(base + '/api/admin/backup')).status === 401, 'telechargement refuse sans connexion');

  // Serveur coupe : on remplace les copies par dix copies anciennes, la plus recente datant de deux jours
  await restart(d => {
    const dd = path.join(d, 'backups');
    for (const f of fs.readdirSync(dd)) fs.rmSync(path.join(dd, f));
    for (let i = 2; i < 12; i++) fs.writeFileSync(path.join(dd, `portquiz-${stamp(Date.now() - i * DAY)}.db`), 'ancienne');
    fs.writeFileSync(path.join(dd, 'notes.txt'), 'fichier sans rapport');
  });
  const after = copies();
  ok(after.length === 7, 'au redemarrage, seules les 7 copies les plus recentes restent');
  ok(after.at(-1) > stamp(Date.now() - DAY) && fs.statSync(path.join(dir, after.at(-1))).size > 100, 'une copie neuve est faite quand la derniere a plus d\'un jour');
  ok(!after.includes(`portquiz-${stamp(Date.now() - 11 * DAY)}.db`), 'les plus anciennes sont supprimees');
  ok(fs.existsSync(path.join(dir, 'notes.txt')), 'les autres fichiers du dossier ne sont pas touches');

  // Redemarrage le meme jour : pas de nouvelle copie
  await restart(() => {});
  ok(copies().join() === after.join(), 'pas de seconde copie le meme jour');
}
