'use strict';

/* =================================================================== */
/* Outils                                                               */
/* =================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $('#app');
/* Animations reduites : preference du systeme, ou reglage du joueur garde sur cet appareil */
let reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches || localStorage.getItem('pq_calm') === '1';
if (localStorage.getItem('pq_calm') === '1') document.documentElement.classList.add('calm');

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt = n => Number(n || 0).toLocaleString('fr-FR');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plural = (n, word, many) => `${fmt(n)} ${n > 1 ? (many || word + 's') : word}`;
const dateFr = ts => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const ordinal = n => `${n}${n === 1 ? 'er' : 'e'}`;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const multText = m => `x${String(m).replace('.', ',')}`;

function ago(ts) {
  if (!ts) return 'jamais';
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

function longClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function durationText(sec) {
  if (sec % 60 === 0) return plural(sec / 60, 'minute');
  if (sec < 60) return `${sec} secondes`;
  return `${Math.floor(sec / 60)} min ${sec % 60}`;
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
  t.className = 'toast' + (opts.error ? ' err' : '') + (opts.kind ? ' ' + opts.kind : '');
  t.innerHTML = (opts.user ? avatar(opts.user) : opts.icon ? `<span class="toast-icon">${opts.icon}</span>` : '') + `<span>${esc(msg)}</span>`;
  $('#toasts').append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(-8px)'; }, opts.long ? 4200 : 2800);
  setTimeout(() => t.remove(), opts.long ? 4600 : 3200);
}
const toastError = msg => toast(msg, { error: true });

function avatar(user, size) {
  const g = window.AVATARS[user.avatar] || window.AVATARS.anchor;
  const s = size ? `--s:${size}px;` : '';
  return `<span class="avatar" style="--c:${esc(user.color)};${s}"><svg viewBox="0 0 24 24">${g}</svg></span>`;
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
  minus: svg('<path d="M5 12h14"/>'),
  key: svg('<circle cx="8" cy="15.5" r="4"/><path d="M10.9 12.6L20 3.5M16.5 7l2.5 2.5M14 9.5l2 2"/>'),
  eraser: svg('<path d="M3 3l18 18M10.5 5H20v9.5M18 18H6a2 2 0 0 1-2-2V6"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'),
  chevronRight: svg('<path d="M9 6l6 6-6 6"/>', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>'),
  ghost: svg('<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.4-1.8L14.3 21 12 19.2 9.7 21l-2.3-1.8z"/><path d="M9.5 10.5h.01M14.5 10.5h.01"/>'),
  users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
};

/* Pictogrammes au trait, colores par le contexte (succes, tuiles, modes) */
const GLYPHS = {
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  flame: '<path d="M12 21c-3.6 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5 3.4-7.8.4 1.6 1.3 2.7 2.3 3.2.2-3.1 1.6-5.6 3.8-7-.3 2.7.7 4.4 2.2 6.2 1.2 1.5 1.8 3 1.8 5.3 0 3.6-3 6.3-7 6.3z"/>',
  heart: '<path d="M12 20.5l-1.3-1.2C6 15.1 3 12.4 3 9a4.5 4.5 0 0 1 9-.9A4.5 4.5 0 0 1 21 9c0 3.4-3 6.1-7.7 10.3z"/>',
  stopwatch: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.7L16.5 9.5"/>',
  swords: '<path d="M4 4l11 11M4 4h3.5M4 4v3.5M13 17l4-4M16 16l4 4M20 4L9 15M20 4h-3.5M20 4v3.5M7 13l4 4M8 16l-4 4"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v14H6.5A1.5 1.5 0 0 0 5 18.5zM5 18.5A1.5 1.5 0 0 0 6.5 20H19v-3M9 7h6M9 10.5h4"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  trophy: '<path d="M7 4h10v5.5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5v1.2A3.3 3.3 0 0 0 7.5 10.5M17 6h2.5v1.2a3.3 3.3 0 0 1-3 3.3M12 14.5V18M8 21h8M9.5 18h5"/>',
  medal: '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 10.2L6 3h4l2 5M15.5 10.2L18 3h-4l-2 5"/><path d="M12 12.3l.8 1.5 1.6.2-1.2 1.1.3 1.6-1.5-.8-1.5.8.3-1.6-1.2-1.1 1.6-.2z"/>',
  chart: '<path d="M4 20V11M10 20V5M16 20v-6M2.5 20.5h19"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M2.5 12h3M18.5 12h3M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5M3 16.5l9 5 9-5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  slump: '<path d="M3 5.5l6 6.5 4-4 8 8.5"/><path d="M15 16.5h6v-6"/>',
  shame: '<circle cx="12" cy="12" r="9"/><path d="M8.3 16.6c1-1.2 2.3-1.9 3.7-1.9s2.7.7 3.7 1.9M8 9.2l2.2 1.2M16 9.2l-2.2 1.2"/>',
  apple: '<path d="M12 8c-1.6-1.1-5.6-1.3-6.9 2.2-1.3 3.6.6 8.9 3.6 10.3 1.2.6 2 0 3.3 0s2.1.6 3.3 0c3-1.4 4.9-6.7 3.6-10.3C17.6 6.7 13.6 6.9 12 8z"/><path d="M12 8c0-2 .9-3.6 2.7-4.6"/>',
};
function glyph(name, cls = '') {
  const body = GLYPHS[name] || window.AVATARS[name] || GLYPHS.star;
  return `<svg class="gl ${cls}" viewBox="0 0 24 24">${body}</svg>`;
}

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
  tap() { this.tone(640, 0.05, { type: 'sine', vol: 0.04 }); },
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
  unlock() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.16, { type: 'sine', vol: 0.07, when: 0.5 + i * 0.07 })); },
  count(final) { this.tone(final ? 1046 : 523, final ? 0.35 : 0.12, { type: 'square', vol: 0.035 }); },
  ring() { [988, 1319, 988, 1319].forEach((f, i) => this.tone(f, 0.09, { type: 'sine', vol: 0.06, when: i * 0.11 })); },
  rival() { this.tone(330, 0.06, { type: 'sine', vol: 0.025 }); },
};

/* =================================================================== */
/* Etat global                                                          */
/* =================================================================== */

const MODES = {
  classic: { name: 'Classique', short: 'Classique', icon: 'heart' },
  sudden: { name: 'Mort subite', short: 'Mort subite', icon: 'skull' },
  chrono: { name: 'Chrono', short: 'Chrono', icon: 'stopwatch' },
  daily: { name: 'Défi du jour', short: 'Défi', icon: 'calendar' },
  review: { name: 'Révision ciblée', short: 'Révision', icon: 'target' },
  duel: { name: 'Duel', short: 'Duel', icon: 'swords' },
};
const PLAY_MODES = ['classic', 'sudden', 'chrono'];
const BOARD_MODES = ['classic', 'sudden', 'chrono', 'daily', 'duel'];
const LEVEL_NAMES = { 1: 'Débutant', 2: 'Confirmé', 3: 'Expert' };
const LEVEL_MULT = { 1: 1, 2: 1.5, 3: 2 };

function modeDesc(m) {
  const c = S.config;
  if (m === 'classic') return 'Trois vies, tous les ports du palier y passent. Les vies restantes rapportent un bonus.';
  if (m === 'sudden') return 'Une seule vie. La moindre erreur met fin à la partie.';
  return `${durationText(c.chronoSeconds || 120)} pour en enchaîner un maximum.${c.chronoPenalty ? ` Une erreur coûte ${c.chronoPenalty} secondes.` : ''}`;
}

const GUEST = { username: 'Invité', avatar: 'ghost', color: '#c8ced6', guest: true };

const S = {
  guest: false,
  user: null,
  perms: {},
  config: {},
  stats: {},
  daily: null,
  ach: { unlocked: 0, total: 0 },
  mastery: null,
  scopes: [],
  meta: null,
  overview: null,
  view: null,
  board: { mode: 'classic', period: 'week', scope: null, level: Number(localStorage.getItem('pq_level')) || 1 },
  level: Number(localStorage.getItem('pq_level')) || 1,
  timers: [],
  game: null,
  ports: [],
  events: null,
  duelPlayers: null,
  duelEnds: {},
};

function guestPerms() {
  const c = S.config;
  return { mode_classic: true, mode_sudden: true, mode_chrono: true, mode_daily: !!c.daily, mode_review: false, level_2: true, level_3: true, hints: !!c.hints };
}

function applyMe(me) {
  S.config = me.config || S.config;
  if (!me.user) return;
  S.user = me.user;
  S.perms = me.perms || {};
  S.stats = me.stats || {};
  S.daily = me.daily || null;
  S.ach = me.achievements || S.ach;
  S.mastery = me.mastery || null;
  S.scopes = me.scopes || [];
  S.tracks = me.tracks || [];
}

const teamChips = teams => (teams || []).map(t => `<span class="team-chip" style="--c:${esc(t.color)}"><i></i>${esc(t.name)}</span>`).join('');
const teamOfScope = s => (S.user?.teams || []).find(t => 'g' + t.id === s);

