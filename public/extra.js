'use strict';

/* =================================================================== */
/* Duels en direct                                                      */
/* =================================================================== */

const Duel = {
  outgoing: null,
  incoming: null,
  wait: null,
  pt: null,

  presence() {
    if (S.guest || !S.user || S.user.root || !S.perms.duel) return;
    clearTimeout(this.pt);
    this.pt = setTimeout(async () => {
      try { S.duelPlayers = (await api('GET', '/api/duel/players')).players; } catch { return; }
      const free = S.duelPlayers.filter(p => !p.busy).length;
      const el = $('[data-online]');
      if (el) {
        el.innerHTML = `<span class="live-dot${free ? ' on' : ''}"></span>${free
          ? `${plural(free, 'joueur')} ${free > 1 ? 'disponibles' : 'disponible'}`
          : 'Personne de disponible pour le moment'}`;
      }
      if (S.view === 'duel') drawDuelPlayers();
    }, 250);
  },

  async challenge(username) {
    try {
      const r = await api('POST', '/api/duel/invite', { username });
      this.outgoing = { id: r.id, opponent: r.opponent, expires: Date.now() + r.expiresIn };
      this.waitingModal();
    } catch (e) { toastError(e.message); }
  },

  waitingModal() {
    const o = this.outgoing;
    const bg = modal(`
      <div class="duel-call">
        <div class="call-faces">
          ${avatar(S.user, 72)}
          <span class="call-vs">${glyph('swords')}</span>
          <span class="call-ring">${avatar(o.opponent, 72)}</span>
        </div>
        <h2>Défi envoyé</h2>
        <p>En attente de la réponse de <b>${esc(o.opponent.username)}</b></p>
        <div class="call-timer"><i data-ctimer></i></div>
        <button class="btn soft block" data-cancel>Annuler le défi</button>
      </div>`, b => {
      $('[data-cancel]', b).addEventListener('click', () => closeModal());
    }, { cls: 'narrow' });
    const timer = $('[data-ctimer]', bg);
    timer.style.animationDuration = `${o.expires - Date.now()}ms`;
    bg.onClosed = () => {
      if (this.outgoing && this.outgoing.id === o.id) {
        api('POST', '/api/duel/cancel', { id: o.id }).catch(() => {});
        this.outgoing = null;
      }
    };
    o.timeout = setTimeout(() => {
      if (this.outgoing?.id !== o.id) return;
      this.outgoing = null;
      bg.onClosed = null;
      closeModal();
      toast(`${o.opponent.username} n'a pas répondu`, { icon: glyph('swords') });
    }, o.expires - Date.now());
  },

  onInvite(d) {
    if (S.game || S.view === 'duel-intro') return;
    this.incoming = d;
    Sound.ring();
    const bg = modal(`
      <div class="duel-call incoming">
        <div class="call-faces single"><span class="call-ring big">${avatar(d.from, 96)}</span></div>
        <h2>${esc(d.from.username)} te défie !</h2>
        <p>${d.team ? `Groupe ${esc(d.team.name)}. ` : ''}Mêmes questions au même moment, le meilleur score l'emporte.</p>
        <div class="call-timer"><i data-ctimer></i></div>
        <div class="modal-actions spread">
          <button class="btn soft" data-no>Refuser</button>
          <button class="btn green" data-yes>${glyph('swords')} Accepter</button>
        </div>
      </div>`, b => {
      $('[data-no]', b).addEventListener('click', () => closeModal());
      $('[data-yes]', b).addEventListener('click', async () => {
        const inv = this.incoming;
        this.incoming = null;
        bg.onClosed = null;
        $('[data-yes]', b).disabled = true;
        try { await api('POST', '/api/duel/respond', { id: inv.id, accept: true }); }
        catch (e) { closeModal(); toastError(e.message); }
      });
    }, { cls: 'narrow' });
    $('[data-ctimer]', bg).style.animationDuration = `${d.expiresIn}ms`;
    bg.onClosed = () => {
      const inv = this.incoming;
      this.incoming = null;
      if (inv && inv.id === d.id) api('POST', '/api/duel/respond', { id: inv.id, accept: false }).catch(() => {});
    };
    setTimeout(() => {
      if (this.incoming?.id === d.id) { this.incoming = null; bg.onClosed = null; if (bg.isConnected) closeModal(); }
    }, d.expiresIn);
  },

  onCancel(d) {
    if (this.incoming?.id !== d.id) return;
    this.incoming = null;
    const bg = $('.modal-bg');
    if (bg) { bg.onClosed = null; closeModal(); }
    toast('Le défi a été annulé', { icon: glyph('swords') });
  },

  onDeclined(d) {
    if (this.outgoing?.id !== d.id) return;
    clearTimeout(this.outgoing.timeout);
    this.outgoing = null;
    const bg = $('.modal-bg');
    if (bg) { bg.onClosed = null; closeModal(); }
    toast(`${d.by} a refusé le duel`, { icon: glyph('swords') });
  },

  onStart(d) {
    if (this.outgoing) clearTimeout(this.outgoing.timeout);
    this.outgoing = null;
    this.incoming = null;
    const bg = $('.modal-bg');
    if (bg) { bg.onClosed = null; closeModal(); }
    clearTimers();
    setupGame({ id: d.gameId, mode: 'duel', level: 0, q: d.question, state: d.state });
    const G = S.game;
    G.duel = { id: d.duelId, opponent: d.opponent, total: d.total, them: { answered: 0, score: 0, correct: 0 } };
    this.intro(G, d.startsIn);
  },

  intro(G, startsIn) {
    const end = performance.now() + startsIn;
    mount('duel-intro', `
      <div class="vs-screen">
        <div class="vs-side left">${avatar(S.user, 128)}<b>${esc(S.user.username)}</b></div>
        <div class="vs-mid"><span class="vs-text">VS</span><div class="vs-count" data-count></div></div>
        <div class="vs-side right">${avatar(G.duel.opponent, 128)}<b>${esc(G.duel.opponent.username)}</b></div>
        <p class="vs-rules">${G.duel.total} questions, les mêmes pour vous deux. Vitesse et séries comptent.</p>
      </div>`, () => {
      let last = null;
      const tick = () => {
        if (S.game !== G || S.view !== 'duel-intro') return;
        const left = end - performance.now();
        const n = Math.ceil(left / 1000);
        const label = left <= 0 ? 'Go' : n <= 3 ? String(n) : '';
        if (label !== last) {
          last = label;
          const c = $('[data-count]');
          if (c && label) {
            c.textContent = label;
            c.classList.remove('tick');
            void c.offsetWidth;
            c.classList.add('tick');
            Sound.count(label === 'Go');
          }
        }
        if (left <= -350) { renderGame(); return; }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  },

  strip(G) {
    const o = G.duel.opponent;
    return `
      <div class="duel-strip">
        <div class="ds me" data-ds-me>
          ${avatar(S.user, 34)}
          <div class="ds-info"><span class="ds-name">Toi</span><div class="ds-bar"><i></i></div></div>
          <b class="ds-score" data-v="0">0</b>
        </div>
        <span class="ds-vs">VS</span>
        <div class="ds them" data-ds-them>
          <b class="ds-score" data-v="0">0</b>
          <div class="ds-info"><span class="ds-name">${esc(o.username)}</span><div class="ds-bar"><i></i></div></div>
          ${avatar(o, 34)}
        </div>
      </div>`;
  },

  paintSide(el, answered, total, score) {
    if (!el) return;
    $('.ds-bar i', el).style.width = `${(answered / total) * 100}%`;
    const sc = $('.ds-score', el);
    countUp(sc, Number(sc.dataset.v || 0), score, 450);
    sc.dataset.v = score;
  },

  lead(G) {
    const me = $('[data-ds-me]');
    const them = $('[data-ds-them]');
    if (!me || !them) return;
    const a = G.state.score;
    const b = G.duel.them.score;
    me.classList.toggle('lead', a > b);
    them.classList.toggle('lead', b > a);
  },

  paintMe(G) {
    this.paintSide($('[data-ds-me]'), G.state.answered, G.duel.total, G.state.score);
    this.lead(G);
  },

  onProgress(d) {
    const G = S.game;
    if (G && G.duel && G.duel.id === d.duelId) {
      G.duel.them = d;
      const el = $('[data-ds-them]');
      this.paintSide(el, d.answered, d.total, d.score);
      if (el) {
        el.classList.remove('hit', 'miss');
        void el.offsetWidth;
        el.classList.add(d.last ? 'hit' : 'miss');
      }
      this.lead(G);
      Sound.rival();
      return;
    }
    if (this.wait && this.wait.id === d.duelId && S.view === 'duel-wait') {
      this.wait.them = d;
      const el = $('[data-wait-them]');
      if (el) {
        $('.ds-bar i', el).style.width = `${(d.answered / d.total) * 100}%`;
        $('[data-wait-score]', el).textContent = fmt(d.score);
        $('[data-wait-n]', el).textContent = `${d.answered} sur ${d.total}`;
      }
    }
  },

  afterFinish(G, res) {
    const end = res.duelEnd || S.duelEnds[G.duel.id];
    S.game = null;
    if (end) return this.showEnd(end);
    this.wait = { ...G.duel, me: res };
    const t = G.duel.them;
    mount('duel-wait', `
      ${topbar()}
      <section class="results duel-waiting">
        <div class="badge-big blue spin-slow">${glyph('stopwatch')}</div>
        <h1>Tu as terminé !</h1>
        <p class="final-sub">${esc(G.duel.opponent.username)} répond encore. Le résultat s'affichera dès sa dernière réponse.</p>
        <div class="wait-cards">
          <div class="wait-card">${avatar(S.user, 56)}<b>${fmt(res.score)}</b><span>${res.correct} sur ${res.answered}</span></div>
          <div class="wait-card live" data-wait-them>${avatar(G.duel.opponent, 56)}<b data-wait-score>${fmt(t.score)}</b><span data-wait-n>${t.answered} sur ${G.duel.total}</span><div class="ds-bar"><i style="width:${(t.answered / G.duel.total) * 100}%"></i></div></div>
        </div>
      </section>`, root => bindTopbar(root));
  },

  onEnd(p) {
    S.duelEnds[p.duelId] = p;
    const G = S.game;
    if (G && G.duel && G.duel.id === p.duelId) {
      if (G.busy && p.forfeit !== 'them') return;
      clearTimers();
      S.game = null;
      return this.showEnd(p);
    }
    if (S.view === 'duel-wait' || S.view === 'duel-intro' || !S.game) return this.showEnd(p);
    toast(p.winner === 'you' ? 'Duel gagné' : p.winner === 'them' ? 'Duel perdu' : 'Duel à égalité', { icon: glyph('swords') });
  },

  showEnd(p) {
    if (S.view === 'duel-end' && this.shown === p.duelId) return;
    this.shown = p.duelId;
    this.wait = null;
    S.game = null;
    const win = p.winner === 'you';
    const tie = p.winner === 'tie';
    const title = win ? 'Victoire !' : tie ? 'Égalité parfaite' : 'Défaite';
    let sub = `${p.total} questions, ${p.you.correct} bonnes réponses pour toi, ${p.them.correct} pour ${p.them.username}.`;
    if (p.forfeit === 'them') sub = `${p.them.username} a abandonné, la victoire est pour toi.`;
    if (p.forfeit === 'you') sub = 'Tu as abandonné ce duel.';
    const side = (s, isWinner, cls) => `
      <div class="dp ${cls}${isWinner ? ' winner' : ''}">
        <div class="dp-crown">${isWinner ? glyph('crown') : ''}</div>
        ${avatar(s, 96)}
        <b class="dp-name">${esc(s.username)}</b>
        <span class="dp-score" data-to="${s.score}">0</span>
        <small>${s.correct} sur ${p.total}, série de ${s.bestCombo}</small>
      </div>`;
    Sound.end(win);
    if (p.unlocked?.length) Sound.unlock();
    mount('duel-end', `
      ${topbar()}
      <section class="results duel-end ${win ? 'is-win' : tie ? 'is-tie' : 'is-loss'}">
        <h1 class="duel-title">${title}</h1>
        <p class="final-sub">${esc(sub)}</p>
        <div class="duel-podium">
          ${side(p.you, win, 'left')}
          <div class="dp-vs">VS</div>
          ${side(p.them, p.winner === 'them', 'right')}
        </div>
        ${unlockBlock(p.unlocked)}
        ${mistakesBlock(p.mistakes)}
        <div class="result-actions">
          <button class="btn soft" data-menu>Accueil</button>
          <button class="btn soft" data-others>Autres adversaires</button>
          <button class="btn" data-rematch>${glyph('swords')} Revanche</button>
        </div>
      </section>`, root => {
      bindTopbar(root);
      $$('[data-to]', root).forEach(el => setTimeout(() => countUp(el, 0, Number(el.dataset.to), 1100), 500));
      if (win) setTimeout(confetti, 900);
      $('[data-menu]', root).addEventListener('click', showLobby);
      $('[data-others]', root).addEventListener('click', () => showDuelLobby());
      $('[data-rematch]', root).addEventListener('click', () => this.challenge(p.them.username));
      keyHandler = e => { if (e.key === 'Escape') showLobby(); };
      refreshMe().catch(() => {});
    });
  },
};

async function showDuelLobby() {
  if (S.guest || !S.perms.duel) return showLobby();
  history.replaceState(null, '', '#/duel');
  mount('duel', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Duel en direct', 'Défie un joueur connecté : mêmes questions au même moment, le meilleur score l\'emporte.')}
    <div class="duel-layout">
      <section class="card duel-hero">
        <div class="duel-emblem">${glyph('swords')}</div>
        <ul class="duel-rules">
          <li>${glyph('list')}<span><b>${S.config.duelQuestions || 10} questions</b> identiques pour les deux joueurs</span></li>
          <li>${glyph('flame')}<span><b>Vitesse et séries</b> font grimper le score</span></li>
          <li>${glyph('users')}<span><b>Progression en direct</b> de ton adversaire</span></li>
          <li>${glyph('flag')}<span><b>Abandon</b> égale défaite</span></li>
        </ul>
      </section>
      <section class="card section">
        <div class="section-head"><h2>Joueurs connectés</h2><span class="live-pill"><span class="live-dot on"></span>En direct</span></div>
        <div class="duel-players" data-dplayers><div class="empty">Recherche des joueurs connectés</div></div>
      </section>
    </div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    keyHandler = e => { if (e.key === 'Escape') showLobby(); };
    Duel.presence();
  });
}

