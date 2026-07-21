import type { PlayMode, PlayRequest } from "../domain/types.js";

export interface RouteDecision {
  mode: PlayMode;
  inferred: boolean;
  reasons: string[];
}

const MODE_SIGNALS: Array<[PlayMode, RegExp]> = [
  ["audit", /\b(?:audit|evidence|freshness|stale|unsafe|verify)\b|审计|证据|时效|安全/iu],
  ["compare", /\b(?:compare|contrast|versus|difference|trade-?off)\b|比较|对比|区别|权衡/iu],
  ["trace", /\b(?:trace|dependency|cause|causal|sequence|chronology|lineage)\b|追踪|依赖|因果|顺序|谱系/iu],
  ["compose", /\b(?:compose|workflow|orchestrate|combine|assemble)\b|组合|编排|流程/iu],
  ["learn", /\b(?:learn|study|practice|lesson|teach)\b|学习|练习|课程|教学/iu],
  ["apply", /\b(?:apply|use|execute|perform|how to)\b|应用|使用|执行|怎么做/iu],
  ["locate", /\b(?:find|locate|where|definition|quote|source)\b|查找|定位|定义|出处/iu],
];

export function routePlayMode(request: PlayRequest): RouteDecision {
  if (request.mode) {
    return { mode: request.mode, inferred: false, reasons: ["explicit mode"] };
  }
  for (const [mode, pattern] of MODE_SIGNALS) {
    if (pattern.test(request.goal)) {
      return { mode, inferred: true, reasons: [`goal matched ${mode} signals`] };
    }
  }
  return { mode: "orient", inferred: true, reasons: ["no specialized signal; orient is the safe default"] };
}
