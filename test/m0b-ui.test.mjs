import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const read = (relative) => readFileSync(path.join(pkgRoot, relative), "utf8");
const sha10 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);

const BASE_PURE_EXPORTS = [
  "escapeHtml", "formatPct", "formatNum", "coverageTone", "statusTone",
  "parseRoute", "formatRoute", "filterTemplates", "aggregateGroups", "stripQuery", "safeRawHref"
];
const EXTENDED_PURE_EXPORTS = ["safeLabAssetHref", "m0bSummaryModel", "experimentCardsModel"];

function loadPureApi(extraNames = []) {
  const source = read("app.js");
  const startTag = "// === PURE_FUNCTIONS_START ===";
  const endTag = "// === PURE_FUNCTIONS_END ===";
  const start = source.indexOf(startTag);
  const end = source.indexOf(endTag);
  assert.ok(start !== -1 && end > start, "app.js 应包含纯函数提取标记段");
  const snippet = source.slice(start + startTag.length, end);
  const names = [...BASE_PURE_EXPORTS, ...extraNames];
  const context = vm.createContext({});
  const script = new vm.Script(snippet + "\n;({" + names.join(", ") + "})");
  return script.runInContext(context);
}

test("M46 纯函数导出完整且与运行时导出表一致，sha10 与内容匹配", () => {
  const js = read("app.js");
  const html = read("index.html");
  assert.ok(js.includes("// === PURE_FUNCTIONS_START ===") && js.includes("// === PURE_FUNCTIONS_END ==="));

  const api = loadPureApi(EXTENDED_PURE_EXPORTS);
  for (const name of [...BASE_PURE_EXPORTS, ...EXTENDED_PURE_EXPORTS]) {
    assert.equal(typeof api[name], "function", "缺少纯函数导出：" + name);
    assert.ok(new RegExp("\\b" + name + ":\\s*" + name + "\\b").test(js), "运行时导出表缺少 " + name);
  }

  for (const file of ["app.css", "app.js"]) {
    assert.ok(html.includes(file + "?v=" + sha10(path.join(pkgRoot, file))), "index.html 的 " + file + " ?v= 应为最新 sha10");
  }
});

test("M46 新分区路由 parseRoute / formatRoute 往返、未知回退与侧边栏顺序", () => {
  const api = loadPureApi();

  const m0b = api.parseRoute("#/m0b");
  assert.deepEqual({ ...m0b }, { page: "m0b", section: "m0b", gameId: null, templateSourceId: null });
  assert.equal(api.formatRoute(m0b), "#/m0b");
  assert.equal(api.parseRoute(api.formatRoute({ page: "m0b", section: "m0b" })).page, "m0b");
  assert.equal(api.parseRoute("#/m0b?from=nav").page, "m0b");
  assert.equal(api.parseRoute("#/m0b/extra").page, "m0b");

  const exp = api.parseRoute("#/experiments");
  assert.deepEqual({ ...exp }, { page: "experiments", section: "experiments", gameId: null, templateSourceId: null });
  assert.equal(api.formatRoute(exp), "#/experiments");
  assert.equal(api.parseRoute(api.formatRoute({ page: "experiments" })).section, "experiments");

  for (const bad of ["#/not-exist/abc", "#/unknown", "#/m0b-other"]) {
    const r = api.parseRoute(bad);
    assert.equal(r.page, "overview", bad + " 应回退 overview");
    assert.equal(api.formatRoute(r), "#/overview");
  }
  assert.equal(api.formatRoute({ page: "unknown-page" }), "#/m0a");

  const html = read("index.html");
  assert.ok(html.includes('<a class="nav-link" href="#/m0b" data-nav="m0b"'));
  assert.ok(html.includes('data-nav="experiments"'));
  assert.ok(html.includes('href="#/experiments"'));
  for (const label of ["① 阶段总览", "② M0a 模板审计", "③ M0b 运行时实测", "④ 实验与原型实测", "⑤ 渲染比对", "⑥ 原始报告与门禁口径"]) {
    assert.ok(html.includes(label), "index.html 缺少导航文案 " + label);
  }
  const orderKeys = ['data-nav="overview"', 'data-nav="m0a-games"', 'data-nav="m0b"', 'data-nav="experiments"', 'data-nav="render"', 'data-nav="raw"'];
  for (let i = 1; i < orderKeys.length; i++) {
    assert.ok(html.indexOf(orderKeys[i - 1]) < html.indexOf(orderKeys[i]), "导航顺序错误：" + orderKeys.join(" < "));
  }

  const js = read("app.js");
  assert.ok(js.includes('state.route.page === "m0b"') && js.includes("renderM0bPage(state.report)"));
  assert.ok(js.includes('state.route.page === "experiments"') && js.includes("renderExperimentsPage(state.report)"));
  assert.ok(js.includes('state.route.page === "render"') && js.includes("renderRenderComparePage(state.report, state.route)"));
  assert.ok(!js.includes("其他后续实验扩展位 experiments"), "旧占位标题应已移除");
  assert.ok(!js.includes("实测实验尚未写入"), "旧占位文案应已移除");
  assert.ok(js.includes('href: "#/experiments"') && js.includes('href: "#/m0b"'), "renderRawPage 应提供跳转链接");
});

