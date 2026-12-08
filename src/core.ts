import { builtinCheck, builtinReason, splitList, type BuiltinDefinition, type Check, type Verdict } from './builtins';
import { EnvError, formatValue, maskedReason, MIN_MASKED_ALONE, redactSecrets, redactValue, type EnvIssue } from './errors';
import { isStandardSchema, type StandardSchemaV1 } from './standard-schema';

type Result = { ok: true; value: unknown } | { ok: false; message: string };

/** One variable, ready to check: built-ins, schemas and parsers all end up as this. */
export interface ResolvedVar {
  readonly name: string;
  readonly secret: boolean;
  /** Checks a raw value from the source. Never throws; a secret's failure never carries its value. */
  check(raw: unknown): Result;
}

const MISSING = 'is missing';
const HIDDEN = 'is invalid (value hidden)';
const NOT_A_STRING = 'is not a string';
const ASYNC_SCHEMA =
  'has a schema that returned a promise (an async schema, or a function in it that threw); only synchronous schemas are supported';

/**
 * Keys that do nothing next to `schema` (the schema decides the default and whether the variable is optional), with
 * the issue each raises, in the order they are checked: one issue per variable.
 */
const NOT_WITH_SCHEMA: ReadonlyArray<readonly [key: string, issue: string]> = [
  ['type', 'has a type and a schema: use one of them'],
  ['parser', 'has a parser and a schema: use one of them'],
  ['default', 'has a default next to its schema: put the default in the schema'],
  ['optional', 'has optional next to its schema: make the schema optional'],
];

function kindOf(value: unknown): string {
  return value === null ? 'null' : value === undefined ? 'undefined' : `a ${typeof value}`;
}

/**
 * The text of whatever a parser threw (or of a schema's issue), or `undefined` when it has none. Reading a hostile error
 * must not throw out of parseEnv.
 */
function thrownMessage(err: unknown): string | undefined {
  try {
    if (typeof err === 'string' && err !== '') return err;
    const message: unknown = (err as { message?: unknown } | null | undefined)?.message;
    if (typeof message === 'string' && message !== '') return message;
  } catch {
    // a throwing `message` getter: fall through
  }
  return undefined;
}

/**
 * The issue for a present value that a schema or parser rejected, saying `said` (`undefined`: nothing). Without
 * `secret`, the value quoted, then what was said with the value's credentials masked. For a secret, `is invalid: `
 * and what was said, masked (`maskedReason`), or `is invalid (value hidden)` when that cannot be shown.
 */
