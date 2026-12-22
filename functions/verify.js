// Checks a player's moves against the real rules, so coins can only be earned by solving levels.
"use strict";
const G = require("./game");

const PATH_RE = /^[0-3]{1,800}$/;

function levelByKey(k) {
  const m = /^([wp]\d{1,4})-(\d{1,2})$/.exec(String(k));
  if (!m) return null;
  const w = G.WORLDS.find(x => x.id === m[1]);
  const lv = w && w.levels[+m[2]];
  return lv ? { world: w, lv } : null;
}

// true when the moves (digits 0..3 = up, down, left, right) end with both characters on their exits
function solves(lv, path) {
  if (typeof path !== "string" || !PATH_RE.test(path)) return false;
  const p = G.parse(lv);
  let s = G.init(p);
  for (let i = 0; i < path.length; i++) {
    if (G.atExits(p, s)) return false; // the game ends as soon as both are out
    const [dx, dy] = G.DIRS[+path[i]];
    s = G.step(p, s, dx, dy).s;
  }
  return G.atExits(p, s);
}

const stars = (lv, n) => n == null ? 0 : n <= lv.min ? 3 : n <= Math.ceil(lv.min * 1.4) ? 2 : 1;

// dates look like the game's today(): "2026-12-21" (month and day without leading zero)
function parseDate(d) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(d));
  if (!m) return null;
  const y = +m[1], mo = +m[2], da = +m[3];
  const t = Date.UTC(y, mo - 1, da, 12);
  const back = new Date(t);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== da) return null;
  return { y, mo, da, t, weekday: back.getUTCDay() };
}
// players in any time zone: accept dates within about a day and a half of now
function dateIsCurrent(d, now = Date.now()) {
  const p = parseDate(d);
  return !!p && Math.abs(p.t - now) <= 38 * 3600 * 1000;
}

// the same daily level and race levels the page builds from the date
function dailyLevel(d) {
  const p = parseDate(d), key = "daily-" + d;
  return G.genLevel(key, G.DAILY_CFG[p.weekday]) || G.genLevel(key + "-b", { n: 6, dens: .25, min: 8, max: 30 });
}
function raceLevels(d) {
  const key = "race-" + d, out = [];
  for (let i = 0; i < G.RACE_LEVELS; i++) {
    const lv = G.genLevel(`${key}-${i}`, { n: 6, dens: .24, ice: i > 2 ? .2 : 0, pairs: i === 4 ? 1 : 0, min: 6 + i, max: 9 + i })
      || G.genLevel(`${key}-${i}-b`, { n: 5, dens: .2, min: 4, max: 20 });
    lv.limit = lv.min + G.RACE_SLACK;
    out.push(lv);
  }
  return out;
}
// the word of the day: at most 6 guesses of 5 letters, the last one is the answer
function solvesWord(d, guesses) {
  if (!Array.isArray(guesses) || guesses.length < 1 || guesses.length > 6) return false;
  if (!guesses.every(g => typeof g === "string" && /^[a-z]{5}$/.test(g))) return false;
  const ans = G.wordFor(d);
  return guesses[guesses.length - 1] === ans && guesses.indexOf(ans) === guesses.length - 1;
}
function solvesDaily(d, path) { const lv = dailyLevel(d); return !!lv && solves(lv, path); }
function solvesRace(d, paths) {
  if (!Array.isArray(paths) || paths.length !== G.RACE_LEVELS) return false;
  return raceLevels(d).every((lv, i) => solves(lv, paths[i]) && paths[i].length <= lv.limit);
}

module.exports = { G, levelByKey, solves, stars, parseDate, dateIsCurrent, dailyLevel, raceLevels, solvesDaily, solvesRace, solvesWord };
