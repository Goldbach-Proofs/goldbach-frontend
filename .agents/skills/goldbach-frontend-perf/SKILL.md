---
name: goldbach-frontend-perf
description: >-
  Frontend performance guardrails and release verification checklist for Goldbach-Proofs/goldbach-frontend.
  Use when adding or modifying React pages, list/pagination views, modals/dialogs, data-fetching hooks,
  or deploy/production/nginx-entry.inc, or before/after staging and production frontend releases.
---

# Goldbach 前端性能护栏与发布验收清单

沉淀自 2026-12-30 主站前端性能治理（`goldbach-frontend` PR `#195–#198` 及配套后端缓存契约）。用于保护 React 视图渲染、网络请求瀑布流与 Nginx 入口壳，避免单次前端改动引入回源膨胀或 DOM 卡顿。

---

## 一、前端 5 条性能红线（PR Review 必查）

1. **列表页合理分页 + 详情弹窗单实例懒挂载**
   - 列表接口默认页大小控制在 **`<= 36`** 量级（参考 `src/js/my-proofs.mjs` `PAGE_SIZE = 36`、`src/pages/Ratings.jsx` `PAGE_SIZE = 24`），禁止拉取 `limit=200` 级别的超大单页 JSON。
   - 禁止为列表里的每张卡片急切挂载隐藏 `<dialog>` 或重型详情子树；统一使用单实例按点击懒挂载（参考 `src/pages/MyProofs.jsx` 的 `<ProofDetailDialog>`）。
2. **无数据依赖的请求必须并行发起（禁止串行瀑布流）**
   - 进入同一视图时，相互独立的数据请求（如 `src/pages/ProjectDesk.jsx` 中的 `useDesk()` 与 `/api/v1/projects/<slug>?view=board`）必须并行触发，禁止先 `await` 元数据再发主看板请求。
   - 切页或切换筛选时避免对同一资源发起重复无去重请求，优先复用 `@tanstack/react-query` 缓存键。
3. **禁止渲染高基数 DOM 选择器**
   - 分页或大基数筛选控件禁止渲染数百/上千个 `<option>` 的 `<select>`（`Ratings` 曾渲染 1,624 个 `<option>` 拖慢主线程）；统一复用 `src/components/Common` 的数字 `<Pager>` 组件。
4. **严守 Nginx `X-Goldbach-Frontend-Gate` 入口契约**
   - 修改 `deploy/production/nginx-entry.inc` 时，必须保留内部 `auth_request /_gb_frontend_document` 的 `proxy_set_header X-Goldbach-Frontend-Gate 1;`（确保跳过 145 KB 旧 SSR 渲染，仅返回 ~1.6 KB SPA 外壳 / `~754 B gzip`）。
   - 所有对外/回退 HTML 回源代理（`@gb_frontend_old`、`/research/entry-(zh|en)` 等）必须显式清空 `proxy_set_header X-Goldbach-Frontend-Gate "";` 防止外部伪造。
   - 改动 `deploy/production/**` 后必跑 `python3 -m unittest discover -s deploy/production -p 'test_*.py'`。
5. **对齐后端缓存与 `ETag`/`304` 契约**
   - 请求公共读接口（`/api/records`、`/api/v1/desks`、`/api/v1/submissions`、`/api/v1/projects/<slug>`、`/api/frontend/my-proofs`、`/api/overview`、`/api/rankings`）时保持规范化查询参数，**禁止附加随机时间戳或无意义防缓存 query 参数**，避免打穿服务端有界 LRU 与 Single-Flight 缓存。
   - 跨仓库改动遵循「先发后端 API，再发依赖它的前端」；禁止在前端引入高频无节流轮询。

---

## 二、合并前与上线后验收清单

### 1. 本地合并前必跑
```bash
npm run check
# 若触碰 deploy/production/**（如 nginx-entry.inc），加跑：
python3 -m unittest discover -s deploy/production -p 'test_*.py'
```
*(对应流程：从最新 `origin/dev` 切功能分支 → PR 到 `dev` → 预发验证 → PR 到 `main` 生产上线。)*

### 2. 预发 / 生产上线后验收
1. **核对发布版本**：
   - 预发：核对 `https://staging.goldbach.tech/__staging/frontend.json` 的 `frontend_revision`。
   - 生产：核对 `production/live` 作业通过及线上 HTML 的 `frontend-revision`。
2. **核对页面壳体量与加载体验**：
   - 确认 `GET /` 与 `/problems/legendre/` 返回轻量 SPA 壳（未压缩 `~1.6 KB`、`gzip ~754 B`，未退化回 `145 KB` 旧页面）。
   - 在浏览器 DevTools 对改动页面核验：无串行请求瀑布流、单页 JSON 体量合理、切页/打开弹窗响应流畅、Console 零报错。
3. **跨栈联查（如怀疑接口变慢）**：
   - 后端延迟、数据库、Nginx 与全站探针统一使用 `goldbach-web` 中的 `goldbach-perf-guard`（`probe_endpoints.py --env staging|prod` 与 `perf_triage.py`）。
