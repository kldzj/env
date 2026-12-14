// Compiled by `pnpm test:types`, never run. Imports the package by its own name, so it checks the built .d.ts files.
import {
  EnvError,
  parseEnv,
  type BuiltinVar,
  type CheckedDefinition,
  type EnumVar,
  type EnvCheck,
  type EnvDefinition,
  type EnvIssue,
  type ListItem,
  type ListOfVar,
  type ListVar,
  type NumberVar,
  type ParserVar,
  type PortVar,
  type SchemaVar,
  type StandardSchemaV1,
  type StringVar,
  type UrlVar,
  type VarDefinition,
} from '@kldzj/env';
// v1's type exports, as v1 users import them (Env is deprecated in favour of EnvDefinition)
import type { Env, ParsedEnv, ParseEnvOptions } from '@kldzj/env';
import * as z from 'zod';

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// v1's type test, unchanged
const v1 = parseEnv(
  {
    STRING: { type: 'string' },
    NUMBER: { type: 'number' },
    BOOLEAN: { type: 'boolean' },
    ARRAY: { type: 'array' },
    OPTIONAL: { type: 'string', optional: true },
    DEFAULT: { type: 'string', optional: true, default: 'foo' },
    CUSTOM: { parser: (value) => new Date(value) },
    CUSTOM_OPTIONAL: { parser: (value) => new Date(value), optional: true },
  },
  { env: { STRING: 'foo', NUMBER: '123', BOOLEAN: 'true', ARRAY: 'foo,bar,baz', CUSTOM: '2023-06-05' } },
);
export type V1 = [
  Expect<Equals<typeof v1.STRING, string>>,
  Expect<Equals<typeof v1.NUMBER, number>>,
  Expect<Equals<typeof v1.BOOLEAN, boolean>>,
  Expect<Equals<typeof v1.ARRAY, string[]>>,
  Expect<Equals<typeof v1.OPTIONAL, string | undefined>>,
  Expect<Equals<typeof v1.DEFAULT, string>>,
  Expect<Equals<typeof v1.CUSTOM, Date>>,
  Expect<Equals<typeof v1.CUSTOM_OPTIONAL, Date | undefined>>,
];

// v1 style: a definition annotated with Env, options with ParseEnvOptions
const v1Definition: Env = {
  STRING: { type: 'string' },
  OPTIONAL: { type: 'string', optional: true },
  CUSTOM: { parser: (value) => new Date(value) },
};
// v1 style, annotated with Env: a type next to a parser, whose parameter is a string (also on TypeScript 5)
export const v1TypedParser: Env = {
  START: {
    type: 'string',
    parser: (v) => {
      type Param = Expect<Equals<typeof v, string>>;
      return new Date(v);
    },
  },
};
const v1Options: ParseEnvOptions = { env: process.env };
const v1Annotated: ParsedEnv<Env> = parseEnv(v1Definition, v1Options);
export type V1Annotated = Expect<Equals<keyof typeof v1Annotated, string | number>>;

// kldzj/zomboid-query: default without optional
const zomboid = parseEnv({
  SEARCH_CONCURRENCY: { type: 'number', default: 15 },
  STEAM_MASTER_HOST: { type: 'string', default: 'hl2master.steampowered.com' },
});
export type Zomboid = [
  Expect<Equals<typeof zomboid.SEARCH_CONCURRENCY, number>>,
  Expect<Equals<typeof zomboid.STEAM_MASTER_HOST, string>>,
];

// kldzj/ohsotasty-next: a flat list of strings, one optional, read from process.env
const ohsotasty = parseEnv(
  { SITE_URL: { type: 'string' }, REVALIDATE_TOKEN: { type: 'string', optional: true } },
  { env: process.env },
);
export type Ohsotasty = [
  Expect<Equals<typeof ohsotasty.SITE_URL, string>>,
  Expect<Equals<typeof ohsotasty.REVALIDATE_TOKEN, string | undefined>>,
];

// every built-in, and how optional and default combine
declare const maybe: boolean;
const all = parseEnv({
  INTEGER: { type: 'integer' },
  PORT: { type: 'port', default: 3000 },
  URL: { type: 'url', secret: true },
  LIST: { type: 'list', separator: ';' },
  LIST_OPTIONAL: { type: 'list', optional: true },
  LIST_DEFAULT: { type: 'list', default: ['a', 'b'] },
  LOG_LEVEL: { type: 'enum', values: ['debug', 'info', 'warn'] },
  LOG_DEFAULT: { type: 'enum', values: ['debug', 'info', 'warn'], default: 'info' },
  LOG_OPTIONAL: { type: 'enum', values: ['debug', 'info'], optional: true },
  JSON: { type: 'json' },
  NOT_OPTIONAL: { type: 'number', optional: false },
  BOTH: { type: 'boolean', optional: true, default: false },
  MAYBE_OPTIONAL: { type: 'number', optional: maybe },
  UNDEFINED_DEFAULT: { type: 'string', default: undefined },
  SECRET_PARSER: { parser: (value) => value.length, secret: true },
  // v1 passed the definition as a second argument; parsers that take it still compile
  TWO_ARGS: { parser: (value, definition) => (definition.optional ? value : value.length) },
  TWO_ARGS_OPTIONAL: { parser: (value, definition) => definition.secret === true || value, optional: true },
});
export type All = [
  Expect<Equals<typeof all.INTEGER, number>>,
  Expect<Equals<typeof all.PORT, number>>,
  Expect<Equals<typeof all.URL, string>>,
  Expect<Equals<typeof all.LIST, string[]>>,
  Expect<Equals<typeof all.LIST_OPTIONAL, string[] | undefined>>,
  Expect<Equals<typeof all.LIST_DEFAULT, string[]>>,
  Expect<Equals<typeof all.LOG_LEVEL, 'debug' | 'info' | 'warn'>>,
  Expect<Equals<typeof all.LOG_DEFAULT, 'debug' | 'info' | 'warn'>>,
  Expect<Equals<typeof all.LOG_OPTIONAL, 'debug' | 'info' | undefined>>,
  Expect<Equals<typeof all.JSON, unknown>>,
  Expect<Equals<typeof all.NOT_OPTIONAL, number>>,
  Expect<Equals<typeof all.BOTH, boolean>>,
  Expect<Equals<typeof all.MAYBE_OPTIONAL, number | undefined>>,
  Expect<Equals<typeof all.UNDEFINED_DEFAULT, string | undefined>>,
  Expect<Equals<typeof all.SECRET_PARSER, number>>,
  Expect<Equals<typeof all.TWO_ARGS, string | number>>,
  Expect<Equals<typeof all.TWO_ARGS_OPTIONAL, string | true | undefined>>,
];

