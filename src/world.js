import * as THREE from 'three';

export const ARENA = 44; // play radius
const SPAN = 150; // ground plane width covered by the painted texture

function paintGround() {
  const S = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const u = S / SPAN; // pixels per world unit
  const rnd = (a, b) => a + Math.random() * (b - a);
  const px = (v) => S / 2 + v * u;

  const base = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.5);
  base.addColorStop(0, '#8ecb3c'); base.addColorStop(0.55, '#6fb437'); base.addColorStop(0.7, '#3f8c3a'); base.addColorStop(1, '#2c6f42');
  g.fillStyle = base; g.fillRect(0, 0, S, S);

  const blob = (x, y, r, fill, squash = 1) => {
    const k = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    g.beginPath();
    for (let a = 0; a <= 6.3; a += 0.15) {
      const q = r * (1 + 0.16 * Math.sin(3 * a + k[0]) + 0.1 * Math.sin(5 * a + k[1]) + 0.05 * Math.sin(11 * a + k[2]));
      g.lineTo(px(x) + Math.cos(a) * q * u, px(y) + Math.sin(a) * q * u * squash);
    }
    g.fillStyle = fill; g.fill();
  };
  for (let i = 0; i < 420; i++) blob(rnd(-70, 70), rnd(-70, 70), rnd(1, 5), i % 2 ? 'rgba(170,220,70,.13)' : 'rgba(40,120,45,.12)');

  // Dirt: a swirl in the middle, four paths out, and loose patches.
  const dirt = [];
  for (let t = 0; t < 1; t += 0.05) { const a = t * 7.5, r = 2 + t * 11; dirt.push([Math.cos(a) * r, Math.sin(a) * r, 2.4 - t]); }
  for (let k = 0; k < 4; k++) for (let r = 19; r < 62; r += 3) { const a = (k * Math.PI) / 2 + Math.sin(r * 0.18 + k) * 0.13; dirt.push([Math.cos(a) * r, Math.sin(a) * r, rnd(2.4, 3.8)]); }
  for (let k = 0; k < 9; k++) { const a = k * 0.7 + 0.35, r = rnd(20, 36); dirt.push([Math.cos(a) * r, Math.sin(a) * r, rnd(2.2, 3.6)], [Math.cos(a) * r + 2.5, Math.sin(a) * r + 1, rnd(1.6, 2.6)]); }
  for (const [x, y, r] of dirt) blob(x, y, r + 0.55, 'rgba(70,120,35,.55)');
  for (const [x, y, r] of dirt) blob(x, y, r, '#c79a55');
  for (const [x, y, r] of dirt) blob(x + rnd(-0.4, 0.4), y - 0.2, r * 0.62, 'rgba(226,184,112,.5)');

  // Soft spirals pressed into the grass.
  for (let i = 0; i < 46; i++) {
    const a = rnd(0, 6.28), r = rnd(6, 42), x = Math.cos(a) * r, y = Math.sin(a) * r, s = rnd(0.9, 2.1), dir = i % 2 ? 1 : -1;
    g.beginPath();
    for (let t = 0; t < 1; t += 0.02) g.lineTo(px(x) + Math.cos(dir * t * 14) * t * s * u, px(y) + Math.sin(dir * t * 14) * t * s * u);
    g.strokeStyle = 'rgba(190,232,100,.4)'; g.lineWidth = 0.24 * u; g.lineCap = 'round'; g.stroke();
  }
  for (let i = 0; i < 9000; i++) {
    const x = rnd(0, S), y = rnd(0, S), l = rnd(3, 8);
    g.strokeStyle = i % 3 ? 'rgba(60,130,40,.2)' : 'rgba(200,240,110,.22)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-3, 3), y - l); g.stroke();
  }
  // Stepping stones on the dirt.
  dirt.forEach(([x, y, r], i) => {
    if (i % 2) return;
    const sx = x + rnd(-r, r) * 0.5, sy = y + rnd(-r, r) * 0.5, sr = rnd(0.45, 0.95);
    blob(sx, sy + 0.14, sr, 'rgba(80,65,40,.5)', 0.8); blob(sx, sy, sr, '#a3a79c', 0.8); blob(sx - 0.08, sy - 0.1, sr * 0.7, '#bfc2b4', 0.8);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Draws many copies of one prop, in 10 wedges so the ones off screen are skipped. spots: [x, z, scale, turn] */
function scatter(scene, prop, spots, shadow = true) {
  const wedges = Array.from({ length: 10 }, () => []);
  for (const s of spots) wedges[Math.floor((Math.atan2(s[1], s[0]) / (Math.PI * 2) + 0.5) * 9.999)].push(s);
  for (const w of wedges) if (w.length) place(scene, prop, w, shadow);
}

function place(scene, prop, spots, shadow) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  prop.traverse((o) => {
    if (!o.isMesh) return;
    const inst = new THREE.InstancedMesh(o.geometry, o.material, spots.length);
    spots.forEach(([x, z, s, turn], i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(s, s, s))));
    inst.castShadow = shadow;
    inst.receiveShadow = true;
    scene.add(inst);
  });
}

