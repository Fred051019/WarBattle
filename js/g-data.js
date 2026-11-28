'use strict';
/* g-data.js — weapons, attachments, audio, procedural textures. */
const G = window.G = {};
G.rand = (a, b) => a + Math.random() * (b - a);
G.clamp = (v, a, b) => v < a ? a : v > b ? b : v;
G.lerp = (a, b, t) => a + (b - a) * t;
/* Device and graphics preset, decided before anything else loads (g-assets.js reads it to leave the heavy imported models out on
   low). Phones: touch with a short screen side under 600 px; tablets: other touch screens; everything else is a desktop.
   Graphics 'auto' picks low on phones, medium on tablets and high on desktops; the player can override it (settings, ef-settings.gfx).
   Every preset loads the imported vehicle and soldier models except 'lite', for devices that run short of memory.
   pr = highest render pixel ratio, shadow = shadow map size, models = load the imported .glb models, haze = share of the drifting dust banks. */
G.device = (function () {
  let coarse = false; try { coarse = matchMedia('(pointer: coarse)').matches; } catch (e) { }
  const touch = coarse && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0), side = Math.min(screen.width || 9999, screen.height || 9999);
  const phone = touch && side < 600;
  return { touch, phone, tablet: touch && !phone, desktop: !touch };
})();
G.GFX = {
  high: { name: '高', pr: 1.75, shadow: 2048, models: true, haze: 1 },
  medium: { name: '中', pr: 1.25, shadow: 1536, models: true, haze: .7 },
  low: { name: '低', pr: 1, shadow: 1024, models: true, haze: .45 },
  lite: { name: '最低', pr: 1, shadow: 1024, models: false, haze: .3 }
};
G.gfxAuto = () => G.device.phone ? 'low' : G.device.tablet ? 'medium' : 'high';
G.gfxPick = function () { let k = 'auto'; try { k = JSON.parse(localStorage.getItem('ef-settings') || '{}').gfx || 'auto'; } catch (e) { } return G.GFX[k] ? k : G.gfxAuto(); };
G.gfxKey = G.gfxPick(); G.gfx = G.GFX[G.gfxKey];          // models follow the preset the page loaded with; resolution and shadows change at once

/* three r128 treats material colours as linear; author them in sRGB and convert here. */
G.col = hex => new THREE.Color(hex).convertSRGBToLinear();
G.rng = function (seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
};

/* ------------------------------------------------------------------ weapons */
G.SLOTS = ['optic', 'muzzle', 'under', 'mag', 'stock'];
G.SLOT_NAMES = { optic: '瞄具', muzzle: '槍口', under: '下掛', mag: '彈匣', stock: '槍托' };
const MUZ = ['none', 'supp', 'comp', 'brake'], UND = ['none', 'vgrip', 'agrip', 'laser'], MAG = ['std', 'ext', 'fast'], STK = ['std', 'light', 'heavy'];

