'use strict';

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
    <div class="ptile s-${p.status}" style="animation-delay:${Math.min(i, 30) * 18}ms" title="${esc(STATUS[p.status].one + (p.info ? `. ${p.info}` : ''))}">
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

const achUi = { edit: false };

async function showAchievements() {
  if (S.guest || !S.config.achievements) return showLobby();
  history.replaceState(null, '', '#/achievements');
  let data;
  try { data = await api('GET', '/api/player'); } catch (e) { return toastError(e.message); }
  const editor = !!S.perms.ach_edit;
  if (!editor) achUi.edit = false;
  const all = S.meta?.achievements || [];
  const got = new Map(data.achievements.map(a => [a.code, a.unlocked_at]));
  const n = all.filter(a => got.has(a.code)).length;
  const list = [...all].sort((a, b) => (got.has(b.code) - got.has(a.code)) || a.tier - b.tier);
  const customs = all.filter(a => a.custom);
  mount('ach', `
  ${topbar()}
  <main class="wrap">
    ${pageHead('Succès', 'Des défis à relever en jouant. Les badges dorés sont les plus difficiles.', editor ? `<label class="toggle"><input type="checkbox" data-ach-edit ${achUi.edit ? 'checked' : ''}><i></i>Mode édition</label>` : '')}
    <section class="card ach-head">
      <div class="ach-count"><b>${n}</b><span>sur ${all.length}</span></div>
      <div class="ach-progress"><span class="mbar big"><i class="mg" data-achbar style="width:0"></i></span>
        <div class="tier-legend">
          <span class="t bronze"><i></i>Bronze</span><span class="t silver"><i></i>Argent</span><span class="t gold"><i></i>Or</span>
        </div>
      </div>
    </section>
    ${achUi.edit ? `
    <section class="card section ach-admin">
      <div class="section-head">
        <h2>Succès créés ${customs.length ? `<small class="muted">${customs.length}</small>` : ''}</h2>
        <button class="btn green small" data-ach-add>${ICONS.plus} Nouveau succès</button>
      </div>
      ${customs.length ? `<div class="ach-grid">${customs.map((a, i) => `
        <div class="ach-edit-wrap">
          ${achCard(a, true, i)}
          <span class="acts">
            <button class="icon-btn" data-ach-mod="${a.id}" title="Modifier" aria-label="Modifier ${esc(a.name)}">${ICONS.edit}</button>
            <button class="icon-btn danger" data-ach-del="${a.id}" title="Supprimer" aria-label="Supprimer ${esc(a.name)}">${ICONS.trash}</button>
          </span>
        </div>`).join('')}</div>`
        : `<p class="muted">Aucun succès créé pour l'instant. Les ${all.length} succès d'origine ne sont pas modifiables.</p>`}
      <p class="note">Un nouveau succès se débloque à la fin de la prochaine partie de chaque joueur qui remplit la condition.</p>
    </section>` : ''}
    <div class="ach-grid">${list.map((a, i) => achCard(a, got.has(a.code), i, got.get(a.code))).join('')}</div>
  </main>`, root => {
    bindTopbar(root);
    $('[data-back]', root).addEventListener('click', showLobby);
    $('[data-ach-edit]', root)?.addEventListener('change', e => { achUi.edit = e.target.checked; showAchievements(); });
    $('[data-ach-add]', root)?.addEventListener('click', () => achForm(null));
    $$('[data-ach-mod]', root).forEach(b => b.addEventListener('click', () => achForm(customs.find(a => a.id === Number(b.dataset.achMod)))));
    $$('[data-ach-del]', root).forEach(b => b.addEventListener('click', async () => {
      const a = customs.find(x => x.id === Number(b.dataset.achDel));
      let holders = 0;
      try { holders = (await api('GET', `/api/achievements/holders?code=${encodeURIComponent(a.code)}`)).n; } catch { /* sans compteur */ }
      const text = holders
        ? `${plural(holders, 'joueur')} ${holders > 1 ? 'l\'ont' : 'l\'a'} déjà débloqué et le ${holders > 1 ? 'perdront' : 'perdra'}. Cette suppression est définitive.`
        : 'Personne ne l\'a encore débloqué. Cette suppression est définitive.';
      if (!(await confirmBox(`Supprimer « ${a.name} » ?`, text, 'Supprimer'))) return;
      try {
        S.meta.achievements = (await api('DELETE', '/api/achievements', { id: a.id })).achievements;
        toast(`Succès « ${a.name} » supprimé`);
        showAchievements();
      } catch (e) { toastError(e.message); }
    }));
    setTimeout(() => { const b = $('[data-achbar]', root); if (b) b.style.width = `${pct(n, all.length)}%`; }, 120);
    keyHandler = e => { if (e.key === 'Escape' && !e.target.matches('input')) showLobby(); };
  });
}

