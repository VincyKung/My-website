# 旧记录 Excel／CSV 导入实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在网站下载统一 Excel 模板，上传填写后的 Excel／CSV，预览校验并确认导入旧记录。

**Architecture:** 静态 `.xlsx` 模板与纯函数校验器共享固定列名。浏览器本地读取文件，先生成不改变状态的预览，确认时才转换为现有 `entries`、`categories`、`activities` 并进入同步队列。

**Tech Stack:** Browser JavaScript、Node 24 test runner、`read-excel-file` 浏览器包、构建脚本、Artifact Tool 生成 `.xlsx`。

**Spec:** `../specs/2026-12-14-spreadsheet-import-design.md`

## Global Constraints

- Excel 列名严格为“分类、具体事项、开始时间、结束时间、备注”，时间为北京时间 `YYYY-MM-DD HH:mm`。
- 示例只在说明页；数据页空白。CSV 与 Excel 使用同一校验器。
- 上传先预览；错误行阻止整次导入；重复行跳过；不同内容的重叠行保留并提示。
- 导入前不修改状态；确认后按现有结构保存并同步；原始文件不上传。

---

### Task 1: 纯函数解析与预览

**Files:** Create `src/import.js`, `tests/import.test.js`.

**Interfaces:** `previewImport(state, rows)` 返回 `{valid, duplicates, overlaps, errors, newCategories, newActivities}`；`applyImport(state, preview, now)` 返回新状态。

- [ ] 写失败测试：传入表头加一行 `['学习','英语','2026-12-31 23:30','2027-01-01 00:30','复习']`，断言一条可导入记录，时长 60 分钟、偏移 480，输入状态不变；缺列、错误日期及结束早于开始均报行号；重复行跳过；重叠行提示并保留。
- [ ] 运行 `node --test tests/import.test.js`，确认因模块／行为缺失失败。
- [ ] 实现固定表头、严格北京时间解析、分类／事项名称匹配、重复键和区间交叠检测；`applyImport` 用 `crypto.randomUUID()` 创建结构与 `stopTimer` 相同的记录。
- [ ] 重跑该测试及 `npm test`，看到 0 个失败；提交本任务文件。

### Task 2: Excel 与 CSV 文件读取、模板

**Files:** Create `src/import-file.js`, `tests/import-file.test.js`, `public/old-records-template.xlsx`; modify `package.json`, `package-lock.json`, `scripts/build.mjs`, `sw.js`.

**Interfaces:** `readImportFile(file)` 把 `.xlsx` 的“时间记录”页或 UTF-8 CSV 转为二维单元格数组；Task 1 的 `previewImport` 负责口径验证。

- [ ] 写失败测试：用模板工作簿和等价 CSV 读出相同五列表头；带引号、逗号和换行的 CSV 备注不丢失；不支持的扩展名拒绝。
- [ ] 运行 `node --test tests/import-file.test.js` 观察预期失败。
- [ ] 按 Spreadsheets 技能用 Artifact Tool 制作双页 `.xlsx`，数据页只含表头和空白行；本地打包 Excel 读取库，将构建脚本输出模板和解析模块，服务工作者缓存新资源。
- [ ] 重跑目标测试和 `npm test`；用工作簿渲染检查两页可读；提交本任务文件。

### Task 3: 设置页导入交互与发布

**Files:** Modify `src/app.js`, `styles.css`, `README.md`; test `tests/import.test.js`.

**Interfaces:** 设置页“下载 Excel 模板”“上传旧记录”，预览确认调用 Task 1 的 `applyImport`，再调用既有 `persist()`。

- [ ] 先增加失败测试：确认前 `entries` 不变，确认后仅增加有效且非重复行，并把涉及的完成日／月复盘设为待检查。
- [ ] 运行目标测试，确认失败；在设置页加入模板下载、文件选择、预览统计、错误清单、确认与取消按钮，说明北京时间和 CSV 列名。
- [ ] 运行 `npm test`、生产构建、移动端和桌面端页面检查；提交后推送 GitHub Pages，核对模板能下载且导入流程可操作。
