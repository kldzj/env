import type { EnvIssue } from './errors';
import type { StandardSchemaV1 } from './standard-schema';

/** Fields every built-in type has. */
interface BuiltinFields<T> {
  /** Used when the variable is unset or empty (which makes it optional). Not validated: it is the program's own value. */
  default?: T;
  /** Without a `default`, an unset or empty variable becomes `undefined` instead of an error. */
  optional?: boolean;
  /** Never show the value: a problem reads only "is missing" or "is invalid (value hidden)". */
  secret?: boolean;
}

/** Any non-empty value, as given (not trimmed). */
export interface StringVar extends BuiltinFields<string> {
  type: 'string';
}

/** A decimal number: `42`, `-1.5`, `.5`, `1e3`; not hex, `Infinity` or `NaN`. */
export interface NumberVar extends BuiltinFields<number> {
  type: 'number';
}

/** A whole number within the safe-integer range. */
export interface IntegerVar extends BuiltinFields<number> {
  type: 'integer';
}

/** `true/false`, `1/0`, `yes/no`, `on/off`, in any case. */
export interface BooleanVar extends BuiltinFields<boolean> {
  type: 'boolean';
}

/** A whole number from 1 to 65535. */
export interface PortVar extends BuiltinFields<number> {
  type: 'port';
}

/** A URL with a scheme (`https://…`, `postgres://…`), returned as given. */
export interface UrlVar extends BuiltinFields<string> {
  type: 'url';
}

/** One of `values`, matched exactly (case-sensitive). A definition needs at least one value. */
export interface EnumVar<V extends readonly string[] = readonly string[]> extends BuiltinFields<V[number]> {
  type: 'enum';
  values: V;
}

/** A list split on `separator` (default `,`), items trimmed, empty items dropped. `array` is v1's name for it. */
export interface ListVar extends BuiltinFields<readonly string[]> {
  type: 'list' | 'array';
  separator?: string;
}

/** Anything `JSON.parse` accepts. */
export interface JsonVar extends BuiltinFields<unknown> {
  type: 'json';
}

/** A variable of one of the built-in types. */
export type BuiltinVar =
  | StringVar
  | NumberVar
  | IntegerVar
  | BooleanVar
  | PortVar
  | UrlVar
  | EnumVar
  | ListVar
  | JsonVar;

/**
 * A Standard Schema (zod, valibot, arktype, …) with options. The schema decides the default and whether the variable is
 * optional, so `default`, `optional`, `type` and `parser` do not go next to it: `parseEnv` and `parsePublicEnv` reject
 * each of them at compile time, and the runtime reports each as a definition error. A value typed with the wide
 * `VarDefinition` (or checked with `satisfies EnvDefinition`) can still hold a `parser` next to `schema`, and on
 * TypeScript 5.0 a `type` too.
 */
export interface SchemaVar<S extends StandardSchemaV1 = StandardSchemaV1> {
  schema: S;
  /**
   * Never show the value or the schema's message: a problem reads only "is missing" or "is invalid (value hidden)" (an
   * async schema's issue, which carries no value, reads as usual).
   */
  secret?: boolean;
  /** Not here: put the default in the schema, such as `z.coerce.number().default(3000)`. */
  default?: never;
  /** Not here: make the schema optional, such as `z.string().optional()`. */
  optional?: never;
  /** Not here: a variable has a schema or a type. */
  type?: never;
}

/**
 * A custom parser, called only with a present, non-empty value (and, as in v1, this definition); a thrown error becomes
 * the variable's issue.
 */
export interface ParserVar<T = unknown> {
  // `ParserVar`, not `ParserVar<T>`: T must stay covariant, or a `ParserVar<Date>` would not be a `VarDefinition`
  parser: (value: string, definition: ParserVar) => T;
  /** An unset or empty variable becomes `undefined` instead of an error. */
  optional?: boolean;
  /** Never show the value or the parser's error message: a problem reads only "is missing" or "is invalid (value hidden)". */
  secret?: boolean;
  /** Used as given for an unset or empty variable, without calling the parser (as in v1). */
  default?: T;
  /** @deprecated Ignored: the parser decides the type. v1 accepted a `type` next to a parser, so it still compiles. */
  type?: BuiltinVar['type'];
}

