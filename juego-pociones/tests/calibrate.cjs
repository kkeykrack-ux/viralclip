/* Calibra estrellas y dificultad: node juego-pociones/tests/calibrate.cjs [partidas] */
'use strict';
const { LEVELS, play } = require('./sim.cjs');
const games = Number(process.argv[2] || 30);
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
for (const L of LEVELS) {
  const wins = [];
  let movesLeft = 0;
  for (let g = 0; g < games; g++) {
    const r = play(L, 50000 + g * 97 + L.id * 13, true);
    if (r.won) { wins.push(r.score); movesLeft += r.movesLeft; }
  }
  wins.sort((a, b) => a - b);
  console.log(JSON.stringify({ id: L.id, win: Math.round((100 * wins.length) / games), movesLeftAvg: wins.length ? +(movesLeft / wins.length).toFixed(1) : 0,
    p40: pct(wins, 0.4) || 0, p75: pct(wins, 0.75) || 0, min: wins[0] || 0 }));
}
