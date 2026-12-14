import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlySnapshot, monthlyReport, monthlyHtml } from '../worker/monthly-report.js';
import { parseBackup } from '../src/storage.js';

const entry = (id, start, end, extra={}) => ({ id, activityId:'english', categoryName:'学习', activityName:'英语', start, end, segments:[{start,end}], durationMs:end-start, offsetMinutes:480, secondary:false, note:'', ...extra });
const base = () => ({ categories:[{id:'study',name:'学习'}], activities:[{id:'english',categoryId:'study',name:'英语'}], entries:[], goals:[], reviews:[], aiAnalyses:[], timers:[] });

test('monthly JSON keeps only its side of a midnight and year boundary', () => {
  const state=base();
  state.entries=[entry('cross',Date.parse('2026-12-31T15:30:00Z'),Date.parse('2026-12-31T16:30:00Z'))];
  const december=monthlySnapshot(state,'2026-12');
  const january=monthlySnapshot(state,'2027-01');
  assert.equal(december.entries[0].durationMs,30*60_000);
  assert.equal(january.entries[0].durationMs,30*60_000);
  assert.notEqual(december.entries[0].id,january.entries[0].id);
  assert.deepEqual(parseBackup(JSON.stringify(december)).entries,december.entries);
});

test('monthly JSON preserves original IDs for records fully inside the month', () => {
  const state=base();
  state.entries=[entry('existing',Date.parse('2026-12-14T01:00:00Z'),Date.parse('2026-12-14T02:00:00Z'))];
  assert.equal(monthlySnapshot(state,'2026-12').entries[0].id,'existing');
});

test('monthly report excludes secondary and conflicting main time', () => {
  const state=base();
  state.entries=[
    entry('primary',Date.parse('2026-12-14T01:00:00Z'),Date.parse('2026-12-14T02:00:00Z')),
    entry('secondary',Date.parse('2026-12-14T01:00:00Z'),Date.parse('2026-12-14T02:00:00Z'),{secondary:true}),
    entry('overlap',Date.parse('2026-12-14T01:30:00Z'),Date.parse('2026-12-14T02:30:00Z')),
    entry('clear',Date.parse('2026-12-15T01:00:00Z'),Date.parse('2026-12-15T03:00:00Z')),
  ];
  const report=monthlyReport(state,'2026-12');
  assert.equal(report.totalMinutes,120);
  assert.equal(report.activities[0].minutes,120);
  assert.equal(report.unrecordedMinutes,31*24*60-120);
});

test('monthly HTML escapes private review text and shows goal progress', () => {
  const state=base();
  state.entries=[entry('one',Date.parse('2026-12-14T01:00:00Z'),Date.parse('2026-12-14T02:00:00Z'))];
  state.goals=[{id:'goal',scope:'activity',scopeId:'english',cadence:'day',mode:'min',min:30,max:30,effectiveFrom:'2026-12-14',onlyOn:'2026-12-14'}];
  state.reviews=[{id:'review',kind:'month',key:'2026-12',status:'complete',fields:{highlight:'<script>我的高光</script>'},happyThings:[]}];
  const report=monthlyReport(state,'2026-12');
  assert.deepEqual(report.goals,{met:1,total:1});
  const html=monthlyHtml(report);
  assert.match(html,/&lt;script&gt;我的高光&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>我的高光<\/script>/);
});
