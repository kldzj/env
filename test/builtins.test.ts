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
  // surrounding whitespace is trimmed, as for every built-in type
  accept(t('url'), '\t https://example.com \r\n', 'https://example.com');
  // not normalised: the parser encodes é and decodes %41, the value stays as given
  accept(t('url'), 'https://example.com/café', 'https://example.com/café');
  accept(t('url'), 'https://exa%41mple.com', 'https://exa%41mple.com');
  // a scheme without a host of its own needs none
  accept(t('url'), 'postgres://', 'postgres://');
  accept(t('url'), 'file:///etc/hosts', 'file:///etc/hosts');
  accept(t('url'), 's3://bucket/key', 's3://bucket/key');
  // the parser takes these: ports 0 and 65535, leading zeros, an empty port, a % in another scheme's host
  for (const raw of ['http://x:0', 'http://x:65535', 'http://x:00080', 'postgres://db:/app', 'postgres://db%x/app']) {
    accept(t('url'), raw, raw);
  }
});

test('url rejects whitespace and control characters inside, which the parser would encode or drop', () => {
  const cases: Array<[raw: string, found: string]> = [
    // the parser encodes a space in a path, and fails on one in a host
    ['https://example.com/a b', 'a space'],
    ['http://exa mple.com', 'a space'],
    ['s3://bucket name/key', 'a space'],
    // the parser drops tabs and line breaks: these would pass as https://example.com
    ['https://exa\tmple.com', 'a tab'],
    ['ht\ttps://example.com', 'a tab'],
    ['https://example.com/a\nb', 'a line break'],
    ['https://exa\r\nmple.com', 'a line break'],
    ['https://example.com/a\u2028b', 'a line break'],
    // other whitespace, as trim() knows it: a no-break space, an ideographic space; a byte order mark has no width
    ['https://example.com/a\u00a0b', 'a space'],
    ['https://example.com/a\u3000b', 'a space'],
    ['https://exa\ufeffmple.com', 'an invisible character'],
    // C0 controls, DEL and C1 controls
    ['https://example.com/a\u0000b', 'a control character'],
    ['https://example.com/a\u001bb', 'a control character'],
    ['https://example.com/a\fb', 'a control character'],
    ['https://example.com/a\vb', 'a control character'],
    ['https://example.com/a\u007fb', 'a control character'],
    ['https://example.com/a\u0085b', 'a control character'],
    // checked before the form, so a space in what would be the scheme is named too
    ['https :// example.com', 'a space'],
    ['two words', 'a space'],
    // the first one found is named
    ['https://a\tb c', 'a tab'],
  ];
  for (const [raw, found] of cases) reject(t('url'), raw, `${JSON.stringify(raw)} is not a valid URL: it contains ${found}`);
  // the parser encodes a space in a password, but the app gets the value as given
  reject(t('url'), 'postgres://app:hunter 2@db/app', '"postgres://***@db/app" is not a valid URL: it contains a space');
  // the protocol check still comes first
  reject({ type: 'url', protocols: ['https'] }, 'http://a b', '"http://a b" is not an https URL');
  reject({ type: 'url', protocols: ['https'] }, 'https://a b', '"https://a b" is not a valid URL: it contains a space');
});

const NOT_THE_FORM = 'is not a URL: it needs a scheme and //, as in https://example.com';

test('url says what it accepts, true for each input', () => {
  // no scheme, or a scheme without //
  for (const raw of ['localhost:3000', 'example.com', 'javascript:alert(1)', 'https:example.com', '//example.com', 'db.internal:5432']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} ${NOT_THE_FORM}`);
  }
  reject(t('url'), 'app:hunter2@db:5432/app', `"***@db:5432/app" ${NOT_THE_FORM}`);
  // shown as it is: an address, not a user and a password
  reject(t('url'), 'mailto:a@b.c', `"mailto:a@b.c" ${NOT_THE_FORM}`);
  // http and https without a host
  for (const raw of ['http://', 'https://', 'HTTPS://', 'http://?q', 'http:///', 'https://:443', 'http://:x']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} is not a URL: http and https need a host`);
  }
  reject(t('url'), 'http://user@', '"http://***@" is not a URL: http and https need a host');
  reject(t('url'), 'ws://', '"ws://" is not a URL: ws and wss need a host');
  reject(t('url'), 'ftp://', '"ftp://" is not a URL: ftp needs a host');
});