/** How one variable is read: a built-in type, a Standard Schema, `{ schema }` or `{ parser }`. */
export type VarDefinition = BuiltinVar | StandardSchemaV1 | SchemaVar | ParserVar;

/** Variable names mapped to their definitions. */
export type EnvDefinition = { readonly [name: string]: VarDefinition };

/** @deprecated v1's name for {@link EnvDefinition}. */
export type Env = EnvDefinition;

interface BuiltinOutputs {
  string: string;
  number: number;
  integer: number;
  boolean: boolean;
  port: number;
  url: string;
  list: string[];
  array: string[];
  json: unknown;
}

/** `undefined` when an unset variable can come out as `undefined`: optional without a default (or a default of `undefined`). */
type Unset<V> = V extends { default: infer D }
  ? Extract<D, undefined>
  : V extends { optional: infer O }
    ? true extends O
      ? undefined
      : never
    : never;

/** The type a variable definition produces. */
export type VarOutput<V> = V extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<V>
  : V extends { schema: infer S extends StandardSchemaV1 }
    ? StandardSchemaV1.InferOutput<S>
    : V extends { parser: (value: string, definition: never) => infer T }
      ? T | Unset<V>
      : V extends { type: 'enum'; values: infer A extends readonly string[] }
        ? A[number] | Unset<V>
        : V extends { type: infer K extends keyof BuiltinOutputs }
          ? BuiltinOutputs[K] | Unset<V>
          : never;

/** The built-in interface for each `type`. */
interface BuiltinVars {
  string: StringVar;
  number: NumberVar;
  integer: IntegerVar;
  boolean: BooleanVar;
  port: PortVar;
  url: UrlVar;
  enum: EnumVar;
  list: ListVar;
  array: ListVar;
  json: JsonVar;
}

/**
 * What `E`'s parser returns, so that its `default`, which is returned as given, must be of that type; `unknown` when the
 * parser is not a function (the error then names the parser's signature).
 */
type ParserOutput<E> = E extends { parser: (value: string, definition: never) => infer T } ? T : unknown;

/**
 * `SchemaVar` as a definition is checked against it: `parser` may be there too, as `undefined` (the runtime treats an
 * `undefined` key as absent). `SchemaVar` itself leaves `parser` out, so that in the `VarDefinition` union only
 * `ParserVar` has it, and an error about a parser compares it with `ParserVar`.
 */
interface CheckedSchemaVar extends SchemaVar {
  /** Not here: a variable has a schema or a parser. */
  parser?: never;
}

/** The keys of every member of a union (`keyof` of a union has only the keys all members share). */
type KeysOf<T> = T extends unknown ? keyof T : never;

/**
 * The keys of `E` that are there. In a union of object literals, TypeScript gives each member the keys of the others
 * as optional `undefined` (`cond ? { type: 'list', separator: ';' } : { type: 'string' }` has `separator?: undefined`
 * on the string member), which the object itself does not have. A key written as `undefined` is there: the runtime
 * reads `'parser' in definition`.
 */
type PresentKey<E> = Exclude<keyof E, AddedKey<E>>;
type AddedKey<E> = {
  // optional, and `undefined` only (`0 extends 1 & E[K]` keeps an optional `any`)
  [K in keyof E]-?: {} extends Pick<E, K>
    ? [E[K]] extends [undefined]
      ? 0 extends 1 & E[K]
        ? never
        : K
      : never
    : never;
}[keyof E];

/** The keys of `E` whose values are functions. */
type MethodKey<E> = { [K in keyof E]-?: E[K] extends (...args: never) => unknown ? K : never }[keyof E];

/** Whether the union `U` has more than one member. */
type IsMany<U, All = U> = [U] extends [never]
  ? false
  : U extends unknown
    ? [Exclude<All, U>] extends [never]
      ? false
      : true
    : never;

/**
 * Whether `E` looks like a schema library's object: it has methods. A definition has one function at most (`parser`,
 * or a misspelt `parser`).
 */
