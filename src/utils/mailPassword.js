import crypto from 'node:crypto';

// ── AES-256-GCM Encryption ──

function _getEncryptionKey() {
  const raw = process.env.LEAD_SYNC_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
  if (raw.length < 16) throw new Error('Encryption key too short — set LEAD_SYNC_ENCRYPTION_KEY (32+ chars)');
  return crypto.createHash('sha256').update(raw).digest();
}

export function encrypt(plaintext) {
  if (!plaintext) return '';
  const key = _getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decrypt(ciphertext) {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('enc:v1:')) return ciphertext; // plaintext passthrough
  const parts = ciphertext.slice('enc:v1:'.length).split('.');
  if (parts.length !== 3) throw new Error('Malformed encrypted value');
  const [ivB64, tagB64, dataB64] = parts;
  const key = _getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}
