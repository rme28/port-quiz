/* Palier des duels, paliers autorises par groupe et succes Gros looser. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/teams', { name: 'Debutants' });
  let st = await root.call('GET', '/api/admin/state');
  const D = st.teams.find(t => t.name === 'Debutants').id;
  await root.call('PATCH', '/api/admin/teams', { id: D, perms: { level_2: false } });
  const G = st.defaultTeam;
  for (const [n, t] of [['ll1', [G, D]], ['ll2', [G, D]], ['ll3', [D]]]) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: t });
  const s = {};
  for (const n of ['ll1', 'll2', 'll3']) { s[n] = await session(n, 'test1234'); await s[n].listen(); }
  await sleep(300);
  const ports = (await s.ll1.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(p => [p.port, p]));

  const pl = await s.ll1.call('GET', '/api/duel/players');
  ok(pl.players.find(p => p.username === 'll3')?.maxLevel === 1, 'll3 limite au palier Debutant');
  ok(pl.players.find(p => p.username === 'll2')?.maxLevel === 3, 'll2 a tous les paliers');
  let r = await s.ll1.call('POST', '/api/duel/invite', { usernames: ['ll3'], level: 3 });
  ok(r._status === 403 && /Expert/.test(r.error || ''), 'defi Expert refuse pour ll3 : ' + (r.error || ''));
  ok((await s.ll3.call('POST', '/api/duel/invite', { usernames: ['ll1'], level: 2 }))._status === 403, 'll3 ne peut pas lancer en Confirme');

  const wrong = q => {
    if (q.kind === 'type') return '0';
    if (q.kind === 'pick') { const right = byPort.get(q.port).label; return q.options.findIndex(o => o !== right); }
    const right = q.protocol ?? byPort.get(q.port).protocol;
    return q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  };
  const right = q => {
    if (q.kind === 'type') return String(ports.find(p => p.label === q.label).port);
    if (q.kind === 'pick') return q.options.indexOf(byPort.get(q.port).label);
    return q.options.indexOf(byPort.get(q.port).protocol);
  };

  async function play(sess, start, chooser, levels) {
    let q = start.question;
    await sleep(Math.max(0, start.startsIn) + 50);
    for (;;) {
      levels.push(q.level);
      const a = await sess.call('POST', '/api/game/answer', { gameId: start.gameId, answer: chooser(q) });
      if (a.finished) return a;
      q = a.paused ? (await sess.call('POST', '/api/game/next', { gameId: start.gameId })).question : a.question;
      if (!q) return a;
    }
  }

  // Duel Expert entre ll1 et ll2, ll2 rate tout
  r = await s.ll1.call('POST', '/api/duel/invite', { usernames: ['ll2'], level: 3 });
  ok(r.level === 3, 'salle en palier Expert');
  const inv = await s.ll2.wait('duel-invite');
  ok(inv.level === 3, 'invitation annonce le palier Expert');
  await s.ll2.call('POST', '/api/duel/respond', { id: inv.id, accept: true });
  const [st1, st2] = await Promise.all([s.ll1.wait('duel-start'), s.ll2.wait('duel-start')]);
  ok(st1.level === 3 && st2.state.level === 3, 'duel-start en palier Expert');
  const lv = [];
  await Promise.all([play(s.ll1, st1, right, lv), play(s.ll2, st2, wrong, [])]);
  const end2 = await s.ll2.wait('duel-end');
  const end1 = await s.ll1.wait('duel-end');
  ok(end2.level === 3, 'fin de duel avec le palier');
  ok(end2.unlocked.some(a => a.code === 'miss_5'), 'Gros looser debloque pour ll2');
  ok(!end1.unlocked.some(a => a.code === 'miss_5'), 'pas de Gros looser pour ll1');
  ok(end1.outcome === 'win', 'll1 gagne');
  ok(lv.some(l => l >= 2), 'questions au-dela du palier Debutant en Expert : ' + [...new Set(lv)]);

  // Duel Debutant avec ll3 : uniquement des ports de palier 1
  await sleep(300);
  r = await s.ll1.call('POST', '/api/duel/invite', { usernames: ['ll3'], level: 1 });
  ok(r.level === 1, 'salle Debutant ouverte a ll3');
  const inv3 = await s.ll3.wait('duel-invite');
  await s.ll3.call('POST', '/api/duel/respond', { id: inv3.id, accept: true });
  const [a1, a3] = await Promise.all([s.ll1.wait('duel-start'), s.ll3.wait('duel-start')]);
  const lv1 = [];
  await Promise.all([play(s.ll1, a1, right, lv1), play(s.ll3, a3, right, [])]);
  ok(lv1.every(l => l === 1), 'uniquement des ports Debutant : ' + [...new Set(lv1)]);
  const e3 = await s.ll3.wait('duel-end');
  ok(!e3.unlocked.some(a => a.code === 'miss_5'), 'pas de Gros looser sans erreurs');
  const meta = await s.ll1.call('GET', '/api/meta');
}
