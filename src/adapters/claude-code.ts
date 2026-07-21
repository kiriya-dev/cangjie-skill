import type { PackData, PlayPlan, PlayRequest } from "../domain/types.js";
import { play } from "../runtime/play.js";

export type ClaudeCodePlayPlan = PlayPlan & { host_adapter: "claude-code:v1" };

export function playViaClaudeCode(pack: PackData, request: PlayRequest): ClaudeCodePlayPlan {
  const normalizedRequest = structuredClone(request);
  return {
    ...play(pack, normalizedRequest),
    host_adapter: "claude-code:v1",
  };
}
