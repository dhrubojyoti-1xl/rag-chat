/**
 * Symmetric encryption for secrets that must be stored at rest but read back
 * later in plaintext (unlike passwords, which are hashed and never recovered).
 *
 * Used for the Google OAuth client secret: the server needs the real value to
 * exchange an authorization code with Google, so it can't be hashed — but it
 * must never sit in the database in the clear.
 *
 * AES-256-GCM: authenticated encryption, so a tampered ciphertext fails to
 * decrypt rather than silently returning garbage. The key is derived from
 * ENCRYPTION_KEY via scrypt, so any passphrase length works.
 *
 * Format: "v1:<iv b64>:<authTag b64>:<ciphertext b64>" — the version prefix
 * leaves room to rotate the scheme later without guessing at old rows.
 */

import crypto from 'crypto';
import config from '../config/index.js';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12; // 96-bit nonce, the GCM standard
const KEY_BYTES = 32;
// Static salt: the key is a long-lived server secret, not a user password, so a
// per-value salt would only mean storing it alongside every ciphertext.
const SALT = 'dizola.encryption.v1';

let cachedKey = null;
const getKey = () => {
  if (!cachedKey) cachedKey = crypto.scryptSync(config.encryption.key, SALT, KEY_BYTES);
  return cachedKey;
};

/** Encrypt a string. Returns null for empty input so callers can store null. */
export const encrypt = (plain) => {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    enc.toString('base64'),
  ].join(':');
};

/**
 * Decrypt a value produced by encrypt(). Returns null when the payload is
 * missing, malformed, or fails authentication — callers treat that the same as
 * "no secret configured" rather than crashing a request.
 */
export const decrypt = (payload) => {
  if (!payload) return null;
  try {
    const [version, ivB64, tagB64, dataB64] = String(payload).split(':');
    if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) return null;
    const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
};
