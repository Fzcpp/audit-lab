import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { buildSite } from "../tools/lib/build.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const read = (relative) => readFileSync(path.join(pkgRoot, relative), "utf8");
const sha10 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);

const reEval = new RegExp("\\b" + "ev" + "al\\s*\\(");
const reNewFn = new RegExp("\\bnew\\s+" + "Func" + "tion\\b");
const reDocWrite = new RegExp("\\bdocu" + "ment\\.write\\s*\\(");
const reHttpUrl = /https?:\/\/[^\s"'<>)+]+/g;

function loadPureApi() {
  const source = read("app.js");
  const startTag = "// === PURE_FUNCTIONS_START ===";
  const endTag = "// === PURE_FUNCTIONS_END ===";
  const start = source.indexOf(startTag);
  const end = source.indexOf(endTag);
  assert.ok(start !== -1 && end > start, "app.js 应包含纯函数提取标记段");
  const snippet = source.slice(start + startTag.length, end);
  const context = vm.createContext({});
  const script = new vm.Script(
    snippet + "\n;({ escapeHtml, formatPct, formatNum, coverageTone, statusTone, parseRoute, formatRoute, filterTemplates, aggregateGroups, stripQuery, safeRawHref })"
  );
  return script.runInContext(context);
}

test("三个看板 UI 文件存在、无外部 CDN/字体外链、无动态执行与内联脚本", () => {
  for (const file of ["index.html", "app.css", "app.js"]) {
    const full = path.join(pkgRoot, file);
    assert.ok(existsSync(full), file + " 必须存在");
  }

  const html = read("index.html");
  const css = read("app.css");
  const js = read("app.js");

  for (const [name, text] of [["index.html", html], ["app.css", css], ["app.js", js]]) {
    const urls = text.match(reHttpUrl) || [];
    for (const url of urls) {
      assert.ok(url.startsWith("http://www.w3.org/2000/svg"), name + " 出现非 xmlns 外部 URL：" + url);
    }
    assert.equal(reEval.test(text), false, name + " 不得包含动态代码执行");
    assert.equal(reNewFn.test(text), false, name + " 不得使用函数构造器");
    assert.equal(reDocWrite.test(text), false, name + " 不得使用文档流写入");
    assert.equal(/@import\s/i.test(text), false, name + " 不得通过 @import 引入外部样式");
    assert.equal(/fonts\.(?:googleapis|gstatic)\.com/i.test(text), false, name + " 不得引用外部字体");
    assert.equal(text.includes("\r"), false, name + " 应保持 LF 换行");
  }

  const inlineScriptRe = new RegExp("<script(?![^>]*\\bsrc=)[^>]*>[\\s\\S]*?</" + "script>", "i");
  assert.equal(inlineScriptRe.test(html), false, "index.html 不应有内联 script 块");
  for (const dangerous of [/insertAdjacentHTML\s*\(/, /outerHTML\s*=/, /node\.innerHTML\s*=/]) {
    assert.equal(dangerous.test(js), false, "app.js 不得使用 HTML 字符串注入 API：" + dangerous);
  }
  assert.match(html, /<link rel="stylesheet" href="app\.css\?v=[^"]+">/);
  assert.match(html, /<script src="app\.js\?v=[^"]+" defer><\/script>/);
  assert.match(html, /<script src="cover\.js\?v=[^"]+" defer><\/script>/);
});

test("中文文案、标题、主题变量与可访问性样式齐全", () => {
  const html = read("index.html");
  const css = read("app.css");
  const js = read("app.js");

  assert.match(html, /<html lang="zh-CN">/);
  assert.ok(html.includes("Audit 实验看板"));
  assert.ok(html.includes("组件 IR · 模板覆盖 · 门禁与实测 · 基准 原版 Chrome"));
  assert.ok(html.includes("返回游戏厅"));
  assert.ok(html.includes("阶段总览"));
  assert.ok(html.includes("M0a 模板审计"));
  assert.ok(html.includes("原始报告与门禁口径"));

  const cssVars = ["--bg: #0b0f14", "--panel: #111a24", "--line: #22303d", "--text: #e8eef6", "--muted: #8fa3b8", "--accent: #35e0ff", "--accent-2: #b18cff", "--pass: #7ee081", "--fail: #ff6b7d", "--warn: #ffb03a"];
  for (const token of cssVars) {
    assert.ok(css.includes(token), "app.css 缺少主题变量 " + token);
  }
  assert.ok(css.includes("Segoe UI") && css.includes("PingFang SC") && css.includes("Microsoft YaHei"));
  assert.ok(css.includes("Cascadia Code") && css.includes("Consolas"));
  assert.ok(css.includes(":focus-visible"));
  assert.ok(css.includes("@media (max-width: 760px)"));
  assert.ok(css.includes(".badge.pending") && css.includes(".badge.warn") && css.includes(".badge.fail"));

  for (const text of [
    "Top-50",
    "饱和",
    "Top-10",
    "Top-20",
    "未做 M0b",
    "methodology.limitations",
    "nonLiteralSites",
    "loopBoundSummary",
    "contextStats",
    "componentShapeSignature",
    "variationEvidence",
    "lowpoly:exit",
    "data/report.json"
  ]) {
    assert.ok(js.includes(text), "app.js 应包含关键文案/字段：" + text);
  }
});

test("escapeHtml 防 XSS 转义覆盖所有危险字符与空值", () => {
  const api = loadPureApi();
  assert.equal(api.escapeHtml(null), "");
  assert.equal(api.escapeHtml(undefined), "");
  assert.equal(api.escapeHtml(0), "0");

  const hostile = `<img src=x onerror="alert('xss')"><script>alert(1)</script>&`;
  const escaped = api.escapeHtml(hostile);
  assert.equal(escaped.includes("<"), false);
  assert.equal(escaped.includes(">"), false);
  assert.equal(escaped.includes('"'), false);
  assert.equal(escaped.includes("'"), false);
  assert.ok(escaped.includes("&lt;img"));
  assert.ok(escaped.includes("&quot;"));
  assert.ok(escaped.includes("&#39;"));
  assert.ok(escaped.includes("&amp;"));
  assert.equal(api.escapeHtml(`<a href="javascript:x">`), "&lt;a href=&quot;javascript:x&quot;&gt;");
});

test("formatPct 与 coverageTone / statusTone 边界正确", () => {
  const api = loadPureApi();
  assert.equal(api.formatPct(0.5882352941176471, 2), "58.82%");
  assert.equal(api.formatPct(0.7647058823529411, 2), "76.47%");
  assert.equal(api.formatPct(1, 2), "100.00%");
  assert.equal(api.formatPct(0), "0.00%");
  assert.equal(api.formatPct(0.123456, 4), "12.3456%");
  assert.equal(api.formatPct(-0.5), "0.00%");
  assert.equal(api.formatPct(1.5), "100.00%");
  assert.equal(api.formatPct(null), "—");
  assert.equal(api.formatPct(undefined), "—");
  assert.equal(api.formatPct(""), "—");
  assert.equal(api.formatPct(NaN), "—");
  assert.equal(api.formatPct("not-a-number"), "—");

  assert.equal(api.coverageTone(0.6), "high");
  assert.equal(api.coverageTone(0.9), "high");
  assert.equal(api.coverageTone(0.5), "mid");
  assert.equal(api.coverageTone(0.59), "mid");
  assert.equal(api.coverageTone(0.4999), "low");
  assert.equal(api.coverageTone(null), "unknown");
  assert.equal(api.coverageTone("abc"), "unknown");

  assert.equal(api.statusTone("done"), "done");
  assert.equal(api.statusTone("pending"), "pending");
  assert.equal(api.statusTone("blocked"), "fail");
  assert.equal(api.statusTone("in-progress"), "warn");
});

test("parseRoute / formatRoute 深链解析与编码往返正确", () => {
  const api = loadPureApi();

  for (const h of ["", "#", "#/", "#/overview"]) {
    const r = api.parseRoute(h);
    assert.equal(r.page, "overview");
    assert.equal(r.section, "overview");
    assert.equal(r.templateSourceId, null);
  }

  const m0aRoot = api.parseRoute("#/m0a");
  assert.equal(m0aRoot.page, "game");
  assert.equal(m0aRoot.gameId, null);
  assert.equal(m0aRoot.section, "m0a-games");

  const cr = api.parseRoute("#/m0a/clash-royale");
  assert.equal(cr.page, "game");
  assert.equal(cr.gameId, "clash-royale");
  assert.equal(api.formatRoute(cr), "#/m0a/clash-royale");

  const raw = api.parseRoute("#/raw");
  assert.equal(raw.page, "raw");
  assert.equal(raw.section, "raw");
  assert.equal(api.formatRoute(raw), "#/raw");

  const tplId = "ui/core.js:122:14";
  const tplRoute = api.parseRoute("#/template/boxhead/" + encodeURIComponent(tplId));
  assert.equal(tplRoute.page, "template");
  assert.equal(tplRoute.gameId, "boxhead");
  assert.equal(tplRoute.templateSourceId, tplId);
  assert.equal(tplRoute.section, "m0a-games");
  assert.equal(api.formatRoute(tplRoute), "#/template/boxhead/" + encodeURIComponent(tplId));

  // 非编码斜杠形式同样拼接还原
  const slashRoute = api.parseRoute("#/template/boxhead/ui/core.js:122:14");
  assert.equal(slashRoute.templateSourceId, tplId);

  // 畸形百分号编码不抛异常
  assert.doesNotThrow(() => api.parseRoute("#/template/boxhead/%E0%A4%A"));
  assert.doesNotThrow(() => api.parseRoute(null));
  assert.equal(api.parseRoute("#/not-exist/abc").page, "overview");
});

test("filterTemplates 与 aggregateGroups 在真实 report.json 上口径一致", () => {
  const api = loadPureApi();
  const report = JSON.parse(read("data/report.json"));
  const games = report.m0a.games;
  assert.equal(games.length, 4);

  for (const g of games) {
    const all = g.topTemplates;
    assert.ok(all.length > 0);
    assert.equal(api.filterTemplates(all, {}).length, all.length);

    const firstId = all[0].templateSourceId;
    const needle = firstId.slice(0, 6).toLowerCase();
    const matched = api.filterTemplates(all, { query: needle });
    assert.ok(matched.length >= 1);
    assert.ok(matched.every((t) => t.templateSourceId.toLowerCase().includes(needle) || t.file.toLowerCase().includes(needle)));

    const pseudo = api.filterTemplates(all, { pseudoOnly: true });
    assert.ok(pseudo.every((t) => Number(t.pseudoElementCount) > 0));
    assert.equal(pseudo.length, all.filter((t) => Number(t.pseudoElementCount) > 0).length);

    const slotted = api.filterTemplates(all, { slotsOnly: true });
    assert.ok(slotted.every((t) => Number(t.slotTotal) > 0));

    for (const keyName of ["templateSourceId", "componentShapeKey", "tagShapeKey"]) {
      for (const weight of ["estimated", "occurrence", "lowerBound"]) {
        const agg = api.aggregateGroups(all, keyName, weight);
        const ref = g.coverageByKey[keyName][weight];
        assert.equal(agg.groupCount, ref.groupCount, g.id + " " + keyName + " groupCount");
        assert.ok(Math.abs(agg.totalWeight - ref.totalWeight) < 1e-9, g.id + " totalWeight");
        for (const cutoff of [10, 20, 50]) {
          const topSum = agg.rows.slice(0, cutoff).reduce((sum, r) => sum + r.weight, 0);
          const ratio = topSum / agg.totalWeight;
          assert.ok(Math.abs(ratio - ref.coverage[String(cutoff)]) < 1e-12, g.id + " " + keyName + " " + weight + " Top-" + cutoff);
        }
      }
    }
  }

  assert.equal(api.stripQuery("data/raw/M0A-REPORT.md?v=abc"), "data/raw/M0A-REPORT.md");
  assert.equal(api.safeRawHref("data/raw/M0A-REPORT.md?v=1cf9511fe7"), "data/raw/M0A-REPORT.md?v=1cf9511fe7");
  assert.equal(api.safeRawHref("../outside.md"), "#");
  assert.equal(api.safeRawHref("https://evil.example/x.md"), "#");
});

test("真实静态文件构建后 site/index.html 的 ?v= 全部重写为 sha256 前 10 位且 data 完整", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "audit-lab-dashboard-"));
  try {
    mkdirSync(path.join(dir, "data"), { recursive: true });
    for (const file of ["index.html", "app.css", "app.js", "cover.js", "cover.svg"]) {
      cpSync(path.join(pkgRoot, file), path.join(dir, file));
    }
    cpSync(path.join(pkgRoot, "data"), path.join(dir, "data"), { recursive: true });

    const summary = buildSite({ root: dir, warn: () => {} });
    assert.deepEqual(summary.missingStaticFiles, []);
    assert.deepEqual(summary.warnings, []);
    assert.equal(summary.games, 4);
    assert.equal(summary.templateGroups, 45);

    const siteDir = path.join(dir, "site");
    const builtHtml = readFileSync(path.join(siteDir, "index.html"), "utf8");
    for (const file of ["app.css", "app.js", "cover.js"]) {
      const expected = sha10(path.join(dir, file));
      assert.ok(builtHtml.includes(file + "?v=" + expected), "site/index.html 应含 " + file + "?v=" + expected);
      assert.equal(builtHtml.includes(file + '?v=0"'), false);
    }
    assert.ok(existsSync(path.join(siteDir, "data", "report.json")), "site/data/report.json 应存在");
    assert.equal(
      readFileSync(path.join(siteDir, "data", "report.json"), "utf8"),
      read("data/report.json")
    );
    assert.ok(existsSync(path.join(siteDir, "data", "raw", "M0A-REPORT.md")));
    assert.ok(existsSync(path.join(siteDir, "data", "raw", "m0a-results.json")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
