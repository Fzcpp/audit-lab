import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../tools/lib/build.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");

function makeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-build-"));
  cpSync(path.join(pkgRoot, "tools"), path.join(dir, "tools"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), "{\"name\":\"audit-lab\"}\n");
  writeFileSync(path.join(dir, "cover.js"), "// cover placeholder\n");
  writeFileSync(path.join(dir, "cover.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"128\" height=\"128\"></svg>\n");
  return dir;
}

function addUi(dir, { withCss = true, withJs = true } = {}) {
  if (withCss) writeFileSync(path.join(dir, "app.css"), ":root { --accent: #35e0ff; }\n");
  if (withJs) writeFileSync(path.join(dir, "app.js"), "// dashboard entry\n");
  writeFileSync(
    path.join(dir, "index.html"),
    [
      "<!doctype html>",
      "<html lang=\"zh-CN\"><head>",
      "<meta charset=\"utf-8\">",
      "<link rel=\"stylesheet\" href=\"app.css?v=stale\">",
      "<script src=\"app.js?v=1\" defer></script>",
      "<script src=\"vendor-app.js?v=old\" defer></script>",
      "<script src=\"cover.js?v=0\" defer></script>",
      "</head><body>audit-lab</body></html>",
      ""
    ].join("\n")
  );
}

function defaultReport() {
  return {
    schemaVersion: "audit-lab-1",
    source: { m0aSchema: "m0a-static-1" },
    phases: [],
    m0a: {
      raw: {
        md: "data/raw/M0A-REPORT.md?v=old",
        json: "data/raw/m0a-results.json?v=old"
      },
      overall: {
        innerHtmlTotals: { innerHtmlAssignmentCount: 47 },
        coverageByKey: { templateSourceId: { estimated: { groupCount: 45 } } }
      },
      games: [{ id: "clash-royale" }, { id: "boxhead" }, { id: "brick-breaker" }, { id: "sheep-sheep" }]
    },
    experiments: []
  };
}

