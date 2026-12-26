# audit-lab · Audit 实验看板

audit 项目的实验 / 数据看板：把 `audit/reports/**` 的静态审计与后续阶段实测数据收进 `data/`，再组装成可静态托管的 `site/`。

看板形态参照 `games/switch-lab`（机制判定实验室）——零依赖 vanilla 静态站点 + Node 刷新 / 构建脚本 + 内容哈希 `?v=` 重写——但 audit-lab **不跑判定、不启动浏览器、不访问网络**，只读 `audit/` 的既有报告；实验执行与浏览器门在 `audit/` 与本机 Chrome 完成。

## 当前数据（M0a + M0b / M1 / mountIR / divergences / baseline / text-pixel-gate / remote-verify / ms1 / dom-p0 / gl-gate / lk2-prebake / state-patches / font-bake 多报告源 + 顶层 `renderingComparison` 渲染比对）

- 基础数据源：`../audit/reports/m0a/m0a-results.json`（schema `m0a-static-1`）与 `../audit/reports/m0a/M0A-REPORT.md`；`typoraBaselineCommit` 读自 `../audit/typora-baseline.json`。
- 4 款游戏：`clash-royale`、`boxhead`、`brick-breaker`、`sheep-sheep`。
- 47 处 `innerHTML` 赋值点（26 非空 / 25 可静态还原 / 1 非字面量），45 个源码模板组（14 个 childTemplate）。
- 统一门（最保守权重口径 Top-50 `templateSourceId` 覆盖率 ≥60%）：4/4 游戏与合并池均判 `continue-component-ir`，即「静态支持继续组件 IR（待 M0b 运行时验证）」；Top-50 在组数 ≤50 时已饱和，需结合 Top-10 / Top-20 与 M0b 运行时采样解读。
- 当 `../audit` 只有 M0a 报告（没有任何下表额外报告源）时：`report.json` 与 M0a-only 版本**逐字节一致**（无 `m0b` 键、`experiments: []`、M0b–M3 `phases[].status` 均为 `pending`）。
- 当 `../audit` 存在下表任一额外报告源时，自动把已有报告收进 `data/raw/` 并做自适应摘要提取；统一清单中的实验项在源 JSON 缺失时 `status` 记为 `'pending'`，`summary` 写明「未运行/待实测」（`divergences`、`c8b2f04` 基线与新增 5 条独立可选实验均沿用「源 JSON 存在才追加、缺失跳过」，其中仅有空目录或孤立二进制不会触发追加）：

