import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../tools/lib/build.mjs";
import { hasExtraReports } from "../tools/lib/extra-reports.mjs";
import { normalizeTextToLf } from "../tools/lib/util.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const realAuditRoot = path.resolve(pkgRoot, "..", "audit");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lfBuffer = (text) => Buffer.from(normalizeTextToLf(text), "utf8");
const assertSameBytes = (actual, expected, message) => {
  const a = Buffer.isBuffer(actual) ? actual : Buffer.from(actual);
  const b = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
  assert.ok(
    a.equals(b),
    (message || "buffer mismatch") + " (bytesA=" + a.length + " shaA=" + sha256(a).slice(0, 12) + " bytesB=" + b.length + " shaB=" + sha256(b).slice(0, 12) + ")"
  );
};

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const SECOND_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function makeLayout() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-multi-"));
  const project = path.join(dir, "audit-lab");
  const auditRoot = path.join(dir, "audit");
  cpSync(path.join(pkgRoot, "tools"), path.join(project, "tools"), { recursive: true });
  writeFileSync(path.join(project, "package.json"), "{\"name\":\"audit-lab\",\"private\":true,\"type\":\"module\"}\n", "utf8");
  writeFileSync(path.join(project, "cover.js"), "// cover\n", "utf8");
  writeFileSync(path.join(project, "cover.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"128\" height=\"128\"></svg>\n", "utf8");
  mkdirSync(path.join(auditRoot, "reports", "m0a"), { recursive: true });
  for (const name of ["m0a-results.json", "M0A-REPORT.md"]) {
    cpSync(path.join(realAuditRoot, "reports", "m0a", name), path.join(auditRoot, "reports", "m0a", name));
  }
  cpSync(path.join(realAuditRoot, "typora-baseline.json"), path.join(auditRoot, "typora-baseline.json"));
  return { dir, project, auditRoot };
}

function runRefreshCli(project, auditRoot, extraArgs = []) {
  const childEnv = { ...process.env };
  delete childEnv.AUDIT_ROOT;
  return spawnSync(process.execPath, [path.join(project, "tools", "refresh.mjs"), "--audit-root", auditRoot, ...extraArgs], {
    cwd: project,
    encoding: "utf8",
    env: childEnv
  });
}

function writeReportFile(auditRoot, rel, value) {
  const full = path.join(auditRoot, ...rel.split("/"));
  mkdirSync(path.dirname(full), { recursive: true });
  if (Buffer.isBuffer(value)) {
    writeFileSync(full, value);
  } else if (typeof value === "string") {
    writeFileSync(full, value.replace(/\n/g, "\r\n"), "utf8");
  } else {
    writeFileSync(full, JSON.stringify(value, null, 2).replace(/\n/g, "\r\n"), "utf8");
  }
  return full;
}

function makeM0bGameReport(gameId, overrides = {}) {
  return {
    schemaVersion: "m0b-runtime-report/1",
    generatedAt: "2026-12-24",
    game: gameId,
    samplingScope: {
      flowOk: true,
      durationMs: 12000,
      viewport: "390x844",
      devicePixelRatio: 1,
      caveats: ["单次运行，不含 frameMs / GPU 计时门", "executable=D:\\Projects2027\\lowpoly-game\\chrome.exe"],
      disclaimer: ["L1/L2/L3 归类均为【估算】"]
    },
    steps: [
      { name: "title", ok: true },
      { name: "open", ok: true },
      { name: "battle", ok: gameId === "clash-royale" }
    ],
    errors: { pageErrors: [], consoleErrors: [] },
    runtimeCapture: {
      counters: {
        innerHTML: { calls: gameId === "clash-royale" ? 364 : 134, changed: 100, unchanged: 34 },
        insertAdjacentHTML: { calls: 2, changed: 1 },
        createElement: { calls: 10, changed: 10 },
        appendChild: { calls: 10, changed: 10 }
      },
      textContent: { calls: 50, changed: 10 },
      styleSetProperty: { calls: 40, changed: 5 },
      setAttribute: { calls: 20, changed: 4 },
      mutations: { records: 500, addedNodes: 200, removedNodes: 150, attrMutations: 80, bucketPushed: 20 }
    },
    attribution: {
      totals: { capturedMarkupWrites: 100, parseableWrites: 90, unparseableWrites: 10, parsedElementNodes: 500 },
      ringCoverage: { markupRecordsInRing: 100, totalMarkupCalls: 100, ringOverwritten: 0, capturedAllMarkupCalls: true },
      coverage: {
        exactComponent: { writes: 30, nodes: 100, writeShare: 0.3, nodeShare: 0.2 },
        componentMatched: { writes: 80, nodes: 450, writeShare: 0.8, nodeShare: 0.9 },
        anyTemplateMatched: { writes: 90, nodes: 500, writeShare: 0.9, nodeShare: 1 }
      },
      tierCounts: {
        exactComponent: { writes: 30, nodes: 100 },
        componentExtension: { writes: 50, nodes: 350 },
        exactTag: { writes: 0, nodes: 0 },
        tagExtension: { writes: 10, nodes: 50 },
        unmatched: { writes: 0, nodes: 0 }
      },
      unparseableByReason: { emptyClear: 10 },
      runtimeShapes: [
        { componentShapeKey: "cs_b", componentShapeSignature: "root(div(),span())", instances: 10, nodes: 200, elementCount: 3 },
        { componentShapeKey: "cs_a", componentShapeSignature: "root(b())", instances: 20, nodes: 40, elementCount: 1 }
      ]
    },
    tierEstimate: {
      label: "【估算】",
      scopeNote: "工程估算，非 IR 实测",
      totals: { wrappedCalls: 1000, wrappedChanged: 300, l1Calls: 600, l2Calls: 300, l3Calls: 100, l1Changed: 120, l2Changed: 120, l3Changed: 60 },
      tiers: {
        L1: { calls: 600, changed: 120, shareOfCalls: 0.6, shareOfChanged: 0.4 },
        L2: { calls: 300, changed: 120, shareOfCalls: 0.3, shareOfChanged: 0.4 },
        L3: { calls: 100, changed: 60, shareOfCalls: 0.1, shareOfChanged: 0.2 }
      },
      conservation: { callsConserved: true, changedConserved: true }
    },
    consistency: { dataQualityOk: true, pageErrorCount: 0, consoleErrorCount: 0, observerActive: true },
    ...overrides
  };
}

