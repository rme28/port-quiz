'use strict';

/* Partie en cours et ecran de resultats. */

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
