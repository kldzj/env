import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { BROWSER_MESSAGE, EnvError, formatValue, redactSecrets, redactValue } from '../src/errors';
import { isStandardSchema } from '../src/standard-schema';

test('one issue: singular header, aligned line', () => {
  const e = new EnvError([{ name: 'PORT', message: '"80a" is not a port (1–65535)' }]);
  assert.equal(e.message, '1 environment variable is invalid:\n  PORT  "80a" is not a port (1–65535)');
  assert.equal(e.name, 'EnvError');
  assert.ok(e instanceof Error);
  assert.ok(Object.isFrozen(e.issues));
});

test('several issues: plural header, names padded to the longest', () => {
  const e = new EnvError([
    { name: 'DATABASE_URL', message: 'is missing' },
    { name: 'PORT', message: 'x' },
  ]);
  assert.equal(
    e.message,
    '2 environment variables are invalid:\n  DATABASE_URL  is missing\n  PORT          x',
  );
});

test('definition issues use their own header', () => {
  const e = new EnvError([{ name: 'A', message: 'has unknown type "nope"' }], 'definition');
  assert.equal(e.message, '1 environment variable definition is invalid:\n  A  has unknown type "nope"');
});

test('a line break in a message becomes one space, so each issue stays on its aligned line', () => {
  const issues = [
    { name: 'START', message: '"x": bad\n  value' },
    { name: 'A', message: 'first\r\nsecond \n\n third\u2028fourth\rfifth' },
    { name: 'EDGES', message: '\n  ends\r\n' },
    { name: 'KEPT', message: 'tab\there,  two spaces' },
  ];
  const e = new EnvError(issues);
  assert.equal(
    e.message,
    [
      '4 environment variables are invalid:',
      '  START  "x": bad value',
      '  A      first second third fourth fifth',
      '  EDGES  ends',
      // other whitespace is kept; a tab is a control character, so it is escaped (see below)
      '  KEPT   tab\\u0009here,  two spaces',
    ].join('\n'),
  );
  // only the rendered message is collapsed; issues keep the text as given
  assert.deepEqual(e.issues, issues);
});

test('other control characters are escaped in the rendered message, never printed raw', () => {
  const issues = [
    { name: 'ESC', message: 'red \u001b[31mtext\u001b[0m' },
    { name: 'NUL', message: 'a\u0000b\u0008c\u007fd' },
    { name: 'C1', message: 'x\u0085y\u009bz\u0080\u009f' },
    { name: 'TAB', message: '\ttab\there\t' },
    { name: 'MIXED', message: 'a\t\nb' },
    { name: 'KEEP', message: 'é — … \u00a0\u00a0 ok \\u001b' },
  ];
  const e = new EnvError(issues);
  assert.equal(
    e.message,
    [
      '6 environment variables are invalid:',
      '  ESC    red \\u001b[31mtext\\u001b[0m',
      '  NUL    a\\u0000b\\u0008c\\u007fd',
      '  C1     x\\u0085y\\u009bz\\u0080\\u009f',
      '  TAB    \\u0009tab\\u0009here\\u0009',
      // a whitespace run holding a line break is still one space, tab included
      '  MIXED  a b',
      // U+00A0 is not a control character; an escape that was already text stays as it is
      '  KEEP   é — … \u00a0\u00a0 ok \\u001b',
    ].join('\n'),
  );
  // issues keep the text as given
  assert.deepEqual(e.issues, issues);
  // the only control characters left are the line breaks between issues
  assert.deepEqual(e.message.match(/[\u0000-\u001f\u007f-\u009f]/g), Array(6).fill('\n'));
});

test('collapsing line breaks and escaping control characters run in linear time', () => {
  for (const message of [
    ' '.repeat(1_000_000),
    ' '.repeat(1_000_000) + '\n',
    'a \n'.repeat(300_000),
    '\u0000'.repeat(1_000_000),
    '\u001b[0m\t'.repeat(200_000),
  ]) {
    const start = performance.now();
    new EnvError([{ name: 'A', message }]);
    assert.ok(performance.now() - start < 500, 'EnvError is too slow');
  }
});

