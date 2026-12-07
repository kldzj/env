// A `[value, definition]` line of parsePublicEnv pasted into parseEnv: the error names the definition it expects.
import { parseEnv } from '@kldzj/env';

parseEnv({
  // expect: is not assignable to type 'VarDefinition'.
  A: [process.env.A, { type: 'string' }],
});
