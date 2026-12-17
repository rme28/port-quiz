/* Groupe par defaut, joueurs jamais sans groupe et series sur plusieurs parties. */
export default async function ({ ok, session, rootPassword, base: B, headers: H }) {
  const root = await session('root', rootPassword);
  let st = await root.call('GET', '/api/admin/state');
  const gen = st.teams.find(t => t.name === 'Général');
  ok(!!gen && st.defaultTeam === gen.id, 'groupe General cree et choisi par defaut');
  ok(st.users.every(u => u.role === 'root' || u.teams.length), 'aucun joueur sans groupe');
  // Creation par l'admin sans groupe : General
  await root.call('POST', '/api/admin/users', { username: 'gp1', password: 'test1234', teamIds: [] });
  st = await root.call('GET', '/api/admin/state');
  ok(st.users.find(u => u.username === 'gp1').teams.includes(gen.id), 'joueur cree sans groupe : mis dans General');
  // Avec un autre groupe choisi : pas General
  await root.call('POST', '/api/admin/teams', { name: 'Autre' });
  st = await root.call('GET', '/api/admin/state');
  const autre = st.teams.find(t => t.name === 'Autre');
  await root.call('POST', '/api/admin/users', { username: 'gp2', password: 'test1234', teamIds: [autre.id] });
  st = await root.call('GET', '/api/admin/state');
  ok(JSON.stringify(st.users.find(u => u.username === 'gp2').teams) === JSON.stringify([autre.id]), 'groupe choisi a la creation respecte');
  // Inscription libre
  const reg = await fetch(B + '/api/register', { method: 'POST', headers: H, body: JSON.stringify({ username: 'gp3', password: 'test1234', avatar: 'cat', color: '#35b872' }) });
  st = await root.call('GET', '/api/admin/state');
  ok(reg.status === 200 && st.users.find(u => u.username === 'gp3').teams.includes(gen.id), 'inscription : mis dans General');
  // Changer le groupe par defaut
  st = await root.call('POST', '/api/admin/teams/default', { id: autre.id });
  ok(st.defaultTeam === autre.id, 'groupe par defaut change');
  await root.call('POST', '/api/admin/users', { username: 'gp4', password: 'test1234', teamIds: [] });
  st = await root.call('GET', '/api/admin/state');
  ok(st.users.find(u => u.username === 'gp4').teams.includes(autre.id), 'nouveau joueur dans le nouveau groupe par defaut');
  st = await root.call('POST', '/api/admin/teams/default', { id: null });
  ok(st._status === 404, 'groupe par defaut obligatoire');
  await root.call('POST', '/api/admin/teams/default', { id: gen.id });

  // Toujours au moins un groupe
  await root.call('POST', '/api/admin/users', { username: 'gp5', password: 'test1234', teamIds: [autre.id] });
  st = await root.call('PATCH', '/api/admin/users', { username: 'gp5', removeTeam: autre.id });
  ok(JSON.stringify(st.users.find(u => u.username === 'gp5').teams) === JSON.stringify([gen.id]), 'dernier groupe retire : retour dans General');
  st = await root.call('PATCH', '/api/admin/users', { username: 'gp5', removeTeam: gen.id });
  ok(st._status === 400, 'impossible de retirer le groupe par defaut quand c\'est le seul');
  st = await root.call('PATCH', '/api/admin/users', { username: 'gp5', teams: [] });
  ok(JSON.stringify(st.users.find(u => u.username === 'gp5').teams) === JSON.stringify([gen.id]), 'liste vide : General');
  st = await root.call('PATCH', '/api/admin/users', { username: 'gp5', teams: [autre.id] });
  st = await root.call('PATCH', '/api/admin/users', { username: 'gp5', removeTeam: gen.id });
  ok(JSON.stringify(st.users.find(u => u.username === 'gp5').teams) === JSON.stringify([autre.id]), 'General se quitte quand un autre groupe reste');
  st = await root.call('DELETE', '/api/admin/teams', { id: gen.id });
  ok(st._status === 409, 'le groupe par defaut ne se supprime pas');
  st = await root.call('DELETE', '/api/admin/teams', { id: autre.id });
  ok(st.users.find(u => u.username === 'gp5').teams.includes(gen.id) && st.users.find(u => u.username === 'gp2').teams.includes(gen.id), 'groupe supprime : ses membres reviennent dans General');
  ok(st.users.every(u => u.role === 'root' || u.teams.length) && !('noTeam' in st), 'personne sans groupe');

  // Serie sur plusieurs parties
  const p = await session('gp1', 'test1234');
  const ports = (await p.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(x => [x.port, x]));
  const wrong = q => q.kind === 'type' ? '0' : q.kind === 'pick' ? q.options.findIndex(o => o !== byPort.get(q.port).label) : q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  const right = q => q.kind === 'type' ? String(ports.find(x => x.label === q.label).port) : q.kind === 'pick' ? q.options.indexOf(byPort.get(q.port).label) : q.options.indexOf(byPort.get(q.port).protocol);
  // Partie classique : n bonnes reponses puis seulement des erreurs (apres la serie) ou une fin propre
  async function play(level, nRight, endWithMiss) {
    const g = await p.call('POST', '/api/game/start', { mode: 'classic', level });
    let q = g.question, r, i = 0;
    for (;;) {
      const good = i < nRight;
      r = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: good ? right(q) : wrong(q) });
      i++;
      if (r.finished) return r.result;
      if (r.paused) r = await p.call('POST', '/api/game/next', { gameId: g.gameId });
      q = r.question;
    }
  }
  const has = async code => (await p.call('GET', '/api/player')).achievements.some(a => a.code === code);
  // Reglage coupe : 15 bonnes (partie complete) puis 15 bonnes ne donnent pas Faillot (10 d'affilee ? si : 15 >= 10). On prend un seuil de 25.
  let r1 = await play(1, 15);
  ok(!(await has('streak_25')), 'reglage coupe : 15 + rien, pas de serie de 25');
  let r2 = await play(1, 15);
  ok(!(await has('streak_25')), 'reglage coupe : deux parties de 15 ne font pas 25');
  const s1 = await root.call('PATCH', '/api/admin/settings', { settings: { carryStreak: true } });
  ok(s1.settings?.carryStreak === true, 'reglage active');
  await play(1, 15);
  ok(!(await has('streak_25')), 'reglage actif : la serie repart de zero a l\'activation (15)');
  const r4 = await play(1, 15);
  ok((await has('streak_25')) && r4.unlocked.some(a => a.code === 'streak_25'), 'reglage actif : 15 + 15 = 30 d\'affilee, Inarretable debloque');
  // Une erreur casse la serie continue
  await root.call('POST', '/api/admin/users', { username: 'gp6', password: 'test1234', teamIds: [] });
}