// a default next to a parser is returned as given (as in v1), so it has the parser's result type
const parserDefault = parseEnv({
  START: { parser: (value) => new Date(value), default: new Date(0) },
  UNDEFINED_DEFAULT: { parser: (value) => value.length, default: undefined },
});
export type ParserDefault = [
  Expect<Equals<typeof parserDefault.START, Date>>,
  Expect<Equals<typeof parserDefault.UNDEFINED_DEFAULT, number | undefined>>,
];
// so a default of another type is an error: the result's type would not show it
// @ts-expect-error a string default for a parser that returns a Date
parseEnv({ AT: { parser: (at: string) => new Date(at), default: 'now' } });
// @ts-expect-error also when the parser's parameter is untyped
parseEnv({ AT: { parser: (value) => new Date(value), default: 'now' } });
// @ts-expect-error and for a function such as Number
parseEnv({ COUNT: { parser: Number, default: '3' } });
// @ts-expect-error and next to v1's ignored `type`
parseEnv({ AT: { type: 'string', parser: (value) => new Date(value), default: 'now' } });
// a parser whose return type includes the default's takes it
const widened = parseEnv({
  AT: { parser: (value): Date | 'now' => (value === 'now' ? 'now' : new Date(value)), default: 'now' },
  COUNT: { parser: Number, default: 3 },
});
export type Widened = [Expect<Equals<typeof widened.AT, Date | 'now'>>, Expect<Equals<typeof widened.COUNT, number>>];

// A broad annotation allows optional: true. 'satisfies' checks the same interface and keeps the literal type.
const startVar: ParserVar<Date> = { parser: (value) => new Date(value) };
const annotated = parseEnv({
  START: startVar,
  END: { parser: (value) => new Date(value) } satisfies ParserVar<Date>,
  PORT: { type: 'port' } satisfies PortVar,
});
export type Annotated = [
  Expect<Equals<typeof annotated.START, Date | undefined>>,
  Expect<Equals<typeof annotated.END, Date>>,
  Expect<Equals<typeof annotated.PORT, number>>,
];

const flags = maybe ? { optional: true } as const : {};
const spread = {
  PORT: { type: 'port', ...(maybe ? { optional: true } : {}) },
  USER: { type: 'string', ...(maybe ? { optional: false } as const : {}) },
  LEVEL: { type: 'enum', values: ['info', 'debug'], ...flags },
  LIST: { type: 'list', item: { type: 'integer' }, ...flags, default: [1] },
  IDS: { type: 'list', item: { type: 'integer' }, ...(maybe ? { optional: true } : {}), default: [1] },
  START: { parser: (value: string) => new Date(value), ...flags },
  END: { type: 'integer', optional: true, ...(maybe ? { default: 42 } : {}) },
} as const satisfies EnvDefinition;
const fromSpread = parseEnv(spread, { env: {} });
export type FromSpread = [
  Expect<Equals<typeof fromSpread.PORT, number | undefined>>,
  Expect<Equals<typeof fromSpread.USER, string>>,
  Expect<Equals<typeof fromSpread.LEVEL, 'info' | 'debug' | undefined>>,
  // TS 5 keeps the flags union as number[] | number[]. Both members must be indexable, with number items.
  Expect<Equals<typeof fromSpread.LIST[number], number>>,
  Expect<Equals<typeof fromSpread.IDS, number[]>>,
  Expect<Equals<typeof fromSpread.START, Date | undefined>>,
  Expect<Equals<typeof fromSpread.END, number | undefined>>,
];
export const numbers: number[] = fromSpread.LIST;
// @ts-expect-error a conditional optional flag can leave the variable unset
fromSpread.PORT.toFixed();

export function genericFlags<B extends boolean, T extends string>(optional: B, value: T) {
  return parseEnv({
    FLAG: { type: 'boolean', optional },
    NAME: { type: 'string', optional: true, default: value },
  });
}
const flagsSet = genericFlags(true, 'test');
const flagsRequired = genericFlags(false, 'test');
export type GenericFlags = [
  Expect<Equals<typeof flagsSet.FLAG, boolean | undefined>>,
  Expect<Equals<typeof flagsRequired.FLAG, boolean>>,
  Expect<Equals<typeof flagsSet.NAME, string>>,
];

// the result type is exported for annotations, and its keys are readonly
export type Mapped = Expect<
  Equals<ParsedEnv<{ A: { type: 'number' }; B: { type: 'url'; optional: true } }>, { readonly A: number; readonly B: string | undefined }>
>;
// @ts-expect-error result keys are readonly
zomboid.SEARCH_CONCURRENCY = 1;

// @ts-expect-error unknown type
parseEnv({ A: { type: 'nope' } });
// @ts-expect-error an enum needs values
parseEnv({ A: { type: 'enum' } });
// @ts-expect-error at least one: an empty list throws at startup
parseEnv({ A: { type: 'enum', values: [] } });
// @ts-expect-error also with a default
parseEnv({ A: { type: 'enum', values: [], optional: true } });
// @ts-expect-error a default has the variable's type
parseEnv({ A: { type: 'number', default: '15' } });
// @ts-expect-error a parser takes the raw string
parseEnv({ A: { parser: (value: number) => value } });
// @ts-expect-error not a definition
parseEnv({ A: 'number' });

