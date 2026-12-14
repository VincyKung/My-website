import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAiContext, saveAiAnalysis } from '../src/ai.js';

const state = {
  categories:[{id:'study',name:'学习'}],
  activities:[{id:'english',categoryId:'study',name:'英语'}],
  entries:[
    {id:'last',activityId:'english',categoryName:'学习',activityName:'英语',segments:[{start:Date.parse('2026-12-07T01:00:00Z'),end:Date.parse('2026-12-07T02:00:00Z')}],offsetMinutes:480,note:'上周的笔记'},
    {id:'this',activityId:'english',categoryName:'学习',activityName:'英语',segments:[{start:Date.parse('2026-12-14T01:00:00Z'),end:Date.parse('2026-12-14T03:00:00Z')}],offsetMinutes:480,note:'本周的笔记'},
  ],
  goals:[],
  reviews:[
    {id:'old',kind:'week',key:'2026-12-07',fields:{analysis:'上周反思'},happyThings:[]},
    {id:'new',kind:'week',key:'2026-12-14',fields:{analysis:'本周反思'},happyThings:[]},
  ],
  aiAnalyses:[],
};

test('AI context contains only explicitly selected periods', () => {
  const context=buildAiContext(state,[{kind:'week',key:'2026-12-14'}],'分析本周');
  const content=JSON.stringify(context);
  assert.match(content,/本周的笔记/);
  assert.match(content,/本周反思/);
  assert.doesNotMatch(content,/上周的笔记|上周反思/);
  assert.equal(context.periods[0].buckets[0].minutes,120);
});

test('AI context can combine selected weeks and rejects oversized questions', () => {
  const context=buildAiContext(state,[{kind:'week',key:'2026-12-07'},{kind:'week',key:'2026-12-14'}],'对比');
  assert.equal(context.periods.length,2);
  assert.throws(()=>buildAiContext(state,[{kind:'week',key:'2026-12-14'}],'x'.repeat(1001)),/问题/);
});

test('AI answer remains unsaved until the user chooses to save it', () => {
  const before=structuredClone(state);
  const after=saveAiAnalysis(state,[{kind:'week',key:'2026-12-14'}],'怎样改进？','建议每天学习',Date.parse('2026-12-14T04:00:00Z'));
  assert.equal(before.aiAnalyses.length,0);
  assert.equal(state.aiAnalyses.length,0);
  assert.equal(after.aiAnalyses.length,1);
  assert.equal(after.aiAnalyses[0].answer,'建议每天学习');
});

test('AI context reports selected goal progress with readable names', () => {
  const withGoal={...state,goals:[{id:'goal',scope:'activity',scopeId:'english',cadence:'week',mode:'min',min:300,max:300,effectiveFrom:'2026-12-01'}]};
  const context=buildAiContext(withGoal,[{kind:'week',key:'2026-12-14'}]);
  assert.equal(context.periods[0].goals[0].actualMinutes,120);
  assert.equal(context.periods[0].goals[0].name,'英语');
});

test('month context excludes a weekly review that extends beyond its end', () => {
  const withReview={...state,reviews:[...state.reviews,{id:'cross',kind:'week',key:'2026-12-28',fields:{analysis:'含有下个月的反思'},happyThings:[]}]};
  const context=buildAiContext(withReview,[{kind:'month',key:'2026-12'}]);
  assert.doesNotMatch(JSON.stringify(context),/含有下个月的反思/);
});