| 报告源（相对 `audit/`） | 产出字段 / `experiments[].id` | `status` / `evidenceStatus` 规则 |
| --- | --- | --- |
| `reports/m0b/runtime-clash-royale.json`、`runtime-boxhead.json`、`M0B-RUNTIME-REPORT.md` | 顶层 `m0b` 节点（`source`/`raw`/`games`/`aggregate`/`caveats`）+ 实验 `m0b-runtime-sampling`（`phase: "M0b"`） | 两款 JSON 齐：`prototype-measured` / `evidenceStatus: "measured"`；部分到位或无 M0b 源文件：`pending`，summary 写明「未运行/待实测」 |
| `reports/m1/BATCH-PROTOTYPE-REPORT.md`、`batch-prototype.json` 及 `reports/m1/**` 的 PNG/JPG | 实验 `m1-batch-prototype`（`phase: "M1"`），含 `images` 映射与 `metrics`（draw calls、`bufferSubData`、updateLoop JS 耗时、pixelDiff 等） | `batch-prototype.json` 在：`prototype-measured`；仅 MD 或缺失：`pending`（「未运行/待实测」） |
| `reports/mountir/mountir-results.json` 及 `reports/mountir/` 下报告/图片 | 实验 `m1-mountir-prototype`（`phase: "M1"`） | JSON 在：`prototype-measured`；否则：`pending`（「未运行/待实测」） |
| `reports/divergences/results.json` | 实验 `divergences-live-results` | 存在才追加（`prototype-measured`）；缺失跳过、不生成 pending 项 |
| `reports/baseline/c8b2f04-four-blocks.json` | 实验 `m0b-four-blocks-baseline`（`phase: "M0b"`） | 存在才追加（`prototype-measured`）；缺失跳过、不误判 |
| `reports/text-pixel-gate/text-pixel-gate-results.json`、`TEXT-PIXEL-GATE-REPORT.md` 及目录下 PNG | 实验 `text-pixel-l1-gate`（`phase: "M1"`），含 26 张 `images` 映射与 `metrics`（ink/inkMass/paint/blob 最大值与逐项通过数、irVsOld、measureText/fillText 增量、负对照） | JSON 在且 `summary.allVsChromeTextGatesPassBothDpr === true`：`prototype-measured`；JSON 在但未全过或缺失：`pending`（缺失时 summary 写明「未运行/待实测」，未全过时 summary 写明「未达标项」） |
| `reports/remote-verify/linux-chromium-results.json`、`REMOTE-VERIFY-REPORT.md` | 实验 `remote-linux-chromium-verify`（`phase: "M1"`），含 `metrics`（Chromium 版本、100 次增量误差、memory.grow 误差、跨环境 bitExact、FontShaper vs measureText 误差、行数一致性、pageerror、远端 npm test 计数） | JSON 在且核心验证全过：`prototype-measured`；JSON 缺失或核心验证未全过：`pending` |
| `reports/ms1/ms1-audit-results.json`、`MS1-AUDIT-REPORT.md` | 实验 `ms1-six-gate-summary`（`phase: "M1"`），含 `metrics.gateStatuses`（六道闸各自 status）与各闸关键指标 | JSON 在：`prototype-measured`（表示报告已收集）；缺失：`pending`（「未运行/待实测」） |
| `reports/dom-p0/dom-p0-results.json`、`DOM-P0-DIFF-REPORT.md`（仅复制 JSON/MD） | 实验 `dom-p0-bridge-diff`（不设 `phase`），含两臂通过率、`selfCheck`、mismatch 分类计数、根因清单摘要与 `coverageBoundary` caveats | 源 JSON 存在才追加（`pass` 不设硬判，基线报告 `status: "prototype-measured"` 表示报告已收集）；缺失跳过、不生成 pending 项 |
| `reports/gl-gate/gl-gate-verify.json`、`GL-GATE-VERIFY-REPORT.md`（仅复制 JSON/MD，不拷 `png/`） | 实验 `gl-counter-gate-verify`（不设 `phase`），含 `pass`/`windowValid`/`formalWindow`/`formalM1GlGateRunOnRealGames`、`localMockSummary`、场景 A–D 与 `unitTests` 指标 | 源 JSON 在且 `pass === true`：`prototype-measured`；JSON 在但 `pass !== true`：`pending`；JSON 缺失：跳过 |
| `reports/lk2-prebake/lk2-prebake-results.json`、`manifest.json`、`LK2-PREBAKE-REPORT.md`（仅复制 JSON/MD，**不拷 `bin/*.air1`**） | 实验 `lk2-prebake-sections`（不设 `phase`），含 `totals`、`sections` 区段契约、`air1Packages` 自检、本机/远端 wasm 对拍与固定池实例化验证指标 | 源 JSON 在且 `pass === true`：`prototype-measured`；JSON 在但 `pass !== true`：`pending`；JSON 缺失：跳过 |
| `reports/state-patches/state-patches-results.json`、`STATE-PATCHES-REPORT.md`（仅复制 JSON/MD，**不拷 `air1/` 二进制与 computed 中间 JSON**） | 实验 `state-patches-bake`（不设 `phase`），含 `totals`、不变量、`skippedPropertiesSummary` 与逐夹具幂等/反向自检/热路径对拍指标 | 源 JSON 在且全部幂等/反向自检/热路径对拍/AIR1 verify 通过：`prototype-measured`；未全过：`pending`；JSON 缺失：跳过 |
| `reports/font-bake/font-bake-results.json`、`font-bake-manifest.json`、`FONT-BAKE-REPORT.md`（仅复制 JSON/MD，**不拷 `.fbm1` 二进制**） | 实验 `font-bake-metrics`（不设 `phase`），含 `summary`/`totals`、`recordCount`、误差最大值、5000 条压力串最大误差与逐记录宽度/代次自检指标 | 源 JSON 在且 `overallPass`/`allWidthPass`/`allGenerationPass` 与逐记录 `checks.pass` 全为 `true`：`prototype-measured`；未全过：`pending`；JSON 缺失：跳过 |
| `reports/text-pixel-gate/text-pixel-gate-results.json`（同实验 `text-pixel-l1-gate`），复用已收 `dpr<N>-<场景>-{chrome-target,l1-updated,diff}.png` | 顶层 `renderingComparison` 分组 `text-pixel-gate`：逐 DPR 逐文字样例（`l1UpdatedVsChromeUpdated` 口径）+ `negativeControls.shift2px` 负对照（仅 diff 图时单列） | 源 JSON 在才产组，`pass` 取源 summary 的 `pass`（负对照取 `rejected`）；指标 tone 按源阈值与子项 pass 布尔，缺阈值 neutral |
| `reports/pixel-gates/pixel-gates-results.json`（base）/ `reports/pixel-gates/updated/pixel-gates-results.json`（updated）+ `dpr1/`、`dpr2/` PNG | 分组 `pixel-gates` / `pixel-gates-updated`：逐 DPR × 三臂（IR 原模板 / IR 对齐模板 / 旧管线），官方 `vsChrome` 与内部 `irVsOld` 两门合取；新复制到 `data/raw/render-compare/pixel-gates/`（不复制 `-vsOld-diff`） | 源 JSON 在才产组；`pass` 为两门合取（任一为 false 即 false），官方/停稳阈值取源 `config`，仅披露项 neutral |
| `reports/m1/batch-prototype.json`（同实验 `m1-batch-prototype`），复用已收 `batch-prototype/dpr1\|dpr2/{fixture,prototype,diff}{,-updated}.png` | 分组 `batch-prototype-initial` / `batch-prototype-updated`：逐 DPR fixture 基准 vs WebGL2 批原型 | 源 JSON 在才产组；源未设像素差硬门布尔，故 `pass: null`、指标 tone 全 `neutral`（原型采样不等于硬门通过） |
| switch-lab 仓 `data/report.json`（经 `--switch-lab-root` / `SWITCH_LAB_ROOT` 指定，默认探测 `../games/switch-lab`、`../switch-lab`） | 分组 `switch-lab`（label「switch-lab 判定集（typora 对拍）」）：逐 case 三图（原版 Chrome / typora 适配版 / 差异图）复制到 `data/raw/render-compare/switch-lab/<id>/`，保留 `number`/`source`/`worst` 可选字段，指标 tone 按源 `gate` | 源在才产组（整组跳过不报错）；计数按源 cases 实算（当前 199 例全过），引擎是 typora 对拍原版 Chrome、不是 audit 引擎结果 |