// an enum's default must be one of its values (defaults are not checked at runtime, so the types are the guard)
const level = parseEnv({ LOG_LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'info' } });
export type EnumDefault = Expect<Equals<typeof level.LOG_LEVEL, 'debug' | 'info'>>;
// @ts-expect-error 'verbose' is not one of the values
parseEnv({ LOG_LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'verbose' } });
parseEnv({
  LOG_LEVEL: {
    type: 'enum',
    values: ['debug', 'info'],
    optional: true,
    // @ts-expect-error only the invalid default should be flagged
    default: 'verbose',
  },
});
const LEVELS = ['debug', 'info', 'warn'] as const;
// @ts-expect-error also with values declared elsewhere
parseEnv({ LOG_LEVEL: { type: 'enum', values: LEVELS, default: 'trace' } });
// the check leaves the other variables' inference alone
const mixed = parseEnv({
  START: { parser: (value) => new Date(value) },
  LOG_LEVEL: { type: 'enum', values: LEVELS, default: 'warn' },
  PORT: { type: 'port', default: 3000 },
});
export type Mixed = [
  Expect<Equals<typeof mixed.START, Date>>,
  Expect<Equals<typeof mixed.LOG_LEVEL, 'debug' | 'info' | 'warn'>>,
  Expect<Equals<typeof mixed.PORT, number>>,
];
// one mistake is reported where it is; the result stays indexable (with a parser, inference falls back to the
// constraint), so uses elsewhere do not error too
const broken = parseEnv({
  START: { parser: (value) => new Date(value) },
  // @ts-expect-error the only error: 'trace' is not one of the values
  LOG_LEVEL: { type: 'enum', values: LEVELS, default: 'trace' },
});
export const brokenStart = broken.START;
// a misspelt key is reported at that key, and the other variables keep their types: schemas, wrapped schemas, lists
// of a schema's values and parsers (a bad definition falls back to the constraint, which keeps them). Not with a
// parser whose parameter is untyped: TypeScript then falls back to the indexable shape, as `broken` above shows.
const misspelt = parseEnv(
  {
    // @ts-expect-error the only error: secrte is not an option of this variable
    DATABASE_URL: { type: 'url', secrte: true },
    ORIGINS: z.string().transform((s) => s.split(',')),
    WRAPPED: { schema: z.coerce.number(), secret: true },
    ADMINS: { type: 'list', item: z.email() },
    AT: { parser: (value: string) => new Date(value) },
    PORT: { type: 'port', default: 3000 },
  },
  { env: {}, checks: [(env) => env.PORT === 1 && { name: 'PORT', message: 'is 1' }] },
);
export type Misspelt = [
  Expect<Equals<typeof misspelt.DATABASE_URL, string>>,
  Expect<Equals<typeof misspelt.ORIGINS, string[]>>,
  Expect<Equals<typeof misspelt.WRAPPED, number>>,
  Expect<Equals<typeof misspelt.ADMINS, string[]>>,
  Expect<Equals<typeof misspelt.AT, Date>>,
  Expect<Equals<typeof misspelt.PORT, number>>,
];
// a generic wrapper constrains its definition the same way
function loadEnv<const D extends CheckedDefinition<D>>(definition: D) {
  return parseEnv(definition, { env: {} });
}
const wrapped = loadEnv({ MODE: { type: 'enum', values: ['a', 'b'], default: 'a' }, N: { parser: (v) => v.length } });
export type Wrapped = [Expect<Equals<typeof wrapped.MODE, 'a' | 'b'>>, Expect<Equals<typeof wrapped.N, number>>];
// @ts-expect-error and keeps the check
loadEnv({ MODE: { type: 'enum', values: ['a', 'b'], default: 'c' } });
// @ts-expect-error and that an enum has values
loadEnv({ MODE: { type: 'enum', values: [] } });
// @ts-expect-error and that a parser's default has the parser's type
loadEnv({ AT: { parser: (value) => new Date(value), default: 'now' } });

// a schema owns its default and optionality, and is not combined with a type or a parser (a definition error at runtime)
declare const port: StandardSchemaV1<string | undefined, number>;
const schemaVars = parseEnv(
  { PORT: { schema: port }, SECRET_PORT: { schema: port, secret: true }, BARE: port, UNDEFINED_KEYS: { schema: port, default: undefined } },
  { env: {} },
);
export type SchemaVars = [
  Expect<Equals<typeof schemaVars.PORT, number>>,
  Expect<Equals<typeof schemaVars.SECRET_PORT, number>>,
  Expect<Equals<typeof schemaVars.BARE, number>>,
  Expect<Equals<typeof schemaVars.UNDEFINED_KEYS, number>>,
];
export const schemaVar: SchemaVar = { schema: port, secret: true };
// @ts-expect-error put the default in the schema
parseEnv({ PORT: { schema: port, default: 3000 } });
// @ts-expect-error make the schema optional
parseEnv({ PORT: { schema: port, optional: true } });
// @ts-expect-error a type and a schema
parseEnv({ PORT: { schema: port, type: 'number' } });
// @ts-expect-error a parser and a schema
parseEnv({ PORT: { schema: port, parser: (value: string) => value } });
// @ts-expect-error also in an annotated SchemaVar
export const withDefault: SchemaVar = { schema: port, default: 3000 };
// @ts-expect-error and in a definition annotated with the wide types (`{ type, schema }` there: see schemas.ts)
export const schemaAndDefault: VarDefinition = { schema: port, default: 3000 };
// @ts-expect-error optional next to a schema
export const schemaAndOptional: EnvDefinition = { PORT: { schema: port, optional: true } };
// @ts-expect-error a schema in an annotated built-in
export const numberWithSchema: NumberVar = { type: 'number', schema: port };
// the mistake is reported where it is; the other variables keep their types
const schemaMixed = parseEnv({
  START: { parser: (value) => new Date(value) },
  // @ts-expect-error the only error
  PORT: { schema: port, optional: true },
  LEVEL: { type: 'enum', values: ['a', 'b'], default: 'a' },
});
export const schemaMixedStart = schemaMixed.START;
// next to a parser with an untyped parameter too, the error is at the key that does not belong (not at `schema`)
parseEnv({
  START: { parser: (value) => new Date(value) },
  PORT: {
    schema: port,
    // @ts-expect-error put the default in the schema
    default: 3000,
  },
  LEVEL: {
    schema: port,
    // @ts-expect-error make the schema optional
    optional: true,
  },
});

