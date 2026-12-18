import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const siteAnalyticsPath = path.resolve('website/public/site-analytics.js');
const navCssPath = path.resolve('website/app/styles/components/nav.css');
const source = fs.readFileSync(siteAnalyticsPath, 'utf8');

function createHarness({ initialConsent = null } = {}) {
  const storage = new Map(initialConsent === null ? [] : [['site-analytics-consent-v1', initialConsent]]);
  const appendedHead = [];
  const appendedBody = [];
  let activeElement = null;

  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const classSet = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      type: '',
      textContent: '',
      href: '',
      hidden: false,
      dataset: {},
      children,
      classList: {
        add: (...names) => names.forEach((n) => classSet.add(n)),
        contains: (n) => classSet.has(n),
      },
      set className(val) {
        classSet.clear();
        String(val).split(/\s+/).filter(Boolean).forEach((n) => classSet.add(n));
      },
      get className() {
        return [...classSet].join(' ');
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent: (event) => {
        for (const fn of listeners.get(event.type) || []) fn(event);
      },
      append: (...nodes) => children.push(...nodes),
      contains: (node) => node === el || children.some((c) => c.contains?.(node)),
      querySelector: (selector) => {
        if (selector === 'button') {
          const stack = [...children];
          while (stack.length) {
            const cur = stack.shift();
            if (cur.tagName === 'BUTTON') return cur;
            if (cur.children) stack.unshift(...cur.children);
          }
        }
        return null;
      },
      focus: () => {
        if (!el.hidden) activeElement = el;
      },
      click: () => {
        activeElement = el;
        el.dispatchEvent({ type: 'click' });
      },
    };
    return el;
  };

  const scriptEl = makeEl('script');
  scriptEl.dataset = {
    gaId: 'G-TEST1234',
    gaHosts: 'outboundos.space,www.outboundos.space',
    gaName: 'Outbound OS',
  };

  const windowListeners = new Map();
  const doc = {
    currentScript: scriptEl,
    referrer: '',
    cookie: '',
    get activeElement() { return activeElement; },
    createElement: (tag) => makeEl(tag),
    head: { append: (...nodes) => appendedHead.push(...nodes) },
    body: { append: (...nodes) => appendedBody.push(...nodes) },
  };
  const win = {
    location: { hostname: 'outboundos.space', origin: 'https://outboundos.space', pathname: '/' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    history: { pushState: () => {}, replaceState: () => {} },
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    document: doc,
  };
  win.window = win;

  vm.runInNewContext(source, {
    window: win,
    document: doc,
    location: win.location,
    localStorage: win.localStorage,
    history: win.history,
    URL,
    queueMicrotask,
  });

  const styleEl = appendedHead.find((el) => el.tagName === 'STYLE');
  const panel = appendedBody.find((el) => el.id === 'site-analytics-preferences');
  const settings = appendedBody.find((el) => el.classList.contains('site-privacy__settings'));
  const buttons = [];
  const collectButtons = (node) => {
    if (node.tagName === 'BUTTON') buttons.push(node);
    for (const child of node.children || []) collectButtons(child);
  };
  collectButtons(panel);

  return {
    win,
    doc,
    storage,
    appendedHead,
    styleEl,
    panel,
    settings,
    allowBtn: buttons.find((b) => b.textContent === 'Allow analytics'),
    declineBtn: buttons.find((b) => b.textContent === 'Decline'),
    getActiveElement: () => activeElement,
  };
}

test('initial consent hides settings pill while prompt is open and loads no GA script', () => {
  const h = createHarness();
  assert.equal(h.panel.hidden, false);
  assert.equal(h.settings.hidden, true);
  assert.equal(h.settings.getAttribute('aria-expanded'), 'true');
  assert.equal(h.win['ga-disable-G-TEST1234'], true);
  assert.equal(h.appendedHead.some((el) => el.tagName === 'SCRIPT'), false);
});

test('consent choices, Escape key, and focus restoration remain keyboard-accessible', () => {
  const h = createHarness();
  h.declineBtn.click();
  assert.equal(h.storage.get('site-analytics-consent-v1'), 'denied');
  assert.equal(h.panel.hidden, true);
  assert.equal(h.settings.hidden, false);
  assert.equal(h.settings.getAttribute('aria-expanded'), 'false');
  assert.equal(h.getActiveElement(), h.settings);
  assert.equal(h.appendedHead.some((el) => el.tagName === 'SCRIPT'), false);

  h.settings.click();
  assert.equal(h.panel.hidden, false);
  assert.equal(h.settings.hidden, true);
  assert.equal(h.settings.getAttribute('aria-expanded'), 'true');
  assert.equal(h.getActiveElement(), h.allowBtn);

  h.panel.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(h.panel.hidden, true);
  assert.equal(h.settings.hidden, false);
  assert.equal(h.getActiveElement(), h.settings);

  h.settings.click();
  h.allowBtn.click();
  assert.equal(h.storage.get('site-analytics-consent-v1'), 'granted');
  assert.equal(h.panel.hidden, true);
  assert.equal(h.settings.hidden, false);
  assert.equal(h.win['ga-disable-G-TEST1234'], false);
  assert.equal(
    h.appendedHead.some((el) => el.tagName === 'SCRIPT' && el.src.includes('googletagmanager.com/gtag/js')),
    true,
  );
});

test('stored consent preserves prompt-closed and pill-visible state on reload', () => {
  for (const choice of ['denied', 'granted']) {
    const h = createHarness({ initialConsent: choice });
    assert.equal(h.panel.hidden, true);
    assert.equal(h.settings.hidden, false);
    assert.equal(h.settings.getAttribute('aria-expanded'), 'false');
    assert.equal(h.win['ga-disable-G-TEST1234'], choice !== 'granted');
  }
});

test('consent UI layers below sticky header/mobile nav and anchors to bottom 16px', () => {
  const navCss = fs.readFileSync(navCssPath, 'utf8');
  const headerZ = Number(navCss.match(/\.header\s*\{[^}]*z-index:\s*(\d+)/s)?.[1]);
  assert.ok(headerZ > 40, `Expected .header z-index > 40, got ${headerZ}`);

  const h = createHarness();
  const css = h.styleEl.textContent;
  assert.match(css, /\.site-privacy\s*\{[^}]*bottom:calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*z-index:40;/);
  assert.match(css, /\.site-privacy__settings\s*\{[^}]*bottom:calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*z-index:40;/);
});
