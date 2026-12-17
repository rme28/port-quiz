/* Visibilite par groupe, duels entre membres d'un meme groupe et classement des duels. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/teams', { name: 'Alpha' });
  await root.call('POST', '/api/admin/teams', { name: 'Beta' });
  let st = await root.call('GET', '/api/admin/state');
  const A = st.teams.find(t => t.name === 'Alpha').id, Bt = st.teams.find(t => t.name === 'Beta').id;
  await root.call('POST', '/api/admin/users', { username: 'vv1', password: 'test1234', teamIds: [A, Bt] });
  await root.call('POST', '/api/admin/users', { username: 'vv2', password: 'test1234', teamIds: [A] });
  await root.call('POST', '/api/admin/users', { username: 'vv3', password: 'test1234', teamIds: [Bt] });
  const s = {};
  for (const n of ['vv1', 'vv2', 'vv3']) { s[n] = await session(n, 'test1234'); await s[n].listen(); }
  await sleep(400);
  const names = async n => { const r = await s[n].call('GET', '/api/duel/players'); if (!r.players) console.log(n, r); return (r.players || []).map(p => p.username).sort().join(','); };
  ok(await names('vv1') === 'vv2,vv3', 'v1 voit v2 et v3 (groupes communs)');
  ok(await names('vv2') === 'vv1', 'v2 ne voit pas v3 (aucun groupe commun)');
  ok((await s.vv2.call('POST', '/api/duel/invite', { usernames: ['vv3'] }))._status === 403, 'invitation hors groupe refusee');
  const me1 = await s.vv1.call('GET', '/api/me');
  ok(me1.user.teams.length === 2 && me1.user.teams.every(t => t.hidden === false), 'groupes visibles par defaut');

  // v2 se masque dans Alpha
  let r = await s.vv2.call('PATCH', '/api/me', { hiddenTeams: [A] });
  ok(r.user?.teams?.[0]?.hidden === true, 'v2 masque dans Alpha');
  ok(await names('vv1') === 'vv3', 'v1 ne voit plus v2 en duel');
  ok(await names('vv2') === '', 'v2 ne voit plus personne en duel');
  ok((await s.vv1.call('POST', '/api/duel/invite', { usernames: ['vv2'] }))._status === 403, 'invitation vers un joueur masque refusee');

  // Scores pour verifier les classements de groupe
  const play = async n => {
    const g = await s[n].call('POST', '/api/game/start', { mode: 'sudden', level: 1 });
    await s[n].call('POST', '/api/game/answer', { gameId: g.gameId, answer: g.question.kind === 'type' ? '0' : 99 });
    await s[n].call('POST', '/api/game/quit', { gameId: g.gameId });
  };
  const board = async (n, scope, mode = 'sudden') => s[n].call('GET', `/api/leaderboard?mode=${mode}&period=all&scope=${scope}`);
  let b = await board('vv1', 'g' + A);
  ok(!b.rows.some(x => x.username === 'vv2'), 'v2 absent du classement Alpha');
  b = await board('vv2', 'g' + A);
  ok(b.hidden === true && b.me === null, 'v2 averti qu\'il est masque dans Alpha');
  ok(!!(await s.vv1.call('GET', '/api/player?username=vv2')).user, 'profil de v2 encore visible via le classement de tout le monde');
  let g = await s.vv2.call('PATCH', '/api/me', { showGlobal: false });
  ok(g.user.showGlobal === false, 'v2 quitte le classement de tout le monde');
  const prof = await s.vv1.call('GET', '/api/player?username=vv2');
  ok(prof._status === 403 || prof._status === 404, 'profil de v2 plus consultable');
  ok(!(await board('vv1', 'global')).rows.some(x => x.username === 'vv2'), 'v2 absent du classement de tout le monde');
  await s.vv2.call('PATCH', '/api/me', { showGlobal: true });
  // v1 se masque uniquement dans Beta
  await s.vv2.call('PATCH', '/api/me', { hiddenTeams: [] });
  await s.vv1.call('PATCH', '/api/me', { hiddenTeams: [Bt] });
  ok(await names('vv1') === 'vv2', 'v1 masque dans Beta : plus de duel avec v3, toujours avec v2');
  ok(await names('vv3') === '', 'v3 ne voit plus v1');
  // Un id hors de ses groupes est ignore, une valeur invalide est refusee
  ok((await s.vv1.call('PATCH', '/api/me', { hiddenTeams: 'x' }))._status === 400, 'liste invalide refusee');
  // L'admin change les groupes de v1 : le choix pour Beta est conserve
  await root.call('PATCH', '/api/admin/users', { username: 'vv1', teams: [A, Bt] });
  ok((await s.vv1.call('GET', '/api/me')).user.teams.find(t => t.id === Bt).hidden === true, 'choix conserve apres modification par l\'admin');
  await s.vv1.call('PATCH', '/api/me', { hiddenTeams: [] });
  ok(await names('vv3') === 'vv1', 'v1 de nouveau visible pour v3');
  // Changement d'avatar seul toujours possible, look invalide refuse
  ok((await s.vv1.call('PATCH', '/api/me', { avatar: 'nope', color: '#000' }))._status === 400, 'look invalide refuse');

  // Classement des duels : v1 bat v2 par forfait
  const room = await s.vv1.call('POST', '/api/duel/invite', { usernames: ['vv2'], level: 1 });
  const inv = await s.vv2.wait('duel-invite');
  await s.vv2.call('POST', '/api/duel/respond', { id: inv.id, accept: true });
  const st1 = await s.vv1.wait('duel-start');
  const st2 = await s.vv2.wait('duel-start');
  await sleep(st1.startsIn + 200);
  await s.vv2.call('POST', '/api/game/quit', { gameId: st2.gameId });
  await s.vv1.wait('duel-end');
  await sleep(200);
  b = await board('vv1', 'g' + A, 'duel');
  const r1 = b.rows.find(x => x.username === 'vv1'), r2 = b.rows.find(x => x.username === 'vv2');
  ok(b._status === 200 && r1?.score === 1 && r1?.games === 1 && r2?.score === 0, 'classement des duels : 1 victoire pour v1, 0 pour v2');
  ok(b.rows[0].username === 'vv1' && b.me?.rank === 1, 'v1 premier du classement des duels');
  ok((await s.vv1.call('GET', `/api/leaderboard?mode=duel&period=all&scope=g${A}&level=1`)).rows.length === 2, 'filtre par palier des duels');
  ok((await s.vv1.call('GET', `/api/leaderboard?mode=duel&period=all&scope=g${A}&level=3`)).rows.length === 0, 'aucun duel en Expert');
  await s.vv2.call('PATCH', '/api/me', { hiddenTeams: [A] });
  b = await board('vv1', 'g' + A, 'duel');
  ok(!b.rows.some(x => x.username === 'vv2'), 'joueur masque absent du classement des duels du groupe');
  ok((await s.vv1.call('GET', '/api/leaderboard?mode=nope&period=all'))._status === 400, 'mode inconnu refuse');
}
