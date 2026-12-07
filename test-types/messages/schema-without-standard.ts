// A schema without `~standard`, as an older zod 3 makes them, used bare: the error names the Standard Schema it expects.
import { parseEnv } from '@kldzj/env';
import type { OldZodString } from './old-zod';

declare const oldSchema: OldZodString;

parseEnv({
  // expect: Property ''~standard'' is missing in type 'OldZodString' but required in type 'StandardSchemaV1<unknown, unknown>'.
  A: oldSchema,
});
