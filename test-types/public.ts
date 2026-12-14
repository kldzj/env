// Compiled by `pnpm test:types`, never run. Imports the package by its own name, so it checks the built .d.ts files.
import * as z from 'zod';
import { EnvError, parsePublicEnv, type CheckedPublicDefinition, type EnvCheck, type ParsedPublicEnv, type ParsePublicEnvOptions, type PublicEntry, type PublicEnvDefinition, type PublicVarDefinition } from '@kldzj/env/public';
import { EnvError as ServerEnvError, parseEnv, type EnvCheck as ServerEnvCheck, type EnvDefinition, type VarDefinition } from '@kldzj/env';

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// tuple outputs
const tuples = parsePublicEnv({
  URL: [process.env.NEXT_PUBLIC_URL, z.url()],
  FLAG: [process.env.NEXT_PUBLIC_FLAG, { type: 'boolean', default: false }],
  MODE: [process.env.NEXT_PUBLIC_MODE, { type: 'enum', values: ['a', 'b'], default: 'a' }],
  OPT: [process.env.NEXT_PUBLIC_OPT, { type: 'integer', optional: true }],
  WHEN: [process.env.NEXT_PUBLIC_WHEN, { parser: (value) => new Date(value) }],
});
export type Tuples = [
  Expect<Equals<typeof tuples.URL, string>>,
  Expect<Equals<typeof tuples.FLAG, boolean>>,
  Expect<Equals<typeof tuples.MODE, 'a' | 'b'>>,
  Expect<Equals<typeof tuples.OPT, number | undefined>>,
  Expect<Equals<typeof tuples.WHEN, Date>>,
  Expect<Equals<ParsedPublicEnv<{ A: readonly [string, { type: 'number' }] }>, { readonly A: number }>>,
];
// @ts-expect-error result keys are readonly
tuples.FLAG = true;

