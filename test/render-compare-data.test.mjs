import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../tools/lib/build.mjs";
import { normalizeTextToLf } from "../tools/lib/util.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const realAuditRoot = path.resolve(pkgRoot, "..", "audit");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lfBuffer = (input) => Buffer.from(normalizeTextToLf(input), "utf8");
const TONES = new Set(["good", "warn", "bad", "neutral"]);
const VIEW_KEYS = new Set(["reference", "candidate", "diff"]);

function makeLayout() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-render-"));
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

function runRefreshCli(project, auditRoot, extraArgs = [], extraEnv = {}) {
  const childEnv = { ...process.env, ...extraEnv };
  if (!("AUDIT_ROOT" in extraEnv)) delete childEnv.AUDIT_ROOT;
  if (!("SWITCH_LAB_ROOT" in extraEnv)) delete childEnv.SWITCH_LAB_ROOT;
  return spawnSync(process.execPath, [path.join(project, "tools", "refresh.mjs"), "--audit-root", auditRoot, ...extraArgs], {
    cwd: project,
    encoding: "utf8",
    env: childEnv
  });
}

function findSwitchLabRoot() {
  const envRoot = process.env.SWITCH_LAB_ROOT;
  if (envRoot && existsSync(path.join(envRoot, "data", "report.json"))) return envRoot;
  const candidates = [
    path.resolve(pkgRoot, "..", "games", "switch-lab"),
    path.resolve(pkgRoot, "..", "switch-lab")
  ];
  for (const c of candidates) {
    if (existsSync(path.join(c, "data", "report.json"))) return c;
  }
  return null;
}

function copyRel(auditRoot, rel) {
  const src = path.join(realAuditRoot, ...rel.split("/"));
  if (!existsSync(src)) return false;
  const dest = path.join(auditRoot, ...rel.split("/"));
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  return true;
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

function assertNoMachinePaths(value, label) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  assert.equal(/(?:^|[^A-Za-z0-9_])[A-Za-z]:[\\/]/.test(text), false, label + " 不得含盘符路径（URL 冒号不算）");
  for (const bad of ["/usr/", "/home/", "/tmp/", "/opt/"]) {
    assert.equal(text.includes(bad), false, label + " 不得含机器绝对路径前缀 " + bad);
  }
  assert.equal(text.includes("Projects2027"), false, label + " 不得泄露本机目录");
}

