'use strict';

/* Dates : le defi du jour change a minuit, heure de Paris */

const { q } = require('./db');

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (t = Date.now()) => dayFmt.format(t);
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400e3; };
let nextDayCache = { day: '', at: 0 };
function nextDayAt() {
  const now = Date.now();
  const today = dayKey(now);
  if (nextDayCache.day === today) return nextDayCache.at;
  let lo = now;
  let hi = now + 3600e3;
  while (dayKey(hi) === today) { lo = hi; hi += 3600e3; }
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(mid) === today) lo = mid; else hi = mid;
  }
  nextDayCache = { day: today, at: hi };
  return hi;
}

function dailyStreak(userId) {
  const days = q.dailyDays.all(userId).map(r => dayNum(r.day));
  if (!days.length) return 0;
  const today = dayNum(dayKey());
  if (days[0] < today - 1) return 0;
  let n = 1;
  for (let i = 1; i < days.length && days[i] === days[i - 1] - 1; i++) n++;
  return n;
}

function since(period) {
  if (period === 'week') return Date.now() - 7 * 86400e3;
  return 0;
}

module.exports = {
  dayKey, dayNum, nextDayAt, dailyStreak, since,
};
