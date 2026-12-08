// A schema library's function, not called, as a list's item: the error names the Standard Schema it must be.
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

parseEnv({
  // expect: is not assignable to type 'StandardSchemaV1<unknown, unknown>'.
  ADMINS: { type: 'list', item: z.email },
});
