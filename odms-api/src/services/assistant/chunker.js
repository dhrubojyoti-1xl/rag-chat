/**
 * Company Assistant — text normalisation, chunking and keyword extraction.
 *
 * Pure functions, no I/O and no database: this is the part of the indexing
 * pipeline that is fully unit-testable, and it is deliberately kept free of
 * imports so it stays that way.
 */

// Target chunk size in characters. Roughly 250–300 tokens, which is small
// enough that a retrieved chunk is mostly relevant text (rather than a page of
// surrounding noise) and large enough to carry a complete clause or rule.
export const CHUNK_TARGET_CHARS = 1200;
// Overlap between consecutive chunks so a rule split across a boundary is still
// wholly present in one of them.
export const CHUNK_OVERLAP_CHARS = 180;
// Chunks shorter than this carry no useful signal (page numbers, stray footers).
export const MIN_CHUNK_CHARS = 60;

/**
 * Normalise extracted text: unify newlines, drop zero-width and control
 * characters, collapse runaway whitespace, and de-hyphenate words broken across
 * PDF line breaks ("mater-\nnity" → "maternity") so they remain searchable.
 *
 * @param {string} raw
 * @returns {string}
 */
export const normaliseText = (raw) =>
  String(raw || '')
    .replace(/\r\n?/g, '\n')
    // Zero-width & BOM characters, common in PDF and DOCX extraction.
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Control characters except tab and newline.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// A line that looks like a heading: short, not sentence-punctuated, and either
// numbered ("4.2 Annual Leave"), title-case, or upper-case. Used only to label
// a chunk's `section` — never invented, and left null when nothing matches.
const HEADING_RE = /^(?:\d+(?:\.\d+)*\.?\s+)?[A-Z][^.!?]{2,79}$/;

const looksLikeHeading = (line) => {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 80) return false;
  if (/[.!?;,]$/.test(trimmed)) return false;
  // Must contain a letter, and at most a handful of words.
  if (!/[A-Za-z]/.test(trimmed)) return false;
  if (trimmed.split(/\s+/).length > 10) return false;
  return HEADING_RE.test(trimmed) || trimmed === trimmed.toUpperCase();
};

// Very common English words carry no retrieval signal and would otherwise
// dominate the keyword lists.
const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can', 'did',
  'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'few', 'for', 'from', 'further', 'had',
  'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into',
  'is', 'it', 'its', 'itself', 'just', 'may', 'me', 'more', 'most', 'must', 'my', 'no', 'nor', 'not',
  'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'out', 'over', 'own', 'same',
  'shall', 'she', 'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up',
  'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'would', 'you', 'your', 'yours',
]);

/**
 * Tokenise text into lower-case search terms, dropping stop words.
 * Keeps digits (leave allowances, notice periods) and intra-word apostrophes.
 *
 * @param {string} text
 * @returns {string[]}
 */
export const tokenise = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^'+|'+$/g, ''))
    .filter((token) => token.length > 1 && token.length <= 40 && !STOP_WORDS.has(token));

/**
 * The distinct keywords of a chunk, capped so a long chunk cannot bloat its row.
 *
 * @param {string} text
 * @param {number} [max]
 * @returns {string[]}
 */
export const extractKeywords = (text, max = 120) => [...new Set(tokenise(text))].slice(0, max);

/**
 * Split normalised text into overlapping chunks, preserving page and heading
 * metadata where the extractor supplied it.
 *
 * Input is an array of pages so a PDF's real page numbers survive into the
 * citation. A source with no page concept (DOCX, HTML, plain text) passes a
 * single page with `page: null`, and no page number is ever fabricated.
 *
 * @param {Array<{page: number|null, text: string}>} pages
 * @returns {Array<{chunkIndex: number, page: number|null, section: string|null, text: string, keywords: string[]}>}
 */
export const chunkPages = (pages) => {
  const chunks = [];
  let section = null;

  for (const { page = null, text: pageText } of pages || []) {
    const normalised = normaliseText(pageText);
    if (!normalised) continue;

    // Split into paragraphs, tracking the most recent heading so each chunk can
    // be labelled with the section it actually sits under.
    const blocks = [];
    for (const paragraph of normalised.split(/\n{2,}/)) {
      const trimmed = paragraph.trim();
      if (!trimmed) continue;

      const lines = trimmed.split('\n');
      // A lone heading line updates the current section and is also kept as
      // text, so "Annual Leave" remains searchable in its own right.
      if (lines.length === 1 && looksLikeHeading(lines[0])) {
        section = lines[0].trim();
      }
      blocks.push({ text: trimmed, section });
    }

    // Accumulate paragraphs up to the target size. A single paragraph longer
    // than the target is hard-split rather than emitted oversized.
    let buffer = '';
    let bufferSection = section;

    const flush = () => {
      const text = buffer.trim();
      buffer = '';
      if (text.length < MIN_CHUNK_CHARS) return;
      chunks.push({
        chunkIndex: chunks.length,
        page,
        section: bufferSection || null,
        text,
        keywords: extractKeywords(text),
      });
    };

    for (const block of blocks) {
      if (!buffer) bufferSection = block.section;

      if (block.text.length > CHUNK_TARGET_CHARS) {
        flush();
        bufferSection = block.section;
        for (let i = 0; i < block.text.length; i += CHUNK_TARGET_CHARS - CHUNK_OVERLAP_CHARS) {
          buffer = block.text.slice(i, i + CHUNK_TARGET_CHARS);
          flush();
          bufferSection = block.section;
          // Stop once the remainder is entirely covered by the previous slice.
          if (i + CHUNK_TARGET_CHARS >= block.text.length) break;
        }
        continue;
      }

      if (buffer.length + block.text.length + 2 > CHUNK_TARGET_CHARS) {
        // Carry the tail of the current buffer into the next chunk so a rule
        // spanning the boundary stays whole somewhere.
        const tail = buffer.slice(-CHUNK_OVERLAP_CHARS);
        flush();
        bufferSection = block.section;
        buffer = `${tail}\n\n${block.text}`;
      } else {
        buffer = buffer ? `${buffer}\n\n${block.text}` : block.text;
      }
    }
    flush();
  }

  // Re-number after filtering so chunkIndex is always contiguous.
  return chunks.map((chunk, index) => ({ ...chunk, chunkIndex: index }));
};

export default { normaliseText, tokenise, extractKeywords, chunkPages, CHUNK_TARGET_CHARS };