// vite env type: an index signature of any, plus a few known keys
interface ImportMetaEnv {
  [key: string]: any;
  BASE_URL: string;
  MODE: string;
  DEV: boolean;
  PROD: boolean;
  SSR: boolean;
}
declare const viteEnv: ImportMetaEnv;
const vite = parsePublicEnv({ VITE_API_URL: { type: 'url' } }, { env: viteEnv });
export type Vite = Expect<Equals<typeof vite, { readonly VITE_API_URL: string }>>;
const viteMixed = parsePublicEnv({ VITE_A: z.string(), VITE_B: [viteEnv.VITE_B, { type: 'number' }] }, { env: viteEnv });
export type ViteMixed = Expect<Equals<typeof viteMixed, { readonly VITE_A: string; readonly VITE_B: number }>>;
// the README's Vite recipe: one definition, for the page (import.meta.env) and for vite.config.ts (loadEnv)
const publicDefinition = {
  VITE_API_URL: z.url(),
  VITE_DEBUG: { type: 'boolean', default: false },
} as const satisfies PublicEnvDefinition;
declare const loaded: Record<string, string>;
const page = parsePublicEnv(publicDefinition, { env: viteEnv });
const config = parsePublicEnv(publicDefinition, { env: loaded });
// Vite's strictImportMetaEnv removes the index signature from this interface.
interface StrictViteEnv {
  readonly MODE: string;
  readonly DEV: boolean;
  readonly VITE_API_URL: string;
  readonly VITE_DEBUG?: string;
}
declare const strictEnv: StrictViteEnv;
const strictPage = parsePublicEnv(publicDefinition, { env: strictEnv });
const strictExplicit = parsePublicEnv<typeof publicDefinition, StrictViteEnv>(publicDefinition, { env: strictEnv });
const strictOptions: ParsePublicEnvOptions<typeof publicDefinition, StrictViteEnv> = { env: strictEnv };
const strictFromOptions = parsePublicEnv(publicDefinition, strictOptions);
declare const records: Record<string, string> | Record<string, number>;
declare const named: { A: string } | { B: string };
declare const mixed: StrictViteEnv | Record<string, string>;
const fromRecords = parsePublicEnv(publicDefinition, { env: records });
const fromNamed = parsePublicEnv({ A: { type: 'string', default: 'a' } }, { env: named });
const fromMixed = parsePublicEnv(publicDefinition, { env: mixed });
export function readPublic<S extends Record<string, unknown>>(env: S) {
  return parsePublicEnv<typeof publicDefinition, Record<string, unknown>>(publicDefinition, { env });
}
export function readTuple<S extends Record<string, unknown>>(env: S) {
  return parsePublicEnv({ A: [env.A, { type: 'string' }] }, { env });
}
export function publicFlags<B extends boolean, T extends string>(optional: B, value: T) {
  return parsePublicEnv({
    FLAG: { type: 'boolean', optional },
    NAME: [undefined, { type: 'string', optional: true, default: value }],
  }, { env: {} });
}
const publicFlagsSet = publicFlags(true, 'test');
const publicFlagsRequired = publicFlags(false, 'test');
export type PublicFlags = [
  Expect<Equals<typeof publicFlagsSet.FLAG, boolean | undefined>>,
  Expect<Equals<typeof publicFlagsRequired.FLAG, boolean>>,
  Expect<Equals<typeof publicFlagsSet.NAME, string>>,
];
export type ViteRecipe = [
  Expect<Equals<typeof strictPage, typeof page>>,
  Expect<Equals<typeof strictExplicit, typeof page>>,
  Expect<Equals<typeof strictFromOptions, typeof page>>,
  Expect<Equals<typeof fromRecords, typeof page>>,
  Expect<Equals<typeof fromNamed.A, string>>,
  Expect<Equals<typeof fromMixed, typeof page>>,
  Expect<Equals<ReturnType<typeof readPublic>, typeof page>>,
  Expect<Equals<ReturnType<typeof readTuple>, { readonly A: string }>>,
  Expect<Equals<typeof page, typeof config>>,
  Expect<Equals<typeof page, { readonly VITE_API_URL: string; readonly VITE_DEBUG: boolean }>>,
];
// a list with an item, plain and in a tuple
const viteLists = parsePublicEnv(
  {
    VITE_PORTS: { type: 'list', item: { type: 'port' } },
    VITE_HOSTS: [viteEnv.VITE_HOSTS, { type: 'list', item: z.url(), default: ['https://example.com'] }],
  },
  { env: viteEnv },
);
export type ViteLists = Expect<Equals<typeof viteLists, { readonly VITE_PORTS: number[]; readonly VITE_HOSTS: string[] }>>;
// @ts-expect-error an item is never secret either
parsePublicEnv({ VITE_PORTS: { type: 'list', item: { type: 'port', secret: true } } }, { env: viteEnv });
export const options: ParsePublicEnvOptions = { env: { A: 'a', B: undefined, C: 1 } };
export const indexed: unknown = options.env?.['D'];
// @ts-expect-error a primitive is not a variable source
parsePublicEnv(publicDefinition, { env: 'no' });
// @ts-expect-error a list of values is not a variable source
parsePublicEnv(publicDefinition, { env: ['value'] });
// @ts-expect-error a function returning variables is not the variables themselves
parsePublicEnv(publicDefinition, { env: () => strictEnv });
// @ts-expect-error a promise must be awaited before use
parsePublicEnv(publicDefinition, { env: Promise.resolve(strictEnv) });
// @ts-expect-error Map entries are not named properties
parsePublicEnv(publicDefinition, { env: new Map<string, string>() });
declare const sometimesList: { A: string } | string[];
// @ts-expect-error every source in the union has to be a variable source
parsePublicEnv(publicDefinition, { env: sometimesList });
type PartialSource = Partial<{ VITE_DEBUG: string }>;
declare const sometimesPromise: PartialSource | Promise<PartialSource>;
// @ts-expect-error optional keys on the object must not hide an unawaited promise in the union
parsePublicEnv(publicDefinition, { env: sometimesPromise });
// @ts-expect-error no onError: browser code cannot exit
parsePublicEnv({ A: { type: 'string' } }, { env: {}, onError: 'exit' });
// @ts-expect-error no skip: public values are built into the code, so they exist at build time
parsePublicEnv({ A: [process.env.NEXT_PUBLIC_A, { type: 'string' }] }, { skip: true });

