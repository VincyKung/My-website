# 我的时间

一个仅供本人使用的时间记录与复盘网站。前端发布到 GitHub Pages；Cloudflare Worker + D1 保存私密数据并同步，Cloudflare Pages 提供可访问的 API 入口，Resend 发送登录验证码。DeepSeek AI 可按指定周期分析时间与复盘文字，结果由用户决定是否保存。

## 本机试用

需要 Node.js 24 和 Python 3。进入项目目录后运行：

```bash
npm test
npm run serve
```

浏览器打开 `http://127.0.0.1:4173/`。未配置 `src/config.js` 时会显示“本机试用，尚未连接在线服务”。数据仅保存在当前浏览器；请使用设置页的“下载完整备份”。本机试用的记录不会自动出现在其他设备。

## 代码结构

- `index.html`、`styles.css`：页面结构和 iPhone 优先的响应式样式。
- `src/app.js`：页面、计时交互、目标和复盘表单。
- `src/model.js`：计时、跨午夜、重叠检测与复盘完成规则。
- `src/storage.js`：本机保存、备份和只补缺失项的恢复。
- `src/sync.js`：离线变更队列与分批同步；正在计时的状态不跨设备同步。
- `src/ai.js`：按所选周期整理发送给 AI 的数据；未选择的周期不会进入请求。
- `src/import.js`、`src/import-file.js`：在浏览器读取旧 Excel／CSV，预览校验后转成网站时间记录。
- `sw.js`：离线打开网站所需的页面缓存。
- `worker/`：单用户账号、邮箱验证码、私密数据同步及 DeepSeek 代理 API。
- `pages-api/`：把公开的 Pages API 请求通过 Cloudflare 内部服务绑定转到 Worker。
- `.github/workflows/pages.yml`：验证测试并发布前端到 GitHub Pages。

## 发布所需账号

需要你拥有 GitHub、Cloudflare、Resend 账号。建议用准备作为网站登录账号的同一个邮箱注册 Resend，以便先测试其默认发件地址能否向该邮箱投递；若默认地址不可用，就需要验证自己的发件域名。不要把密码、验证码、首次设置密钥、Resend API Key 或 DeepSeek API Key 放入 GitHub 仓库，也不要发到聊天中。