function drawDuelPlayers() {
  const box = $('[data-dplayers]');
  if (!box) return;
  const list = S.duelPlayers || [];
  box.innerHTML = list.length ? list.map((p, i) => `
    <div class="dplayer${p.busy ? ' busy' : ''}" style="animation-delay:${i * 40}ms">
      ${avatar(p, 44)}
      <div class="who"><b>${esc(p.username)}</b><small>${p.busy ? 'En pleine partie' : 'Disponible'}${p.team ? `, ${esc(p.team.name)}` : ''}</small></div>
      <button class="btn small ${p.busy ? 'soft' : ''}" data-challenge="${esc(p.username)}" ${p.busy ? 'disabled' : ''}>${glyph('swords')} Défier</button>
    </div>`).join('')
    : `<div class="empty">${glyph('users')}<div>Aucun adversaire connecté pour l'instant.<br>La liste se met à jour toute seule.</div></div>`;
  $$('[data-challenge]', box).forEach(b => b.addEventListener('click', () => Duel.challenge(b.dataset.challenge)));
}

/* =================================================================== */
/* Progression port par port                                            */
/* =================================================================== */

const STATUS = {
  mastered: { name: 'Maîtrisés', one: 'Maîtrisé' },
  learning: { name: 'En cours', one: 'En cours' },
  weak: { name: 'À revoir', one: 'À revoir' },
  new: { name: 'Jamais vus', one: 'Jamais vu' },
};
const progUi = { filter: 'all', search: '' };

