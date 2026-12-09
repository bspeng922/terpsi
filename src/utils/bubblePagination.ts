/**
 * BubblePagination — Deterministic sentence-aware text pagination for compact desktop pet
 * speech bubbles, eliminating ugly scrollbars on multi-sentence replies.
 *
 * CALLING SPEC:
 *   measureVisualUnits(text: string) -> number
 *   paginateBubbleText(text: string, maxUnitsPerPage?: number) -> string[]
 *   Side effects: None (pure deterministic string splitting).
 */

const CJK_OR_WIDE = /[\u2e80-\u9fff\uf900-\ufaff\ufe30-\ufe6f\uff00-\uffef]/u;

export function measureVisualUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    if (ch === '\n') units += 15;
    else if (CJK_OR_WIDE.test(ch)) units += 1;
    else units += 0.56;
  }
  return units;
}

function splitLongSegment(segment: string, maxUnits: number): string[] {
  if (measureVisualUnits(segment) <= maxUnits) return [segment];
  // First try splitting on secondary clause punctuation (commas, Chinese commas, spaces)
  const clauses = segment.match(/[^，,、；;\s]+[，,、；;\s]*/gu) ?? [segment];
  const chunks: string[] = [];
  let current = '';

  const flushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const clause of clauses) {
    if (measureVisualUnits(clause) > maxUnits) {
      flushCurrent();
      // Hard-slice by visual units without breaking surrogate pairs
      let slice = '';
      for (const ch of clause) {
        if (slice && measureVisualUnits(slice + ch) > maxUnits) {
          chunks.push(slice.trim());
          slice = ch;
        } else {
          slice += ch;
        }
      }
      if (slice.trim()) current = slice;
      continue;
    }
    if (current && measureVisualUnits(current + clause) > maxUnits) {
      flushCurrent();
      current = clause;
    } else {
      current += clause;
    }
  }
  flushCurrent();
  return chunks.length ? chunks : [segment];
}

export function paginateBubbleText(rawText: string, maxUnitsPerPage = 74): string[] {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  if (measureVisualUnits(normalized) <= maxUnitsPerPage) return [normalized];

  // Split into paragraphs, then natural sentences while keeping ending punctuation attached
  const paragraphs = normalized.split(/\n+/);
  const sentences: Array<{ text: string; newParagraph: boolean }> = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].trim();
    if (!para) continue;
    const parts = para.match(/[^。！？!?…]+[。！？!?…]*|[。！？!?…]+/gu) ?? [para];
    let isFirstInPara = pIdx > 0;
    for (const part of parts) {
      const clean = part.trim();
      if (!clean) continue;
      for (const sub of splitLongSegment(clean, maxUnitsPerPage)) {
        sentences.push({ text: sub, newParagraph: isFirstInPara });
        isFirstInPara = false;
      }
    }
  }

  const pages: string[] = [];
  let current = '';
  for (const item of sentences) {
    if (!current) {
      current = item.text;
      continue;
    }
    const joiner = item.newParagraph ? '\n' : '';
    const candidate = `${current}${joiner}${item.text}`;
    if (measureVisualUnits(candidate) <= maxUnitsPerPage) {
      current = candidate;
    } else {
      pages.push(current);
      current = item.text;
    }
  }
  if (current) pages.push(current);
  return pages.length ? pages : [normalized];
}