async function refreshMe() {
  const me = await api('GET', '/api/me');
  S.config = me.config || S.config;
  if (S.guest) { S.daily = me.daily; S.perms = guestPerms(); return me; }
  if (!me.user) return null;
  applyMe(me);
  return me;
}

const levelAllowed = l => l === 1 || (l === 2 && S.perms.level_2) || (l === 3 && S.perms.level_2 && S.perms.level_3);

let keyHandler = null;
document.addEventListener('keydown', e => {
  if ($('.modal-bg')) {
    if (e.key === 'Escape' && !$('.modal-bg').dataset.locked) closeModal();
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
    btn.disabled = sel.disabled;
    btn.setAttribute('aria-haspopup', 'listbox');
    if (sel.getAttribute('aria-label')) btn.setAttribute('aria-label', sel.getAttribute('aria-label'));
    if (sel.id) {
      btn.id = sel.id + '-dd';
      const lab = $(`label[for="${sel.id}"]`, root);
      if (lab) lab.htmlFor = btn.id;
    }
    wrap.append(btn);
    const sync = () => {
      const o = sel.selectedOptions[0];
      const dot = o && o.dataset.color ? `<i class="dd-dot" style="--c:${esc(o.dataset.color)}"></i>` : '';
      btn.innerHTML = `<span>${dot}${esc(o?.text || '')}</span>${ICONS.chevron}`;
    };
    sync();
    sel.addEventListener('sync', sync);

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
      if (sel.options[i].disabled) return;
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
      menu.innerHTML = [...sel.options].map((o, i) => {
        const dot = o.dataset.color ? `<i class="dd-dot" style="--c:${esc(o.dataset.color)}"></i>` : '';
        return `<button type="button" role="option" class="dd-opt${i === sel.selectedIndex ? ' selected' : ''}" data-i="${i}" ${o.disabled ? 'disabled' : ''}><span>${dot}${esc(o.text)}</span>${ICONS.tick}</button>`;
      }).join('');
      wrap.append(menu);
      wrap.classList.add('open');
      const r = btn.getBoundingClientRect();
      if (innerHeight - r.bottom < menu.offsetHeight + 16 && r.top > menu.offsetHeight + 16) menu.classList.add('up');
      if (r.left + menu.offsetWidth > innerWidth - 10) menu.classList.add('right');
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
  document.body.dataset.view = view;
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
    Duel.room = null;
    Duel.incoming = null;
    Duel.dock();
    showAuth();
  });
}

function pageHead(title, sub, right = '') {
  return `
    <div class="page-head">
      <div>
        <button class="btn soft small" data-back>${ICONS.back} Accueil</button>
        <h1>${title}</h1>
        ${sub ? `<p>${sub}</p>` : ''}
      </div>
      ${right}
    </div>`;
}

function enterGuest() {
  sessionStorage.setItem('pq_guest', '1');
  S.guest = true;
  S.user = GUEST;
  S.stats = {};
  S.perms = guestPerms();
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
      const [ov] = await Promise.all([api('GET', overviewUrl()), refreshMe()]);
      S.overview = ov;
      updateLobbyNumbers();
      loadBoard();
    } catch { /* ignore */ }
  }, 300);
}

