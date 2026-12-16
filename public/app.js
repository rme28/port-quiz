'use strict';

/* =================================================================== */
/* Outils                                                               */
/* =================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $('#app');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt = n => Number(n || 0).toLocaleString('fr-FR');
const pad = (n, l) => String(n).padStart(l, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function ago(ts) {
  const d = Math.floor((Date.now() - ts) / 86400e3);
  if (d <= 0) return "aujourd'hui";
  if (d === 1) return 'hier';
  if (d < 30) return `il y a ${d} j`;
  return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${pad(s % 60, 2)}`;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* reponse vide */ }
  if (!res.ok) {
    const err = new Error(data.error || 'Erreur réseau');
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; }, 2800);
  setTimeout(() => t.remove(), 3200);
}

function avatar(user, size) {
  const glyph = window.AVATARS[user.avatar] || window.AVATARS.anchor;
  const s = size ? `--s:${size}px;` : '';
  return `<span class="avatar" style="--c:${esc(user.color)};${s}"><svg viewBox="0 0 24 24">${glyph}</svg></span>`;
}

function countUp(el, from, to, dur = 600) {
  if (reducedMotion || from === to || dur <= 0) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const ICONS = {
  soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M16 10l5 5M21 10l-5 5"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9.5 16.5L5 12l4.5-4.5M5 12h10"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8 7.5h8M8 11h5"/></svg>',
  wrench: '<svg viewBox="0 0 24 24"><path d="M14.5 6.5a4.5 4.5 0 0 0 5.8 5.8l-8.8 8.8a2.3 2.3 0 0 1-3.3-3.3l8.8-8.8a4.5 4.5 0 0 1 5.8-5.8l-3 3 .6 2.1 2.1.6z"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>',
};

/* =================================================================== */
/* Son (synthese WebAudio, aucun fichier a charger)                     */
/* =================================================================== */

const Sound = {
  ctx: null,
  on: localStorage.getItem('pq_sound') !== 'off',
  toggle() {
    this.on = !this.on;
    localStorage.setItem('pq_sound', this.on ? 'on' : 'off');
    return this.on;
  },
  tone(freq, dur, { type = 'square', vol = 0.05, when = 0, to = null } = {}) {
    if (!this.on) return;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch { /* audio indisponible */ }
  },
  key() { this.tone(1500, 0.03, { vol: 0.015 }); },
  tick() { this.tone(2400, 0.012, { vol: 0.012 }); },
  good(combo) {
    const base = 520 * Math.pow(1.06, Math.min(combo, 12));
    this.tone(base, 0.09, { type: 'triangle', vol: 0.08 });
    this.tone(base * 1.5, 0.14, { type: 'triangle', vol: 0.08, when: 0.07 });
  },
  bad() { this.tone(200, 0.32, { type: 'sawtooth', vol: 0.05, to: 70 }); },
  hint() { this.tone(880, 0.08, { type: 'sine', vol: 0.06 }); this.tone(660, 0.1, { type: 'sine', vol: 0.05, when: 0.08 }); },
  end(win) {
    const notes = win ? [523, 659, 784, 1047, 1319] : [440, 392, 330];
    notes.forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', vol: 0.07, when: i * 0.1 }));
  },
};

/* =================================================================== */
/* Etat global                                                          */
/* =================================================================== */

const MODES = {
  classic: { code: 'CLS-03', name: 'Classique', short: 'Classique', desc: 'Trois vies, tous les ports y passent. Chaque vie restante rapporte 250 pts.' },
  sudden: { code: 'SDN-01', name: 'Mort subite', short: 'Mort subite', desc: 'Une seule vie. La moindre erreur coule le navire.' },
  chrono: { code: 'CHR-120', name: 'Chrono', short: 'Chrono', desc: 'Deux minutes pour en enchaîner un maximum. Une erreur coûte 5 s.' },
};

const S = {
  user: null,
  stats: {},
  overview: null,
  board: { mode: 'classic', period: 'week' },
  boardTimer: null,
  game: null,
  ports: null,
};

let keyHandler = null;
function onKeys(fn) { keyHandler = fn; }
document.addEventListener('keydown', e => {
  if ($('.modal-bg')) {
    if (e.key === 'Escape') closeModal();
    return;
  }
  if (keyHandler) keyHandler(e);
});

function mount(html, after) {
  clearInterval(S.boardTimer);
  onKeys(null);
  const swap = () => {
    app.innerHTML = `<div class="screen">${html}</div>`;
    window.scrollTo(0, 0);
    if (after) after(app.firstElementChild);
  };
  const cur = app.firstElementChild;
  if (cur && !reducedMotion) {
    cur.classList.add('leaving');
    setTimeout(swap, 180);
  } else swap();
}

function topbar() {
  const u = S.user;
  return `
  <header class="topbar wrap">
    <a class="logo" href="#/" data-go="lobby">
      <span class="logo-box"></span>
      <span class="logo-word">PORT<b>/</b>QUIZ</span>
      <span class="logo-tag">TCP · UDP</span>
    </a>
    <div class="topbar-right">
      <button class="icon-btn" data-act="sound" title="Son">${Sound.on ? ICONS.soundOn : ICONS.soundOff}</button>
      <button class="me-chip" data-act="profile" title="Mon profil">${avatar(u)}<span>${esc(u.username)}</span></button>
      <button class="icon-btn" data-act="logout" title="Se déconnecter">${ICONS.logout}</button>
    </div>
  </header>`;
}

function bindTopbar(root) {
  $('[data-go="lobby"]', root)?.addEventListener('click', e => { e.preventDefault(); showLobby(); });
  $('[data-act="sound"]', root)?.addEventListener('click', e => {
    e.currentTarget.innerHTML = Sound.toggle() ? ICONS.soundOn : ICONS.soundOff;
    Sound.hint();
  });
  $('[data-act="profile"]', root)?.addEventListener('click', openProfile);
  $('[data-act="logout"]', root)?.addEventListener('click', async () => {
    await api('POST', '/api/logout').catch(() => {});
    S.user = null;
    showAuth();
  });
}

/* =================================================================== */
/* Choix avatar / couleur (inscription + profil)                        */
/* =================================================================== */

function lookPicker(state, nameFn) {
  const names = Object.keys(window.AVATARS);
  return `
    <div class="look">
      <span data-preview>${avatar(state)}</span>
      <div>
        <div class="eyebrow">Aperçu</div>
        <div class="look-name" data-preview-name>${esc(nameFn())}</div>
      </div>
    </div>
    <div class="field"><label>Avatar</label></div>
    <div class="picker" style="--c:${esc(state.color)}">
      ${names.map(n => `<button type="button" class="pick-avatar${n === state.avatar ? ' on' : ''}" data-avatar="${n}" title="${n}"><svg viewBox="0 0 24 24">${window.AVATARS[n]}</svg></button>`).join('')}
    </div>
    <div class="field"><label>Couleur</label></div>
    <div class="swatches">
      ${window.COLORS.map(c => `<button type="button" class="swatch${c === state.color ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join('')}
    </div>`;
}

function bindLookPicker(root, state, nameFn) {
  const refresh = () => {
    $('[data-preview]', root).innerHTML = avatar(state);
    $('[data-preview-name]', root).textContent = nameFn();
    $('.picker', root).style.setProperty('--c', state.color);
  };
  $$('[data-avatar]', root).forEach(b => b.addEventListener('click', () => {
    $$('[data-avatar]', root).forEach(x => x.classList.toggle('on', x === b));
    state.avatar = b.dataset.avatar;
    Sound.key();
    refresh();
  }));
  $$('[data-color]', root).forEach(b => b.addEventListener('click', () => {
    $$('[data-color]', root).forEach(x => x.classList.toggle('on', x === b));
    state.color = b.dataset.color;
    Sound.key();
    refresh();
  }));
  return refresh;
}

/* =================================================================== */
/* Connexion / inscription                                              */
/* =================================================================== */

async function showAuth(tab = 'login') {
  let ov = S.overview;
  if (!ov) { try { ov = S.overview = await api('GET', '/api/overview'); } catch { ov = null; } }
  const look = {
    avatar: Object.keys(window.AVATARS)[Math.floor(Math.random() * 20)],
    color: window.COLORS[Math.floor(Math.random() * window.COLORS.length)],
  };

  mount(`
  <div class="auth">
    <section class="auth-hero">
      <a class="logo"><span class="logo-box"></span><span class="logo-word">PORT<b>/</b>QUIZ</span><span class="logo-tag">TCP · UDP</span></a>
      <div>
        <h1>Connais-tu<br>tes <em>ports</em><br>par cœur ?</h1>
        <p>22, 53, 443, 3389... Réponds vite, enchaîne les combos et inscris ton pseudo en haut du tableau. Le score à battre t'attend.</p>
        <div class="stack">
          <div class="crate" style="--c:var(--rust);width:120px">:22</div>
          <div class="crate" style="--c:var(--steel);width:170px;height:70px">:443</div>
          <div class="crate" style="--c:var(--crimson);width:100px">:53</div>
          <div class="crate" style="--c:#4b6b3a;width:150px;height:62px">:3389</div>
        </div>
      </div>
      <div class="auth-foot">
        <div><b>${fmt(ov?.players)}</b>joueurs</div>
        <div><b>${fmt(ov?.games)}</b>parties</div>
        <div><b>${fmt(ov?.ports)}</b>ports à connaître</div>
      </div>
    </section>
    <section class="auth-panel">
      <div class="auth-card">
        <div class="tabs">
          <button class="tab" data-tab="login">Connexion</button>
          <button class="tab" data-tab="register">Créer un compte</button>
        </div>
        <form id="auth-form" autocomplete="on" novalidate>
          <div class="field">
            <label for="f-user">Pseudo</label>
            <input class="input" id="f-user" name="username" autocomplete="username" maxlength="16" required>
          </div>
          <div class="field">
            <label for="f-pass">Mot de passe</label>
            <input class="input" id="f-pass" name="password" type="password" maxlength="128" required>
          </div>
          <div data-register></div>
          <div class="form-error" data-error></div>
          <button class="btn block" type="submit" data-submit></button>
        </form>
      </div>
    </section>
  </div>`, root => {
    const form = $('#auth-form', root);
    const user = $('#f-user', root);
    const pass = $('#f-pass', root);
    const err = $('[data-error]', root);
    let mode = tab;

    const setTab = m => {
      mode = m;
      err.textContent = '';
      $$('.tab', root).forEach(t => t.classList.toggle('on', t.dataset.tab === m));
      pass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
      $('[data-submit]', root).innerHTML = m === 'login' ? `Embarquer ${ICONS.arrow.replace('<svg', '<svg width="18" height="18"')}` : 'Créer mon compte';
      const reg = $('[data-register]', root);
      if (m === 'register') {
        reg.innerHTML = lookPicker(look, () => user.value.trim() || 'Ton pseudo');
        const refresh = bindLookPicker(reg, look, () => user.value.trim() || 'Ton pseudo');
        user.oninput = refresh;
      } else {
        reg.innerHTML = '';
        user.oninput = null;
      }
      user.focus();
    };
    $$('.tab', root).forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)));
    setTab(mode);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = '';
      const btn = $('[data-submit]', root);
      btn.disabled = true;
      try {
        const body = { username: user.value.trim(), password: pass.value };
        if (mode === 'register') Object.assign(body, look);
        const r = await api('POST', mode === 'login' ? '/api/login' : '/api/register', body);
        S.user = r.user;
        S.stats = r.stats || {};
        Sound.end(true);
        showLobby();
      } catch (ex) {
        err.textContent = ex.message;
        Sound.bad();
        btn.disabled = false;
      }
    });
  });
}

/* =================================================================== */
/* Lobby                                                                */
/* =================================================================== */

function flapBoard(el, len) {
  el.innerHTML = Array.from({ length: len }, (_, i) =>
    (i === len - 3 ? '<span class="flap gap"></span>' : '') + '<span class="flap"><span>-</span></span>').join('');
  const cells = $$('.flap:not(.gap) span', el);
  let gen = 0;
  return text => {
    const run = ++gen;
    const chars = text.padStart(len, ' ').slice(-len).split('');
    cells.forEach((c, i) => {
      const target = chars[i] === ' ' ? '0' : chars[i];
      if (c.textContent === target) return;
      const spins = reducedMotion ? 0 : 3 + i * 2;
      let k = 0;
      const step = () => {
        if (run !== gen) return;
        const parent = c.parentElement;
        parent.classList.remove('flip');
        void parent.offsetWidth;
        parent.classList.add('flip');
        if (k >= spins) { c.textContent = target; return; }
        c.textContent = String(Math.floor(Math.random() * 10));
        if (i === len - 1) Sound.tick();
        k += 1;
        setTimeout(step, 55);
      };
      step();
    });
  };
}

function modeCard(m) {
  const meta = MODES[m];
  const rec = S.overview?.modes?.[m]?.record;
  const mine = S.stats?.[m]?.best;
  return `
  <button class="mode ${m}" data-mode="${m}">
    <div class="mode-in">
      <div class="mode-code">${meta.code}</div>
      <h3>${meta.name}</h3>
      <p>${meta.desc}</p>
      <div class="mode-plate" style="margin-top:18px">
        <div><span>Record</span><b>${rec ? `${fmt(rec.score)} · ${esc(rec.username)}` : 'à prendre'}</b></div>
        <div><span>Ton meilleur</span><b>${mine != null ? fmt(mine) : '-'}</b></div>
      </div>
      <div class="mode-go">Jouer ${ICONS.arrow}</div>
    </div>
  </button>`;
}

async function showLobby() {
  try {
    const [ov, me] = await Promise.all([api('GET', '/api/overview'), api('GET', '/api/me')]);
    S.overview = ov;
    if (!me.user) return showAuth();
    S.user = me.user;
    S.stats = me.stats;
  } catch (e) {
    if (e.status === 401) return showAuth();
    toast('Serveur injoignable', true);
  }
  if (location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');

  mount(`
  ${topbar()}
  <main class="wrap lobby">
    <div>
      <section class="board">
        <div class="board-head">
          <span class="eyebrow" data-board-title>Score à battre</span>
          <span class="board-dots"><i></i><i></i><i></i></span>
        </div>
        <div class="board-body">
          <div class="flaps" data-flaps></div>
          <div class="holder" data-holder></div>
        </div>
      </section>
      <div class="modes">${Object.keys(MODES).map(modeCard).join('')}</div>
      <div class="shortcuts">
        <button class="tile" data-act="sheet">${ICONS.book}<span><b>Fiche de révision</b><small>${fmt(S.overview?.ports)} ports, classés par plage</small></span></button>
        ${S.user.admin ? `<button class="tile" data-act="admin">${ICONS.wrench}<span><b>Gérer les ports</b><small>Ajouter, modifier, supprimer</small></span></button>` : ''}
      </div>
      <div class="stats-strip">
        <span><b>${fmt(S.overview?.players)}</b> joueurs</span>
        <span><b>${fmt(S.overview?.games)}</b> parties jouées</span>
      </div>
    </div>
    <aside class="panel ranking">
      <div class="ranking-head">
        <span class="eyebrow">Tableau des scores</span>
        <h2 class="display">Classement</h2>
        <div class="seg">${Object.keys(MODES).map(m => `<button data-bmode="${m}">${MODES[m].short}</button>`).join('')}</div>
      </div>
      <div class="period">
        <button class="chip" data-period="week">7 derniers jours</button>
        <button class="chip" data-period="all">Depuis toujours</button>
      </div>
      <ol class="rows" data-rows></ol>
      <div class="ranking-foot" data-me></div>
    </aside>
  </main>`, root => {
    bindTopbar(root);
    $$('[data-mode]', root).forEach(b => b.addEventListener('click', () => startGame(b.dataset.mode)));
    $('[data-act="sheet"]', root).addEventListener('click', showSheet);
    $('[data-act="admin"]', root)?.addEventListener('click', showAdmin);
    $$('[data-bmode]', root).forEach(b => b.addEventListener('click', () => { S.board.mode = b.dataset.bmode; loadBoard(root); }));
    $$('[data-period]', root).forEach(b => b.addEventListener('click', () => { S.board.period = b.dataset.period; loadBoard(root); }));
    loadBoard(root);
    runScoreBoard(root);
    onKeys(e => {
      if (e.target.matches('input')) return;
      const i = ['1', '2', '3'].indexOf(e.key);
      if (i >= 0) startGame(Object.keys(MODES)[i]);
    });
  });
}

function runScoreBoard(root) {
  const setFlaps = flapBoard($('[data-flaps]', root), 6);
  const holder = $('[data-holder]', root);
  const title = $('[data-board-title]', root);
  const dots = $$('.board-dots i', root);
  const keys = Object.keys(MODES);
  let i = 0;
  const show = () => {
    const m = keys[i % keys.length];
    const info = S.overview?.modes?.[m] || {};
    const pick = info.week || info.record;
    dots.forEach((d, j) => d.classList.toggle('on', j === i % keys.length));
    title.textContent = `Score à battre · ${MODES[m].name} · ${info.week ? 'cette semaine' : 'record absolu'}`;
    setFlaps(pick ? pad(pick.score, 6) : '000000');
    holder.style.opacity = '0';
    setTimeout(() => {
      holder.innerHTML = pick
        ? `${avatar(pick)}<div><b>${esc(pick.username)}</b><small>${ago(pick.created_at)}</small></div>`
        : `<div><b>Personne pour l'instant</b><small>La place est libre</small></div>`;
      holder.style.transition = 'opacity .3s';
      holder.style.opacity = '1';
    }, 250);
    i += 1;
  };
  show();
  S.boardTimer = setInterval(show, 6500);
}

