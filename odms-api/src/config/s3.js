import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import config from './index.js';

// Initialize S3 client.
//
// `requestChecksumCalculation` / `responseChecksumValidation` are pinned to
// 'WHEN_REQUIRED'. Since @aws-sdk v3.729 the default ('WHEN_SUPPORTED') injects
// `x-amz-checksum-mode=ENABLED` (and a CRC default header) into every presigned
// GET URL. A browser or the OnlyOffice Document Server fetching that URL with a
// plain HTTP client doesn't send the matching checksum header, so S3 rejects the
// request with HTTP 400 ("downloadFile ... status code 400" in the Doc Server
// log) and Office editing fails to open the file. Pinning to WHEN_REQUIRED drops
// those params so the presigned URL is a clean, fetchable GET again.
const s3Client = new S3Client({
  region: config.aws.region,
  credentials: {
    accessKeyId: config.aws.accessKeyId,
    secretAccessKey: config.aws.secretAccessKey,
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

const BUCKET = config.aws.s3Bucket;

/**
 * Upload a file buffer to S3
 * @param {Buffer} buffer - File data
 * @param {string} key - S3 object key (e.g., "orgId/documents/filename.pdf")
 * @param {string} contentType - MIME type
 * @returns {Promise<{key: string, location: string}>}
 */
export const uploadToS3 = async (buffer, key, contentType) => {
  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  });

  await s3Client.send(command);

  return {
    key,
    location: `https://${BUCKET}.s3.${config.aws.region}.amazonaws.com/${key}`,
  };
};

/**
 * Get a readable stream from S3 for downloading
 * @param {string} key - S3 object key
 * @returns {Promise<import('@aws-sdk/client-s3').GetObjectCommandOutput>}
 */
export const getFromS3 = async (key) => {
  const command = new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  });

  return s3Client.send(command);
};

/**
 * Generate a pre-signed URL for temporary file access
 * @param {string} key - S3 object key
 * @param {number} expiresIn - URL expiration in seconds (default 1 hour)
 * @returns {Promise<string>}
 */
export const getSignedDownloadUrl = async (key, expiresIn = 3600, options = {}) => {
  const command = new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
    // `disposition` controls Content-Disposition on the response:
    //   - 'inline'    → browser tries to render in tab (good for View)
    //   - 'attachment' or undefined → browser downloads (good for Download)
    ...(options.disposition && { ResponseContentDisposition: options.disposition }),
    // `contentType` overrides the Content-Type header (useful for CSV/text
    // files: S3 stores them as `text/csv`, which most browsers force-download;
    // overriding to `text/plain` makes the browser render them inline).
    ...(options.contentType && { ResponseContentType: options.contentType }),
  });

  return getSignedUrl(s3Client, command, { expiresIn });
};

/**
 * Delete a file from S3
 * @param {string} key - S3 object key
 */
export const deleteFromS3 = async (key) => {
  const command = new DeleteObjectCommand({
    Bucket: BUCKET,
    Key: key,
  });

  await s3Client.send(command);
};

/**
 * Check if a file exists in S3
 * @param {string} key - S3 object key
 * @returns {Promise<boolean>}
 */
export const existsInS3 = async (key) => {
  try {
    const command = new HeadObjectCommand({
      Bucket: BUCKET,
      Key: key,
    });
    await s3Client.send(command);
    return true;
  } catch {
    return false;
  }
};

export default s3Client;
