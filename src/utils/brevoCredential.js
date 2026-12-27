import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function context(senderId, env) {
  const workspace = env.OUTBOUNDOS_WORKSPACE_ID;
  if (!workspace || workspace === 'primary' || !Number.isSafeInteger(senderId) || senderId < 1) {
    throw new Error('Missing private workspace or sender');
  }
  return Buffer.from(JSON.stringify(['brevo', 1, workspace, senderId]));
}

function master(env) {
  const raw = env.BREVO_CREDENTIAL_KEY || env.LEAD_SYNC_ENCRYPTION_KEY;
  if (!raw || raw.trim().length < 32) throw new Error('Missing Brevo storage key');
  return createHash('sha256').update('outboundos:brevo:v1\0').update(raw).digest();
}

export function sealBrevo(senderId, value, env = process.env) {
  if (!value) throw new Error('Missing Brevo credential');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', master(env), nonce);
  cipher.setAAD(context(senderId, env));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), body]);
}

export function openBrevo(senderId, bytes, env = process.env) {
  try {
    if (bytes?.[0] !== 1 || bytes.length < 30) throw new Error();
    const cipher = createDecipheriv('aes-256-gcm', master(env), bytes.subarray(1, 13));
    cipher.setAAD(context(senderId, env));
    cipher.setAuthTag(bytes.subarray(13, 29));
    return Buffer.concat([cipher.update(bytes.subarray(29)), cipher.final()]).toString('utf8');
  } catch {
    throw new Error('Cannot open this workspace sender credential');
  }
}
