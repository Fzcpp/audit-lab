# DATA-CONTRACT — audit-lab 数据契约

本文件定义 `data/report.json`（`schemaVersion: "audit-lab-1"`）的字段、语义、确定性规则与后续实验（M0b / M1 / M2 / M3）的扩展约定。实现位于 `tools/lib/report.mjs`（基础报告与扩展组装）、`tools/lib/extra-reports.mjs`（多报告源自适应提取）与 `tools/lib/refresh.mjs`（读写），测试位于 `test/refresh.test.mjs`、`test/build.test.mjs`、`test/multi-report.test.mjs`。

## 1. 数据目录

```text
data/
├─ report.json            规范化看板数据（本契约主体），供看板 UI 读取
└─ raw/
   ├─ m0a-results.json    ../audit/reports/m0a/m0a-results.json 原样副本
   ├─ M0A-REPORT.md       ../audit/reports/m0a/M0A-REPORT.md 原样副本
   ├─ m0b/                可选：仅当 M0b 源文件存在时写入
   │  ├─ runtime-clash-royale.json
   │  ├─ runtime-boxhead.json
   │  └─ M0B-RUNTIME-REPORT.md
   └─ experiments/        可选：仅当 M1 / mountIR / divergences / baseline 源文件存在时写入
      ├─ m1/BATCH-PROTOTYPE-REPORT.md
      ├─ m1/batch-prototype.json
      ├─ m1/batch-prototype/dpr1/fixture.png ...（保留 m1 下相对子路径的 PNG/JPG）
      ├─ mountir/...      （reports/mountir/ 下的 MD/JSON/PNG/JPG，保留相对路径）
      ├─ divergences/results.json
      ├─ baseline/c8b2f04-four-blocks.json
      ├─ dom-p0/              可选：仅当 dom-p0-results.json 存在时写入（JSON + MD）
      │  ├─ dom-p0-results.json
      │  └─ DOM-P0-DIFF-REPORT.md
      ├─ gl-gate/             可选：仅当 gl-gate-verify.json 存在时写入（JSON + MD）
      │  ├─ gl-gate-verify.json
      │  └─ GL-GATE-VERIFY-REPORT.md
      ├─ lk2-prebake/         可选：仅当 lk2-prebake-results.json 存在时写入（仅 JSON/MD，不含 bin/*.air1）
      │  ├─ lk2-prebake-results.json
      │  ├─ manifest.json     （若源 manifest.json 存在则一并收录）
      │  └─ LK2-PREBAKE-REPORT.md
      ├─ state-patches/       可选：仅当 state-patches-results.json 存在时写入（仅 JSON + MD，不含 air1/ 二进制与 computed 中间 JSON）
      │  ├─ state-patches-results.json
      │  └─ STATE-PATCHES-REPORT.md
      └─ font-bake/           可选：仅当 font-bake-results.json 存在时写入（仅 JSON/MD，不含 *.fbm1 二进制）
         ├─ font-bake-results.json
         ├─ font-bake-manifest.json（若源 manifest 存在则一并收录）
         └─ FONT-BAKE-REPORT.md
   └─ render-compare/          可选：仅当像素门 / switch-lab 渲染源存在时写入（渲染比对新增图片；文字门/批原型复用 experiments 副本）
      ├─ PIXEL-GATES-REPORT.md（若源 MD 存在）
      ├─ pixel-gates-results.json
      ├─ dpr1/、dpr2/          chrome-fixture.png、<pipeline>.png、<pipeline>-vsChrome-diff.png（原始字节）
      └─ updated/              updated 状态同套文件（pixel-gates-results.json + dpr1/、dpr2/）
      ├─ switch-lab/report.json（若 switch-lab 源存在：LF 规范化副本）
      └─ switch-lab/<case-id>/reference.png、typora.png、typora-diff.png（逐例三图，原始字节）
```

- `data/` 由 `npm run refresh` 全量重建（先清空再写入）；**不要手改**，改收集器后重跑。
- `data/`（含 `data/raw/`）必须提交入库；`site/data/` 由 `npm run build` 从 `data/` **递归复制**（含任意深度子目录与 PNG/JPG 二进制），URL 去掉 `?v=` 后相对 `site/` 根可达。其中 mountIR 的 6 张截图位于 `data/raw/experiments/mountir/screenshots/`：外层根 `.gitignore` 有 `screenshots/` 忽略规则，在外层嵌套跟踪时必须 `git add -f` 强制入库（跟踪后忽略规则不再影响），否则干净检出时这 6 个指针悬空、`npm run build` 失败；在独立仓 `Fzcpp/audit-lab` 内无此忽略，`refresh` 会重新生成。
- 后续阶段的原始报告同样以「原样副本」存放在 `data/raw/`：文本（`.json` / `.md`）按 LF 规范化后写入；二进制图片（`.png` / `.jpg` / `.jpeg`）**不做文本转换、按原始字节原样复制**（见 §3 规范字节说明）。
- 仓库内 `audit-lab/.gitattributes` 声明 `* text=auto eol=lf`（二进制 `*.png binary`），确保 Windows 与 Linux 检出后的工作区与 blob 字节一致：文本为 LF，PNG 保持原始二进制字节，与 `data/raw/` 写入字节一致。

## 2. 顶层结构

```json
{
  "schemaVersion": "audit-lab-1",
  "generatedAt": "2026-12-24",
  "generatedAtPolicy": "…",
  "source": { "…": "…" },
  "methodSummary": "…",
  "methodology": { "…": "…" },
  "phases": [ "…" ],
  "m0a": { "…": "…" },
  "m0b": { "…": "…（可选）" },
  "experiments": [],
  "renderingComparison": { "…": "…（可选，见 §6.4）" }
}
```

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `schemaVersion` | string | 固定 `"audit-lab-1"`；追加式扩展保持版本不变，破坏性变更才递增 |
| `generatedAt` | string | 取源报告 M0a 的 `generatedAt`（`YYYY-MM-DD`），**不使用运行期时间**，保证重复运行字节一致 |
| `generatedAtPolicy` | string | 生成日期口径说明 |
| `latestReportDate` | string | 本次收集各源报告 JSON 顶层时间戳的最大日期（`YYYY-MM-DD`），代表最新源报告生成日 |
| `latestReportDatePolicy` | string | `latestReportDate` 计算口径说明（不使用运行期时钟，同源重复刷新字节一致） |
| `source` | object | 来源块（generatedFrom 信息）：相对路径标签 + sha256 + 基线 commit，详见 §3 |
| `methodSummary` | string | 源报告的方法摘要（纯静态扫描、不跑浏览器等） |
| `methodology` | object | 源报告完整方法论：`productionSource`、`innerHtmlAccounting`、`templateSourceId`、`shapeKeys`、`slots`、`weights`、`coverage`、`loopBoundEstimate`、`cssDeps`、`gate`、`limitations` 等 |
| `phases` | array | 阶段概览，固定顺序 `M0a`、`M0b`、`M1`、`M2`、`M3`，详见 §4 |
| `m0a` | object | M0a 静态组件模板审计数据，详见 §5 |
| `m0b` | object（可选） | M0b 运行时采样汇总节点，**仅当 `reports/` 下发现任意受支持的额外报告源时出现**，详见 §6.2 |
| `experiments` | array | 实验记录数组：无任何额外报告源时为 `[]`；有额外报告源时固定列出统一清单中的条目（`m0b-runtime-sampling`、`m1-batch-prototype`、`m1-mountir-prototype`、`text-pixel-l1-gate`、`remote-linux-chromium-verify`、`ms1-six-gate-summary`），并按存在性追加可选条目 `divergences-live-results`、`m0b-four-blocks-baseline` 与新增 5 条可选条目 `dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics`（源 JSON 存在才追加、缺失跳过），完整 `../audit` 下共 13 条，详见 §6.1 |
| `renderingComparison` | object（可选） | 渲染比对结构化数据（供「渲染比对」栏目）：仅当文字像素门 / 像素门（base 或 updated）/ M1 批原型 / switch-lab 判定集任一源存在时出现，缺源分组优雅跳过；纯 M0a 输出无此键，见 §6.4 |

**向后兼容铁律（字节一致）**：当 audit 根下**不存在**下列任一文件/目录时（`reports/m0b/runtime-clash-royale.json`、`runtime-boxhead.json`、`M0B-RUNTIME-REPORT.md`，`reports/m1/BATCH-PROTOTYPE-REPORT.md`、`batch-prototype.json`，`reports/mountir/` 或 `reports/mountir/mountir-results.json`，`reports/divergences/results.json`，`reports/baseline/c8b2f04-four-blocks.json`，`reports/text-pixel-gate/text-pixel-gate-results.json` 或 `TEXT-PIXEL-GATE-REPORT.md`，`reports/remote-verify/linux-chromium-results.json` 或 `REMOTE-VERIFY-REPORT.md`，`reports/ms1/ms1-audit-results.json` 或 `MS1-AUDIT-REPORT.md`，以及新增 5 个可选实验各自的源 JSON：`reports/dom-p0/dom-p0-results.json`、`reports/gl-gate/gl-gate-verify.json`、`reports/lk2-prebake/lk2-prebake-results.json`、`reports/state-patches/state-patches-results.json`、`reports/font-bake/font-bake-results.json`），`report.json` 输出与改造前 M0a-only 版本**逐字节完全一致**：不出现 `m0b` 键，`experiments` 为 `[]`，`phases` 不附加 `evidenceStatus` / `evidenceSummary` / `experimentIds`，`status` 保持 `["done","pending","pending","pending","pending"]`。

