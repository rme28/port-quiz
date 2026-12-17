'use strict';

/* Choix de l'avatar et ecran de connexion ou d'inscription. */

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
