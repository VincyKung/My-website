import { findConflicts, splitEntryByDay } from './model.js';

const KINDS = new Set(['day', 'week', 'month', 'year']);
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export function validatePeriods(periods) {
  if (!Array.isArray(periods) || periods.length < 1 || periods.length > 8) throw new Error('请选择 1 至 8 个分析周期');
  const seen = new Set();
  for (const period of periods) {
    if (!period || !KINDS.has(period.kind) || typeof period.key !== 'string') throw new Error('分析周期无效');
    const valid = period.kind === 'year' ? /^\d{4}$/.test(period.key) : period.kind === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/.test(period.key) : validDate(period.key);
    if (!valid || period.kind === 'week' && new Date(`${period.key}T12:00:00Z`).getUTCDay() !== 1) throw new Error('分析周期无效');
    const id = `${period.kind}:${period.key}`;
    if (seen.has(id)) throw new Error('分析周期重复');
    seen.add(id);
  }
}

function inPeriod(day, { kind, key }) {
  if (kind === 'day') return day === key;
  if (kind === 'week') return day >= key && day < new Date(Date.parse(`${key}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  return day.startsWith(key);
}

function reviewInPeriod(review, period) {
  if (review.kind === period.kind && review.key === period.key) return true;
  if (review.kind === 'day') return inPeriod(review.key, period);
  if (review.kind === 'week') {
    if (!inPeriod(review.key, period)) return false;
    const lastDay = new Date(Date.parse(`${review.key}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
    return inPeriod(lastDay, period);
  }
  if (review.kind === 'month') return period.kind === 'year' && review.key.startsWith(period.key);
  return false;
}

export function buildAiContext(state, periods, question = '') {
  validatePeriods(periods);
  if (typeof question !== 'string' || question.length > 1000) throw new Error('问题最多 1000 字');
  const conflicts = findConflicts(state.entries ?? []);
  const result = { question: question.trim(), periods: periods.map((period) => {
    const buckets = new Map(), activities = new Map(), activityMinutes = new Map(), categoryMinutes = new Map(), notes = [];
    for (const entry of state.entries ?? []) {
      if (entry.secondary || conflicts.has(entry.id)) continue;
      for (const [day, ms] of Object.entries(splitEntryByDay(entry))) {
        if (!inPeriod(day, period)) continue;
        const bucket = period.kind === 'year' ? day.slice(0, 7) : day;
        buckets.set(bucket, (buckets.get(bucket) ?? 0) + ms);
        const activity = `${entry.categoryName ?? state.categories?.find((item) => item.id === state.activities?.find((item) => item.id === entry.activityId)?.categoryId)?.name ?? '未分类'} · ${entry.activityName ?? state.activities?.find((item) => item.id === entry.activityId)?.name ?? '已删除事项'}`;
        activities.set(activity, (activities.get(activity) ?? 0) + ms);
        activityMinutes.set(entry.activityId, (activityMinutes.get(entry.activityId) ?? 0) + ms);
        const categoryId = state.activities?.find((item) => item.id === entry.activityId)?.categoryId;
        if (categoryId) categoryMinutes.set(categoryId, (categoryMinutes.get(categoryId) ?? 0) + ms);
        if (entry.note && notes.length < 100) notes.push({ day, activity, text: entry.note.slice(0, 1000) });
      }
    }
    return {
      kind: period.kind, key: period.key,
      totalMinutes: Math.round([...buckets.values()].reduce((a, b) => a + b, 0) / 60_000),
      buckets: [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([key, ms]) => ({ key, minutes: Math.round(ms / 60_000) })),
      activities: [...activities].sort((a, b) => b[1] - a[1]).map(([name, ms]) => ({ name, minutes: Math.round(ms / 60_000) })),
      notes,
      reviews: (state.reviews ?? []).filter((review) => reviewInPeriod(review, period)).map((review) => ({ kind: review.kind, key: review.key, status: review.status, fields: review.fields, happyThings: review.happyThings })),
      goals: (state.goals ?? []).filter((goal) => goal.cadence === period.kind && goal.effectiveFrom <= (period.kind === 'year' ? `${period.key}-12-31` : period.kind === 'month' ? `${period.key}-31` : period.kind === 'week' ? new Date(Date.parse(`${period.key}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10) : period.key) && (!goal.endedOn || goal.endedOn >= period.key)).map((goal) => ({
        name: goal.scope === 'category' ? state.categories?.find((item) => item.id === goal.scopeId)?.name ?? '已删除分类' : state.activities?.find((item) => item.id === goal.scopeId)?.name ?? '已删除事项',
        scope: goal.scope, mode: goal.mode, min: goal.min, max: goal.max,
        actualMinutes: Math.round(((goal.scope === 'category' ? categoryMinutes.get(goal.scopeId) : activityMinutes.get(goal.scopeId)) ?? 0) / 60_000),
      })),
    };
  }) };
  if (JSON.stringify(result).length > 48_000) throw new Error('所选内容过多，请减少分析周期');
  return result;
}

export function saveAiAnalysis(state, periods, question, answer, createdAt = Date.now()) {
  validatePeriods(periods);
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 12_000) throw new Error('AI 分析内容无效');
  return { ...state, aiAnalyses: [...(state.aiAnalyses ?? []), { id: crypto.randomUUID(), periods: structuredClone(periods), question, answer: answer.trim(), createdAt }] };
}