function rejection(said: string | undefined, raw: string, secret: boolean): string {
  if (!secret) return `${formatValue(raw)}: ${said === undefined ? 'is invalid' : redactValue(said, raw)}`;
  const masked = said === undefined ? undefined : maskedReason(said, raw);
  return masked === undefined ? HIDDEN : `is invalid: ${masked}`;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/** A key that can follow a dot in a path: a JavaScript name. */
const PATH_NAME = /^[A-Za-z_$][\w$]*$/;

/**
 * An issue path whose segments are keys or `{ key }` objects, as JavaScript would write it: a number in brackets, a
 * name dotted (`a[0].b`), and any other key quoted in brackets (`["my key"]`), so that a dot or a space in a key cannot
 * mislead.
 */
function formatPath(path: ReadonlyArray<PropertyKey | StandardSchemaV1.PathSegment>): string {
  let text = '';
  for (const segment of path) {
    const key: unknown = typeof segment === 'object' && segment !== null ? segment.key : segment;
    if (typeof key === 'number') text += `[${key}]`;
    else if (typeof key === 'string' && PATH_NAME.test(key)) text += text === '' ? key : `.${key}`;
    else if (typeof key === 'string') text += `[${JSON.stringify(key)}]`;
    else text += `[${String(key)}]`;
  }
  return text;
}

/**
 * What a schema says about `input`: its output; or its first issue's message (`said`, `undefined` when it has none,
 * or what a throwing `validate` threw) and the issue's path as ` (at …)`; or that it is async. Never throws.
 */
type SchemaVerdict = { ok: true; value: unknown } | { ok: false; said: string | undefined; at: string } | { ok: false; async: true };

function validate(schema: StandardSchemaV1, input: unknown): SchemaVerdict {
  try {
    const result: unknown = schema['~standard'].validate(input);
    if (isThenable(result)) {
      // we never await it, so its rejection must not reach process 'unhandledRejection'
      Promise.resolve(result).catch(() => undefined);
      return { ok: false, async: true };
    }
    const outcome = result as { issues?: StandardSchemaV1.FailureResult['issues']; value?: unknown };
    const issues = outcome.issues;
    if (!issues) return { ok: true, value: outcome.value };
    const issue = issues[0];
    const path = issue?.path;
    return { ok: false, said: thrownMessage(issue), at: path !== undefined && path.length > 0 ? ` (at ${formatPath(path)})` : '' };
  } catch (err) {
    return { ok: false, said: thrownMessage(err), at: '' };
  }
}

/**
 * What a schema's failure says, path included, for `rejection`. Without a message, a secret's says nothing (a path
 * alone would read as the reason), and another's says `is invalid`.
 */
function schemaSaid(verdict: { said: string | undefined; at: string }, secret: boolean): string | undefined {
  return verdict.said === undefined && secret ? undefined : `${verdict.said ?? 'is invalid'}${verdict.at}`;
}

/**
 * Checks a raw value with a Standard Schema. Unlike the built-in types it also runs on an unset value (as
 * `undefined`), so the schema's own optional/default decides. Never throws; a secret's issue is made safe
 * (`rejection`).
 */
function schemaCheck(schema: StandardSchemaV1, raw: unknown, secret: boolean): Result {
  if (raw !== undefined && raw !== '' && typeof raw !== 'string') return { ok: false, message: NOT_A_STRING };
  const input = raw === '' ? undefined : raw;
  const verdict = validate(schema, input);
  if (verdict.ok) return verdict;
  if ('async' in verdict) return { ok: false, message: ASYNC_SCHEMA };
  if (input === undefined) return { ok: false, message: MISSING };
  return { ok: false, message: rejection(schemaSaid(verdict, secret), input as string, secret) };
}

const NOT_AN_ITEM = "has an item that is not a Standard Schema or a built-in type such as { type: 'integer' }";

/** Keys that a list's item does not take, with the issue each raises, in the order they are checked. */
const NOT_IN_ITEM: ReadonlyArray<readonly [key: string, issue: string]> = [
  ['schema', 'has an item with a schema: pass the schema itself, as item: schema'],
  ['parser', 'has an item with a parser: an item is a Standard Schema or a built-in type'],
  ['default', 'has an item with a default: give the default to the list'],
  ['optional', 'has an item with optional: an empty item is dropped, and the list can be optional'],
  ['secret', 'has an item with secret: mark the list secret'],
  ['separator', 'has an item with a separator: give the separator to the list'],
];

/** The check for one item of a list: `item` is a Standard Schema or a built-in type. Throws `TypeError` (the issue text). */
function itemCheck(item: unknown): (text: string) => SchemaVerdict | Verdict {
  if (isStandardSchema(item)) return (text) => validate(item, text);
  if (item === null || typeof item !== 'object') throw new TypeError(NOT_AN_ITEM);
  // undefined counts as absent, as for a schema's keys
  for (const [key, issue] of NOT_IN_ITEM) if ((item as Record<string, unknown>)[key] !== undefined) throw new TypeError(issue);
  if (!('type' in item)) throw new TypeError(NOT_AN_ITEM);
  const { type } = item as { type: unknown };
  if (type === 'list' || type === 'array') throw new TypeError(`has an item of type ${type}: a list's item cannot be a list`);
  try {
    return builtinReason(item as BuiltinDefinition);
  } catch (err) {
    if (err instanceof TypeError) throw new TypeError(`has an item that is not valid: ${err.message}`);
    throw err;
  }
}

/** How many bad items a list's issue names; the rest are counted. */
const ITEMS_SHOWN = 3;

/**
 * What is wrong with one item of a list, after `item N `: the item quoted and why, as for a variable. For a secret,
 * without the item: a built-in type's reason, or `is invalid: ` and the schema's message made safe (the item masked
 * whole, as the value is).
 */
function itemProblem(verdict: { ok: false; reason: string; quote: boolean } | { ok: false; said: string | undefined; at: string }, item: string, raw: string, secret: boolean): string {
  if ('reason' in verdict) return secret || !verdict.quote ? verdict.reason : `${formatValue(item)} ${verdict.reason}`;
  const said = schemaSaid(verdict, secret);
  if (!secret) return `${formatValue(item)}: ${redactValue(said!, item)}`;
  const masked = said === undefined ? undefined : maskedReason(said, raw, [item]);
  return masked === undefined ? HIDDEN : `is invalid: ${masked}`;
}

/**
 * The check for a list with an `item`: split as a list is, then each item checked. One issue names the bad items by
 * number (from 1), up to 3, then how many more: `"80,x": item 2 "x" is not a port (1–65535)`; for a secret, without
 * the value or the items.
 */
function listCheck(def: { separator?: string; item?: unknown }, secret: boolean): Check {
  const check = itemCheck(def.item);
  const separator = def.separator;
  return (raw) => {
    const values: unknown[] = [];
    const shown: string[] = [];
    let bad = 0;
    for (const [index, item] of splitList(raw, separator).entries()) {
      const verdict = check(item);
      if (verdict.ok) {
        values.push(verdict.value);
        continue;
      }
      if ('async' in verdict) return { ok: false, message: ASYNC_SCHEMA };
      bad += 1;
      if (shown.length < ITEMS_SHOWN) shown.push(`item ${index + 1} ${itemProblem(verdict, item, raw, secret)}`);
    }
    if (bad === 0) return { ok: true, value: values };
    if (bad > shown.length) shown.push(`and ${bad - shown.length} more`);
    const problems = shown.join('; ');
    return { ok: false, message: secret ? problems : `${formatValue(raw)}: ${problems}` };
  };
}

/**
 * Builds the check for a present, non-empty string value. Throws `TypeError` (the issue text) for a bad definition.
 */
function presentCheck(def: object, secret: boolean): Check {
  if ('parser' in def) {
    const { parser } = def as { parser: unknown };
    if (typeof parser !== 'function') throw new TypeError('has a parser that is not a function');
    return (raw) => {
      try {
        return { ok: true, value: (parser as (value: string, definition: object) => unknown)(raw, def) };
      } catch (err) {
        return { ok: false, message: rejection(thrownMessage(err), raw, secret) };
      }
    };
  }
  if ('type' in def) {
    const list = def as { type: unknown; separator?: string; item?: unknown };
    if ((list.type === 'list' || list.type === 'array') && list.item !== undefined) return listCheck(list, secret);
    return builtinCheck(def as BuiltinDefinition, secret);
  }
  throw new TypeError('needs a type, a parser or a schema');
}

/**
 * Turns one entry of a definition into a ResolvedVar. Throws `TypeError` whose message is the issue text (what follows
 * the variable's name) when the definition is not usable.
 */
export function resolveVar(name: string, def: unknown): ResolvedVar {
  if (isStandardSchema(def)) return schemaVar(name, def, false);
  if (def === null || typeof def !== 'object') {
    throw new TypeError(`must be an object or a schema, not ${kindOf(def)}`);
  }
  if ('schema' in def) {
    const fields = def as { schema: unknown; secret?: unknown } & Record<string, unknown>;
    if (!isStandardSchema(fields.schema)) throw new TypeError('has a schema that is not a Standard Schema');
    // undefined counts as absent, as `?: never` in SchemaVar allows it
    for (const [key, issue] of NOT_WITH_SCHEMA) if (fields[key] !== undefined) throw new TypeError(issue);
    return schemaVar(name, fields.schema, Boolean(fields.secret));
  }
  const fields = def as { default?: unknown; optional?: unknown; secret?: unknown };
  const secret = Boolean(fields.secret);
  const present = presentCheck(def, secret);
  const hasDefault = 'default' in def;
  const fallback = fields.default;
  const optional = Boolean(fields.optional);

  const unchecked = (raw: unknown): Result => {
    if (raw === undefined || raw === '') {
      if (hasDefault) return { ok: true, value: fallback };
      if (optional) return { ok: true, value: undefined };
      return { ok: false, message: MISSING };
    }
    if (typeof raw !== 'string') return { ok: false, message: NOT_A_STRING };
    return present(raw);
  };

  return guarded(name, secret, unchecked);
}

function schemaVar(name: string, schema: StandardSchemaV1, secret: boolean): ResolvedVar {
  return guarded(name, secret, (raw) => schemaCheck(schema, raw, secret));
}

/** The issues that are the same whatever the value: nothing in them can come from it. */
const FIXED = new Set([MISSING, NOT_A_STRING, ASYNC_SCHEMA, HIDDEN]);

/**
 * The variable whose check is `check`. A secret's issue is built without its value (the built-in types give only the
 * reason, and a schema's or parser's message is masked): this is the last guard on that. Any other issue of a secret
 * that still contains the value, trimmed, in any case (a reason that happens to contain a short value, such as `p` in
 * `is not a port`), reads `is invalid (value hidden)`.
 */
function guarded(name: string, secret: boolean, check: (raw: unknown) => Result): ResolvedVar {
  return {
    name,
    secret,
    check(raw) {
      const result = check(raw);
      if (!result.ok && secret && !FIXED.has(result.message) && typeof raw === 'string') {
        const value = raw.trim().toLowerCase();
        if (value !== '' && result.message.toLowerCase().includes(value)) return { ok: false, message: HIDDEN };
      }
      return result;
    },
  };
}

/**
 * Resolves every entry of `def`, in definition order. Throws one EnvError ('definition') listing every bad entry, so
 * nothing is read until the whole definition is usable.
 */
export function resolveAll(
  def: object,
  resolve: (name: string, entry: unknown) => ResolvedVar = resolveVar,
): ResolvedVar[] {
  if (def === null || typeof def !== 'object') {
    throw new TypeError(`expected an object of variable definitions, got ${kindOf(def)}`);
  }
  const vars: ResolvedVar[] = [];
  const issues: EnvIssue[] = [];
  for (const name of Object.keys(def)) {
    try {
      vars.push(resolve(name, (def as Record<string, unknown>)[name]));
    } catch (err) {
      if (!(err instanceof TypeError)) throw err;
      issues.push({ name, message: err.message });
    }
  }
  if (issues.length > 0) throw new EnvError(issues, 'definition');
  return vars;
}

/** A rule across variables (`options.checks`), as the runtime calls it. */
export type EnvCheckFn = (env: Readonly<Record<string, unknown>>) => unknown;

/** What a check must return, as a TypeError for a malformed result says it. */
const CHECK_RETURNS =
  'a check must return { name, message } (name: a variable of the definition, message: a string), an array of them, or undefined, null or false';

/** `value`'s kind for a TypeError: never the value itself, which may be a secret. */
function describeKind(value: unknown): string {
  if (value === undefined || value === null || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return 'an array';
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}

/**
 * `options.checks`, checked before any variable is read: `undefined` or `null` (no checks), or an array of functions.
 * Throws `TypeError` otherwise.
 */
export function checkList(checks: unknown): readonly EnvCheckFn[] {
  if (checks === undefined || checks === null) return [];
  if (!Array.isArray(checks)) throw new TypeError(`checks must be an array of functions, not ${describeKind(checks)}`);
  // a copy, so the list cannot change while the variables are read; a for loop, so a hole is reported too
  const list: EnvCheckFn[] = [];
  for (let index = 0; index < checks.length; index++) {
    const check: unknown = checks[index];
    if (typeof check !== 'function') throw new TypeError(`checks[${index}] is not a function`);
    list.push(check as EnvCheckFn);
  }
  return list;
}

/**
 * Thrown by the view when a check reads a variable that is invalid: it stops that check, which then adds nothing (the
 * variable's own problem is reported). `run` is the run of the checks whose view threw it: only that run takes it as
 * "adds nothing". Read from anywhere else, such as a view a check kept from an earlier call, it propagates, so its
 * message is for that reader.
 */
class InvalidVariableRead extends Error {
  constructor(
    name: string,
    readonly run: object,
  ) {
    super(
      `${name} was invalid in the parseEnv or parsePublicEnv call that gave this env to a check. ` +
        'A check must read only the env it is given, and only while it runs.',
    );
    this.name = 'InvalidVariableRead';
  }
}

/** Attaches a no-op handler to a promise we will not wait for, so its rejection is never unhandled. */
function ignore(thenable: PromiseLike<unknown>): void {
  Promise.resolve(thenable).catch(() => undefined);
}

/**
 * Whether `value` is an Error, also one from another realm: it has a name and a message, but a check that returns one
 * most likely meant to throw it.
 */
function isError(value: object): boolean {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';
}

/** What a check's result is read against: the variables' names, and how to quote a name that is none of them. */
interface ResultRules {
  readonly names: ReadonlySet<string>;
  /** The name, masked as the issues' messages are (it may quote a secret), cut and quoted. */
  readonly quote: (name: string) => string;
}

/** One issue a check returned, copied; or what is wrong with it, for the TypeError. */
function asIssue(value: unknown, rules: ResultRules): { issue: EnvIssue } | { problem: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { problem: describeKind(value) };
  if (isThenable(value)) return { problem: 'a promise' };
  if (isError(value)) return { problem: 'an Error' };
  // each read once: a getter must not answer differently to the check and to the copy
  const { name, message } = value as { name?: unknown; message?: unknown };
  if (typeof name !== 'string') return { problem: 'an issue without a string name' };
  if (!rules.names.has(name)) {
    return { problem: `an issue named ${rules.quote(name)}, which is not a variable of the definition` };
  }
  if (typeof message !== 'string') return { problem: 'an issue without a string message' };
  return { issue: { name, message } };
}

/**
 * The issues a check returned, copied; or, for anything but an issue, an array of them, `undefined`, `null` or `false`,
 * what it returned instead, for the TypeError. Every promise in it gets a no-op handler first, so its rejection is never
 * unhandled. This reads the result, so it can run getters of the check's: the caller guards it as it guards the check.
 */
function readResult(returned: unknown, rules: ResultRules): { issues: EnvIssue[] } | { returned: string } {
  if (isThenable(returned)) {
    ignore(returned);
    return { returned: 'a promise; only synchronous checks are supported' };
  }
  if (Array.isArray(returned)) for (const item of returned) if (isThenable(item)) ignore(item);
  if (returned === undefined || returned === null || returned === false) return { issues: [] };
  if (!Array.isArray(returned)) {
    const one = asIssue(returned, rules);
    return 'problem' in one ? { returned: `${one.problem}; ${CHECK_RETURNS}` } : { issues: [one.issue] };
  }
  const issues: EnvIssue[] = [];
  for (let i = 0; i < returned.length; i++) {
    const one = asIssue(returned[i], rules);
    if ('problem' in one) return { returned: `an array whose item ${i} is ${one.problem}; ${CHECK_RETURNS}` };
    issues.push(one.issue);
  }
  return { issues };
}

/** A variable as the checks see it: its value, or `undefined` when it is invalid. */
interface Outcome {
  readonly v: ResolvedVar;
  readonly raw: unknown;
  readonly ok: boolean;
  readonly value: unknown;
}

/** `value` as a message would quote it, if it is a string, a finite number or a bigint; else `undefined`. */
function quotable(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value))) return String(value);
  return undefined;
}

