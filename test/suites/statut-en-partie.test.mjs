/* Statut "en partie" fiable, signe de vie et invitation pendant une partie. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  for (const n of ['bb1', 'bb2', 'bb3']) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: [] });
  const s = {};
  for (const n of ['bb1', 'bb2', 'bb3']) { s[n] = await session(n, 'test1234'); await s[n].listen(); }
  await sleep(300);
  const status = async (who, of) => (await s[who].call('GET', '/api/duel/players')).players.find(p => p.username === of);

  // bb2 lance une partie solo
  const g2 = await s.bb2.call('POST', '/api/game/start', { mode: 'classic', level: 1 });
  let st = await status('bb1', 'bb2');
  ok(st.status === 'playing' && st.busy === false, 'bb2 en partie mais invitable');
  let r = await s.bb1.call('POST', '/api/duel/invite', { usernames: ['bb2'] });
  ok(r._status === 200, 'invitation envoyee a un joueur en partie');
  const inv = await s.bb2.wait('duel-invite');
  ok(!!inv, 'bb2 recoit l\'invitation pendant sa partie');
  await s.bb1.call('POST', '/api/duel/cancel', { id: r.id });
  await s.bb2.wait('duel-cancel');

  // Partie laissee a l'abandon (onglet ferme) : plus comptee apres 75 s, le signe de vie la garde active
  const g3 = await s.bb3.call('POST', '/api/game/start', { mode: 'classic', level: 1 });
  ok((await status('bb1', 'bb3')).status === 'playing', 'bb3 en partie');
  for (let t = 0; t < 4; t++) { await sleep(20000); await s.bb2.call('POST', '/api/game/ping', { gameId: g2.gameId }); }
  ok((await status('bb1', 'bb3')).status === 'free', 'partie abandonnee de bb3 ignoree apres 80 s');
  ok((await status('bb1', 'bb2')).status === 'playing', 'bb2 toujours en partie grace au signe de vie');
  ok((await s.bb1.call('POST', '/api/game/ping', { gameId: g3.gameId }))._status === 404, 'ping refuse sur la partie d\'un autre');

  // En plein duel : protege
  r = await s.bb1.call('POST', '/api/duel/invite', { usernames: ['bb3'] });
  const i3 = await s.bb3.wait('duel-invite');
  await s.bb3.call('POST', '/api/duel/respond', { id: i3.id, accept: true });
  await s.bb1.wait('duel-start');
  st = await status('bb2', 'bb3');
  ok(st.status === 'duel' && st.busy === true, 'bb3 en plein duel');
  r = await s.bb2.call('POST', '/api/duel/invite', { usernames: ['bb3'] });
  ok(r._status === 409 && /duel/.test(r.error), 'invitation refusee pendant un duel : ' + r.error);
}
