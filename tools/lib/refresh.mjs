import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildReport, extendReportWithExtra, validateM0aResults } from "./report.mjs";
import { collectExtraReports } from "./extra-reports.mjs";
import { normalizeTextToLf } from "./util.mjs";

export const HELP_TEXT = [
  "audit-lab 数据刷新（纯 Node 内置模块，零依赖，不联网、不启浏览器）",
  "",
  "用法：",
  "  node tools/refresh.mjs [--audit-root <dir>] [--switch-lab-root <dir>] [--help]",
  "",
  "参数：",
  "  --audit-root <dir>       指定 audit 仓库根目录（需含 reports/m0a/m0a-results.json、",
  "                           reports/m0a/M0A-REPORT.md、typora-baseline.json）",
  "  --switch-lab-root <dir>  指定 switch-lab 仓库根目录（含 data/report.json 判定集与逐例三图；",
  "                           渲染比对 switch-lab 组可选源，缺失时该组跳过）",
  "  --help, -h               显示本帮助",
  "",
  "解析优先级：",
  "  --audit-root > 环境变量 AUDIT_ROOT > 默认 path.resolve(<audit-lab>, \"..\", \"audit\")",
  "  --switch-lab-root > 环境变量 SWITCH_LAB_ROOT > 默认探测 ../games/switch-lab、../switch-lab（首个含 data/report.json 者）",
  "",
  "可选扩展源（存在才接入；缺失时不改变基础输出字节）：",
  "  reports/m0b/runtime-clash-royale.json、runtime-boxhead.json、M0B-RUNTIME-REPORT.md",
  "  reports/m1/BATCH-PROTOTYPE-REPORT.md、batch-prototype.json 及 batch-prototype/** 图片",
  "  reports/mountir/mountir-results.json（及 reports/mountir/ 下报告与图片）",
  "  reports/divergences/results.json、reports/baseline/c8b2f04-four-blocks.json",
  "  reports/text-pixel-gate/text-pixel-gate-results.json、TEXT-PIXEL-GATE-REPORT.md 及目录内 PNG",
  "  reports/remote-verify/linux-chromium-results.json、REMOTE-VERIFY-REPORT.md",
  "  reports/ms1/ms1-audit-results.json、MS1-AUDIT-REPORT.md",
  "  reports/dom-p0/dom-p0-results.json、DOM-P0-DIFF-REPORT.md（可选独立源，源 JSON 存在才追加）",
  "  reports/gl-gate/gl-gate-verify.json、GL-GATE-VERIFY-REPORT.md（可选独立源）",
  "  reports/lk2-prebake/lk2-prebake-results.json、LK2-PREBAKE-REPORT.md、manifest.json（不含 bin/*.air1）",
  "  reports/state-patches/state-patches-results.json、STATE-PATCHES-REPORT.md（不含 air1/ 二进制）",
  "  reports/font-bake/font-bake-results.json、FONT-BAKE-REPORT.md、font-bake-manifest.json（不含 *.fbm1）",
  "  reports/pixel-gates/pixel-gates-results.json、PIXEL-GATES-REPORT.md 及 dpr 与 updated 下 PNG（渲染比对）",
  "  reports/m1/batch-prototype.json 中 screenshots 引用的 fixture/prototype/diff PNG（渲染比对）",
  "",
  "渲染比对 renderingComparison（可选顶层字段，schemaVersion 仍 audit-lab-1）：",
  "  汇总文字像素门、像素门 base/updated、M1 批原型与 switch-lab 判定集（typora 对拍原版 Chrome）的逐项对拍图与真实指标；",
  "  缺源分组优雅跳过，全部渲染源缺失时不出现该字段（纯 M0a 字节兼容不变）",
  "",
  "产物：",
  "  data/report.json               规范化看板数据（schemaVersion = audit-lab-1）",
  "  data/raw/m0a-results.json      源审计结果原样副本",
  "  data/raw/M0A-REPORT.md         源审计报告原样副本",
  "  data/raw/m0b/...               M0b 源报告原样副本（存在时）",
  "  data/raw/experiments/...       各额外实验源原始文件与图片（存在时；新增 5 条源只复制指定 JSON/MD，不含二进制）",
  "  data/raw/render-compare/...    渲染比对新增 PNG（像素门 base/updated、switch-lab 逐例三图；文字门与批原型复用 experiments 下已有副本）"
].join("\n");

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;