G.WEAPONS = [
  { id: 'kr7', slot: 'primary', name: 'KR-7 卡賓槍', cls: '突擊步槍', cal: '5.56×45mm', vel: 880, mode: '全自動',
    dmg: 28, rpm: 780, mag: 30, reserve: 180, reload: 2.2, r0: 35, r1: 75, hip: 3.0, ads: 0.32, rv: 0.5, rh: 0.32, adsT: 0.25, mob: 0.95, auto: true, pellets: 1, head: 2.0, zoom: 1.2,
    note: '均衡可靠，任何距離都不吃虧。',
    slots: { optic: ['none', 'reddot', 'holo', 'x4'], muzzle: MUZ, under: UND, mag: MAG, stock: STK },
    snd: { lp: 3600, dur: .16, th: 160, g: .7 },
    shape: { kind: 'rifle', body: [.05, .07, .22], guard: [.046, .05, .26], barrel: [.009, .1], stock: .22, mag: [.026, .13, .055, .12], furn: 'poly' } },
  { id: 'volk', slot: 'primary', name: 'VOLK-47 突擊步槍', cls: '突擊步槍', cal: '7.62×39mm', vel: 715, mode: '全自動',
    dmg: 37, rpm: 600, mag: 30, reserve: 150, reload: 2.5, r0: 38, r1: 78, hip: 3.7, ads: 0.45, rv: 0.85, rh: 0.5, adsT: 0.29, mob: 0.92, auto: true, pellets: 1, head: 2.0, zoom: 1.2,
    note: '每發更痛，但槍口跳得兇，需要壓槍。',
    slots: { optic: ['none', 'reddot', 'holo', 'x4'], muzzle: MUZ, under: UND, mag: MAG, stock: STK },
    snd: { lp: 2800, dur: .2, th: 120, g: .8 },
    shape: { kind: 'rifle', body: [.05, .065, .24], guard: [.048, .052, .2], barrel: [.0095, .2], stock: .24, mag: [.028, .17, .06, .38], furn: 'wood' } },
  { id: 'vsp9', slot: 'primary', name: 'VSP-9 衝鋒槍', cls: '衝鋒槍', cal: '9×19mm', vel: 400, mode: '全自動',
    dmg: 22, rpm: 950, mag: 32, reserve: 224, reload: 1.8, r0: 16, r1: 36, hip: 2.1, ads: 0.6, rv: 0.4, rh: 0.34, adsT: 0.18, mob: 1.05, auto: true, pellets: 1, head: 1.8, zoom: 1.15,
    note: '室內與巷弄之王，腰射就很準。',
    slots: { optic: ['none', 'reddot', 'holo'], muzzle: MUZ, under: UND, mag: MAG, stock: STK },
    snd: { lp: 4200, dur: .11, th: 210, g: .55 },
    shape: { kind: 'rifle', body: [.045, .062, .2], guard: [.042, .046, .12], barrel: [.009, .05], stock: .17, mag: [.022, .17, .036, .04], furn: 'poly' } },
  { id: 'mg62', slot: 'primary', name: 'MG-62 輕機槍', cls: '輕機槍', cal: '7.62×51mm', vel: 840, mode: '全自動',
    dmg: 34, rpm: 700, mag: 100, reserve: 200, reload: 5.0, r0: 45, r1: 90, hip: 5.0, ads: 0.55, rv: 0.6, rh: 0.55, adsT: 0.42, mob: 0.82, auto: true, pellets: 1, head: 2.0, zoom: 1.2,
    note: '一百發彈鏈壓制整條街，換彈很久。',
    slots: { optic: ['none', 'reddot', 'holo', 'x4'], muzzle: MUZ, under: ['none', 'vgrip', 'bipod', 'laser'], mag: ['std', 'ext'], stock: STK },
    snd: { lp: 2600, dur: .2, th: 110, g: .8 },
    shape: { kind: 'lmg', body: [.06, .085, .3], guard: [.056, .056, .24], barrel: [.012, .28], stock: .24, furn: 'poly' } },
  { id: 'm12', slot: 'primary', name: 'M12 破門霰彈槍', cls: '霰彈槍', cal: '12 Gauge', vel: 400, mode: '泵動',
    dmg: 18, rpm: 75, mag: 7, reserve: 35, reload: 3.0, r0: 9, r1: 22, hip: 4.4, ads: 3.4, rv: 3.2, rh: 0.8, adsT: 0.26, mob: 0.97, auto: false, pellets: 8, head: 1.5, zoom: 1.15,
    note: '八顆彈丸，貼臉一槍解決。遠了就別指望。',
    slots: { optic: ['none', 'reddot', 'holo'], muzzle: ['none', 'choke', 'supp'], under: UND, mag: ['std', 'ext'], stock: STK },
    snd: { lp: 1800, dur: .34, th: 80, g: 1 },
    shape: { kind: 'shotgun', body: [.05, .065, .24], guard: [.03, .03, .02], barrel: [.012, .46], stock: .26, furn: 'wood' } },
  { id: 'dm14', slot: 'primary', name: 'DM-14 射手步槍', cls: '精確射手步槍', cal: '7.62×51mm', vel: 850, mode: '半自動',
    dmg: 62, rpm: 300, mag: 15, reserve: 90, reload: 2.6, r0: 70, r1: 130, hip: 4.5, ads: 0.12, rv: 1.5, rh: 0.4, adsT: 0.32, mob: 0.9, auto: false, pellets: 1, head: 2.2, zoom: 1.25,
    note: '兩槍放倒步槍兵，爆頭一槍。考驗節奏。',
    slots: { optic: ['none', 'reddot', 'holo', 'x4', 'x8'], muzzle: MUZ, under: ['none', 'vgrip', 'agrip', 'bipod'], mag: MAG, stock: STK },
    snd: { lp: 3000, dur: .26, th: 105, g: .9 },
    shape: { kind: 'rifle', body: [.05, .065, .26], guard: [.046, .048, .3], barrel: [.0105, .22], stock: .26, mag: [.028, .1, .066, .04], furn: 'tan' } },
  { id: 'sr98', slot: 'primary', name: 'SR-98 狙擊步槍', cls: '狙擊步槍', cal: '.338', vel: 915, mode: '栓動',
    dmg: 140, rpm: 46, mag: 5, reserve: 35, reload: 3.4, r0: 120, r1: 220, hip: 7.0, ads: 0.02, rv: 3.5, rh: 0.5, adsT: 0.45, mob: 0.86, auto: false, pellets: 1, head: 3.0, zoom: 1.25,
    note: '一槍一個。拉栓的空檔要找掩體。',
    slots: { optic: ['x8', 'x4'], muzzle: MUZ, under: ['none', 'bipod'], mag: MAG, stock: STK },
    snd: { lp: 2400, dur: .5, th: 70, g: 1.1 },
    shape: { kind: 'sniper', body: [.05, .06, .3], guard: [.048, .05, .3], barrel: [.012, .4], stock: .3, furn: 'tan' } },
  { id: 'rl7', slot: 'primary', name: 'RL-7 火箭筒', cls: '火箭發射器', cal: '84mm 高爆彈', vel: 70, mode: '單發', type: 'rocket',
    dmg: 420, rpm: 60, mag: 1, reserve: 5, reload: 3.4, r0: 120, r1: 200, hip: 1.2, ads: 0.2, rv: 2.4, rh: 0.6, adsT: 0.5, mob: 0.8, auto: false, pellets: 1, head: 1, zoom: 1.3,
    note: '炸毀無人戰車與成群步兵。只有六發，裝填很慢，別對著腳邊打。',
    slots: { optic: ['none', 'x4'] },
    snd: { lp: 900, dur: .7, th: 60, g: 1.1 },
    shape: { kind: 'launcher', body: [.06, .07, .3], guard: [.07, .07, .02], barrel: [.045, .5], stock: 0, furn: 'od' } },
  { id: 'ft2', slot: 'primary', name: 'FT-2 火焰噴射器', cls: '特殊武器', cal: '凝固燃料', vel: 15, mode: '持續噴射', type: 'flame',
    dmg: 11, rpm: 1200, mag: 120, reserve: 240, reload: 3.6, r0: 11, r1: 13, hip: 0.6, ads: 0.6, rv: 0.05, rh: 0.08, adsT: 0.3, mob: 0.85, auto: true, pellets: 1, head: 1, zoom: 1.1,
    note: '十三公尺內的敵人會著火並持續受傷。清房間用，對機械單位效果減半。',
    slots: {},
    snd: { lp: 900, dur: .2, th: 80, g: .3 },
    shape: { kind: 'flamer', body: [.06, .08, .3], guard: [.05, .05, .3], barrel: [.014, .26], stock: .2, furn: 'od' } },
  { id: 'p9', slot: 'secondary', name: 'P9 制式手槍', cls: '手槍', cal: '9×19mm', vel: 375, mode: '半自動',
    dmg: 30, rpm: 400, mag: 15, reserve: 75, reload: 1.5, r0: 14, r1: 30, hip: 2.0, ads: 0.5, rv: 1.1, rh: 0.4, adsT: 0.14, mob: 1.08, auto: false, pellets: 1, head: 2.0, zoom: 1.12,
    note: '掏槍比換彈快。穩定的備用火力。',
    slots: { optic: ['none', 'reddot'], muzzle: ['none', 'supp', 'comp'], under: ['none', 'laser'], mag: MAG },
    snd: { lp: 4000, dur: .12, th: 230, g: .55 },
    shape: { kind: 'pistol', body: [.028, .034, .19], furn: 'poly' } },
  { id: 'r50', slot: 'secondary', name: 'R-50 重型手槍', cls: '手槍', cal: '.50', vel: 470, mode: '半自動',
    dmg: 68, rpm: 180, mag: 7, reserve: 42, reload: 1.9, r0: 20, r1: 42, hip: 2.6, ads: 0.4, rv: 3.0, rh: 0.6, adsT: 0.18, mob: 1.05, auto: false, pellets: 1, head: 2.2, zoom: 1.12,
    note: '七發，每發都像步槍。後座會把手甩高。',
    slots: { optic: ['none', 'reddot'], muzzle: ['none', 'comp'], under: ['none', 'laser'], mag: ['std', 'ext'] },
    snd: { lp: 2600, dur: .24, th: 95, g: .95 },
    shape: { kind: 'pistol', body: [.035, .044, .25], furn: 'dark' } },
  { id: 'skp', slot: 'secondary', name: 'SKP 衝鋒手槍', cls: '衝鋒手槍', cal: '4.6×30mm', vel: 720, mode: '全自動',
    dmg: 19, rpm: 1000, mag: 20, reserve: 120, reload: 1.6, r0: 12, r1: 26, hip: 2.6, ads: 0.75, rv: 0.7, rh: 0.55, adsT: 0.15, mob: 1.06, auto: true, pellets: 1, head: 1.8, zoom: 1.12,
    note: '一秒清空彈匣。救急用的全自動副武器。',
    slots: { optic: ['none', 'reddot'], muzzle: ['none', 'supp', 'comp'], under: ['none', 'laser'], mag: MAG },
    snd: { lp: 4600, dur: .09, th: 250, g: .5 },
    shape: { kind: 'pistol', body: [.03, .04, .21], furn: 'tan' } },
  { id: 'tw9', slot: 'launcher', name: 'TW-9 反戰車飛彈', cls: '導引飛彈', cal: '127mm 串列彈頭', vel: 55, mode: '鎖定後追蹤', type: 'atgm',
    dmg: 840, rpm: 60, mag: 1, reserve: 3, reload: 4.2, r0: 150, r1: 200, hip: 1.0, ads: 0.15, rv: 2.0, rh: 0.5, adsT: 0.55, mob: 0.78, auto: false, pellets: 1, head: 1, zoom: 2.2,
    note: '對準戰車、輪式戰車或無人戰車約半秒就會鎖定，飛彈會自己追過去。沒鎖定也能直射。共 4 發。',
    slots: {},
    snd: { lp: 800, dur: .8, th: 55, g: 1.1 },
    shape: { kind: 'launcher', body: [.07, .08, .34], guard: [.08, .08, .02], barrel: [.058, .42], stock: 0, furn: 'od' } },
  { id: 'sa5', slot: 'launcher', name: 'SA-5 刺針防空飛彈', cls: '導引飛彈', cal: '70mm 紅外線尋標', vel: 95, mode: '鎖定後發射', type: 'sam',
    dmg: 740, rpm: 60, mag: 1, reserve: 3, reload: 3.6, r0: 180, r1: 240, hip: 1.0, ads: 0.15, rv: 1.6, rh: 0.4, adsT: 0.5, mob: 0.84, auto: false, pellets: 1, head: 1, zoom: 2.2,
    note: '只能打空中目標。對準直升機或無人機約一秒，聽到連續鎖定音後發射，兩發可擊落直升機。共 4 發。',
    slots: {},
    snd: { lp: 1400, dur: .6, th: 70, g: 1.0 },
    shape: { kind: 'launcher', body: [.055, .07, .3], guard: [.06, .06, .02], barrel: [.038, .68], stock: 0, furn: 'od' } }
];

