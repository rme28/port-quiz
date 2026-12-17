'use strict';

/* Fichiers statiques, avec une empreinte de version pour le cache des navigateurs */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { PUBLIC_DIR } = require('./config');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

/* index.html est servi avec une empreinte de ses feuilles de style et scripts, pour forcer la mise a jour du cache.
   La liste vient de index.html lui-meme : un fichier ajoute ou retire y est pris en compte sans autre reglage. */
const INDEX_SRC = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
const ASSET_TAG = /(href|src)="\/([\w/-]+\.(?:css|js))"/g;
const ASSETS = [...INDEX_SRC.matchAll(ASSET_TAG)].map(m => m[2]);
/* Changer ASSET_EPOCH force un nouveau nom de fichier chez tous les visiteurs et dans les caches intermediaires */
const ASSET_EPOCH = 2;
const ASSET_VERSION = crypto.createHash('sha1')
  .update(String(ASSET_EPOCH))
  .update(ASSETS.map(f => fs.readFileSync(path.join(PUBLIC_DIR, f))).join(''))
  .digest('hex').slice(0, 10);
const INDEX_HTML = INDEX_SRC.replace(ASSET_TAG, `$1="/$2?v=${ASSET_VERSION}"`);

function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/' || rel === '/index.html' || !path.extname(rel)) {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : INDEX_HTML);
  }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Introuvable'); }
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      /* Le service worker est relu a chaque visite pour que ses mises a jour arrivent tout de suite.
         Cache longue duree seulement si la version demandee est bien celle de ce serveur. Pendant un deploiement,
         l'ancien conteneur peut recevoir une demande de la nouvelle version : sa reponse ne doit pas etre gardee. */
      'Cache-Control': rel === '/sw.js' ? 'no-cache'
        : !url.searchParams.has('v') ? 'public, max-age=3600'
        : url.searchParams.get('v') === ASSET_VERSION ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

module.exports = {
  serveStatic,
};
