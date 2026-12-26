import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const STATIC_FILES = ["index.html", "app.css", "app.js", "cover.js", "cover.svg"];
export const UI_FILES = ["index.html", "app.css", "app.js"];
export const VERSIONED_FILES = ["app.css", "app.js", "cover.js"];

export function contentVersion(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);
}

export function rewriteAssetVersions(html, siteDir) {
  let output = html;
  for (const name of VERSIONED_FILES) {
    const file = path.join(siteDir, name);
    if (!existsSync(file)) continue;
    const escaped = name.replaceAll(".", "\\.");
    const pattern = new RegExp("(^|[^A-Za-z0-9._-])(" + escaped + ")\\?v=[^\"'\\s<>]*", "g");
    output = output.replace(pattern, "$1$2?v=" + contentVersion(file));
  }
  return output;
}

function isRawPointer(value) {
  return typeof value === "string" && value.startsWith("data/") && !value.startsWith("data/report.json");
}

function validateOneRawPointer(value, siteDir) {
  const relative = value.split("?")[0];
  if (relative.startsWith("/") || relative.includes("\\") || /^[A-Za-z]:[\\/]/.test(relative) || relative.split("/").includes("..")) {
    throw new Error("report.json 的 raw 指针必须是 data/ 下的相对路径：" + value);
  }
  if (!existsSync(path.join(siteDir, ...relative.split("/")))) {
    throw new Error("report.json 的 raw 指针指向不存在的文件：" + value + "；请重新运行 npm run refresh");
  }
}

function collectRawPointers(report) {
  const pointers = [];
  const seen = new Set();
  const push = (value) => {
    if (typeof value !== "string" || value.length === 0) return;
    if (seen.has(value)) return;
    seen.add(value);
    pointers.push(value);
  };

  const m0aRaw = report && report.m0a && report.m0a.raw;
  if (m0aRaw && typeof m0aRaw === "object") {
    for (const value of Object.values(m0aRaw)) {
      if (typeof value === "string" && value.length > 0) push(value);
    }
  }

  const visitRawMap = (node) => {
    if (typeof node === "string") {
      if (isRawPointer(node)) push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(visitRawMap);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const value of Object.values(node)) visitRawMap(value);
  };

  if (report.m0b && typeof report.m0b === "object") {
    if (report.m0b.raw) visitRawMap(report.m0b.raw);
    if (report.m0b.source) visitRawMap(report.m0b.source);
    if (report.m0b.games) visitRawMap(report.m0b.games);
  }

  if (Array.isArray(report.experiments)) {
    for (const item of report.experiments) {
      if (!item || typeof item !== "object") continue;
      if (Array.isArray(item.artifacts)) visitRawMap(item.artifacts);
      if (Array.isArray(item.artifactSources)) {
        for (const src of item.artifactSources) {
          if (src && typeof src === "object" && typeof src.raw === "string") push(src.raw);
        }
      }
      if (item.images && typeof item.images === "object") visitRawMap(item.images);
      if (item.raw && typeof item.raw === "object") visitRawMap(item.raw);
    }
  }

  if (report.renderingComparison && typeof report.renderingComparison === "object") {
    visitRawMap(report.renderingComparison);
  }

  return pointers;
}

function validateRawPointers(report, siteDir) {
  const pointers = collectRawPointers(report);
  for (const value of pointers) validateOneRawPointer(value, siteDir);
  return pointers;
}

export function buildSite({ root, warn = () => {} } = {}) {
  if (typeof root !== "string" || root.length === 0) {
    throw new Error("buildSite 需要 root（audit-lab 根目录）");
  }
  const reportPath = path.join(root, "data", "report.json");
  if (!existsSync(reportPath)) {
    throw new Error("缺少 data/report.json：先运行 npm run refresh 生成数据（数据源为 ../audit/reports/m0a/m0a-results.json）");
  }

  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (error) {
    throw new Error("data/report.json 不是合法 JSON：" + error.message);
  }
  if (report === null || typeof report !== "object" || Array.isArray(report) || typeof report.schemaVersion !== "string" || report.schemaVersion.length === 0) {
    throw new Error("data/report.json 缺少 schemaVersion；请重新运行 npm run refresh");
  }

  const siteDir = path.join(root, "site");
  const dataDir = path.join(root, "data");
  rmSync(siteDir, { recursive: true, force: true });
  mkdirSync(siteDir, { recursive: true });

  const warnings = [];
  const note = (message) => {
    warnings.push(message);
    warn(message);
  };

  const copiedStaticFiles = [];
  const missingStaticFiles = [];
  for (const file of STATIC_FILES) {
    const from = path.join(root, file);
    if (existsSync(from)) {
      cpSync(from, path.join(siteDir, file));
      copiedStaticFiles.push(file);
      continue;
    }
    missingStaticFiles.push(file);
    if (UI_FILES.includes(file)) {
      note("M18 阶段看板 UI 尚未落地（M19 实现 index.html/app.css/app.js），跳过 " + file);
    } else {
      note("缺少静态文件，跳过 " + file);
    }
  }

  cpSync(dataDir, path.join(siteDir, "data"), { recursive: true });

  const indexPath = path.join(siteDir, "index.html");
  if (existsSync(indexPath)) {
    const html = readFileSync(indexPath, "utf8");
    writeFileSync(indexPath, rewriteAssetVersions(html, siteDir), "utf8");
  }

  const rawPointers = validateRawPointers(report, siteDir);

  const games = Array.isArray(report.m0a && report.m0a.games) ? report.m0a.games.length : 0;
  const overall = report.m0a && report.m0a.overall;
  const templateGroups = overall && overall.coverageByKey && overall.coverageByKey.templateSourceId && overall.coverageByKey.templateSourceId.estimated
    ? overall.coverageByKey.templateSourceId.estimated.groupCount
    : 0;
  const assignments = overall && overall.innerHtmlTotals ? overall.innerHtmlTotals.innerHtmlAssignmentCount : 0;
  const reportBytes = statSync(path.join(siteDir, "data", "report.json")).size;

  return {
    siteDir,
    copiedStaticFiles,
    missingStaticFiles,
    warnings,
    rawPointers,
    games,
    templateGroups,
    assignments,
    reportBytes
  };
}