// the definition's type given explicitly: with plain definitions, options.env's type too; with tuples, alone
const explicitDefinition = { VITE_A: { type: 'string' }, VITE_B: { type: 'port', default: 80 } } as const;
const explicitEnv = parsePublicEnv<typeof explicitDefinition, typeof viteEnv>(explicitDefinition, { env: viteEnv });
// @ts-expect-error with only the definition's type, options.env's type is undefined, its default
parsePublicEnv<typeof explicitDefinition>(explicitDefinition, { env: viteEnv });
const explicitTuples = { NEXT_PUBLIC_A: [process.env.NEXT_PUBLIC_A, { type: 'string' }] } as const;
const explicitNoEnv = parsePublicEnv<typeof explicitTuples>(explicitTuples);
const explicitChecks = parsePublicEnv<typeof explicitTuples>(explicitTuples, {
  checks: [(env) => env.NEXT_PUBLIC_A === 'x' && { name: 'NEXT_PUBLIC_A', message: 'is x' }],
});
export type Explicit = [
  Expect<Equals<typeof explicitEnv, { readonly VITE_A: string; readonly VITE_B: number }>>,
  Expect<Equals<typeof explicitNoEnv, { readonly NEXT_PUBLIC_A: string }>>,
  Expect<Equals<typeof explicitChecks, { readonly NEXT_PUBLIC_A: string }>>,
];
// @ts-expect-error a plain definition without options.env, with its type given explicitly
parsePublicEnv<typeof explicitDefinition>(explicitDefinition);
// @ts-expect-error nor with options that have no env
parsePublicEnv<typeof explicitDefinition>(explicitDefinition, { checks: [] });

// secret is not allowed anywhere
// @ts-expect-error a public variable is not secret
parsePublicEnv({ A: { type: 'string', secret: true } }, { env: {} });
// @ts-expect-error not in a tuple either
parsePublicEnv({ A: ['a', { type: 'string', secret: true }] });
// @ts-expect-error nor with a schema
parsePublicEnv({ A: ['a', { schema: z.string(), secret: true }] });
// @ts-expect-error nor with a parser
parsePublicEnv({ A: { parser: (value) => value, secret: true } }, { env: {} });
export const notSecret: PublicVarDefinition = { type: 'string', secret: undefined };
// a PublicVarDefinition is a parseEnv definition too, as in rc.1: its secret is never, not a message
const publicPort: PublicVarDefinition = { type: 'port', default: 80 };
export const serverFromPublic = parseEnv({ A: publicPort }, { env: {} });
export const publicAsVar: VarDefinition = publicPort;
export const publicAsEnv: EnvDefinition = { A: publicPort, B: notSecret };
// @ts-expect-error and no secret compiles in one, not even the checked path's message
export const sentence: PublicVarDefinition = { type: 'string', secret: 'secret is not an option of a public variable: its value is built into the browser code' };

// an enum's default must be one of its values, in a plain definition and in a tuple
const level = parsePublicEnv({ LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'info' } }, { env: {} });
export type Level = Expect<Equals<typeof level.LEVEL, 'debug' | 'info'>>;
// @ts-expect-error 'verbose' is not one of the values
parsePublicEnv({ LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'verbose' } }, { env: {} });
// @ts-expect-error the same in a tuple
parsePublicEnv({ LEVEL: ['info', { type: 'enum', values: ['debug', 'info'], default: 'verbose' }] });
parsePublicEnv({
  LEVEL: ['info', {
    type: 'enum',
    values: ['debug', 'info'],
    optional: true,
    // @ts-expect-error only the invalid default should be flagged
    default: 'verbose',
  }],
});
// the check leaves the other variables' inference alone
const checked = parsePublicEnv({
  WHEN: ['2020-01-01', { parser: (value) => new Date(value) }],
  LEVEL: ['x', { type: 'enum', values: ['debug', 'info'], default: 'info' }],
});
export type Checked = [Expect<Equals<typeof checked.WHEN, Date>>, Expect<Equals<typeof checked.LEVEL, 'debug' | 'info'>>];