- 新增 5 条可选实验**只由各自源 JSON 文件触发**（与 `divergences-live-results` 一致）：仅有对应目录（空目录）、仅有 `.md`、或仅有 `.fbm1` / `.air1` 二进制时**不会**触发追加，也不会打破上述 M0a-only 字节一致。
- `renderingComparison` **只由渲染源触发**（`reports/text-pixel-gate/text-pixel-gate-results.json`、`reports/pixel-gates/pixel-gates-results.json`、`reports/pixel-gates/updated/pixel-gates-results.json`、`reports/m1/batch-prototype.json` 或 switch-lab `data/report.json` 任一存在）：仅有 PNG 目录或 `.md` 不触发（switch-lab 只认其 `data/report.json`）；全部渲染源缺失时不出现该键（纯 M0a 与「有 experiments 但无渲染源」两种情形均保持既有字节布局，仅追加可选键）。
- 新增 5 条均为**独立可选追加项**：源 JSON 存在才追加、缺失直接跳过（不生成 `pending` 占位项）；已有其他报告源存在但缺失这 5 个源 JSON 时，`experiments` 保持原有条目不变。若这 5 个源 JSON 已存在但内容不是合法 JSON 或顶层不是对象，`refresh` 按 §6.3 抛明确中文错误并非零退出。

## 3. `source`（来源块）

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `m0aSchema` | string | 源报告 `schemaVersion`，必须为 `"m0a-static-1"` |
| `m0aGeneratedAt` | string | 源报告 `generatedAt`（`YYYY-MM-DD`） |
| `sourceReportRel` | string | 相对标签，固定 `"../audit/reports/m0a/m0a-results.json"`（不写机器绝对路径） |
| `sourceResultSha256` | string | 源 `m0a-results.json` **按 LF 规范化后**字节的 sha256（64 位十六进制） |
| `sourceReportMdRel` | string | 相对标签，固定 `"../audit/reports/m0a/M0A-REPORT.md"` |
| `sourceReportMdSha256` | string | 源 `M0A-REPORT.md` **按 LF 规范化后**字节的 sha256 |
| `typoraBaselineRel` | string | 相对标签，固定 `"../audit/typora-baseline.json"` |
| `typoraBaselineCommit` | string | 读自 `../audit/typora-baseline.json` 的 `commit`（40 位 sha） |
| `auditCommit` | string \| null | audit 独立仓 commit；当前检出无独立 commit 元数据，固定 `null`（保证跨环境字节确定；源数据版本由 `sourceResultSha256` 锁定） |

约束：`source` 中所有路径必须是相对标签；`report.json` 不得出现 `D:/…`、`C:\…` 等机器绝对路径，也不得出现运行期时间戳或随机数。

**规范字节（LF 与二进制）**：`refresh` 读取文本源（`.json`、`.md`，含 `m0a-results.json`、`M0A-REPORT.md`、`typora-baseline.json` 及 M0b / M1 / mountIR / divergences / baseline 的文本文件）后，统一先做 `\r\n` 与孤立 `\r` → `\n` 的 LF 规范化（实现见 `tools/lib/util.mjs` 的 `normalizeTextToLf`）。这些文本的 `sha256`、`?v=`（sha256 前 10 位）以及写入 `data/raw/` 的字节全部基于这份 LF 规范字节，`data/raw/**` 的文本与 `data/report.json` 均为 UTF-8 + LF、不含 `\r`。图片（`.png` / `.jpg` / `.jpeg`）不做 LF 规范化，`sha256` 与 `?v=` 直接基于源文件原始字节，`data/raw/` 副本也与源字节逐位相同。仓库 `audit-lab/.gitattributes` 声明 `* text=auto eol=lf`（`*.png binary`），因此 Windows（`core.autocrlf=true`）与 Linux 检出的工作区与 blob 字节一致，`npm run refresh` 在任意平台产出逐字节相同的结果。

## 4. `phases`（阶段数组）

固定顺序：`M0a`、`M0b`、`M1`、`M2`、`M3`。每项至少包含：

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `id` | string | `"M0a"` \| `"M0b"` \| `"M1"` \| `"M2"` \| `"M3"` |
| `name` | string | 阶段中文名 |
| `status` | string | `"done"` \| `"pending"`（保持原有取值集合不变；实验报告到位但统一硬门未验收前**不改为 `done`**） |
| `summary` | string | 一句话状态 / 目标说明；阶段有实测证据时追加「证据进度」一句，原目标说明保留在前 |
| `gateTarget` | string（pending 阶段） | 统一门目标摘要（取自 `audit/docs/06-QUALITY-GATES-AND-MILESTONES.md` 等） |
| `gateSource` | string | 目标 / 结论出处（相对 `audit/` 的文档路径） |
| `gate` | object（done 阶段） | `{ rule, thresholds, mostConservativeTop50TemplateSourceId, verdictCode, verdict }` |
| `metrics` | object（done 阶段） | M0a 关键计数：`games`、`innerHtmlAssignmentCount`、`innerHtmlExtractedCount`、`innerHtmlNonLiteralCount`、`htmlFragmentCount`、`childTemplateCount`、`templateSourceIdGroups`、`componentShapeKeyGroups`、`tagShapeKeyGroups`、`mostConservativeTop50TemplateSourceId`、`verdictCode`、`verdict`、`perGameVerdictCounts` |
| `evidenceStatus` | string（可选） | `"pending"` \| `"partial"` \| `"measured"`：已接入实验证据的齐备程度，与 `status`（硬门验收状态）分离；无证据时不写入该键 |
| `evidenceSummary` | string（可选） | `evidenceStatus` 口径说明（提示 `status` 保持 `pending` 的原因） |
| `experimentIds` | string[]（可选） | 关联 `experiments[]` 中同阶段实验的 `id`；有证据接入时写入，缺失视为 `[]` |

M0a 当前为 `done`（4 游戏 / 47 赋值点 / 45 模板组 / 统一门 `continue-component-ir`）；M0b、M1、M2、M3 的 `status` 默认 `pending`，各附统一门目标摘要。有额外报告接入时：

- **M0b**：关联 `experiments` 中 `phase === "M0b"` 的项。当所有关联项均 `prototype-measured` 时 `evidenceStatus: "measured"`（含 `m0b-four-blocks-baseline` 时其也必须已到位）；部分关联项有实测或附件时为 `"partial"`；无关联证据时不写 `evidenceStatus`。
- **M1**：关联 `experiments` 中所有 `phase === "M1"` 的实验（统一清单内为 `m1-batch-prototype`、`m1-mountir-prototype`、`text-pixel-l1-gate`、`remote-linux-chromium-verify`、`ms1-six-gate-summary`）。当所有关联项均 `prototype-measured`（数据文件到位且对应实验数据判定通过）时 `evidenceStatus: "measured"`；仅部分实测或只有部分附件时为 `"partial"`；全缺时不写 `evidenceStatus`（关联实验项本身仍标 `pending`）。`evidenceStatus: "measured"` 只表示实验源数据文件齐备，**不表示 M1 里程碑硬门通过**，`phases[].status` 保持 `"pending"`。
- **跨阶段 / 独立子项证据不绑定 `phase`**：与 `divergences-live-results` 一致，新增 5 条（`dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics`）**一律不写 `phase` 字段**。它们覆盖 M0b/M1/M2 多个阶段的前置机制验证（DOM P0 行为、GL 计数包装器自检、LK2 预烘焙、statePatch 烘焙、字体度量预烘焙），不归属于单一阶段门，因此不会进入 M0b 或 M1 的 `experimentIds`，也不会把 M0b / M1 现有的 `evidenceStatus: "measured"` 改为 `"partial"`。

## 5. `m0a`（M0a 静态审计数据）

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `cutoffs` | number[] | 固定 `[10, 20, 50]`（Top-N 截断） |
| `weightSchemes` | string[] | 固定 `["estimated", "occurrence", "lowerBound"]`（三组静态【估算】权重） |
| `keyNames` | string[] | 固定 `["templateSourceId", "componentShapeKey", "tagShapeKey"]`（统一门口径 / 组件形态对照 / 旧 tag 口径对照） |
| `methodSummary` | string | 与顶层 `methodSummary` 相同 |
| `methodology` | object | `{ gate: string, limitations: string[] }`（统一门规则与方法局限） |
| `overall` | object | 合并池：`innerHtmlTotals`、`coverageCutoffs`、`coverageByKey`、`m0aConclusion` |
| `games` | object[] | 4 款游戏完整对象（见下） |
| `raw` | object | `{ md: "data/raw/M0A-REPORT.md?v=<sha10>", json: "data/raw/m0a-results.json?v=<sha10>" }` |

### `m0a.overall`

