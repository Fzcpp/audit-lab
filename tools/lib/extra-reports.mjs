import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { normalizeTextToLf, sha256Hex } from "./util.mjs";

export const M0B_REPORT_FILES = [
  "reports/m0b/runtime-clash-royale.json",
  "reports/m0b/runtime-boxhead.json",
  "reports/m0b/M0B-RUNTIME-REPORT.md"
];

export const M1_BATCH_REPORT_FILES = [
  "reports/m1/BATCH-PROTOTYPE-REPORT.md",
  "reports/m1/batch-prototype.json"
];

export const MOUNTIR_RESULTS_REL = "reports/mountir/mountir-results.json";
export const DIVERGENCES_RESULTS_REL = "reports/divergences/results.json";
export const FOUR_BLOCKS_BASELINE_REL = "reports/baseline/c8b2f04-four-blocks.json";
export const TEXT_PIXEL_GATE_JSON_REL = "reports/text-pixel-gate/text-pixel-gate-results.json";
export const TEXT_PIXEL_GATE_MD_REL = "reports/text-pixel-gate/TEXT-PIXEL-GATE-REPORT.md";
export const REMOTE_VERIFY_JSON_REL = "reports/remote-verify/linux-chromium-results.json";
export const REMOTE_VERIFY_MD_REL = "reports/remote-verify/REMOTE-VERIFY-REPORT.md";
export const MS1_AUDIT_JSON_REL = "reports/ms1/ms1-audit-results.json";
export const MS1_AUDIT_MD_REL = "reports/ms1/MS1-AUDIT-REPORT.md";

const M0B_GAMES = [
  { id: "clash-royale", rel: "reports/m0b/runtime-clash-royale.json", rawKey: "clashRoyale" },
  { id: "boxhead", rel: "reports/m0b/runtime-boxhead.json", rawKey: "boxhead" }
];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;

function pickNumber(...candidates) {
  for (const value of candidates) {
    if (isFiniteNumber(value)) return value;
  }
  return null;
}

function pickString(...candidates) {
  for (const value of candidates) {
    if (isNonEmptyString(value)) return value;
  }
  return null;
}

