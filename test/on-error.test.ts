import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { parseEnv } from '../src/index';
import { EnvError } from '../src/errors';
import type { EnvDefinition } from '../src/types';
import { envError, inBrowser, runNode } from './helpers';

const entry = JSON.stringify(path.resolve(__dirname, '../src/index'));

/** Runs `parseEnv(<args>)` with onError: 'exit' in a child process, then prints `returned` if it returned. */
function exitRun(args: string): ReturnType<typeof runNode> {
  return runNode(`
    const { parseEnv } = require(${entry});
    parseEnv(${args});
    process.stdout.write('returned');
  `);
}

test("onError: 'exit' prints the problems once, without a stack, and exits with code 1", async () => {
  const run = await exitRun(`{ PORT: { type: 'port' }, KEY: { type: 'string', secret: true } }, { env: { PORT: '80a' }, onError: 'exit' }`);
  assert.deepEqual(run, {
    code: 1,
    signal: null,
    stdout: '',
    stderr: 'EnvError: 2 environment variables are invalid:\n  PORT  "80a" is not a port (1–65535)\n  KEY   is missing\n',
  });
});

test("onError: 'exit' prints what an uncaught throw prints before its stack", async () => {
  const args = `{ PORT: { type: 'port' }, KEY: { type: 'string', secret: true } }, { env: { PORT: '80a' } }`;
  const exited = await exitRun(args.replace(/ }$/, ", onError: 'exit' }"));
  const thrown = await exitRun(args);
  assert.equal(thrown.code, 1);
  // Node prints the error's stack: its first line is `EnvError: ` and the message, then the frames. It prints an
  // uncaught error through the C runtime, which ends lines with \r\n on Windows; exit mode writes \n everywhere.
  const uncaught = thrown.stderr.replace(/\r\n/g, '\n');
  assert.ok(uncaught.includes(`\n${exited.stderr}    at `), JSON.stringify({ uncaught, exited: exited.stderr }));
});

test("onError: 'exit' exits for a check's issue and for a definition error too", async () => {
  const checked = await exitRun(
    `{ A: { type: 'string', optional: true } }, { env: {}, onError: 'exit', checks: [(env) => !env.A && { name: 'A', message: 'is required here' }] }`,
  );
  assert.deepEqual(checked, { code: 1, signal: null, stdout: '', stderr: 'EnvError: 1 environment variable is invalid:\n  A  is required here\n' });
  const definition = await exitRun(`{ A: { type: 'enum', values: [] } }, { env: {}, onError: 'exit' }`);
  assert.equal(definition.code, 1);
  assert.equal(definition.stdout, '');
  assert.match(definition.stderr, /^EnvError: 1 environment variable definition is invalid:\n {2}A {2}enum needs a non-empty values array\n$/);
});

test("onError: 'exit' reads process.env and returns as usual when nothing is wrong", async () => {
  const run = await runNode(`
    process.env.PORT = '8080';
    const { parseEnv } = require(${entry});
    const env = parseEnv({ PORT: { type: 'port' } }, { onError: 'exit' });
    process.stdout.write(String(env.PORT));
  `);
  assert.deepEqual(run, { code: 0, signal: null, stdout: '8080', stderr: '' });
});

test("onError: 'exit' rethrows what is not an EnvError", () => {
  assert.throws(
    () => parseEnv({ A: { type: 'string' } }, { env: { A: 'a' }, onError: 'exit', checks: [() => Promise.resolve() as never] }),
    (err) => err instanceof TypeError && /checks\[0\] returned a promise/.test(err.message),
  );
  assert.throws(
    () => parseEnv({ A: { type: 'string' } }, { env: { A: 'a' }, onError: 'exit', checks: 'no' as never }),
    (err) => err instanceof TypeError && !(err instanceof EnvError),
  );
  const boom = new Error('boom');
  assert.throws(
    () =>
      parseEnv(
        { A: { type: 'string' } },
        {
          env: { A: 'a' },
          onError: 'exit',
          checks: [
            () => {
              throw boom;
            },
          ],
        },
      ),
    (err) => err === boom,
  );
});

test("with skip, onError: 'exit' does not exit: a definition error throws, and a read throws", () => {
  const err = envError(() => parseEnv({ A: { type: 'enum', values: [] } } as EnvDefinition, { skip: true, onError: 'exit' }));
  assert.match(err.message, /definition/);
  const env = parseEnv({ A: { type: 'string' } }, { skip: true, onError: 'exit' });
  envError(() => env.A);
});

