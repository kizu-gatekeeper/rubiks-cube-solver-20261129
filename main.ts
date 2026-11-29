// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented from scratch.
//
// The program reads /input/i001..i010/cube.txt (each a 54-letter facelet string in
// Kociemba order, faces U, R, F, D, L, B) and writes /output/<id>/solution.txt for each,
// a space-separated move string in the half-turn metric (U, U2 and U' each count one).
// Phase 1 drives the cube into the subgroup G1 (all corners and edges oriented, the four
// middle-slice edges in the middle slice) with an iterative-deepening search over pruning
// tables; phase 2 finishes it with moves from {U, D, U2, D2, R2, L2, F2, B2}. For every
// phase-1 depth the solver tries many phase-1 routes and keeps the shortest total it can
// find, so its answers are shorter than a first-solution two-phase search.
//
// The run is deterministic: every search is bounded by a count of explored nodes, never
// by the wall clock, so two executions on the same set produce byte-identical output.
// Node 22, erasable TypeScript only, no dependencies beyond Node's built-ins.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const faceOf = (m: number): number => (m / 3) | 0;
const moveName = (m: number): string => FACES[faceOf(m)] + ['', '2', "'"][m % 3];
// Axis of each face: U/D share axis 0, R/L axis 1, F/B axis 2.
const AXIS = [0, 1, 2, 0, 1, 2];

// The six clockwise face turns as cubie moves. Corners are numbered
// URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF DL DB FR FL BL BR
// (0..11). cp[i] is the cubie now sitting at corner position i and co[i] its twist;
// ep[i] / eo[i] are the same for edges. Applying a move m to a state reads
// newCp[to] = cp[m.cp[to]] and newCo[to] = (co[m.cp[to]] + m.co[to]) % 3.
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

interface CubieMove {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

// Build one of the 18 moves (face f, power p: 0 quarter, 1 half, 2 counter-quarter)
// by applying the basic face turn p + 1 times to the solved cubie state.
function composeMove(face: number, power: number): CubieMove {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k <= power; k++) {
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    for (let to = 0; to < 8; to++) {
      const from = BASIC_CP[face][to];
      ncp[to] = cp[from];
      nco[to] = (co[from] + BASIC_CO[face][to]) % 3;
    }
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let to = 0; to < 12; to++) {
      const from = BASIC_EP[face][to];
      nep[to] = ep[from];
      neo[to] = (eo[from] + BASIC_EO[face][to]) % 2;
    }
    cp = ncp;
    co = nco;
    ep = nep;
    eo = neo;
  }
  return { cp, co, ep, eo };
}

// The 18 moves, indexed face * 3 + power.
const MOVES: CubieMove[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) MOVES.push(composeMove(f, p));
}

// Facelet tables. Faces are laid out U, R, F, D, L, B, nine facelets each, read row by
// row as the face is seen from outside with U up. A corner's three facelets are listed
// starting from its U/D face; an edge's two starting from its U/D (or F/B) face.
const CORNER_FACELET: number[][] = [
  [8, 9, 20], // URF
  [6, 18, 38], // UFL
  [0, 36, 47], // ULB
  [2, 45, 11], // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];
const EDGE_FACELET: number[][] = [
  [5, 10], // UR
  [7, 19], // UF
  [3, 37], // UL
  [1, 46], // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];
const CORNER_COLOR: string[] = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR: string[] = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

// The cubie state a 54-letter facelet string names, or null when no cube can have it.
// A corner's twist is the slot (0, 1 or 2) where its U/D colour sits; an edge is flipped
// when its two colours appear in the opposite order to the edge's home orientation.
function parseFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  const seenC = new Set<number>();
  const seenE = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]];
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply a move list to a cubie state, returning a fresh state.
function applyMoves(cube: Cubie, moves: number[]): Cubie {
  const cp = cube.cp.slice();
  const co = cube.co.slice();
  const ep = cube.ep.slice();
  const eo = cube.eo.slice();
  for (const m of moves) {
    const mv = MOVES[m];
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    for (let i = 0; i < 8; i++) {
      ncp[i] = cp[mv.cp[i]];
      nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
    }
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      nep[i] = ep[mv.ep[i]];
      neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
    }
    for (let i = 0; i < 8; i++) {
      cp[i] = ncp[i];
      co[i] = nco[i];
    }
    for (let i = 0; i < 12; i++) {
      ep[i] = nep[i];
      eo[i] = neo[i];
    }
  }
  return { cp, co, ep, eo };
}