async function showProgress(username) {
  if (S.guest) return showLobby();
  history.replaceState(null, '', '#/progress');
  let data;
  try { data = await api('GET', '/api/progress' + (username ? `?username=${encodeURIComponent(username)}` : '')); }
  catch (e) { return toastError(e.message); }
  const s = data.summary;
  const mastery = pct(s.mastered, s.total);
  const self = data.self;
  progUi.filter = 'all';
  progUi.search = '';
  const R = 54;
  const C = 2 * Math.PI * R;

  mount('progress', `
  ${topbar()}
  <main class="wrap">
    ${pageHead(self ? 'Ma progression' : `Progression de ${esc(data.user.username)}`, self ? 'Chaque port, ton taux de réussite et ta série en cours. Trois bonnes réponses d\'affilée pour le maîtriser.' : 'Vue formateur : taux de réussite port par port.')}
    <section class="card prog-top">
      <div class="ring">
        <svg viewBox="0 0 128 128">
          <circle cx="64" cy="64" r="${R}" class="ring-bg"/>
          <circle cx="64" cy="64" r="${R}" class="ring-fg" data-ring style="stroke-dasharray:${C};stroke-dashoffset:${C}"/>
        </svg>
        <div class="ring-text"><b data-ringpct>0 %</b><span>maîtrisé</span></div>
      </div>
      <div class="prog-legend">
        ${['mastered', 'learning', 'weak', 'new'].map((k, i) => `
          <button class="legend s-${k}" data-filter="${k}" style="animation-delay:${i * 60}ms">
            <i></i><b>${s[k]}</b><span>${STATUS[k].name}</span>
          </button>`).join('')}
      </div>
      <div class="prog-side">
        <div><b>${s.accuracy == null ? '0 %' : `${Math.round(s.accuracy * 100)} %`}</b><span>Précision globale</span></div>
        <div><b>${fmt(s.seen)}</b><span>Réponses données</span></div>
        ${self && S.perms.mode_review ? `<button class="btn" data-review>${glyph('target')} Réviser mes points faibles</button>` : ''}
        ${!self ? `<div class="who-chip">${avatar(data.user, 32)}<b>${esc(data.user.username)}</b></div>` : ''}
      </div>
    </section>
    <div class="toolbar">
      <input class="input" data-psearch placeholder="Chercher un port ou un service" aria-label="Recherche">
      <div class="segmented" data-pfilters>
        <button data-pf="all">Tous</button>${['weak', 'learning', 'mastered', 'new'].map(k => `<button data-pf="${k}">${STATUS[k].name}</button>`).join('')}
      </div>
    </div>
    <div class="port-grid" data-grid></div>
  </main>`, root => {
    bindTopbar(root);
    const back = progressBack || showLobby;
    progressBack = null;
    $('[data-back]', root).addEventListener('click', () => back());
    $('[data-review]', root)?.addEventListener('click', () => startGame('review'));
    requestAnimationFrame(() => setTimeout(() => {
      const ring = $('[data-ring]', root);
      if (ring) ring.style.strokeDashoffset = String(C * (1 - mastery / 100));
      const t = $('[data-ringpct]', root);
      if (t) { let v = 0; const step = () => { v = Math.min(mastery, v + Math.max(1, Math.ceil(mastery / 30))); t.textContent = `${v} %`; if (v < mastery) requestAnimationFrame(step); }; if (mastery) step(); }
    }, 80));
    const draw = () => drawProgressGrid(data.ports);
    $('[data-psearch]', root).addEventListener('input', e => { progUi.search = e.target.value; draw(); });
    $$('[data-pf]', root).forEach(b => b.addEventListener('click', () => { progUi.filter = b.dataset.pf; draw(); }));
    $$('[data-filter]', root).forEach(b => b.addEventListener('click', () => { progUi.filter = progUi.filter === b.dataset.filter ? 'all' : b.dataset.filter; draw(); }));
    draw();
    keyHandler = e => { if (e.key === 'Escape' && !e.target.matches('input')) showLobby(); };
  });
}

/* Page a laquelle revient le bouton Accueil de la progression (groupe, administration) */
let progressBack = null;

function drawProgressGrid(ports) {
  const grid = $('[data-grid]');
  if (!grid) return;
  $$('[data-pf]').forEach(b => b.classList.toggle('on', b.dataset.pf === progUi.filter));
  $$('[data-filter]').forEach(b => b.classList.toggle('on', b.dataset.filter === progUi.filter));
  const f = progUi.search.trim().toLowerCase();
  const order = { weak: 0, learning: 1, new: 2, mastered: 3 };
  const rows = ports
    .filter(p => (progUi.filter === 'all' || p.status === progUi.filter) && (!f || String(p.port).includes(f) || p.label.toLowerCase().includes(f)))
    .sort((a, b) => order[a.status] - order[b.status] || a.port - b.port);
  grid.innerHTML = rows.length ? rows.map((p, i) => `
    <div class="ptile s-${p.status}" style="animation-delay:${Math.min(i, 30) * 18}ms" title="${esc(STATUS[p.status].one)}">
      <div class="ptile-top"><b>${p.port}</b>${levelBadge(p.level)}</div>
      <span class="ptile-label">${esc(p.label)}</span>
      <div class="ptile-foot">
        <span>${p.seen ? `${pct(p.correct, p.seen)} % sur ${p.seen}` : 'Jamais vu'}</span>
        <span class="dots">${[0, 1, 2].map(k => `<i class="${p.streak > k ? 'on' : ''}"></i>`).join('')}</span>
      </div>
      <span class="ptile-fill" style="--w:${p.seen ? pct(p.correct, p.seen) : 0}%"></span>
    </div>`).join('') : '<div class="empty">Aucun port dans cette catégorie.</div>';
}