/** A key of a secret's parsed object this long or longer is hidden even without a digit: it is not a word. */
const TOKEN_KEY_LENGTH = 20;

/**
 * Whether a key of a secret's parsed object looks like a token rather than a word, so it is hidden: 6 characters or
 * more (as any piece), and a digit (`sk_live_51Hx`, a UUID) or 20 characters or more. A word-like key (`production`,
 * `enabled`, `client_email`) stays readable: masking it would garble every message that uses the word.
 */
function tokenKey(key: string): boolean {
  return key.length >= MIN_MASKED_ALONE && (key.length >= TOKEN_KEY_LENGTH || /\d/.test(key));
}

/**
 * The texts to hide in what checks report, for each secret variable: its value as given, and its parsed value (the
 * default, when that was used), a string, number or bigint whatever its length. Inside a parsed object or array (`json`,
 * a schema's object, a list), every string and number, however deeply nested, is hidden from 6 characters, the length
 * from which a piece of a credential is masked alone, and so is every key of an object that looks like a token
 * (`tokenKey`; an array's indices are not keys). Booleans, `null` and `undefined` say nothing to hide.
 * Only own enumerable data properties with string keys are read, so no getter runs, but a Proxy's traps do: one that
 * throws while the keys are listed (`ownKeys`, or a revoked Proxy) stops the walk of that object, and one that throws
 * for a key (`getOwnPropertyDescriptor`) skips that key only. The texts found so far are kept, and the value as given
 * is always hidden. Each object is walked once (a cycle ends), without recursion, so a deeply nested `json` value
 * cannot overflow the stack.
 */
