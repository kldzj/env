import { describe, test, afterEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import * as z from 'zod';
import { parsePublicEnv, EnvError as PublicEnvError } from '../src/public';
import { EnvError, parseEnv } from '../src/index';
import { envError, runNode } from './helpers';

const MISMATCH = 'is given a different value than process.env.NAME — check that the line reads [process.env.NAME, …]';

/** Sets process.env keys for one test; afterEach puts them back. */
const saved = new Map<string, string | undefined>();
function setEnv(name: string, value: string | undefined): void {
  if (!saved.has(name)) saved.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  saved.clear();
  delete (globalThis as { window?: unknown }).window;
});

describe('parsePublicEnv', () => {
  test('a conditional optional flag works the same on the server and in public definitions', () => {
    function definition(optional: boolean) {
      const port = { type: 'port', ...(optional ? { optional: true } : {}) } as const;
      return { PORT: port, FALLBACK: { ...port, default: 8080 } };
    }
    const expected = { PORT: undefined, FALLBACK: 8080 };
    assert.deepEqual(parseEnv(definition(true), { env: {} }), expected);
    assert.deepEqual(parsePublicEnv(definition(true), { env: {} }), expected);
    assert.throws(() => parseEnv(definition(false), { env: {} }), EnvError);
    assert.throws(() => parsePublicEnv(definition(false), { env: {} }), EnvError);
  });

  test('reads a tuple value with a built-in type and with zod', () => {
    const env = parsePublicEnv({
      SITE: ['https://x.dev', { type: 'url' }],
      PORT: ['8080', z.coerce.number()],
      FLAG: [undefined, { type: 'boolean', default: false }],
    });
    assert.deepEqual({ ...env }, { SITE: 'https://x.dev', PORT: 8080, FLAG: false });
    assert.ok(Object.isFrozen(env));
  });

  test('reads a plain definition from options.env, mixed with tuples', () => {
    const env = parsePublicEnv(
      { A: { type: 'integer' }, B: ['x', { type: 'string' }], C: z.string() },
      { env: { A: '3', C: 'c' } },
    );
    assert.deepEqual({ ...env }, { A: 3, B: 'x', C: 'c' });
  });

  test('options.env is read for own keys only', () => {
    const err = envError(() => parsePublicEnv({ toString: { type: 'string' } }, { env: {} }));
    assert.deepEqual(err.issues, [{ name: 'toString', message: 'is missing' }]);
  });

  test('a plain definition without options.env is a definition error (and a type error)', () => {
    // @ts-expect-error pass its value: [process.env.A, …]
    const err = envError(() => parsePublicEnv({ A: { type: 'string' }, B: ['b', { type: 'string' }] }));
    assert.match(err.message, /environment variable definition/);
    assert.deepEqual(err.issues, [{ name: 'A', message: 'pass its value: [process.env.A, …], or pass options.env' }]);
  });

  test('reports every problem at once', () => {
    const err = envError(() => parsePublicEnv({ A: [undefined, { type: 'string' }], B: ['x', { type: 'integer' }] }));
    assert.deepEqual(err.issues.map((i) => i.name), ['A', 'B']);
  });

  test('secret is a definition error, in a tuple and in a plain definition', () => {
    const err = envError(() =>
      parsePublicEnv(
        { A: ['a', { type: 'string', secret: true }], B: { type: 'string', secret: true }, C: ['c', { schema: z.string(), secret: true }] } as never,
        { env: { B: 'b' } },
      ),
    );
    assert.match(err.message, /environment variable definition/);
    assert.deepEqual(err.issues, [
      { name: 'A', message: 'public variables cannot be secret' },
      { name: 'B', message: 'public variables cannot be secret' },
      { name: 'C', message: 'public variables cannot be secret' },
    ]);
  });

  test('a tuple must be exactly [value, definition]', () => {
    const err = envError(() =>
      parsePublicEnv({ A: ['a'], B: ['b', { type: 'string' }, 'extra'], C: [] } as never),
    );
    assert.match(err.message, /environment variable definition/);
    assert.deepEqual(err.issues, [
      { name: 'A', message: 'must be [value, definition]' },
      { name: 'B', message: 'must be [value, definition]' },
      { name: 'C', message: 'must be [value, definition]' },
    ]);
  });

  test('default, optional, type or parser next to schema is a definition issue, in a tuple and a plain definition', () => {
    const err = envError(() =>
      parsePublicEnv(
        {
          A: ['3', { schema: z.coerce.number(), default: 3000 }],
          B: { schema: z.string(), optional: true },
          C: ['c', { schema: z.string(), type: 'string' }],
          D: { schema: z.string(), parser: (value: string) => value },
        } as never,
        { env: { B: 'b', D: 'd' } },
      ),
    );
    assert.match(err.message, /environment variable definition/);
    assert.deepEqual(err.issues, [
      { name: 'A', message: 'has a default next to its schema: put the default in the schema' },
      { name: 'B', message: 'has optional next to its schema: make the schema optional' },
      { name: 'C', message: 'has a type and a schema: use one of them' },
      { name: 'D', message: 'has a parser and a schema: use one of them' },
    ]);
  });

  test('a bad definition inside a tuple is a definition issue', () => {
    const err = envError(() => parsePublicEnv({ A: ['a', 'nope'] } as never));
    assert.match(err.message, /environment variable definition/);
    assert.equal(err.issues[0]?.name, 'A');
  });

  test('has no browser guard', () => {
    (globalThis as { window?: unknown }).window = {};
    assert.equal(parsePublicEnv({ A: ['a', { type: 'string' }] }).A, 'a');
  });

  test('EnvError is the same class as the server entry\'s', () => {
    assert.equal(PublicEnvError, EnvError);
  });
});

