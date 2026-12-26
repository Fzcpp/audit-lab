import { sha256Hex } from "./util.mjs";

export const REPORT_SCHEMA_VERSION = "audit-lab-1";
export const M0A_SCHEMA_VERSION = "m0a-static-1";
export const M0A_GAME_COUNT = 4;
export const CUTOFFS = [10, 20, 50];
export const WEIGHT_SCHEMES = ["estimated", "occurrence", "lowerBound"];
export const KEY_NAMES = ["templateSourceId", "componentShapeKey", "tagShapeKey"];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const clone = (value) => structuredClone(value);

function validateCoverageByKey(coverageByKey, label, fail) {
  if (!isObject(coverageByKey)) fail(label + " 缺失");
  for (const keyName of KEY_NAMES) {
    const byScheme = coverageByKey[keyName];
    if (!isObject(byScheme)) fail(label + "." + keyName + " 缺失");
    for (const scheme of WEIGHT_SCHEMES) {
      const entry = byScheme[scheme];
      if (!isObject(entry)) fail(label + "." + keyName + "." + scheme + " 缺失");
      if (!isFiniteNumber(entry.groupCount)) fail(label + "." + keyName + "." + scheme + ".groupCount 必须是数字");
      if (!isObject(entry.coverage)) fail(label + "." + keyName + "." + scheme + ".coverage 缺失");
      for (const cutoff of CUTOFFS) {
        if (!isFiniteNumber(entry.coverage[String(cutoff)])) {
          fail(label + "." + keyName + "." + scheme + ".coverage." + cutoff + " 必须是数字");
        }
      }
    }
  }
}

