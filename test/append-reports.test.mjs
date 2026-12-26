import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../tools/lib/build.mjs";
import { hasExtraReports } from "../tools/lib/extra-reports.mjs";
import { buildReport } from "../tools/lib/report.mjs";
import { loadM0aSources } from "../tools/lib/refresh.mjs";
import { normalizeTextToLf } from "../tools/lib/util.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const realAuditRoot = path.resolve(pkgRoot, "..", "audit");

const NEW_EXPERIMENT_IDS = [
  "dom-p0-bridge-diff",
  "gl-counter-gate-verify",
  "lk2-prebake-sections",
  "state-patches-bake",
  "font-bake-metrics"
];

const OLD_EXPERIMENT_IDS = [
  "m0b-runtime-sampling",
  "m1-batch-prototype",
  "m1-mountir-prototype",
  "divergences-live-results",
  "m0b-four-blocks-baseline",
  "text-pixel-l1-gate",
  "remote-linux-chromium-verify",
  "ms1-six-gate-summary"
];

const NEW_SOURCE_JSON_RELS = [
  "reports/dom-p0/dom-p0-results.json",
  "reports/gl-gate/gl-gate-verify.json",
  "reports/lk2-prebake/lk2-prebake-results.json",
  "reports/state-patches/state-patches-results.json",
  "reports/font-bake/font-bake-results.json"
];

const EXPECTED_RAW_FILES = {
  "dom-p0-bridge-diff": ["DOM-P0-DIFF-REPORT.md", "dom-p0-results.json"],
  "gl-counter-gate-verify": ["GL-GATE-VERIFY-REPORT.md", "gl-gate-verify.json"],
  "lk2-prebake-sections": ["LK2-PREBAKE-REPORT.md", "lk2-prebake-results.json", "manifest.json"],
  "state-patches-bake": ["STATE-PATCHES-REPORT.md", "state-patches-results.json"],
  "font-bake-metrics": ["FONT-BAKE-REPORT.md", "font-bake-manifest.json", "font-bake-results.json"]
};

const RAW_DIR_BY_ID = {
  "dom-p0-bridge-diff": "dom-p0",
  "gl-counter-gate-verify": "gl-gate",
  "lk2-prebake-sections": "lk2-prebake",
  "state-patches-bake": "state-patches",
  "font-bake-metrics": "font-bake"
};

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lfBuffer = (input) => Buffer.from(normalizeTextToLf(input), "utf8");

function makeLayout() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-append-"));
  const project = path.join(dir, "audit-lab");
  const auditRoot = path.join(dir, "audit");
  cpSync(path.join(pkgRoot, "tools"), path.join(project, "tools"), { recursive: true });
  writeFileSync(path.join(project, "package.json"), "{\"name\":\"audit-lab\",\"private\":true,\"type\":\"module\"}\n", "utf8");
  mkdirSync(path.join(auditRoot, "reports", "m0a"), { recursive: true });
  for (const name of ["m0a-results.json", "M0A-REPORT.md"]) {
    cpSync(path.join(realAuditRoot, "reports", "m0a", name), path.join(auditRoot, "reports", "m0a", name));
  }
  cpSync(path.join(realAuditRoot, "typora-baseline.json"), path.join(auditRoot, "typora-baseline.json"));
  return { dir, project, auditRoot };
}

function runRefreshCli(project, auditRoot) {
  const childEnv = { ...process.env };
  delete childEnv.AUDIT_ROOT;
  return spawnSync(process.execPath, [path.join(project, "tools", "refresh.mjs"), "--audit-root", auditRoot], {
    cwd: project,
    encoding: "utf8",
    env: childEnv
  });
}