test('browser kind carries only the browser message', () => {
  const e = new EnvError([], 'browser');
  assert.equal(e.message, BROWSER_MESSAGE);
  assert.ok(BROWSER_MESSAGE.startsWith('parseEnv() reads server environment variables and ran in browser code.'));
  assert.deepEqual(e.issues, []);
});

test('formatValue quotes and truncates to 40 characters', () => {
  assert.equal(formatValue('80a'), '"80a"');
  assert.equal(formatValue('x'.repeat(40)), `"${'x'.repeat(40)}"`);
  assert.equal(formatValue('x'.repeat(41)), `"${'x'.repeat(40)}…"`);
});

test('formatValue escapes', () => {
  assert.equal(formatValue('a\nb"c\u0007'), '"a\\nb\\"c\\u0007"');
});

test('formatValue masks credentials', () => {
  const url = formatValue('postgres://admin:hunter2@db:5432/app');
  assert.ok(!url.includes('hunter2') && !url.includes('admin'));
  assert.ok(url.startsWith('"postgres://***@db'));
  assert.ok(!formatValue('admin:hunter2@db:5432').includes('hunter2'));
  assert.equal(formatValue('postgres://u:pa/ss#x@h:5432/db'), '"postgres://***@h:5432/db"');
  assert.equal(formatValue(' postgres://u:p@h/x'), '" postgres://***@h/x"');
  assert.equal(formatValue('admin:pa@ss@db'), '"***@db"');
  assert.equal(formatValue('https://token@host'), '"https://***@host"');
  assert.equal(formatValue('https://u:p@ss@host/x'), '"https://***@host/x"');
  // over-masking is accepted
  assert.equal(formatValue('https://example.com/a@b'), '"https://***@b"');
  // a mailto: address is not a user and password: shown as it is, in any case
  assert.equal(formatValue('mailto:x@y'), '"mailto:x@y"');
  assert.equal(formatValue('MailTo:admin@example.com'), '"MailTo:admin@example.com"');
  assert.equal(formatValue(' mailto:a@b.c'), '" mailto:a@b.c"');
  // but with a ':' between mailto: and the last '@', what follows mailto: is a user and password, in any case and spacing
  assert.equal(formatValue('mailto:user:password@host'), '"mailto:***@host"');
  assert.equal(formatValue('MAILTO:user:password@host'), '"MAILTO:***@host"');
  assert.equal(formatValue(' mailto:user:password@host'), '" mailto:***@host"');
  // also in a list whose later item has credentials: the value is judged as a whole
  assert.equal(formatValue('mailto:a@b.c,app:secret99@db'), '"mailto:***@db"');
  assert.equal(formatValue('app:secret99@db,mailto:a@b.c'), '"***@b.c"');
  // anything else before a ':' and an '@' is still masked
  assert.equal(formatValue('app:secret@db'), '"***@db"');
  assert.equal(formatValue('mailtox:secret@db'), '"***@db"');
  assert.equal(formatValue('xmailto:secret@db'), '"***@db"');
  // no scheme and no ':' before the last '@': unchanged
  assert.equal(formatValue('x@y.com'), '"x@y.com"');
  assert.equal(formatValue('a/b@c'), '"a/b@c"');
});

test('formatValue masks before truncating', () => {
  const out = formatValue(`postgres://user:${'p'.repeat(30)}hunter2@host/db`);
  assert.ok(!out.includes('hunter2') && !out.includes('ppp'));
  assert.equal(out, '"postgres://***@host/db"');
  const longTail = formatValue(`postgres://u:hunter2@${'h'.repeat(60)}`);
  assert.ok(!longTail.includes('hunter2'));
  assert.ok(longTail.endsWith('…"'));
});

test('formatValue runs in linear time', () => {
  for (const input of [':'.repeat(1_000_000), 'a:'.repeat(500_000) + '@']) {
    const start = performance.now();
    formatValue(input);
    assert.ok(performance.now() - start < 500, 'formatValue is too slow');
  }
});

