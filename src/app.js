import { startTimer, pauseTimer, resumeTimer, stopTimer, switchTimer, splitEntryByDay, findConflicts, unrecordedIntervals, completeReview, editReview, markReviewsPending } from './model.js';
import { loadState, saveState, backupText, parseBackup, mergeBackup } from './storage.js';
import { collectChanges, applyChanges, enqueueChanges, flushSync, readSyncMeta } from './sync.js';
import { API_BASE } from './config.js';
import { buildAiContext, saveAiAnalysis } from './ai.js';
import { previewImport, applyImport } from './import.js';
import { readImportFile } from './import-file.js';
import { reviewDistribution, reviewChartsHtml } from './review-charts.js';

let state = loadState();
let view = 'today';
let selectedDate = localDay(Date.now());
let period = 'day';
let reviewKind = 'day';
let selectedReviewCategory;
let reviewChartData = null;
let showCompare = false;
let showTrend = false;
let pendingImport = null;
let legacyImportRows = null;
let legacyImportPreview = null;
let lastPersisted = structuredClone(state);
let authToken = localStorage.getItem('my-time-token');
let challengeId = null;
let authStage = 'login';
let resetCode = '';
const resetMatch=location.hash.match(/^#reset=([A-Za-z0-9%_-]+)\.([0-9]{6})$/);
if(resetMatch){challengeId=decodeURIComponent(resetMatch[1]);resetCode=resetMatch[2];authStage='reset-confirm';}
let syncMessage = API_BASE ? '等待同步' : '本机试用，尚未连接在线服务';
let syncInFlight = false;
let monthlyBackupStatus = null;
let draftTimer = null;
let aiSelections = [];
let aiQuestion = '';
let aiPreview = null;
let aiBusy = false;
const main = document.querySelector('#main');
const dialog = document.querySelector('#action-dialog');
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const uid = () => crypto.randomUUID();
const minutes = (ms) => `${Math.floor(ms / 3_600_000)}小时${Math.round(ms % 3_600_000 / 60_000)}分`;
function localDay(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function formatTime(ms) { return new Date(ms).toLocaleTimeString('zh-CN', { hour:'2-digit', minute:'2-digit', hour12:false }); }
function formatDateTime(ms) { return new Date(ms).toLocaleString('zh-CN', { year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false }); }
function activityName(id) { const a = state.activities.find((x) => x.id === id); return a ? `${state.categories.find((c) => c.id === a.categoryId)?.name ?? '已停用'} · ${a.name}` : '已删除事项'; }
function entryName(entry) { return entry.activityName ? `${entry.categoryName ?? '已停用'} · ${entry.activityName}` : activityName(entry.activityId); }
function activeCategories() { return state.categories.filter((c) => !c.archived); }
function activeActivities(categoryId) { return state.activities.filter((a) => !a.archived && a.categoryId === categoryId); }
function selectableActivities() { const ids=new Set(activeCategories().map((c)=>c.id));return state.activities.filter((a)=>!a.archived&&ids.has(a.categoryId)); }
function persist(shouldRender=true) {
  const before=new Map(lastPersisted.entries.map((entry)=>[entry.id,entry]));
  const after=new Map(state.entries.map((entry)=>[entry.id,entry]));
  for(const id of new Set([...before.keys(),...after.keys()])){
    if(JSON.stringify(before.get(id))===JSON.stringify(after.get(id)))continue;
    for(const entry of [before.get(id),after.get(id)].filter(Boolean))for(const day of Object.keys(splitEntryByDay(entry)))markDayReview(day);
  }
  enqueueChanges(collectChanges(lastPersisted,state)); saveState(state); lastPersisted=structuredClone(state);
  if(shouldRender)render(); syncSoon();
}
async function syncSoon() {
  if (!API_BASE || !authToken || syncInFlight) return;
  syncInFlight=true;
  try {
    const result=await flushSync(API_BASE,authToken);
    if (result.synced) {
      state=applyChanges(state,result.changes);
      state=applyChanges(state,readSyncMeta().pending);
      saveState(state);
      lastPersisted=structuredClone(state);
      syncMessage='已同步';if(!document.activeElement?.closest('#review-form'))render();
    }
  }
  catch(error){syncMessage=error.message;if(!document.activeElement?.closest('#review-form'))render();}
  finally { syncInFlight=false; if (readSyncMeta().pending.length && navigator.onLine && syncMessage==='已同步') queueMicrotask(syncSoon); }
}
async function loadMonthlyBackupStatus() {
  if(!API_BASE||!authToken)return;
  try {
    const response=await fetch(`${API_BASE}/api/monthly-backup/status`,{headers:{Authorization:`Bearer ${authToken}`}});
    const result=await response.json();
    if(!response.ok)throw Error(result.error??'状态读取失败');
    monthlyBackupStatus=result;
  } catch(error) { monthlyBackupStatus={months:[],error:error.message}; }
  if(view==='settings')render();
}
async function authRequest(path,body,extraHeaders={}) {
  const response=await fetch(`${API_BASE}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...extraHeaders},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)throw Error(result.error??'请求失败');return result;
}
async function handleAuth(data) {
  try {
    if(authStage==='setup'){await authRequest('/api/setup',{email:data.get('email'),password:data.get('password')},{'X-Setup-Token':String(data.get('setupToken'))});authStage='login';toast('账号已创建，请登录');}
    else if(authStage==='login'){const result=await authRequest('/api/login',{email:data.get('email'),password:data.get('password')});localStorage.setItem('my-time-email',String(data.get('email')));challengeId=result.challengeId;authStage='verify';toast('验证码已发送到邮箱');}
    else if(authStage==='verify'){const result=await authRequest('/api/verify',{challengeId,code:data.get('code')});authToken=result.token;localStorage.setItem('my-time-token',authToken);authStage='login';syncSoon();}
    else if(authStage==='reset-request'){const result=await authRequest('/api/reset/request',{email:data.get('email')});challengeId=result.challengeId;authStage='reset-confirm';toast('如果邮箱匹配，验证码已发送');}
    else {await authRequest('/api/reset/confirm',{challengeId,code:data.get('code'),password:data.get('password')});authToken=null;localStorage.removeItem('my-time-token');authStage='login';resetCode='';history.replaceState(null,'',location.pathname+location.search);toast('密码已更新');}
    render();
  }catch(error){toast(error.message);}
}
function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('visible'); setTimeout(() => el.classList.remove('visible'), 3000); }
function openDialog(kind, id, heading, fields) {
  document.querySelector('#dialog-title').textContent = heading;
  document.querySelector('#dialog-fields').innerHTML = fields;
  const form = document.querySelector('#dialog-form'); form.dataset.kind = kind; form.dataset.id = id ?? '';
  dialog.showModal();
}
document.querySelector('#dialog-cancel').addEventListener('click', () => dialog.close());
function periodKey(day, kind) {
  if (kind === 'day') return day;
  if (kind === 'month') return day.slice(0,7);
  if (kind === 'year') return day.slice(0,4);
  const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - (d.getDay()+6)%7); return localDay(d.getTime());
}
function inPeriod(day, key, kind) {
  if (kind === 'day') return day === key;
  if (kind === 'week') return day >= key && day < localDay(new Date(`${key}T12:00:00`).getTime() + 7*86_400_000);
  return day.startsWith(key);
}
function totalsFor(key, kind) {
  const conflicts = findConflicts(state.entries);
  const totals = {};
  for (const entry of state.entries) {
    if (entry.secondary || conflicts.has(entry.id)) continue;
    for (const [day, ms] of Object.entries(splitEntryByDay(entry))) {
      if (inPeriod(day, key, kind)) totals[entry.activityId] = (totals[entry.activityId] ?? 0) + ms;
    }
  }
  return totals;
}
function totalMs(totals) { return Object.values(totals).reduce((a,b) => a+b, 0); }
function periodDays(key, kind) {
  if (kind === 'day') return 1;
  if (kind === 'week') return 7;
  if (kind === 'month') return new Date(+key.slice(0,4), +key.slice(5,7), 0).getDate();
  return (new Date(+key, 1, 29).getMonth() === 1 ? 366 : 365);
}
function title(text, sub='') { return `<header class="page-head"><div><p class="eyebrow">我的时间</p><h1>${text}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div></header>`; }
const aiKindName = { day:'日', week:'周', month:'月', year:'年' };
function renderAiPanel() {
  const analyses = [...(state.aiAnalyses ?? [])].sort((a,b) => b.createdAt - a.createdAt);
  return `<section class="panel ai-panel" style="margin-top:22px"><div class="row-between"><h2>DeepSeek AI 辅助</h2><span class="pill">按需分析</span></div>
    <p class="muted small">选择要分析的周期，可添加多个。点击生成时，所选周期的时间统计、备注和复盘文字会发送给 DeepSeek。结果由你决定是否保存。</p>
    <div class="form-row"><div class="field"><label for="ai-kind">周期</label><select id="ai-kind">${Object.entries(aiKindName).map(([kind,label])=>`<option value="${kind}" ${kind===(view==='reviews'?reviewKind:period)?'selected':''}>${label}</option>`).join('')}</select></div><div class="field"><label for="ai-date">该周期内的日期</label><input id="ai-date" type="date" value="${selectedDate}"></div></div>
    <div class="actions"><button class="secondary" type="button" data-action="ai-add-period">添加周期</button></div>
    <div class="ai-periods" aria-label="已选分析周期">${aiSelections.length?aiSelections.map((item,index)=>`<span class="ai-chip">${aiKindName[item.kind]} · ${esc(item.key)} <button type="button" class="quiet" data-action="ai-remove-period" data-index="${index}" aria-label="移除 ${aiKindName[item.kind]} ${esc(item.key)}">×</button></span>`).join(''):'<p class="muted small">尚未添加周期</p>'}</div>
    <form id="ai-form" class="stack"><div class="field"><label for="ai-question">想问 AI 什么？（可选）</label><textarea id="ai-question" name="question" maxlength="1000" placeholder="例如：比较上周与本周的学习时间，并点评我的周复盘">${esc(aiQuestion)}</textarea></div><button class="primary" ${aiBusy||!aiSelections.length?'disabled':''}>${aiBusy?'正在生成…':'生成分析'}</button></form>
    ${aiPreview?`<div class="ai-result"><h3>本次结果 · 尚未保存</h3><p class="ai-answer">${esc(aiPreview.answer)}</p><div class="actions"><button class="secondary" data-action="ai-save">保存这次分析</button><button class="quiet" data-action="ai-discard">不保存</button></div></div>`:''}
    <div class="ai-saved"><h3>已保存的分析</h3>${analyses.length?`<ul class="list">${analyses.map((item)=>`<li><div class="row-between"><strong>${esc(item.periods.map((p)=>`${aiKindName[p.kind]??p.kind} ${p.key}`).join('、'))}</strong><button class="danger" data-action="ai-delete" data-id="${esc(item.id)}">删除</button></div><p class="muted small">${esc(formatDateTime(item.createdAt))}${item.question?` · ${esc(item.question)}`:''}</p><p class="ai-answer">${esc(item.answer)}</p></li>`).join('')}</ul>`:'<p class="muted small">还没有保存的分析。</p>'}</div>
  </section>`;
}
function render() {
  document.querySelectorAll('[data-view]').forEach((el) => el.classList.toggle('active', el.dataset.view === view));
  main.innerHTML = API_BASE && (!authToken || authStage==='reset-confirm') ? renderAuth() : view === 'today' ? renderToday() : view === 'stats' ? renderStats() : view === 'reviews' ? renderReviews() : renderSettings();
  tick(); applyTheme();
}
function renderAuth() {
  const headings={login:'登录我的时间',verify:'输入邮箱验证码','reset-request':'找回密码','reset-confirm':'设置新密码',setup:'首次创建账号'};
  const fields={
    login:'<div class="field"><label for="auth-email">邮箱</label><input id="auth-email" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="auth-password">密码</label><input id="auth-password" name="password" type="password" autocomplete="current-password" required></div>',
    verify:'<div class="field"><label for="auth-code">邮件中的 6 位验证码</label><input id="auth-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></div>',
    'reset-request':'<div class="field"><label for="auth-email">账号邮箱</label><input id="auth-email" name="email" type="email" required></div>',
    'reset-confirm':`<div class="field"><label for="auth-code">邮件中的 6 位验证码</label><input id="auth-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${resetCode}" required></div><div class="field"><label for="auth-password">新密码（至少 12 个字符）</label><input id="auth-password" name="password" type="password" minlength="12" required></div>`,
    setup:'<div class="field"><label for="setup-token">首次设置密钥</label><input id="setup-token" name="setupToken" type="password" required></div><div class="field"><label for="auth-email">你的邮箱</label><input id="auth-email" name="email" type="email" required></div><div class="field"><label for="auth-password">设置密码（至少 12 个字符）</label><input id="auth-password" name="password" type="password" minlength="12" required></div>'
  };
  const button={login:'登录并获取验证码',verify:'完成登录','reset-request':'发送验证码','reset-confirm':'重置密码',setup:'创建唯一账号'};
  return `${title(headings[authStage],'你的时间记录只属于你。')}<section class="panel" style="max-width:440px"><form id="auth-form" class="stack">${fields[authStage]}<button class="primary">${button[authStage]}</button></form><div class="row" style="margin-top:14px"><button class="quiet" data-action="auth-alternate">${authStage==='login'?'忘记密码':'返回登录'}</button>${authStage==='login'?'<button class="quiet" data-action="auth-setup">首次设置</button>':''}</div></section>`;
}
function renderToday() {
  const primary = state.timers.find((t) => !t.secondary);
  const pendingIds = new Set(readSyncMeta().pending.filter((item) => item.collection === 'entries').map((item) => item.id));
  const categories = activeCategories();
  const first = categories.find((c) => activeActivities(c.id).length) ?? categories[0];
  const activities = activeActivities(first?.id);
  const dayEntries = state.entries.filter((entry) => Object.hasOwn(splitEntryByDay(entry), selectedDate));
  const conflicts = findConflicts(state.entries);
  const totals = totalsFor(selectedDate, 'day');
  const dailyGoals=activeGoals(selectedDate,'day');
  const progress=dailyGoals.map((g)=>{const actual=Math.round(goalActual(g,selectedDate)/60_000);const target=g.mode==='max'?g.max:g.min;const name=g.scope==='category'?state.categories.find((c)=>c.id===g.scopeId)?.name:activityName(g.scopeId);return `<div style="margin:12px 0"><div class="row-between small"><strong>${esc(name)}</strong><span>${actual} / ${target} 分钟</span></div><div class="bar"><span style="width:${target?Math.min(100,actual/target*100):100}%"></span></div></div>`;}).join('');
  return `${title('今天', '先做事，再回头看时间去了哪里。')}
    <section class="panel timer-panel"><p class="eyebrow">${primary ? '正在进行' : '准备开始'}</p>
      <h2>${primary ? esc(activityName(primary.activityId)) : '选择正在做的事'}</h2>
      <div class="timer-readout" id="timer-clock">00:00:00</div>
      ${primary ? `<div class="actions"><button class="primary" data-action="stop" data-id="${primary.id}">结束计时</button><button class="secondary" data-action="${primary.activeSince === null ? 'resume' : 'pause'}" data-id="${primary.id}">${primary.activeSince === null ? '继续' : '暂停'}</button><button class="quiet" data-action="switch">切换事项</button><button class="quiet" data-action="secondary-start">开始辅助计时</button></div>` : `<div class="form-row"><div class="field"><label for="category-select">分类</label><select id="category-select">${categories.map((c)=>`<option value="${c.id}" ${c.id===first?.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div class="field"><label for="activity-select">具体事项</label><select id="activity-select">${activities.map((a)=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div></div><div class="actions"><button class="primary" data-action="start" ${!activities.length?'disabled':''}>开始计时</button><button class="quiet" data-view="settings">管理事项</button></div>`}
      ${state.timers.filter((t)=>t.secondary).length ? `<p class="muted small">辅助计时：${state.timers.filter((t)=>t.secondary).map((t)=>`<span>${esc(activityName(t.activityId))} <button class="quiet" data-action="stop" data-id="${t.id}">结束辅助计时</button></span>`).join('')}</p>` : ''}
      <p class="timer-sub small">锁屏或关闭页面后，计时仍按实际时间继续。</p>
    </section>
    <div class="grid" style="margin-top:22px"><section class="panel"><div class="row-between"><h2>今日概览</h2><span class="pill">${minutes(totalMs(totals))}</span></div><p class="muted">未记录 ${minutes(Math.max(0,86_400_000-totalMs(totals)))}</p><div class="bar"><span style="width:${Math.min(100,totalMs(totals)/86_400_000*100)}%"></span></div><p class="small muted">已记录时间占全天 ${Math.round(totalMs(totals)/86_400_000*100)}%</p>${dailyGoals.length?`<h3 style="margin-top:22px">今日目标</h3>${progress}`:''}</section><section class="panel"><h2>快速补记</h2><form id="manual-entry" class="stack"><div class="form-row"><div class="field"><label for="manual-activity">事项</label><select id="manual-activity" name="activityId" required>${selectableActivities().map((a)=>`<option value="${a.id}">${esc(activityName(a.id))}</option>`).join('')}</select></div><div class="field"><label for="manual-note">备注（可选）</label><input id="manual-note" name="note"></div></div><div class="form-row"><div class="field"><label for="manual-start">开始</label><input id="manual-start" name="start" type="datetime-local" required></div><div class="field"><label for="manual-end">结束</label><input id="manual-end" name="end" type="datetime-local" required></div></div><button class="secondary" ${!state.activities.length?'disabled':''}>保存补记</button></form></section></div>
    <section class="panel" style="margin-top:22px"><div class="row-between"><h2>时间线</h2><input aria-label="选择日期" id="selected-date" type="date" value="${selectedDate}" style="width:auto"></div>${dayEntries.length ? `<ul class="list">${dayEntries.sort((a,b)=>a.start-b.start).map((e)=>`<li><div class="row-between"><div><span class="list-title">${esc(entryName(e))}</span> ${e.secondary?'<span class="pill">辅助</span>':''} ${conflicts.has(e.id)?'<span class="pill warn">重叠待处理</span>':''} <span class="pill">${!API_BASE?'仅本机':pendingIds.has(e.id)?'待同步':authToken?'已同步':'未登录'}</span><div class="muted small">${formatTime(e.start)}–${formatTime(e.end)} · ${minutes(e.durationMs)}${e.note?` · ${esc(e.note)}`:''}${e.updatedAt&&e.updatedAt!==e.createdAt?` · 更新于 ${formatDateTime(e.updatedAt)}`:''}</div></div><div class="row"><button class="quiet" data-action="edit-entry" data-id="${e.id}">修改</button><button class="danger" data-action="delete-entry" data-id="${e.id}">删除</button></div></div></li>`).join('')}</ul>` : '<p class="empty">这一天还没有记录。</p>'}<h3 style="margin-top:22px">未记录时间段</h3><p class="muted small">${unrecordedIntervals(dayEntries,selectedDate).map((gap)=>`${formatTime(gap.start)}–${formatTime(gap.end)}（${minutes(gap.end-gap.start)}）`).join(' · ')}</p></section>`;
}
function previousKey(key, kind) {
  if (kind === 'year') return String(Number(key) - 1);
  if (kind === 'month') { const d = new Date(`${key}-15T12:00:00`); d.setMonth(d.getMonth()-1); return localDay(d.getTime()).slice(0,7); }
  const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate()-(kind === 'week' ? 7 : 1)); return localDay(d.getTime());
}
function activeGoals(day, cadence) {
  const byScope = new Map();
  for (const goal of state.goals.filter((g) => g.cadence === cadence && g.effectiveFrom <= day && (!g.endedOn || g.endedOn > day) && (!g.onlyOn || g.onlyOn === day))) {
    const key = `${goal.scope}:${goal.scopeId}`;
    const existing = byScope.get(key);
    if (!existing || (goal.onlyOn && !existing.onlyOn) || goal.effectiveFrom >= existing.effectiveFrom) byScope.set(key,goal);
  }
  return [...byScope.values()];
}
function goalActual(goal, day) {
  const totals=totalsFor(periodKey(day,goal.cadence),goal.cadence);
  return goal.scope==='category' ? Object.entries(totals).reduce((sum,[id,ms])=>sum+(state.activities.find((a)=>a.id===id)?.categoryId===goal.scopeId?ms:0),0) : totals[goal.scopeId]??0;
}
function periodBreakdown(key,kind) {
  const categories=new Map(),activities=new Map(),conflicts=findConflicts(state.entries);
  for(const entry of state.entries){
    if(entry.secondary||conflicts.has(entry.id))continue;
    const duration=Object.entries(splitEntryByDay(entry)).filter(([day])=>inPeriod(day,key,kind)).reduce((sum,[,ms])=>sum+ms,0);
    if(!duration)continue;
    const category=entry.categoryName??state.categories.find((c)=>c.id===state.activities.find((a)=>a.id===entry.activityId)?.categoryId)?.name??'已停用';
    categories.set(category,(categories.get(category)??0)+duration);
    const activity=entryName(entry);activities.set(activity,(activities.get(activity)??0)+duration);
  }
  return {categories:[...categories].sort((a,b)=>b[1]-a[1]),activities:[...activities].sort((a,b)=>b[1]-a[1])};
}
function renderStats() {
  const key=periodKey(selectedDate,period), totals=totalsFor(key,period), sum=totalMs(totals);
  const breakdown=periodBreakdown(key,period),sorted=breakdown.categories;
  const previous=previousKey(key,period), previousTotal=totalMs(totalsFor(previous,period));
  const trend=[]; let trendKey=key;
  for(let i=0;i<6;i++){trend.unshift([trendKey,totalMs(totalsFor(trendKey,period))]);trendKey=previousKey(trendKey,period);}
  const trendMax=Math.max(...trend.map(([,ms])=>ms),1);
  const relevantGoals=period==='day'||period==='week'?activeGoals(selectedDate,period):[];
  return `${title('统计与目标','时间分布，以及你想投入时间的方向。')}
    <div class="tabs">${[['day','日'],['week','周'],['month','月'],['year','年']].map(([value,label])=>`<button data-period="${value}" class="${period===value?'active':''}">${label}</button>`).join('')}</div>
    <div class="row" style="margin-bottom:20px"><input id="selected-date" aria-label="选择统计日期" type="date" value="${selectedDate}" style="width:auto"><button class="quiet" data-action="toggle-compare">${showCompare?'隐藏':'显示'}上期对比</button><button class="quiet" data-action="toggle-trend">${showTrend?'隐藏':'显示'}趋势</button></div>
    <div class="grid"><section class="panel"><h2>已记录</h2><div class="stat-number">${minutes(sum)}</div><p class="muted">占已记录时长 100% · 占全部时间 ${Math.round(sum/(periodDays(key,period)*86_400_000)*100)}%</p><p class="small muted">未记录 ${minutes(Math.max(0,periodDays(key,period)*86_400_000-sum))}</p></section>
    <section class="panel"><h2>分类分布</h2>${sorted.length?sorted.map(([name,ms])=>`<div style="margin:14px 0"><div class="row-between"><strong>${esc(name)}</strong><span>${minutes(ms)}</span></div><div class="bar"><span style="width:${sum?ms/sum*100:0}%"></span></div><p class="small muted">已记录占比 ${Math.round(ms/sum*100)}% · 全部时间占比 ${Math.round(ms/(periodDays(key,period)*86_400_000)*100)}%</p></div>`).join(''):'<p class="empty">所选周期暂无记录。</p>'}</section></div>
    <section class="panel" style="margin-top:22px"><h2>具体事项</h2>${breakdown.activities.length?`<ul class="list">${breakdown.activities.map(([name,ms])=>`<li class="row-between"><span>${esc(name)}</span><strong>${minutes(ms)} · ${Math.round(ms/sum*100)}%</strong></li>`).join('')}</ul>`:'<p class="empty">所选周期暂无记录。</p>'}</section>
    ${showCompare?`<section class="panel" style="margin-top:22px"><h2>与上一周期比较</h2><p>本期 ${minutes(sum)} · 上期 ${minutes(previousTotal)}</p><p class="muted">${sum>=previousTotal?'增加':'减少'} ${minutes(Math.abs(sum-previousTotal))}</p></section>`:''}
    ${showTrend?`<section class="panel" style="margin-top:22px"><h2>最近 6 个周期</h2>${trend.map(([label,ms])=>`<div class="row" style="margin:10px 0"><span class="small" style="width:92px">${esc(label)}</span><div class="bar" style="flex:1"><span style="width:${ms/trendMax*100}%"></span></div><span class="small" style="min-width:75px;text-align:right">${minutes(ms)}</span></div>`).join('')}</section>`:''}
    <section class="panel" style="margin-top:22px"><h2>目标与进度</h2>${period==='month'||period==='year'?'<p class="muted">切换到日或周，查看相应目标进度。</p>':relevantGoals.length?`<ul class="list">${relevantGoals.map((g)=>{const actual=Math.round(goalActual(g,selectedDate)/60_000),target=g.mode==='max'?g.max:g.min,good=g.mode==='min'?actual>=target:g.mode==='max'?actual<=target:actual>=g.min&&actual<=g.max;return `<li class="row-between"><div><strong>${esc(g.scope==='category'?state.categories.find((c)=>c.id===g.scopeId)?.name:activityName(g.scopeId))}</strong><div class="small muted">${g.mode==='min'?'至少':g.mode==='max'?'不超过':'理想区间'} ${g.min}${g.mode==='range'?`–${g.max}`:''} 分钟 · 已记录 ${actual} 分钟${g.onlyOn?' · 仅当天':''}</div></div><div class="row"><span class="pill ${good?'':'warn'}">${good?'已达成':'进行中'}</span><button class="quiet" data-action="stop-goal" data-id="${g.id}">停用</button></div></li>`}).join('')}</ul>`:'<p class="empty">所选周期还没有目标。</p>'}
    <form id="goal-form" class="stack"><div class="form-row"><div class="field"><label>对象</label><select name="scopeId" required>${state.categories.filter((c)=>!c.archived).map((c)=>`<option value="category:${c.id}">${esc(c.name)}（分类）</option>`).join('')}${selectableActivities().map((a)=>`<option value="activity:${a.id}">${esc(activityName(a.id))}</option>`).join('')}</select></div><div class="field"><label>周期</label><select name="cadence"><option value="day">每日</option><option value="week">每周</option></select></div></div><div class="form-row"><div class="field"><label>目标类型</label><select name="mode"><option value="min">至少</option><option value="max">不超过</option><option value="range">理想区间</option></select></div><div class="field"><label>分钟数（区间用 60-120）</label><input name="amount" placeholder="例如 60 或 60-120" required></div></div><div class="field"><label>生效范围</label><select name="duration"><option value="fixed">从今天起固定生效</option><option value="one-day">只调整所选日期</option></select></div><button class="secondary">添加目标</button></form></section>${renderAiPanel()}`;
}
const reviewFields = {
  day:[['text','自由记录']],
  week:[['analysis','原因分析'],['insight','经验总结'],['extra','自由补充']],
  month:[['keep','保持'],['improve','改进'],['stop','停止'],['start','开始'],['highlight','本月高光'],['progress','目标进度'],['reflection','收获／感悟']],
  year:[['highlight','年度高光'],['gain','收获'],['regret','遗憾'],['plan','明年计划'],['extra','自由补充']],
};
function currentReview() { const key=periodKey(selectedDate,reviewKind); return state.reviews.find((r)=>r.kind===reviewKind&&r.key===key) ?? {id:uid(),kind:reviewKind,key,fields:{},happyThings:[],requiredFields:[],status:'draft'}; }
function goalMet(goal, actualMinutes) { return goal.mode==='min'?actualMinutes>=goal.min:goal.mode==='max'?actualMinutes<=goal.max:actualMinutes>=goal.min&&actualMinutes<=goal.max; }
function reviewGoalSummary(kind, key) {
  if (kind==='day') return '';
  if (kind==='week') {
    const weekly=activeGoals(key,'week');
    const rows=weekly.map((goal)=>{const actual=Math.round(goalActual(goal,key)/60_000);const label=goal.scope==='category'?state.categories.find((c)=>c.id===goal.scopeId)?.name:activityName(goal.scopeId);return `<p class="row-between small"><span>${esc(label)}：目标 ${goal.min}${goal.mode==='range'?`–${goal.max}`:''} 分钟</span><strong>实际 ${actual} 分钟</strong></p>`;}).join('');
    return `<h3>G · 本周目标 / R · 实际结果</h3>${rows||'<p class="muted small">本周尚未设置周目标。</p>'}`;
  }
  const first=kind==='month'?`${key}-01`:`${key}-01-01`;
  const count=periodDays(key,kind);let completed=0,total=0;
  for(let i=0;i<count;i++){
    const date=new Date(`${first}T12:00:00`);date.setDate(date.getDate()+i);const day=localDay(date.getTime());
    for(const goal of activeGoals(day,'day')){total++;if(goalMet(goal,Math.round(goalActual(goal,day)/60_000)))completed++;}
  }
  return `<h3>目标实现进度</h3><p class="muted small">每日目标累计达成 ${completed} / ${total} 次</p>`;
}
function renderReviews() {
  const review=currentReview(); const key=review.key; const totals=totalsFor(key,reviewKind);
  reviewChartData=reviewDistribution(state,key,reviewKind);
  if(selectedReviewCategory===undefined||selectedReviewCategory!==null&&!reviewChartData.categories.some((item)=>item.name===selectedReviewCategory))selectedReviewCategory=reviewChartData.categories[0]?.name??null;
  return `${title('复盘','把真实的一天，变成下一步的方向。')}<div class="tabs">${[['day','日'],['week','周'],['month','月'],['year','年']].map(([value,label])=>`<button data-review-kind="${value}" class="${reviewKind===value?'active':''}">${label}复盘</button>`).join('')}</div><div class="row" style="margin-bottom:20px"><input id="selected-date" aria-label="选择复盘日期" type="date" value="${selectedDate}" style="width:auto"><span class="pill ${review.status==='pending'?'warn':''}">${review.status==='complete'?'已完成':review.status==='pending'?'待检查':'草稿'}</span></div>${reviewChartsHtml(reviewChartData,selectedReviewCategory)}<div class="grid" style="margin-top:22px"><section class="panel"><h2>本期记录</h2><div class="stat-number">${minutes(totalMs(totals))}</div><p class="muted">${esc(key)} · ${Object.keys(totals).length} 个事项</p>${Object.entries(totals).map(([id,ms])=>`<p class="row-between small"><span>${esc(activityName(id))}</span><strong>${minutes(ms)}</strong></p>`).join('')}${reviewGoalSummary(reviewKind,key)}</section><section class="panel"><h2>${reviewKind==='day'?'今日':'本期'}复盘</h2><form id="review-form" class="stack">${reviewKind==='day'?`<div class="field"><label>10 件幸福感小事（完成时需填满）</label>${Array.from({length:10},(_,i)=>`<input name="happy-${i}" value="${esc(review.happyThings[i]??'')}" placeholder="第 ${i+1} 件小事">`).join('')}</div>`:''}${reviewFields[reviewKind].map(([id,label])=>`<div class="field"><label for="review-${id}">${label}${review.requiredFields.includes(id)?' *':''}</label><textarea id="review-${id}" name="field-${id}">${esc(review.fields[id]??'')}</textarea></div>`).join('')}<div class="actions"><button class="secondary" name="intent" value="save">保存草稿</button><button class="primary" name="intent" value="complete">确认完成</button></div></form></section></div>${renderAiPanel()}`;
}
function showReviewBar(index) {
  const selected=reviewChartData?.categories.find((item)=>item.name===selectedReviewCategory);
  const bars=selected?selected.subcategories:reviewChartData?.allSubcategories??[];
  const item=bars[index];if(!item)return;
  const noteDialog=document.createElement('dialog');noteDialog.className='review-note-dialog';
  noteDialog.innerHTML=`<div class="row-between"><h2>${esc(item.name)}</h2><button type="button" class="quiet" aria-label="关闭备注">关闭</button></div><p class="muted">${esc(item.category)} · ${(item.minutes/60).toFixed(1)} 小时</p><div class="review-note-content">${item.remarks.length?item.remarks.map((note)=>`<p>${esc(note)}</p>`).join(''):'<p>暂无备注</p>'}</div>`;
  noteDialog.querySelector('button').addEventListener('click',()=>noteDialog.close());
  noteDialog.addEventListener('click',(event)=>{if(event.target===noteDialog)noteDialog.close();});
  noteDialog.addEventListener('close',()=>noteDialog.remove(),{once:true});
  document.body.append(noteDialog);noteDialog.showModal();
}
function writeReview(data, intent='save', shouldRender=true) {
  const old=currentReview();const fields={};
  for(const [id] of reviewFields[reviewKind])fields[id]=String(data.get(`field-${id}`)??'');
  const happyThings=reviewKind==='day'?Array.from({length:10},(_,i)=>String(data.get(`happy-${i}`)??'')):[];
  let review=editReview({...old,requiredFields:state.reviewRequired?.[reviewKind]??[]},fields);
  if(old.status==='complete'&&JSON.stringify(old.happyThings)!==JSON.stringify(happyThings))review.status='pending';
  review.happyThings=happyThings;
  if(intent==='complete')review=completeReview(review);
  state.reviews=state.reviews.filter((r)=>r.id!==review.id);
  state.reviews.push(review);
  persist(shouldRender);
}
function renderSettings() {
  return `${title('设置与数据','只保留你真正需要的选项。')}<p class="note">${esc(syncMessage)}${API_BASE&&readSyncMeta().pending.length?` · ${readSyncMeta().pending.length} 项待同步`:''}</p><div class="grid"><section class="panel"><h2>分类与事项</h2><ul class="list">${state.categories.map((c)=>`<li><div class="row-between"><strong>${esc(c.name)} ${c.archived?'<span class="pill">已停用</span>':''}</strong><div class="row"><button class="quiet" data-action="rename-category" data-id="${c.id}">改名</button><button class="quiet" data-action="archive-category" data-id="${c.id}">${c.archived?'启用':'停用'}</button></div></div>${state.activities.filter((a)=>a.categoryId===c.id).map((a)=>`<div class="row-between small" style="padding:8px 0 0 12px"><span>${esc(a.name)} ${a.archived?'（已停用）':''}</span><button class="quiet" data-action="rename-activity" data-id="${a.id}">改名</button><button class="quiet" data-action="archive-activity" data-id="${a.id}">${a.archived?'启用':'停用'}</button></div>`).join('')}</li>`).join('')}</ul><form id="category-form" class="row" style="margin-top:16px"><input name="name" placeholder="新分类名称" aria-label="新分类名称" required style="flex:1"><button class="secondary">添加分类</button></form><form id="activity-form" class="stack" style="margin-top:16px"><div class="form-row"><select name="categoryId" aria-label="所属分类">${activeCategories().map((c)=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><input name="name" placeholder="新事项名称" aria-label="新事项名称" required></div><button class="secondary">添加事项</button></form></section><section class="panel"><h2>偏好与备份</h2>${API_BASE?`<p class="muted small">账号：${esc(localStorage.getItem('my-time-email')??'已登录')}</p>`:''}<p class="muted small">待处理重叠：${findConflicts(state.entries).size} 条</p><div class="stack"><div class="field"><label for="theme">外观</label><select id="theme"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div><div class="field"><label for="long-timer">长时间计时提醒（小时）</label><input id="long-timer" type="number" min="1" max="48" value="${state.longTimerHours??8}"></div><div class="actions"><button class="secondary" data-action="export">下载完整备份</button><label class="quiet" style="display:inline-flex;align-items:center">导入备份<input id="import-file" type="file" accept="application/json,.json" hidden></label></div><p class="muted small">导入只添加缺少的记录，不覆盖现有记录。</p>${API_BASE&&authToken?'<button class="quiet" data-action="logout">退出登录</button>':''}</div></section></div>
  <section class="panel" style="margin-top:22px"><h2>导入旧时间记录</h2><p class="muted small">先下载 Excel 模板，按北京时间填写开始和结束时间。也可以上传相同列名的 UTF-8 CSV。文件只在当前浏览器解析，确认后才加入记录。</p><div class="actions"><a class="secondary" href="./old-records-template.xlsx" download="旧时间记录导入模板.xlsx">下载 Excel 模板</a><label class="quiet" style="display:inline-flex;align-items:center">上传填写好的模板<input id="legacy-import-file" type="file" accept=".xlsx,.csv" hidden></label></div>
  ${legacyImportPreview?`<div class="import-preview"><h3>导入预览</h3><p class="small">可导入 ${legacyImportPreview.valid.length} 条 · 重复跳过 ${legacyImportPreview.duplicates.length} 条 · 重叠待检查 ${legacyImportPreview.overlaps.length} 条 · 错误 ${legacyImportPreview.errors.length} 条</p><p class="muted small">将新建 ${legacyImportPreview.newCategories.length} 个分类、${legacyImportPreview.newActivities.length} 个具体事项。</p>${legacyImportPreview.errors.length?`<ul class="list">${legacyImportPreview.errors.map((item)=>`<li class="small warn-text">第 ${item.row} 行：${esc(item.message)}</li>`).join('')}</ul>`:''}${legacyImportPreview.overlaps.length?`<p class="muted small">重叠行：${legacyImportPreview.overlaps.map((item)=>item.row).join('、')}。导入后请在时间线检查。</p>`:''}<div class="actions"><button class="primary" data-action="legacy-import-confirm" ${legacyImportPreview.errors.length||!legacyImportPreview.valid.length?'disabled':''}>确认导入</button><button class="quiet" data-action="legacy-import-cancel">取消</button></div></div>`:''}</section>
  <section class="panel" style="margin-top:22px"><h2>每月邮件备份</h2><p class="muted small">月份结束且月复盘已完成后，服务器每天北京时间 09:00 检查并发至账号邮箱。邮件附 HTML、PDF 月报和仅含该月数据的 JSON 恢复文件。</p>${monthlyBackupStatus?.error?`<p class="warn-text small">状态读取失败：${esc(monthlyBackupStatus.error)}</p>`:monthlyBackupStatus?.months?.length?`<ul class="list">${monthlyBackupStatus.months.map((item)=>`<li class="row-between"><span>${esc(item.month)} · ${item.status==='sent'?'已发送':'待重试'}${item.error?` · ${esc(item.error)}`:''}</span>${item.sent_at?`<span class="muted small">${esc(formatDateTime(item.sent_at))}</span>`:''}</li>`).join('')}</ul>`:'<p class="muted small">尚无发送记录。未完成月复盘时会继续等待。</p>'}</section>
  <section class="panel" style="margin-top:22px"><h2>复盘必填栏目</h2><p class="muted small">日复盘固定为写满 10 件小事；其他周期由你选择。</p>${[['week','周'],['month','月'],['year','年']].map(([kind,label])=>`<div style="margin-top:16px"><h3>${label}复盘</h3><div class="row">${reviewFields[kind].map(([id,text])=>`<label class="row small"><input type="checkbox" data-required-kind="${kind}" value="${id}" ${state.reviewRequired?.[kind]?.includes(id)?'checked':''} style="width:auto;min-height:0">${text}</label>`).join('')}</div></div>`).join('')}</section>`;
}
function tick() {
  const timer=state.timers.find((t)=>!t.secondary); const clock=document.querySelector('#timer-clock'); if (!clock) return;
  const ms=timer ? timer.segments.reduce((n,s)=>n+s.end-s.start,0)+(timer.activeSince===null?0:Date.now()-timer.activeSince) : 0;
  const seconds=Math.floor(ms/1000); clock.textContent=`${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor(seconds%3600/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  if (timer && ms > (state.longTimerHours??8)*3_600_000 && !timer.alerted) { timer.alerted=true; saveState(state); toast('这段计时已持续较久，请检查是否忘记结束。'); }
}
document.addEventListener('click',(event)=>{
  const nav=event.target.closest('[data-view]'); if(nav){view=nav.dataset.view;render();if(view==='settings')loadMonthlyBackupStatus();main.focus();return;}
  const periodButton=event.target.closest('[data-period]'); if(periodButton){period=periodButton.dataset.period;render();return;}
  const reviewButton=event.target.closest('[data-review-kind]'); if(reviewButton){reviewKind=reviewButton.dataset.reviewKind;selectedReviewCategory=undefined;render();return;}
  const button=event.target.closest('[data-action]'); if(!button)return;
  const {action,id}=button.dataset;
  try {
    if(action==='review-category'){selectedReviewCategory=button.dataset.name;render();return;}
    if(action==='review-all'){selectedReviewCategory=null;render();return;}
    if(action==='review-bar'){showReviewBar(Number(button.dataset.barIndex));return;}
    if(action==='auth-alternate'){authStage=authStage==='login'?'reset-request':'login';render();return;}
    if(action==='auth-setup'){authStage='setup';render();return;}
    if(action==='legacy-import-cancel'){legacyImportRows=null;legacyImportPreview=null;render();return;}
    if(action==='legacy-import-confirm'){
      if(!legacyImportRows)return;
      const fresh=previewImport(state,legacyImportRows);
      if(JSON.stringify(fresh)!==JSON.stringify(legacyImportPreview)){legacyImportPreview=fresh;render();toast('数据已变化，请检查更新后的预览');return;}
      state=applyImport(state,fresh);legacyImportRows=null;legacyImportPreview=null;persist();toast('旧记录已导入，联网后自动同步');return;
    }
    if(action==='ai-add-period'){
      const kind=document.querySelector('#ai-kind').value, day=document.querySelector('#ai-date').value;
      const selection={kind,key:periodKey(day,kind)};
      if(aiSelections.some((item)=>item.kind===kind&&item.key===selection.key))throw Error('这个周期已添加');
      if(aiSelections.length>=8)throw Error('最多选择 8 个周期');
      aiSelections.push(selection);aiPreview=null;render();return;
    }
    if(action==='ai-remove-period'){aiSelections.splice(Number(button.dataset.index),1);aiPreview=null;render();return;}
    if(action==='ai-save'){if(!aiPreview)return;state=saveAiAnalysis(state,aiPreview.periods,aiPreview.question,aiPreview.answer);aiPreview=null;persist();toast('分析已保存并等待同步');return;}
    if(action==='ai-discard'){aiPreview=null;render();return;}
    if(action==='ai-delete'){state.aiAnalyses=state.aiAnalyses.filter((item)=>item.id!==id);persist();toast('已删除分析');return;}
    if(action==='logout'){fetch(`${API_BASE}/api/logout`,{method:'POST',headers:{Authorization:`Bearer ${authToken}`}}).catch(()=>{});localStorage.removeItem('my-time-token');authToken=null;render();return;}
    if(action==='start'){const activityId=document.querySelector('#activity-select').value;state=startTimer(state,activityId);}
    if(action==='pause')state=pauseTimer(state,id);
    if(action==='resume')state=resumeTimer(state,id);
    if(action==='secondary-start'){openDialog('secondary-start','', '开始辅助计时',`<div class="field"><label for="dialog-activity">辅助事项</label><select id="dialog-activity" name="activityId">${selectableActivities().map((a)=>`<option value="${a.id}">${esc(activityName(a.id))}</option>`).join('')}</select></div>`);return;}
    if(action==='stop'){openDialog('stop',id,'结束计时','<div class="field"><label for="dialog-note">备注（可选）</label><input id="dialog-note" name="note"></div>');return;}
    if(action==='switch'){openDialog('switch','', '切换事项',`<div class="field"><label for="dialog-activity">下一件事</label><select id="dialog-activity" name="activityId">${selectableActivities().map((a)=>`<option value="${a.id}">${esc(activityName(a.id))}</option>`).join('')}</select></div>`);return;}
    if(action==='delete-entry'){openDialog('delete-entry',id,'删除记录','<p class="muted">这条记录会从时间线和统计中移除。</p>');return;}
    if(action==='stop-goal'){const goal=state.goals.find((g)=>g.id===id);goal.endedOn=localDay(Date.now());persist();return;}
    if(action==='edit-entry'){const entry=state.entries.find((e)=>e.id===id);const dateValue=(ms)=>new Date(ms+entry.offsetMinutes*60_000).toISOString().slice(0,16);openDialog('edit-entry',id,'修改记录',`<div class="field"><label for="dialog-start">开始时间</label><input id="dialog-start" name="start" type="datetime-local" value="${dateValue(entry.start)}" required></div><div class="field"><label for="dialog-end">结束时间</label><input id="dialog-end" name="end" type="datetime-local" value="${dateValue(entry.end)}" required></div><div class="field"><label for="dialog-note">备注</label><input id="dialog-note" name="note" value="${esc(entry.note??'')}"></div>`);return;}
    if(action==='archive-category'){const c=state.categories.find((x)=>x.id===id);c.archived=!c.archived;}
    if(action==='rename-category'){const c=state.categories.find((x)=>x.id===id);openDialog('rename-category',id,'修改分类名称',`<div class="field"><label for="dialog-name">名称</label><input id="dialog-name" name="name" value="${esc(c.name)}" required></div>`);return;}
    if(action==='rename-activity'){const a=state.activities.find((x)=>x.id===id);openDialog('rename-activity',id,'修改事项名称',`<div class="field"><label for="dialog-name">名称</label><input id="dialog-name" name="name" value="${esc(a.name)}" required></div>`);return;}
    if(action==='archive-activity'){const a=state.activities.find((x)=>x.id===id);a.archived=!a.archived;}
    if(action==='toggle-compare'){showCompare=!showCompare;}
    if(action==='toggle-trend'){showTrend=!showTrend;}
    if(action==='export'){const blob=new Blob([backupText(state)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`我的时间-备份-${localDay(Date.now())}.json`;link.click();URL.revokeObjectURL(url);toast('备份已下载');return;}
    persist();
  } catch(error){toast(error.message);}
});
document.addEventListener('keydown',(event)=>{
  if((event.key==='Enter'||event.key===' ')&&event.target.matches?.('svg [data-action="review-category"]')){event.preventDefault();event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
});
function markDayReview(day){state.reviews=markReviewsPending(state.reviews,[day]);}
document.addEventListener('change',async(event)=>{
  if(event.target.closest('#review-form'))saveDraftNow();
  if(event.target.id==='category-select'){const items=activeActivities(event.target.value);document.querySelector('#activity-select').innerHTML=items.map((a)=>`<option value="${a.id}">${esc(a.name)}</option>`).join('');document.querySelector('[data-action="start"]').disabled=!items.length;}
  if(event.target.id==='selected-date'){selectedDate=event.target.value;selectedReviewCategory=undefined;render();}
  if(event.target.id==='theme'){localStorage.setItem('my-time-theme',event.target.value);applyTheme();}
  if(event.target.id==='long-timer'){state.longTimerHours=+event.target.value;persist();}
  if(event.target.dataset.requiredKind){const kind=event.target.dataset.requiredKind;state.reviewRequired??={};const values=new Set(state.reviewRequired[kind]??[]);event.target.checked?values.add(event.target.value):values.delete(event.target.value);state.reviewRequired[kind]=[...values];persist();}
  if(event.target.id==='import-file'){try{const incoming=parseBackup(await event.target.files[0].text());pendingImport=mergeBackup(state,incoming);const count=pendingImport.entries.length-state.entries.length;openDialog('import','', '恢复备份',`<p class="muted">将添加 ${count} 条时间记录及备份中缺少的设置。现有数据保持不变。</p>`);}catch(error){toast(error.message);}}
  if(event.target.id==='legacy-import-file'){
    try { const rows=await readImportFile(event.target.files[0]);legacyImportRows=rows;legacyImportPreview=previewImport(state,rows);render(); }
    catch(error){legacyImportRows=null;legacyImportPreview=null;toast(error.message);}
  }
});
function saveDraftNow(){
  if(draftTimer===null)return;
  clearTimeout(draftTimer);draftTimer=null;
  const form=document.querySelector('#review-form');
  if(form)try{writeReview(new FormData(form),'save',false);}catch(error){toast(error.message);}
}
document.addEventListener('input',(event)=>{
  if(event.target.id==='ai-question'){aiQuestion=event.target.value;return;}
  if(!event.target.closest('#review-form'))return;
  if(draftTimer!==null)clearTimeout(draftTimer);
  draftTimer=setTimeout(saveDraftNow,500);
});
document.addEventListener('focusout',(event)=>{if(event.target.closest('#review-form'))saveDraftNow();});
document.addEventListener('submit',(event)=>{
  event.preventDefault();const form=event.target;const data=new FormData(form);
  if(form.id==='review-form'&&draftTimer!==null){clearTimeout(draftTimer);draftTimer=null;}
  if(form.id==='auth-form'){handleAuth(data);return;}
  if(form.id==='ai-form'){
    if(aiBusy)return;
    try {
      saveDraftNow();
      aiQuestion=String(data.get('question')??'');
      const context=buildAiContext(state,aiSelections,aiQuestion);
      if(!API_BASE||!authToken)throw Error('请先登录并连接在线服务');
      aiBusy=true;aiPreview=null;render();
      fetch(`${API_BASE}/api/ai/analyze`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${authToken}`},body:JSON.stringify(context)})
        .then(async(response)=>{const result=await response.json();if(!response.ok)throw Error(result.error??'AI 分析失败');aiPreview={...context,answer:result.answer};})
        .catch((error)=>toast(error.message))
        .finally(()=>{aiBusy=false;render();});
    } catch(error){toast(error.message);}
    return;
  }
  try{
    if(form.id==='dialog-form'){
      const {kind,id}=form.dataset;
      if(kind==='stop')state=stopTimer(state,id,Date.now(),String(data.get('note')??''));
      if(kind==='switch')state=switchTimer(state,String(data.get('activityId')));
      if(kind==='secondary-start')state=startTimer(state,String(data.get('activityId')),Date.now(),true);
      if(kind==='delete-entry'){const entry=state.entries.find((e)=>e.id===id);markDayReview(localDay(entry.start));state.entries=state.entries.filter((e)=>e.id!==id);}
      if(kind==='edit-entry'){
        const entry=state.entries.find((e)=>e.id===id), oldDay=localDay(entry.start);
        const start=new Date(String(data.get('start'))).getTime(),end=new Date(String(data.get('end'))).getTime();
        if(!(end>start))throw Error('结束时间必须晚于开始时间');
        Object.assign(entry,{start,end,segments:[{start,end}],durationMs:end-start,note:String(data.get('note')??''),offsetMinutes:-new Date(start).getTimezoneOffset(),updatedAt:Date.now()});
        markDayReview(oldDay);markDayReview(localDay(start));
      }
      if(kind==='rename-category'){const category=state.categories.find((c)=>c.id===id);category.name=String(data.get('name')).trim();}
      if(kind==='rename-activity'){const activity=state.activities.find((a)=>a.id===id);activity.name=String(data.get('name')).trim();}
      if(kind==='import'){state=pendingImport;pendingImport=null;}
      dialog.close();persist();toast('已保存');return;
    }
    if(form.id==='category-form'){state.categories.push({id:uid(),name:String(data.get('name')).trim(),archived:false});}
    if(form.id==='activity-form'){state.activities.push({id:uid(),categoryId:String(data.get('categoryId')),name:String(data.get('name')).trim(),archived:false});}
    if(form.id==='manual-entry'){const start=new Date(String(data.get('start'))).getTime(),end=new Date(String(data.get('end'))).getTime();if(!(end>start))throw Error('结束时间必须晚于开始时间');const now=Date.now();state.entries.push({id:uid(),activityId:String(data.get('activityId')),categoryName:state.categories.find((c)=>c.id===state.activities.find((a)=>a.id===String(data.get('activityId')))?.categoryId)?.name,activityName:state.activities.find((a)=>a.id===String(data.get('activityId')))?.name,start,end,segments:[{start,end}],durationMs:end-start,offsetMinutes:-new Date(start).getTimezoneOffset(),secondary:false,note:String(data.get('note')??''),createdAt:now,updatedAt:now});markDayReview(localDay(start));}
    if(form.id==='goal-form'){const [scope,scopeId]=String(data.get('scopeId')).split(':');const amount=String(data.get('amount')).split('-').map(Number),mode=String(data.get('mode'));if(amount.some((n)=>!Number.isFinite(n)||n<0)||mode==='range'&&(amount.length!==2||amount[1]<amount[0]))throw Error('请输入有效分钟数');const oneDay=data.get('duration')==='one-day';state.goals.push({id:uid(),scope,scopeId,cadence:String(data.get('cadence')),mode,min:amount[0],max:amount[1]??amount[0],effectiveFrom:oneDay?selectedDate:localDay(Date.now()),...(oneDay?{onlyOn:selectedDate}:{})});}
    if(form.id==='review-form'){writeReview(data,event.submitter?.value??'save');toast('已保存');return;}
    persist();toast('已保存');
  }catch(error){toast(error.message);}
});
function applyTheme(){const theme=localStorage.getItem('my-time-theme')??'system';document.documentElement.dataset.theme=theme==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):theme;const field=document.querySelector('#theme');if(field)field.value=theme;}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyTheme);
applyTheme();render();setInterval(tick,1000);
window.addEventListener('online',syncSoon);
if(API_BASE&&authToken)syncSoon();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