G.ATT = {
  optic: {
    none: { name: '機械瞄具', fx: '原廠配置，最輕', m: {} },
    reddot: { name: '紅點瞄具', fx: '視野乾淨 · 1.35×', m: { zoom: 1.35, adsT: 1.03 } },
    holo: { name: '全息瞄具', fx: '環形準星 · 1.6×', m: { zoom: 1.6, adsT: 1.06 } },
    x4: { name: '4 倍戰鬥鏡', fx: '中距離 · 開鏡較慢', m: { zoom: 4, adsT: 1.16, ads: .7, scope: 1 } },
    x8: { name: '8 倍狙擊鏡', fx: '遠距離 · 開鏡最慢', m: { zoom: 8, adsT: 1.28, ads: .6, scope: 1 } }
  },
  muzzle: {
    none: { name: '原廠槍口', fx: '無修正', m: {} },
    supp: { name: '消音器', fx: '敵人較慢鎖定你 · 射程 −10%', m: { r: .9, react: 1.6, quiet: 1 } },
    comp: { name: '補償器', fx: '垂直後座 −22%', m: { rv: .78, adsT: 1.04 } },
    brake: { name: '制退器', fx: '水平後座 −30%', m: { rh: .7, rv: .94 } },
    choke: { name: '收束器', fx: '彈丸散布 −25%', m: { hip: .75, ads: .75 } }
  },
  under: {
    none: { name: '無', fx: '保持輕巧', m: {} },
    vgrip: { name: '垂直握把', fx: '後座 −15% · 機動略降', m: { rv: .85, rh: .85, mob: .98 } },
    agrip: { name: '斜角握把', fx: '開鏡速度 +18%', m: { adsT: .82 } },
    laser: { name: '雷射指示器', fx: '腰射散布 −40%', m: { hip: .6 } },
    bipod: { name: '兩腳架', fx: '後座 −25% · 趴下時再 −40%', m: { rv: .75, rh: .8, adsT: 1.12, mob: .97 } }
  },
  mag: {
    std: { name: '標準彈匣', fx: '原廠載彈量', m: {} },
    ext: { name: '擴充彈匣', fx: '載彈量 +50% · 換彈較慢', m: { mag: 1.5, reload: 1.15, adsT: 1.05 } },
    fast: { name: '快拔彈匣', fx: '換彈時間 −25%', m: { reload: .75 } }
  },
  stock: {
    std: { name: '標準槍托', fx: '原廠配置', m: {} },
    light: { name: '輕量槍托', fx: '機動與開鏡加快 · 後座增加', m: { mob: 1.06, adsT: .88, rv: 1.12 } },
    heavy: { name: '重型槍托', fx: '後座 −16% · 較笨重', m: { rv: .84, rh: .88, mob: .95, adsT: 1.08 } }
  }
};

