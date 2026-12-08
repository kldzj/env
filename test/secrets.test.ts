import { describe, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as z from 'zod';
import { z as z3 } from 'zod3';
import * as v from 'valibot';
import { type } from 'arktype';
import { parseEnv } from '../src/index';
import type { StandardSchemaV1 } from '../src/standard-schema';
import type { EnvDefinition } from '../src/types';
import { assertHidden, assertNoPiece, envError } from './helpers';

const HIDDEN = 'is invalid (value hidden)';

/** A hand-written Standard Schema whose validate is `fn`. */
function custom(fn: (value: unknown) => StandardSchemaV1.Result<unknown>): StandardSchemaV1 {
  return { '~standard': { version: 1, vendor: 'test', validate: fn } };
}

/** A parser that throws `message(value)`. */
function throwing(message: (value: string) => string): (value: string) => never {
  return (value) => {
    throw new Error(message(value));
  };
}

/**
 * The one issue's message of `parseEnv({ A: def }, { env: { A: raw } })`, which must fail. For a value of 6 characters
 * or more, no piece of it of 6 characters may appear in the error.
 */
function issueOf(def: unknown, raw: string): string {
  const err = envError(() => parseEnv({ A: def } as EnvDefinition, { env: { A: raw } }));
  assert.equal(err.issues.length, 1, err.message);
  if (raw.length >= 6) assertNoPiece(err, raw);
  return err.issues[0]!.message;
}

describe('a secret built-in says what it expects, without the value', () => {
  test('each type', () => {
    const cases: Array<[def: object, raw: string, message: string]> = [
      [{ type: 'port' }, 'hunter2', 'is not a port (1–65535)'],
      [{ type: 'number' }, 'hunter2', 'is not a number'],
      [{ type: 'integer' }, 'hunter2', 'is not an integer'],
      [{ type: 'boolean' }, 'hunter2', 'is not a boolean (true/false, 1/0, yes/no, on/off)'],
      [{ type: 'enum', values: ['debug', 'info'] }, 'hunter2', 'is not one of debug, info'],
      [{ type: 'url' }, 'db.internal:5432/app', 'is not a URL: it needs a scheme and //, as in https://example.com'],
      [{ type: 'url' }, 'app:hunter2@db:5432/app', 'is not a URL: it needs a scheme and //, as in https://example.com'],
      [{ type: 'url' }, 'http://hunter2@', 'is not a URL: http and https need a host'],
      [{ type: 'url' }, 'http://hunter2 secret.example', 'is not a valid URL: it contains a space'],
      [{ type: 'url' }, 'postgres://app:hunter 2@db/app', 'is not a valid URL: it contains a space'],
      [{ type: 'url' }, 'postgres://app:hunter\t2@db/app', 'is not a valid URL: it contains a tab'],
      [{ type: 'url' }, 'postgres://app:hunter\n2@db/app', 'is not a valid URL: it contains a line break'],
      [{ type: 'url' }, 'postgres://app:hunter\u00072@db/app', 'is not a valid URL: it contains a control character'],
      [{ type: 'url' }, 'postgres://app:hunter2@db:99999/app', 'is not a valid URL: the port must be a number from 0 to 65535'],
      [{ type: 'url' }, 'postgres://app:hunter2@db|x/app', 'is not a valid URL: the host contains a character that is not allowed'],
      [{ type: 'url' }, 'https://app:hunter2@exa%mple.com/', 'is not a valid URL: the host contains a character that is not allowed'],
      [{ type: 'url' }, 'postgres://app:hunter2@[::1/app', 'is not a valid URL: the IPv6 address has no closing ]'],
      [{ type: 'url' }, 'postgres://app:hunter2@[::g]/app', 'is not a valid URL: the host is not a valid IPv6 address'],
      [{ type: 'url' }, 'https://app:hunter2@10.0.0.256/', 'is not a valid URL: the host ends in a number but is not a valid IPv4 address'],
      [{ type: 'url' }, 'https://app:hunter2@ex\ufffdample.com/', 'is not a valid URL: the host is not a valid domain name'],
      [{ type: 'url' }, 'postgres://app:hunter2@:5432/app', 'is not a valid URL: the host is missing'],
      [{ type: 'url' }, 'postgres://app:hunter/2@db/app', 'is not a valid URL: a /, ? or # in the password must be percent-encoded'],
      [{ type: 'url' }, 'https://app:hunter\\2@db/app', 'is not a valid URL: a /, \\, ? or # in the password must be percent-encoded'],
      [{ type: 'url' }, 'mongodb://app:hunter2@mongo1:27017,mongo2:27017/app', 'is not a valid URL: it lists more than one host'],
      [{ type: 'url' }, 'postgres://app:hunter2@fe80::1:5432/app', 'is not a valid URL: an IPv6 address must be in square brackets'],
      [{ type: 'url' }, 'postgres://app:hunter2@db\ufeff/app', 'is not a valid URL: it contains an invisible character'],
      [{ type: 'url', protocols: ['https'] }, 'postgres://app:hunter2@db/app', 'is not an https URL'],
      [{ type: 'json' }, '{"password":"hunter2"', 'is not valid JSON'],
    ];
    for (const [def, raw, message] of cases) {
      assert.equal(issueOf({ ...def, secret: true }, raw), message, `${JSON.stringify(def)} ${raw}`);
      // without secret, the same reason follows the quoted value (json quotes nothing either way)
      const open = envError(() => parseEnv({ A: def } as EnvDefinition, { env: { A: raw } })).issues[0]!.message;
      assert.ok(open.endsWith(message), open);
    }
  });

  test('the error reads as the list of reasons, and a valid secret is returned as usual', () => {
    const err = envError(() =>
      parseEnv(
        { PORT: { type: 'port', secret: true }, DATABASE_URL: { type: 'url', secret: true } },
        { env: { PORT: 'hunter2', DATABASE_URL: 'db.internal:5432/app' } },
      ),
    );
    assert.equal(
      err.message,
      '2 environment variables are invalid:\n  PORT          is not a port (1–65535)\n  DATABASE_URL  is not a URL: it needs a scheme and //, as in https://example.com',
    );
    assertHidden(err, 'hunter2');
    assertHidden(err, 'db.internal');
    assert.deepEqual(parseEnv({ PORT: { type: 'port', secret: true } }, { env: { PORT: '8080' } }), { PORT: 8080 });
  });

  test('missing, and a value that is not a string, read as usual', () => {
    for (const env of [{}, { KEY: '' }]) {
      const err = envError(() => parseEnv({ KEY: { type: 'string', secret: true } }, { env }));
      assert.deepEqual(err.issues, [{ name: 'KEY', message: 'is missing' }]);
    }
    const err = envError(() => parseEnv({ KEY: { type: 'string', secret: true } }, { env: { KEY: 7 } as never }));
    assert.deepEqual(err.issues, [{ name: 'KEY', message: 'is not a string' }]);
  });

  test('a value that a reason would contain hides the reason too', () => {
    // a one-letter secret is in "is not a port": the reason cannot be shown without it
    assert.equal(issueOf({ type: 'port', secret: true }, 'p'), HIDDEN);
    assert.equal(issueOf({ type: 'enum', values: ['debug', 'info'], secret: true }, 'debug,'), HIDDEN);
    assert.equal(issueOf({ type: 'port', secret: true }, ' Port '), HIDDEN);
    // a value of spaces is in no reason
    assert.equal(issueOf({ type: 'port', secret: true }, '   '), 'is not a port (1–65535)');
  });
});

describe("a secret schema's or parser's message is shown, made safe", () => {
  test('a too-short secret: the reason shows, nothing of the value', () => {
    const raw = 'Hunter2-Short';
    assert.equal(issueOf({ schema: z.string().min(32), secret: true }, raw), 'is invalid: Too small: expected string to have >=32 characters');
    assert.equal(issueOf({ schema: z3.string().min(32), secret: true }, raw), 'is invalid: String must contain at least 32 character(s)');
    assert.equal(issueOf({ schema: v.pipe(v.string(), v.minLength(32)), secret: true }, raw), 'is invalid: Invalid length: Expected >=32 but received 13');
    assert.equal(issueOf({ schema: type('string >= 32'), secret: true }, raw), 'is invalid: must be at least 32 characters');
  });

  test('a message that quotes the value, with any quotes, loses every quoted segment', () => {
    const raw = 'Hunter2-Secret-Value';
    assert.equal(issueOf({ schema: v.pipe(v.string(), v.email()), secret: true }, raw), 'is invalid: Invalid email: Received ***');
    assert.equal(
      issueOf({ schema: v.pipe(v.string(), v.regex(/^sk_/)), secret: true }, raw),
      'is invalid: Invalid format: Expected /^sk_/ but received ***',
    );
    assert.equal(
      issueOf({ schema: z3.enum(['a', 'b']), secret: true }, raw),
      'is invalid: Invalid enum value. Expected *** | ***, received ***',
    );
    // quoted text that is not the value is masked too: the rule cannot tell them apart
    assert.equal(issueOf({ schema: z.string().startsWith('whsec_'), secret: true }, raw), 'is invalid: Invalid string: must start with ***');
    assert.equal(issueOf({ schema: type("'eu' | 'us'"), secret: true }, raw), 'is invalid: must be *** or ***');
    for (const [quoted, message] of [
      ['“Hunter2-Secret-Value”', 'curly *** quotes'],
      ['`Hunter2-Secret-Value`', 'back *** ticks'],
      ["'Hunter2-Secret-Value'", 'single *** quotes'],
      ['"other text"', 'any *** quotes'],
    ] as const) {
      const words = message.split(' ***');
      const schema = custom(() => ({ issues: [{ message: `${words[0]} ${quoted}${words[1]}` }] }));
      assert.equal(issueOf({ schema, secret: true }, raw), `is invalid: ${message}`);
    }
  });

  test("an apostrophe is not a quote, an escaped quote does not end one, and an unclosed quote runs to the end", () => {
    const raw = 'Hunter2-Secret-Value';
    const say = (message: string) => issueOf({ schema: custom(() => ({ issues: [{ message }] })), secret: true }, raw);
    assert.equal(say("can't be used, it's not a key"), "is invalid: can't be used, it's not a key");
    assert.equal(say("must be 'a key's value' here"), 'is invalid: must be *** here');
    assert.equal(say('got "a \\"quoted\\" word" here'), 'is invalid: got *** here');
    assert.equal(say('got "never closed'), 'is invalid: got ***');
    assert.equal(say('two "a" "b" and "c"'), 'is invalid: two *** *** and ***');
  });

  test('a transformed value is masked, quoted or not', () => {
    const raw = 'Hunter2-Secret-Value';
    // valibot quotes the lowercased value
    assert.equal(
      issueOf({ schema: v.pipe(v.string(), v.toLowerCase(), v.literal('x')), secret: true }, raw),
      'is invalid: Invalid type: Expected *** but received ***',
    );
    // unquoted: every run of 6 characters or more that is also in the value, in any case
    const lower = custom((value) => ({ issues: [{ message: `no user ${String(value).toLowerCase()} here` }] }));
    assert.equal(issueOf({ schema: lower, secret: true }, raw), 'is invalid: no user *** here');
    const upper = custom((value) => ({ issues: [{ message: `no user ${String(value).toUpperCase()} here` }] }));
    assert.equal(issueOf({ schema: upper, secret: true }, raw), 'is invalid: no user *** here');
    const trimmed = custom((value) => ({ issues: [{ message: `bad ${String(value).trim()}!` }] }));
    assert.equal(issueOf({ schema: trimmed, secret: true }, `  ${raw}  `), 'is invalid: bad ***!');
    const piece = custom((value) => ({ issues: [{ message: `starts with ${String(value).slice(0, 9)} and ends with ${String(value).slice(-7)}` }] }));
    assert.equal(issueOf({ schema: piece, secret: true }, raw), 'is invalid: starts with *** and ends with ***');
  });

  test('a list item of a secret, split by the schema', () => {
    const raw = 'admin@example.com,Hunter2-Not-An-Email,ops@example.com';
    assert.equal(
      issueOf(
        {
          schema: v.pipe(v.string(), v.transform((s) => s.split(',')), v.array(v.pipe(v.string(), v.email()))),
          secret: true,
        },
        raw,
      ),
      'is invalid: Invalid email: Received *** (at [1])',
    );
    const items = z
      .string()
      .transform((s) => s.split(','))
      .pipe(z.array(z.email()));
    assert.equal(issueOf({ schema: items, secret: true }, raw), 'is invalid: Invalid email address (at [1])');
    // a short item (under 6 characters) that the message repeats unquoted is not caught: see the README's limit
    const short = custom((value) => ({ issues: [{ message: `item ${String(value).split(',')[1]} is bad` }] }));
    assert.equal(issueOf({ schema: short, secret: true }, 'aaaaaaaa,bcd,eeeeeeee'), 'is invalid: item bcd is bad');
  });

  test('a path key from the value is masked like any text', () => {
    const raw = 'Hunter2-Secret-Value';
    const keyed = custom(() => ({ issues: [{ message: 'is not allowed', path: ['tokens', raw, 0] }] }));
    assert.equal(issueOf({ schema: keyed, secret: true }, raw), 'is invalid: is not allowed (at tokens[***][0])');
  });

  test('a number is masked as the library prints it, not only as written', () => {
    // valibot and arktype echo a parsed number unquoted: "00123" comes back as 123
    const atLeast = v.pipe(v.string(), v.transform(Number), v.minValue(1000));
    assert.equal(issueOf({ schema: atLeast, secret: true }, '00123'), 'is invalid: Invalid value: Expected >=1000 but received ***');
    // arktype 3's number messages say the bound, not the value
    const ark = type('string').pipe((text) => Number(text), type('number <= 5'));
    assert.equal(issueOf({ schema: ark, secret: true }, '0123'), 'is invalid: must be at most 5');
    // as a token only: inside another number it is another number, and next to a letter it hides the message
    const echo = (message: string): StandardSchemaV1 => custom(() => ({ issues: [{ message }] }));
    assert.equal(issueOf({ schema: echo('must be at least 1000 (was 123.5)'), secret: true }, ' 0123.50 '), 'is invalid: must be at least 1000 (was ***)');
    assert.equal(issueOf({ schema: echo('got 123, limit 1234 or -123'), secret: true }, '0123'), 'is invalid: got ***, limit 1234 or -***');
    assert.equal(issueOf({ schema: echo('got x123'), secret: true }, '0123'), HIDDEN);
    assert.equal(issueOf({ schema: echo('got 1000'), secret: true }, '1e3'), 'is invalid: got ***');
    // a list item of a secret, too
    assert.equal(
      issueOf({ type: 'list', item: v.pipe(v.string(), v.transform(Number), v.minValue(1000)), secret: true }, '5000,0042'),
      'item 2 is invalid: Invalid value: Expected >=1000 but received ***',
    );
  });

  test('a parser that throws with the value in its message', () => {
    const raw = 'tok_Hunter2SecretValue';
    assert.equal(issueOf({ parser: throwing((value) => `bad token ${value}`), secret: true }, raw), 'is invalid: bad token ***');
    assert.equal(issueOf({ parser: throwing((value) => `bad token ${JSON.stringify(value)}`), secret: true }, raw), 'is invalid: bad token ***');
    assert.equal(issueOf({ parser: throwing((value) => `prefix ${value.slice(0, 10)} unknown`), secret: true }, raw), 'is invalid: prefix *** unknown');
    // the value as a whole is masked at any length, in any case
    assert.equal(issueOf({ parser: throwing((value) => `${value.toUpperCase()} is bad`), secret: true }, 'abc'), 'is invalid: *** is bad');
    // but a short value inside a word would show through its mask (`Inv***lid`): the message is hidden
    assert.equal(issueOf({ parser: throwing(() => 'Invalid email'), secret: true }, 'e'), HIDDEN);
    assert.equal(issueOf({ parser: throwing(() => 'not a token: abcdef'), secret: true }, 'abc'), HIDDEN);
    assert.equal(issueOf({ parser: throwing(() => 'not (abc)'), secret: true }, 'abc'), 'is invalid: not (***)');
    // a schema's validate that throws is read the same way
    const thrown = custom((value) => {
      throw new Error(`cannot read ${String(value)}`);
    });
    assert.equal(issueOf({ schema: thrown, secret: true }, raw), 'is invalid: cannot read ***');
  });

  test('a value with credentials', () => {
    const raw = 'postgres://app:hunter2pass@db.internal:5432/app';
    const connect = throwing((value) => {
      const url = new URL(value);
      return `cannot log in as ${url.username} with ${url.password} to ${url.hostname} (${value})`;
    });
    // "app" is under 6 characters and is in the value elsewhere too: a word, kept; the rest is masked
    assert.equal(issueOf({ parser: connect, secret: true }, raw), 'is invalid: cannot log in as app with *** to *** (***)');
    assert.equal(issueOf({ schema: v.pipe(v.string(), v.email()), secret: true }, raw), 'is invalid: Invalid email: Received ***');
  });

  test('a message that is only the value, or no message, reads as hidden', () => {
    const raw = 'Hunter2-Secret-Value';
    assert.equal(issueOf({ parser: throwing((value) => value), secret: true }, raw), HIDDEN);
    assert.equal(issueOf({ parser: throwing((value) => ` "${value}" `), secret: true }, raw), HIDDEN);
    assert.equal(issueOf({ parser: throwing(() => ''), secret: true }, raw), HIDDEN);
    const nothing = (): never => {
      throw undefined;
    };
    assert.equal(issueOf({ parser: nothing, secret: true }, raw), HIDDEN);
    assert.equal(issueOf({ schema: custom(() => ({ issues: [{ message: '' }] })), secret: true }, raw), HIDDEN);
  });

  test('the message is kept on one line and cut at 160 characters, by code point', () => {
    const raw = 'Hunter2-Secret-Value';
    const say = (message: string) => issueOf({ schema: custom(() => ({ issues: [{ message }] })), secret: true }, raw);
    assert.equal(say('first\nsecond\tthird'), 'is invalid: first second\\u0009third');
    const long = say(`${'é'.repeat(150)} "${raw}" ${'ü'.repeat(50)}`);
    assert.equal(long, `is invalid: ${'é'.repeat(150)} *** ${'ü'.repeat(5)}…`);
    // a mask is not cut in half: it goes, and the text ends with …
    assert.equal(say(`${'x'.repeat(158)} "${raw}" tail`), `is invalid: ${'x'.repeat(158)} …`);
    assert.equal(say('x'.repeat(160)), `is invalid: ${'x'.repeat(160)}`);
    assert.equal(say(`a${'😀'.repeat(160)}`), `is invalid: a${'😀'.repeat(159)}…`);
    // a message without a letter or digit outside its masks says nothing
    assert.equal(say(`😀 "${raw}" !`), HIDDEN);
  });

  test('a mask never splits a surrogate pair', () => {
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    const say = (message: string, raw: string) => issueOf({ schema: custom(() => ({ issues: [{ message }] })), secret: true }, raw);
    // the message's 🨀 (U+1FA00) and the value's 😀 (U+1F600) share their second half, which starts a masked piece
    const start = say('x\u{1FA00}cdefghy', 'key\u{1F600}cdefgh');
    assert.equal(start, 'is invalid: x***y');
    // a value that ends in half a pair (only a hand-made one can): the mask takes the whole pair
    const end = say('xabcdef\u{1F600}y', 'zabcdef\ud83d');
    assert.equal(end, 'is invalid: x***y');
    for (const message of [start, end]) assert.ok(!lone.test(message), `a lone surrogate in ${JSON.stringify(message)}`);
  });

  test('a value over 4096 characters, or a message over 65536, is not searched: the message is hidden', () => {
    const schema = custom(() => ({ issues: [{ message: 'Too long' }] }));
    assert.equal(issueOf({ schema, secret: true }, 'h'.repeat(4096)), 'is invalid: Too long');
    assert.equal(issueOf({ schema, secret: true }, 'h'.repeat(4097)), HIDDEN);
    const huge = custom(() => ({ issues: [{ message: 'y'.repeat(65_537) }] }));
    assert.equal(issueOf({ schema: huge, secret: true }, 'hunter2'), HIDDEN);
  });

  test('making a message safe takes linear time', () => {
    const raw = `${'a'.repeat(4000)}b`;
    for (const message of [
      'a'.repeat(65_536),
      `${'"a'.repeat(32_768)}`,
      `${"'a ".repeat(21_845)}`,
      '\\'.repeat(65_536),
      'é'.repeat(65_536),
    ]) {
      const schema = custom(() => ({ issues: [{ message }] }));
      const start = performance.now();
      envError(() => parseEnv({ A: { schema, secret: true } }, { env: { A: raw } }));
      assert.ok(performance.now() - start < 500, 'too slow');
    }
  });

  test("an async schema's issue is unchanged", () => {
    const schema: StandardSchemaV1 = { '~standard': { version: 1, vendor: 'test', validate: () => Promise.resolve({ value: 1 }) } };
    assert.equal(issueOf({ schema, secret: true }, 'hunter2'), 'has a schema that returned a promise (an async schema, or a function in it that threw); only synchronous schemas are supported');
  });

  test('without secret, the message is shown as before', () => {
    const err = envError(() =>
      parseEnv({ A: v.pipe(v.string(), v.email()), B: { parser: throwing((value) => `bad: ${value}`) } }, { env: { A: 'hunter2', B: 'hunter2' } }),
    );
    assert.deepEqual(err.issues, [
      { name: 'A', message: '"hunter2": Invalid email: Received "hunter2"' },
      { name: 'B', message: '"hunter2": bad: hunter2' },
    ]);
  });
});

// Every case's output is searched for the secret and for every 6-character piece of it, in any case and JSON-escaped:
// the error's message, stack, issues, cause and what util.inspect shows. The reason must show, so the test is not
// passed by hiding everything.
describe('no output contains a secret or any 6-character piece of it', () => {
  const secrets = [
    'Hunter2-Secret-Value-9137',
    'sk_live_51HxQ"quoted\\path',
    'postgres://app:hunter2pass@db.internal:5432/app',
    'Ünïcödé-sëcrét-välue-😀😀',
    'aa@example.com,Hunter2-Not-An-Email,bb@example.com',
  ];
  const schemas: Array<[label: string, schema: StandardSchemaV1, reason: RegExp]> = [
    ['zod 4 min', z.string().min(64), /^is invalid: Too small/],
    ['zod 4 email', z.email(), /^is invalid: Invalid email address$/],
    ['zod 4 regex', z.string().regex(/^xyz$/), /^is invalid: Invalid string: must match pattern/],
    ['zod 4 lowercase literal', z.string().toLowerCase().pipe(z.literal('x')), /^is invalid: Invalid input: expected \*\*\*$/],
    ['zod 4 split emails', z.string().transform((s) => s.split(',')).pipe(z.array(z.email())), /^is invalid: Invalid email address \(at \[\d\]\)$/],
    ['zod 3 min', z3.string().min(64), /^is invalid: String must contain at least 64 character\(s\)$/],
    ['zod 3 enum', z3.enum(['a', 'b']), /^is invalid: Invalid enum value\. Expected \*\*\* \| \*\*\*, received \*\*\*$/],
    ['zod 3 email', z3.string().email(), /^is invalid: Invalid email$/],
    ['valibot min', v.pipe(v.string(), v.minLength(64)), /^is invalid: Invalid length: Expected >=64 but received \d+$/],
    ['valibot email', v.pipe(v.string(), v.email()), /^is invalid: Invalid email: Received \*\*\*$/],
    ['valibot picklist', v.picklist(['a', 'b']), /^is invalid: Invalid type: Expected \(\*\*\* \| \*\*\*\) but received \*\*\*$/],
    ['valibot lowercase literal', v.pipe(v.string(), v.toLowerCase(), v.literal('x')), /^is invalid: Invalid type: Expected \*\*\* but received \*\*\*$/],
    [
      'valibot split emails',
      v.pipe(v.string(), v.transform((s) => s.split(',')), v.array(v.pipe(v.string(), v.email()))),
      /^is invalid: Invalid email: Received \*\*\* \(at \[\d\]\)$/,
    ],
    ['arktype min', type('string >= 64'), /^is invalid: must be at least 64 characters$/],
    ['arktype email', type('string.email'), /^is invalid: must be an email address$/],
    ['arktype literal', type("'eu' | 'us'"), /^is invalid: must be \*\*\* or \*\*\*$/],
    ['arktype split emails', type('string').pipe((s) => s.split(','), type('string.email[]')), /^is invalid: must be an email address \(at \[\d\]\)$/],
  ];
  const parsers: Array<[label: string, parser: (value: string) => unknown, reason: RegExp]> = [
    ['value in the message', throwing((value) => `cannot use ${value} here`), /^is invalid: cannot use \*\*\* here$/],
    ['JSON-quoted value', throwing((value) => `bad ${JSON.stringify(value)}`), /^is invalid: bad \*\*\*$/],
    ['upper-cased value', throwing((value) => `BAD ${value.toUpperCase()}!`), /^is invalid: BAD \*\*\*!$/],
    ['pieces of the value', throwing((value) => `${value.slice(0, 9)} … ${value.slice(-8)} is bad`), /^is invalid: \*\*\* … \*\*\* is bad$/],
    ['the value across lines', throwing((value) => `bad\n${value.slice(0, 10)}\r\n${value.slice(10)}\n!`), /^is invalid: bad \*\*\* \*\*\* !$/],
    ['quoted pieces', throwing((value) => `see '${value.slice(2, 5)}' and "${value.slice(7, 9)}"`), /^is invalid: see \*\*\* and \*\*\*$/],
  ];

  for (const secret of secrets) {
    // A `"` in a value that a message shows without escaping it opens a quote that is not closed: it runs to the end,
    // so only the text up to the first mask is certain.
    const expected = (reason: RegExp): RegExp => {
      const mask = reason.source.indexOf('\\*\\*\\*');
      return secret.includes('"') && mask >= 0 ? new RegExp(reason.source.slice(0, mask + 6)) : reason;
    };
    test(JSON.stringify(secret), () => {
      for (const [label, schema, reason] of schemas) {
        const err = envError(() => parseEnv({ A: { schema, secret: true } }, { env: { A: secret } }));
        assertNoPiece(err, secret);
        assert.match(err.issues[0]!.message, expected(reason), `${label}: ${err.issues[0]!.message}`);
      }
      for (const [label, parser, reason] of parsers) {
        const err = envError(() => parseEnv({ A: { parser, secret: true } }, { env: { A: secret } }));
        assertNoPiece(err, secret);
        assert.match(err.issues[0]!.message, expected(reason), `${label}: ${err.issues[0]!.message}`);
      }
      for (const def of [{ type: 'port' }, { type: 'url', protocols: ['https'] }, { type: 'json' }, { type: 'enum', values: ['a'] }]) {
        const err = envError(() => parseEnv({ A: { ...def, secret: true } } as EnvDefinition, { env: { A: secret } }));
        assertNoPiece(err, secret);
        assert.match(err.issues[0]!.message, /^is not /, JSON.stringify(def));
      }
    });
  }
});
