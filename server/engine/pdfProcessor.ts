import { extractText, getDocumentProxy } from 'unpdf';

export interface SegmentedClause {
  index: number;
  heading: string;
  text: string;
  wordCount: number;
  isStub: boolean;
}

export function isStubClause(text: string, threshold = 40): boolean {
  return text.trim().length < threshold;
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer
): Promise<{ text: string; pageCount: number }> {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const header = buffer.subarray(0, 5).toString('ascii');
  if (!header.startsWith('%PDF-')) {
    throw new Error('Invalid PDF file format: missing %PDF header.');
  }

  try {
    const uint8 = new Uint8Array(buffer);
    const pdf = await getDocumentProxy(uint8);
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    const cleaned = cleanExtractedText(text ?? '');

    if (cleaned.length < 40) {
      throw new Error(
        'PDF contains insufficient machine-readable text (scanned or image-only PDFs require OCR).'
      );
    }

    return {
      text: cleaned,
      pageCount: totalPages || 1,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to parse PDF.';
    throw new Error(message);
  }
}

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SECTION_HEADING_REGEX =
  /^(?:(?:ARTICLE|SECTION|CLAUSE)\s+[IVXLC\d]+(?:\.\d+)*[:.\-\s]*|(?:\d{1,2}\.(?:\d{1,2}\.?)*)\s+[A-Z][A-Za-z0-9\s,&/()-]{2,80}|[A-Z][A-Z\s,&/\-]{4,60}:?)$/;

export function segmentContractClauses(rawText: string): SegmentedClause[] {
  const cleaned = cleanExtractedText(rawText);
  if (!cleaned) {
    return [];
  }

  // Split into candidate paragraphs / section blocks
  const lines = cleaned.split('\n');
  const rawBlocks: Array<{ heading: string; body: string }> = [];

  let currentHeading = 'General Provision';
  let currentLines: string[] = [];

  const flushBlock = () => {
    const joined = currentLines.join(' ').replace(/\s+/g, ' ').trim();
    if (joined.length > 0) {
      rawBlocks.push({ heading: currentHeading, body: joined });
    }
    currentLines = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (currentLines.length > 0 && currentLines.join(' ').length >= 80) {
        flushBlock();
      }
      continue;
    }

    // Check if line starts a new numbered section or explicit heading
    const numberedInlineMatch = line.match(
      /^(\d{1,2}(?:\.\d{1,2})+\.?)\s+([A-Z][A-Za-z\s,&/()-]{2,60}[.:])\s*(.*)$/
    );
    const articleMatch = line.match(
      /^((?:ARTICLE|SECTION)\s+[IVXLC\d]+(?:\.\d+)*[:.\s-]*[A-Za-z\s,&/()-]*)$/i
    );
    const simpleNumberedMatch = line.match(/^(\d{1,2}\.)\s+([A-Z][A-Za-z\s,&/()-]{2,50}[.:])\s*(.*)$/);

    if (numberedInlineMatch) {
      flushBlock();
      currentHeading = `${numberedInlineMatch[1]} ${numberedInlineMatch[2].replace(/[.:]+$/, '')}`.trim();
      const rest = numberedInlineMatch[3]?.trim();
      currentLines.push(rest ? `${currentHeading}. ${rest}` : line);
    } else if (simpleNumberedMatch) {
      flushBlock();
      currentHeading = `${simpleNumberedMatch[1]} ${simpleNumberedMatch[2].replace(/[.:]+$/, '')}`.trim();
      const rest = simpleNumberedMatch[3]?.trim();
      currentLines.push(rest ? `${currentHeading}. ${rest}` : line);
    } else if (articleMatch && line.length < 95) {
      flushBlock();
      currentHeading = line.replace(/[:.\s]+$/, '');
    } else if (SECTION_HEADING_REGEX.test(line) && line.length < 90 && !line.endsWith(',')) {
      flushBlock();
      currentHeading = line.replace(/[:.\s]+$/, '');
    } else {
      currentLines.push(line);
      // Break overly long blocks at sentence boundaries around ~160 words
      const wordCount = currentLines.join(' ').split(/\s+/).length;
      if (wordCount >= 160 && /[.!?]$/.test(line)) {
        flushBlock();
      }
    }
  }
  flushBlock();

  // If a single giant block was produced (e.g., dense contract text without blank lines), split by sentence groups
  const normalizedBlocks: Array<{ heading: string; body: string }> = [];
  for (const blk of rawBlocks) {
    const words = blk.body.split(/\s+/);
    if (words.length > 220) {
      const sentences = blk.body.match(/[^.!?]+[.!?]+/g) ?? [blk.body];
      let chunk: string[] = [];
      let chunkWords = 0;
      for (const s of sentences) {
        const wc = s.trim().split(/\s+/).length;
        if (chunkWords + wc > 130 && chunk.length > 0) {
          normalizedBlocks.push({ heading: blk.heading, body: chunk.join(' ').trim() });
          chunk = [];
          chunkWords = 0;
        }
        chunk.push(s.trim());
        chunkWords += wc;
      }
      if (chunk.length > 0) {
        normalizedBlocks.push({ heading: blk.heading, body: chunk.join(' ').trim() });
      }
    } else {
      normalizedBlocks.push(blk);
    }
  }

  return normalizedBlocks.map((blk, i) => {
    const text = blk.body.trim();
    const wordCount = text ? text.split(/\s+/).length : 0;
    return {
      index: i + 1,
      heading: blk.heading,
      text,
      wordCount,
      isStub: isStubClause(text, 40),
    };
  });
}
