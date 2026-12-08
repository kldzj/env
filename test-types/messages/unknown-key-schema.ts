// A misspelt key next to a schema, and a default there, which goes in the schema.
import { parseEnv } from '@kldzj/env';
import * as z from 'zod';

parseEnv({
  // expect: Type 'true' is not assignable to type '"secert is not an option of this variable"'.
  A: { schema: z.string(), secert: true },
  // expect: Type 'number' is not assignable to type '"default is not an option next to a schema: put the default in the schema"'.
  B: { schema: z.coerce.number(), default: 3000 },
});