// a schema owns its default and optionality, and is not combined with a type or a parser
const schemas = parsePublicEnv({ A: ['3', { schema: z.coerce.number() }], B: { schema: z.string() } }, { env: {} });
export type Schemas = Expect<Equals<typeof schemas, { readonly A: number; readonly B: string }>>;
// @ts-expect-error put the default in the schema
parsePublicEnv({ A: ['3', { schema: z.coerce.number(), default: 3000 }] });
// @ts-expect-error make the schema optional, in a plain definition too
parsePublicEnv({ A: { schema: z.string(), optional: true } }, { env: {} });
// @ts-expect-error a type and a schema
parsePublicEnv({ A: ['a', { schema: z.string(), type: 'string' }] });
// @ts-expect-error a parser and a schema
parsePublicEnv({ A: { schema: z.string(), parser: (value) => value } }, { env: {} });
// next to a parser with an untyped parameter too, the error is at the key that does not belong (not at `schema`)
parsePublicEnv({
  WHEN: [process.env.WHEN, { parser: (value) => new Date(value) }],
  PORT: [
    process.env.PORT,
    {
      schema: z.coerce.number(),
      // @ts-expect-error put the default in the schema
      default: 3000,
    },
  ],
});

// v1's { type, parser }: the parser decides the type, and its parameter is a string, also on TypeScript 5
const typedParser = parsePublicEnv(
  {
    WHEN: [
      process.env.NEXT_PUBLIC_WHEN,
      {
        type: 'string',
        parser: (v) => {
          const value: string = v;
          type Param = Expect<Equals<typeof v, string>>;
          return new Date(value);
        },
      },
    ],
    COUNT: { type: 'string', parser: (v) => v.length, optional: true },
  },
  { env: {} },
);
export type TypedParser = [
  Expect<Equals<typeof typedParser.WHEN, Date>>,
  Expect<Equals<typeof typedParser.COUNT, number | undefined>>,
];

// a key that the definition's kind does not have is an error at that key, in a tuple and in a plain definition
parsePublicEnv({
  A: [
    process.env.X,
    {
      type: 'string',
      // @ts-expect-error misspelt `secret` (which a public variable cannot be either)
      secrte: true,
    },
  ],
});
// @ts-expect-error in a plain definition
parsePublicEnv({ A: { type: 'string', secrte: true } }, { env: {} });
// @ts-expect-error misspelt `default`
parsePublicEnv({ A: [process.env.X, { type: 'port', defualt: 3000 }] });
// @ts-expect-error misspelt `optional`, next to a parser
parsePublicEnv({ A: [process.env.X, { parser: (v) => v, optinal: true }] });
// @ts-expect-error `value` is not an enum's key
parsePublicEnv({ A: { type: 'enum', values: ['a'], value: 'a' } }, { env: {} });
// @ts-expect-error misspelt `default`, next to a schema
parsePublicEnv({ A: [process.env.X, { schema: z.string(), defualt: 'x' }] });
// the mistake is reported where it is; the other variables keep their types
const unknownKeyMixed = parsePublicEnv({
  WHEN: [process.env.X, { parser: (value) => new Date(value) }],
  // @ts-expect-error the only error
  PORT: [process.env.PORT, { type: 'port', defualt: 3000 }],
  LIST: [process.env.LIST, { type: 'list', separator: ';' }],
});
export const unknownKeyWhen = unknownKeyMixed.WHEN;
// bare schemas carry their own keys and are not checked
const bare = parsePublicEnv({ A: [process.env.A, z.string()], B: z.url().optional() }, { env: {} });
export type Bare = Expect<Equals<typeof bare, { readonly A: string; readonly B: string | undefined }>>;