function writeSourceFile(auditRoot, rel, content) {
  const full = path.join(auditRoot, ...rel.split("/"));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function listFilesRecursive(baseDir) {
  if (!existsSync(baseDir)) return [];
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(baseDir);
  return out.sort();
}

function snapshotDataDir(project) {
  const dataDir = path.join(project, "data");
  return listFilesRecursive(dataDir).map((file) => ({
    rel: path.relative(dataDir, file).split(path.sep).join("/"),
    sha256: sha256(readFileSync(file))
  }));
}

function readJson(absPath) {
  return JSON.parse(normalizeTextToLf(readFileSync(absPath)).toString("utf8"));
}

test("真实完整 ../audit：新增 5 条可选实验全部收录、指标与源 JSON 一致、raw 指针有效且无机器路径/二进制", () => {
  for (const rel of NEW_SOURCE_JSON_RELS) {
    assert.ok(existsSync(path.join(realAuditRoot, ...rel.split("/"))), "真实源应存在：" + rel);
  }

  const project = makeLayout().project;
  const projectDir = path.dirname(project);
  try {
    const first = runRefreshCli(project, realAuditRoot);
    assert.equal(first.status, 0, first.stderr);
    const reportPath = path.join(project, "data", "report.json");
    const bytes1 = readFileSync(reportPath);
    const snap1 = snapshotDataDir(project);

    const second = runRefreshCli(project, realAuditRoot);
    assert.equal(second.status, 0, second.stderr);
    const bytes2 = readFileSync(reportPath);
    const snap2 = snapshotDataDir(project);
    assert.ok(bytes1.equals(bytes2), "连续两次 refresh 的 report.json 必须逐字节一致");
    assert.deepEqual(snap2, snap1, "连续两次 refresh 的 data/ 全部文件必须逐字节一致");
    assert.equal(bytes1.includes(13), false, "report.json 不得包含 CR");

    const report = JSON.parse(bytes1.toString("utf8"));
    assert.equal(report.schemaVersion, "audit-lab-1");
    assert.equal(report.experiments.length, 13, "完整 ../audit 下 experiments 应为 13 条");
    assert.deepEqual(report.experiments.map((e) => e.id), [...OLD_EXPERIMENT_IDS, ...NEW_EXPERIMENT_IDS]);

    const byId = Object.fromEntries(report.experiments.map((e) => [e.id, e]));
    const domP0Src = readJson(path.join(realAuditRoot, "reports", "dom-p0", "dom-p0-results.json"));
    const glSrc = readJson(path.join(realAuditRoot, "reports", "gl-gate", "gl-gate-verify.json"));
    const lk2Src = readJson(path.join(realAuditRoot, "reports", "lk2-prebake", "lk2-prebake-results.json"));
    const spSrc = readJson(path.join(realAuditRoot, "reports", "state-patches", "state-patches-results.json"));
    const fbSrc = readJson(path.join(realAuditRoot, "reports", "font-bake", "font-bake-results.json"));

    const domP0 = byId["dom-p0-bridge-diff"];
    assert.equal(domP0.status, "prototype-measured");
    assert.equal(domP0.metrics.totalCases, domP0Src.stats.totalCases);
    assert.equal(domP0.metrics.pureJsPass, domP0Src.stats.arms["pure-js-bridge-core"].pass);
    assert.equal(domP0.metrics.domAdapterPass, domP0Src.stats.arms["bridge-over-dom-adapter"].pass);
    assert.equal(domP0.metrics.pureJsPassPercent, domP0Src.stats.bridgeCoreP0PassRate);
    assert.equal(domP0.metrics.domAdapterPassPercent, domP0Src.stats.bridgeOverDomP0PassRate);
    assert.equal(domP0.metrics.selfCheckGatesPassed, domP0Src.selfCheck.gatesPassed);
    assert.equal(domP0.metrics.mismatchTotal, domP0Src.mismatchList.length);
    assert.equal(domP0.metrics.findingCount, domP0Src.findings.length);
    assert.equal(domP0.metrics.mission, domP0Src.mission);
    assert.ok(domP0.summary.includes(String(domP0Src.mission)) && domP0.summary.includes("落盘数字为"));
    assert.ok(domP0.caveats.some((c) => c.includes("源 JSON 落盘时的通过率") && c.includes("不能用后续代码修复去推断")));

    const gl = byId["gl-counter-gate-verify"];
    assert.equal(gl.status, "prototype-measured");
    assert.equal(gl.metrics.pass, glSrc.pass);
    assert.equal(gl.metrics.windowValid, glSrc.windowValid);
    assert.equal(gl.metrics.formalWindow, glSrc.formalWindow);
    assert.equal(gl.metrics.formalM1GlGateRunOnRealGames, glSrc.formalM1GlGateRunOnRealGames);
    const mockPassExpected = Object.values(glSrc.localMockSummary.sections).filter((s) => s && s.pass === true).length;
    assert.equal(gl.metrics.localMockSummary.sectionPassCount, mockPassExpected);
    assert.equal(gl.metrics.localMockSummary.sectionCount, Object.keys(glSrc.localMockSummary.sections).length);
    assert.ok(gl.caveats.some((c) => c.includes("不代表真游戏 M1 GL 四档硬门已通过") && c.includes(String(glSrc.formalM1GlGateRunOnRealGames))));

    const lk2 = byId["lk2-prebake-sections"];
    assert.equal(lk2.status, "prototype-measured");
    assert.equal(lk2.metrics.pass, lk2Src.pass);
    assert.equal(lk2.metrics.totals.templateCount, lk2Src.totals.templateCount);
    assert.equal(lk2.metrics.totals.nodeCount, lk2Src.totals.nodeCount);
    assert.equal(lk2.metrics.totals.air1PackageCount, lk2Src.totals.air1PackageCount);
    assert.equal(lk2.metrics.sections.SEC_LK2_TEMPLATES.sectionType, lk2Src.sectionsContract.SEC_LK2_TEMPLATES.sectionType);
    assert.equal(lk2.metrics.sections.SEC_LK2_FRAME_DIR.elementStride, lk2Src.sectionsContract.SEC_LK2_FRAME_DIR.elementStride);
    assert.ok(lk2.caveats.some((c) => c.includes("layout_kernel.wasm") && c.includes("只读")));

    const sp = byId["state-patches-bake"];
    assert.equal(sp.status, "prototype-measured");
    assert.equal(sp.metrics.totals.totalCombinations, spSrc.totals.totalCombinations);
    assert.equal(sp.metrics.totals.totalRandomSequences, spSrc.totals.totalRandomSequences);
    assert.equal(sp.metrics.totals.totalSequenceApplications, spSrc.totals.totalSequenceApplications);
    assert.equal(sp.metrics.skippedPropertyCount, spSrc.skippedPropertiesSummary.length);
    assert.equal(sp.metrics.skippedPropertiesSummary.length, spSrc.skippedPropertiesSummary.length);
    const mismatchesExpected = spSrc.fixtures.reduce((sum, f) => sum + (f.idempotency.mismatches || 0), 0);
    assert.equal(sp.metrics.idempotencyMismatchesTotal, mismatchesExpected);
    assert.equal(sp.metrics.invariants.patchStrideBytes, spSrc.invariants.patchEntryLayout.strideBytes);

    const fb = byId["font-bake-metrics"];
    assert.equal(fb.status, "prototype-measured");
    assert.equal(fb.metrics.recordCount, fbSrc.records.length);
    assert.equal(fb.metrics.summary.maxErrorAcrossAllRecordsPx, fbSrc.summary.maxErrorAcrossAllRecordsPx);
    assert.equal(fb.metrics.totals.fileCount, fbSrc.totals.fileCount);
    assert.equal(fb.metrics.totals.totalBytes, fbSrc.totals.totalBytes);
    assert.equal(fb.metrics.totals.overallPass, fbSrc.totals.overallPass);
    assert.ok(fb.caveats.some((c) => c.includes(".fbm1") && c.includes("未内嵌看板")));

    for (const id of NEW_EXPERIMENT_IDS) {
      const exp = byId[id];
      assert.equal(Object.hasOwn(exp, "phase"), false, id + " 不绑定单一阶段，不写 phase 字段");
      assert.ok(["prototype-measured", "pending"].includes(exp.status));
      assert.notEqual(exp.name, id);
      assert.match(exp.name, /[一-龥]/);
      const subdir = RAW_DIR_BY_ID[id];
      const expectedFiles = EXPECTED_RAW_FILES[id];
      assert.deepEqual(exp.artifacts.map((p) => p.split("?")[0].split("/").pop()).sort(), [...expectedFiles].sort(), id + " artifacts 文件名清单");
      assert.equal(exp.artifacts.length, exp.artifactSources.length);
      assert.equal(JSON.stringify(exp).includes(".air1?"), false, id + " 不得包含 .air1 链接");
      assert.equal(JSON.stringify(exp).includes(".fbm1?"), false, id + " 不得包含 .fbm1 链接");

      for (let i = 0; i < exp.artifacts.length; i += 1) {
        const pointer = exp.artifacts[i];
        assert.match(pointer, new RegExp("^data/raw/experiments/" + subdir + "/[^/?]+\\?v=[0-9a-f]{10}$"));
        const [relPath, query] = pointer.split("?");
        const rawAbs = path.join(project, ...relPath.split("/"));
        assert.ok(existsSync(rawAbs), "raw 副本存在：" + relPath);
        const rawBytes = readFileSync(rawAbs);
        assert.equal(rawBytes.includes(13), false, relPath + " 文本副本必须为 LF");
        const fullSha = sha256(rawBytes);
        assert.equal(query, "v=" + fullSha.slice(0, 10));
        assert.equal(exp.artifactSources[i].raw, pointer);
        assert.equal(exp.artifactSources[i].sha256, fullSha);
        assert.match(exp.artifactSources[i].sourceRel, /^\.\.\/audit\/reports\//);
        const srcAbs = path.join(realAuditRoot, ...exp.artifactSources[i].sourceRel.replace("../audit/", "").split("/"));
        assert.ok(rawBytes.equals(lfBuffer(readFileSync(srcAbs))), "raw 必须与源文件 LF 规范化后原样一致：" + relPath);
      }

      const rawSubAbs = path.join(project, "data", "raw", "experiments", subdir);
      assert.deepEqual(readdirSync(rawSubAbs).sort(), [...expectedFiles].sort(), id + " data/raw 子目录不得多出二进制或其他文件");
      assert.equal(JSON.stringify(exp).includes("Projects2027"), false, id + " 不得泄露本机目录");
    }

    const m0b = report.phases.find((p) => p.id === "M0b");
    const m1 = report.phases.find((p) => p.id === "M1");
    assert.equal(m0b.status, "pending");
    assert.equal(m0b.evidenceStatus, "measured");
    assert.deepEqual(m0b.experimentIds, ["m0b-runtime-sampling", "m0b-four-blocks-baseline"]);
    assert.equal(m1.status, "pending");
    assert.equal(m1.evidenceStatus, "measured", "新增 5 条不写 phase，不得把 M1 evidenceStatus 从 measured 改为 partial");
    assert.deepEqual(m1.experimentIds, [
      "m1-batch-prototype",
      "m1-mountir-prototype",
      "text-pixel-l1-gate",
      "remote-linux-chromium-verify",
      "ms1-six-gate-summary"
    ]);

    const built = buildSite({ root: project, warn: () => {} });
    for (const pointer of built.rawPointers) {
      assert.ok(existsSync(path.join(project, "site", ...pointer.split("?")[0].split("/"))), "site raw 存在：" + pointer);
    }
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
});

test("向后兼容：纯 M0a 与 M0a-only 字节完全一致；缺新增 5 目录时原 8 条不追加且 M1 measured 不变；空目录也不触发追加", () => {
  const layoutA = makeLayout();
  const layoutB = makeLayout();
  try {
    const pureA1 = runRefreshCli(layoutA.project, layoutA.auditRoot);
    assert.equal(pureA1.status, 0, pureA1.stderr);
    const pureBytes1 = readFileSync(path.join(layoutA.project, "data", "report.json"));
    const pureA2 = runRefreshCli(layoutA.project, layoutA.auditRoot);
    assert.equal(pureA2.status, 0, pureA2.stderr);
    assert.ok(pureBytes1.equals(readFileSync(path.join(layoutA.project, "data", "report.json"))), "纯 M0a 连续两次 refresh 字节一致");

    const pureB = runRefreshCli(layoutB.project, layoutB.auditRoot);
    assert.equal(pureB.status, 0, pureB.stderr);
    assert.ok(pureBytes1.equals(readFileSync(path.join(layoutB.project, "data", "report.json"))), "纯 M0a 跨目录字节一致");

    const m0aSources = loadM0aSources(layoutA.auditRoot);
    const m0aOnlyBaseline = buildReport({
      results: m0aSources.results,
      jsonBytes: m0aSources.jsonBytes,
      mdBytes: m0aSources.mdBytes,
      typoraBaselineCommit: m0aSources.typoraBaselineCommit,
      auditCommit: null
    });
    const expectedBaselineBytes = Buffer.from(JSON.stringify(m0aOnlyBaseline, null, 2) + "\n", "utf8");
    assert.ok(pureBytes1.equals(expectedBaselineBytes), "无任何额外报告时 report.json 必须与纯 buildReport(M0a-only) 输出逐字节一致");
    assert.equal(hasExtraReports(layoutA.auditRoot), false);
    const pureReport = JSON.parse(pureBytes1.toString("utf8"));
    assert.deepEqual(pureReport.experiments, []);
    assert.equal(Object.hasOwn(pureReport, "m0b"), false);
    assert.deepEqual(pureReport.phases.map((p) => p.status), ["done", "pending", "pending", "pending", "pending"]);
    assert.deepEqual(readdirSync(path.join(layoutA.project, "data", "raw")).sort(), ["M0A-REPORT.md", "m0a-results.json"]);

    for (const rel of [
      "reports/dom-p0",
      "reports/gl-gate",
      "reports/lk2-prebake/bin",
      "reports/state-patches/air1",
      "reports/font-bake"
    ]) {
      mkdirSync(path.join(layoutA.auditRoot, ...rel.split("/")), { recursive: true });
    }
    writeSourceFile(layoutA.auditRoot, "reports/font-bake/dejavu-sans-12px.fbm1", Buffer.from([0x00, 0x0d, 0x0a, 0xff]));
    writeSourceFile(layoutA.auditRoot, "reports/lk2-prebake/bin/x.air1", Buffer.from([0x41, 0x49, 0x52, 0x31]));
    const emptyDirsRun = runRefreshCli(layoutA.project, layoutA.auditRoot);
    assert.equal(emptyDirsRun.status, 0, emptyDirsRun.stderr);
    assert.ok(pureBytes1.equals(readFileSync(path.join(layoutA.project, "data", "report.json"))), "只有空目录或孤立 .fbm1/.air1 而无源 JSON 时仍保持纯 M0a 字节不变");
  } finally {
    rmSync(layoutA.dir, { recursive: true, force: true });
    rmSync(layoutB.dir, { recursive: true, force: true });
  }
});

test("向后兼容：原 8 条源存在而新增 5 目录缺失时保持 8 条；部分新增源存在时只追加对应项且不动 M0b/M1 experimentIds", () => {
  const layout = makeLayout();
  try {
    const copyRel = (rel) => {
      const src = path.join(realAuditRoot, ...rel.split("/"));
      if (existsSync(src)) {
        mkdirSync(path.dirname(path.join(layout.auditRoot, ...rel.split("/"))), { recursive: true });
        cpSync(src, path.join(layout.auditRoot, ...rel.split("/")), { recursive: true });
      }
    };
    for (const rel of [
      "reports/m0b/runtime-clash-royale.json",
      "reports/m0b/runtime-boxhead.json",
      "reports/m0b/M0B-RUNTIME-REPORT.md",
      "reports/m1/batch-prototype.json",
      "reports/m1/BATCH-PROTOTYPE-REPORT.md",
      "reports/mountir/mountir-results.json",
      "reports/mountir/MOUNTIR-REPORT.md",
      "reports/divergences/results.json",
      "reports/baseline/c8b2f04-four-blocks.json",
      "reports/text-pixel-gate/text-pixel-gate-results.json",
      "reports/text-pixel-gate/TEXT-PIXEL-GATE-REPORT.md",
      "reports/remote-verify/linux-chromium-results.json",
      "reports/remote-verify/REMOTE-VERIFY-REPORT.md",
      "reports/ms1/ms1-audit-results.json",
      "reports/ms1/MS1-AUDIT-REPORT.md"
    ]) copyRel(rel);

    const run8 = runRefreshCli(layout.project, layout.auditRoot);
    assert.equal(run8.status, 0, run8.stderr);
    const bytes8 = readFileSync(path.join(layout.project, "data", "report.json"));
    const report8 = JSON.parse(bytes8.toString("utf8"));
    assert.deepEqual(report8.experiments.map((e) => e.id), OLD_EXPERIMENT_IDS);
    for (const id of NEW_EXPERIMENT_IDS) {
      assert.equal(report8.experiments.some((e) => e.id === id), false, "缺失源 JSON 时不得追加 " + id);
    }
    assert.equal(report8.phases.find((p) => p.id === "M1").evidenceStatus, "measured");
    assert.equal(report8.phases.find((p) => p.id === "M0b").evidenceStatus, "measured");

    copyRel("reports/dom-p0/dom-p0-results.json");
    copyRel("reports/gl-gate/gl-gate-verify.json");
    const run10 = runRefreshCli(layout.project, layout.auditRoot);
    assert.equal(run10.status, 0, run10.stderr);
    const report10 = JSON.parse(readFileSync(path.join(layout.project, "data", "report.json"), "utf8"));
    assert.deepEqual(report10.experiments.map((e) => e.id), [...OLD_EXPERIMENT_IDS, "dom-p0-bridge-diff", "gl-counter-gate-verify"]);
    assert.equal(report10.experiments.length, 10);
    assert.deepEqual(report10.phases.find((p) => p.id === "M1").experimentIds, report8.phases.find((p) => p.id === "M1").experimentIds);
    assert.equal(report10.phases.find((p) => p.id === "M1").evidenceStatus, "measured");
  } finally {
    rmSync(layout.dir, { recursive: true, force: true });
  }
});

test("非法 JSON 源：5 个新增源各自损坏 JSON 或顶层非对象时抛明确中文错误并非零退出", () => {
  const layout = makeLayout();
  try {
    for (const rel of NEW_SOURCE_JSON_RELS) {
      writeSourceFile(layout.auditRoot, rel, "{ broken json");
      const badSyntax = runRefreshCli(layout.project, layout.auditRoot);
      assert.notEqual(badSyntax.status, 0, rel + " 损坏 JSON 必须非零退出");
      assert.match(badSyntax.stderr, new RegExp("额外报告 JSON 不是合法 JSON：" + rel.replace(/\./g, "\\.")));
      assert.equal(badSyntax.stderr.includes("TypeError"), false, badSyntax.stderr);

      for (const nonObj of ["null", "[1, 2]", "42", "\"text\""]) {
        writeSourceFile(layout.auditRoot, rel, nonObj);
        const badTop = runRefreshCli(layout.project, layout.auditRoot);
        assert.notEqual(badTop.status, 0, rel + " 顶层非对象必须非零退出：" + nonObj);
        assert.match(badTop.stderr, new RegExp("额外报告 JSON 顶层必须是对象：" + rel.replace(/\./g, "\\.")));
        assert.equal(badTop.stderr.includes("TypeError"), false, badTop.stderr);
      }

      rmSync(path.join(layout.auditRoot, ...rel.split("/")), { force: true });
      const afterRemove = runRefreshCli(layout.project, layout.auditRoot);
      assert.equal(afterRemove.status, 0, rel + " 删除后应恢复纯 M0a 正常退出：" + afterRemove.stderr);
    }
  } finally {
    rmSync(layout.dir, { recursive: true, force: true });
  }
});
