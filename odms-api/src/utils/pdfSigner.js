import { PDFDocument } from 'pdf-lib';
import fs from 'fs/promises';

/**
 * Stamp a signature image onto a PDF at specified coordinates
 * @param {string} pdfPath - Path to the original PDF
 * @param {string} signatureImagePath - Path to signature PNG
 * @param {object} position - { page, x, y, width, height }
 * @param {string} outputPath - Path to save signed PDF
 */
export const stampSignatureOnPDF = async (pdfPath, signatureImagePath, position, outputPath) => {
  const pdfBytes = await fs.readFile(pdfPath);
  const signatureBytes = await fs.readFile(signatureImagePath);

  const pdfDoc = await PDFDocument.load(pdfBytes);

  // Embed signature image (PNG or JPEG)
  let signatureImage;
  if (signatureImagePath.toLowerCase().endsWith('.png')) {
    signatureImage = await pdfDoc.embedPng(signatureBytes);
  } else {
    signatureImage = await pdfDoc.embedJpg(signatureBytes);
  }

  const pages = pdfDoc.getPages();
  const pageIndex = (position.page || 1) - 1; // Convert to 0-based

  if (pageIndex < 0 || pageIndex >= pages.length) {
    throw new Error(`Invalid page number: ${position.page}. PDF has ${pages.length} pages.`);
  }

  const page = pages[pageIndex];

  // Draw signature on the page
  page.drawImage(signatureImage, {
    x: position.x,
    y: position.y,
    width: position.width || 150,
    height: position.height || 50,
  });

  const signedPdfBytes = await pdfDoc.save();
  await fs.writeFile(outputPath, signedPdfBytes);

  return outputPath;
};