test('an invalid url says which part is wrong', () => {
  const invalid = (raw: string, why: string, shown = JSON.stringify(raw)): void =>
    reject(t('url'), raw, `${shown} is not a valid URL: ${why}`);
  // the port
  const PORT = 'the port must be a number from 0 to 65535';
  for (const raw of ['http://x:99999', 'http://x:65536', 'http://x:8o', 'http://x:-1', 'http://x:80:90', 'http://[::1]:99999', 'wss://h:1234567/x']) {
    invalid(raw, PORT);
  }
  invalid('postgres://app:hunter2@db:99999/app', PORT, '"postgres://***@db:99999/app"');
  // a character that a host cannot contain, as given or percent-encoded (a special scheme's host is decoded first)
  const HOST = 'the host contains a character that is not allowed';
  for (const raw of [
    'http://exa<mple.com',
    'http://exa|mple.com',
    'http://exa^mple.com',
    'http://a]b',
    'http://a[b:c]d',
    'http://exa%mple.com',
    'http://exa%20mple.com',
    'http://ex%2Fample.com',
    'http://%5B::1%5D',
    'postgres://db|x/app',
    'postgres://db\\x/app',
    'http://[::1]x',
    // a file URL has no user, password or port
    'file://h:80/x',
    'file://[::1]:80/x',
  ]) {
    invalid(raw, HOST);
  }
  invalid('file://user@host/x', HOST, '"file://***@host/x"');
  // an IPv6 address
  invalid('http://[::1', 'the IPv6 address has no closing ]');
  invalid('postgres://app:hunter2@[::1/app', 'the IPv6 address has no closing ]', '"postgres://***@[::1/app"');
  invalid('http://[::g]', 'the host is not a valid IPv6 address');
  invalid('postgres://[1:2:3]/app', 'the host is not a valid IPv6 address');
  // a special scheme's host that ends in a number is read as an IPv4 address
  const IPV4 = 'the host ends in a number but is not a valid IPv4 address';
  for (const raw of ['http://192.168.1.256', 'http://1.2.3.4.5', 'http://example.123', 'http://a.08', 'http://1.2.3.%32%35%36']) {
    invalid(raw, IPV4);
  }
  // one that is not a domain name for the parser either
  for (const raw of ['http://ex\ufffdample.com', 'http://%ff.com', 'http://\uff1cx.com']) invalid(raw, 'the host is not a valid domain name');
  // a user or a port, but no host: another scheme needs a host then
  invalid('postgres://:5432/app', 'the host is missing');
  invalid('postgres://app:hunter2@/app', 'the host is missing', '"postgres://***@/app"');
  invalid('postgres://app:hunter2@:5432/app', 'the host is missing', '"postgres://***@:5432/app"');
  // a /, ? or # in a password ends the user and password early, and the parser reads the rest as a host and port
  const PASSWORD = 'a /, ? or # in the password must be percent-encoded';
  // a generated password can hold several: 'ab/c+d/e=='
  const passwords = ['postgres://app:abc/def@db:5432/app', 'postgres://app:pa#ss@db/app', 'redis://:pa/ss@cache:6379'];
  for (const raw of [...passwords, 'redis://:ab/c+d/e==@cache']) {
    invalid(raw, PASSWORD, JSON.stringify(raw.replace(/\/\/.*@/, '//***@')));
  }
  // in http, https, ws, wss and ftp a backslash ends them too
  const SPECIAL_PASSWORD = 'a /, \\, ? or # in the password must be percent-encoded';
  for (const raw of ['http://:12/ss@host', 'https://app:p\\ss@db/app', 'wss://u:p\\ss@h/x', 'ftp://u:p\\ss@h:21/x']) {
    invalid(raw, SPECIAL_PASSWORD, JSON.stringify(raw.replace(/\/\/.*@/, '//***@')));
  }
  invalid('http://:p\\ss@h', SPECIAL_PASSWORD, '"http://***@h"');
});