test("safeLabAssetHref 严格拒绝越界/绝对/外链/反斜杠并放行合法 ?v=", () => {
  const api = loadPureApi(["safeLabAssetHref"]);
  const f = api.safeLabAssetHref;

  const rejected = [
    "../secret.json",
    "data/raw/../secret.json",
    "data/raw/m0b/../../m0a-results.json",
    "data/raw/a/./b.json",
    "data/raw//double.json",
    "data/raw/foo..bar.json",
    "data/raw/m0b\\runtime.json",
    "data\\raw\\m0b.json",
    "data/raw/a\\b.json",
    "C:/data/raw/x.json",
    "c:\\data\\raw\\x.json",
    "D:/raw/x.json",
    "/data/raw/x.json",
    "//evil.example/x.png",
    "https://evil.example/data/raw/x.json",
    "http://127.0.0.1:8080/data/raw/x.json",
    "javascript:alert(1)",
    "data/report.json",
    "data/raw",
    "data/raw/",
    "data/rawx/a.json",
    "assets/images/a.png",
    "#/m0b",
    "data/raw/中文.png",
    "data/raw/a b.json",
    "data/raw/a.json?foo=bar",
    "data/raw/a.json?v=zzzzzz",
    "data/raw/a.json?v=ab",
    "data/raw/a.json?v=abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd",
    "data/raw/a.json#hash"
  ];
  for (const input of rejected) {
    assert.equal(f(input), "#", "应拒绝：" + input);
  }
  for (const input of [null, undefined, 42, {}, []]) {
    assert.equal(f(input), "#");
  }

  const accepted = [
    ["data/raw/m0b/runtime-clash-royale.json", "data/raw/m0b/runtime-clash-royale.json"],
    ["data/raw/m0b/M0B-RUNTIME-REPORT.md?v=4abbaa4f4f", "data/raw/m0b/M0B-RUNTIME-REPORT.md?v=4abbaa4f4f"],
    ["data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=1661c69933", "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=1661c69933"],
    ["data/raw/a_b-c.d/e.json?v=abcdef1234567890", "data/raw/a_b-c.d/e.json?v=abcdef1234567890"]
  ];
  for (const [input, expected] of accepted) {
    assert.equal(f(input), expected, "应放行：" + input);
  }

  assert.equal(api.safeRawHref("data/raw/M0A-REPORT.md?v=1cf9511fe7"), "data/raw/M0A-REPORT.md?v=1cf9511fe7");
  assert.equal(api.safeRawHref("data/raw/sub/x.json?v=abc123"), "#");
});

