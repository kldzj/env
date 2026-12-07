import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { parseEnv } from '../src/index';
import { assertHidden, envError } from './helpers';

const HIDDEN = 'is invalid (value hidden)';

test('secret built-in', () => {
  const err = envError(() => parseEnv({ PORT: { type: 'port', secret: true } }, { env: { PORT: 'hunter2' } }));
  assert.deepEqual(err.issues, [{ name: 'PORT', message: HIDDEN }]);
  assert.equal(err.message, `1 environment variable is invalid:\n  PORT  ${HIDDEN}`);
  assertHidden(err, 'hunter2');
  // a valid secret is returned as usual
  assert.deepEqual(parseEnv({ PORT: { type: 'port', secret: true } }, { env: { PORT: '8080' } }), { PORT: 8080 });
});

test('secret parser error never leaks', () => {
  const seen: string[] = [];
  const parser = (v: string): string => {
    seen.push(v);
    throw new Error(`bad: ${v}`);
  };
  const err = envError(() => parseEnv({ TOKEN: { parser, secret: true } }, { env: { TOKEN: 'hunter2' } }));
  assert.deepEqual(seen, ['hunter2'], 'the parser ran on the value');
  assert.deepEqual(err.issues, [{ name: 'TOKEN', message: HIDDEN }]);
  assert.ok(!('cause' in err));
  assertHidden(err, 'hunter2');
  // the same parser without secret shows its message, so hiding is what made the difference
  const open = envError(() => parseEnv({ TOKEN: { parser } }, { env: { TOKEN: 'hunter2' } }));
  assert.deepEqual(open.issues, [{ name: 'TOKEN', message: '"hunter2": bad: hunter2' }]);
});

test('secret missing', () => {
  for (const env of [{}, { KEY: '' }]) {
    const err = envError(() => parseEnv({ KEY: { type: 'string', secret: true } }, { env }));
    assert.deepEqual(err.issues, [{ name: 'KEY', message: 'is missing' }]);
  }
});

test('a secret reports only "is missing" or "is invalid (value hidden)"', () => {
  const err = envError(() =>
    parseEnv(
      {
        URL: { type: 'url', secret: true },
        JSON: { type: 'json', secret: true },
        NOT_STRING: { type: 'string', secret: true },
        SHOWN: { type: 'number' },
      },
      { env: { URL: 'admin:hunter2', JSON: '{"pw":"hunter2"', NOT_STRING: 7, SHOWN: 'abc' } as never },
    ),
  );
  assert.deepEqual(err.issues, [
    { name: 'URL', message: HIDDEN },
    { name: 'JSON', message: HIDDEN },
    { name: 'NOT_STRING', message: HIDDEN },
    { name: 'SHOWN', message: '"abc" is not a number' },
  ]);
  assertHidden(err, 'hunter2');
});