function pickBoolean(...candidates) {
  for (const value of candidates) {
    if (typeof value === "boolean") return value;
  }
  return null;
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

function createSanitizer(auditRoot) {
  const absRootPosix = toPosix(path.resolve(auditRoot));
  const absRootNative = path.resolve(auditRoot);
  return function sanitizeText(value, maxLength = 400) {
    if (typeof value !== "string") return value;
    let out = value;
    if (absRootNative) out = out.split(absRootNative).join("<audit-root>");
    if (absRootPosix) out = out.split(absRootPosix).join("<audit-root>");
    out = out.replace(/[A-Za-z]:[\\/][^\s"'`<>|*?），。；;]*/g, "<abs-path>");
    out = out.replace(/\\\\[^\s"'`<>|*?]+/g, "<abs-path>");
    out = out.replace(/https?:\/\/[^\s"'/]+(?::\d+)?\//g, "<local-origin>/");
    if (out.length > maxLength) out = out.slice(0, maxLength) + "…";
    return out;
  };
}

function pickNumericFields(source, keys) {
  const out = {};
  if (!isObject(source)) return out;
  for (const key of keys) {
    if (isFiniteNumber(source[key])) out[key] = source[key];
  }
  return out;
}

function pickBooleanFields(source, keys) {
  const out = {};
  if (!isObject(source)) return out;
  for (const key of keys) {
    if (typeof source[key] === "boolean") out[key] = source[key];
  }
  return out;
}

function collectStringList(values, sanitize, maxItems = 20, maxLength = 300) {
  const out = [];
  const seen = new Set();
  if (!Array.isArray(values)) return out;
  for (const item of values) {
    if (!isNonEmptyString(item)) continue;
    const text = sanitize(item, maxLength);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeViewport(value) {
  if (typeof value === "string" && value.length > 0) return value;
  if (isObject(value) && isFiniteNumber(value.width) && isFiniteNumber(value.height)) {
    return value.width + "x" + value.height;
  }
  return null;
}

function readJsonSource(auditRoot, relPath) {
  const absPath = path.join(auditRoot, ...relPath.split("/"));
  if (!existsSync(absPath) || !statSync(absPath).isFile()) return null;
  const bytes = Buffer.from(normalizeTextToLf(readFileSync(absPath)), "utf8");
  let data;
  try {
    data = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Error("额外报告 JSON 不是合法 JSON：" + relPath + "（" + error.message + "）");
  }
  if (!isObject(data)) {
    throw new Error("额外报告 JSON 顶层必须是对象：" + relPath);
  }
  return { data, bytes, relLabel: "../audit/" + relPath };
}

function readTextSource(auditRoot, relPath) {
  const absPath = path.join(auditRoot, ...relPath.split("/"));
  if (!existsSync(absPath) || !statSync(absPath).isFile()) return null;
  const bytes = Buffer.from(normalizeTextToLf(readFileSync(absPath)), "utf8");
  return { text: bytes.toString("utf8"), bytes, relLabel: "../audit/" + relPath };
}

function rawPointerFor(rawRelPath, bytes) {
  return "data/raw/" + toPosix(rawRelPath) + "?v=" + sha256Hex(bytes).slice(0, 10);
}

function sourceRecord(source, rawRelPath) {
  return {
    sourceRel: source.relLabel,
    sha256: sha256Hex(source.bytes),
    raw: rawPointerFor(rawRelPath, source.bytes)
  };
}

function stepIsOk(step) {
  if (!isObject(step)) return false;
  if (step.ok === true || step.pass === true) return true;
  const status = typeof step.status === "string" ? step.status.toLowerCase() : "";
  return status === "pass" || status === "passed" || status === "ok";
}

function sumCounterGroup(counters, keys) {
  let calls = 0;
  let changed = 0;
  let found = false;
  for (const key of keys) {
    const entry = isObject(counters) ? counters[key] : null;
    if (!isObject(entry)) continue;
    if (isFiniteNumber(entry.calls)) {
      calls += entry.calls;
      found = true;
    }
    if (isFiniteNumber(entry.changed)) {
      changed += entry.changed;
      found = true;
    }
  }
  return found ? { calls, changed } : null;
}

function extractCounterGroup(entry) {
  if (!isObject(entry)) return null;
  const out = {};
  for (const key of ["calls", "changed", "unchanged", "empty", "truncated"]) {
    if (isFiniteNumber(entry[key])) out[key] = entry[key];
  }
  return Object.keys(out).length > 0 ? out : null;
}

function summarizeDomWrites(data) {
  const capture = isObject(data.runtimeCapture) ? data.runtimeCapture : {};
  const counters = isObject(capture.counters) ? capture.counters : (isObject(data.counters) ? data.counters : null);
  const tierTotals = isObject(data.tierEstimate && data.tierEstimate.totals) ? data.tierEstimate.totals : null;

  let calls = pickNumber(data.domWrites && data.domWrites.calls, data.domWrites && data.domWrites.totalCalls);
  let changed = pickNumber(data.domWrites && data.domWrites.changed, data.domWrites && data.domWrites.actualChanges);
  let source = "domWrites";

  const tierCalls = tierTotals ? pickNumber(tierTotals.wrappedCalls, tierTotals.classifiedCalls, tierTotals.calls) : null;
  const tierChanged = tierTotals ? pickNumber(tierTotals.wrappedChanged, tierTotals.classifiedChanged, tierTotals.changed) : null;
  if (tierCalls !== null || tierChanged !== null) {
    calls = tierCalls;
    changed = tierChanged;
    source = "tierEstimate.totals";
  } else if (counters) {
    const groupKeys = [
      "innerHTML", "insertAdjacentHTML", "createElement", "createElementNS",
      "appendChild", "insertBefore", "removeChild", "replaceChildren"
    ];
    const group = sumCounterGroup(counters, groupKeys);
    const classListEntry = counters.classList;
    const classGroup = isObject(classListEntry)
      ? (isFiniteNumber(classListEntry.calls) || isFiniteNumber(classListEntry.changed)
        ? sumCounterGroup({ classList: classListEntry }, ["classList"])
        : sumCounterGroup(classListEntry, ["add", "remove", "toggle", "replace"]))
      : null;
    const extra = sumCounterGroup(capture, ["textContent", "styleSetProperty", "setAttribute", "removeAttribute"]);
    let totalCalls = group ? group.calls : 0;
    let totalChanged = group ? group.changed : 0;
    let any = Boolean(group);
    for (const part of [classGroup, extra]) {
      if (part) {
        totalCalls += part.calls;
        totalChanged += part.changed;
        any = true;
      }
    }
    if (any) {
      calls = totalCalls;
      changed = totalChanged;
      source = "runtimeCapture.counters";
    }
  }

  const domWrites = {
    calls,
    changed,
    unchanged: calls !== null && changed !== null ? calls - changed : null,
    changeRate: calls !== null && changed !== null && calls > 0 ? changed / calls : null,
    source: calls !== null || changed !== null ? source : null
  };

  const innerHtml = extractCounterGroup((counters && counters.innerHTML) || data.innerHtml) || {};
  const insertAdjacentHtml = extractCounterGroup((counters && counters.insertAdjacentHTML) || data.insertAdjacentHTML) || {};

  const byApi = {};
  if (counters) {
    const apiMap = [
      ["innerHTML", counters.innerHTML],
      ["insertAdjacentHTML", counters.insertAdjacentHTML],
      ["createElement", counters.createElement],
      ["createElementNS", counters.createElementNS],
      ["appendChild", counters.appendChild],
      ["insertBefore", counters.insertBefore],
      ["removeChild", counters.removeChild],
      ["replaceChildren", counters.replaceChildren],
      ["textContent", capture.textContent || data.textContent],
      ["style.setProperty", capture.styleSetProperty || counters.styleSetProperty || data.styleSetProperty],
      ["setAttribute", capture.setAttribute || counters.setAttribute || data.setAttribute],
      ["removeAttribute", capture.removeAttribute || counters.removeAttribute || data.removeAttribute]
    ];
    for (const [label, entry] of apiMap) {
      const group = extractCounterGroup(entry);
      if (group && (isFiniteNumber(group.calls) || isFiniteNumber(group.changed))) {
        byApi[label] = { calls: group.calls ?? null, changed: group.changed ?? null };
      }
    }
    const cl = counters.classList || capture.classList;
    const clGroup = isObject(cl) && (isFiniteNumber(cl.calls) || isFiniteNumber(cl.changed))
      ? extractCounterGroup(cl)
      : sumCounterGroup(cl, ["add", "remove", "toggle", "replace"]);
    if (clGroup) byApi.classList = clGroup;
  }

  const mutations = isObject(capture.mutations) ? capture.mutations : (isObject(data.mutations) ? data.mutations : null);
  const mutationObserver = mutations
    ? pickNumericFields(mutations, ["records", "addedNodes", "removedNodes", "addedElements", "removedElements", "addedTexts", "removedTexts", "attrMutations", "charDataMutations", "bucketPushed", "bucketOverwritten"])
    : {};

  return { domWrites, innerHtml, insertAdjacentHtml, byApi, mutationObserver };
}

function normalizeTierEntry(entry, totals) {
  const out = {};
  if (isObject(entry)) {
    Object.assign(out, pickNumericFields(entry, ["calls", "changed", "shareOfCalls", "shareOfChanged"]));
  }
  const totalCalls = totals && (isFiniteNumber(totals.classifiedCalls) ? totals.classifiedCalls : totals.wrappedCalls);
  const totalChanged = totals && (isFiniteNumber(totals.classifiedChanged) ? totals.classifiedChanged : totals.wrappedChanged);
  if (!isFiniteNumber(out.shareOfCalls) && isFiniteNumber(out.calls) && isFiniteNumber(totalCalls) && totalCalls > 0) {
    out.shareOfCalls = out.calls / totalCalls;
  }
  if (!isFiniteNumber(out.shareOfChanged) && isFiniteNumber(out.changed) && isFiniteNumber(totalChanged) && totalChanged > 0) {
    out.shareOfChanged = out.changed / totalChanged;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function summarizeTierEstimate(data, domWritesSummary) {
  const tierEstimate = isObject(data.tierEstimate) ? data.tierEstimate : (isObject(data.tiers) ? { tiers: data.tiers } : {});
  const totalsRaw = isObject(tierEstimate.totals) ? tierTotalsView(tierEstimate.totals) : {};
  if (!isFiniteNumber(totalsRaw.wrappedCalls) && domWritesSummary.domWrites.source === "tierEstimate.totals" && domWritesSummary.domWrites.calls !== null) {
    totalsRaw.wrappedCalls = domWritesSummary.domWrites.calls;
  }
  const tiersRaw = isObject(tierEstimate.tiers) ? tierEstimate.tiers : {};
  const tierAlias = (key, camel) => tiersRaw[key] || tiersRaw[camel] || null;
  const L1 = normalizeTierEntry(tierAlias("L1", "l1"), totalsRaw) || normalizeTierEntry({ calls: totalsRaw.l1Calls, changed: totalsRaw.l1Changed }, totalsRaw);
  const L2 = normalizeTierEntry(tierAlias("L2", "l2"), totalsRaw) || normalizeTierEntry({ calls: totalsRaw.l2Calls, changed: totalsRaw.l2Changed }, totalsRaw);
  const L3 = normalizeTierEntry(tierAlias("L3", "l3"), totalsRaw) || normalizeTierEntry({ calls: totalsRaw.l3Calls, changed: totalsRaw.l3Changed }, totalsRaw);
  return {
    label: pickString(tierEstimate.label) || "【估算】",
    scopeNote: pickString(tierEstimate.scopeNote),
    totals: totalsRaw,
    tiers: { L1, L2, L3 },
    unclassified: tierEstimate.unclassified ? pickNumericFields(tierEstimate.unclassified, ["calls", "changed"]) : null,
    conservation: isObject(tierEstimate.conservation)
      ? pickBooleanFields(tierEstimate.conservation, ["callsConserved", "changedConserved", "conserved"])
      : {}
  };
}

function tierTotalsView(totals) {
  return pickNumericFields(totals, [
    "wrappedCalls", "wrappedChanged", "classifiedCalls", "classifiedChanged",
    "l1Calls", "l2Calls", "l3Calls", "l1Changed", "l2Changed", "l3Changed"
  ]);
}

function summarizeAttribution(data, sanitize) {
  const attribution = isObject(data.attribution) ? data.attribution : (isObject(data.templateAttribution) ? data.templateAttribution : {});
  const tierCounts = isObject(attribution.tierCounts) ? attribution.tierCounts : {};
  const tierSummary = {};
  for (const key of ["exactComponent", "componentExtension", "exactTag", "tagExtension", "unmatched"]) {
    const entry = tierCounts[key];
    if (isObject(entry)) {
      tierSummary[key] = pickNumericFields(entry, ["writes", "nodes", "writeShareOfCaptured", "nodeShareOfParsed"]);
    }
  }

  const coverageRaw = isObject(attribution.coverage) ? attribution.coverage : {};
  const coverage = {};
  for (const key of ["exactComponent", "componentMatched", "anyTemplateMatched", "unmatched", "unparseable"]) {
    const entry = coverageRaw[key];
    if (isObject(entry)) {
      const picked = pickNumericFields(entry, ["writes", "nodes", "writeShare", "nodeShare"]);
      if (Object.keys(picked).length > 0) coverage[key] = picked;
    } else if (isFiniteNumber(entry)) {
      coverage[key] = { writeShare: entry };
    }
  }

  const totals = pickNumericFields(attribution.totals, [
    "capturedMarkupWrites", "parseableWrites", "unparseableWrites", "parsedElementNodes", "parseableWriteShare", "unparseableWriteShare"
  ]);
  const ringCoverage = pickNumericFields(attribution.ringCoverage, ["markupRecordsInRing", "totalMarkupCalls", "ringCapacity", "ringOverwritten"]);
  const ringFlags = pickBooleanFields(attribution.ringCoverage, ["capturedAllMarkupCalls"]);
  Object.assign(ringCoverage, ringFlags);

  const unparseableByReason = {};
  if (isObject(attribution.unparseableByReason)) {
    for (const [reason, count] of Object.entries(attribution.unparseableByReason)) {
      if (isFiniteNumber(count)) unparseableByReason[sanitize(reason, 80)] = count;
    }
  }

  const shapesSource = Array.isArray(attribution.runtimeShapes)
    ? attribution.runtimeShapes
    : (Array.isArray(attribution.topShapes) ? attribution.topShapes : (Array.isArray(data.topShapes) ? data.topShapes : []));
  const parsedNodes = isFiniteNumber(totals.parsedElementNodes) && totals.parsedElementNodes > 0 ? totals.parsedElementNodes : null;
  const sortedShapes = shapesSource
    .filter(isObject)
    .slice()
    .sort((a, b) => (pickNumber(b.nodes, b.nodeWeight) ?? -1) - (pickNumber(a.nodes, a.nodeWeight) ?? -1));
  const topShapes = sortedShapes.slice(0, 5).map((shape, index) => {
    const nodes = pickNumber(shape.nodes, shape.nodeWeight);
    const directShare = pickNumber(shape.nodeShareOfParsed, shape.nodeShare);
    const matchedIds = Array.isArray(shape.matchedTemplateSourceIds)
      ? shape.matchedTemplateSourceIds.slice(0, 3).map((m) => isObject(m)
        ? { key: sanitize(String(m.key ?? m.templateSourceId ?? "")), count: pickNumber(m.count) }
        : { key: sanitize(String(m)), count: null })
      : (Array.isArray(shape.templateSourceIds) ? shape.templateSourceIds.slice(0, 3).map((k) => sanitize(String(k))) : []);
    return {
      rank: index + 1,
      componentShapeKey: pickString(shape.componentShapeKey) ? sanitize(shape.componentShapeKey, 80) : null,
      signature: sanitize(pickString(shape.componentShapeSignature, shape.signature, shape.tagShapeSignature) || "", 240) || null,
      elementCount: pickNumber(shape.elementCount),
      instances: pickNumber(shape.instances, shape.count),
      nodes,
      nodeShareOfParsed: directShare !== null ? directShare : (nodes !== null && parsedNodes !== null ? nodes / parsedNodes : null),
      matchedTemplateSourceIds: matchedIds
    };
  });

  let cumulativeNodes = 0;
  for (const shape of sortedShapes.slice(0, 5)) cumulativeNodes += pickNumber(shape.nodes) ?? 0;
  const top10Nodes = sortedShapes.slice(0, 10).reduce((sum, shape) => sum + (pickNumber(shape.nodes) ?? 0), 0);
  const topConcentration = {
    top1NodeShare: sortedShapes.length > 0 && parsedNodes !== null ? (pickNumber(sortedShapes[0].nodes) ?? 0) / parsedNodes : null,
    top5NodeShare: sortedShapes.length > 0 && parsedNodes !== null ? cumulativeNodes / parsedNodes : null,
    top10NodeShare: sortedShapes.length > 0 && parsedNodes !== null ? top10Nodes / parsedNodes : null
  };

  return {
    totals,
    ringCoverage,
    coverage,
    tierCounts: tierSummary,
    unparseableByReason,
    topShapes,
    topConcentration
  };
}

function summarizeErrorsAndConsistency(data) {
  const consistency = isObject(data.consistency) ? data.consistency : {};
  const errors = isObject(data.errors) ? data.errors : {};
  const pageErrorCount = pickNumber(
    consistency.pageErrorCount,
    Array.isArray(errors.pageErrors) ? errors.pageErrors.length : undefined,
    errors.pageErrorsTotal
  );
  const consoleErrorCount = pickNumber(
    consistency.consoleErrorCount,
    Array.isArray(errors.consoleErrors) ? errors.consoleErrors.length : undefined,
    errors.consoleErrorsTotal
  );
  return {
    pageErrorCount,
    consoleErrorCount,
    dataQualityOk: pickBoolean(consistency.dataQualityOk),
    consistency: pickBooleanFields(consistency, [
      "ringCapturedAllMarkupCalls", "markupSamplesMatchCounterCalls",
      "attributionTierWritesConserved", "attributionTierNodesConserved",
      "tierCallsConserved", "tierChangedConserved", "observerActive"
    ])
  };
}

function summarizeM0bGame(data, gameId, rawUrl, sanitize) {
  const steps = Array.isArray(data.steps) ? data.steps : [];
  const stepsTotal = steps.length > 0 ? steps.length : (pickNumber(data.stepsTotal) ?? 0);
  const stepsPassed = steps.filter(stepIsOk).length;
  const failedSteps = steps.filter((s) => !stepIsOk(s)).map((s) => sanitize(String((s && s.name) || "unnamed"), 80));
  const scope = isObject(data.samplingScope) ? data.samplingScope : {};
  const flowOk = pickBoolean(scope.flowOk, data.flowOk);
  const sampling = {
    stepsTotal,
    stepsPassed,
    stepsCompletionRate: stepsTotal > 0 ? stepsPassed / stepsTotal : null,
    failedSteps: steps.length > 0 ? failedSteps : [],
    flowOk,
    flowError: scope.flowError ? sanitize(String(scope.flowError), 200) : null,
    durationMs: pickNumber(scope.durationMs),
    viewport: normalizeViewport(scope.viewport ?? data.viewport),
    devicePixelRatio: pickNumber(scope.devicePixelRatio, data.devicePixelRatio)
  };

  const writeSummary = summarizeDomWrites(data);
  const attribution = summarizeAttribution(data, sanitize);
  const tierEstimate = summarizeTierEstimate(data, writeSummary);
  const health = summarizeErrorsAndConsistency(data);
  const caveats = [
    ...collectStringList(scope.caveats, sanitize, 20, 360),
    ...collectStringList(Array.isArray(scope.disclaimer) ? scope.disclaimer : (scope.disclaimer ? [scope.disclaimer] : []), sanitize, 10, 360)
  ];

  const pct = (v) => (v === null ? "—" : (v * 100).toFixed(2) + "%");
  const summaryParts = [
    gameId + " 运行时采样：步骤 " + sampling.stepsPassed + "/" + sampling.stepsTotal + " 通过（flowOk=" + String(flowOk) + "）",
    "DOM 写调用 " + String(writeSummary.domWrites.calls ?? "—") + " 次、实际变更 " + String(writeSummary.domWrites.changed ?? "—") + " 次（变化率 " + pct(writeSummary.domWrites.changeRate) + "）",
    "innerHTML 模板形态覆盖（写次数占比）componentMatched=" + pct(attribution.coverage.componentMatched && attribution.coverage.componentMatched.writeShare) + "、anyTemplateMatched=" + pct(attribution.coverage.anyTemplateMatched && attribution.coverage.anyTemplateMatched.writeShare),
    "L1/L2/L3 调用占比【估算】" + pct(tierEstimate.tiers.L1 && tierEstimate.tiers.L1.shareOfCalls) + " / " + pct(tierEstimate.tiers.L2 && tierEstimate.tiers.L2.shareOfCalls) + " / " + pct(tierEstimate.tiers.L3 && tierEstimate.tiers.L3.shareOfCalls),
    "dataQualityOk=" + String(health.dataQualityOk) + "，pageerror=" + String(health.pageErrorCount) + "，console error=" + String(health.consoleErrorCount) + "（非计时采样，不含 frameMs/GPU 门判定）"
  ];

  return {
    gameId: pickString(data.game, data.gameId) || gameId,
    schemaVersion: data.schemaVersion ?? null,
    status: "prototype-measured",
    evidenceStatus: "measured",
    summary: summaryParts.join("；") + "。",
    raw: rawUrl,
    metrics: {
      stepsTotal: sampling.stepsTotal,
      stepsPassed: sampling.stepsPassed,
      stepsCompletionRate: sampling.stepsCompletionRate,
      domWriteCalls: writeSummary.domWrites.calls,
      domWriteChanged: writeSummary.domWrites.changed,
      domWriteChangeRate: writeSummary.domWrites.changeRate,
      innerHtmlCalls: isFiniteNumber(writeSummary.innerHtml.calls) ? writeSummary.innerHtml.calls : null,
      innerHtmlChanged: isFiniteNumber(writeSummary.innerHtml.changed) ? writeSummary.innerHtml.changed : null,
      componentMatchedWriteShare: (attribution.coverage.componentMatched && attribution.coverage.componentMatched.writeShare) ?? null,
      anyTemplateMatchedWriteShare: (attribution.coverage.anyTemplateMatched && attribution.coverage.anyTemplateMatched.writeShare) ?? null,
      l1CallShare: tierEstimate.tiers.L1 ? (tierEstimate.tiers.L1.shareOfCalls ?? null) : null,
      l2CallShare: tierEstimate.tiers.L2 ? (tierEstimate.tiers.L2.shareOfCalls ?? null) : null,
      l3CallShare: tierEstimate.tiers.L3 ? (tierEstimate.tiers.L3.shareOfCalls ?? null) : null
    },
    sampling,
    domWrites: writeSummary.domWrites,
    innerHtml: writeSummary.innerHtml,
    insertAdjacentHtml: writeSummary.insertAdjacentHtml,
    writesByApi: writeSummary.byApi,
    mutationObserver: writeSummary.mutationObserver,
    attribution,
    tierEstimate,
    health,
    caveats
  };
}

function buildPendingM0bGame(gameId, relPath, sanitize) {
  return {
    gameId,
    status: "pending",
    evidenceStatus: "pending",
    summary: gameId + " M0b 运行时采样未运行/待实测（缺少 " + relPath + "）",
    metrics: null,
    raw: null,
    caveats: [sanitize("缺少源报告 " + relPath + "，对应游戏运行时 DOM 采样未运行/待实测")]
  };
}

function walkFiles(baseDir, predicate) {
  const found = [];
  if (!existsSync(baseDir) || !statSync(baseDir).isDirectory()) return found;
  const visit = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && predicate(entry.name)) found.push(full);
    }
  };
  visit(baseDir);
  return found;
}

function collectM1ImageSources(auditRoot, jsonData, mdText) {
  const m1Dir = path.join(auditRoot, "reports", "m1");
  const m1DirResolved = path.resolve(m1Dir) + path.sep;
  const relSet = new Set();
  const isImageName = (name) => /\.(?:png|jpe?g)$/i.test(name);

  const addCandidate = (rawRef) => {
    if (!isNonEmptyString(rawRef) || !isImageName(rawRef)) return;
    const normalized = rawRef.replace(/\\/g, "/").replace(/^\.\//, "");
    if (normalized.includes("..") || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return;
    let abs;
    if (normalized.startsWith("reports/m1/")) abs = path.resolve(auditRoot, ...normalized.split("/"));
    else abs = path.resolve(m1Dir, normalized);
    if (!abs.startsWith(m1DirResolved)) return;
    if (existsSync(abs) && statSync(abs).isFile()) {
      relSet.add(toPosix(path.relative(m1Dir, abs)));
    }
  };

  const visitJson = (value) => {
    if (typeof value === "string") addCandidate(value);
    else if (Array.isArray(value)) value.forEach(visitJson);
    else if (isObject(value)) Object.values(value).forEach(visitJson);
  };
  if (jsonData !== null && jsonData !== undefined) visitJson(jsonData);

  if (typeof mdText === "string") {
    const mdPattern = /(?:reports\/m1\/)?batch-prototype\/[^\s)"'`<>]+\.(?:png|jpe?g)/gi;
    for (const match of mdText.matchAll(mdPattern)) addCandidate(match[0]);
  }

  for (const abs of walkFiles(m1Dir, isImageName)) {
    relSet.add(toPosix(path.relative(m1Dir, abs)));
  }

  return [...relSet].sort().map((rel) => path.join(m1Dir, ...rel.split("/")));
}

function collectMountirAssets(auditRoot) {
  const dir = path.join(auditRoot, "reports", "mountir");
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return walkFiles(dir, (name) => /\.(?:md|json|png|jpe?g)$/i.test(name)).sort();
}

function summarizeBatchPrototype(data, mdText, sanitize) {
  const summary = isObject(data.summary) ? data.summary : {};
  const dpr = isObject(data.dpr) ? data.dpr : {};
  const dprMetrics = {};
  for (const key of Object.keys(dpr).sort()) {
    const entry = dpr[key];
    if (!isObject(entry)) continue;
    dprMetrics[key] = {
      dpr: pickNumber(entry.dpr),
      viewport: normalizeViewport(entry.viewport),
      dprVerified: pickBoolean(entry.dprVerified),
      glError: pickNumber(entry.prototype && entry.prototype.glError)
    };
  }

  const updateLoopRaw = isObject(summary.updateLoop) ? summary.updateLoop : {};
  const updateLoop = {};
  for (const key of Object.keys(updateLoopRaw).sort()) {
    const entry = updateLoopRaw[key];
    if (!isObject(entry)) continue;
    updateLoop[key] = pickNumericFields(entry, [
      "iterations", "totalMs", "avgUpdateMs", "avgFieldWriteMs", "avgSubmitMs",
      "avgBufferSubDataCalls", "avgBufferSubDataBytes", "avgChangedBlocks", "avgDrawCalls", "avgClipTemplateDraws", "avgUseProgram"
    ]);
    if (typeof entry.stateRestored === "boolean") updateLoop[key].stateRestored = entry.stateRestored;
  }

  const subDataRaw = isObject(summary.singleUpdateBufferSubData) ? summary.singleUpdateBufferSubData : {};
  const singleUpdateBufferSubData = {};
  for (const key of Object.keys(subDataRaw).sort()) {
    const entry = subDataRaw[key];
    if (!isObject(entry)) continue;
    singleUpdateBufferSubData[key] = pickNumericFields(entry, ["calls", "bytes"]);
  }

  const pixelDiff = {};
  for (const dprKey of ["dpr1", "dpr2"]) {
    const summaryEntry = isObject(summary.pixelDiff) ? summary.pixelDiff[dprKey] : null;
    const fallbackEntry = isObject(dpr[dprKey]) && isObject(dpr[dprKey].diff) ? dpr[dprKey].diff : null;
    const source = isObject(summaryEntry) ? summaryEntry : fallbackEntry;
    if (!source) continue;
    pixelDiff[dprKey] = {};
    for (const state of ["base", "updated"]) {
      const s = source[state];
      if (!isObject(s)) continue;
      const item = pickNumericFields(s, ["width", "height", "totalPixels", "paintDiffRatio", "diffGt4Pixels", "maxDelta", "meanMaxChannelDelta", "pixelmatchCount"]);
      if (!isFiniteNumber(item.blobCount) && isObject(s.blobs) && isFiniteNumber(s.blobs.count)) item.blobCount = s.blobs.count;
      if (!isFiniteNumber(item.maxBlobPixels) && isObject(s.blobs) && isFiniteNumber(s.blobs.maxBlobPixels)) item.maxBlobPixels = s.blobs.maxBlobPixels;
      pixelDiff[dprKey][state] = item;
    }
  }

  const errors = isObject(summary.errors) ? summary.errors : (isObject(data.errors) ? data.errors : {});
  const errorsSummary = pickNumericFields(errors, ["pageErrorsTotal", "consoleErrorsTotal", "failedRequestsTotal", "externalRequestsTotal"]);
  const evidenceLabels = isObject(summary.evidenceLabels) ? summary.evidenceLabels : {};
  const labels = {
    prototypeMeasured: collectStringList(evidenceLabels.prototypeMeasured, sanitize, 20, 200),
    estimatedOrInference: collectStringList(evidenceLabels.estimatedOrInference, sanitize, 20, 200),
    unverified: collectStringList(evidenceLabels.unverified, sanitize, 30, 240)
  };

  const draw = isObject(summary.drawCallsPerFrame) ? summary.drawCallsPerFrame : {};
  const metrics = {
    schemaVersion: data.schemaVersion ?? null,
    kind: pickString(data.kind),
    updateIterations: pickNumber(summary.updateIterations, data.updateIterations),
    drawCallsPerFrame: pickNumericFields(draw, ["dpr1", "dpr2", "prototypeTargetMax"]),
    prototypeTargetMet: pickBoolean(draw.prototypeTargetMet),
    drawCallsBreakdownDpr1: isObject(summary.drawCallsBreakdownDpr1) ? pickNumericFields(summary.drawCallsBreakdownDpr1, ["dataDrawCalls", "clipTemplateDraws", "runs"]) : {},
    useProgramPerFrame: pickNumber(summary.useProgramPerFrame),
    singleUpdateBufferSubData,
    updateLoop,
    pixelDiff,
    dpr: dprMetrics,
    errors: errorsSummary,
    evidenceLabels: labels
  };

  const d1 = draw.dpr1 ?? "—";
  const d2 = draw.dpr2 ?? "—";
  const u1 = updateLoop.dpr1 && isFiniteNumber(updateLoop.dpr1.avgUpdateMs) ? updateLoop.dpr1.avgUpdateMs.toFixed(4) + " ms" : "—";
  const u2 = updateLoop.dpr2 && isFiniteNumber(updateLoop.dpr2.avgUpdateMs) ? updateLoop.dpr2.avgUpdateMs.toFixed(4) + " ms" : "—";
  const text = [
    "M1 批 A WebGL2 原型实测（夹具）：每帧 draw calls DPR1/DPR2=" + d1 + "/" + d2 + "（目标 ≤" + (draw.prototypeTargetMax ?? "—") + "，达标=" + String(draw.prototypeTargetMet ?? null) + "）",
    "K=" + (metrics.updateIterations ?? "—") + " 均摊 JS 更新 " + u1 + " / " + u2,
    "DPR1 paintDiffRatio(base)=" + (pixelDiff.dpr1 && pixelDiff.dpr1.base && isFiniteNumber(pixelDiff.dpr1.base.paintDiffRatio) ? (pixelDiff.dpr1.base.paintDiffRatio * 100).toFixed(4) + "%" : "—"),
    "证据性质为单夹具原型实测，非完整 M1 门禁验收" + (mdText ? "（已附 BATCH-PROTOTYPE-REPORT.md）" : "")
  ].join("；") + "。";

  const caveats = [
    ...labels.estimatedOrInference,
    ...labels.unverified,
    "原型夹具实测不等于真游戏 opt-in 接入验收；M1 完整门禁状态以 phases.M1 与源报告为准"
  ];

  return { metrics, summary: text, caveats };
}

function extractLooseMetrics(data, sanitize) {
  const metrics = {};
  const preferredRoots = [data.summary, data.totals, data.overall, data];
  for (const root of preferredRoots) {
    if (!isObject(root)) continue;
    for (const [key, value] of Object.entries(root)) {
      if (key in metrics) continue;
      if (isFiniteNumber(value) || typeof value === "boolean") metrics[key] = value;
      else if (isNonEmptyString(value) && value.length <= 80 && !/[\\/]/.test(value)) metrics[key] = sanitize(value, 80);
    }
  }
  const counts = {};
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) counts[key + "Count"] = value.length;
    else if (isObject(value) && (key === "byVerdict" || key === "verdictCounts" || key === "summaryByStatus" || key === "counts" || key === "stats")) {
      const numericSub = {};
      for (const [subKey, subVal] of Object.entries(value)) {
        if (isFiniteNumber(subVal)) numericSub[sanitize(subKey, 60)] = subVal;
      }
      if (Object.keys(numericSub).length > 0) Object.assign(counts, numericSub);
    }
  }
  return { metrics, counts };
}

const TEXT_GATE_COMPARISON_KEYS = ["initialL1VsChromeInitial", "l1UpdatedVsChromeUpdated", "coldTargetVsChromeUpdated"];

function summarizeTextPixelGate(data, sanitize) {
  const summary = isObject(data.summary) ? data.summary : {};
  const perDprRaw = isObject(data.perDpr) ? data.perDpr : {};
  const thresholdsRaw = isObject(data.thresholds) ? data.thresholds : {};
  const thresholds = pickNumericFields(thresholdsRaw, ["paintMax", "blobMax", "inkMax", "inkMassMax", "boxTolerancePx"]);
  const vsChromeKeys = TEXT_GATE_COMPARISON_KEYS;

  const byDpr = {};
  const scenarioIds = new Set();
  const failedComparisons = [];
  let vsChromeTotal = 0;
  let vsChromePass = 0;
  let irVsOldTotal = 0;
  let irVsOldPass = 0;
  let pureL1ScenarioDprCount = 0;
  let scenarioDprCount = 0;
  const overallMax = { ink: 0, inkMass: 0, paint: 0, blob: 0, maxBoxDeltaPx: 0 };
  let pageErrorCount = Array.isArray(data.pageErrors) ? data.pageErrors.length : null;
  let consoleErrorCount = Array.isArray(data.consoleErrors) ? data.consoleErrors.length : null;

  for (const dprKey of ["dpr1", "dpr2"]) {
    const dprNode = isObject(perDprRaw[dprKey]) ? perDprRaw[dprKey] : {};
    const scenarios = isObject(dprNode.scenarios) ? dprNode.scenarios : {};
    const max = { ink: 0, inkMass: 0, paint: 0, blob: 0, maxBoxDeltaPx: 0 };
    let dprVsChromeTotal = 0;
    let dprVsChromePass = 0;
    let dprIrTotal = 0;
    let dprIrPass = 0;
    let dprPureL1PassCount = 0;
    const scenarioMetrics = {};

    for (const sid of Object.keys(scenarios).sort()) {
      const sc = scenarios[sid];
      if (!isObject(sc)) continue;
      if (dprKey === "dpr1") scenarioIds.add(sid);
      scenarioDprCount += 1;
      const pureL1Pass = pickBoolean(sc.pureL1Pass);
      if (pureL1Pass === true) {
        dprPureL1PassCount += 1;
        pureL1ScenarioDprCount += 1;
      }
      const comparisons = isObject(sc.comparisons) ? sc.comparisons : {};
      const compSummary = {};
      for (const ck of vsChromeKeys) {
        const s = isObject(comparisons[ck]) && isObject(comparisons[ck].summary) ? comparisons[ck].summary : {};
        const row = {
          ...pickNumericFields(s, ["ink", "inkMass", "paint", "blob", "maxBoxDeltaPx", "textRectsCount", "evaluatedInkMassBands"]),
          pass: pickBoolean(s.pass)
        };
        compSummary[ck] = row;
        dprVsChromeTotal += 1;
        vsChromeTotal += 1;
        if (row.pass === true) {
          dprVsChromePass += 1;
          vsChromePass += 1;
        } else {
          failedComparisons.push(sanitize(dprKey + "/" + sid + "/" + ck + "(pass=" + String(row.pass) + ")", 140));
        }
        for (const field of ["ink", "inkMass", "paint", "blob", "maxBoxDeltaPx"]) {
          if (isFiniteNumber(row[field])) {
            max[field] = Math.max(max[field], row[field]);
            overallMax[field] = Math.max(overallMax[field], row[field]);
          }
        }
      }
      const irRaw = isObject(sc.internalSelfConsistency) && isObject(sc.internalSelfConsistency.irVsOldL1UpdateVsColdTarget)
        ? sc.internalSelfConsistency.irVsOldL1UpdateVsColdTarget
        : {};
      const irVsOld = {
        ...pickNumericFields(irRaw, ["deltaGt4Pixels", "maxDelta", "diffAnyPixels"]),
        pass: pickBoolean(irRaw.pass)
      };
      dprIrTotal += 1;
      irVsOldTotal += 1;
      if (irVsOld.pass === true) {
        dprIrPass += 1;
        irVsOldPass += 1;
      } else {
        failedComparisons.push(sanitize(dprKey + "/" + sid + "/irVsOld(pass=" + String(irVsOld.pass) + ")", 140));
      }
      scenarioMetrics[sid] = { pureL1Pass, comparisons: compSummary, irVsOld };
    }

    const dprPageErrors = Array.isArray(dprNode.pageErrors) ? dprNode.pageErrors.length : null;
    const dprConsoleErrors = Array.isArray(dprNode.consoleErrors) ? dprNode.consoleErrors.length : null;
    const burstRaw = isObject(dprNode.l1MeasureTextBurst) ? dprNode.l1MeasureTextBurst : {};
    const burst = {
      ...pickNumericFields(burstRaw, [
        "steps", "l1ProtoMeasureDelta", "l1ProtoFillDelta", "atlasRasterCountDeltaDuringBurst",
        "glDrawCallsTotal", "glDrawArraysInstanced", "glTexSubImage2DDuringBurst",
        "vboUploadBufferSubDataCalls", "kernelSteps"
      ]),
      l1MeasureTextZeroPass: pickBoolean(burstRaw.l1MeasureTextZeroPass)
    };
    if (isObject(burstRaw.glDrawCallsPerStep)) {
      burst.glDrawCallsPerStep = pickNumericFields(burstRaw.glDrawCallsPerStep, ["min", "max", "mean"]);
    }
    if (isObject(burstRaw.jsMsPerStepWithRenderSubmit)) {
      burst.jsMsPerStepWithRenderSubmit = pickNumericFields(burstRaw.jsMsPerStepWithRenderSubmit, ["p50", "p95", "max"]);
    }
    const setup = isObject(dprNode.setupInfo) ? dprNode.setupInfo : {};

    byDpr[dprKey] = {
      dpr: pickNumber(dprNode.dpr),
      webglRenderer: pickString(setup.webglRenderer) ? sanitize(setup.webglRenderer, 200) : null,
      scenarioCount: Object.keys(scenarios).length,
      pureL1PassCount: dprPureL1PassCount,
      vsChromeGatePassCount: dprVsChromePass,
      vsChromeGateTotal: dprVsChromeTotal,
      irVsOldPassCount: dprIrPass,
      irVsOldTotal: dprIrTotal,
      pageErrorCount: dprPageErrors,
      consoleErrorCount: dprConsoleErrors,
      max: {
        ink: dprVsChromeTotal > 0 ? max.ink : null,
        inkMass: dprVsChromeTotal > 0 ? max.inkMass : null,
        paint: dprVsChromeTotal > 0 ? max.paint : null,
        blob: dprVsChromeTotal > 0 ? max.blob : null,
        maxBoxDeltaPx: dprVsChromeTotal > 0 ? max.maxBoxDeltaPx : null
      },
      l1MeasureTextBurst: burst,
      scenarios: scenarioMetrics
    };
  }

  const summaryRows = Array.isArray(summary.rows) ? summary.rows : [];
  const negativeControls = isObject(data.negativeControls) ? data.negativeControls : {};
  const negSummary = {};
  for (const dk of ["dpr1", "dpr2"]) {
    const neg = isObject(negativeControls[dk]) ? negativeControls[dk] : {};
    negSummary[dk] = {
      teethVerified: pickBoolean(neg.teethVerified),
      shift2pxRejected: isObject(neg.shift2px) ? pickBoolean(neg.shift2px.rejected) : null,
      wrongCharRejected: isObject(neg.wrongChar) ? pickBoolean(neg.wrongChar.rejected) : null
    };
  }

  const allVsChromePass = pickBoolean(summary.allVsChromeTextGatesPassBothDpr);
  const measureTextZeroBothDpr = pickBoolean(summary.measureTextZeroInL1BothDpr);
  const pureL1AdmittedBothDpr = pickBoolean(summary.allPureL1ScenariosAdmittedBothDpr);
  const negativeTeeth = pickBoolean(summary.negativeControlsAllTeethVerified);
  const dpr1Burst = byDpr.dpr1.l1MeasureTextBurst;
  const dpr2Burst = byDpr.dpr2.l1MeasureTextBurst;
  const measuredMeasureDeltaMax = (dpr1Burst.l1ProtoMeasureDelta !== null || dpr2Burst.l1ProtoMeasureDelta !== null)
    ? Math.max(dpr1Burst.l1ProtoMeasureDelta ?? 0, dpr2Burst.l1ProtoMeasureDelta ?? 0)
    : null;

  const metrics = {
    scenarioCount: pickNumber(summary.scenarioCount) ?? (scenarioIds.size > 0 ? scenarioIds.size : null),
    allVsChromeTextGatesPassBothDpr: allVsChromePass,
    allPureL1ScenariosAdmittedBothDpr: pureL1AdmittedBothDpr,
    negativeControlsAllTeethVerified: negativeTeeth,
    measureTextZeroInL1BothDpr: measureTextZeroBothDpr,
    vsChromeGatePassCount: vsChromePass,
    vsChromeGateTotal: vsChromeTotal,
    irVsOldPassCount: irVsOldPass,
    irVsOldTotal: irVsOldTotal,
    pureL1ScenarioDprPassCount: pureL1ScenarioDprCount,
    scenarioDprCount,
    thresholds,
    maxInk: vsChromeTotal > 0 ? overallMax.ink : null,
    maxInkMass: vsChromeTotal > 0 ? overallMax.inkMass : null,
    maxPaint: vsChromeTotal > 0 ? overallMax.paint : null,
    maxBlob: vsChromeTotal > 0 ? overallMax.blob : null,
    maxBoxDeltaPx: vsChromeTotal > 0 ? overallMax.maxBoxDeltaPx : null,
    measureTextDeltaMax: measuredMeasureDeltaMax,
    fillTextDeltaDpr1: dpr1Burst.l1ProtoFillDelta,
    fillTextDeltaDpr2: dpr2Burst.l1ProtoFillDelta,
    pageErrorCount,
    consoleErrorCount,
    negativeControls: negSummary,
    byDpr
  };

  const fmt = (v, digits = 4) => (isFiniteNumber(v) ? Number(v.toFixed(digits)).toString() : "—");
  const summaryText = [
    "含文字 L1 文本槽像素硬门实测：4 个白名单场景（scenarioCount=" + String(metrics.scenarioCount) + "）在 DPR1/DPR2 下 vs Chrome 文字四件套（ink/inkMass/paint/blob）通过 " + vsChromePass + "/" + vsChromeTotal + "，allVsChromeTextGatesPassBothDpr=" + String(allVsChromePass),
    "最大 ink=" + fmt(metrics.maxInk) + "（≤" + (thresholds.inkMax ?? 0.5) + "）、最大 inkMass=" + fmt(metrics.maxInkMass, 5) + "（≤" + (thresholds.inkMassMax ?? 0.15) + "）、paint 最大=" + String(metrics.maxPaint) + "、blob 最大=" + String(metrics.maxBlob),
    "内部自洽 irVsOld（L1 更新 vs 冷挂载 target）通过 " + irVsOldPass + "/" + irVsOldTotal,
    "纯 L1 准入 allPureL1ScenariosAdmittedBothDpr=" + String(pureL1AdmittedBothDpr) + "，600 次 L1 切换 measureText 增量=" + String(metrics.measureTextDeltaMax) + "、fillText 增量 DPR1/2=" + String(metrics.fillTextDeltaDpr1) + "/" + String(metrics.fillTextDeltaDpr2) + "（measureTextZeroInL1BothDpr=" + String(measureTextZeroBothDpr) + "）",
    "负对照有牙 negativeControlsAllTeethVerified=" + String(negativeTeeth) + "，pageerror=" + String(pageErrorCount ?? "—") + "（DPR1/2 各 " + String(byDpr.dpr1.pageErrorCount ?? "—") + "/" + String(byDpr.dpr2.pageErrorCount ?? "—") + "）"
  ];
  if (allVsChromePass !== true) {
    summaryText.push("未达标项：" + (failedComparisons.length > 0 ? failedComparisons.slice(0, 8).join("、") : "allVsChromeTextGatesPassBothDpr !== true（详见源 JSON）"));
  }
  if (irVsOldPass !== irVsOldTotal && irVsOldTotal > 0) {
    summaryText.push("irVsOld 存在未通过项（" + irVsOldPass + "/" + irVsOldTotal + "）");
  }

  const caveats = [
    "本结果是在受控同源字体（Noto Sans CJK SC 同一份 OTF 字节同时供 FontFace 与 FontShaper）与预烘字形图集条件下，于远端 Chromium 140 固定像素参考环境（非本机正式持锁 M1 达标窗，webglRenderer 含 SwiftShader）验证的含文字 L1 TextSlot 渲染侧像素子项结果；不代表 M1 整体像素硬门（整页 IR 挂载 + 官方游戏 golden）或冷挂载 frameMs / GL 计数 / drawMs 硬门已全部通过。",
    "官方 computePaintBlob 会将 textRects 外扩涂白后再算 paint/blob，因此文字区域残差主要由 ink 与 inkMass 约束（本报告实测 ink 与 inkMass 均非零小残差，paint/blob 为 0 属涂白机制预期，不等于文字像素零差异）；字符串逐字内容仍需 textMismatches 校验。",
    "L1 准入仅限 pen-run 白名单字符：含 `·`（U+00B7）等非白名单标点会触发 penRun fastPath=false，packer 归并 missingAdvance 后返回 tier=2 / needsLayout=true（L2 回退），外层运行时必须路由到 L2，不得混入纯 L1。"
  ];
  const envNote = pickString(summary.nonExclusiveReferenceNote, data.environmentLabel);
  if (envNote) caveats.push("源报告环境定性：" + sanitize(envNote, 240));
  if (Array.isArray(data.caveats)) caveats.push(...collectStringList(data.caveats, sanitize, 6, 300));

  return { status: allVsChromePass === true ? "prototype-measured" : "pending", summary: summaryText.join("；") + "。", metrics, caveats };
}

function summarizeRemoteVerify(data, sanitize) {
  const browser = isObject(data.browser) ? data.browser : {};
  const br = isObject(browser.result) ? browser.result : {};
  const bk = isObject(br.kernel) ? br.kernel : {};
  const bDelta = isObject(bk.delta100) ? bk.delta100 : {};
  const bVsClean = isObject(bDelta.vsCleanFull) ? bDelta.vsCleanFull : {};
  const bMem = isObject(bk.memoryGrowth) ? bk.memoryGrowth : {};
  const bMemBig = isObject(bMem.bigCompareVsCleanFull) ? bMem.bigCompareVsCleanFull : {};
  const bMemPost = isObject(bMem.postGrowDeltaVsClean) ? bMem.postGrowDeltaVsClean : {};

  const nodeSelf = isObject(data.nodeSelfContained) ? data.nodeSelfContained : {};
  const nlk = isObject(nodeSelf.layoutKernel) ? nodeSelf.layoutKernel : {};
  const nDelta = isObject(nlk.delta100) ? nlk.delta100 : {};
  const nVsClean = isObject(nDelta.vsCleanFull) ? nDelta.vsCleanFull : {};

  const crossRaw = isObject(data.crossEnvironment) ? data.crossEnvironment : (isObject(br.crossEnvironment) ? br.crossEnvironment : {});
  const crossScenarios = {};
  let crossCount = 0;
  let crossBitExactCount = 0;
  let crossMaxAbsError = 0;
  for (const key of Object.keys(crossRaw).sort()) {
    const entry = crossRaw[key];
    if (!isObject(entry)) continue;
    crossCount += 1;
    const bitExact = pickBoolean(entry.bitExact);
    if (bitExact === true) crossBitExactCount += 1;
    if (isFiniteNumber(entry.maxAbsError)) crossMaxAbsError = Math.max(crossMaxAbsError, entry.maxAbsError);
    crossScenarios[key] = {
      ...pickNumericFields(entry, ["comparedValues", "maxAbsError"]),
      bitExact
    };
  }

  const fontsRaw = Array.isArray(br.fonts) ? br.fonts : [];
  const fonts = [];
  let lineCheckTotal = 0;
  let lineCheckMatch = 0;
  let maxStringAdvanceErrorPx = 0;
  let maxCharAdvanceErrorPx = 0;
  for (const f of fontsRaw) {
    if (!isObject(f)) continue;
    const lc = Array.isArray(f.lineChecks) ? f.lineChecks : [];
    let fontLineMatch = 0;
    for (const item of lc) {
      if (isObject(item) && item.lineCountMatch === true) fontLineMatch += 1;
    }
    lineCheckTotal += lc.length;
    lineCheckMatch += fontLineMatch;
    const strMax = isObject(f.stringAdvanceError) ? pickNumber(f.stringAdvanceError.max) : null;
    const charMax = isObject(f.charAdvanceError) ? pickNumber(f.charAdvanceError.max) : null;
    if (strMax !== null) maxStringAdvanceErrorPx = Math.max(maxStringAdvanceErrorPx, strMax);
    if (charMax !== null) maxCharAdvanceErrorPx = Math.max(maxCharAdvanceErrorPx, charMax);
    fonts.push({
      key: pickString(f.key) || null,
      faceIndex: pickNumber(f.faceIndex),
      ok: pickBoolean(f.ok),
      stringAdvanceMaxErrorPx: strMax,
      charAdvanceMaxErrorPx: charMax,
      lineCheckMatchCount: fontLineMatch,
      lineCheckTotal: lc.length,
      allLineCountsMatch: pickBoolean(f.allLineCountsMatch)
    });
  }

  const npmTest = isObject(data.npmTest) ? data.npmTest : {};
  const npmSummary = isObject(npmTest.summary) ? npmTest.summary : {};
  const pageErrorCount = pickNumber(browser.pageErrorCount, Array.isArray(browser.pageErrors) ? browser.pageErrors.length : undefined, isObject(br.errors) ? br.errors.pageErrorCount : undefined);
  const consoleErrorCount = pickNumber(browser.consoleErrorCount, Array.isArray(browser.consoleErrors) ? browser.consoleErrors.length : undefined);
  const chromiumVersion = pickString(browser.chromiumVersion);
  const overallPass = pickBoolean(data.overallPass);
  const allBitExact = pickBoolean(br.crossEnvironmentAllBitExact) ?? (crossCount > 0 && crossBitExactCount === crossCount);

  const metrics = {
    overallPass,
    chromiumVersion,
    nodeVersion: pickString(isObject(data.environment) ? data.environment.nodeVersion : null),
    kernelBrowserDeltaRounds: pickNumber(bDelta.rounds),
    kernelBrowserDeltaNonOkCount: pickNumber(bDelta.nonOkCount),
    kernelBrowserDeltaMaxAbsErrorPx: pickNumber(bVsClean.maxAbsError),
    kernelBrowserDeltaBitExact: pickBoolean(bVsClean.bitExact),
    kernelNodeDeltaRounds: pickNumber(nDelta.rounds),
    kernelNodeDeltaMaxAbsErrorPx: pickNumber(nVsClean.maxAbsError),
    browserMemoryGrew: pickBoolean(bDelta.memoryGrew),
    browserMemoryBytesBefore: pickNumber(bDelta.memoryBytesBefore),
    browserMemoryBytesAfterBig: pickNumber(bDelta.memoryBytesAfterBig),
    browserMemoryGrowMaxErrorPx: pickNumber(bMemBig.maxAbsError),
    browserPostGrowDeltaMaxErrorPx: pickNumber(bMemPost.maxAbsError),
    crossEnvironmentAllBitExact: allBitExact,
    crossEnvironmentScenarioCount: crossCount,
    crossEnvironmentBitExactCount: crossBitExactCount,
    crossEnvironmentMaxAbsError: crossCount > 0 ? crossMaxAbsError : null,
    crossEnvironmentScenarios: crossScenarios,
    fontCount: fonts.length,
    fontMaxStringAdvanceErrorPx: fonts.length > 0 ? maxStringAdvanceErrorPx : null,
    fontMaxCharAdvanceErrorPx: fonts.length > 0 ? maxCharAdvanceErrorPx : null,
    fontLineCountMatchCount: lineCheckMatch,
    fontLineCountTotal: lineCheckTotal,
    fonts,
    pageErrorCount,
    consoleErrorCount,
    npmTestExitCode: pickNumber(npmTest.exitCode),
    npmTestTests: pickNumber(npmSummary.tests),
    npmTestPass: pickNumber(npmSummary.pass),
    npmTestFail: pickNumber(npmSummary.fail),
    npmTestSkipped: pickNumber(npmSummary.skipped)
  };

  const summaryText = [
    "远端 Linux Chromium 自有内核与字体跨平台验证：overallPass=" + String(overallPass) + "，Chromium " + (chromiumVersion || "—") + " / Node " + (metrics.nodeVersion || "—"),
    "Chromium 页内自有内核 " + String(metrics.kernelBrowserDeltaRounds ?? "—") + " 次增量 updateDelta 非 OK=" + String(metrics.kernelBrowserDeltaNonOkCount) + "、与 Clean Full 最大误差=" + String(metrics.kernelBrowserDeltaMaxAbsErrorPx) + "px（bitExact=" + String(metrics.kernelBrowserDeltaBitExact) + "）；memory.grow 扩容（" + String(metrics.browserMemoryBytesBefore) + "→" + String(metrics.browserMemoryBytesAfterBig) + "B）后最大误差=" + String(metrics.browserMemoryGrowMaxErrorPx) + "px、扩容后继续增量误差=" + String(metrics.browserPostGrowDeltaMaxErrorPx) + "px",
    "Linux Node vs Chromium 跨环境 Float32 逐位比较 bitExact=" + String(allBitExact) + "（" + crossBitExactCount + "/" + crossCount + " 场景，最大误差 " + String(metrics.crossEnvironmentMaxAbsError) + "）",
    "FontShaper vs Canvas measureText 整串最大误差 " + String(metrics.fontMaxStringAdvanceErrorPx) + " px，换行行数一致 " + lineCheckMatch + "/" + lineCheckTotal + "，pageerror=" + String(pageErrorCount) + "、console.error=" + String(consoleErrorCount),
    "补充：远端独立 npm test 退出码=" + String(metrics.npmTestExitCode) + "（tests=" + String(metrics.npmTestTests) + "，pass=" + String(metrics.npmTestPass) + "，fail=" + String(metrics.npmTestFail) + "，skipped=" + String(metrics.npmTestSkipped) + "；失败项为外部基线路径依赖用例）"
  ].join("；") + "。";

  const caveats = [
    "本验证在远端 Linux（腾讯云 Ubuntu 24.04）非独占参考环境执行，验证对象是自有 Rust 布局内核 wasm 与 FontShaper 在 Linux Node / Chromium 中的数值正确性与跨环境确定性，不是正式持锁浏览器帧时序达标窗。",
    "字体度量对拍中 FontShaper 按 cmap advance + kern 表直读（不含完整 GPOS shaping 与 hinting 管线），与 Chromium measureText 存在模型差异（NotoSansCJK 整串最大约 0.0009px），源报告如实报告误差不强行判 0。",
    "远端服务器未安装 cargo/rustc，仅测试已提交的 dist/*.wasm 产物；字体二进制仅经内存/临时路由使用，未写入仓库。",
    "远端公开仓独立 npm test 有 1 个用例失败（r2-regression.test.mjs 强制要求外部 typora 基线 wasm 路径 baseline root required），属外部基线依赖问题，不代表自有内核数值错误（详见源报告 §2）。"
  ];
  for (const item of data.browserFindings || []) {
    if (isNonEmptyString(item)) caveats.push(sanitize(item, 240));
  }

  const status = overallPass === true && metrics.kernelBrowserDeltaMaxAbsErrorPx === 0 && allBitExact === true && pageErrorCount === 0
    ? "prototype-measured"
    : "pending";
  if (status === "pending") {
    caveats.push("源报告核心验证未全部满足通过条件（overallPass / 内核误差 / 跨环境 bitExact / pageerror 检查未全过），标为 pending 待复核");
  }
  return { status, summary: summaryText, metrics, caveats };
}

function summarizeMs1Audit(data, sanitize) {
  const summary = isObject(data.summary) ? data.summary : {};
  const gatesRaw = isObject(data.gates) ? data.gates : {};
  const gates = {};
  const gateStatuses = {};
  for (let i = 1; i <= 6; i += 1) {
    const g = gatesRaw["gate" + i];
    const obj = isObject(g) ? g : {};
    const st = pickString(obj.status) || pickString(summary["gate" + i + "Status"]) || "unknown";
    gateStatuses["gate" + i] = st;
    gates["gate" + i] = { id: pickNumber(obj.id) ?? i, name: pickString(obj.name), status: st };
  }

  const g1 = isObject(gatesRaw.gate1) ? gatesRaw.gate1 : {};
  const g2 = isObject(gatesRaw.gate2) ? gatesRaw.gate2 : {};
  const crateTests = isObject(g2.crateTestsRun) ? g2.crateTestsRun : {};
  const g3 = isObject(gatesRaw.gate3) ? gatesRaw.gate3 : {};
  const g3Checks = isObject(g3.checks) ? g3.checks : {};
  const g4 = isObject(gatesRaw.gate4) ? gatesRaw.gate4 : {};
  const pg = isObject(g4.pixelGates) ? g4.pixelGates : {};
  const pgChecks = isObject(pg.checks) ? pg.checks : {};
  const pgRows = Array.isArray(pg.rows) ? pg.rows : [];
  const div = isObject(g4.divergences) ? g4.divergences : {};
  const gs = isObject(g4.goldenSelftest) ? g4.goldenSelftest : {};
  const g5 = isObject(gatesRaw.gate5) ? gatesRaw.gate5 : {};
  const g6 = isObject(gatesRaw.gate6) ? gatesRaw.gate6 : {};

  const knownUnmetCount = Array.isArray(g5.knownUnmet) ? g5.knownUnmet.length : null;
  const pendingBrowserCount = Array.isArray(g5.pendingBrowserWindowChecklist) ? g5.pendingBrowserWindowChecklist.length : null;
  const passGateCount = Object.values(gateStatuses).filter((s) => s === "pass").length;

  const metrics = {
    gateStatuses,
    passGateCount,
    totalGateCount: 6,
    ms1DataFlowScenariosPass: pickBoolean(summary.ms1DataFlowScenariosPass),
    m34WindowValid: pickBoolean(summary.m34WindowValid),
    m71MergedInCheckout: pickBoolean(summary.m71MergedInCheckout),
    gate1: {
      runtimeSrcScannedFileCount: pickNumber(g1.runtimeSrcScannedFileCount),
      runtimeSrcNodeImportCount: pickNumber(g1.runtimeSrcNodeImportCount),
      trackedTargetPathCount: pickNumber(g1.trackedTargetPathCount),
      trackedFontBinaryCount: pickNumber(g1.trackedFontBinaryCount)
    },
    gate2: {
      crateTestsTotal: pickNumber(crateTests.totalTests),
      crateTestsPass: pickNumber(crateTests.totalPass),
      crateTestsFail: pickNumber(crateTests.totalFail),
      allExitZero: pickBoolean(crateTests.allExitZero)
    },
    gate3: {
      l2Mode: pickString(g3.l2Mode),
      scenarioA: pickBoolean(g3Checks.scenarioA),
      scenarioB: pickBoolean(g3Checks.scenarioB),
      scenarioC: pickBoolean(g3Checks.scenarioC),
      scenarioD: pickBoolean(g3Checks.scenarioD)
    },
    gate4: {
      pixelGatesVsChromePass: pickBoolean(pgChecks.vsChromePaintAndBlobPass),
      pixelGatesIrVsOldDeltaGt4AllZero: pickBoolean(pgChecks.irVsOldDeltaGt4AllZero),
      pixelGatesIrVsOldMaxDeltaAllLe2: pickBoolean(pgChecks.irVsOldMaxDeltaAllLe2),
      pixelGatesRows: pgRows.length,
      divergencesChromePass: pickNumber(div.chromePassCount),
      divergencesChromeTotal: pickNumber(div.chromeTotalCount),
      divergencesTyporaPass: pickNumber(div.typoraPassCount),
      divergencesTyporaTotal: pickNumber(div.typoraTotalCount),
      goldenSelftestOverallPass: pickBoolean(gs.overallPass),
      goldenSelftestNegativeRejected: pickNumber(gs.negativeRejectedCount),
      goldenSelftestNegativeTotal: pickNumber(gs.negativeTotal)
    },
    gate5: {
      m34WindowValidActual: pickBoolean(g5.m34WindowValidActual),
      knownUnmetCount,
      pendingBrowserWindowChecklistCount: pendingBrowserCount
    },
    gate6: {
      unexpectedCount: pickNumber(g6.unexpectedCount),
      totalChangedOrUntrackedEntries: pickNumber(g6.totalChangedOrUntrackedEntries)
    }
  };

  const knownUnmetTitles = Array.isArray(g5.knownUnmet)
    ? g5.knownUnmet.slice(0, 6).map((item) => sanitize(isObject(item) ? String(item.item || "") : String(item), 140)).filter(Boolean)
    : [];

  const summaryText = [
    "MS1 六道闸汇总（executionMode=" + (pickString(data.executionMode) || "—") + "）：" + passGateCount + "/6 闸 status=pass（闸1=" + gateStatuses.gate1 + "、闸2=" + gateStatuses.gate2 + "、闸3=" + gateStatuses.gate3 + "、闸4=" + gateStatuses.gate4 + "、闸5=" + gateStatuses.gate5 + "、闸6=" + gateStatuses.gate6 + "）",
    "闸1 运行时 node: 导入 " + String(metrics.gate1.runtimeSrcNodeImportCount) + " 处；闸2 自有内核/字体 crate 测试 pass=" + String(metrics.gate2.crateTestsPass) + "/" + String(metrics.gate2.crateTestsTotal) + "；闸3 纯 Node 数据流场景 A–D 通过=" + String(metrics.ms1DataFlowScenariosPass) + "（L2 模式 " + (metrics.gate3.l2Mode || "—") + "）",
    "闸4 已合入证据汇总：vsChrome paint/blob 通过=" + String(metrics.gate4.pixelGatesVsChromePass) + "，但 irVsOld delta>4 全 0=" + String(metrics.gate4.pixelGatesIrVsOldDeltaGt4AllZero) + "（DPR2 irOriginal delta>4 未过内部增强门）；golden 自测 overallPass=" + String(metrics.gate4.goldenSelftestOverallPass) + "；typora 基线 divergences 通过 " + String(metrics.gate4.divergencesTyporaPass) + "/" + String(metrics.gate4.divergencesTyporaTotal),
    "闸5 留门清单：M34 windowValid=" + String(metrics.gate5.m34WindowValidActual) + "、已知未达标项 " + String(knownUnmetCount) + " 项、待正式浏览器窗清单 " + String(pendingBrowserCount) + " 项" + (knownUnmetTitles.length ? "（含：" + knownUnmetTitles.slice(0, 3).join("；") + " 等）" : "")
  ].join("；") + "。";

  const caveats = [
    "六道闸为工程与数据流组装检查（其中本次执行为纯 Node、未启动浏览器），闸 1/2/3/6 pass 不等于 M1/M2 里程碑硬门达标。",
    "闸 5 记录了已知未达标项（M34 windowValid=false、MS1 组装管线正式浏览器窗冷挂载/L1/滚动帧时序未测、M47 像素门仅为纯矢量夹具、M33 基线分歧未修复、pixel-gates DPR2 irOriginal.irVsOld 未过内部停稳门）。",
    "闸 4 状态为 evidence-collected-with-scope-limits：vsChrome paint/blob 虽通过（纯矢量夹具无文本节点，ink/inkMass 为 notApplicable），但 DPR2 irOriginal.irVsOld 未达标（delta>4=24331、maxDelta=215），且尚未完成 MS1 组装管线在正式浏览器窗对真实游戏手牌/HUD 的集成像素与行为对拍。",
    "闸 3 场景 B 的 L1 单槽均摊耗时为 Node 同步任务内数据流口径（非浏览器正式窗 frameMs / 计时硬门证据）。"
  ];
  if (isNonEmptyString(g4.scopeLimitNote)) caveats.push(sanitize(g4.scopeLimitNote, 260));

  return { status: "prototype-measured", summary: summaryText, metrics, caveats };
}

function collectReportDirAssets(auditRoot, reportDirRel, rawSubdir, includeImages, rawFiles) {
  const dir = path.join(auditRoot, ...reportDirRel.split("/"));
  const sources = [];
  const images = {};
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return { sources, images };
  const pattern = includeImages ? /\.(?:md|json|png|jpe?g)$/i : /\.(?:md|json)$/i;
  for (const absFile of walkFiles(dir, (name) => pattern.test(name))) {
    const relUnder = toPosix(path.relative(dir, absFile));
    const isBinary = /\.(?:png|jpe?g)$/i.test(absFile);
    const bytes = isBinary ? readFileSync(absFile) : Buffer.from(normalizeTextToLf(readFileSync(absFile)), "utf8");
    const rawRel = rawSubdir + "/" + relUnder;
    rawFiles.set(rawRel, bytes);
    const url = rawPointerFor(rawRel, bytes);
    sources.push({ sourceRel: "../audit/" + reportDirRel + "/" + relUnder, sha256: sha256Hex(bytes), raw: url });
    if (isBinary) images[reportDirRel + "/" + relUnder] = url;
  }
  sources.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));
  return { sources, images };
}

function collectOptionalReportExperiment({ auditRoot, rawFiles, sanitize, id, phase, name, jsonRel, mdRel, rawSubdir, includeImages, pendingSummary, summarize }) {
  const jsonSource = readJsonSource(auditRoot, jsonRel);
  const mdSource = readTextSource(auditRoot, mdRel);
  const assets = collectReportDirAssets(auditRoot, path.posix.dirname(jsonRel), rawSubdir, includeImages, rawFiles);
  const sources = assets.sources;
  const images = Object.keys(assets.images).length > 0 ? assets.images : undefined;

  if (jsonSource) {
    const extracted = summarize(jsonSource.data, sanitize);
    const caveats = extracted.caveats.slice();
    if (!mdSource) caveats.push("缺少人类可读汇总报告 " + mdRel + "（已按源 JSON 提取指标）");
    return makeExperiment({
      id,
      phase,
      name,
      status: extracted.status,
      summary: extracted.summary,
      metrics: extracted.metrics,
      sources,
      caveats,
      images
    });
  }

  const mdNote = mdSource ? "（已找到 " + path.posix.basename(mdRel) + "，但缺少结构化 " + path.posix.basename(jsonRel) + "）" : "";
  return makeExperiment({
    id,
    phase,
    name,
    status: "pending",
    summary: pendingSummary + "（缺少 " + jsonRel + "）" + mdNote + "，未运行/待实测。",
    metrics: {},
    sources,
    caveats: ["未找到 " + jsonRel + "，未运行/待实测"],
    images
  });
}

function makeExperiment({ id, phase, name, status, summary, metrics, sources, caveats, images }) {
  const item = { id };
  if (phase) item.phase = phase;
  item.name = name;
  item.status = status;
  item.summary = summary;
  item.metrics = metrics;
  item.artifacts = sources.map((s) => s.raw);
  item.caveats = caveats;
  item.artifactSources = sources;
  if (images && Object.keys(images).length > 0) item.images = images;
  return item;
}

export function hasExtraReports(auditRoot) {
  if (!isNonEmptyString(auditRoot)) return false;
  const probes = [
    ...M0B_REPORT_FILES,
    ...M1_BATCH_REPORT_FILES,
    MOUNTIR_RESULTS_REL,
    DIVERGENCES_RESULTS_REL,
    FOUR_BLOCKS_BASELINE_REL,
    TEXT_PIXEL_GATE_JSON_REL,
    TEXT_PIXEL_GATE_MD_REL,
    REMOTE_VERIFY_JSON_REL,
    REMOTE_VERIFY_MD_REL,
    MS1_AUDIT_JSON_REL,
    MS1_AUDIT_MD_REL,
    "reports/mountir"
  ];
  return probes.some((rel) => existsSync(path.join(auditRoot, ...rel.split("/"))));
}

export function collectExtraReports(auditRoot) {
  const rawFiles = new Map();
  const sanitize = createSanitizer(auditRoot);
  const experiments = [];
  const phaseUpdates = {};
  let m0bNode = null;

  const registerText = (source, rawRelPath) => {
    rawFiles.set(rawRelPath, source.bytes);
    return sourceRecord(source, rawRelPath);
  };

  // ① M0b 运行时采样报告组
  const m0bPresence = M0B_REPORT_FILES.map((rel) => existsSync(path.join(auditRoot, ...rel.split("/"))));
  const fourBlocksSource = readJsonSource(auditRoot, FOUR_BLOCKS_BASELINE_REL);
  const m0bGroupPresent = m0bPresence.some(Boolean);
  const m1BatchProbe = existsSync(path.join(auditRoot, "reports", "m1", "batch-prototype.json"))
    || existsSync(path.join(auditRoot, "reports", "m1", "BATCH-PROTOTYPE-REPORT.md"));
  const mountirProbe = existsSync(path.join(auditRoot, ...MOUNTIR_RESULTS_REL.split("/")))
    || existsSync(path.join(auditRoot, "reports", "mountir"));
  const divergencesProbe = existsSync(path.join(auditRoot, ...DIVERGENCES_RESULTS_REL.split("/")));
  const fourBlocksProbe = Boolean(fourBlocksSource);
  const textPixelGateProbe = existsSync(path.join(auditRoot, ...TEXT_PIXEL_GATE_JSON_REL.split("/")))
    || existsSync(path.join(auditRoot, ...TEXT_PIXEL_GATE_MD_REL.split("/")));
  const remoteVerifyProbe = existsSync(path.join(auditRoot, ...REMOTE_VERIFY_JSON_REL.split("/")))
    || existsSync(path.join(auditRoot, ...REMOTE_VERIFY_MD_REL.split("/")));
  const ms1AuditProbe = existsSync(path.join(auditRoot, ...MS1_AUDIT_JSON_REL.split("/")))
    || existsSync(path.join(auditRoot, ...MS1_AUDIT_MD_REL.split("/")));
  const anyExtraPresent = m0bGroupPresent || m1BatchProbe || mountirProbe || divergencesProbe || fourBlocksProbe || textPixelGateProbe || remoteVerifyProbe || ms1AuditProbe;

  if (!anyExtraPresent) {
    return { present: false, m0b: null, experiments: [], phaseUpdates: {}, rawFiles, sanitize };
  }

  // ② M1 批 A 原型 + mountIR 原型报告组
  const m1BatchJson = readJsonSource(auditRoot, "reports/m1/batch-prototype.json");
  const m1BatchMd = readTextSource(auditRoot, "reports/m1/BATCH-PROTOTYPE-REPORT.md");
  const mountirJson = readJsonSource(auditRoot, MOUNTIR_RESULTS_REL);

  {
    const m0bRawMap = {};
    const m0bSources = [];
    const m0bGames = {};
    const m0bGameSummaries = [];
    for (const game of M0B_GAMES) {
      const src = readJsonSource(auditRoot, game.rel);
      if (src) {
        const rawRel = "m0b/" + game.rel.split("/").pop();
        const rec = registerText(src, rawRel);
        m0bRawMap[game.rawKey] = rec.raw;
        m0bSources.push(rec);
        const gameSummary = summarizeM0bGame(src.data, game.id, rec.raw, sanitize);
        m0bGames[game.id] = gameSummary;
        m0bGameSummaries.push(gameSummary);
      } else {
        m0bRawMap[game.rawKey] = null;
        m0bGames[game.id] = buildPendingM0bGame(game.id, game.rel, sanitize);
      }
    }

    const m0bMdSource = readTextSource(auditRoot, "reports/m0b/M0B-RUNTIME-REPORT.md");
    if (m0bMdSource) {
      const rec = registerText(m0bMdSource, "m0b/M0B-RUNTIME-REPORT.md");
      m0bRawMap.md = rec.raw;
      m0bSources.push(rec);
    } else {
      m0bRawMap.md = null;
    }

    const jsonCount = m0bGameSummaries.length;
    const m0bEvidenceStatus = jsonCount === 2 ? "measured" : (jsonCount > 0 || m0bSources.length > 0 ? "partial" : "pending");
    const expStatus = jsonCount === 2 ? "prototype-measured" : "pending";
    const stepsTotal = m0bGameSummaries.reduce((sum, g) => sum + (g.sampling.stepsTotal || 0), 0);
    const stepsPassed = m0bGameSummaries.reduce((sum, g) => sum + (g.sampling.stepsPassed || 0), 0);
    const domCalls = m0bGameSummaries.reduce((sum, g) => sum + (g.domWrites.calls || 0), 0);
    const domChanged = m0bGameSummaries.reduce((sum, g) => sum + (g.domWrites.changed || 0), 0);

    const expSummary = jsonCount === 2
      ? "M0b 运行时 DOM 采样两款游戏 JSON 齐备（clash-royale 与 boxhead 均已实测）：步骤通过 " + stepsPassed + "/" + stepsTotal + "，DOM 写调用 " + domCalls + " 次 / 实际变更 " + domChanged + " 次；L1/L2/L3 为【估算】，未测计时硬门。"
      : jsonCount === 1
        ? "M0b 运行时采样部分完成（已采集 " + m0bGameSummaries[0].gameId + "，另一款未运行/待实测）：步骤通过 " + stepsPassed + "/" + stepsTotal + "，DOM 写调用 " + domCalls + " 次 / 实际变更 " + domChanged + " 次。"
        : "M0b 运行时 DOM 采样未运行/待实测：缺少两款游戏的 runtime JSON 报告（对应实验项标记 pending）。";

    const expMetrics = {
      gamesMeasured: jsonCount,
      gamesExpected: 2,
      stepsTotal,
      stepsPassed,
      stepsCompletionRate: stepsTotal > 0 ? stepsPassed / stepsTotal : null,
      domWriteCalls: domCalls,
      domWriteChanged: domChanged,
      domWriteChangeRate: domCalls > 0 ? domChanged / domCalls : null,
      perGame: Object.fromEntries(Object.entries(m0bGames).map(([id, g]) => [id, g.metrics]))
    };

    const expCaveats = [];
    for (const g of Object.values(m0bGames)) {
      for (const c of g.caveats || []) {
        if (!expCaveats.includes(c) && expCaveats.length < 16) expCaveats.push(c);
      }
    }
    for (const id of ["clash-royale", "boxhead"]) {
      if (m0bGames[id].status === "pending") expCaveats.push(m0bGames[id].summary);
    }
    if (m0bGroupPresent && !m0bMdSource) expCaveats.push("缺少 reports/m0b/M0B-RUNTIME-REPORT.md（人类可读汇总报告未生成）");

    experiments.push(makeExperiment({
      id: "m0b-runtime-sampling",
      phase: "M0b",
      name: "M0b 运行时 DOM 采样与模板覆盖复核",
      status: expStatus,
      summary: expSummary,
      metrics: expMetrics,
      sources: m0bSources.slice().sort((a, b) => a.sourceRel.localeCompare(b.sourceRel)),
      caveats: expCaveats
    }));

    const allM0bCaveats = [];
    for (const g of Object.values(m0bGames)) {
      for (const c of g.caveats || []) if (!allM0bCaveats.includes(c)) allM0bCaveats.push(c);
    }

    m0bNode = {
      evidenceStatus: m0bEvidenceStatus,
      status: expStatus,
      summary: m0bEvidenceStatus === "measured"
        ? "两款游戏 M0b 运行时 DOM 采样 JSON 齐备（实测计数 + L1/L2/L3【估算】归类）；步骤通过 " + stepsPassed + "/" + stepsTotal + "，M0b 干净窗四块与计时硬门仍需结合基线报告判定。"
        : (m0bEvidenceStatus === "partial"
          ? "M0b 报告部分到位（已采集 " + jsonCount + "/2 款游戏 JSON）；缺失部分未运行/待实测。"
          : "M0b 运行时采样未运行/待实测（尚未发现 M0b 源报告）。"),
      source: {
        rootLabel: "../audit/reports/m0b",
        files: m0bSources.map((s) => ({ rel: s.sourceRel, sha256: s.sha256, raw: s.raw }))
      },
      raw: m0bRawMap,
      games: m0bGames,
      aggregate: {
        expectedGames: 2,
        measuredGames: jsonCount,
        stepsTotal,
        stepsPassed,
        stepsCompletionRate: stepsTotal > 0 ? stepsPassed / stepsTotal : null,
        domWriteCalls: domCalls,
        domWriteChanged: domChanged,
        domWriteChangeRate: domCalls > 0 ? domChanged / domCalls : null,
        dataQualityOkCount: m0bGameSummaries.filter((g) => g.health && g.health.dataQualityOk === true).length
      },
      caveats: allM0bCaveats
    };
    const batchRawRel = "experiments/m1";
    const batchSources = [];
    const batchImages = {};
    if (m1BatchJson) batchSources.push(registerText(m1BatchJson, batchRawRel + "/batch-prototype.json"));
    if (m1BatchMd) batchSources.push(registerText(m1BatchMd, batchRawRel + "/BATCH-PROTOTYPE-REPORT.md"));

    const m1DirResolved = path.resolve(auditRoot, "reports", "m1");
    for (const absImage of collectM1ImageSources(auditRoot, m1BatchJson ? m1BatchJson.data : null, m1BatchMd ? m1BatchMd.text : null)) {
      const relUnderM1 = toPosix(path.relative(m1DirResolved, absImage));
      const bytes = readFileSync(absImage);
      const rawRel = batchRawRel + "/" + relUnderM1;
      rawFiles.set(rawRel, bytes);
      const url = rawPointerFor(rawRel, bytes);
      batchImages["reports/m1/" + relUnderM1] = url;
      batchSources.push({ sourceRel: "../audit/reports/m1/" + relUnderM1, sha256: sha256Hex(bytes), raw: url });
    }
    batchSources.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));

    if (m1BatchJson) {
      const extracted = summarizeBatchPrototype(m1BatchJson.data, m1BatchMd ? m1BatchMd.text : null, sanitize);
      experiments.push(makeExperiment({
        id: "m1-batch-prototype",
        phase: "M1",
        name: "M1 批 A WebGL2 实例合批原型实测",
        status: "prototype-measured",
        summary: extracted.summary,
        metrics: extracted.metrics,
        sources: batchSources,
        caveats: extracted.caveats,
        images: batchImages
      }));
    } else {
      const mdNote = m1BatchMd ? "（已找到 BATCH-PROTOTYPE-REPORT.md，但缺少结构化 batch-prototype.json）" : "";
      experiments.push(makeExperiment({
        id: "m1-batch-prototype",
        phase: "M1",
        name: "M1 批 A WebGL2 实例合批原型实测",
        status: "pending",
        summary: "M1 批 A WebGL2 原型未运行/待实测：缺少 reports/m1/batch-prototype.json" + mdNote + "，无法提取结构化实测指标。",
        metrics: {},
        sources: batchSources,
        caveats: ["未找到 batch-prototype.json，指标为空；未运行/待实测"],
        images: batchImages
      }));
    }

    const mountirSources = [];
    const mountirImages = {};
    for (const absFile of collectMountirAssets(auditRoot)) {
      const relUnderMountir = toPosix(path.relative(path.join(auditRoot, "reports", "mountir"), absFile));
      const isBinary = /\.(?:png|jpe?g)$/i.test(absFile);
      const bytes = isBinary ? readFileSync(absFile) : Buffer.from(normalizeTextToLf(readFileSync(absFile)), "utf8");
      const rawRel = "experiments/mountir/" + relUnderMountir;
      rawFiles.set(rawRel, bytes);
      const url = rawPointerFor(rawRel, bytes);
      mountirSources.push({ sourceRel: "../audit/reports/mountir/" + relUnderMountir, sha256: sha256Hex(bytes), raw: url });
      if (isBinary) mountirImages["reports/mountir/" + relUnderMountir] = url;
    }
    mountirSources.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));

    if (mountirJson) {
      const loose = extractLooseMetrics(mountirJson.data, sanitize);
      const caveats = [];
      if (isObject(mountirJson.data) && Array.isArray(mountirJson.data.caveats)) {
        caveats.push(...collectStringList(mountirJson.data.caveats, sanitize, 12, 300));
      }
      if (isObject(mountirJson.data) && Array.isArray(mountirJson.data.limitations)) {
        caveats.push(...collectStringList(mountirJson.data.limitations, sanitize, 12, 300));
      }
      caveats.push("mountIR 原型指标摘自源 JSON，完整 M1 门禁是否通过以源报告 verdict 与统一门文档为准");
      experiments.push(makeExperiment({
        id: "m1-mountir-prototype",
        phase: "M1",
        name: "M1 mountIR 显式挂载原型实测",
        status: "prototype-measured",
        summary: "mountIR 原型结果已收入（结构化 JSON 可用，提取数值/计数指标 " + Object.keys(loose.metrics).length + " 项、数组计数 " + Object.keys(loose.counts).length + " 项）；详细口径见原始报告链接。",
        metrics: { ...loose.metrics, ...loose.counts },
        sources: mountirSources,
        caveats,
        images: mountirImages
      }));
    } else {
      experiments.push(makeExperiment({
        id: "m1-mountir-prototype",
        phase: "M1",
        name: "M1 mountIR 显式挂载原型实测",
        status: "pending",
        summary: "M1 mountIR 显式挂载原型未运行/待实测（缺少 " + MOUNTIR_RESULTS_REL + "）。",
        metrics: {},
        sources: mountirSources,
        caveats: ["未找到 reports/mountir/mountir-results.json，未运行/待实测"],
        images: mountirImages
      }));
    }

  }

  // ③ 可选独立报告源（存在才接入，缺失跳过不误判）
  const divergencesSource = readJsonSource(auditRoot, DIVERGENCES_RESULTS_REL);
  if (divergencesSource) {
    const rec = registerText(divergencesSource, "experiments/divergences/results.json");
    const loose = extractLooseMetrics(divergencesSource.data, sanitize);
    const metrics = { ...loose.metrics, ...loose.counts };
    experiments.push(makeExperiment({
      id: "divergences-live-results",
      name: "typora 基线偏离动态复现结果",
      status: "prototype-measured",
      summary: "已收入 divergences/results.json（提取数值/布尔指标 " + Object.keys(loose.metrics).length + " 项）；动态复现结论与逐项状态以源 JSON 原文为准。",
      metrics,
      sources: [rec],
      caveats: ["仅覆盖源文件已执行的复现用例；未执行用例不代表通过"]
    }));
  }

  if (fourBlocksSource) {
    const rawRel = "experiments/baseline/c8b2f04-four-blocks.json";
    const rec = registerText(fourBlocksSource, rawRel);
    const loose = extractLooseMetrics(fourBlocksSource.data, sanitize);
    const metrics = { ...loose.metrics, ...loose.counts };
    experiments.push(makeExperiment({
      id: "m0b-four-blocks-baseline",
      phase: "M0b",
      name: "c8b2f04 干净基线四块切屏与滚动重测",
      status: "prototype-measured",
      summary: "已收入 c8b2f04-four-blocks.json 基线四块重测数据（提取数值/布尔指标 " + Object.keys(loose.metrics).length + " 项）；windowValid 与门禁判定以源 JSON 为准。",
      metrics,
      sources: [rec],
      caveats: ["四块基线重测为 M0b 子项证据，不替代 M0b 其余 harness/GL/包装计数门"]
    }));
  }

  // ④ 文字像素门 / 远端跨平台验证 / MS1 六闸：与 mountIR 一致，任意外部源存在时均列出条目（缺 JSON 标 pending）
  experiments.push(collectOptionalReportExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "text-pixel-l1-gate",
    phase: "M1",
    name: "含文字 L1 文本槽像素硬门实测",
    jsonRel: TEXT_PIXEL_GATE_JSON_REL,
    mdRel: TEXT_PIXEL_GATE_MD_REL,
    rawSubdir: "experiments/text-pixel-gate",
    includeImages: true,
    pendingSummary: "含文字 L1 TextSlot 像素门未运行/待实测",
    summarize: summarizeTextPixelGate
  }));

  experiments.push(collectOptionalReportExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "remote-linux-chromium-verify",
    phase: "M1",
    name: "远端 Linux Chromium 自有内核与字体跨平台验证",
    jsonRel: REMOTE_VERIFY_JSON_REL,
    mdRel: REMOTE_VERIFY_MD_REL,
    rawSubdir: "experiments/remote-verify",
    includeImages: false,
    pendingSummary: "远端 Linux Node 与 Chromium 自有内核/字体跨平台验证未运行/待实测",
    summarize: summarizeRemoteVerify
  }));

  experiments.push(collectOptionalReportExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "ms1-six-gate-summary",
    phase: "M1",
    name: "MS1 六道闸端到端组装汇总",
    jsonRel: MS1_AUDIT_JSON_REL,
    mdRel: MS1_AUDIT_MD_REL,
    rawSubdir: "experiments/ms1",
    includeImages: false,
    pendingSummary: "MS1 六道闸汇总未运行/待实测",
    summarize: summarizeMs1Audit
  }));

  for (const phaseId of ["M0b", "M1"]) {
    const related = experiments.filter((exp) => exp.phase === phaseId);
    const measuredCount = related.filter((exp) => exp.status === "prototype-measured").length;
    const evidenceStatus = related.length > 0 && measuredCount === related.length
      ? "measured"
      : (measuredCount > 0 || related.some((exp) => exp.artifacts.length > 0) ? "partial" : "pending");
    if (evidenceStatus !== "pending") {
      phaseUpdates[phaseId] = {
        evidenceStatus,
        experimentIds: related.map((exp) => exp.id)
      };
    }
  }

  return {
    present: true,
    m0b: m0bNode,
    experiments,
    phaseUpdates,
    rawFiles
  };
}