function secretTexts(outcomes: readonly Outcome[]): Set<string> {
  const texts = new Set<string>();
  const add = (text: string | undefined, min: number): void => {
    if (text !== undefined && text !== '' && text.length >= min) texts.add(text);
  };
  for (const { v, raw, ok, value } of outcomes) {
    if (!v.secret) continue;
    if (typeof raw === 'string') add(raw, 0);
    if (!ok) continue;
    add(quotable(value), 0);
    if (value === null || typeof value !== 'object') continue;
    const seen = new Set<object>([value]);
    const pending: object[] = [value];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      let indexed: boolean;
      let keys: Array<string | symbol>;
      try {
        // a revoked Proxy throws from Array.isArray, a Proxy's ownKeys trap from Reflect.ownKeys; unlike Object.keys,
        // Reflect.ownKeys reads no descriptor, so a trap that throws for one key cannot stop the whole object
        indexed = Array.isArray(next) || ArrayBuffer.isView(next);
        keys = Reflect.ownKeys(next);
      } catch {
        continue;
      }
      for (const key of keys) {
        if (typeof key !== 'string') continue;
        let descriptor: PropertyDescriptor | undefined;
        try {
          descriptor = Reflect.getOwnPropertyDescriptor(next, key);
        } catch {
          continue;
        }
        // as Object.keys would list them: not an array's length, nor another hidden property
        if (descriptor === undefined || !descriptor.enumerable) continue;
        if (!indexed && tokenKey(key)) texts.add(key);
        if (!('value' in descriptor)) continue;
        const item: unknown = descriptor.value;
        if (item !== null && typeof item === 'object') {
          if (!seen.has(item)) {
            seen.add(item);
            pending.push(item);
          }
        } else {
          add(quotable(item), MIN_MASKED_ALONE);
        }
      }
    }
  }
  return texts;
}

