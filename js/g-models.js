'use strict';
/* g-models.js — merged vertex-coloured geometry (Batch), weapon models, first-person arms, soldier models.
   Every model is a handful of merged meshes, so detail (rail teeth, pouches, straps) costs no extra draw calls. */
(function () {
  const FACES = [[1, 0, 0, 0, 0, -1, 0, 1, 0], [-1, 0, 0, 0, 0, 1, 0, 1, 0], [0, 1, 0, 1, 0, 0, 0, 0, -1], [0, -1, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 1, 0, 0, 0, 1, 0], [0, 0, -1, -1, 0, 0, 0, 1, 0]];
  const CORN = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const _m = new THREE.Matrix4(), _pm = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _col = new THREE.Color();
  /* Parent transform (position on the ground + yaw) applied to everything pushed afterwards. */
  G.batchAt = function (x, z, ry, y) { _pm.makeRotationY(ry || 0); _pm.setPosition(x || 0, y || 0, z || 0); };

  class Batch {
    constructor(uv) { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.uv = uv || .3; }
    _begin(x, y, z, o) {
      _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'); _q.setFromEuler(_e);
      _m.compose(_v.set(x, y, z), _q, _one).premultiply(_pm);
      _col.setHex(o.color == null ? 0xffffff : o.color).convertSRGBToLinear();
      if (o.shade != null) _col.multiplyScalar(o.shade);
    }
    _push(u, v, k) { this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z); this.u.push(u, v); this.c.push(_col.r * k, _col.g * k, _col.b * k); }
    box(w, h, d, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o);
      const uvs = o.uv || this.uv, uo = Math.random(), vo = Math.random(), hw = w / 2, hh = h / 2, hd = d / 2;
      for (let f = 0; f < 6; f++) {
        if (f === 3 && !o.bottom) continue;
        const F = FACES[f], base = this.p.length / 3;
        const lu = Math.abs(F[3]) * w + Math.abs(F[4]) * h + Math.abs(F[5]) * d, lv = Math.abs(F[6]) * w + Math.abs(F[7]) * h + Math.abs(F[8]) * d;
        for (let k = 0; k < 4; k++) {
          const su = CORN[k][0], sv = CORN[k][1];
          _n.set(F[0], F[1], F[2]).transformDirection(_m);
          _v.set((F[0] + F[3] * su + F[6] * sv) * hw, (F[1] + F[4] * su + F[7] * sv) * hh, (F[2] + F[5] * su + F[8] * sv) * hd).applyMatrix4(_m);
          this._push(uo + su * lu * .5 * uvs, vo + sv * lv * .5 * uvs, (o.ao && f !== 2 && f !== 3 && sv < 0) ? .7 : 1);
        }
        this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    /* Cylinder along local Y (r at -Y, o.r2 at +Y). Rotate with rx/rz to lay it along Z or X. */
    cyl(r, len, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o);
      const seg = o.seg || 10, r2 = o.r2 == null ? r : o.r2, h = len / 2, uvs = o.uv || this.uv, base = this.p.length / 3, uo = Math.random(), fl = o.flip ? -1 : 1;
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * 6.2831853, ca = Math.cos(a), sa = Math.sin(a), u = uo + a * r * uvs;
        _n.set(ca * fl, 0, sa * fl).transformDirection(_m); _v.set(ca * r, -h, sa * r).applyMatrix4(_m); this._push(u, 0, 1);
        _n.set(ca * fl, 0, sa * fl).transformDirection(_m); _v.set(ca * r2, h, sa * r2).applyMatrix4(_m); this._push(u, len * uvs, 1);
      }
      for (let i = 0; i < seg; i++) { const a = base + i * 2; if (o.flip) this.i.push(a, a + 3, a + 1, a, a + 2, a + 3); else this.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      if (o.open) return;          // a tube: no end caps (o.flip turns it inside out, for the inner wall)
      for (let top = 0; top < 2; top++) {
        const rr = top ? r2 : r; if (rr < 1e-5) continue;
        const yy = top ? h : -h, cb = this.p.length / 3;
        _n.set(0, top ? 1 : -1, 0).transformDirection(_m); _v.set(0, yy, 0).applyMatrix4(_m); this._push(uo, 0, 1);
        for (let i = 0; i <= seg; i++) { const a = i / seg * 6.2831853; _n.set(0, top ? 1 : -1, 0).transformDirection(_m); _v.set(Math.cos(a) * rr, yy, Math.sin(a) * rr).applyMatrix4(_m); this._push(uo + Math.cos(a) * rr * uvs, Math.sin(a) * rr * uvs, 1); }
        for (let i = 0; i < seg; i++) { if (top) this.i.push(cb, cb + 2 + i, cb + 1 + i); else this.i.push(cb, cb + 1 + i, cb + 2 + i); }
      }
    }
    /* Box stretched between two points (a limb, a strap, a belt). */
    limb(ax, ay, az, bx, by, bz, w, d, o) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz) || 1e-6, q = Object.assign({}, o);
      q.rx = Math.acos(G.clamp(dy / L, -1, 1)); q.ry = Math.atan2(dx, dz);
      this.box(w, L, d, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, q);
    }
    /* One flat convex face from local points [[x,y,z],...]; turned to face away from the reference point (cx, cy, cz). Newell normal, fan triangles. */
    _face(pts, cx, cy, cz, uvs) {
      let nx = 0, ny = 0, nz = 0, fx = 0, fy = 0, fz = 0; const n = pts.length;
      for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); fx += a[0]; fy += a[1]; fz += a[2]; }
      const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
      nx /= l; ny /= l; nz /= l; fx /= n; fy /= n; fz /= n;
      if (nx * (fx - cx) + ny * (fy - cy) + nz * (fz - cz) < 0) { pts = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), base = this.p.length / 3, uo = Math.random(), vo = Math.random();
      for (const q of pts) {
        _n.set(nx, ny, nz).transformDirection(_m); _v.set(q[0], q[1], q[2]).applyMatrix4(_m);
        const u = ay >= ax && ay >= az ? q[0] : ax >= az ? q[2] : q[0], v = ay >= ax && ay >= az ? q[2] : q[1];
        this._push(uo + u * uvs, vo + v * uvs, 1);
      }
      for (let i = 1; i < n - 1; i++) this.i.push(base, base + i, base + i + 1);
    }
    /* Faceted solid between two plan-view outlines: bot at height y0, top at y1, each a convex list of [x, z] with the same number of points.
       Sloped armour, wedge turrets, tapered hulls. */
    loft(bot, y0, top, y1, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o);
      const n = bot.length, uvs = o.uv || this.uv; let cx = 0, cz = 0;
      for (let i = 0; i < n; i++) { cx += bot[i][0] + top[i][0]; cz += bot[i][1] + top[i][1]; }
      cx /= 2 * n; cz /= 2 * n; const cy = (y0 + y1) / 2;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; this._face([[bot[i][0], y0, bot[i][1]], [bot[j][0], y0, bot[j][1]], [top[j][0], y1, top[j][1]], [top[i][0], y1, top[i][1]]], cx, cy, cz, uvs); }
      this._face(top.map(q => [q[0], y1, q[1]]), cx, cy - 1, cz, uvs);
      if (o.bottom) this._face(bot.map(q => [q[0], y0, q[1]]), cx, cy + 1, cz, uvs);
    }
    /* Side profile [[z, y], ...] (convex) pushed out across width w along X: hulls, skirts, sloped plates. */
    prismX(prof, w, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o);
      const n = prof.length, h = w / 2, uvs = o.uv || this.uv; let cz = 0, cy = 0; for (const q of prof) { cz += q[0]; cy += q[1]; } cz /= n; cy /= n;
      for (let i = 0; i < n; i++) { const a = prof[i], b = prof[(i + 1) % n]; if (!o.bottom && a[1] === b[1] && a[1] <= cy && Math.abs(a[1] - Math.min(...prof.map(q => q[1]))) < 1e-6) continue; this._face([[-h, a[1], a[0]], [h, a[1], a[0]], [h, b[1], b[0]], [-h, b[1], b[0]]], 0, cy, cz, uvs); }
      this._face(prof.map(q => [h, q[1], q[0]]), 0, cy, cz, uvs); this._face(prof.map(q => [-h, q[1], q[0]]), 0, cy, cz, uvs);
    }
    /* ---- rounded primitives. All of them build a grid of local points P[row][col] (rows along the length, cols around, the last col
       repeating the first) with one centre per row; normals are smoothed from the neighbours and turned to face away from the row centre
       (or along the axis at a pole), and each quad is wound to match. */
    _grid(P, ctr, o) {
      const R = P.length, C = P[0].length, S = C - 1, uvs = o.uv || this.uv, base = this.p.length / 3, NL = [];
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const ax = sub(ctr[R - 1], ctr[0]), al = Math.hypot(ax[0], ax[1], ax[2]) || 1; ax[0] /= al; ax[1] /= al; ax[2] /= al;
      const V = [0]; for (let r = 1; r < R; r++) { const d = sub(P[r][0], P[r - 1][0]); V.push(V[r - 1] + Math.hypot(d[0], d[1], d[2])); }
      for (let r = 0; r < R; r++) {
        let ua = 0;
        for (let c = 0; c < C; c++) {
          const p = P[r][c]; if (c) { const d = sub(p, P[r][c - 1]); ua += Math.hypot(d[0], d[1], d[2]); }
          let n = crs(sub(P[Math.min(r + 1, R - 1)][c], P[Math.max(r - 1, 0)][c]), sub(P[r][(c + 1) % S], P[r][(c - 1 + S) % S])), l = Math.hypot(n[0], n[1], n[2]);
          if (l < 1e-10) n = r === 0 ? [-ax[0], -ax[1], -ax[2]] : r === R - 1 ? ax.slice() : sub(p, ctr[r]);
          else if (dot(n, sub(p, ctr[r])) < 0) n = [-n[0], -n[1], -n[2]];
          l = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; NL.push(n);
          _n.set(n[0], n[1], n[2]).transformDirection(_m); _v.set(p[0], p[1], p[2]).applyMatrix4(_m); this._push(ua * uvs, V[r] * uvs, o.ao && r === 0 ? .75 : 1);
        }
      }
      for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
        const a = r * C + c, b = a + 1, d = a + C, e = d + 1, f = crs(sub(P[r + 1][c + 1], P[r][c]), sub(P[r + 1][c], P[r][c + 1]));
        const nn = [NL[a][0] + NL[b][0] + NL[d][0] + NL[e][0], NL[a][1] + NL[b][1] + NL[d][1] + NL[e][1], NL[a][2] + NL[b][2] + NL[d][2] + NL[e][2]];
        if (dot(f, nn) < 0) this.i.push(base + a, base + b, base + d, base + b, base + e, base + d); else this.i.push(base + a, base + d, base + b, base + b, base + d, base + e);
      }
    }
    /* surface of revolution about local Y: prof = [[radius, y], ...] from bottom to top (radius 0 closes a pole); o.sx / o.sz squash it to an ellipse */
    lathe(prof, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o); const seg = o.seg || 12, sx = o.sx || 1, sz = o.sz || 1, P = [], ctr = [];
      for (const q of prof) { const row = []; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.2831853; row.push([Math.cos(a) * q[0] * sx, q[1], -Math.sin(a) * q[0] * sz]); } P.push(row); ctr.push([0, q[1], 0]); }
      this._grid(P, ctr, o);
    }
    /* capsule along local Y: radius r at the bottom, o.r2 at the top, len between the two sphere centres */
    capsule(r, len, x, y, z, o) {
      o = o || {}; const r2 = o.r2 == null ? r : o.r2, k = o.rings || 3, h = len / 2, prof = [];
      for (let i = 0; i <= k; i++) { const a = -HP + i / k * HP; prof.push([Math.cos(a) * r, -h + Math.sin(a) * r]); }
      for (let i = 0; i <= k; i++) { const a = i / k * HP; prof.push([Math.cos(a) * r2, h + Math.sin(a) * r2]); }
      this.lathe(prof, x, y, z, o);
    }
    /* tapered capsule between two points: a limb, a strap, a gun barrel */
    capTo(ax, ay, az, bx, by, bz, r, r2, o) {
      const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz) || 1e-6, q = Object.assign({}, o); q.r2 = r2 == null ? r : r2;
      q.rx = Math.acos(G.clamp(dy / L, -1, 1)); q.ry = Math.atan2(dx, dz);
      this.capsule(r, L, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, q);
    }
    /* ellipsoid with radii rx, ry, rz; o.from (latitude 0 = equator .. -1 = bottom pole) cuts it into a dome, o.to likewise at the top */
    ellipsoid(rx, ry, rz, x, y, z, o) {
      o = o || {}; const k = o.rings || 6, a0 = (o.from == null ? -1 : o.from) * HP, a1 = (o.to == null ? 1 : o.to) * HP, prof = [];
      if (o.from != null && o.from > -1) prof.push([0, Math.sin(a0) * ry]);          // a flat bottom under a dome
      for (let i = 0; i <= k; i++) { const a = a0 + (a1 - a0) * i / k; prof.push([Math.cos(a), Math.sin(a) * ry]); }
      const q = Object.assign({}, o); q.sx = rx; q.sz = rz; this.lathe(prof, x, y, z, q);
    }
    /* smooth body swept along local Z through stations [[z, w, h, cy], ...]: superellipse sections (o.e = 2 round .. 8 nearly square), poles where w = 0.
       Fuselages, booms, nacelles, pouches, rounded armour. */
    sweep(st, x, y, z, o) {
      o = o || {}; this._begin(x, y, z, o); const seg = o.seg || 16, e = 2 / (o.e || 2), P = [], ctr = [];
      for (const s of st) {
        const row = [], cy = s[3] || 0, cx = s[4] || 0;
        for (let i = 0; i <= seg; i++) { const a = i / seg * 6.2831853, ca = Math.cos(a), sa = Math.sin(a); row.push([cx + s[1] / 2 * Math.sign(ca) * Math.pow(Math.abs(ca), e), cy + s[2] / 2 * Math.sign(sa) * Math.pow(Math.abs(sa), e), s[0]]); }
        P.push(row); ctr.push([cx, cy, s[0]]);
      }
      this._grid(P, ctr, o);
    }
    /* bevelled box: rounded-square section (o.e) with chamfered ends, b = bevel size */
    rbox(w, h, d, x, y, z, o) {
      o = o || {}; const b = Math.min(o.b == null ? .2 * Math.min(w, h, d) : o.b, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3), q = Object.assign({ e: 6, seg: 16 }, o);
      this.sweep([[-d / 2, 0, 0], [-d / 2, w - 2 * b, h - 2 * b], [-d / 2 + b, w, h], [d / 2 - b, w, h], [d / 2, w - 2 * b, h - 2 * b], [d / 2, 0, 0]], x, y, z, q);
    }
    geo() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
      g.computeBoundingSphere(); return g;
    }
    mesh(mat) { const m = new THREE.Mesh(this.geo(), mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; return m; }
  }
  G.Batch = Batch;

  let MM = null;
  function mats() {
    if (MM) return MM;
    MM = {
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: .72 }),          // gunmetal: reflects the sky now that there is an environment map
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, metalness: .03 }),
      cloth: new THREE.MeshStandardMaterial({ map: G.tex.camo, vertexColors: true, roughness: .93 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
      lens: new THREE.MeshStandardMaterial({ color: G.col(0x8fc0d8), roughness: .1, metalness: .5, transparent: true, opacity: .2 })
    };
    return MM;
  }
  const C = { steel: 0x393d42, dark: 0x222427, black: 0x131416, poly: 0x31342c, polyD: 0x22241e, wood: 0x80502a, woodD: 0x5a3418, tan: 0x96855e, tanD: 0x77694b,
    brass: 0xc09a40, rubber: 0x161616, od: 0x4c523a, red: 0xc23a2a, glass: 0x0e1820, glove: 0x27282b };
  const HP = Math.PI / 2;

  /* ------------------------------------------------------------------ weapons
     Barrel points down -Z, receiver centred on the origin. userData: muzzle, sightY, mag / pump / bolt meshes, left arm. */
  G.buildGun = function (def, att, opts) {
    att = att || {}; opts = opts || {};
    const M = mats(), s = def.shape, kind = s.kind, pistol = kind === 'pistol', g = new THREE.Group();
    G.batchAt(0, 0, 0);
    const BM = new Batch(), BP = new Batch(), BG = new Batch(), BMag = new Batch(), BBolt = new Batch();
    const F = { poly: [C.poly, C.polyD], wood: [C.wood, C.woodD], tan: [C.tan, C.tanD], dark: [C.dark, C.black], od: [C.od, 0x3a3f2c] }[s.furn] || [C.poly, C.polyD];
    const O = (c, o) => { const r = o ? Object.assign({}, o) : {}; r.color = c; return r; };
    const mb = (w, h, d, x, y, z, c, o) => BM.box(w, h, d, x, y, z, O(c == null ? C.steel : c, o));
    const pb = (w, h, d, x, y, z, c, o) => BP.box(w, h, d, x, y, z, O(c == null ? F[0] : c, o));
    const mcz = (r, len, x, y, z, c, o) => { const q = O(c == null ? C.steel : c, o); q.rx = HP; BM.cyl(r, len, x, y, z, q); };
    const pin = (r, len, y, z, c) => BM.cyl(r, len, 0, y, z, { color: c == null ? C.black : c, rz: HP, seg: 8 });
    const rail = (y, z0, z1, w) => { mb(w, .005, z1 - z0, 0, y + .0025, (z0 + z1) / 2, C.dark); for (let z = z0 + .006; z < z1 - .004; z += .012) mb(w, .004, .006, 0, y + .007, z, C.black); };
    const W = s.body[0], H = s.body[1], L = s.body[2], ext = att.mag === 'ext', fast = att.mag === 'fast', wood = s.furn === 'wood';
    let front, muzzleZ, railY, by, gw = 0, gh = 0, gl = 0, br = .008, bl = 0, magPos = null, magTilt = 0, boltPos = null, grip;
    if (pistol) {
      const fy = -H * .72;
      mb(W, H, L, 0, 0, 0, s.furn === 'dark' ? C.steel : C.dark);
      for (let i = 0; i < 5; i++) mb(W + .0016, H * .62, .004, 0, -.001, L / 2 - .016 - i * .009, C.black);
      mb(W * .62, .004, L * .2, 0, H / 2 + .0005, -L * .08, C.steel); mb(.002, H * .34, L * .2, W / 2 + .0006, H * .18, -L * .08, C.black);
      mcz(.0058, .022, 0, .002, -L / 2 - .008);
      mb(W * .5, .012, .012, 0, H * .1, L / 2 + .004, C.black);
      pb(W * .94, H * .55, L * .9, 0, fy, .006);
      pb(W * .9, H * .3, L * .3, 0, fy - H * .2, -L * .26, F[1]);
      for (let i = 0; i < 3; i++) pb(W * .96, .004, .006, 0, fy - H * .37, -L * .36 + i * .012, C.black);
      pb(W * .96, .108, .05, 0, fy - .056, L / 2 - .04, null, { rx: -.22 }); pb(W * 1.03, .07, .03, 0, fy - .06, L / 2 - .036, F[1], { rx: -.22 });
      pb(.006, .004, .05, 0, fy - .048, L / 2 - .1); pb(.006, .03, .004, 0, fy - .034, L / 2 - .124);
      mb(.004, .02, .005, 0, fy - .028, L / 2 - .092, C.steel, { rx: .25 });
      const mh = ext ? .06 : .014;
      BMag.box(W * .78, .11, .04, 0, .05, 0, { color: C.dark }); BMag.box(W * .92, mh, .047, 0, -mh / 2, 0, { color: fast ? C.tan : C.black });
      magPos = [0, fy - .112, L / 2 - .03]; magTilt = -.22;
      front = -L / 2; muzzleZ = -L / 2 - .019; railY = H / 2; by = .002; grip = [0, fy - .06, L / 2 - .036];
    } else {
      gw = s.guard[0]; gh = s.guard[1]; gl = s.guard[2]; br = s.barrel[0]; bl = s.barrel[1]; by = .01; front = -L / 2 - gl; muzzleZ = front - bl;
      railY = H / 2 + (kind === 'lmg' ? .026 : .011); grip = [0, -H / 2 - .05, L / 2 - .042];
      mb(W, H * .56, L, 0, H * .22, 0, C.steel); mb(W * .94, H * .5, L * .84, 0, -H * .24, L * .05, C.dark);
      mb(.003, H * .2, L * .26, W / 2 + .0008, H * .22, -L * .06, C.black); mb(.002, H * .1, L * .1, W / 2 + .0016, H * .22, -L * .1, C.brass);
      mb(W * .46, .01, .03, 0, H * .42, L / 2 + .008, C.black); mb(.004, .012, .022, -W / 2 - .001, -H * .1, L * .22, C.black, { rx: .5 });
      pin(.004, W + .004, -H * .2, L * .3); pin(.004, W + .004, -H * .2, -L * .25);
      if (kind !== 'lmg') rail(H / 2, -L * .46, L * .46, W * .46);
      mb(.005, .004, .07, 0, -H / 2 - .05, L / 2 - .112, C.dark); mb(.005, .03, .004, 0, -H / 2 - .036, L / 2 - .146, C.dark); mb(.004, .022, .005, 0, -H / 2 - .02, L / 2 - .105, C.steel, { rx: .3 });
      pb(.031, .1, .044, 0, -H / 2 - .045, L / 2 - .045, null, { rx: -.3 }); pb(.033, .01, .05, 0, -H / 2 - .094, L / 2 - .03, F[1], { rx: -.3 });
      if (gl > .03) {
        pb(gw, gh, gl, 0, .004, -L / 2 - gl / 2);
        const nv = Math.max(2, Math.floor(gl / .045));
        for (let i = 0; i < nv; i++) pb(gw + .0016, gh * .24, .026, 0, .01, -L / 2 - gl * (i + .5) / nv, F[1]);
        if (wood) { mcz(.011, gl * .92, 0, gh / 2 + .01, -L / 2 - gl / 2); pb(gw * .9, .012, gl * .5, 0, gh / 2 + .004, -L / 2 - gl * .4, C.woodD); }
        else { rail(gh / 2 + .004, -L / 2 - gl * .97, -L / 2 - .006, gw * .42); mb(gw * .36, .005, gl * .5, 0, -gh / 2 + .0015, -L / 2 - gl * .6, C.dark); }
        mb(gw * 1.04, gh * 1.04, .012, 0, .004, front + .004, C.dark);
      }
      mcz(br, gl + bl + .02, 0, by, -L / 2 - (gl + bl) / 2, C.steel, { seg: 12 });
      if (bl > .09 && kind !== 'shotgun') mb(.02, .026, .026, 0, by + .004, front - .035, C.dark);
      if (kind === 'rifle') {
        const mg = s.mag, mh = mg[1] * (ext ? 1.4 : 1), mz0 = -L / 2 + mg[2] / 2 + .035;
        BMag.box(mg[0], mh, mg[2], 0, -mh / 2, 0, { color: fast ? C.tanD : C.dark });
        for (const k of [.3, .55, .8]) BMag.box(mg[0] + .002, .004, mg[2] * .9, 0, -mh * k, 0, { color: C.black });
        BMag.box(mg[0] + .004, .012, mg[2] + .004, 0, -mh - .004, 0, { color: fast ? C.tan : C.black });
        if (fast) BMag.box(.006, .03, mg[2] * .5, 0, -mh - .022, 0, { color: C.tan });
        magPos = [0, -H / 2 + .014, mz0]; magTilt = mg[3];
        mb(W * .97, H * .3, mg[2] + .016, 0, -H / 2 - .012, mz0, C.dark);
      } else if (kind === 'lmg') {
        const k = ext ? 1.25 : 1;
        BMag.box(.1 * k, .11 * k, .13 * k, 0, -.055 * k, 0, { color: C.od }); BMag.box(.102 * k, .012, .132 * k, 0, -.004, 0, { color: C.black }); BMag.box(.03, .05, .004, 0, -.05 * k, .066 * k, { color: C.black });
        magPos = [-.014, -H / 2 + .01, -L / 2 + .1];
        for (let i = 0; i < 5; i++) mb(.011, .011, .022, -W / 2 - .004 - i * .006, H * .2 - i * .012, -L / 2 + .1, C.brass);
        mb(W * .92, .022, L * .55, 0, H / 2 + .012, -L * .18, C.dark); mb(W * .5, .006, L * .5, 0, H / 2 + .024, -L * .18, C.black);
        for (let i = 0; i < 5; i++) mb(.03, .004, .012, 0, by + br + .012, front - .03 - i * .045, C.dark);
      } else if (kind === 'shotgun') {
        const tl = (ext ? .95 : .78) * bl;
        mcz(.013, tl, 0, -.02, -L / 2 - tl / 2); mcz(.015, .012, 0, -.02, -L / 2 - tl - .004, C.dark);
        BMag.box(.046, .044, .13, 0, 0, 0, { color: F[0] }); for (let i = 0; i < 6; i++) BMag.box(.048, .03, .006, 0, 0, -.05 + i * .02, { color: F[1] });
        magPos = [0, -.02, -L / 2 - .15];
        mb(.003, .06, .11, -W / 2 - .002, -.008, L * .3 - .036, C.black);
        for (let i = 0; i < 4; i++) BM.cyl(.0095, .05, -W / 2 - .011, -.008, L * .3 - i * .024, { color: C.red, seg: 8 });
        mb(.022, .034, .012, 0, by - .012, front - bl * .5, C.dark);
      } else if (kind === 'sniper') {
        const mh = .045 * (ext ? 1.7 : 1);
        BMag.box(.03, mh, .075, 0, -mh / 2, 0, { color: fast ? C.tanD : C.dark }); BMag.box(.034, .01, .08, 0, -mh - .003, 0, { color: C.black });
        magPos = [0, -H / 2 + .012, -L / 2 + .085];
        BBolt.cyl(.0075, .09, 0, 0, 0, { rx: HP, color: C.steel, seg: 8 }); BBolt.box(.05, .008, .008, .026, -.008, .03, { color: C.steel, rz: -.45 }); BBolt.cyl(.0095, .02, .05, -.02, .03, { color: C.black, seg: 8 });
        boltPos = [W / 2 - .012, H * .3, L / 2 - .07];
        mb(.012, .012, .02, 0, -gh / 2 - .004, front + .05, C.black);
      } else if (kind === 'launcher') {       // shoulder tube: rear venturi, shoulder pad, fore grip, warhead that seats in the muzzle
        mcz(.047, .52, 0, by, L / 2 + .2, C.od, { seg: 14 }); mcz(.058, .1, 0, by, L / 2 + .47, C.dark, { r2: .076, seg: 14 }); mcz(.051, .025, 0, by, muzzleZ + .02, C.black, { seg: 14 });
        mcz(.05, .03, 0, by, -L / 2 - .1, C.black, { seg: 14 }); pb(.05, .05, .13, 0, by - .06, L / 2 + .26, C.rubber); pb(.03, .09, .04, 0, -H / 2 - .05, -L / 2 - .14, C.polyD, { rx: -.2 });
        BMag.cyl(.037, .16, 0, 0, 0, { rx: HP, color: C.od, seg: 12 }); BMag.cyl(.006, .13, 0, 0, -.145, { rx: HP, r2: .037, color: C.dark, seg: 12 }); BMag.cyl(.02, .1, 0, 0, .13, { rx: HP, color: C.steel, seg: 8 });
        magPos = [0, by, muzzleZ - .06];
      } else if (kind === 'flamer') {         // fuel bottles under the barrel, hose, flared nozzle with a pilot flame
        BP.cyl(.052, .3, 0, -H / 2 - .075, -L / 2 - .12, { rx: HP, color: C.od, seg: 12 }); BP.cyl(.03, .2, .062, -H / 2 - .03, -L / 2 - .1, { rx: HP, color: C.red, seg: 10 });
        mcz(.012, .04, 0, -H / 2 - .075, -L / 2 - .29, C.steel); mb(.012, .012, .2, -.03, -H / 2 - .02, L * .1, C.rubber, { rx: .25 });
        for (let i = 0; i < 4; i++) mcz(br + .012, .012, 0, by, front - .04 - i * .05, C.dark, { seg: 10 });
        mcz(.024, .07, 0, by, muzzleZ - .02, C.dark, { r2: .014, seg: 12 }); BG.box(.012, .012, .012, 0, by - .034, muzzleZ - .03, { color: 0xffa030 }); mb(.006, .03, .006, 0, by - .02, muzzleZ - .03, C.steel);
        muzzleZ -= .05;
      }
      if (s.stock) {
        const sl = s.stock, st = att.stock || 'std', z0 = L / 2;
        if (kind === 'sniper' || wood) {
          const col = wood ? C.wood : F[0], colD = wood ? C.woodD : F[1], hk = st === 'heavy' ? 1.2 : st === 'light' ? .8 : 1;
          pb(.034 * hk, .058 * hk, sl, 0, -.016, z0 + sl / 2, col, { rx: -.07 }); pb(.036 * hk, .1 * hk, sl * .42, 0, -.04, z0 + sl * .76, col);
          pb(.04 * hk, .12 * hk, .02, 0, -.04, z0 + sl + .006, C.rubber);
          if (st === 'heavy' || kind === 'sniper') pb(.03, .022, sl * .45, 0, .022, z0 + sl * .5, colD);
          if (st === 'light') pb(.04, .04, sl * .26, 0, -.05, z0 + sl * .72, C.black);
        } else if (st === 'light') {
          mcz(.007, sl, W * .25, .012, z0 + sl / 2); mcz(.007, sl, -W * .25, .012, z0 + sl / 2); pb(.04, .1, .016, 0, -.02, z0 + sl, C.rubber);
        } else {
          const hk = st === 'heavy' ? 1.18 : 1;
          mcz(.0125, sl * .86, 0, .008, z0 + sl * .43, C.dark);
          pb(.036 * hk, .062 * hk, sl * .6, 0, -.006, z0 + sl * .68); pb(.03 * hk, .05, sl * .3, 0, -.05, z0 + sl * .82, F[1], { rx: .35 });
          pb(.04 * hk, .115 * hk, .018, 0, -.026, z0 + sl + .004, C.rubber); mb(.008, .012, .02, 0, -.045, z0 + sl * .42, C.black);
          if (st === 'heavy') pb(.03, .02, sl * .42, 0, .034, z0 + sl * .66, F[1]);
        }
      }
    }
    // muzzle device
    const mz = att.muzzle || 'none', muzzle0 = muzzleZ;
    if (mz === 'supp') {
      const sl2 = pistol ? .12 : .17, r = pistol ? .016 : .021, zc = muzzleZ - sl2 / 2 + .012;
      mcz(r, sl2, 0, by, zc, C.dark, { seg: 14 }); mcz(r + .0015, .014, 0, by, zc + sl2 / 2 - .01, C.black, { seg: 14 }); mcz(r + .0015, .01, 0, by, zc - sl2 / 2 + .006, C.black, { seg: 14 });
      for (let i = 1; i < 4; i++) mcz(r + .0008, .004, 0, by, zc - sl2 / 2 + i * sl2 / 4, C.black, { seg: 14 });
      muzzleZ -= sl2 - .012;
    } else if (mz === 'comp') { mcz(.016, .05, 0, by, muzzleZ - .018); for (let i = 0; i < 3; i++) mb(.02, .012, .006, 0, by + .012, muzzleZ - .004 - i * .013, C.black); muzzleZ -= .043; }
    else if (mz === 'brake' || mz === 'choke') { mb(.036, .028, .05, 0, by, muzzleZ - .018); for (let i = 0; i < 2; i++) mb(.038, .012, .01, 0, by, muzzleZ - .008 - i * .02, C.black); muzzleZ -= .043; }
    else if (!pistol && kind !== 'launcher' && kind !== 'flamer') { mcz(br * 1.6, .034, 0, by, muzzleZ + .012, C.dark); mb(br * 3.4, .003, .016, 0, by, muzzleZ + .008, C.black); mb(.003, br * 3.4, .016, 0, by, muzzleZ + .008, C.black); }
    // underbarrel
    const un = att.under || 'none', uy = pistol ? -H * 1.07 : (kind === 'shotgun' ? -.044 : -gh / 2 + .004), uz = pistol ? -L * .24 : (kind === 'shotgun' ? -L / 2 - .15 : front + gl * .45);
    let support = [0, uy - .02, uz];
    if (un === 'vgrip') { BP.cyl(.013, .085, 0, uy - .045, uz, { color: C.polyD, r2: .0105, seg: 10 }); pb(.03, .008, .03, 0, uy - .002, uz, C.black); support = [0, uy - .05, uz]; }
    else if (un === 'agrip') { pb(.027, .03, .09, 0, uy - .013, uz, C.polyD, { rx: .42 }); pb(.027, .012, .05, 0, uy - .006, uz + .05, C.polyD); }
    else if (un === 'laser') {
      const lx = pistol ? 0 : gw / 2 + .012, ly = pistol ? uy - .006 : .006, lz = pistol ? uz : front + .07;
      mb(.02, .02, .05, lx, ly, lz, C.black); mb(.022, .006, .02, lx, ly + .012, lz, C.dark); BG.box(.009, .009, .003, lx, ly, lz - .0265, { color: 0xff3020 });
    } else if (un === 'bipod') {
      for (const sx of [-1, 1]) { mb(.007, .007, .2, sx * .02, uy - .012, front + .13, C.black, { rx: -.05 }); mb(.012, .012, .02, sx * .02, uy - .02, front + .235, C.rubber); }
      mb(.05, .014, .024, 0, uy - .004, front + .04, C.dark);
    }
    // sights and optics
    const op = att.optic || 'none', oz = pistol ? L / 2 - .05 : L / 2 - .09;
    let sightY;
    if (op === 'reddot' || op === 'holo') {
      const holo = op === 'holo', hw = holo ? .021 : .0155, hh = holo ? .036 : .03, cy = railY + hh / 2 + .012;
      mb(hw * 2 + .006, .012, holo ? .07 : .042, 0, railY + .006, oz + (holo ? .012 : 0), C.black);
      mb(.003, hh, .026, hw, cy, oz - .006, C.black); mb(.003, hh, .026, -hw, cy, oz - .006, C.black); mb(hw * 2 + .003, .003, .026, 0, cy + hh / 2, oz - .006, C.black);
      if (holo) { mb(hw * 2 + .004, .02, .03, 0, railY + .018, oz + .03, C.dark); mb(.004, .008, .012, hw + .004, railY + .018, oz + .03, C.steel); }
      else BM.cyl(.006, .01, hw + .005, railY + .012, oz, { color: C.steel, rz: HP, seg: 8 });
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, hh), M.lens); lens.position.set(0, cy, oz - .008); g.add(lens);
      BG.cyl(holo ? .0007 : .0011, .0002, 0, cy, oz - .0086, { rx: HP, color: 0xff2a1a, seg: 12 });
      if (holo) for (let i = 0; i < 20; i++) { const a = i / 20 * 6.2832; BG.box(.0016, .0007, .0002, Math.cos(a) * .0046, cy + Math.sin(a) * .0046, oz - .0086, { rz: a + HP, color: 0xff2a1a }); }
      sightY = cy;
    } else if (op === 'x4') {
      const cy = railY + .032;
      mb(.022, .016, .06, 0, railY + .008, 0, C.black); pin(.005, .034, railY + .008, -.02, C.steel); pin(.005, .034, railY + .008, .02, C.steel);
      mcz(.019, .11, 0, cy, 0, C.dark, { seg: 14 }); mcz(.025, .04, 0, cy, -.072, C.dark, { r2: .019, seg: 14 }); mcz(.022, .024, 0, cy, .066, C.black, { seg: 14 });
      mcz(.0165, .002, 0, cy, .0785, C.glass, { seg: 14 }); mcz(.021, .002, 0, cy, -.0925, C.glass, { seg: 14 });
      BG.box(.004, .003, .07, 0, cy + .02, -.005, { color: 0xff3a20 }); BM.cyl(.008, .014, 0, cy + .024, .03, { color: C.black, seg: 8 });
      sightY = cy;
    } else if (op === 'x8') {
      const cy = railY + .036;
      for (const z of [-.075, .055]) { mb(.02, .022, .018, 0, railY + .011, z, C.black); mcz(.0165, .018, 0, cy, z, C.black, { seg: 14 }); }
      mcz(.014, .3, 0, cy, -.02, C.dark, { seg: 14 }); mcz(.027, .085, 0, cy, -.2, C.dark, { r2: .015, seg: 14 }); mcz(.0275, .03, 0, cy, -.255, C.black, { seg: 14 });
      mcz(.021, .06, 0, cy, .15, C.dark, { seg: 14 }); mcz(.0225, .012, 0, cy, .178, C.black, { seg: 14 });
      mcz(.018, .002, 0, cy, .1845, C.glass, { seg: 14 }); mcz(.024, .002, 0, cy, -.2705, C.glass, { seg: 14 });
      BM.cyl(.009, .022, 0, cy + .022, -.02, { color: C.black, seg: 10 }); BM.cyl(.009, .022, .022, cy, -.02, { color: C.black, rz: HP, seg: 10 });
      sightY = cy;
    } else if (pistol) {
      mb(.005, .008, .007, .0075, railY + .004, L / 2 - .012, C.black); mb(.005, .008, .007, -.0075, railY + .004, L / 2 - .012, C.black); mb(.0035, .008, .006, 0, railY + .004, -L / 2 + .012, C.black);
      for (const sx of [-1, 1]) BG.box(.002, .002, .0005, sx * .0075, railY + .0055, L / 2 - .0082, { color: 0x9dffb0 });
      BG.box(.002, .002, .0005, 0, railY + .0055, -L / 2 + .0153, { color: 0x9dffb0 });
      sightY = railY + .0068;
    } else {
      mb(.024, .008, .02, 0, railY + .004, L / 2 - .03, C.black); mb(.005, .022, .008, .009, railY + .011, L / 2 - .03, C.black); mb(.005, .022, .008, -.009, railY + .011, L / 2 - .03, C.black);
      const fz = kind === 'shotgun' ? muzzle0 + .04 : front + .025, fy = kind === 'shotgun' ? by + br : (gl > .03 ? gh / 2 + .008 : railY);
      mb(.003, railY + .024 - fy, .005, 0, (fy + railY + .024) / 2, fz, C.black);
      mb(.003, railY + .03 - fy, .012, .011, (fy + railY + .03) / 2, fz, C.black); mb(.003, railY + .03 - fy, .012, -.011, (fy + railY + .03) / 2, fz, C.black);
      mb(.025, .006, .014, 0, fy + .003, fz, C.black);
      sightY = railY + .0215;
    }
    const add = (B, mat) => { if (!B.p.length) return null; const m = new THREE.Mesh(B.geo(), mat); g.add(m); return m; };
    add(BM, M.metal); add(BP, M.matte); add(BG, M.glow);
    let magMesh = null, pump = null, bolt = null, larm = null;
    if (BMag.p.length && magPos) {
      const m = new THREE.Mesh(BMag.geo(), M.matte); m.position.set(magPos[0], magPos[1], magPos[2]); m.rotation.x = magTilt; g.add(m);
      if (kind === 'shotgun') pump = m; else magMesh = m;
    }
    if (BBolt.p.length) { bolt = new THREE.Mesh(BBolt.geo(), M.metal); bolt.position.set(boltPos[0], boltPos[1], boltPos[2]); g.add(bolt); }
    // first-person arms: camo sleeves and gloves
    if (opts.arms) {
      const SL = opts.sleeve || 0x53533d, BR = new Batch(2.4), BL = new Batch(2.4), tilt = pistol ? -.22 : -.3;
      BR.limb(grip[0] + .1, grip[1] - .22, grip[2] + .32, grip[0] + .012, grip[1] - .02, grip[2] + .035, .078, .088, { color: SL });
      BR.box(.086, .03, .1, grip[0] + .018, grip[1] - .035, grip[2] + .05, { color: C.black, rx: tilt });
      BR.box(.054, .088, .072, grip[0] + .002, grip[1], grip[2] + .006, { color: C.glove, rx: tilt });
      BR.box(.05, .022, .052, grip[0] + .004, grip[1] + .046, grip[2] - .03, { color: C.glove });
      BR.box(.058, .02, .03, grip[0] + .002, grip[1] + .02, grip[2] + .03, { color: 0x3a3b3e, rx: tilt });
      const sup = pistol ? [-.016, grip[1] - .012, grip[2] + .004] : support, vg = un === 'vgrip' && !pistol;
      BL.limb(sup[0] - .2, sup[1] - .22, sup[2] + .3, sup[0] - .022, sup[1] - .02, sup[2] + .04, .078, .088, { color: SL });
      BL.box(.086, .03, .1, sup[0] - .034, sup[1] - .035, sup[2] + .055, { color: C.black });
      if (pistol) BL.box(.05, .08, .066, sup[0] - .012, sup[1] - .004, sup[2] + .004, { color: C.glove, rx: tilt });
      else if (vg) { BL.box(.052, .08, .056, 0, sup[1] + .008, sup[2], { color: C.glove }); BL.box(.056, .02, .03, 0, sup[1] + .03, sup[2] - .012, { color: 0x3a3b3e }); }
      else {
        const hw2 = (kind === 'shotgun' ? .046 : gw) / 2;
        BL.box(hw2 * 2 + .026, .034, .092, -.003, sup[1] + .004, sup[2], { color: C.glove });
        BL.box(.014, .05, .088, hw2 + .006, sup[1] + .036, sup[2], { color: C.glove }); BL.box(.014, .042, .034, -hw2 - .006, sup[1] + .034, sup[2] + .026, { color: C.glove });
        for (let i = 0; i < 4; i++) BL.box(.0155, .012, .004, hw2 + .0065, sup[1] + .05, sup[2] - .033 + i * .022, { color: C.black });
      }
      g.add(new THREE.Mesh(BR.geo(), M.cloth)); larm = new THREE.Mesh(BL.geo(), M.cloth); g.add(larm);
    }
    g.userData = { muzzle: new THREE.Vector3(0, by, muzzleZ), sightY, mag: magMesh, magY: magMesh ? magMesh.position.y : 0, pump, pumpZ: pump ? pump.position.z : 0, bolt, boltZ: bolt ? bolt.position.z : 0, larm, pistol, kind };
    return g;
  };

  /* ------------------------------------------------------------------ soldiers
     Articulated rig: pelvis on the root, legs (hip > knee), an upper-body group pivoting at the waist that carries
     the torso mesh, a head group (neck pivot) and an arms+weapon group (shoulder pivot). Geometry is built once per kind. */
  const SOLDIER = {
    rifle: { u: 0x6f6d50, v: 0x4b4d38, k: 0x5a5941, h: 0x585a42, nvg: 'up', pack: 1, face: 0, gun: 'rifle', mz: .96, lh: [.05, 1.3, -.6] },
    rush: { u: 0x3d4043, v: 0x25272a, k: 0x2d2f31, h: 0x2a2c2e, nvg: 'down', pack: 0, face: 1, gun: 'smg', mz: .76, lh: [.05, 1.29, -.52] },
    heavy: { u: 0x4e5040, v: 0x2c2e27, k: 0x35372d, h: 0x2c2e27, nvg: 'none', pack: 2, face: 2, gun: 'lmg', armor: 1, mz: 1.08, lh: [.04, 1.27, -.64] },
    marks: { u: 0x857d5c, v: 0x5f5a44, k: 0x6c664b, h: 0x767053, nvg: 'none', pack: 1, face: 1, gun: 'sniper', hood: 1, mz: 1.22, lh: [.05, 1.3, -.66] },
    ally: { u: 0x9a8f6c, v: 0x7a6d4e, k: 0x857856, h: 0x8a7d5a, nvg: 'up', pack: 1, face: 0, gun: 'rifle', mz: .96, lh: [.05, 1.3, -.6], friend: 1 },
    allyH: { u: 0x9a8f6c, v: 0x6a5f44, k: 0x7a6d4e, h: 0x7a6d4e, nvg: 'down', pack: 2, face: 1, gun: 'lmg', mz: 1.08, lh: [.04, 1.27, -.64], friend: 1 }
  };
  const WAIST = 1.02, NECK = 1.56, SHO = 1.46;
  const scache = {};
  const dk = (c, f) => (Math.min(255, Math.round(((c >> 16) & 255) * f)) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * f)) << 8) | Math.min(255, Math.round((c & 255) * f));
  function soldierGeo(key) {
    if (scache[key]) return scache[key];
    const d = SOLDIER[key]; G.batchAt(0, 0, 0);
    const PEL = new Batch(2.2), TOR = new Batch(2.2), HD = new Batch(2.2), ARM = new Batch(2.2), TL = new Batch(2.2), TR = new Batch(2.2), SH = new Batch(2.2), GW = new Batch();
    const SK = 0xb48c6c, BK = 0x1b1c1e, BOOT = 0x2c251d, V = d.v, Vd = dk(d.v, .76), U = d.u, GLOW = d.friend ? 0x4ab4ff : 0x8dffb5;
    const mk = Bt => (w, h, dd, x, y, z, c, o) => { const q = o ? Object.assign({}, o) : {}; q.color = c; q.shade = .93 + Math.random() * .12; Bt.box(w, h, dd, x, y, z, q); };
    const p = mk(PEL), b = mk(TOR), hb = mk(HD), ab = mk(ARM);
    const cz = (Bt, r, len, x, y, z, c, o) => { const q = o ? Object.assign({}, o) : {}; q.color = c; if (q.rx == null && q.rz == null) q.rx = HP; Bt.cyl(r, len, x, y, z, q); };
    // rounded helpers: ellipsoid, bevelled box, capsule between two points, lathe ring; each gets a slight random shade like the boxes did
    const sh = o => { const q = o ? Object.assign({}, o) : {}; q.shade = (q.shade || 1) * (.93 + Math.random() * .12); return q; };
    const E = (Bt, rx, ry, rz, x, y, z, c, o) => { const q = sh(o); q.color = c; if (q.seg == null) q.seg = 9; if (q.rings == null) q.rings = 4; Bt.ellipsoid(rx, ry, rz, x, y, z, q); };
    const RB = (Bt, w, h, dd, x, y, z, c, o) => { const q = sh(o); q.color = c; if (q.seg == null) q.seg = 8; if (q.e == null) q.e = 4; Bt.rbox(w, h, dd, x, y, z, q); };
    const CP = (Bt, a, b2, r, r2, c, o) => { const q = sh(o); q.color = c; if (q.seg == null) q.seg = 8; if (q.rings == null) q.rings = 2; Bt.capTo(a[0], a[1], a[2], b2[0], b2[1], b2[2], r, r2, q); };
    const RING = (Bt, r, y, h, c, o) => { const q = sh(o); q.color = c; if (q.seg == null) q.seg = 10; Bt.lathe([[r - .004, y - h / 2], [r, y - h / 4], [r, y + h / 4], [r - .004, y + h / 2]], 0, 0, 0, q); };
    // pelvis and belt kit: rounded hips, a belt band, bevelled pouches
    E(PEL, .2, .11, .125, 0, .935, 0, U); E(PEL, .11, .08, .095, 0, .86, -.015, U);
    RING(PEL, .21, .99, .05, dk(V, .8), { sz: .63 });
    RB(PEL, .08, .1, .05, .15, .955, -.14, V); RB(PEL, .08, .1, .05, -.15, .955, -.14, V); RB(PEL, .1, .15, .09, -.245, .93, .03, dk(V, .9), { b: .03 });
    if (d.armor) RB(PEL, .25, .2, .045, 0, .985, -.14, V, { b: .02 });
    // torso: a turned, flattened trunk under a plate carrier (front and back plates, cummerbund, shoulder straps), pouches, radio
    TOR.lathe([[0, 1.0], [.17, 1.01], [.2, 1.1], [.205, 1.24], [.215, 1.38], [.222, 1.45], [.19, 1.52], [.11, 1.565], [0, 1.575]], 0, 0, 0, sh({ color: U, sz: .58, seg: 12 }));
    RB(TOR, .37, .42, .07, 0, 1.31, -.135, V, { b: .028 }); RB(TOR, .37, .45, .07, 0, 1.31, .135, V, { b: .028 });
    RB(TOR, .05, .2, .25, .205, 1.2, 0, V, { b: .02 }); RB(TOR, .05, .2, .25, -.205, 1.2, 0, V, { b: .02 });
    RB(TOR, .075, .035, .3, .125, 1.535, 0, V, { b: .014 }); RB(TOR, .075, .035, .3, -.125, 1.535, 0, V, { b: .014 });
    for (let i = 0; i < 3; i++) b(.35, .012, .006, 0, 1.385 + i * .035, -.172, Vd);
    for (const x of [-.115, 0, .115]) { RB(TOR, .09, .15, .05, x, 1.175, -.195, Vd, { b: .018 }); RB(TOR, .062, .035, .03, x, 1.262, -.195, BK, { b: .01 }); }
    RB(TOR, .17, .085, .035, 0, 1.43, -.18, Vd, { b: .014 });
    RB(TOR, .065, .15, .055, -.15, 1.4, .205, BK, { b: .015 }); TOR.cyl(.004, .32, -.15, 1.63, .215, { color: BK, seg: 5 });
    RB(TOR, .07, .09, .065, .2, 1.13, -.16, Vd, { b: .018 }); TOR.cyl(.028, .05, .2, 1.2, -.16, { color: 0x4a5038, seg: 8 });
    E(TOR, .095, .08, .1, .255, 1.485, 0, U); E(TOR, .095, .08, .1, -.255, 1.485, 0, U);          // shoulders
    if (d.armor) { RB(TOR, .17, .1, .21, .31, 1.5, 0, V, { b: .03 }); RB(TOR, .17, .1, .21, -.31, 1.5, 0, V, { b: .03 }); RING(TOR, .15, 1.57, .07, V, { sz: .9 }); RB(TOR, .36, .12, .05, 0, 1.08, -.16, Vd, { b: .02 }); }
    if (d.hood) E(TOR, .18, .075, .155, 0, 1.54, 0, dk(U, .8));
    if (d.friend) { GW.box(.07, .05, .004, -.24, 1.42, -.092, { color: GLOW }); GW.box(.07, .05, .004, .24, 1.42, -.092, { color: GLOW }); GW.box(.1, .04, .004, 0, 1.45, .172, { color: GLOW }); }
    if (d.pack) {
      const K = d.k, big = d.pack === 2 ? 1.2 : 1, pz = .15 + .115 * big, top = 1.31 + .21 * big;
      RB(TOR, .32 * big, .42 * big, .17 * big, 0, 1.31, pz, K, { b: .05 }); RB(TOR, .3 * big, .09, .19 * big, 0, top + .03, pz, dk(K, .9), { b: .035 }); RB(TOR, .24, .2, .06, 0, 1.24, pz + .11 * big, dk(K, .85), { b: .025 });
      RB(TOR, .06, .22, .12, .19 * big, 1.22, pz, dk(K, .85), { b: .022 }); RB(TOR, .06, .22, .12, -.19 * big, 1.22, pz, dk(K, .85), { b: .022 });
      TOR.cyl(.07, .36, 0, top + .14, pz - .01, { rz: HP, color: 0x565b41, seg: 10 });
      for (const sx of [-1, 1]) TOR.lathe([[.072, -.011], [.075, 0], [.072, .011]], sx * .1, top + .14, pz - .01, sh({ rz: HP, color: BK, seg: 12 }));          // bedroll straps
      for (let i = 0; i < 3; i++) b(.2, .012, .006, 0, 1.3 + i * .04, pz + .086 * big + .03, dk(K, .7));
    } else RB(TOR, .2, .3, .06, 0, 1.33, .2, d.k, { b: .025 });
    // head and neck, face, helmet shell with rails, ear cups, chin strap and night-vision mount
    const skin = d.face ? dk(U, .55) : SK;
    CP(HD, [0, 1.53, 0], [0, 1.615, 0], .056, .05, skin); E(HD, .1, .118, .11, 0, 1.675, -.004, skin, { rings: 5, seg: 10 });
    if (d.face === 0) { RB(HD, .175, .042, .03, 0, 1.705, -.1, 0x1b2026, { b: .012, e: 2.6 }); E(HD, .022, .03, .02, 0, 1.66, -.108, dk(SK, .9), { rings: 3, seg: 8 }); hb(.07, .01, .01, 0, 1.615, -.104, dk(SK, .7)); }
    else if (d.face === 1) RB(HD, .15, .036, .02, 0, 1.703, -.101, SK, { b: .008 });
    else { E(HD, .1, .1, .05, 0, 1.665, -.085, dk(d.h, .85), { rings: 4 }); for (const sx of [-1, 1]) cz(HD, .024, .012, sx * .045, 1.705, -.13, 0x050505, { seg: 10 }); cz(HD, .036, .06, 0, 1.6, -.135, dk(d.h, .6), { seg: 10 }); }
    let glowOnHead = false;
    if (!d.hood) {
      const Hc = d.h;
      E(HD, .138, .135, .152, 0, 1.755, .006, Hc, { from: -.16, rings: 5, seg: 12 });          // helmet shell
      RING(HD, .139, 1.733, .022, dk(Hc, .85), { sz: 1.1, seg: 12 });          // rim
      RB(HD, .014, .03, .15, .135, 1.77, .01, BK, { b: .006 }); RB(HD, .014, .03, .15, -.135, 1.77, .01, BK, { b: .006 });
      E(HD, .034, .05, .045, .127, 1.675, .012, dk(V, .9), { rings: 4, seg: 10 }); E(HD, .034, .05, .045, -.127, 1.675, .012, dk(V, .9), { rings: 4, seg: 10 });
      CP(HD, [-.11, 1.63, -.02], [-.06, 1.622, -.112], .006, .006, BK, { seg: 5, rings: 1 }); E(HD, .014, .014, .014, -.058, 1.622, -.115, BK, { rings: 3, seg: 6 });
      for (const sx of [-1, 1]) CP(HD, [sx * .1, 1.715, -.02], [sx * .085, 1.595, -.06], .006, .006, BK, { seg: 5, rings: 1 });
      RB(HD, .1, .05, .03, 0, 1.79, .15, Vd, { b: .012 }); RB(HD, .03, .016, .04, .05, 1.89, .06, 0x4a5038, { b: .006 }); RB(HD, .05, .04, .02, 0, 1.812, -.142, BK, { b: .008 });
      if (d.nvg === 'down') { RB(HD, .03, .06, .03, 0, 1.775, -.158, BK, { b: .008 }); RB(HD, .11, .03, .035, 0, 1.725, -.165, BK, { b: .01 }); for (const sx of [-1, 1]) cz(HD, .023, .09, sx * .037, 1.7, -.185, BK, { seg: 10 }); glowOnHead = true; }
      else if (d.nvg === 'up') { RB(HD, .03, .03, .05, 0, 1.83, -.16, BK, { b: .008 }); RB(HD, .11, .035, .03, 0, 1.875, -.168, BK, { b: .01 }); for (const sx of [-1, 1]) cz(HD, .023, .09, sx * .037, 1.905, -.152, BK, { rx: .5, seg: 10 }); }
    } else {
      E(HD, .16, .13, .17, 0, 1.74, .01, d.h, { from: -.3, rings: 5, seg: 12 }); E(HD, .13, .1, .07, 0, 1.63, .1, dk(U, .85), { rings: 4 });
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, x0 = Math.cos(a) * .15, z0 = Math.sin(a) * .16; CP(HD, [x0, 1.79, z0], [x0 * 1.25, 1.65, z0 * 1.25], .012, .006, dk(U, .65 + Math.random() * .3), { seg: 5, rings: 1 }); }
    }
    const GH = new Batch();
    if (glowOnHead) for (const sx of [-1, 1]) GH.cyl(.017, .002, sx * .037, 1.7, -.2305, { rx: HP, color: GLOW, seg: 10 });
    // arms and weapon
    const arm = (so, el, ha) => {
      E(ARM, .072, .072, .072, so[0], so[1], so[2], U, { rings: 4 }); CP(ARM, so, el, .064, .056, U); CP(ARM, el, ha, .054, .045, U);
      E(ARM, .062, .052, .066, el[0], el[1], el[2], dk(V, .8), { rings: 4 }); E(ARM, .046, .05, .058, ha[0], ha[1], ha[2], C.glove, { rings: 4, seg: 10 });
    };
    arm([.26, 1.47, 0], [.3, 1.2, -.06], [.09, 1.29, -.31]); arm([-.26, 1.47, 0], [-.26, 1.24, -.27], d.lh);
    const GNB = new Batch(2.2), gb = mk(GNB);          // the weapon on its own, so an imported body can carry it
    const gx = .07, gy = 1.33, GD = 0x202224, GF = d.friend ? 0x8a7d58 : 0x2d2f29;
    if (d.gun === 'rifle') {
      gb(.045, .07, .24, gx, gy, -.4, GD); gb(.04, .045, .24, gx, gy + .003, -.63, GF); cz(GNB, .009, .22, gx, gy + .006, -.85, 0x242628, { seg: 6 });
      gb(.026, .14, .05, gx, gy - .09, -.44, 0x18191b, { rx: .15 }); gb(.034, .055, .2, gx, gy - .01, -.2, GF); gb(.03, .04, .06, gx, gy + .055, -.4, 0x141516);
      gb(.028, .08, .036, gx, gy - .07, -.31, GF, { rx: -.3 }); gb(.006, .03, .006, gx, gy + .04, -.73, 0x141516);
    } else if (d.gun === 'smg') {
      gb(.042, .065, .2, gx, gy, -.38, GD); gb(.038, .045, .1, gx, gy, -.53, GF); cz(GNB, .02, .16, gx, gy + .004, -.66, 0x18191b, { seg: 8 });
      gb(.022, .17, .034, gx, gy - .1, -.44, 0x18191b); gb(.01, .01, .16, gx, gy + .01, -.2, GD); gb(.034, .09, .016, gx, gy - .02, -.115, GD);
      gb(.03, .035, .05, gx, gy + .05, -.38, 0x141516); gb(.028, .08, .036, gx, gy - .07, -.3, GF, { rx: -.3 });
    } else if (d.gun === 'lmg') {
      gb(.058, .085, .3, gx, gy, -.42, GD); gb(.054, .055, .22, gx, gy, -.68, GF); cz(GNB, .012, .3, gx, gy + .008, -.93, 0x242628, { seg: 6 });
      gb(.1, .11, .13, gx - .02, gy - .1, -.5, 0x4a5038); gb(.036, .06, .22, gx, gy - .01, -.17, GF); gb(.03, .09, .04, gx, gy - .07, -.3, GF, { rx: -.3 });
      gb(.008, .16, .008, gx + .03, gy - .09, -.8, 0x141516, { rz: -.25 }); gb(.008, .16, .008, gx - .03, gy - .09, -.8, 0x141516, { rz: .25 }); gb(.05, .02, .22, gx, gy + .055, -.45, 0x141516);
    } else {
      gb(.046, .06, .28, gx, gy, -.4, GD); gb(.046, .05, .28, gx, gy - .004, -.66, 0x8a7d58); cz(GNB, .011, .36, gx, gy + .006, -.98, 0x242628, { seg: 6 }); cz(GNB, .019, .13, gx, gy + .006, -1.16, 0x18191b, { seg: 8 });
      gb(.04, .075, .28, gx, gy - .02, -.13, 0x8a7d58); cz(GNB, .016, .28, gx, gy + .07, -.42, 0x141516, { seg: 8 }); cz(GNB, .025, .07, gx, gy + .07, -.59, 0x141516, { seg: 8 });
      gb(.028, .045, .07, gx, gy - .05, -.42, 0x18191b); gb(.03, .09, .04, gx, gy - .075, -.28, 0x8a7d58, { rx: -.3 });
    }
    // legs: tapered capsule thigh (hip pivot at 0, knee at -.47) and shin (knee pivot at 0), rounded knee pad, bevelled boot and sole, thigh kit
    for (const pair of [[TL, -1], [TR, 1]]) {
      const Tt = pair[0], sx = pair[1];
      CP(Tt, [0, 0, 0], [0, -.47, 0], .092, .072, U, { rings: 3 }); RB(Tt, .045, .13, .13, sx * .095, -.2, 0, dk(U, .88), { b: .018 });
      if (d.armor) RB(Tt, .15, .22, .03, 0, -.2, -.088, V, { b: .012 });
    }
    RB(TR, .05, .17, .1, .108, -.25, -.01, BK, { b: .016 }); RB(TR, .03, .07, .045, .112, -.14, .03, 0x242526, { b: .01 }); RING(TR, .088, -.18, .02, BK); RING(TR, .084, -.31, .02, BK);
    RB(TL, .05, .14, .11, -.108, -.27, 0, dk(V, .9), { b: .016 });
    CP(SH, [0, 0, 0], [0, -.34, 0], .072, .056, U, { rings: 3 }); E(SH, .072, .066, .045, 0, -.02, -.07, BK, { rings: 4 }); RB(SH, .1, .05, .02, 0, -.03, -.102, dk(V, 1.15), { b: .008 });
    E(SH, .078, .07, .09, 0, -.31, -.005, BOOT, { rings: 4 }); RB(SH, .15, .14, .29, 0, -.375, -.05, BOOT, { b: .045 }); RB(SH, .16, .03, .305, 0, -.44, -.05, 0x0f0f0f, { b: .012 });
    const tg = (Bt, y) => { const g = Bt.geo(); g.translate(0, -y, 0); return g; };
    return (scache[key] = { pelvis: PEL.geo(), torso: tg(TOR, WAIST), head: tg(HD, NECK), arms: tg(ARM, SHO), gun: tg(GNB, SHO), thighL: TL.geo(), thighR: TR.geo(), shin: SH.geo(),
      glowT: GW.p.length ? tg(GW, WAIST) : null, glowH: GH.p.length ? tg(GH, NECK) : null, mz: d.mz });
  }
  /* Launch tube slung across the back: 'at' = anti-tank missile, 'aa' = anti-air missile. */
  const tubes = {};
  function tubeGeo(kind) {
    if (tubes[kind]) return tubes[kind];
    G.batchAt(0, 0, 0); const B = new Batch(2), aa = kind === 'aa', c = aa ? 0x3a4046 : 0x4c5236, len = aa ? 1.15 : .9, r = aa ? .042 : .06;
    B.cyl(r, len, 0, .36, .3, { rz: .62, color: c, seg: 10 }); B.cyl(r + .012, .07, Math.sin(.62) * len * -.46, .36 + Math.cos(.62) * len * .46, .3, { rz: .62, color: 0x1b1c1e, seg: 10 });
    B.cyl(r + .012, .07, Math.sin(.62) * len * .46, .36 - Math.cos(.62) * len * .46, .3, { rz: .62, color: 0x1b1c1e, seg: 10 }); B.box(.09, .1, .07, 0, .36, .25, { color: 0x24262a });
    return (tubes[kind] = B.geo());
  }
  G.soldierParts = key => soldierGeo(key); G.tubeGeo = tubeGeo; G.SOLDIER_JOINTS = { WAIST, NECK, SHO };
  G.buildSoldier = function (key, tube) {
    const geo = soldierGeo(key), M = mats(), root = new THREE.Group(); root.rotation.order = 'YXZ';
    const mesh = (g, parent, mat) => { const m = new THREE.Mesh(g, mat || M.cloth); if (!mat) m.castShadow = true; parent.add(m); return m; };
    mesh(geo.pelvis, root);
    const upper = new THREE.Group(); upper.position.y = WAIST; upper.rotation.order = 'YXZ'; root.add(upper); mesh(geo.torso, upper); if (geo.glowT) mesh(geo.glowT, upper, M.glow);
    const head = new THREE.Group(); head.position.y = NECK - WAIST; head.rotation.order = 'YXZ'; upper.add(head); mesh(geo.head, head); if (geo.glowH) mesh(geo.glowH, head, M.glow);
    const arms = new THREE.Group(); arms.position.y = SHO - WAIST; upper.add(arms); mesh(geo.arms, arms); mesh(geo.gun, arms);
    if (tube) mesh(tubeGeo(tube), upper);
    const leg = (tgeo, x) => {
      const hip = new THREE.Group(); hip.position.set(x, .92, 0); mesh(tgeo, hip);
      const knee = new THREE.Group(); knee.position.set(0, -.47, 0); mesh(geo.shin, knee); hip.add(knee); root.add(hip); return [hip, knee];
    };
    const l = leg(geo.thighL, -.105), r = leg(geo.thighR, .105);
    return { root, upper, head, arms, hipL: l[0], kneeL: l[1], hipR: r[0], kneeR: r[1], mz: geo.mz };
  };

  /* ------------------------------------------------------------------ power-armour soldier ('super'), an original design:
     faceted exoskeleton plates over a gunmetal frame; a tapered faceted helm with a three-lens sensor bar, a jutting jaw guard and a
     crest; layered angular pauldrons; a back-mounted power unit with two glowing cells, cooling fins and exhausts; hydraulic rods along
     thighs and calves with drum knee actuators; a three-barrel rotary gun with a side ammunition drum. Same rig and joint heights as
     the soldiers (UT.super.sc scales it to about 2.1 m), so animSoldier and the death falls drive it unchanged. The plates take the map's
     camouflage like the vehicles (camoize); the lenses, cells and gun light glow in the team colour. m.shield is the energy shield shell. */
  const SUPER_GLOW = [0x4ad0ff, 0xff4a2a], supCache = {};
  function superGeo(team) {
    if (supCache[team]) return supCache[team];
    G.batchAt(0, 0, 0);
    const set = () => ({ a: new Batch(.22), f: new Batch(.5), g: new Batch() });
    const PL = set(), TO = set(), HE = set(), AR = set(), TL = set(), TR = set(), SH = set();
    const AB = VC[team].body, AL = dk(AB, 1.1), AD = dk(AB, .84), FM = 0x3c3f44, FD = 0x26282c, BK = 0x141517, CH = 0x9a9fa6, GL = SUPER_GLOW[team];
    const q = (c, o) => Object.assign({}, o || {}, { color: c, shade: (o && o.shade || 1) * (.95 + Math.random() * .08) });
    const RB = (B, w, h, d, x, y, z, c, o) => B.rbox(w, h, d, x, y, z, Object.assign({ seg: 8, e: 5, b: Math.min(w, h, d) * .25 }, q(c, o)));
    const E = (B, rx, ry, rz, x, y, z, c, o) => B.ellipsoid(rx, ry, rz, x, y, z, Object.assign({ seg: 10, rings: 5 }, q(c, o)));
    const CP = (B, a, b, r, r2, c, o) => B.capTo(a[0], a[1], a[2], b[0], b[1], b[2], r, r2, Object.assign({ seg: 8, rings: 2 }, q(c, o)));
    const CY = (B, r, len, x, y, z, c, o) => B.cyl(r, len, x, y, z, Object.assign({ seg: 10 }, q(c, o)));
    const BX = (B, w, h, d, x, y, z, c, o) => B.box(w, h, d, x, y, z, q(c, o));
    const LF = (B, bot, y0, top, y1, c, o) => B.loft(bot, y0, top, y1, 0, 0, 0, Object.assign({ bottom: true }, q(c, o)));
    const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    // ---- pelvis: frame core and belt, front faulds, side tassets, rear plate, hip actuators
    E(PL.f, .2, .11, .13, 0, .94, 0, FM); PL.f.lathe([[.215, .965], [.225, .99], [.215, 1.015]], 0, 0, 0, q(FD, { sz: .66, seg: 14 }));
    RB(PL.a, .27, .17, .05, 0, .875, -.145, AB, { rx: -.22 }); RB(PL.a, .2, .06, .045, 0, .97, -.15, AL);
    for (const sx of [-1, 1]) { RB(PL.a, .06, .22, .21, sx * .225, .875, 0, AD, { rz: sx * .16 }); CY(PL.f, .06, .09, sx * .2, .93, 0, FD, { rz: HP }); }
    RB(PL.a, .29, .16, .05, 0, .895, .15, AD, { rx: .22 });
    // ---- torso: frame trunk, a faceted V-shaped breastplate shell, collar slope, keel, vents, abdominal bands, back collar
    TO.f.lathe([[0, 1.0], [.17, 1.0], [.19, 1.1], [.2, 1.3], [.2, 1.45], [.15, 1.57], [0, 1.6]], 0, 0, 0, q(FD, { sz: .62, seg: 12 }));
    const tb = [[-.2, -.17], [.2, -.17], [.245, 0], [.2, .15], [-.2, .15], [-.245, 0]], tt = [[-.26, -.225], [.26, -.225], [.325, 0], [.26, .175], [-.26, .175], [-.325, 0]];
    LF(TO.a, tb, 1.12, tt, 1.5, AB);
    LF(TO.a, tt, 1.5, [[-.15, -.13], [.15, -.13], [.2, 0], [.15, .12], [-.15, .12], [-.2, 0]], 1.585, AL);
    RB(TO.a, .045, .34, .035, 0, 1.31, -.2, AL, { rx: -.124 });          // centre keel
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) BX(TO.f, .095, .016, .02, sx * .13, 1.37 + i * .035, -.208 - i * .004, BK, { rx: -.124 });          // chest vents
    for (const y of [1.045, 1.095]) TO.a.lathe([[.2, y - .022], [.215, y], [.2, y + .022]], 0, 0, 0, q(AD, { sz: .68, seg: 14 }));          // abdominal bands
    RB(TO.a, .36, .13, .07, 0, 1.6, .14, AD, { rx: .28 });          // back collar guarding the neck
    // power unit on the back: armoured case, recessed glowing cells, cooling fins, exhausts
    RB(TO.a, .44, .5, .2, 0, 1.31, .27, AD, { b: .04 });
    for (const sx of [-1, 1]) { BX(TO.f, .085, .37, .03, sx * .11, 1.3, .372, BK); CY(TO.g, .028, .32, sx * .11, 1.3, .385, GL, { seg: 8 }); CY(TO.f, .042, .16, sx * .16, 1.6, .31, FM, { rx: -.35 }); CY(TO.f, .03, .02, sx * .16, 1.675, .337, BK, { rx: -.35 }); }
    for (let i = 0; i < 6; i++) BX(TO.f, .38, .045, .012, 0, 1.575, .19 + i * .03, FD);
    // pauldrons: two angled layers over a frame ball joint; a team light on each upper plate
    for (const sx of [-1, 1]) {
      E(TO.f, .09, .09, .09, sx * .3, 1.46, 0, FM);
      RB(TO.a, .27, .1, .31, sx * .36, 1.555, 0, AB, { rz: -sx * .32 }); RB(TO.a, .23, .08, .28, sx * .415, 1.455, 0, AD, { rz: -sx * .58 });
      RB(TO.a, .2, .035, .05, sx * .35, 1.6, -.15, AL, { rz: -sx * .32 });
      BX(TO.g, .07, .016, .006, sx * .36, 1.555, -.158, GL, { rz: -sx * .32 });
    }
    // ---- head: frame neck, faceted tapered helm, sensor bar visor with three lenses, jaw guard, crest, side pods, antenna, neck guard
    CP(HE.f, [0, 1.54, 0], [0, 1.64, .01], .065, .06, FD);
    LF(HE.a, [[-.13, -.14], [.13, -.14], [.166, 0], [.14, .15], [-.14, .15], [-.166, 0]], 1.6, [[-.085, -.095], [.085, -.095], [.12, 0], [.1, .12], [-.1, .12], [-.12, 0]], 1.86, AB);
    LF(HE.a, [[-.06, -.148], [.06, -.148], [.085, -.085], [-.085, -.085]], 1.58, [[-.085, -.158], [.085, -.158], [.11, -.08], [-.11, -.08]], 1.665, AD);          // jaw guard
    for (let i = 0; i < 3; i++) BX(HE.f, .085, .008, .01, 0, 1.6 + i * .02, -.155 - i * .002, BK);
    BX(HE.f, .21, .042, .025, 0, 1.712, -.127, BK, { rx: .171 });
    RB(HE.a, .25, .032, .06, 0, 1.748, -.124, AL, { rx: .171, b: .01 });          // brow ridge over the sensor bar
    BX(HE.g, .052, .018, .008, 0, 1.712, -.142, GL, { rx: .171 });
    for (const sx of [-1, 1]) BX(HE.g, .04, .015, .008, sx * .07, 1.712, -.135, GL, { rx: .171, ry: -sx * .45 });
    RB(HE.a, .035, .05, .26, 0, 1.872, .012, AL, { b: .012 });          // crest
    for (const sx of [-1, 1]) { CY(HE.a, .044, .05, sx * .162, 1.71, .02, AD, { rz: HP }); CY(HE.f, .027, .012, sx * .192, 1.71, .02, FM, { rz: HP }); }
    CY(HE.f, .005, .26, -.165, 1.87, .06, BK, { rz: .12, seg: 5 });
    RB(HE.a, .25, .07, .08, 0, 1.635, .13, AD, { rx: -.42 });
    // ---- arms (posed on the gun) and the rotary gun
    const arm = (so, el, ha) => {
      CP(AR.f, so, el, .062, .056, FM); CP(AR.a, lerp3(so, el, .12), lerp3(so, el, .68), .08, .074, AB);
      E(AR.f, .07, .07, .07, el[0], el[1], el[2], FD); CP(AR.a, lerp3(el, ha, .08), lerp3(el, ha, .82), .078, .07, AD); CP(AR.f, lerp3(el, ha, .8), ha, .05, .05, FM);
      E(AR.f, .058, .062, .075, ha[0], ha[1], ha[2], BK);
    };
    const gx = .08, gy = 1.28;
    arm([.3, 1.46, 0], [.37, 1.2, -.1], [gx + .03, gy - .07, -.34]); arm([-.3, 1.46, 0], [-.29, 1.22, -.33], [gx - .06, gy - .045, -.6]);
    RB(AR.f, .13, .17, .36, gx, gy, -.42, FM, { b: .03 }); BX(AR.f, .035, .13, .045, gx + .01, gy - .12, -.34, BK, { rx: .3 });
    CP(AR.f, [gx, gy + .12, -.3], [gx, gy + .12, -.53], .013, .013, FD); for (const z of [-.3, -.53]) BX(AR.f, .02, .04, .02, gx, gy + .1, z, FD);
    CY(AR.f, .058, .13, gx, gy, -.66, FD, { rx: HP });
    for (let k = 0; k < 3; k++) { const a = k / 3 * 6.2832 + HP; CY(AR.f, .017, .52, gx + Math.cos(a) * .036, gy + Math.sin(a) * .036, -.98, BK, { rx: HP, seg: 8 }); }
    for (const z of [-.82, -1.15]) CY(AR.f, .062, .032, gx, gy, z, FD, { rx: HP });
    CY(AR.f, .09, .075, gx - .11, gy - .03, -.43, FD, { rz: HP, seg: 14 }); RB(AR.f, .05, .06, .1, gx - .07, gy - .02, -.43, BK);
    BX(AR.g, .006, .022, .05, gx + .068, gy + .04, -.32, GL);
    // ---- legs: frame thigh, front and outer plates, hydraulic rod, drum knee actuator and knee cap; shin with greave, calf rod and armoured boot
    for (const pr of [[TL, -1], [TR, 1]]) {
      const B = pr[0], sx = pr[1];
      CP(B.f, [0, 0, 0], [0, -.47, 0], .088, .072, FM); RB(B.a, .175, .27, .07, 0, -.2, -.075, AB, { rx: .08 }); RB(B.a, .05, .23, .16, sx * .1, -.2, 0, AD);
      CP(B.f, [sx * .118, -.05, .045], [sx * .118, -.42, .025], .016, .016, CH, { seg: 6 }); CY(B.f, .066, .17, 0, -.47, 0, FD, { rz: HP, seg: 12 });
    }
    CP(SH.f, [0, 0, 0], [0, -.34, 0], .072, .06, FM); E(SH.a, .07, .08, .05, 0, 0, -.078, AL);
    RB(SH.a, .15, .3, .13, 0, -.19, -.03, AB, { b: .03 }); CP(SH.f, [0, -.04, .072], [0, -.3, .062], .015, .015, CH, { seg: 6 });
    E(SH.f, .062, .06, .062, 0, -.34, 0, FD); RB(SH.a, .17, .12, .3, 0, -.372, -.06, AD, { b: .035 }); RB(SH.a, .16, .065, .085, 0, -.398, -.2, AB, { b: .02 }); RB(SH.f, .18, .03, .32, 0, -.437, -.06, BK, { b: .01 });
    const tg = (B, y) => { const g = B.geo(); if (y) g.translate(0, -y, 0); return g; };
    const pack = (S, y) => ({ a: tg(S.a, y), f: tg(S.f, y), g: S.g.p.length ? tg(S.g, y) : null });
    return (supCache[team] = { pelvis: pack(PL, 0), torso: pack(TO, WAIST), head: pack(HE, NECK), arms: pack(AR, SHO), thighL: pack(TL, 0), thighR: pack(TR, 0), shin: pack(SH, 0), mz: 1.24 });
  }
  /* the energy shield: an additive shell lit at its rim, with slow scan bands; m.shield.material.uniforms.uA is driven by the game */
  const shieldGeo = new THREE.SphereGeometry(1, 24, 16);
  function shieldMat(col) {
    return new THREE.ShaderMaterial({
      uniforms: { uCol: { value: G.col(col) }, uA: { value: 0 }, uT: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = -mv.xyz; vY = position.y; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; uniform float uA; uniform float uT; varying vec3 vN; varying vec3 vV; varying float vY; void main() { float f = 1. - abs(dot(normalize(vN), normalize(vV))); float rim = pow(f, 2.4); float band = .5 + .5 * sin(vY * 34. - uT * 5.); gl_FragColor = vec4(uCol * (rim * 1.5 + band * rim * .5 + .08) * uA, 1.); }'
    });
  }
  let frameMat = null;
  G.buildSuper = function (team) {
    const geo = superGeo(team), M = mats(), V = vmats(), root = new THREE.Group(); root.rotation.order = 'YXZ';
    if (!frameMat) frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .64, metalness: .5, envMapIntensity: .35 });          // dark, satin gunmetal
    const put = (P, parent) => { const a = new THREE.Mesh(P.a, V.paint), f = new THREE.Mesh(P.f, frameMat); a.castShadow = f.castShadow = true; a.receiveShadow = f.receiveShadow = true; parent.add(a, f); if (P.g) parent.add(new THREE.Mesh(P.g, M.glow)); };
    const grp = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; parent.add(g); return g; };
    put(geo.pelvis, root);
    const upper = grp(root, 0, WAIST, 0); put(geo.torso, upper);
    const head = grp(upper, 0, NECK - WAIST, 0); put(geo.head, head);
    const arms = grp(upper, 0, SHO - WAIST, 0); put(geo.arms, arms);
    const leg = (tg, x) => { const hip = grp(root, x, .92, 0); put(tg, hip); const knee = grp(hip, 0, -.47, 0); put(geo.shin, knee); return [hip, knee]; };
    const l = leg(geo.thighL, -.12), r = leg(geo.thighR, .12);
    camoize(root, team, true);
    const shield = new THREE.Mesh(shieldGeo, shieldMat(SUPER_GLOW[team])); shield.scale.set(.62, 1.06, .56); shield.position.y = 1.02; shield.renderOrder = 2; shield.frustumCulled = false; root.add(shield);
    return { root, upper, head, arms, hipL: l[0], kneeL: l[1], hipR: r[0], kneeR: r[1], mz: geo.mz, shield };
  };

  /* ------------------------------------------------------------------ robots: quadruped, quadcopter, tracked vehicle
     team 0 = friendly (sand paint, cyan lights), team 1 = hostile (dark paint, red lights) */
  const RC = [{ body: 0x9a927a, dark: 0x4a4638, glow: 0x4ad0ff }, { body: 0x3a3d40, dark: 0x1c1d1f, glow: 0xff3b2a }];
  const rcache = {};
  G.buildDog = function (team) {
    const key = 'dog' + team, rc = RC[team], M = mats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(), U = new Batch(), L = new Batch(), GW = new Batch();
      B.box(.34, .2, .8, 0, 0, 0, { color: rc.body }); B.box(.36, .06, .5, 0, .12, .02, { color: rc.dark }); B.box(.27, .17, .2, 0, .03, -.48, { color: rc.dark });
      B.box(.2, .1, .26, 0, .2, .12, { color: rc.dark }); B.cyl(.022, .4, 0, .21, -.18, { rx: HP, color: 0x151617, seg: 6 }); B.box(.09, .08, .12, .1, .2, .14, { color: 0x4a5038 });
      B.box(.3, .12, .12, 0, -.02, .43, { color: rc.dark }); B.cyl(.004, .3, .1, .3, .35, { color: 0x151617, seg: 4 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(.1, .12, .14, sx * .19, -.01, sz * .29, { color: rc.dark });
      GW.box(.2, .03, .004, 0, .06, -.582, { color: rc.glow }); GW.box(.004, .03, .3, .172, .04, 0, { color: rc.glow }); GW.box(.004, .03, .3, -.172, .04, 0, { color: rc.glow });
      U.box(.07, .3, .09, 0, -.15, 0, { color: rc.body }); U.box(.09, .08, .1, 0, -.3, 0, { color: rc.dark });
      L.box(.055, .3, .07, 0, -.15, 0, { color: rc.dark }); L.box(.08, .05, .1, 0, -.3, 0, { color: 0x101010 });
      c = rcache[key] = { body: B.geo(), up: U.geo(), low: L.geo(), glow: GW.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const body = new THREE.Group(); body.position.y = .58; root.add(body);
    const bm = new THREE.Mesh(c.body, M.metal); bm.castShadow = true; body.add(bm); body.add(new THREE.Mesh(c.glow, M.glow));
    const legs = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const up = new THREE.Group(); up.position.set(sx * .2, -.02, sz * .29); const um = new THREE.Mesh(c.up, M.metal); um.castShadow = true; up.add(um);
      const low = new THREE.Group(); low.position.y = -.3; low.add(new THREE.Mesh(c.low, M.metal)); up.add(low); body.add(up); legs.push({ up, low, ph: (sx * sz > 0 ? 0 : Math.PI) });
    }
    return { root, body, legs, mz: .6 };
  };
  G.buildDrone = function (team) {
    const key = 'drone' + team, rc = RC[team], M = mats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(), RT = new Batch(), GW = new Batch();
      B.box(.3, .1, .36, 0, 0, 0, { color: rc.body }); B.box(.22, .05, .2, 0, .07, 0, { color: rc.dark });
      B.box(.9, .035, .06, 0, 0, 0, { color: rc.dark, ry: .785 }); B.box(.9, .035, .06, 0, 0, 0, { color: rc.dark, ry: -.785 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.cyl(.04, .09, sx * .32, .03, sz * .32, { color: rc.dark, seg: 8 }); B.box(.02, .14, .02, sx * .2, -.1, sz * .12, { color: rc.dark }); }
      B.box(.1, .09, .16, 0, -.09, -.04, { color: 0x151617 }); B.cyl(.018, .3, 0, -.1, -.24, { rx: HP, color: 0x151617, seg: 6 }); B.cyl(.045, .06, 0, -.07, .13, { rx: HP, color: 0x0c1218, seg: 8 });
      GW.box(.06, .02, .004, 0, .01, -.182, { color: rc.glow }); GW.box(.03, .02, .004, .12, 0, .182, { color: rc.glow }); GW.box(.03, .02, .004, -.12, 0, .182, { color: rc.glow });
      RT.box(.5, .006, .035, 0, 0, 0, { color: 0x111111 }); RT.box(.035, .006, .5, 0, 0, 0, { color: 0x111111 });
      c = rcache[key] = { body: B.geo(), rotor: RT.geo(), glow: GW.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const bm = new THREE.Mesh(c.body, M.metal); bm.castShadow = true; root.add(bm); root.add(new THREE.Mesh(c.glow, M.glow));
    const rotors = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const r = new THREE.Mesh(c.rotor, M.matte); r.position.set(sx * .32, .085, sz * .32); root.add(r); rotors.push(r); }
    return { root, rotors, mz: .4 };
  };
  G.buildUGV = function (team) {
    const key = 'ugv' + team, rc = RC[team], M = mats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(), TU = new Batch(), GW = new Batch();
      B.box(1.3, .42, 2.3, 0, .55, 0, { color: rc.body }); B.box(1.1, .2, 1.5, 0, .84, .2, { color: rc.dark }); B.box(1.2, .3, .5, 0, .62, -1.25, { color: rc.body, rx: -.5 });
      for (const sx of [-1, 1]) { B.box(.34, .52, 2.6, sx * .82, .28, 0, { color: 0x151515 }); B.box(.4, .05, 2.7, sx * .82, .57, 0, { color: rc.dark }); for (let i = 0; i < 5; i++) B.cyl(.2, .36, sx * .82, .22, -1 + i * .5, { rz: HP, color: 0x222324, seg: 8 }); }
      B.box(.3, .3, .4, .4, .9, .9, { color: 0x4a5038 }); B.cyl(.01, 1.3, -.5, 1.5, 1.0, { color: 0x151617, seg: 4 });
      GW.box(.3, .05, .006, .35, .62, -1.42, { color: rc.glow }); GW.box(.3, .05, .006, -.35, .62, -1.42, { color: rc.glow }); GW.box(.006, .05, .5, .652, .7, 0, { color: rc.glow }); GW.box(.006, .05, .5, -.652, .7, 0, { color: rc.glow });
      TU.box(.72, .3, .86, 0, .16, 0, { color: rc.body }); TU.box(.5, .14, .5, 0, .37, .1, { color: rc.dark }); TU.cyl(.045, 1.1, 0, .18, -.95, { rx: HP, color: 0x151617, seg: 8 });
      TU.box(.14, .14, .5, .26, .2, -.55, { color: 0x151617 }); TU.box(.16, .2, .16, -.2, .5, .15, { color: rc.dark }); TU.cyl(.06, .08, -.2, .62, .15, { color: 0x0c1218, seg: 8 }); TU.box(.24, .22, .3, .42, .18, .1, { color: 0x4a5038 });
      c = rcache[key] = { body: B.geo(), turret: TU.geo(), glow: GW.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const bm = new THREE.Mesh(c.body, M.metal); bm.castShadow = true; root.add(bm); root.add(new THREE.Mesh(c.glow, M.glow));
    const turret = new THREE.Group(); turret.position.set(0, .94, .15); const tm = new THREE.Mesh(c.turret, M.metal); tm.castShadow = true; turret.add(tm); root.add(turret);
    return { root, turret, mz: 1.5 };
  };

  /* ------------------------------------------------------------------ crewed vehicles: main battle tank, 8-wheeled fighting vehicle, attack helicopter
     Hull faces -Z. Ground vehicles: root (heading) > hull (suspension pitch/roll) > turret (yaw) > gun (elevation) > barrel (recoil).
     Wheels are one InstancedMesh per vehicle so they can spin and steer; tank tracks scroll their texture. */
  const VC = [{ body: 0xb09d78, dark: 0x6f6650, glow: 0x4ad0ff, stow: 0x8a7d5c }, { body: 0x4e5443, dark: 0x2d3028, glow: 0xff3b2a, stow: 0x3e4432 }];
  let VM = null;
  function vmats() {
    if (VM) return VM;
    const c = document.createElement('canvas'); c.width = 32; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#262624'; g.fillRect(0, 0, 32, 64);
    for (let y = 0; y < 64; y += 8) { g.fillStyle = '#4c4b46'; g.fillRect(0, y, 32, 4); g.fillStyle = '#121211'; g.fillRect(0, y + 4, 32, 1); g.fillStyle = '#5c5a52'; g.fillRect(2, y + 1, 4, 2); g.fillRect(26, y + 1, 4, 2); }
    g.fillStyle = '#34332d'; g.fillRect(13, 0, 6, 64);
    const tt = new THREE.CanvasTexture(c); tt.wrapS = tt.wrapT = THREE.RepeatWrapping;
    /* ---- vehicle paint, all drawn on canvases at start-up (tileable 256 px, about 4.5 m of hull per tile):
       camouflage blotches that multiply the part's vertex colour, worn scratches and rain streaks; a roughness (G) / metalness (B) map where
       scratches are bare polished steel and dust is matt; and a normal map baked from a height canvas with panel seams, rivet rows, dents
       and fine grain, so armour reads as riveted steel rather than smooth plastic. */
    const S = 256, cv = () => { const q = document.createElement('canvas'); q.width = q.height = S; return q; };
    const wrapDraw = (g2, fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(g2, ox, oy); };
    const blob = (g2, x, y, r, n, ex) => { const jit = []; for (let k = 0; k < n; k++) jit.push(.55 + Math.random() * .6); wrapDraw(g2, (gg, ox, oy) => { gg.beginPath(); for (let k = 0; k < n; k++) { const a = k / n * 6.283, rr = r * jit[k]; gg.lineTo(x + ox + Math.cos(a) * rr * ex, y + oy + Math.sin(a) * rr); } gg.closePath(); gg.fill(); }); };
    const camo = cv(), cg = camo.getContext('2d');
    cg.fillStyle = 'rgb(240,236,226)'; cg.fillRect(0, 0, S, S);
    for (const L of [['rgb(200,178,138)', 14, 34], ['rgb(132,118,92)', 12, 26], ['rgb(72,66,56)', 9, 16]]) { cg.fillStyle = L[0]; for (let i = 0; i < L[1]; i++) blob(cg, Math.random() * S, Math.random() * S, L[2] * (.6 + Math.random() * .7), 11, 1.5); }
    for (let i = 0; i < 40; i++) { const x = Math.random() * S, y = Math.random() * S * .7, l = 20 + Math.random() * 70, gr = cg.createLinearGradient(0, y, 0, y + l); gr.addColorStop(0, 'rgba(60,50,38,.16)'); gr.addColorStop(1, 'rgba(60,50,38,0)'); cg.fillStyle = gr; cg.fillRect(x, y, 1 + Math.random() * 2.5, l); }
    const scr = []; for (let i = 0; i < 70; i++) { const x = Math.random() * S, y = Math.random() * S, a = Math.random() * 6.283, l = 3 + Math.random() * 16; scr.push([x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, .6 + Math.random()]); }
    cg.strokeStyle = 'rgba(214,210,200,.75)'; for (const q of scr) { cg.lineWidth = q[4]; cg.beginPath(); cg.moveTo(q[0], q[1]); cg.lineTo(q[2], q[3]); cg.stroke(); }
    { const id = cg.getImageData(0, 0, S, S), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; } cg.putImageData(id, 0, 0); }
    const pt = new THREE.CanvasTexture(camo); pt.wrapS = pt.wrapT = THREE.RepeatWrapping; pt.encoding = THREE.sRGBEncoding; pt.anisotropy = 4;
    const orm = cv(), og = orm.getContext('2d');          // G = roughness (times .7), B = metalness
    og.fillStyle = 'rgb(0,128,178)'; og.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) { const x = Math.random() * S, y = Math.random() * S, r = 12 + Math.random() * 30; wrapDraw(og, (gg, ox, oy) => { const gr = gg.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(0,210,120,.55)'); gr.addColorStop(1, 'rgba(0,210,120,0)'); gg.fillStyle = gr; gg.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); }); }
    og.strokeStyle = 'rgb(0,60,255)'; for (const q of scr) { og.lineWidth = q[4] + .4; og.beginPath(); og.moveTo(q[0], q[1]); og.lineTo(q[2], q[3]); og.stroke(); }
    { const id = og.getImageData(0, 0, S, S), d = id.data; for (let i = 0; i < d.length; i += 4) d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + (Math.random() - .5) * 30)); og.putImageData(id, 0, 0); }
    const ot = new THREE.CanvasTexture(orm); ot.wrapS = ot.wrapT = THREE.RepeatWrapping;
    const hgt = cv(), hg = hgt.getContext('2d');          // height: 128 is flush
    hg.fillStyle = 'rgb(128,128,128)'; hg.fillRect(0, 0, S, S);
    for (let i = 0; i < 9; i++) { const x = Math.random() * S, y = Math.random() * S, r = 6 + Math.random() * 14; wrapDraw(hg, (gg, ox, oy) => { const gr = gg.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(96,96,96,.6)'); gr.addColorStop(1, 'rgba(96,96,96,0)'); gg.fillStyle = gr; gg.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); }); }          // dents
    hg.fillStyle = 'rgb(70,70,70)'; for (let k = 0; k < S; k += 64) { hg.fillRect(k, 0, 2, S); hg.fillRect(0, k + 32, S, 2); }          // panel seams
    const rivet = (x, y) => { const gr = hg.createRadialGradient(x - .4, y - .4, 0, x, y, 2.4); gr.addColorStop(0, 'rgb(236,236,236)'); gr.addColorStop(.7, 'rgb(170,170,170)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); hg.fillStyle = gr; hg.fillRect(x - 3, y - 3, 6, 6); };
    for (let k = 0; k < S; k += 64) for (let t = 6; t < S; t += 16) { rivet(k + 6, t); rivet(t, k + 32 + 7); }
    hg.strokeStyle = 'rgba(100,100,100,.8)'; for (const q of scr) { hg.lineWidth = q[4] * .8; hg.beginPath(); hg.moveTo(q[0], q[1]); hg.lineTo(q[2], q[3]); hg.stroke(); }
    const toNormal = (src, w, h, k) => {          // central differences of the height (red channel) into a tangent-space normal map
      const sd = src.getContext('2d').getImageData(0, 0, w, h).data, out = document.createElement('canvas'); out.width = w; out.height = h; const og2 = out.getContext('2d'), id = og2.createImageData(w, h), d = id.data;
      const H = (x, y) => sd[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * k + (Math.random() - .5) * .05, dy = (H(x, y + 1) - H(x, y - 1)) * k + (Math.random() - .5) * .05, l = Math.hypot(dx, dy, 1), o = (y * w + x) * 4;
        d[o] = (-dx / l * .5 + .5) * 255; d[o + 1] = (dy / l * .5 + .5) * 255; d[o + 2] = (1 / l * .5 + .5) * 255; d[o + 3] = 255;
      }
      og2.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(out); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    };
    const nt = toNormal(hgt, S, S, 3.2), tn = toNormal(c, 32, 64, 2.4);
    VM = {
      paint: new THREE.MeshStandardMaterial({ map: pt, vertexColors: true, roughness: .7, metalness: 1, roughnessMap: ot, metalnessMap: ot, normalMap: nt, normalScale: new THREE.Vector2(.65, .65), envMapIntensity: .55 }),          /* averages: roughness .35, metalness .7; the sky reflection is held at .55 so painted armour does not turn into polished bronze */
      rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: 0, normalMap: tn, normalScale: new THREE.Vector2(.5, .5) }),
      glass: new THREE.MeshStandardMaterial({ color: G.col(0x203646), roughness: .04, metalness: .9, transparent: true, opacity: .42, envMapIntensity: 1.6 }),          // tinted canopy glass: see-through, sharp sky reflections
      disc: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: .5, metalness: .4, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      track: tt, trackN: tn
    };
    return VM;
  }
  function trackMat() { const V = vmats(), t = V.track.clone(); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, normalMap: V.trackN, normalScale: new THREE.Vector2(1.2, 1.2), vertexColors: true, roughness: .6, metalness: .6 }); }

  /* ---- scene camouflage. Every vehicle's paint is redrawn at render time as a three-tone pattern in the current map's colours
     (G.camo.set(env.camo) when a map is built; ours lighter, theirs darker, both from the map's own ground and buildings), keeping the
     light and dark of the original texture: each texel's brightness relative to the texture's average scales the camouflage colour,
     so panel lines, dirt, shading and dark fittings survive. The pattern is warped 3-D value noise in the vehicle's own space
     (attribute cp, the rest-pose position), so it runs on across hull, turret and gun and turns with the turret. */
  const CAMO_DEF = { s: .55, pal: [[0x96825f, 0x7a6648, 0xac9872], [0x4e5443, 0x3c4034, 0x5e5848]] };
  const camoU = [0, 1].map(() => ({ uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uCs: { value: .55 } }));
  const CAMO_GLSL = `
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform float uCs; uniform float uLum; uniform float uDet; uniform float uK;
varying vec3 vCp;
float cH(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(cH(i), cH(i + vec3(1., 0., 0.)), f.x), mix(cH(i + vec3(0., 1., 0.)), cH(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(cH(i + vec3(0., 0., 1.)), cH(i + vec3(1., 0., 1.)), f.x), mix(cH(i + vec3(0., 1., 1.)), cH(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
vec3 camoTone() {
  vec3 q = vCp * uCs;
  q += (vec3(cN(q * .6 + 11.3), cN(q * .6 + 23.1), cN(q * .6 + 37.7)) - .5) * 1.3;
  float a = cN(q) * .62 + cN(q * 2.2 + 5.) * .38, b = cN(q * 1.25 + 17.) * .62 + cN(q * 2.7 + 29.) * .38;
  return mix(mix(uC0, uC1, smoothstep(.47, .51, a)), uC2, smoothstep(.57, .61, b));
}`;
  G.camo = {
    set(c) {
      c = c || CAMO_DEF;
      for (let t = 0; t < 2; t++) { const p = c.pal[t], U = camoU[t]; U.uC0.value.set(p[0]).convertSRGBToLinear(); U.uC1.value.set(p[1]).convertSRGBToLinear(); U.uC2.value.set(p[2]).convertSRGBToLinear(); U.uCs.value = c.s || .55; }
    },
    /* o: lum (texture average brightness, a number or a function), det (how much of the texture's light and dark to keep), vc (the
       material's vertex colours are part of the paint: the procedural models), k (how far toward the camouflage) */
    apply(m, team, o) {
      o = o || {}; const lum = o.lum || .25;
      const U = Object.assign({ uLum: { get value() { return Math.max(.02, typeof lum === 'function' ? lum() : lum); } }, uDet: { value: o.det == null ? 1 : o.det }, uK: { value: o.k == null ? 1 : o.k } }, camoU[team]);
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 cp;\nvarying vec3 vCp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCp = cp;');
        let f = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + CAMO_GLSL)
          .replace('#include <map_fragment>', '#ifdef USE_MAP\nvec4 texelColor = mapTexelToLinear(texture2D(map, vUv));\n#else\nvec4 texelColor = vec4(1.);\n#endif\n' +
            'vec3 cb = diffuseColor.rgb * texelColor.rgb' + (o.vc ? ' * vColor' : '') + ';\nfloat rl = dot(cb, vec3(.2126, .7152, .0722));\n' +
            'diffuseColor.rgb = mix(cb, camoTone() * pow(clamp(rl / uLum, 0., 1.8), uDet), uK);\ndiffuseColor.a *= texelColor.a;');
        if (o.vc) f = f.replace('#include <color_fragment>', '');
        sh.fragmentShader = f;
      };
      m.customProgramCacheKey = () => 'camo' + (o.vc ? 'v' : '');
      return m;
    },
    /* the rest-pose position in the vehicle's space for each vertex (kept on the geometry; a cached geometry keeps its first one) */
    cp(geo, mtx) {
      if (geo.attributes.cp) return;
      const a = geo.attributes.position.array.slice(); if (mtx) new THREE.BufferAttribute(a, 3).applyMatrix4(mtx);
      geo.setAttribute('cp', new THREE.BufferAttribute(a, 3));
    }
  };
  G.camo.set();
  /* procedural vehicles: their shared paint becomes a per-team camouflage material (vertex colours and the painted canvas give the light and dark) */
  const camoPaint = [null, null, null, null];
  /* suit = the power armour's version: the same paint, but matt (rounded plates on a person would otherwise mirror the sky like chrome) */
  function camoize(root, team, suit) {
    const V = vmats(), key = team + (suit ? 2 : 0);
    /* the reference brightness is the team's body colour (baked into the vertex colours, linear) times the painted canvas's own average */
    if (!camoPaint[key]) {
      const b = G.col(VC[team].body), cv = V.paint.map.image, g = document.createElement('canvas').getContext('2d'); let cl = .75;
      try { g.canvas.width = g.canvas.height = 16; g.drawImage(cv, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; cl = 0; for (let k = 0; k < d.length; k += 4) cl += .2126 * (d[k] / 255) ** 2.2 + .7152 * (d[k + 1] / 255) ** 2.2 + .0722 * (d[k + 2] / 255) ** 2.2; cl /= 256; } catch (e) { }
      const m = V.paint.clone(); if (suit) { m.metalness = .3; m.roughness = 1.25; m.envMapIntensity = .45; }
      camoPaint[key] = G.camo.apply(m, team, { lum: (.2126 * b.r + .7152 * b.g + .0722 * b.b) * cl, det: .8, vc: true });
    }
    root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m4 = new THREE.Matrix4();
    root.traverse(o => { if (o.isMesh && o.material === V.paint) { G.camo.cp(o.geometry, o.isInstancedMesh ? null : m4.multiplyMatrices(inv, o.matrixWorld)); o.material = camoPaint[key]; } });
    return root;
  }
  const _wo = new THREE.Object3D();
  /* list entries: [x, y, z, steers, spin multiplier, scale] */
  function wheelSet(geo, mat, list) { const im = new THREE.InstancedMesh(geo, mat, list.length); im.castShadow = true; im.frustumCulled = false; im.userData.list = list; G.spinWheels(im, 0, 0); return im; }
  G.spinWheels = function (im, spin, steer) {
    if (im.isGroup) { for (const ch of im.children) G.spinWheels(ch, spin, steer); return; }          // a wheel set per side
    const L = im.userData.list;
    for (let i = 0; i < L.length; i++) { const w = L[i]; _wo.position.set(w[0], w[1], w[2]); _wo.rotation.set(spin * w[4], w[3] ? steer : 0, 0, 'YXZ'); _wo.scale.setScalar(w[5]); _wo.updateMatrix(); im.setMatrixAt(i, _wo.matrix); }
    im.instanceMatrix.needsUpdate = true;
  };
  const part = (geo, mat, parent, shadow) => { const m = new THREE.Mesh(geo, mat); if (shadow !== false) m.castShadow = true; parent.add(m); return m; };
  const group = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; parent.add(g); return g; };

  /* Main battle tank after the M1A2 SEP: a long low hull with a nearly flat glacis, heavy armour blocks at the front of the side skirts,
     seven road wheels with the sprocket at the rear; a wide, flat turret whose sloped wedge cheeks stand either side of a recessed mantlet,
     flat sides with stowage boxes, a deep bustle rack, the gunner's sight 'doghouse' on the right, the commander's independent viewer on the left,
     the .50 cal cupola, the loader's shielded MG, and a 120 mm smoothbore in a painted thermal sleeve with the muzzle reference sensor. */
  G.buildTank = function (team) {
    const key = 'tank' + team, rc = VC[team], M = mats(), V = vmats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(.22), TU = new Batch(.22), GN = new Batch(.22), CU = new Batch(.22), GW = new Batch(), WH = new Batch(.3), TL = new Batch(.5), TR = new Batch(.5);
      const body = rc.body, dark = rc.dark, blk = 0x1a1a18, glass = 0x10181e, stow = rc.stow;
      const gy = z => 1.12 + (z + 4.02) * (.38 / 2.27), GA = -.166;          // height of the glacis at z, and its slope
      // ---- hull: lower nose plate under a long, nearly flat glacis; the upper hull spans the tracks
      B.prismX([[-3.5, .46], [3.7, .46], [3.95, .8], [3.95, 1.02], [-4.02, 1.02], [-4.02, .98]], 2.3, 0, 0, 0, { color: body, shade: .78, bottom: true });
      B.prismX([[-4.02, 1.0], [3.95, 1.0], [3.95, 1.4], [3.84, 1.5], [-1.75, 1.5], [-4.02, 1.12]], 3.42, 0, 0, 0, { color: body, bottom: true });
      // driver's hatch and periscopes on the glacis, headlight clusters, tow hooks, tow cables
      B.box(.74, .05, .6, 0, gy(-2.45) + .03, -2.45, { color: dark, rx: GA });
      for (let i = 0; i < 3; i++) B.box(.14, .07, .05, -.24 + i * .24, gy(-2.8) + .06, -2.8, { color: glass, ry: (i - 1) * .35 });
      for (const sx of [-1, 1]) {
        B.box(.34, .16, .2, sx * 1.42, gy(-3.8) + .1, -3.8, { color: dark }); B.box(.12, .1, .02, sx * 1.36, gy(-3.8) + .1, -3.91, { color: 0xd8d0a8 }); B.box(.1, .08, .02, sx * 1.5, gy(-3.8) + .1, -3.91, { color: 0xb84a1a });
        B.box(.14, .2, .16, sx * .8, .72, -3.82, { color: blk }); B.box(.05, .05, 4.4, sx * 1.36, 1.53, .9, { color: 0x3a3a36 });
        // side skirts: thin rear panels, heavy armour blocks at the front, a raked leading edge
        B.prismX([[-3.62, .6], [3.82, .6], [3.82, 1.47], [-4.08, 1.47], [-4.08, 1.12]], .07, sx * 1.75, 0, 0, { color: body, shade: .94 });
        B.prismX([[-3.62, .57], [-1.92, .57], [-1.92, 1.49], [-4.1, 1.49], [-4.1, 1.12]], .13, sx * 1.84, 0, 0, { color: body });
        for (const z of [-1.0, -.04, .92, 1.88, 2.84]) B.box(.02, .82, .035, sx * 1.79, 1.04, z, { color: dark });
        B.box(.02, .88, .035, sx * 1.91, 1.03, -3.0, { color: dark });
        for (let i = 0; i < 6; i++) { B.box(.03, .05, .05, sx * 1.915, 1.41, -3.78 + i * .34, { color: dark }); B.box(.03, .05, .05, sx * 1.915, .67, -3.45 + i * .27, { color: dark }); }
        B.box(.04, .04, 5.7, sx * 1.79, .61, .95, { color: dark });
        B.box(.14, .1, .03, sx * 1.5, 1.32, 3.97, { color: 0xb02a1a });
      }
      // rear: turbine exhaust grille, engine deck grilles
      B.box(2.0, .36, .04, 0, 1.18, 3.97, { color: blk }); for (let i = 0; i < 5; i++) B.box(1.96, .025, .05, 0, 1.04 + i * .07, 3.99, { color: 0x3e3d38 });
      B.box(2.5, .02, 1.5, 0, 1.51, 2.95, { color: dark }); for (let i = 0; i < 9; i++) B.box(2.4, .025, .05, 0, 1.525, 2.3 + i * .16, { color: blk });
      B.box(1.0, .02, .9, -.62, 1.51, 1.5, { color: dark }); B.box(1.0, .02, .9, .62, 1.51, 1.5, { color: dark });
      // ---- tracks: top run, round the front idler, ground run, round the rear sprocket
      for (const pr of [[TL, -1], [TR, 1]]) {
        const T0 = pr[0], x = pr[1] * 1.47, w = .64, d = .08, k = { color: 0x8a8a86 };
        T0.limb(x, .92, -3.45, x, .92, 3.42, w, d, k); T0.limb(x, .92, -3.45, x, .55, -3.8, w, d, k); T0.limb(x, .55, -3.8, x, .04, -2.95, w, d, k);
        T0.limb(x, .04, -2.95, x, .04, 2.95, w, d, k); T0.limb(x, .04, 2.95, x, .62, 3.78, w, d, k); T0.limb(x, .62, 3.78, x, .92, 3.42, w, d, k);
      }
      // ---- road wheel: rubber tyre, dished steel disc with lightening holes, hub
      WH.lathe([[.29, -.25], [.335, -.252], [.362, -.225], [.374, -.12], [.376, 0], [.374, .12], [.362, .225], [.335, .252], [.29, .25]], 0, 0, 0, { rz: HP, color: 0x1a1a1a, seg: 12 });          // tyre: rounded shoulders
      WH.lathe([[0, -.29], [.1, -.29], [.13, -.255], [.24, -.235], [.3, -.25], [.3, .25], [.24, .235], [.13, .255], [.1, .29], [0, .29]], 0, 0, 0, { rz: HP, color: dark, seg: 10 });          // dished disc and hub
      for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; for (const sx of [-1, 1]) WH.cyl(.048, .01, sx * .244, Math.cos(a) * .185, Math.sin(a) * .185, { rz: HP, color: 0x0c0c0b, seg: 6 }); }
      // ---- turret: a flat body widening from the cheeks to the bustle, two sloped wedge cheeks either side of the recessed mantlet
      TU.loft([[-1.5, -2.12], [1.5, -2.12], [1.72, -.9], [1.72, 1.45], [1.5, 2.38], [-1.5, 2.38], [-1.72, 1.45], [-1.72, -.9]], 0,
        [[-1.4, -1.58], [1.4, -1.58], [1.62, -.82], [1.62, 1.4], [1.4, 2.28], [-1.4, 2.28], [-1.62, 1.4], [-1.62, -.82]], .82, 0, 0, 0, { color: body, bottom: true });
      for (const sx of [-1, 1]) {
        const mr = a => a.map(q => [q[0] * sx, q[1]]);
        TU.loft(mr([[.47, -2.76], [1.5, -2.26], [1.5, -2.12], [.47, -2.12]]), 0, mr([[.47, -2.1], [1.4, -1.68], [1.4, -1.58], [.47, -1.58]]), .82, 0, 0, 0, { color: body, bottom: true });
        TU.rbox(.2, .44, 2.3, sx * 1.79, .42, .7, { color: stow, b: .04 }); TU.rbox(.22, .05, 2.32, sx * 1.8, .65, .7, { color: dark, b: .02 });          // side stowage boxes
        for (let i = 0; i < 2; i++) TU.box(.02, .3, .03, sx * 1.9, .42, .1 + i * 1.1, { color: dark });
        TU.box(.12, .32, .5, sx * 1.76, .5, -1.12, { color: dark });          // smoke grenade dischargers
        for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) TU.cyl(.05, .26, sx * 1.86, .42 + r * .15, -1.28 + i * .15, { rx: -.97, rz: -sx * .35, color: 0x2a2b26, seg: 6 });
        TU.box(.1, .1, .1, sx * 1.22, .87, -1.25, { color: blk }); TU.box(.1, .1, .1, sx * 1.2, .87, 2.0, { color: blk });          // lifting eyes
        TU.cyl(.05, .1, sx * 1.15, .87, 2.12, { color: blk, seg: 6 }); TU.cyl(.012, 2.4, sx * 1.15, 2.1, 2.12, { color: blk, seg: 4 });          // antennas
      }
      TU.rbox(.9, .56, .38, 0, .42, -2.3, { color: dark, b: .07 });          // mantlet in its recess
      // bustle rack: floor, rails, posts, gear inside
      TU.box(2.9, .04, .8, 0, .1, 2.78, { color: blk }); for (const z of [2.4, 3.16]) TU.box(2.94, .04, .04, 0, .62, z, { color: blk });
      for (const sx of [-1, 1]) { TU.box(.04, .04, .8, sx * 1.47, .62, 2.78, { color: blk }); for (const z of [2.42, 2.78, 3.16]) TU.box(.04, .52, .04, sx * 1.47, .36, z, { color: blk }); }
      TU.rbox(.9, .4, .6, -.85, .32, 2.78, { color: stow, b: .06 }); TU.rbox(.7, .44, .62, .1, .34, 2.76, { color: 0x5a5a40, b: .1, e: 4 }); TU.cyl(.17, .9, .95, .3, 2.78, { rz: HP, color: 0x6a6448, seg: 8 });
      // roof: gunner's primary sight on the right, commander's independent viewer on the left, loader's hatch and shielded MG, blow-out panels
      TU.loft([[.46, -1.52], [1.02, -1.52], [1.02, -.82], [.46, -.82]], .82, [[.5, -1.32], [.98, -1.32], [.98, -.86], [.5, -.86]], 1.24, 0, 0, 0, { color: body });
      TU.box(.38, .22, .02, .74, 1.03, -1.44, { color: glass, rx: .44 });
      TU.cyl(.17, .34, -.88, .99, -1.05, { color: dark, seg: 10 }); TU.box(.42, .32, .44, -.88, 1.32, -1.07, { color: body }); TU.box(.32, .2, .02, -.88, 1.32, -1.3, { color: glass });
      TU.cyl(.34, .07, -.68, .85, .15, { color: dark, seg: 12 });
      TU.box(.05, .34, .05, -.68, 1.02, -.15, { color: blk }); TU.box(.1, .12, .5, -.68, 1.2, -.3, { color: blk }); TU.cyl(.02, .6, -.68, 1.21, -.8, { rx: HP, color: blk, seg: 6 });
      TU.box(.72, .42, .04, -.68, 1.1, -.5, { color: body, shade: .9 }); TU.box(.3, .16, .03, -.68, 1.22, -.53, { color: glass });
      for (const sx of [-1, 1]) TU.box(.9, .02, .8, sx * .55, .83, 1.75, { color: dark });
      TU.box(.36, .12, .28, .15, .88, 1.05, { color: dark });
      TU.cyl(.015, .5, 0, 1.07, 2.1, { color: blk, seg: 4 }); TU.box(.04, .04, .3, 0, 1.32, 2.1, { color: blk });
      // ---- 120 mm smoothbore: dust cover, painted thermal sleeve with clamps, muzzle reference sensor, coaxial MG
      GN.cyl(.26, .46, 0, 0, -.38, { rx: HP, color: dark, seg: 12 });
      GN.lathe([[0, -1.45], [.112, -1.45], [.116, -1.05], [.122, -.6], [.15, -.48], [.158, -.28], [.15, -.06], [.126, .06], [.132, 1.5], [.138, 1.95], [0, 1.95]], 0, 0, -2.5, { rx: HP, color: body, seg: 16 });          /* proportions checked against the M1A2 reference model */
      for (const z of [-1.1, -1.85, -2.6]) GN.lathe([[.13, -.035], [.148, -.03], [.15, 0], [.148, .03], [.13, .035]], 0, 0, z, { rx: HP, color: dark, seg: 16 });
      GN.rbox(.36, .27, .42, 0, 0, -4.13, { color: 0x2a2a26, b: .04, e: 4 });          // muzzle brake: a bevelled block, two baffles, side ports
      for (const z of [-4.05, -4.23]) for (const sx of [-1, 1]) GN.box(.012, .17, .09, sx * .181, 0, z, { color: 0x060606 });
      GN.rbox(.38, .29, .05, 0, 0, -4.14, { color: 0x3a3a35, b: .015, e: 4 });
      GN.cyl(.06, .02, 0, 0, -4.345, { rx: HP, color: 0x050505, seg: 12 });
      GN.box(.08, .07, .22, 0, .15, -3.75, { color: dark }); GN.box(.03, .1, .03, 0, .1, -3.75, { color: dark });
      GN.box(.08, .08, .3, .34, .06, -.35, { color: blk });
      // ---- commander's cupola with the .50 cal
      CU.cyl(.4, .2, 0, .1, 0, { color: body, seg: 14 }); CU.cyl(.3, .08, 0, .24, 0, { color: dark, seg: 12 });
      for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; CU.box(.12, .07, .04, Math.sin(a) * .39, .13, Math.cos(a) * .39, { color: glass, ry: a }); }
      CU.box(.08, .28, .08, 0, .38, .05, { color: blk }); CU.box(.16, .17, .55, 0, .55, -.12, { color: blk }); CU.cyl(.028, 1.1, 0, .57, -.92, { rx: HP, color: blk, seg: 6 }); CU.box(.2, .15, .22, .18, .5, .02, { color: 0x4a5038 });
      for (const sx of [-1, 1]) { GW.box(.01, .06, 1.3, sx * 1.912, 1.2, -2.95, { color: rc.glow }); GW.box(.01, .05, 1.0, sx * 1.79, 1.3, 1.4, { color: rc.glow }); GW.box(.2, .06, .01, sx * 1.42, gy(-3.8) + .22, -3.9, { color: rc.glow }); }
      c = rcache[key] = { body: B.geo(), turret: TU.geo(), gun: GN.geo(), cup: CU.geo(), glow: GW.geo(), wheel: WH.geo(), tl: TL.geo(), tr: TR.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const hull = group(root, 0, 0, 0); part(c.body, V.paint, hull); part(c.glow, M.glow, hull, false);
    const tracks = [trackMat(), trackMat()]; part(c.tl, tracks[0], hull); part(c.tr, tracks[1], hull);
    const WL = [];
    for (const sx of [-1, 1]) { for (let i = 0; i < 7; i++) WL.push([sx * 1.47, .37, -2.7 + i * .9, 0, 1, 1]); WL.push([sx * 1.47, .55, -3.45, 0, 1.28, .78]); WL.push([sx * 1.47, .62, 3.42, 0, 1.16, .86]); }
    const wheels = wheelSet(c.wheel, V.rubber, WL); hull.add(wheels);
    const turret = group(hull, 0, 1.5, .6); part(c.turret, V.paint, turret);
    const gun = group(turret, 0, .42, -2.1), barrel = part(c.gun, V.paint, gun);
    const cupola = group(turret, .62, .82, .22); part(c.cup, V.paint, cupola);
    return { root, hull, turret, gun, barrel, cupola, wheels, tracks, wr: .37, mz: 5.85, my: 1.92, gunMin: -.16, gunMax: .35, pivot: 1.5 };
  };

  /* 8x8 air-defence vehicle after the Stryker M-SHORAD: a flat-sided wheeled hull with the engine up front and four flat radar panels on the roof
     corners; a low central turret carrying a 30 mm chain gun with a coaxial MG and the round sensor turret under it, and a four-round missile
     pod on an arm at each side. Gun, sensor and both pods elevate together on one cross shaft. */
  G.buildSPAA = function (team) {
    const key = 'spaa' + team, rc = VC[team], M = mats(), V = vmats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(.22), TU = new Batch(.22), GN = new Batch(.22), BR = new Batch(.22), GW = new Batch(), WH = new Batch(.3);
      const body = rc.body, dark = rc.dark, blk = 0x161616, glass = 0x10181e, stow = rc.stow, radar = 0x5e625a;
      const gy = z => 1.1 + (z + 3.8) * (.92 / 1.2), GA = -.65;
      // hull: shallow V belly, flat upper sides overhanging the wheels, a long sloped glacis, flat roof
      B.loft([[-.9, -3.3], [.9, -3.3], [.9, 3.5], [-.9, 3.5]], .5, [[-1.12, -3.78], [1.12, -3.78], [1.12, 3.72], [-1.12, 3.72]], 1.1, 0, 0, 0, { color: dark, bottom: true });
      B.loft([[-1.5, -3.8], [1.5, -3.8], [1.5, 3.75], [-1.5, 3.75]], 1.1, [[-1.4, -2.6], [1.4, -2.6], [1.4, 3.7], [-1.4, 3.7]], 2.02, 0, 0, 0, { color: body, bottom: true });
      for (const sx of [-1, 1]) {
        B.box(.06, .09, 7.5, sx * 1.5, 1.13, 0, { color: dark });          // fender line
        B.box(.3, .14, .1, sx * 1.12, gy(-3.65) + .06, -3.68, { color: dark, rx: GA }); B.box(.2, .08, .02, sx * 1.12, gy(-3.68) + .08, -3.74, { color: 0xd8d0a8, rx: GA });
        B.box(.18, .46, 2.2, sx * 1.5, 1.6, 1.25, { color: stow }); B.box(.2, .05, 2.22, sx * 1.5, 1.85, 1.25, { color: dark });          // side stowage bins
        for (let i = 0; i < 3; i++) B.box(.02, .4, .03, sx * 1.6, 1.6, .4 + i * .85, { color: dark });
        B.box(.05, .42, .7, sx * 1.48, 1.55, -.95, { color: dark });          // side hatch
        B.cyl(.012, 1.8, sx * 1.2, 2.9, 3.35, { color: blk, seg: 4 }); B.box(.16, .1, .03, sx * 1.15, 1.85, 3.77, { color: 0xb02a1a });
        // flat radar panels on the roof corners, two looking forward-out, two back-out (they see all round together)
        for (const fz of [-1, 1]) {
          const z = fz < 0 ? -2.25 : 3.2, ry = fz < 0 ? sx * -.78 : Math.PI + sx * .78;
          B.box(.62, .52, .12, sx * 1.08, 2.36, z, { color: radar, ry, rx: fz < 0 ? -.12 : .12 }); B.box(.5, .4, .02, sx * 1.08 - Math.sin(ry) * .07, 2.36, z - Math.cos(ry) * .07, { color: 0x9a9d94, ry, rx: fz < 0 ? -.12 : .12 });
          B.box(.12, .26, .12, sx * 1.08, 2.12, z, { color: dark });
        }
      }
      B.box(.62, .06, .62, -.62, 2.04, -2.0, { color: dark }); for (let i = 0; i < 3; i++) B.box(.14, .07, .05, -.84 + i * .22, 2.0, -2.38, { color: glass, ry: (i - 1) * .3 });          // driver
      B.box(.9, .02, 1.1, .6, 2.03, -1.6, { color: dark }); for (let i = 0; i < 6; i++) B.box(.86, .025, .05, .6, 2.045, -2.05 + i * .18, { color: blk });          // engine grille
      B.box(.3, .3, .4, 1.25, 1.8, -1.9, { color: blk });          // exhaust
      B.box(2.2, .86, .05, 0, 1.55, 3.76, { color: dark }); B.box(1.3, .7, .03, 0, 1.52, 3.79, { color: body, shade: .85 });          // rear ramp
      B.box(.9, .3, .7, 0, 2.17, 2.6, { color: stow });          // roof stowage behind the turret
      // wheel: big tyre with tread lugs and a hub
      WH.cyl(.56, .44, 0, 0, 0, { rz: HP, color: 0x161616, seg: 16 }); WH.cyl(.3, .48, 0, 0, 0, { rz: HP, color: dark, seg: 10 }); WH.cyl(.12, .52, 0, 0, 0, { rz: HP, color: 0x2a2a28, seg: 8 });
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; WH.box(.46, .07, .12, 0, Math.cos(a) * .56, Math.sin(a) * .56, { rx: -a, color: 0x101010 }); }
      // turret: a low faceted base ring, the gun cradle well and a small bustle; smoke dischargers on the sides, a sight and hatch on the roof
      TU.loft([[-.85, -.95], [.85, -.95], [1.0, -.55], [1.0, .75], [.8, 1.05], [-.8, 1.05], [-1.0, .75], [-1.0, -.55]], 0,
        [[-.72, -.8], [.72, -.8], [.86, -.48], [.86, .7], [.7, .95], [-.7, .95], [-.86, .7], [-.86, -.48]], .42, 0, 0, 0, { color: body, bottom: true });
      TU.box(.5, .2, .55, 0, .5, -.45, { color: dark });          // cradle mount between the trunnions
      for (const sx of [-1, 1]) { TU.box(.16, .46, .5, sx * .46, .58, -.25, { color: body }); for (let i = 0; i < 3; i++) TU.cyl(.05, .24, sx * .95, .36, -.2 + i * .14, { rx: -.97, rz: -sx * .5, color: 0x2a2b26, seg: 6 }); }
      TU.box(.9, .3, .45, 0, .3, .95, { color: stow }); TU.cyl(.24, .06, -.4, .45, .45, { color: dark, seg: 10 });
      TU.box(.24, .22, .26, .42, .55, .45, { color: dark }); TU.box(.18, .12, .02, .42, .57, .31, { color: glass });          // commander's sight
      // elevating mass: cross shaft, 30 mm cannon receiver and feed, coaxial MG, sensor turret, arms and the two missile pods
      GN.cyl(.08, 2.0, 0, 0, 0, { rz: HP, color: dark, seg: 10 });
      GN.box(.3, .28, 1.0, 0, .14, -.4, { color: blk }); GN.box(.26, .2, .5, -.27, .12, .05, { color: dark });          // receiver, ammunition feed
      GN.cyl(.075, .36, 0, .14, -1.06, { rx: HP, color: 0x2a2a28, seg: 10 });          // barrel collar
      GN.box(.1, .12, .5, .22, .14, -.62, { color: blk }); GN.cyl(.022, .55, .22, .14, -1.1, { rx: HP, color: blk, seg: 6 });          // coaxial MG
      GN.cyl(.27, .5, 0, -.22, -.48, { rz: HP, color: dark, seg: 16 }); GN.box(.2, .16, .03, -.08, -.22, -.76, { color: glass }); GN.cyl(.06, .03, .1, -.22, -.76, { rx: HP, color: glass, seg: 10 });          // sensor drum
      for (const sx of [-1, 1]) {
        GN.box(.6, .14, .32, sx * .62, .02, 0, { color: dark }); GN.box(.12, .38, .3, sx * .9, .14, 0, { color: dark });          // arm and pod mount
        GN.box(.6, .6, 1.42, sx * 1.22, .2, -.15, { color: body });          // four-round pod
        GN.box(.62, .62, .06, sx * 1.22, .2, -.88, { color: dark }); GN.box(.62, .62, .06, sx * 1.22, .2, .58, { color: dark });
        for (const oy of [-.14, .14]) for (const ox of [-.14, .14]) { GN.cyl(.1, .04, sx * 1.22 + ox, .2 + oy, -.92, { rx: HP, color: 0x0c0c0c, seg: 10 }); GN.cyl(.09, .03, sx * 1.22 + ox, .2 + oy, .62, { rx: HP, color: 0x8a2a1a, seg: 10 }); }
        for (const z of [-.5, .2]) GN.box(.64, .04, .05, sx * 1.22, .51, z, { color: dark });
        GN.box(.04, .3, 1.1, sx * 1.53, .2, -.15, { color: dark });          // side rib
      }
      // barrel (its own mesh: it runs back with each shot): long thin 30 mm tube, a slim muzzle brake
      BR.cyl(.045, 1.75, 0, .14, -2.1, { rx: HP, color: 0x1d1e1f, seg: 8 }); BR.cyl(.065, .24, 0, .14, -3.05, { rx: HP, color: blk, seg: 8 });
      for (const sx of [-1, 1]) { GW.box(.01, .06, 1.6, sx * 1.51, 1.25, -1.5, { color: rc.glow }); GW.box(.22, .06, .01, sx * 1.12, gy(-3.68) + .2, -3.72, { color: rc.glow }); }
      c = rcache[key] = { body: B.geo(), turret: TU.geo(), gun: GN.geo(), barrel: BR.geo(), glow: GW.geo(), wheel: WH.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const hull = group(root, 0, 0, 0); part(c.body, V.paint, hull); part(c.glow, M.glow, hull, false);
    const WL = []; for (const sx of [-1, 1]) for (const z of [-2.75, -1.45, .65, 1.95]) WL.push([sx * 1.36, .56, z, z < 0 ? 1 : 0, 1, 1]);
    const wheels = wheelSet(c.wheel, V.rubber, WL); hull.add(wheels);
    const turret = group(hull, 0, 2.02, .5); part(c.turret, V.paint, turret);
    const gun = group(turret, 0, .6, -.25); part(c.gun, V.paint, gun); const barrel = part(c.barrel, V.paint, gun);
    return { root, hull, turret, gun, barrel, radar: null, wheels, tracks: null, wr: .56, mz: 2.92, my: 2.76, gunMin: -.12, gunMax: 1.25, pivot: -.25 };
  };

  G.buildIFV = function (team) {
    const key = 'ifv' + team, rc = VC[team], M = mats(), V = vmats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(.22), TU = new Batch(.22), GN = new Batch(.22), GW = new Batch(), WH = new Batch(.3);
      const body = rc.body, dark = rc.dark, blk = 0x151515, glass = 0x10181e, stow = rc.stow;
      // hull: faceted sides, sloped nose with trim vane, rear ramp
      B.box(2.3, .55, 6.0, 0, .98, .3, { color: dark, bottom: true }); B.box(2.6, .95, 5.6, 0, 1.68, .5, { color: body, ao: true });
      for (const sx of [-1, 1]) B.box(.12, .62, 5.6, sx * 1.27, 1.1, .5, { color: body, rz: sx * .3, shade: .9 });
      B.box(2.55, .7, 1.4, 0, 1.6, -2.85, { color: body, rx: -.62, shade: .95 }); B.box(2.3, .6, 1.2, 0, 1.0, -2.95, { color: dark, rx: .62 }); B.box(2.3, .06, .8, 0, 1.25, -3.62, { color: dark, rx: -.25 });
      B.box(2.55, .9, .1, 0, 1.6, 3.32, { color: dark }); B.box(1.5, .82, .06, 0, 1.55, 3.38, { color: body, shade: .82 }); for (const sx of [-1, 1]) { B.box(.18, .1, .04, sx * 1.05, 1.95, 3.39, { color: 0xb02a1a }); B.box(.12, .3, .3, sx * .9, 1.0, 3.35, { color: blk }); }
      B.box(2.4, .08, 4.8, 0, 2.17, .6, { color: dark }); B.box(.6, .1, .6, -.65, 2.24, 1.6, { color: body }); B.box(.6, .1, .6, .65, 2.24, 1.6, { color: body }); B.box(.6, .1, .6, -.6, 2.24, -1.8, { color: body });
      for (let i = 0; i < 3; i++) B.box(.12, .08, .06, -.85 + i * .22, 2.22, -2.15, { color: glass });
      for (const sx of [-1, 1]) {
        for (const z of [-2.4, -.9, .6, 2.1]) { B.box(.62, .08, 1.35, sx * 1.3, 1.24, z, { color: dark }); B.box(.5, .25, .04, sx * 1.3, 1.08, z + .7, { color: blk }); }
        B.box(.26, .22, 1.6, sx * 1.42, 1.85, 1.8, { color: stow }); B.box(.06, .3, .5, sx * 1.36, 1.7, -1.4, { color: glass }); B.box(.22, .14, .1, sx * 1.05, 1.62, -3.48, { color: 0xd8d0a8 });
        B.box(.22, .2, .7, sx * 1.4, 1.5, -.2, { color: blk }); for (let i = 0; i < 4; i++) B.box(.24, .02, .04, sx * 1.4, 1.43 + i * .05, -.2, { color: 0x333330 });
      }
      B.cyl(.012, 1.8, 1.0, 3.1, 2.8, { color: blk, seg: 4 }); B.cyl(.012, 1.4, -1.0, 2.9, 2.9, { color: blk, seg: 4 });
      // wheel: big tyre with tread lugs and a hub
      WH.cyl(.56, .44, 0, 0, 0, { rz: HP, color: 0x161616, seg: 16 }); WH.cyl(.3, .48, 0, 0, 0, { rz: HP, color: dark, seg: 10 }); WH.cyl(.12, .52, 0, 0, 0, { rz: HP, color: 0x2a2a28, seg: 8 });
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; WH.box(.46, .07, .12, 0, Math.cos(a) * .56, Math.sin(a) * .56, { rx: -a, color: 0x101010 }); }
      // turret: two-man turret with smoke dischargers, missile box, commander's sight
      TU.box(1.6, .5, 1.9, 0, .25, 0, { color: body }); TU.box(1.4, .42, .8, 0, .23, -1.15, { color: body, rx: -.32, shade: .92 });
      for (const sx of [-1, 1]) { TU.box(.1, .48, 1.8, sx * .82, .24, .05, { color: body, ry: sx * .08, shade: .88 }); for (let i = 0; i < 3; i++) TU.cyl(.05, .26, sx * .82, .55, -.55 + i * .14, { rx: HP - .6, rz: sx * .35, color: 0x1e1f1c, seg: 6 }); }
      TU.box(.42, .34, 1.35, 1.02, .4, .1, { color: 0x4a5038 }); TU.cyl(.11, .06, .93, .47, -.57, { rx: HP, color: blk, seg: 8 }); TU.cyl(.11, .06, 1.11, .47, -.57, { rx: HP, color: blk, seg: 8 });
      TU.box(.3, .26, .36, -.42, .64, -.1, { color: dark }); TU.box(.24, .16, .02, -.42, .64, -.29, { color: glass }); TU.cyl(.28, .1, .32, .54, .45, { color: dark, seg: 10 }); TU.box(1.3, .3, .5, 0, .3, 1.15, { color: stow });
      TU.cyl(.012, 1.4, -.6, 1.2, .9, { color: blk, seg: 4 });
      // gun: mantlet, autocannon barrel, muzzle brake, coaxial gun
      GN.box(.46, .36, .5, 0, 0, -.1, { color: dark }); GN.cyl(.055, 2.4, 0, 0, -1.4, { rx: HP, color: 0x1d1e1f, seg: 8 }); GN.cyl(.085, .26, 0, 0, -2.66, { rx: HP, color: blk, seg: 8 }); GN.cyl(.075, .5, 0, 0, -.55, { rx: HP, color: dark, seg: 8 }); GN.cyl(.02, .6, .2, -.04, -.55, { rx: HP, color: blk, seg: 6 });
      GW.box(.3, .09, .01, 1.0, 1.55, -3.55, { color: rc.glow }); GW.box(.3, .09, .01, -1.0, 1.55, -3.55, { color: rc.glow }); GW.box(.01, .06, 1.0, 1.31, 1.95, .6, { color: rc.glow }); GW.box(.01, .06, 1.0, -1.31, 1.95, .6, { color: rc.glow });
      c = rcache[key] = { body: B.geo(), turret: TU.geo(), gun: GN.geo(), glow: GW.geo(), wheel: WH.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const hull = group(root, 0, 0, 0); part(c.body, V.paint, hull); part(c.glow, M.glow, hull, false);
    const WL = []; for (const sx of [-1, 1]) for (const z of [-2.4, -.9, .6, 2.1]) WL.push([sx * 1.3, .56, z, z < 0 ? 1 : 0, 1, 1]);
    const wheels = wheelSet(c.wheel, V.rubber, WL); hull.add(wheels);
    const turret = group(hull, 0, 2.2, .2); part(c.turret, V.paint, turret);
    const gun = group(turret, 0, .3, -1.1), barrel = part(c.gun, V.paint, gun);
    return { root, hull, turret, gun, barrel, wheels, tracks: null, wr: .56, mz: 3.7, my: 2.5, gunMin: -.16, gunMax: .9 };
  };

  /* Attack helicopter after the AH-64E: narrow fuselage with a stepped tandem canopy, the TADS/PNVS sensor turret on the nose, wide avionics
     sponsons, engine nacelles high on the sides with angled exhaust suppressors, stub wings carrying a four-round Hellfire launcher inboard and a
     19-tube rocket pod outboard on each side, the 30 mm chin gun between the main gear legs, tail wheel, swept fin and low stabilator. */
  G.buildHeli = function (team) {
    const key = 'heli' + team, rc = VC[team], M = mats(), V = vmats();
    let c = rcache[key];
    if (!c) {
      G.batchAt(0, 0, 0); const B = new Batch(.22), RT = new Batch(), TR = new Batch(), CH = new Batch(), GW = new Batch(), GL = new Batch(), MS = new Batch(.3);
      const body = rc.body, dark = rc.dark, blk = 0x141414, glass = 0x10181e, pod = team ? 0x3a3f32 : 0x7a6f55;
      /* fuselage: one smooth swept body (rounded-square sections, nose to the boom joint), rounded sponsons, a faired gearbox and mast */
      B.sweep([[-3.3, 0, 0, -.3], [-3.18, .46, .5, -.31], [-2.95, .78, .78, -.33], [-2.55, .94, .96, -.36], [-2.0, .99, 1.06, -.33], [-1.4, 1.0, 1.24, -.24],
        [-.6, 1.0, 1.5, -.11], [.3, 1.0, 1.78, .03], [1.3, .99, 1.82, .05], [2.0, .9, 1.55, .1], [2.5, .74, 1.08, .18], [2.85, .58, .72, .3], [2.95, 0, 0, .32]], 0, 0, 0, { color: body, e: 3, seg: 18 });
      B.sweep([[-1.45, 0, 0, -.55], [-1.3, 1.5, .42, -.56], [-.9, 1.86, .56, -.53], [.55, 1.86, .56, -.52], [.95, 1.5, .46, -.5], [1.1, 0, 0, -.5]], 0, 0, 0, { color: body, e: 4, seg: 16 });          // sponsons
      B.sweep([[-.45, 0, 0, 1.0], [-.3, .7, .3, 1.02], [.2, .9, .44, 1.1], [1.2, .86, .42, 1.1], [1.5, .6, .3, 1.04], [1.6, 0, 0, 1.0]], 0, 0, 0, { color: body, e: 3, seg: 14 });          // gearbox fairing
      B.lathe([[.13, 1.2], [.11, 1.4], [.1, 1.62]], 0, 0, .45, { color: dark, seg: 10 }); B.cyl(.012, .9, -.3, 1.4, -.4, { color: blk, seg: 4 }); B.cyl(.012, .6, .25, 1.3, 1.35, { color: blk, seg: 4 });
      /* tandem canopy: two blown glass bubbles (front gunner lower, pilot higher and behind), frame hoops, and a cockpit you can see through the glass */
      GL.sweep([[-2.86, 0, 0, -.02], [-2.7, .5, .36, .04], [-2.35, .8, .62, .1], [-1.85, .86, .74, .16], [-1.5, .82, .66, .2], [-1.4, 0, 0, .22]], 0, 0, 0, { e: 2.6, seg: 18 });
      GL.sweep([[-1.62, 0, 0, .34], [-1.46, .6, .5, .45], [-1.1, .88, .9, .56], [-.55, .9, .98, .6], [-.16, .84, .84, .58], [-.06, 0, 0, .56]], 0, 0, 0, { e: 2.6, seg: 18 });
      for (const f of [[-2.35, .82, .64, .1], [-1.5, .84, .68, .2], [-1.1, .9, .92, .56], [-.16, .86, .86, .58]]) B.sweep([[f[0] - .025, f[1], f[2], f[3]], [f[0] + .025, f[1], f[2], f[3]]], 0, 0, 0, { color: dark, e: 2.6, seg: 18 });
      for (const cz of [-1.95, -.75]) { const cy = cz < -1 ? -.18 : .24; B.rbox(.42, .5, .4, 0, cy, cz + .12, { color: 0x262624, b: .06 }); B.rbox(.42, .55, .1, 0, cy + .4, cz + .32, { color: 0x262624, b: .04 }); B.rbox(.6, .2, .22, 0, cy + .35, cz - .42, { color: 0x1a1b1c, b: .05 }); B.box(.5, .12, .01, 0, cy + .42, cz - .31, { color: 0x284838 }); }          // seats, instrument panels and screens
      // nose sensor turret: a rounded drum on a ball mount with a window each side, the pilot's night sensor above it
      B.ellipsoid(.3, .27, .27, 0, -.38, -3.18, { color: dark, rings: 6, seg: 14 }); B.box(.44, .26, .03, 0, -.4, -3.45, { color: glass });
      for (const sx of [-1, 1]) { B.cyl(.21, .16, sx * .38, -.38, -3.16, { rz: HP, color: dark, seg: 14 }); B.cyl(.13, .02, sx * .47, -.38, -3.2, { rz: HP, color: glass, seg: 12 }); }
      B.ellipsoid(.15, .12, .15, 0, -.02, -3.1, { color: dark, rings: 5, seg: 12 }); B.box(.2, .1, .02, 0, -.03, -3.25, { color: glass });
      // engines: round nacelles with a dark intake lip and a faired pylon into the fuselage, exhaust suppressors angled outward
      for (const sx of [-1, 1]) {
        B.sweep([[-.22, 0, 0], [-.16, .5, .5], [.15, .64, .64], [1.55, .64, .62], [1.85, .5, .48], [1.95, 0, 0]], sx * .74, .62, -.05, { color: body, e: 2, seg: 16 });
        B.lathe([[.2, -.02], [.27, 0], [.25, .04], [.14, .02], [0, .03]], sx * .74, .62, -.18, { rx: -HP, color: blk, seg: 14 });
        B.sweep([[-.16, 0, 0, .45], [-.1, .3, .48, .45], [1.7, .3, .5, .45], [1.76, 0, 0, .45]], sx * .55, 0, 0, { color: body, shade: .94, e: 4, seg: 12 });
        B.rbox(.38, .34, .6, sx * .86, .66, 2.0, { color: dark, ry: sx * .45, b: .07 }); B.box(.26, .22, .05, sx * 1.0, .66, 2.29, { color: blk, ry: sx * .45 });
        B.rbox(.04, .3, .8, sx * .93, -.52, -.3, { color: dark, b: .012 });          // sponson access panel
      }
      // tail boom: a tapering swept tube; swept fin, stabilator, tail gearbox fairing, tail wheel
      B.sweep([[2.3, .68, .68, .32], [3.6, .56, .58, .33], [5.5, .42, .44, .34], [7.0, .32, .34, .36], [7.6, .26, .26, .38], [7.75, 0, 0, .38]], 0, 0, 0, { color: body, e: 2.4, seg: 14 });
      B.prismX([[6.65, .3], [7.4, .3], [7.9, 2.05], [7.45, 2.05]], .12, 0, 0, 0, { color: body }); B.ellipsoid(.16, .16, .24, 0, 1.75, 7.68, { color: dark, rings: 5, seg: 12 });
      B.rbox(2.3, .07, .58, 0, .24, 7.4, { color: dark, b: .03, e: 4 }); for (const sx of [-1, 1]) B.rbox(.05, .26, .5, sx * 1.15, .3, 7.4, { color: dark, b: .02 });
      B.capTo(0, .1, 6.5, 0, -.5, 6.7, .035, .03, { color: blk, seg: 6 }); B.lathe([[.06, -.05], [.14, -.05], [.15, 0], [.14, .05], [.06, .05]], 0, -.55, 6.72, { rz: HP, color: 0x1a1a1a, seg: 12 });
      // main gear under the sponsons: round struts and rounded tyres
      for (const sx of [-1, 1]) {
        B.capTo(sx * .82, -.7, -.95, sx * 1.0, -1.18, -1.08, .05, .04, { color: blk, seg: 8 }); B.capTo(sx * .9, -.6, -.4, sx * 1.0, -1.15, -1.0, .035, .03, { color: blk, seg: 6 });
        B.lathe([[.1, -.08], [.24, -.08], [.28, -.04], [.285, 0], [.28, .04], [.24, .08], [.1, .08]], sx * 1.03, -1.2, -1.08, { rz: HP, color: 0x1a1a1a, seg: 16 }); B.cyl(.12, .18, sx * 1.03, -1.2, -1.08, { rz: HP, color: dark, seg: 10 });
      }
      // stub wings (bevelled, thin), pylons, a Hellfire rail launcher inboard and a 19-tube rocket pod with a rounded nose outboard
      for (const sx of [-1, 1]) {
        B.rbox(1.9, .1, .82, sx * 1.4, -.1, .25, { color: body, rz: sx * -.05, b: .04, e: 4 }); B.rbox(.06, .12, .6, sx * 2.34, -.13, .2, { color: sx > 0 ? 0x30ff60 : 0xff3030, b: .02 });
        B.rbox(.12, .32, .5, sx * 1.1, -.3, .25, { color: dark, b: .03 }); B.rbox(.12, .32, .5, sx * 1.95, -.33, .25, { color: dark, b: .03 });
        B.rbox(.42, .08, 1.5, sx * 1.1, -.5, .2, { color: dark, b: .025 });          // Hellfire launcher rail
        B.lathe([[0, -.75], [.24, -.74], [.3, -.65], [.3, .7], [.28, .75], [0, .755]], sx * 1.95, -.66, .2, { rx: -HP, color: pod, seg: 16 });
        B.lathe([[.3, -.03], [.305, 0], [.3, .03]], sx * 1.95, -.66, .3, { rx: -HP, color: dark, seg: 16 });
        for (let i = 0; i < 19; i++) { const ring = i === 0 ? 0 : i < 7 ? .11 : .21, n = i < 7 ? 6 : 12, a = (i < 7 ? i - 1 : i - 7) / n * 6.283; B.cyl(.04, .02, sx * 1.95 + Math.cos(a) * ring, -.66 + Math.sin(a) * ring, -.56, { rx: HP, color: 0x080808, seg: 6 }); }
      }
      // one Hellfire round: round body with an ogive seeker nose, cruciform wings and fins (drawn eight times; rounds disappear as they are fired)
      MS.lathe([[0, -.82], [.03, -.8], [.065, -.7], [.085, -.56], [.085, .66], [.07, .7], [0, .71]], 0, 0, 0, { rx: HP, color: team ? 0x4a503e : 0x6a6a5a, seg: 10 });
      for (let i = 0; i < 4; i++) { const a = i * HP + .785; MS.box(.02, .2, .22, Math.cos(a) * .12, Math.sin(a) * .12, -.25, { rz: a, color: 0x3a3c34 }); MS.box(.02, .17, .18, Math.cos(a) * .11, Math.sin(a) * .11, .6, { rz: a, color: 0x3a3c34 }); }
      // chin gun (its own group, so it turns toward the target): turret drum, receiver, round barrel with a flash hider
      CH.lathe([[0, -.1], [.2, -.1], [.21, 0], [.2, .1], [0, .1]], 0, 0, 0, { color: dark, seg: 12 }); CH.rbox(.18, .18, .5, 0, -.15, -.1, { color: blk, b: .04 });
      CH.cyl(.032, 1.3, 0, -.15, -.9, { rx: HP, color: blk, seg: 8 }); CH.cyl(.045, .14, 0, -.15, -1.55, { rx: HP, color: blk, seg: 8 }); CH.rbox(.08, .1, .3, .12, -.12, .05, { color: 0x4a5038, b: .02 });
      // main rotor: four blades with a rounded aerofoil section on a turned hub; tail rotor: four blades in the vertical plane
      RT.lathe([[0, -.15], [.3, -.13], [.32, 0], [.28, .1], [.12, .16], [0, .17]], 0, 0, 0, { color: 0x1c1c1c, seg: 12 });
      for (let i = 0; i < 4; i++) { const a = i * HP; RT.rbox(.42, .055, 5.7, Math.sin(a) * 3.15, -.02, Math.cos(a) * 3.15, { ry: a, color: blk, b: .02, e: 3, seg: 10 }); RT.rbox(.44, .065, .3, Math.sin(a) * 6.0, -.02, Math.cos(a) * 6.0, { ry: a, color: 0x8a8a2a, b: .02, e: 3, seg: 10 }); RT.rbox(.2, .12, .5, Math.sin(a) * .45, 0, Math.cos(a) * .45, { ry: a, color: 0x2a2a2a, b: .04 }); }
      for (let i = 0; i < 4; i++) { const a = i * HP; TR.rbox(.04, .16, 1.0, 0, Math.sin(a) * .55, Math.cos(a) * .55, { rx: -a, color: blk, b: .015, e: 3, seg: 8 }); }
      GW.box(.01, .1, .9, .93, -.5, .4, { color: rc.glow }); GW.box(.01, .1, .9, -.93, -.5, .4, { color: rc.glow }); GW.box(.14, .14, .01, 0, 1.4, 7.9, { color: rc.glow });
      c = rcache[key] = { body: B.geo(), glass: GL.geo(), rotor: RT.geo(), tail: TR.geo(), chin: CH.geo(), glow: GW.geo(), msl: MS.geo() };
    }
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    part(c.body, V.paint, root); part(c.glass, V.glass, root); part(c.glow, M.glow, root, false);
    const chin = group(root, 0, -.92, -1.9); part(c.chin, V.paint, chin);
    const hf = [];          // fired outboard-low first: index order is the order they leave the rails
    for (const dy of [-.78, -.6]) for (const dx of [.13, -.13]) for (const sx of [-1, 1]) { const ms = part(c.msl, V.paint, root); ms.position.set(sx * 1.1 + dx * sx, dy, .2); hf.push(ms); }
    hf.reverse();
    const rotor = new THREE.Mesh(c.rotor, M.matte); rotor.position.set(0, 1.62, .45); rotor.castShadow = true; root.add(rotor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(6.2, 32), V.disc.clone()); disc.rotation.x = -HP; disc.position.set(0, 1.6, .45); root.add(disc);
    const tail = new THREE.Mesh(c.tail, M.matte); tail.position.set(-.16, 1.75, 7.68); root.add(tail);
    const tdisc = new THREE.Mesh(new THREE.CircleGeometry(1.08, 24), disc.material); tdisc.rotation.y = HP; tdisc.position.set(-.2, 1.75, 7.68); root.add(tdisc);          // tail rotor blur, same fade as the main disc
    return { root, rotors: [rotor], tail, chin, disc, tdisc, hf, mz: 3.45, my: -1.07 };
  };
  for (const k of ['buildTank', 'buildSPAA', 'buildIFV', 'buildHeli']) { const f = G[k]; G[k] = team => { const m = f(team); camoize(m.root, team); return m; }; }
  G._mdl = { wheelSet, VC, vmats, mats, camoize };          // for g-assets.js (imported models)
})();
