// Compiled by `yarn test:types`, never run. Schemas from each supported library go through parseEnv's definition type.
import { parseEnv, type EnvDefinition, type VarDefinition } from '@kldzj/env';
import * as z from 'zod';
import { z as z3 } from 'zod3';
import * as v from 'valibot';
import { type } from 'arktype';

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

const out = parseEnv(
  {
    ZOD_URL: z.url(),
    ZOD_PORT: z.coerce.number().default(3000),
    ZOD_OPTIONAL: z.string().optional(),
    ZOD_SECRET: { schema: z.string(), secret: true },
    ZOD3_URL: z3.string().url(),
    VALIBOT_URL: v.pipe(v.string(), v.url()),
    ARKTYPE_URL: type('string.url'),
  },
  { env: {} },
);

export type Schemas = [
  Expect<Equals<typeof out.ZOD_URL, string>>,
  Expect<Equals<typeof out.ZOD_PORT, number>>,
  Expect<Equals<typeof out.ZOD_OPTIONAL, string | undefined>>,
  Expect<Equals<typeof out.ZOD_SECRET, string>>,
  Expect<Equals<typeof out.ZOD3_URL, string>>,
  Expect<Equals<typeof out.VALIBOT_URL, string>>,
  Expect<Equals<typeof out.ARKTYPE_URL, string>>,
];

// every library's schema also in { schema, secret }, next to the unknown-key check
const wrapped = parseEnv(
  {
    ZOD3: { schema: z3.string().url(), secret: true },
    VALIBOT: { schema: v.pipe(v.string(), v.url()), secret: true },
    ARKTYPE: { schema: type('string.url'), secret: true },
  },
  { env: {} },
);
export type Wrapped = [
  Expect<Equals<typeof wrapped.ZOD3, string>>,
  Expect<Equals<typeof wrapped.VALIBOT, string>>,
  Expect<Equals<typeof wrapped.ARKTYPE, string>>,
];
// @ts-expect-error misspelt `default` (which does not go next to a schema either)
parseEnv({ P: { schema: z.string(), defualt: 'x' } }, { env: {} });
// @ts-expect-error misspelt `secret`
parseEnv({ P: { schema: v.string(), secert: true } }, { env: {} });

// the review's example: typed number, but the runtime ignored the default; now a type error (and a definition error)
// @ts-expect-error put the default in the schema: z.coerce.number().default(3000)
parseEnv({ P: { schema: z.coerce.number(), default: 3000 } }, { env: {} });
// @ts-expect-error a type and a schema
parseEnv({ P: { type: 'number', schema: z.string() } }, { env: {} });

// a type and a schema in a definition annotated with the wide types, or checked with `satisfies`. Here, not in
// parse-env.ts, because TypeScript 5.0 accepts it in such an annotation (5.1 and later do not; at runtime it is a
// definition error either way, and parseEnv rejects it in the call on every version).
// @ts-expect-error a type and a schema
export const typeAndSchema: VarDefinition = { type: 'number', schema: z.string() };
export const typeAndSchemaSatisfies = {
  // @ts-expect-error with `satisfies` too
  P: { type: 'number', schema: z.string() },
} as const satisfies EnvDefinition;

// a list's item can be any Standard Schema: the result is a list of its outputs
const schemaLists = parseEnv(
  {
    ZOD: { type: 'list', item: z.email() },
    ZOD_NUMBERS: { type: 'list', item: z.coerce.number().int() },
    ZOD3: { type: 'list', item: z3.string().url() },
    VALIBOT: { type: 'list', item: v.pipe(v.string(), v.transform((s) => s.length)) },
    ARKTYPE: { type: 'list', item: type("'eu' | 'us'"), default: ['eu'] },
  },
  { env: {} },
);
export type SchemaLists = [
  Expect<Equals<typeof schemaLists.ZOD, string[]>>,
  Expect<Equals<typeof schemaLists.ZOD_NUMBERS, number[]>>,
  Expect<Equals<typeof schemaLists.ZOD3, string[]>>,
  Expect<Equals<typeof schemaLists.VALIBOT, number[]>>,
  Expect<Equals<typeof schemaLists.ARKTYPE, ('eu' | 'us')[]>>,
];
// @ts-expect-error the default is a list of the schema's outputs
parseEnv({ A: { type: 'list', item: z.coerce.number(), default: ['1'] } }, { env: {} });
// @ts-expect-error a schema library's function not called
parseEnv({ A: { type: 'list', item: z.email } }, { env: {} });
