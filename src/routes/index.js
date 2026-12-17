'use strict';

/* Table de toutes les routes de l'API, cle "METHODE /chemin" */

module.exports = {
  ...require('./account'),
  ...require('./content'),
  ...require('./boards'),
  ...require('./duels'),
  ...require('./admin'),
  ...require('./game'),
};