async function loadBoard(root) {
  const { mode, period } = S.board;
  $$('[data-bmode]', root).forEach(b => b.classList.toggle('on', b.dataset.bmode === mode));
  $$('[data-period]', root).forEach(b => b.classList.toggle('on', b.dataset.period === period));
  const list = $('[data-rows]', root);
  try {
    const r = await api('GET', `/api/leaderboard?mode=${mode}&period=${period}`);
    if (S.board.mode !== mode || S.board.period !== period) return;
    list.innerHTML = r.rows.length
      ? r.rows.map((row, i) => `
        <li class="row${row.username === S.user.username ? ' me' : ''}" style="animation-delay:${i * 25}ms">
          <span class="row-rank">${pad(i + 1, 2)}</span>
          ${avatar(row)}
          <span class="row-name">${esc(row.username)}<small>${row.games} partie${row.games > 1 ? 's' : ''}</small></span>
          <span class="row-score">${fmt(row.score)}</span>
        </li>`).join('')
      : `<li class="empty">Aucun score ${period === 'week' ? 'cette semaine' : 'pour le moment'}.<br>Sois le premier.</li>`;
    $('[data-me]', root).innerHTML = r.me
      ? `<span>Ta position</span><span><b>#${r.me.rank}</b> · ${fmt(r.me.score)} pts</span>`
      : `<span>Pas encore classé ici</span><span>${MODES[mode].short}</span>`;
  } catch {
    list.innerHTML = '<li class="empty">Classement indisponible</li>';
  }
}