test("m0bSummaryModel 与 experimentCardsModel 在真实完整 report.json 上提取指标、图片与指针", () => {
  const api = loadPureApi(["safeLabAssetHref", "m0bSummaryModel", "experimentCardsModel"]);
  const report = JSON.parse(read("data/report.json"));

  const m0b = api.m0bSummaryModel(report);
  assert.equal(m0b.present, true);
  assert.equal(m0b.available, true);
  assert.equal(m0b.evidenceStatus, "measured");
  assert.equal(m0b.status, "prototype-measured");
  assert.ok(m0b.summary.length > 0);
  assert.equal(m0b.games.length, 2);

  const clash = m0b.games.find((g) => g.id === "clash-royale");
  const box = m0b.games.find((g) => g.id === "boxhead");
  assert.ok(clash && box, "必须包含 clash-royale 与 boxhead 卡片模型");

  assert.equal(clash.sampling.stepsPassed, 18);
  assert.equal(clash.sampling.stepsTotal, 18);
  assert.equal(clash.sampling.stepsText, "18/18");
  assert.equal(clash.sampling.flowOk, true);
  assert.equal(clash.domWrites.calls, 18416);
  assert.equal(clash.domWrites.changed, 2053);
  assert.equal(clash.attribution.componentMatchedPct, "89.84%");
  assert.equal(clash.attribution.anyTemplateMatchedPct, "90.38%");
  assert.equal(clash.tierEstimate.tiers.length, 3);
  assert.ok(clash.tierEstimate.tiers.every((t) => t.label.includes("估算")));
  assert.ok(clash.hotspotSummary.includes("textContent") && clash.hotspotSummary.includes("classList") && clash.hotspotSummary.includes("style") && clash.hotspotSummary.includes("属性"));
  assert.equal(typeof box.attribution.componentMatchedPct, "string");
  assert.equal(box.sampling.stepsText, "15/15");

  assert.equal(m0b.aggregate.stepsText, "33/33");
  assert.ok(m0b.rawLinks.length >= 3);
  for (const link of m0b.rawLinks) {
    assert.equal(api.safeLabAssetHref(link.href), link.href);
    assert.ok(link.href.startsWith("data/raw/m0b/"));
    assert.ok(existsSync(path.join(pkgRoot, api.stripQuery(link.href))), "raw 文件必须存在：" + link.href);
  }
  for (const f of m0b.sourceFiles) {
    assert.ok(!f.raw || f.href.startsWith("data/raw/"));
  }
  assert.ok(!JSON.stringify(m0b).includes("[object Object]"));

  const exp = api.experimentCardsModel(report);
  assert.equal(exp.count, 13, "当前已提交 report.json 实验卡片应为原 8 条 + 新增 5 条共 13 条");
  assert.equal(exp.empty, false);
  for (const newId of ["dom-p0-bridge-diff", "gl-counter-gate-verify", "lk2-prebake-sections", "state-patches-bake", "font-bake-metrics"]) {
    const card = exp.items.find((item) => item.id === newId);
    assert.ok(card, "应存在新实验卡片 " + newId);
    assert.notEqual(card.name, newId, "卡片标题应为中文 name 而非裸 id");
    assert.match(card.name, /[一-龥]/);
    assert.equal(card.phase, "未绑定单一阶段");
    assert.ok(card.scalarMetrics.length > 0 || card.nestedMetrics.length > 0, newId + " 应有可展示的指标");
    assert.ok(card.caveats.length > 0, newId + " 应有 caveats");
  }
  assert.ok(exp.imageCount >= 44, "画廊图片总数应 >= 44（batch 12 + mountIR 6 + text-pixel 26）");
  const tpCard = exp.items.find((item) => item.id === "text-pixel-l1-gate");
  assert.ok(tpCard && tpCard.images.length === 26, "text-pixel-l1-gate 画廊应含 26 张图");
  for (const img of tpCard.images) {
    assert.equal(api.safeLabAssetHref(img.src), img.src);
    assert.ok(existsSync(path.join(pkgRoot, api.stripQuery(img.src))), "文字像素门图片存在：" + img.src);
  }
  const m1 = exp.items.find((item) => item.id === "m1-batch-prototype");
  assert.ok(m1 && m1.images.length >= 8);
  assert.ok(m1.scalarMetrics.length > 0);
  assert.ok(m1.nestedMetrics.length > 0);
  assert.ok(m1.nestedMetrics.some((nm) => nm.jsonText.includes("dpr1") && nm.jsonText.includes("{")));
  for (const img of m1.images) {
    assert.equal(api.safeLabAssetHref(img.src), img.src);
    const clean = api.stripQuery(img.src);
    assert.ok(clean.startsWith("data/raw/experiments/") || clean.startsWith("data/raw/m0b/"), "图片必须在白名单目录：" + clean);
    assert.ok(existsSync(path.join(pkgRoot, clean)), "图片文件必须存在：" + clean);
    assert.ok(img.alt.length > 4 && img.alt.includes("原图"), "alt 应为中文描述");
    assert.ok(!img.alt.includes("[object Object]") && !img.caption.includes("[object Object]"));
  }
  for (const item of exp.items) {
    assert.ok(item.name && item.id && item.status && item.summary);
    for (const a of item.artifacts) {
      assert.equal(api.safeLabAssetHref(a.href), a.href);
      assert.ok(a.label.length > 0 && !a.label.includes("[object Object]"));
    }
  }
  assert.ok(!JSON.stringify(exp).includes("[object Object]"));
});

