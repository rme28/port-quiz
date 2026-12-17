'use strict';

/* Port Quiz : serveur HTTP, sans dependance externe. Le code metier est dans src/. */

const http = require('node:http');

const { PORT, DATA_DIR } = require('./src/config');
const { HttpError } = require('./src/errors');
const { db, q } = require('./src/db');
const { currentUser, attempts } = require('./src/accounts');
const { listeners, presenceChanged } = require('./src/realtime');
const { backfillAll } = require('./src/achievements');
const { games } = require('./src/game/store');
const { dropGame } = require('./src/game/engine');
const { send } = require('./src/http');
const { serveStatic } = require('./src/static');
const { startBackups } = require('./src/backups');
const routes = require('./src/routes');

/* Menage regulier : parties abandonnees, compteurs de tentatives expires, sessions perimees */

setInterval(() => {
  const now = Date.now();
  for (const g of [...games.values()]) if (now - g.touchedAt > 30 * 60e3) dropGame(g);
  for (const [k, e] of attempts) if (e.reset < now) attempts.delete(k);
  q.purgeSessions.run(now);
}, 60e3).unref();

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }

  if (url.pathname === '/api/events' && req.method === 'GET') {
    const u = currentUser(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    listeners.set(res, u ? u.id : null);
    presenceChanged();
    req.on('close', () => { listeners.delete(res); presenceChanged(); });
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return send(res, 404, { error: 'Route inconnue' });
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      try {
        if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Origine refusée' });
      } catch { return send(res, 403, { error: 'Origine refusée' }); }
    }
    try {
      const body = await handler(req, res, url);
      /* Une route qui envoie un fichier a deja repondu elle-meme */
      if (res.headersSent) return;
      return send(res, 200, body);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Erreur interne' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, url);
});

/* Au demarrage : les succes ajoutes depuis la derniere version reviennent a ceux qui les meritent deja */
try {
  const n = backfillAll();
  if (n) console.log(`Succès rattrapés pour ${n} joueur${n > 1 ? 's' : ''}`);
} catch (e) { console.error('Rattrapage des succès impossible :', e.message); }

startBackups();

server.listen(PORT, () => {
  console.log(`Port Quiz en écoute sur le port ${PORT} (données : ${DATA_DIR})`);
});

function shutdown() {
  for (const res of listeners.keys()) res.end();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
