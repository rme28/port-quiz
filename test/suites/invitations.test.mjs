/* Invitations sans lancement implicite, relance, succes de defaite et defi du jour. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  for (const n of ['ii1', 'ii2', 'ii3', 'ii4']) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: [] });
  const s = {};
  for (const n of ['ii1', 'ii2', 'ii3', 'ii4']) { s[n] = await session(n, 'test1234'); await s[n].listen(); }
  await sleep(300);
  const ports = (await s.ii1.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(p => [p.port, p]));
  const right = q => {
    if (q.kind === 'type') return String(ports.find(p => p.label === q.label).port);
    if (q.kind === 'pick') return q.options.indexOf(byPort.get(q.port).label);
    return q.options.indexOf(byPort.get(q.port).protocol);
  };
  const wrong = q => {
    if (q.kind === 'type') return '0';
    if (q.kind === 'pick') return q.options.findIndex(o => o !== byPort.get(q.port).label);
    return q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  };
  const started = sess => sess.events.some(e => e.type === 'duel-start');

  // 1. Un refus ne lance plus la partie tout seul
  let r = await s.ii1.call('POST', '/api/duel/invite', { usernames: ['ii2', 'ii3'] });
  ok(r.phase === 'invite', 'salle en phase invitation');
  const i2 = await s.ii2.wait('duel-invite');
  const i3 = await s.ii3.wait('duel-invite');
  ok(i2.expiresIn === 45000, 'delai de reponse de 45 s');
  await s.ii2.call('POST', '/api/duel/respond', { id: i2.id, accept: true });
  await s.ii3.call('POST', '/api/duel/respond', { id: i3.id, accept: false });
  await sleep(800);
  ok(!started(s.ii1) && !started(s.ii2), 'pas de lancement automatique apres un refus');
  let rv = s.ii1.events.filter(e => e.type === 'duel-room').pop()?.data;
  ok(rv?.phase === 'decide', 'hote invite a decider');
  ok(rv.players.find(p => p.username === 'ii3').state === 'out', 'ii3 marque comme refuse');
  ok(Math.abs(rv.expiresIn - 60000) < 2000, 'une minute pour decider');

  // 2. Lancer sans confirmation est refuse
  r = await s.ii1.call('POST', '/api/duel/launch', { id: rv.id });
  ok(r._status === 409 && /ii3/.test(r.error || ''), 'lancement incomplet refuse sans confirmation : ' + (r.error || ''));

  // 3. Relance de l'absent, il accepte, la partie part seule
  r = await s.ii1.call('POST', '/api/duel/reinvite', { id: rv.id });
  ok(r.phase === 'invite' && r.players.find(p => p.username === 'ii3').state === 'pending', 'ii3 relance');
  const i3b = await s.ii3.wait('duel-invite');
  ok(i3b.id === rv.id, 'nouvelle invitation pour la meme salle');
  await s.ii3.call('POST', '/api/duel/respond', { id: i3b.id, accept: true });
  const [d1, d2, d3] = await Promise.all([s.ii1.wait('duel-start'), s.ii2.wait('duel-start'), s.ii3.wait('duel-start')]);
  ok(d1.players.length === 3, 'duel lance a 3 quand tout le monde a accepte');
  for (const [k, d] of [['ii1', d1], ['ii2', d2], ['ii3', d3]]) await s[k].call('POST', '/api/game/quit', { gameId: d.gameId });
  await sleep(500);

  // 4. Lancement force : explicite seulement
  r = await s.ii1.call('POST', '/api/duel/invite', { usernames: ['ii2', 'ii4'] });
  const j2 = await s.ii2.wait('duel-invite');
  await s.ii4.wait('duel-invite');
  await s.ii2.call('POST', '/api/duel/respond', { id: j2.id, accept: true });
  r = await s.ii1.call('POST', '/api/duel/launch', { id: j2.id });
  ok(r._status === 409, 'ii4 n\'a pas repondu : confirmation demandee');
  r = await s.ii1.call('POST', '/api/duel/launch', { id: j2.id, force: true });
  ok(r.ok === true, 'lancement confirme accepte');
  const c4 = await s.ii4.wait('duel-cancel');
  ok(c4.reason === 'started', 'ii4 prevenu que la partie a commence');
  const e1 = await s.ii1.wait('duel-start');
  const e2 = await s.ii2.wait('duel-start');
  await s.ii1.call('POST', '/api/game/quit', { gameId: e1.gameId });
  await s.ii2.call('POST', '/api/game/quit', { gameId: e2.gameId });
  await sleep(500);

  // 5. Succes : 10 erreurs puis 10 bonnes reponses au defi du jour
  async function daily(sess, chooser) {
    let g = await sess.call('POST', '/api/game/start', { mode: 'daily' });
    let q = g.question; let a;
    do { a = await sess.call('POST', '/api/game/answer', { gameId: g.gameId, answer: chooser(q) }); q = a.paused ? (await sess.call('POST', '/api/game/next', { gameId: g.gameId })).question : a.question; } while (!a.finished);
    return a.result;
  }
  const bad = await daily(s.ii3, wrong);
  const codes = bad.unlocked.map(a => a.code);
  ok(codes.includes('miss_10') && codes.includes('miss_5'), 'C\'est honteux ! et Gros looser : ' + bad.unlocked.map(a => a.name).join(', '));
  const good = await daily(s.ii4, right);
  const g10 = good.unlocked.find(a => a.code === 'streak_10');
  ok(g10?.name === 'Faillot', 'Faillot pour 10 bonnes reponses : ' + (g10?.name || 'rien'));

  // 6. Expiration : personne n'est lance a la place des muets
  r = await s.ii1.call('POST', '/api/duel/invite', { usernames: ['ii2', 'ii3'] });
  const k2 = await s.ii2.wait('duel-invite');
  await s.ii3.wait('duel-invite');
  await s.ii2.call('POST', '/api/duel/respond', { id: k2.id, accept: true });
  const late = await s.ii3.wait('duel-cancel', 50000);
  ok(late.reason === 'expired', 'ii3 expire apres 45 s');
  await sleep(500);
  rv = s.ii1.events.filter(e => e.type === 'duel-room').pop()?.data;
  ok(rv.phase === 'decide' && rv.players.find(p => p.username === 'ii3').state === 'late', 'ii3 marque sans reponse, hote invite a decider');
  ok(!s.ii2.events.some(e => e.type === 'duel-start' && !e.used), 'aucun lancement a l\'expiration');
}