export function parseCliArgs(argv = []) {
  let auditRoot = null;
  let switchLabRoot = null;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--audit-root") {
      const value = argv[index + 1];
      if (!isNonEmptyString(value) || value.startsWith("--")) {
        throw new Error("--audit-root 缺少目录参数（用 --help 查看用法）");
      }
      auditRoot = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--audit-root=")) {
      const value = arg.slice("--audit-root=".length);
      if (!isNonEmptyString(value)) {
        throw new Error("--audit-root 缺少目录参数（用 --help 查看用法）");
      }
      auditRoot = value;
      continue;
    }
    if (arg === "--switch-lab-root") {
      const value = argv[index + 1];
      if (!isNonEmptyString(value) || value.startsWith("--")) {
        throw new Error("--switch-lab-root 缺少目录参数（用 --help 查看用法）");
      }
      switchLabRoot = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--switch-lab-root=")) {
      const value = arg.slice("--switch-lab-root=".length);
      if (!isNonEmptyString(value)) {
        throw new Error("--switch-lab-root 缺少目录参数（用 --help 查看用法）");
      }
      switchLabRoot = value;
      continue;
    }
    throw new Error("未知参数：" + arg + "（用 --help 查看用法）");
  }
  return { auditRoot, switchLabRoot, help };
}

export function resolveAuditRoot({ cliValue = null, envValue = null, packageRoot } = {}) {
  if (!isNonEmptyString(packageRoot)) throw new Error("resolveAuditRoot 需要 packageRoot");
  if (isNonEmptyString(cliValue)) return path.resolve(cliValue);
  if (isNonEmptyString(envValue)) return path.resolve(envValue);
  return path.resolve(packageRoot, "..", "audit");
}

export function resolveSwitchLabRoot({ cliValue = null, envValue = null, packageRoot } = {}) {
  if (!isNonEmptyString(packageRoot)) throw new Error("resolveSwitchLabRoot 需要 packageRoot");
  if (isNonEmptyString(cliValue)) return path.resolve(cliValue);
  if (isNonEmptyString(envValue)) return path.resolve(envValue);
  const candidates = [
    path.resolve(packageRoot, "..", "games", "switch-lab"),
    path.resolve(packageRoot, "..", "switch-lab")
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "data", "report.json"))) return candidate;
  }
  return null;
}

export function loadM0aSources(auditRoot) {
  const reportDir = path.join(auditRoot, "reports", "m0a");
  const reportJsonPath = path.join(reportDir, "m0a-results.json");
  const reportMdPath = path.join(reportDir, "M0A-REPORT.md");
  const baselinePath = path.join(auditRoot, "typora-baseline.json");

  if (!existsSync(reportJsonPath)) {
    throw new Error("找不到 m0a 审计结果：" + reportJsonPath + "；用 --audit-root 指定 audit 根目录，或设置环境变量 AUDIT_ROOT");
  }
  if (!existsSync(reportMdPath)) {
    throw new Error("找不到 m0a 审计报告：" + reportMdPath + "；应与 m0a-results.json 位于同一目录");
  }
  if (!existsSync(baselinePath)) {
    throw new Error("找不到 typora 基线清单：" + baselinePath + "；无法读取 typoraBaselineCommit");
  }

  // 文本源统一规范化为 LF 后再求 sha256 / 生成 ?v= / 写出 raw，保证 Windows 与 Linux 检出字节一致。
  const jsonBytes = Buffer.from(normalizeTextToLf(readFileSync(reportJsonPath)), "utf8");
  const mdBytes = Buffer.from(normalizeTextToLf(readFileSync(reportMdPath)), "utf8");
  let results;
  try {
    results = JSON.parse(jsonBytes.toString("utf8"));
  } catch (error) {
    throw new Error("m0a-results.json 不是合法 JSON：" + reportJsonPath + "（" + error.message + "）");
  }
  let baseline;
  try {
    baseline = JSON.parse(normalizeTextToLf(readFileSync(baselinePath)));
  } catch (error) {
    throw new Error("typora-baseline.json 不是合法 JSON：" + baselinePath + "（" + error.message + "）");
  }

  validateM0aResults(results);
  if (!isObject(baseline) || !isNonEmptyString(baseline.commit)) {
    throw new Error("typora-baseline.json 缺少 commit 字段：" + baselinePath);
  }

  return {
    results,
    jsonBytes,
    mdBytes,
    baseline,
    typoraBaselineCommit: baseline.commit,
    reportJsonPath,
    reportMdPath,
    baselinePath
  };
}

