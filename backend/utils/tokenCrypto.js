/**
 * OmniMarket AI - Token Encryption Utility
 * AES-256-GCM encryption for third-party access tokens (Facebook user/page tokens)
 * stored at rest in MongoDB.
 *
 * Key source (in priority order):
 *   1. TOKEN_ENCRYPTION_KEY  - 32-byte key as 64 hex chars or base64 (recommended)
 *   2. Derived from JWT_SECRET via scrypt (fallback, logs a warning once)
 *
 * Stored format: "enc:v1:<iv_b64>:<tag_b64>:<ciphertext_b64>"
 */

const crypto = require('crypto');
const logger = require('./logger');

const PREFIX = 'enc:v1:';
let cachedKey = null;
let warnedFallback = false;

const getKey = () => {
  if (cachedKey) return cachedKey;

  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (raw) {
    let key = null;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      key = Buffer.from(raw, 'hex');
    } else {
      try {
        const decoded = Buffer.from(raw, 'base64');
        if (decoded.length === 32) key = decoded;
      } catch {
        key = null;
      }
    }
    if (!key) {
      throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters or base64.');
    }
    cachedKey = key;
    return cachedKey;
  }

  const fallbackSecret = process.env.JWT_SECRET;
  if (!fallbackSecret) {
    throw new Error('TOKEN_ENCRYPTION_KEY (or JWT_SECRET) must be set to store access tokens securely.');
  }
  if (!warnedFallback) {
    logger.warn('TOKEN_ENCRYPTION_KEY is not set. Deriving token encryption key from JWT_SECRET. Set TOKEN_ENCRYPTION_KEY in production.');
    warnedFallback = true;
  }
  cachedKey = crypto.scryptSync(fallbackSecret, 'omnimarket-token-encryption', 32);
  return cachedKey;
};

const isEncrypted = (value) => typeof value === 'string' && value.startsWith(PREFIX);

const encrypt = (plainText) => {
  if (!plainText) return '';
  if (isEncrypted(plainText)) return plainText;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
};

const decrypt = (stored) => {
  if (!stored) return '';
  // Legacy plaintext values (saved before encryption existed) are returned as-is
  if (!isEncrypted(stored)) return stored;

  const [ivB64, tagB64, dataB64] = stored.slice(PREFIX.length).split(':');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    logger.warn('Failed to decrypt stored access token (encryption key changed?). User must reconnect Facebook.');
    return '';
  }
};

module.exports = { encrypt, decrypt, isEncrypted };