// v1's { type, parser }: the parser decides the type (`type` is ignored, as in v1), and its parameter is a string,
// also on TypeScript 5 (this file is compiled with TypeScript 5.0 and 5.9 too, under strict)
const typedParser = parseEnv(
  {
    START: {
      type: 'string',
      parser: (v) => {
        const value: string = v;
        type Param = Expect<Equals<typeof v, string>>;
        return new Date(value);
      },
    },
    END: { type: 'string', parser: (v) => new Date(v), optional: true },
    COUNT: { type: 'boolean', parser: (v) => v.length },
    WITH_DEFINITION: { type: 'number', parser: (v, definition) => (definition.optional ? v : v.length) },
  },
  { env: {} },
);
export type TypedParser = [
  Expect<Equals<typeof typedParser.START, Date>>,
  Expect<Equals<typeof typedParser.END, Date | undefined>>,
  Expect<Equals<typeof typedParser.COUNT, number>>,
  Expect<Equals<typeof typedParser.WITH_DEFINITION, string | number>>,
];

// a key that the definition's kind does not have is an error at that key (the runtime ignores it, as v1 did)
parseEnv({
  A: {
    type: 'string',
    // @ts-expect-error misspelt `secret`
    secrte: true,
  },
});
// @ts-expect-error misspelt `default`
parseEnv({ A: { type: 'port', defualt: 3000 } });
// @ts-expect-error misspelt `optional`
parseEnv({ A: { parser: (v) => v, optinal: true } });
// @ts-expect-error `value` is not an enum's key (`default` is)
parseEnv({ A: { type: 'enum', values: ['a'], value: 'a' } });
// @ts-expect-error `separator` is a list's key, not a string's
parseEnv({ A: { type: 'string', separator: ';' } });
// @ts-expect-error `values` is an enum's key
parseEnv({ A: { type: 'string', values: ['a'] } });
// the mistake is reported where it is; the other variables keep their types
const unknownKeyMixed = parseEnv({
  START: { parser: (value) => new Date(value) },
  // @ts-expect-error the only error
  PORT: { type: 'port', defualt: 3000 },
  LEVEL: { type: 'enum', values: ['a', 'b'], default: 'a' },
});
export const unknownKeyStart = unknownKeyMixed.START;

// still compiling next to the check: wide definitions, annotated variables, unions and wrappers
declare const wideDefinition: EnvDefinition;
export const fromWideDefinition = parseEnv(wideDefinition);
export function loadWide(definition: EnvDefinition) {
  return parseEnv(definition);
}
declare const anyVar: VarDefinition;
declare const anyBuiltin: BuiltinVar;
declare const stringOrParser: StringVar | ParserVar<number>;
declare const listOrEnum: ListVar | EnumVar<readonly ['a', 'b']>;
const unions = parseEnv({
  ANY: anyVar,
  BUILTIN: anyBuiltin,
  STRING_OR_PARSER: stringOrParser,
  LIST_OR_ENUM: listOrEnum,
});
export type Unions = [
  Expect<Equals<typeof unions.STRING_OR_PARSER, string | number | undefined>>,
  Expect<Equals<typeof unions.LIST_OR_ENUM, string[] | 'a' | 'b' | undefined>>,
];
// an entry that is a union of two kinds written in the call: TypeScript gives each member the other's keys as
// optional `undefined` (here `separator?: undefined` on the string), which neither choose the member's kind (a
// `parser?: undefined` does not make the number a parser) nor count as unknown keys
declare const cond: boolean;
const conditional = parseEnv(
  {
    LIST_OR_STRING: cond ? { type: 'list', separator: ';' } : { type: 'string' },
    ENUM_OR_STRING: cond
      ? ({ type: 'enum', values: ['a', 'b'], default: 'a' } as const)
      : ({ type: 'string', optional: true } as const),
    PARSER_OR_NUMBER: cond ? { parser: (value: string) => value.length } : { type: 'number', default: 0 },
    SCHEMA_OR_PORT: cond ? { schema: port, secret: true } : { type: 'port' },
    UNTYPED_PARSER: cond ? { parser: (value) => value.length } : { type: 'number' },
    V1_PARSER_OR_PORT: cond ? { type: 'string', parser: (value) => new Date(value) } : { type: 'port', default: 1 },
  },
  { env: {} },
);
export type Conditional = [
  Expect<Equals<typeof conditional.LIST_OR_STRING, string[] | string>>,
  Expect<Equals<typeof conditional.ENUM_OR_STRING, string | undefined>>,
  Expect<Equals<typeof conditional.PARSER_OR_NUMBER, number>>,
  Expect<Equals<typeof conditional.SCHEMA_OR_PORT, number>>,
  Expect<Equals<typeof conditional.UNTYPED_PARSER, number>>,
  Expect<Equals<typeof conditional.V1_PARSER_OR_PORT, Date | number>>,
];
// a key that no member has is still an error, reported at the entry (its message names the key)
parseEnv({
  // @ts-expect-error misspelt `secret`, in one member of a union
  A: cond ? { type: 'string', secrte: true } : { type: 'port' },
});
// a key written as `undefined` is there: the runtime reads a `parser: undefined` as a parser that is not a function
// @ts-expect-error not a parser
parseEnv({ A: { type: 'number', parser: undefined } });
const annotatedString: StringVar = { type: 'string', secret: true };
const annotatedList: ListVar = { type: 'list', separator: ';' };
const annotatedEnum: EnumVar<readonly ['x', 'y']> = { type: 'enum', values: ['x', 'y'], default: 'x' };
const annotatedParser: ParserVar<number> = { parser: (value) => value.length, optional: true };
const annotatedVars = parseEnv(
  { S: annotatedString, L: annotatedList, E: annotatedEnum, P: annotatedParser, SEP: { type: 'list', separator: ';' } },
  { env: {} },
);
export type AnnotatedVars = [
  Expect<Equals<typeof annotatedVars.S, string | undefined>>,
  Expect<Equals<typeof annotatedVars.L, string[] | undefined>>,
  Expect<Equals<typeof annotatedVars.E, 'x' | 'y' | undefined>>,
  Expect<Equals<typeof annotatedVars.P, number | undefined>>,
  Expect<Equals<typeof annotatedVars.SEP, string[]>>,
];
const satisfiesVars = parseEnv({
  PORT: { type: 'port', default: 3000 } as const satisfies PortVar,
  MODE: { type: 'enum', values: ['a', 'b'] } as const satisfies EnumVar,
});
export type SatisfiesVars = [
  Expect<Equals<typeof satisfiesVars.PORT, number>>,
  Expect<Equals<typeof satisfiesVars.MODE, 'a' | 'b'>>,
];
const kept = {
  PORT: { type: 'port' },
  START: { parser: (value: string) => new Date(value) },
} as const satisfies EnvDefinition;
const fromKept = parseEnv(kept);
export type FromKept = [Expect<Equals<typeof fromKept.PORT, number>>, Expect<Equals<typeof fromKept.START, Date>>];
function wrap<const D extends CheckedDefinition<D>>(d: D) {
  return parseEnv(d);
}
const wrappedVars = wrap({ A: { type: 'string', parser: (v) => v.length }, B: { type: 'list', separator: ';' } });
export type WrappedVars = [
  Expect<Equals<typeof wrappedVars.A, number>>,
  Expect<Equals<typeof wrappedVars.B, string[]>>,
];
// @ts-expect-error and the wrapper keeps the check
wrap({ A: { type: 'string', secrte: true } });

