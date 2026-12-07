// parsePublicEnv, in a tuple: `schema` given zod's function instead of a schema.
import { parsePublicEnv } from '@kldzj/env/public';
import * as z from 'zod';

parsePublicEnv({
  // expect: is not assignable to type 'StandardSchemaV1<unknown, unknown>'.
  A: [process.env.A, { schema: z.string }],
});