/* =================================================================== */
/* Profil                                                               */
/* =================================================================== */

function modal(html, bind) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal panel" role="dialog" aria-modal="true">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg) closeModal(); });
  document.body.append(bg);
  $$('[data-close]', bg).forEach(b => b.addEventListener('click', closeModal));
  if (bind) bind(bg);
  return bg;
}
function closeModal() { $('.modal-bg')?.remove(); }

function confirmBox(text, ok = 'Confirmer') {
  return new Promise(resolve => {
    modal(`
      <div class="modal-head"><h2 class="display">Confirmation</h2></div>
      <p style="margin:0 0 22px">${esc(text)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end">
        <button class="btn ghost small" data-no>Annuler</button>
        <button class="btn small" data-yes>${esc(ok)}</button>
      </div>`, bg => {
      const done = v => { closeModal(); resolve(v); };
      $('[data-no]', bg).onclick = () => done(false);
      $('[data-yes]', bg).onclick = () => done(true);
      $('[data-yes]', bg).focus();
      const obs = new MutationObserver(() => { if (!bg.isConnected) { obs.disconnect(); resolve(false); } });
      obs.observe(document.body, { childList: true });
    });
  });
}

function openProfile() {
  const look = { avatar: S.user.avatar, color: S.user.color };
  const st = S.stats || {};
  const total = Object.values(st).reduce((a, r) => a + r.games, 0);
  const correct = Object.values(st).reduce((a, r) => a + (r.correct || 0), 0);
  const answered = Object.values(st).reduce((a, r) => a + (r.total || 0), 0);
  modal(`
    <div class="modal-head">
      <h2 class="display">Mon profil</h2>
      <button class="icon-btn" data-close>${ICONS.close}</button>
    </div>
    <div class="my-stats">
      <div><b>${fmt(total)}</b><span>Parties</span></div>
      <div><b>${answered ? Math.round((correct / answered) * 100) + ' %' : '-'}</b><span>Précision</span></div>
      <div><b>${fmt(correct)}</b><span>Bonnes rép.</span></div>
      ${Object.keys(MODES).map(m => `<div><b>${st[m] ? fmt(st[m].best) : '-'}</b><span>${MODES[m].short}</span></div>`).join('')}
    </div>
    ${lookPicker(look, () => S.user.username)}
    <button class="btn block" data-save>Enregistrer</button>
  `, bg => {
    bindLookPicker(bg, look, () => S.user.username);
    $('[data-save]', bg).addEventListener('click', async () => {
      try {
        const r = await api('PATCH', '/api/me', look);
        S.user = r.user;
        closeModal();
        toast('Profil mis à jour');
        showLobby();
      } catch (e) { toast(e.message, true); }
    });
  });
}