// without options.env, every entry needs its value: a plain definition is read from options.env, by name
// @ts-expect-error pass its value: [process.env.NEXT_PUBLIC_A, …]
parsePublicEnv({ NEXT_PUBLIC_A: { type: 'string' } });
// @ts-expect-error also a bare schema
parsePublicEnv({ NEXT_PUBLIC_A: z.string() });
parsePublicEnv({
  NEXT_PUBLIC_A: [process.env.NEXT_PUBLIC_A, { type: 'string' }],
  // @ts-expect-error also next to tuples, and with options that have no env
  NEXT_PUBLIC_B: { type: 'string' },
}, { checks: [] });
// an env that may be undefined is taken as given (the runtime reports a plain definition if it is)
declare const maybeEnv: Record<string, string> | undefined;
const fromMaybe = parsePublicEnv({ VITE_A: { type: 'string' } }, { env: maybeEnv });
export type FromMaybe = Expect<Equals<typeof fromMaybe, { readonly VITE_A: string }>>;
// process.env works as options.env too
const fromProcess = parsePublicEnv({ PUBLIC_A: { type: 'port' } }, { env: process.env });
export type FromProcess = Expect<Equals<typeof fromProcess, { readonly PUBLIC_A: number }>>;
// @ts-expect-error not a definition
parsePublicEnv({ A: 'number' });
// @ts-expect-error a tuple has exactly two elements
parsePublicEnv({ A: ['a'] });
// @ts-expect-error nor three
parsePublicEnv({ A: ['a', { type: 'string' }, 'x'] });

// one error class from both entries
export const sameClass: typeof ServerEnvError = EnvError;

// a widened definition (what a helper or a variable typed PublicEnvDefinition has) is accepted, as parseEnv accepts EnvDefinition
declare const wide: PublicEnvDefinition;
export const fromWide = parsePublicEnv(wide);
export function loadPublic(def: PublicEnvDefinition) {
  return parsePublicEnv(def);
}
declare const entry: PublicEntry;
parsePublicEnv({ A: entry });
// an entry that is a union of two kinds written in the call, in a tuple and in a plain definition (see parse-env.ts)
declare const cond: boolean;
const maybePort = { type: 'port', ...(cond ? { optional: true } : {}) } as const satisfies PublicVarDefinition;
const fromSpread = parsePublicEnv(
  { PLAIN: maybePort, TUPLE: [undefined, maybePort], FALLBACK: { ...maybePort, default: 8080 } },
  { env: {} },
);
export type FromSpread = [
  Expect<Equals<typeof fromSpread.PLAIN, number | undefined>>,
  Expect<Equals<typeof fromSpread.TUPLE, number | undefined>>,
  Expect<Equals<typeof fromSpread.FALLBACK, number>>,
];
// @ts-expect-error an optional variable may be absent from the source
fromSpread.PLAIN.toFixed();
const conditional = parsePublicEnv(
  {
    LIST_OR_STRING: [process.env.A, cond ? { type: 'list', separator: ';' } : { type: 'string' }],
    ENUM_OR_STRING: [
      process.env.B,
      cond
        ? ({ type: 'enum', values: ['a', 'b'], default: 'a' } as const)
        : ({ type: 'string', optional: true } as const),
    ],
    PLAIN: cond ? { type: 'list', separator: ';' } : { type: 'string' },
    PARSER_OR_PORT: [process.env.C, cond ? { parser: (value) => new Date(value) } : { type: 'port' }],
    TUPLE_OR_PLAIN: cond ? [process.env.D, { type: 'port' }] : { type: 'string' },
  },
  { env: {} },
);
export type Conditional = [
  Expect<Equals<typeof conditional.LIST_OR_STRING, string[] | string>>,
  Expect<Equals<typeof conditional.ENUM_OR_STRING, string | undefined>>,
  Expect<Equals<typeof conditional.PLAIN, string[] | string>>,
  Expect<Equals<typeof conditional.PARSER_OR_PORT, Date | number>>,
  Expect<Equals<typeof conditional.TUPLE_OR_PLAIN, number | string>>,
];
parsePublicEnv({
  // @ts-expect-error misspelt `secret`, in one member of a union (reported at the entry)
  A: [process.env.A, cond ? { type: 'string', secrte: true } : { type: 'port' }],
});

