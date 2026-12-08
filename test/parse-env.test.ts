import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { EnvError, parseEnv, type EnvDefinition } from '../src/index';
import { envError } from './helpers';

test('reads process.env by default', (t) => {
  const name = `ENV_V2_TEST_${process.pid}_${Date.now()}`;
  process.env[name] = '42';
  t.after(() => delete process.env[name]);
  const env = parseEnv({ [name]: { type: 'integer' } });
  assert.deepEqual(env, { [name]: 42 });
});

test('zomboid-query definition', () => {
  const env = parseEnv(
    {
      SEARCH_CONCURRENCY: { type: 'number', default: 15 },
      STEAM_MASTER_HOST: { type: 'string', default: 'hl2master.steampowered.com' },
    },
    { env: { SEARCH_CONCURRENCY: '20' } },
  );
  assert.deepEqual(env, { SEARCH_CONCURRENCY: 20, STEAM_MASTER_HOST: 'hl2master.steampowered.com' });
});

test('every problem is reported at once, in definition order', () => {
  const err = envError(() =>
    parseEnv(
      {
        DATABASE_URL: { type: 'url' },
        HOST: { type: 'string' },
        PORT: { type: 'port' },
        LOG_LEVEL: { type: 'enum', values: ['debug', 'info', 'warn'] },
      },
      { env: { HOST: 'localhost', PORT: '80a', LOG_LEVEL: 'verbose' } },
    ),
  );
  assert.deepEqual(
    err.issues.map((i) => i.name),
    ['DATABASE_URL', 'PORT', 'LOG_LEVEL'],
  );
  assert.ok(err.message.startsWith('3 environment variables are invalid:'));
  assert.equal(
    err.message,
    [
      '3 environment variables are invalid:',
      '  DATABASE_URL  is missing',
      '  PORT          "80a" is not a port (1–65535)',
      '  LOG_LEVEL     "verbose" is not one of debug, info, warn',
    ].join('\n'),
  );
  assert.equal(err.name, 'EnvError');
  assert.ok(!('cause' in err));
});

test('empty counts as missing', () => {
  const err = envError(() => parseEnv({ A: { type: 'string' } }, { env: { A: '' } }));
  assert.deepEqual(err.issues, [{ name: 'A', message: 'is missing' }]);
  assert.deepEqual(parseEnv({ A: { type: 'string', default: 'x' } }, { env: { A: '' } }), { A: 'x' });
  // whitespace is a value, not "missing": string keeps it, number rejects it
  assert.deepEqual(parseEnv({ A: { type: 'string' } }, { env: { A: ' ' } }), { A: ' ' });
  assert.deepEqual(envError(() => parseEnv({ N: { type: 'number' } }, { env: { N: ' ' } })).issues, [
    { name: 'N', message: '" " is not a number' },
  ]);
});

test('optional without default is undefined, and the key is present', () => {
  const result = parseEnv({ A: { type: 'string' }, B: { type: 'number', optional: true } }, { env: { A: 'a' } });
  assert.equal(result.B, undefined);
  assert.equal(Object.hasOwn(result, 'B'), true);
  assert.deepEqual(Object.keys(result), ['A', 'B']);
  // a present value is still checked
  assert.deepEqual(envError(() => parseEnv({ B: { type: 'number', optional: true } }, { env: { B: 'x' } })).issues, [
    { name: 'B', message: '"x" is not a number' },
  ]);
});

test('defaults are not validated', () => {
  assert.deepEqual(parseEnv({ P: { type: 'port', default: 0 } }, { env: {} }), { P: 0 });
  // default wins over optional, with or without optional: true (v1 wrote both)
  assert.deepEqual(parseEnv({ P: { type: 'port', optional: true, default: 8080 } }, { env: {} }), { P: 8080 });
  // a present value is parsed, not replaced by the default
  assert.deepEqual(parseEnv({ P: { type: 'port', default: 8080 } }, { env: { P: '3000' } }), { P: 3000 });
  // an explicit default of undefined is a default too (the types say string | undefined)
  assert.deepEqual(parseEnv({ S: { type: 'string', default: undefined } }, { env: {} }), { S: undefined });
});