/* Icones proposees : pictogrammes de l'interface puis avatars */
const achIcons = () => [...new Set([...Object.keys(GLYPHS), ...Object.keys(window.AVATARS)])];

/* Texte de la condition, identique a celui que le serveur genere si la description reste vide */
function achConditionText(f) {
  const n = fmt(f.threshold || 0);
  const modes = S.meta.achModes || {};
  const where = f.mode !== 'any' ? ` en ${modes[f.mode]}` : '';
  const lvl = f.level ? `, palier ${LEVEL_NAMES[f.level]} ou plus` : '';
  switch (f.kind) {
    case 'streak': return `Enchaîner ${n} bonnes réponses${where}${lvl}`;
    case 'misses': return `Enchaîner ${n} erreurs${where}${lvl}`;
    case 'correct': return `${n} bonnes réponses dans une partie${where}${lvl}`;
    case 'score': return `Marquer ${n} points dans une partie${where}${lvl}`;
    case 'fast': return `${n} réponses en moins de 2 secondes dans une partie${where}${lvl}`;
    case 'perfect': return `Finir une partie sans erreur avec au moins ${n} réponses${where}${lvl}`;
    case 'games': return `Jouer ${n} parties${where}`;
    case 'duel_wins': return `Gagner ${n} duels`;
    case 'mastered': return `Maîtriser ${n} ports`;
    default: return `Relever le défi du jour ${n} jours de suite`;
  }
}

