import { Router, urlencoded } from 'express';
import multer from 'multer';
import { proof } from '../utils/oneClick.js';
import { revenueEnabled } from '../utils/revenueTools.js';
import { secretsMatch } from '../utils/secretsMatch.js';
import { suppressEmailLeads } from '../utils/emailUnsubscribe.js';
import db from '../utils/prismaClient.js';

const router = Router();
const form = multer({ limits: { fields: 1, fieldSize: 32, files: 0, parts: 2 } }).none();
const path = '/:id/:token';

router.use((_req, res, next) => {
  res.set({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; style-src 'unsafe-inline'",
  });
  next();
});

// The form posts to its own address. Neither the signed URL nor the recipient
// address is copied into the page. Only pressing the button submits confirmation.
function browserPage(res, status) {
  const [title, detail] = {
    confirm: ['Unsubscribe from emails?', 'Stop outreach emails from this business to the address that received this message. To keep receiving emails, close this page.'],
    done: ['You’re unsubscribed', 'We’ve stopped future outreach to this address. You can close this page.'],
    invalid: ['Link unavailable', 'Try the unsubscribe link in your most recent email or contact the sender.'],
    unavailable: ['Please try again', 'We couldn’t confirm your request. Reopen the link in your email in a few minutes.'],
  }[status];
  const code = status === 'invalid' ? 404 : status === 'unavailable' ? 503 : 200;
  return res.status(code).type('html').send(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}
body{margin:0;display:grid;place-items:center;min-height:100vh;padding:1rem;background:#f6f7fa;color:#191c25;font:1rem/1.6 system-ui,sans-serif}
main{max-width:29rem;padding:clamp(1.25rem,6vw,2.5rem);background:white;border:1px solid #dfe2e9;border-radius:1rem}
h1{font-size:1.65rem;line-height:1.2;letter-spacing:-.03em;margin:0;overflow-wrap:anywhere}
p{margin:.9rem 0 0;color:#465066}
button{cursor:pointer;margin-top:1.5rem;padding:.8rem 1rem;width:100%;font:inherit;font-weight:600;border:0;border-radius:.55rem;background:#1b202c;color:white}
button:hover{background:#344362}button:focus-visible{outline:3px solid #315ecf;outline-offset:4px}
</style></head><body><main><h1>${title}</h1><p>${detail}</p>
${status === 'confirm' ? '<form method="post"><button type="submit" name="confirm" value="unsubscribe">Unsubscribe</button></form>' : ''}
</main></body></html>`);
}

function validPath({ id, token }) {
  return revenueEnabled() && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647 && /^[a-f0-9]{64}$/.test(token);
}

async function signedLead(client, { id, token }) {
  const lead = await client.lead.findUnique({ where: { id: Number(id) }, select: { id: true, email: true } });
  const expected = lead?.email && proof(lead, process.env);
  return expected && secretsMatch(token, expected) ? lead : null;
}

// Link scanners and browser prefetchers can read this page without mutating data.
router.get(path, async (req, res) => {
  try {
    const valid = validPath(req.params) && await signedLead(db, req.params);
    return browserPage(res, valid ? 'confirm' : 'invalid');
  } catch {
    return browserPage(res, 'unavailable');
  }
});

router.post(
  path,
  urlencoded({ extended: false, limit: '1kb', parameterLimit: 1 }),
  (req, res, next) => form(req, res, (error) => (error ? res.sendStatus(400) : next())),
  async (req, res) => {
    const browser = req.body?.confirm === 'unsubscribe';
    if (!validPath(req.params)) return browser ? browserPage(res, 'invalid') : res.sendStatus(404);
    if (
      !req.is(['application/x-www-form-urlencoded', 'multipart/form-data']) ||
      (!browser && req.body?.['List-Unsubscribe'] !== 'One-Click')
    )
      return res.sendStatus(400);
    try {
      const valid = await db.$transaction(async (tx) => {
        // Check again inside the write transaction in case the address changed.
        const lead = await signedLead(tx, req.params);
        if (!lead) return false;
        const rows =
          await tx.$queryRaw`SELECT id FROM Lead WHERE lower(trim(email)) = ${lead.email.trim().toLowerCase()}
          AND (emailOptOut = 0 OR emailOptOutAt IS NULL)`;
        if (rows.length) {
          await suppressEmailLeads(tx, rows.map((row) => Number(row.id)), new Date());
          await tx.activityLog.create({
            data: {
              type: 'email_opt_out', leadId: lead.id,
              message: browser ? 'Recipient confirmed unsubscribe in a browser.' : 'Recipient used one-click unsubscribe.',
            },
          });
        }
        return true;
      });
      if (browser) return browserPage(res, valid ? 'done' : 'invalid');
      res.sendStatus(valid ? 204 : 404);
    } catch {
      if (browser) return browserPage(res, 'unavailable');
      res.sendStatus(503);
    }
  },
);
// A parser error must stay here. The shared error logger includes req.path,
// which would write a private recipient link to the application log.
router.use((error, _req, res, _next) => {
  const status = error.status === 413 ? 413 : error.status >= 400 && error.status < 500 ? 400 : 503;
  res.sendStatus(status);
});

export default router;
