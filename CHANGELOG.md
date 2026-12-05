# 变更记录

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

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
