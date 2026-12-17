/* Outils partages par les scenarios : verifications et sessions de joueurs connectes a l'API. */

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/* Une verification affichee sur une ligne ; le resultat est compte pour le resume final. */
export function checker(log = console.log) {
  const state = { passed: 0, failed: 0, failures: [] };
  const ok = (cond, label) => {
    if (cond) state.passed++;
    else { state.failed++; state.failures.push(label); }
    log(`${cond ? '  ok  ' : '  ECHEC'} ${label}`);
  };
  return { ok, state };
}

/* Session d'un joueur : appels a l'API avec son cookie et ecoute du flux d'evenements. */
export function sessions(base) {
  const H = { 'content-type': 'application/json', origin: base };
  const streams = [];

  async function session(username, password) {
    const r = await fetch(base + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ username, password }) });
    const cookie = r.headers.get('set-cookie')?.split(';')[0];
    const call = async (method, path, body) => {
      const res = await fetch(base + path, { method, headers: { ...H, cookie }, body: body ? JSON.stringify(body) : undefined });
      const json = await res.json().catch(() => ({}));
      json._status = res.status;
      return json;
    };
    const events = [];
    const waiters = [];
    const listen = async () => {
      const ctrl = new AbortController();
      streams.push(ctrl);
      const res = await fetch(base + '/api/events', { headers: { cookie, accept: 'text/event-stream' }, signal: ctrl.signal });
      const dec = new TextDecoder();
      let buf = '';
      (async () => {
        for await (const chunk of res.body) {
          buf += dec.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const type = /event: (.*)/.exec(block)?.[1];
            const data = /data: (.*)/.exec(block)?.[1];
            if (!type) continue;
            const ev = { type, data: data ? JSON.parse(data) : {} };
            events.push(ev);
            for (const w of [...waiters]) if (w.type === type) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev.data); }
          }
        }
      })().catch(() => {});
    };
    /* Attend un evenement d'un type donne, en reprenant d'abord ceux deja recus et non consommes */
    const wait = (type, ms = 8000) => {
      const got = events.find(e => e.type === type && !e.used);
      if (got) { got.used = true; return Promise.resolve(got.data); }
      return new Promise((resolve, reject) => {
        const w = { type, resolve: d => { const e = events.find(x => x.data === d); if (e) e.used = true; resolve(d); } };
        waiters.push(w);
        setTimeout(() => reject(new Error(`${username} : aucun evenement ${type}`)), ms);
      });
    };
    return { username, cookie, call, listen, wait, events };
  }

  /* Ferme les flux d'evenements ouverts, pour terminer proprement un scenario */
  const closeAll = () => { for (const c of streams.splice(0)) c.abort(); };

  return { session, closeAll, headers: H };
}