/**
 * Runs the checks in order, each with the same frozen view of the variables, and returns their issues in order, with
 * secret values masked. The texts to mask are taken before the first check runs, as the variables were parsed: a
 * check that changes a secret's parsed object (the view is frozen, the objects in it are shared with the result) cannot
 * unmask what it held. A check that reads an invalid variable of this run's view adds nothing, also when that happens
 * while its result is read (a getter in it), and whatever else it then throws: that variable's problem is reported.
 * A view kept from an earlier run throws its own sentinel, which propagates like any other error. Any other error a
 * check throws propagates as it is. A check that returns a promise, or anything that is not issues or "no problem", is
 * a TypeError that names its index, also when it read an invalid variable.
 */
function runChecks(checks: readonly EnvCheckFn[], outcomes: readonly Outcome[]): EnvIssue[] {
  // set only by this run's view: a view kept from an earlier run sets that run's flag, and throws with its token
  let readInvalid = false;
  const run = {};
  const view: Record<string, unknown> = {};
  for (const { v, ok, value } of outcomes) {
    const read = (): never => {
      readInvalid = true;
      throw new InvalidVariableRead(v.name, run);
    };
    // defineProperty: a variable named __proto__ must become an own key, not the prototype
    Object.defineProperty(view, v.name, ok ? { value, enumerable: true } : { get: read, enumerable: true });
  }
  Object.freeze(view);
  const secrets = outcomes.some((outcome) => outcome.v.secret) ? secretTexts(outcomes) : new Set<string>();
  const rules: ResultRules = {
    names: new Set(outcomes.map((outcome) => outcome.v.name)),
    quote: (name) => formatValue(secrets.size === 0 ? name : redactSecrets(name, secrets)),
  };

  const issues: EnvIssue[] = [];
  checks.forEach((check, index) => {
    readInvalid = false;
    let result: ReturnType<typeof readResult>;
    try {
      result = readResult(check(view), rules);
    } catch (err) {
      // also this run's sentinel that a check caught in an earlier check and threw again; not another run's
      if (readInvalid || (err instanceof InvalidVariableRead && err.run === run)) return;
      throw err;
    }
    if ('returned' in result) throw new TypeError(`checks[${index}] returned ${result.returned}`);
    if (!readInvalid) issues.push(...result.issues);
  });

  if (issues.length === 0 || secrets.size === 0) return issues;
  // a name is a variable's, from the source code: only the message can quote a secret
  return issues.map(({ name, message }) => ({ name, message: redactSecrets(message, secrets) }));
}