function addData(dir, report = defaultReport()) {
  const dataDir = path.join(dir, "data");
  mkdirSync(path.join(dataDir, "raw"), { recursive: true });
  writeFileSync(path.join(dataDir, "raw", "m0a-results.json"), "{\"fixture\":true}\n");
  writeFileSync(path.join(dataDir, "raw", "M0A-REPORT.md"), "# fixture report\n");
  writeFileSync(path.join(dataDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
}

const sha10 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);

test("缺少 data/report.json 时报错并提示先运行 npm run refresh", () => {
  const dir = makeProject();
  try {
    assert.throws(
      () => buildSite({ root: dir, warn: () => {} }),
      (error) => {
        assert.match(error.message, /缺少 data\/report\.json/);
        assert.match(error.message, /npm run refresh/);
        return true;
      }
    );
    assert.equal(existsSync(path.join(dir, "site")), false, "失败时不应留下 site/");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("完整构建：复制静态文件与 data/，按内容哈希重写 ?v=，输出摘要", () => {
  const dir = makeProject();
  addUi(dir);
  addData(dir);
  try {
    const warnings = [];
    const summary = buildSite({ root: dir, warn: (message) => warnings.push(message) });
    const site = path.join(dir, "site");
    assert.deepEqual(warnings, []);
    assert.deepEqual(summary.warnings, []);
    assert.deepEqual(summary.missingStaticFiles, []);
    assert.deepEqual(summary.copiedStaticFiles, ["index.html", "app.css", "app.js", "cover.js", "cover.svg"]);

    const html = readFileSync(path.join(site, "index.html"), "utf8");
    assert.ok(html.includes("app.css?v=" + sha10(path.join(dir, "app.css"))));
    assert.ok(html.includes("app.js?v=" + sha10(path.join(dir, "app.js"))));
    assert.ok(html.includes("cover.js?v=" + sha10(path.join(dir, "cover.js"))));
    assert.equal(html.includes("?v=stale"), false);
    assert.equal(html.includes("app.js?v=1"), false);
    assert.equal(html.includes("cover.js?v=0"), false);
    assert.ok(html.includes("vendor-app.js?v=old"), "vendor-app.js 不应被 app.js 的 ?v= 规则部分命中改写");
    assert.equal(html.includes("vendor-app.js?v=" + sha10(path.join(dir, "app.js"))), false);

    for (const file of ["index.html", "app.css", "app.js", "cover.js", "cover.svg"]) {
      assert.ok(existsSync(path.join(site, file)), "site/" + file + " 应存在");
    }
    for (const relative of ["data/report.json", "data/raw/m0a-results.json", "data/raw/M0A-REPORT.md"]) {
      assert.deepEqual(readFileSync(path.join(site, relative)), readFileSync(path.join(dir, relative)), "site/" + relative + " 应与 data/ 一致");
    }

    assert.equal(summary.games, 4);
    assert.equal(summary.templateGroups, 45);
    assert.equal(summary.assignments, 47);
    assert.equal(summary.reportBytes, statSync(path.join(site, "data", "report.json")).size);
    assert.deepEqual(summary.rawPointers, ["data/raw/M0A-REPORT.md?v=old", "data/raw/m0a-results.json?v=old"]);

    const rebuilt = buildSite({ root: dir, warn: () => {} });
    assert.equal(readFileSync(path.join(site, "index.html"), "utf8"), html, "重复构建应幂等");
    assert.equal(rebuilt.games, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("M18 阶段 UI 文件缺失：宽容跳过并 warn，其余文件与 data/ 正常复制", () => {
  const dir = makeProject();
  addData(dir);
  try {
    const warnings = [];
    const summary = buildSite({ root: dir, warn: (message) => warnings.push(message) });
    const site = path.join(dir, "site");
    assert.deepEqual(summary.missingStaticFiles, ["index.html", "app.css", "app.js"]);
    assert.equal(summary.warnings.length, 3);
    assert.equal(warnings.length, 3);
    assert.ok(warnings.some((message) => message.includes("index.html")));
    assert.ok(warnings.some((message) => message.includes("app.css")));
    assert.ok(warnings.some((message) => message.includes("app.js")));
    assert.equal(existsSync(path.join(site, "index.html")), false);
    assert.ok(existsSync(path.join(site, "cover.js")));
    assert.ok(existsSync(path.join(site, "cover.svg")));
    assert.ok(existsSync(path.join(site, "data", "report.json")));
    assert.ok(existsSync(path.join(site, "data", "raw", "m0a-results.json")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("部分 UI 文件缺失：已存在的 index.html 仍复制，仅重写存在文件的 ?v=", () => {
  const dir = makeProject();
  addUi(dir, { withCss: false });
  addData(dir);
  try {
    const warnings = [];
    const summary = buildSite({ root: dir, warn: (message) => warnings.push(message) });
    const html = readFileSync(path.join(dir, "site", "index.html"), "utf8");
    assert.deepEqual(summary.missingStaticFiles, ["app.css"]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /app\.css/);
    assert.ok(html.includes("app.js?v=" + sha10(path.join(dir, "app.js"))));
    assert.ok(html.includes("cover.js?v=" + sha10(path.join(dir, "cover.js"))));
    assert.ok(html.includes("app.css?v=stale"), "缺失的 app.css 不应被重写");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("raw 指针指向缺失文件或 report.json 损坏时明确报错", () => {
  const dir = makeProject();
  addUi(dir);
  const report = defaultReport();
  report.m0a.raw.md = "data/raw/missing.md?v=1";
  addData(dir, report);
  try {
    assert.throws(
      () => buildSite({ root: dir, warn: () => {} }),
      /raw 指针指向不存在的文件/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const brokenDir = makeProject();
  addUi(brokenDir);
  mkdirSync(path.join(brokenDir, "data"), { recursive: true });
  writeFileSync(path.join(brokenDir, "data", "report.json"), "{broken");
  try {
    assert.throws(
      () => buildSite({ root: brokenDir, warn: () => {} }),
      /不是合法 JSON/
    );
  } finally {
    rmSync(brokenDir, { recursive: true, force: true });
  }
});

test("CLI 主入口守卫：node tools/build.mjs 正常输出摘要，缺数据时非零退出", () => {
  const dir = makeProject();
  addUi(dir);
  addData(dir);
  try {
    const ok = spawnSync(process.execPath, [path.join(dir, "tools", "build.mjs")], { cwd: dir, encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /site 就绪：4 游戏 · 45 模板组 · 47 赋值点/);
    assert.ok(existsSync(path.join(dir, "site", "index.html")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const empty = makeProject();
  try {
    const failed = spawnSync(process.execPath, [path.join(empty, "tools", "build.mjs")], { cwd: empty, encoding: "utf8" });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /缺少 data\/report\.json/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
