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
export const DOM_P0_JSON_REL = "reports/dom-p0/dom-p0-results.json";
export const DOM_P0_MD_REL = "reports/dom-p0/DOM-P0-DIFF-REPORT.md";
export const GL_GATE_JSON_REL = "reports/gl-gate/gl-gate-verify.json";
export const GL_GATE_MD_REL = "reports/gl-gate/GL-GATE-VERIFY-REPORT.md";
export const LK2_PREBAKE_JSON_REL = "reports/lk2-prebake/lk2-prebake-results.json";
export const LK2_PREBAKE_MD_REL = "reports/lk2-prebake/LK2-PREBAKE-REPORT.md";
export const LK2_PREBAKE_MANIFEST_REL = "reports/lk2-prebake/manifest.json";
export const STATE_PATCHES_JSON_REL = "reports/state-patches/state-patches-results.json";
export const STATE_PATCHES_MD_REL = "reports/state-patches/STATE-PATCHES-REPORT.md";
export const FONT_BAKE_JSON_REL = "reports/font-bake/font-bake-results.json";
export const FONT_BAKE_MD_REL = "reports/font-bake/FONT-BAKE-REPORT.md";
export const FONT_BAKE_MANIFEST_REL = "reports/font-bake/font-bake-manifest.json";
export const PIXEL_GATES_JSON_REL = "reports/pixel-gates/pixel-gates-results.json";
export const PIXEL_GATES_UPDATED_JSON_REL = "reports/pixel-gates/updated/pixel-gates-results.json";
export const PIXEL_GATES_MD_REL = "reports/pixel-gates/PIXEL-GATES-REPORT.md";
export const BATCH_PROTOTYPE_JSON_REL = "reports/m1/batch-prototype.json";
export const BATCH_PROTOTYPE_MD_REL = "reports/m1/BATCH-PROTOTYPE-REPORT.md";

export const APPEND_ONLY_JSON_RELS = [
  DOM_P0_JSON_REL,
  GL_GATE_JSON_REL,
  LK2_PREBAKE_JSON_REL,
  STATE_PATCHES_JSON_REL,
  FONT_BAKE_JSON_REL
];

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
      const relUnderM1 = toPosix(path.relative(m1Dir, abs));
      if (relUnderM1 === "official-golden" || relUnderM1.startsWith("official-golden/")) return;
      relSet.add(relUnderM1);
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
    const relUnderM1 = toPosix(path.relative(m1Dir, abs));
    if (relUnderM1 === "official-golden" || relUnderM1.startsWith("official-golden/")) continue;
    relSet.add(relUnderM1);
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

function summarizeDomP0Bridge(data, sanitize) {
  const stats = isObject(data.stats) ? data.stats : {};
  const selfCheck = isObject(data.selfCheck) ? data.selfCheck : {};
  const boundary = isObject(data.coverageBoundary) ? data.coverageBoundary : {};
  const totalCases = pickNumber(stats.totalCases, Array.isArray(data.caseResults) ? data.caseResults.length : undefined);

  const armsRaw = isObject(stats.arms) ? stats.arms : {};
  const arms = {};
  const byCategory = {};
  for (const armKey of ["pure-js-bridge-core", "bridge-over-dom-adapter"]) {
    const a = isObject(armsRaw[armKey]) ? armsRaw[armKey] : {};
    const catRaw = isObject(a.byCategory) ? a.byCategory : {};
    const cats = {};
    for (const ck of Object.keys(catRaw).sort()) {
      cats[ck] = pickNumericFields(catRaw[ck], ["total", "pass", "fail"]);
    }
    arms[armKey] = {
      ...pickNumericFields(a, ["pass", "fail", "passRate", "passPercent", "mismatchCount"]),
      byCategory: cats
    };
    for (const [ck, cv] of Object.entries(cats)) {
      if (!byCategory[ck]) byCategory[ck] = { total: cv.total ?? null };
      byCategory[ck][armKey + "Pass"] = cv.pass ?? null;
    }
  }

  const coverageGroups = Array.isArray(stats.coverageGroups)
    ? stats.coverageGroups.filter(isObject).map((g) => ({
      key: pickString(g.key) || null,
      label: pickString(g.label) ? sanitize(g.label, 140) : null,
      count: pickNumber(g.count)
    }))
    : [];

  const mismatchList = Array.isArray(data.mismatchList) ? data.mismatchList : [];
  const mismatchByCategory = {};
  const mismatchByArm = {};
  for (const m of mismatchList) {
    if (!isObject(m)) continue;
    const cat = pickString(m.category) || "unknown";
    const arm = pickString(m.armMode) || "unknown";
    mismatchByCategory[cat] = (mismatchByCategory[cat] || 0) + 1;
    mismatchByArm[arm] = (mismatchByArm[arm] || 0) + 1;
  }

  const findings = Array.isArray(data.findings) ? data.findings : [];
  const findingsBySeverity = {};
  for (const f of findings) {
    if (!isObject(f)) continue;
    const sev = pickString(f.severity) || "unknown";
    findingsBySeverity[sev] = (findingsBySeverity[sev] || 0) + 1;
  }

  let compareMoTrueCount = 0;
  let compareMoFalseCount = 0;
  for (const c of Array.isArray(data.caseResults) ? data.caseResults : []) {
    if (!isObject(c)) continue;
    if (c.compareMo === true) compareMoTrueCount += 1;
    else if (c.compareMo === false) compareMoFalseCount += 1;
  }

  const selfCheckMetrics = pickBooleanFields(selfCheck, [
    "chromeNativeDeterministic", "pureJsCoreDeterministic",
    "bridgeOverDomAdapterDeterministic", "negativeControlsAllDetected", "gatesPassed"
  ]);
  Object.assign(selfCheckMetrics, pickNumericFields(selfCheck, [
    "chromeNativeRunsCompared", "negativeControlsTotal", "negativeControlsDetected"
  ]));

  const metrics = {
    mission: pickString(data.mission) ? sanitize(data.mission, 40) : null,
    schemaVersion: data.schemaVersion ?? null,
    oracle: pickString(data.oracle) ? sanitize(data.oracle, 160) : null,
    totalCases,
    coverageGroupCount: coverageGroups.length,
    coverageGroups,
    compareMoTrueCount,
    compareMoFalseCount,
    pureJsPass: arms["pure-js-bridge-core"].pass ?? null,
    pureJsFail: arms["pure-js-bridge-core"].fail ?? null,
    pureJsPassRate: arms["pure-js-bridge-core"].passRate ?? null,
    pureJsPassPercent: pickNumber(stats.bridgeCoreP0PassRate, arms["pure-js-bridge-core"].passPercent),
    domAdapterPass: arms["bridge-over-dom-adapter"].pass ?? null,
    domAdapterFail: arms["bridge-over-dom-adapter"].fail ?? null,
    domAdapterPassRate: arms["bridge-over-dom-adapter"].passRate ?? null,
    domAdapterPassPercent: pickNumber(stats.bridgeOverDomP0PassRate, arms["bridge-over-dom-adapter"].passPercent),
    arms,
    byCategory,
    selfCheck: selfCheckMetrics,
    selfCheckGatesPassed: pickBoolean(selfCheck.gatesPassed),
    mismatchTotal: mismatchList.length,
    mismatchByCategory,
    mismatchByArm,
    findingCount: findings.length,
    findingsBySeverity,
    findings: findings.filter(isObject).map((f) => ({
      id: pickString(f.id) ? sanitize(f.id, 60) : null,
      severity: pickString(f.severity) ? sanitize(f.severity, 80) : null,
      title: pickString(f.title) ? sanitize(f.title, 180) : null,
      mismatchCount: pickNumber(f.mismatchCount),
      affectedCaseCount: Array.isArray(f.affectedCaseIds) ? f.affectedCaseIds.length : null
    })),
    formalTimingWindow: pickBoolean(boundary.formalTimingWindow)
  };

  const summary = [
    "DOM 桥 P0 差分基线轮（" + (metrics.mission || "M102") + "，Oracle=腾讯云原生 Chromium 140 真实 DOM，非 typora shim）：共 " + String(totalCases ?? "—") + " 个独立用例（" + coverageGroups.length + " 个覆盖组）",
    "pure-js-bridge-core 通过 " + String(metrics.pureJsPass ?? "—") + "/" + String(totalCases ?? "—") + "（" + String(metrics.pureJsPassPercent ?? "—") + "%），bridge-over-dom-adapter 通过 " + String(metrics.domAdapterPass ?? "—") + "/" + String(totalCases ?? "—") + "（" + String(metrics.domAdapterPassPercent ?? "—") + "%）——两臂均未 100% 通过",
    "mismatch 记录共 " + mismatchList.length + " 条（按臂：" + Object.entries(mismatchByArm).map(([k, v]) => k + "=" + v).join("、") + "），归为 " + findings.length + " 个根因/分组条目",
    "自检 gatesPassed=" + String(metrics.selfCheckGatesPassed) + "：Chrome 原生两臂重跑确定性=" + String(selfCheckMetrics.chromeNativeDeterministic) + "、纯 JS 确定性=" + String(selfCheckMetrics.pureJsCoreDeterministic) + "、DOM 适配臂确定性=" + String(selfCheckMetrics.bridgeOverDomAdapterDeterministic) + "、负对照检出 " + String(selfCheckMetrics.negativeControlsDetected ?? "—") + "/" + String(selfCheckMetrics.negativeControlsTotal ?? "—"),
    "落盘数字为该轮基线实测，不代表当前工作树最新通过率"
  ].join("；") + "。";

  const caveats = [
    "卡片展示的是源 JSON 落盘时的通过率与 mismatch 清单，不能用后续代码修复去推断或覆盖这些数字。",
    "本报告为非正式计时窗的正确性差分测量（formalTimingWindow=" + String(metrics.formalTimingWindow) + "），不测量帧预算/延迟，不作为 M1/M2 性能达标或 windowValid=true 基线证据；Oracle 为原生 Chrome DOM，不以 typora shim 当真值。",
    "MO 比对口径：innerHTML / activation / coalesce 类用例 compareMo=false（不比对中间态 MO 批次条数，DOM 终态/属性/dataset/事件仍严格比对）；同值短路跳过 MO 记录等差异仍计入 mismatch。",
    "bridge-over-dom-adapter 臂底层存储为原生 DOM 适配器，只能证明桥守卫/事件/innerHTML 拦截在原生存储上未破坏语义，不证明自研 HTML 解析器或序列化器独立等价。",
    "coalesce 覆盖边界：" + sanitize(boundary.coalesceHarnessOrchestrationDisclosure || boundary.compareMoPolicy || "同帧合并队列与屏障时机由 harness 宿主适配层编排", 380)
  ];
  if (isNonEmptyString(boundary.formalTimingStatement)) caveats.push(sanitize(boundary.formalTimingStatement, 260));

  return { status: "prototype-measured", summary, metrics, caveats };
}

