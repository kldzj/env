import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import * as z from 'zod';
import { BROWSER_MESSAGE } from '../src/errors';
import { EnvError, parseEnv, type EnvCheck, type EnvDefinition, type ParsedEnv } from '../src/index';
import { parsePublicEnv } from '../src/public';
import { assertHidden, envError, inBrowser } from './helpers';

const HIDDEN = 'is invalid (value hidden)';

// The reported scenario: a live server needs its site address and a mail provider.
const definition = {
  NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
  PORT: { type: 'port', default: 3000 },
  SITE_URL: { type: 'url', optional: true },
  MAIL_PROVIDER: { type: 'enum', values: ['postmark', 'ses'], optional: true },
} as const satisfies EnvDefinition;
type Env = ParsedEnv<typeof definition>;

const needsSiteUrl: EnvCheck<Env> = (env) =>
  env.NODE_ENV === 'production' && !env.SITE_URL ? { name: 'SITE_URL', message: 'is required in production' } : undefined;
const needsMail: EnvCheck<Env> = (env) =>
  env.NODE_ENV === 'production' && !env.MAIL_PROVIDER && { name: 'MAIL_PROVIDER', message: 'is required in production' };
const checks = [needsSiteUrl, needsMail];

/** Calls `fn`, which must throw a TypeError, and returns its message. */
function typeErrorMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof TypeError && !(err instanceof EnvError), `expected a TypeError, got ${String(err)}`);
    return err.message;
  }
  assert.fail('expected a TypeError, nothing was thrown');
}