- `phases[].status` 的取值集合保持 `done` / `pending` 不变：实验原型或采样报告到位**不等于**统一硬门验收通过，因此 M0b / M1 在硬门全过前 `status` 仍为 `pending`，另外用可选字段 `evidenceStatus`（`"measured"` / `"partial"`）、`evidenceSummary` 与 `experimentIds` 表达证据进度。
- 每项实验结构为 `{ id, phase?, name, status, summary, metrics, artifacts, caveats, artifactSources, images? }`；完整字段定义见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md) §6。顶层可选字段 `renderingComparison`（渲染比对：文字像素门 / 像素门 base・updated / M1 批原型初始・更新 / switch-lab 判定集，共 6 组 225 条）结构与口径见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md) §6.4；全部渲染源缺失时不出现该键（纯 M0a 字节兼容不变），原型采样不等于硬门通过。当前计数：`total=225, pass=219, fail=2, unmarked=4`（未通过为像素门 base/updated 各 DPR2「IR 原模板」的内部 `irVsOld` 停稳门，官方 `vsChrome` 门仍通过；未判定为批原型 4 条，源报告未设像素差硬门布尔；switch-lab 199 例全过）。
- **当前独立公开仓 `Fzcpp/audit-lab` `main` 中已提交的 `data/report.json` 实际内容**（已直读核对 `data/report.json` 与 `../audit/reports/` 源文件）：
  - `phases`（硬门状态与证据状态严格分开）：`M0a` `status: "done"`；`M0b` `status: "pending"` + `evidenceStatus: "measured"`（`experimentIds: ["m0b-runtime-sampling", "m0b-four-blocks-baseline"]`）；`M1` `status: "pending"` + `evidenceStatus: "measured"`（`experimentIds: ["m1-batch-prototype", "m1-mountir-prototype", "text-pixel-l1-gate", "remote-linux-chromium-verify", "ms1-six-gate-summary"]`）；`M2`、`M3` `status: "pending"`（无 `evidenceStatus`）。`phases[].evidenceSummary` 明确写明「对应已接入实验的实测数据文件已到位；阶段 status 保持 pending，待统一硬门全部验收后再改为 done」。注意 `evidenceStatus: "measured"` 只表示「实验源数据文件已到位」，**不是硬门通过**。
  - 顶层 **`m0b` 节点**：`status: "prototype-measured"`、`evidenceStatus: "measured"`，含 `summary`、`source`、`raw`、`games`（clash 18/18、boxhead 15/15 PASS）、`aggregate`（DOM 写调用 19154 次 / 实际变更 2699 次等）与 `caveats`。
  - **`experiments` 共 13 条**（原 8 条 + 新增 5 条独立可选实验；按数组顺序，`data/report.json` 直读核对。新增 5 条均不设 `phase`，因此 M0b / M1 的 `experimentIds` 与 `evidenceStatus: "measured"` 保持不变）：

    | 顺序 | `id` | `phase` | `status` | `name` | 摘要与 caveats 边界 | 画廊图片 `images` 数 |
    |---|---|---|---|---|---|---|
    | 1 | `m0b-runtime-sampling` | `M0b` | `prototype-measured` | M0b 运行时 DOM 采样与模板覆盖复核 | clash 与 boxhead JSON 齐备，步骤 **33/33**、DOM 写 19154 / 变更 2699；L1/L2/L3 为【估算】，非计时门 | 0 |
    | 2 | `m1-batch-prototype` | `M1` | `prototype-measured` | M1 批 A WebGL2 实例合批原型实测 | draw DPR1/2 = 6/6、K=200 均摊 0.1060/0.1150ms（含插桩）、DPR1 `paintDiffRatio` 0.0185%；caveats 明确非完整 M1 门禁验收（含 40/120/45/100 draw 与 frameMs/drawMs 门未验） | **12**（DPR1/2 fixture/prototype/diff base+updated 各 6 张；`official-golden/` 参考图已排除） |
    | 3 | `m1-mountir-prototype` | `M1` | `prototype-measured` | M1 mountIR 显式挂载原型实测 | `reports/mountir/mountir-results.json` 已到位（M35 报告合入后由 `refresh` 收入），摘要提示「提取数值/计数指标 4 项、数组计数 1 项；详细口径见原始报告链接」；caveats 明确「mountIR 原型指标摘自源 JSON，完整 M1 门禁是否通过以源报告 verdict 与统一门文档为准」（M35 源报告本身为腾讯云非独占参考窗、非正式 M1 达标窗） | **6**（`dpr1/dpr2-{initial,updated,scroll-end}.png`，独立公开仓已全部入库；外层嵌套跟踪时这 6 张位于 `screenshots/` 子目录，须 `git add -f` 强制入库，见下方注记） |
    | 4 | `divergences-live-results` | （未设 `phase` 字段） | `prototype-measured` | typora 基线偏离动态复现结果 | `reports/divergences/results.json` 已收入（M33）：提取数值/布尔指标 **19 项**；caveat「仅覆盖源文件已执行的复现用例；未执行用例不代表通过」。结论细节（Chrome 原生页内 93/93、typora 页内 confirmed 52 条等）以源 JSON/报告原文为准 | 0 |
    | 5 | `m0b-four-blocks-baseline` | `M0b` | `prototype-measured` | c8b2f04 干净基线四块切屏与滚动重测 | `reports/baseline/c8b2f04-four-blocks.json` 已收入（M34）：提取数值/布尔指标 **21 项**；summary 与 caveat 明确 **「`windowValid` 与门禁判定以源 JSON 为准」**（源 JSON `windowValid=false`，两次正式窗均无效，读数仅作非正式参考不作 M0b 基线） | 0 |
    | 6 | `text-pixel-l1-gate` | `M1` | `prototype-measured` | 含文字 L1 文本槽像素硬门实测 | `allVsChromeTextGatesPassBothDpr=true`：4 场景 × 3 对比 × DPR1/2 共 **24/24** 通过，最大 `ink=0.3845`（≤0.5）、`inkMass=0.02507`（≤0.15）、`paint=0`、`blob=0`；`irVsOld` 内部自洽 **8/8**；600 次 L1 切换 `measureText` 与 `fillText` 增量均 **0**；负对照有牙、pageerror=0。caveats 明确：受控同源字体 + 预烘图集、远端 Chromium 140（SwiftShader）非本机正式持锁窗的**含文字 L1 TextSlot 渲染侧像素子项**，不代表 M1 整体像素硬门（整页 IR 挂载 + 官方游戏 golden）通过；`paint/blob=0` 源于官方 `textRects` 涂白；含 `·`（U+00B7）等非白名单字符会触发 packer `tier=2 / needsLayout=true` L2 回退 | **26**（平铺 PNG 全部原样复制到 `data/raw/experiments/text-pixel-gate/`） |
    | 7 | `remote-linux-chromium-verify` | `M1` | `prototype-measured` | 远端 Linux Chromium 自有内核与字体跨平台验证 | `overallPass=true`，Chromium `140.0.7339.16`；页内自有内核 **100** 次增量误差 **0px**、`memory.grow` 扩容（1310720→9043968B）后及后续增量误差均 **0px**；Linux Node vs Chromium Float32 跨环境 `bitExact=true`（**4/4** 场景）；FontShaper vs Canvas `measureText` 整串最大误差 `0.000885px`、换行行数 **5/5** 一致；`pageerror=0`。caveats 如实记录：远端 Linux 非独占参考环境、FontShaper（advance+kern）与完整 shaping 的模型差异、服务器未装 cargo 仅测已提交 dist wasm、远端独立 `npm test` 有 **1** 个外部基线依赖用例失败（`fail=1` / `baseline root required`，tests=1227 / pass=1147 / skipped=79） | 0 |
    | 8 | `ms1-six-gate-summary` | `M1` | `prototype-measured` | MS1 六道闸端到端组装汇总 | 六道闸状态：闸1/2/3/6 = `pass`，闸4 = `evidence-collected-with-scope-limits`，闸5 = `open-items-documented`（共 **4/6** `pass`）；闸1 运行时 `node:` 导入 0 处、闸2 crate 测试 **33/33**、闸3 纯 Node 数据流 A–D 全过（`real-lk2`）；闸4 `vsChrome` paint/blob 过但 DPR2 `irOriginal.irVsOld` `delta>4` 全 0=false（未过内部增强门）；闸5 `M34 windowValid=false`、已知未达标项 **5** 项、待正式浏览器窗清单 **7** 项。caveats 明确：六道闸是工程与数据流组装检查，**闸 1/2/3/6 pass 不等于 M1/M2 里程碑硬门达标**，闸 5 如实列出未达标项 | 0 |
    | 9 | `dom-p0-bridge-diff` | （未设 `phase` 字段） | `prototype-measured` | DOM 桥 P0 差分对拍（M116） | `dom-p0-results.json` 已收入：**146** 个用例（8 个覆盖组），`pure-js-bridge-core` **146/146（100%）**、`bridge-over-dom-adapter` **139/146（95.21%）**；`mismatch` 记录 **7** 条、归为 **3** 个根因条目（全部落在适配臂）；自检 `gatesPassed=true`（原生 Chrome / 纯 JS / 适配臂确定性全 true，负对照 3/3 检出）。`summary` 与 `caveats` 明确落盘数字为该轮基线实测；并说明非正式计时窗、`compareMo=false` 口径与 coalesce harness 编排边界 | 0 |
    | 10 | `gl-counter-gate-verify` | （未设 `phase` 字段） | `prototype-measured` | GL 计数包装器与 GL 硬门裁决器自检（M101） | `gl-gate-verify.json` 已收入：`pass=true`（包装器与裁决器工程自检），`localMockSummary` 8 类分区全 pass，场景 A/B/D pass、C 非正式窗参考 medianDelta=0.1ms/帧；但 `windowValid=false`、`formalWindow=false`、`chromeLockHeld=false`，且 **`formalM1GlGateRunOnRealGames=false`**。caveats 明确写出：本报告验证包装器与裁决器自检，`formalM1GlGateRunOnRealGames` 实读值为 false，不代表真游戏 M1 GL 四档硬门已通过 | 0 |
    | 11 | `lk2-prebake-sections` | （未设 `phase` 字段） | `prototype-measured` | LK2 离线模板预烘焙与 AIR1 区段写入（M51） | `lk2-prebake-results.json` + `manifest.json` 已收入：`pass=true`，4 款游戏 **45** 个模板（`missingM0aTemplates=0`）、节点 119、varint5 槽 119、组件槽 68，LK2 帧 blob **39715 B**；5 个 AIR1 包（含合并包）全部通过 `0x0011`/`0x0012`/`0x0013` 区段与 M27 `validatePackage` 自检；真实 `layout_kernel.wasm` 对拍本机直接帧与合并包读回均 **45/45 PASS（maxΔ=0px）**，远端 Linux Node wasm 亦通过。只收 JSON/MD，**未复制 `.air1` 二进制**；caveats 说明外部只读 `layout_kernel.wasm` 依赖与 loader 对扩展区段尚未原生解码等边界 | 0 |
    | 12 | `state-patches-bake` | （未设 `phase` 字段） | `prototype-measured` | statePatch 离线字段差分与幂等覆盖烘焙（M50） | `state-patches-results.json` 已收入：5 个真实 CSS 夹具、**60** 种状态组合；随机序列 **25000** 条 / 应用 **136480** 次失配 **0**，Chrome 反向自检 **60** 状态 / **416** 字段通过率 **1**，M14 热路径对拍 **60000** 对逐字节一致；`skippedPropertiesSummary` 共 **15** 类属性（其中随状态变化跳过 **3** 类：`background-image`/`box-shadow`/`filter`）。只收 JSON/MD，不拷 `air1/` 二进制；caveats 明确 100% 仅限已映射可变字段集合 | 0 |
    | 13 | `font-bake-metrics` | （未设 `phase` 字段） | `prototype-measured` | 离线字体 advance / kern 预烘与 metricsRev 自检 | `font-bake-results.json` + `font-bake-manifest.json` 已收入：`overallPass=true`（`allWidthPass`/`allGenerationPass` 均 true），records **15** 条全部通过；入选字符 200 条随机串全局最大误差 **0.0001831 px**（≤0.5px 硬门），最大 p95 **0.0001221 px**；5000 条压力串最大 max **4 px**（非硬门，含通用标点跨 script 回退切换）；15 个 `.fbm1` 共 **631708 B**。**`.fbm1` 二进制未内嵌看板**（仅链 JSON/MD/manifest）；caveats 如实说明 M1 启动 ~2ms 目标真机命中率待验、剔除码位显式 miss 与非零 letterSpacing 边界 | 0 |

