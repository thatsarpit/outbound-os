export function emailPolicy(account) {
  const domain = account?.email?.split('@')[1]?.toLowerCase();
  const domains = (process.env.OUTBOUNDOS_VERIFIED_EMAIL_DOMAINS || '')
    .toLowerCase()
    .split(',')
    .map((d) => d.trim());
  const postal = process.env.OUTBOUNDOS_POSTAL_ADDRESS?.trim();
  const link = process.env.OUTBOUNDOS_UNSUBSCRIBE_URL?.trim();
  if (!account?.enabled || account.status !== 'verified')
    return { error: 'Choose a verified, enabled email sender.' };
  if (!domain || !domains.includes(domain))
    return { error: 'Verify the sender domain and add it to the workspace verified domains.' };
  if (
    !postal ||
    !link ||
    !URL.canParse(link) ||
    !link.startsWith('https://') ||
    new URL(link).username ||
    new URL(link).password ||
    /[\s<>"'\\]/.test(link)
  ) {
    return { error: 'Configure a postal address and HTTPS unsubscribe page.' };
  }
  return { postal, link };
}
