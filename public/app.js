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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plural = (n, word) => `${fmt(n)} ${word}${n > 1 ? 's' : ''}`;
const dateFr = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

function ago(ts) {
  const d = Math.floor((Date.now() - ts) / 86400e3);
  if (d <= 0) return "aujourd'hui";
  if (d === 1) return 'hier';
  if (d < 30) return `il y a ${d} jours`;
  return `le ${dateFr(ts)}`;
}

function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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

function toast(msg, opts = {}) {
  const t = document.createElement('div');
  t.className = 'toast' + (opts.error ? ' err' : '');
  t.innerHTML = (opts.user ? avatar(opts.user) : '') + `<span>${esc(msg)}</span>`;
  $('#toasts').append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(-8px)'; }, opts.long ? 4200 : 2800);
  setTimeout(() => t.remove(), opts.long ? 4600 : 3200);
}
const toastError = msg => toast(msg, { error: true });

function avatar(user, size) {
  const glyph = window.AVATARS[user.avatar] || window.AVATARS.anchor;
  const s = size ? `--s:${size}px;` : '';
  return `<span class="avatar" style="--c:${esc(user.color)};${s}"><svg viewBox="0 0 24 24">${glyph}</svg></span>`;
}

function protoBadges(p) {
  if (!p) return '';
  const parts = p === 'TCP/UDP' ? ['TCP', 'UDP'] : [p];
  return `<span class="proto">${parts.map(x => `<span class="${x.toLowerCase()}">${x}</span>`).join('')}</span>`;
}
const protoText = p => (p === 'TCP/UDP' ? 'TCP et UDP' : p);