> 注：当前 `data/raw/` 共 **702** 个文件并全部入库跟踪（含 `data/report.json` 在内 `git ls-files audit-lab/data` 为 **703** 个）（像素门 `render-compare/pixel-gates/` 31 份 + switch-lab `render-compare/switch-lab/` 598 份：源 `report.json` 副本 1 份 + 199 例 × 3 张 PNG；`official-golden/` 4 张参考图已按口径排除、不再落盘），全部 `artifacts` / `images` / `renderingComparison` raw 指针均真实存在，干净检出（`git archive` 归档）直接 `npm run build` 与 `npm test` 全绿。其中 mountIR 的 6 张截图位于 `data/raw/experiments/mountir/screenshots/`，外层根 `.gitignore` 有 `screenshots/` 忽略规则，须用 `git add -f` 强制入库（跟踪后忽略规则不再影响，干净检出无需先跑 `refresh` 即可构建）；在独立仓 `Fzcpp/audit-lab` 内无此忽略，`refresh` 会重新生成这 6 张图。像素门图刻意不放名叫 `screenshots` 的目录，改放 `render-compare/`。

## 命令

纯 Node 内置模块，零 npm install、零网络、零浏览器。

```bash
cd audit-lab

# 收集 audit 数据 → data/report.json + data/raw/
npm run refresh

# 指定 audit 根（优先级：--audit-root > 环境变量 AUDIT_ROOT > ../audit）
node tools/refresh.mjs --audit-root ../audit
# 连同 switch-lab 判定集一起刷新渲染比对（优先级：--switch-lab-root > SWITCH_LAB_ROOT > 默认探测 ../games/switch-lab、../switch-lab）
node tools/refresh.mjs --audit-root ../audit --switch-lab-root <switch-lab 根目录>
AUDIT_ROOT=/path/to/audit npm run refresh

# 组装静态产物 → site/
npm run build

# 纯 Node 测试（node --test）
npm test
```