// url: protocols are scheme names, at least one; a list of strings from elsewhere compiles too (as enum's values)
declare const schemes: string[];
const urls = parseEnv(
  {
    SITE: { type: 'url', protocols: ['http', 'https'] },
    SITE_OPTIONAL: { type: 'url', protocols: ['https'], optional: true },
    FROM_LIST: { type: 'url', protocols: schemes },
    ANY: { type: 'url' },
  },
  { env: {} },
);
export type Urls = [
  Expect<Equals<typeof urls.SITE, string>>,
  Expect<Equals<typeof urls.SITE_OPTIONAL, string | undefined>>,
  Expect<Equals<typeof urls.FROM_LIST, string>>,
  Expect<Equals<typeof urls.ANY, string>>,
];
export const keptUrl = { type: 'url', protocols: ['https'] } as const satisfies UrlVar;
export const annotatedUrl: UrlVar = { type: 'url', protocols: ['postgres', 'postgresql'], secret: true };
// @ts-expect-error at least one scheme
parseEnv({ A: { type: 'url', protocols: [] } });
// @ts-expect-error a list, not one scheme
parseEnv({ A: { type: 'url', protocols: 'https' } });
// @ts-expect-error protocols is a url's key
parseEnv({ A: { type: 'string', protocols: ['https'] } });

// list with item: each item checked, the result a list of the item's values, the default a list of them
declare const someItem: ListItem;
const lists = parseEnv(
  {
    PORTS: { type: 'list', item: { type: 'port' } },
    WEIGHTS: { type: 'array', item: { type: 'number' }, separator: ';' },
    FLAGS: { type: 'list', item: { type: 'boolean' }, optional: true },
    REGIONS: { type: 'list', item: { type: 'enum', values: ['eu', 'us'] }, default: ['eu'] },
    HOOKS: { type: 'list', item: { type: 'url', protocols: ['https'] }, secret: true },
    BLOBS: { type: 'list', item: { type: 'json' } },
    NAMES: { type: 'list', item: { type: 'string' } },
    NONE: { type: 'list', item: undefined },
    WIDE: { type: 'list', item: someItem },
  },
  { env: {} },
);
export type Lists = [
  Expect<Equals<typeof lists.PORTS, number[]>>,
  Expect<Equals<typeof lists.WEIGHTS, number[]>>,
  Expect<Equals<typeof lists.FLAGS, boolean[] | undefined>>,
  Expect<Equals<typeof lists.REGIONS, ('eu' | 'us')[]>>,
  Expect<Equals<typeof lists.HOOKS, string[]>>,
  Expect<Equals<typeof lists.BLOBS, unknown[]>>,
  Expect<Equals<typeof lists.NAMES, string[]>>,
  Expect<Equals<typeof lists.NONE, string[]>>,
  Expect<Equals<typeof lists.WIDE, unknown[]>>,
];
export const keptList = { type: 'list', item: { type: 'integer' }, default: [1] } as const satisfies ListOfVar;
export const annotatedListOf: ListOfVar<{ type: 'port' }> = { type: 'list', item: { type: 'port' }, default: [80] };
export const listInDefinition = { A: { type: 'list', item: { type: 'port' }, default: [80] } } satisfies EnvDefinition;
export type ListInDefinition = Expect<Equals<ParsedEnv<typeof listInDefinition>['A'], number[]>>;
// @ts-expect-error the default is a list of the item's values
parseEnv({ A: { type: 'list', item: { type: 'port' }, default: ['80'] } });
// @ts-expect-error and of an enum item's values
parseEnv({ A: { type: 'list', item: { type: 'enum', values: ['eu'] }, default: ['us'] } });
// @ts-expect-error default belongs to the list
parseEnv({ A: { type: 'list', item: { type: 'port', default: 80 } } });
// @ts-expect-error optional belongs to the list
parseEnv({ A: { type: 'list', item: { type: 'port', optional: true } } });
// @ts-expect-error secret belongs to the list
parseEnv({ A: { type: 'list', item: { type: 'port', secret: true } } });
// @ts-expect-error separator belongs to the list
parseEnv({ A: { type: 'list', item: { type: 'port', separator: ';' } } });
// @ts-expect-error a misspelt key in an item
parseEnv({ A: { type: 'list', item: { type: 'enum', values: ['a'], vaules: ['b'] } } });
// @ts-expect-error a list's item is not a list
parseEnv({ A: { type: 'list', item: { type: 'list' } } });
// @ts-expect-error an enum item needs values
parseEnv({ A: { type: 'list', item: { type: 'enum', values: [] } } });
// @ts-expect-error a url item needs a scheme if it lists them
parseEnv({ A: { type: 'list', item: { type: 'url', protocols: [] } } });
// @ts-expect-error pass a schema itself, not wrapped
parseEnv({ A: { type: 'list', item: { schema: someItem as StandardSchemaV1 } } });
// @ts-expect-error not a type
parseEnv({ A: { type: 'list', item: 'port' } });
// @ts-expect-error item is a list's key
parseEnv({ A: { type: 'string', item: { type: 'port' } } });

