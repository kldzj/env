import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as z from 'zod';
import * as v from 'valibot';
import { type } from 'arktype';
import { parseEnv } from '../src/index';
import { parsePublicEnv } from '../src/public';
import type { StandardSchemaV1 } from '../src/standard-schema';
import type { EnvDefinition } from '../src/types';
import { assertNoPiece, envError } from './helpers';

/** `parseEnv({ A: def }, { env: { A: raw } })`'s `A`. */
function read(def: unknown, raw: string | undefined): unknown {
  return parseEnv({ A: def } as EnvDefinition, { env: { A: raw } }).A;
}

/** The one issue's message of `parseEnv({ A: def }, { env: { A: raw } })`, which must fail. */
function issueOf(def: unknown, raw: string): string {
  const err = envError(() => parseEnv({ A: def } as EnvDefinition, { env: { A: raw } }));
  assert.equal(err.issues.length, 1, err.message);
  assert.doesNotMatch(err.message.split('\n')[0]!, /definition/);
  return err.issues[0]!.message;
}

/** The definition error of `parseEnv({ A: def })`. */
function definitionIssue(def: unknown): string {
  const err = envError(() => parseEnv({ A: def } as EnvDefinition, { env: { A: 'x' } }));
  assert.match(err.message.split('\n')[0]!, /definition/);
  return err.issues[0]!.message;
}

describe('a list with an item checks each item', () => {
  test('with a schema, the result is its outputs', () => {
    assert.deepEqual(read({ type: 'list', item: z.email() }, ' a@b.co , ,c@d.eu,'), ['a@b.co', 'c@d.eu']);
    assert.deepEqual(read({ type: 'list', item: z.coerce.number().int() }, '1, 2'), [1, 2]);
    assert.deepEqual(read({ type: 'list', item: v.pipe(v.string(), v.toUpperCase()) }, 'a,b'), ['A', 'B']);
    assert.deepEqual(read({ type: 'list', item: type("'eu' | 'us'") }, 'eu, us'), ['eu', 'us']);
  });

  test('with a built-in type, the result is its values', () => {
    assert.deepEqual(read({ type: 'list', item: { type: 'integer' } }, '1, 2,,3'), [1, 2, 3]);
    assert.deepEqual(read({ type: 'list', item: { type: 'boolean' } }, 'yes,off'), [true, false]);
    assert.deepEqual(read({ type: 'list', item: { type: 'enum', values: ['eu', 'us'] } }, 'eu, us'), ['eu', 'us']);
    assert.deepEqual(
      read({ type: 'list', item: { type: 'url', protocols: ['https'] } }, 'https://a.example, https://b.example'),
      ['https://a.example', 'https://b.example'],
    );
    assert.deepEqual(read({ type: 'list', item: { type: 'string' } }, ' a , b '), ['a', 'b']);
    assert.deepEqual(read({ type: 'array', item: { type: 'number' } }, '1.5,2'), [1.5, 2]);
  });

  test("the separator, default and optional are the list's", () => {
    assert.deepEqual(read({ type: 'list', separator: ';', item: { type: 'port' } }, '80; 443'), [80, 443]);
    assert.deepEqual(read({ type: 'list', item: { type: 'port' }, default: [3000] }, undefined), [3000]);
    assert.equal(read({ type: 'list', item: { type: 'port' }, optional: true }, ''), undefined);
    assert.equal(issueOf({ type: 'list', item: { type: 'port' } }, ''), 'is missing');
    // a value of separators only is an empty list, as without item
    assert.deepEqual(read({ type: 'list', item: { type: 'port' } }, ' , ,'), []);
  });

  test('item: undefined is a plain list', () => {
    assert.deepEqual(read({ type: 'list', item: undefined }, 'a,b'), ['a', 'b']);
  });

  test('parsePublicEnv takes an item too', () => {
    const env = parsePublicEnv({ VITE_PORTS: { type: 'list', item: { type: 'port' } } }, { env: { VITE_PORTS: '80,443' } });
    assert.deepEqual(env.VITE_PORTS, [80, 443]);
    const err = envError(() =>
      parsePublicEnv({ VITE_PORTS: { type: 'list', item: { type: 'port' } } }, { env: { VITE_PORTS: '80,x' } }),
    );
    assert.deepEqual(err.issues, [{ name: 'VITE_PORTS', message: '"80,x": item 2 "x" is not a port (1–65535)' }]);
  });
});

