import { stableId } from "../domain/ids.js";
import type { InvalidationReceipt } from "../domain/types.js";

export type DependencyGraph = Record<string, string[]>;

export function computeInvalidation(graph: DependencyGraph, changedIds: readonly string[]): InvalidationReceipt {
  const allIds = new Set<string>();
  for (const [input, outputs] of Object.entries(graph)) {
    allIds.add(input);
    outputs.forEach((output) => allIds.add(output));
  }
  changedIds.forEach((id) => allIds.add(id));

  const rebuild = new Set<string>();
  const reasons: Record<string, string[]> = {};
  const queue = [...changedIds].sort();
  for (const changed of queue) {
    rebuild.add(changed);
    reasons[changed] = ["source_change"];
  }

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const dependent of [...(graph[current] ?? [])].sort()) {
      const currentReasons = reasons[dependent] ?? [];
      if (!currentReasons.includes(current)) currentReasons.push(current);
      reasons[dependent] = currentReasons.sort();
      if (!rebuild.has(dependent)) {
        rebuild.add(dependent);
        queue.push(dependent);
        queue.sort();
      }
    }
  }

  const rebuildList = [...rebuild].sort();
  const reused = [...allIds].filter((id) => !rebuild.has(id)).sort();
  return {
    receipt_id: stableId("invalidation", { changedIds: [...changedIds].sort(), rebuild: rebuildList }),
    changed_ids: [...changedIds].sort(),
    rebuild: rebuildList,
    reused,
    reasons,
  };
}
