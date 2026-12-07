// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch in this
// file: a cubie model, the standard coordinates (corner twist, edge flip,
// slice, corner/edge permutation), pruning tables built at startup by
// breadth-first search, and an iterative-deepening two-phase search that
// keeps the shortest solution it finds inside a node budget.
//
// Deterministic by construction: the search is cut off by counting nodes,
// never by the clock. It reads no clock, no varying environment value, and
// no file outside /bot, /input, /output. Node 22, no dependencies.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- the cube
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF DL
// DB FR FL BL BR (0..11). A face turn is stored as the cubie that moves into
// each position: the cubie now at position p came from position perm[p],
// twisted by ori[p]. These six clockwise quarter turns are the definition of
// the cube's moves; everything else is derived from them.
const TURNS = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);

// A cube state: four flat arrays. cp/co for corners, ep/eo for edges.
function freshCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Applies one clockwise quarter turn of face f to the state, in place.
function turnFace(s, f) {
  const t = TURNS[f];
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let p = 0; p < 8; p++) { cp[p] = s.cp[t.cp[p]]; co[p] = (s.co[t.cp[p]] + t.co[p]) % 3; }
  for (let p = 0; p < 12; p++) { ep[p] = s.ep[t.ep[p]]; eo[p] = (s.eo[t.ep[p]] + t.eo[p]) % 2; }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
}

// Applies move m (0..17: face * 3 + power, power 0 quarter, 1 half, 2 counter).
function applyMove(s, m) {
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(s, (m / 3) | 0);
}

function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ------------------------------------------------------- facelet conversion
// Kociemba's facelet order: faces U R F D L B, nine facelets each, row by row
// as the face is seen from outside with U up. The solved cube is
// UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB.
const CORNER_FACELETS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELETS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The cube a 54-letter facelet string names, or null when it names none.
function cubeFromFacelets(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = freshCube();
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELETS[i];
    let ori = 0;
    while (ori < 3 && str[fl[ori]] !== 'U' && str[fl[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = str[fl[ori]]; const b = str[fl[(ori + 1) % 3]]; const c = str[fl[(ori + 2) % 3]];
    const j = CORNER_COLORS.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === c);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    s.cp[i] = j; s.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELETS[i];
    const a = str[fl[0]]; const b = str[fl[1]];
    let j = EDGE_COLORS.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLORS.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    s.ep[i] = j; s.eo[i] = o;
  }
  if (cubeToFacelets(s) !== str) return null;
  return s;
}

// The facelet string of a cube state.
function cubeToFacelets(s) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++)
    out[CORNER_FACELETS[i][(n + s.co[i]) % 3]] = CORNER_COLORS[s.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++)
    out[EDGE_FACELETS[i][(n + s.eo[i]) % 2]] = EDGE_COLORS[s.ep[i]][n];
  return out.join('');
}

// ------------------------------------------------------------ coordinates
// twist: the 7 free corner orientations as a base-3 number (3^7 = 2187).
// flip: the 11 free edge orientations as a base-2 number (2^11 = 2048).
// A permutation coordinate names, for a chosen set of cubies, which positions
// hold them (a combination rank) and in which order (a Lehmer code):
// index = comb * m! + lehmer, m the set's size. Scanning positions from the
// end (fromEnd) ranks the slice edges' home positions as 0, which is what
// the phase-2 tables rely on: inside the phase-1 subgroup the four slice
// edges sit in the slice, so their combination rank is 0 and the coordinate
// is just their order, 0..23.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) CNK[n][k] = 0;
    else if (k === 0 || k === n) CNK[n][k] = 1;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}

function twistOf(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { co[i] = v % 3; parity += co[i]; v = (v / 3) | 0; }
  co[7] = (3 - (parity % 3)) % 3;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; parity += eo[i]; v = (v / 2) | 0; }
  eo[11] = (2 - (parity % 2)) % 2;
}

// The permutation index of the cubies lo..hi in perm (length n). The order
// part is the cubies in ascending position order; the combination part ranks
// the positions holding them, counted from the end when fromEnd is set.
function subsetGet(perm, lo, hi, n, fromEnd) {
  const m = hi - lo + 1;
  const ord = new Array(m);
  const pos = new Array(m);
  let x = 0;
  for (let j = 0; j < n; j++) {
    const v = perm[j];
    if (v >= lo && v <= hi) { ord[x] = v; pos[x] = j; x++; }
  }
  let a = 0;
  if (!fromEnd) {
    for (let i = 0; i < m; i++) a += CNK[pos[i]][i + 1];
  } else {
    for (let i = 0; i < m; i++) a += CNK[n - 1 - pos[m - 1 - i]][i + 1];
  }
  let b = 0;
  for (let i = 0; i < m; i++) {
    let inv = 0;
    for (let j = i + 1; j < m; j++) if (ord[j] < ord[i]) inv++;
    b += inv * FACT[m - 1 - i];
  }
  return a * FACT[m] + b;
}

