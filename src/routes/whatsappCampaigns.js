import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { isVerifiedMcpActor } from '../auth/verifiedMcpActor.js';
import config from '../config.js';
import { reviewWhatsAppAudience } from '../services/campaignWhatsAppAudience.js';
import whatsappCloudApi from '../services/whatsappCloudApi.js';
import { isBusinessHours } from '../utils/delay.js';
import prisma from '../utils/prismaClient.js';

export function canOverrideCampaignHours(actor) {
  return actor?.role === 'admin' && !!actor.id && actor.id !== 'mcp-service' &&
    actor.orgId !== 'service' && !actor.delegated && !isVerifiedMcpActor(actor);
}

export function campaignSendingWindow(now, hours) {
  const { start, end, timezone } = hours;
  const insideWindow = isBusinessHours(start, end, timezone, now);
  let nextOpenAt = null;
  if (!insideWindow && start !== end) {
    let localHour;
    try {
      const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' });
      localHour = date => Number(formatter.format(date));
    } catch {
      localHour = date => date.getUTCHours();
    }
    // Searching real minutes also handles DST transitions that skip the opening hour.
    const firstMinute = Math.floor(+now / 60000) * 60000 + 60000;
    for (let minute = firstMinute; minute < firstMinute + 2 * 86400000; minute += 60000) {
      const candidate = new Date(minute);
      const hour = localHour(candidate);
      if (start < end ? hour >= start && hour < end : hour >= start || hour < end) {
        nextOpenAt = candidate.toISOString();
        break;
      }
    }
  }
  return { insideWindow, nextOpenAt, start, end, timezone };
}

const router = Router();

router.get('/campaigns/sending-window', requireRole('manager'), (req, res) => {
  res.set('Cache-Control', 'private, no-store').json({
    ...campaignSendingWindow(new Date(), config.businessHours), canOverride: canOverrideCampaignHours(req.user),
  });
});

for (const [route, create] of [['/campaigns/whatsapp-audience/preview', false], ['/campaigns/whatsapp-audience', true]]) {
  router.post(route, requireRole('manager'), async (req, res) => {
    try {
      const result = await reviewWhatsAppAudience(prisma, whatsappCloudApi, req, { create });
      res.set('Cache-Control', 'private, no-store').json(result);
    } catch (error) {
      res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not prepare the WhatsApp audience.' });
    }
  });
}

export default router;
