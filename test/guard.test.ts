import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { BROWSER_MESSAGE } from '../src/errors';
import { parseEnv } from '../src/index';
import { hasWindow, isRealBrowser } from '../src/runtime';
import { inBrowser } from './helpers';

test('isRealBrowser', () => {
  assert.equal(isRealBrowser({ window: {}, document: {} }), true);
  assert.equal(isRealBrowser({ window: {}, document: {}, process: { versions: { node: '24.0.0' } } }), false);
  assert.equal(isRealBrowser({}), false);
  // Next.js's browser shim for process has no versions.node
  assert.equal(isRealBrowser({ window: {}, document: {}, process: { versions: {} } }), true);
  assert.equal(isRealBrowser({ window: {}, document: {}, process: {} }), true);
  // a web worker or a Node-like runtime without a DOM
  assert.equal(isRealBrowser({ window: {} }), false);
  assert.equal(isRealBrowser({ document: {} }), false);
  // this process
  assert.equal(isRealBrowser(), false);
});

test('hasWindow', () => {
  assert.equal(hasWindow({ window: {} }), true);
  assert.equal(hasWindow({ window: undefined }), false);
  assert.equal(hasWindow({}), false);
  assert.equal(hasWindow(), false);
});

test('parseEnv works under a jsdom-like global', (t) => {
  const g = globalThis as Record<string, unknown>;
  assert.equal(g.window, undefined);
  assert.equal(g.document, undefined);
  g.window = {};
  g.document = {};
  t.after(() => {
    delete g.window;
    delete g.document;
  });
  assert.equal(hasWindow(), true);
  assert.equal(isRealBrowser(), false);
  assert.deepEqual(parseEnv({ A: { type: 'string', optional: true } }), { A: undefined });
});

test('parseEnv throws in a real browser', async () => {
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'string', optional: true } })`), {
    envError: true,
    message: BROWSER_MESSAGE,
    issues: [],
  });
  // before anything else, a broken definition included: in a browser the import is the real problem
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'nope' } })`), {
    envError: true,
    message: BROWSER_MESSAGE,
    issues: [],
  });
});

test('skipped when options.env is passed', async () => {
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'string', optional: true } }, { env: { A: 'x' } })`), {
    result: { A: 'x' },
  });
});
