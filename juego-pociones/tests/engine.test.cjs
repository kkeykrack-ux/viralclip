/* Pruebas del motor: node --test juego-pociones/tests/ */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { Board, LEVELS, play, invariants } = require('./sim.cjs');

/* Tablero a medida: letras a-f = tipos 0-5; mayúscula = rayada h; '^' sufijo no; usamos objetos */
function boardFrom(rows, colors = 6) {
  const layout = rows.map((r) => r.replace(/[a-fA-F*]/g, '.'));
  const b = new Board({ layout, colors }, 1);
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const ce = b.cells[r][c];
    if (/[a-f]/.test(ch)) { ce.piece.t = ch.charCodeAt(0) - 97; ce.piece.sp = null; }
    else if (/[A-F]/.test(ch)) { ce.piece.t = ch.charCodeAt(0) - 65; ce.piece.sp = 'h'; }
    else if (ch === '*') { ce.piece.t = -1; ce.piece.sp = 'o'; }
  }));
  return b;
}
const run = (gen) => { let r; const steps = []; while (!(r = gen.next()).done) steps.push(r.value); return { steps, value: r.value }; };

test('los tableros iniciales no tienen combinaciones y siempre hay jugada', () => {
  for (const L of LEVELS) for (let s = 0; s < 40; s++) {
    const b = new Board(L, s * 7919 + L.id);
    invariants(b, `nivel ${L.id}`);
    assert.equal(b.findMatches().length, 0, `nivel ${L.id} empieza con combinación`);
    assert.ok(b.findMove(), `nivel ${L.id} sin jugadas`);
  }
});

test('los objetivos de los niveles son alcanzables en el plano', () => {
  for (const L of LEVELS) {
    assert.ok(L.goals.length >= 1 && L.goals.length <= 3);
    for (const g of L.goals) {
      assert.ok(g.n > 0, `nivel ${L.id}: objetivo ${g.k} vacío`);
      if (g.k === 'collect') assert.ok(g.t < L.colors, `nivel ${L.id}: ficha fuera de los colores`);
    }
    assert.ok(L.stars[0] < L.stars[1] && L.stars[1] < L.stars[2]);
    assert.equal(new Set(L.layout.map((r) => r.length)).size, 1, `nivel ${L.id}: filas de distinto largo`);
  }
});

test('combinación de 3 se borra y la gravedad rellena', () => {
  const b = boardFrom(['abcd', 'bcda', 'aabd', 'cdab'], 4);
  // mover (2,2)b ... construimos una línea: intercambiar (1,0)b con (2,0)? usamos línea directa
  b.cells[2][2].piece.t = 0; // a a a en fila 2
  const res = b.resolveStep(null, 0);
  assert.equal(res.cleared.length, 3);
  assert.equal(res.collected[0], 3);
  b.gravity();
  assert.equal(b.countEmpty(), 0);
});

test('4 en línea crea rayada, L crea frasco, 5 crea orbe', () => {
  let b = boardFrom(['aaaa', 'bcdb', 'cdbc', 'dbcd'], 4);
  let res = b.resolveStep([[0, 1], [1, 1]], 0);
  assert.equal(res.created.length, 1);
  assert.equal(res.created[0].sp, 'h');
  assert.deepEqual([res.created[0].r, res.created[0].c], [0, 1]);
  assert.equal(res.cleared.length, 3);

  b = boardFrom(['abbd', 'acdc', 'aaab', 'cdcd'], 4);
  res = b.resolveStep(null, 0);
  assert.equal(res.created[0].sp, 'b');
  assert.deepEqual([res.created[0].r, res.created[0].c], [2, 0]);
  assert.equal(res.cleared.length, 4);

  b = boardFrom(['aaaaa', 'bcdbc', 'cdbcd', 'dbcdb'], 4);
  res = b.resolveStep(null, 0);
  assert.equal(res.created[0].sp, 'o');
  assert.equal(res.created[0].piece.t, -1);
});

test('la rayada borra su fila entera', () => {
  const b = boardFrom(['abcdab', 'cdAAAb', 'abcdab'], 4);
  const res = b.resolveStep(null, 0);
  assert.ok(res.effects.some((e) => e.kind === 'row' && e.r === 1));
  const rowCleared = res.cleared.filter((x) => x.r === 1).length;
  assert.equal(rowCleared, 6);
});

test('combos: orbe+ficha, orbe+orbe, rayada+rayada, frasco+frasco', () => {
  let b = boardFrom(['*abcab', 'cdcdcd', 'abcdab'], 4);
  let res = b.comboSwap([0, 0], [0, 1]);
  assert.ok(res);
  const aCount = res.cleared.filter((x) => x.piece.t === 0).length;
  assert.equal(aCount, 4);

  b = boardFrom(['**bcab', 'cdcdcd', 'abcdab'], 4);
  res = b.comboSwap([0, 0], [0, 1]);
  assert.equal(res.cleared.length, 18);

  b = boardFrom(['ABcd', 'cdab', 'abcd'], 4);
  res = b.comboSwap([0, 0], [0, 1]);
  assert.ok(res.effects.some((e) => e.kind === 'row') && res.effects.some((e) => e.kind === 'col'));

  b = boardFrom(['abcdabc', 'cdabcda', 'abcdabc', 'cdabcda', 'abcdabc'], 4);
  b.cells[2][2].piece.sp = 'b'; b.cells[2][3].piece.sp = 'b';
  res = b.comboSwap([2, 2], [2, 3]);
  assert.ok(res.cleared.length >= 25);
  assert.equal(b.comboSwap([0, 0], [0, 1]), null);
});

