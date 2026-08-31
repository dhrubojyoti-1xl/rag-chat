import path from 'path';
import { getFromS3 } from '../../config/s3.js';
import { streamToBuffer } from '../../utils/watermark.js';

/**
 * Company Assistant — text extraction.
 *
 * Pulls readable text out of the files the app already stores in S3, using the
 * libraries the codebase already depends on (pdfjs-dist for PDFs — the same
 * import the policy-template service uses — mammoth for DOCX, exceljs for
 * spreadsheets). No new dependency is introduced for extraction.
 *
 * Every extractor returns a PAGE ARRAY. Only PDFs have real page numbers; every
 * other format returns a single page with `page: null`, so a citation never
 * claims a page number the source cannot support.
 */

/** File types this module can read. Anything else is reported as unsupported. */
const EXTRACTABLE_EXTENSIONS = new Set([
  '.pdf', '.docx', '.doc', '.txt', '.md', '.csv', '.html', '.htm', '.xlsx', '.xls',
]);

// A single spreadsheet or PDF must not be able to exhaust the process's memory.
const MAX_EXTRACTED_CHARS = 2_000_000;
const MAX_PDF_PAGES = 500;
const MAX_SHEET_ROWS = 5000;

/** True when a file key/name looks like something we can extract text from. */
export const isExtractable = (fileNameOrKey) =>
  EXTRACTABLE_EXTENSIONS.has(path.extname(String(fileNameOrKey || '')).toLowerCase());

/** Strip HTML down to readable text, preserving block boundaries as newlines. */
export const htmlToText = (html) =>
  String(html || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, ' ')
    // Removing a tag leaves a space either side of the block break it produced;
    // trimming those keeps paragraph boundaries clean, which is what lets the
    // chunker recognise headings and paragraphs downstream.
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** PDF → one entry per page, carrying the real 1-based page number. */
const extractPdf = async (buffer) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;

  const pages = [];
  let total = 0;
  try {
    const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
    for (let n = 1; n <= pageCount; n += 1) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();

      // pdf.js emits text runs, not lines. `hasEOL` marks a run that ends a
      // line, which is what lets headings survive as their own line — and
      // therefore be detected as a section by the chunker.
      let text = '';
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        text += item.str;
        if (item.hasEOL) text += '\n';
        else if (!item.str.endsWith(' ')) text += ' ';
      }

      const trimmed = text.trim();
      if (trimmed) {
        pages.push({ page: n, text: trimmed });
        total += trimmed.length;
      }
      if (total > MAX_EXTRACTED_CHARS) break;
    }
  } finally {
    try {
      await (pdf.destroy?.() ?? pdf.cleanup?.());
    } catch {
      /* the document is being discarded anyway */
    }
  }
  return pages;
};

/** DOCX → HTML (mammoth) → text. Headings survive as their own lines. */
const extractDocx = async (buffer) => {
  const mammoth = await import('mammoth');
  const { value } = await mammoth.convertToHtml({ buffer });
  const text = htmlToText(value);
  return text ? [{ page: null, text }] : [];
};

/** Spreadsheet → one text block per sheet, rows flattened to tab-separated lines. */
const extractSpreadsheet = async (buffer) => {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const pages = [];
  let total = 0;
  workbook.eachSheet((sheet) => {
    if (total > MAX_EXTRACTED_CHARS) return;
    const lines = [`${sheet.name}`];
    let rows = 0;
    sheet.eachRow((row) => {
      if (rows >= MAX_SHEET_ROWS) return;
      const cells = [];
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = cell.text ?? cell.value;
        if (value !== null && value !== undefined && String(value).trim()) {
          cells.push(String(value).trim());
        }
      });
      if (cells.length) {
        lines.push(cells.join('\t'));
        rows += 1;
      }
    });
    if (lines.length > 1) {
      const text = lines.join('\n');
      pages.push({ page: null, text });
      total += text.length;
    }
  });
  return pages;
};

/**
 * Extract text from a buffer, chosen by file extension.
 *
 * @param {Buffer} buffer
 * @param {string} fileNameOrKey - used only to pick the extractor
 * @returns {Promise<{pages: Array<{page: number|null, text: string}>, status: 'ok'|'empty'|'unsupported'}>}
 */
export const extractFromBuffer = async (buffer, fileNameOrKey) => {
  const ext = path.extname(String(fileNameOrKey || '')).toLowerCase();
  if (!EXTRACTABLE_EXTENSIONS.has(ext)) return { pages: [], status: 'unsupported' };

  let pages = [];
  switch (ext) {
    case '.pdf':
      pages = await extractPdf(buffer);
      break;
    case '.docx':
    case '.doc':
      pages = await extractDocx(buffer);
      break;
    case '.xlsx':
    case '.xls':
      pages = await extractSpreadsheet(buffer);
      break;
    case '.html':
    case '.htm': {
      const text = htmlToText(buffer.toString('utf8'));
      pages = text ? [{ page: null, text }] : [];
      break;
    }
    default: {
      // .txt / .md / .csv
      const text = buffer.toString('utf8').slice(0, MAX_EXTRACTED_CHARS).trim();
      pages = text ? [{ page: null, text }] : [];
      break;
    }
  }

  // A scanned PDF or an image-only document extracts to nothing. That is a
  // legitimate outcome, recorded as 'empty' so the indexer stops retrying it.
  return { pages, status: pages.length ? 'ok' : 'empty' };
};

/**
 * Download a stored file and extract its text.
 *
 * @param {string} s3Key
 * @param {string} [fileName] - real filename when the S3 key has no extension
 * @returns {Promise<{pages: Array, status: string, bytes: number}>}
 */
export const extractFromS3 = async (s3Key, fileName) => {
  const object = await getFromS3(s3Key);
  const buffer = await streamToBuffer(object.Body);
  // The S3 key keeps the original extension (see DocumentService._buildS3Key),
  // but prefer an explicit filename when one is supplied.
  const result = await extractFromBuffer(buffer, fileName || s3Key);
  return { ...result, bytes: buffer.length };
};

/** Flatten a page array into a single string, keeping page order. */
export const pagesToText = (pages) =>
  (pages || []).map((page) => page.text).join('\n\n').trim();

export default { extractFromS3, extractFromBuffer, isExtractable, htmlToText, pagesToText };
