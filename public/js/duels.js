'use strict';

/* Duels en direct et choix des adversaires. */

/* =================================================================== */
/* Duels en direct, de 2 a 20 joueurs dans la meme salle               */
/* =================================================================== */

const CANCEL_TEXT = {
  host: 'Le défi a été annulé',
  expired: 'Le défi a expiré',
  started: 'La partie a commencé sans toi',
  empty: 'Plus assez de joueurs en ligne, la salle est fermée',
  undecided: 'L\'hôte n\'a pas lancé la partie',
};

const SLOT_LABEL = { pending: 'Attend', in: 'Prêt', out: 'Refusé', late: 'Pas répondu', left: 'Parti' };

/* Titre de l'onglet qui clignote tant qu'une invitation attend et que la page est en arriere-plan */
let attentionTimer = null;
const baseTitle = document.title;
function attention(text) {
  stopAttention();
  if (!document.hidden) return;
  let on = false;
  attentionTimer = setInterval(() => { on = !on; document.title = on ? text : baseTitle; }, 1000);
}
function stopAttention() {
  clearInterval(attentionTimer);
  attentionTimer = null;
  document.title = baseTitle;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) stopAttention(); });

const Duel = {
  room: null,
  hosting: false,
  incoming: null,
  wait: null,
  pt: null,

  presence() {
    if (S.guest || !S.user || S.user.root || !S.perms.duel) return;
    clearTimeout(this.pt);
    this.pt = setTimeout(async () => {
      let r;
      try { r = await api('GET', '/api/duel/players'); } catch { return; }
      S.duelPlayers = r.players;
      S.duelMax = r.max || 19;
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

  async challenge(usernames, level = duelUi.level) {
    const list = [].concat(usernames);
    try {
      const view = await api('POST', '/api/duel/invite', { usernames: list, level });
      this.hosting = true;
      this.incoming = null;
      this.room = view;
      this.dock();
      this.roomModal();
    } catch (e) { toastError(e.message); }
  },

  /* ---- Salle d'attente cote hote : fenetre verrouillee, seul le bouton Annuler la ferme */

  roomModal() {
    const r = this.room;
    const solo = r.players.length === 1;
    const html = solo
      ? `<div class="duel-call">
          <div class="call-faces">
            ${avatar(S.user, 72)}
            <span class="call-vs">${glyph('swords')}</span>
            <span class="call-ring">${avatar(r.players[0], 72)}</span>
          </div>
          <h2>Défi envoyé</h2>
          <p data-room-sub></p>
          ${duelLevelTag(r.level, true)}
          <div class="call-timer"><i data-ctimer></i></div>
          <div class="modal-actions spread" data-room-acts></div>
        </div>`
      : `<div class="duel-call room">
          <div class="room-host">
            <span class="call-ring">${avatar(r.host, 64)}</span>
            <div>
              <h2>Salle de duel ${duelLevelTag(r.level)}</h2>
              <p data-room-sub></p>
            </div>
          </div>
          <div class="room-grid" data-room-grid></div>
          <div class="call-timer"><i data-ctimer></i></div>
          <div class="modal-actions spread" data-room-acts></div>
        </div>`;
    const bg = modal(html, null, { cls: solo ? 'narrow' : 'room-modal', locked: true });
    bg.onClosed = () => {
      if (this.room && this.room.id === r.id) {
        api('POST', '/api/duel/cancel', { id: r.id }).catch(() => {});
        this.room = null;
      }
    };
    this.timerKey = null;
    this.paintRoom();
  },

  /* Barre de temps : relancee seulement quand l'echeance change (nouvelle phase, relance) */
  paintTimer(scope, r) {
    const bar = $('[data-ctimer]', scope);
    if (!bar) return;
    const end = Date.now() + r.expiresIn;
    const key = `${r.id}:${r.phase}`;
    if (this.timerKey && this.timerKey.key === key && Math.abs(this.timerKey.end - end) < 2000) return;
    this.timerKey = { key, end };
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = '';
    bar.style.animationDuration = `${r.expiresIn}ms`;
  },

  paintRoom() {
    const r = this.room;
    const bg = $('.modal-bg');
    if (!r || !bg || !$('[data-room-acts]', bg)) return;
    const count = s => r.players.filter(p => p.state === s).length;
    const missing = r.players.filter(p => p.state !== 'in');
    const ready = count('in');
    const grid = $('[data-room-grid]', bg);
    if (grid) {
      const known = new Map($$('[data-rp]', grid).map(el => [el.dataset.rp, el]));
      r.players.forEach((p, i) => {
        let el = known.get(p.username);
        if (!el) {
          el = document.createElement('div');
          el.dataset.rp = p.username;
          el.style.animationDelay = `${i * 35}ms`;
          el.innerHTML = `${avatar(p, 48)}<b>${esc(p.username)}</b><small></small><i class="rp-tick">${ICONS.tick}</i>`;
          grid.append(el);
        }
        if (el.dataset.state && el.dataset.state !== p.state) {
          el.classList.remove('flip');
          void el.offsetWidth;
          el.classList.add('flip');
        }
        el.dataset.state = p.state;
        el.className = `rp ${p.state}${el.classList.contains('flip') ? ' flip' : ''}`;
        $('small', el).textContent = SLOT_LABEL[p.state];
      });
    }
    const names = list => list.map(p => p.username).join(', ');
    const sub = $('[data-room-sub]', bg);
    if (r.players.length === 1) {
      const p = r.players[0];
      sub.innerHTML = r.phase === 'decide' || p.state !== 'pending'
        ? `<b>${esc(p.username)}</b> ${p.state === 'late' ? 'n\'a pas répondu à temps' : 'a refusé'}`
        : `En attente de la réponse de <b>${esc(p.username)}</b>`;
    } else if (r.phase === 'decide') {
      sub.innerHTML = `Il manque <b>${esc(names(missing))}</b>. Lance sans ${missing.length > 1 ? 'eux' : 'cette personne'}, relance ou annule.`;
    } else {
      sub.textContent = count('pending')
        ? `${ready} sur ${r.players.length} ${ready > 1 ? 'ont' : 'a'} accepté. La partie démarre toute seule quand tout le monde a accepté.`
        : 'Tout le monde a accepté, lancement';
    }
    const canRetry = r.players.some(p => ['out', 'late', 'left'].includes(p.state));
    const acts = $('[data-room-acts]', bg);
    acts.innerHTML = `
      <button class="btn soft" data-cancel>Annuler</button>
      ${canRetry ? `<button class="btn soft" data-retry>${glyph('swords')} Relancer ${missing.length - count('pending') > 1 ? 'les absents' : esc(r.players.find(p => ['out', 'late', 'left'].includes(p.state)).username)}</button>` : ''}
      ${r.players.length > 1 || ready ? `<button class="btn green" data-launch ${ready ? '' : 'disabled'}>${glyph('swords')} <span>${ready ? `Lancer à ${ready + 1}` : 'Lancer'}</span></button>` : ''}`;
    $('[data-cancel]', acts).addEventListener('click', () => closeModal());
    $('[data-retry]', acts)?.addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try { this.room = await api('POST', '/api/duel/reinvite', { id: r.id }); this.paintRoom(); }
      catch (err) { toastError(err.message); this.paintRoom(); }
    });
    const go = $('[data-launch]', acts);
    go?.addEventListener('click', async () => {
      /* Lancer alors que quelqu'un manque demande un second clic, pour ne laisser personne de cote par erreur */
      const force = missing.length > 0;
      if (force && !go.dataset.armed) {
        go.dataset.armed = '1';
        go.classList.replace('green', 'danger');
        $('span', go).textContent = `Confirmer sans ${missing.length > 1 ? plural(missing.length, 'joueur') : missing[0].username}`;
        setTimeout(() => { if (go.isConnected && go.dataset.armed) this.paintRoom(); }, 4000);
        return;
      }
      go.disabled = true;
      try { await api('POST', '/api/duel/launch', { id: r.id, force }); }
      catch (err) { toastError(err.message); this.paintRoom(); }
    });
    this.paintTimer(bg, r);
  },

  onRoom(view) {
    if (!this.room || this.room.id !== view.id) return;
    this.room = view;
    if (this.hosting) this.paintRoom();
    else this.dock();
  },

  onClosed(d) {
    if (!this.room || this.room.id !== d.id) return;
    const solo = this.room.players.length === 1;
    const name = this.room.players[0]?.username;
    this.room = null;
    const bg = $('.modal-bg');
    if (bg) { bg.onClosed = null; closeModal(); }
    const text = d.reason === 'declined'
      ? (solo ? `${name} n'a pas accepté le duel` : 'Personne n\'a accepté le défi')
      : d.reason === 'undecided' ? 'Salle fermée, la partie n\'a pas été lancée' : CANCEL_TEXT[d.reason] || 'La salle est fermée';
    toast(text, { icon: glyph('swords') });
  },

  /* ---- Cote invite : carte fixe en bas a droite, presente sur tous les ecrans */

  onInvite(d) {
    if (S.view === 'duel-intro' || (S.game && S.game.mode === 'duel')) return;
    if (this.room && this.room.id !== d.id) return;
    if (this.room && this.room.id === d.id) this.room = null;
    this.incoming = d;
    Sound.ring();
    this.dock();
    attention(`${d.from.username} te défie`);
  },

  async answer(accept) {
    const inv = this.incoming;
    if (!inv) return;
    this.incoming = null;
    if (!accept) {
      this.dock();
      api('POST', '/api/duel/respond', { id: inv.id, accept: false }).catch(() => {});
      return;
    }
    try {
      const r = await api('POST', '/api/duel/respond', { id: inv.id, accept: true });
      /* Le joueur etait en partie solo : il l'abandonne pour rejoindre la salle */
      const G = S.game;
      if (G && G.mode !== 'duel') {
        clearTimers();
        hideSheet();
        S.game = null;
        api('POST', '/api/game/quit', { gameId: G.id }).catch(() => {});
        showLobby();
      }
      if (r.id && S.view !== 'duel-intro') {
        this.hosting = false;
        this.room = r;
      }
    } catch (e) { toastError(e.message); }
    this.dock();
  },

  leaveRoom() {
    const r = this.room;
    if (!r) return;
    this.room = null;
    this.dock();
    api('POST', '/api/duel/cancel', { id: r.id }).catch(() => {});
  },

  /* Dessine la carte selon l'etat : invitation recue, salle rejointe, ou rien */
  dock() {
    let el = $('#duel-dock');
    const inv = this.incoming;
    const room = !this.hosting ? this.room : null;
    if (!inv && !room) {
      stopAttention();
      if (el) { el.classList.add('leaving'); setTimeout(() => el.remove(), 220); el.id = ''; }
      this.timerKey = null;
      return;
    }
    if (!el) {
      el = document.createElement('aside');
      el.id = 'duel-dock';
      el.className = 'duel-dock';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-live', 'polite');
      document.body.append(el);
    }
    const solo = S.game && S.game.mode !== 'duel' ? S.game : null;
    const busy = solo
      ? `<p class="dd-warn">${solo.mode === 'daily' ? 'Accepter arrête ton défi du jour, enregistré tel quel.' : 'Accepter abandonne ta partie en cours.'}</p>` : '';
    if (inv) {
      const others = inv.players.filter(p => p.username !== S.user.username);
      el.dataset.mode = 'invite';
      el.innerHTML = `
        <div class="dd-head">
          <span class="call-ring">${avatar(inv.from, 46)}</span>
          <div class="dd-title">
            <b>${esc(inv.from.username)} ${others.length ? 'lance un duel' : 'te défie !'}</b>
            <small>${others.length ? `${plural(inv.players.length + 1, 'joueur')}, palier` : 'Palier'} ${LEVEL_NAMES[inv.level] || 'Confirmé'} ${multText(LEVEL_MULT[inv.level] || 1.5)}</small>
          </div>
        </div>
        ${others.length ? `<div class="dd-stack">${avatarStack(others, 7)}</div>` : ''}
        ${busy}
        <div class="call-timer"><i data-ctimer></i></div>
        <div class="dd-acts">
          <button class="btn soft small" data-dd-no>Refuser</button>
          <button class="btn green small" data-dd-yes>${glyph('swords')} ${solo ? 'Accepter et quitter' : 'Accepter'}</button>
        </div>`;
      $('[data-dd-no]', el).addEventListener('click', () => this.answer(false));
      $('[data-dd-yes]', el).addEventListener('click', e => { e.currentTarget.disabled = true; this.answer(true); });
      this.timerKey = null;
      this.paintTimer(el, { id: inv.id, phase: 'invite', expiresIn: inv.expiresIn });
      return;
    }
    stopAttention();
    const ready = room.players.filter(p => p.state === 'in').length;
    const sub = room.phase === 'decide'
      ? `Il manque du monde, ${esc(room.host.username)} décide de lancer ou non`
      : `Prêt. ${ready} sur ${room.players.length} invités ${ready > 1 ? 'ont' : 'a'} accepté`;
    el.dataset.mode = 'room';
    el.innerHTML = `
      <div class="dd-head">
        <span class="call-ring">${avatar(room.host, 46)}</span>
        <div class="dd-title">
          <b>Salle de ${esc(room.host.username)} ${duelLevelTag(room.level)}</b>
          <small>${sub}</small>
        </div>
      </div>
      <div class="dd-players">${room.players.map(p => `<span class="dd-p ${p.state}" title="${esc(p.username)} : ${SLOT_LABEL[p.state]}">${avatar(p, 30)}</span>`).join('')}</div>
      ${busy}
      <div class="call-timer"><i data-ctimer></i></div>
      <div class="dd-acts"><button class="btn soft small" data-dd-leave>Quitter la salle</button></div>`;
    $('[data-dd-leave]', el).addEventListener('click', () => this.leaveRoom());
    this.paintTimer(el, room);
  },

  onCancel(d) {
    const wasIncoming = this.incoming?.id === d.id;
    const wasRoom = this.room?.id === d.id;
    if (!wasIncoming && !wasRoom) return;
    const from = this.incoming?.from?.username || this.room?.host?.username;
    if (wasIncoming) this.incoming = null;
    if (wasRoom) this.room = null;
    this.dock();
    const text = d.reason === 'expired' ? `Le défi de ${from} a expiré`
      : d.reason === 'undecided' ? `${from} n'a pas lancé la partie`
      : CANCEL_TEXT[d.reason] || CANCEL_TEXT.host;
    toast(text, { icon: glyph('swords') });
  },

  /* ---- Partie */

  onStart(d) {
    this.room = null;
    this.incoming = null;
    this.dock();
    const bg = $('.modal-bg');
    if (bg) { bg.onClosed = null; closeModal(); }
    clearTimers();
    setupGame({ id: d.gameId, mode: 'duel', level: d.level || 0, q: d.question, state: d.state });
    const G = S.game;
    const others = d.players.filter(p => p.username !== S.user.username);
    G.duel = {
      id: d.duelId,
      players: d.players,
      others,
      opponent: others[0],
      multi: others.length > 1,
      total: d.total,
      level: d.level || 2,
      live: {},
    };
    this.intro(G, d.startsIn);
  },

  intro(G, startsIn) {
    const end = performance.now() + startsIn;
    const o = G.duel.others;
    const size = o.length <= 4 ? 84 : o.length <= 9 ? 64 : 48;
    const right = G.duel.multi
      ? `<div class="vs-side right vs-crowd">
          <div class="vs-grid" style="--n:${Math.min(o.length, o.length <= 4 ? 2 : o.length <= 9 ? 3 : 5)}">
            ${o.map((p, i) => `<span class="vs-mini" style="animation-delay:${600 + i * 70}ms">${avatar(p, size)}<small>${esc(p.username)}</small></span>`).join('')}
          </div>
          <b>${plural(o.length, 'adversaire')}</b>
        </div>`
      : `<div class="vs-side right">${avatar(G.duel.opponent, 128)}<b>${esc(G.duel.opponent.username)}</b></div>`;
    mount('duel-intro', `
      <div class="vs-screen${G.duel.multi ? ' multi' : ''}">
        <div class="vs-side left">${avatar(S.user, 128)}<b>${esc(S.user.username)}</b></div>
        <div class="vs-mid"><span class="vs-text">VS</span><div class="vs-count" data-count></div></div>
        ${right}
        <p class="vs-rules">${G.duel.total} questions en palier ${LEVEL_NAMES[G.duel.level]}, les mêmes pour ${G.duel.multi ? `les ${G.duel.players.length} joueurs` : 'vous deux'}. Vitesse et séries comptent.</p>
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
    if (G.duel.multi) {
      return `
        <div class="duel-rank" data-drank>
          <span class="dr-place"><b data-dr-place>1er</b><small>sur ${G.duel.players.length}</small></span>
          <div class="dr-lead" data-dr-lead></div>
        </div>`;
    }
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
    const b = G.duel.live[G.duel.opponent.username]?.score || 0;
    me.classList.toggle('lead', a > b);
    them.classList.toggle('lead', b > a);
  },

  /* Classement en direct, du meilleur score au moins bon, abandons en dernier */
  standings(G, mine) {
    return G.duel.players.map(p => {
      const me = p.username === S.user.username;
      const l = me ? mine : G.duel.live[p.username] || {};
      return { ...p, me, answered: l.answered || 0, score: l.score || 0, correct: l.correct || 0, forfeit: !!l.forfeit };
    }).sort((a, b) => a.forfeit - b.forfeit || b.score - a.score || b.answered - a.answered || a.username.localeCompare(b.username));
  },

  /* Panneau de course : les quatre premiers, plus soi-meme si on est plus loin */
  paintRace(G, flash) {
    const rows = this.standings(G, G.state);
    const myIdx = rows.findIndex(r => r.me);
    const place = $('[data-dr-place]');
    if (place) {
      const txt = ordinal(myIdx + 1);
      if (place.textContent !== txt) {
        place.textContent = txt;
        place.classList.remove('bump');
        void place.offsetWidth;
        place.classList.add('bump');
      }
      $('[data-drank]').classList.toggle('lead', myIdx === 0 && rows[0].score > 0);
      $('[data-dr-lead]').innerHTML = rows[0].score > 0 && myIdx !== 0
        ? `${avatar(rows[0], 26)}<span><small>En tête</small><b>${esc(rows[0].username)}</b></span>`
        : `<span><small>${myIdx === 0 && rows[0].score > 0 ? 'Tu mènes la course' : 'Départ'}</small><b>${plural(G.duel.players.length, 'joueur')}</b></span>`;
    }
    let box = $('[data-race]');
    if (!box) {
      const top = $('.game-top');
      if (!top) return;
      top.insertAdjacentHTML('afterend', '<ol class="race" data-race></ol>');
      box = $('[data-race]');
    }
    const shown = rows.slice(0, 4);
    if (myIdx >= 4) shown.push(rows[myIdx]);
    const before = new Map($$('[data-lane]', box).filter(el => el.offsetParent).map(el => [el.dataset.lane, el.getBoundingClientRect().top]));
    const keep = new Set(shown.map(r => r.username));
    $$('[data-lane]', box).forEach(el => { if (!keep.has(el.dataset.lane)) el.remove(); });
    shown.forEach((r, i) => {
      let el = $(`[data-lane="${CSS.escape(r.username)}"]`, box);
      if (!el) {
        el = document.createElement('li');
        el.dataset.lane = r.username;
        el.innerHTML = `<span class="lane-n"></span>${avatar(r, 26)}<span class="lane-name">${r.me ? 'Toi' : esc(r.username)}</span><span class="lane-track"><i></i></span><b class="lane-score" data-v="0">0</b>`;
      }
      el.className = `lane${r.me ? ' me' : ''}${r.forfeit ? ' out' : ''}${i === 4 ? ' far' : ''}${i === 0 && r.score > 0 ? ' first' : ''}`;
      $('.lane-n', el).textContent = rows.indexOf(r) + 1;
      $('.lane-track i', el).style.width = `${(r.answered / G.duel.total) * 100}%`;
      const sc = $('.lane-score', el);
      if (Number(sc.dataset.v) !== r.score) { countUp(sc, Number(sc.dataset.v || 0), r.score, 450); sc.dataset.v = r.score; }
      box.append(el);
      if (flash && flash.username === r.username) {
        void el.offsetWidth;
        el.classList.add(flash.ok ? 'hit' : 'miss');
      }
    });
    if (reducedMotion) return;
    $$('[data-lane]', box).forEach(el => {
      if (!el.offsetParent) return;
      const was = before.get(el.dataset.lane);
      el.getAnimations().forEach(a => a.cancel());
      if (was == null) { el.animate([{ opacity: 0, transform: 'translateX(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' }); return; }
      const dy = was - el.getBoundingClientRect().top;
      if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.9,.25,1.15)' });
    });
  },

  paintMe(G) {
    if (G.duel.multi) return this.paintRace(G);
    this.paintSide($('[data-ds-me]'), G.state.answered, G.duel.total, G.state.score);
    this.lead(G);
  },

  onProgress(d) {
    const G = S.game;
    if (G && G.duel && G.duel.id === d.duelId) {
      G.duel.live[d.username] = { ...(G.duel.live[d.username] || {}), ...d };
      if (d.forfeit && G.duel.multi) toast(`${d.username} abandonne`, { icon: glyph('flag') });
      if (G.duel.multi) {
        if (S.view === 'game') this.paintRace(G, d.forfeit ? null : { username: d.username, ok: d.last });
      } else {
        const el = $('[data-ds-them]');
        this.paintSide(el, d.answered, d.total, d.score);
        if (el) {
          el.classList.remove('hit', 'miss');
          void el.offsetWidth;
          el.classList.add(d.last ? 'hit' : 'miss');
        }
        this.lead(G);
      }
      if (!d.forfeit) Sound.rival();
      return;
    }
    if (this.wait && this.wait.id === d.duelId && S.view === 'duel-wait') {
      this.wait.live[d.username] = { ...(this.wait.live[d.username] || {}), ...d };
      this.paintWait();
    }
  },

  afterFinish(G, res) {
    const end = res.duelEnd || S.duelEnds[G.duel.id];
    S.game = null;
    if (end) return this.showEnd(end);
    this.wait = { ...G.duel, me: res };
    const multi = G.duel.multi;
    mount('duel-wait', `
      ${topbar()}
      <section class="results duel-waiting">
        <div class="badge-big blue spin-slow">${glyph('stopwatch')}</div>
        <h1>Tu as terminé !</h1>
        <p class="final-sub" data-wait-sub></p>
        ${multi
          ? `<ol class="race wait-race" data-wait-list></ol>`
          : `<div class="wait-cards">
              <div class="wait-card">${avatar(S.user, 56)}<b>${fmt(res.score)}</b><span>${res.correct} sur ${res.answered}</span></div>
              <div class="wait-card live" data-wait-them>${avatar(G.duel.opponent, 56)}<b data-wait-score>0</b><span data-wait-n></span><div class="ds-bar"><i></i></div></div>
            </div>`}
      </section>`, root => { bindTopbar(root); this.paintWait(); });
  },

  paintWait() {
    const w = this.wait;
    if (!w) return;
    const total = w.total;
    const mine = { answered: w.me.answered, score: w.me.score, correct: w.me.correct };
    const rows = this.standings({ duel: w }, mine);
    const playing = rows.filter(r => !r.me && !r.forfeit && r.answered < total);
    const sub = $('[data-wait-sub]');
    if (sub) {
      sub.textContent = !w.multi
        ? `${w.opponent.username} répond encore. Le résultat s'affichera dès sa dernière réponse.`
        : playing.length
          ? `Encore ${plural(playing.length, 'joueur')} en course. Le classement final s'affichera dès la dernière réponse.`
          : 'Calcul du classement final';
    }
    if (!w.multi) {
      const el = $('[data-wait-them]');
      const t = w.live[w.opponent.username] || { answered: 0, score: 0 };
      if (!el) return;
      $('.ds-bar i', el).style.width = `${(t.answered / total) * 100}%`;
      $('[data-wait-score]', el).textContent = fmt(t.score);
      $('[data-wait-n]', el).textContent = `${t.answered} sur ${total}`;
      return;
    }
    const box = $('[data-wait-list]');
    if (!box) return;
    box.innerHTML = rows.map((r, i) => `
      <li class="lane${r.me ? ' me' : ''}${r.forfeit ? ' out' : ''}${i === 0 && r.score > 0 ? ' first' : ''}">
        <span class="lane-n">${i + 1}</span>${avatar(r, 26)}
        <span class="lane-name">${r.me ? 'Toi' : esc(r.username)}</span>
        <span class="lane-track"><i style="width:${(r.answered / total) * 100}%"></i></span>
        <span class="lane-state">${r.forfeit ? 'Abandon' : r.answered >= total ? 'Terminé' : `${r.answered} sur ${total}`}</span>
        <b class="lane-score">${fmt(r.score)}</b>
      </li>`).join('');
  },

  onEnd(p) {
    S.duelEnds[p.duelId] = p;
    const G = S.game;
    if (G && G.duel && G.duel.id === p.duelId) {
      if (G.busy && !p.forfeit && p.ranking.some(r => !r.you && !r.forfeit)) return;
      clearTimers();
      S.game = null;
      return this.showEnd(p);
    }
    if (S.view === 'duel-wait' || S.view === 'duel-intro' || !S.game) return this.showEnd(p);
    toast(p.outcome === 'win' ? 'Duel gagné' : p.outcome === 'tie' ? 'Duel à égalité' : 'Duel perdu', { icon: glyph('swords') });
  },

  showEnd(p) {
    if (S.view === 'duel-end' && this.shown === p.duelId) return;
    this.shown = p.duelId;
    this.wait = null;
    S.game = null;
    const win = p.outcome === 'win';
    const tie = p.outcome === 'tie';
    const you = p.ranking.find(r => r.you);
    const others = p.ranking.filter(r => !r.you);
    const multi = p.size > 2;
    let title;
    let sub;
    if (!multi) {
      const them = others[0];
      title = win ? 'Victoire !' : tie ? 'Égalité parfaite' : 'Défaite';
      sub = `${p.total} questions, ${you.correct} bonnes réponses pour toi, ${them.correct} pour ${them.username}.`;
      if (them.forfeit) sub = `${them.username} a abandonné, la victoire est pour toi.`;
      if (p.forfeit) sub = 'Tu as abandonné ce duel.';
    } else {
      title = p.forfeit ? 'Abandon' : win ? 'Victoire !' : tie ? 'Égalité en tête' : `${ordinal(p.place)} sur ${p.size}`;
      sub = p.forfeit
        ? 'Tu as quitté la salle avant la fin, tu es classé après les joueurs restés en course.'
        : `${p.total} questions, ${you.correct} bonnes réponses. ${win ? `Tu devances ${plural(p.size - 1, 'adversaire')}.` : tie ? 'Plusieurs joueurs partagent la première place.' : `${p.ranking[0].username} remporte la salle.`}`;
    }
    const side = (s, isWinner, cls) => `
      <div class="dp ${cls}${isWinner ? ' winner' : ''}">
        <div class="dp-crown">${isWinner ? glyph('crown') : ''}</div>
        ${avatar(s, 96)}
        <b class="dp-name">${esc(s.username)}</b>
        <span class="dp-score" data-to="${s.score}">0</span>
        <small>${s.forfeit ? 'Abandon' : `${s.correct} sur ${p.total}, série de ${s.bestCombo}`}</small>
      </div>`;
    const step = (s, rank) => s ? `
      <div class="pod p${rank}${s.you ? ' is-you' : ''}">
        <div class="pod-face">
          ${s.place === 1 && s.won ? `<span class="dp-crown">${glyph('crown')}</span>` : ''}
          ${avatar(s, rank === 1 ? 84 : 66)}
          <b>${esc(s.username)}</b>
          <span class="pod-score" data-to="${s.score}">0</span>
        </div>
        <div class="pod-step"><span>${s.place}</span></div>
      </div>` : '<div class="pod empty"></div>';
    const podium = multi
      ? `<div class="podium3">${step(p.ranking[1], 2)}${step(p.ranking[0], 1)}${step(p.ranking[2], 3)}</div>
         <ol class="final-rank">${p.ranking.map((r, i) => `
           <li class="${r.you ? 'me' : ''}${r.forfeit ? ' out' : ''}" style="animation-delay:${1100 + i * 50}ms">
             <span class="fr-place">${r.forfeit ? '' : r.place}</span>${avatar(r, 32)}
             <span class="fr-name">${esc(r.username)}${r.you ? ' <em>toi</em>' : ''}<small>${r.forfeit ? 'Abandon' : `${r.correct} sur ${p.total}, série de ${r.bestCombo}`}</small></span>
             <b>${fmt(r.score)}</b>
           </li>`).join('')}</ol>`
      : `<div class="duel-podium">
          ${side(you, win, 'left')}
          <div class="dp-vs">VS</div>
          ${side(others[0], others[0].won, 'right')}
        </div>`;
    Sound.end(win);
    if (p.unlocked?.length) Sound.unlock();
    mount('duel-end', `
      ${topbar()}
      <section class="results duel-end ${win ? 'is-win' : tie ? 'is-tie' : 'is-loss'}${multi ? ' is-multi' : ''}">
        <h1 class="duel-title">${title}</h1>
        <p class="final-sub">${esc(sub)}</p>
        ${podium}
        ${unlockBlock(p.unlocked)}
        ${mistakesBlock(p.mistakes)}
        <div class="result-actions">
          <button class="btn soft" data-menu>Accueil</button>
          <button class="btn soft" data-others>Autres adversaires</button>
          <button class="btn" data-rematch>${glyph('swords')} Revanche${multi ? ' générale' : ''}</button>
        </div>
      </section>`, root => {
      bindTopbar(root);
      $$('[data-to]', root).forEach(el => setTimeout(() => countUp(el, 0, Number(el.dataset.to), 1100), multi ? 800 : 500));
      if (win) setTimeout(confetti, 900);
      $('[data-menu]', root).addEventListener('click', showLobby);
      $('[data-others]', root).addEventListener('click', () => showDuelLobby());
      $('[data-rematch]', root).addEventListener('click', () => this.challenge(others.map(o => o.username), p.level || duelUi.level));
      keyHandler = e => { if (e.key === 'Escape') showLobby(); };
      refreshMe().catch(() => {});
    });
  },
};

function avatarStack(list, max) {
  const shown = list.slice(0, max);
  const rest = list.length - shown.length;
  return `<span class="av-stack">${shown.map((p, i) => `<span style="z-index:${max - i}">${avatar(p, 34)}</span>`).join('')}${rest > 0 ? `<span class="av-more">+${rest}</span>` : ''}</span>`;
}

/* =================================================================== */
/* Choix des adversaires                                                */
/* =================================================================== */

const duelUi = { sel: new Set(), level: Number(localStorage.getItem('pq_duel_level')) || 2 };

/* Badge du palier d'un duel, avec le multiplicateur de points */
function duelLevelTag(l, block = false) {
  if (!l) return '';
  const tag = `<span class="lvl-tag l${l}">${LEVEL_NAMES[l]} ${multText(LEVEL_MULT[l])}</span>`;
  return block ? `<div class="duel-lvl">Palier ${tag}</div>` : tag;
}

/* Un joueur est selectionnable s'il est libre et que le palier choisi lui est ouvert */
const pickable = p => (p.status ? p.status !== 'duel' : !p.busy) && (p.maxLevel || 3) >= duelUi.level;

async function showDuelLobby() {
  if (S.guest || !S.perms.duel) return showLobby();
  if (!levelAllowed(duelUi.level)) duelUi.level = [2, 1].find(levelAllowed);
  history.replaceState(null, '', '#/duel');
  mount('duel', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Duel en direct', 'Défie un ou plusieurs joueurs connectés : mêmes questions au même moment, le meilleur score l\'emporte.')}
    <div class="duel-layout">
      <section class="card duel-hero">
        <div class="duel-emblem">${glyph('swords')}</div>
        <ul class="duel-rules">
          <li>${glyph('users')}<span><b>Jusqu'à 20 joueurs</b> dans la même salle</span></li>
          <li>${glyph('list')}<span><b>${S.config.duelQuestions || 10} questions</b> identiques pour tous</span></li>
          <li>${glyph('flame')}<span><b>Vitesse et séries</b> font grimper le score</span></li>
          <li>${glyph('chart')}<span><b>Classement en direct</b> pendant la partie</span></li>
          <li>${glyph('flag')}<span><b>Abandon</b> égale dernière place</span></li>
        </ul>
      </section>
      <section class="card section duel-pick">
        <div class="section-head">
          <h2>Joueurs connectés</h2>
          <span class="live-pill"><span class="live-dot on"></span>En direct</span>
        </div>
        <div class="levels duel-levels">
          <span class="levels-label">${glyph('layers')}Palier</span>
          <div class="level-switch" data-dlevels style="--i:${duelUi.level - 1}">
            <i class="level-thumb"></i>
            ${[1, 2, 3].map(l => `
              <button data-dlevel="${l}" ${levelAllowed(l) ? '' : 'disabled'} class="${l === duelUi.level ? 'on' : ''}" title="${esc(S.meta?.levels?.[l]?.desc || '')}">
                <b>${levelAllowed(l) ? '' : ICONS.lock}${LEVEL_NAMES[l]}</b><small>${multText(LEVEL_MULT[l])}</small>
              </button>`).join('')}
          </div>
        </div>
        <div class="duel-players" data-dplayers><div class="empty">Recherche des joueurs connectés</div></div>
        <div class="pick-bar" data-pickbar></div>
      </section>
    </div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    $$('[data-dlevel]', root).forEach(b => b.addEventListener('click', () => {
      const l = Number(b.dataset.dlevel);
      if (!levelAllowed(l) || l === duelUi.level) return;
      duelUi.level = l;
      localStorage.setItem('pq_duel_level', String(l));
      $('[data-dlevels]', root).style.setProperty('--i', l - 1);
      $$('[data-dlevel]', root).forEach(x => x.classList.toggle('on', x === b));
      Sound.tap();
      drawDuelPlayers();
    }));
    keyHandler = e => { if (e.key === 'Escape') showLobby(); };
    Duel.presence();
  });
}