test('isStandardSchema', () => {
  const ok = { '~standard': { version: 1, vendor: 'x', validate: () => ({ value: 1 }) } };
  assert.equal(isStandardSchema(ok), true);
  assert.equal(isStandardSchema(Object.assign(() => {}, ok)), true); // arktype schemas are functions
  assert.equal(isStandardSchema({ '~standard': { version: 2, validate() {} } }), false);
  assert.equal(isStandardSchema({ '~standard': { version: 1, vendor: 'x' } }), false);
  assert.equal(isStandardSchema({ type: 'string' }), false);
  assert.equal(isStandardSchema(null), false);
});

test('redactValue masks the credentials a message echoes', () => {
  const url = 'postgres://admin:hunter2@db/x';
  assert.equal(redactValue(`Received "${url}" twice: ${url}`, url), 'Received "postgres://***@db/x" twice: postgres://***@db/x');
  assert.equal(redactValue('expected a url, was "u:p@h"', 'u:p@h'), 'expected a url, was "***@h"');
  // nothing to hide: the message is returned unchanged
  assert.equal(redactValue('Received "nope"', 'nope'), 'Received "nope"');
  assert.equal(redactValue('no at sign here', 'a:b'), 'no at sign here');
  // an echo that is cut or escaped still loses the credentials only when the span appears verbatim
  assert.equal(redactValue('x', 'postgres://a:b@c'), 'x');
});

test('redactValue leaves a mailto: address alone, and still masks a user:password@', () => {
  const mail = 'mailto:administrator@example.com';
  assert.equal(redactValue(`cannot send to ${mail}`, mail), `cannot send to ${mail}`);
  assert.equal(redactValue('cannot log in as app:hunter2pw@db', 'app:hunter2pw@db'), 'cannot log in as ***@db');
  const login = 'mailto:operator:hunter2pw@mail.example';
  assert.equal(
    redactValue(`cannot send as ${login} (operator, hunter2pw)`, login),
    'cannot send as mailto:***@mail.example (***, ***)',
  );
  const list = 'mailto:a@b.c,app:secret99@db';
  assert.equal(redactValue(`bad list ${list}: secret99`, list), 'bad list mailto:***@db: ***');
});

test('redactValue masks the userinfo before its @, and a short or common piece nowhere else', () => {
  const ssh = 'ssh://git@github.com/kldzj/env.git';
  const masked = redactValue(`github: cannot clone ${ssh} as git`, ssh);
  // "git" is under 6 characters: only its echo before the @ is masked, and the rest of the message stays readable
  assert.equal(masked, 'github: cannot clone ssh://***@github.com/kldzj/env.git as git');
  assert.equal(masked.split('***').length - 1, 1, 'only the userinfo is masked');
  // the password "postgres" also occurs in the scheme, so it is not masked on its own: the scheme stays readable
  const pg = 'postgres://postgres:postgres@localhost/db';
  assert.equal(
    redactValue(`postgres says: ${pg} refused (is postgres running?)`, pg),
    'postgres says: postgres://***@localhost/db refused (is postgres running?)',
  );
  // the whole userinfo is distinctive: masked without its @ too
  assert.equal(redactValue('login postgres:postgres failed', pg), 'login *** failed');
});