- `innerHtmlTotals`：`innerHtmlAssignmentCount`（47）、`innerHtmlEmptyClearCount`（21）、`innerHtmlNonEmptyCount`（26）、`innerHtmlExtractedCount`（25）、`innerHtmlNonLiteralCount`（1）、`nonLiteralShareOfNonEmpty`、`htmlFragmentCount`（45）、`childTemplateCount`（14）。
- `coverageCutoffs`：`[10, 20, 50]`。
- `coverageByKey`：`templateSourceId` / `componentShapeKey` / `tagShapeKey` × `estimated` / `occurrence` / `lowerBound`，每项含 `groupCount`、`totalWeight`、`coverage`（`"10"` / `"20"` / `"50"` 精确比值）、`concentration`（`top1Share`、`top5Share`、`nToCover60`、`nToCover80`）、`topGroupsPreview`。
- `m0aConclusion`：统一门规则与结论：`verdictCode`（`continue-component-ir` / `shrink-to-reconcile-batching` / `gray-zone`）、`verdict`、`thresholds`、`mostConservativeTop50TemplateSourceId`、`mostConservativeTop10TemplateSourceId`、`mostConservativeTop20TemplateSourceId`、`weightSchemeTop50TemplateSourceId`、`minWeightSchemes`、`componentShapeKeyComparison`、`nonSaturatedReference`、`saturation`、`honestCaveats`、`perGameVerdictCounts`、`perGameVerdicts`。

### `m0a.games[]`

每款游戏完整保留源报告字段，供 M19 UI 卡片 / 详情页使用：

- 标识与入口：`id`、`gitCommit`、`gitCommitError`、`sourceTreeDirty`、`dirtySourceEntries`、`entry`、`htmlEntry`、`htmlFilesRead`、`primaryBuildEntry`、`buildEntries`、`scriptMappings`、`sourceDirs`、`candidateFilesCount`、`candidateFiles`、`excludedTopLevelDirs`、`productionEntryInTopDemo`、`cssFiles`、`cssSources`、`manifestNotes`。
- 静态统计：`contextStats`、`innerHtmlStats`（含非字面量 / 非清空点明细）、`loopBoundSummary`、`childTemplates`。
- 覆盖率：`coverageCutoffs`、`coverageByKey`（口径同上）、`m0aConclusion`（逐游戏 `verdictCode` / `verdict` / 阈值 / 饱和说明等）。
- Top 模板列表：`topListLimit`、`topTemplatesTotalAvailable`、`topTemplates[]`（每项含 `rank`、`gameId`、`templateSourceId`、`file`、`startLine`、`startColumn`、`location`、`fragmentKind`、`skeletonElementCount`、`estimatedInstances`、`estimatedNodes`、`occurrenceNodes`、`lowerBoundNodes`、`instanceEstimateBasis`、`weightTag`、`slotCounts`、`slotTotal`、`externalDepsCount`、`externalDeps`、`pseudoElementCount`、`pseudoElements`、`loopBoundEstimate`、`loopBoundSource`、`loopBoundEvidence`、`loopBoundRange`、`isChildTemplate`、`loopKind`、`loopSourceText`、`hostContexts`、`tagShapeKey`、`componentShapeKey`、`componentShapeSignature`、`parentTemplateSourceId`、`variationEvidence`；为静态【估算】权重，非运行时实测）。
- 组件形态聚合：`componentShapes[]`。
- CSS 汇总：`cssSummary`。

所有数值均为源报告原样保留；`m0a` 不新增推断值，只做结构归类与常量声明。

### `m0a.raw` 指针约定

- 格式：`data/raw/<文件名>?v=<文件内容 sha256 前 10 位>`，相对 `site/` 根（以及 `audit-lab/` 根）可用。
- 「文件内容」指 LF 规范化后的 `data/raw/` 文件字节（与 `source.*Sha256` 一致）。
- `m0a.raw.md` → `data/raw/M0A-REPORT.md?v=<md LF sha10>`；`m0a.raw.json` → `data/raw/m0a-results.json?v=<json LF sha10>`。
- `npm run refresh` 将两份源报告按 LF 规范化后原样写入 `data/raw/`；`npm run build` 递归复制 `data/` 到 `site/data/`，并校验所有 `raw` 指针在 `site/` 下存在，缺失则报错。

## 6. 后续扩展（M0b / M1 / 可选报告源）

收集器 `tools/lib/extra-reports.mjs` 只扫描固定白名单路径（不递归扫描整个 `reports/`）。只要其中任一白名单源文件（或 `reports/mountir/` 目录，或新增 5 条源 JSON 之一）存在，就产出 `experiments`：统一清单中的 6 项（`m0b-runtime-sampling`、`m1-batch-prototype`、`m1-mountir-prototype` 与后增的 `text-pixel-l1-gate`、`remote-linux-chromium-verify`、`ms1-six-gate-summary`）恒定列出——已存在的源 JSON 提取实测数据，未产出的标 `status: "pending"` 并在 `summary` 写明「未运行/待实测」；另有 7 项独立可选源（`divergences-live-results`、`m0b-four-blocks-baseline`，以及新增的 `dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics`）沿用「源 JSON 存在才追加、缺失跳过」规则。当前真实完整 `../audit` 下 `experiments` 共 **13 条**（原 8 条 + 新增 5 条可选实验），新增 5 条追加在数组末尾。没有任何白名单源时，输出与 §2 所述 M0a-only 完全一致。

### 6.1 `experiments` 数组项结构

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `id` | string | 稳定唯一标识：`m0b-runtime-sampling`、`m1-batch-prototype`、`m1-mountir-prototype`、`divergences-live-results`、`m0b-four-blocks-baseline`、`text-pixel-l1-gate`、`remote-linux-chromium-verify`、`ms1-six-gate-summary`、`dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics` |
| `phase` | string（可选） | 对应 `phases[].id`（`"M0b"` / `"M1"`；`divergences-live-results` 跨基线缺陷复现，以及新增的 5 条跨阶段前置机制验证 `dom-p0-bridge-diff`、`gl-counter-gate-verify`、`lk2-prebake-sections`、`state-patches-bake`、`font-bake-metrics` 均不绑定单一阶段，不写 `phase`） |
| `name` | string | 中文实验名 |
| `status` | string | `"prototype-measured"` \| `"pending"`（沿用任务约定的取值；表示该实验原型/采样数据是否齐备，**不**等同于阶段门禁通过） |
| `summary` | string | 中文摘要，含真实核心数字；`pending` 时明确包含「未运行/待实测」与缺失源文件路径 |
| `metrics` | object | 自适应提取的结构化指标（只保留数值、布尔值、短标签与嵌套指标对象，详见各源规则） |
| `artifacts` | string[] | 全部已复制 raw 文件（含文本与 PNG/JPG）的 URL 列表：`data/raw/<相对路径>?v=<sha256前10位>` |
| `caveats` | string[] | 局限性与口径警示（提取自源报告 `caveats` / `disclaimer` / `evidenceLabels` 等，外加诚实口径声明） |
| `artifactSources` | object[] | 与 `artifacts` 对应的来源清单：`[{ sourceRel: "../audit/reports/…", sha256: "<64位hex>", raw: "<同 artifacts 指针>" }]`，显式记录每个源文件的完整 sha256 |
| `images` | object（可选） | 图片映射：`{ "<相对 audit 根的路径，如 reports/m1/batch-prototype/dpr1/fixture.png>": "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=<sha10>" }`；无图片时省略该键 |

各 `id` 的提取规则与 `status` 判定：

1. **`m0b-runtime-sampling`**（`phase: "M0b"`）：
   - 源：`reports/m0b/runtime-clash-royale.json`、`runtime-boxhead.json`、`M0B-RUNTIME-REPORT.md`。
   - `status`：两款游戏 JSON 均存在且合法时为 `"prototype-measured"`；任一缺失（含仅 1 款到位或只有 MD）为 `"pending"`。
   - `metrics`：`gamesMeasured`、`gamesExpected(=2)`、`stepsTotal`、`stepsPassed`、`stepsCompletionRate`、`domWriteCalls`、`domWriteChanged`、`domWriteChangeRate`、`perGame`（逐游戏 `metrics` 摘要）。
   - raw 存放：`data/raw/m0b/<原文件名>`（文本 LF 规范化）。
