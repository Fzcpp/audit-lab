import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(testDir, "..");

function collectMjs(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectMjs(full));
    else if (entry.name.endsWith(".mjs")) files.push(full);
  }
  return files.sort();
}

const scannedFiles = [
  ...collectMjs(path.join(pkgRoot, "tools")),
  ...collectMjs(path.join(pkgRoot, "test"))
].sort();

test("扫描范围覆盖 tools 与 test 的 .mjs 文件", () => {
  assert.ok(scannedFiles.length >= 8, "至少应扫描 6 个工具文件与 4 个测试文件");
  const relative = scannedFiles.map((file) => path.relative(pkgRoot, file).split(path.sep).join("/"));
  for (const expected of [
    "tools/refresh.mjs",
    "tools/build.mjs",
    "tools/lib/refresh.mjs",
    "tools/lib/report.mjs",
    "tools/lib/build.mjs",
    "tools/lib/util.mjs",
    "test/refresh.test.mjs",
    "test/build.test.mjs",
    "test/skeleton.test.mjs",
    "test/source-scan.test.mjs"
  ]) {
    assert.ok(relative.includes(expected), "扫描列表缺少 " + expected);
  }
});

test("tools 与 test 不含动态代码执行或浏览器 API 字面量", () => {
  const banned = [
    { label: "dynamic-code-a", re: new RegExp("\\b" + "ev" + "al\\s*\\(") },
    { label: "dynamic-code-b", re: new RegExp("\\bnew\\s+" + "Func" + "tion\\b") },
    { label: "dynamic-code-c", re: new RegExp("\\b" + "require" + "\\s*\\(") },
    { label: "browser-global-a", re: new RegExp("\\b" + "win" + "dow\\b") },
    { label: "browser-global-b", re: new RegExp("\\b" + "docu" + "ment\\b") },
    { label: "browser-storage-a", re: new RegExp("\\b" + "local" + "Storage\\b") },
    { label: "browser-storage-b", re: new RegExp("\\b" + "session" + "Storage\\b") },
    { label: "browser-request-a", re: new RegExp("\\b" + "XMLHttp" + "Request\\b") },
    { label: "browser-request-b", re: new RegExp("\\b" + "fet" + "ch\\s*\\(") },
    { label: "browser-socket", re: new RegExp("\\b" + "Web" + "Socket\\b") },
    { label: "browser-global-c", re: new RegExp("\\b" + "navi" + "gator\\b") },
    { label: "clock", re: new RegExp("\\b" + "Date" + "\\.now\\b|\\bnew\\s+" + "Date\\b") },
    { label: "random", re: new RegExp("\\b" + "Math" + "\\.random\\b") }
  ];

  for (const file of scannedFiles) {
    const text = readFileSync(file, "utf8");
    const relative = path.relative(pkgRoot, file).split(path.sep).join("/");
    for (const rule of banned) {
      assert.equal(rule.re.test(text), false, relative + " 命中禁用模式：" + rule.label);
    }
  }
});

test("tools 与 test 只导入 node: 内置模块与相对路径（零第三方依赖）", () => {
  const importPattern = /import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
  for (const file of scannedFiles) {
    const text = readFileSync(file, "utf8");
    const relative = path.relative(pkgRoot, file).split(path.sep).join("/");
    for (const match of text.matchAll(importPattern)) {
      const specifier = match[1];
      const allowed = specifier.startsWith("node:") || specifier.startsWith("./") || specifier.startsWith("../");
      assert.ok(allowed, relative + " 使用了非内置/非相对导入：" + specifier);
    }
  }
});
