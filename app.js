(function () {
  "use strict";

  // === PURE_FUNCTIONS_START ===
  const KEY_LABELS = {
    templateSourceId: "templateSourceId（源码模板位置）",
    componentShapeKey: "componentShapeKey（组件形态签名哈希）",
    tagShapeKey: "tagShapeKey（纯 tag 骨架旧口径）"
  };
  const WEIGHT_LABELS = {
    estimated: "主估算 estimated（骨架×估算实例数）",
    occurrence: "出现次数 occurrence（不加循环外推）",
    lowerBound: "保守下界 lowerBound（每片段按 1 实例）"
  };
  const WEIGHT_SHORT_LABELS = {
    estimated: "主估算 estimated",
    occurrence: "出现次数 occurrence",
    lowerBound: "保守下界 lowerBound"
  };
  const SLOT_META = [
    ["TextSlot", "T", "文本插值"],
    ["AttrSlot", "A", "属性插值"],
    ["ClassSlot", "C", "class 插值"],
    ["StyleSlot", "S", "style 插值"],
    ["FragmentSlot", "F", "HTML 片段插值"]
  ];
  const VERDICT_BADGE_CLASS = {
    "continue-component-ir": "pass",
    "shrink-to-reconcile-batching": "fail",
    "gray-zone": "warn"
  };

  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPct(ratio, digits) {
    if (ratio === null || ratio === undefined || ratio === "") return "—";
    const n = Number(ratio);
    if (!Number.isFinite(n)) return "—";
    const d = Number.isInteger(digits) && digits >= 0 && digits <= 6 ? digits : 2;
    const clamped = Math.min(100, Math.max(0, n * 100));
    return clamped.toFixed(d) + "%";
  }

  function formatNum(value) {
    if (value === null || value === undefined || value === "") return "—";
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return n.toLocaleString("en-US");
  }

  function coverageTone(ratio) {
    if (ratio === null || ratio === undefined || ratio === "") return "unknown";
    const n = Number(ratio);
    if (!Number.isFinite(n)) return "unknown";
    if (n >= 0.6) return "high";
    if (n >= 0.5) return "mid";
    return "low";
  }

  function statusTone(status) {
    if (status === "done" || status === "pass" || status === "passed") return "done";
    if (status === "warn" || status === "in-progress" || status === "gray") return "warn";
    if (status === "fail" || status === "failed" || status === "blocked") return "fail";
    return "pending";
  }

  function shortSha(value, length) {
    if (typeof value !== "string" || !value) return "—";
    return value.slice(0, length || 12);
  }

  function stripQuery(pointer) {
    if (typeof pointer !== "string") return "";
    return pointer.split("?")[0];
  }

  function safeRawHref(pointer) {
    const clean = stripQuery(pointer);
    if (!/^data\/raw\/[A-Za-z0-9._-]+$/.test(clean)) return "#";
    if (typeof pointer === "string" && /\?v=[a-f0-9]{4,64}$/.test(pointer)) return pointer;
    return clean;
  }

  function safeLabAssetHref(pointer) {
    if (typeof pointer !== "string" || !pointer) return "#";
    if (pointer.indexOf("\\") !== -1 || pointer.indexOf("\0") !== -1) return "#";
    if (pointer.charAt(0) === "/" || /^[A-Za-z]:/.test(pointer)) return "#";
    const qIndex = pointer.indexOf("?");
    const clean = qIndex === -1 ? pointer : pointer.slice(0, qIndex);
    const query = qIndex === -1 ? "" : pointer.slice(qIndex);
    if (query !== "" && !/^\?v=[a-f0-9]{4,64}$/.test(query)) return "#";
    if (!/^data\/raw\/[A-Za-z0-9._/-]+$/.test(clean)) return "#";
    const segments = clean.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg.indexOf("..") !== -1)) return "#";
    if (!/^[A-Za-z0-9._/-]+$/.test(clean)) return "#";
    return qIndex === -1 ? clean : clean + query;
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function numOrNull(value) {
    if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function strOr(value, fallback) {
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return fallback === undefined ? "" : fallback;
  }

  function stringList(value) {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => item !== null && item !== undefined)
      .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
      .filter(Boolean);
  }

  function evidenceBadgeInfo(status, evidenceStatus) {
    const ev = strOr(evidenceStatus, "");
    const st = strOr(status, "pending");
    if (st === "prototype-measured" || st === "measured" || ev === "measured") {
      return {
        tone: "pass",
        statusLabel: st === "prototype-measured" ? "原型已实测 prototype-measured" : st + " · 实测数据已采集",
        evidenceLabel: "实测齐备 measured"
      };
    }
    if (st === "partial" || ev === "partial") {
      return { tone: "warn", statusLabel: st + "（部分到位）", evidenceLabel: "部分实测 partial" };
    }
    if (st === "done") {
      return { tone: "done", statusLabel: "已完成 done", evidenceLabel: ev ? "证据进度 " + ev : "已完成" };
    }
    return {
      tone: statusTone(st),
      statusLabel: st === "pending" ? "未运行/待实测 pending" : st,
      evidenceLabel: ev === "pending" || !ev ? "未实测 pending" : "证据进度 " + ev
    };
  }

  function m0bGameModel(gameId, rawGame) {
    const g = isPlainObject(rawGame) ? rawGame : {};
    const m = isPlainObject(g.metrics) ? g.metrics : {};
    const samplingRaw = isPlainObject(g.sampling) ? g.sampling : {};
    const domRaw = isPlainObject(g.domWrites) ? g.domWrites : {};
    const ihRaw = isPlainObject(g.innerHtml) ? g.innerHtml : {};
    const adjRaw = isPlainObject(g.insertAdjacentHtml) ? g.insertAdjacentHtml : {};
    const writesByApi = isPlainObject(g.writesByApi) ? g.writesByApi : {};
    const attribution = isPlainObject(g.attribution) ? g.attribution : {};
    const coverage = isPlainObject(attribution.coverage) ? attribution.coverage : {};
    const tierEstimate = isPlainObject(g.tierEstimate) ? g.tierEstimate : {};
    const tierTotals = isPlainObject(tierEstimate.totals) ? tierEstimate.totals : {};
    const tiersRaw = isPlainObject(tierEstimate.tiers) ? tierEstimate.tiers : {};
    const healthRaw = isPlainObject(g.health) ? g.health : {};
    const obsRaw = isPlainObject(g.mutationObserver) ? g.mutationObserver : {};

    const badgeInfo = evidenceBadgeInfo(g.status, g.evidenceStatus);

    const stepsTotal = numOrNull(samplingRaw.stepsTotal !== undefined ? samplingRaw.stepsTotal : m.stepsTotal);
    const stepsPassed = numOrNull(samplingRaw.stepsPassed !== undefined ? samplingRaw.stepsPassed : m.stepsPassed);
    const stepsCompletionRate = numOrNull(
      samplingRaw.stepsCompletionRate !== undefined ? samplingRaw.stepsCompletionRate : m.stepsCompletionRate
    );

    const domCalls = numOrNull(domRaw.calls !== undefined ? domRaw.calls : m.domWriteCalls);
    const domChanged = numOrNull(domRaw.changed !== undefined ? domRaw.changed : m.domWriteChanged);
    const domChangeRate = numOrNull(domRaw.changeRate !== undefined ? domRaw.changeRate : m.domWriteChangeRate);

    const cmShare = numOrNull(
      m.componentMatchedWriteShare !== undefined
        ? m.componentMatchedWriteShare
        : (isPlainObject(coverage.componentMatched) ? coverage.componentMatched.writeShare : null)
    );
    const atmShare = numOrNull(
      m.anyTemplateMatchedWriteShare !== undefined
        ? m.anyTemplateMatchedWriteShare
        : (isPlainObject(coverage.anyTemplateMatched) ? coverage.anyTemplateMatched.writeShare : null)
    );

    const tierDefs = [
      ["L1", "L1 估算", "l1CallShare"],
      ["L2", "L2 估算", "l2CallShare"],
      ["L3", "L3 估算", "l3CallShare"]
    ];
    const tiers = tierDefs.map(([key, label, shareMetricKey]) => {
      const t = isPlainObject(tiersRaw[key]) ? tiersRaw[key] : {};
      const calls = numOrNull(t.calls !== undefined ? t.calls : tierTotals[key.toLowerCase() + "Calls"]);
      const changed = numOrNull(t.changed !== undefined ? t.changed : tierTotals[key.toLowerCase() + "Changed"]);
      const shareOfCalls = numOrNull(t.shareOfCalls !== undefined ? t.shareOfCalls : m[shareMetricKey]);
      const shareOfChanged = numOrNull(t.shareOfChanged);
      return {
        tier: key,
        label: label,
        calls: calls,
        changed: changed,
        shareOfCalls: shareOfCalls,
        shareOfChanged: shareOfChanged,
        shareOfCallsText: formatPct(shareOfCalls, 2),
        shareOfChangedText: formatPct(shareOfChanged, 2)
      };
    });
    const hasTierData = tiers.some((t) => t.calls !== null || t.shareOfCalls !== null);

    const hotspotDefs = [
      ["textContent", "textContent 文本写入"],
      ["classList", "classList 类名操作"],
      ["style.setProperty", "style.setProperty 样式写入"],
      ["setAttribute", "setAttribute 属性写入"],
      ["removeAttribute", "removeAttribute 属性移除"],
      ["innerHTML", "innerHTML 写入"],
      ["insertAdjacentHTML", "insertAdjacentHTML 写入"],
      ["createElement", "createElement 创建元素"],
      ["appendChild", "appendChild 追加节点"]
    ];
    const hotspots = [];
    for (const [api, label] of hotspotDefs) {
      const item = isPlainObject(writesByApi[api]) ? writesByApi[api] : null;
      if (!item && numOrNull(api === "innerHTML" ? m.innerHtmlCalls : null) === null) continue;
      const calls = item ? numOrNull(item.calls) : numOrNull(m.innerHtmlCalls);
      const changed = item ? numOrNull(item.changed) : numOrNull(m.innerHtmlChanged);
      if (calls === null && changed === null) continue;
      hotspots.push({
        api: api,
        label: label,
        calls: calls,
        changed: changed,
        callsText: formatNum(calls),
        changedText: formatNum(changed),
        text: callsTextPair(calls, changed)
      });
    }
    const pickHotspot = (api) => hotspots.find((h) => h.api === api) || null;
    const hotspotSummaryParts = [
      ["textContent", "textContent"],
      ["classList", "classList"],
      ["style.setProperty", "style"],
      ["setAttribute", "属性"]
    ].map(([api, shortName]) => {
      const h = pickHotspot(api);
      return shortName + " " + (h ? h.text : "—");
    });
    const hotspotSummary = hotspotSummaryParts.join(" · ");

    const tierCountLabels = {
      exactComponent: "exactComponent 精确组件模板",
      componentExtension: "componentExtension 组件扩展",
      exactTag: "exactTag 精确 tag",
      tagExtension: "tagExtension 扩展 tag",
      unmatched: "unmatched 未匹配"
    };
    const tierCountsRaw = isPlainObject(attribution.tierCounts) ? attribution.tierCounts : {};
    const tierCounts = Object.keys(tierCountLabels).map((key) => {
      const t = isPlainObject(tierCountsRaw[key]) ? tierCountsRaw[key] : {};
      return {
        key: key,
        label: tierCountLabels[key],
        writes: numOrNull(t.writes),
        nodes: numOrNull(t.nodes),
        writeShare: numOrNull(t.writeShareOfCaptured),
        writeShareText: formatPct(t.writeShareOfCaptured, 2),
        nodeShare: numOrNull(t.nodeShareOfParsed),
        nodeShareText: formatPct(t.nodeShareOfParsed, 2)
      };
    }).filter((row) => row.writes !== null || row.nodes !== null || tierCountsRaw[row.key] !== undefined);

    const topShapes = (Array.isArray(attribution.topShapes) ? attribution.topShapes : [])
      .filter((s) => isPlainObject(s))
      .slice(0, 5)
      .map((s, idx) => ({
        rank: numOrNull(s.rank) !== null ? numOrNull(s.rank) : idx + 1,
        componentShapeKey: strOr(s.componentShapeKey, "—"),
        signature: strOr(s.signature, "—"),
        nodes: numOrNull(s.nodes),
        nodeShareOfParsed: numOrNull(s.nodeShareOfParsed),
        nodeShareText: formatPct(s.nodeShareOfParsed, 2),
        matchedText: Array.isArray(s.matchedTemplateSourceIds)
          ? s.matchedTemplateSourceIds.map((x) => {
              if (typeof x === "string") return x;
              if (isPlainObject(x)) return strOr(x.key, "—") + (x.count !== undefined && x.count !== null ? "（" + x.count + "）" : "");
              return String(x);
            }).join("；")
          : "—"
      }));

    const rawHref = safeLabAssetHref(g.raw);
    const hasRaw = rawHref !== "#";
    const failedSteps = stringList(samplingRaw.failedSteps);
    const caveats = stringList(g.caveats);
    const flowOk = typeof samplingRaw.flowOk === "boolean" ? samplingRaw.flowOk : null;
    const dataQualityOk = typeof healthRaw.dataQualityOk === "boolean" ? healthRaw.dataQualityOk : null;
    const hasEvidence = Boolean(
      g.status === "prototype-measured" || g.evidenceStatus === "measured" ||
      isPlainObject(g.metrics) || isPlainObject(g.sampling) || isPlainObject(g.domWrites)
    );

    return {
      id: strOr(g.gameId, gameId),
      title: gameId === "clash-royale" ? "clash-royale · 皇室战争" : (gameId === "boxhead" ? "boxhead · 盒子头 3D" : strOr(gameId, "未知游戏")),
      status: strOr(g.status, hasEvidence ? "prototype-measured" : "pending"),
      evidenceStatus: strOr(g.evidenceStatus, hasEvidence ? "measured" : "pending"),
      statusLabel: badgeInfo.statusLabel,
      evidenceLabel: badgeInfo.evidenceLabel,
      tone: badgeInfo.tone,
      summary: strOr(g.summary, hasEvidence ? "已载入运行时采样数据。" : "未运行/待实测：缺少该游戏的 M0b 运行时 JSON。"),
      hasEvidence: hasEvidence,
      raw: hasRaw ? g.raw : null,
      rawHref: hasRaw ? rawHref : "#",
      hasRaw: hasRaw,
      caveats: caveats,
      sampling: {
        stepsTotal: stepsTotal,
        stepsPassed: stepsPassed,
        stepsCompletionRate: stepsCompletionRate,
        stepsText: (stepsPassed !== null ? formatNum(stepsPassed) : "—") + "/" + (stepsTotal !== null ? formatNum(stepsTotal) : "—"),
        flowOk: flowOk,
        flowOkText: flowOk === null ? "—" : (flowOk ? "true（通过）" : "false（未通过）"),
        flowError: samplingRaw.flowError ? strOr(samplingRaw.flowError, "") : null,
        failedSteps: failedSteps,
        durationMs: numOrNull(samplingRaw.durationMs),
        viewport: samplingRaw.viewport !== undefined && samplingRaw.viewport !== null
          ? (typeof samplingRaw.viewport === "string" ? samplingRaw.viewport : JSON.stringify(samplingRaw.viewport))
          : null,
        devicePixelRatio: numOrNull(samplingRaw.devicePixelRatio)
      },
      domWrites: {
        calls: domCalls,
        changed: domChanged,
        unchanged: numOrNull(domRaw.unchanged),
        changeRate: domChangeRate,
        changeRateText: formatPct(domChangeRate, 2),
        source: strOr(domRaw.source, "—"),
        callsText: formatNum(domCalls),
        changedText: formatNum(domChanged)
      },
      innerHtml: {
        calls: numOrNull(ihRaw.calls !== undefined ? ihRaw.calls : m.innerHtmlCalls),
        changed: numOrNull(ihRaw.changed !== undefined ? ihRaw.changed : m.innerHtmlChanged),
        unchanged: numOrNull(ihRaw.unchanged),
        empty: numOrNull(ihRaw.empty),
        truncated: numOrNull(ihRaw.truncated)
      },
      insertAdjacentHtml: {
        calls: numOrNull(adjRaw.calls),
        changed: numOrNull(adjRaw.changed)
      },
      attribution: {
        componentMatchedWriteShare: cmShare,
        componentMatchedPct: formatPct(cmShare, 2),
        anyTemplateMatchedWriteShare: atmShare,
        anyTemplateMatchedPct: formatPct(atmShare, 2),
        capturedMarkupWrites: numOrNull(attribution.totals && attribution.totals.capturedMarkupWrites),
        parsedElementNodes: numOrNull(attribution.totals && attribution.totals.parsedElementNodes),
        parseableWrites: numOrNull(attribution.totals && attribution.totals.parseableWrites),
        unparseableWrites: numOrNull(attribution.totals && attribution.totals.unparseableWrites),
        coverageRows: ["exactComponent", "componentMatched", "anyTemplateMatched", "unmatched", "unparseable"]
          .filter((key) => isPlainObject(coverage[key]))
          .map((key) => ({
            key: key,
            writes: numOrNull(coverage[key].writes),
            nodes: numOrNull(coverage[key].nodes),
            writeShareText: formatPct(coverage[key].writeShare, 2),
            nodeShareText: formatPct(coverage[key].nodeShare, 2)
          })),
        tierCounts: tierCounts,
        topShapes: topShapes
      },
      tierEstimate: {
        label: strOr(tierEstimate.label, "【估算】"),
        scopeNote: strOr(tierEstimate.scopeNote, "L1/L2/L3 为基于捕获调用与静态模板匹配的工程【估算】归类，非真实 IR/L1 执行实测。"),
        tiers: tiers,
        hasTierData: hasTierData,
        unclassifiedCalls: numOrNull(tierEstimate.unclassified && tierEstimate.unclassified.calls),
        conservationText: isPlainObject(tierEstimate.conservation)
          ? "callsConserved=" + String(tierEstimate.conservation.callsConserved) + "，changedConserved=" + String(tierEstimate.conservation.changedConserved)
          : null
      },
      hotspots: hotspots,
      hotspotSummary: hotspotSummary,
      health: {
        pageErrorCount: numOrNull(healthRaw.pageErrorCount),
        consoleErrorCount: numOrNull(healthRaw.consoleErrorCount),
        dataQualityOk: dataQualityOk,
        dataQualityOkText: dataQualityOk === null ? "—" : String(dataQualityOk)
      },
      mutationObserverText: Object.keys(obsRaw).length
        ? ["records", "addedNodes", "removedNodes", "attrMutations", "charDataMutations"]
            .filter((k) => obsRaw[k] !== undefined)
            .map((k) => k + "=" + formatNum(obsRaw[k]))
            .join("，")
        : null
    };
  }

  function callsTextPair(calls, changed) {
    return formatNum(calls) + " 次调用 / " + formatNum(changed) + " 变更";
  }

  function m0bSummaryModel(report) {
    const root = isPlainObject(report) ? report : {};
    const m0b = isPlainObject(root.m0b) ? root.m0b : null;
    const present = m0b !== null;
    const node = m0b || {};
    const aggRaw = isPlainObject(node.aggregate) ? node.aggregate : {};
    const gamesObj = isPlainObject(node.games) ? node.games : {};
    const rawObj = isPlainObject(node.raw) ? node.raw : {};
    const sourceObj = isPlainObject(node.source) ? node.source : {};

    const games = ["clash-royale", "boxhead"].map((id) => m0bGameModel(id, gamesObj[id]));
    const evidenceStatus = strOr(node.evidenceStatus, "pending");
    const status = strOr(node.status, "pending");
    const hasEvidence = evidenceStatus === "measured" || evidenceStatus === "partial" || games.some((g) => g.hasEvidence);
    const badgeInfo = evidenceBadgeInfo(status, evidenceStatus);

    const aggregate = {
      expectedGames: numOrNull(aggRaw.expectedGames),
      measuredGames: numOrNull(aggRaw.measuredGames),
      stepsTotal: numOrNull(aggRaw.stepsTotal),
      stepsPassed: numOrNull(aggRaw.stepsPassed),
      stepsCompletionRate: numOrNull(aggRaw.stepsCompletionRate),
      domWriteCalls: numOrNull(aggRaw.domWriteCalls),
      domWriteChanged: numOrNull(aggRaw.domWriteChanged),
      domWriteChangeRate: numOrNull(aggRaw.domWriteChangeRate),
      dataQualityOkCount: numOrNull(aggRaw.dataQualityOkCount),
      stepsText: formatNum(aggRaw.stepsPassed) + "/" + formatNum(aggRaw.stepsTotal),
      changeRateText: formatPct(aggRaw.domWriteChangeRate, 2)
    };

    const rawEntries = [
      ["md", "M0B-RUNTIME-REPORT.md（原始 Markdown）", rawObj.md],
      ["clashRoyale", "runtime-clash-royale.json（clash 原始 JSON）", rawObj.clashRoyale],
      ["boxhead", "runtime-boxhead.json（boxhead 原始 JSON）", rawObj.boxhead]
    ];
    const rawLinks = [];
    for (const [key, label, pointer] of rawEntries) {
      const href = safeLabAssetHref(pointer);
      if (href !== "#") {
        rawLinks.push({ key: key, label: label, pointer: href, href: href, isJson: stripQuery(href).slice(-5) === ".json" });
      }
    }

    const sourceFiles = (Array.isArray(sourceObj.files) ? sourceObj.files : [])
      .filter((f) => isPlainObject(f))
      .map((f) => {
        const href = safeLabAssetHref(f.raw);
        return {
          rel: strOr(f.rel, "—"),
          sha256: strOr(f.sha256, ""),
          shortSha: shortSha(f.sha256, 12),
          raw: href !== "#" ? href : null,
          href: href,
          isJson: href !== "#" && stripQuery(href).slice(-5) === ".json"
        };
      });

    return {
      present: present,
      available: present && hasEvidence,
      isEmpty: !present || !hasEvidence,
      status: status,
      evidenceStatus: evidenceStatus,
      statusLabel: badgeInfo.statusLabel,
      evidenceLabel: badgeInfo.evidenceLabel,
      tone: badgeInfo.tone,
      summary: strOr(node.summary, "M0b 尚未采集/未实测：report.json 中暂无 M0b 运行时采样数据。"),
      aggregate: aggregate,
      games: games,
      rawLinks: rawLinks,
      sourceRootLabel: strOr(sourceObj.rootLabel, ""),
      sourceFiles: sourceFiles,
      caveats: stringList(node.caveats)
    };
  }

  const EXPERIMENT_METRIC_LABELS = {
    gamesMeasured: "已实测游戏数",
    gamesExpected: "预期游戏数",
    stepsTotal: "采样步骤总数",
    stepsPassed: "通过步骤数",
    stepsCompletionRate: "步骤通过率",
    domWriteCalls: "DOM 写调用次数",
    domWriteChanged: "DOM 写实际变更次数",
    domWriteChangeRate: "DOM 写变更率",
    updateIterations: "更新迭代次数",
    prototypeTargetMet: "批原型 draw 目标达成",
    useProgramPerFrame: "每帧 useProgram 次数",
    windowValid: "计时窗口有效 windowValid",
    pageErrorsTotal: "页面错误总数",
    consoleErrorsTotal: "控制台错误总数",
    totalCases: "P0 用例总数",
    pureJsPass: "纯 JS 桥核心通过数",
    pureJsFail: "纯 JS 桥核心未通过数",
    pureJsPassRate: "纯 JS 桥核心通过率",
    pureJsPassPercent: "纯 JS 桥核心通过率（%）",
    domAdapterPass: "DOM 适配臂通过数",
    domAdapterFail: "DOM 适配臂未通过数",
    domAdapterPassRate: "DOM 适配臂通过率",
    domAdapterPassPercent: "DOM 适配臂通过率（%）",
    mismatchTotal: "mismatch 记录总数",
    findingCount: "根因分组条目数",
    formalTimingWindow: "正式计时窗口标志",
    formalWindow: "正式窗口 formalWindow",
    formalM1GlGateRunOnRealGames: "已在真游戏跑正式 M1 GL 门",
    selfCheckGatesPassed: "自检门 gatesPassed",
    pass: "总体 pass",
    recordCount: "烘焙记录条数",
    recordPassCount: "通过记录条数",
    allChecksPass: "全部记录自检通过",
    maxStress5000MaxPx: "5000 条压力串最大误差上限（px）",
    skippedPropertyCount: "跳过 CSS 属性类别数",
    skippedVaryingPropertyCount: "随状态变化但跳过属性数",
    allIdempotencyPass: "幂等自检全部通过",
    allChromeReversePass: "Chrome 反向自检全部通过",
    air1PackageTotal: "AIR1 包数量",
    air1PackagePassCount: "AIR1 包自检通过数",
    missingM0aTemplateCount: "缺失 M0a 模板数",
    mission: "任务编号",
    reportRevision: "报告版本"
  };

  function isRatioMetricKey(key) {
    return /(?:Rate|Ratio|Share|ShareOfCalls|ShareOfChanged)$/.test(key);
  }

  function formatExperimentScalar(key, value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      if (isRatioMetricKey(key) && value >= 0 && value <= 1) {
        return formatPct(value, value * 100 < 1 && value > 0 ? 4 : 2) + "（精确值约 " + String(Number(value.toFixed(6))) + "）";
      }
      return formatNum(value);
    }
    if (typeof value === "boolean") return value ? "true（是）" : "false（否）";
    return String(value);
  }

  function experimentMetricLabel(key) {
    return EXPERIMENT_METRIC_LABELS[key] ? EXPERIMENT_METRIC_LABELS[key] + "（" + key + "）" : key;
  }

  function artifactDisplayLabel(pointer) {
    const clean = stripQuery(pointer);
    const name = clean.split("/").filter(Boolean).pop() || clean;
    if (/\.json$/i.test(name)) return "原始 JSON：" + name;
    if (/\.(md|markdown)$/i.test(name)) return "Markdown 报告：" + name;
    if (/\.(png|jpe?g)$/i.test(name)) return "原始图片：" + name;
    return "原始文件：" + name;
  }

  function describeLabImage(key, pointer) {
    const cleanKey = typeof key === "string" && key ? key : stripQuery(pointer);
    const segments = cleanKey.split("/").filter(Boolean);
    const fileName = segments[segments.length - 1] || "image.png";
    const stem = fileName.replace(/\.[^.]+$/, "").toLowerCase();
    const joined = cleanKey.toLowerCase();

    let dprText = "";
    for (const seg of segments) {
      if (/^dpr\d+$/i.test(seg)) dprText = seg.toUpperCase();
    }
    if (!dprText) {
      const m = joined.match(/dpr\s*([12])/);
      if (m) dprText = "DPR" + m[1];
    }

    let kindText = "实验截图";
    if (stem.indexOf("diff-updated") === 0 || stem.indexOf("diff_updated") === 0) kindText = "更新后像素差异对比图（diff-updated）";
    else if (stem.indexOf("diff") === 0) kindText = "像素差异对比图（diff）";
    else if (stem.indexOf("fixture-updated") === 0 || stem.indexOf("fixture_updated") === 0) kindText = "更新后原版基准图（fixture-updated）";
    else if (stem.indexOf("fixture") === 0) kindText = "原版基准图（fixture）";
    else if (stem.indexOf("prototype-updated") === 0 || stem.indexOf("prototype_updated") === 0) kindText = "更新后原型合批图（prototype-updated）";
    else if (stem.indexOf("prototype") === 0) kindText = "原型合批渲染图（prototype）";

    const caption = (dprText ? dprText + " · " : "") + kindText;
    const alt = caption + "：" + cleanKey + "（点击在新标签查看原图）";
    return { caption: caption, alt: alt, shortLabel: (dprText ? dprText + " " : "") + fileName };
  }

  function isAllowedGallerySrc(href) {
    if (typeof href !== "string" || href === "#") return false;
    const clean = stripQuery(href);
    return clean.startsWith("data/raw/experiments/") || clean.startsWith("data/raw/m0b/");
  }

  function experimentCardModel(item) {
    const e = isPlainObject(item) ? item : {};
    const id = strOr(e.id, "unknown-experiment");
    const name = strOr(e.name, id);
    const status = strOr(e.status, "pending");
    const phase = e.phase !== undefined && e.phase !== null && strOr(e.phase, "") ? strOr(e.phase, "") : "";
    const badgeInfo = evidenceBadgeInfo(status, null);
    const metrics = isPlainObject(e.metrics) ? e.metrics : {};
    const scalarMetrics = [];
    const nestedMetrics = [];

    for (const key of Object.keys(metrics)) {
      const value = metrics[key];
      if (typeof value === "number" || typeof value === "boolean" || (typeof value === "string" && value.length <= 120)) {
        scalarMetrics.push({
          key: key,
          label: experimentMetricLabel(key),
          valueText: formatExperimentScalar(key, value)
        });
      } else if (value !== null && value !== undefined && typeof value === "object") {
        let flatPairs = [];
        if (isPlainObject(value)) {
          flatPairs = Object.keys(value)
            .filter((k) => {
              const v = value[k];
              return typeof v === "number" || typeof v === "boolean" || typeof v === "string";
            })
            .slice(0, 24)
            .map((k) => ({ key: k, valueText: formatExperimentScalar(k, value[k]) }));
        }
        nestedMetrics.push({
          key: key,
          label: "metrics." + key,
          flatPairs: flatPairs,
          jsonText: JSON.stringify(value, null, 2) || "null",
          defaultOpen: flatPairs.length > 0 && flatPairs.length <= 8
        });
      } else if (value === null) {
        scalarMetrics.push({ key: key, label: experimentMetricLabel(key), valueText: "null" });
      }
    }

    const artifacts = [];
    const artifactSources = Array.isArray(e.artifactSources) ? e.artifactSources : [];
    const rawPointers = Array.isArray(e.artifacts) ? e.artifacts : [];
    for (const pointer of rawPointers) {
      const href = safeLabAssetHref(pointer);
      if (href === "#") continue;
      const srcEntry = artifactSources.find((s) => isPlainObject(s) && s.raw === pointer || (isPlainObject(s) && stripQuery(s.raw) === stripQuery(href)));
      artifacts.push({
        pointer: href,
        href: href,
        label: artifactDisplayLabel(href),
        fileName: stripQuery(href).split("/").pop(),
        isJson: /\.json$/i.test(stripQuery(href)),
        sha256: srcEntry && typeof srcEntry.sha256 === "string" ? srcEntry.sha256 : "",
        sourceRel: srcEntry && typeof srcEntry.sourceRel === "string" ? srcEntry.sourceRel : ""
      });
    }

    const images = [];
    const seenImg = new Set();
    const pushImage = (mapKey, pointer) => {
      const href = safeLabAssetHref(pointer);
      if (!isAllowedGallerySrc(href)) return;
      if (seenImg.has(href)) return;
      seenImg.add(href);
      const desc = describeLabImage(mapKey, href);
      images.push({
        key: typeof mapKey === "string" && mapKey ? mapKey : stripQuery(href),
        src: href,
        href: href,
        alt: desc.alt,
        caption: desc.caption,
        shortLabel: desc.shortLabel
      });
    };
    if (isPlainObject(e.images)) {
      for (const [k, v] of Object.entries(e.images)) pushImage(k, v);
    } else if (Array.isArray(e.images)) {
      e.images.forEach((v, idx) => pushImage("image-" + idx, v));
    }

    const caveats = stringList(e.caveats);
    return {
      id: id,
      name: name,
      phase: phase || "未绑定单一阶段",
      hasPhase: Boolean(phase),
      status: status,
      statusLabel: status === "prototype-measured" ? "原型已实测 prototype-measured" : (status === "pending" ? "未运行/待实测 pending" : badgeInfo.statusLabel),
      tone: status === "prototype-measured" ? "pass" : (status === "pending" ? "pending" : badgeInfo.tone),
      isPending: status === "pending",
      summary: strOr(e.summary, "—"),
      scalarMetrics: scalarMetrics,
      nestedMetrics: nestedMetrics,
      hasMetrics: scalarMetrics.length > 0 || nestedMetrics.length > 0,
      caveats: caveats,
      artifacts: artifacts,
      images: images
    };
  }

  function experimentCardsModel(report) {
    const list = isPlainObject(report) && Array.isArray(report.experiments) ? report.experiments : [];
    const items = list.filter((item) => item !== null && item !== undefined).map((item) => experimentCardModel(item));
    const measuredCount = items.filter((item) => item.status === "prototype-measured").length;
    const pendingCount = items.filter((item) => item.isPending).length;
    const imageCount = items.reduce((sum, item) => sum + item.images.length, 0);
    return {
      count: items.length,
      measuredCount: measuredCount,
      pendingCount: pendingCount,
      imageCount: imageCount,
      empty: items.length === 0,
      items: items
    };
  }

  function safeDecode(segment) {
    try {
      return decodeURIComponent(segment);
    } catch (_error) {
      return segment;
    }
  }

  function parseRoute(hash) {
    const raw = typeof hash === "string" ? hash : "";
    const clean = raw.replace(/^#/, "");
    const withoutQuery = clean.split("?")[0];
    const segments = withoutQuery.split("/").filter(Boolean).map(safeDecode);

    if (segments.length === 0) {
      return { page: "overview", section: "overview", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "overview") {
      return { page: "overview", section: "overview", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "raw") {
      return { page: "raw", section: "raw", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "m0b") {
      return { page: "m0b", section: "m0b", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "experiments") {
      return { page: "experiments", section: "experiments", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "render") {
      if (segments[1]) {
        return { page: "render", section: "render", gameId: null, templateSourceId: null, renderCaseId: segments.slice(1).join("/") };
      }
      return { page: "render", section: "render", gameId: null, templateSourceId: null };
    }
    if (segments[0] === "m0a" || segments[0] === "m0a-games") {
      const gameId = segments[1] ? segments[1] : null;
      return { page: "game", section: "m0a-games", gameId: gameId, templateSourceId: null };
    }
    if (segments[0] === "template" && segments[1]) {
      const gameId = segments[1];
      const rest = segments.slice(2).join("/");
      return {
        page: "template",
        section: "m0a-games",
        gameId: gameId,
        templateSourceId: rest || null
      };
    }
    return { page: "overview", section: "overview", gameId: null, templateSourceId: null };
  }

  function formatRoute(route) {
    if (!route || route.page === "overview") return "#/overview";
    if (route.page === "raw") return "#/raw";
    if (route.page === "m0b") return "#/m0b";
    if (route.page === "experiments") return "#/experiments";
    if (route.page === "render") {
      if (route.renderCaseId) return "#/render/" + encodeURIComponent(route.renderCaseId);
      return "#/render";
    }
    if (route.page === "template" && route.gameId && route.templateSourceId) {
      return "#/template/" + encodeURIComponent(route.gameId) + "/" + encodeURIComponent(route.templateSourceId);
    }
    if (route.gameId) return "#/m0a/" + encodeURIComponent(route.gameId);
    return "#/m0a";
  }

  function templateHref(gameId, templateSourceId) {
    return formatRoute({ page: "template", gameId: gameId, templateSourceId: templateSourceId });
  }

  function filterTemplates(templates, filter) {
    const list = Array.isArray(templates) ? templates : [];
    const f = filter || {};
    const query = typeof f.query === "string" ? f.query.trim().toLowerCase() : "";
    const pseudoOnly = Boolean(f.pseudoOnly);
    const slotsOnly = Boolean(f.slotsOnly);
    return list.filter((t) => {
      if (!t || typeof t !== "object") return false;
      const id = String(t.templateSourceId || "");
      const file = String(t.file || "");
      if (query && id.toLowerCase().indexOf(query) === -1 && file.toLowerCase().indexOf(query) === -1) {
        return false;
      }
      if (pseudoOnly && !(Number(t.pseudoElementCount) > 0 || (Array.isArray(t.pseudoElements) && t.pseudoElements.length > 0))) {
        return false;
      }
      if (slotsOnly) {
        const hasSlots = Number(t.slotTotal) > 0 || (t.slotCounts && Object.values(t.slotCounts).some((v) => Number(v) > 0));
        if (!hasSlots) return false;
      }
      return true;
    });
  }

  function weightValueOf(item, weightScheme) {
    if (!item) return 0;
    if (weightScheme === "occurrence") {
      const v = item.occurrenceNodes !== undefined ? item.occurrenceNodes : item.occurrenceWeight;
      return Number.isFinite(Number(v)) ? Number(v) : 0;
    }
    if (weightScheme === "lowerBound") {
      const v = item.lowerBoundNodes !== undefined ? item.lowerBoundNodes : item.lowerBoundWeight;
      return Number.isFinite(Number(v)) ? Number(v) : 0;
    }
    const v = item.estimatedNodes !== undefined ? item.estimatedNodes : item.weight;
    return Number.isFinite(Number(v)) ? Number(v) : 0;
  }

  function aggregateGroups(items, keyName, weightScheme) {
    const groups = new Map();
    const list = Array.isArray(items) ? items : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const rawKey = item[keyName];
      const key = rawKey === null || rawKey === undefined || rawKey === "" ? "（未分组）" : String(rawKey);
      if (!groups.has(key)) {
        groups.set(key, { key: key, weight: 0, itemCount: 0, members: [] });
      }
      const entry = groups.get(key);
      entry.weight += weightValueOf(item, weightScheme);
      entry.itemCount += 1;
      entry.members.push(item);
    }
    const rows = Array.from(groups.values());
    rows.sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (a.key < b.key) return -1;
      if (a.key > b.key) return 1;
      return 0;
    });
    const totalWeight = rows.reduce((sum, r) => sum + r.weight, 0);
    rows.forEach((row, idx) => {
      row.rank = idx + 1;
      row.share = totalWeight > 0 ? row.weight / totalWeight : null;
    });
    return { rows: rows, totalWeight: totalWeight, groupCount: rows.length };
  }

  function findGame(report, gameId) {
    const games = report && report.m0a && Array.isArray(report.m0a.games) ? report.m0a.games : [];
    if (!games.length) return null;
    if (gameId) {
      const found = games.find((g) => g.id === gameId);
      if (found) return found;
    }
    return games[0];
  }

  function rcToneOf(tone) {
    return tone === "good" || tone === "warn" || tone === "bad" || tone === "neutral" ? tone : "neutral";
  }

  function rcPassBadge(pass) {
    if (pass === true) return { label: "通过", tone: "pass", dotClass: "pass" };
    if (pass === false) return { label: "未通过", tone: "fail", dotClass: "fail" };
    return { label: "未标判定", tone: "warn", dotClass: "warn" };
  }

  function rcViewHref(src) {
    const href = safeLabAssetHref(src);
    if (href !== "#") return href;
    return safeRawHref(src);
  }

  function rcCaseModel(rawCase) {
    const c = isPlainObject(rawCase) ? rawCase : {};
    const id = strOr(c.id, "");
    const views = (Array.isArray(c.views) ? c.views : [])
      .filter((v) => isPlainObject(v))
      .map((v) => {
        const href = rcViewHref(v.src);
        const key = strOr(v.key, "");
        const label = strOr(v.label, key || "视图");
        return {
          key: key,
          label: label,
          src: href !== "#" ? href : null,
          href: href,
          alt: label + "：" + (id || "渲染比对用例") + (href !== "#" ? "（" + stripQuery(href) + "）" : "")
        };
      })
      .filter((v) => v.src !== null);
    const metrics = (Array.isArray(c.metrics) ? c.metrics : [])
      .filter((m) => isPlainObject(m))
      .map((m) => ({
        label: strOr(m.label, "指标"),
        display: typeof m.display === "string" ? m.display : (m.display === null || m.display === undefined ? "—" : String(m.display)),
        tone: rcToneOf(m.tone)
      }));
    const sources = (Array.isArray(c.sources) ? c.sources : [])
      .filter((s) => isPlainObject(s))
      .map((s) => {
        const href = rcViewHref(s.raw);
        return {
          sourceRel: strOr(s.sourceRel, href !== "#" ? stripQuery(href) : "—"),
          sha256: strOr(s.sha256, ""),
          raw: typeof s.raw === "string" ? s.raw : null,
          href: href !== "#" ? href : null
        };
      })
      .filter((s) => s.href !== null);
    const pass = c.pass === true ? true : (c.pass === false ? false : null);
    const paintMetric = metrics.find((m) => /paint/i.test(m.label));
    const number = typeof c.number === "number" && Number.isFinite(c.number) ? c.number : null;
    const rawTitle = strOr(c.title, id || "未命名用例");
    const numberPrefix = number !== null ? "#" + number + " " : "";
    const title = number !== null && rawTitle.indexOf(numberPrefix) === 0 ? rawTitle : numberPrefix + rawTitle;
    const worst = Array.isArray(c.worst)
      ? c.worst
          .filter((row) => isPlainObject(row))
          .slice(0, 6)
          .map((row) => {
            const deltaNum = Number(row.delta);
            return {
              delta: deltaNum,
              deltaText: Number.isFinite(deltaNum) ? deltaNum.toFixed(1) : (row.delta === null || row.delta === undefined ? "—" : String(row.delta)),
              cls: strOr(row.cls, strOr(row.id, "—")),
              path: strOr(row.path, "—")
            };
          })
      : null;
    const sourceRaw = isPlainObject(c.source) ? c.source : null;
    const source = sourceRaw
      ? ["html", "css", "js"]
          .filter((key) => typeof sourceRaw[key] === "string" && sourceRaw[key])
          .map((key) => ({ lang: key, code: sourceRaw[key] }))
      : [];
    return {
      id: id,
      group: strOr(c.group, ""),
      title: title,
      number: number,
      numberText: number !== null ? "#" + number : "",
      pass: pass,
      badge: rcPassBadge(pass),
      reason: typeof c.reason === "string" && c.reason ? c.reason : null,
      views: views,
      metrics: metrics,
      caveats: stringList(c.caveats),
      sources: sources,
      worst: worst,
      source: source,
      summaryText: paintMetric ? paintMetric.display : (metrics.length ? metrics[0].display : "")
    };
  }

  function renderCompareModel(report) {
    const root = isPlainObject(report) ? report : {};
    const rc = isPlainObject(root.renderingComparison) ? root.renderingComparison : null;
    const cases = (rc && Array.isArray(rc.cases) ? rc.cases : [])
      .filter((item) => isPlainObject(item))
      .map((item) => rcCaseModel(item))
      .filter((item) => item.id);
    const groups = (rc && Array.isArray(rc.groups) ? rc.groups : [])
      .filter((g) => isPlainObject(g))
      .map((g) => ({
        key: strOr(g.key, ""),
        label: strOr(g.label, strOr(g.key, "未分组")),
        sourceRel: strOr(g.sourceRel, ""),
        note: strOr(g.note, ""),
        caseCount: numOrNull(g.caseCount),
        passCount: numOrNull(g.passCount),
        failCount: numOrNull(g.failCount),
        unmarkedCount: numOrNull(g.unmarkedCount)
      }))
      .filter((g) => g.key);
    for (const item of cases) {
      if (item.group && !groups.some((g) => g.key === item.group)) {
        groups.push({ key: item.group, label: item.group, sourceRel: "", note: "", caseCount: null, passCount: null, failCount: null, unmarkedCount: null });
      }
    }
    const summaryRaw = rc && isPlainObject(rc.summary) ? rc.summary : {};
    const computedTotal = cases.length;
    const computedPass = cases.filter((item) => item.pass === true).length;
    const computedFail = cases.filter((item) => item.pass === false).length;
    const summary = {
      total: numOrNull(summaryRaw.total) !== null ? numOrNull(summaryRaw.total) : computedTotal,
      pass: numOrNull(summaryRaw.pass) !== null ? numOrNull(summaryRaw.pass) : computedPass,
      fail: numOrNull(summaryRaw.fail) !== null ? numOrNull(summaryRaw.fail) : computedFail,
      unmarked: numOrNull(summaryRaw.unmarked) !== null ? numOrNull(summaryRaw.unmarked) : computedTotal - computedPass - computedFail,
      groupCount: numOrNull(summaryRaw.groupCount) !== null ? numOrNull(summaryRaw.groupCount) : groups.length
    };
    return {
      present: rc !== null,
      empty: cases.length === 0,
      title: strOr(rc && rc.title, "渲染比对"),
      summary: summary,
      groups: groups,
      cases: cases
    };
  }

  function rcFilteredCases(cases, groupKey) {
    const list = Array.isArray(cases) ? cases : [];
    if (!groupKey || groupKey === "all") return list.slice();
    return list.filter((item) => item.group === groupKey);
  }

  function rcDefaultCaseId(cases, routeCaseId) {
    const list = Array.isArray(cases) ? cases : [];
    if (!list.length) return null;
    if (routeCaseId && list.some((item) => item.id === routeCaseId)) return routeCaseId;
    const firstFail = list.find((item) => item.pass === false);
    return firstFail ? firstFail.id : list[0].id;
  }
  // === PURE_FUNCTIONS_END ===

  const state = {
    report: null,
    loadError: null,
    loading: false,
    route: parseRoute(typeof location !== "undefined" ? location.hash : ""),
    filters: {},
    keySel: {},
    weightSel: {},
    rankLimit: {},
    mdCache: null,
    mdError: null,
    mdLoading: false,
    rawPreview: { pointer: null, text: null, loading: false, error: null },
    renderCompare: { group: "all", caseId: null, viewKey: null, viewMode: "single" }
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = String(v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
        else if (v === true) node.setAttribute(k, "");
        else node.setAttribute(k, String(v));
      }
    }
    if (children !== undefined && children !== null) {
      const list = Array.isArray(children) ? children : [children];
      for (const child of list) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
      }
    }
    return node;
  }

  function badge(label, tone) {
    return el("span", { class: "badge " + (tone || "pending"), text: label });
  }

  function verdictBadge(conclusion) {
    if (!conclusion) return badge("无结论", "off");
    const tone = VERDICT_BADGE_CLASS[conclusion.verdictCode] || "warn";
    return badge((conclusion.verdict || conclusion.verdictCode || "未知") + "（" + (conclusion.verdictCode || "—") + "）", tone);
  }

  function meter(ratio, opts) {
    const o = opts || {};
    const n = Number.isFinite(Number(ratio)) ? Math.min(1, Math.max(0, Number(ratio))) : 0;
    const tone = coverageTone(ratio);
    const hasValue = ratio !== null && ratio !== undefined && Number.isFinite(Number(ratio));
    const sat = o.saturated ? el("span", { class: "sat-tag", title: "Top-50 组数≤50 已饱和", text: "饱和" }) : null;
    const pctText = hasValue ? formatPct(ratio, o.digits === undefined ? 2 : o.digits) : "—";
    return el("div", { class: "bar-meter", role: "group", "aria-label": (o.label || "覆盖率") + "：" + pctText }, [
      el("div", { class: "track", "aria-hidden": "true" }, [
        el("span", { class: "fill " + (tone === "unknown" ? "low" : tone), style: "width:" + (n * 100).toFixed(2) + "%" }),
        el("i", { class: "gate-tick", title: "60% 统一门参考线" })
      ]),
      el("div", { class: "meter-row" }, [
        el("span", { text: pctText }),
        sat
      ])
    ]);
  }

  function tableWrap(headers, rows, opts) {
    const o = opts || {};
    const thead = el("thead", null, [
      el("tr", null, headers.map((h) => {
        if (typeof h === "string") return el("th", { scope: "col", text: h });
        return el("th", { scope: "col", class: h.cls || "", text: h.label, title: h.title || null });
      }))
    ]);
    const tbody = el("tbody");
    if (!rows.length) {
      tbody.appendChild(el("tr", null, [
        el("td", { colspan: String(headers.length), class: "empty", text: o.emptyText || "当前筛选条件下没有记录" })
      ]));
    } else {
      for (const r of rows) tbody.appendChild(r);
    }
    const table = el("table", { class: "data" }, [thead, tbody]);
    if (o.minWidth) table.style.minWidth = o.minWidth;
    return el("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": o.ariaLabel || "数据表（可横向滚动）" }, [table]);
  }

  function kvList(pairs) {
    const dl = el("dl", { class: "kv" });
    for (const [k, v] of pairs) {
      dl.appendChild(el("dt", { text: k }));
      if (v instanceof Node) dl.appendChild(el("dd", null, [v]));
      else dl.appendChild(el("dd", { text: v === null || v === undefined || v === "" ? "—" : String(v) }));
    }
    return dl;
  }

  function codeBlock(value, label) {
    const text = value === null || value === undefined
      ? "—（源 JSON 未提供该字段）"
      : (typeof value === "string" ? value : JSON.stringify(value, null, 2));
    return el("div", null, [
      label ? el("div", { class: "dim small", text: label }) : null,
      el("pre", { class: "code" + (label && label.indexOf("Markdown") !== -1 ? " markdown-raw" : ""), tabindex: "0", text: text })
    ]);
  }

  function rawLinks(report, extraNote) {
    const raw = (report && report.m0a && report.m0a.raw) || {};
    const links = el("div", { class: "links-row" });
    const mdHref = safeRawHref(raw.md);
    const jsonHref = safeRawHref(raw.json);
    links.appendChild(el("a", {
      class: "chip-link",
      href: mdHref,
      target: "_blank",
      rel: "noopener noreferrer",
      text: "新标签打开 M0A-REPORT.md（原始 Markdown）"
    }));
    links.appendChild(el("a", {
      class: "chip-link",
      href: jsonHref,
      target: "_blank",
      rel: "noopener noreferrer",
      text: "新标签打开 m0a-results.json（原始 JSON）"
    }));
    if (extraNote) links.appendChild(el("span", { class: "dim small", text: extraNote }));
    return links;
  }

  function renderMeta(report) {
    const meta = document.getElementById("meta");
    if (!meta) return;
    meta.textContent = "";
    if (!report) {
      meta.appendChild(el("span", { class: "chip", text: state.loading ? "数据加载中…" : "数据未加载" }));
      return;
    }
    const m0a = report.m0a || {};
    const totals = (m0a.overall && m0a.overall.innerHtmlTotals) || {};
    meta.appendChild(el("span", { class: "chip ok", text: "schema " + (report.schemaVersion || "—") }));
    meta.appendChild(el("span", { class: "chip ok", text: "最新报告日期 " + (report.latestReportDate || report.generatedAt || "—") }));
    meta.appendChild(el("span", { class: "chip", text: "M0a 源报告日期 " + (report.generatedAt || "—") }));
    meta.appendChild(el("span", { class: "chip", text: (totals.innerHtmlNonEmptyCount !== undefined ? totals.innerHtmlNonEmptyCount : "—") + " 非空 / " + (totals.htmlFragmentCount !== undefined ? totals.htmlFragmentCount : "—") + " 片段" }));
    const hasM0bEvidence = Boolean(report.m0b && (report.m0b.evidenceStatus === "measured" || report.m0b.evidenceStatus === "partial"));
    meta.appendChild(el("span", {
      class: "chip " + (hasM0bEvidence ? "ok" : "warn"),
      text: hasM0bEvidence ? "M0a 静态【估算】 · M0b 已采样（硬门 pending）" : "静态【估算】 · 待 M0b"
    }));
  }

  function renderStatusBadges(statusLabel, statusToneName, evidenceLabel, statusRaw, evidenceRaw) {
    const wrap = el("div", { class: "badge-group" });
    wrap.appendChild(badge("status: " + (statusRaw || statusLabel) + (statusRaw ? "（" + statusLabel + "）" : ""), statusToneName));
    if (evidenceLabel || evidenceRaw) {
      const text = evidenceRaw ? "evidenceStatus: " + evidenceRaw : evidenceLabel;
      wrap.appendChild(badge(text, text.indexOf("partial") !== -1 ? "warn" : (text.indexOf("measured") !== -1 ? "pass" : "pending")));
    }
    return wrap;
  }

  function renderCaveatsList(caveats, titleText) {
    const list = Array.isArray(caveats) ? caveats.filter(Boolean) : [];
    if (!list.length) return null;
    return el("div", { class: "caveats-block" }, [
      el("h4", { text: titleText || ("局限性与口径警示 caveats（" + list.length + "）") }),
      el("ul", { class: "clean caveats-list" }, list.map((c) => el("li", { text: c })))
    ]);
  }

  function rawPointerActions(pointer, label, extraButtons) {
    const href = safeLabAssetHref(pointer);
    if (href === "#") return null;
    const cleanUrl = stripQuery(href);
    const canFetchText = !/\.(?:png|jpe?g|gif|webp)$/i.test(cleanUrl);
    const links = el("div", { class: "links-row" });
    links.appendChild(el("a", {
      class: "chip-link",
      href: href,
      target: "_blank",
      rel: "noopener noreferrer",
      text: "新标签打开：" + (label || cleanUrl.split("/").pop())
    }));
    if (canFetchText) {
      const isCurrent = state.rawPreview.pointer === cleanUrl && state.rawPreview.text !== null;
      links.appendChild(el("button", {
        class: "btn secondary small-btn",
        type: "button",
        "aria-expanded": isCurrent ? "true" : "false",
        text: isCurrent ? "收起原始 JSON 预览" : (label || "查看原始 JSON"),
        onclick: () => toggleRawPreview(href)
      }));
    }
    if (extraButtons) links.appendChild(extraButtons);
    return links;
  }

  function toggleRawPreview(pointer) {
    const href = safeLabAssetHref(pointer);
    const cleanUrl = stripQuery(href);
    if (href === "#") return Promise.resolve(false);
    if (state.rawPreview.pointer === cleanUrl && state.rawPreview.text !== null) {
      state.rawPreview = { pointer: null, text: null, loading: false, error: null };
      renderView({ preserveScroll: true });
      return Promise.resolve(true);
    }
    state.rawPreview = { pointer: cleanUrl, text: null, loading: true, error: null };
    renderView({ preserveScroll: true });
    return fetch(cleanUrl, { cache: "no-cache" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status + " " + res.statusText);
        return res.text();
      })
      .then((text) => {
        let pretty = text;
        if (/\.json$/i.test(cleanUrl)) {
          try {
            pretty = JSON.stringify(JSON.parse(text), null, 2);
          } catch (_err) {
            pretty = text;
          }
        }
        if (state.rawPreview.pointer === cleanUrl) {
          state.rawPreview = { pointer: cleanUrl, text: pretty, loading: false, error: null };
        }
        renderView({ preserveScroll: true });
        return true;
      })
      .catch((err) => {
        if (state.rawPreview.pointer === cleanUrl) {
          state.rawPreview = {
            pointer: cleanUrl,
            text: null,
            loading: false,
            error: err && err.message ? err.message : String(err)
          };
        }
        renderView({ preserveScroll: true });
        return false;
      });
  }

  function renderRawPreviewPanel() {
    const rp = state.rawPreview;
    if (!rp || !rp.pointer || (!rp.loading && !rp.error && rp.text === null)) return null;
    const panel = el("section", { class: "panel raw-preview-panel", id: "raw-preview-panel", "aria-live": "polite" }, [
      el("h3", { text: "原始文件纯文本预览 · " + rp.pointer })
    ]);
    panel.appendChild(el("p", { class: "panel-sub", text: "已通过 safeLabAssetHref + stripQuery 校验，仅请求本站点内 data/raw/ 相对路径，不跨域。" }));
    if (rp.loading) {
      panel.appendChild(el("p", { class: "muted", id: "raw-preview-loading", text: "正在读取原始文件 …" }));
    } else if (rp.error) {
      panel.appendChild(el("div", { class: "error-box", id: "raw-preview-error" }, [
        el("p", { text: "读取原始文件失败：" + rp.error })
      ]));
    } else {
      panel.appendChild(el("div", { class: "links-row" }, [
        el("button", {
          class: "btn secondary small-btn",
          type: "button",
          text: "关闭预览",
          onclick: () => {
            state.rawPreview = { pointer: null, text: null, loading: false, error: null };
            renderView({ preserveScroll: true });
          }
        })
      ]));
      panel.appendChild(el("pre", { class: "code raw-json-pre", id: "raw-preview-pre", tabindex: "0", text: rp.text }));
    }
    return panel;
  }

  function renderNav(route, report) {
    const navLinks = document.querySelectorAll("#nav a[data-nav]");
    navLinks.forEach((a) => {
      const key = a.getAttribute("data-nav");
      const active = key === route.section || (key === "m0a-games" && (route.page === "game" || route.page === "template"));
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    const box = document.getElementById("nav-games");
    if (!box) return;
    box.textContent = "";
    box.appendChild(el("div", { class: "nav-label", text: "M0a 游戏（4 款）" }));
    const games = report && report.m0a && Array.isArray(report.m0a.games) ? report.m0a.games : [];
    for (const g of games) {
      const active = (route.page === "game" || route.page === "template") && route.gameId === g.id;
      const conc = g.m0aConclusion || {};
      const dot = el("span", { class: "mark " + (statusTone(conc.verdictCode === "continue-component-ir" ? "pass" : "warn")), "aria-hidden": "true" });
      const link = el("a", {
        class: "nav-link",
        href: formatRoute({ page: "game", gameId: g.id }),
        "aria-label": "查看游戏 " + g.id + " 模板审计详情"
      }, [
        dot,
        el("span", { class: "grow", text: g.id }),
        el("span", { class: "sub", text: String((g.coverageByKey && g.coverageByKey.templateSourceId && g.coverageByKey.templateSourceId.estimated && g.coverageByKey.templateSourceId.estimated.groupCount) || 0) + "组" })
      ]);
      if (active) link.setAttribute("aria-current", "page");
      box.appendChild(link);
    }
  }

  function renderGameTabs(report, activeGameId) {
    const tabs = el("div", { class: "tabs", role: "group", "aria-label": "切换游戏详情" });
    const games = (report && report.m0a && report.m0a.games) || [];
    for (const g of games) {
      const active = g.id === activeGameId;
      tabs.appendChild(el("a", {
        class: "tab",
        href: formatRoute({ page: "game", gameId: g.id }),
        "aria-current": active ? "page" : null,
        "aria-label": "切换到游戏 " + g.id,
        text: g.id
      }));
    }
    return tabs;
  }

  function phaseMetricsGroupCount(phases, conc) {
    const p0 = (phases || []).find((p) => p.id === "M0a");
    if (p0 && p0.metrics && p0.metrics.templateSourceIdGroups !== undefined) return p0.metrics.templateSourceIdGroups;
    if (conc && conc.nonSaturatedReference && conc.nonSaturatedReference.templateSourceId) {
      return conc.nonSaturatedReference.templateSourceId.groupCount;
    }
    return null;
  }

  function renderOverview(report) {
    const m0a = report.m0a || {};
    const overall = m0a.overall || {};
    const totals = overall.innerHtmlTotals || {};
    const conc = overall.m0aConclusion || {};
    const phases = Array.isArray(report.phases) ? report.phases : [];
    const games = Array.isArray(m0a.games) ? m0a.games : [];
    const frag = document.createDocumentFragment();

    frag.appendChild(el("div", { class: "page-head" }, [
      el("div", { class: "head-row" }, [
        el("h2", { text: "阶段总览 · M0a 组件模板静态审计" }),
        verdictBadge(conc)
      ]),
      el("p", { text: "数据契约 " + (report.schemaVersion || "—") + " · 生成日期口径：" + (report.generatedAtPolicy || report.generatedAt || "—") + (report.latestReportDatePolicy ? "；" + report.latestReportDatePolicy : "") })
    ]));

    const sat = conc.saturation || {};
    const groupCount = phaseMetricsGroupCount(phases, conc);
    const top50 = conc.mostConservativeTop50TemplateSourceId;
    const warnBanner = el("div", { class: "alert-warn", role: "note", id: "saturation-warning" }, [
      el("strong", { text: "饱和警示：Top-50 = " + formatPct(top50, 2) + "，存在「组数 ≤ 50」机械饱和，不能当作少数模板覆盖运行时全部 DOM 的证据。" }),
      el("ul", null, [
        el("li", { text: "templateSourceId 源码模板组数为 " + (groupCount !== null ? groupCount : "—") + "（≤50）时，Top-50 已包含全部源码模板组，覆盖率机械等于 100%（componentShapeKey 组数 " + (sat.componentShapeKeyGroupCount !== undefined ? sat.componentShapeKeyGroupCount : "—") + "，同样饱和）。" }),
        el("li", { text: "非饱和对照请看 Top-10（最保守 " + formatPct(conc.mostConservativeTop10TemplateSourceId, 2) + "）与 Top-20（最保守 " + formatPct(conc.mostConservativeTop20TemplateSourceId, 2) + "），以及 Top-1 / Top-5 / nToCover60/80 指标。" }),
        el("li", { text: "统一门结论「" + (conc.verdict || "—") + "」仅为静态预判：当前未做 M0b 运行时 MutationObserver / 调用栈实测。" })
      ])
    ]);
    frag.appendChild(warnBanner);

    const phaseM0a = phases.find((p) => p.id === "M0a") || {};
    const phaseMetrics = phaseM0a.metrics || {};
    const kpiGrid = el("div", { class: "kpi-grid", id: "overview-kpis" });
    const kpis = [
      { label: "覆盖游戏数", value: formatNum(totals.games || phaseMetrics.games || games.length), note: games.map((g) => g.id).join(" / "), cls: "accent" },
      { label: "源码模板组（templateSourceId）", value: formatNum(phaseMetrics.templateSourceIdGroups !== undefined ? phaseMetrics.templateSourceIdGroups : groupCount), note: "componentShapeKey " + formatNum(phaseMetrics.componentShapeKeyGroups) + " 组 · tagShapeKey " + formatNum(phaseMetrics.tagShapeKeyGroups) + " 组", cls: "" },
      { label: "循环子模板", value: formatNum(totals.childTemplateCount !== undefined ? totals.childTemplateCount : phaseMetrics.childTemplateCount), note: "嵌套在 ${} / 拼接操作数内独立成片", cls: "purple" },
      { label: "innerHTML 非空静态还原", value: formatNum(totals.innerHtmlExtractedCount) + " / " + formatNum(totals.innerHtmlNonEmptyCount), note: "非空 " + formatNum(totals.innerHtmlNonEmptyCount) + " 中静态还原 " + formatNum(totals.innerHtmlExtractedCount) + "（总赋值 " + formatNum(totals.innerHtmlAssignmentCount) + "，空清空 " + formatNum(totals.innerHtmlEmptyClearCount) + "，非字面量 " + formatNum(totals.innerHtmlNonLiteralCount) + "）", cls: "" },
      { label: "最保守 Top-10 / Top-20", value: formatPct(conc.mostConservativeTop10TemplateSourceId, 2) + " / " + formatPct(conc.mostConservativeTop20TemplateSourceId, 2), note: "非饱和对照（Top-50 = " + formatPct(top50, 2) + " 已饱和）", cls: "accent" },
      { label: "统一门判定（静态预判）", value: formatPct(conc.mostConservativeTop50TemplateSourceId, 2), note: conc.verdict || "—", cls: "pass" }
    ];
    for (const k of kpis) {
      kpiGrid.appendChild(el("div", { class: "kpi" }, [
        el("div", { class: "label", text: k.label }),
        el("div", { class: "value " + k.cls, text: k.value }),
        el("div", { class: "note", text: k.note })
      ]));
    }
    const verdictStrip = el("div", { class: "links-row", style: "margin:-4px 0 14px" }, [
      verdictBadge(conc),
      el("span", { class: "muted small", text: conc.gateRule || (m0a.methodology && m0a.methodology.gate) || "" })
    ]);
    frag.appendChild(kpiGrid);
    frag.appendChild(verdictStrip);

    const phasePanel = el("section", { class: "panel", id: "phases-panel" }, [
      el("h3", { text: "阶段路线图（M0a → M3）" }),
      el("p", { class: "panel-sub", text: "M0a 已完成静态模板审计；M0b / M1 / M2 / M3 当前为 pending，门禁目标取自统一门禁与里程碑文档。" })
    ]);
    const phaseGrid = el("div", { class: "phase-grid" });
    for (const p of phases) {
      const tone = statusTone(p.status);
      const statusLabel = p.status === "done" ? "已完成 done" : (p.status === "pending" ? "待开展 pending" : String(p.status || "未知"));
      const card = el("article", { class: "phase-card " + tone, id: "phase-" + p.id }, [
        el("div", { class: "phase-top" }, [
          el("span", { class: "phase-id", text: (p.id || "—") + " · " + (p.name || "") }),
          badge(statusLabel, tone)
        ]),
        el("p", { text: p.summary || "—" })
      ]);
      if (p.gate && p.gate.rule) {
        card.appendChild(el("p", { text: "门规则：" + p.gate.rule }));
      }
      if (p.gateTarget) {
        card.appendChild(el("p", { text: "门禁目标：" + p.gateTarget }));
      }
      if (p.evidenceStatus) {
        card.appendChild(el("p", { text: "证据进度 evidenceStatus：" + p.evidenceStatus + "（不等于硬门 status）" + (p.evidenceSummary ? " · " + p.evidenceSummary : "") }));
      }
      if (p.metrics) {
        const m = p.metrics;
        if (p.id === "M0a") {
          card.appendChild(el("p", { text: "实测/审计指标：游戏 " + formatNum(m.games) + " · 赋值点 " + formatNum(m.innerHtmlAssignmentCount) + " · 模板组 " + formatNum(m.templateSourceIdGroups) + " · 子模板 " + formatNum(m.childTemplateCount) }));
        } else {
          card.appendChild(el("p", { text: "阶段指标：" + Object.keys(m).slice(0, 5).map((k) => k + "=" + (typeof m[k] === "object" ? "对象" : String(m[k]))).join("，") }));
        }
      }
      card.appendChild(el("div", { class: "src", text: "出处：" + (p.gateSource || "—") }));
      phaseGrid.appendChild(card);
    }
    phasePanel.appendChild(phaseGrid);
    frag.appendChild(phasePanel);

    const matrixRows = games.map((g) => {
      const s = g.innerHtmlStats || {};
      const c = g.m0aConclusion || {};
      const tr = el("tr", {
        class: "row-link",
        tabindex: "0",
        role: "link",
        "aria-label": "进入 " + g.id + " 游戏详情",
        "data-game-id": g.id,
        onclick: () => navigateTo(formatRoute({ page: "game", gameId: g.id })),
        onkeydown: (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            navigateTo(formatRoute({ page: "game", gameId: g.id }));
          }
        }
      }, [
        el("td", null, [el("strong", { class: "id-text", text: g.id }), el("span", { class: "cell-sub", text: g.primaryBuildEntry || "—" })]),
        el("td", { class: "num", text: formatNum(s.innerHtmlAssignmentCount) }),
        el("td", { class: "num", text: formatNum(s.innerHtmlNonEmptyCount) + " / " + formatNum(s.innerHtmlExtractedCount) }),
        el("td", { class: "num", text: formatNum(s.childTemplateCount) }),
        el("td", { class: "num", text: formatNum(g.coverageByKey && g.coverageByKey.templateSourceId && g.coverageByKey.templateSourceId.estimated && g.coverageByKey.templateSourceId.estimated.groupCount) }),
        el("td", null, [meter(c.mostConservativeTop10TemplateSourceId, { label: g.id + " 最保守 Top-10" })]),
        el("td", null, [meter(c.mostConservativeTop20TemplateSourceId, { label: g.id + " 最保守 Top-20" })]),
        el("td", null, [badge(c.verdictCode || "—", VERDICT_BADGE_CLASS[c.verdictCode] || "warn"), el("span", { class: "cell-sub", text: "Top-50 " + formatPct(c.mostConservativeTop50TemplateSourceId, 2) + "（饱和）" })])
      ]);
      return tr;
    });

    const matrixPanel = el("section", { class: "panel", id: "game-matrix" }, [
      el("h3", { text: "4 游戏对比矩阵" }),
      el("p", { class: "panel-sub", text: "点击任意一行进入该游戏的 M0a 模板详情（Top 源码模板、三口径覆盖率矩阵、组件形态对照）。数值均为静态【估算】。" })
    ]);
    matrixPanel.appendChild(tableWrap([
      "游戏 / 生产源码入口",
      { label: "innerHTML 赋值", cls: "num" },
      { label: "非空 / 静态还原", cls: "num" },
      { label: "子模板", cls: "num" },
      { label: "源码模板组", cls: "num" },
      { label: "最保守 Top-10", cls: "num", title: "含 60% 参考刻度线" },
      { label: "最保守 Top-20", cls: "num", title: "含 60% 参考刻度线" },
      "统一门结论（Top-50 最保守）"
    ], matrixRows, { minWidth: "960px", ariaLabel: "4 游戏对比矩阵（可横向滚动）" }));
    matrixPanel.appendChild(el("p", { class: "count-line", text: "提示：Top-50 在组数 ≤50 时全部饱和为 100%，各游戏模板组均不足 50，因此上表同时展示 Top-10 / Top-20 作为非饱和对照。" }));
    frag.appendChild(matrixPanel);

    frag.appendChild(renderGateExplainer(report));
    return frag;
  }

  function renderGateExplainer(report) {
    const m0a = report.m0a || {};
    const conc = (m0a.overall && m0a.overall.m0aConclusion) || {};
    const methodology = (report.methodology || {});
    const details = el("details", { class: "fold", id: "gate-explainer", open: true }, [
      el("summary", { text: "统一门口径解释与诚实边界（点击折叠 / 展开）" })
    ]);
    const body = el("div", { class: "fold-body" });
    body.appendChild(kvList([
      ["统一门规则", conc.gateRule || (m0a.methodology && m0a.methodology.gate) || "—"],
      ["判定口径", "以 templateSourceId 最保守权重（estimated / occurrence / lowerBound 三组中 Top-50 覆盖率最小者）判定；阈值比较用未四舍五入精确比值。"],
      ["三档阈值", "≥60%（>= 0.60）：支持继续组件 IR（待 M0b 验证）；50%–60%（0.50 <= coverage < 0.60）：灰区需权衡；<50%（< 0.50）：建议收缩为 reconcile + 实例合批。"],
      ["非饱和参考", conc.nonSaturatedReference && conc.nonSaturatedReference.note ? conc.nonSaturatedReference.note : "—"],
      ["方法摘要", report.methodSummary || m0a.methodSummary || "—"]
    ]));
    body.appendChild(el("h4", { text: "权重方案（三组均为静态【估算】，非运行时实测）" }));
    const weights = methodology.weights || {};
    const wList = el("ul", { class: "clean" });
    for (const w of ["estimated", "occurrence", "lowerBound"]) {
      const item = weights[w];
      wList.appendChild(el("li", { text: w + "：" + (item ? (item.label + " — " + item.formula) : "—") }));
    }
    body.appendChild(wList);
    body.appendChild(el("h4", { text: "诚实声明（honestCaveats）" }));
    const caveats = el("ul", { class: "clean" });
    for (const c of (Array.isArray(conc.honestCaveats) ? conc.honestCaveats : [])) {
      caveats.appendChild(el("li", { text: c }));
    }
    body.appendChild(caveats);
    details.appendChild(body);
    return details;
  }

  function renderInnerHtmlPanel(game) {
    const s = game.innerHtmlStats || {};
    const nonLit = Array.isArray(s.nonLiteralSites) ? s.nonLiteralSites : [];
    const panel = el("section", { class: "panel" }, [
      el("h3", { text: "innerHTML 赋值统计与明细" }),
      el("p", { class: "panel-sub", text: "innerHtmlAssignmentCount = 空清空 + 非空静态还原 + 非字面量；只统计 .innerHTML = / += 赋值点，不含读取。" })
    ]);
    panel.appendChild(kvList([
      ["赋值点总数", formatNum(s.innerHtmlAssignmentCount)],
      ["空清空 / 非空", formatNum(s.innerHtmlEmptyClearCount) + " / " + formatNum(s.innerHtmlNonEmptyCount)],
      ["静态还原 / 非字面量", formatNum(s.innerHtmlExtractedCount) + " / " + formatNum(s.innerHtmlNonLiteralCount)],
      ["非空占比（非字面量/非空）", formatPct(s.nonLiteralShareOfNonEmpty, 2)],
      ["HTML 片段数 / 子模板数", formatNum(s.htmlFragmentCount) + " / " + formatNum(s.childTemplateCount)],
      ["关联 innerHTML 片段", formatNum(s.innerHtmlLinkedFragmentCount)],
      ["辅助函数调用点 / 总调用", formatNum(s.helperHtmlCallSiteCount) + " / " + formatNum(s.helperAllCallCount)]
    ]));
    panel.appendChild(el("h4", { text: "非字面量赋值点 nonLiteralSites（" + nonLit.length + "）" }));
    if (!nonLit.length) {
      panel.appendChild(el("p", { class: "dim small", text: "— 该游戏没有 nonLiteralSites 记录（0 处非字面量赋值）。" }));
    } else {
      const rows = nonLit.map((site) => el("tr", null, [
        el("td", { class: "id-text", text: (site.file || "—") + ":" + (site.line !== undefined ? site.line : "—") + ":" + (site.column !== undefined ? site.column : "—") }),
        el("td", { class: "id-text", text: site.targetExpr || "—" }),
        el("td", { class: "id-text", text: site.operator || "—" }),
        el("td", null, [badge(site.status || "—", site.status === "non-literal" ? "warn" : "pass")]),
        el("td", { class: "id-text", text: site.rhsText || "—" })
      ]));
      panel.appendChild(tableWrap(["位置 file:line:col", "赋值目标", "运算符", "状态", "右值源码 rhsText"], rows, { minWidth: "680px" }));
    }
    if (Array.isArray(s.htmlHelpers) && s.htmlHelpers.length) {
      const fold = el("details", { class: "fold" }, [el("summary", { text: "查看 HTML 辅助函数说明 htmlHelpers（" + s.htmlHelpers.length + "）" })]);
      fold.appendChild(el("div", { class: "fold-body" }, [codeBlock(s.htmlHelpers, "源 JSON innerHtmlStats.htmlHelpers")]));
      panel.appendChild(fold);
    }
    return panel;
  }

  function renderSourceContextPanel(game) {
    const ctx = game.contextStats || {};
    const loop = game.loopBoundSummary || {};
    const css = game.cssSummary || {};
    const panel = el("section", { class: "panel" }, [
      el("h3", { text: "DOM 上下文、循环边界与 CSS 汇总" })
    ]);
    panel.appendChild(kvList([
      ["静态扫描源码字节 sourceTextBytes", formatNum(ctx.sourceTextBytes)],
      ["createElement / createElementNS", formatNum(ctx.createElementCount) + " / " + formatNum(ctx.createElementNSCount)],
      ["入口 HTML 静态元素数", ctx.staticHtmlElementCounts ? Object.entries(ctx.staticHtmlElementCounts).map(([k, v]) => k + ": " + v).join("，") : "—"],
      ["内联 script 数", formatNum(ctx.inlineScriptCount)],
      ["子模板总数（loopBoundSummary）", formatNum(loop.childTemplateCount)],
      ["可静态确定循环上界 / 未知上界", formatNum(loop.withStaticLoopBoundCount) + " / " + formatNum(loop.unknownLoopBoundCount)],
      ["CSS 文件数 / 规则总数", formatNum(css.cssFileCount) + " / " + formatNum(css.totalRules)],
      ["伪元素模板占比", formatNum(css.withPseudoElementCount) + " 个模板（" + formatPct(css.withPseudoElementRatio, 2) + "）"]
    ]));
    return panel;
  }

  function renderCoverageMatrix(scopeObj, scopeId, report) {
    const m0a = report.m0a || {};
    const cutoffs = Array.isArray(m0a.cutoffs) ? m0a.cutoffs : [10, 20, 50];
    const keys = Array.isArray(m0a.keyNames) ? m0a.keyNames : ["templateSourceId", "componentShapeKey", "tagShapeKey"];
    const weights = Array.isArray(m0a.weightSchemes) ? m0a.weightSchemes : ["estimated", "occurrence", "lowerBound"];
    const byKey = scopeObj.coverageByKey || {};
    const conc = scopeObj.m0aConclusion || {};
    const sat = conc.saturation || {};

    const panel = el("section", { class: "panel", id: "coverage-matrix-panel" }, [
      el("h3", { text: "三口径 × 三权重 Top-N 覆盖率矩阵" }),
      el("p", { class: "panel-sub", text: "口径：templateSourceId / componentShapeKey / tagShapeKey；权重：estimated / occurrence / lowerBound。所有覆盖率都是静态【估算】权重比值（精确比值按 2 位小数百分比显示）。进度条白竖线为 60% 门参考线；≥60% 绿、50–60% 黄、<50% 红，并附精确百分比文本。" })
    ]);
    panel.appendChild(el("div", { class: "legend" }, [
      el("span", null, [el("i", { class: "swatch high" }), "≥60% 支持线以上"]),
      el("span", null, [el("i", { class: "swatch mid" }), "50%–60% 灰区"]),
      el("span", null, [el("i", { class: "swatch low" }), "<50% 收缩线以下"]),
      el("span", { class: "nowrap", text: "| 白竖线 = 60% 参考线" })
    ]));

    const rows = [];
    for (const keyName of keys) {
      for (const w of weights) {
        const cell = (byKey[keyName] && byKey[keyName][w]) || null;
        const cov = (cell && cell.coverage) || {};
        const isTop50Sat = keyName === "templateSourceId" ? Boolean(sat.templateSourceIdTop50Saturated) : (keyName === "componentShapeKey" ? Boolean(sat.componentShapeKeyTop50Saturated) : (cell && cell.groupCount <= 50));
        rows.push(el("tr", { "data-cov-key": keyName, "data-cov-weight": w }, [
          el("td", null, [el("code", { text: keyName })]),
          el("td", { text: WEIGHT_SHORT_LABELS[w] || w, title: WEIGHT_LABELS[w] || w }),
          el("td", { class: "num", text: cell ? formatNum(cell.groupCount) : "—" }),
          el("td", { class: "num", text: cell ? formatNum(cell.totalWeight) : "—" }),
          el("td", null, [meter(cov["10"], { label: keyName + " " + w + " Top-10" })]),
          el("td", null, [meter(cov["20"], { label: keyName + " " + w + " Top-20" })]),
          el("td", null, [meter(cov["50"], { label: keyName + " " + w + " Top-50", saturated: Boolean(isTop50Sat) })])
        ]));
      }
    }
    panel.appendChild(tableWrap([
      "分组口径 keyName",
      "权重方案（均为【估算】）",
      { label: "组数", cls: "num" },
      { label: "总权重", cls: "num" },
      { label: "Top-10", cls: "num" },
      { label: "Top-20", cls: "num" },
      { label: "Top-50（含饱和标记）", cls: "num" }
    ], rows, { minWidth: "980px", ariaLabel: scopeId + " 三口径三权重覆盖率矩阵" }));

    // Top-N 排名列表查看器（按口径与权重切换，从源模板 / 形态分组实时聚合）
    const selKey = keys.includes(state.keySel[scopeId]) ? state.keySel[scopeId] : "templateSourceId";
    state.keySel[scopeId] = selKey;
    const selW = weights.includes(state.weightSel[scopeId]) ? state.weightSel[scopeId] : "estimated";
    state.weightSel[scopeId] = selW;
    const limit = state.rankLimit[scopeId] || 20;

    const rankBox = el("div", { id: "rank-explorer", style: "margin-top:14px" });
    const toolbar = el("div", { class: "filters" });
    const keySelect = el("select", {
      id: "rank-key-select",
      "aria-label": "选择 Top-N 排名的分组口径",
      onchange: (ev) => {
        state.keySel[scopeId] = ev.target.value;
        renderView({ preserveScroll: true });
      }
    });
    for (const k of keys) {
      keySelect.appendChild(el("option", { value: k, selected: k === selKey, text: KEY_LABELS[k] || k }));
    }
    const wSelect = el("select", {
      id: "rank-weight-select",
      "aria-label": "选择 Top-N 排名的权重方案",
      onchange: (ev) => {
        state.weightSel[scopeId] = ev.target.value;
        renderView({ preserveScroll: true });
      }
    });
    for (const w of weights) {
      wSelect.appendChild(el("option", { value: w, selected: w === selW, text: WEIGHT_LABELS[w] || w }));
    }
    const limitSelect = el("select", {
      id: "rank-limit-select",
      "aria-label": "选择 Top-N 排名显示条数",
      onchange: (ev) => {
        state.rankLimit[scopeId] = Number(ev.target.value) || 20;
        renderView({ preserveScroll: true });
      }
    });
    for (const n of [10, 20, 50]) {
      limitSelect.appendChild(el("option", { value: String(n), selected: n === limit, text: "Top-" + n }));
    }
    toolbar.appendChild(el("label", { class: "field" }, ["分组口径", keySelect]));
    toolbar.appendChild(el("label", { class: "field" }, ["权重方案", wSelect]));
    toolbar.appendChild(el("label", { class: "field" }, ["显示条数", limitSelect]));

    const sourceItems = scopeObj.topTemplates || [];
    const agg = aggregateGroups(sourceItems, selKey, selW);
    const topRows = agg.rows.slice(0, limit).map((r) => {
      const sample = r.members[0] || {};
      const shapeSig = sample.componentShapeSignature || (r.members.find((m) => m.componentShapeSignature) || {}).componentShapeSignature || null;
      const cumulative = agg.totalWeight > 0
        ? agg.rows.slice(0, r.rank).reduce((s, x) => s + x.weight, 0) / agg.totalWeight
        : null;
      const idCell = el("td", null, [
        el("div", { class: "id-text", text: r.key, title: shapeSig || r.key })
      ]);
      if (selKey === "templateSourceId" && scopeId !== "__overall__") {
        idCell.textContent = "";
        idCell.appendChild(el("a", {
          href: templateHref(scopeId, r.key),
          class: "id-text",
          "data-template-id": r.key,
          text: r.key
        }));
      }
      return el("tr", null, [
        el("td", { class: "num", text: String(r.rank) }),
        idCell,
        el("td", { class: "num", text: formatNum(r.itemCount) }),
        el("td", { class: "num", text: formatNum(r.weight) }),
        el("td", null, [meter(r.share, { label: "权重占比 " + formatPct(r.share, 2) })]),
        el("td", { class: "num", text: formatPct(cumulative, 2) })
      ]);
    });
    rankBox.appendChild(toolbar);
    rankBox.appendChild(el("p", { class: "count-line", text: "Top-N 排名列表（口径 " + selKey + " · 权重 " + selW + "）：共 " + agg.groupCount + " 组、总权重 " + formatNum(agg.totalWeight) + "；当前展示前 " + Math.min(limit, agg.rows.length) + " 组。累计占比为未四舍五入比值之和。" }));
    rankBox.appendChild(tableWrap([
      { label: "排名", cls: "num" },
      "分组键 " + selKey,
      { label: "组内片段数", cls: "num" },
      { label: "组权重（静态【估算】）", cls: "num" },
      { label: "权重占比", cls: "num" },
      { label: "累计占比", cls: "num" }
    ], topRows, { minWidth: "760px", ariaLabel: "Top-N 分组排名列表" }));
    panel.appendChild(rankBox);
    return panel;
  }

  function renderTemplateDetailCard(game, tpl, report) {
    const slotCounts = tpl.slotCounts || {};
    const loopText = tpl.loopBoundEstimate !== null && tpl.loopBoundEstimate !== undefined
      ? String(tpl.loopBoundEstimate)
      : "—（loopBoundEstimate 为 null：未能静态确定循环上界，实例数回退静态出现次数）";
    const card = el("div", { class: "detail-drawer", id: "template-drawer", role: "region", "aria-label": "模板详情抽屉" });

    const head = el("div", { class: "drawer-head" }, [
      el("div", null, [
        el("div", { class: "dim small", text: (game.id || tpl.gameId || "") + " · 排名 #" + (tpl.rank !== undefined ? tpl.rank : "—") + " · " + (tpl.fragmentKind || "—") + (tpl.weightTag || "【估算】") }),
        el("h3", { text: tpl.templateSourceId || "—" })
      ]),
      el("div", { class: "links-row", style: "margin:0" }, [
        el("button", { class: "btn secondary", type: "button", "aria-label": "关闭模板详情抽屉", onclick: () => closeTemplateDrawer(game.id), text: "关闭详情 ✕" })
      ])
    ]);
    card.appendChild(head);
    card.appendChild(rawLinks(report, "原始 JSON 中包含完整字段；下方仅展示 JSON 真实存在的字段，无值显示「—」。"));

    card.appendChild(kvList([
      ["源码位置 file / startLine / startColumn", (tpl.file || "—") + " : " + (tpl.startLine !== undefined ? tpl.startLine : "—") + " : " + (tpl.startColumn !== undefined ? tpl.startColumn : "—")],
      ["骨架元素数 skeletonElementCount", formatNum(tpl.skeletonElementCount)],
      ["估算实例数 estimatedInstances", formatNum(tpl.estimatedInstances) + "（" + (tpl.weightTag || "【估算】") + "）"],
      ["实例估算依据 instanceEstimateBasis", tpl.instanceEstimateBasis || "—"],
      ["loopBoundEstimate（静态循环上界）", loopText],
      ["loopBoundSource（依据来源说明）", tpl.loopBoundSource || "—"],
      ["loopBoundRange（保守区间）", tpl.loopBoundRange ? "lower=" + String(tpl.loopBoundRange.lower) + "，upper=" + (tpl.loopBoundRange.upper === null || tpl.loopBoundRange.upper === undefined ? "null（无静态上界）" : String(tpl.loopBoundRange.upper)) : "—"],
      ["loopKind / loopSourceText", (tpl.loopKind || "—") + " / " + (tpl.loopSourceText || "—")],
      ["三档节点覆盖估算（estimatedNodes / occurrenceNodes / lowerBoundNodes）", formatNum(tpl.estimatedNodes) + " / " + formatNum(tpl.occurrenceNodes) + " / " + formatNum(tpl.lowerBoundNodes)],
      ["是否子模板 isChildTemplate", tpl.isChildTemplate === true ? "是（childTemplate：嵌套在插值/拼接内的子片段）" : (tpl.isChildTemplate === false ? "否" : "—（字段缺失）")],
      ["父模板 parentTemplateSourceId", tpl.parentTemplateSourceId || "—（无父模板 / 顶层片段）"],
      ["外部依赖数 externalDepsCount", formatNum(tpl.externalDepsCount)],
      ["伪元素数 / 列表", formatNum(tpl.pseudoElementCount) + " / " + (Array.isArray(tpl.pseudoElements) && tpl.pseudoElements.length ? tpl.pseudoElements.join(", ") : "—")],
      ["tagShapeKey（纯 tag 骨架）", tpl.tagShapeKey || "—"],
      ["componentShapeKey（形态哈希）", tpl.componentShapeKey || "—"]
    ]));

    card.appendChild(el("h4", { text: "componentShapeSignature（tag + 静态 class 签名）" }));
    card.appendChild(el("div", { class: "code-box", text: tpl.componentShapeSignature || "—（该模板未提供 componentShapeSignature）" }));

    card.appendChild(el("h4", { text: "槽位详情 slotCounts（T/A/C/S/F = Text / Attr / Class / Style / Fragment）" }));
    const pills = el("div", { class: "slot-pills" });
    for (const [fullName, shortName, desc] of SLOT_META) {
      const val = slotCounts[fullName];
      pills.appendChild(el("span", { class: "slot-pill", text: shortName + " " + (val !== undefined ? val : "—") + " · " + desc, title: fullName + "：" + (val !== undefined ? val : "字段缺失") }));
    }
    card.appendChild(pills);
    card.appendChild(el("div", { class: "small muted", text: "槽位总数 slotTotal = " + (tpl.slotTotal !== undefined ? tpl.slotTotal : "—") + "；各槽位含义：TextSlot 文本插值、AttrSlot 属性插值、ClassSlot class 插值、StyleSlot style 插值、FragmentSlot HTML 片段插值。" }));

    const detailGrid = el("div", { class: "detail-grid" });
    detailGrid.appendChild(codeBlock(tpl.loopBoundEvidence, "循环边界证据 loopBoundEvidence（字段无值显示 —）"));
    detailGrid.appendChild(codeBlock(tpl.hostContexts, "宿主上下文 hostContexts"));
    detailGrid.appendChild(codeBlock(tpl.variationEvidence, "槽位演化示例 variationEvidence（直接取自 JSON）"));
    const ext = tpl.externalDeps || {};
    detailGrid.appendChild(codeBlock({
      matchedRuleCount: ext.matchedRuleCount,
      externalAncestorClasses: ext.externalAncestorClasses,
      rootStateClasses: ext.rootStateClasses,
      nthChildSelectors: ext.nthChildSelectors,
      cssVarsUsed: ext.cssVarsUsed
    }, "外部 CSS 依赖摘要 externalDeps（externalDepsCount 为各项集合与伪元素之和，非简单 matchedRuleCount）"));
    card.appendChild(detailGrid);
    return card;
  }

  function closeTemplateDrawer(gameId) {
    const target = formatRoute({ page: "game", gameId: gameId });
    if (location.hash !== target) {
      navigateTo(target, { keepScroll: true });
    }
  }

  function renderTemplatesPanel(game, report, route) {
    const key = game.id;
    if (!state.filters[key]) state.filters[key] = { query: "", pseudoOnly: false, slotsOnly: false };
    const f = state.filters[key];
    const all = Array.isArray(game.topTemplates) ? game.topTemplates : [];
    const filtered = filterTemplates(all, f);
    const selectedId = route.page === "template" && route.gameId === game.id ? route.templateSourceId : null;
    const selectedTpl = selectedId ? all.find((t) => t.templateSourceId === selectedId) : null;

    const panel = el("section", { class: "panel", id: "templates-panel" }, [
      el("h3", { text: "Top 源码模板 ID 排行（静态【估算】）" }),
      el("p", { class: "panel-sub", text: "源报告 topTemplates 展示上限 topListLimit = " + formatNum(game.topListLimit) + "，可列出模板总数 topTemplatesTotalAvailable = " + formatNum(game.topTemplatesTotalAvailable) + "，当前已载入 " + all.length + " 条（未截断部分见原始 m0a-results.json）。点击任意模板行在下方展开完整详情（或直接进入 #/template/<gameId>/<templateSourceId> 深链）。" })
    ]);

    const searchInput = el("input", {
      type: "search",
      id: "template-filter",
      placeholder: "按 templateSourceId 或文件路径包含过滤…",
      value: f.query,
      "aria-label": "按 templateSourceId 字符串包含过滤模板",
      oninput: (ev) => {
        f.query = ev.target.value;
        updateTemplateRowsOnly(game, report, selectedId);
      }
    });
    const pseudoBox = el("input", {
      type: "checkbox",
      id: "filter-pseudo",
      checked: f.pseudoOnly ? true : null,
      "aria-label": "仅显示含伪元素的模板",
      onchange: (ev) => {
        f.pseudoOnly = ev.target.checked;
        updateTemplateRowsOnly(game, report, selectedId);
      }
    });
    const slotBox = el("input", {
      type: "checkbox",
      id: "filter-slots",
      checked: f.slotsOnly ? true : null,
      "aria-label": "仅显示槽位非空的模板",
      onchange: (ev) => {
        f.slotsOnly = ev.target.checked;
        updateTemplateRowsOnly(game, report, selectedId);
      }
    });
    panel.appendChild(el("div", { class: "filters", role: "search", "aria-label": "模板筛选条件" }, [
      el("label", { class: "field" }, ["关键词包含", searchInput]),
      el("label", { class: "field" }, [pseudoBox, "仅伪元素非空"]),
      el("label", { class: "field" }, [slotBox, "仅槽位非空（slotTotal>0）"]),
      el("span", { class: "count-line", id: "filter-count", text: "显示 " + filtered.length + " / " + all.length + " 条" })
    ]));

    panel.appendChild(el("div", { id: "template-table-holder" }));
    const holder = panel.querySelector("#template-table-holder");
    renderTemplateRowsInto(holder, game, report, filtered, selectedId);

    if (selectedId && !selectedTpl) {
      panel.appendChild(el("div", { class: "alert-warn", style: "margin-top:12px" }, [
        el("strong", { text: "未在当前游戏 topTemplates 列表中找到 templateSourceId：" + selectedId + "（源报告仅保留 topListLimit 条，完整列表见原始 JSON）。" })
      ]));
    } else if (selectedTpl) {
      panel.appendChild(renderTemplateDetailCard(game, selectedTpl, report, true));
    }
    return panel;
  }

  function buildTemplateRows(game, report, filtered, selectedId) {
    const all = Array.isArray(game.topTemplates) ? game.topTemplates : [];
    return filtered.map((t) => {
      const isSelected = selectedId && t.templateSourceId === selectedId;
      const slotCounts = t.slotCounts || {};
      const slotStr = SLOT_META.map(([full, shortName]) => shortName + (slotCounts[full] || 0)).join("/");
      const open = () => openTemplateDetail(game.id, t.templateSourceId);
      return el("tr", {
        class: "row-link" + (isSelected ? " selected" : ""),
        tabindex: "0",
        "aria-selected": isSelected ? "true" : "false",
        "data-template-id": t.templateSourceId || "",
        "aria-label": "展开模板详情 " + (t.templateSourceId || ""),
        onclick: open,
        onkeydown: (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            open();
          }
        }
      }, [
        el("td", { class: "num", text: String(t.rank !== undefined ? t.rank : "—") }),
        el("td", null, [
          el("div", { class: "id-text", text: t.templateSourceId || "—" }),
          el("span", { class: "cell-sub", text: (t.file || "—") + ":" + (t.startLine !== undefined ? t.startLine : "—") + (t.isChildTemplate ? " · 子模板" : "") })
        ]),
        el("td", { class: "num", text: formatNum(t.skeletonElementCount) }),
        el("td", null, [
          el("span", { class: "mono", text: formatNum(t.estimatedInstances) + "【估算】" }),
          el("span", { class: "cell-sub", text: t.loopBoundEstimate !== null && t.loopBoundEstimate !== undefined ? "loopBound=" + t.loopBoundEstimate + (t.loopKind ? " (" + t.loopKind + ")" : "") : "loopBound=— 回退静态出现次数" })
        ]),
        el("td", { class: "num", text: formatNum(t.estimatedNodes) + " / " + formatNum(t.occurrenceNodes) + " / " + formatNum(t.lowerBoundNodes) }),
        el("td", { class: "num", text: (t.slotTotal !== undefined ? t.slotTotal : "—") + " · " + slotStr, title: JSON.stringify(slotCounts) }),
        el("td", { class: "num", text: formatNum(t.externalDepsCount) }),
        el("td", { class: "num", text: formatNum(t.pseudoElementCount) })
      ]);
    });
  }

  function renderTemplateRowsInto(holder, game, report, filtered, selectedId) {
    holder.textContent = "";
    holder.appendChild(tableWrap([
      { label: "rank", cls: "num" },
      "templateSourceId / file:line",
      { label: "骨架元素", cls: "num" },
      "估算实例数与 loopBound 依据",
      { label: "节点估算 三档 (估/现/下)", cls: "num", title: "estimatedNodes / occurrenceNodes / lowerBoundNodes" },
      { label: "槽位 T/A/C/S/F", cls: "num" },
      { label: "外部依赖", cls: "num" },
      { label: "伪元素", cls: "num" }
    ], buildTemplateRows(game, report, filtered, selectedId), { minWidth: "980px", ariaLabel: game.id + " Top 源码模板排行（可横向滚动）" }));
  }

  function updateTemplateRowsOnly(game, report, selectedId) {
    const holder = document.getElementById("template-table-holder");
    const countEl = document.getElementById("filter-count");
    if (!holder || !countEl) return;
    const f = state.filters[game.id] || { query: "", pseudoOnly: false, slotsOnly: false };
    const filtered = filterTemplates(game.topTemplates, f);
    countEl.textContent = "显示 " + filtered.length + " / " + (game.topTemplates || []).length + " 条";
    renderTemplateRowsInto(holder, game, report, filtered, selectedId);
  }

  function openTemplateDetail(gameId, templateSourceId) {
    const hash = templateHref(gameId, templateSourceId);
    if (location.hash === hash) return;
    navigateTo(hash, { keepScroll: true });
  }

  function renderComponentShapesPanel(game) {
    const shapes = Array.isArray(game.componentShapes) ? game.componentShapes : [];
    const keyCount = (game.coverageByKey && game.coverageByKey.tagShapeKey && game.coverageByKey.tagShapeKey.estimated && game.coverageByKey.tagShapeKey.estimated.groupCount);
    const compCount = (game.coverageByKey && game.coverageByKey.componentShapeKey && game.coverageByKey.componentShapeKey.estimated && game.coverageByKey.componentShapeKey.estimated.groupCount);
    const panel = el("section", { class: "panel", id: "component-shapes" }, [
      el("h3", { text: "组件形态对照 componentShapes（" + shapes.length + " 组）" }),
      el("p", { class: "panel-sub", text: "为什么 tag 骨架会虚高：tagShapeKey 忽略 class / 属性 / 文本，只保留 tag 层级，把结构相同但类名与用途不同的模板并成同一组（该游戏 tagShapeKey " + formatNum(keyCount) + " 组 vs componentShapeKey " + formatNum(compCount) + " 组）。componentShapeSignature 为「tag + 排序静态 class」，槽位分化（slotTotalVariantsAcrossMembers）显示同一形态成员之间槽位数的分布。" })
    ]);
    const rows = shapes.map((c) => {
      const slots = c.slots || {};
      const slotStr = SLOT_META.map(([full, s]) => s + (slots[full] || 0)).join("/");
      const variants = Array.isArray(c.slotTotalVariantsAcrossMembers) ? c.slotTotalVariantsAcrossMembers.join(", ") : "—";
      const members = Array.isArray(c.templateSourceIds) ? c.templateSourceIds : [];
      const memberTemplates = (game.topTemplates || []).filter((t) => members.indexOf(t.templateSourceId) !== -1);
      const estInstances = memberTemplates.reduce((sum, t) => sum + (Number(t.estimatedInstances) || 0), 0);
      return el("tr", null, [
        el("td", { class: "id-text", text: c.componentShapeKey || "—" }),
        el("td", null, [
          el("div", { class: "id-text", text: c.componentShapeSignature || "—" }),
          el("span", { class: "cell-sub", text: "tagShape: " + (Array.isArray(c.tagShapeKeys) ? c.tagShapeKeys.join(" | ") : "—") })
        ]),
        el("td", { class: "num" }, [
          el("div", { text: "片段 " + formatNum(c.fragmentCount) }),
          el("span", { class: "cell-sub", text: "估算实例 " + formatNum(estInstances) + "【估算】" })
        ]),
        el("td", null, [el("div", { class: "mono", text: (c.slotTotal !== undefined ? c.slotTotal : "—") + " · " + slotStr }), el("span", { class: "cell-sub", text: "成员槽位总数取值: [" + variants + "]" })]),
        el("td", null, [el("div", { class: "id-text", text: members.length ? members.join("；") : "—" })])
      ]);
    });
    panel.appendChild(tableWrap([
      "componentShapeKey",
      "componentShapeSignature（tag + 静态 class）",
      { label: "片段数（实例来源片段）", cls: "num" },
      { label: "槽位分化 T/A/C/S/F", cls: "num" },
      "成员 templateSourceIds"
    ], rows, { minWidth: "980px", ariaLabel: game.id + " 组件形态对照表" }));
    return panel;
  }

  function renderChildTemplatesPanel(game) {
    const children = Array.isArray(game.childTemplates) ? game.childTemplates : [];
    const panel = el("section", { class: "panel", id: "child-templates-panel" }, [
      el("h3", { text: "循环子模板 childTemplates（" + children.length + "）" }),
      el("p", { class: "panel-sub", text: "嵌套在 ${expr} 或字符串拼接操作数内、独立提取的子模板；loopBoundEstimate 为静态可证循环长度，null 表示未能静态确定（实例外推保守处理）。" })
    ]);
    const rows = children.map((c) => el("tr", null, [
      el("td", null, [el("a", { href: templateHref(game.id, c.templateSourceId), class: "id-text", text: c.templateSourceId || "—" }), el("span", { class: "cell-sub", text: (c.file || "—") + ":" + (c.startLine || "—") })]),
      el("td", { class: "num", text: formatNum(c.skeletonElementCount) }),
      el("td", { class: "num", text: formatNum(c.estimatedInstances) }),
      el("td", { class: "num", text: c.loopBoundEstimate === null || c.loopBoundEstimate === undefined ? "—（null）" : String(c.loopBoundEstimate) }),
      el("td", { class: "id-text", text: (c.loopKind || "—") + " · " + (c.loopSourceText || "—") }),
      el("td", { class: "small muted", text: c.loopBoundSource || "—" })
    ]));
    panel.appendChild(tableWrap([
      "templateSourceId",
      { label: "骨架元素", cls: "num" },
      { label: "估算实例", cls: "num" },
      { label: "loopBoundEstimate", cls: "num" },
      "循环类型与源码",
      "loopBoundSource 依据"
    ], rows, { minWidth: "960px", ariaLabel: "循环子模板列表" }));
    return panel;
  }

  function renderGamePage(report, route) {
    const game = findGame(report, route.gameId);
    const frag = document.createDocumentFragment();
    if (!game) {
      frag.appendChild(el("div", { class: "error-box" }, [el("h2", { text: "未找到游戏数据" }), el("p", { text: "report.json 中没有游戏列表。" })]));
      return frag;
    }

    if (route.gameId && route.gameId !== game.id) {
      frag.appendChild(el("div", { class: "alert-warn" }, [
        el("strong", { text: "提示：URL 中的游戏 ID「" + route.gameId + "」不在 M0a 审计游戏列表中，已回退展示 " + game.id + "。" })
      ]));
    }

    frag.appendChild(el("div", { class: "page-head" }, [
      el("h2", { text: "M0a 模板审计 · " + game.id }),
      el("p", { text: "口径与权重均为源报告原样字段；所有节点数 / 实例数 / 覆盖率均为静态【估算】，未经 M0b 运行时实测。" })
    ]));
    frag.appendChild(renderGameTabs(report, game.id));

    const sourcePanel = el("section", { class: "panel", id: "source-info-panel" }, [
      el("h3", { text: "源码入口、版本与工作区状态" })
    ]);
    const buildEntries = Array.isArray(game.buildEntries) ? game.buildEntries : [];
    sourcePanel.appendChild(kvList([
      ["lowpoly / HTML 入口", (game.entry || "—") + " / " + (game.htmlEntry || "—")],
      ["生产源码入口 primaryBuildEntry", game.primaryBuildEntry || "—"],
      ["esbuild 构建入口 buildEntries", buildEntries.length ? buildEntries.map((b) => (b.entry || "—") + " → " + (b.outfile || "—") + (b.entryExists === false ? "（入口不存在）" : "")).join("；") : "—"],
      ["gitCommit（完整）", game.gitCommit || game.gitCommitError || "—"],
      ["gitCommit 短 sha", shortSha(game.gitCommit, 12)],
      ["工作区状态 sourceTreeDirty", game.sourceTreeDirty === false ? "干净（false，与 HEAD 一致）" : (game.sourceTreeDirty === true ? "有未提交改动（true）：" + (game.dirtySourceEntries || []).join(", ") : "—")],
      ["候选源码文件数 candidateFilesCount", formatNum(game.candidateFilesCount)],
      ["CSS 文件 cssFiles", Array.isArray(game.cssFiles) && game.cssFiles.length ? game.cssFiles.join("，") : "—（无外部 CSS 文件）"],
      ["源码目录 sourceDirs", Array.isArray(game.sourceDirs) ? game.sourceDirs.join("，") : "—"],
      ["排除的顶层目录", Array.isArray(game.excludedTopLevelDirs) ? game.excludedTopLevelDirs.join("，") : "—"]
    ]));
    if (Array.isArray(game.manifestNotes) && game.manifestNotes.length) {
      const ul = el("ul", { class: "clean" });
      game.manifestNotes.forEach((n) => ul.appendChild(el("li", { text: n })));
      sourcePanel.appendChild(el("h4", { text: "入口解析说明 manifestNotes" }));
      sourcePanel.appendChild(ul);
    }
    const filesFold = el("details", { class: "fold" }, [el("summary", { text: "展开候选源码文件清单 candidateFiles（" + (game.candidateFiles || []).length + "）与生产构建映射 scriptMappings" })]);
    filesFold.appendChild(el("div", { class: "fold-body" }, [
      codeBlock(game.candidateFiles, "candidateFiles"),
      codeBlock(game.scriptMappings, "scriptMappings")
    ]));
    sourcePanel.appendChild(filesFold);
    frag.appendChild(sourcePanel);
    frag.appendChild(renderInnerHtmlPanel(game));
    frag.appendChild(renderSourceContextPanel(game));
    frag.appendChild(renderCoverageMatrix(game, game.id, report));
    frag.appendChild(renderTemplatesPanel(game, report, route));
    frag.appendChild(renderChildTemplatesPanel(game));
    frag.appendChild(renderComponentShapesPanel(game));
    frag.appendChild(rawLinksPanel(report));
    return frag;
  }

  function rawLinksPanel(report) {
    const p = el("section", { class: "panel" }, [
      el("h3", { text: "原始报告入口" }),
      el("p", { class: "panel-sub", text: "raw 指针自带内容哈希 ?v=（sha256 前 10 位）；内嵌预览 Markdown 时去掉 ?v= 部分再请求纯文本。" })
    ]);
    p.appendChild(rawLinks(report, "查看完整方法论与字段说明请打开 Markdown 报告"));
    return p;
  }

  function renderRawPage(report) {
    const source = report.source || {};
    const m = report.methodology || {};
    const raw = (report.m0a && report.m0a.raw) || {};
    const frag = document.createDocumentFragment();

    frag.appendChild(el("div", { class: "page-head" }, [
      el("h2", { text: "原始报告与门禁口径" }),
      el("p", { text: "本页展示 source 来源哈希、m0aSchema、方法论与 limitations 原文，并提供 M0A-REPORT.md 内嵌纯文本预览。" })
    ]));

    const sourcePanel = el("section", { class: "panel", id: "source-block" }, [
      el("h3", { text: "数据来源 source（相对标签 + LF 规范字节 sha256）" })
    ]);
    sourcePanel.appendChild(kvList([
      ["schemaVersion（看板契约）", report.schemaVersion || "—"],
      ["m0aSchema（源报告 schema）", source.m0aSchema || "—"],
      ["generatedAt / m0aGeneratedAt", (report.generatedAt || "—") + " / " + (source.m0aGeneratedAt || "—")],
      ["latestReportDate（各源报告最大日期）", report.latestReportDate || "—"],
      ["typoraBaselineCommit（短 12 位）", shortSha(source.typoraBaselineCommit, 12) + "（完整：" + (source.typoraBaselineCommit || "—") + "）"],
      ["sourceResultSha256（前 12 位）", shortSha(source.sourceResultSha256, 12) + "（完整：" + (source.sourceResultSha256 || "—") + "）"],
      ["sourceReportMdSha256（前 12 位）", shortSha(source.sourceReportMdSha256, 12)],
      ["auditCommit", source.auditCommit === null ? "null（无独立 commit 元数据，由 sourceResultSha256 锁定版本）" : String(source.auditCommit || "—")],
      ["sourceReportRel", source.sourceReportRel || "—"],
      ["sourceReportMdRel", source.sourceReportMdRel || "—"],
      ["typoraBaselineRel", source.typoraBaselineRel || "—"]
    ]));
    sourcePanel.appendChild(rawLinks(report, "链接指向 data/raw/ 下的原样副本（LF 字节）"));
    frag.appendChild(sourcePanel);

    const methodPanel = el("section", { class: "panel", id: "methodology-panel" }, [
      el("h3", { text: "方法摘要 methodSummary 与方法论 methodology" }),
      el("p", { class: "muted small", text: report.methodSummary || "—" })
    ]);
    const methodKeys = Object.keys(m).filter((k) => k !== "limitations");
    for (const k of methodKeys) {
      const v = m[k];
      const text = typeof v === "string" ? v : JSON.stringify(v, null, 2);
      const fold = el("details", { class: "fold", open: k === "gate" }, [
        el("summary", { text: "methodology." + k })
      ]);
      fold.appendChild(el("div", { class: "fold-body" }, [el("pre", { class: "code", tabindex: "0", text: text || "—" })]));
      methodPanel.appendChild(fold);
    }
    methodPanel.appendChild(el("h4", { text: "方法局限 methodology.limitations（" + (Array.isArray(m.limitations) ? m.limitations.length : 0) + "）" }));
    const limList = el("ul", { class: "clean", id: "limitations-list" });
    for (const item of (Array.isArray(m.limitations) ? m.limitations : [])) {
      limList.appendChild(el("li", { text: item }));
    }
    methodPanel.appendChild(limList);
    frag.appendChild(methodPanel);

    frag.appendChild(renderGateExplainer(report));

    const mdPanel = el("section", { class: "panel", id: "raw-markdown-panel" }, [
      el("h3", { text: "M0A-REPORT.md 原始 Markdown 内嵌查看" }),
      el("p", { class: "panel-sub", text: "数据源指针：" + (raw.md || "—") + "（fetch 时去掉 ?v= 查询串，只请求本地同目录 data/raw/M0A-REPORT.md）" })
    ]);
    const mdHolder = el("div", { id: "raw-md-holder" });
    const toggleBtn = el("button", {
      class: "btn",
      type: "button",
      id: "load-raw-md-btn",
      "aria-expanded": state.mdCache !== null ? "true" : "false",
      text: state.mdCache !== null ? "收起内嵌 Markdown" : "加载并展开 M0A-REPORT.md 纯文本"
    });
    toggleBtn.addEventListener("click", () => {
      if (state.mdCache !== null) {
        state.mdCache = null;
        renderView({ preserveScroll: true });
        return;
      }
      loadRawMarkdown(report).then(() => renderView({ preserveScroll: true }));
    });
    mdPanel.appendChild(toggleBtn);

    if (state.mdLoading) {
      mdHolder.appendChild(el("p", { class: "muted", text: "正在读取原始 Markdown …" }));
    } else if (state.mdError) {
      mdHolder.appendChild(el("div", { class: "error-box" }, [el("p", { text: "读取 Markdown 失败：" + state.mdError })]));
    } else if (state.mdCache !== null) {
      mdHolder.appendChild(el("pre", { class: "code markdown-raw", id: "raw-md-pre", tabindex: "0", text: state.mdCache }));
    }
    mdPanel.appendChild(mdHolder);
    frag.appendChild(mdPanel);

    const expModel = experimentCardsModel(report);
    const expPanel = el("section", { class: "panel", id: "experiments-link-panel" }, [
      el("h3", { text: "后续实验数据入口 experiments" }),
      el("p", { class: "muted small", text: "当前 report.experiments 共 " + expModel.count + " 条实验记录（已实测原型/采样 " + expModel.measuredCount + " 条，待实测 pending " + expModel.pendingCount + " 条，收录图片 " + expModel.imageCount + " 张）；顶层 report.m0b 节点为「" + (report.m0b && report.m0b.evidenceStatus ? report.m0b.evidenceStatus : "未采集") + "」。" })
    ]);
    const expLinks = el("div", { class: "links-row" }, [
      el("a", { class: "chip-link", href: "#/experiments", text: "前往「实验与原型实测」查看全部 " + expModel.count + " 条实验与图片画廊 →" }),
      el("a", { class: "chip-link", href: "#/render", text: "前往「渲染比对」查看基准/候选/差异图 →" }),
      el("a", { class: "chip-link", href: "#/m0b", text: "前往「M0b 运行时实测」查看两款游戏运行时指标 →" })
    ]);
    expPanel.appendChild(expLinks);
    frag.appendChild(expPanel);
    return frag;
  }

  function loadRawMarkdown(report) {
    const raw = (report.m0a && report.m0a.raw) || {};
    const checked = safeLabAssetHref(raw.md);
    if (checked === "#") {
      state.mdError = "原始 Markdown 指针未通过 data/raw/ 安全校验";
      renderView({ preserveScroll: true });
      return Promise.resolve(false);
    }
    const url = stripQuery(checked);
    state.mdLoading = true;
    state.mdError = null;
    renderView({ preserveScroll: true });
    return fetch(url, { cache: "no-cache" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status + " " + res.statusText);
        return res.text();
      })
      .then((text) => {
        state.mdCache = text;
        state.mdLoading = false;
      })
      .catch((err) => {
        state.mdLoading = false;
        state.mdError = err && err.message ? err.message : String(err);
      });
  }

  function renderM0bGameCard(game) {
    const card = el("article", { class: "panel m0b-game-card", "data-m0b-game": game.id }, [
      el("div", { class: "head-row" }, [
        el("h3", { text: game.title }),
        renderStatusBadges(game.statusLabel, game.tone, game.evidenceLabel, game.status, game.evidenceStatus)
      ]),
      el("p", { class: "panel-sub", text: game.summary })
    ]);

    if (!game.hasEvidence) {
      card.appendChild(el("div", { class: "empty-state", text: "未运行/待实测：该游戏暂无 M0b 运行时采样数据（以下空指标以「—」占位）。" }));
    }

    const kpiGrid = el("div", { class: "metric-grid" }, [
      el("div", { class: "metric-tile" }, [
        el("div", { class: "metric-label", text: "sampling stepsPassed / stepsTotal" }),
        el("div", { class: "metric-value accent", text: game.sampling.stepsText }),
        el("div", { class: "metric-note", text: "flowOk = " + game.sampling.flowOkText + " · stepsCompletionRate " + formatPct(game.sampling.stepsCompletionRate, 2) })
      ]),
      el("div", { class: "metric-tile" }, [
        el("div", { class: "metric-label", text: "domWrites 调用 calls / 变更 changed（实测）" }),
        el("div", { class: "metric-value", text: game.domWrites.callsText + " / " + game.domWrites.changedText }),
        el("div", { class: "metric-note", text: "changeRate 变更率 " + game.domWrites.changeRateText + " · 口径 " + game.domWrites.source })
      ]),
      el("div", { class: "metric-tile" }, [
        el("div", { class: "metric-label", text: "componentMatchedWriteShare（实测归因占比）" }),
        el("div", { class: "metric-value pass", text: game.attribution.componentMatchedPct }),
        el("div", { class: "metric-note", text: "componentMatched 层写入占比（非 L1 占比）" })
      ]),
      el("div", { class: "metric-tile" }, [
        el("div", { class: "metric-label", text: "anyTemplateMatchedWriteShare（实测归因占比）" }),
        el("div", { class: "metric-value accent", text: game.attribution.anyTemplateMatchedPct }),
        el("div", { class: "metric-note", text: "任一模板层（含 tag 层）匹配写入占比" })
      ])
    ]);
    card.appendChild(kpiGrid);

    card.appendChild(el("p", {
      class: "small muted",
      text: "采样上下文：视口 " + (game.sampling.viewport || "—") + "，DPR " + (game.sampling.devicePixelRatio !== null ? String(game.sampling.devicePixelRatio) : "—") +
        "，采样耗时 " + (game.sampling.durationMs !== null ? formatNum(game.sampling.durationMs) + " ms" : "—") +
        "；innerHTML 调用/变更 " + formatNum(game.innerHtml.calls) + " / " + formatNum(game.innerHtml.changed) +
        "（空清空 " + formatNum(game.innerHtml.empty) + "，截断 " + formatNum(game.innerHtml.truncated) + "）。" +
        (game.sampling.failedSteps.length ? " 未通过步骤：" + game.sampling.failedSteps.join("、") : " 未通过步骤：无。")
    }));
    if (game.sampling.flowError) {
      card.appendChild(el("p", { class: "small", text: "flowError：" + game.sampling.flowError }));
    }

    card.appendChild(el("h4", { text: "L1 / L2 / L3 归类占比【估算】（工程分类估算，非实测 IR 执行结果）" }));
    if (!game.tierEstimate.hasTierData) {
      card.appendChild(el("p", { class: "dim small", text: "—（源报告未提供 tierEstimate 数据）" }));
    } else {
      const tierGrid = el("div", { class: "metric-grid tier-estimate-grid" });
      for (const t of game.tierEstimate.tiers) {
        tierGrid.appendChild(el("div", { class: "metric-tile est-tile" }, [
          el("div", { class: "metric-label", text: t.label + " 调用占比【估算】" }),
          el("div", { class: "metric-value purple", text: t.shareOfCallsText }),
          el("div", { class: "metric-note", text: "【估算】变更占比 " + t.shareOfChangedText + " · 调用 " + formatNum(t.calls) + " / 变更 " + formatNum(t.changed) })
        ]));
      }
      card.appendChild(tierGrid);
      card.appendChild(el("p", { class: "small dim", text: (game.tierEstimate.label || "【估算】") + " 说明：" + game.tierEstimate.scopeNote + (game.tierEstimate.conservationText ? " · 守恒校验：" + game.tierEstimate.conservationText : "") }));
    }

    card.appendChild(el("h4", { text: "DOM 写入 API 热点摘要（实测计数）" }));
    card.appendChild(el("p", { class: "hotspot-summary", text: "热点摘要：" + game.hotspotSummary }));
    if (game.hotspots.length) {
      const rows = game.hotspots.map((h) => el("tr", null, [
        el("td", null, [el("code", { text: h.api }), el("span", { class: "cell-sub", text: h.label })]),
        el("td", { class: "num", text: h.callsText }),
        el("td", { class: "num", text: h.changedText }),
        el("td", { class: "num", text: h.calls !== null && h.changed !== null && h.calls > 0 ? formatPct(h.changed / h.calls, 2) : "—" })
      ]));
      card.appendChild(tableWrap(["写入 API", { label: "调用次数 calls", cls: "num" }, { label: "实际变更 changed", cls: "num" }, { label: "变更率（派生比值）", cls: "num" }], rows, { minWidth: "420px", ariaLabel: game.id + " DOM 写入 API 热点表" }));
    }
    if (game.mutationObserverText) {
      card.appendChild(el("p", { class: "small dim", text: "MutationObserver 记录（实测）：" + game.mutationObserverText }));
    }

    if (game.attribution.coverageRows.length || game.attribution.tierCounts.length) {
      const attrFold = el("details", { class: "fold" }, [
        el("summary", { text: "展开 innerHTML 模板形态归因与层级拆分（实测归因占比）" })
      ]);
      const body = el("div", { class: "fold-body" });
      body.appendChild(kvList([
        ["capturedMarkupWrites / parseableWrites", formatNum(game.attribution.capturedMarkupWrites) + " / " + formatNum(game.attribution.parseableWrites)],
        ["parsedElementNodes / unparseableWrites", formatNum(game.attribution.parsedElementNodes) + " / " + formatNum(game.attribution.unparseableWrites)],
        ["健康核验 pageError / consoleError / dataQualityOk", formatNum(game.health.pageErrorCount) + " / " + formatNum(game.health.consoleErrorCount) + " / " + game.health.dataQualityOkText]
      ]));
      if (game.attribution.coverageRows.length) {
        body.appendChild(tableWrap(["归因口径", { label: "写入数", cls: "num" }, { label: "节点数", cls: "num" }, { label: "写入占比", cls: "num" }, { label: "节点占比", cls: "num" }],
          game.attribution.coverageRows.map((r) => el("tr", null, [
            el("td", null, [el("code", { text: r.key })]),
            el("td", { class: "num", text: formatNum(r.writes) }),
            el("td", { class: "num", text: formatNum(r.nodes) }),
            el("td", { class: "num", text: r.writeShareText }),
            el("td", { class: "num", text: r.nodeShareText })
          ])), { minWidth: "460px", ariaLabel: game.id + " 模板归因覆盖率" }));
      }
      if (game.attribution.tierCounts.length) {
        body.appendChild(el("h4", { text: "五层归因 tierCounts（实测捕获占比）" }));
        body.appendChild(tableWrap(["归因层", { label: "写入数", cls: "num" }, { label: "节点数", cls: "num" }, { label: "写入占比", cls: "num" }, { label: "节点占比", cls: "num" }],
          game.attribution.tierCounts.map((r) => el("tr", null, [
            el("td", { text: r.label }),
            el("td", { class: "num", text: formatNum(r.writes) }),
            el("td", { class: "num", text: formatNum(r.nodes) }),
            el("td", { class: "num", text: r.writeShareText }),
            el("td", { class: "num", text: r.nodeShareText })
          ])), { minWidth: "480px", ariaLabel: game.id + " tierCounts 归因表" }));
      }
      if (game.attribution.topShapes.length) {
        body.appendChild(el("h4", { text: "运行时 Top 形态 topShapes（按节点数排序，实测）" }));
        body.appendChild(tableWrap(["#", "componentShapeKey / 签名", { label: "节点数", cls: "num" }, { label: "节点占比", cls: "num" }, "匹配模板源"],
          game.attribution.topShapes.map((s) => el("tr", null, [
            el("td", { class: "num", text: String(s.rank) }),
            el("td", null, [el("div", { class: "id-text", text: s.componentShapeKey }), el("span", { class: "cell-sub", text: s.signature })]),
            el("td", { class: "num", text: formatNum(s.nodes) }),
            el("td", { class: "num", text: s.nodeShareText }),
            el("td", { class: "small muted", text: s.matchedText })
          ])), { minWidth: "560px", ariaLabel: game.id + " Top 运行时形态" }));
      }
      attrFold.appendChild(body);
      card.appendChild(attrFold);
    }

    const caveatsNode = renderCaveatsList(game.caveats);
    if (caveatsNode) card.appendChild(caveatsNode);

    const actionLinks = el("div", { class: "links-col" });
    if (game.hasRaw) {
      actionLinks.appendChild(rawPointerActions(game.raw, "查看原始 JSON：" + game.id));
    }
    card.appendChild(actionLinks);
    return card;
  }

  function renderM0bPage(report) {
    const model = m0bSummaryModel(report);
    const frag = document.createDocumentFragment();
    const pageHead = el("div", { class: "page-head" }, [
      el("div", { class: "head-row" }, [
        el("h2", { text: "M0b 运行时实测 · DOM 采样与模板覆盖复核" }),
        renderStatusBadges(model.statusLabel, model.tone, model.evidenceLabel, model.status, model.evidenceStatus)
      ]),
      el("p", { text: model.summary })
    ]);
    frag.appendChild(pageHead);

    frag.appendChild(el("div", { class: "alert-info evidence-note", id: "m0b-evidence-note", role: "note" }, [
      el("strong", { text: "「实测 vs 估算」区分说明：" }),
      el("span", { text: "【实测】= 页面内包装器 / MutationObserver / innerHTML 采样真实捕获的调用次数、变更次数与写入占比（如 stepsPassed/stepsTotal、domWriteCalls、componentMatchedWriteShare、anyTemplateMatchedWriteShare）；【估算】= 基于捕获调用与 M0a 静态模板匹配推导的 L1/L2/L3 分层占比，并非真实执行组件 IR 的实测耗时。实验原型采样（evidenceStatus: measured）也不等于阶段硬门验收通过（phases[].status 仍为 pending），本采样不含 60s 干净窗 frameMs / FPS / wallToSettled 计时硬门。" })
    ]));

    const rawSummaryLinks = el("div", { class: "links-row" });
    for (const item of model.rawLinks) {
      rawSummaryLinks.appendChild(el("a", { class: "chip-link", href: item.href, target: "_blank", rel: "noopener noreferrer", text: item.label }));
      if (item.isJson) {
        rawSummaryLinks.appendChild(el("button", {
          class: "btn secondary small-btn",
          type: "button",
          "data-preview-pointer": item.pointer,
          text: "查看原始 JSON：" + item.key,
          onclick: () => toggleRawPreview(item.pointer)
        }));
      }
    }
    if (rawSummaryLinks.childNodes.length) {
      frag.appendChild(el("section", { class: "panel", id: "m0b-raw-links-panel" }, [
        el("h3", { text: "M0b 原始报告入口与内嵌预览" }),
        el("p", { class: "panel-sub", text: "href 均指向通过校验的 data/raw/ 相对指针（带 ?v= sha10 内容哈希）；点击「查看原始 JSON」在当前页内拉取纯文本预览。" }),
        rawSummaryLinks
      ]));
    }

    const previewPanel = renderRawPreviewPanel();
    if (previewPanel) frag.appendChild(previewPanel);

    if (!model.available) {
      frag.appendChild(el("section", { class: "panel empty-panel", id: "m0b-empty-state" }, [
        el("h3", { text: "M0b 尚未采集/未实测" }),
        el("p", { class: "empty", text: "M0b 尚未采集/未实测：当前 report.json " + (model.present ? "中 m0b 节点尚未具备完整运行时 JSON 实测数据" : "尚无顶层 m0b 节点") + "。上方状态与原始链接已按实际字段展示，下方仅列出已配置的游戏条目与已有原始附件。" })
      ]));
    }

    if (model.available) {
      const agg = model.aggregate;
      const aggGrid = el("div", { class: "kpi-grid", id: "m0b-aggregate-kpis" }, [
        el("div", { class: "kpi" }, [
          el("div", { class: "label", text: "已实测游戏数 aggregate.measuredGames" }),
          el("div", { class: "value accent", text: formatNum(agg.measuredGames) + " / " + formatNum(agg.expectedGames) }),
          el("div", { class: "note", text: "clash-royale 与 boxhead 运行时 JSON 覆盖" })
        ]),
        el("div", { class: "kpi" }, [
          el("div", { class: "label", text: "汇总采样步骤通过 stepsPassed / stepsTotal" }),
          el("div", { class: "value pass", text: agg.stepsText }),
          el("div", { class: "note", text: "通过率 " + formatPct(agg.stepsCompletionRate, 2) + "（实测）" })
        ]),
        el("div", { class: "kpi" }, [
          el("div", { class: "label", text: "汇总 DOM 写调用 / 实际变更" }),
          el("div", { class: "value", text: formatNum(agg.domWriteCalls) + " / " + formatNum(agg.domWriteChanged) }),
          el("div", { class: "note", text: "总体变更率 " + agg.changeRateText + "（实测计数）" })
        ]),
        el("div", { class: "kpi" }, [
          el("div", { class: "label", text: "数据质量自检 dataQualityOkCount" }),
          el("div", { class: "value purple", text: formatNum(agg.dataQualityOkCount) + " 款通过" }),
          el("div", { class: "note", text: "包装器计数与归因守恒自检通过的游戏数" })
        ])
      ]);
      frag.appendChild(el("section", { class: "panel", id: "m0b-aggregate-panel" }, [
        el("h3", { text: "跨游戏汇总指标 aggregate（实测汇总）" }),
        aggGrid
      ]));
    }

    const gameGrid = el("div", { class: "m0b-games-grid" }, model.games.map((g) => renderM0bGameCard(g)));
    frag.appendChild(gameGrid);

    const caveatsNode = renderCaveatsList(model.caveats, "M0b 整体局限与口径警示 caveats（" + model.caveats.length + "）");
    if (caveatsNode) {
      frag.appendChild(el("section", { class: "panel", id: "m0b-caveats-panel" }, [caveatsNode]));
    }

    if (model.sourceFiles.length) {
      const srcPanel = el("section", { class: "panel", id: "m0b-source-panel" }, [
        el("h3", { text: "M0b 源文件清单 m0b.source.files" }),
        el("p", { class: "panel-sub", text: "来源目录标签：" + (model.sourceRootLabel || "—") + "（相对标签，非机器绝对路径）" })
      ]);
      const srcLinks = el("div", { class: "links-col" });
      for (const f of model.sourceFiles) {
        if (!f.raw) {
          srcLinks.appendChild(el("div", { class: "small muted", text: f.rel + " · sha256 " + (f.sha256 || "—") }));
          continue;
        }
        srcLinks.appendChild(el("div", { class: "source-file-row" }, [
          el("div", { class: "small", text: f.rel + " · sha256 " + f.sha256 }),
          rawPointerActions(f.raw, f.isJson ? "查看原始 JSON（" + f.rel.split("/").pop() + "）" : "预览文本：" + f.rel.split("/").pop())
        ]));
      }
      srcPanel.appendChild(srcLinks);
      frag.appendChild(srcPanel);
    }

    return frag;
  }

  function renderExperimentCard(card) {
    const article = el("article", {
      class: "panel experiment-card",
      id: "experiment-" + card.id.replace(/[^A-Za-z0-9_-]/g, "-"),
      "data-experiment-id": card.id
    }, [
      el("div", { class: "head-row" }, [
        el("h3", { text: card.name }),
        badge(card.statusLabel, card.tone)
      ]),
      el("div", { class: "chip-row" }, [
        el("span", { class: "chip", text: "id: " + card.id }),
        el("span", { class: "chip", text: "阶段: " + card.phase }),
        el("span", { class: "chip", text: "图片 " + card.images.length + " 张 · 附件 " + card.artifacts.length + " 个" })
      ]),
      el("p", { class: "experiment-summary", text: card.summary })
    ]);

    if (card.hasMetrics) {
      article.appendChild(el("h4", { text: "关键指标 metrics（原型采样实测值）" }));
      if (card.scalarMetrics.length) {
        const grid = el("div", { class: "metric-grid" });
        for (const m of card.scalarMetrics) {
          grid.appendChild(el("div", { class: "metric-tile" }, [
            el("div", { class: "metric-label", text: m.label }),
            el("div", { class: "metric-value compact", text: m.valueText })
          ]));
        }
        article.appendChild(grid);
      }
      for (const nm of card.nestedMetrics) {
        const fold = el("details", { class: "fold metric-fold", open: nm.defaultOpen ? true : null }, [
          el("summary", { text: nm.label + "（" + (nm.flatPairs.length ? "关键键值摘要 + " : "") + "JSON 明细）" })
        ]);
        const body = el("div", { class: "fold-body" });
        if (nm.flatPairs.length) {
          body.appendChild(el("dl", { class: "kv" }, nm.flatPairs.reduce((acc, pair) => {
            acc.push(el("dt", { text: pair.key }), el("dd", { text: pair.valueText }));
            return acc;
          }, [])));
        }
        body.appendChild(el("pre", { class: "code", tabindex: "0", text: nm.jsonText }));
        fold.appendChild(body);
        article.appendChild(fold);
      }
    } else {
      article.appendChild(el("p", { class: "dim small", text: "metrics：—（该实验暂无结构化数值指标）" }));
    }

    const caveatsNode = renderCaveatsList(card.caveats);
    if (caveatsNode) article.appendChild(caveatsNode);

    if (card.images.length) {
      article.appendChild(el("h4", { text: "对比图片画廊（" + card.images.length + " 张，点击查看原图）" }));
      const gallery = el("div", { class: "gallery-grid", "data-gallery-for": card.id });
      for (const img of card.images) {
        const href = safeLabAssetHref(img.src);
        if (!isAllowedGallerySrc(href)) continue;
        const link = el("a", {
          class: "gallery-item",
          href: href,
          target: "_blank",
          rel: "noopener",
          title: "点击在新标签放大查看原图：" + img.caption
        }, [
          el("div", { class: "thumb-frame" }, [
            el("img", {
              class: "gallery-thumb",
              loading: "lazy",
              src: href,
              alt: img.alt,
              decoding: "async"
            })
          ]),
          el("div", { class: "gallery-caption", text: img.caption }),
          el("div", { class: "gallery-sub", text: img.shortLabel })
        ]);
        gallery.appendChild(link);
      }
      if (gallery.childNodes.length) article.appendChild(gallery);
      else article.appendChild(el("p", { class: "dim small", text: "图片指针未通过白名单目录校验（仅允许 data/raw/experiments/ 或 data/raw/m0b/），已跳过展示。" }));
    }

    if (card.artifacts.length) {
      article.appendChild(el("h4", { text: "原始附件 artifacts（" + card.artifacts.length + " 个）" }));
      const list = el("ul", { class: "clean artifact-list" });
      for (const a of card.artifacts) {
        const href = safeLabAssetHref(a.href);
        if (href === "#") continue;
        const row = el("li", { class: "artifact-row" }, [
          el("a", { href: href, target: "_blank", rel: "noopener noreferrer", text: a.label }),
          el("span", { class: "dim small", text: "（" + stripQuery(href) + "）" })
        ]);
        if (a.isJson) {
          row.appendChild(el("button", {
            class: "btn secondary small-btn",
            type: "button",
            text: "查看原始 JSON",
            onclick: () => toggleRawPreview(href)
          }));
        }
        list.appendChild(row);
      }
      if (list.childNodes.length) article.appendChild(list);
    }

    return article;
  }

  function rcNavigateToCase(caseId, replace) {
    const hash = formatRoute({ page: "render", renderCaseId: caseId || null });
    if (typeof history !== "undefined" && history.replaceState) {
      history.replaceState(null, "", hash);
    } else if (typeof location !== "undefined") {
      location.hash = hash;
      return;
    }
    state.route = parseRoute(hash);
    state.renderCompare.caseId = caseId || null;
    state.renderCompare.viewKey = null;
    state.renderCompare.viewMode = "single";
    renderView({ preserveScroll: true });
  }

  function rcViewImageEl(view, extraClass) {
    return el("img", {
      class: ("rc-img" + (extraClass ? " " + extraClass : "")).trim(),
      src: view.href,
      alt: view.alt,
      loading: "lazy",
      decoding: "async"
    });
  }

  function rcBuildDetail(caseItem, rcState) {
    const detail = el("section", { class: "panel rc-detail", id: "rc-detail", "aria-label": "渲染比对详情" });
    const headId = el("div", { class: "rc-detail-head" }, [
      el("h2", { class: "rc-detail-title", text: caseItem.title || caseItem.id })
    ]);
    headId.appendChild(badge(caseItem.badge.label, caseItem.badge.tone));
    detail.appendChild(headId);
    detail.appendChild(el("p", { class: "rc-case-id dim small", text: "用例 id：" + caseItem.id + (caseItem.group ? " · 分组 " + caseItem.group : "") }));
    if (caseItem.reason) {
      detail.appendChild(el("p", { class: "rc-reason", text: caseItem.reason }));
    }

    const isCompare = rcState.viewMode === "compare";
    const tabs = el("div", { class: "tabs rc-view-tabs", role: "group", "aria-label": "选择视图" });
    for (const view of caseItem.views) {
      const active = !isCompare && rcState.viewKey === view.key;
      tabs.appendChild(el("button", {
        class: "tab rc-view-tab" + (active ? " active" : ""),
        type: "button",
        "data-view-key": view.key,
        "aria-pressed": active ? "true" : "false",
        "aria-label": "显示视图：" + view.label,
        text: view.label,
        onclick: () => {
          state.renderCompare.viewMode = "single";
          state.renderCompare.viewKey = view.key;
          renderView({ preserveScroll: true });
        }
      }));
    }
    tabs.appendChild(el("button", {
      class: "tab rc-view-tab rc-compare-tab" + (isCompare ? " active" : ""),
      type: "button",
      "data-view-key": "compare",
      "aria-pressed": isCompare ? "true" : "false",
      "aria-label": "并排对比",
      text: "并排对比",
      onclick: () => {
        state.renderCompare.viewMode = "compare";
        renderView({ preserveScroll: true });
      }
    }));
    detail.appendChild(tabs);

    if (!caseItem.views.length) {
      detail.appendChild(el("div", { class: "rc-stage empty-state", text: "该用例暂无可用视图图片。" }));
    } else if (isCompare) {
      let compareViews = caseItem.views.filter((v) => v.key === "reference" || v.key === "candidate");
      if (!compareViews.length) compareViews = caseItem.views.filter((v) => v.key !== "diff");
      if (!compareViews.length) compareViews = caseItem.views.slice();
      const grid = el("div", { class: "rc-compare-grid" });
      for (const view of compareViews) {
        const fig = el("figure", { class: "rc-figure" }, [
          el("figcaption", { text: view.label }),
          rcViewImageEl(view)
        ]);
        grid.appendChild(fig);
      }
      detail.appendChild(grid);
    } else {
      const activeView = caseItem.views.find((v) => v.key === rcState.viewKey) || caseItem.views[0];
      const isDiff = activeView.key === "diff";
      const stage = el("div", { class: "rc-stage" + (isDiff ? " rc-stage-light" : "") }, [
        el("div", { class: "rc-stage-label", text: activeView.label }),
        rcViewImageEl(activeView)
      ]);
      detail.appendChild(stage);
    }

    if (caseItem.metrics.length) {
      detail.appendChild(el("h3", { text: "指标 metrics" }));
      const grid = el("div", { class: "rc-metrics" });
      for (const metric of caseItem.metrics) {
        grid.appendChild(el("div", { class: "rc-metric rc-metric-" + metric.tone }, [
          el("div", { class: "rc-metric-label", text: metric.label }),
          el("div", { class: "rc-metric-display", text: metric.display })
        ]));
      }
      detail.appendChild(grid);
    }

    const caveatsNode = renderCaveatsList(caseItem.caveats, "提示 caveats（" + caseItem.caveats.length + "）");
    if (caveatsNode) detail.appendChild(caveatsNode);

    if (caseItem.sources.length) {
      detail.appendChild(el("h3", { text: "来源 sources" }));
      const list = el("ul", { class: "clean rc-sources" });
      for (const source of caseItem.sources) {
        const row = el("li", { class: "rc-source-row" });
        if (source.href) {
          row.appendChild(el("a", {
            class: "rc-source-link",
            href: source.href,
            target: "_blank",
            rel: "noopener noreferrer",
            text: source.sourceRel
          }));
        } else {
          row.appendChild(el("span", { text: source.sourceRel }));
        }
        if (source.sha256) {
          row.appendChild(el("span", { class: "dim small", text: " · sha256 " + source.sha256 }));
        }
        list.appendChild(row);
      }
      detail.appendChild(list);
    }

    if (Array.isArray(caseItem.worst)) {
      detail.appendChild(el("h3", { text: "最大偏差节点 worst（maxΔ / class / 节点路径）" }));
      const tbody = el("tbody");
      if (!caseItem.worst.length) {
        tbody.appendChild(el("tr", null, [el("td", { colspan: "3", text: "矩形逐节点命中" })]));
      } else {
        for (const row of caseItem.worst) {
          tbody.appendChild(el("tr", null, [
            el("td", { class: "num", text: row.deltaText }),
            el("td", { text: row.cls }),
            el("td", { text: row.path })
          ]));
        }
      }
      const table = el("table", { class: "data rc-worst" }, [
        el("thead", null, [el("tr", null, [
          el("th", { scope: "col", text: "maxΔ" }),
          el("th", { scope: "col", text: "class" }),
          el("th", { scope: "col", text: "节点路径" })
        ])]),
        tbody
      ]);
      detail.appendChild(el("div", { class: "rc-worst-wrap" }, [table]));
    }

    if (caseItem.source && caseItem.source.length) {
      const fold = el("details", { class: "rc-source fold" }, [
        el("summary", { text: "用例源码（一页一机制）" })
      ]);
      const body = el("div", { class: "fold-body rc-source-body" });
      for (const part of caseItem.source) {
        body.appendChild(el("h3", { text: part.lang }));
        body.appendChild(el("pre", { class: "code rc-source-pre", tabindex: "0", text: part.code }));
      }
      fold.appendChild(body);
      detail.appendChild(fold);
    }
    return detail;
  }

  let rcKeyboardHandler = null;

  function rcDetachKeyboard() {
    if (rcKeyboardHandler && typeof document !== "undefined" && document.removeEventListener) {
      document.removeEventListener("keydown", rcKeyboardHandler);
    }
    rcKeyboardHandler = null;
  }

  function rcAttachKeyboard(getFilteredIds, getCurrentId) {
    rcDetachKeyboard();
    if (typeof document === "undefined" || !document.addEventListener) return;
    rcKeyboardHandler = (ev) => {
      if (!ev || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
      const ids = getFilteredIds();
      if (!ids || ids.length < 2) return;
      const currentId = getCurrentId();
      let index = ids.indexOf(currentId);
      if (index === -1) index = 0;
      const nextIndex = ev.key === "ArrowRight" ? (index + 1) % ids.length : (index - 1 + ids.length) % ids.length;
      const target = document.activeElement;
      const tag = target && target.tagName ? String(target.tagName).toUpperCase() : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (ev.preventDefault) ev.preventDefault();
      rcNavigateToCase(ids[nextIndex], true);
    };
    document.addEventListener("keydown", rcKeyboardHandler);
  }

  function renderRenderComparePage(report, route) {
    const model = renderCompareModel(report);
    const frag = document.createDocumentFragment();
    const rcState = state.renderCompare;

    const titleText = model.title && model.title !== "渲染比对" ? model.title : "渲染比对";
    const head = el("div", { class: "page-head" }, [
      el("div", { class: "head-row" }, [
        el("h2", { text: titleText })
      ]),
      el("p", { text: "原版基准图、适配版候选图与差异图的并排比对；判定与指标口径以各组说明与 caveats 为准。" })
    ]);
    const sum = model.summary;
    const chips = el("div", { class: "chip-row rc-chips", "aria-label": "渲染比对汇总" });
    const passChipClass = sum.fail > 0 ? "chip bad" : "chip ok";
    chips.appendChild(el("span", { class: passChipClass, text: "通过 " + sum.pass + " / 总数 " + sum.total }));
    if (sum.fail > 0) {
      chips.appendChild(el("span", { class: "chip bad", text: "未通过 " + sum.fail }));
    }
    if (sum.unmarked > 0) {
      chips.appendChild(el("span", { class: "chip warn", text: "未标判定 " + sum.unmarked }));
    }
    chips.appendChild(el("span", { class: "chip", text: "分组 " + sum.groupCount }));
    head.appendChild(chips);
    frag.appendChild(head);

    frag.appendChild(el("div", { class: "alert-info rc-scope-note", role: "note" }, [
      el("strong", { text: "原型/像素采样口径以各组说明与 caveats 为准，不等于里程碑正式硬门通过" }),
      el("span", { text: "。本页仅呈现采集到的渲染比对结果，不改变阶段硬门状态。" })
    ]));

    if (model.groups.length) {
      frag.appendChild(el("h3", { class: "rc-groups-title", text: "各组来源与说明" }));
      const groupGrid = el("div", { class: "rc-groups" });
      for (const group of model.groups) {
        const card = el("div", { class: "rc-group-card" }, [
          el("div", { class: "rc-group-label", text: group.label }),
          el("div", { class: "rc-group-meta dim small", text: (group.sourceRel ? group.sourceRel + " · " : "") + "用例 " + (group.caseCount !== null ? group.caseCount : "?") + " · 通过 " + (group.passCount !== null ? group.passCount : "?") + " · 未通过 " + (group.failCount !== null ? group.failCount : "?") + " · 未标 " + (group.unmarkedCount !== null ? group.unmarkedCount : "?") })
        ]);
        if (group.note) card.appendChild(el("p", { class: "rc-group-note", text: group.note }));
        if (group.key === "switch-lab") {
          card.appendChild(el("p", { class: "rc-group-note", text: "该组为 typora 对拍原版 Chrome 的判定集结果（switch-lab），与 audit 原型结果分开理解。" }));
        }
        groupGrid.appendChild(card);
      }
      frag.appendChild(groupGrid);
    }

    if (model.empty) {
      frag.appendChild(el("section", { class: "panel empty-panel rc-empty", id: "rc-empty-state" }, [
        el("h3", { text: "尚未采集渲染比对数据" }),
        el("p", { class: "empty", text: "尚未采集渲染比对数据，请先运行 npm run refresh" })
      ]));
      rcDetachKeyboard();
      return frag;
    }

    if (!rcState.group || !model.groups.some((g) => g.key === rcState.group) && rcState.group !== "all") {
      rcState.group = "all";
    }
    const filtered = rcFilteredCases(model.cases, rcState.group);
    const routedId = route && route.renderCaseId ? route.renderCaseId : null;
    const routedInFiltered = routedId && filtered.some((item) => item.id === routedId);
    if (routedInFiltered && rcState.caseId !== routedId) {
      rcState.caseId = routedId;
      rcState.viewKey = null;
      rcState.viewMode = "single";
    }
    let selectedId = rcState.caseId && filtered.some((item) => item.id === rcState.caseId) ? rcState.caseId : null;
    if (!selectedId) selectedId = rcDefaultCaseId(filtered, routedId);
    if (!selectedId) selectedId = rcDefaultCaseId(model.cases, routedId);
    const selected = model.cases.find((item) => item.id === selectedId) || filtered[0] || model.cases[0];
    if (selected) {
      if (rcState.caseId !== selected.id) {
        rcState.viewKey = null;
        rcState.viewMode = "single";
      }
      rcState.caseId = selected.id;
      if (!rcState.viewKey || !selected.views.some((v) => v.key === rcState.viewKey)) {
        rcState.viewKey = selected.views.length ? selected.views[0].key : null;
      }
      if (rcState.viewMode !== "compare" && rcState.viewMode !== "single") rcState.viewMode = "single";
    }

    const filterBar = el("div", { class: "tabs rc-group-filter", role: "group", "aria-label": "按组筛选渲染比对用例" });
    const allBtn = el("button", {
      class: "tab rc-filter-btn" + (rcState.group === "all" ? " active" : ""),
      type: "button",
      "data-group-key": "all",
      "aria-pressed": rcState.group === "all" ? "true" : "false",
      text: "全部",
      onclick: () => {
        state.renderCompare.group = "all";
        state.renderCompare.caseId = null;
        renderView({ preserveScroll: true });
      }
    });
    filterBar.appendChild(allBtn);
    for (const group of model.groups) {
      const active = rcState.group === group.key;
      filterBar.appendChild(el("button", {
        class: "tab rc-filter-btn" + (active ? " active" : ""),
        type: "button",
        "data-group-key": group.key,
        "aria-pressed": active ? "true" : "false",
        "aria-label": "筛选分组：" + group.label,
        text: group.label,
        onclick: () => {
          state.renderCompare.group = group.key;
          state.renderCompare.caseId = null;
          renderView({ preserveScroll: true });
        }
      }));
    }
    frag.appendChild(filterBar);

    const layout = el("div", { class: "rc-layout" });
    const listPanel = el("section", { class: "panel rc-list-panel", id: "rc-list-panel", "aria-label": "渲染比对用例列表" }, [
      el("h3", { text: "用例列表（" + filtered.length + "）" }),
      el("p", { class: "panel-sub", text: "点击用例查看详情；键盘 ← / → 可切换当前筛选列表的上/下一条。" })
    ]);
    const list = el("div", { class: "rc-case-list" });
    if (!filtered.length) {
      list.appendChild(el("p", { class: "rc-list-empty dim small", text: "当前分组暂无用例，请切换到「全部」。" }));
    }
    for (const item of filtered) {
      const isSelected = selected && item.id === selected.id;
      const btn = el("button", {
        class: "rc-case-item" + (isSelected ? " selected" : ""),
        type: "button",
        "data-case-id": item.id,
        "data-pass": item.pass === null ? "null" : String(item.pass),
        "aria-current": isSelected ? "true" : null,
        "aria-label": "查看用例 " + item.id + "：" + item.title,
        onclick: () => rcNavigateToCase(item.id, true)
      }, [
        el("span", { class: "rc-dot rc-dot-" + item.badge.dotClass, "aria-hidden": "true" }),
        item.numberText ? el("span", { class: "rc-case-number", text: item.numberText }) : null,
        el("span", { class: "rc-case-main" }, [
          el("span", { class: "rc-case-title", text: (item.title || item.id).replace(/^#\d+\s+/, "") }),
          el("span", { class: "rc-case-id-text dim small", text: item.id })
        ]),
        el("span", { class: "rc-case-summary", text: item.summaryText || item.badge.label })
      ]);
      list.appendChild(btn);
    }
    listPanel.appendChild(list);
    layout.appendChild(listPanel);

    if (selected) {
      layout.appendChild(rcBuildDetail(selected, rcState));
    } else {
      layout.appendChild(el("section", { class: "panel rc-detail", id: "rc-detail" }, [
        el("p", { class: "empty", text: "尚未采集渲染比对数据，请先运行 npm run refresh" })
      ]));
    }
    frag.appendChild(layout);

    const filteredIds = filtered.map((item) => item.id);
    const currentId = selected ? selected.id : null;
    rcAttachKeyboard(() => filteredIds, () => currentId);
    return frag;
  }

  function renderExperimentsPage(report) {
    const model = experimentCardsModel(report);
    const frag = document.createDocumentFragment();

    frag.appendChild(el("div", { class: "page-head" }, [
      el("div", { class: "head-row" }, [
        el("h2", { text: "实验与原型实测 · experiments" }),
        badge(model.count + " 条实验 · 已实测 " + model.measuredCount + " · 待实测 " + model.pendingCount, model.count > 0 ? "pass" : "pending")
      ]),
      el("p", { text: "展示 report.experiments 数组中的各项实验记录（M0b 采样、M1 批原型、mountIR、缺陷复现与基线附件等）。status: prototype-measured 仅代表原型/采样数据已产出，不代表对应阶段统一硬门通过。" })
    ]));

    const previewPanel = renderRawPreviewPanel();
    if (previewPanel) frag.appendChild(previewPanel);

    if (model.empty) {
      frag.appendChild(el("section", { class: "panel empty-panel", id: "experiments-empty-state" }, [
        el("h3", { text: "暂无额外实验实测数据" }),
        el("p", { class: "empty", text: "暂无额外实验实测数据：report.experiments " + (Array.isArray(report.experiments) ? "为空数组" : "字段缺失") + "（当 ../audit/reports 下尚无 M0b / M1 / mountIR / divergences / baseline 额外报告源时，收集器按契约输出空数组）。" }),
        el("div", { class: "links-row" }, [
          el("a", { class: "chip-link", href: "#/overview", text: "返回阶段总览查看路线图 →" }),
          el("a", { class: "chip-link", href: "#/raw", text: "查看原始报告与门禁口径 →" })
        ])
      ]));
      return frag;
    }

    const listBox = el("div", { class: "experiment-list" });
    for (const card of model.items) listBox.appendChild(renderExperimentCard(card));
    frag.appendChild(listBox);
    return frag;
  }

  function renderView(opts) {
    const o = opts || {};
    if (!state.route || state.route.page !== "render") rcDetachKeyboard();
    const scrollY = typeof window !== "undefined" ? window.scrollY : 0;
    const view = document.getElementById("view");
    if (!view) return;
    view.textContent = "";
    renderMeta(state.report);
    renderNav(state.route, state.report);

    if (!state.report) {
      if (state.loadError) {
        const retry = el("button", { class: "btn", type: "button", id: "retry-btn", text: "重试读取 data/report.json" });
        retry.addEventListener("click", () => loadReport());
        view.appendChild(el("div", { class: "error-box", role: "alert", id: "load-error" }, [
          el("h2", { text: "无法加载看板数据 data/report.json" }),
          el("p", { text: "错误原因：" + state.loadError }),
          el("p", { class: "muted small", text: "请确认已通过本地 HTTP 服务（例如 npm run build 后伺服 site/）打开本页面，且 data/report.json 已生成。" }),
          retry
        ]));
      } else {
        view.appendChild(el("div", { class: "empty", text: "正在读取 data/report.json …" }));
      }
      return;
    }

    if (state.route.page === "raw") view.appendChild(renderRawPage(state.report));
    else if (state.route.page === "m0b") view.appendChild(renderM0bPage(state.report));
    else if (state.route.page === "experiments") view.appendChild(renderExperimentsPage(state.report));
    else if (state.route.page === "render") view.appendChild(renderRenderComparePage(state.report, state.route));
    else if (state.route.page === "template" || state.route.page === "game") view.appendChild(renderGamePage(state.report, state.route));
    else view.appendChild(renderOverview(state.report));

    if (o.preserveScroll || o.keepScroll) {
      window.scrollTo(0, scrollY);
    }
  }

  function navigateTo(hash, opts) {
    const target = hash.charAt(0) === "#" ? hash : "#" + hash;
    if (opts && opts.replace) history.replaceState(null, "", target);
    else if (location.hash !== target) location.hash = target;
    else renderView({ preserveScroll: Boolean(opts && opts.keepScroll) });
  }

  function loadReport() {
    state.loading = true;
    state.loadError = null;
    renderView({ preserveScroll: true });
    return fetch("data/report.json", { cache: "no-cache" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status + " " + res.statusText);
        return res.json();
      })
      .then((data) => {
        if (!data || typeof data !== "object" || !data.m0a) {
          throw new Error("report.json 缺少 m0a 字段或不是合法对象");
        }
        state.report = data;
        state.loading = false;
        renderView({ preserveScroll: false });
      })
      .catch((err) => {
        state.loading = false;
        state.loadError = err && err.message ? err.message : String(err);
        renderView({ preserveScroll: true });
      });
  }

  function onRouteChange() {
    const prevPage = state.route && state.route.page;
    const prevGame = state.route && state.route.gameId;
    state.route = parseRoute(location.hash);
    if (state.route.page === "render") {
      const routedId = state.route.renderCaseId || null;
      if (state.renderCompare.caseId !== routedId) {
        state.renderCompare.caseId = routedId;
        state.renderCompare.viewKey = null;
        state.renderCompare.viewMode = "single";
      }
    }
    const sameGame = prevGame === state.route.gameId && (prevPage === "game" || prevPage === "template");
    renderView({ preserveScroll: sameGame });
    if (typeof window !== "undefined") {
      if (state.route.page === "template") {
        const drawer = document.getElementById("template-drawer");
        if (drawer && typeof drawer.scrollIntoView === "function") drawer.scrollIntoView({ block: "start", behavior: "auto" });
      } else if (!sameGame) {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      }
    }
  }

  function boot() {
    const exitBtn = document.getElementById("exit-btn");
    if (exitBtn) {
      exitBtn.addEventListener("click", () => {
        if (window.parent !== window) {
          window.parent.postMessage({ type: "lowpoly:exit" }, "*");
        }
      });
    }
    window.addEventListener("hashchange", onRouteChange);
    if (!location.hash || location.hash === "#" || location.hash === "#/") {
      history.replaceState(null, "", "#/overview");
    }
    state.route = parseRoute(location.hash);
    renderView({ preserveScroll: true });
    loadReport();
  }

  window.__auditLabTest = {
    escapeHtml: escapeHtml,
    formatPct: formatPct,
    formatNum: formatNum,
    coverageTone: coverageTone,
    statusTone: statusTone,
    parseRoute: parseRoute,
    formatRoute: formatRoute,
    filterTemplates: filterTemplates,
    aggregateGroups: aggregateGroups,
    stripQuery: stripQuery,
    safeRawHref: safeRawHref,
    safeLabAssetHref: safeLabAssetHref,
    m0bSummaryModel: m0bSummaryModel,
    experimentCardsModel: experimentCardsModel,
    renderCompareModel: renderCompareModel,
    rcFilteredCases: rcFilteredCases,
    rcDefaultCaseId: rcDefaultCaseId,
    navigateTo: navigateTo,
    renderView: renderView,
    getState: () => state
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
