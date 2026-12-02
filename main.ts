// Nonogram solver for nonogram-solver-01-run-20261202, written from scratch.
// Engine: exact per-line DP (forward/backward reachability) -> constraint
// propagation over dirty rows/columns -> depth-first search branching on whole
// line placements of the line with the fewest unknown cells. Placement
// enumeration walks the line automaton (state = current block + run length),
// pruned by backward viability, ordered by each column's fill urgency.
// Fully deterministic: every budget is counted in line solves / search nodes,
// never in wall time; no clock, no randomness. The only environment reads are
// the input/output path overrides in main(), defaulting to /input and /output.
// Cell values: 0 = unknown, 1 = filled, 2 = empty.
// Run: node /bot/main.ts (reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt; MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override
// the roots for local testing, as in the kit starter.)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNK = 0;
const FILLED = 1;
const EMPTY = 2;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (s: string | undefined): number[] => {
    const t = (s ?? '').trim();
    return t === '' || t === '0' ? [] : t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Exact line solver. Blocks b = 0..k-1 occupy spans [s, e) with e - s =
// clue[b], s_0 >= 0, e_{k-1} <= L, s_{b+1} >= e_b + 1. pref[b][i]: blocks
// 0..b-1 fit inside cells [0, i). suff[b][i]: blocks b..k-1 fit inside
// cells [i, L). solveInto writes every forced cell into `out` (UNK means
// "not forced") and returns false on contradiction.
// ---------------------------------------------------------------------------
interface LineWork {
  pref: Uint8Array;
  suff: Uint8Array;
  preF: Int32Array;
  preE: Int32Array;
  canF: Uint8Array;
  canE: Uint8Array;
}

function makeLineWork(maxL: number, maxK: number): LineWork {
  const W = maxL + 1;
  return {
    pref: new Uint8Array((maxK + 1) * W),
    suff: new Uint8Array((maxK + 1) * W),
    preF: new Int32Array(maxL + 1),
    preE: new Int32Array(maxL + 1),
    canF: new Uint8Array(maxL),
    canE: new Uint8Array(maxL),
  };
}

function lineDP(cells: Int8Array, clue: number[], w: LineWork): boolean {
  const L = cells.length;
  const k = clue.length;
  const W = L + 1;
  const { pref, suff, preF, preE } = w;
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (cells[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (cells[i] === EMPTY ? 1 : 0);
  }
  const hasFilled = (a: number, b: number): boolean => preF[b] - preF[a] > 0;
  const hasEmpty = (a: number, b: number): boolean => preE[b] - preE[a] > 0;
  // pref[0][i]: no FILLED in [0, i).
  for (let i = 0; i <= L; i++) pref[i] = hasFilled(0, i) ? 0 : 1;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    const row = b * W;
    const prev = (b - 1) * W;
    pref[row] = 0;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (cells[i - 1] !== FILLED && pref[row + i - 1]) ok = 1;
      const s = i - len;
      if (!ok && s >= 0 && !hasEmpty(s, i)) {
        if (b === 1) {
          if (pref[s]) ok = 1;
        } else if (s >= 1 && cells[s - 1] !== FILLED && pref[prev + s - 1]) {
          ok = 1;
        }
      }
      pref[row + i] = ok;
    }
  }
  if (!pref[k * W + L]) return false;
  // suff[k][i]: no FILLED in [i, L).
  for (let i = 0; i <= L; i++) suff[k * W + i] = hasFilled(i, L) ? 0 : 1;
  for (let b = k - 1; b >= 0; b--) {
    const len = clue[b];
    const row = b * W;
    const next = (b + 1) * W;
    suff[row + L] = 0;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (cells[i] !== FILLED && suff[row + i + 1]) ok = 1;
      const e = i + len;
      if (!ok && e <= L && !hasEmpty(i, e)) {
        if (b === k - 1) {
          if (suff[next + e]) ok = 1;
        } else if (e < L && cells[e] !== FILLED && suff[next + e + 1]) {
          ok = 1;
        }
      }
      suff[row + i] = ok;
    }
  }
  return true;
}