// checks: the same option as parseEnv's, each check's `env` typed as the result
type PaymentsEnv = {
  readonly NEXT_PUBLIC_SITE_URL: string;
  readonly NEXT_PUBLIC_PAYMENTS: 'live' | 'test';
  readonly NEXT_PUBLIC_WHEN: Date;
  readonly VITE_DEBUG: boolean;
};
const payments = parsePublicEnv(
  {
    NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()],
    NEXT_PUBLIC_PAYMENTS: [process.env.NEXT_PUBLIC_PAYMENTS, { type: 'enum', values: ['live', 'test'] }],
    NEXT_PUBLIC_WHEN: [process.env.NEXT_PUBLIC_WHEN, { parser: (value) => new Date(value) }],
    VITE_DEBUG: { type: 'boolean', default: false },
  },
  {
    env: viteEnv,
    checks: [
      (env) => {
        type Env = Expect<Equals<typeof env, PaymentsEnv>>;
        return (
          env.NEXT_PUBLIC_PAYMENTS === 'test' &&
          new URL(env.NEXT_PUBLIC_SITE_URL).hostname !== 'localhost' && {
            name: 'NEXT_PUBLIC_PAYMENTS',
            message: 'test runs only on localhost',
          }
        );
      },
      (env) => (env.VITE_DEBUG ? [{ name: 'VITE_DEBUG', message: 'is on' }] : null),
    ],
  },
);
export type Payments = Expect<Equals<typeof payments, PaymentsEnv>>;
const onlyLocally: EnvCheck<{ readonly NEXT_PUBLIC_PAYMENTS: string }> = (env) =>
  env.NEXT_PUBLIC_PAYMENTS === 'test' && undefined;
export const publicChecked: ParsePublicEnvOptions<{ NEXT_PUBLIC_PAYMENTS: readonly [string | undefined, { type: 'string' }] }> = {
  checks: [onlyLocally],
};
export type PublicDefaultOptions = Expect<Equals<ParsePublicEnvOptions, ParsePublicEnvOptions<PublicEnvDefinition>>>;
export type SameCheck = Expect<Equals<EnvCheck<PaymentsEnv>, ServerEnvCheck<PaymentsEnv>>>;
// @ts-expect-error a check that reads a key the definition does not have
parsePublicEnv({ NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()] }, { checks: [onlyLocally] });
parsePublicEnv(
  { NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()], VITE_DEBUG: { type: 'boolean', default: false } },
  {
    env: viteEnv,
    checks: [
      (env) => env.VITE_DEBUG && { name: 'VITE_DEBUG', message: 'is on' },
      // @ts-expect-error a name that is not a variable of the definition
      (env) => env.VITE_DEBUG && { name: 'VITE_DEBGU', message: 'is on' },
    ],
  },
);
// a check without parameters that names a variable leaves a parser's untyped `value` a string (see parse-env.ts)
export const publicNamedNextToParser = parsePublicEnv(
  { VITE_SHOUT: { parser: (value) => value.toUpperCase() }, NEXT_PUBLIC_LEN: [undefined, { parser: (value) => value.length }] },
  { env: viteEnv, checks: [() => ({ name: 'VITE_SHOUT', message: 'is loud' }), () => ({ name: 'NEXT_PUBLIC_LEN', message: 'is long' })] },
);
export type PublicNamedNextToParser = Expect<
  Equals<typeof publicNamedNextToParser, Readonly<{ VITE_SHOUT: string; NEXT_PUBLIC_LEN: number }>>
