// A definition kept in a variable is checked with `satisfies EnvDefinition`: against the VarDefinition union.
import type { EnvDefinition } from '@kldzj/env';
import * as z from 'zod';

export const definition = {
  // expect: is not assignable to type 'StandardSchemaV1<unknown, unknown>'.
  A: { schema: z.string },
} as const satisfies EnvDefinition;