/* =================================================================== */
/* Partie                                                               */
/* =================================================================== */

async function startGame(mode) {
  let r;
  try { r = await api('POST', '/api/game/start', { mode }); }
  catch (e) { if (e.status === 401) return showAuth(); return toast(e.message, true); }
  S.game = {
    id: r.gameId,
    mode,
    q: r.question,
    state: r.state,
    track: [],
    busy: false,
    hinted: false,
    deadline: r.state.remainingMs != null ? performance.now() + r.state.remainingMs : 0,
    timer: null,
  };
  renderGame();
}

function renderGame() {
  const G = S.game;
  const meta = MODES[G.mode];
  const chrono = G.mode === 'chrono';
  mount(`
  <div class="game">
    ${chrono ? '<div class="timebar" data-timebar><i></i></div>' : ''}
    <div class="wrap" style="width:100%">
      <div class="hud">
        <div class="hud-left">
          <button class="btn ghost small" data-quit>${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Quitter <span class="kbd">Échap</span></button>
          <span class="hud-mode">${meta.name}</span>
        </div>
        <div class="hud-score"><span class="eyebrow">Score</span><b data-score>0</b></div>
        <div class="hud-right">
          <div class="combo" data-combo><b>x1.00</b><small>combo 0</small></div>
          ${chrono ? '<div class="clock" data-clock>2:00</div>' : `<div class="lamps" data-lamps>${'<i class="lamp"></i>'.repeat(G.state.lives)}</div>`}
        </div>
      </div>
      ${chrono ? '' : `<div class="track" data-track>${'<i></i>'.repeat(G.state.total)}</div>`}
      <div class="track-label"><span data-progress></span><span data-correct></span></div>
    </div>
    <div class="stage wrap"><div class="card" data-card></div></div>
  </div>`, root => {
    $('[data-quit]', root).addEventListener('click', quitGame);
    renderQuestion();
    updateHud(false);
    if (chrono) {
      G.timer = setInterval(tickClock, 100);
      tickClock();
    }
    onKeys(gameKeys);
  });
}