/** Collects what reaches process 'unhandledRejection' while `fn` runs and for two turns of the event loop after. */
async function unhandledRejections(fn: () => void): Promise<unknown[]> {
  const seen: unknown[] = [];
  const onRejection = (reason: unknown): void => void seen.push(reason);
  process.on('unhandledRejection', onRejection);
  try {
    fn();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  return seen;
}

describe('checks', () => {
  test('when every check passes, the result is the one without checks', () => {
    const source = { NODE_ENV: 'production', SITE_URL: 'https://example.com', MAIL_PROVIDER: 'ses' };
    const env = parseEnv(definition, { env: source, checks });
    assert.deepEqual(env, parseEnv(definition, { env: source }));
    assert.deepEqual(env, { NODE_ENV: 'production', PORT: 3000, SITE_URL: 'https://example.com', MAIL_PROVIDER: 'ses' });
    assert.deepEqual(Object.keys(env), ['NODE_ENV', 'PORT', 'SITE_URL', 'MAIL_PROVIDER']);
    assert.ok(Object.isFrozen(env));
    // outside production the rules do not apply
    assert.deepEqual(parseEnv(definition, { env: {}, checks }), {
      NODE_ENV: 'development',
      PORT: 3000,
      SITE_URL: undefined,
      MAIL_PROVIDER: undefined,
    });
    // an empty list is the same as none
    assert.deepEqual(parseEnv(definition, { env: source, checks: [] }), env);
  });

  test("a check's issue is reported in an EnvError", () => {
    const err = envError(() => parseEnv(definition, { env: { NODE_ENV: 'production', MAIL_PROVIDER: 'ses' }, checks }));
    assert.deepEqual(err.issues, [{ name: 'SITE_URL', message: 'is required in production' }]);
    assert.equal(err.message, '1 environment variable is invalid:\n  SITE_URL  is required in production');
    assert.equal(err.name, 'EnvError');
  });

  test('a check can return several issues', () => {
    const err = envError(() =>
      parseEnv(definition, {
        env: { NODE_ENV: 'production' },
        checks: [
          (env) =>
            env.NODE_ENV === 'production'
              ? [
                  { name: 'SITE_URL', message: 'is required in production' },
                  { name: 'MAIL_PROVIDER', message: 'is required in production' },
                ]
              : [],
        ],
      }),
    );
    assert.deepEqual(err.issues, [
      { name: 'SITE_URL', message: 'is required in production' },
      { name: 'MAIL_PROVIDER', message: 'is required in production' },
    ]);
  });

  test('false, null, undefined, no return and an empty array mean no problem', () => {
    const env = parseEnv(definition, {
      env: {},
      checks: [() => false, () => null, () => undefined, () => {}, () => []],
    });
    assert.deepEqual(env, parseEnv(definition, { env: {} }));
  });

  test('a bad port and a rule across variables arrive in one EnvError', () => {
    const err = envError(() => parseEnv(definition, { env: { NODE_ENV: 'production', PORT: '80a' }, checks }));
    assert.deepEqual(err.issues, [
      { name: 'PORT', message: '"80a" is not a port (1–65535)' },
      { name: 'SITE_URL', message: 'is required in production' },
      { name: 'MAIL_PROVIDER', message: 'is required in production' },
    ]);
    assert.equal(
      err.message,
      [
        '3 environment variables are invalid:',
        '  PORT           "80a" is not a port (1–65535)',
        '  SITE_URL       is required in production',
        '  MAIL_PROVIDER  is required in production',
      ].join('\n'),
    );
  });

  test('a check that reads an invalid variable is skipped, and the other checks still run', () => {
    const ran: string[] = [];
    const err = envError(() =>
      parseEnv(definition, {
        env: { NODE_ENV: 'production', PORT: '80a', MAIL_PROVIDER: 'ses' },
        checks: [
          (env) => {
            ran.push('port');
            return env.PORT < 1024 && { name: 'PORT', message: 'is a privileged port' };
          },
          (env) => {
            ran.push('site');
            return needsSiteUrl(env);
          },
          (env) => {
            ran.push('mail');
            return needsMail(env);
          },
        ],
      }),
    );
    assert.deepEqual(ran, ['port', 'site', 'mail'], 'every check ran');
    // PORT's own problem is reported once; the check that read it adds nothing
    assert.deepEqual(err.issues, [
      { name: 'PORT', message: '"80a" is not a port (1–65535)' },
      { name: 'SITE_URL', message: 'is required in production' },
    ]);
  });

  test('a check that catches the read of an invalid variable still adds nothing', () => {
    const err = envError(() =>
      parseEnv(definition, {
        env: { PORT: '80a' },
        checks: [
          (env) => {
            try {
              return env.PORT < 1024 ? { name: 'PORT', message: 'is a privileged port' } : undefined;
            } catch {
              return { name: 'PORT', message: 'could not be checked' };
            }
          },
          (env) => {
            try {
              void env.PORT;
            } catch (cause) {
              throw new Error('the port check failed', { cause });
            }
          },
        ],
      }),
    );
    assert.deepEqual(err.issues, [{ name: 'PORT', message: '"80a" is not a port (1–65535)' }]);
  });

  test('a check whose result reads an invalid variable when it is copied adds nothing, and nothing escapes', () => {
    const ran: string[] = [];
    const err = envError(() =>
      parseEnv(definition, {
        env: { PORT: '80a' },
        checks: [
          // a lazy message, alone or in an array
          (env) => ({
            name: 'PORT',
            get message() {
              return `is ${env.PORT}`;
            },
          }),
          (env) => [
            { name: 'NODE_ENV', message: 'is fine' },
            {
              get name() {
                return env.PORT === 80 ? 'PORT' : 'NODE_ENV';
              },
              message: 'is wrong',
            },
          ],
          // a `then` getter, read to tell a promise apart, on the result or on an item
          (env) => ({
            name: 'PORT',
            message: 'is wrong',
            get then() {
              return env.PORT;
            },
          }),
          (env) => [
            {
              name: 'PORT',
              message: 'is wrong',
              get then() {
                return env.PORT;
              },
            },
          ],
          // an array item that is itself a getter
          (env) =>
            Object.defineProperty([{ name: 'NODE_ENV', message: 'is fine' }], 1, {
              get: () => ({ name: 'PORT', message: `is ${env.PORT}` }),
              enumerable: true,
            }),
          () => {
            ran.push('last');
            return { name: 'SITE_URL', message: 'is checked after' };
          },
        ],
      }),
    );
    assert.deepEqual(ran, ['last']);
    assert.deepEqual(err.issues, [
      { name: 'PORT', message: '"80a" is not a port (1–65535)' },
      { name: 'SITE_URL', message: 'is checked after' },
    ]);
    // a check that throws again what an earlier read threw adds nothing either
    let kept: unknown;
    const again = envError(() =>
      parseEnv(definition, {
        env: { PORT: '80a' },
        checks: [
          (env) => {
            try {
              void env.PORT;
            } catch (read) {
              kept = read;
            }
          },
          () => {
            throw kept;
          },
        ],
      }),
    );
    assert.deepEqual(again.issues, [{ name: 'PORT', message: '"80a" is not a port (1–65535)' }]);
    // but a view kept from an earlier call is not this call's: reading it fails loudly instead of passing the rule
    let cached: Env | undefined;
    const privileged: EnvCheck<Env> = (env) => {
      cached ??= env;
      return cached.PORT < 1024 && { name: 'PORT', message: 'is a privileged port' };
    };
    const first = envError(() => parseEnv(definition, { env: { PORT: '80a' }, checks: [privileged] }));
    assert.deepEqual(first.issues, [{ name: 'PORT', message: '"80a" is not a port (1–65535)' }]);
    assert.throws(
      () => parseEnv(definition, { env: { PORT: '80' }, checks: [privileged] }),
      (err) =>
        err instanceof Error &&
        !(err instanceof EnvError) &&
        err.message ===
          'PORT was invalid in the parseEnv or parsePublicEnv call that gave this env to a check. ' +
            'A check must read only the env it is given, and only while it runs.',
    );
    // a getter that throws its own error, without reading an invalid variable, lets it through as the check would
    const boom = new Error('boom');
    assert.throws(
      () =>
        parseEnv(definition, {
          env: { PORT: '80a' },
          checks: [
            () => ({
              name: 'PORT',
              get message(): string {
                throw boom;
              },
            }),
          ],
        }),
      (err) => err === boom,
    );
  });

  test('a malformed result is a TypeError even when the check read an invalid variable', () => {
    const readPort = (env: Env): void => {
      try {
        void env.PORT;
      } catch {
        // the check goes on without PORT
      }
    };
    const cases: Array<[check: (env: Env) => unknown, says: string]> = [
      [
        (env) => {
          readPort(env);
          return 'PORT is wrong';
        },
        'a string',
      ],
      [
        (env) => {
          readPort(env);
          return { name: 'PORT', message: 80 };
        },
        'an issue without a string message',
      ],
      // the read happens while the result is copied, and the getter goes on
      [
        (env) => ({
          name: 'PORT',
          get message() {
            readPort(env);
            return 80;
          },
        }),
        'an issue without a string message',
      ],
      [
        (env) => {
          readPort(env);
          return new Error('PORT is wrong');
        },
        'an Error',
      ],
    ];
    for (const [check, says] of cases) {
      assert.equal(
        typeErrorMessage(() => parseEnv(definition, { env: { PORT: '80a' }, checks: [check as never] })),
        `checks[0] returned ${says}; a check must return { name, message } (name: a variable of the definition, message: a string), an array of them, or undefined, null or false`,
      );
    }
  });

  test('issues come in order: the variables in definition order, then the checks in check order', () => {
    const err = envError(() =>
      parseEnv(
        { A: { type: 'string' }, B: { type: 'port' }, C: { type: 'string' }, D: { type: 'integer' } },
        {
          env: { A: 'a', B: 'x', C: 'c', D: 'y' },
          checks: [
            () => [
              { name: 'D', message: 'first check, first issue' },
              { name: 'A', message: 'first check, second issue' },
            ],
            () => undefined,
            () => ({ name: 'C', message: 'third check' }),
          ],
        },
      ),
    );
    assert.deepEqual(
      err.issues.map((issue) => `${issue.name}: ${issue.message}`),
      [
        'B: "x" is not a port (1–65535)',
        'D: "y" is not an integer',
        'D: first check, first issue',
        'A: first check, second issue',
        'C: third check',
      ],
    );
  });

  test('the header counts each variable once, however many issues it has', () => {
    const err = envError(() =>
      parseEnv(definition, {
        env: { NODE_ENV: 'production', SITE_URL: 'https://example.com', PORT: '0' },
        checks: [needsMail, () => ({ name: 'MAIL_PROVIDER', message: 'needs a sender address too' })],
      }),
    );
    assert.equal(
      err.message,
      [
        '2 environment variables are invalid:',
        '  PORT           "0" is not a port (1–65535)',
        '  MAIL_PROVIDER  is required in production',
        '  MAIL_PROVIDER  needs a sender address too',
      ].join('\n'),
    );
    assert.equal(err.issues.length, 3);
  });

  test("an issue's name must be a variable of the definition: another is a TypeError that names the check", () => {
    const says = (returned: unknown): string =>
      typeErrorMessage(() => parseEnv(definition, { env: {}, checks: [() => undefined, () => returned as never] }));
    const rule = '; a check must return { name, message } (name: a variable of the definition, message: a string), an array of them, or undefined, null or false';
    assert.equal(
      says({ name: 'SITE_ULR', message: 'is required' }),
      `checks[1] returned an issue named "SITE_ULR", which is not a variable of the definition${rule}`,
    );
    assert.equal(
      says([{ name: 'PORT', message: 'is privileged' }, { name: 'production config', message: 'is incomplete' }]),
      `checks[1] returned an array whose item 1 is an issue named "production config", which is not a variable of the definition${rule}`,
    );
    // a key of every object is not a variable, and a long or multi-line name is cut and escaped
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      assert.match(says({ name, message: 'is wrong' }), new RegExp(`^checks\\[1\\] returned an issue named "${name}", which`));
    }
    assert.match(says({ name: `line\none${'x'.repeat(60)}`, message: 'is wrong' }), /returned an issue named "line\\nonex{32}…", which/);
    // parsePublicEnv too
    assert.equal(
      typeErrorMessage(() =>
        parsePublicEnv(
          { VITE_MODE: { type: 'string', optional: true } },
          // @ts-expect-error the types reject a name that is not a variable too
          { env: {}, checks: [() => ({ name: 'MODE', message: 'is unset' })] },
        ),
      ),
      `checks[0] returned an issue named "MODE", which is not a variable of the definition${rule}`,
    );
  });

  test("a secret in a name that is not a variable does not show in the TypeError", () => {
    const message = typeErrorMessage(() =>
      parseEnv(
        { API_KEY: { type: 'string', secret: true }, CONFIG: { type: 'json', secret: true } },
        {
          env: { API_KEY: 'sk_live_51HxQ9', CONFIG: '{"token":"tok-0123456789"}' },
          // @ts-expect-error the types reject a name that is not a variable too
          checks: [(env) => ({ name: `KEY_${env.API_KEY}_${(env.CONFIG as { token: string }).token}`, message: 'is wrong' })],
        },
      ),
    );
    assert.match(message, /^checks\[0\] returned an issue named "KEY_\*\*\*_\*\*\*", which is not a variable/);
    assert.ok(!message.includes('sk_live_51HxQ9') && !message.includes('tok-0123456789'), message);
  });

  test("an issue's name is a variable's, so it is shown as given, even when a secret's value is the same text", () => {
    const err = envError(() =>
      parseEnv(
        { PORT: { type: 'port', default: 3000 }, ALIAS: { type: 'string', secret: true } },
        { env: { ALIAS: 'PORT' }, checks: [() => ({ name: 'PORT', message: 'is the alias PORT' })] },
      ),
    );
    // the message is masked, the name is not
    assert.deepEqual(err.issues, [{ name: 'PORT', message: 'is the alias ***' }]);
    assert.equal(err.message, '1 environment variable is invalid:\n  PORT  is the alias ***');
  });

  test("a line break in a check's name or message keeps each issue on its own line", () => {
    const err = envError(() =>
      parseEnv({ 'A\nB': { type: 'string', optional: true } }, { env: {}, checks: [() => ({ name: 'A\nB', message: 'line\none' })] }),
    );
    assert.deepEqual(err.issues, [{ name: 'A\nB', message: 'line\none' }]);
    assert.equal(err.message, '1 environment variable is invalid:\n  A B  line one');
  });

  test('checks see defaults, and optional variables as undefined', () => {
    let seen: Env | undefined;
    parseEnv(definition, { env: {}, checks: [(env) => void (seen = env)] });
    assert.ok(seen);
    assert.equal(seen.NODE_ENV, 'development');
    assert.equal(seen.PORT, 3000);
    assert.equal(seen.SITE_URL, undefined);
    assert.ok(Object.hasOwn(seen, 'SITE_URL'), 'an optional variable without a value is there, as undefined');
  });

  test('a check gets a frozen view with the keys of the result, not the result itself', () => {
    const views: Env[] = [];
    const env = parseEnv(definition, { env: { PORT: '8080' }, checks: [(view) => void views.push(view), (view) => void views.push(view)] });
    const [view, again] = views;
    assert.ok(view);
    assert.equal(again, view, 'every check gets the same view');
    assert.notEqual(view, env);
    assert.ok(Object.isFrozen(view));
    assert.deepEqual(Object.keys(view), Object.keys(env));
    assert.deepEqual({ ...view }, { ...env });
    assert.throws(() => {
      (view as { PORT: number }).PORT = 1;
    }, TypeError);
    assert.equal(env.PORT, 8080);
  });

  test('an invalid variable is a key of the view, so listing the keys works', () => {
    let keys: string[] = [];
    let has = false;
    envError(() =>
      parseEnv(definition, {
        env: { PORT: '80a' },
        checks: [
          (env) => {
            keys = Object.keys(env);
            has = 'PORT' in env;
          },
        ],
      }),
    );
    assert.deepEqual(keys, ['NODE_ENV', 'PORT', 'SITE_URL', 'MAIL_PROVIDER']);
    assert.equal(has, true);
  });

  test('a variable named __proto__ is an own key of the view', () => {
    let proto: unknown;
    parseEnv(JSON.parse('{"__proto__":{"type":"string"},"A":{"type":"string"}}') as { A: { type: 'string' } }, {
      env: JSON.parse('{"__proto__":"x","A":"a"}') as Record<string, string>,
      checks: [(env) => void (proto = Object.getOwnPropertyDescriptor(env, '__proto__')?.value)],
    });
    assert.equal(proto, 'x');
  });

  test('skip: true runs no checks', () => {
    let ran = 0;
    const env = parseEnv(definition, {
      env: { PORT: '80a' },
      skip: true,
      checks: [
        () => {
          ran++;
        },
      ],
    });
    assert.equal(ran, 0);
    assert.deepEqual(Object.keys(env), ['NODE_ENV', 'PORT', 'SITE_URL', 'MAIL_PROVIDER']);
  });

  test('invalid definitions are reported first, and no check runs', () => {
    let ran = 0;
    const err = envError(() =>
      parseEnv({ A: { type: 'nope' } } as never, {
        env: {},
        checks: [
          () => {
            ran++;
          },
        ],
      }),
    );
    assert.equal(ran, 0);
    assert.ok(err.message.startsWith('1 environment variable definition is invalid:'), err.message);
  });

  test('in a browser, the browser error comes first, and no check runs', async () => {
    const out = await inBrowser(
      "parseEnv({ A: { type: 'string', default: 'a' } }, { checks: [() => { throw new Error('a check ran'); }] })",
    );
    assert.deepEqual(out, { envError: true, message: BROWSER_MESSAGE, issues: [] });
  });

  test("a check that returns a promise is a TypeError that names the check, and its rejection is not left unhandled", async () => {
    let message = '';
    const seen = await unhandledRejections(() => {
      message = typeErrorMessage(() =>
        parseEnv(definition, {
          env: {},
          checks: [() => undefined, (async () => Promise.reject(new Error('rejected'))) as never],
        }),
      );
    });
    assert.equal(message, 'checks[1] returned a promise; only synchronous checks are supported');
    assert.deepEqual(seen, []);
    // also a bare thenable, an async check that reads an invalid variable, and a promise inside an array
    const thenable = { then: () => undefined };
    assert.match(typeErrorMessage(() => parseEnv(definition, { env: {}, checks: [() => thenable as never] })), /^checks\[0\] returned a promise/);
    const more = await unhandledRejections(() => {
      assert.match(
        typeErrorMessage(() =>
          parseEnv(definition, {
            env: { PORT: '80a' },
            checks: [(async (env: Env) => env.PORT) as never],
          }),
        ),
        /^checks\[0\] returned a promise/,
      );
      assert.match(
        typeErrorMessage(() =>
          parseEnv(definition, { env: {}, checks: [() => [Promise.reject(new Error('rejected'))] as never] }),
        ),
        /^checks\[0\] returned /,
      );
    });
    assert.deepEqual(more, []);
  });

  test("a malformed result is a TypeError that names the check", () => {
    const issue = { name: 'PORT', message: 'is wrong' };
    const cases: Array<[returned: unknown, says: string]> = [
      ['SITE_URL is required', 'a string'],
      ['', 'a string'],
      [0, 'a number'],
      [true, 'true'],
      [1n, 'a bigint'],
      [Symbol('x'), 'a symbol'],
      [() => issue, 'a function'],
      [{}, 'an issue without a string name'],
      [{ message: 'is wrong' }, 'an issue without a string name'],
      [{ name: 1, message: 'is wrong' }, 'an issue without a string name'],
      [{ name: '', message: 'is wrong' }, 'an issue named "", which is not a variable of the definition'],
      [{ name: 'SITE_ULR', message: 'is wrong' }, 'an issue named "SITE_ULR", which is not a variable of the definition'],
      [{ name: 'PORT' }, 'an issue without a string message'],
      [{ name: 'PORT', message: 1 }, 'an issue without a string message'],
      [[issue, 'oops'], 'an array whose item 1 is a string'],
      [[undefined], 'an array whose item 0 is undefined'],
      [[false], 'an array whose item 0 is false'],
      [[null], 'an array whose item 0 is null'],
      [[[issue]], 'an array whose item 0 is an array'],
      [[issue, { name: 'SITE_URL' }], 'an array whose item 1 is an issue without a string message'],
      // an Error has a name and a message, but returning one is a mistake for throwing it
      [new Error('SITE_URL is required'), 'an Error'],
      [new TypeError('SITE_URL is required'), 'an Error'],
      [runInNewContext("new Error('from another realm')"), 'an Error'],
      [[issue, new RangeError('out of range')], 'an array whose item 1 is an Error'],
    ];
    for (const [returned, says] of cases) {
      const message = typeErrorMessage(() =>
        parseEnv(definition, { env: {}, checks: [() => undefined, () => undefined, () => returned as never] }),
      );
      assert.equal(
        message,
        `checks[2] returned ${says}; a check must return { name, message } (name: a variable of the definition, message: a string), an array of them, or undefined, null or false`,
      );
    }
  });

  test('a TypeError for a malformed result does not quote the value', () => {
    const message = typeErrorMessage(() =>
      parseEnv({ KEY: { type: 'string', secret: true } }, { env: { KEY: 'hunter2-secret' }, checks: [(env) => env.KEY as never] }),
    );
    assert.ok(!message.includes('hunter2-secret'), message);
  });

  test('a check that throws its own error lets it through unchanged', () => {
    const boom = new Error('boom');
    assert.throws(
      () => parseEnv(definition, { env: {}, checks: [() => undefined, () => { throw boom; }] }),
      (err) => err === boom,
    );
    // also when some variables are invalid, as long as the check did not read one of them
    assert.throws(
      () => parseEnv(definition, { env: { PORT: '80a' }, checks: [() => { throw boom; }] }),
      (err) => err === boom,
    );
    // and whatever it throws, Error or not
    assert.throws(
      () => parseEnv(definition, { env: {}, checks: [() => { throw 'a string'; }] }),
      (err) => err === 'a string',
    );
  });

  test('checks must be an array of functions', () => {
    assert.equal(
      typeErrorMessage(() => parseEnv(definition, { env: {}, checks: 'nope' as never })),
      'checks must be an array of functions, not a string',
    );
    assert.equal(
      typeErrorMessage(() => parseEnv(definition, { env: {}, checks: [() => undefined, {} as never] })),
      'checks[1] is not a function',
    );
    // a hole is not a function either
    assert.equal(typeErrorMessage(() => parseEnv(definition, { env: {}, checks: [, () => undefined] as never })), 'checks[0] is not a function');
    // a mistake in the list is reported before any variable is read, and also with skip, like a definition's
    assert.equal(
      typeErrorMessage(() => parseEnv(definition, { env: {}, skip: true, checks: [{}] as never })),
      'checks[0] is not a function',
    );
    // null and undefined mean no checks, as for env
    assert.deepEqual(parseEnv(definition, { env: {}, checks: null as never }), parseEnv(definition, { env: {} }));
  });

  test("a secret's value never appears in a check's issue", () => {
    const source = {
      API_KEY: 'sk_live_51HxQ"quoted\\path',
      DATABASE_URL: 'postgres://app:hunter2pass@db.internal:5432/app',
      TOKEN: '  tok_9f8e7d6c5b  ',
      SHOUT: 'whisper-value',
      BAD_PORT: 'hunter2-not-a-port',
      SITE_URL: 'https://example.com',
    };
    const err = envError(() =>
      parseEnv(
        {
          API_KEY: { type: 'string', secret: true },
          DATABASE_URL: { type: 'url', secret: true },
          TOKEN: { schema: z.string().trim(), secret: true },
          SHOUT: { parser: (value) => value.toUpperCase(), secret: true },
          BAD_PORT: { type: 'port', secret: true },
          FALLBACK: { type: 'string', secret: true, default: 'fallback-secret-1' },
          SITE_URL: { type: 'url' },
        },
        {
          env: source,
          checks: [
            (env) => ({ name: 'API_KEY', message: `is ${env.API_KEY} and ${JSON.stringify(env.API_KEY)}` }),
            (env) => ({ name: 'DATABASE_URL', message: `password ${new URL(env.DATABASE_URL).password} in ${env.DATABASE_URL}` }),
            (env) => [
              { name: 'TOKEN', message: `parsed ${env.TOKEN}, given ${source.TOKEN}` },
              { name: 'SHOUT', message: `${env.SHOUT} ${source.SHOUT}` },
            ],
            // a variable that failed is not in the view, but a check can still read its source
            () => ({ name: 'BAD_PORT', message: `read directly: ${source.BAD_PORT}` }),
            (env) => ({ name: 'FALLBACK', message: `defaults to ${env.FALLBACK}` }),
            (env) => ({ name: 'SITE_URL', message: `is ${env.SITE_URL}` }),
          ],
        },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'BAD_PORT', message: HIDDEN },
      { name: 'API_KEY', message: 'is *** and "***"' },
      { name: 'DATABASE_URL', message: 'password *** in ***' },
      { name: 'TOKEN', message: 'parsed ***, given ***' },
      { name: 'SHOUT', message: '*** ***' },
      { name: 'BAD_PORT', message: 'read directly: ***' },
      { name: 'FALLBACK', message: 'defaults to ***' },
      // not a secret: shown as given
      { name: 'SITE_URL', message: 'is https://example.com' },
    ]);
    const hidden = [
      ...Object.entries(source)
        .filter(([name]) => name !== 'SITE_URL')
        .map(([, value]) => value),
      JSON.stringify(source.API_KEY).slice(1, -1),
      'hunter2pass',
      'tok_9f8e7d6c5b',
      'WHISPER-VALUE',
      'fallback-secret-1',
    ];
    for (const value of hidden) assertHidden(err, value);
  });

  test("the strings and numbers inside a secret's parsed value never appear in a check's issue", () => {
    const err = envError(() =>
      parseEnv(
        {
          CONFIG: { type: 'json', secret: true },
          NESTED: { type: 'json', secret: true },
          // a schema's object: its token is part of the value as given, never all of it
          CREDENTIALS: {
            schema: z.string().transform((value) => ({ id: value.split(':')[0], token: value.split(':')[1] })),
            secret: true,
          },
          PIN: { type: 'integer', secret: true },
          BIG: { parser: (value) => BigInt(value), secret: true },
          FALLBACK: { type: 'json', secret: true, default: { key: 'default-secret-key', pin: 314159 } },
          FALLBACK_NUMBER: { type: 'integer', secret: true, default: 271828 },
          CYCLE: {
            parser: (value) => {
              const self: { token: string; self?: unknown } = { token: `${value}-cyclic` };
              self.self = self;
              return self;
            },
            secret: true,
          },
        },
        {
          env: {
            CONFIG: '{"token":"s3cr3t-value"}',
            NESTED: '{"a":[{"b":"deep-secret-1"}],"n":{"m":{"k":["x",{"z":"deeper-secret-2","pin":987654}]}}}',
            CREDENTIALS: 'client-7:tok_from_schema',
            PIN: '0042424',
            BIG: '0x1F4A2B',
            CYCLE: 'loop-secret',
          },
          checks: [
            (env) => ({ name: 'CONFIG', message: `token ${(env.CONFIG as { token: string }).token}` }),
            (env) => {
              const nested = env.NESTED as { a: [{ b: string }]; n: { m: { k: [string, { z: string; pin: number }] } } };
              return { name: 'NESTED', message: `${nested.a[0].b} ${nested.n.m.k[1].z} ${nested.n.m.k[1].pin}` };
            },
            (env) => ({ name: 'CREDENTIALS', message: `token ${env.CREDENTIALS.token}` }),
            (env) => ({ name: 'PIN', message: `is ${env.PIN}` }),
            (env) => ({ name: 'BIG', message: `is ${env.BIG}` }),
            (env) => {
              const fallback = env.FALLBACK as { key: string; pin: number };
              return { name: 'FALLBACK', message: `${fallback.key} on ${fallback.pin}, ${env.FALLBACK_NUMBER}` };
            },
            (env) => ({ name: 'CYCLE', message: (env.CYCLE as { token: string }).token }),
          ],
        },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'CONFIG', message: 'token ***' },
      { name: 'NESTED', message: '*** *** ***' },
      { name: 'CREDENTIALS', message: 'token ***' },
      { name: 'PIN', message: 'is ***' },
      { name: 'BIG', message: 'is ***' },
      { name: 'FALLBACK', message: '*** on ***, ***' },
      { name: 'CYCLE', message: '***' },
    ]);
    for (const value of [
      's3cr3t-value',
      'deep-secret-1',
      'deeper-secret-2',
      '987654',
      'tok_from_schema',
      '42424',
      '2050603',
      'default-secret-key',
      '314159',
      '271828',
      'loop-secret-cyclic',
    ]) {
      assertHidden(err, value);
    }
  });

  test("short pieces of a secret's parsed value stay readable, and a deep one is found without overflowing the stack", () => {
    const deep = `${'['.repeat(200_000)}"bottom-secret"${']'.repeat(200_000)}`;
    const err = envError(() =>
      parseEnv(
        {
          CONFIG: { type: 'json', secret: true },
          SMALL: { type: 'integer', secret: true },
          DEEP: { type: 'json', secret: true },
        },
        {
          env: { CONFIG: '{"zone":"eu","on":true,"tries":3,"token":"s3cr3t-value"}', SMALL: '07', DEEP: deep },
          checks: [
            (env) => {
              const config = env.CONFIG as { zone: string; on: boolean; tries: number };
              return { name: 'CONFIG', message: `zone ${config.zone}, on ${config.on}, ${config.tries} tries` };
            },
            () => ({ name: 'DEEP', message: 'bottom-secret' }),
          ],
        },
      ),
    );
    // inside the parsed value, keys and values under 6 characters, and booleans, are words in a message, not masked
    assert.deepEqual(err.issues, [
      { name: 'CONFIG', message: 'zone eu, on true, 3 tries' },
      { name: 'DEEP', message: '***' },
    ]);
  });

  test("a secret's parsed number is masked at any length, as given, as parsed and as its default", () => {
    const err = envError(() =>
      parseEnv(
        {
          SMALL: { type: 'integer', secret: true },
          SPACED: { type: 'integer', secret: true },
          ANSWER: { type: 'integer', secret: true, default: 42 },
        },
        {
          env: { SMALL: '07', SPACED: ' 5 ' },
          checks: [
            (env) => ({ name: 'SMALL', message: `is ${env.SMALL} (given as 07)` }),
            (env) => ({ name: 'SPACED', message: `is ${env.SPACED}` }),
            (env) => ({ name: 'ANSWER', message: `is ${env.ANSWER}` }),
          ],
        },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'SMALL', message: 'is *** (given as ***)' },
      { name: 'SPACED', message: 'is ***' },
      { name: 'ANSWER', message: 'is ***' },
    ]);
    // so a one-digit secret masks that digit wherever it occurs: the safe direction
    const garbled = envError(() =>
      parseEnv({ PIN: { type: 'integer', secret: true } }, { env: { PIN: '1' }, checks: [() => ({ name: 'PIN', message: 'needs 10 tries' })] }),
    );
    assert.deepEqual(garbled.issues, [{ name: 'PIN', message: 'needs ***0 tries' }]);
  });

  test("a key inside a secret's parsed value is masked when it looks like a token: a digit, or 20 characters or more", () => {
    const err = envError(() =>
      parseEnv(
        { API_KEYS: { type: 'json', secret: true }, ROWS: { type: 'json', secret: true } },
        {
          env: {
            API_KEYS: JSON.stringify({
              sk_live_abcdef123456: 'acme',
              team: { tok_test_987654: 'ops' },
              list: [{ rk_live_555555: 1 }],
              '0b5e4b1a-6a0f-4c1e-9d55-2f8f0f4d3e21': 'ci',
              deployment_access_secret: 'cd',
              production: 'web',
              // a field name with a digit counts as a token too: the safe direction
              s3_bucket: 'assets',
              oauth2: 'sso',
              // the cost of the rule: a key that reads like a word is shown, however secret it is
              acmesecretkey: 'api',
              // and one under 6 characters, digit or not
              key_1: 'old',
            }),
            // an array's indices are not keys of the secret: item 100000 is not masked
            ROWS: `[${Array(100_001).fill(0).join(',')}]`,
          },
          checks: [
            (env) => {
              const keys = env.API_KEYS as { team: Record<string, string>; list: [Record<string, number>] };
              return [...Object.keys(keys), ...Object.keys(keys.team), ...Object.keys(keys.list[0])].map((key) => ({
                name: 'API_KEYS',
                message: `key ${key} has no role`,
              }));
            },
            (env) => ({ name: 'ROWS', message: `item 100000 of ${(env.ROWS as number[]).length} is zero` }),
          ],
        },
      ),
    );
    assert.deepEqual(
      err.issues.map((issue) => issue.message),
      [
        'key *** has no role',
        'key team has no role',
        'key list has no role',
        'key *** has no role',
        'key *** has no role',
        'key production has no role',
        'key *** has no role',
        'key *** has no role',
        'key acmesecretkey has no role',
        'key key_1 has no role',
        'key *** has no role',
        'key *** has no role',
        'item 100000 of 100001 is zero',
      ],
    );
    for (const key of [
      'sk_live_abcdef123456',
      'tok_test_987654',
      'rk_live_555555',
      '0b5e4b1a-6a0f-4c1e-9d55-2f8f0f4d3e21',
      'deployment_access_secret',
    ]) {
      assertHidden(err, key);
    }
  });

  test("a key inside a secret's parsed value that reads like a word stays readable in a check's message", () => {
    const credentials = {
      type: 'service_account',
      project_id: 'acme-prod-123456',
      private_key_id: '0123456789abcdef0123456789abcdef01234567',
      private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n',
      client_email: 'deployer@acme-prod-123456.iam.gserviceaccount.com',
      client_id: '123456789012345678901',
      auth_uri: 'https://accounts.google.com/o/oauth2/auth',
      token_uri: 'https://oauth2.googleapis.com/token',
      auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
      client_x509_cert_url: 'https://www.googleapis.com/robot/v1/metadata/x509/deployer',
      universe_domain: 'googleapis.com',
    };
    const err = envError(() =>
      parseEnv(
        {
          NODE_ENV: { type: 'enum', values: ['development', 'production'], default: 'development' },
          SITE_URL: { type: 'url', optional: true },
          SMTP_FROM: { type: 'string', optional: true },
          // keyed by environment, as a deploy might hold one key per environment
          DEPLOY_KEYS: { type: 'json', secret: true },
          GOOGLE_CREDENTIALS: { type: 'json', secret: true },
          SMTP: { type: 'json', secret: true },
        },
        {
          env: {
            NODE_ENV: 'production',
            DEPLOY_KEYS: '{"production":"pk_live_0123456789","development":"pk_test_0123456789"}',
            GOOGLE_CREDENTIALS: JSON.stringify(credentials),
            SMTP: '{"enabled":true,"host":"smtp.example.com","password":"hunter2-smtp"}',
          },
          checks: [
            // the README's rule
            (env) =>
              env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' },
            (env) => {
              const { client_email } = env.GOOGLE_CREDENTIALS as typeof credentials;
              return { name: 'GOOGLE_CREDENTIALS', message: `client_email ${client_email} must be in project acme-staging` };
            },
            (env) =>
              (env.SMTP as { enabled: boolean }).enabled &&
              !env.SMTP_FROM && { name: 'SMTP_FROM', message: 'is required when SMTP is enabled' },
          ],
        },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'SITE_URL', message: 'is required in production' },
      { name: 'GOOGLE_CREDENTIALS', message: 'client_email *** must be in project acme-staging' },
      { name: 'SMTP_FROM', message: 'is required when SMTP is enabled' },
    ]);
    assertHidden(err, credentials.client_email);
  });

  test("a secret's parsed value whose proxy traps throw cannot break parseEnv, and what was read is still masked", () => {
    const trap = (): never => {
      throw new Error('trap');
    };
    const proxied = {
      // the whole value: its keys cannot be listed
      HOSTILE: { parser: () => new Proxy({ token: 'proxied-secret' }, { ownKeys: trap }), secret: true },
      NESTED: {
        parser: () => {
          const { proxy: revoked, revoke } = Proxy.revocable({}, {});
          revoke();
          return { visible: 'kept-secret-1', revoked, inner: new Proxy({}, { ownKeys: trap }), after: 'kept-secret-2' };
        },
        secret: true,
      },
      // a trap that always throws for one key: the other keys are still read
      ONE_KEY: {
        parser: () =>
          new Proxy(
            { a: 'secret-value-aaa', b: 'secret-value-bbb', c: 'secret-value-ccc' },
            {
              getOwnPropertyDescriptor(target, key) {
                if (key === 'b') throw new Error('trap');
                return Reflect.getOwnPropertyDescriptor(target, key);
              },
            },
          ),
        secret: true,
      },
    } as const;
    const source = { HOSTILE: 'hostile-raw-value', NESTED: 'nested-raw-value', ONE_KEY: 'one-key-raw-value' };
    // a passing check: parseEnv returns as it does without checks
    const env = parseEnv(proxied, { env: source, checks: [() => undefined] });
    assert.equal(env.NESTED.visible, 'kept-secret-1');
    // a failing one: the values as given, and the texts read before a trap threw, are masked
    const err = envError(() =>
      parseEnv(proxied, {
        env: source,
        checks: [
          (env) => ({ name: 'HOSTILE', message: `hostile-raw-value kept-secret-1 kept-secret-2 ${env.ONE_KEY.a}` }),
          (env) => ({ name: 'ONE_KEY', message: `${env.ONE_KEY.c} one-key-raw-value` }),
        ],
      }),
    );
    assert.deepEqual(err.issues, [
      { name: 'HOSTILE', message: '*** *** *** ***' },
      { name: 'ONE_KEY', message: '*** ***' },
    ]);
  });

  test("a check that changes a secret's parsed value cannot reveal what it held", () => {
    type Config = { token?: string; tokens: string[] };
    const changes: Array<(config: Config) => void> = [
      (config) => {
        delete config.token;
      },
      (config) => {
        config.token = 'replaced';
      },
      (config) => {
        config.tokens.length = 0;
      },
    ];
    for (const change of changes) {
      let saved = '';
      const err = envError(() =>
        parseEnv(
          { CFG: { type: 'json', secret: true } },
          {
            env: { CFG: '{"token":"s3cr3t-value","tokens":["listed-secret"]}' },
            checks: [
              (env) => {
                const config = env.CFG as Config;
                saved = `${config.token} ${config.tokens[0]}`;
                change(config);
              },
              () => ({ name: 'CFG', message: `held ${saved}` }),
            ],
          },
        ),
      );
      assert.deepEqual(err.issues, [{ name: 'CFG', message: 'held *** ***' }]);
      assertHidden(err, 's3cr3t-value');
      assertHidden(err, 'listed-secret');
    }
  });

  test('a secret that a check splits across lines is masked on the line the message shows too', () => {
    const err = envError(() =>
      parseEnv(
        { PASSPHRASE: { type: 'string', secret: true }, SITE_URL: { type: 'url', optional: true } },
        {
          env: { PASSPHRASE: 'correct horse' },
          checks: [
            () => ({ name: 'PASSPHRASE', message: 'first line\ncorrect\r\n  horse\nlast line' }),
            () => [
              { name: 'SITE_URL', message: 'correct\nhorse' },
              { name: 'SITE_URL', message: 'kept\nas given' },
            ],
          ],
        },
      ),
    );
    // a message whose line would show a secret is kept as that line, masked; the others as given
    assert.deepEqual(err.issues, [
      { name: 'PASSPHRASE', message: 'first line *** last line' },
      { name: 'SITE_URL', message: '***' },
      { name: 'SITE_URL', message: 'kept\nas given' },
    ]);
    assertHidden(err, 'correct horse');
    assert.match(err.message, /\n {2}PASSPHRASE {2}first line \*\*\* last line\n/);
  });

  test('a secret that overlaps another is hidden as a whole', () => {
    const err = envError(() =>
      parseEnv(
        { A: { type: 'string', secret: true }, B: { type: 'string', secret: true } },
        { env: { A: 'abcdef12', B: 'ef12ghij' }, checks: [() => ({ name: 'A', message: 'joined: abcdef12ghij.' })] },
      ),
    );
    assert.deepEqual(err.issues, [{ name: 'A', message: 'joined: ***.' }]);
  });
});