// onError: 'throw' (the default) or 'exit'; the result's type is the same
const exiting = parseEnv({ A: { type: 'port' } }, { onError: 'exit' });
export type OnError = [
  Expect<Equals<typeof exiting, { readonly A: number }>>,
  Expect<Equals<ParseEnvOptions['onError'], 'throw' | 'exit' | undefined>>,
];
parseEnv({ A: { type: 'port' } }, { onError: 'throw', env: {} });
// @ts-expect-error only 'throw' or 'exit'
parseEnv({ A: { type: 'port' } }, { onError: 'log' });

// throwOnNaN still compiles (deprecated, no effect)
parseEnv({ N: { type: 'number' } }, { throwOnNaN: true });

// skip takes a boolean and leaves the result's type as it is
declare const skipFlag: boolean;
const buildDefinition = {
  DATABASE_URL: { type: 'url', secret: true },
  PORT: { type: 'port', default: 3000 },
  MODE: { type: 'enum', values: ['a', 'b'], optional: true },
} as const satisfies EnvDefinition;
const skipped = parseEnv(buildDefinition, { skip: skipFlag });
const skippedRecipe = parseEnv(buildDefinition, { skip: process.env.SKIP_ENV_CHECK === '1' });
const skippedInline = parseEnv({ A: { type: 'string' } }, { skip: true, env: process.env });
export type Skipped = [
  Expect<Equals<typeof skipped, ParsedEnv<typeof buildDefinition>>>,
  Expect<Equals<typeof skippedRecipe, typeof skipped>>,
  Expect<Equals<typeof skipped, { readonly DATABASE_URL: string; readonly PORT: number; readonly MODE: 'a' | 'b' | undefined }>>,
  Expect<Equals<typeof skippedInline, { readonly A: string }>>,
  Expect<Equals<ParseEnvOptions['skip'], boolean | undefined>>,
];
// @ts-expect-error skip is a boolean, not the variable's string
parseEnv({ A: { type: 'string' } }, { skip: process.env.SKIP_ENV_CHECK });

// EnvError and its issues
export type Issues = Expect<Equals<EnvError['issues'], readonly EnvIssue[]>>;
export type IssueShape = Expect<Equals<EnvIssue, { readonly name: string; readonly message: string }>>;

// checks: rules across variables. The definition alone decides the result's type, and each check's `env` is that type.
type LiveEnv = {
  readonly NODE_ENV: 'development' | 'production' | 'test';
  readonly PORT: number;
  readonly SITE_URL: string | undefined;
  readonly MAIL_PROVIDER: 'postmark' | 'ses' | undefined;
  readonly START: Date;
};
const live = parseEnv(
  {
    NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
    PORT: { type: 'port', default: 3000 },
    SITE_URL: { type: 'url', optional: true },
    MAIL_PROVIDER: { type: 'enum', values: ['postmark', 'ses'], optional: true },
    // a parser with an untyped parameter, which TypeScript types in a second pass
    START: { parser: (value) => new Date(value) },
  },
  {
    checks: [
      (env) => {
        type Env = Expect<Equals<typeof env, LiveEnv>>;
        return env.NODE_ENV === 'production' && !env.SITE_URL
          ? { name: 'SITE_URL', message: 'is required in production' }
          : undefined;
      },
      (env) => env.NODE_ENV === 'production' && !env.MAIL_PROVIDER && { name: 'MAIL_PROVIDER', message: 'is required in production' },
      (env) => (env.PORT < 1024 ? [{ name: 'PORT', message: 'is a privileged port' }] : []),
      (env) => {
        if (env.START.getTime() > Date.now()) return { name: 'START', message: 'is in the future' };
      },
      () => null,
      () => {},
    ],
  },
);
export type Live = Expect<Equals<typeof live, LiveEnv>>;

// a definition kept in a variable: a check's env is ParsedEnv of it
const checkedDefinition = {
  NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
  SITE_URL: { type: 'url', optional: true },
} as const satisfies EnvDefinition;
parseEnv(checkedDefinition, {
  checks: [
    (env) => {
      type Env = Expect<Equals<typeof env, ParsedEnv<typeof checkedDefinition>>>;
      return undefined;
    },
  ],
});

