'use strict';
/* g-game.js — player, weapons, enemies, waves, HUD, armory, input, main loop. */
(function () {
  const $ = id => document.getElementById(id);
  const app = $('app'), canvas = $('view');
  function fatal(msg) { const f = $('fatal'); f.textContent = msg; f.hidden = false; $('title').hidden = true; }
  if (!window.THREE) { fatal('無法載入 3D 引擎（three.js）。請確認網路連線後重新整理。'); return; }
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
  catch (e) { fatal('這個瀏覽器無法啟用 WebGL，遊戲無法執行。'); return; }
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.autoClear = false;
  renderer.physicallyCorrectLights = true;          // light intensities are in physical units (the map sun and sky are scaled by π, point lights fall off with 1 / d²)
  G.pmrem = new THREE.PMREMGenerator(renderer);          // each map prefilters its sky into an environment map with this

  /* ------------------------------------------------------------ persistence */
  function load(k, d) { try { const v = localStorage.getItem(k); return v ? Object.assign(d, JSON.parse(v)) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  const S = load('ef-settings', { sens: 1, vol: .7, fov: 75, gfx: 'auto' });
  if (!G.GFX[S.gfx]) S.gfx = 'auto';
  const best = load('ef-best', { wave: 0, score: 0 });
  const loadout = load('ef-loadout', { primary: 'kr7', secondary: 'p9', launcher: 'tw9', att: {} });
  if (!G.weapon(loadout.primary) || G.weapon(loadout.primary).slot !== 'primary') loadout.primary = 'kr7';
  if (!G.weapon(loadout.secondary) || G.weapon(loadout.secondary).slot !== 'secondary') loadout.secondary = 'p9';
  if (!G.weapon(loadout.launcher) || G.weapon(loadout.launcher).slot !== 'launcher') loadout.launcher = 'tw9';
  if (!loadout.att || typeof loadout.att !== 'object') loadout.att = {};
  for (const w of G.WEAPONS) {
    const a = loadout.att[w.id] || (loadout.att[w.id] = {});
    for (const s of G.SLOTS) { if (!w.slots[s]) { delete a[s]; continue; } if (!w.slots[s].includes(a[s])) a[s] = w.slots[s][0]; }
  }
  const mission = load('ef-mission', { mode: 'survival', map: 'crossroads', side: 'attack', diff: 'hard' });
  if (!['survival', 'conquest', 'defend', 'intel', 'assault'].includes(mission.mode)) mission.mode = 'survival';
  if (!G.MAPS.some(m => m.id === mission.map)) mission.map = 'crossroads';
  if (mission.side !== 'defend') mission.side = 'attack';
  if (!['normal', 'hard', 'elite'].includes(mission.diff)) mission.diff = 'hard';
  const mapOk = (mode, id) => { const m = G.MAPS.find(q => q.id === id); return !!m && (mode === 'assault' ? !!m.assault : !m.only); };
  if (!mapOk(mission.mode, mission.map)) mission.map = mission.mode === 'assault' ? 'highland' : 'crossroads';
  G.audio.setVol(S.vol);

  /* ------------------------------------------------------------ key bindings (keyboard codes or MouseN), saved per browser */
  const ACTIONS = [
    ['forward', '前進', 'KeyW', '移動'], ['back', '後退', 'KeyS', '移動'], ['left', '向左', 'KeyA', '移動'], ['right', '向右', 'KeyD', '移動'],
    ['sprint', '衝刺', 'ShiftLeft', '移動'], ['jump', '跳躍', 'Space', '移動'],
    ['crouch', '蹲下', 'KeyC', '姿勢'], ['prone', '趴下', 'KeyZ', '姿勢'], ['leanL', '向左探頭', 'KeyQ', '姿勢'], ['leanR', '向右探頭', 'KeyE', '姿勢'],
    ['fire', '射擊', 'Mouse0', '戰鬥'], ['ads', '開鏡瞄準', 'Mouse2', '戰鬥'], ['reload', '換彈', 'KeyR', '戰鬥'], ['grenade', '手榴彈', 'KeyG', '戰鬥'], ['smoke', '煙霧彈', 'KeyT', '戰鬥'],
    ['primary', '主武器', 'Digit1', '戰鬥'], ['secondary', '副武器', 'Digit2', '戰鬥'], ['launcher', '飛彈發射器', 'Digit3', '戰鬥'], ['swap', '切換武器', 'KeyX', '戰鬥'], ['use', '進出載具', 'KeyF', '載具'], ['view', '瞄準鏡開關（倍率用滾輪）', 'KeyV', '載具'], ['map', '戰術地圖', 'KeyM', '載具'], ['pause', '暫停', 'KeyP', '戰鬥']
  ];
  const DEFAULT_KEYS = {}; ACTIONS.forEach(a => { DEFAULT_KEYS[a[0]] = a[2]; });
  const B = load('ef-keys', Object.assign({}, DEFAULT_KEYS));
  for (const a of ACTIONS) if (typeof B[a[0]] !== 'string') B[a[0]] = a[2];
  const KEYNAMES = { Space: 'Space', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt', Tab: 'Tab', CapsLock: 'Caps', Enter: 'Enter', Backspace: 'Backspace',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Mouse0: '滑鼠左鍵', Mouse1: '滑鼠中鍵', Mouse2: '滑鼠右鍵', Mouse3: '滑鼠側鍵 1', Mouse4: '滑鼠側鍵 2',
    Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\' };
  /* on a touch screen, prompts name the on-screen button instead of the key */
  const TLAB = { use: '載具', reload: '換彈', swap: '切槍', primary: '切槍', secondary: '切槍', launcher: '切槍', grenade: '手榴彈', smoke: '煙幕', fire: '射擊', ads: '開鏡', jump: '跳', crouch: '姿勢', prone: '姿勢', view: '縮放', map: '地圖', pause: 'Ⅱ' };
  function keyName(code) {
    if (code && I.touch) for (const a in TLAB) if (B[a] === code) return '「' + (a === 'use' && P.veh ? '下車' : TLAB[a]) + '」';
    if (!code) return '未設定'; if (KEYNAMES[code]) return KEYNAMES[code];
    if (code.startsWith('Key')) return code.slice(3); if (code.startsWith('Digit')) return code.slice(5); if (code.startsWith('Numpad')) return '數字鍵 ' + code.slice(6);
    return code;
  }
  const VK = {};          // actions held by on-screen touch buttons (helicopter climb / descend)
  const down = a => !!((B[a] && K[B[a]]) || VK[a]);
  const isBound = code => ACTIONS.some(a => B[a[0]] === code);
  const BODY_H = [1.75, 1.15, .6], EYE_H = [1.62, 1.05, .36], SPEED = [4.7, 2.3, 1.05];   // stand / crouch / prone

  /* ------------------------------------------------------------ scenes */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(S.fov, 1, .08, 950); camera.rotation.order = 'YXZ';
  const vmScene = new THREE.Scene(), vmCam = new THREE.PerspectiveCamera(50, 1, .01, 10);
  vmScene.add(new THREE.HemisphereLight(0xc8ccd0, 0x6a5a48, .62 * Math.PI * .45));          // the weapon in your hands also gets the map's sky as its environment
  const vmSun = new THREE.DirectionalLight(0xffe4c4, .95 * Math.PI); vmSun.position.set(-1, 1.6, 1); vmScene.add(vmSun);
  const vmRoot = new THREE.Group(); vmScene.add(vmRoot);
  G.makeTextures();
  let world = G.buildWorld(scene, mission.map);
  G.fx.init(scene); G.atmo.init(scene); G.atmo.setup(world.atmo); vmScene.environment = scene.environment;
  const vmFlash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: G.tex.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  vmFlash.visible = false;

  /* ------------------------------------------------------------ state */
  let state = 'title', run = false, arFrom = 'title', clock = 0, pausedAt = 0, score = 0;
  const stats = { shots: 0, hits: 0, kills: 0, hs: 0 };
  const P = { pos: new THREE.Vector3(0, 0, 10), vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, stance: 0, lean: 0, leanOff: 0, hx: 0, hz: 10, proneT: 0, alive: true, respawnT: 0, carry: false, veh: null, deploy: 0, smokes: 2, onGround: true, eye: 1.62, camY: 0, bob: 0, speed: 0,
    lastHurt: -99, lastShot: -99, sprint: false, ads: 0, kick: 0, kickY: 0, rec: 0, bloom: 0, nades: 2, shake: 0 };
  const K = {}, I = { fire: false, ads: false, mx: 0, my: 0, moveX: 0, moveY: 0, touch: false, noLock: false, latch: false, sprint: false, jump: false, leanL: false, leanR: false };
  const sway = { x: 0, y: 0 };
  let inv = [], cur = null, curI = 0, switchT = 1, cycleT = 1, vmKick = 0, flashT = 0, sprintT = 0, hurtFlash = 0, nadeCd = 0, navT = 0, mortarT = 14, mortarTold = false, hudT = 0, shownHp = -1;
  const units = [], enemies = units, nades = [], mortars = [], rockets = [], smokes = [];
  const W = { n: 0, queue: [], alive: 0, spawnT: 0, breakT: 0, maxAlive: 6, groups: [], shownBreak: -1 };
  try { I.touch = window.matchMedia('(pointer: coarse)').matches && 'ontouchstart' in window; } catch (e) { I.touch = false; }

  function setState(s) {
    state = s;
    $('title').hidden = s !== 'title'; $('armory').hidden = s !== 'armory'; $('pause').hidden = s !== 'paused'; $('dead').hidden = s !== 'dead'; $('keys').hidden = s !== 'keys'; $('mission').hidden = s !== 'mission';
    $('hud').hidden = !(run && (s === 'playing' || s === 'paused' || s === 'dead'));
    $('touch').hidden = !((s === 'playing' && I.touch) || s === 'tlayout'); $('tlayout').hidden = s !== 'tlayout';
    app.classList.toggle('playing', s === 'playing'); app.classList.toggle('in-run', run && (s === 'playing' || s === 'paused'));
    if (typeof layout === 'function') layout(app.clientWidth, app.clientHeight);
  }

  /* ------------------------------------------------------------ HUD helpers */
  const el = { ammo: $('h-ammo'), res: $('h-res'), hint: $('h-hint'), hp: $('h-hp'), hpFill: $('h-hp-fill'), hpBar: $('h-hp-bar'), wave: $('h-wave'), left: $('h-left'), score: $('h-score'),
    cross: $('h-cross'), hit: $('h-hit'), lock: $('h-lock'), use: $('h-use'), gun: $('h-gun'), pip: $('h-pip'), tgt: $('h-tgt'), tgtTx: $('h-tgt-t'), warn: $('h-warn'), tmap: $('h-map'), dmg: $('h-dmg'), scope: $('h-scope'), banner: $('h-banner'), radio: $('h-radio'), feed: $('h-feed'), dir: $('h-dir') };
  let bannerTo = 0, radioTo = 0;
  function hudAmmo() {
    if (P.veh) { hudVeh(); return; }
    el.ammo.textContent = cur.ammo; el.res.textContent = '/ ' + cur.reserve;
    el.ammo.classList.toggle('low', cur.ammo <= Math.max(1, cur.st.mag * .25));
    el.hint.textContent = cur.reloadT > 0 ? '換彈中' : (cur.ammo === 0 && cur.reserve === 0) ? '彈藥耗盡 · 按 ' + keyName(curI ? B.primary : B.secondary) + ' 切換武器' : (cur.ammo <= cur.st.mag * .2 && cur.reserve > 0) ? (I.touch ? '彈藥不足 · 換彈' : '彈藥不足 · 按 ' + keyName(B.reload) + ' 換彈') : '';
  }
  function hudWeapon() {
    $('h-wname').textContent = cur.def.name; $('h-mode').textContent = cur.def.mode;
    $('h-s1').classList.toggle('on', curI === 0); $('h-s2').classList.toggle('on', curI === 1); $('h-s3').classList.toggle('on', curI === 2); hudAmmo();
  }
  function hudHp() { const v = Math.ceil(P.hp); if (v === shownHp) return; shownHp = v; el.hp.textContent = v; el.hpFill.style.width = v + '%'; el.hpBar.classList.toggle('low', v < 35); }
  function hudWave() { hudMode(); }
  function hudNade() { $('h-nade').textContent = '手榴彈 ×' + P.nades + ' · 煙霧 ×' + P.smokes; }
  function hudStance() { $('h-stance').textContent = ['站立', '蹲伏', '匍匐'][P.stance]; }
  function setStance(st) {
    if (st === P.stance) return;
    if (st === 2 || P.stance === 2) P.proneT = .45;       // getting down or up takes a moment; the weapon is lowered meanwhile
    P.stance = st; hudStance(); G.audio.step();
  }
  function banner(k, t, dur) { $('h-banner-k').textContent = k; $('h-banner-t').textContent = t; el.banner.classList.add('on'); clearTimeout(bannerTo); if (dur) bannerTo = setTimeout(() => el.banner.classList.remove('on'), dur * 1000); }
  function radio(t) { el.radio.textContent = t; el.radio.classList.add('on'); clearTimeout(radioTo); radioTo = setTimeout(() => el.radio.classList.remove('on'), 5500); }
  function feed(pts, label, hs) {
    const d = document.createElement('div'); d.className = 'feed-i' + (hs ? ' hs' : ''); const b = document.createElement('b'); b.textContent = '+' + pts; d.appendChild(b); d.appendChild(document.createTextNode(label));
    el.feed.appendChild(d); while (el.feed.children.length > 4) el.feed.removeChild(el.feed.firstChild); setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 2400);
  }
  function hitMark(kill) { const h = el.hit; h.classList.remove('on'); h.classList.toggle('kill', !!kill); void h.offsetWidth; h.classList.add('on'); }
  function relAngle(x, z) { return Math.atan2(x - P.pos.x, -(z - P.pos.z)) + P.yaw; }
  function dirMark(x, z) { const d = document.createElement('div'); d.className = 'dir'; d.style.transform = 'rotate(' + relAngle(x, z) + 'rad)'; el.dir.appendChild(d); setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 1300); }
  const cg = $('h-compass').getContext('2d'), rg = $('h-radar').getContext('2d'), CNAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  function drawCompass() {
    const w = 640, h = 56, hd = ((-P.yaw * 180 / Math.PI) % 360 + 360) % 360, ppd = w / 120;
    cg.clearRect(0, 0, w, h); cg.textAlign = 'center';
    for (let d = Math.ceil((hd - 60) / 5) * 5; d <= hd + 60; d += 5) {
      const x = w / 2 + (d - hd) * ppd, dd = ((d % 360) + 360) % 360, major = dd % 45 === 0, mid = dd % 15 === 0, fade = 1 - Math.abs(d - hd) / 60 * .85;
      cg.globalAlpha = fade; cg.fillStyle = '#e4dcc2'; cg.fillRect(x - 1, h - (major ? 16 : mid ? 10 : 6), 2, major ? 16 : mid ? 10 : 6);
      if (major) { cg.font = '700 24px "Noto Sans TC", "Microsoft JhengHei", sans-serif'; cg.fillText(CNAMES[dd / 45], x, 26); }
      else if (mid) { cg.globalAlpha = fade * .7; cg.font = '17px "Share Tech Mono", monospace'; cg.fillText(dd, x, 26); }
    }
    cg.globalAlpha = 1; cg.fillStyle = '#f1c232'; cg.fillRect(w / 2 - 1.5, h - 22, 3, 22);
  }
  function drawRadar() {
    const s = 264, c = s / 2, ppm = c / (P.veh ? (P.veh.T.air ? 150 : 100) : M.id === 'assault' ? 70 : 42), g = rg;
    g.clearRect(0, 0, s, s); g.save(); g.beginPath(); g.arc(c, c, c - 2, 0, 6.283); g.clip();
    g.fillStyle = 'rgba(20,23,15,.62)'; g.fillRect(0, 0, s, s);
    g.translate(c, c); g.rotate(P.yaw);
    g.drawImage(world.map, (-world.mapHalf - P.pos.x) * ppm, (-world.mapHalf - P.pos.z) * ppm, world.mapHalf * 2 * ppm, world.mapHalf * 2 * ppm);
    g.fillStyle = '#ea4a2d';
    for (const e of enemies) {
      if (e.dead || e === P.veh) continue; g.fillStyle = e.team ? '#ea4a2d' : '#4ab4ff';
      let ex = (e.pos.x - P.pos.x) * ppm, ez = (e.pos.z - P.pos.z) * ppm; const d = Math.hypot(ex, ez), lim = c - 8;
      if (d > lim) { ex *= lim / d; ez *= lim / d; g.globalAlpha = .55; } else g.globalAlpha = 1;
      g.beginPath(); g.arc(ex, ez, d > lim ? 4 : e.T.rad > 1 ? 9 : 5.5, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1; g.strokeStyle = '#ea4a2d'; g.lineWidth = 2;
    for (const m of mortars) { g.beginPath(); g.arc((m.x - P.pos.x) * ppm, (m.z - P.pos.z) * ppm, 7 * ppm, 0, 6.283); g.stroke(); }
    g.lineWidth = 3;
    for (const p of M.pts) { g.strokeStyle = p.owner === 0 ? '#4ab4ff' : p.owner === 1 ? '#ea4a2d' : '#e4dcc2'; g.beginPath(); g.arc((p.x - P.pos.x) * ppm, (p.z - P.pos.z) * ppm, p.r * ppm, 0, 6.283); g.stroke(); }
    if (M.intel && !P.carry) { g.fillStyle = '#f1c232'; g.fillRect((M.intel.x - P.pos.x) * ppm - 5, (M.intel.z - P.pos.z) * ppm - 5, 10, 10); }
    g.restore();
    g.fillStyle = '#f1c232'; g.beginPath(); g.moveTo(c, c - 11); g.lineTo(c + 8, c + 9); g.lineTo(c, c + 4); g.lineTo(c - 8, c + 9); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(228,220,194,.45)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c - 2, 0, 6.283); g.stroke();
  }

  /* ------------------------------------------------------------ weapons */
  function buildInst(id) {
    const def = G.weapon(id), att = loadout.att[id], st = G.computeStats(def, att);
    return { def, att, st, model: G.buildGun(def, att, { arms: true }), ammo: st.mag, reserve: def.reserve, cd: 0, reloadT: 0, reloadDur: 1 };
  }
  function setCur(i, instant) {
    if (cur) { vmRoot.remove(cur.model); cur.reloadT = 0; }
    curI = i; cur = inv[i]; vmRoot.add(cur.model); cur.model.add(vmFlash);
    vmFlash.position.copy(cur.model.userData.muzzle); vmFlash.position.z -= .05; vmFlash.visible = false;
    cur.model.position.set(.16, -.45, -.4);
    switchT = instant ? 1 : 0; cycleT = 1; P.ads = 0; hudWeapon();
  }
  function equipLoadout() { if (cur) vmRoot.remove(cur.model); cur = null; inv = [buildInst(loadout.primary), buildInst(loadout.secondary), buildInst(loadout.launcher)]; setCur(0, true); }
  function startReload() {
    const w = cur; if (!w || w.reloadT > 0 || w.ammo >= w.st.mag || w.reserve <= 0 || switchT < 1) return;
    w.reloadDur = w.st.reload; w.reloadT = w.reloadDur; G.audio.reload(w.reloadDur); hudAmmo();
  }
  function switchTo(i) { if (i === curI || switchT < 1 || state !== 'playing') return; setCur(i); G.audio.click(0, 1800); }

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3();
  const shot = { t: 0, e: null, part: '', world: false, nx: 0, ny: 1, nz: 0, mat: '' };
  function castShot(ox, oy, oz, dx, dy, dz, max) {
    const wh = G.rayWorld(ox, oy, oz, dx, dy, dz, max); let bestT = wh ? wh.t : max;
    shot.world = !!wh; shot.e = null; if (wh) { shot.nx = wh.nx; shot.ny = wh.ny; shot.nz = wh.nz; shot.mat = wh.mat; }
    for (const e of units) {
      if (e.dead || e.team !== 1) continue;
      const cls = e.T.cls, s = e.T.sc, x = e.pos.x, z = e.pos.z, my = cls === 'soldier' ? e.gy + .9 * s : uAimY(e), hw = e.T.hw || .3, cr = cls === 'soldier' ? 1.35 : hw * 1.45 + .7;
      const cx = x - ox, cy = my - oy, cz = z - oz, tc = cx * dx + cy * dy + cz * dz;
      if (tc < 0 || tc > bestT + 4 || cx * cx + cy * cy + cz * cz - tc * tc > cr * cr) continue;
      let t, part = 'torso';
      if (cls === 'soldier') {
        const c = e.crouch * .4 * s, g = e.gy; part = 'head';
        t = G.rayBox(ox, oy, oz, dx, dy, dz, x - .17 * s, x + .17 * s, g + 1.47 * s - c, g + 1.93 * s - c, z - .17 * s, z + .17 * s);
        const bw = .3 * s * (e.T.bw || 1), t2 = G.rayBox(ox, oy, oz, dx, dy, dz, x - bw, x + bw, g + .85 * s - c * .6, g + 1.47 * s - c, z - bw * .8, z + bw * .8); if (t2 >= 0 && (t < 0 || t2 < t)) { t = t2; part = 'torso'; }
        const t3 = G.rayBox(ox, oy, oz, dx, dy, dz, x - .25 * s, x + .25 * s, g, g + .85 * s - c * .6, z - .25 * s, z + .25 * s); if (t3 >= 0 && (t < 0 || t3 < t)) { t = t3; part = 'legs'; }
      } else t = G.rayBox(ox, oy, oz, dx, dy, dz, x - hw, x + hw, uY0(e), uY1(e), z - hw, z + hw);
      if (t >= 0 && t < bestT) { bestT = t; shot.e = e; shot.part = part; shot.world = false; }
    }
    shot.t = bestT; return shot;
  }
  const MATCOL = { ground: 0x8a7a62, conc: 0xb0aa9e, sand: 0xb09c70, wood: 0x8a7350, metal: 0x777570 };
  function curSpread() {
    const st = cur.st, e = P.ads; if (st.pellets > 1) return G.lerp(st.hip, st.ads, e);
    let s = G.lerp(st.hip, st.ads, e) + P.bloom * G.lerp(1, .3, e) + Math.min(1, P.speed / 5) * G.lerp(1.6, .25, e) + (P.onGround ? 0 : 2.5);
    return s * [1, .8, .55][P.stance];
  }
  /* missile launchers: keep the crosshair on a vehicle (TW-9) or an aircraft (SA-5) until the tone goes steady */
  const lockOn = { u: null, t: 0, bt: 0 };
  const lockNeed = w => w.def.type === 'sam' ? 1.0 : .55;
  function updateLock(dt, w) {
    const sam = w.def.type === 'sam'; let best = null, bc = .9925;
    if (w.ammo > 0 && w.reloadT <= 0 && switchT >= 1) {
      camera.getWorldDirection(fwd); const o = camera.position;
      for (const u of units) {
        if (u.dead || u.team !== 1 || !(sam ? aloft(u) : u.T.veh)) continue;
        const dx = u.pos.x - o.x, dy = uAimY(u) - o.y, dz = u.pos.z - o.z, d = Math.hypot(dx, dy, dz); if (d > 170 || d < 4) continue;
        const c = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d; if (c > bc && canSee(o.x, o.y, o.z, u.pos.x, uAimY(u), u.pos.z)) { bc = c; best = u; }
      }
    }
    if (best !== lockOn.u) { lockOn.u = best; lockOn.t = 0; lockOn.bt = 0; } else if (best) lockOn.t += dt;
    const L = el.lock;
    if (!best) { if (!L.hidden) L.hidden = true; return; }
    const ok = lockOn.t >= lockNeed(w); lockOn.bt -= dt; if (lockOn.bt <= 0) { lockOn.bt = ok ? .11 : .3; G.audio.click(0, ok ? 3400 : 2100); }
    pv3.set(best.pos.x, uAimY(best), best.pos.z).project(camera);
    L.hidden = false; L.className = ok ? 'on' : ''; L.textContent = ok ? '已鎖定 · ' + best.T.name : '鎖定中';
    L.style.transform = 'translate(' + ((pv3.x * .5 + .5) * lastW).toFixed(0) + 'px,' + ((1 - (pv3.y * .5 + .5)) * lastH).toFixed(0) + 'px)';
  }
  function fire(w) {
    const typ = w.def.type, locked = (typ === 'atgm' || typ === 'sam') && lockOn.u && !lockOn.u.dead && lockOn.t >= lockNeed(w) ? lockOn.u : null;
    if (typ === 'sam' && !locked) { G.audio.dry(); w.cd = .4; el.hint.textContent = '先對準直升機或無人機，等鎖定後再發射'; return; }
    const st = w.st, e = P.ads; w.ammo--; w.cd = 60 / st.rpm; P.lastShot = clock; stats.shots++;
    const tanS = Math.tan(curSpread() * Math.PI / 180);
    camera.updateMatrixWorld(); camera.getWorldDirection(fwd); right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    const o = camera.position, mx = o.x + right.x * .15 * (1 - e) - up.x * .1 + fwd.x * .75, my = o.y + right.y * .15 * (1 - e) - up.y * .1 + fwd.y * .75, mz = o.z + right.z * .15 * (1 - e) - up.z * .1 + fwd.z * .75;
    if (typ === 'rocket' || typ === 'atgm' || typ === 'sam') {          // fly toward whatever the crosshair is on, or chase the locked target
      const rs = castShot(o.x, o.y, o.z, fwd.x, fwd.y, fwd.z, 300), ax = o.x + fwd.x * rs.t - mx, ay = o.y + fwd.y * rs.t - my, az = o.z + fwd.z * rs.t - mz, al = Math.hypot(ax, ay, az) || 1;
      launchRocket(mx, my, mz, ax / al, ay / al, az / al, true, typ, 0, locked); lockOn.t = 0; P.kick += st.rv * Math.PI / 180; vmKick = 1.7; P.shake = Math.min(1.3, P.shake + .4);
      G.fx.light(0, mx, my, mz, 3, .12); G.audio.shot(w.def.snd, false); hudAmmo(); return;
    }
    if (w.def.type === 'flame') { stats.shots--; flameTick(w, o, mx, my, mz); hudAmmo(); return; }
    let anyHit = false, killed = false, fxN = 0;
    for (let p = 0; p < st.pellets; p++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * tanS;
      tmp.copy(fwd).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      const res = castShot(o.x, o.y, o.z, tmp.x, tmp.y, tmp.z, 400), hx = o.x + tmp.x * res.t, hy = o.y + tmp.y * res.t, hz = o.z + tmp.z * res.t;
      const tx = hx - mx, ty = hy - my, tz = hz - mz, tl = Math.hypot(tx, ty, tz) || 1;
      if (st.pellets === 1 || p % 2 === 0) G.fx.tracer(mx, my, mz, tx / tl, ty / tl, tz / tl, tl, 0xffe2a0);
      if (res.e) {
        const minF = st.pellets > 1 ? .25 : .5, fall = res.t <= st.r0 ? 1 : res.t >= st.r1 ? minF : G.lerp(1, minF, (res.t - st.r0) / (st.r1 - st.r0));
        const head = res.part === 'head', dmg = st.dmg * fall * (head ? st.head : res.part === 'legs' ? .75 : 1);
        anyHit = true; if (!killed) G.audio.hit(head);
        if (res.e.shield > 0) G.fx.spawn({ kind: 'add', x: hx - tmp.x * .3, y: hy, z: hz - tmp.z * .3, vx: -tmp.x * 2, vy: .8, vz: -tmp.z * 2, life: .14, s0: .32, s1: .06, a: 1, color: 0xff9a6a });
        else G.fx.spawn({ x: hx, y: hy, z: hz, vx: -tmp.x, vy: .6, vz: -tmp.z, life: .35, s0: .15, s1: .6, a: .6, color: 0x6a2a22 });
        if (hitEnemy(res.e, dmg, head, tmp.x, tmp.z)) killed = true;
      } else if (res.world && fxN < 4) {
        fxN++; G.fx.decal(hx, hy, hz, res.nx, res.ny, res.nz);
        G.fx.spawn({ x: hx + res.nx * .06, y: hy + res.ny * .06, z: hz + res.nz * .06, vx: res.nx * 1.3, vy: res.ny * 1.3 + .5, vz: res.nz * 1.3, life: .55, s0: .14, s1: .95, a: .5, color: MATCOL[res.mat] || 0x9a9080, drag: 2 });
        if (res.mat === 'metal') G.fx.spawn({ kind: 'add', x: hx, y: hy, z: hz, life: .08, s0: .35, s1: .1, a: 1, color: 0xffd080 });
      }
    }
    if (anyHit) { stats.hits++; if (!killed) hitMark(false); }
    const rk = (1 - e * .25) * [1, .85, .62][P.stance] * (P.stance === 2 && w.att.under === 'bipod' ? .6 : 1) * Math.PI / 180;
    P.kick += st.rv * (.85 + Math.random() * .3) * rk; P.kickY += st.rh * (Math.random() * 2 - 1) * rk;
    P.bloom = Math.min(4, P.bloom + (st.auto ? .28 : .5) + st.rv * .12); vmKick = Math.min(1.7, vmKick + .55 + st.rv * .25);
    if (!st.quiet) {
      const s = G.rand(.15, .24) * (w.def.shape.kind === 'pistol' ? .7 : 1);
      vmFlash.visible = true; flashT = .045; vmFlash.scale.set(s, s, 1); vmFlash.rotation.z = Math.random() * 6.283;
      G.fx.light(0, o.x + fwd.x * .8, o.y + fwd.y * .8 - .1, o.z + fwd.z * .8, 2.4, .07);
    }
    if (w.model.userData.pump || w.model.userData.bolt) cycleT = 0;
    G.audio.shot(w.def.snd, st.quiet); hudAmmo();
  }
  const ease = t => t * t * (3 - 2 * t);
  function updateWeapon(dt) {
    const w = cur, st = w.st; w.cd -= dt; nadeCd -= dt;
    if (w.def.slot === 'launcher') updateLock(dt, w); else if (lockOn.u || !el.lock.hidden) { lockOn.u = null; el.lock.hidden = true; }
    if (switchT < 1) switchT = Math.min(1, switchT + dt / .32);
    if (w.reloadT > 0) { w.reloadT -= dt; if (w.reloadT <= 0) { const take = Math.min(st.mag - w.ammo, w.reserve); w.ammo += take; w.reserve -= take; hudAmmo(); } }
    const ready = switchT >= 1 && w.reloadT <= 0 && P.proneT <= 0;
    if (I.fire && ready && w.cd <= 0) {
      if (w.ammo > 0) { if (st.auto || !I.latch) fire(w); }
      else if (!I.latch) { G.audio.dry(); startReload(); }
      I.latch = true;
    }
    if (!I.fire) I.latch = false;
    if (w.ammo === 0 && w.reserve > 0 && ready && !I.fire && clock - P.lastShot > .3) startReload();
    P.ads = I.ads && ready && !P.sprint ? Math.min(1, P.ads + dt / st.adsT) : Math.max(0, P.ads - dt / (st.adsT * .8));
    P.bloom = Math.max(0, P.bloom - dt * 5); vmKick = Math.max(0, vmKick - dt * (6 + vmKick * 8));
    sprintT += ((P.sprint ? 1 : 0) - sprintT) * Math.min(1, dt * 9);
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) vmFlash.visible = false; }
    // viewmodel pose
    const ud = w.model.userData, pistol = ud.pistol, e = ease(P.ads);
    let x = G.lerp(pistol ? .13 : .16, 0, e), y = G.lerp(pistol ? -.13 : -.165, -ud.sightY, e), z = G.lerp(pistol ? -.44 : -.4, pistol ? -.4 : -.27, e), rx = 0, ry = G.lerp(.04, 0, e), rz = 0;
    const bobA = (1 - e * .85) * Math.min(1, P.speed / 4.7);
    x += Math.cos(P.bob) * .006 * bobA + sway.x * (1 - e * .7); y += (Math.abs(Math.sin(P.bob)) * .008 - .004) * bobA + sway.y * (1 - e * .7);
    z += vmKick * .045; rx += vmKick * .05 * (1 - e * .6);
    x -= sprintT * .05; y -= sprintT * .05; ry += sprintT * .75; rx -= sprintT * .2;
    let mk = 0;
    if (w.reloadT > 0) {
      const t = 1 - w.reloadT / w.reloadDur, k = ease(Math.min(1, t * 5)) * ease(Math.min(1, (1 - t) * 5));
      y -= k * .09; rz += k * .45; rx += k * .25;
      mk = t < .2 ? 0 : t < .42 ? (t - .2) / .22 : t < .6 ? 1 : t < .82 ? 1 - (t - .6) / .22 : 0;
    }
    if (ud.mag) { ud.mag.position.y = ud.magY - mk * .22; if (w.def.type === 'rocket') ud.mag.visible = w.ammo > 0 || w.reloadT > 0; }
    // pump / bolt cycling after a shot; the support hand follows the magazine or the pump
    if (cycleT < 1) cycleT = Math.min(1, cycleT + dt / (ud.pump ? .5 : .95));
    const cyc = cycleT < 1 ? Math.sin(Math.PI * G.clamp((cycleT - .15) / .7, 0, 1)) : 0;
    if (ud.pump) ud.pump.position.z = ud.pumpZ + cyc * .055;
    if (ud.bolt) { ud.bolt.position.z = ud.boltZ + cyc * .07; ud.bolt.rotation.z = Math.min(1, cyc * 3) * .9; rz += cyc * .06; }
    if (ud.larm) ud.larm.position.set(0, ud.mag ? -mk * .2 : 0, ud.pump ? cyc * .055 : 0);
    y -= (1 - ease(switchT)) * .25; rx -= (1 - switchT) * .5;
    const pk = Math.sin(G.clamp(P.proneT / .45, 0, 1) * Math.PI); y -= pk * .14; rz += pk * .35;
    x += P.lean * .018 * (1 - e); rz -= P.lean * .06 * (1 - e * .6);
    w.model.position.set(x, y, z); w.model.rotation.set(rx, ry, rz);
    // zoom
    const scoped = st.scope && P.ads > .9, zoom = st.scope ? (scoped ? st.zoom : G.lerp(1, 1.4, e)) : G.lerp(1, st.zoom, e);
    const fov = 2 * Math.atan(Math.tan(S.fov * Math.PI / 360) / zoom) * 180 / Math.PI;
    if (Math.abs(fov - camera.fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (el.scope.hidden === scoped) el.scope.hidden = !scoped;
    vmRoot.visible = !scoped;
  }

  /* ------------------------------------------------------------ player */
  function updatePlayer(dt) {
    const sens = .0021 * S.sens * (camera.fov / S.fov), mx = I.mx, my = I.my; I.mx = 0; I.my = 0;
    P.yaw -= mx * sens; P.pitch -= my * sens;
    sway.x += (G.clamp(-mx * .0005, -.02, .02) - sway.x) * Math.min(1, dt * 9); sway.y += (G.clamp(my * .0005, -.02, .02) - sway.y) * Math.min(1, dt * 9);
    if (P.kick > 0) { const a = P.kick * Math.min(1, dt * 28); P.pitch += a; P.kick -= a; P.rec += a * .55; }
    if (P.kickY) { const a = P.kickY * Math.min(1, dt * 28); P.yaw += a; P.kickY -= a; }
    if (clock - P.lastShot > .14 && P.rec > 0) { const r = P.rec * Math.min(1, dt * 7); P.pitch -= r; P.rec -= r; }
    P.pitch = G.clamp(P.pitch, -1.5, 1.5);
    let fx = (down('right') ? 1 : 0) - (down('left') ? 1 : 0) + I.moveX, fz = (down('forward') ? 1 : 0) - (down('back') ? 1 : 0) + I.moveY;
    const fl = Math.hypot(fx, fz); if (fl > 1) { fx /= fl; fz /= fl; }
    if (P.proneT > 0) P.proneT -= dt;
    P.sprint = !!((down('sprint') || I.sprint) && fz > .5 && P.stance === 0 && !I.fire && !I.ads && cur.reloadT <= 0);
    // lean: hold to peek around cover (not while sprinting or prone)
    const wantLean = (P.sprint || P.stance === 2) ? 0 : ((down('leanR') || I.leanR) ? 1 : 0) - ((down('leanL') || I.leanL) ? 1 : 0);
    P.lean += (wantLean - P.lean) * Math.min(1, dt * 9); if (Math.abs(P.lean) < .002) P.lean = 0;
    const sp = (P.sprint ? 7.2 : SPEED[P.stance]) * cur.st.mob * (1 - P.ads * .4) * (1 - Math.abs(P.lean) * .25), sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
    const wx = (-sy * fz + cy * fx) * sp, wz = (-cy * fz - sy * fx) * sp, acc = Math.min(1, (P.onGround ? 13 : 3) * dt);
    P.vx += (wx - P.vx) * acc; P.vz += (wz - P.vz) * acc;
    const opx = P.pos.x, opz = P.pos.z;
    P.pos.x += P.vx * dt; P.pos.z += P.vz * dt;
    G.collide(P.pos, .36, BODY_H[P.stance]);
    if (G.terrain.on) {
      const h1 = G.hAt(P.pos.x, P.pos.z), dd = Math.hypot(P.pos.x - opx, P.pos.z - opz);
      const cliff = h1 > P.pos.y + .05 && h1 - P.pos.y > dd * 1.35 + .02, wet = G.deep(P.pos.x, P.pos.z) && !G.deep(opx, opz) && G.groundAt(P.pos.x, P.pos.z, P.pos.y) < h1 + .3;
      if (cliff || wet) { P.pos.x = opx; P.pos.z = opz; P.vx *= .3; P.vz *= .3; }
    }
    for (const u of units) {          // vehicles are solid
      if (u.dead || !u.T.veh) continue;
      const sx = P.pos.x - u.pos.x, sz = P.pos.z - u.pos.z, mn = u.T.rad + .35, d2 = sx * sx + sz * sz;
      if (d2 < mn * mn && d2 > 1e-6) { const d = Math.sqrt(d2); P.pos.x += sx * (mn - d) / d; P.pos.z += sz * (mn - d) / d; if (u.team === 1 && Math.hypot(u.vx, u.vz) > 3) hurtPlayer(70 * dt * 10, u.pos.x, u.pos.z); }
    }
    const jump = I.jump; I.jump = false;
    if (jump && P.onGround) { if (P.stance === 2) setStance(0); else if (P.proneT <= 0) { P.vy = 5.4; P.onGround = false; } }
    P.vy -= 16 * dt; P.pos.y += P.vy * dt;
    const g = G.groundAt(P.pos.x, P.pos.z, P.pos.y);
    if (P.pos.y <= g) { if (P.vy < -7) P.shake += .25; P.pos.y = g; P.vy = 0; P.onGround = true; }
    else if (G.terrain.on && P.onGround && P.vy <= 0 && P.pos.y - g < .5) { P.pos.y = g; P.vy = 0; }          // walking downhill: stay on the slope
    else if (P.pos.y > g + .05) P.onGround = false;
    P.speed = Math.hypot(P.vx, P.vz);
    if (P.onGround && P.speed > .6) { const pb = P.bob; P.bob += P.speed * dt * 1.85; if (Math.floor(pb / Math.PI) !== Math.floor(P.bob / Math.PI)) G.audio.step(); }
    P.eye += (EYE_H[P.stance] - P.eye) * Math.min(1, dt * (P.proneT > 0 ? 7 : 12)); P.camY += (P.pos.y - P.camY) * Math.min(1, dt * 16);
    if (P.hp < 100 && clock - P.lastHurt > 4) { P.hp = Math.min(100, P.hp + 22 * dt); hudHp(); }
    P.shake = Math.max(0, P.shake - dt * 2.2);
    // the head slides along the right vector; a wall beside you stops it
    let off = P.lean * .46;
    if (off) { const sg = off > 0 ? 1 : -1, hitW = G.rayWorld(P.pos.x, P.camY + P.eye, P.pos.z, cy * sg, 0, -sy * sg, Math.abs(off) + .2); if (hitW) off = sg * Math.max(0, hitW.t - .2); }
    P.leanOff = off; P.hx = P.pos.x + cy * off; P.hz = P.pos.z - sy * off;
    const sh = P.shake * P.shake * .035, bobY = Math.abs(Math.sin(P.bob)) * .035 * Math.min(1, P.speed / 5) * (1 - P.ads * .8);
    camera.position.set(P.hx + (Math.random() - .5) * sh, P.camY + P.eye - Math.abs(off) * .12 + bobY + (Math.random() - .5) * sh, P.hz + (Math.random() - .5) * sh);
    camera.rotation.set(P.pitch + (Math.random() - .5) * sh * .6, P.yaw + (Math.random() - .5) * sh * .6, -off * .33);
  }
  function hurtPlayer(d, x, z) {
    if (state !== 'playing' || !P.alive || P.veh) return;
    if (M.id === 'assault' && M.sp[0] && Math.hypot(P.pos.x - M.sp[0].x, P.pos.z - M.sp[0].z) < 24) d *= .35;
    P.hp -= d; P.lastHurt = clock; P.shake = Math.min(1.3, P.shake + .35); hurtFlash = 1; G.audio.hurt(); dirMark(x, z);
    if (P.hp <= 0) { P.hp = 0; hudHp(); playerDown(); return; }
    hudHp();
  }

  /* ------------------------------------------------------------ units: soldiers, robot dogs, drones, unmanned vehicles (team 0 = yours, 1 = hostile) */
  const UT = {
    rifle: { name: '步槍兵', cls: 'soldier', hp: 100, speed: 3.5, pref: 17, maxRange: 55, dmg: 8, burst: 3, rpm: 520, acc: .042, cool: [1.1, 2.3], react: .7, score: 100, sc: 1 },
    rush: { name: '突擊兵', cls: 'soldier', hp: 75, speed: 5.0, pref: 7, maxRange: 22, dmg: 6, burst: 5, rpm: 800, acc: .075, cool: [.8, 1.6], react: .45, score: 120, sc: .96 },
    heavy: { name: '重裝機槍兵', cls: 'soldier', hp: 280, speed: 2.3, pref: 15, maxRange: 50, dmg: 7, burst: 9, rpm: 620, acc: .06, cool: [1.8, 3], react: .9, score: 250, sc: 1.18 },
    marks: { name: '狙擊手', cls: 'soldier', hp: 85, speed: 2.9, pref: 34, maxRange: 70, dmg: 34, burst: 1, rpm: 60, acc: .008, cool: [2.5, 4], react: 1, score: 200, sc: 1, tele: 1.25 },
    at: { name: '反戰車兵', cls: 'soldier', hp: 100, speed: 3.4, pref: 20, maxRange: 55, dmg: 8, burst: 3, rpm: 520, acc: .042, cool: [1.1, 2.3], react: .7, score: 120, sc: 1 },
    aa: { name: '防空兵', cls: 'soldier', hp: 100, speed: 3.4, pref: 20, maxRange: 55, dmg: 8, burst: 3, rpm: 520, acc: .042, cool: [1.1, 2.3], react: .7, score: 120, sc: 1 },
    /* power-armour soldier: an energy shield (shield points, back after shDelay s without damage at shRate per s) over armour that lets
       through armor x the damage of bullets (explosives and fire get through whole); bw widens its torso hit box for the pauldrons */
    super: { name: '動力裝甲兵', cls: 'soldier', hp: 380, speed: 4.1, pref: 16, maxRange: 60, dmg: 10, burst: 8, rpm: 900, acc: .045, cool: [1, 1.8], react: .5, score: 700, sc: 1.12,
      armor: .65, shield: 220, shDelay: 3.5, shRate: 70, bw: 1.4 },
    dog: { name: '機器狗', cls: 'dog', hp: 150, speed: 6.4, pref: 9, maxRange: 32, dmg: 5, burst: 5, rpm: 750, acc: .06, cool: [.9, 1.8], react: .35, score: 150, sc: 1, robot: 1, hw: .42, y0: .15, y1: .95, aimY: .6, eyeY: .78 },
    drone: { name: '無人機', cls: 'drone', hp: 55, speed: 7.5, pref: 15, maxRange: 42, dmg: 4, burst: 4, rpm: 600, acc: .05, cool: [1.2, 2.2], react: .5, score: 150, sc: 1, robot: 1, alt: 8, air: 1, hw: .48, y0: -.22, y1: .22 },
    ugv: { name: '無人戰車', cls: 'ugv', hp: 900, speed: 2.6, pref: 24, maxRange: 60, dmg: 9, burst: 10, rpm: 620, acc: .05, cool: [1.6, 2.6], react: .8, score: 500, sc: 1, robot: 1, armor: .3,
      veh: 1, rad: .95, hw: 1.15, y1: 1.55, aimY: .8, eyeY: 1.25, tturn: 2.2, tracked: 1, vrev: 1.5, accel: 2, brake: 4, grip: 10, turn: 1.2 },
    /* crewed vehicles of the three-phase assault. main = the heavy weapon fired on a timer beside the machine gun bursts.
       Driving: speed / vrev top speeds (m/s), accel / brake (m/s²), grip = how fast sideways slip dies, turn = pivot rate (tracked),
       wb + steer = wheelbase and steering lock (wheeled), sus* = suspension spring, damping and how far the hull pitches and rolls. */
    tank: { name: '主力戰車', cls: 'tank', hp: 3200, speed: 11, vrev: 4.5, accel: 2.4, brake: 6.5, grip: 10, turn: .72, tracked: 1, susK: 28, susD: 7, susP: .022, susR: .013, gunRate: .42,
      pref: 60, maxRange: 135, dmg: 7, burst: 8, rpm: 650, acc: .045, cool: [1.2, 2.2], react: .8, score: 800, sc: 1, robot: 1, armor: .06,
      veh: 1, rad: 1.9, crad: 1.75, half: 2.3, hw: 2.1, y1: 2.5, aimY: 1.3, eyeY: 2.3, tturn: .95, main: { kind: 'shell', cd: [4.5, 6.5], min: 10, max: 170 }, tix: 4, respawn: 40 },
    ifv: { name: '輪式戰車', cls: 'ifv', hp: 1900, speed: 16, vrev: 5, accel: 4.2, brake: 8, grip: 5.5, wb: 3.6, steer: .5, susK: 20, susD: 4.5, susP: .03, susR: .024, gunRate: .9,
      pref: 45, maxRange: 115, dmg: 15, burst: 5, rpm: 300, acc: .032, cool: [1.4, 2.4], react: .7, score: 600, sc: 1, robot: 1, armor: .2,
      veh: 1, rad: 1.6, crad: 1.42, half: 1.9, hw: 1.8, y1: 2.6, aimY: 1.4, eyeY: 2.4, tturn: 1.6, exr: 2.4, main: { kind: 'atgm', cd: [9, 13], min: 14, max: 150, vs: 'veh' }, tix: 3, respawn: 32 },
    /* 8x8 air defence after the Stryker M-SHORAD: a 30 mm chain gun with proximity fuzes (flak: a near miss on an aircraft still hurts it) and radar-guided missiles. It leaves armour alone. */
    spaa: { name: '防空輪車', cls: 'spaa', hp: 1700, speed: 15.5, vrev: 5, accel: 4, brake: 8, grip: 5.5, wb: 3.8, steer: .48, susK: 20, susD: 4.5, susP: .03, susR: .024, gunRate: 1.5,
      pref: 55, maxRange: 165, dmg: 12, burst: 10, rpm: 550, acc: .03, cool: [1.1, 1.9], react: .55, score: 600, sc: 1, robot: 1, armor: .22, flak: 1,
      veh: 1, rad: 1.6, crad: 1.42, half: 2.0, hw: 1.8, y1: 2.8, aimY: 1.4, eyeY: 2.7, tturn: 2.2, exr: 1.8, main: { kind: 'sam', cd: [6, 9], min: 18, max: 185, vs: 'air' }, tix: 3, respawn: 34 },
    heli: { name: '攻擊直升機', cls: 'heli', hp: 1400, speed: 28, pref: 44, maxRange: 140, dmg: 9, burst: 8, rpm: 700, acc: .045, cool: [1.4, 2.4], react: .7, score: 800, sc: 1, robot: 1, armor: .25,
      air: 1, alt: 26, ceil: 80, dragL: .05, dragQ: .0018, rad: 2.2, hw: 2.2, y0: -1.5, y1: 1.5, main: { kind: 'pod', cd: [5, 8], min: 20, max: 150, n: 2 }, tix: 4, respawn: 45 }
  };
  const laserGeo = new THREE.BoxGeometry(1, 1, 1); laserGeo.translate(0, 0, .5);
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: .75, fog: false, blending: THREE.AdditiveBlending, depthWrite: false });
  const markMat = new THREE.SpriteMaterial({ map: G.tex.soft, color: 0x4ab4ff, transparent: true, depthWrite: false, fog: false, opacity: .9 });
  const PT = { isPlayer: true };            // stands for the player in a unit's target slot
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
  const teamAlive = t => { let n = 0; for (const u of units) if (!u.dead && u.team === t) n++; return n; };

  function spawnUnit(key, team, x, z) {
    const T = UT[key], cls = T.cls, fair = M.id === 'assault';
    const tube = key === 'at' || key === 'aa' ? key : null, look = team === 0 ? (key === 'heavy' ? 'allyH' : 'ally') : (tube ? 'rifle' : key);
    const m = cls === 'soldier' ? (key === 'super' ? G.buildSuper(team) : G.buildSoldier(look, tube)) : cls === 'dog' ? G.buildDog(team) : cls === 'drone' ? G.buildDrone(team) : cls === 'tank' ? G.buildTank(team) : cls === 'ifv' ? G.buildIFV(team) : cls === 'spaa' ? G.buildSPAA(team) : cls === 'heli' ? G.buildHeli(team) : G.buildUGV(team);
    const gy0 = groundY(x, z); m.root.scale.setScalar(T.sc); m.root.position.set(x, T.air ? gy0 + T.alt : gy0, z); scene.add(m.root);
    const u = { key, T, team, m, root: m.root, pos: m.root.position, yaw: Math.atan2(-(0 - x), -(0 - z)), tyaw: 0, hp: T.hp * (team === 0 && !fair ? 1.5 : 1), target: null, tgtT: Math.random() * .3, aim: 0, burst: 0, shotT: 0, cool: G.rand(.2, 1),
      react: T.react * G.rand(.8, 1.3), strafe: 0, strafeT: 0, walk: Math.random() * 6, idle: Math.random() * 9, vx: 0, vz: 0, vy: 0, crouch: 0, crouchT: 0, wantCrouch: 0, dashT: 0, dashX: 0, dashZ: 0,
      dead: false, deadT: 0, deathKind: 0, fall: 1, crashed: false, tele: 0, laser: null, flinch: 0, recoil: 0, burn: 0, orbit: Math.random() * 6.28, mark: null, slot: -1, nades: 0, smokes: 0, rockets: 0, sams: 0, itemCd: G.rand(2, 6), thinkT: Math.random() * 2, pursueT: 0, retreat: false, lastHurt: -99, maxHp: 0, ff: null,
      zone: null, gr: G.rand(2, 8.5), landT: 0, stuckT: 0, pcd: 0, pcd2: 0, goal: { player: true, f: null, x: 0, z: 0, r: 0 }, gy: gy0, tp: 0, tr: 0 };
    u.tyaw = u.yaw; u.maxHp = u.hp; u.shield = T.shield || 0; u.shA = 0;
    u.pit = u.rol = u.yawV = u.sp = u.spv = u.sr = u.srv = u.gp = u.gpT = u.brec = u.roll = u.bump = u.vfNow = u.vfLast = u.accF = u.str = 0; u.dashS = 1; u.hst = 'run'; u.hT = 0; u.brk = 1;
    u.rpm = cls === 'heli' ? .2 : 1; u.flares = cls === 'heli' ? 4 : 0; u.hf = cls === 'heli' ? 8 : 0; u.rk = cls === 'heli' ? 76 : 0; u.vsmoke = T.veh && T.rad > 1.2 ? 2 : 0; u.flareT = 0; u.smokeT = 0; u.flank = null; u.flankSide = 0;
    if (fair && team === 1) u.react *= DIFF[mission.diff].react;
    if (cls === 'soldier' && (team === 0 || fair)) { u.nades = 2; u.smokes = 1; if (key === 'at') u.rockets = 4; if (key === 'aa') { u.sams = 3; u.nades = 1; } }
    if (key === 'super') u.nades = 3;
    if (T.tele) { u.laser = new THREE.Mesh(laserGeo, laserMat); u.laser.visible = false; scene.add(u.laser); }
    if (team === 0) { const s = new THREE.Sprite(markMat), big = T.rad > 1; s.scale.set(big ? .6 : .26, big ? .6 : .26, 1); s.position.y = cls === 'soldier' ? 2.2 : cls === 'dog' ? 1.25 : cls === 'drone' ? .55 : cls === 'heli' ? 2.8 : cls === 'tank' ? 3.5 : cls === 'ifv' ? 3.4 : cls === 'spaa' ? 3.8 : 2; m.root.add(s); u.mark = s; }
    u.sh = []; u.shOn = true; m.root.traverse(o => { if (o.castShadow) u.sh.push(o); });
    units.push(u); return u;
  }
  function clearUnits() { for (const u of units) { scene.remove(u.root); if (u.laser) scene.remove(u.laser); } units.length = 0; }
  const groundY = (x, z) => G.terrain.on ? G.hAt(x, z) : 0;
  const uAimY = u => { const T = u.T; return T.cls === 'soldier' ? u.gy + (1.15 - u.crouch * .4) * T.sc : T.air ? u.pos.y : u.gy + T.aimY; };
  const uEyeY = u => { const T = u.T; return T.cls === 'soldier' ? u.gy + (1.55 - u.crouch * .45) * T.sc : T.air ? u.pos.y - (T.cls === 'heli' ? 1 : .1) : u.gy + T.eyeY; };
  const aloft = u => !!u.T.air && u.pos.y - G.groundAt(u.pos.x, u.pos.z, u.pos.y) > 5;          // airborne: heat seekers and radar can lock it
  const uY0 = u => u.T.air ? u.pos.y + u.T.y0 : u.gy + (u.T.y0 || 0);          // hit box, a square of half-width T.hw
  const uY1 = u => u.T.air ? u.pos.y + u.T.y1 : u.gy + (u.T.cls === 'soldier' ? (1.85 - u.crouch * .5) * u.T.sc : u.T.y1);
  function smokeBlocked(ax, ay, az, bx, by, bz) {
    for (const s of smokes) {
      if (s.r < 1.2) continue;
      const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz || 1, t = G.clamp(((s.x - ax) * dx + (s.y - ay) * dy + (s.z - az) * dz) / l2, 0, 1);
      const px = ax + dx * t - s.x, py = ay + dy * t - s.y, pz = az + dz * t - s.z; if (px * px + py * py + pz * pz < s.r * s.r) return true;
    }
    return false;
  }
  function canSee(ox, oy, oz, tx, ty, tz) {
    const dx = tx - ox, dy = ty - oy, dz = tz - oz, d = Math.hypot(dx, dy, dz); if (d < .3) return true;
    if (G.rayWorld(ox, oy, oz, dx / d, dy / d, dz / d, d - .1)) return false;
    return !smokeBlocked(ox, oy, oz, tx, ty, tz);
  }
  function acquire(u) {
    const T = u.T, R = T.maxRange * 1.2, ey = uEyeY(u), anti = u.rockets > 0 || T.veh || T.cls === 'heli'; let best = null, bd = R;
    if (u.team === 1 && P.alive && !P.veh) { const d = Math.hypot(P.hx - u.pos.x, P.hz - u.pos.z) * (M.id === 'assault' ? DIFF[mission.diff].focus : 1); if (d < bd && canSee(u.pos.x, ey, u.pos.z, P.hx, P.pos.y + P.eye, P.hz)) { bd = d; best = PT; } }
    for (const o of units) {
      if (o.dead || o.team === u.team) continue;
      let d = Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z); if (d >= R) continue;
      // rifles do not waste time on heavy armour or gunships while softer targets are around; armour hunts armour
      if (o.T.armor < .25 && !anti) continue;          // a rifle cannot hurt heavy armour: do not stop and trade shots with a tank, keep moving
      if (T.flak) { if (aloft(o)) d *= .3; else if (o.T.armor < .25) continue; }          // air defence: aircraft first, never armour
      else if (o.T.armor < .25) d *= .6; else if (o.T.cls === 'heli') d *= anti || u.sams > 0 ? .8 : 2.5;
      if (o === P.veh && u.team === 1 && M.id === 'assault') d *= DIFF[mission.diff].focus;          // the enemy hunts the vehicle you are in
      if (d >= bd) continue;
      if (canSee(u.pos.x, ey, u.pos.z, o.pos.x, uAimY(o), o.pos.z)) { bd = d; best = o; }
    }
    // missile carriers look further: anti-tank for vehicles, anti-air for aircraft
    if (u.rockets > 0 || u.sams > 0) {
      let bv = null, bvd = 1e9;
      for (const o of units) {
        if (o.dead || o.team === u.team) continue; const air = aloft(o), veh = o.T.veh; if (!(u.sams > 0 && air) && !(u.rockets > 0 && veh)) continue;
        const d = Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z) * (o.T.cls === 'drone' ? 2 : 1); if (d >= bvd || d > (air ? 135 : 100)) continue;
        if (canSee(u.pos.x, ey, u.pos.z, o.pos.x, uAimY(o), o.pos.z)) { bvd = d; bv = o; }
      }
      if (bv && (bv.T.cls !== 'drone' || !best)) best = bv;
      if (bv && bv === P.veh) best = bv;
    }
    u.target = best;
  }
  const aim = { x: 0, y: 0, z: 0 }, muz = { x: 0, y: 0, z: 0 };
  function aimPoint() {       // where hostile guns point at you: the body, or the exposed head while leaning
    if (Math.abs(P.leanOff) > .12) { aim.x = P.hx; aim.y = P.pos.y + P.eye - .18; aim.z = P.hz; }
    else { aim.x = P.pos.x; aim.y = P.pos.y + BODY_H[P.stance] * .62; aim.z = P.pos.z; }
    return aim;
  }
  function umuzzle(u) {
    const c = u.T.cls, s = u.T.sc, yw = u.T.veh ? u.tyaw : u.yaw, sy = Math.sin(yw), cy = Math.cos(yw), pv = u.m.pivot || 2, gl = u.m.gun ? u.m.mz - pv : 0, f = (u.m.gun ? pv + gl * Math.cos(u.gp) : u.m.mz) * s, r = c === 'soldier' ? .07 * s : 0;
    muz.x = u.pos.x - sy * f + cy * r; muz.z = u.pos.z - cy * f - sy * r;
    muz.y = c === 'soldier' ? u.gy + (1.335 - u.crouch * .4) * s : c === 'dog' ? u.gy + .8 : c === 'drone' ? u.pos.y - .1 : c === 'heli' ? u.pos.y + u.m.my : u.gy + (u.m.my || 1.12) + (u.m.gun ? Math.sin(u.gp) * gl : 0);
    return muz;
  }
  function unitFire(u, tg, tx, ty, tz) {
    const T = u.T, m = umuzzle(u), pb = T.veh && Math.hypot(tx - u.pos.x, tz - u.pos.z) < (u.m.mz || 0) + 2, ox = pb ? u.pos.x : m.x, oy = m.y, oz = pb ? u.pos.z : m.z;          // point blank: the coaxial gun fires from the turret, not from past the target
    let dx = tx - ox, dy = ty - oy, dz = tz - oz; const d = Math.hypot(dx, dy, dz) || 1; dx /= d; dy /= d; dz /= d;
    const tv = tg === PT ? P.speed : Math.hypot(tg.vx, tg.vz), acc = (T.flak && tg !== PT && tg.T.air ? .6 : 1) * T.acc * (1 + Math.min(1, tv / 6) * .9) * (tg === PT && M.id === 'survival' && W.n <= 2 ? 1.35 : 1) * (M.id === 'assault' && u.team === 1 ? DIFF[mission.diff].acc : 1);
    dx += gauss() * acc; dy += gauss() * acc * .7; dz += gauss() * acc; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    const wh = G.rayWorld(ox, oy, oz, dx, dy, dz, d + 30); let t = wh ? wh.t : d + 30, tp = -1;
    if (tg === PT) {
      const h = BODY_H[P.stance], hw = P.stance === 2 ? .45 : .32;
      tp = G.rayBox(ox, oy, oz, dx, dy, dz, P.pos.x - hw, P.pos.x + hw, P.pos.y, P.pos.y + h, P.pos.z - hw, P.pos.z + hw);
      if (Math.abs(P.leanOff) > .12) { const ey = P.pos.y + P.eye, t2 = G.rayBox(ox, oy, oz, dx, dy, dz, P.hx - .2, P.hx + .2, ey - .5, ey + .14, P.hz - .2, P.hz + .2); if (t2 >= 0 && (tp < 0 || t2 < tp)) tp = t2; }
      if (tp >= 0 && tp < t) { t = tp; hurtPlayer(T.dmg * (M.id === 'survival' ? 1 + Math.max(0, W.n - 3) * .06 : M.id === 'assault' ? DIFF[mission.diff].pdmg : 1), u.pos.x, u.pos.z); }
    } else {
      const fl = T.flak && tg.T.air, hw = (tg.T.hw || .3) + (fl ? 2.4 : 0);          // proximity fuze: the box grows by the burst radius
      tp = G.rayBox(ox, oy, oz, dx, dy, dz, tg.pos.x - hw, tg.pos.x + hw, uY0(tg) - (fl ? 2 : 0), uY1(tg) + (fl ? 2 : 0), tg.pos.z - hw, tg.pos.z + hw);
      if (tp >= 0 && tp < t && fl) G.fx.spawn({ x: ox + dx * tp, y: oy + dy * tp, z: oz + dz * tp, life: 1.1, s0: .9, s1: 2.8, a: .6, color: 0x2a2622, drag: 1 });
      if (tp >= 0 && tp < t) { t = tp; u.lastHitT = clock; damageUnit(tg, T.dmg * (fl ? 3 : 1) * (M.id === 'assault' ? (u.team === 1 ? DIFF[mission.diff].aiE : DIFF[mission.diff].aiF) : (u.team === 0 ? 1.25 : 1) * (tg.team === 0 ? .6 : 1)), false, dx, dz, false, false); }
    }
    if (T.exr) blast(ox + dx * t, oy + dy * t, oz + dz * t, T.exr, T.dmg * 1.4, u.team, false);
    if (!(tp >= 0 && tp === t) && wh && Math.random() < .4) G.fx.spawn({ x: ox + dx * t + wh.nx * .05, y: oy + dy * t + wh.ny * .05, z: oz + dz * t + wh.nz * .05, vx: wh.nx, vy: wh.ny + .4, vz: wh.nz, life: .5, s0: .14, s1: .8, a: .45, color: MATCOL[wh.mat] || 0x9a9080, drag: 2 });
    G.fx.tracer(ox, oy, oz, dx, dy, dz, t, u.team ? 0xffb070 : 0xa8e0ff);
    G.fx.spawn({ kind: 'add', x: ox, y: oy, z: oz, life: .06, s0: .6, s1: .25, a: 1, color: 0xffc880 });
    const pd = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z); if (pd < 80) G.audio.eshot(pd * (u.team ? 1 : 1.6), Math.sin(relAngle(u.pos.x, u.pos.z)));
    u.recoil = 1;
  }
  function boomFx(x, y, z, s) {
    for (let i = 0; i < 4; i++) G.fx.spawn({ kind: 'add', x, y, z, vx: G.rand(-2, 2), vy: G.rand(.5, 3), vz: G.rand(-2, 2), life: G.rand(.2, .4), s0: s * G.rand(1.2, 2), s1: .3, a: 1, color: 0xffb060 });
    for (let i = 0; i < 5; i++) G.fx.spawn({ x, y, z, vx: G.rand(-1.5, 1.5), vy: G.rand(1, 3), vz: G.rand(-1.5, 1.5), life: G.rand(1.2, 2.4), s0: s, s1: s * 4, a: .55, color: 0x2e2a26, drag: 1, fin: .05 });
    G.fx.light(1, x, y + .5, z, 4, .2, 0xffa050); G.audio.boom(Math.hypot(x - P.pos.x, z - P.pos.z) * 2.5 + 20, Math.sin(relAngle(x, z)));
  }
  /* Returns true when the hit kills. byPlayer credits the kill; explosive ignores armour. */
  function damageUnit(u, dmg, head, fx, fz, byPlayer, explosive) {
    if (u.dead) return false;
    if (u.shield > 0) {          // the energy shield takes the hit first, whatever it is
      const a = Math.min(u.shield, dmg); u.shield -= a; dmg -= a; u.shA = 1; u.lastHurt = clock;
      const near = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z) < 60;
      if (u.shield <= 0) { u.shield = 0; if (near) G.audio.shield(true); for (let i = 0; i < 10; i++) G.fx.spawn({ kind: 'add', x: u.pos.x, y: uAimY(u), z: u.pos.z, vx: G.rand(-3, 3), vy: G.rand(-1, 3), vz: G.rand(-3, 3), life: .3, s0: .25, s1: .04, a: 1, color: u.team ? 0xff8a5a : 0x8ae0ff }); }
      else if (near && byPlayer) G.audio.shield(false);
      if (dmg <= 0) { u.aim = Math.max(u.aim, u.react); return false; }
    }
    if (u.T.armor && !explosive) dmg *= u.T.armor;
    if (M.id === 'assault' && M.sp[u.team] && Math.hypot(u.pos.x - M.sp[u.team].x, u.pos.z - M.sp[u.team].z) < 24 && !(u.T.air && u.pos.y > 8)) dmg *= .35;          // spawn protection
    u.hp -= dmg; u.flinch = .18; u.aim = Math.max(u.aim, u.react); u.lastHurt = clock;
    if (u === P.veh) { P.shake = Math.min(1, P.shake + .12); hurtFlash = Math.max(hurtFlash, .3); }
    if (u.T.robot) { if (Math.random() < .5) G.fx.spawn({ kind: 'add', x: u.pos.x, y: uAimY(u), z: u.pos.z, vx: G.rand(-2, 2), vy: G.rand(0, 2), vz: G.rand(-2, 2), life: .15, s0: .3, s1: .05, a: 1, color: 0xffe0a0 }); }
    else if (u.dashT <= 0 && Math.random() < .4) { const l = Math.hypot(fx, fz) || 1, sg = Math.random() < .5 ? 1 : -1; u.dashX = -fz / l * sg; u.dashZ = fx / l * sg; u.dashT = G.rand(.35, .6); }
    if (u.hp > 0) return false;
    u.dead = true; u.deadT = 0; u.target = null; if (u.laser) { scene.remove(u.laser); u.laser = null; } if (u.mark) u.mark.visible = false;
    u.fall = (-Math.sin(u.yaw) * fx - Math.cos(u.yaw) * fz) <= 0 ? 1 : -1; u.deathKind = Math.floor(Math.random() * 3); u.vy = 0;
    if (u.T.robot && !u.T.air) boomFx(u.pos.x, uAimY(u), u.pos.z, u.T.cls === 'tank' ? 2.6 : u.T.veh ? 1.7 : .7);
    else if (u.T.shield) { boomFx(u.pos.x, uAimY(u) + .3, u.pos.z, .45); if (u.m.shield) u.m.shield.visible = false; }          // the power unit on its back bursts
    if (u === P.veh) exitVeh(true);
    if (M.id === 'assault' && !M.over && u.team === M.att) M.tix -= u.T.tix || 1;
    if (byPlayer && u.team === 1) {
      stats.kills++; if (head) stats.hs++;
      const pts = u.T.score + (head ? 50 : 0); score += pts; feed(pts, (head ? '爆頭 · ' : u.T.robot ? '擊毀 · ' : '擊殺 · ') + u.T.name, head); G.audio.kill(); hitMark(true);
    }
    hudMode(); return true;
  }
  function hitEnemy(e, dmg, head, fx, fz) { return damageUnit(e, dmg, head, fx, fz, true, false); }

  function updateDead(u, dt) {          // returns true once the body can be removed
    u.deadT += dt; const k = Math.min(1, u.deadT * 3.2), e2 = k * k * (3 - 2 * k), m = u.m, s = u.T.sc, cls = u.T.cls;
    if (cls === 'soldier') {
      if (u.deathKind === 0) { u.root.rotation.x = u.fall * e2 * 1.5; u.root.position.y = u.gy + e2 * .14 * s; }
      else if (u.deathKind === 1) {       // knees buckle, then the body pitches forward
        const c = Math.min(1, u.deadT * 4), p = G.clamp((u.deadT - .22) * 3, 0, 1), pe = p * p * (3 - 2 * p);
        m.hipL.rotation.x = m.hipR.rotation.x = c; m.kneeL.rotation.x = m.kneeR.rotation.x = -1.9 * c;
        u.root.rotation.x = -pe * 1.3; u.root.position.y = u.gy + (-.386 * c + .22 * pe) * s;
      } else { u.root.rotation.z = u.fall * e2 * 1.5; u.root.position.y = u.gy + e2 * .2 * s; m.hipL.rotation.x = .5 * e2; m.kneeL.rotation.x = -.8 * e2; }
      const lk = Math.min(1, dt * 6); m.arms.rotation.x += (1.0 - m.arms.rotation.x) * lk; m.head.rotation.x += (.45 - m.head.rotation.x) * lk; m.upper.rotation.z += (u.fall * .25 - m.upper.rotation.z) * lk;
      if (u.deadT > 7) u.root.position.y = u.gy - (u.deadT - 7) * .4;
      return u.deadT > 9;
    }
    if (cls === 'dog') { m.body.position.y = .58 - e2 * .36; u.root.rotation.z = u.fall * e2 * .5; for (const L of m.legs) { L.up.rotation.x = -1.3 * e2 - .5; L.low.rotation.x = 1 + 1.2 * e2; } if (Math.random() < dt * 4) G.fx.spawn({ x: u.pos.x, y: u.gy + .4, z: u.pos.z, vy: 1.4, life: 1.6, s0: .4, s1: 1.6, a: .45, color: 0x2a2826 }); return u.deadT > 7; }
    if (u.T.air) {
      const hel = cls === 'heli', gy = (u.crashed ? 0 : G.groundAt(u.pos.x, u.pos.z, u.pos.y)) + (hel ? 1.3 : .18);
      if (!u.crashed) {
        u.vy -= (hel ? 8 : 14) * dt; u.pos.y += u.vy * dt; u.pos.x += u.vx * dt; u.pos.z += u.vz * dt; u.root.rotation.y += dt * (hel ? 2.4 : 0); u.root.rotation.z += dt * (hel ? .25 : 6); u.root.rotation.x += dt * (hel ? .12 : 3.5);
        if (hel) { m.rotors[0].rotation.y += dt * 9; if (Math.random() < dt * 20) G.fx.spawn({ x: u.pos.x, y: u.pos.y + .6, z: u.pos.z, vy: 1.5, life: 2.4, s0: 1.2, s1: 4.5, a: .55, color: 0x1f1c1a, fin: .1 }); }
        if (u.pos.y <= gy) { u.pos.y = gy; u.crashed = true; boomFx(u.pos.x, u.pos.y - (hel ? .3 : 0), u.pos.z, hel ? 2.8 : .7); if (hel) { G.fx.scorch(u.pos.x, u.pos.z, 4); u.root.rotation.x = 0; u.root.rotation.z = .3; P.shake = Math.min(1.4, P.shake + G.clamp(1.3 - Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z) / 30, 0, 1)); } }
      } else if (hel) {
        if (Math.random() < dt * 6) G.fx.spawn({ x: u.pos.x + G.rand(-.8, .8), y: u.pos.y + .3, z: u.pos.z + G.rand(-.8, .8), vx: .6, vy: G.rand(1.5, 2.5), vz: .3, life: 3, s0: 1.2, s1: 4.5, a: .5, color: 0x1f1c1a, fin: .1 });
        if (Math.random() < dt * 5) G.fx.spawn({ kind: 'add', x: u.pos.x + G.rand(-.8, .8), y: u.pos.y - .1, z: u.pos.z + G.rand(-.8, .8), vy: G.rand(1, 2), life: .6, s0: 1, s1: .2, a: .9, color: 0xff8a30 });
      }
      return u.crashed && u.deadT > (hel ? 16 : 5);
    }
    const big = u.T.rad > 1.2, sy = u.gy + u.T.aimY + .5;
    if (cls === 'tank') {          // ammunition cook-off throws the turret
      const t = Math.min(u.deadT, 1.22); m.turret.position.y = 1.5 + Math.max(0, 6 * t - 4.9 * t * t); m.turret.position.x = t * .7; m.turret.rotation.x = .18 * Math.min(1, u.deadT); m.turret.rotation.z = .3 * Math.min(1, u.deadT);
      if (m.hull) { m.hull.rotation.x += (.04 - m.hull.rotation.x) * Math.min(1, dt * 3); m.hull.position.y += (-.12 - m.hull.position.y) * Math.min(1, dt * 2); }
    } else { m.turret.rotation.x = (big ? .06 : .22) * e2; m.turret.rotation.z = (big ? .05 : .12) * e2; if (m.hull) m.hull.rotation.z += (.06 - m.hull.rotation.z) * Math.min(1, dt * 3); }
    if (Math.random() < dt * 7) G.fx.spawn({ x: u.pos.x + G.rand(-.4, .4), y: sy, z: u.pos.z + G.rand(-.4, .4), vx: .6, vy: G.rand(1.5, 2.5), vz: .3, life: 3, s0: big ? 1.5 : 1, s1: big ? 5.5 : 4, a: .5, color: 0x1f1c1a, fin: .1 });
    if (Math.random() < dt * 6) G.fx.spawn({ kind: 'add', x: u.pos.x + G.rand(-.5, .5), y: sy - .2, z: u.pos.z + G.rand(-.5, .5), vy: G.rand(1, 2), life: .6, s0: big ? 1.3 : .9, s1: .2, a: .9, color: 0xff8a30 });
    return u.deadT > (big ? 20 : 14);
  }
  function animSoldier(u, dt, engaged, dist, ty) {
    const m = u.m, T = u.T, spd = Math.hypot(u.vx, u.vz), amp = Math.min(1.15, spd / 3.4), sy = Math.sin(u.yaw), cy = Math.cos(u.yaw);
    const fw = spd > .08 ? (-u.vx * sy - u.vz * cy) / spd : 1, sd = spd > .08 ? (u.vx * cy - u.vz * sy) / spd : 0, dirS = fw < -.2 ? -1 : 1;
    u.walk += spd * dt * 2.5 * dirS; u.idle += dt;
    const sn = Math.sin(u.walk), cs = Math.cos(u.walk), c = u.crouch, lk = Math.min(1, dt * 14), stride = .68 * amp * Math.max(.35, Math.abs(fw));
    /* combat stance: knees bent and weight forward (half-crouched) while fighting or walking, nearly upright only at a full run */
    u.stT = (u.stT || 0) + ((engaged ? 1 : amp > .85 ? .15 : .7) * (1 - c) - (u.stT || 0)) * Math.min(1, dt * 5);
    const bend = .3 * u.stT;
    m.hipL.rotation.x += (sn * stride + c + bend - m.hipL.rotation.x) * lk; m.hipR.rotation.x += (-sn * stride + c + bend - m.hipR.rotation.x) * lk;
    m.hipL.rotation.z = -sd * sn * .26 * amp; m.hipR.rotation.z = sd * sn * .26 * amp;
    m.kneeL.rotation.x += (-Math.max(0, cs) * .95 * amp - c * 1.9 - bend * 2 - m.kneeL.rotation.x) * lk; m.kneeR.rotation.x += (-Math.max(0, -cs) * .95 * amp - c * 1.9 - bend * 2 - m.kneeR.rotation.x) * lk;
    u.root.position.y = u.gy + (Math.abs(cs) * .04 * amp - c * .386 - .9 * (1 - Math.cos(bend))) * T.sc;
    const running = amp > .85 && !engaged, uk = Math.min(1, dt * 9);
    const lean = -(.05 + .13 * amp) * fw - c * .2 - bend * .35 + (u.flinch > 0 ? .28 * u.flinch / .18 : 0);
    m.upper.rotation.x += (lean - m.upper.rotation.x) * uk; m.upper.rotation.z = sn * .045 * amp + Math.sin(u.idle * 1.4) * .012; m.upper.rotation.y += (-sd * .3 * amp - m.upper.rotation.y) * uk;
    let ap = engaged ? G.clamp(Math.atan2(ty - u.gy - (1.46 - c * .386) * T.sc, dist), -.8, .9) - m.upper.rotation.x : (running ? -.85 : -.42) + sn * .07 * amp + Math.sin(u.idle * .9) * .03;
    m.arms.rotation.x += (ap + u.recoil * .08 - m.arms.rotation.x) * Math.min(1, dt * 10); m.arms.rotation.z = running ? sn * .06 : 0;
    m.head.rotation.y += ((engaged ? 0 : Math.sin(u.idle * .7) * .6 * (1 - Math.min(1, amp))) - m.head.rotation.y) * Math.min(1, dt * 4);
    m.head.rotation.x += ((engaged ? G.clamp(ap * .4, -.3, .3) : .04) - m.head.rotation.x) * uk;
    u.root.rotation.x = 0; u.root.rotation.z = 0;
  }
  const dirTmp = { x: 0, z: 0 };
  /* keep ground units apart; a vehicle shoves people aside, and runs down enemy infantry when it is moving */
  function separate(u, n) {
    const ra = u.T.rad || .45, vu = !!u.T.veh, spd = vu ? Math.hypot(u.vx, u.vz) : 0;
    for (let j = 0; j < n; j++) {
      const o = units[j]; if (o === u || o.dead || o.T.air) continue;
      const sx = u.pos.x - o.pos.x, sz = u.pos.z - o.pos.z, d2 = sx * sx + sz * sz, mn = ra + (o.T.rad || .45);
      if (d2 < mn * mn && d2 > 1e-6) {
        if (vu && !o.T.veh && spd > 3 && o.team !== u.team) { damageUnit(o, 600, false, sx, sz, u === P.veh, true); continue; }
        const d = Math.sqrt(d2), kq = (mn - d) / d, wu = vu === !!o.T.veh ? .5 : vu ? 0 : 1; u.pos.x += sx * kq * wu; u.pos.z += sz * kq * wu; o.pos.x -= sx * kq * (1 - wu); o.pos.z -= sz * kq * (1 - wu);
      }
    }
    if (!vu && u.team === 0 && P.alive && !P.veh) { const sx = u.pos.x - P.pos.x, sz = u.pos.z - P.pos.z, d2 = sx * sx + sz * sz; if (d2 < .8 && d2 > 1e-6) { const d = Math.sqrt(d2), kq = (.9 - d) / d; u.pos.x += sx * kq; u.pos.z += sz * kq; } }
  }

  /* a long hull is three circles (nose, middle, tail) against the walls, so the front does not sink into things */
  const vc = new THREE.Vector3();
  /* Ground vehicles flatten breakable props in their way. Light props (crates, drums, tyres, wire, tents, hedges) go at walking pace; medium
     ones (sandbags, concrete barriers, cars, trees, posts, watchtowers) at 2.5 m/s in a tank or 5 m/s in a wheeled vehicle; the walls of
     single-storey buildings and lorries only at 4.5 m/s in a tank or 8 m/s in a wheeled vehicle. Anything lower than the hull (a sandbag row,
     a tyre stack, wire) is driven over and crushed even at a crawl. Each costs the vehicle some speed. */
  const CRUSH = { 1: [1.2, 1.2, .92], 2: [2.5, 5, .8], 3: [4.5, 8, .6] };
  let navDirty = false;
  function crushProps(u) {
    if (!world.smash) return;
    const T = u.T, L = T.half || 0, r = (L ? T.crad || T.rad : T.rad) + .25, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), spd = Math.hypot(u.vx, u.vz), heavy = T.cls === 'tank', low = heavy ? .8 : .6;
    if (spd < .6) return;
    const near = G.queryColliders(u.pos.x, u.pos.z, L + r + 1), hits = [];
    for (let i = 0; i < near.length; i++) {
      const c = near[i], rec = c.brk; if (!rec || rec.done || c.y0 - rec.y0 > 1.7 || hits.indexOf(rec) >= 0) continue;
      for (const o of L ? [L, 0, -L] : [0]) {
        const px = u.pos.x + fx * o - c.x, pz = u.pos.z + fz * o - c.z; if (px * px + pz * pz > (c.r + r) * (c.r + r)) continue;
        const lx = px * c.c - pz * c.s, lz = px * c.s + pz * c.c, ex = lx - G.clamp(lx, -c.hw, c.hw), ez = lz - G.clamp(lz, -c.hd, c.hd);
        if (ex * ex + ez * ez < r * r) { hits.push(rec); break; }
      }
    }
    for (const rec of hits) {
      const k = CRUSH[rec.str] || CRUSH[3], under = rec.top - rec.y0 <= low, need = under ? .6 : heavy ? k[0] : k[1];
      if (spd < need) continue; const gone = world.smash(rec); if (!gone) continue;
      const f = under ? .96 : k[2]; u.vx *= f; u.vz *= f; navDirty = true; for (const g of gone) smashFx(g, u);
    }
  }
  function smashFx(rec, u) {
    const col = MATCOL[rec.mat] || 0x9a9080, h = Math.min(rec.top - rec.y0, 2.6);
    for (let i = 0; i < rec.str * 6 + 5; i++) G.fx.spawn({ x: rec.x + G.rand(-.9, .9), y: rec.y0 + G.rand(.2, h), z: rec.z + G.rand(-.9, .9), vx: u.vx * .5 + G.rand(-3, 3), vy: G.rand(1.5, 5), vz: u.vz * .5 + G.rand(-3, 3), life: G.rand(.7, 1.4), s0: G.rand(.22, .5), s1: .14, a: 1, color: col, grav: 12, drag: .4 });
    for (let i = 0; i < rec.str * 2 + 3; i++) G.fx.spawn({ x: rec.x + G.rand(-1, 1), y: rec.y0 + .5, z: rec.z + G.rand(-1, 1), vx: G.rand(-1.5, 1.5), vy: G.rand(.5, 1.5), vz: G.rand(-1.5, 1.5), life: G.rand(1.5, 2.6), s0: 1, s1: rec.str * 1.4 + 1.5, a: .45, color: 0xa8987a, drag: 1.4 });
    const pd = Math.hypot(rec.x - P.pos.x, rec.z - P.pos.z); if (pd < 80) G.audio.shot({ lp: rec.mat === 'metal' ? 1400 : 600, dur: .25 + rec.str * .12, th: 35, g: (.5 + rec.str * .25) / (1 + pd / 12) }, false);
    if (u === P.veh) P.shake = Math.min(1, P.shake + .08 * rec.str);
  }
  /* after props are flattened the walkable map changes: rebuild the grid at most every 3 s, then refresh the shared flow fields a few per frame */
  let navRT = 0; const navQ = [];
  function refreshNav(dt) {
    navRT -= dt;
    if (navDirty && navRT <= 0) {
      navDirty = false; navRT = 3; G.nav.build(); navQ.length = 0;
      world.points.forEach((p, i) => { if (fields.pts[i]) navQ.push([fields.pts[i], p.x, p.z, false]); });
      if (fields.intel) navQ.push([fields.intel, world.intel.x, world.intel.z, false]);
      world.bases.forEach((p, i) => { if (fields.base[i]) navQ.push([fields.base[i], p.x, p.z, false]); });
      if (fields.as) world.assault.phases.forEach((ph, pi) => ph.zones.forEach((z, zi) => { const F = fields.as[pi][zi]; navQ.push([F.f, z.x, z.z, false], [F.fw, z.x, z.z, true]); }));
      for (const lp of laneCache.values()) navQ.push([lp.f, lp.x, lp.z, lp.w]);
    }
    for (let i = 0; i < 6 && navQ.length; i++) { const q = navQ.pop(); G.nav.compute(q[1], q[2], q[0], q[3]); }
  }
  function collideVeh(u) {
    crushProps(u);
    const T = u.T, L = T.half || 0, r = T.crad || T.rad, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
    if (!L) { G.collide(u.pos, T.rad, 1.7); return; }
    for (const o of [L, -L, 0]) { vc.set(u.pos.x + fx * o, 0, u.pos.z + fz * o); const x0 = vc.x, z0 = vc.z; G.collide(vc, r, 1.7); u.pos.x += vc.x - x0; u.pos.z += vc.z - z0; }
  }
  /* on a terrain map a ground vehicle sits on the ground under its hull (or a bridge deck) and pitches and rolls with it */
  function vehGround(u, dt) {
    const T = u.T, L = (T.half || 1.6) * .95, W = (T.hw || 1.4) * .8, sy = Math.sin(u.yaw), cy = Math.cos(u.yaw), y = u.pos.y + .3;
    const g = (dx, dz) => G.groundAt(u.pos.x + dx, u.pos.z + dz, y), fx = -sy * L, fz = -cy * L, rx = cy * W, rz = -sy * W;
    const hf = g(fx, fz), hb = g(-fx, -fz), hr = g(rx, rz), hl = g(-rx, -rz), hc = g(0, 0);
    u.gy = u.pos.y = Math.max(hc, (hf + hb + hr + hl) / 4);
    const k = Math.min(1, dt * 7); u.tp += (Math.atan2(hf - hb, 2 * L) - u.tp) * k; u.tr += (Math.atan2(hr - hl, 2 * W) - u.tr) * k;
    u.root.rotation.x = u.tp; u.root.rotation.z = u.tr;
  }
  /* ---- ground vehicle physics (AI and player): throttle -1..1, steer -1..1 (left positive) ---- */
  function driveVeh(u, dt, thr, str, n) {
    const T = u.T, sy = Math.sin(u.yaw), cy = Math.cos(u.yaw), lim = world.lim;
    let vf = -u.vx * sy - u.vz * cy, vs = u.vx * cy - u.vz * sy;
    const tgt = thr >= 0 ? thr * T.speed : thr * T.vrev, braking = tgt * vf < -.01 || Math.abs(tgt) < Math.abs(vf) - .3;
    const a = braking ? T.brake * (thr === 0 ? .4 : 1) : T.accel;
    vf += G.clamp(tgt - vf, -a * dt, a * dt);
    if (u.tp) vf -= 9.8 * Math.sin(u.tp) * dt * .4;          // gravity along the hull: slower up a slope, faster down it (a tank still climbs about 35°)
    vs *= Math.max(0, 1 - dt * T.grip);          // tyres and tracks kill sideways slide; the wheeled vehicle drifts a little at speed
    const wr = T.tracked ? str * T.turn * (1 - .4 * Math.min(1, Math.abs(vf) / T.speed)) * (vf < -.5 ? -1 : 1) : vf / T.wb * Math.tan(str * T.steer);
    u.yawV += (wr - u.yawV) * Math.min(1, dt * (T.tracked ? 3.5 : 6)); u.yaw += u.yawV * dt;
    const ns = Math.sin(u.yaw), nc = Math.cos(u.yaw);
    u.vx = -ns * vf + nc * vs; u.vz = -nc * vf - ns * vs;
    const px = u.pos.x, pz = u.pos.z; u.pos.x += u.vx * dt; u.pos.z += u.vz * dt;
    separate(u, n); collideVeh(u); u.pos.x = G.clamp(u.pos.x, -lim, lim); u.pos.z = G.clamp(u.pos.z, -lim, lim);
    if (G.terrain.on) { if (G.deep(u.pos.x, u.pos.z) && G.groundAt(u.pos.x, u.pos.z, u.pos.y + .3) < G.hAt(u.pos.x, u.pos.z) + .3) { u.pos.x = px; u.pos.z = pz; } vehGround(u, dt); } else u.pos.y = 0;          // a river too deep to ford stops it like a wall
    const gx = (u.pos.x - px) / dt, gz = (u.pos.z - pz) / dt, want = Math.hypot(u.vx, u.vz), got = Math.hypot(gx, gz);
    if (want > 1.5 && got < want * .75) {          // ran into something: the speed is gone, and a hard hit hurts
      const lost = want - got; u.vx = gx; u.vz = gz;
      if (lost > 5) { damageUnit(u, (lost - 5) * 25, false, 0, 0, false, true); u.spv -= lost * .03; if (u === P.veh) P.shake = Math.min(1.2, P.shake + lost * .06); }
    }
    u.vfNow = -u.vx * ns - u.vz * nc; u.accF = G.clamp((u.vfNow - u.vfLast) / dt, -12, 12); u.vfLast = u.vfNow; u.str = str;
  }
  /* suspension, wheels, tracks, gun elevation and recoil */
  function animVeh(u, dt) {
    const m = u.m, T = u.T, vf = u.vfNow, av = Math.min(1, Math.abs(vf) / 4);
    u.idle += dt;
    if (m.gun) { u.gp += G.clamp(u.gpT - u.gp, -T.gunRate * dt, T.gunRate * dt); u.gp = G.clamp(u.gp, m.gunMin, m.gunMax); const rl = u.tyaw - u.yaw; m.gun.rotation.x = u.gp - (u.tp * Math.cos(rl) - u.tr * Math.sin(rl)); u.brec = Math.max(0, u.brec - dt * 2.4); m.barrel.position.z = u.brec * .5; }
    if (m.radar) m.radar.rotation.y += dt * 2.4;
    if (!m.hull) return;
    u.bump += Math.abs(vf) * dt;
    const tp = G.clamp(u.accF * T.susP, -.08, .08) + Math.sin(u.bump * 1.9) * .007 * av, tr = G.clamp(-u.yawV * vf * T.susR, -.07, .07) + Math.sin(u.bump * 2.6 + 1) * .006 * av;
    u.spv += ((tp - u.sp) * T.susK - u.spv * T.susD) * dt; u.sp += u.spv * dt; u.srv += ((tr - u.sr) * T.susK - u.srv * T.susD) * dt; u.sr += u.srv * dt;
    m.hull.rotation.x = u.sp; m.hull.rotation.z = u.sr; m.hull.position.y = Math.abs(Math.sin(u.bump * 1.4)) * .025 * av;
    u.roll += vf * dt / m.wr; G.spinWheels(m.wheels, -u.roll, T.tracked ? 0 : G.clamp(u.str, -1, 1) * T.steer);
    if (m.tracks) { const tk = m.trackK || .5; m.tracks[0].map.offset.y -= (vf - u.yawV * 1.56) * dt * tk; m.tracks[1].map.offset.y -= (vf + u.yawV * 1.56) * dt * tk; }
    if (m.cupola) m.cupola.rotation.y = Math.sin(u.idle * .35 + u.slot) * 1.1;
    const s0 = Math.sin(u.yaw), c0 = Math.cos(u.yaw);
    if (u.accF > .8 && Math.random() < dt * 14) G.fx.spawn({ x: u.pos.x + s0 * (T.rad + 1.4), y: u.pos.y + 1.7, z: u.pos.z + c0 * (T.rad + 1.4), vx: s0 * 1.5, vy: 1.2, vz: c0 * 1.5, life: 1.6, s0: .5, s1: 2.2, a: .4, color: 0x2a2826 });
    if (av > .6 && Math.random() < dt * 10 * av) G.fx.spawn({ x: u.pos.x + s0 * T.rad + G.rand(-1, 1), y: u.pos.y + .3, z: u.pos.z + c0 * T.rad + G.rand(-1, 1), vx: s0 * 1.5, vy: .6, vz: c0 * 1.5, life: 1.5, s0: .8, s1: 3, a: .3, color: 0xa8987a, drag: 1 });
  }
  /* ---- getting unstuck: every unit watches its own progress. Trying to move for ~3 s without getting anywhere,
     it picks a nearby open spot with a clear line to it and a better path distance, goes there, then carries on. ---- */
  function detour(u, dt, trying) {
    if (u.detT > 0) { u.detT -= dt; if (Math.hypot(u.dtx - u.pos.x, u.dtz - u.pos.z) < (u.T.veh ? 2.5 : 1.2)) u.detT = 0; return u.detT > 0; }
    if (!trying) { u.pgT = 0; u.pgx = u.pos.x; u.pgz = u.pos.z; return false; }
    u.pgT = (u.pgT || 0) + dt; if (u.pgT < (u.T.veh ? 3 : 2.5)) return false;
    const moved = Math.hypot(u.pos.x - (u.pgx || 0), u.pos.z - (u.pgz || 0)); u.pgT = 0; u.pgx = u.pos.x; u.pgz = u.pos.z;
    if (moved > (u.T.veh ? 3 : 1.6)) { u.fails = 0; return false; }
    u.fails = Math.min(4, (u.fails || 0) + 1);
    const nav = G.nav, f = u.goal.f, veh = !!u.T.veh, bl = veh ? nav.wide : nav.blocked, here = f ? f[nav.idx(u.pos.x, u.pos.z)] : -1, y = u.gy + (veh ? 1.2 : .9);
    let best = null, bs = 1e9;
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * 6.283 + Math.random() * .3, r = (veh ? 6 : 3) + Math.random() * (veh ? 6 : 4) * u.fails, x = u.pos.x + Math.cos(a) * r, z = u.pos.z + Math.sin(a) * r, i = nav.idx(x, z);
      if (i < 0 || bl[i] || (f && f[i] < 0)) continue;
      const dl = Math.hypot(x - u.pos.x, z - u.pos.z); if (G.rayWorld(u.pos.x, y, u.pos.z, (x - u.pos.x) / dl, 0, (z - u.pos.z) / dl, dl + (veh ? 2 : .5))) continue;
      let crowd = 0; for (const o of units) if (!o.dead && o !== u && !o.T.air && Math.hypot(o.pos.x - x, o.pos.z - z) < (o.T.rad || .5) + (veh ? 2.5 : 1)) crowd++;
      const sc = (f ? (f[i] - (here >= 0 ? here : f[i])) * 2 : 0) + crowd * 6 + Math.random() * 3; if (sc < bs) { bs = sc; best = [x, z]; }
    }
    if (!best) return false;
    u.dtx = best[0]; u.dtz = best[1]; u.detT = veh ? 3.5 : 2.4; return true;
  }
  /* steer around ground vehicles standing in the way (people walk round a parked tank; a tank swings round another) */
  const avo = { x: 0, z: 0 };
  function avoidVehicles(u, mx, mz) {
    avo.x = mx; avo.z = mz; const l = Math.hypot(mx, mz) || 1, dxn = mx / l, dzn = mz / l, ra = u.T.rad || .4;
    for (const o of vehList) {
      if (o === u) continue;
      let ox = o.pos.x - u.pos.x, oz = o.pos.z - u.pos.z; const L = o.T.half || 0;
      if (L) { const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw), t = G.clamp(-(ox * fx + oz * fz), -L, L); ox += fx * t; oz += fz * t; }          // nearest point on the hull's centre line
      const d = Math.hypot(ox, oz), reach = (L ? o.T.crad || o.T.rad : o.T.rad) + ra + (u.T.veh ? 4 : 2.2); if (d > reach || d < .01) continue;
      const ahead = (ox * dxn + oz * dzn) / d; if (ahead < .2) continue;
      const side = (ox * dzn - oz * dxn) > 0 ? -1 : 1, w = (1 - d / reach) * ahead * 2.2;          // push sideways, away from the vehicle's centre line
      avo.x += -dzn * side * w; avo.z += dxn * side * w;
    }
    return avo;
  }
  let vehList = [];
  function aiDrive(u, dt, tg, dx, dz, dist, g, gdx, gdz, gd, i) {
    const T = u.T; let thr = 0, str = 0, trying = false;
    const steerTo = (mx, mz, slow) => {
      const hd = wrapA(Math.atan2(-mx, -mz) - u.yaw);
      if (Math.abs(hd) > 2.3) { thr = -.7; str = -Math.sign(hd); }          // the way out is behind: back up while turning
      else { str = G.clamp(hd * 2.2, -1, 1); thr = Math.abs(hd) > 1.1 ? (T.tracked ? .05 : .35) : Math.max(.3, Math.cos(hd)) * slow; }
    };
    const detouring = u.detT > 0 && detour(u, dt, false);
    if (detouring) steerTo(u.dtx - u.pos.x, u.dtz - u.pos.z, .7);
    else if (tg && tg !== PT && tg.T.veh && dist < 16) {          // too close to an enemy vehicle to use the main gun well: reverse away, gun on target
      const hd = wrapA(Math.atan2(-dx, -dz) - u.yaw); if (Math.abs(hd) < 1.6) thr = -.8; else thr = .8;
    } else if (tg && dist < T.pref * (tg !== PT && tg.T.veh ? 1 : .6) && !(u.flankT > clock)) {          // in range: stop and shoot; tanks keep the front armour toward enemy armour
      if (T.tracked && tg !== PT && tg.T.veh) str = G.clamp(wrapA(Math.atan2(-dx, -dz) - u.yaw) * 1.5, -1, 1);
    } else if (gd > g.r) {
      let mx, mz; if (G.nav.dirAt(u.pos.x, u.pos.z, dirTmp, g.f, g.w)) { mx = dirTmp.x; mz = dirTmp.z; } else { mx = gdx / (gd || 1); mz = gdz / (gd || 1); }
      const a = avoidVehicles(u, mx, mz); steerTo(a.x, a.z, (tg ? .7 : 1) * G.clamp(gd / 14, .35, 1)); trying = true;
    }
    driveVeh(u, dt, thr, str, i);
    if (!detouring) detour(u, dt, trying);
  }

  /* ---- helicopter flight model (AI and player): the rotor tilts to accelerate, the collective holds a climb rate ---- */
  function flyHeli(u, dt, tp, tr, yr, climb) {
    const T = u.T, g = 9.8, lim = world.lim;
    u.rpm = Math.min(1, u.rpm + dt * .32); const lift = u.rpm * u.rpm;
    u.pit += G.clamp(tp - u.pit, -1.3 * dt, 1.3 * dt); u.rol += G.clamp(tr - u.rol, -1.7 * dt, 1.7 * dt);
    u.yawV += (yr - u.yawV) * Math.min(1, dt * 3); u.yaw += u.yawV * dt;
    const sy = Math.sin(u.yaw), cy = Math.cos(u.yaw), af = g * Math.tan(u.pit) * lift, as = g * Math.tan(u.rol) * lift, hs = Math.hypot(u.vx, u.vz), dr = T.dragL + T.dragQ * hs;
    const gy = G.groundAt(u.pos.x, u.pos.z, u.pos.y - 1.5), agl = u.pos.y - 1.5 - gy, ge = agl < 4 ? (4 - agl) * .25 : 0;          // a little extra lift in ground effect
    u.vx += (-sy * af + cy * as - u.vx * dr) * dt; u.vz += (-cy * af - sy * as - u.vz * dr) * dt;
    u.vy += (G.clamp((climb - u.vy) * 2.2 + ge, -9, 7) * lift - g * (1 - lift) - u.vy * .25) * dt;
    if (u.pos.y > T.ceil + groundY(u.pos.x, u.pos.z) && u.vy > 0) u.vy *= .9;
    const px = u.pos.x, pz = u.pos.z, before = Math.hypot(u.vx, u.vz);
    u.pos.x += u.vx * dt; u.pos.z += u.vz * dt; u.pos.y += u.vy * dt;
    pv2.set(u.pos.x, u.pos.y - 1.5, u.pos.z); G.collide(pv2, T.rad, 2.6); u.pos.x = G.clamp(pv2.x, -lim, lim); u.pos.z = G.clamp(pv2.z, -lim, lim);
    const after = Math.hypot(u.pos.x - px, u.pos.z - pz) / dt;
    if (before > 2 && after < before * .7) { const lost = before - after; u.vx = (u.pos.x - px) / dt; u.vz = (u.pos.z - pz) / dt; if (lost > 6) { damageUnit(u, (lost - 6) * 45, false, 0, 0, false, true); if (u === P.veh) P.shake = Math.min(1.3, P.shake + .5); } }
    const g2 = G.groundAt(u.pos.x, u.pos.z, u.pos.y - 1.2);
    if (u.pos.y - 1.5 < g2) {          // on the skids: a hard landing hurts, friction stops it sliding
      const imp = -u.vy; u.pos.y = g2 + 1.5; if (u.vy < 0) u.vy = 0;
      const f = Math.max(0, 1 - dt * 5); u.vx *= f; u.vz *= f; u.pit *= f; u.rol *= f;
      if (imp > 6) { damageUnit(u, (imp - 6) * 140, false, 0, 0, false, true); if (u === P.veh) P.shake = Math.min(1.4, P.shake + .7); }
    }
    u.root.rotation.set(-u.pit, u.yaw, -u.rol);
    const m = u.m; if (m.hf) for (let i = 0; i < m.hf.length; i++) m.hf[i].visible = i < u.hf;
    m.rotors[0].rotation.y += dt * 28 * u.rpm; m.tail.rotation.x += dt * 46 * u.rpm; m.disc.material.opacity = .15 * G.clamp((u.rpm - .55) * 2.2, 0, 1);
    if (agl < 10 && u.rpm > .7 && Math.random() < dt * 18 * (1 - agl / 10)) { const a = Math.random() * 6.283, r0 = G.rand(2, 5); G.fx.spawn({ x: u.pos.x + Math.cos(a) * r0, y: gy + .3, z: u.pos.z + Math.sin(a) * r0, vx: Math.cos(a) * 7, vy: .5, vz: Math.sin(a) * 7, life: 1.3, s0: 1, s1: 4, a: .35, color: 0xa89a7a, drag: 1.6 }); }
  }
  /* AI pilot: attack runs (fly at the target, shoot, break away, come round again), hover over the goal otherwise */
  function aiHeli(u, dt, tg, tx, ty, tz, g, gdx, gdz, gd) {
    const T = u.T;
    if (u.hf < 8 && (u.hfT = (u.hfT || 0) + dt) > 40) { u.hfT = 0; u.hf++; }
    if (u.rk < 76 && (u.rkT = (u.rkT || 0) + dt) > 30) { u.rkT = 0; u.rk = Math.min(76, u.rk + 19); }          // the AI 'rearms' one pod load every 30 s
    if (u.landT > 0) { u.landT -= dt; flyHeli(u, dt, 0, 0, 0, -2); return; }
    let wx = 0, wz = 0, face = false, des = T.alt + Math.max(groundY(u.pos.x, u.pos.z), groundY(u.pos.x + u.vx * 2.5, u.pos.z + u.vz * 2.5));          // hold height over the ground ahead
    if (tg) {
      const ddx = tx - u.pos.x, ddz = tz - u.pos.z, d = Math.hypot(ddx, ddz) || 1;
      if (u.hst === 'run') { const sp = d > 80 ? 26 : 13; wx = ddx / d * sp; wz = ddz / d * sp; face = true; if (d < 40) { u.hst = 'break'; u.brk = Math.random() < .5 ? 1 : -1; u.hT = G.rand(4, 6); } }
      else { u.hT -= dt; wx = (-ddz / d * u.brk * .8 - ddx / d * .6) * 26; wz = (ddx / d * u.brk * .8 - ddz / d * .6) * 26; des += 7; if ((u.hT <= 0 && d > 85) || u.hT < -7) u.hst = 'run'; }
    } else if (gd > Math.max(g.r, 8)) { const sp = Math.min(28, gd * .45); wx = gdx / gd * sp; wz = gdz / gd * sp; }
    const lm = world.lim - 12; if (Math.abs(u.pos.x) > lm) wx -= Math.sign(u.pos.x) * 12; if (Math.abs(u.pos.z) > lm) wz -= Math.sign(u.pos.z) * 12;
    const ex = wx - u.vx, ez = wz - u.vz, sy = Math.sin(u.yaw), cy = Math.cos(u.yaw), ef = -ex * sy - ez * cy, es = ex * cy - ez * sy;
    const tp = G.clamp(Math.atan(ef * .12), -.3, .36), tr = G.clamp(Math.atan(es * .12), -.42, .42), hv = Math.hypot(u.vx, u.vz);
    const wantYaw = face ? Math.atan2(-(tx - u.pos.x), -(tz - u.pos.z)) : hv > 4 ? Math.atan2(-u.vx, -u.vz) : tg ? Math.atan2(-(tx - u.pos.x), -(tz - u.pos.z)) : u.yaw;
    flyHeli(u, dt, tp, tr, G.clamp(wrapA(wantYaw - u.yaw) * 1.6, -1.3, 1.3), G.clamp((des - u.pos.y) * .7, -6, 6));
  }
  function launchFlares(u) {
    if (u.flares <= 0 || u.dead) return; u.flares--;
    for (let i = 0; i < 10; i++) G.fx.spawn({ kind: 'add', x: u.pos.x, y: u.pos.y - .6, z: u.pos.z, vx: G.rand(-9, 9), vy: G.rand(-2, 3), vz: G.rand(-9, 9), life: G.rand(1.8, 2.8), s0: 1.1, s1: .4, a: 1, color: 0xfff0b0, grav: 5, drag: .6 });
    G.fx.light(1, u.pos.x, u.pos.y - 1, u.pos.z, 5, .6, 0xffe0a0);
    for (const r of rockets) if (r.tg === u && r.K.prox && Math.random() < .82) r.tg = null;          // the seeker takes the flare
    if (u === P.veh) hudVeh();
  }
  function vehSmoke(u) {
    if (u.vsmoke <= 0 || u.dead) return; u.vsmoke--;
    for (const a of [-.55, 0, .55]) { const yw = u.tyaw + a, x = u.pos.x - Math.sin(yw) * 9, z = u.pos.z - Math.cos(yw) * 9, g0 = groundY(x, z); smokes.push({ x, y: g0 + 1.6, z, r: 1.3, t: 16, acc: 0 }); G.fx.spawn({ kind: 'add', x, y: g0 + 1.8, z, life: .15, s0: 2, s1: .5, a: 1, color: 0xffe0a0 }); }
    G.audio.flame(); if (u === P.veh) hudVeh();
  }
  function updateUnits(dt) {
    refreshNav(dt);
    const asl = M.id === 'assault'; vehList = units.filter(o => !o.dead && o.T.veh);
    navT -= dt; if (navT <= 0) { navT = .35; if (!asl) G.nav.compute(P.pos.x, P.pos.z); }
    const rmul = cur.st.quiet ? cur.st.react : 1;
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i], T = u.T, cls = T.cls;
      /* far from the camera a unit stops casting shadows (a few pixels of shadow there; it saves a second draw of a detailed model):
         soldiers past 45 m, helicopters past 70 m, vehicles past 110 m */
      { const lim = cls === 'soldier' ? 2025 : cls === 'heli' ? 4900 : 12100, d2 = (u.pos.x - camera.position.x) ** 2 + (u.pos.z - camera.position.z) ** 2, far = d2 > lim;
        if (u.shF !== far && u.root) { u.shF = far; u.root.traverse(o => { if (o.isMesh && !o.material.isMeshBasicMaterial && !o.material.transparent) o.castShadow = !far; }); }
        /* models with a low-detail copy (the tank) switch to it beyond 60 m, measured through the scope's zoom */
        const L = u.m && u.m.lod;
        if (L) { const zf = S.fov / camera.fov, lf = d2 * zf * zf > 3600; if (u.lodF !== lf) { u.lodF = lf; for (const o of L.hi) o.visible = !lf; for (const o of L.lo) o.visible = lf; } } }
      if (u.dead) { if (updateDead(u, dt)) { scene.remove(u.root); units.splice(i, 1); } continue; }
      if (T.shield) {
        const was = u.shield; if (clock - u.lastHurt > T.shDelay && u.shield < T.shield) { u.shield = Math.min(T.shield, u.shield + T.shRate * dt); if (was <= 0) u.shA = Math.max(u.shA, .6); }
        u.shA = Math.max(0, u.shA - dt * 2.6); const sm = u.m.shield;
        if (sm) { const a = u.shield > 0 ? Math.max(u.shA, .035) : u.shA * .5; sm.visible = a > .01; sm.material.uniforms.uA.value = a; sm.material.uniforms.uT.value = clock; }
      }
      if (u.burn > 0) {
        u.burn -= dt; damageUnit(u, 14 * dt, false, 0, 0, true, false); if (u.dead) continue;
        if (Math.random() < dt * 14) G.fx.spawn({ kind: 'add', x: u.pos.x + G.rand(-.2, .2), y: uAimY(u) + G.rand(-.4, .3), z: u.pos.z + G.rand(-.2, .2), vy: G.rand(1, 2.4), life: .45, s0: .7, s1: .15, a: .9, color: 0xff8a30 });
      }
      u.flinch = Math.max(0, u.flinch - dt); u.recoil = Math.max(0, u.recoil - dt * 9);
      { const cdx = u.pos.x - camera.position.x, cdz = u.pos.z - camera.position.z, near = cdx * cdx + cdz * cdz < (T.rad > 1.2 ? 9000 : 2500); if (near !== u.shOn) { u.shOn = near; for (const o of u.sh) o.castShadow = near; } }          // only nearby units cast shadows
      if (u === P.veh) { pilot(u, dt); if (u.m.hull || u.m.gun) animVeh(u, dt); continue; }          // you are driving this one
      if (u.flareT > 0 && (u.flareT -= dt) <= 0) launchFlares(u);
      if (u.smokeT > 0 && (u.smokeT -= dt) <= 0) vehSmoke(u);
      if (asl) { u.thinkT -= dt; if (u.thinkT <= 0) { u.thinkT = G.rand(1.4, 2.4); thinkA(u); } }
      else if (u.team === 0) {       // teammates recover out of combat and re-plan every couple of seconds
        if (u.hp < u.maxHp && clock - u.lastHurt > 6) u.hp = Math.min(u.maxHp, u.hp + 9 * dt);
        u.thinkT -= dt; if (u.thinkT <= 0) { u.thinkT = G.rand(1.2, 2.2); think(u); }
      }
      u.tgtT -= dt; if (u.tgtT <= 0) { u.tgtT = (asl ? .45 : .25) + Math.random() * (asl ? .25 : .15); acquire(u); }
      let tg = u.target; if (tg && ((tg !== PT && tg.dead) || (tg === PT && (!P.alive || P.veh)))) tg = u.target = null;
      let tx = 0, ty = 0, tz = 0, dist = 1e9, dx = 0, dz = 0;
      if (tg) { if (tg === PT) { const a = aimPoint(); tx = a.x; ty = a.y; tz = a.z; } else { tx = tg.pos.x; ty = uAimY(tg); tz = tg.pos.z; } dx = tx - u.pos.x; dz = tz - u.pos.z; dist = Math.hypot(dx, dz) || .001; }
      const g = u.goal; if (g.player) { g.x = P.pos.x; g.z = P.pos.z; }
      const gdx = g.x - u.pos.x, gdz = g.z - u.pos.z, gd = Math.hypot(gdx, gdz);
      if (g.lane && gd < (T.veh ? 10 : 7)) u.thinkT = 0;          // reached a lane waypoint: on to the next one
      let mx = 0, mz = 0, sp = 0;
      if (cls === 'heli') aiHeli(u, dt, tg, tx, ty, tz, g, gdx, gdz, gd);
      else if (T.air) {          // quadcopter drone
        u.idle += dt;
        if (tg) { u.orbit += dt * .55; mx = tx + Math.cos(u.orbit) * T.pref * .7 - u.pos.x; mz = tz + Math.sin(u.orbit) * T.pref * .7 - u.pos.z; }
        else if (gd > Math.max(g.r, 4)) { mx = gdx; mz = gdz; }
        const l = Math.hypot(mx, mz), kk = Math.min(1, dt * 2.5), v = T.speed * Math.min(1, l / 3), lim = world.lim;
        u.vx += ((l > 0 ? mx / l * v : 0) - u.vx) * kk; u.vz += ((l > 0 ? mz / l * v : 0) - u.vz) * kk;
        u.pos.x = G.clamp(u.pos.x + u.vx * dt, -lim, lim); u.pos.z = G.clamp(u.pos.z + u.vz * dt, -lim, lim);
        u.pos.y += (T.alt + groundY(u.pos.x, u.pos.z) + Math.sin(u.idle * 1.3) * .5 - u.pos.y) * Math.min(1, dt * 2);
        for (const r of u.m.rotors) r.rotation.y += dt * 60;
      } else if (T.veh) aiDrive(u, dt, tg, dx, dz, dist, g, gdx, gdz, gd, i);
      else {
        let walking = false;
        if (u.dashT > 0) { u.dashT -= dt; mx = u.dashX; mz = u.dashZ; sp = 1.2; }
        else if (tg && dist < T.pref) {
          u.strafeT -= dt; if (u.strafeT <= 0) { u.strafeT = G.rand(.7, 2); u.strafe = [-1, 0, 0, 1][Math.floor(Math.random() * 4)]; }
          if (u.strafe) { mx = -dz / dist * u.strafe; mz = dx / dist * u.strafe; sp = .5; }
          if (dist < T.pref * .4) { mx -= dx / dist; mz -= dz / dist; sp = .6; }
        } else if (u.detT > 0) { detour(u, dt, false); mx = u.dtx - u.pos.x; mz = u.dtz - u.pos.z; sp = 1; }
        else if (gd > g.r) {
          if (G.nav.dirAt(u.pos.x, u.pos.z, dirTmp, g.f)) { mx = dirTmp.x; mz = dirTmp.z; } else { mx = gdx / (gd || 1); mz = gdz / (gd || 1); }
          const a = avoidVehicles(u, mx, mz); mx = a.x; mz = a.z;
          sp = tg ? .6 : 1; walking = true;
        }
        if (walking && !(u.tele > 0) && !(u.crouch > .5)) detour(u, dt, true); else if (!(u.detT > 0)) detour(u, dt, false);
        if (u.tele > 0 || (cls === 'soldier' && u.crouch > .5 && u.dashT <= 0)) sp = 0;
        const l = Math.hypot(mx, mz), kk = Math.min(1, dt * 7);
        u.vx += ((l > 0 && sp ? mx / l * T.speed * sp : 0) - u.vx) * kk; u.vz += ((l > 0 && sp ? mz / l * T.speed * sp : 0) - u.vz) * kk;
        u.pos.x += u.vx * dt; u.pos.z += u.vz * dt;
        separate(u, i); u.pos.y = u.gy; G.collide(u.pos, .36, 1.7); if (G.terrain.on) u.gy = G.groundAt(u.pos.x, u.pos.z, u.gy + .1); u.pos.y = u.gy;
      }
      // facing: vehicles aim with the turret and gun, the helicopter with its chin gun, everyone else turns the body
      const moving = Math.hypot(u.vx, u.vz) > .35; let facing;
      if (T.veh) {
        const tw = tg ? Math.atan2(-dx, -dz) : u.yaw, td = wrapA(tw - u.tyaw); u.tyaw += G.clamp(td, -dt * T.tturn, dt * T.tturn); u.m.turret.rotation.y = u.tyaw - u.yaw; facing = Math.abs(td) < .22;
        if (u.m.gun) { u.gpT = tg ? Math.atan2(ty - u.gy - u.m.my, dist) : 0; facing = facing && Math.abs(u.gpT - u.gp) < .12; }
        animVeh(u, dt);
      } else if (cls === 'heli') {
        const rel = tg ? wrapA(Math.atan2(-dx, -dz) - u.yaw) : 0, el2 = tg ? Math.atan2(ty - (u.pos.y + u.m.my), dist) : -.2;
        u.m.chin.rotation.y += (G.clamp(rel, -2.1, 2.1) - u.m.chin.rotation.y) * Math.min(1, dt * 6); u.m.chin.rotation.x = G.clamp(el2, -1.45, .35) + u.pit;
        facing = !!tg && Math.abs(rel) < 2.0;
      } else {
        const wantYaw = tg ? Math.atan2(-dx, -dz) : moving ? Math.atan2(-u.vx, -u.vz) : u.yaw, da = wrapA(wantYaw - u.yaw), mt = dt * (cls === 'soldier' ? 7 : 9);
        u.yaw += G.clamp(da, -mt, mt); facing = Math.abs(da) < .6; u.root.rotation.y = u.yaw;
      }
      if (T.veh) u.root.rotation.y = u.yaw;
      const engaged = !!tg && dist < T.maxRange && u.landT <= 0 && u.rpm > .9;
      // tactical posture: crouch between bursts, never while running
      if (cls === 'soldier') { u.crouchT -= dt; if (u.crouchT <= 0 || moving) u.wantCrouch = 0; u.crouch += (u.wantCrouch - u.crouch) * Math.min(1, dt * 6); animSoldier(u, dt, engaged, dist, ty); }
      else if (cls === 'dog') {
        const spd = Math.hypot(u.vx, u.vz), amp = Math.min(1, spd / 4); u.walk += spd * dt * 3.2;
        for (const L of u.m.legs) { const s = Math.sin(u.walk + L.ph), c = Math.cos(u.walk + L.ph); L.up.rotation.x = -.5 + s * .65 * amp; L.low.rotation.x = 1.0 + Math.max(0, c) * .7 * amp; }
        u.m.body.position.y = .58 + Math.abs(Math.sin(u.walk)) * .03 * amp; u.m.body.rotation.x = -amp * .06 + (u.flinch > 0 ? .1 : 0); u.root.rotation.z = 0;
      } else if (cls === 'drone') { const tl = .04; u.root.rotation.x = G.clamp(-(-u.vx * Math.sin(u.yaw) - u.vz * Math.cos(u.yaw)) * tl, -.35, .35); u.root.rotation.z = G.clamp(-(u.vx * Math.cos(u.yaw) - u.vz * Math.sin(u.yaw)) * tl, -.35, .35); }
      // grenades, smoke and missiles for infantry; the main gun, missiles or rocket pods for vehicles
      if (tg) {
        if (cls === 'soldier') { if (u.nades > 0 || u.rockets > 0 || u.sams > 0) { u.itemCd -= dt; if (u.itemCd <= 0) useItems(u, tg, dist, tx, ty, tz); } }
        else if (T.main && u.landT <= 0 && u.rpm > .9) { u.itemCd -= dt; if (u.itemCd <= 0) vehMain(u, tg, dist, tx, ty, tz, facing); }
      }
      // fire control
      if (engaged) {
        u.aim += dt;
        if (T.tele) {
          if (u.tele > 0) {
            u.tele -= dt; const m = umuzzle(u);
            u.laser.visible = true; u.laser.position.set(m.x, m.y, m.z); u.laser.lookAt(tx, ty, tz); u.laser.scale.set(.03, .03, Math.hypot(tx - m.x, ty - m.y, tz - m.z));
            if (u.tele <= 0) { u.laser.visible = false; unitFire(u, tg, tx, ty, tz); u.cool = G.rand(T.cool[0], T.cool[1]); }
          } else if (u.aim > u.react * (tg === PT ? rmul : 1)) { u.cool -= dt; if (u.cool <= 0 && facing) u.tele = T.tele; }
        } else if (u.burst > 0) {
          u.shotT -= dt;
          if (u.shotT <= 0 && facing) {
            unitFire(u, tg, tx, ty, tz); u.burst--; u.shotT = 60 / T.rpm;
            if (u.burst === 0) {
              u.cool = G.rand(T.cool[0], T.cool[1]);
              if (cls === 'soldier') { const r = Math.random(); if (r < .28) { const sg = Math.random() < .5 ? 1 : -1; u.dashX = -dz / dist * sg; u.dashZ = dx / dist * sg; u.dashT = G.rand(.4, .8); } else if (r < .62) { u.wantCrouch = 1; u.crouchT = G.rand(1, 2.6); } }
            }
          }
        } else if (u.aim > u.react * (tg === PT ? rmul : 1)) { u.cool -= dt; if (u.cool <= 0) { u.burst = T.burst + Math.floor(Math.random() * 2); u.shotT = 0; } }
      } else { u.aim = Math.max(0, u.aim - dt * 2); u.burst = 0; if (u.tele > 0) { u.tele = 0; u.laser.visible = false; } }
    }
  }

  /* ------------------------------------------------------------ driving: board a friendly tank, wheeled vehicle or helicopter and you become its driver and gunner */
  const isVehCls = c => c === 'tank' || c === 'ifv' || c === 'spaa' || c === 'heli';
  const agl = u => u.pos.y - 1.5 - G.groundAt(u.pos.x, u.pos.z, u.pos.y - 1.5);
  function nearVeh() {
    let best = null, bd = 1e9;
    for (const u of units) {
      if (u.dead || u.team !== 0 || !isVehCls(u.T.cls)) continue; if (u.T.air && agl(u) > 3) continue;
      const d = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z); if (d < u.T.rad + 3.4 && d < bd) { bd = d; best = u; }
    }
    return best;
  }
  function vehHelp(c) {
    const k = a => keyName(B[a]);
    if (I.touch) return c === 'heli' ? '左搖桿 俯仰與側傾 · 「升」「降」 高度 · 「射擊」 機砲 · 右下第二顆 火箭／地獄火（「切換」換武器） · 「熱焰彈」 · 「縮放」 · 拖曳右半邊 轉頭'
      : '左搖桿 油門與轉向 · 拖曳右半邊 轉動砲塔 · 「' + (c === 'tank' ? '主砲' : '機砲') + '」 · 「' + (c === 'tank' ? '機槍' : '飛彈') + '」' + (c === 'tank' ? '' : '（準星停在目標上會鎖定）') + ' · 「煙幕」 · 「縮放」';
    return c === 'heli' ? k('forward') + '/' + k('back') + ' 俯仰 · ' + k('left') + '/' + k('right') + ' 側傾 · ' + k('jump') + '/' + k('crouch') + ' 升降 · 左鍵 機砲、右鍵 ' + k('primary') + ' 火箭都打向準星 · ' + k('secondary') + ' 地獄火：長弓雷達鎖定準星附近的載具（' + k('swap') + ' 切換） · ' + k('smoke') + ' 熱焰彈 · 滾輪 調整倍率（鼻部視角）'
      : c === 'spaa' ? k('forward') + '/' + k('back') + ' 油門 · ' + k('left') + '/' + k('right') + ' 轉向 · 準星靠近飛機雷達會鎖定 · 左鍵 30mm 機砲（近炸） · 右鍵 防空飛彈（鎖定後） · ' + k('smoke') + ' 煙幕 · 滾輪 調整瞄準鏡倍率'
      : k('forward') + '/' + k('back') + ' 油門 · ' + k('left') + '/' + k('right') + ' 轉向 · 左鍵 ' + (c === 'tank' ? '主砲' : '機砲') + ' · 右鍵 ' + (c === 'tank' ? '同軸機槍' : '反戰車飛彈（準星靠近敵方載具會鎖定）') + ' · ' + k('smoke') + ' 煙幕 · 滾輪 調整瞄準鏡倍率';
  }
  function vehHint(t) { el.hint.textContent = t; P.vhintT = clock + 2.5; }          // a weapon message in a vehicle, kept on screen for a moment
  function hudVeh() {
    const u = P.veh, c = u.T.cls, kmh = Math.round(Math.hypot(u.vx, u.vz) * 3.6); $('h-wname').textContent = u.T.name; $('h-mode').textContent = kmh + ' km/h' + (P.vz ? ' · ' + (VZOOM[c] || VZOOM.ifv)[P.vz] + '×' : '');
    el.ammo.textContent = Math.max(0, Math.ceil(u.hp / u.maxHp * 100)) + '%'; el.ammo.classList.toggle('low', u.hp < u.maxHp * .3);
    el.res.textContent = c === 'tank' ? (u.pcd > 0 ? '裝填中' : '主砲就緒') + ' · 煙幕 ' + u.vsmoke : c === 'ifv' ? (u.pcd2 > 0 ? '飛彈裝填中' : '飛彈就緒') + ' · 煙幕 ' + u.vsmoke : c === 'spaa' ? (u.pcd2 > 0 ? '飛彈裝填中' : '飛彈就緒') + ' · ' + (P.des ? (P.lockT >= LOCK_NEED.spaa ? '雷達鎖定' : '雷達追蹤') : '雷達搜索') + ' · 煙幕 ' + u.vsmoke : (P.hsel === 1 ? '▶地獄火 ' + u.hf + ' · 火箭 ' + u.rk : '▶火箭 ' + u.rk + ' · 地獄火 ' + u.hf) + ' · 高度 ' + Math.max(0, Math.round(agl(u))) + ' m · 熱焰彈 ' + u.flares;
    if (!(P.vhintT > clock)) el.hint.textContent = clock - u.boardT < 9 ? vehHelp(c) + ' · ' + keyName(B.use) + ' 離開' : '';          // the reminder fades so it does not sit on top of the vehicle; a weapon message stays 2.5 s
  }
  function enterVeh(u) {
    if (!u || u.dead || P.veh || !P.alive) return;
    P.veh = u; P.des = null; P.lockU = null; P.lockT = 0; P.hsel = 0; u.boardT = clock; u.target = null; u.burst = 0; u.landT = 0; u.dashT = 0; u.pcd = .4; u.pcd2 = .4; u.tyaw = u.T.veh ? u.tyaw : u.yaw; if (u.mark) u.mark.visible = false;
    P.yaw = u.T.veh ? u.tyaw : u.yaw; P.pitch = -.12; P.stance = 0; P.lean = 0; P.leanOff = 0; P.ads = 0; P.vview = false; P.vz = 0; P.camSnap = true; I.fire = I.ads = false; cur.reloadT = 0;
    vmRoot.visible = false; el.scope.hidden = true; el.lock.hidden = true; el.use.hidden = true; lockOn.u = null;
    G.audio.click(0, 700); hudVeh(); hudStance();
  }
  function exitVeh(wrecked) {
    const u = P.veh; if (!u) return;
    if (!wrecked && u.T.air && (agl(u) > 3 || Math.hypot(u.vx, u.vz) > 6)) { radio('先降落再離開直升機（離地 3 公尺內、速度放慢）。'); return; }
    P.veh = null; P.vview = false; P.vz = 0; P.des = null; P.lockU = null; u.root.visible = true; const side = u.T.rad + 1.1;
    { const ex = u.pos.x + Math.cos(u.yaw) * side, ez = u.pos.z - Math.sin(u.yaw) * side; P.pos.set(ex, u.T.air ? Math.max(groundY(ex, ez), u.pos.y - 1.5) : Math.max(groundY(ex, ez), G.groundAt(ex, ez, u.pos.y + .4)), ez); } G.collide(P.pos, .36, 1.75); P.camY = P.pos.y;
    P.vx = P.vy = P.vz = 0; P.hx = P.pos.x; P.hz = P.pos.z; P.camY = P.pos.y; P.pitch = 0; I.fire = I.ads = false;
    if (!u.dead) { if (u.mark) u.mark.visible = true; u.thinkT = 0; u.itemCd = 2; if (u.T.air) u.landT = 2; }
    vmRoot.visible = true; switchT = 0; el.gun.hidden = el.pip.hidden = el.tgt.hidden = el.warn.hidden = el.scope.hidden = true; hudWeapon(); hudStance(); G.audio.click(0, 700); G.audio.engine(null);
    if (camera.fov !== S.fov) { camera.fov = S.fov; camera.updateProjectionMatrix(); }
    if (wrecked) { radio('載具被擊毀，你被拋出車外！'); hurtPlayer(45, u.pos.x, u.pos.z); }
  }
  function useAction() { if (state !== 'playing' || !P.alive) return; if (P.veh) exitVeh(false); else { const v = nearVeh(); if (v) enterVeh(v); } }
  function vehCounter(u) { if (u.T.air) launchFlares(u); else vehSmoke(u); }
  const pm = { x: 0, y: 0, z: 0 }, pv2 = new THREE.Vector3(), camPos = new THREE.Vector3(), camWant = new THREE.Vector3(), gdir = { x: 0, y: 0, z: -1 };
  function pilotShot(u, dx, dy, dz, dmg, exr, flak) {
    const res = castShot(pm.x, pm.y, pm.z, dx, dy, dz, 450), t = res.t, e = res.e, hx = pm.x + dx * t, hy = pm.y + dy * t, hz = pm.z + dz * t; stats.shots++;
    G.fx.tracer(pm.x, pm.y, pm.z, dx, dy, dz, t, 0xa8e0ff); G.fx.spawn({ kind: 'add', x: pm.x, y: pm.y, z: pm.z, life: .06, s0: exr ? 1.5 : .8, s1: .3, a: 1, color: 0xffc880 });
    if (e) { stats.hits++; if (!damageUnit(e, dmg * (flak && e.T.air ? 1.4 : 1), false, dx, dz, true, false)) hitMark(false); }
    else if (flak) {          // proximity fuze: the round bursts beside an aircraft it passes within ~3.5 m of
      let best = null, bd = 3.5, bt = 0;
      for (const o of units) {
        if (o.dead || o.team !== 1 || !o.T.air) continue;
        const cx = o.pos.x - pm.x, cy = o.pos.y - pm.y, cz = o.pos.z - pm.z, tc = G.clamp(cx * dx + cy * dy + cz * dz, 0, t), qx = cx - dx * tc, qy = cy - dy * tc, qz = cz - dz * tc, d = Math.hypot(qx, qy, qz);
        if (d < bd) { bd = d; best = o; bt = tc; }
      }
      if (best) {
        const bx = pm.x + dx * bt, by = pm.y + dy * bt, bz = pm.z + dz * bt; stats.hits++;
        G.fx.spawn({ kind: 'add', x: bx, y: by, z: bz, life: .1, s0: 2.2, s1: .4, a: 1, color: 0xffc070 }); G.fx.spawn({ x: bx, y: by, z: bz, life: 1.2, s0: 1, s1: 3, a: .6, color: 0x2a2622, drag: 1 });
        if (!damageUnit(best, dmg * 1.5 * (1 - bd / 4.5), false, dx, dz, true, true)) hitMark(false);
        return;
      }
    }
    else if (res.world && Math.random() < .5) G.fx.spawn({ x: hx, y: hy + .1, z: hz, vy: 1.2, life: .6, s0: .3, s1: 1.4, a: .45, color: MATCOL[res.mat] || 0x9a9080, drag: 2 });
    if (exr) blast(hx, hy, hz, exr, dmg, 0, true);
    u.recoil = 1;
  }
  function mark(elm, x, y, z) {          // put a HUD marker on a world point
    pv3.set(x, y, z).project(camera);
    if (pv3.z > 1 || pv3.z < -1) { if (!elm.hidden) elm.hidden = true; return; }
    if (elm.hidden) elm.hidden = false; elm.style.transform = 'translate(' + ((pv3.x * .5 + .5) * lastW).toFixed(0) + 'px,' + ((1 - (pv3.y * .5 + .5)) * lastH).toFixed(0) + 'px)';
  }
  /* the gunner's sight picks the enemy nearest the crosshair inside a cone and holds it while it stays in view
     (helicopter: anything, armour and aircraft first; air defence radar: aircraft only) */
  function designate(ox, oy, oz, fx, fy, fz, cmin, maxD, ok) {
    const keep = P.des && !P.des.dead && P.des.team === 1 ? P.des : null; let best = null, bc = cmin;
    for (const o of units) {
      if (o.dead || o.team !== 1 || (ok && !ok(o))) continue;
      const ex = o.pos.x - ox, ey = uAimY(o) - oy, ez = o.pos.z - oz, d = Math.hypot(ex, ey, ez); if (d > maxD || d < 3) continue;
      let c = (ex * fx + ey * fy + ez * fz) / d; if (o === keep) c += .006; else if (o.T.veh || o.T.air) c += .003;
      if (c > bc && canSee(ox, oy, oz, o.pos.x, uAimY(o), o.pos.z)) { bc = c; best = o; }
    }
    P.des = best; return best;
  }
  /* a sensor lock: the same target has to stay nearest the crosshair for a moment (helicopter Longbow radar 0.6 s, wheeled vehicle's
     missile sight 0.7 s, air-defence radar 0.8 s); a rising tone while it locks, a fast one once it holds */
  const LOCK_NEED = { heli: .6, ifv: .7, spaa: .8 };
  function lockStep(d, dt, need) {
    if (d !== P.lockU) { P.lockU = d; P.lockT = 0; P.lockBt = 0; } else if (d) P.lockT += dt;
    if (!d) return false;
    const ok = P.lockT >= need; P.lockBt -= dt; if (P.lockBt <= 0) { P.lockBt = ok ? .12 : .3; G.audio.click(0, ok ? 3400 : 2100); }
    return ok;
  }
  let tgtTxt = '';
  function showTgt(d, air, locked, name, extra) {
    if (!d) { if (!el.tgt.hidden) el.tgt.hidden = true; return; }
    mark(el.tgt, d.pos.x, uAimY(d), d.pos.z); if (el.tgt.hidden) return;
    const s = name + (locked ? ' · 已鎖定 · ' : ' · 鎖定中 · ') + d.T.name + ' · ' + Math.round(Math.hypot(d.pos.x - P.pos.x, d.pos.z - P.pos.z)) + ' m' + (extra || ''), cn = (air ? 'air' : '') + (locked ? ' on' : '');
    if (s !== tgtTxt) { tgtTxt = s; el.tgtTx.textContent = s; }
    if (el.tgt.className !== cn) el.tgt.className = cn;
  }
  const rdir = { x: 0, y: 0, z: -1 };
  let engLive = false;          // the vehicle engine sound is running
  /* magnification steps for each vehicle, picked with the mouse wheel: 0 = chase camera, then the gunner's sight (helicopter: nose view) */
  const VZOOM = { tank: [1, 2.5, 5, 8], ifv: [1, 2, 4, 6], spaa: [1, 1.8, 3.5, 6], heli: [1, 1.6, 3, 6] };
  function vehZoom(step) {
    const u = P.veh; if (!u) return; const L = VZOOM[u.T.cls] || VZOOM.ifv, n = G.clamp((P.vz || 0) + step, 0, L.length - 1);
    if (n === (P.vz || 0)) return; P.vz = n; P.vview = n > 0; if (n > 0) P.vzLast = n; G.audio.click(0, 1400 + n * 300); hudVeh();
  }
  function pilot(u, dt) {
    const T = u.T, cls = T.cls, zoom = (VZOOM[cls] || VZOOM.ifv)[P.vz || 0], sens = .0021 * S.sens / zoom;
    P.yaw -= I.mx * sens; P.pitch = G.clamp(P.pitch - I.my * sens, T.air ? -1.4 : -1.2, T.air ? .6 : .8); I.mx = 0; I.my = 0;
    let ix = (down('right') ? 1 : 0) - (down('left') ? 1 : 0) + I.moveX, iz = (down('forward') ? 1 : 0) - (down('back') ? 1 : 0) + I.moveY; ix = G.clamp(ix, -1, 1); iz = G.clamp(iz, -1, 1);
    let load = 0;
    if (T.air) {
      const up = (down('jump') ? 1 : 0) - (down('crouch') ? 1 : 0), boost = down('sprint') ? 1.3 : 1, hs = Math.sin(u.yaw), hc = Math.cos(u.yaw);
      let tp = iz * .3 * boost, tr = ix * .36;
      const vf = -u.vx * hs - u.vz * hc, vs = u.vx * hc - u.vz * hs;
      if (!iz) tp = G.clamp(-vf * .035, -.22, .22);          // hands off an axis: the flight computer trims the drift away
      if (!ix) tr = G.clamp(-vs * .045, -.25, .25);
      const cl = up < 0 ? Math.max(-7.5, -(agl(u) * .7 + 1.2)) : up * 7.5;          // descent slows near the ground so a held key still lands softly
      flyHeli(u, dt, tp, tr, G.clamp(wrapA(P.yaw - u.yaw) * 2.4, -1.5, 1.5), cl);
      const pad = M.id === 'assault' ? world.assault.pads[M.att === 0 ? 0 : 1] : null;          // set down on your own pad to rearm Hellfires and flares
      if (pad && agl(u) < 2.5 && Math.hypot(u.vx, u.vz) < 2.5 && Math.hypot(u.pos.x - pad.x, u.pos.z - pad.z) < 24 && (u.hf < 8 || u.flares < 4 || u.rk < 76)) {
        if ((u.rearmT = (u.rearmT || 0) + dt) > 1.2) { u.rearmT = 0; if (u.hf < 8) u.hf++; if (u.flares < 4) u.flares++; if (u.rk < 76) u.rk = Math.min(76, u.rk + 12); G.audio.click(0, 1200); hudVeh(); if (u.hf >= 8 && u.flares >= 4 && u.rk >= 76) radio('地勤：火箭彈、地獄火與熱焰彈補給完成。'); }
      }
      load = G.clamp(.55 + up * .25 + Math.abs(iz) * .2, 0, 1);
    } else {
      driveVeh(u, dt, iz, -ix, units.length); u.root.rotation.y = u.yaw;
      const lk = cls === 'spaa' && P.des && !P.des.dead ? P.des : null, tyGoal = lk ? Math.atan2(-(lk.pos.x - u.pos.x), -(lk.pos.z - u.pos.z)) : P.yaw;          // the air-defence turret follows its radar track
      u.tyaw += G.clamp(wrapA(tyGoal - u.tyaw), -dt * T.tturn * 1.3, dt * T.tturn * 1.3); u.m.turret.rotation.y = u.tyaw - u.yaw;
      load = G.clamp(Math.abs(u.vfNow) / T.speed * .7 + Math.abs(iz) * .35, 0, 1);
    }
    if (P.veh !== u) return;          // a crash or a hard landing just wrecked it and threw you out: no camera, sight markers or engine for it any more
    G.audio.engine(cls === 'spaa' ? 'ifv' : cls, load, u.rpm); engLive = true;
    P.pos.set(u.pos.x, T.air ? u.pos.y - 1.5 : u.pos.y, u.pos.z); P.hx = P.pos.x; P.hz = P.pos.z; P.camY = P.pos.y; P.speed = Math.hypot(u.vx, u.vz); P.vy = 0; P.onGround = true; P.shake = Math.max(0, P.shake - dt * 2.2);
    // camera: a sprung chase camera that keeps out of walls, or the gunner's sight
    const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), cp = Math.cos(P.pitch), fx = -sy * cp, fy = Math.sin(P.pitch), fz = -cy * cp;
    if (P.vview) {
      if (T.air) camWant.set(u.pos.x - Math.sin(u.yaw) * 3.1, u.pos.y - .55, u.pos.z - Math.cos(u.yaw) * 3.1);
      else {          // the gunner's sight rides on the turret: on the vehicle's own height, leaning with the hull when it pitches and rolls on a slope
        const sh = cls === 'tank' ? 2.75 : cls === 'spaa' ? 3.15 : 2.95, s0 = Math.sin(u.yaw), c0 = Math.cos(u.yaw), lb = sh * Math.sin(u.tp), lr = -sh * Math.sin(u.tr);
        camWant.set(u.pos.x - Math.sin(u.tyaw) * .6 + s0 * lb + c0 * lr, u.pos.y + sh * Math.cos(u.tp) * Math.cos(u.tr), u.pos.z - Math.cos(u.tyaw) * .6 + c0 * lb - s0 * lr);
      }
      camPos.copy(camWant);
    } else {
      const pvx = u.pos.x, pvy = T.air ? u.pos.y + 1.4 : u.pos.y + (cls === 'tank' ? 3.1 : cls === 'spaa' ? 3.5 : 3.3), pvz = u.pos.z, cd = T.air ? 15 : cls === 'tank' ? 11 : cls === 'spaa' ? 10.5 : 10;
      // the helicopter camera sits above the line of sight, so the aircraft is below the crosshair and never hides what you are aiming at
      if (T.air) camWant.set(pvx - fx * cd + sy * fy * 3.4, pvy - fy * cd + cp * 3.4, pvz - fz * cd + cy * fy * 3.4);
      else camWant.set(pvx - fx * cd, pvy - fy * cd * .55 + 1.1, pvz - fz * cd);
      const ddx = camWant.x - pvx, ddy = camWant.y - pvy, ddz = camWant.z - pvz, dl = Math.hypot(ddx, ddy, ddz) || 1, wh = G.rayWorld(pvx, pvy, pvz, ddx / dl, ddy / dl, ddz / dl, dl);
      if (wh) { const t = Math.max(.5, wh.t - .4); camWant.set(pvx + ddx / dl * t, pvy + ddy / dl * t, pvz + ddz / dl * t); }
      { const cg = groundY(camWant.x, camWant.z) + .6; if (camWant.y < cg) camWant.y = cg; }
      if (P.camSnap) { camPos.copy(camWant); P.camSnap = false; } else camPos.lerp(camWant, 1 - Math.exp(-dt * 11));
    }
    const sh = P.shake * P.shake * .05;
    camera.position.set(camPos.x + (Math.random() - .5) * sh, camPos.y + (Math.random() - .5) * sh, camPos.z + (Math.random() - .5) * sh);
    camera.rotation.set(P.pitch, P.yaw, 0);
    const fov = S.fov / zoom; if (Math.abs(camera.fov - fov) > .01) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 16); if (Math.abs(camera.fov - fov) < .05) camera.fov = fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    const sc = !!P.vview && !T.air; if (el.scope.hidden === sc) el.scope.hidden = !sc;
    if (u.root.visible === !!P.vview) u.root.visible = !P.vview;          // looking through the sight / from the nose: your own hull, turret and canopy are not drawn
    // where the crosshair is: the gun lays itself toward it at its own speed
    // the aim ray only counts from abreast of the vehicle on: a hedge or wall between the chase camera and the vehicle is not the target.
    // A point nearer than the muzzle cannot be shot at, so then the gun lies parallel to the line of sight (aims 25 m past the muzzle).
    const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z, mzl = u.m.mz || 3;
    const t0 = Math.max(0, (u.pos.x - ox) * fx + ((T.air ? u.pos.y : u.pos.y + (u.m.my || 2)) - oy) * fy + (u.pos.z - oz) * fz);
    const rs = castShot(ox + fx * t0, oy + fy * t0, oz + fz * t0, fx, fy, fz, 600), aimU = rs.e, at = t0 + (rs.t < mzl + 1 ? mzl + 25 : rs.t), ax = ox + fx * at, ay = oy + fy * at, az = oz + fz * at;
    const m = umuzzle(u); pm.x = m.x; pm.y = m.y; pm.z = m.z;
    let des = null, locked = false;
    if (T.air) {
      // the chin gun and the rocket pods lay onto whatever the crosshair is on, no lock needed. With Hellfire selected the Longbow radar
      // locks the vehicle (ground or air) nearest the crosshair, within about 13° and 320 m.
      if (P.hsel === 1) { des = designate(ox, oy, oz, fx, fy, fz, .974, 320, o => !!(o.T.veh || o.T.air)); locked = lockStep(des, dt, LOCK_NEED.heli); }
      else { P.des = null; lockStep(null, dt, 1); }
      const tx = ax, ty = ay, tz = az;
      const rel = G.clamp(wrapA(Math.atan2(-(tx - pm.x), -(tz - pm.z)) - u.yaw), -2.1, 2.1), el2 = G.clamp(Math.atan2(ty - pm.y, Math.hypot(tx - pm.x, tz - pm.z)), -1.45, .35), ch = u.m.chin;
      ch.rotation.y += (rel - ch.rotation.y) * Math.min(1, dt * 16); ch.rotation.x = el2 + u.pit;
      const cg = Math.cos(el2), gyw = u.yaw + ch.rotation.y; gdir.x = -Math.sin(gyw) * cg; gdir.y = Math.sin(el2); gdir.z = -Math.cos(gyw) * cg;
      // rocket pods swing ±20° in azimuth and from 57° down to 29° up against the fuselage. That is wide enough that the nose-down attitude
      // of forward flight, or the lag of the airframe behind the sight in a turn, still lets rockets go where the crosshair is.
      const rx = tx, rz = tz;
      const ryw = u.yaw + G.clamp(wrapA(Math.atan2(-(rx - u.pos.x), -(rz - u.pos.z)) - u.yaw), -.35, .35), rpt = G.clamp(Math.atan2(ty - (u.pos.y - .6), Math.hypot(rx - u.pos.x, rz - u.pos.z)), -u.pit - 1.0, -u.pit + .5);
      const rc = Math.cos(rpt); rdir.x = -Math.sin(ryw) * rc; rdir.y = Math.sin(rpt); rdir.z = -Math.cos(ryw) * rc;
      if (P.hsel === 1) { if (!el.pip.hidden) el.pip.hidden = true; }
      else { const rr = castShot(u.pos.x, u.pos.y - .6, u.pos.z, rdir.x, rdir.y, rdir.z, 300); mark(el.pip, u.pos.x + rdir.x * rr.t, u.pos.y - .6 + rdir.y * rr.t, u.pos.z + rdir.z * rr.t); }
      showTgt(des, false, locked, '長弓雷達', locked ? (u.hf > 0 ? ' · 地獄火可發射' : ' · 地獄火用完') : '');
    } else {
      let gx = ax, gyy = ay, gz = az;
      if (cls === 'spaa') { des = designate(ox, oy, oz, fx, fy, fz, .955, 240, aloft); locked = lockStep(des, dt, LOCK_NEED.spaa); if (des) { gx = des.pos.x; gyy = uAimY(des); gz = des.pos.z; } showTgt(des, true, locked, '雷達'); }
      else if (cls === 'ifv') { des = designate(ox, oy, oz, fx, fy, fz, .985, 220, o => !!o.T.veh && !o.T.air); locked = lockStep(des, dt, LOCK_NEED.ifv); showTgt(des, false, locked, '飛彈導引', locked && u.pcd2 > 0 ? ' · 裝填中' : ''); }
      else { P.des = null; lockStep(null, dt, 1); }
      u.gpT = Math.atan2(gyy - u.pos.y - u.m.my, Math.hypot(gx - u.pos.x, gz - u.pos.z) - (u.m.pivot || 2));
      let gyw = u.tyaw;
      if (des && cls === 'spaa') { const bw = Math.atan2(-(gx - u.pos.x), -(gz - u.pos.z)); if (Math.abs(wrapA(bw - u.tyaw)) < .3) gyw = bw; }          // fire control lays the cannon onto the radar track
      const cg = Math.cos(u.gp); gdir.x = -Math.sin(gyw) * cg; gdir.y = Math.sin(u.gp); gdir.z = -Math.cos(gyw) * cg;
      if (!el.pip.hidden) el.pip.hidden = true;
      if (!des && !el.tgt.hidden) el.tgt.hidden = true;
    }
    if (T.air && !des && !el.tgt.hidden) el.tgt.hidden = true;
    const gr = castShot(pm.x, pm.y, pm.z, gdir.x, gdir.y, gdir.z, 500); mark(el.gun, pm.x + gdir.x * gr.t, pm.y + gdir.y * gr.t, pm.z + gdir.z * gr.t);
    u.pcd -= dt; u.pcd2 -= dt;
    if (!I.fire && !I.ads) return;
    const snd = (lp, dur, g) => G.audio.shot({ lp, dur, th: 70, g }, false), dx = gdir.x, dy = gdir.y, dz = gdir.z;
    if (I.fire && u.pcd <= 0) {
      if (cls === 'tank') {
        launchRocket(pm.x, pm.y, pm.z, dx, dy, dz, true, 'shell', 0, null); u.pcd = 3.6; u.brec = 1; stats.shots++; P.shake = Math.min(1.2, P.shake + .6); G.fx.light(0, pm.x, pm.y, pm.z, 5, .15); snd(500, .9, 1.2); u.recoil = 2.5;
        const rel = u.tyaw - u.yaw; u.spv += Math.cos(rel) * .5; u.srv -= Math.sin(rel) * .5;          // the hull rocks back from the shot
        for (let i = 0; i < 8; i++) { const a = Math.random() * 6.283; G.fx.spawn({ x: pm.x, y: u.pos.y + .5, z: pm.z, vx: Math.cos(a) * 6, vy: .6, vz: Math.sin(a) * 6, life: 1.2, s0: 1, s1: 3.5, a: .35, color: 0xa8987a, drag: 1.5 }); }
        hudVeh();
      } else if (cls === 'spaa') {          // 30 mm chain gun with proximity-fused rounds against aircraft
        pilotShot(u, dx + gauss() * .006, dy + gauss() * .006, dz + gauss() * .006, 30, 1.6, true); u.pcd = .075; u.brec = .25; P.shake = Math.min(.45, P.shake + .05); snd(1500, .16, .7);
      } else { const sp = cls === 'heli' ? .0045 : .004; pilotShot(u, dx + gauss() * sp, dy + gauss() * sp, dz + gauss() * sp, cls === 'ifv' ? 42 : 34, cls === 'ifv' ? 2.4 : 2.8); u.pcd = cls === 'ifv' ? .22 : .1; if (u.m.barrel) u.brec = .3; P.shake = Math.min(.5, P.shake + .07); snd(cls === 'ifv' ? 1300 : 2200, .2, .7); }
    }
    if (I.ads && u.pcd2 <= 0) {
      if (cls === 'tank') { pm.x += Math.cos(u.tyaw) * .25; pm.z -= Math.sin(u.tyaw) * .25; pilotShot(u, dx + gauss() * .004, dy + gauss() * .004, dz + gauss() * .004, 24, 0); u.pcd2 = .1; snd(3000, .14, .5); }
      else if (cls === 'ifv') {
        const tgt = locked ? des : null;          // locked: the missile is guided onto that vehicle; not locked: it flies straight along the gun
        if (!tgt) vehHint('未鎖定：飛彈直線飛行（準星停在敵方載具上約 0.7 秒就會鎖定）');
        launchRocket(pm.x + Math.cos(u.tyaw) * 1.0, pm.y + .2, pm.z - Math.sin(u.tyaw) * 1.0, dx, dy + .04, dz, true, 'atgm', 0, tgt); u.pcd2 = 6; stats.shots++; snd(800, .8, 1); hudVeh();
      } else if (cls === 'spaa') {
        if (!locked) { u.pcd2 = .4; G.audio.dry(); vehHint(des ? '雷達鎖定中，等鎖定完成再發射' : '雷達還沒鎖定：把準星移到直升機或無人機附近'); }
        else { u.pside = -(u.pside || 1); launchRocket(pm.x + Math.cos(u.tyaw) * 1.2 * u.pside, pm.y + .15, pm.z - Math.sin(u.tyaw) * 1.2 * u.pside, dx, dy + .06, dz, true, 'sam', 0, des); u.pcd2 = 4.5; stats.shots++; snd(700, .9, 1); hudVeh(); }
      } else if (P.hsel === 1) {          // Hellfire: needs a Longbow radar lock on a vehicle, then fire and forget
        const tg = locked ? des : null;
        if (u.hf <= 0) { u.pcd2 = .5; G.audio.dry(); vehHint('地獄火用完了：降落在我方停機坪補給'); }
        else if (!tg) { u.pcd2 = .4; G.audio.dry(); vehHint(des ? '長弓雷達鎖定中，等鎖定完成再發射' : '長弓雷達還沒鎖定：把準星移到敵方載具或直升機附近'); }
        else { u.hf--; u.pside = -(u.pside || 1); const s0 = u.pside * 1.1; launchRocket(u.pos.x + Math.cos(u.yaw) * s0, u.pos.y - .7, u.pos.z - Math.sin(u.yaw) * s0, ...hfDir(u, tg), true, 'hellfire', 0, tg); u.pcd2 = 1.1; stats.shots++; snd(700, .9, 1); hudVeh(); }
      } else {
        if (!(u.rk > 0)) { u.pcd2 = .5; G.audio.dry(); vehHint('火箭彈用完了：降落在我方停機坪補給'); }
        else {
          u.rk--; u.pside = -(u.pside || 1); const s0 = u.pside * 1.75;
          launchRocket(u.pos.x + Math.cos(u.yaw) * s0, u.pos.y - .6, u.pos.z - Math.sin(u.yaw) * s0, rdir.x + gauss() * .004, rdir.y + gauss() * .004, rdir.z + gauss() * .004, true, 'pod', 0, null); u.pcd2 = .2; stats.shots++; snd(900, .4, .8); hudVeh();
        }
      }
    }
  }

  /* ------------------------------------------------------------ explosions, grenades, smoke, rockets, flame, mortars */
  function explode(x, y, z, rad, dmg, mine, credit) {       // mine: thrown by your side; credit: the kill counts for you
    if (credit === undefined) credit = mine;
    const soft = M.id === 'assault' && !credit;          // AI explosives are less deadly to infantry in the big battle
    for (let i = 0; i < 6; i++) G.fx.spawn({ kind: 'add', x, y: y + .5, z, vx: G.rand(-3, 3), vy: G.rand(1, 5), vz: G.rand(-3, 3), life: G.rand(.25, .5), s0: G.rand(2, 3.5), s1: .5, a: 1, color: 0xffb060 });
    G.fx.spawn({ kind: 'add', x, y: y + .6, z, life: .12, s0: rad * 1.4, s1: rad * .6, a: 1, color: 0xfff0c0 });
    for (let i = 0; i < 10; i++) G.fx.spawn({ x: x + G.rand(-1, 1), y: y + .6, z: z + G.rand(-1, 1), vx: G.rand(-4, 4), vy: G.rand(1.5, 6), vz: G.rand(-4, 4), life: G.rand(1.8, 3.5), s0: G.rand(1.5, 2.5), s1: G.rand(5, 8), a: .6, color: 0x3a342e, drag: 1.2, fin: .05 });
    const g0 = groundY(x, z);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; G.fx.spawn({ x, y: g0 + .4, z, vx: Math.cos(a) * G.rand(4, 9), vy: G.rand(.3, 1.5), vz: Math.sin(a) * G.rand(4, 9), life: G.rand(.8, 1.6), s0: 1, s1: G.rand(3, 5), a: .4, color: 0x8a7a62, drag: 2 }); }
    if (y - g0 < 2) G.fx.scorch(x, z, rad * .5); G.fx.light(1, x, y + 1.2, z, 7, .3, 0xffa050);
    const pd = Math.hypot(x - P.pos.x, z - P.pos.z);
    G.audio.boom(pd, Math.sin(relAngle(x, z))); P.shake = Math.min(1.5, P.shake + G.clamp(1.6 - pd / 14, 0, 1.2));
    for (const u of units) {
      if (u.dead || u.team !== (mine ? 1 : 0)) continue;
      const d = Math.hypot(u.pos.x - x, uAimY(u) - y, u.pos.z - z);
      if (d < rad) { if (credit) hitMark(false); damageUnit(u, (dmg * (1 - d / rad) * 1.2 + 10) * (soft && u.T.cls === 'soldier' ? .45 : 1), false, u.pos.x - x, u.pos.z - z, credit, true); }
    }
    if (pd < rad && P.alive) hurtPlayer((mine ? .45 : 1) * (soft ? .6 : 1) * dmg * (1 - pd / rad) * .6, x, z);
  }
  /* small burst from an autocannon round: hurts people and light robots nearby, not armour */
  function blast(x, y, z, rad, dmg, team, credit) {
    G.fx.spawn({ kind: 'add', x, y, z, life: .12, s0: rad * .9, s1: .3, a: 1, color: 0xffc070 }); if (Math.random() < .5) G.fx.spawn({ x, y: y + .2, z, vy: 1.2, life: 1.1, s0: .8, s1: 2.6, a: .4, color: 0x4a443c });
    for (const u of units) {
      if (u.dead || u.team === team || u.T.rad > 1.2) continue;
      const d = Math.hypot(u.pos.x - x, uAimY(u) - y, u.pos.z - z); if (d < rad) damageUnit(u, dmg * (1 - d / rad), false, u.pos.x - x, u.pos.z - z, credit, true);
    }
    if (team === 1 && P.alive && !P.veh) { const pd = Math.hypot(P.pos.x - x, P.pos.y + .9 - y, P.pos.z - z); if (pd < rad) hurtPlayer(dmg * (1 - pd / rad) * .6, x, z); }
  }
  const nadeGeo = new THREE.SphereGeometry(.07, 10, 8), nadeMat = new THREE.MeshStandardMaterial({ color: G.col(0x2e3a22), roughness: .7 }), smokeMat = new THREE.MeshStandardMaterial({ color: G.col(0x8a8d8f), roughness: .6 });
  function throwNade(kind) {
    kind = kind || 'frag';
    if (state !== 'playing' || !P.alive || P.veh || nadeCd > 0 || (kind === 'smoke' ? P.smokes <= 0 : P.nades <= 0)) return;
    if (kind === 'smoke') P.smokes--; else P.nades--;
    nadeCd = .9; camera.getWorldDirection(fwd);
    const m = new THREE.Mesh(nadeGeo, kind === 'smoke' ? smokeMat : nadeMat); m.position.copy(camera.position).addScaledVector(fwd, .5); m.position.y -= .15; scene.add(m);
    nades.push({ m, kind, vx: fwd.x * 17 + P.vx, vy: fwd.y * 17 + 4.5, vz: fwd.z * 17 + P.vz, fuse: kind === 'smoke' ? 1.6 : 2.4 }); hudNade(); G.audio.click(0, 900);
  }
  function updateNades(dt) {
    nadeCd -= dt;
    for (let i = nades.length - 1; i >= 0; i--) {
      const n = nades[i], p = n.m.position; n.fuse -= dt; n.vy -= 15 * dt;
      const sp = Math.hypot(n.vx, n.vy, n.vz);
      if (sp > .01) {
        const h = G.rayWorld(p.x, p.y, p.z, n.vx / sp, n.vy / sp, n.vz / sp, sp * dt + .08);
        if (h) {
          const d = n.vx * h.nx + n.vy * h.ny + n.vz * h.nz;
          n.vx = (n.vx - 1.6 * d * h.nx) * .6; n.vy = (n.vy - 1.6 * d * h.ny) * .6; n.vz = (n.vz - 1.6 * d * h.nz) * .6;
          if (Math.abs(n.vy) < .7 && h.ny > .5) { n.vy = 0; n.vx *= .8; n.vz *= .8; }
        } else { p.x += n.vx * dt; p.y += n.vy * dt; p.z += n.vz * dt; }
      }
      { const gg = groundY(p.x, p.z) + .07; if (p.y < gg) p.y = gg; } n.m.rotation.x += dt * 8;
      if (n.fuse <= 0) {
        scene.remove(n.m); nades.splice(i, 1);
        if (n.kind === 'smoke') { smokes.push({ x: p.x, y: groundY(p.x, p.z) + 1.6, z: p.z, r: .5, t: 17, acc: 0 }); G.audio.flame(); }
        else explode(p.x, p.y, p.z, 8, 220, n.team !== 1, n.credit !== false && n.team !== 1);
      }
    }
  }
  function updateSmokes(dt) {
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i]; s.t -= dt; s.r = s.t > 3 ? Math.min(5.5, s.r + dt * 3.2) : 5.5 * Math.max(0, s.t) / 3;
      if (s.t > 2.5) { s.acc += dt * 9; while (s.acc > 1) { s.acc -= 1; const a = Math.random() * 6.283, d = Math.random() * s.r * .75; G.fx.spawn({ x: s.x + Math.cos(a) * d, y: s.y - .9 + Math.random() * 2.4, z: s.z + Math.sin(a) * d, vx: G.rand(-.3, .5), vy: G.rand(.1, .4), vz: G.rand(-.3, .3), life: 4.5, s0: 2.6, s1: 6.2, a: .85, color: 0xb9b8b0, fin: .15 }); } }
      if (s.t <= 0) smokes.splice(i, 1);
    }
  }
  const rocketGeo = new THREE.CylinderGeometry(.045, .045, .5, 8); rocketGeo.rotateX(Math.PI / 2);
  const rocketMat = new THREE.MeshStandardMaterial({ color: G.col(0x4c523a), roughness: .6 }), ZAX = new THREE.Vector3(0, 0, 1);
  const shellMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false });
  /* rocket: unguided · atgm: homes on a vehicle · sam: homes on aircraft, proximity fuse · shell: tank gun · pod: helicopter rockets.
     direct = extra damage to the vehicle or aircraft actually struck, on top of the blast. */
  const PROJ = {
    rocket: { sp0: 22, acc: 110, max: 70, rad: 6.5, dmg: 420, direct: 0, turn: 0, life: 5 },
    atgm: { sp0: 18, acc: 60, max: 55, rad: 5, dmg: 320, direct: 520, turn: 1.9, life: 7 },
    sam: { sp0: 30, acc: 120, max: 95, rad: 4, dmg: 150, direct: 560, turn: 3.4, life: 6, prox: 3.2 },
    shell: { sp0: 210, acc: 0, max: 210, rad: 5.5, dmg: 300, direct: 480, turn: 0, life: 2.4 },
    pod: { sp0: 40, acc: 80, max: 80, rad: 4.5, dmg: 200, direct: 160, turn: 0, life: 4 },
    hellfire: { sp0: 26, acc: 90, max: 120, rad: 6.5, dmg: 420, direct: 1450, turn: 3.4, life: 9, top: 1 }          // AH-64 anti-armour missile: climbs, then dives onto the thin roof armour
  };
  /* Hellfire leaves the rail along the nose for a lofted top attack; a close target below gets the missile pointed at it straight away */
  function hfDir(u, tg) {
    const tx = tg.pos.x - u.pos.x, ty = uAimY(tg) - u.pos.y, tz = tg.pos.z - u.pos.z, d = Math.hypot(tx, ty, tz) || 1;
    return d > 65 ? [-Math.sin(u.yaw), .05, -Math.cos(u.yaw)] : [tx / d, ty / d + .04, tz / d];
  }
  function launchRocket(x, y, z, dx, dy, dz, credit, kind, team, tg) {
    const K = PROJ[kind || 'rocket'], l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    const m = new THREE.Mesh(rocketGeo, K === PROJ.shell ? shellMat : rocketMat); m.position.set(x, y, z); m.quaternion.setFromUnitVectors(ZAX, tmp.set(dx, dy, dz)); scene.add(m);
    rockets.push({ m, dx, dy, dz, K, sp: K.sp0, life: K.life, team: team || 0, credit: credit !== false && !team, tg: tg || null });
    if (tg && !tg.dead && tg !== P.veh && tg.T) {          // the target's crew sees it coming: flares or a smoke screen, if they have them
      if (K.prox && tg.flares > 0 && Math.random() < (tg.team === 1 && M.id === 'assault' ? DIFF[mission.diff].flare : .45)) tg.flareT = G.rand(.4, .9);
      else if ((K === PROJ.atgm || K === PROJ.hellfire) && tg.vsmoke > 0 && Math.random() < (tg.team === 1 && M.id === 'assault' ? DIFF[mission.diff].flare * .7 : .35)) tg.smokeT = G.rand(.5, 1.1);
    }
    for (let i = 0; i < (K === PROJ.shell ? 3 : 6); i++) G.fx.spawn({ x: x - dx * .8, y: y - dy * .8, z: z - dz * .8, vx: -dx * G.rand(2, 7) + G.rand(-1, 1), vy: G.rand(0, 1.5), vz: -dz * G.rand(2, 7) + G.rand(-1, 1), life: 1.4, s0: .6, s1: 3, a: .6, color: 0xb0aca4, drag: 2 });
  }
  function updateRockets(dt) {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i], p = r.m.position, K = r.K; r.sp = Math.min(K.max, r.sp + K.acc * dt); r.life -= dt;
      if (r.tg) {          // steer toward the target, limited by how hard this missile can turn
        if (r.tg.dead || (r.K.turn && smokeBlocked(p.x, p.y, p.z, r.tg.pos.x, uAimY(r.tg), r.tg.pos.z) && Math.random() < dt * 4)) r.tg = null;          // lost in smoke
        else {
          const ex = r.tg.pos.x - p.x, ez = r.tg.pos.z - p.z, hd = Math.hypot(ex, ez), ey = uAimY(r.tg) + (K.top && hd > 45 && !r.tg.T.air ? Math.min(18, (hd - 45) * .35 + 6) : 0) - p.y, el2 = Math.hypot(ex, ey, ez) || 1, k = Math.min(1, K.turn * dt * 1.6);
          r.dx += (ex / el2 - r.dx) * k; r.dy += (ey / el2 - r.dy) * k; r.dz += (ez / el2 - r.dz) * k; const l = Math.hypot(r.dx, r.dy, r.dz) || 1; r.dx /= l; r.dy /= l; r.dz /= l;
          r.m.quaternion.setFromUnitVectors(ZAX, tmp.set(r.dx, r.dy, r.dz));
        }
      }
      const step = r.sp * dt, h = G.rayWorld(p.x, p.y, p.z, r.dx, r.dy, r.dz, step + .2); let hitT = h ? h.t : -1, hitU = null;
      for (const u of units) {
        if (u.dead || u.team === r.team) continue;
        const cx = u.pos.x - p.x, cy = uAimY(u) - p.y, cz = u.pos.z - p.z, tc = cx * r.dx + cy * r.dy + cz * r.dz; if (tc < 0 || tc > step + .5) continue;
        const rr = Math.max((u.T.hw || .4) + .4, r.tg === u && K.prox ? K.prox : 0); if (cx * cx + cy * cy + cz * cz - tc * tc < rr * rr && (hitT < 0 || tc < hitT)) { hitT = Math.max(0, tc - .3); hitU = u; }
      }
      if (r.team === 1 && P.alive && !P.veh) {
        const cx = P.pos.x - p.x, cy = P.pos.y + .9 - p.y, cz = P.pos.z - p.z, tc = cx * r.dx + cy * r.dy + cz * r.dz;
        if (tc >= 0 && tc <= step + .5 && cx * cx + cy * cy + cz * cz - tc * tc < .64 && (hitT < 0 || tc < hitT)) { hitT = Math.max(0, tc - .3); hitU = null; }
      }
      if (hitT >= 0 || r.life <= 0) {
        const t = hitT >= 0 ? hitT : 0, x = p.x + r.dx * t, y = p.y + r.dy * t, z = p.z + r.dz * t; scene.remove(r.m); rockets.splice(i, 1);
        if (hitU && r.own) r.own.lastHitT = clock;
        if (hitU && K.direct) {
          let zm = 1;          // armour zones: the front shrugs it off, the rear does not
          if (hitU.T.veh) {
            const hf = -r.dx * Math.sin(hitU.yaw) - r.dz * Math.cos(hitU.yaw), top = K.top && r.dy < -.35; zm = top ? 1.6 : hf < -.55 ? .7 : hf > .55 ? 1.6 : 1.1;
            if (r.credit && (top || hf > .55)) { score += 50; feed(50, top ? '頂部攻擊' : '命中後方裝甲', true); }
          }
          if (r.credit) hitMark(false); damageUnit(hitU, K.direct * zm * (hitU.T.rad > 1.2 ? (r.credit ? 1.5 : hitU.T.air ? .6 : 1) : .3), false, r.dx, r.dz, r.credit, true);
        }
        explode(x, y, z, K.rad, K.dmg, r.team === 0, r.credit); continue;
      }
      p.x += r.dx * step; p.y += r.dy * step; p.z += r.dz * step;
      if (K !== PROJ.shell) G.fx.spawn({ x: p.x - r.dx * .4, y: p.y - r.dy * .4, z: p.z - r.dz * .4, vy: .4, life: 1.2, s0: .35, s1: 1.8, a: .5, color: 0xc8c4bc });
      G.fx.spawn({ kind: 'add', x: p.x - r.dx * .3, y: p.y - r.dy * .3, z: p.z - r.dz * .3, life: .08, s0: K === PROJ.shell ? 1.1 : .7, s1: .2, a: 1, color: 0xffc070 });
    }
  }
  let flameSnd = 0;
  function flameTick(w, o, mx, my, mz) {       // one tick of the flamethrower: a short cone that ignites what it touches
    const st = w.st;
    for (let i = 0; i < 3; i++) G.fx.spawn({ kind: 'add', x: mx, y: my, z: mz, vx: fwd.x * G.rand(11, 16) + G.rand(-1.2, 1.2), vy: fwd.y * G.rand(11, 16) + G.rand(-.6, 1.6), vz: fwd.z * G.rand(11, 16) + G.rand(-1.2, 1.2), life: G.rand(.45, .75), s0: .28, s1: G.rand(1.6, 2.6), a: .85, color: [0xffb040, 0xff7a20, 0xffd870][i], drag: .9 });
    if (Math.random() < .4) G.fx.spawn({ x: mx + fwd.x * 6, y: my + fwd.y * 6 + .5, z: mz + fwd.z * 6, vx: fwd.x * 3, vy: 1.5, vz: fwd.z * 3, life: 1.6, s0: 1, s1: 3.5, a: .35, color: 0x25221f });
    G.fx.light(0, o.x + fwd.x * 3, o.y + fwd.y * 3, o.z + fwd.z * 3, 2.6, .12, 0xff8a30);
    for (const u of units) {
      if (u.dead || u.team !== 1) continue;
      const dx = u.pos.x - o.x, dy = uAimY(u) - o.y, dz = u.pos.z - o.z, d = Math.hypot(dx, dy, dz); if (d > st.r1 || d < .01) continue;
      if ((dx * fwd.x + dy * fwd.y + dz * fwd.z) / d < .955) continue;
      if (G.rayWorld(o.x, o.y, o.z, dx / d, dy / d, dz / d, d - .3)) continue;
      if (!u.T.robot) u.burn = 3.2;
      if (damageUnit(u, st.dmg * (u.T.robot ? .5 : 1), false, dx, dz, true, false)) continue;
      if (Math.random() < .25) hitMark(false);
    }
    if ((flameSnd -= 1) <= 0) { flameSnd = 3; G.audio.flame(); }
  }
  const ringGeo = new THREE.RingGeometry(6.4, 7, 48);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xea4a2d, transparent: true, opacity: .7, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
  function updateMortars(dt) {
    if ((M.id === 'survival' || M.id === 'defend') && W.n >= 3 && W.breakT <= 0 && P.alive) {
      mortarT -= dt;
      if (mortarT <= 0) {
        mortarT = G.rand(11, 19); const a = Math.random() * 6.283, r = Math.random() * 6;
        const ml = world.lim - 3, x = G.clamp(P.pos.x + Math.cos(a) * r, -ml, ml), z = G.clamp(P.pos.z + Math.sin(a) * r, -ml, ml);
        const m = new THREE.Mesh(ringGeo, ringMat); m.rotation.x = -Math.PI / 2; m.position.set(x, .09, z); scene.add(m);
        mortars.push({ m, x, z, t: 2.6 }); G.audio.whistle(2.6);
        if (!mortarTold) { mortarTold = true; radio('指揮部：迫擊砲來襲，離開紅圈！'); }
      }
    }
    ringMat.opacity = .5 + Math.sin(clock * 14) * .3;
    for (let i = mortars.length - 1; i >= 0; i--) { const o = mortars[i]; o.t -= dt; if (o.t <= 0) { scene.remove(o.m); mortars.splice(i, 1); explode(o.x, groundY(o.x, o.z), o.z, 7, 105, false); } }
  }

  /* ------------------------------------------------------------ missions: maps, objectives, squads, the four modes */
  const MODES = {
    survival: { name: '生存', desc: '獨自守住陣地，撐過一波比一波強的敵軍，包含機器狗、無人機與無人戰車。' },
    conquest: { name: '佔點', desc: '帶領小隊爭奪 A、B、C 三個據點。佔住的據點每秒得分，先到 300 分的一方獲勝。' },
    defend: { name: '守點', desc: '與小隊死守 B 點，撐過 5 波進攻。據點被敵軍完全佔領就失敗。' },
    intel: { name: '奪回機密物資', desc: '機密箱在敵方基地。拿到後帶回我方基地；途中陣亡箱子會掉在原地。' },
    assault: { name: '三階段攻防 · 24 對 24', desc: '雙方各 24 人，含戰車、輪式戰車與攻擊直升機。攻方要在兵力耗盡前依序攻下三道防線；可選進攻或防守，也能親自駕駛載具。地圖：斷脊高地或鐵砧防線。' }
  };
  const OWN_COL = [0x4ab4ff, 0xea4a2d], NEUT_COL = 0xe4dcc2, SQUAD = ['rifle', 'at', 'heavy', 'dog', 'drone'], SQUAD_X = ['rifle', 'at', 'rifle', 'dog', 'heavy'];
  const squadKind = i => i < 5 ? SQUAD[i] : SQUAD_X[(i - 5) % 5];
  const M = { id: 'survival', score: [0, 0], pts: [], t: 0, reinf: [0, 0], goalT: 0, ugvT: 0, squad: [], intel: null, over: false, markers: [], gear: [], level: 1, size: 5, sayT: -99, smokeT: -99,
    att: 0, ph: 0, tix: 0, sp: [null, null], ros: [[], []], smk: [-99, -99], hudT: 0 };
  const fields = { pts: [], intel: null, base: [], as: null };
  function computeFields() {
    const mk = p => { const f = G.nav.newField(); G.nav.compute(p.x, p.z, f); return f; };
    fields.pts = world.points.map(mk); fields.intel = mk(world.intel); fields.base = world.bases.map(mk);
    const mkw = p => { const f = G.nav.newField(); G.nav.compute(p.x, p.z, f, true); return f; };          // the same goal for something as wide as a tank
    fields.as = world.assault ? world.assault.phases.map(ph => ph.zones.map(z => ({ f: mk(z), fw: mkw(z) }))) : null;
    laneCache.clear();
  }
  function loadMap(id) {
    clearMission(); world.dispose(); world = G.buildWorld(scene, id); G.atmo.setup(world.atmo); vmScene.environment = scene.environment; computeFields(); G.nav.compute(P.pos.x, P.pos.z);
  }
  function addMarker(label, x, y, z) { const d = document.createElement('div'); d.className = 'om'; const b = document.createElement('b'); b.textContent = label; const s = document.createElement('span'); d.appendChild(b); d.appendChild(s); $('h-obj').appendChild(d); const mk = { el: d, dist: s, x, y, z, show: true }; M.markers.push(mk); return mk; }
  function makePoint(def, f, owner) {
    const g = new THREE.Group(), rr = def.r || 7, g0 = groundY(def.x, def.z); g.position.set(def.x, g0, def.z);
    const mat = new THREE.MeshBasicMaterial({ color: NEUT_COL, transparent: true, opacity: .65, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
    const rg = new THREE.RingGeometry(rr - .4, rr, 56, 1); if (G.terrain.on) { const pa = rg.attributes.position; for (let i = 0; i < pa.count; i++) pa.setZ(i, groundY(def.x + pa.getX(i), def.z - pa.getY(i)) - g0); }
    const ring = new THREE.Mesh(rg, mat); ring.rotation.x = -Math.PI / 2; ring.position.y = .1; g.add(ring);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(.08, 4.4, .08), new THREE.MeshStandardMaterial({ color: G.col(0x3a3d3f) })); pole.position.y = 2.2; g.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.0, .56, .03), new THREE.MeshStandardMaterial({ color: NEUT_COL, roughness: .85 })); flag.position.set(.54, 4, 0); g.add(flag);
    scene.add(g); M.gear.push(g);
    const p = { id: def.id, x: def.x, z: def.z, r: rr, f, owner, prog: owner === 0 ? 1 : owner === 1 ? -1 : 0, ring: mat, flag: flag.material, mk: addMarker(def.id, def.x, g0 + 4.6, def.z), n0: 0, n1: 0 };
    paintPoint(p); return p;
  }
  function paintPoint(p) { const c = p.owner < 0 ? NEUT_COL : OWN_COL[p.owner]; p.ring.color.setHex(c); p.flag.color.setHex(c); p.mk.el.className = 'om' + (p.owner === 0 ? ' own' : p.owner === 1 ? ' foe' : ''); }
  function clearMission() {
    clearUnits(); for (const n of nades) scene.remove(n.m); nades.length = 0; for (const m of mortars) scene.remove(m.m); mortars.length = 0; for (const r of rockets) scene.remove(r.m); rockets.length = 0; smokes.length = 0;
    for (const g of M.gear) scene.remove(g); M.gear.length = 0; M.markers.length = 0; $('h-obj').textContent = ''; M.pts.length = 0; M.squad.length = 0; M.intel = null; $('h-cap').hidden = true;
    P.veh = null; M.ros[0].length = 0; M.ros[1].length = 0; lockOn.u = null; el.lock.hidden = true; el.use.hidden = true; el.gun.hidden = el.pip.hidden = el.tgt.hidden = el.warn.hidden = true; G.audio.engine(null);
  }
  const goPlayer = (u, r) => { u.goal = { player: true, f: null, x: 0, z: 0, r }; };
  const goPoint = (u, p, r) => { u.goal = { player: false, f: p.f, x: p.x, z: p.z, r }; };
  function assignPoint(u) {
    let c = M.pts.filter(p => p.owner !== u.team); if (!c.length) c = M.pts;
    c = c.slice().sort((a, b) => Math.hypot(a.x - u.pos.x, a.z - u.pos.z) - Math.hypot(b.x - u.pos.x, b.z - u.pos.z));
    goPoint(u, Math.random() < .65 ? c[0] : c[Math.floor(Math.random() * c.length)], u.T.cls === 'ugv' ? 9 : 4.5);
  }
  /* ---- teammate brains: pick objectives, chase, fall back, and use grenades / smoke / rockets ---- */
  function say(t) { if (clock - M.sayT > 6) { M.sayT = clock; radio(t); } }
  function goPos(u, x, z, r) { if (!u.ff) u.ff = G.nav.newField(); G.nav.compute(x, z, u.ff); u.goal = { player: false, f: u.ff, x, z, r }; }
  function squadGoal(u) {          // the standing order for this unit in the current mission
    const c = u.T.cls;
    if (c === 'drone') { goPlayer(u, 3); return; }
    if (c === 'dog') {             // hunts whatever is closest to you
      let best = null, bd = 30;
      if (P.alive) for (const o of units) { if (o.dead || o.team !== 1 || o.T.cls === 'drone' || o.T.cls === 'ugv') continue; const d = Math.hypot(o.pos.x - P.pos.x, o.pos.z - P.pos.z); if (d < bd) { bd = d; best = o; } }
      if (best) goPos(u, best.pos.x, best.pos.z, 6); else goPlayer(u, 4.5);
      return;
    }
    if (M.id === 'conquest' && M.pts.length) {
      // score every point: take what is not ours, rush to defend what is under attack, do not all pile onto one
      let best = M.pts[0], bs = -1e9;
      for (const p of M.pts) {
        let n = 0; for (const o of M.squad) if (o && o !== u && !o.dead && !o.goal.player && o.goal.x === p.x && o.goal.z === p.z) n++;
        const sc = (p.owner !== 0 ? 3 : 0) + (p.owner === 0 && p.n1 > 0 ? 4.5 : 0) + (p.owner === 1 ? 1 : 0) + (p.prog < 1 && p.n0 > 0 ? 1 : 0) - Math.hypot(p.x - u.pos.x, p.z - u.pos.z) / 35 - n * 1.3;
        if (sc > bs) { bs = sc; best = p; }
      }
      goPoint(u, best, 4.5);
    } else if (M.id === 'defend' && M.pts.length) goPoint(u, M.pts[0], 5.5);
    else if (M.id === 'intel' && M.intel && !P.carry && u.slot % 2 === 1) u.goal = { player: false, f: fields.intel, x: world.intel.x, z: world.intel.z, r: 9 };   // half the squad pushes ahead
    else goPlayer(u, 5.5);
  }
  function think(u) {
    const cls = u.T.cls, hr = u.hp / u.maxHp, tg = u.target, b = world.bases[0];
    if (cls === 'soldier') {
      if (!u.retreat && hr < .35) {          // badly hurt: pop smoke and fall back to base until patched up
        u.retreat = true; u.goal = { player: false, f: fields.base[0], x: b.x, z: b.z, r: 6 };
        if (u.smokes > 0 && tg && tg !== PT) { u.smokes--; aiNade(u, 'smoke', u.pos.x + (tg.pos.x - u.pos.x) * .35, u.pos.z + (tg.pos.z - u.pos.z) * .35); say('隊友：我中彈了，放煙霧後撤！'); }
        return;
      }
      if (u.retreat) { if (hr > .7) u.retreat = false; else return; }
      if (M.id === 'intel' && P.carry && P.alive && P.hp < 60 && u.smokes > 0 && clock - M.smokeT > 12 && Math.hypot(P.pos.x - u.pos.x, P.pos.z - u.pos.z) < 18) {
        M.smokeT = clock; u.smokes--; aiNade(u, 'smoke', P.pos.x, P.pos.z - 4); say('隊友：煙霧掩護，快走！');
      }
      if (tg && tg !== PT) {                 // healthy and the enemy is out of good range: close in instead of waiting
        const d = Math.hypot(tg.pos.x - u.pos.x, tg.pos.z - u.pos.z), veh = tg.T.cls === 'ugv';
        let ok = d > u.T.pref * .9 && hr > .5 && tg.T.cls !== 'drone' && (!veh || u.rockets > 0);
        if (ok && M.id === 'defend' && M.pts.length && Math.hypot(tg.pos.x - M.pts[0].x, tg.pos.z - M.pts[0].z) > 24) ok = false;
        if (ok) { goPos(u, tg.pos.x, tg.pos.z, veh ? 26 : u.T.pref * .7); u.pursueT = 3; return; }
      }
      if (u.pursueT > 0) { u.pursueT -= 1.7; if (u.pursueT > 0) return; }     // keep heading for the last known position
    }
    squadGoal(u);
  }
  function clusterAt(o, r) { let n = 0; for (const q of units) if (!q.dead && q.team === o.team && Math.hypot(q.pos.x - o.pos.x, q.pos.z - o.pos.z) < r) n++; return n; }
  function alliesNear(team, x, z, r) { if (team === 0 && P.alive && Math.hypot(P.pos.x - x, P.pos.z - z) < r) return true; for (const q of units) if (!q.dead && q.team === team && Math.hypot(q.pos.x - x, q.pos.z - z) < r) return true; return false; }
  function aiNade(u, kind, tx, tz) {
    const ox = u.pos.x, oy = u.gy + 1.6 * u.T.sc, oz = u.pos.z, dx = tx - ox, dz = tz - oz, d = Math.hypot(dx, dz) || 1, t = G.clamp(d / 13, .7, 1.7), ty = groundY(tx, tz);
    const m = new THREE.Mesh(nadeGeo, kind === 'smoke' ? smokeMat : nadeMat); m.position.set(ox, oy, oz); scene.add(m);
    nades.push({ m, kind, vx: dx / t, vy: (ty + .1 - oy + 7.5 * t * t) / t, vz: dz / t, fuse: t + (kind === 'smoke' ? .15 : .45), credit: false, team: u.team }); u.recoil = 2.5;
  }
  const launchSnd = u => { const pd = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z); if (pd < 90) G.audio.shot({ lp: 900, dur: .5, th: 60, g: .7 / (1 + pd / 15) }, false); };
  /* infantry kit, either side: anti-air missile at aircraft, anti-tank missile at vehicles (rocket at a crowd), grenades at people behind cover */
  function useItems(u, tg, dist, tx, ty, tz) {
    const isP = tg === PT, veh = !isP && !!tg.T.veh, air = !isP && !!tg.T.air, n = isP ? 1 : clusterAt(tg, 5.5), mine = u.team === 0;
    if (u.sams > 0 && air && aloft(tg) && dist > 12) {
      const m = umuzzle(u), dx = tx - m.x, dy = ty - m.y, dz = tz - m.z, l = Math.hypot(dx, dy, dz) || 1;
      launchRocket(m.x, m.y + .3, m.z, dx / l, dy / l + .15, dz / l, false, 'sam', u.team, tg); u.sams--; u.itemCd = G.rand(8, 11); u.recoil = 2.5; launchSnd(u);
      if (mine) say('隊友：刺針飛彈，目標' + tg.T.name + '！'); return;
    }
    if (u.rockets > 0 && dist > 10 && !air && (veh || (n >= 3 && dist > 15)) && !alliesNear(u.team, tx, tz, 8)) {
      const m = umuzzle(u), dx = tx - m.x, dy = ty - m.y + .2, dz = tz - m.z, l = Math.hypot(dx, dy, dz) || 1;
      launchRocket(m.x, m.y + .15, m.z, dx / l, dy / l + (veh ? .06 : 0), dz / l, false, veh ? 'atgm' : 'rocket', u.team, veh ? tg : null); u.rockets--; u.itemCd = G.rand(4.5, 6.5); u.recoil = 2.5; launchSnd(u);
      if (mine) say(veh ? '隊友：反戰車飛彈，目標' + tg.T.name + '！' : '隊友：火箭彈！'); return;
    }
    if (u.nades > 0 && dist > 8 && dist < 26 && !air && (veh || n >= 2 || (!isP && tg.crouch > .5) || Math.random() < (M.id === 'assault' && u.team === 1 ? DIFF[mission.diff].nade : .12)) && !alliesNear(u.team, tx, tz, 8.5)) {
      aiNade(u, 'frag', tx, tz); u.nades--; u.itemCd = G.rand(6, 9); if (mine) say('隊友：手榴彈！'); return;
    }
    u.itemCd = G.rand(.8, 1.6);
  }
  /* a vehicle's heavy weapon: tank shell, wheeled vehicle missile (vehicles only), helicopter rocket pair */
  function vehMain(u, tg, dist, tx, ty, tz, facing) {
    const Wm = u.T.main, isP = tg === PT, hard = !isP && tg.T.rad > 1.2, air = !isP && !!tg.T.air;
    u.itemCd = G.rand(.5, 1.1);
    if (u.T.cls === 'heli' && hard && !air && u.hf > 0 && dist > 25 && dist < 240 && canSee(u.pos.x, u.pos.y - .7, u.pos.z, tx, ty, tz)) {
      u.hf--; u.pside = -(u.pside || 1); const s0 = u.pside * 1.1;
      launchRocket(u.pos.x + Math.cos(u.yaw) * s0, u.pos.y - .7, u.pos.z - Math.sin(u.yaw) * s0, ...hfDir(u, tg), false, 'hellfire', u.team, tg); rockets[rockets.length - 1].own = u;
      u.itemCd = G.rand(5, 8); const pd = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z); if (pd < 160) G.audio.shot({ lp: 700, dur: .8, th: 55, g: 1.1 / (1 + pd / 22) }, false); return;
    }
    if (!facing || (dist < Wm.min && !(hard && !air)) || dist > Wm.max) return;
    if (Wm.vs === 'veh' && !(hard && !air)) return;
    if (Wm.vs === 'air' && (!air || !aloft(tg) || (tg.T.cls === 'drone' && Math.random() < .6))) return;
    if (air && Wm.kind !== 'atgm' && Wm.kind !== 'sam') return;
    if (!hard && !isP && clusterAt(tg, 6) < 2 && Math.random() < .6) return;          // do not spend a shell on every lone rifleman
    if (alliesNear(u.team, tx, tz, 7.5)) return;
    const m = umuzzle(u), close = dist < 10, ox = close ? u.pos.x : m.x, oy = m.y, oz = close ? u.pos.z : m.z, gy = hard || air ? ty : (isP ? P.pos.y : 0) + .3;          // against people, aim at the ground under them
    if (!canSee(ox, oy, oz, tx, hard ? ty : ty, tz)) return;
    let dx = tx - ox, dy = gy - oy, dz = tz - oz; const l = Math.hypot(dx, dy, dz) || 1; dx = dx / l + gauss() * .012; dy = dy / l + gauss() * .008; dz = dz / l + gauss() * .012;
    if (Wm.kind === 'pod' && !(u.rk >= 2)) return;          // rocket pods empty
    if (Wm.kind === 'pod') { u.rk -= 2; const cy = Math.cos(u.yaw), sy = Math.sin(u.yaw); for (const sx of [-1, 1]) launchRocket(u.pos.x + cy * sx * 1.55, u.pos.y - .4, u.pos.z - sy * sx * 1.55, dx + gauss() * .01, dy, dz + gauss() * .01, false, 'pod', u.team, null); }
    else { const g = Wm.kind === 'atgm' || Wm.kind === 'sam'; launchRocket(ox, oy + (g ? .4 : 0), oz, dx, dy + (g ? .05 : 0), dz, false, Wm.kind, u.team, g ? tg : null); }
    rockets[rockets.length - 1].own = u;
    u.itemCd = G.rand(Wm.cd[0], Wm.cd[1]); u.recoil = 2.5; if (u.m.barrel && Wm.kind === 'shell') { u.brec = 1; u.spv += .4; }
    const pd = Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z); if (pd < 140) G.audio.shot({ lp: Wm.kind === 'shell' ? 500 : 900, dur: Wm.kind === 'shell' ? .9 : .5, th: 55, g: 1.1 / (1 + pd / 22) }, false);
    if (Wm.kind === 'shell') G.fx.spawn({ kind: 'add', x: ox, y: oy, z: oz, life: .1, s0: 3, s1: .8, a: 1, color: 0xffd9a0 });
  }

  /* ---- three-phase assault: 24 against 24 with armour and helicopters. Attackers take each line in turn before their tickets run out. ---- */
  const ROSTER = ['tank', 'tank', 'ifv', 'ifv', 'heli', 'spaa', 'rifle', 'rifle', 'super', 'rush', 'rush', 'heavy', 'heavy', 'marks', 'marks', 'at', 'at', 'at', 'at', 'aa', 'aa', 'dog', 'drone', 'rifle'];          // slot 8: one power-armour soldier a side (the player's side fields the first 23)
  /* difficulty tiers for the assault. acc / react: enemy spread and reaction time, pdmg: enemy damage to you, aiE / aiF: AI damage against your side / theirs,
     tixA / tixD: attacker tickets when you attack / defend, resp: enemy respawn time, arty: enemy barrages, flank: share of enemy infantry that flank,
     focus: how much the enemy prefers you as a target, nade: grenade eagerness, flare: chance their aircraft and armour dodge a missile, extra: an extra enemy helicopter */
  const DIFF = {
    normal: { name: '標準', desc: '敵我條件相同，熟悉載具與地圖用。', acc: 1, react: 1, pdmg: .55, aiE: .5, aiF: .6, tixA: 280, tixD: 160, resp: 1, arty: 0, flank: .12, focus: 1, nade: .12, flare: .4, bonus: 50, extra: 0 },
    hard: { name: '困難', desc: '敵軍更準、更快開火，會包抄側翼、呼叫砲擊、優先攻擊你的載具；攻方兵力較少。', acc: .76, react: .76, pdmg: .9, aiE: .63, aiF: .5, tixA: 190, tixD: 230, resp: .85, arty: 1, flank: .3, focus: .72, nade: .25, flare: .65, bonus: 45, extra: 0 },
    elite: { name: '精英', desc: '敵軍火力與判斷全面強化，砲擊更頻繁，敵方多一架攻擊直升機，飛彈常被熱焰彈與煙幕躲掉。', acc: .6, react: .6, pdmg: 1.15, aiE: .72, aiF: .45, tixA: 160, tixD: 280, resp: .7, arty: 2, flank: .42, focus: .58, nade: .36, flare: .85, bonus: 40, extra: 1 }
  };
  const DEPLOY = ['步兵', '主力戰車', '輪式戰車', '攻擊直升機', '防空輪車'], DEPLOY_UNIT = [null, 'tank', 'ifv', 'heli', 'spaa'], DEPLOY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'], PHASE_CN = ['一', '二', '三'];
  /* Three lanes (west, centre, east). Each ground unit belongs to one, by roster slot. A lane is a list of waypoints for each side and phase
     (map data: world.assault.lanes), optionally pinned to one objective, and for defenders a holding point on that lane's side of it.
     A waypoint counts as passed once the unit is within reach of it or already well past it toward the objective. */
  const laneCache = new Map(), LANE_V = { tank: [1, -1, 0], ifv: [-1, 0, 1], spaa: [0, 1, -1] };
  function lanePt(x, z, w) {          // a lane point moved onto open ground if it has to be, with its own flow field (cached per map)
    const key = x + ',' + z + (w ? 'w' : ''); let p = laneCache.get(key); if (p) return p;
    const N = G.nav, bl = w ? N.wide : N.blocked, mn = w ? N.wideMain : N.main, ok = k => k >= 0 && !bl[k] && mn[k];
    let sx = x, sz = z;
    if (!ok(N.idx(x, z))) search: for (let r = 1; r < 14; r++) for (let a = 0; a < 16; a++) { const nx = x + Math.cos(a * .3927) * r * N.cell, nz = z + Math.sin(a * .3927) * r * N.cell; if (ok(N.idx(nx, nz))) { sx = nx; sz = nz; break search; } }
    const f = N.newField(); N.compute(sx, sz, f, w); p = { x: sx, z: sz, f, w: !!w }; laneCache.set(key, p); return p;
  }
  function laneRoute(u, def) { const L = world.assault && world.assault.lanes, ph = L && L[M.ph]; if (!ph || u.lane == null || u.T.air) return null; return (def ? ph.def : ph.att)[u.lane + 1] || null; }
  function laneWp(u, def, z) {          // the next waypoint of this unit's lane it still has to pass, or null
    const rt = laneRoute(u, def); if (!rt || !z || (rt.zone >= 0 && M.pts[rt.zone] !== z)) return null;
    const wps = (u.T.veh && rt.vwp) || rt.wp || [], zd = Math.hypot(z.x - u.pos.x, z.z - u.pos.z);
    while ((u.wp || 0) < wps.length) { const w = wps[u.wp || 0]; if (Math.hypot(w[0] - u.pos.x, w[1] - u.pos.z) < (u.T.veh ? 10 : 7) || zd < Math.hypot(z.x - w[0], z.z - w[1]) * .5) u.wp = (u.wp || 0) + 1; else break; }
    return (u.wp || 0) < wps.length ? wps[u.wp || 0] : null;
  }
  function assaultGoal(u) {          // head for an objective of the current phase, each role stopping at its own distance
    const T = u.T, cls = T.cls, def = u.team !== M.att, rt = laneRoute(u, def); let z = u.zone;
    if (!z || z.done || z.ph !== M.ph) {
      const open = M.pts.filter(q => !q.done); if (!open.length) return;
      const pin = rt && rt.zone >= 0 ? M.pts[rt.zone] : null;
      let best = open[0], bs = 1e9;
      if (pin && !pin.done) best = pin;
      else for (const q of open) { let n = 0; for (const o of units) if (!o.dead && o.team === u.team && o.zone === q) n++; const sc = n * 14 + Math.hypot(q.x - u.pos.x, q.z - u.pos.z) * (def ? .3 : .6); if (sc < bs) { bs = sc; best = q; } }
      z = u.zone = best; u.flank = null; u.wp = 0;
    }
    const r = cls === 'soldier' ? (u.key === 'marks' ? (def ? 13 : 27) : u.key === 'heavy' || u.key === 'super' ? 9.5 : (u.key === 'at' || u.key === 'aa') ? 13 : u.gr) : cls === 'tank' ? (def ? 17 : 10) : cls === 'ifv' ? (def ? 14 : 8) : cls === 'spaa' ? (def ? 24 : 20) : cls === 'heli' ? 30 : cls === 'drone' ? 9 : 5;
    const wp = laneWp(u, def, z), w = !!T.veh;
    if (wp) { const p = lanePt(wp[0], wp[1], w); u.goal = { player: false, f: p.f, w, x: p.x, z: p.z, r: w ? 5 : 3, lane: true }; return; }
    if (rt) {
      if (def && rt.hold && (rt.zone == null || rt.zone < 0 || M.pts[rt.zone] === z)) { const p = lanePt(rt.hold[0], rt.hold[1], w); u.goal = { player: false, f: p.f, w, x: p.x, z: p.z, r: Math.min(r, 5) + 1 }; return; }
    } else if (u.flankSide && cls === 'soldier') {          // swing wide: a waypoint off to one side of the straight line, then the objective
      if (!u.flank) { const ddx = z.x - u.pos.x, ddz = z.z - u.pos.z, L = Math.hypot(ddx, ddz); if (L > 50) { const sd = u.flankSide * G.rand(30, 46), lm = world.lim - 8; u.flank = { x: G.clamp(u.pos.x + ddx * .55 - ddz / L * sd, -lm, lm), z: G.clamp(u.pos.z + ddz * .55 + ddx / L * sd, -lm, lm) }; } else u.flankSide = 0; }
      if (u.flank) { if (!(u.goal.f === u.ff && u.goal.x === u.flank.x && u.goal.z === u.flank.z)) goPos(u, u.flank.x, u.flank.z, 6); return; }
    }
    u.goal = { player: false, f: T.veh ? z.fw : z.f, w: !!T.veh, x: z.x, z: z.z, r };
  }
  function goVeh(u, x, z, r) {
    const g = u.goal; if (g && g.f === u.ff && g.r === r && Math.hypot(g.x - x, g.z - z) < 3) return;          // already on this errand
    if (!u.ff) u.ff = G.nav.newField(); G.nav.compute(x, z, u.ff, true); u.goal = { player: false, f: u.ff, w: true, x, z, r };
  }
  /* ground vehicles do not just park on the objective. Defenders take a firing position on the attackers' side and change it now and then;
     anyone with enemies inside the zone drives in to clear it (attackers only when they have the numbers); a vehicle with nothing to shoot for
     a few seconds goes after the nearest enemy close to the objective. */
  function vehThink(u, def, z) {
    if (!z || z.done || z.ph !== M.ph) return false;
    const T = u.T, foes = u.team === 0 ? z.n1 : z.n0, mine = u.team === 0 ? z.n0 : z.n1, step = 1.9;
    u.noTg = u.target ? 0 : (u.noTg || 0) + step; u.posT = (u.posT || 0) - step;
    const tg = u.target; if (tg !== u.lastTg) { u.lastTg = tg; u.engT = clock; }
    if (tg && clock - Math.max(u.engT, u.lastHitT || 0) > 10 && !(u.flankT > clock)) {
      const tx = tg === PT ? P.pos.x : tg.pos.x, tz = tg === PT ? P.pos.z : tg.pos.z, ty = tg === PT ? P.pos.y + 1 : uAimY(tg), dx = tx - u.pos.x, dz = tz - u.pos.z, d = Math.hypot(dx, dz) || 1, lm = world.lim - 6, nav = G.nav;
      let spot = null; const side0 = Math.random() < .5 ? 1 : -1;
      for (let k = 0; k < 6 && !spot; k++) {
        const sd = (k % 2 ? -side0 : side0) * (12 + Math.floor(k / 2) * 7), x = G.clamp(u.pos.x - dz / d * sd + dx / d * 4, -lm, lm), z = G.clamp(u.pos.z + dx / d * sd + dz / d * 4, -lm, lm), i = nav.idx(x, z);
        if (i >= 0 && !nav.wide[i] && nav.wideMain[i] && canSee(x, groundY(x, z) + (u.m.my || 2), z, tx, ty, tz)) spot = [x, z];
      }
      if (spot) { goVeh(u, spot[0], spot[1], 3); u.flankT = clock + 8; u.engT = clock; u.posT = 8; return true; }
      u.engT = clock;
    }
    if (foes > 0 && (def || mine >= foes)) { goVeh(u, z.x, z.z, 5); u.posT = 6; return true; }
    if (u.noTg > 6) {
      let best = null, bd = 1e9; const reach = def ? 55 : 80;
      for (const o of units) {
        if (o.dead || o.team === u.team || o.T.air || Math.hypot(o.pos.x - z.x, o.pos.z - z.z) > reach) continue;
        const d = Math.hypot(o.pos.x - u.pos.x, o.pos.z - u.pos.z); if (d < bd) { bd = d; best = o.pos; }
      }
      if (u.team === 1 && P.alive && !P.veh && Math.hypot(P.pos.x - z.x, P.pos.z - z.z) < reach && Math.hypot(P.pos.x - u.pos.x, P.pos.z - u.pos.z) < bd) best = P.pos;
      if (best) { goVeh(u, best.x, best.z, Math.min(T.pref * .45, 22)); u.posT = 8; u.noTg = 0; return true; }
    }
    if (def && u.posT <= 0) {
      const sp = M.sp[M.att], a = Math.atan2(sp.z - z.z, sp.x - z.x) + (u.lane != null ? -u.lane * .8 + G.rand(-.4, .4) : G.rand(-1.1, 1.1)), r = G.rand(12, 24), lm = world.lim - 6;
      goVeh(u, G.clamp(z.x + Math.cos(a) * r, -lm, lm), G.clamp(z.z + Math.sin(a) * r, -lm, lm), 4); u.posT = G.rand(18, 30); return true;
    }
    return u.posT > 0 && u.goal && u.goal.f === u.ff;
  }
  function thinkA(u) {
    const tg = u.target, def = u.team !== M.att, z = u.zone;
    if (u.T.veh && !u.T.air && !(z && !z.done && z.ph === M.ph && laneWp(u, def, z)) && vehThink(u, def, z)) return;
    if (u.T.cls === 'soldier') {
      const hr = u.hp / u.maxHp;
      if (u.flank && Math.hypot(u.flank.x - u.pos.x, u.flank.z - u.pos.z) < 9) { u.flank = null; u.flankSide = 0; }
      if (u.smokes > 0 && tg && tg !== PT) {
        // hit hard: smoke between you and the shooter. Attackers also screen the last stretch of open ground before the objective.
        const zd = z ? Math.hypot(z.x - u.pos.x, z.z - u.pos.z) : 0;
        if (hr < .45 && clock - u.lastHurt < 3) { u.smokes--; aiNade(u, 'smoke', u.pos.x + (tg.pos.x - u.pos.x) * .35, u.pos.z + (tg.pos.z - u.pos.z) * .35); if (u.team === 0) say('隊友：我中彈了，放煙霧！'); }
        else if (!def && z && zd > 20 && zd < 42 && clock - M.smk[u.team] > 10) { M.smk[u.team] = clock; u.smokes--; aiNade(u, 'smoke', u.pos.x + (z.x - u.pos.x) / zd * 13, u.pos.z + (z.z - u.pos.z) / zd * 13); if (u.team === 0) say('隊友：放煙霧掩護推進！'); }
      }
      if (tg && tg !== PT && !tg.T.air) {          // healthy and the enemy is out of good range: close in instead of waiting
        const d = Math.hypot(tg.pos.x - u.pos.x, tg.pos.z - u.pos.z), veh = !!tg.T.veh;
        let ok = d > u.T.pref * .9 && d < 40 && hr > .5 && (!veh || u.rockets > 0);          // chase only nearby enemies; far ones are left for the push on the objective
        if (ok && def && z && Math.hypot(tg.pos.x - z.x, tg.pos.z - z.z) > 30) ok = false;          // defenders do not wander off the objective
        if (ok) { goPos(u, tg.pos.x, tg.pos.z, veh ? 32 : u.T.pref * .7); u.pursueT = 3; return; }
      }
      if (u.pursueT > 0) { u.pursueT -= 1.9; if (u.pursueT > 0) return; }
    }
    assaultGoal(u);
  }
  function spawnSlot(team, i, first) {
    const sl = M.ros[team][i], T = UT[sl.key], sp = M.sp[team], att = team === M.att, dir = att ? 1 : -1, lim = world.lim, A = world.assault;          // dir: which way is "behind" this side
    let k = 0, x, z; for (let j = 0; j < i; j++) if (M.ros[team][j].key === sl.key) k++;
    const lane = T.air ? null : LANE_V[sl.key] ? LANE_V[sl.key][k % 3] : (i % 3) - 1;
    if (sl.key === 'tank') { x = sp.x + 10 + k * 8; z = sp.z - dir * 4; } else if (sl.key === 'ifv') { x = sp.x - 10 - k * 8; z = sp.z - dir * 4; } else if (sl.key === 'spaa') { x = sp.x + G.rand(-4, 4); z = sp.z - dir * 12; }
    else if (sl.key === 'heli') { const pad = A.pads[att ? 0 : 1]; x = pad.x + k * 14 * dir; z = pad.z; } else { x = sp.x + (A.lanes && lane != null ? lane * 10 + G.rand(-5, 5) : G.rand(-14, 14)); z = sp.z + dir * G.rand(0, 7); }
    if (first && !att && A.startDug && lane != null && !T.air) {          // the defenders begin the battle dug in on their lane's position; only reinforcements come from the rear
      const rt = A.lanes[M.ph] && A.lanes[M.ph].def[lane + 1], zn = A.phases[M.ph].zones[0], hp = rt && rt.hold ? rt.hold : [zn.x + lane * 9, zn.z];
      x = hp[0] + G.rand(-7, 7); z = hp[1] + G.rand(-6, 6);
    }
    const nav = G.nav, okAt = (px, pz) => { const k = nav.idx(px, pz); return k >= 0 && !(T.veh ? nav.wide : nav.blocked)[k] && (T.veh ? nav.wideMain : nav.main)[k]; };
    x = G.clamp(x, -lim, lim); z = G.clamp(z, -lim, lim);
    if (!T.air && !okAt(x, z)) for (let tries = 0; tries < 24; tries++) { const a = Math.random() * 6.283, r = 2 + tries * .8, nx = G.clamp(x + Math.cos(a) * r, -lim, lim), nz = G.clamp(z + Math.sin(a) * r, -lim, lim); if (okAt(nx, nz)) { x = nx; z = nz; break; } }
    const u = spawnUnit(sl.key, team, x, z);
    u.yaw = u.tyaw = att ? 0 : Math.PI; u.root.rotation.y = u.yaw; u.slot = i; u.thinkT = G.rand(.1, .7);
    if (sl.key === 'heli') { u.landT = first ? (team === 0 ? 12 : 6) : 5; u.pos.y = groundY(u.pos.x, u.pos.z) + 1.5; u.rpm = .15; } else if (!T.air) G.collide(u.pos, T.rad || .36, 1.7);
    u.lane = lane; u.wp = 0;
    if (T.cls === 'soldier' && Math.random() < (team === 1 ? DIFF[mission.diff].flank : .12)) { u.flankSide = Math.random() < .5 ? 1 : -1; if (A.lanes) { u.lane = u.flankSide; u.flankSide = 0; } }
    sl.u = u; sl.wait = false; assaultGoal(u); return u;
  }
  /* the enemy shells whichever objective your side is massing on */
  function updateArty(dt) {
    const D = DIFF[mission.diff]; if (!D.arty) return;
    M.artyT -= dt; if (M.artyT > 0) return;
    let best = null, bn = 1; for (const q of M.pts) if (!q.done && q.n0 + (q.prog > .2 && M.att === 0 ? 1 : 0) > bn) { bn = q.n0; best = q; }
    if (!best) { M.artyT = 4; return; }
    M.artyT = (D.arty > 1 ? 32 : 48) + G.rand(0, 12);
    const n = 5 + D.arty * 2; radio('指揮部：敵軍砲擊來襲，' + best.id + ' 點附近立刻找掩護！'); G.audio.whistle(2.4);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * best.r * 1.15, x = best.x + Math.cos(a) * r, z = best.z + Math.sin(a) * r; const m = new THREE.Mesh(ringGeo, ringMat); m.rotation.x = -Math.PI / 2; m.position.set(x, groundY(x, z) + .2, z); scene.add(m); mortars.push({ m, x, z, t: 2.8 + i * .55 }); }
  }
  function setPhase(ph, first) {
    const A = world.assault, defT = 1 - M.att; M.ph = ph;
    for (const q of M.pts) q.mk.show = false; M.pts.length = 0;
    A.phases[ph].zones.forEach((zd, i) => { const q = makePoint(zd, fields.as[ph][i].f, defT); q.fw = fields.as[ph][i].fw; q.ph = ph; q.done = false; q.prog = 0; M.pts.push(q); });
    M.sp[M.att] = A.att[ph]; M.sp[defT] = A.def[ph];
    for (const u of units) { u.zone = null; u.flank = null; u.flankSide = 0; u.pursueT = 0; u.thinkT = Math.random() * .8; }
    if (!first) {
      M.tix += DIFF[mission.diff].bonus; banner('PHASE ' + (ph + 1), '第' + PHASE_CN[ph] + '階段 · ' + A.phases[ph].name, 5);
      radio(M.att === 0 ? '指揮部：防線突破，增援兵力抵達（+' + DIFF[mission.diff].bonus + '）。下一個目標：' + A.phases[ph].name + '。' : '指揮部：我軍退到下一道防線「' + A.phases[ph].name + '」，重新佈防！');
    }
  }
  function startAssault() {
    const A = world.assault, D = DIFF[mission.diff]; M.att = mission.side === 'defend' ? 1 : 0; M.tix = M.att === 0 ? D.tixA : D.tixD; M.smk[0] = M.smk[1] = -99; M.hudT = 0; M.artyT = 45; M.warnT = 0; M.waveT = 14;
    setPhase(0, true);
    for (let t = 0; t < 2; t++) { const n = t === 0 ? 23 : 24; for (let i = 0; i < n; i++) { M.ros[t].push({ key: t === 1 && D.extra && i === 23 ? 'heli' : ROSTER[i], u: null, t: 0, wait: false }); spawnSlot(t, i, true); } }
    const sp = M.sp[0], back = M.att !== 0; P.pos.set(sp.x + 3, 0, sp.z + (back ? -6 : 6)); G.collide(P.pos, .36, 1.75); P.pos.y = P.camY = groundY(P.pos.x, P.pos.z); P.yaw = back ? Math.PI : 0; P.hx = P.pos.x; P.hz = P.pos.z;
    banner('ASSAULT · ' + D.name, (back ? '防守' : '進攻') + ' · 第一階段 · ' + A.phases[0].name, 5);
    radio(back ? '指揮部：敵軍裝甲部隊正在接近。守住 A 點，把他們的兵力耗光。' : '指揮部：全軍推進，拿下 A 點。靠近我方載具按 ' + keyName(B.use) + ' 可以上車，直升機 12 秒後起飛。');
  }
  function updateAssault(dt) {
    let inside = null;
    // the fallen come back at their side's current rear line; attacking infantry regroups and comes back in waves so the push lands together
    M.waveT -= dt; const wave = M.waveT <= 0; if (wave) M.waveT = 11;
    for (let t = 0; t < 2; t++) for (let i = 0; i < M.ros[t].length; i++) {
      const sl = M.ros[t][i]; if (sl.u && !sl.u.dead) continue;
      if (!sl.wait) { sl.wait = true; sl.t = (UT[sl.key].respawn || G.rand(8, 12)) * (t === 1 ? DIFF[mission.diff].resp : 1); }
      sl.t -= dt; if (sl.t <= 0 && (t !== M.att || UT[sl.key].respawn || wave)) spawnSlot(t, i, false);
    }
    for (const q of M.pts) {
      if (q.done) continue; let a = 0, d = 0;
      for (const u of units) { if (u.dead || u.T.air) continue; const dx = u.pos.x - q.x, dz = u.pos.z - q.z; if (dx * dx + dz * dz < q.r * q.r) { if (u.team === M.att) a++; else d++; } }
      if (P.alive && Math.hypot(P.pos.x - q.x, P.pos.z - q.z) < q.r && !(P.veh && P.veh.T.air)) { inside = q; if (!P.veh) { if (M.att === 0) a++; else d++; } }
      q.n0 = M.att === 0 ? a : d; q.n1 = M.att === 0 ? d : a;
      if (a > d) q.prog = Math.min(1, q.prog + dt * (.03 + .011 * Math.min(5, a - d))); else if (d > a) q.prog = Math.max(0, q.prog - dt * .025);
      if (q.prog >= 1) {
        q.done = true; q.owner = M.att; paintPoint(q); q.mk.show = false;
        if (M.att === 0) { feed(300, '攻下 ' + q.id + ' 點', false); score += 300; G.audio.kill(); }
        radio(M.att === 0 ? '指揮部：' + q.id + ' 點已攻下。' : '指揮部：' + q.id + ' 點失守！');
        if (M.pts.every(o => o.done)) {
          if (M.ph >= 2) { M.ph = 3; endMission(M.att === 0, M.att === 0 ? '任務完成' : '防線失守', M.att === 0 ? '三道防線全數攻破，敵軍指揮部已在我方手中。' : '指揮部被攻陷。優先用反戰車飛彈處理敵方戰車，別讓它們壓進據點。'); return; }
          setPhase(M.ph + 1, false); inside = null; break;
        }
      }
    }
    updateArty(dt);
    if (M.tix <= 0) { M.tix = 0; endMission(M.att !== 0, M.att === 0 ? '進攻失敗' : '防守成功', M.att === 0 ? '兵力耗盡，攻勢停在第' + PHASE_CN[Math.min(2, M.ph)] + '階段。帶著隊友一起進圈，並先打掉敵方載具。' : '敵軍兵力耗盡，防線守住了。'); return; }
    const cap = $('h-cap');
    if (inside && !inside.done) {
      cap.hidden = false; const f = $('h-cap-f'), mineUp = M.att === 0;
      $('h-cap-t').textContent = (inside.n0 === inside.n1 && inside.n0 ? '爭奪中 ' : mineUp ? (inside.n0 > inside.n1 ? '佔領中 ' : '遭敵軍壓制 ') : (inside.n1 > inside.n0 ? '據點正在失守 ' : '防守中 ')) + inside.id;
      f.style.width = Math.round(inside.prog * 100) + '%'; f.className = mineUp ? 'own' : 'foe';
    } else cap.hidden = true;
    M.hudT -= dt; if (M.hudT <= 0) { M.hudT = .5; hudMode(); }
  }

  function spawnSquad(i) {
    const b = world.bases[0], u = spawnUnit(squadKind(i), 0, b.x + ((i % 5) - 2) * 1.6 + G.rand(-.3, .3), b.z - 2 - (i % 2) * 1.5 - Math.floor(i / 5) * 1.7);
    u.slot = i; u.yaw = 0; M.squad[i] = u; squadGoal(u); return u;
  }
  function foeKind() { const r = Math.random(); if (r < .035 && !units.some(o => !o.dead && o.team === 1 && o.key === 'super')) return 'super'; return r < .42 ? 'rifle' : r < .62 ? 'rush' : r < .72 ? 'heavy' : r < .78 ? 'marks' : r < .91 ? 'dog' : 'drone'; }
  function spawnFoe(key, x, z) {
    const u = spawnUnit(key, 1, x + G.rand(-1.5, 1.5), z + G.rand(-1.5, 1.5));
    if (M.id === 'survival') goPlayer(u, 0);
    else if (M.id === 'defend') goPoint(u, M.pts[0], u.T.cls === 'ugv' ? 10 : 3.5);
    else if (M.id === 'conquest') assignPoint(u);
    else if (P.carry) goPlayer(u, 0); else u.goal = { player: false, f: fields.intel, x: world.intel.x, z: world.intel.z, r: G.rand(3, 11) };
    return u;
  }
  function startMission() {
    clearMission(); M.id = mission.mode; M.score[0] = M.score[1] = 0; M.t = 0; M.reinf[0] = 8; M.reinf[1] = 5; M.goalT = 3; M.ugvT = 70; M.over = false; M.level = 1; M.size = 5; M.sayT = -99; M.smokeT = -99;
    W.n = 0; W.queue = []; W.breakT = 0;
    if (M.id === 'assault') { startAssault(); hudMode(); return; }
    const squadMode = M.id !== 'survival', b0 = world.bases[0], b1 = world.bases[1];
    if (squadMode) { P.pos.set(b0.x, 0, b0.z); for (let i = 0; i < M.size; i++) spawnSquad(i); } else P.pos.set(world.start.x, 0, world.start.z);
    P.yaw = squadMode ? 0 : world.start.yaw; P.hx = P.pos.x; P.hz = P.pos.z;
    if (M.id === 'survival') startBreak(4, true);
    else if (M.id === 'conquest') {
      world.points.forEach((p, i) => M.pts.push(makePoint(p, fields.pts[i], -1)));
      for (const u of M.squad) squadGoal(u);
      for (let i = 0; i < 7; i++) spawnFoe(foeKind(), b1.x + G.rand(-6, 6), b1.z + G.rand(-2, 3));
      banner('CONQUEST', '佔領 A · B · C', 4); radio('指揮部：三個據點都還沒人佔，動作要快。');
    } else if (M.id === 'defend') {
      M.pts.push(makePoint(world.points[1], fields.pts[1], 0)); for (const u of M.squad) squadGoal(u);
      P.pos.set(world.points[1].x + 2, 0, world.points[1].z + 6); P.hx = P.pos.x; P.hz = P.pos.z; startBreak(8, true);
    } else {
      const it = world.intel, g = new THREE.Group(); g.position.set(it.x, groundY(it.x, it.z), it.z);
      const box = new THREE.Mesh(new THREE.BoxGeometry(.7, .45, .5), new THREE.MeshStandardMaterial({ color: G.col(0x2c3a2a), roughness: .6 })); box.position.y = .25; g.add(box);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(.72, .08, .52), new THREE.MeshStandardMaterial({ color: 0xf1c232, emissive: 0xf1c232, emissiveIntensity: .8, roughness: .5 })); strip.position.y = .3; g.add(strip);
      const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.tex.soft, color: 0xf1c232, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: .5 })); beam.scale.set(1.4, 7, 1); beam.position.y = 3.4; g.add(beam);
      scene.add(g); M.gear.push(g);
      M.intel = { g, x: it.x, z: it.z, home: true, backT: 0, mk: addMarker('機密', it.x, groundY(it.x, it.z) + 1.6, it.z), base: addMarker('基地', b0.x, groundY(b0.x, b0.z) + 2, b0.z) }; M.intel.base.show = false; M.intel.base.el.classList.add('own');
      for (let i = 0; i < 8; i++) spawnFoe(foeKind(), it.x + G.rand(-9, 9), it.z + G.rand(-5, 8));
      banner('RECOVERY', '奪回機密物資', 4); radio('指揮部：機密箱在北面敵方基地，拿到就往回跑。');
    }
    hudMode();
  }
  function updateCapture(dt) {
    let inside = null;
    for (const p of M.pts) {
      let n0 = 0, n1 = 0;
      for (const u of units) { if (u.dead || u.T.cls === 'drone') continue; const dx = u.pos.x - p.x, dz = u.pos.z - p.z; if (dx * dx + dz * dz < p.r * p.r) { if (u.team) n1++; else n0++; } }
      if (P.alive && Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < p.r) { n0++; inside = p; }
      p.n0 = n0; p.n1 = n1; const diff = n0 - n1;
      if (diff) p.prog = G.clamp(p.prog + Math.sign(diff) * dt * (.09 + .035 * Math.min(3, Math.abs(diff))), -1, 1);
      const was = p.owner;
      if (p.prog >= 1) p.owner = 0; else if (p.prog <= -1) p.owner = 1; else if ((p.owner === 0 && p.prog <= 0) || (p.owner === 1 && p.prog >= 0)) p.owner = -1;
      if (p.owner !== was) {
        paintPoint(p);
        if (p.owner === 0) { feed(150, '佔領 ' + p.id + ' 點', false); score += 150; radio('指揮部：' + p.id + ' 點已在我方手中。'); }
        else if (p.owner === 1) radio('指揮部：敵軍佔領了 ' + p.id + ' 點！'); else if (was === 0) radio('指揮部：' + p.id + ' 點正在失守！');
        hudMode();
      }
    }
    const cap = $('h-cap');
    if (inside && Math.abs(inside.prog) < 1 || (inside && inside.owner !== 0)) {
      cap.hidden = false; $('h-cap-t').textContent = (inside.n1 > inside.n0 ? '據點遭壓制 ' : inside.n1 === inside.n0 && inside.n1 ? '爭奪中 ' : '佔領中 ') + inside.id;
      const f = $('h-cap-f'); f.style.width = Math.round(Math.abs(inside.prog) * 100) + '%'; f.className = inside.prog >= 0 ? 'own' : 'foe';
    } else cap.hidden = true;
  }
  function playerDown() {
    if (M.id === 'survival') { die(); return; }
    P.alive = false; P.respawnT = M.id === 'assault' ? 7 : 5; vmRoot.visible = false; el.scope.hidden = true; el.lock.hidden = true; el.use.hidden = true; lockOn.u = null; I.fire = false; W.shownBreak = -1;
    if (M.id === 'assault' && M.att === 0) M.tix--;
    if (P.carry) { P.carry = false; const it = M.intel; it.x = P.pos.x; it.z = P.pos.z; it.g.position.set(it.x, groundY(it.x, it.z), it.z); it.g.visible = true; it.home = false; it.backT = 25; it.mk.show = true; it.base.show = false; it.mk.x = it.x; it.mk.z = it.z; radio('指揮部：機密箱掉了，25 秒內撿回來！'); for (const u of units) if (u.team === 1 && !u.dead) u.goal = { player: false, f: fields.intel, x: world.intel.x, z: world.intel.z, r: G.rand(3, 11) }; }
    hudMode();
  }
  function respawnPlayer() {
    const asl = M.id === 'assault', b = asl ? M.sp[0] : world.bases[0], back = asl && M.att !== 0;
    P.pos.set(b.x + G.rand(-2, 2), 0, b.z + (asl ? (back ? -5 : 5) : 0)); G.collide(P.pos, .36, 1.75); P.pos.y = P.camY = groundY(P.pos.x, P.pos.z); P.vx = P.vy = P.vz = 0; P.yaw = back ? Math.PI : 0; P.pitch = 0; P.hp = 100; P.alive = true; P.stance = 0; P.lean = 0; P.leanOff = 0; P.hx = P.pos.x; P.hz = P.pos.z; P.lastHurt = -99;
    for (const w of inv) { w.ammo = w.st.mag; w.reserve = w.def.reserve; w.reloadT = 0; } P.nades = 2; P.smokes = 2; vmRoot.visible = true; el.banner.classList.remove('on'); shownHp = -1; hudHp(); hudAmmo(); hudNade(); hudStance();
    if (asl && P.deploy) {          // take over the vehicle you asked for: one in the field (even in the air), or bring its slot back now
      const d = deployVeh(); let v = d && d.v;
      if (!v && d && d.sl) v = spawnSlot(0, d.i, false);
      if (v) { if (v.T.air) { v.landT = 0; if (agl(v) > 3) v.rpm = 1; } enterVeh(v); radio('指揮部：你已接手' + v.T.name + '。'); }
      else radio('指揮部：目前沒有可用的' + DEPLOY[P.deploy] + '，先以步兵部署。');
      P.deploy = 0;
    }
  }
  /* the vehicle you asked to deploy in: one alive in the field, or the roster slot that will bring the next one (and how long that takes) */
  function deployVeh() {
    const k = DEPLOY_UNIT[P.deploy]; if (!k) return null;
    const v = units.find(u => !u.dead && u.team === 0 && u.key === k); if (v) return { v, wait: 0 };
    let best = null;
    M.ros[0].forEach((sl, i) => { if (sl.key !== k || (sl.u && !sl.u.dead)) return; const w = sl.wait ? Math.max(0, sl.t) : (UT[k].respawn || 10); if (!best || w < best.wait) best = { sl, i, wait: w }; });
    return best;
  }
  function updateMode(dt) {
    if (M.over) return; M.t += dt;
    if (!P.alive) {
      P.respawnT -= dt;
      const dv = M.id === 'assault' && P.deploy ? deployVeh() : null, vw = dv ? dv.wait : 0, s = Math.ceil(Math.max(P.respawnT, vw));          // a vehicle still being rebuilt holds your deployment until it is ready
      if (s !== W.shownBreak && s > 0) {
        W.shownBreak = s;
        if (M.id === 'assault') { banner('陣亡 · ' + s + ' 秒後部署', '部署為 ' + DEPLOY[P.deploy] + (vw > P.respawnT ? '（整補中）' : ''), 0); el.hint.textContent = (I.touch ? '點下方按鈕選擇部署方式' : '按 1 步兵 · 2 戰車 · 3 輪式戰車 · 4 直升機 · 5 防空輪車') + (vw > P.respawnT ? ' · ' + DEPLOY[P.deploy] + '整補完成才會部署' : ''); }
        else banner('陣亡', s + ' 秒後重新部署', 0);
      }
      camera.position.y += (P.pos.y + .35 - camera.position.y) * Math.min(1, dt * 3); camera.rotation.z += (.5 - camera.rotation.z) * Math.min(1, dt * 3);
      if (P.respawnT <= 0 && (!dv || dv.wait <= 0)) respawnPlayer();
    }
    if (M.id === 'survival') { updateWaves(dt); return; }
    if (M.id === 'assault') { updateAssault(dt); return; }
    // difficulty climbs with time (or waves); the squad grows with it, up to ten
    const lv = Math.min(6, M.id === 'defend' ? Math.max(1, W.n) : 1 + Math.floor(M.t / (M.id === 'conquest' ? 70 : 60)) + (P.carry ? 1 : 0));
    if (lv > M.level) { M.level = lv; M.size = Math.min(10, 4 + lv); M.reinf[0] = Math.min(M.reinf[0], 1); radio('指揮部：敵軍增兵，我方增援同步抵達，小隊擴編為 ' + M.size + ' 員。'); }
    // squad members come back at base
    M.reinf[0] -= dt;
    if (M.reinf[0] <= 0) { M.reinf[0] = M.id === 'conquest' ? 5 : 9; for (let i = 0; i < M.size; i++) if (!M.squad[i] || M.squad[i].dead) { spawnSquad(i); hudMode(); break; } }
    if (M.id === 'conquest') {
      updateCapture(dt);
      let o0 = 0, o1 = 0; for (const p of M.pts) { if (p.owner === 0) o0++; else if (p.owner === 1) o1++; }
      const s0 = Math.floor(M.score[0]), s1 = Math.floor(M.score[1]); M.score[0] += o0 * dt * .9; M.score[1] += o1 * dt * .9;
      if (Math.floor(M.score[0]) !== s0 || Math.floor(M.score[1]) !== s1) hudMode();
      M.reinf[1] -= dt; if (M.reinf[1] <= 0) { M.reinf[1] = 4.5; if (teamAlive(1) < 8 + M.level) { const b = world.bases[1]; spawnFoe(foeKind(), b.x + G.rand(-6, 6), b.z); } }
      M.ugvT -= dt; if (M.ugvT <= 0) { M.ugvT = 122 - M.level * 12; if (!units.some(u => !u.dead && u.key === 'ugv')) { const b = world.bases[1]; spawnFoe('ugv', b.x, b.z + 2); radio('指揮部：敵方無人戰車進場，用火箭筒或手榴彈處理。'); } }
      M.goalT -= dt; if (M.goalT <= 0) { M.goalT = 3; for (const u of units) { if (u.dead || u.goal.player) continue; const p = M.pts.find(q => q.x === u.goal.x && q.z === u.goal.z); if (p && p.owner === u.team && Math.abs(p.prog) >= 1 && Math.random() < .6) assignPoint(u); } }
      if (M.score[0] >= 300) endMission(true, '任務完成', '三個據點的控制權在你手上。'); else if (M.score[1] >= 300) endMission(false, '任務失敗', '敵軍先拿到 300 分。多佔一個據點、少死一次都能逆轉。');
    } else if (M.id === 'defend') {
      updateCapture(dt); updateWaves(dt);
      if (M.pts[0].owner === 1) endMission(false, '據點失守', 'B 點被敵軍完全佔領。留在圈內的人數比敵人多，進度才不會掉。');
    } else {
      const it = M.intel, b = world.bases[0];
      M.reinf[1] -= dt; if (M.reinf[1] <= 0) { M.reinf[1] = 7; if (teamAlive(1) < 8 + M.level) { const e = world.bases[1]; spawnFoe(foeKind(), e.x + G.rand(-8, 8), e.z); } }
      M.ugvT -= dt; if (M.ugvT <= 0 && M.level >= 3) { M.ugvT = 100; if (!units.some(u => !u.dead && u.key === 'ugv')) { const e = world.bases[1]; spawnFoe('ugv', e.x, e.z + 2); radio('指揮部：敵方無人戰車出動，火箭兵會優先處理。'); } }
      if (P.carry) {
        if (Math.hypot(P.pos.x - b.x, P.pos.z - b.z) < 5) endMission(true, '任務完成', '機密箱已送回基地。');
      } else {
        if (!it.home) { it.backT -= dt; if (it.backT <= 0) { it.home = true; it.x = world.intel.x; it.z = world.intel.z; it.g.position.set(it.x, groundY(it.x, it.z), it.z); it.mk.x = it.x; it.mk.z = it.z; radio('指揮部：機密箱被敵軍收回基地了。'); } }
        if (P.alive && Math.hypot(P.pos.x - it.x, P.pos.z - it.z) < 1.8) {
          P.carry = true; it.g.visible = false; it.mk.show = false; it.base.show = true; feed(300, '取得機密箱', false); score += 300; G.audio.kill(); radio('指揮部：拿到了！帶回南面基地，敵軍會全部追過來。');
          for (const u of units) if (u.team === 1 && !u.dead) goPlayer(u, 0); hudMode();
        }
      }
      it.g.rotation.y += dt * .8;
    }
  }
  function hudMode() {
    const k = $('h-mk');
    if (M.id === 'assault') {
      k.textContent = '階段'; el.wave.textContent = Math.min(3, M.ph + 1) + ' / 3';
      el.left.textContent = '攻方兵力 ' + Math.max(0, M.tix) + ' · ' + M.pts.map(q => q.id + ' ' + (q.done ? '已攻下' : Math.round(q.prog * 100) + '%')).join(' · ') + ' · 我方 ' + (teamAlive(0) + (P.alive && !P.veh ? 1 : 0)) + ' · 敵方 ' + teamAlive(1);
    } else if (M.id === 'survival' || M.id === 'defend') { k.textContent = '波次'; el.wave.textContent = (W.n || '–') + (M.id === 'defend' ? ' / 5' : ''); el.left.textContent = '殘敵 ' + (W.queue.length + teamAlive(1)) + (M.id === 'defend' ? ' · 小隊 ' + teamAlive(0) : ''); }
    else if (M.id === 'conquest') { k.textContent = '比分'; el.wave.textContent = Math.floor(M.score[0]) + ' : ' + Math.floor(M.score[1]); el.left.textContent = M.pts.map(p => p.id + (p.owner === 0 ? ' 我方' : p.owner === 1 ? ' 敵方' : ' 中立')).join(' · ') + ' · 小隊 ' + teamAlive(0); }
    else { k.textContent = '任務'; el.wave.textContent = P.carry ? '送回基地' : '奪取機密'; el.left.textContent = P.carry ? '攜帶中' : (M.intel && !M.intel.home ? '機密箱掉落中' : '機密箱在敵方基地'); }
    el.score.textContent = score;
  }
  const pv3 = new THREE.Vector3();
  function updateMarkers() {
    const w = lastW, h = lastH;
    for (const m of M.markers) {
      if (!m.show) { if (!m.el.hidden) m.el.hidden = true; continue; }
      if (m.el.hidden) m.el.hidden = false;
      pv3.set(m.x, m.y, m.z).project(camera); let x = (pv3.x * .5 + .5) * w, y = (1 - (pv3.y * .5 + .5)) * h;
      if (pv3.z > 1) { x = w - x; y = h - 40; }
      x = G.clamp(x, 44, w - 44); y = G.clamp(y, 70, h - 110);
      m.el.style.transform = 'translate(' + x.toFixed(0) + 'px,' + y.toFixed(0) + 'px)'; m.dist.textContent = Math.round(Math.hypot(m.x - P.pos.x, m.z - P.pos.z)) + 'm';
    }
  }

  /* ------------------------------------------------------------ waves (survival and defend) */
  const DIRN = { N: '北面', S: '南面', E: '東面', W: '西面', NE: '東北角', NW: '西北角', SE: '東南角', SW: '西南角' };
  function startBreak(sec, first) {
    W.breakT = sec; W.shownBreak = -1;
    if (!first) {
      for (const w of inv) w.reserve = w.def.reserve;
      P.nades = Math.min(3, P.nades + 1); P.smokes = Math.min(3, P.smokes + 1); P.hp = 100; const bonus = W.n * 100; score += bonus;
      feed(bonus, '波次肅清 · 彈藥已補給', false); hudAmmo(); hudNade(); hudHp(); hudMode();
      if (M.id === 'defend') {       // fresh hands and full pouches between waves
        M.size = Math.min(10, 5 + W.n);
        for (let i = 0; i < M.size; i++) { const q = M.squad[i]; if (!q || q.dead) spawnSquad(i); else if (q.T.cls === 'soldier') { q.nades = 2; q.smokes = 1; if (q.key === 'at') q.rockets = 4; q.hp = q.maxHp; } }
        radio('指揮部：增援抵達，小隊現有 ' + teamAlive(0) + ' 員。');
      }
    }
  }
  function startWave(n) {
    W.n = n; const def = M.id === 'defend', total = Math.min((def ? 8 : 5) + n * 3, 38); W.maxAlive = Math.min((def ? 7 : 4) + n, I.touch ? 8 : 12); W.queue = [];
    for (let i = 0; i < total; i++) { const r = Math.random(); W.queue.push(n >= 2 && r < .24 ? 'rush' : n >= 3 && r < .34 ? 'heavy' : n >= 4 && r < .42 ? 'marks' : n >= 2 && r < .56 ? 'dog' : n >= 3 && r < .66 ? 'drone' : 'rifle'); }
    if (n >= (def ? 4 : 5)) W.queue.splice(Math.floor(W.queue.length / 2), 0, 'ugv');
    if (n >= (def ? 3 : 4)) for (let k = n >= 9 ? 2 : 1; k > 0; k--) W.queue.splice(Math.floor(W.queue.length * (.3 + .4 * Math.random())), 0, 'super');          // power armour from the fourth wave (third in defence), two from the ninth
    const keys = n < 3 ? ['N', 'S', 'E', 'W'] : Object.keys(world.spawns);
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)), t = keys[i]; keys[i] = keys[j]; keys[j] = t; }
    W.groups = keys.slice(0, n < 2 ? 1 : n < 5 ? 2 : 3); W.spawnT = .6;
    banner('WAVE ' + (n < 10 ? '0' + n : n), '第 ' + n + ' 波來襲', 3.2); radio('指揮部：敵軍自' + W.groups.map(g => DIRN[g]).join('、') + '接近'); hudMode();
  }
  function spawnOne() {
    let pool = W.groups.filter(g => { const p = world.spawns[g][0]; return Math.hypot(p[0] - P.pos.x, p[1] - P.pos.z) > 26; });
    if (!pool.length) { let bd = -1; for (const g in world.spawns) { const p = world.spawns[g][0], d = Math.hypot(p[0] - P.pos.x, p[1] - P.pos.z); if (d > bd) { bd = d; pool = [g]; } } }
    const pts = world.spawns[pool[Math.floor(Math.random() * pool.length)]], p = pts[Math.floor(Math.random() * pts.length)];
    spawnFoe(W.queue.pop(), p[0], p[1]); hudMode();
  }
  function updateWaves(dt) {
    if (W.breakT > 0) {
      W.breakT -= dt; const s = Math.ceil(W.breakT);
      if (P.alive && s !== W.shownBreak && s > 0) { W.shownBreak = s; banner(W.n ? '補給完成 · 下一波' : '準備接敵', String(s), 0); }
      if (W.breakT <= 0) startWave(W.n + 1);
      return;
    }
    const alive = teamAlive(1);
    if (W.queue.length && alive < W.maxAlive) { W.spawnT -= dt; if (W.spawnT <= 0) { spawnOne(); W.spawnT = G.rand(.5, 1.5); } }
    if (!W.queue.length && alive === 0 && W.n > 0) { if (M.id === 'defend' && W.n >= 5) endMission(true, '任務完成', 'B 點守住了，五波進攻全數擊退。'); else startBreak(M.id === 'defend' ? 10 : 8, false); }
  }

  /* ------------------------------------------------------------ run control */
  function resetRun() {
    P.vx = P.vy = P.vz = 0; P.pitch = 0; P.hp = 100; P.alive = true; P.carry = false; P.stance = 0; P.lean = 0; P.leanOff = 0; P.proneT = 0; P.onGround = true; P.eye = 1.62; P.camY = 0; P.lastHurt = -99; P.lastShot = -99;
    P.ads = 0; P.kick = P.kickY = P.rec = P.bloom = P.shake = 0; P.nades = 2; P.smokes = 2; P.veh = null; P.deploy = 0; I.fire = I.ads = I.latch = I.leanL = I.leanR = I.jump = false; I.mx = I.my = 0;
    stats.shots = stats.hits = stats.kills = stats.hs = 0; score = 0; hurtFlash = 0; mortarT = 14; mortarTold = false; shownHp = -1;
    equipLoadout(); vmRoot.visible = true;
    el.feed.textContent = ''; el.dir.textContent = ''; el.radio.classList.remove('on'); el.banner.classList.remove('on');
    startMission(); G.nav.compute(P.pos.x, P.pos.z);
    hudHp(); hudMode(); hudNade(); hudStance();
  }
  function lock() {
    if (I.touch) return;
    I.noLock = false;
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { I.noLock = true; }); } catch (e) { I.noLock = true; }
    setTimeout(() => { if (state === 'playing' && document.pointerLockElement !== canvas) I.noLock = true; }, 450);
  }
  function unlock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } }
  /* phones and tablets: full screen and (where the browser allows it) locked to landscape once a mission starts */
  function goFull() {
    if (!I.touch || document.fullscreenElement) return;
    try { const d = document.documentElement, r = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : null; if (r && r.then) r.then(() => { try { screen.orientation.lock('landscape').catch(() => { }); } catch (e) { } }).catch(() => { }); } catch (e) { }
  }
  function startGame() { goFull(); if (G.assetsPending) { G.assetsReady.then(startGame); return; }          /* wait for the imported models (a moment, from local files) */
    G.audio.init(); if (world.id !== mission.map) loadMap(mission.map); run = true; resetRun(); setState('playing'); lock(); canvas.focus(); }
  function pause() { if (state !== 'playing') return; pausedAt = performance.now(); setState('paused'); unlock(); syncSettings(); G.audio.engine(null); }
  function resume() { if (state !== 'paused') return; G.audio.init(); setState('playing'); lock(); canvas.focus(); }
  function quit() { run = false; G.audio.engine(null); clearMission(); unlock(); showBest(); setState('title'); }
  function endMission(win, title, msg) {
    if (M.over) return; M.over = true; unlock(); el.scope.hidden = true; $('h-cap').hidden = true; G.audio.engine(null); el.tmap.hidden = el.gun.hidden = el.pip.hidden = el.tgt.hidden = el.warn.hidden = true;
    if (M.id === 'survival') { if (score > best.score) best.score = score; if (W.n > best.wave) best.wave = W.n; save('ef-best', best); }
    $('d-h').textContent = title; $('dead').classList.toggle('win', !!win); $('d-msg').textContent = msg;
    $('d-k1').textContent = M.id === 'assault' ? '攻破防線' : M.id === 'conquest' ? '比分' : M.id === 'intel' ? '用時' : '撐到波次';
    $('d-wave').textContent = M.id === 'assault' ? Math.min(3, M.ph) + ' / 3' : M.id === 'conquest' ? Math.floor(M.score[0]) + ':' + Math.floor(M.score[1]) : M.id === 'intel' ? Math.floor(M.t / 60) + ':' + String(Math.floor(M.t % 60)).padStart(2, '0') : W.n;
    $('d-kills').textContent = stats.kills; $('d-hs').textContent = stats.hs;
    $('d-acc').textContent = (stats.shots ? Math.round(stats.hits / stats.shots * 100) : 0) + '%'; $('d-score').textContent = score; $('d-best').textContent = best.score;
    setState('dead');
  }
  function die() { endMission(false, '陣亡', W.n >= 5 ? '撐到了第 ' + W.n + ' 波。換一套配件，再推更遠。' : '多利用掩體，探頭射擊；受傷後躲幾秒就會恢復。'); }
  function showBest() { $('t-best').textContent = best.wave ? '生存模式最佳紀錄 · 第 ' + best.wave + ' 波 · ' + best.score + ' 分' : ''; }

  /* ------------------------------------------------------------ mission select */
  function renderMission() {
    $('ms-modes').innerHTML = Object.keys(MODES).map(k => '<button class="opt' + (mission.mode === k ? ' on' : '') + '" data-mode="' + k + '"><b>' + MODES[k].name + '</b><span>' + MODES[k].desc + '</span></button>').join('');
    $('ms-maps').innerHTML = G.MAPS.map(m => '<button class="opt' + (mission.map === m.id ? ' on' : '') + '" data-map="' + m.id + '"' + (!mapOk(mission.mode, m.id) ? ' disabled' : '') + '><b>' + m.name + '</b><span>' + m.desc + '</span></button>').join('');
    $('ms-side-g').hidden = mission.mode !== 'assault';
    $('ms-diff-g').hidden = mission.mode !== 'assault';
    $('ms-diff').innerHTML = Object.keys(DIFF).map(k => '<button class="opt' + (mission.diff === k ? ' on' : '') + '" data-diff="' + k + '"><b>' + DIFF[k].name + '</b><span>' + DIFF[k].desc + '</span></button>').join('');
    $('ms-side').innerHTML = [['attack', '進攻方', '從南面出發，依序攻下 A、B 與 C、D。'], ['defend', '防守方', '從北面佈防，撐到敵軍兵力耗盡。']].map(o => '<button class="opt' + (mission.side === o[0] ? ' on' : '') + '" data-side="' + o[0] + '"><b>' + o[1] + '</b><span>' + o[2] + '</span></button>').join('');
  }
  function openMission() { G.audio.init(); G.audio.ui(); renderMission(); setState('mission'); }
  $('mission').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.mode) { mission.mode = t.dataset.mode; if (!mapOk(mission.mode, mission.map)) mission.map = mission.mode === 'assault' ? 'highland' : 'crossroads'; save('ef-mission', mission); G.audio.ui(); renderMission(); if (world.id !== mission.map) loadMap(mission.map); }
    else if (t.dataset.side) { mission.side = t.dataset.side; save('ef-mission', mission); G.audio.ui(); renderMission(); }
    else if (t.dataset.diff) { mission.diff = t.dataset.diff; save('ef-mission', mission); G.audio.ui(); renderMission(); }
    else if (t.dataset.map) { if (!mapOk(mission.mode, t.dataset.map)) return; mission.map = t.dataset.map; save('ef-mission', mission); G.audio.ui(); renderMission(); if (world.id !== mission.map) loadMap(mission.map); }
    else if (t.id === 'ms-back') setState('title'); else if (t.id === 'ms-armory') openArmory('mission'); else if (t.id === 'ms-go') startGame();
  });

  /* ------------------------------------------------------------ armory */
  let arTab = 'primary';
  const pv = { r: null, scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(28, 2, .05, 20), pivot: new THREE.Group(), gun: null, len: .8, hgt: .2, user: 0, drag: false, lx: 0, w: 0, h: 0, t: 0 };
  pv.scene.add(pv.pivot); pv.scene.add(new THREE.HemisphereLight(0xdedbd0, 0x4a4634, .75 * Math.PI * .35));
  { const k = new THREE.DirectionalLight(0xfff4e4, 1.15 * Math.PI); k.position.set(1.2, 2, 2.4); pv.scene.add(k); const r = new THREE.DirectionalLight(0xe8d9a8, .4 * Math.PI); r.position.set(-2, .6, -1.5); pv.scene.add(r); }
  /* a small photo studio for the armory preview, in the spirit of three.js RoomEnvironment: grey walls and floor, a large soft light overhead
     and three panels around, prefiltered into an environment map so the gun's metal shows clean studio reflections */
  function studioEnv(r) {
    const pm = new THREE.PMREMGenerator(r), s = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), ms = [];
    const add = (col, k, w, h, d, x, y, z, side) => { const m = new THREE.MeshBasicMaterial({ color: G.col(col), side: side || THREE.FrontSide }); m.color.multiplyScalar(k); ms.push(m); const o = new THREE.Mesh(box, m); o.scale.set(w, h, d); o.position.set(x, y, z); s.add(o); };
    add(0x6a6c70, 1, 14, 9, 14, 0, 2, 0, THREE.BackSide); add(0x2e2c2a, 1, 13.8, .1, 13.8, 0, -2.4, 0);
    add(0xfff6ea, 9, 6, .1, 4, 0, 6.3, 0); add(0xfff2e0, 5, .1, 3, 6, -6.9, 2.5, 0); add(0xdde6ff, 3.5, .1, 2, 5, 6.9, 3, 1); add(0xffffff, 2.2, 5, 2.5, .1, 0, 2, 6.9);
    const rt = pm.fromScene(s, .03); pm.dispose(); box.dispose(); for (const m of ms) m.dispose(); return rt.texture;
  }
  function setPreview(def, att) {
    if (pv.r === null) {
      try { pv.r = new THREE.WebGLRenderer({ canvas: $('ar-view'), alpha: true, antialias: true }); pv.r.outputEncoding = THREE.sRGBEncoding; pv.r.toneMapping = THREE.ACESFilmicToneMapping; pv.r.physicallyCorrectLights = true; pv.scene.environment = studioEnv(pv.r); }
      catch (e) { pv.r = false; }
    }
    if (pv.gun) { pv.pivot.remove(pv.gun); pv.gun.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const g = G.buildGun(def, att), b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    g.position.sub(c); pv.pivot.add(g); pv.gun = g; pv.len = Math.max(s.z, .3); pv.hgt = s.y;
  }
  function renderPreview(dt) {
    if (!pv.r) return;
    const cv = $('ar-view'), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    if (w !== pv.w || h !== pv.h) { pv.w = w; pv.h = h; pv.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); pv.r.setSize(w, h, false); pv.cam.aspect = w / h; pv.cam.updateProjectionMatrix(); }
    pv.t += dt; pv.pivot.rotation.set(.1, Math.PI / 2 + pv.user + Math.sin(pv.t * .6) * .32, 0);
    const tn = Math.tan(14 * Math.PI / 180), dist = Math.max(pv.len * .66 / (tn * pv.cam.aspect), pv.hgt * 1.5 / tn, .5);
    pv.cam.position.set(0, .01, dist); pv.cam.lookAt(0, 0, 0); pv.r.render(pv.scene, pv.cam);
  }
  function renderArmory() {
    const id = loadout[arTab], def = G.weapon(id), att = loadout.att[id];
    $('tab-primary').classList.toggle('on', arTab === 'primary'); $('tab-secondary').classList.toggle('on', arTab === 'secondary'); $('tab-launcher').classList.toggle('on', arTab === 'launcher');
    $('ar-rack').innerHTML = G.WEAPONS.filter(w => w.slot === arTab).map(w => '<button class="rack-i' + (w.id === id ? ' on' : '') + '" data-w="' + w.id + '"><b>' + w.name + '</b><em>' + w.cal + '</em><span>' + w.cls + ' · ' + w.mode + '</span></button>').join('');
    $('ar-cls').textContent = def.cls + ' · ' + def.cal; $('ar-name').textContent = def.name; $('ar-note').textContent = def.note;
    const st = G.computeStats(def, att), bb = G.statBars(G.computeStats(def, {})), cb = G.statBars(st);
    $('ar-stats').innerHTML = cb.map((s, i) => {
      const b = bb[i][1], v = s[1], d = v - b, lo = Math.min(b, v);
      return '<div class="st"><span>' + s[0] + '</span><div class="bar"><i style="width:' + lo + '%"></i>' + (d ? '<u class="' + (d > 0 ? 'up' : 'dn') + '" style="left:' + lo + '%;width:' + Math.abs(d) + '%"></u>' : '') + '</div><b class="' + (d > 0 ? 'up' : d < 0 ? 'dn' : '') + '">' + v + '</b></div>';
    }).join('');
    $('ar-nums').innerHTML = '<span>彈匣 <b>' + st.mag + ' 發</b></span><span>換彈 <b>' + st.reload.toFixed(1) + ' s</b></span><span>開鏡 <b>' + Math.round(st.adsT * 1000) + ' ms</b></span><span>射速 <b>' + st.rpm + ' RPM</b></span><span>初速 <b>' + def.vel + ' m/s</b></span><span>倍率 <b>' + st.zoom + '×</b></span>';
    $('ar-parts').innerHTML = G.SLOTS.filter(s => def.slots[s]).map(s => '<div class="slot"><h4>' + G.SLOT_NAMES[s] + '<em>' + G.ATT[s][att[s]].name + '</em></h4><div class="opts">' +
      def.slots[s].map(o => '<button class="opt' + (att[s] === o ? ' on' : '') + '" data-slot="' + s + '" data-opt="' + o + '"><b>' + G.ATT[s][o].name + '</b><span>' + G.ATT[s][o].fx + '</span></button>').join('') + '</div></div>').join('');
    if (!$('ar-parts').innerHTML) $('ar-parts').innerHTML = '<div class="slot"><h4>配件</h4><p class="none-note">這把武器不能加裝配件。</p></div>';
    setPreview(def, att);
  }
  function openArmory(from) { arFrom = from; G.audio.init(); G.audio.ui(); $('ar-go').textContent = from === 'paused' ? '套用並繼續' : from === 'title' ? '選擇任務' : '部署'; setState('armory'); renderArmory(); }
  $('armory').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) { arTab = t.dataset.tab; G.audio.ui(); renderArmory(); }
    else if (t.dataset.w) { loadout[arTab] = t.dataset.w; save('ef-loadout', loadout); G.audio.click(0, 1600); renderArmory(); }
    else if (t.dataset.slot) { loadout.att[loadout[arTab]][t.dataset.slot] = t.dataset.opt; save('ef-loadout', loadout); G.audio.click(0, 2600); renderArmory(); }
    else if (t.id === 'ar-back') { if (arFrom === 'paused') { equipLoadout(); setState('paused'); } else setState(arFrom); }
    else if (t.id === 'ar-go') { if (arFrom === 'paused') { equipLoadout(); state = 'paused'; resume(); } else if (arFrom === 'title') openMission(); else startGame(); }
  });
  { const cv = $('ar-view');
    cv.addEventListener('pointerdown', e => { pv.drag = true; pv.lx = e.clientX; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } });
    cv.addEventListener('pointermove', e => { if (pv.drag) { pv.user += (e.clientX - pv.lx) * .01; pv.lx = e.clientX; } });
    const endDrag = () => { pv.drag = false; }; cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag); }

  /* ------------------------------------------------------------ menus + settings */
  $('b-armory').addEventListener('click', () => openArmory('title'));
  $('b-deploy').addEventListener('click', openMission);
  $('p-resume').addEventListener('click', resume);
  $('p-armory').addEventListener('click', () => openArmory('paused'));
  $('p-restart').addEventListener('click', startGame);
  $('p-quit').addEventListener('click', quit);
  $('d-retry').addEventListener('click', startGame);
  $('d-armory').addEventListener('click', () => openArmory('dead'));
  $('d-title').addEventListener('click', quit);
  function syncSettings() {
    $('s-gfx').value = S.gfx; $('o-gfx').textContent = S.gfx === 'auto' ? '目前：' + G.GFX[G.gfxAuto()].name : '';
    $('gfx-note').hidden = !!G.gfx.models === !!G.modelsAtLoad; $('p-full').textContent = document.fullscreenElement ? '離開全螢幕' : '全螢幕';
    $('s-sens').value = S.sens; $('o-sens').textContent = S.sens.toFixed(2); $('s-vol').value = S.vol; $('o-vol').textContent = Math.round(S.vol * 100) + '%'; $('s-fov').value = S.fov; $('o-fov').textContent = S.fov + '°';
  }
  $('s-sens').addEventListener('input', e => { S.sens = +e.target.value; save('ef-settings', S); syncSettings(); });
  $('s-vol').addEventListener('input', e => { S.vol = +e.target.value; G.audio.setVol(S.vol); save('ef-settings', S); syncSettings(); });
  $('s-fov').addEventListener('input', e => { S.fov = +e.target.value; save('ef-settings', S); syncSettings(); });
  /* resolution applies at once, shadow detail from the next mission, the imported models after a reload */
  G.modelsAtLoad = G.gfx.models;
  $('s-gfx').addEventListener('change', e => { S.gfx = G.GFX[e.target.value] ? e.target.value : 'auto'; save('ef-settings', S); G.gfxKey = G.gfxPick(); G.gfx = G.GFX[G.gfxKey]; lastW = 0; resize(); syncSettings(); });
  $('p-full').addEventListener('click', () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { } setTimeout(syncSettings, 300); });

  /* ------------------------------------------------------------ key settings screen */
  const KEYS_HELP = '點一下右邊的按鍵，再按下想用的鍵盤按鍵或滑鼠按鍵。按 Esc 取消。滑鼠滾輪固定為切換武器。';
  let capture = null, swallow = false, keysFrom = 'title';
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function renderKeys() {
    const groups = {}; ACTIONS.forEach(a => { (groups[a[3]] || (groups[a[3]] = [])).push(a); });
    $('k-list').innerHTML = Object.keys(groups).map(gn => '<div class="kgroup"><h3>' + gn + '</h3>' + groups[gn].map(a =>
      '<div class="krow"><span>' + a[1] + '</span><button class="kbtn' + (capture === a[0] ? ' wait' : B[a[0]] ? '' : ' none') + '" data-act="' + a[0] + '">' + (capture === a[0] ? '按下按鍵…' : esc(keyName(B[a[0]]))) + '</button></div>').join('') + '</div>').join('');
  }
  function renderLegend() {
    const k = a => esc(keyName(B[a])), rows = [[k('forward') + ' ' + k('left') + ' ' + k('back') + ' ' + k('right'), '移動'], ['滑鼠', '瞄準'], [k('fire'), '射擊'], [k('ads'), '開鏡'], [k('reload'), '換彈'],
      [k('primary') + ' / ' + k('secondary') + ' / ' + k('launcher'), '主 / 副 / 飛彈'], [k('use'), '進出載具'], [k('map'), '戰術地圖'], [k('grenade'), '手榴彈'], [k('smoke'), '煙霧彈'], [k('sprint'), '衝刺'], [k('jump'), '跳躍'], [k('crouch'), '蹲下'], [k('prone'), '趴下'], [k('leanL') + ' / ' + k('leanR'), '左右探頭'], ['Esc / ' + k('pause'), '暫停']];
    $('t-keys').innerHTML = rows.map(r => '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>').join('');
  }
  function assignKey(code) {
    const act = capture; capture = null; let msg = '';
    for (const a of ACTIONS) if (a[0] !== act && B[a[0]] === code) { B[a[0]] = ''; msg = '「' + a[1] + '」原本也用 ' + keyName(code) + '，已清除，請替它重新指定按鍵。'; }
    B[act] = code; save('ef-keys', B); $('k-msg').textContent = msg || KEYS_HELP; renderKeys(); renderLegend(); if (run && cur) hudAmmo();
  }
  function openKeys(from) { keysFrom = from; capture = null; G.audio.init(); G.audio.ui(); $('k-msg').textContent = KEYS_HELP; renderKeys(); setState('keys'); }
  function closeKeys() { capture = null; setState(keysFrom); }
  $('b-keys').addEventListener('click', () => openKeys('title'));
  $('p-keys').addEventListener('click', () => openKeys('paused'));
  $('k-back').addEventListener('click', closeKeys);
  $('k-reset').addEventListener('click', () => { capture = null; Object.assign(B, DEFAULT_KEYS); save('ef-keys', B); $('k-msg').textContent = '已恢復預設鍵位。'; renderKeys(); renderLegend(); if (run && cur) hudAmmo(); });
  $('k-list').addEventListener('click', e => { const t = e.target.closest('[data-act]'); if (!t) return; capture = t.dataset.act; $('k-msg').textContent = KEYS_HELP; renderKeys(); });
  // while waiting for a key, the next mouse button is taken as the binding instead of a click
  document.addEventListener('mousedown', e => { if (!capture) return; e.preventDefault(); e.stopPropagation(); swallow = true; setTimeout(() => { swallow = false; }, 350); assignKey('Mouse' + e.button); }, true);
  for (const ev of ['click', 'auxclick']) document.addEventListener(ev, e => { if (swallow) { e.preventDefault(); e.stopPropagation(); if (ev === 'click') swallow = false; } }, true);

  /* ------------------------------------------------------------ input */
  function keyDown(code) {          // a keyboard key or mouse button went down
    K[code] = true;
    if (state !== 'playing') return;
    if (!P.alive) { if (M.id === 'assault') { const i = DEPLOY_KEYS.indexOf(code); if (i >= 0) { P.deploy = i; W.shownBreak = -1; G.audio.ui(); } } return; }
    if (code === B.fire) I.fire = true;
    if (code === B.ads) I.ads = true;
    if (code === B.use) { useAction(); return; }
    if (code === B.map) { el.tmap.hidden = !el.tmap.hidden; if (!el.tmap.hidden) drawTacMap(); return; }
    if (P.veh) {
      if (code === B.smoke) vehCounter(P.veh); else if (code === B.view) vehZoom((P.vz || 0) > 0 ? -P.vz : (P.vzLast || 1));
      else if (P.veh.T.air && (code === B.primary || code === B.secondary || code === B.swap)) { P.hsel = code === B.primary ? 0 : code === B.secondary ? 1 : 1 - (P.hsel || 0); G.audio.click(0, 900); hudVeh(); }
      return;
    }
    if (code === B.reload) startReload();
    if (code === B.primary) switchTo(0);
    if (code === B.secondary) switchTo(1);
    if (code === B.launcher) switchTo(2);
    if (code === B.swap) switchTo((curI + 1) % inv.length);
    if (code === B.grenade) throwNade('frag');
    if (code === B.smoke) throwNade('smoke');
    if (code === B.jump) I.jump = true;
    if (code === B.crouch) setStance(P.stance === 1 ? 0 : 1);
    if (code === B.prone && P.onGround) setStance(P.stance === 2 ? 0 : 2);
  }
  function keyUp(code) { K[code] = false; if (code === B.fire) I.fire = false; if (code === B.ads) I.ads = false; }
  addEventListener('keydown', e => {
    if (capture) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) { if (e.code === 'Escape') { capture = null; renderKeys(); } else assignKey(e.code); } return; }
    if (state === 'playing' && (e.code === 'Tab' || isBound(e.code))) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === B.pause) {
      if (state === 'playing' && (e.code !== 'Escape' || document.pointerLockElement !== canvas)) pause();
      else if (state === 'paused' && performance.now() - pausedAt > 350) resume();
      else if (state === 'keys' && e.code === 'Escape') closeKeys();
      return;
    }
    keyDown(e.code);
  });
  addEventListener('keyup', e => { keyUp(e.code); });
  canvas.addEventListener('mousedown', e => {
    if (state !== 'playing' || I.touch) return;
    G.audio.init(); if (document.pointerLockElement !== canvas) lock();
    keyDown('Mouse' + e.button); e.preventDefault();
  });
  addEventListener('mouseup', e => { if (I.touch) return; keyUp('Mouse' + e.button); if (state === 'playing' && e.button > 2) e.preventDefault(); });
  addEventListener('contextmenu', e => { if (state === 'playing' || state === 'keys') e.preventDefault(); });
  document.addEventListener('mousemove', e => { if (state !== 'playing' || I.touch) return; if (document.pointerLockElement === canvas || I.noLock) { I.mx += e.movementX || 0; I.my += e.movementY || 0; } });
  let wheelAcc = 0, wheelT = 0, wheelE = 0;
  addEventListener('wheel', e => {
    if (state !== 'playing' || !P.alive) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY, now = performance.now();
    if (now - wheelE > 300 || dy * wheelAcc < 0) wheelAcc = 0;          // a new gesture, or a change of direction, starts counting afresh
    wheelE = now; wheelAcc += dy; if (Math.abs(wheelAcc) < 40 || now - wheelT < 90) return;
    const step = wheelAcc > 0 ? 1 : -1; wheelAcc = 0; wheelT = now;
    if (P.veh) vehZoom(-step); else switchTo((curI + (step > 0 ? 1 : inv.length - 1)) % inv.length);
  }, { passive: true });
  addEventListener('blur', () => { for (const k in K) K[k] = false; I.fire = false; if (!I.touch) I.ads = false; capture = null; });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === canvas) I.noLock = false; else if (state === 'playing' && !I.noLock && !I.touch) pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') pause(); });
  // touch
  { const stick = $('t-stick'), nub = stick.firstElementChild; let moveId = null, lookId = null, mox = 0, moy = 0, lx = 0, ly = 0;
    addEventListener('touchstart', () => { if (!I.touch) { I.touch = true; setState(state); } }, { passive: true, capture: true });
    canvas.addEventListener('touchstart', e => {
      if (state !== 'playing') return; e.preventDefault(); G.audio.init();
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * .42 && moveId === null) { moveId = t.identifier; mox = t.clientX; moy = t.clientY; stick.hidden = false; stick.style.left = mox + 'px'; stick.style.top = moy + 'px'; nub.style.transform = ''; }
        else if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', e => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === moveId) { let dx = (t.clientX - mox) / 48, dy = (t.clientY - moy) / 48; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } I.moveX = dx; I.moveY = -dy; I.sprint = l > 1.6 && dy < -.7; nub.style.transform = 'translate(' + dx * 32 + 'px,' + dy * 32 + 'px)'; }
        else if (t.identifier === lookId) { I.mx += (t.clientX - lx) * 2.2; I.my += (t.clientY - ly) * 2.2; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: false });
    const end = e => { for (const t of e.changedTouches) { if (t.identifier === moveId) { moveId = null; I.moveX = I.moveY = 0; I.sprint = false; stick.hidden = true; } else if (t.identifier === lookId) lookId = null; } };
    canvas.addEventListener('touchend', end); canvas.addEventListener('touchcancel', end);
    /* on-screen buttons use pointer events (finger, pen or mouse); sliding a finger off a held button keeps turning the view, so you can fire and aim with one thumb */
    const btn = (id, down, up) => {
      const b = $(id); let pid = null, bx = 0, by = 0;
      b.addEventListener('pointerdown', e => { e.preventDefault(); if (pid !== null || state === 'tlayout') return; pid = e.pointerId; bx = e.clientX; by = e.clientY; try { b.setPointerCapture(pid); } catch (er) { } b.classList.add('act'); G.audio.init(); down(); });
      b.addEventListener('pointermove', e => { if (e.pointerId !== pid) return; I.mx += (e.clientX - bx) * 2.2; I.my += (e.clientY - by) * 2.2; bx = e.clientX; by = e.clientY; });
      const fin = e => { if (e.pointerId !== pid) return; pid = null; b.classList.remove('act'); if (up) up(); };
      b.addEventListener('pointerup', fin); b.addEventListener('pointercancel', fin);
      b.addEventListener('contextmenu', e => e.preventDefault());
    };
    btn('tb-fire', () => { I.fire = true; }, () => { I.fire = false; });
    btn('tb-ads', () => { I.ads = !I.ads; }, () => { $('tb-ads').classList.toggle('act', I.ads); });
    btn('tb-jump', () => { I.jump = true; });
    btn('tb-reload', () => { if (!P.veh) startReload(); });
    btn('tb-swap', () => { if (!P.veh) switchTo((curI + 1) % inv.length); });
    btn('tb-use', useAction);
    btn('tb-nade', () => { if (!P.veh) throwNade('frag'); });
    btn('tb-crouch', () => { if (!P.veh && (P.onGround || P.stance !== 1)) setStance((P.stance + 1) % 3); }, () => { $('tb-crouch').classList.toggle('act', P.stance > 0); });
    btn('tb-leanl', () => { I.leanL = true; }, () => { I.leanL = false; });
    btn('tb-leanr', () => { I.leanR = true; }, () => { I.leanR = false; });
    btn('tb-pause', pause);
    btn('tb-smoke', () => { if (!P.veh) throwNade('smoke'); });
    btn('tb-map', () => { el.tmap.hidden = !el.tmap.hidden; if (!el.tmap.hidden) drawTacMap(); $('tb-map').classList.toggle('on', !el.tmap.hidden); });
    // vehicles: secondary weapon (held), smoke or flares, scope zoom (cycles), climb and descend, helicopter weapon choice
    btn('tb-alt', () => { I.ads = true; }, () => { I.ads = false; });
    btn('tb-vsmoke', () => { if (P.veh) vehCounter(P.veh); });
    btn('tb-zoom', () => { const u = P.veh; if (!u) return; const L = VZOOM[u.T.cls] || VZOOM.ifv; vehZoom((P.vz || 0) < L.length - 1 ? 1 : -(P.vz || 0)); });
    btn('tb-up', () => { VK.jump = true; }, () => { VK.jump = false; });
    btn('tb-dn', () => { VK.crouch = true; }, () => { VK.crouch = false; });
    btn('tb-hsel', () => { if (P.veh && P.veh.T.air) { P.hsel = 1 - (P.hsel || 0); G.audio.click(0, 900); hudVeh(); touchLabels(); } });
    // assault: choose what to come back as while waiting to respawn
    for (let i = 0; i < 5; i++) btn('tb-d' + i, () => { if (M.id === 'assault' && !P.alive) { P.deploy = i; W.shownBreak = -1; G.audio.ui(); touchLabels(); } });
  }
  /* ---- player-arranged touch buttons: ef-touch = { k: size multiplier, pos: { buttonId: [x, y] } } with x, y the button centre as a
     share of the screen width and height, so a layout carries over between orientations and screen sizes */
  const TL = load('ef-touch', { k: 1, pos: {} }); if (!(TL.k > 0)) TL.k = 1; if (!TL.pos || typeof TL.pos !== 'object') TL.pos = {};
  const tBtns = () => [...$('touch').querySelectorAll('.tb')].filter(b => !b.closest('.t-dep'));
  function applyTouchLayout() {
    const t = $('touch'); t.style.setProperty('--tb', Math.round((app.classList.contains('is-phone') ? 50 : 62) * TL.k) + 'px');
    for (const b of tBtns()) {
      const q = TL.pos[b.id], st = b.style;
      if (q) { st.left = (q[0] * 100).toFixed(2) + '%'; st.top = (q[1] * 100).toFixed(2) + '%'; st.right = st.bottom = 'auto'; st.transform = 'translate(-50%, -50%)'; }
      else st.left = st.top = st.right = st.bottom = st.transform = '';
    }
  }
  let tlSet = 'inf';
  function openTouchLayout() { setState('tlayout'); tlShow(tlSet); $('tl-size').value = TL.k; $('tl-size-o').textContent = Math.round(TL.k * 100) + '%'; }
  function tlShow(set) { tlSet = set; $('touch').className = 'editing mode-' + set; for (const b of document.querySelectorAll('.tl-sets .tab')) b.classList.toggle('on', b.dataset.set === set); }
  for (const b of document.querySelectorAll('.tl-sets .tab')) b.addEventListener('click', () => tlShow(b.dataset.set));
  $('tl-size').addEventListener('input', e => { TL.k = +e.target.value; $('tl-size-o').textContent = Math.round(TL.k * 100) + '%'; save('ef-touch', TL); applyTouchLayout(); });
  $('tl-reset').addEventListener('click', () => { TL.k = 1; TL.pos = {}; save('ef-touch', TL); $('tl-size').value = 1; $('tl-size-o').textContent = '100%'; applyTouchLayout(); });
  $('tl-done').addEventListener('click', () => { tMode = ''; $('touch').className = ''; setState(run ? 'paused' : 'title'); if (run) syncSettings(); });
  $('p-layout').addEventListener('click', openTouchLayout);
  { let drag = null, ox = 0, oy = 0;          // dragging in the editor: the button follows the finger, kept on screen
    $('touch').addEventListener('pointerdown', e => {
      if (state !== 'tlayout') return; const b = e.target.closest('.tb'); if (!b || b.closest('.t-dep')) return;
      e.preventDefault(); const r = b.getBoundingClientRect(); drag = b; ox = e.clientX - (r.left + r.width / 2); oy = e.clientY - (r.top + r.height / 2);
      try { b.setPointerCapture(e.pointerId); } catch (er) { } b.classList.add('drag');
    }, true);
    $('touch').addEventListener('pointermove', e => {
      if (!drag) return; const W2 = app.clientWidth, H2 = app.clientHeight, r = drag.getBoundingClientRect(), hw = r.width / 2, hh = r.height / 2;
      const x = G.clamp(e.clientX - ox, hw, W2 - hw), y = G.clamp(e.clientY - oy, hh, H2 - hh);
      TL.pos[drag.id] = [x / W2, y / H2]; applyTouchLayout();
    });
    const up = () => { if (!drag) return; drag.classList.remove('drag'); drag = null; save('ef-touch', TL); };
    $('touch').addEventListener('pointerup', up); $('touch').addEventListener('pointercancel', up);
  }

  /* which set of touch buttons shows: on foot, in a ground vehicle, in a helicopter, or the deploy picker while waiting to respawn */
  const tEl = $('touch'); let tMode = '';
  function touchLabels() {
    const u = P.veh, c = u ? u.T.cls : '';
    $('tb-fire').textContent = !u ? '射擊' : c === 'tank' ? '主砲' : '機砲';
    $('tb-alt').textContent = c === 'tank' ? '機槍' : c === 'heli' ? (P.hsel === 1 ? '地獄火' : '火箭') : '飛彈';
    $('tb-vsmoke').textContent = c === 'heli' ? '熱焰彈' : '煙幕';
    $('tb-use').textContent = u ? '下車' : '載具';
    for (let i = 0; i < 5; i++) $('tb-d' + i).classList.toggle('on', P.deploy === i);
  }
  function touchMode() {
    const m = !P.alive ? (M.id === 'assault' ? 'dep' : 'none') : P.veh ? (P.veh.T.air ? 'air' : 'veh') : 'inf';
    if (m === tMode) return;
    tMode = m; tEl.className = 'mode-' + m; VK.jump = VK.crouch = false; I.fire = false; if (m !== 'inf') I.ads = false;
    for (const b of tEl.querySelectorAll('.tb.act')) b.classList.remove('act');
    touchLabels();
  }
  /* screen classes and UI scale: --u scales the HUD corners with the window (1 at 1280 x 760); phones in portrait are asked to turn sideways */
  function layout(w, h) {
    if (!w || !h) return;
    const portrait = h > w, short = Math.min(w, h), u = G.clamp(Math.min(w / 1280, h / 760), .68, 1.4);
    app.style.setProperty('--u', u.toFixed(3));
    app.classList.toggle('portrait', portrait); app.classList.toggle('is-touch', I.touch);
    app.classList.toggle('is-phone', I.touch && short < 600); app.classList.toggle('is-tablet', I.touch && short >= 600);
    try { applyTouchLayout(); } catch (e) { /* not set up yet during start-up */ }
    if (I.touch && portrait && short < 600 && state === 'playing') pause();
  }

  /* ------------------------------------------------------------ loop */
  let lastW = 0, lastH = 0, last = performance.now(), menuT = 0;
  function resize() {
    const w = app.clientWidth, h = app.clientHeight; if (!w || !h || (w === lastW && h === lastH)) return;
    lastW = w; lastH = h; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, G.gfx.pr)); renderer.setSize(w, h, false); layout(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix(); vmCam.aspect = w / h; vmCam.updateProjectionMatrix();
  }
  /* full-map overlay: objectives, your side, and enemies that someone on your side can see */
  const tg2 = $('h-map').getContext('2d');
  function drawTacMap() {
    const S0 = 600, H = world.mapHalf, k = S0 / (H * 2), X = x => (x + H) * k, g = tg2;
    g.clearRect(0, 0, S0, S0); g.fillStyle = 'rgba(20,23,15,.86)'; g.fillRect(0, 0, S0, S0); g.drawImage(world.map, 0, 0, S0, S0);
    g.lineWidth = 3; g.font = '700 16px "Saira Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of M.pts) { const col = p.done ? '#4ab4ff' : p.owner === 0 ? '#4ab4ff' : p.owner === 1 ? '#ea4a2d' : '#e4dcc2'; g.strokeStyle = col; g.beginPath(); g.arc(X(p.x), X(p.z), Math.max(8, p.r * k), 0, 6.283); g.stroke(); g.fillStyle = col; g.fillText(p.id, X(p.x), X(p.z)); }
    const mine = units.filter(u => !u.dead && u.team === 0);
    for (const u of units) {
      if (u.dead) continue;
      if (u.team === 1) { let seen = P.alive && Math.hypot(u.pos.x - P.pos.x, u.pos.z - P.pos.z) < 75; if (!seen) for (const o of mine) if (Math.hypot(u.pos.x - o.pos.x, u.pos.z - o.pos.z) < 60) { seen = true; break; } if (!seen) continue; }
      g.fillStyle = u.team ? '#ea4a2d' : '#4ab4ff'; const big = u.T.rad > 1.2, x = X(u.pos.x), y = X(u.pos.z);
      if (big) { g.fillRect(x - 6, y - 6, 12, 12); if (u.T.air) { g.strokeStyle = g.fillStyle; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, 0, 6.283); g.stroke(); } } else { g.beginPath(); g.arc(x, y, 3.5, 0, 6.283); g.fill(); }
    }
    for (const m of mortars) { g.strokeStyle = '#ea4a2d'; g.lineWidth = 1.5; g.beginPath(); g.arc(X(m.x), X(m.z), 7 * k, 0, 6.283); g.stroke(); }
    if (P.alive) { g.save(); g.translate(X(P.pos.x), X(P.pos.z)); g.rotate(-P.yaw); g.fillStyle = '#f1c232'; g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.restore(); }
    g.fillStyle = '#e4dcc2'; g.textAlign = 'left'; g.font = '700 15px "Noto Sans TC", sans-serif'; g.fillText('戰術地圖 · ' + (G.MAPS.find(m => m.id === world.id) || {}).name + ' · 按 ' + keyName(B.map) + ' 關閉', 12, 18);
  }
  function updateHud(dt) {
    hurtFlash = Math.max(0, hurtFlash - dt * 1.6);
    el.dmg.style.opacity = Math.min(1, hurtFlash * .8 + (P.hp < 50 ? (1 - P.hp / 50) * .7 : 0)).toFixed(2);
    const gap = 4 + Math.tan(curSpread() * Math.PI / 180) * (lastH / 2) / Math.tan(camera.fov * Math.PI / 360);
    el.cross.style.setProperty('--gap', gap.toFixed(1) + 'px'); el.cross.style.opacity = (P.sprint ? .25 : 1 - P.ads * 1.6).toFixed(2); el.cross.classList.toggle('veh', !!P.veh);
    updateMarkers(); hudT -= dt;
    if (hudT <= 0) {
      hudT = .08; drawCompass(); drawRadar();
      if (P.veh) {
        hudVeh(); let inbound = false; for (const r of rockets) if (r.team === 1 && r.tg === P.veh) { inbound = true; break; }
        if (el.warn.hidden === inbound) el.warn.hidden = !inbound;
        if (inbound) { M.warnT -= .08; if (M.warnT <= 0) { M.warnT = .28; G.audio.click(0, 3800); } }
      } else {          // on foot: nothing of the last vehicle may linger on screen or in your ears
        if (!el.gun.hidden || !el.pip.hidden || !el.tgt.hidden || !el.warn.hidden) el.gun.hidden = el.pip.hidden = el.tgt.hidden = el.warn.hidden = true;
        if (engLive) { engLive = false; G.audio.engine(null); }
      }
      if (!el.tmap.hidden) drawTacMap();
      const v = M.id === 'assault' && P.alive && !P.veh ? nearVeh() : null;
      if (v) { el.use.hidden = false; el.use.textContent = '按 ' + keyName(B.use) + ' 進入' + v.T.name; } else if (!el.use.hidden) el.use.hidden = true;
    }
  }
  function loop(now) { requestAnimationFrame(loop); frame(now); }
  function frame(now) {
    let dt = (now - last) / 1000; last = now; if (!(dt > 0)) return; if (dt > .05) dt = .05;
    resize();
    if (state === 'playing') {
      clock += dt; if (P.alive && !P.veh) { updatePlayer(dt); updateWeapon(dt); } updateUnits(dt); updateMode(dt); updateNades(dt); updateRockets(dt); updateSmokes(dt); updateMortars(dt);
      G.fx.update(dt); world.update(dt, clock, camera); G.atmo.update(dt, camera); if (state === 'playing') { updateHud(dt); if (I.touch) touchMode(); }
    } else if (state !== 'paused') {
      menuT += dt;
      if (!run) {
        const a = menuT * .045 + .6; camera.position.set(Math.cos(a) * 44, 15 + Math.sin(menuT * .1) * 2, Math.sin(a) * 44); camera.lookAt(0, 2.5, 0);
        if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
      }
      G.fx.update(dt); world.update(dt, menuT, camera); G.atmo.update(dt, camera);
    }
    renderer.clear(); renderer.render(scene, camera);
    if (run && (state === 'playing' || state === 'paused') && vmRoot.visible) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
    if (state === 'armory') renderPreview(dt);
  }
  computeFields(); showBest(); syncSettings(); renderLegend(); setState('title'); resize();
  requestAnimationFrame(loop);
  window.__ef = { P, W, I, B, K, M, camera, renderer, scene, vmScene, vmCam, mission, units, enemies, spawnUnit, loadMap, get world() { return world; }, get state() { return state; }, startGame, pause, resume, spawnFoe, enterVeh, exitVeh, setPhase, rockets, lockOn, UT, DIFF, mortars, smokes, hurt: hurtPlayer, tick(n, ms) { for (let i = 0; i < n; i++) frame(last + (ms || 16.7)); } };
})();
