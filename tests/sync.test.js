import test from 'node:test';
import assert from 'node:assert/strict';
import { collectChanges, applyChanges, batchChanges, flushSync, enqueueChanges, readSyncMeta } from '../src/sync.js';

test('saved AI analysis syncs and its deletion creates a tombstone', () => {
  const base = { categories: [], activities: [], entries: [], goals: [], reviews: [], aiAnalyses: [] };
  const value = { id: 'analysis-1', answer: '建议' };
  const added = collectChanges(base, { ...base, aiAnalyses: [value] });
  assert.equal(added[0].collection, 'aiAnalyses');
  assert.deepEqual(applyChanges(base, added).aiAnalyses, [value]);
  const removed = collectChanges({ ...base, aiAnalyses: [value] }, base);
  assert.deepEqual(removed.map(({ collection, value }) => ({ collection, value })), [{ collection: 'aiAnalyses', value: null }]);
});

test('deleting an entry creates a tombstone so it cannot return on another device', () => {
  const before = { entries: [{ id: 'one', note: 'read' }], categories: [], activities: [], goals: [], reviews: [] };
  const after = { ...before, entries: [] };
  const changes = collectChanges(before, after);
  assert.deepEqual(changes.map(({ collection, id, value }) => ({ collection, id, value })), [{ collection: 'entries', id: 'one', value: null }]);
  assert.deepEqual(applyChanges(before, changes).entries, []);
});

test('remote changes preserve the local running timer', () => {
  const local = { entries: [], categories: [], activities: [], goals: [], reviews: [], timers: [{ id: 'active' }] };
  const next = applyChanges(local, [{ collection: 'entries', id: 'done', value: { id: 'done', note: 'new' } }]);
  assert.deepEqual(next.timers, [{ id: 'active' }]);
  assert.equal(next.entries[0].id, 'done');
});

test('review requirements and timer reminder threshold sync between devices', () => {
  const before={categories:[],activities:[],entries:[],goals:[],reviews:[],timers:[]};
  const after={...before,longTimerHours:6,reviewRequired:{week:['analysis']}};
  const changes=collectChanges(before,after);
  assert.equal(changes[0].collection,'settings');
  const copied=applyChanges(before,changes);
  assert.equal(copied.longTimerHours,6);
  assert.deepEqual(copied.reviewRequired,{week:['analysis']});
});

test('large offline queue respects the free Worker database query limit', () => {
  const changes = Array.from({ length: 205 }, (_, i) => ({ opId: String(i) }));
  assert.deepEqual(batchChanges(changes).map((batch) => batch.length), [40, 40, 40, 40, 40, 5]);
});

test('an edit made during a network request remains queued for the next sync', async () => {
  const values = new Map();
  const oldStorage = globalThis.localStorage, oldFetch = globalThis.fetch, oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key,value) => values.set(key,value) };
  globalThis.fetch = async () => {
    enqueueChanges([{ opId: 'later', collection: 'entries', id: 'two', value: { id: 'two' } }]);
    return new Response(JSON.stringify({ cursor: 1, changes: [{ opId: 'first', collection: 'entries', id: 'one', value: { id: 'one' } }] }), { status: 200 });
  };
  enqueueChanges([{ opId: 'first', collection: 'entries', id: 'one', value: { id: 'one' } }]);
  try {
    await flushSync('https://api.test', 'token', { entries: [], categories: [], activities: [], goals: [], reviews: [] }, () => {});
    assert.deepEqual(readSyncMeta().pending.map((item) => item.opId), ['later']);
  } finally { globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; if (oldNavigator) Object.defineProperty(globalThis,'navigator',oldNavigator); }
});
