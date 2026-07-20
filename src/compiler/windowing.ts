import { basename } from "node:path";

import { sha256, stableId } from "../domain/ids.js";
import { SCHEMA_VERSION, type BatchRecord, type EvidenceWindow, type SourceSpan } from "../domain/types.js";

export interface WindowConfig {
  maxCharacters: number;
  overlapCharacters: number;
  batchSize: number;
}

export interface WindowArtifacts {
  spans: SourceSpan[];
  windows: EvidenceWindow[];
  batches: BatchRecord[];
}

interface TextPiece {
  text: string;
  start: number;
  end: number;
  headingPath: string[];
}

function splitLongText(text: string, start: number, headingPath: string[], config: WindowConfig): TextPiece[] {
  if (text.length <= config.maxCharacters) {
    return [{ text, start, end: start + text.length, headingPath }];
  }
  const pieces: TextPiece[] = [];
  const step = Math.max(1, config.maxCharacters - config.overlapCharacters);
  for (let cursor = 0; cursor < text.length; cursor += step) {
    const slice = text.slice(cursor, cursor + config.maxCharacters);
    pieces.push({ text: slice, start: start + cursor, end: start + cursor + slice.length, headingPath });
    if (cursor + config.maxCharacters >= text.length) break;
  }
  return pieces;
}

function structuralPieces(span: SourceSpan, config: WindowConfig): TextPiece[] {
  const pieces: TextPiece[] = [];
  const headingStack: Array<{ level: number; title: string }> = [];
  const lines = span.text.split(/(?<=\n)/u);
  let offset = 0;
  let paragraph = "";
  let paragraphStart = 0;

  const flush = (): void => {
    const text = paragraph.trimEnd();
    if (text.length > 0) {
      pieces.push(...splitLongText(text, paragraphStart, headingStack.map((heading) => heading.title), config));
    }
    paragraph = "";
  };

  for (const line of lines) {
    const content = line.replace(/\r?\n$/u, "");
    const heading = /^(#{1,6})\s+(.+?)\s*$/u.exec(content);
    if (heading) {
      flush();
      const level = heading[1]?.length ?? 1;
      while ((headingStack.at(-1)?.level ?? 0) >= level) headingStack.pop();
      headingStack.push({ level, title: heading[2] ?? "Untitled" });
      offset += line.length;
      continue;
    }
    if (content.trim().length === 0) {
      flush();
      offset += line.length;
      paragraphStart = offset;
      continue;
    }
    if (paragraph.length === 0) paragraphStart = offset;
    paragraph += line;
    offset += line.length;
  }
  flush();
  return pieces;
}

export function createStructuralWindows(sourceSpans: readonly SourceSpan[], config: WindowConfig): WindowArtifacts {
  const fineSpans: SourceSpan[] = [];
  const windows: EvidenceWindow[] = [];

  for (const sourceSpan of sourceSpans) {
    const pieces = structuralPieces(sourceSpan, config);
    const occurrences = new Map<string, number>();
    const created = pieces.map((piece) => {
      const textHash = sha256(piece.text);
      const occurrenceKey = `${piece.headingPath.join("\u001f")}\u001e${textHash}`;
      const occurrence = occurrences.get(occurrenceKey) ?? 0;
      occurrences.set(occurrenceKey, occurrence + 1);
      const structuralAnchor = { heading_path: piece.headingPath, text_hash: textHash, occurrence };
      const sourceSpanId = stableId("span", {
        sourceId: sourceSpan.source_id,
        structuralAnchor,
      });
      return {
        schema_version: SCHEMA_VERSION,
        source_span_id: sourceSpanId,
        source_id: sourceSpan.source_id,
        source_hash: sourceSpan.source_hash,
        locator: {
          source_path: sourceSpan.locator.source_path,
          heading_path: piece.headingPath,
          start: sourceSpan.locator.start + piece.start,
          end: sourceSpan.locator.start + piece.end,
        },
        text: piece.text,
        text_hash: textHash,
        parent_span_id: sourceSpan.source_span_id,
        structural_anchor: structuralAnchor,
      } satisfies SourceSpan;
    });

    created.forEach((span, index) => {
      const previous = created[index - 1];
      const next = created[index + 1];
      const linked: SourceSpan = {
        ...span,
        ...(previous === undefined ? {} : { previous_span_id: previous.source_span_id }),
        ...(next === undefined ? {} : { next_span_id: next.source_span_id }),
      };
      fineSpans.push(linked);
      const contextHeader = `Source: ${basename(span.locator.source_path)} | Section: ${span.locator.heading_path.join(" > ") || "root"}`;
      const windowId = stableId("window", {
        sourceSpanId: linked.source_span_id,
        contextHeader,
        textHash: linked.text_hash,
        config,
      });
      windows.push({
        schema_version: SCHEMA_VERSION,
        window_id: windowId,
        source_id: linked.source_id,
        span_ids: [linked.source_span_id],
        heading_path: linked.locator.heading_path,
        context_header: contextHeader,
        text: `${contextHeader}\n\n${linked.text}`,
        text_hash: sha256(`${contextHeader}\n\n${linked.text}`),
        input_hash: stableId("input", { span: linked.source_span_id, config }),
        batch_id: "",
        ordinal: windows.length,
      });
    });
  }

  const batches: BatchRecord[] = [];
  for (let index = 0; index < windows.length; index += config.batchSize) {
    const group = windows.slice(index, index + config.batchSize);
    const batchId = stableId("batch", { stage: "windowed", input: group.map((window) => window.input_hash) });
    group.forEach((window) => {
      window.batch_id = batchId;
    });
    batches.push({
      batch_id: batchId,
      stage: "windowed",
      input_ids: group.flatMap((window) => window.span_ids),
      input_hash: stableId("batch_input", group.map((window) => window.input_hash)),
      output_ids: group.map((window) => window.window_id),
      output_hash: stableId("batch_output", group.map((window) => window.text_hash)),
      status: "complete",
    });
  }

  return { spans: fineSpans, windows, batches };
}
