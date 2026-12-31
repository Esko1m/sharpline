// Home / Garage Base for Sharpline Free World
// Builds a 3D cottage + open-bay motorcycle garage near Village, marks it on the map,
// provides a Home teleport button (H), and an interactive Refuel & Repair / Garage prompt.

export function createHomeBase({
  scene,
  THREE,
  world,
  ride,
  fuel,
  toast,
  setMode,
  putBack,
  onWalkExit
}) {
  const {
    Group, Mesh, BoxGeometry, CylinderGeometry, ConeGeometry, PlaneGeometry,
    MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, DoubleSide
  } = THREE;

  const first = world.first?.() || { x: -490, z: 1055, heading: 0 };
  const fwdX = Math.sin(first.heading || 0);
  const fwdZ = Math.cos(first.heading || 0);
  const rightX = fwdZ;
  const rightZ = -fwdX;

  // Find a flat, clear spot beside the Village starting road
  let homeX = first.x + rightX * 18;
  let homeZ = first.z + rightZ * 18;
  let sideSign = 1;
  let bestScore = Infinity;

  for (const ahead of [8, -8, 18, -18, 28, -28, 0]) {
    for (const side of [1, -1]) {
      for (const dist of [16, 20, 24]) {
        const cx = first.x + fwdX * ahead + rightX * side * dist;
        const cz = first.z + fwdZ * ahead + rightZ * side * dist;
        const s = world.sample?.(cx, cz);
        if (!s || s.surface === 'road' || s.surface === 'edge') continue;
        const wy = world.waterAt ? world.waterAt(cx, cz) : -1e9;
        if (Number.isFinite(wy) && s.h < wy + 0.8) continue;
        if (world.collide?.(cx, cz, 7)) continue;
        const hx1 = world.sample(cx + 4, cz).h;
        const hx2 = world.sample(cx - 4, cz).h;
        const hz1 = world.sample(cx, cz + 4).h;
        const hz2 = world.sample(cx, cz - 4).h;
        const slope = Math.abs(hx1 - hx2) + Math.abs(hz1 - hz2);
        const score = slope * 10 + Math.abs(ahead) * 0.1 + dist * 0.2;
        if (score < bestScore) {
          bestScore = score;
          homeX = cx;
          homeZ = cz;
          sideSign = side;
        }
      }
    }
  }

  const homeY = world.sample ? world.sample(homeX, homeZ).h : 0;
  // Face toward the road
  const roadX = homeX - rightX * sideSign * 16;
  const roadZ = homeZ - rightZ * sideSign * 16;
  const homeYaw = Math.atan2(roadX - homeX, roadZ - homeZ);

  const root = new Group();
  root.position.set(homeX, homeY, homeZ);
  root.rotation.y = homeYaw;

  const matStone = new MeshStandardMaterial({ color: 0xd6cfc2, roughness: 0.92 });
  const matWood = new MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.88 });
  const matRoof = new MeshStandardMaterial({ color: 0x8b3a2b, roughness: 0.82 });
  const matPad = new MeshStandardMaterial({ color: 0x484c52, roughness: 0.95 });
  const matTrim = new MeshStandardMaterial({ color: 0x26292e, roughness: 0.7, metalness: 0.35 });
  const matBench = new MeshStandardMaterial({ color: 0xb83227, roughness: 0.5, metalness: 0.25 });
  const matGlowWin = new MeshStandardMaterial({
    color: 0x2a241c, emissive: 0xffb85c, emissiveIntensity: 0.9, roughness: 0.25
  });
  const matBulb = new MeshStandardMaterial({
    color: 0xfff3d1, emissive: 0xffd27a, emissiveIntensity: 1.6, roughness: 0.2
  });

  const addBox = (w, h, d, x, y, z, mat, rx = 0, rz = 0) => {
    const m = new Mesh(new BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (rz) m.rotation.z = rz;
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  // Driveway & foundation pad (slightly sunk into slope so edges never float)
  addBox(12.5, 0.5, 11.5, 0, -0.21, 1.2, matPad);
  // Cottage (left side: x = -2.8)
  addBox(5.2, 3.2, 5.4, -2.8, 1.6, -1.2, matStone);
  // Cottage pitched roof (two angled slabs)
  addBox(3.4, 0.22, 6.1, -4.1, 3.65, -1.2, matRoof, 0, 0.52);
  addBox(3.4, 0.22, 6.1, -1.5, 3.65, -1.2, matRoof, 0, -0.52);
  // Chimney
  addBox(0.65, 1.4, 0.65, -4.3, 4.2, -2.5, matStone);
  // Front door & porch step
  addBox(1.1, 2.1, 0.14, -2.8, 1.08, 1.52, matWood);
  addBox(2.2, 0.16, 1.3, -2.8, 0.08, 2.15, matWood);
  // Glowing cottage windows
  addBox(1.05, 0.9, 0.12, -4.35, 1.85, 1.52, matGlowWin);
  addBox(1.05, 0.9, 0.12, -1.25, 1.85, 1.52, matGlowWin);

  // Open-bay Motorcycle Garage (right side: x = +2.8, open at +z front)
  // Back wall & right wall
  addBox(5.6, 2.9, 0.25, 2.8, 1.45, -3.75, matStone);
  addBox(0.25, 2.9, 5.6, 5.5, 1.45, -1.05, matStone);
  // Timber front corner post
  addBox(0.24, 2.9, 0.24, 5.45, 1.45, 1.6, matWood);
  addBox(0.24, 2.9, 0.24, 0.15, 1.45, 1.6, matWood);
  // Garage sloped roof
  addBox(6.1, 0.2, 6.2, 2.8, 3.08, -1.05, matRoof, 0.12, 0);
  // Overhead warm shop lamp
  addBox(1.8, 0.1, 0.22, 2.8, 2.82, -0.5, matBulb);
  // Red tool workbench & spare tyre inside back of garage
  addBox(2.4, 0.9, 0.75, 2.8, 0.45, -3.15, matBench);
  addBox(2.4, 0.1, 0.82, 2.8, 0.94, -3.15, matTrim);
  const tyre = new Mesh(new CylinderGeometry(0.36, 0.36, 0.2, 16), matTrim);
  tyre.rotation.z = Math.PI / 2;
  tyre.position.set(4.65, 0.36, -3.1);
  tyre.castShadow = true;
  root.add(tyre);

  // Glowing "HOME" sign above garage bay
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 64;
  const sctx = signCanvas.getContext('2d');
  sctx.fillStyle = '#1b1e23';
  sctx.fillRect(0, 0, 256, 64);
  sctx.strokeStyle = '#ffbe55';
  sctx.lineWidth = 4;
  sctx.strokeRect(4, 4, 248, 56);
  sctx.fillStyle = '#ffcf70';
  sctx.font = 'bold 34px sans-serif';
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  sctx.fillText('HOME GARAGE', 128, 33);
  const signTex = new CanvasTexture(signCanvas);
  const signMesh = new Mesh(
    new PlaneGeometry(2.6, 0.65),
    new MeshBasicMaterial({ map: signTex, side: DoubleSide })
  );
  signMesh.position.set(2.8, 3.35, 2.02);
  root.add(signMesh);

  // Warm porch lantern
  const lantern = new Mesh(new ConeGeometry(0.24, 0.3, 8), matBulb);
  lantern.position.set(-2.8, 2.55, 1.75);
  root.add(lantern);

  scene.add(root);

  // World-space garage bay center (driveway target)
  const sinY = Math.sin(homeYaw), cosY = Math.cos(homeYaw);
  const toWorld = (lx, lz) => ({
    x: homeX + lx * cosY + lz * sinY,
    z: homeZ - lx * sinY + lz * cosY
  });
  const bay = toWorld(2.8, 0.4);
  const spawnSpot = toWorld(2.8, 3.8);

  // Local collision boxes (cottage + garage back/right walls, keeping bay open!)
  const cosN = Math.cos(-homeYaw), sinN = Math.sin(-homeYaw);
  function collide(wx, wz, r = 0.5) {
    const dx = wx - homeX, dz = wz - homeZ;
    const lx = dx * cosN + dz * sinN;
    const lz = -dx * sinN + dz * cosN;
    // Cottage box: x in [-5.4, -0.2], z in [-3.9, 1.5]
    if (lx > -5.4 - r && lx < -0.2 + r && lz > -3.9 - r && lz < 1.5 + r) {
      return { x: wx, z: wz };
    }
    // Garage back wall: x in [0, 5.6], z in [-4.0, -3.5]
    if (lx > 0 - r && lx < 5.6 + r && lz > -4.0 - r && lz < -3.5 + r) {
      return { x: wx, z: wz };
    }
    // Garage right wall: x in [5.3, 5.7], z in [-3.9, 1.7]
    if (lx > 5.3 - r && lx < 5.7 + r && lz > -3.9 - r && lz < 1.7 + r) {
      return { x: wx, z: wz };
    }
    return null;
  }

  function serviceBike() {
    if (fuel?.level && ride?.s && ride.s.fuel !== null) {
      ride.s.fuel = fuel.level.full;
    }
    if (ride?.s?.crashed) {
      putBack?.();
    }
    if (ride?.s) {
      ride.s.v = 0;
      if (ride.s.ownBrakes) {
        ride.s.ownBrakes.front.heat = 0;
        ride.s.ownBrakes.rear.heat = 0;
      }
    }
    toast?.show?.('Refueled & serviced at Home Garage', 3);
  }

  function teleportHome() {
    if (!ride?.s) return;
    if (ride.walk?.active) onWalkExit?.();
    const s = ride.s;
    const sy = world.sample ? world.sample(spawnSpot.x, spawnSpot.z).h : homeY;
    s.x = spawnSpot.x;
    s.z = spawnSpot.z;
    s.y = sy;
    s.heading = homeYaw;
    s.v = 0;
    s.lean = 0;
    s.steer = 0;
    s.crashed = false;
    putBack?.();
    toast?.show?.('Arrived at Home Garage', 2.5);
  }

  // UI hooks
  const homeBtn = document.getElementById('home-btn');
  const promptEl = document.getElementById('home-prompt');
  const serviceBtn = document.getElementById('home-service');
  const garageBtn = document.getElementById('home-garage');

  if (homeBtn) homeBtn.onclick = () => teleportHome();
  if (serviceBtn) serviceBtn.onclick = () => serviceBike();
  if (garageBtn) garageBtn.onclick = () => setMode?.('menu');

  let insideZone = false;
  const onKey = ev => {
    if (ev.repeat || ride?.mode !== 'ride') return;
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    if (ev.key === 'h' || ev.key === 'H') {
      teleportHome();
    } else if ((ev.key === 'f' || ev.key === 'F') && insideZone) {
      serviceBike();
    }
  };
  addEventListener('keydown', onKey);

  function update(isRideMode) {
    const px = ride?.walk?.active ? ride.walk.x : ride?.s?.x ?? 0;
    const pz = ride?.walk?.active ? ride.walk.z : ride?.s?.z ?? 0;
    const dist = Math.hypot(px - bay.x, pz - bay.z);
    insideZone = isRideMode && dist < 9.5;
    if (promptEl) promptEl.hidden = !insideZone;
  }

  function drawMapIcon(ctx, toPx, scale = 1) {
    const x = toPx(bay.x);
    const y = toPx(bay.z);
    const s = 8 * scale;
    ctx.save();
    ctx.translate(x, y);
    // Warm badge background
    ctx.fillStyle = '#1b1e23';
    ctx.strokeStyle = '#ffbe55';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // House silhouette
    ctx.fillStyle = '#ffcf70';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.72);
    ctx.lineTo(s * 0.72, -s * 0.05);
    ctx.lineTo(s * 0.5, -s * 0.05);
    ctx.lineTo(s * 0.5, s * 0.62);
    ctx.lineTo(-s * 0.5, s * 0.62);
    ctx.lineTo(-s * 0.5, -s * 0.05);
    ctx.lineTo(-s * 0.72, -s * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return {
    bay,
    collide,
    update,
    teleportHome,
    serviceBike,
    drawMapIcon,
    dispose() {
      removeEventListener('keydown', onKey);
      scene.remove(root);
      if (promptEl) promptEl.hidden = true;
    }
  };
}