/**
 * Checks every variable against its raw value, then runs `checks` (see `runChecks`), and returns the frozen result,
 * or throws one EnvError listing every problem: the variables' in order, then the checks'. An `issue` set by the
 * caller (such as the public mismatch check) is reported as is, and the variable counts as invalid.
 */
export function runVars(
  items: ReadonlyArray<{ v: ResolvedVar; raw: unknown; issue?: string }>,
  checks: readonly EnvCheckFn[] = [],
): Readonly<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  const issues: EnvIssue[] = [];
  const outcomes: Outcome[] = [];
  for (const { v, raw, issue } of items) {
    if (issue !== undefined) {
      issues.push({ name: v.name, message: issue });
      outcomes.push({ v, raw, ok: false, value: undefined });
      continue;
    }
    const checked = v.check(raw);
    if (!checked.ok) {
      issues.push({ name: v.name, message: checked.message });
      outcomes.push({ v, raw, ok: false, value: undefined });
      continue;
    }
    outcomes.push({ v, raw, ok: true, value: checked.value });
    // defineProperty, not assignment: a variable named __proto__ must become an own key, not the prototype
    Object.defineProperty(result, v.name, { value: checked.value, enumerable: true, writable: true, configurable: true });
  }
  if (checks.length > 0) issues.push(...runChecks(checks, outcomes));
  if (issues.length > 0) throw new EnvError(issues);
  return Object.freeze(result);
}