// EnvCheck names a check, for one written apart from the call: typed on the keys it reads, it fits any definition
// that has them, in parseEnv and in ParseEnvOptions
const needsSiteUrl: EnvCheck<{ readonly NODE_ENV: string; readonly SITE_URL: string | undefined }> = (env) =>
  env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' };
const withSiteUrl = parseEnv(
  { ...checkedDefinition, PORT: { type: 'port', default: 3000 } },
  { checks: [needsSiteUrl], skip: skipFlag, env: process.env },
);
export type WithSiteUrl = Expect<Equals<typeof withSiteUrl.PORT, number>>;
export const checkedOptions: ParseEnvOptions<typeof checkedDefinition> = { checks: [needsSiteUrl] };
parseEnv(checkedDefinition, checkedOptions);
// @ts-expect-error a check that reads a key the definition does not have
parseEnv({ NODE_ENV: { type: 'string' } }, { checks: [needsSiteUrl] });
type LiveName = 'NODE_ENV' | 'PORT' | 'SITE_URL' | 'MAIL_PROVIDER' | 'START';
export type CheckType = [
  Expect<Equals<Parameters<EnvCheck<LiveEnv>>, [env: LiveEnv]>>,
  Expect<
    Equals<ReturnType<EnvCheck<LiveEnv>>, EnvIssue<LiveName> | readonly EnvIssue<LiveName>[] | undefined | void | null | false>
  >,
  Expect<Equals<EnvIssue<'PORT'>, { readonly name: 'PORT'; readonly message: string }>>,
];

// a check's issue names a variable of the definition
const required = ['SITE_URL', 'NODE_ENV'] as const;
const alsoRequired: readonly ('SITE_URL' | 'PORT')[] = ['SITE_URL', 'PORT'];
parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true }, PORT: { type: 'port', default: 3000 } },
  {
    checks: [
      (env) => (env.NODE_ENV === 'production' && !env.SITE_URL ? { name: 'SITE_URL', message: 'is required' } : undefined),
      (env) => env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required' },
      () => [
        { name: 'PORT', message: 'is privileged' },
        { name: 'SITE_URL', message: 'is unset' },
      ],
      // names from a typed list, built in a loop
      (env) => required.filter((name) => !env[name]).map((name) => ({ name, message: 'is required' })),
      (env) => alsoRequired.filter((name) => !env[name]).map((name) => ({ name, message: 'is required' })),
      // @ts-expect-error a name that is not a variable of the definition
      () => ({ name: 'SITE_ULR', message: 'is required' }),
      // @ts-expect-error in a ternary
      (env) => (env.PORT < 1024 ? { name: 'PROT', message: 'is privileged' } : undefined),
      // @ts-expect-error after &&
      (env) => !env.SITE_URL && { name: 'SITE', message: 'is required' },
      // @ts-expect-error in an array
      () => [{ name: 'PORT', message: 'is privileged' }, { name: 'HOST', message: 'is unset' }],
      // @ts-expect-error from an untyped list: a string could be any name
      (env) => ['SITE_URL'].filter((name) => !name).map((name) => ({ name, message: 'is required' })),
    ],
  },
);
// a check without parameters that names a variable, next to a parser whose parameter is not annotated: the name does
// not decide the definition's type, so the parser's `value` is still a string and its result keeps its type
export const namedNextToParser = parseEnv(
  { SHOUT: { parser: (value) => value.toUpperCase() }, AT: { parser: (value) => new Date(value), default: new Date(0) } },
  { env: {}, checks: [() => ({ name: 'SHOUT', message: 'is loud' }), () => [{ name: 'AT', message: 'is late' }]] },
);
export type NamedNextToParser = Expect<Equals<typeof namedNextToParser, Readonly<{ SHOUT: string; AT: Date }>>>;
// issues collected in an array, typed with the names (README, "Rules across variables")
parseEnv(
  { NODE_ENV: { type: 'string' }, SITE_URL: { type: 'url', optional: true }, MAIL_PROVIDER: { type: 'string', optional: true } },
  {
    checks: [
      (env) => {
        const issues: EnvIssue<keyof typeof env & string>[] = [];
        if (!env.SITE_URL) issues.push({ name: 'SITE_URL', message: 'is required in production' });
        if (!env.MAIL_PROVIDER) issues.push({ name: 'MAIL_PROVIDER', message: 'is required in production' });
        return env.NODE_ENV === 'production' ? issues : undefined;
      },
      // @ts-expect-error an array of `EnvIssue` could hold any name
      (env) => {
        const issues: EnvIssue[] = [];
        if (!env.SITE_URL) issues.push({ name: 'SITE_URL', message: 'is required in production' });
        return issues;
      },
    ],
  },
);
// a check typed on the variables it reads names one of them; one typed for any env names anything, but then it is
// checked only at runtime, so passing it to parseEnv with a definition is an error
const namesAnything: EnvCheck = () => ({ name: 'ANYTHING', message: 'is wrong' });
const namesAVariable: EnvCheck<{ readonly NODE_ENV: string }> = (env) =>
  env.NODE_ENV === 'test' && { name: 'NODE_ENV', message: 'is test' };
// @ts-expect-error a name the check's env does not have
export const namesAnother: EnvCheck<{ readonly NODE_ENV: string }> = () => ({ name: 'SITE_URL', message: 'is unset' });
parseEnv({ NODE_ENV: { type: 'string' }, PORT: { type: 'port' } }, { checks: [namesAVariable] });
// @ts-expect-error a check for any env may name anything
parseEnv({ NODE_ENV: { type: 'string' } }, { checks: [namesAnything] });
// v1's options type still fits any definition: a wrapper that passes it on compiles
function loadWithOptions(options?: ParseEnvOptions) {
  return parseEnv({ NODE_ENV: { type: 'string' } }, options);
}
export const withOptions = loadWithOptions({ env: {}, checks: [namesAnything] });

