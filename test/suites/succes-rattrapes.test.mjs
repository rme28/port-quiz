/* Succes rattrapes d'apres l'historique : au demarrage du serveur et a la creation d'un succes. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/* Ecrit, serveur coupe, un historique de parties comme avant l'arrivee des succes */
function writeHistory(dataDir) {
  const file = fs.readdirSync(dataDir).find(f => f.endsWith('.db'));
  const db = new DatabaseSync(path.join(dataDir, file));
  const id = n => db.prepare('SELECT id FROM users WHERE username = ?').get(n).id;
  const pool1 = db.prepare('SELECT COUNT(*) AS n FROM ports WHERE level <= 1').get().n;
  const ins = db.prepare('INSERT INTO scores (user_id, mode, score, correct, total, best_combo, duration_ms, created_at, level) VALUES (?,?,?,?,?,?,?,?,?)');
  const now = Date.now();
  ins.run(id('bf1'), 'sudden', 21076, 20, 21, 12, 90000, now, 2);
  ins.run(id('bf1'), 'classic', 3000, 6, 9, 4, 60000, now, 1);
  ins.run(id('bf1'), 'classic', 3500, 6, 9, 4, 60000, now, 1);
  ins.run(id('bf2'), 'classic', 12000, pool1 - 1, pool1, 8, 60000, now, 1);
  db.exec('DELETE FROM achievements');
  db.close();
}

export default async function ({ ok, session, rootPassword, restart }) {
  let root = await session('root', rootPassword);
  for (const n of ['bf1', 'bf2']) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: [] });
  await restart(writeHistory);

  root = await session('root', rootPassword);
  const a = await session('bf1', 'test1234');
  const b = await session('bf2', 'test1234');
  const codes = async s => (await s.call('GET', '/api/player')).achievements.map(x => x.code);
  const ca = await codes(a), cb = await codes(b);
  ok(ca.includes('score_20k') && ca.includes('score_10k'), 'bf1 (21 076 pts) recoit ses deux succes de score au demarrage');
  ok(ca.includes('streak_10') && ca.includes('first_game'), 'bf1 : serie de 12 et premiere partie rattrapees');
  ok(!ca.includes('streak_25') && !ca.includes('miss_5'), 'pas de succes non merites');
  ok(cb.includes('score_10k') && !cb.includes('score_20k'), 'bf2 (12 000 pts) : un seul succes de score');
  ok(cb.includes('almost'), 'bf2 : partie Debutant complete a une erreur pres rattrapee');

  // Succes cree apres coup : attribue tout de suite a ceux qui le meritent deja
  await root.call('POST', '/api/admin/users', { username: 'bfad', password: 'test1234', role: 'admin', teamIds: [] });
  const ad = await session('bfad', 'test1234');
  let r = await ad.call('POST', '/api/achievements', { name: 'Gros score', kind: 'score', mode: 'sudden', threshold: 15000, tier: 2, icon: 'star' });
  ok(r.granted === 1, `succes cree : 1 joueur le recoit d'office (${r.granted})`);
  const c = r.achievements.find(x => x.name === 'Gros score');
  ok((await codes(a)).includes(c.code) && !(await codes(b)).includes(c.code), 'seul bf1 (Mort subite 21 076) l\'a');
  r = await ad.call('PATCH', '/api/achievements', { id: c.id, name: 'Gros score', kind: 'score', mode: 'any', threshold: 11000, tier: 2, icon: 'star' });
  ok(r.granted === 1 && (await codes(b)).includes(c.code), 'seuil abaisse : bf2 le recoit a son tour');
  r = await ad.call('POST', '/api/achievements', { name: 'Assidu bis', kind: 'games', mode: 'classic', threshold: 2, tier: 1, icon: 'star' });
  ok(r.granted === 1, `parties jouees en Classique : rattrape pour le seul joueur concerne (${r.granted})`);
}
