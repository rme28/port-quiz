/* Groupes multiples, statuts masques, salle de duel a 4 avec refus et abandon. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  ok(!!(await root.call('GET', '/api/me')).user?.root, 'root connecte');

  // Groupes et comptes
  for (const name of ['Alpha', 'Beta']) await root.call('POST', '/api/admin/teams', { name });
  let st = await root.call('GET', '/api/admin/state');
  const A = st.teams.find(t => t.name === 'Alpha').id;
  const Bt = st.teams.find(t => t.name === 'Beta').id;
  const accounts = { uu1: [A, Bt], uu2: [A], uu3: [Bt], uu4: [A], uu5: [] };
  for (const [n, t] of Object.entries(accounts)) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: t });
  st = await root.call('GET', '/api/admin/state');
  ok(JSON.stringify(st.users.find(u => u.username === 'uu1').teams.sort()) === JSON.stringify([A, Bt].sort()), 'u1 dans deux groupes');
  ok(st.teams.find(t => t.id === A).members === 3, 'Alpha compte 3 membres');
  ok(st.users.every(u => u.role === 'root' || u.teams.length) && st.teams.find(t => t.id === st.defaultTeam).members === 1, 'joueur cree sans groupe, mis dans Général');
  ok(st.users.find(u => u.username === 'root').teams.length === 0, 'root hors groupe');
  ok((await root.call('PATCH', '/api/admin/users', { username: 'root', addTeam: A }))._status === 403, 'root ne peut pas rejoindre un groupe');

  // Droits cumules : seul Alpha permet le suivi
  await root.call('PATCH', '/api/admin/teams', { id: A, perms: { track_group: true } });
  await root.call('PATCH', '/api/admin/teams', { id: Bt, perms: { board_group: false } });
  const s = {};
  for (const n of Object.keys(accounts)) s[n] = await session(n, 'test1234');
  let me1 = await s.uu1.call('GET', '/api/me');
  ok(me1.user.teams.length === 2, '/api/me renvoie les deux groupes');
  ok(me1.perms.track_group === true, 'droit de suivi cumule depuis Alpha');
  ok(me1.tracks.length === 1 && me1.tracks[0].id === A, 'suivi limite a Alpha');
  ok(me1.scopes.includes('g' + A) && !me1.scopes.includes('g' + Bt), 'onglet Alpha seulement (Beta sans classement de groupe)');
  ok((await s.uu1.call('GET', '/api/group?id=' + Bt))._status === 403, 'suivi de Beta refuse');
  ok((await s.uu1.call('GET', '/api/group')).members?.length === 3, 'suivi d\'Alpha autorise');
  ok((await s.uu1.call('GET', '/api/progress?username=uu2'))._status === 200, 'progression de u2 visible (Alpha)');
  ok((await s.uu1.call('GET', '/api/progress?username=uu3'))._status === 403, 'progression de u3 refusee (Beta)');

  // Statuts masques par defaut
  await root.call('PATCH', '/api/admin/users', { username: 'uu2', role: 'admin' });
  let p2 = await s.uu1.call('GET', '/api/player?username=uu2');
  ok(p2.user && p2.user.role === undefined, 'statut masque par defaut');
  await root.call('PATCH', '/api/admin/settings', { settings: { showRoles: true } });
  p2 = await s.uu1.call('GET', '/api/player?username=uu2');
  ok(p2.user.role === 'admin', 'statut visible une fois l\'option cochee');
  await root.call('PATCH', '/api/admin/settings', { settings: { showRoles: false } });

  // Salle de duel : u1 invite u2, u3, u4 ; u4 refuse ; u3 abandonne
  for (const n of ['uu1', 'uu2', 'uu3', 'uu4']) await s[n].listen();
  await sleep(400);
  const players = await s.uu1.call('GET', '/api/duel/players');
  ok(players.players.length === 3 && players.max === 19, `3 adversaires en ligne, max ${players.max}`);
  const tooMany = await s.uu1.call('POST', '/api/duel/invite', { usernames: Array.from({ length: 20 }, (_, i) => 'x' + i) });
  ok(tooMany._status === 400, 'plus de 19 invites refuse');
  const room = await s.uu1.call('POST', '/api/duel/invite', { usernames: ['uu2', 'uu3', 'uu4'] });
  ok(room.players?.length === 3, 'salle creee avec 3 invites');
  const inv2 = await s.uu2.wait('duel-invite');
  ok(inv2.players.length === 3 && inv2.from.username === 'uu1', 'u2 recoit l\'invitation avec la liste');
  const inv3 = await s.uu3.wait('duel-invite');
  const inv4 = await s.uu4.wait('duel-invite');
  await s.uu2.call('POST', '/api/duel/respond', { id: inv2.id, accept: true });
  const roomUpd = await s.uu1.wait('duel-room');
  ok(roomUpd.players.find(p => p.username === 'uu2').state === 'in', 'l\'hote voit u2 pret');
  await s.uu4.call('POST', '/api/duel/respond', { id: inv4.id, accept: false });
  await s.uu3.call('POST', '/api/duel/respond', { id: inv3.id, accept: true });
  await sleep(400);
  ok(!s.uu1.events.some(e => e.type === 'duel-start'), 'pas de lancement implicite apres le refus de u4');
  await s.uu1.call('POST', '/api/duel/launch', { id: room.id, force: true });
  const starts = {};
  for (const n of ['uu1', 'uu2', 'uu3']) starts[n] = await s[n].wait('duel-start');
  ok(starts.uu1.players.length === 3, 'partie lancee a 3 sur decision de l\'hote');
  ok(!s.uu4.events.some(e => e.type === 'duel-start'), 'u4 qui a refuse ne joue pas');

  await sleep(starts.uu1.startsIn + 200);
  const ports = (await s.uu1.call('GET', '/api/ports')).ports;
  async function play(n, d, mistakes) {
    let q = d.question;
    let i = 0;
    while (q) {
      i++;
      const p = q.kind === 'type' ? ports.find(x => x.label === q.label) : ports.find(x => x.port === q.port);
      let ans = 0;
      if (q.kind === 'type') ans = String(p?.port ?? 1);
      else if (q.kind === 'pick') ans = Math.max(0, q.options.indexOf(p?.label));
      else ans = ['TCP', 'UDP', 'TCP/UDP'].indexOf(p?.protocol);
      if (i <= mistakes) ans = q.kind === 'type' ? '1' : 99;
      const r = await s[n].call('POST', '/api/game/answer', { gameId: d.gameId, answer: ans });
      if (r.error) { console.log(n, r.error); break; }
      if (r.finished) return r;
      q = r.paused ? (await s[n].call('POST', '/api/game/next', { gameId: d.gameId })).question : r.question;
    }
  }
  // u3 repond deux fois puis abandonne
  const g3 = starts.uu3;
  await s.uu3.call('POST', '/api/game/answer', { gameId: g3.gameId, answer: 0 });
  const prog = await s.uu1.wait('duel-progress');
  ok(prog.username === 'uu3', 'progression diffusee aux autres joueurs');
  await s.uu3.call('POST', '/api/game/quit', { gameId: g3.gameId });
  const ff = await s.uu2.wait('duel-progress');
  ok(true, `evenement recu par u2 : ${ff.username}`);
  const r1 = await play('uu1', starts.uu1, 0);
  const r2 = await play('uu2', starts.uu2, 3);
  const end1 = r1.result.duelEnd || await s.uu1.wait('duel-end');
  const end2 = r2.result.duelEnd || await s.uu2.wait('duel-end');
  const end3 = await s.uu3.wait('duel-end');
  ok(end1.size === 3 && end1.ranking.length === 3, 'classement final a 3');
  ok(end1.outcome === 'win' && end1.place === 1, `u1 gagne (${end1.outcome}, place ${end1.place})`);
  ok(end2.outcome === 'loss' && end2.place === 2, `u2 deuxieme (${end2.place})`);
  ok(end3.forfeit && end3.place === 3, `u3 classe dernier apres abandon (${end3.place})`);
  ok(end1.ranking[0].you && !end1.ranking[1].you, 'marqueur "toi" correct');

  const prof = await s.uu2.call('GET', '/api/player?username=uu1');
  ok(prof.duels.played === 1 && prof.duels.wins === 1, 'statistiques de duel enregistrees');

  // Gestion des groupes : remplacement, retrait, suppression d'un groupe
  await root.call('PATCH', '/api/admin/users', { username: 'uu4', teams: [A, Bt] });
  st = await root.call('PATCH', '/api/admin/users', { username: 'uu4', removeTeam: A });
  ok(JSON.stringify(st.users.find(u => u.username === 'uu4').teams) === JSON.stringify([Bt]), 'retrait d\'un groupe');
  st = await root.call('DELETE', '/api/admin/teams', { id: Bt });
  ok(st.users.find(u => u.username === 'uu1').teams.length === 1, 'u1 garde Alpha apres suppression de Beta');
  ok(JSON.stringify(st.users.find(u => u.username === 'uu4').teams) === JSON.stringify([st.defaultTeam]), 'u4 revient dans le groupe par defaut apres suppression de Beta');
  me1 = await s.uu1.call('GET', '/api/me');
  ok(me1.user.teams.length === 1, '/api/me a jour apres suppression');

  // Annulation par l'hote et expiration cote invite
  const room2 = await s.uu1.call('POST', '/api/duel/invite', { usernames: ['uu2'] });
  const inv = await s.uu2.wait('duel-invite');
  await s.uu1.call('POST', '/api/duel/cancel', { id: room2.id });
  const cancel = await s.uu2.wait('duel-cancel');
  ok(cancel.reason === 'host' && cancel.id === inv.id, 'annulation par l\'hote transmise');
  const room3 = await s.uu1.call('POST', '/api/duel/invite', { usernames: ['uu2'] });
  const inv3b = await s.uu2.wait('duel-invite');
  await s.uu2.call('POST', '/api/duel/respond', { id: inv3b.id, accept: false });
  const closed = await s.uu1.wait('duel-closed');
  ok(closed.reason === 'declined' && closed.id === room3.id, 'refus en 1 contre 1 signale a l\'hote');

}
