'use strict';

/* Temps reel : flux Server-Sent Events et presence en ligne */

const listeners = new Map();
function broadcast(type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners.keys()) res.write(msg);
}
function sendTo(userId, type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [res, id] of listeners) if (id === userId) res.write(msg);
}
function onlineIds() {
  return new Set([...listeners.values()].filter(id => id != null));
}
let presenceTimer = null;
function presenceChanged() {
  clearTimeout(presenceTimer);
  presenceTimer = setTimeout(() => broadcast('presence', { online: onlineIds().size }), 800);
}
setInterval(() => { for (const res of listeners.keys()) res.write(': ping\n\n'); }, 25e3).unref();

module.exports = {
  listeners, broadcast, sendTo, onlineIds, presenceChanged,
};