function countUp(el, from, to, dur = 600) {
  if (reducedMotion || from === to || dur <= 0) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = t => {
    const k = Math.min(1, (t - t0) / dur);
    el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const svg = (body, attrs = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"') =>
  `<svg viewBox="0 0 24 24" ${attrs}>${body}</svg>`;

const ICONS = {
  logo: '<svg viewBox="0 0 34 34"><rect width="34" height="34" rx="9" fill="#ff7a1a"/><path d="M8 10h18v11h-4.5v3.5h-9V21H8z" fill="#fff"/><path d="M12 13v3.5M14.5 13v3.5M17 13v3.5M19.5 13v3.5M22 13v3.5" stroke="#ff7a1a" stroke-width="1.5" stroke-linecap="round"/></svg>',
  heart: svg('<path d="M12 21l-1.5-1.3C5.4 15.1 2 12.1 2 8.4 2 5.4 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.4 22 8.4c0 3.7-3.4 6.7-8.5 11.3z"/>', 'fill="currentColor"'),
  flame: svg('<path d="M12 22c-4 0-7-2.9-7-6.8 0-3.6 2.7-5.6 3.7-8.6.4 1.8 1.4 2.9 2.5 3.5.2-3.4 1.7-6.1 4.1-7.6-.3 2.9.8 4.8 2.4 6.7 1.3 1.6 1.8 3.3 1.8 5.6C19.5 19 16.3 22 12 22z"/>', 'fill="currentColor"'),
  stopwatch: svg('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5"/>'),
  trophy: svg('<path d="M7 4h10v5.5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5v1.2A3.3 3.3 0 0 0 7.5 10.5M17 6h2.5v1.2a3.3 3.3 0 0 1-3 3.3M12 14.5V18M8 21h8M9.5 18h5"/>', 'fill="none" stroke="#f5b82e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  star: svg('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', 'fill="#2fae66"'),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', 'fill="none" stroke="#98a2ae" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"'),
  cross: svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  soundOn: svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  soundOff: svg('<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M16 10l5 5M21 10l-5 5"/>'),
  logout: svg('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9.5 16.5L5 12l4.5-4.5M5 12h10"/>'),
  back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  shield: svg('<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  key: svg('<circle cx="8" cy="15.5" r="4"/><path d="M10.9 12.6L20 3.5M16.5 7l2.5 2.5M14 9.5l2 2"/>'),
  eraser: svg('<path d="M3 3l18 18M10.5 5H20v9.5M18 18H6a2 2 0 0 1-2-2V6"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>'),
  ghost: svg('<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.4-1.8L14.3 21 12 19.2 9.7 21l-2.3-1.8z"/><path d="M9.5 10.5h.01M14.5 10.5h.01"/>'),
  users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>'),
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
  tone(freq, dur, { type = 'triangle', vol = 0.06, when = 0, to = null } = {}) {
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
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch { /* audio indisponible */ }
  },
  key() { this.tone(900, 0.03, { type: 'sine', vol: 0.03 }); },
  good(combo) {
    const base = 520 * Math.pow(1.06, Math.min(combo, 12));
    this.tone(base, 0.1, { vol: 0.09 });
    this.tone(base * 1.5, 0.16, { vol: 0.09, when: 0.08 });
  },
  bad() { this.tone(220, 0.3, { type: 'square', vol: 0.04, to: 90 }); },
  hint() { this.tone(880, 0.08, { type: 'sine' }); this.tone(660, 0.1, { type: 'sine', when: 0.08 }); },
  end(win) {
    const notes = win ? [523, 659, 784, 1047, 1319] : [440, 392, 330];
    notes.forEach((f, i) => this.tone(f, 0.2, { vol: 0.08, when: i * 0.1 }));
  },
};

/* =================================================================== */
/* Etat global                                                          */
/* =================================================================== */

const MODES = {
  classic: { name: 'Classique', desc: 'Trois vies, tous les ports y passent. Chaque vie restante rapporte 250 points.' },
  sudden: { name: 'Mort subite', desc: 'Une seule vie. La moindre erreur met fin à la partie.' },
  chrono: { name: 'Chrono', desc: 'Deux minutes pour en enchaîner un maximum. Une erreur coûte 5 secondes.' },
};
const MODE_KEYS = Object.keys(MODES);

const GUEST = { username: 'Invité', avatar: 'ghost', color: '#c8ced6', guest: true };

const S = {
  guest: false,
  user: null,
  stats: {},
  overview: null,
  view: null,
  board: { mode: 'classic', period: 'week' },
  timers: [],
  game: null,
  ports: [],
  events: null,
};

let keyHandler = null;
document.addEventListener('keydown', e => {
  if ($('.modal-bg')) {
    if (e.key === 'Escape') closeModal();
    return;
  }
  if (keyHandler) keyHandler(e);
});

/* Remplace chaque <select class="select"> par une liste deroulante dessinee, le select reste la source de verite */
function enhanceSelects(root) {
  $$('select.select', root).forEach(sel => {
    if (sel.dataset.enhanced) return;
    sel.dataset.enhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'dd' + (sel.classList.contains('small') ? ' small' : '');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.append(sel);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dd-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    if (sel.getAttribute('aria-label')) btn.setAttribute('aria-label', sel.getAttribute('aria-label'));
    if (sel.id) {
      btn.id = sel.id + '-dd';
      const lab = $(`label[for="${sel.id}"]`, root);
      if (lab) lab.htmlFor = btn.id;
    }
    wrap.append(btn);
    const sync = () => { btn.innerHTML = `<span>${esc(sel.selectedOptions[0]?.text || '')}</span>${ICONS.chevron}`; };
    sync();

    let menu = null;
    let active = 0;
    const paint = () => $$('.dd-opt', menu).forEach((o, j) => o.classList.toggle('active', j === active));
    const close = () => {
      if (!menu) return;
      menu.remove();
      menu = null;
      wrap.classList.remove('open');
      document.removeEventListener('mousedown', outside, true);
      document.removeEventListener('keydown', keys, true);
    };
    const choose = i => {
      if (sel.selectedIndex !== i) {
        sel.selectedIndex = i;
        sync();
        sel.dispatchEvent(new Event('change'));
      }
      close();
      btn.focus();
    };
    const outside = e => { if (!wrap.contains(e.target)) close(); };
    const keys = e => {
      const handled = { Escape: 1, ArrowDown: 1, ArrowUp: 1, Enter: 1, ' ': 1, Home: 1, End: 1 };
      if (e.key === 'Tab') return close();
      if (!handled[e.key]) return;
      e.preventDefault();
      e.stopPropagation();
      const n = sel.options.length;
      if (e.key === 'Escape') { close(); btn.focus(); }
      else if (e.key === 'ArrowDown') { active = (active + 1) % n; paint(); }
      else if (e.key === 'ArrowUp') { active = (active - 1 + n) % n; paint(); }
      else if (e.key === 'Home') { active = 0; paint(); }
      else if (e.key === 'End') { active = n - 1; paint(); }
      else choose(active);
    };
    const open = () => {
      active = Math.max(0, sel.selectedIndex);
      menu = document.createElement('div');
      menu.className = 'dd-menu';
      menu.setAttribute('role', 'listbox');
      menu.innerHTML = [...sel.options].map((o, i) =>
        `<button type="button" role="option" class="dd-opt${i === sel.selectedIndex ? ' selected' : ''}" data-i="${i}">${esc(o.text)}${ICONS.tick}</button>`).join('');
      wrap.append(menu);
      wrap.classList.add('open');
      const r = btn.getBoundingClientRect();
      if (innerHeight - r.bottom < menu.offsetHeight + 16 && r.top > menu.offsetHeight + 16) menu.classList.add('up');
      paint();
      $$('.dd-opt', menu).forEach(o => {
        o.addEventListener('click', () => choose(Number(o.dataset.i)));
        o.addEventListener('mousemove', () => { active = Number(o.dataset.i); paint(); });
      });
      document.addEventListener('mousedown', outside, true);
      document.addEventListener('keydown', keys, true);
    };
    btn.addEventListener('click', () => (menu ? close() : open()));
    btn.addEventListener('keydown', e => {
      if (!menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(); }
    });
  });
}

function clearTimers() {
  S.timers.forEach(clearInterval);
  S.timers = [];
}

function mount(view, html, after) {
  clearTimers();
  keyHandler = null;
  hideSheet();
  S.view = view;
  const swap = () => {
    app.innerHTML = `<div class="screen">${html}</div>`;
    window.scrollTo(0, 0);
    if (after) after(app.firstElementChild);
    enhanceSelects(app);
  };
  const cur = app.firstElementChild;
  if (cur && !reducedMotion) {
    cur.classList.add('leaving');
    setTimeout(swap, 150);
  } else swap();
}

function topbar() {
  const u = S.user;
  return `
  <header class="topbar wrap">
    <a class="logo" href="#/" data-home>${ICONS.logo}<span>Port Quiz</span></a>
    <div class="topbar-right">
      <button class="icon-btn" data-sound title="Activer ou couper le son">${Sound.on ? ICONS.soundOn : ICONS.soundOff}</button>
      <button class="me-chip" data-profile title="${S.guest ? 'Créer un compte' : 'Mon profil'}">${avatar(u)}<b class="me-name">${esc(u.username)}</b></button>
      <button class="icon-btn" data-logout title="${S.guest ? 'Quitter le mode invité' : 'Se déconnecter'}">${ICONS.logout}</button>
    </div>
  </header>`;
}

function bindTopbar(root) {
  $('[data-home]', root)?.addEventListener('click', e => { e.preventDefault(); showLobby(); });
  $('[data-sound]', root)?.addEventListener('click', e => {
    e.currentTarget.innerHTML = Sound.toggle() ? ICONS.soundOn : ICONS.soundOff;
    Sound.hint();
  });
  $('[data-profile]', root)?.addEventListener('click', () => (S.guest ? leaveGuest('register') : openProfile()));
  $('[data-logout]', root)?.addEventListener('click', async () => {
    if (S.guest) return leaveGuest('login');
    await api('POST', '/api/logout').catch(() => {});
    S.user = null;
    stopEvents();
    showAuth();
  });
}

function enterGuest() {
  sessionStorage.setItem('pq_guest', '1');
  S.guest = true;
  S.user = GUEST;
  S.stats = {};
  showLobby();
}

function leaveGuest(tab) {
  sessionStorage.removeItem('pq_guest');
  S.guest = false;
  S.user = null;
  if (S.game) api('POST', '/api/game/quit', { gameId: S.game.id }).catch(() => {});
  S.game = null;
  showAuth(tab);
}

/* =================================================================== */
/* Temps reel                                                           */
/* =================================================================== */

let refreshPending = null;
function softRefreshLobby() {
  if (S.view !== 'lobby') return;
  clearTimeout(refreshPending);
  refreshPending = setTimeout(async () => {
    if (S.view !== 'lobby') return;
    try {
      S.overview = await api('GET', '/api/overview');
      updateLobbyNumbers();
      loadBoard();
    } catch { /* ignore */ }
  }, 300);
}

function startEvents() {
  if (S.events || S.guest || !window.EventSource) return;
  const es = new EventSource('/api/events');
  S.events = es;
  es.addEventListener('ports', e => {
    const d = JSON.parse(e.data);
    if (S.view === 'ports') reloadPorts(d.action !== 'delete' ? d.port : null);
    softRefreshLobby();
    if (d.by && d.by !== S.user?.username && S.view !== 'game' && !S.user?.isolated) {
      const text = {
        add: `${d.by} a ajouté le port ${d.port}`,
        edit: `${d.by} a modifié le port ${d.port}`,
        delete: `${d.by} a supprimé le port ${d.port}`,
        reset: `${d.by} a restauré la liste de ports d'origine`,
      }[d.action];
      if (text) toast(text);
    }
  });
  es.addEventListener('scores', e => {
    const d = JSON.parse(e.data);
    softRefreshLobby();
    if (d.record && d.username !== S.user?.username && S.view !== 'game' && !S.user?.isolated) {
      toast(`${d.username} établit un nouveau record en ${MODES[d.mode].name} : ${fmt(d.score)}`, { long: true });
    }
  });
  es.addEventListener('players', softRefreshLobby);
}

function stopEvents() {
  S.events?.close();
  S.events = null;
}

/* =================================================================== */
/* Choix avatar / couleur                                               */
/* =================================================================== */

function lookPicker(state, nameFn) {
  const names = Object.keys(window.AVATARS);
  return `
    <div class="look">
      <span data-preview>${avatar(state)}</span>
      <b data-preview-name>${esc(nameFn())}</b>
    </div>
    <div class="field"><span class="label">Avatar</span></div>
    <div class="picker" style="--c:${esc(state.color)}">
      ${names.map(n => `<button type="button" class="pick-avatar${n === state.avatar ? ' on' : ''}" data-avatar="${n}" aria-label="${n}"><svg viewBox="0 0 24 24">${window.AVATARS[n]}</svg></button>`).join('')}
    </div>
    <div class="field"><span class="label">Couleur</span></div>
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

  mount('auth', `
  <div class="auth">
    <section class="auth-hero">
      <span class="logo">${ICONS.logo}<span>Port Quiz</span></span>
      <div>
        <h1>Combien de ports connais-tu <span>vraiment</span> ?</h1>
        <p>Réponds vite, enchaîne les bonnes réponses et inscris ton pseudo en haut du classement. Le score à battre t'attend.</p>
        <div class="demo">
          <div class="demo-card"><b>22</b><small>SSH</small></div>
          <div class="demo-card"><b>53</b><small>DNS</small></div>
          <div class="demo-card"><b>3389</b><small>RDP</small></div>
        </div>
      </div>
      <div class="auth-stats">
        <div><b>${fmt(ov?.players)}</b>joueurs</div>
        <div><b>${fmt(ov?.games)}</b>parties</div>
        <div><b>${fmt(ov?.ports)}</b>ports à connaître</div>
      </div>
    </section>
    <section class="auth-panel">
      <div class="auth-card" data-card></div>
    </section>
  </div>`, root => {
    const card = $('[data-card]', root);
    const draw = mode => {
      const login = mode === 'login';
      card.innerHTML = `
        <h2>${login ? 'Connexion' : 'Créer un compte'}</h2>
        <p>${login ? 'Content de te revoir.' : 'Choisis un pseudo, un avatar et ta couleur.'}</p>
        <form autocomplete="on" novalidate>
          <div class="field">
            <label for="f-user">Pseudo</label>
            <input class="input" id="f-user" name="username" autocomplete="username" maxlength="16" required>
          </div>
          <div class="field">
            <label for="f-pass">Mot de passe</label>
            <input class="input" id="f-pass" name="password" type="password" maxlength="128" autocomplete="${login ? 'current-password' : 'new-password'}" required>
          </div>
          <div data-register></div>
          <div class="form-error" data-error></div>
          <button class="btn block" type="submit">${login ? 'Se connecter' : 'Créer mon compte'}</button>
        </form>
        <div class="auth-alt">${login ? 'Pas encore de compte ?' : 'Déjà inscrit ?'} <button class="switch-link" data-switch>${login ? 'Créer un compte' : 'Se connecter'}</button></div>
        <div class="guest-line"><button class="guest-link" data-guest>Jouer en mode invité (pas de compte mais pas de tableau des scores)</button></div>`;
      const user = $('#f-user', card);
      const pass = $('#f-pass', card);
      const err = $('[data-error]', card);
      if (!login) {
        const name = () => user.value.trim() || 'Ton pseudo';
        $('[data-register]', card).innerHTML = lookPicker(look, name);
        const refresh = bindLookPicker($('[data-register]', card), look, name);
        user.addEventListener('input', refresh);
      }
      $('[data-switch]', card).addEventListener('click', () => draw(login ? 'register' : 'login'));
      $('[data-guest]', card).addEventListener('click', enterGuest);
      $('form', card).addEventListener('submit', async e => {
        e.preventDefault();
        err.textContent = '';
        const btn = $('button[type=submit]', card);
        btn.disabled = true;
        try {
          const body = { username: user.value.trim(), password: pass.value };
          if (!login) Object.assign(body, look);
          const r = await api('POST', login ? '/api/login' : '/api/register', body);
          sessionStorage.removeItem('pq_guest');
          S.guest = false;
          S.user = r.user;
          S.stats = r.stats || {};
          Sound.end(true);
          startEvents();
          showLobby();
        } catch (ex) {
          err.textContent = ex.message;
          Sound.bad();
          btn.disabled = false;
        }
      });
      user.focus();
    };
    draw(tab);
  });
}

/* =================================================================== */
/* Accueil                                                              */
/* =================================================================== */

function modeArt(m) {
  if (m === 'classic') return `<div class="mode-icons">${ICONS.heart.repeat(3)}</div><div class="mode-art">${ICONS.heart}</div>`;
  if (m === 'sudden') return `<div class="mode-icons">${ICONS.heart}</div><div class="mode-art"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6">${window.AVATARS.skull}</svg></div>`;
  return `<div class="mode-icons">${ICONS.stopwatch}</div><div class="mode-art">${ICONS.stopwatch}</div>`;
}

function modeFoot(m) {
  const rec = S.overview?.modes?.[m]?.record;
  const mine = S.stats?.[m]?.best;
  if (S.guest) return '<div><span>Mode invité</span><b>Non enregistré</b></div>';
  if (S.user.isolated) return `<div><span>Ton meilleur</span><b>${mine != null ? fmt(mine) : 'Aucun'}</b></div>`;
  return `
    <div><span>Record</span><b>${rec ? fmt(rec.score) : 'Libre'}</b></div>
    <div><span>Ton meilleur</span><b>${mine != null ? fmt(mine) : 'Aucun'}</b></div>`;
}

async function showLobby() {
  if (S.guest) return renderLobby();
  try {
    const [ov, me] = await Promise.all([api('GET', '/api/overview'), api('GET', '/api/me')]);
    S.overview = ov;
    if (!me.user) return showAuth();
    S.user = me.user;
    S.stats = me.stats;
  } catch (e) {
    if (e.status === 401) return showAuth();
    toastError('Serveur injoignable');
  }
  startEvents();
  renderLobby();
}

function renderLobby() {
  if (location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');
  const guest = S.guest;
  const isolated = !guest && S.user.isolated;

  const beatCard = guest ? `
      <section class="card info-card">
        <div class="trophy">${ICONS.ghost}</div>
        <div><b>Tu joues en mode invité</b><span>Tes parties ne sont pas enregistrées et le classement n'est pas visible.</span></div>
        <button class="btn small" data-signup>Créer un compte</button>
      </section>` : `
      <section class="card beat">
        <div class="trophy">${ICONS.trophy}</div>
        <div class="beat-main">
          <div class="beat-top">
            <span class="beat-title" data-beat-title>Score à battre</span>
            <div class="pills">${MODE_KEYS.map(m => `<button data-beat="${m}">${MODES[m].name}</button>`).join('')}</div>
          </div>
          <div class="beat-score" data-beat-score>0</div>
          <div class="beat-holder" data-beat-holder></div>
        </div>
      </section>`;

  const rankingCard = guest ? `
    <aside class="card ranking">
      <div class="ranking-head"><h2>Classement</h2></div>
      <div class="empty">${ICONS.lock}<div>Le classement n'est pas disponible en mode invité.<br>Crée un compte pour enregistrer tes scores.</div></div>
    </aside>` : `
    <aside class="card ranking">
      <div class="ranking-head">
        <h2>${isolated ? 'Mes scores' : 'Classement'}</h2>
        <div class="ranking-controls">
          <div class="segmented" data-bmodes>${MODE_KEYS.map(m => `<button data-bmode="${m}">${MODES[m].name}</button>`).join('')}</div>
          <div class="segmented">
            <button data-period="week">7 jours</button>
            <button data-period="all">Toujours</button>
          </div>
        </div>
      </div>
      <ol class="rows" data-rows></ol>
      <div class="ranking-foot" data-me></div>
    </aside>`;

  mount('lobby', `
  ${topbar()}
  <main class="wrap lobby">
    <div>
      ${beatCard}
      <div class="modes">
        ${MODE_KEYS.map(m => `
          <button class="mode ${m}" data-mode="${m}">
            ${modeArt(m)}
            <h3>${MODES[m].name}</h3>
            <p>${MODES[m].desc}</p>
            <div class="mode-foot" data-foot="${m}">${modeFoot(m)}</div>
          </button>`).join('')}
      </div>
      <div class="shortcuts">
        <button class="tile" data-go-ports>
          <span class="tile-icon">${ICONS.list}</span>
          <span><b>Liste des ports</b><small data-port-count>${S.user.admin ? 'Consulter et modifier' : 'Consulter'} les ports et leurs protocoles</small></span>
        </button>
        ${S.user.root ? `
        <button class="tile" data-go-admin>
          <span class="tile-icon gold">${ICONS.shield}</span>
          <span><b>Administration</b><small>Joueurs, rôles et données</small></span>
        </button>` : ''}
      </div>
    </div>
    ${rankingCard}
  </main>`, root => {
    bindTopbar(root);
    $$('[data-mode]', root).forEach(b => b.addEventListener('click', () => startGame(b.dataset.mode)));
    $('[data-go-ports]', root).addEventListener('click', () => showPorts());
    $('[data-go-admin]', root)?.addEventListener('click', showAdmin);
    $$('[data-bmode]', root).forEach(b => b.addEventListener('click', () => { S.board.mode = b.dataset.bmode; loadBoard(); }));
    $$('[data-period]', root).forEach(b => b.addEventListener('click', () => { S.board.period = b.dataset.period; loadBoard(); }));
    $('[data-signup]', root)?.addEventListener('click', () => leaveGuest('register'));
    if (!guest) {
      loadBoard();
      runBeat(root);
    }
    keyHandler = e => {
      if (e.target.matches('input')) return;
      const i = ['1', '2', '3'].indexOf(e.key);
      if (i >= 0) startGame(MODE_KEYS[i]);
    };
  });
}

function updateLobbyNumbers() {
  if (S.view !== 'lobby') return;
  for (const m of MODE_KEYS) {
    const f = $(`[data-foot="${m}"]`);
    if (f) f.innerHTML = modeFoot(m);
  }
  S.beatRedraw?.(false);
}

function runBeat(root) {
  let i = 0;
  let lastScore = 0;
  const draw = (animate = true) => {
    const m = MODE_KEYS[i % MODE_KEYS.length];
    const info = S.overview?.modes?.[m] || {};
    const pick = info.week || info.record;
    $$('[data-beat]', root).forEach(b => b.classList.toggle('on', b.dataset.beat === m));
    $('[data-beat-title]', root).textContent = S.user.isolated
      ? (info.week ? 'Ton record cette semaine' : 'Ton record à battre')
      : (info.week ? 'Score à battre cette semaine' : 'Record à battre');
    const scoreEl = $('[data-beat-score]', root);
    const target = pick ? pick.score : 0;
    countUp(scoreEl, animate ? 0 : lastScore, target, animate ? 700 : 0);
    lastScore = target;
    const holder = $('[data-beat-holder]', root);
    holder.innerHTML = pick
      ? `${avatar(pick)}<span><b>${esc(pick.username)}</b>, ${ago(pick.created_at)}</span>`
      : `<span>${S.user.isolated ? 'Pas encore de score dans ce mode.' : 'Personne pour le moment. La place est libre.'}</span>`;
    if (animate) {
      holder.classList.remove('fade-swap');
      void holder.offsetWidth;
      holder.classList.add('fade-swap');
    }
  };
  const next = () => { i += 1; draw(); };
  let timer = setInterval(next, 7000);
  S.timers.push(timer);
  $$('[data-beat]', root).forEach(b => b.addEventListener('click', () => {
    i = MODE_KEYS.indexOf(b.dataset.beat);
    draw();
    clearInterval(timer);
    timer = setInterval(next, 7000);
    S.timers.push(timer);
  }));
  S.beatRedraw = draw;
  draw();
}

async function loadBoard() {
  const { mode, period } = S.board;
  $$('[data-bmode]').forEach(b => b.classList.toggle('on', b.dataset.bmode === mode));
  $$('[data-period]').forEach(b => b.classList.toggle('on', b.dataset.period === period));
  const list = $('[data-rows]');
  if (!list) return;
  try {
    const r = await api('GET', `/api/leaderboard?mode=${mode}&period=${period}`);
    if (S.board.mode !== mode || S.board.period !== period || !list.isConnected) return;
    list.innerHTML = r.rows.length
      ? r.rows.map((row, i) => `
        <li class="row${row.username === S.user.username ? ' me' : ''}" style="animation-delay:${i * 30}ms">
          <span class="rank">${i + 1}</span>
          ${avatar(row)}
          <span class="row-name">${esc(row.username)}<small>${plural(row.games, 'partie')}</small></span>
          <span class="row-score">${fmt(row.score)}</span>
        </li>`).join('')
      : `<li class="empty">${ICONS.trophy}<div>Aucun score ${period === 'week' ? 'cette semaine' : 'pour le moment'}.<br>Sois le premier à t'inscrire ici.</div></li>`;
    if (r.private) {
      $('[data-me]').innerHTML = `<span class="private-note">${ICONS.lock} Classement privé, seuls tes scores sont visibles</span>`;
      return;
    }
    $('[data-me]').innerHTML = r.me
      ? `<span>Ta place</span><span><b>${r.me.rank}${r.me.rank === 1 ? 'er' : 'e'}</b> avec ${fmt(r.me.score)} points</span>`
      : `<span>Tu n'es pas encore classé en ${MODES[mode].name}</span>`;
  } catch {
    list.innerHTML = '<li class="empty">Classement indisponible</li>';
  }
}

/* =================================================================== */
/* Modales                                                              */
/* =================================================================== */

function modal(html, bind) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg) closeModal(); });
  document.body.append(bg);
  $$('[data-close]', bg).forEach(b => b.addEventListener('click', closeModal));
  if (bind) bind(bg);
  enhanceSelects(bg);
  return bg;
}
function closeModal() {
  const bg = $('.modal-bg');
  if (!bg) return;
  bg.remove();
  bg.onClosed?.();
}

function confirmBox(title, text, ok = 'Confirmer', danger = true) {
  return new Promise(resolve => {
    let answered = false;
    const bg = modal(`
      <div class="modal-head"><h2>${esc(title)}</h2></div>
      <p style="margin:0 0 22px;color:var(--muted)">${esc(text)}</p>
      <div class="modal-actions">
        <button class="btn soft" data-no>Annuler</button>
        <button class="btn ${danger ? 'danger' : ''}" data-yes>${esc(ok)}</button>
      </div>`, b => {
      $('[data-no]', b).onclick = () => { answered = true; closeModal(); resolve(false); };
      $('[data-yes]', b).onclick = () => { answered = true; closeModal(); resolve(true); };
      $('[data-yes]', b).focus();
    });
    bg.onClosed = () => { if (!answered) resolve(false); };
  });
}

function openProfile() {
  const look = { avatar: S.user.avatar, color: S.user.color };
  const st = S.stats || {};
  const games = Object.values(st).reduce((a, r) => a + r.games, 0);
  const correct = Object.values(st).reduce((a, r) => a + (r.correct || 0), 0);
  const answered = Object.values(st).reduce((a, r) => a + (r.total || 0), 0);
  modal(`
    <div class="modal-head">
      <h2>Mon profil</h2>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <div class="my-stats">
      <div><b>${fmt(games)}</b><span>Parties</span></div>
      <div><b>${answered ? Math.round((correct / answered) * 100) : 0} %</b><span>Précision</span></div>
      <div><b>${fmt(correct)}</b><span>Bonnes réponses</span></div>
      ${MODE_KEYS.map(m => `<div><b>${st[m] ? fmt(st[m].best) : 0}</b><span>Record ${MODES[m].name}</span></div>`).join('')}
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
        const chip = $('[data-profile]');
        if (chip) chip.innerHTML = `${avatar(S.user)}<b class="me-name">${esc(S.user.username)}</b>`;
      } catch (e) { toastError(e.message); }
    });
  });
}

/* =================================================================== */
/* Partie                                                               */
/* =================================================================== */

async function startGame(mode) {
  let r;
  try { r = await api('POST', '/api/game/start', { mode, guest: S.guest || undefined }); }
  catch (e) { if (e.status === 401) return showAuth(); return toastError(e.message); }
  S.game = {
    id: r.gameId,
    mode,
    q: r.question,
    state: r.state,
    busy: false,
    hinted: false,
    waiting: null,
    deadline: r.state.remainingMs != null ? performance.now() + r.state.remainingMs : 0,
  };
  renderGame();
}

function renderGame() {
  const G = S.game;
  const chrono = G.mode === 'chrono';
  mount('game', `
  <div class="game">
    <div class="game-top">
      <button class="icon-btn" data-quit title="Quitter la partie (Échap)" aria-label="Quitter">${ICONS.close}</button>
      <div class="bar${chrono ? ' time' : ''}" data-bar><i></i></div>
      ${chrono
        ? '<div class="timer" data-timer>2:00</div>'
        : `<div class="hearts" data-hearts>${Array.from({ length: G.state.maxLives }, () => `<span class="heart">${ICONS.heart}</span>`).join('')}</div>`}
    </div>
    <div class="game-info">
      <span data-progress></span>
      <div class="score-box">
        <span class="combo" data-combo hidden>${ICONS.flame}<span></span></span>
        <b data-score>0</b>
      </div>
    </div>
    <div class="stage"><div data-q></div></div>
  </div>`, root => {
    $('[data-quit]', root).addEventListener('click', quitGame);
    renderQuestion();
    updateHud(false);
    if (chrono) {
      S.timers.push(setInterval(tickClock, 100));
      tickClock();
    }
    keyHandler = gameKeys;
  });
}

function tickClock() {
  const G = S.game;
  if (!G || G.mode !== 'chrono') return;
  const left = G.deadline - performance.now();
  const t = $('[data-timer]');
  const bar = $('[data-bar]');
  if (!t) return;
  t.textContent = clock(left);
  t.classList.toggle('low', left < 15e3);
  bar.classList.toggle('low', left < 15e3);
  $('i', bar).style.width = `${Math.max(0, Math.min(100, (left / 120e3) * 100))}%`;
  if (left <= 0 && !G.finishing && !G.busy) {
    G.finishing = true;
    clearTimers();
    finishChrono();
  }
}

async function finishChrono() {
  const G = S.game;
  G.busy = true;
  hideSheet();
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
  if (S.game === G) { toastError('Partie introuvable'); S.game = null; showLobby(); }
}

function updateHud(animate = true) {
  const G = S.game;
  const st = G.state;
  const sc = $('[data-score]');
  if (!sc) return;
  countUp(sc, Number(sc.dataset.v || 0), st.score, animate ? 500 : 0);
  sc.dataset.v = st.score;

  const combo = $('[data-combo]');
  if (st.combo >= 2) {
    $('span', combo).textContent = `x${String(st.multiplier).replace('.', ',')}`;
    if (combo.hidden || animate) { combo.classList.remove('pop'); void combo.offsetWidth; combo.classList.add('pop'); }
    combo.hidden = false;
  } else combo.hidden = true;

  $$('[data-hearts] .heart').forEach((h, i) => { if (i >= st.lives && !h.classList.contains('lost')) h.classList.add('lost'); });

  if (G.mode !== 'chrono') {
    $('[data-bar] i').style.width = `${(st.answered / st.total) * 100}%`;
    $('[data-progress]').textContent = `Question ${Math.min(st.answered + 1, st.total)} sur ${st.total}`;
  } else {
    $('[data-progress]').textContent = `${plural(st.correct, 'bonne réponse')}`;
  }
}

function renderQuestion() {
  const G = S.game;
  const q = G.q;
  G.hinted = false;
  const box = $('[data-q]');
  let body = '';
  if (q.kind === 'type') {
    body = `
      <p class="q-prompt">Quel port utilise ce service ?</p>
      <h2 class="q-subject">${esc(q.label)}</h2>
      <div class="q-meta">${protoBadges(q.protocol)}</div>
      <form class="answer-row" data-form autocomplete="off">
        <input class="answer" data-answer inputmode="numeric" maxlength="5" placeholder="Numéro du port" aria-label="Numéro du port">
        <button class="btn green" type="submit">Valider</button>
      </form>`;
  } else if (q.kind === 'pick') {
    body = `
      <p class="q-prompt">Quel service écoute sur ce port ?</p>
      <div class="q-port">${q.port}</div>
      <div class="q-meta">${protoBadges(q.protocol)}</div>
      <div class="options">${q.options.map((o, i) => `<button class="option" data-opt="${i}"><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`).join('')}</div>`;
  } else {
    body = `
      <p class="q-prompt">Quel protocole de transport utilise ce service ?</p>
      <h2 class="q-subject">${esc(q.label)}</h2>
      <div class="q-meta">Port ${q.port}</div>
      <div class="options three">${q.options.map((o, i) => `<button class="option" data-opt="${i}">${protoText(o)}</button>`).join('')}</div>`;
  }
  box.innerHTML = `
    <div class="question">
      ${body}
      <div class="hint-line" data-hint></div>
      <div class="helpers">
        <button class="btn soft small" data-hintbtn>${q.kind === 'type' ? 'Indice' : q.kind === 'pick' ? '50/50' : 'Retirer une réponse'}</button>
        <span class="keys-help">${q.kind === 'type' ? 'Entrée pour valider, H pour un indice' : `Touches 1 à ${q.options.length} pour répondre, H pour l'aide`}</span>
      </div>
    </div>`;

  if (q.kind === 'type') {
    const input = $('[data-answer]', box);
    input.addEventListener('input', () => {
      const clean = input.value.replace(/\D/g, '').slice(0, 5);
      if (clean !== input.value) input.value = clean;
      Sound.key();
    });
    input.addEventListener('keydown', e => {
      if (e.key.toLowerCase() === 'h') { e.preventDefault(); askHint(); }
    });
    $('[data-form]', box).addEventListener('submit', e => {
      e.preventDefault();
      if (input.value) submitAnswer(input.value);
      else input.focus();
    });
    setTimeout(() => input.focus(), 30);
  } else {
    $$('[data-opt]', box).forEach(b => b.addEventListener('click', () => submitAnswer(Number(b.dataset.opt))));
    document.activeElement?.blur();
  }
  $('[data-hintbtn]', box).addEventListener('click', askHint);
}

function gameKeys(e) {
  const G = S.game;
  if (!G) return;
  if (e.key === 'Escape') { e.preventDefault(); quitGame(); return; }
  if (G.waiting) {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); G.waiting(); }
    return;
  }
  if (G.busy) return;
  if (G.q.kind !== 'type') {
    const n = Number(e.key);
    if (n >= 1 && n <= G.q.options.length) {
      const b = $(`[data-opt="${n - 1}"]`);
      if (b && !b.classList.contains('gone')) submitAnswer(n - 1);
    }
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
    const line = $('[data-hint]');
    if (r.hint) line.textContent = `${r.hint}. Les points de cette question sont divisés par deux.`;
    if (r.remove) {
      r.remove.forEach(i => $(`[data-opt="${i}"]`)?.classList.add('gone'));
      line.textContent = `${r.remove.length > 1 ? 'Deux mauvaises réponses retirées' : 'Une mauvaise réponse retirée'}. Points divisés par deux.`;
    }
    $('[data-answer]')?.focus();
  } catch (e) { toastError(e.message); }
}

const CHEERS = ['Bien joué !', 'Exact !', 'Parfait !', 'Bonne réponse !', 'Impeccable !'];

function showSheet(kind, title, text, button) {
  const sh = $('#sheet');
  sh.className = `sheet ${kind}`;
  sh.innerHTML = `
    <div class="sheet-in">
      <div class="sheet-icon">${kind === 'good' ? ICONS.check : ICONS.cross}</div>
      <div class="sheet-text"><b>${esc(title)}</b><span>${esc(text)}</span></div>
      ${button ? `<button class="btn ${kind === 'good' ? 'green' : 'danger'}" data-continue>${esc(button)}</button>` : ''}
    </div>`;
  void sh.offsetWidth;
  sh.classList.add('show');
}
function hideSheet() { $('#sheet')?.classList.remove('show'); }

async function submitAnswer(answer) {
  const G = S.game;
  if (!G || G.busy) return;
  G.busy = true;
  const box = $('[data-q]');
  $$('button, input', box).forEach(el => { el.disabled = true; });
  let r;
  try { r = await api('POST', '/api/game/answer', { gameId: G.id, answer }); }
  catch (e) {
    G.busy = false;
    $$('button, input', box).forEach(el => { el.disabled = false; });
    if (e.status === 404) { toastError('Partie expirée'); return showLobby(); }
    return toastError(e.message);
  }
  if (S.game !== G) return;
  if (r.timeUp) { clearTimers(); return showResults(r.result); }

  const q = G.q;
  const chrono = G.mode === 'chrono';
  if (r.correct) {
    Sound.good(r.state.combo);
    if (q.kind === 'type') $('[data-answer]', box).classList.add('good');
    else $(`[data-opt="${answer}"]`, box).classList.add('right');
    const f = document.createElement('span');
    f.className = 'floater';
    f.textContent = `+${fmt(r.gained)}`;
    $('.score-box').append(f);
    setTimeout(() => f.remove(), 900);
    const title = r.speed >= 80 ? 'Éclair !' : CHEERS[Math.floor(Math.random() * CHEERS.length)];
    const extra = r.hinted ? ', aide utilisée' : r.state.combo >= 2 ? `, série de ${r.state.combo}` : '';
    showSheet('good', title, `+${fmt(r.gained)} points${extra}`, r.finished ? 'Voir le résultat' : 'Continuer');
  } else {
    Sound.bad();
    let answerText;
    if (q.kind === 'type') {
      $('[data-answer]', box).classList.add('bad');
      answerText = `C'était le port ${r.expected.port} en ${protoText(r.expected.protocol)}.`;
    } else {
      $(`[data-opt="${answer}"]`, box)?.classList.add('wrong');
      $(`[data-opt="${r.expected.index}"]`, box)?.classList.add('right');
      answerText = q.kind === 'pick'
        ? `Le port ${q.port} correspond à ${r.expected.label}.`
        : `${q.label} utilise ${protoText(r.expected.protocol)}.`;
    }
    if (r.penaltyMs) {
      const f = document.createElement('span');
      f.className = 'floater neg';
      f.textContent = '-5 s';
      $('.score-box').append(f);
      setTimeout(() => f.remove(), 900);
    }
    const lifeText = chrono ? ' 5 secondes perdues.' : '';
    showSheet('bad', 'Raté', answerText + lifeText, r.finished ? 'Voir le résultat' : 'Continuer');
  }

  G.state = r.state;
  if (chrono && r.state.remainingMs != null) G.deadline = performance.now() + r.state.remainingMs;
  updateHud(true);

  const proceed = () => {
    if (S.game !== G || !G.waiting) return;
    G.waiting = null;
    hideSheet();
    if (r.finished) { clearTimers(); return showResults(r.result); }
    G.q = r.question;
    G.busy = false;
    renderQuestion();
    updateHud(false);
  };
  G.waiting = proceed;
  $('[data-continue]')?.addEventListener('click', proceed);

  /* Enchainement automatique, sauf apres une erreur hors chrono pour laisser le temps de lire */
  const auto = r.correct ? (chrono ? 500 : 1000) : (chrono ? 1300 : 0);
  if (auto) setTimeout(proceed, auto);
}