function achForm(a) {
  const triggers = S.meta.triggers || [];
  const modes = S.meta.achModes || {};
  const editing = !!a;
  const f = editing
    ? { name: a.name, desc: a.desc, icon: a.icon, tier: a.tier, kind: a.kind, mode: a.mode, level: a.level, threshold: a.threshold }
    : { name: '', desc: '', icon: 'star', tier: 1, kind: 'streak', mode: 'any', level: 0, threshold: 15 };
  /* La description suit la condition tant qu'elle n'a pas ete ecrite a la main */
  let descAuto = !editing || f.desc === achConditionText(f);
  const trig = () => triggers.find(t => t.key === f.kind);
  modal(`
    <div class="modal-head">
      <h2>${editing ? 'Modifier le succès' : 'Nouveau succès'}</h2>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <form data-aform novalidate>
      <div class="ach-preview" data-apreview></div>
      <div class="field"><label for="af-name">Nom</label><input class="input" id="af-name" maxlength="40" value="${esc(f.name)}" placeholder="Ex. Marathonien" required></div>
      <div class="af-grid">
        <div class="field"><label for="af-kind">Déclencheur</label>
          <select class="select" id="af-kind">${triggers.map(t => `<option value="${t.key}" ${t.key === f.kind ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
        </div>
        <div class="field"><label for="af-th">Seuil</label>
          <input class="input" id="af-th" inputmode="numeric" maxlength="8" value="${f.threshold}">
          <small class="muted af-unit" data-unit></small>
        </div>
        <div class="field" data-row-mode><label for="af-mode">Mode de jeu</label>
          <select class="select" id="af-mode">${Object.entries(modes).map(([k, v]) => `<option value="${k}" ${k === f.mode ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        </div>
        <div class="field" data-row-level><label for="af-level">Palier minimum</label>
          <select class="select" id="af-level">
            <option value="0" ${!f.level ? 'selected' : ''}>Tous les paliers</option>
            ${[2, 3].map(l => `<option value="${l}" ${l === f.level ? 'selected' : ''}>${LEVEL_NAMES[l]} ou plus</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field"><label for="af-desc">Description <small class="muted">écrite toute seule d'après la condition, modifiable</small></label>
        <input class="input" id="af-desc" maxlength="120" value="${esc(f.desc)}">
      </div>
      <div class="field"><span class="label">Rang</span>
        <div class="segmented" data-atier>${[1, 2, 3].map(t => `<button type="button" data-at="${t}">${['Bronze', 'Argent', 'Or'][t - 1]}</button>`).join('')}</div>
      </div>
      <div class="field"><span class="label">Icône</span>
        <div class="icon-pick" data-icons>${achIcons().map(k => `<button type="button" data-ic="${k}" title="${k}" aria-label="Icône ${k}">${glyph(k)}</button>`).join('')}</div>
      </div>
      <div class="form-error" data-error></div>
      <div class="modal-actions">
        <button type="button" class="btn soft" data-close>Annuler</button>
        <button type="submit" class="btn green">${editing ? 'Enregistrer' : 'Créer le succès'}</button>
      </div>
    </form>`, bg => {
    const name = $('#af-name', bg);
    const desc = $('#af-desc', bg);
    const th = $('#af-th', bg);
    const paint = () => {
      const t = trig();
      const scoped = t.game || t.mode;
      $('[data-row-mode]', bg).hidden = !scoped;
      $('[data-row-level]', bg).hidden = !t.game;
      if (!scoped) f.mode = 'any';
      if (!t.game) f.level = 0;
      $('[data-unit]', bg).textContent = `${t.unit}, de ${fmt(t.min)} à ${fmt(t.max)}`;
      if (descAuto) { f.desc = achConditionText(f); desc.value = f.desc; }
      $$('[data-at]', bg).forEach(b => b.classList.toggle('on', Number(b.dataset.at) === f.tier));
      $$('[data-ic]', bg).forEach(b => b.classList.toggle('on', b.dataset.ic === f.icon));
      $('[data-apreview]', bg).innerHTML = achCard({ name: f.name || 'Nom du succès', desc: f.desc || achConditionText(f), icon: f.icon, tier: f.tier }, true);
    };
    name.addEventListener('input', () => { f.name = name.value; paint(); });
    desc.addEventListener('input', () => { f.desc = desc.value; descAuto = !desc.value.trim(); paint(); });
    th.addEventListener('input', () => { th.value = th.value.replace(/\D/g, ''); f.threshold = Number(th.value) || 0; paint(); });
    $('#af-kind', bg).addEventListener('change', e => {
      f.kind = e.target.value;
      const t = trig();
      if (f.threshold < t.min || f.threshold > t.max) { f.threshold = t.min; th.value = t.min; }
      paint();
    });
    $('#af-mode', bg).addEventListener('change', e => { f.mode = e.target.value; paint(); });
    $('#af-level', bg).addEventListener('change', e => { f.level = Number(e.target.value); paint(); });
    $$('[data-at]', bg).forEach(b => b.addEventListener('click', () => { f.tier = Number(b.dataset.at); paint(); }));
    $$('[data-ic]', bg).forEach(b => b.addEventListener('click', () => { f.icon = b.dataset.ic; paint(); }));
    paint();
    name.focus();
    $('[data-aform]', bg).addEventListener('submit', async e => {
      e.preventDefault();
      const body = { ...f, desc: descAuto ? '' : f.desc.trim() };
      try {
        const r = editing
          ? await api('PATCH', '/api/achievements', { ...body, id: a.id })
          : await api('POST', '/api/achievements', body);
        S.meta.achievements = r.achievements;
        closeModal();
        const extra = r.granted ? `, débloqué d'office pour ${plural(r.granted, 'joueur')} qui remplissai${r.granted > 1 ? 'ent' : 't'} déjà la condition` : '';
        toast(`Succès « ${f.name.trim()} » ${editing ? 'modifié' : 'créé'}${extra}`, { long: !!r.granted });
        showAchievements();
      } catch (ex) { $('[data-error]', bg).textContent = ex.message; }
    });
  }, { wide: true });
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
            ${teamChips(u.teams)}
            ${u.role === 'superadmin' ? '<span class="role root">Super admin</span>' : u.role === 'admin' ? '<span class="role admin">Administrateur</span>' : ''}
          </div>
        </div>
      </div>
      <button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button>
    </div>
    <div class="my-stats">
      <div><b>${d.dailyStreak}</b><span>Défis d'affilée</span></div>
      <div><b>${d.duels.wins} sur ${d.duels.played}</b><span>Duels gagnés</span></div>
      <div><b>${d.mastery.mastered} sur ${d.mastery.total}</b><span>Ports maîtrisés</span></div>
    </div>
    ${recordsTable(d.stats)}
    ${S.config.achievements && all.length ? `
      <div class="label" style="margin-bottom:8px">Succès, ${got.size} sur ${all.length}</div>
      <div class="mini-ach">${all.map(a => `<span class="mini ${got.has(a.code) ? 'on ' + TIERS[a.tier] : ''}" title="${esc(a.name)} : ${esc(a.desc)}">${got.has(a.code) ? glyph(a.icon) : ICONS.lock}</span>`).join('')}</div>` : ''}
    <div class="modal-actions">
      ${d.canTrack ? `<button class="btn soft" data-ptrack>${glyph('chart')} Progression</button>` : ''}
      ${online && !d.self ? `<button class="btn" data-pduel>${glyph('swords')} Défier</button>` : ''}
    </div>`, bg => {
    $('[data-ptrack]', bg)?.addEventListener('click', () => { closeModal(); showProgress(d.self ? undefined : u.username); });
    $('[data-pduel]', bg)?.addEventListener('click', () => { closeModal(); Duel.challenge([u.username]); });
  });
}

/* =================================================================== */
/* Suivi d'un groupe (formateur)                                        */
/* =================================================================== */

const groupUi = { sort: 'mastered' };

/* Un formateur qui suit plusieurs groupes passe de l'un a l'autre sans revenir a l'accueil */
function groupSwitch(data) {
  if (!data.groups || data.groups.length < 2) return '';
  return `<div class="group-switch">${data.groups.map(g => `
    <button class="gs${g.id === data.team.id ? ' on' : ''}" data-gswitch="${g.id}" style="--c:${esc(g.color)}"><i></i>${esc(g.name)}</button>`).join('')}</div>`;
}

async function showGroup(teamId, isAdminView = teamId != null) {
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
    ${teamId == null || !isAdminView ? groupSwitch(data) : ''}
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
    $('[data-back]', root).addEventListener('click', () => (isAdminView ? showAdmin('teams') : showLobby()));
    $$('[data-gswitch]', root).forEach(b => b.addEventListener('click', () => showGroup(Number(b.dataset.gswitch), false)));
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
      $$('[data-member]', root).forEach(b => b.addEventListener('click', () => { progressBack = () => showGroup(teamId, isAdminView); showProgress(b.dataset.member); }));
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
const adminUi = { tab: 'users', team: null, filter: '' };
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

function groupsCell(u, editable) {
  const list = adminState.teams.filter(t => u.teams.includes(t.id));
  const chips = list.length
    ? list.slice(0, 2).map(t => `<span class="gchip" style="--c:${esc(t.color)}"><i></i>${esc(t.name)}</span>`).join('') + (list.length > 2 ? `<span class="gchip more">+${list.length - 2}</span>` : '')
    : `<span class="gnone">${u.role === 'root' ? 'Hors groupe' : 'Aucun groupe'}</span>`;
  return editable
    ? `<button type="button" class="ugroups" data-ugroups="${esc(u.username)}" title="Groupes de ${esc(u.username)}">${chips}<span class="ug-edit">${ICONS.chevronRight}</span></button>`
    : `<span class="ugroups static">${chips}</span>`;
}

/* Fenetre d'appartenance : chaque groupe s'active ou se coupe d'un clic, sans bouton enregistrer */
function groupsModal(name, done) {
  const user = () => adminState.users.find(u => u.username === name);
  const paint = bg => {
    const u = user();
    if (!u) return closeModal();
    $('[data-gm-list]', bg).innerHTML = adminState.teams.length ? adminState.teams.map(t => {
      const on = u.teams.includes(t.id);
      return `
        <button type="button" class="gm-row${on ? ' on' : ''}" data-gm="${t.id}" aria-pressed="${on}" style="--c:${esc(t.color)}">
          <i class="dot"></i>
          <span><b>${esc(t.name)}</b><small>${plural(t.members, 'membre')}</small></span>
          <span class="switch${on ? ' on' : ''}"><i></i></span>
        </button>`;
    }).join('') : '<div class="empty">Aucun groupe pour le moment. Crée-en un dans l\'onglet Groupes et droits.</div>';
    $('[data-gm-sum]', bg).textContent = u.teams.length
      ? `Membre de ${plural(u.teams.length, 'groupe')}. Ses droits sont cumulés : chaque droit accordé par un de ses groupes s'applique. Il garde toujours au moins un groupe.`
      : 'Aucun groupe.';
    $$('[data-gm]', bg).forEach(b => b.addEventListener('click', async () => {
      const id = Number(b.dataset.gm);
      const on = user().teams.includes(id);
      b.disabled = true;
      const r = await adminCall('PATCH', '/api/admin/users', on ? { username: name, removeTeam: id } : { username: name, addTeam: id });
      if (r) paint(bg); else b.disabled = false;
    }));
  };
  const bg = modal(`
    <div class="modal-head"><h2>Groupes de ${esc(name)}</h2><button class="icon-btn" data-close aria-label="Fermer">${ICONS.close}</button></div>
    <p class="note" data-gm-sum></p>
    <div class="gm-list" data-gm-list></div>
    <div class="modal-actions"><button class="btn" data-close>Terminé</button></div>`, b => paint(b), { cls: 'narrow' });
  bg.onClosed = () => done?.();
}