// Places the cubies lo..hi of permutation index idx into perm (-1 elsewhere).
function subsetSet(perm, idx, lo, hi, n, fromEnd) {
  const m = hi - lo + 1;
  const f = FACT[m];
  let a = (idx / f) | 0; let b = idx % f;
  const rem = [];
  for (let v = lo; v <= hi; v++) rem.push(v);
  const ord = new Array(m);
  for (let i = 0; i < m; i++) {
    const d = (b / FACT[m - 1 - i]) | 0; b %= FACT[m - 1 - i];
    ord[i] = rem[d]; rem.splice(d, 1);
  }
  const pos = new Array(m);
  for (let i = m - 1; i >= 0; i--) {
    let c = i;
    while (CNK[c + 1][i + 1] <= a) c++;
    pos[i] = c; a -= CNK[c][i + 1];
  }
  for (let i = 0; i < n; i++) perm[i] = -1;
  for (let i = 0; i < m; i++) perm[fromEnd ? (n - 1 - pos[m - 1 - i]) : pos[i]] = ord[i];
}

// Parity of the corner permutation: the inversion count mod 2.
function cornerParity(cp) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// --------------------------------------------------------------- the tables
const N_TWIST = 2187; const N_FLIP = 2048;
const N_SLICE = 11880; const N_SLICE_COMB = 495; const N_SLICE_ORD = 24;
const N_CORN6 = 20160; const N_EDGE6 = 20160;
const N_EDGE3 = 1320;

const T = {
  twist: null, flip: null, slice: null, corn6: null, edge6: null,
  edge3a: null, edge3b: null, merge: null,
  sliceFlip: null, sliceTwist: null, ph2edge: null, ph2corn: null,
  sliceMove: null,
};

// One move table: for a coordinate, table[i * 18 + m] is the coordinate
// after move m. Built by decoding each value to a cube, turning each face
// three times, and encoding after each turn.
function buildMoveTable(size, setFn, getFn) {
  const table = new Int32Array(size * 18);
  const s = freshCube();
  for (let i = 0; i < size; i++) {
    setFn(s, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        turnFace(s, f);
        table[i * 18 + f * 3 + p] = getFn(s);
      }
      turnFace(s, f); // fourth turn restores the decoded cube
    }
  }
  return table;
}

// A breadth-first pruning table: table[state] is the fewest moves to 0.
// next(state, m) gives the successor state; moves lists the moves to try.
function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0; let tail = 0;
  queue[tail++] = 0;
  let done = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur] + 1;
    for (let k = 0; k < moves.length; k++) {
      const nx = next(cur, moves[k]);
      if (table[nx] === 255) {
        table[nx] = d;
        queue[tail++] = nx;
        if (++done === size) return table;
      }
    }
  }
  return table;
}

const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
// Phase 2's moves: quarter/half turns of U and D, half turns of the rest.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// The moves allowed after a move of face f: no face twice running, and of
// two opposite faces only the fixed order (U before D, R before L, F before
// B), since opposite turns commute and the other order would repeat states.
function allowedAfter(last) {
  const out = [];
  for (let f = 0; f < 6; f++) {
    if (last === 6 || (f !== last && f !== last - 3)) for (let p = 0; p < 3; p++) out.push(f * 3 + p);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => allowedAfter(last));
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));

