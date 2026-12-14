import test from 'node:test';
import assert from 'node:assert/strict';
import { startTimer, pauseTimer, resumeTimer, stopTimer, splitEntryByDay, findConflicts, summarizeDay, unrecordedIntervals, completeReview, editReview, markReviewsPending } from '../src/model.js';

test('changed time makes completed day and month reviews pending', () => {
  const reviews=[{id:'day',kind:'day',key:'2026-12-31',status:'complete'},{id:'month',kind:'month',key:'2026-12',status:'complete'},{id:'other',kind:'month',key:'2026-11',status:'complete'}];
  const next=markReviewsPending(reviews,['2026-12-31']);
  assert.deepEqual(next.map((review)=>review.status),['pending','pending','complete']);
  assert.equal(reviews[0].status,'complete');
});

test('paused time is excluded from a completed entry', () => {
  let state = { timers: [], entries: [] };
  state = startTimer(state, 'reading', 0);
  state = pauseTimer(state, state.timers[0].id, 30 * 60_000);
  state = resumeTimer(state, state.timers[0].id, 45 * 60_000);
  state = stopTimer(state, state.timers[0].id, 75 * 60_000);
  assert.equal(state.entries[0].durationMs, 60 * 60_000);
});

test('completed entries keep the category and activity names used when recorded', () => {
  const state={categories:[{id:'study',name:'学习'}],activities:[{id:'english',categoryId:'study',name:'英语'}],timers:[],entries:[]};
  const running=startTimer(state,'english',1000);
  const done=stopTimer(running,running.timers[0].id,2000);
  assert.equal(done.entries[0].categoryName,'学习');
  assert.equal(done.entries[0].activityName,'英语');
  assert.equal(done.entries[0].createdAt,2000);
  assert.equal(done.entries[0].updatedAt,2000);
});

test('unrecorded intervals merge overlapping segments and keep pauses as gaps', () => {
  const day='2026-12-14', start=new Date(`${day}T00:00:00`).getTime();
  const entries=[{secondary:false,segments:[{start:start+60_000,end:start+120_000},{start:start+180_000,end:start+240_000}]},{secondary:false,segments:[{start:start+90_000,end:start+150_000}]}];
  const gaps=unrecordedIntervals(entries,day);
  assert.deepEqual(gaps.slice(0,2),[{start,end:start+60_000},{start:start+150_000,end:start+180_000}]);
});

test('a segment crossing midnight is allocated to both local days', () => {
  const start = Date.parse('2026-12-12T15:30:00Z');
  const entry = { id: 'one', segments: [{ start, end: start + 60 * 60_000 }], offsetMinutes: 480 };
  assert.deepEqual(splitEntryByDay(entry), { '2026-12-12': 30 * 60_000, '2026-12-13': 30 * 60_000 });
});

test('accidental overlaps are excluded until resolved', () => {
  const entries = [
    { id: 'a', activityId: 'work', segments: [{ start: 0, end: 60 }], offsetMinutes: 0 },
    { id: 'b', activityId: 'study', segments: [{ start: 30, end: 90 }], offsetMinutes: 0 },
    { id: 'c', activityId: 'sleep', segments: [{ start: 90, end: 150 }], offsetMinutes: 0 },
  ];
  assert.deepEqual([...findConflicts(entries)].sort(), ['a', 'b']);
  assert.deepEqual(summarizeDay(entries, '1970-01-01', 0), { sleep: 60 });
});

test('daily review requires ten happy things but free text may be empty', () => {
  const review = { kind: 'day', fields: { text: '' }, happyThings: Array.from({ length: 10 }, (_, i) => `小事 ${i + 1}`), status: 'draft' };
  assert.equal(completeReview(review).status, 'complete');
  assert.throws(() => completeReview({ ...review, happyThings: review.happyThings.slice(0, 9) }), /10/);
});

test('editing a complete review makes it pending', () => {
  assert.equal(editReview({ kind: 'week', fields: { analysis: '旧' }, status: 'complete' }, { analysis: '新' }).status, 'pending');
});
