// Delivery changes require an explicit opt-in on a named secondary runtime.
export function revenueEnabled(env = process.env) {
  const workspace = env.OUTBOUNDOS_WORKSPACE_ID?.trim().toLowerCase();
  return (
    env.OUTBOUNDOS_REVENUE_TOOLS === 'true' &&
    !!workspace &&
    workspace !== 'primary' &&
    /^[a-z][a-z0-9-]{0,39}$/.test(workspace)
  );
}