export function validateM0aResults(results) {
  const fail = (message) => {
    throw new Error("m0a-results.json 校验失败：" + message);
  };

  if (!isObject(results)) fail("顶层必须是对象");
  if (results.schemaVersion !== M0A_SCHEMA_VERSION) {
    fail("schemaVersion 必须为 " + M0A_SCHEMA_VERSION + "，实际为 " + JSON.stringify(results.schemaVersion));
  }
  if (!isNonEmptyString(results.generatedAt)) fail("generatedAt 缺失");
  if (!isNonEmptyString(results.methodSummary)) fail("methodSummary 缺失");
  if (!isObject(results.methodology)) fail("methodology 缺失");
  if (!isNonEmptyString(results.methodology.gate)) fail("methodology.gate 缺失");
  if (!Array.isArray(results.methodology.limitations) || results.methodology.limitations.length === 0) {
    fail("methodology.limitations 必须是非空数组");
  }
  if (!isObject(results.methodology.weights)) fail("methodology.weights 缺失");

  if (!Array.isArray(results.games) || results.games.length !== M0A_GAME_COUNT) {
    const actual = Array.isArray(results.games) ? results.games.length : typeof results.games;
    fail("games 必须为 " + M0A_GAME_COUNT + " 款，实际 " + actual);
  }

  const ids = new Set();
  for (const game of results.games) {
    if (!isObject(game)) fail("games 元素必须是对象");
    if (!isNonEmptyString(game.id) || !/^[a-z0-9-]+$/.test(game.id)) fail("games 存在无效 id");
    if (ids.has(game.id)) fail("games 存在重复 id：" + game.id);
    ids.add(game.id);
    const label = "games[" + game.id + "]";
    if (!isNonEmptyString(game.gitCommit) || !/^[0-9a-f]{40}$/.test(game.gitCommit)) fail(label + ".gitCommit 必须是 40 位十六进制 SHA");
    if (typeof game.sourceTreeDirty !== "boolean") fail(label + ".sourceTreeDirty 必须是布尔值");
    if (!isNonEmptyString(game.entry)) fail(label + ".entry 缺失");
    if (!isNonEmptyString(game.primaryBuildEntry)) fail(label + ".primaryBuildEntry 缺失");
    if (!Array.isArray(game.htmlFilesRead) || game.htmlFilesRead.length === 0) fail(label + ".htmlFilesRead 必须是非空数组");
    if (!Array.isArray(game.cssFiles)) fail(label + ".cssFiles 必须是数组");
    if (!isFiniteNumber(game.candidateFilesCount)) fail(label + ".candidateFilesCount 必须是数字");
    for (const field of ["contextStats", "innerHtmlStats", "loopBoundSummary", "cssSummary"]) {
      if (!isObject(game[field])) fail(label + "." + field + " 缺失");
    }
    if (!isFiniteNumber(game.innerHtmlStats.innerHtmlAssignmentCount)) {
      fail(label + ".innerHtmlStats.innerHtmlAssignmentCount 必须是数字");
    }
    if (JSON.stringify(game.coverageCutoffs) !== JSON.stringify(CUTOFFS)) {
      fail(label + ".coverageCutoffs 必须为 " + JSON.stringify(CUTOFFS));
    }
    validateCoverageByKey(game.coverageByKey, label + ".coverageByKey", fail);
    if (!isObject(game.m0aConclusion) || !isNonEmptyString(game.m0aConclusion.verdictCode) || !isNonEmptyString(game.m0aConclusion.verdict)) {
      fail(label + ".m0aConclusion.verdictCode/verdict 缺失");
    }
    if (!isFiniteNumber(game.m0aConclusion.mostConservativeTop50TemplateSourceId)) {
      fail(label + ".m0aConclusion.mostConservativeTop50TemplateSourceId 必须是数字");
    }
    if (!isFiniteNumber(game.topListLimit) || !isFiniteNumber(game.topTemplatesTotalAvailable)) {
      fail(label + ".topListLimit/topTemplatesTotalAvailable 必须是数字");
    }
    if (!Array.isArray(game.topTemplates) || game.topTemplates.length === 0) {
      fail(label + ".topTemplates 必须是非空数组");
    }
    for (const item of game.topTemplates) {
      if (!isObject(item) || !isNonEmptyString(item.templateSourceId)) {
        fail(label + ".topTemplates 元素缺少 templateSourceId");
      }
    }
    for (const field of ["componentShapes", "childTemplates", "cssSources", "manifestNotes"]) {
      if (!Array.isArray(game[field])) fail(label + "." + field + " 必须是数组");
    }
  }

  if (!isObject(results.overall)) fail("overall 缺失");
  if (!isObject(results.overall.innerHtmlTotals)) fail("overall.innerHtmlTotals 缺失");
  for (const field of ["innerHtmlAssignmentCount", "htmlFragmentCount", "childTemplateCount"]) {
    if (!isFiniteNumber(results.overall.innerHtmlTotals[field])) {
      fail("overall.innerHtmlTotals." + field + " 必须是数字");
    }
  }
  if (JSON.stringify(results.overall.coverageCutoffs) !== JSON.stringify(CUTOFFS)) {
    fail("overall.coverageCutoffs 必须为 " + JSON.stringify(CUTOFFS));
  }
  validateCoverageByKey(results.overall.coverageByKey, "overall.coverageByKey", fail);
  const overallConclusion = results.overall.m0aConclusion;
  if (!isObject(overallConclusion) || !isNonEmptyString(overallConclusion.verdictCode) || !isNonEmptyString(overallConclusion.verdict)) {
    fail("overall.m0aConclusion.verdictCode/verdict 缺失");
  }
  if (!isObject(overallConclusion.thresholds)) fail("overall.m0aConclusion.thresholds 缺失");
  if (!isFiniteNumber(overallConclusion.mostConservativeTop50TemplateSourceId)) {
    fail("overall.m0aConclusion.mostConservativeTop50TemplateSourceId 必须是数字");
  }
}

