/* Changement de mot de passe et deconnexion des autres appareils. */
export default async function ({ ok, session, rootPassword, base: B, headers: H }) {
  const root = await session('root', rootPassword);
  await root.call('POST', '/api/admin/users', { username: 'st1', password: 'test1234', teamIds: [] });
  const a = await session('st1', 'test1234');
  const b = await session('st1', 'test1234');
  ok((await a.call('GET', '/api/me/sessions')).others === 1, 'un autre appareil connecte');
  ok((await a.call('POST', '/api/me/password', { current: 'mauvais', next: 'nouveau123' }))._status === 401, 'mot de passe actuel faux refuse');
  ok((await a.call('POST', '/api/me/password', { current: 'test1234', next: '123' }))._status === 400, 'nouveau trop court refuse');
  ok((await a.call('POST', '/api/me/password', { current: 'test1234', next: 'test1234' }))._status === 400, 'identique refuse');
  let r = await a.call('POST', '/api/me/password', { current: 'test1234', next: 'nouveau123' });
  ok(r.ok === true, 'mot de passe change');
  ok((await a.call('GET', '/api/me')).user?.username === 'st1', 'cet appareil reste connecte');
  ok((await b.call('GET', '/api/me')).user === null, 'l\'autre appareil est deconnecte');
  const login = await fetch(B + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'st1', password: 'nouveau123' }) });
  ok(login.status === 200, 'connexion avec le nouveau mot de passe');
  const c = await session('st1', 'nouveau123');
  ok((await a.call('GET', '/api/me/sessions')).others >= 1, 'autre appareil de nouveau connecte');
  r = await a.call('POST', '/api/me/logout-others');
  ok(r.closed >= 1 && (await c.call('GET', '/api/me')).user === null, 'deconnexion des autres appareils');
  ok((await root.call('POST', '/api/me/password', { current: rootPassword, next: 'autre12345' }))._status === 403, 'root ne change pas son mot de passe ici');
}
