'use strict';

/* Navigation entre les ecrans et demarrage. */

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