function buildPendingPhases() {
  return [
    {
      id: "M0b",
      name: "干净基线重测与自有 harness 奠基",
      status: "pending",
      summary: "在锁定基线上以干净窗重测四块切屏与滚动账本，建成 audit 自有 harness、GL 计数包装器、IR metrics 适配器与像素/盒/DOM 对拍器；用运行时采样验证 M0a 静态预判。",
      gateTarget: "干净窗全项 windowValid=true；新鲜 bundle sha256 与页内回读 100% 核验；负例有牙 100% 拒绝；GL 包装器开/关停稳 delta>4=0 且 maxDelta≤2；kernel_step/measureText 包装计数与预期精确一致；冻结 M1 原型组件集与单槽 ≤0.05ms 批处理计时方法。",
      gateSource: "audit/docs/06-QUALITY-GATES-AND-MILESTONES.md §8"
    },
    {
      id: "M1",
      name: "显式 mountIR API 原型",
      status: "pending",
      summary: "在靶子页通过显式 mountIR API 挂载 IR 组件原型，验证保留态实例合批与槽位 L1 更新，完成 DPR=1/2 双测与对原版 Chrome 对拍。",
      gateTarget: "冷挂载峰值 frameMs ≤20ms；DPR=1/2 双测；定宽数值 HUD 槽 L1 更新 kernel_step=0、measureText=0、单槽 JS ≤0.05ms；盒 ≤0.5px、paint ≤0.5%、blob ≤16、inkMass ≤0.15、ink ≤0.5（golden 仅来自原版 Chrome）；内部两臂停稳 delta>4=0 / maxDelta≤2；真实 GL draw 对战无实时 backdrop ≤40、2 个实时 backdrop ≤120、卡组滚动预烘 ≤45 / 实时 ≤100；卡组滚动 CPU drawMs 均值 实时 ≤2.2ms / 预烘 ≤1.0ms（同报 gpuMs 与帧间隔 p95）。",
      gateSource: "audit/docs/06-QUALITY-GATES-AND-MILESTONES.md §2.3、§8"
    },
    {
      id: "M2",
      name: "真游戏 opt-in 接入",
      status: "pending",
      summary: "首选 clash-royale + boxhead（备选 brick-breaker）通过 opt-in 接入真游戏，不改游戏源码与根仓 gitlink，完成行为与性能双口径对拍。",
      gateTarget: "windowValid=true 下冷卡组峰值 frameMs ≤20–25ms 且点击→完整上屏总墙钟 ≤40–50ms（双口径同时报告）；与原版 Chrome 同源码双跑 P0 行为对拍 100%；9 款游戏安全巡检 pageerror=0；同组件 1 秒内 L3 回退 >5 次则钉在 L3 至离屏；回退探测复杂度 O(变更槽数)，严禁每帧拼全树签名；报告同附 tierCounts。",
      gateSource: "audit/docs/06-QUALITY-GATES-AND-MILESTONES.md §2.3、§8"
    },
    {
      id: "M3",
      name: "多游戏规模化与 wx 分层验收",
      status: "pending",
      summary: "将 IR 或轻量路线按各款实测结果推广到 9 款游戏矩阵，落地 wx 包体 fail 级检查与四层微信证据，形成 audit 发布候选。",
      gateTarget: "Web 每款启用 IR 的游戏过对应 M2 级硬门（或 M0a 裁决后的轻量路线等价门），9 款巡检 pageerror=0、P0 行为 100%；wx 包体 fail 级校验（主包 ≤4MB、主包+分包总 ≤30MB、独立分包 ≤4MB）；wx 浏览器 mock PASS + 开发者工具模拟器关键路径通过；真机层结论仅来自用户亲验。",
      gateSource: "audit/docs/06-QUALITY-GATES-AND-MILESTONES.md §8；audit/docs/07-WEIXIN-PLATFORM-CONSTRAINTS.md"
    }
  ];
}

function buildPhases(results, overall, conclusion, methodology, templateGroups) {
  const totals = overall.innerHtmlTotals;
  const m0aPhase = {
    id: "M0a",
    name: "组件模板源码静态审计",
    status: "done",
    summary: results.games.length + " 款游戏静态扫描完成：" + totals.innerHtmlAssignmentCount + " 处 innerHTML 赋值点、" + templateGroups + " 个源码模板组；统一门结论：" + conclusion.verdict + "（" + conclusion.verdictCode + "）",
    metrics: {
      games: results.games.length,
      innerHtmlAssignmentCount: totals.innerHtmlAssignmentCount,
      innerHtmlExtractedCount: totals.innerHtmlExtractedCount,
      innerHtmlNonLiteralCount: totals.innerHtmlNonLiteralCount,
      htmlFragmentCount: totals.htmlFragmentCount,
      childTemplateCount: totals.childTemplateCount,
      templateSourceIdGroups: templateGroups,
      componentShapeKeyGroups: overall.coverageByKey.componentShapeKey.estimated.groupCount,
      tagShapeKeyGroups: overall.coverageByKey.tagShapeKey.estimated.groupCount,
      mostConservativeTop50TemplateSourceId: conclusion.mostConservativeTop50TemplateSourceId,
      verdictCode: conclusion.verdictCode,
      verdict: conclusion.verdict,
      perGameVerdictCounts: clone(conclusion.perGameVerdictCounts)
    },
    gate: {
      rule: methodology.gate,
      thresholds: clone(conclusion.thresholds),
      mostConservativeTop50TemplateSourceId: conclusion.mostConservativeTop50TemplateSourceId,
      verdictCode: conclusion.verdictCode,
      verdict: conclusion.verdict
    },
    gateSource: "audit/reports/m0a/M0A-REPORT.md"
  };
  return [m0aPhase, ...buildPendingPhases()];
}

