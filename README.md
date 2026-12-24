# audit-lab · Audit 实验看板

audit 项目的实验 / 数据看板：把 `audit/reports/**` 的静态审计与后续阶段实测数据收进 `data/`，再组装成可静态托管的 `site/`。

看板形态参照 `games/switch-lab`（机制判定实验室）——零依赖 vanilla 静态站点 + Node 刷新 / 构建脚本 + 内容哈希 `?v=` 重写——但 audit-lab **不跑判定、不启动浏览器、不访问网络**，只读 `audit/` 的既有报告；实验执行与浏览器门在 `audit/` 与本机 Chrome 完成。

## 当前数据（M0a + 可选 M0b / M1 多报告源）

- 基础数据源：`../audit/reports/m0a/m0a-results.json`（schema `m0a-static-1`）与 `../audit/reports/m0a/M0A-REPORT.md`；`typoraBaselineCommit` 读自 `../audit/typora-baseline.json`。
- 4 款游戏：`clash-royale`、`boxhead`、`brick-breaker`、`sheep-sheep`。
- 47 处 `innerHTML` 赋值点（26 非空 / 25 可静态还原 / 1 非字面量），45 个源码模板组（14 个 childTemplate）。
- 统一门（最保守权重口径 Top-50 `templateSourceId` 覆盖率 ≥60%）：4/4 游戏与合并池均判 `continue-component-ir`，即「静态支持继续组件 IR（待 M0b 运行时验证）」；Top-50 在组数 ≤50 时已饱和，需结合 Top-10 / Top-20 与 M0b 运行时采样解读。
- 当 `../audit` 只有 M0a 报告（没有 M0b / M1 / mountIR / divergences / baseline 额外报告）时：`report.json` 与 M0a-only 版本**逐字节一致**（无 `m0b` 键、`experiments: []`、M0b–M3 `phases[].status` 均为 `pending`）。
- 当 `../audit` 存在下表任一额外报告源时，自动把已有报告收进 `data/raw/` 并做自适应摘要提取；同一批实验清单中尚未产出的实验项 `status` 记为 `'pending'`，`summary` 写明「未运行/待实测」：

| 报告源（相对 `audit/`） | 产出字段 / `experiments[].id` | `status` / `evidenceStatus` 规则 |
| --- | --- | --- |
| `reports/m0b/runtime-clash-royale.json`、`runtime-boxhead.json`、`M0B-RUNTIME-REPORT.md` | 顶层 `m0b` 节点（`source`/`raw`/`games`/`aggregate`/`caveats`）+ 实验 `m0b-runtime-sampling`（`phase: "M0b"`） | 两款 JSON 齐：`prototype-measured` / `evidenceStatus: "measured"`；部分到位或无 M0b 源文件：`pending`，summary 写明「未运行/待实测」 |
| `reports/m1/BATCH-PROTOTYPE-REPORT.md`、`batch-prototype.json` 及 `reports/m1/**` 的 PNG/JPG | 实验 `m1-batch-prototype`（`phase: "M1"`），含 `images` 映射与 `metrics`（draw calls、`bufferSubData`、updateLoop JS 耗时、pixelDiff 等） | `batch-prototype.json` 在：`prototype-measured`；仅 MD 或缺失：`pending`（「未运行/待实测」） |
| `reports/mountir/mountir-results.json` 及 `reports/mountir/` 下报告/图片 | 实验 `m1-mountir-prototype`（`phase: "M1"`） | JSON 在：`prototype-measured`；否则：`pending`（「未运行/待实测」） |
| `reports/divergences/results.json` | 实验 `divergences-live-results` | 存在才追加（`prototype-measured`）；缺失跳过、不生成 pending 项 |
| `reports/baseline/c8b2f04-four-blocks.json` | 实验 `m0b-four-blocks-baseline`（`phase: "M0b"`） | 存在才追加（`prototype-measured`）；缺失跳过、不误判 |

- `phases[].status` 的取值集合保持 `done` / `pending` 不变：实验原型或采样报告到位**不等于**统一硬门验收通过，因此 M0b / M1 在硬门全过前 `status` 仍为 `pending`，另外用可选字段 `evidenceStatus`（`"measured"` / `"partial"`）、`evidenceSummary` 与 `experimentIds` 表达证据进度。
- 每项实验结构为 `{ id, phase?, name, status, summary, metrics, artifacts, caveats, artifactSources, images? }`；完整字段定义见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md) §6。

## 命令

纯 Node 内置模块，零 npm install、零网络、零浏览器。

```bash
cd audit-lab

# 收集 audit 数据 → data/report.json + data/raw/
npm run refresh

# 指定 audit 根（优先级：--audit-root > 环境变量 AUDIT_ROOT > ../audit）
node tools/refresh.mjs --audit-root ../audit
AUDIT_ROOT=/path/to/audit npm run refresh

# 组装静态产物 → site/
npm run build

# 纯 Node 测试（node --test）
npm test
```

### refresh 做了什么

