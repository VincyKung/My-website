# 我的时间 First Version Implementation Plan

> **For agentic workers:** Execute this plan task by task in the current project checkout. Each behavioral task starts with a failing test.

**Goal:** Build the first usable, mobile-first time tracker and review website described in the spec.

**Architecture:** A static frontend can be published to GitHub Pages. Local state persists in the browser for offline operation. A separate API will own authentication and cross-device data; deployment requires the user's service accounts.

**Tech Stack:** HTML, CSS, browser JavaScript modules, Node built-in test runner, Cloudflare Worker and D1 for the planned API.

**Spec:** `../../../../我的时间-页面与功能方案.md` (workspace parent)

## Global Constraints

- Personal use, iPhone-first, Chinese UI, public frontend code, private user data.
- First version: timer, categories, goals, statistics, reviews, export and additive restore.
- Offline timing; completed records sync after connectivity returns.
- No external account credentials or secrets in source control.

---

### Task 1: Domain rules

**Files:** `src/model.js`, `tests/model.test.js`

- [ ] Test timer start, pause, resume, switch, stop and midnight allocation; observe failures.
- [ ] Implement immutable timer and entry transitions; run tests.
- [ ] Test goal snapshots, conflicts, stats and review completion; observe failures.
- [ ] Implement those rules; run tests.

### Task 2: Offline persistence and backup

**Files:** `src/storage.js`, `tests/storage.test.js`

- [ ] Test additive restoration and duplicate IDs; observe failures.
- [ ] Implement local persistence, export and additive restore; run tests.

### Task 3: Responsive interface

**Files:** `index.html`, `styles.css`, `src/app.js`

- [ ] Build the Today, Statistics, Reviews and Settings views with accessible controls.
- [ ] Connect actions to domain transitions and local persistence.
- [ ] Check mobile and desktop layout and keyboard access.

### Task 4: Private account and sync API

**Files:** `worker/index.js`, `worker/schema.sql`, `worker/wrangler.jsonc`, `tests/api.test.js`

- [ ] Test single-owner registration restriction, login verification, authorization and additive sync; observe failures.
- [ ] Implement API with secrets in Worker configuration and D1 data storage; run tests.
- [ ] Connect frontend sync queue to authenticated API; verify offline recovery.

### Task 5: Release checks

**Files:** `README.md`, `.gitignore`

- [ ] Run all automated tests and manual browser checks.
- [ ] Verify no secrets or personal records are committed.
- [ ] Document account setup, deployment, and any work blocked by missing account access.