describe('parsePublicEnv checks', () => {
  const publicDefinition = {
    NEXT_PUBLIC_SITE_URL: ['http://localhost:3000', { type: 'url' }],
    NEXT_PUBLIC_PAYMENTS: ['test', { type: 'enum', values: ['live', 'test'] }],
  } as const;
  const testPaymentsOnlyLocally: EnvCheck<{ readonly NEXT_PUBLIC_SITE_URL: string; readonly NEXT_PUBLIC_PAYMENTS: string }> = (
    env,
  ) =>
    env.NEXT_PUBLIC_PAYMENTS === 'test' &&
    new URL(env.NEXT_PUBLIC_SITE_URL).hostname !== 'localhost' && {
      name: 'NEXT_PUBLIC_PAYMENTS',
      message: 'test runs only on localhost',
    };

  test('a passing check returns the normal result', () => {
    const env = parsePublicEnv(publicDefinition, { checks: [testPaymentsOnlyLocally] });
    assert.deepEqual(env, parsePublicEnv(publicDefinition));
    assert.ok(Object.isFrozen(env));
  });

  test("a check's issue joins the variables' issues, and a check that reads an invalid variable is skipped", () => {
    const err = envError(() =>
      parsePublicEnv(
        {
          NEXT_PUBLIC_SITE_URL: ['https://example.com', { type: 'url' }],
          NEXT_PUBLIC_PAYMENTS: ['test', { type: 'enum', values: ['live', 'test'] }],
          NEXT_PUBLIC_WORKERS: ['many', { type: 'integer' }],
        },
        {
          checks: [testPaymentsOnlyLocally, (env) => env.NEXT_PUBLIC_WORKERS > 8 && { name: 'NEXT_PUBLIC_WORKERS', message: 'is too many' }],
        },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'NEXT_PUBLIC_WORKERS', message: '"many" is not an integer' },
      { name: 'NEXT_PUBLIC_PAYMENTS', message: 'test runs only on localhost' },
    ]);
    assert.ok(err instanceof EnvError);
  });

  test('plain definitions read from options.env are checked too', () => {
    const err = envError(() =>
      parsePublicEnv(
        { VITE_MODE: { type: 'enum', values: ['live', 'test'] }, VITE_API_URL: { type: 'url', optional: true } },
        {
          env: { VITE_MODE: 'live' },
          checks: [(env) => env.VITE_MODE === 'live' && !env.VITE_API_URL && { name: 'VITE_API_URL', message: 'is required when live' }],
        },
      ),
    );
    assert.deepEqual(err.issues, [{ name: 'VITE_API_URL', message: 'is required when live' }]);
  });

  test('a public check that returns a promise is a TypeError too', () => {
    assert.equal(
      typeErrorMessage(() => parsePublicEnv(publicDefinition, { checks: [() => Promise.resolve(undefined) as never] })),
      'checks[0] returned a promise; only synchronous checks are supported',
    );
  });
});