function assertRenderingComparisonShape(rc, projectRoot) {
  assert.ok(rc && typeof rc === "object", "renderingComparison 应存在");
  assert.equal(rc.title, "渲染比对");
  assert.ok(Array.isArray(rc.groups) && rc.groups.length > 0);
  assert.ok(Array.isArray(rc.cases) && rc.cases.length > 0);
  assert.equal(rc.summary.groupCount, rc.groups.length);
  assert.equal(rc.summary.total, rc.cases.length);
  assert.equal(rc.summary.pass + rc.summary.fail + rc.summary.unmarked, rc.summary.total, "pass+fail+unmarked===total");
  const counted = { pass: 0, fail: 0, unmarked: 0 };
  for (const c of rc.cases) {
    if (c.pass === true) counted.pass += 1;
    else if (c.pass === false) counted.fail += 1;
    else {
      assert.equal(c.pass, null, c.id + " pass 只能是 true/false/null");
      counted.unmarked += 1;
    }
  }
  assert.deepEqual(counted, { pass: rc.summary.pass, fail: rc.summary.fail, unmarked: rc.summary.unmarked });

  const groupKeys = new Set(rc.groups.map((g) => g.key));
  assert.equal(groupKeys.size, rc.groups.length, "group key 唯一");
  for (const g of rc.groups) {
    assert.ok(g.key && g.label && g.sourceRel && g.note, "group 字段齐全：" + g.key);
    if (g.key === "switch-lab") {
      assert.equal(g.sourceRel, "Fzcpp/switch-lab data/report.json", "switch-lab 组 sourceRel 为固定机器无关标签");
    } else {
      assert.match(g.sourceRel, /^\.\.\/audit\/reports\//);
    }
    assert.ok(!g.sourceRel.includes("screenshots"), "分组出处不进 screenshots 目录");
    const members = rc.cases.filter((c) => c.group === g.key);
    assert.equal(g.caseCount, members.length, g.key + " caseCount");
    assert.equal(g.passCount, members.filter((c) => c.pass === true).length, g.key + " passCount");
    assert.equal(g.failCount, members.filter((c) => c.pass === false).length, g.key + " failCount");
    assert.equal(g.unmarkedCount, members.filter((c) => c.pass === null).length, g.key + " unmarkedCount");
    assert.equal(g.passCount + g.failCount + g.unmarkedCount, g.caseCount, g.key + " 三计数之和");
    assert.ok(members.length > 0, g.key + " 至少一个 case");
  }

  const caseIds = new Set();
  const prevIdByGroup = new Map();
  for (const c of rc.cases) {
    assert.ok(!caseIds.has(c.id), "case id 唯一：" + c.id);
    caseIds.add(c.id);
    const prevCase = prevIdByGroup.get(c.group);
    if (prevCase !== undefined) {
      if (c.group === "switch-lab") {
        assert.ok(prevCase.number < c.number, "switch-lab 组内按 number 升序：" + prevCase.number + " < " + c.number);
      } else {
        assert.ok(prevCase < c.id, "组内 cases 按 id 固定升序：" + prevCase + " < " + c.id);
      }
    }
    prevIdByGroup.set(c.group, c.group === "switch-lab" ? c : c.id);
    assert.ok(groupKeys.has(c.group), c.id + " group 存在");
    assert.ok(c.title && c.title.trim().length > 0, c.id + " title 非空");
    assert.ok(c.pass === true || c.pass === false || c.pass === null, c.id + " pass 取值");
    assert.ok(c.reason === null || (typeof c.reason === "string" && c.reason.length > 0), c.id + " reason");
    if (c.pass === false) assert.ok(c.reason && c.reason.length > 0, c.id + " fail 必须给 reason");
    if (c.pass === true) assert.equal(c.reason, null, c.id + " pass 时 reason 为 null");
    assert.ok(Array.isArray(c.views) && c.views.length > 0, c.id + " views 非空");
    const keys = c.views.map((v) => v.key);
    assert.equal(new Set(keys).size, keys.length, c.id + " 每种 view key 至多一张");
    assert.ok(keys.filter((k) => k === "reference").length <= 1, c.id + " 至多一个 reference");
    assert.ok(keys.filter((k) => k === "candidate").length <= 1, c.id + " 至多一个 candidate");
    assert.ok(keys.filter((k) => k === "diff").length <= 1, c.id + " 至多一个 diff");
    for (const v of c.views) {
      assert.ok(VIEW_KEYS.has(v.key), c.id + " view key 合法：" + v.key);
      assert.ok(!v.label || v.label.trim().length > 0, c.id + " view label 非空");
      assert.match(v.src, /^data\/raw\/.+\?v=[0-9a-f]{10}$/, c.id + " view src 为 data/raw 指针带 10 位版本：" + v.src);
      assert.ok(!v.src.includes("screenshots"), c.id + " view 不得指向 screenshots 目录");
      const relPath = v.src.split("?")[0];
      const abs = path.join(projectRoot, ...relPath.split("/"));
      assert.ok(existsSync(abs), c.id + " view 文件存在：" + relPath);
      assert.equal(v.src.split("?")[1], "v=" + sha256(readFileSync(abs)).slice(0, 10), c.id + " view ?v= 与文件字节一致");
    }
    assert.ok(Array.isArray(c.metrics) && c.metrics.length > 0, c.id + " metrics 非空（不伪造空值）");
    for (const m of c.metrics) {
      assert.ok(m.label && m.label.trim().length > 0, c.id + " metric label 非空");
      assert.ok(m.display && String(m.display).trim().length > 0 && String(m.display) !== "—", c.id + " metric display 非空真实值：" + m.label);
      assert.ok(TONES.has(m.tone), c.id + " metric tone 合法：" + m.tone);
    }
    assert.ok(Array.isArray(c.caveats) && c.caveats.length > 0, c.id + " caveats 非空");
    assert.ok(Array.isArray(c.sources) && c.sources.length > 0, c.id + " sources 非空");
    for (const s of c.sources) {
      assert.match(s.sha256, /^[0-9a-f]{64}$/, c.id + " source sha256 64 位");
      assert.match(s.raw, /^data\/raw\/.+\?v=[0-9a-f]{10}$/, c.id + " source raw 指针");
      assert.ok(existsSync(path.join(projectRoot, ...s.raw.split("?")[0].split("/"))), c.id + " source raw 存在");
      const rawBytes = readFileSync(path.join(projectRoot, ...s.raw.split("?")[0].split("/")));
      if (s.sourceRel === "Fzcpp/switch-lab data/report.json") {
        assert.equal(s.raw, "data/raw/render-compare/switch-lab/report.json?v=" + sha256(rawBytes).slice(0, 10), c.id + " switch-lab 源指针");
      } else if (s.sourceRel.startsWith("switch-lab/data/")) {
        assert.ok(s.raw.startsWith("data/raw/render-compare/switch-lab/"), c.id + " switch-lab PNG 指针落在 render-compare");
      } else {
        assert.match(s.sourceRel, /^\.\.\/audit\/reports\//, c.id + " sourceRel 为相对标签");
        const srcAbs = path.join(realAuditRoot, ...s.sourceRel.replace("../audit/", "").split("/"));
        assert.ok(existsSync(srcAbs), c.id + " sourceRel 对应真实源文件：" + s.sourceRel);
        if (/\.(?:md|json)$/i.test(s.sourceRel)) {
          assert.ok(rawBytes.equals(lfBuffer(readFileSync(srcAbs))), c.id + " 文本 raw 与源 LF 规范化后一致");
        } else {
          assert.ok(rawBytes.equals(readFileSync(srcAbs)), c.id + " 二进制 raw 与源原字节一致");
        }
      }
      assert.equal(s.sha256, sha256(rawBytes), c.id + " source sha256 与 raw 字节一致");
    }
      assertNoMachinePaths({ title: c.title, reason: c.reason, views: c.views, metrics: c.metrics, caveats: c.caveats, sources: c.sources }, c.id + " 结构化字段");
    if (c.group === "switch-lab") {
      assertNoMachinePaths({ worst: c.worst }, c.id + " switch-lab worst");
      assert.ok(c.source && typeof c.source.html === "string" && typeof c.source.css === "string" && typeof c.source.js === "string", c.id + " source 三件套字符串保留");
      assert.equal(c.source.html.includes("\r"), false, c.id + " source 已 LF 规范化");
      assert.equal(c.source.html.includes("<abs-path>"), false, c.id + " source 为用例源码原样（仅 LF 规范化），不得被脱敏改写");
      assertNoMachinePaths(c.sources, c.id + " switch-lab sources");
      if (c.worst !== undefined) {
        assert.ok(Array.isArray(c.worst) && c.worst.length <= 6, c.id + " worst 至多 6 项");
        for (const w of c.worst) assert.deepEqual(Object.keys(w).sort(), ["cls", "delta", "id", "path"], c.id + " worst 字段仅保留 delta/cls/id/path");
      }
    }
  }
  assertNoMachinePaths(rc, "renderingComparison");
  return counted;
}

test("真实完整 ../audit：renderingComparison 分组/计数/图片/指标自洽，两次刷新逐字节一致且 build 全指针通过", () => {
  for (const rel of [
    "reports/text-pixel-gate/text-pixel-gate-results.json",
    "reports/pixel-gates/pixel-gates-results.json",
    "reports/pixel-gates/updated/pixel-gates-results.json",
    "reports/m1/batch-prototype.json"
  ]) {
    assert.ok(existsSync(path.join(realAuditRoot, ...rel.split("/"))), "真实源应存在：" + rel);
  }

  const switchLabRoot = findSwitchLabRoot();
  const switchLabArgs = switchLabRoot ? ["--switch-lab-root", switchLabRoot] : [];
  const layout = makeLayout();
  try {
    const first = runRefreshCli(layout.project, realAuditRoot, switchLabArgs);
    assert.equal(first.status, 0, first.stderr);
    const reportPath = path.join(layout.project, "data", "report.json");
    const bytes1 = readFileSync(reportPath);
    const snap1 = snapshotDataDir(layout.project);

    const second = runRefreshCli(layout.project, realAuditRoot, switchLabArgs);
    assert.equal(second.status, 0, second.stderr);
    const bytes2 = readFileSync(reportPath);
    const snap2 = snapshotDataDir(layout.project);
    assert.ok(bytes1.equals(bytes2), "连续两次 refresh 的 report.json 必须逐字节一致");
    assert.deepEqual(snap2, snap1, "连续两次 refresh 的 data/ 全部文件必须逐字节一致");
    assert.equal(bytes1.includes(13), false, "report.json 不得包含 CR");

    const report = JSON.parse(bytes1.toString("utf8"));
    assert.equal(report.schemaVersion, "audit-lab-1");
    const rc = report.renderingComparison;
    const counted = assertRenderingComparisonShape(rc, layout.project);

    const expectedKeys = ["text-pixel-gate", "pixel-gates", "pixel-gates-updated", "batch-prototype-initial", "batch-prototype-updated"];
    const expectedCounts = {
      "text-pixel-gate": [10, 10, 0, 0],
      "pixel-gates": [6, 5, 1, 0],
      "pixel-gates-updated": [6, 5, 1, 0],
      "batch-prototype-initial": [2, 0, 0, 2],
      "batch-prototype-updated": [2, 0, 0, 2]
    };
    if (switchLabRoot) {
      expectedKeys.push("switch-lab");
      const sw = JSON.parse(normalizeTextToLf(readFileSync(path.join(switchLabRoot, "data", "report.json"))));
      expectedCounts["switch-lab"] = [sw.cases.length, sw.passed, sw.total - sw.passed, 0];
    }
    assert.deepEqual(rc.groups.map((g) => g.key), expectedKeys);
    const expectedTotal = Object.values(expectedCounts).reduce((s, v) => s + v[0], 0);
    const expectedPass = Object.values(expectedCounts).reduce((s, v) => s + v[1], 0);
    const expectedFail = Object.values(expectedCounts).reduce((s, v) => s + v[2], 0);
    const expectedUnmarked = Object.values(expectedCounts).reduce((s, v) => s + v[3], 0);
    assert.equal(rc.summary.total, expectedTotal);
    assert.deepEqual(counted, { pass: expectedPass, fail: expectedFail, unmarked: expectedUnmarked });
    assert.equal(rc.summary.groupCount, expectedKeys.length);
    assert.deepEqual(
      Object.fromEntries(rc.groups.map((g) => [g.key, [g.caseCount, g.passCount, g.failCount, g.unmarkedCount]])),
      expectedCounts
    );

    const byId = Object.fromEntries(rc.cases.map((c) => [c.id, c]));
    const textSrc = JSON.parse(normalizeTextToLf(readFileSync(path.join(realAuditRoot, "reports", "text-pixel-gate", "text-pixel-gate-results.json"))));
    const timer = byId["text-pixel-gate/dpr1/timer-l1-step"];
    assert.equal(timer.pass, textSrc.perDpr.dpr1.scenarios["timer-l1-step"].comparisons.l1UpdatedVsChromeUpdated.summary.pass);
    assert.ok(timer.metrics.some((m) => m.display.startsWith(Number(textSrc.perDpr.dpr1.scenarios["timer-l1-step"].comparisons.l1UpdatedVsChromeUpdated.summary.ink.toFixed(4)).toString())));
    assert.ok(timer.views.every((v) => v.src.startsWith("data/raw/experiments/text-pixel-gate/")), "文字门复用已登记 raw，不重复复制");
    const neg = byId["text-pixel-gate/dpr1/negative-shift2px"];
    assert.equal(neg.pass, textSrc.negativeControls.dpr1.shift2px.rejected);
    assert.equal(neg.views.length, 1);
    assert.equal(neg.views[0].key, "diff");

    const pgSrc = JSON.parse(normalizeTextToLf(readFileSync(path.join(realAuditRoot, "reports", "pixel-gates", "pixel-gates-results.json"))));
    const pgUpdatedSrc = JSON.parse(normalizeTextToLf(readFileSync(path.join(realAuditRoot, "reports", "pixel-gates", "updated", "pixel-gates-results.json"))));
    const dpr2Orig = byId["pixel-gates/dpr2/irOriginal"];
    assert.equal(dpr2Orig.pass, false);
    assert.equal(dpr2Orig.reason.includes(String(pgSrc.perDpr.dpr2.arms.irOriginal.irVsOld.deltaGt4Pixels)), true);
    assert.ok(dpr2Orig.metrics.some((m) => m.label.includes("内部停稳") && m.tone === "bad"));
    assert.ok(dpr2Orig.views.some((v) => v.key === "diff" && v.src.includes("-vsChrome-diff")), "diff 必须是 vsChrome 差异图");
    assert.equal(dpr2Orig.views.some((v) => v.src.includes("-vsOld-diff")), false, "绝不能用 vsOld diff 冒充");
    assert.ok(dpr2Orig.views.every((v) => v.src.startsWith("data/raw/render-compare/pixel-gates/")), "像素门新图落在 render-compare 下");
    assert.equal(byId["pixel-gates-updated/dpr2/irOriginal"].pass, false);
    assert.ok(byId["pixel-gates-updated/dpr2/irOriginal"].reason.includes(String(pgUpdatedSrc.perDpr.dpr2.arms.irOriginal.irVsOld.deltaGt4Pixels)));
    assert.equal(byId["pixel-gates/dpr1/irAlignedTemplate"].pass, true);
    assert.equal(byId["pixel-gates/dpr2/oldPipeline"].pass, pgSrc.perDpr.dpr2.oldPipeline.vsChrome.pass);
    const oldPipe = byId["pixel-gates/dpr1/oldPipeline"];
    assert.equal(oldPipe.views.find((v) => v.key === "candidate").label, "旧管线");

    const batchSrc = JSON.parse(normalizeTextToLf(readFileSync(path.join(realAuditRoot, "reports", "m1", "batch-prototype.json"))));
    const batchCase = byId["batch-prototype-initial/dpr1"];
    assert.equal(batchCase.pass, null);
    assert.ok(batchCase.reason.includes("未对夹具像素差设硬门布尔"));
    assert.ok(batchCase.views.every((v) => v.src.startsWith("data/raw/experiments/m1/")), "批原型复用已登记 raw");
    assert.equal(batchCase.views.find((v) => v.key === "reference").label, "fixture 基准（Chrome 参照页）");
    assert.ok(batchCase.metrics.every((m) => m.tone === "neutral"), "批原型无源阈值，tone 全 neutral");
    const expectedPct = (batchSrc.summary.pixelDiff.dpr1.base.paintDiffRatio * 100).toFixed(4) + "%";
    assert.ok(batchCase.metrics.some((m) => m.display === expectedPct), "paintDiffRatio 展示与源 JSON 一致：" + expectedPct);

    const m1Exp = report.experiments.find((e) => e.id === "m1-batch-prototype");
    assert.equal(Object.keys(m1Exp.images || {}).some((k) => k.includes("official-golden")), false, "m1-batch-prototype 不得扫入 official-golden 参考图");
    assert.equal(m1Exp.artifacts.some((p) => p.includes("official-golden")), false, "m1-batch-prototype artifacts 不得含 official-golden");
    assert.equal(existsSync(path.join(layout.project, "data", "raw", "experiments", "m1", "official-golden")), false, "data/raw 不得落盘 official-golden");

    const built = buildSite({ root: layout.project, warn: () => {} });
    for (const pointer of built.rawPointers) {
      assert.ok(existsSync(path.join(layout.project, "site", ...pointer.split("?")[0].split("/"))), "site raw 存在：" + pointer);
    }
    const renderPointers = built.rawPointers.filter((p) => p.includes("render-compare/") || p.includes("text-pixel-gate/") || p.includes("experiments/m1/"));
    assert.ok(renderPointers.length >= 60, "build 应校验渲染比对全部图片指针，实际 rawPointers=" + built.rawPointers.length);
    if (switchLabRoot) {
      const swPointers = built.rawPointers.filter((p) => p.includes("render-compare/switch-lab/"));
      assert.ok(swPointers.length >= 597, "build 应校验 switch-lab 全部三图指针，实际=" + swPointers.length);
    }
  } finally {
    rmSync(layout.dir, { recursive: true, force: true });
  }
});

test("缺某源时该组优雅跳过不崩：仅像素门 updated 存在时只产 updated 组；纯 M0a 时无 renderingComparison", () => {
  const onlyUpdated = makeLayout();
  try {
    assert.ok(copyRel(onlyUpdated.auditRoot, "reports/pixel-gates/updated/pixel-gates-results.json"));
    copyRel(onlyUpdated.auditRoot, "reports/pixel-gates/PIXEL-GATES-REPORT.md");
    for (const dpr of ["dpr1", "dpr2"]) {
      for (const name of ["chrome-fixture.png", "irOriginal.png", "irOriginal-vsChrome-diff.png", "irAlignedTemplate.png", "irAlignedTemplate-vsChrome-diff.png", "oldPipeline.png", "oldPipeline-vsChrome-diff.png"]) {
        copyRel(onlyUpdated.auditRoot, "reports/pixel-gates/updated/" + dpr + "/" + name);
      }
    }
    const run = runRefreshCli(onlyUpdated.project, onlyUpdated.auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(onlyUpdated.project, "data", "report.json"), "utf8"));
    assert.ok(report.renderingComparison, "仅像素门 updated 源存在时应产出 renderingComparison");
    assert.deepEqual(report.renderingComparison.groups.map((g) => g.key), ["pixel-gates-updated"]);
    assert.equal(report.renderingComparison.summary.total, 6);
    assert.deepEqual(
      [report.renderingComparison.summary.pass, report.renderingComparison.summary.fail, report.renderingComparison.summary.unmarked],
      [5, 1, 0]
    );
    assertRenderingComparisonShape(report.renderingComparison, onlyUpdated.project);
  } finally {
    rmSync(onlyUpdated.dir, { recursive: true, force: true });
  }

  const pure = makeLayout();
  try {
    const run = runRefreshCli(pure.project, pure.auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(pure.project, "data", "report.json"), "utf8"));
    assert.equal(Object.hasOwn(report, "renderingComparison"), false, "纯 M0a 时不得出现 renderingComparison（向前兼容）");
    assert.deepEqual(report.experiments, []);
    assert.equal(Object.hasOwn(report, "m0b"), false);
  } finally {
    rmSync(pure.dir, { recursive: true, force: true });
  }
});