test('redactValue masks a distinctive password, userinfo or token wherever the message repeats it', () => {
  const url = 'postgres://admin:hunter2@db/x';
  assert.equal(redactValue('bad password hunter2 (hunter2)', url), 'bad password *** (***)');
  assert.equal(redactValue('cannot log in as admin:hunter2', url), 'cannot log in as ***');
  // the user name is not a credential on its own
  assert.equal(redactValue('user admin is locked', url), 'user admin is locked');
  // a token as the whole userinfo, with no ':'
  const token = 'https://ghp_abcdef123456@github.com/x';
  assert.equal(redactValue('token ghp_abcdef123456 is revoked', token), 'token *** is revoked');
  assert.equal(redactValue(`bad ${token}: ghp_abcdef123456`, token), 'bad https://***@github.com/x: ***');
  // a token-like user name before the ':' of a userinfo with a password
  const pat = 'https://ghp_abcdefghij1234:x-oauth-basic@github.com/o/r';
  assert.equal(redactValue('bad token ghp_abcdefghij1234', pat), 'bad token ***');
  assert.equal(redactValue('bad ghp_abcdefghij1234:x-oauth-basic', pat), 'bad ***');
  // a user of 5 characters is not masked alone, nor is one that also occurs in the host or path
  assert.equal(redactValue('user admin is locked', 'https://admin:longpassword@db/x'), 'user admin is locked');
  assert.equal(redactValue('cannot reach service1', 'https://service1:longpassword@service1.example/x'), 'cannot reach service1');
  assert.equal(redactValue('bad repo-owner', 'https://repo-owner:longpassword@github.com/repo-owner/r'), 'bad repo-owner');
  // a piece that also occurs elsewhere in the value is not masked alone, so the value's readable part stays readable
  const host = 'https://example.com:example.com@example.com/x';
  assert.equal(redactValue('cannot reach example.com', host), 'cannot reach example.com');
  // empty and short passwords are not searched for
  assert.equal(redactValue('bad password pass1', 'postgres://admin:pass1@db/x'), 'bad password pass1');
  assert.equal(redactValue('no password', 'postgres://admin:@db/x'), 'no password');
});

test('redactValue masks overlapping pieces together, so no part of a credential is left', () => {
  // the user is a prefix, or the middle, of the password
  assert.equal(redactValue('pw abcdefXYZ123', 'https://abcdef:abcdefXYZ123@h/x'), 'pw ***');
  assert.equal(redactValue('pw abcdefghXYZ1', 'https://cdefgh:abcdefghXYZ1@h/x'), 'pw ***');
  // the end of one piece overlaps the start of another in the message
  assert.equal(redactValue('see abcdefghi', 'https://abcdef:defghi@h/x'), 'see ***');
  // user equal to password
  assert.equal(redactValue('bad tokentoken', 'https://tokentoken:tokentoken@h/x'), 'bad ***');
  // the JSON-escaped form of an overlapping case
  const raw = 'https://abcdef:abcdef"XYZ1@h/x';
  assert.equal(redactValue(JSON.stringify('pw abcdef"XYZ1'), raw), '"pw ***"');
  // separate occurrences stay separate
  assert.equal(redactValue('abcdef and defghi', 'https://abcdef:defghi@h/x'), '*** and ***');
});

test('redactValue masks a password that runs into the userinfo before its @ as one, keeping the @', () => {
  // the echoes of "secretpw" and of "pwuser1:secretpw@" share "pw": masking the latter first left "secret" showing
  assert.equal(redactValue('secretpwuser1:secretpw@h', 'https://pwuser1:secretpw@h/x'), '***@h');
  // the same, JSON-escaped: the password is secret"pw
  assert.equal(redactValue(JSON.stringify('secret"pwuser1:secret"pw@h'), 'https://pwuser1:secret"pw@h/x'), '"***@h"');
});

test('redactValue masks the JSON-escaped credentials a message quotes, before the @ and alone', () => {
  const url = 'postgres://admin:pa"ss\\word@db/x'; // the password is pa"ss\word
  const quoted = `Received ${JSON.stringify(url)} and ${url}`;
  assert.ok(quoted.includes('admin:pa\\"ss\\\\word@'), 'the message has the escaped form');
  assert.equal(redactValue(quoted, url), 'Received "postgres://***@db/x" and postgres://***@db/x');
  const alone = `bad password ${JSON.stringify('pa"ss\\word')}, user ${JSON.stringify('admin:pa"ss\\word')}`;
  assert.ok(alone.includes('"pa\\"ss\\\\word"'), 'the message has the escaped password');
  assert.equal(redactValue(alone, url), 'bad password "***", user "***"');
});