/* =================================================================== */
/* Succes                                                               */
/* =================================================================== */

async function showAchievements() {
  if (S.guest || !S.config.achievements) return showLobby();
  history.replaceState(null, '', '#/achievements');
  let data;
  try { data = await api('GET', '/api/player'); } catch (e) { return toastError(e.message); }
  const all = S.meta?.achievements || [];
  const got = new Map(data.achievements.map(a => [a.code, a.unlocked_at]));
  const n = got.size;
  const list = [...all].sort((a, b) => (got.has(b.code) - got.has(a.code)) || a.tier - b.tier);
  mount('ach', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Succès', 'Des défis à relever en jouant. Les badges dorés sont les plus difficiles.')}
    <section class="card ach-head">
      <div class="ach-count"><b>${n}</b><span>sur ${all.length}</span></div>
      <div class="ach-progress"><span class="mbar big"><i class="mg" data-achbar style="width:0"></i></span>
        <div class="tier-legend">
          <span class="t bronze"><i></i>Bronze</span><span class="t silver"><i></i>Argent</span><span class="t gold"><i></i>Or</span>
        </div>
      </div>
    </section>
    <div class="ach-grid">${list.map((a, i) => achCard(a, got.has(a.code), i, got.get(a.code))).join('')}</div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    setTimeout(() => { const b = $('[data-achbar]', root); if (b) b.style.width = `${pct(n, all.length)}%`; }, 120);
    keyHandler = e => { if (e.key === 'Escape') showLobby(); };
  });
}

/* =================================================================== */
/* Profil d'un joueur                                                   */
/* =================================================================== */

async function openPlayer(username) {
  let d;
  try { d = await api('GET', `/api/player?username=${encodeURIComponent(username)}`); }
  catch (e) { return toastError(e.message); }
  const all = S.meta?.achievements || [];
  const got = new Set(d.achievements.map(a => a.code));
  const u = d.user;
  const online = (S.duelPlayers || []).find(p => p.username === u.username && !p.busy);
  modal(`
    <div class="modal-head">
      <div class="player-head">
        ${avatar(u, 64)}
        <div>
          <h2>${esc(u.username)}</h2>
          <div class="player-tags">
            ${u.team ? `<span class="team-chip" style="--c:${esc(u.team.color)}"><i></i>${esc(u.team.name)}</span>` : ''}
            ${u.super ? '<span class="role root">Super admin</span>' : u.role === 'admin' ? '<span class="role admin">Administrateur</span>' : ''}
          </div>
        </div>
      </div>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <div class="my-stats">
      ${PLAY_MODES.map(m => `<div><b>${d.stats[m] ? fmt(d.stats[m].best) : 0}</b><span>Record ${MODES[m].name}</span></div>`).join('')}
      <div><b>${d.dailyStreak}</b><span>Défis d'affilée</span></div>
      <div><b>${d.duels.wins} sur ${d.duels.played}</b><span>Duels gagnés</span></div>
      <div><b>${d.mastery.mastered} sur ${d.mastery.total}</b><span>Ports maîtrisés</span></div>
    </div>
    ${S.config.achievements && all.length ? `
      <div class="label" style="margin-bottom:8px">Succès, ${got.size} sur ${all.length}</div>
      <div class="mini-ach">${all.map(a => `<span class="mini ${got.has(a.code) ? 'on ' + TIERS[a.tier] : ''}" title="${esc(a.name)} : ${esc(a.desc)}">${got.has(a.code) ? glyph(a.icon) : ICONS.lock}</span>`).join('')}</div>` : ''}
    <div class="modal-actions">
      ${d.canTrack ? `<button class="btn soft" data-ptrack>${glyph('chart')} Progression</button>` : ''}
      ${online && !d.self ? `<button class="btn" data-pduel>${glyph('swords')} Défier</button>` : ''}
    </div>`, bg => {
    $('[data-ptrack]', bg)?.addEventListener('click', () => { closeModal(); showProgress(d.self ? undefined : u.username); });
    $('[data-pduel]', bg)?.addEventListener('click', () => { closeModal(); Duel.challenge(u.username); });
  });
}

/* =================================================================== */
/* Suivi d'un groupe (formateur)                                        */
/* =================================================================== */

const groupUi = { sort: 'mastered' };

