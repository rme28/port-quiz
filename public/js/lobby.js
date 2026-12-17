'use strict';

/* Accueil : defi du jour, modes, paliers et classement. */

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
