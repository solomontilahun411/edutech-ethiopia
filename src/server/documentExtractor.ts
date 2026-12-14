import JSZip from 'jszip';

export type SupportedDocumentKind = 'pdf' | 'docx' | 'pptx' | 'text' | 'unsupported';

export interface ExtractedDocumentResult {
  fileKind: 'docx' | 'pptx' | 'text';
  pageCount: number;
  contentText: string;
}

const XML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&nbsp;': ' ',
};

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (match) => XML_ENTITY_MAP[match] ?? match)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

export function detectDocumentKind(fileName: string, mimeType = ''): SupportedDocumentKind {
  const lower = fileName.trim().toLowerCase();
  const mime = mimeType.trim().toLowerCase();

  if (
    mime === 'text/plain' ||
    mime === 'text/markdown' ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md')
  ) {
    return 'text';
  }
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    lower.endsWith('.pptx')
  ) {
    return 'pptx';
  }
  return 'unsupported';
}

export function validateDocumentMagicBytes(
  kind: Exclude<SupportedDocumentKind, 'unsupported'>,
  buffer: Buffer,
): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  if (kind === 'pdf') {
    return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (kind === 'docx' || kind === 'pptx') {
    if (buffer.length < 4) return false;
    const isPk =
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
    return isPk;
  }
  // Plain text / Markdown must not contain NUL bytes
  return !buffer.includes(0x00);
}

function stripTagsAndExtractRuns(xmlChunk: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</${tagName}>`, 'g');
  const parts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xmlChunk)) !== null) {
    const cleaned = decodeXmlEntities(match[1].replace(/<[^>]+>/g, '')).trim();
    if (cleaned) parts.push(cleaned);
  }
  return parts.join(' ');
}

export async function extractDocxTextWithPages(
  buffer: Buffer,
  maxChars = 14500,
): Promise<ExtractedDocumentResult> {
  if (!validateDocumentMagicBytes('docx', buffer)) {
    throw new Error('Invalid DOCX archive signature. Please upload a valid .docx document.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('The uploaded DOCX file does not contain a readable word/document.xml body.');
  }

  const xml = await docFile.async('string');
  const paragraphRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  const pageBreakRegex = /<w:br[^>]*w:type=["']page["'][^>]*\/?>|<w:lastRenderedPageBreak\b[^>]*\/?>/;

  const pages: string[][] = [[]];
  let match: RegExpExecArray | null;
  while ((match = paragraphRegex.exec(xml)) !== null) {
    const paragraphXml = match[1];
    const segments = paragraphXml.split(pageBreakRegex);
    segments.forEach((seg, segIdx) => {
      if (segIdx > 0 && pages[pages.length - 1].length > 0) {
        pages.push([]);
      }
      const text = stripTagsAndExtractRuns(seg, 'w:t').replace(/\s+/g, ' ').trim();
      if (text) {
        pages[pages.length - 1].push(text);
      }
    });
  }

  const nonEmptyPages = pages.filter((lines) => lines.length > 0);
  if (nonEmptyPages.length === 0) {
    throw new Error('No readable text content was found inside this DOCX document.');
  }

  // If Word saved without explicit page break markers, estimate pages by ~1,800 chars while keeping paragraphs intact
  let formattedSections: string[] = [];
  let pageCount = nonEmptyPages.length;

  if (nonEmptyPages.length === 1) {
    const lines = nonEmptyPages[0];
    const bucketed: string[][] = [[]];
    let currentLen = 0;
    for (const line of lines) {
      if (currentLen >= 1800 && bucketed[bucketed.length - 1].length > 0) {
        bucketed.push([]);
        currentLen = 0;
      }
      bucketed[bucketed.length - 1].push(line);
      currentLen += line.length + 1;
    }
    pageCount = Math.max(1, Math.min(500, bucketed.length));
    formattedSections = bucketed.map((linesGroup, idx) => `[Page ${idx + 1}]\n${linesGroup.join('\n')}`);
  } else {
    pageCount = Math.max(1, Math.min(500, nonEmptyPages.length));
    formattedSections = nonEmptyPages.map((linesGroup, idx) => `[Page ${idx + 1}]\n${linesGroup.join('\n')}`);
  }

  const contentText = formattedSections.join('\n\n').trim().slice(0, maxChars);
  return {
    fileKind: 'docx',
    pageCount,
    contentText,
  };
}

export async function extractPptxTextWithSlides(
  buffer: Buffer,
  maxChars = 14500,
): Promise<ExtractedDocumentResult> {
  if (!validateDocumentMagicBytes('pptx', buffer)) {
    throw new Error('Invalid PPTX archive signature. Please upload a valid .pptx presentation.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
      return m ? { name, slideNumber: Number(m[1]) } : null;
    })
    .filter((item): item is { name: string; slideNumber: number } => item !== null)
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (slideEntries.length === 0) {
    throw new Error('No slides were found inside this PPTX presentation.');
  }

  const sections: string[] = [];
  for (const slide of slideEntries) {
    const file = zip.file(slide.name);
    if (!file) continue;
    const xml = await file.async('string');

    const paragraphRegex = /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g;
    const lines: string[] = [];
    let pMatch: RegExpExecArray | null;
    while ((pMatch = paragraphRegex.exec(xml)) !== null) {
      const lineText = stripTagsAndExtractRuns(pMatch[1], 'a:t').replace(/\s+/g, ' ').trim();
      if (lineText) lines.push(lineText);
    }

    // Fallback in case text runs sit outside <a:p>
    if (lines.length === 0) {
      const fallback = stripTagsAndExtractRuns(xml, 'a:t').replace(/\s+/g, ' ').trim();
      if (fallback) lines.push(fallback);
    }

    const notesFile = zip.file(`ppt/notesSlides/notesSlide${slide.slideNumber}.xml`);
    let notesText = '';
    if (notesFile) {
      const notesXml = await notesFile.async('string');
      notesText = stripTagsAndExtractRuns(notesXml, 'a:t')
        .replace(/\b\d+\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    const bodyParts = [...lines];
    if (notesText) {
      bodyParts.push(`Notes: ${notesText}`);
    }
    if (bodyParts.length > 0) {
      sections.push(`[Slide ${slide.slideNumber}]\n${bodyParts.join('\n')}`);
    }
  }

  if (sections.length === 0) {
    throw new Error('No readable text content was found across the slides in this PPTX file.');
  }

  return {
    fileKind: 'pptx',
    pageCount: Math.max(1, Math.min(500, slideEntries.length)),
    contentText: sections.join('\n\n').trim().slice(0, maxChars),
  };
}

export function extractPlainTextDocument(buffer: Buffer, maxChars = 14500): ExtractedDocumentResult {
  if (!validateDocumentMagicBytes('text', buffer)) {
    throw new Error('The uploaded text file contains binary or unsupported null characters.');
  }
  const decoded = buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!decoded) {
    throw new Error('The uploaded text file appears to be empty.');
  }
  const pageCount = Math.max(1, Math.min(500, Math.ceil(decoded.length / 2200)));
  return {
    fileKind: 'text',
    pageCount,
    contentText: decoded.slice(0, maxChars),
  };
}