1. 在 Cloudflare 创建 D1 数据库 `my-time-db`。复制 `worker/wrangler.example.toml` 为 `worker/wrangler.toml`，填入 D1 的数据库 ID。网站来源已经设为 `https://vincykung.github.io`，密码重置链接地址设为 `https://vincykung.github.io/My-website/`。`worker/wrangler.toml` 已被 Git 忽略。
2. 将 `worker/schema.sql` 执行到 D1。使用 Cloudflare Worker 的 Secret 功能设置 `SETUP_TOKEN`、`CODE_PEPPER`、`PASSWORD_PEPPER` 和 `RESEND_API_KEY`。三项随机密钥应分别生成，不要重复。`RESEND_FROM` 填可用的发件地址；Resend 默认测试域名能否用于你的收件邮箱，要在发布前实际验证。
3. 部署 `worker/index.js`，再从 `pages-api/` 部署 Cloudflare Pages 项目 `my-time-sync`。其 `API` 服务绑定指向 Worker `my-time-api`。公开入口为 `https://my-time-sync.pages.dev`；验证 `/api/health` 返回 `{ "ok": true }`，再用真实邮箱测试验证码投递。当前网络无法稳定访问 `workers.dev`，因此网页使用 Pages 入口。
4. 使用已有公开仓库 [VincyKung/My-website](https://github.com/VincyKung/My-website)。在仓库的 **Settings → Secrets and variables → Actions → Variables** 添加 `MY_TIME_API_BASE=https://my-time-sync.pages.dev`。将本项目推送到 `main`，在 **Settings → Pages** 选择 **GitHub Actions**。工作流会先测试，再生成网站并发布到 `https://vincykung.github.io/My-website/`。未设置 API 地址时构建会失败，避免把仅本机试用版误发布。
5. 首次打开网站，点“首次设置”，用 Cloudflare 中设置的 `SETUP_TOKEN` 创建你唯一的邮箱账号。之后每次重新登录需密码和邮件验证码。完成首次设置后，服务器拒绝创建第二个账号。
6. 在 Cloudflare 的 Worker `my-time-api` 设置中添加加密环境变量 `DEEPSEEK_API_KEY`，值为 DeepSeek 平台生成的 API Key。只在 Cloudflare 后台输入，不要放进 GitHub、浏览器代码或聊天。然后在网站的「统计与目标」或「复盘」页添加分析周期，点击「生成分析」。只有点击「保存这次分析」才会同步结果；调用所选数据会发送给 DeepSeek，API 费用单独计算。

### 导入旧时间记录

在「设置与数据」下载 Excel 模板，在“时间记录”页从第 2 行填写分类、具体事项、开始时间、结束时间和可选备注。时间写为北京时间 `YYYY-MM-DD HH:mm`，跨午夜的结束时间写第二天日期。上传 `.xlsx` 或同列名的 UTF-8 `.csv` 后，先查看可导入、重复、重叠和错误行；错误行需修改后重新上传。只有点击「确认导入」才会写入记录并同步。原始表格不会上传给服务器。此入口与“导入备份”不同，后者只接受网站导出的 JSON。

### 月度邮件备份

Cloudflare Worker 每天北京时间 09:00 检查已结束的月份。只有该月复盘状态为“已完成”才向唯一账号邮箱发送月报；未完成就继续等待。邮件正文与 HTML、PDF 附件展示当月统计和月复盘，并附只含当月数据的 JSON 恢复文件。需保存每个月的附件才能逐月恢复历史。每个月自动发送一次，若后来修改旧月份，可在网站手动下载最新完整 JSON 备份。设置页显示发送成功或失败待重试的状态。定时任务使用 Browser Run 生成 PDF，Resend 发送邮件，费用和用量在对应服务后台查看。

以上需要账号所有者在各服务的后台完成。其他 GPT 账号可以继续修改代码，但不应获得你的账号密码或生产密钥。

## 费用与可用性

计划使用 [GitHub Pages 免费公开仓库](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)、[Cloudflare Workers 免费额度](https://developers.cloudflare.com/workers/platform/pricing/)、[Cloudflare Pages 免费额度](https://developers.cloudflare.com/pages/platform/limits/)、[Cloudflare D1 免费额度](https://developers.cloudflare.com/d1/platform/pricing/) 与 [Resend 免费邮件额度](https://resend.com/pricing)。单人正常使用预计可在这些免费额度内，因而网站运行费预计为 0 元；AI API 不包含在内。免费额度可能调整，部署时需再核实。Cloudflare 免费 Worker 有单次请求的 CPU 和数据库查询限制，代码已把密码计算与同步批次控制在相应范围，但仍需真实部署验证。中国大陆访问 Pages 入口和登录邮件的实际稳定性也需在你的 iPhone 与 Mac 上验证，不能只凭本机测试保证。

## 数据与安全边界

前端仓库公开，个人记录保存在受登录保护的 D1。浏览器离线期间保存完成记录和待同步变更；联网后按记录 ID 同步。不同设备误产生的重叠记录保留，处理前从统计中排除。已完成的计时才跨设备同步，正在计时的状态留在开始它的设备。登录会话在主动退出或重置密码后失效；应保管好自己的设备与登录密码。

本机保存依赖浏览器存储。清除浏览器站点数据可能清除尚未同步的记录，因此发布前和首次真实使用前，应完成云端同步与恢复演练。复盘提醒与 iPhone 系统通知属于后续版本。

## 当前验证

运行 `npm test` 检查核心规则和模拟的账号／数据库流程。`npm run build` 需要 `MY_TIME_API_BASE` 环境变量；构建产物在 `dist/`。真实邮件投递及 iPhone 离线恢复仍需在账号连接后验证。
