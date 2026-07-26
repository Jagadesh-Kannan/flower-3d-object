import * as THREE from 'three';

/**
 * Procedural White Hibiscus / Rose-of-Sharon bloom.
 *
 * Built from object-sculpt-spec.json. All colours are pixel-derived: crops were
 * white-balanced against the petal field as an illuminant probe (gain
 * [1.267, 1.097, 1.000] removed the overcast blue-sky cast) before sampling.
 * Raw photo pixels are NOT used directly as albedo.
 *
 * Geometry note: petals are wedges of a surface of revolution (a funnel), not
 * bent planes. Radius grows slowly then flares (R = r0 + k*v^2) while height
 * rises fast then levels (H = h*v^0.55), which is what produces the trumpet
 * profile seen in the side-view references.
 */

const PETAL_COUNT = 5;
const SEPAL_COUNT = 5;
const STIGMA_LOBE_COUNT = 5;
const ANTHER_COUNT = 78;

// ---- pixel-derived palette (white-balanced) --------------------------------
const COL = {
  petalAlbedo: '#F7F6F3', // measured field #D8D8D8–#E4E4E4 under shading
  petalWarm: '#F2EBE4',
  blotchDeep: '#8E0C20', // measured #6C0C18 / #780C24 in throat shadow
  blotchMid: '#B8213F',
  blotchFeather: '#DE8FA0',
  veinTint: '#DCD9E2',
  column: '#F8F5EA', // measured #FCFCF0
  anther: '#FBF2DE', // measured #FCF0E4 / #FCF0D8 — cream, only faintly yellow
  stigma: '#FFFFFF',
  sepal: '#38431A', // measured #30300C / #242400 — dark olive, not bright green
  sepalMid: '#5C6B2E',
  stem: '#42561F',
};

// ---- deterministic noise ---------------------------------------------------
function makeRand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function smoothstep(t) { return t * t * (3 - 2 * t); }
function clamp01(v) { return Math.max(0, Math.min(1, v)); }

// value noise on a 1D axis, deterministic
function noise1(x, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n) => {
    let v = Math.imul(n ^ seed, 374761393);
    v = (v ^ (v >>> 13)) >>> 0;
    return (v % 1000) / 1000;
  };
  return h(i) * (1 - smoothstep(f)) + h(i + 1) * smoothstep(f);
}

// ---------------------------------------------------------------------------
// Funnel profile — shared by petal geometry so all petals sit on one surface
// ---------------------------------------------------------------------------
const FUNNEL = {
  r0: 0.10,
  rMax: 1.0,
  hMax: 0.86,
  halfWidthBase: 0.63, // pi/5 → the 5 petals close the throat tube
  halfWidthRim: 0.88, // wider at rim → heavy overlap, as referenced
  twist: 0.20, // pinwheel lean
  recurve: 0.10, // rim curls back down
};

function funnelRadius(v) {
  return FUNNEL.r0 + (FUNNEL.rMax - FUNNEL.r0) * Math.pow(v, 2.0);
}
function funnelHeight(v) {
  let h = FUNNEL.hMax * Math.pow(v, 0.55);
  if (v > 0.8) h -= FUNNEL.recurve * Math.pow((v - 0.8) / 0.2, 2);
  return h;
}
function funnelHalfWidth(v) {
  const t = smoothstep(clamp01(v));
  let hw = FUNNEL.halfWidthBase + (FUNNEL.halfWidthRim - FUNNEL.halfWidthBase) * t;
  if (v > 0.93) hw *= 1 - 0.10 * Math.pow((v - 0.93) / 0.07, 2); // round the corners
  return hw;
}

