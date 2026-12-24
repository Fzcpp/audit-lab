#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./lib/build.mjs";
import { isMainModule } from "./lib/util.mjs";

if (isMainModule(import.meta.url)) {
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  try {
    const summary = buildSite({
      root: packageRoot,
      warn: (message) => console.warn("[audit-lab] 警告：" + message)
    });
    const reportKb = Math.max(1, Math.round(summary.reportBytes / 1024));
    console.log(
      "[audit-lab] site 就绪：" + summary.games + " 游戏 · "
      + summary.templateGroups + " 模板组 · "
      + summary.assignments + " 赋值点 · report " + reportKb + "KB"
    );
  } catch (error) {
    console.error("[audit-lab] " + error.message);
    process.exit(1);
  }
}
