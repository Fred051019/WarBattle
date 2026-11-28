'use strict';
/* g-map-highland.js — 「斷脊高地」, a 380 m terrain map for the three-phase assault.
   South to north the ground climbs: the attackers' staging plain, a hill village with a church tower (A), a river valley crossed by a ford,
   a stone bridge and a steel bridge, the quarry (B) and the power station (C) on the north terrace, a ridge cut by three passes,
   and the hilltop fortress (D) on a plateau 17 m up. Hills close both flanks; a dam holds back a reservoir in the east.
   G.buildWorld calls G.MAP_BUILD.highland(K) with its shared helpers in K. */
(function () {
  G.MAP_BUILD = G.MAP_BUILD || {};
  G.MAP_BUILD.highland = function (K) {
    const { B, R, rng, pick, at, pcol, addC, baseAt, building, sandbags, barrier, crate, hesco, car, truck, tank, heli, pole, lamp, tree, drums, tires, wire,
      container, tent, rock, mast, crane, fueltank, fire, smoke, road, paint, flat, crater, rubble, brk, root, world, T, paintMat } = K;
    const ss = (a, b, x) => { const t = G.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const gs = (d, w) => Math.exp(-(d * d) / (w * w));
    const X0 = -6;          // the main road, and the centre bridge
    const zr = x => 48 + 6 * Math.sin(x * .018);          // the river's centre line
    const WATER = -2, RES = 10.5, DAMX = 150;
    const QX = -118, QZ = -22, QR = 26;          // the quarry pit

    /* ------------------------------------------------------------ the height field */
    function hBase(x, z) {
      const ax = Math.abs(x);
      let h = 4.5 * ss(36, -20, z) + 12.5 * ss(-55, -120, z);          // the north terrace, then the climb to the plateau
      h += 3.8 * gs(Math.hypot(x - 4, (z - 104) * 1.1), 30);          // the village knoll
      const pass = Math.max(gs(x + 74, 11), gs(x + 4, 12), gs(x - 74, 11));
      h += 6 * gs(z + 80, 11) * (1 - .93 * pass);          // the ridge in front of the plateau, cut by three passes
      h += 26 * ss(118, 182, ax) * (.78 + .22 * Math.sin(z * .021 + x * .013));          // hills on both flanks
      h += 6 * ss(92, 128, ax) * gs(z - 142, 42);          // low hills beside the staging plain
      h += 1.1 * Math.sin(x * .043 + 1.3) * Math.sin(z * .037 + .4) + .6 * Math.sin(x * .11 + z * .07) * Math.cos(z * .09 - x * .05) + .22 * Math.sin(x * .41 + 2) * Math.sin(z * .37 + 1);
      // the river valley; gentle banks at the ford; above the dam the reservoir floor
      const dz = Math.abs(z - zr(x)), bank = 15 + 12 * gs(x + 80, 13), vf = 1 - ss(5.5, bank, dz);
      if (vf > 0) { const bed = -3.6 + 1.45 * gs(x + 80, 9) + 8.6 * ss(148, 152, x); h = h * (1 - vf) + bed * vf; }
      return h;
    }
    const waterAt = (x, z) => Math.abs(z - zr(x)) > 30 ? -1e9 : x > DAMX ? RES : WATER;          // only the river and the reservoir hold water
    const EXT = 202.5, CELL = 1, N = Math.round(EXT * 2 / CELL) + 1, H = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = hBase(-EXT + i * CELL, -EXT + j * CELL);
    const each = (x0, z0, x1, z1, fn) => {          // every grid point inside a box
      const i0 = Math.max(0, Math.floor((x0 + EXT) / CELL)), i1 = Math.min(N - 1, Math.ceil((x1 + EXT) / CELL)), j0 = Math.max(0, Math.floor((z0 + EXT) / CELL)), j1 = Math.min(N - 1, Math.ceil((z1 + EXT) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i; H[k] = fn(-EXT + i * CELL, -EXT + j * CELL, H[k]); }
    };
    const hGrid = (x, z) => { const i = Math.round((x + EXT) / CELL), j = Math.round((z + EXT) / CELL); return H[G.clamp(j, 0, N - 1) * N + G.clamp(i, 0, N - 1)]; };
    /* level a rectangle (centre x, z; w x d) to height h (default: the ground at its centre), blending out over 'edge' metres */
    function pad(x, z, w, d, h, edge) {
      if (h == null) h = hGrid(x, z); edge = edge || 4;
      each(x - w / 2 - edge, z - d / 2 - edge, x + w / 2 + edge, z + d / 2 + edge, (px, pz, v) => {
        const ex = Math.max(0, Math.abs(px - x) - w / 2), ez = Math.max(0, Math.abs(pz - z) - d / 2), t = 1 - ss(0, edge, Math.hypot(ex, ez));
        return v + (h - v) * t;
      });
      return h;
    }
    /* dig a trench along a polyline: 1.4 m deep, 1.6 m wide at the bottom, sides you can climb */
    function trench(pts, depth) {
      depth = depth || 1.4; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const p of pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      each(x0 - 3, z0 - 3, x1 + 3, z1 + 3, (px, pz, v) => {
        let d = 1e9;
        for (let s = 0; s < pts.length - 1; s++) { const a = pts[s], b = pts[s + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = G.clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz), 0, 1); d = Math.min(d, Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t)); }
        return v - depth * (1 - ss(.8, 2.4, d));
      });
    }
    // the quarry pit: four benches, and a straight ramp down its east side
    each(QX - QR - 2, QZ - QR - 2, QX + QR + 2, QZ + QR + 2, (x, z, v) => {
      const d = Math.hypot(x - QX, (z - QZ) * 1.15); if (d > QR) return v;
      const k = 9 * ss(QR, 9, d), q = 2.25, f = k / q, fi = Math.floor(f), terr = (fi + ss(.68, 1, f - fi)) * q;
      const ang = Math.abs(Math.atan2(z - QZ, x - QX)), lin = 9 * G.clamp((QR - d) / (QR - 9), 0, 1), rm = 1 - ss(.2, .36, ang);
      return v - (terr + (lin - terr) * rm);
    });
    // level ground for everything built: bridges, the village, the quarry works, the power station, the fortress, both bases
    const zC = zr(X0), zE = zr(80);
    pad(X0, zC - 18.5, 12, 6, .25, 7); pad(X0, zC + 18.5, 12, 6, .25, 7); pad(80, zE - 18.5, 12, 6, .25, 7); pad(80, zE + 18.5, 12, 6, .25, 7);
    const PADS = [];
    const site = (x, z, w, d, h, edge) => { const y = pad(x, z, w, d, h, edge || 3); PADS.push([x, z, w, d]); return y; };
    const VIL = [[-18, 94, 9, 8, 2], [-22, 108, 8, 9, 1], [-17, 122, 10, 8, 1], [24, 94, 9, 8, 1], [27, 111, 8, 10, 2], [21, 125, 10, 8, 1], [-34, 100, 8, 8, 1], [39, 101, 9, 8, 1], [-40, 121, 12, 8, 1], [6, 128, 9, 7, 1]];
    for (const v of VIL) site(v[0], v[1], v[2] + 1.5, v[3] + 1.5);
    site(4, 101, 13, 31, null, 5);          // church and tower
    site(31, 74, 13, 10, null, 4); site(-27, 74, 11, 10, null, 4);          // inn and town hall
    const yB = site(-60, -14, 36, 30, null, 7), yC = site(80, -12, 48, 34, hGrid(80, -12) + .8, 6);
    site(122, -36, 30, 30, null, 6); site(140, -6, 26, 26, null, 6);          // cooling towers
    site(-4, -131, 84, 50, 17, 22); site(-4, -168, 76, 30, null, 8); site(-6, 168, 84, 34, null, 8);
    site(-84, -84, 10, 8, null, 4); site(64, -84, 10, 8, null, 4); site(X0 - 14, -88, 10, 8, null, 4); site(X0 + 14, -88, 10, 8, null, 4);          // pillboxes
    // gravel heaps by the quarry works (walkable mounds)
    const MOUNDS = [[-48, 6, 6, 3.4], [-58, 14, 4.5, 2.6], [-40, 14, 3.5, 2]];
    for (const m of MOUNDS) each(m[0] - m[2] * 2, m[1] - m[2] * 2, m[0] + m[2] * 2, m[1] + m[2] * 2, (x, z, v) => v + m[3] * gs(Math.hypot(x - m[0], z - m[1]), m[2]));
    // trench lines: the village's southern edge, the north bank of the river, the fortress glacis (gaps where the roads cross)
    const TRENCH = [
      [[-40, 136], [-30, 133], [-20, 136], [-15, 134]], [[3, 134], [10, 136], [20, 133], [32, 136], [42, 133]],
      [[-62, 24], [-50, 27], [-38, 24], [-26, 27], [-15, 25]], [[3, 25], [16, 27], [28, 24], [40, 27], [54, 24], [66, 27]],
      [[-46, -100], [-36, -96], [-26, -100], [-15, -97]], [[3, -97], [16, -100], [26, -96], [36, -100], [46, -96]]
    ];
    for (const t of TRENCH) trench(t);
    G.setTerrain({ x0: -EXT, z0: -EXT, cell: CELL, n: N, h: H, water: WATER, waterAt });

    /* ------------------------------------------------------------ terrain meshes, water */
    const cA = new THREE.Color(), cB = new THREE.Color();
    function tint(x, z, h, sl, out) {
      const n = .93 + .07 * Math.sin(x * .31 + z * .17) * Math.sin(z * .23 - x * .11) + .04 * Math.sin(x * 1.7) * Math.sin(z * 1.3);
      cA.setRGB(.8, .88, .58);          // meadow
      cB.setRGB(.7, .84, .52); cA.lerp(cB, .5 + .5 * Math.sin(x * .021 + 1) * Math.sin(z * .027 + 2));          // greener patches
      cB.setRGB(.98, .94, .72); cA.lerp(cB, ss(9, 17, h));          // dry grass up on the plateau
      cB.setRGB(.86, .84, .8); cA.lerp(cB, ss(.42, .95, sl));          // bare rock on steep slopes
      cB.setRGB(.72, .66, .54); cA.lerp(cB, ss(-.6, -2.4, h) * (Math.abs(z - zr(x)) < 18 ? 1 : 0));          // mud on the river banks
      let gv = ss(QR + 6, QR - 4, Math.hypot(x - QX, (z - QZ) * 1.15)); for (const m of MOUNDS) gv = Math.max(gv, gs(Math.hypot(x - m[0], z - m[1]), m[2] * 1.3));
      cB.setRGB(1.02, 1.0, .96); cA.lerp(cB, gv);          // quarry gravel
      out.copy(cA).multiplyScalar(n);
    }
    /* blended ground: dirt (rock, gravel, mud banks, the plateau's thin soil), grass on the meadows, and burnt patches; the tint above still
       colours it. Grass is lifted a little because the meadow tint was made for the dirt texture. */
    const tmat = G.groundMat({ tex: [T.ground, T.grass, T.scorch], scale: [1, .85, .8], tint: [0xffffff, 0xd6d0bc, 0xffffff], vertexColors: true });
    function splat(x, z, h, sl, out) {
      const rock = ss(.42, .95, sl), mud = ss(-.6, -2.4, h) * (Math.abs(z - zr(x)) < 18 ? 1 : 0);
      let gv = ss(QR + 6, QR - 4, Math.hypot(x - QX, (z - QZ) * 1.15)); for (const m of MOUNDS) gv = Math.max(gv, gs(Math.hypot(x - m[0], z - m[1]), m[2] * 1.3));
      const pat = G.vnoise(x / 15, z / 15, 5) * .7 + G.vnoise(x / 4.6, z / 4.6, 6) * .3;
      const grass = G.clamp((1 - rock) * (1 - mud) * (1 - gv) * (ss(.28, .5, pat) * (1 - .45 * ss(9, 17, h))), 0, 1);
      const burn = G.clamp(ss(.8, .9, G.vnoise(x / 9, z / 9, 7)) * .75 * (1 - gv), 0, 1);
      out[0] = Math.max(.02, 1 - grass - burn); out[1] = grass * (1 - burn); out[2] = burn;
    }
    function gridMesh(x0, z0, size, seg, hf, sink) {
      const n1 = seg + 1, S = size / seg, pos = new Float32Array(n1 * n1 * 3), col = new Float32Array(n1 * n1 * 3), uv = new Float32Array(n1 * n1 * 2), spl = new Float32Array(n1 * n1 * 3), sp = [0, 0, 0], idx = [], c = new THREE.Color();
      for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
        const x = x0 + i * S, z = z0 + j * S, h = hf(x, z), k = j * n1 + i, sl = Math.abs(x) < EXT - 2 && Math.abs(z) < EXT - 2 ? G.hNorm(x, z) : .25;
        pos[k * 3] = x; pos[k * 3 + 1] = h - (sink ? sink(x, z) : 0); pos[k * 3 + 2] = z; uv[k * 2] = x / 4.5; uv[k * 2 + 1] = z / 4.5;
        tint(x, z, h, sl, c); c.convertSRGBToLinear(); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
        splat(x, z, h, sl, sp); spl[k * 3] = sp[0]; spl[k * 3 + 1] = sp[1]; spl[k * 3 + 2] = sp[2];
      }
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * n1 + i, b = a + 1, d = a + n1; idx.push(a, d, b, b, d, d + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('splat', new THREE.BufferAttribute(spl, 3));
      g.setIndex(n1 * n1 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, tmat); m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); return m;
    }
    gridMesh(-200, -200, 400, 250, G.hAt).castShadow = true;
    const farH = (x, z) => hBase(x, z) + 38 * ss(250, 480, Math.max(Math.abs(x), Math.abs(z))) * (.7 + .3 * Math.sin(x * .013 + z * .009));
    gridMesh(-720, -720, 1440, 120, farH, (x, z) => (Math.abs(x) < 199 && Math.abs(z) < 199) ? 4 : 0);
    const waterMat = new THREE.MeshStandardMaterial({ color: G.col(0x3a4c46), roughness: .2, metalness: .12, transparent: true, opacity: .92, envMapIntensity: .32 });          // the sky reflection now comes from the environment map
    const wat = (x0, x1, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 90), waterMat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, 50); m.renderOrder = -1; root.add(m); };          // drawn before the far haze, so haze behind the river stays hidden
    wat(-760, DAMX - 1, WATER); wat(DAMX + 1, 760, RES);
    const fieldMat = new THREE.MeshStandardMaterial({ color: G.col(0x5f5234), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const field = (x, z, w, d, ry) => flat(w, d, x, z, ry, .01, fieldMat, 2);
    const gy = (x, z) => G.hAt(x, z);

    /* ------------------------------------------------------------ building blocks */
    const STONE = 0xb5a88e, STEEL = 0x5a5f5e;
    const slab = (x, z, w, d, ytop, th, color, walk) => {          // a floating slab: a stair tread, a landing, a floor
      at(x, z, 0, 0); B.conc.box(w, th, d, 0, ytop - th / 2, 0, { color, shade: R(.78, .92), bottom: true, uv: .3 });
      const c = pcol(0, 0, w, d, ytop - Math.min(th, .3), ytop, 'conc'); if (walk) c.walk = true; return c;
    };
    /* switchback stairs in a stairwell centred on (cx, cz), lanes along z: flight 0 starts at the +z end and climbs toward -z,
       each flight turns on a landing at its top end. steps x rise per flight, run per tread, land: landing depth, lw: lane width */
    function stairs(cx, cz, y0, nFl, steps, rise, run, land, lw, color) {
      const L = steps * run, gap = .1, lx = [-(lw + gap) / 2, (lw + gap) / 2];
      for (let k = 0; k < nFl; k++) {
        const lane = k % 2, dir = lane ? 1 : -1, zs = cz - dir * L / 2, yb = y0 + k * steps * rise;
        for (let i = 0; i < steps; i++) slab(cx + lx[lane], zs + dir * (i + .5) * run, lw, run + .02, yb + (i + 1) * rise, .2, color);
        slab(cx, cz + dir * (L / 2 + land / 2), lw * 2 + gap, land, yb + steps * rise, .25, color);
      }
      return { x0: cx - lw - gap / 2 - .05, x1: cx + lw + gap / 2 + .05, z0: cz - L / 2 - land, z1: cz + L / 2 };          // the opening the floors above leave
    }
    function floorHole(x0, z0, x1, z1, y, hole, color) {          // a floor slab with the stairwell left open
      const pieces = hole ? [[x0, z0, x1, hole.z0], [x0, hole.z1, x1, z1], [x0, hole.z0, hole.x0, hole.z1], [hole.x1, hole.z0, x1, hole.z1]] : [[x0, z0, x1, z1]];
      for (const p of pieces) if (p[2] - p[0] > .05 && p[3] - p[1] > .05) slab((p[0] + p[2]) / 2, (p[1] + p[3]) / 2, p[2] - p[0], p[3] - p[1], y, .3, color);
    }
    /* a multi-storey block with real floors: switchback stairs by the east wall run up to a roof behind a parapet. doors: sides with a door (0 N, 1 S, 2 W, 3 E) */
    function block(cx, cz, w, d, floors, tint, doors) {
      const FH = 3.2, TH = .36, base = baseAt(cx, cz, 0), x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
      const wl = (ax, fixed, a, b, y, h, sh) => {
        const len = b - a, c = (a + b) / 2; if (len < .05 || h < .05) return; at(0, 0, 0, base);
        const sk = y < .1 ? .3 : 0;
        if (ax === 'x') { B.wall.box(len, h + sk, TH, c, y + h / 2 - sk / 2, fixed, { color: tint, shade: sh, ao: y < .1 }); addC(c, fixed, len, TH, y, y + h, 0, 'conc'); }
        else { B.wall.box(TH, h + sk, len, fixed, y + h / 2 - sk / 2, c, { color: tint, shade: sh, ao: y < .1 }); addC(fixed, c, TH, len, y, y + h, 0, 'conc'); }
      };
      [['x', z0, x0, x1], ['x', z1, x0, x1], ['z', x0, z0, z1], ['z', x1, z0, z1]].forEach((sd, si) => {
        const [ax, fixed, a0, a1] = sd, len = a1 - a0, nb = Math.max(2, Math.round(len / 3)), bl = len / nb, door = (doors || [1, 2]).includes(si) ? Math.min(nb - 1, 1 + Math.floor(rng() * (nb - 1.01))) : -1;
        for (let f = 0; f < floors; f++) {
          for (let b = 0; b < nb; b++) {
            const a = a0 + b * bl, y = f * FH, sh = R(.76, 1) * (1 - f * .04), r = rng(), p0 = a + .5, p1 = a + bl;
            wl(ax, fixed, a, p0, y, FH, sh * .9);
            const type = f === 0 ? (b === door ? 'door' : r < .3 ? 'solid' : 'window') : r < .28 ? 'solid' : 'window';
            if (type === 'solid') wl(ax, fixed, p0, p1, y, FH, sh);
            else if (type === 'window') { wl(ax, fixed, p0, p1, y, 1.0, sh); wl(ax, fixed, p0, p1, y + 2.2, FH - 2.2, sh * .92); }
            else wl(ax, fixed, p0, p1, y + 2.3, FH - 2.3, sh);
          }
          wl(ax, fixed, a1 - .5, a1, f * FH, FH, .86);
        }
        wl(ax, fixed, a0, a1, floors * FH, .95, .8);          // roof parapet
      });
      for (let f = 0; f < floors; f++) { const px = x0 + w * R(.3, .42); if (rng() < .7) { wl('z', px, z0 + .2, cz - 1, f * FH, FH - .3, .85); wl('z', px, cz + 1, z1 - .2, f * FH, FH - .3, .85); } }
      const small = d < 8.5, hole = stairs(x1 - 1.6, cz, base, floors * 2, 8, .2, small ? .26 : .3, small ? .7 : 1.1, 1.2, 0x9c978d);
      for (let f = 1; f <= floors; f++) floorHole(x0 + .18, z0 + .18, x1 - .18, z1 - .18, base + f * FH, hole, 0x96918a);
      return base;
    }
    /* the village church: a nave with a pitched roof and, at its south end, a bell tower you can climb to a belfry 14 m up */
    function church(cx, cz) {
      const base = baseAt(cx, cz, 0), W = 10, L = 20, Hn = 7, x0 = cx - W / 2, x1 = cx + W / 2, z0 = cz - L / 2, z1 = cz + L / 2, TH = .55, col = 0xcdc3ab;
      const wb = (x, z, w, d, y0, y1, sh) => { if (y1 - y0 < .05) return; at(0, 0, 0, base); B.wall.box(w, y1 - y0 + (y0 < .1 ? .3 : 0), d, x, (y0 + y1) / 2 - (y0 < .1 ? .15 : 0), z, { color: col, shade: sh || R(.8, .95), ao: y0 < .1 }); addC(x, z, w, d, y0, y1, 0, 'conc'); };
      for (const xs of [x0, x1]) for (let b = 0; b < 5; b++) { const a = z0 + b * 4; wb(xs, a + 1.4, TH, 2.8, 0, Hn); wb(xs, a + 3.4, TH, 1.2, 0, 2.2); wb(xs, a + 3.4, TH, 1.2, 5.4, Hn); }
      wb(cx - 3, z0, 4, TH, 0, Hn); wb(cx + 3, z0, 4, TH, 0, Hn); wb(cx, z0, 2, TH, 2.6, Hn);          // north end, a door
      wb(cx, z1, W, TH, 0, Hn);          // south end, against the tower
      const rh = 3.6; at(0, 0, 0, base);
      for (const ze of [z0, z1]) B.wall.loft([[x0, ze - TH / 2], [x1, ze - TH / 2], [x1, ze + TH / 2], [x0, ze + TH / 2]], Hn, [[cx - .02, ze - TH / 2], [cx + .02, ze - TH / 2], [cx + .02, ze + TH / 2], [cx - .02, ze + TH / 2]], Hn + rh, 0, 0, 0, { color: col, shade: .85 });
      G.batchAt(cx, cz, Math.PI / 2, base + Hn); B.wood.prismX([[-W / 2 - .6, -.1], [W / 2 + .6, -.1], [0, rh]], L + .8, 0, 0, 0, { color: 0x6e4434, shade: .9, uv: .5, bottom: true });
      at(0, 0, 0, base); addC(cx, cz, W, L, Hn, Hn + rh * .6, 0, 'wood');
      for (let r = 0; r < 6; r++) for (const s of [-1, 1]) { B.wood.box(3.2, .9, .5, cx + s * 2.4, .45, z0 + 4 + r * 2.2, { color: 0x5a4030, shade: R(.7, .9) }); addC(cx + s * 2.4, z0 + 4 + r * 2.2, 3.2, .5, 0, .9, 0, 'wood'); }
      B.conc.box(3, 1.1, 1.4, cx, .55, z0 + 1.6, { color: 0xb8ae98 }); addC(cx, z0 + 1.6, 3, 1.4, 0, 1.1, 0, 'conc');
      // the tower
      const tz = z1 + 2.35, TW = 5.2, t0 = cx - TW / 2, t1 = cx + TW / 2, u0 = tz - TW / 2, u1 = tz + TW / 2, TT = .5, TOP = 14.4;
      wb(t0 + TT / 2, tz, TT, TW, 0, TOP + 1); wb(t1 - TT / 2, tz, TT, TW, 0, TOP + 1);
      wb(cx - 1.65, u1 - TT / 2, 1.9, TT, 0, TOP + 1); wb(cx + 1.65, u1 - TT / 2, 1.9, TT, 0, TOP + 1); wb(cx, u1 - TT / 2, 1.4, TT, 2.5, TOP + 1);          // tower door, south
      wb(cx, u0 + TT / 2, TW, TT, 0, TOP + 1);          // solid toward the nave: the stair's first landing is right behind it
      const hole = stairs(cx, tz, base, 12, 6, .2, .28, 1.27, 1.2, 0x9a958a);          // landings reach the tower walls
      floorHole(t0 + TT, u0 + TT, t1 - TT, u1 - TT, base + TOP, hole, 0x928d84);
      for (const p of [[t0 + .45, u0 + .45], [t1 - .45, u0 + .45], [t0 + .45, u1 - .45], [t1 - .45, u1 - .45]]) wb(p[0], p[1], .9, .9, TOP + 1, TOP + 3.4);          // belfry piers
      at(0, 0, 0, base);
      B.conc.box(TW + .3, .4, TW + .3, cx, TOP + 3.6, tz, { color: 0xb8ae98, bottom: true }); addC(cx, tz, TW, TW, TOP + 3.4, TOP + 3.8, 0, 'conc');
      B.wood.loft([[t0 - .1, u0 - .1], [t1 + .1, u0 - .1], [t1 + .1, u1 + .1], [t0 - .1, u1 + .1]], TOP + 3.8, [[cx - .05, tz - .05], [cx + .05, tz - .05], [cx + .05, tz + .05], [cx - .05, tz + .05]], TOP + 9.5, 0, 0, 0, { color: 0x5a3e30, shade: .85 });
      B.metal.cyl(.55, .8, cx, TOP + 2.6, tz, { r2: .3, color: 0x6a5a30, seg: 10 });
    }
    /* a half-buried concrete pillbox: firing slit in front (local -z), door at the back */
    const pillbox = (x, z, ry) => {
      const b = baseAt(x, z, 3) - .4, col = 0x9a958a;
      const wbox = (lx, lz, w, d, y0, y1) => { at(x, z, ry, b); B.conc.box(w, y1 - y0, d, lx, (y0 + y1) / 2, lz, { color: col, shade: R(.7, .9), ao: y0 < .1 }); pcol(lx, lz, w, d, y0, y1, 'conc'); };
      wbox(0, -2.15, 7, .7, 0, 1.25); wbox(0, -2.15, 7, .7, 1.7, 2.6);
      for (const s of [-1, 1]) { wbox(s * 3.15, -.6, .7, 2.4, 0, 1.25); wbox(s * 3.15, -.6, .7, 2.4, 1.7, 2.6); wbox(s * 3.15, 1.25, .7, 1.3, 0, 2.6); wbox(s * 2.0, 2.15, 1.6, .7, 0, 2.6); }
      wbox(0, 2.15, 1.2, .7, 2.0, 2.6);
      at(x, z, ry, b); B.conc.box(7.6, .55, 5.2, 0, 2.87, 0, { color: col, shade: .8, bottom: true }); pcol(0, 0, 7.6, 5.2, 2.6, 3.15, 'conc');
      sandbags(x - Math.sin(ry) * 3.8, z - Math.cos(ry) * 3.8, 6, ry, 2);
    };
    const pine = brk(2, function (x, z, s) {
      at(x, z, R(0, 6)); const h = 7.5 * s;
      B.wood.cyl(.17 * s, h * .55, 0, h * .27, 0, { color: 0x3a2c20, seg: 6 });
      for (let i = 0; i < 3; i++) B.leaf.cyl((2.3 - i * .6) * s, h * .4, 0, h * (.3 + i * .2) + h * .2, 0, { r2: .06, color: pick([0x3c4a2b, 0x46532f, 0x384228, 0x4a5234]), shade: R(.72, 1), seg: 7, uv: .5 });
      pcol(0, 0, .42 * s, .42 * s, 0, h * .6, 'wood');
    });
    const hedge = brk(1, function (x, z, len, ry) {
      at(x, z, ry, baseAt(x, z, len / 2)); const n = Math.max(1, Math.round(len / 1.8));
      for (let i = 0; i < n; i++) B.leaf.box(R(1.7, 2.2), R(1.3, 1.8), R(1.1, 1.6), -len / 2 + (i + .5) * len / n, .7, R(-.15, .15), { color: pick([0x4f5a34, 0x5b6438, 0x47512f]), shade: R(.7, 1), ry: R(-.2, .2), ao: true, uv: .6 });
      pcol(0, 0, len, 1.3, 0, 1.5, 'wood');
    });
    const stonewall = brk(2, function (x, z, len, ry) {
      at(x, z, ry, baseAt(x, z, len / 2) - .1); B.conc.box(len, 1.0, .55, 0, .5, 0, { color: 0x9f9583, shade: R(.7, .95), ao: true, uv: .4 }); B.conc.box(len + .1, .12, .65, 0, 1.03, 0, { color: 0x8a8272 }); pcol(0, 0, len, .55, 0, 1.05, 'conc');
    });
    function vines(x, z, len, ry) {          // a vineyard row: posts and foliage, knee to chest high, no collision
      const n = Math.round(len / 2), c = Math.cos(ry), s = Math.sin(ry);
      for (let i = 0; i <= n; i++) { const t = -len / 2 + i * len / n, px = x + t * c, pz = z - t * s; at(px, pz, ry, gy(px, pz) - .05); B.wood.box(.08, 1.5, .08, 0, .75, 0, { color: 0x4a3a2a }); if (i < n) B.leaf.box(len / n + .1, R(.7, 1.1), .6, len / n / 2, .85, 0, { color: pick([0x56603a, 0x4c5634, 0x606a3e]), shade: R(.75, 1), uv: .6 }); }
    }
    function grove(x, z, r, n, s) { for (let i = 0; i < n; i++) { const a = R(0, 6.28), d = Math.sqrt(rng()) * r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (Math.abs(px) < 186 && Math.abs(pz) < 186 && G.hNorm(px, pz) < .9 && !G.deep(px, pz)) pine(px, pz, (s || 1) * R(.75, 1.25)); } }
    function cooling(x, z, rb, Ht) {          // a hyperbolic cooling tower, open at the top, steam drifting off it
      const b = baseAt(x, z, rb * .8); at(x, z, 0, b);
      const rk = k => rb * (k <= .74 ? .64 + .36 * Math.pow((.74 - k) / .74, 2) : .64 + .1 * Math.pow((k - .74) / .26, 2));
      for (let i = 0; i < 9; i++) {
        const k0 = i / 9, k1 = (i + 1) / 9, y0 = Ht * k0 + 2.6, y1 = Ht * k1 + 2.6, o = { r2: rk(k1), seg: 30, open: true, color: 0xb8b6ae, shade: .9 - i * .01, uv: .06 };
        B.conc.cyl(rk(k0), y1 - y0, 0, (y0 + y1) / 2, 0, o); B.conc.cyl(rk(k0) - .45, y1 - y0, 0, (y0 + y1) / 2, 0, Object.assign({}, o, { r2: rk(k1) - .45, flip: true, shade: .55 }));
      }
      for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283; B.conc.box(.7, 3, .7, Math.cos(a) * rb * .97, 1.3, Math.sin(a) * rb * .97, { color: 0x8f8d86, rx: Math.cos(a) * .25, rz: -Math.sin(a) * .25, ao: true }); }
      for (const ry of [0, Math.PI / 4]) { pcol(0, 0, rb * 1.75, rb * 1.75, 0, Ht * .45, 'conc', ry); pcol(0, 0, rb * 1.25, rb * 1.25, Ht * .45, Ht + 2.6, 'conc', ry); }
      world.emitters.push({ x, y: b + Ht + 4, z, size: rb * .9, rate: .45, acc: Math.random(), life: 14, far: true, col: 0xd8d8d2, a: .38 });
    }
    function watertower(x, z) {
      const b = baseAt(x, z, 2.5); at(x, z, 0, b);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.metal.box(.35, 13, .35, sx * 2, 6.5, sz * 2, { color: STEEL, rz: -sx * .05, rx: sz * .05, ao: true }); pcol(sx * 2, sz * 2, .4, .4, 0, 12, 'metal'); }
      for (const y of [4, 8.5]) for (const s of [-1, 1]) { B.metal.box(4.2, .14, .14, 0, y, s * 2, { color: STEEL }); B.metal.box(.14, .14, 4.2, s * 2, y, 0, { color: STEEL }); }
      B.metal.cyl(3.1, 4.6, 0, 15.2, 0, { color: 0x8c9290, shade: .85, seg: 18 }); B.metal.cyl(3.2, 1.6, 0, 18.3, 0, { r2: .3, color: 0x6c7270, seg: 18 }); pcol(0, 0, 5.4, 5.4, 12.9, 17.5, 'metal');
    }
    function pylon(x, z, ry) {
      const b = baseAt(x, z, 3), Hp = 24; at(x, z, ry, b);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.metal.limb(sx * 2.6, -.3, sz * 2.6, sx * .6, Hp, sz * .6, .26, .26, { color: 0x6e7270 }); pcol(sx * 2.4, sz * 2.4, .4, .4, 0, 4, 'metal'); }
      for (let k = 1; k < 6; k++) { const y = k * 4, w = 2.6 - (2.0 * y / Hp); for (const s of [-1, 1]) { B.metal.box(w * 2, .12, .12, 0, y, s * w, { color: 0x6e7270 }); B.metal.box(.12, .12, w * 2, s * w, y, 0, { color: 0x6e7270 }); } }
      for (const y of [17, 21]) B.metal.box(12, .3, .3, 0, y, 0, { color: 0x6e7270 });
      for (const sx of [-5.5, -2.5, 2.5, 5.5]) B.metal.cyl(.12, .9, sx, 16.4, 0, { color: 0x30302e, seg: 6 });
    }
    function radome(x, z) {
      const b = baseAt(x, z, 4); at(x, z, 0, b); B.conc.box(7, 5.3, 7, 0, 2.5, 0, { color: 0xa09b90, shade: .85, ao: true }); pcol(0, 0, 7, 7, 0, 5, 'conc');
      for (let i = 0; i < 6; i++) { const a0 = i / 6 * Math.PI / 2, a1 = (i + 1) / 6 * Math.PI / 2, r = 3.8; B.metal.cyl(r * Math.cos(a0), r * (Math.sin(a1) - Math.sin(a0)), 0, 5 + r * (Math.sin(a0) + Math.sin(a1)) / 2, 0, { r2: r * Math.cos(a1) + .01, color: 0xdedcd4, shade: .95, seg: 20 }); }
      pcol(0, 0, 6, 6, 5, 8.6, 'metal');
    }
    function fortWall(xa, za, xb, zb, h) {          // a 1 m thick concrete wall with merlons and buttresses, axis aligned
      const alongX = Math.abs(xb - xa) > Math.abs(zb - za), len = alongX ? Math.abs(xb - xa) : Math.abs(zb - za), cx = (xa + xb) / 2, cz = (za + zb) / 2, b = baseAt(cx, cz, 0) - .3;
      at(cx, cz, alongX ? 0 : Math.PI / 2, b); B.conc.box(len, h + .3, 1.0, 0, (h + .3) / 2, 0, { color: 0x9d988c, shade: R(.75, .92), ao: true, uv: .2 }); pcol(0, 0, len, 1.0, 0, h + .3, 'conc');
      for (let t = -len / 2 + 1; t < len / 2 - .5; t += 2.2) { B.conc.box(1.1, .7, 1.0, t, h + .65, 0, { color: 0x95908a, shade: R(.75, .9) }); pcol(t, 0, 1.1, 1.0, h + .3, h + 1, 'conc'); }
      const n = Math.max(1, Math.floor(len / 6)); for (let i = 0; i <= n; i++) { const t = -len / 2 + i * len / n; for (const s of [-1, 1]) B.conc.box(1.2, h * .85, .5, t, h * .42, s * .7, { color: 0x938e84, shade: .8, ao: true }); }
    }
    function stoneBridge(x, za, zb, top, w) {
      const L = zb - za, cz = (za + zb) / 2; at(x, cz, 0, 0);
      B.conc.box(w, .7, L, 0, top - .35, 0, { color: STONE, shade: .85, bottom: true, uv: .25 }); pcol(0, 0, w, L, top - .6, top, 'conc').walk = true;
      for (const s of [-1, 1]) { B.conc.box(.55, 1.05, L, s * (w / 2 - .27), top + .52, 0, { color: 0xa69a80, shade: R(.75, .9), ao: true }); pcol(s * (w / 2 - .27), 0, .55, L, top, top + 1.15, 'conc'); }
      const piers = [za, za + L / 3, za + L * 2 / 3, zb];
      for (let sp = 0; sp < 3; sp++) {
        const s0 = piers[sp] + (sp ? .9 : 0), s1 = piers[sp + 1] - (sp < 2 ? .9 : 0), sl = 10, spring = -1.6, crown = top - 1.1;
        for (let i = 0; i < sl; i++) { const zz0 = s0 + (s1 - s0) * i / sl, zz1 = s0 + (s1 - s0) * (i + 1) / sl, yi = spring + (crown - spring) * Math.sin(Math.PI * (i + .5) / sl); B.conc.box(w - .3, top - .7 - yi, zz1 - zz0 + .02, 0, (yi + top - .7) / 2, (zz0 + zz1) / 2 - cz, { color: STONE, shade: R(.7, .85), uv: .25 }); }
        if (sp) { B.conc.box(w - .2, top + 4.2 - .7, 1.8, 0, (top - .7 - 4.2) / 2, piers[sp] - cz, { color: 0x9f9480, shade: .78 }); pcol(0, piers[sp] - cz, w - .2, 1.8, -4.2, top - .7, 'conc'); }
      }
    }
    function trussBridge(x, za, zb, top, w) {
      const L = zb - za, cz = (za + zb) / 2, nb = 8, bl = L / nb, Ht = 5.6; at(x, cz, 0, 0);
      B.metal.box(w, .45, L, 0, top - .22, 0, { color: 0x4d5250, shade: .8, bottom: true, uv: .15 }); pcol(0, 0, w, L, top - .5, top, 'metal').walk = true;
      B.conc.box(w - 1, .06, L, 0, top + .03, 0, { color: 0x3c3a36 });
      for (const s of [-1, 1]) {
        const xs = s * (w / 2 - .15);
        B.metal.box(.35, .5, L, xs, top + .25, 0, { color: 0x6a5a40, shade: .8 }); B.metal.box(.35, .45, L - bl, xs, top + Ht, 0, { color: 0x6a5a40, shade: .8 });
        pcol(xs, 0, .4, L, top, top + 1.2, 'metal');
        for (let i = 1; i < nb; i++) B.metal.box(.28, Ht, .28, xs, top + Ht / 2, -L / 2 + i * bl, { color: 0x6a5a40, shade: .75 });
        for (let i = 0; i < nb; i++) { const za2 = -L / 2 + i * bl, zb2 = za2 + bl, up = i === 0 ? 1 : i === nb - 1 ? 0 : i % 2; B.metal.limb(xs, top + (up ? 0 : Ht), za2, xs, top + (up ? Ht : 0), zb2, .24, .24, { color: 0x6a5a40 }); }
      }
      for (let i = 1; i < nb; i++) B.metal.box(w - .3, .25, .25, 0, top + Ht, -L / 2 + i * bl, { color: 0x6a5a40, shade: .7 });
      for (const pz of [za + L / 3, za + L * 2 / 3]) { B.conc.box(w - 1, top + 4.2 - .45, 2, 0, (top - .45 - 4.2) / 2, pz - cz, { color: 0x9a968c, shade: .8 }); pcol(0, pz - cz, w - 1, 2, -4.2, top - .45, 'conc'); }
    }
    function dam(x, zc, half) {          // the dam across the eastern valley, a walkway on top, water spilling down its face
      const top = 13.2, bot = -4.6, L = half * 2;
      G.batchAt(x, zc, Math.PI / 2, 0); B.conc.prismX([[-9, bot], [3, bot], [3, top], [-1.6, top]], L, 0, 0, 0, { color: 0xa9a59c, shade: .85, uv: .06 });
      at(0, 0, 0, 0);
      addC(x + .7, zc, 4.6, L, bot, top, 0, 'conc'); addC(x - 3.2, zc, 3.2, L, bot, 7, 0, 'conc'); addC(x - 6.5, zc, 3.4, L, bot, .5, 0, 'conc');
      for (const xs of [x + 2.9, x - 1.5]) { B.metal.box(.12, 1.1, L, xs, top + .55, zc, { color: STEEL }); addC(xs, zc, .2, L, top, top + 1.15, 0, 'metal'); }
      B.conc.box(4, 3, 4.5, x + .7, top + 1.5, zc - half + 6, { color: 0xb2ada2, ao: true }); addC(x + .7, zc - half + 6, 4, 4.5, top, top + 3, 0, 'conc');
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(10, top + 2.6), new THREE.MeshStandardMaterial({ color: 0xc8d2d0, roughness: .3, transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide }));
      sw.rotation.order = 'YXZ'; sw.rotation.y = Math.PI / 2; sw.rotation.x = .394; sw.position.set(x - 5.1, 5.6, zc); root.add(sw);
      world.emitters.push({ x: x - 9.5, y: WATER + .3, z: zc - 2, size: 2.6, rate: 2.2, acc: 0, life: 4, col: 0xc8ccc8 }, { x: x - 9.5, y: WATER + .3, z: zc + 2, size: 2.2, rate: 1.6, acc: 0, life: 4, col: 0xc8ccc8 });
    }

    /* ------------------------------------------------------------ roads */
    road(9, 126, X0, 127); road(9, 139, X0, -38.6); road(9, 34, X0, -173);          // the main road, broken by the bridge and the fortress
    road(216, 8, 0, 84); road(196, 8, 12, -30); road(80, 8, -4, -160); road(150, 7, -6, 154);
    road(8, 106, -80, 27); road(8, 30, -76, -49);          // west: through the ford, on to the west pass
    road(8, 14, 80, 77); road(8, 64, 80, 5.7); road(8, 30, 76, -49);          // east: over the steel bridge, on to the east pass
    for (let z = -186; z < 187; z += 8) if (rng() < .7 && Math.abs(z - zC) > 18 && (z > -102 || z < -156)) paint(.18, 3, X0, z);

    /* ------------------------------------------------------------ south: staging plain and fields */
    for (const tx of [-30, -24, 18, 24]) tent(tx, 178, 0, tx > 0 ? 0x6a6e52 : undefined);
    truck(10, 170, 1.6); truck(-22, 171, 1.5, 0x5a6048); truck(28, 174, 1.5); crate(4, 182, 1.2, .2, true); crate(-14, 181, 1.1, .5); crate(20, 166, 1.2, .1, true); drums(-34, 180, 3); mast(36, 182, 12); mast(-46, 184, 10);
    for (const sx of [-1, 1]) { hesco(X0 + sx * 26, 160, 0, 6, 0x8f8668); sandbags(X0 + sx * 40, 147, 5, 0, 3); }
    container(X0 - 2, 141, 1.57, 2, 9, 0x4d5340); container(X0 + 10, 132, 1.57, 1, 9, 0x8c8a82);
    for (const f of [[-50, 148, 26, 16], [46, 146, 26, 18], [-82, 128, 24, 22], [80, 130, 26, 22], [-62, 112, 16, 24], [64, 114, 18, 22]]) field(f[0], f[1], f[2], f[3], R(-.05, .05));
    for (const h of [[-50, 162, 26, 0], [46, 162, 26, 0], [-82, 141, 24, 0], [80, 143, 26, 0], [-72, 112, 22, 1.57], [75, 114, 22, 1.57], [-96, 110, 24, 1.57], [96, 118, 24, 1.57]]) hedge(h[0], h[1], h[2], h[3]);
    for (let r = 0; r < 6; r++) { vines(-24, 141 + r * 3.2, 24, 0); vines(24, 140 + r * 3.2, 24, 0); }
    car(-50, 128, .4, true); car(50, 126, 1.1, true); tank(22, 162, .4); barrier(X0 - 3, 128, .2); barrier(X0 + 3.5, 124, -.15);
    wire(-30, 139, 9, .05); wire(36, 139, 9, -.05); wire(-60, 137, 9, .1); wire(64, 138, 9, -.1);
    for (const c of [[-14, 166, 3], [34, 158, 2.6], [-52, 140, 3], [54, 138, 2.8], [0, 146, 2.4], [-86, 152, 3]]) crater(c[0], c[1], c[2]);

    /* ------------------------------------------------------------ phase 1: the hill village (A) */
    church(4, 101);
    VIL.forEach((v, i) => building(v[0], v[1], v[2], v[3], v[4], pick([0xd9cdb2, 0xcfc2a4, 0xd6c9a8, 0xc7b896, 0xdcd2bc]), i % 4, R(.1, .45), pick([0x7a4a36, 0x6e4232, 0x845040])));
    block(31, 74, 12, 9, 3, 0xd2c6aa, [0, 1]); block(-27, 74, 10, 9, 2, 0xc9bc9e, [0, 1]);          // the inn and the town hall
    for (const w of [[-12, 98, 7, 1.57], [-12, 113, 8, 1.57], [14, 96, 7, 1.57], [14, 117, 8, 1.57], [-28, 116, 9, 0], [32, 120, 8, 0], [-18, 132, 9, 0], [18, 133, 10, 0], [36, 90, 7, 1.57], [-30, 90, 8, 0]]) stonewall(w[0], w[1], w[2], w[3]);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { const px = 16 + c * 1.6, pz = 99 + r * 2.4; at(px, pz, R(-.1, .1), gy(px, pz) - .05); B.conc.box(.7, R(.7, 1.0), .18, 0, .4, 0, { color: 0xa8a294, shade: R(.6, .9) }); }          // graveyard
    for (const sx of [-1, 1]) { sandbags(X0 + sx * 7, 98, 4.4, 1.57, 3); sandbags(X0 + sx * 7, 118, 4.4, 1.57, 3); }
    sandbags(-30, 104, 4.4, 1.57, 3); sandbags(44, 108, 4.4, 1.57, 3); sandbags(-24, 87, 5, 0, 3); sandbags(12, 87, 4, .2, 3);
    crate(-27, 95, 1.1, .3, true); crate(12, 121, 1.2, .1); drums(-26, 102, 3); drums(32, 103, 2); tires(10, 90); car(-32, 112, 1.5, true); car(22, 104, .3, false); truck(40, 89, .1, 0x6a6650);
    tree(-14, 79); tree(18, 79); tree(-46, 108); tree(48, 112); tree(-30, 130); tree(36, 131);
    lamp(X0 - 6.5, 100, 0, 0); lamp(X0 + 5.5, 124, Math.PI, 1); pole(-46, 94, .08, 0); pole(46, 96, -.1, 0);
    for (const t of TRENCH.slice(0, 2)) for (let s = 0; s < t.length - 1; s++) if (rng() < .8) { const a = t[s], b = t[s + 1]; sandbags((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 2.2, Math.hypot(b[0] - a[0], b[1] - a[1]) * .7, -Math.atan2(b[1] - a[1], b[0] - a[0]), 2); }
    // the river: two bridges, the ford, the dam upstream
    stoneBridge(X0, zC - 16.5, zC + 16.5, .5, 9);
    trussBridge(80, zE - 16.5, zE + 16.5, .5, 9);
    for (let i = 0; i < 9; i++) rock(-80 + R(-8, 8), zr(-80) + R(-7, 7), R(.5, 1.1));
    for (const sx of [-1, 1]) { barrier(X0 + sx * 8.5, zC + 20, .3 * sx); barrier(80 + sx * 8.5, zE - 20, -.3 * sx); }          // beside the bridge ends, not across them
    dam(DAMX, zr(DAMX), 19);
    pylon(100, 98, 0); pylon(100, 20, 0); pylon(102, -60, 0); pylon(104, -128, 0);

    /* ------------------------------------------------------------ the north bank: trenches, hedges, farms */
    for (const t of TRENCH.slice(2, 4)) for (let s = 0; s < t.length - 1; s++) if (rng() < .75) { const a = t[s], b = t[s + 1]; sandbags((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 2.2, Math.hypot(b[0] - a[0], b[1] - a[1]) * .7, -Math.atan2(b[1] - a[1], b[0] - a[0]), 2); }
    for (const h of [[-44, 10, 26, 0], [40, 12, 26, 0], [-24, -8, 18, .1], [24, -10, 18, -.1], [-104, 30, 22, 0], [108, 28, 22, 0]]) hedge(h[0], h[1], h[2], h[3]);
    field(-38, 0, 24, 14, .05); field(40, 2, 24, 14, -.05); field(-108, 8, 22, 18); field(112, -54, 24, 20);
    building(-40, -48, 10, 8, 1, 0xcfc2a4, 2, .6, true); building(-27, -52, 8, 7, 1, 0xd6c9a8, 1, .5, true); building(36, -50, 10, 9, 2, 0xc7b896, 0, .5, true); building(49, -44, 8, 7, 1, 0xd9cdb2, 3, .7);
    heli(14, 2, .7); car(X0 + 4.5, 10, .2, true); tank(-24, 16, -.4);
    for (const c of [[X0 + 6, 14, 3], [-30, 4, 2.8], [30, 6, 2.6], [-60, 36, 3], [56, 32, 2.6], [-8, -18, 2.6], [20, -20, 3]]) crater(c[0], c[1], c[2]);

    /* ------------------------------------------------------------ phase 2 west: the quarry works (B) */
    block(-56, -24, 11, 9, 2, 0xbfb7a5, [0, 1]);          // site office
    building(-68, -4, 12, 8, 1, 0xa7adb0, 1, .25);          // crusher shed
    const hx = -76, hz = -18;          // the ore hopper, fed by a conveyor up out of the pit
    at(hx, hz, 0, yB); for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.metal.box(.4, 8, .4, sx * 2.2, 4, sz * 2.2, { color: STEEL, ao: true }); pcol(sx * 2.2, sz * 2.2, .45, .45, 0, 8, 'metal'); }
    B.metal.cyl(2.8, 4, 0, 10, 0, { color: 0x8a8070, shade: .85, seg: 14 }); B.metal.cyl(2.8, 2.4, 0, 6.8, 0, { r2: .5, color: 0x7a7060, seg: 14 }); pcol(0, 0, 5, 5, 6, 12, 'metal');
    const cx0 = QX + 14, cz0 = QZ, cy0 = gy(cx0, cz0) + 1.2, cy1 = yB + 11;
    for (let i = 1; i < 6; i++) { const t = i / 6, px = cx0 + (hx - cx0) * t, pz = cz0 + (hz - cz0) * t, py = cy0 + (cy1 - cy0) * t, g0 = gy(px, pz); at(px, pz, Math.atan2(hx - cx0, hz - cz0) + Math.PI / 2, g0 - .2); for (const s of [-1, 1]) B.metal.box(.25, py - g0 + .2, .25, 0, (py - g0 + .2) / 2, s * .9, { color: STEEL }); pcol(0, 0, .4, 2.1, 0, Math.max(.6, py - g0 - .4), 'metal'); }
    at(0, 0, 0, 0); B.metal.limb(cx0, cy0, cz0, hx, cy1, hz, 1.8, .45, { color: 0x4e5250 });
    crane(-44, -44); container(-46, -8, 0, 2, 9, 0x8a3b2c); container(-44, -27, 1.57, 1, 6, 0x3f6a4a);
    truck(-92, 10, .3, 0x9a8a62); truck(-98, -2, 1.2, 0x9a8a62); tires(-70, -26); drums(-52, -14, 3); crate(-68, -24, 1.2, .3, true);
    hesco(-66, 4, 0, 6, 0x9c8a62); sandbags(-79, -9, 4.4, 1.57, 3); sandbags(-56, -2, 4.4, .3, 3); sandbags(-86, -16, 4.4, 1.57, 3); barrier(-80, 12, .2); barrier(-77, 16, -.2);
    for (let i = 0; i < 10; i++) { const a = R(0, 6.28), d = R(4, 16); rock(QX + Math.cos(a) * d, QZ + Math.sin(a) * d * .85, R(.6, 1.8)); }

    /* ------------------------------------------------------------ phase 2 east: the power station (C) */
    block(92, -2, 12, 10, 3, 0xbcbcb4, [1, 2]);          // control block
    building(72, -19, 24, 13, 2, 0xa7adb0, 1, .15, 0x5c6062);          // turbine hall
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const px = 64 + i * 6, pz = 0 + j * 5; at(px, pz, 0, yC); B.metal.box(2.6, 3.2, 3.4, 0, 1.6, 0, { color: 0x5a605e, shade: R(.7, .9), ao: true }); B.metal.cyl(.25, 2, 0, 4.2, 0, { color: 0x8a6a40, seg: 8 }); pcol(0, 0, 2.6, 3.4, 0, 3.2, 'metal'); }          // transformers
    wire(60, 2.5, 10, 1.57); wire(80, 2.5, 10, 1.57); wire(70, -3, 18, 0);
    watertower(100, -20); mast(56, -8, 16); fueltank(104, -12); fueltank(111, -2);
    cooling(122, -36, 12, 30); cooling(140, -6, 10, 26);
    hesco(66, 12, 0, 6, 0x8f8668); hesco(96, 12, 0, 5, 0x8f8668); sandbags(80, 9, 5, 0, 3); sandbags(85, -10, 4.4, 1.57, 3); sandbags(58, 2, 4.4, 1.57, 3);
    crate(88, -14, 1.2, .2, true); crate(88, 6, 1.1, .5); drums(64, -10, 3); car(100, 6, 1.4, true); truck(58, 10, .2, 0x5a6068);

    /* ------------------------------------------------------------ the ridge: passes and pillboxes */
    pillbox(-84, -84, Math.PI); pillbox(64, -84, Math.PI); pillbox(X0 - 14, -88, Math.PI); pillbox(X0 + 14, -88, Math.PI);
    for (const p of [[-74, -70], [74, -70], [X0, -74]]) { wire(p[0] - 9, p[1], 8, .1); wire(p[0] + 9, p[1], 8, -.1); }
    for (const t of [[-40, -88, 3], [40, -86, 3], [-110, -70, 3], [110, -66, 2.6]]) crater(t[0], t[1], t[2]);
    grove(-40, -76, 10, 9); grove(40, -74, 10, 9); grove(-118, -88, 12, 10); grove(120, -94, 12, 10);

    /* ------------------------------------------------------------ phase 3: the hilltop fortress (D) */
    const FW = 4.2;
    fortWall(-30.5, -108, -10, -108, FW); fortWall(2, -108, 22.5, -108, FW);          // south wall, the gate on the road
    fortWall(-30.5, -152, 22.5, -152, FW);
    fortWall(-34, -148.5, -34, -134, FW); fortWall(-34, -122, -34, -111.5, FW);          // west wall and gate
    fortWall(26, -148.5, 26, -134, FW); fortWall(26, -122, 26, -111.5, FW);          // east wall and gate
    for (const p of [[-34, -108], [26, -108], [-34, -152], [26, -152]]) block(p[0], p[1], 7, 7, 2, 0xa49f92, [0, 1, 2, 3]);          // corner blockhouses
    block(-20, -140, 14, 10, 2, 0xb3ac98, [1, 3]);          // the command post
    radome(12, -144); mast(18, -128, 20);
    for (const s of [-1, 1]) { sandbags(X0 + s * 6, -116, 5, 0, 3); sandbags(X0 + s * 12, -126, 4.4, 1.57, 3); }
    tent(10, -120, 0); tent(14.5, -120, 0); container(-24, -120, 1.57, 1, 6, 0x4d5340); container(17, -113, 0, 1, 6, 0x8c8a82);
    crate(0, -124, 1.2, .2, true); crate(-4, -132, 1.1, .5); crate(6, -134, 1.2, .1, true); drums(-28, -128, 3); drums(4, -146, 2); truck(-1, -146, 1.6, 0x4a4c36);
    for (const t of TRENCH.slice(4)) for (let s = 0; s < t.length - 1; s++) { const a = t[s], b = t[s + 1]; sandbags((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 2.2, Math.hypot(b[0] - a[0], b[1] - a[1]) * .75, -Math.atan2(b[1] - a[1], b[0] - a[0]), 2); }
    wire(-30, -90, 12, 0); wire(-14, -91, 8, 0); wire(12, -91, 10, 0); wire(32, -90, 12, 0);
    // the defenders' base behind it
    for (const tx of [-30, -24, 18, 24]) tent(tx, -176, 0, tx > 0 ? 0x6a6e52 : undefined);
    truck(-14, -173, 1.6, 0x4a4c36); crate(8, -180, 1.2, .3, true); mast(-40, -178, 12); drums(30, -180, 3); hesco(-50, -157, 0, 6, 0x8f8668); hesco(44, -157, 0, 6, 0x8f8668);
    for (const hp of [[-44, 168], [44, -168]]) { paint(3.2, .5, hp[0], hp[1]); paint(.5, 3.2, hp[0] - 1.35, hp[1]); paint(.5, 3.2, hp[0] + 1.35, hp[1]); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; paint(2, .45, hp[0] + Math.cos(a) * 5.5, hp[1] + Math.sin(a) * 5.5, Math.PI / 2 - a); } }

    /* ------------------------------------------------------------ woods on the hills, boulders, scattered cover */
    grove(-152, 150, 26, 26); grove(150, 150, 26, 24); grove(-150, 60, 22, 20); grove(158, 96, 18, 16); grove(-155, -20, 24, 24); grove(162, -60, 20, 18);
    grove(-150, -120, 24, 24); grove(150, -150, 24, 22); grove(-96, -150, 16, 12); grove(96, -112, 14, 10); grove(-122, 90, 12, 9); grove(118, 62, 10, 8);
    grove(-62, -62, 10, 7); grove(56, -98, 9, 6); grove(-100, 70, 9, 6); grove(58, 68, 8, 5);
    const keep = (x, z) => Math.abs(x - X0) < 8 || Math.abs(z - zr(x)) < 18 || PADS.some(p => Math.abs(x - p[0]) < p[2] / 2 + 3 && Math.abs(z - p[1]) < p[3] / 2 + 3) || Math.hypot(x - QX, z - QZ) < QR + 3 || (Math.abs(x + 4) < 50 && z < -94 && z > -186);
    for (let i = 0; i < 260; i++) { const x = R(-184, 184), z = R(-184, 184); if (keep(x, z)) continue; rock(x, z, R(.5, Math.abs(x) > 120 ? 3.2 : 2.2)); }
    at(0, 0, 0, 0); for (let i = 0; i < 40; i++) { const x = R(-170, 170), z = R(-170, 170); if (!keep(x, z)) rubble(x, z, 1.6, 5); }
    fire(22, gy(22, 162) + 2.2, 162, 1.5, true); fire(14, gy(14, 2) + 1.9, 2, 1.5, true); fire(-24, gy(-24, 16) + 2.2, 16, 1.4, false); fire(-50, gy(-50, 128) + 1.3, 128, 1.1, false); fire(-17, gy(-17, 122) + 3.5, 122, 1.3, false);
    smoke(-22, gy(-22, 108) + 6, 108, 2); smoke(72, yC + 7, -19, 2.2); smoke(-68, yB + 5, -4, 2.2);

    /* ------------------------------------------------------------ objectives, spawns, lanes */
    world.points = [{ id: 'A', x: -5, z: 104 }, { id: 'B', x: -60, z: -14 }, { id: 'C', x: 78, z: -10 }];
    world.bases = [{ x: X0, z: 172 }, { x: X0, z: -172 }]; world.intel = { x: -12, z: -130 }; world.start = { x: X0, z: 150, yaw: 0 };
    world.assault = {
      phases: [{ name: '山丘村落', zones: [{ id: 'A', x: -5, z: 104, r: 16 }] }, { name: '採石場與發電廠', zones: [{ id: 'B', x: -60, z: -14, r: 15 }, { id: 'C', x: 78, z: -10, r: 15 }] }, { name: '山頂要塞', zones: [{ id: 'D', x: -4, z: -130, r: 16 }] }],
      att: [{ x: X0, z: 170 }, { x: X0, z: 92 }, { x: X0, z: -14 }], def: [{ x: X0, z: 18 }, { x: X0, z: -54 }, { x: X0, z: -172 }],          // phase 1 defenders come back across the river
      pads: [{ x: -44, z: 168 }, { x: 44, z: -168 }], startDug: true,
      /* phase 1: the outer lanes swing round the knoll through the fields; phase 2: west fords the river, centre takes the stone bridge, east the
         steel bridge; phase 3: each lane climbs through its own pass in the ridge, the outer ones come at the fortress's side gates */
      lanes: [
        { att: [{ wp: [[-46, 146], [-38, 112]] }, { wp: [[X0, 140]] }, { wp: [[46, 146], [40, 112]] }],
          def: [{ wp: [], vwp: [[-30, 86]], hold: [-10, 104] }, { wp: [], hold: [4, 121] }, { wp: [], vwp: [[34, 86]], hold: [18, 104] }] },
        { att: [{ wp: [[-80, 84], [-80, 64], [-80, 22]], zone: 0 }, { wp: [[X0, 70], [X0, 26]] }, { wp: [[80, 84], [80, 74], [80, 32]], zone: 1 }],
          def: [{ wp: [], zone: 0 }, { wp: [] }, { wp: [], zone: 1 }] },
        { att: [{ wp: [[-76, -54], [-74, -88], [-48, -128]] }, { wp: [[X0, -60], [X0, -92]] }, { wp: [[72, -54], [74, -88], [40, -128]] }],
          def: [{ wp: [], hold: [-18, -126] }, { wp: [], hold: [-4, -116] }, { wp: [], hold: [10, -126] }] }
      ]
    };
  };
})();
