/* Scores et classements separes par palier. */
export default async function ({ ok, session, rootPassword }) {
  const root = await session('root', rootPassword);
  for (const n of ['lv1', 'lv2']) await root.call('POST', '/api/admin/users', { username: n, password: 'test1234', teamIds: [] });
  const a = await session('lv1', 'test1234');
  const b = await session('lv2', 'test1234');
  const ports = (await a.call('GET', '/api/ports')).ports;
  const byPort = new Map(ports.map(x => [x.port, x]));
  const wrong = q => q.kind === 'type' ? '0' : q.kind === 'pick' ? q.options.findIndex(o => o !== byPort.get(q.port).label) : q.options.findIndex(o => o !== byPort.get(q.port).protocol);
  const right = q => q.kind === 'type' ? String(ports.find(x => x.label === q.label).port) : q.kind === 'pick' ? q.options.indexOf(byPort.get(q.port).label) : q.options.indexOf(byPort.get(q.port).protocol);
  // Joue une partie classique : n bonnes reponses puis erreurs jusqu'a la fin
  async function play(s, level, nRight, missAt = null) {
    const g = await s.call('POST', '/api/game/start', { mode: 'classic', level });
    let q = g.question, r, i = 0;
    for (;;) {
      const good = missAt === null ? i < nRight : i !== missAt;
      r = await s.call('POST', '/api/game/answer', { gameId: g.gameId, answer: good ? right(q) : wrong(q) });
      i++;
      if (r.finished) return r.result;
      if (r.paused) r = await s.call('POST', '/api/game/next', { gameId: g.gameId });
      q = r.question;
    }
  }
  const r1 = await play(a, 1, 3);
  const r3 = await play(a, 3, 1);
  ok(r1.level === 1 && r3.level === 3, 'deux parties : Debutant et Expert');
  ok(r3.personalBest === true && r3.previousBest === null, 'premier score en Expert = record perso du palier, meme plus bas qu\'en Debutant');
  const lb = async (s, level) => (await s.call('GET', `/api/leaderboard?mode=classic&period=all&level=${level}`));
  let L1 = await lb(a, 1), L3 = await lb(a, 3), L0 = await lb(a, 0);
  ok(L1.level === 1 && L1.rows.length === 1 && L1.rows[0].score === r1.score, 'classement Debutant : score Debutant');
  ok(L3.rows.length === 1 && L3.rows[0].score === r3.score, 'classement Expert : score Expert');
  ok(L0.rows[0].score === Math.max(r1.score, r3.score), 'tous paliers : meilleur score');
  const rb = await play(b, 3, 2);
  L3 = await lb(a, 3); L1 = await lb(a, 1);
  ok(L3.rows.length === 2 && L1.rows.length === 1, 'lv2 n\'apparait que dans le classement Expert');
  const me = await a.call('GET', '/api/me');
  ok(me.stats.classic.levels[1].best === r1.score && me.stats.classic.levels[3].best === r3.score && !me.stats.classic.levels[2], 'records par palier dans le profil');
  const ov = await a.call('GET', '/api/overview?level=1');
  ok(ov.level === 1 && ov.modes.classic.record.score === r1.score, 'accueil : record du palier choisi');
  ok((await lb(a, 9)).level === 0, 'palier invalide : tous paliers');
  // Succes Cheh : une seule erreur sur toute la partie Debutant
  const pool = (await a.call('GET', '/api/meta')).levels;
  const rc = await play(b, 1, 0, 2);
  ok(rc.correct === rc.answered - 1 && rc.completed, `partie finie avec une seule erreur (${rc.correct}/${rc.answered})`);
  ok(rc.unlocked.some(x => x.code === 'almost' && x.name === 'Cheh'), 'succes Cheh debloque');
  ok(!r1.unlocked.some(x => x.code === 'almost'), 'pas de Cheh sur une partie ratee');
  const codes = (await a.call('GET', '/api/meta')).achievements.map(x => x.code);
  ok(['score_10k', 'score_20k', 'almost'].every(c => codes.includes(c)) && codes.length === 24, '24 succes dont les 3 derniers ajoutes');
}
