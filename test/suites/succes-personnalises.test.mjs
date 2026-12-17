/* Reglage de suite automatique apres une erreur, droits de creation et succes crees par un admin. */
export default async function ({ ok, session, rootPassword }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/users', { username: 'ad1', password: 'test1234', role: 'admin', teamIds: [] });
  await root.call('POST', '/api/admin/users', { username: 'us1', password: 'test1234', teamIds: [] });
  const ad = await session('ad1', 'test1234');
  const us = await session('us1', 'test1234');
  await us.listen();
  const ports = (await us.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(x => [x.port, x]));
  const wrong = q => q.kind === 'type' ? '0' : q.kind === 'pick' ? q.options.findIndex(o => o !== byPort.get(q.port).label) : q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  const right = q => q.kind === 'type' ? String(ports.find(x => x.label === q.label).port) : q.kind === 'pick' ? q.options.indexOf(byPort.get(q.port).label) : q.options.indexOf(byPort.get(q.port).protocol);

  // Preference apres une erreur
  let me = await us.call('GET', '/api/me');
  ok(me.user.autoNext === false, 'par defaut : attendre Entree');
  let r = await us.call('PATCH', '/api/me', { avatar: me.user.avatar, color: me.user.color, autoNext: true });
  ok(r.user.autoNext === true, 'option suite auto enregistree');
  r = await us.call('PATCH', '/api/me', { avatar: me.user.avatar, color: me.user.color });
  ok(r.user.autoNext === true, 'option conservee si non envoyee');

  // Droits
  const meta = await us.call('GET', '/api/meta');
  ok(meta.triggers.length === 10 && meta.achModes.any, 'declencheurs et modes publies');
  ok((await us.call('GET', '/api/me')).perms.ach_edit === false, 'joueur sans droit de creation');
  ok((await ad.call('GET', '/api/me')).perms.ach_edit === true, 'admin avec droit de creation');
  r = await us.call('POST', '/api/achievements', { name: 'X', kind: 'correct', threshold: 3, tier: 1, icon: 'star' });
  ok(r._status === 403, 'creation refusee a un joueur');

  // Validation
  ok((await ad.call('POST', '/api/achievements', { name: '', kind: 'correct', threshold: 3, tier: 1, icon: 'star' }))._status === 400, 'nom vide refuse');
  ok((await ad.call('POST', '/api/achievements', { name: 'Y', kind: 'nope', threshold: 3, tier: 1, icon: 'star' }))._status === 400, 'declencheur inconnu refuse');
  ok((await ad.call('POST', '/api/achievements', { name: 'Y', kind: 'score', threshold: 5, tier: 1, icon: 'star' }))._status === 400, 'seuil hors limites refuse');
  ok((await ad.call('POST', '/api/achievements', { name: 'Faillot', kind: 'correct', threshold: 3, tier: 1, icon: 'star' }))._status === 409, 'nom deja pris refuse');

  // Creation : 3 bonnes reponses en Classique, palier Debutant
  r = await ad.call('POST', '/api/achievements', { name: 'Trois de suite', kind: 'correct', mode: 'classic', level: 1, threshold: 3, tier: 2, icon: 'rocket' });
  const c = r.achievements.find(a => a.name === 'Trois de suite');
  ok(r._status === 200 && c && c.custom && c.desc.startsWith('3 bonnes réponses dans une partie en Classique'), 'succes cree, description auto : ' + c?.desc);
  const ev = await us.wait('achievements');
  ok(ev.name === 'Trois de suite', 'les joueurs sont prevenus en direct');
  ok((await us.call('GET', '/api/me')).achievements.total === 25, 'total passe a 25');
  r = await ad.call('POST', '/api/achievements', { name: 'Chrono only', kind: 'correct', mode: 'chrono', threshold: 1, tier: 1, icon: 'clock' });
  const ch = r.achievements.find(a => a.name === 'Chrono only');

  // Partie classique : 3 bonnes puis 3 erreurs pour finir
  let g = await us.call('POST', '/api/game/start', { mode: 'classic', level: 1 });
  let q = g.question, last;
  for (let i = 0; i < 3; i++) { last = await us.call('POST', '/api/game/answer', { gameId: g.gameId, answer: right(q) }); q = last.question; }
  for (let i = 0; i < 3; i++) {
    last = await us.call('POST', '/api/game/answer', { gameId: g.gameId, answer: wrong(q) });
    if (last.paused) { const n = await us.call('POST', '/api/game/next', { gameId: g.gameId }); q = n.question; }
  }
  const codes = (last.result?.unlocked || []).map(a => a.code);
  ok(codes.includes(c.code), 'succes personnalise debloque en fin de partie');
  ok(!codes.includes(ch.code), 'filtre de mode respecte (Chrono non debloque)');

  // Modification puis suppression
  r = await ad.call('PATCH', '/api/achievements', { id: c.id, name: 'Trois de suite', desc: 'Texte libre', kind: 'correct', mode: 'classic', level: 1, threshold: 3, tier: 3, icon: 'crown' });
  const c2 = r.achievements.find(a => a.id === c.id);
  ok(c2.tier === 3 && c2.desc === 'Texte libre' && c2.icon === 'crown', 'succes modifie');
  ok((await ad.call('GET', '/api/achievements/holders?code=' + c.code)).n === 1, '1 joueur l\'a debloque');
  r = await ad.call('DELETE', '/api/achievements', { id: c.id });
  ok(!r.achievements.some(a => a.id === c.id), 'succes supprime');
  const mine = (await us.call('GET', '/api/player')).achievements.map(a => a.code);
  ok(!mine.includes(c.code), 'retire des joueurs qui l\'avaient');
  ok((await ad.call('DELETE', '/api/achievements', { id: 9999 }))._status === 404, 'suppression d\'un succes inconnu : 404');
}
