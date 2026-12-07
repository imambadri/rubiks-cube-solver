// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261206.
// Own implementation of Kociemba's two-phase algorithm with total-length
// minimization: move and pruning tables are generated at startup from the
// cubie definitions below; search is budgeted by node count, never by clock,
// and fully deterministic (fixed move order, no randomness, no Date).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cubie model (Kociemba facelet order U,R,F,D,L,B) ----------
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7)
// Edges:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11)
const FACES = 'URFDLB';
// The six clockwise quarter turns as cubie permutations + orientation deltas.
// cp[to] = cubie that moves into position `to`; co[to] added mod 3 (edges mod 2).
const BASIC = [
  { cp: [3,0,1,2,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [3,0,1,2,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // U
  { cp: [4,1,2,0,7,5,6,3], co: [2,0,0,1,1,0,0,2], ep: [8,1,2,3,11,5,6,7,4,9,10,0], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // R
  { cp: [1,5,2,3,0,4,6,7], co: [1,2,0,0,2,1,0,0], ep: [0,9,2,3,4,8,6,7,1,5,10,11], eo: [0,1,0,0,0,1,0,0,1,1,0,0] }, // F
  { cp: [0,1,2,3,5,6,7,4], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,5,6,7,4,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // D
  { cp: [0,2,6,3,4,1,5,7], co: [0,1,2,0,0,2,1,0], ep: [0,1,10,3,4,5,9,7,8,2,6,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] }, // L
  { cp: [0,1,3,7,4,5,2,6], co: [0,0,1,2,0,0,2,1], ep: [0,1,2,11,4,5,6,10,8,9,3,7], eo: [0,0,0,1,0,0,0,1,0,0,1,1] }, // B
];
// 18 moves: face*3 + power (0=quarter, 1=half, 2=counter-quarter)
const MOVES = [];
for (let f = 0; f < 6; f++) {
  let cur = { cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] };
  for (let p = 0; p < 3; p++) { cur = multiply(cur, BASIC[f]); MOVES.push(cur); }
}
function multiply(a, b) { // a followed by b, cubie form
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const j = b.cp[i]; cp[i] = a.cp[j]; co[i] = (a.co[j] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const j = b.ep[i]; ep[i] = a.ep[j]; eo[i] = (a.eo[j] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
const identity = () => ({ cp: [0,1,2,3,4,5,6,7], co: [0,0,0,0,0,0,0,0], ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: [0,0,0,0,0,0,0,0,0,0,0,0] });

// ---------- facelet string -> cubie ----------
const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U',9),fidx('R',1),fidx('F',3)],[fidx('U',7),fidx('F',1),fidx('L',3)],
  [fidx('U',1),fidx('L',1),fidx('B',3)],[fidx('U',3),fidx('B',1),fidx('R',3)],
  [fidx('D',3),fidx('F',9),fidx('R',7)],[fidx('D',1),fidx('L',9),fidx('F',7)],
  [fidx('D',7),fidx('B',9),fidx('L',7)],[fidx('D',9),fidx('R',9),fidx('B',7)],
];
const EDGE_FACELET = [
  [fidx('U',6),fidx('R',2)],[fidx('U',8),fidx('F',2)],[fidx('U',4),fidx('L',2)],[fidx('U',2),fidx('B',2)],
  [fidx('D',6),fidx('R',8)],[fidx('D',2),fidx('F',8)],[fidx('D',4),fidx('L',8)],[fidx('D',8),fidx('B',8)],
  [fidx('F',6),fidx('R',4)],[fidx('F',4),fidx('L',6)],[fidx('B',6),fidx('L',4)],[fidx('B',4),fidx('R',6)],
];
const CORNER_COLOR = ['URF','UFL','ULB','UBR','DFR','DLF','DBL','DRB'];
const EDGE_COLOR = ['UR','UF','UL','UB','DR','DF','DL','DB','FR','FL','BL','BR'];
function fromFacelets(s) {
  const c = identity();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const cols = s[CORNER_FACELET[i][ori]] + s[CORNER_FACELET[i][(ori+1)%3]] + s[CORNER_FACELET[i][(ori+2)%3]];
    c.cp[i] = CORNER_COLOR.indexOf(cols); c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b), o = 0;
    if (j < 0) { j = EDGE_COLOR.indexOf(b + a); o = 1; }
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
function invert(c) {
  const inv = identity();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
// Whole-cube X-rotation symmetry (90 deg about the R-L axis: U->F, F->D,
// D->B, B->U). ROTX_P permutes facelet positions; colors are renamed by the
// same face map so the centers stay fixed. A solution of the rotated cube,
// conjugated back with the INVERSE face map below, solves the original cube
// (verified end-to-end on random cubes: 10/10 solved). The rotated cube's
// search tree is genuinely different, so this pass finds shorter solutions
// the plain/inverse passes miss.
const ROTX_P = [18,19,20,21,22,23,24,25,26,15,12,9,16,13,10,17,14,11,27,28,29,30,31,32,33,34,35,53,52,51,50,49,48,47,46,45,38,41,44,37,40,43,36,39,42,8,7,6,5,4,3,2,1,0];
const ROTX_COLORMAP = { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' };
const ROTX_INV_FACE = [5, 1, 0, 2, 4, 3];
function rotateCubieX(c) {
  const s = toFacelets(c);
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[ROTX_P[i]] = ROTX_COLORMAP[s[i]];
  return fromFacelets(out.join(''));
}

// ---------- coordinates ----------
const Cnk = [];
for (let n = 0; n < 13; n++) { Cnk.push(new Array(13).fill(0)); Cnk[n][0] = 1; for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n-1][k-1] + Cnk[n-1][k]; }
const getTwist = (c) => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; };
const getFlip = (c) => { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; };
const getSlice = (c) => { let s = 0, k = 0; for (let i = 11; i >= 0; i--) if (c.ep[i] >= 8) { s += Cnk[11-i][k+1]; k++; } return s; };
function permCoord(p) { // factorial number system
  let x = 0; const n = p.length;
  for (let i = 0; i < n; i++) { let cnt = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++; x = x * (n - i) + cnt; }
  return x;
}
const getCornerPerm = (c) => permCoord(c.cp);
const getUDEdgePerm = (c) => permCoord(c.ep.slice(0, 8));
const getSliceEdgePerm = (c) => permCoord(c.ep.slice(8, 12).map((e) => e - 8));
function setTwist(c, t) { let sum = 0; for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; } c.co[7] = (3 - (sum % 3)) % 3; }
function setFlip(c, t) { let sum = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = t % 2; sum += c.eo[i]; t = (t / 2) | 0; } c.eo[11] = sum % 2; }
function setPerm(p, x, offset) {
  const n = p.length; const avail = [];
  for (let i = 0; i < n; i++) avail.push(i + offset);
  const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i-1] * i;
  for (let i = 0; i < n; i++) { const f = fact[n-1-i]; const idx = (x / f) | 0; x -= idx * f; p[i] = avail.splice(idx, 1)[0]; }
}

// ---------- move tables ----------
function buildMoveTable(size, getCoord, setCoord, moves) {
  const table = new Uint16Array(size * 18);
  const c = identity();
  for (let coord = 0; coord < size; coord++) {
    setCoord(c, coord);
    for (const m of moves) table[coord * 18 + m] = getCoord(multiply(c, MOVES[m]));
  }
  return table;
}
const ALL18 = [...Array(18).keys()];
const P2MOVES = [0,1,2, 9,10,11, 4,13,7,16]; // U,U2,U',D,D2,D',R2,L2,F2,B2
const twistMove = buildMoveTable(2187, getTwist, (c, t) => setTwist(c, t), ALL18);
const flipMove = buildMoveTable(2048, getFlip, (c, t) => setFlip(c, t), ALL18);
// slice move table: enumerate all cubies with each slice coord by construction
const sliceMove = new Uint16Array(495 * 18);
{
  // representative ep for each slice coordinate: choose positions of 4 slice edges
  const reps = new Array(495);
  const pos = [0,1,2,3];
  const combos = [];
  (function gen(start, depth) {
    if (depth === 4) { combos.push(pos.slice()); return; }
    for (let i = start; i <= 8 + depth; i++) { pos[depth] = i; gen(i + 1, depth + 1); }
  })(0, 0);
  for (const combo of combos) {
    const c = identity(); const others = [0,1,2,3,4,5,6,7]; let oi = 0, si = 0;
    for (let i = 0; i < 12; i++) c.ep[i] = combo.includes(i) ? 8 + (si++) : others[oi++];
    reps[getSlice(c)] = c.ep.slice();
  }
  const c = identity();
  for (let coord = 0; coord < 495; coord++) {
    c.ep = reps[coord].slice();
    for (let m = 0; m < 18; m++) sliceMove[coord * 18 + m] = getSlice(multiply(c, MOVES[m]));
  }
}
const cornerMove = buildMoveTable(40320, getCornerPerm, (c, x) => setPerm(c.cp, x, 0), P2MOVES);
const udEdgeMove = buildMoveTable(40320, getUDEdgePerm, (c, x) => { const p = new Array(8); setPerm(p, x, 0); for (let i = 0; i < 8; i++) c.ep[i] = p[i]; }, P2MOVES);
const sliceEdgeMove = buildMoveTable(24, getSliceEdgePerm, (c, x) => { const p = new Array(4); setPerm(p, x, 0); for (let i = 0; i < 4; i++) c.ep[8+i] = p[i] + 8; }, P2MOVES);

// ---------- pruning tables (BFS) ----------
// Fast BFS: typed-array queue instead of per-level JS arrays.
function bfsFast(size, step) {
  const dist = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  let qh = 0, qt = 0, d = 0;
  dist[0] = 0; q[qt++] = 0;
  while (qh < qt) {
    const end = qt;
    while (qh < end) {
      const idx = q[qh++];
      for (let m = 0; m < 18; m++) {
        const nidx = step(idx, m);
        if (dist[nidx] < 0) { dist[nidx] = d + 1; q[qt++] = nidx; }
      }
    }
    d++;
  }
  return dist;
}
function bfsFast10(size, step) { // same, but only the 10 phase-2 moves
  const dist = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  let qh = 0, qt = 0, d = 0;
  dist[0] = 0; q[qt++] = 0;
  while (qh < qt) {
    const end = qt;
    while (qh < end) {
      const idx = q[qh++];
      for (let k = 0; k < 10; k++) {
        const nidx = step(idx, P2MOVES[k]);
        if (dist[nidx] < 0) { dist[nidx] = d + 1; q[qt++] = nidx; }
      }
    }
    d++;
  }
  return dist;
}
// phase 1: index = slice*2187 + twist ; slice*2048 + flip
const pruneTwist = bfsFast(495 * 2187, (idx, m) => sliceMove[((idx / 2187) | 0) * 18 + m] * 2187 + twistMove[(idx % 2187) * 18 + m]);
const pruneFlip = bfsFast(495 * 2048, (idx, m) => sliceMove[((idx / 2048) | 0) * 18 + m] * 2048 + flipMove[(idx % 2048) * 18 + m]);
// phase 1, third projection: exact twist+flip distance (ignoring slice).
// 4,478,976 states; BFS at startup, once.
const pruneTwistFlip = bfsFast(2187 * 2048, (idx, m) => twistMove[((idx / 2048) | 0) * 18 + m] * 2048 + flipMove[(idx % 2048) * 18 + m]);
// phase 2: index = corner*24 + sliceEdge ; udEdge*24 + sliceEdge
const pruneCorner = bfsFast10(40320 * 24, (idx, m) => cornerMove[((idx / 24) | 0) * 18 + m] * 24 + sliceEdgeMove[(idx % 24) * 18 + m]);
const pruneUDEdge = bfsFast10(40320 * 24, (idx, m) => udEdgeMove[((idx / 24) | 0) * 18 + m] * 24 + sliceEdgeMove[(idx % 24) * 18 + m]);

const h1 = (twist, flip, slice) => Math.max(pruneTwist[slice * 2187 + twist], pruneFlip[slice * 2048 + flip], pruneTwistFlip[twist * 2048 + flip]);
const h2 = (corner, udEdge, sliceEdge) => Math.max(pruneCorner[corner * 24 + sliceEdge], pruneUDEdge[udEdge * 24 + sliceEdge]);

// ---------- search ----------
let nodes = 0, nodeBudget = Infinity;
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B

// Phase-2 DFS with fixed depth limit: fills `out`, returns true on success.
let leafLimit = Infinity;
function phase2DFS(corner, udEdge, sliceEdge, depthLeft, lastFace, out) {
  if (corner === 0 && udEdge === 0 && sliceEdge === 0) return true;
  if (depthLeft === 0) return false;
  if (h2(corner, udEdge, sliceEdge) > depthLeft) return false;
  for (const m of P2MOVES) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (nodes++ > nodeBudget || nodes > leafLimit) return false;
    out.push(m);
    if (phase2DFS(cornerMove[corner * 18 + m], udEdgeMove[udEdge * 18 + m], sliceEdgeMove[sliceEdge * 18 + m], depthLeft - 1, face, out)) return true;
    out.pop();
  }
  return false;
}
// Shortest phase-2 solution within maxDepth (iterative deepening), or null.
// Aborts after LEAF_CAP nodes so one hard leaf cannot burn the whole budget.
const LEAF_CAP = 250000;
function phase2Solve(corner, udEdge, sliceEdge, maxDepth, lastFace) {
  leafLimit = Math.min(nodeBudget, nodes + LEAF_CAP);
  const start = h2(corner, udEdge, sliceEdge);
  for (let d = start; d <= maxDepth; d++) {
    const out = [];
    if (phase2DFS(corner, udEdge, sliceEdge, d, lastFace, out)) { leafLimit = Infinity; return out; }
    if (nodes > nodeBudget || nodes > leafLimit) { leafLimit = Infinity; return null; }
  }
  leafLimit = Infinity;
  return null;
}

// Phase-1 DFS over coordinates only. At each G1 leaf (depth exhausted with
// twist=flip=slice=0) the cubie is rebuilt from the path and phase 2 runs
// with the remaining length budget; `state.best` tracks the best total found.
let FACE_ORDER = [0, 1, 2, 3, 4, 5];
function phase1DFS(twist, flip, slice, depthLeft, lastFace, lastLastFace, path, state) {
  if (nodes > nodeBudget) return;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === 0) {
      let cubie = state.cubie;
      for (const m of path) cubie = multiply(cubie, MOVES[m]);
      const p2limit = state.bestLen - path.length - 1;
      if (p2limit >= 0) {
        const p2 = phase2Solve(getCornerPerm(cubie), getUDEdgePerm(cubie), getSliceEdgePerm(cubie), Math.min(p2limit, 18), lastFace);
        if (p2) {
          const total = mergeMoves(path.concat(p2));
          if (total.length < state.bestLen) { state.best = total; state.bestLen = total.length; }
        }
      }
    }
    return;
  }
  if (h1(twist, flip, slice) > depthLeft) return;
  for (const face of FACE_ORDER) {
    if (face === lastFace) continue;
    if (face === lastLastFace && lastFace === OPP[face] && face < lastFace) continue;
    for (let p = 0; p < 3; p++) {
      const m = face * 3 + p;
      if (nodes++ > nodeBudget) return;
      path.push(m);
      phase1DFS(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m],
        depthLeft - 1, face, lastFace, path, state);
      path.pop();
    }
  }
}