describe('a bad item is named in one line', () => {
  test('its 1-based number, the item quoted, and why', () => {
    assert.equal(issueOf({ type: 'list', item: { type: 'port' } }, '80,x'), '"80,x": item 2 "x" is not a port (1–65535)');
    assert.equal(issueOf({ type: 'list', item: z.email() }, 'a@b.co,nope'), '"a@b.co,nope": item 2 "nope": Invalid email address');
    assert.equal(
      issueOf({ type: 'list', item: v.pipe(v.string(), v.email()) }, 'a@b.co, nope'),
      '"a@b.co, nope": item 2 "nope": Invalid email: Received "nope"',
    );
    assert.equal(issueOf({ type: 'list', item: type('string.email') }, 'nope'), '"nope": item 1 "nope": must be an email address');
    assert.equal(
      issueOf({ type: 'list', item: { type: 'url', protocols: ['https'] } }, 'https://a.example,ftp://b.example'),
      '"https://a.example,ftp://b.example": item 2 "ftp://b.example" is not an https URL',
    );
    // items are trimmed, so a space inside one is in the item
    assert.equal(
      issueOf({ type: 'list', item: { type: 'url' } }, 'https://a.example/x y, https://b.example'),
      '"https://a.example/x y, https://b.example": item 1 "https://a.example/x y" is not a valid URL: it contains a space',
    );
    // empty items are dropped before counting
    assert.equal(issueOf({ type: 'list', item: { type: 'integer' } }, '1,,x'), '"1,,x": item 2 "x" is not an integer');
  });

  test('up to 3 bad items, then how many more', () => {
    assert.equal(
      issueOf({ type: 'list', item: { type: 'integer' } }, 'a,1,b,c'),
      '"a,1,b,c": item 1 "a" is not an integer; item 3 "b" is not an integer; item 4 "c" is not an integer',
    );
    assert.equal(
      issueOf({ type: 'list', item: { type: 'integer' } }, 'a,b,c,d,e'),
      '"a,b,c,d,e": item 1 "a" is not an integer; item 2 "b" is not an integer; item 3 "c" is not an integer; and 2 more',
    );
  });

  test('a schema path, a throwing validate, a message-less issue', () => {
    const path: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'test', validate: () => ({ issues: [{ message: 'too short', path: ['host'] }] }) },
    };
    assert.equal(issueOf({ type: 'list', item: path }, 'x'), '"x": item 1 "x": too short (at host)');
    const thrown: StandardSchemaV1 = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => {
          throw new Error('boom');
        },
      },
    };
    assert.equal(issueOf({ type: 'list', item: thrown }, 'x'), '"x": item 1 "x": boom');
    const silent: StandardSchemaV1 = { '~standard': { version: 1, vendor: 'test', validate: () => ({ issues: [{ message: '' }] }) } };
    assert.equal(issueOf({ type: 'list', item: silent }, 'x'), '"x": item 1 "x": is invalid');
  });

  test('an item with credentials is masked as a value is', () => {
    assert.equal(
      issueOf({ type: 'list', item: { type: 'url', protocols: ['https'] } }, 'postgres://app:hunter2pass@db/app'),
      '"postgres://***@db/app": item 1 "postgres://***@db/app" is not an https URL',
    );
  });

  test('a mailto: item is judged on its own, and the whole value as a whole', () => {
    assert.equal(
      issueOf({ type: 'list', item: { type: 'url', protocols: ['https'] } }, 'mailto:a@b.co,app:secret99@db'),
      '"mailto:***@db": item 1 "mailto:a@b.co" is not an https URL; item 2 "***@db" is not an https URL',
    );
  });

  test('an async item schema is reported once', () => {
    const schema: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'test', validate: () => Promise.resolve({ value: 1 }) },
    };
    assert.equal(issueOf({ type: 'list', item: schema }, 'a,b'), 'has a schema that returned a promise (an async schema, or a function in it that threw); only synchronous schemas are supported');
  });
});