2. **`m1-batch-prototype`**（`phase: "M1"`）：
   - 源：`reports/m1/batch-prototype.json` 与 `BATCH-PROTOTYPE-REPORT.md`（kind 形如 `audit-batch-prototype-report`）。
   - `status`：`batch-prototype.json` 存在且合法时为 `"prototype-measured"`；否则（含仅有 MD）为 `"pending"` 并在 summary 写明「未运行/待实测」。
   - `metrics`（从 `summary` 与 `dpr` 自适应提取，剥离 `environment` / `lock` 等含机器绝对路径的块）：
     - `updateIterations`、`drawCallsPerFrame`（`dpr1`/`dpr2`/`prototypeTargetMax`）、`prototypeTargetMet`、`drawCallsBreakdownDpr1`、`useProgramPerFrame`；
     - `singleUpdateBufferSubData`（各 DPR `calls`/`bytes`）；
     - `updateLoop`（各 DPR `iterations`/`totalMs`/`avgUpdateMs`/`avgFieldWriteMs`/`avgSubmitMs`/`avgBufferSubDataCalls`/`avgBufferSubDataBytes`/`avgChangedBlocks`/`avgDrawCalls`/`stateRestored` 等数值与布尔字段）；
     - `pixelDiff`（`dpr1`/`dpr2` × `base`/`updated` 的 `width`/`height`/`totalPixels`/`paintDiffRatio`/`diffGt4Pixels`/`maxDelta`/`meanMaxChannelDelta`/`pixelmatchCount`/`blobCount`/`maxBlobPixels`，若 `summary.pixelDiff` 缺失则从 `dpr.<n>.diff` 回退读取）；
     - `dpr`（各 DPR `dpr`/`viewport` 字符串/`dprVerified`/`glError`）、`errors`（`pageErrorsTotal` 等计数）、`evidenceLabels`（`prototypeMeasured`/`estimatedOrInference`/`unverified` 字符串数组）。
   - `caveats`：合并 `evidenceLabels.estimatedOrInference` 与 `evidenceLabels.unverified`，并附「原型夹具实测不等于真游戏 opt-in 接入验收」说明。
   - raw 存放与图片发现：
     - 文本写入 `data/raw/experiments/m1/BATCH-PROTOTYPE-REPORT.md` 与 `data/raw/experiments/m1/batch-prototype.json`。
     - 图片收集范围 = `reports/m1/batch-prototype.json` 字符串中引用的 PNG/JPG ∪ Markdown 中引用的图片路径 ∪ `reports/m1/` 目录下递归存在的全部 PNG/JPG（限制在 `reports/m1/` 内、拒绝 `..` 越界与绝对路径；按相对 `reports/m1/` 的路径字典序排序去重）。
     - 每张图片写到 `data/raw/experiments/m1/<相对 reports/m1/ 的路径>`（如 `data/raw/experiments/m1/batch-prototype/dpr1/fixture.png`），原始字节复制，URL 带 `?v=<图片 sha256 前 10 位>`，同时出现在 `artifacts` 与 `images` 中。**排除 `reports/m1/official-golden/`**：该目录是纯参考 golden 图（非批原型候选截图），在宽松目录扫描与 JSON/MD 引用候选两条路径上均过滤，不进 `artifacts` / `images`，`data/raw` 也不落盘该子目录。
3. **`m1-mountir-prototype`**（`phase: "M1"`）：
   - 源：`reports/mountir/mountir-results.json`（同时把 `reports/mountir/` 下所有 `.md`/`.json` 文本与 `.png`/`.jpg` 图片递归原样收进 `data/raw/experiments/mountir/<相对路径>`）。
   - `status`：`mountir-results.json` 存在且合法时为 `"prototype-measured"`；目录存在但 JSON 不存在、或任何其他额外报告存在导致统一输出实验清单时，该项为 `"pending"`，summary 写明「未运行/待实测（缺少 reports/mountir/mountir-results.json）」。
   - `metrics`：通用数值/布尔提取——依次从 `summary`、`totals`、`overall`、顶层对象收集有限的 number/boolean 及短标签 string（≤80 字符且不含路径分隔符），并附带 `<key>Count` 顶层数组长度计数、`byVerdict`/`verdictCounts`/`counts`/`stats` 等子对象内的数值键；同时附源 `caveats`/`limitations`（若有）。
   - `images`：收集到的 mountIR 图片映射（若有）。
4. **`divergences-live-results`**（无 `phase` 字段）：
   - 仅当 `reports/divergences/results.json` 存在且为合法 JSON 时追加（不存在则跳过、不误判为失败或 pending 条目）。
   - `status: "prototype-measured"`，`metrics` 用上述通用数值/布尔/数组计数提取，`raw` 复制到 `data/raw/experiments/divergences/results.json`。
5. **`m0b-four-blocks-baseline`**（`phase: "M0b"`）：
   - 仅当 `reports/baseline/c8b2f04-four-blocks.json` 存在且为合法 JSON 时追加（不存在则跳过）。
   - `status: "prototype-measured"`，`metrics` 用通用提取（保留 `windowValid` 等布尔值与数值指标），`raw` 复制到 `data/raw/experiments/baseline/c8b2f04-four-blocks.json`；`caveats` 明确说明其不替代 M0b 其余硬门。
6. **`text-pixel-l1-gate`**（`phase: "M1"`）：
   - 源：`reports/text-pixel-gate/text-pixel-gate-results.json` 与 `TEXT-PIXEL-GATE-REPORT.md`；同时把该目录下全部 `.md`/`.json` 文本（LF 规范化）与 `.png`/`.jpg` 图片（原字节）复制到 `data/raw/experiments/text-pixel-gate/<文件名>`，图片同时写入 `images`（键为 `reports/text-pixel-gate/<文件名>`）与 `artifacts`。
   - `status`：源 JSON 存在且 `summary.allVsChromeTextGatesPassBothDpr === true` 时为 `"prototype-measured"`；源 JSON 缺失或该字段非 `true` 时为 `"pending"`（后者在 `summary` 的「未达标项」中列出未通过的对比项），未找到 JSON 时 `summary` 写明「未运行/待实测」。
   - `metrics`：`scenarioCount`、`allVsChromeTextGatesPassBothDpr`、`allPureL1ScenariosAdmittedBothDpr`、`negativeControlsAllTeethVerified`、`measureTextZeroInL1BothDpr`、`vsChromeGatePassCount`/`vsChromeGateTotal`（4 场景 × 3 对比 × 2 DPR = 24）、`irVsOldPassCount`/`irVsOldTotal`、全局与 `byDpr.dpr1/dpr2` 的 `ink`/`inkMass`/`paint`/`blob`/`maxBoxDeltaPx` 最大值、`thresholds`、`l1MeasureTextBurst`（600 次 `measureText`/`fillText` 增量、draw calls、`bufferSubData` 等）、`negativeControls`、`pageErrorCount`/`consoleErrorCount`。
   - `caveats`：如实声明这是受控同源字体与预烘字形图集条件下、在远端 Chromium 140 非本机正式持锁参考窗中验证的**含文字 L1 TextSlot 渲染侧像素子项**，不代表 M1 整体像素硬门（整页 IR 挂载 + 官方游戏 golden）通过；说明 `paint/blob=0` 来自官方 `textRects` 涂白机制；说明 `·`（U+00B7）等非白名单字符会触发 packer `tier=2` / `needsLayout=true` L2 回退。
7. **`remote-linux-chromium-verify`**（`phase: "M1"`）：
   - 源：`reports/remote-verify/linux-chromium-results.json` 与 `REMOTE-VERIFY-REPORT.md`（目录下 `.md`/`.json` 原样 LF 规范化复制到 `data/raw/experiments/remote-verify/`；当前无 PNG）。无图片时省略 `images` 键。
   - `status`：源 JSON 存在且 `overallPass === true`、`kernelBrowserDeltaMaxAbsErrorPx === 0`、`crossEnvironmentAllBitExact === true`、`pageErrorCount === 0` 时为 `"prototype-measured"`；源 JSON 缺失为 `"pending"`（写明「未运行/待实测」），核心指标不满足通过条件时也标 `"pending"` 并在 `caveats` 说明待复核。
   - `metrics`：`chromiumVersion`、`kernelBrowserDeltaRounds`（100）、`kernelBrowserDeltaMaxAbsErrorPx`（0）、memory.grow 扩容前后字节与 `browserMemoryGrowMaxErrorPx` / `browserPostGrowDeltaMaxErrorPx`、Linux Node vs Chromium `crossEnvironmentAllBitExact` 与各场景 `bitExact`/`maxAbsError`、FontShaper vs Canvas `measureText` 最大整串误差 `fontMaxStringAdvanceErrorPx`、换行行数一致计数 `fontLineCountMatchCount`/`fontLineCountTotal`、`pageErrorCount`/`consoleErrorCount`，并如实保留远端独立 `npmTest` 的 `exitCode`/`pass`/`fail`/`skipped`。
   - `caveats`：注明远端 Linux 非独占参考环境、`FontShaper`（cmap advance + kern）与完整 shaping 管线的模型差异、未安装 cargo（仅测已提交 dist wasm），以及远端独立 `npm test` 有 1 个外部基线路径依赖用例失败（`baseline root required`）。
8. **`ms1-six-gate-summary`**（`phase: "M1"`）：
   - 源：`reports/ms1/ms1-audit-results.json` 与 `MS1-AUDIT-REPORT.md`（复制到 `data/raw/experiments/ms1/`）。
   - `status`：源 JSON 存在且可提取六闸状态时为 `"prototype-measured"`（表示报告已收集，非六闸全部 pass）；缺失为 `"pending"` 并写明「未运行/待实测」。
   - `metrics`：`gateStatuses`（`gate1`–`gate6` 各自的源 `status` 原值）、`passGateCount`/`totalGateCount`、`ms1DataFlowScenariosPass`、`m34WindowValid` 及各闸关键指标（`gate1` 运行时 `node:` 导入数、`gate2` crate 测试计数、`gate3` 场景 A–D 布尔与 `l2Mode`、`gate4` `pixelGates`/`divergences`/`goldenSelftest` 关键结论、`gate5` `knownUnmetCount` 与 `pendingBrowserWindowChecklistCount`、`gate6` `unexpectedCount`）。
   - `caveats`：明确「六道闸为工程与数据流组装检查，闸 1/2/3/6 pass 不等于 M1/M2 里程碑硬门达标；闸 5 记录了已知未达标项」，并列出闸 4 的 `evidence-collected-with-scope-limits`（DPR2 `irOriginal.irVsOld` 未过内部增强门）与纯 Node 计时口径边界。