async function quitGame() {
  const G = S.game;
  if (!G) return;
  const ok = await confirmBox('Quitter la partie ?', 'Le score de cette partie ne sera pas enregistré.', 'Quitter');
  if (S.game !== G) return;
  if (!ok) { $('[data-answer]')?.focus(); return; }
  clearTimers();
  S.game = null;
  api('POST', '/api/game/quit', { gameId: G.id }).catch(() => {});
  showLobby();
}

/* =================================================================== */
/* Resultats                                                            */
/* =================================================================== */

function confetti() {
  if (reducedMotion) return;
  const cv = document.createElement('canvas');
  cv.id = 'confetti';
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#ff7a1a', '#f5b82e', '#2fae66', '#3d8fe0', '#e5484d', '#eef1f4'];
  const parts = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 16,
    vy: -Math.random() * 14 - 4,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 4,
    r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const t0 = performance.now();
  const frame = t => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t - t0 < 3200) requestAnimationFrame(frame);
    else cv.remove();
  };
  requestAnimationFrame(frame);
}

function showResults(res) {
  const G = S.game;
  const mode = G ? G.mode : res.mode;
  S.game = null;
  const acc = res.answered ? Math.round((res.correct / res.answered) * 100) : 0;
  let badge = `<div class="badge-big grey">${ICONS.flag}</div>`;
  let title = 'Partie terminée';
  if (res.guest) { /* rien a celebrer cote classement */ }
  else if (res.worldRecord) { badge = `<div class="badge-big gold">${ICONS.trophy}</div>`; title = 'Nouveau record !'; }
  else if (res.personalBest && res.score > 0) {
    badge = `<div class="badge-big green">${ICONS.star}</div>`;
    title = res.previousBest == null ? 'Premier score enregistré' : 'Record personnel battu !';
  }
  Sound.end(res.worldRecord || res.personalBest);

  const subs = [MODES[mode].name];
  if (res.guest) subs.push('mode invité, score non enregistré');
  if (res.livesBonus) subs.push(`dont ${fmt(res.livesBonus)} points de bonus pour les vies restantes`);
  if (res.previousBest != null && !res.personalBest) subs.push(`ton record est de ${fmt(res.previousBest)}`);

  const mistakes = (res.mistakes || []).map(m => `
    <li>
      <b>${m.port}</b>
      <span>${esc(m.label)} ${protoBadges(m.protocol)}</span>
      <small>${m.kind === 'type' ? `Ta réponse : ${esc(m.given || 'vide')}` : `Ton choix : ${esc(m.kind === 'proto' ? protoText(m.given) : m.given)}`}</small>
    </li>`).join('');

  mount('results', `
  ${topbar()}
  <section class="results">
    ${badge}
    <h1>${title}</h1>
    <div class="final" data-final>0</div>
    <div class="final-sub">${esc(subs.join(', '))}</div>
    <div class="kpis">
      <div class="kpi"><b>${res.correct} sur ${res.answered}</b><span>Bonnes réponses</span></div>
      <div class="kpi" style="animation-delay:.06s"><b>${acc} %</b><span>Précision</span></div>
      <div class="kpi" style="animation-delay:.12s"><b>${res.bestCombo}</b><span>Meilleure série</span></div>
      ${res.rank
        ? `<div class="kpi" style="animation-delay:.18s"><b>${res.rank}${res.rank === 1 ? 'er' : 'e'}</b><span>Au classement</span></div>`
        : `<div class="kpi" style="animation-delay:.18s"><b>${clock(res.durationMs)}</b><span>Durée</span></div>`}
    </div>
    ${mistakes ? `<div class="review"><h2>À revoir</h2><ul>${mistakes}</ul></div>` : (res.answered ? '<p class="muted" style="margin-bottom:30px">Aucune erreur, sans faute.</p>' : '')}
    <div class="result-actions">
      <button class="btn soft" data-menu>Accueil</button>
      ${res.guest ? '<button class="btn soft" data-signup>Créer un compte</button>' : ''}
      <button class="btn" data-again>Rejouer</button>
    </div>
  </section>`, root => {
    bindTopbar(root);
    countUp($('[data-final]', root), 0, res.score, 1300);
    if (res.worldRecord || (res.personalBest && res.score > 0)) setTimeout(confetti, 350);
    $('[data-again]', root).addEventListener('click', () => startGame(mode));
    $('[data-menu]', root).addEventListener('click', showLobby);
    $('[data-signup]', root)?.addEventListener('click', () => leaveGuest('register'));
    keyHandler = e => {
      if (e.key === 'Enter') { e.preventDefault(); startGame(mode); }
      if (e.key === 'Escape') showLobby();
    };
    if (!S.guest) api('GET', '/api/me').then(r => { S.stats = r.stats || S.stats; }).catch(() => {});
  });
}

