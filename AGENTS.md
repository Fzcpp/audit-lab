# AGENTS.md — audit-lab

audit 项目的实验看板（私有实验仓，暂未登记进 lowpoly-game 总站）。在本目录工作的 agent 只维护 `audit-lab/`，必须遵守以下约束。

## 边界与只读

- 只读引用 `../audit/**` 与 `../games/**`：绝不修改 audit 源码 / 报告 / 基线清单、游戏源码、根仓 `.gitmodules`、`hub/`、`scripts/`、`.team/`、`.tower/`。
- 只写当前任务分配的 scope；不改其他会话或其他游戏的未完成改动。
- 在分配的 Tower worktree（`.tower/worktrees/wt-N`）内工作，不在主检出直接改文件。
- 不手改 `audit/reports` 内容；`data/raw/` 必须是源报告的原样副本，`data/report.json` 由 `npm run refresh` 生成。
- 不向 GitHub push；不打印、回显或以任何形式写入 token 或凭据（`GITHUB_TOKEN` / `GH_TOKEN` 仅在必要时从环境读取，绝不落盘、不进日志 / 报告 / 提交信息）。

## 技术约束

- 纯 Node 内置模块：零 npm install、零第三方依赖、零网络、零浏览器（不引入 Playwright / Chrome 等）。
- 不引入前端框架、外部字体或外部 CDN；界面文案保持全中文，主题色沿用 switch-lab 深色街机风（`--bg:#0b0f14`、`--panel:#111a24`、`--line:#22303d`、`--accent:#35e0ff`、`--accent-2:#b18cff`）。
- 看板 UI（`index.html` / `app.css` / `app.js`）由 M19 实现，本阶段不创建；`cover.svg` / `cover.js` 为封面图标与占位脚本。
- 数据确定性：`data/report.json` 不得写入运行期时间（`Date.now()` / `new Date`）、随机数或机器绝对路径；连续两次 `npm run refresh` 必须逐字节一致；`source` 块以相对标签与 sha256 锁定来源。
- 不放宽、不美化审计结论：`data/report.json` 如实保留源报告的门禁、verdict 与 limitations。
- 修改 `report.json` 结构时同步更新 `DATA-CONTRACT.md`、`tools/lib/report.mjs` 与 `test/`；追加式扩展保持 `schemaVersion: "audit-lab-1"`，破坏性变更才递增版本。
- `tools/**` 与 `test/**` 禁止动态代码执行（`eval` / `new Function`）、禁止引用浏览器全局对象与网络 API。

## 常用命令

```bash
cd audit-lab
npm run refresh   # 读 ../audit/reports/m0a → data/report.json + data/raw/
npm run build     # data/ + 静态文件 → site/（M18 缺 UI 文件时按约定 warn 跳过）
npm test          # node --test
```

- `refresh.mjs` 的 audit 根解析优先级：`--audit-root` CLI > `AUDIT_ROOT` 环境变量 > `path.resolve(root, "..", "audit")`。
- `build.mjs` 要求 `data/report.json` 存在，否则失败并提示先运行 `npm run refresh`；对 `index.html` 中 `app.css` / `app.js` / `cover.js` 的 `?v=` 按内容 sha256 前 10 位重写，并校验 `m0a.raw` 相对指针在 `site/` 下可用。

## 提交与收尾

- 提交用显式 pathspec（例：`git add audit-lab/package.json audit-lab/tools audit-lab/test audit-lab/data ...`），禁止 `git add -A` / `git commit -a`。
- `data/`（含 `report.json`、`data/raw/`）与 `tools/` 必须入库；`site/`、`node_modules/`、`*.log` 不入库。
- 收尾前：`npm test` 全绿；需要时 `npm run refresh` 并提交更新后的 `data/`；检查 `git status` 只剩本任务 scope 内改动；不改根仓 `.gitmodules`、不 bump gitlink、不 push。
- 私有仓暂不接入总站；未来若要登记 `lowpoly-game` 总站，须等用户明确授权并走单独发布流程。

## 阶段说明

- M18：工程骨架、收集器 `tools/refresh.mjs`、构建 `tools/build.mjs`、`data/report.json` + `data/raw/`、测试与文档；看板 UI 留给 M19。
- 后续实验（M0b / M1 / M2 / M3）按 `DATA-CONTRACT.md` 的扩展约定写入 `phases` / `experiments` 与 `data/raw/`，不破坏现有字段。