9. **`dom-p0-bridge-diff`**（无 `phase` 字段，独立可选）：
   - 源：`reports/dom-p0/dom-p0-results.json`（必需触发源，存在才追加、缺失跳过）与 `reports/dom-p0/DOM-P0-DIFF-REPORT.md`（存在则一并复制，缺失则在 `caveats` 记录）。
   - raw 存放（仅以下存在的文本文件，LF 规范化）：`data/raw/experiments/dom-p0/dom-p0-results.json` 与 `data/raw/experiments/dom-p0/DOM-P0-DIFF-REPORT.md`（不复制目录中其他文件；完整 `../audit` 下为 2 个文件）。
   - `status`：源 JSON 存在且合法即为 `"prototype-measured"`（表示基线轮报告已收集，**不**表示两臂通过率 100% 或性能门通过）。
   - `metrics`：`mission`、`schemaVersion`、`oracle`、`totalCases`、`coverageGroupCount`/`coverageGroups`、`compareMoTrueCount`/`compareMoFalseCount`、两臂平铺指标（`pureJsPass`/`pureJsFail`/`pureJsPassRate`/`pureJsPassPercent`、`domAdapterPass`/`domAdapterFail`/`domAdapterPassRate`/`domAdapterPassPercent`）、`arms`（含各 `byCategory` 的 total/pass/fail）、`byCategory` 两臂通过数对照、`selfCheck`（`chromeNativeDeterministic`/`pureJsCoreDeterministic`/`bridgeOverDomAdapterDeterministic`/`negativeControlsAllDetected`/`gatesPassed`/计数）与 `selfCheckGatesPassed`、`mismatchTotal`、`mismatchByCategory`（按类别计数）、`mismatchByArm`（按臂计数）、`findingCount`/`findingsBySeverity`/`findings`（id/severity/title/mismatchCount/affectedCaseCount 摘要）、`formalTimingWindow`。所有数值均从源 JSON 实读。
   - `caveats`：必须在 `summary` 与 `caveats` 明确写明「这是 M102 基线轮报告；后续 M106/M107 修复在途，落盘数字为基线实测」；并如实声明非正式计时窗正确性测量（不作 M1/M2 性能门或 `windowValid=true` 证据）、MO `compareMo=false` 口径边界、`bridge-over-dom-adapter` 原生存储边界、`coalesce` 由 harness 编排的覆盖边界。
10. **`gl-counter-gate-verify`**（无 `phase` 字段，独立可选）：
    - 源：`reports/gl-gate/gl-gate-verify.json`（必需触发源，存在才追加、缺失跳过）与 `reports/gl-gate/GL-GATE-VERIFY-REPORT.md`（存在则复制）。不递归复制 `png/` 截图目录。
    - raw 存放（LF 规范化文本）：`data/raw/experiments/gl-gate/gl-gate-verify.json` 与 `data/raw/experiments/gl-gate/GL-GATE-VERIFY-REPORT.md`。
    - `status`：源 JSON `pass === true` 时为 `"prototype-measured"`（仅表示包装器与裁决器工程自检报告已收集且自检通过）；否则为 `"pending"`。
    - `metrics`：`pass`、`windowValid`、`chromeLockHeld`、`remoteBrowserFlockHeld`、`formalWindow`、`formalM1GlGateRunOnRealGames`（布尔原值）、`reportRevision`、`browserVersion`、`gpuBackend`、`scenarioPassSummary`、`localMockSummary`（`mode`/`executionMode`/`pass`/`windowValid`/`browserStarted`/`sectionCount`/`sectionPassCount`/`sections` 各分区 `pass` 布尔）、`scenarios`（A 的断言通过计数与 `glErrorAfterA`，B 的 `maxDelta`/`deltaGt4Pixels`/`maxBoxDelta`/`verticesExactEqual`/`sceneHashEqual` 等，C 的非正式窗开销参考值与 `isReferenceOnlyNotHardGatePass`，D 的 Node/浏览器负例拒绝计数与正例通过计数）、`unitTests`（`exitCode`/`tests`/`pass`/`fail`/`skipped`/`browserStarted`）。
    - `caveats`：必须明确写出「本报告验证 GL 计数包装器与裁决器自检；`formalM1GlGateRunOnRealGames` 为 `<源 JSON 实读布尔值>`，不代表真游戏 M1 GL 四档硬门已通过」；并说明 `windowValid=false`、`formalWindow=false`、`chromeLockHeld=false`（仅持远端共享锁、SwiftShader 软件光栅）、四档硬门阈值（≤40/≤120/≤45/≤100，mean 与 median 双达标）未在真游戏正式窗验收、`beginUiPass` 需真游戏渲染边界配合接入。
11. **`lk2-prebake-sections`**（无 `phase` 字段，独立可选）：
    - 源：`reports/lk2-prebake/lk2-prebake-results.json`（必需触发源，存在才追加、缺失跳过）、`reports/lk2-prebake/manifest.json`（可选，存在则一并复制）与 `reports/lk2-prebake/LK2-PREBAKE-REPORT.md`（可选）。
    - raw 存放（仅文本 JSON/MD，LF 规范化）：`data/raw/experiments/lk2-prebake/lk2-prebake-results.json`、`data/raw/experiments/lk2-prebake/manifest.json`（若存在）、`data/raw/experiments/lk2-prebake/LK2-PREBAKE-REPORT.md`（若存在）。**严禁复制 `bin/` 下 `.air1` 二进制**，保持看板仓库轻量。
    - `status`：源 JSON `pass === true` 时为 `"prototype-measured"`；否则为 `"pending"`。
    - `metrics`：`pass`、`bakerVersion`、`browserLaunchedAtAll`/`browserLaunchedOnWindows`、`totals`（`gameCount`/`templateCount`/`nodeCount`/`varint5SlotCount`/`componentSlotCount`/`lk2TemplatesBlobBytes`/`air1PackageCount`）、`missingM0aTemplateCount`、`sections`（`SEC_LK2_TEMPLATES`/`SEC_LK2_FRAME_DIR`/`SEC_LK2_VARINT5_SLOTS` 的 `sectionType` 与 `elementStride`）、`containerFlagHasLk2Blob`、`frameKind`、`hashes`、`externalRoots`（`wasmRelativePath`/`wasmByteLength`/`wasmSha256`/`m0aReportRelativePath` 等，路径脱敏）、`air1Packages`（每包字节数、帧数、槽数、`hasLk2BlobFlag`/`hasAllLk2Sections`/`strideOk`/`m27LoaderValidatePass`/`pass` 等布尔）、`wasmVerification`（本机 Node wasm 直接帧/合并包/逐游戏 `passCount`/`totalFrames`/`maxDeltaOverall` 与远端 Linux Node wasm 各包结果）、`lk2InstanceVerification`（固定池实例化 `pass`、基线盒保持、父指针正确、`finalHighWater`）、`testRunSummary`（baker 测试与 audit `npm test` 计数）。
    - `caveats`：写明外部根依赖（外部只读 `layout_kernel.wasm` 与只读游戏源码/M0a 报告，看板只展示落盘结果不重跑 wasm）、纯 Node + WebAssembly 无浏览器计时口径、`.air1` 二进制未内嵌看板、`compileAir1Package`/`verifyCompiledPackage`/`src/ir-loader` 对 `0x0011`–`0x0013` 尚未原生登记的缺口、仅烘焙 default 静态初始拓扑变体与等长 `tree_key`（`ir:l2:_`）约束。
12. **`state-patches-bake`**（无 `phase` 字段，独立可选）：
    - 源：`reports/state-patches/state-patches-results.json`（必需触发源，存在才追加、缺失跳过）与 `reports/state-patches/STATE-PATCHES-REPORT.md`（可选）。
    - raw 存放（仅文本 JSON/MD，LF 规范化）：`data/raw/experiments/state-patches/state-patches-results.json` 与 `data/raw/experiments/state-patches/STATE-PATCHES-REPORT.md`。**不复制 `air1/` 子目录二进制**，也不复制 `state-patches-chrome-computed.json` 中间数据。
    - `status`：全部夹具满足幂等 `passRate===1`、Chrome 反向自检 `passRate===1`、M14 热路径逐字节与脏区间一致、`air1.verifyCompiledPackageValid===true` 时为 `"prototype-measured"`；否则为 `"pending"`。
    - `metrics`：`totals`（`fixtureCount`/`totalCombinations`/`totalRandomSequences`/`totalSequenceApplications`/`totalReverseCheckedStates`/`totalReverseComparedFields`/`overallChromeReversePassRate`/`hotPathOracleComparedPairs`）、`invariants`（`idempotentMutableFullCoverage`、`missingFieldFallback`、`patchStrideBytes`、`dirtyClassBits`）、`fixtureCount`、`skippedPropertyCount`/`skippedVaryingPropertyCount`/`skippedPropertiesSummary`（每项 `property`/`variesAcrossStates`/`fixtureCount`/`varyingFixtureCount`/`reason`）、`idempotencyMismatchesTotal`、`allIdempotencyPass`/`allChromeReversePass`/`allHotPathOracleMatch`/`allAir1VerifyPass`/`totalAir1Bytes`、`fixtures[]`（每夹具 `idempotency`/`chromeComputedReverseCheck`/`hotPathVsM14Oracle`/`air1` 摘要指标）。
    - `caveats`：「100% 自检通过」仅限已映射进 `mutableFieldNames` 的实例字段集合（含随状态变化仍跳过的 `background-image`/`box-shadow`/`filter` 等属性说明）、采集时禁用 transition/animation 不含过渡中点语义、`field-mapper` 未合入说明、远端锁内正确性采集非计时门、`air1/` 二进制未内嵌看板。
