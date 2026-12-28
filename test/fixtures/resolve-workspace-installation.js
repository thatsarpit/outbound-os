import { appRoleFromOrgRole } from '../../shared/clerkRoles.js';

const workspacePattern = /^[a-z][a-z0-9-]{0,39}$/;
const organizationPattern = /^org_[a-zA-Z0-9]+$/;
const maxObservationAgeMs = 60_000;

const nonempty = value => typeof value === 'string' && value.trim() === value && value.length > 0;
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const isTime = value => Number.isSafeInteger(value) && value >= 0;

function validDirectory(directory) {
  if (!Array.isArray(directory) || directory.length === 0) return false;

  const workspaces = new Set();
  const organizations = new Set();
  const installations = new Set();
  for (const entry of directory) {
    if (!entry || !matches(entry.workspaceId, workspacePattern) ||
        !nonempty(entry.issuer) || !matches(entry.organizationId, organizationPattern) ||
        !nonempty(entry.installationId)) return false;

    const organization = JSON.stringify([entry.issuer, entry.organizationId]);
    if (workspaces.has(entry.workspaceId) || organizations.has(organization) ||
        installations.has(entry.installationId)) return false;
    workspaces.add(entry.workspaceId);
    organizations.add(organization);
    installations.add(entry.installationId);
  }
  return true;
}

// The operator supplies JSON fixtures for the directory, verified session claims
// and the selected runtime observation. No runtime adapter calls this proof.
export function resolveHostedWorkspace({ directory, session, workspaceId, observation, nowMs }) {
  if (!session) return { status: 'sign_in_required' };
  if (!validDirectory(directory)) return { status: 'invalid_directory' };

  const binding = directory.find(entry => entry.workspaceId === workspaceId);
  if (!binding || binding.issuer !== session.issuer ||
      binding.organizationId !== session.organizationId ||
      !appRoleFromOrgRole(session.organizationRole)) return { status: 'workspace_unavailable' };

  if (observation?.state !== 'online' || !isTime(nowMs) || !isTime(observation.observedAtMs) ||
      observation.observedAtMs > nowMs || nowMs - observation.observedAtMs > maxObservationAgeMs) {
    return { status: 'installation_unavailable' };
  }
  if (observation.workspaceId !== binding.workspaceId || observation.issuer !== binding.issuer ||
      observation.organizationId !== binding.organizationId || observation.installationId !== binding.installationId) {
    return { status: 'binding_mismatch' };
  }
  if (observation.bindingVersion !== 1 || !Array.isArray(observation.capabilities) ||
      !observation.capabilities.every(nonempty) || !observation.capabilities.includes('auth.clerk.v1')) {
    return { status: 'unsupported_installation' };
  }

  return {
    status: 'resolved',
    installationId: binding.installationId,
    ordersAvailable: observation.capabilities.includes('orders.v1'),
  };
}

export function standaloneEntry(config) {
  if (config?.authProvider !== 'local' || !nonempty(config.installationId)) {
    return { status: 'standalone_unavailable' };
  }
  return { status: 'local_sign_in', installationId: config.installationId };
}