function solveLineInto(cells: Int8Array, clue: number[], out: Int8Array, w: LineWork): boolean {
  const L = cells.length;
  const k = clue.length;
  const W = L + 1;
  if (!lineDP(cells, clue, w)) return false;
  const { pref, suff, canF, canE } = w;
  canF.fill(0);
  canE.fill(0);
  // canEmpty[i]: some b with pref[b][i] and suff[b][i+1].
  for (let b = 0; b <= k; b++) {
    const pr = b * W;
    const sf = b * W;
    for (let i = 0; i < L; i++) {
      if (pref[pr + i] && suff[sf + i + 1]) canE[i] = 1;
    }
  }
  // canFill[i]: some block b spanning [s, s+len) with s <= i < s+len.
  for (let b = 0; b < k; b++) {
    const len = clue[b];
    const pr = b * W;
    const sf = (b + 1) * W;
    for (let s = 0; s + len <= L; s++) {
      // No EMPTY inside [s, s+len); use preE via w.preE.
      if (w.preE[s + len] - w.preE[s] > 0) continue;
      const preOk =
        b === 0 ? pref[s] === 1 : s >= 1 && cells[s - 1] !== FILLED && pref[pr + s - 1] === 1;
      if (!preOk) continue;
      const e = s + len;
      const sufOk =
        b === k - 1
          ? suff[sf + e] === 1
          : e < L && cells[e] !== FILLED && suff[sf + e + 1] === 1;
      if (!sufOk) continue;
      for (let i = s; i < e; i++) canF[i] = 1;
    }
  }
  for (let i = 0; i < L; i++) {
    if (canF[i] && !canE[i]) out[i] = FILLED;
    else if (canE[i] && !canF[i]) out[i] = EMPTY;
    else out[i] = UNK;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Placement enumeration. Walk the line automaton (state (b, r): b blocks
// placed-or-started, r = length of the open run of block b, 0 = in a gap)
// left to right, pruned by backward viability. `order[i]` is 1 when FILLED
// should be tried before EMPTY at cell i, else 0. Collects up to `cap`
// placements into `out` (each an Int8Array of length L).
// ---------------------------------------------------------------------------
function enumPlacements(
  cells: Int8Array,
  clue: number[],
  order: Uint8Array,
  cap: number,
  out: Int8Array[],
): void {
  const L = cells.length;
  const k = clue.length;
  const maxLen = k === 0 ? 0 : Math.max(...clue);
  const S = (k + 1) * (maxLen + 1);
  const idx = (b: number, r: number): number => b * (maxLen + 1) + r;
  const transF = new Int32Array(S).fill(-1);
  const transE = new Int32Array(S).fill(-1);
  for (let b = 0; b <= k; b++) {
    for (let r = 0; r <= maxLen; r++) {
      const s = idx(b, r);
      if (b < k) {
        if (r === 0) transF[s] = idx(b, 1);
        else if (r + 1 <= clue[b]) transF[s] = idx(b, r + 1);
      }
      if (r === 0) transE[s] = idx(b, 0);
      else if (r === clue[b]) transE[s] = idx(b + 1, 0);
    }
  }
  const accept = idx(k, 0);
  const accept2 = k >= 1 ? idx(k - 1, clue[k - 1]) : -1;
  // viable[i * S + s]: state s at position i can still reach an accept.
  const viable = new Uint8Array((L + 1) * S);
  viable[L * S + accept] = 1;
  if (accept2 >= 0) viable[L * S + accept2] = 1;
  for (let i = L - 1; i >= 0; i--) {
    const base = i * S;
    const next = (i + 1) * S;
    for (let s = 0; s < S; s++) {
      let ok = 0;
      const e = transE[s];
      const f = transF[s];
      if (e >= 0 && viable[next + e]) ok = 1;
      if (!ok && f >= 0 && viable[next + f]) ok = 1;
      viable[base + s] = ok;
    }
  }
  if (!viable[idx(0, 0)]) return;
  // Iterative DFS over positions; each stack frame holds (pos, state, nextTry).
  const placement = new Int8Array(L);
  const stackState = new Int32Array(L + 1);
  const stackTry = new Int8Array(L + 1);
  stackState[0] = idx(0, 0);
  stackTry[0] = 0;
  let pos = 0;
  while (pos >= 0 && out.length < cap) {
    if (pos === L) {
      const s = stackState[L];
      if (s === accept || s === accept2) out.push(placement.slice());
      pos--;
      continue;
    }
    const st = stackState[pos];
    const fixed = cells[pos];
    const firstIsF = order[pos] === 1; // try index 0 = FILLED when order is 1
    let advanced = false;
    for (let t = stackTry[pos]; t < 2; t++) {
      const isF = t === 0 ? firstIsF : !firstIsF;
      if (fixed === FILLED && !isF) continue;
      if (fixed === EMPTY && isF) continue;
      const ns = isF ? transF[st] : transE[st];
      if (ns < 0 || !viable[(pos + 1) * S + ns]) continue;
      stackTry[pos] = t + 1;
      placement[pos] = isF ? FILLED : EMPTY;
      stackState[pos + 1] = ns;
      stackTry[pos + 1] = 0;
      pos++;
      advanced = true;
      break;
    }
    if (!advanced) pos--;
  }
}

// ---------------------------------------------------------------------------
// Propagation + search. Budgets are work counts (line solves, search nodes),
// so two runs always agree. `budget.n` counts line solves; `nodes.n` counts
// DFS nodes. When either hits zero the search gives up on that puzzle and
// the caller falls back to the propagated partial grid.
// ---------------------------------------------------------------------------
interface Budget {
  n: number;
}
type Status = 'solved' | 'stuck' | 'contradiction';

interface Ctx {
  p: Puzzle;
  w: LineWork;
  budget: Budget;
  lineBuf: Int8Array;
  outBuf: Int8Array;
}

// Propagate to a fixed point starting from the dirty row/col sets. Mutates
// `grid`. Returns 'solved' when no cell is unknown, 'contradiction' when a
// line cannot be satisfied, 'stuck' otherwise (or when the budget runs out).
function propagate(ctx: Ctx, grid: Int8Array, dirtyR: Uint8Array, dirtyC: Uint8Array): Status {
  const { p, w, budget, lineBuf, outBuf } = ctx;
  const { width, height } = p;
  // Work queues with in-queue flags.
  const qR: number[] = [];
  const qC: number[] = [];
  const inR = new Uint8Array(height);
  const inC = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    if (dirtyR[y]) {
      qR.push(y);
      inR[y] = 1;
    }
  }
  for (let x = 0; x < width; x++) {
    if (dirtyC[x]) {
      qC.push(x);
      inC[x] = 1;
    }
  }
  let headR = 0;
  let headC = 0;
  let unknown = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNK) unknown++;
  while (headR < qR.length || headC < qC.length) {
    if (budget.n <= 0) return unknown === 0 ? 'solved' : 'stuck';
    if (headR < qR.length) {
      const y = qR[headR++];
      inR[y] = 0;
      const off = y * width;
      for (let x = 0; x < width; x++) lineBuf[x] = grid[off + x];
      budget.n--;
      const ok = solveLineInto(lineBuf.subarray(0, width), p.rows[y], outBuf.subarray(0, width), w);
      if (!ok) return 'contradiction';
      for (let x = 0; x < width; x++) {
        const v = outBuf[x];
        if (v !== UNK && grid[off + x] === UNK) {
          grid[off + x] = v;
          unknown--;
          if (!inC[x]) {
            inC[x] = 1;
            qC.push(x);
          }
        }
      }
    } else {
      const x = qC[headC++];
      inC[x] = 0;
      for (let y = 0; y < height; y++) lineBuf[y] = grid[y * width + x];
      budget.n--;
      const ok = solveLineInto(lineBuf.subarray(0, height), p.cols[x], outBuf.subarray(0, height), w);
      if (!ok) return 'contradiction';
      for (let y = 0; y < height; y++) {
        const v = outBuf[y];
        if (v !== UNK && grid[y * width + x] === UNK) {
          grid[y * width + x] = v;
          unknown--;
          if (!inR[y]) {
            inR[y] = 1;
            qR.push(y);
          }
        }
      }
    }
  }
  return unknown === 0 ? 'solved' : 'stuck';
}

// The line (row or column) with the fewest unknown cells; returns
// { isRow, idx, unknowns }. -1 unknowns when the grid is complete.
function branchLine(p: Puzzle, grid: Int8Array): { isRow: boolean; idx: number; unknowns: number } {
  const { width, height } = p;
  let best = -1;
  let bestCount = Infinity;
  let bestIsRow = true;
  for (let y = 0; y < height; y++) {
    let n = 0;
    const off = y * width;
    for (let x = 0; x < width; x++) if (grid[off + x] === UNK) n++;
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = y;
      bestIsRow = true;
    }
  }
  for (let x = 0; x < width; x++) {
    let n = 0;
    for (let y = 0; y < height; y++) if (grid[y * width + x] === UNK) n++;
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = x;
      bestIsRow = false;
    }
  }
  return { isRow: bestIsRow, idx: best, unknowns: bestCount === Infinity ? -1 : bestCount };
}