function startEvents() {
  if (S.events || S.guest || !window.EventSource) return;
  const es = new EventSource('/api/events');
  S.events = es;
  const on = (type, fn) => es.addEventListener(type, e => { try { fn(JSON.parse(e.data || '{}')); } catch (err) { console.error(err); } });
  on('ports', d => {
    if (S.view === 'ports') reloadPorts(d.action !== 'delete' ? d.port : null);
    softRefreshLobby();
    if (d.by && d.by !== S.user?.username && S.view !== 'game' && S.perms.board_global) {
      const text = {
        add: `${d.by} a ajouté le port ${d.port}`,
        edit: `${d.by} a modifié le port ${d.port}`,
        delete: `${d.by} a supprimé le port ${d.port}`,
        reset: `${d.by} a restauré la liste de ports d'origine`,
      }[d.action];
      if (text) toast(text);
    }
  });
  on('scores', d => {
    softRefreshLobby();
    if (d.record && d.username !== S.user?.username && S.view !== 'game' && S.perms.board_global) {
      toast(`${d.username} établit un nouveau record en ${MODES[d.mode].name}${d.level ? ` ${LEVEL_NAMES[d.level]}` : ''} : ${fmt(d.score)}`, { long: true, icon: glyph('trophy') });
    }
  });
  on('players', softRefreshLobby);
  on('achievements', async d => {
    try { S.meta = await api('GET', '/api/meta'); } catch { return; }
    if (S.view === 'ach') showAchievements();
    if (d.by && d.by !== S.user?.username && d.action === 'add' && S.view !== 'game' && S.config.achievements) {
      toast(`Nouveau succès à débloquer : ${d.name}`, { icon: glyph('medal') });
    }
  });
  on('config', async () => {
    const before = JSON.stringify(S.perms);
    try { await refreshMe(); } catch { return; }
    if (JSON.stringify(S.perms) === before) return;
    if (S.view === 'game') return;
    toast('Tes droits viennent d\'être mis à jour', { icon: glyph('shield') });
    if (S.view === 'lobby') renderLobby();
    else if (S.view === 'admin' && !S.user.super) showLobby();
    else if (S.view === 'ports') showPorts();
  });
  on('presence', () => Duel.presence());
  on('duel-invite', d => Duel.onInvite(d));
  on('duel-cancel', d => Duel.onCancel(d));
  on('duel-room', d => Duel.onRoom(d));
  on('duel-closed', d => Duel.onClosed(d));
  on('duel-start', d => Duel.onStart(d));
  on('duel-progress', d => Duel.onProgress(d));
  on('duel-end', d => Duel.onEnd(d));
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
  let ov = null;
  try { [ov] = await Promise.all([api('GET', '/api/overview'), refreshMe()]); } catch { /* serveur injoignable */ }
  const cfg = S.config;
  if (tab === 'register' && cfg.registration === false) tab = 'login';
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
        ${cfg.registration === false
          ? '<div class="auth-alt">Les comptes sont créés par un administrateur.</div>'
          : `<div class="auth-alt">${login ? 'Pas encore de compte ?' : 'Déjà inscrit ?'} <button class="switch-link" data-switch>${login ? 'Créer un compte' : 'Se connecter'}</button></div>`}
        ${cfg.guest === false ? '' : '<div class="guest-line"><button class="guest-link" data-guest>Jouer en mode invité (pas de compte mais pas de tableau des scores)</button></div>'}`;
      const user = $('#f-user', card);
      const pass = $('#f-pass', card);
      const err = $('[data-error]', card);
      if (!login) {
        const name = () => user.value.trim() || 'Ton pseudo';
        $('[data-register]', card).innerHTML = lookPicker(look, name);
        const refresh = bindLookPicker($('[data-register]', card), look, name);
        user.addEventListener('input', refresh);
      }
      $('[data-switch]', card)?.addEventListener('click', () => draw(login ? 'register' : 'login'));
      $('[data-guest]', card)?.addEventListener('click', enterGuest);
      $('form', card).addEventListener('submit', async e => {
        e.preventDefault();
        err.textContent = '';
        const btn = $('button[type=submit]', card);
        btn.disabled = true;
        try {
          const body = { username: user.value.trim(), password: pass.value };
          if (!login) Object.assign(body, look);
          await api('POST', login ? '/api/login' : '/api/register', body);
          sessionStorage.removeItem('pq_guest');
          S.guest = false;
          await refreshMe();
          Sound.end(true);
          stopEvents();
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

/* Records de l'accueil : ceux du palier choisi */
const overviewUrl = () => `/api/overview?level=${S.level || 0}`;

function modeFoot(m) {
  const rec = S.overview?.modes?.[m]?.record;
  const mine = S.stats?.[m]?.levels?.[S.level]?.best;
  if (S.guest) return '<div><span>Mode invité</span><b>Non enregistré</b></div>';
  if (S.scopes[0] === 'self') return `<div><span>Ton meilleur</span><b>${mine != null ? fmt(mine) : 'Aucun'}</b></div>`;
  return `
    <div><span>Record</span><b>${rec ? fmt(rec.score) : 'Libre'}</b></div>
    <div><span>Ton meilleur</span><b>${mine != null ? fmt(mine) : 'Aucun'}</b></div>`;
}

async function showLobby() {
  try {
    if (S.guest) await refreshMe();
    else {
      const [ov, me] = await Promise.all([api('GET', overviewUrl()), refreshMe()]);
      S.overview = ov;
      if (!me) return showAuth();
    }
  } catch (e) {
    if (e.status === 401) return showAuth();
    toastError('Serveur injoignable');
  }
  startEvents();
  renderLobby();
}

function scopeLabel(s) {
  if (s === 'global') return 'Tout le monde';
  if (s[0] === 'g') return teamOfScope(s)?.name || 'Mon groupe';
  return 'Mes scores';
}

function dailyCard() {
  const d = S.daily;
  if (!d || !S.perms.mode_daily) return '';
  const now = new Date();
  const month = now.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
  const played = !S.guest && d.played;
  const streak = d.streak || 0;
  let cta;
  if (!played) cta = '<button class="btn daily-go" data-daily-go>Relever le défi</button>';
  else if (!played.total) cta = '<div class="daily-done"><b>Abandonné</b><small>Reviens demain</small></div>';
  else cta = `<div class="daily-done"><b>${fmt(played.score)}</b><small>${played.rank ? `${ordinal(played.rank)} du jour` : `${played.correct} sur ${played.total}`}</small></div>`;
  return `
    <section class="card daily${played ? ' played' : ''}">
      <div class="cal"><span>${esc(month)}</span><b>${now.getDate()}</b></div>
      <div class="daily-main">
        <div class="daily-top">
          <h3>Défi du jour</h3>
          ${streak ? `<span class="streak" title="Défis relevés d'affilée">${ICONS.flame}${plural(streak, 'jour')} de suite</span>` : ''}
        </div>
        <p>${d.questions} questions, les mêmes pour tout le monde.${S.guest ? '' : ' Une seule tentative.'}</p>
        <span class="daily-next">Nouveau défi dans <b data-daily-count>${longClock(d.nextAt - Date.now())}</b></span>
      </div>
      <div class="daily-cta">${cta}</div>
    </section>`;
}

function levelPicker() {
  if (!PLAY_MODES.some(m => S.perms['mode_' + m])) return '';
  if (!levelAllowed(S.level)) S.level = 1;
  return `
    <div class="levels">
      <span class="levels-label">${glyph('layers')}Palier</span>
      <div class="level-switch" data-levels style="--i:${S.level - 1}">
        <i class="level-thumb"></i>
        ${[1, 2, 3].map(l => `
          <button data-level="${l}" ${levelAllowed(l) ? '' : 'disabled'} class="${l === S.level ? 'on' : ''}" title="${esc(S.meta?.levels?.[l]?.desc || '')}">
            <b>${levelAllowed(l) ? '' : ICONS.lock}${LEVEL_NAMES[l]}</b><small>${multText(LEVEL_MULT[l])}</small>
          </button>`).join('')}
      </div>
    </div>`;
}

function masteryBar(m) {
  if (!m || !m.total) return '';
  const w = k => `${(m[k] / m.total) * 100}%`;
  return `<span class="mbar"><i class="ms" style="width:${w('mastered')}"></i><i class="ml" style="width:${w('learning')}"></i><i class="mw" style="width:${w('weak')}"></i></span>`;
}

function trainingTiles() {
  if (S.guest || S.user.root) return '';
  const p = S.perms;
  const m = S.mastery;
  const tiles = [];
  if (p.mode_review) tiles.push(`
    <button class="ftile ft-review" data-review>
      <span class="ftile-icon">${glyph('target')}</span>
      <b>Révision ciblée</b>
      <small>${m && m.weak ? `${plural(m.weak, 'port')} à revoir en priorité` : 'Tes points faibles en priorité'}</small>
      ${masteryBar(m)}
    </button>`);
  if (p.duel) tiles.push(`
    <button class="ftile ft-duel" data-duel>
      <span class="ftile-icon">${glyph('swords')}</span>
      <b>Duel en direct</b>
      <small data-online><span class="live-dot"></span>Recherche des joueurs</small>
    </button>`);
  tiles.push(`
    <button class="ftile ft-progress" data-progress>
      <span class="ftile-icon">${glyph('chart')}</span>
      <b>Ma progression</b>
      <small>${m ? `${m.mastered} sur ${m.total} ports maîtrisés` : 'Port par port'}</small>
    </button>`);
  if (S.config.achievements) tiles.push(`
    <button class="ftile ft-ach" data-ach>
      <span class="ftile-icon">${glyph('medal')}</span>
      <b>Succès</b>
      <small>${S.ach.unlocked} sur ${S.ach.total} débloqués</small>
      <span class="mbar"><i class="mg" style="width:${pct(S.ach.unlocked, S.ach.total)}%"></i></span>
    </button>`);
  return `<div class="ftiles">${tiles.join('')}</div>`;
}

function renderLobby() {
  if (location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');
  const guest = S.guest;
  const root = !guest && S.user.root;
  const scopes = guest ? [] : S.scopes;
  if (!scopes.includes(S.board.scope)) S.board.scope = scopes[0] || null;
  const modes = PLAY_MODES.filter(m => S.perms['mode_' + m]);
  const self = scopes[0] === 'self';

  const beatCard = guest ? `
      <section class="card info-card">
        <div class="trophy">${ICONS.ghost}</div>
        <div><b>Tu joues en mode invité</b><span>Tes parties ne sont pas enregistrées et le classement n'est pas visible.</span></div>
        ${S.config.registration === false ? '' : '<button class="btn small" data-signup>Créer un compte</button>'}
      </section>` : `
      <section class="card beat">
        <div class="trophy">${ICONS.trophy}</div>
        <div class="beat-main">
          <div class="beat-top">
            <span class="beat-title" data-beat-title>Score à battre</span>
            <div class="pills">${PLAY_MODES.map(m => `<button data-beat="${m}">${MODES[m].name}</button>`).join('')}</div>
          </div>
          <div class="beat-score" data-beat-score>0</div>
          <div class="beat-holder" data-beat-holder></div>
        </div>
      </section>`;

  const rootCard = root ? `
      <section class="card info-card root-card">
        <div class="trophy">${glyph('crown')}</div>
        <div><b>Compte root</b><span>Ce compte administre Port Quiz et ne participe pas aux parties.</span></div>
        <button class="btn small" data-go-admin>Administration</button>
      </section>` : '';

  const rankingCard = guest ? `
    <aside class="card ranking">
      <div class="ranking-head"><h2>Classement</h2></div>
      <div class="empty">${ICONS.lock}<div>Le classement n'est pas disponible en mode invité.<br>Crée un compte pour enregistrer tes scores.</div></div>
    </aside>` : `
    <aside class="card ranking">
      <div class="ranking-head">
        <div class="ranking-title">
          <h2 data-rtitle>Classement</h2>
          ${scopes.length > 1 ? `<div class="segmented small" data-scopes>${scopes.map(s => `<button data-scope="${s}">${esc(scopeLabel(s))}</button>`).join('')}</div>` : ''}
        </div>
        <div class="ranking-controls">
          <div class="segmented" data-bmodes>${BOARD_MODES.map(m => `<button data-bmode="${m}">${MODES[m].short}</button>`).join('')}</div>
          <div class="segmented" data-periods></div>
        </div>
        <div class="segmented small board-levels" data-blevels>
          ${[0, 1, 2, 3].map(l => `<button data-blevel="${l}">${l ? LEVEL_NAMES[l] : 'Tous'}</button>`).join('')}
        </div>
      </div>
      <ol class="rows" data-rows></ol>
      <div class="ranking-foot" data-me></div>
    </aside>`;

  const tiles = [];
  tiles.push(`
    <button class="tile" data-go-ports>
      <span class="tile-icon">${ICONS.list}</span>
      <span><b>Liste des ports</b><small>${S.user.admin ? 'Consulter et modifier' : 'Consulter'} les ports et leurs paliers</small></span>
    </button>`);
  if (!guest && S.tracks?.length) tiles.push(`
    <button class="tile" data-go-group>
      <span class="tile-icon blue">${glyph('users')}</span>
      <span><b>${S.tracks.length > 1 ? 'Mes groupes' : 'Mon groupe'}</b><small>Suivre la progression de ${S.tracks.length > 1 ? plural(S.tracks.length, 'groupe') : esc(S.tracks[0].name)}</small></span>
    </button>`);
  if (!guest && S.user.super && !root) tiles.push(`
    <button class="tile" data-go-admin>
      <span class="tile-icon gold">${ICONS.shield}</span>
      <span><b>Administration</b><small>Joueurs, groupes, droits et réglages</small></span>
    </button>`);

  mount('lobby', `
  ${topbar()}
  <main class="wrap lobby">
    <div>
      ${rootCard}
      ${root ? '' : beatCard}
      ${root ? '' : dailyCard()}
      ${root ? '' : levelPicker()}
      ${modes.length ? `
      <div class="modes" style="--n:${modes.length}">
        ${modes.map(m => `
          <button class="mode ${m}" data-mode="${m}">
            ${modeArt(m)}
            <h3>${MODES[m].name}</h3>
            <p>${modeDesc(m)}</p>
            <div class="mode-foot" data-foot="${m}">${modeFoot(m)}</div>
          </button>`).join('')}
      </div>` : (root ? '' : `<p class="note">${ICONS.lock} Aucun mode classique ne t'est ouvert pour le moment.</p>`)}
      ${trainingTiles()}
      <div class="shortcuts">${tiles.join('')}</div>
    </div>
    ${rankingCard}
  </main>`, el => {
    bindTopbar(el);
    $$('[data-mode]', el).forEach(b => b.addEventListener('click', () => startGame(b.dataset.mode)));
    $('[data-go-ports]', el).addEventListener('click', () => showPorts());
    $$('[data-go-admin]', el).forEach(b => b.addEventListener('click', () => showAdmin()));
    $('[data-go-group]', el)?.addEventListener('click', () => showGroup());
    $('[data-daily-go]', el)?.addEventListener('click', () => startGame('daily'));
    $('[data-review]', el)?.addEventListener('click', () => startGame('review'));
    $('[data-duel]', el)?.addEventListener('click', () => showDuelLobby());
    $('[data-progress]', el)?.addEventListener('click', () => showProgress());
    $('[data-ach]', el)?.addEventListener('click', () => showAchievements());
    $$('[data-bmode]', el).forEach(b => b.addEventListener('click', () => {
      S.board.mode = b.dataset.bmode;
      S.board.period = S.board.mode === 'daily' ? 'day' : (S.board.period === 'day' ? 'week' : S.board.period);
      loadBoard();
    }));
    $$('[data-scope]', el).forEach(b => b.addEventListener('click', () => { S.board.scope = b.dataset.scope; loadBoard(); }));
    $$('[data-blevel]', el).forEach(b => b.addEventListener('click', () => { S.board.level = Number(b.dataset.blevel); loadBoard(); }));
    $('[data-signup]', el)?.addEventListener('click', () => leaveGuest('register'));
    $$('[data-level]', el).forEach(b => b.addEventListener('click', () => {
      const l = Number(b.dataset.level);
      if (!levelAllowed(l)) return;
      S.level = l;
      localStorage.setItem('pq_level', String(l));
      $('[data-levels]', el).style.setProperty('--i', l - 1);
      $$('[data-level]', el).forEach(x => x.classList.toggle('on', x === b));
      Sound.tap();
      /* Le classement et les records suivent le palier choisi */
      S.board.level = l;
      if (!guest) {
        loadBoard();
        api('GET', overviewUrl()).then(ov => { if (S.level === l) { S.overview = ov; updateLobbyNumbers(); } }).catch(() => {});
      }
      updateLobbyNumbers();
    }));
    if (S.daily && $('[data-daily-count]', el)) {
      const tick = () => {
        const left = S.daily.nextAt - Date.now();
        const c = $('[data-daily-count]');
        if (c) c.textContent = longClock(left);
        if (left <= 0) { clearTimers(); setTimeout(showLobby, 1500); }
      };
      S.timers.push(setInterval(tick, 1000));
    }
    if (!guest) {
      loadBoard();
      if (!root) runBeat(el);
      Duel.presence();
    }
    keyHandler = e => {
      if (e.target.matches('input')) return;
      const i = ['1', '2', '3'].indexOf(e.key);
      if (i >= 0 && modes[i]) startGame(modes[i]);
    };
  });
}

function updateLobbyNumbers() {
  if (S.view !== 'lobby') return;
  for (const m of PLAY_MODES) {
    const f = $(`[data-foot="${m}"]`);
    if (f) f.innerHTML = modeFoot(m);
  }
  S.beatRedraw?.(false);
}

function runBeat(root) {
  let i = 0;
  let lastScore = 0;
  const draw = (animate = true) => {
    if (!root.isConnected) return;
    const m = PLAY_MODES[i % PLAY_MODES.length];
    const info = S.overview?.modes?.[m] || {};
    const pick = info.week || info.record;
    const self = S.scopes[0] === 'self';
    const group = teamOfScope(S.scopes[0]);
    $$('[data-beat]', root).forEach(b => b.classList.toggle('on', b.dataset.beat === m));
    $('[data-beat-title]', root).textContent = self
      ? (info.week ? 'Ton record cette semaine' : 'Ton record à battre')
      : `${info.week ? 'Score à battre cette semaine' : 'Record à battre'}${group ? ` dans ${group.name}` : ''}`;
    const scoreEl = $('[data-beat-score]', root);
    const target = pick ? pick.score : 0;
    countUp(scoreEl, animate ? 0 : lastScore, target, animate ? 700 : 0);
    lastScore = target;
    const holder = $('[data-beat-holder]', root);
    holder.innerHTML = pick
      ? `${avatar(pick)}<span><b>${esc(pick.username)}</b>, ${ago(pick.created_at)}${pick.level ? ` <span class="lvl-tag l${pick.level}">${LEVEL_NAMES[pick.level]}</span>` : ''}</span>`
      : `<span>${self ? 'Pas encore de score dans ce mode.' : 'Personne pour le moment. La place est libre.'}</span>`;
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
    i = PLAY_MODES.indexOf(b.dataset.beat);
    draw();
    clearInterval(timer);
    timer = setInterval(next, 7000);
    S.timers.push(timer);
  }));
  S.beatRedraw = draw;
  draw();
}

const canOpenProfile = username => !S.guest && (username === S.user.username || S.user.super || S.perms.see_profiles || S.perms.track_group);

async function loadBoard() {
  const { mode, scope } = S.board;
  const level = mode === 'daily' ? 0 : S.board.level || 0;
  const periods = mode === 'daily' ? [['day', "Aujourd'hui"], ['week', '7 jours'], ['all', 'Toujours']] : [['week', '7 jours'], ['all', 'Toujours']];
  if (!periods.some(p => p[0] === S.board.period)) S.board.period = periods[0][0];
  const period = S.board.period;
  const pbox = $('[data-periods]');
  if (pbox) {
    pbox.innerHTML = periods.map(([k, l]) => `<button data-period="${k}" class="${k === period ? 'on' : ''}">${l}</button>`).join('');
    $$('[data-period]', pbox).forEach(b => b.addEventListener('click', () => { S.board.period = b.dataset.period; loadBoard(); }));
  }
  $$('[data-bmode]').forEach(b => b.classList.toggle('on', b.dataset.bmode === mode));
  $$('[data-scope]').forEach(b => b.classList.toggle('on', b.dataset.scope === scope));
  const lbox = $('[data-blevels]');
  if (lbox) {
    lbox.hidden = mode === 'daily';
    $$('[data-blevel]', lbox).forEach(b => b.classList.toggle('on', Number(b.dataset.blevel) === level));
  }
  const title = $('[data-rtitle]');
  if (title) title.textContent = scope === 'self' ? 'Mes scores' : teamOfScope(scope) ? 'Classement du groupe' : 'Classement';
  const list = $('[data-rows]');
  if (!list) return;
  try {
    const r = await api('GET', `/api/leaderboard?mode=${mode}&period=${period}&scope=${scope || ''}&level=${level}`);
    if (S.board.mode !== mode || S.board.period !== period || S.board.scope !== scope || (mode !== 'daily' && (S.board.level || 0) !== level) || !list.isConnected) return;
    const sum = mode === 'daily' && period !== 'day';
    const duel = mode === 'duel';
    const detail = row => duel
      ? `${plural(row.games, 'duel')}, ${Math.round(row.score / row.games * 100)} % de victoires`
      : `${sum ? plural(row.games, 'défi') : plural(row.games, 'partie')}${row.level && !level ? `, record en ${LEVEL_NAMES[row.level]}` : ''}`;
    list.innerHTML = r.rows.length
      ? r.rows.map((row, i) => `
        <li class="row${row.username === S.user.username ? ' me' : ''}${canOpenProfile(row.username) ? ' clickable' : ''}" data-player="${esc(row.username)}" style="animation-delay:${i * 30}ms">
          <span class="rank">${i + 1}</span>
          ${avatar(row)}
          <span class="row-name">${esc(row.username)}<small>${detail(row)}</small>${row.teams?.length ? `<span class="row-teams">${row.teams.map(t => `<span class="gchip" style="--c:${esc(t.color)}"><i></i>${esc(t.name)}</span>`).join('')}</span>` : ''}</span>
          <span class="row-score">${fmt(row.score)}${duel ? `<small>victoire${row.score > 1 ? 's' : ''}</small>` : ''}</span>
        </li>`).join('')
      : `<li class="empty">${ICONS.trophy}<div>${duel ? 'Aucun duel joué' : 'Aucun score'} ${period === 'day' ? "aujourd'hui" : period === 'week' ? 'cette semaine' : 'pour le moment'}.<br>${scope === 'self' ? 'Lance une partie pour commencer.' : 'Sois le premier à t\'inscrire ici.'}</div></li>`;
    $$('.row.clickable', list).forEach(li => li.addEventListener('click', () => openPlayer(li.dataset.player)));
    const foot = $('[data-me]');
    if (scope === 'self') {
      foot.innerHTML = `<span class="private-note">${ICONS.lock} Classement privé, seuls tes scores sont visibles</span>`;
      return;
    }
    foot.hidden = !!S.user.root;
    if (r.hidden) {
      foot.innerHTML = `<span class="private-note">${ICONS.lock} Tu as choisi de ne pas apparaître dans ce groupe</span>`;
      return;
    }
    foot.innerHTML = r.me
      ? `<span>Ta place</span><span><b>${ordinal(r.me.rank)}</b> avec ${duel ? plural(r.me.score, 'victoire') : `${fmt(r.me.score)} points`}</span>`
      : `<span>Tu n'es pas encore classé en ${MODES[mode].name}${level ? ` ${LEVEL_NAMES[level]}` : ''}</span>`;
  } catch {
    list.innerHTML = '<li class="empty">Classement indisponible</li>';
  }
}

