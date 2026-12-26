import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const read = (relative) => readFileSync(path.join(pkgRoot, relative), "utf8");

const reDynA = new RegExp("\\b" + "ev" + "al\\s*\\(");
const reDynB = new RegExp("\\bnew\\s+" + "Func" + "tion\\b");
const reHttpUrl = /https?:\/\/[^\s"'<>)+]+/g;

function loadPureApi(extraNames) {
  const source = read("app.js");
  const startTag = "// === PURE_FUNCTIONS_START ===";
  const endTag = "// === PURE_FUNCTIONS_END ===";
  const start = source.indexOf(startTag);
  const end = source.indexOf(endTag);
  assert.ok(start !== -1 && end > start, "app.js 应包含纯函数提取标记段");
  const snippet = source.slice(start + startTag.length, end);
  const names = ["escapeHtml", "formatPct", "formatNum", "parseRoute", "formatRoute", "stripQuery", "safeRawHref", "safeLabAssetHref", ...(extraNames || [])];
  const context = vm.createContext({});
  const script = new vm.Script(snippet + "\n;({" + names.join(", ") + "})");
  return script.runInContext(context);
}

function fixtureReport() {
  return {
    m0a: { games: [], overall: {} },
    renderingComparison: {
      title: "渲染比对",
      summary: { total: 3, pass: 1, fail: 1, unmarked: 1, groupCount: 2 },
      groups: [
        { key: "text-pixel", label: "文字像素门", sourceRel: "audit/reports/text-pixel-gate", caseCount: 2, passCount: 1, failCount: 1, unmarkedCount: 0, note: "文字像素采样口径" },
        { key: "batch-prototype", label: "M1 批渲染原型", sourceRel: "audit/reports/m1", caseCount: 1, passCount: 0, failCount: 0, unmarkedCount: 1, note: "原型采样口径" }
      ],
      cases: [
        {
          id: "case-pass",
          group: "text-pixel",
          title: "通过用例甲",
          pass: true,
          reason: null,
          views: [
            { key: "reference", label: "基准图", src: "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=abcdef1234" },
            { key: "candidate", label: "候选图", src: "data/raw/experiments/m1/batch-prototype/dpr1/prototype.png?v=abcdef1234" },
            { key: "diff", label: "差异图", src: "data/raw/experiments/m1/batch-prototype/dpr1/diff.png?v=abcdef1234" }
          ],
          metrics: [
            { label: "paint", display: "12.3ms", tone: "good" },
            { label: "maxDiff", display: "0", tone: "good" }
          ],
          caveats: ["采样为原型口径"],
          sources: [
            { sourceRel: "audit/reports/text-pixel-gate/case-pass.json", sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", raw: "data/raw/m0b/runtime-clash-royale.json?v=abcdef1234" }
          ]
        },
        {
          id: "case-fail",
          group: "text-pixel",
          title: "未通过用例乙",
          pass: false,
          reason: "存在明显像素差异",
          views: [
            { key: "reference", label: "基准图", src: "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=abcdef1234" },
            { key: "candidate", label: "候选图", src: "data/raw/experiments/m1/batch-prototype/dpr1/prototype-updated.png?v=abcdef1234" },
            { key: "diff", label: "差异图", src: "data/raw/experiments/m1/batch-prototype/dpr1/diff-updated.png?v=abcdef1234" }
          ],
          metrics: [
            { label: "paint", display: "99.9ms", tone: "bad" },
            { label: "maxDiff", display: "42", tone: "bad" },
            { label: "other", display: "x", tone: "bogus" }
          ],
          caveats: [],
          sources: []
        },
        {
          id: "case-unmarked-特殊/id",
          group: "batch-prototype",
          title: "未标判定用例丙",
          pass: null,
          reason: null,
          views: [
            { key: "reference", label: "基准图", src: "data/raw/experiments/m1/batch-prototype/dpr2/fixture.png?v=abcdef1234" },
            { key: "candidate", label: "候选图", src: "data/raw/experiments/m1/batch-prototype/dpr2/prototype.png?v=abcdef1234" }
          ],
          metrics: [],
          caveats: ["无差异图"],
          sources: []
        }
      ]
    }
  };
}

class ShimNode {
  constructor(tagName) {
    this.tagName = String(tagName || "node").toUpperCase();
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = {};
    this.className = "";
    this.style = {};
    this.listeners = {};
    this._text = "";
    this._isFragment = false;
  }
  setAttribute(name, value) { this.attributes[String(name)] = String(value); }
  getAttribute(name) {
    const key = String(name);
    if (key === "class") return this.className || null;
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  }
  removeAttribute(name) { delete this.attributes[String(name)]; }
  addEventListener(type, handler) {
    const key = String(type);
    if (!this.listeners[key]) this.listeners[key] = [];
    this.listeners[key].push(handler);
  }
  removeEventListener(type, handler) {
    const key = String(type);
    if (!this.listeners[key]) return;
    this.listeners[key] = this.listeners[key].filter((fn) => fn !== handler);
  }
  appendChild(child) {
    if (!child) return child;
    if (child._isFragment) {
      for (const item of child.childNodes.slice()) this.appendChild(item);
      child.childNodes = [];
      return child;
    }
    if (child.parentNode) {
      const siblings = child.parentNode.childNodes;
      const idx = siblings.indexOf(child);
      if (idx !== -1) siblings.splice(idx, 1);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  get textContent() {
    let out = this._text || "";
    for (const child of this.childNodes) out += child.textContent || "";
    return out;
  }
  set textContent(value) {
    this._text = value === null || value === undefined ? "" : String(value);
    this.childNodes = [];
  }
}

function createShimDoc() {
  const root = new ShimNode("body");
  const listeners = {};
  const shim = {
    _root: root,
    _listeners: listeners,
    activeElement: null,
    createElement(tag) { return new ShimNode(tag); },
    createTextNode(text) {
      const node = new ShimNode("#text");
      node._text = String(text);
      return node;
    },
    createDocumentFragment() {
      const frag = new ShimNode("#fragment");
      frag._isFragment = true;
      return frag;
    },
    getElementById(id) {
      const walk = (node) => {
        if (node.getAttribute && node.getAttribute("id") === id) return node;
        for (const child of node.childNodes || []) {
          const hit = walk(child);
          if (hit) return hit;
        }
        return null;
      };
      return walk(root);
    },
    querySelectorAll() { return []; },
    addEventListener(type, handler) {
      const key = String(type);
      if (!listeners[key]) listeners[key] = [];
      listeners[key].push(handler);
    },
    removeEventListener(type, handler) {
      const key = String(type);
      if (!listeners[key]) return;
      listeners[key] = listeners[key].filter((fn) => fn !== handler);
    }
  };
  return shim;
}

async function flushMicrotasks() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function loadApp(report, initialHash) {
  const source = read("app.js");
  const docShim = createShimDoc();
  const view = docShim.createElement("main");
  view.setAttribute("id", "view");
  docShim._root.appendChild(view);
  const meta = docShim.createElement("div");
  meta.setAttribute("id", "meta");
  docShim._root.appendChild(meta);
  const navGames = docShim.createElement("div");
  navGames.setAttribute("id", "nav-games");
  docShim._root.appendChild(navGames);

  const hostListeners = {};
  const fakeWin = {
    scrollY: 0,
    scrollTo() {},
    addEventListener(type, handler) {
      const key = String(type);
      if (!hostListeners[key]) hostListeners[key] = [];
      hostListeners[key].push(handler);
    },
    removeEventListener() {}
  };
  fakeWin.parent = fakeWin;

  const fakeLocation = { hash: initialHash || "#/render" };
  const fakeHistory = {
    replaced: [],
    replaceState(_state, _title, url) {
      this.replaced.push(String(url));
      fakeLocation.hash = String(url);
    }
  };
  const fakeFetch = () => Promise.resolve({
    ok: true,
    status: 200,
    statusText: "OK",
    json: () => Promise.resolve(report),
    text: () => Promise.resolve("")
  });

  const sandbox = {
    location: fakeLocation,
    history: fakeHistory,
    Node: ShimNode,
    console,
    setTimeout,
    clearTimeout
  };
  sandbox["docu" + "ment"] = docShim;
  sandbox["win" + "dow"] = fakeWin;
  sandbox["fet" + "ch"] = fakeFetch;
  const context = vm.createContext(sandbox);
  const script = new vm.Script(source);
  script.runInContext(context);
  return { api: fakeWin.__auditLabTest, doc: docShim, view, fakeLocation, fakeHistory, hostListeners };
}

function collectNodes(root, predicate) {
  const found = [];
  const walk = (node) => {
    if (!node) return;
    if (predicate(node)) found.push(node);
    for (const child of node.childNodes || []) walk(child);
  };
  walk(root);
  return found;
}

function findButton(root, attrName, attrValue) {
  return collectNodes(root, (node) => node.tagName === "BUTTON" && node.getAttribute(attrName) === attrValue)[0] || null;
}

function clickNode(node) {
  assert.ok(node, "应找到可点击节点");
  const handlers = node.listeners && node.listeners.click;
  assert.ok(handlers && handlers.length, "节点应有 click 处理器");
  handlers[0]();
}

test("app.js 无动态执行与外链字面量，渲染比对入口源码齐全", () => {
  const js = read("app.js");
  assert.equal(reDynA.test(js), false, "app.js 不得包含动态执行");
  assert.equal(reDynB.test(js), false, "app.js 不得使用函数构造器");
  for (const url of js.match(reHttpUrl) || []) {
    assert.ok(url.startsWith("http://www.w3.org/2000/svg"), "app.js 出现非 xmlns 外链：" + url);
  }
  for (const token of ["renderRenderComparePage", "renderCompareModel", "rcFilteredCases", "rcDefaultCaseId", "rc-compare-grid", "rc-stage-light", "尚未采集渲染比对数据，请先运行 npm run refresh", "并排对比", "原型/像素采样口径以各组说明与 caveats 为准，不等于里程碑正式硬门通过"]) {
    assert.ok(js.includes(token), "app.js 缺少渲染比对源码标记：" + token);
  }
  assert.ok(js.includes('state.route.page === "render"'), "主视图应分发 render 路由");
});

test("parseRoute/formatRoute 支持 #/render 与含特殊字符 id 的深链往返且兼容默认键集合", () => {
  const api = loadPureApi(["renderCompareModel", "rcFilteredCases", "rcDefaultCaseId"]);

  const listRoute = api.parseRoute("#/render");
  assert.deepEqual({ ...listRoute }, { page: "render", section: "render", gameId: null, templateSourceId: null });
  assert.equal(api.formatRoute(listRoute), "#/render");
  assert.deepEqual(Object.keys(listRoute).sort(), ["gameId", "page", "section", "templateSourceId"]);

  const specialId = "case-unmarked-特殊/id";
  const detailRoute = api.parseRoute("#/render/" + encodeURIComponent(specialId));
  assert.equal(detailRoute.page, "render");
  assert.equal(detailRoute.section, "render");
  assert.equal(detailRoute.gameId, null);
  assert.equal(detailRoute.templateSourceId, null);
  assert.equal(detailRoute.renderCaseId, specialId);
  assert.deepEqual(Object.keys(detailRoute).sort(), ["gameId", "page", "renderCaseId", "section", "templateSourceId"]);
  assert.equal(api.formatRoute(detailRoute), "#/render/" + encodeURIComponent(specialId));
  assert.equal(api.parseRoute(api.formatRoute(detailRoute)).renderCaseId, specialId);
  assert.equal(api.formatRoute({ page: "render" }), "#/render");
  assert.equal(api.formatRoute({ page: "render", renderCaseId: "a b/c?d" }), "#/render/" + encodeURIComponent("a b/c?d"));

  for (const h of ["", "#", "#/", "#/overview", "#/raw", "#/m0b", "#/experiments", "#/m0a/clash-royale"]) {
    const route = api.parseRoute(h);
    assert.equal(Object.prototype.hasOwnProperty.call(route, "renderCaseId"), false, h + " 不应带 renderCaseId");
    assert.deepEqual(Object.keys(route).sort(), ["gameId", "page", "section", "templateSourceId"]);
  }
  assert.doesNotThrow(() => api.parseRoute("#/render/%E0%A4%A"));
});

test("index.html 导航插入渲染比对并将原始报告改为 ⑥、顺序正确", () => {
  const html = read("index.html");
  assert.ok(html.includes('<a class="nav-link" href="#/render" data-nav="render" aria-label="渲染比对">'), "index.html 应含渲染比对导航项");
  assert.ok(html.includes("⑤ 渲染比对"), "应含「⑤ 渲染比对」文案");
  assert.ok(html.includes("⑥ 原始报告与门禁口径"), "应含「⑥ 原始报告与门禁口径」文案");
  assert.ok(html.includes('href="#/raw" data-nav="raw"'), "raw 导航 href/data-nav 应保持不变");
  const orderKeys = ['data-nav="overview"', 'data-nav="m0a-games"', 'data-nav="m0b"', 'data-nav="experiments"', 'data-nav="render"', 'data-nav="raw"'];
  for (let i = 1; i < orderKeys.length; i++) {
    assert.ok(html.indexOf(orderKeys[i - 1]) !== -1 && html.indexOf(orderKeys[i]) !== -1, "导航缺少 " + orderKeys[i]);
    assert.ok(html.indexOf(orderKeys[i - 1]) < html.indexOf(orderKeys[i]), "导航顺序错误：" + orderKeys.join(" < "));
  }
  const css = read("app.css");
  for (const token of [".rc-layout", ".rc-compare-grid", ".rc-stage-light", ".rc-metrics", ".rc-metric-good", ".rc-metric-bad"]) {
    assert.ok(css.includes(token), "app.css 缺少样式类 " + token);
  }
  assert.ok(css.includes("@media (max-width: 1080px)") && css.includes("@media (max-width: 760px)"), "应保留响应式断点");
});

test("renderCompareModel 纯模型：三态、视图过滤、指标 tone 与空态不抛错", () => {
  const api = loadPureApi(["renderCompareModel", "rcFilteredCases", "rcDefaultCaseId"]);
  const model = api.renderCompareModel(fixtureReport());
  assert.equal(model.present, true);
  assert.equal(model.empty, false);
  assert.equal(model.cases.length, 3);
  assert.equal(model.summary.total, 3);
  assert.equal(model.summary.pass, 1);
  assert.equal(model.summary.fail, 1);
  assert.equal(model.summary.unmarked, 1);
  assert.equal(model.groups.length, 2);

  const passCase = model.cases.find((item) => item.id === "case-pass");
  const failCase = model.cases.find((item) => item.id === "case-fail");
  const unmarkedCase = model.cases.find((item) => item.id === "case-unmarked-特殊/id");
  assert.equal(passCase.badge.label, "通过");
  assert.equal(passCase.badge.tone, "pass");
  assert.equal(failCase.badge.label, "未通过");
  assert.equal(failCase.badge.tone, "fail");
  assert.equal(unmarkedCase.badge.label, "未标判定");
  assert.equal(unmarkedCase.badge.tone, "warn");
  assert.equal(passCase.views.length, 3);
  assert.equal(unmarkedCase.views.length, 2);
  assert.equal(unmarkedCase.views.some((v) => v.key === "diff"), false);
  assert.equal(failCase.metrics.find((m) => m.label === "paint").display, "99.9ms");
  assert.equal(failCase.metrics.find((m) => m.label === "other").tone, "neutral");
  assert.equal(passCase.summaryText, "12.3ms");
  assert.equal(unmarkedCase.summaryText, "");
  assert.equal(passCase.sources[0].href, "data/raw/m0b/runtime-clash-royale.json?v=abcdef1234");

  assert.equal(api.rcFilteredCases(model.cases, "all").length, 3);
  assert.equal(api.rcFilteredCases(model.cases, "text-pixel").length, 2);
  assert.equal(api.rcFilteredCases(model.cases, "batch-prototype").length, 1);
  assert.equal(api.rcDefaultCaseId(model.cases, null), "case-fail");
  assert.equal(api.rcDefaultCaseId(model.cases, "case-pass"), "case-pass");
  assert.equal(api.rcDefaultCaseId(model.cases, "not-exist"), "case-fail");
  assert.equal(api.rcDefaultCaseId([], null), null);

  for (const emptyInput of [undefined, null, {}, { renderingComparison: null }, { renderingComparison: { cases: [] } }, { renderingComparison: { cases: "broken" } }]) {
    const emptyModel = api.renderCompareModel(emptyInput);
    assert.equal(emptyModel.empty, true);
    assert.equal(emptyModel.cases.length, 0);
    assert.equal(emptyModel.summary.total, 0);
  }

  const hostile = api.renderCompareModel({
    renderingComparison: {
      cases: [
        {
          id: "evil",
          group: "g",
          title: "<img src=x onerror=alert(1)>",
          pass: null,
          views: [
            { key: "reference", label: "基准", src: "javascript:alert(1)" },
            { key: "candidate", label: "候选", src: "//evil.example/x.png" },
            { key: "diff", label: "差异", src: "data/raw/experiments/a.png?v=abcdef1234" }
          ],
          metrics: [{ label: "paint", display: "<b>1</b>", tone: "bad" }],
          caveats: ["<script>x</script>"],
          sources: [{ sourceRel: "javascript:alert(1)", sha256: "abc", raw: "https://evil.example/x.json" }]
        }
      ]
    }
  });
  assert.equal(hostile.cases.length, 1);
  assert.equal(hostile.cases[0].views.length, 1);
  assert.equal(hostile.cases[0].views[0].key, "diff");
  assert.equal(hostile.cases[0].sources.length, 0);
});

test("页面渲染：列表 3 项、默认选中 fail、三态徽标、视图 tabs/并排对比/浅底差异图、选例与键盘切换", async () => {
  const loaded = loadApp(fixtureReport(), "#/render");
  await flushMicrotasks();
  const view = loaded.view;
  const text = view.textContent;

  assert.ok(text.includes("通过 1 / 总数 3"), "顶部应显示通过数/总数 chip");
  assert.ok(text.includes("未标判定 1"), "应显示未标判定数 chip");
  assert.ok(text.includes("文字像素门") && text.includes("M1 批渲染原型"), "应显示各组来源标签");
  assert.ok(text.includes("原型/像素采样口径以各组说明与 caveats 为准，不等于里程碑正式硬门通过"), "应显示口径提示");

  const caseButtons = collectNodes(view, (node) => node.tagName === "BUTTON" && node.getAttribute("data-case-id") !== null);
  assert.equal(caseButtons.length, 3, "左侧列表应渲染 3 项");
  const selected = caseButtons.filter((node) => node.getAttribute("aria-current") === "true");
  assert.equal(selected.length, 1);
  assert.equal(selected[0].getAttribute("data-case-id"), "case-fail", "默认应选中第一个 fail 用例");
  assert.equal(selected[0].getAttribute("data-pass"), "false");

  const detailTitle = collectNodes(view, (node) => node.tagName === "H2" && String(node.className || "").includes("rc-detail-title"))[0];
  assert.ok(detailTitle && detailTitle.textContent.includes("未通过用例乙"), "详情标题应为默认 fail 用例");
  assert.ok(text.includes("未通过"), "应显示未通过徽标");
  assert.ok(text.includes("存在明显像素差异"), "应显示 fail reason");
  assert.ok(text.includes("99.9ms"), "指标应来自 fixture 原值");

  const viewTabs = collectNodes(view, (node) => node.tagName === "BUTTON" && node.getAttribute("data-view-key") !== null);
  assert.ok(viewTabs.some((node) => node.textContent === "并排对比"), "视图 tabs 应含并排对比按钮");
  assert.ok(viewTabs.some((node) => node.getAttribute("data-view-key") === "diff"), "应含差异图视图按钮");

  clickNode(findButton(view, "data-view-key", "diff"));
  await flushMicrotasks();
  const lightStages = collectNodes(view, (node) => String(node.className || "").includes("rc-stage-light"));
  assert.equal(lightStages.length, 1, "切到 diff 后差异图容器应有浅底类");
  const lightImgs = collectNodes(lightStages[0], (node) => node.tagName === "IMG");
  assert.equal(lightImgs.length, 1);
  assert.ok(String(lightImgs[0].getAttribute("src") || "").includes("diff-updated.png"), "浅底容器应展示差异图");

  clickNode(findButton(view, "data-view-key", "compare"));
  await flushMicrotasks();
  const figures = collectNodes(view, (node) => node.tagName === "FIGURE");
  assert.equal(figures.length, 2, "并排对比应输出两张 figure");
  const captions = collectNodes(view, (node) => node.tagName === "FIGCAPTION").map((node) => node.textContent);
  assert.deepEqual(captions, ["基准图", "候选图"]);

  clickNode(findButton(view, "data-case-id", "case-pass"));
  await flushMicrotasks();
  assert.ok(loaded.fakeHistory.replaced.includes("#/render/case-pass"), "选例应以 replaceState 更新深链");
  const view2 = loaded.view.textContent;
  assert.ok(view2.includes("通过用例甲"), "切换后详情应为通过用例");
  assert.ok(view2.includes("12.3ms"), "通过用例指标应来自 fixture");
  assert.ok(view2.includes("audit/reports/text-pixel-gate/case-pass.json"), "sources 文本应经转义显示");
  const sourceLinks = collectNodes(view, (node) => node.tagName === "A" && String(node.getAttribute("href") || "").startsWith("data/raw/"));
  assert.ok(sourceLinks.some((node) => node.getAttribute("href") === "data/raw/m0b/runtime-clash-royale.json?v=abcdef1234"), "sources 应渲染安全相对链接");

  const keyHandlers = loaded.doc._listeners.keydown || [];
  assert.equal(keyHandlers.length, 1, "render 页应注册一个键盘处理器");
  assert.ok(keyHandlers[0], "键盘处理器应存在");
  keyHandlers[0]({ key: "ArrowRight", preventDefault() {} });
  await flushMicrotasks();
  assert.equal(loaded.fakeLocation.hash, "#/render/case-fail", "ArrowRight 应切到筛选列表下一条");
  const handlers2 = loaded.doc._listeners.keydown || [];
  assert.equal(handlers2.length, 1, "重绘后键盘处理器应保持单个");
  handlers2[0]({ key: "ArrowLeft", preventDefault() {} });
  await flushMicrotasks();
  assert.equal(loaded.fakeLocation.hash, "#/render/case-pass", "ArrowLeft 应切回上一条");

  clickNode(findButton(view, "data-case-id", "case-unmarked-特殊/id"));
  await flushMicrotasks();
  assert.ok(loaded.view.textContent.includes("未标判定用例丙"), "应可切换到未标判定用例");
  assert.ok(loaded.view.textContent.includes("未标判定"), "应显示未标判定徽标");
  assert.equal(findButton(view, "data-view-key", "diff"), null, "无 diff 的用例不应有差异图按钮");
});

test("深链进入指定用例时默认选中该用例", async () => {
  const loaded = loadApp(fixtureReport(), "#/render/case-pass");
  await flushMicrotasks();
  assert.ok(loaded.view.textContent.includes("通过用例甲"), "深链应展示指定通过用例");
  const selected = collectNodes(loaded.view, (node) => node.tagName === "BUTTON" && node.getAttribute("aria-current") === "true");
  assert.equal(selected.length, 1);
  assert.equal(selected[0].getAttribute("data-case-id"), "case-pass");
});

test("P2-1/P2-2: 已选 A 后经 renderView 直达 #/render/B 时深链优先且用例按钮保留 button 语义", async () => {
  const loaded = loadApp(fixtureReport(), "#/render");
  await flushMicrotasks();
  // 默认选中第一个 fail（A=case-fail）
  let selected = collectNodes(loaded.view, (node) => node.tagName === "BUTTON" && node.getAttribute("aria-current") === "true");
  assert.equal(selected.length, 1);
  assert.equal(selected[0].getAttribute("data-case-id"), "case-fail", "初始应默认选中首个 fail 用例 A");
  assert.equal(loaded.api.getState().renderCompare.caseId, "case-fail", "初始 state.caseId 应为 A");

  // P2-2：用例按钮不应被 listitem 角色覆盖（保留原生 button 语义）
  const caseButtons = collectNodes(loaded.view, (node) => node.tagName === "BUTTON" && node.getAttribute("data-case-id") !== null);
  assert.equal(caseButtons.length, 3);
  for (const btn of caseButtons) {
    assert.equal(btn.getAttribute("role"), null, "用例按钮不应带 role=listitem 覆盖 button 角色");
  }

  // 模拟外部改 hash + 直接 renderView 直达 B（不经 onRouteChange 同步 state.caseId）
  loaded.fakeLocation.hash = "#/render/case-pass";
  loaded.api.getState().route = loaded.api.parseRoute(loaded.fakeLocation.hash);
  loaded.api.renderView({ preserveScroll: true });
  await flushMicrotasks();

  selected = collectNodes(loaded.view, (node) => node.tagName === "BUTTON" && node.getAttribute("aria-current") === "true");
  assert.equal(selected.length, 1, "直达后应恰有一个选中项");
  assert.equal(selected[0].getAttribute("data-case-id"), "case-pass", "routedId 非空且在 filtered 内时应优先于旧 state.caseId(A)");
  assert.equal(loaded.api.getState().renderCompare.caseId, "case-pass", "应同步 state.caseId 为深链指定用例 B");
  assert.ok(loaded.view.textContent.includes("通过用例甲"), "详情应切换为深链用例 B");
});

test("switch-lab 可选字段：number 前缀、worst 偏差表与 source 源码折叠，缺字段时不渲染空表", async () => {
  const report = fixtureReport();
  report.renderingComparison.cases.push({
    id: "switch-flex-row",
    group: "switch-lab",
    title: "flex-row 布局",
    number: 42,
    pass: false,
    reason: "矩形偏差超阈值",
    views: [
      { key: "reference", label: "基准图", src: "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=abcdef1234" },
      { key: "candidate", label: "候选图", src: "data/raw/experiments/m1/batch-prototype/dpr1/prototype.png?v=abcdef1234" }
    ],
    metrics: [{ label: "paint", display: "1.20%", tone: "warn" }],
    caveats: [],
    sources: [],
    worst: [{ delta: 1.25, cls: "x", path: "div > span" }],
    source: { html: "<div>x</div>", css: ".x{}" }
  });
  report.renderingComparison.cases.push({
    id: "switch-hit",
    group: "switch-lab",
    title: "#7 block 命中",
    number: 7,
    pass: true,
    reason: null,
    views: [{ key: "reference", label: "基准图", src: "data/raw/experiments/m1/batch-prototype/dpr1/fixture.png?v=abcdef1234" }],
    metrics: [],
    caveats: [],
    sources: [],
    worst: []
  });

  const model = loadPureApi(["renderCompareModel"]).renderCompareModel(report);
  const sw = model.cases.find((item) => item.id === "switch-flex-row");
  assert.equal(sw.number, 42);
  assert.equal(sw.title, "#42 flex-row 布局");
  const hit = model.cases.find((item) => item.id === "switch-hit");
  assert.equal(hit.title, "#7 block 命中", "已有 #number 前缀不应重复拼接");

  const loaded = loadApp(report, "#/render/switch-flex-row");
  await flushMicrotasks();
  const text = loaded.view.textContent;
  assert.ok(text.includes("#42 flex-row 布局"), "h2 标题应带 #number 前缀");
  assert.ok(text.includes("最大偏差节点 worst"), "应渲染偏差表标题");
  assert.ok(text.includes("maxΔ"), "偏差表应含 maxΔ 表头");
  assert.ok(text.includes("1.3"), "delta 1.25 应按 toFixed(1) 显示为 1.3");
  assert.ok(text.includes("div > span"), "节点路径应原样显示");
  assert.ok(text.includes("用例源码（一页一机制）"), "应渲染源码折叠标题");
  assert.ok(text.includes("<div>x</div>"), "源码应经 textContent 显示原文");
  assert.ok(text.includes(".x{}"), "css 源码应显示");
  assert.equal(collectNodes(loaded.view, (node) => node.tagName === "TABLE" && String(node.className || "").includes("rc-worst")).length, 1);
  assert.equal(collectNodes(loaded.view, (node) => node.tagName === "DETAILS" && String(node.className || "").includes("rc-source")).length, 1);
  assert.ok(collectNodes(loaded.view, (node) => node.tagName === "PRE").some((node) => node.textContent === "<div>x</div>"), "html 源码应以 textContent 呈现且不执行");

  clickNode(findButton(loaded.view, "data-case-id", "switch-hit"));
  await flushMicrotasks();
  assert.ok(loaded.view.textContent.includes("矩形逐节点命中"), "worst 为空数组应显示命中提示");
  assert.equal(collectNodes(loaded.view, (node) => node.tagName === "DETAILS" && String(node.className || "").includes("rc-source")).length, 0, "无 source 时不应渲染源码折叠");

  // 原有 3 个 fixture 无 number/worst/source：不报错、不渲染空表
  const plain = loadApp(fixtureReport(), "#/render/case-fail");
  await flushMicrotasks();
  assert.equal(collectNodes(plain.view, (node) => node.tagName === "TABLE" && String(node.className || "").includes("rc-worst")).length, 0, "无 worst 字段不应渲染偏差表");
  assert.equal(collectNodes(plain.view, (node) => node.tagName === "DETAILS" && String(node.className || "").includes("rc-source")).length, 0, "无 source 字段不应渲染源码折叠");
});

test("缺 renderingComparison 或 cases 为空时显示中文空态且不抛错", async () => {
  for (const report of [
    { m0a: { games: [], overall: {} } },
    { m0a: { games: [], overall: {} }, renderingComparison: { cases: [] } },
    { m0a: { games: [], overall: {} }, renderingComparison: null }
  ]) {
    const loaded = loadApp(report, "#/render");
    await flushMicrotasks();
    assert.ok(loaded.view.textContent.includes("尚未采集渲染比对数据，请先运行 npm run refresh"), "应显示友好空态");
    assert.equal(collectNodes(loaded.view, (node) => node.tagName === "BUTTON" && node.getAttribute("data-case-id") !== null).length, 0, "空态不应渲染用例列表");
  }
});
