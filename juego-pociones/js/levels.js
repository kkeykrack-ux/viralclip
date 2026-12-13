/* Pociones Revueltas — niveles.
 * Fichas: 0 seta · 1 hoja · 2 cristal · 3 runa · 4 luna · 5 gota
 * Plano: . ficha · # hueco · w telaraña · s piedra · k piedra agrietada · c gato
 * Objetivos: collect (t, n) · web · stone · cat · score (n)
 */
(function (root) {
  'use strict';
  const FULL = ['........', '........', '........', '........', '........', '........', '........', '........'];

  const LEVELS = [
    { moves: 20, colors: 5, stars: [6500, 15000, 23000], goals: [{ k: 'collect', t: 0, n: 15 }], layout: FULL,
      intro: { title: '¡Bienvenida al taller!', text: 'Desliza una ficha hacia su vecina para juntar 3 iguales. Lleva las setas al caldero.' } },
    { moves: 22, colors: 5, stars: [8000, 17500, 28000], goals: [{ k: 'collect', t: 1, n: 18 }, { k: 'collect', t: 4, n: 18 }], layout: FULL,
      intro: { title: 'Fichas especiales', text: 'Junta 4 en línea para crear una ficha rayada que limpia toda una fila. ¡Prueba a crearla!' } },
    { moves: 18, colors: 5, stars: [6500, 13500, 19000], goals: [{ k: 'score', n: 5000 }],
      layout: ['#......#', '........', '........', '........', '........', '........', '........', '#......#'],
      intro: { title: 'Frasco explosivo', text: 'Junta fichas en forma de L o T para crear un frasco que explota a su alrededor.' } },
    { moves: 22, colors: 5, stars: [9500, 20500, 30000], goals: [{ k: 'web' }],
      layout: ['........', '.w.ww.w.', '........', '..w..w..', '........', '.w.ww.w.', '........', '........'],
      intro: { title: 'Telarañas', text: 'Las fichas atrapadas no se mueven. Combínalas con otras para romper la telaraña.' } },
    { moves: 24, colors: 6, stars: [7000, 15000, 22000], goals: [{ k: 'collect', t: 2, n: 22 }, { k: 'collect', t: 5, n: 22 }], layout: FULL,
      intro: { title: 'Polvo de estrellas', text: 'Junta 5 en línea y obtendrás un orbe mágico. Intercámbialo con una ficha para eliminar todas las de ese tipo.' } },
    { moves: 25, colors: 5, stars: [7000, 22000, 34000], goals: [{ k: 'stone' }],
      layout: ['........', '........', '........', '........', '........', '........', 'kkk..kkk', 'kkkkkkkk'],
      intro: { title: 'Piedras', text: 'Haz combinaciones junto a las piedras para romperlas. Necesitan dos golpes.' } },
    { moves: 22, colors: 5, stars: [5500, 12000, 17000], goals: [{ k: 'collect', t: 3, n: 20 }, { k: 'web' }],
      layout: ['###..###', '##....##', '#..ww..#', '...ww...', '...ww...', '#..ww..#', '##....##', '###..###'] },
    { moves: 20, colors: 5, stars: [6500, 16000, 21000], goals: [{ k: 'cat' }, { k: 'collect', t: 0, n: 20 }],
      layout: ['........', '........', '........', '....c...', '........', '........', '........', '........'],
      intro: { title: 'El gato travieso', text: 'Cada dos movimientos cambia de sitio. Haz una combinación a su lado para espantarlo.' } },
    { moves: 26, colors: 6, stars: [6500, 14500, 20500], goals: [{ k: 'web' }, { k: 'stone' }],
      layout: ['........', '.w....w.', '..w..w..', '........', '........', 'kk.ss.kk', 'k.k..k.k', '........'] },
    { moves: 22, colors: 5, stars: [7500, 15500, 23000], goals: [{ k: 'cat' }, { k: 'web' }],
      layout: ['........', '.c....c.', '........', 'w.w..w.w', '.w....w.', '........', '........', '........'] },
    { moves: 26, colors: 6, stars: [7000, 15000, 21500], goals: [{ k: 'collect', t: 1, n: 25 }, { k: 'collect', t: 2, n: 25 }, { k: 'collect', t: 4, n: 25 }],
      layout: ['#.#..#.#', '........', '........', '........', '........', '........', '........', '#.#..#.#'] },
    { moves: 26, colors: 6, stars: [6500, 13000, 21000], goals: [{ k: 'stone' }],
      layout: ['........', '........', '..k..k..', '..k..k..', '..k..k..', '........', 'k......k', 'kk....kk'] },
    { moves: 24, colors: 5, stars: [9000, 16000, 22000], goals: [{ k: 'score', n: 16000 }],
      layout: ['##....##', '#......#', '........', '........', '........', '........', '#......#', '##....##'] },
    { moves: 30, colors: 6, stars: [10000, 17000, 24500], goals: [{ k: 'web' }],
      layout: ['.w....w.', '........', '.w....w.', '..w..w..', '..w..w..', '.w....w.', '........', '.w....w.'] },
    { moves: 30, colors: 6, stars: [8000, 18500, 24500], goals: [{ k: 'cat' }, { k: 'stone' }],
      layout: ['........', '...c....', '........', '......c.', '........', 'k......k', 'kk....kk', 'kkk..kkk'] },
    { moves: 22, colors: 5, stars: [8500, 17000, 25500], goals: [{ k: 'collect', t: 3, n: 30 }, { k: 'collect', t: 0, n: 30 }],
      layout: ['...##...', '........', '........', '#......#', '#......#', '........', '........', '...##...'] },
    { moves: 30, colors: 6, stars: [9000, 21000, 28500], goals: [{ k: 'web' }, { k: 'cat' }],
      layout: ['........', 'w.w..w.w', '.w....w.', '...cc...', '........', '.w....w.', 'w.w..w.w', '........'] },
    { moves: 32, colors: 6, stars: [9000, 19000, 28000], goals: [{ k: 'stone' }, { k: 'web' }],
      layout: ['........', '........', 'w..ww..w', '.w....w.', '........', '........', 'kskkkksk', 'kkkkkkkk'] },
    { moves: 26, colors: 6, stars: [8000, 16500, 25500], goals: [{ k: 'score', n: 15000 }, { k: 'collect', t: 5, n: 30 }],
      layout: ['#......#', '........', '........', '........', '........', '........', '........', '#......#'] },
    { moves: 32, colors: 6, stars: [8500, 19000, 25500], goals: [{ k: 'cat' }, { k: 'web' }, { k: 'stone' }],
      layout: ['........', '.c....c.', '..w..w..', '.ww..ww.', '........', 'k..kk..k', 's.s..s.s', '........'],
      intro: { title: 'El gran caldero', text: 'Último nivel del bosque: gatos, telarañas y piedras a la vez. ¡Mucha suerte!' } },
  ];

  /* Completa los objetivos que se cuentan en el propio plano. */
  LEVELS.forEach((L, i) => {
    L.id = i + 1;
    const count = (ch) => L.layout.join('').split('').filter((x) => ch.includes(x)).length;
    L.goals.forEach((g) => {
      if (g.k === 'web') g.n = count('w');
      if (g.k === 'stone') g.n = count('sk');
      if (g.k === 'cat') g.n = count('c');
    });
  });

  const api = { LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PR = root.PR || {};
  root.PR.Levels = api;
})(typeof window !== 'undefined' ? window : globalThis);