### refresh 做了什么

1. 解析 audit 根：`--audit-root` > `AUDIT_ROOT` > `path.resolve(<audit-lab>, "..", "audit")`。
2. 校验 `reports/m0a/m0a-results.json` 存在、合法且 `schemaVersion === "m0a-static-1"`、`games` 为 4 款并检查关键字段；读取 `reports/m0a/M0A-REPORT.md` 与 `typora-baseline.json`。缺文件 / 损坏 JSON / 字段不符都会给出明确中文报错并非零退出。
3. 在内存中扫描上述白名单额外报告源（M0b / M1 / mountIR / divergences / baseline / text-pixel-gate / remote-verify / ms1，以及 dom-p0 / gl-gate / lk2-prebake / state-patches / font-bake 源 JSON），用自适应提取函数生成 `m0b` 节点与 `experiments` 条目；统一清单内缺失的受管实验项标 `status: "pending"` 并在 `summary` 写明「未运行/待实测」，独立可选源按「源 JSON 存在才追加、缺失跳过」处理；写入 `report.json` 的摘要文本会脱敏机器绝对路径与本地端口。
4. 清空重建 `data/`：将 M0a 两份源报告按 LF 规范化写入 `data/raw/`，额外文本源按 LF 规范化、图片按原始字节写入 `data/raw/m0b/`、`data/raw/experiments/` 与像素门新增的 `data/raw/render-compare/pixel-gates/`（文字门与批原型图复用 `experiments/` 下已有副本，不重复复制），并生成规范化 `data/report.json`（`schemaVersion: "audit-lab-1"`，字段契约见 [`DATA-CONTRACT.md`](DATA-CONTRACT.md)）。文本 `sha256` 与 `?v=` 均基于 LF 规范字节，PNG/JPG 基于原始字节；`.gitattributes` 统一 `eol=lf` 且 `*.png binary`。
5. 输出字节确定性：不写入运行期时间、随机数或机器绝对路径；连续两次运行逐字节一致，Windows 与 Linux（LF 检出）结果相同。没有任何额外报告源时，输出与旧版 M0a-only 逐字节相同。

