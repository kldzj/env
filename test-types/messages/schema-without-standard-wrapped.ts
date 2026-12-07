// The same schema in `{ schema }`.
import { parseEnv } from '@kldzj/env';
import type { OldZodString } from './old-zod';

declare const oldSchema: OldZodString;

parseEnv({
  // expect: Property ''~standard'' is missing in type 'OldZodString' but required in type 'StandardSchemaV1<unknown, unknown>'.
  A: { schema: oldSchema },
});
