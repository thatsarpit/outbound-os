import { outreachFooter } from '../services/emailPolicy.js';
import { getWorkspaceChannels, saveWorkspaceChannels } from '../services/workspaceChannels.js';

export function registerWorkspaceChannels(app, requireRole) {
  app.get('/api/email/outreach-footer', requireRole('manager'), (_req, res) => {
    const { automatic, oneClick, manualLink, postal } = outreachFooter();
    res.set('Cache-Control', 'private, no-store').json({ automatic, oneClick, manualLink, postal });
  });
  app.get('/api/workspace/channels', requireRole('agent'), async (_req, res) => {
    try { res.set('Cache-Control', 'private, no-store').json(await getWorkspaceChannels()); }
    catch { res.status(503).json({ error: 'Channel choices are unavailable. Try again.' }); }
  });
  app.put('/api/workspace/channels', requireRole('admin'), async (req, res) => {
    try { res.json(await saveWorkspaceChannels(req.body?.enabled)); }
    catch (error) {
      if (error.statusCode === 400) return res.status(400).json({ error: error.message });
      res.status(503).json({ error: 'Could not confirm channel choices. Refresh before trying again.' });
    }
  });
}