function makeM1BatchReport(auditRoot) {
  return {
    schemaVersion: 1,
    kind: "audit-batch-prototype-report",
    generatedAt: "2026-12-24T09:48:57.537Z",
    updateIterations: 200,
    environment: { typoraRoot: "D:\\Projects2027\\lowpoly-game\\typora-wt-audit" },
    summary: {
      updateIterations: 200,
      drawCallsPerFrame: { dpr1: 6, dpr2: 6, prototypeTargetMax: 10, prototypeTargetMet: true },
      drawCallsBreakdownDpr1: { dataDrawCalls: 3, clipTemplateDraws: 3, runs: 3 },
      useProgramPerFrame: 1,
      singleUpdateBufferSubData: { dpr1: { calls: 7, bytes: 112 }, dpr2: { calls: 7, bytes: 112 } },
      updateLoop: {
        dpr1: { iterations: 200, avgUpdateMs: 0.106, avgFieldWriteMs: 0.0515, avgSubmitMs: 0.0545, stateRestored: true },
        dpr2: { iterations: 200, avgUpdateMs: 0.115, avgFieldWriteMs: 0.053, avgSubmitMs: 0.062, stateRestored: true }
      },
      pixelDiff: {
        dpr1: { base: { paintDiffRatio: 0.000185, diffGt4Pixels: 61, maxDelta: 186, blobCount: 21, maxBlobPixels: 17 } },
        dpr2: { base: { paintDiffRatio: 0.000066, diffGt4Pixels: 87, maxDelta: 166, blobCount: 5, maxBlobPixels: 35 } }
      },
      errors: { pageErrorsTotal: 0, consoleErrorsTotal: 0, failedRequestsTotal: 0, externalRequestsTotal: 0 },
      evidenceLabels: {
        prototypeMeasured: ["GL draw counts"],
        estimatedOrInference: ["update loop timing excludes GPU raster/composition"],
        unverified: ["full M1 game-mounted gates"]
      }
    },
    dpr: {
      "1": { dpr: 1, dprVerified: true, screenshots: { fixture: "reports/m1/batch-prototype/dpr1/fixture.png" } },
      "2": { dpr: 2, dprVerified: true, screenshots: { fixture: "reports/m1/batch-prototype/dpr2/fixture.png" } }
    }
  };
}

function writeFullExtraReports(auditRoot) {
  writeReportFile(auditRoot, "reports/m0b/runtime-clash-royale.json", makeM0bGameReport("clash-royale"));
  writeReportFile(auditRoot, "reports/m0b/runtime-boxhead.json", makeM0bGameReport("boxhead"));
  writeReportFile(auditRoot, "reports/m0b/M0B-RUNTIME-REPORT.md", "# M0b 运行时采样报告\n\n实测结论见 JSON。\n");

  writeReportFile(auditRoot, "reports/m1/BATCH-PROTOTYPE-REPORT.md", "# M1 批 A 原型实测报告\n\n![dpr1](batch-prototype/dpr1/fixture.png)\n");
  writeReportFile(auditRoot, "reports/m1/batch-prototype.json", makeM1BatchReport(auditRoot));
  writeReportFile(auditRoot, "reports/m1/batch-prototype/dpr1/fixture.png", TINY_PNG);
  writeReportFile(auditRoot, "reports/m1/batch-prototype/dpr1/diff.png", SECOND_PNG);
  writeReportFile(auditRoot, "reports/m1/batch-prototype/dpr2/fixture.png", TINY_PNG);
}

function assertPointerValidAndHashed(pointer, expectedHashHex) {
  assert.match(pointer, /^data\/raw\/[A-Za-z0-9._/-]+\?v=[a-f0-9]{10}$/, "raw 指针格式：" + pointer);
  const [rel, query] = pointer.split("?");
  assert.equal(query, "v=" + expectedHashHex.slice(0, 10), "URL ?v= 必须等于内容 sha256 前 10 位");
  return rel;
}