G.weapon = id => G.WEAPONS.find(w => w.id === id);
G.defaultAtt = function (def) { const a = {}; for (const s of G.SLOTS) if (def.slots[s]) a[s] = def.slots[s][0]; return a; };
G.computeStats = function (def, att) {
  const s = {};
  for (const k of ['dmg', 'rpm', 'mag', 'reserve', 'reload', 'r0', 'r1', 'hip', 'ads', 'rv', 'rh', 'adsT', 'mob', 'pellets', 'head', 'zoom', 'auto']) s[k] = def[k];
  s.scope = 0; s.quiet = 0; s.react = 1;
  for (const slot of G.SLOTS) {
    const id = att && att[slot]; if (!id || !G.ATT[slot][id]) continue;
    const m = G.ATT[slot][id].m;
    for (const k in m) {
      const v = m[k];
      if (k === 'zoom') s.zoom = v; else if (k === 'scope') s.scope = 1; else if (k === 'quiet') s.quiet = 1; else if (k === 'react') s.react = v;
      else if (k === 'r') { s.r0 *= v; s.r1 *= v; } else if (k === 'mag') s.mag = Math.round(def.mag * v); else s[k] *= v;
    }
  }
  return s;
};
G.statBars = function (s) {
  const c = v => Math.round(G.clamp(v, 2, 100));
  return [
    ['傷害', c(s.dmg * s.pellets / 150 * 100)],
    ['射速', c(s.rpm / 1000 * 100)],
    ['射程', c(s.r0 / 120 * 100)],
    ['精準', c(100 - s.ads * 60 - s.hip * 2.5)],
    ['後座控制', c(100 - s.rv * 20 - s.rh * 14)],
    ['機動', c((s.mob - 0.78) / 0.32 * 55 + (0.5 - s.adsT) / 0.4 * 45)]
  ];
};

