import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function stableId(namespace: string, value: unknown): string {
  return `${namespace}_${sha256(canonicalJson(value)).slice(0, 24)}`;
}

export function timestampId(namespace: string, at = new Date()): string {
  return `${namespace}_${at.toISOString().replaceAll(/[-:.TZ]/g, "").slice(0, 17)}`;
}
