// Long Way Out style instanced 3D terrain grass for Sharpline
// Uses pooled 18x18m InstancedMesh tiles with wind sway, distance fade, and meadow/straw coloring.

function fract(x) { return x - Math.floor(x); }
function hash(x, z) { return fract(Math.sin(x * 127.1 + z * 311.7) * 43758.5453123); }
function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function createLongwayGrass({
  scene,
  THREE: { BufferGeometry, Float32BufferAttribute, InstancedMesh, MeshStandardMaterial, DoubleSide, Color, Object3D },
  sample,
  waterAt,
  collide,
  uTime
}) {
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Clump geometry: 28 triangular blades per clump with dark olive base -> bright sunlit tips
  const blades = 28, hMin = 0.22, hMax = 0.78, spread = 0.75;
  const pos = [], nor = [], col = [];
  for (let b = 0; b < blades; b++) {
    const a = rnd() * 6.2831853;
    const r = Math.sqrt(rnd()) * spread;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = hMin + rnd() * (hMax - hMin);
    const ry = rnd() * 3.1415926;
    const w = 0.026;
    const dx = Math.cos(ry) * w, dz = Math.sin(ry) * w;
    const lx = (rnd() - 0.5) * h * 0.6, lz = (rnd() - 0.5) * h * 0.6;
    pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + lx, h, z + lz);
    for (let k = 0; k < 3; k++) {
      nor.push(lx * 0.2, 1, lz * 0.2);
      const tip = k === 2;
      col.push(tip ? 1.4 : 0.48, tip ? 1.3 : 0.5, tip ? 0.85 : 0.4);
    }
  }
  const grassG = new BufferGeometry();
  grassG.setAttribute('position', new Float32BufferAttribute(pos, 3));
  grassG.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  grassG.setAttribute('color', new Float32BufferAttribute(col, 3));

  const grassMat = new MeshStandardMaterial({
    vertexColors: true,
    side: DoubleSide,
    roughness: 1,
    envMapIntensity: 0.4
  });
  grassMat.onBeforeCompile = s => {
    s.uniforms.uT = uTime;
    s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 wp = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
      float sw = sin(uT * 1.7 + wp.x * .11 + wp.z * .07) + .5 * sin(uT * 3.1 + wp.z * .2);
      float hw = max(position.y, 0.);
      transformed.x += sw * 0.1200 * hw;
      transformed.y *= 1. - smoothstep(56.0, 84.0, distance(wp.xz, cameraPosition.xz));`
    );
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal + vec3(0., 0., 0.80));'
    );
  };
  grassMat.customProgramCacheKey = () => 'lw_grass_0.12_62_0.8';

  const cA = new Color(0x5f6b33);
  const cB = new Color(0x8c8650);
  const cC = new Color(0x46562c);
  const straw = new Color(0xa89a58);
  const tmp = new Color();
  const dummy = new Object3D();

  function groundColor(x, z, out) {
    out.copy(cA)
      .lerp(cB, smoothstep(0.42, 0.72, noise(x / 75 + 5, z / 75)))
      .lerp(cC, smoothstep(0.5, 0.8, noise(x / 45, z / 45 + 8)));
    return out;
  }

  const GT = 18;
  const gtiles = new Map();
  const gfree = [];
  const gcount = 700;
  let firstFill = true;

  function fillGrass(im, tx, tz) {
    let n = 0;
    for (let i = 0; i < gcount; i++) {
      const x = (tx + hash(tx * 13 + i, tz * 7)) * GT;
      const z = (tz + hash(tz * 19 + i * 3, tx * 5 + i)) * GT;
      const s = sample(x, z);
      const sf = s.surface;
      if (sf === 'road') continue;
      const isEdge = sf === 'edge'
        || sample(x + 1.4, z).surface === 'road'
        || sample(x - 1.4, z).surface === 'road'
        || sample(x, z + 1.4).surface === 'road'
        || sample(x, z - 1.4).surface === 'road';
      if (sf === 'edge' && (
        sample(x + 0.6, z).surface === 'road'
        || sample(x - 0.6, z).surface === 'road'
        || sample(x, z + 0.6).surface === 'road'
        || sample(x, z - 0.6).surface === 'road'
      )) continue;

      const y = s.h;
      const wy = waterAt ? waterAt(x, z) : -1e9;
      if (Number.isFinite(wy) && y < wy + 0.35) continue;
      if (collide && collide(x, z, 2.0)) continue;

      const k = noise(x / 28, z / 28);
      const sc = (0.55 + k * 1.1) * (isEdge ? 0.6 : 1);
      dummy.position.set(x, y - 0.03, z);
      dummy.rotation.set(0, i * 2.4, 0);
      dummy.scale.set(1, sc, 1);
      dummy.updateMatrix();
      im.setMatrixAt(n, dummy.matrix);

      groundColor(x, z, tmp).multiplyScalar(1.05 + hash(x, z) * 0.45);
      if (isEdge) tmp.lerp(straw, 0.55);
      if (hash(z, x) > 0.985) tmp.setRGB(0.55, 0.45, 0.2);
      im.setColorAt(n, tmp);
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }

  return {
    update(pos3) {
      if (!pos3) return;
      const grange = globalThis.__slLow ? 3 : 4;
      const cx = Math.floor(pos3.x / GT), cz = Math.floor(pos3.z / GT);
      for (const [k, m] of gtiles) {
        const [a, b] = k.split(',').map(Number);
        if (Math.abs(a - cx) > grange || Math.abs(b - cz) > grange) {
          gtiles.delete(k);
          gfree.push(m);
          m.visible = false;
        }
      }
      let budget = firstFill ? 999 : 5;
      firstFill = false;
      for (let r = 0; r <= grange; r++) {
        for (let i = -r; i <= r; i++) {
          for (let j = -r; j <= r; j++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r || budget <= 0) continue;
            const k = (cx + i) + ',' + (cz + j);
            if (gtiles.has(k)) continue;
            let m = gfree.pop();
            if (!m) {
              m = new InstancedMesh(grassG, grassMat, 750);
              m.receiveShadow = true;
              m.frustumCulled = true;
              scene.add(m);
            }
            m.visible = true;
            fillGrass(m, cx + i, cz + j);
            gtiles.set(k, m);
            budget--;
          }
        }
      }
    },
    dispose() {
      for (const m of gtiles.values()) scene.remove(m);
      for (const m of gfree) scene.remove(m);
      gtiles.clear();
      gfree.length = 0;
      grassG.dispose();
      grassMat.dispose();
    }
  };
}
