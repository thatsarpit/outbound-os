import { Router } from 'express';
import { readBuildInfo } from '../../shared/buildInfo.js';

const build = readBuildInfo();

export default function createSystemVersionRoutes({ authProvider, workspacesEnabled }) {
  const router = Router();
  // Capabilities describe features on this server. Each feature still checks
  // the caller's permissions through its own routes.
  const capabilities = [
    `auth.${authProvider}.v1`,
    'orders.v1',
    'invoices.v1',
    'shipments.v1',
    ...(workspacesEnabled ? ['workspaces.v1'] : []),
  ];

  router.get('/system/version', (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    // Release verification and older clients expect the original response.
    res.json(req.query.capabilities === '1' ? { ...build, capabilities } : build);
  });

  return router;
}
