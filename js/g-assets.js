'use strict';
/* g-assets.js — imported models in assets/models (from Sketchfab, credited in README.md and assets/models/CREDITS.txt):
     m1a2.glb    → the main battle tank (split into parts and given low-detail copies beforehand; see prepM1)
     ah64.glb    → the attack helicopter
     lav3.glb    → the wheeled fighting vehicle, and the hull and wheels of the air-defence vehicle
     soldier.glb → every soldier, skinned to the game's own rig so the existing animation drives it
   Each file is loaded once, split into the parts the game animates, baked into game units (metres, nose toward -Z, standing on y = 0)
   and merged per material. G.buildTank / buildHeli / buildIFV / buildSPAA / buildSoldier then build from these templates; until a file has
   loaded, or if it cannot be (the page opened from file://, a missing file), the built-in procedural models are used.
   Vehicle paint goes through G.camo (g-models.js): the current map's camouflage colours over the model's own light and dark. */
(function () {
  const HP = Math.PI / 2, D = G._mdl, A = G.ASSET = {};
  const proc = { tank: G.buildTank, heli: G.buildHeli, ifv: G.buildIFV, spaa: G.buildSPAA, soldier: G.buildSoldier };
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const ss = (a, b, v) => { const t = G.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* ---------------------------------------------------------------- geometry helpers */
  function meshesOf(root) { const out = []; root.updateMatrixWorld(true); root.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  const boxOf = list => { const b = new THREE.Box3(); for (const m of [].concat(list)) b.expandByObject(m); return b; };
  const within = (o, name) => { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; };
  function bake(m, X) { const g = m.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(X, m.matrixWorld)); return g; }
  function merge(geos) {
    let nv = 0, ni = 0; for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let ov = 0, oi = 0;
    for (const g of geos) {
      const c = g.attributes.position.count; P.set(g.attributes.position.array, ov * 3);
      if (g.attributes.normal) N.set(g.attributes.normal.array, ov * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, ov * 2);
      if (g.index) { const ia = g.index.array; for (let k = 0; k < ia.length; k++) I[oi + k] = ia[k] + ov; oi += ia.length; } else { for (let k = 0; k < c; k++) I[oi + k] = ov + k; oi += c; }
      ov += c;
    }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(U, 2)); out.setIndex(new THREE.BufferAttribute(I, 1)); out.computeBoundingBox(); out.computeBoundingSphere(); return out;
  }
  /* meshes baked with X and merged per material: [{ geo, mat }]; off = where the part's origin sits in the vehicle, for the camouflage */
  function byMaterial(list, X, off) {
    const map = new Map(); for (const m of list) { if (!map.has(m.material)) map.set(m.material, []); map.get(m.material).push(bake(m, X)); }
    const out = []; for (const [mat, geos] of map) { const geo = merge(geos); G.camo.cp(geo, off ? new THREE.Matrix4().makeTranslation(off.x, off.y, off.z) : null); out.push({ geo, mat }); } return out;
  }
  const shift = (X, p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z).multiply(X);
  /* soldiers' uniform colour: the original cloth is turned toward one colour while keeping its light and dark (pattern, folds, dirt) */
  function recolor(m, rgb, k) {
    const U = { uRecol: { value: new THREE.Vector3(rgb[0], rgb[1], rgb[2]) }, uRecolK: { value: k } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform vec3 uRecol; uniform float uRecolK;')
        .replace('#include <map_fragment>', '#ifdef USE_MAP\nvec4 texelColor = mapTexelToLinear(texture2D(map, vUv));\nfloat rl = dot(texelColor.rgb, vec3(.299, .587, .114));\ntexelColor.rgb = mix(texelColor.rgb, rl * uRecol, uRecolK);\ndiffuseColor *= texelColor;\n#endif');
    };
    m.customProgramCacheKey = () => 'recol';
    return m;
  }
  /* vehicle paint: the map's camouflage (G.camo) over each texture's own light and dark; skip = materials left as they are (glass, lights,
     tracks, tyres); det = how much of the texture's light and dark to keep (less where the original paint has a pattern of its own) */
  const lumOf = (mat, t) => () => mat.userData.surf || (t && t.userData.lum) || mat.userData.lum || .25;
  /* the brightness a material really shows: its colour texture sampled at the centre of every triangle that uses it, and the median
     of that by triangle area (a texture atlas is often mostly dark unused space, so the plain average of the image says little; the
     median is the paint itself rather than the dark rubber, bolts and baked shadow around it) */
  const lumImg = new Map();
  function calib(lists) {
    const acc = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const list of lists) for (const q of list || []) {
      const t = q.mat.map; if (!t || !t.image || !q.geo.attributes.uv) continue;
      let L = lumImg.get(t.image);
      if (!L) { const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); try { g.drawImage(t.image, 0, 0, S, S); } catch (e) { continue; } const d = g.getImageData(0, 0, S, S).data; L = new Float32Array(S * S); for (let k = 0; k < S * S; k++) L[k] = .2126 * (d[k * 4] / 255) ** 2.2 + .7152 * (d[k * 4 + 1] / 255) ** 2.2 + .0722 * (d[k * 4 + 2] / 255) ** 2.2; lumImg.set(t.image, L); }
      const P = q.geo.attributes.position, U = q.geo.attributes.uv, I = q.geo.index, n = I ? I.count : P.count; let s = acc.get(q.mat); if (!s) acc.set(q.mat, s = { h: new Float64Array(256), w: 0 });
      for (let k = 0; k < n; k += 3) {
        const i0 = I ? I.getX(k) : k, i1 = I ? I.getX(k + 1) : k + 1, i2 = I ? I.getX(k + 2) : k + 2;
        a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2); const ar = b.sub(a).cross(c.sub(a)).length(); if (!(ar > 0)) continue;
        let u = (U.getX(i0) + U.getX(i1) + U.getX(i2)) / 3, v = (U.getY(i0) + U.getY(i1) + U.getY(i2)) / 3; u -= Math.floor(u); v -= Math.floor(v);
        const l = L[Math.min(63, v * 64 | 0) * 64 + Math.min(63, u * 64 | 0)]; s.h[Math.min(255, Math.sqrt(l) * 256 | 0)] += ar; s.w += ar;
      }
    }
    for (const [mat, s] of acc) { if (!(s.w > 0)) continue; let c = 0, k = 0; for (; k < 256; k++) { c += s.h[k]; if (c >= s.w * .55) break; } mat.userData.surf = Math.max(.01, ((k + .5) / 256) ** 2); }
  }
  function painter(cache, team, skip, det) {
    return mat => {
      let m = cache.get(mat);
      if (!m) {
        m = mat.clone();
        if (!mat.transparent && !(skip && skip.test(mat.name))) {
          const c = mat.color, sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
          if (m.map) G.camo.apply(m, team, { lum: lumOf(mat, mat.map), det });
          else if (sat > .04) G.camo.apply(m, team, { lum: .2126 * c.r + .7152 * c.g + .0722 * c.b, det: 0 });          // plain painted parts; plain black and grey ones (metal, rubber) stay as they are
        }
        m.envMapIntensity = .8; cache.set(mat, m);
      }
      return m;
    };
  }
  function addParts(list, parent, paint, shadow) {
    for (const q of list) { const m = new THREE.Mesh(q.geo, paint(q.mat)); m.castShadow = shadow !== false && !q.mat.transparent; m.receiveShadow = true; parent.add(m); }
  }
  function glowStrips(boxes, col) { G.batchAt(0, 0, 0); const B = new G.Batch(); for (const b of boxes) B.box(b[0], b[1], b[2], b[3], b[4], b[5], { color: col }); return B.geo(); }
  function glowMesh(geo, parent) { const m = new THREE.Mesh(geo, D.mats().glow); parent.add(m); return m; }

  /* ---------------------------------------------------------------- AH-64 → attack helicopter (0.8 scale: about 12 m long, 11.7 m rotor) */
  function prepHeli(src) {
    const s = .8, ms = meshesOf(src);
    const X = new THREE.Matrix4().makeTranslation(0, -1.3 - .43 * s, 0).multiply(new THREE.Matrix4().makeRotationY(-HP)).multiply(new THREE.Matrix4().makeScale(s, s, s));
    const P = (x, y, z) => V3(x, y, z).applyMatrix4(X);
    const part = { body: [], rotor: [], tail: [], chin: [] }, hf = {};
    for (const m of ms) {
      const b = boxOf(m), c = b.getCenter(V3());
      if (/^ah1[56][TB][LR]B?-/.test(m.name)) (hf[m.name] = hf[m.name] || []).push(m);          // the eight Hellfires
      else if (b.min.y > 3.85 && b.max.x < 8) part.rotor.push(m);          // blades, hub and mast head
      else if (b.min.x > 8.4 && b.min.y > 2.5) part.tail.push(m);          // tail rotor blades and hub
      else if (c.x < -2 && c.x > -4 && b.max.y < 1.45 && Math.abs(c.z) < .35) part.chin.push(m);          // 30 mm chin gun
      else part.body.push(m);
    }
    const piv = { rotor: P(-.02, 4.4, -.015), tail: P(8.84, 4.17, .9), chin: P(-2.5, 1.05, .05) };
    /* rounds leave the rails outboard-low first: m.hf[i] is hidden once i >= rounds left, so that order goes last */
    const rounds = Object.keys(hf).map(k => { const c = boxOf(hf[k]).getCenter(V3()); return { parts: byMaterial(hf[k], X), sc: (k[4] === 'T' ? 0 : 2) + (Math.abs(c.z) > 1.64 ? 1 : 0), z: c.z }; })
      .sort((a, b) => a.sc - b.sc || a.z - b.z);
    const mzp = P(-3.9, .85, .03), body = byMaterial(part.body, X), bb = new THREE.Box3(); for (const q of body) bb.union(q.geo.boundingBox);
    const hw = (bb.max.x - bb.min.x) / 2, H = { body, rotor: byMaterial(part.rotor, shift(X, piv.rotor), piv.rotor), tail: byMaterial(part.tail, shift(X, piv.tail), piv.tail), chin: byMaterial(part.chin, shift(X, piv.chin), piv.chin),
      hf: rounds.map(r => r.parts), piv, mz: -mzp.z, my: mzp.y, discR: 7.3 * s, tdiscR: 1.4 * s,
      glow: [0, 1].map(t => glowStrips([[.01, .08, 1.1, .62, -.5, .1], [.01, .08, 1.1, -.62, -.5, .1], [.12, .12, .01, 0, bb.max.y - .5, bb.max.z - .25]], D.VC[t].glow)), hw, paint: [new Map(), new Map()] };
    calib([H.body, H.rotor, H.tail, H.chin].concat(H.hf));
    return H;
  }
  function buildHeli(team) {
    const H = A.heli, paint = painter(H.paint[team], team, /glass|lens/i, 1), root = new THREE.Group(); root.rotation.order = 'YXZ';
    addParts(H.body, root, paint);
    const grp = p => { const g = new THREE.Group(); g.position.copy(p); g.rotation.order = 'YXZ'; root.add(g); return g; };
    const rotor = grp(H.piv.rotor); addParts(H.rotor, rotor, paint);
    const tail = grp(H.piv.tail); addParts(H.tail, tail, paint, false);
    const chin = grp(H.piv.chin); addParts(H.chin, chin, paint);
    const hf = H.hf.map(parts => { const g = new THREE.Group(); addParts(parts, g, paint); root.add(g); return g; });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(H.discR, 36), D.vmats().disc.clone()); disc.rotation.x = -HP; disc.position.copy(H.piv.rotor); disc.position.y += .08; root.add(disc);
    const tdisc = new THREE.Mesh(new THREE.CircleGeometry(H.tdiscR, 24), disc.material); tdisc.rotation.y = HP; tdisc.position.copy(H.piv.tail); root.add(tdisc);
    glowMesh(H.glow[team], root);
    return { root, rotors: [rotor], tail, chin, disc, tdisc, hf, mz: H.mz, my: H.my };
  }

  /* ---------------------------------------------------------------- M1A2 → main battle tank (real size). m1a2.glb was split and baked into game space
     beforehand (the packing step: nose toward -Z, tracks on y = 0, hull centred): nodes hull / turret / gun / barrel / trackL / trackR and
     wheel_<side>_<n> (one road wheel, return roller and sprocket per side, with every station it is drawn at), each placed at its pivot,
     plus lo_* copies with about a third of the triangles, shown instead beyond 60 m. */
  function prepM1(src) {
    const nodes = {}; src.traverse(o => { if (o.name && !o.isMesh && !nodes[o.name]) nodes[o.name] = o; });
    const grab = name => {
      const n = nodes[name]; if (!n) return null; const out = [], at = n.position.clone(), M = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z);
      for (const me of n.children) if (me.isMesh) { G.camo.cp(me.geometry, M); out.push({ geo: me.geometry, mat: me.material }); }
      return { parts: out, at, ex: n.userData.extras };
    };
    const K = { paint: [new Map(), new Map()] };
    for (const k of ['hull', 'turret', 'gun', 'barrel', 'trackL', 'trackR']) K[k] = { hi: grab(k), lo: grab('lo_' + k) };
    K.wheels = Object.keys(nodes).filter(k => /^wheel_/.test(k)).map(k => ({ hi: grab(k), lo: grab('lo_' + k) }));
    let most = null; for (const W of K.wheels) if (!most || W.hi.ex.st.length > most.ex.st.length) most = W.hi;
    const pv = src.userData.gltf.asset.extras.pivot;
    K.wr = most.ex.r; K.mz = -pv.muzzle[2]; K.my = pv.gun[1]; K.pivot = -pv.gun[2];
    const hb = new THREE.Box3(); for (const q of K.hull.hi.parts) hb.union(q.geo.boundingBox);
    const hx = hb.max.x, rz = hb.max.z;
    calib(['hull', 'turret', 'gun', 'barrel'].map(k => K[k].hi.parts).concat(K.wheels.map(W => W.hi.parts)));
    K.glow = [0, 1].map(t => glowStrips([[.01, .07, 1.7, hx + .01, 1.36, -.4], [.01, .07, 1.7, -hx - .01, 1.36, -.4], [.32, .08, .01, .95, 1.42, rz - .02], [.32, .08, .01, -.95, 1.42, rz - .02]], D.VC[t].glow));
    return K;
  }
  function buildTank(team) {
    const K = A.tank, paint = painter(K.paint[team], team, /track|glass/i, 1), hi = [], lo = [];
    const grp = (parent, p) => { const g = new THREE.Group(); if (p) g.position.copy(p); g.rotation.order = 'YXZ'; if (parent) parent.add(g); return g; };
    const put = (P, parent, mf) => {
      for (const lod of ['hi', 'lo']) {
        const S = P[lod]; if (!S) continue;
        for (const q of S.parts) { const m = new THREE.Mesh(q.geo, mf ? mf(q.mat) : paint(q.mat)); m.castShadow = !q.mat.transparent; m.receiveShadow = true; m.visible = lod === 'hi'; parent.add(m); (lod === 'hi' ? hi : lo).push(m); }
      }
    };
    const root = grp(null), hull = grp(root); put(K.hull, hull); glowMesh(K.glow[team], hull);
    /* each tank has its own track material, so its tracks run at their own speed (the texture's v runs 1.26 per metre of track);
       dusty and matt, or the dark steel only mirrors the blue sky */
    const tracks = ['trackL', 'trackR'].map(k => { const tm = K[k].hi.parts[0].mat.clone(); tm.map = G.texClone(tm.map); tm.color.setHex(0xc9bba2); tm.roughness = .95; tm.envMapIntensity = .35; put(K[k], hull, () => tm); return tm; });
    const wheels = grp(hull);
    for (const W of K.wheels) for (const lod of ['hi', 'lo']) {
      const S = W[lod]; if (!S) continue; const list = S.ex.st.map(p => [p[0], p[1], p[2], 0, K.wr / S.ex.r, 1]);
      for (const q of S.parts) { const im = D.wheelSet(q.geo, paint(q.mat), list); im.receiveShadow = true; im.visible = lod === 'hi'; wheels.add(im); (lod === 'hi' ? hi : lo).push(im); }
    }
    const turret = grp(hull, K.turret.hi.at); put(K.turret, turret);
    const gun = grp(turret, K.gun.hi.at.clone().sub(K.turret.hi.at)); put(K.gun, gun);
    const barrel = grp(gun); put(K.barrel, barrel);
    return { root, hull, turret, gun, barrel, cupola: null, wheels, tracks, trackK: 1.26, wr: K.wr, mz: K.mz, my: K.my, gunMin: -.16, gunMax: .35, pivot: K.pivot, lod: { hi, lo } };
  }

  /* ---------------------------------------------------------------- LAV III → wheeled fighting vehicle; its hull and wheels also carry the air-defence turret.
     Real size (7.5 m); shifted so the turret ring sits on the vehicle's centre, which is where the game aims and fires from. */
  function prepLAV(src) {
    const ms = meshesOf(src), X = new THREE.Matrix4().makeTranslation(0, .05, -.64).multiply(new THREE.Matrix4().makeRotationY(HP));
    const P = (x, y, z) => V3(x, y, z).applyMatrix4(X);
    const part = { hull: [], turret: [], gun: [], barrel: [] }, wheels = {};
    for (const m of ms) {
      let w = null; for (let p = m; p; p = p.parent) { const r = /^(wheel|tire)(\d*)$/.exec(p.name); if (r) { w = r[2] || '1'; break; } }
      if (w) (wheels[w] = wheels[w] || []).push(m);
      else if (within(m, 'mount')) (within(m, 'weapon') ? part.barrel : part.gun).push(m);          // 25 mm gun on its mount (the coaxial gun rides along)
      else if (within(m, 'turret')) part.turret.push(m);
      else part.hull.push(m);
    }
    const tur = V3(0, 2.05, 0), gp = P(.45, 2.355, 0), muz = P(2.2, 2.355, 0);
    // wheels: one rim + tyre per side, instanced at every station on that side (the front two axles steer)
    const sides = { L: { st: [] }, R: { st: [] } }; let wr = .55;
    for (const k of Object.keys(wheels)) {
      const b = boxOf(wheels[k]), c = b.getCenter(V3()).applyMatrix4(X), sd = c.x < 0 ? 'L' : 'R';
      sides[sd].st.push(c); wr = (b.max.y - b.min.y) / 2;
      if (!sides[sd].parts) sides[sd].parts = byMaterial(wheels[k], shift(X, c), c);
    }
    const hull = byMaterial(part.hull, X), hb = new THREE.Box3(); for (const q of hull) hb.union(q.geo.boundingBox);
    const strips = t => glowStrips([[.01, .07, 1.5, hb.max.x - .02, 1.75, .2], [.01, .07, 1.5, hb.min.x + .02, 1.75, .2], [.3, .08, .01, .8, 1.55, hb.min.z + .02], [.3, .08, .01, -.8, 1.55, hb.min.z + .02]], D.VC[t].glow);
    const Lv = { hull, turret: byMaterial(part.turret, shift(X, tur), tur), gun: byMaterial(part.gun, shift(X, gp), gp), barrel: byMaterial(part.barrel, shift(X, gp), gp),
      tur, gp, mz: -muz.z, pivot: -gp.z, my: gp.y, wr, sides, roof: 2.08, glow: [strips(0), strips(1)], paint: [new Map(), new Map()] };
    calib([Lv.hull, Lv.turret, Lv.gun, Lv.barrel, sides.L.parts, sides.R.parts]);
    return Lv;
  }
  function lavBase(team) {
    const L = A.lav, paint = painter(L.paint[team], team, /lens|glass|tire|tyre|rubber/i, .7), root = new THREE.Group(); root.rotation.order = 'YXZ';
    const hull = new THREE.Group(); hull.rotation.order = 'YXZ'; root.add(hull); addParts(L.hull, hull, paint); glowMesh(L.glow[team], hull);
    const wheels = new THREE.Group(); hull.add(wheels);
    for (const sd of ['L', 'R']) {
      const S = L.sides[sd], list = S.st.map(c => [c.x, c.y, c.z, c.z < 0 ? 1 : 0, 1, 1]);
      for (const q of S.parts) wheels.add(D.wheelSet(q.geo, paint(q.mat), list));
    }
    return { root, hull, wheels, paint };
  }
  function buildIFV(team) {
    const L = A.lav, b = lavBase(team);
    const turret = new THREE.Group(); turret.position.copy(L.tur); turret.rotation.order = 'YXZ'; b.hull.add(turret); addParts(L.turret, turret, b.paint);
    const gun = new THREE.Group(); gun.position.copy(L.gp).sub(L.tur); gun.rotation.order = 'YXZ'; turret.add(gun); addParts(L.gun, gun, b.paint);
    const barrel = new THREE.Group(); gun.add(barrel); addParts(L.barrel, barrel, b.paint);
    return { root: b.root, hull: b.hull, turret, gun, barrel, wheels: b.wheels, tracks: null, wr: L.wr, mz: L.mz, my: L.my, pivot: L.pivot, gunMin: -.16, gunMax: .9 };
  }
  function buildSPAA(team) {
    const L = A.lav, b = lavBase(team), p = proc.spaa(team);          // the built-in air-defence turret (already in camouflage), moved onto the LAV hull
    b.hull.add(p.turret); p.turret.position.set(0, L.roof, 0);
    return { root: b.root, hull: b.hull, turret: p.turret, gun: p.gun, barrel: p.barrel, radar: null, wheels: b.wheels, tracks: null, wr: L.wr, mz: 3.42, my: 2.82, pivot: .25, gunMin: -.12, gunMax: 1.25 };
  }

  /* ---------------------------------------------------------------- Army Character → soldiers (0.75 scale: 1.89 m with the helmet).
     The figure stands in an A-pose with no skeleton. It is skinned to the game's rig: pelvis (root), torso (waist pivot), head (neck),
     arms + weapon (shoulder pivot), and hip / knee for each leg, with weights that blend across each joint, so the existing walk, crouch,
     aim and death animation bend it smoothly. Before skinning, the arms are bent into the rifle hold with a two-bone solve:
     upper arm and forearm each turn rigidly, blended over the elbow. */
  const J = { hip: .9, knee: .55, waist: .99, sho: 1.43, neck: 1.59, hx: .1 };
  function prepSoldier(src) {
    const s = .75, ms = meshesOf(src), X = new THREE.Matrix4().makeTranslation(0, 1.25 * s, 0).multiply(new THREE.Matrix4().makeRotationY(-HP)).multiply(new THREE.Matrix4().makeScale(s, s, s));
    const parts = ms.map(m => ({ geo: bake(m, X), mat: m.material }));
    const isArm = (x, y) => (y > 1.0 && Math.abs(x) > .205) || (y > .6 && Math.abs(x) > .33);          /* outside the torso; low down only the hands and fingertips reach that far out */
    // the rest pose of each arm, measured from the mesh: shoulder, elbow (half way down), hand (lowest part)
    const rest = {};
    for (const sd of [1, -1]) {
      const pts = []; for (const q of parts) { const a = q.geo.attributes.position.array; for (let i = 0; i < a.length; i += 3) if (isArm(a[i], a[i + 1]) && Math.sign(a[i]) === sd) pts.push([a[i], a[i + 1], a[i + 2]]); }
      let lo = 1e9; for (const p of pts) lo = Math.min(lo, p[1]);
      const avg = f => { const c = V3(); let n = 0; for (const p of pts) if (f(p)) { c.x += p[0]; c.y += p[1]; c.z += p[2]; n++; } return n ? c.multiplyScalar(1 / n) : null; };
      const W = avg(p => p[1] < lo + .09), Sz = avg(p => p[1] > J.sho - .1), S = V3(sd * .235, J.sho, Sz ? Sz.z : 0), ye = (S.y + W.y) / 2 + .01, E = avg(p => Math.abs(p[1] - ye) < .025) || S.clone().lerp(W, .5);
      rest[sd] = { S, E, W };
    }
    /* targets: right hand on the pistol grip, left hand under the receiver; elbows down and slightly out */
    const target = { 1: { H: V3(.08, 1.24, -.31), pole: V3(.5, .9, .05) }, '-1': { H: V3(.05, 1.27, -.42), pole: V3(-.45, .9, -.15) } };
    const pose = {};
    for (const sd of [1, -1]) {
      const r = rest[sd], L1 = r.S.distanceTo(r.E), L2 = r.E.distanceTo(r.W), S = r.S, H = target[sd].H.clone();
      const dir = H.clone().sub(S); let d = dir.length(); dir.normalize(); d = Math.min(d, L1 + L2 - .002);
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      const pole = target[sd].pole.clone().sub(S); pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      const E2 = S.clone().add(dir.clone().multiplyScalar(a)).add(pole.multiplyScalar(h)), H2 = S.clone().add(dir.clone().multiplyScalar(d));
      const q1 = new THREE.Quaternion().setFromUnitVectors(r.E.clone().sub(S).normalize(), E2.clone().sub(S).normalize());
      const q2 = new THREE.Quaternion().setFromUnitVectors(r.W.clone().sub(r.E).normalize(), H2.clone().sub(E2).normalize());
      pose[sd] = { r, L1, E2, q1, q2, ax: r.E.clone().sub(S).normalize() };
    }
    const tv = V3(), tn = V3(), v1 = V3(), v2 = V3(), n1 = V3(), n2 = V3();
    for (const q of parts) {
      const g = q.geo, pa = g.attributes.position, na = g.attributes.normal, n = pa.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), o = i * 4; let w;
        if (isArm(x, y)) {
          const P2 = pose[Math.sign(x)], r = P2.r; tv.set(x, y, z); tn.set(na.getX(i), na.getY(i), na.getZ(i));
          const u = tv.clone().sub(r.S).dot(P2.ax), wf = ss(P2.L1 - .05, P2.L1 + .05, u);
          v1.copy(tv).sub(r.S).applyQuaternion(P2.q1).add(r.S); v2.copy(tv).sub(r.E).applyQuaternion(P2.q2).add(P2.E2);
          n1.copy(tn).applyQuaternion(P2.q1); n2.copy(tn).applyQuaternion(P2.q2);
          tv.copy(v1).lerp(v2, wf); tn.copy(n1).lerp(n2, wf).normalize(); pa.setXYZ(i, tv.x, tv.y, tv.z); na.setXYZ(i, tn.x, tn.y, tn.z);
          w = y > 1.3 ? ss(.2, .29, Math.abs(x)) : 1;          // the top of the shoulder shares the torso
          si[o] = 3; sw[o] = w; si[o + 1] = 1; sw[o + 1] = 1 - w;
        } else if (y > J.neck - .04) { w = ss(J.neck - .04, J.neck + .03, y); si[o] = 2; sw[o] = w; si[o + 1] = 1; sw[o + 1] = 1 - w; }
        else if (y >= J.hip + .02) { w = ss(J.waist - .05, J.waist + .05, y); si[o] = 1; sw[o] = w; si[o + 1] = 0; sw[o + 1] = 1 - w; }
        else {
          const hip = x < 0 ? 4 : 6, wl = 1 - ss(J.hip - .07, J.hip + .02, y), wk = 1 - ss(J.knee - .05, J.knee + .05, y);
          si[o] = 0; sw[o] = 1 - wl; si[o + 1] = hip; sw[o + 1] = wl * (1 - wk); si[o + 2] = hip + 1; sw[o + 2] = wl * wk;
        }
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      pa.needsUpdate = na.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
    }
    return { parts, paint: {}, glow: {} };
  }
  /* uniform colour over the camouflage per kind: ours sand, theirs olive / dark grey / khaki; face and glasses untouched */
  const KIND = { rifle: [1.05, 1.15, .82], rush: [.72, .76, .82], heavy: [.85, .9, .7], marks: [1.6, 1.42, 1.0], ally: [2.25, 1.92, 1.32], allyH: [2.0, 1.72, 1.18] };
  function buildSoldier(key, tube) {
    const S = A.soldier, k = KIND[key] || KIND.rifle, cache = S.paint[key] || (S.paint[key] = new Map());
    const paint = mat => { let m = cache.get(mat); if (!m) { m = mat.clone(); m.skinning = true; if (!/head|sungla/i.test(mat.name) && !mat.transparent && m.map) recolor(m, k, .78); m.envMapIntensity = .7; cache.set(mat, m); } return m; };
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const grp = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; parent.add(g); return g; };
    const upper = grp(root, 0, J.waist, 0), head = grp(upper, 0, J.neck - J.waist, 0), arms = grp(upper, 0, J.sho - J.waist, 0);
    const hipL = grp(root, -J.hx, J.hip, 0), kneeL = grp(hipL, 0, J.knee - J.hip, 0), hipR = grp(root, J.hx, J.hip, 0), kneeR = grp(hipR, 0, J.knee - J.hip, 0);
    root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton([root, upper, head, arms, hipL, kneeL, hipR, kneeR]);
    for (const q of S.parts) { const m = new THREE.SkinnedMesh(q.geo, paint(q.mat)); m.castShadow = !q.mat.transparent; m.receiveShadow = true; root.add(m); m.bind(skel); }
    const sp = G.soldierParts(key), gm = D.mats();
    const gun = new THREE.Mesh(sp.gun, gm.cloth); gun.castShadow = true; arms.add(gun);
    if (tube) { const t = new THREE.Mesh(G.tubeGeo(tube), gm.cloth); t.castShadow = true; t.position.set(0, .02, -.02); upper.add(t); }
    if (/^ally/.test(key)) { if (!S.glow[key]) S.glow[key] = glowStrips([[.06, .04, .004, .165, .39, -.162], [.06, .04, .004, -.165, .39, -.162], [.09, .035, .004, 0, .43, .158]], 0x4ab4ff); glowMesh(S.glow[key], upper); }
    return { root, upper, head, arms, hipL, kneeL, hipR, kneeR, mz: sp.mz };
  }

  /* ---------------------------------------------------------------- load, then switch the builders over */
  function load() {
    const base = 'assets/models/', one = (f, fn) => G.loadGLB(base + f).then(fn).catch(err => console.warn('[models] ' + f + ' not loaded, using the built-in model:', err && err.message));
    return Promise.all([one('m1a2.glb', r => { A.tank = prepM1(r); }), one('ah64.glb', r => { A.heli = prepHeli(r); }), one('lav3.glb', r => { A.lav = prepLAV(r); }), one('soldier.glb', r => { A.soldier = prepSoldier(r); })]);
  }
  G.assetsPending = location.protocol !== 'file:' && G.gfx.models;          // the low graphics preset (phones by default) keeps to the light procedural models
  G.assetsReady = (G.assetsPending ? load() : Promise.resolve()).then(() => { G.assetsPending = false; });
  G.buildTank = team => A.tank ? buildTank(team) : proc.tank(team);
  G.buildHeli = team => A.heli ? buildHeli(team) : proc.heli(team);
  G.buildIFV = team => A.lav ? buildIFV(team) : proc.ifv(team);
  G.buildSPAA = team => A.lav ? buildSPAA(team) : proc.spaa(team);
  G.buildSoldier = (key, tube) => A.soldier && SOLDIER_OK(key) ? buildSoldier(key, tube) : proc.soldier(key, tube);
  function SOLDIER_OK(key) { return !!KIND[key]; }
})();