### build 做了什么

- 要求 `data/report.json` 存在，否则失败并提示先运行 `npm run refresh`。
- 清空重建 `site/`；复制 `index.html`、`app.css`、`app.js`、`cover.js`、`cover.svg`（UI 三件套已由 M30 落地入库，正常全部复制；仅缺失时按规则跳过并 warn）。
- 递归复制 `data/` 到 `site/data/`（含 `data/raw/` 下任意深度子目录的 MD/JSON 与 PNG/JPG，保留相对路径），并校验 `report.json` 中所有 raw 指针（`m0a.raw`、`m0b.raw`/`source`/`games`、`experiments[].artifacts`/`artifactSources`/`images`、`renderingComparison` 的 views/sources 等 `data/raw/...?v=<sha10>`）在 `site/` 下真实存在。
- 若 `site/index.html` 存在，按内容 sha256 前 10 位重写其中 `app.css` / `app.js` / `cover.js` 的 `?v=` 查询串（与 switch-lab 相同）。
- 打印摘要：游戏数、模板组、赋值点、report 大小。

## 数据来源与后续扩展

- 当前只读数据源为 `../audit/reports/**` 与 `../audit/typora-baseline.json`，只扫描固定白名单路径（M0a 三件套 + 上表 M0b / M1 / mountIR / divergences / baseline / text-pixel-gate / remote-verify / ms1 / dom-p0 / gl-gate / lk2-prebake / state-patches / font-bake 报告）。扩展 JSON 存在但不是合法 JSON 或顶层非对象时会明确中文报错并非零退出；文件不存在则按 `pending`（未运行/待实测）或跳过规则处理。
- M2 / M3 等后续阶段仍按 [`DATA-CONTRACT.md`](DATA-CONTRACT.md) 的追加约定扩展：不删改既有字段语义、不破坏「无额外报告时与 M0a-only 逐字节一致」的兼容基线，修改 `report.json` 结构时同步更新 `DATA-CONTRACT.md`、`tools/lib/report.mjs` 与 `test/`。
- `data/` 与 `tools/` 必须入库；`site/` 是构建产物，不入库。
- 若当前审计报告在别的分支/worktree 尚未合并进 `../audit`，可先用临时合并目录运行 `node tools/refresh.mjs --audit-root <含 m0b/m1 报告的 audit 根>` 预览效果，不必改动 `../audit`。

## 开源与总站接入

`audit-lab` 已公开开源在 **`Fzcpp/audit-lab`**（`public`，默认分支 `main`），许可证为 **PolyForm Noncommercial 1.0.0**（与主仓 `lowpoly-game` 的 `LICENSE` 一致；`package.json` 的 `private: true` 仅用于防止误执行 `npm publish`，不发布公共 npm 包）。

应用户明确点名，`audit-lab` 已接入 **`lowpoly-game` 总站**：在 `Fzcpp/lowpoly-game` 的 `main` 分支上以 `games/audit-lab` git submodule（gitlink）挂载，`.gitmodules` 指向 `https://github.com/Fzcpp/audit-lab.git`。接入元数据见 `lowpoly.json`（`id: audit-lab`、`order: 91`、`status: playable`、`genre: 开发工具`、`build` 免 `npm install` 直接 `npm run build` 输出 `site/`）。总站 CI `Deploy game hub` 构建后部署到 GitHub Pages，访问地址为 `https://fzcpp.github.io/lowpoly-game/`（卡片「Audit 实验看板」，深链 `#/game/audit-lab`，静态入口 `games/audit-lab/index.html`）。

注意：外层本地 Tower 编排分支 `tower-base-20261224` 仍只把 `audit-lab/**` 当普通文件跟踪（不挂 gitlink）；`games/audit-lab` gitlink 只存在于 `Fzcpp/lowpoly-game` 的 `main` 分支。本看板是工具页而非游戏，微信小游戏合集构建（`typora/tools/build-collection.mjs`）不会自动打它（需显式 `--games` 才会包含），不要把它作为游戏分包发布。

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
│  └─ raw/               M0a 原样副本，及存在时的 m0b/、experiments/（含深目录 PNG）、render-compare/（像素门新增 PNG）原样副本
├─ DATA-CONTRACT.md      data/report.json 字段契约与 M0b/M1 扩展约定
├─ README.md / AGENTS.md
└─ site/                 构建产物（.gitignore 忽略，不提交）
```

## 看板 UI（M30 + M46 已上线说明与数据展示边界）

> 注：早期文档里的「UI 由 M19 实现、本阶段刻意不创建」是 M18 骨架期旧计划；基础 UI 由 **M30** 完成，M0b / 实验数据专属视图由 **M46** 补齐（合并进本地 `tower-base-20261224` 并由 Chief 同步推送至 `Fzcpp/audit-lab`）。`index.html` / `app.css` / `app.js` 均已真实落盘。

视觉沿用 switch-lab 的深色街机主题色（`--bg:#0b0f14`、`--panel:#111a24`、`--line:#22303d`、`--accent:#35e0ff`、`--accent-2:#b18cff`），全中文、不引外部字体与框架；数据入口固定为同目录 `data/report.json`，raw 链接取自 `m0a.raw` 等 `data/raw/...?v=<sha10>` 相对指针。

### 页面、hash 路由与功能（实读 `app.js` / `index.html` / `app.css` 核对）

