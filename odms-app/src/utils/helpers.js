import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime.js';
dayjs.extend(relativeTime);

// Shared showCount formatter for AntD Input / Input.TextArea. AntD's default
// renders "3 / 50" (with spaces around the slash); we standardise on "3/50"
// for a tighter, more consistent look across the whole app.
export const inputCharCount = {
  formatter: ({ count, maxLength }) =>
    maxLength ? `${count}/${maxLength}` : String(count),
};

// Single, consistent date format used across the whole panel: "MMM DD, YYYY".
export const formatDate = (date) => {
  if (!date) return '-';
  return dayjs(date).format('MMM DD, YYYY');
};

// Timestamps (created/updated, requested/signed, last login, audit logs, …) in a
// single consistent format with 12-hour time + AM/PM, shown in the viewer's
// local time.
export const formatDateTime = (date) => {
  if (!date) return '-';
  return dayjs(date).format('MMM DD, YYYY hh:mm A');
};

export const timeAgo = (date) => {
  if (!date) return '-';
  return dayjs(date).fromNow();
};

export const formatFileSize = (bytes) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const value = bytes / Math.pow(k, i);
  // Use 2 decimal places, but remove trailing zeros
  return `${parseFloat(value.toFixed(2))} ${sizes[i]}`;
};

export const getExpiryStatus = (expiryDate) => {
  if (!expiryDate) return null;
  const now = dayjs().startOf('day');
  const expiry = dayjs(expiryDate).startOf('day');
  const daysLeft = expiry.diff(now, 'day');

  if (daysLeft < 0) return { status: 'expired', color: 'red', label: 'Expired', daysLeft };
  if (daysLeft === 0) return { status: 'critical', color: 'red', label: 'Expires Today', daysLeft };
  if (daysLeft === 1) return { status: 'critical', color: 'red', label: '1 Day Left', daysLeft };
  if (daysLeft <= 7) return { status: 'critical', color: 'red', label: `${daysLeft} Days Left`, daysLeft };
  if (daysLeft <= 30) return { status: 'warning', color: 'orange', label: `${daysLeft} Days Left`, daysLeft };
  return { status: 'safe', color: 'green', label: `${daysLeft} Days Left`, daysLeft };
};

export const getFileIcon = (fileType) => {
  if (!fileType) return 'file';
  if (fileType.includes('pdf')) return 'file-pdf';
  if (fileType.includes('excel') || fileType.includes('sheet')) return 'file-excel';
  if (fileType.includes('powerpoint') || fileType.includes('presentation')) return 'file-ppt';
  if (fileType.includes('word') || fileType.includes('wordprocessingml')) return 'file-word';
  if (fileType.includes('image')) return 'file-image';
  if (fileType.includes('text')) return 'file-text';
  return 'file';
};

export const truncateText = (text, maxLength = 50) => {
  if (!text || text.length <= maxLength) return text;
  return text.substring(0, maxLength) + '...';
};

const MIME_TO_EXT = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/zip': '.zip',
  'application/json': '.json',
};

// Human-friendly label for a stored MIME type, e.g.
// "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" → "XLSX".
const MIME_TO_LABEL = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/jpg': 'JPEG',
  'image/png': 'PNG',
  'image/gif': 'GIF',
  'image/webp': 'WEBP',
  'image/svg+xml': 'SVG',
  'application/msword': 'DOC',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.ms-excel': 'XLS',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'application/vnd.ms-powerpoint': 'PPT',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
  'text/plain': 'TXT',
  'text/csv': 'CSV',
  'text/html': 'HTML',
  'application/zip': 'ZIP',
  'application/x-zip-compressed': 'ZIP',
};

/**
 * Convert a raw MIME type into a short, user-friendly label (PDF, XLSX, DOCX,
 * PNG, JPEG, TXT, PPTX, …) for display. Falls back to substring matching for
 * MIME variants, then to the subtype, then to "FILE".
 */
export const getFileTypeLabel = (mimeType) => {
  if (!mimeType) return 'FILE';
  const mt = String(mimeType).toLowerCase().trim();
  if (MIME_TO_LABEL[mt]) return MIME_TO_LABEL[mt];
  if (mt.includes('pdf')) return 'PDF';
  if (mt.includes('spreadsheet') || mt.includes('excel')) return 'XLSX';
  if (mt.includes('wordprocessing') || mt.includes('msword')) return 'DOCX';
  if (mt.includes('presentation') || mt.includes('powerpoint')) return 'PPTX';
  if (mt.includes('png')) return 'PNG';
  if (mt.includes('jpeg') || mt.includes('jpg')) return 'JPEG';
  if (mt.includes('webp')) return 'WEBP';
  if (mt.includes('gif')) return 'GIF';
  if (mt.includes('svg')) return 'SVG';
  if (mt.includes('csv')) return 'CSV';
  // HTML/ZIP must be checked BEFORE the generic 'text' rule below — otherwise
  // 'text/html' would wrongly fall through to 'TXT'.
  if (mt.includes('html')) return 'HTML';
  if (mt.includes('zip')) return 'ZIP';
  if (mt.includes('text')) return 'TXT';
  const subtype = mt.split('/')[1];
  return subtype ? subtype.toUpperCase().slice(0, 6) : 'FILE';
};

/**
 * Build a proper filename with extension from response headers, MIME type, or stored fileType.
 * @param {object} res - Axios response object
 * @param {string} title - Document title (fallback name)
 * @param {string} fileType - Stored MIME type from the document record
 * @returns {string} filename with proper extension
 */
export const getDownloadFileName = (res, title, fileType) => {
  let fileName = title || 'document';

  // Try to extract filename from Content-Disposition header
  const contentDisposition = res?.headers?.['content-disposition'] || '';
  const headerMatch = contentDisposition.match(/filename\*?="?(?:UTF-8'')?([^";]+)"?/i);
  if (headerMatch) {
    fileName = decodeURIComponent(headerMatch[1]);
  } else {
    // Add extension if title doesn't already have one
    const hasExtension = /\.\w{2,5}$/.test(fileName);
    if (!hasExtension) {
      const contentType = res?.headers?.['content-type'] || fileType || '';
      const ext = MIME_TO_EXT[contentType] || MIME_TO_EXT[fileType] || '';
      fileName = fileName + ext;
    }
  }

  return fileName;
};

/**
 * Download a blob response as a file with correct name and extension.
 * @param {object} res - Axios response with blob data
 * @param {string} title - Document title
 * @param {string} fileType - Stored MIME type
 */
export const downloadBlob = (res, title, fileType) => {
  const fileName = getDownloadFileName(res, title, fileType);
  const blob = new Blob([res.data], { type: res.headers?.['content-type'] || fileType || 'application/octet-stream' });
  const url = window.URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};