// --- Coordinates -----------------------------------------------------------------
// Factorials and binomial coefficients for the permutation and combination ranks.
const FACT: number[] = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push(new Array<number>(5).fill(0));
  BINOM[n][0] = 1;
  for (let k = 1; k <= 4; k++) {
    BINOM[n][k] = n < k ? 0 : BINOM[n - 1][k - 1] + (n - 1 >= k ? BINOM[n - 1][k] : 0);
  }
}

// Factorial number system rank of a permutation of 0..n-1 (Lehmer code).
function permRank(a: number[]): number {
  let r = 0;
  for (let i = 0; i < a.length; i++) {
    let c = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) c++;
    r += c * FACT[a.length - 1 - i];
  }
  return r;
}

function permUnrank(rank: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (rank / f) | 0;
    rank -= idx * f;
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

// Corner twist: the first seven twists as a base-3 number (the eighth follows, since the
// twists sum to a multiple of 3). Range 0..2186.
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}

function twistToCo(t: number): number[] {
  const co = new Array<number>(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

// Edge flip: the first eleven flips as a binary number (the twelfth follows, since the
// flips sum to an even number). Range 0..2047.
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}

function flipToEo(f: number): number[] {
  const eo = new Array<number>(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
  return eo;
}

// Middle-slice coordinate: the rank of the four middle-slice edges' positions among the
// twelve edge slots, as a combination rank, flipped so the solved cube is 0 (its middle
// edges sit at slots 8..11, the raw rank's maximum, 494). Range 0..494.
function sliceOf(ep: number[]): number {
  let rank = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      rank += BINOM[i][k + 1];
      k++;
    }
  }
  return 494 - rank;
}

// An edge permutation whose middle-slice edges sit at the ranked positions (the other
// edges fill the remaining slots in order, the middle edges in order too). Only the
// positions matter for the slice coordinate, so any such permutation will do.
function sliceToEp(slice: number): number[] {
  const ep = new Array<number>(12).fill(-1);
  const chosen: number[] = [];
  let rem = 494 - slice;
  let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) {
    if (rem >= BINOM[i][k]) {
      rem -= BINOM[i][k];
      chosen.push(i);
      k--;
    }
  }
  chosen.reverse();
  let mid = 0;
  let ud = 0;
  for (let i = 0; i < 12; i++) {
    if (chosen.indexOf(i) >= 0) ep[i] = 8 + mid++;
    else ep[i] = ud++;
  }
  return ep;
}

// Phase-2 coordinates of a cube already in G1: corner permutation (0..40319), the
// permutation of the eight U/D-slice edges (0..40319), and the order of the four
// middle-slice edges among themselves (0..23).
function cpOf(cp: number[]): number {
  return permRank(cp);
}

function epUDOf(ep: number[]): number {
  return permRank(ep.slice(0, 8));
}

function slicePermOf(ep: number[]): number {
  return permRank(ep.slice(8, 12).map((v) => v - 8));
}

// --- Coordinate move tables ------------------------------------------------------
// For each move, where each coordinate goes. Built once at startup by decoding a
// coordinate into cubies, applying the move, and encoding again.
const TWIST_MOVE: Uint16Array[] = [];
const FLIP_MOVE: Uint16Array[] = [];
const SLICE_MOVE: Uint16Array[] = [];

// Phase 2 uses only ten moves: quarter/half/counter turns of U and D, and the half
// turns of R, L, F and B. The tables below are filled only for those move numbers.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const IS_P2_MOVE: boolean[] = new Array<boolean>(18).fill(false);
for (const m of P2_MOVES) IS_P2_MOVE[m] = true;
// The order of the four middle-slice edges among themselves (0..23).
const SPERM_MOVE: (Uint16Array | null)[] = new Array<Uint16Array | null>(18).fill(null);
// Where the six corners URF..DLF sit among the eight corner slots (0..20159).
const CORNERS6_MOVE: (Uint16Array | null)[] = new Array<Uint16Array | null>(18).fill(null);
// Where the six edges UR..DF sit among the eight U/D edge slots (0..20159).
const EDGES6_MOVE: (Uint16Array | null)[] = new Array<Uint16Array | null>(18).fill(null);
// Whether a phase-2 move flips the corner parity: a quarter turn of U or D does,
// a half turn or an R/L/F/B half turn does not.
const PARITY_FLIP: number[] = new Array<number>(18).fill(0);