function tickClock() {
  const G = S.game;
  if (!G || G.mode !== 'chrono') return;
  const left = G.deadline - performance.now();
  const c = $('[data-clock]');
  const bar = $('[data-timebar]');
  if (!c) return;
  c.textContent = clock(left);
  c.classList.toggle('low', left < 15e3);
  bar.classList.toggle('low', left < 15e3);
  $('i', bar).style.width = `${Math.max(0, (left / 120e3) * 100)}%`;
  if (left <= 0 && !G.finishing && !G.busy) {
    G.finishing = true;
    clearInterval(G.timer);
    finishChrono();
  }
}

async function finishChrono() {
  const G = S.game;
  G.busy = true;
  for (let attempt = 0; attempt < 3; attempt++) {
    await sleep(attempt ? 1000 : 300);
    if (S.game !== G) return;
    try {
      const r = await api('POST', '/api/game/finish', { gameId: G.id });
      if (S.game === G) showResults(r.result);
      return;
    } catch (e) {
      if (e.status === 404) break;
    }
  }
  if (S.game === G) { toast('Partie introuvable', true); S.game = null; showLobby(); }
}

function updateHud(animate = true) {
  const G = S.game;
  const st = G.state;
  const sc = $('[data-score]');
  if (!sc) return;
  countUp(sc, Number(sc.dataset.v || 0), st.score, animate ? 500 : 0);
  sc.dataset.v = st.score;
  const combo = $('[data-combo]');
  $('b', combo).textContent = `x${st.multiplier.toFixed(2)}`;
  $('small', combo).textContent = `combo ${st.combo}`;
  if (animate && st.combo > 0) { combo.classList.remove('bump'); void combo.offsetWidth; combo.classList.add('bump'); }
  const lamps = $$('[data-lamps] .lamp');
  lamps.forEach((l, i) => { if (i >= st.lives && !l.classList.contains('off')) l.classList.add('off'); });
  const track = $$('[data-track] i');
  track.forEach((t, i) => {
    t.className = G.track[i] || (i === G.track.length ? 'cur' : '');
  });
  $('[data-progress]').textContent = G.mode === 'chrono'
    ? `Question ${G.q?.n || st.answered}`
    : `Question ${Math.min(st.answered + 1, st.total)} / ${st.total}`;
  $('[data-correct]').textContent = `${st.correct} bonne${st.correct > 1 ? 's' : ''} réponse${st.correct > 1 ? 's' : ''}`;
}

function renderQuestion() {
  const G = S.game;
  const q = G.q;
  G.hinted = false;
  const card = $('[data-card]');
  card.className = 'card' + (reducedMotion ? '' : ' enter');
  if (q.kind === 'type') {
    card.innerHTML = `
      <span class="eyebrow">Quel port utilise</span>
      <div class="q-label">${esc(q.label)}</div>
      <form data-form autocomplete="off">
        <input class="answer" data-answer inputmode="numeric" pattern="[0-9]*" maxlength="5" placeholder="_____" aria-label="Numéro de port">
        <div class="hint" data-hint></div>
        <div class="card-actions">
          <button type="button" class="btn ghost small" data-hintbtn>Indice <span class="kbd">H</span></button>
          <button type="submit" class="btn small">Valider <span class="kbd">Entrée</span></button>
        </div>
      </form>
      <div class="verdict" data-verdict></div>`;
    const input = $('[data-answer]', card);
    input.addEventListener('input', () => {
      const clean = input.value.replace(/\D/g, '').slice(0, 5);
      if (clean !== input.value) input.value = clean;
      Sound.key();
    });
    input.addEventListener('keydown', e => {
      if (e.key.toLowerCase() === 'h') { e.preventDefault(); askHint(); }
    });
    $('[data-form]', card).addEventListener('submit', e => {
      e.preventDefault();
      if (input.value) submitAnswer(input.value);
      else input.focus();
    });
    setTimeout(() => input.focus(), 30);
  } else {
    card.innerHTML = `
      <span class="eyebrow">Quel service écoute sur le port</span>
      <div class="q-port">${q.port}</div>
      <div class="options">
        ${q.options.map((o, i) => `<button class="option" data-opt="${i}"><span class="kbd">${i + 1}</span><span>${esc(o)}</span></button>`).join('')}
      </div>
      <div class="hint" data-hint></div>
      <div class="card-actions">
        <button type="button" class="btn ghost small" data-hintbtn>50/50 <span class="kbd">H</span></button>
      </div>
      <div class="verdict" data-verdict></div>`;
    $$('[data-opt]', card).forEach(b => b.addEventListener('click', () => submitAnswer(Number(b.dataset.opt))));
    document.activeElement?.blur();
  }
  $('[data-hintbtn]', card).addEventListener('click', askHint);
}

