import { findConflicts, splitEntryByDay } from '../src/model.js';

const OFFSET_MS=480*60_000;
const DAY_MS=86_400_000;
const REVIEW_NAMES={keep:'保持',improve:'改进',stop:'停止',start:'开始',highlight:'本月高光',progress:'目标进度',reflection:'收获／感悟'};
const esc=(value)=>String(value??'').replace(/[&<>"']/g,(ch)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

function bounds(month) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('月份格式无效');
  const [year,number]=month.split('-').map(Number);
  return {start:Date.UTC(year,number-1,1)-OFFSET_MS,end:Date.UTC(year,number,1)-OFFSET_MS,days:new Date(Date.UTC(year,number,0)).getUTCDate()};
}

function inMonth(period, month) {
  if(period.kind==='day')return period.key.startsWith(month);
  if(period.kind==='month')return period.key===month;
  if(period.kind==='week'){
    if(!period.key.startsWith(month))return false;
    const last=new Date(Date.parse(`${period.key}T00:00:00Z`)+6*DAY_MS).toISOString().slice(0,10);
    return last.startsWith(month);
  }
  return false;
}

export function monthlySnapshot(state, month) {
  const {start,end}=bounds(month);
  const entries=(state.entries??[]).flatMap((entry)=>{
    const segments=entry.segments.map((item)=>({start:Math.max(start,item.start),end:Math.min(end,item.end)})).filter((item)=>item.end>item.start);
    if(!segments.length)return [];
    const clipped=segments.length!==entry.segments.length||segments.some((segment,index)=>segment.start!==entry.segments[index].start||segment.end!==entry.segments[index].end);
    return [{...entry,id:clipped?`monthly-${month}-${entry.id}`:entry.id,start:segments[0].start,end:segments.at(-1).end,segments,durationMs:segments.reduce((sum,item)=>sum+item.end-item.start,0),offsetMinutes:480}];
  });
  const goals=(state.goals??[]).filter((goal)=>goal.effectiveFrom<=`${month}-31`&&(!goal.endedOn||goal.endedOn>=`${month}-01`)&&(!goal.onlyOn||goal.onlyOn.startsWith(month)));
  const activityIds=new Set([...entries.map((entry)=>entry.activityId),...goals.filter((goal)=>goal.scope==='activity').map((goal)=>goal.scopeId)]);
  const activities=(state.activities??[]).filter((activity)=>activityIds.has(activity.id));
  const categoryIds=new Set([...activities.map((activity)=>activity.categoryId),...goals.filter((goal)=>goal.scope==='category').map((goal)=>goal.scopeId)]);
  const categories=(state.categories??[]).filter((category)=>categoryIds.has(category.id));
  const reviews=(state.reviews??[]).filter((review)=>review.kind!=='year'&&review.key.startsWith(month));
  const aiAnalyses=(state.aiAnalyses??[]).filter((analysis)=>new Date(analysis.createdAt+OFFSET_MS).toISOString().slice(0,7)===month&&analysis.periods?.every((period)=>inMonth(period,month)));
  return {version:1,exportedAt:new Date().toISOString(),month,categories,activities,entries,goals,reviews,aiAnalyses,timers:[]};
}

export function monthlyReport(state, month) {
  const {days}=bounds(month);
  const conflicts=findConflicts(state.entries??[]),categories=new Map(),activities=new Map(),dayActivity=new Map(),dayCategory=new Map();
  let totalMs=0;
  for(const entry of state.entries??[]){
    if(entry.secondary||conflicts.has(entry.id))continue;
    const activity=state.activities?.find((item)=>item.id===entry.activityId);
    const categoryName=entry.categoryName??state.categories?.find((item)=>item.id===activity?.categoryId)?.name??'已删除分类';
    const activityName=entry.activityName??activity?.name??'已删除事项';
    for(const [day,ms] of Object.entries(splitEntryByDay({...entry,offsetMinutes:480}))){
      if(!day.startsWith(month))continue;
      totalMs+=ms;
      categories.set(categoryName,(categories.get(categoryName)??0)+ms);
      const label=`${categoryName} · ${activityName}`;
      activities.set(label,(activities.get(label)??0)+ms);
      const activityKey=`${day}\0${entry.activityId}`;
      dayActivity.set(activityKey,(dayActivity.get(activityKey)??0)+ms);
      if(activity?.categoryId){const categoryKey=`${day}\0${activity.categoryId}`;dayCategory.set(categoryKey,(dayCategory.get(categoryKey)??0)+ms);}
    }
  }
  let goalTotal=0,goalMet=0;
  for(let dayNumber=1;dayNumber<=days;dayNumber++){
    const day=`${month}-${String(dayNumber).padStart(2,'0')}`;
    const active=new Map();
    for(const goal of state.goals??[]){
      if(goal.cadence!=='day'||goal.effectiveFrom>day||goal.endedOn&&goal.endedOn<=day||goal.onlyOn&&goal.onlyOn!==day)continue;
      const key=`${goal.scope}:${goal.scopeId}`,previous=active.get(key);
      if(!previous||(goal.onlyOn&&!previous.onlyOn)||goal.effectiveFrom>=previous.effectiveFrom)active.set(key,goal);
    }
    for(const goal of active.values()){
      const actual=Math.round(((goal.scope==='category'?dayCategory:dayActivity).get(`${day}\0${goal.scopeId}`)??0)/60_000);
      goalTotal++;
      if(goal.mode==='min'?actual>=goal.min:goal.mode==='max'?actual<=goal.max:actual>=goal.min&&actual<=goal.max)goalMet++;
    }
  }
  const list=(items)=>[...items].sort((a,b)=>b[1]-a[1]).map(([name,ms])=>({name,minutes:Math.round(ms/60_000)}));
  return {month,totalMinutes:Math.round(totalMs/60_000),unrecordedMinutes:Math.max(0,days*24*60-Math.round(totalMs/60_000)),categories:list(categories),activities:list(activities),goals:{met:goalMet,total:goalTotal},reviewFields:(state.reviews??[]).find((review)=>review.kind==='month'&&review.key===month)?.fields??{}};
}

export function monthlyHtml(report) {
  const rows=(items)=>items.length?items.map((item)=>`<tr><td>${esc(item.name)}</td><td>${item.minutes} 分钟</td></tr>`).join(''):'<tr><td colspan="2">无记录</td></tr>';
  const fields=Object.entries(report.reviewFields).filter(([,text])=>String(text??'').trim()).map(([key,text])=>`<section><h3>${esc(REVIEW_NAMES[key]??key)}</h3><p>${esc(text)}</p></section>`).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{font-family:"Noto Sans CJK SC","PingFang SC",sans-serif;color:#20242b;max-width:760px;margin:36px auto;padding:0 24px;line-height:1.65}h1{color:#2e6b5b}table{border-collapse:collapse;width:100%}td,th{padding:9px;border-bottom:1px solid #ddd;text-align:left}section{margin-top:22px}p{white-space:pre-wrap}</style></head><body><h1>我的时间 · ${esc(report.month)} 月报</h1><p>已记录 ${report.totalMinutes} 分钟，未记录 ${report.unrecordedMinutes} 分钟。每日目标达成 ${report.goals.met} / ${report.goals.total} 次。</p><section><h2>分类分布</h2><table><tr><th>分类</th><th>时长</th></tr>${rows(report.categories)}</table></section><section><h2>具体事项</h2><table><tr><th>事项</th><th>时长</th></tr>${rows(report.activities)}</table></section><section><h2>月复盘</h2>${fields||'<p>未填写文字。</p>'}</section></body></html>`;
}
