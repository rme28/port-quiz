'use strict';

/* Erreur renvoyee telle quelle au navigateur, avec son code HTTP */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

module.exports = {
  HttpError,
};
