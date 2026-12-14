import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewDistribution, percentageTenths, donutSvg, categoryColor, reviewChartsHtml } from '../src/review-charts.js';

const state={categories:[{id:'study',name:'学习'}],activities:[{id:'english',categoryId:'study',name:'英语'}]};
const legacy=(id,minutes,activityName='英语',note='')=>({id,activityId:'english',categoryName:'学习',activityName,start:Date.parse('2026-12-14T01:00:00Z')+id.charCodeAt(0)*3600000,end:Date.parse('2026-12-14T01:00:00Z')+id.charCodeAt(0)*3600000+minutes*60000,segments:[{start:Date.parse('2026-12-14T01:00:00Z')+id.charCodeAt(0)*3600000,end:Date.parse('2026-12-14T01:00:00Z')+id.charCodeAt(0)*3600000+minutes*60000}],durationMs:minutes*60000,offsetMinutes:480,note});

test('legacy activity and note feed the selected period without changing stored records',()=>{
  const entry=legacy('a',90,'英语','读了两章');
  const before=structuredClone(entry);
  const result=reviewDistribution({...state,entries:[entry]},'2026-12','month');
  assert.equal(result.totalMinutes,90);
  assert.equal(result.validCount,1);
  assert.equal(result.categories[0].subcategories[0].name,'英语');
  assert.deepEqual(result.categories[0].subcategories[0].remarks,['读了两章']);
  assert.deepEqual(entry,before);
});

test('new fields, missing subcategory, invalid minutes and empty data are safe',()=>{
  const entries=[
    {id:'one',date:'2026-12-14',category:'运动健康',subCategory:'',minutes:30,remark:''},
    {id:'two',date:'2026-12-14',category:'运动健康',subCategory:'跑步',minutes:60,remark:'跑了 5 公里'},
    {id:'bad',date:'2026-12-14',category:'睡眠',minutes:0},
    {id:'missing',date:'2026-12-14',category:'睡眠'},
    {id:'other',date:'2026-11-14',category:'睡眠',minutes:20},
  ];
  const result=reviewDistribution({...state,entries},'2026-12-14','day');
  assert.equal(result.invalidCount,2);
  assert.equal(result.validCount,2);
  assert.equal(result.totalMinutes,90);
  assert.deepEqual(result.categories[0].subcategories.map((item)=>item.name),['跑步','未分类']);
  assert.deepEqual(reviewDistribution({...state,entries:[]},'2026-12','month').categories,[]);
});

test('percent rounding adds its remainder to the largest slice',()=>{
  assert.deepEqual(percentageTenths([1,1,1]),[334,333,333]);
  assert.deepEqual(percentageTenths([6,3,1]),[600,300,100]);
  assert.deepEqual(percentageTenths([]),[]);
});

test('single slice closes the SVG ring and fixed color accepts category aliases',()=>{
  const svg=donutSvg([{name:'学习',minutes:60,percentTenths:1000,color:'#94D8C3'}],{action:'review-category',selected:'学习'});
  assert.match(svg,/path/);
  assert.match(svg,/a 72 72 0 1 1/);
  assert.equal(categoryColor('运动健康'),'#BDE09A');
  assert.equal(categoryColor('休闲娱乐'),'#F4B393');
  assert.equal(categoryColor('生活'),'#8BC8EA');
});

test('visualization selects the largest category and switches to global bars',()=>{
  const entries=[{id:'a',date:'2026-12-14',category:'学习',subCategory:'英语',minutes:60,remark:'背单词'},{id:'b',date:'2026-12-14',category:'工作',subCategory:'会议',minutes:30,remark:''}];
  const data=reviewDistribution({...state,entries},'2026-12-14','day');
  const selected=reviewChartsHtml(data,'学习');
  assert.match(selected,/学习 · 内部小类分布/);
  assert.match(selected,/data-action="review-all"/);
  assert.match(selected,/data-bar-index="0"/);
  const all=reviewChartsHtml(data,null);
  assert.doesNotMatch(all,/内部小类分布/);
  assert.match(all,/会议/);
  assert.match(all,/英语/);
});

test('malformed legacy duration is counted as invalid without breaking charts',()=>{
  const entries=[{id:'broken',categoryName:'学习',start:Date.parse('2026-12-14T01:00:00Z'),offsetMinutes:480,segments:[null],durationMs:0}];
  const data=reviewDistribution({...state,entries},'2026-12-14','day');
  assert.equal(data.invalidCount,1);
  assert.equal(data.totalMinutes,0);
  assert.doesNotMatch(reviewChartsHtml(data,null),/NaN|Infinity/);
});

test('all positive-duration records contribute to the requested chart denominator',()=>{
  const entries=[{id:'a',date:'2026-12-14',category:'学习',subCategory:'英语',minutes:30},{id:'b',date:'2026-12-14',category:'工作',subCategory:'会议',minutes:60,secondary:true}];
  const data=reviewDistribution({...state,entries},'2026-12-14','day');
  assert.equal(data.totalMinutes,90);
  assert.equal(data.validCount,2);
});
