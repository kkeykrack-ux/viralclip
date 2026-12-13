/* Pociones Revueltas — motor del tablero (lógica pura, sin dibujo). */
(function (root) {
  'use strict';

  let NEXT_ID = 1;
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const piece = (t, sp = null) => ({ id: NEXT_ID++, t, sp, cat: false });
  const catPiece = () => ({ id: NEXT_ID++, t: -1, sp: null, cat: true });
  const key = (r, c) => r * 64 + c;
  const N4 = [[0, 1], [1, 0], [0, -1], [-1, 0]];

  /*
   * Plano del nivel, un carácter por casilla:
   *  .  ficha normal      #  hueco (fuera del tablero)
   *  w  ficha atrapada en telaraña
   *  s  piedra (2 golpes) k  piedra agrietada (1 golpe)
   *  c  gato
   *  i  hielo (1 capa)    I  hielo grueso (2 capas): queda bajo la ficha y se rompe al combinarla
   */
  class Board {
    constructor(level, seed) {
      this.rng = mulberry32(seed == null ? (Math.random() * 2 ** 31) | 0 : seed);
      this.colors = level.colors;
      const L = level.layout;
      this.rows = L.length;
      this.cols = L[0].length;
      this.cells = [];
      for (let r = 0; r < this.rows; r++) {
        const row = [];
        for (let c = 0; c < this.cols; c++) {
          const ch = L[r][c] || '#';
          row.push({
            hole: ch === '#',
            piece: ch === 'c' ? catPiece() : null,
            web: ch === 'w' ? 1 : 0,
            stone: ch === 's' ? 2 : ch === 'k' ? 1 : 0,
            ice: ch === 'I' ? 2 : ch === 'i' ? 1 : 0,
          });
        }
        this.cells.push(row);
      }
      this.fillInitial();
    }

    rnd(n) { return (this.rng() * n) | 0; }
    inb(r, c) { return r >= 0 && c >= 0 && r < this.rows && c < this.cols; }
    cell(r, c) { return this.inb(r, c) ? this.cells[r][c] : null; }
    playable(r, c) { const ce = this.cell(r, c); return !!ce && !ce.hole; }

    /* Tipo con el que una casilla puede combinar, o -1. */
    typeAt(r, c) {
      const ce = this.cell(r, c);
      if (!ce || ce.hole || ce.stone) return -1;
      const p = ce.piece;
      return p && !p.cat && p.sp !== 'o' ? p.t : -1;
    }
    /* La ficha puede intercambiarse con el dedo. */
    swappable(r, c) {
      const ce = this.cell(r, c);
      return !!ce && !ce.hole && !ce.stone && !ce.web && !!ce.piece && !ce.piece.cat;
    }
    /* La ficha puede caer con la gravedad. */
    fallable(ce) { return !!ce && !ce.hole && !ce.stone && !ce.web && !!ce.piece; }
    emptySlot(ce) { return !!ce && !ce.hole && !ce.stone && !ce.piece; }

    eachCell(fn) {
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) fn(this.cells[r][c], r, c);
    }

    pickType(r, c) {
      const bad = new Set();
      if (this.typeAt(r, c - 1) >= 0 && this.typeAt(r, c - 1) === this.typeAt(r, c - 2)) bad.add(this.typeAt(r, c - 1));
      if (this.typeAt(r - 1, c) >= 0 && this.typeAt(r - 1, c) === this.typeAt(r - 2, c)) bad.add(this.typeAt(r - 1, c));
      const ok = [];
      for (let t = 0; t < this.colors; t++) if (!bad.has(t)) ok.push(t);
      return ok[this.rnd(ok.length)];
    }

    fillInitial() {
      for (let attempt = 0; attempt < 200; attempt++) {
        this.eachCell((ce) => { if (ce.piece && !ce.piece.cat) ce.piece = null; });
        this.eachCell((ce, r, c) => { if (this.emptySlot(ce)) ce.piece = piece(this.pickType(r, c)); });
        if (!this.findMatches().length && this.findMove()) return;
      }
    }

    /* ---------- combinaciones ---------- */
    findMatches() {
      const runs = [];
      for (let r = 0; r < this.rows; r++) {
        let c = 0;
        while (c < this.cols) {
          const t = this.typeAt(r, c);
          let e = c;
          if (t >= 0) while (e + 1 < this.cols && this.typeAt(r, e + 1) === t) e++;
          if (t >= 0 && e - c + 1 >= 3) {
            const cells = [];
            for (let i = c; i <= e; i++) cells.push([r, i]);
            runs.push({ dir: 'h', t, cells });
          }
          c = e + 1;
        }
      }
      for (let c = 0; c < this.cols; c++) {
        let r = 0;
        while (r < this.rows) {
          const t = this.typeAt(r, c);
          let e = r;
          if (t >= 0) while (e + 1 < this.rows && this.typeAt(e + 1, c) === t) e++;
          if (t >= 0 && e - r + 1 >= 3) {
            const cells = [];
            for (let i = r; i <= e; i++) cells.push([i, c]);
            runs.push({ dir: 'v', t, cells });
          }
          r = e + 1;
        }
      }
      // Une las líneas que comparten casilla (forma de L o T).
      const parent = runs.map((_, i) => i);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const owner = new Map();
      runs.forEach((run, i) => run.cells.forEach(([r, c]) => {
        const k = key(r, c);
        if (owner.has(k)) parent[find(i)] = find(owner.get(k)); else owner.set(k, i);
      }));
      const groups = new Map();
      runs.forEach((run, i) => {
        const g = find(i);
        if (!groups.has(g)) groups.set(g, { t: run.t, runs: [], cells: new Map() });
        const G = groups.get(g);
        G.runs.push(run);
        run.cells.forEach(([r, c]) => G.cells.set(key(r, c), [r, c]));
      });
      return [...groups.values()];
    }

    hasMatch() { return this.findMatches().length > 0; }

    matchAt(r, c) {
      const t = this.typeAt(r, c);
      if (t < 0) return false;
      let h = 1, v = 1;
      for (let i = c - 1; this.typeAt(r, i) === t; i--) h++;
      for (let i = c + 1; this.typeAt(r, i) === t; i++) h++;
      for (let i = r - 1; this.typeAt(i, c) === t; i--) v++;
      for (let i = r + 1; this.typeAt(i, c) === t; i++) v++;
      return h >= 3 || v >= 3;
    }

    isCombo(a, b) {
      const p = this.cells[a[0]][a[1]].piece, q = this.cells[b[0]][b[1]].piece;
      if (!p || !q) return false;
      return p.sp === 'o' || q.sp === 'o' || (!!p.sp && !!q.sp);
    }

    swap(a, b) {
      const A = this.cells[a[0]][a[1]], B = this.cells[b[0]][b[1]];
      const t = A.piece; A.piece = B.piece; B.piece = t;
    }

    /* ¿Este intercambio sirve? (sin dejar el tablero cambiado) */
    validSwap(a, b) {
      if (!this.swappable(...a) || !this.swappable(...b)) return false;
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return false;
      if (this.isCombo(a, b)) return true;
      this.swap(a, b);
      const ok = this.matchAt(...a) || this.matchAt(...b);
      this.swap(a, b);
      return ok;
    }

    findMove() {
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
          const a = [r, c], b = [r + dr, c + dc];
          if (this.inb(...b) && this.validSwap(a, b)) return [a, b];
        }
      }
      return null;
    }
    allMoves() {
      const out = [];
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
          const a = [r, c], b = [r + dr, c + dc];
          if (this.inb(...b) && this.validSwap(a, b)) out.push([a, b]);
        }
      }
      return out;
    }

    /* ---------- borrar casillas ---------- */
    newResult(cascade) {
      return { cleared: [], created: [], effects: [], stoneHits: [], webs: [], ices: [], cats: [], collected: {}, score: 0, cascade: cascade || 0, converted: [] };
    }

    mostCommonType() {
      const n = new Array(this.colors).fill(0);
      this.eachCell((ce) => { const p = ce.piece; if (p && !p.cat && p.sp !== 'o' && p.t >= 0 && !ce.stone) n[p.t]++; });
      let best = 0;
      for (let t = 1; t < n.length; t++) if (n[t] > n[best]) best = t;
      return n[best] ? best : -1;
    }

    cellsOfType(t) {
      const out = [];
      this.eachCell((ce, r, c) => { const p = ce.piece; if (p && !p.cat && p.sp !== 'o' && p.t === t && !ce.stone) out.push([r, c]); });
      return out;
    }

    effectCells(p, r, c, res) {
      const out = [];
      if (p.sp === 'h') { res.effects.push({ kind: 'row', r, c, t: p.t }); for (let i = 0; i < this.cols; i++) out.push([r, i]); }
      else if (p.sp === 'v') { res.effects.push({ kind: 'col', r, c, t: p.t }); for (let i = 0; i < this.rows; i++) out.push([i, c]); }
      else if (p.sp === 'b') {
        res.effects.push({ kind: 'bomb', r, c, rad: 1, t: p.t });
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push([r + i, c + j]);
      } else if (p.sp === 'o') {
        const t = this.mostCommonType();
        if (t >= 0) { const targets = this.cellsOfType(t); res.effects.push({ kind: 'orb', r, c, t, targets }); out.push(...targets); }
      }
      return out;
    }

    /*
     * Borra una lista de casillas y todo lo que desaten las fichas especiales.
     * Cada elemento: [r, c] o [r, c, 'adj'] (solo golpea piedras y gatos vecinos de una combinación).
     */
    clearCells(list, res, protect) {
      protect = protect || new Set();
      const done = new Set();
      const stonesHit = new Set();
      const mult = 1 + res.cascade * 0.5;
      const queue = list.slice();
      while (queue.length) {
        const [r, c, adj] = queue.shift();
        const ce = this.cell(r, c);
        if (!ce || ce.hole) continue;
        const k = key(r, c);
        if (adj) {
          if (ce.stone && !stonesHit.has(k) && !done.has(k)) {
            stonesHit.add(k); ce.stone--; res.stoneHits.push({ r, c, left: ce.stone }); res.score += 40;
          } else if (ce.piece && ce.piece.cat && !done.has(k)) {
            done.add(k); res.cats.push({ r, c, piece: ce.piece }); ce.piece = null; res.score += 500;
          }
          continue;
        }
        if (done.has(k) || protect.has(k)) continue;
        done.add(k);
        if (ce.stone) {
          if (!stonesHit.has(k)) { stonesHit.add(k); ce.stone--; res.stoneHits.push({ r, c, left: ce.stone }); res.score += 40; }
          continue;
        }
        const p = ce.piece;
        if (!p) continue;
        if (p.cat) { res.cats.push({ r, c, piece: p }); ce.piece = null; res.score += 500; continue; }
        if (ce.web) { ce.web = 0; res.webs.push({ r, c }); res.score += 100; }
        if (ce.ice) { ce.ice--; res.ices.push({ r, c, left: ce.ice }); res.score += 80; }
        ce.piece = null;
        res.cleared.push({ r, c, piece: p });
        if (p.t >= 0) res.collected[p.t] = (res.collected[p.t] || 0) + 1;
        res.score += Math.round(60 * mult) + (p.sp ? 120 : 0);
        if (p.sp) queue.push(...this.effectCells(p, r, c, res));
      }
      return res;
    }

    /* Un paso de combinaciones normales. swap: casillas del intercambio (para colocar la ficha especial). */
    resolveStep(swap, cascade) {
      const res = this.newResult(cascade);
      const groups = this.findMatches();
      if (!groups.length) return null;
      const protect = new Set();
      const list = [];
      const swapKeys = swap ? swap.map(([r, c]) => key(r, c)) : [];
      for (const g of groups) {
        const hasH = g.runs.some((x) => x.dir === 'h'), hasV = g.runs.some((x) => x.dir === 'v');
        const maxLen = Math.max(...g.runs.map((x) => x.cells.length));
        let sp = null;
        if (maxLen >= 5) sp = 'o';
        else if (hasH && hasV) sp = 'b';
        else if (maxLen === 4) sp = hasH ? 'h' : 'v';
        if (sp) {
          const cands = [];
          for (const k of swapKeys) if (g.cells.has(k)) cands.push(g.cells.get(k));
          if (sp === 'b') {
            const hc = new Set(); g.runs.filter((x) => x.dir === 'h').forEach((x) => x.cells.forEach(([r, c]) => hc.add(key(r, c))));
            g.runs.filter((x) => x.dir === 'v').forEach((x) => x.cells.forEach(([r, c]) => { if (hc.has(key(r, c))) cands.push([r, c]); }));
          }
          const longest = g.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
          cands.push(longest.cells[Math.floor(longest.cells.length / 2)]);
          cands.push(...g.cells.values());
          const pos = cands.find(([r, c]) => { const p = this.cells[r][c].piece; return p && !p.sp; });
          if (pos) {
            const [r, c] = pos;
            const ce = this.cells[r][c];
            protect.add(key(r, c));
            if (ce.web) { ce.web = 0; res.webs.push({ r, c }); res.score += 100; }
            if (ce.ice) { ce.ice--; res.ices.push({ r, c, left: ce.ice }); res.score += 80; }
            const p = ce.piece;
            p.sp = sp;
            if (sp === 'o') { res.collected[p.t] = (res.collected[p.t] || 0) + 1; p.t = -1; }
            res.created.push({ r, c, piece: p, sp });
            res.score += sp === 'o' ? 600 : sp === 'b' ? 400 : 240;
          }
        }
        for (const [r, c] of g.cells.values()) {
          list.push([r, c]);
          for (const [dr, dc] of N4) list.push([r + dr, c + dc, 'adj']);
        }
      }
      // Primero las casillas de la combinación; luego los golpes a vecinos.
      list.sort((a, b) => (a[2] ? 1 : 0) - (b[2] ? 1 : 0));
      // Las casillas protegidas también golpean a sus vecinos.
      return this.clearCells(list, res, protect);
    }

    /* Intercambio de dos fichas especiales, o de un orbe con cualquier ficha. a y b ya están intercambiadas. */
    comboSwap(a, b, cascade) {
      if (!this.isCombo(a, b)) return null;
      const res = this.newResult(cascade || 0);
      const A = this.cells[a[0]][a[1]], B = this.cells[b[0]][b[1]];
      const p = A.piece, q = B.piece;
      const take = (ce, r, c, pc) => {
        ce.piece = null;
        res.cleared.push({ r, c, piece: pc });
        if (pc.t >= 0) res.collected[pc.t] = (res.collected[pc.t] || 0) + 1;
        res.score += 200;
      };
      const [br, bc] = b;
      let list = [];
      if (p.sp === 'o' && q.sp === 'o') {
        take(A, a[0], a[1], p); take(B, br, bc, q);
        res.effects.push({ kind: 'all', r: br, c: bc });
        this.eachCell((ce, r, c) => { if (!ce.hole) list.push([r, c]); });
      } else if (p.sp === 'o' || q.sp === 'o') {
        const orbAt = p.sp === 'o' ? a : b, other = p.sp === 'o' ? b : a;
        const orb = p.sp === 'o' ? p : q, x = p.sp === 'o' ? q : p;
        const t = x.t;
        take(this.cells[orbAt[0]][orbAt[1]], orbAt[0], orbAt[1], orb);
        const targets = this.cellsOfType(t);
        res.effects.push({ kind: 'orb', r: orbAt[0], c: orbAt[1], t, targets });
        if (x.sp === 'h' || x.sp === 'v' || x.sp === 'b') {
          for (const [r, c] of targets) {
            const pc = this.cells[r][c].piece;
            if (!pc.sp) { pc.sp = x.sp === 'b' ? 'b' : (this.rnd(2) ? 'h' : 'v'); res.converted.push({ r, c, piece: pc }); }
          }
        }
        list = targets.length ? targets : [other];
      } else {
        const sps = [p.sp, q.sp];
        const stripes = sps.filter((s) => s === 'h' || s === 'v').length;
        const bombs = sps.filter((s) => s === 'b').length;
        take(A, a[0], a[1], p); take(B, br, bc, q);
        if (stripes === 2) {
          res.effects.push({ kind: 'row', r: br, c: bc, t: q.t }, { kind: 'col', r: br, c: bc, t: p.t });
          for (let i = 0; i < this.cols; i++) list.push([br, i]);
          for (let i = 0; i < this.rows; i++) list.push([i, bc]);
        } else if (stripes === 1 && bombs === 1) {
          for (let d = -1; d <= 1; d++) {
            res.effects.push({ kind: 'row', r: br + d, c: bc, t: q.t }, { kind: 'col', r: br, c: bc + d, t: p.t });
            for (let i = 0; i < this.cols; i++) list.push([br + d, i]);
            for (let i = 0; i < this.rows; i++) list.push([i, bc + d]);
          }
        } else {
          res.effects.push({ kind: 'bomb', r: br, c: bc, rad: 2, t: q.t });
          for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) list.push([br + i, bc + j]);
        }
      }
      return this.clearCells(list, res);
    }

    /* Potenciadores y efectos externos. */
    blast(list, cascade) { return this.clearCells(list, this.newResult(cascade || 0)); }

    /* ---------- gravedad y relleno ---------- */
    gravity() {
      const moves = [], spawns = [];
      const spawnCount = new Array(this.cols).fill(0);
      let changed = true, guard = 0;
      while (changed && guard++ < 5000) {
        changed = false;
        for (let c = 0; c < this.cols; c++) {
          for (let r = this.rows - 1; r >= 0; r--) {
            const ce = this.cells[r][c];
            if (!this.emptySlot(ce)) continue;
            let rr = r - 1;
            while (rr >= 0 && this.cells[rr][c].hole) rr--;
            if (rr < 0) {
              const p = piece(this.rnd(this.colors));
              ce.piece = p;
              spawns.push({ piece: p, r, c, order: spawnCount[c]++ });
              changed = true;
            } else {
              const src = this.cells[rr][c];
              if (this.fallable(src)) {
                ce.piece = src.piece; src.piece = null;
                moves.push({ piece: ce.piece, from: [rr, c], to: [r, c] });
                changed = true;
              }
            }
          }
        }
        if (changed) continue;
        // Relleno en diagonal para las casillas tapadas por piedras, telarañas o gatos.
        outer: for (let r = this.rows - 1; r >= 0; r--) {
          for (let c = 0; c < this.cols; c++) {
            const ce = this.cells[r][c];
            if (!this.emptySlot(ce)) continue;
            for (const dc of (this.rnd(2) ? [-1, 1] : [1, -1])) {
              const src = this.cell(r - 1, c + dc);
              if (src && this.fallable(src) && !this.canFallStraight(r - 1, c + dc)) {
                ce.piece = src.piece; src.piece = null;
                moves.push({ piece: ce.piece, from: [r - 1, c + dc], to: [r, c] });
                changed = true;
                break outer;
              }
            }
          }
        }
      }
      // Huecos a los que no llega ninguna ficha (p. ej. una piedra rota entre otras piedras): aparece una ficha nueva allí mismo.
      this.eachCell((ce, r, c) => {
        if (this.emptySlot(ce)) {
          ce.piece = piece(this.rnd(this.colors));
          spawns.push({ piece: ce.piece, r, c, order: -1, inPlace: true });
        }
      });
      return { moves, spawns };
    }
    /* La ficha de (r,c) todavía puede caer recto (no hay que robarla en diagonal). */
    canFallStraight(r, c) {
      let rr = r + 1;
      while (rr < this.rows && this.cells[rr][c].hole) rr++;
      return rr < this.rows && this.emptySlot(this.cells[rr][c]);
    }

    /* Casillas vacías que nunca se van a rellenar (no deberían existir tras gravity). */
    countEmpty() { let n = 0; this.eachCell((ce) => { if (this.emptySlot(ce)) n++; }); return n; }

    /* ---------- mezclar ---------- */
    shuffle() {
      const pos = [];
      this.eachCell((ce, r, c) => { if (this.swappable(r, c) && !ce.piece.sp) pos.push([r, c]); });
      const pieces = pos.map(([r, c]) => this.cells[r][c].piece);
      for (let attempt = 0; attempt < 300; attempt++) {
        for (let i = pieces.length - 1; i > 0; i--) { const j = this.rnd(i + 1); [pieces[i], pieces[j]] = [pieces[j], pieces[i]]; }
        if (attempt > 150) pieces.forEach((p) => { p.t = this.rnd(this.colors); });
        pos.forEach(([r, c], i) => { this.cells[r][c].piece = pieces[i]; });
        if (!this.findMatches().length && this.findMove()) return true;
      }
      return false;
    }

    /* ---------- gatos ---------- */
    moveCats() {
      const moves = [];
      const cats = [];
      this.eachCell((ce, r, c) => { if (ce.piece && ce.piece.cat) cats.push([r, c]); });
      for (const [r, c] of cats) {
        const opts = N4.map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => this.swappable(rr, cc));
        if (!opts.length) continue;
        const [rr, cc] = opts[this.rnd(opts.length)];
        const cat = this.cells[r][c].piece;
        this.cells[r][c].piece = this.cells[rr][cc].piece;
        this.cells[rr][cc].piece = cat;
        moves.push({ from: [r, c], to: [rr, cc], piece: cat });
      }
      return moves;
    }
    countCats() { let n = 0; this.eachCell((ce) => { if (ce.piece && ce.piece.cat) n++; }); return n; }
    countWebs() { let n = 0; this.eachCell((ce) => { if (ce.web) n++; }); return n; }
    countStones() { let n = 0; this.eachCell((ce) => { if (ce.stone) n++; }); return n; }

    /* ---------- hora mágica (movimientos sobrantes) ---------- */
    magicConvert(n) {
      const cand = [];
      this.eachCell((ce, r, c) => { if (this.swappable(r, c) && !ce.piece.sp) cand.push([r, c]); });
      const out = [];
      for (let i = 0; i < n && cand.length; i++) {
        const [r, c] = cand.splice(this.rnd(cand.length), 1)[0];
        const p = this.cells[r][c].piece;
        p.sp = this.rnd(2) ? 'h' : 'v';
        out.push({ r, c, piece: p });
      }
      return out;
    }
    specialCells() {
      const out = [];
      this.eachCell((ce, r, c) => { if (ce.piece && ce.piece.sp && !ce.stone) out.push([r, c]); });
      return out;
    }

    /* ---------- secuencia de una jugada (la anima el juego y la recorren las pruebas) ---------- */
    *cascade(first, swap) {
      let res = first, n = 0;
      for (let guard = 0; guard < 200; guard++) {
        if (!res) { res = this.resolveStep(n === 0 ? swap : null, n); if (!res) break; }
        yield { kind: 'clear', res };
        yield { kind: 'fall', g: this.gravity() };
        n++; res = null;
      }
      return n;
    }
    /* Intercambio del jugador. Devuelve true si fue válido. */
    *turn(a, b) {
      this.swap(a, b);
      yield { kind: 'swap', a, b };
      const combo = this.comboSwap(a, b, 0);
      if (!combo && !(this.matchAt(...a) || this.matchAt(...b))) {
        this.swap(a, b);
        yield { kind: 'swapBack', a, b };
        return false;
      }
      yield { kind: 'valid' };
      yield* this.cascade(combo, [a, b]);
      return true;
    }
    /* Después de cada movimiento: el gato se mueve y, si hace falta, se mezcla. */
    *afterMove(movesMade) {
      if (movesMade % 2 === 0 && this.countCats()) {
        const moves = this.moveCats();
        if (moves.length) { yield { kind: 'cats', moves }; yield* this.cascade(null, null); }
      }
      yield* this.ensureMoves();
    }
    *ensureMoves() {
      for (let i = 0; i < 5 && !this.findMove(); i++) {
        this.shuffle();
        yield { kind: 'shuffle' };
        yield* this.cascade(null, null);
      }
    }
    /* Potenciador sobre unas casillas. */
    *boost(list) {
      const res = this.blast(list, 0);
      yield { kind: 'clear', res };
      yield { kind: 'fall', g: this.gravity() };
      yield* this.cascade(null, null);
      yield* this.ensureMoves();
    }
    /* Hora mágica: los movimientos sobrantes se convierten en fichas rayadas que estallan. */
    *magic(n) {
      const conv = this.magicConvert(Math.min(n, 15));
      if (conv.length) yield { kind: 'convert', list: conv };
      for (let guard = 0; guard < 40; guard++) {
        const sp = this.specialCells();
        if (!sp.length) break;
        const res = this.blast(sp, 1);
        yield { kind: 'clear', res };
        yield { kind: 'fall', g: this.gravity() };
        yield* this.cascade(null, null);
      }
    }
  }

  /* Progreso de los objetivos de un nivel. */
  class Tracker {
    constructor(level) {
      this.goals = level.goals.map((g) => Object.assign({}, g, { done: 0 }));
      this.score = 0;
    }
    apply(res) {
      this.score += res.score;
      for (const g of this.goals) {
        if (g.k === 'collect') g.done += res.collected[g.t] || 0;
        else if (g.k === 'web') g.done += res.webs.length;
        else if (g.k === 'stone') g.done += res.stoneHits.filter((h) => h.left === 0).length;
        else if (g.k === 'ice') g.done += res.ices.filter((h) => h.left === 0).length;
        else if (g.k === 'cat') g.done += res.cats.length;
        else if (g.k === 'score') g.done = this.score;
      }
    }
    left(g) { return Math.max(0, g.n - g.done); }
    complete() { return this.goals.every((g) => g.done >= g.n); }
  }

  const api = { Board, Tracker, mulberry32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PR = root.PR || {};
  root.PR.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
