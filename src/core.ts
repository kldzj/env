import { builtinCheck, type BuiltinTypeName, type Check } from './builtins';
import { EnvError, formatValue, redactValue, type EnvIssue } from './errors';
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
const ASYNC_SCHEMA = 'uses an async schema; only synchronous schemas are supported';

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

/** The text of whatever a parser threw, or a plain fallback. Reading a hostile error must not throw out of parseEnv. */
function thrownMessage(err: unknown): string {
  try {
    if (typeof err === 'string' && err !== '') return err;
    const message: unknown = (err as { message?: unknown } | null | undefined)?.message;
    if (typeof message === 'string' && message !== '') return message;
  } catch {
    // a throwing `message` getter: fall through
  }
  return 'is invalid';
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/** `a.b` for an issue path whose segments are keys or `{ key }` objects. */
function formatPath(path: ReadonlyArray<PropertyKey | StandardSchemaV1.PathSegment>): string {
  return path
    .map((segment) =>
      String(typeof segment === 'object' && segment !== null ? (segment as StandardSchemaV1.PathSegment).key : segment),
    )
    .join('.');
}

/**
 * Checks a raw value with a Standard Schema. Unlike the built-in types it also runs on an unset value (as
 * `undefined`), so the schema's own optional/default decides. Never throws.
 */
function schemaCheck(schema: StandardSchemaV1, raw: unknown): Result {
  if (raw !== undefined && raw !== '' && typeof raw !== 'string') return { ok: false, message: 'is not a string' };
  const input = raw === '' ? undefined : raw;
  try {
    const result: unknown = schema['~standard'].validate(input);
    if (isThenable(result)) {
      // we never await it, so its rejection must not reach process 'unhandledRejection'
      Promise.resolve(result).catch(() => undefined);
      return { ok: false, message: ASYNC_SCHEMA };
    }
    const outcome = result as { issues?: StandardSchemaV1.FailureResult['issues']; value?: unknown };
    const issues = outcome.issues;
    if (!issues) return { ok: true, value: outcome.value };
    if (input === undefined) return { ok: false, message: MISSING };
    const issue = issues[0];
    let message = thrownMessage(issue);
    const path = issue?.path;
    if (path !== undefined && path.length > 0) message += ` (at ${formatPath(path)})`;
    return { ok: false, message: `${formatValue(input as string)}: ${redactValue(message, input as string)}` };
  } catch (err) {
    if (input === undefined) return { ok: false, message: MISSING };
    return { ok: false, message: `${formatValue(input as string)}: ${redactValue(thrownMessage(err), input as string)}` };
  }
}

/**
 * Builds the check for a present, non-empty string value. Throws `TypeError` (the issue text) for a bad definition.
 */
function presentCheck(def: object): Check {
  if ('parser' in def) {
    const { parser } = def as { parser: unknown };
    if (typeof parser !== 'function') throw new TypeError('has a parser that is not a function');
    return (raw) => {
      try {
        return { ok: true, value: (parser as (value: string, definition: object) => unknown)(raw, def) };
      } catch (err) {
        return { ok: false, message: `${formatValue(raw)}: ${redactValue(thrownMessage(err), raw)}` };
      }
    };
  }
  if ('type' in def) {
    return builtinCheck(def as { type: BuiltinTypeName; values?: readonly string[]; separator?: string });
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
  const present = presentCheck(def);
  const fields = def as { default?: unknown; optional?: unknown; secret?: unknown };
  const secret = Boolean(fields.secret);
  const hasDefault = 'default' in def;
  const fallback = fields.default;
  const optional = Boolean(fields.optional);

  const unchecked = (raw: unknown): Result => {
    if (raw === undefined || raw === '') {
      if (hasDefault) return { ok: true, value: fallback };
      if (optional) return { ok: true, value: undefined };
      return { ok: false, message: MISSING };
    }
    if (typeof raw !== 'string') return { ok: false, message: 'is not a string' };
    return present(raw);
  };

  return withSecret(name, secret, unchecked);
}

function schemaVar(name: string, schema: StandardSchemaV1, secret: boolean): ResolvedVar {
  return withSecret(name, secret, (raw) => schemaCheck(schema, raw));
}

function withSecret(name: string, secret: boolean, unchecked: (raw: unknown) => Result): ResolvedVar {
  return {
    name,
    secret,
    check(raw) {
      const result = unchecked(raw);
      // The one place secrets are hidden: whatever the check, parser or schema said, a secret's failure is one of two texts
      // (the async-schema issue says nothing about the value, so it stays readable).
      if (!result.ok && secret && result.message !== MISSING && result.message !== ASYNC_SCHEMA) return { ok: false, message: HIDDEN };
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

/**
 * Checks every variable against its raw value and returns the frozen result, or throws one EnvError listing every
 * problem in order. An `issue` set by the caller (such as the public mismatch check) is reported as is.
 */
export function runVars(
  items: ReadonlyArray<{ v: ResolvedVar; raw: unknown; issue?: string }>,
): Readonly<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  const issues: EnvIssue[] = [];
  for (const { v, raw, issue } of items) {
    if (issue !== undefined) {
      issues.push({ name: v.name, message: issue });
      continue;
    }
    const checked = v.check(raw);
    if (!checked.ok) {
      issues.push({ name: v.name, message: checked.message });
      continue;
    }
    // defineProperty, not assignment: a variable named __proto__ must become an own key, not the prototype
    Object.defineProperty(result, v.name, { value: checked.value, enumerable: true, writable: true, configurable: true });
  }
  if (issues.length > 0) throw new EnvError(issues);
  return Object.freeze(result);
}