>;
// a generic wrapper adds a check of its own, named after a variable its constraint requires
function loadPublicWithCheck<const D extends CheckedPublicDefinition<D> & { readonly VITE_SITE_URL: PublicEntry }>(
  definition: D,
) {
  return parsePublicEnv(definition, {
    env: viteEnv,
    checks: [() => ({ name: 'VITE_SITE_URL', message: 'is checked by the wrapper' })],
  });
}
export function loadPublicWithMisspeltCheck<
  const D extends CheckedPublicDefinition<D> & { readonly VITE_SITE_URL: PublicEntry },
>(definition: D) {
  // @ts-expect-error a name its constraint does not require
  return parsePublicEnv(definition, { env: viteEnv, checks: [() => ({ name: 'VITE_SITE_ULR', message: 'is checked' })] });
}
export const publicSiteChecked = loadPublicWithCheck({ VITE_SITE_URL: { type: 'url' }, VITE_DEBUG: { type: 'boolean', default: false } });
export type PublicSiteChecked = Expect<
  Equals<typeof publicSiteChecked, { readonly VITE_SITE_URL: string; readonly VITE_DEBUG: boolean }>
>;
// a parser's default has the parser's type, in a tuple and in a plain definition
parsePublicEnv(
  {
    // @ts-expect-error a string default for a parser that returns a Date
    NEXT_PUBLIC_AT: [process.env.NEXT_PUBLIC_AT, { parser: (value) => new Date(value), default: 'now' }],
    // @ts-expect-error in a plain definition too
    VITE_AT: { parser: (value: string) => new Date(value), default: 'now' },
  },
  { env: viteEnv },
);
const publicAt = parsePublicEnv({
  NEXT_PUBLIC_AT: [process.env.NEXT_PUBLIC_AT, { parser: (value) => new Date(value), default: new Date(0) }],
});
export type PublicAt = Expect<Equals<typeof publicAt.NEXT_PUBLIC_AT, Date>>;
// an enum needs at least one value, in a tuple and in a plain definition
parsePublicEnv(
  {
    // @ts-expect-error an empty enum
    NEXT_PUBLIC_MODE: [process.env.NEXT_PUBLIC_MODE, { type: 'enum', values: [] }],
    // @ts-expect-error an empty enum
    VITE_MODE: { type: 'enum', values: [] },
  },
  { env: viteEnv },
);
parsePublicEnv(
  { NEXT_PUBLIC_SITE_URL: [process.env.NEXT_PUBLIC_SITE_URL, z.url()] },
  {
    checks: [
      // @ts-expect-error misspelt key
      (env) => !env.NEXT_PUBLIC_SITE_ULR && undefined,
      // @ts-expect-error a message, not an issue
      () => 'NEXT_PUBLIC_SITE_URL is wrong',
      // @ts-expect-error checks are synchronous
      async () => undefined,
    ],
  },
);

// the README's "Migrating from t3-env" example, as written there: the server module, then the public module
export const env = parseEnv(
  {
    DATABASE_URL: { schema: z.url(), secret: true },
    SITE_URL: z.url().optional(),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  },
  {
    skip: !!process.env.SKIP_ENV_VALIDATION,
    checks: [
      (env) =>
        env.NODE_ENV === 'production' && !env.SITE_URL && { name: 'SITE_URL', message: 'is required in production' },
    ],
  },
);

export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SENTRY_DSN: [process.env.NEXT_PUBLIC_SENTRY_DSN, z.url().optional()],
  NODE_ENV: [process.env.NODE_ENV, z.enum(['development', 'test', 'production']).default('development')],
});
type NodeEnv = 'development' | 'test' | 'production';
export type T3Migration = [
  Expect<Equals<typeof env, { readonly DATABASE_URL: string; readonly SITE_URL: string | undefined; readonly NODE_ENV: NodeEnv }>>,
  Expect<Equals<typeof publicEnv, { readonly NEXT_PUBLIC_SENTRY_DSN: string | undefined; readonly NODE_ENV: NodeEnv }>>,
];
