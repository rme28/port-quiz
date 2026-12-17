'use strict';

/* Profil et reglages du joueur. */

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
