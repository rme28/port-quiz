/* Site installable : manifeste, icones, service worker et page hors connexion servis correctement. */
export default async function ({ ok, base }) {
  const get = p => fetch(base + p);

  const html = await (await get('/')).text();
  ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'), 'la page annonce le manifeste');
  ok(html.includes('href="/icons/apple-touch-icon.png"'), 'icone pour l\'ecran d\'accueil iPhone');

  const m = await get('/manifest.webmanifest');
  ok(m.headers.get('content-type').startsWith('application/manifest+json'), 'manifeste servi avec le bon type');
  const manifest = await m.json();
  ok(manifest.display === 'standalone' && manifest.start_url === '/', 'ouverture en plein ecran depuis la page d\'accueil');
  const sizes = manifest.icons.map(i => i.sizes);
  ok(sizes.includes('192x192') && sizes.includes('512x512') && manifest.icons.some(i => i.purpose === 'maskable'), 'icones 192, 512 et adaptable');

  const icons = await Promise.all([...manifest.icons.map(i => i.src), '/icons/apple-touch-icon.png'].map(get));
  ok(icons.every(r => r.status === 200), 'toutes les icones existent');
  const png = Buffer.from(await (await get('/icons/icon-512.png')).arrayBuffer());
  ok(png.readUInt32BE(16) === 512 && png.readUInt32BE(20) === 512, 'icon-512.png fait bien 512 x 512');

  const sw = await get('/sw.js');
  ok(sw.status === 200 && sw.headers.get('cache-control') === 'no-cache', 'service worker relu a chaque visite');
  const code = await sw.text();
  ok(code.includes("startsWith('/api/')"), 'le service worker laisse passer l\'API');

  const off = await get('/offline.html');
  ok(off.status === 200 && (await off.text()).includes('Pas de connexion'), 'page hors connexion disponible');
}