test("临时目录部分源：只有文字门 JSON+PANG 时只产文字门组且结构化字段无机器路径", () => {
  const layout = makeLayout();
  try {
    assert.ok(copyRel(layout.auditRoot, "reports/text-pixel-gate/text-pixel-gate-results.json"));
    const srcDir = path.join(realAuditRoot, "reports", "text-pixel-gate");
    for (const name of readdirSync(srcDir)) {
      if (/\.png$/i.test(name)) copyRel(layout.auditRoot, "reports/text-pixel-gate/" + name);
    }
    const run = runRefreshCli(layout.project, layout.auditRoot);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(layout.project, "data", "report.json"), "utf8"));
    assert.ok(report.renderingComparison, "仅文字门源存在时应产出渲染比对");
    assert.deepEqual(report.renderingComparison.groups.map((g) => g.key), ["text-pixel-gate"]);
    assert.equal(report.renderingComparison.summary.total, 10);
    assertRenderingComparisonShape(report.renderingComparison, layout.project);
    const rawTextCopy = readFileSync(path.join(layout.project, "data", "raw", "experiments", "text-pixel-gate", "text-pixel-gate-results.json"), "utf8");
    assert.ok(rawTextCopy.includes("/usr/share/fonts"), "raw 原样副本保留源字体路径（只约束结构化展示字段）");
    assert.equal(statSync(path.join(layout.project, "data", "raw", "experiments", "text-pixel-gate", "text-pixel-gate-results.json")).isFile(), true);
  } finally {
    rmSync(layout.dir, { recursive: true, force: true });
  }
});

