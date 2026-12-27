import * as THREE from 'three';

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const RAINBOW = ['#8a5bff', '#3aa8ff', '#3fe08a', '#ffe14a', '#ff9a3a', '#ff5470'];

/** Short-lived visuals. Everything lives in `jobs` and dies with clear(). */
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.jobs = [];
    const N = 420;
    this.bits = Array.from({ length: N }, () => ({ life: 0 }));
    this.next = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial(), N);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N; i++) this.mesh.setColorAt(i, new THREE.Color('#fff'));
    scene.add(this.mesh);
    this.dummy = new THREE.Object3D();

    this.tex = {
      burst: canvasTexture(256, (g, s) => {
        g.translate(s / 2, s / 2);
        for (let i = 0; i < 24; i++) {
          g.rotate((Math.PI * 2) / 24);
          const l = s * (i % 2 ? 0.3 : 0.49), gr = g.createLinearGradient(0, 0, l, 0);
          gr.addColorStop(0, '#fff7c0'); gr.addColorStop(0.5, ['#ffd34a', '#ff7ad0', '#6fdcff'][i % 3]); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.beginPath(); g.moveTo(0, -s * 0.018); g.lineTo(l, 0); g.lineTo(0, s * 0.018); g.fill();
        }
      }),
      vortex: canvasTexture(512, (g, s) => {
        g.translate(s / 2, s / 2);
        const bg = g.createRadialGradient(0, 0, 0, 0, 0, s / 2);
        bg.addColorStop(0, '#050010'); bg.addColorStop(0.22, '#12063a'); bg.addColorStop(0.75, 'rgba(48,24,150,.85)'); bg.addColorStop(1, 'rgba(48,24,150,0)');
        g.fillStyle = bg; g.fillRect(-s / 2, -s / 2, s, s);
        for (let k = 0; k < 6; k++) {
          g.strokeStyle = ['#ff7af0', '#5fe8ff', '#b07aff'][k % 3];
          for (let t = 0; t < 1; t += 0.02) {
            const at = (q) => { const a = (k * Math.PI) / 3 + q * 4.2, r = s * (0.09 + 0.35 * q); return [Math.cos(a) * r, Math.sin(a) * r]; };
            g.globalAlpha = Math.sin(t * Math.PI) * 0.85; g.lineWidth = s * 0.03 * (1 - t * 0.6);
            g.beginPath(); g.moveTo(...at(t)); g.lineTo(...at(t + 0.022)); g.stroke();
          }
        }
      }),
      rainbow: canvasTexture(256, (g, s) => {
        RAINBOW.concat(RAINBOW).forEach((c, i) => { g.fillStyle = c; g.fillRect((i * s) / 12, 0, s / 12 + 1, s); });
        const fade = g.createLinearGradient(0, 0, 0, s);
        fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,.9)');
        g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, 0, s, s);
      }),
    };
    this.flat = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.ringGeo = new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2);
    this.discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    this.tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
    this.rockGeo = new THREE.IcosahedronGeometry(0.8, 1);
    this.fireGeo = new THREE.ConeGeometry(0.85, 4, 12, 1, true).translate(0, 2, 0);
  }

  /** fn(k from 0 to 1, dt) each frame; onEnd once. Returns the job. */
  run(seconds, fn, onEnd, object) {
    const job = { t: 0, seconds, fn, onEnd, object };
    if (object) this.scene.add(object);
    this.jobs.push(job);
    return job;
  }

  mat(color, opacity = 1, map = null) {
    return new THREE.MeshBasicMaterial({ color, map, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  }

  update(dt) {
    for (const j of [...this.jobs]) {
      j.t += dt;
      const k = Math.min(1, j.t / j.seconds);
      j.fn(k, dt);
      if (k >= 1) this.finish(j);
    }
    this.bits.forEach((b, i) => {
      if (b.life > 0) {
        b.life -= dt;
        b.vy -= 14 * dt * b.fall;
        b.x += b.vx * dt; b.y = Math.max(0.08, b.y + b.vy * dt); b.z += b.vz * dt;
      }
      const s = Math.max(0, b.life / b.max || 0) * b.size || 0;
      this.dummy.position.set(b.x || 0, b.y || 0, b.z || 0);
      this.dummy.rotation.set(b.life * 5 || 0, b.life * 4 || 0, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  finish(j) {
    const i = this.jobs.indexOf(j);
    if (i < 0) return;
    this.jobs.splice(i, 1);
    this.drop(j.object);
    j.onEnd?.();
  }

  drop(object) {
    if (!object) return;
    this.scene.remove(object);
    // Models share their materials with every other copy; disposing those would recompile shaders mid-game.
    if (!object.userData.shared) object.traverse((o) => o.material?.dispose());
  }

  clear() {
    for (const j of this.jobs.splice(0)) this.drop(j.object);
    for (const b of this.bits) b.life = 0;
  }

  spray(p, colors, n = 14, speed = 5, size = 1, fall = 1) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next], a = Math.random() * 6.28, v = speed * (0.4 + Math.random() * 0.6);
      Object.assign(b, { x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: speed * (0.4 + Math.random()), size: size * (0.6 + Math.random()), fall });
      b.life = b.max = 0.4 + Math.random() * 0.5;
      this.mesh.setColorAt(this.next, new THREE.Color(colors[i % colors.length]));
      this.next = (this.next + 1) % this.bits.length;
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  burst(p, size) {
    const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.burst, transparent: true, depthWrite: false, depthTest: false }));
    o.position.copy(p);
    this.run(0.45, (k) => { o.scale.setScalar(size * (0.5 + 2.6 * Math.sqrt(k))); o.material.opacity = 1 - k * k; o.material.rotation = k * 0.8; }, null, o);
  }

  ring(p, radius, color, seconds = 0.6) {
    const o = new THREE.Mesh(this.ringGeo, this.mat(color));
    o.position.set(p.x, 0.12, p.z);
    this.run(seconds, (k) => { o.scale.setScalar(0.2 + radius * k); o.material.opacity = 1 - k; }, null, o);
  }

  /** Rainbow column that follows `at` (a live position). */
  levelUp(at, size) {
    const o = new THREE.Mesh(this.tubeGeo, this.mat('#ffffff', 1, this.tex.rainbow));
    this.run(1.1, (k) => {
      o.position.copy(at); o.rotation.y = k * 3;
      const r = size * (0.9 + 0.5 * k);
      o.scale.set(r, size * 4 * Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5), r);
      o.material.opacity = 0.75 * (1 - k * k);
    }, null, o);
    RAINBOW.forEach((c, i) => this.ring(at, size * (1.4 + i * 0.35), c, 0.5 + i * 0.1));
  }

  /** King's slam: onTick(radius) while the ring runs outwards. */
  shockwave(p, reach, onTick) {
    const o = new THREE.Group();
    for (const [c, s] of [['#7af4ff', 1], ['#ffffff', 0.93], ['#ffe98a', 0.8]]) { const m = new THREE.Mesh(this.ringGeo, this.mat(c)); m.scale.setScalar(s); o.add(m); }
    o.position.set(p.x, 0.15, p.z);
    this.run(1.15, (k) => { o.scale.setScalar(Math.max(0.01, reach * k)); o.children.forEach((m) => { m.material.opacity = 1 - k * k; }); onTick(reach * k); }, null, o);
  }

  warning(p, radius, seconds, onEnd) {
    const o = new THREE.Mesh(this.discGeo, this.mat('#ff3b2f', 0.3));
    o.position.set(p.x, 0.1, p.z);
    this.run(seconds, (k) => { o.scale.setScalar(radius * (0.3 + 0.7 * k)); o.material.opacity = 0.25 + 0.25 * Math.sin(k * 24) ** 2; }, onEnd, o);
  }

  blackHole(p, radius, seconds, onTick) {
    const o = new THREE.Mesh(this.flat, this.mat('#ffffff', 1, this.tex.vortex));
    o.position.set(p.x, 0.2, p.z);
    this.run(seconds, (k, dt) => {
      const grow = Math.min(1, k * 6, (1 - k) * 6);
      o.scale.setScalar(Math.max(0.01, radius * grow)); o.rotation.y += dt * 4;
      if (grow > 0.8) onTick(dt);
    }, null, o);
  }

  meteor(p, radius, onHit) {
    this.warning(p, radius, 1.2);
    const o = new THREE.Group();
    const rock = new THREE.Mesh(this.rockGeo, new THREE.MeshStandardMaterial({ color: '#5a3328', emissive: '#ff5a1a', emissiveIntensity: 0.7, flatShading: true }));
    o.add(rock);
    for (const [c, s] of [['#ff6a1f', 1], ['#ffd84a', 0.62]]) { const f = new THREE.Mesh(this.fireGeo, this.mat(c, 0.8)); f.scale.set(s, s, s); o.add(f); }
    o.scale.setScalar(radius * 0.45);
    o.rotation.z = -0.5;
    this.run(1.2, (k) => { const h = (1 - k * k) * 26; o.position.set(p.x + h * 0.55, h + 0.4, p.z); rock.rotation.x = k * 9; }, () => {
      this.spray(new THREE.Vector3(p.x, 0.5, p.z), ['#ff6a1f', '#ffd84a', '#6b5a63'], 22, 8, 1.8);
      this.ring(p, radius * 1.3, '#ff9a3a', 0.4);
      onHit();
    }, o);
  }
}