/* =================================================================== */
/* Liste des ports et mode edition                                      */
/* =================================================================== */

const portsUi = { filter: '', proto: 'all', edit: false };

async function showPorts() {
  history.replaceState(null, '', '#/ports');
  try { S.ports = (await api('GET', '/api/ports')).ports; }
  catch (e) { return toastError(e.message); }
  const admin = S.user.admin;
  if (!admin) portsUi.edit = false;

  mount('ports', `
  ${topbar()}
  <main class="wrap">
    <div class="page-head">
      <div>
        <button class="btn soft small" data-back>${ICONS.back} Accueil</button>
        <h1>Liste des ports</h1>
        <p data-count></p>
      </div>
      ${admin ? `<label class="toggle"><input type="checkbox" data-edit ${portsUi.edit ? 'checked' : ''}><i></i>Mode édition</label>` : ''}
    </div>
    <div class="toolbar">
      <input class="input" data-search placeholder="Chercher un port ou un service" value="${esc(portsUi.filter)}" aria-label="Recherche">
      <div class="segmented" data-protos>
        <button data-p="all">Tous</button><button data-p="TCP">TCP</button><button data-p="UDP">UDP</button>
      </div>
      <span class="spacer"></span>
      ${admin ? `<button class="btn green small" data-add ${portsUi.edit ? '' : 'hidden'}>${ICONS.plus} Ajouter un port</button>` : ''}
    </div>
    ${admin ? '' : '<p class="note">Consultation seule. Seuls les administrateurs peuvent ajouter, modifier ou supprimer des ports.</p>'}
    <div class="card port-list" data-list></div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    $('[data-search]', root).addEventListener('input', e => { portsUi.filter = e.target.value; drawPorts(); });
    $$('[data-p]', root).forEach(b => b.addEventListener('click', () => { portsUi.proto = b.dataset.p; drawPorts(); }));
    $('[data-edit]', root)?.addEventListener('change', e => {
      portsUi.edit = e.target.checked;
      $('[data-add]', root).hidden = !portsUi.edit;
      drawPorts();
    });
    $('[data-add]', root)?.addEventListener('click', () => portForm(null));
    drawPorts();
    keyHandler = e => { if (e.key === 'Escape' && !e.target.matches('input')) showLobby(); };
  });
}

function drawPorts(flashPort) {
  const list = $('[data-list]');
  if (!list) return;
  $$('[data-p]').forEach(b => b.classList.toggle('on', b.dataset.p === portsUi.proto));
  const f = portsUi.filter.trim().toLowerCase();
  const rows = S.ports.filter(p =>
    (!f || String(p.port).includes(f) || p.label.toLowerCase().includes(f)) &&
    (portsUi.proto === 'all' || p.protocol.includes(portsUi.proto)));
  $('[data-count]').textContent = `${plural(S.ports.length, 'port')} au programme${rows.length !== S.ports.length ? `, ${rows.length} affichés` : ''}`;
  const edit = portsUi.edit && S.user.admin;
  list.innerHTML = rows.length ? rows.map((p, i) => `
    <div class="port-row${p.port === flashPort ? ' flash' : ''}" style="animation-delay:${Math.min(i, 20) * 12}ms">
      <b>${p.port}</b>
      <span>${esc(p.label)}</span>
      ${protoBadges(p.protocol)}
      ${edit ? `<span class="acts">
        <button class="icon-btn" data-edit-port="${p.port}" title="Modifier" aria-label="Modifier le port ${p.port}">${ICONS.edit}</button>
        <button class="icon-btn danger" data-del-port="${p.port}" title="Supprimer" aria-label="Supprimer le port ${p.port}">${ICONS.trash}</button>
      </span>` : '<span></span>'}
    </div>`).join('') : '<div class="empty">Aucun port ne correspond.</div>';
  $$('[data-edit-port]', list).forEach(b => b.addEventListener('click', () => portForm(S.ports.find(p => p.port === Number(b.dataset.editPort)))));
  $$('[data-del-port]', list).forEach(b => b.addEventListener('click', async () => {
    const p = S.ports.find(x => x.port === Number(b.dataset.delPort));
    if (!(await confirmBox(`Supprimer le port ${p.port} ?`, `${p.label} disparaîtra des prochaines parties de tous les joueurs.`, 'Supprimer'))) return;
    try { S.ports = (await api('DELETE', '/api/ports', { port: p.port })).ports; drawPorts(); toast(`Port ${p.port} supprimé`); }
    catch (e) { toastError(e.message); }
  }));
}

async function reloadPorts(flashPort) {
  try { S.ports = (await api('GET', '/api/ports')).ports; drawPorts(flashPort); } catch { /* ignore */ }
}

function portForm(port) {
  const editing = !!port;
  let proto = port?.protocol || 'TCP';
  modal(`
    <div class="modal-head">
      <h2>${editing ? `Modifier le port ${port.port}` : 'Ajouter un port'}</h2>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <form data-pform novalidate>
      <div class="field"><label for="pf-port">Numéro de port</label><input class="input" id="pf-port" inputmode="numeric" maxlength="5" value="${editing ? port.port : ''}" required></div>
      <div class="field"><label for="pf-label">Service</label><input class="input" id="pf-label" maxlength="120" value="${editing ? esc(port.label) : ''}" placeholder="Ex. MySQL" required></div>
      <div class="field"><span class="label">Protocole de transport</span>
        <div class="segmented" data-pproto>${['TCP', 'UDP', 'TCP/UDP'].map(p => `<button type="button" data-pp="${p}">${protoText(p)}</button>`).join('')}</div>
      </div>
      <div class="form-error" data-error></div>
      <div class="modal-actions">
        <button type="button" class="btn soft" data-close>Annuler</button>
        <button type="submit" class="btn green">${editing ? 'Enregistrer' : 'Ajouter'}</button>
      </div>
    </form>`, bg => {
    const num = $('#pf-port', bg);
    const label = $('#pf-label', bg);
    const setProto = p => { proto = p; $$('[data-pp]', bg).forEach(b => b.classList.toggle('on', b.dataset.pp === p)); };
    setProto(proto);
    $$('[data-pp]', bg).forEach(b => b.addEventListener('click', () => setProto(b.dataset.pp)));
    num.addEventListener('input', () => { num.value = num.value.replace(/\D/g, ''); });
    $$('[data-close]', bg).forEach(b => b.addEventListener('click', closeModal));
    (editing ? label : num).focus();
    $('[data-pform]', bg).addEventListener('submit', async e => {
      e.preventDefault();
      const body = { port: Number(num.value), label: label.value.trim(), protocol: proto };
      try {
        if (editing) S.ports = (await api('PATCH', '/api/ports', { ...body, previous: port.port })).ports;
        else S.ports = (await api('POST', '/api/ports', body)).ports;
        closeModal();
        drawPorts(body.port);
        toast(editing ? `Port ${body.port} modifié` : `Port ${body.port} ajouté`);
      } catch (ex) { $('[data-error]', bg).textContent = ex.message; }
    });
  });
}

/* =================================================================== */
/* Administration (root)                                                */
/* =================================================================== */

async function showAdmin() {
  if (!S.user?.root) return showLobby();
  history.replaceState(null, '', '#/admin');
  let users;
  try { users = (await api('GET', '/api/admin/users')).users; }
  catch (e) { return toastError(e.message); }

  mount('admin', `
  ${topbar()}
  <main class="wrap">
    <div class="page-head">
      <div>
        <button class="btn soft small" data-back>${ICONS.back} Accueil</button>
        <h1>Administration</h1>
        <p>Gestion des joueurs, des rôles et des données.</p>
      </div>
    </div>
    <div class="admin-grid">
      <section class="card section">
        <h2>Joueurs</h2>
        <p data-ucount></p>
        <div data-users></div>
      </section>
      <div class="stack">
        <form class="card section" data-create novalidate>
          <h2>Créer un joueur</h2>
          <p>Un avatar et une couleur lui sont attribués au hasard.</p>
          <div class="field"><label for="nu-name">Pseudo</label><input class="input" id="nu-name" maxlength="16" autocomplete="off"></div>
          <div class="field"><label for="nu-pass">Mot de passe</label><input class="input" id="nu-pass" type="password" maxlength="128" autocomplete="new-password"></div>
          <div class="field"><label for="nu-role">Statut</label>
            <select class="select" id="nu-role"><option value="user">Joueur</option><option value="isolated">Joueur isolé</option><option value="admin">Administrateur</option></select>
          </div>
          <button class="btn green block" type="submit">Créer le compte</button>
        </form>
        <section class="card section danger-zone">
          <h2>Données</h2>
          <p>Ces actions sont définitives.</p>
          <div class="field"><label for="rs-mode">Classement à remettre à zéro</label>
            <select class="select" id="rs-mode">
              <option value="all">Tous les modes</option>
              ${MODE_KEYS.map(m => `<option value="${m}">${MODES[m].name}</option>`).join('')}
            </select>
          </div>
          <button class="btn danger" data-reset-scores>Réinitialiser le classement</button>
          <button class="btn soft" data-reset-ports style="margin-top:14px">Restaurer la liste de ports d'origine</button>
        </section>
      </div>
    </div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);

    const drawUsers = list => {
      users = list;
      const admins = users.filter(u => u.role === 'admin' || u.role === 'root').length;
      const isolatedCount = users.filter(u => u.role === 'isolated').length;
      $('[data-ucount]', root).textContent = `${plural(users.length, 'compte')}, dont ${admins} avec des droits d'administration${isolatedCount ? ` et ${isolatedCount} ${isolatedCount > 1 ? 'isolés' : 'isolé'}` : ''}. Un joueur isolé ne voit ni les autres joueurs ni leurs scores, et n'apparaît pas au classement.`;
      $('[data-users]', root).innerHTML = users.map(u => `
        <div class="user-row">
          ${avatar(u)}
          <div class="who"><b>${esc(u.username)}</b><small>${plural(u.games, 'partie')}, inscrit le ${dateFr(u.created_at)}</small></div>
          ${u.role === 'root'
            ? '<span class="role root">Super admin</span><span></span>'
            : `<select class="select small" data-role="${esc(u.username)}" aria-label="Statut de ${esc(u.username)}">
                <option value="user"${u.role === 'user' ? ' selected' : ''}>Joueur</option>
                <option value="isolated"${u.role === 'isolated' ? ' selected' : ''}>Joueur isolé</option>
                <option value="admin"${u.role === 'admin' ? ' selected' : ''}>Administrateur</option>
              </select>
              <span class="acts">
                <button class="icon-btn" data-pass="${esc(u.username)}" title="Changer le mot de passe">${ICONS.key}</button>
                <button class="icon-btn" data-wipe="${esc(u.username)}" title="Effacer ses scores">${ICONS.eraser}</button>
                <button class="icon-btn danger" data-del="${esc(u.username)}" title="Supprimer le compte">${ICONS.trash}</button>
              </span>`}
        </div>`).join('');
      enhanceSelects(root);

      $$('[data-role]', root).forEach(s => s.addEventListener('change', async () => {
        try {
          drawUsers((await api('PATCH', '/api/admin/users', { username: s.dataset.role, role: s.value })).users);
          toast(`${s.dataset.role} est maintenant ${{ admin: 'administrateur', isolated: 'joueur isolé', user: 'joueur' }[s.value]}`);
        } catch (e) { toastError(e.message); }
      }));
      $$('[data-pass]', root).forEach(b => b.addEventListener('click', () => {
        const name = b.dataset.pass;
        modal(`
          <div class="modal-head"><h2>Mot de passe de ${esc(name)}</h2><button class="icon-btn" data-close>${ICONS.close}</button></div>
          <form data-pw novalidate>
            <div class="field"><label for="pw-new">Nouveau mot de passe</label><input class="input" id="pw-new" type="password" autocomplete="new-password"></div>
            <div class="form-error" data-error></div>
            <div class="modal-actions"><button type="button" class="btn soft" data-close>Annuler</button><button class="btn green" type="submit">Changer</button></div>
          </form>`, bg => {
          $$('[data-close]', bg).forEach(x => x.addEventListener('click', closeModal));
          $('#pw-new', bg).focus();
          $('[data-pw]', bg).addEventListener('submit', async e => {
            e.preventDefault();
            try {
              await api('PATCH', '/api/admin/users', { username: name, password: $('#pw-new', bg).value });
              closeModal();
              toast(`Mot de passe de ${name} changé`);
            } catch (ex) { $('[data-error]', bg).textContent = ex.message; }
          });
        });
      }));
      $$('[data-wipe]', root).forEach(b => b.addEventListener('click', async () => {
        const name = b.dataset.wipe;
        if (!(await confirmBox(`Effacer les scores de ${name} ?`, 'Toutes ses parties seront retirées du classement.', 'Effacer'))) return;
        try { drawUsers((await api('POST', '/api/admin/reset-scores', { username: name })).users); toast(`Scores de ${name} effacés`); }
        catch (e) { toastError(e.message); }
      }));
      $$('[data-del]', root).forEach(b => b.addEventListener('click', async () => {
        const name = b.dataset.del;
        if (!(await confirmBox(`Supprimer ${name} ?`, 'Le compte et tous ses scores seront supprimés définitivement.', 'Supprimer'))) return;
        try { drawUsers((await api('DELETE', '/api/admin/users', { username: name })).users); toast(`Compte ${name} supprimé`); }
        catch (e) { toastError(e.message); }
      }));
    };
    drawUsers(users);

    $('[data-create]', root).addEventListener('submit', async e => {
      e.preventDefault();
      const name = $('#nu-name', root);
      const pass = $('#nu-pass', root);
      try {
        drawUsers((await api('POST', '/api/admin/users', { username: name.value.trim(), password: pass.value, role: $('#nu-role', root).value })).users);
        toast(`Compte ${name.value.trim()} créé`);
        name.value = ''; pass.value = '';
      } catch (ex) { toastError(ex.message); }
    });

    $('[data-reset-scores]', root).addEventListener('click', async () => {
      const mode = $('#rs-mode', root).value;
      const label = mode === 'all' ? 'de tous les modes' : `du mode ${MODES[mode].name}`;
      if (!(await confirmBox('Réinitialiser le classement ?', `Tous les scores ${label} seront supprimés définitivement.`, 'Réinitialiser'))) return;
      try { drawUsers((await api('POST', '/api/admin/reset-scores', { mode })).users); toast('Classement réinitialisé'); }
      catch (ex) { toastError(ex.message); }
    });

    $('[data-reset-ports]', root).addEventListener('click', async () => {
      if (!(await confirmBox('Restaurer les ports ?', "La liste actuelle sera remplacée par les 27 ports d'origine. Les ajouts et modifications seront perdus.", 'Restaurer'))) return;
      try { await api('POST', '/api/admin/reset-ports'); toast("Liste de ports d'origine restaurée"); }
      catch (ex) { toastError(ex.message); }
    });
  });
}

/* =================================================================== */
/* Demarrage                                                            */
/* =================================================================== */

(async function boot() {
  try {
    const me = await api('GET', '/api/me');
    if (!me.user) {
      if (sessionStorage.getItem('pq_guest')) {
        S.guest = true;
        S.user = GUEST;
        if (location.hash === '#/ports') return showPorts();
        return showLobby();
      }
      return showAuth();
    }
    sessionStorage.removeItem('pq_guest');
    S.user = me.user;
    S.stats = me.stats;
    startEvents();
    if (location.hash === '#/ports') return showPorts();
    if (location.hash === '#/admin' && me.user.root) return showAdmin();
    showLobby();
  } catch {
    showAuth();
  }
})();