const PLACEMENT_CAP = 96;

function search(
  ctx: Ctx,
  grid: Int8Array,
  nodes: Budget,
  dirtyR: Uint8Array,
  dirtyC: Uint8Array,
): Int8Array | null {
  const { p } = ctx;
  const { width, height } = p;
  const st = propagate(ctx, grid, dirtyR, dirtyC);
  if (st === 'solved') return grid;
  if (st === 'contradiction') return null;
  if (ctx.budget.n <= 0 || nodes.n <= 0) return null;
  nodes.n--;
  const bl = branchLine(p, grid);
  if (bl.unknowns < 0) return grid;
  // Gather the branch line's cells and its crossing urgency order.
  const L = bl.isRow ? width : height;
  const clue = bl.isRow ? p.rows[bl.idx] : p.cols[bl.idx];
  const cells = new Int8Array(L);
  const order = new Uint8Array(L);
  if (bl.isRow) {
    const y = bl.idx;
    for (let x = 0; x < width; x++) {
      cells[x] = grid[y * width + x];
      // Column urgency: fills still owed / rows still open in that column.
      let owed = 0;
      let open = 0;
      for (const v of p.cols[x]) owed += v;
      for (let yy = 0; yy < height; yy++) {
        const c = grid[yy * width + x];
        if (c === FILLED) owed--;
        else if (c === UNK) open++;
      }
      order[x] = open > 0 && owed / open >= 0.5 ? 1 : 0;
    }
  } else {
    const x = bl.idx;
    for (let y = 0; y < height; y++) {
      cells[y] = grid[y * width + x];
      let owed = 0;
      let open = 0;
      for (const v of p.rows[y]) owed += v;
      for (let xx = 0; xx < width; xx++) {
        const c = grid[y * width + xx];
        if (c === FILLED) owed--;
        else if (c === UNK) open++;
      }
      order[y] = open > 0 && owed / open >= 0.5 ? 1 : 0;
    }
  }
  const placements: Int8Array[] = [];
  enumPlacements(cells, clue, order, PLACEMENT_CAP, placements);
  if (placements.length === 0) return null;
  // The child only needs the branched line and its crossings re-solved;
  // propagation marks the rest dirty as it forces cells.
  const childR = new Uint8Array(height);
  const childC = new Uint8Array(width);
  if (bl.isRow) {
    childR[bl.idx] = 1;
    childC.fill(1);
  } else {
    childC[bl.idx] = 1;
    childR.fill(1);
  }
  for (const pl of placements) {
    if (ctx.budget.n <= 0 || nodes.n <= 0) return null;
    const child = grid.slice();
    if (bl.isRow) {
      const off = bl.idx * width;
      for (let x = 0; x < width; x++) child[off + x] = pl[x];
    } else {
      for (let y = 0; y < height; y++) child[y * width + bl.idx] = pl[y];
    }
    const r = search(ctx, child, nodes, childR, childC);
    if (r) return r;
  }
  return null;
}