type HasMethods<E> = IsMany<MethodKey<E>>;

/**
 * The interface one variable's definition `E` is checked against, chosen by the keys it has in the order the runtime
 * reads them: a Standard Schema (`~standard`), `schema`, `parser`, then `type`. An enum keeps its `values`, so its
 * `default` must be one of them. A function or an object with methods (other than an array), but without `~standard`,
 * is taken for a schema, so the error says what is missing (a schema library's function not called, or a schema from
 * an older library version).
 */
export type RouteVar<E> = '~standard' extends keyof E
  ? StandardSchemaV1
  : 'schema' extends PresentKey<E>
    ? CheckedSchemaVar
    : 'parser' extends PresentKey<E>
      ? ParserVar<ParserOutput<E>>
      : E extends { type: 'enum'; values: infer V extends readonly string[] }
        ? V extends readonly []
          ? EnumVar<readonly [string, ...string[]]> // `values: []`, which the runtime rejects: the error says one is needed
          : EnumVar<V>
        : E extends { type: infer T extends keyof BuiltinVars }
          ? BuiltinVars[T]
          : 'type' extends PresentKey<E>
            ? BuiltinVar
            : E extends readonly unknown[]
              ? VarDefinition // an array has methods too, but is not a schema
              : E extends (...args: never) => unknown
                ? StandardSchemaV1
                : E extends object
                  ? [HasMethods<E>] extends [true]
                    ? StandardSchemaV1
                    : VarDefinition
                  : VarDefinition; // not an object, such as 'number'

/**
 * `R`, with every key that `E` has ({@link PresentKey}) and `R` does not mapped to `never`, so a misspelt key is an
 * error at that key.
 */
export type NoUnknownKeys<E, R> = [Exclude<PresentKey<E>, KeysOf<R>>] extends [never]
  ? R
  : R & { readonly [K in Exclude<PresentKey<E>, KeysOf<R>>]: never };

/**
 * What one variable's definition `E` is checked against: the interface its keys choose ({@link RouteVar}), without
 * other keys. A Standard Schema is exempt from the key check: it carries its own properties, and so is an array (a
 * `[value, definition]` line of parsePublicEnv pasted into parseEnv), so the error names `VarDefinition` instead of
 * mapping its `0`, `1` and `length` to `never`. Distributes over a union, so each member of a widened definition is
 * checked on its own.
 */
type CheckedVar<E> = E extends unknown
  ? RouteVar<E> extends StandardSchemaV1
    ? StandardSchemaV1
    : E extends readonly unknown[]
      ? RouteVar<E>
      : E extends object
        ? NoUnknownKeys<E, RouteVar<E>>
        : RouteVar<E>
  : never;

/** `{ schema, secret? }`: a `SchemaVar` without the keys it forbids. */
export interface SchemaVarShape {
  schema: StandardSchemaV1;
  secret?: boolean;
}

/** `VarDefinition`, with `SchemaVarShape` for `SchemaVar` (see `CheckedDefinition`). */
type VarDefinitionShape = BuiltinVar | StandardSchemaV1 | SchemaVarShape | ParserVar;

/**
 * `EnvDefinition`, plus what a definition's own types cannot check: a key that the variable's kind does not have
 * (the runtime ignores it), and an enum's `default` that is not one of its `values` (defaults are not checked at
 * runtime). `parseEnv` constrains its definition with it (`D extends CheckedDefinition<D>`), so such a mistake is a
 * compile error at that key; a generic function that passes its own definition on to `parseEnv` constrains it the same
 * way.
 */
// Each entry is checked against the interface its keys choose (CheckedVar), as the runtime reads it, so an error names
// the real problem, and v1's `{ type, parser }` types its parser's parameter.
// `D[K] extends infer E`: CheckedVar distributes over its argument, and distributing over D[K] directly makes the
// compiler expand D's own constraint (this type) without end when it relates the constraint to EnvDefinition.
// `unknown extends D`: while TypeScript has not inferred D, it uses this constraint with D unknown. That happens in a
// first pass over a definition whose parsers have untyped parameters, which checks the other entries before it types
// the parsers, and for the result of a call with a mistake (it stays indexable, so one mistake does not break every
// use). `{ schema, default }` must pass that first pass, so that the check by keys reports `default` rather than this
// union reporting `schema` as unknown: hence SchemaVarShape instead of SchemaVar.
export type CheckedDefinition<D> = unknown extends D
  ? { readonly [name: string]: VarDefinitionShape }
  : { readonly [K in keyof D]: D[K] extends infer E ? CheckedVar<E> : never };