function summarizeGlCounterGateVerify(data, sanitize) {
  const scenarios = isObject(data.scenarios) ? data.scenarios : {};
  const sa = isObject(scenarios.A_counterCorrectnessAndUnwrap) ? scenarios.A_counterCorrectnessAndUnwrap : {};
  const sb = isObject(scenarios.B_losslessPixelBoxVertexSelfCheck) ? scenarios.B_losslessPixelBoxVertexSelfCheck : {};
  const sc = isObject(scenarios.C_wrapperOverheadCoarseNonFormal) ? scenarios.C_wrapperOverheadCoarseNonFormal : {};
  const sd = isObject(scenarios.D_evaluatorNegativeAndPositiveTests) ? scenarios.D_evaluatorNegativeAndPositiveTests : {};

  const aAssertions = isObject(sa.assertions) ? sa.assertions : {};
  const aAssertionKeys = Object.keys(aAssertions);
  const aAssertionPass = aAssertionKeys.filter((k) => aAssertions[k] === true).length;

  const sbPixel = isObject(sb.pixelmatch) ? sb.pixelmatch : {};
  const sbBoxes = isObject(sb.boxes) ? sb.boxes : {};
  const sbVertices = isObject(sb.vertices) ? sb.vertices : {};
  const sbScene = isObject(sb.sceneRender) ? sb.sceneRender : {};
  const sbPageErr = isObject(sb.pageErrors) ? sb.pageErrors : {};

  const dNode = isObject(sd.nodeSide) ? sd.nodeSide : {};
  const dBrowser = isObject(sd.browserSide) ? sd.browserSide : {};
  const dNodeNeg = Array.isArray(dNode.negativeCases) ? dNode.negativeCases : [];
  const dNodePos = Array.isArray(dNode.positiveControls) ? dNode.positiveControls : [];
  const dBrowserNeg = Array.isArray(dBrowser.negativeCases) ? dBrowser.negativeCases : [];

  const mock = isObject(data.localMockSummary) ? data.localMockSummary : {};
  const mockSectionsRaw = isObject(mock.sections) ? mock.sections : {};
  const mockSections = {};
  let mockSectionPassCount = 0;
  for (const key of Object.keys(mockSectionsRaw).sort()) {
    const entry = mockSectionsRaw[key];
    const p = isObject(entry) ? pickBoolean(entry.pass) : null;
    mockSections[key] = p;
    if (p === true) mockSectionPassCount += 1;
  }

  const unitTests = isObject(data.unitTests) ? data.unitTests : {};
  const env = isObject(data.environment) ? data.environment : {};
  const formalM1Flag = pickBoolean(data.formalM1GlGateRunOnRealGames);
  const pass = pickBoolean(data.pass);

  const metrics = {
    pass,
    windowValid: pickBoolean(data.windowValid),
    chromeLockHeld: pickBoolean(data.chromeLockHeld),
    remoteBrowserFlockHeld: pickBoolean(data.remoteBrowserFlockHeld),
    remoteBrowserLockHeldDuringRun: pickBoolean(data.remoteBrowserLockHeldDuringRun),
    formalWindow: pickBoolean(data.formalWindow),
    formalM1GlGateRunOnRealGames: formalM1Flag,
    reportRevision: pickString(data.reportRevision),
    browserVersion: pickString(env.browserVersion),
    gpuBackend: pickString(env.gpuBackend) ? sanitize(env.gpuBackend, 120) : null,
    scenarioPassSummary: {
      scenarioAPass: pickBoolean(sa.pass),
      scenarioBPass: pickBoolean(sb.pass),
      scenarioDPass: pickBoolean(sd.pass),
      localMockPass: pickBoolean(mock.pass),
      unitTestsPassCount: pickNumber(unitTests.pass),
      unitTestsTotal: pickNumber(unitTests.tests),
      unitTestsFail: pickNumber(unitTests.fail),
      unitTestsSkipped: pickNumber(unitTests.skipped),
      unitTestsExitCode: pickNumber(unitTests.exitCode)
    },
    localMockSummary: {
      mode: pickString(mock.mode),
      executionMode: pickString(mock.executionMode),
      pass: pickBoolean(mock.pass),
      windowValid: pickBoolean(mock.windowValid),
      browserStarted: pickBoolean(mock.browserStarted),
      sectionCount: Object.keys(mockSections).length,
      sectionPassCount: mockSectionPassCount,
      sections: mockSections
    },
    scenarios: {
      A: {
        pass: pickBoolean(sa.pass),
        r1EdgePass: pickBoolean(sa.r1EdgePass),
        assertionCount: aAssertionKeys.length,
        assertionPassCount: aAssertionPass,
        wrapSelfCheckPass: isObject(sa.wrapSelfCheck) ? pickBoolean(sa.wrapSelfCheck.pass) : null,
        glErrorAfterA: pickNumber(sa.glErrorAfterA),
        stateSeqGlErrorAfterUniforms: pickNumber(sa.stateSeqGlErrorAfterUniforms)
      },
      B: {
        pass: pickBoolean(sb.pass),
        windowValid: pickBoolean(sb.windowValid),
        formalWindow: pickBoolean(sb.formalWindow),
        ...pickNumericFields(sbPixel, ["changedPixelsThreshold0_1", "deltaGt4Pixels", "maxDelta", "diffAnyPixels", "totalPixels"]),
        deltaGt4Pass: pickBoolean(sbPixel.deltaGt4Pass),
        maxDeltaPass: pickBoolean(sbPixel.maxDeltaPass),
        boxesPass: pickBoolean(sbBoxes.pass),
        maxBoxDelta: pickNumber(sbBoxes.maxBoxDelta),
        verticesExactEqual: pickBoolean(sbVertices.exactEqual),
        sceneHashEqual: pickBoolean(sbScene.hashEqual),
        pageErrorsOffCount: Array.isArray(sbPageErr.off) ? sbPageErr.off.length : null,
        pageErrorsOnCount: Array.isArray(sbPageErr.on) ? sbPageErr.on.length : null
      },
      C: {
        windowValid: pickBoolean(sc.windowValid),
        formalWindow: pickBoolean(sc.formalWindow),
        isReferenceOnlyNotHardGatePass: pickBoolean(sc.isReferenceOnlyNotHardGatePass),
        ...pickNumericFields(sc, ["offMedianOfFrameMediansMs", "onMedianOfFrameMediansMs", "medianDeltaMsPerFrame", "medianDeltaPct", "pairedMedianDeltaMsPerFrame"]),
        meetsReferenceTargetInThisNonFormalWindow: isObject(sc.referenceTargetCheck) ? pickBoolean(sc.referenceTargetCheck.meetsReferenceTargetInThisNonFormalWindow) : null
      },
      D: {
        pass: pickBoolean(sd.pass),
        nodeNegativeTotal: dNodeNeg.length,
        nodeNegativeRejectedCount: dNodeNeg.filter((x) => isObject(x) && x.rejected === true).length,
        nodePositiveTotal: dNodePos.length,
        nodePositivePassCount: dNodePos.filter((x) => isObject(x) && x.pass === true).length,
        browserNegativeTotal: dBrowserNeg.length,
        browserNegativeRejectedCount: dBrowserNeg.filter((x) => isObject(x) && x.rejected === true).length,
        browserAllNegativesRejected: pickBoolean(dBrowser.allNegativesRejected),
        browserPositiveControlPass: pickBoolean(dBrowser.positiveControlPass)
      }
    },
    unitTests: {
      ran: pickBoolean(unitTests.ran),
      exitCode: pickNumber(unitTests.exitCode),
      tests: pickNumber(unitTests.tests),
      pass: pickNumber(unitTests.pass),
      fail: pickNumber(unitTests.fail),
      skipped: pickNumber(unitTests.skipped),
      browserStarted: pickBoolean(unitTests.browserStarted)
    }
  };

  const summary = [
    "M101 GL 计数包装器与裁决器自检（reportRevision=" + (metrics.reportRevision || "—") + "）：工程自检 pass=" + String(pass) + "，但 windowValid=" + String(metrics.windowValid) + "、formalWindow=" + String(metrics.formalWindow) + "、chromeLockHeld=" + String(metrics.chromeLockHeld),
    "真游戏正式 M1 GL 四档硬门实跑 formalM1GlGateRunOnRealGames=" + String(formalM1Flag) + "（false 表示尚未在真游戏正式窗跑四档硬门）",
    "本地纯 Node --local-mock：pass=" + String(metrics.localMockSummary.pass) + "（8 类分区中 pass 计数 " + mockSectionPassCount + "/" + Object.keys(mockSections).length + "，未启浏览器 browserStarted=" + String(metrics.localMockSummary.browserStarted) + "）",
    "远端真实 Chromium 场景：A 计数/unwrap pass=" + String(metrics.scenarios.A.pass) + "、B 无损像素/盒/顶点 pass=" + String(metrics.scenarios.B.pass) + "（maxDelta=" + String(metrics.scenarios.B.maxDelta) + "）、D 裁决器正负例 pass=" + String(metrics.scenarios.D.pass) + "（Node 负例拒绝 " + metrics.scenarios.D.nodeNegativeRejectedCount + "/" + metrics.scenarios.D.nodeNegativeTotal + "、浏览器负例拒绝 " + metrics.scenarios.D.browserNegativeRejectedCount + "/" + metrics.scenarios.D.browserNegativeTotal + "）；C 非正式窗包装开销参考 medianDelta=" + String(metrics.scenarios.C.medianDeltaMsPerFrame) + "ms/帧（仅参考不作硬门）",
    "本地单测记录：pass=" + String(metrics.unitTests.pass) + "/" + String(metrics.unitTests.tests) + "、fail=" + String(metrics.unitTests.fail) + "、skipped=" + String(metrics.unitTests.skipped) + "（skip 为未设远端开关的 ssh 集成与落盘自引用用例）"
  ].join("；") + "。";

  const caveats = [
    "本报告验证 GL 计数包装器与裁决器自检；formalM1GlGateRunOnRealGames 为 " + String(formalM1Flag) + "，不代表真游戏 M1 GL 四档硬门已通过",
    "计时窗口标志 windowValid=" + String(metrics.windowValid) + "、formalWindow=" + String(metrics.formalWindow) + "、chromeLockHeld=" + String(metrics.chromeLockHeld) + "（仅持远端共享串行锁 remoteBrowserFlockHeld=" + String(metrics.remoteBrowserFlockHeld) + "，非本机 .team/chrome.lock 正式独占计时窗）；GPU 后端为 " + (metrics.gpuBackend || "—") + "（SwiftShader 软件光栅参考环境）。",
    "M1 GL 四档正式阈值锁死为 battleNoBackdrop ≤40、battleTwoLiveBackdrop ≤120、deckScrollPrebaked ≤45、deckScrollLive ≤100（mean 与 median 同时达标且窗口标志全真才签发四档证书）；本报告场景 C 仅为包装器自身开销粗测参考。",
    "包装器提供 beginUiPass/endUiPass 显式作用域接口，真游戏接入仍需 IR 渲染器各 pass 与旧管线边界正确调用，并用 Three renderer.info.render.calls 交叉抽检。"
  ];
  if (isNonEmptyString(env.windowPolicy)) caveats.push(sanitize(env.windowPolicy, 280));

  return { status: pass === true ? "prototype-measured" : "pending", summary, metrics, caveats };
}

