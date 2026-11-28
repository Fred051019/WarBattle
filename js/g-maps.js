'use strict';
/* g-maps.js — battle maps. Each map is a walled square (130 m, or 190 m for the armoured front) so navigation and spawns line up,
   with its own cover, light, sky and objective layout. G.buildWorld(scene, mapId) returns a disposable world. */
(function () {
  const Batch = G.Batch;
  let PX = 0, PZ = 0, PRY = 0, PY = 0;
  /* the lowest ground within r of (x, z), a little under it: a prop set there is sunk on a slope rather than floating */
  function baseAt(x, z, r) { let m = G.hAt(x, z); if (r) for (const q of [[r, 0], [-r, 0], [0, r], [0, -r]]) m = Math.min(m, G.hAt(x + q[0], z + q[1])); return m - (r ? .04 : 0); }
  /* place the next prop: position, yaw and the height it stands on (the ground there unless given; at(0, 0, 0) means absolute coordinates) */
  function at(x, z, ry, y) { PX = x || 0; PZ = z || 0; PRY = ry || 0; PY = y != null ? y : (G.terrain.on && (PX || PZ) ? baseAt(PX, PZ, 1.2) : 0); G.batchAt(PX, PZ, PRY, PY); }
  function pcol(lx, lz, w, d, y0, y1, mat, lry) { const c = Math.cos(PRY), s = Math.sin(PRY); return G.addCollider(PX + lx * c + lz * s, PZ - lx * s + lz * c, w, d, y0 + PY, y1 + PY, PRY + (lry || 0), mat); }
  const addC = (x, z, w, d, y0, y1, ry, mat) => G.addCollider(x, z, w, d, y0 + PY, y1 + PY, ry, mat);          // absolute x, z; heights over the current base

  /* Ground that blends three textures (say dirt, grass and scorched earth) by a per-vertex 'splat' weight. The texture brightness acts as
     a height, so grass gives way to dirt in its darker gaps rather than fading evenly; a very large-scale copy of the base texture breaks up
     the tiling. o = { tex: [a, b, c], scale: [sa, sb, sc] (repeats per ground UV unit), tint: [hex, hex, hex], vertexColors } */
  G.groundMat = function (o) {
    const m = new THREE.MeshStandardMaterial({ map: o.tex[0], roughness: 1, vertexColors: !!o.vertexColors });
    const U = { tB: { value: o.tex[1] }, tC: { value: o.tex[2] }, uScale: { value: new THREE.Vector3(o.scale[0], o.scale[1], o.scale[2]) },
      uTA: { value: G.col(o.tint[0]) }, uTB: { value: G.col(o.tint[1]) }, uTC: { value: G.col(o.tint[2]) } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nattribute vec3 splat;\nvarying vec3 vSplat;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D tB; uniform sampler2D tC; uniform vec3 uScale; uniform vec3 uTA; uniform vec3 uTB; uniform vec3 uTC;\nvarying vec3 vSplat;')
        .replace('#include <map_fragment>', [
          'vec4 gA = mapTexelToLinear(texture2D(map, vUv * uScale.x)), gB = mapTexelToLinear(texture2D(tB, vUv * uScale.y)), gC = mapTexelToLinear(texture2D(tC, vUv * uScale.z));',
          'vec3 gw = max(vSplat, vec3(0.)) * (vec3(dot(gA.rgb, vec3(.333)), dot(gB.rgb, vec3(.333)), dot(gC.rgb, vec3(.333))) * 1.6 + .2);',
          'gw = gw * gw * gw; gw /= max(gw.x + gw.y + gw.z, 1e-5);',
          'float gm = mapTexelToLinear(texture2D(map, vUv * .061)).g;',
          'diffuseColor.rgb *= (gA.rgb * uTA * gw.x + gB.rgb * uTB * gw.y + gC.rgb * uTC * gw.z) * (.72 + gm * 1.1);'].join('\n'));
    };
    return m;
  };
  /* smooth value noise in 0..1 (seeded lattice, smoothstep interpolation) */
  G.vnoise = function (x, z, seed) {
    const h = (i, j) => { const t = Math.sin(i * 127.1 + j * 311.7 + (seed || 0) * 74.7) * 43758.5453; return t - Math.floor(t); };
    const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return (h(i, j) * (1 - su) + h(i + 1, j) * su) * (1 - sv) + (h(i, j + 1) * (1 - su) + h(i + 1, j + 1) * su) * sv;
  };

  G.MAPS = [
    { id: 'crossroads', name: '焦土十字路口', desc: '黃昏的廢墟城鎮。街道筆直、樓房殘破，中央有戰車殘骸。' },
    { id: 'harbor', name: '灰港貨櫃場', desc: '陰天的貨櫃碼頭。貨櫃堆成窄巷，適合近戰與繞後。' },
    { id: 'outpost', name: '沙丘前哨站', desc: '正午的沙漠基地。外圍開闊，中央是防爆牆圍起的營區。' },
    { id: 'frontline', name: '鐵砧防線', desc: '280 公尺見方的大型戰場。由南向北依序是檢查哨、運河與三座橋、燃料庫與雷達站、廢墟市鎮、指揮部。', assault: true },
    { id: 'highland', name: '斷脊高地', desc: '380 公尺見方的山地戰場，地勢由南往北爬升 18 公尺：山丘村落與教堂鐘樓、河谷與渡口、採石場與發電廠、三道山口、山頂要塞。', assault: true, only: 'assault' }
  ];
  const ENV = {
    /* camo: vehicle camouflage, [ours, theirs] x [base, second, third] (sRGB albedo, measured against the map's ground textures and
       tints so the paint sits a little lighter than the dirt it drives on; theirs darker and cooler), s = blotch frequency (1/m) */
    highland: { camo: { s: .5, pal: [[0x585c3e, 0x3a402a, 0x68563c], [0x3e4430, 0x282c20, 0x4e4432]] }, half: 190.5, terrain: true, fog: 0xaab0ac, dens: .0033, sun: 0xfff0d6, sunI: 1.6, dir: [-.45, .6, .4], hemi: [0xd2dce4, 0x6a6448, .95], ground: 0xffffff, gtex: 'ground', ember: 0xe0dccc, far: 0x7f8578, wall: 0x8f8a7c,
      sky: { stops: [[0, '#4f7396'], [.3, '#86a2bb'], [.45, '#c4c9c4'], [.5, '#d6d0b8'], [.53, '#a8a68a'], [1, '#7a7a60']], sun: '255,244,224', dark: .14 } },
    crossroads: { camo: { s: .6, pal: [[0x7e7462, 0x5a5246, 0x948a76], [0x58544a, 0x3c3a34, 0x6a6458]] }, relief: { in: .8, out: 4, tex: ['ground', 'conc', 'scorch'], scale: [.82, .7, .9], tint: [0xffffff, 0x9a8f80, 0xffffff], b: [.55, .75, 0, .32], c: [.72, .86, .75] }, fog: 0x9a8166, dens: .0115, sun: 0xffdcb6, sunI: 1.45, dir: [-.62, .36, .42], hemi: [0xb9bcc0, 0x5c4a36, .85], sky: null, ground: 0xffffff, gtex: 'ground', ember: 0xffa860, far: 0x6c6358, wall: 0x8f8b82 },
    harbor: { camo: { s: .65, pal: [[0x747676, 0x525558, 0x8c8d8a], [0x505456, 0x363a3c, 0x626464]] }, relief: { in: .14, out: 0, tex: ['conc', 'ground', 'scorch'], scale: [.46, .82, .9], tint: [0x9fa3a3, 0x8a8478, 0xffffff], b: [.56, .76, 0, .25], c: [.82, .92, .55] }, fog: 0x77838a, dens: .0105, sun: 0xdfe6ee, sunI: 1.05, dir: [.4, .55, .5], hemi: [0xc4ccd4, 0x4a4e52, 1.0], ground: 0xb4b8b8, gtex: 'conc', ember: 0xaab6be, far: 0x4d575e, wall: 0x7d8386,
      sky: { stops: [[0, '#39424a'], [.3, '#59646c'], [.46, '#8a959b'], [.5, '#a9b1b4'], [.53, '#6f7a80'], [1, '#3d464b']], sun: '235,240,245', dark: .45 } },
    outpost: { camo: { s: .45, pal: [[0x927e5c, 0x68563e, 0xaa9670], [0x72644a, 0x524634, 0x867658]] }, relief: { in: 1.6, out: 7, tex: ['ground', 'ground', 'scorch'], scale: [.82, .29, .9], tint: [0xf0dcae, 0xcdb184, 0xe8d8b8], b: [.44, .62, 0, 0], c: [.8, .9, .6] }, fog: 0xd2bd95, dens: .0075, sun: 0xfff2d6, sunI: 1.7, dir: [.25, .82, .3], hemi: [0xdfe6ee, 0x9a7d52, .95], ground: 0xf0dcae, gtex: 'ground', ember: 0xe8d8b0, far: 0xb39a6c, wall: 0xa8946a,
      sky: { stops: [[0, '#4f7fae'], [.3, '#86a9c8'], [.45, '#cfd2c4'], [.5, '#e2cfa4'], [.53, '#c9ad7c'], [1, '#a08658']], sun: '255,246,220', dark: .1 } },
    frontline: { camo: { s: .55, pal: [[0x6c6848, 0x4a4c32, 0x806e50], [0x4c5238, 0x343828, 0x5c523c]] }, half: 140.5, relief: { in: 1.4, out: 6, tex: ['ground', 'grass', 'scorch'], scale: [.82, .95, .9], tint: [0xcbbd98, 0xffffff, 0xffffff], b: [.3, .5, 1, 0], c: [.78, .88, .7] }, fog: 0xb3ab96, dens: .0040, sun: 0xffe6c2, sunI: 1.55, dir: [.52, .5, -.34], hemi: [0xcfd6dc, 0x6f6048, .95], ground: 0xcbbd98, gtex: 'ground', ember: 0xd8c8a0, far: 0x8c846f, wall: 0x979078,
      sky: { stops: [[0, '#5b7c9c'], [.3, '#8fa6b8'], [.45, '#c9c8b8'], [.5, '#dccfae'], [.53, '#b6a684'], [1, '#8a7c5e']], sun: '255,240,214', dark: .18 } }
  };

  G.buildWorld = function (scene, mapId) {
    const env = ENV[mapId] || ENV.crossroads; if (!ENV[mapId]) mapId = 'crossroads';
    G.camo.set(env.camo);          // vehicle camouflage in this map's colours (g-models.js)
    G.colliders.length = 0; G.clearTerrain();
    const HALF = env.half || 63.5, LIM = HALF - 5.5; G.nav.resize(HALF);
    const rng = G.rng(20261112 + mapId.length * 977), R = (a, b) => a + rng() * (b - a), T = G.tex, pick = a => a[Math.floor(rng() * a.length)];
    const std = (map, rough, metal) => new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: rough, metalness: metal || 0 });
    const B = { wall: new Batch(), conc: new Batch(), metal: new Batch(), sand: new Batch(), wood: new Batch(), leaf: new Batch() };
    const mats = { wall: std(T.wall, .95), conc: std(T.conc, .95), metal: std(T.metal, .58, .5), sand: std(T.sand, 1), wood: std(T.wood, .9), leaf: std(T.sand, 1) };
    /* Breakable props: everything one prop adds (its colliders, and its vertex range in each merged batch) is remembered, so a vehicle can
       flatten it later. str: 1 light (crates, drums, tyres, wire, tents, hedges), 2 medium (sandbags, concrete barriers, cars, trees, posts,
       watchtowers), 3 heavy (the walls and corner pillars of single-storey buildings, lorries). */
    const breaks = [];
    const brkBegin = () => { const v = {}; for (const k in B) v[k] = B[k].p.length / 3; return { v, c0: G.colliders.length }; };
    const brkEnd = (s0, str) => {
      const cols = G.colliders.slice(s0.c0); if (!cols.length) return;
      const rec = { str, cols, ranges: [], done: false, x: 0, z: 0, top: -1e9, y0: 1e9, mat: cols[0].mat };
      for (const c of cols) { c.brk = rec; rec.x += c.x / cols.length; rec.z += c.z / cols.length; rec.top = Math.max(rec.top, c.y1); rec.y0 = Math.min(rec.y0, c.y0); }
      for (const k in B) { const v1 = B[k].p.length / 3; if (v1 > s0.v[k]) rec.ranges.push([k, s0.v[k], v1]); }
      breaks.push(rec); return rec;
    };
    const brk = (str, fn) => function () { const s0 = brkBegin(); fn.apply(null, arguments); brkEnd(s0, str); };
    const root = new THREE.Group(); scene.add(root);
    const flats = [], scorchPts = [];          // decals, roads and water that the rolling ground has to leave flat; where the ground is burnt
    const keepFlat = (x, z, w, d, ry) => { const r = ry ? Math.hypot(w, d) / 2 : 0; flats.push(ry ? [x, z, r, r] : [x, z, w / 2, d / 2]); };
    const world = { id: mapId, fires: [], emitters: [], glows: [], root, half: HALF, lim: HALF - 2.5, mapHalf: HALF + 2.5 };

    // sky, haze, light
    const sunDir = new THREE.Vector3(env.dir[0], env.dir[1], env.dir[2]).normalize();
    scene.fog = new THREE.FogExp2(env.fog, env.dens); scene.fog.color.convertSRGBToLinear();
    scene.background = new THREE.Color(env.fog);
    const sunU = ((Math.atan2(sunDir.z, -sunDir.x) / (Math.PI * 2)) % 1 + 1) % 1;
    const skyTex = G.makeSky(sunU, env.sky, .5 - Math.asin(sunDir.y) / Math.PI);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -1; root.add(sky);
    /* image-based light: the same sky (with a bright sun disc and the ground colour below) prefiltered by PMREM into scene.environment,
       so every PBR surface picks up sky-coloured fill and metal / glass / water reflect the real sky. Physically correct lights are on,
       so the sun and sky intensities are in the π-scaled units three.js expects; the hemisphere light now only adds a little bounce. */
    let envRT = null;
    if (G.pmrem) {
      const es = new THREE.Scene(), egeo = [];
      const skm = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }); skm.color.setScalar(env.envK || 1.15);
      es.add(new THREE.Mesh(egeo[0] = new THREE.SphereGeometry(40, 48, 24), skm));
      const gm = new THREE.MeshBasicMaterial({ color: G.col(env.hemi[1]), fog: false }); gm.color.multiplyScalar(.8);
      const gd = new THREE.Mesh(egeo[1] = new THREE.CircleGeometry(60, 32), gm); gd.rotation.x = -Math.PI / 2; gd.position.y = -2.5; es.add(gd);
      const sm2 = new THREE.MeshBasicMaterial({ color: G.col(env.sun), fog: false }); sm2.color.multiplyScalar(18);
      const sd = new THREE.Mesh(egeo[2] = new THREE.SphereGeometry(1.6, 16, 8), sm2); sd.position.copy(sunDir).multiplyScalar(36); es.add(sd);
      envRT = G.pmrem.fromScene(es, .015); scene.environment = envRT.texture;
      for (const g of egeo) g.dispose(); skm.dispose(); gm.dispose(); sm2.dispose();
    }
    root.add(new THREE.HemisphereLight(env.hemi[0], env.hemi[1], env.hemi[2] * Math.PI * (G.pmrem ? .42 : 1)));
    const sun = new THREE.DirectionalLight(env.sun, env.sunI * Math.PI); sun.position.copy(sunDir).multiplyScalar(150); sun.castShadow = true;
    world.atmo = { sunDir: sunDir.clone(), sun: G.col(env.sun).multiplyScalar(env.sunI * .5), amb: G.col(env.hemi[0]).multiplyScalar(env.hemi[2] * .5), wind: [2.2, .9],
      haze: { n: Math.round((HALF > 70 ? 44 : 14) * G.gfx.haze), w: HALF * 1.25, col: G.col(env.fog).lerp(new THREE.Color(1, 1, 1), .25), a: env.hazeA || .42 } };          // low dust banks drifting across the field
    sun.shadow.mapSize.set(G.gfx.shadow, G.gfx.shadow); const sc = sun.shadow.camera; sc.left = -82; sc.right = 82; sc.top = 82; sc.bottom = -82; sc.near = 20; sc.far = 320;
    sun.shadow.bias = -.0006; sun.shadow.normalBias = .04; root.add(sun); root.add(sun.target);

    const gtex = T[env.gtex].clone(); gtex.needsUpdate = true; gtex.repeat.set(env.gtex === 'conc' ? 60 : 110, env.gtex === 'conc' ? 60 : 110);
    if (!env.terrain) { const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ map: gtex, roughness: 1, color: G.col(env.ground) })); ground.rotation.x = -Math.PI / 2; if (env.relief) ground.position.y = -.04; ground.receiveShadow = true; root.add(ground); }
    /* a flat shape laid over the terrain: a PlaneGeometry (w x d, local XY) turned into world positions at (x, z), yaw ry, off above the ground */
    function drape(geo, x, z, ry, off) {
      const pa = geo.attributes.position, c = Math.cos(ry || 0), sn = Math.sin(ry || 0);
      for (let i = 0; i < pa.count; i++) { const lx = pa.getX(i), lz = -pa.getY(i), wx = x + lx * c + lz * sn, wz = z - lx * sn + lz * c; pa.setXYZ(i, wx, G.hAt(wx, wz) + off, wz); }
      geo.computeVertexNormals(); return geo;
    }
    const flat = (w, d, x, z, ry, off, mat, seg) => {          // flat decal mesh: a rotated plane on flat maps, draped over the terrain otherwise
      let m;
      if (G.terrain.on) { m = new THREE.Mesh(drape(new THREE.PlaneGeometry(w, d, Math.max(1, Math.ceil(w / (seg || 2.5))), Math.max(1, Math.ceil(d / (seg || 2.5)))), x, z, ry, off + .03), mat); }
      else { m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.rotation.z = ry || 0; m.position.set(x, off, z); }
      root.add(m); keepFlat(x, z, w, d, ry); return m;
    };
    const roadMat = new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: .95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const roads = [];
    function road(w, d, x, z) {
      const ter = G.terrain.on, geo = new THREE.PlaneGeometry(w, d, ter ? Math.ceil(w / 2.5) : 1, ter ? Math.ceil(d / 2.5) : 1), uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 9, uv.getY(i) * d / 9);
      const m = new THREE.Mesh(ter ? drape(geo, x, z, 0, .05) : geo, roadMat); if (!ter) { m.rotation.x = -Math.PI / 2; m.position.set(x, .02, z); } m.receiveShadow = true; root.add(m); roads.push([x, z, w, d]); keepFlat(x, z, w, d);
    }
    const decalMat = new THREE.MeshStandardMaterial({ map: T.crater, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });          /* lit and shadowed like the ground under it */
    const paintMat = new THREE.MeshStandardMaterial({ color: 0xd9d2b8, roughness: .85, transparent: true, opacity: .55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    function paint(w, d, x, z, ry) { flat(w, d, x, z, ry, .04, paintMat, 1); }

    /* ---- shared props ---- */
    function rubble(x, z, rad, n, tint) {
      for (let i = 0; i < n; i++) { const s = R(.22, .75), px = x + R(-rad, rad), pz = z + R(-rad, rad); B.conc.box(s, s * R(.4, .8), s * R(.6, 1.3), px, s * .16 + (G.terrain.on ? G.hAt(px, pz) - PY : 0), pz, { rx: R(-.5, .5), ry: R(0, 3.1), rz: R(-.5, .5), color: tint || 0xa8a297, shade: R(.5, .9) }); }
    }
    function crater(x, z, r) {
      keepFlat(x, z, r * 2, r * 2); scorchPts.push([x, z, r * 1.9]);
      if (G.terrain.on) root.add(new THREE.Mesh(drape(new THREE.CircleGeometry(r, 18), x, z, R(0, 6), .06), decalMat));
      else { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), decalMat); m.rotation.x = -Math.PI / 2; m.rotation.z = R(0, 6); m.position.set(x, .035, z); root.add(m); }
      at(0, 0, 0);
      for (let i = 0; i < 9; i++) { const a = R(0, 6.28), d = r * R(.55, 1), s = R(.2, .5), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; B.conc.box(s, s * .6, s, px, s * .15 + G.hAt(px, pz), pz, { rx: R(-.5, .5), ry: R(0, 3), color: 0x6a6052, shade: R(.5, .9) }); }
    }
    /* ruined building: bays of solid / window / door / breach; upper floors progressively gone. ruin 0..1 scales the damage. */
    function building(cx, cz, w, d, floors, tint, doorSide, ruin, gable) {
      at(0, 0, 0, G.terrain.on ? baseAt(cx, cz, 0) : 0); if (ruin == null) ruin = 1;
      const FH = 3.2, TH = .4, x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, grp = floors === 1 ? { n: 0, roof: null } : null;          // a single-storey building's roof comes down once three of its wall bays or pillars are gone
      const wall = (ax, fixed, c, len, y, h, sh) => {
        if (h < .06 || len < .05) return;
        const sk = G.terrain.on && y < .1 ? .3 : 0;          // on a terrain map the walls reach a little into the ground
        if (ax === 'x') { B.wall.box(len, h + sk, TH, c, y + h / 2 - sk / 2, fixed, { color: tint, shade: sh, ao: y < .1 }); addC(c, fixed, len, TH, y, y + h, 0, 'conc'); }
        else { B.wall.box(TH, h + sk, len, fixed, y + h / 2 - sk / 2, c, { color: tint, shade: sh, ao: y < .1 }); addC(fixed, c, TH, len, y, y + h, 0, 'conc'); }
      };
      [['x', z0, x0, w], ['x', z1, x0, w], ['z', x0, z0, d], ['z', x1, z0, d]].forEach((sd, si) => {
        const ax = sd[0], fixed = sd[1], from = sd[2], len = sd[3], nb = Math.max(2, Math.round(len / 3.2)), bl = len / nb, alive = [];
        const door = (si === doorSide || rng() < .45) ? Math.floor(rng() * nb) : -1;
        for (let f = 0; f < floors; f++) for (let b = 0; b < nb; b++) {
          if (f > 0 && !alive[b]) continue;
          const s0 = floors === 1 ? brkBegin() : null;
          const a = from + b * bl, y = f * FH, pw = bl - .5, pc = a + .5 + pw / 2, sh = R(.72, 1) * (1 - f * .12), r = rng();
          let type;
          if (f === 0) type = b === door ? 'door' : r < .28 + (1 - ruin) * .2 ? 'solid' : r < 1 - .24 * ruin ? 'window' : 'breach';
          else { const pg = (.22 + .16 * f) * ruin; type = r < pg ? 'gone' : r < pg + .5 ? 'window' : 'solid'; }
          const broken = type === 'gone' || type === 'breach';
          wall(ax, fixed, a + .25, .5, y, broken ? R(.9, FH * .8) : FH, sh * .92);
          if (type === 'solid') wall(ax, fixed, pc, pw, y, FH, sh);
          else if (type === 'window') { wall(ax, fixed, pc, pw, y, 1.0, sh); wall(ax, fixed, pc, pw, y + 2.3, FH - 2.3, sh * .9); }
          else if (type === 'door') wall(ax, fixed, pc, pw, y + 2.3, FH - 2.3, sh);
          else if (type === 'breach') { wall(ax, fixed, pc - pw / 4, pw / 2, y, R(.3, 1.5), sh * .8); wall(ax, fixed, pc + pw / 4, pw / 2, y, R(.15, .45), sh * .8); rubble(ax === 'x' ? pc : fixed, ax === 'x' ? fixed : pc, 1.7, 7, tint); }
          else wall(ax, fixed, pc, pw, y, R(0, .9), sh * .7);
          alive[b] = !broken; if (s0) { const r = brkEnd(s0, 3); if (r) r.grp = grp; }
        }
      });
      for (const p of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const s0 = floors === 1 ? brkBegin() : null, hh = FH * floors * (ruin < .5 ? 1 : R(.55, 1)); B.wall.box(.56, hh, .56, p[0], hh / 2, p[1], { color: tint, shade: R(.6, .85), ao: true }); addC(p[0], p[1], .56, .56, 0, hh, 0, 'conc'); if (s0) { const r = brkEnd(s0, 3); if (r) r.grp = grp; } }
      for (let f = 1; f <= floors; f++) {
        if (f === floors && rng() < .45 * ruin) continue;
        const k = ruin < .5 ? 1 : 0, fw = k ? w : w * R(.45, .8), fd = k ? d : d * R(.5, .85), sx = k ? cx : (rng() < .5 ? x0 + fw / 2 : x1 - fw / 2), sz = k ? cz : (rng() < .5 ? z0 + fd / 2 : z1 - fd / 2), s1 = grp ? brkBegin() : null;
        B.conc.box(fw, .25, fd, sx, f * FH - .125, sz, { color: 0x9a958c, shade: R(.55, .85), bottom: true }); addC(sx, sz, fw, fd, f * FH - .25, f * FH, 0, 'conc');
        if (gable && f === floors && k) {          // a pitched tile roof on an intact top floor
          const rh = Math.min(w, d) * .32, alongX = w >= d, L2 = (alongX ? w : d) + .5, W2 = (alongX ? d : w) / 2 + .35, rc = gable === true ? 0x7a4a36 : gable;
          G.batchAt(cx, cz, alongX ? 0 : Math.PI / 2, PY + f * FH);
          B.wood.prismX([[-W2, 0], [W2, 0], [0, rh]], L2, 0, 0, 0, { color: rc, shade: R(.75, .95), uv: .5 });
          G.batchAt(0, 0, 0, PY); addC(cx, cz, alongX ? w : W2 * 1.8, alongX ? W2 * 1.8 : d, f * FH, f * FH + rh * .5, 0, 'wood');
        }
        if (s1) grp.roof = brkEnd(s1, 3);
      }
      const ih = FH * R(.5, 1), sh = R(.6, .85), iw = (...a) => { const s0 = brkBegin(); wall(...a); brkEnd(s0, 2); };          // interior partitions
      if (w >= d && d > 7) { const px = cx + R(-w * .15, w * .15), gz = R(z0 + 2, z1 - 3.6); iw('z', px, (z0 + gz) / 2, gz - z0 - .2, 0, ih, sh); iw('z', px, (gz + 1.6 + z1) / 2, z1 - gz - 1.8, 0, ih, sh); }
      else if (w > 7) { const pz = cz + R(-d * .15, d * .15), gx = R(x0 + 2, x1 - 3.6); iw('x', pz, (x0 + gx) / 2, gx - x0 - .2, 0, ih, sh); iw('x', pz, (gx + 1.6 + x1) / 2, x1 - gx - 1.8, 0, ih, sh); }
      if (ruin > .4) rubble(cx + R(-w * .25, w * .25), cz + R(-d * .25, d * .25), 2.2, 9, tint);
    }
    function sandbags(x, z, len, ry, rows) {
      at(x, z, ry); const n = Math.floor(len / .62);
      for (let r = 0; r < rows; r++) for (let i = 0; i < n - (r % 2); i++) B.sand.box(.6, .24, .38, -len / 2 + .31 + i * .62 + (r % 2) * .31, .12 + r * .22, R(-.03, .03), { ry: R(-.08, .08), color: 0x8c856c, shade: R(.7, 1), ao: r === 0, uv: 1.4 });
      pcol(0, 0, len, .44, 0, rows * .22 + .03, 'sand');
    }
    function barrier(x, z, ry) { at(x, z, ry); B.conc.box(2.4, .5, .6, 0, .25, 0, { color: 0xa39f96, shade: R(.7, 1), ao: true }); B.conc.box(2.4, .5, .3, 0, .74, 0, { color: 0xa39f96, shade: R(.7, .95) }); pcol(0, 0, 2.4, .56, 0, .99, 'conc'); }
    function crate(x, z, s, ry, stack) {
      at(x, z, ry); B.wood.box(s, s, s, 0, s / 2, 0, { color: 0x7d735a, shade: R(.7, 1), ao: true, uv: .9 }); pcol(0, 0, s, s, 0, s, 'wood');
      if (stack) { const s2 = s * .8; B.wood.box(s2, s2, s2, R(-.1, .1), s + s2 / 2, R(-.1, .1), { ry: R(-.3, .3), color: 0x5d6240, shade: R(.7, 1), uv: .9 }); pcol(0, 0, s2, s2, s, s + s2, 'wood'); }
    }
    function hesco(x, z, ry, n, col) {
      at(x, z, ry);
      for (let i = 0; i < n; i++) B.sand.box(1.25, R(1.25, 1.45), 1.25, (i - (n - 1) / 2) * 1.3, .68, 0, { color: col || 0x827c68, shade: R(.65, .95), ao: true, uv: .7 });
      pcol(0, 0, n * 1.3, 1.25, 0, 1.3, 'sand');
    }
    function car(x, z, ry, burnt) {
      at(x, z, ry); const col = burnt ? 0x2b2723 : pick([0x6b5038, 0x4d5560, 0x7a6f5c]);
      B.metal.box(1.8, .6, 4.2, 0, .6, 0, { color: col, shade: R(.7, 1), ao: true }); B.metal.box(1.62, .52, 2.0, 0, 1.14, .25, { color: col, shade: R(.6, .9) });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.metal.box(.24, .62, .62, sx * .88, .31, sz * 1.35, { color: 0x151413 });
      pcol(0, 0, 1.8, 4.2, 0, .9, 'metal'); pcol(0, .25, 1.62, 2.0, .9, 1.4, 'metal');
    }
    function truck(x, z, ry, col) {
      at(x, z, ry); col = col || 0x4d5340;
      B.metal.box(2.3, 1.5, 2.0, 0, 1.25, -2.4, { color: col, shade: R(.7, .95), ao: true }); B.metal.box(2.4, 1.6, 4.6, 0, 1.6, 1.1, { color: 0x6a6650, shade: R(.6, .85) });
      B.metal.box(2.2, .3, 6.8, 0, .65, 0, { color: 0x1d1c19 }); for (const sx of [-1, 1]) for (const sz of [-2.4, .6, 2.2]) B.metal.box(.3, .9, .9, sx * 1.1, .45, sz, { color: 0x121110 });
      pcol(0, 0, 2.4, 6.8, 0, 2.4, 'metal');
    }
    function tank(x, z, ry) {
      at(x, z, ry); const col = 0x4a4c36;
      B.metal.box(3.3, .9, 6.4, 0, 1.0, 0, { color: col, shade: .8, ao: true }); B.metal.box(3.1, .5, 1.6, 0, 1.25, -3.3, { color: col, shade: .7, rx: -.5 });
      for (const sx of [-1, 1]) { B.metal.box(.62, .95, 6.9, sx * 1.62, .48, 0, { color: 0x1d1c19, ao: true }); B.metal.box(.8, .08, 7, sx * 1.62, 1.0, 0, { color: col, shade: .6 }); }
      B.metal.box(2.3, .78, 2.9, 0, 1.84, .4, { color: col, shade: .75, ry: .5 }); B.metal.box(.2, .2, 4.3, -1.58, 1.82, .4 - 2.9, { color: 0x2c2d22, ry: .5, rx: -.05 }); B.metal.box(.7, .3, .7, .3, 2.36, .8, { color: col, shade: .55, ry: .5 });
      pcol(0, 0, 3.9, 6.9, 0, 1.45, 'metal'); pcol(0, .4, 2.3, 2.9, 1.45, 2.23, 'metal', .5); pcol(-1.58, -2.5, .3, 4.3, 1.7, 1.94, 'metal', .5);
    }
    function heli(x, z, ry) {
      at(x, z, ry); const col = 0x3c4136;
      B.metal.box(2.2, 2.0, 5, 0, 1.0, 0, { color: col, shade: .8, rz: .22, ao: true }); B.metal.box(1.9, 1.2, 1.6, .1, 1.1, -3, { color: 0x20242a, shade: .9, rz: .22, rx: .25 });
      B.metal.box(.5, .55, 5.4, .3, 1.5, 4.8, { color: col, shade: .7, ry: .12, rx: .08 }); B.metal.box(.12, 1.6, .9, .7, 2.2, 7.2, { color: col, shade: .65, rx: -.3 }); B.metal.box(.5, .4, .5, -.25, 2.2, 0, { color: 0x1c1c1a });
      B.metal.box(.34, .07, 6.4, -.3, 2.0, -2.6, { color: 0x1c1c1a, rx: -.2, ry: .5 }); B.metal.box(.34, .07, 5.2, 1.4, 1.5, 2.0, { color: 0x1c1c1a, rx: .22, ry: -1.1 });
      B.metal.box(.12, .12, 4.2, -1.0, .1, 0, { color: 0x1c1c1a }); B.metal.box(.12, .12, 4.2, 1.2, .1, 0, { color: 0x1c1c1a });
      pcol(0, 0, 2.5, 5, 0, 2.1, 'metal'); pcol(.1, -3, 1.9, 1.6, 0, 1.7, 'metal'); pcol(.3, 4.8, .7, 5.4, 1.1, 1.9, 'metal', .12);
    }
    function pole(x, z, lean, ry) { at(x, z, ry); B.wood.box(.22, 7.5, .22, 0, 3.7, 0, { color: 0x4a3a2a, rz: lean, ao: true }); B.wood.box(1.8, .12, .12, -Math.sin(lean) * 3.2, 6.6, 0, { color: 0x3a2e22, rz: lean }); pcol(0, 0, .3, .3, 0, 5, 'wood'); }
    function lamp(x, z, ry, bent) {
      at(x, z, ry); const lean = bent ? R(.25, .6) : 0;
      B.metal.box(.16, 6, .16, 0, 3, 0, { color: 0x3a3d3f, rz: lean, ao: true }); B.metal.box(1.4, .12, .14, -Math.sin(lean) * 3 - .6 * Math.cos(lean), 6 * Math.cos(lean) * .98, 0, { color: 0x3a3d3f, rz: lean });
      B.metal.box(.5, .12, .26, -Math.sin(lean) * 3 - 1.2 * Math.cos(lean), 6 * Math.cos(lean) * .96, 0, { color: 0x1c1d1e, rz: lean }); pcol(0, 0, .26, .26, 0, 4, 'metal');
    }
    function tree(x, z) {
      at(x, z, R(0, 6)); const h = R(3, 4.6);
      B.wood.box(.36, h, .36, 0, h / 2, 0, { color: 0x2c241c, rz: R(-.08, .08), ao: true });
      for (let i = 0; i < 5; i++) { const l = R(.9, 2), a = R(0, 6.28), up = R(.5, 1.1); B.wood.box(.12, l, .12, Math.cos(a) * l * .35, h * R(.6, .98) + l * .25, Math.sin(a) * l * .35, { color: 0x2c241c, rz: Math.cos(a) * -up, rx: Math.sin(a) * up }); }
      pcol(0, 0, .4, .4, 0, h, 'wood');
    }
    function drums(x, z, n) {
      at(x, z, R(0, 3));
      for (let i = 0; i < n; i++) { const a = i * 2.2, d = i ? .5 : 0; B.metal.cyl(.3, .9, Math.cos(a) * d, .45, Math.sin(a) * d, { color: pick([0x7a3a2a, 0x35506a, 0x4d5340, 0x8a7a30]), shade: R(.6, .95), seg: 10 }); }
      pcol(0, 0, n > 1 ? 1.5 : .62, n > 1 ? 1.5 : .62, 0, .9, 'metal');
    }
    function tires(x, z) { at(x, z, 0); for (let i = 0; i < 3; i++) B.metal.cyl(.42, .24, R(-.04, .04), .12 + i * .24, R(-.04, .04), { color: 0x141414, seg: 10 }); pcol(0, 0, .84, .84, 0, .72, 'wood'); }
    function wire(x, z, len, ry) {
      at(x, z, ry); const n = Math.max(2, Math.round(len / 1.6));
      for (let i = 0; i <= n; i++) { const px = -len / 2 + i * len / n; B.wood.box(.07, 1.3, .07, px, .55, 0, { color: 0x3b3128, rx: .5 }); B.wood.box(.07, 1.3, .07, px, .55, 0, { color: 0x3b3128, rx: -.5 }); }
      for (const y of [.25, .6, .95]) for (const zz of [-.22, .22]) B.metal.box(len, .025, .025, 0, y, zz * (1 - y * .6), { color: 0x2a2b2c });
      pcol(0, 0, len, .5, 0, 1.05, 'metal');
    }
    function container(x, z, ry, levels, len, col) {
      at(x, z, ry); len = len || 9;
      for (let l = 0; l < levels; l++) {
        const c = col && l === 0 ? col : pick([0x8a3b2c, 0x2f5878, 0x3f6a4a, 0x8c8a82, 0xb08a30, 0x5a3c50, 0x9a5a2a]), y = 1.3 + l * 2.6, sh = R(.6, .95), ox = l ? R(-.08, .08) : 0;
        B.metal.box(2.44, 2.59, len, ox, y, 0, { color: c, shade: sh, ao: l === 0, uv: .25 });
        for (let k = 0; k < 6; k++) B.metal.box(2.48, 2.3, .08, ox, y, -len / 2 + (k + .5) * len / 6, { color: c, shade: sh * .78 });
        B.metal.box(2.2, 2.3, .06, ox, y, len / 2 + .01, { color: c, shade: sh * .6 }); B.metal.box(.06, 2.0, .08, ox, y, len / 2 + .05, { color: 0x1c1c1c });
      }
      pcol(0, 0, 2.44, len, 0, levels * 2.6, 'metal');
    }
    function tower(x, z, ry) {
      at(x, z, ry);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B.wood.box(.24, 5, .24, sx * 1.2, 2.5, sz * 1.2, { color: 0x5a4a36, ao: true }); pcol(sx * 1.2, sz * 1.2, .3, .3, 0, 5, 'wood'); B.wood.box(.14, 2.2, .14, sx * 1.4, 6.2, sz * 1.4, { color: 0x5a4a36 }); }
      B.wood.box(3.2, .2, 3.2, 0, 5.1, 0, { color: 0x6a5a40, bottom: true }); B.metal.box(3.6, .12, 3.6, 0, 7.35, 0, { color: 0x6a6650, bottom: true });
      for (const s of [-1, 1]) { B.sand.box(3.2, .8, .3, 0, 5.6, s * 1.5, { color: 0x8c856c, uv: 1.2 }); B.sand.box(.3, .8, 3.2, s * 1.5, 5.6, 0, { color: 0x8c856c, uv: 1.2 }); B.wood.box(.1, 5.4, .1, s * 1.2, 2.6, 0, { color: 0x4a3c2c, rx: .44 }); }
      addC(x, z, 3.2, 3.2, 5, 6, ry, 'wood');
    }
    function tent(x, z, ry, col) {
      at(x, z, ry); col = col || 0x77745a;
      for (const s of [-1, 1]) B.sand.box(2.5, .07, 5.2, s * .82, 1.0, 0, { color: col, shade: R(.8, 1), rz: -s * .92, uv: .8, bottom: true });
      for (const s of [-1, 1]) B.wood.box(.1, 2.0, .1, 0, 1.0, s * 2.5, { color: 0x4a3c2c });
      pcol(0, 0, 3.0, 5.2, 0, 1.5, 'sand');
    }
    function rock(x, z, s) {
      at(x, z, R(0, 6)); B.conc.box(s, s * R(.5, .8), s * R(.8, 1.3), 0, s * .25, 0, { rx: R(-.25, .25), rz: R(-.25, .25), color: 0xb09a72, shade: R(.6, .95), uv: .2 });
      if (s > .9) pcol(0, 0, s * .85, s * .85, 0, s * .5, 'conc');
    }
    function mast(x, z, h) { at(x, z, 0); B.metal.box(.2, h, .2, 0, h / 2, 0, { color: 0x555a5e, ao: true }); for (let i = 1; i < 4; i++) B.metal.box(1.2 - i * .25, .06, .06, 0, h * (.55 + i * .13), 0, { color: 0x555a5e }); B.metal.cyl(.9, .12, .5, h * .5, 0, { color: 0x9a9a92, rx: 1.2, seg: 12 }); pcol(0, 0, .4, .4, 0, h, 'metal'); }
    sandbags = brk(2, sandbags); barrier = brk(2, barrier); crate = brk(1, crate); car = brk(2, car); truck = brk(3, truck); pole = brk(2, pole); lamp = brk(2, lamp);
    tree = brk(2, tree); drums = brk(1, drums); tires = brk(1, tires); wire = brk(1, wire); tower = brk(2, tower); tent = brk(1, tent);
    function crane(x, z) {
      at(x, z, 0); const col = 0xb06a22;
      for (const sx of [-7, 7]) for (const sz of [-5, 5]) { B.metal.box(1, 20, 1, sx, 10, sz, { color: col, shade: R(.6, .85), ao: true }); pcol(sx, sz, 1.1, 1.1, 0, 20, 'metal'); }
      for (const sz of [-5, 5]) B.metal.box(15, 1, 1, 0, 19.5, sz, { color: col, shade: .7 });
      B.metal.box(1.8, 1.6, 40, 0, 21, -6, { color: col, shade: .65 }); B.metal.box(2.6, 2.4, 3.4, 0, 19, -14, { color: 0x3a3f44 });
      for (const sx of [-.5, .5]) B.metal.box(.06, 9, .06, sx, 14.5, -14, { color: 0x1c1c1c });
      B.metal.box(2.5, .3, 6.2, 0, 10, -14, { color: 0x2a2c2e });
    }
    function fueltank(x, z) { at(x, z, 0); B.metal.cyl(3, 6, 0, 3, 0, { color: 0xb9bcbc, shade: R(.7, .9), seg: 18, uv: .2 }); B.metal.cyl(3.1, .3, 0, 6.1, 0, { color: 0x8a8d8d, seg: 18 }); B.metal.box(.1, 6, .8, 3.05, 3, 0, { color: 0x5a5d5d }); pcol(0, 0, 5.4, 5.4, 0, 6.2, 'metal'); }
    const fire = (x, y, z, size, light) => {
      scorchPts.push([x, z, size * 2.6]);
      world.emitters.push({ x, y, z, fire: true, size, rate: 3.2, acc: Math.random(), life: 5 });
      if (light) { const l = new THREE.PointLight(0xff8a3c, 14, 20, 1); /* 1 / d falloff, see G.fx.light */ l.position.set(x, y + .8, z); root.add(l); world.fires.push({ l, ph: Math.random() * 9 }); }
    };
    const smoke = (x, y, z, size) => world.emitters.push({ x, y, z, size, rate: 1.6, acc: 0, life: 6 });

    /* ---- map layouts ---- */
    if (G.MAP_BUILD && G.MAP_BUILD[mapId]) G.MAP_BUILD[mapId]({ B, R, rng, pick, at, pcol, addC, baseAt, building, sandbags, barrier, crate, hesco, car, truck, tank, heli, pole, lamp, tree, drums, tires, wire,
      container, tower, tent, rock, mast, crane, fueltank, fire, smoke, road, paint, flat, drape, crater, rubble, brk, brkBegin, brkEnd, root, world, T, paintMat, mats, env, HALF });
    else if (mapId === 'crossroads') {
      road(9, 127, 0, 0); road(59, 9, -34, 0); road(59, 9, 34, 0);
      for (let z = -58; z < 60; z += 7) if (Math.abs(z) > 7 && rng() < .75) paint(.16, 3, 0, z);
      for (let x = -58; x < 60; x += 7) if (Math.abs(x) > 7 && rng() < .75) paint(3, .16, x, 0);
      const TINTS = [0xcbbfa6, 0xb9b4a8, 0xc9a98a, 0xa9b3b0, 0xd4c7ad, 0xb8a58c];
      [[-22, -20, 16, 14, 2, 1], [-42, -24, 12, 18, 3, 3], [-24, -44, 20, 12, 2, 1], [20, -22, 14, 16, 3, 2], [42, -20, 14, 12, 2, 1], [24, -45, 18, 12, 1, 1],
        [-20, 22, 14, 16, 2, 3], [-42, 22, 12, 14, 2, 0], [-26, 45, 20, 12, 3, 0], [22, 20, 16, 14, 2, 0], [44, 24, 12, 18, 1, 2], [24, 45, 16, 12, 2, 0]].forEach((b, i) => building(b[0], b[1], b[2], b[3], b[4], TINTS[i % TINTS.length], b[5]));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { sandbags(sx * 7.6, sz * 5.5, 4.4, 0, 3); sandbags(sx * 5.5, sz * 7.6, 4.4, Math.PI / 2, 3); crate(sx * 8.7, sz * 8.5, 1.0, R(0, 1), sx * sz > 0); }
      tank(2.4, -4.5, .35); heli(-30, 1.2, Math.PI / 2 + .25);
      [[-2.3, -19, .08], [2.4, -22.5, -.12], [2.2, 19.5, .05], [-2.5, 23, .15], [19, -2.2, 1.67], [22.5, 2.3, 1.49], [-18.5, 2.4, 1.57], [-16.5, -2.6, 1.69], [1.5, -44, .5], [-1.8, 45, -.3], [45, 1.2, 1.2], [-47, -1.5, 1.9]].forEach(b => barrier(b[0], b[1], b[2]));
      car(-2.6, -34, .15, true); car(2.9, 37, -.1, false); car(36, 2.6, Math.PI / 2 - .2, true); car(9.6, -14, .5, false); car(-9.6, 15, -.4, true); car(-56, 20, .1, true); car(55, -30, -.2, false);
      hesco(10.5, -34, 0, 3); hesco(-10.5, 33, 0, 3); hesco(33, 10.5, Math.PI / 2, 3); hesco(-36, -10.5, Math.PI / 2, 2); hesco(9.5, 30, .3, 2); hesco(-9, -30, -.2, 2);
      sandbags(-10, -10.5, 3.6, .4, 2); sandbags(11, 12, 3.6, -.5, 2); sandbags(32, -34.5, 5, 0, 3); sandbags(-31, 34.5, 5, 0, 3); sandbags(-56, -6, 4, .2, 3); sandbags(56, 7, 4, -.2, 3); sandbags(-6, 50, 3.6, 0, 2); sandbags(6, -50, 3.6, 0, 2);
      crate(30, -36.5, 1.2, .2, true); crate(31.5, -36.8, .9, .5); crate(-30, 36.5, 1.2, -.2, true); crate(-12, -34, 1.0, .1); crate(13, 34, 1.1, .4, true); crate(55, 14, 1.2, .3, true); crate(-55, -16, 1.1, .1); crate(-8.6, 28, .9, .7);
      [[5.8, -50, .1], [-5.8, -32, -.16], [5.8, -15, .06], [-5.8, 15, .22], [5.8, 32, -.09], [-5.8, 50, .12]].forEach(p => pole(p[0], p[1], p[2], 0));
      [[-50, 5.8, .14], [-33, -5.8, -.1], [32, 5.8, .2], [50, -5.8, -.07]].forEach(p => pole(p[0], p[1], p[2], Math.PI / 2));
      [[-5.9, -41, 0, 0], [5.9, -24, Math.PI, 1], [-5.9, 24, 0, 1], [5.9, 41, Math.PI, 0], [-41, 5.9, -Math.PI / 2, 0], [-24, -5.9, Math.PI / 2, 1], [25, 5.9, -Math.PI / 2, 0], [41, -5.9, Math.PI / 2, 1]].forEach(p => lamp(p[0], p[1], p[2], p[3]));
      [[9, -42], [-10, 41], [36, -9.5], [-39, 9.6], [57, 39], [-57, -32], [58, -12], [-9, -57], [57, 57], [-58, 44]].forEach(p => tree(p[0], p[1]));
      wire(-3, -27, 4.5, .1); wire(3.2, 27.5, 4.5, -.1); wire(27, -3, 4.5, 1.6); wire(-26, 3.2, 4.5, 1.5); wire(-12, 52, 5, .2); wire(12, -53, 5, -.2);
      drums(9.5, 6.5, 3); drums(-9.4, -6.6, 2); drums(31, 12, 3); drums(-33, -12.5, 2); tires(-8.5, 9.6); tires(8.4, -9.7); tires(12, 31.5); tires(-12, -31.5);
      crater(-2.5, 3.6, 3.2); crater(14, -3, 2.4); crater(-1, -27, 2.8); crater(-24, -2, 2.6); crater(3, 29, 3); crater(55, 44, 3.6); crater(-55, -44, 3.4); crater(34, -35, 2.2); crater(-34, 34, 2.4); crater(27, 3, 2);
      at(0, 0, 0); for (let i = 0; i < 26; i++) rubble(R(-58, 58), R(-58, 58), 1.6, 5);
      fire(2.4, 2.2, -4.2, 1.5, true); fire(-30, 1.9, 1.2, 1.6, true); fire(36, 1.3, 2.6, 1.2, true); fire(20, 3.5, -22, 1.4, false); fire(-26, 3.5, 45, 1.4, false); fire(-9.6, 1.3, 15, 1.0, false);
      smoke(-42, 7, -24, 2.2); smoke(44, 3, 24, 2);
      world.points = [{ id: 'A', x: -40, z: 0 }, { id: 'B', x: -1, z: 4 }, { id: 'C', x: 29, z: 0 }];
      world.bases = [{ x: 0, z: 54 }, { x: 0, z: -54 }]; world.intel = { x: -5, z: -47 }; world.start = { x: 0, z: 10, yaw: 0 };
    } else if (mapId === 'frontline') {
      // 280 m. Attackers stage in the south (+z). Lines, south to north: checkpoint A, the canal and its three bridges, fuel depot B + radar site C, a ruined town, command post D.
      const TINTS = [0xcbbfa6, 0xb9b4a8, 0xc9a98a, 0xd4c7ad, 0xb8a58c, 0xbfae90], HC = 0x8f8668, tint = () => pick(TINTS);
      const fieldMat = new THREE.MeshStandardMaterial({ color: G.col(0x8c7a52), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const waterMat = new THREE.MeshStandardMaterial({ color: G.col(0x34463f), roughness: .18, metalness: .12, envMapIntensity: .4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      function field(x, z, w, d, ry) {          // ploughed patch with furrows
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), fieldMat); m.rotation.x = -Math.PI / 2; m.rotation.z = ry || 0; m.position.set(x, .015, z); m.receiveShadow = true; root.add(m); keepFlat(x, z, w, d, ry);
        at(x, z, ry || 0); for (let k = -d / 2 + 1; k < d / 2; k += 1.6) B.sand.box(w - 1, .12, .35, 0, .06, k, { color: 0x6e5f40, shade: R(.75, 1), uv: .5 });
      }
      function hedge(x, z, len, ry) {          // waist-high hedgerow: blocks sight, not bullets above it
        at(x, z, ry); const n = Math.max(1, Math.round(len / 1.8));
        for (let i = 0; i < n; i++) B.leaf.box(R(1.7, 2.2), R(1.3, 1.8), R(1.1, 1.6), -len / 2 + (i + .5) * len / n, .7, R(-.15, .15), { color: pick([0x4f5a34, 0x5b6438, 0x47512f]), shade: R(.7, 1), ry: R(-.2, .2), ao: true, uv: .6 });
        pcol(0, 0, len, 1.3, 0, 1.5, 'wood');
      }
      hedge = brk(1, hedge);
      function grove(x, z, r, n) { for (let i = 0; i < n; i++) { const a = R(0, 6.28), d = Math.sqrt(rng()) * r; tree(x + Math.cos(a) * d, z + Math.sin(a) * d); } at(x, z, 0); for (let i = 0; i < n; i++) B.leaf.box(R(1, 2.2), R(.5, 1), R(1, 2.2), R(-r, r), .3, R(-r, r), { color: 0x4a5430, shade: R(.6, .95), ry: R(0, 3) }); }
      function hamlet(cx, cz, n, ruin) {          // a few farm buildings around a yard
        const spots = [[-9, -8], [8, -9], [-10, 7], [9, 8], [0, -15], [-17, 0], [16, 1], [0, 15]];
        for (let i = 0; i < n; i++) { const s0 = spots[i]; building(cx + s0[0] + R(-1.5, 1.5), cz + s0[1] + R(-1.5, 1.5), R(7, 11), R(6, 9), rng() < .3 ? 2 : 1, tint(), Math.floor(rng() * 4), ruin); }
        drums(cx + R(-3, 3), cz + R(-3, 3), 3); crate(cx + R(-4, 4), cz + R(-4, 4), 1.1, R(0, 1), true); if (rng() < .7) car(cx + R(-5, 5), cz + R(-5, 5), R(0, 3), rng() < .6);
      }
      // a concrete canal across the whole map; you cross on the bridges or not at all (helicopters excepted)
      function canal(z0, w, bridges) {
        const edges = [-HALF]; for (const b of bridges) { edges.push(b[0] - b[1] / 2, b[0] + b[1] / 2); } edges.push(HALF);
        for (let k = 0; k < edges.length; k += 2) {
          const x0 = edges[k], x1 = edges[k + 1], len = x1 - x0, cx = (x0 + x1) / 2; if (len < .5) continue;
          const wm = new THREE.Mesh(new THREE.PlaneGeometry(len, w - 1.2), waterMat); wm.rotation.x = -Math.PI / 2; wm.position.set(cx, .05, z0); root.add(wm); keepFlat(cx, z0, len, w);
          at(0, 0, 0); for (const s of [-1, 1]) { B.conc.box(len, 1.0, .6, cx, .5, z0 + s * (w / 2 - .3), { color: 0x9c978c, shade: R(.65, .85), ao: true, uv: .2 }); B.conc.box(len, .3, .1, cx, .02, z0 + s * (w / 2 - .7), { color: 0x2b322c }); }
          G.addCollider(cx, z0, len, w, -2, .95, 0, 'conc');
        }
        for (const b of bridges) {
          at(b[0], z0, 0); B.conc.box(b[1], .35, w + 3, 0, .16, 0, { color: 0x8f8a80, shade: .8, bottom: true, uv: .25 });
          for (const s of [-1, 1]) { B.conc.box(.4, 1.0, w + 3, s * (b[1] / 2 - .2), .68, 0, { color: 0xa39f96, shade: R(.7, .9), ao: true }); pcol(s * (b[1] / 2 - .2), 0, .4, w + 3, 0, 1.15, 'conc'); for (const zz of [-w / 2 - 1.2, w / 2 + 1.2]) B.conc.box(.7, 1.4, .7, s * (b[1] / 2 - .2), .7, zz, { color: 0x8a867d }); }
        }
      }
      // roads
      road(10, 280, 0, 0); road(270, 9, 0, 70); road(270, 9, 0, -12); road(120, 9, 0, -56); road(9, 190, -75, 10); road(9, 190, 75, 10);
      for (let z = -135; z < 136; z += 8) if (rng() < .75 && Math.abs(z - 28) > 7) paint(.18, 3.2, 0, z);
      canal(28, 10, [[-75, 12], [0, 13], [75, 12]]);
      // south staging area
      for (const tx of [-24, -18, 18, 24]) tent(tx, 131, 0, tx > 0 ? 0x6a6e52 : undefined);
      truck(14, 120, 1.6); truck(-12, 119, 1.5, 0x5a6048); truck(30, 124, 1.5); crate(6, 133, 1.2, .2, true); crate(-7, 133.5, 1.1, .5); crate(22, 126, 1.2, .1, true); drums(-28, 132, 3); mast(36, 132, 12); mast(-48, 134, 10);
      for (const sx of [-1, 1]) { hesco(sx * 30, 110, 0, 6, HC); hesco(sx * 64, 112, sx * .1, 6, HC); sandbags(sx * 38, 104, 5, 0, 3); sandbags(sx * 48, 106, 5, sx * -.2, 3); }
      container(-6, 108, 1.57, 2, 9, 0x4d5340); container(6, 98, 1.57, 2, 9, 0x8c8a82); container(-20, 100, 1.4, 1, 6); container(22, 104, 1.7, 1, 6);          // chicane: breaks the long sightline down the road into the staging area
      // farmland between the staging area and the first line
      for (const f of [[-40, 92, 34, 14], [42, 94, 30, 16], [-104, 96, 30, 22], [104, 90, 30, 26], [-40, 46, 30, 14], [40, 48, 32, 12]]) field(f[0], f[1], f[2], f[3]);
      for (const h of [[-40, 101, 34, 0], [40, 103, 30, 0], [-58, 92, 16, 1.57], [58, 93, 16, 1.57], [-104, 108, 28, 0], [104, 104, 28, 0], [-104, 84, 28, 0], [-24, 84, 20, .05], [26, 85, 22, -.05], [-118, 60, 30, 1.57], [118, 52, 30, 1.57]]) hedge(h[0], h[1], h[2], h[3]);
      tank(14, 96, .5); car(-9, 100, .3, true); car(32, 99, 1.2, true); car(-88, 80, .6, true); barrier(-6.5, 88, .2); barrier(7, 85, -.15);
      wire(-30, 82, 9, .1); wire(34, 81, 9, -.1); wire(-92, 79, 9, 0); wire(92, 80, 9, .05); wire(-58, 83, 7, .3); wire(60, 82, 7, -.2);
      for (const c of [[-3, 96, 3.2], [18, 101, 2.6], [-32, 104, 3], [48, 96, 2.8], [-70, 98, 3], [4, 86, 2.4], [80, 104, 3], [-96, 70, 3]]) crater(c[0], c[1], c[2]);
      // phase 1: checkpoint A on the first crossroads, with a hamlet on each flank
      for (const sx of [-1, 1]) { sandbags(sx * 9, 77, 5, 0, 3); sandbags(sx * 9, 63, 5, 0, 3); sandbags(sx * 13, 70, 4.4, Math.PI / 2, 3); crate(sx * 10.5, 66, 1.1, R(0, 1), sx > 0); hesco(sx * 24, 61, 0, 6, HC); }
      barrier(-3.2, 78, .1); barrier(3.4, 62.5, -.1); container(-18, 76, .1, 1, 6, 0x4d5340); tower(18, 77, 0); container(20, 62, 1.57, 2, 9);
      building(-30, 78, 9, 8, 1, tint(), 3, .5); building(30, 64, 10, 8, 1, tint(), 2, .5); drums(8, 75, 3); tires(-8, 65);
      hamlet(-72, 74, 6, .9); hamlet(72, 66, 6, .8); hamlet(-118, 22, 4, 1); hamlet(116, 112, 4, .7);
      // the defenders' first trench line, on the south bank of the canal
      for (const x of [-52, -32, -14, 14, 32, 52, -100, 100]) sandbags(x, 40, 6, R(-.08, .08), 3);
      hesco(-62, 37, 0, 5, HC); hesco(62, 37, 0, 5, HC); hesco(-88, 38, 0, 4, HC); hesco(88, 38, 0, 4, HC); wire(-24, 47, 10, 0); wire(24, 47, 10, 0); wire(-108, 48, 10, 0); wire(108, 48, 10, 0);
      for (const sx of [-1, 1]) { sandbags(sx * 8, 36, 4.4, 0, 3); sandbags(sx * 83, 36, 4.4, 0, 3); sandbags(sx * 67, 36, 4.4, 0, 3); }
      // north of the canal: open ground, hedges, a farm
      for (const h of [[-36, 12, 28, 0], [36, 14, 26, 0], [-100, 4, 24, .1], [100, 2, 24, -.1], [-20, -30, 18, 0], [24, -32, 18, 0]]) hedge(h[0], h[1], h[2], h[3]);
      field(-104, -30, 30, 26); field(104, -40, 30, 22); hamlet(-112, -36, 4, .8); grove(-118, 60, 9, 7);
      building(-20, 14, 11, 9, 2, tint(), 1, 1); building(22, 18, 10, 8, 1, tint(), 0, .8); heli(10, 6, .7); car(-4.5, 20, .2, true);
      for (const c of [[0, 12, 3], [-30, 4, 2.8], [30, 4, 2.6], [-90, 14, 3.2], [92, 18, 3], [-50, -36, 3], [56, -40, 2.6]]) crater(c[0], c[1], c[2]);
      // phase 2 west: fuel depot B
      fueltank(-68, -18); fueltank(-58, -22); fueltank(-74, -8); fueltank(-48, -26); container(-48, -4, 1.57, 2, 9); container(-50, -18, 0, 1, 9, 0x8a3b2c); container(-68, 2, 1.5, 1, 6, 0x3f6a4a);
      hesco(-62, 4, 0, 6, HC); hesco(-80, -16, Math.PI / 2, 6, HC); sandbags(-54, -12, 4.4, 1.57, 3); sandbags(-62, -4, 4.4, 0, 3); drums(-56, -16, 3); drums(-66, -8, 3); crate(-58, -6, 1.2, .3, true); truck(-72, -28, .2, 0x6a6650);
      // phase 2 east: radar site C
      building(68, -20, 12, 9, 1, 0xb9bcb4, 3, .2); mast(60, -6, 18); mast(74, -6, 13); tent(54, -22, 0); container(52, -6, 0, 1, 6, 0x8c8a82); tower(78, -26, 0); tower(48, -30, 0);
      hesco(62, 3, 0, 6, HC); hesco(82, -12, Math.PI / 2, 6, HC); sandbags(54, -14, 4.4, 1.57, 3); sandbags(62, -5, 4.4, 0, 3); crate(58, -12, 1.2, .2, true); crate(66, -10, 1.0, .6); drums(56, -26, 3);
      sandbags(-7, -8, 4.4, 1.57, 3); sandbags(7, -16, 4.4, 1.57, 3); barrier(-2.5, -3, .15); barrier(3, -21, -.1); car(-12, -22, .9, true); tires(9, -5);
      // the ruined town between the second and third lines
      for (const b of [[-16, -46, 10, 9, 2], [16, -45, 11, 8, 2], [-36, -47, 9, 9, 1], [36, -46, 10, 9, 3], [-16, -67, 11, 9, 2], [16, -66, 10, 9, 1], [-38, -66, 10, 8, 2], [38, -67, 9, 9, 2], [-56, -56, 9, 10, 1], [56, -57, 9, 10, 2]])
        building(b[0], b[1], b[2], b[3], b[4], tint(), Math.floor(rng() * 4), R(.7, 1));
      tank(-6, -36, -.4); car(5, -58, .2, true); car(-26, -56, 1.5, true); car(28, -55, 1.4, false); barrier(-6, -76, .1); barrier(6.5, -74, -.1);
      for (const c of [[0, -40, 3], [-44, -36, 2.8], [46, -34, 3], [-26, -60, 2.2], [24, -72, 2.4]]) crater(c[0], c[1], c[2]);
      hesco(-70, -76, .2, 6, HC); hesco(70, -74, -.2, 6, HC); wire(-24, -78, 10, 0); wire(25, -79, 10, 0); wire(-52, -80, 9, 0); wire(52, -80, 9, 0);
      // phase 3: command post D, a blast-wall compound with four gates
      for (const s of [-1, 1]) { hesco(s * 14, -82, 0, 11, HC); hesco(s * 14, -114, 0, 11, HC); hesco(s * 22, -89, Math.PI / 2, 6, HC); hesco(s * 22, -107, Math.PI / 2, 6, HC); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) tower(sx * 18, -98 + sz * 13, 0);
      building(-8, -104, 12, 9, 2, 0xc2b594, 0, .15); tent(9, -106, 0); tent(13.5, -106, 0); mast(15, -88, 16); container(-14, -88, 1.57, 1, 6, 0x4d5340);
      sandbags(0, -87, 5, 0, 3); sandbags(0, -109, 5, 0, 3); sandbags(-5, -93, 4.4, 1.57, 3); sandbags(6, -100, 4.4, 1.57, 3); crate(3, -93, 1.2, .2, true); crate(-3, -97, 1.1, .5); crate(11, -95, 1.2, .1, true); drums(-13, -97, 3); drums(12, -102, 2);
      // north base
      for (const tx of [-24, -18, 18, 24]) tent(tx, -132, 0, tx > 0 ? 0x6a6e52 : undefined);
      truck(-10, -124, 1.6, 0x4a4c36); crate(8, -133, 1.2, .3, true); mast(-34, -132, 12); drums(28, -133, 3); sandbags(-32, -122, 5, 0, 3); sandbags(32, -122, 5, 0, 3); hesco(-60, -118, 0, 6, HC); hesco(60, -118, 0, 6, HC);
      for (const hp of [[-40, 126], [40, -128]]) { const pad = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.8, 40), paintMat); pad.rotation.x = -Math.PI / 2; keepFlat(hp[0], hp[1], 12, 12); pad.position.set(hp[0], .04, hp[1]); root.add(pad); paint(3.2, .5, hp[0], hp[1]); paint(.5, 3.2, hp[0] - 1.35, hp[1]); paint(.5, 3.2, hp[0] + 1.35, hp[1]); }
      // woods in the corners, scattered cover elsewhere
      grove(-112, 118, 12, 11); grove(114, -112, 12, 11); grove(-114, -100, 11, 9); grove(112, -70, 10, 8); grove(118, 20, 9, 7); grove(-90, -128, 9, 6); grove(96, 128, 9, 6);
      const keep = (x, z) => Math.abs(x) < 9 || Math.abs(z - 28) < 9 || Math.abs(z - 70) < 7 || Math.abs(z + 12) < 7 || Math.abs(z + 56) < 6 || Math.abs(Math.abs(x) - 75) < 7 || (Math.abs(x) < 26 && z < -78 && z > -118) || Math.abs(z) > 116 || (Math.abs(x) < 18 && Math.abs(z - 70) < 16) || (Math.abs(x) < 60 && z < -38 && z > -76);
      for (let i = 0; i < 190; i++) { const x = R(-134, 134), z = R(-134, 134); if (keep(x, z)) continue; rock(x, z, R(.5, 2.4)); }
      [[-20, 104], [26, 106], [-60, 112], [62, 116], [-30, 22], [34, 24], [-88, 6], [90, 2], [-96, -26], [98, -24], [-16, -26], [18, -28], [-82, -60], [84, -62], [-36, -102], [38, -104], [-126, 40], [128, 44], [-60, -128], [62, -130]].forEach(p => tree(p[0], p[1]));
      [[-5.9, 100, 0, 0], [5.9, 50, Math.PI, 1], [-5.9, 10, 0, 1], [5.9, -30, Math.PI, 0], [-5.9, -70, 0, 1], [5.9, -120, Math.PI, 0]].forEach(p => lamp(p[0], p[1], p[2], p[3]));
      [[-80, 100, .1], [80, 96, -.12], [-80, -40, .15], [80, -44, -.08]].forEach(p => pole(p[0], p[1], p[2], 0));
      at(0, 0, 0); for (let i = 0; i < 46; i++) rubble(R(-130, 130), R(-130, 130), 1.6, 5);
      fire(14, 2.2, 96, 1.5, true); fire(10, 1.9, 6, 1.5, true); fire(-6, 2.2, -36, 1.4, true); fire(32, 1.3, 99, 1.1, false); fire(-72, 3.5, 74, 1.4, false); fire(-36, 3.5, -47, 1.3, false);
      smoke(72, 6, 66, 2.2); smoke(-20, 6, 14, 2); smoke(36, 6, -46, 2.2); smoke(-68, 7, -18, 2.4);
      world.points = [{ id: 'A', x: 0, z: 70 }, { id: 'B', x: -62, z: -12 }, { id: 'C', x: 62, z: -15 }];
      world.bases = [{ x: 0, z: 126 }, { x: 0, z: -128 }]; world.intel = { x: 3, z: -96 }; world.start = { x: 0, z: 92, yaw: 0 };
      world.assault = {
        phases: [{ name: '前沿檢查哨', zones: [{ id: 'A', x: 0, z: 70, r: 13 }] }, { name: '燃料庫與雷達站', zones: [{ id: 'B', x: -62, z: -12, r: 13 }, { id: 'C', x: 62, z: -15, r: 13 }] }, { name: '敵軍指揮部', zones: [{ id: 'D', x: 0, z: -98, r: 14 }] }],
        att: [{ x: 0, z: 124 }, { x: 0, z: 54 }, { x: 0, z: -26 }], def: [{ x: 0, z: 10 }, { x: 0, z: -46 }, { x: 0, z: -126 }],
        pads: [{ x: -40, z: 126 }, { x: 40, z: -128 }],
        /* three lanes per phase, west / centre / east. wp: waypoints on the way (vwp: for vehicles, when different), zone: the objective that lane
           goes for (index; none = the least crowded), hold: where that lane's defenders stand. Phase 1 armour on the defending side crosses on the
           outer bridges; phase 2 attackers cross on the bridge of their lane; phase 3 lanes run down the town's side streets to the compound's side gates. */
        lanes: [
          { att: [{ wp: [[-34, 90], [-25, 70]] }, { wp: [] }, { wp: [[34, 90], [25, 72]] }],
            def: [{ wp: [], vwp: [[-75, 16], [-75, 40]], hold: [-11, 70] }, { wp: [], hold: [0, 77] }, { wp: [], vwp: [[75, 16], [75, 40]], hold: [11, 70] }] },
          { att: [{ wp: [[-75, 42], [-75, 16]], zone: 0 }, { wp: [[0, 42], [0, 16]] }, { wp: [[75, 42], [75, 16]], zone: 1 }],
            def: [{ wp: [], zone: 0 }, { wp: [] }, { wp: [], zone: 1 }] },
          { att: [{ wp: [[-27, -40], [-31, -93]] }, { wp: [] }, { wp: [[27, -40], [31, -93]] }],
            def: [{ wp: [], hold: [-16, -96] }, { wp: [], hold: [0, -90] }, { wp: [], hold: [16, -96] }] }
        ]
      };
    } else if (mapId === 'harbor') {
      // container yard: lanes run north-south, one wide cross avenue, two warehouses, a gantry crane on the quay
      for (let z = -58; z < 60; z += 6) if (rng() < .8) { paint(.18, 2.6, -7.5, z); paint(.18, 2.6, 7.5, z); }
      for (let x = -58; x < 60; x += 6) if (rng() < .8) { paint(2.6, .18, x, -6.2); paint(2.6, .18, x, 6.2); }
      for (const bx of [-48, -36, -24, -12, 12, 24, 36, 48]) for (const bz of [-40, -26, -12, 12, 26, 40]) {
        if ((bx >= 36 && bz >= 26) || (bx <= -36 && bz <= -26)) continue;       // warehouse plots
        if (rng() < .1) { if (rng() < .5) crate(bx + R(-1, 1), bz + R(-2, 2), 1.3, R(0, 1), true); continue; }
        const two = rng() < .7, lv = () => 1 + Math.floor(rng() * rng() * 3.2);
        container(bx - (two ? 1.3 : 0), bz, R(-.015, .015), lv()); if (two) container(bx + 1.3, bz, R(-.015, .015), lv());
      }
      building(42, 33, 18, 20, 1, 0xa7adb0, 2, .25); building(-42, -33, 18, 20, 1, 0xa7adb0, 3, .25);
      container(-3.5, -30, 1.3, 1, 9, 0x8a3b2c); container(4, 30, -1.2, 1, 9, 0x2f5878); container(20, -1, 1.57, 1, 6, 0x3f6a4a); container(-19, 1.5, 1.6, 1, 6, 0x8c8a82);
      truck(3.2, -16, .1); truck(-3.4, 18, 3.2, 0x5a6068); car(-52, 6, 1.5, false); car(52, -4, 1.6, true);
      for (const sx of [-1, 1]) { sandbags(sx * 30, -4.4, 4.4, 0, 3); sandbags(sx * 30, 4.4, 4.4, 0, 3); sandbags(sx * 4.6, -3, 3.6, Math.PI / 2, 3); sandbags(sx * 4.6, 3.4, 3.6, Math.PI / 2, 3); }
      [[-6, -40, .2], [6, -44, -.2], [6, 41, .1], [-6, 45, -.15], [-42, -3, 1.6], [44, 3, 1.5], [14, 3.5, 1.3], [-13, -3.5, 1.8]].forEach(b => barrier(b[0], b[1], b[2]));
      crate(7, -8, 1.2, .3, true); crate(-7, 9, 1.2, .1, true); crate(-30, 9, 1.1, .5); crate(30, -9, 1.1, .2, true); crate(18, 19, 1.3, .2, true); crate(-18, -19, 1.3, .4); crate(54, 20, 1.2, .1, true); crate(-54, -20, 1.2, .6, true);
      drums(-7, -22, 3); drums(7.2, 23, 3); drums(42, -8.5, 3); drums(-42, 8.5, 2); drums(18, -19, 3); drums(-18, 19.5, 2); tires(8, 8.5); tires(-8, -8.6); tires(-54, 30); tires(54, -30);
      crane(-30, -51); fueltank(-50, 44); fueltank(-43, 51); mast(50, -50, 16); mast(52, 52, 12);
      [[-7.6, -52, 0], [7.6, -30, Math.PI], [-7.6, -8, 0], [7.6, 14, Math.PI], [-7.6, 36, 0], [7.6, 55, Math.PI], [-46, 6.4, -1.57], [-22, -6.4, 1.57], [22, 6.4, -1.57], [46, -6.4, 1.57]].forEach(p => lamp(p[0], p[1], p[2], 0));
      wire(-10, 50, 5, .1); wire(10, -50, 5, -.1); wire(54, 8, 5, 1.5); wire(-54, -8, 5, 1.6);
      at(0, 0, 0); for (let i = 0; i < 12; i++) rubble(R(-56, 56), R(-56, 56), 1.4, 4, 0x8d9092);
      crater(10, -24, 2.4); crater(-12, 26, 2.6); crater(34, 4, 2);
      fire(52, 1.3, -4, 1.2, true); smoke(42, 4, 33, 2.4); smoke(-24, 5, -12, 1.8);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 400), new THREE.MeshStandardMaterial({ color: G.col(0x31424c), roughness: .2, metalness: .1, envMapIntensity: .5 }));
      sea.rotation.x = -Math.PI / 2; sea.position.set(0, .06, -266); root.add(sea);
      at(0, 0, 0); B.metal.box(22, 9, 90, -70, 4.5, -150, { ry: 1.45, color: 0x4a4f55, shade: .8, uv: .05 }); B.metal.box(14, 12, 16, -45, 14, -146, { ry: 1.45, color: 0xb9bcbc, shade: .7, uv: .05 });
      world.points = [{ id: 'A', x: -30, z: 0 }, { id: 'B', x: 0, z: 0 }, { id: 'C', x: 30, z: 0 }];
      world.bases = [{ x: 0, z: 55 }, { x: 0, z: -55 }]; world.intel = { x: 9, z: -49 }; world.start = { x: 0, z: 12, yaw: 0 };
    } else {
      // desert outpost: blast-wall compound in the middle, mud-brick hamlets in two corners, open ground between
      const HC = 0x9c8a62;
      for (const s of [-1, 1]) { hesco(s * 11.6, -20, 0, 13, HC); hesco(s * 11.6, 20, 0, 13, HC); hesco(-20, s * 11.6, Math.PI / 2, 13, HC); hesco(20, s * 11.6, Math.PI / 2, 13, HC); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) tower(sx * 16.5, sz * 16.5, 0);
      building(-10, -9.5, 11, 8, 1, 0xc9b890, 1, .2); tent(9.5, -11, 0); tent(14, -11, 0); tent(10, 11.5, 1.57); tent(-11, 12, .1, 0x6a6e52);
      mast(15, 15, 14); crate(-3.5, -3, 1.2, .2, true); crate(4, 3.5, 1.1, .5); crate(3.4, -12.5, 1.2, .1, true); crate(-15, 4, 1.2, .3, true);
      drums(-4, 12, 3); drums(15.5, 3, 3); drums(-15.5, -3.5, 2); tires(6, -5.5);
      sandbags(0, -6.5, 5, 0, 3); sandbags(0, 6.5, 5, 0, 3); sandbags(-6.5, 0, 4.4, Math.PI / 2, 3); sandbags(6.5, 0, 4.4, Math.PI / 2, 3);
      sandbags(-4.6, -23.5, 4, .3, 3); sandbags(4.6, -23.5, 4, -.3, 3); sandbags(-4.6, 23.5, 4, -.3, 3); sandbags(4.6, 23.5, 4, .3, 3); sandbags(-23.5, 4.6, 4, 1.3, 3); sandbags(23.5, -4.6, 4, 1.3, 3);
      const VT = [0xd2b98a, 0xc7ac7c, 0xdcc79c];
      building(-41, -39, 9, 8, 1, VT[0], 1, .5); building(-30, -29, 8, 7, 1, VT[1], 3, .5); building(-45, -25, 7, 9, 2, VT[2], 3, .7); building(-27, -42, 7, 7, 1, VT[1], 2, .6);
      building(41, 39, 9, 8, 1, VT[2], 0, .5); building(30, 29, 8, 7, 1, VT[0], 2, .5); building(45, 25, 7, 9, 2, VT[1], 2, .7); building(27, 42, 7, 7, 1, VT[0], 3, .6);
      building(40, -36, 10, 8, 1, VT[1], 1, .9); building(-40, 36, 10, 8, 1, VT[2], 0, .9);
      tank(-27, 20, 1.1); car(26, -22, .7, true); car(-6, 38, 1.4, false); truck(7, -38, 1.7, 0x9a8a62); heli(33, 4, .4);
      for (let i = 0; i < 46; i++) { const x = R(-58, 58), z = R(-58, 58); if ((Math.abs(x) < 24 && Math.abs(z) < 24) || (Math.abs(x) < 7 && Math.abs(z) > 48) || (Math.abs(z) < 7 && Math.abs(x) > 48) || (Math.abs(x) > 50 && Math.abs(z) > 52)) continue; rock(x, z, R(.4, 2.3)); }
      [[-14, -34], [16, 35], [-36, 6], [38, -8], [-52, 48], [52, -46], [10, -30], [-12, 30], [50, 12], [-50, -10]].forEach(p => tree(p[0], p[1]));
      wire(-8, -30, 6, .2); wire(9, 30, 6, -.2); wire(-31, 9, 6, 1.5); wire(31, -9, 6, 1.6); wire(-14, 50, 5, .1); wire(14, -50, 5, .1);
      hesco(-12, -44, .2, 3, HC); hesco(12, 44, .2, 3, HC); hesco(44, -12, 1.4, 3, HC); hesco(-44, 12, 1.4, 3, HC);
      sandbags(-30, -36, 4.4, .6, 3); sandbags(31, 36, 4.4, .6, 3); sandbags(-18, 34, 4, -.4, 3); sandbags(18, -34, 4, -.4, 3);
      crater(-27, 14, 3); crater(24, -17, 2.6); crater(0, 34, 2.8); crater(-2, -33, 2.4); crater(46, 4, 3);
      const pad = new THREE.Mesh(new THREE.RingGeometry(4.4, 4.9, 40), paintMat); pad.rotation.x = -Math.PI / 2; pad.position.set(33, .04, 4); root.add(pad); keepFlat(33, 4, 10, 10);
      fire(-27, 2.2, 20, 1.5, true); fire(26, 1.3, -22, 1.2, true); smoke(33, 2, 4, 2.2); smoke(40, 3, -36, 2);
      world.points = [{ id: 'A', x: -36, z: -32 }, { id: 'B', x: 0, z: 0 }, { id: 'C', x: 36, z: 32 }];
      world.bases = [{ x: 0, z: 56 }, { x: 0, z: -56 }]; world.intel = { x: 8, z: -47 }; world.start = { x: 0, z: 30, yaw: 0 };
    }

    /* ---- rolling ground on the flat maps: mounds from value noise, held flat wherever something stands (colliders, roads, decals, water)
       and rising into low hills just outside the perimeter. It goes into the same terrain system as the highland, so feet, wheels, bullets
       and sight lines all follow it. The mesh blends three ground textures: the base, a second one in patches, scorch around craters and fires. */
    if (!env.terrain && env.relief) {
      const RF = env.relief, EXT = HALF + (RF.out ? 60 : 3), N = Math.ceil(EXT * 2) + 1, x0 = -EXT, H = new Float32Array(N * N), D = new Float32Array(N * N).fill(1e9);
      const mark = (x, z, hw, hd, c, sn, mg) => {
        const r = Math.hypot(hw, hd) + mg, i0 = Math.max(0, Math.floor(x - r - x0)), i1 = Math.min(N - 1, Math.ceil(x + r - x0)), j0 = Math.max(0, Math.floor(z - r - x0)), j1 = Math.min(N - 1, Math.ceil(z + r - x0));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = x0 + i - x, dz = x0 + j - z; if (Math.abs(dx * c - dz * sn) <= hw + mg && Math.abs(dx * sn + dz * c) <= hd + mg) D[j * N + i] = 0; }
      };
      for (const c of G.colliders) mark(c.x, c.z, c.hw, c.hd, c.c, c.s, .6);
      for (const f of flats) mark(f[0], f[1], f[2], f[3], 1, 0, .8);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {          // chamfer distance transform: metres to the nearest flat footprint
        const k = j * N + i; let v = D[k];
        if (i > 0) v = Math.min(v, D[k - 1] + 1); if (j > 0) { v = Math.min(v, D[k - N] + 1); if (i > 0) v = Math.min(v, D[k - N - 1] + 1.414); if (i < N - 1) v = Math.min(v, D[k - N + 1] + 1.414); }
        D[k] = v;
      }
      for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
        const k = j * N + i; let v = D[k];
        if (i < N - 1) v = Math.min(v, D[k + 1] + 1); if (j < N - 1) { v = Math.min(v, D[k + N] + 1); if (i < N - 1) v = Math.min(v, D[k + N + 1] + 1.414); if (i > 0) v = Math.min(v, D[k + N - 1] + 1.414); }
        D[k] = v;
      }
      const vn = G.vnoise, ss = (a, b, v) => { const t = G.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
      const fbm = (x, z) => .55 * vn(x / 26, z / 26, 1) + .3 * vn(x / 10, z / 10, 2) + .15 * vn(x / 4.2, z / 4.2, 3);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i, x = x0 + i, z = x0 + j, r = Math.max(Math.abs(x), Math.abs(z));
        let h = RF.in * Math.pow(fbm(x, z), 1.4) * 1.8 * ss(1, 5.5, D[k]);
        if (RF.out) h += RF.out * ss(HALF + 2, HALF + 22, r) * (1 - ss(EXT - 22, EXT - 2, r)) * (.35 + .65 * vn(x / 38, z / 38, 4));
        H[k] = h;
      }
      G.setTerrain({ x0, z0: x0, cell: 1, n: N, h: H });
      // the mesh: 1.5 m grid, UVs in 6 m units, splat weights from noise, distance to footprints and the scorch spots
      const tx = RF.tex.map(t => G.tex[t]), seg = Math.ceil(EXT * 2 / 1.5), n1 = seg + 1, S2 = EXT * 2 / seg;
      const pos = new Float32Array(n1 * n1 * 3), uv = new Float32Array(n1 * n1 * 2), spl = new Float32Array(n1 * n1 * 3), idx = [];
      const dist = (x, z) => { const i = G.clamp(Math.round(x - x0), 0, N - 1), j = G.clamp(Math.round(z - x0), 0, N - 1); return D[j * N + i]; };
      for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
        const x = x0 + i * S2, z = x0 + j * S2, k = j * n1 + i, d = dist(x, z);
        pos[k * 3] = x; pos[k * 3 + 1] = G.hAt(x, z); pos[k * 3 + 2] = z; uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
        const n1v = vn(x / 17, z / 17, 5) * .7 + vn(x / 5, z / 5, 6) * .3, n2v = vn(x / 9, z / 9, 7);
        let wb = ss(RF.b[0], RF.b[1], n1v) * (RF.b[2] ? ss(2, 9, d) : 1) + (RF.b[3] ? RF.b[3] * (1 - ss(1, 7, d)) : 0);
        let wc = ss(RF.c[0], RF.c[1], n2v) * RF.c[2] * ss(3, 10, d);
        for (const q of scorchPts) { const dd = Math.hypot(x - q[0], z - q[1]); if (dd < q[2] * 1.6) wc = Math.max(wc, 1 - ss(q[2] * .5, q[2] * 1.6, dd)); }
        wb = G.clamp(wb, 0, 1); wc = G.clamp(wc, 0, 1);
        spl[k * 3] = Math.max(.02, 1 - wb - wc); spl[k * 3 + 1] = wb; spl[k * 3 + 2] = wc;
      }
      for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * n1 + i, b = a + 1, d = a + n1; idx.push(a, d, b, b, d, d + 1); }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); rg.setAttribute('splat', new THREE.BufferAttribute(spl, 3));
      rg.setIndex(n1 * n1 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1)); rg.computeVertexNormals(); rg.computeBoundingSphere();
      const gm = G.groundMat({ tex: tx, scale: RF.scale, tint: RF.tint }); mats.relief = gm;
      const rm = new THREE.Mesh(rg, gm); rm.receiveShadow = true; rm.castShadow = RF.in > .3; rm.matrixAutoUpdate = false; root.add(rm);
    }

    // perimeter wall and a skyline beyond it
    const WN = Math.round((HALF + .5) / 8), FAR = HALF / 63.5;
    at(0, 0, 0, 0);
    const wseg = (cx, cz, alongX) => {          // one 8 m panel, reaching down to the lowest ground under it
      let lo = 1e9, hi = -1e9; for (const t of [-4, 0, 4]) { const gh = G.hAt(cx + (alongX ? t : 0), cz + (alongX ? 0 : t)); lo = Math.min(lo, gh); hi = Math.max(hi, gh); }
      const h = R(3.4, 5.6) + hi - lo + (G.terrain.on ? .6 : 0), y0 = lo - (G.terrain.on ? .6 : 0);
      B.conc.box(alongX ? 8.05 : .8, h, alongX ? .8 : 8.05, cx, y0 + h / 2, cz, { color: env.wall, shade: R(.6, .95), ao: true, ry: R(-.012, .012) });
    };
    for (let k = -WN; k < WN; k++) for (const s of [-1, 1]) { wseg(k * 8 + 4, s * HALF, true); wseg(s * HALF, k * 8 + 4, false); }
    const wy0 = G.terrain.on ? -40 : 0, wy1 = G.terrain.on ? 90 : 6;
    G.addCollider(0, -HALF, HALF * 2 + 3, 1, wy0, wy1); G.addCollider(0, HALF, HALF * 2 + 3, 1, wy0, wy1); G.addCollider(-HALF, 0, 1, HALF * 2 + 3, wy0, wy1); G.addCollider(HALF, 0, 1, HALF * 2 + 3, wy0, wy1);
    at(0, 0, 0, 0);
    for (let i = 0; i < (env.terrain ? 0 : 96); i++) {
      const a = R(0, 6.283), dist = R(84, 185) * FAR, x = Math.cos(a) * dist, z = Math.sin(a) * dist, ry = R(0, 1.5);
      at(0, 0, 0, G.terrain.on ? Math.min(G.hAt(x - 6, z), G.hAt(x + 6, z), G.hAt(x, z - 6), G.hAt(x, z + 6)) : 0);          // on the hills outside the wall
      if (mapId === 'outpost' || mapId === 'frontline') { const w = R(30, 80), h = R(3, 13); B.conc.box(w, h, R(20, 50), x, h / 2 - 1, z, { ry, color: env.far, shade: R(.7, 1), uv: .03 }); continue; }
      if (mapId === 'harbor' && z < -70) continue;
      const w = R(8, 22), h = R(6, 28) * (dist > 125 * FAR ? 1.4 : 1) * (mapId === 'harbor' ? .6 : 1), d = R(8, 22);
      B.wall.box(w, h, d, x, h / 2, z, { ry, color: env.far, shade: R(.45, .85), uv: .1 });
      if (rng() < .6) B.wall.box(w * R(.3, .6), h * R(.15, .4), d * R(.4, .9), x + R(-2, 2), h * 1.12, z + R(-2, 2), { ry, color: env.far, shade: R(.4, .7), uv: .1 });
    }
    const bmesh = {};
    for (const k in B) if (B[k].p.length) { bmesh[k] = B[k].mesh(mats[k]); root.add(bmesh[k]); }
    world.breaks = breaks;
    /* flatten a breakable prop: its colliders leave the world and its vertices fold into one point under the ground */
    world.smash = function (rec, out) {
      if (rec.done) return null; rec.done = true; out = out || []; out.push(rec);
      if (rec.grp && ++rec.grp.n >= 3 && rec.grp.roof && !rec.grp.roof.done) world.smash(rec.grp.roof, out);
      for (const c of rec.cols) G.removeCollider(c);
      for (const r of rec.ranges) {
        const m = bmesh[r[0]]; if (!m) continue; const pa = m.geometry.attributes.position, a = pa.array;
        for (let i = r[1]; i < r[2]; i++) { a[i * 3] = rec.x; a[i * 3 + 1] = rec.y0 - 3; a[i * 3 + 2] = rec.z; }
        pa.needsUpdate = true;
      }
      return out;          // this prop, and the roof if it came down with it
    };

    if (mapId === 'crossroads') for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + R(0, .5), d = R(105, 160);
      world.emitters.push({ x: Math.cos(a) * d, y: R(6, 16), z: Math.sin(a) * d, size: 13, rate: .75, acc: Math.random(), life: 16, far: true, a: .36 });          // puffs close enough together to read as one column
      const gs = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.soft, color: 0xff7a30, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: .5 }));
      gs.position.set(Math.cos(a) * d, 6, Math.sin(a) * d); gs.scale.set(46, 22, 1); root.add(gs); world.glows.push({ s: gs, ph: R(0, 9) });
    } else for (let i = 0; i < 6; i++) {          // distant burning: on a terrain map just past the edge, standing on the hills there
      const a = i * 1.05 + R(0, .6), d = env.terrain ? R(HALF + 14, HALF + 55) : R(120, 190) * Math.max(1, FAR * .8), x = Math.cos(a) * d, z = Math.sin(a) * d, cl = v => G.clamp(v, -HALF + 1, HALF - 1);
      world.emitters.push({ x, y: env.terrain ? G.hAt(cl(x), cl(z)) + R(4, 9) : R(6, 14), z, size: 12, rate: .6, acc: Math.random(), life: 16, far: true, a: .34 }); }
    const fm = new THREE.SpriteMaterial({ map: T.soft, color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 });
    const flash = new THREE.Sprite(fm); flash.scale.set(190, 80, 1); root.add(flash);
    const EN = 240, epos = new Float32Array(EN * 3), evel = new Float32Array(EN);
    for (let i = 0; i < EN; i++) { epos[i * 3] = G.rand(-14, 14); epos[i * 3 + 1] = G.rand(0, 9); epos[i * 3 + 2] = G.rand(-14, 14); evel[i] = G.rand(.2, 1.1) * (mapId === 'crossroads' ? 1 : .3); }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(epos, 3));
    const embers = new THREE.Points(eg, new THREE.PointsMaterial({ map: T.soft, color: env.ember, size: mapId === 'crossroads' ? .07 : .05, transparent: true, opacity: mapId === 'crossroads' ? .85 : .5, depthWrite: false, blending: THREE.AdditiveBlending }));
    embers.frustumCulled = false; root.add(embers);
    const dustBase = mapId === 'crossroads' ? 0 : .5, camDir = new THREE.Vector3();

    G.nav.build();
    const MH = world.mapHalf, mc = document.createElement('canvas'); mc.width = mc.height = MH * 6; const mg = mc.getContext('2d'), k = 3;
    mg.fillStyle = 'rgba(228,220,194,.09)'; for (const r of roads) mg.fillRect((r[0] - r[2] / 2 + MH) * k, (r[1] - r[3] / 2 + MH) * k, r[2] * k, r[3] * k);
    if (env.terrain) {          // hill shading lit from the north-west, contour lines every 4 m, water in blue-grey
      const S = 2, img = mg.getImageData(0, 0, mc.width, mc.height), D = img.data, W = mc.width;
      for (let py = 0; py < mc.height; py += S) for (let px = 0; px < W; px += S) {
        const x = px / k - MH, z = py / k - MH, h = G.hAt(x, z), gx = G.hAt(x + 1, z) - G.hAt(x - 1, z), gz = G.hAt(x, z + 1) - G.hAt(x, z - 1);
        const lit = G.clamp(.5 - (gx + gz) * .35, 0, 1), cl = Math.abs(((h % 4) + 4) % 4 - 2) > 1.82, wet = h < G.waterAt(x, z) - .1;
        let r = 40 + lit * 60, g = 38 + lit * 56, b = 30 + lit * 42, a = 120; if (cl) { r += 40; g += 36; b += 28; a = 150; } if (wet) { r = 46; g = 70; b = 84; a = 170; }
        for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) { const o = ((py + yy) * W + px + xx) * 4; D[o] = r; D[o + 1] = g; D[o + 2] = b; D[o + 3] = a; }
      }
      mg.putImageData(img, 0, 0);
      mg.fillStyle = 'rgba(228,220,194,.13)'; for (const r of roads) mg.fillRect((r[0] - r[2] / 2 + MH) * k, (r[1] - r[3] / 2 + MH) * k, r[2] * k, r[3] * k);
    }
    for (const c of G.colliders) {
      const cb = G.terrain.on ? G.hAt(c.x, c.z) : 0;
      if (c.walk) { mg.save(); mg.translate((c.x + MH) * k, (c.z + MH) * k); mg.rotate(-Math.atan2(c.s, c.c)); mg.fillStyle = 'rgba(228,220,194,.35)'; mg.fillRect(-c.hw * k, -c.hd * k, c.hw * 2 * k, c.hd * 2 * k); mg.restore(); continue; }
      if (c.y1 - cb < .8 || c.y0 - cb > 1.2) continue;
      mg.save(); mg.translate((c.x + MH) * k, (c.z + MH) * k); mg.rotate(-Math.atan2(c.s, c.c));
      mg.fillStyle = c.y1 - cb > 2 ? 'rgba(228,220,194,.55)' : 'rgba(228,220,194,.3)'; mg.fillRect(-c.hw * k, -c.hd * k, c.hw * 2 * k, c.hd * 2 * k); mg.restore();
    }
    world.map = mc;
    const L = LIM;
    world.spawns = { N: [[-3, -L], [3, -L], [0, -L + 3]], S: [[-3, L], [3, L], [0, L - 3]], E: [[L, -3], [L, 3], [L - 3, 0]], W: [[-L, -3], [-L, 3], [-L + 3, 0]],
      NE: [[L - 1, -L + 1], [L - 4, -L - 1]], NW: [[-L + 1, -L + 1], [-L + 4, -L - 1]], SE: [[L - 1, L - 1], [L - 4, L + 1]], SW: [[-L + 1, L - 1], [-L + 4, L + 1]] };

    let flashT = 6, flashV = 0, farT = 3, skyT = 2;
    world.update = function (dt, time, cam) {
      sky.position.copy(cam.position);
      const cx = cam.position.x, cz = cam.position.z;
      if (HALF > 70) {          // the shadow box follows you on the big map, in 8 m steps so the shadows do not swim
        const tx = Math.round(cx / 8) * 8, tz = Math.round(cz / 8) * 8;
        if (sun.target.position.x !== tx || sun.target.position.z !== tz) { sun.target.position.set(tx, 0, tz); sun.position.copy(sunDir).multiplyScalar(150).add(sun.target.position); sun.target.updateMatrixWorld(); }
      }
      for (const em of world.emitters) {
        em.acc += dt * em.rate;
        while (em.acc > 1) {
          em.acc -= 1;
          if (em.far) { G.atmo.puff({ x: em.x + G.rand(-3, 3), y: em.y, z: em.z + G.rand(-3, 3), vx: 2.2, vy: G.rand(3, 4.5), vz: .9, life: em.life, s0: em.size, s1: em.size * 5, a: em.a || .5, col: em.col || 0x24211f, fin: .15 }); continue; }
          const dx = em.x - cx, dz = em.z - cz; if (dx * dx + dz * dz > 120 * 120) continue;
          G.fx.spawn({ x: em.x + G.rand(-.4, .4), y: em.y + .5, z: em.z + G.rand(-.4, .4), vx: .7 + G.rand(-.3, .3), vy: G.rand(1.6, 2.6), vz: .3 + G.rand(-.3, .3), life: em.life * G.rand(.8, 1.2), s0: em.size, s1: em.size * 4.6, a: .5, color: em.col || (em.fire ? 0x231f1c : 0x4a443c), fin: .12, drag: .12 });
          if (em.fire) for (let i = 0; i < 2; i++) G.fx.spawn({ kind: 'add', x: em.x + G.rand(-.5, .5) * em.size * .6, y: em.y + G.rand(-.2, .2), z: em.z + G.rand(-.5, .5) * em.size * .6, vy: G.rand(1.4, 2.8), life: G.rand(.45, .85), s0: em.size * G.rand(.7, 1.1), s1: .2, a: .9, color: Math.random() < .5 ? 0xff7a28 : 0xffb04a });
        }
      }
      for (const f of world.fires) f.l.intensity = 7 * (1.7 + Math.sin(time * 11 + f.ph) * .35 + Math.sin(time * 23.7 + f.ph * 2) * .25 + Math.random() * .2);          // ×7 for physical units
      if (dustBase) {          // floating dust catches the light when you look towards the sun
        const into = Math.max(0, cam.getWorldDirection(camDir).dot(sunDir)); embers.material.opacity = dustBase * (.55 + 2.2 * into * into * into);
      }
      for (const gl of world.glows) gl.s.material.opacity = .38 + Math.sin(time * 1.7 + gl.ph) * .1 + Math.random() * .04;
      const p = eg.attributes.position.array;
      for (let i = 0; i < EN; i++) {
        const o = i * 3; p[o] += (.9 + Math.sin(time * .7 + i) * .5) * dt; p[o + 1] += evel[i] * dt; p[o + 2] += (.35 + Math.cos(time * .5 + i * 1.3) * .5) * dt;
        if (p[o + 1] > 9) p[o + 1] = 0;
        if (p[o] - cx > 14) p[o] -= 28; else if (p[o] - cx < -14) p[o] += 28;
        if (p[o + 2] - cz > 14) p[o + 2] -= 28; else if (p[o + 2] - cz < -14) p[o + 2] += 28;
      }
      eg.attributes.position.needsUpdate = true;
      flashT -= dt; if (flashT <= 0) { flashT = G.rand(4, 11); flashV = 1; const a = Math.random() * 6.283; flash.position.set(cx + Math.cos(a) * 420, 22, cz + Math.sin(a) * 420); farT = Math.min(farT, G.rand(.8, 1.6)); }
      if (flashV > 0) { flashV = Math.max(0, flashV - dt * 3.2); fm.opacity = flashV * (.5 + Math.random() * .4); }
      farT -= dt; if (farT <= 0) { farT = G.rand(2.5, 7); G.audio.far(); }
      skyT -= dt; if (skyT <= 0) {
        skyT = G.rand(2.5, 6); const a = Math.random() * 6.283, d = G.rand(170, 240), vx = G.rand(-12, 12), vz = G.rand(-12, 12);
        for (let i = 0; i < 7; i++) G.fx.spawn({ kind: 'faradd', x: Math.cos(a) * d - vx * i * .12, y: 4 - i * 5, z: Math.sin(a) * d - vz * i * .12, vx, vy: 42, vz, life: 3.4, s0: 2.2, s1: 1.4, a: .9, color: 0xffc070 });
      }
    };
    world.dispose = function () {
      scene.remove(root);
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isSprite && o.material) o.material.dispose(); });
      for (const k in mats) mats[k].dispose(); gtex.dispose(); skyTex.dispose();
      if (envRT) { if (scene.environment === envRT.texture) scene.environment = null; envRT.dispose(); }
    };
    return world;
  };
})();