async function showGroup(teamId) {
  if (S.guest) return showLobby();
  let data;
  try { data = await api('GET', '/api/group' + (teamId != null ? `?id=${teamId}` : '')); }
  catch (e) { toastError(e.message); return showLobby(); }
  history.replaceState(null, '', '#/group');
  const m = data.members;
  const active = m.filter(x => x.lastActive && Date.now() - x.lastActive < 7 * 86400e3).length;
  const accs = m.filter(x => x.accuracy != null);
  const avgAcc = accs.length ? Math.round((accs.reduce((a, x) => a + x.accuracy, 0) / accs.length) * 100) : 0;
  const avgMast = m.length ? Math.round(m.reduce((a, x) => a + pct(x.mastered, x.total), 0) / m.length) : 0;

  mount('group', `
  ${topbar()}
  <main class="wrap">
    ${pageHead(`<span class="team-title" style="--c:${esc(data.team.color)}"><i></i>${esc(data.team.name)}</span>`, `${plural(m.length, 'membre')}. Clique sur un membre pour voir sa progression port par port.`)}
    <div class="group-kpis">
      <div class="kpi"><b>${avgMast} %</b><span>Maîtrise moyenne</span></div>
      <div class="kpi" style="animation-delay:.06s"><b>${avgAcc} %</b><span>Précision moyenne</span></div>
      <div class="kpi" style="animation-delay:.12s"><b>${active} sur ${m.length}</b><span>Actifs sur 7 jours</span></div>
    </div>
    <section class="card group-table">
      <div class="gt-row gt-head">
        <span>Membre</span>
        <button data-sort="games">Parties</button>
        <button data-sort="accuracy">Précision</button>
        <button data-sort="mastered">Maîtrise</button>
        <button data-sort="dailyStreak">Défis</button>
        <button data-sort="lastActive">Activité</button>
      </div>
      <div data-gbody></div>
    </section>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', () => (teamId != null ? showAdmin('teams') : showLobby()));
    const draw = () => {
      $$('[data-sort]', root).forEach(b => b.classList.toggle('on', b.dataset.sort === groupUi.sort));
      const k = groupUi.sort;
      const rows = [...m].sort((a, b) => (b[k] ?? -1) - (a[k] ?? -1));
      $('[data-gbody]', root).innerHTML = rows.length ? rows.map((x, i) => `
        <button class="gt-row" data-member="${esc(x.username)}" style="animation-delay:${i * 35}ms">
          <span class="gt-who">${avatar(x, 36)}<b>${esc(x.username)}</b></span>
          <span>${fmt(x.games)}</span>
          <span>${x.accuracy == null ? 'Aucune' : `${Math.round(x.accuracy * 100)} %`}</span>
          <span class="gt-mast">${masteryBar(x)}<small>${x.mastered} sur ${x.total}${x.weak ? `, ${x.weak} à revoir` : ''}</small></span>
          <span>${x.dailyStreak ? `${ICONS.flame}${x.dailyStreak}` : '0'}</span>
          <span class="gt-last">${ago(x.lastActive)}${ICONS.chevronRight}</span>
        </button>`).join('') : '<div class="empty">Ce groupe n\'a pas encore de membre.</div>';
      $$('[data-member]', root).forEach(b => b.addEventListener('click', () => { progressBack = () => showGroup(teamId); showProgress(b.dataset.member); }));
    };
    $$('[data-sort]', root).forEach(b => b.addEventListener('click', () => { groupUi.sort = b.dataset.sort; draw(); }));
    draw();
    keyHandler = e => { if (e.key === 'Escape') showLobby(); };
  });
}

/* =================================================================== */
/* Administration (root et super admins)                                */
/* =================================================================== */

const ROLE_NAMES = { user: 'Joueur', isolated: 'Joueur isolé', admin: 'Administrateur', superadmin: 'Super admin', root: 'Root' };
const adminUi = { tab: 'users', team: 'default', filter: '' };
let adminState = null;

async function showAdmin(tab) {
  if (!S.user?.super) return showLobby();
  if (tab) adminUi.tab = tab;
  history.replaceState(null, '', '#/admin');
  try { adminState = await api('GET', '/api/admin/state'); }
  catch (e) { return toastError(e.message); }
  const tabs = [
    ['users', 'users', 'Joueurs'],
    ['teams', 'layers', 'Groupes et droits'],
    ['settings', 'settings', 'Réglages'],
    ['data', 'database', 'Données'],
  ];
  mount('admin', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Administration', 'Joueurs, groupes, droits et réglages de Port Quiz.')}
    <nav class="tabs" data-tabs>
      ${tabs.map(([k, g, l]) => `<button data-tab="${k}">${glyph(g)}<span>${l}</span></button>`).join('')}
      <i class="tab-ink"></i>
    </nav>
    <div data-panel></div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    $$('[data-tab]', root).forEach(b => b.addEventListener('click', () => { adminUi.tab = b.dataset.tab; drawAdmin(); }));
    drawAdmin();
  });
}

function moveInk() {
  const on = $('[data-tab].on');
  const ink = $('.tab-ink');
  if (!on || !ink) return;
  ink.style.width = `${on.offsetWidth}px`;
  ink.style.transform = `translateX(${on.offsetLeft}px)`;
}

function drawAdmin() {
  const panel = $('[data-panel]');
  if (!panel) return;
  $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === adminUi.tab));
  requestAnimationFrame(moveInk);
  panel.className = 'panel-in';
  void panel.offsetWidth;
  panel.className = 'panel-in show';
  ({ users: adminUsers, teams: adminTeams, settings: adminSettings, data: adminData })[adminUi.tab](panel);
  enhanceSelects(panel);
}

async function adminCall(method, url, body, okMsg) {
  try {
    const r = await api(method, url, body);
    if (r.users) adminState = r;
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) { toastError(e.message); return null; }
}

function teamOptions(selected, withNone = true) {
  return (withNone ? `<option value=""${selected == null ? ' selected' : ''}>Sans groupe</option>` : '') +
    adminState.teams.map(t => `<option value="${t.id}" data-color="${esc(t.color)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
}

function roleOptions(selected) {
  const roles = ['user', 'isolated', 'admin'];
  if (S.user.root) roles.push('superadmin');
  return roles.map(r => `<option value="${r}"${r === selected ? ' selected' : ''}>${ROLE_NAMES[r]}</option>`).join('');
}

function adminUsers(panel) {
  const st = adminState;
  panel.innerHTML = `
    <div class="admin-grid">
      <section class="card section">
        <div class="section-head">
          <h2>Joueurs</h2>
          <input class="input compact" data-ufilter placeholder="Rechercher un joueur" value="${esc(adminUi.filter)}" aria-label="Rechercher un joueur">
        </div>
        <p data-ucount></p>
        <div data-users></div>
      </section>
      <div class="stack">
        <form class="card section" data-create novalidate>
          <h2>Créer un joueur</h2>
          <p>Un avatar et une couleur lui sont attribués au hasard.</p>
          <div class="field"><label for="nu-name">Pseudo</label><input class="input" id="nu-name" maxlength="16" autocomplete="off"></div>
          <div class="field"><label for="nu-pass">Mot de passe</label><input class="input" id="nu-pass" type="password" maxlength="128" autocomplete="new-password"></div>
          <div class="field"><label for="nu-role">Statut</label><select class="select" id="nu-role">${roleOptions('user')}</select></div>
          <div class="field"><label for="nu-team">Groupe</label><select class="select" id="nu-team">${teamOptions(null)}</select></div>
          <button class="btn green block" type="submit">Créer le compte</button>
        </form>
        <section class="card section legend-card">
          <h2>Statuts</h2>
          <dl>
            <dt><span class="role">Joueur</span></dt><dd>Droits de son groupe, ou droits par défaut sans groupe.</dd>
            <dt><span class="role isolated">Joueur isolé</span></dt><dd>Ne voit personne et n'apparaît nulle part. Pas de duel.</dd>
            <dt><span class="role admin">Administrateur</span></dt><dd>Droits du groupe, plus la modification des ports.</dd>
            <dt><span class="role root">Super admin</span></dt><dd>Tous les droits et l'accès à cette page. Nommé par root uniquement.</dd>
          </dl>
        </section>
      </div>
    </div>`;

  const draw = () => {
    const f = adminUi.filter.trim().toLowerCase();
    const users = st.users.filter(u => !f || u.username.toLowerCase().includes(f));
    const count = r => st.users.filter(u => u.role === r).length;
    $('[data-ucount]', panel).textContent = `${plural(st.users.length, 'compte')} : ${count('user')} ${count('user') > 1 ? 'joueurs' : 'joueur'}, ${count('isolated')} ${count('isolated') > 1 ? 'isolés' : 'isolé'}, ${count('admin')} admin, ${count('superadmin') + count('root')} super admin.`;
    $('[data-users]', panel).innerHTML = users.map((u, i) => {
      const fixed = u.role === 'root' || u.username === S.user.username || (u.role === 'superadmin' && !S.user.root);
      const team = st.teams.find(t => t.id === u.team_id);
      return `
        <div class="user-row" style="animation-delay:${Math.min(i, 15) * 25}ms">
          ${avatar(u)}
          <div class="who"><b>${esc(u.username)}${u.username === S.user.username ? ' <small class="you">toi</small>' : ''}</b><small>${plural(u.games, 'partie')}, ${u.last_game ? `vu ${ago(u.last_game)}` : `inscrit le ${dateFr(u.created_at)}`}</small></div>
          ${fixed
            ? `<span class="role ${u.role === 'root' || u.role === 'superadmin' ? 'root' : u.role}">${ROLE_NAMES[u.role]}</span>
               <span class="muted small">${u.role === 'root' ? 'Hors groupe' : team ? esc(team.name) : 'Sans groupe'}</span>
               <span></span>`
            : `<select class="select small" data-role="${esc(u.username)}" aria-label="Statut de ${esc(u.username)}">${roleOptions(u.role)}</select>
               <select class="select small" data-uteam="${esc(u.username)}" aria-label="Groupe de ${esc(u.username)}">${teamOptions(u.team_id)}</select>
               <span class="acts">
                 <button class="icon-btn" data-uprog="${esc(u.username)}" title="Voir sa progression">${glyph('chart')}</button>
                 <button class="icon-btn" data-pass="${esc(u.username)}" title="Changer le mot de passe">${ICONS.key}</button>
                 <button class="icon-btn" data-wipe="${esc(u.username)}" title="Effacer ses données">${ICONS.eraser}</button>
                 <button class="icon-btn danger" data-del="${esc(u.username)}" title="Supprimer le compte">${ICONS.trash}</button>
               </span>`}
        </div>`;
    }).join('') || '<div class="empty">Aucun joueur ne correspond.</div>';
    enhanceSelects(panel);

    $$('[data-role]', panel).forEach(s => s.addEventListener('change', async () => {
      if (await adminCall('PATCH', '/api/admin/users', { username: s.dataset.role, role: s.value }, `${s.dataset.role} est maintenant ${ROLE_NAMES[s.value].toLowerCase()}`)) draw();
    }));
    $$('[data-uteam]', panel).forEach(s => s.addEventListener('change', async () => {
      const t = st.teams.find(x => String(x.id) === s.value);
      if (await adminCall('PATCH', '/api/admin/users', { username: s.dataset.uteam, teamId: s.value || null }, t ? `${s.dataset.uteam} rejoint ${t.name}` : `${s.dataset.uteam} n'a plus de groupe`)) draw();
    }));
    $$('[data-uprog]', panel).forEach(b => b.addEventListener('click', () => { progressBack = () => showAdmin('users'); showProgress(b.dataset.uprog); }));
    $$('[data-pass]', panel).forEach(b => b.addEventListener('click', () => passwordModal(b.dataset.pass)));
    $$('[data-wipe]', panel).forEach(b => b.addEventListener('click', () => wipeModal(b.dataset.wipe, draw)));
    $$('[data-del]', panel).forEach(b => b.addEventListener('click', async () => {
      const name = b.dataset.del;
      if (!(await confirmBox(`Supprimer ${name} ?`, 'Le compte, ses scores, ses succès et sa progression seront supprimés définitivement.', 'Supprimer'))) return;
      if (await adminCall('DELETE', '/api/admin/users', { username: name }, `Compte ${name} supprimé`)) draw();
    }));
  };
  draw();

  $('[data-ufilter]', panel).addEventListener('input', e => { adminUi.filter = e.target.value; draw(); });
  $('[data-create]', panel).addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#nu-name', panel);
    const pass = $('#nu-pass', panel);
    const r = await adminCall('POST', '/api/admin/users', {
      username: name.value.trim(), password: pass.value, role: $('#nu-role', panel).value, teamId: $('#nu-team', panel).value || null,
    }, `Compte ${name.value.trim()} créé`);
    if (r) { name.value = ''; pass.value = ''; draw(); }
  });
}

