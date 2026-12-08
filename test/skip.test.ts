import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { inspect } from 'node:util';
import { BROWSER_MESSAGE, EnvError } from '../src/errors';
import { parseEnv } from '../src/index';
import { envError, inBrowser, runNode } from './helpers';

/** The issue text of every read under `skip`, pinned: what follows the variable's name. */
const SKIPPED =
  'was read, but environment checking was skipped (parseEnv() ran with skip: true). Run with the variables and without skip, or read it later, inside a request handler or function.';

const definition = {
  DATABASE_URL: { type: 'url', secret: true },
  PORT: { type: 'port', default: 3000 },
  LOG_LEVEL: { type: 'enum', values: ['debug', 'info'], optional: true },
} as const;
const NAMES = ['DATABASE_URL', 'PORT', 'LOG_LEVEL'] as const;

/** An env source whose every proxy trap throws, so any read of it (a key, a descriptor, `in`, …) fails the test. */
function untouchable(): { readonly [name: string]: string | undefined } {
  const handler = new Proxy(
    {},
    {
      get: (_target, trap) => () => {
        throw new Error(`the environment was read (${String(trap)})`);
      },
    },
  );
  return new Proxy({}, handler);
}

test('skip never reads the environment', () => {
  // control: without skip, the same source is read and throws
  assert.throws(() => parseEnv(definition, { env: untouchable() }), /the environment was read/);
  const env = parseEnv(definition, { env: untouchable(), skip: true });
  assert.deepEqual(Object.keys(env), NAMES);
});

test('skip does not read process.env either', async () => {
  const entry = path.resolve(__dirname, '../src/index');
  const code = `
    const { writeSync } = require('node:fs');
    const { parseEnv } = require(${JSON.stringify(entry)});
    Object.defineProperty(process, 'env', { get() { throw new Error('process.env was read'); } });
    let out;
    try {
      out = { keys: Object.keys(parseEnv({ A: { type: 'string' }, B: { type: 'port', default: 1 } }, { skip: true })) };
    } catch (e) {
      out = { error: String(e) };
    }
    try {
      parseEnv({ A: { type: 'string' } });
    } catch (e) {
      out.control = String(e);
    }
    writeSync(1, JSON.stringify(out));
  `;
  const { code: exit, signal, stdout, stderr } = await runNode(code);
  assert.deepEqual({ exit, signal, stderr }, { exit: 0, signal: null, stderr: '' });
  // control: without skip, parseEnv reads process.env, and the trap fires
  assert.deepEqual(JSON.parse(stdout), { keys: ['A', 'B'], control: 'Error: process.env was read' });
});

test('skip still reports definition problems', () => {
  const err = envError(() => parseEnv({ A: { type: 'nope' }, B: { type: 'string' } } as never, { env: untouchable(), skip: true }));
  assert.equal(err.message, '1 environment variable definition is invalid:\n  A  unknown type "nope"');
  assert.deepEqual(err.issues, [{ name: 'A', message: 'unknown type "nope"' }]);
});

test('reading a skipped value throws an EnvError naming the variable', () => {
  const env = parseEnv(definition, { env: untouchable(), skip: true });
  const err = envError(() => env.DATABASE_URL);
  assert.equal(
    err.message,
    'DATABASE_URL was read, but environment checking was skipped (parseEnv() ran with skip: true). Run with the variables and without skip, or read it later, inside a request handler or function.',
  );
  assert.deepEqual(err.issues, [{ name: 'DATABASE_URL', message: SKIPPED }]);
  assert.equal(err.name, 'EnvError');
  assert.ok(err instanceof Error);
  assert.ok(Object.isFrozen(err.issues) && Object.isFrozen(err.issues[0]));
  // the stack starts with the message, so a build log shows it in full
  assert.ok(String(err.stack).startsWith(`EnvError: ${err.message}\n`), String(err.stack));
  // every variable, also one with a default or an optional one: no value was read, so there is none to return
  for (const name of NAMES) {
    const each = envError(() => env[name]);
    assert.deepEqual(each.issues, [{ name, message: SKIPPED }]);
    assert.equal(each.message, `${name} ${SKIPPED}`);
  }
  // the same error on every read
  assert.equal(envError(() => env.PORT).message, envError(() => env.PORT).message);
});

test('a skipped result survives await, inspect and key listing', async () => {
  const env = parseEnv(definition, { env: untouchable(), skip: true });
  const loose = env as unknown as Record<PropertyKey, unknown>;
  assert.equal(await Promise.resolve(env), env);
  assert.equal(await (async () => env)(), env);
  assert.equal(inspect(env), '{ DATABASE_URL: [Getter], PORT: [Getter], LOG_LEVEL: [Getter] }');
  assert.equal(String(env), '[object Object]');
  assert.deepEqual(Object.keys(env), NAMES);
  assert.ok('DATABASE_URL' in env && 'PORT' in env && 'LOG_LEVEL' in env);
  assert.ok(!('OTHER' in env));
  assert.equal(loose[Symbol.iterator], undefined);
  assert.equal(loose[Symbol.toPrimitive], undefined);
  assert.equal(loose.then, undefined);
  assert.equal(loose.OTHER, undefined);
  assert.ok(Object.isFrozen(env));
  assert.equal(Object.getPrototypeOf(env), Object.prototype);
  // what reads the values throws the skip error for the first variable
  for (const read of [() => ({ ...env }), () => JSON.stringify(env), () => Object.values(env), () => Object.entries(env)]) {
    assert.deepEqual(envError(read).issues, [{ name: 'DATABASE_URL', message: SKIPPED }]);
  }
});

test('a skipped variable named __proto__ is an own key, read like the others', () => {
  const env = parseEnv(JSON.parse('{"__proto__":{"type":"string"},"A":{"type":"string"}}') as { A: { type: 'string' } }, {
    skip: true,
  });
  assert.deepEqual(Object.keys(env), ['__proto__', 'A']);
  assert.equal(Object.getPrototypeOf(env), Object.prototype);
  assert.deepEqual(envError(() => (env as Record<string, unknown>)['__proto__']).issues, [{ name: '__proto__', message: SKIPPED }]);
});

test('skip with an empty definition returns an empty frozen object', () => {
  const env = parseEnv({}, { env: untouchable(), skip: true });
  assert.deepEqual(Object.keys(env), []);
  assert.ok(Object.isFrozen(env));
});

test('skip in a browser still throws the browser error', async () => {
  const browser = { envError: true, message: BROWSER_MESSAGE, issues: [] };
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'string' } }, { skip: true })`), browser);
  // first, as without skip: a broken definition included
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'nope' } }, { skip: true })`), browser);
});

test('skip: false behaves as without it', () => {
  const source = { DATABASE_URL: 'postgres://db.internal/app', PORT: '8080' };
  const expected = { DATABASE_URL: 'postgres://db.internal/app', PORT: 8080, LOG_LEVEL: undefined };
  for (const skip of [false, undefined]) {
    const env = parseEnv(definition, { env: source, skip });
    assert.deepEqual(env, expected);
    assert.ok(Object.isFrozen(env));
    const err = envError(() => parseEnv(definition, { env: { PORT: '80a' }, skip }));
    assert.deepEqual(err.issues, [
      { name: 'DATABASE_URL', message: 'is missing' },
      { name: 'PORT', message: '"80a" is not a port (1–65535)' },
    ]);
    assert.ok(err instanceof EnvError);
  }
});