function initTables() {
  if (T.twist !== null) return;
  T.twist = buildMoveTable(N_TWIST, (s, i) => twistSet(s.co, i), (s) => twistOf(s.co));
  T.flip = buildMoveTable(N_FLIP, (s, i) => flipSet(s.eo, i), (s) => flipOf(s.eo));
  T.slice = buildMoveTable(N_SLICE, (s, i) => subsetSet(s.ep, i, 8, 11, 12, true), (s) => subsetGet(s.ep, 8, 11, 12, true));
  T.corn6 = buildMoveTable(N_CORN6, (s, i) => subsetSet(s.cp, i, 0, 5, 8, false), (s) => subsetGet(s.cp, 0, 5, 8, false));
  T.edge6 = buildMoveTable(N_EDGE6, (s, i) => subsetSet(s.ep, i, 0, 5, 12, false), (s) => subsetGet(s.ep, 0, 5, 12, false));
  T.edge3a = buildMoveTable(N_EDGE3, (s, i) => subsetSet(s.ep, i, 0, 2, 12, false), (s) => subsetGet(s.ep, 0, 2, 12, false));
  T.edge3b = buildMoveTable(N_EDGE3, (s, i) => subsetSet(s.ep, i, 3, 5, 12, false), (s) => subsetGet(s.ep, 3, 5, 12, false));

  // The slice move on the combination alone: the set of positions holding
  // slice edges after a move depends only on that set, never on their order,
  // so the b = 0 representative gives the exact slice transition.
  T.sliceMove = new Int32Array(N_SLICE_COMB * 18);
  for (let sl = 0; sl < N_SLICE_COMB; sl++) for (let m = 0; m < 18; m++)
    T.sliceMove[sl * 18 + m] = (T.slice[(sl * N_SLICE_ORD) * 18 + m] / N_SLICE_ORD) | 0;

  // Merge of the two 3-edge coordinates into the 6-edge one. After phase 1
  // both coordinates are below 336 (the three edges sit among the eight
  // non-slice positions), so the table is 336 x 336.
  T.merge = new Int32Array(336 * 336);
  const a = freshCube(); const b = freshCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      subsetSet(a.ep, x, 0, 2, 12, false);
      subsetSet(b.ep, y, 3, 5, 12, false);
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : subsetGet(b.ep, 0, 5, 12, false);
    }
  }

  // Phase-1 pruning: (flip, slice) and (twist, slice). Index flip * 495 + slice.
  T.sliceFlip = buildPruningTable(N_FLIP * N_SLICE_COMB, ALL_MOVES, (i, m) =>
    T.flip[((i / N_SLICE_COMB) | 0) * 18 + m] * N_SLICE_COMB + T.sliceMove[(i % N_SLICE_COMB) * 18 + m]);
  T.sliceTwist = buildPruningTable(N_TWIST * N_SLICE_COMB, ALL_MOVES, (i, m) =>
    T.twist[((i / N_SLICE_COMB) | 0) * 18 + m] * N_SLICE_COMB + T.sliceMove[(i % N_SLICE_COMB) * 18 + m]);

  // Phase-2 pruning: (edge6, slice-order, parity) and (corn6, slice-order,
  // parity). Inside phase 2 the slice edges stay in the slice, so their
  // coordinate is just the order 0..23, and the quarter-turn parity flips
  // exactly on quarter turns. Index (coord * 24 + order) * 2 + parity.
  const parityAfter = (p, m) => p ^ ((m % 3 === 1) ? 0 : 1);
  T.ph2edge = buildPruningTable(N_EDGE6 * N_SLICE_ORD * 2, MOVES2, (i, m) => {
    const parity = i % 2; const ord = ((i / 2) | 0) % N_SLICE_ORD; const c = ((i / 2 / N_SLICE_ORD) | 0);
    return (T.edge6[c * 18 + m] * N_SLICE_ORD + T.slice[ord * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.ph2corn = buildPruningTable(N_CORN6 * N_SLICE_ORD * 2, MOVES2, (i, m) => {
    const parity = i % 2; const ord = ((i / 2) | 0) % N_SLICE_ORD; const c = ((i / 2 / N_SLICE_ORD) | 0);
    return (T.corn6[c * 18 + m] * N_SLICE_ORD + T.slice[ord * 18 + m]) * 2 + parityAfter(parity, m);
  });
}

// ------------------------------------------------------------------ search
// Two-phase search. Phase 1 walks to the subgroup <U, D, R2, F2, L2, B2>
// (all corners/edges oriented, slice edges in the slice); phase 2 finishes
// inside it. Both phases are depth-first with pruning tables as admissible
// lower bounds, so a search to a depth limit finds a solution of that
// length when one exists in two-phase form. The outer loop sweeps phase-1
// depth upward and keeps the shortest solution found, until the node budget
// is spent. The budget is the only stopping rule, so the result is a pure
// function of the input cube.
const MAX_LEN = 22;

function solveCube(cube, nodeBudget) {
  const flip0 = flipOf(cube.eo);
  const twist0 = twistOf(cube.co);
  const sliceFull0 = subsetGet(cube.ep, 8, 11, 12, true);
  const slice0 = (sliceFull0 / N_SLICE_ORD) | 0;
  const parity0 = cornerParity(cube.cp);
  const corn60 = subsetGet(cube.cp, 0, 5, 8, false);
  const edge3a0 = subsetGet(cube.ep, 0, 2, 12, false);
  const edge3b0 = subsetGet(cube.ep, 3, 5, 12, false);

  const path = new Int8Array(32);
  let best = null;
  let bestLen = MAX_LEN + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[flip * N_SLICE_COMB + slice], T.sliceTwist[twist * N_SLICE_COMB + slice]);
  const dist2 = (edge6, corn6, ord, parity) =>
    Math.max(
      T.ph2edge[(edge6 * N_SLICE_ORD + ord) * 2 + parity],
      T.ph2corn[(corn6 * N_SLICE_ORD + ord) * 2 + parity],
    );

  function phase2(depth, togo, edge6, corn6, ord, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(edge6, corn6, ord, parity) === 0;
    if (dist2(edge6, corn6, ord, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.edge6[edge6 * 18 + m], T.corn6[corn6 * 18 + m], T.slice[ord * 18 + m],
        parity ^ ((m % 3 === 1) ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let corn6 = corn60; let ord = sliceFull0; let parity = parity0;
    let e3a = edge3a0; let e3b = edge3b0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corn6 = T.corn6[corn6 * 18 + m];
      ord = T.slice[ord * 18 + m];
      parity ^= ((m % 3 === 1) ? 0 : 1);
      e3a = T.edge3a[e3a * 18 + m];
      e3b = T.edge3b[e3b * 18 + m];
    }
    const edge6 = T.merge[e3a * 336 + e3b];
    if (edge6 < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(edge6, corn6, ord, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge6, corn6, ord, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      // A phase-1 path ending in a phase-2 move is skipped: the same total
      // sequence is reached with that move counted as phase 2 instead.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        T.sliceMove[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// ------------------------------------------------- relabelling the faces
// Running the two-phase search with another pair of opposite faces as the
// U/D axis often finds a shorter solution: the phase-1 subgroup changes.
// A relabelling is a rotation of the cube's face names. It is done through
// the facelet string, where it is unambiguous: rotate the 54 facelets in
// 3D, then parse the rotated string with a parser that reads the face names
// from the string's own centres. The twist and flip of the relabelled cube
// are then measured against the new axis, as the solver requires. The
// solution's moves map back through the rotation's inverse.
//
// 3D coordinates: x right (R+), y up (U+), z front (F+). A facelet (face f,
// row r, col c) is seen from outside with U up; F at the bottom of U's
// picture and at the top of D's.
function faceletPos(f, r, c) {
  switch (f) {
    case 0: return [c - 1, 1, r - 1]; // U
    case 1: return [1, 1 - r, 1 - c]; // R
    case 2: return [c - 1, 1 - r, 1]; // F
    case 3: return [c - 1, -1, 1 - r]; // D
    case 4: return [-1, 1 - r, c - 1]; // L
    case 5: return [1 - c, 1 - r, -1]; // B
  }
}
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

// The three axes: U/D, R/L, F/B. sigma[old face] = new face; the rotation
// maps the old U face to the new U face's position, and so on.
const ORIENTATIONS = [
  { name: 'UD', fn: ([x, y, z]) => [x, y, z], sigma: [0, 1, 2, 3, 4, 5] },
  { name: 'RL', fn: ([x, y, z]) => [y, -x, z], sigma: [1, 3, 2, 4, 0, 5] },
  { name: 'FB', fn: ([x, y, z]) => [x, -z, y], sigma: [2, 1, 3, 5, 4, 0] },
];
for (const o of ORIENTATIONS) {
  o.inv = new Array(6);
  for (let f = 0; f < 6; f++) o.inv[o.sigma[f]] = f;
  // The facelet permutation of the rotation: the sticker at k moves to perm[k].
  const byKey = new Map();
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    byKey.set(faceletPos(f, r, c).join(',') + '|' + FACE_NORMALS[f].join(','), 9 * f + 3 * r + c);
  o.perm = new Array(54);
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const k = 9 * f + 3 * r + c;
    const p2 = o.fn(faceletPos(f, r, c));
    const n2 = o.fn(FACE_NORMALS[f]);
    o.perm[k] = byKey.get(p2.join(',') + '|' + n2.join(','));
  }
}

// The facelet string of the cube rotated by o: the sticker at k moves to perm[k].
function rotateString(s, o) {
  const out = new Array(54);
  for (let k = 0; k < 54; k++) out[o.perm[k]] = s[k];
  return out.join('');
}

// The cube a facelet string names when the face names are read from the
// string's own centres (a rotated cube's string has other centres). Other
// than that, the standard conversion: the twist is the index of the
// facelet carrying the U- or D-centre colour, and so on.
function cubeFromFaceletsGeneral(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  const colourToFace = {};
  for (let f = 0; f < 6; f++) colourToFace[str[9 * f + 4]] = f;
  if (Object.keys(colourToFace).length !== 6) return null;
  const s = freshCube();
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELETS[i];
    let ori = 0;
    while (ori < 3 && str[fl[ori]] !== str[4] && str[fl[ori]] !== str[31]) ori++;
    if (ori === 3) return null;
    const cols = [str[fl[ori]], str[fl[(ori + 1) % 3]], str[fl[(ori + 2) % 3]]];
    const faces = cols.map((ch) => colourToFace[ch]);
    const j = CORNER_COLORS.findIndex((cc) => cc[0] === FACES[faces[0]] && cc[1] === FACES[faces[1]] && cc[2] === FACES[faces[2]]);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    s.cp[i] = j; s.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELETS[i];
    const fa = colourToFace[str[fl[0]]]; const fb = colourToFace[str[fl[1]]];
    let j = EDGE_COLORS.findIndex((ec) => ec[0] === FACES[fa] && ec[1] === FACES[fb]);
    let o = 0;
    if (j < 0) { j = EDGE_COLORS.findIndex((ec) => ec[0] === FACES[fb] && ec[1] === FACES[fa]); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    s.ep[i] = j; s.eo[i] = o;
  }
  const renamed = Array.from(str, (ch) => FACES[colourToFace[ch]]).join('');
  if (cubeToFacelets(s) !== renamed) return null;
  return s;
}

// The cube relabelled by a rotation: rotate its facelet string, parse it.
function relabelCube(cube, o) {
  const rel = cubeFromFaceletsGeneral(rotateString(cubeToFacelets(cube), o));
  if (rel === null) throw new Error('relabelled cube does not parse');
  return rel;
}

// Solves a cube in every orientation with an equal share of the budget and
// keeps the shortest solution, mapped back to the cube's own face names.
function solveCubeMulti(cube, nodeBudget) {
  const per = Math.floor(nodeBudget / ORIENTATIONS.length);
  let best = null;
  let spent = 0;
  for (const o of ORIENTATIONS) {
    const rel = relabelCube(cube, o);
    const r = solveCube(rel, per);
    spent += r.nodes;
    if (r.moves !== null && (best === null || r.moves.length < best.length)) {
      best = r.moves.map((m) => o.inv[(m / 3) | 0] * 3 + (m % 3));
    }
  }
  return { moves: best, nodes: spent };
}

// ------------------------------------------------------------------ driver
// Node budget for the whole set (10 cubes): the search is cut off by nodes,
// never by the clock, so two runs on the same set write identical bytes.
// Sized from measured throughput on this machine; each cube takes an equal
// share of whatever budget is left, so easy cubes hand their slack to hard
// ones. Table building happens once, before the first cube.
//
// 50M, not the 300M of the 29 Nov entry: that entry scored 706.888 locally
// on its practice set at ~14 s wall, yet timed out on the server ("the wall
// budget ran out"), so local wall is no predictor of server wall. On this
// run's practice set 50M scores 647.940 at 4.3 s wall, 100M 662.679 at 6.7 s
// and 200M 666.863 at 10.5 s — the extra nodes buy ~2% while the wall more
// than doubles. 50M keeps the run far inside the 60 s budget even if the
// server runs several times slower than this machine, and still beats the
// house baseline (585.405 on this practice set) by ~10.7%.
const TOTAL_NODES = 50000000;

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
let remaining = TOTAL_NODES;
const ids = readdirSync(INPUT_DIR).sort();
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cube = cubeFromFacelets(readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const share = Math.floor(remaining / (ids.length - k));
  const { moves, nodes } = solveCubeMulti(cube, share);
  remaining -= nodes;
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), (moves ?? []).map((m) => MOVE_NAMES[m]).join(' ') + '\n');
}