describe('mismatch check', () => {
  const def = () => parsePublicEnv({ NAME: ['from-line', { type: 'string' }] });

  test('differing values (development) is an issue', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', 'from-process');
    const err = envError(def);
    assert.deepEqual(err.issues, [{ name: 'NAME', message: MISMATCH }]);
    assert.ok(!err.message.includes('from-line') && !err.message.includes('from-process'));
  });

  test('NODE_ENV unset counts as development', () => {
    setEnv('NODE_ENV', undefined);
    setEnv('NAME', 'from-process');
    assert.equal(envError(def).issues[0]?.message, MISMATCH);
  });

  test('equal values pass', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', 'from-line');
    assert.equal(def().NAME, 'from-line');
  });

  test('production skips the check', () => {
    setEnv('NODE_ENV', 'production');
    setEnv('NAME', 'from-process');
    assert.equal(def().NAME, 'from-line');
  });

  test('an unset process value is no issue', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', undefined);
    assert.equal(def().NAME, 'from-line');
  });

  test('an unset tuple value uses the default when process.env has no value either', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', undefined);
    assert.equal(parsePublicEnv({ NAME: [undefined, { type: 'string', default: 'd' }] }).NAME, 'd');
    assert.equal(parsePublicEnv({ NAME: ['', { type: 'string', default: 'd' }] }).NAME, 'd');
  });

  test('an empty process value is unset: no issue', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', '');
    assert.equal(def().NAME, 'from-line');
    assert.equal(parsePublicEnv({ NAME: [undefined, { type: 'string', optional: true }] }).NAME, undefined);
  });

  test('a window global skips the check', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', 'from-process');
    (globalThis as { window?: unknown }).window = {};
    assert.equal(def().NAME, 'from-line');
  });

  test('plain definitions are never checked', () => {
    setEnv('NODE_ENV', 'development');
    setEnv('NAME', 'from-process');
    assert.equal(parsePublicEnv({ NAME: { type: 'string' } }, { env: { NAME: 'other' } }).NAME, 'other');
  });

  describe('a tuple left unset while process.env has the variable', () => {
    const UNSET =
      'is unset, but process.env.NEXT_PUBLIC_SITE_URL is set — check that the line reads [process.env.NEXT_PUBLIC_SITE_URL, …]';
    const NAME = 'NEXT_PUBLIC_SITE_URL';
    const optional = { type: 'url', optional: true } as const;
    const check = (err: EnvError) => {
      assert.deepEqual(err.issues, [{ name: NAME, message: UNSET }]);
      assert.ok(!err.message.includes('https://a.example'));
      assert.ok(!err.issues[0]?.message.includes('https://a.example'));
    };

    test('is reported for undefined', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      check(envError(() => parsePublicEnv({ [NAME]: [undefined, optional] })));
    });

    test('is reported for an empty string', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      check(envError(() => parsePublicEnv({ [NAME]: ['', optional] })));
    });

    test('is reported for a required variable, instead of "is missing"', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      check(envError(() => parsePublicEnv({ [NAME]: [undefined, { type: 'url' }] })));
    });

    test('is not reported in production', () => {
      setEnv('NODE_ENV', 'production');
      setEnv(NAME, 'https://a.example');
      assert.equal(parsePublicEnv({ [NAME]: [undefined, optional] })[NAME], undefined);
    });

    test('is not reported with a window global', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      (globalThis as { window?: unknown }).window = {};
      assert.equal(parsePublicEnv({ [NAME]: [undefined, optional] })[NAME], undefined);
    });

    test('is not reported when process.env has an empty value', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, '');
      assert.equal(parsePublicEnv({ [NAME]: [undefined, optional] })[NAME], undefined);
    });

    test('is not reported for a plain definition read from options.env', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      assert.equal(parsePublicEnv({ [NAME]: optional }, { env: {} })[NAME], undefined);
    });

    test('is not reported when the tuple has the same value', () => {
      setEnv('NODE_ENV', 'development');
      setEnv(NAME, 'https://a.example');
      assert.equal(parsePublicEnv({ [NAME]: ['https://a.example', optional] })[NAME], 'https://a.example');
    });
  });

  test('only an own process.env key counts', () => {
    setEnv('NODE_ENV', 'development');
    // toString is inherited by process.env's prototype, never an env variable
    assert.equal(parsePublicEnv({ toString: ['x', { type: 'string' }] }).toString, 'x');
  });
});

describe('module', () => {
  test('public entry does not import the server entry', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'public.js'), 'utf8');
    assert.ok(!/require\(["']\.\/index(\.js)?["']\)/.test(source), 'public.js requires ./index');
  });

  test('works without process', async () => {
    const path = JSON.stringify(join(__dirname, '..', 'src', 'public'));
    const { code, stdout, stderr } = await runNode(`
      delete globalThis.process;
      if (globalThis.process !== undefined) throw new Error('process still exists');
      const { parsePublicEnv } = require(${path});
      const env = parsePublicEnv({ A: ['1', { type: 'integer' }], B: ['x', { type: 'string' }] });
      console.log(JSON.stringify(env));
    `);
    assert.equal(stderr, '');
    assert.equal(code, 0);
    assert.equal(stdout.trim(), '{"A":1,"B":"x"}');
  });
});
