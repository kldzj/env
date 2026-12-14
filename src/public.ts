import { EnvError } from './errors';
import { checkList, resolveAll, resolveVar, runVars, type ResolvedVar } from './core';
import { hasWindow } from './runtime';
import type {
  BuiltinVar,
  CheckedOptional,
  CheckedSchema,
  EnvCheck,
  IssueName,
  NoInference,
  NoUnknownKeys,
  ParserVar,
  RouteVar,
  SchemaVar,
  SchemaVarShape,
  VarOutput,
} from './types';
import type { StandardSchemaV1 } from './standard-schema';

/**
 * A variable definition without `secret`: a public variable ends up in the browser bundle, so it is never secret.
 * `never`, so that a `PublicVarDefinition` is also a `VarDefinition` that `parseEnv` takes.
 */
type WithoutSecret<T> = T extends unknown ? Omit<T, 'secret'> & { secret?: never } : never;

/**
 * `WithoutSecret` as `parsePublicEnv` checks a definition: any `secret` given is a type error that says why it is not
 * an option. Only in the checked path: in an exported type, the message would be a value of `secret` that compiles.
 */
type CheckedWithoutSecret<T> = T extends unknown ? Omit<T, 'secret'> & { secret?: PublicSecret } : never;

/** The type of a public variable's `secret` in the checked path, the message a value given gets. */
type PublicSecret = 'secret is not an option of a public variable: its value is built into the browser code';

/** What `parseEnv` accepts for one variable, except `secret`. */
export type PublicVarDefinition = StandardSchemaV1 | WithoutSecret<BuiltinVar | SchemaVar | ParserVar>;

/**
 * One public variable: `[value, definition]` (write the value as `process.env.NAME`, so the bundler can inline it), or
 * a plain definition, read from `options.env` by name.
 */
export type PublicEntry = readonly [value: unknown, definition: PublicVarDefinition] | PublicVarDefinition;

/** Variable names mapped to their entries. */
export type PublicEnvDefinition = { readonly [name: string]: PublicEntry };

/** The definition inside a tuple, or the entry itself. */
type DefinitionOf<E> = E extends readonly [unknown, infer V] ? V : E;

/** Where plain definitions read their values: `options.env`. */
type PublicSource = { readonly [name: string]: unknown };

// Keep the indexed case explicit so a wrapper can pass a generic S extends Record<string, unknown>.
// A named interface such as Vite's strict ImportMetaEnv has no index signature. Accept it too.
type NonSource = Iterable<unknown> | PromiseLike<unknown> | ((...args: never[]) => unknown);
// Check the whole union. Filtering out a promise can leave an all-optional object it also matches.
type SourceOf<S> = S & (PublicSource | ([Extract<S, NonSource>] extends [never] ? S : never));

/**
 * `PublicEnvDefinition`, plus what `parseEnv` checks beyond the definition's own types (see `CheckedDefinition`): a
 * key that the variable's kind does not have, and an enum's `default` that is not one of its `values`, in a tuple and
 * in a plain definition. `parsePublicEnv` constrains its definition with it (`D extends CheckedPublicDefinition<D, S>`).
 * `S` is the type of `options.env`: when it is `undefined` (no env passed, or type arguments that give only `D`),
 * a plain definition has nothing to be read from, and is an error that says to pass its value,
 * `[process.env.NAME, …]`, or `options.env`.
 */
// `D[K] extends infer E` and `unknown extends D`: see CheckedDefinition
export type CheckedPublicDefinition<D, S = PublicSource> = unknown extends D
  ? { readonly [name: string]: PublicEntryShape }
  : {
      readonly [K in keyof D]: D[K] extends infer E ? CheckedPublicEntry<E, NeedsValue<S, K, E>> : never;
    };

/**
 * The name `K` when its entry `E` must be a `[value, definition]` tuple: `options.env` is not passed (`S` is
 * `undefined`). `never` (a plain definition is fine) otherwise, and for a widened definition (`PublicEnvDefinition`,
 * whose names are any string) or entry (`PublicEntry`, which may be either): their values are not known here.
 */
type NeedsValue<S, K, E> = [S] extends [undefined]
  ? string extends K
    ? never
    : [PublicEntry] extends [E]
      ? never
      : K
  : never;

// distributive, so a widened entry (tuple | definition) keeps both members
type CheckedPublicEntry<E, Name> = E extends readonly [unknown, infer V]
  ? readonly [unknown, CheckedPublicVar<V>]
  : E extends readonly unknown[]
    ? readonly [value: unknown, definition: PublicVarDefinition] // of another length: the error counts the elements
    : [Name] extends [never]
      ? CheckedPublicVar<E>
      : `pass its value: [process.env.${Name & (string | number)}, …], or pass options.env (with explicit type arguments, also its type)`;

/**
 * `CheckedVar` for a public variable: the same interfaces, without `secret`. The message for a `secret` given goes
 * only where a definition object is checked by its keys: anything else (and `unknown`, which TypeScript puts in for
 * `V` when it relates this constraint to `PublicEnvDefinition`) is compared with `PublicVarDefinition`'s own members.
 */
type CheckedPublicVar<V> = V extends unknown
  ? RouteVar<V> extends StandardSchemaV1
    ? CheckedSchema<V>
    : V extends object
      ? NoUnknownKeys<V, PublicVar<RouteVar<V>, 'checked'>> & CheckedOptional<V>
      : PublicVar<RouteVar<V>>
  : never;

/**
 * A variable's interface as a public variable: a Standard Schema as it is, any other without `secret` (as `never`, or
 * with `'checked'` as the message a value given gets).
 */
