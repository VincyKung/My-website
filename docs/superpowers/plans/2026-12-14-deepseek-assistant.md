# DeepSeek 辅助实现计划

> 已获用户对本方案的实施授权。本计划按测试先行顺序执行。

**Goal:** 让用户只针对指定的时间周期调用 DeepSeek 分析，并自行决定是否保存结果。

**Architecture:** 前端构造明确选择的周期上下文，现有 Worker 以服务器密钥代理 AI；保存的结果沿用现有同步和备份。

**Tech Stack:** Browser JavaScript, Node test runner, Cloudflare Worker, D1, DeepSeek Chat Completions API。

**Spec:** `../specs/2026-12-14-deepseek-assistant-design.md`

## 工作顺序

1. 为 `src/ai.js` 写失败测试：周期选择、跨周期隔离、汇总和输入上限；实现上下文构造。
2. 为 Worker AI 接口写失败测试：未登录拒绝、输入校验、缺密钥、上游调用与错误；实现 `worker/ai.js` 并接入 `worker/index.js`。
3. 为 `aiAnalyses` 写失败测试：只在确认保存后生成同步变更、备份恢复、删除；扩展 `src/sync.js`、`src/storage.js` 和 Worker 集合白名单。
4. 在统计与复盘页添加选择周期、问题、分析预览、保存及已保存结果的界面；构建脚本复制新模块。手动验证移动和桌面布局。
5. 全量测试、构建、Worker dry run、检查密钥不在仓库；部署 Worker 和 GitHub Pages；线上验证未登录拒绝及页面。用户安全配置 `DEEPSEEK_API_KEY` 后，完成一次真实调用验证。
