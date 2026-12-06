# 变更记录

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.4.1] - 2026-12-06

按《错题本 V4 缺陷修复需求单》修复 25 条缺陷（P0 3 条、P1 13 条、P2 9 条）。

### 判题与掌握态（P0）

- **BUG-01** 比较符归一化后严格比对（`> < ≥ ≤ ≠ =`），方向不一致直接判 `wrong`；新增“结论一致性”校验：标准答案与学生结论都投影到变量关系（`b>a>1>c` 与 `b>a>c` 视为同一结论），方向不符时不得判 `correct`。
- **BUG-02** 掌握态以 `review_states` 为唯一数据源，支持单轮会话（`rounds_planned=1`）；台账/详情/筛选复用同一 `stateOf`。
- **BUG-03** 复做串题防护改为校验「批改记录的 `confirm_id` 是否本次提交」，不一致返回 `409 CONFIRM_MISMATCH`。

### 数据一致性（P1）

- **BUG-04** 未到期返回 `409 NOT_DUE`；同一 `confirm_id` 重复提交返回上次结果，不新增 attempt、不推进 stage。
- **BUG-05** `POST /api/grade` 以 `confirm_id` 幂等，重复调用返回同一 `task_id`。
- **BUG-06** 存储写入合并：内存变更 → `setImmediate` 合并落盘；快照前备份 `db.json.bak`；失败指数退避并返回 `503 STORAGE_BUSY`；备注改追加日志（`notes.journal`）保证接口返回即耐久；任务进度仅内存更新；`DATA_DIR` 进程锁；退出前 flush。
- **BUG-07** 服务端按 `content-length` + 流式截断双重校验，超限 `413 FILE_TOO_LARGE`；前端原图 >12MB 直接提示。
- **BUG-08** 上传一律 `sharp` 解码并重编码 JPEG（长边 1800，q88）；仅接受 JPEG/PNG/WebP，SVG/HEIC `415`；回显固定 `image/jpeg` + `nosniff`。
- **BUG-09** 取消 `?token=` 通用凭证；图片改用 5 分钟 HMAC 签名地址（绑定 image_id + user），过期/篡改 `403`。
- **BUG-10** 新增 `token_version` 与 `POST /api/auth/logout`；refresh 轮换（旧 refresh 立即失效）；access 缩短至 30 分钟；生产环境缺 `JWT_SECRET` 拒绝启动。
- **BUG-11** 登录 5 次/分 + 20 次/时 + 10 次失败锁 15 分钟，超限 `429` 带 `Retry-After`；注册 3 次/时（`REGISTER_RATE_PER_HOUR` 可配），响应体对已注册/未注册完全一致。
- **BUG-12** 台账 `days` 缺省 0（不限），统计与分组基于全量，新增 `total_all/total_filtered`。
- **BUG-15** 移除真题 451 分支（`MODEL_EXAM_POLICY` 默认 `allow`），文案改为“仍会发送至第三方模型”。
- **BUG-19** `sample_id` 白名单 + 样本文件 sha256 校验；样本走原图直传，避免客户端重编码导致绑定失效。

### 列表、路由与体验（P2）

- **BUG-13** 新增台账详情页（`#/ledger/:id`）与只读批改页（`#/grade/:id`）；删除未挂载的 `RecordsView`。
- **BUG-14** 补齐 192/512/maskable 图标；SW 导航 network-first、哈希资源 cache-first、缓存名带构建版本、离线回退随 scope；更新后提示刷新。
- **BUG-16** 台账/复习/记录统一 `limit`（默认 20，≤50）+ `offset` + `has_more`，前端“加载更多”。
- **BUG-17** hash 路由（`#/flow`、`#/ledger/:id`、`#/grade/:id`、`#/review`、`#/feynman/:id`、`#/bank`）；批改完成写 URL，刷新可复原；确认页有未提交编辑时切换视图/关闭页面会二次确认。
- **BUG-18** 费曼页先查 `by-grade`，有会话直接展示结论，只有“再检验一次”才新建。
- **BUG-20** CORS 改 `CORS_ORIGINS` 白名单；补 CSP（含 `font-src data:`）、`X-Frame-Options`、`Referrer-Policy`、`nosniff`，HTTPS 下加 HSTS。
- **BUG-21** 凭据错误返回 `401 BAD_CREDENTIALS`。
- **BUG-22** 解锁失败与“确实为空”分开，失败可重试；备注保存失败保留输入并提示。
- **BUG-23** 缺失静态资源与未知非根路径返回 404；非法 `subject` 返回 `400 UNKNOWN_SUBJECT`。
- **BUG-24** 台账行内不再重复徽章；操作按钮横排换行。
- **BUG-25** 文案/版本/能力开关对齐：五通道、JSON 存储、`review_scheduling` 与 `feynman_followup` 置真。

### 测试

