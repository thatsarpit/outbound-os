import { parseDocument } from 'htmlparser2';
import { outreachFooter } from './emailPolicy.js';
import { oneClickHeaders, oneClickUrl } from '../utils/oneClick.js';
import { listUnsubscribeHeader } from '../utils/emailUnsubscribe.js';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

function unsubscribeTarget(value, policy, link) {
  return value === link || (policy.manualLink && value === policy.link) || /^{{\s*unsubscribe\s*}}$/i.test(value);
}

// Replace a standalone footer line, never a partial URL inside another link.
function footerLine(value, policy, link) {
  const target = value.trim().replace(/^unsubscribe\s*(?:[·:-]\s*)?/i, '');
  return unsubscribeTarget(target, policy, link) ? target : null;
}

function textFooter(text, policy, link) {
  let found = false;
  const copy = text.split('\n').map(line => {
    const target = footerLine(line, policy, link);
    if (!target) return line;
    found = true;
    return line.replace(target, () => link);
  }).join('\n');
  return [copy, !copy.includes(policy.postal) && policy.postal, !found && 'Unsubscribe · ' + link]
    .filter(Boolean).join('\n\n');
}

function htmlFooter(html, policy, link) {
  const anchor = '<a href="' + escape(link) + '">Unsubscribe</a>';
  const document = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const stack = [...document.children];
  const edits = [];
  let found = false;
  let hasAddress = false;
  let insert = html.length;
  // Edit only matching nodes by source offset. Re-serializing the entire
  // template can break email client-specific markup and signature styling.
  while (stack.length) {
    const node = stack.pop();
    if (node.name === 'head' || node.type === 'script' || node.type === 'style' || node.type === 'comment') continue;
    if (node.name === 'body' || node.name === 'html') {
      const close = html.lastIndexOf('</', node.endIndex);
      if (close >= 0 && /^<\/(?:body|html)\s*>$/i.test(html.slice(close, node.endIndex + 1))) insert = Math.min(insert, close);
    }
    if (node.name === 'a') {
      if (unsubscribeTarget(node.attribs.href, policy, link)) {
        edits.push([node.startIndex, node.endIndex + 1, anchor]);
        found = true;
      }
      continue;
    }
    if (node.type === 'text') {
      if (node.data.includes(policy.postal)) hasAddress = true;
      const lines = node.data.split('\n');
      if (lines.some(line => footerLine(line, policy, link))) {
        const updated = lines.map(line => footerLine(line, policy, link) ? anchor : escape(line));
        edits.push([node.startIndex, node.endIndex + 1, updated.join('\n')]);
        found = true;
      }
    } else if (node.children) {
      for (const child of node.children) stack.push(child);
    }
  }
  const footer = [!hasAddress && escape(policy.postal).replace(/\r?\n/g, '<br>'), !found && anchor]
    .filter(Boolean).join('<br>');
  if (footer) edits.push([insert, insert, '<p>' + footer + '</p>']);
  let cursor = 0;
  let output = '';
  for (const [start, end, replacement] of edits.sort((a, b) => a[0] - b[0])) {
    output += html.slice(cursor, start) + replacement;
    cursor = end;
  }
  return output + html.slice(cursor);
}

// A copy recipient must not receive authority to unsubscribe the primary lead.
// Check before reserving any sender capacity or submitting a delivery.
export function recipientPolicy(shared, env = process.env) {
  const policy = outreachFooter(env);
  if (shared && policy.automatic && !policy.manualLink) {
    throw Object.assign(new Error('Send separate emails so each recipient has their own unsubscribe link.'), { statusCode: 400 });
  }
  return policy;
}

// Only this transient payload goes to the provider. The CRM stores the
// original copy so signed unsubscribe credentials stay out of message history.
export function outreachEmail({ lead, sender, shared, policy, text, html }, env = process.env) {
  const headerEnv = shared && (policy.oneClick || policy.automatic)
    ? { EMAIL_UNSUBSCRIBE_ADDRESS: env.EMAIL_UNSUBSCRIBE_ADDRESS } : env;
  const fallback = listUnsubscribeHeader(sender, lead.email, headerEnv);
  const headers = oneClickHeaders(lead, fallback, headerEnv);
  if (!policy.automatic) return { text, html, headers };
  const link = shared ? policy.link : oneClickUrl(lead, env) || policy.link;
  return { text: textFooter(text, policy, link), html: htmlFooter(html, policy, link), headers };
}
