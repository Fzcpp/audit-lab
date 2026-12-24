# audit-lab · Audit 实验看板

audit 项目的实验 / 数据看板：把 `audit/reports/**` 的静态审计与后续阶段实测数据收进 `data/`，再组装成可静态托管的 `site/`。

看板形态参照 `games/switch-lab`（机制判定实验室）——零依赖 vanilla 静态站点 + Node 刷新 / 构建脚本 + 内容哈希 `?v=` 重写——但 audit-lab **不跑判定、不启动浏览器、不访问网络**，只读 `audit/` 的既有报告；实验执行与浏览器门在 `audit/` 与本机 Chrome 完成。

## 当前数据（M0a）

- 数据源：`../audit/reports/m0a/m0a-results.json`（schema `m0a-static-1`）与 `../audit/reports/m0a/M0A-REPORT.md`；`typoraBaselineCommit` 读自 `../audit/typora-baseline.json`。
- 4 款游戏：`clash-royale`、`boxhead`、`brick-breaker`、`sheep-sheep`。
- 47 处 `innerHTML` 赋值点（26 非空 / 25 可静态还原 / 1 非字面量），45 个源码模板组（14 个 childTemplate）。
- 统一门（最保守权重口径 Top-50 `templateSourceId` 覆盖率 ≥60%）：4/4 游戏与合并池均判 `continue-component-ir`，即「静态支持继续组件 IR（待 M0b 运行时验证）」；Top-50 在组数 ≤50 时已饱和，需结合 Top-10 / Top-20 与 M0b 运行时采样解读。
- M0b / M1 / M2 / M3 在 `data/report.json` 的 `phases` 中为 `pending`，已附统一门目标摘要。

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
3. 清空重建 `data/`：将两份源报告按 LF 规范化（`\r\n` / `\r` → `\n`）后写入 `data/raw/`，生成规范化 `data/report.json`（`schemaVersion: "audit-lab-1"`，字段契约见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md)）；源哈希与 `?v=` 均基于 LF 规范字节，`.gitattributes` 统一 `eol=lf`。
4. 输出字节确定性：不写入运行期时间、随机数或机器绝对路径；连续两次运行逐字节一致，Windows 与 Linux（LF 检出）结果相同。

### build 做了什么

- 要求 `data/report.json` 存在，否则失败并提示先运行 `npm run refresh`。
- 清空重建 `site/`；复制 `index.html`、`app.css`、`app.js`、`cover.js`、`cover.svg`（当前 M18 阶段尚无 `index.html` / `app.css` / `app.js`，按约定跳过并 warn，M19 UI 落地后自然齐全）。
- 递归复制 `data/` 到 `site/data/`，并校验 `report.json` 中 `m0a.raw` 指针（`data/raw/...?v=<sha10>`）在 `site/` 下可用。
- 若 `site/index.html` 存在，按内容 sha256 前 10 位重写其中 `app.css` / `app.js` / `cover.js` 的 `?v=` 查询串（与 switch-lab 相同）。
- 打印摘要：游戏数、模板组、赋值点、report 大小。

## 数据来源与后续扩展

- 当前数据源为 `../audit/reports/**`：`reports/m0a/m0a-results.json`、`reports/m0a/M0A-REPORT.md`，以及 `../audit/typora-baseline.json`。
- M0b / M1 / M2 / M3 尚未产出实验数据；`report.json` 已预留 `phases` 与 `experiments` 数组，扩展方式（不改现有字段的追加约定）写入 [`DATA-CONTRACT.md`](DATA-CONTRACT.md)。后续刷新器按阶段把新报告收进 `data/raw/`、把结构化结果追加到 `experiments`，并更新对应 `phases[]` 的状态与门禁摘要。
- `data/` 与 `tools/` 必须入库；`site/` 是构建产物，不入库。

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
│  └─ lib/               可导入核心：report.mjs（校验与规范化）、refresh.mjs、build.mjs、util.mjs
├─ test/                 node --test 测试（真实 ../audit 数据 + 临时夹具 + 源码扫描）
├─ data/
│  ├─ report.json        规范化看板数据（schemaVersion: audit-lab-1）
│  └─ raw/               M0A-REPORT.md、m0a-results.json 原样副本
├─ DATA-CONTRACT.md      data/report.json 字段契约与 M0b/M1 扩展约定
├─ README.md / AGENTS.md
└─ site/                 构建产物（.gitignore 忽略，不提交）
```

## 看板 UI（M19）

`index.html` / `app.css` / `app.js` 由后续 M19 基于真实 `data/report.json` 实现，本阶段刻意不创建。视觉沿用 switch-lab 的深色街机主题色（`--bg:#0b0f14`、`--panel:#111a24`、`--line:#22303d`、`--accent:#35e0ff`、`--accent-2:#b18cff`），全中文、不引外部字体与框架；数据入口固定为同目录 `data/report.json`，raw 链接取自 `m0a.raw` 相对指针。
