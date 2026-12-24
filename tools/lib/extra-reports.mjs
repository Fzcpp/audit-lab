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
  const anyExtraPresent = m0bGroupPresent || m1BatchProbe || mountirProbe || divergencesProbe || fourBlocksProbe;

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