- 新增 `scripts/qa-fixes.ts`（37 条断言）、`qa-review.ts`（到期与幂等，自启隔离实例）、`qa-state.ts`（掌握态规则）、`qa-full-loop.ts`（8 样本 ①→⑥）、`bench-store.ts`（5000 条写入基准）。
- `e2e-users.ts` 适配注册受理态契约；`qa-ui.ts` 适配台账详情与只读批改页。

### 已知缺口

- 5000 条 / 7.7MB 下，备注接口 P95 11.9ms、20 并发 92.6ms、写盘期间事件循环最大延迟 21ms；整库快照仍在主线程（后台任务），未拆 worker。
- 502 条记录的 26 页翻页未做端到端造数验证，只验证了 `limit/offset/has_more` 语义。
- 断网下的解锁失败提示、iOS Safari / Android Chrome / 微信内真机 PWA 安装未在真机验证。

## [0.4.0] - 2026-12-05

### 变更

- 存储层由 SQLite 改为 JSON 文件：全量内存 + 临时文件原子改名；多记录写操作单批次落盘，保持原有同步接口不变。
- 移除 `better-sqlite3` 及建表 SQL，运行时依赖全部为纯 JS 或官方预编译二进制。
- 构建改为 `tsc + tsc-alias`：一次 `pnpm run build` 产出前端静态目录与独立后台包 `build/server/`，可在源码树外 `node dist/index.js` 启动。
- 包管理迁移到 pnpm workspaces；CI 改为 `pnpm install --frozen-lockfile`。
- 新增 `BASE_PATH` 部署基址，联动 Vite base、Fastify 前缀、前端 API、静态资源、manifest 与 Service Worker。
- `PORT` 默认 8790；`HOSTNAME` 作为 `HOST` 别名（仅显式可绑定地址生效）。
- 新增 `scripts/export-sqlite-to-json.mjs`，只读导出旧库，支持一次迁移。

### 校验

- `typecheck`、`build`、`check:secrets`、`test:e2e`、`test:users`、`test:errors`、`test:v4`、`test:ui` 全部通过。
- 独立后台包在 `/v4` 基址下验证：health、页面、assets、manifest、样本图均 200。

## [0.3.0] - 2026-11-29

### 新增

- F2 智能自适应：`useLayoutTier`（断点 + pointer + 触控点 + 性能分档）、`styles/breakpoints.css`（44px 触控、手机底部操作条）。
- F3 页内取景（B 通道）：`getUserMedia` 取景、canvas 抓帧、手电开关、3 分钟上限、离开页面释放视频流；仅触屏小屏显示，失败自动隐藏。
- `nginx/routes.conf`：`/` 与 `/v4/` 灰度分流、`/api` 反代。

### 未完成

- F1 跨端同步：缺少 `questions.row_version/updated_at` 变更源，且 refresh 为无状态 JWT、无法按设备吊销；需先改认证与题库模型，本轮不冒险落地。

### 校验

- `npm run build`、`npm run check:secrets` 通过。
- 375 / 1440 两档：无横向溢出；375 显示页内取景入口，1440 隐藏。

## [0.2.0] - 2026-11-29

### 新增

- ⑤ 艾宾浩斯复习：1/2/4/7/15/30 调度、做错重置、今日清单、原地复做。
- 节点级判题：`pass_criteria` 前置，`rule / verify / compare` 三档降级，记录 `judge_mode`，无判据标 `no_rubric`。
- ⑥ 费曼两轮：模板只填槽、听众视角、术语闸门、四维评分、`effective_verdict` 回写。
- ⑮ 错题台账：三态、七类错因筛选、统计条、复习/检验/详情联动。
- 语音作答：`MediaRecorder` 录音 ≤60s → ASR → 回填可编辑文本。
- SymPy 等价判定，失败降级 LLM。
- 模型五通道探活；OCR 输出适配层；空白图与退化输出拦截。
- PWA 应用外壳缓存（`/api` 不缓存）。

### 变更

- 印刷体通道由 PaddleOCR-VL-1.5 替换为 DeepSeek-OCR（首响应从 50–91s 降至 0.3–1.0s）。
- 上传增加图片内容校验，拒绝"文本改名 .png"。

### 修复

- 识别结果退化（重复 `}`）时不再进入下游，自动切换视觉兜底。
- 空白图片不再触发模型编造题干。

### 文档

- 新增 `docs/ocr-replacement-verification.md`、`CONTRIBUTING.md`、`CHANGELOG.md`。
- README 重写为仓库首页，补充截图、目录结构、使用说明与已知限制。

## [0.1.0] - 2026-11-27

### 新增

- ① 拍照上传、② 双通道识别、②b 强制确认、③ 题库定位、④ 首次批改。
- 多用户邮箱登录与数据隔离；SQLite（WAL）存储。
- 8 条标注演示样本与题库/知识脉络。
