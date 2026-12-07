import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runNode } from './helpers';

// These tests load the built package by its own name, so they need `yarn build` first (the CI order, and prepublishOnly).

test('exports exactly the public API', () => {
  const server = require('@kldzj/env') as Record<string, unknown>;
  const browser = require('@kldzj/env/public') as Record<string, unknown>;
  assert.deepEqual(Object.keys(server).sort(), ['EnvError', 'default', 'parseEnv']);
  assert.deepEqual(Object.keys(browser).sort(), ['EnvError', 'parsePublicEnv']);
  // v1's `export default parseEnv` keeps working
  assert.equal(server.default, server.parseEnv);
  assert.equal(typeof server.parseEnv, 'function');
  assert.equal(typeof browser.parsePublicEnv, 'function');
  assert.equal(server.EnvError, browser.EnvError, 'one EnvError class, so instanceof works across both entries');
});

test('ESM import works', async () => {
  // Node hands ESM the whole module.exports as the default import of a CommonJS package (as it did in v1), so the
  // v1 default export is one `.default` further in; named imports are the way to use the package from ESM.
  const r = await runNode(`
    const src = "import { parseEnv, EnvError } from '@kldzj/env';" +
      "import { parsePublicEnv, EnvError as PublicEnvError } from '@kldzj/env/public';" +
      "import parseEnvDefault from '@kldzj/env';" +
      "console.log(JSON.stringify([typeof parseEnv, typeof parsePublicEnv, EnvError === PublicEnvError, parseEnvDefault.default === parseEnv]));";
    require('node:child_process').execFileSync(process.execPath, ['--input-type=module', '-e', src], { stdio: 'inherit' });
  `);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout.trim(), '["function","function",true,true]');
});

test('deep imports are blocked', () => {
  for (const deep of ['@kldzj/env/dist/core', '@kldzj/env/dist/index.js', '@kldzj/env/src/core']) {
    assert.throws(() => require(deep), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, deep);
  }
});

test('loading has no side effects', async () => {
  const r = await runNode(`
    const listeners = () => process.eventNames().map((e) => String(e) + ':' + process.listenerCount(e)).sort();
    const state = () => ({ listeners: listeners(), resources: process.getActiveResourcesInfo().sort(), env: { ...process.env } });
    const before = state();
    const server = require('@kldzj/env');
    const afterServer = state();
    const browser = require('@kldzj/env/public');
    const afterBoth = state();
    console.log(JSON.stringify({ before, afterServer, afterBoth, keys: [Object.keys(server).length, Object.keys(browser).length] }));
  `);
  assert.equal(r.code, 0, r.stderr);
  const { before, afterServer, afterBoth } = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.deepEqual(afterServer, before, 'require("@kldzj/env") added no listeners, handles, timers or env changes');
  assert.deepEqual(afterBoth, before, 'require("@kldzj/env/public") added nothing either');
});

test('no runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as Record<string, unknown>;
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.peerDependencies, undefined);
});
