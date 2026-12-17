'use strict';

/* Maitrise des ports, calculee a partir des statistiques de chaque joueur */

const { q } = require('./db');

function statusOf(s) {
  if (!s || !s.seen) return 'new';
  const ratio = s.correct / s.seen;
  if (s.streak === 0 || ratio < 0.5) return 'weak';
  if (s.streak >= 3 && ratio >= 0.75) return 'mastered';
  return 'learning';
}

function masteryOf(userId) {
  const stats = new Map(q.portStatsOf.all(userId).map(s => [s.port, s]));
  const ports = q.ports.all().map(p => {
    const s = stats.get(p.port);
    return { ...p, seen: s ? s.seen : 0, correct: s ? s.correct : 0, streak: s ? s.streak : 0, lastSeen: s ? s.last_seen : 0, status: statusOf(s) };
  });
  const summary = { total: ports.length, mastered: 0, learning: 0, weak: 0, new: 0, seen: 0, correct: 0, lastActive: 0 };
  for (const p of ports) {
    summary[p.status] += 1;
    summary.seen += p.seen;
    summary.correct += p.correct;
    summary.lastActive = Math.max(summary.lastActive, p.lastSeen);
  }
  summary.accuracy = summary.seen ? summary.correct / summary.seen : null;
  return { ports, summary };
}

module.exports = {
  masteryOf,
};