function summarizeLk2PrebakeSections(data, sanitize, manifestData) {
  const totals = pickNumericFields(isObject(data.totals) ? data.totals : {}, [
    "gameCount", "templateCount", "nodeCount", "varint5SlotCount", "componentSlotCount", "lk2TemplatesBlobBytes", "air1PackageCount"
  ]);
  const contract = isObject(data.sectionsContract) ? data.sectionsContract : {};
  const sections = {};
  for (const key of ["SEC_LK2_TEMPLATES", "SEC_LK2_FRAME_DIR", "SEC_LK2_VARINT5_SLOTS"]) {
    const s = isObject(contract[key]) ? contract[key] : {};
    sections[key] = { sectionType: pickString(s.sectionType), elementStride: pickNumber(s.elementStride) };
  }

  const ext = isObject(data.externalRoots) ? data.externalRoots : {};
  const hashes = isObject(data.hashes) ? data.hashes : {};
  const games = Array.isArray(data.games) ? data.games : [];
  const air1PackagesRaw = Array.isArray(data.air1Packages) ? data.air1Packages : [];
  const air1Packages = air1PackagesRaw.filter(isObject).map((p) => ({
    gameId: pickString(p.gameId) || null,
    scope: pickString(p.scope) || null,
    fileName: pickString(p.fileName) ? sanitize(p.fileName, 80) : null,
    ...pickNumericFields(p, ["byteLength", "componentSlotCount", "placeholderNodeFlagCount", "lk2FrameCount", "expectedFrameCount", "lk2SlotRowCount", "templatesBlobByteLength"]),
    nodeFlagsPlaceholderClear: pickBoolean(p.nodeFlagsPlaceholderClear),
    perTemplateSlotOwnershipConsistent: pickBoolean(p.perTemplateSlotOwnershipConsistent),
    hasLk2BlobFlag: pickBoolean(p.hasLk2BlobFlag),
    hasAllLk2Sections: pickBoolean(p.hasAllLk2Sections),
    strideOk: pickBoolean(p.strideOk),
    exactFrameCount: pickBoolean(p.exactFrameCount),
    m27LoaderValidatePass: pickBoolean(p.m27LoaderValidatePass),
    baseAir1VerifyCompiledPackagePass: pickBoolean(p.baseAir1VerifyCompiledPackagePass),
    pass: pickBoolean(p.pass)
  }));

  const wv = isObject(data.wasmVerification) ? data.wasmVerification : {};
  const localW = isObject(wv.localNodeWasm) ? wv.localNodeWasm : {};
  const pickFrameCheck = (obj) => isObject(obj) ? {
    ...pickNumericFields(obj, ["totalFrames", "passCount", "failCount", "maxDeltaOverall"]),
    pass: pickBoolean(obj.pass)
  } : null;
  const perGameLocal = Array.isArray(localW.perGameAir1)
    ? localW.perGameAir1.filter(isObject).map((g) => ({
      gameId: pickString(g.gameId) || null,
      ...pickNumericFields(g, ["totalFrames", "passCount", "failCount", "maxDeltaOverall"]),
      pass: pickBoolean(g.pass)
    }))
    : [];

  const remoteW = isObject(wv.remoteLinuxNodeWasm) ? wv.remoteLinuxNodeWasm : {};
  const remoteResult = isObject(remoteW.result) ? remoteW.result : {};
  const remotePkgs = Array.isArray(remoteResult.packages) ? remoteResult.packages.filter(isObject).map((p) => {
    const d = isObject(p.direct) ? p.direct : {};
    const a = isObject(p.air1) ? p.air1 : {};
    return {
      packageId: pickString(p.packageId) || null,
      pass: pickBoolean(p.pass),
      directPass: pickBoolean(d.pass),
      directPassCount: pickNumber(d.passCount),
      directTotalFrames: pickNumber(d.totalFrames),
      directMaxDelta: pickNumber(d.maxDeltaOverall),
      air1Pass: pickBoolean(a.pass),
      air1PassCount: pickNumber(a.passCount),
      air1TotalFrames: pickNumber(a.totalFrames),
      air1MaxDelta: pickNumber(a.maxDeltaOverall)
    };
  }) : [];

  const inst = isObject(data.lk2InstanceVerification) ? data.lk2InstanceVerification : {};
  const instPool = (obj) => isObject(obj) ? {
    poolTreeKey: pickString(obj.poolTreeKey),
    pass: pickBoolean(obj.pass),
    baselineNodeBoxesPreserved: pickBoolean(obj.baselineNodeBoxesPreserved),
    finalHighWater: pickNumber(obj.finalHighWater),
    externalParentLinksCorrect: isObject(obj.mountUnderExternalParent) ? pickBoolean(obj.mountUnderExternalParent.parentLinksCorrect) : null
  } : null;

  const testRun = isObject(data.testRunSummary) ? data.testRunSummary : {};
  const t1 = isObject(testRun.tests1) ? testRun.tests1 : {};
  const t2 = isObject(testRun.tests2) ? testRun.tests2 : {};

  const localDirect = pickFrameCheck(localW.directFrames);
  const localCombined = pickFrameCheck(localW.combinedAir1);
  const pass = pickBoolean(data.pass);

  const metrics = {
    pass,
    bakerVersion: pickString(data.bakerVersion),
    browserLaunchedAtAll: pickBoolean(data.browserLaunchedAtAll),
    browserLaunchedOnWindows: pickBoolean(data.browserLaunchedOnWindows),
    totals,
    missingM0aTemplateCount: Array.isArray(data.missingM0aTemplates) ? data.missingM0aTemplates.length : null,
    sections,
    containerFlagHasLk2Blob: pickString(contract.containerFlagHasLk2Blob),
    frameKind: pickString(contract.frameKind) ? sanitize(contract.frameKind, 120) : null,
    warmFlagUsed: pickBoolean(contract.warmFlagUsed),
    hashes: {
      schemaHashHex: pickString(hashes.schemaHashHex),
      engineHashHex: pickString(hashes.engineHashHex),
      fontProfileHashHex: pickString(hashes.fontProfileHashHex)
    },
    externalRoots: {
      wasmRelativePath: pickString(ext.wasmRelativePath),
      wasmByteLength: pickNumber(ext.wasmByteLength),
      wasmSha256: pickString(ext.wasmSha256),
      m0aReportRelativePath: pickString(ext.m0aReportRelativePath),
      m0aReportSchemaVersion: pickString(ext.m0aReportSchemaVersion)
    },
    allM0aTopTemplatesBakedCount: games.filter((g) => isObject(g) && g.allM0aTopTemplatesBaked === true).length,
    gameEntryCount: games.length,
    air1PackageTotal: air1Packages.length,
    air1PackagePassCount: air1Packages.filter((p) => p.pass === true).length,
    air1Packages,
    wasmVerification: {
      localNodeWasmPass: pickBoolean(localW.pass),
      localDirectFrames: localDirect,
      localCombinedAir1: localCombined,
      localPerGameAir1: perGameLocal,
      remoteLinuxNodeOk: pickBoolean(remoteW.ok),
      remoteLinuxNodeVersion: pickString(remoteResult.nodeVersion),
      remoteCleanedRemote: pickBoolean(remoteW.cleanedRemote),
      remotePackages: remotePkgs
    },
    lk2InstanceVerification: {
      pass: pickBoolean(inst.pass),
      defaultPool: instPool(inst.defaultPoolSlotIrL2Zero),
      secondPool: instPool(inst.secondPoolSlotIrL2Three)
    },
    testRunSummary: {
      bakerTests: pickNumber(t1.tests),
      bakerPass: pickNumber(t1.pass),
      bakerFail: pickNumber(t1.fail),
      bakerSkipped: pickNumber(t1.skipped),
      fullAuditTests: pickNumber(t2.tests),
      fullAuditPass: pickNumber(t2.pass),
      fullAuditFail: pickNumber(t2.fail),
      fullAuditSkipped: pickNumber(t2.skipped)
    },
    manifestCollected: isObject(manifestData),
    manifestPass: isObject(manifestData) ? pickBoolean(manifestData.pass) : null
  };

  const summary = [
    "LK2 离线模板预烘焙（M51）：pass=" + String(pass) + "，4 款游戏共 " + String(totals.templateCount ?? "—") + " 个 M0a 模板（missingM0aTemplates=" + String(metrics.missingM0aTemplateCount) + "），骨架节点 " + String(totals.nodeCount ?? "—") + "、varint5 槽 " + String(totals.varint5SlotCount ?? "—") + "、基础包组件槽 " + String(totals.componentSlotCount ?? "—") + "，LK2 帧拼接字节 " + String(totals.lk2TemplatesBlobBytes ?? "—"),
    "AIR1 包 " + air1Packages.length + " 个（含合并包，单包 pass 计数 " + metrics.air1PackagePassCount + "/" + air1Packages.length + "），写入 0x0011/0x0012/0x0013 三段并置 HAS_LK2_BLOB(0x02)，M27 validatePackage 与 stride/槽归属自检见 metrics.air1Packages",
    "真实 layout_kernel.wasm 对拍（预烘焙 vs 运行时 sendFull，容差 ≤0.01px）：本机 Node 直接帧 " + (localDirect ? localDirect.passCount + "/" + localDirect.totalFrames : "—") + "、合并包读回 " + (localCombined ? localCombined.passCount + "/" + localCombined.totalFrames : "—") + "（maxΔ=" + (localDirect ? String(localDirect.maxDeltaOverall) : "—") + "px）；远端 Linux Node wasm ok=" + String(metrics.wasmVerification.remoteLinuxNodeOk),
    "有状态 Lk2Session 固定池实例化验证 pass=" + String(metrics.lk2InstanceVerification.pass) + "；测试 baker=" + String(metrics.testRunSummary.bakerPass) + "/" + String(metrics.testRunSummary.bakerTests) + "、audit npm test=" + String(metrics.testRunSummary.fullAuditPass) + "/" + String(metrics.testRunSummary.fullAuditTests)
  ].join("；") + "。";

  const caveats = [
    "外部根依赖只读基线：验证依赖外部只读 typora 仓库的 layout_kernel/dist/layout_kernel.wasm（源记录 bytes=" + String(metrics.externalRoots.wasmByteLength) + "，sha256=" + String(metrics.externalRoots.wasmSha256) + "）与只读游戏源码（AUDIT_GAMES_ROOT）、M0a 报告；看板仅展示源报告落盘结果，不在看板内重跑 wasm。",
    "本验证全程为纯 Node + WebAssembly（browserLaunchedAtAll=" + String(metrics.browserLaunchedAtAll) + "），不测量浏览器帧预算或 M1 浏览器硬门；预烘焙盒差为 0 也是因为两臂传入完全相同的离线 TextBundle 文本度量。",
    "二进制未内嵌看板：共 " + String(totals.air1PackageCount ?? air1Packages.length) + " 个 .air1 产物仅记录字节数与 sha256/校验结论，看板 data/raw 只收录 JSON 与 Markdown 文本，不复制 bin/ 下 .air1 二进制。",
    "compileAir1Package / verifyCompiledPackage 的 EMIT_SECTION_ORDER 与 src/ir-loader 的 SECTION_LAYOUTS 尚未原生登记 0x0011–0x0013（loader 按未知段宽容忽略，不校验 LK2 stride）；本报告产物为基础包编译后再合并三段，运行期解码使用 baker 自带 decodeLk2Sections / mountPrebakedTemplateOnLk2Session。",
    "烘焙内容仅为各 templateSourceId 的 default 静态初始拓扑变体；动态 variantKey / 运行时 class 拓扑差异需 statePatch 或显式变体表覆盖。离线 tree_key 固定 7 字节占位 'ir:l2:_'，不等长自定义池 key 会被拒绝。基础包 SEC_SLOTS 的 fieldByteOffsetInInstanceBlock 为类型视图顺序占位偏移，尚未接 field-mapper 实例字段映射。"
  ];

  return { status: pass === true ? "prototype-measured" : "pending", summary, metrics, caveats };
}