test("m0bSummaryModel / experimentCardsModel 对缺字段、空态与恶意指针均不抛错并安全降级", () => {
  const api = loadPureApi(["safeLabAssetHref", "m0bSummaryModel", "experimentCardsModel"]);

  for (const emptyInput of [undefined, null, {}, { m0a: {} }, { m0b: null }]) {
    const m = api.m0bSummaryModel(emptyInput);
    assert.equal(m.present, false);
    assert.equal(m.available, false);
    assert.equal(m.games.length, 2);
    assert.ok(m.summary.includes("未"));
    assert.ok(m.rawLinks.length === 0 || m.rawLinks.every((l) => l.href.startsWith("data/raw/")));
  }

  const partialM0b = api.m0bSummaryModel({
    m0b: {
      evidenceStatus: "partial",
      status: "pending",
      summary: "只有一款 JSON",
      raw: { clashRoyale: "../escape.json", boxhead: "data/raw/m0b/runtime-boxhead.json?v=abcdef1234", md: null },
      games: {
        "clash-royale": { gameId: "clash-royale", status: "prototype-measured", metrics: { stepsPassed: 18, stepsTotal: 18 } },
        boxhead: { gameId: "boxhead", status: "pending", summary: "未运行/待实测" }
      },
      caveats: ["说明"]
    }
  });
  assert.equal(partialM0b.present, true);
  assert.equal(partialM0b.available, true);
  assert.equal(partialM0b.games[0].sampling.stepsText, "18/18");
  assert.equal(partialM0b.games[0].sampling.flowOk, null);
  assert.equal(partialM0b.games[0].domWrites.calls, null);
  assert.equal(partialM0b.games[1].hasEvidence, false);
  assert.equal(partialM0b.games[1].attribution.componentMatchedPct, "—");
  assert.equal(partialM0b.games[1].tierEstimate.hasTierData, false);
  assert.equal(partialM0b.rawLinks.length, 1);
  assert.ok(partialM0b.rawLinks[0].href.startsWith("data/raw/"));

  for (const emptyExp of [undefined, null, {}, { experiments: null }, { experiments: [] }]) {
    const e = api.experimentCardsModel(emptyExp);
    assert.equal(e.count, 0);
    assert.equal(e.empty, true);
    assert.deepEqual(Array.from(e.items), []);
  }

  const hostileExp = api.experimentCardsModel({
    experiments: [
      null,
      {},
      {
        id: "custom-1",
        name: "自定义实验",
        phase: "M1",
        status: "pending",
        summary: "未运行/待实测",
        metrics: { nested: { a: 1, b: "ok", c: { deep: true } }, ratio: 0.5, flag: false, big: 12345 },
        artifacts: ["../x.json", "data/raw/a.json?v=abcdef1234", "https://evil/x.json"],
        images: {
          good1: "data/raw/experiments/a.png?v=abcdef1234",
          good2: "data/raw/m0b/b.png",
          bad1: "data/raw/other/c.png",
          bad2: "../evil.png",
          bad3: "https://evil/x.png",
          bad4: "data/raw/experiments/../../evil.png"
        }
      }
    ]
  });
  assert.equal(hostileExp.count, 2);
  assert.ok(!JSON.stringify(hostileExp).includes("[object Object]"));
  const custom = hostileExp.items.find((item) => item.id === "custom-1");
  assert.ok(custom);
  assert.equal(custom.images.length, 2, "画廊只允许 data/raw/experiments/ 与 data/raw/m0b/");
  assert.ok(custom.images.every((img) => img.src.startsWith("data/raw/experiments/") || img.src.startsWith("data/raw/m0b/")));
  assert.equal(custom.artifacts.length, 1);
  assert.equal(custom.artifacts[0].href, "data/raw/a.json?v=abcdef1234");
  const nested = custom.nestedMetrics.find((nm) => nm.key === "nested");
  assert.ok(nested && nested.jsonText.includes('"deep": true'));

  const js = read("app.js");
  assert.ok(js.includes("M0b 尚未采集/未实测"), "M0b 空态文案存在");
  assert.ok(js.includes("暂无额外实验实测数据"), "experiments 空态文案存在");
  assert.ok(js.includes("【估算】") && js.includes("实测 vs 估算"), "实测与估算区分说明存在");
  assert.ok(js.includes("safeLabAssetHref") && js.includes("stripQuery"), "预览前安全校验");
});