function drawDuelPlayers() {
  const box = $('[data-dplayers]');
  if (!box) return;
  const list = S.duelPlayers || [];
  const max = S.duelMax || 19;
  const free = new Set(list.filter(pickable).map(p => p.username));
  for (const n of [...duelUi.sel]) if (!free.has(n)) duelUi.sel.delete(n);
  const known = box.dataset.drawn === '1';
  box.dataset.drawn = '1';
  box.innerHTML = list.length ? list.map((p, i) => {
    const on = duelUi.sel.has(p.username);
    const ok = pickable(p);
    const state = p.busy ? 'En plein duel'
      : !ok ? `Palier ${LEVEL_NAMES[duelUi.level]} fermé`
      : p.status === 'playing' ? 'En partie, peut quand même accepter' : 'Disponible';
    return `
    <button type="button" class="dplayer pick${ok ? '' : ' busy'}${on ? ' on' : ''}" data-pick="${esc(p.username)}" ${ok ? '' : 'disabled'} aria-pressed="${on}" style="${known ? 'animation:none' : `animation-delay:${i * 40}ms`}">
      ${avatar(p, 44)}
      <span class="who"><b>${esc(p.username)}</b><small>${state}${p.teams?.length ? `, ${esc(p.teams.map(t => t.name).join(', '))}` : ''}</small></span>
      <span class="pick-box">${ICONS.tick}</span>
    </button>`;
  }).join('')
    : `<div class="empty">${glyph('users')}<div>Aucun adversaire connecté pour l'instant.<br>La liste se met à jour toute seule.</div></div>`;
  $$('[data-pick]', box).forEach(b => b.addEventListener('click', () => {
    const n = b.dataset.pick;
    if (duelUi.sel.has(n)) duelUi.sel.delete(n);
    else if (duelUi.sel.size >= max) return toast(`${max} adversaires au maximum, soit 20 joueurs avec toi`, { icon: glyph('users') });
    else duelUi.sel.add(n);
    b.classList.toggle('on', duelUi.sel.has(n));
    b.setAttribute('aria-pressed', duelUi.sel.has(n));
    drawPickBar();
  }));
  drawPickBar();
}