test('an @ in a path or query is not taken for a password', () => {
  // the value is still shown masked up to its last @, as any value with credentials might be
  const invalid = (raw: string, why: string): void => reject(t('url'), raw, `${JSON.stringify(raw.replace(/\/\/.*@/, '//***@'))} ${why}`);
  invalid('https://example.com:99999/?email=a@b.co', 'is not a valid URL: the port must be a number from 0 to 65535');
  invalid('https://registry.example.com:4873a/@kldzj/env', 'is not a valid URL: the port must be a number from 0 to 65535');
  invalid('https://mastodon<.example:8443/@alice/123', 'is not a valid URL: the host contains a character that is not allowed');
  invalid('https://:8443/@alice/123', 'is not a URL: http and https need a host');
});

test('a connection string with several hosts says so', () => {
  const SEVERAL = 'is not a valid URL: it lists more than one host';
  for (const [raw, shown] of [
    ['mongodb://user:pass@mongo1:27017,mongo2:27017,mongo3:27017/db?replicaSet=rs0', '"mongodb://***@mongo1:27017,mongo2:27017,…"'],
    ['postgresql://u:p@host1:5432,host2:5433/db', '"postgresql://***@host1:5432,host2:5433/d…"'],
    ['redis-sentinel://:pw@s1:26379,s2:26379/mymaster', '"redis-sentinel://***@s1:26379,s2:26379/m…"'],
    ['postgres://[::1]:5432,[::2]:5432/db', '"postgres://[::1]:5432,[::2]:5432/db"'],
    ['postgres://[::1],[::2]/db', '"postgres://[::1],[::2]/db"'],
    ['kafka://b1:9092,b2:9092', '"kafka://b1:9092,b2:9092"'],
  ] as const) {
    reject(t('url'), raw, `${shown} ${SEVERAL}`);
  }
  // the parser takes a comma inside a host, as rc.2 did: hosts listed without their ports pass
  accept(t('url'), 'mongodb://db1,db2/app', 'mongodb://db1,db2/app');
  accept(t('url'), 'mongodb://u:p@h1,h2:27017/db', 'mongodb://u:p@h1,h2:27017/db');
  // libpq's socket form has a user and no host
  reject(t('url'), 'postgresql://user@/db?host=/var/run/postgresql', '"postgresql://***@/db?host=/var/run/postg…" is not a valid URL: the host is missing');
});

test('an IPv6 address without its brackets says so', () => {
  const BRACKETS = 'is not a valid URL: an IPv6 address must be in square brackets';
  // ':::5432' is how ss and netstat print [::]:5432
  for (const raw of ['postgres://::1:5432/db', 'http://2001:db8::1/', 'http://fe80:0:0:0:0:0:0:1/x', 'postgres://:::5432/db']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} ${BRACKETS}`);
  }
  reject(t('url'), 'postgres://u:p@fe80::1:5432/db', `"postgres://***@fe80::1:5432/db" ${BRACKETS}`);
  // in brackets it passes; a host with a bad port is still a port, and colons alone are no address
  accept(t('url'), 'http://[2001:db8::1]:8080/', 'http://[2001:db8::1]:8080/');
  reject(t('url'), 'postgres://::::/db', '"postgres://::::/db" is not a valid URL: the host is missing');
  reject(t('url'), 'http://a:b:c', '"http://a:b:c" is not a valid URL: the port must be a number from 0 to 65535');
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
  reject(web, 'https:example.com', `"https:example.com" ${NOT_THE_FORM}`);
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
