import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as z from 'zod';
import { z as z3 } from 'zod3';
import * as v from 'valibot';
import { type } from 'arktype';
import { parseEnv } from '../src/index';
import { parsePublicEnv } from '../src/public';
import type { StandardSchemaV1 } from '../src/standard-schema';
import { assertHidden, envError } from './helpers';

const HIDDEN = 'is invalid (value hidden)';

/** A hand-written Standard Schema whose validate is `fn`. */
function custom(fn: (value: unknown) => StandardSchemaV1.Result<unknown> | Promise<StandardSchemaV1.Result<unknown>>): StandardSchemaV1 {
  return { '~standard': { version: 1, vendor: 'test', validate: fn } };
}

interface Library {
  url: unknown;
  optional: unknown;
  required: unknown;
  secretUrl: unknown;
  transform: unknown;
  defaulted: unknown;
}

function suite(name: string, lib: Library): void {
  describe(name, () => {
    test('accepts a valid value and rejects an invalid one', () => {
      assert.deepEqual(parseEnv({ URL: lib.url as StandardSchemaV1 }, { env: { URL: 'https://x.dev' } }), {
        URL: 'https://x.dev',
      });
      const err = envError(() => parseEnv({ URL: lib.url as StandardSchemaV1 }, { env: { URL: 'nope' } }));
      assert.equal(err.issues.length, 1);
      assert.ok(err.issues[0]!.message.startsWith('"nope": '), err.issues[0]!.message);
    });

    test('a missing required variable is missing', () => {
      for (const env of [{}, { URL: '' }]) {
        const err = envError(() => parseEnv({ URL: lib.required as StandardSchemaV1 }, { env }));
        assert.deepEqual(err.issues, [{ name: 'URL', message: 'is missing' }]);
      }
    });

    test('an optional schema with a missing variable is undefined', () => {
      const out = parseEnv({ A: lib.optional as StandardSchemaV1 }, { env: {} });
      assert.equal(out.A, undefined);
      assert.ok('A' in out);
    });

    test('the schema decides the default', () => {
      assert.deepEqual(parseEnv({ PORT: lib.defaulted as StandardSchemaV1 }, { env: {} }), { PORT: 3000 });
      assert.deepEqual(parseEnv({ PORT: lib.defaulted as StandardSchemaV1 }, { env: { PORT: '8080' } }), { PORT: 8080 });
    });

    test('a transform changes the value', () => {
      assert.deepEqual(parseEnv({ N: lib.transform as StandardSchemaV1 }, { env: { N: '42' } }), { N: 42 });
    });

    test('{ schema } works like a bare schema', () => {
      assert.deepEqual(parseEnv({ URL: { schema: lib.url as StandardSchemaV1 } }, { env: { URL: 'https://x.dev' } }), {
        URL: 'https://x.dev',
      });
    });

    test('a secret schema failure is hidden', () => {
      const def = { URL: { schema: lib.secretUrl as StandardSchemaV1, secret: true } };
      const err = envError(() => parseEnv(def, { env: { URL: 'hunter2' } }));
      assert.deepEqual(err.issues, [{ name: 'URL', message: HIDDEN }]);
      assertHidden(err, 'hunter2');
      const missing = envError(() => parseEnv(def, { env: {} }));
      assert.deepEqual(missing.issues, [{ name: 'URL', message: 'is missing' }]);
    });
  });
}

suite('zod 4', {
  url: z.url(),
  optional: z.string().optional(),
  required: z.string(),
  secretUrl: z.url(),
  transform: z.string().transform(Number),
  defaulted: z.coerce.number().default(3000),
});
suite('zod 3', {
  url: z3.string().url(),
  optional: z3.string().optional(),
  required: z3.string(),
  secretUrl: z3.string().url(),
  transform: z3.string().transform(Number),
  defaulted: z3.coerce.number().default(3000),
});
suite('valibot', {
  url: v.pipe(v.string(), v.url()),
  optional: v.optional(v.string()),
  required: v.string(),
  secretUrl: v.pipe(v.string(), v.url()),
  transform: v.pipe(v.string(), v.transform(Number)),
  defaulted: v.optional(v.pipe(v.string(), v.transform(Number)), '3000'),
});
suite('arktype', {
  url: type('string.url'),
  optional: type('string | undefined'),
  required: type('string'),
  secretUrl: type('string.url'),
  transform: type('string.numeric.parse'),
  defaulted: type('string.numeric.parse | undefined').pipe((n) => n ?? 3000),
});