function summarizeStatePatchesBake(data, sanitize) {
  const totals = pickNumericFields(isObject(data.totals) ? data.totals : {}, [
    "fixtureCount", "totalCombinations", "totalRandomSequences", "totalSequenceApplications",
    "totalReverseCheckedStates", "totalReverseComparedFields", "overallChromeReversePassRate", "hotPathOracleComparedPairs"
  ]);
  const inv = isObject(data.invariants) ? data.invariants : {};
  const patchLayout = isObject(inv.patchEntryLayout) ? inv.patchEntryLayout : {};
  const dirtyBits = isObject(inv.dirtyClassBits) ? inv.dirtyClassBits : {};

  const skippedRaw = Array.isArray(data.skippedPropertiesSummary) ? data.skippedPropertiesSummary : [];
  const skippedPropertiesSummary = skippedRaw.filter(isObject).map((s) => ({
    property: pickString(s.property) ? sanitize(s.property, 60) : null,
    variesAcrossStates: pickBoolean(s.variesAcrossStates),
    fixtureCount: pickNumber(s.fixtureCount),
    varyingFixtureCount: pickNumber(s.varyingFixtureCount),
    reason: pickString(s.reason) ? sanitize(s.reason, 220) : null
  }));

  const fixturesRaw = Array.isArray(data.fixtures) ? data.fixtures : [];
  const fixtures = fixturesRaw.filter(isObject).map((f) => {
    const idem = isObject(f.idempotency) ? f.idempotency : {};
    const rev = isObject(f.chromeComputedReverseCheck) ? f.chromeComputedReverseCheck : {};
    const hot = isObject(f.hotPathVsM14Oracle) ? f.hotPathVsM14Oracle : {};
    const air1 = isObject(f.air1) ? f.air1 : {};
    return {
      id: pickString(f.id),
      game: pickString(f.game),
      combinationCount: pickNumber(f.combinationCount),
      mutableFieldCount: pickNumber(f.mutableFieldCount),
      staticExcludedCount: pickNumber(f.staticExcludedCount),
      idempotency: {
        randomSequences: pickNumber(idem.randomSequences),
        sequenceApplications: pickNumber(idem.sequenceApplications),
        mismatches: pickNumber(idem.mismatches),
        passRate: pickNumber(idem.passRate)
      },
      chromeComputedReverseCheck: {
        totalStates: pickNumber(rev.totalStates),
        passedStates: pickNumber(rev.passedStates),
        totalComparedFields: pickNumber(rev.totalComparedFields),
        passRate: pickNumber(rev.passRate),
        allThreePathsByteIdentical: pickBoolean(rev.allThreePathsByteIdentical)
      },
      hotPathVsM14Oracle: {
        comparedPairs: pickNumber(hot.comparedPairs),
        blocksByteIdentical: pickBoolean(hot.blocksByteIdentical),
        dirtyCoverageIdentical: pickBoolean(hot.dirtyCoverageIdentical)
      },
      air1: {
        byteLength: pickNumber(air1.byteLength),
        statePatchCount: pickNumber(air1.statePatchCount),
        opsElementCount: pickNumber(air1.opsElementCount),
        dirStride: pickNumber(air1.dirStride),
        opsStride: pickNumber(air1.opsStride),
        verifyCompiledPackageValid: pickBoolean(air1.verifyCompiledPackageValid)
      }
    };
  });

  const idempotencyMismatchesTotal = fixtures.reduce((sum, f) => sum + (f.idempotency.mismatches ?? 0), 0);
  const allIdempotencyPass = fixtures.length > 0 && fixtures.every((f) => f.idempotency.passRate === 1);
  const allChromeReversePass = fixtures.length > 0 && fixtures.every((f) => f.chromeComputedReverseCheck.passRate === 1);
  const allHotPathOracleMatch = fixtures.length > 0 && fixtures.every((f) => f.hotPathVsM14Oracle.blocksByteIdentical === true && f.hotPathVsM14Oracle.dirtyCoverageIdentical === true);
  const allAir1VerifyPass = fixtures.length > 0 && fixtures.every((f) => f.air1.verifyCompiledPackageValid === true);
  const allPass = allIdempotencyPass && allChromeReversePass && allHotPathOracleMatch && allAir1VerifyPass;

  const metrics = {
    schema: pickString(data.schema),
    totals,
    invariants: {
      idempotentMutableFullCoverage: pickBoolean(inv.idempotentMutableFullCoverage),
      missingFieldFallback: pickString(inv.missingFieldFallback) ? sanitize(inv.missingFieldFallback, 160) : null,
      patchStrideBytes: pickNumber(patchLayout.strideBytes),
      dirtyClassBits: {
        LAYOUT: pickString(dirtyBits.LAYOUT),
        GEOM: pickString(dirtyBits.GEOM),
        FIELD: pickString(dirtyBits.FIELD)
      }
    },
    fixtureCount: fixtures.length,
    skippedPropertyCount: skippedPropertiesSummary.length,
    skippedVaryingPropertyCount: skippedPropertiesSummary.filter((s) => s.variesAcrossStates === true).length,
    skippedPropertiesSummary,
    idempotencyMismatchesTotal,
    allIdempotencyPass,
    allChromeReversePass,
    allHotPathOracleMatch,
    allAir1VerifyPass,
    totalAir1Bytes: fixtures.reduce((sum, f) => sum + (f.air1.byteLength ?? 0), 0),
    fixtures
  };

  const summary = [
    "statePatch 离线字段差分与幂等覆盖烘焙（M50）：" + fixtures.length + " 个真实游戏 CSS 夹具、状态组合 " + String(totals.totalCombinations ?? "—") + " 个；覆盖全部可变字段终值（含缺失字段回填基准默认值），非链式差分",
    "不变量自检：幂等随机序列 " + String(totals.totalRandomSequences ?? "—") + " 条 / 应用 " + String(totals.totalSequenceApplications ?? "—") + " 次，失配总数=" + idempotencyMismatchesTotal + "（allIdempotencyPass=" + String(allIdempotencyPass) + "）；Chrome getComputedStyle 反向自检 " + String(totals.totalReverseCheckedStates ?? "—") + " 状态 / " + String(totals.totalReverseComparedFields ?? "—") + " 字段，通过率=" + String(totals.overallChromeReversePassRate ?? "—") + "；M14 applySlotOps 对拍 " + String(totals.hotPathOracleComparedPairs ?? "—") + " 对（blocksByteIdentical 全过=" + String(allHotPathOracleMatch) + "）",
    "AIR1 状态补丁：全部 verifyCompiledPackageValid=" + String(allAir1VerifyPass) + "，16B entry stride（dirStride/opsStride=16），5 个夹具 AIR1 合计 " + metrics.totalAir1Bytes + " B（二进制未内嵌看板）",
    "skippedPropertiesSummary 共 " + skippedPropertiesSummary.length + " 类未支持/跳过属性（其中随状态变化的 " + metrics.skippedVaryingPropertyCount + " 类：多层渐变 background-image、box-shadow、filter 参数纹理等），如实列出原因"
  ].join("；") + "。";

  const varyingNames = skippedPropertiesSummary.filter((s) => s.variesAcrossStates === true).map((s) => s.property).filter(Boolean).join("、");
  const caveats = [
    "100% 自检通过严格限定于已映射且列入 mutableFieldNames 的实例字段集合（及显式子 TextSlot 颜色槽），不外推为全部 CSS 属性或全渲染管线像素等价；随状态变化但仍跳过的属性（" + (varyingNames || "见 skippedPropertiesSummary") + "）需参数纹理行或独立阴影子实例等后续机制。",
    "过渡动画在采集中注入 transition:none!important / animation:none!important 取停稳终值；CSS transition 中点语义属槽位过渡状态机（transitionSpecId），不在本 baker 瞬时目标字段覆盖范围。",
    "field-mapper（M48）未合入本报告生成时分支基线，字段布局使用 tools/state-baker/field-plan.mjs 内置纯 JS 转换表。",
    "浏览器采集在腾讯云 audit-tencent 远端 Chromium 140 经 audit-with-browser-lock 串行锁执行（正确性自检，非 M1/M2 帧时序达标窗）；data/raw 仅收录 state-patches-results.json 与 Markdown 报告，不复制 air1/ 下二进制或额外 computed 中间 JSON。"
  ];

  return { status: allPass ? "prototype-measured" : "pending", summary, metrics, caveats };
}

function summarizeFontBakeMetrics(data, sanitize, manifestData) {
  const summaryRaw = isObject(data.summary) ? data.summary : {};
  const totalsRaw = isObject(data.totals) ? data.totals : {};
  const recordsRaw = Array.isArray(data.records) ? data.records : [];
  const records = recordsRaw.filter(isObject).map((r) => {
    const w = isObject(r.widthError) ? r.widthError : {};
    const tw = isObject(r.targetWidthError) ? r.targetWidthError : {};
    const naive = isObject(r.naiveAdvanceOnlyError) ? r.naiveAdvanceOnlyError : {};
    const stress = isObject(r.stressWidthError5000) ? r.stressWidthError5000 : {};
    const checks = isObject(r.checks) ? r.checks : {};
    return {
      id: pickString(r.id),
      fontKeyId: pickNumber(r.fontKeyId),
      advanceCount: pickNumber(r.advanceCount),
      excludedCodePointCount: pickNumber(r.excludedCodePointCount),
      candidateCodePointCount: pickNumber(r.candidateCodePointCount),
      widthError: {
        count: pickNumber(w.count),
        p95: pickNumber(w.p95),
        max: pickNumber(w.max),
        thresholdPx: pickNumber(w.thresholdPx),
        pass: pickBoolean(w.pass)
      },
      targetWidthMaxPx: pickNumber(tw.max),
      targetWidthCount: pickNumber(tw.count),
      naiveAdvanceOnlyMaxPx: pickNumber(naive.max),
      stress5000: {
        count: pickNumber(stress.count),
        p95: pickNumber(stress.p95),
        max: pickNumber(stress.max)
      },
      checks: {
        generationPass: pickBoolean(checks.generationPass),
        widthPass: pickBoolean(checks.widthPass),
        binaryDeterministic: pickBoolean(checks.binaryDeterministic),
        referenceProbeChangeAltersHash: pickBoolean(checks.referenceProbeChangeAltersHash),
        pass: pickBoolean(checks.pass)
      }
    };
  });

  const maxStressValues = records.map((r) => r.stress5000.max).filter(isFiniteNumber);
  const advanceCounts = records.map((r) => r.advanceCount).filter(isFiniteNumber);
  const exclCounts = records.map((r) => r.excludedCodePointCount).filter(isFiniteNumber);
  const allChecksPass = records.length > 0 && records.every((r) => r.checks.pass === true);

  let manifest = { present: false };
  if (isObject(manifestData)) {
    const charset = isObject(manifestData.charset) ? manifestData.charset : {};
    const sampling = isObject(manifestData.sampling) ? manifestData.sampling : {};
    const rev = isObject(manifestData.metricsRevContract) ? manifestData.metricsRevContract : {};
    const files = Array.isArray(manifestData.files) ? manifestData.files : [];
    manifest = {
      present: true,
      formatMagic: isObject(manifestData.format) ? pickString(manifestData.format.magic) : null,
      manifestFileCount: files.length,
      charsetCandidateCodePointCount: pickNumber(charset.candidateCodePointCount),
      charsetSelectedCodePointCount: pickNumber(charset.codePointCount),
      samplingRandomSampleCount: pickNumber(sampling.randomSampleCount),
      maxWidthErrorThresholdPx: pickNumber(sampling.maxWidthErrorThresholdPx),
      metricsRevInitial: pickNumber(rev.metricsRevInitial)
    };
  }

  const metrics = {
    schema: pickString(data.schema),
    summary: {
      allWidthPass: pickBoolean(summaryRaw.allWidthPass),
      allGenerationPass: pickBoolean(summaryRaw.allGenerationPass),
      maxErrorAcrossAllRecordsPx: pickNumber(summaryRaw.maxErrorAcrossAllRecordsPx),
      maxP95AcrossAllRecordsPx: pickNumber(summaryRaw.maxP95AcrossAllRecordsPx)
    },
    totals: {
      ...pickNumericFields(totalsRaw, ["fileCount", "totalBytes", "totalKB"]),
      ...pickBooleanFields(totalsRaw, ["allWidthPass", "allGenerationPass", "overallPass"])
    },
    recordCount: records.length,
    recordPassCount: records.filter((r) => r.checks.pass === true).length,
    widthPassRecordCount: records.filter((r) => r.checks.widthPass === true).length,
    generationPassRecordCount: records.filter((r) => r.checks.generationPass === true).length,
    allChecksPass,
    maxStress5000MaxPx: maxStressValues.length > 0 ? Math.max(...maxStressValues) : null,
    minAdvanceCount: advanceCounts.length > 0 ? Math.min(...advanceCounts) : null,
    maxExcludedCodePointCount: exclCounts.length > 0 ? Math.max(...exclCounts) : null,
    manifest,
    records
  };

  const summary = [
    "离线字体 advance / kern 预烘与 metricsRev 自检：overallPass=" + String(metrics.totals.overallPass) + "（allWidthPass=" + String(metrics.summary.allWidthPass) + "、allGenerationPass=" + String(metrics.summary.allGenerationPass) + "）",
    "records 共 " + records.length + " 条烘焙记录（对应 .fbm1 文件 " + String(metrics.totals.fileCount ?? "—") + " 个），记录级 checks.pass 通过 " + metrics.recordPassCount + "/" + records.length + "；入选字符 200 条随机串最大误差 maxErrorAcrossAllRecordsPx=" + String(metrics.summary.maxErrorAcrossAllRecordsPx) + " px（硬门 ≤0.5px）、最大 p95=" + String(metrics.summary.maxP95AcrossAllRecordsPx) + " px",
    "对比 5000 条独立压力串：最大 max=" + String(metrics.maxStress5000MaxPx) + " px（非硬门附加项，含稀有通用标点上下文回退切换）；单字体入选码位 " + String(metrics.minAdvanceCount ?? "—") + " 起、剔除上下文不稳定码位最多 " + String(metrics.maxExcludedCodePointCount ?? "—") + " 个",
    ".fbm1 产物总体积 " + String(metrics.totals.totalBytes ?? "—") + " B（" + String(metrics.totals.totalKB ?? "—") + " KB，二进制未内嵌看板，仅收 JSON/MD/manifest 文本）"
  ].join("；") + "。";

  const caveats = [
    "二进制未内嵌看板：15 个左右（以 totals.fileCount 实读为准，本报告为 " + String(metrics.totals.fileCount ?? "—") + " 个）.fbm1 预烘字体度量文件未复制进 data/raw，看板只链接 font-bake-results.json、font-bake-manifest.json 与 FONT-BAKE-REPORT.md。",
    "证据性质：宽度误差、代次自检、字符集与体积为远端 Chromium 140（腾讯云 audit-tencent 串行锁内、DPR=1）【实测】；但 M1 启动 ~2ms 抽样校验在目标真机 / Windows 上的命中率仍属【未证实待验】，本报告不替代 M1 真机启动硬门。",
    "上下文稳定性边界：Common-script 通用标点（如 … U+2026）等在 Canvas 中步进宽度随相邻字符 script 变化，烘焙器将偏离 advance+kern 超过 0.001px 的不稳定码位剔除出预烘表；未收录 codePoint 在 AdvanceCache 中默认显式 miss（返回 undefined）交由上层 measureText/字级缓存回退，未收录 kern pair 回退 0。",
    "letterSpacing 边界：advance0 与 kern 均在 letterSpacing=\"0px\" 下测得；非零 letterSpacing 下 Chrome Canvas 的 OpenType tracking 会削弱拉丁 kern，需精确亚像素时建议走字级缓存按需测量。默认使用无损 f32 存储（可选 1/256px i16 量化本批未启用）。"
  ];

  const pass = metrics.totals.overallPass === true && metrics.summary.allWidthPass === true && metrics.summary.allGenerationPass === true && allChecksPass;
  return { status: pass ? "prototype-measured" : "pending", summary, metrics, caveats };
}

