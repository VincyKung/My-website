import test from 'node:test';
import assert from 'node:assert/strict';
import { previewImport, applyImport } from '../src/import.js';

const header = ['分类','具体事项','开始时间','结束时间','备注'];
const blank = () => ({ categories:[{id:'study',name:'学习',archived:false}], activities:[{id:'english',categoryId:'study',name:'英语',archived:false}], entries:[], goals:[], reviews:[], aiAnalyses:[], timers:[] });

test('imports Beijing time including a midnight crossing without changing the previewed state', () => {
  const state=blank();
  const preview=previewImport(state,[header,['学习','英语','2026-12-31 23:30','2027-01-01 00:30','复习']]);
  assert.equal(preview.valid.length,1);
  assert.equal(state.entries.length,0);
  const next=applyImport(state,preview,Date.parse('2027-01-02T00:00:00Z'));
  assert.equal(next.entries.length,1);
  assert.equal(next.entries[0].durationMs,3_600_000);
  assert.equal(next.entries[0].offsetMinutes,480);
  assert.equal(next.entries[0].start,Date.parse('2026-12-31T15:30:00Z'));
});

test('invalid rows block the whole import with row numbers', () => {
  const preview=previewImport(blank(),[header,['学习','英语','2026-02-30 10:00','2026-02-30 11:00','']]);
  assert.equal(preview.errors[0].row,2);
  assert.throws(()=>applyImport(blank(),preview),/错误/);
  assert.equal(previewImport(blank(),[['wrong'],['x']]).errors[0].row,1);
});

test('exact duplicates are skipped while different overlapping records are shown', () => {
  const row=['学习','英语','2026-12-14 09:00','2026-12-14 10:00','旧记录'];
  const first=applyImport(blank(),previewImport(blank(),[header,row]));
  const second=previewImport(first,[header,row,['学习','英语','2026-12-14 09:30','2026-12-14 10:30','另一条']]);
  assert.equal(second.duplicates.length,1);
  assert.equal(second.valid.length,1);
  assert.equal(second.overlaps.length,1);
});

test('new category and activity are created only after confirmation', () => {
  const state=blank();
  const preview=previewImport(state,[header,['生活','散步','2026-12-14 09:00','2026-12-14 10:00','']]);
  assert.deepEqual(preview.newCategories,['生活']);
  assert.equal(state.categories.length,1);
  const next=applyImport(state,preview);
  assert.equal(next.categories.length,2);
  assert.equal(next.activities.find((item)=>item.name==='散步').categoryId,next.categories.find((item)=>item.name==='生活').id);
});

test('confirmed import makes affected completed day and month reviews pending', () => {
  const state={...blank(),reviews:[
    {id:'day',kind:'day',key:'2026-12-31',status:'complete'},
    {id:'month',kind:'month',key:'2027-01',status:'complete'},
    {id:'unrelated',kind:'month',key:'2026-11',status:'complete'},
  ]};
  const preview=previewImport(state,[header,['学习','英语','2026-12-31 23:30','2027-01-01 00:30','']]);
  const next=applyImport(state,preview);
  assert.deepEqual(next.reviews.map((review)=>review.status),['pending','pending','complete']);
  assert.equal(state.reviews[0].status,'complete');
});
