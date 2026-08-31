import multer from 'multer';
import config from '../config/index.js';
import ApiError from '../utils/ApiError.js';
import {
  ALLOWED_FILE_TYPES,
  DISALLOWED_DOCUMENT_EXTENSIONS,
  ARCHIVE_EXTENSIONS,
  HTML_EXTENSIONS,
  isArchiveFile,
} from '../utils/constants.js';

// Extensions accepted even when the browser sends a generic/empty MIME type
// (common for .zip → application/octet-stream, and for .html on some systems).
const ALLOWED_FALLBACK_EXTENSIONS = [...ARCHIVE_EXTENSIONS, ...HTML_EXTENSIONS];

// Use memory storage — files are held in buffer for S3 upload
const storage = multer.memoryStorage();

// Max upload size for signature images (kept in one place so the limit and the
// error message can't drift apart).
const SIGNATURE_MAX_SIZE = 2 * 1024 * 1024; // 2MB

// busboy rejects a file whose size is EXACTLY equal to the limit (it emits
// 'limit' when fileSize === fileSizeLimit). So a genuine 2MB file is wrongly
// rejected. We hand multer `limit + 1` so the real limit is INCLUSIVE — a file
// of exactly N bytes passes, and only files strictly larger than N are blocked.
const inclusive = (bytes) => bytes + 1;

// Human-readable size for error messages, e.g. 2097152 → "2MB", 52428800 → "50MB".
const formatMaxSize = (bytes) => {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)}GB`;
  }
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)}MB`;
};

const fileFilter = (req, file, cb) => {
  const lowerName = (file.originalname || '').toLowerCase();
  if (DISALLOWED_DOCUMENT_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return cb(new ApiError(400, 'This file type is not supported.'), false);
  }
  // Accept by allowed MIME, or by a whitelisted extension when the browser sent
  // a generic/empty MIME (e.g. .zip reported as application/octet-stream).
  const mimeOk = ALLOWED_FILE_TYPES.includes(file.mimetype);
  const extOk = ALLOWED_FALLBACK_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (mimeOk || extOk) {
    cb(null, true);
  } else {
    cb(new ApiError(400, `File type ${file.mimetype} is not allowed`), false);
  }
};

// Wraps a multer middleware so MulterError messages get a trailing full stop.
// `maxBytes` (the same limit configured on the multer instance) is used to tell
// the user the actual size limit when the file is too large.
const withErrorHandling = (multerMiddleware, maxBytes) => (req, res, next) => {
  multerMiddleware(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        const limit = maxBytes ? ` Maximum size is ${formatMaxSize(maxBytes)}.` : '';
        return next(new ApiError(413, `File too large.${limit}`));
      }
      return next(new ApiError(400, `${err.message}.`));
    }
    return next(err);
  });
};

// Document upload (single). The multer ceiling is the ARCHIVE max (so ZIPs can
// pass); `enforceUploadSizeByType` below then applies the correct per-type limit
// (ordinary documents stay at maxFileSize, ZIP up to maxFileSizeArchive).
export const uploadDocument = withErrorHandling(
  multer({
    storage,
    fileFilter,
    limits: { fileSize: inclusive(config.upload.maxFileSizeArchive) },
  }).single('file'),
  config.upload.maxFileSizeArchive,
);

// Document upload (multiple)
export const uploadDocuments = withErrorHandling(
  multer({
    storage,
    fileFilter,
    limits: { fileSize: inclusive(config.upload.maxFileSizeArchive) },
  }).array('files', 10),
  config.upload.maxFileSizeArchive,
);

// Per-type size guard — run AFTER uploadDocument/uploadDocuments (multer can't
// see the size inside fileFilter). ZIP archives may be up to maxFileSizeArchive;
// every other type is capped at maxFileSize.
export const enforceUploadSizeByType = (req, res, next) => {
  const files = req.file ? [req.file] : Array.isArray(req.files) ? req.files : [];
  for (const file of files) {
    const limit = isArchiveFile(file) ? config.upload.maxFileSizeArchive : config.upload.maxFileSize;
    if (file.size > limit) {
      const isArchive = isArchiveFile(file);
      return next(new ApiError(
        413,
        `File too large. Maximum size is ${formatMaxSize(limit)}${isArchive ? ' for ZIP archives' : ' for this file type'}.`,
      ));
    }
  }
  next();
};

// Accepts a file if EITHER its mimetype is a known signature format OR
// its filename extension is. Some camera apps / scanning tools / renamed
// files upload with an empty or non-standard mimetype; falling back to the
// extension stops those from being wrongly rejected. The signature buffer
// itself is still stored as-is on S3, so behaviour downstream is unchanged.
const RASTER_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const RASTER_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
const isAcceptedRasterImage = (file) => {
  if (RASTER_IMAGE_MIMES.includes((file.mimetype || '').toLowerCase())) return true;
  const name = (file.originalname || '').toLowerCase();
  return RASTER_IMAGE_EXTS.some((ext) => name.endsWith(ext));
};

// Support-ticket attachments — up to 5 files, ≤10MB each, images + documents.
// Uses the same allow-list as documents (screenshots, PDFs, Office files, text).
const TICKET_ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024; // 10MB
export const uploadTicketAttachments = withErrorHandling(
  multer({
    storage,
    fileFilter,
    limits: { fileSize: inclusive(TICKET_ATTACHMENT_MAX_SIZE) },
  }).array('attachments', 5),
  TICKET_ATTACHMENT_MAX_SIZE,
);

// Signature image upload
export const uploadSignature = withErrorHandling(
  multer({
    storage,
    fileFilter: (req, file, cb) => {
      if (isAcceptedRasterImage(file)) {
        cb(null, true);
      } else {
        cb(new ApiError(400, 'Signature must be PNG, JPEG, or WebP.'), false);
      }
    },
    limits: { fileSize: inclusive(SIGNATURE_MAX_SIZE) },
  }).single('signature'),
  SIGNATURE_MAX_SIZE,
);

// Company logo upload — same filter as signature (raster image ≤ 2MB) but a
// distinct field name (`logo`) and its own error wording so uploading a bad
// file on the Policy → Company Profile page doesn't say "Signature must be…"
// on a field that clearly says "Company Logo".
export const uploadLogo = withErrorHandling(
  multer({
    storage,
    fileFilter: (req, file, cb) => {
      if (isAcceptedRasterImage(file)) {
        cb(null, true);
      } else {
        cb(new ApiError(400, 'Logo must be PNG, JPEG, or WebP.'), false);
      }
    },
    limits: { fileSize: inclusive(SIGNATURE_MAX_SIZE) },
  }).single('logo'),
  SIGNATURE_MAX_SIZE,
);