type PublicVar<R, Mode = 'plain'> = R extends StandardSchemaV1
  ? R
  : Mode extends 'checked'
    ? CheckedWithoutSecret<R>
    : WithoutSecret<R>;

/** `PublicEntry`, with `SchemaVarShape` for `SchemaVar` (see `CheckedDefinition`). */
type PublicEntryShape = readonly [value: unknown, definition: PublicVarDefinitionShape] | PublicVarDefinitionShape;
type PublicVarDefinitionShape = StandardSchemaV1 | WithoutSecret<BuiltinVar | SchemaVarShape | ParserVar>;

/** What `parsePublicEnv` returns: one readonly key per defined variable. */
export type ParsedPublicEnv<D extends PublicEnvDefinition> = {
  readonly [K in keyof D]: VarOutput<DefinitionOf<D[K]>>;
};

export interface ParsePublicEnvOptions<
  D extends PublicEnvDefinition = PublicEnvDefinition,
  S extends object | undefined = PublicSource,
> {
  /** Where plain definitions read their values from, by name (Vite: `import.meta.env`). */
  env?: SourceOf<S>;
  /**
   * Rules across variables, as in `parseEnv`: they run after every variable is read, also when some are invalid, and
   * their issues join the variables' issues in the one `EnvError`. Each issue is named after the variable to fix, one
   * of the definition's: another name does not compile, and at runtime it is a `TypeError` that names the check. A
   * check that reads an invalid variable stops there and adds nothing, since that variable's own problem is reported.
   */
  // NoInference: see ParseEnvOptions
  checks?: readonly EnvCheck<ParsedPublicEnv<D>, IssueName<NoInference<D>>>[];
}

function isSecret(def: unknown): boolean {
  return (
    def !== null &&
    (typeof def === 'object' || typeof def === 'function') &&
    Boolean((def as { secret?: unknown }).secret)
  );
}

/**
 * The server's own copy of the variable, when comparing it with a tuple's value makes sense: on the server, outside
 * production, and set to a string.
 */
function serverValue(name: string): string | undefined {
  if (hasWindow()) return undefined;
  const env = (globalThis as { process?: { env?: Record<string, unknown> } }).process?.env;
  if (env === undefined || env === null || env.NODE_ENV === 'production') return undefined;
  const value = Object.hasOwn(env, name) ? env[name] : undefined;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Reads public variables, for code that runs in the browser too. Each entry is `[process.env.NAME, definition]` (the
 * bundler can only inline a literal `process.env.NAME`) or a plain definition read from `options.env`. Same checks
 * (`options.checks` included), errors and frozen result as `parseEnv`; it has no browser guard. On the server, outside
 * production, a tuple whose value differs from `process.env[name]`, or is unset while `process.env[name]` is set, is
 * reported: it is a copy-paste slip such as `[process.env.OTHER, …]`. To give the definition's type explicitly with
 * plain definitions, give the type of `options.env` too: `parsePublicEnv<typeof definition, typeof env>(definition,
 * { env })`.
 */
// The direct `env?: S` infers the full source union before SourceOf checks its members. S defaults to
// `undefined` when there is no source, so a plain definition without it is a type error.
// One signature, not an overload for a call that gives only D: TypeScript 5 reports any
// mistake in a call to overloads as "No overload matches this call", at the call, with every signature written out.
export function parsePublicEnv<
  const D extends CheckedPublicDefinition<D, S>,
  S extends object | undefined = undefined,
>(definition: D, options?: ParsePublicEnvOptions<D, S> & { env?: S }): ParsedPublicEnv<D> {
  const source = options?.env ?? undefined;
  const given = new Map<string, { raw: unknown; tuple: boolean }>();
  const resolve = (name: string, entry: unknown): ResolvedVar => {
    let def = entry;
    let raw: unknown;
    const tuple = Array.isArray(entry);
    if (tuple) {
      if (entry.length !== 2) throw new TypeError('must be [value, definition]');
      [raw, def] = entry as [unknown, unknown];
    } else if (source === undefined) {
      throw new TypeError(`pass its value: [process.env.${name}, …], or pass options.env`);
    } else {
      // own keys only: a plain object source must not yield toString, constructor or __proto__ from its prototype
      // Vite's strict ImportMetaEnv has named properties only, without a string index signature.
      raw = Object.hasOwn(source, name) ? (source as PublicSource)[name] : undefined;
    }
    if (isSecret(def)) throw new TypeError('public variables cannot be secret');
    const v = resolveVar(name, def);
    given.set(name, { raw, tuple });
    return v;
  };
  const vars = resolveAll(definition, resolve);
  const checks = checkList(options?.checks);
  const items = vars.map((v) => {
    const { raw, tuple } = given.get(v.name) as { raw: unknown; tuple: boolean };
    if (tuple) {
      const onServer = serverValue(v.name);
      const line = `check that the line reads [process.env.${v.name}, …]`;
      if (onServer !== undefined) {
        if (raw === undefined || raw === '') {
          return { v, raw, issue: `is unset, but process.env.${v.name} is set — ${line}` };
        }
        if (typeof raw === 'string' && onServer !== raw) {
          return { v, raw, issue: `is given a different value than process.env.${v.name} — ${line}` };
        }
      }
    }
    return { v, raw };
  });
  return runVars(items, checks) as ParsedPublicEnv<D>;
}

export { EnvError };
export type { EnvIssue } from './errors';
export type { EnvCheck } from './types';
export type { StandardSchemaV1 } from './standard-schema';
