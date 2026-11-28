'use strict';
/* g-glb.js — a small reader for binary glTF (.glb), enough for the vehicle and soldier models in assets/models:
   node tree (matrix or TRS), triangle meshes (position, normal, uv, indices), metal/rough PBR materials with base colour,
   metal/rough, normal and emissive textures (embedded images), alpha modes and double-sided faces.
   G.loadGLB(url) resolves, once the embedded images have decoded, to a THREE.Group holding the scene, with every node named as in the file
   (node extras in userData.extras).
   Each colour texture also gets its average linear brightness (texture.userData.lum) once its image has loaded, which the camouflage
   shader uses to keep the original light and dark; G.texClone(t) copies a texture that may still be loading (it fills in on load). */
(function () {
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

  function parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a glb file');
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), start = off + 8;
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
      else if (type === 0x004E4942) bin = buf.slice(start, start + len);
      off = start + len;
    }
    return { json, bin };
  }

  /* one accessor as a flat typed array (de-interleaved, normalised integers turned into floats when asked) */
  function accessor(j, bin, i, toFloat) {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], n = NC[a.type], T = CT[a.componentType];
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 0, es = T.BYTES_PER_ELEMENT * n;
    let arr;
    if (!stride || stride === es) arr = new T(bin, base, a.count * n);
    else {
      arr = new T(a.count * n); const src = new DataView(bin);
      const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) arr[k * n + c] = src[get](base + k * stride + c * T.BYTES_PER_ELEMENT, true);
    }
    if (toFloat && !(arr instanceof Float32Array)) { const f = new Float32Array(arr.length), d = a.normalized ? NORM[a.componentType] : 1; for (let k = 0; k < arr.length; k++) f[k] = arr[k] / d; arr = f; }
    return { arr, n };
  }

  function build(j, bin) {
    const texCache = {}, waits = [];
    function texture(ti, srgb) {
      const key = ti + (srgb ? 's' : 'l'); if (texCache[key]) return texCache[key];
      const t = j.textures[ti], img = j.images[t.source], bv = j.bufferViews[img.bufferView];
      const blob = new Blob([new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength)], { type: img.mimeType || 'image/png' });
      const tex = new THREE.Texture(); tex.flipY = false; if (srgb) tex.encoding = THREE.sRGBEncoding;
      const s = t.sampler != null ? j.samplers[t.sampler] : {};
      const wrap = w => w === 33071 ? THREE.ClampToEdgeWrapping : w === 33648 ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
      tex.wrapS = wrap(s.wrapS); tex.wrapT = wrap(s.wrapT); tex.anisotropy = 4;
      const im = new Image(), url = URL.createObjectURL(blob);
      tex.userData = { clones: [] };          // (r128 textures have no userData of their own)
      im.onload = () => {
        tex.image = im; tex.needsUpdate = true; URL.revokeObjectURL(url);
        /* typical brightness of the paint: the 65th percentile, so the dark unused corners of a texture atlas do not drag it down */
        if (srgb) { try { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data, L = []; for (let k = 0; k < d.length; k += 4) L.push(.2126 * (d[k] / 255) ** 2.2 + .7152 * (d[k + 1] / 255) ** 2.2 + .0722 * (d[k + 2] / 255) ** 2.2); L.sort((a, b) => a - b); tex.userData.lum = L[Math.floor(L.length * .65)]; } catch (e) { } }
        for (const t2 of tex.userData.clones) { t2.image = im; t2.needsUpdate = true; } tex.userData.clones = null;
      };
      waits.push(new Promise(res => { im.addEventListener('load', res); im.addEventListener('error', res); setTimeout(res, 8000); }));
      im.src = url;
      return (texCache[key] = tex);
    }
    const mats = (j.materials || []).map(m => {
      const p = m.pbrMetallicRoughness || {}, o = { roughness: p.roughnessFactor == null ? 1 : p.roughnessFactor, metalness: p.metallicFactor == null ? 1 : p.metallicFactor };
      const mat = new THREE.MeshStandardMaterial(o); mat.name = m.name || '';
      if (p.baseColorFactor) { mat.color.setRGB(p.baseColorFactor[0], p.baseColorFactor[1], p.baseColorFactor[2]); if (p.baseColorFactor[3] < 1) { mat.opacity = p.baseColorFactor[3]; } }
      if (p.baseColorTexture) mat.map = texture(p.baseColorTexture.index, true);
      if (p.metallicRoughnessTexture) { mat.roughnessMap = mat.metalnessMap = texture(p.metallicRoughnessTexture.index, false); }
      if (m.normalTexture) { mat.normalMap = texture(m.normalTexture.index, false); const s = m.normalTexture.scale || 1; mat.normalScale.set(s, -s); }
      if (m.emissiveTexture) { mat.emissiveMap = texture(m.emissiveTexture.index, true); mat.emissive.setRGB(1, 1, 1); }
      if (m.emissiveFactor) mat.emissive.setRGB(m.emissiveFactor[0], m.emissiveFactor[1], m.emissiveFactor[2]);
      if (m.alphaMode === 'BLEND') { mat.transparent = true; mat.depthWrite = false; }
      else if (m.alphaMode === 'MASK') mat.alphaTest = m.alphaCutoff == null ? .5 : m.alphaCutoff;
      const tr = m.extensions && m.extensions.KHR_materials_transmission;          // glass: drawn as see-through
      if (tr && tr.transmissionFactor > 0) { mat.transparent = true; mat.opacity = Math.min(mat.opacity, 1 - tr.transmissionFactor * .6); mat.depthWrite = false; }
      if (m.doubleSided) mat.side = THREE.DoubleSide;
      if (m.extras && m.extras.lum) mat.userData.lum = m.extras.lum;
      return mat;
    });
    const defMat = new THREE.MeshStandardMaterial({ color: 0x808080, roughness: .8 });
    const geoCache = {};
    function primGeo(mi, pi) {
      const key = mi + ':' + pi; if (geoCache[key]) return geoCache[key];
      const pr = j.meshes[mi].primitives[pi], at = pr.attributes, g = new THREE.BufferGeometry();
      const P = accessor(j, bin, at.POSITION, true); g.setAttribute('position', new THREE.BufferAttribute(P.arr, 3));
      if (at.NORMAL != null) g.setAttribute('normal', new THREE.BufferAttribute(accessor(j, bin, at.NORMAL, true).arr, 3));
      if (at.TEXCOORD_0 != null) g.setAttribute('uv', new THREE.BufferAttribute(accessor(j, bin, at.TEXCOORD_0, true).arr, 2));
      if (pr.indices != null) { const I = accessor(j, bin, pr.indices, false).arr; g.setIndex(new THREE.BufferAttribute(I instanceof Uint8Array ? new Uint16Array(I) : I, 1)); }
      if (at.NORMAL == null) g.computeVertexNormals();
      g.computeBoundingBox(); g.computeBoundingSphere();
      return (geoCache[key] = g);
    }
    const _m = new THREE.Matrix4();
    function node(ni) {
      const n = j.nodes[ni], o = new THREE.Group(); o.name = n.name || ''; if (n.extras) o.userData.extras = n.extras;
      if (n.matrix) { _m.fromArray(n.matrix); _m.decompose(o.position, o.quaternion, o.scale); }
      else { if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); }
      if (n.mesh != null) j.meshes[n.mesh].primitives.forEach((pr, pi) => {
        if (pr.mode != null && pr.mode !== 4) return;          // triangles only
        const me = new THREE.Mesh(primGeo(n.mesh, pi), pr.material != null ? mats[pr.material] : defMat); me.name = o.name; o.add(me);
      });
      for (const c of n.children || []) o.add(node(c));
      return o;
    }
    const root = new THREE.Group();
    for (const ni of j.scenes[j.scene || 0].nodes) root.add(node(ni));
    root.userData.gltf = { asset: j.asset, materials: mats };
    return Promise.all(waits).then(() => root);
  }

  G.texClone = function (t) {
    const ud = t.userData; t.userData = {};          // Texture.copy deep-copies userData through JSON, which must not see the clone list
    const c = t.clone(); t.userData = ud; c.userData = { lum: ud.lum };
    if (ud.clones) ud.clones.push(c); else c.needsUpdate = true;
    return c;
  };
  G.loadGLB = function (url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(url + ': ' + r.status); return r.arrayBuffer(); }).then(buf => { const p = parse(buf); return build(p.json, p.bin); });
  };
})();
