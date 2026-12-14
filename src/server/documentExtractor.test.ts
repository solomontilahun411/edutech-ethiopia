import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  detectDocumentKind,
  extractDocxTextWithPages,
  extractPlainTextDocument,
  extractPptxTextWithSlides,
  validateDocumentMagicBytes,
} from './documentExtractor';

test('detectDocumentKind identifies pdf, docx, pptx, txt, md and rejects unsupported types', () => {
  assert.equal(detectDocumentKind('lecture_04.PDF'), 'pdf');
  assert.equal(detectDocumentKind('syllabus.docx'), 'docx');
  assert.equal(detectDocumentKind('slides_week2.pptx'), 'pptx');
  assert.equal(detectDocumentKind('notes.md'), 'text');
  assert.equal(detectDocumentKind('payload.exe'), 'unsupported');
});

test('validateDocumentMagicBytes blocks spoofed PDF and OOXML files', () => {
  assert.equal(validateDocumentMagicBytes('pdf', Buffer.from('%PDF-1.7\n...')), true);
  assert.equal(validateDocumentMagicBytes('pdf', Buffer.from('NOT_A_PDF')), false);
  assert.equal(validateDocumentMagicBytes('docx', Buffer.from('MZ\x90\x00not_zip')), false);
  assert.equal(validateDocumentMagicBytes('text', Buffer.from('Clean notes\nLine 2')), true);
  assert.equal(validateDocumentMagicBytes('text', Buffer.from([0x41, 0x00, 0x42])), false);
});

test('extractDocxTextWithPages parses OOXML paragraphs, Amharic UTF-8, and page breaks', async () => {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Operating Systems Lecture 1 &amp; Process Scheduling</w:t></w:r></w:p>
        <w:p><w:r><w:br w:type="page"/><w:t>የሂደት መርሐግብር (CPU Scheduling) Round Robin Quantum</w:t></w:r></w:p>
      </w:body>
    </w:document>`,
  );
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });

  const extracted = await extractDocxTextWithPages(buffer);
  assert.equal(extracted.fileKind, 'docx');
  assert.equal(extracted.pageCount, 2);
  assert.match(extracted.contentText, /\[Page 1\]/);
  assert.match(extracted.contentText, /Operating Systems Lecture 1 & Process Scheduling/);
  assert.match(extracted.contentText, /\[Page 2\]/);
  assert.match(extracted.contentText, /የሂደት መርሐግብር/);
});

test('extractPptxTextWithSlides sorts slide numbers numerically and includes speaker notes', async () => {
  const zip = new JSZip();
  zip.file(
    'ppt/slides/slide10.xml',
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Summary Slide Ten</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  );
  zip.file(
    'ppt/slides/slide2.xml',
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>TCP Congestion Control</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  );
  zip.file(
    'ppt/notesSlides/notesSlide2.xml',
    `<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Explain AIMD sawtooth behavior on board.</a:t></a:r></a:p></p:notes>`,
  );
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });

  const extracted = await extractPptxTextWithSlides(buffer);
  assert.equal(extracted.fileKind, 'pptx');
  assert.equal(extracted.pageCount, 2);
  const idxSlide2 = extracted.contentText.indexOf('[Slide 2]');
  const idxSlide10 = extracted.contentText.indexOf('[Slide 10]');
  assert.ok(idxSlide2 >= 0 && idxSlide10 > idxSlide2);
  assert.match(extracted.contentText, /AIMD sawtooth behavior/);
});

test('extractPlainTextDocument normalizes BOM and estimates pages', () => {
  const res = extractPlainTextDocument(Buffer.from('\uFEFFWeek 1: Linear Algebra\r\nEigenvalues', 'utf8'));
  assert.equal(res.fileKind, 'text');
  assert.equal(res.pageCount, 1);
  assert.equal(res.contentText, 'Week 1: Linear Algebra\nEigenvalues');
});
