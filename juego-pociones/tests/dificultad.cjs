/* Calcula los movimientos y las estrellas de cada nivel según su dificultad.
 * Uso: node juego-pociones/tests/dificultad.cjs [partidas] [desde] [hasta]
 * El jugador automático con estrategia juega cada nivel sin límite de movimientos; los movimientos
 * del nivel se fijan para que gane el porcentaje que marca su dificultad (con FIJO=1 se usan los del nivel). Después se juega con esos
 * movimientos y las estrellas salen de las puntuaciones de las victorias. */
'use strict';
const { LEVELS, play } = require('./sim.cjs');
const games = Number(process.argv[2] || 60), from = Number(process.argv[3] || 1), to = Number(process.argv[4] || LEVELS.length);
const TARGET = { tutorial: 0.95, 0: 0.8, 1: 0.6, 2: 0.45 };
// Margen para personas: el jugador automático ve el resultado exacto de cada jugada.
const MARGIN = { tutorial: 6, 0: 3, 1: 2, 2: 1 };
const q = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
const r500 = (n) => Math.max(500, Math.round(n / 500) * 500);
for (const L0 of LEVELS.filter((l) => l.id >= from && l.id <= to)) {
  const target = L0.id <= 3 ? TARGET.tutorial : TARGET[L0.diff || 0];
  const used = [];
  for (let g = 0; g < games; g++) {
    const r = play(Object.assign({}, L0, { moves: 99 }), 11000 + g * 131 + L0.id * 17, true);
    used.push(r.won ? 99 - r.movesLeft : 99);
  }
  used.sort((a, b) => a - b);
  const moves = process.env.FIJO ? L0.moves : Math.max(10, q(used, target) + (L0.id <= 3 ? MARGIN.tutorial : MARGIN[L0.diff || 0]));
  const L = Object.assign({}, L0, { moves });
  const scores = []; let wins = 0, rnd = 0;
  for (let g = 0; g < games; g++) {
    const r = play(L, 31000 + g * 101 + L0.id * 7, true);
    if (r.won) { wins++; scores.push(r.score); }
    if (play(L, 51000 + g * 103 + L0.id * 5, false).won) rnd++;
  }
  scores.sort((a, b) => a - b);
  const stars = [r500(q(scores, 0.1) || 0), r500(q(scores, 0.4) || 0), r500(q(scores, 0.75) || 0)];
  if (stars[1] <= stars[0]) stars[1] = stars[0] + 500;
  if (stars[2] <= stars[1]) stars[2] = stars[1] + 500;
  console.log(JSON.stringify({ id: L0.id, diff: L0.diff || 0, antes: L0.moves, moves, estrategia: Math.round((100 * wins) / games), azar: Math.round((100 * rnd) / games), stars }));
}
