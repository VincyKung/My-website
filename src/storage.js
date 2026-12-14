const KEY = 'my-time-v1';
const COLLECTIONS = ['categories', 'activities', 'entries', 'goals', 'reviews', 'aiAnalyses'];

export function initialState() {
  return {
    categories: [
      { id: 'work', name: '工作', archived: false },
      { id: 'study', name: '学习', archived: false },
      { id: 'life', name: '生活', archived: false },
    ],
    activities: [], entries: [], goals: [], reviews: [], aiAnalyses: [], timers: [],
  };
}

export function parseBackup(json) {
  let data;
  try { data = JSON.parse(json); } catch { throw new Error('备份文件不是有效的 JSON'); }
  if (!data || COLLECTIONS.filter((key) => key !== 'aiAnalyses').some((key) => !Array.isArray(data[key]))) throw new Error('备份文件格式不正确');
  if (data.aiAnalyses === undefined) data.aiAnalyses = [];
  if (!Array.isArray(data.aiAnalyses)) throw new Error('备份文件格式不正确');
  const validId=(value)=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
  const validTime=(value)=>typeof value==='number'&&Number.isFinite(value);
  for(const key of COLLECTIONS)for(const item of data[key]){
    if(!item||!validId(item.id))throw new Error('备份文件包含无效 ID');
    if(key==='categories'&&typeof item.name!=='string')throw new Error('备份文件分类格式不正确');
    if(key==='activities'&&(!validId(item.categoryId)||typeof item.name!=='string'))throw new Error('备份文件事项格式不正确');
    if(key==='entries'&&(!validId(item.activityId)||!validTime(item.start)||!validTime(item.end)||!Array.isArray(item.segments)||item.segments.some((s)=>!s||!validTime(s.start)||!validTime(s.end)||s.end<s.start)))throw new Error('备份文件时间记录格式不正确');
    if(key==='goals'&&(!validId(item.scopeId)||!['day','week'].includes(item.cadence)||!['min','max','range'].includes(item.mode)||!Number.isFinite(item.min)||!Number.isFinite(item.max)))throw new Error('备份文件目标格式不正确');
    if(key==='reviews'&&(!['day','week','month','year'].includes(item.kind)||typeof item.key!=='string'||!item.fields||typeof item.fields!=='object'||!Array.isArray(item.happyThings)))throw new Error('备份文件复盘格式不正确');
    if(key==='aiAnalyses'&&(!Array.isArray(item.periods)||typeof item.answer!=='string'||!validTime(item.createdAt)))throw new Error('备份文件 AI 分析格式不正确');
  }
  if(data.longTimerHours!==undefined&&(!Number.isInteger(data.longTimerHours)||data.longTimerHours<1||data.longTimerHours>48))throw new Error('备份文件提醒设置不正确');
  if(data.reviewRequired!==undefined&&(!data.reviewRequired||typeof data.reviewRequired!=='object'||Object.values(data.reviewRequired).some((fields)=>!Array.isArray(fields)||fields.some((field)=>typeof field!=='string'))))throw new Error('备份文件复盘设置不正确');
  return data;
}

export function mergeBackup(current, backup) {
  const merged = { ...current };
  for (const key of COLLECTIONS) {
    const ids = new Set((current[key] ?? []).map((item) => item.id));
    merged[key] = [...(current[key] ?? []), ...(backup[key] ?? []).filter((item) => !ids.has(item.id))];
  }
  for (const key of ['longTimerHours', 'reviewRequired']) {
    if (merged[key] === undefined && backup[key] !== undefined) merged[key] = backup[key];
  }
  return merged;
}

export function loadState() {
  try {
    const saved = localStorage.getItem(KEY);
    return saved ? { ...initialState(), ...parseBackup(saved) } : initialState();
  } catch {
    return initialState();
  }
}

export function saveState(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function backupText(state) {
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2);
}
