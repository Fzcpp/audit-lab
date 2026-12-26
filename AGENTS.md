# AGENTS.md — audit-lab

audit 项目的实验看板（私有实验仓，暂未登记进 lowpoly-game 总站）。在本目录工作的 agent 只维护 `audit-lab/`，必须遵守以下约束。

## 边界与只读

- 只读引用 `../audit/**` 与 `../games/**`：绝不修改 audit 源码 / 报告 / 基线清单、游戏源码、根仓 `.gitmodules`、`hub/`、`scripts/`、`.team/`、`.tower/`。
- 只写当前任务分配的 scope；不改其他会话或其他游戏的未完成改动。
- 在独立检出（含独立 clone `audit-lab/` 或专用 worktree）内工作；不在 Tower 主工作树里把 `audit-lab/` 当普通目录直接改后混入外层提交。
- 不手改 `audit/reports` 内容；`data/raw/` 必须是源报告的原样副本，`data/report.json` 由 `npm run refresh` 生成。
- 默认不向 GitHub push；仅在任务明确授权发布到 `Fzcpp/audit-lab` 或总站 `games/audit-lab` gitlink 时按显式发布流程执行。不打印、回显或以任何形式写入 token 或凭据（`GITHUB_TOKEN` / `GH_TOKEN` 仅在必要时从环境读取，绝不落盘、不进日志 / 报告 / 提交信息）。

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

- `refresh.mjs` 的 audit 根解析优先级：`--audit-root` CLI > `AUDIT_ROOT` 环境变量 > `path.resolve(root, "..", "audit")`；switch-lab 根解析优先级：`--switch-lab-root` CLI > `SWITCH_LAB_ROOT` 环境变量 > 默认探测 `../games/switch-lab`、`../switch-lab`（首个含 `data/report.json` 者，都缺失则 switch-lab 组跳过）。
- `build.mjs` 要求 `data/report.json` 存在，否则失败并提示先运行 `npm run refresh`；对 `index.html` 中 `app.css` / `app.js` / `cover.js` 的 `?v=` 按内容 sha256 前 10 位重写，并校验 `m0a.raw`、`renderingComparison` 等全部 `data/` 相对指针在 `site/` 下可用。

## 提交与收尾

- 提交用显式 pathspec（例：`git add audit-lab/package.json audit-lab/tools audit-lab/test audit-lab/data ...`），禁止 `git add -A` / `git commit -a`。
- `data/`（含 `report.json`、`data/raw/`）与 `tools/` 必须入库；`site/`、`node_modules/`、`*.log` 不入库。其中 `data/raw/experiments/mountir/screenshots/` 6 张 PNG 命中外层根 `.gitignore` 的 `screenshots/` 规则，外层嵌套跟踪时须 `git add -f` 强制入库，否则干净检出 `npm run build` 会因指针悬空失败。
- 收尾前：`npm test` 全绿；需要时 `npm run refresh` 并提交更新后的 `data/`；检查 `git status` 只剩本任务 scope 内改动；不经授权不改根仓 `.gitmodules`、不 bump gitlink、不 push。
- 本仓已公开开源（PolyForm Noncommercial 1.0.0）并经用户明确授权接入总站（作为 `games/audit-lab` submodule，见 `README.md`「开源与总站接入」）；后续更新总站 gitlink 须走单独发布流程。

## 阶段说明

- M18/M19/M30/M46 已完成工程骨架与看板 UI（`index.html` / `app.css` / `app.js`），阶段硬门状态与实验数据证据严格分离（M0b / M1 `phases[].status` 在统一硬门验收前保持 `pending`）。
- `experiments` 当前在完整 `../audit` 下共 13 条（原 8 条 + 新增 5 条独立可选实验）；顶层可选字段 `renderingComparison`（渲染比对：`text-pixel-gate` / `pixel-gates` / `pixel-gates-updated` / `batch-prototype-initial` / `batch-prototype-updated` / `switch-lab` 六组共 225 条（文字门与批原型复用 `experiments/` 已收 raw、像素门新增 `data/raw/render-compare/pixel-gates/` 31 份、switch-lab 新增 `data/raw/render-compare/switch-lab/` 598 份含源 `report.json` 副本与逐例三图；switch-lab 经 `--switch-lab-root`/`SWITCH_LAB_ROOT` 或默认探测定位，缺源整组跳过）；`reports/m1/official-golden/` 参考图不进 `m1-batch-prototype` 的 raw/images；缺源分组跳过、全缺不出现该键、不破坏纯 M0a 字节一致，字段契约见 `DATA-CONTRACT.md` §6.4，原型采样不等于硬门通过）：`m0b-runtime-sampling`、`m1-batch-prototype`、`m1-mountir-prototype`、`divergences-live-results`、`m0b-four-blocks-baseline`、`text-pixel-l1-gate`、`remote-linux-chromium-verify`、`ms1-six-gate-summary`、`dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics`。后 5 条（以及 `divergences-live-results`、`m0b-four-blocks-baseline` 等）沿用「源 JSON 存在才追加、缺失跳过」规则，仅有空目录或孤立二进制不触发追加，不破坏纯 M0a 时 `experiments: []` 的向后兼容字节一致。后 5 条均不写 `phase` 字段，以免改变 M0b / M1 现有 `experimentIds` 与 `evidenceStatus: "measured"`。后 5 条在 `data/raw` 只收指定 JSON/MD（LF 规范化），绝不复制 `bin/*.air1`、`air1/` 二进制或 `.fbm1` 二进制；非法 JSON 源必须抛明确中文错误并非零退出。后续实验（M0b / M1 / M2 / M3）按 `DATA-CONTRACT.md` 的扩展约定写入 `phases` / `experiments` 与 `data/raw/`，不破坏现有字段，并同步更新测试与 `DATA-CONTRACT.md` / `README.md`。