function buildPetalGeometry({ seed = 0, index = 0 } = {}) {
  const segU = 40;
  const segV = 56;
  const rand = makeRand(seed * 9176 + 17);
  const jitter = (rand() - 0.5);

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV;
    const R = funnelRadius(v);
    const H = funnelHeight(v);
    const HW = funnelHalfWidth(v);
    const twist = FUNNEL.twist * v;

    // ruffle: only near the rim, low-frequency + noise, per-petal phase
    const rimMask = Math.pow(clamp01((v - 0.55) / 0.45), 2.2);

    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU;
      const uc = u * 2 - 1; // -1..1 across petal width

      let ang = uc * HW + twist;

      // ---- ruffle displacement (rim crimping) ----
      const ruffle =
        Math.sin(uc * 5.0 * Math.PI + seed * 2.3) * 0.55 +
        Math.sin(uc * 11.0 * Math.PI + seed * 1.1) * 0.28 +
        (noise1(uc * 9 + seed * 3, seed + 91) - 0.5) * 0.9;

      // ---- radial vein ridges ----
      const vein = Math.sin(uc * 11 * Math.PI) * Math.pow(v, 0.7);

      // surface point
      let r = R;
      let y = H;

      // ruffle pushes the rim in/out radially and up/down
      r += ruffle * 0.075 * rimMask;
      y += ruffle * 0.055 * rimMask;

      // vein ridge displaces along the local surface normal (approx: radial+up)
      const veinAmp = 0.011 * vein;
      r += veinAmp * 0.35;
      y += veinAmp;

      // crepe micro-crinkle
      const crinkle = (noise1(uc * 40 + v * 55, seed + 7) - 0.5) * 0.006 * (0.4 + v);
      y += crinkle;

      // per-petal offset along the surface normal so overlapping petals never
      // z-fight and read as separate layers
      const layerLift = index * 0.0055 * v;
      r += layerLift * 0.3;
      y += layerLift;

      // slight per-petal asymmetry so the whorl isn't mechanically perfect
      ang += jitter * 0.045 * v;

      positions.push(r * Math.sin(ang), y, r * Math.cos(ang));
      uvs.push(u, v);
    }
  }

  for (let iv = 0; iv < segV; iv += 1) {
    for (let iu = 0; iu < segU; iu += 1) {
      const a = iv * (segU + 1) + iu;
      const b = a + segU + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Petal textures. v = radial (0 throat → 1 rim), u = across petal width.
// ---------------------------------------------------------------------------
function buildPetalAlbedo(seed = 0) {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // base white
  ctx.fillStyle = COL.petalAlbedo;
  ctx.fillRect(0, 0, W, H);

  // faint warm wash toward the throat
  const warm = ctx.createLinearGradient(0, H, 0, 0);
  warm.addColorStop(0, COL.petalWarm);
  warm.addColorStop(0.35, COL.petalAlbedo);
  ctx.fillStyle = warm;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;

  // radial veins (subtle, converge toward throat → narrower spacing at low v)
  ctx.strokeStyle = COL.veinTint;
  ctx.lineWidth = 1.2;
  for (let i = 0; i <= 22; i += 1) {
    const u = i / 22;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    for (let iy = 0; iy <= 40; iy += 1) {
      const v = iy / 40;
      // veins fan out: converge at u=0.5 when v→0
      const uu = 0.5 + (u - 0.5) * (0.15 + 0.85 * v);
      const x = uu * W;
      const y = (1 - v) * H;
      if (iy === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // ---- throat blotch: lobed, sharp-ish, feathered radiating outer edge ----
  // strongest at petal centre (u=0.5), fading to a pale wedge at the petal
  // edges — that pale wedge is what separates the blotch lobes in the reference
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const deep = hexRgb(COL.blotchDeep);
  const mid = hexRgb(COL.blotchMid);
  const feather = hexRgb(COL.blotchFeather);

  for (let px = 0; px < W; px += 1) {
    const u = px / (W - 1);
    const uc = Math.abs(u - 0.5) * 2; // 0 centre → 1 edge

    // lobe falloff across the petal width
    const lobe = Math.pow(clamp01(1 - Math.pow(uc, 2.6)), 0.9);

    // feathered radius: base extent modulated by streak noise along u
    const streak = noise1(u * 26, seed * 13 + 3) - 0.5;
    const edge = (0.20 + streak * 0.055) * (0.35 + 0.65 * lobe);
    const soft = 0.075 + Math.abs(streak) * 0.05;

    for (let py = 0; py < H; py += 1) {
      const v = 1 - py / (H - 1);
      if (v > edge + soft) continue;

      // 1 deep in the core → 0 past the feathered edge
      let t = clamp01((edge + soft - v) / (edge + soft));
      t = Math.pow(t, 0.75) * lobe;
      if (t <= 0.002) continue;

      // colour ramp: feather → mid → deep as we approach the throat
      let cr, cg, cb;
      if (t < 0.45) {
        const k = t / 0.45;
        cr = feather[0] + (mid[0] - feather[0]) * k;
        cg = feather[1] + (mid[1] - feather[1]) * k;
        cb = feather[2] + (mid[2] - feather[2]) * k;
      } else {
        const k = (t - 0.45) / 0.55;
        cr = mid[0] + (deep[0] - mid[0]) * k;
        cg = mid[1] + (deep[1] - mid[1]) * k;
        cb = mid[2] + (deep[2] - mid[2]) * k;
      }

      const a = Math.pow(t, 0.55);
      const o = (py * W + px) * 4;
      d[o] = d[o] * (1 - a) + cr * a;
      d[o + 1] = d[o + 1] * (1 - a) + cg * a;
      d[o + 2] = d[o + 2] * (1 - a) + cb * a;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function hexRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// independent roughness map — NOT derived from albedo
function buildPetalRoughness(seed = 0) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b8b8b8'; // ~0.72 base, matte crepe
  ctx.fillRect(0, 0, S, S);

  // crepe mottle
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const n = (noise1(x * 0.28 + seed, seed + 5) + noise1(y * 0.31 + seed * 2, seed + 9)) * 0.5;
      const o = (y * S + x) * 4;
      const val = d[o] + (n - 0.5) * 26;
      d[o] = d[o + 1] = d[o + 2] = Math.max(0, Math.min(255, val));
    }
  }
  ctx.putImageData(img, 0, 0);

  // water droplets — seeded scatter, NOT reference-exact placement
  const rand = makeRand(seed * 771 + 5);
  const n = 7 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i += 1) {
    const x = rand() * S;
    const y = rand() * S * 0.8 + S * 0.1;
    const r = 3 + rand() * 5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#2b2b2b'); // roughness ~0.17 → wet specular
    g.addColorStop(0.7, '#5a5a5a');
    g.addColorStop(1, '#b8b8b8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

// independent normal map from its own height field (crepe + veins)
function buildPetalNormal(seed = 0) {
  const S = 256;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const u = x / S, v = y / S;
      const uu = 0.5 + (u - 0.5) * (0.15 + 0.85 * (1 - v));
      const vein = Math.sin(uu * 11 * Math.PI * 2) * 0.5;
      const crepe =
        (noise1(u * 90 + seed, seed + 21) - 0.5) * 0.8 +
        (noise1(v * 120 + seed * 3, seed + 33) - 0.5) * 0.5;
      h[y * S + x] = vein * 0.55 + crepe * 0.45;
    }
  }
  const data = new Uint8Array(S * S * 4);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const len = Math.hypot(-dx, -dy, 1);
      const o = (y * S + x) * 4;
      data[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      data[o + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      data[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function createPetalMaterial(seed) {
  return new THREE.MeshPhysicalMaterial({
    map: buildPetalAlbedo(seed),
    roughnessMap: buildPetalRoughness(seed),
    normalMap: buildPetalNormal(seed),
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 1.0, // modulated by the map
    metalness: 0.0,
    transmission: 0.28, // thin translucent membrane
    thickness: 0.05,
    ior: 1.36,
    sheen: 0.35,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#ffe9ee'),
    clearcoat: 0.0, // crepe petal is matte — no clearcoat
    side: THREE.DoubleSide,
    envMapIntensity: 0.75,
  });
}

// ---------------------------------------------------------------------------
// Staminal column, anthers, stigma
// ---------------------------------------------------------------------------
function buildColumnCurve() {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.02, 0),
    new THREE.Vector3(0, 0.14, 0.004),
    new THREE.Vector3(0, 0.26, 0.010),
    new THREE.Vector3(0, 0.36, 0.018),
  ]);
}

function buildAntherKnob(rand) {
  const g = new THREE.IcosahedronGeometry(0.010 + rand() * 0.005, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const k = 1 + (rand() - 0.5) * 0.5;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
function buildCalyxSepalGeometry() {
  const segV = 16, segU = 7;
  const H = 0.26, Wd = 0.085;
  const pos = [], uv = [], idx = [];
  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV;
    const taper = Math.pow(1 - v, 0.75);
    const cup = Math.sin(v * Math.PI * 0.85) * 0.045;
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU;
      const uc = u - 0.5;
      pos.push(uc * Wd * taper, v * H, cup + Math.pow(Math.abs(uc) * 2, 2) * 0.02);
      uv.push(u, v);
    }
  }
  for (let iv = 0; iv < segV; iv += 1) {
    for (let iu = 0; iu < segU; iu += 1) {
      const a = iv * (segU + 1) + iu, b = a + segU + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// sepal albedo: dark olive with a pale midrib stripe
function buildSepalTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = COL.sepal;
  ctx.fillRect(0, 0, S, S);
  const g = ctx.createLinearGradient(S * 0.42, 0, S * 0.58, 0);
  g.addColorStop(0, COL.sepal);
  g.addColorStop(0.5, COL.sepalMid);
  g.addColorStop(1, COL.sepal);
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.8;
  ctx.fillRect(S * 0.42, 0, S * 0.16, S);
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStemGeometry({ height = 0.85, rTop = 0.030, rBot = 0.038 } = {}) {
  const g = new THREE.CylinderGeometry(rTop, rBot, height, 16, 12, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 1) {
    const y = p.getY(i);
    const t = y / height + 0.5;
    const x = p.getX(i), z = p.getZ(i);
    const ang = Math.atan2(z, x);
    const rib = Math.sin(ang * 7) * 0.0012;
    const bend = Math.pow(t, 2) * 0.045;
    p.setXYZ(i, x + Math.cos(ang) * rib, y, z + Math.sin(ang) * rib + bend);
  }
  g.translate(0, height / 2, 0);
  g.computeVertexNormals();
  return g;
}

/**
 * @param {object} [options]
 * @returns {{ root: THREE.Group }}
 */
export function createHibiscusFlowerModel(options = {}) {
  const { castShadow = true, receiveShadow = true } = options;

  const root = new THREE.Group();
  root.name = 'hibiscusRoot';

  const nodes = {};
  const sockets = {};
  const pivots = {};
  const destructionGroups = { 'petal-whorl': [], calyx: [], column: [] };
  const swayTargets = [];

  const setShadow = (m) => { m.castShadow = castShadow; m.receiveShadow = receiveShadow; };

  // ---- stem ----
  const stemMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(COL.stem), roughness: 0.72, metalness: 0.0,
  });
  const stemPivot = new THREE.Group();
  stemPivot.name = 'stemPivot';
  stemPivot.position.set(0, -0.88, 0);
  root.add(stemPivot);
  pivots.stem = stemPivot;

  const stem = new THREE.Mesh(buildStemGeometry(), stemMat);
  stem.name = 'stem';
  setShadow(stem);
  stemPivot.add(stem);
  nodes.stem = stem;

  // ---- calyx ----
  const calyxPivot = new THREE.Group();
  calyxPivot.name = 'calyxPivot';
  calyxPivot.position.set(0, 0.85, 0.045);
  stemPivot.add(calyxPivot);
  pivots.calyx = calyxPivot;
  sockets['stem-top'] = calyxPivot;

  const sepalMat = new THREE.MeshStandardMaterial({
    map: buildSepalTexture(), roughness: 0.68, metalness: 0.0, side: THREE.DoubleSide,
  });
  const sepalGeo = buildCalyxSepalGeometry();
  for (let i = 0; i < SEPAL_COUNT; i += 1) {
    const ang = (i / SEPAL_COUNT) * Math.PI * 2;
    const p = new THREE.Group();
    p.rotation.y = ang;
    const s = new THREE.Mesh(sepalGeo, sepalMat);
    s.name = `calyxSepal_${i}`;
    s.position.set(0, 0, 0.055);
    s.rotation.x = -0.30;
    setShadow(s);
    p.add(s);
    calyxPivot.add(p);
    destructionGroups.calyx.push(s);
    nodes[`calyxSepal_${i}`] = s;
  }

  // ---- petal whorl ----
  const whorlPivot = new THREE.Group();
  whorlPivot.name = 'petalWhorlPivot';
  whorlPivot.position.set(0, 0.16, 0);
  calyxPivot.add(whorlPivot);
  pivots.petalWhorl = whorlPivot;
  sockets['calyx-top'] = whorlPivot;

  for (let i = 0; i < PETAL_COUNT; i += 1) {
    const ang = (i / PETAL_COUNT) * Math.PI * 2;
    const petalPivot = new THREE.Group();
    petalPivot.name = `petalPivot_${i}`;
    petalPivot.rotation.y = ang;

    const mesh = new THREE.Mesh(
      buildPetalGeometry({ seed: i + 1, index: i }),
      createPetalMaterial(i + 1),
    );
    mesh.name = `petal_${i}`;
    setShadow(mesh);
    petalPivot.add(mesh);
    whorlPivot.add(petalPivot);

    pivots[`petal_${i}`] = petalPivot;
    nodes[`petal_${i}`] = mesh;
    destructionGroups['petal-whorl'].push(mesh);
    swayTargets.push({ pivot: petalPivot, base: ang, phase: i * 1.257, amp: 0.020 });
  }

  // ---- staminal column ----
  const columnPivot = new THREE.Group();
  columnPivot.name = 'staminalColumnPivot';
  columnPivot.position.set(0, 0.0, 0);
  whorlPivot.add(columnPivot);
  pivots.staminalColumn = columnPivot;
  sockets['throat-centre'] = columnPivot;

  const curve = buildColumnCurve();
  const columnMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(COL.column),
    roughness: 0.42, metalness: 0.0, clearcoat: 0.15, clearcoatRoughness: 0.5,
    sheen: 0.2, sheenColor: new THREE.Color('#fff6e0'),
  });
  const column = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 40, 0.030, 14, false),
    columnMat,
  );
  column.name = 'staminalColumn';
  setShadow(column);
  columnPivot.add(column);
  nodes.staminalColumn = column;
  destructionGroups.column.push(column);

  // ---- anther mass: dense granular knobs on short filaments, upper column ----
  const antherMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(COL.anther), roughness: 0.88, metalness: 0.0,
  });
  const filamentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFDF6'), roughness: 0.6, metalness: 0.0,
  });
  const rand = makeRand(4242);
  const antherGroup = new THREE.Group();
  antherGroup.name = 'antherMass';
  columnPivot.add(antherGroup);
  nodes.antherMass = antherGroup;

  const knobGeo = buildAntherKnob(rand);
  const antherMesh = new THREE.InstancedMesh(knobGeo, antherMat, ANTHER_COUNT);
  antherMesh.name = 'antherClusters';
  setShadow(antherMesh);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const filamentGeo = new THREE.CylinderGeometry(0.0016, 0.0016, 1, 4, 1);
  const filaments = new THREE.InstancedMesh(filamentGeo, filamentMat, ANTHER_COUNT);
  filaments.name = 'antherFilaments';
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < ANTHER_COUNT; i += 1) {
    // dense over the upper ~60% of the column, thinning toward the very top
    const t = 0.34 + Math.pow(rand(), 0.85) * 0.60;
    const base = curve.getPointAt(Math.min(t, 1));
    const ang = rand() * Math.PI * 2;
    const out = 0.030 + rand() * 0.036;

    pos.set(base.x + Math.cos(ang) * out, base.y + (rand() - 0.5) * 0.012, base.z + Math.sin(ang) * out);
    const s = 0.8 + rand() * 0.7;
    scl.set(s, s, s);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m4.compose(pos, q, scl);
    antherMesh.setMatrixAt(i, m4);

    // filament from column surface out to the knob
    const inner = new THREE.Vector3(base.x + Math.cos(ang) * 0.026, base.y, base.z + Math.sin(ang) * 0.026);
    const mid = inner.clone().lerp(pos, 0.5);
    const dir = pos.clone().sub(inner);
    const len = dir.length();
    q.setFromUnitVectors(up, dir.normalize());
    scl.set(1, Math.max(len, 0.001), 1);
    m4.compose(mid, q, scl);
    filaments.setMatrixAt(i, m4);
  }
  antherMesh.instanceMatrix.needsUpdate = true;
  filaments.instanceMatrix.needsUpdate = true;
  antherGroup.add(filaments);
  antherGroup.add(antherMesh);

  // ---- stigma: 5 smooth white club lobes, above the anther mass ----
  const stigmaMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(COL.stigma), roughness: 0.34, metalness: 0.0,
    clearcoat: 0.4, clearcoatRoughness: 0.35,
  });
  const tip = curve.getPointAt(1);
  const stigmaGroup = new THREE.Group();
  stigmaGroup.name = 'stigmaLobes';
  columnPivot.add(stigmaGroup);
  nodes.stigmaLobes = stigmaGroup;

  const styleGeo = new THREE.CylinderGeometry(0.0032, 0.0038, 0.055, 6, 1);
  const lobeGeo = new THREE.SphereGeometry(0.0125, 14, 10);
  for (let i = 0; i < STIGMA_LOBE_COUNT; i += 1) {
    const ang = (i / STIGMA_LOBE_COUNT) * Math.PI * 2 + 0.3;
    const lean = 0.44;
    const g = new THREE.Group();
    g.position.copy(tip);
    g.rotation.y = -ang;
    g.rotation.x = lean;

    const style = new THREE.Mesh(styleGeo, stigmaMat);
    style.position.y = 0.027;
    setShadow(style);
    g.add(style);

    const lobe = new THREE.Mesh(lobeGeo, stigmaMat);
    lobe.position.y = 0.058;
    lobe.scale.set(1, 0.82, 1);
    setShadow(lobe);
    g.add(lobe);

    stigmaGroup.add(g);
    nodes[`stigmaLobe_${i}`] = g;
  }

  // ---- runtime ------------------------------------------------------------
  let elapsed = 0;
  root.userData.sculptRuntime = { nodes, pivots, sockets, destructionGroups };

  /**
   * Looping idle: gentle breeze. Petals breathe out of phase, the whole bloom
   * nods on the stem, the column counter-nods slightly.
   * @param {number} dt seconds
   */
  root.userData.tick = (dt = 0.016) => {
    elapsed += dt;
    const t = elapsed;

    // stem sway — the whole bloom leans
    stemPivot.rotation.z = Math.sin(t * 0.55) * 0.030 + Math.sin(t * 0.23) * 0.014;
    stemPivot.rotation.x = Math.cos(t * 0.41) * 0.022;

    // calyx counter-rotates a touch so the bloom doesn't feel rigid
    calyxPivot.rotation.z = -Math.sin(t * 0.55) * 0.012;

    // petals breathe: each opens/closes slightly, out of phase
    for (const s of swayTargets) {
      s.pivot.rotation.x = Math.sin(t * 0.85 + s.phase) * s.amp;
      s.pivot.rotation.y = s.base + Math.sin(t * 0.62 + s.phase * 1.7) * 0.012;
    }

    // column nods against the stem lean
    columnPivot.rotation.z = -Math.sin(t * 0.55) * 0.05;
    columnPivot.rotation.x = Math.sin(t * 0.7 + 1.1) * 0.035;

    // stigma lobes shiver very slightly
    stigmaGroup.rotation.y = Math.sin(t * 0.9) * 0.05;
  };

  return { root };
}