function solvePuzzle(p: Puzzle): Int8Array {
  const cells = p.width * p.height;
  const maxL = Math.max(p.width, p.height);
  let maxK = 0;
  for (const c of [...p.rows, ...p.cols]) if (c.length > maxK) maxK = c.length;
  // Row-wise engine first (strong on the big loose puzzles), several fixed
  // seeds for diversity; then the placement DFS as a fallback.
  const seeds = [0x9e3779b9, 0x1234567];
  for (const seed of seeds) {
    const solved = solveRowwise(p, seed, { n: 2000 });
    if (solved) return solved;
  }
  // Work budgets scale with puzzle size; the whole set shares one wall, so
  // a single puzzle may not eat everything.
  const budget: Budget = { n: 60000 };
  const nodes: Budget = { n: 800 };
  const ctx: Ctx = {
    p,
    w: makeLineWork(maxL, maxK),
    budget,
    lineBuf: new Int8Array(maxL),
    outBuf: new Int8Array(maxL),
  };
  const grid = new Int8Array(cells);
  const allR = new Uint8Array(p.height).fill(1);
  const allC = new Uint8Array(p.width).fill(1);
  const solved = search(ctx, grid, nodes, allR, allC);
  if (solved) return solved;
  // Budget out or unsolved: propagated partial grid, unknowns as empty
  // (format-valid, scores 0 for this instance, but the set still finishes).
  const partial = grid.slice();
  const ctx2: Ctx = {
    p,
    w: makeLineWork(maxL, maxK),
    budget: { n: 100000 },
    lineBuf: new Int8Array(maxL),
    outBuf: new Int8Array(maxL),
  };
  propagate(ctx2, partial, allR, allC);
  for (let i = 0; i < partial.length; i++) if (partial[i] === UNK) partial[i] = EMPTY;
  return partial;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main(): void {
  const inputRoot = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputRoot = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputRoot).sort();
  for (const id of ids) {
    const text = readFileSync(join(inputRoot, id, 'puzzle.txt'), 'utf8');
    const p = parsePuzzle(text);
    const grid = solvePuzzle(p);
    const lines: string[] = [];
    for (let y = 0; y < p.height; y++) {
      let s = '';
      for (let x = 0; x < p.width; x++) s += grid[y * p.width + x] === FILLED ? '#' : '.';
      lines.push(s);
    }
    mkdirSync(join(outputRoot, id), { recursive: true });
    writeFileSync(join(outputRoot, id, 'solution.txt'), lines.join('\n') + '\n', 'utf8');
  }
}