function passwordModal(name) {
  modal(`
    <div class="modal-head"><h2>Mot de passe de ${esc(name)}</h2><button class="icon-btn" data-close>${ICONS.close}</button></div>
    <form data-pw novalidate>
      <div class="field"><label for="pw-new">Nouveau mot de passe</label><input class="input" id="pw-new" type="password" autocomplete="new-password"></div>
      <p class="note">Ses sessions ouvertes seront fermées.</p>
      <div class="form-error" data-error></div>
      <div class="modal-actions"><button type="button" class="btn soft" data-close>Annuler</button><button class="btn green" type="submit">Changer</button></div>
    </form>`, bg => {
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
}

function wipeModal(name, after) {
  const items = [
    ['scores', 'Scores', 'Toutes ses parties, retirées des classements'],
    ['achievements', 'Succès', 'Les badges débloqués'],
    ['progress', 'Progression', 'Ses statistiques port par port'],
  ];
  modal(`
    <div class="modal-head"><h2>Effacer les données de ${esc(name)}</h2><button class="icon-btn" data-close>${ICONS.close}</button></div>
    <div class="check-list">
      ${items.map(([k, l, d]) => `<label class="perm"><span><b>${l}</b><small>${d}</small></span><span class="toggle"><input type="checkbox" data-wk="${k}" ${k === 'scores' ? 'checked' : ''}><i></i></span></label>`).join('')}
    </div>
    <div class="modal-actions"><button class="btn soft" data-close>Annuler</button><button class="btn danger" data-go>Effacer</button></div>`, bg => {
    $('[data-go]', bg).addEventListener('click', async () => {
      const what = $$('[data-wk]', bg).filter(c => c.checked).map(c => c.dataset.wk);
      if (!what.length) return closeModal();
      for (const w of what) await adminCall('POST', '/api/admin/reset', { what: w, username: name });
      closeModal();
      toast(`Données de ${name} effacées`);
      after?.();
    });
  });
}

function adminTeams(panel) {
  const st = adminState;
  if (adminUi.team !== 'default' && !st.teams.some(t => t.id === adminUi.team)) adminUi.team = 'default';
  panel.innerHTML = `
    <div class="teams-layout">
      <aside class="card section team-list">
        <h2>Groupes</h2>
        <p>Chaque groupe a ses propres droits. Les joueurs sans groupe suivent les droits par défaut.</p>
        <button class="team-item" data-team="default"><i class="dot" style="--c:#6b7582"></i><span><b>Sans groupe</b><small>Droits par défaut, ${plural(st.noTeam, 'joueur')}</small></span>${ICONS.chevronRight}</button>
        ${st.teams.map((t, i) => `<button class="team-item" data-team="${t.id}" style="animation-delay:${i * 30}ms"><i class="dot" style="--c:${esc(t.color)}"></i><span><b>${esc(t.name)}</b><small>${plural(t.members, 'membre')}</small></span>${ICONS.chevronRight}</button>`).join('')}
        <form class="newteam" data-newteam novalidate>
          <input class="input" data-tname maxlength="30" placeholder="Nom du nouveau groupe" aria-label="Nom du nouveau groupe">
          <button class="btn green small" type="submit">${ICONS.plus} Créer</button>
        </form>
      </aside>
      <section class="card section team-edit" data-teamedit></section>
    </div>`;
  $$('[data-team]', panel).forEach(b => b.addEventListener('click', () => {
    adminUi.team = b.dataset.team === 'default' ? 'default' : Number(b.dataset.team);
    drawTeamEditor(panel);
  }));
  $('[data-newteam]', panel).addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('[data-tname]', panel).value.trim();
    const r = await adminCall('POST', '/api/admin/teams', { name }, `Groupe ${name} créé`);
    if (r) {
      const t = r.teams.find(x => x.name.toLowerCase() === name.toLowerCase());
      if (t) adminUi.team = t.id;
      adminTeams(panel);
      enhanceSelects(panel);
    }
  });
  drawTeamEditor(panel);
}