export function buildReport({ results, jsonBytes, mdBytes, typoraBaselineCommit, auditCommit = null }) {
  validateM0aResults(results);
  if (!isNonEmptyString(typoraBaselineCommit)) {
    throw new Error("typoraBaselineCommit 缺失：请检查 audit/typora-baseline.json 的 commit 字段");
  }

  const jsonSha256 = sha256Hex(jsonBytes);
  const mdSha256 = sha256Hex(mdBytes);
  const source = {
    m0aSchema: results.schemaVersion,
    m0aGeneratedAt: results.generatedAt,
    sourceReportRel: "../audit/reports/m0a/m0a-results.json",
    sourceResultSha256: jsonSha256,
    sourceReportMdRel: "../audit/reports/m0a/M0A-REPORT.md",
    sourceReportMdSha256: mdSha256,
    typoraBaselineRel: "../audit/typora-baseline.json",
    typoraBaselineCommit,
    auditCommit: auditCommit ?? null
  };
  const raw = {
    md: "data/raw/M0A-REPORT.md?v=" + mdSha256.slice(0, 10),
    json: "data/raw/m0a-results.json?v=" + jsonSha256.slice(0, 10)
  };

  const overall = clone(results.overall);
  const games = clone(results.games);
  const methodology = clone(results.methodology);
  const conclusion = overall.m0aConclusion;
  const templateGroups = overall.coverageByKey.templateSourceId.estimated.groupCount;
  const phases = buildPhases(results, overall, conclusion, methodology, templateGroups);

  const m0a = {
    cutoffs: [...CUTOFFS],
    weightSchemes: [...WEIGHT_SCHEMES],
    keyNames: [...KEY_NAMES],
    methodSummary: results.methodSummary,
    methodology: {
      gate: methodology.gate,
      limitations: [...methodology.limitations]
    },
    overall,
    games,
    raw
  };

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: results.generatedAt,
    generatedAtPolicy: "generatedAt 取源报告 m0a 的 generatedAt（YYYY-MM-DD），不使用运行期时间，保证重复运行输出字节一致",
    source,
    methodSummary: results.methodSummary,
    methodology,
    phases,
    m0a,
    experiments: []
  };
}

export function applyPhaseEvidence(phases, phaseUpdates) {
  return phases.map((phase) => {
    const update = phaseUpdates[phase.id];
    if (!update) return phase;
    const next = { ...phase };
    next.evidenceStatus = update.evidenceStatus;
    next.experimentIds = [...update.experimentIds];
    const labels = update.evidenceStatus === "measured" ? "对应已接入实验的实测数据文件已到位" : "部分实测证据到位，仍有子项未运行/待实测";
    next.evidenceSummary = labels + "；阶段 status 保持 pending，待统一硬门全部验收后再改为 done（未运行/待实测子项见 experiments）。";
    next.summary = phase.summary + " 证据进度：" + labels + "。";
    return next;
  });
}

export function extendReportWithExtra(baseReport, extra) {
  if (!extra || !extra.present) return baseReport;
  const report = {
    schemaVersion: baseReport.schemaVersion,
    generatedAt: baseReport.generatedAt,
    generatedAtPolicy: baseReport.generatedAtPolicy,
    source: baseReport.source,
    methodSummary: baseReport.methodSummary,
    methodology: baseReport.methodology,
    phases: applyPhaseEvidence(baseReport.phases, extra.phaseUpdates),
    m0a: baseReport.m0a,
    m0b: extra.m0b,
    experiments: extra.experiments
  };
  if (extra.renderingComparison) report.renderingComparison = extra.renderingComparison;
  return report;
}
