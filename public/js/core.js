'use strict';

/* Outils communs, son, etat global, temps reel et fenetres modales.
   Les fichiers de public/js sont des scripts classiques charges dans l'ordre de index.html : ils partagent la portee globale. */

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
