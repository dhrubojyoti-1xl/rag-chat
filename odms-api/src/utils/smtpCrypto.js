import crypto from 'crypto';
import config from '../config/index.js';

// AES-256-GCM at-rest encryption for the SMTP password.
//
// The key is derived (sha256 → 32 bytes) from SMTP_ENC_KEY if set, otherwise
// from the JWT secret, so no extra env var is strictly required. For production
// set a dedicated SMTP_ENC_KEY so rotating the JWT secret never locks you out
// of the stored password.
const getKey = () => {
  const secret = process.env.SMTP_ENC_KEY || config.jwt?.secret || 'odms-smtp-default-key';
  return crypto.createHash('sha256').update(String(secret)).digest(); // 32 bytes
};

// Returns "ivHex:tagHex:cipherHex" — safe to store in the DB.
export const encryptSecret = (plain) => {
  if (plain === undefined || plain === null || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
};

export const decryptSecret = (payload) => {
  if (!payload) return '';
  try {
    const [ivHex, tagHex, dataHex] = String(payload).split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
};