test('redactValue runs in linear time', () => {
  const raw = `postgres://u:${'a'.repeat(50_000)}b@h/x`;
  for (const message of ['a'.repeat(1_000_000), `${'a'.repeat(50_000)}b@`.repeat(20), 'u:'.repeat(500_000)]) {
    const start = performance.now();
    redactValue(message, raw);
    assert.ok(performance.now() - start < 500, 'redactValue is too slow');
  }
});

test('redactSecrets masks each secret wherever a text quotes it, plain or JSON-escaped', () => {
  assert.equal(redactSecrets('key sk_live_123 (sk_live_123)', ['sk_live_123']), 'key *** (***)');
  // whatever its length: a secret is never shown, even at the cost of a readable message
  assert.equal(redactSecrets('port 5432 or 15432', ['5432']), 'port *** or 1***');
  assert.equal(redactSecrets(`is ${JSON.stringify('pa"ss\\word')}`, ['pa"ss\\word']), 'is "***"');
  // a URL's credentials too, as redactValue finds them
  const url = 'postgres://admin:hunter2pass@db/x';
  assert.equal(redactSecrets(`password hunter2pass, url ${url}`, [url]), 'password ***, url ***');
  assert.equal(redactSecrets('login admin:hunter2pass@db failed', [url]), 'login ***@db failed');
  // nothing to hide: unchanged
  assert.equal(redactSecrets('SITE_URL is required', []), 'SITE_URL is required');
  assert.equal(redactSecrets('SITE_URL is required', ['hunter2']), 'SITE_URL is required');
});

test('redactSecrets masks secrets that overlap or touch as one, and ignores empty ones', () => {
  assert.equal(redactSecrets('abcdef12ghij', ['abcdef12', 'ef12ghij']), '***');
  assert.equal(redactSecrets('abcdef12ef12ghij!', ['abcdef12', 'ef12ghij']), '***!');
  assert.equal(redactSecrets('one two', ['one', 'two']), '*** ***');
  assert.equal(redactSecrets('text', ['']), 'text');
  assert.equal(redactSecrets('', ['secret']), '');
});

test('redactSecrets also masks a secret that the line of the message would show, where line breaks become one space', () => {
  // the text as given when its line shows no secret, line breaks and all
  assert.equal(redactSecrets('key line1\nline2.', ['line1\nline2']), 'key ***.');
  assert.equal(redactSecrets('\nsecret-value\n', ['secret-value']), '\n***\n');
  assert.equal(redactSecrets('one\ntwo', ['secret-value']), 'one\ntwo');
  // else that line, masked: a secret split across lines, or next to a control character the line shows as an escape
  assert.equal(redactSecrets('was correct\nhorse!', ['correct horse']), 'was ***!');
  assert.equal(redactSecrets('one\ncorrect \r\n horse\ntwo', ['correct horse']), 'one *** two');
  assert.equal(redactSecrets('\ncorrect\nhorse\n', ['correct horse']), '***');
  assert.equal(redactSecrets('tab\there', ['tab\\u0009here']), '***');
});

test('redactSecrets runs in linear time for realistic values', () => {
  // as in redactValue's test: long secrets and credentials that do not repeat themselves
  const long = [`${'a'.repeat(50_000)}b`, `postgres://u:${'a'.repeat(1_000)}b@h/x`];
  const cases: Array<[text: string, secrets: string[]]> = [
    ['a'.repeat(1_000_000), long],
    [`${'a'.repeat(50_000)}b`.repeat(20), long],
    ['u:'.repeat(500_000), long],
    // a one-character secret that occurs at every position: 200,000 ranges to merge, which a quadratic merge could not
    // do in time
    ['a'.repeat(200_000), ['a']],
    // line breaks everywhere: the line is mapped back to the text once
    ['a\n'.repeat(500_000), long],
    ['correct\nhorse '.repeat(70_000), ['correct horse']],
    ['\u0007'.repeat(200_000), ['\\u0007']],
  ];
  for (const [text, secrets] of cases) {
    const start = performance.now();
    redactSecrets(text, secrets);
    assert.ok(performance.now() - start < 500, 'redactSecrets is too slow');
  }
});
