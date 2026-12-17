/* Groupes affiches sous les pseudos : masques par defaut, visibles quand l'option est cochee. */
export default async function ({ ok, session, rootPassword }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/teams', { name: 'Alpha' });
  await root.call('POST', '/api/admin/teams', { name: 'Beta' });
  const st = await root.call('GET', '/api/admin/state');
  const A = st.teams.find(t => t.name === 'Alpha').id;
  const Bt = st.teams.find(t => t.name === 'Beta').id;
  await root.call('POST', '/api/admin/users', { username: 'aaa1', password: 'test1234', teamIds: [A, Bt] });
  await root.call('POST', '/api/admin/users', { username: 'bbb1', password: 'test1234', teamIds: [A] });
  await root.call('POST', '/api/admin/users', { username: 'ccc1', password: 'test1234', teamIds: [Bt] });
  const a = await session('aaa1', 'test1234');
  const b = await session('bbb1', 'test1234');
  const c = await session('ccc1', 'test1234');

  // Une courte partie de Mort subite pour chacun, terminee a la premiere erreur
  for (const s of [a, b, c]) {
    const g = await s.call('POST', '/api/game/start', { mode: 'sudden', level: 1 });
    const id = g.id || g.gameId;
    let r = await s.call('POST', '/api/game/answer', { gameId: id, answer: 0 });
    while (!r.finished && r.question) r = await s.call('POST', '/api/game/answer', { gameId: id, answer: 0 });
  }

  const board = async () => (await a.call('GET', '/api/leaderboard?mode=sudden&period=all&scope=global')).rows;
  let rows = await board();
  ok(rows.length === 3, 'les trois joueurs sont classes');
  ok(rows.every(r => r.teams.length === 0), 'groupes masques par defaut dans le classement');
  ok((await a.call('GET', '/api/player?username=bbb1')).user.teams.length === 0, 'groupes masques sur le profil d\'un autre');
  ok((await a.call('GET', '/api/player?username=aaa1')).user.teams.length === 2, 'ses propres groupes toujours visibles');

  await root.call('PATCH', '/api/admin/settings', { settings: { showTeams: true } });
  rows = await board();
  ok(rows.find(r => r.username === 'aaa1')?.teams.length === 2, 'option cochee : groupes visibles dans le classement');
  ok((await a.call('GET', '/api/player?username=bbb1')).user.teams.length === 1, 'option cochee : groupes visibles sur le profil');
}