function drawTeamEditor(panel) {
  const st = adminState;
  $$('[data-team]', panel).forEach(b => b.classList.toggle('on', String(b.dataset.team) === String(adminUi.team)));
  const box = $('[data-teamedit]', panel);
  const isDefault = adminUi.team === 'default';
  const team = isDefault ? null : st.teams.find(t => t.id === adminUi.team);
  const perms = isDefault ? st.defaultPerms : team.perms;
  const cats = [];
  for (const p of S.meta.perms) {
    let c = cats.find(x => x.name === p.cat);
    if (!c) cats.push(c = { name: p.cat, items: [] });
    c.items.push(p);
  }
  const members = isDefault ? [] : st.users.filter(u => u.team_id === team.id);
  const others = isDefault ? [] : st.users.filter(u => u.team_id !== team.id && u.role !== 'root');

  box.innerHTML = `
    <div class="team-edit-in">
      <div class="team-edit-head">
        ${isDefault
          ? '<div><h2>Droits par défaut</h2><p>Ils s\'appliquent aux joueurs sans groupe. Un nouveau groupe démarre avec ces droits.</p></div>'
          : `<div class="team-name-row">
               <input class="input team-name" data-tn value="${esc(team.name)}" maxlength="30" aria-label="Nom du groupe">
               <div class="swatches small">${window.COLORS.map(c => `<button type="button" class="swatch${c === team.color ? ' on' : ''}" data-tc="${c}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join('')}</div>
             </div>`}
        <span class="saved" data-saved>${ICONS.tick}Enregistré</span>
      </div>
      ${cats.map((c, ci) => `
        <div class="perm-cat" style="animation-delay:${ci * 50}ms">
          <div class="perm-cat-head">
            <h3>${esc(c.name)}</h3>
            <span><button class="link-btn" data-all="${ci}">Tout activer</button><button class="link-btn" data-none="${ci}">Tout couper</button></span>
          </div>
          ${c.items.map(p => `
            <label class="perm">
              <span><b>${esc(p.label)}</b>${p.desc ? `<small>${esc(p.desc)}</small>` : ''}</span>
              <span class="toggle"><input type="checkbox" data-perm="${p.key}" data-cat="${ci}" ${perms[p.key] ? 'checked' : ''}><i></i></span>
            </label>`).join('')}
        </div>`).join('')}
      <p class="note">Les super admins ont toujours tous les droits. Un joueur isolé ignore les droits de visibilité et de duel. Le statut Administrateur ajoute la modification des ports.</p>
      ${isDefault ? '' : `
        <div class="perm-cat">
          <div class="perm-cat-head"><h3>Membres (${members.length})</h3></div>
          <div class="member-chips">
            ${members.map(u => `<span class="member">${avatar(u, 26)}${esc(u.username)}<button data-rm="${esc(u.username)}" aria-label="Retirer ${esc(u.username)}">${ICONS.close}</button></span>`).join('') || '<span class="muted">Aucun membre pour le moment.</span>'}
          </div>
          ${others.length ? `<div class="add-member"><select class="select small" data-addm aria-label="Ajouter un joueur"><option value="">Ajouter un joueur au groupe</option>${others.map(u => `<option value="${esc(u.username)}">${esc(u.username)}</option>`).join('')}</select></div>` : ''}
        </div>
        <div class="team-actions">
          <button class="btn soft small" data-track>${glyph('chart')} Suivre la progression du groupe</button>
          <button class="btn danger small" data-tdel>${ICONS.trash} Supprimer le groupe</button>
        </div>`}
    </div>`;
  enhanceSelects(box);

  const flashSaved = () => {
    const s = $('[data-saved]', box);
    s.classList.remove('show');
    void s.offsetWidth;
    s.classList.add('show');
  };
  const savePerms = async patch => {
    const r = isDefault
      ? await adminCall('PATCH', '/api/admin/settings', { defaultPerms: patch })
      : await adminCall('PATCH', '/api/admin/teams', { id: team.id, perms: patch });
    if (r) flashSaved();
    return r;
  };
  $$('[data-perm]', box).forEach(c => c.addEventListener('change', async () => {
    if (!(await savePerms({ [c.dataset.perm]: c.checked }))) c.checked = !c.checked;
  }));
  const bulk = async (ci, val) => {
    const patch = {};
    $$(`[data-cat="${ci}"]`, box).forEach(c => { c.checked = val; patch[c.dataset.perm] = val; });
    await savePerms(patch);
  };
  $$('[data-all]', box).forEach(b => b.addEventListener('click', () => bulk(b.dataset.all, true)));
  $$('[data-none]', box).forEach(b => b.addEventListener('click', () => bulk(b.dataset.none, false)));
  if (isDefault) return;

  const tn = $('[data-tn]', box);
  tn.addEventListener('change', async () => {
    if (await adminCall('PATCH', '/api/admin/teams', { id: team.id, name: tn.value.trim() })) { flashSaved(); refreshTeamList(panel); }
    else tn.value = team.name;
  });
  $$('[data-tc]', box).forEach(b => b.addEventListener('click', async () => {
    if (await adminCall('PATCH', '/api/admin/teams', { id: team.id, color: b.dataset.tc })) {
      $$('[data-tc]', box).forEach(x => x.classList.toggle('on', x === b));
      flashSaved();
      refreshTeamList(panel);
    }
  }));
  $$('[data-rm]', box).forEach(b => b.addEventListener('click', async () => {
    if (await adminCall('PATCH', '/api/admin/users', { username: b.dataset.rm, teamId: null }, `${b.dataset.rm} retiré du groupe`)) { refreshTeamList(panel); drawTeamEditor(panel); }
  }));
  $('[data-addm]', box)?.addEventListener('change', async e => {
    const name = e.target.value;
    if (!name) return;
    if (await adminCall('PATCH', '/api/admin/users', { username: name, teamId: team.id }, `${name} rejoint ${team.name}`)) { refreshTeamList(panel); drawTeamEditor(panel); }
  });
  $('[data-track]', box).addEventListener('click', () => showGroup(team.id));
  $('[data-tdel]', box).addEventListener('click', async () => {
    if (!(await confirmBox(`Supprimer le groupe ${team.name} ?`, 'Ses membres passent sans groupe et suivent les droits par défaut. Leurs scores sont conservés.', 'Supprimer'))) return;
    if (await adminCall('DELETE', '/api/admin/teams', { id: team.id }, `Groupe ${team.name} supprimé`)) { adminUi.team = 'default'; adminTeams(panel); enhanceSelects(panel); }
  });
}

function refreshTeamList(panel) {
  const st = adminState;
  for (const t of st.teams) {
    const b = $(`[data-team="${t.id}"]`, panel);
    if (!b) continue;
    $('.dot', b).style.setProperty('--c', t.color);
    $('b', b).textContent = t.name;
    $('small', b).textContent = plural(t.members, 'membre');
  }
  const d = $('[data-team="default"] small', panel);
  if (d) d.textContent = `Droits par défaut, ${plural(st.noTeam, 'joueur')}`;
}

function adminSettings(panel) {
  const spec = S.meta.settings;
  const cur = adminState.settings;
  const sections = [];
  for (const [key, s] of Object.entries(spec)) {
    let sec = sections.find(x => x.name === s.section);
    if (!sec) sections.push(sec = { name: s.section, items: [] });
    sec.items.push({ key, ...s });
  }
  panel.innerHTML = `
    <div class="settings-grid">
      ${sections.map((sec, i) => `
        <section class="card section" style="animation-delay:${i * 50}ms">
          <div class="section-head"><h2>${esc(sec.name)}</h2><span class="saved" data-saved="${i}">${ICONS.tick}Enregistré</span></div>
          ${sec.items.map(it => it.type === 'bool' ? `
            <label class="perm">
              <span><b>${esc(it.label)}</b>${it.desc ? `<small>${esc(it.desc)}</small>` : ''}</span>
              <span class="toggle"><input type="checkbox" data-set="${it.key}" data-sec="${i}" ${cur[it.key] ? 'checked' : ''}><i></i></span>
            </label>` : `
            <div class="perm">
              <span><b>${esc(it.label)}</b><small>De ${it.min} à ${it.max} ${esc(it.unit)}</small></span>
              <span class="stepper" data-step="${it.key}" data-sec="${i}" data-min="${it.min}" data-max="${it.max}">
                <button type="button" data-dec aria-label="Moins">${ICONS.minus}</button>
                <input inputmode="numeric" value="${cur[it.key]}" aria-label="${esc(it.label)}">
                <button type="button" data-inc aria-label="Plus">${ICONS.plus}</button>
              </span>
            </div>`).join('')}
        </section>`).join('')}
    </div>`;
  const flash = i => {
    const s = $(`[data-saved="${i}"]`, panel);
    s.classList.remove('show');
    void s.offsetWidth;
    s.classList.add('show');
  };
  const save = async (key, value, sec) => {
    const r = await adminCall('PATCH', '/api/admin/settings', { settings: { [key]: value } });
    if (r) { flash(sec); S.config[key] = value; }
    return r;
  };
  $$('[data-set]', panel).forEach(c => c.addEventListener('change', async () => {
    if (!(await save(c.dataset.set, c.checked, c.dataset.sec))) c.checked = !c.checked;
  }));
  $$('[data-step]', panel).forEach(st => {
    const input = $('input', st);
    const min = Number(st.dataset.min);
    const max = Number(st.dataset.max);
    let timer = null;
    const commit = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const v = Math.max(min, Math.min(max, Math.round(Number(input.value) || min)));
        input.value = v;
        await save(st.dataset.step, v, st.dataset.sec);
      }, 450);
    };
    const bump = d => {
      const step = max - min >= 100 ? 10 : 1;
      input.value = Math.max(min, Math.min(max, (Number(input.value) || min) + d * step));
      st.classList.remove('bump');
      void st.offsetWidth;
      st.classList.add('bump');
      commit();
    };
    $('[data-dec]', st).addEventListener('click', () => bump(-1));
    $('[data-inc]', st).addEventListener('click', () => bump(1));
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); commit(); });
  });
}

function adminData(panel) {
  panel.innerHTML = `
    <div class="data-grid">
      <section class="card section danger-zone">
        <h2>${glyph('trophy')} Classements</h2>
        <p>Supprime les scores d'un mode ou de tous les modes.</p>
        <div class="field"><label for="rs-mode">Mode</label>
          <select class="select" id="rs-mode">
            <option value="all">Tous les modes</option>
            ${['classic', 'sudden', 'chrono', 'daily', 'review'].map(m => `<option value="${m}">${MODES[m].name}</option>`).join('')}
          </select>
        </div>
        <button class="btn danger" data-reset-scores>Réinitialiser les scores</button>
      </section>
      <section class="card section danger-zone">
        <h2>${glyph('medal')} Succès</h2>
        <p>Retire tous les badges débloqués par tous les joueurs.</p>
        <button class="btn danger" data-reset="achievements">Effacer tous les succès</button>
      </section>
      <section class="card section danger-zone">
        <h2>${glyph('chart')} Progression</h2>
        <p>Efface les statistiques port par port de tout le monde. La révision ciblée repart de zéro.</p>
        <button class="btn danger" data-reset="progress">Effacer toute la progression</button>
      </section>
      <section class="card section danger-zone">
        <h2>${glyph('swords')} Duels</h2>
        <p>Efface l'historique des duels et les compteurs de victoires.</p>
        <button class="btn danger" data-reset="duels">Effacer l'historique des duels</button>
      </section>
      <section class="card section danger-zone">
        <h2>${ICONS.list} Ports</h2>
        <p>Remplace la liste actuelle par les ports d'origine, avec leurs paliers.</p>
        <button class="btn soft" data-reset-ports>Restaurer la liste d'origine</button>
      </section>
    </div>`;
  $('[data-reset-scores]', panel).addEventListener('click', async () => {
    const mode = $('#rs-mode', panel).value;
    const label = mode === 'all' ? 'de tous les modes' : `du mode ${MODES[mode].name}`;
    if (!(await confirmBox('Réinitialiser les scores ?', `Tous les scores ${label} seront supprimés définitivement.`, 'Réinitialiser'))) return;
    await adminCall('POST', '/api/admin/reset', { what: 'scores', mode }, 'Scores réinitialisés');
  });
  const texts = {
    achievements: ['Effacer tous les succès ?', 'Tous les badges de tous les joueurs seront retirés.', 'Succès effacés'],
    progress: ['Effacer toute la progression ?', 'Les statistiques port par port de tous les joueurs seront supprimées.', 'Progression effacée'],
    duels: ['Effacer l\'historique des duels ?', 'Les compteurs de victoires repartent de zéro.', 'Historique des duels effacé'],
  };
  $$('[data-reset]', panel).forEach(b => b.addEventListener('click', async () => {
    const [t, d, ok] = texts[b.dataset.reset];
    if (!(await confirmBox(t, d, 'Effacer'))) return;
    await adminCall('POST', '/api/admin/reset', { what: b.dataset.reset }, ok);
  }));
  $('[data-reset-ports]', panel).addEventListener('click', async () => {
    if (!(await confirmBox('Restaurer les ports ?', "La liste actuelle sera remplacée par les ports d'origine. Les ajouts et modifications seront perdus.", 'Restaurer'))) return;
    await adminCall('POST', '/api/admin/reset-ports', null, "Liste de ports d'origine restaurée");
  });
}

/* =================================================================== */
/* Demarrage                                                            */
/* =================================================================== */

function route() {
  const h = location.hash;
  if (h === '#/ports') return showPorts();
  if (S.guest) return showLobby();
  if (h === '#/admin' && S.user.super) return showAdmin();
  if (h === '#/progress' && !S.user.root) return showProgress();
  if (h === '#/achievements' && !S.user.root) return showAchievements();
  if (h === '#/duel' && S.perms.duel) return showDuelLobby();
  if (h === '#/group' && S.perms.track_group) return showGroup();
  showLobby();
}

window.addEventListener('hashchange', () => {
  if (!S.user || S.game || S.view === 'auth' || S.view === 'duel-intro') return;
  route();
});

(async function boot() {
  try { S.meta = await api('GET', '/api/meta'); } catch { /* meta indisponible */ }
  try {
    const me = await api('GET', '/api/me');
    S.config = me.config || {};
    if (!me.user) {
      if (sessionStorage.getItem('pq_guest')) {
        S.guest = true;
        S.user = GUEST;
        S.daily = me.daily;
        S.perms = guestPerms();
        return route();
      }
      return showAuth();
    }
    sessionStorage.removeItem('pq_guest');
    applyMe(me);
    startEvents();
    route();
  } catch {
    showAuth();
  }
})();
