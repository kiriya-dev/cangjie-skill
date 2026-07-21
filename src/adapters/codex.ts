import { canonicalJson } from "../domain/ids.js";
import type { PackData, PlayPlan, PlayRequest } from "../domain/types.js";
import { play } from "../runtime/play.js";

export type CodexPlayPlan = PlayPlan & { host_adapter: "codex:v1" };

export function playViaCodex(pack: PackData, request: PlayRequest): CodexPlayPlan {
  const normalizedRequest = JSON.parse(canonicalJson(request)) as PlayRequest;
  return {
    ...play(pack, normalizedRequest),
    host_adapter: "codex:v1",
  };
}