main();

// ---------------------------------------------------------------------------
// Second engine: row-by-row DFS with column automata. Each column is a small
// automaton over its clue; `viable[y][s]` says state s can still complete in
// rows y..H-1. A row is placed only when every column stays viable, and
// placements are sampled uniformly among the valid ones (backward counts over
// the row automaton), scored by how flexible the next row stays, and tried
// best-first with a one-row lookahead. Restarts with fresh fixed seeds give
// diversity without any clock or randomness from the environment.
// ---------------------------------------------------------------------------
interface ColAuto {
  k: number;
  maxLen: number;
  nStates: number;
  transF: Int32Array;
  transE: Int32Array;
  viable: Uint8Array;
  accept: number;
  accept2: number;
}

function buildColAuto(clue: number[], H: number): ColAuto {
  const k = clue.length;
  const maxLen = k === 0 ? 0 : Math.max(...clue);
  const S = (k + 1) * (maxLen + 1);
  const idx = (b: number, r: number): number => b * (maxLen + 1) + r;
  const transF = new Int32Array(S).fill(-1);
  const transE = new Int32Array(S).fill(-1);
  for (let b = 0; b <= k; b++) {
    for (let r = 0; r <= maxLen; r++) {
      const s = idx(b, r);
      if (b < k) {
        if (r === 0) transF[s] = idx(b, 1);
        else if (r + 1 <= clue[b]) transF[s] = idx(b, r + 1);
      }
      if (r === 0) transE[s] = idx(b, 0);
      else if (r === clue[b]) transE[s] = idx(b + 1, 0);
    }
  }
  const accept = idx(k, 0);
  const accept2 = k >= 1 ? idx(k - 1, clue[k - 1]) : -1;
  const viable = new Uint8Array((H + 1) * S);
  viable[H * S + accept] = 1;
  if (accept2 >= 0) viable[H * S + accept2] = 1;
  for (let y = H - 1; y >= 0; y--) {
    for (let s = 0; s < S; s++) {
      let ok = 0;
      const e = transE[s];
      const f = transF[s];
      if (e >= 0 && viable[(y + 1) * S + e]) ok = 1;
      if (!ok && f >= 0 && viable[(y + 1) * S + f]) ok = 1;
      viable[y * S + s] = ok;
    }
  }
  return { k, maxLen, nStates: S, transF, transE, viable, accept, accept2 };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Advance column state sets by one placed row; null when a column dies.
function advanceSets(
  autos: ColAuto[],
  sets: number[][],
  y: number,
  row: Int8Array,
): number[][] | null {
  const width = autos.length;
  const next: number[][] = new Array(width);
  for (let x = 0; x < width; x++) {
    const auto = autos[x];
    const S = auto.nStates;
    const vBase = (y + 1) * S;
    const list: number[] = [];
    const seen = new Uint8Array(S);
    for (const s of sets[x]) {
      const n = row[x] === FILLED ? auto.transF[s] : auto.transE[s];
      if (n >= 0 && auto.viable[vBase + n] && !seen[n]) {
        seen[n] = 1;
        list.push(n);
      }
    }
    if (list.length === 0) return null;
    next[x] = list;
  }
  return next;
}

// Whether row y has any placement consistent with the column states.
function rowFeasible(p: Puzzle, autos: ColAuto[], sets: number[][], y: number): boolean {
  const { width: W } = p;
  const clue = p.rows[y];
  const k = clue.length;
  const allowF = new Uint8Array(W);
  const allowE = new Uint8Array(W);
  for (let x = 0; x < W; x++) {
    const auto = autos[x];
    const S = auto.nStates;
    const vBase = (y + 1) * S;
    for (const s of sets[x]) {
      const nf = auto.transF[s];
      if (nf >= 0 && auto.viable[vBase + nf]) allowF[x] = 1;
      const ne = auto.transE[s];
      if (ne >= 0 && auto.viable[vBase + ne]) allowE[x] = 1;
    }
  }
  const WW = W + 1;
  const f = new Uint8Array((k + 1) * WW);
  f[0] = 1;
  for (let i = 1; i <= W; i++) f[i] = allowE[i - 1] && f[i - 1] ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    const row = b * WW;
    const prev = (b - 1) * WW;
    for (let i = 1; i <= W; i++) {
      let ok = 0;
      if (allowE[i - 1] && f[row + i - 1]) ok = 1;
      const s = i - len;
      if (!ok && s >= 0) {
        let allF = true;
        for (let x = s; x < i; x++) {
          if (!allowF[x]) {
            allF = false;
            break;
          }
        }
        if (allF) {
          if (b === 1) {
            if (f[s]) ok = 1;
          } else if (s >= 1 && allowE[s - 1] && f[prev + s - 1]) {
            ok = 1;
          }
        }
      }
      f[row + i] = ok;
    }
  }
  return f[k * WW + W] === 1;
}