/** `T`, but TypeScript infers nothing from it (`NoInfer`, which needs TypeScript 5.4). */
export type NoInference<T> = [T][T extends unknown ? 0 : never];

/** What `parseEnv` returns: one readonly key per defined variable. */
export type ParsedEnv<D extends EnvDefinition> = { readonly [K in keyof D]: VarOutput<D[K]> };

/**
 * A rule across variables, for `options.checks` of `parseEnv` and `parsePublicEnv`. It gets `env`, the parsed
 * variables, typed as the result (`EnvCheck<ParsedEnv<typeof definition>>`, or any type the result fits, such as
 * `EnvCheck<{ readonly NODE_ENV: string }>` for a check that reads only `NODE_ENV`). It returns each problem it finds
 * as an issue (`{ name, message }`) named `N`, by default one of the variables in `E`, or a list of them, and
 * `undefined`, `null` or `false` when the rule holds, which allows `cond && issue` (an `Error` is not an issue: throw
 * it). Without a type argument, `E` lists no variable, so any name compiles, and such a check fits no definition that
 * lists its own. It must be synchronous, read `env` only while it runs, and must not change the objects in `env`, such
 * as a `json` value or a list: they are the result's own.
 */
// the result is written out, not an alias, so that a type error shows `EnvIssue<…>` and the names it takes
export type EnvCheck<E = { readonly [name: string]: unknown }, N extends string = keyof E & string> = (
  env: E,
) => EnvIssue<N> | readonly EnvIssue<N>[] | undefined | void | null | false;

/**
 * The names a check's issues take in the options for `E` (a definition, or its result): its variables, or any name
 * when `E` lists none (the options of no particular definition, such as v1's `ParseEnvOptions`, so that they still
 * fit every definition; the runtime checks the names). `keyof E & string`, not `Extract<keyof E, string>`: inside a
 * generic function, a name its constraint requires is then one of the names.
 */
export type IssueName<E> = string extends keyof E ? any : keyof E & string;

export interface ParseEnvOptions<D extends EnvDefinition = EnvDefinition> {
  /** Where to read the variables from. Default: `process.env`. Passing it also skips the browser check. */
  env?: { readonly [name: string]: string | undefined };
  /** @deprecated Has no effect: invalid numbers always throw. */
  throwOnNaN?: boolean;
  /**
   * For build steps that load this module without the server's environment, such as `next build`: with `true`,
   * `parseEnv` checks the definitions (and runs the browser check) but reads no variable. Every key of the result is
   * there, and reading one throws an `EnvError` that says checking was skipped. Never set it when the app runs.
   */
  skip?: boolean;
  /**
   * Rules across variables, such as "production needs `SITE_URL`". They run after every variable is read, also when
   * some are invalid, and their issues join the variables' issues in the one `EnvError`. Each issue is named after the
   * variable to fix, one of the definition's: another name does not compile, and at runtime it is a `TypeError` that
   * names the check. A check that reads an invalid variable stops there and adds nothing, since that variable's own
   * problem is reported. In the messages of their issues, the value of a `secret` variable is masked as `***` whatever
   * its length (so a very short one garbles the message), and so is every string and number of 6 characters or more
   * inside its parsed value, and every key there of 6 or more that looks like a token: it has a digit, or 20
   * characters or more. A word-like key (`production`) is not masked. An error that a check throws is not masked. No
   * check runs with `skip`.
   */
  // the names are NoInference: a name such as `'PORT'` would otherwise make D a `{ PORT: … }` of its own while the
  // definition's parsers with untyped parameters still wait for D, and their parameter would be `any`
  checks?: readonly EnvCheck<ParsedEnv<D>, IssueName<NoInference<D>>>[];
}
