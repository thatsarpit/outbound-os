// Normalize known provider activation errors. Never forward a raw SMTP
// response to the global issue banner (responses can include addresses).
export const ACTIVATION_REQUIRED = 'smtp_activation_required';

export function isEmailActivationError(value) {
  return value === ACTIVATION_REQUIRED ||
    /\bsmtp\s+account\s+(?:is\s+)?not\s+(?:yet\s+)?activated\b/i.test(String(value ?? ''));
}
