#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HELP_TEXT, parseCliArgs, refresh, resolveAuditRoot, resolveSwitchLabRoot } from "./lib/refresh.mjs";
import { isMainModule } from "./lib/util.mjs";

if (isMainModule(import.meta.url)) {
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error("[audit-lab] " + error.message);
    process.exit(1);
  }

  if (args.help) {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  try {
    const auditRoot = resolveAuditRoot({
      cliValue: args.auditRoot,
      envValue: process.env.AUDIT_ROOT,
      packageRoot
    });
    const switchLabRoot = resolveSwitchLabRoot({
      cliValue: args.switchLabRoot,
      envValue: process.env.SWITCH_LAB_ROOT,
      packageRoot
    });
    const result = refresh({ packageRoot, auditRoot, switchLabRoot });
    const { report } = result;
    const overall = report.m0a.overall;
    const templateGroups = overall.coverageByKey.templateSourceId.estimated.groupCount;
    const relative = (target) => path.relative(packageRoot, target).split(path.sep).join("/");
    console.log(
      "[audit-lab] 刷新完成：" + report.m0a.games.length + " 游戏 · "
      + overall.innerHtmlTotals.innerHtmlAssignmentCount + " 赋值点 · "
      + templateGroups + " 模板组 · 统一门 " + overall.m0aConclusion.verdictCode
    );
    console.log("[audit-lab] 数据源：" + relative(path.join(auditRoot, "reports", "m0a", "m0a-results.json")));
    console.log("[audit-lab] 写入：" + relative(result.reportPath) + "（" + result.reportBytes + " 字节）");
    console.log("[audit-lab] raw：" + report.m0a.raw.json + " · " + report.m0a.raw.md);
    if (report.m0b) {
      console.log("[audit-lab] m0b：" + (report.m0b.evidenceStatus || "unknown") + "（已采 JSON " + (report.m0b.aggregate ? report.m0b.aggregate.measuredGames : 0) + "/2）");
    }
    if (Array.isArray(report.experiments) && report.experiments.length > 0) {
      console.log("[audit-lab] experiments：" + report.experiments.map((item) => item.id + "=" + item.status).join(" · "));
    }
    if (report.renderingComparison) {
      const s = report.renderingComparison.summary;
      console.log("[audit-lab] 渲染比对：" + s.groupCount + " 组 · 共 " + s.total + " 条（通过 " + s.pass + " · 未通过 " + s.fail + " · 未判定 " + s.unmarked + "）");
    }
  } catch (error) {
    console.error("[audit-lab] " + error.message);
    process.exit(1);
  }
}