describe('a secret list names the bad item by number only', () => {
  test('a built-in item: its reason', () => {
    assert.equal(issueOf({ type: 'list', item: { type: 'port' }, secret: true }, '80,hunter2'), 'item 2 is not a port (1–65535)');
    assert.equal(
      issueOf({ type: 'list', item: { type: 'integer' }, secret: true }, 'a1,b2,c3,d4,e5'),
      'item 1 is not an integer; item 2 is not an integer; item 3 is not an integer; and 2 more',
    );
  });

  test('a schema item: its message, made safe', () => {
    const raw = 'ok@example.com,Hunter2-Not-An-Email';
    assert.equal(
      issueOf({ type: 'list', item: v.pipe(v.string(), v.email()), secret: true }, raw),
      'item 2 is invalid: Invalid email: Received ***',
    );
    assert.equal(issueOf({ type: 'list', item: z.email(), secret: true }, raw), 'item 2 is invalid: Invalid email address');
    const echo: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'test', validate: (value) => ({ issues: [{ message: `no ${String(value)} here` }] }) },
    };
    // a short item is masked whole, as the value is
    assert.equal(issueOf({ type: 'list', item: echo, secret: true }, 'abcdefgh,xyz'), 'item 1 is invalid: no *** here; item 2 is invalid: no *** here');
    const only: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'test', validate: (value) => ({ issues: [{ message: String(value) }] }) },
    };
    assert.equal(issueOf({ type: 'list', item: only, secret: true }, 'abcdefgh'), 'item 1 is invalid (value hidden)');
  });

  test('no output contains the value, an item, or any 6-character piece of either', () => {
    const items: StandardSchemaV1[] = [
      z.email(),
      v.pipe(v.string(), v.email()),
      v.pipe(v.string(), v.toLowerCase(), v.minLength(64)),
      type('string.email'),
      type("'eu' | 'us'"),
    ];
    const raw = 'admin@example.com, Hunter2-Not-An-Email ,SK_live_51HxQ9secret';
    for (const item of [...items, { type: 'port' }, { type: 'url', protocols: ['https'] }, { type: 'enum', values: ['eu'] }]) {
      const err = envError(() => parseEnv({ A: { type: 'list', item, secret: true } } as EnvDefinition, { env: { A: raw } }));
      assertNoPiece(err, raw);
      for (const piece of raw.split(',')) assertNoPiece(err, piece.trim());
      assert.match(err.issues[0]!.message, /^item \d (is|is not) /, err.issues[0]!.message);
    }
  });
});

describe("an item's definition is checked with the list's", () => {
  test('each mistake is a definition error', () => {
    const notAnItem = "has an item that is not a Standard Schema or a built-in type such as { type: 'integer' }";
    for (const [item, issue] of [
      ['email', notAnItem],
      [null, notAnItem],
      [{}, notAnItem],
      [() => 'x', notAnItem],
      [{ type: 'list' }, "has an item of type list: a list's item cannot be a list"],
      [{ type: 'array' }, "has an item of type array: a list's item cannot be a list"],
      [{ type: 'port', default: 80 }, 'has an item with a default: give the default to the list'],
      [{ type: 'port', optional: true }, "has an item with optional: an empty item is dropped, and the list can be optional"],
      [{ type: 'port', secret: true }, 'has an item with secret: mark the list secret'],
      [{ type: 'port', separator: ';' }, 'has an item with a separator: give the separator to the list'],
      [{ schema: z.email() }, 'has an item with a schema: pass the schema itself, as item: schema'],
      [{ parser: Number }, 'has an item with a parser: an item is a Standard Schema or a built-in type'],
      [{ type: 'enum' }, 'has an item that is not valid: enum needs a non-empty values array'],
      [{ type: 'url', protocols: [] }, "has an item that is not valid: protocols must be a non-empty array of scheme names without ':', such as ['http', 'https']"],
      [{ type: 'emial' }, 'has an item that is not valid: unknown type "emial"'],
    ] as const) {
      assert.equal(definitionIssue({ type: 'list', item }), issue, JSON.stringify(item) ?? String(item));
    }
  });

  test('an item next to a type that is not a list is ignored at runtime, as other unknown keys are', () => {
    assert.equal(read({ type: 'string', item: { type: 'port' } }, 'x'), 'x');
  });
});