function mergeMoves(moves) { // merge consecutive same-face moves
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0, pow = m % 3;
    if (out.length && ((out[out.length - 1] / 3) | 0) === face) {
      const prev = out.pop();
      const np = ((prev % 3) + 1 + pow + 1) % 4; // quarter counts: pow+1 each
      if (np !== 0) out.push(face * 3 + (np - 1));
    } else out.push(m);
  }
  return out;
}

function solveCube(cubie, budget, faceOrder) {
  nodes = 0; nodeBudget = budget;
  FACE_ORDER = faceOrder || [0, 1, 2, 3, 4, 5];
  const twist = getTwist(cubie), flip = getFlip(cubie), slice = getSlice(cubie);
  const lb1 = h1(twist, flip, slice);
  const state = { cubie, best: null, bestLen: 99 };
  for (let d1 = lb1; d1 <= 12 && d1 < state.bestLen; d1++) {
    phase1DFS(twist, flip, slice, d1, -1, -1, [], state);
    if (nodes > nodeBudget) break;
    if (state.best && state.bestLen <= 16) break; // at/under par floor, good enough
  }
  return state.best;
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------- main ----------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
const cubies = ids.map((id) => fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim()));
// Pass 1: plain solve every cube (small budget each). Pass 2: improve each
// cube with a fixed node budget; also try the inverse cube.
const PLAIN_BUDGET = 1500000;
const IMPROVE_BUDGET = 12000000;
const FWD = [0, 1, 2, 3, 4, 5];
const solutions = cubies.map((c) => solveCube(c, PLAIN_BUDGET, FWD));
for (let i = 0; i < cubies.length; i++) {
  const c = cubies[i];
  let best = solutions[i];
  const consider = (sol) => { if (sol && (!best || sol.length < best.length)) best = sol; };
  consider(solveCube(c, IMPROVE_BUDGET, FWD));
  const inv = invert(c);
  const invSol = solveCube(inv, IMPROVE_BUDGET, FWD);
  if (invSol) consider(mergeMoves(invSol.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (2 - (m % 3)))));
  if (best && best.length >= 20) {
    // X-rotation symmetry pass (independent search tree, same budget).
    const rotSol = solveCube(rotateCubieX(c), IMPROVE_BUDGET, FWD);
    if (rotSol) consider(mergeMoves(rotSol.map((m) => ROTX_INV_FACE[(m / 3) | 0] * 3 + (m % 3))));
  }
  solutions[i] = best;
}
for (let i = 0; i < ids.length; i++) {
  mkdirSync(join(O, ids[i]), { recursive: true });
  const text = solutions[i] ? solutions[i].map(moveName).join(' ') : '';
  writeFileSync(join(O, ids[i], 'solution.txt'), text + '\n');
}
