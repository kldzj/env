// Compiled by `yarn test:types`, never run. Imports the package by its own name, so it checks the built .d.ts files.
import * as z from 'zod';
import { EnvError, parsePublicEnv, type ParsedPublicEnv, type ParsePublicEnvOptions, type PublicEntry, type PublicEnvDefinition, type PublicVarDefinition } from '@kldzj/env/public';
import { EnvError as ServerEnvError } from '@kldzj/env';

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// tuple outputs
const tuples = parsePublicEnv({
  URL: [process.env.NEXT_PUBLIC_URL, z.url()],
  FLAG: [process.env.NEXT_PUBLIC_FLAG, { type: 'boolean', default: false }],
  MODE: [process.env.NEXT_PUBLIC_MODE, { type: 'enum', values: ['a', 'b'], default: 'a' }],
  OPT: [process.env.NEXT_PUBLIC_OPT, { type: 'integer', optional: true }],
  WHEN: [process.env.NEXT_PUBLIC_WHEN, { parser: (value) => new Date(value) }],
  PLAIN: { type: 'port' },
});
export type Tuples = [
  Expect<Equals<typeof tuples.URL, string>>,
  Expect<Equals<typeof tuples.FLAG, boolean>>,
  Expect<Equals<typeof tuples.MODE, 'a' | 'b'>>,
  Expect<Equals<typeof tuples.OPT, number | undefined>>,
  Expect<Equals<typeof tuples.WHEN, Date>>,
  Expect<Equals<typeof tuples.PLAIN, number>>,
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
export const options: ParsePublicEnvOptions = { env: { A: 'a', B: undefined, C: 1 } };
// @ts-expect-error no skip: public values are built into the code, so they exist at build time
parsePublicEnv({ A: [process.env.NEXT_PUBLIC_A, { type: 'string' }] }, { skip: true });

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

// an enum's default must be one of its values, in a plain definition and in a tuple
const level = parsePublicEnv({ LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'info' } }, { env: {} });
export type Level = Expect<Equals<typeof level.LEVEL, 'debug' | 'info'>>;
// @ts-expect-error 'verbose' is not one of the values
parsePublicEnv({ LEVEL: { type: 'enum', values: ['debug', 'info'], default: 'verbose' } }, { env: {} });
// @ts-expect-error the same in a tuple
parsePublicEnv({ LEVEL: ['info', { type: 'enum', values: ['debug', 'info'], default: 'verbose' }] });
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