| 分区 | Hash 深链 | 已上线功能 |
|---|---|---|
| ① 阶段总览 | `#/overview`（空 hash、`#`、`#/` 时以 `history.replaceState` 归一到 `#/overview`） | **总览 KPI 卡片**（覆盖游戏数、源码模板组数、循环子模板数、innerHTML 非空静态还原数、最保守 Top-10 / Top-20、最保守 Top-50 与统一门判定）+ **Top-50 组数 ≤50 饱和警示横幅**（`#saturation-warning`）+ **M0a→M3 路线图阶段卡片**（读 `phases[].status`、`summary`、`gateTarget`、`metrics`、`gateSource`）+ **4 游戏矩阵表**（点击行进入对应游戏详情） |
| ② M0a 模板审计 · 游戏详情 | `#/m0a`（默认首游戏）、`#/m0a/<game>`（`clash-royale` / `boxhead` / `brick-breaker` / `sheep-sheep`；未知游戏 ID 给出提示并回退展示首游戏） | **三口径 × 三权重覆盖率矩阵**（`templateSourceId` / `componentShapeKey` / `tagShapeKey` × `estimated` / `occurrence` / `lowerBound`，含 Top-50 饱和标记与非饱和集中度说明）；**Top 源码模板表筛选**（关键词包含过滤 `templateSourceId` / 文件路径、「仅伪元素非空」「仅槽位非空（slotTotal>0）」复选框、显示 x/y 条计数）；点击行或按 Enter/Space 打开**模板详情抽屉**（`#template-drawer`：槽位 T/A/C/S/F、外部依赖、伪元素、loopBound 依据、形态签名等完整字段）；**组件形态对照** `componentShapes` 表。宽表放在 `.table-wrap` 内局部横向滚动，不撑破页面 |
| 模板详情深链 | `#/template/<gameId>/<encodedId>`（`<encodedId>` 为 `encodeURIComponent(templateSourceId)`，如 `src%2Fmain.ts%3A363%3A10`） | 直达对应游戏详情并展开该模板详情卡片、滚动到抽屉位置；若该 ID 不在 `topTemplates`（受 `topListLimit=30` 截断）内，明确提示未找到并指引看原始 `m0a-results.json` |
| ③ M0b 运行时实测 | `#/m0b` | 读顶层 `report.m0b`：evidenceStatus / status 徽章（明确区分「实测计数」与「硬门状态 pending」）、`aggregate` 汇总指标、clash-royale 与 boxhead 两张游戏卡（步骤通过数、DOM 写调用/变更率、innerHTML 模板归因覆盖 `componentMatched`/`anyTemplateMatched`、L1/L2/L3 占比**明确标【估算】**、属性/样式/textContent 热点摘要）、caveats 列表、`data/raw/` 原样 JSON/Markdown 链接与**按需 fetch 内嵌纯文本预览**；缺 `m0b` 或字段时显示中文空态不崩溃 |
| ④ 实验与原型实测 | `#/experiments` | 读 `report.experiments` 数组：每张实验卡显示 `name`/`phase`/`status`/`summary`、格式化 `metrics`（嵌套对象键值列表 + JSON `<pre>`，无 `[object Object]`）与 `caveats`、`artifacts` 链接列表；对 `images` 非空的实验（如 `m1-batch-prototype`）渲染 **DPR1/DPR2 fixture / prototype / diff 对比图画廊**（`<img loading="lazy">`，`src` 经 `safeLabAssetHref` 白名单校验仅放行 `data/raw/` 相对指针，支持 `target="_blank" rel="noopener"` 打开原图）；无实验数据时显示空态 |
| ⑤ 原始报告与门禁口径 | `#/raw` | 展示 `source` 来源哈希与 `m0aSchema`、`methodology` 折叠详情与 `limitations`、统一门规则说明；原始 JSON/MD 文件链接（带 `?v=` 内容哈希）+ **`M0A-REPORT.md` 内嵌纯文本预览**（按需 fetch、可展开/收起）；底部显示 `experiments` 真实条目数与图片数并提供跳转 `#/experiments` 的链接 |

### 交互、嵌入与移动端行为

- **hash 深链与前进/后退**：路由由 `location.hash` + `hashchange` 驱动，点击导航、打开模板详情与浏览器前进/后退一致恢复视图；同游戏内切换模板详情保持筛选状态（筛选条件存于内存 `state.filters`，不写入 hash）。
- **`#exit-btn` 退出契约**：顶栏「返回游戏厅」按钮（`id="exit-btn"`）发送 `window.parent.postMessage({ type: 'lowpoly:exit' }, '*')`，由外层 iframe 宿主关闭游戏页；不直接改 `window.top.location`。
- **加载失败与重试**：`fetch('data/report.json', { cache: 'no-cache' })` 失败时展示中文错误框与 **`#retry-btn`（「重试读取 data/report.json」）**按钮，点击重新请求；`#/raw` 的内嵌 Markdown 拉取失败也有明确错误提示。
- **移动端自适应（<760px）**：`app.css` 在 `@media (max-width: 1080px)` 与 **`@media (max-width: 760px)`** 下把布局切为窄屏单栏、缩小内边距并限制 `max-width:100%` 与 `.table-wrap` 内部横滚。M30 评审在腾讯云 Linux Chromium 实测 **22/22 项检查全过**；M46 评审独立实测 **13/13 项全过**（当时 `data/` 含 3 条实验，M46 时点纯 Node `npm test` 为 **39/39 绿**）。**当前多报告刷新注记（纯 Node，不启动浏览器）**：当前 `data/` 含 **13 条**实验（原 8 条 + 新增 5 条独立可选报告，702 个 `data/raw` 文件全部入库跟踪，含 text-pixel-gate 26 张 PNG、mountIR `experiments/mountir/screenshots/` 6 张 PNG（外层根 `screenshots/` 忽略下以 `git add -f` 强制入库，见上注）、像素门 `render-compare/` 31 份与 switch-lab 598 份文件），`npm test` 为 **50/50 绿**、`npm run build` 全部 raw 指针校验通过（含 `renderingComparison` 6 组 225 条的全部图片指针）；总站以 submodule（`games/audit-lab`）形式拉取的正是 `Fzcpp/audit-lab` 的提交（Chief 同步发布至公开仓与总站 gitlink 后线上生效），图片与原始报告齐全。

