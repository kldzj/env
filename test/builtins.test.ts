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

test('url', () => {
  accept(t('url'), 'https://example.com', 'https://example.com');
  accept(t('url'), 'postgres://u@h:5432/db', 'postgres://u@h:5432/db');
  for (const raw of ['localhost:3000', 'example.com', 'https://']) {
    reject(t('url'), raw, `${JSON.stringify(raw)} is not a URL with a scheme (like https://)`);
  }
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

test('bad definitions throw TypeError', () => {
  assert.throws(() => builtinCheck({ type: 'nope' as never }), { name: 'TypeError', message: 'unknown type "nope"' });
  assert.throws(() => builtinCheck({ type: 'enum' }), { name: 'TypeError', message: 'enum needs a non-empty values array' });
  assert.throws(() => builtinCheck({ type: 'enum', values: [] }), {
    name: 'TypeError',
    message: 'enum needs a non-empty values array',
  });
});
