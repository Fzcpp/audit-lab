import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveAuditRoot } from "../tools/lib/refresh.mjs";
import { hasExtraReports } from "../tools/lib/extra-reports.mjs";
import { normalizeTextToLf } from "../tools/lib/util.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const realAuditRoot = path.resolve(pkgRoot, "..", "audit");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const lfBytes = (data) => Buffer.from(normalizeTextToLf(data), "utf8");
const assertSameBytes = (actual, expected, message) => {
  const a = Buffer.isBuffer(actual) ? actual : Buffer.from(actual);
  const b = Buffer.isBuffer(expected) ? expected : Buffer.from(expected);
  assert.ok(
    a.equals(b),
    message + "（bytesA=" + a.length + " shaA=" + sha256(a).slice(0, 12) + " bytesB=" + b.length + " shaB=" + sha256(b).slice(0, 12) + "）"
  );
};
const isM0aOnlyReport = (bytes) => {
  const parsed = JSON.parse(Buffer.from(bytes).toString("utf8"));
  return !Object.hasOwn(parsed, "m0b") && Array.isArray(parsed.experiments) && parsed.experiments.length === 0;
};
function makeTempProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-refresh-"));
  cpSync(path.join(pkgRoot, "tools"), path.join(dir, "tools"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), "{\"name\":\"audit-lab\",\"private\":true,\"type\":\"module\"}\n");
  return dir;
}

function runRefresh(projectRoot, args = [], env = {}) {
  const childEnv = { ...process.env, ...env };
  if (!("AUDIT_ROOT" in env)) delete childEnv.AUDIT_ROOT;
  return spawnSync(process.execPath, [path.join(projectRoot, "tools", "refresh.mjs"), ...args], {
    cwd: projectRoot,
    encoding: "utf8",
    env: childEnv
  });
}

function writeRealAudit(destAuditRoot) {
  mkdirSync(path.join(destAuditRoot, "reports", "m0a"), { recursive: true });
  for (const name of ["m0a-results.json", "M0A-REPORT.md"]) {
    cpSync(path.join(realAuditRoot, "reports", "m0a", name), path.join(destAuditRoot, "reports", "m0a", name));
  }
  cpSync(path.join(realAuditRoot, "typora-baseline.json"), path.join(destAuditRoot, "typora-baseline.json"));
}

function makeFakeAudit(projectRoot, { json, md = "# M0A-REPORT\n", baseline = { commit: "c8b2f0486828f30492b4a9345bcd1f486a4a868e" } } = {}) {
  const auditRoot = path.join(projectRoot, "audit");
  const reportDir = path.join(auditRoot, "reports", "m0a");
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(path.join(reportDir, "m0a-results.json"), typeof json === "string" ? json : JSON.stringify(json));
  writeFileSync(path.join(reportDir, "M0A-REPORT.md"), md);
  writeFileSync(path.join(auditRoot, "typora-baseline.json"), JSON.stringify(baseline));
  return auditRoot;
}

test("parseCliArgs / resolveAuditRoot：CLI > 环境变量 > 默认 ../audit", () => {
  const base = path.resolve(pkgRoot, "..");
  assert.equal(resolveAuditRoot({ packageRoot: pkgRoot }), path.join(base, "audit"));
  assert.equal(resolveAuditRoot({ packageRoot: pkgRoot, envValue: "/tmp/env-audit" }), path.resolve("/tmp/env-audit"));
  assert.equal(
    resolveAuditRoot({ packageRoot: pkgRoot, cliValue: "/tmp/cli-audit", envValue: "/tmp/env-audit" }),
    path.resolve("/tmp/cli-audit")
  );
});

