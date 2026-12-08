import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { builtinCheck, type BuiltinTypeName } from '../src/builtins';

type Def = Parameters<typeof builtinCheck>[0];

function accept(def: Def, raw: string, expected: unknown): void {
  assert.deepEqual(builtinCheck(def)(raw), { ok: true, value: expected }, `${def.type} ${JSON.stringify(raw)}`);
}

function reject(def: Def, raw: string, message: string): void {
  assert.deepEqual(builtinCheck(def)(raw), { ok: false, message }, `${def.type} ${JSON.stringify(raw)}`);
}

const t = (type: BuiltinTypeName): Def => ({ type });

test('string keeps the value untouched', () => {
  accept(t('string'), '  a ', '  a ');
});

test('number', () => {
  for (const [raw, value] of [['42', 42], [' -1.5 ', -1.5], ['.5', 0.5], ['1e3', 1000], ['+7', 7]] as const) {
    accept(t('number'), raw, value);
  }
  for (const raw of ['0x10', 'Infinity', 'NaN', '1,5', ' ', '1e400']) {
    reject(t('number'), raw, `${JSON.stringify(raw)} is not a number`);
  }
});

test('integer', () => {
  accept(t('integer'), '-12', -12);
  accept(t('integer'), '9007199254740991', 9007199254740991);
  reject(t('integer'), '1.5', '"1.5" is not an integer');
  reject(t('integer'), '9007199254740992', '"9007199254740992" is not an integer');
  reject(t('integer'), '9'.repeat(400), `"${'9'.repeat(40)}…" is not an integer`);
  reject(t('port'), '9'.repeat(400), `"${'9'.repeat(40)}…" is not a port (1–65535)`);
});

test('boolean', () => {
  for (const raw of ['TRUE', '1', 'yes', 'On']) accept(t('boolean'), raw, true);
  for (const raw of ['false', '0', 'no', 'off']) accept(t('boolean'), raw, false);
  reject(t('boolean'), 'maybe', '"maybe" is not a boolean (true/false, 1/0, yes/no, on/off)');
});

test('port', () => {
  accept(t('port'), '1', 1);
  accept(t('port'), '65535', 65535);
  for (const raw of ['0', '65536', '80a', '80.5']) {
    reject(t('port'), raw, `${JSON.stringify(raw)} is not a port (1–65535)`);
  }
});

test('url accepts scheme://… and returns it as given', () => {
  accept(t('url'), 'https://example.com', 'https://example.com');
  accept(t('url'), 'postgres://u@h:5432/db', 'postgres://u@h:5432/db');
  accept(t('url'), ' HTTP://X.com ', 'HTTP://X.com');
  // not normalised: the parser percent-encodes the space, the value stays as given
  accept(t('url'), 'https://ok.com/x y', 'https://ok.com/x y');
  // a scheme without a host of its own needs none
  accept(t('url'), 'postgres://', 'postgres://');
  accept(t('url'), 'file:///etc/hosts', 'file:///etc/hosts');
  accept(t('url'), 's3://bucket/key', 's3://bucket/key');
});

test('url says what it accepts, true for each input', () => {
  // no scheme://, also when there is a scheme
  for (const raw of ['localhost:3000', 'example.com', 'javascript:alert(1)', 'https:example.com', '//example.com']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} is not a URL of the form scheme://…`);
  }
  // shown as it is: an address, not a user and a password
  reject(t('url'), 'mailto:a@b.c', '"mailto:a@b.c" is not a URL of the form scheme://…');
  // http and https without a host
  for (const raw of ['http://', 'https://', 'HTTPS://', 'http://?q', 'http:///', 'https://:443']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} is not a URL: http and https need a host`);
  }
  reject(t('url'), 'http://user@', '"http://***@" is not a URL: http and https need a host');
  reject(t('url'), 'ws://', '"ws://" is not a URL: ws and wss need a host');
  reject(t('url'), 'ftp://', '"ftp://" is not a URL: ftp needs a host');
  // a host or port the parser rejects
  for (const raw of ['http://exa mple.com', 'http://x:99999', 'postgres://[::1']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} is not a valid URL`);
  }
});