function gameKeys(e) {
  const G = S.game;
  if (!G) return;
  if (e.key === 'Escape') { e.preventDefault(); quitGame(); return; }
  if (G.busy) return;
  if (G.q.kind === 'pick') {
    const n = Number(e.key);
    if (n >= 1 && n <= 4) { const b = $(`[data-opt="${n - 1}"]`); if (b && !b.classList.contains('gone')) submitAnswer(n - 1); }
    if (e.key.toLowerCase() === 'h') askHint();
  } else {
    const input = $('[data-answer]');
    if (input && document.activeElement !== input && /^\d$/.test(e.key)) input.focus();
    if (e.key.toLowerCase() === 'h' && document.activeElement !== input) askHint();
  }
}

async function askHint() {
  const G = S.game;
  if (!G || G.busy || G.hinted) return;
  G.hinted = true;
  const btn = $('[data-hintbtn]');
  if (btn) btn.disabled = true;
  try {
    const r = await api('POST', '/api/game/hint', { gameId: G.id });
    Sound.hint();
    if (r.hint) $('[data-hint]').textContent = `${r.hint} · points de la question divisés par 2`;
    if (r.remove) {
      r.remove.forEach(i => $(`[data-opt="${i}"]`)?.classList.add('gone'));
      $('[data-hint]').textContent = 'Deux mauvaises réponses retirées · points divisés par 2';
    }
    $('[data-answer]')?.focus();
  } catch (e) { toast(e.message, true); }
}

async function submitAnswer(answer) {
  const G = S.game;
  if (!G || G.busy) return;
  G.busy = true;
  const card = $('[data-card]');
  $$('button, input', card).forEach(el => { el.disabled = true; });
  let r;
  try { r = await api('POST', '/api/game/answer', { gameId: G.id, answer }); }
  catch (e) {
    G.busy = false;
    $$('button, input', card).forEach(el => { el.disabled = false; });
    if (e.status === 404) { toast('Partie expirée', true); return showLobby(); }
    return toast(e.message, true);
  }

  if (r.timeUp) { clearInterval(G.timer); return showResults(r.result); }

  const verdict = $('[data-verdict]', card);
  const scoreBox = $('.hud-score');
  if (r.correct) {
    G.track.push('ok');
    card.classList.add('good');
    Sound.good(r.state.combo);
    verdict.className = 'verdict good';
    verdict.textContent = r.speed >= 80 ? 'Éclair !' : r.speed >= 40 ? 'Rapide' : 'Correct';
    if (G.q.kind === 'pick') $(`[data-opt="${answer}"]`, card).classList.add('right');
    const f = document.createElement('span');
    f.className = 'floater';
    f.textContent = `+${fmt(r.gained)}`;
    scoreBox.append(f);
    setTimeout(() => f.remove(), 1000);
  } else {
    G.track.push('ko');
    card.classList.remove('enter');
    void card.offsetWidth;
    card.classList.add('bad');
    Sound.bad();
    verdict.className = 'verdict bad';
    if (G.q.kind === 'type') {
      verdict.textContent = `Raté, c'était le port ${r.expected.port}`;
    } else {
      $(`[data-opt="${answer}"]`, card)?.classList.add('wrong');
      $(`[data-opt="${r.expected.index}"]`, card)?.classList.add('right');
      verdict.textContent = 'Raté';
    }
    if (r.penaltyMs) {
      const f = document.createElement('span');
      f.className = 'floater neg';
      f.textContent = '-5 s';
      $('[data-clock]').parentElement.style.position = 'relative';
      $('[data-clock]').parentElement.append(f);
      setTimeout(() => f.remove(), 1000);
    }
  }

  G.state = r.state;
  if (G.mode === 'chrono' && r.state.remainingMs != null) G.deadline = performance.now() + r.state.remainingMs;
  updateHud(true);

  const pause = G.mode === 'chrono' ? (r.correct ? 380 : 1100) : (r.correct ? 650 : 1600);
  await sleep(pause);
  if (S.game !== G) return;

  if (r.finished) {
    clearInterval(G.timer);
    return showResults(r.result);
  }
  G.q = r.question;
  G.busy = false;
  renderQuestion();
  updateHud(false);
}

async function quitGame() {
  const G = S.game;
  if (!G) return;
  const wasBusy = G.busy;
  G.busy = true;
  const ok = await confirmBox('Abandonner la partie ? Le score ne sera pas enregistré.', 'Abandonner');
  if (S.game !== G) return;
  if (!ok) { G.busy = wasBusy; $('[data-answer]')?.focus(); return; }
  clearInterval(G.timer);
  S.game = null;
  api('POST', '/api/game/quit', { gameId: G.id }).catch(() => {});
  showLobby();
}

/* =================================================================== */
/* Resultats                                                            */
/* =================================================================== */

