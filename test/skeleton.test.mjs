import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");
const read = (relative) => readFileSync(path.join(pkgRoot, relative), "utf8");

test("package.json：audit-lab 标识、零依赖与三条脚本", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.name, "audit-lab");
  assert.equal(pkg.version, "0.1.0");
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, "module");
  assert.deepEqual(pkg.scripts, {
    refresh: "node tools/refresh.mjs",
    build: "node tools/build.mjs",
    test: "node --test"
  });
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    assert.equal(pkg[field], undefined, field + " 必须为空（零依赖）");
  }
});

test("lowpoly.json：对齐 schema 必填字段与看板元数据", () => {
  const meta = JSON.parse(read("lowpoly.json"));
  assert.equal(meta.id, "audit-lab");
  assert.match(meta.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(meta.title, "Audit 实验看板");
  assert.equal(meta.subtitle, "组件 IR · 模板覆盖 · 门禁与实测");
  assert.ok(typeof meta.description === "string" && meta.description.length >= 1 && meta.description.length <= 240);
  assert.ok(["playable", "wip", "coming-soon"].includes(meta.status));
  assert.equal(meta.entry, "index.html");
  assert.equal(meta.cover, "cover.svg");
  assert.ok(["#35e0ff", "#b18cff"].includes(meta.accent));
  assert.equal(meta.order, 91);
  assert.equal(meta.repo, "https://github.com/Fzcpp/audit-lab");
  assert.ok(meta.title.length <= 40);
  assert.ok(meta.subtitle.length <= 80);
  assert.ok(Array.isArray(meta.tags) && meta.tags.length <= 6);
  for (const tag of meta.tags) {
    assert.ok(typeof tag === "string" && tag.length >= 1 && tag.length <= 12);
  }
  if (["playable", "wip"].includes(meta.status)) {
    assert.equal(typeof meta.entry, "string");
  }
});

test("看板 UI 文件已落地（index.html/app.css/app.js 存在且结构完整、仅引用本地白名单资源）", () => {
  for (const file of ["index.html", "app.css", "app.js"]) {
    assert.ok(existsSync(path.join(pkgRoot, file)), file + " 应已实现并存在");
    assert.ok(read(file).trim().length > 0, file + " 不应为空");
  }

  const html = read("index.html");
  assert.match(html, /<html\s+lang="zh-CN"/);
  assert.match(html, /<title>[^<]*Audit 实验看板[^<]*<\/title>/);
  assert.match(html, /<header\s+class="bar"/);
  assert.match(html, /组件 IR · 模板覆盖 · 门禁与实测 · 基准 原版 Chrome/);
  for (const id of ["meta", "exit-btn", "view", "nav"]) {
    assert.ok(new RegExp("id=\"" + id + "\"").test(html), "index.html 应包含 id=\"" + id + "\"");
  }

  const urls = [];
  for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) urls.push(match[1]);
  assert.ok(urls.length >= 3, "index.html 应声明样式与脚本引用");
  for (const url of urls) {
    const allowed =
      /^app\.css\?v=[a-f0-9]{10}$/.test(url) ||
      /^(?:app|cover)\.js\?v=[a-f0-9]{10}$/.test(url) ||
      url === "cover.svg" ||
      /^#\/(?:overview|m0a|m0b|experiments|render|raw)?$/.test(url);
    assert.ok(allowed, "index.html 包含非白名单链接：" + url);
  }
});

test("cover.svg：128×128 深色圆角底 + 青紫渐变 + 模板/槽位几何", () => {
  const svg = read("cover.svg");
  assert.match(svg, /viewBox="0 0 128 128"/);
  assert.match(svg, /<svg[^>]*width="128"[^>]*height="128"/);
  assert.match(svg, /<rect width="128" height="128" rx="28"/);
  assert.match(svg, /#0b0f14/);
  assert.match(svg, /#35e0ff/);
  assert.match(svg, /#b18cff/);
  assert.match(svg, /<linearGradient/);
  assert.match(svg, /stroke="url\(#/);
});

test(".gitignore：忽略依赖与构建产物，data/ 与 tools/ 不被忽略", () => {
  const lines = read(".gitignore").split(/\r?\n/).map((line) => line.trim());
  assert.ok(lines.includes("node_modules/"));
  assert.ok(lines.includes("site/"));
  assert.ok(lines.includes("*.log"));
  assert.equal(lines.includes("data/") || lines.includes("data"), false);
  assert.equal(lines.includes("tools/") || lines.includes("tools"), false);
});

test(".gitattributes：统一 LF（text=auto eol=lf）与二进制规则", () => {
  const text = read(".gitattributes");
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  assert.ok(lines.includes("* text=auto eol=lf"), "必须声明 * text=auto eol=lf");
  assert.ok(lines.includes("*.png binary"), "必须声明 *.png binary");
  assert.equal(text.includes("\r"), false, ".gitattributes 自身应为 LF");
});

test("文档与已生成数据齐全，docs 覆盖关键约定", () => {
  for (const relative of [
    "README.md",
    "AGENTS.md",
    "DATA-CONTRACT.md",
    ".gitattributes",
    "cover.js",
    "tools/refresh.mjs",
    "tools/build.mjs",
    "tools/lib/refresh.mjs",
    "tools/lib/report.mjs",
    "tools/lib/build.mjs",
    "data/report.json",
    "data/raw/m0a-results.json",
    "data/raw/M0A-REPORT.md"
  ]) {
    assert.ok(existsSync(path.join(pkgRoot, relative)), relative + " 应存在");
  }

  const readme = read("README.md");
  for (const keyword of ["npm run refresh", "npm run build", "npm test", "M0a", "M0b", "switch-lab", "公开", "gitmodules", "audit/reports"]) {
    assert.ok(readme.includes(keyword), "README.md 应说明：" + keyword);
  }

  const agents = read("AGENTS.md");
  for (const keyword of ["audit-lab", "纯 Node", "pathspec", "worktree", "审计", "token"]) {
    assert.ok(agents.includes(keyword), "AGENTS.md 应约定：" + keyword);
  }

  const contract = read("DATA-CONTRACT.md");
  for (const keyword of ["audit-lab-1", "m0a", "phases", "experiments", "source", "raw", "M0b", "LF", "normalizeTextToLf", ".gitattributes"]) {
    assert.ok(contract.includes(keyword), "DATA-CONTRACT.md 应定义：" + keyword);
  }
});