/* =================================================================== */
/* Modales                                                              */
/* =================================================================== */

function modal(html, bind, opts = {}) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  if (opts.locked) bg.dataset.locked = '1';
  bg.innerHTML = `<div class="modal${opts.wide ? ' wide' : ''}${opts.cls ? ' ' + opts.cls : ''}" role="dialog" aria-modal="true">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg && !opts.locked) closeModal(); });
  document.body.append(bg);
  $$('[data-close]', bg).forEach(b => b.addEventListener('click', closeModal));
  if (bind) bind(bg);
  enhanceSelects(bg);
  return bg;
}
/* =================================================================== */
/* Reglages du joueur                                                   */
/* =================================================================== */

const AN_HELP = {
  false: 'La partie attend que tu appuies sur Entrée ou que tu cliques, le temps de lire l\'explication. Le chrono est en pause pendant ce temps.',
  true: 'L\'explication reste 5 secondes, puis la partie continue toute seule. Le chrono est en pause pendant ce temps.',
};

async function openSettings() {
  const root = !!S.user?.root;
  const groups = root || S.user?.isolated ? [] : S.user?.teams || [];
  const showGlobal = root ? null : S.user?.showGlobal ?? null;
  let others = 0;
  try { others = (await api('GET', '/api/me/sessions')).others; } catch { /* compteur indisponible */ }
  const toggleRow = (key, title, desc, on) => `
    <label class="perm">
      <span><b>${title}</b><small>${desc}</small></span>
      <span class="toggle"><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><i></i></span>
    </label>`;
  modal(`
    <div class="modal-head">
      <h2>Réglages</h2>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    ${root ? '' : `
    <section class="set-block">
      <h3>Partie</h3>
      <div class="field">
        <span class="label">Après une mauvaise réponse</span>
        <div class="segmented wide-seg" data-autonext>
          <button type="button" data-an="0">J'appuie sur Entrée</button>
          <button type="button" data-an="1">Suite auto après 5 s</button>
        </div>
        <small class="muted set-help" data-an-help></small>
      </div>
    </section>`}
    ${groups.length || showGlobal !== null ? `
    <section class="set-block">
      <h3>Visibilité</h3>
      <p class="muted set-help">Dans un groupe où tu n'apparais pas, ton nom et tes scores disparaissent de son classement et tu ne peux ni défier ni être défié par ses membres. Les duels ne se jouent qu'entre joueurs d'un même groupe.</p>
      ${showGlobal !== null ? `
      <label class="perm">
        <span><b>Classement de tout le monde</b><small>Apparaître dans le classement commun à tous les joueurs</small></span>
        <span class="toggle"><input type="checkbox" data-global ${showGlobal ? 'checked' : ''}><i></i></span>
      </label>` : ''}
      ${groups.length > 1 ? `<div class="vis-quick"><button type="button" class="btn soft small" data-vis-all="1">Partout</button><button type="button" class="btn soft small" data-vis-all="0">Nulle part</button></div>` : ''}
      ${groups.map(t => `
      <label class="perm">
        <span><b><span class="gchip" style="--c:${esc(t.color)}"><i></i>${esc(t.name)}</span></b><small>Apparaître dans le classement et les duels du groupe</small></span>
        <span class="toggle"><input type="checkbox" data-vis="${t.id}" ${t.hidden ? '' : 'checked'}><i></i></span>
      </label>`).join('')}
    </section>` : ''}
    <section class="set-block">
      <h3>Affichage et son</h3>
      ${toggleRow('sound', 'Sons', 'Petits effets sonores pendant les parties et à l\'accueil.', Sound.on)}
      ${toggleRow('calm', 'Animations réduites', 'Moins de mouvements à l\'écran. Réglage propre à cet appareil.', document.documentElement.classList.contains('calm'))}
    </section>
    <section class="set-block">
      <h3>Compte</h3>
      ${root ? '<p class="muted">Le mot de passe root se change dans la configuration du serveur.</p>' : `
      <form class="pw-form" data-pwform novalidate>
        <div class="field"><label for="pw-cur">Mot de passe actuel</label><input class="input" id="pw-cur" type="password" autocomplete="current-password" maxlength="128"></div>
        <div class="pw-grid">
          <div class="field"><label for="pw-new">Nouveau mot de passe</label><input class="input" id="pw-new" type="password" autocomplete="new-password" maxlength="128"></div>
          <div class="field"><label for="pw-new2">Confirmation</label><input class="input" id="pw-new2" type="password" autocomplete="new-password" maxlength="128"></div>
        </div>
        <div class="form-error" data-pwerr></div>
        <button class="btn soft" type="submit">${glyph('key')} Changer le mot de passe</button>
      </form>`}
      <div class="sessions-row">
        <span><b>Autres appareils</b><small data-others>${others ? `Connecté sur ${others} autre${others > 1 ? 's' : ''} appareil${others > 1 ? 's' : ''}` : 'Aucun autre appareil connecté'}</small></span>
        <button class="btn soft small" data-logout-others ${others ? '' : 'disabled'}>Les déconnecter</button>
      </div>
    </section>
  `, bg => {
    let autoNext = !!S.user.autoNext;
    const paintAn = () => {
      $$('[data-an]', bg).forEach(b => b.classList.toggle('on', (b.dataset.an === '1') === autoNext));
      const help = $('[data-an-help]', bg);
      if (help) help.textContent = AN_HELP[autoNext];
    };
    paintAn();
    $$('[data-an]', bg).forEach(b => b.addEventListener('click', async () => {
      const next = b.dataset.an === '1';
      if (next === autoNext) return;
      autoNext = next;
      paintAn();
      try {
        const r = await api('PATCH', '/api/me', { autoNext });
        S.user = r.user;
        toast(autoNext ? 'Suite automatique après 5 secondes' : 'La partie attendra Entrée ou un clic');
      } catch (e) { autoNext = !autoNext; paintAn(); toastError(e.message); }
    }));
    const saveVisibility = async () => {
      const boxes = $$('[data-vis]', bg);
      const hiddenTeams = boxes.filter(b => !b.checked).map(b => Number(b.dataset.vis));
      try {
        const r = await api('PATCH', '/api/me', { hiddenTeams });
        S.user = r.user;
        toast(!hiddenTeams.length ? 'Tu apparais dans tous tes groupes'
          : hiddenTeams.length === boxes.length ? 'Tu n\'apparais plus dans aucun groupe'
          : `Masqué dans ${plural(hiddenTeams.length, 'groupe')}`);
        loadBoard();
      } catch (ex) { toastError(ex.message); }
    };
    $$('[data-vis]', bg).forEach(b => b.addEventListener('change', saveVisibility));
    $('[data-global]', bg)?.addEventListener('change', async e => {
      try {
        const r = await api('PATCH', '/api/me', { showGlobal: e.target.checked });
        S.user = r.user;
        toast(e.target.checked ? 'Tu apparais dans le classement de tout le monde' : 'Tu n\'apparais plus dans le classement de tout le monde');
        loadBoard();
      } catch (ex) { e.target.checked = !e.target.checked; toastError(ex.message); }
    });
    $$('[data-vis-all]', bg).forEach(b => b.addEventListener('click', () => {
      const on = b.dataset.visAll === '1';
      const boxes = $$('[data-vis]', bg);
      if (boxes.every(x => x.checked === on)) return;
      boxes.forEach(x => { x.checked = on; });
      saveVisibility();
    }));
    $('[data-set="sound"]', bg).addEventListener('change', e => {
      if (e.target.checked !== Sound.on) Sound.toggle();
      const top = $('[data-sound]');
      if (top) top.innerHTML = Sound.on ? ICONS.soundOn : ICONS.soundOff;
      if (Sound.on) Sound.tap();
    });
    $('[data-set="calm"]', bg).addEventListener('change', e => {
      const on = e.target.checked;
      localStorage.setItem('pq_calm', on ? '1' : '0');
      document.documentElement.classList.toggle('calm', on);
      reducedMotion = on || matchMedia('(prefers-reduced-motion: reduce)').matches;
    });
    $('[data-pwform]', bg)?.addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('[data-pwerr]', bg);
      const cur = $('#pw-cur', bg).value;
      const nw = $('#pw-new', bg).value;
      err.textContent = '';
      if (!cur || !nw) { err.textContent = 'Remplis les trois champs.'; return; }
      if (nw.length < 6) { err.textContent = 'Le nouveau mot de passe doit faire 6 caractères minimum.'; return; }
      if (nw !== $('#pw-new2', bg).value) { err.textContent = 'La confirmation ne correspond pas au nouveau mot de passe.'; return; }
      try {
        await api('POST', '/api/me/password', { current: cur, next: nw });
        $$('#pw-cur, #pw-new, #pw-new2', bg).forEach(i => { i.value = ''; });
        $('[data-others]', bg).textContent = 'Aucun autre appareil connecté';
        $('[data-logout-others]', bg).disabled = true;
        toast('Mot de passe changé. Tes autres appareils sont déconnectés.', { long: true });
      } catch (ex) { err.textContent = ex.message; }
    });
    $('[data-logout-others]', bg).addEventListener('click', async e => {
      try {
        const r = await api('POST', '/api/me/logout-others');
        e.target.disabled = true;
        $('[data-others]', bg).textContent = 'Aucun autre appareil connecté';
        toast(r.closed ? `${plural(r.closed, 'appareil')} déconnecté${r.closed > 1 ? 's' : ''}` : 'Aucun autre appareil à déconnecter');
      } catch (ex) { toastError(ex.message); }
    });
  });
}

/* Meilleurs scores par mode et par palier */
function recordsTable(st) {
  const cell = (m, l) => { const v = st?.[m]?.levels?.[l]?.best; return v != null ? `<b>${fmt(v)}</b>` : '<i>Aucun</i>'; };
  return `
    <table class="rec-table">
      <thead><tr><th>Records</th>${[1, 2, 3].map(l => `<th><span class="lvl-tag l${l}">${LEVEL_NAMES[l]}</span></th>`).join('')}</tr></thead>
      <tbody>${PLAY_MODES.map(m => `<tr><th>${MODES[m].name}</th>${[1, 2, 3].map(l => `<td>${cell(m, l)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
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
      <span class="head-acts">
        <button class="icon-btn gear" data-p-settings title="Réglages" aria-label="Réglages">${glyph('settings')}</button>
        <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
      </span>
    </div>
    ${S.user.teams?.length ? `<div class="team-chips">${teamChips(S.user.teams)}</div>` : ''}
    <div class="my-stats">
      <div><b>${fmt(games)}</b><span>Parties</span></div>
      <div><b>${pct(correct, answered)} %</b><span>Précision</span></div>
      <div><b>${fmt(correct)}</b><span>Bonnes réponses</span></div>
    </div>
    ${recordsTable(st)}
    ${S.user.root ? '' : `<div class="profile-links">
      <button class="btn soft small" data-p-progress>${glyph('chart')} Ma progression</button>
      ${S.config.achievements ? `<button class="btn soft small" data-p-ach>${glyph('medal')} Mes succès</button>` : ''}
    </div>`}
    ${lookPicker(look, () => S.user.username)}
    <button class="btn block" data-save>Enregistrer</button>
  `, bg => {
    bindLookPicker(bg, look, () => S.user.username);
    $('[data-p-settings]', bg).addEventListener('click', () => openSettings());
    $('[data-p-progress]', bg)?.addEventListener('click', () => { closeModal(); showProgress(); });
    $('[data-p-ach]', bg)?.addEventListener('click', () => { closeModal(); showAchievements(); });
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
  const body = { mode, guest: S.guest || undefined };
  if (PLAY_MODES.includes(mode)) body.level = S.level;
  let r;
  try { r = await api('POST', '/api/game/start', body); }
  catch (e) {
    if (e.status === 401) return showAuth();
    toastError(e.message);
    if (e.status === 409 || e.status === 403) softRefreshLobby();
    return;
  }
  setupGame({ id: r.gameId, mode, level: r.level, q: r.question, state: r.state });
  renderGame();
}

/* Signe de vie de la partie en cours, pour que les autres joueurs voient un statut exact */
setInterval(() => {
  const G = S.game;
  if (G && G.id && !S.guest) api('POST', '/api/game/ping', { gameId: G.id }).catch(() => {});
}, 20000);

function setupGame(o) {
  S.game = {
    ...o,
    busy: false,
    hinted: false,
    waiting: null,
    hints: !!S.perms.hints,
    deadline: o.state.remainingMs != null ? performance.now() + o.state.remainingMs : 0,
    chronoTotal: o.state.remainingMs || 1,
  };
}

function renderGame() {
  const G = S.game;
  const chrono = G.mode === 'chrono';
  const duel = G.mode === 'duel';
  let right;
  if (chrono) right = `<div class="timer" data-timer>${clock(G.state.remainingMs)}</div>`;
  else if (G.state.maxLives > 0) right = `<div class="hearts" data-hearts>${Array.from({ length: G.state.maxLives }, () => `<span class="heart">${ICONS.heart}</span>`).join('')}</div>`;
  else right = `<span class="mode-chip ${G.mode}">${glyph(MODES[G.mode].icon)}${MODES[G.mode].short}</span>`;

  mount('game', `
  <div class="game${duel ? ' is-duel' : ''}">
    <div class="game-top">
      <button class="icon-btn" data-quit title="Quitter la partie (Échap)" aria-label="Quitter">${ICONS.close}</button>
      ${duel ? Duel.strip(G) : `<div class="bar${chrono ? ' time' : ''}" data-bar><i></i></div>`}
      ${right}
    </div>
    <div class="game-info">
      <span><span data-progress></span>${G.level ? ` <span class="lvl-tag l${G.level}">${LEVEL_NAMES[G.level]} ${multText(LEVEL_MULT[G.level])}</span>` : ''}</span>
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
  const left = G.frozen != null ? G.frozen : G.deadline - performance.now();
  const t = $('[data-timer]');
  const bar = $('[data-bar]');
  if (!t) return;
  t.textContent = clock(left);
  t.classList.toggle('low', left < 15e3);
  bar.classList.toggle('low', left < 15e3);
  $('i', bar).style.width = `${Math.max(0, Math.min(100, (left / G.chronoTotal) * 100))}%`;
  if (G.frozen != null) t.classList.add('paused'); else t.classList.remove('paused');
  if (left <= 0 && G.frozen == null && !G.finishing && !G.busy) {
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
    $('span', combo).textContent = multText(st.multiplier);
    if (combo.hidden || animate) { combo.classList.remove('pop'); void combo.offsetWidth; combo.classList.add('pop'); }
    combo.hidden = false;
  } else combo.hidden = true;

  $$('[data-hearts] .heart').forEach((h, i) => { if (i >= st.lives && !h.classList.contains('lost')) h.classList.add('lost'); });

  if (G.mode === 'chrono') {
    $('[data-progress]').textContent = plural(st.correct, 'bonne réponse');
    return;
  }
  const n = Math.min(st.answered + 1, st.total);
  $('[data-progress]').textContent = G.mode === 'review' ? `Question ${n} sur ${st.total}` : `Question ${n} sur ${st.total}`;
  if (G.mode === 'duel') Duel.paintMe(G);
  else $('[data-bar] i').style.width = `${(st.answered / st.total) * 100}%`;
}

function renderQuestion() {
  const G = S.game;
  const q = G.q;
  G.hinted = false;
  const box = $('[data-q]');
  const rare = q.level === 3 ? '<span class="rare">Port expert</span>' : '';
  let body = '';
  if (q.kind === 'type') {
    body = `
      <p class="q-prompt">Quel port utilise ce service ?</p>
      <h2 class="q-subject">${esc(q.label)}</h2>
      <div class="q-meta">${protoBadges(q.protocol)}${rare}</div>
      <form class="answer-row" data-form autocomplete="off">
        <input class="answer" data-answer inputmode="numeric" maxlength="5" placeholder="Numéro du port" aria-label="Numéro du port">
        <button class="btn green" type="submit">Valider</button>
      </form>`;
  } else if (q.kind === 'pick') {
    body = `
      <p class="q-prompt">Quel service écoute sur ce port ?</p>
      <div class="q-port">${q.port}</div>
      <div class="q-meta">${protoBadges(q.protocol)}${rare}</div>
      <div class="options">${q.options.map((o, i) => `<button class="option" data-opt="${i}" style="animation-delay:${i * 40}ms"><span class="key">${i + 1}</span><span>${esc(o)}</span></button>`).join('')}</div>`;
  } else {
    body = `
      <p class="q-prompt">Quel protocole de transport utilise ce service ?</p>
      <h2 class="q-subject">${esc(q.label)}</h2>
      <div class="q-meta">Port ${q.port}${rare}</div>
      <div class="options three">${q.options.map((o, i) => `<button class="option" data-opt="${i}" style="animation-delay:${i * 40}ms">${protoText(o)}</button>`).join('')}</div>`;
  }
  const hintLabel = q.kind === 'type' ? 'Indice' : q.kind === 'pick' ? '50/50' : 'Retirer une réponse';
  box.innerHTML = `
    <div class="question">
      ${body}
      <div class="hint-line" data-hint></div>
      <div class="helpers">
        ${G.hints ? `<button class="btn soft small" data-hintbtn>${hintLabel}</button>` : '<span></span>'}
        <span class="keys-help">${q.kind === 'type' ? `Entrée pour valider${G.hints ? ', H pour un indice' : ''}` : `Touches 1 à ${q.options.length} pour répondre${G.hints ? ", H pour l'aide" : ''}`}</span>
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
  $('[data-hintbtn]', box)?.addEventListener('click', askHint);
}

function gameKeys(e) {
  const G = S.game;
  if (!G) return;
  if (e.key === 'Escape') { e.preventDefault(); quitGame(); return; }
  if (G.waiting) {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); G.waiting(); }
    return;
  }
  if (G.busy || G.locked) return;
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
  if (!G || G.busy || G.hinted || !G.hints) return;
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

/* Carte "pourquoi" : le bon port, son protocole et a quoi il sert */
function whyCard(p) {
  if (!p || p.port == null) return '';
  return `
    <div class="why">
      <div class="why-head"><b>${p.port}</b><span>${esc(p.label || '')}</span>${protoBadges(p.protocol)}</div>
      ${p.info ? `<p>${esc(p.info)}</p>` : ''}
    </div>`;
}

function showSheet(kind, title, text, button, extra = '') {
  const sh = $('#sheet');
  sh.className = `sheet ${kind}`;
  sh.innerHTML = `
    <div class="sheet-in">
      <div class="sheet-icon">${kind === 'good' ? ICONS.check : ICONS.cross}</div>
      <div class="sheet-text"><b>${esc(title)}</b><span>${esc(text)}</span>${extra}</div>
      ${button ? `<button class="btn ${kind === 'good' ? 'green' : 'danger'}" data-continue>${esc(button)}<span class="key-hint">Entrée</span></button>` : ''}
    </div>`;
  void sh.offsetWidth;
  sh.classList.add('show');
}
function hideSheet() { $('#sheet')?.classList.remove('show'); }

function floater(text, neg) {
  const f = document.createElement('span');
  f.className = 'floater' + (neg ? ' neg' : '');
  f.textContent = text;
  $('.score-box')?.append(f);
  setTimeout(() => f.remove(), 900);
}

async function submitAnswer(answer) {
  const G = S.game;
  if (!G || G.busy || G.locked) return;
  G.busy = true;
  const box = $('[data-q]');
  $$('button, input', box).forEach(el => { el.disabled = true; });
  let r;
  try { r = await api('POST', '/api/game/answer', { gameId: G.id, answer }); }
  catch (e) {
    G.busy = false;
    $$('button, input', box).forEach(el => { el.disabled = false; });
    if (e.status === 404) {
      if (G.mode === 'duel' && S.duelEnds[G.duel?.id]) return Duel.showEnd(S.duelEnds[G.duel.id]);
      toastError('Partie expirée');
      return showLobby();
    }
    return toastError(e.message);
  }
  if (S.game !== G) return;
  if (r.timeUp) { clearTimers(); return showResults(r.result); }

  const q = G.q;
  const chrono = G.mode === 'chrono';
  const duel = G.mode === 'duel';
  const finishLabel = duel ? 'Terminer' : 'Voir le résultat';
  if (r.correct) {
    Sound.good(r.state.combo);
    if (q.kind === 'type') $('[data-answer]', box).classList.add('good');
    else $(`[data-opt="${answer}"]`, box).classList.add('right');
    floater(`+${fmt(r.gained)}`);
    const title = r.speed >= 80 ? 'Éclair !' : CHEERS[Math.floor(Math.random() * CHEERS.length)];
    const extra = r.hinted ? ', aide utilisée' : r.state.combo >= 2 ? `, série de ${r.state.combo}` : '';
    showSheet('good', title, `+${fmt(r.gained)} points${extra}`, r.finished ? finishLabel : 'Continuer');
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
    if (r.penaltyMs) floater(`-${r.penaltyMs / 1000} s`, true);
    let more = '';
    if (r.penaltyMs) more = ` ${r.penaltyMs / 1000} secondes perdues.`;
    if (r.requeued && !r.finished) more = ' Ce port reviendra un peu plus tard.';
    if (r.paused && chrono) more += ' Chrono en pause pendant que tu lis.';
    if (r.paused && duel) more += ' Les autres continuent, à toi de voir.';
    showSheet('bad', 'Raté', answerText + more, r.finished ? finishLabel : 'Continuer', whyCard(r.expected));
  }

  G.state = r.state;
  if (chrono && r.state.remainingMs != null) G.deadline = performance.now() + r.state.remainingMs;
  /* Chrono fige tant que l'explication est affichee */
  G.frozen = r.paused && chrono ? r.state.remainingMs : null;
  updateHud(true);

  const proceed = async () => {
    if (S.game !== G || !G.waiting) return;
    G.waiting = null;
    if (r.finished) {
      hideSheet();
      clearTimers();
      if (duel) return Duel.afterFinish(G, r.result);
      return showResults(r.result);
    }
    let next = r.question ? { question: r.question } : null;
    if (!next) {
      try { next = await api('POST', '/api/game/next', { gameId: G.id }); }
      catch (e) {
        if (S.game !== G) return;
        if (e.status === 404) {
          hideSheet();
          if (duel && S.duelEnds[G.duel?.id]) return Duel.showEnd(S.duelEnds[G.duel.id]);
          toastError('Partie expirée');
          return showLobby();
        }
        G.waiting = proceed;
        return toastError(e.message);
      }
      if (S.game !== G) return;
      if (next.finished) {
        hideSheet();
        clearTimers();
        if (duel) return Duel.afterFinish(G, next.result);
        return showResults(next.result);
      }
      G.state = next.state;
      G.frozen = null;
      if (chrono && next.state.remainingMs != null) G.deadline = performance.now() + next.state.remainingMs;
    }
    hideSheet();
    G.q = next.question;
    G.busy = false;
    renderQuestion();
    updateHud(false);
  };
  G.waiting = proceed;
  $('[data-continue]')?.addEventListener('click', proceed);

  /* Enchainement automatique apres une bonne reponse seulement : une erreur attend Entree ou un clic, le temps de lire */
  let auto = r.correct ? (chrono ? 500 : 1000) : 0;
  if (duel) auto = r.correct ? 650 : 0;
  if (auto) setTimeout(proceed, auto);
  else if (!r.correct && S.user?.autoNext) {
    /* Choix du profil : l'explication reste 5 secondes, avec un decompte sur le bouton */
    const btn = $('[data-continue]');
    btn?.classList.add('counting');
    const hint = $('.key-hint', btn);
    let left = 5;
    if (hint) hint.textContent = String(left);
    const tick = setInterval(() => {
      if (S.game !== G || G.waiting !== proceed) return clearInterval(tick);
      left -= 1;
      if (hint) hint.textContent = String(Math.max(left, 0));
      if (left <= 0) { clearInterval(tick); proceed(); }
    }, 1000);
  }
}

async function quitGame() {
  const G = S.game;
  if (!G) return;
  const text = {
    daily: 'Ton défi du jour sera enregistré tel quel, sans possibilité de le rejouer aujourd\'hui.',
    duel: 'Tu perdras ce duel par forfait.',
    review: 'Tes réponses comptent déjà dans ta progression, mais la révision s\'arrête ici.',
  }[G.mode] || 'Le score de cette partie ne sera pas enregistré.';
  const ok = await confirmBox(G.mode === 'duel' ? 'Abandonner le duel ?' : 'Quitter la partie ?', text, G.mode === 'duel' ? 'Abandonner' : 'Quitter');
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

function confetti(opts = {}) {
  if (reducedMotion) return;
  const cv = document.createElement('canvas');
  cv.id = 'confetti';
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = opts.colors || ['#ff7a1a', '#f5b82e', '#2fae66', '#3d8fe0', '#e5484d', '#eef1f4'];
  const parts = Array.from({ length: opts.count || 140 }, () => ({
    x: (opts.x ?? innerWidth / 2) + (Math.random() - 0.5) * 200,
    y: opts.y ?? innerHeight * 0.35,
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

const TIERS = { 1: 'bronze', 2: 'silver', 3: 'gold' };

function achCard(a, unlocked, i = 0, date = null) {
  return `
    <div class="ach ${unlocked ? 'on ' + TIERS[a.tier] : 'off'}" style="animation-delay:${i * 70}ms">
      <div class="ach-badge">${unlocked ? glyph(a.icon) : ICONS.lock}</div>
      <div class="ach-text">
        <b>${esc(a.name)}</b>
        <span>${esc(a.desc)}</span>
        ${date ? `<small>Débloqué ${ago(date)}</small>` : ''}
      </div>
    </div>`;
}

function unlockBlock(list) {
  if (!list || !list.length) return '';
  return `
    <div class="unlocks">
      <h2>${list.length > 1 ? 'Succès débloqués' : 'Succès débloqué'}</h2>
      <div class="unlock-grid">${list.map((a, i) => achCard(a, true, i + 4)).join('')}</div>
    </div>`;
}

function mistakesBlock(mistakes) {
  const list = mistakes || [];
  const items = list.map((m, i) => `
    <li style="animation-delay:${Math.min(i, 12) * 60}ms">
      <b>${m.port}</b>
      <div class="rv-main">
        <span class="rv-label">${esc(m.label)} ${protoBadges(m.protocol)}</span>
        ${m.info ? `<p>${esc(m.info)}</p>` : ''}
      </div>
      <small>${m.kind === 'type' ? `Ta réponse : ${esc(m.given || 'vide')}` : `Ton choix : ${esc(m.kind === 'proto' ? protoText(m.given) : m.given)}`}</small>
    </li>`).join('');
  return items ? `<div class="review"><h2>À revoir <span>${plural(list.length, 'erreur')}, et pourquoi</span></h2><ul>${items}</ul></div>` : '';
}

function showResults(res) {
  const G = S.game;
  const mode = res.mode || G?.mode;
  S.game = null;
  const acc = pct(res.correct, res.answered);
  let badge = `<div class="badge-big grey">${ICONS.flag}</div>`;
  let title = 'Partie terminée';
  let party = false;
  if (res.guest) { /* rien a celebrer cote classement */ }
  else if (mode === 'daily') {
    if (res.rank === 1) { badge = `<div class="badge-big gold">${ICONS.trophy}</div>`; title = 'Meilleur score du jour !'; party = true; }
    else { badge = `<div class="badge-big blue">${glyph('calendar')}</div>`; title = 'Défi relevé'; }
  } else if (mode === 'review') {
    badge = `<div class="badge-big purple">${glyph('target')}</div>`;
    title = acc >= 80 ? 'Belle révision !' : 'Révision terminée';
  } else if (res.worldRecord) { badge = `<div class="badge-big gold">${ICONS.trophy}</div>`; title = res.level ? `Nouveau record en ${LEVEL_NAMES[res.level]} !` : 'Nouveau record !'; party = true; }
  else if (res.personalBest && res.score > 0) {
    badge = `<div class="badge-big green">${ICONS.star}</div>`;
    title = res.previousBest == null ? 'Premier score enregistré' : 'Record personnel battu !';
    party = true;
  }
  Sound.end(party);
  if (res.unlocked?.length) Sound.unlock();

  const subs = [MODES[mode].name];
  if (res.level) subs.push(`palier ${LEVEL_NAMES[res.level]}`);
  if (res.guest) subs.push('mode invité, score non enregistré');
  if (res.livesBonus) subs.push(`dont ${fmt(res.livesBonus)} points de bonus pour les vies restantes`);
  if (res.previousBest != null && !res.personalBest) subs.push(`ton record${res.level ? ` dans ce palier` : ''} est de ${fmt(res.previousBest)}`);

  let actions = '<button class="btn soft" data-menu>Accueil</button>';
  if (res.guest && S.config.registration !== false) actions += '<button class="btn soft" data-signup>Créer un compte</button>';
  if (mode === 'daily') actions += S.guest ? '' : '<button class="btn" data-dayboard>Classement du jour</button>';
  else if (mode === 'review') actions += '<button class="btn soft" data-prog>Ma progression</button><button class="btn" data-again>Nouvelle révision</button>';
  else actions += '<button class="btn" data-again>Rejouer</button>';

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
        ? `<div class="kpi" style="animation-delay:.18s"><b>${ordinal(res.rank)}</b><span>${mode === 'daily' ? 'Du jour' : 'Au classement'}</span></div>`
        : `<div class="kpi" style="animation-delay:.18s"><b>${clock(res.durationMs)}</b><span>Durée</span></div>`}
    </div>
    ${unlockBlock(res.unlocked)}
    ${mistakesBlock(res.mistakes) || (res.answered ? '<p class="muted" style="margin-bottom:30px">Aucune erreur, sans faute.</p>' : '')}
    <div class="result-actions">${actions}</div>
  </section>`, root => {
    bindTopbar(root);
    countUp($('[data-final]', root), 0, res.score, 1300);
    if (party) setTimeout(confetti, 350);
    else if (res.unlocked?.length) setTimeout(() => confetti({ count: 70, colors: ['#f5b82e', '#ffd36b', '#eef1f4'] }), 700);
    $('[data-again]', root)?.addEventListener('click', () => startGame(mode));
    $('[data-menu]', root).addEventListener('click', showLobby);
    $('[data-prog]', root)?.addEventListener('click', () => showProgress());
    $('[data-dayboard]', root)?.addEventListener('click', () => { S.board.mode = 'daily'; S.board.period = 'day'; showLobby(); });
    $('[data-signup]', root)?.addEventListener('click', () => leaveGuest('register'));
    keyHandler = e => {
      if (e.key === 'Enter' && mode !== 'daily') { e.preventDefault(); startGame(mode); }
      if (e.key === 'Escape') showLobby();
    };
    if (!S.guest) refreshMe().catch(() => {});
  });
}

/* =================================================================== */
/* Liste des ports et mode edition                                      */
/* =================================================================== */

const portsUi = { filter: '', proto: 'all', level: 0, edit: false };

function levelBadge(l) {
  return `<span class="lvl l${l}" title="Palier ${LEVEL_NAMES[l]}"><span class="lvl-bars"><i></i><i></i><i></i></span>${LEVEL_NAMES[l]}</span>`;
}

async function showPorts() {
  history.replaceState(null, '', '#/ports');
  try { S.ports = (await api('GET', '/api/ports')).ports; }
  catch (e) { return toastError(e.message); }
  const admin = !S.guest && S.user.admin;
  if (!admin) portsUi.edit = false;

  mount('ports', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Liste des ports', '<span data-count></span>', admin ? `<label class="toggle"><input type="checkbox" data-edit ${portsUi.edit ? 'checked' : ''}><i></i>Mode édition</label>` : '')}
    <div class="toolbar">
      <input class="input" data-search placeholder="Chercher un port ou un service" value="${esc(portsUi.filter)}" aria-label="Recherche">
      <div class="segmented" data-protos>
        <button data-p="all">Tous</button><button data-p="TCP">TCP</button><button data-p="UDP">UDP</button>
      </div>
      <div class="segmented" data-lvls>
        <button data-l="0">Tous paliers</button>${[1, 2, 3].map(l => `<button data-l="${l}">${LEVEL_NAMES[l]}</button>`).join('')}
      </div>
      <span class="spacer"></span>
      ${admin ? `<button class="btn green small" data-add ${portsUi.edit ? '' : 'hidden'}>${ICONS.plus} Ajouter un port</button>` : ''}
    </div>
    ${admin ? '' : '<p class="note">Consultation seule. La modification des ports est réservée aux comptes autorisés.</p>'}
    <div class="card port-list" data-list></div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    $('[data-search]', root).addEventListener('input', e => { portsUi.filter = e.target.value; drawPorts(); });
    $$('[data-p]', root).forEach(b => b.addEventListener('click', () => { portsUi.proto = b.dataset.p; drawPorts(); }));
    $$('[data-l]', root).forEach(b => b.addEventListener('click', () => { portsUi.level = Number(b.dataset.l); drawPorts(); }));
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
  $$('[data-l]').forEach(b => b.classList.toggle('on', Number(b.dataset.l) === portsUi.level));
  const f = portsUi.filter.trim().toLowerCase();
  const rows = S.ports.filter(p =>
    (!f || String(p.port).includes(f) || p.label.toLowerCase().includes(f) || (p.info || '').toLowerCase().includes(f)) &&
    (portsUi.proto === 'all' || p.protocol.includes(portsUi.proto)) &&
    (!portsUi.level || p.level === portsUi.level));
  $('[data-count]').textContent = `${plural(S.ports.length, 'port')} au programme${rows.length !== S.ports.length ? `, ${rows.length} affichés` : ''}`;
  const edit = portsUi.edit && S.user.admin;
  list.innerHTML = rows.length ? rows.map((p, i) => `
    <div class="port-row${p.port === flashPort ? ' flash' : ''}" style="animation-delay:${Math.min(i, 20) * 12}ms">
      <b>${p.port}</b>
      <span class="pl">${esc(p.label)}${p.info ? `<small>${esc(p.info)}</small>` : ''}</span>
      ${levelBadge(p.level)}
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
  let level = port?.level || 2;
  modal(`
    <div class="modal-head">
      <h2>${editing ? `Modifier le port ${port.port}` : 'Ajouter un port'}</h2>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <form data-pform novalidate>
      <div class="field"><label for="pf-port">Numéro de port</label><input class="input" id="pf-port" inputmode="numeric" maxlength="5" value="${editing ? port.port : ''}" required></div>
      <div class="field"><label for="pf-label">Service</label><input class="input" id="pf-label" maxlength="120" value="${editing ? esc(port.label) : ''}" placeholder="Ex. MySQL" required></div>
      <div class="field"><label for="pf-info">Explication <small class="muted">affichée après une erreur</small></label><textarea class="input" id="pf-info" rows="3" maxlength="300" placeholder="À quoi sert ce port, en une ou deux phrases">${editing ? esc(port.info || '') : ''}</textarea></div>
      <div class="field"><span class="label">Protocole de transport</span>
        <div class="segmented" data-pproto>${['TCP', 'UDP', 'TCP/UDP'].map(p => `<button type="button" data-pp="${p}">${protoText(p)}</button>`).join('')}</div>
      </div>
      <div class="field"><span class="label">Palier</span>
        <div class="segmented" data-plevel>${[1, 2, 3].map(l => `<button type="button" data-pl="${l}">${LEVEL_NAMES[l]}</button>`).join('')}</div>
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
    const setLevel = l => { level = l; $$('[data-pl]', bg).forEach(b => b.classList.toggle('on', Number(b.dataset.pl) === l)); };
    setProto(proto);
    setLevel(level);
    $$('[data-pp]', bg).forEach(b => b.addEventListener('click', () => setProto(b.dataset.pp)));
    $$('[data-pl]', bg).forEach(b => b.addEventListener('click', () => setLevel(Number(b.dataset.pl))));
    num.addEventListener('input', () => { num.value = num.value.replace(/\D/g, ''); });
    (editing ? label : num).focus();
    $('[data-pform]', bg).addEventListener('submit', async e => {
      e.preventDefault();
      const body = { port: Number(num.value), label: label.value.trim(), info: $('#pf-info', bg).value.trim(), protocol: proto, level };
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
