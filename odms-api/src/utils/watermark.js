import sharp from 'sharp';

/**
 * Document watermarking utilities.
 *
 * Watermarks are baked into the bytes that leave the server, so they survive
 * download AND inline viewing (as long as the file is streamed THROUGH the
 * backend rather than served via a raw pre-signed S3 URL).
 *
 * Supported: PDF (pdf-lib) and raster images (sharp). Office documents
 * (docx/xlsx/pptx) cannot be watermarked without full server-side rendering
 * and are returned unchanged — callers should treat `applied: false` as "no
 * watermark possible for this type".
 */

const PDF_MIME = 'application/pdf';
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * True when a given MIME type can be watermarked by this module.
 */
export function canWatermark(mimeType) {
  return mimeType === PDF_MIME || IMAGE_MIMES.has(mimeType);
}

/**
 * Build the watermark label from org + user context.
 */
export function buildWatermarkText({ orgName, userEmail, date } = {}) {
  const stamp = date || new Date().toISOString().split('T')[0];
  return [orgName || 'ODMS', userEmail, stamp].filter(Boolean).join('  |  ');
}

/**
 * Tile a diagonal watermark across every page of a PDF.
 */
async function watermarkPdf(buffer, text) {
  const { PDFDocument, rgb, degrees, StandardFonts } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.load(buffer);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSize = 16;

  for (const page of pdfDoc.getPages()) {
    const { width, height } = page.getSize();
    // Tile the text diagonally so a single line can't simply be cropped out.
    const stepX = 320;
    const stepY = 220;
    for (let y = -height; y < height * 2; y += stepY) {
      for (let x = -width; x < width * 2; x += stepX) {
        page.drawText(text, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(0.6, 0.6, 0.6),
          rotate: degrees(-45),
          opacity: 0.18,
        });
      }
    }
  }

  return Buffer.from(await pdfDoc.save());
}

/**
 * Composite a tiled diagonal watermark over a raster image.
 */
async function watermarkImage(buffer, mimeType, text) {
  const image = sharp(buffer, { failOn: 'none' });
  const meta = await image.metadata();
  const width = meta.width || 1000;
  const height = meta.height || 1000;

  const fontSize = Math.max(14, Math.round(Math.min(width, height) / 22));
  const stepX = fontSize * 18;
  const stepY = fontSize * 10;

  const escaped = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const texts = [];
  for (let y = 0; y < height + stepY; y += stepY) {
    for (let x = -stepX; x < width + stepX; x += stepX) {
      texts.push(
        `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" ` +
          `font-size="${fontSize}" fill="#888888" fill-opacity="0.28" ` +
          `transform="rotate(-45 ${x} ${y})">${escaped}</text>`
      );
    }
  }

  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${texts.join('')}</svg>`;

  const out = image.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]);
  if (mimeType === 'image/png') return { buffer: await out.png().toBuffer() };
  if (mimeType === 'image/webp') return { buffer: await out.webp().toBuffer() };
  return { buffer: await out.jpeg().toBuffer() };
}

/**
 * Apply a watermark to a file buffer based on its MIME type.
 *
 * @returns {Promise<{ buffer: Buffer, applied: boolean }>} the (possibly)
 *   watermarked buffer and whether a watermark was actually applied.
 */
export async function applyWatermark(buffer, mimeType, text) {
  try {
    if (mimeType === PDF_MIME) {
      return { buffer: await watermarkPdf(buffer, text), applied: true };
    }
    if (IMAGE_MIMES.has(mimeType)) {
      const { buffer: out } = await watermarkImage(buffer, mimeType, text);
      return { buffer: out, applied: true };
    }
  } catch (err) {
    // Never fail the download/view because watermarking errored — fall back to
    // the original bytes and let the caller decide how to log it.
    console.error('Watermarking failed, serving original file:', err.message);
  }
  return { buffer, applied: false };
}

/**
 * Collect a Node Readable stream into a single Buffer.
 */
export async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default { applyWatermark, canWatermark, buildWatermarkText, streamToBuffer };
