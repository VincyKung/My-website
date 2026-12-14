# 月复盘邮件备份实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每天检查已结束且复盘完成的月份，向唯一账号邮箱发送 HTML／PDF 月报和该月 JSON 恢复文件。

**Architecture:** Worker 从 D1 操作日志还原最新数据，独立纯函数按北京时间生成当月备份及统计；定时处理器调用 Browser Run 渲染私有 PDF、Resend 发信，并在 D1 按月记录发送结果。登录后设置页显示状态。

**Tech Stack:** Cloudflare Worker、D1、Cron Trigger、Browser Run PDF、Resend、Node 24 test runner。

**Spec:** `../specs/2026-12-14-monthly-email-backup-design.md`

## Global Constraints

- 每天检查一次，只处理月份已结束且月复盘为 `complete` 的月份；每次最多一封，未完成就继续等待。
- 月报附 HTML、PDF 和只含当月数据的可恢复 JSON；以北京时间划分月份，不发送私密公开链接。
- 已成功发送的月份不自动重发；Resend 失败或 PDF 失败不标记成功，下次重试。
- 现有登录、同步及 DeepSeek 服务必须保持可用；不把密钥或个人记录写入仓库／日志。

---

### Task 1: 月度快照与月报纯函数

**Files:** Create `worker/monthly-report.js`, `tests/monthly-report.test.js`.

**Interfaces:** `monthlySnapshot(state, month)` 返回能由 `parseBackup` 恢复的 JSON 数据；`monthlyReport(state, month)` 返回月度统计和已填写复盘文字；`monthlyHtml(report)` 返回自包含 HTML。

- [ ] 写失败测试：跨 12 月／1 月的时间段只在 12 月附件保留 12 月部分；JSON 经 `parseBackup` 接受；辅助／重叠记录不计入统计；复盘文字在 HTML 中经过转义。
- [ ] 运行 `node --test tests/monthly-report.test.js` 确认因模块或行为缺失失败。
- [ ] 实现按北京时间分段、引用的分类／事项与目标筛选、日／周／月复盘筛选、当月 AI 分析筛选、未记录时间和目标进度；为跨月片段生成月专属 ID。
- [ ] 重跑目标测试及 `npm test`，提交纯函数与测试。

### Task 2: 定时发送、幂等与状态

**Files:** Create `worker/monthly-mail.js`, `tests/monthly-mail.test.js`; modify `worker/index.js`, `worker/schema.sql`, `worker/wrangler.example.toml` and ignored production Wrangler config.

**Interfaces:** `runMonthlyBackup(env, now)` 从 D1 读取最新同步状态，找到未发送的完成月份，生成附件并发送；`GET /api/monthly-backup/status` 需登录并返回最新发送／失败状态；Worker `scheduled()` 调用发送函数。

- [ ] 写失败测试：当前月与草稿不发送；完成且已结束的月份发送三附件；重复调用只发一次；PDF 或 Resend 错误留下待重试状态；未登录不可读状态。
- [ ] 运行 `node --test tests/monthly-mail.test.js` 确认预期失败。
- [ ] 实现 D1 最新值还原、发送状态表、Browser Run HTML→PDF、Resend Base64 附件与幂等键、可诊断状态；配置每天北京时间 09:00 对应的 UTC Cron。
- [ ] 重跑目标测试及 `npm test`，用模拟 Browser Run 和 Resend 检查附件，不发送真实私人邮件；提交本任务。

### Task 3: 网页状态、数据库迁移与部署

**Files:** Modify `src/app.js`, `README.md`; apply `worker/schema.sql` to现有 D1.

**Interfaces:** 设置页读取受登录保护的状态接口，显示待完成、发送成功或失败原因；不提供公开发信入口。

- [ ] 增加失败测试：状态接口未登录返回 401；已发送月份有发送时间；出错时显示可理解的状态。
- [ ] 实现设置页状态展示，运行全量测试、生产构建、Worker dry-run；检查 Cron、Browser Run 和 D1 绑定及仓库密钥扫描。
- [ ] 执行 D1 迁移，再部署 Worker，推送 GitHub Pages，验证线上健康检查、登录保护和状态接口；不伪造真实月复盘或给用户发送测试月报。
