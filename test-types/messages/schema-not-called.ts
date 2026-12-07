// `schema` given zod's function instead of a schema: the error names the Standard Schema it expects.
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

parseEnv({
  // expect: is not assignable to type 'StandardSchemaV1<unknown, unknown>'.
  A: { schema: z.string },
});