### 当前 UI 展示范围与硬门口径的边界（防误读）

1. **UI 有实测数据 ≠ 硬门通过**：`#/m0b` 与 `#/experiments` 已把 `m0b`、`experiments` 和 `data/raw/` 里的实测报告渲染成专属视图（M46），但总览路线图阶段卡与硬门徽标仍按 `phases[].status` 保持 `pending`（在统一硬门全过前不改成 `done`）。M0b 的 L1/L2/L3 占比明确标为【估算】，M1 卡片如实展示 `prototype-measured` 与未过像素门（`maxDelta` 尖刺）的 caveats。
2. **总览页「当前未做 M0b 运行时 MutationObserver / 调用栈实测」提示句口径**：那句位于 M0a 饱和警示卡内（`app.js`），是描述 M0a 静态源码扫描结论本身的证据来源（M0a 扫描当时确实不含运行时采样）；真实运行时采样结果请点左侧 **③ M0b 运行时实测（`#/m0b`）** 或看 [11-EVIDENCE-LEDGER.md](../audit/docs/11-EVIDENCE-LEDGER.md) 证据账本。**当前 `data/report.json` 中 13 条 `experiments` 的条目 `status` 均为 `prototype-measured`**（表示对应实验源报告已收集且实验数据就绪；对 `dom-p0-bridge-diff` 而言表示该轮基线报告已收集，**不**表示两臂通过率均 100%（当前纯 JS 臂 146/146、适配臂 139/146）），但注意 `prototype-measured` **不等于对应里程碑硬门通过**——尤其 `m0b-four-blocks-baseline` 的源报告 `windowValid=false`、`m1-mountir-prototype` 的源报告是非独占参考窗、`text-pixel-l1-gate` 仅为同源字体+预烘图集下的 L1 TextSlot 渲染侧像素子项、`ms1-six-gate-summary` 的闸 4/5 仍记录未达标项与留门清单、`dom-p0-bridge-diff` 适配臂仍有 7 条 mismatch（纯 JS 臂已 146/146，落盘数字为该轮基线实测）、`gl-counter-gate-verify` 的 `formalM1GlGateRunOnRealGames=false`（详见上文 13 条实验表）。`#/experiments` 的图片画廊计数来自 `m1-batch-prototype`（12 张）、`m1-mountir-prototype`（6 张）与 `text-pixel-l1-gate`（26 张），合计 **44** 张；`#/raw` 底部如实显示 `experiments` 真实条目数（当前 13 条）与从 `images` 统计到的图片数（44 张）。渲染比对栏目另读顶层 `renderingComparison`（6 组 225 条，含 switch-lab 199 例的 597 张图，其图片与画廊共用同一批 raw 文件，不重复计数）。
3. **路径安全**：所有图片和 raw 链接必须经 `safeLabAssetHref` 校验（只允许 `data/raw/` 下无 `..`、无反斜杠、无盘符的相对路径加可选 `?v=` 哈希），防止路径穿越或外部资源注入。M0b/M1 在统一硬门验收前一律不得宣称「M1 达标」。

## 本地构建与 HTTP 预览 SOP（禁止 `file://` 双击）

`app.js` 用 `fetch('data/report.json')` 拉数据，`#/raw` 内嵌预览也用 `fetch()` 拉 `data/raw/M0A-REPORT.md`；`file://` 协议下浏览器 CORS 限制会使 `fetch` 失败，双击 `site/index.html` 只会看到加载失败与重试按钮（点重试仍会失败）。

正确流程（纯 Node + Python 内置静态服务器，无 npm install）：

```bash
cd audit-lab
npm run refresh
npm run build
python -m http.server 8766 --bind 127.0.0.1 --directory site
# 浏览器访问 http://127.0.0.1:8766/ （默认 #/overview）
# 验证完在该终端按 Ctrl+C 停止服务
```

本机没有 `python` 命令时，可用 Node 内置 `http` 模块起一个只伺服 `site/` 的本地服务（仅绑 `127.0.0.1`）：

```bash
node -e '
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.resolve("site");
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".svg":"image/svg+xml", ".png":"image/png", ".md":"text/markdown; charset=utf-8" };
http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || "/").split("?")[0]);
  const p = path.resolve(root, "." + (u === "/" ? "/index.html" : u));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": mime[path.extname(p)] || "application/octet-stream" });
    res.end(data);
  });
}).listen(8766, "127.0.0.1", () => console.log("http://127.0.0.1:8766/"));
'
```

自检重试交互时只改 `site/` 产物（例如临时把 `site/data/report.json` 改名再改回），**不要动入库的 `data/report.json`**；改完务必 `git status --short` 确认 `data/` 无意外改动。