test('result is frozen and has exactly the defined keys', () => {
  const result = parseEnv(
    { B: { type: 'string' }, A: { type: 'boolean', optional: true } },
    { env: { A: 'yes', B: 'b', EXTRA: 'x' } },
  );
  assert.deepEqual(Object.keys(result), ['B', 'A']);
  assert.deepEqual(result, { B: 'b', A: true });
  assert.ok(Object.isFrozen(result));
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.throws(() => {
    (result as Record<string, unknown>).B = 'changed';
  }, TypeError);
  assert.throws(() => {
    (result as Record<string, unknown>).EXTRA = 'x';
  }, TypeError);
});

test('parser', () => {
  const calls: string[] = [];
  const parser = (value: string): Date => {
    calls.push(value);
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error('bad date');
    return date;
  };

  const env = parseEnv({ START: { parser } }, { env: { START: '2023-06-05' } });
  assert.ok(env.START instanceof Date);
  assert.equal(env.START.toISOString(), '2023-06-05T00:00:00.000Z');

  // not called for an empty value
  calls.length = 0;
  assert.deepEqual(envError(() => parseEnv({ START: { parser } }, { env: { START: '' } })).issues, [
    { name: 'START', message: 'is missing' },
  ]);
  assert.deepEqual(parseEnv({ START: { parser, optional: true } }, { env: { START: '' } }), { START: undefined });
  assert.deepEqual(calls, []);

  // a throw becomes the issue
  assert.deepEqual(envError(() => parseEnv({ START: { parser } }, { env: { START: 'x' } })).issues, [
    { name: 'START', message: '"x": bad date' },
  ]);
  assert.deepEqual(calls, ['x']);
});

test('a default next to a parser is used as given, without calling the parser, like v1', () => {
  const calls: string[] = [];
  const fallback = new Date(0);
  const definition = {
    START: {
      parser: (value: string): Date => {
        calls.push(value);
        return new Date(value);
      },
      default: fallback,
    },
  };
  assert.equal(parseEnv(definition, { env: {} }).START, fallback);
  assert.equal(parseEnv(definition, { env: { START: '' } }).START, fallback);
  assert.deepEqual(calls, []);
  assert.equal(parseEnv(definition, { env: { START: '2023-06-05' } }).START.toISOString(), '2023-06-05T00:00:00.000Z');
  assert.deepEqual(calls, ['2023-06-05']);
});