13. **`font-bake-metrics`**（无 `phase` 字段，独立可选）：
    - 源：`reports/font-bake/font-bake-results.json`（必需触发源，存在才追加、缺失跳过）、`reports/font-bake/font-bake-manifest.json`（可选，存在则一并复制）与 `reports/font-bake/FONT-BAKE-REPORT.md`（可选）。
    - raw 存放（仅文本 JSON/MD，LF 规范化）：`data/raw/experiments/font-bake/font-bake-results.json`、`data/raw/experiments/font-bake/font-bake-manifest.json`（若存在）、`data/raw/experiments/font-bake/FONT-BAKE-REPORT.md`（若存在）。**严禁复制 `.fbm1` 二进制文件**。
    - `status`：源 JSON `totals.overallPass === true` 且 `summary.allWidthPass === true`、`summary.allGenerationPass === true` 且全部 `records[].checks.pass === true` 时为 `"prototype-measured"`；否则为 `"pending"`。
    - `metrics`：`summary`（`allWidthPass`/`allGenerationPass`/`maxErrorAcrossAllRecordsPx`/`maxP95AcrossAllRecordsPx`）、`totals`（`fileCount`/`totalBytes`/`totalKB`/`allWidthPass`/`allGenerationPass`/`overallPass`）、`recordCount`/`recordPassCount`/`widthPassRecordCount`/`generationPassRecordCount`/`allChecksPass`、`maxStress5000MaxPx`（5000 条压力串各记录 `max` 最大值）、`minAdvanceCount`/`maxExcludedCodePointCount`、`manifest`（字符集码位数、抽样参数、`metricsRevInitial` 等，缺 manifest 时 `present: false`）、`records[]`（每记录 `id`/`fontKeyId`/入选与剔除码位数/`widthError`/`targetWidthMaxPx`/`naiveAdvanceOnlyMaxPx`/`stress5000`/`checks` 布尔指标）。
    - `caveats`：明确 `.fbm1` 二进制未内嵌看板（仅链 JSON/MD/manifest）；说明宽度/代次指标为远端 Chromium 140【实测】，而 M1 启动 ~2ms 抽样命中率在目标真机/Windows 上仍属【未证实待验】；说明通用标点跨 script 上下文切换导致的剔除码位与未收录码位显式 miss（`undefined`）回退契约、非零 `letterSpacing` 下 tracking 对 kern 的影响。

### 6.2 顶层 `m0b` 节点（可选）

只要 §2 的任一额外报告源存在，`report.json` 顶层就包含 `m0b` 节点（放在 `m0a` 之后、`experiments` 之前）。若三款 M0b 文件都不存在（包括仅出现新增 5 条可选源而 M0b 报告不存在的情况），`m0b` 节点本身记录空状态（`evidenceStatus: "pending"`、游戏条目 `status: "pending"`、`summary` 含「未运行/待实测」、`raw.*: null`）。

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `evidenceStatus` | string | `"measured"`（两款游戏 runtime JSON 齐备）/ `"partial"`（部分 JSON 或仅 MD）/ `"pending"`（无 M0b 文件） |
| `status` | string | `"prototype-measured"` 或 `"pending"`（与 `m0b-runtime-sampling` 实验项一致） |
| `summary` | string | 整体摘要（说明实测覆盖与未测计时硬门的边界） |
| `source` | object | `{ rootLabel: "../audit/reports/m0b", files: [{ rel: "../audit/reports/m0b/…", sha256, raw }] }`：每个已存在源文件的相对标签、完整 sha256（LF 规范字节）与 `?v=` 指针 |
| `raw` | object | `{ clashRoyale, boxhead, md }`：各键为 `data/raw/m0b/<文件名>?v=<sha10>`；对应源文件不存在时为 `null` |
| `games` | object | `{ "clash-royale": <gameSummary>, "boxhead": <gameSummary> }`（键固定为游戏 id，恒有这两项） |
| `aggregate` | object | `expectedGames(2)`、`measuredGames`、`stepsTotal`、`stepsPassed`、`stepsCompletionRate`、`domWriteCalls`、`domWriteChanged`、`domWriteChangeRate`、`dataQualityOkCount`（跨游戏求和） |
| `caveats` | string[] | 合并两款游戏及缺文件的局限说明（已做路径脱敏） |

`m0b.games["clash-royale"]` / `m0b.games["boxhead"]` 结构（**自适应提取函数 `summarizeM0bGame`**，缺失字段一律降级为 `null` / `{}` 而不抛错）：

- `gameId`、`schemaVersion`、`status`（单款 JSON 存在为 `"prototype-measured"`，缺失为 `"pending"`）、`evidenceStatus`（`"measured"` / `"pending"`）、`raw`（单款 JSON 指针或 `null`）、`summary`（中文实测摘要）、`caveats`（源 `samplingScope.caveats` + `disclaimer`，合并去重并脱敏）。
- 单款缺失时其余结构为：`metrics: null`，`summary` 写明「未运行/待实测」。
- `metrics`（核心平铺指标，便于卡片/KPI 直接读取）：
  - `stepsTotal`、`stepsPassed`、`stepsCompletionRate`（`steps` 数组中 `ok===true` 或 `pass===true` 或 `status ∈ {pass,passed,ok}` 的项计为通过）；
  - `domWriteCalls`、`domWriteChanged`、`domWriteChangeRate`；
  - `innerHtmlCalls`、`innerHtmlChanged`；
  - `componentMatchedWriteShare`、`anyTemplateMatchedWriteShare`；
  - `l1CallShare`、`l2CallShare`、`l3CallShare`。
- `sampling`：`stepsTotal`、`stepsPassed`、`stepsCompletionRate`、`failedSteps`（未通过步骤名数组）、`flowOk`、`flowError`、`durationMs`、`viewport`（字符串 `"390x844"` 或由 `{width,height}` 拼成）、`devicePixelRatio`。
- `domWrites`（DOM 写调用总数 vs 实际变更数）：
  - `{ calls, changed, unchanged, changeRate, source }`；
  - 自适应优先级：① `domWrites.calls` / `domWrites.totalCalls`（备选顶层简化结构）→ ② `tierEstimate.totals.wrappedCalls`（或 `classifiedCalls`/`calls`，包装器全量写调用口径）→ ③ 累加 `runtimeCapture.counters` 各写入 API（`innerHTML`/`insertAdjacentHTML`/`createElement(NS)`/`appendChild`/`insertBefore`/`removeChild`/`replaceChildren`）+ `textContent`/`styleSetProperty`/`setAttribute`/`removeAttribute` + `classList`（`calls` 直取或 `add/remove/toggle/replace` 求和）的 `calls` 与 `changed`；`source` 标明口径来源。
- `innerHtml` / `insertAdjacentHtml`：对应 `runtimeCapture.counters.*`（或顶层同名对象）的 `{ calls, changed, unchanged, empty, truncated }`。
- `writesByApi`：按 API 名（`innerHTML`、`insertAdjacentHTML`、`createElement`、`appendChild`、`textContent`、`style.setProperty`、`setAttribute`、`classList` 等）列出 `{ calls, changed }`，便于拆分查看。
- `mutationObserver`：`runtimeCapture.mutations` 的数值计数（`records`/`addedNodes`/`removedNodes`/`addedElements`/`removedElements`/`addedTexts`/`removedTexts`/`attrMutations`/`charDataMutations`/`bucketPushed`/`bucketOverwritten`）。
- `attribution`（innerHTML 模板形态归因）：
  - `totals`：`capturedMarkupWrites`、`parseableWrites`、`unparseableWrites`、`parsedElementNodes`、`parseableWriteShare`、`unparseableWriteShare`；
  - `ringCoverage`：`markupRecordsInRing`/`totalMarkupCalls`/`ringCapacity`/`ringOverwritten`/`capturedAllMarkupCalls`；
  - `coverage`：`exactComponent`、`componentMatched`、`anyTemplateMatched`、`unmatched`、`unparseable` 各自的 `writes`/`nodes`/`writeShare`/`nodeShare`（某层级只有占比数字时也包成 `{ writeShare }`）；
  - `tierCounts`：五个归因层的 `{ writes, nodes, writeShareOfCaptured, nodeShareOfParsed }`；
  - `unparseableByReason`：各原因计数字典；
  - `topShapes`：从 `attribution.runtimeShapes`（备选 `topShapes`）按 `nodes`（或 `nodeWeight`）降序取前 5，每项 `{ rank, componentShapeKey, signature, elementCount, instances, nodes, nodeShareOfParsed, matchedTemplateSourceIds }`（`matchedTemplateSourceIds` 取前 3，元素为 `{ key, count }` 或 `{ key, count:null }`）；
  - `topConcentration`：`top1NodeShare` / `top5NodeShare` / `top10NodeShare`（Top-N 节点数之和 ÷ `parsedElementNodes`）。
- `tierEstimate`（L1/L2/L3 估算占比）：
  - `{ label（默认 "【估算】"）, scopeNote, totals（wrappedCalls/wrappedChanged/classifiedCalls/classifiedChanged/l1Calls…l3Changed）, tiers: { L1, L2, L3 }, unclassified, conservation }`；
  - 每个 `tiers.L*` 为 `{ calls, changed, shareOfCalls, shareOfChanged }`：优先取源 `tierEstimate.tiers.L1/L2/L3` 的占比字段，缺失时按 `calls / (classifiedCalls || wrappedCalls)`、`changed / (classifiedChanged || wrappedChanged)` 计算（也兼容小写 `l1`/`l2`/`l3` 键名）。