test('url with protocols accepts only those schemes, in any case', () => {
  const web: Def = { type: 'url', protocols: ['http', 'https'] };
  accept(web, 'https://example.com', 'https://example.com');
  accept(web, 'HTTP://example.com', 'HTTP://example.com');
  accept({ type: 'url', protocols: ['HTTPS'] }, 'https://x.dev', 'https://x.dev');
  for (const raw of ['ftp://x', 'javascript:alert(1)', 'example.com', 'localhost:3000']) {
    reject(web, raw, `${JSON.stringify(raw)} is not an http or https URL`);
  }
  // an allowed scheme still needs the form and, for http, a host
  reject(web, 'https:example.com', '"https:example.com" is not a URL of the form scheme://…');
  reject(web, 'https://', '"https://" is not a URL: http and https need a host');
  // one, two, three or more schemes; "a" or "an" as the first one is said
  reject({ type: 'url', protocols: ['https'] }, 'http://x', '"http://x" is not an https URL');
  reject({ type: 'url', protocols: ['http', 'https', 'ws'] }, 'ftp://x', '"ftp://x" is not an http, https or ws URL');
  reject({ type: 'url', protocols: ['ws', 'wss'] }, 'http://x', '"http://x" is not a ws or wss URL');
  reject({ type: 'url', protocols: ['postgres', 'postgresql'] }, 'mysql://x', '"mysql://x" is not a postgres or postgresql URL');
  reject({ type: 'url', protocols: ['amqp'] }, 'http://x', '"http://x" is not an amqp URL');
  reject({ type: 'url', protocols: ['redis', 'rediss'] }, 'http://x', '"http://x" is not a redis or rediss URL');
  reject({ type: 'url', protocols: ['ldap'] }, 'http://x', '"http://x" is not an ldap URL');
  reject({ type: 'url', protocols: ['s3'] }, 'http://x', '"http://x" is not an s3 URL');
  reject({ type: 'url', protocols: ['mysql'] }, 'http://x', '"http://x" is not a mysql URL');
});

test('enum', () => {
  const def: Def = { type: 'enum', values: ['debug', 'info'] };
  accept(def, 'info', 'info');
  accept(def, ' info\n', 'info');
  reject(def, 'INFO', '"INFO" is not one of debug, info');
  reject(def, ' INFO ', '" INFO " is not one of debug, info');
});

test('list and array split, trim and drop empties', () => {
  accept(t('list'), ' a, b ,,c ', ['a', 'b', 'c']);
  accept(t('array'), ' a, b ,,c ', ['a', 'b', 'c']);
  accept({ type: 'list', separator: ';' }, 'a;b', ['a', 'b']);
});

test('json', () => {
  accept(t('json'), '{"a":1}', { a: 1 });
  accept(t('json'), '3', 3);
  reject(t('json'), '{', 'is not valid JSON');
  reject(t('json'), '{"password":"hunter2"', 'is not valid JSON');
});

test('long values are truncated in messages', () => {
  const raw = 'x'.repeat(50);
  reject(t('number'), raw, `"${'x'.repeat(40)}…" is not a number`);
});

test('a url protocols that is not a non-empty array of scheme names is a definition error', () => {
  const message = "protocols must be a non-empty array of scheme names without ':', such as ['http', 'https']";
  const holed = [, 'https'];
  for (const protocols of [[], 'https', ['https:'], ['https://'], [''], ['1http'], ['ht tp'], [1], [null], {}, null, holed]) {
    assert.throws(() => builtinCheck({ type: 'url', protocols } as never), { name: 'TypeError', message }, JSON.stringify(protocols));
  }
  // undefined counts as absent
  accept({ type: 'url', protocols: undefined }, 'ftp://x', 'ftp://x');
  // scheme names as RFC 3986 has them: a letter, then letters, digits, +, - and .
  accept({ type: 'url', protocols: ['svn+ssh', 'coap.tcp', 'web-x'] }, 'svn+ssh://h/r', 'svn+ssh://h/r');
});

test('bad definitions throw TypeError', () => {
  assert.throws(() => builtinCheck({ type: 'nope' as never }), { name: 'TypeError', message: 'unknown type "nope"' });
  assert.throws(() => builtinCheck({ type: 'enum' }), { name: 'TypeError', message: 'enum needs a non-empty values array' });
  assert.throws(() => builtinCheck({ type: 'enum', values: [] }), {
    name: 'TypeError',
    message: 'enum needs a non-empty values array',
  });
});
