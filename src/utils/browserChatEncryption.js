import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const version = 1;
const nonceSize = 12;
const tagSize = 16;
const headerSize = 1 + nonceSize + tagSize;

function key(env) {
  const secret = env.LEAD_SYNC_ENCRYPTION_KEY;
  if (!secret || secret.length < 16) throw new Error('Browser chat storage key is unavailable.');
  return createHash('sha256').update('outboundos:browser-chat-text:v1\0').update(secret).digest();
}

function context(message) {
  // Lead merges can reassign messages and detach an old invitation.
  return Buffer.from(`outboundos:browser-chat-message:${message.id}`);
}

export function sealBrowserChatContent(message, content, env = process.env) {
  const nonce = randomBytes(nonceSize);
  const cipher = createCipheriv('aes-256-gcm', key(env), nonce, { authTagLength: tagSize });
  cipher.setAAD(context(message));
  const ciphertext = Buffer.concat([cipher.update(content, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([version]), nonce, cipher.getAuthTag(), ciphertext]);
}

export function openBrowserChatContent(message, env = process.env) {
  if (message.browserChatContent == null) return message.content;
  const envelope = Buffer.from(message.browserChatContent);
  try {
    if (envelope[0] !== version || envelope.length < headerSize) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key(env), envelope.subarray(1, 1 + nonceSize), { authTagLength: tagSize });
    decipher.setAAD(context(message));
    decipher.setAuthTag(envelope.subarray(1 + nonceSize, headerSize));
    return Buffer.concat([decipher.update(envelope.subarray(headerSize)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Could not decrypt Browser chat message.');
  }
}