test('piedras: dos golpes; telaraña: se rompe al combinar; gato: se espanta al lado', () => {
  const L = { colors: 4, layout: ['....', 's...', '....', '....'] };
  const b = new Board(L, 3);
  b.cells[0][0].piece.t = 0; b.cells[0][1].piece.t = 0; b.cells[0][2].piece.t = 0;
  b.cells[0][3].piece.t = 1;
  for (let r = 2; r < 4; r++) for (let c = 0; c < 4; c++) b.cells[r][c].piece.t = (r + c) % 2 + 2;
  b.cells[1][1].piece.t = 2; b.cells[1][2].piece.t = 3; b.cells[1][3].piece.t = 2;
  let res = b.resolveStep(null, 0);
  assert.equal(res.stoneHits.length, 1);
  assert.equal(b.cells[1][0].stone, 1);

  const w = new Board({ colors: 4, layout: ['w...', '....', '....'] }, 5);
  w.cells[0][0].piece.t = 1; w.cells[0][1].piece.t = 1; w.cells[0][2].piece.t = 1; w.cells[0][3].piece.t = 0;
  for (let r = 1; r < 3; r++) for (let c = 0; c < 4; c++) w.cells[r][c].piece.t = (r + c) % 2 + 2;
  assert.equal(w.swappable(0, 0), false);
  res = w.resolveStep(null, 0);
  assert.equal(res.webs.length, 1);
  assert.equal(w.cells[0][0].web, 0);

  const k = new Board({ colors: 4, layout: ['c...', '....', '....'] }, 9);
  k.cells[0][1].piece.t = 1; k.cells[0][2].piece.t = 1; k.cells[0][3].piece.t = 1;
  for (let r = 1; r < 3; r++) for (let c = 0; c < 4; c++) k.cells[r][c].piece.t = (r + c) % 2 + 2;
  res = k.resolveStep(null, 0);
  assert.equal(res.cats.length, 1);
  assert.equal(k.countCats(), 0);
});

test('un intercambio sin combinación vuelve atrás y no cambia el tablero', () => {
  const b = new Board(LEVELS[0], 42);
  const before = JSON.stringify(b.cells.map((r) => r.map((c) => c.piece && c.piece.id)));
  // busca un intercambio inválido
  let bad = null;
  for (let r = 0; r < 8 && !bad; r++) for (let c = 0; c < 7 && !bad; c++) if (!b.validSwap([r, c], [r, c + 1])) bad = [[r, c], [r, c + 1]];
  const { value, steps } = run(b.turn(...bad));
  assert.equal(value, false);
  assert.equal(steps.at(-1).kind, 'swapBack');
  assert.equal(JSON.stringify(b.cells.map((r) => r.map((c) => c.piece && c.piece.id))), before);
});

test('partidas completas en todos los niveles (sin errores ni casillas atascadas)', { timeout: 600000 }, () => {
  const report = [];
  for (const L of LEVELS) {
    let wins = 0, starsSum = 0, scoreSum = 0;
    const games = Number(process.env.GAMES || 10);
    for (let g = 0; g < games; g++) {
      const r = play(L, 1000 + g * 31 + L.id * 7, true);
      wins += r.won; starsSum += r.stars; scoreSum += r.score;
    }
    report.push(`nivel ${String(L.id).padStart(2)}: gana ${Math.round((100 * wins) / games)}%  estrellas ${(starsSum / games).toFixed(1)}  puntos ${Math.round(scoreSum / games)}`);
  }
  console.log(report.join('\n'));
});

test('el hielo pierde una capa por cada ficha combinada encima y cuenta para el objetivo', () => {
  const b = boardFrom(['abcdab', 'cdabcd', 'aabcda', 'bcdabc'], 4);
  b.cells[2][0].ice = 2; b.cells[2][1].ice = 1; b.cells[0][0].ice = 1;
  const { Tracker } = require('./sim.cjs');
  const tr = new Tracker({ goals: [{ k: 'ice', n: 2 }] });
  // c en (2,2) con a en (1,2): mueve la a abajo para hacer aaa en la fila 2
  const { steps, value } = run(b.turn([1, 2], [2, 2]));
  assert.equal(value, true);
  steps.filter((s) => s.kind === 'clear').forEach((s) => tr.apply(s.res));
  assert.equal(b.cells[2][0].ice, 1, 'el hielo grueso queda con una capa');
  assert.equal(b.cells[2][1].ice, 0, 'el hielo fino se derrite');
  assert.equal(b.cells[0][0].ice, 1, 'el hielo sin combinación encima sigue igual');
  assert.ok(tr.goals[0].done >= 1);
});

test('cada nivel tiene dificultad, movimientos suficientes y estrellas en orden', () => {
  for (const L of LEVELS) {
    assert.ok([0, 1, 2].includes(L.diff), `nivel ${L.id}: dificultad`);
    assert.ok(L.moves >= 10 && L.moves <= 60, `nivel ${L.id}: movimientos ${L.moves}`);
    assert.ok(L.stars[0] < L.stars[1] && L.stars[1] < L.stars[2], `nivel ${L.id}: estrellas`);
    const sc = L.goals.find((gl) => gl.k === 'score');
    if (sc) assert.ok(L.stars[1] > sc.n, `nivel ${L.id}: la segunda estrella pide más que el objetivo`);
  }
  assert.ok(LEVELS.filter((L) => L.diff === 2).length >= 4, 'hay niveles muy difíciles');
});
