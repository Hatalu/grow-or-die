import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOODS } from '../src/logic.js';

function glb(name) {
  const b = readFileSync(new URL(`../models/${name}.glb`, import.meta.url));
  assert.equal(b.toString('ascii', 0, 4), 'glTF');
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + len));
  const bin = b.subarray(20 + len + 8);
  const floats = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5126);
    const n = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    return Array.from({ length: n }, (_, k) => bin.readFloatLE((v.byteOffset ?? 0) + (a.byteOffset ?? 0) + k * 4));
  };
  return { json, floats };
}
const BONES = ['root', 'body', 'head', 'jaw', 'eyes', 'extra', 'arm_L', 'arm_R', 'leg_L', 'leg_R'];

for (const name of ['slime', 'jelly', 'spiky', 'frosty', 'ember', 'king', 'galaxy']) {
  test(`${name}: skeleton with jaw, and moving idle / run / eat clips`, () => {
    const { json, floats } = glb(name);
    assert.equal(json.skins.length, 1);
    const joints = json.skins[0].joints.map((j) => json.nodes[j].name);
    for (const b of BONES) assert.ok(joints.includes(b), `missing bone ${b}`);
    assert.deepEqual(json.animations.map((a) => a.name).sort(), ['eat', 'idle', 'run']);

    // How far a bone turns in a clip, in radians.
    const turn = (clip, bone) => {
      const a = json.animations.find((x) => x.name === clip);
      const c = a.channels.find((x) => json.nodes[x.target.node].name === bone && x.target.path === 'rotation');
      if (!c) return 0;
      const q = floats(a.samplers[c.sampler].output);
      let most = 0;
      for (let i = 0; i < q.length; i += 4) most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(q[0] * q[i] + q[1] * q[i + 1] + q[2] * q[i + 2] + q[3] * q[i + 3]))));
      return most;
    };
    assert.ok(turn('eat', 'jaw') > 0.2, 'jaw must open to eat');
    assert.ok(turn('run', 'arm_L') > 0.5, 'arms must swing');
    if (name !== 'king') assert.ok(turn('run', 'leg_L') > 0.5, 'legs must stride');

    // The jaw bone must really pull vertices, and weights must add up.
    const jaw = joints.indexOf('jaw');
    let pulled = 0;
    for (const p of json.meshes[0].primitives) {
      const w = floats(p.attributes.WEIGHTS_0);
      const a = json.accessors[p.attributes.JOINTS_0], v = json.bufferViews[a.bufferView];
      assert.equal(a.componentType, 5121);
      const b = readFileSync(new URL(`../models/${name}.glb`, import.meta.url));
      const at = 28 + b.readUInt32LE(12) + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let i = 0; i < w.length; i += 4) {
        assert.ok(Math.abs(w[i] + w[i + 1] + w[i + 2] + w[i + 3] - 1) < 0.01);
        for (let k = 0; k < 4; k++) if (b[at + i + k] === jaw && w[i + k] > 0.5) pulled++;
      }
    }
    assert.ok(pulled > 50, `jaw moves only ${pulled} vertices`);
  });
}

test('every food and item has a model', () => {
  const names = glb('props').json.nodes.map((n) => n.name);
  for (const n of [...Object.keys(FOODS), 'shield', 'bolt', 'magnet', 'foot', 'peel', 'swap', 'bulb', 'icecube', 'snowflake', 'comet', 'hammer', 'goldstar', 'trophy', 'hand', 'giftbox', 'times2', 'burger', 'heart', 'crown', 'follow', 'share']) assert.ok(names.includes(n), n);
});
