// Quick checks of the move verification: node test.js
"use strict";
const assert = require("node:assert");
const V = require("./verify"), { G } = V;
const skey = s => `${s.pos},${s.m},${s.br}`;
function shortest(lv) {
  const p = G.parse(lv), s0 = G.init(p), prev = new Map([[skey(s0), null]]);
  let q = [s0];
  while (q.length) {
    const nq = [];
    for (const s of q) {
      if (G.atExits(p, s)) { let path = "", k = skey(s); while (prev.get(k)) { const [pk, d] = prev.get(k); path = d + path; k = pk; } return path; }
      for (let d = 0; d < 4; d++) { const t = G.step(p, s, ...G.DIRS[d]).s, k = skey(t); if (!prev.has(k)) { prev.set(k, [skey(s), d]); nq.push(t); } }
    }
    q = nq;
  }
  return null;
}
let n = 0;
for (const w of G.WORLDS) w.levels.forEach((lv, i) => {
  const path = shortest(lv);
  assert.ok(V.solves(lv, path), `${w.id}-${i} solves`);
  assert.strictEqual(path.length, lv.min, `${w.id}-${i} min`);
  assert.strictEqual(V.stars(lv, path.length), 3);
  assert.ok(!V.solves(lv, path.slice(0, -1)), "one move short fails");
  assert.ok(!V.solves(lv, path + "0"), "moves after the exit fail");
  n++;
});
assert.ok(!V.solves(G.WORLDS[0].levels[0], "45"));
assert.ok(!V.solves(G.WORLDS[0].levels[0], ""));
const d = new Date(), today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
assert.ok(V.dateIsCurrent(today));
assert.ok(!V.dateIsCurrent("2020-1-1"));
assert.ok(!V.dateIsCurrent("2026-2-30"));
const dl = V.dailyLevel(today);
assert.ok(V.solvesDaily(today, shortest(dl)));
assert.ok(!V.solvesDaily(today, "0"));
const rl = V.raceLevels(today);
assert.ok(V.solvesRace(today, rl.map(shortest)));
assert.ok(!V.solvesRace(today, rl.map(shortest).slice(0, 4)));
console.log(`ok: ${n} levels, daily (${dl.min} moves) and race checked`);
// word of the day
const ans = G.wordFor(today);
assert.ok(/^[a-z]{5}$/.test(ans));
assert.ok(V.solvesWord(today, ["crane", ans].filter((x, i, a) => a.indexOf(x) === i)));
assert.ok(!V.solvesWord(today, ["crane"].concat(ans === "crane" ? ["xxxxx"] : [])));
assert.ok(!V.solvesWord(today, ["aaaaa", "bbbbb", "ccccc", "ddddd", "eeeee", "fffff", ans]));
assert.ok(!V.solvesWord(today, [ans, ans]));
console.log(`ok: word of the day ${today} checked`);