describe('schemas, library independent', () => {
  test('default, optional, type or parser next to schema is a definition issue, raised before any value is read', () => {
    const schema = z.string();
    const definition = {
      DEFAULT: { schema: z.coerce.number(), default: 3000 },
      OPTIONAL: { schema, optional: true },
      NOT_OPTIONAL: { schema, optional: false },
      TYPE: { schema, type: 'number' },
      PARSER: { schema, parser: (value: string) => value },
      // one issue per variable: a type or parser comes first, then default, then optional
      ALL: { schema, optional: true, default: 'x', parser: (value: string) => value, type: 'string' },
      FINE: { schema, secret: true },
    } as never;
    let read = false;
    const env = new Proxy({}, { getOwnPropertyDescriptor: () => ((read = true), undefined) });
    const err = envError(() => parseEnv(definition, { env }));
    assert.equal(read, false, 'the environment was read');
    assert.ok(err.message.startsWith('6 environment variable definitions are invalid:\n'), err.message);
    assert.deepEqual(err.issues, [
      { name: 'DEFAULT', message: 'has a default next to its schema: put the default in the schema' },
      { name: 'OPTIONAL', message: 'has optional next to its schema: make the schema optional' },
      { name: 'NOT_OPTIONAL', message: 'has optional next to its schema: make the schema optional' },
      { name: 'TYPE', message: 'has a type and a schema: use one of them' },
      { name: 'PARSER', message: 'has a parser and a schema: use one of them' },
      { name: 'ALL', message: 'has a type and a schema: use one of them' },
    ]);
    const parserFirst = { A: { schema, optional: true, default: 'x', parser: (value: string) => value } } as never;
    assert.deepEqual(envError(() => parseEnv(parserFirst, { env: {} })).issues, [
      { name: 'A', message: 'has a parser and a schema: use one of them' },
    ]);
    const defaultFirst = { A: { schema, optional: true, default: 'x' } } as never;
    assert.deepEqual(envError(() => parseEnv(defaultFirst, { env: {} })).issues, [
      { name: 'A', message: 'has a default next to its schema: put the default in the schema' },
    ]);
  });

  test('a key next to schema that is undefined counts as absent, as the types allow', () => {
    const def = { A: { schema: z.string().default('s'), default: undefined, optional: undefined, type: undefined, parser: undefined } };
    assert.deepEqual(parseEnv(def, { env: {} }), { A: 's' });
  });

  test('async schema is a clear issue, from either entry, and names neither', () => {
    const ASYNC = 'uses an async schema; only synchronous schemas are supported';
    const schema = custom(() => Promise.resolve({ value: 1 }));
    const err = envError(() => parseEnv({ A: schema, S: { schema, secret: true } }, { env: { A: 'x', S: 'x' } }));
    // a secret's async issue says nothing about the value, so it stays readable
    assert.deepEqual(err.issues, [
      { name: 'A', message: ASYNC },
      { name: 'S', message: ASYNC },
    ]);
    const pub = envError(() => parsePublicEnv({ A: ['x', schema], B: { schema } }, { env: { B: 'x' } }));
    assert.deepEqual(pub.issues, [
      { name: 'A', message: ASYNC },
      { name: 'B', message: ASYNC },
    ]);
  });

  test('async schema rejection is swallowed', async () => {
    const seen: unknown[] = [];
    const onRejection = (reason: unknown): void => void seen.push(reason);
    process.on('unhandledRejection', onRejection);
    try {
      envError(() => parseEnv({ A: custom(() => Promise.reject(new Error('x'))) }, { env: { A: 'x' } }));
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(seen, []);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });

  test('issue path is shown', () => {
    const schema = custom(() => ({ issues: [{ message: 'bad', path: [{ key: 'a' }, 'b'] }] }));
    const err = envError(() => parseEnv({ A: schema }, { env: { A: 'x' } }));
    assert.deepEqual(err.issues, [{ name: 'A', message: '"x": bad (at a.b)' }]);
  });

  test('an empty issue path adds nothing', () => {
    const schema = custom(() => ({ issues: [{ message: 'bad', path: [] }] }));
    const err = envError(() => parseEnv({ A: schema }, { env: { A: 'x' } }));
    assert.deepEqual(err.issues, [{ name: 'A', message: '"x": bad' }]);
  });

  test('validate sees undefined for unset and empty values', () => {
    const seen: unknown[] = [];
    const schema = custom((value) => {
      seen.push(value);
      return { value };
    });
    assert.deepEqual(parseEnv({ A: schema, B: schema, C: schema }, { env: { B: '', C: 'x' } }), {
      A: undefined,
      B: undefined,
      C: 'x',
    });
    assert.deepEqual(seen, [undefined, undefined, 'x']);
  });

  test('a failure on an unset value is missing, even for a secret', () => {
    const schema = custom(() => ({ issues: [{ message: 'Required' }] }));
    assert.deepEqual(envError(() => parseEnv({ A: schema }, { env: {} })).issues, [{ name: 'A', message: 'is missing' }]);
    assert.deepEqual(envError(() => parseEnv({ A: { schema, secret: true } }, { env: {} })).issues, [
      { name: 'A', message: 'is missing' },
    ]);
  });

  test('a validate that throws is reported like a parser that throws', () => {
    const schema = custom(() => {
      throw new Error('boom');
    });
    assert.deepEqual(envError(() => parseEnv({ A: schema }, { env: { A: 'x' } })).issues, [
      { name: 'A', message: '"x": boom' },
    ]);
    const err = envError(() => parseEnv({ A: { schema, secret: true } }, { env: { A: 'hunter2' } }));
    assert.deepEqual(err.issues, [{ name: 'A', message: HIDDEN }]);
    assertHidden(err, 'hunter2');
  });

  test('a throwing validate on an unset value does not crash', () => {
    const schema = custom(() => {
      throw new Error('boom');
    });
    assert.deepEqual(envError(() => parseEnv({ A: schema }, { env: {} })).issues, [{ name: 'A', message: 'is missing' }]);
  });

  test('a value that is not a string keeps "is not a string"', () => {
    const schema = custom((value) => ({ value }));
    const err = envError(() => parseEnv({ A: schema }, { env: { A: 5 as unknown as string } }));
    assert.deepEqual(err.issues, [{ name: 'A', message: 'is not a string' }]);
  });

  test('a secret schema message that echoes the value never leaks', () => {
    const schema = custom((value) => ({ issues: [{ message: `bad ${String(value)}`, path: ['hunter2'] }] }));
    const err = envError(() => parseEnv({ A: { schema, secret: true } }, { env: { A: 'hunter2' } }));
    assert.deepEqual(err.issues, [{ name: 'A', message: HIDDEN }]);
    assertHidden(err, 'hunter2');
  });

  test('credentials echoed by a schema message are masked', () => {
    const url = 'postgres://admin:hunter2@db/x';
    const schema = custom((value) => ({ issues: [{ message: `Received ${JSON.stringify(value)}` }] }));
    const err = envError(() => parseEnv({ A: schema }, { env: { A: url } }));
    assertHidden(err, 'hunter2');
    assert.match(err.issues[0]!.message, /postgres:\/\/\*\*\*@db\/x/);
  });

  test('credentials echoed by a parser message are masked', () => {
    const url = 'postgres://admin:hunter2@db/x';
    const err = envError(() =>
      parseEnv(
        {
          A: {
            parser: (value: string): string => {
              throw new Error(`bad ${value}`);
            },
          },
        },
        { env: { A: url } },
      ),
    );
    assertHidden(err, 'hunter2');
  });

  test('a parser message echoing a URL with a short user name stays readable', () => {
    const repo = 'ssh://git@github.com/kldzj/env.git';
    const err = envError(() =>
      parseEnv(
        {
          REPO: {
            parser: (value: string): string => {
              throw new Error(`github: cannot clone ${value}`);
            },
          },
        },
        { env: { REPO: repo } },
      ),
    );
    assert.deepEqual(err.issues, [
      { name: 'REPO', message: '"ssh://***@github.com/kldzj/env.git": github: cannot clone ssh://***@github.com/kldzj/env.git' },
    ]);
  });

  test('a password or userinfo that a parser repeats without its @ is masked', () => {
    const url = 'postgres://admin:hunter2@db/x';
    for (const say of [(u: URL) => `bad password ${u.password}`, (u: URL) => `cannot log in as ${u.username}:${u.password}`]) {
      const err = envError(() =>
        parseEnv(
          {
            DATABASE_URL: {
              parser: (value: string): string => {
                throw new Error(say(new URL(value)));
              },
            },
          },
          { env: { DATABASE_URL: url } },
        ),
      );
      assertHidden(err, 'hunter2');
      assert.match(err.issues[0]!.message, /^"postgres:\/\/\*\*\*@db\/x": (bad password|cannot log in as) \*\*\*$/);
    }
  });

  test('credentials echoed by valibot are masked', () => {
    // valibot is the library that quotes the input ("Invalid email: Received ..."); zod and arktype do not
    const url = 'postgres://admin:hunter2@db/x';
    const err = envError(() => parseEnv({ A: v.pipe(v.string(), v.email()) }, { env: { A: url } }));
    assertHidden(err, 'hunter2');
    assert.match(err.issues[0]!.message, /Received .*postgres:\/\/\*\*\*@db\/x/);
  });
});
