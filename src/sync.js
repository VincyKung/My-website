const COLLECTIONS = ['categories', 'activities', 'entries', 'goals', 'reviews', 'aiAnalyses'];

export function collectChanges(before, after) {
  const changes = [];
  for (const collection of COLLECTIONS) {
    const oldItems = new Map((before[collection] ?? []).map((item) => [item.id, item]));
    const newItems = new Map((after[collection] ?? []).map((item) => [item.id, item]));
    for (const [id, oldValue] of oldItems) {
      if (!newItems.has(id)) changes.push({ opId: crypto.randomUUID(), collection, id, value: null });
      else if (JSON.stringify(oldValue) !== JSON.stringify(newItems.get(id))) changes.push({ opId: crypto.randomUUID(), collection, id, value: newItems.get(id) });
    }
    for (const [id, value] of newItems) {
      if (!oldItems.has(id)) changes.push({ opId: crypto.randomUUID(), collection, id, value });
    }
  }
  const settings=(state)=>({id:'preferences',longTimerHours:state.longTimerHours,reviewRequired:state.reviewRequired});
  if(JSON.stringify(settings(before))!==JSON.stringify(settings(after)))changes.push({opId:crypto.randomUUID(),collection:'settings',id:'preferences',value:settings(after)});
  return changes;
}

export function applyChanges(state, changes) {
  const next = { ...state };
  for (const change of changes) {
    if(change.collection==='settings'){
      if(change.value){next.longTimerHours=change.value.longTimerHours;next.reviewRequired=change.value.reviewRequired;}
      continue;
    }
    if (!COLLECTIONS.includes(change.collection)) continue;
    const items = [...(next[change.collection] ?? [])].filter((item) => item.id !== change.id);
    if (change.value !== null) items.push(change.value);
    next[change.collection] = items;
  }
  return next;
}

export function readSyncMeta() {
  try { return JSON.parse(localStorage.getItem('my-time-sync') ?? '{"cursor":0,"pending":[]}'); }
  catch { return { cursor: 0, pending: [] }; }
}

export function saveSyncMeta(meta) { localStorage.setItem('my-time-sync', JSON.stringify(meta)); }

export function enqueueChanges(changes) {
  if (!changes.length) return;
  const meta = readSyncMeta(); meta.pending.push(...changes); saveSyncMeta(meta);
}

export function batchChanges(changes, size = 40) {
  const batches = [];
  for (let index = 0; index < changes.length; index += size) batches.push(changes.slice(index, index + size));
  return batches;
}

export async function flushSync(apiBase, token) {
  if (!apiBase || !token || !navigator.onLine) return { changes: [], synced: false };
  const initialPending = readSyncMeta().pending;
  const received = [];
  let sentCount = 0;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const meta = readSyncMeta();
    const batch = initialPending.slice(sentCount, sentCount + 40);
    const response = await fetch(`${apiBase}/api/sync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ since: meta.cursor, changes: batch }),
    });
    if (!response.ok) throw new Error(response.status === 401 ? '登录已过期' : '同步失败');
    const result = await response.json();
    const sent = new Set(batch.map((item) => item.opId));
    received.push(...result.changes);
    sentCount += batch.length;
    const latest = readSyncMeta();
    latest.cursor = result.cursor;
    latest.pending = latest.pending.filter((item) => !sent.has(item.opId));
    saveSyncMeta(latest);
    if (sentCount >= initialPending.length && result.changes.length < 500) return { changes: received, synced: true };
  }
  throw new Error('同步记录过多，请稍后重试');
}