- `health`：`pageErrorCount`、`consoleErrorCount`、`dataQualityOk` 与 `consistency` 布尔核验字典（支持 `consistency.*` 或 `errors.pageErrors` 数组长度回退）。

**路径脱敏**：所有进入 `report.json` 的字符串字段（summary、caveats、flowError、shape signature、sample reasons 等）均经 `sanitizeText` 处理——把本次 `auditRoot` 绝对路径替换为 `<audit-root>`，盘符路径（`C:/…`、`D:\…`）替换为 `<abs-path>`，`http(s)://host:port/` 来源替换为 `<local-origin>/`（不泄漏本机端口与机器目录）；并限制字符串最大长度防止异常长文本撑爆报告。`raw` 中的 URL 与 `sourceRel` 本来就是相对路径，不脱敏也不受影响。原始报告字节只在 `data/raw/` 原样保留。

### 6.3 源 JSON 损坏时的行为

基础 M0a 源（`m0a-results.json`、`typora-baseline.json`）校验保持原规则不变。扩展源若**文件存在但不是合法 JSON**，`refresh` 抛出明确中文错误（`额外报告 JSON 不是合法 JSON：<相对路径>`）并非零退出，不静默吞掉坏报告；若文件**不存在**则按「未运行/待实测」或「跳过」规则处理。

### 6.4 `renderingComparison` 渲染比对节点（可选顶层字段）

供看板「渲染比对」栏目消费（UI 并排对比由 UI 固定追加，不在数据中放 `compare` 视图）。`schemaVersion` 仍为 `"audit-lab-1"`（追加式可选字段，向后兼容）。字段结构严格如下：

```json
{
  "title": "渲染比对",
  "summary": { "total": 225, "pass": 219, "fail": 2, "unmarked": 4, "groupCount": 6 },
  "groups": [{ "key": "text-pixel-gate", "label": "文字像素门（Text Pixel Gate）", "sourceRel": "../audit/reports/text-pixel-gate/text-pixel-gate-results.json", "caseCount": 10, "passCount": 10, "failCount": 0, "unmarkedCount": 0, "note": "…" }],
  "cases": [{
    "id": "text-pixel-gate/dpr1/timer-l1-step",
    "group": "text-pixel-gate",
    "title": "固定槽位计时器 L1 更新（2:59 → 2:58） · DPR1",
    "pass": true,
    "reason": null,
    "views": [{ "key": "reference", "label": "Chrome 基准", "src": "data/raw/…?v=<sha10>" }],
    "metrics": [{ "label": "paint（变更像素占比）", "display": "0（上限 0.005）", "tone": "good" }],
    "caveats": ["…"],
    "sources": [{ "sourceRel": "../audit/reports/…", "sha256": "<64位hex>", "raw": "data/raw/…?v=<sha10>" }]
  }]
}
```

- `summary.pass` / `fail` / `unmarked` 按 `case.pass === true` / `false` / `null` 统计，三者之和恒等于 `total`；`groups[]` 的 `passCount` / `failCount` / `unmarkedCount` 与成员 case 同口径，`groupCount` 为分组数。各分组 `caseCount` 必须与成员数一致。
- `cases[]` 按固定分组顺序排列且每组内按 `id` 固定升序、`groups[]` 按固定分组顺序（`text-pixel-gate` → `pixel-gates` → `pixel-gates-updated` → `batch-prototype-initial` → `batch-prototype-updated` → `switch-lab`（组内按 `number` 升序，无 number 时按 id）），不依赖文件系统遍历顺序；图片/文件列表先排序再处理。
- `views[]` 每项 `src` 为 `data/raw/…?v=<内容 sha256 前 10 位>` 相对指针（沿用现有 raw url 生成方式），`label` 为中文视图名。每 case 最多一个 `reference`、一个 `candidate`、可选一个 `diff`；若某源有多个候选，数据侧拆为多个 case（像素门逐 pipeline 拆分即是此规则）。
- `metrics[]` 只放源 JSON 已有指标的真实值：`display` 为带单位/上限说明的字符串（如 `0.0185%`、`61 px`、`0（上限 0.005）`），不伪造空值或占位符；`tone` 仅按源阈值或源 pass 布尔判定（`good`/`bad`），源未给阈值时一律 `neutral`，不自造硬门阈值。
- `sources[]` 列对应源 JSON/MD/PNG 的相对标签（`../audit/reports/…`）+ 完整 sha256 + raw 指针；`src` / `metrics` / `caveats` / `sources` 等结构化展示字段禁止盘符路径与 POSIX 机器绝对路径（`/usr/`、`/home/`、`/tmp/` 等）。`data/raw/` 中的原样副本可保留源文件原字节（含源内机器路径），结构化字段必须已脱敏。
- 确定性：不写运行期时间、随机数或机器绝对路径；连续两次 `node tools/refresh.mjs` 后 `data/report.json` 与全部 `data/raw/` 逐字节一致（`test/render-compare-data.test.mjs` 以临时目录两次刷新快照对比验证）。

分组口径（与 UI mission 的共享契约一致）：

1. **`text-pixel-gate`**：源 `reports/text-pixel-gate/text-pixel-gate-results.json`（+ `TEXT-PIXEL-GATE-REPORT.md`）。每 `(DPR, 场景)` 一条，共 2×4=8 条；`views` 按源 `perDpr.<dpr>.scenarioImageFiles.<id>` 取 `chromeTarget`（label「Chrome 基准」）/ `l1Updated`（label「Audit L1 文字」）/ `diff`（label「差异图」，存在才放）。`pass` 取 `comparisons.l1UpdatedVsChromeUpdated.summary.pass`；`metrics` 取同 summary 的 `paint`/`blob`/`ink`/`inkMass`/`maxBoxDeltaPx` 与源 `thresholds`（`paintMax`/`blobMax`/`inkMax`/`inkMassMax`/`boxTolerancePx`）、各子项 `*Pass` 布尔定 tone。另：`negativeControls.<dpr>.shift2px` 若对应 `dpr<N>-negative-shift2px-diff.png` 存在，单列一条负对照 case（仅 diff 视图，`pass` 取 `rejected`，语义为「注入错误被拒绝」），共 2 条。PNG/JSON 复用现有已登记的 `data/raw/experiments/text-pixel-gate/` 副本，不重复复制。
2. **`pixel-gates`（base）/ `pixel-gates-updated`（updated）**：源分别为 `reports/pixel-gates/pixel-gates-results.json` 与 `reports/pixel-gates/updated/pixel-gates-results.json`，与 §6 无 experiments 条目（像素门此前未单列实验卡）。每 `(DPR, pipeline)` 一条，`pipeline ∈ irOriginal / irAlignedTemplate / oldPipeline`（label 依次「IR 原模板」/「IR 对齐模板」/「旧管线」）；`views` 为 `reference`（同状态同 DPR 的 `chrome-fixture.png`，label「Chrome 基准」）、`candidate`（源 `files.image`）、`diff`（源 `files.vsChromeDiff`，label「差异图（vs Chrome）」；绝不用 `-vsOld-diff`）。`pass` 为官方 `vsChrome.pass` 与内部 `irVsOld.pass` 两门合取（旧管线无 `irVsOld` 时只看官方门；任一门为 `false` 即 `false` 并写 `reason`，全部缺失才 `null`）。`metrics` 取官方门（`paint`/`blob`/`maxBoxDeltaVsChrome`，上限取 `config.officialThresholds`）、内部停稳门（`irVsOld.deltaGt4Pixels`/`maxDelta`，上限取 `config.irVsOldThresholds`）与仅披露项（`nonEdgeMaxDelta`、未涂白 `maxDeltaReference`/`rawDiffGt4Pixels`、`drawCallsTotal`，tone `neutral`）。非文本夹具的 `ink`/`inkMass=notApplicable` 不进 metrics（避免伪造空值），图注由 caveats 说明。`group.note` 与 caveats 标注数据版本（base 主报告状态 vs updated 补充复跑状态），两组不混同。新复制到 `data/raw/render-compare/pixel-gates/`（不放 `screenshots/` 目录，外层根 `.gitignore` 忽略 `screenshots/`）并登记 `pixel-gates-results.json` 与 `PIXEL-GATES-REPORT.md`（存在时）raw 副本；未被选用的 `-vsOld-diff.png` 不复制。
3. **`batch-prototype-initial` / `batch-prototype-updated`**：源 `reports/m1/batch-prototype.json`（+ `BATCH-PROTOTYPE-REPORT.md`），复用现有 `data/raw/experiments/m1/` 已收的 `batch-prototype/dpr1|dpr2/{fixture,prototype,diff}{,-updated}.png`，不重复复制。每 DPR 一条 × 两状态共 4 条；`views` 按源 `dpr.<n>.screenshots` 取 `fixture*`（label「fixture 基准（Chrome 参照页）」）/ `prototype*`（label「WebGL2 批原型」）/ `diff*`（label「差异图」）。源报告以同机 Chrome 渲染的 `fixture.html` 为参照（不是原版游戏 golden），故 label 不误称裸「Chrome 基准」以外的含义。源 `summary.pixelDiff`（回退 `dpr.<n>.diff`）未设像素差硬门布尔，故 `pass: null` + 固定 `reason` 说明未判定，`metrics`（`paintDiffRatio` 百分比、`diffGt4Pixels`、`maxDelta`、连通块数/最大块、`pixelmatchCount`）tone 一律 `neutral`。

