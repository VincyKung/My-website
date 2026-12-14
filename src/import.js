export const IMPORT_COLUMNS = ['分类', '具体事项', '开始时间', '结束时间', '备注'];
const BEIJING_OFFSET = 480;

function parseBeijingTime(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    value = `${value.getUTCFullYear()}-${String(value.getUTCMonth()+1).padStart(2,'0')}-${String(value.getUTCDate()).padStart(2,'0')} ${String(value.getUTCHours()).padStart(2,'0')}:${String(value.getUTCMinutes()).padStart(2,'0')}`;
  }
  const match = String(value ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (!match) throw new Error('时间须为 YYYY-MM-DD HH:mm（北京时间）');
  const [, year, month, day, hour, minute] = match.map(Number);
  const wallTime = Date.UTC(year, month - 1, day, hour, minute);
  const normalized = new Date(wallTime);
  if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() !== month - 1 || normalized.getUTCDate() !== day || normalized.getUTCHours() !== hour || normalized.getUTCMinutes() !== minute) throw new Error('日期或时间无效');
  return wallTime - BEIJING_OFFSET * 60_000;
}

const nameOf = (value) => String(value ?? '').trim();
const identity = (record) => JSON.stringify([record.categoryName, record.activityName, record.start, record.end, record.note]);

function existingIdentity(entry, state) {
  const activity = state.activities.find((item) => item.id === entry.activityId);
  const category = state.categories.find((item) => item.id === activity?.categoryId);
  return identity({ categoryName: entry.categoryName ?? category?.name ?? '', activityName: entry.activityName ?? activity?.name ?? '', start: entry.start, end: entry.end, note: entry.note ?? '' });
}

export function previewImport(state, rows) {
  const preview = { valid: [], duplicates: [], overlaps: [], errors: [], newCategories: [], newActivities: [] };
  if (!Array.isArray(rows) || !Array.isArray(rows[0]) || IMPORT_COLUMNS.some((label, index) => nameOf(rows[0][index]) !== label) || rows[0].length !== IMPORT_COLUMNS.length) {
    preview.errors.push({ row: 1, message: '表头必须依次为：' + IMPORT_COLUMNS.join('、') });
    return preview;
  }
  if (rows.length > 5001) { preview.errors.push({ row: 1, message: '一次最多导入 5000 行' }); return preview; }
  const keys = new Set(state.entries.map((entry) => existingIdentity(entry, state)));
  const categories = new Set(state.categories.map((item) => item.name));
  const activities = new Set(state.activities.map((item) => `${state.categories.find((category) => category.id === item.categoryId)?.name}\0${item.name}`));
  for (let index = 1; index < rows.length; index++) {
    const values = rows[index];
    if (!Array.isArray(values) || values.every((value) => nameOf(value) === '')) continue;
    const row = index + 1;
    try {
      if (values.length > IMPORT_COLUMNS.length && values.slice(IMPORT_COLUMNS.length).some((value) => nameOf(value) !== '')) throw new Error('包含多余列');
      const categoryName = nameOf(values[0]), activityName = nameOf(values[1]), note = nameOf(values[4]);
      if (!categoryName || !activityName) throw new Error('分类和具体事项不能为空');
      if (categoryName.length > 60 || activityName.length > 60 || note.length > 1000) throw new Error('文字过长');
      const start = parseBeijingTime(values[2]), end = parseBeijingTime(values[3]);
      if (end <= start) throw new Error('结束时间必须晚于开始时间');
      const record = { row, categoryName, activityName, start, end, note };
      const key = identity(record);
      if (keys.has(key)) { preview.duplicates.push({ row, message: '与已有记录或本文件其他行完全相同' }); continue; }
      keys.add(key);
      if (!categories.has(categoryName)) { categories.add(categoryName); preview.newCategories.push(categoryName); }
      const activityKey = `${categoryName}\0${activityName}`;
      if (!activities.has(activityKey)) { activities.add(activityKey); preview.newActivities.push({ categoryName, activityName }); }
      const overlapping = state.entries.some((entry) => entry.segments?.some((segment) => start < segment.end && segment.start < end)) || preview.valid.some((entry) => start < entry.end && entry.start < end);
      if (overlapping) preview.overlaps.push({ row, message: '与其他时间记录重叠，导入后待检查' });
      preview.valid.push(record);
    } catch (error) { preview.errors.push({ row, message: error.message }); }
  }
  return preview;
}

export function applyImport(state, preview, now = Date.now()) {
  if (preview.errors.length) throw new Error('文件有错误行，请修正后重新上传');
  const next = { ...state, categories: [...state.categories], activities: [...state.activities], entries: [...state.entries], reviews: [...state.reviews] };
  for (const name of preview.newCategories) next.categories.push({ id: crypto.randomUUID(), name, archived: false });
  for (const item of preview.newActivities) {
    const category = next.categories.find((category) => category.name === item.categoryName);
    next.activities.push({ id: crypto.randomUUID(), categoryId: category.id, name: item.activityName, archived: false });
  }
  const affectedMonths = new Set(), affectedDays = new Set();
  for (const record of preview.valid) {
    const category = next.categories.find((item) => item.name === record.categoryName);
    const activity = next.activities.find((item) => item.categoryId === category.id && item.name === record.activityName);
    next.entries.push({ id: crypto.randomUUID(), activityId: activity.id, categoryName: record.categoryName, activityName: record.activityName, start: record.start, end: record.end, segments: [{ start: record.start, end: record.end }], durationMs: record.end - record.start, offsetMinutes: BEIJING_OFFSET, secondary: false, note: record.note, createdAt: now, updatedAt: now });
    for (let cursor = record.start; cursor < record.end;) {
      const shifted = new Date(cursor + BEIJING_OFFSET * 60_000);
      const day = shifted.toISOString().slice(0, 10);
      affectedDays.add(day); affectedMonths.add(day.slice(0, 7));
      cursor = Math.min(record.end, Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) - BEIJING_OFFSET * 60_000);
    }
  }
  next.reviews = next.reviews.map((review) => review.status === 'complete' && ((review.kind === 'day' && affectedDays.has(review.key)) || (review.kind === 'month' && affectedMonths.has(review.key))) ? { ...review, status: 'pending' } : review);
  return next;
}