// A partial permutation rank: the positions of n named pieces among `slots` slots,
// ranked in the factorial number system over the still-free slots. Range 0..P(slots,n)-1.
function partialRank(pos: number[], slots: number): number {
  let rank = 0;
  const used = new Array<boolean>(slots).fill(false);
  for (let i = 0; i < pos.length; i++) {
    let c = 0;
    for (let s = 0; s < pos[i]; s++) if (!used[s]) c++;
    rank = rank * (slots - i) + c;
    used[pos[i]] = true;
  }
  return rank;
}

function partialUnrank(rank: number, n: number, slots: number): number[] {
  const c = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    const base = slots - i;
    c[i] = rank % base;
    rank = (rank / base) | 0;
  }
  const avail: number[] = [];
  for (let s = 0; s < slots; s++) avail.push(s);
  const pos = new Array<number>(n);
  for (let i = 0; i < n; i++) pos[i] = avail.splice(c[i], 1)[0];
  return pos;
}

// Phase-2 coordinates of a cube already in G1: corners6 is where the six corners
// URF..DLF sit among the eight corner slots, edges6 is where the six edges UR..DF
// sit among the eight U/D edge slots, and parity is the corner permutation's parity
// (0 even, 1 odd). The slice permutation (slicePermOf) is the fourth coordinate.
function corners6Of(cp: number[]): number {
  const pos = new Array<number>(6);
  for (let j = 0; j < 8; j++) {
    const c = cp[j];
    if (c < 6) pos[c] = j;
  }
  return partialRank(pos, 8);
}

function edges6Of(ep: number[]): number {
  const pos = new Array<number>(6);
  for (let j = 0; j < 8; j++) {
    const e = ep[j];
    if (e < 6) pos[e] = j;
  }
  return partialRank(pos, 8);
}

function cornerParity(cp: number[]): number {
  let inv = 0;
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) inv++;
  return inv % 2;
}

// --- Combined pruning tables -----------------------------------------------------
// The fewest moves from each combined coordinate value to its solved value, by
// breadth-first search from 0. Combining coordinates makes the lower bound far
// stronger than the max of separate tables, because it captures how the coordinates
// interact: sliceFlip pairs the edge flip with the middle-slice positions,
// sliceTwist pairs the corner twist with them, and the two phase-2 tables pair each
// six-piece permutation with the middle-slice order and the parity.
const N_SLICE1 = 495;
let SLICE_FLIP: Int8Array = new Int8Array(0);
let SLICE_TWIST: Int8Array = new Int8Array(0);
let SLICE_EDGES6_PARITY: Int8Array = new Int8Array(0);
let SLICE_CORNERS6_PARITY: Int8Array = new Int8Array(0);

