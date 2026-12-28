import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const installPage = fs.readFileSync(path.resolve('website/app/docs/install/page.tsx'), 'utf8');
const notFoundPage = fs.readFileSync(path.resolve('website/app/not-found.tsx'), 'utf8');
const sitemapSource = fs.readFileSync(path.resolve('website/app/sitemap.ts'), 'utf8');

test('install page uses first-party Render link without external CSP-blocked image', () => {
  assert.doesNotMatch(installPage, /deploy-to-render-button\.svg/);
  for (const match of installPage.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
    assert.notEqual(new URL(match[1], 'https://outboundos.space').hostname, 'render.com');
  }
  assert.match(installPage, /className="btn btn--secondary"/);
  assert.match(installPage, /href="https:\/\/render\.com\/deploy\?repo=https%3A%2F%2Fgithub\.com%2Fthatsarpit%2Foutbound-os"/);
  assert.match(installPage, /href=\{`\$\{site\.appUrl\}\/login`\}/);
  assert.match(installPage, /href="\/managed-hosting"/);
});

test('not-found page clears inherited homepage canonical', () => {
  assert.match(notFoundPage, /alternates:\s*\{\s*canonical:\s*null\s*\}/);
  assert.match(notFoundPage, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/);
});

test('sitemap uses canonical URLs and omits synthetic contentUpdated fallback', () => {
  assert.doesNotMatch(sitemapSource, /contentUpdated/);
  assert.match(sitemapSource, /replace\(\/\\\/\+\$\/,\s*''\)/);
  assert.match(sitemapSource, /gitLastModified/);
});

const outDir = path.resolve('website/out');
if (fs.existsSync(path.join(outDir, 'sitemap.xml'))) {
  test('built export validates sitemap, robots, 404 canonical, and install page', () => {
    const sitemap = fs.readFileSync(path.join(outDir, 'sitemap.xml'), 'utf8');
    const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
    assert.equal(urls.length, 39);
    assert.ok(urls.includes('https://outboundos.space/whatsapp-automation'));
    for (const url of urls) {
      assert.doesNotMatch(url, /^https:\/\/outboundos\.space\/.+\/$/);
    }
    const lastmods = [...sitemap.matchAll(/<lastmod>(.*?)<\/lastmod>/g)].map((m) => m[1]);
    assert.ok(new Set(lastmods).size > 1, 'Expected per-page truthful lastmod dates rather than one static date');

    const robots = fs.readFileSync(path.join(outDir, 'robots.txt'), 'utf8');
    assert.match(robots, /Sitemap:\s*https:\/\/outboundos\.space\/sitemap\.xml/);

    const notFoundHtml = fs.readFileSync(path.join(outDir, '404.html'), 'utf8');
    assert.match(notFoundHtml, /noindex/);
    assert.doesNotMatch(notFoundHtml, /<link rel="canonical"/i);

    const installHtml = fs.readFileSync(path.join(outDir, 'docs/install.html'), 'utf8');
    for (const match of installHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
      assert.notEqual(new URL(match[1], 'https://outboundos.space').hostname, 'render.com');
    }
    assert.match(installHtml, /href="https:\/\/render\.com\/deploy\?repo=https%3A%2F%2Fgithub\.com%2Fthatsarpit%2Foutbound-os"/);
  });
}