4. **`switch-lab`**：源为 switch-lab 仓 `data/report.json`（经 `--switch-lab-root` / `SWITCH_LAB_ROOT` 指定，默认探测 `../games/switch-lab`、`../switch-lab` 首个含 `data/report.json` 者；都缺失则整组跳过）。逐 case 一条（当前 199 例），`id` 为 `"switch-lab:" + item.id`，`title` 为 `"#" + item.number + " " + item.id`，`pass` 为 `Boolean(item.pass)`，`reason` 取源 `reason`（通过且源原值为空时为 `null`）。`views` 为原版 Chrome（`reference.png`）/ typora 适配版（`typora.png`）/ 差异图（`typora-diff.png`），标签依次「原版 Chrome」/「typora 适配版」/「差异图」，文件缺失只放存在的并在 caveats 注明「缺失视图（源未提供，未造图）」，绝不造图。`metrics` 取源真实字段：`paint`（百分比，源值×100 保留 4 位小数，上限取 `gate.paintMax` 换算百分比）、`连通块`（`blob` px，上限 `gate.blobMax`）、`墨迹`（`ink`，上限 `gate.inkMax`）、`矩形`（`rects/compared`，`rects>0` 时 tone=`warn` 否则 `good`）、`最大偏差`（`maxDelta` 保留 1 位小数 px，超 `gate.tolerance` 时 `warn` 否则 `good`）；`gate` 从源 `report.gate` 读取，不硬编码阈值。额外可选字段（组内 case 专有）：`number`（源 `item.number`）、`source`（源 `item.source.{html,css,js}` 原样字符串，仅 CRLF→LF 规范化、不截断、不脱敏改写，UI 必须以 textContent 方式渲染）、`worst`（源 `item.worst` 前 6 项，仅留 `{delta,cls,id,path}`，字符经脱敏，`path` 为 DOM 选择器路径原样保留）。PNG 复制到 `data/raw/render-compare/switch-lab/<case-id>/{reference,typora,typora-diff}.png`（原始字节），源 `data/report.json` 按 LF 规范化复制到 `data/raw/render-compare/switch-lab/report.json`；每 case `sources` 至少含该源文件记录（`sourceRel` 固定为 `"Fzcpp/switch-lab data/report.json"`）与三图来源记录。**注意**：`case.source` 是用例源码文本而非机器路径字段，不得用盘符正则误伤 CSS `background:` 后的 `linear-gradient(...)` 等正常文本，本契约的「禁止机器绝对路径」约束适用于 views/metrics/caveats/sources/分组与 worst 等结构化展示字段。分组 `label` 为「switch-lab 判定集（typora 对拍）」，`note` 写明引擎是 typora 对拍原版 Chrome、不是 audit 引擎结果，计数按 cases 实算。

向后兼容：全部渲染源缺失时无 `renderingComparison` 键（如纯 M0a、或只有其他 experiments 源时 `experiments` 布局不变、仅不追加该键）；任一渲染源缺失时对应分组整组跳过（不产空组、不报错），已有分组照常产出。`npm run build` 把 `renderingComparison`（`cases[].views[].src`、`sources[].raw` 等 `data/` 前缀字符串）纳入 raw 指针存在性校验，缺失或越界即报错。

### 6.5 兼容性与版本

- 追加新字段（顶层 `m0b`、`phases[].evidenceStatus` / `evidenceSummary` / `experimentIds`、`experiments[]` 项、顶层 `renderingComparison`，见 §6.4）均保持 `schemaVersion: "audit-lab-1"`；UI 必须忽略未知字段。
- 既有字段（`m0a`、`source`、`phases[].status` 取值集合、`phases` 顺序、`experiments` 在无额外报告时的空数组语义）语义完全不变。
- 只有删除 / 重命名既有必填字段或改变既有字段语义时才递增到 `"audit-lab-2"`，并同步更新 `tools/lib/report.mjs`、本契约与测试。
- `raw` 文件每次 `refresh` 随 `data/` 一起重建；URL 中的 `?v=` 始终等于当前 `data/raw/` 目标文件字节的 sha256 前 10 位，保证内容变更后浏览器不复用旧缓存。

## 7. 确定性、跨平台 LF 与校验

- **规范字节 = 文本 LF / 二进制原字节**：文本源读取后先按 `\r\n?` → `\n` 规范化（`normalizeTextToLf`），其 sha256、`?v=` 与写出的 `data/raw/` 文本全部使用 LF 规范字节；图片按原始字节计算 sha256 / `?v=` 并原样写出。`data/report.json` 序列化为 2 空格缩进 + 换行结尾的 LF；`audit-lab/.gitattributes`（`* text=auto eol=lf`、`*.png binary`）保证 Windows / Linux 检出后工作区与 blob 字节一致。
- `report.json` 不写运行期时间、随机数或机器绝对路径（额外源中的机器路径在写入 `report.json` 前已脱敏）；`source` 与 `m0b.source` 只用相对标签；`data/` 每次全量清空重建，连续两次 `npm run refresh` 的产物逐字节一致。
- **刷新校验**：`refresh` 校验 audit 根存在、`reports/m0a/m0a-results.json` 存在、`M0A-REPORT.md` 存在、`typora-baseline.json` 存在且含 `commit`；M0a JSON 非法、`schemaVersion !== "m0a-static-1"`、`games` 不是 4 款、关键字段缺失或口径常量不符均明确中文报错并非零退出。扩展 JSON 存在但非法时同样明确报错并非零退出。
- **构建校验**：`build` 校验 `data/report.json` 存在且为合法对象（含 `schemaVersion`）；除 `m0a.raw` 外，还递归校验 `m0b.raw`、`m0b.source`、`m0b.games`、`experiments[].artifacts` / `artifactSources[].raw` / `images` / `raw` 以及 `renderingComparison` 中所有 `data/` 开头的相对指针：不得含 `\`、盘符、前导 `/` 或 `..` 路径段，且去 `?v=` 后的文件必须存在于 `site/` 下，缺失或越界即报错。
- **渲染比对测试**：`test/render-compare-data.test.mjs` 覆盖：① 真实完整 `../audit` 下 `renderingComparison` 的分组计数、summary 三计数自洽、每 case 视图 `src` 在磁盘存在且 `?v=` 与字节一致、`label` 非空、`metrics` 非空真实值、结构化字段无盘符/机器绝对路径、连续两次刷新 `data/` 全部文件逐字节一致、`buildSite` 后全部 raw 指针（含渲染比对新增 `render-compare/` 图）在 `site/` 下存在；② 缺源跳过：只有像素门 updated 源时仅产 `pixel-gates-updated` 一组、纯 M0a 时无该键、只有文字门源时仅产文字门一组且 raw 副本保留源原字节（结构化字段仍脱敏）。`data/` 到 `site/data/` 的复制使用 `cpSync(..., { recursive: true })`，完整保留深层目录与 PNG/JPG 二进制。缺少 `index.html` / `app.css` / `app.js`（看板 UI 未就位时）仅告警跳过。
- **测试**：`npm test`（`node --test`）除原有 `refresh` / `build` / `skeleton` / `source-scan` 测试外，新增 `test/multi-report.test.mjs` 覆盖：① 临时目录带 M0b/M1 报告与真实小 PNG 的完整刷新（字段提取、Top 形态排序、L1/L2/L3 占比、raw 副本与 LF 规范化、PNG 原始字节与 `?v=` = sha256 前 10 位、连续两次运行字节一致、`buildSite` 后 `site/` 深路径文件存在）；② 部分缺失（仅 1 款 M0b JSON、仅 M1 MD）时对应实验项 `status: "pending"` 且 summary 含「未运行/待实测」；③ mountIR / divergences / four-blocks 独立存在时接入、缺失时跳过；④ 纯 M0a 临时 audit 根与当前真实 `../audit` 的向后兼容（若真实 `../audit` 含额外报告，向后兼容断言在纯 M0a 临时副本上执行，不要求真实目录永远不变）；⑤ build 对新 raw 指针缺失或越界的报错。
- **新增 5 条可选实验测试**：`test/append-reports.test.mjs` 覆盖：① 真实完整 `../audit` 下 5 张新卡片全部存在、关键指标与源 JSON 实读值一致、`status` 合法、不写 `phase`、所有 `artifacts`/`artifactSources`/`raw` 指针存在且 sha256/`?v=` 匹配 LF 文本副本，且 `data/raw` 不含 `.air1` / `.fbm1` / `air1/` 目录等二进制，M0b / M1 `experimentIds` 与 `evidenceStatus: "measured"` 不变，连续两次 refresh `data/` 全部文件逐字节一致；② 向后兼容（纯 M0a 临时根与纯 `buildReport` M0a-only 输出逐字节一致，只有空目录或孤立 `.air1`/`.fbm1` 时也不触发追加；有原 8 条源而缺新增 5 源 JSON 时仍为原 8 条；部分新增源存在时只追加对应条目）；③ 5 个源 JSON 各自损坏语法或顶层非对象（`null`/数组/数字/字符串）时非零退出并输出「额外报告 JSON 不是合法 JSON / 顶层必须是对象：`<相对路径>`」明确中文错误，删除坏文件后恢复正常。