function drawPickBar() {
  const bar = $('[data-pickbar]');
  if (!bar) return;
  const list = S.duelPlayers || [];
  const free = list.filter(pickable);
  const max = S.duelMax || 19;
  const picked = list.filter(p => duelUi.sel.has(p.username));
  bar.hidden = !free.length;
  const n = picked.length;
  bar.innerHTML = `
    <div class="pick-info">
      ${n ? avatarStack(picked, 6) : ''}
      <span>${n ? `<b>${plural(n, 'adversaire')}</b>, ${plural(n + 1, 'joueur')} dans la salle` : `Sélectionne jusqu'à ${max} adversaires`}</span>
    </div>
    <div class="pick-actions">
      ${free.length > 1 ? `<button class="btn soft small" data-pickall>${n === Math.min(free.length, max) ? 'Tout retirer' : 'Tout sélectionner'}</button>` : ''}
      <button class="btn" data-go ${n ? '' : 'disabled'}>${glyph('swords')} ${n > 1 ? 'Lancer le défi' : 'Défier'}</button>
    </div>`;
  $('[data-pickall]', bar)?.addEventListener('click', () => {
    if (duelUi.sel.size === Math.min(free.length, max)) duelUi.sel.clear();
    else free.slice(0, max).forEach(p => duelUi.sel.add(p.username));
    drawDuelPlayers();
  });
  $('[data-go]', bar).addEventListener('click', () => {
    const names = [...duelUi.sel];
    if (names.length) Duel.challenge(names);
  });
}
