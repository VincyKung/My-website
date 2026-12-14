import { splitEntryByDay } from './model.js';

const COLORS={工作:'#9BBBF4',学习:'#94D8C3',运动:'#BDE09A',运动健康:'#BDE09A',娱乐:'#F4B393',休闲娱乐:'#F4B393',生活琐事:'#8BC8EA',生活:'#8BC8EA',社交沟通:'#E1B98F',睡眠:'#C9A7E8'};
const esc=(value)=>String(value??'').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const categoryColor=(name)=>COLORS[name]??'#AAB4C0';

export function percentageTenths(values) {
  const total=values.reduce((sum,value)=>sum+value,0);
  if(!(total>0))return values.map(()=>0);
  const rounded=values.map((value)=>Math.round(value/total*1000));
  const largest=values.indexOf(Math.max(...values));
  rounded[largest]+=1000-rounded.reduce((sum,value)=>sum+value,0);
  return rounded;
}

function inPeriod(day,key,kind) {
  if(kind==='day')return day===key;
  if(kind==='week')return day>=key&&day<new Date(Date.parse(`${key}T00:00:00Z`)+7*86_400_000).toISOString().slice(0,10);
  return day.startsWith(key);
}

function entryDay(entry) {
  if(typeof entry.date==='string')return entry.date.slice(0,10);
  if(Number.isFinite(entry.start))return new Date(entry.start+(entry.offsetMinutes??0)*60_000).toISOString().slice(0,10);
  return '';
}
const hasValidSegments=(entry)=>Array.isArray(entry.segments)&&entry.segments.length>0&&entry.segments.every((segment)=>segment&&Number.isFinite(segment.start)&&Number.isFinite(segment.end)&&segment.end>=segment.start);

export function reviewDistribution(state,key,kind) {
  const categories=new Map();let totalMinutes=0,validCount=0,invalidCount=0;
  for(const entry of state.entries??[]){
    const plain=Number.isFinite(entry.minutes)||Object.hasOwn(entry,'minutes');
    const days=plain?null:hasValidSegments(entry)?splitEntryByDay(entry):null;
    const within=days?Object.entries(days).filter(([day])=>inPeriod(day,key,kind)).reduce((sum,[,ms])=>sum+ms,0):inPeriod(entryDay(entry),key,kind)?1:0;
    if(!within)continue;
    const duration=plain?entry.minutes:days&&Number.isFinite(entry.durationMs)&&entry.durationMs>0?within/60_000:NaN;
    if(!Number.isFinite(duration)||duration<=0){invalidCount++;continue;}
    const activity=state.activities?.find((item)=>item.id===entry.activityId);
    const category=String(entry.category??entry.categoryName??state.categories?.find((item)=>item.id===activity?.categoryId)?.name??'未分类').trim()||'未分类';
    const subcategory=String(entry.subCategory??entry.activityName??activity?.name??'').trim()||'未分类';
    const remark=String(entry.remark??entry.note??'').trim();
    const item=categories.get(category)??{name:category,minutes:0,count:0,subcategories:new Map()};
    item.minutes+=duration;item.count++;
    const sub=item.subcategories.get(subcategory)??{name:subcategory,category,minutes:0,count:0,remarks:[]};
    sub.minutes+=duration;sub.count++;if(remark)sub.remarks.push(remark);
    item.subcategories.set(subcategory,sub);categories.set(category,item);
    totalMinutes+=duration;validCount++;
  }
  const sorted=[...categories.values()].sort((a,b)=>b.minutes-a.minutes||a.name.localeCompare(b.name,'zh-CN'));
  const categoryPcts=percentageTenths(sorted.map((item)=>item.minutes));
  const result=sorted.map((item,index)=>{
    const subs=[...item.subcategories.values()].sort((a,b)=>b.minutes-a.minutes||a.name.localeCompare(b.name,'zh-CN'));
    const subPcts=percentageTenths(subs.map((sub)=>sub.minutes));
    return {...item,color:categoryColor(item.name),percentTenths:categoryPcts[index],subcategories:subs.map((sub,subIndex)=>({...sub,percentTenths:subPcts[subIndex]}))};
  });
  return {categories:result,totalMinutes,validCount,invalidCount,allSubcategories:result.flatMap((item)=>item.subcategories.map((sub)=>({...sub,color:item.color}))).sort((a,b)=>b.minutes-a.minutes||a.name.localeCompare(b.name,'zh-CN'))};
}

