# DATA-CONTRACT — audit-lab 数据契约

本文件定义 `data/report.json`（`schemaVersion: "audit-lab-1"`）的字段、语义、确定性规则与后续实验（M0b / M1 / M2 / M3）的扩展约定。实现位于 `tools/lib/report.mjs`（构建）与 `tools/lib/refresh.mjs`（读写），测试位于 `test/refresh.test.mjs`、`test/build.test.mjs`。

## 1. 数据目录

```text
data/
├─ report.json            规范化看板数据（本契约主体），供 M19 看板 UI 读取
└─ raw/
   ├─ m0a-results.json    ../audit/reports/m0a/m0a-results.json 原样副本
   └─ M0A-REPORT.md       ../audit/reports/m0a/M0A-REPORT.md 原样副本
```

- `data/` 由 `npm run refresh` 全量重建（先清空再写入）；**不要手改**，改收集器后重跑。
- `data/`（含 `data/raw/`）必须提交入库；`site/data/` 由 `npm run build` 从 `data/` 递归复制。
- 后续阶段的原始报告同样以「原样副本」存放在 `data/raw/`（文本按 LF 规范化，见 §3），文件名保持稳定并在 `report.json` 中以相对指针引用。
- 仓库内 `audit-lab/.gitattributes` 声明 `* text=auto eol=lf`（二进制 `*.png binary`），确保 Windows 与 Linux 检出后的工作区与 blob 都是 LF，与 `data/raw/` 的规范字节一致。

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
  "experiments": []
}
```

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `schemaVersion` | string | 固定 `"audit-lab-1"`；追加式扩展保持版本不变，破坏性变更才递增 |
| `generatedAt` | string | 取源报告 M0a 的 `generatedAt`（`YYYY-MM-DD`），**不使用运行期时间**，保证重复运行字节一致 |
| `generatedAtPolicy` | string | 生成日期口径说明 |
| `source` | object | 来源块（generatedFrom 信息）：相对路径标签 + sha256 + 基线 commit，详见 §3 |
| `methodSummary` | string | 源报告的方法摘要（纯静态扫描、不跑浏览器等） |
| `methodology` | object | 源报告完整方法论：`productionSource`、`innerHtmlAccounting`、`templateSourceId`、`shapeKeys`、`slots`、`weights`、`coverage`、`loopBoundEstimate`、`cssDeps`、`gate`、`limitations` 等 |
| `phases` | array | 阶段概览，固定顺序 `M0a`、`M0b`、`M1`、`M2`、`M3`，详见 §4 |
| `m0a` | object | M0a 静态组件模板审计数据，详见 §5 |
| `experiments` | array | 后续阶段实验记录扩展位；当前为 `[]`，约定见 §6 |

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

**规范字节（LF）**：`refresh` 读取文本源（`m0a-results.json`、`M0A-REPORT.md`、`typora-baseline.json`）后，统一先做 `\r\n` 与孤立 `\r` → `\n` 的 LF 规范化（实现见 `tools/lib/util.mjs` 的 `normalizeTextToLf`）。`sourceResultSha256`、`sourceReportMdSha256`、`raw` 指针中的 `?v=`（sha256 前 10 位）以及写入 `data/raw/` 的文件字节全部基于这份 LF 规范字节；`data/report.json` 与 `data/raw/*` 一律为 UTF-8 + LF，不含 `\r`。仓库 `audit-lab/.gitattributes` 声明 `* text=auto eol=lf`（`*.png binary`），因此 Windows（`core.autocrlf=true`）与 Linux 检出的工作区与 blob 字节一致，`npm run refresh` 在任意平台产出逐字节相同的结果。

## 4. `phases`（阶段数组）

固定顺序：`M0a`、`M0b`、`M1`、`M2`、`M3`。每项至少包含：

| 字段 | 类型 | 语义 |
| --- | --- | --- |
| `id` | string | `"M0a"` \| `"M0b"` \| `"M1"` \| `"M2"` \| `"M3"` |
| `name` | string | 阶段中文名 |
| `status` | string | `"done"` \| `"pending"`（后续可追加 `"in-progress"`；UI 按未知状态降级展示） |
| `summary` | string | 一句话状态 / 目标说明 |
| `gateTarget` | string（pending 阶段） | 统一门目标摘要（取自 `audit/docs/06-QUALITY-GATES-AND-MILESTONES.md` 等） |
| `gateSource` | string | 目标 / 结论出处（相对 `audit/` 的文档路径） |
| `gate` | object（done 阶段） | `{ rule, thresholds, mostConservativeTop50TemplateSourceId, verdictCode, verdict }` |
| `metrics` | object（done 阶段） | M0a 关键计数：`games`、`innerHtmlAssignmentCount`、`innerHtmlExtractedCount`、`innerHtmlNonLiteralCount`、`htmlFragmentCount`、`childTemplateCount`、`templateSourceIdGroups`、`componentShapeKeyGroups`、`tagShapeKeyGroups`、`mostConservativeTop50TemplateSourceId`、`verdictCode`、`verdict`、`perGameVerdictCounts` |
| `experimentIds` | string[]（可选） | 关联 `experiments[]` 中同阶段实验的 `id`；缺失视为 `[]` |

M0a 当前为 `done`（4 游戏 / 47 赋值点 / 45 模板组 / 统一门 `continue-component-ir`）；M0b、M1、M2、M3 为 `pending`，各附统一门目标摘要，待对应实验数据接入后更新 `status` 并补充 `metrics` / `gate` / `experimentIds`。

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

## 6. 后续扩展约定（M0b / M1 / M2 / M3）

### 6.1 `experiments` 数组

后续实验（M0b 运行时采样、M1 显式 mountIR 原型、M2 真游戏 opt-in、M3 规模化 / wx）以追加方式写入顶层 `experiments` 数组。每条建议结构：

```json
{
  "id": "m0b-runtime-sampling-20261224",
  "phase": "M0b",
  "title": "运行时 MutationObserver 覆盖采样",
  "status": "done",
  "updatedAt": "2026-12-24",
  "summary": "一句话结论（保留诚实局限）",
  "metrics": { "gameCount": 4, "sampledNodes": 0 },
  "gate": { "target": "…", "passed": true, "details": "…" },
  "raw": {
    "report": "data/raw/m0b-runtime.json?v=<sha10>",
    "summary": "data/raw/M0B-REPORT.md?v=<sha10>"
  }
}
```

- `id`：全局唯一、稳定（建议 `<phase>-<topic>-<YYYYMMDD>`）；`phase` 对应 `phases[].id`。
- `status`：`"pending"` \| `"done"` \| `"blocked"` \| `"superseded"`。
- `metrics` / `gate` 结构由各阶段自定义，但必须保留真实口径与局限性说明，禁止美化或改写门禁结论。
- `raw`：同样使用 `data/raw/<文件名>?v=<sha10>` 相对指针；原始报告原样复制进 `data/raw/`，并在 `report.json` 中记录文件 sha256（可放在实验项或 `source` 扩展字段中）。

### 6.2 `phases[]` 扩展

- 阶段完成时将对应 `phases[]` 项的 `status` 由 `pending` 改为 `done`，补充 `metrics`、`gate` 与 `experimentIds`（引用 `experiments[].id`）；保留原 `id` / `name` / `summary` 字段名。
- 新增阶段时在 `phases` 末尾追加（保持 M0a→M3 顺序），并同步更新 `DATA-CONTRACT.md` 与测试。

### 6.3 兼容性与版本

- 追加新字段、新 `experiments` 项、新 `phases` 项均保持 `schemaVersion: "audit-lab-1"`；UI 必须忽略未知字段。
- 只有删除 / 重命名既有必填字段或改变既有字段语义时才递增到 `"audit-lab-2"`，并同步更新 `tools/lib/report.mjs`、本契约与测试。
- `raw` 文件只增不改：需要更新报告时用新文件名或重跑 `refresh` 重新计算 `?v=`，保证浏览器不会复用旧缓存。

## 7. 确定性、跨平台 LF 与校验

- **规范字节 = LF**：文本源读取后先按 `\r\n?` → `\n` 规范化（`normalizeTextToLf`），sha256、`?v=` 与写出的 `data/raw/*` 全部使用 LF 规范字节；`data/report.json` 序列化为 2 空格缩进 + 换行结尾的 LF；`data/**`、`tools/**`、`test/**` 等文本统一 LF，由 `audit-lab/.gitattributes`（`* text=auto eol=lf`）保证 Windows / Linux 检出后工作区与 blob 字节一致。`report.json` 不写运行期时间、随机数、机器绝对路径；`source` 只用相对标签；`data/` 每次重建，连续两次 `npm run refresh` 的产物逐字节一致（测试覆盖，并在 LF 规范化临时副本中验证与工作树生成结果逐字节一致）。
- **刷新校验**：`refresh` 校验 audit 根存在、`reports/m0a/m0a-results.json` 存在、`M0A-REPORT.md` 存在、`typora-baseline.json` 存在且含 `commit`；JSON 非法、`schemaVersion !== "m0a-static-1"`、`games` 不是 4 款、关键字段缺失或口径常量不符均明确中文报错并非零退出。
- **构建校验**：`build` 校验 `data/report.json` 存在且为合法对象（含 `schemaVersion`）、`m0a.raw` 相对指针存在于 `site/`；缺少 `index.html` / `app.css` / `app.js`（M18 过渡期）仅告警跳过。
- **测试**：`npm test`（`node --test`）覆盖真实 `../audit` 数据刷新确定性（对规范 LF 字节求哈希、已提交 `data/raw/*` 与 `report.json` 无 `\r` 且哈希 / `?v=` 严格一致）、错误分支、默认 / 环境变量 / CLI 优先级、build 临时夹具（缺报告、哈希重写与左边界、递归复制、可选文件缺失、raw 指针校验、CLI 守卫）、骨架文件与源码扫描（无动态代码执行 / 浏览器 API / 第三方导入）。