function showResults(res) {
  const G = S.game;
  const mode = G ? G.mode : res.mode;
  S.game = null;
  const acc = res.answered ? Math.round((res.correct / res.answered) * 100) : 0;
  let stamp = '<span class="stamp grey">Partie terminée</span>';
  if (res.worldRecord) stamp = '<span class="stamp gold">Nouveau record absolu</span>';
  else if (res.personalBest && res.score > 0) stamp = '<span class="stamp green">Record personnel</span>';
  Sound.end(res.worldRecord || res.personalBest);

  const mistakes = res.mistakes.map(m => `
    <li>
      <b>${m.port}</b>
      <span>${esc(m.label)}</span>
      <small>${m.kind === 'type' ? `ta réponse : ${esc(m.given || 'vide')}` : `choisi : ${esc(m.given)}`}</small>
    </li>`).join('');

  mount(`
  ${topbar()}
  <section class="results">
    ${stamp}
    <div class="final" data-final>0</div>
    <div class="final-sub">${MODES[mode].name}${res.livesBonus ? ` · dont ${fmt(res.livesBonus)} pts de bonus vies` : ''}${res.previousBest != null && !res.personalBest ? ` · ton record : ${fmt(res.previousBest)}` : ''}</div>
    <div class="kpis">
      <div class="kpi"><b>${res.correct}/${res.answered}</b><span>Bonnes rép.</span></div>
      <div class="kpi" style="animation-delay:.05s"><b>${acc} %</b><span>Précision</span></div>
      <div class="kpi" style="animation-delay:.1s"><b>${res.bestCombo}</b><span>Meilleur combo</span></div>
      <div class="kpi" style="animation-delay:.15s"><b>${clock(res.durationMs)}</b><span>Durée</span></div>
      <div class="kpi" style="animation-delay:.2s"><b>#${res.rank}</b><span>Classement</span></div>
    </div>
    ${mistakes ? `<div class="review"><h3 class="display">À revoir</h3><ul>${mistakes}</ul></div>` : (res.answered ? '<p class="muted" style="margin-bottom:30px">Aucune erreur. Propre.</p>' : '')}
    <div class="result-actions">
      <button class="btn ghost" data-menu>Menu <span class="kbd">Échap</span></button>
      <button class="btn" data-again>Rejouer <span class="kbd">Entrée</span></button>
    </div>
  </section>`, root => {
    bindTopbar(root);
    countUp($('[data-final]', root), 0, res.score, 1400);
    $('[data-again]', root).addEventListener('click', () => startGame(mode));
    $('[data-menu]', root).addEventListener('click', showLobby);
    onKeys(e => {
      if (e.key === 'Enter') { e.preventDefault(); startGame(mode); }
      if (e.key === 'Escape') showLobby();
    });
    api('GET', '/api/me').then(r => { S.stats = r.stats || S.stats; }).catch(() => {});
  });
}

/* =================================================================== */
/* Fiche de revision                                                    */
/* =================================================================== */

function kindOf(p) {
  if (p < 100) return ['k-low', 'Bien connu'];
  if (p < 1024) return ['k-sys', 'Système'];
  return ['k-reg', 'Enregistré'];
}

