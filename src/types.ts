import type { EnvIssue } from './errors';
import type { StandardSchemaV1 } from './standard-schema';

/** Fields every built-in type has. */
interface BuiltinFields<T> {
  /** Used when the variable is unset or empty (which makes it optional). Not validated: it is the program's own value. */
  default?: T;
  /** Without a `default`, an unset or empty variable becomes `undefined` instead of an error. */
  optional?: boolean;
  /** Never show the value: a problem says what is wrong without it, such as "is not a port (1–65535)". */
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

/**
 * A URL with a scheme and `//` (`https://…`, `postgres://…`), returned as given. It has no whitespace or control
 * characters inside, and http and https need a host.
 */
export interface UrlVar extends BuiltinFields<string> {
  type: 'url';
  /** The schemes the URL may have, without the colon, matched in any case: `['http', 'https']`. At least one. */
  protocols?: readonly string[];
}

/** `UrlVar` as `protocols: []` is checked against: the error says one scheme is needed. */
interface UrlVarWithProtocols extends UrlVar {
  protocols: readonly [string, ...string[]];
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

/**
 * A list whose items are checked: split as `ListVar` is, then each item must pass `item`, and the result is a list
 * of their values (`default` is a list of them too).
 */
export interface ListOfVar<I extends ListItem = ListItem> extends BuiltinFields<readonly ItemOutput<I>[]> {
  type: 'list' | 'array';
  separator?: string;
  /**
   * Each item's type: a Standard Schema (`z.email()`) or a built-in type without the list's own options
   * (`{ type: 'integer' }`, `{ type: 'url', protocols: ['https'] }`).
   */
  item: I;
}

/** A built-in type as a list's `item`: its `type` and own options, not those of the list (`default`, `optional`, `secret`, `separator`). */
export type BuiltinItem =
  | { type: 'string' | 'number' | 'integer' | 'boolean' | 'port' | 'json' }
  | { type: 'url'; protocols?: readonly string[] }
  | { type: 'enum'; values: readonly string[] };

/** What a list's `item` can be: a Standard Schema or a built-in type. */
export type ListItem = StandardSchemaV1 | BuiltinItem;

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
  | ListOfVar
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
   * Never show the value: a problem reads "is invalid: " and the schema's message with the value, quoted text and
   * pieces of the value masked as "***" (or "is invalid (value hidden)" when nothing readable is left).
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
  /**
   * Never show the value: a problem reads "is invalid: " and the parser's error message with the value, quoted text and
   * pieces of the value masked as "***" (or "is invalid (value hidden)" when nothing readable is left). Don't put the
   * value in that message.
   */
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

/**
 * A definite default wins. Otherwise a conditional spread can give us `optional?: true` or `optional?: boolean`:
 * the key may be absent, but its value when present can still make an unset variable come out as `undefined`.
 */
type Unset<V> = V extends { default: infer D }
  ? Extract<D, undefined>
  : 'optional' extends keyof V
    ? true extends V['optional']
      ? undefined
      : never
    : never;

/** The type of one value of a list's `item` (`string` without one). */
export type ItemOutput<I> = I extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<I>
  : I extends { type: 'enum'; values: infer A extends readonly string[] }
    ? A[number]
    : I extends { type: infer K extends keyof BuiltinOutputs }
      ? BuiltinOutputs[K]
      : string;

/** The type a variable definition produces. */
export type VarOutput<V> = V extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<V>
  : V extends { schema: infer S extends StandardSchemaV1 }
    ? StandardSchemaV1.InferOutput<S>
    : V extends { parser: (value: string, definition: never) => infer T }
      ? T | Unset<V>
      : V extends { type: 'enum'; values: infer A extends readonly string[] }
        ? A[number] | Unset<V>
        : V extends { type: 'list' | 'array'; item: infer I }
          ? ItemOutput<I>[] | Unset<V>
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

/** The built-in types a list's `item` can have, with what each is checked against. */
interface BuiltinItems {
  string: { type: 'string' };
  number: { type: 'number' };
  integer: { type: 'integer' };
  boolean: { type: 'boolean' };
  port: { type: 'port' };
  url: { type: 'url'; protocols?: readonly string[] };
  json: { type: 'json' };
}

/**
 * What a Standard Schema `E` is checked against: `E` itself when it is one, so that a definition with a mistake
 * elsewhere keeps the schema's output type, or `StandardSchemaV1`, which the error then names (a schema library's
 * function not called, a schema from an older library version).
 */
export type CheckedSchema<E> = E extends StandardSchemaV1 ? E : StandardSchemaV1;

/** An enum item's `values`, as checked: at least one. */
type ItemValues<I> = I extends { values: infer V extends readonly string[] }
  ? V extends readonly []
    ? readonly [string, ...string[]]
    : V
  : readonly [string, ...string[]];

/**
 * The interface a list's `item` is checked against, chosen as `RouteVar` chooses a variable's. A `type` that an item
 * cannot have (`list`) is compared with the types it can; a function or an object with methods, with `StandardSchemaV1`
 * (a schema library's function not called).
 */
type RouteItem<I> = '~standard' extends keyof I
  ? StandardSchemaV1
  : I extends { type: 'enum' }
    ? { type: 'enum'; values: ItemValues<I> }
    : I extends { type: 'url'; protocols: readonly [] }
      ? { type: 'url'; protocols: readonly [string, ...string[]] }
      : I extends { type: infer T extends keyof BuiltinItems }
        ? BuiltinItems[T]
        : 'type' extends keyof I
          ? { type: 'string' | 'number' | 'integer' | 'boolean' | 'port' | 'url' | 'enum' | 'json' }
          : I extends (...args: never) => unknown
            ? StandardSchemaV1
            : I extends object
              ? [HasMethods<I>] extends [true]
                ? StandardSchemaV1
                : ListItem
              : ListItem;

/** What a list's `item` is checked against: the interface its keys choose, without other keys. */
type CheckedItem<I> = I extends unknown
  ? RouteItem<I> extends StandardSchemaV1
    ? CheckedSchema<I>
    : I extends object
      ? NoUnknownKeys<I, RouteItem<I>, "a list's item">
      : RouteItem<I>
  : never;

/** `ListOfVar` as a list with an `item` is checked against: the item checked, and `default` a list of its values. */
interface CheckedListOfVar<I, T> extends BuiltinFields<readonly T[]> {
  type: 'list' | 'array';
  separator?: string;
  /** Each item's type: a Standard Schema or a built-in type without the list's own options. */
  item: I;
}

/** `ListVar` with `item: undefined`, which the runtime reads as no item. */
interface ListVarWithoutItem extends ListVar {
  item?: undefined;
}

/**
 * What `E`'s parser returns, so that its `default`, which is returned as given, must be of that type; `unknown` when the
 * parser is not a function (the error then names the parser's signature).
 */
type ParserOutput<E> = E extends { parser: (value: string, definition: never) => infer T } ? T : unknown;

/**
 * `SchemaVar` as a definition is checked against it. The keys that do not go next to a schema may be there as
 * `undefined` (the runtime treats an `undefined` key as absent); any other value is an error that says what to do.
 * `SchemaVar` itself leaves `parser` out, so that in the `VarDefinition` union only `ParserVar` has it, and an error
 * about a parser compares it with `ParserVar`.
 */
interface CheckedSchemaVar<S extends StandardSchemaV1 = StandardSchemaV1> {
  schema: S;
  secret?: boolean;
  default?: 'default is not an option next to a schema: put the default in the schema';
  optional?: 'optional is not an option next to a schema: make the schema optional';
  type?: 'type is not an option next to a schema: a variable has a schema or a type';
  parser?: 'parser is not an option next to a schema: a variable has a schema or a parser';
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
    ? CheckedSchemaVar<E extends { schema: infer S } ? CheckedSchema<S> : StandardSchemaV1>
    : 'parser' extends PresentKey<E>
      ? ParserVar<ParserOutput<E>>
      : E extends { type: 'enum'; values: infer V extends readonly string[] }
        ? V extends readonly []
          ? EnumVar<readonly [string, ...string[]]> // `values: []`, which the runtime rejects: the error says one is needed
          : EnumVar<V>
        : E extends { type: 'url'; protocols: readonly [] }
          ? UrlVarWithProtocols // as an enum's `values: []`
          : E extends { type: 'list' | 'array'; item: infer I }
            ? [I] extends [undefined]
              ? ListVarWithoutItem
              : CheckedListOfVar<CheckedItem<I>, ItemOutput<I>>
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
 * `R`, with every key that `E` has ({@link PresentKey}) and `R` does not mapped to a message that names it, so a
 * misspelt key is an error at that key that says so: `Type 'true' is not assignable to type '"secrte is not an option
 * of this variable"'` (TypeScript quotes the message; quotes inside it would show escaped). `Of` names what the key is
 * on.
 */
export type NoUnknownKeys<E, R, Of extends string = 'this variable'> = [Exclude<PresentKey<E>, KeysOf<R>>] extends [never]
  ? R
  : R & { readonly [K in Exclude<PresentKey<E>, KeysOf<R>>]: `${K & (string | number)} is not an option of ${Of}` };

/**
 * When a sibling has a mistake TypeScript falls back to the checked interfaces for the whole definition.
 * Preserve what kept other values defined. Keep the type's own default check by allowing any
 * non-undefined value here, so a bad default still gets an error at that key. Schema wrappers
 * have their own checks for both keys.
 */
export type CheckedOptional<E> = 'schema' extends PresentKey<E>
  ? unknown
  : 'optional' extends keyof E
    ? E extends { default: infer D }
      ? { default: D | {} | null }
      : { optional?: E['optional'] | (E['optional'] extends false | undefined ? false : boolean) }
    : { optional?: never };

/**
 * What one variable's definition `E` is checked against: the interface its keys choose ({@link RouteVar}), without
 * other keys. A Standard Schema is exempt from the key check: it carries its own properties, and so is an array (a
 * `[value, definition]` line of parsePublicEnv pasted into parseEnv), so the error names `VarDefinition` instead of
 * mapping its `0`, `1` and `length` to `never`. Distributes over a union, so each member of a widened definition is
 * checked on its own.
 */
type CheckedVar<E> = E extends unknown
  ? RouteVar<E> extends StandardSchemaV1
    ? CheckedSchema<E>
    : E extends readonly unknown[]
      ? RouteVar<E>
      : E extends object
        ? NoUnknownKeys<E, RouteVar<E>> & CheckedOptional<E>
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
   * What to do with an `EnvError` (bad values, a check's issue, or a bad definition): `'throw'` it (the default), or
   * `'exit'`: write `EnvError: ` and its message, the list of problems, to stderr (what an uncaught throw prints
   * before its stack), and exit the process with code 1, so a server stops at startup without a stack trace. Any other
   * error is thrown either way. With `skip`, nothing exits. Where the process cannot exit, the error is thrown: in
   * browser code, in Next.js's edge runtime (whose `process.exit` throws), and where `process.exit` is a test runner's
   * stub that throws or returns. Under a test runner, keep the default.
   */
  onError?: 'throw' | 'exit';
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