/* ------------------------------------------------------------------ audio (all synthesized) */
G.audio = (function () {
  let ctx = null, master, revIn, noise, vol = .7, eng = null;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    master = ctx.createGain(); master.gain.value = vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    master.connect(comp); comp.connect(ctx.destination);
    const n = ctx.sampleRate * 2; noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const il = Math.floor(ctx.sampleRate * 1.8), imp = ctx.createBuffer(2, il, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const b = imp.getChannelData(c); for (let i = 0; i < il; i++) b[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / il, 3.2); }
    const conv = ctx.createConvolver(); conv.buffer = imp;
    revIn = ctx.createGain(); revIn.gain.value = .5; revIn.connect(conv);
    const rg = ctx.createGain(); rg.gain.value = .5; conv.connect(rg); rg.connect(master);
    const w = ctx.createBufferSource(); w.buffer = noise; w.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 240;
    const wg = ctx.createGain(); wg.gain.value = .1; w.connect(wf); wf.connect(wg); wg.connect(master); w.start();
  }
  function out(node, pan, rev) {
    let n = node;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = G.clamp(pan, -1, 1); n.connect(p); n = p; }
    n.connect(master);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; n.connect(r); r.connect(revIn); }
  }
  function nz(o) {
    if (!ctx) return;
    const t = ctx.currentTime + (o.at || 0), s = ctx.createBufferSource(); s.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'lowpass'; f.frequency.setValueAtTime(o.f || 2000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur); f.Q.value = o.q || .7;
    const g = ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(o.g || .5, t + (o.atk || .002)); g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    s.connect(f); f.connect(g); out(g, o.pan, o.rev); s.start(t, Math.random() * 1.4, o.dur + .05);
  }
  function tn(o) {
    if (!ctx) return;
    const t = ctx.currentTime + (o.at || 0), os = ctx.createOscillator(); os.type = o.type || 'sine'; os.frequency.setValueAtTime(o.f, t);
    if (o.f2) os.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(o.g || .3, t + (o.atk || .003)); g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    os.connect(g); out(g, o.pan, o.rev); os.start(t); os.stop(t + o.dur + .05);
  }
  return {
    init, setVol(v) { vol = v; if (master) master.gain.value = v; },
    shot(p, quiet) {
      if (quiet) { nz({ f: 1400, type: 'bandpass', q: .8, dur: .09, g: p.g * .45 }); tn({ f: 220, f2: 90, dur: .05, g: .1 }); return; }
      nz({ f: p.lp, f2: p.lp * .25, dur: p.dur, g: p.g, rev: .5 }); nz({ f: 7000, type: 'highpass', dur: .035, g: p.g * .45 });
      tn({ f: p.th, f2: p.th * .35, dur: p.dur * .8, g: p.g * .8, type: 'triangle' });
    },
    eshot(dist, pan) { const a = 1 / (1 + dist / 14); nz({ f: 2200 * a + 500, f2: 300, dur: .14, g: .5 * a + .04, pan, rev: .6 }); tn({ f: 120, f2: 50, dur: .1, g: .28 * a, pan }); },
    boom(dist, pan) { const a = 1 / (1 + dist / 25); nz({ f: 900, f2: 60, dur: 1.3, g: a, pan, rev: .7 }); tn({ f: 70, f2: 28, dur: .9, g: .9 * a, pan }); nz({ f: 3000, type: 'highpass', dur: .08, g: .4 * a, pan }); },
    far() {
      const pan = Math.random() * 2 - 1;
      if (Math.random() < .5) { nz({ f: 300, f2: 60, dur: 1.6, g: .15, pan, rev: .8 }); tn({ f: 55, f2: 30, dur: 1.2, g: .18, pan }); }
      else { const n = 3 + Math.floor(Math.random() * 6); for (let i = 0; i < n; i++) nz({ f: 800, f2: 300, dur: .12, g: .045, pan, at: i * .09 + Math.random() * .02, rev: .8 }); }
    },
    click(at, f) { nz({ f: f || 3000, type: 'bandpass', q: 2, dur: .04, g: .25, at: at || 0 }); },
    reload(dur) { this.click(.1, 2200); this.click(dur * .45, 1500); this.click(dur * .8, 3200); this.click(dur * .88, 2600); },
    hit(head) { tn({ f: head ? 2100 : 1500, dur: .05, g: .14, type: 'square' }); },
    kill() { tn({ f: 880, dur: .07, g: .13, type: 'triangle' }); tn({ f: 1320, dur: .12, g: .13, type: 'triangle', at: .07 }); },
    hurt() { nz({ f: 400, dur: .16, g: .5 }); tn({ f: 90, f2: 50, dur: .15, g: .5 }); },
    dry() { this.click(0, 4000); },
    step() { nz({ f: 480, dur: .07, g: .06 }); },
    flame() { nz({ f: 1100, f2: 500, type: 'bandpass', q: .6, dur: .28, g: .22, atk: .04 }); },
    whistle(d) { tn({ f: 1900, f2: 520, dur: d, g: .07, atk: d * .5 }); },
    shield(broken) { if (broken) { tn({ f: 620, f2: 140, dur: .4, g: .16 }); nz({ f: 2400, type: 'bandpass', q: 1.5, dur: .25, g: .12 }); } else tn({ f: 2700, f2: 1900, dur: .06, g: .07 }); },          // a bullet on a power-armour shield, and the shield giving out
    ui() { tn({ f: 660, dur: .04, g: .07, type: 'square' }); },
    /* continuous engine for the vehicle you drive: two detuned oscillators and filtered noise, pulsed by an LFO
       (track and engine rumble on the ground, rotor thump in the air). kind null fades it out. */
    engine(kind, load, rpm) {
      if (!ctx) return;
      if (!eng) {
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), mix = ctx.createGain(), am = ctx.createGain(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
        const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o1.type = 'sawtooth'; o2.type = 'square'; mix.gain.value = .5; lp.type = 'lowpass'; lp.frequency.value = 400; g.gain.value = 0;
        ns.buffer = noise; ns.loop = true; nf.type = 'bandpass'; nf.frequency.value = 500; nf.Q.value = .6; ng.gain.value = .3; am.gain.value = .6; lg.gain.value = .4; lfo.frequency.value = 10;
        o1.connect(mix); o2.connect(mix); mix.connect(am); ns.connect(nf); nf.connect(ng); ng.connect(am); lfo.connect(lg); lg.connect(am.gain); am.connect(lp); lp.connect(g); g.connect(master);
        o1.start(); o2.start(); ns.start(); lfo.start();
        eng = { o1, o2, lp, g, nf, ng, lfo, lg };
      }
      const t = ctx.currentTime, e = eng, set = (p, v, k) => p.setTargetAtTime(v, t, k || .12);
      if (!kind) { set(e.g.gain, 0, .15); return; }
      if (kind === 'heli') { set(e.o1.frequency, 34 + rpm * 16); set(e.o2.frequency, 17 + rpm * 8); set(e.lfo.frequency, 1.5 + rpm * 5.2); set(e.lg.gain, .55); set(e.ng.gain, .55); set(e.nf.frequency, 380); set(e.lp.frequency, 650 + load * 300); set(e.g.gain, .26 * rpm); }
      else { const f0 = (kind === 'tank' ? 30 : 44) + load * 38; set(e.o1.frequency, f0); set(e.o2.frequency, f0 * .5); set(e.lfo.frequency, 9 + load * 18); set(e.lg.gain, .25); set(e.ng.gain, kind === 'tank' ? .45 : .2); set(e.nf.frequency, kind === 'tank' ? 260 : 600); set(e.lp.frequency, 260 + load * 650); set(e.g.gain, .16 + load * .12); }
    }
  };
})();

