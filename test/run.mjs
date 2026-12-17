/* Lanceur des scenarios de non-regression.
   Chaque scenario recoit un serveur neuf : port libre, base temporaire, mot de passe root tire au hasard.
   Usage : npm test              tous les scenarios
           npm test -- groupes   seulement ceux dont le nom contient "groupes" */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checker, sessions, sleep } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUITES = path.join(ROOT, 'test', 'suites');
const SUITE_TIMEOUT = 240e3;

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

/* Serveur de test : demarre, attend /healthz, se coupe et se relance sur la meme base */
function testServer(dataDir, rootPassword) {
  let child = null;
  let port = 0;
  const logFile = path.join(dataDir, 'server.log');

  async function start() {
    port = await freePort();
    const log = fs.openSync(logFile, 'a');
    child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: 'test', PORT: String(port), DATA_DIR: dataDir, ROOT_PASSWORD: rootPassword },
      stdio: ['ignore', log, log],
    });
    const deadline = Date.now() + 15e3;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('le serveur s\'est arrete au demarrage');
      try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return `http://localhost:${port}`; } catch { /* pas encore pret */ }
      await sleep(100);
    }
    throw new Error('le serveur ne repond pas');
  }

  async function stop() {
    if (!child || child.exitCode !== null) return;
    const done = new Promise(r => child.once('exit', r));
    child.kill();
    await done;
  }

  const tail = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').slice(-15).join('\n') : '');
  return { start, stop, tail };
}

async function runSuite(file) {
  const name = path.basename(file, '.test.mjs');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `port-quiz-${name}-`));
  const rootPassword = crypto.randomBytes(12).toString('hex');
  const server = testServer(dataDir, rootPassword);
  const { ok, state } = checker();
  const started = Date.now();
  console.log(`\n${name}`);
  let crash = null;
  let client = null;
  try {
    const mod = await import(pathToFileURL(file).href);
    let base = await server.start();
    client = sessions(base);
    const ctx = {
      ok, sleep, rootPassword, dataDir,
      get base() { return base; },
      get headers() { return client.headers; },
      session: (...a) => client.session(...a),
      /* Coupe le serveur, laisse le scenario modifier la base a froid, puis le relance */
      restart: async (whileStopped) => {
        client.closeAll();
        await server.stop();
        if (whileStopped) await whileStopped(dataDir);
        base = await server.start();
        client = sessions(base);
      },
    };
    let timer;
    await Promise.race([
      mod.default(ctx),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('delai depasse')), SUITE_TIMEOUT); }),
    ]).finally(() => clearTimeout(timer));
  } catch (e) {
    crash = e;
  } finally {
    client?.closeAll();
    await server.stop();
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (crash) {
    console.log(`  ERREUR ${crash.stack || crash}`);
    console.log(server.tail().replace(/^/gm, '  | '));
  } else {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  return { name, ...state, crash, secs };
}

const filters = process.argv.slice(2);
const files = fs.readdirSync(SUITES)
  .filter(f => f.endsWith('.test.mjs'))
  .filter(f => !filters.length || filters.some(x => f.includes(x)))
  .sort()
  .map(f => path.join(SUITES, f));
if (!files.length) { console.error('Aucun scenario ne correspond.'); process.exit(1); }

const results = [];
for (const f of files) results.push(await runSuite(f));

console.log('\nResume');
for (const r of results) {
  const status = r.crash ? 'ERREUR' : r.failed ? 'ECHEC ' : 'ok    ';
  console.log(`  ${status} ${r.name.padEnd(22)} ${String(r.passed).padStart(3)} reussies, ${r.failed} en echec (${r.secs} s)`);
}
const bad = results.filter(r => r.crash || r.failed);
const total = results.reduce((n, r) => n + r.passed, 0);
console.log(bad.length ? `\n${bad.length} scenario(s) en echec.` : `\nTout est vert : ${total} verifications.`);
process.exit(bad.length ? 1 : 0);