test("真实 ../audit：连续两次 refresh 输出字节一致，关键字段与 raw 指针齐全", () => {
  const project = makeTempProject();
  try {
    assert.ok(existsSync(path.join(realAuditRoot, "reports", "m0a", "m0a-results.json")), "缺少 ../audit/reports/m0a/m0a-results.json");
    mkdirSync(path.join(project, "data", "raw"), { recursive: true });
    writeFileSync(path.join(project, "data", "raw", "stale.txt"), "should be removed\n");

    const first = runRefresh(project, ["--audit-root", realAuditRoot]);
    assert.equal(first.status, 0, first.stderr);
    const reportPath = path.join(project, "data", "report.json");
    const bytes1 = readFileSync(reportPath);
    const rawJson = readFileSync(path.join(project, "data", "raw", "m0a-results.json"));
    const rawMd = readFileSync(path.join(project, "data", "raw", "M0A-REPORT.md"));
    assert.equal(existsSync(path.join(project, "data", "raw", "stale.txt")), false, "refresh 应清空重建 data/");

    const second = runRefresh(project, ["--audit-root=" + realAuditRoot]);
    assert.equal(second.status, 0, second.stderr);
    const bytes2 = readFileSync(reportPath);
    assertSameBytes(bytes2, bytes1, "连续两次 refresh 的 report.json 必须逐字节一致");

    assert.equal(rawJson.toString("utf8").includes("\r"), false, "data/raw/m0a-results.json 必须为 LF，不含 CR");
    assert.equal(rawMd.toString("utf8").includes("\r"), false, "data/raw/M0A-REPORT.md 必须为 LF，不含 CR");
    assert.equal(bytes1.toString("utf8").includes("\r"), false, "data/report.json 必须为 LF，不含 CR");

    const sourceJson = lfBytes(readFileSync(path.join(realAuditRoot, "reports", "m0a", "m0a-results.json")));
    const sourceMd = lfBytes(readFileSync(path.join(realAuditRoot, "reports", "m0a", "M0A-REPORT.md")));
    assertSameBytes(rawJson, sourceJson, "raw JSON 必须是源文件按 LF 规范化后的原样副本");
    assertSameBytes(rawMd, sourceMd, "raw MD 必须是源文件按 LF 规范化后的原样副本");

    const report = JSON.parse(bytes1.toString("utf8"));
    assert.equal(report.schemaVersion, "audit-lab-1");
    assert.match(report.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(report.generatedAt, report.source.m0aGeneratedAt);
    assert.equal(report.m0a.games.length, 4);
    assert.deepEqual(report.m0a.games.map((game) => game.id), ["clash-royale", "boxhead", "brick-breaker", "sheep-sheep"]);
    assert.deepEqual(report.m0a.cutoffs, [10, 20, 50]);
    assert.deepEqual(report.m0a.weightSchemes, ["estimated", "occurrence", "lowerBound"]);
    assert.deepEqual(report.m0a.keyNames, ["templateSourceId", "componentShapeKey", "tagShapeKey"]);

    assert.equal(report.m0a.overall.innerHtmlTotals.innerHtmlAssignmentCount, 47);
    assert.equal(report.m0a.overall.innerHtmlTotals.htmlFragmentCount, 45);
    assert.equal(report.m0a.overall.coverageByKey.templateSourceId.estimated.groupCount, 45);
    assert.equal(report.m0a.overall.m0aConclusion.verdictCode, "continue-component-ir");
    assert.ok(report.m0a.overall.m0aConclusion.verdict.includes("M0b"));

    for (const game of report.m0a.games) {
      assert.ok(game.gitCommit && /^[0-9a-f]{40}$/.test(game.gitCommit), game.id + " gitCommit");
      assert.equal(game.m0aConclusion.verdictCode, "continue-component-ir", game.id + " verdict");
      assert.ok(game.topTemplates.length > 0, game.id + " topTemplates 非空");
      assert.ok(game.topTemplatesTotalAvailable >= game.topTemplates.length);
      assert.ok(Array.isArray(game.componentShapes) && game.componentShapes.length > 0);
      assert.ok(Array.isArray(game.childTemplates));
      assert.ok(Array.isArray(game.cssSources) && game.cssSources.length > 0);
      assert.ok(Array.isArray(game.manifestNotes));
      assert.equal(typeof game.coverageByKey.templateSourceId.estimated.coverage["50"], "number");
      for (const field of [
        "id", "gitCommit", "sourceTreeDirty", "entry", "primaryBuildEntry", "htmlFilesRead", "cssFiles",
        "candidateFilesCount", "contextStats", "innerHtmlStats", "loopBoundSummary", "coverageCutoffs",
        "coverageByKey", "m0aConclusion", "topListLimit", "topTemplatesTotalAvailable", "topTemplates",
        "componentShapes", "childTemplates", "cssSummary", "cssSources", "manifestNotes"
      ]) {
        assert.ok(Object.hasOwn(game, field), game.id + " 缺少字段 " + field);
      }
    }

    const jsonSha = sha256(rawJson);
    const mdSha = sha256(rawMd);
    assert.equal(jsonSha, sha256(sourceJson), "sourceResultSha256 必须是 LF 规范化源 JSON 的 sha256");
    assert.equal(mdSha, sha256(sourceMd), "sourceReportMdSha256 必须是 LF 规范化源 MD 的 sha256");
    assert.equal(report.source.m0aSchema, "m0a-static-1");
    assert.match(report.source.m0aGeneratedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(report.source.m0aGeneratedAt, report.generatedAt);
    assert.equal(report.source.sourceReportRel, "../audit/reports/m0a/m0a-results.json");
    assert.equal(report.source.sourceResultSha256, jsonSha);
    assert.equal(report.source.sourceReportMdSha256, mdSha);
    assert.equal(report.source.typoraBaselineCommit, "c8b2f0486828f30492b4a9345bcd1f486a4a868e");
    assert.ok(report.source.auditCommit === null || /^[0-9a-f]{40}$/.test(report.source.auditCommit));

    assert.equal(report.m0a.raw.json, "data/raw/m0a-results.json?v=" + jsonSha.slice(0, 10));
    assert.equal(report.m0a.raw.md, "data/raw/M0A-REPORT.md?v=" + mdSha.slice(0, 10));
    for (const pointer of Object.values(report.m0a.raw)) {
      assert.ok(existsSync(path.join(project, pointer.split("?")[0])), "raw 指针目标存在：" + pointer);
    }

    assert.deepEqual(report.phases.map((phase) => phase.id), ["M0a", "M0b", "M1", "M2", "M3"]);
    assert.equal(report.phases[0].status, "done");
    assert.equal(report.phases[0].metrics.games, 4);
    assert.equal(report.phases[0].metrics.templateSourceIdGroups, 45);
    assert.equal(report.phases[0].metrics.innerHtmlAssignmentCount, 47);
    for (const phase of report.phases.slice(1)) {
      assert.ok(phase.status === "done" || phase.status === "pending", "phases[].status 取值集合保持不变");
      assert.ok(phase.gateTarget.length > 0);
    }

    const hasExtras = hasExtraReports(realAuditRoot);
    if (!hasExtras) {
      assert.deepEqual(report.experiments, []);
      assert.equal(Object.hasOwn(report, "m0b"), false);
    } else {
      assert.ok(Array.isArray(report.experiments));
    }

    const text = bytes1.toString("utf8");
    assert.equal(/(?:^|[^A-Za-z])[A-Za-z]:[\\/]/.test(text), false, "report.json 不得含机器绝对路径");
    assert.equal(text.includes("Projects2027"), false);
    assert.equal(text.includes(realAuditRoot), false);

    const committedPath = path.join(pkgRoot, "data", "report.json");
    const committed = readFileSync(committedPath);
    assert.equal(committed.toString("utf8").includes("\r"), false, "已提交 data/report.json 必须为 LF，不含 CR");

    const committedHasExtras = !isM0aOnlyReport(committed);
    const cleanProject = makeTempProject();
    try {
      const cleanAuditRoot = path.join(cleanProject, "clean-audit");
      writeRealAudit(cleanAuditRoot);
      const cleanRun = runRefresh(cleanProject, ["--audit-root", cleanAuditRoot]);
      assert.equal(cleanRun.status, 0, cleanRun.stderr);
      const cleanBytes = readFileSync(path.join(cleanProject, "data", "report.json"));
      if (!committedHasExtras) {
        assertSameBytes(cleanBytes, committed, "仓库 data/ 为纯 M0a 时，纯 M0a 输入必须与已提交 data/report.json 字节完全一致（向后兼容）");
      }
      if (!hasExtras) {
        assertSameBytes(bytes1, cleanBytes, "当前 ../audit 无额外报告时必须与纯 M0a 基准输出一致");
        if (!committedHasExtras) {
          assertSameBytes(bytes1, committed, "当前 ../audit 无额外报告且仓库 data/ 为 M0a-only 时，应与 committed 字节一致");
        }
      }
    } finally {
      rmSync(cleanProject, { recursive: true, force: true });
    }

    const committedRawJson = readFileSync(path.join(pkgRoot, "data", "raw", "m0a-results.json"));
    const committedRawMd = readFileSync(path.join(pkgRoot, "data", "raw", "M0A-REPORT.md"));
    assert.equal(committedRawJson.toString("utf8").includes("\r"), false, "已提交 data/raw/m0a-results.json 必须为 LF，不含 CR");
    assert.equal(committedRawMd.toString("utf8").includes("\r"), false, "已提交 data/raw/M0A-REPORT.md 必须为 LF，不含 CR");
    assertSameBytes(rawJson, committedRawJson, "临时刷新产物应与已提交 data/raw/m0a-results.json 一致");
    assertSameBytes(rawMd, committedRawMd, "临时刷新产物应与已提交 data/raw/M0A-REPORT.md 一致");
    assert.equal(sha256(committedRawJson), report.source.sourceResultSha256, "report.sourceResultSha256 应等于已提交 raw JSON 文件字节 sha256");
    assert.equal(sha256(committedRawMd), report.source.sourceReportMdSha256, "report.sourceReportMdSha256 应等于已提交 raw MD 文件字节 sha256");
    assert.equal(report.m0a.raw.json, "data/raw/m0a-results.json?v=" + sha256(committedRawJson).slice(0, 10));
    assert.equal(report.m0a.raw.md, "data/raw/M0A-REPORT.md?v=" + sha256(committedRawMd).slice(0, 10));
    assert.equal(report.m0a.raw.json, "data/raw/m0a-results.json?v=" + jsonSha.slice(0, 10));
    assert.equal(report.m0a.raw.md, "data/raw/M0A-REPORT.md?v=" + mdSha.slice(0, 10));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("--help 打印用法；未知参数与缺失参数值明确报错", () => {
  const project = makeTempProject();
  try {
    const help = runRefresh(project, ["--help"]);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /--audit-root/);
    assert.match(help.stdout, /AUDIT_ROOT/);
    assert.match(help.stdout, /data\/report\.json/);

    const unknown = runRefresh(project, ["--nope"]);
    assert.notEqual(unknown.status, 0);
    assert.match(unknown.stderr, /未知参数/);

    const missingValue = runRefresh(project, ["--audit-root"]);
    assert.notEqual(missingValue.status, 0);
    assert.match(missingValue.stderr, /--audit-root 缺少目录参数/);

    const emptyValue = runRefresh(project, ["--audit-root="]);
    assert.notEqual(emptyValue.status, 0);
    assert.match(emptyValue.stderr, /--audit-root 缺少目录参数/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("缺报告 / 损坏 JSON / schema 不符 / 游戏数不符 / 缺基线时清晰报错", () => {
  const project = makeTempProject();
  try {
    const missing = runRefresh(project);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /找不到 m0a 审计结果/);
    assert.match(missing.stderr, /--audit-root/);
    assert.match(missing.stderr, /AUDIT_ROOT/);

    makeFakeAudit(project, { json: "{ not valid json" });
    const broken = runRefresh(project, ["--audit-root", path.join(project, "audit")]);
    assert.notEqual(broken.status, 0);
    assert.match(broken.stderr, /不是合法 JSON/);

    makeFakeAudit(project, { json: { schemaVersion: "wrong-schema", games: [] } });
    const wrongSchema = runRefresh(project, ["--audit-root", path.join(project, "audit")]);
    assert.notEqual(wrongSchema.status, 0);
    assert.match(wrongSchema.stderr, /m0a-results\.json 校验失败/);
    assert.match(wrongSchema.stderr, /schemaVersion/);

    const realResults = JSON.parse(readFileSync(path.join(realAuditRoot, "reports", "m0a", "m0a-results.json"), "utf8"));
    const threeGames = { ...realResults, games: realResults.games.slice(0, 3) };
    makeFakeAudit(project, { json: threeGames });
    const wrongCount = runRefresh(project, ["--audit-root", path.join(project, "audit")]);
    assert.notEqual(wrongCount.status, 0);
    assert.match(wrongCount.stderr, /校验失败：games 必须为 4 款/);

    const auditRoot = makeFakeAudit(project, { json: realResults });
    rmSync(path.join(auditRoot, "typora-baseline.json"));
    const missingBaseline = runRefresh(project, ["--audit-root", auditRoot]);
    assert.notEqual(missingBaseline.status, 0);
    assert.match(missingBaseline.stderr, /找不到 typora 基线清单/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("默认 ../audit、环境变量 AUDIT_ROOT 与 --audit-root 优先级", () => {
  const layout = mkdtempSync(path.join(os.tmpdir(), "audit-lab-layout-"));
  const project = path.join(layout, "audit-lab");
  try {
    mkdirSync(project, { recursive: true });
    cpSync(path.join(pkgRoot, "tools"), path.join(project, "tools"), { recursive: true });
    writeFileSync(path.join(project, "package.json"), "{\"name\":\"audit-lab\"}\n");
    writeRealAudit(path.join(layout, "audit"));

    const byDefault = runRefresh(project);
    assert.equal(byDefault.status, 0, byDefault.stderr);
    const defaultBytes = readFileSync(path.join(project, "data", "report.json"));
    assert.equal(defaultBytes.toString("utf8").includes("\r"), false, "data/report.json 必须为 LF");

    const cleanProject = path.join(layout, "clean-lab");
    mkdirSync(path.join(cleanProject, "tools"), { recursive: true });
    cpSync(path.join(pkgRoot, "tools"), path.join(cleanProject, "tools"), { recursive: true });
    writeFileSync(path.join(cleanProject, "package.json"), "{\"name\":\"audit-lab\"}\n");
    const cleanAudit = path.join(layout, "clean-audit-ref");
    writeRealAudit(cleanAudit);
    const cleanRef = runRefresh(cleanProject, ["--audit-root", cleanAudit]);
    assert.equal(cleanRef.status, 0, cleanRef.stderr);
    const cleanRefBytes = readFileSync(path.join(cleanProject, "data", "report.json"));
    assertSameBytes(defaultBytes, cleanRefBytes, "默认 ../audit（纯 M0a 临时目录）应与独立纯 M0a 临时目录基准字节一致");

    const committedBytes = readFileSync(path.join(pkgRoot, "data", "report.json"));
    if (!hasExtraReports(realAuditRoot) && isM0aOnlyReport(committedBytes)) {
      assertSameBytes(defaultBytes, committedBytes, "当前 ../audit 与 committed 均为纯 M0a 时，默认纯 M0a 输出应与 committed data/report.json 一致");
    }

    const viaEnv = runRefresh(project, [], { AUDIT_ROOT: realAuditRoot });
    assert.equal(viaEnv.status, 0, viaEnv.stderr);
    const envBytes = readFileSync(path.join(project, "data", "report.json"));
    if (!hasExtraReports(realAuditRoot)) {
      assertSameBytes(envBytes, defaultBytes, "AUDIT_ROOT 指向纯 M0a ../audit 应与默认纯 M0a 输出一致");
    }

    const viaCli = runRefresh(project, ["--audit-root", realAuditRoot], { AUDIT_ROOT: path.join(layout, "missing-env-audit") });
    assert.equal(viaCli.status, 0, viaCli.stderr);
    assertSameBytes(readFileSync(path.join(project, "data", "report.json")), envBytes, "--audit-root 应优先于 AUDIT_ROOT，且指向同一 auditRoot 时字节一致");

    const otherAudit = path.join(layout, "other-audit");
    writeRealAudit(otherAudit);
    mkdirSync(path.join(otherAudit, "reports", "m0b"), { recursive: true });
    writeFileSync(path.join(otherAudit, "reports", "m0b", "M0B-RUNTIME-REPORT.md"), "# m0b marker\n");
    const viaEnvOnly = runRefresh(project, [], { AUDIT_ROOT: otherAudit });
    assert.equal(viaEnvOnly.status, 0, viaEnvOnly.stderr);
    assert.ok(Array.isArray(JSON.parse(readFileSync(path.join(project, "data", "report.json"), "utf8")).experiments), "AUDIT_ROOT 应优先于默认 ../audit");

    const badEnv = runRefresh(project, [], { AUDIT_ROOT: path.join(layout, "missing-env-audit") });
    assert.notEqual(badEnv.status, 0);
    assert.match(badEnv.stderr, /找不到 m0a 审计结果/);
  } finally {
    rmSync(layout, { recursive: true, force: true });
  }
});

test("latestReportDate 取各源报告最大日期且同源重复刷新字节一致", async () => {
  const { computeLatestReportDate } = await import("../tools/lib/refresh.mjs");
  const map = new Map([
    ["experiments/a.json", Buffer.from(JSON.stringify({ startedAt: "2026-12-26T01:02:03.000Z" }))],
    ["experiments/b.json", Buffer.from(JSON.stringify({ generatedAt: "2026-12-25" }))],
    ["notes/skip.md", Buffer.from("# not json\n")]
  ]);
  assert.equal(computeLatestReportDate({ generatedAt: "2026-12-26" }, { rawFiles: map }), "2026-12-26");
  assert.equal(computeLatestReportDate({ generatedAt: "2026-12-24" }, { rawFiles: map }), "2026-12-26");
  assert.equal(computeLatestReportDate({ generatedAt: "2026-12-24" }, { rawFiles: new Map() }), null);
  const committed = JSON.parse(readFileSync(path.join(pkgRoot, "data", "report.json"), "utf8"));
  assert.match(committed.latestReportDate || committed.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(committed.latestReportDate >= committed.generatedAt, true);
});
