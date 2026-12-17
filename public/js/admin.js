'use strict';

/* Administration, reservee a root et aux super admins. */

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