function collectExplicitExperimentFiles(auditRoot, mainJsonSource, extraJsonRels, mdRels, rawSubdir, rawFiles) {
  const sources = [];
  const addSource = (src) => {
    const baseName = src.relLabel.split("/").pop();
    const rawRel = rawSubdir + "/" + baseName;
    rawFiles.set(rawRel, src.bytes);
    sources.push(sourceRecord(src, rawRel));
  };
  addSource(mainJsonSource);
  for (const rel of extraJsonRels) {
    const src = readJsonSource(auditRoot, rel);
    if (src) addSource(src);
  }
  for (const rel of mdRels) {
    const src = readTextSource(auditRoot, rel);
    if (src) addSource(src);
  }
  sources.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));
  return sources;
}

function appendSourcePresentExperiment({ auditRoot, rawFiles, sanitize, id, name, jsonRel, extraJsonRels = [], mdRels = [], rawSubdir, summarize }) {
  const jsonSource = readJsonSource(auditRoot, jsonRel);
  if (!jsonSource) return;
  const sources = collectExplicitExperimentFiles(auditRoot, jsonSource, extraJsonRels, mdRels, rawSubdir, rawFiles);
  const manifestSource = extraJsonRels.length > 0 ? readJsonSource(auditRoot, extraJsonRels[0]) : null;
  const extracted = summarize(jsonSource.data, sanitize, manifestSource ? manifestSource.data : null);
  const caveats = extracted.caveats.slice();
  for (const mdRel of mdRels) {
    if (!readTextSource(auditRoot, mdRel)) caveats.push("缺少人类可读汇总报告 " + mdRel + "（已按源 JSON 提取指标）");
  }
  sources.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));
  return makeExperiment({
    id,
    name,
    status: extracted.status,
    summary: extracted.summary,
    metrics: extracted.metrics,
    sources,
    caveats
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

function readBinaryFileBytes(auditRoot, relPath) {
  const absPath = path.join(auditRoot, ...relPath.split("/"));
  if (!existsSync(absPath) || !statSync(absPath).isFile()) return null;
  return readFileSync(absPath);
}

function registerRenderBinary({ auditRoot, rawFiles, relPath, rawRelPath, knownUrl }) {
  const bytes = readBinaryFileBytes(auditRoot, relPath);
  if (!bytes) return null;
  if (!rawFiles.has(rawRelPath)) rawFiles.set(rawRelPath, bytes);
  return {
    sourceRel: "../audit/" + relPath,
    sha256: sha256Hex(bytes),
    raw: knownUrl || rawPointerFor(rawRelPath, bytes)
  };
}

function fmtMetricNumber(value, digits = 4) {
  if (!isFiniteNumber(value)) return null;
  return Number(value.toFixed(digits)).toString();
}

function metricTone(passBool, value, limit) {
  if (typeof passBool === "boolean") return passBool ? "good" : "bad";
  if (isFiniteNumber(value) && isFiniteNumber(limit)) return value <= limit ? "good" : "bad";
  return "neutral";
}

function pushMetric(list, label, display, tone) {
  if (display === null || display === undefined || display === "") return;
  list.push({ label, display, tone: tone || "neutral" });
}

function limitSuffix(limit, digits = 4) {
  return isFiniteNumber(limit) ? "（上限 " + fmtMetricNumber(limit, digits) + "）" : "";
}

function buildTextGateRenderMetrics(summary, thresholds) {
  const metrics = [];
  if (!isObject(summary)) return metrics;
  if (isFiniteNumber(summary.paint)) {
    pushMetric(metrics, "paint（变更像素占比）", fmtMetricNumber(summary.paint, 6) + limitSuffix(thresholds.paintMax, 6), metricTone(pickBoolean(summary.paintPass), summary.paint, thresholds.paintMax));
  }
  if (isFiniteNumber(summary.blob)) {
    pushMetric(metrics, "连通块 px（blob）", fmtMetricNumber(summary.blob, 2) + " px" + (isFiniteNumber(thresholds.blobMax) ? "（上限 " + fmtMetricNumber(thresholds.blobMax, 2) + " px）" : ""), metricTone(pickBoolean(summary.blobPass), summary.blob, thresholds.blobMax));
  }
  if (isFiniteNumber(summary.ink)) {
    pushMetric(metrics, "ink（墨迹位移）", fmtMetricNumber(summary.ink, 4) + limitSuffix(thresholds.inkMax), metricTone(pickBoolean(summary.inkPass), summary.ink, thresholds.inkMax));
  }
  if (isFiniteNumber(summary.inkMass)) {
    pushMetric(metrics, "inkMass（墨重比）", fmtMetricNumber(summary.inkMass, 5) + limitSuffix(thresholds.inkMassMax, 5), metricTone(pickBoolean(summary.inkMassPass), summary.inkMass, thresholds.inkMassMax));
  }
  if (isFiniteNumber(summary.maxBoxDeltaPx)) {
    pushMetric(metrics, "最大盒偏差 px", fmtMetricNumber(summary.maxBoxDeltaPx, 4) + " px" + (isFiniteNumber(thresholds.boxTolerancePx) ? "（上限 " + fmtMetricNumber(thresholds.boxTolerancePx, 4) + " px）" : ""), metricTone(pickBoolean(summary.boxPass), summary.maxBoxDeltaPx, thresholds.boxTolerancePx));
  }
  return metrics;
}

function collectTextPixelGateRenderGroup({ auditRoot, rawFiles, sanitize, textGateImages }) {
  const jsonSource = readJsonSource(auditRoot, TEXT_PIXEL_GATE_JSON_REL);
  if (!jsonSource) return null;
  const data = jsonSource.data;
  const mdSource = readTextSource(auditRoot, TEXT_PIXEL_GATE_MD_REL);
  const jsonRawRel = "experiments/text-pixel-gate/text-pixel-gate-results.json";
  rawFiles.set(jsonRawRel, jsonSource.bytes);
  const jsonRecord = sourceRecord(jsonSource, jsonRawRel);
  let mdRecord = null;
  if (mdSource) {
    const mdRawRel = "experiments/text-pixel-gate/TEXT-PIXEL-GATE-REPORT.md";
    rawFiles.set(mdRawRel, mdSource.bytes);
    mdRecord = sourceRecord(mdSource, mdRawRel);
  }
  const thresholds = pickNumericFields(isObject(data.thresholds) ? data.thresholds : {}, ["paintMax", "blobMax", "inkMax", "inkMassMax", "boxTolerancePx"]);
  const perDpr = isObject(data.perDpr) ? data.perDpr : {};
  const cases = [];
  const groupCaveat = "含文字 L1 TextSlot 像素门原型采样（受控同源字体与预烘字形图集、远端固定像素参考环境），原型采样不等于 M1 整体像素硬门通过。";
  for (const dprKey of ["dpr1", "dpr2"]) {
    const dprNode = isObject(perDpr[dprKey]) ? perDpr[dprKey] : null;
    if (!dprNode) continue;
    const scenarios = isObject(dprNode.scenarios) ? dprNode.scenarios : {};
    const imageFiles = isObject(dprNode.scenarioImageFiles) ? dprNode.scenarioImageFiles : {};
    const dprLabel = "DPR" + (pickNumber(dprNode.dpr) ?? (dprKey === "dpr1" ? 1 : 2));
    for (const sid of Object.keys(scenarios).sort()) {
      const sc = scenarios[sid];
      if (!isObject(sc)) continue;
      const files = isObject(imageFiles[sid]) ? imageFiles[sid] : {};
      const views = [];
      const viewSources = [];
      const addView = (key, label, fileNode) => {
        const fileName = isObject(fileNode) ? pickString(fileNode.file, fileNode.path) : null;
        if (!fileName) return;
        const baseName = fileName.split("/").pop();
        const relPath = "reports/text-pixel-gate/" + baseName;
        const knownUrl = textGateImages ? textGateImages[relPath] : null;
        const rec = registerRenderBinary({ auditRoot, rawFiles, relPath, rawRelPath: "experiments/text-pixel-gate/" + baseName, knownUrl });
        if (!rec) return;
        views.push({ key, label, src: rec.raw });
        viewSources.push(rec);
      };
      addView("reference", "Chrome 基准", files.chromeTarget);
      addView("candidate", "Audit L1 文字", files.l1Updated);
      addView("diff", "差异图", files.diff);
      if (views.length === 0) continue;
      const summary = isObject(sc.comparisons) && isObject(sc.comparisons.l1UpdatedVsChromeUpdated) && isObject(sc.comparisons.l1UpdatedVsChromeUpdated.summary)
        ? sc.comparisons.l1UpdatedVsChromeUpdated.summary
        : null;
      const pass = summary ? pickBoolean(summary.pass) : null;
      const reasons = summary && Array.isArray(summary.reasons) ? collectStringList(summary.reasons, sanitize, 6, 120) : [];
      let reason = null;
      if (pass === false) reason = "源 JSON 判定未通过" + (reasons.length > 0 ? "：" + reasons.join("、") : "");
      else if (pass === null) reason = "源 JSON 未给出该对比的 pass 布尔";
      const titleText = pickString(sc.title) ? sanitize(sc.title, 80) : sid;
      cases.push({
        id: "text-pixel-gate/" + dprKey + "/" + sid,
        group: "text-pixel-gate",
        title: titleText + " · " + dprLabel,
        pass,
        reason,
        views,
        metrics: buildTextGateRenderMetrics(summary, thresholds),
        caveats: [
          groupCaveat,
          "视图为 L1 更新后停稳图 vs Chrome 更新后截图（l1UpdatedVsChromeUpdated）；paint/blob 经官方 textRects 涂白，文字残差主要看 ink 与 inkMass。"
        ],
        sources: [jsonRecord, ...(mdRecord ? [mdRecord] : []), ...viewSources]
      });
    }
    const neg = isObject(data.negativeControls) && isObject(data.negativeControls[dprKey]) ? data.negativeControls[dprKey] : null;
    const shift = neg && isObject(neg.shift2px) ? neg.shift2px : null;
    if (shift) {
      const diffName = dprKey + "-negative-shift2px-diff.png";
      const relPath = "reports/text-pixel-gate/" + diffName;
      const rec = registerRenderBinary({
        auditRoot,
        rawFiles,
        relPath,
        rawRelPath: "experiments/text-pixel-gate/" + diffName,
        knownUrl: textGateImages ? textGateImages[relPath] : null
      });
      if (rec) {
        const rejected = pickBoolean(shift.rejected);
        const shiftSummary = isObject(shift.summary) ? shift.summary : null;
        const pass = rejected !== null ? rejected : (shiftSummary ? pickBoolean(shiftSummary.pass) : null);
        let reason = null;
        if (pass === false) reason = rejected === false ? "注入平移未被文字门拒绝（rejected=false）" : "负对照未按预期被拒绝";
        else if (pass === null) reason = "源 JSON 未给出 rejected / pass 布尔";
        cases.push({
          id: "text-pixel-gate/" + dprKey + "/negative-shift2px",
          group: "text-pixel-gate",
          title: "负对照 · 平移 2px 注入 · " + dprLabel,
          pass,
          reason,
          views: [{ key: "diff", label: "差异图", src: rec.raw }],
          metrics: buildTextGateRenderMetrics(shiftSummary, thresholds),
          caveats: [
            "负对照目的是验证门有牙：注入错误后被拒绝即为预期通过，不代表正常渲染通过或失败。",
            groupCaveat
          ],
          sources: [jsonRecord, ...(mdRecord ? [mdRecord] : []), rec]
        });
      }
    }
  }
  if (cases.length === 0) return null;
  return {
    key: "text-pixel-gate",
    label: "文字像素门（Text Pixel Gate）",
    sourceRel: jsonRecord.sourceRel,
    note: "逐 DPR 逐文字样例：Chrome 基准 vs Audit L1 文字更新后停稳图，指标取源 JSON thresholds 与四件套 pass 标志；负对照 shift2px 有 diff 图时单列。",
    cases
  };
}

const PIXEL_GATE_PIPELINES = [
  { key: "irOriginal", label: "IR 原模板" },
  { key: "irAlignedTemplate", label: "IR 对齐模板" },
  { key: "oldPipeline", label: "旧管线" }
];

function collectPixelGatesRenderGroup({ auditRoot, rawFiles, sanitize, variant }) {
  const jsonSource = readJsonSource(auditRoot, variant.jsonRel);
  if (!jsonSource) return null;
  const data = jsonSource.data;
  const jsonRawRel = variant.rawBase + "/" + variant.jsonRel.split("/").pop();
  rawFiles.set(jsonRawRel, jsonSource.bytes);
  const jsonRecord = sourceRecord(jsonSource, jsonRawRel);
  const mdSource = readTextSource(auditRoot, PIXEL_GATES_MD_REL);
  let mdRecord = null;
  if (mdSource) {
    const mdRawRel = "render-compare/pixel-gates/PIXEL-GATES-REPORT.md";
    rawFiles.set(mdRawRel, mdSource.bytes);
    mdRecord = sourceRecord(mdSource, mdRawRel);
  }
  const config = isObject(data.config) ? data.config : {};
  const official = pickNumericFields(isObject(config.officialThresholds) ? config.officialThresholds : {}, ["paintMax", "blobMax", "boxMaxDelta", "inkMax", "inkMassMax"]);
  const irThresholds = pickNumericFields(isObject(config.irVsOldThresholds) ? config.irVsOldThresholds : {}, ["deltaGt4", "maxDelta"]);
  const perDpr = isObject(data.perDpr) ? data.perDpr : {};
  const cases = [];
  for (const dprKey of ["dpr1", "dpr2"]) {
    const dprNode = isObject(perDpr[dprKey]) ? perDpr[dprKey] : null;
    if (!dprNode) continue;
    const dprLabel = "DPR" + (pickNumber(dprNode.dpr) ?? (dprKey === "dpr1" ? 1 : 2));
    const refRec = registerRenderBinary({
      auditRoot,
      rawFiles,
      relPath: variant.dirRel + "/" + dprKey + "/chrome-fixture.png",
      rawRelPath: variant.rawBase + "/" + dprKey + "/chrome-fixture.png"
    });
    for (const pipeline of PIXEL_GATE_PIPELINES) {
      const arm = pipeline.key === "oldPipeline"
        ? (isObject(dprNode.oldPipeline) ? dprNode.oldPipeline : null)
        : (isObject(dprNode.arms) && isObject(dprNode.arms[pipeline.key]) ? dprNode.arms[pipeline.key] : null);
      if (!arm) continue;
      const files = isObject(arm.files) ? arm.files : {};
      const candRel = pickString(files.image);
      const diffRel = pickString(files.vsChromeDiff);
      const candRec = candRel ? registerRenderBinary({ auditRoot, rawFiles, relPath: variant.dirRel + "/" + candRel, rawRelPath: variant.rawBase + "/" + candRel }) : null;
      const diffRec = diffRel ? registerRenderBinary({ auditRoot, rawFiles, relPath: variant.dirRel + "/" + diffRel, rawRelPath: variant.rawBase + "/" + diffRel }) : null;
      const views = [];
      const caseSources = [jsonRecord, ...(mdRecord ? [mdRecord] : [])];
      if (refRec) {
        views.push({ key: "reference", label: "Chrome 基准", src: refRec.raw });
        caseSources.push(refRec);
      }
      if (candRec) {
        views.push({ key: "candidate", label: pipeline.label, src: candRec.raw });
        caseSources.push(candRec);
      }
      if (diffRec) {
        views.push({ key: "diff", label: "差异图（vs Chrome）", src: diffRec.raw });
        caseSources.push(diffRec);
      }
      if (views.length === 0) continue;
      const vs = isObject(arm.vsChrome) ? arm.vsChrome : null;
      const ir = isObject(arm.irVsOld) ? arm.irVsOld : null;
      const vsPass = vs ? pickBoolean(vs.pass) : null;
      const irPass = ir ? pickBoolean(ir.pass) : null;
      const bools = [vsPass, irPass].filter((v) => typeof v === "boolean");
      const pass = bools.some((v) => v === false) ? false : (bools.length > 0 && bools.every((v) => v === true) ? true : null);
      let reason = null;
      if (pass === false) {
        const parts = [];
        if (vsPass === false) parts.push("官方 vsChrome 门未通过");
        if (irPass === false) parts.push("内部 irVsOld 门未通过（delta>4=" + String(ir && isFiniteNumber(ir.deltaGt4Pixels) ? ir.deltaGt4Pixels : "—") + " px，maxDelta=" + String(ir && isFiniteNumber(ir.maxDelta) ? ir.maxDelta : "—") + "）");
        reason = parts.join("；");
      } else if (pass === null) {
        reason = "源 JSON 未给出完整 pass 布尔";
      }
      const metrics = [];
      const passFlags = vs && isObject(vs.passFlags) ? vs.passFlags : {};
      if (vs && isFiniteNumber(vs.paint)) {
        pushMetric(metrics, "paint（变更像素占比）", fmtMetricNumber(vs.paint, 6) + limitSuffix(official.paintMax, 6), metricTone(pickBoolean(passFlags.paint), vs.paint, official.paintMax));
      }
      if (vs && isFiniteNumber(vs.blob)) {
        pushMetric(metrics, "连通块 px（blob）", fmtMetricNumber(vs.blob, 2) + " px" + (isFiniteNumber(official.blobMax) ? "（上限 " + fmtMetricNumber(official.blobMax, 2) + " px）" : ""), metricTone(pickBoolean(passFlags.blob), vs.blob, official.blobMax));
      }
      if (vs && isFiniteNumber(vs.maxBoxDeltaVsChrome)) {
        pushMetric(metrics, "最大盒偏差 vs Chrome（px）", fmtMetricNumber(vs.maxBoxDeltaVsChrome, 4) + " px" + (isFiniteNumber(official.boxMaxDelta) ? "（上限 " + fmtMetricNumber(official.boxMaxDelta, 4) + " px）" : ""), metricTone(pickBoolean(passFlags.box), vs.maxBoxDeltaVsChrome, official.boxMaxDelta));
      }
      if (vs && isFiniteNumber(vs.nonEdgeMaxDelta)) {
        pushMetric(metrics, "非边缘最大通道差（nonEdgeMaxDelta）", fmtMetricNumber(vs.nonEdgeMaxDelta, 2), "neutral");
      }
      if (vs && isFiniteNumber(vs.maxDeltaReference)) {
        pushMetric(metrics, "原始最大通道差（未涂白，仅披露）", fmtMetricNumber(vs.maxDeltaReference, 2), "neutral");
      }
      if (vs && isFiniteNumber(vs.rawDiffGt4Pixels)) {
        pushMetric(metrics, "原始 >4 差像素数（未涂白，仅披露）", fmtMetricNumber(vs.rawDiffGt4Pixels, 2) + " px", "neutral");
      }
      if (ir && isFiniteNumber(ir.deltaGt4Pixels)) {
        pushMetric(metrics, "内部停稳 >4 差像素数（irVsOld）", fmtMetricNumber(ir.deltaGt4Pixels, 2) + " px" + (isFiniteNumber(irThresholds.deltaGt4) ? "（上限 " + fmtMetricNumber(irThresholds.deltaGt4, 2) + " px）" : ""), metricTone(null, ir.deltaGt4Pixels, irThresholds.deltaGt4));
      }
      if (ir && isFiniteNumber(ir.maxDelta)) {
        pushMetric(metrics, "内部停稳最大通道差（irVsOld maxDelta）", fmtMetricNumber(ir.maxDelta, 2) + (isFiniteNumber(irThresholds.maxDelta) ? "（上限 " + fmtMetricNumber(irThresholds.maxDelta, 2) + "）" : ""), metricTone(null, ir.maxDelta, irThresholds.maxDelta));
      }
      const drawTotal = isObject(arm.glCounts) ? pickNumber(arm.glCounts.drawCallsTotal) : null;
      if (drawTotal !== null) {
        pushMetric(metrics, "总 draw 调用（drawCallsTotal）", fmtMetricNumber(drawTotal, 2), "neutral");
      }
      const caveats = [
        "官方 vsChrome 门与内部 irVsOld 门是两套口径；本 case 的 pass 为两门合取（旧管线无 irVsOld 时只看官方门，IR 两臂须两门同过）。",
        "Chrome 基准为同机原生 Chrome 渲染的纯矢量夹具（chrome-fixture）；差异图只采用 -vsChrome-diff，-vsOld-diff 未冒充 Chrome 差异图。"
      ];
      if (variant.key === "pixel-gates-updated") {
        caveats.push("updated 为 M47 补充复跑状态，与 base 分组不混同。");
      }
      for (const c of caveats) {
        const idx = caveats.indexOf(c);
        caveats[idx] = sanitize(c, 300);
      }
      cases.push({
        id: variant.key + "/" + dprKey + "/" + pipeline.key,
        group: variant.key,
        title: dprLabel + " · " + pipeline.label,
        pass,
        reason,
        views,
        metrics,
        caveats,
        sources: caseSources
      });
    }
  }
  if (cases.length === 0) return null;
  return {
    key: variant.key,
    label: variant.label,
    sourceRel: jsonRecord.sourceRel,
    note: sanitize(variant.note, 400),
    cases
  };
}

function buildBatchPrototypeRenderMetrics(pixelDiffNode) {
  const metrics = [];
  if (!isObject(pixelDiffNode)) return metrics;
  if (isFiniteNumber(pixelDiffNode.paintDiffRatio)) {
    pushMetric(metrics, "paintDiffRatio（>4 差像素占比）", (pixelDiffNode.paintDiffRatio * 100).toFixed(4) + "%", "neutral");
  }
  if (isFiniteNumber(pixelDiffNode.diffGt4Pixels)) {
    pushMetric(metrics, ">4 差像素数", fmtMetricNumber(pixelDiffNode.diffGt4Pixels, 2) + " px", "neutral");
  }
  if (isFiniteNumber(pixelDiffNode.maxDelta)) {
    pushMetric(metrics, "最大通道差 maxDelta（未涂白）", fmtMetricNumber(pixelDiffNode.maxDelta, 2), "neutral");
  }
  const blobCount = isFiniteNumber(pixelDiffNode.blobCount) ? pixelDiffNode.blobCount : (isObject(pixelDiffNode.blobs) ? pickNumber(pixelDiffNode.blobs.count) : null);
  const maxBlobPixels = isFiniteNumber(pixelDiffNode.maxBlobPixels) ? pixelDiffNode.maxBlobPixels : (isObject(pixelDiffNode.blobs) ? pickNumber(pixelDiffNode.blobs.maxBlobPixels) : null);
  if (blobCount !== null && maxBlobPixels !== null) {
    pushMetric(metrics, "连通块数 / 最大块", fmtMetricNumber(blobCount, 2) + " 个 / " + fmtMetricNumber(maxBlobPixels, 2) + " px", "neutral");
  }
  if (isFiniteNumber(pixelDiffNode.pixelmatchCount)) {
    pushMetric(metrics, "pixelmatch 计数", fmtMetricNumber(pixelDiffNode.pixelmatchCount, 2), "neutral");
  }
  return metrics;
}

function collectBatchPrototypeRenderGroups({ auditRoot, rawFiles, sanitize, batchImages }) {
  const jsonSource = readJsonSource(auditRoot, BATCH_PROTOTYPE_JSON_REL);
  if (!jsonSource) return [];
  const data = jsonSource.data;
  const mdSource = readTextSource(auditRoot, BATCH_PROTOTYPE_MD_REL);
  const jsonRawRel = "experiments/m1/batch-prototype.json";
  rawFiles.set(jsonRawRel, jsonSource.bytes);
  const jsonRecord = sourceRecord(jsonSource, jsonRawRel);
  let mdRecord = null;
  if (mdSource) {
    const mdRawRel = "experiments/m1/BATCH-PROTOTYPE-REPORT.md";
    rawFiles.set(mdRawRel, mdSource.bytes);
    mdRecord = sourceRecord(mdSource, mdRawRel);
  }
  const summaryPixelDiff = isObject(data.summary) && isObject(data.summary.pixelDiff) ? data.summary.pixelDiff : {};
  const dprRoot = isObject(data.dpr) ? data.dpr : {};
  const states = [
    {
      suffix: "base",
      groupKey: "batch-prototype-initial",
      groupLabel: "M1 批原型 · 初始状态",
      stateLabel: "初始状态",
      note: "WebGL2 实例合批原型对同机 Chrome 渲染 fixture 参照页的像素差（原型采样）；源 JSON 未设像素差硬门布尔，pass=null、tone=neutral。",
      keys: { fixture: "fixture", prototype: "prototype", diff: "diff" }
    },
    {
      suffix: "updated",
      groupKey: "batch-prototype-updated",
      groupLabel: "M1 批原型 · 更新后状态",
      stateLabel: "更新后状态",
      note: "单帧更新（选中卡与进度变化）停稳后对同机 Chrome 渲染 fixture 参照页的像素差（原型采样）；源 JSON 未设像素差硬门布尔，pass=null、tone=neutral。",
      keys: { fixture: "fixtureUpdated", prototype: "prototypeUpdated", diff: "diffUpdated" }
    }
  ];
  const groups = [];
  for (const state of states) {
    const cases = [];
    for (const numKey of Object.keys(dprRoot).sort()) {
      const dprNode = dprRoot[numKey];
      if (!isObject(dprNode)) continue;
      const dprNum = pickNumber(dprNode.dpr) ?? Number(numKey);
      const dprLabel = "DPR" + (isFiniteNumber(dprNum) ? dprNum : numKey);
      const shots = isObject(dprNode.screenshots) ? dprNode.screenshots : {};
      const views = [];
      const viewSources = [];
      const addView = (key, label, shotKey) => {
        const relPath = pickString(shots[shotKey]);
        if (!relPath) return;
        const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
        if (normalized.includes("..") || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return;
        const rawRelPath = normalized.startsWith("reports/m1/")
          ? "experiments/m1/" + normalized.slice("reports/m1/".length)
          : "experiments/m1/" + normalized;
        const knownUrl = batchImages ? batchImages[normalized] : null;
        const rec = registerRenderBinary({ auditRoot, rawFiles, relPath: normalized, rawRelPath, knownUrl });
        if (!rec) return;
        views.push({ key, label, src: rec.raw });
        viewSources.push(rec);
      };
      addView("reference", "fixture 基准（Chrome 参照页）", state.keys.fixture);
      addView("candidate", "WebGL2 批原型", state.keys.prototype);
      addView("diff", "差异图", state.keys.diff);
      if (views.length === 0) continue;
      const summaryNode = isObject(summaryPixelDiff["dpr" + numKey]) ? summaryPixelDiff["dpr" + numKey][state.suffix] : null;
      const fallbackNode = isObject(dprNode.diff) && isObject(dprNode.diff[state.suffix]) ? dprNode.diff[state.suffix] : null;
      const pixelNode = isObject(summaryNode) ? summaryNode : fallbackNode;
      cases.push({
        id: state.groupKey + "/dpr" + numKey,
        group: state.groupKey,
        title: dprLabel + " · " + state.stateLabel,
        pass: null,
        reason: "源报告未对夹具像素差设硬门布尔（原型采样），pass 不判定",
        views,
        metrics: buildBatchPrototypeRenderMetrics(pixelNode),
        caveats: [
          "fixture 为同机 Chrome 渲染的 DOM/CSS 参照页（非原版游戏 golden）；原型采样不等于 M1 硬门通过。",
          "源 JSON 未给出像素差硬门阈值，本条指标 tone 一律 neutral，不自造硬门结论。"
        ],
        sources: [jsonRecord, ...(mdRecord ? [mdRecord] : []), ...viewSources]
      });
    }
    if (cases.length > 0) {
      cases.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      groups.push({
        key: state.groupKey,
        label: state.groupLabel,
        sourceRel: jsonRecord.sourceRel,
        note: sanitize(state.note, 400),
        cases
      });
    }
  }
  return groups;
}

export const SWITCH_LAB_SOURCE_REL = "Fzcpp/switch-lab data/report.json";

function normalizeLfText(value) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n") : value;
}

function sanitizeWorstList(value, sanitize) {
  if (!Array.isArray(value)) return undefined;
  const out = [];
  for (const entry of value.slice(0, 6)) {
    if (!isObject(entry)) continue;
    out.push({
      delta: pickNumber(entry.delta),
      cls: pickString(entry.cls) ? sanitize(entry.cls, 80) : null,
      id: pickString(entry.id) ? sanitize(entry.id, 120) : null,
      path: pickString(entry.path) ? sanitize(entry.path, 1000) : null
    });
  }
  return out.length > 0 ? out : undefined;
}

function collectSwitchLabRenderGroup({ switchLabRoot, rawFiles, sanitize }) {
  if (!isNonEmptyString(switchLabRoot)) return null;
  const reportAbs = path.join(switchLabRoot, "data", "report.json");
  if (!existsSync(reportAbs) || !statSync(reportAbs).isFile()) return null;
  const jsonBytes = Buffer.from(normalizeTextToLf(readFileSync(reportAbs)), "utf8");
  let data;
  try {
    data = JSON.parse(jsonBytes.toString("utf8"));
  } catch (error) {
    throw new Error("switch-lab report.json 不是合法 JSON：" + SWITCH_LAB_SOURCE_REL + "（" + error.message + "）");
  }
  if (!isObject(data) || !Array.isArray(data.cases)) return null;
  const gate = isObject(data.gate) ? data.gate : {};
  const paintMax = pickNumber(gate.paintMax);
  const blobMax = pickNumber(gate.blobMax);
  const inkMax = pickNumber(gate.inkMax);
  const tolerance = pickNumber(gate.tolerance);
  const jsonRawRel = "render-compare/switch-lab/report.json";
  rawFiles.set(jsonRawRel, jsonBytes);
  const jsonRecord = {
    sourceRel: SWITCH_LAB_SOURCE_REL,
    sha256: sha256Hex(jsonBytes),
    raw: rawPointerFor(jsonRawRel, jsonBytes)
  };
  const items = data.cases.filter(isObject);
  const sorted = items.slice().sort((a, b) => {
    const na = pickNumber(a.number);
    const nb = pickNumber(b.number);
    if (na !== null && nb !== null && na !== nb) return na - nb;
    const ia = pickString(a.id) || "";
    const ib = pickString(b.id) || "";
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  });
  const cases = [];
  for (const item of sorted) {
    const itemId = pickString(item.id);
    if (!itemId) continue;
    const number = pickNumber(item.number);
    const images = isObject(item.images) ? item.images : {};
    const views = [];
    const viewSources = [];
    const missingLabels = [];
    const addView = (key, label, fileName, imageKey) => {
      const relPath = "data/" + itemId + "/" + fileName;
      const absPath = path.join(switchLabRoot, "data", itemId, fileName);
      if (!existsSync(absPath) || !statSync(absPath).isFile()) {
        missingLabels.push(label);
        return;
      }
      const bytes = readFileSync(absPath);
      const rawRel = "render-compare/switch-lab/" + itemId + "/" + fileName;
      rawFiles.set(rawRel, bytes);
      const pointer = rawPointerFor(rawRel, bytes);
      views.push({ key, label, src: pointer });
      viewSources.push({ sourceRel: "switch-lab/" + relPath, sha256: sha256Hex(bytes), raw: pointer });
      void imageKey;
    };
    addView("reference", "原版 Chrome", "reference.png", "reference");
    addView("candidate", "typora 适配版", "typora.png", "typora");
    addView("diff", "差异图", "typora-diff.png", "typoraDiff");
    if (views.length === 0) continue;
    const pass = item.pass === true;
    const reasonText = pickString(item.reason);
    const metrics = [];
    if (isFiniteNumber(item.paint)) {
      const paintLimit = isFiniteNumber(paintMax) ? "（上限 " + (paintMax * 100).toFixed(4) + "%）" : "";
      pushMetric(metrics, "paint", (item.paint * 100).toFixed(4) + "%" + paintLimit, metricTone(null, item.paint, paintMax));
    }
    if (isFiniteNumber(item.blob)) {
      pushMetric(metrics, "连通块", fmtMetricNumber(item.blob, 2) + " px" + (isFiniteNumber(blobMax) ? "（上限 " + fmtMetricNumber(blobMax, 2) + " px）" : ""), metricTone(null, item.blob, blobMax));
    }
    if (isFiniteNumber(item.ink)) {
      pushMetric(metrics, "墨迹", fmtMetricNumber(item.ink, 4) + limitSuffix(inkMax), metricTone(null, item.ink, inkMax));
    }
    if (isFiniteNumber(item.rects) && isFiniteNumber(item.compared)) {
      const rects = item.rects;
      pushMetric(metrics, "矩形", fmtMetricNumber(rects, 2) + "/" + fmtMetricNumber(item.compared, 2), rects > 0 ? "warn" : "good");
    }
    if (isFiniteNumber(item.maxDelta)) {
      pushMetric(metrics, "最大偏差", item.maxDelta.toFixed(1) + "px", isFiniteNumber(tolerance) ? (item.maxDelta > tolerance ? "warn" : "good") : "neutral");
    }
    const caveats = [];
    if (missingLabels.length > 0) {
      caveats.push("缺失视图（源未提供，未造图）：" + missingLabels.join("、") + "。");
    }
    if (isFiniteNumber(item.text) || isFiniteNumber(item.onlyReference) || isFiniteNumber(item.onlyAdapted)) {
      caveats.push("文本错位 text=" + String(item.text ?? "—") + "，仅原版有=" + String(item.onlyReference ?? "—") + "，仅适配版有=" + String(item.onlyAdapted ?? "—") + "（源字段原值）。");
    }
    const rendered = {
      id: "switch-lab:" + itemId,
      group: "switch-lab",
      title: (number !== null ? "#" + number + " " : "") + itemId,
      pass,
      reason: pass ? (reasonText ? sanitize(reasonText, 300) : null) : (reasonText ? sanitize(reasonText, 300) : "源判定未通过"),
      views,
      metrics,
      caveats,
      sources: [jsonRecord, ...viewSources]
    };
    if (number !== null) rendered.number = number;
    if (isObject(item.source)) {
      rendered.source = {
        html: normalizeLfText(String(item.source.html ?? "")),
        css: normalizeLfText(String(item.source.css ?? "")),
        js: normalizeLfText(String(item.source.js ?? ""))
      };
    }
    const worst = sanitizeWorstList(item.worst, sanitize);
    if (worst !== undefined) rendered.worst = worst;
    cases.push(rendered);
  }
  if (cases.length === 0) return null;
  return {
    key: "switch-lab",
    label: "switch-lab 判定集（typora 对拍）",
    sourceRel: SWITCH_LAB_SOURCE_REL,
    note: sanitize("来源为 switch-lab 最新 data/report.json（引擎 typora 对拍原版 Chrome，不是 audit 引擎结果）；逐 case 复制原版 Chrome / typora 适配版 / 差异图三图与真实指标，计数按 cases 实算。", 400),
    cases
  };
}

export function buildRenderingComparison({ auditRoot, rawFiles, sanitize, textGateImages, batchImages, switchLabRoot = null }) {
  const groupDefs = [];
  const textGroup = collectTextPixelGateRenderGroup({ auditRoot, rawFiles, sanitize, textGateImages: textGateImages || {} });
  if (textGroup) groupDefs.push(textGroup);
  const pixelBase = collectPixelGatesRenderGroup({
    auditRoot,
    rawFiles,
    sanitize,
    variant: {
      key: "pixel-gates",
      label: "像素门 · base 状态（M47）",
      jsonRel: PIXEL_GATES_JSON_REL,
      dirRel: "reports/pixel-gates",
      rawBase: "render-compare/pixel-gates",
      note: "M47 主报告输入状态（base）：逐 DPR 三臂（IR 原模板 / IR 对齐模板 / 旧管线）对同机 Chrome 夹具，官方 vsChrome 门与内部 irVsOld 门合取判定。"
    }
  });
  if (pixelBase) groupDefs.push(pixelBase);
  const pixelUpdated = collectPixelGatesRenderGroup({
    auditRoot,
    rawFiles,
    sanitize,
    variant: {
      key: "pixel-gates-updated",
      label: "像素门 · updated 状态（M47 补充复跑）",
      jsonRel: PIXEL_GATES_UPDATED_JSON_REL,
      dirRel: "reports/pixel-gates/updated",
      rawBase: "render-compare/pixel-gates/updated",
      note: "updated 为 M47 补充复跑状态（selectedCard=2、progress=0.78），与 base 分组不混同；对照口径同 base。"
    }
  });
  if (pixelUpdated) groupDefs.push(pixelUpdated);
  for (const g of collectBatchPrototypeRenderGroups({ auditRoot, rawFiles, sanitize, batchImages: batchImages || {} })) {
    groupDefs.push(g);
  }
  const switchGroup = collectSwitchLabRenderGroup({ switchLabRoot, rawFiles, sanitize });
  if (switchGroup) groupDefs.push(switchGroup);
  if (groupDefs.length === 0) return null;
  const groups = [];
  const cases = [];
  let totalPass = 0;
  let totalFail = 0;
  let totalUnmarked = 0;
  for (const def of groupDefs) {
    const sortedCases = def.key === "switch-lab"
      ? def.cases.slice()
      : def.cases.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let passCount = 0;
    let failCount = 0;
    let unmarkedCount = 0;
    for (const c of sortedCases) {
      cases.push(c);
      if (c.pass === true) {
        passCount += 1;
        totalPass += 1;
      } else if (c.pass === false) {
        failCount += 1;
        totalFail += 1;
      } else {
        unmarkedCount += 1;
        totalUnmarked += 1;
      }
    }
    groups.push({
      key: def.key,
      label: def.label,
      sourceRel: def.sourceRel,
      caseCount: sortedCases.length,
      passCount,
      failCount,
      unmarkedCount,
      note: def.note
    });
  }
  return {
    title: "渲染比对",
    summary: {
      total: cases.length,
      pass: totalPass,
      fail: totalFail,
      unmarked: totalUnmarked,
      groupCount: groups.length
    },
    groups,
    cases
  };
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
    ...APPEND_ONLY_JSON_RELS,
    PIXEL_GATES_JSON_REL,
    PIXEL_GATES_UPDATED_JSON_REL,
    "reports/mountir"
  ];
  return probes.some((rel) => existsSync(path.join(auditRoot, ...rel.split("/"))));
}

export function collectExtraReports(auditRoot, options = {}) {
  const switchLabRoot = isNonEmptyString(options.switchLabRoot) ? options.switchLabRoot : null;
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
  const appendOnlyProbe = APPEND_ONLY_JSON_RELS.some((rel) => existsSync(path.join(auditRoot, ...rel.split("/"))));
  const pixelGatesProbe = existsSync(path.join(auditRoot, ...PIXEL_GATES_JSON_REL.split("/")))
    || existsSync(path.join(auditRoot, ...PIXEL_GATES_UPDATED_JSON_REL.split("/")));
  const switchLabProbe = Boolean(switchLabRoot) && existsSync(path.join(switchLabRoot, "data", "report.json"));
  const anyExtraPresent = m0bGroupPresent || m1BatchProbe || mountirProbe || divergencesProbe || fourBlocksProbe || textPixelGateProbe || remoteVerifyProbe || ms1AuditProbe || appendOnlyProbe || pixelGatesProbe || switchLabProbe;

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

  // ⑤ 新增 5 条独立可选源：源 JSON 存在才追加、缺失跳过；均不写 phase，不扰动 M0b / M1 的 experimentIds 与 evidenceStatus
  const domP0Exp = appendSourcePresentExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "dom-p0-bridge-diff",
    name: "DOM 桥 P0 差分对拍（M102 基线轮）",
    jsonRel: DOM_P0_JSON_REL,
    mdRels: [DOM_P0_MD_REL],
    rawSubdir: "experiments/dom-p0",
    summarize: summarizeDomP0Bridge
  });
  if (domP0Exp) experiments.push(domP0Exp);

  const glGateExp = appendSourcePresentExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "gl-counter-gate-verify",
    name: "GL 计数包装器与 GL 硬门裁决器自检（M101）",
    jsonRel: GL_GATE_JSON_REL,
    mdRels: [GL_GATE_MD_REL],
    rawSubdir: "experiments/gl-gate",
    summarize: summarizeGlCounterGateVerify
  });
  if (glGateExp) experiments.push(glGateExp);

  const lk2PrebakeExp = appendSourcePresentExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "lk2-prebake-sections",
    name: "LK2 离线模板预烘焙与 AIR1 区段写入（M51）",
    jsonRel: LK2_PREBAKE_JSON_REL,
    extraJsonRels: [LK2_PREBAKE_MANIFEST_REL],
    mdRels: [LK2_PREBAKE_MD_REL],
    rawSubdir: "experiments/lk2-prebake",
    summarize: summarizeLk2PrebakeSections
  });
  if (lk2PrebakeExp) experiments.push(lk2PrebakeExp);

  const statePatchesExp = appendSourcePresentExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "state-patches-bake",
    name: "statePatch 离线字段差分与幂等覆盖烘焙（M50）",
    jsonRel: STATE_PATCHES_JSON_REL,
    mdRels: [STATE_PATCHES_MD_REL],
    rawSubdir: "experiments/state-patches",
    summarize: summarizeStatePatchesBake
  });
  if (statePatchesExp) experiments.push(statePatchesExp);

  const fontBakeExp = appendSourcePresentExperiment({
    auditRoot,
    rawFiles,
    sanitize,
    id: "font-bake-metrics",
    name: "离线字体 advance / kern 预烘与 metricsRev 自检",
    jsonRel: FONT_BAKE_JSON_REL,
    extraJsonRels: [FONT_BAKE_MANIFEST_REL],
    mdRels: [FONT_BAKE_MD_REL],
    rawSubdir: "experiments/font-bake",
    summarize: summarizeFontBakeMetrics
  });
  if (fontBakeExp) experiments.push(fontBakeExp);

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

  const textGateImages = {};
  for (const exp of experiments) {
    if (exp.id === "text-pixel-l1-gate" && isObject(exp.images)) Object.assign(textGateImages, exp.images);
  }
  const batchPrototypeExp = experiments.find((e) => e.id === "m1-batch-prototype");
  const batchImages = batchPrototypeExp && isObject(batchPrototypeExp.images) ? batchPrototypeExp.images : {};
  const renderingComparison = buildRenderingComparison({ auditRoot, rawFiles, sanitize, textGateImages, batchImages, switchLabRoot });

  return {
    present: true,
    m0b: m0bNode,
    experiments,
    phaseUpdates,
    renderingComparison,
    rawFiles
  };
}

