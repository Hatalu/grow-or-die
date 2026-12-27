import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const loader = new GLTFLoader();
const load = (name) => loader.loadAsync(new URL(`../models/${name}.glb`, import.meta.url).href);

/** Glossy jelly look: the exported vertex colours plus a bright rim. */
export function skinMaterial(rim = 0.35) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, envMapIntensity: 0.75 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
       outgoingLight += (diffuseColor.rgb * 0.7 + 0.3) * rim * ${rim.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
  return m;
}
const glowMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true });

function dress(root, skin, glow) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.name === 'glow' ? glow : skin;
    o.castShadow = true;
    o.frustumCulled = !o.isSkinnedMesh;
  });
}

export function setupLook(renderer, scene) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight('#e8f6ff', '#6f9a4a', 0.9));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.3);
  sun.position.set(-6, 14, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  return sun;
}

const templates = {};
export async function loadCharacters(names) {
  await Promise.all(names.map(async (n) => {
    const g = await load(n);
    dress(g.scene, skinMaterial(), glowMaterial());
    // Eating overlays whatever the legs are doing, so it must not drive them.
    const eat = g.animations.find((a) => a.name === 'eat').clone();
    eat.tracks = eat.tracks.filter((t) => !/^(root|leg_[LR])\./.test(t.name));
    templates[n] = { scene: g.scene, idle: g.animations.find((a) => a.name === 'idle'), run: g.animations.find((a) => a.name === 'run'), eat };
  }));
}

/** A rigged character. Call update(dt, moving) each frame and eat() to chomp. */
export class Character {
  constructor(name) {
    const t = templates[name];
    this.root = clone(t.scene);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.idle = this.mixer.clipAction(t.idle).play();
    this.run = this.mixer.clipAction(t.run).play().setEffectiveWeight(0);
    this.idle.time = Math.random() * t.idle.duration;
    this.eatAction = this.mixer.clipAction(t.eat).setLoop(THREE.LoopOnce);
    this.blend = 0;
  }

  eat() {
    this.eatAction.reset().setEffectiveTimeScale(1.5).play();
  }

  update(dt, moving, runSpeed = 1) {
    this.blend = THREE.MathUtils.damp(this.blend, moving ? 1 : 0, 12, dt);
    this.run.setEffectiveWeight(this.blend).setEffectiveTimeScale(runSpeed);
    this.idle.setEffectiveWeight(1 - this.blend);
    // A weight far above idle/run makes the chomp win on the upper body; ramps hide the joins.
    const { time } = this.eatAction, end = this.eatAction.getClip().duration;
    this.eatAction.setEffectiveWeight(this.eatAction.isRunning() ? 12 * Math.min(1, time / 0.06 + 0.02, (end - time) / 0.15) : 0);
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.uncacheRoot(this.root);
    this.root.traverse((o) => o.isSkinnedMesh && o.skeleton.dispose());
  }
}

/** Every prop by name, as an object ready to clone. */
export async function loadProps() {
  const g = await load('props');
  const skin = skinMaterial(0.2);
  const glow = glowMaterial();
  dress(g.scene, skin, glow);
  return Object.fromEntries(g.scene.children.map((o) => [o.name, o]));
}