function roleOptions(selected) {
  const roles = ['user', 'isolated', 'admin'];
  if (S.user.root) roles.push('superadmin');
  return roles.map(r => `<option value="${r}"${r === selected ? ' selected' : ''}>${ROLE_NAMES[r]}</option>`).join('');
}

function adminUsers(panel) {
  let st = adminState;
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
          ${st.teams.length ? `<div class="field"><label>Groupes</label><div class="chip-pick" data-nu-teams>${st.teams.map(t => `<button type="button" class="cp${t.id === st.defaultTeam ? ' on' : ''}" data-nt="${t.id}" style="--c:${esc(t.color)}"><i></i>${esc(t.name)}</button>`).join('')}</div></div>` : ''}
          <button class="btn green block" type="submit">Créer le compte</button>
        </form>
        <section class="card section legend-card">
          <h2>Statuts</h2>
          <dl>
            <dt><span class="role">Joueur</span></dt><dd>Droits cumulés de ses groupes.</dd>
            <dt><span class="role isolated">Joueur isolé</span></dt><dd>Ne voit personne et n'apparaît nulle part. Pas de duel.</dd>
            <dt><span class="role admin">Administrateur</span></dt><dd>Droits de ses groupes, plus la modification des ports.</dd>
            <dt><span class="role root">Super admin</span></dt><dd>Tous les droits et l'accès à cette page. Nommé par root uniquement.</dd>
          </dl>
        </section>
      </div>
    </div>`;

  const draw = () => {
    st = adminState;
    const f = adminUi.filter.trim().toLowerCase();
    const users = st.users.filter(u => !f || u.username.toLowerCase().includes(f));
    const count = r => st.users.filter(u => u.role === r).length;
    $('[data-ucount]', panel).textContent = `${plural(st.users.length, 'compte')} : ${count('user')} ${count('user') > 1 ? 'joueurs' : 'joueur'}, ${count('isolated')} ${count('isolated') > 1 ? 'isolés' : 'isolé'}, ${count('admin')} admin, ${count('superadmin') + count('root')} super admin.`;
    $('[data-users]', panel).innerHTML = users.map((u, i) => {
      const fixed = u.role === 'root' || u.username === S.user.username || (u.role === 'superadmin' && !S.user.root);
      const groupsEditable = u.role !== 'root' && !(u.role === 'superadmin' && !S.user.root && u.username !== S.user.username);
      return `
        <div class="user-row" style="animation-delay:${Math.min(i, 15) * 25}ms">
          ${avatar(u)}
          <div class="who"><b>${esc(u.username)}${u.username === S.user.username ? ' <small class="you">toi</small>' : ''}</b><small>${plural(u.games, 'partie')}, ${u.last_game ? `vu ${ago(u.last_game)}` : `inscrit le ${dateFr(u.created_at)}`}</small></div>
          ${fixed
            ? `<span class="role ${u.role === 'root' || u.role === 'superadmin' ? 'root' : u.role}">${ROLE_NAMES[u.role]}</span>
               ${groupsCell(u, groupsEditable)}
               <span></span>`
            : `<select class="select small" data-role="${esc(u.username)}" aria-label="Statut de ${esc(u.username)}">${roleOptions(u.role)}</select>
               ${groupsCell(u, true)}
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
    $$('[data-ugroups]', panel).forEach(b => b.addEventListener('click', () => groupsModal(b.dataset.ugroups, draw)));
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
      username: name.value.trim(), password: pass.value, role: $('#nu-role', panel).value,
      teamIds: $$('[data-nt].on', panel).map(b => Number(b.dataset.nt)),
    }, `Compte ${name.value.trim()} créé`);
    if (r) {
      name.value = '';
      pass.value = '';
      $$('[data-nt]', panel).forEach(b => b.classList.toggle('on', Number(b.dataset.nt) === adminState.defaultTeam));
      draw();
    }
  });
  $$('[data-nt]', panel).forEach(b => b.addEventListener('click', () => b.classList.toggle('on')));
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
  if (adminUi.team !== 'model' && !st.teams.some(t => t.id === adminUi.team)) adminUi.team = st.defaultTeam;
  panel.innerHTML = `
    <div class="teams-layout">
      <aside class="card section team-list">
        <h2>Groupes</h2>
        <p>Chaque groupe a ses propres droits. Les nouveaux joueurs entrent dans le groupe par défaut, et un joueur qui perd son dernier groupe y revient.</p>
        ${st.teams.map((t, i) => `<button class="team-item" data-team="${t.id}" style="animation-delay:${i * 30}ms"><i class="dot" style="--c:${esc(t.color)}"></i><span><b>${esc(t.name)}${t.id === st.defaultTeam ? '<em class="def-tag">Par défaut</em>' : ''}</b><small>${plural(t.members, 'membre')}</small></span>${ICONS.chevronRight}</button>`).join('')}
        <button class="team-item model" data-team="model"><i class="dot"></i><span><b>Modèle des nouveaux groupes</b><small>Droits de départ d'un groupe créé</small></span>${ICONS.chevronRight}</button>
        <form class="newteam" data-newteam novalidate>
          <input class="input" data-tname maxlength="30" placeholder="Nom du nouveau groupe" aria-label="Nom du nouveau groupe">
          <button class="btn green small" type="submit">${ICONS.plus} Créer</button>
        </form>
      </aside>
      <section class="card section team-edit" data-teamedit></section>
    </div>`;
  $$('[data-team]', panel).forEach(b => b.addEventListener('click', () => {
    adminUi.team = b.dataset.team === 'model' ? 'model' : Number(b.dataset.team);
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
  const isModel = adminUi.team === 'model';
  const team = isModel ? null : st.teams.find(t => t.id === adminUi.team);
  const isDefault = !isModel && team.id === st.defaultTeam;
  const perms = isModel ? st.defaultPerms : team.perms;
  const cats = [];
  for (const p of S.meta.perms) {
    let c = cats.find(x => x.name === p.cat);
    if (!c) cats.push(c = { name: p.cat, items: [] });
    c.items.push(p);
  }
  const members = isModel ? [] : st.users.filter(u => u.teams.includes(team.id));
  const others = isModel ? [] : st.users.filter(u => !u.teams.includes(team.id) && u.role !== 'root');

  box.innerHTML = `
    <div class="team-edit-in">
      <div class="team-edit-head">
        ${isModel
          ? '<div><h2>Modèle des nouveaux groupes</h2><p>Un groupe créé démarre avec ces droits. Les groupes existants ne changent pas.</p></div>'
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
      <p class="note">Les super admins ont toujours tous les droits. Un joueur isolé ignore les droits de visibilité et de duel. Le statut Administrateur ajoute la modification des ports. Un joueur membre de plusieurs groupes cumule leurs droits.</p>
      ${isModel ? '' : `
        <div class="perm-cat">
          <div class="perm-cat-head"><h3>Membres (${members.length})</h3></div>
          <div class="member-chips">
            ${members.map(u => `<span class="member">${avatar(u, 26)}${esc(u.username)}<button data-rm="${esc(u.username)}" aria-label="Retirer ${esc(u.username)}">${ICONS.close}</button></span>`).join('') || '<span class="muted">Aucun membre pour le moment.</span>'}
          </div>
          ${others.length ? `<div class="add-member"><select class="select small" data-addm aria-label="Ajouter un joueur"><option value="">Ajouter un joueur au groupe</option>${others.map(u => `<option value="${esc(u.username)}">${esc(u.username)}</option>`).join('')}</select></div>` : ''}
        </div>
        <div class="perm-cat">
          <label class="perm">
            <span><b>Groupe par défaut</b><small>${isDefault
              ? 'Les nouveaux joueurs y entrent, et ceux qui perdent leur dernier groupe y reviennent. Pour en changer, active cette option sur un autre groupe.'
              : 'Les nouveaux joueurs y entreront, et ceux qui perdent leur dernier groupe y reviendront.'}</small></span>
            <span class="toggle"><input type="checkbox" data-tdefault ${isDefault ? 'checked disabled' : ''}><i></i></span>
          </label>
        </div>
        <div class="team-actions">
          <button class="btn soft small" data-track>${glyph('chart')} Suivre la progression du groupe</button>
          <button class="btn danger small" data-tdel ${isDefault ? 'disabled title="Le groupe par défaut ne peut pas être supprimé"' : ''}>${ICONS.trash} Supprimer le groupe</button>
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
    const r = isModel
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
  if (isModel) return;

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
    if (await adminCall('PATCH', '/api/admin/users', { username: b.dataset.rm, removeTeam: team.id }, `${b.dataset.rm} retiré du groupe`)) { refreshTeamList(panel); drawTeamEditor(panel); }
  }));
  $('[data-addm]', box)?.addEventListener('change', async e => {
    const name = e.target.value;
    if (!name) return;
    if (await adminCall('PATCH', '/api/admin/users', { username: name, addTeam: team.id }, `${name} rejoint ${team.name}`)) { refreshTeamList(panel); drawTeamEditor(panel); }
  });
  $('[data-track]', box).addEventListener('click', () => showGroup(team.id));
  $('[data-tdefault]', box)?.addEventListener('change', async e => {
    if (await adminCall('POST', '/api/admin/teams/default', { id: team.id }, `${team.name} devient le groupe par défaut`)) { adminTeams(panel); enhanceSelects(panel); }
    else e.target.checked = false;
  });
  $('[data-tdel]', box).addEventListener('click', async () => {
    const fallback = st.teams.find(t => t.id === st.defaultTeam)?.name || 'le groupe par défaut';
    if (!(await confirmBox(`Supprimer le groupe ${team.name} ?`, `Ses membres le quittent. Ceux qui n'avaient que ce groupe rejoignent ${fallback}. Les scores sont conservés.`, 'Supprimer'))) return;
    if (await adminCall('DELETE', '/api/admin/teams', { id: team.id }, `Groupe ${team.name} supprimé`)) { adminUi.team = adminState.defaultTeam; adminTeams(panel); enhanceSelects(panel); }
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

const fileSize = n => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);
const backupDate = ts => new Date(ts).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/* Copies quotidiennes faites par le serveur, et copie a la demande telechargee par le navigateur */
async function fillBackups(box) {
  try {
    const { backups, keep } = await api('GET', '/api/admin/backups');
    if (!keep) {
      box.innerHTML = '<p class="backup-empty">Copies automatiques désactivées sur ce serveur (BACKUP_KEEP=0).</p>';
      return;
    }
    box.innerHTML = backups.length
      ? `<ul class="backup-list">${backups.map(b => `<li><span>${backupDate(b.at)}</span><small>${fileSize(b.size)}</small></li>`).join('')}</ul>`
      : '<p class="backup-empty">Aucune copie pour le moment.</p>';
  } catch (e) { box.innerHTML = `<p class="backup-empty">${esc(e.message)}</p>`; }
}

function adminData(panel) {
  panel.innerHTML = `
    <div class="data-grid">
      <section class="card section backup-card">
        <h2>${glyph('database')} Sauvegardes</h2>
        <p>Le serveur copie la base chaque jour et garde les 7 dernières copies. Le téléchargement contient tout : comptes, groupes, scores, succès et ports.</p>
        <div data-backups><p class="backup-empty">Chargement</p></div>
        <a class="btn" href="/api/admin/backup" download>Télécharger une copie</a>
      </section>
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
  fillBackups($('[data-backups]', panel));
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

/* Site installable sur l'ecran d'accueil ; le service worker ne touche jamais a l'API */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { /* navigateur sans support */ }));
}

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
