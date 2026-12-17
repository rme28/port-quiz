'use strict';

/* Progression port par port, succes, profil d'un joueur et suivi d'un groupe. */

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