const point=(angle)=>({x:100+72*Math.cos(angle),y:100+72*Math.sin(angle)});
const fmt=(number)=>Number(number.toFixed(3));
export function donutSvg(items,{action='',selected='',colors=[]}={}) {
  if(!items.length)return '<div class="review-chart-empty"><div class="review-empty-ring"></div><p>所选周期暂无有效记录</p></div>';
  const total=items.reduce((sum,item)=>sum+item.minutes,0);
  let start=-Math.PI/2;
  const segments=items.map((item,index)=>{
    const sweep=item.minutes/total*Math.PI*2,end=start+sweep,first=point(start),last=point(end);
    const path=sweep>=Math.PI*2-1e-8?`M 100 28 a 72 72 0 1 1 0 144 a 72 72 0 1 1 0 -144`:`M ${fmt(first.x)} ${fmt(first.y)} A 72 72 0 ${sweep>Math.PI?1:0} 1 ${fmt(last.x)} ${fmt(last.y)}`;
    const mid=point(start+sweep/2),isSelected=!selected||selected===item.name;
    start=end;
    return `<path d="${path}" fill="none" stroke="${colors[index]??item.color??'#AAB4C0'}" stroke-width="38" class="review-slice${isSelected?'':' dimmed'}" ${action?`data-action="${esc(action)}" data-name="${esc(item.name)}" role="button" tabindex="0" aria-label="查看${esc(item.name)}"`:''}></path>${item.percentTenths>=50?`<text x="${fmt(mid.x)}" y="${fmt(mid.y)}" class="review-slice-label" text-anchor="middle" dominant-baseline="middle" pointer-events="none">${(item.percentTenths/10).toFixed(1)}%</text>`:''}`;
  }).join('');
  return `<svg class="review-donut" viewBox="0 0 200 200" aria-hidden="${action?'false':'true'}"><circle cx="100" cy="100" r="72" fill="none" stroke="var(--line)" stroke-width="38"></circle>${segments}</svg>`;
}

const hours=(minutes)=>`${(minutes/60).toFixed(1)} 小时`;
const pct=(tenths)=>`${(tenths/10).toFixed(1)}%`;
const SUB_COLORS=['#94D8C3','#9BBBF4','#F4B393','#C9A7E8','#BDE09A','#8BC8EA','#E1B98F'];
function ringPanel(title,items,centerTop,centerBottom,{action='',selected='',colors=[]}={}) {
  const legend=items.map((item,index)=>{
    const content=`<span class="review-legend-name"><span class="review-color" style="background:${colors[index]??item.color}"></span>${esc(item.name)}</span><span>${hours(item.minutes)} · ${pct(item.percentTenths)}</span>`;
    return action?`<button type="button" class="review-legend-item${selected&&selected!==item.name?' dimmed':''}" data-action="${action}" data-name="${esc(item.name)}">${content}</button>`:`<div class="review-legend-item">${content}</div>`;
  }).join('');
  return `<div class="review-ring-panel"><h3>${esc(title)}</h3><div class="review-ring-layout"><div class="review-ring-wrap">${donutSvg(items,{action,selected,colors})}${items.length?`<div class="review-ring-center"><strong>${esc(centerTop)}</strong><span>${esc(centerBottom)}</span></div>`:''}</div><div class="review-legend">${legend}</div></div></div>`;
}

export function reviewChartsHtml(data,selectedName) {
  const selected=data.categories.find((item)=>item.name===selectedName);
  const bars=selected?selected.subcategories.map((item)=>({...item,color:selected.color})):data.allSubcategories;
  const max=Math.max(0,...bars.map((item)=>item.minutes));
  const barItems=bars.map((item,index)=>`<div class="review-bar-item"><span class="review-bar-value">${hours(item.minutes)}</span><button type="button" class="review-bar" data-action="review-bar" data-bar-index="${index}" style="--bar-height:${max?item.minutes/max*140:0}px;--bar-color:${item.color}" aria-label="查看${esc(item.category)} · ${esc(item.name)}的备注"></button><span class="review-bar-label">${esc(item.name)}</span>${selected?'':`<span class="review-bar-category">${esc(item.category)}</span>`}</div>`).join('');
  const main=ringPanel('大类时间分配',data.categories,hours(data.totalMinutes),`${data.validCount} 条有效记录`,{action:'review-category',selected:selected?.name??'',colors:data.categories.map((item)=>item.color)});
  const secondary=selected?ringPanel(`${selected.name} · 内部小类分布`,selected.subcategories,hours(selected.minutes),`占全部时间 ${pct(selected.percentTenths)}`,{colors:selected.subcategories.map((_,index)=>index===0?selected.color:SUB_COLORS[(index+SUB_COLORS.indexOf(selected.color)+SUB_COLORS.length)%SUB_COLORS.length])}):'';
  return `<section class="panel review-visualization"><div class="row-between review-chart-head"><div><h2>时间分配</h2><p class="muted small">按本期有效记录统计；点击大类切换小类。</p></div>${selected?'<button type="button" class="quiet" data-action="review-all">查看全部</button>':''}</div><div class="review-ring-grid${selected?'':' one-ring'}">${main}${secondary}</div><div class="review-bars-section"><h3>小类时长</h3>${bars.length?`<div class="review-bars-scroll"><div class="review-bars-chart"><div class="review-bars-axis"><span>${hours(max)}</span><span>${hours(0)}</span></div><div class="review-bars-items">${barItems}</div></div></div><p class="muted small">纵轴：时长（小时） · 点击柱子查看备注</p>`:'<div class="review-chart-empty"><div class="review-empty-bars"></div><p>所选范围暂无小类数据</p></div>'}</div><p class="muted small review-invalid-note">${data.invalidCount?`有 ${data.invalidCount} 条时长缺失或不大于 0 的记录未计入统计。`:'所有百分比均以当前图表有效时长为分母。'}</p></section>`;
}
