import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const root = path.resolve(process.argv[2] || 'out');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const files = walk(root);
const captureManifest = JSON.parse(fs.readFileSync(path.join(root, 'screenshots/manifest.json'), 'utf8'));
assert.equal(captureManifest.theme, 'dark', 'Product evidence must use the default dark theme');
const captures = new Map(captureManifest.screens.map((screen) => [screen.file, screen]));
for (const screen of captures.values()) {
  const bytes = fs.readFileSync(path.join(root, 'screenshots', screen.file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), screen.sha256, `${screen.file}: capture manifest is stale`);
  assert(bytes.length < 500_000, `${screen.file}: product screenshot exceeds the image budget`);
}
const pages = files.filter((file) => file.endsWith('.html') && !['404.html', '_not-found.html'].includes(path.basename(file)));
const titles = new Set();
const descriptions = new Set();
const canonicalUrls = new Set();
let structuredBlocks = 0;
let internalLinks = 0;
const redirects = new Map(fs.readFileSync(path.join(root, '_redirects'), 'utf8').split('\n')
  .map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
  .map((line) => { const [from, to, status] = line.split(/\s+/); return [from, { to, status }]; }));
function resolves(urlPath) {
  const decoded = decodeURIComponent(urlPath);
  return redirects.has(decoded) || [decoded, `${decoded}.html`, path.join(decoded, 'index.html')].some((candidate) => {
    const absolute = path.join(root, candidate);
    return fs.existsSync(absolute) && fs.statSync(absolute).isFile();
  });
}
for (const file of pages) {
  const html = fs.readFileSync(file, 'utf8');
  const relative = path.relative(root, file).replaceAll(path.sep, '/');
  const route = relative === 'index.html' ? '/' : `/${relative.replace(/\.html$/, '')}`;
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  assert(title && !titles.has(title), `${route}: missing or duplicate title`);
  // Count visible characters, including the brand suffix, after HTML escaping.
  const lengthOf = (content) => Array.from(content.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[a-f0-9]+);/gi, '_')).length;
  assert(lengthOf(title) <= 60, `${route}: title exceeds the 60-character editorial target`);
  titles.add(title);
  let previousLevel = 0;
  for (const [, level] of html.matchAll(/<h([1-6])(?:\s|>)/g)) {
    assert(Number(level) <= previousLevel + 1, `${route}: heading skips from h${previousLevel} to h${level}`);
    previousLevel = Number(level);
  }
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, `${route}: expected one primary heading`);
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert(description && !descriptions.has(description), `${route}: missing or duplicate description`);
  assert(lengthOf(description) <= 160, route + ': description exceeds the 160-character editorial target');
  descriptions.add(description);
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  assert.equal(canonical, `https://outboundos.space${route === '/' ? '' : route}`, `${route}: incorrect canonical`);
  canonicalUrls.add(canonical);
  const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert(image && resolves(new URL(image, 'https://outboundos.space').pathname), `${route}: missing share image`);
  for (const match of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    const json = JSON.parse(match[1]);
    assert.equal(json['@context'], 'https://schema.org');
    structuredBlocks++;
  }
  for (const match of html.matchAll(/href="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
    assert(resolves(match[1]), `${route}: broken internal link ${match[1]}`);
    internalLinks++;
  }
  for (const match of html.matchAll(/<img\b([^>]+)>/g)) {
    assert(/\balt="[^"]*"/.test(match[1]), `${route}: image missing alt text`);
    const src = match[1].match(/\bsrc="(\/[^"?#]*)/)?.[1];
    if (src) assert(resolves(src), `${route}: missing image ${src}`);
    const capture = src?.startsWith('/screenshots/') ? captures.get(path.basename(src)) : undefined;
    if (capture) {
      assert.equal(Number(match[1].match(/\bwidth="(\d+)"/)?.[1]), capture.width, `${route}: incorrect capture width for ${src}`);
      assert.equal(Number(match[1].match(/\bheight="(\d+)"/)?.[1]), capture.height, `${route}: incorrect capture height for ${src}`);
    }
  }
  assert(!/aisensy|indiamart|engyne/i.test(html), `${route}: retired integration remains in rendered content`);
}
const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
const sitemapUrls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
assert.equal(sitemapUrls.length, canonicalUrls.size, 'Sitemap URL count must match canonical pages');
for (const url of sitemapUrls) {
  assert(!/https:\/\/outboundos\.space\/.+\/$/.test(url), `Non-canonical trailing slash in sitemap: ${url}`);
}
assert.deepEqual(new Set(sitemapUrls), canonicalUrls, 'Sitemap must match exact canonical pages');
const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
assert(robots.includes('Sitemap: https://outboundos.space/sitemap.xml'), 'robots.txt must declare sitemap.xml');
const notFoundHtml = fs.readFileSync(path.join(root, '404.html'), 'utf8');
assert(notFoundHtml.includes('noindex'), '404.html must remain noindex');
assert(!/<link rel="canonical"/i.test(notFoundHtml), '404.html must not emit a canonical link');
const installHtml = fs.readFileSync(path.join(root, 'docs/install.html'), 'utf8');
for (const match of installHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
  assert.notEqual(new URL(match[1], 'https://outboundos.space').hostname, 'render.com', 'docs/install must not load external Render badge image');
}
assert(installHtml.includes('href="https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fthatsarpit%2Foutbound-os"'), 'docs/install must keep Deploy to Render link');
assert.equal(files.filter((file) => /\/og\/.*\.png$/.test(file)).length, pages.length, 'Share-card count differs');
assert(!/aisensy|indiamart|engyne/i.test(sitemap), 'Retired routes remain in sitemap');
for (const route of ['/integrations/aisensy', '/alternatives/aisensy', '/integrations/indiamart', '/integrations/engyne-cloud']) {
  for (const from of [route, `${route}/`]) {
    const redirect = redirects.get(from);
    assert.equal(redirect?.status, '301', `${from}: must preserve old links permanently`);
    assert(!redirects.has(redirect.to) && resolves(redirect.to), `${from}: redirect must resolve without a chain`);
  }
}
console.log(JSON.stringify({ pages: pages.length, uniqueTitles: titles.size, uniqueDescriptions: descriptions.size, structuredBlocks, internalLinks, sitemapAndCards: 'matched', verifiedCaptures: captures.size, retiredRedirects: 8 }));