// ParseEnvOptions without a type argument still takes checks on any definition
export const anyChecks: ParseEnvOptions = { checks: [(env) => env.ANYTHING === undefined && undefined] };
parseEnv({ A: { type: 'string' } }, anyChecks);
export type DefaultOptions = Expect<Equals<ParseEnvOptions, ParseEnvOptions<EnvDefinition>>>;

// a check whose parameter is annotated does not change what the definition infers
const annotatedCheck = parseEnv({ PORT: { type: 'port' } }, { checks: [(env: { readonly PORT: number }) => undefined] });
export type AnnotatedCheck = Expect<Equals<typeof annotatedCheck, { readonly PORT: number }>>;
// @ts-expect-error an annotation the result does not satisfy
parseEnv({ PORT: { type: 'port' } }, { checks: [(env: { readonly HOST: string }) => undefined] });

// a generic wrapper passes its checks through
function loadChecked<const D extends CheckedDefinition<D>>(definition: D, checks: readonly EnvCheck<ParsedEnv<D>>[]) {
  return parseEnv(definition, { checks });
}
const loaded = loadChecked({ PORT: { type: 'port', default: 3000 } }, [(env) => env.PORT === 1 && { name: 'PORT', message: 'is 1' }]);
export type Loaded = Expect<Equals<typeof loaded, { readonly PORT: number }>>;
// @ts-expect-error and that its issues name the definition's variables
loadChecked({ PORT: { type: 'port', default: 3000 } }, [() => ({ name: 'PROT', message: 'is 1' })]);
// a generic wrapper adds a check of its own, named after a variable its constraint requires
function loadWithSiteCheck<const D extends CheckedDefinition<D> & { readonly SITE_URL: VarDefinition }>(definition: D) {
  return parseEnv(definition, {
    env: {},
    checks: [
      () => ({ name: 'SITE_URL', message: 'is checked by the wrapper' }),
      (env) => env.SITE_URL === undefined && { name: 'SITE_URL', message: 'is unset' },
    ],
  });
}
export function loadWithMisspeltCheck<const D extends CheckedDefinition<D> & { readonly SITE_URL: VarDefinition }>(
  definition: D,
) {
  // @ts-expect-error a name its constraint does not require
  return parseEnv(definition, { env: {}, checks: [() => ({ name: 'SITE_ULR', message: 'is checked by the wrapper' })] });
}
export const siteChecked = loadWithSiteCheck({ SITE_URL: { type: 'url' }, PORT: { type: 'port', default: 3000 } });
export type SiteChecked = Expect<Equals<typeof siteChecked, { readonly SITE_URL: string; readonly PORT: number }>>;

parseEnv(
  { SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // @ts-expect-error misspelt key
      (env) => !env.SITE_ULR && { name: 'SITE_URL', message: 'is required' },
    ],
  },
);
parseEnv(
  { SITE_URL: { type: 'url', optional: true } },
  {
    checks: [
      // @ts-expect-error a message, not an issue
      () => 'SITE_URL is required',
      // @ts-expect-error true is not "no problem"
      () => true,
      // @ts-expect-error an issue needs a message
      () => ({ name: 'SITE_URL' }),
      // @ts-expect-error a message is a string
      () => ({ name: 'SITE_URL', message: 1 }),
      // @ts-expect-error an array holds issues only
      () => [{ name: 'SITE_URL', message: 'is required' }, undefined],
      // @ts-expect-error checks are synchronous
      async () => undefined,
      // @ts-expect-error `env.SITE_URL && issue` can be '' (only false means no problem)
      (env) => env.SITE_URL && { name: 'SITE_URL', message: 'is set' },
    ],
  },
);
// @ts-expect-error checks is a list
parseEnv({ A: { type: 'string' } }, { checks: () => undefined });

// the README's examples in "Rules across variables", as written there
export const readmeChecks = parseEnv(
  {
    NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
    PORT: { type: 'port', default: 3000 },
    SITE_URL: { type: 'url', optional: true },
    MAIL_PROVIDER: { type: 'enum', values: ['postmark', 'ses'], optional: true },
  },
  {
    checks: [
      (env) =>
        env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' },
      (env) =>
        env.NODE_ENV === 'production' &&
        !env.MAIL_PROVIDER && { name: 'MAIL_PROVIDER', message: 'is required in production' },
    ],
  },
);
{
  const requiredInProduction = ['SITE_URL', 'MAIL_PROVIDER'] as const;

  parseEnv(
    {
      NODE_ENV: { type: 'enum', values: ['development', 'production', 'test'], default: 'development' },
      PORT: { type: 'port', default: 3000 },
      SITE_URL: { type: 'url', optional: true },
      MAIL_PROVIDER: { type: 'enum', values: ['postmark', 'ses'], optional: true },
    },
    {
      checks: [
        (env) =>
          env.NODE_ENV === 'production' &&
          requiredInProduction.filter((name) => !env[name]).map((name) => ({ name, message: 'is required in production' })),
      ],
    },
  );
}
{
  const needsSiteUrl: EnvCheck<{ readonly NODE_ENV: string; readonly SITE_URL: string | undefined }> = (env) =>
    env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' };

  const env = parseEnv(
    {
      NODE_ENV: { type: 'string', default: 'development' },
      SITE_URL: { type: 'url', optional: true },
    },
    { checks: [needsSiteUrl] },
  );
  type ReadmeEnv = Expect<Equals<typeof env, { readonly NODE_ENV: string; readonly SITE_URL: string | undefined }>>;

  // in the same call as a check written apart, a parser's parameter is annotated
  const withParser = parseEnv(
    {
      NODE_ENV: { type: 'string', default: 'development' },
      SITE_URL: { type: 'url', optional: true },
      LAUNCH_DATE: { parser: (value: string) => new Date(value) },
    },
    { checks: [needsSiteUrl] },
  );
  type ReadmeWithParser = Expect<Equals<typeof withParser.LAUNCH_DATE, Date>>;
}