// Sample up to `count` distinct placements for row y, uniformly among the
// valid ones, each scored by next-row flexibility. Returns [] when no
// placement is feasible.
function sampleRowPlacements(
  p: Puzzle,
  autos: ColAuto[],
  sets: number[][],
  y: number,
  count: number,
  rng: () => number,
): { row: Int8Array; score: number }[] {
  const { width: W, height: H } = p;
  const clue = p.rows[y];
  const k = clue.length;
  const L = k === 0 ? 0 : Math.max(...clue);
  const S = (k + 1) * (L + 1);
  const idx = (b: number, r: number): number => b * (L + 1) + r;
  // Row automaton transitions: tr[state*2 + v], v 0 = FILLED, 1 = EMPTY.
  const tr = new Int32Array(S * 2).fill(-1);
  for (let b = 0; b <= k; b++) {
    for (let r = 0; r <= L; r++) {
      const s = idx(b, r);
      if (b < k) {
        if (r === 0) tr[s * 2 + 0] = idx(b, 1);
        else if (r + 1 <= clue[b]) tr[s * 2 + 0] = idx(b, r + 1);
      }
      if (r === 0) tr[s * 2 + 1] = idx(b, 0);
      else if (b < k && r === clue[b]) tr[s * 2 + 1] = idx(b + 1, 0);
    }
  }
  // Allowed values per column, as a 2-bit mask (bit 0 = FILLED, bit 1 = EMPTY).
  const allow = new Uint8Array(W);
  for (let x = 0; x < W; x++) {
    const auto = autos[x];
    const AS = auto.nStates;
    let mask = 0;
    for (const s of sets[x]) {
      const nf = auto.transF[s];
      if (nf >= 0 && auto.viable[(y + 1) * AS + nf]) mask |= 1;
      const ne = auto.transE[s];
      if (ne >= 0 && auto.viable[(y + 1) * AS + ne]) mask |= 2;
    }
    allow[x] = mask;
    if (mask === 0) return [];
  }
  const accept = new Set<number>();
  accept.add(idx(k, 0));
  if (k >= 1) accept.add(idx(k - 1, clue[k - 1]));
  const CAP = 1e15;
  const cntB = new Float64Array((W + 1) * S);
  for (const a of accept) cntB[W * S + a] = 1;
  for (let i = W - 1; i >= 0; i--) {
    const base = i * S;
    const next = (i + 1) * S;
    for (let s = 0; s < S; s++) {
      let total = 0;
      for (let v = 0; v < 2; v++) {
        if (!(allow[i] & (1 << v))) continue;
        const ns = tr[s * 2 + v];
        if (ns < 0) continue;
        total += cntB[next + ns];
        if (total >= CAP) total = CAP;
      }
      cntB[base + s] = total;
    }
  }
  if (cntB[0] <= 0) return [];
  const out: { row: Int8Array; score: number }[] = [];
  const seen = new Set<string>();
  for (let n = 0; n < count; n++) {
    const row = new Int8Array(W);
    let s = 0;
    let ok = true;
    for (let i = 0; i < W; i++) {
      const base = (i + 1) * S;
      let total = 0;
      const opts: { v: number; w: number; ns: number }[] = [];
      for (let v = 0; v < 2; v++) {
        if (!(allow[i] & (1 << v))) continue;
        const ns = tr[s * 2 + v];
        if (ns < 0) continue;
        const wgt = cntB[base + ns];
        if (wgt > 0) {
          opts.push({ v, w: wgt, ns });
          total += wgt;
        }
      }
      if (opts.length === 0 || total <= 0) {
        ok = false;
        break;
      }
      let r = rng() * total;
      let chosen = opts[opts.length - 1];
      for (const o of opts) {
        r -= o.w;
        if (r <= 0) {
          chosen = o;
          break;
        }
      }
      row[i] = chosen.v === 0 ? FILLED : EMPTY;
      s = chosen.ns;
    }
    if (!ok) break;
    const key = row.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    // Score: how many columns keep both values possible in the next row.
    let score = 0;
    if (y + 1 < H) {
      const next = advanceSets(autos, sets, y, row);
      if (!next) continue;
      for (let x = 0; x < W; x++) {
        const auto = autos[x];
        const AS = auto.nStates;
        let flex = 0;
        for (const st of next[x]) {
          const nf = auto.transF[st];
          if (nf >= 0 && auto.viable[(y + 2) * AS + nf]) flex++;
          const ne = auto.transE[st];
          if (ne >= 0 && auto.viable[(y + 2) * AS + ne]) flex++;
          if (flex >= 2) break;
        }
        score += flex;
      }
    }
    out.push({ row, score });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

function solveRowwise(p: Puzzle, seed: number, nodeBudget: Budget): Int8Array | null {
  const { width, height } = p;
  const autos = p.cols.map((c) => buildColAuto(c, height));
  const grid = new Int8Array(width * height);
  let curSets: number[][] = autos.map(() => [0]);
  const rng = mulberry32(seed);

  const dfs = (y: number): Int8Array | null => {
    if (y === height) {
      for (let x = 0; x < width; x++) {
        const auto = autos[x];
        const ok = curSets[x].some((s) => s === auto.accept || s === auto.accept2);
        if (!ok) return null;
      }
      return grid;
    }
    if (nodeBudget.n <= 0) return null;
    nodeBudget.n--;
    const cands = sampleRowPlacements(p, autos, curSets, y, 24, rng);
    if (cands.length === 0) return null;
    const savedSets = curSets;
    for (const { row } of cands) {
      const next = advanceSets(autos, curSets, y, row);
      if (!next) continue;
      if (y + 1 < height && !rowFeasible(p, autos, next, y + 1)) continue;
      const off = y * width;
      for (let x = 0; x < width; x++) grid[off + x] = row[x];
      curSets = next;
      const r = dfs(y + 1);
      if (r) return r;
      curSets = savedSets;
    }
    return null;
  };
  return dfs(0);
}

// ---------------------------------------------------------------------------
// Third engine: beam search over rows. The column automaton is deterministic
// given the placed cells, so after y rows each column is in exactly ONE
// state; the whole future depends only on that state vector. The beam keeps
// the healthiest distinct state vectors (deduplicated by the vector itself),
// each step sampling placements uniformly among the valid ones for that row
// and scoring them by next-row flexibility. Deterministic: fixed-seed PRNG,
// fixed beam width, no clock.
// ---------------------------------------------------------------------------
interface BeamState {
  states: Int32Array;
  grid: Int8Array;
  score: number;
}

function advanceStates(autos: ColAuto[], states: Int32Array, y: number, row: Int8Array): Int32Array | null {
  const width = autos.length;
  const next = new Int32Array(width);
  for (let x = 0; x < width; x++) {
    const auto = autos[x];
    const S = auto.nStates;
    const n = row[x] === FILLED ? auto.transF[states[x]] : auto.transE[states[x]];
    if (n < 0 || !auto.viable[(y + 1) * S + n]) return null;
    next[x] = n;
  }
  return next;
}

function solveBeam(
  p: Puzzle,
  beamWidth: number,
  samplesPerState: number,
  seed: number,
): Int8Array | null {
  const { width, height } = p;
  const autos = p.cols.map((c) => buildColAuto(c, height));
  const rng = mulberry32(seed);
  let beam: BeamState[] = [{ states: new Int32Array(width), grid: new Int8Array(width * height), score: 0 }];
  for (let y = 0; y < height; y++) {
    const nextMap = new Map<string, BeamState>();
    for (const st of beam) {
      const sets: number[][] = new Array(width);
      for (let x = 0; x < width; x++) sets[x] = [st.states[x]];
      const cands = sampleRowPlacements(p, autos, sets, y, samplesPerState, rng);
      for (const { row, score } of cands) {
        const ns = advanceStates(autos, st.states, y, row);
        if (!ns) continue;
        const key = ns.join(',');
        const g = st.grid.slice();
        g.set(row, y * width);
        const ex = nextMap.get(key);
        if (!ex || score > ex.score) nextMap.set(key, { states: ns, grid: g, score });
      }
    }
    if (nextMap.size === 0) return null;
    const arr = [...nextMap.values()];
    arr.sort((a, b) => b.score - a.score || (a.states.join(',') < b.states.join(',') ? -1 : 1));
    beam = arr.slice(0, beamWidth);
  }
  return beam.length > 0 ? beam[0].grid : null;
}