1. 解析 audit 根：`--audit-root` > `AUDIT_ROOT` > `path.resolve(<audit-lab>, "..", "audit")`。
2. 校验 `reports/m0a/m0a-results.json` 存在、合法且 `schemaVersion === "m0a-static-1"`、`games` 为 4 款并检查关键字段；读取 `reports/m0a/M0A-REPORT.md` 与 `typora-baseline.json`。缺文件 / 损坏 JSON / 字段不符都会给出明确中文报错并非零退出。
3. 在内存中扫描上述白名单额外报告源（M0b / M1 / mountIR / divergences / baseline），用自适应提取函数生成 `m0b` 节点与 `experiments` 条目；缺失的受管实验项标 `status: "pending"` 并在 `summary` 写明「未运行/待实测」；写入 `report.json` 的摘要文本会脱敏机器绝对路径与本地端口。
4. 清空重建 `data/`：将 M0a 两份源报告按 LF 规范化写入 `data/raw/`，额外文本源按 LF 规范化、图片按原始字节写入 `data/raw/m0b/` 与 `data/raw/experiments/`，并生成规范化 `data/report.json`（`schemaVersion: "audit-lab-1"`，字段契约见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md)）。文本 `sha256` 与 `?v=` 均基于 LF 规范字节，PNG/JPG 基于原始字节；`.gitattributes` 统一 `eol=lf` 且 `*.png binary`。
5. 输出字节确定性：不写入运行期时间、随机数或机器绝对路径；连续两次运行逐字节一致，Windows 与 Linux（LF 检出）结果相同。没有任何额外报告源时，输出与旧版 M0a-only 逐字节相同。

### build 做了什么

- 要求 `data/report.json` 存在，否则失败并提示先运行 `npm run refresh`。
- 清空重建 `site/`；复制 `index.html`、`app.css`、`app.js`、`cover.js`、`cover.svg`（当前 M18 阶段尚无 `index.html` / `app.css` / `app.js`，按约定跳过并 warn，M19 UI 落地后自然齐全）。
- 递归复制 `data/` 到 `site/data/`（含 `data/raw/` 下任意深度子目录的 MD/JSON 与 PNG/JPG，保留相对路径），并校验 `report.json` 中所有 raw 指针（`m0a.raw`、`m0b.raw`/`source`/`games`、`experiments[].artifacts`/`artifactSources`/`images` 等 `data/raw/...?v=<sha10>`）在 `site/` 下真实存在。
- 若 `site/index.html` 存在，按内容 sha256 前 10 位重写其中 `app.css` / `app.js` / `cover.js` 的 `?v=` 查询串（与 switch-lab 相同）。
- 打印摘要：游戏数、模板组、赋值点、report 大小。

## 数据来源与后续扩展

- 当前只读数据源为 `../audit/reports/**` 与 `../audit/typora-baseline.json`，只扫描固定白名单路径（M0a 三件套 + 上表 M0b / M1 / mountIR / divergences / baseline 报告）。扩展 JSON 存在但不是合法 JSON 时会明确中文报错并非零退出；文件不存在则按 `pending`（未运行/待实测）或跳过规则处理。
- M2 / M3 等后续阶段仍按 [`DATA-CONTRACT.md`](DATA-CONTRACT.md) 的追加约定扩展：不删改既有字段语义、不破坏「无额外报告时与 M0a-only 逐字节一致」的兼容基线，修改 `report.json` 结构时同步更新 `DATA-CONTRACT.md`、`tools/lib/report.mjs` 与 `test/`。
- `data/` 与 `tools/` 必须入库；`site/` 是构建产物，不入库。
- 若当前审计报告在别的分支/worktree 尚未合并进 `../audit`，可先用临时合并目录运行 `node tools/refresh.mjs --audit-root <含 m0b/m1 报告的 audit 根>` 预览效果，不必改动 `../audit`。

## 私有仓状态

audit-lab 目前是私有实验仓，**暂未登记进 lowpoly-game 总站**：不写根仓 `.gitmodules`、不创建 `games/audit-lab` gitlink、不登记 hub 页面、不 push 到 GitHub。`lowpoly.json` 已按 `docs/lowpoly.schema.json` 备好元数据（`id: audit-lab`、`order: 91`、`status: wip`），待用户明确点名发布后再接入总站并镜像 `Fzcpp/audit-lab`。

## 目录结构

```text
audit-lab/
├─ package.json          零依赖脚本入口（refresh / build / test）
├─ lowpoly.json          看板元数据（入口 index.html，封面 cover.svg，accent #35e0ff）
├─ cover.svg / cover.js  128×128 深色封面图标与占位脚本
├─ tools/
│  ├─ refresh.mjs        CLI：audit 报告 → data/report.json + data/raw/
│  ├─ build.mjs          CLI：data/ + 静态页面 → site/
│  └─ lib/               可导入核心：report.mjs（校验、规范化与扩展组装）、extra-reports.mjs（多报告源自适应提取）、refresh.mjs、build.mjs、util.mjs
├─ test/                 node --test 测试（真实 ../audit 数据 + 临时夹具 + 多报告源测试 + 源码扫描）
├─ data/
│  ├─ report.json        规范化看板数据（schemaVersion: audit-lab-1）
│  └─ raw/               M0a 原样副本，及存在时的 m0b/、experiments/（含深目录 PNG）原样副本
├─ DATA-CONTRACT.md      data/report.json 字段契约与 M0b/M1 扩展约定
├─ README.md / AGENTS.md
└─ site/                 构建产物（.gitignore 忽略，不提交）
```

## 看板 UI（M19）

`index.html` / `app.css` / `app.js` 由后续 M19 基于真实 `data/report.json` 实现，本阶段刻意不创建。视觉沿用 switch-lab 的深色街机主题色（`--bg:#0b0f14`、`--panel:#111a24`、`--line:#22303d`、`--accent:#35e0ff`、`--accent-2:#b18cff`），全中文、不引外部字体与框架；数据入口固定为同目录 `data/report.json`，raw 链接取自 `m0a.raw` 相对指针。