/**
 * Runs `parseEnv(<args>)` with `process` replaced by `setup` (code that assigns `globalThis.process`, with the real one
 * as `real`), then prints, through the real process, `returned`, `EnvError: <message>` or `other: <error>`.
 */
function shimRun(setup: string, args: string): ReturnType<typeof runNode> {
  return runNode(`
    const real = process;
    const { parseEnv, EnvError } = require(${entry});
    let out;
    ${setup}
    try {
      parseEnv(${args});
      out = 'returned';
    } catch (e) {
      out = e instanceof EnvError ? 'EnvError: ' + e.message : 'other: ' + e;
    } finally {
      globalThis.process = real;
    }
    real.stdout.write(out);
  `);
}

const BAD_A = `{ A: { type: 'port' } }, { env: { A: 'x' }, onError: 'exit' }`;
const BAD_A_MESSAGE = 'EnvError: 1 environment variable is invalid:\n  A  "x" is not a port (1–65535)';

test("onError: 'exit' in Next.js's edge sandbox, whose process.exit throws and which has no process.stderr, throws the EnvError", async () => {
  // Next.js's createProcessPolyfill: each function of process throws when called, any other value is undefined
  const run = await shimRun(
    `
    const edge = { env: {} };
    for (const key of Object.keys(real)) {
      if (key === 'env') continue;
      Object.defineProperty(edge, key, {
        get: () => (typeof real[key] === 'function' ? () => { throw new Error('process.' + key + ' is not supported') } : undefined),
      });
    }
    globalThis.process = edge;
    `,
    BAD_A,
  );
  assert.deepEqual(run, { code: 0, signal: null, stdout: BAD_A_MESSAGE, stderr: '' });
});

test("onError: 'exit' where process.exit throws (a test runner's stub) prints the list and throws the EnvError", async () => {
  const run = await shimRun(`real.exit = () => { throw new Error('process.exit unexpectedly called with "1"') };`, BAD_A);
  assert.deepEqual(run, {
    code: 0,
    signal: null,
    stdout: BAD_A_MESSAGE,
    stderr: 'EnvError: 1 environment variable is invalid:\n  A  "x" is not a port (1–65535)\n',
  });
});

test("onError: 'exit' where process.exit returns (a mock) throws the EnvError instead of returning", async () => {
  const run = await shimRun(`real.exit = () => undefined;`, BAD_A);
  assert.equal(run.stdout, BAD_A_MESSAGE);
  assert.equal(run.code, 0);
});

test("onError: 'exit' where writing to stderr throws throws the EnvError, without exiting", async () => {
  const run = await shimRun(
    `Object.defineProperty(real, 'stderr', { value: { write() { throw new Error('EPIPE') } }, configurable: true });`,
    BAD_A,
  );
  assert.deepEqual(run, { code: 0, signal: null, stdout: BAD_A_MESSAGE, stderr: '' });
});

test("onError: 'throw', the default, throws", () => {
  for (const onError of ['throw', undefined] as const) {
    const err = envError(() => parseEnv({ A: { type: 'port' } }, { env: { A: 'x' }, onError }));
    assert.deepEqual(err.issues, [{ name: 'A', message: '"x" is not a port (1–65535)' }]);
  }
});

test('another onError is a TypeError', () => {
  assert.throws(
    () => parseEnv({ A: { type: 'string' } }, { env: { A: 'a' }, onError: 'log' as never }),
    (err) => err instanceof TypeError && err.message === "onError must be 'throw' or 'exit', not a string",
  );
});

test("in browser code, onError: 'exit' cannot exit: it throws", async () => {
  assert.deepEqual(await inBrowser(`parseEnv({ A: { type: 'port' } }, { env: { A: 'x' }, onError: 'exit' })`), {
    envError: true,
    message: '1 environment variable is invalid:\n  A  "x" is not a port (1–65535)',
    issues: [{ name: 'A', message: '"x" is not a port (1–65535)' }],
  });
  const browser = (await inBrowser(`parseEnv({ A: { type: 'port' } }, { onError: 'exit' })`)) as { envError: boolean; message: string };
  assert.equal(browser.envError, true);
  assert.match(browser.message, /browser/);
});
