/* Jugador automático: juega niveles completos usando la misma secuencia que el juego. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = {};
vm.createContext(ctx);
for (const f of ['engine.js', 'levels.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const { Board, Tracker, mulberry32 } = ctx.PR.Engine;
const { LEVELS } = ctx.PR.Levels;

function invariants(b, where) {
  const ids = new Set();
  b.eachCell((ce, r, c) => {
    if (ce.hole) { assert.equal(ce.piece, null, `${where}: ficha en hueco ${r},${c}`); return; }
    if (ce.stone) { assert.equal(ce.piece, null, `${where}: ficha sobre piedra ${r},${c}`); return; }
    assert.ok(ce.piece, `${where}: casilla vacía ${r},${c}`);
    assert.ok(!ids.has(ce.piece.id), `${where}: ficha duplicada`);
    ids.add(ce.piece.id);
    if (ce.web) assert.ok(!ce.piece.cat, `${where}: gato en telaraña`);
  });
}

/* ---------- jugador automático ---------- */
function clone(b, seed) {
  const n = Object.create(Object.getPrototypeOf(b));
  Object.assign(n, b);
  n.cells = b.cells.map((row) => row.map((ce) => Object.assign({}, ce, { piece: ce.piece ? Object.assign({}, ce.piece) : null })));
  n.rng = mulberry32(seed);
  return n;
}
function weigh(tr) {
  let v = tr.score / 100;
  for (const g of tr.goals) v += g.k === 'score' ? 0 : Math.min(g.done, g.n) * 25;
  return v;
}
function iceLayers(b) { let n = 0; b.eachCell((ce) => { n += ce.ice || 0; }); return n; }
function play(L, seed, greedy) {
  const b = new Board(L, seed);
  const tr = new Tracker(L);
  const rng = mulberry32(seed + 1);
  let moves = L.moves, made = 0;
  const consume = (gen, where) => {
    let r;
    while (!(r = gen.next()).done) {
      const s = r.value;
      if (s.kind === 'clear') tr.apply(s.res);
      if (s.kind === 'fall') assert.equal(b.countEmpty(), 0, `${where}: casillas sin rellenar`);
    }
    return r.value;
  };
  while (moves > 0 && !tr.complete()) {
    const all = b.allMoves();
    assert.ok(all.length, `nivel ${L.id}: sin jugadas en reposo`);
    assert.equal(b.findMatches().length, 0, `nivel ${L.id}: combinación sin resolver en reposo`);
    invariants(b, `nivel ${L.id}`);
    let pick = all[(rng() * all.length) | 0];
    if (greedy) {
      let best = -1;
      const sample = all.length > 14 ? all.sort(() => rng() - 0.5).slice(0, 14) : all;
      for (const m of sample) {
        const c = clone(b, seed + made);
        const t2 = new Tracker(L);
        t2.goals.forEach((g, i) => { g.done = tr.goals[i].done; });
        t2.score = tr.score;
        let r; const gen = c.turn(...m);
        while (!(r = gen.next()).done) if (r.value.kind === 'clear') t2.apply(r.value.res);
        const v = weigh(t2) - weigh(tr) + (iceLayers(b) - iceLayers(c)) * 10 + rng() * 0.5;
        if (v > best) { best = v; pick = m; }
      }
    }
    const ok = consume(b.turn(...pick), `nivel ${L.id}`);
    assert.equal(ok, true);
    moves--; made++;
    if (tr.complete()) break;
    consume(b.afterMove(made), `nivel ${L.id}`);
  }
  const won = tr.complete();
  if (won) { consume(b.magic(moves), `nivel ${L.id} magia`); invariants(b, `nivel ${L.id} magia`); }
  let stars = 0;
  if (won) stars = 1 + (tr.score >= L.stars[1]) + (tr.score >= L.stars[2]);
  return { won, score: tr.score, stars, movesLeft: moves };
}

module.exports = { ctx, Board, Tracker, mulberry32, LEVELS, play, invariants };
