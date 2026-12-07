// The same mistake next to a parser with an untyped parameter (TypeScript checks such a definition in two passes).
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

parseEnv({
  START: { parser: (value) => new Date(value) },
  // expect: is not assignable to type 'StandardSchemaV1<unknown, unknown>'.
  A: { schema: z.string },
});
