import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readImportFile } from '../src/import-file.js';

test('Excel template and CSV use the same five columns', async () => {
  const bytes=await readFile(new URL('../public/old-records-template.xlsx',import.meta.url));
  const excel=await readImportFile(new File([bytes],'old-records-template.xlsx'));
  const csv=await readImportFile(new File(['分类,具体事项,开始时间,结束时间,备注\n'],'old.csv',{type:'text/csv'}));
  assert.deepEqual(excel[0],csv[0]);
  assert.deepEqual(excel[0],['分类','具体事项','开始时间','结束时间','备注']);
  assert.equal(excel.length,1);
});

test('CSV preserves quoted commas and line breaks in notes', async () => {
  const csv='分类,具体事项,开始时间,结束时间,备注\n学习,英语,2026-12-14 09:00,2026-12-14 10:00,"第一行,内容\n第二行"\n';
  const rows=await readImportFile(new File([csv],'old.csv'));
  assert.equal(rows[1][4],'第一行,内容\n第二行');
});

test('unsupported files and oversized imports are rejected', async () => {
  await assert.rejects(readImportFile(new File(['x'],'old.txt')),/格式/);
  await assert.rejects(readImportFile(new File([new Uint8Array(2_000_001)],'old.csv')),/大小/);
});