async function showSheet() {
  history.replaceState(null, '', '#/fiche');
  try { S.ports = (await api('GET', '/api/ports')).ports; }
  catch (e) { return toast(e.message, true); }
  mount(`
  ${topbar()}
  <main class="wrap">
    <div class="page-head">
      <div>
        <button class="btn ghost small" data-back>${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Retour</button>
        <h1 class="display" style="margin-top:16px">Fiche de révision</h1>
        <div class="legend" style="margin-top:10px"><span class="k-low">Inférieur à 100</span><span class="k-sys">100 à 1023</span><span class="k-reg">1024 et plus</span></div>
      </div>
      <input class="input search" data-search placeholder="Chercher un port ou un service" aria-label="Recherche">
    </div>
    <div class="sheet" data-sheet></div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    const grid = $('[data-sheet]', root);
    const draw = filter => {
      const f = filter.trim().toLowerCase();
      const list = S.ports.filter(p => !f || String(p.port).includes(f) || p.label.toLowerCase().includes(f));
      grid.innerHTML = list.length ? list.map((p, i) => {
        const [k, name] = kindOf(p.port);
        return `<div class="port-card ${k}" style="animation-delay:${Math.min(i, 20) * 15}ms"><b>${p.port}</b><p>${esc(p.label)}</p><span class="tag">${name}</span></div>`;
      }).join('') : '<p class="muted">Aucun résultat.</p>';
    };
    const search = $('[data-search]', root);
    search.addEventListener('input', () => draw(search.value));
    draw('');
    onKeys(e => { if (e.key === 'Escape') showLobby(); });
  });
}

/* =================================================================== */
/* Administration des ports                                             */
/* =================================================================== */

async function showAdmin() {
  if (!S.user?.admin) return showLobby();
  history.replaceState(null, '', '#/admin');
  try { S.ports = (await api('GET', '/api/ports')).ports; }
  catch (e) { return toast(e.message, true); }
  mount(`
  ${topbar()}
  <main class="wrap">
    <div class="page-head">
      <div>
        <button class="btn ghost small" data-back>${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Retour</button>
        <h1 class="display" style="margin-top:16px">Gestion des ports</h1>
      </div>
      <input class="input search" data-search placeholder="Filtrer" aria-label="Filtrer">
    </div>
    <div class="admin">
      <form class="panel" data-form>
        <span class="eyebrow" data-form-title>Nouveau port</span>
        <div class="field" style="margin-top:14px"><label for="a-port">Numéro</label><input class="input mono" id="a-port" inputmode="numeric" maxlength="5" required></div>
        <div class="field"><label for="a-label">Service / description</label><input class="input" id="a-label" maxlength="120" required></div>
        <div style="display:flex;gap:8px">
          <button class="btn small" type="submit" style="flex:1" data-save>Ajouter</button>
          <button class="btn ghost small" type="button" data-cancel hidden>Annuler</button>
        </div>
      </form>
      <div class="panel admin-list" data-list></div>
    </div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    const form = $('[data-form]', root);
    const port = $('#a-port', root);
    const label = $('#a-label', root);
    let editing = null;

    const reset = () => {
      editing = null;
      port.value = ''; label.value = '';
      $('[data-form-title]', root).textContent = 'Nouveau port';
      $('[data-save]', root).textContent = 'Ajouter';
      $('[data-cancel]', root).hidden = true;
    };
    const draw = () => {
      const f = $('[data-search]', root).value.trim().toLowerCase();
      $('[data-list]', root).innerHTML = S.ports
        .filter(p => !f || String(p.port).includes(f) || p.label.toLowerCase().includes(f))
        .map(p => `
          <div class="admin-row">
            <b>${p.port}</b><span>${esc(p.label)}</span>
            <span class="acts">
              <button class="icon-btn" data-edit="${p.port}" title="Modifier">${ICONS.edit}</button>
              <button class="icon-btn" data-del="${p.port}" title="Supprimer">${ICONS.trash}</button>
            </span>
          </div>`).join('');
      $$('[data-edit]', root).forEach(b => b.addEventListener('click', () => {
        const p = S.ports.find(x => x.port === Number(b.dataset.edit));
        editing = p.port;
        port.value = p.port; label.value = p.label;
        $('[data-form-title]', root).textContent = `Modifier le port ${p.port}`;
        $('[data-save]', root).textContent = 'Enregistrer';
        $('[data-cancel]', root).hidden = false;
        label.focus();
      }));
      $$('[data-del]', root).forEach(b => b.addEventListener('click', async () => {
        const p = Number(b.dataset.del);
        if (!(await confirmBox(`Supprimer le port ${p} ?`, 'Supprimer'))) return;
        try { S.ports = (await api('DELETE', '/api/ports', { port: p })).ports; draw(); toast(`Port ${p} supprimé`); }
        catch (e) { toast(e.message, true); }
      }));
    };
    port.addEventListener('input', () => { port.value = port.value.replace(/\D/g, ''); });
    $('[data-search]', root).addEventListener('input', draw);
    $('[data-cancel]', root).addEventListener('click', reset);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const body = { port: Number(port.value), label: label.value };
        if (editing !== null) body.previous = editing;
        else if (S.ports.some(p => p.port === body.port)) return toast(`Le port ${body.port} existe déjà`, true);
        S.ports = (await api('PUT', '/api/ports', body)).ports;
        toast(editing !== null ? 'Port modifié' : 'Port ajouté');
        reset(); draw();
      } catch (ex) { toast(ex.message, true); }
    });
    draw();
  });
}

/* =================================================================== */
/* Fond anime : paquets qui circulent sur la grille                     */
/* =================================================================== */

(function traffic() {
  const cv = $('#traffic');
  if (reducedMotion || !cv.getContext) return;
  const ctx = cv.getContext('2d');
  const GRID = 48;
  const COLORS = ['255,95,31', '242,177,52', '61,139,217', '63,207,142'];
  let w, h, dpr, packets = [];
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const spawn = () => {
    const horiz = Math.random() < 0.5;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const lane = Math.floor(Math.random() * ((horiz ? h : w) / GRID)) * GRID;
    const start = dir > 0 ? -60 : (horiz ? w : h) + 60;
    return { horiz, dir, lane, pos: start, speed: 0.6 + Math.random() * 1.6, color: COLORS[Math.floor(Math.random() * COLORS.length)], len: 30 + Math.random() * 70 };
  };
  resize();
  addEventListener('resize', resize);
  packets = Array.from({ length: 9 }, spawn).map(p => { p.pos = Math.random() * (p.horiz ? w : h); return p; });
  let last = performance.now();
  const frame = t => {
    const dt = Math.min(50, t - last) / 16.7;
    last = t;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < packets.length; i++) {
      const p = packets[i];
      p.pos += p.speed * p.dir * dt;
      const limit = p.horiz ? w : h;
      if (p.pos < -150 || p.pos > limit + 150) { packets[i] = spawn(); continue; }
      const tail = p.pos - p.len * p.dir;
      const g = p.horiz ? ctx.createLinearGradient(tail, 0, p.pos, 0) : ctx.createLinearGradient(0, tail, 0, p.pos);
      g.addColorStop(0, `rgba(${p.color},0)`);
      g.addColorStop(1, `rgba(${p.color},.35)`);
      ctx.fillStyle = g;
      if (p.horiz) ctx.fillRect(Math.min(tail, p.pos), p.lane - 0.5, p.len, 1);
      else ctx.fillRect(p.lane - 0.5, Math.min(tail, p.pos), 1, p.len);
      ctx.fillStyle = `rgba(${p.color},.8)`;
      if (p.horiz) ctx.fillRect(p.pos - 1.5, p.lane - 1.5, 3, 3);
      else ctx.fillRect(p.lane - 1.5, p.pos - 1.5, 3, 3);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();

/* =================================================================== */
/* Demarrage                                                            */
/* =================================================================== */

(async function boot() {
  try {
    const me = await api('GET', '/api/me');
    if (!me.user) return showAuth();
    S.user = me.user;
    S.stats = me.stats;
    if (location.hash === '#/fiche') return showSheet();
    if (location.hash === '#/admin' && me.user.admin) return showAdmin();
    showLobby();
  } catch {
    showAuth();
  }
})();