function buildSliceFlip(): Int8Array {
  const size = 2048 * N_SLICE1;
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    const flip = (cur / N_SLICE1) | 0;
    const slice = cur % N_SLICE1;
    for (let m = 0; m < 18; m++) {
      const nxt = FLIP_MOVE[m][flip] * N_SLICE1 + SLICE_MOVE[m][slice];
      if (table[nxt] < 0) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function buildSliceTwist(): Int8Array {
  const size = 2187 * N_SLICE1;
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    const twist = (cur / N_SLICE1) | 0;
    const slice = cur % N_SLICE1;
    for (let m = 0; m < 18; m++) {
      const nxt = TWIST_MOVE[m][twist] * N_SLICE1 + SLICE_MOVE[m][slice];
      if (table[nxt] < 0) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function buildSliceEdges6Parity(): Int8Array {
  const size = 20160 * 24 * 2;
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    const parity = cur % 2;
    const rest = (cur / 2) | 0;
    const sp = rest % 24;
    const e6 = (rest / 24) | 0;
    for (const m of P2_MOVES) {
      const nxt =
        ((EDGES6_MOVE[m] as Uint16Array)[e6] * 24 + (SPERM_MOVE[m] as Uint16Array)[sp]) * 2 +
        (parity ^ PARITY_FLIP[m]);
      if (table[nxt] < 0) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function buildSliceCorners6Parity(): Int8Array {
  const size = 20160 * 24 * 2;
  const table = new Int8Array(size).fill(-1);
  table[0] = 0;
  const queue = new Int32Array(size);
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    const parity = cur % 2;
    const rest = (cur / 2) | 0;
    const sp = rest % 24;
    const c6 = (rest / 24) | 0;
    for (const m of P2_MOVES) {
      const nxt =
        ((CORNERS6_MOVE[m] as Uint16Array)[c6] * 24 + (SPERM_MOVE[m] as Uint16Array)[sp]) * 2 +
        (parity ^ PARITY_FLIP[m]);
      if (table[nxt] < 0) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function buildTables(): void {
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    const tm = new Uint16Array(2187);
    for (let t = 0; t < 2187; t++) {
      const co = twistToCo(t);
      const nco = new Array<number>(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      tm[t] = twistOf(nco);
    }
    TWIST_MOVE.push(tm);
    const fm = new Uint16Array(2048);
    for (let f = 0; f < 2048; f++) {
      const eo = flipToEo(f);
      const neo = new Array<number>(12);
      for (let i = 0; i < 12; i++) neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      fm[f] = flipOf(neo);
    }
    FLIP_MOVE.push(fm);
    const sm = new Uint16Array(495);
    for (let s = 0; s < 495; s++) {
      const ep = sliceToEp(s);
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      sm[s] = sliceOf(nep);
    }
    SLICE_MOVE.push(sm);
  }
  for (const m of P2_MOVES) {
    const mv = MOVES[m];
    const pm = new Uint16Array(24);
    for (let s = 0; s < 24; s++) {
      const order = permUnrank(s, 4);
      const ep = new Array<number>(12);
      for (let i = 0; i < 8; i++) ep[i] = i;
      for (let i = 0; i < 4; i++) ep[8 + i] = 8 + order[i];
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      pm[s] = permRank(nep.slice(8, 12).map((v) => v - 8));
    }
    SPERM_MOVE[m] = pm;
    const cm = new Uint16Array(20160);
    for (let r = 0; r < 20160; r++) {
      const pos = partialUnrank(r, 6, 8);
      const cp = new Array<number>(8).fill(-1);
      for (let i = 0; i < 6; i++) cp[pos[i]] = i;
      let next = 6;
      for (let j = 0; j < 8; j++) if (cp[j] < 0) cp[j] = next++;
      const ncp = new Array<number>(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cm[r] = corners6Of(ncp);
    }
    CORNERS6_MOVE[m] = cm;
    const em = new Uint16Array(20160);
    for (let r = 0; r < 20160; r++) {
      const pos = partialUnrank(r, 6, 8);
      const ep = new Array<number>(12).fill(-1);
      for (let i = 0; i < 6; i++) ep[pos[i]] = i;
      let nxt = 6;
      for (let j = 0; j < 8; j++) if (ep[j] < 0) ep[j] = nxt++;
      for (let j = 8; j < 12; j++) ep[j] = j;
      const nep = new Array<number>(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      em[r] = edges6Of(nep);
    }
    EDGES6_MOVE[m] = em;
    let inv = 0;
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (mv.cp[j] < mv.cp[i]) inv++;
    PARITY_FLIP[m] = inv % 2;
  }
  SLICE_FLIP = buildSliceFlip();
  SLICE_TWIST = buildSliceTwist();
  SLICE_EDGES6_PARITY = buildSliceEdges6Parity();
  SLICE_CORNERS6_PARITY = buildSliceCorners6Parity();
}

// --- Search ----------------------------------------------------------------------
// Node budgets keep the whole run inside the 60-second wall and identical on every
// execution: the search stops when its node count runs out, never when the clock does.
const NODE_CAP_PER_CUBE = 20000000;
const P1_MAX_DEPTH = 12; // every cube reaches G1 within twelve moves

interface SearchState {
  nodes: number;
  nodeCap: number;
  best: number[] | null;
  bestLen: number;
  stop: boolean;
}

// Phase-1 lower bound: the most moves still needed to reach G1.
function dist1(tw: number, fl: number, sl: number): number {
  const a = SLICE_FLIP[fl * N_SLICE1 + sl];
  const b = SLICE_TWIST[tw * N_SLICE1 + sl];
  return a > b ? a : b;
}

// Phase-2 lower bound for a cube already in G1.
function dist2(e6: number, c6: number, sp: number, parity: number): number {
  const a = SLICE_EDGES6_PARITY[(e6 * 24 + sp) * 2 + parity];
  const b = SLICE_CORNERS6_PARITY[(c6 * 24 + sp) * 2 + parity];
  return a > b ? a : b;
}

// Solve one cube. Phase 1 runs by iterative deepening over the depth to G1; every
// time it reaches G1 it tries phase 2 from the shortest finish upward, and keeps the
// shortest total it finds. Two rules keep the search from repeating itself: never
// turn the same face twice in a row, and of two opposite faces only ever turn them
// in one order (U before D, R before L, F before B), since the two orders reach the
// same cube. A phase-1 route whose last move is itself a phase-2 move is skipped,
// because the same total would be found with that move counted in phase 2 instead.
function solveCube(cube: Cubie): number[] {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const state: SearchState = { nodes: 0, nodeCap: NODE_CAP_PER_CUBE, best: null, bestLen: 25, stop: false };
  const path = new Array<number>(64);

  function phase2(
    depth: number,
    togo: number,
    e6: number,
    c6: number,
    sp: number,
    parity: number,
    lastFace: number,
  ): boolean {
    if (state.stop) return false;
    if (++state.nodes > state.nodeCap) {
      state.stop = true;
      return false;
    }
    if (togo === 0) return dist2(e6, c6, sp, parity) === 0;
    if (dist2(e6, c6, sp, parity) > togo) return false;
    for (const m of P2_MOVES) {
      const face = faceOf(m);
      if (face === lastFace) continue;
      if (lastFace >= 0 && AXIS[face] === AXIS[lastFace] && face < lastFace) continue;
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          (EDGES6_MOVE[m] as Uint16Array)[e6],
          (CORNERS6_MOVE[m] as Uint16Array)[c6],
          (SPERM_MOVE[m] as Uint16Array)[sp],
          parity ^ PARITY_FLIP[m],
          face,
        )
      ) {
        return true;
      }
      if (state.stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    const g1 = applyMoves(cube, path.slice(0, d1));
    const e6 = edges6Of(g1.ep);
    const c6 = corners6Of(g1.cp);
    const sp = slicePermOf(g1.ep);
    const parity = cornerParity(g1.cp);
    const d2min = dist2(e6, c6, sp, parity);
    const lastFace = d1 === 0 ? -1 : faceOf(path[d1 - 1]);
    for (let d2 = d2min; d1 + d2 < state.bestLen; d2++) {
      if (phase2(d1, d2, e6, c6, sp, parity, lastFace)) {
        state.best = path.slice(0, d1 + d2);
        state.bestLen = d1 + d2;
        return;
      }
      if (state.stop) return;
    }
  }

  function phase1(depth: number, togo: number, tw: number, fl: number, sl: number, lastFace: number): void {
    if (state.stop) return;
    if (++state.nodes > state.nodeCap) {
      state.stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(tw, fl, sl) === 0 && (depth === 0 || !IS_P2_MOVE[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(tw, fl, sl) > togo) return;
    for (let m = 0; m < 18; m++) {
      const face = faceOf(m);
      if (face === lastFace) continue;
      if (lastFace >= 0 && AXIS[face] === AXIS[lastFace] && face < lastFace) continue;
      path[depth] = m;
      phase1(depth + 1, togo - 1, TWIST_MOVE[m][tw], FLIP_MOVE[m][fl], SLICE_MOVE[m][sl], face);
      if (state.stop) return;
    }
  }

  for (let d1 = 0; d1 < state.bestLen && d1 <= P1_MAX_DEPTH && !state.stop; d1++) {
    phase1(0, d1, tw0, fl0, sl0, -1);
  }
  if (state.best !== null) return state.best;
  // Last resort, only when the first pass found nothing at all within its budget:
  // allow longer totals and a fresh budget once, reusing the same search.
  state.nodes = 0;
  state.nodeCap = NODE_CAP_PER_CUBE;
  state.best = null;
  state.bestLen = 31;
  state.stop = false;
  for (let d1 = 0; d1 < state.bestLen && d1 <= P1_MAX_DEPTH && !state.stop; d1++) {
    phase1(0, d1, tw0, fl0, sl0, -1);
  }
  return state.best ?? [];
}

// --- Entry point -----------------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function main(): void {
  buildTables();
  for (const id of readdirSync(INPUT_DIR).sort()) {
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const cube = parseFacelets(text);
    const moves = cube === null ? [] : solveCube(cube);
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

main();
