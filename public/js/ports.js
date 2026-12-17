'use strict';

/* Liste des ports et mode edition. */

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