test("已提交 data：switch-lab 组与源 report 副本计数一致、三图指针存在且 source/worst 保留、无 official-golden 混入", () => {
  const committed = JSON.parse(readFileSync(path.join(pkgRoot, "data", "report.json"), "utf8"));
  const rc = committed.renderingComparison;
  assert.ok(rc, "已提交 data 应含 renderingComparison");
  const group = rc.groups.find((g) => g.key === "switch-lab");
  assert.ok(group, "已提交 data 应含 switch-lab 组");
  assert.equal(group.label, "switch-lab 判定集（typora 对拍）");
  assert.equal(group.sourceRel, "Fzcpp/switch-lab data/report.json");
  const rawSource = JSON.parse(readFileSync(path.join(pkgRoot, "data", "raw", "render-compare", "switch-lab", "report.json"), "utf8"));
  assert.equal(group.caseCount, rawSource.cases.length, "switch-lab caseCount 与源副本 cases 一致");
  assert.equal(group.passCount, rawSource.passed, "passCount 与源 passed 一致");
  assert.equal(group.failCount, rawSource.total - rawSource.passed, "failCount 与源 total-passed 一致");
  assert.equal(group.unmarkedCount, 0);
  assert.ok(group.note.includes("typora"), "分组 note 写清 typora 对拍口径");
  assertRenderingComparisonShape(rc, pkgRoot);
  const members = rc.cases.filter((c) => c.group === "switch-lab");
  assert.equal(members.length, group.caseCount);
  const srcById = Object.fromEntries(rawSource.cases.map((c) => [c.id, c]));
  for (const c of members) {
    const src = srcById[c.id.replace("switch-lab:", "")];
    assert.ok(src, c.id + " 在源副本中存在");
    assert.equal(c.number, src.number, c.id + " number 保留");
    assert.equal(c.pass, Boolean(src.pass), c.id + " pass 与源一致");
    assert.equal(c.views.length, 3, c.id + " 三图齐全（源全量三图）");
    assert.ok(c.views.every((v) => v.src.startsWith("data/raw/render-compare/switch-lab/")), c.id + " 图落在 render-compare/switch-lab");
    assert.equal(c.source.html.includes("\r"), false, c.id + " source.html 已 LF");
    const pngSources = c.sources.filter((s) => s.sourceRel.startsWith("switch-lab/data/"));
    assert.equal(pngSources.length, 3, c.id + " sources 含三图来源");
  }
  const m1Exp = committed.experiments.find((e) => e.id === "m1-batch-prototype");
  assert.ok(m1Exp, "应有 m1-batch-prototype 实验");
  assert.equal(JSON.stringify(m1Exp).includes("official-golden"), false, "m1 实验不得再混入 official-golden");
  assert.equal(existsSync(path.join(pkgRoot, "data", "raw", "experiments", "m1", "official-golden")), false, "已提交 data/raw 不得含 official-golden 目录");
});

