// Home Base anchored to a real nearby Village building in Sharpline Free World.
// Marks the building on the map, provides a Home teleport button (H),
// and an interactive Refuel & Repair / Bike & Plate prompt in front of it.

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
    Group, Mesh, BoxGeometry, ConeGeometry, PlaneGeometry,
    MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, DoubleSide
  } = THREE;

  const first = world.first?.() || { x: -490, z: 1055, heading: 0 };
  const houses = world.houses || [];

  // Pick the nearest real Village building to the starting spot
  let targetHouse = null;
  let bestDist = Infinity;
  for (const h of houses) {
    const d = Math.hypot(h.x - first.x, h.z - first.z);
    if (d < bestDist) {
      bestDist = d;
      targetHouse = h;
    }
  }

  // Fallback to Village place if houses array is empty
  if (!targetHouse) {
    targetHouse = { x: first.x + 18, z: first.z, wide: 6, long: 6, turn: first.heading || 0 };
  }

  // Find a clear spot right beside/in front of that real building (not colliding, not inside water)
  const reach = Math.max(targetHouse.wide || 6, targetHouse.long || 6) * 0.5 + 3.2;
  let bayX = targetHouse.x;
  let bayZ = targetHouse.z + reach;
  let bestSpotScore = Infinity;

  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const cx = targetHouse.x + Math.sin(ang) * reach;
    const cz = targetHouse.z + Math.cos(ang) * reach;
    const s = world.sample?.(cx, cz);
    if (!s) continue;
    const wy = world.waterAt ? world.waterAt(cx, cz) : -1e9;
    if (Number.isFinite(wy) && s.h < wy + 0.6) continue;
    if (world.collide?.(cx, cz, 1.8)) continue;
    const dRoad = s.surface === 'road' ? 0 : s.surface === 'edge' ? 1 : 3;
    const dStart = Math.hypot(cx - first.x, cz - first.z);
    const score = dRoad * 4 + dStart * 0.25;
    if (score < bestSpotScore) {
      bestSpotScore = score;
      bayX = cx;
      bayZ = cz;
    }
  }

  const bayY = world.sample ? world.sample(bayX, bayZ).h : 0;
  // Face toward the road / starting point (or away from building)
  const yawOut = Math.atan2(bayX - targetHouse.x, bayZ - targetHouse.z);

  // Small "HOME" post sign + warm lantern right beside the real building's front yard
  const root = new Group();
  const signOffset = 2.6;
  const signX = bayX + Math.cos(yawOut) * signOffset;
  const signZ = bayZ - Math.sin(yawOut) * signOffset;
  const signY = world.sample ? world.sample(signX, signZ).h : bayY;
  root.position.set(signX, signY, signZ);
  root.rotation.y = yawOut;

  const matWood = new MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.88 });
  const matBulb = new MeshStandardMaterial({
    color: 0xfff3d1, emissive: 0xffd27a, emissiveIntensity: 1.5, roughness: 0.2
  });

  const post = new Mesh(new BoxGeometry(0.14, 2.3, 0.14), matWood);
  post.position.set(0, 1.15, 0);
  post.castShadow = true;
  root.add(post);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 256;
  signCanvas.height = 80;
  const sctx = signCanvas.getContext('2d');
  sctx.fillStyle = '#1b1e23';
  sctx.fillRect(0, 0, 256, 80);
  sctx.strokeStyle = '#ffbe55';
  sctx.lineWidth = 5;
  sctx.strokeRect(4, 4, 248, 72);
  sctx.fillStyle = '#ffcf70';
  sctx.font = 'bold 38px sans-serif';
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  sctx.fillText('HOME', 128, 42);
  const signTex = new CanvasTexture(signCanvas);
  const signMesh = new Mesh(
    new PlaneGeometry(1.4, 0.44),
    new MeshBasicMaterial({ map: signTex, side: DoubleSide })
  );
  signMesh.position.set(0, 2.05, 0.09);
  root.add(signMesh);

  const lantern = new Mesh(new ConeGeometry(0.18, 0.24, 8), matBulb);
  lantern.position.set(0, 2.42, 0);
  root.add(lantern);

  scene.add(root);

  const bay = { x: bayX, z: bayZ };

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
    toast?.show?.('Refueled & serviced at Home', 3);
  }

  function teleportHome() {
    if (!ride?.s) return;
    if (ride.walk?.active) onWalkExit?.();
    putBack?.();
    const s = ride.s;
    const sy = world.sample ? world.sample(bay.x, bay.z).h : bayY;
    s.x = bay.x;
    s.z = bay.z;
    s.y = sy;
    s.heading = yawOut;
    s.v = 0;
    s.lean = 0;
    s.steer = 0;
    s.crashed = false;
    toast?.show?.('Arrived at Home', 2.5);
  }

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
    insideZone = isRideMode && dist < 11;
    if (promptEl) promptEl.hidden = !insideZone;
  }

  function drawMapIcon(ctx, toPx, scale = 1) {
    const x = toPx(bay.x);
    const y = toPx(bay.z);
    const s = 8 * scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#1b1e23';
    ctx.strokeStyle = '#ffbe55';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
    collide() { return null; },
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
