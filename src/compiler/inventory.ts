import { readFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";

import { canonicalJson, sha256, stableId } from "../domain/ids.js";
import {
  SCHEMA_VERSION,
  type SourceRecord,
  type SourceSpan,
  type StageReceipt,
  type TrustClass,
} from "../domain/types.js";

const MEDIA_TYPES: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
  ".jsonl": "application/x-ndjson",
};

export interface DeclaredSource {
  path: string;
  trust?: TrustClass;
  allowedUse?: SourceRecord["allowed_use"];
  externalId?: string;
  evidenceStatus?: "annotated" | "verified";
}

export interface InventoryResult {
  entries: SourceRecord[];
  spans: SourceSpan[];
  sourceSetHash: string;
  receipt: StageReceipt;
}

function detectLanguage(text: string): string {
  const cjk = text.match(/[\u3400-\u9fff]/gu)?.length ?? 0;
  const letters = text.match(/[\p{L}]/gu)?.length ?? 0;
  return letters > 0 && cjk / letters > 0.2 ? "zh" : "en";
}

function declaredSource(value: string | DeclaredSource): Required<Pick<DeclaredSource, "path">> & DeclaredSource {
  return typeof value === "string" ? { path: value } : value;
}

export async function inventorySources(values: readonly (string | DeclaredSource)[]): Promise<InventoryResult> {
  const entries: SourceRecord[] = [];
  const spans: SourceSpan[] = [];

  for (const value of values) {
    const declaration = declaredSource(value);
    const path = resolve(declaration.path);
    const extension = extname(path).toLowerCase();
    const mediaType = MEDIA_TYPES[extension] ?? "application/octet-stream";
    let bytes: Buffer;
    try {
      bytes = await readFile(path);
    } catch (error) {
      const errorText = error instanceof Error ? error.message : String(error);
      const sourceHash = sha256(`unreadable:${path}`);
      entries.push({
        schema_version: SCHEMA_VERSION,
        source_id: stableId("source", { path, externalId: declaration.externalId }),
        source_hash: sourceHash,
        logical_name: basename(path),
        path,
        media_type: mediaType,
        language: "und",
        status: "failed",
        trust: declaration.trust ?? "untrusted",
        allowed_use: declaration.allowedUse ?? "compile",
        characters: 0,
        error: errorText,
        ...(declaration.externalId === undefined ? {} : { external_id: declaration.externalId }),
        ...(declaration.evidenceStatus === undefined ? {} : { evidence_status: declaration.evidenceStatus }),
      });
      continue;
    }

    const sourceHash = sha256(bytes);
    const sourceId = stableId("source", { path, externalId: declaration.externalId });
    const supported = extension in MEDIA_TYPES;
    const text = supported ? bytes.toString("utf8").normalize("NFC") : "";
    let parseError: string | undefined;
    if (extension === ".json" && text.length > 0) {
      try {
        JSON.parse(text);
      } catch (error) {
        parseError = `JSON_PARSE_FAILED:${error instanceof Error ? error.message : String(error)}`;
      }
    } else if (extension === ".jsonl" && text.length > 0) {
      const lines = text.split(/\r?\n/u);
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]?.trim() ?? "";
        if (line.length === 0) continue;
        try {
          JSON.parse(line);
        } catch (error) {
          parseError = `JSONL_PARSE_FAILED:${index + 1}:${error instanceof Error ? error.message : String(error)}`;
          break;
        }
      }
    }
    const status: SourceRecord["status"] = declaration.allowedUse === "excluded"
      ? "excluded"
      : !supported
        ? "unsupported"
        : parseError !== undefined
          ? "failed"
        : text.length === 0
          ? "empty"
          : "supported";
    const entry: SourceRecord = {
      schema_version: SCHEMA_VERSION,
      source_id: sourceId,
      source_hash: sourceHash,
      logical_name: basename(path),
      path,
      media_type: mediaType,
      language: supported && text.length > 0 ? detectLanguage(text) : "und",
      status,
      trust: declaration.trust ?? "untrusted",
      allowed_use: declaration.allowedUse ?? "compile",
      characters: text.length,
      ...(parseError !== undefined
        ? { error: parseError }
        : supported
          ? {}
          : { error: `Unsupported extension: ${extension || "none"}` }),
      ...(declaration.externalId === undefined ? {} : { external_id: declaration.externalId }),
      ...(declaration.evidenceStatus === undefined ? {} : { evidence_status: declaration.evidenceStatus }),
    };
    entries.push(entry);

    if (status === "supported") {
      const textHash = sha256(text);
      spans.push({
        schema_version: SCHEMA_VERSION,
        source_span_id: stableId("span", { sourceId, start: 0, end: text.length, textHash }),
        source_id: sourceId,
        source_hash: sourceHash,
        locator: { source_path: path, heading_path: [], start: 0, end: text.length, line_start: 1 },
        text,
        text_hash: textHash,
      });
    }
  }

  const identities = entries.map(({ source_id, source_hash, path, status, allowed_use }) => ({
    source_id,
    source_hash,
    path,
    status,
    allowed_use,
  }));
  const sourceSetHash = stableId("source_set", identities);
  const outputIds = [...entries.map((entry) => entry.source_id), ...spans.map((span) => span.source_span_id)];
  const now = new Date().toISOString();
  const receipt: StageReceipt = {
    schema_version: SCHEMA_VERSION,
    receipt_id: stableId("receipt", { type: "ingest", sourceSetHash }),
    type: "ingest",
    stage: "inventoried",
    input_ids: entries.map((entry) => entry.path),
    input_hash: stableId("declared", values.map((value) => declaredSource(value).path)),
    output_ids: outputIds,
    output_hash: sha256(canonicalJson({ entries, spans })),
    config_hash: stableId("config", { mediaTypes: MEDIA_TYPES }),
    provider_snapshots: [],
    degradation_flags: entries
      .filter((entry) => entry.status !== "supported" && entry.status !== "excluded")
      .map((entry) => ({
        code: `SOURCE_${entry.status.toUpperCase()}`,
        stage: "inventory",
        reason: `${entry.logical_name}: ${entry.error ?? entry.status}`,
        blocking: entry.allowed_use === "compile",
      })),
    created_at: now,
    metrics: {
      declared_inputs: values.length,
      accounted_inputs: entries.length,
      supported_inputs: entries.filter((entry) => entry.status === "supported").length,
      characters: entries.reduce((total, entry) => total + entry.characters, 0),
    },
    errors: entries.filter((entry) => entry.status === "failed").map((entry) => entry.error ?? "read failure"),
  };

  return { entries, spans, sourceSetHash, receipt };
}