test("switch-lab-root 参数与缺失回退：临时假判定集（2 例）只产 switch-lab 组、缺图只放存在视图、worst 只留四字段", async () => {
  const { parseCliArgs, resolveSwitchLabRoot } = await import("../tools/lib/refresh.mjs");
  assert.deepEqual(parseCliArgs(["--switch-lab-root", "/tmp/sw"]), { auditRoot: null, switchLabRoot: "/tmp/sw", help: false });
  assert.deepEqual(parseCliArgs(["--switch-lab-root=/tmp/sw2"]), { auditRoot: null, switchLabRoot: "/tmp/sw2", help: false });
  assert.throws(() => parseCliArgs(["--switch-lab-root"]), /--switch-lab-root 缺少目录参数/);
  assert.throws(() => parseCliArgs(["--switch-lab-root="]), /--switch-lab-root 缺少目录参数/);

  const layout = makeLayout();
  try {
    assert.equal(resolveSwitchLabRoot({ packageRoot: layout.project }), null, "临时目录无默认候选时返回 null");
    assert.equal(resolveSwitchLabRoot({ packageRoot: layout.project, envValue: "/tmp/env-sw" }), path.resolve("/tmp/env-sw"));
    assert.equal(resolveSwitchLabRoot({ packageRoot: layout.project, envValue: "/tmp/env-sw", cliValue: "/tmp/cli-sw" }), path.resolve("/tmp/cli-sw"));

    const swRoot = path.join(layout.dir, "switch-lab-fake");
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const writePng = (caseId, name) => {
      const dir = path.join(swRoot, "data", caseId);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, name), pngBytes);
    };
    writePng("fake-a", "reference.png");
    writePng("fake-a", "typora.png");
    writePng("fake-a", "typora-diff.png");
    writePng("fake-b", "reference.png");
    writePng("fake-b", "typora.png");
    const fakeReport = {
      engine: "typora",
      passed: 1,
      total: 2,
      gate: { paintMax: 0.005, blobMax: 16, inkMax: 0.5, inkMassMax: 0.15, tolerance: 3 },
      cases: [
        {
          id: "fake-b", number: 2, pass: false, reason: "paint 超上限",
          paint: 0.02, blob: 20, ink: 0.1, rects: 2, compared: 4, maxDelta: 5.67,
          text: 1, onlyReference: 1, onlyAdapted: 0,
          images: { reference: "data/fake-b/reference.png", typora: "data/fake-b/typora.png", typoraDiff: "data/fake-b/typora-diff.png" },
          source: { html: "<div>b</div>\r\n", css: ".b{}\r\n", js: "// b\r\n" }
        },
        {
          id: "fake-a", number: 1, pass: true, reason: null,
          paint: 0, blob: 0, ink: 0, rects: 0, compared: 3, maxDelta: 0.4,
          text: 0, onlyReference: 0, onlyAdapted: 0,
          worst: [{ delta: 1.2, cls: "box", id: "el1", path: "div.stage > div.box", extraNoise: "应被剥离" }],
          images: { reference: "data/fake-a/reference.png", typora: "data/fake-a/typora.png", typoraDiff: "data/fake-a/typora-diff.png" },
          source: { html: "<div>a</div>\r\n", css: ".a{}\r\n", js: "// a\r\n" }
        }
      ]
    };
    mkdirSync(path.join(swRoot, "data"), { recursive: true });
    writeFileSync(path.join(swRoot, "data", "report.json"), JSON.stringify(fakeReport) + "\n", "utf8");

    const run = runRefreshCli(layout.project, layout.auditRoot, ["--switch-lab-root", swRoot]);
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(readFileSync(path.join(layout.project, "data", "report.json"), "utf8"));
    assert.ok(report.renderingComparison, "带 switch-lab 源应产出 renderingComparison");
    assert.deepEqual(report.renderingComparison.groups.map((g) => g.key), ["switch-lab"]);
    assert.deepEqual(
      [report.renderingComparison.summary.pass, report.renderingComparison.summary.fail, report.renderingComparison.summary.unmarked],
      [1, 1, 0]
    );
    const [first, second] = report.renderingComparison.cases;
    assert.equal(first.id, "switch-lab:fake-a");
    assert.equal(first.number, 1);
    assert.equal(first.title, "#1 fake-a");
    assert.deepEqual(first.worst, [{ delta: 1.2, cls: "box", id: "el1", path: "div.stage > div.box" }]);
    assert.equal(first.source.html, "<div>a</div>\n");
    assert.equal(first.views.length, 3);
    assert.equal(first.views.find((v) => v.key === "candidate").label, "typora 适配版");
    assert.equal(first.views.find((v) => v.key === "reference").label, "原版 Chrome");
    assert.ok(first.metrics.some((m) => m.label === "paint" && m.display === "0.0000%（上限 0.5000%）" && m.tone === "good"));
    assert.ok(first.metrics.some((m) => m.label === "矩形" && m.display === "0/3" && m.tone === "good"));
    assert.ok(first.metrics.some((m) => m.label === "最大偏差" && m.display === "0.4px" && m.tone === "good"));
    assert.equal(second.id, "switch-lab:fake-b");
    assert.equal(second.pass, false);
    assert.equal(second.reason, "paint 超上限");
    assert.equal(second.views.length, 2, "缺 diff 图只放存在的两张，不造图");
    assert.ok(second.caveats.some((c) => c.includes("缺失视图")), "缺图须在 caveats 注明");
    assert.ok(second.metrics.some((m) => m.label === "paint" && m.tone === "bad"));
    assert.ok(second.metrics.some((m) => m.label === "最大偏差" && m.display === "5.7px" && m.tone === "warn"));
    assertRenderingComparisonShape(report.renderingComparison, layout.project);

    const viaEnv = runRefreshCli(layout.project, layout.auditRoot, [], { SWITCH_LAB_ROOT: swRoot });
    assert.equal(viaEnv.status, 0, viaEnv.stderr);
    const envReport = JSON.parse(readFileSync(path.join(layout.project, "data", "report.json"), "utf8"));
    assert.deepEqual(envReport.renderingComparison.groups.map((g) => g.key), ["switch-lab"], "环境变量 SWITCH_LAB_ROOT 同样生效、与 CLI 字节一致的口径");

    const missing = runRefreshCli(layout.project, layout.auditRoot, ["--switch-lab-root", path.join(layout.dir, "no-such-switch-lab")]);
    assert.equal(missing.status, 0, missing.stderr);
    const missingReport = JSON.parse(readFileSync(path.join(layout.project, "data", "report.json"), "utf8"));
    assert.equal(Object.hasOwn(missingReport, "renderingComparison"), false, "switch-lab 源缺失且无其他渲染源时不出现渲染比对且不报错");
  } finally {
    rmSync(layout.dir, { recursive: true, force: true });
  }
});