test('a parser gets the definition as its second argument, like v1', () => {
  const calls: unknown[][] = [];
  const definition = {
    parser(...args: unknown[]) {
      calls.push(args);
      return 1;
    },
    optional: true,
  };
  assert.deepEqual(parseEnv({ A: definition }, { env: { A: 'x' } }), { A: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.length, 2);
  assert.equal(calls[0]?.[0], 'x');
  assert.equal(calls[0]?.[1], definition);
});

test('parser errors without a message still read as an issue', () => {
  const issueFor = (thrown: unknown) =>
    envError(() =>
      parseEnv(
        {
          A: {
            parser: () => {
              throw thrown;
            },
          },
        },
        { env: { A: 'x' } },
      ),
    ).issues[0]?.message;
  assert.equal(issueFor(new Error()), '"x": is invalid');
  assert.equal(issueFor('nope'), '"x": nope');
  assert.equal(issueFor(undefined), '"x": is invalid');
  assert.equal(issueFor(new RangeError('too far')), '"x": too far');
});

test('throwOnNaN is accepted and ignored', () => {
  for (const throwOnNaN of [false, true]) {
    const err = envError(() => parseEnv({ N: { type: 'number' } }, { env: { N: 'abc' }, throwOnNaN }));
    assert.deepEqual(err.issues, [{ name: 'N', message: '"abc" is not a number' }]);
  }
});

test('a value that is not a string is an issue', () => {
  const env = { N: 5 } as unknown as Record<string, string>;
  assert.deepEqual(envError(() => parseEnv({ N: { type: 'number' } }, { env })).issues, [
    { name: 'N', message: 'is not a string' },
  ]);
});

test('definition errors are collected and thrown before reading', () => {
  let touched = false;
  const env = new Proxy<Record<string, string>>(
    {},
    {
      get() {
        touched = true;
        return 'x';
      },
      getOwnPropertyDescriptor() {
        touched = true;
        return undefined;
      },
      has() {
        touched = true;
        return true;
      },
    },
  );
  const definition = {
    A: { type: 'nope' },
    OK: { type: 'string' },
    B: { type: 'enum' },
    C: 'number',
    D: null,
    E: {},
    F: { parser: 'Date' },
    G: { type: 'url', protocols: ['https:'] },
  } as unknown as EnvDefinition;
  const err = envError(() => parseEnv(definition, { env }));
  assert.equal(touched, false, 'the environment was read');
  assert.ok(err.message.startsWith('7 environment variable definitions are invalid:\n'));
  assert.deepEqual(err.issues, [
    { name: 'A', message: 'unknown type "nope"' },
    { name: 'B', message: 'enum needs a non-empty values array' },
    { name: 'C', message: 'must be an object or a schema, not a string' },
    { name: 'D', message: 'must be an object or a schema, not null' },
    { name: 'E', message: 'needs a type, a parser or a schema' },
    { name: 'F', message: 'has a parser that is not a function' },
    { name: 'G', message: "protocols must be a non-empty array of scheme names without ':', such as ['http', 'https']" },
  ]);
  assert.ok(!('cause' in err));

  // the four from the plan, on their own
  const four = { A: { type: 'nope' }, B: { type: 'enum' }, C: 'number', D: null } as unknown as EnvDefinition;
  const err4 = envError(() => parseEnv(four, { env: {} }));
  assert.ok(err4.message.startsWith('4 environment variable definitions are invalid:\n'));
  assert.deepEqual(
    err4.issues.map((i) => i.name),
    ['A', 'B', 'C', 'D'],
  );
});

test('a definition that is not an object is a TypeError', () => {
  for (const [definition, kind] of [
    [undefined, 'undefined'],
    [null, 'null'],
    ['A', 'a string'],
  ] as const) {
    assert.throws(() => parseEnv(definition as unknown as EnvDefinition, { env: {} }), {
      name: 'TypeError',
      message: `expected an object of variable definitions, got ${kind}`,
    });
  }
});

test('prototype-named variables', () => {
  const definition: Record<string, unknown> = {
    toString: { type: 'string', optional: true },
    constructor: { type: 'string', optional: true },
    hasOwnProperty: { type: 'string' },
  };
  Object.defineProperty(definition, '__proto__', {
    value: { type: 'string', optional: true },
    enumerable: true,
    configurable: true,
    writable: true,
  });
  const def = definition as EnvDefinition;

  // a plain {} env has these names only on its prototype: they read as missing
  const err = envError(() => parseEnv(def, { env: {} }));
  assert.deepEqual(err.issues, [{ name: 'hasOwnProperty', message: 'is missing' }]);

  const result = parseEnv(def, { env: { hasOwnProperty: 'h' } });
  assert.equal(result.toString, undefined);
  assert.equal(result.constructor, undefined);
  assert.equal(result.hasOwnProperty, 'h');
  assert.ok(Object.hasOwn(result, '__proto__'));
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.deepEqual(Object.keys(result), ['toString', 'constructor', 'hasOwnProperty', '__proto__']);

  // __proto__ as an own key of the source becomes an own key of the result, not its prototype
  const env: Record<string, string> = JSON.parse('{"__proto__":"x","toString":"t","constructor":"c","hasOwnProperty":"h"}');
  const withProto = parseEnv(def, { env });
  assert.equal(Object.getOwnPropertyDescriptor(withProto, '__proto__')?.value, 'x');
  assert.equal(Object.getPrototypeOf(withProto), Object.prototype);
  assert.equal(withProto.toString, 't');
  assert.equal(withProto.constructor, 'c');
});

test('EnvError is exported from the entry', () => {
  assert.ok(envError(() => parseEnv({ A: { type: 'string' } }, { env: {} })) instanceof EnvError);
});
