/* Pause de lecture apres une erreur : aucune penalite de temps, confirmation obligatoire. */
export default async function ({ ok, session, sleep, rootPassword }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/users', { username: 'pp1', password: 'test1234', teamIds: [] });
  const p = await session('pp1', 'test1234');
  const ports = (await p.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(x => [x.port, x]));
  const wrong = q => q.kind === 'type' ? '0' : q.kind === 'pick' ? q.options.findIndex(o => o !== byPort.get(q.port).label) : q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  const right = q => q.kind === 'type' ? String(ports.find(x => x.label === q.label).port) : q.kind === 'pick' ? q.options.indexOf(byPort.get(q.port).label) : q.options.indexOf(byPort.get(q.port).protocol);

  // Chrono : une erreur fige le temps
  let g = await p.call('POST', '/api/game/start', { mode: 'chrono', level: 1 });
  let a = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: right(g.question) });
  ok(!!a.question && !a.paused, 'bonne reponse : question suivante directe');
  a = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: wrong(a.question) });
  ok(a.paused === true && !a.question, 'erreur : pas de question suivante avant confirmation');
  const frozen = a.state.remainingMs;
  ok((await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: 0 }))._status === 409, 'pas de reponse pendant la lecture');
  ok((await p.call('POST', '/api/game/hint', { gameId: g.gameId }))._status === 409, 'pas d\'aide pendant la lecture');
  ok((await p.call('POST', '/api/game/finish', { gameId: g.gameId }))._status === 400, 'pas de fin forcee pendant la lecture');
  await sleep(3000);
  let n = await p.call('POST', '/api/game/next', { gameId: g.gameId });
  ok(!!n.question, 'question suivante apres confirmation');
  ok(Math.abs(n.state.remainingMs - frozen) < 400, `chrono fige pendant 3 s de lecture (${frozen} puis ${n.state.remainingMs})`);
  await p.call('POST', '/api/game/quit', { gameId: g.gameId });

  // Classique : la meme regle, la partie continue normalement
  g = await p.call('POST', '/api/game/start', { mode: 'classic', level: 1 });
  a = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: wrong(g.question) });
  ok(a.paused && a.state.lives === 2, 'classique : erreur, une vie en moins, en pause');
  n = await p.call('POST', '/api/game/next', { gameId: g.gameId });
  ok(!!n.question && n.state.lives === 2, 'classique : reprise');
  n = await p.call('POST', '/api/game/next', { gameId: g.gameId });
  ok(!!n.question, 'next sans pause renvoie la question en cours (double clic sans effet)');
  a = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: wrong(n.question) });
  a = await p.call('POST', '/api/game/next', { gameId: g.gameId });
  a = await p.call('POST', '/api/game/answer', { gameId: g.gameId, answer: wrong(a.question) });
  ok(a.finished && !a.paused && a.result, 'derniere vie perdue : fin directe avec le bilan');
}