/* ------------------------------------------------------------------ procedural textures */
G.makeTextures = function () {
  const T = G.tex = {};
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };
  const tex = (c, rep) => { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  const rnd = Math.random;
  function blotch(g, w, h, n, col, r0, r1, a) {
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h, r = r0 + rnd() * (r1 - r0), gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(' + col + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  function grain(g, w, h, amt) { const id = g.getImageData(0, 0, w, h), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - .5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0); }
  function cracks(g, w, h, n, col) {
    g.strokeStyle = col; g.lineWidth = 1;
    for (let i = 0; i < n; i++) { let x = rnd() * w, y = rnd() * h, a = rnd() * 6.28; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { a += (rnd() - .5) * 1.1; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); } g.stroke(); }
  }
  function pocks(g, w, h, n) { for (let i = 0; i < n; i++) { const x = rnd() * w, y = rnd() * h, r = 1.5 + rnd() * 3.5; g.fillStyle = 'rgba(255,250,235,.25)'; g.beginPath(); g.arc(x, y, r + 1.5, 0, 6.28); g.fill(); g.fillStyle = 'rgba(30,25,20,.7)'; g.beginPath(); g.arc(x, y, r, 0, 6.28); g.fill(); } }
  let c, g;
  // plaster wall (tinted by vertex colour)
  c = cv(512); g = c.getContext('2d'); g.fillStyle = '#dcd6ca'; g.fillRect(0, 0, 512, 512);
  blotch(g, 512, 512, 40, '70,58,44', 20, 130, .13); blotch(g, 512, 512, 14, '255,250,240', 30, 100, .12); blotch(g, 512, 512, 10, '20,18,16', 40, 110, .2);
  for (let i = 0; i < 26; i++) { const x = rnd() * 512, y = rnd() * 300, l = 60 + rnd() * 200, gr = g.createLinearGradient(0, y, 0, y + l); gr.addColorStop(0, 'rgba(50,40,30,.22)'); gr.addColorStop(1, 'rgba(50,40,30,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + rnd() * 7, l); }
  cracks(g, 512, 512, 12, 'rgba(40,32,26,.5)'); pocks(g, 512, 512, 46); grain(g, 512, 512, 22); T.wall = tex(c, true);
  // concrete
  c = cv(256); g = c.getContext('2d'); g.fillStyle = '#bdb9b0'; g.fillRect(0, 0, 256, 256);
  blotch(g, 256, 256, 24, '60,58,54', 14, 70, .16); for (let y = 0; y < 256; y += 64) { g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, y, 256, 2); }
  cracks(g, 256, 256, 5, 'rgba(40,38,36,.45)'); pocks(g, 256, 256, 14); grain(g, 256, 256, 30); T.conc = tex(c, true);
  // dirt ground
  c = cv(512); g = c.getContext('2d'); g.fillStyle = '#7b6b54'; g.fillRect(0, 0, 512, 512);
  blotch(g, 512, 512, 46, '50,40,30', 20, 110, .2); blotch(g, 512, 512, 30, '160,140,110', 16, 80, .16);
  for (let i = 0; i < 700; i++) { g.fillStyle = rnd() < .5 ? 'rgba(40,34,28,.5)' : 'rgba(170,155,130,.5)'; g.beginPath(); g.arc(rnd() * 512, rnd() * 512, .6 + rnd() * 2, 0, 6.28); g.fill(); }
  grain(g, 512, 512, 34); T.ground = tex(c, true); T.ground.repeat.set(110, 110);
  /* grass and scorched earth for the blended ground (tileable: every mark is drawn again across the edges it crosses) */
  const wrapped = (g2, S, fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
  const wblotch = (g2, S, n, col, r0, r1, a) => { for (let i = 0; i < n; i++) { const x = rnd() * S, y = rnd() * S, r = r0 + rnd() * (r1 - r0); wrapped(g2, S, (ox, oy) => { const gr = g2.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, 'rgba(' + col + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + col + ',0)'); g2.fillStyle = gr; g2.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); }); } };
  c = cv(512); g = c.getContext('2d'); g.fillStyle = '#5d6a3a'; g.fillRect(0, 0, 512, 512);
  wblotch(g, 512, 40, '40,52,24', 20, 90, .3); wblotch(g, 512, 30, '128,132,74', 16, 70, .22); wblotch(g, 512, 12, '120,98,62', 14, 50, .25);
  for (let i = 0; i < 5200; i++) {          // blades: short strokes in a spread of greens and straw
    const x = rnd() * 512, y = rnd() * 512, l = 3 + rnd() * 7, a = -1.57 + (rnd() - .5) * 1.2, k = rnd();
    g.strokeStyle = k < .45 ? 'rgba(70,92,38,.7)' : k < .8 ? 'rgba(110,128,60,.65)' : k < .93 ? 'rgba(150,146,88,.6)' : 'rgba(36,46,22,.7)'; g.lineWidth = .8 + rnd() * .8;
    wrapped(g, 512, (ox, oy) => { if (x + ox < -10 || x + ox > 522 || y + oy < -10 || y + oy > 522) return; g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); });
  }
  grain(g, 512, 512, 22); T.grass = tex(c, true);
  c = cv(512); g = c.getContext('2d'); g.fillStyle = '#34302b'; g.fillRect(0, 0, 512, 512);
  wblotch(g, 512, 36, '18,16,14', 20, 100, .45); wblotch(g, 512, 26, '120,114,104', 14, 60, .22); wblotch(g, 512, 10, '96,58,30', 10, 40, .25);
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() < .6 ? 'rgba(14,12,10,.6)' : 'rgba(150,144,132,.45)'; g.beginPath(); g.arc(rnd() * 512, rnd() * 512, .5 + rnd() * 1.8, 0, 6.28); g.fill(); }
  cracks(g, 512, 512, 14, 'rgba(10,9,8,.6)'); grain(g, 512, 512, 26); T.scorch = tex(c, true);
  // asphalt
  c = cv(512); g = c.getContext('2d'); g.fillStyle = '#4a4843'; g.fillRect(0, 0, 512, 512);
  blotch(g, 512, 512, 30, '25,24,22', 20, 100, .25); blotch(g, 512, 512, 22, '120,105,85', 20, 90, .16);
  cracks(g, 512, 512, 16, 'rgba(15,14,12,.7)'); grain(g, 512, 512, 36); T.asphalt = tex(c, true);
  // burlap
  c = cv(128); g = c.getContext('2d'); g.fillStyle = '#c2b99c'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 4) { g.fillStyle = 'rgba(60,45,25,.13)'; g.fillRect(i, 0, 1, 128); g.fillRect(0, i, 128, 1); }
  blotch(g, 128, 128, 8, '70,55,35', 10, 50, .2); grain(g, 128, 128, 24); T.sand = tex(c, true);
  // burnt metal
  c = cv(256); g = c.getContext('2d'); g.fillStyle = '#a8a59e'; g.fillRect(0, 0, 256, 256);
  blotch(g, 256, 256, 18, '130,62,24', 14, 70, .34); blotch(g, 256, 256, 16, '10,9,8', 20, 90, .42);
  g.strokeStyle = 'rgba(230,225,215,.22)'; for (let i = 0; i < 30; i++) { const x = rnd() * 256, y = rnd() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 50, y + (rnd() - .5) * 8); g.stroke(); }
  grain(g, 256, 256, 20); T.metal = tex(c, true);
  // crate wood
  c = cv(256); g = c.getContext('2d'); g.fillStyle = '#b3a183'; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 43) { g.fillStyle = 'rgba(40,28,14,.5)'; g.fillRect(x, 0, 2, 256); }
  g.strokeStyle = 'rgba(70,50,25,.25)'; for (let i = 0; i < 60; i++) { const x = rnd() * 256; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rnd() - .5) * 8, 256); g.stroke(); }
  blotch(g, 256, 256, 10, '40,30,20', 16, 60, .22); grain(g, 256, 256, 18); T.wood = tex(c, true);
  // soft glow
  c = cv(128); g = c.getContext('2d'); let gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); T.soft = tex(c);
  // smoke puff
  c = cv(128); g = c.getContext('2d');
  for (let i = 0; i < 11; i++) { const a = rnd() * 6.28, d = rnd() * 26, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 22 + rnd() * 16; gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.38)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  T.smoke = tex(c);
  // muzzle flash
  c = cv(128); g = c.getContext('2d'); g.translate(64, 64);
  gr = g.createRadialGradient(0, 0, 0, 0, 0, 34); gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(.4, 'rgba(255,190,90,.7)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
  g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
  for (let i = 0; i < 7; i++) { g.rotate(6.28 / 7 + rnd() * .3); const l = 38 + rnd() * 24, lg = g.createLinearGradient(0, 0, l, 0); lg.addColorStop(0, 'rgba(255,230,170,.9)'); lg.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = lg; g.beginPath(); g.moveTo(0, -5); g.lineTo(l, 0); g.lineTo(0, 5); g.fill(); }
  T.flash = tex(c);
  // bullet hole
  c = cv(64); g = c.getContext('2d'); gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  gr.addColorStop(0, 'rgba(8,7,6,.95)'); gr.addColorStop(.28, 'rgba(18,15,12,.85)'); gr.addColorStop(.45, 'rgba(60,52,44,.4)'); gr.addColorStop(1, 'rgba(60,52,44,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); T.hole = tex(c);
  // crater / scorch
  c = cv(256); g = c.getContext('2d'); gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(12,10,8,.9)'); gr.addColorStop(.5, 'rgba(20,16,12,.6)'); gr.addColorStop(1, 'rgba(20,16,12,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256); g.translate(128, 128); g.strokeStyle = 'rgba(10,8,6,.35)';
  for (let i = 0; i < 40; i++) { const a = rnd() * 6.28, l = 60 + rnd() * 60; g.lineWidth = 1 + rnd() * 4; g.beginPath(); g.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke(); }
  T.crater = tex(c);
  // camouflage weave (multiplied by vertex colour on uniforms and gear)
  c = cv(256); g = c.getContext('2d'); g.fillStyle = '#f1ece0'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * 256, y = rnd() * 256, n = 5 + Math.floor(rnd() * 4), r = 8 + rnd() * 20; g.fillStyle = ['rgba(70,72,48,.42)', 'rgba(30,28,20,.36)', 'rgba(120,104,70,.32)'][i % 3];
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { g.beginPath(); for (let k = 0; k < n; k++) { const a = k / n * 6.283, rr = r * (.55 + ((i * 7 + k * 13) % 10) / 12); g.lineTo(x + ox + Math.cos(a) * rr, y + oy + Math.sin(a) * rr * .7); } g.closePath(); g.fill(); }
  }
  for (let i = 0; i < 256; i += 3) { g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(i, 0, 1, 256); g.fillRect(0, i, 256, 1); }
  grain(g, 256, 256, 16); T.camo = tex(c, true);
  return T;
};
G.makeSky = function (sunU, pal, sunV) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  let gr = g.createLinearGradient(0, 0, 0, 512);
  const stops = pal ? pal.stops : [[0, '#2d3238'], [.28, '#565450'], [.42, '#8d7862'], [.5, '#c29a6c'], [.53, '#8c7459'], [1, '#4e4336']], sunC = pal ? pal.sun : '255,190,120', sy = pal ? sunV * 512 : 236, dark = pal ? pal.dark : 1;
  for (const st of stops) gr.addColorStop(st[0], st[1]);
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  for (const off of [-1024, 0, 1024]) {
    const x = sunU * 1024 + off; gr = g.createRadialGradient(x, sy, 0, x, sy, 230);
    gr.addColorStop(0, 'rgba(' + sunC + ',.95)'); gr.addColorStop(.12, 'rgba(' + sunC + ',.5)'); gr.addColorStop(1, 'rgba(' + sunC + ',0)');
    g.fillStyle = gr; g.fillRect(x - 230, sy - 230, 460, 460);
  }
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * 1024, y = 60 + Math.random() * 190, rx = 60 + Math.random() * 150, ry = 10 + Math.random() * 30;
    g.save(); g.translate(x, y); g.scale(1, ry / rx); gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    const dk2 = Math.random() < .7; gr.addColorStop(0, dk2 ? 'rgba(28,26,25,' + (.34 * dark).toFixed(3) + ')' : 'rgba(235,225,210,.16)'); gr.addColorStop(1, 'rgba(28,26,25,0)');
    g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
};