test("M0b+M1 完整临时夹具：新节点、experiments、raw 副本、PNG ?v= 与连续两次运行字节一致", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeFullExtraReports(auditRoot);
    const committedBefore = readFileSync(path.join(pkgRoot, "data", "report.json"));

    const first = runRefreshCli(project, auditRoot);
    assert.equal(first.status, 0, first.stderr);
    const reportPath = path.join(project, "data", "report.json");
    const bytes1 = readFileSync(reportPath);
    const second = runRefreshCli(project, auditRoot);
    assert.equal(second.status, 0, second.stderr);
    const bytes2 = readFileSync(reportPath);
    assertSameBytes(bytes1, bytes2, "连续两次 refresh 字节完全一致");
    assert.equal(bytes1.includes(13), false, "report.json 不含 CR");

    const report = JSON.parse(bytes1.toString("utf8"));
    assert.equal(report.schemaVersion, "audit-lab-1");
    assert.ok(report.m0b, "顶层应含 m0b 节点");
    assert.equal(report.m0b.evidenceStatus, "measured");
    assert.equal(report.m0b.raw.clashRoyale.split("?")[0], "data/raw/m0b/runtime-clash-royale.json");
    assert.equal(report.m0b.raw.boxhead.split("?")[0], "data/raw/m0b/runtime-boxhead.json");
    assert.equal(report.m0b.raw.md.split("?")[0], "data/raw/m0b/M0B-RUNTIME-REPORT.md");

    for (const gameId of ["clash-royale", "boxhead"]) {
      const g = report.m0b.games[gameId];
      assert.equal(g.status, "prototype-measured");
      assert.equal(g.metrics.stepsTotal, 3);
      assert.equal(g.metrics.stepsPassed, gameId === "clash-royale" ? 3 : 2);
      assert.equal(g.metrics.stepsCompletionRate, g.metrics.stepsPassed / 3);
      assert.equal(g.domWrites.calls, 1000, "优先取 tierEstimate.totals.wrappedCalls");
      assert.equal(g.domWrites.changed, 300);
      assert.equal(g.innerHtml.calls, gameId === "clash-royale" ? 364 : 134);
      assert.equal(g.attribution.coverage.componentMatched.writeShare, 0.8);
      assert.equal(g.attribution.topShapes.length, 2);
      assert.equal(g.attribution.topShapes[0].componentShapeKey, "cs_b", "Top 形态按节点权重排序");
      assert.equal(g.tierEstimate.label, "【估算】");
      assert.equal(g.tierEstimate.tiers.L1.shareOfCalls, 0.6);
      assert.equal(g.tierEstimate.tiers.L2.shareOfCalls, 0.3);
      assert.equal(g.tierEstimate.tiers.L3.shareOfCalls, 0.1);
      assert.ok(g.caveats.length >= 2);
      const rel = assertPointerValidAndHashed(g.raw, sha256(lfBuffer(readFileSync(path.join(auditRoot, "reports", "m0b", "runtime-" + gameId + ".json")))));
      const rawCopy = readFileSync(path.join(project, rel));
      assert.equal(rawCopy.includes(13), false, "写入 data/raw/ 的文本必须已 LF 规范化");
      assertSameBytes(rawCopy, lfBuffer(readFileSync(path.join(auditRoot, "reports", "m0b", "runtime-" + gameId + ".json"))), "raw JSON 与 LF 源一致");
      assert.equal(g.caveats.join(" ").includes("D:\\"), false, "摘要/caveats 不得泄露机器绝对路径");
    }

    assert.equal(report.m0b.raw.md.split("?v=")[1], sha256(lfBuffer(readFileSync(path.join(auditRoot, "reports", "m0b", "M0B-RUNTIME-REPORT.md")))).slice(0, 10));

    assert.ok(Array.isArray(report.experiments) && report.experiments.length >= 3);
    const m0bExp = report.experiments.find((e) => e.id === "m0b-runtime-sampling");
    assert.equal(m0bExp.status, "prototype-measured");
    assert.equal(m0bExp.phase, "M0b");

    const m1Exp = report.experiments.find((e) => e.id === "m1-batch-prototype");
    assert.ok(m1Exp, "必须存在 m1-batch-prototype 实验项");
    assert.equal(m1Exp.status, "prototype-measured");
    assert.equal(m1Exp.phase, "M1");
    assert.equal(typeof m1Exp.name, "string");
    assert.equal(typeof m1Exp.summary, "string");
    assert.ok(m1Exp.metrics.drawCallsPerFrame);
    assert.equal(m1Exp.metrics.drawCallsPerFrame.dpr1, 6);
    assert.equal(m1Exp.metrics.prototypeTargetMet, true);
    assert.equal(m1Exp.metrics.updateLoop.dpr1.avgUpdateMs, 0.106);
    assert.ok(Array.isArray(m1Exp.artifacts) && m1Exp.artifacts.length === 5, "2 份文本报告 + 3 张 PNG = 5 个 artifact");
    assert.ok(Array.isArray(m1Exp.caveats) && m1Exp.caveats.some((c) => c.includes("GPU") || c.includes("M1")));
    assert.equal(JSON.stringify(m1Exp).includes("Projects2027"), false, "experiment 摘要与指标不得含机器绝对路径");

    assert.equal(Object.keys(m1Exp.images).length, 3);
    for (const url of Object.values(m1Exp.images)) {
      assert.ok(m1Exp.artifacts.includes(url), "每个图片 URL 都在 artifacts 中：" + url);
      const rel = url.split("?")[0];
      const bytes = readFileSync(path.join(project, rel));
      assertPointerValidAndHashed(url, sha256(bytes));
    }

    const expectedPngSha10 = sha256(TINY_PNG).slice(0, 10);
    const pngUrl = m1Exp.images["reports/m1/batch-prototype/dpr1/fixture.png"];
    assert.ok(pngUrl, "images 映射应包含 fixture.png");
    const pngRel = assertPointerValidAndHashed(pngUrl, sha256(TINY_PNG));
    assert.equal(pngRel, "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png");
    assert.equal(pngUrl.split("?v=")[1], expectedPngSha10);
    assert.ok(m1Exp.artifacts.includes(pngUrl), "图片 URL 也列入 artifacts");
    assertSameBytes(readFileSync(path.join(project, pngRel)), TINY_PNG, "PNG 二进制字节原样复制、不得做 LF 替换");

    const mountirExp = report.experiments.find((e) => e.id === "m1-mountir-prototype");
    assert.equal(mountirExp.status, "pending");
    assert.ok(mountirExp.summary.includes("未运行/待实测"));

    const m0bPhase = report.phases.find((p) => p.id === "M0b");
    const m1Phase = report.phases.find((p) => p.id === "M1");
    assert.equal(m0bPhase.status, "pending", "阶段硬门未全过，status 取值集合保持 pending");
    assert.equal(m0bPhase.evidenceStatus, "measured");
    assert.ok(m0bPhase.experimentIds.includes("m0b-runtime-sampling"));
    assert.equal(m1Phase.status, "pending");
    assert.equal(m1Phase.evidenceStatus, "partial", "M1 batch 有实测但 mountIR pending，故 evidenceStatus=partial");
    assert.ok(m1Phase.experimentIds.includes("m1-batch-prototype"));
    assert.equal(report.phases[0].status, "done");
    assert.equal(Object.hasOwn(report.phases[0], "evidenceStatus"), false, "M0a 无扩展证据时不附加 evidenceStatus");

    const built = buildSite({ root: project, warn: () => {} });
    for (const pointer of built.rawPointers) {
      const rel = pointer.split("?")[0];
      assert.ok(existsSync(path.join(project, "site", rel)), "site 下必须存在 raw 目标：" + pointer);
    }
    for (const rel of [
      "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png",
      "data/raw/experiments/m1/batch-prototype/dpr1/diff.png",
      "data/raw/experiments/m1/batch-prototype/dpr2/fixture.png",
      "data/raw/m0b/runtime-clash-royale.json",
      "data/raw/m0b/M0B-RUNTIME-REPORT.md"
    ]) {
      assertSameBytes(readFileSync(path.join(project, "site", rel)), readFileSync(path.join(project, rel)), "site 深目录文件字节一致：" + rel);
    }
    assertSameBytes(readFileSync(path.join(project, "site", pngRel)), TINY_PNG, "site PNG 原字节一致");
    assertSameBytes(readFileSync(path.join(pkgRoot, "data", "report.json")), committedBefore, "测试不得改动仓库内 data/report.json");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("部分缺失（M0b 只有 1 款 JSON、M1 只有 MD）时实验项 status=pending 并在 summary 写明未运行/待实测", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeReportFile(auditRoot, "reports/m0b/runtime-clash-royale.json", makeM0bGameReport("clash-royale"));
    writeReportFile(auditRoot, "reports/m1/BATCH-PROTOTYPE-REPORT.md", "# 草稿\n");
    const run = runRefreshCli(project, auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(project, "data", "report.json"), "utf8"));

    assert.equal(report.m0b.evidenceStatus, "partial");
    assert.equal(report.m0b.games["clash-royale"].status, "prototype-measured");
    assert.equal(report.m0b.games["boxhead"].status, "pending");
    assert.ok(report.m0b.games["boxhead"].summary.includes("未运行/待实测"));
    assert.equal(report.m0b.games["boxhead"].raw, null);

    const m0bExp = report.experiments.find((e) => e.id === "m0b-runtime-sampling");
    const m1Exp = report.experiments.find((e) => e.id === "m1-batch-prototype");
    assert.equal(m0bExp.status, "pending");
    assert.equal(m1Exp.status, "pending");
    assert.ok(m1Exp.summary.includes("未运行/待实测"));
    assert.ok(m0bExp.summary.includes("未运行/待实测"));
    assert.ok(m1Exp.artifacts.some((p) => p.startsWith("data/raw/experiments/m1/BATCH-PROTOTYPE-REPORT.md?v=")));
    assert.equal(report.phases.find((p) => p.id === "M0b").evidenceStatus, "partial");
    assert.equal(report.phases.find((p) => p.id === "M1").evidenceStatus, "partial");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mountIR / divergences / c8b2f04 四块基线存在时接入，缺失时跳过不误判", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeReportFile(auditRoot, "reports/mountir/mountir-results.json", {
      summary: { mounted: 3, l1KernelSteps: 0, avgSlotMs: 0.01 },
      cases: [{ id: "a", pass: true }, { id: "b", pass: false }],
      caveats: ["原型局限"]
    });
    writeReportFile(auditRoot, "reports/mountir/dpr2/mountir.png", TINY_PNG);
    writeReportFile(auditRoot, "reports/divergences/results.json", {
      summary: { reproduced: 2, fixed: 1, total: 8 },
      verdictCounts: { confirmed: 2, clean: 1 }
    });
    writeReportFile(auditRoot, "reports/baseline/c8b2f04-four-blocks.json", {
      summary: { windowValid: true, coldDeckFrameMs: 12.5, warmDeckFrameMs: 9.5, blocks: 4 }
    });

    const run = runRefreshCli(project, auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(project, "data", "report.json"), "utf8"));
    const byId = Object.fromEntries(report.experiments.map((e) => [e.id, e]));

    assert.equal(byId["m1-mountir-prototype"].status, "prototype-measured");
    assert.equal(byId["m1-mountir-prototype"].metrics.mounted, 3);
    assert.equal(byId["m1-mountir-prototype"].metrics.casesCount, 2);
    assert.ok(byId["m1-mountir-prototype"].images["reports/mountir/dpr2/mountir.png"]);

    assert.equal(byId["divergences-live-results"].status, "prototype-measured");
    assert.equal(byId["divergences-live-results"].metrics.reproduced, 2);
    assert.equal(byId["divergences-live-results"].metrics.confirmed, 2);

    assert.equal(byId["m0b-four-blocks-baseline"].status, "prototype-measured");
    assert.equal(byId["m0b-four-blocks-baseline"].metrics.windowValid, true);
    assert.equal(byId["m0b-four-blocks-baseline"].metrics.coldDeckFrameMs, 12.5);

    for (const pendingId of ["text-pixel-l1-gate", "remote-linux-chromium-verify", "ms1-six-gate-summary"]) {
      assert.equal(byId[pendingId].status, "pending", pendingId + " 缺失源 JSON 时应为 pending");
      assert.ok(byId[pendingId].summary.includes("未运行/待实测"));
      assert.deepEqual(byId[pendingId].metrics, {});
    }

    assert.equal(report.m0b.evidenceStatus, "pending");
    assert.ok(report.m0b.summary.includes("未运行/待实测"));

    for (const pointer of buildSite({ root: project, warn: () => {} }).rawPointers) {
      assert.ok(existsSync(path.join(project, "site", pointer.split("?")[0])), "site raw 可达：" + pointer);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTextPixelGateReport() {
  const mkComp = (ink, pass) => ({
    summary: { pass, ink, inkMass: 0.01, paint: 0, blob: 0, maxBoxDeltaPx: 0, textRectsCount: 2, evaluatedInkMassBands: 2 }
  });
  const mkScenario = (id) => ({
    id,
    pureL1Pass: true,
    comparisons: {
      initialL1VsChromeInitial: mkComp(0.32, true),
      l1UpdatedVsChromeUpdated: mkComp(0.26, true),
      coldTargetVsChromeUpdated: mkComp(0.26, true)
    },
    internalSelfConsistency: { irVsOldL1UpdateVsColdTarget: { deltaGt4Pixels: 0, maxDelta: 0, diffAnyPixels: 0, pass: true } }
  });
  const mkDpr = (dpr) => ({
    dpr,
    setupInfo: { webglRenderer: "ANGLE (SwiftShader Device (Subzero))" },
    pageErrors: [],
    consoleErrors: [],
    scenarios: {
      "hud-large-digits": mkScenario("hud-large-digits"),
      "timer-l1-step": mkScenario("timer-l1-step")
    },
    l1MeasureTextBurst: { steps: 600, l1ProtoMeasureDelta: 0, l1ProtoFillDelta: 0, glDrawCallsTotal: 600, kernelSteps: 0, l1MeasureTextZeroPass: true }
  });
  return {
    summary: {
      scenarioCount: 2,
      allPureL1ScenariosAdmittedBothDpr: true,
      allVsChromeTextGatesPassBothDpr: true,
      negativeControlsAllTeethVerified: true,
      measureTextZeroInL1BothDpr: true,
      nonExclusiveReferenceNote: "远端参考环境"
    },
    thresholds: { paintMax: 0.005, blobMax: 16, inkMax: 0.5, inkMassMax: 0.15 },
    perDpr: { dpr1: mkDpr(1), dpr2: mkDpr(2) },
    negativeControls: { dpr1: { teethVerified: true }, dpr2: { teethVerified: true } },
    pageErrors: [],
    consoleErrors: []
  };
}

function makeRemoteVerifyReport() {
  return {
    overallPass: true,
    environment: { nodeVersion: "v22.14.0" },
    browser: {
      chromiumVersion: "140.0.7339.16",
      pageErrorCount: 0,
      consoleErrorCount: 0,
      result: {
        crossEnvironmentAllBitExact: true,
        kernel: {
          delta100: { rounds: 100, nonOkCount: 0, memoryGrew: true, memoryBytesBefore: 1310720, memoryBytesAfterBig: 9043968, vsCleanFull: { maxAbsError: 0, bitExact: true } },
          memoryGrowth: {
            bigCompareVsCleanFull: { maxAbsError: 0, bitExact: true },
            postGrowDeltaVsClean: { maxAbsError: 0, bitExact: true }
          }
        },
        fonts: [
          {
            key: "noto-sans-cjk",
            faceIndex: 2,
            ok: true,
            charAdvanceError: { max: 0.00003 },
            stringAdvanceError: { max: 0.000885 },
            lineChecks: [{ lineCountMatch: true }, { lineCountMatch: true }],
            allLineCountsMatch: true
          }
        ]
      }
    },
    crossEnvironment: {
      "flex-row-chinese-mixed": { comparedValues: 60, maxAbsError: 0, bitExact: true }
    },
    npmTest: { exitCode: 1, summary: { tests: 1227, pass: 1147, fail: 1, skipped: 79 } }
  };
}

function makeMs1Report() {
  return {
    executionMode: "pure-node-no-browser",
    summary: {
      gate1Status: "pass",
      gate2Status: "pass",
      gate3Status: "pass",
      gate4Status: "evidence-collected-with-scope-limits",
      gate5Status: "open-items-documented",
      gate6Status: "pass",
      m34WindowValid: false,
      ms1DataFlowScenariosPass: true
    },
    gates: {
      gate1: { id: 1, name: "自包含", status: "pass", runtimeSrcScannedFileCount: 84, runtimeSrcNodeImportCount: 0 },
      gate2: { id: 2, name: "自有内核", status: "pass", crateTestsRun: { totalTests: 33, totalPass: 33, totalFail: 0, allExitZero: true } },
      gate3: { id: 3, name: "数据流", status: "pass", l2Mode: "real-lk2", checks: { scenarioA: true, scenarioB: true, scenarioC: true, scenarioD: true } },
      gate4: {
        id: 4,
        name: "像素证据",
        status: "evidence-collected-with-scope-limits",
        pixelGates: { checks: { vsChromePaintAndBlobPass: true, irVsOldDeltaGt4AllZero: false, irVsOldMaxDeltaAllLe2: false }, rows: [{}, {}] },
        divergences: { chromePassCount: 93, chromeTotalCount: 93, typoraPassCount: 41, typoraTotalCount: 93 },
        goldenSelftest: { overallPass: true, negativeRejectedCount: 15, negativeTotal: 15 },
        scopeLimitNote: "非正式窗集成对拍"
      },
      gate5: { id: 5, name: "留门", status: "open-items-documented", m34WindowValidActual: false, knownUnmet: [{ item: "M34 windowValid=false" }, { item: "像素未过" }], pendingBrowserWindowChecklist: [1, 2, 3] },
      gate6: { id: 6, name: "Git 卫生", status: "pass", unexpectedCount: 0 }
    }
  };
}

test("text-pixel-gate / remote-verify / ms1 报告存在时提取真实指标、复制图片与关联 M1 实验清单", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeFullExtraReports(auditRoot);
    writeReportFile(auditRoot, "reports/mountir/mountir-results.json", { summary: { mounted: 3 } });
    writeReportFile(auditRoot, "reports/text-pixel-gate/text-pixel-gate-results.json", makeTextPixelGateReport());
    writeReportFile(auditRoot, "reports/text-pixel-gate/TEXT-PIXEL-GATE-REPORT.md", "# 含文字像素门报告\n");
    writeReportFile(auditRoot, "reports/text-pixel-gate/dpr1-diff.png", TINY_PNG);
    writeReportFile(auditRoot, "reports/remote-verify/linux-chromium-results.json", makeRemoteVerifyReport());
    writeReportFile(auditRoot, "reports/remote-verify/REMOTE-VERIFY-REPORT.md", "# 远端验证\n");
    writeReportFile(auditRoot, "reports/ms1/ms1-audit-results.json", makeMs1Report());
    writeReportFile(auditRoot, "reports/ms1/MS1-AUDIT-REPORT.md", "# MS1 六闸\n");

    const run = runRefreshCli(project, auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(project, "data", "report.json"), "utf8"));
    const byId = Object.fromEntries(report.experiments.map((e) => [e.id, e]));

    const tp = byId["text-pixel-l1-gate"];
    assert.equal(tp.status, "prototype-measured");
    assert.equal(tp.phase, "M1");
    assert.equal(tp.metrics.allVsChromeTextGatesPassBothDpr, true);
    assert.equal(tp.metrics.maxInk, 0.32);
    assert.equal(tp.metrics.vsChromeGatePassCount, 12);
    assert.equal(tp.metrics.vsChromeGateTotal, 12);
    assert.equal(tp.metrics.measureTextDeltaMax, 0);
    assert.equal(Object.keys(tp.images).length, 1);
    const pngUrl = tp.images["reports/text-pixel-gate/dpr1-diff.png"];
    assert.ok(pngUrl && tp.artifacts.includes(pngUrl));
    assertSameBytes(readFileSync(path.join(project, pngUrl.split("?")[0])), TINY_PNG, "文字像素门 PNG 必须原字节复制");
    assert.ok(tp.caveats.some((c) => c.includes("不代表 M1 整体像素硬门") || c.includes("不代表") && c.includes("M1")));
    assert.ok(tp.caveats.some((c) => c.includes("U+00B7") || c.includes("L2 回退")));

    const rv = byId["remote-linux-chromium-verify"];
    assert.equal(rv.status, "prototype-measured");
    assert.equal(rv.phase, "M1");
    assert.equal(rv.metrics.chromiumVersion, "140.0.7339.16");
    assert.equal(rv.metrics.kernelBrowserDeltaRounds, 100);
    assert.equal(rv.metrics.kernelBrowserDeltaMaxAbsErrorPx, 0);
    assert.equal(rv.metrics.browserMemoryGrowMaxErrorPx, 0);
    assert.equal(rv.metrics.crossEnvironmentAllBitExact, true);
    assert.equal(rv.metrics.fontMaxStringAdvanceErrorPx, 0.000885);
    assert.equal(rv.metrics.fontLineCountMatchCount, 2);
    assert.equal(rv.metrics.fontLineCountTotal, 2);
    assert.equal(rv.metrics.pageErrorCount, 0);

    const ms1 = byId["ms1-six-gate-summary"];
    assert.equal(ms1.status, "prototype-measured");
    assert.equal(ms1.phase, "M1");
    assert.equal(ms1.metrics.gateStatuses.gate1, "pass");
    assert.equal(ms1.metrics.gateStatuses.gate4, "evidence-collected-with-scope-limits");
    assert.equal(ms1.metrics.gateStatuses.gate5, "open-items-documented");
    assert.equal(ms1.metrics.gate4.pixelGatesIrVsOldDeltaGt4AllZero, false);
    assert.equal(ms1.metrics.gate5.knownUnmetCount, 2);
    assert.ok(ms1.caveats.some((c) => c.includes("不等于 M1/M2 里程碑硬门达标")));
    assert.ok(ms1.caveats.some((c) => c.includes("闸 5") || c.includes("闸5")));

    const m1Phase = report.phases.find((p) => p.id === "M1");
    assert.equal(m1Phase.status, "pending", "M1 阶段硬门未验收前 status 必须保持 pending");
    assert.equal(m1Phase.evidenceStatus, "measured");
    for (const id of ["text-pixel-l1-gate", "remote-linux-chromium-verify", "ms1-six-gate-summary"]) {
      assert.ok(m1Phase.experimentIds.includes(id), "M1 experimentIds 应包含 " + id);
    }

    for (const pointer of buildSite({ root: project, warn: () => {} }).rawPointers) {
      assert.ok(existsSync(path.join(project, "site", pointer.split("?")[0])), "site raw 可达：" + pointer);
    }

    const failingText = makeTextPixelGateReport();
    failingText.summary.allVsChromeTextGatesPassBothDpr = false;
    failingText.perDpr.dpr1.scenarios["hud-large-digits"].comparisons.l1UpdatedVsChromeUpdated.summary.pass = false;
    writeReportFile(auditRoot, "reports/text-pixel-gate/text-pixel-gate-results.json", failingText);
    const runFail = runRefreshCli(project, auditRoot);
    assert.equal(runFail.status, 0, runFail.stderr);
    const reportFail = JSON.parse(readFileSync(path.join(project, "data", "report.json"), "utf8"));
    const tpFail = reportFail.experiments.find((e) => e.id === "text-pixel-l1-gate");
    assert.equal(tpFail.status, "pending", "allVsChromeTextGatesPassBothDpr=false 时实验状态应为 pending");
    assert.ok(tpFail.summary.includes("未达标项"), "summary 必须写明未达标项");
    assert.equal(tpFail.metrics.vsChromeGatePassCount, 11);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("已提交 data/report.json：实验清单为原 8 条 + 新增 5 条可选源共 13 条且 M0b/M1 阶段 status 保持 pending、raw 指针全部存在", () => {
  const committed = JSON.parse(readFileSync(path.join(pkgRoot, "data", "report.json"), "utf8"));
  assert.deepEqual(committed.experiments.map((e) => e.id), [
    "m0b-runtime-sampling",
    "m1-batch-prototype",
    "m1-mountir-prototype",
    "divergences-live-results",
    "m0b-four-blocks-baseline",
    "text-pixel-l1-gate",
    "remote-linux-chromium-verify",
    "ms1-six-gate-summary",
    "dom-p0-bridge-diff",
    "gl-counter-gate-verify",
    "lk2-prebake-sections",
    "state-patches-bake",
    "font-bake-metrics"
  ]);
  for (const exp of committed.experiments) {
    assert.equal(exp.status, "prototype-measured", exp.id + " 在已提交报告中应已实测");
    assert.ok(!/undefined|NaN/.test(JSON.stringify(exp.metrics)), exp.id + " metrics 不得含 undefined/NaN");
    for (const p of exp.artifacts) {
      assert.ok(existsSync(path.join(pkgRoot, p.split("?")[0])), "raw 文件存在：" + p);
    }
  }
  const m0b = committed.phases.find((p) => p.id === "M0b");
  const m1 = committed.phases.find((p) => p.id === "M1");
  assert.equal(m0b.status, "pending");
  assert.equal(m1.status, "pending");
  assert.equal(m0b.evidenceStatus, "measured");
  assert.equal(m1.evidenceStatus, "measured");
  assert.deepEqual(m0b.experimentIds, ["m0b-runtime-sampling", "m0b-four-blocks-baseline"]);
  assert.deepEqual(m1.experimentIds, [
    "m1-batch-prototype",
    "m1-mountir-prototype",
    "text-pixel-l1-gate",
    "remote-linux-chromium-verify",
    "ms1-six-gate-summary"
  ]);
});

test("向后兼容：仅含 M0a 的 audit 根跨目录字节一致，与纯 M0a 基准一致；无关临时目录文件不影响", () => {
  const { dir, project, auditRoot } = makeLayout();
  const second = makeLayout();
  try {
    mkdirSync(path.join(auditRoot, "reports", "other"), { recursive: true });
    writeFileSync(path.join(auditRoot, "reports", "other", "unrelated.json"), "{\"note\":true}\n", "utf8");

    const first = runRefreshCli(project, auditRoot);
    assert.equal(first.status, 0, first.stderr);
    const bytes1 = readFileSync(path.join(project, "data", "report.json"));

    const secondRun = runRefreshCli(second.project, second.auditRoot);
    assert.equal(secondRun.status, 0, secondRun.stderr);
    const bytes2 = readFileSync(path.join(second.project, "data", "report.json"));
    assertSameBytes(bytes1, bytes2, "两个独立纯 M0a 临时目录的 refresh 输出必须逐字节一致（跨目录确定性）");

    const committed = readFileSync(path.join(pkgRoot, "data", "report.json"));
    const committedParsed = JSON.parse(committed.toString("utf8"));
    const committedIsM0aOnly = !Object.hasOwn(committedParsed, "m0b") && Array.isArray(committedParsed.experiments) && committedParsed.experiments.length === 0;
    if (!hasExtraReports(realAuditRoot) && committedIsM0aOnly) {
      assertSameBytes(bytes1, committed, "当前 ../audit 与已提交 data/ 均为纯 M0a 时，必须与已提交 data/report.json 逐字节一致");
    }

    const report = JSON.parse(bytes1.toString("utf8"));
    assert.equal(Object.hasOwn(report, "m0b"), false);
    assert.deepEqual(report.experiments, []);
    assert.deepEqual(report.phases.map((p) => p.status), ["done", "pending", "pending", "pending", "pending"]);
    for (const p of report.phases.slice(1)) assert.equal(Object.hasOwn(p, "evidenceStatus"), false);

    const built = buildSite({ root: project, warn: () => {} });
    const vOf = (name) => createHash("sha256").update(readFileSync(path.join(project, "data", "raw", name))).digest("hex").slice(0, 10);
    assert.deepEqual(built.rawPointers, ["data/raw/M0A-REPORT.md?v=" + vOf("M0A-REPORT.md"), "data/raw/m0a-results.json?v=" + vOf("m0a-results.json")]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(second.dir, { recursive: true, force: true });
  }
});

test("扩展报告 JSON 存在但损坏或顶层非对象（null/数组/数字）时非零退出并给出明确中文错误", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeReportFile(auditRoot, "reports/m0b/runtime-clash-royale.json", "{ broken json");
    const run = runRefreshCli(project, auditRoot);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /额外报告 JSON 不是合法 JSON：reports\/m0b\/runtime-clash-royale\.json/);

    for (const nonObj of ["null", "[1, 2]", "42", "\"text\""]) {
      writeReportFile(auditRoot, "reports/m0b/runtime-clash-royale.json", nonObj);
      const badTop = runRefreshCli(project, auditRoot);
      assert.notEqual(badTop.status, 0, "顶层非对象 JSON 必须非零退出：" + nonObj);
      assert.match(badTop.stderr, /额外报告 JSON 顶层必须是对象：reports\/m0b\/runtime-clash-royale\.json/);
      assert.equal(badTop.stderr.includes("TypeError"), false, "不应抛原生英文 TypeError：" + badTop.stderr);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildSite 校验新增 m0b / experiments / images raw 指针缺失或越界时报错", () => {
  const { dir, project, auditRoot } = makeLayout();
  try {
    writeFullExtraReports(auditRoot);
    const run = runRefreshCli(project, auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const reportPath = path.join(project, "data", "report.json");
    const original = readFileSync(reportPath, "utf8");

    const brokenM1 = JSON.parse(original);
    brokenM1.experiments.find((e) => e.id === "m1-batch-prototype").artifacts.push("data/raw/experiments/m1/missing.png?v=abc");
    writeFileSync(reportPath, JSON.stringify(brokenM1, null, 2) + "\n", "utf8");
    assert.throws(() => buildSite({ root: project, warn: () => {} }), /raw 指针指向不存在的文件/);

    const brokenM0b = JSON.parse(original);
    brokenM0b.m0b.raw.md = "data/raw/../secret.md?v=1";
    writeFileSync(reportPath, JSON.stringify(brokenM0b, null, 2) + "\n", "utf8");
    assert.throws(() => buildSite({ root: project, warn: () => {} }), /raw 指针必须是 data\/ 下的相对路径/);

    writeFileSync(reportPath, original, "utf8");
    assert.ok(buildSite({ root: project, warn: () => {} }).rawPointers.length > 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
