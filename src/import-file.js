import { readSheet } from 'read-excel-file/browser';

function parseCsv(input) {
  const rows = [], row = [];
  let value = '', quoted = false;
  const source = input.replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === '"') {
      if (quoted && source[index + 1] === '"') { value += '"'; index++; }
      else if (quoted || value === '') quoted = !quoted;
      else throw new Error('CSV 引号格式不正确');
    } else if (ch === ',' && !quoted) { row.push(value); value = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && source[index + 1] === '\n') index++;
      row.push(value); rows.push([...row]); row.length = 0; value = '';
    } else value += ch;
  }
  if (quoted) throw new Error('CSV 引号没有闭合');
  if (value !== '' || row.length) { row.push(value); rows.push(row); }
  return rows;
}

export async function readImportFile(file) {
  if (!file || typeof file.name !== 'string') throw new Error('请选择 Excel 或 CSV 文件');
  if (file.size > 2_000_000) throw new Error('文件大小不能超过 2 MB');
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (/\.xlsx$/i.test(file.name)) {
    try { return await readSheet(file, '时间记录'); }
    catch { throw new Error('Excel 文件无法读取，请使用下载的模板'); }
  }
  throw new Error('只支持 .xlsx 或 .csv 格式');
}
