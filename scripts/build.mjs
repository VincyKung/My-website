import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const api = process.env.MY_TIME_API_BASE;
if (!api || !/^https:\/\/[^\s/]+/.test(api)) {
  throw new Error('Set MY_TIME_API_BASE to the deployed HTTPS Worker URL before publishing.');
}
await mkdir('dist/src', { recursive: true });
for (const file of ['index.html', 'styles.css', 'sw.js']) await copyFile(file, `dist/${file}`);
for (const file of ['app.js', 'ai.js', 'import.js', 'model.js', 'review-charts.js', 'storage.js', 'sync.js']) await copyFile(`src/${file}`, `dist/src/${file}`);
await copyFile('public/old-records-template.xlsx', 'dist/old-records-template.xlsx');
await build({ entryPoints: ['src/import-file.js'], outfile: 'dist/src/import-file.js', bundle: true, format: 'esm', platform: 'browser', target: 'safari15', minify: true });
await writeFile('dist/src/config.js', `export const API_BASE = ${JSON.stringify(api.replace(/\/$/, ''))};\n`);
