'use strict';
/* g-world.js — collision (Y-rotated boxes), navigation flow fields, particles. Maps live in g-maps.js. */
(function () {
  const cols = G.colliders = [];
  G.addCollider = function (x, z, w, d, y0, y1, ry, mat) {
    ry = ry || 0;
    const c = { x, z, hw: w / 2, hd: d / 2, y0, y1, c: Math.cos(ry), s: Math.sin(ry), mat: mat || 'conc', r: Math.hypot(w, d) / 2 };
    cols.push(c); return c;
  };

  /* ---------------------------------------------------------------- terrain
     An optional height field (the flat maps leave it off and the ground is y = 0 everywhere). A square grid of heights read bilinearly;
     water: the surface level of rivers, deeper than about 0.75 m under it is impassable on foot and on wheels. */
  const TR = G.terrain = { on: false, x0: 0, z0: 0, cell: 1, n: 0, h: null, water: -1e9, waterAt: null, cmax: null };
  G.setTerrain = function (o) { TR.on = true; TR.x0 = o.x0; TR.z0 = o.z0; TR.cell = o.cell; TR.n = o.n; TR.h = o.h; TR.water = o.water == null ? -1e9 : o.water; TR.waterAt = o.waterAt || null; };
  G.clearTerrain = function () { TR.on = false; TR.h = null; TR.cmax = null; TR.water = -1e9; TR.waterAt = null; };
  G.waterAt = (x, z) => TR.waterAt ? TR.waterAt(x, z) : TR.water;          // the water surface over (x, z), or far below the ground where there is none
  const hAt = G.hAt = function (x, z) {
    if (!TR.on) return 0;
    const n = TR.n, m = n - 1.001;
    let fx = (x - TR.x0) / TR.cell, fz = (z - TR.z0) / TR.cell; fx = fx < 0 ? 0 : fx > m ? m : fx; fz = fz < 0 ? 0 : fz > m ? m : fz;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i, h = TR.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n] * (1 - u) + h[k + n + 1] * u) * v;
  };
  /* surface normal (out.x, out.y, out.z) and the slope (rise over run) at (x, z) */
  G.hNorm = function (x, z, out) {
    const e = .6, gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
    if (out) { out.x = -gx / l; out.y = 1 / l; out.z = -gz / l; }
    return Math.hypot(gx, gz);
  };
  G.deep = (x, z) => TR.on && hAt(x, z) < G.waterAt(x, z) - .75;          // river too deep to wade
  /* first t in [t0, t1] where the ray is at or under the terrain, else -1: 0.9 m steps, then halving */
  function rayTerrain(ox, oy, oz, dx, dy, dz, t0, t1) {
    if (oy + dy * t0 <= hAt(ox + dx * t0, oz + dz * t0)) return t0;
    let tp = t0;
    for (let t = Math.min(t1, t0 + .9); ; t = Math.min(t1, t + .9)) {
      if (oy + dy * t <= hAt(ox + dx * t, oz + dz * t)) {
        let a = tp, b = t; for (let k = 0; k < 7; k++) { const q = (a + b) * .5; if (oy + dy * q <= hAt(ox + dx * q, oz + dz * q)) b = q; else a = q; }
        return b;
      }
      if (t >= t1) return -1;
      tp = t;
    }
  }

  /* Broadphase: every collider is listed in the 8 m cells its bounding circle touches.
     Rays walk the cells they cross (DDA), point queries look at one or a few cells. Built by G.nav.build(). */
  const CG = { cell: 8, n: 0, half: 0, cells: [], stamp: 1 };
  G.buildColliderGrid = function (half) {
    CG.half = half + 8; CG.n = Math.ceil(CG.half * 2 / CG.cell); CG.cells = new Array(CG.n * CG.n);
    for (let i = 0; i < CG.cells.length; i++) CG.cells[i] = [];
    if (TR.on) {          // the highest terrain in each cell, so a ray only steps through the cells where it could touch the ground
      const N = CG.n, cs = CG.cell, cm = TR.cmax = new Float32Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let mx = -1e9; const x0 = i * cs - CG.half, z0 = j * cs - CG.half;
        for (let b = -1; b <= cs + 1; b += 1) for (let a = -1; a <= cs + 1; a += 1) { const h = hAt(x0 + a, z0 + b); if (h > mx) mx = h; }
        cm[j * N + i] = mx + .05;
      }
    }
    for (const c of cols) {
      c.mark = 0;
      const i0 = Math.max(0, Math.floor((c.x - c.r + CG.half) / CG.cell)), i1 = Math.min(CG.n - 1, Math.floor((c.x + c.r + CG.half) / CG.cell));
      const j0 = Math.max(0, Math.floor((c.z - c.r + CG.half) / CG.cell)), j1 = Math.min(CG.n - 1, Math.floor((c.z + c.r + CG.half) / CG.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) CG.cells[j * CG.n + i].push(c);
    }
  };
  /* colliders near (x,z) within r, each once; returns a shared array */
  const near = [];
  function query(x, z, r) {
    near.length = 0; const st = ++CG.stamp, N = CG.n, cs = CG.cell, H = CG.half;
    if (!N) { for (const c of cols) near.push(c); return near; }
    const i0 = Math.max(0, Math.floor((x - r + H) / cs)), i1 = Math.min(N - 1, Math.floor((x + r + H) / cs));
    const j0 = Math.max(0, Math.floor((z - r + H) / cs)), j1 = Math.min(N - 1, Math.floor((z + r + H) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const L = CG.cells[j * N + i]; for (let k = 0; k < L.length; k++) { const c = L[k]; if (c.mark !== st) { c.mark = st; near.push(c); } } }
    return near;
  }
  G.queryColliders = query;
  /* take a collider out of the world (a prop a vehicle just flattened): off the list and out of every grid cell it was filed in */
  G.removeCollider = function (c) {
    const k = cols.indexOf(c); if (k < 0) return; cols.splice(k, 1);
    if (!CG.n) return;
    const i0 = Math.max(0, Math.floor((c.x - c.r + CG.half) / CG.cell)), i1 = Math.min(CG.n - 1, Math.floor((c.x + c.r + CG.half) / CG.cell));
    const j0 = Math.max(0, Math.floor((c.z - c.r + CG.half) / CG.cell)), j1 = Math.min(CG.n - 1, Math.floor((c.z + c.r + CG.half) / CG.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const L = CG.cells[j * CG.n + i], q = L.indexOf(c); if (q >= 0) L.splice(q, 1); }
  };

  /* Ray against ground + colliders. Returns a shared hit record {t,nx,ny,nz,mat} or null. */
  const hit = { t: 0, nx: 0, ny: 1, nz: 0, mat: 'ground' }, tn = { x: 0, y: 1, z: 0 };
  let best = 0, bc = null, bax = 0, bsg = 0;
  function rayCol(c, ox, oy, oz, dx, dy, dz) {
    const px = ox - c.x, pz = oz - c.z, rr = best + c.r;
    if (px * px + pz * pz > rr * rr) return;
    if ((oy < c.y0 && dy <= 0) || (oy > c.y1 && dy >= 0)) return;
    const lx = px * c.c - pz * c.s, lz = px * c.s + pz * c.c, ldx = dx * c.c - dz * c.s, ldz = dx * c.s + dz * c.c;
    let t0 = 0, t1 = best, ax = -1, sg = 0, a, b, s, q;
    if (ldx > 1e-9 || ldx < -1e-9) { a = (-c.hw - lx) / ldx; b = (c.hw - lx) / ldx; s = -1; if (a > b) { q = a; a = b; b = q; s = 1; } if (a > t0) { t0 = a; ax = 0; sg = s; } if (b < t1) t1 = b; if (t0 > t1) return; }
    else if (lx < -c.hw || lx > c.hw) return;
    if (dy > 1e-9 || dy < -1e-9) { a = (c.y0 - oy) / dy; b = (c.y1 - oy) / dy; s = -1; if (a > b) { q = a; a = b; b = q; s = 1; } if (a > t0) { t0 = a; ax = 1; sg = s; } if (b < t1) t1 = b; if (t0 > t1) return; }
    else if (oy < c.y0 || oy > c.y1) return;
    if (ldz > 1e-9 || ldz < -1e-9) { a = (-c.hd - lz) / ldz; b = (c.hd - lz) / ldz; s = -1; if (a > b) { q = a; a = b; b = q; s = 1; } if (a > t0) { t0 = a; ax = 2; sg = s; } if (b < t1) t1 = b; if (t0 > t1) return; }
    else if (lz < -c.hd || lz > c.hd) return;
    if (ax < 0) return;
    best = t0; bc = c; bax = ax; bsg = sg;
  }
  G.rayWorld = function (ox, oy, oz, dx, dy, dz, maxT) {
    best = maxT; bc = null; let ground = false;
    const terr = TR.on && TR.cmax;
    if (!terr && dy < -1e-6) { const t = -oy / dy; if (t >= 0 && t < best) { best = t; ground = true; } }
    const N = CG.n, cs = CG.cell, H = CG.half, st = ++CG.stamp;
    if (!N) { for (let i = 0; i < cols.length; i++) rayCol(cols[i], ox, oy, oz, dx, dy, dz); }
    else {
      let cx = Math.floor((ox + H) / cs), cz = Math.floor((oz + H) / cs);
      const ax = Math.abs(dx) > 1e-9, az = Math.abs(dz) > 1e-9, sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
      const tdx = ax ? cs / Math.abs(dx) : 1e30, tdz = az ? cs / Math.abs(dz) : 1e30;
      let tmx = ax ? ((cx + (dx > 0 ? 1 : 0)) * cs - H - ox) / dx : 1e30, tmz = az ? ((cz + (dz > 0 ? 1 : 0)) * cs - H - oz) / dz : 1e30, tin = 0, guard = N * 2 + 4;
      while (tin <= best && guard-- > 0) {
        if (cx >= 0 && cz >= 0 && cx < N && cz < N) {
          const L = CG.cells[cz * N + cx];
          for (let k = 0; k < L.length; k++) { const c = L[k]; if (c.mark === st) continue; c.mark = st; rayCol(c, ox, oy, oz, dx, dy, dz); }
          if (terr) {          // the ground inside this cell, only if the ray dips under the cell's highest point
            const te = Math.min(tmx, tmz, best);
            if (te > tin && Math.min(oy + dy * tin, oy + dy * te) <= TR.cmax[cz * N + cx]) { const tt = rayTerrain(ox, oy, oz, dx, dy, dz, tin, te); if (tt >= 0 && tt < best) { best = tt; bc = null; ground = true; } }
          }
        } else if ((cx < 0 && sx < 0) || (cz < 0 && sz < 0) || (cx >= N && sx > 0) || (cz >= N && sz > 0)) break;
        if (tmx < tmz) { tin = tmx; tmx += tdx; cx += sx; } else { tin = tmz; tmz += tdz; cz += sz; }
      }
    }
    if (!bc && !ground) return null;
    hit.t = best;
    if (!bc && terr) { const n = tn; G.hNorm(ox + dx * best, oz + dz * best, n); hit.nx = n.x; hit.ny = n.y; hit.nz = n.z; hit.mat = 'ground'; }
    else if (!bc) { hit.nx = 0; hit.ny = 1; hit.nz = 0; hit.mat = 'ground'; }
    else {
      hit.mat = bc.mat;
      if (bax === 1) { hit.nx = 0; hit.ny = bsg; hit.nz = 0; }
      else if (bax === 0) { hit.nx = bsg * bc.c; hit.ny = 0; hit.nz = -bsg * bc.s; }
      else { hit.nx = bsg * bc.s; hit.ny = 0; hit.nz = bsg * bc.c; }
    }
    return hit;
  };
  /* Axis-aligned box ray test, returns entry t or -1. */
  G.rayBox = function (ox, oy, oz, dx, dy, dz, x0, x1, y0, y1, z0, z1) {
    let t0 = 0, t1 = 1e9, a, b, q;
    if (dx > 1e-9 || dx < -1e-9) { a = (x0 - ox) / dx; b = (x1 - ox) / dx; if (a > b) { q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1; } else if (ox < x0 || ox > x1) return -1;
    if (dy > 1e-9 || dy < -1e-9) { a = (y0 - oy) / dy; b = (y1 - oy) / dy; if (a > b) { q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1; } else if (oy < y0 || oy > y1) return -1;
    if (dz > 1e-9 || dz < -1e-9) { a = (z0 - oz) / dz; b = (z1 - oz) / dz; if (a > b) { q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1; } else if (oz < z0 || oz > z1) return -1;
    return t0;
  };
  /* Push a vertical cylinder (p = feet) out of every collider that overlaps its body above step height. */
  G.collide = function (p, rad, h) {
    const y0 = p.y + 0.5, y1 = p.y + h, L = query(p.x, p.z, rad + .1);
    for (let i = 0; i < L.length; i++) {
      const c = L[i]; if (c.y1 <= y0 || c.y0 >= y1) continue;
      const px = p.x - c.x, pz = p.z - c.z, rr = c.r + rad; if (px * px + pz * pz > rr * rr) continue;
      let lx = px * c.c - pz * c.s, lz = px * c.s + pz * c.c;
      const cx = lx < -c.hw ? -c.hw : lx > c.hw ? c.hw : lx, cz = lz < -c.hd ? -c.hd : lz > c.hd ? c.hd : lz;
      const ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez;
      if (d2 >= rad * rad) continue;
      if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (rad - d) / d; lx += ex * k; lz += ez * k; }
      else {
        const a = c.hw - lx, b = lx + c.hw, e = c.hd - lz, f = lz + c.hd, m = Math.min(a, b, e, f);
        if (m === a) lx = c.hw + rad; else if (m === b) lx = -c.hw - rad; else if (m === e) lz = c.hd + rad; else lz = -c.hd - rad;
      }
      p.x = c.x + lx * c.c + lz * c.s; p.z = c.z - lx * c.s + lz * c.c;
    }
  };
  /* Highest walkable top under (x,z) that the body at height y can step onto. */
  G.groundAt = function (x, z, y) {
    let g = TR.on ? hAt(x, z) : 0; const L = query(x, z, .3);
    for (let i = 0; i < L.length; i++) {
      const c = L[i]; if (c.y1 <= g || c.y1 > y + 0.55) continue;
      const px = x - c.x, pz = z - c.z; if (px * px + pz * pz > (c.r + .2) * (c.r + .2)) continue;
      const lx = px * c.c - pz * c.s, lz = px * c.s + pz * c.c;
      if (lx >= -c.hw - .1 && lx <= c.hw + .1 && lz >= -c.hd - .1 && lz <= c.hd + .1) g = c.y1;
    }
    return g;
  };

  /* ---------------------------------------------------------------- navigation: BFS flow field toward the player */
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  G.nav = {
    N: 88, cell: 1.5, half: 66, blocked: null, wide: null, dist: null, q: null,
    /* Grid size for a map whose perimeter wall sits at +-lim. */
    resize(lim) { this.N = Math.ceil((lim * 2 + 5) / this.cell / 2) * 2; this.half = this.N * this.cell / 2; },
    /* blocked: where a person cannot stand. wide: the same obstacles grown by a vehicle's half-width. */
    build() {
      const N = this.N, cell = this.cell, half = this.half;
      this.blocked = new Uint8Array(N * N); this.wide = new Uint8Array(N * N); this.dist = new Int16Array(N * N); this.q = new Int32Array(N * N);
      /* A cell is blocked when its centre lies inside the obstacle grown by pad. Each axis is grown to at least a cell wide,
         so a thin thing (a sandbag row, a 0.4 m wall, a lamp post) always covers a row of cell centres and never slips between them. */
      const mn = cell * .5 + .04;
      const mark = (arr, c, pad) => {
        const ex = Math.max(c.hw + pad, mn), ez = Math.max(c.hd + pad, mn), e = Math.hypot(ex, ez) + .2;
        const i0 = Math.max(0, Math.floor((c.x - e + half) / cell)), i1 = Math.min(N - 1, Math.floor((c.x + e + half) / cell));
        const j0 = Math.max(0, Math.floor((c.z - e + half) / cell)), j1 = Math.min(N - 1, Math.floor((c.z + e + half) / cell));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const px = (i + .5) * cell - half - c.x, pz = (j + .5) * cell - half - c.z;
          const lx = px * c.c - pz * c.s, lz = px * c.s + pz * c.c;
          if (Math.abs(lx) < ex && Math.abs(lz) < ez) arr[j * N + i] = 1;
        }
      };
      const walk = TR.on ? new Uint8Array(N * N) : null, decks = cols.filter(c => c.walk);
      const onDeck = c => decks.find(d => { const px = c.x - d.x, pz = c.z - d.z, lx = px * d.c - pz * d.s, lz = px * d.s + pz * d.c; return Math.abs(lx) < d.hw + .6 && Math.abs(lz) < d.hd + .6; });
      for (const c of cols) {
        const dk = decks.length && !c.walk ? onDeck(c) : null;
        if (dk && c.y1 <= dk.y1 + .05) continue;          // a pier under a deck is no obstacle to anyone on it
        const b = dk ? dk.y1 : TR.on ? hAt(c.x, c.z) : 0;          // heights count from the ground under the obstacle (or the deck it stands on: a railing)
        if (c.walk && walk) { mark(walk, c, -.3); continue; }          // a bridge deck: walkable even over deep water
        if (c.y0 - b > 1.65 || c.y1 - b <= 0.5) continue; mark(this.blocked, c, .42); mark(this.wide, c, 2.5);
      }
      if (TR.on) {          // ground too steep to climb (people: 45°, vehicles: about 30° and a margin), and water too deep to wade
        const tw = new Uint8Array(N * N);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
          const k = j * N + i; if (walk[k]) continue;
          const x = (i + .5) * cell - half, z = (j + .5) * cell - half, s = G.hNorm(x, z), dp = G.deep(x, z);
          if (dp || s > 1.0) this.blocked[k] = 1;
          if (dp || s > .58) tw[k] = 1;
        }
        for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; if (tw[k] || tw[k - 1] || tw[k + 1] || tw[k - N] || tw[k + N]) this.wide[k] = 1; }
      }
      this.main = this.largest(this.blocked); this.wideMain = this.largest(this.wide);
      G.buildColliderGrid(half);
    },
    /* the biggest connected open area (so a goal is never snapped into a closed yard or a building's interior) */
    largest(bl) {
      const N = this.N, seen = new Uint8Array(N * N), q = this.q; let bestS = -1, bestN = 0;
      const fill = (s, mark) => { let h = 0, t = 0; q[t++] = s; mark[s] = 1;
        while (h < t) { const k = q[h++], i = k % N; const nb = [i > 0 ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N];
          for (const k2 of nb) if (k2 >= 0 && k2 < N * N && !bl[k2] && !mark[k2]) { mark[k2] = 1; q[t++] = k2; } }
        return t; };
      for (let k = 0; k < N * N; k++) if (!bl[k] && !seen[k]) { const n = fill(k, seen); if (n > bestN) { bestN = n; bestS = k; } }
      const main = new Uint8Array(N * N); if (bestS >= 0) fill(bestS, main); return main;
    },
    idx(x, z) {
      const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
      return (i < 0 || j < 0 || i >= this.N || j >= this.N) ? -1 : j * this.N + i;
    },
    newField() { return new Int16Array(this.N * this.N); },
    compute(px, pz, field, wide) {
      const N = this.N, bl = wide ? this.wide : this.blocked, dist = field || this.dist, q = this.q;
      dist.fill(-1);
      let s = this.idx(px, pz); if (s < 0) return;
      const main = wide ? this.wideMain : this.main;
      if (bl[s] || (main && !main[s])) {
        const si = s % N, sj = (s - si) / N; let f = -1;
        for (let r = 1; r < 24 && f < 0; r++) for (let dj = -r; dj <= r && f < 0; dj++) for (let di = -r; di <= r; di++) {
          const i = si + di, j = sj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue;
          const k = j * N + i; if (!bl[k] && (!main || main[k])) { f = k; break; }
        }
        if (f < 0) return; s = f;
      }
      let h = 0, t = 0; q[t++] = s; dist[s] = 0;
      while (h < t) {
        const k = q[h++], i = k % N, j = (k - i) / N, d = dist[k] + 1;
        if (i > 0 && !bl[k - 1] && dist[k - 1] < 0) { dist[k - 1] = d; q[t++] = k - 1; }
        if (i < N - 1 && !bl[k + 1] && dist[k + 1] < 0) { dist[k + 1] = d; q[t++] = k + 1; }
        if (j > 0 && !bl[k - N] && dist[k - N] < 0) { dist[k - N] = d; q[t++] = k - N; }
        if (j < N - 1 && !bl[k + N] && dist[k + N] < 0) { dist[k + N] = d; q[t++] = k + N; }
      }
    },
    /* Unit direction to walk from (x,z); false when already at the goal cell or unreachable. */
    dirAt(x, z, out, field, wide) {
      const N = this.N, cell = this.cell, half = this.half, bl = wide ? this.wide : this.blocked, dist = field || this.dist;
      const i = Math.floor((x + half) / cell), j = Math.floor((z + half) / cell);
      if (i < 0 || j < 0 || i >= N || j >= N) return false;
      const k = j * N + i; let bd = (bl[k] || dist[k] < 0) ? 32767 : dist[k], bi = -1, bj = -1;
      for (let n = 0; n < 8; n++) {
        const ni = i + NB[n][0], nj = j + NB[n][1]; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const k2 = nj * N + ni; if (bl[k2] || dist[k2] < 0) continue;
        if (n > 3 && (bl[j * N + ni] || bl[nj * N + i])) continue;
        if (dist[k2] < bd) { bd = dist[k2]; bi = ni; bj = nj; }
      }
      if (bi < 0 && bd === 32767) {          // standing in a blocked or unreached cell: head for the nearest usable one
        let br = 1e9;
        for (let r = 2; r <= 5 && bi < 0; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const k2 = nj * N + ni; if (bl[k2] || dist[k2] < 0) continue;
          const sc = dist[k2] + (di * di + dj * dj) * .5; if (sc < br) { br = sc; bi = ni; bj = nj; }
        }
      }
      if (bi < 0) return false;
      const tx = (bi + .5) * cell - half - x, tz = (bj + .5) * cell - half - z, l = Math.hypot(tx, tz) || 1;
      out.x = tx / l; out.z = tz / l; return true;
    }
  };

  /* ---------------------------------------------------------------- particles, tracers, decals, flash lights */
  G.fx = (function () {
    let scene; const live = [], free = {}, tracers = [], tfree = [], decals = [], scorches = [], lights = [];
    let count = 0, di = 0, si = 0; const MAX = 760, Z = new THREE.Vector3(0, 0, 1), tv = new THREE.Vector3();
    const KINDS = { smoke: [0, 1], add: [1, 1], farsmoke: [0, 0], faradd: [1, 0] };
    function init(sc) {
      scene = sc;
      const tg = new THREE.BoxGeometry(1, 1, 1);
      for (let i = 0; i < 48; i++) { const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.visible = false; scene.add(m); tfree.push(m); }
      const dg = new THREE.PlaneGeometry(.2, .2), dm = new THREE.MeshStandardMaterial({ map: G.tex.hole, roughness: .9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      for (let i = 0; i < 80; i++) { const m = new THREE.Mesh(dg, dm); m.visible = false; scene.add(m); decals.push(m); }
      const sg = new THREE.CircleGeometry(1, 20), sm = new THREE.MeshStandardMaterial({ map: G.tex.crater, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
      for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(sg, sm); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); scorches.push(m); }
      for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffc070, 0, i ? 30 : 14, 1); scene.add(l); lights.push({ l, t: 0, d: 1, i: 0 }); }
    }
    function get(kind) {
      const f = free[kind] || (free[kind] = []); let s = f.pop();
      if (!s) {
        if (count >= MAX) return null; count++;
        const K = KINDS[kind];
        s = new THREE.Sprite(new THREE.SpriteMaterial({ map: K[0] ? G.tex.soft : G.tex.smoke, transparent: true, depthWrite: false, blending: K[0] ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !!K[1] }));
        s.userData.kind = kind; scene.add(s);
      }
      s.visible = true; return s;
    }
    function spawn(o) {
      const s = get(o.kind || 'smoke'); if (!s) return;
      s.position.set(o.x, o.y, o.z); s.material.color.setHex(o.color == null ? 0xffffff : o.color).convertSRGBToLinear(); s.material.rotation = Math.random() * 6.283;
      const p = { s, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: 0, max: o.life || 1, s0: o.s0 || 1, s1: o.s1 == null ? (o.s0 || 1) : o.s1, a: o.a == null ? 1 : o.a, grav: o.grav || 0, drag: o.drag || 0, fin: o.fin || 0 };
      s.scale.set(p.s0, p.s0, 1); s.material.opacity = p.fin ? 0 : p.a; live.push(p);
    }
    function tracer(ox, oy, oz, dx, dy, dz, dist, color) {
      if (dist < 5) return; const m = tfree.pop(); if (!m) return;
      m.material.color.setHex(color || 0xffe2a0); m.visible = true; m.quaternion.setFromUnitVectors(Z, tv.set(dx, dy, dz));
      const len = Math.min(9, dist * .45); m.scale.set(.035, .035, len);
      tracers.push({ m, ox, oy, oz, dx, dy, dz, dist, pos: len * .5 + 1, len });
    }
    function decal(x, y, z, nx, ny, nz) {
      const m = decals[di]; di = (di + 1) % decals.length;
      m.position.set(x + nx * .012, y + ny * .012, z + nz * .012); m.lookAt(x + nx, y + ny, z + nz); m.rotateZ(Math.random() * 6.283);
      const s = .7 + Math.random() * .7; m.scale.set(s, s, 1); m.visible = true;
    }
    const sn = { x: 0, y: 1, z: 0 };
    function scorch(x, z, r) {
      const m = scorches[si]; si = (si + 1) % scorches.length; m.scale.set(r, r, 1); m.visible = true;
      if (G.terrain.on) { G.hNorm(x, z, sn); m.position.set(x, G.hAt(x, z) + .06, z); m.quaternion.setFromUnitVectors(Z, tv.set(sn.x, sn.y, sn.z)); m.rotateZ(Math.random() * 6.283); }
      else { m.rotation.set(-Math.PI / 2, 0, Math.random() * 6.283); m.position.set(x, .045, z); }
    }
    /* physical light units, but these two fall off with 1 / d instead of 1 / d²: a true point light a metre from a wall or a low ceiling
       burns it to white. The muzzle light (14 m reach) and the blast light (30 m) are scaled to match the old look 1–5 m away. */
    function light(i, x, y, z, intensity, dur, color) { const L = lights[i]; L.l.position.set(x, y, z); L.l.color.setHex(color || 0xffc070); L.i = intensity * (i ? 8 : 3.8); L.t = dur; L.d = dur; L.l.intensity = L.i; }
    function update(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]; p.life += dt; const k = p.life / p.max;
        if (k >= 1) { p.s.visible = false; free[p.s.userData.kind].push(p.s); live[i] = live[live.length - 1]; live.pop(); continue; }
        const s = p.s; s.position.x += p.vx * dt; s.position.y += p.vy * dt; s.position.z += p.vz * dt;
        if (p.grav) p.vy -= p.grav * dt;
        if (p.drag) { const d = Math.max(0, 1 - p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; }
        const e = 1 - (1 - k) * (1 - k), sc = p.s0 + (p.s1 - p.s0) * e; s.scale.set(sc, sc, 1);
        s.material.opacity = p.a * (p.fin && k < p.fin ? k / p.fin : Math.pow(1 - (k - p.fin) / (1 - p.fin), 1.3));
      }
      for (let i = tracers.length - 1; i >= 0; i--) {
        const t = tracers[i]; t.pos += 330 * dt;
        if (t.pos - t.len * .5 >= t.dist) { t.m.visible = false; tfree.push(t.m); tracers[i] = tracers[tracers.length - 1]; tracers.pop(); continue; }
        const c = Math.min(t.pos, t.dist - t.len * .5); t.m.position.set(t.ox + t.dx * c, t.oy + t.dy * c, t.oz + t.dz * c);
      }
      for (const L of lights) if (L.t > 0) { L.t -= dt; L.l.intensity = L.t > 0 ? L.i * (L.t / L.d) : 0; }
    }
    return { init, spawn, tracer, decal, scorch, light, update };
  })();

  /* ---------------------------------------------------------------- atmosphere: distant smoke plumes, steam and drifting dust haze.
     All of it is one instanced draw call of camera-facing quads, lit by the map's sun and sky (bright on the sunny side, a glow at the
     rim when you look towards the sun) and only partly swallowed by the fog, so plumes stay visible as layers in the haze. */
  G.atmo = (function () {
    const N = 640;
    const VS = [
      'attribute vec4 aPos; attribute vec4 aCol; attribute vec2 aRot;',
      'uniform vec3 uSunDir; varying vec2 vUv; varying vec4 vCol; varying float vLit; varying float vY;',
      '#include <fog_pars_vertex>',
      'void main() {',
      '  vUv = uv; vCol = aCol;',
      '  vec4 mvPosition = modelViewMatrix * vec4(aPos.xyz, 1.0);',
      '  float c = cos(aRot.x), s = sin(aRot.x); vec2 q = vec2(position.x, position.y * aRot.y);',
      '  vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y); vY = clamp(r.y / max(aRot.y, .01) + .5, 0., 1.);',
      '  mvPosition.xy += r * aPos.w;',
      '  gl_Position = projectionMatrix * mvPosition;',
      '  vLit = dot(normalize(mvPosition.xyz), normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz));',
      '  #include <fog_vertex>',
      '}'].join('\n');
    const FS = [
      'uniform sampler2D map; uniform vec3 uSun; uniform vec3 uAmb; uniform float uFogMul;',
      'varying vec2 vUv; varying vec4 vCol; varying float vLit; varying float vY;',
      '#include <fog_pars_fragment>',
      'void main() {',
      '  float a = texture2D(map, vUv).a * vCol.a; if (a < .003) discard;',
      '  float thin = clamp(1. - vCol.a * 2.2, 0., 1.);',          // thick smoke is brightest lit from the front; thin haze glows against the sun
      '  float ph = .78 - .22 * vLit + (.35 + 1.6 * thin) * pow(max(vLit, 0.), 6.);',
      '  gl_FragColor = vec4(vCol.rgb * (uAmb + uSun * ph * mix(.5, 1.15, vY)), a);',
      '  #include <tonemapping_fragment>',
      '  #include <encodings_fragment>',
      '  #ifdef USE_FOG',
      '    #ifdef FOG_EXP2',
      '      float fogFactor = 1.0 - exp(- fogDensity * fogDensity * fogDepth * fogDepth);',
      '    #else',
      '      float fogFactor = smoothstep(fogNear, fogFar, fogDepth);',
      '    #endif',
      '    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor * uFogMul);',
      '  #endif',
      '}'].join('\n');
    let geo = null, mat, aPos, aCol, aRot, cfg = null;
    const P = [], ord = [], d2 = new Float32Array(N), tc = new THREE.Color();
    function init(scene) {
      const pg = new THREE.PlaneGeometry(1, 1); geo = new THREE.InstancedBufferGeometry(); geo.setIndex(pg.index); geo.setAttribute('position', pg.attributes.position); geo.setAttribute('uv', pg.attributes.uv);
      aPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); aCol = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); aRot = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
      for (const a of [aPos, aCol, aRot]) a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aPos', aPos); geo.setAttribute('aCol', aCol); geo.setAttribute('aRot', aRot); geo.instanceCount = 0;
      mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, uSun: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFogMul: { value: .6 } }]),
        vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, fog: true
      });
      mat.uniforms.map.value = G.tex.smoke;
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -.5; scene.add(mesh);          // before the near smoke and sparks, after water
      if (cfg) setup(cfg);
    }
    const groundY = (x, z) => G.terrain.on ? G.hAt(x, z) : 0;
    /* per map: { sunDir, sun, amb (linear colours), wind: [vx, vz], haze: { n, w (half width of the drift box), col, a } } */
    function setup(c) {
      cfg = c; P.length = 0; if (!geo) return;
      mat.uniforms.uSunDir.value.copy(c.sunDir); mat.uniforms.uSun.value.copy(c.sun); mat.uniforms.uAmb.value.copy(c.amb); mat.uniforms.uFogMul.value = c.fogMul == null ? .6 : c.fogMul;
      const h = c.haze; if (!h) return;
      for (let i = 0; i < h.n; i++) {
        const s = G.rand(26, 58), x = G.rand(-h.w, h.w), z = G.rand(-h.w, h.w);
        tc.copy(h.col).multiplyScalar(G.rand(.9, 1.08));
        P.push({ haze: true, x, y: 0, z, vx: c.wind[0] * G.rand(.4, .7), vy: 0, vz: c.wind[1] * G.rand(.4, .7), s0: s, asp: G.rand(.3, .42), a: h.a * G.rand(.7, 1.15), r: tc.r, g: tc.g, b: tc.b, rot: 0, vr: 0, w: h.w });
      }
    }
    /* one smoke puff: { x, y, z, vx, vy, vz, life, s0, s1, a, col (sRGB hex), fin } */
    function puff(o) {
      if (!geo || P.length >= N) return;
      tc.setHex(o.col == null ? 0x24211f : o.col).convertSRGBToLinear();
      P.push({ haze: false, x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: 0, max: o.life || 10, s0: o.s0 || 8, s1: o.s1 || 30, a: o.a == null ? .5 : o.a, fin: o.fin || 0,
        r: tc.r, g: tc.g, b: tc.b, rot: Math.random() * 6.283, vr: G.rand(-.06, .06), asp: 1 });
    }
    function update(dt, cam) {
      if (!geo) return;
      const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        if (p.haze) {
          p.x += p.vx * dt; p.z += p.vz * dt;
          if (p.x > p.w) p.x -= p.w * 2; else if (p.x < -p.w) p.x += p.w * 2;
          if (p.z > p.w) p.z -= p.w * 2; else if (p.z < -p.w) p.z += p.w * 2;
          p.y = groundY(p.x, p.z) + p.s0 * p.asp * .2;
          continue;
        }
        p.life += dt; if (p.life >= p.max) { P[i] = P[P.length - 1]; P.pop(); continue; }
        const up = 1 + p.life / p.max * 1.4;          // the wind is stronger higher up, so a plume leans over and spreads
        p.x += p.vx * up * dt; p.y += p.vy * dt; p.z += p.vz * up * dt; p.rot += p.vr * dt;
      }
      ord.length = 0;
      for (let i = 0; i < P.length; i++) { const p = P[i], dx = p.x - cx, dy = p.y - cy, dz = p.z - cz; d2[i] = dx * dx + dy * dy + dz * dz; ord.push(i); }
      ord.sort((a, b) => d2[b] - d2[a]);          // far to near, so the blending stacks correctly
      const ap = aPos.array, ac = aCol.array, ar = aRot.array; let n = 0;
      for (const i of ord) {
        const p = P[i]; let s, a;
        if (p.haze) { const d = Math.sqrt(d2[i]); s = p.s0; a = p.a * G.clamp((d - 18) / 40, 0, 1); }          // fades out as you walk into it
        else {
          const k = p.life / p.max, e = 1 - (1 - k) * (1 - k); s = p.s0 + (p.s1 - p.s0) * e; p.asp = 1 - .42 * e;          // flattens as it spreads
          a = p.a * (p.fin && k < p.fin ? k / p.fin : Math.pow(1 - (k - p.fin) / (1 - p.fin), 1.8));
        }
        if (a < .004) continue;
        ap[n * 4] = p.x; ap[n * 4 + 1] = p.y; ap[n * 4 + 2] = p.z; ap[n * 4 + 3] = s;
        ac[n * 4] = p.r; ac[n * 4 + 1] = p.g; ac[n * 4 + 2] = p.b; ac[n * 4 + 3] = a;
        ar[n * 2] = p.rot; ar[n * 2 + 1] = p.asp; n++;
      }
      geo.instanceCount = n; aPos.needsUpdate = aCol.needsUpdate = aRot.needsUpdate = true;
    }
    return { init, setup, puff, update, get count() { return P.length; } };
  })();
})();