export function buildWorld(scene, props) {
  scene.background = new THREE.Color('#2f7a52');
  scene.fog = new THREE.Fog('#2f7a52', 60, 150);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN), new THREE.MeshStandardMaterial({ map: paintGround(), color: '#b9c2ae', roughness: 1, envMapIntensity: 0.4 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const rnd = (a, b) => a + Math.random() * (b - a);
  const ring = (n, r0, r1, s0, s1) => Array.from({ length: n }, (_, i) => {
    const a = ((i + rnd(0.1, 0.9)) / n) * Math.PI * 2, r = rnd(r0, r1);
    return [Math.cos(a) * r, Math.sin(a) * r, rnd(s0, s1), rnd(0, 6.28)];
  });
  const inside = (n, s0, s1) => Array.from({ length: n }, () => {
    const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * ARENA;
    return [Math.cos(a) * r, Math.sin(a) * r, rnd(s0, s1), rnd(0, 6.28)];
  });
  // Cliffs face inwards and overlap into a wall.
  scatter(scene, props.hill, Array.from({ length: 84 }, (_, i) => {
    const a = (i / 84) * Math.PI * 2, r = ARENA + 4 + (i % 2) * 1.5 + rnd(0, 0.8);
    return [Math.cos(a) * r, Math.sin(a) * r, rnd(1.05, 1.6), -a + Math.PI / 2 + rnd(-0.5, 0.5) + (i % 3 ? 0 : Math.PI)];
  }), false);
  for (const [i, k] of ['tree_pink', 'tree_purple', 'tree_teal'].entries()) scatter(scene, props[k], [...ring(13, ARENA + 7, ARENA + 11, 2, 3), ...ring(14, ARENA + 12, ARENA + 24, 2.4, 3.6 + i * 0.2)], false);
  scatter(scene, props.crystal_blue, ring(13, ARENA + 0.6, ARENA + 1.8, 1, 1.9));
  scatter(scene, props.crystal_pink, ring(10, ARENA + 0.6, ARENA + 1.8, 1, 1.8));
  scatter(scene, props.mushroom_purple, ring(12, ARENA + 0.4, ARENA + 1.8, 1, 2.3));
  scatter(scene, props.mushroom_red, ring(12, ARENA + 0.4, ARENA + 1.8, 0.8, 1.7));
  scatter(scene, props.bush, ring(26, ARENA + 0.4, ARENA + 2, 1.1, 1.9));
  scatter(scene, props.rock, ring(22, ARENA + 0.6, ARENA + 2, 0.8, 1.7));
  scatter(scene, props.flowers, inside(110, 0.7, 1.2), false);
  scatter(scene, props.grass, inside(420, 0.8, 1.7), false);
}