export function computeLatestReportDate(m0aResults, extra) {
  const dates = [];
  const pushFrom = (obj) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
    for (const key of ["generatedAt", "startedAt", "finishedAt", "capturedAt", "updatedAt"]) {
      const v = obj[key];
      if (typeof v === "string") {
        const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
        if (m) dates.push(m[1]);
      }
    }
  };
  let hasExtraDate = false;
  if (extra && extra.rawFiles && typeof extra.rawFiles.forEach === "function") {
    extra.rawFiles.forEach((bytes, rawRel) => {
      if (typeof rawRel !== "string" || !rawRel.endsWith(".json")) return;
      try {
        const before = dates.length;
        pushFrom(JSON.parse(Buffer.isBuffer(bytes) ? bytes.toString("utf8") : String(bytes)));
        if (dates.length > before) hasExtraDate = true;
      } catch {
        // 非对象或无顶层时间戳的原始 JSON 跳过，不影响刷新
      }
    });
  }
  if (!hasExtraDate) return null;
  pushFrom(m0aResults);
  if (!dates.length) return null;
  return dates.sort()[dates.length - 1];
}

export function refresh({ packageRoot, auditRoot, switchLabRoot = null }) {
  if (!isNonEmptyString(packageRoot)) throw new Error("refresh 需要 packageRoot");
  if (!isNonEmptyString(auditRoot)) throw new Error("refresh 需要 auditRoot");

  const sources = loadM0aSources(auditRoot);
  // audit/ 在不同检出中可能是普通目录或独立检出，拿不到稳定且跨环境一致的 commit；
  // 为满足输出字节确定性，这里固定写 null（sourceResultSha256 已锁定源数据版本）。
  const auditCommit = null;
  const baseReport = buildReport({
    results: sources.results,
    jsonBytes: sources.jsonBytes,
    mdBytes: sources.mdBytes,
    typoraBaselineCommit: sources.typoraBaselineCommit,
    auditCommit
  });

  const extra = collectExtraReports(auditRoot, { switchLabRoot });
  const report = extendReportWithExtra(baseReport, extra);
  const latestReportDate = computeLatestReportDate(sources.results, extra);
  if (latestReportDate) {
    report.latestReportDate = latestReportDate;
    report.latestReportDatePolicy = "latestReportDate 取本次收集各源报告 JSON 顶层时间戳的最大日期 YYYY-MM-DD（generatedAt 仍取 m0a 日期），不使用运行期时钟，同源重复刷新字节一致";
  }

  const dataDir = path.join(packageRoot, "data");
  const rawDir = path.join(dataDir, "raw");
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(rawDir, { recursive: true });
  writeFileSync(path.join(rawDir, "m0a-results.json"), sources.jsonBytes);
  writeFileSync(path.join(rawDir, "M0A-REPORT.md"), sources.mdBytes);
  for (const [rawRel, bytes] of extra.rawFiles) {
    const target = path.join(rawDir, ...rawRel.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }

  const reportPath = path.join(dataDir, "report.json");
  const jsonText = JSON.stringify(report, null, 2) + "\n";
  writeFileSync(reportPath, jsonText, "utf8");

  return {
    auditRoot,
    dataDir,
    rawDir,
    reportPath,
    report,
    reportBytes: Buffer.byteLength(jsonText, "utf8")
  };
}
