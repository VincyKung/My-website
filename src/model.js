const newId = () => crypto.randomUUID();

export function startTimer(state, activityId, now = Date.now(), secondary = false) {
  if (!secondary && state.timers.some((timer) => !timer.secondary)) throw new Error('已有正在计时的主要事项');
  const timer = { id: newId(), activityId, startedAt: now, activeSince: now, segments: [], secondary, offsetMinutes: -new Date(now).getTimezoneOffset() };
  return { ...state, timers: [...state.timers, timer] };
}

export function pauseTimer(state, timerId, now = Date.now()) {
  return { ...state, timers: state.timers.map((timer) => {
    if (timer.id !== timerId || timer.activeSince === null) return timer;
    return { ...timer, activeSince: null, segments: [...timer.segments, { start: timer.activeSince, end: now }] };
  }) };
}

export function resumeTimer(state, timerId, now = Date.now()) {
  return { ...state, timers: state.timers.map((timer) => timer.id === timerId && timer.activeSince === null ? { ...timer, activeSince: now } : timer) };
}

export function stopTimer(state, timerId, now = Date.now(), note = '') {
  const timer = state.timers.find((item) => item.id === timerId);
  if (!timer) throw new Error('找不到计时记录');
  const segments = timer.activeSince === null ? timer.segments : [...timer.segments, { start: timer.activeSince, end: now }];
  const durationMs = segments.reduce((sum, segment) => sum + segment.end - segment.start, 0);
  const activity=state.activities?.find((item)=>item.id===timer.activityId);
  const category=state.categories?.find((item)=>item.id===activity?.categoryId);
  const entry = { id: timer.id, activityId: timer.activityId, categoryName:category?.name, activityName:activity?.name, start: timer.startedAt, end: now, segments, durationMs, offsetMinutes: timer.offsetMinutes, secondary: timer.secondary, note, createdAt:now, updatedAt:now };
  return { ...state, timers: state.timers.filter((item) => item.id !== timerId), entries: [...state.entries, entry] };
}

export function switchTimer(state, activityId, now = Date.now()) {
  const primary = state.timers.find((timer) => !timer.secondary);
  const stopped = primary ? stopTimer(state, primary.id, now) : state;
  return startTimer(stopped, activityId, now);
}

export function splitEntryByDay(entry) {
  const result = {};
  const offsetMs = (entry.offsetMinutes ?? 0) * 60_000;
  for (const segment of entry.segments) {
    let cursor = segment.start;
    while (cursor < segment.end) {
      const shifted = new Date(cursor + offsetMs);
      const day = shifted.toISOString().slice(0, 10);
      const nextMidnight = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) - offsetMs;
      const end = Math.min(segment.end, nextMidnight);
      result[day] = (result[day] ?? 0) + end - cursor;
      cursor = end;
    }
  }
  return result;
}

function overlaps(first, second) {
  return first.segments.some((a) => second.segments.some((b) => a.start < b.end && b.start < a.end));
}

export function findConflicts(entries) {
  const conflicts = new Set();
  const primary = entries.filter((entry) => !entry.secondary);
  for (let i = 0; i < primary.length; i++) {
    for (let j = i + 1; j < primary.length; j++) {
      if (overlaps(primary[i], primary[j])) {
        conflicts.add(primary[i].id);
        conflicts.add(primary[j].id);
      }
    }
  }
  return conflicts;
}

export function summarizeDay(entries, day, offsetMinutes = null) {
  const conflicts = findConflicts(entries);
  const totals = {};
  for (const entry of entries) {
    if (entry.secondary || conflicts.has(entry.id)) continue;
    const dated = offsetMinutes === null ? entry : { ...entry, offsetMinutes };
    const duration = splitEntryByDay(dated)[day] ?? 0;
    if (duration) totals[entry.activityId] = (totals[entry.activityId] ?? 0) + duration;
  }
  return totals;
}

export function unrecordedIntervals(entries, day) {
  const start=new Date(`${day}T00:00:00`).getTime();
  const endDate=new Date(start);endDate.setDate(endDate.getDate()+1);
  const end=endDate.getTime();
  const covered=entries.filter((entry)=>!entry.secondary).flatMap((entry)=>entry.segments)
    .map((segment)=>({start:Math.max(start,segment.start),end:Math.min(end,segment.end)}))
    .filter((segment)=>segment.end>segment.start).sort((a,b)=>a.start-b.start);
  const gaps=[];let cursor=start;
  for(const segment of covered){if(segment.start>cursor)gaps.push({start:cursor,end:segment.start});cursor=Math.max(cursor,segment.end);}
  if(cursor<end)gaps.push({start:cursor,end});
  return gaps;
}

export function completeReview(review) {
  if (review.kind === 'day' && (review.happyThings?.filter((item) => item.trim()).length ?? 0) !== 10) throw new Error('需要填写 10 件幸福感小事');
  for (const field of review.requiredFields ?? []) {
    if (!String(review.fields?.[field] ?? '').trim()) throw new Error(`请填写${field}`);
  }
  return { ...review, status: 'complete' };
}

export function editReview(review, fields) {
  return { ...review, fields: { ...review.fields, ...fields }, status: review.status === 'complete' ? 'pending' : review.status };
}

export function markReviewsPending(reviews, days) {
  const affectedDays=new Set(days),affectedMonths=new Set(days.map((day)=>day.slice(0,7)));
  return reviews.map((review)=>review.status==='complete'&&((review.kind==='day'&&affectedDays.has(review.key))||(review.kind==='month'&&affectedMonths.has(review.key)))?{...review,status:'pending'}:review);
}
