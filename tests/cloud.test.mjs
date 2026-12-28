import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, syncSettings } from '../src/cloud.js';

test('each value keeps its newest version', () => {
  assert.deepEqual(merge({ values: { goal: 5, wins: 1 }, at: { goal: 10, wins: 10 } }, { values: { goal: 9, wins: 7 }, at: { goal: 5, wins: 20 } }), { values: { goal: 5, wins: 7 }, at: { goal: 10, wins: 20 } });
});
test('two devices end up with the same settings through one secret gist', async () => {
  const gists = [{ id: 'other', created_at: '1', files: { 'notes.txt': {} } }], calls = [];
  globalThis.fetch = async (url, { method, body, headers }) => {
    calls.push(method);
    assert.equal(headers.Authorization, 'Bearer t');
    const id = /gists\/(\w+)/.exec(url)?.[1], sent = body && JSON.parse(body);
    if (method === 'POST') { assert.equal(sent.public, false); gists.push({ id: 'g', created_at: '2', files: sent.files }); }
    if (method === 'PATCH') gists.find((g) => g.id === id).files = sent.files;
    return { ok: true, json: async () => (id ? gists.find((g) => g.id === id) : gists) };
  };
  const pc = await syncSettings('t', { values: { goal: 5, key: '' }, at: { goal: 1, key: 0 } });
  assert.equal(pc.values.goal, 5);
  const pad = await syncSettings('t', { values: { goal: 10, key: 'k' }, at: { goal: 0, key: 1 } });
  assert.deepEqual(pad.values, { goal: 5, key: 'k' }, 'takes the goal, and adds the key only it had');
  calls.length = 0;
  assert.deepEqual((await syncSettings('t', { values: { goal: 5, key: '' }, at: { goal: 1, key: 0 } })).values, { goal: 5, key: 'k' });
  assert.deepEqual(calls, ['GET', 'GET'], 'nothing new here, so nothing is written');
  assert.equal(gists.length, 2);
});
test('a refused token is reported', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 401 });
  await assert.rejects(syncSettings('bad', { values: {}, at: {} }), { status: 401 });
});
