import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBackup, parseBackup } from '../src/storage.js';

test('AI analyses restore from new backups and old backups remain readable', () => {
  const old = { categories: [], activities: [], entries: [], goals: [], reviews: [] };
  assert.deepEqual(parseBackup(JSON.stringify(old)).aiAnalyses, []);
  const analysis = { id: 'analysis-1', periods: [{ kind: 'week', key: '2026-12-14' }], question: '', answer: '回顾', createdAt: 1 };
  const parsed = parseBackup(JSON.stringify({ ...old, aiAnalyses: [analysis] }));
  assert.deepEqual(mergeBackup({ ...old, aiAnalyses: [] }, parsed).aiAnalyses, [analysis]);
});

test('restoring backup adds missing records without changing existing ones', () => {
  const current = { entries: [{ id: 'one', note: 'new' }], categories: [{ id: 'work', name: '工作' }], activities: [], goals: [], reviews: [], timers: [] };
  const backup = { entries: [{ id: 'one', note: 'old' }, { id: 'two', note: 'added' }], categories: [{ id: 'work', name: '工作旧名' }], activities: [], goals: [], reviews: [], timers: [] };
  const restored = mergeBackup(current, backup);
  assert.deepEqual(restored.entries, [{ id: 'one', note: 'new' }, { id: 'two', note: 'added' }]);
  assert.equal(restored.categories[0].name, '工作');
});

test('invalid backup is rejected before changing state', () => {
  assert.throws(() => parseBackup('{"entries":{}}'), /备份/);
  const empty={categories:[],activities:[],entries:[],goals:[],reviews:[]};
  assert.throws(()=>parseBackup(JSON.stringify({...empty,entries:[{id:'bad"><script>',segments:[]}]})),/备份/);
  assert.throws(()=>parseBackup(JSON.stringify({...empty,entries:[{id:'one'}]})),/备份/);
});

test('backup restores settings only when local setting is absent', () => {
  const current = { entries: [], categories: [], activities: [], goals: [], reviews: [], timers: [], longTimerHours: 6 };
  const backup = { ...current, longTimerHours: 10, reviewRequired: { week: ['analysis'] } };
  const restored = mergeBackup(current, backup);
  assert.equal(restored.longTimerHours, 6);
  assert.deepEqual(restored.reviewRequired, { week: ['analysis'] });
});
